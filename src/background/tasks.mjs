import {sanitizeRequest,contextKey,providerIdentity,effectiveModel,norm,senseId,expandSelection,errorText,normalizeIpa,singleReading,
 matchRetainedTokens,joinComponentIpa,canonicalizeSourceUrl,passageCandidateRequest,expressionKind} from '../shared/core.mjs';
import {languagePair,entryIdentityKey,entryTargetLang,entryNativeLang,selectionLanguage,TARGET_LANGUAGES} from '../shared/languages.mjs';
import {completeTermSelection,formKey} from '../shared/text.mjs';
import {termIdentity} from '../shared/lexical-identity.mjs';
import {cloudContextKey,cloudSnippetKey} from '../shared/cloud.mjs';

const ACTIVE=new Set(['queued','preparing','running']);
const ATTENTION=new Set(['failed','blocked','interrupted','save_failed','confirm']);
const deletionError='这条句段解释已删除。';
export const connectionIdentity=c=>JSON.stringify(c.mode==='oauth'?['oauth',c.oauthProfileId||'']:['api',c.baseUrl,c.protocol,c.apiKeyId||'']);
const configKeys=['mode','preset','model','learnModel','oauthModel','oauthLearnModel','oauthProfileId','baseUrl','protocol','apiKeyId','apiKeyOrigin'];
export function taskConfig(c){
 return {...Object.fromEntries(configKeys.map(k=>[k,c[k]??''])),nativeLanguage:entryNativeLang(c),targetLanguage:entryTargetLang(c)};
}
// A pending task can survive a connection change, never a switch of language pair.
function occurrenceKey(request,config){
 const {targetLanguage,nativeLanguage}=languagePair(config);
 return contextKey(request,targetLanguage==='en'&&nativeLanguage==='zh-CN'?'':`${targetLanguage}:${nativeLanguage}`);
}
function knownSenses(contexts,entryId,replaceContextId){
 const recent=contexts.filter(c=>c.entryId===entryId&&c.id!==replaceContextId&&c.meaning).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
 const senses=new Map();
 for(const c of recent){
  const id=senseId(c);
  if(!senses.has(id))senses.set(id,{id,label:norm(c.meaning).slice(0,80),register:c.register||''});
  if(senses.size===3)break;
 }
 return [...senses.values()];
}
const failure=(message,code='connection')=>Object.assign(new Error(message),{code});

// All state changes pass through the repository's serialized IndexedDB write.
// A task and its knowledge result commit together; UI lifetime owns neither.
export function createTaskQueue({repository,getSettings,getCredential,runInference,publish=async()=>{},retainWorker=()=>()=>{},setWake=async()=>{},now=Date.now}){
 const active=new Map(),unsaved=new Map();let pumping=false,requested=false,ready,recoveryError='';
 const stamp=t=>{t.updatedAt=now();};
 const listOf=d=>d.tasks||[];
 const addTask=(d,t)=>(d.tasks||=[]).push(t);
 const find=(d,id)=>listOf(d).find(t=>t.id===id);
 const accepted=t=>t.acceptedAt||t.createdAt;
 const newer=(t,best)=>!best||accepted(t)>=accepted(best);
 const latest=(d,predicate)=>listOf(d).reduce((best,t)=>predicate(t)&&newer(t,best)?t:best,null);
 const taskEntry=t=>t.request?.entryId||t.entryId||'';
 const matchesEntry=(t,id)=>!id||taskEntry(t)===id;
 const sameTarget=(a,b)=>!taskEntry(a)||!taskEntry(b)||taskEntry(a)===taskEntry(b);
 const nextAcceptedAt=d=>listOf(d).reduce((time,t)=>Math.max(time,t.acceptedAt||t.createdAt||0),now()-1)+1;
 function requireTargetContext(d,request,id){if(!id)return;const exists=request.kind==='term'?d.contexts.some(c=>c.id===id&&c.entryId===request.entryId):d.snippets.some(s=>s.id===id);if(!exists)throw failure('原语境已不存在，请重新打开原文后再试。','model');}
 function requireDistinctContext(d,request,id,hash){if(!id)return;const items=request.kind==='term'?d.contexts.filter(c=>c.entryId===request.entryId):d.snippets;if(items.some(c=>c.id!==id&&(c.hash===hash||c.hashAliases?.includes(hash))))throw failure('当前模型在同一原文已有另一条语境，已保留两条历史。请切换模型后重试。','model');}
 const notify=async()=>{try{await publish();}catch{}};
 function makeTask(kind,config,extra={}){return {id:crypto.randomUUID(),kind,config,connection:connectionIdentity(config),state:'queued',attempt:0,createdAt:now(),updatedAt:now(),...extra};}
 function learningTask(d,entry,config,{standalone=false,retry=false,force=false}={}){
  let t=listOf(d).find(t=>t.kind==='learn'&&t.entryId===entry.id&&t.state!=='canceled');
  if(force&&t){t.state='canceled';t.attempt++;stamp(t);t=null;}
  if(t){if(retry&&!ACTIVE.has(t.state)&&t.state!=='done'){delete (d.taskBlocks||{})[t.connection];t.state=t.output?'save_failed':'queued';t.error='';t.code='';stamp(t);}return t;}
  if(entry.learning?.status==='ready'&&!retry&&!force)return null;
  const target=repository.termEntry(d,entry.id);
  t=makeTask('learn',standalone?{...config,...languagePair(entry)}:config,{entryId:entry.id,canonical:target.canonical,source:d.contexts.find(c=>c.entryId===entry.id)?.source||{},standalone});const block=d.taskBlocks?.[t.connection];if(block)Object.assign(t,{state:'blocked',error:block.error,code:block.code});addTask(d,t);if(!entry.learning?.edited)entry.learning={...entry.learning,status:block?'failed':'pending',refreshing:force,...(block?{error:block.error}:{})};return t;
 }
 function publicTask(t,d){
  if(recoveryError&&ACTIVE.has(t.state))t={...t,state:'blocked',code:'storage',error:'本地任务状态恢复失败，尚未重新派发。请检查存储后重试。'};
  const buffered=unsaved.get(t.id),volatile=buffered&&buffered.attempt===t.attempt&&['running','confirm','save_failed'].includes(t.state)?buffered:null;if(volatile)t={...t,state:'save_failed',error:volatile.error,code:'storage'};
  const learn=t.kind==='quick'?find(d,t.learningId):null;
  let ahead=0,earlier=true;
  if(t.state==='queued')for(const v of listOf(d)){
   if(v.id===t.id)earlier=false;
   else if(v.state==='queued'&&(t.kind==='learn'||v.kind==='quick')&&(v.createdAt<t.createdAt||v.createdAt===t.createdAt&&earlier))ahead++;
  }
  return {id:t.id,kind:t.kind,state:t.state,attempt:t.attempt,targetLanguage:entryTargetLang(t.config),
   selected:t.request?.selected||t.canonical||'',original:t.request?.context||'',source:t.request?.source||t.source||{},createdAt:t.createdAt,updatedAt:t.updatedAt,model:effectiveModel(t.config,t.kind),mode:t.config.mode,entryId:t.entryId||'',error:t.error||'',code:t.code||'',ahead,volatile:!!volatile,anchorStatus:t.anchorStatus||'',learning:learn?{id:learn.id,state:unsaved.has(learn.id)?'save_failed':learn.state,error:learn.error||''}:null};
 }
 async function taskDetail(t,d){
  const item=structuredClone({...publicTask(t,d),request:t.request});
  if(item.state==='confirm')item.data={kind:'boundary',pendingId:t.id,result:structuredClone(t.output.data),request:item.request};
  if(item.state==='done'&&t.kind==='quick'){
   if(t.snippetId){const data=await repository.getSnippet(t.snippetId);if(data)item.data=data;}
   else{const data=await repository.get(t.entryId,t.resultHash);if(data)item.data={kind:'term',...data,cached:true};}
  }
  return item;
 }
 async function prune(d){const threshold=now()-7*86400000;d.tasks=listOf(d).filter(t=>!(['done','canceled'].includes(t.state)&&t.updatedAt<threshold&&!((ACTIVE.has(find(d,t.learningId)?.state)||ATTENTION.has(find(d,t.learningId)?.state)))&&!listOf(d).some(p=>p.learningId===t.id&&(ACTIVE.has(p.state)||ATTENTION.has(p.state)))));}
 async function recover(){await repository.transaction(async d=>{
  await prune(d);
  for(const t of listOf(d)){
   if(t.state==='preparing'){t.state='queued';stamp(t);}
   else if(t.state==='running'){t.state=t.output?'save_failed':'interrupted';t.error='上次生成已中断，结果未确认。重试可能再次使用额度。';t.code='interrupted';stamp(t);}
   if(t.kind==='learn'){const e=d.entries.find(e=>e.id===t.entryId);if(e&&!e.learning?.edited&&['interrupted','failed','blocked','canceled'].includes(t.state)&&e.learning?.status==='pending')e.learning={...e.learning,status:'failed',error:t.error||'资料补充已取消。'};}
  }
  // Upgrade older pending learning records without silently making another call.
  for(const e of d.entries)if(!e.learning?.edited&&e.learning?.status==='pending'&&!listOf(d).some(t=>t.kind==='learn'&&t.entryId===e.id))e.learning={...e.learning,status:'failed',error:'上次资料补充已中断，可以重新补充。'};
 });wake();}
 const initialized=()=>ready||=(recover().then(()=>{recoveryError='';},error=>{recoveryError=errorText(error);ready=null;throw error;}));
 async function requestConfig(request,contextId){
  const config=taskConfig(await getSettings());
  if(config.targetLanguage==='auto'){
   const entryId=request.kind==='term'?request.entryId:'',snippetId=request.kind==='passage'?contextId:'';
   const saved=(entryId||snippetId)&&await repository.indexedLanguage(entryId,snippetId);
   config.targetLanguage=saved||selectionLanguage(request,config.nativeLanguage);
  }
  return config;
 }
 async function descriptor(payload,{complete=false,contextId}={}){
  const clean=sanitizeRequest(payload),config=await requestConfig(clean,contextId);
  const request=complete&&!clean.entryId?completeTermSelection(clean,config.targetLanguage):clean;
  return {request,config,hash:await contextKey(request,providerIdentity(config)),occurrence:await occurrenceKey(request,config)};
 }
 async function submit(payload){await initialized();const spec=await descriptor(payload,{complete:true});const cached=await repository.cached(spec.hash,spec.request.entryId);if(cached)return {data:cached,cached:true};
  const id=await repository.transaction(d=>{const previous=latest(d,t=>t.kind==='quick'&&t.code!=='deleted-snippet'&&matchesEntry(t,spec.request.entryId)&&t.hashes.includes(spec.hash));if(previous)return previous.id;
   const t=makeTask('quick',spec.config,{request:spec.request,hashes:[spec.hash],occurrences:[spec.occurrence],deletionRevision:d.deletionRevision||0,acceptedAt:nextAcceptedAt(d)});const block=d.taskBlocks?.[t.connection];if(block)Object.assign(t,{state:'blocked',error:block.error,code:block.code});addTask(d,t);return t.id;});
  // The receipt is a persisted state. Generation is never awaited by submit.
  const receipt=await get(id);wake();void notify();return {task:receipt};
 }
 async function regenerate(payload){await initialized();const contextId=String(payload.contextId||'').slice(0,80),spec=await descriptor(payload.request,{contextId}),entryId=spec.request.entryId;
  const id=await repository.transaction(d=>{if(entryId&&!d.entries.some(e=>e.id===entryId))throw new Error('表达已不存在。');requireTargetContext(d,spec.request,contextId);requireDistinctContext(d,spec.request,contextId,spec.hash);const existing=listOf(d).find(t=>t.kind==='quick'&&ACTIVE.has(t.state)&&(t.hashes.includes(spec.hash)&&matchesEntry(t,entryId)||(entryId&&t.regenerateEntryId===entryId)));if(existing)return existing.id;
   const t=makeTask('quick',spec.config,{request:spec.request,hashes:[spec.hash],occurrences:[spec.occurrence],deletionRevision:d.deletionRevision||0,acceptedAt:nextAcceptedAt(d),regenerate:true,regenerateEntryId:entryId,replaceContextId:contextId});const block=d.taskBlocks?.[t.connection];if(block)Object.assign(t,{state:'blocked',error:block.error,code:block.code});addTask(d,t);return t.id;});const task=await get(id);wake();void notify();return {task};
 }
 async function get(id){await initialized().catch(()=>{});const d=await repository.internalPeek(),t=find(d,id);return t?taskDetail(t,d):null;}
 async function lookup(payload,{hash,config,contextId,pendingOnly=false}={}){
  await initialized().catch(()=>{});
  const request=sanitizeRequest(payload);
  config??=await requestConfig(request,contextId);
  hash??=await contextKey(request,providerIdentity(config));
  const occurrence=await occurrenceKey(request,config),d=await repository.internalPeek();
  let exact=null,nearby=null;
  for(const t of listOf(d)){
   if(t.kind!=='quick'||t.code==='deleted-snippet'||!matchesEntry(t,request.entryId))continue;
   const pending=ACTIVE.has(t.state)||ATTENTION.has(t.state);
   if(pendingOnly&&(!pending||t.supersededBy))continue;
   if(t.hashes.includes(hash)){if(newer(t,exact))exact=t;}
   else if(pending&&t.occurrences.includes(occurrence)&&newer(t,nearby))nearby=t;
  }
  if(exact||nearby)return {task:await taskDetail(exact||nearby,d)};
  const cached=pendingOnly?null:await repository.cached(hash,request.entryId);return cached?{data:cached}:null;
 }
 async function list(){
  await initialized().catch(()=>{});
  const d=await repository.internalPeek();
  return structuredClone(listOf(d).filter(t=>t.kind==='quick'||t.standalone)
   .map(t=>({...publicTask(t,d),nativeLanguage:entryNativeLang(t.config)})).sort((a,b)=>b.createdAt-a.createdAt));
 }
 function anchoredTasks(d,url,extraUrls){
  const urls=new Set([url,...extraUrls].map(canonicalizeSourceUrl).filter(Boolean));
  const page=listOf(d).filter(t=>t.kind==='quick'&&urls.has(canonicalizeSourceUrl(t.request.source.url))).sort((a,b)=>accepted(a)-accepted(b)),latest=new Map();
  const targetKey=(t,occurrence)=>JSON.stringify([taskEntry(t),occurrence]);
  for(const t of page)for(const occurrence of t.occurrences)latest.set(targetKey(t,occurrence),t.id);
  return page.filter(t=>!t.supersededBy&&t.state!=='done'&&t.state!=='canceled'&&t.occurrences.every(o=>latest.get(targetKey(t,o))===t.id));
 }
 async function pageTasks(url,extraUrls=[]){
  await initialized().catch(()=>{});
  return structuredClone(anchoredTasks(await repository.internalPeek(),url,extraUrls).map(t=>({id:t.id,state:unsaved.has(t.id)?'save_failed':t.state,request:t.request,...(t.state==='confirm'?{suggested:t.output?.data?.expression?.surface||''}:{})})));
 }
 async function observeAnchors(url,ids,extraUrls=[]){
  await initialized();const origin=canonicalizeSourceUrl(url),found=new Set(Array.isArray(ids)?ids.filter(id=>typeof id==='string').slice(0,2000):[]);
  const changed=await repository.transaction(d=>{
   let changed=false;
   for(const t of anchoredTasks(d,url,extraUrls)){
    // A feed can confirm a match but a truncated or scrolled-out preview
    // cannot declare that the original article changed.
    if(!found.has(t.id)&&canonicalizeSourceUrl(t.request.source.url)!==origin)continue;
    const status=found.has(t.id)?'found':'changed';if(t.anchorStatus!==status){t.anchorStatus=status;t.anchorObservedAt=now();changed=true;}
   }
   return changed;
  });
  if(changed)await notify();return true;
 }
 function finishLearning(d,t,data){
  const e=d.entries.find(e=>e.id===t.entryId);if(!e){t.state='canceled';return;}
  if(formKey(repository.termEntry(d,e.id).canonical)!==formKey(t.canonical)){
   t.state='failed';t.code='model';t.error='表达范围已变化，未写入旧范围的学习资料。可以按现在的表达重新补充。';delete t.output;stamp(t);
   if(!e.learning?.edited)e.learning={...e.learning,status:'failed',error:t.error};
   return;
  }
  const {ipaUK,ipaUS,reading,readingKind,romanization,...learningOnly}=data,lang=entryTargetLang(e);
  if(lang==='en'){
   for(const [accent,value] of Object.entries({ipaUK,ipaUS})){const ipa=normalizeIpa(value);if(ipa&&!normalizeIpa(e[accent])&&!e.manualIpa?.includes(accent))e[accent]=ipa;}
  }else if(!e.manualReading&&(reading||romanization)){
   const pronunciation=singleReading(data,lang);
   if(!e.reading&&pronunciation.reading)Object.assign(e,{reading:pronunciation.reading,readingKind:pronunciation.readingKind});
   if(!e.romanization&&pronunciation.romanization)e.romanization=pronunciation.romanization;
  }
  if(!learningOnly.etymologySource&&learningOnly.etymology)learningOnly.etymology='';
  if(!e.learning?.edited)e.learning={status:'ready',...learningOnly};t.state='done';delete t.output;t.error='';stamp(t);
 }
 function retainLexicalFields(expression,selected,targetLanguage){
  const exact=matchRetainedTokens(selected,expression.components,{allowInflection:false,targetLanguage});
  const components=exact.length?exact:matchRetainedTokens(selected,expression.components,{targetLanguage});
  if(targetLanguage==='en'){
   expression.ipa='';expression.ipaUK=joinComponentIpa(exact,'ipaUK');expression.ipaUS=joinComponentIpa(exact,'ipaUS');
  }else Object.assign(expression,singleReading({},targetLanguage,exact));
  expression.components=exact.length>1?exact:[];
  expression.partOfSpeech=components.length===1?components[0].partOfSpeech||'':'';
 }
 async function finishQuick(d,t,output,{original=false,confirmed=false}={}){
  const result=structuredClone(output.data);
  if(t.config.targetLanguage==='auto'){
   if(!TARGET_LANGUAGES.includes(result.detectedTargetLanguage))throw failure('模型未能确认所选原文的语言。','model');
   // Retain the unresolved lookup as an alias; learning, storage, and the
   // primary cache identity now use the same concrete pair as fixed mode.
   t.config.targetLanguage=result.detectedTargetLanguage;
   t.hashes.unshift(await contextKey(t.request,providerIdentity(t.config)));
   t.occurrences.unshift(await occurrenceKey(t.request,t.config));
  }
  const pair=languagePair(t.config),request={...t.request,...pair},provider={mode:t.config.mode,model:output.model,service:output.provider};
  if(t.regenerate){requireTargetContext(d,request,t.replaceContextId);requireDistinctContext(d,request,t.replaceContextId,t.hashes[0]);}
  if(result.kind!==request.kind)throw failure('模型返回了不同的解释类型。','model');
  if(request.kind==='passage'){
   const deleted=(d.deletedCloudSnippets||[]).filter(v=>v.revision>(t.deletionRevision||0));
   if(deleted.length){
    const key=await cloudSnippetKey({...request,text:request.selected,provider});
    if(deleted.some(v=>v.key===key||v.snippetId&&v.snippetId===t.replaceContextId)){
     t.state='canceled';t.code='deleted-snippet';t.error=deletionError;delete t.output;stamp(t);return;
    }
   }
   const passage={...request,text:request.selected},seen=new Set();
   result.candidates=result.candidates.flatMap(candidate=>{
    const term=passageCandidateRequest(passage,candidate),key=term&&formKey(term.selected);
    if(!key||seen.has(key))return [];
    seen.add(key);return [termIdentity(candidate,term.selected,pair)];
   });
   let snippet=t.replaceContextId?d.snippets.find(s=>s.id===t.replaceContextId):d.snippets.find(s=>s.hash===t.hashes[0]||s.hashAliases?.includes(t.hashes[0]));
   const update={hash:t.hashes[0],...pair,meaning:result.meaning,explanation:result.explanation,uncertainty:result.uncertainty,candidates:result.candidates,provider};
   if(snippet&&t.regenerate){
    const cloudKey=await cloudSnippetKey({...snippet,...update});
    for(const other of d.snippets)if(other.id!==snippet.id&&await cloudSnippetKey(other)===cloudKey)throw failure('当前模型在同一原文已有另一条语境，已保留两条历史。请切换模型后重试。','model');
    const aliases=entryTargetLang(snippet)===pair.targetLanguage&&entryNativeLang(snippet)===pair.nativeLanguage?[snippet.hash,...(snippet.hashAliases||[])]:[];
    Object.assign(snippet,update,{hashAliases:aliases,updatedAt:new Date(now()).toISOString()});
   }else if(!snippet){
    snippet={id:crypto.randomUUID(),...update,text:request.selected,context:request.context,sentence:request.sentence,before:request.before,after:request.after,source:request.source,createdAt:new Date(now()).toISOString()};
    d.snippets.push(snippet);
   }
   // A fixed-language hit still needs the unresolved lookup after task pruning.
   if(t.hashes.length>1||t.regenerate){
    snippet.hashAliases=[...new Set([...t.hashes,...(snippet.hashAliases||[])])].filter(hash=>hash!==snippet.hash).slice(0,24);
   }
   t.snippetId=snippet.id;
  }else{
   const proposed=result.expression,same=formKey(proposed.surface)===formKey(request.selected),
    expanded=same?request:expandSelection(request,proposed.surface,pair.targetLanguage);
   if(!expanded)throw failure('模型返回的表达边界与所选原文不一致，未收录。请核对完整表达后重试。','model');
   const interior=value=>formKey(value).replace(/^[\p{P}]+|[\p{P}]+$/gu,'');
   if(!confirmed&&!request.entryId&&interior(expanded.selected)!==interior(request.selected)){
    const hash=await contextKey(expanded,providerIdentity(t.config)),occurrence=await occurrenceKey(expanded,t.config);
    if(!t.hashes.includes(hash))t.hashes.push(hash);if(!t.occurrences.includes(occurrence))t.occurrences.push(occurrence);
    t.state='confirm';t.output={...output,data:{...result,expression:{...proposed,surface:expanded.selected}}};t.error='';stamp(t);return;
   }
   const existing=repository.termEntry(d,request.entryId),replacing=!!(t.regenerate&&t.replaceContextId);
   if(request.entryId&&!existing)throw failure('表达已不存在，请重新划选。','model');
   if(existing&&replacing&&formKey(existing.canonical)!==formKey(proposed.canonical))throw failure('模型将已收录表达改成了另一个词条，已有解释已保留。请重新划选核对完整表达。','model');
   const actual=existing||original?request:expanded;
   if(actual.selected.length>160)throw failure('这段选区较长，请用句段解析，或划选其中一个表达。','model');
   const explained={...proposed,meaning:result.meaning,note:result.explanation,uncertainty:result.uncertainty,
    senseRelation:result.senseRelation||'',matchedSenseId:result.matchedSenseId||''};
   let expression;
   if(original){
    expression={...explained,canonical:actual.selected,surface:actual.selected,kind:expressionKind({canonical:actual.selected})};
    retainLexicalFields(expression,actual.selected,pair.targetLanguage);
   }else if(existing){
    expression={...explained,canonical:existing.canonical,surface:actual.selected,kind:existing.kind};
    // The contextual answer can describe a larger idiom without making it an
    // alias or assigning its lexical metadata to the shorter saved word.
    if(formKey(existing.canonical)!==formKey(proposed.canonical))retainLexicalFields(expression,existing.canonical,pair.targetLanguage);
   }else expression=termIdentity(explained,actual.selected,pair);
   const cloudKey=await cloudContextKey(expression.canonical,{...actual,provider});if(replacing)for(const context of d.contexts.filter(c=>c.entryId===existing?.id&&c.id!==t.replaceContextId))if(await cloudContextKey(existing.canonical,context)===cloudKey)throw failure('当前模型在同一原文已有另一条语境，已保留两条历史。请切换模型后重试。','model');if((d.deletedCloudContexts||[]).some(x=>x.revision>(t.deletionRevision||0)&&(x.key===cloudKey||x.contextId===t.replaceContextId))){t.state='canceled';t.error='这条语境已删除，迟到结果没有重新写入。';delete t.output;stamp(t);return;}
   const identity=entryIdentityKey(expression.canonical,pair.targetLanguage);
   if((d.deletedEntries||[]).some(x=>(x.revision?x.revision>(t.deletionRevision||0):x.at>=(t.acceptedAt||t.createdAt))&&(x.id&&x.id===request.entryId||x.canonical===identity))){t.state='canceled';t.error='表达已删除，迟到的结果没有重新收录。';delete t.output;stamp(t);return;}
   const hash=await contextKey(actual,providerIdentity(t.config)),occurrence=await occurrenceKey(actual,t.config);
   if(original){
    // Only the last (proposed expansion) identity is rejected.
    t.hashes.pop();t.occurrences.pop();
   }else{if(!t.hashes.includes(hash))t.hashes.push(hash);if(!t.occurrences.includes(occurrence))t.occurrences.push(occurrence);}
   const saved=repository.applyTerm(d,expression,actual,hash,provider,request.entryId,{replace:replacing,contextId:t.replaceContextId,addAlias:!existing}),context=d.contexts.find(c=>c.entryId===saved.entry.id&&c.hash===hash);context.hashAliases=[...new Set([...(context.hashAliases||[]),...t.hashes])];t.entryId=saved.entry.id;t.resultHash=hash;
   const learn=saved.created||replacing?learningTask(d,saved.entry,t.config,{force:replacing}):listOf(d).find(v=>v.kind==='learn'&&v.entryId===saved.entry.id&&v.state!=='canceled');if(learn)t.learningId=learn.id;
  }
  for(const other of listOf(d))if(other.id!==t.id&&other.kind==='quick'&&sameTarget(t,other)&&(other.acceptedAt||other.createdAt)<=(t.acceptedAt||t.createdAt)&&other.occurrences.some(o=>t.occurrences.includes(o)))other.supersededBy=t.id;
  t.state='done';t.error='';delete t.output;stamp(t);
 }
 async function saveOutput(id,attempt,output,options={}){
  try{await repository.transaction(async d=>{const t=find(d,id);if(!t||t.attempt!==attempt||!['running','confirm','save_failed'].includes(t.state))return;if(t.kind==='learn')finishLearning(d,t,output.data);else await finishQuick(d,t,output,options);});unsaved.delete(id);}
  catch(error){
   if(error.code==='model')throw error;
   const current=find(await repository.internalPeek(),id);if(!current||current.attempt!==attempt||!['running','confirm','save_failed'].includes(current.state))return;
   const record={output,options,attempt,error:'解释已生成，但本地保存失败。请重新保存；不会再次调用模型。若关闭浏览器，未落盘的结果可能丢失。'};unsaved.set(id,record);
   try{await repository.transaction(d=>{const t=find(d,id);if(t&&t.attempt===attempt&&!['canceled','blocked'].includes(t.state)){t.state='save_failed';t.output=output;t.saveOptions=options;t.error=record.error;t.code='storage';stamp(t);}});}catch{}
  }
  await reconcile();await notify();
 }
 async function settleFailure(id,attempt,error){await repository.transaction(d=>{const t=find(d,id);if(!t||t.attempt!==attempt||!['preparing','running'].includes(t.state))return;const code=error.code||'model';t.state=['connection','rate-limit'].includes(code)?'blocked':'failed';t.error=errorText(error);t.code=code;stamp(t);
  if(t.kind==='learn'){const e=d.entries.find(e=>e.id===t.entryId);if(e&&!e.learning?.edited)e.learning={...e.learning,status:'failed',error:t.error};}
  if(t.state==='blocked'){(d.taskBlocks||={})[t.connection]={error:t.error,code,at:now()};for(const other of listOf(d))if(other.connection===t.connection&&other.state==='queued'){other.state='blocked';other.error=t.error;other.code=code;stamp(other);if(other.kind==='learn'){const e=d.entries.find(e=>e.id===other.entryId);if(e&&!e.learning?.edited)e.learning={...e.learning,status:'failed',error:t.error};}}}
 });await notify();}
 async function run(t,controller){const release=retainWorker();try{
  const config=taskConfig(await getSettings());if(connectionIdentity(config)!==t.connection)throw failure('提交时的连接已改变。恢复原连接后重试，或取消并重新提交。');
  if(t.kind==='quick'){const data=await repository.internalPeek();if(t.request.kind==='term'&&t.request.entryId&&!data.entries.some(e=>e.id===t.request.entryId))throw failure('表达已不存在，请重新划选。','model');if(t.regenerate){requireTargetContext(data,t.request,t.replaceContextId);requireDistinctContext(data,t.request,t.replaceContextId,t.hashes[0]);}}
  const credential=await getCredential(t.config,{signal:controller.signal});controller.signal.throwIfAborted();let payload;
  const claimed=await repository.transaction(d=>{
   const current=find(d,t.id);if(current?.attempt!==t.attempt||current.state!=='preparing')return false;
   if(t.kind==='learn'){
    const e=repository.termEntry(d,t.entryId);if(!e){current.state='canceled';return false;}
    current.canonical=e.canonical;
    const missingPronunciation=entryTargetLang(e)==='en'?!normalizeIpa(e.ipaUK)||!normalizeIpa(e.ipaUS):!e.manualReading&&!e.reading;
    payload={canonical:e.canonical,baseMeanings:e.baseMeanings,partOfSpeech:e.partOfSpeech,note:e.note,missingPronunciation,...(e.components?.length?{components:e.components}:{})};
   }else{
    payload={...t.request};const e=t.request.kind==='term'&&t.request.entryId?repository.termEntry(d,t.request.entryId):null;
    if(t.request.kind==='term'&&t.request.entryId&&!e)throw failure('表达已不存在，请重新划选。','model');
    if(e){
     if(entryTargetLang(e)!==entryTargetLang(t.config))throw failure('目标语言已改变，请切回原语言后重试。','model');
     payload.target={canonical:e.canonical,kind:e.kind};
     const senses=knownSenses(d.contexts,e.id,t.replaceContextId);
     if(senses.length)payload.knownSenses=senses;
    }
    if(t.regenerate){
     requireTargetContext(d,t.request,t.replaceContextId);requireDistinctContext(d,t.request,t.replaceContextId,t.hashes[0]);
     const c=d.contexts.find(c=>c.id===t.replaceContextId&&c.entryId===e?.id),s=d.snippets.find(s=>s.id===t.replaceContextId);
     const reading=e&&entryTargetLang(e)!=='en'?{reading:e.reading,readingKind:e.readingKind,romanization:e.romanization}:{ipaUK:e?.ipaUK||'',ipaUS:e?.ipaUS||''};
     payload.previous=e?{canonical:e.canonical,kind:e.kind,...reading,baseMeanings:e.baseMeanings,meaning:c?.meaning||'',explanation:c?.explanation||'',...(e.components?.length?{components:e.components}:{})}:s?{meaning:s.meaning,explanation:s.explanation}:null;
    }
   }
   current.state='running';current.startedAt=now();stamp(current);return true;
  });
  if(!claimed)return;
  await notify();
  const model=effectiveModel(t.config,t.kind);
  const settings={...t.config,model,...(t.config.mode==='oauth'?{oauthModel:model}:{})};
  const output=await runInference(settings,credential,t.kind,payload,{signal:controller.signal});
  controller.signal.throwIfAborted();
  if(t.kind==='quick'){
   const result=output.data;
   const matched=payload.knownSenses?.some(s=>s.id===result.matchedSenseId);
   if(!payload.knownSenses||result.senseRelation!=='new-sense'&&(!matched||!['same','nuance'].includes(result.senseRelation))){
    result.senseRelation='';result.matchedSenseId='';
   }else if(result.senseRelation==='new-sense')result.matchedSenseId='';
  }
  await saveOutput(t.id,t.attempt,output);
 }catch(error){try{await settleFailure(t.id,t.attempt,error);}catch{await notify();}}
 finally{release();if(active.get(t.id)?.task.attempt===t.attempt)active.delete(t.id);wake();}}
 async function pump(){pumping=true;try{while(requested){requested=false;
  while(active.size<2){const t=await repository.transaction(d=>{
   const queued=listOf(d).filter(t=>t.state==='queued'&&!active.has(t.id)).sort((a,b)=>a.createdAt-b.createdAt);const candidate=queued.find(t=>t.kind==='quick')||(![...active.values()].some(a=>a.task.kind==='learn')?queued.find(t=>t.kind==='learn'):null);if(!candidate)return null;
   candidate.state='preparing';candidate.attempt++;stamp(candidate);if(candidate.kind==='learn'){const e=d.entries.find(e=>e.id===candidate.entryId);if(e&&!e.learning?.edited)e.learning={...e.learning,status:'pending'};}return candidate;
  });if(!t)break;const controller=new AbortController();active.set(t.id,{task:t,controller});void run(t,controller);}
  const d=await repository.internalPeek();await setWake(active.size>0||listOf(d).some(t=>t.state==='queued'));
 }}catch{try{await setWake(true);}catch{}}finally{pumping=false;if(requested)wake();}}
 function wake(){requested=true;if(!pumping)void pump();}
 async function retry(id){await initialized();const d=await repository.internalPeek(),t=find(d,id);if(!t)throw new Error('任务已不存在。');if(t.code==='deleted-snippet'&&t.replaceContextId)throw new Error(deletionError);const buffered=unsaved.get(id);
  if(buffered||t.state==='save_failed'){await repository.transaction(d=>{const item=find(d,id);if(item){delete item.supersededBy;item.acceptedAt=nextAcceptedAt(d);}});const output=buffered?.output||t.output;if(!output)throw new Error('生成结果未能保留，请明确重新提交。');await saveOutput(id,t.attempt,output,buffered?.options||t.saveOptions);wake();return get(id);}
  await repository.transaction(d=>{const item=find(d,id);if(!item||item.code==='deleted-snippet'&&item.replaceContextId||!['failed','blocked','interrupted','canceled'].includes(item.state))return;delete (d.taskBlocks||{})[item.connection];item.state='queued';item.error='';item.code='';item.acceptedAt=nextAcceptedAt(d);delete item.supersededBy;item.deletionRevision=d.deletionRevision||0;delete item.output;stamp(item);});wake();await notify();return get(id);
 }
 async function cancel(id){await initialized();await repository.transaction(d=>{const t=find(d,id);if(!t||['done','canceled'].includes(t.state))return;t.state='canceled';t.attempt++;t.error='';delete t.output;stamp(t);if(t.kind==='learn'){const e=d.entries.find(e=>e.id===t.entryId);if(e&&!e.learning?.edited)e.learning={...e.learning,status:'failed',error:'资料补充已取消，可以稍后补充。'};}});unsaved.delete(id);active.get(id)?.controller.abort();wake();await notify();return get(id);}
 async function confirm(id,original=false){await initialized();const t=find(await repository.internalPeek(),id);if(!t||t.state!=='confirm')throw new Error('此任务已处理，请重新打开。');await saveOutput(id,t.attempt,t.output,{confirmed:true,original});wake();return get(id);}
 async function enrich(entryId){await initialized();const config=taskConfig(await getSettings());const id=await repository.transaction(d=>{const e=d.entries.find(e=>e.id===entryId);if(!e)throw new Error('表达已不存在。');const task=learningTask(d,e,config,{standalone:true,retry:true});return task.id;});if(unsaved.has(id))return retry(id);wake();await notify();return get(id);}
 async function connectionChanged({oauthOnly=false,force=false}={}){await initialized();const current=connectionIdentity(taskConfig(await getSettings()));await repository.transaction(d=>{for(const t of listOf(d))if(ACTIVE.has(t.state)&&(!oauthOnly||t.config.mode==='oauth')&&(force||t.connection!==current)){t.state='blocked';t.attempt++;t.error='提交时的连接已改变。恢复原连接后重试，或取消并重新提交。';t.code='connection';stamp(t);if(t.kind==='learn'){const e=d.entries.find(e=>e.id===t.entryId);if(e&&!e.learning?.edited)e.learning={...e.learning,status:'failed',error:t.error};}}});await reconcile();await notify();}
 async function reconcile(){const d=await repository.internalPeek();for(const [id,a] of active){const t=find(d,id);if(!t||t.attempt!==a.task.attempt||!['preparing','running'].includes(t.state))a.controller.abort();}for(const [id,output] of unsaved){const t=find(d,id);if(!t||t.state==='canceled'||t.attempt!==output.attempt)unsaved.delete(id);}wake();}
 return {initialize:initialized,submit,regenerate,get,lookup,requestConfig,list,pageTasks,observeAnchors,retry,cancel,confirm,enrich,connectionChanged,reconcile,wake};
}

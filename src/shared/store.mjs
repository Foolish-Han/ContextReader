import {emptyLibrary,keyOf,norm,safeUrl,surroundings,expressionKind,canonicalizeSourceUrl,sourceOriginKey,normalizeIpa,cleanComponents,
  ENTRY_STAGES,entryStage,metadata,GLOSS_FIELDS,SENSE_FIELDS,singleReading,senseId} from './core.mjs';
import {entryIdentityKey,entryTargetLang,entryNativeLang,languagePair,normalizeTargetLanguage} from './languages.mjs';
import {formKey} from './text.mjs';
import {MAX_LIBRARY_ENTRIES,parseWordList} from './word-list.mjs';
import {collapsedPhrase,lexicalEntry,paintForms,phraseIndex,restoredTermOccurrence} from './lexical-identity.mjs';
import {captureCloud,cloudEnvelope,mergeCloud,cloudContextKey,cloudSnippetKey,recordSnippetDeletion,
  backupSnapshot,knowledgeVersion,knowledgeExtras,learningFields,candidateFields,checkedComponents} from './cloud.mjs';

const identity=e=>entryIdentityKey(e.canonical,e.targetLanguage);
const contextFields=[...GLOSS_FIELDS,...SENSE_FIELDS];

const sameAnchors=(a,b)=>a.context===b.context&&a.before===b.before&&a.after===b.after;
const exactFields=['selected','context','before','after'];
const comparison=request=>{
  const url=safeUrl(request.source?.url),canonical=canonicalizeSourceUrl(url);
  return {url,canonical,origin:sourceOriginKey(url),tweet:canonical.match(/^https:\/\/x\.com\/[^/]+\/status\/(\d+)$/u)?.[1]||'',
    selected:keyOf(request.selected),context:norm(request.context),sentence:norm(request.sentence),before:norm(request.before),after:norm(request.after)};
};
function previewText(value) {
  let text=value.replace(/(?:^|\s|(?<=[.…]))show more$/iu,'').trimEnd();
  while(text.endsWith('…')||text.endsWith('...'))text=text.replace(/(?:…+|\.{3,})$/u,'').trimEnd();
  return text;
}
function overlap(a,b,suffix) {
  const [short,long]=a.length<=b.length?[a,b]:[b,a];
  return (suffix?long.endsWith(short):long.startsWith(short))?short.length:-1;
}
function surroundingOverlap(a,b) {
  const before=overlap(a.before,b.before,true),after=overlap(a.after,b.after,false);
  return before<0||after<0?-1:before+after;
}
// Project both sets of anchors into the text they have in common. A repeated
// word/sentence is not a match merely because the nearer characters agree.
function positionIn(text,request) {
  if(!request.selected)return null;
  const literal=request.selected.replace(/[.*+?^${}()|[\]\\]/gu,'\\$&'),pattern=new RegExp(`(?=(${literal}))`,'giu');
  let found=null;
  for(const match of text.matchAll(pattern)){
    const index=match.index,before=norm(text.slice(0,index)),after=norm(text.slice(index+match[1].length));
    if(surroundingOverlap({before,after},request)<0)continue;
    if(found)return null;
    found={index,before,after};
  }
  return found;
}
function resilientOccurrence(a,b) {
  const clip=value=>({...value,context:previewText(value.context),after:previewText(value.after)});
  const left=clip(a),right=clip(b),[preview,detail]=left.context.length<=right.context.length?[left,right]:[right,left];
  const start=preview.context?detail.context.indexOf(preview.context):-1;
  if(start>=0){
    if(detail.context.indexOf(preview.context,start+1)>=0)return false;
    const p=positionIn(preview.context,preview),d=positionIn(detail.context,detail);
    if(p&&d&&p.index+start!==d.index)return false;
    if(a.context===b.context&&(!p||!d))return false;
    if(p&&d&&preview.context.length>=25&&surroundingOverlap(preview,detail)>=12)return true;
  }
  if(a.sentence.length<20||a.sentence!==b.sentence)return false;
  const shared=surroundingOverlap(a,b);if(shared<0)return false;
  const p=positionIn(a.sentence,a),q=positionIn(b.sentence,b);
  if(!p||!q||p.index!==q.index)return false;
  if(a.context&&!positionIn(a.context,a)||b.context&&!positionIn(b.context,b))return false;
  const shorter=(x,y)=>x.length<=y.length?x:y;
  return shared>=12||!a.before&&!a.after&&!b.before&&!b.after||
    shorter(a.before,b.before)===p.before&&shorter(a.after,b.after)===p.after;
}
function resolveOccurrence(matches,request) {
  if(matches.length<=1)return matches[0]?.context||null;
  const exact=matches.filter(({value})=>value.canonical===request.canonical);
  if(exact.length===1)return exact[0].context;
  if(new Set(matches.map(({value})=>value.tweet).filter(Boolean)).size>1)return null;
  const anchor=matches.reduce((best,item)=>item.value.context.length>best.value.context.length?item:best).value;
  return matches.every(({value})=>sameAnchors(value,anchor)||resilientOccurrence(value,anchor))?matches[0].context:null;
}
function findMatchingContext(entry,contexts,hash,request) {
  const exact=hash&&contexts.find(c=>c.hash===hash||c.hashAliases?.includes(hash));
  if(exact||!request)return exact||null;
  const url=safeUrl(request.source?.url);
  const original=contexts.find(c=>safeUrl(c.source?.url)===url&&exactFields.every(k=>c[k]===request[k]));
  if(original)return original;
  const value=comparison(request),candidates=[];
  for(const context of contexts){
    const restored=keyOf(context.selected)===value.selected?context:
      formKey(request.selected).includes(formKey(context.selected))?restoredTermOccurrence(entry,context):null;
    if(!restored||keyOf(restored.selected)!==value.selected)continue;
    const saved=comparison(restored);
    if(value.canonical&&value.canonical===saved.canonical&&sameAnchors(saved,value))return context;
    if(value.origin&&value.origin===saved.origin&&(!value.tweet||!saved.tweet||value.tweet===saved.tweet))candidates.push({context,value:saved});
  }
  const crossUrl=candidates.filter(c=>value.context&&sameAnchors(c.value,value));
  if(crossUrl.length)return resolveOccurrence(crossUrl,value);
  return resolveOccurrence(candidates.filter(c=>resilientOccurrence(c.value,value)),value);
}

const newest=(a,b)=>(b.createdAt||'').localeCompare(a.createdAt||'');
function appendIndex(map,key,value) { if(!map.has(key))map.set(key,[]);map.get(key).push(value); }
function buildIndexes(data) {
  const entriesById=new Map(data.entries.map(e=>[e.id,e])),contextsByEntry=new Map(),contextsByHash=new Map();
  const snippetsById=new Map(),snippetsByHash=new Map(),snippetsByUrl=new Map(),snippetsByOrigin=new Map();
  for(const c of data.contexts){
    appendIndex(contextsByEntry,c.entryId,c);
    for(const hash of [c.hash,...(c.hashAliases||[])])if(hash&&(!contextsByHash.has(hash)||newest(c,contextsByHash.get(hash))<0))contextsByHash.set(hash,c);
  }
  for(const contexts of contextsByEntry.values())contexts.sort(newest);
  for(const s of data.snippets){
    snippetsById.set(s.id,s);
    for(const hash of [s.hash,...(s.hashAliases||[])])if(hash&&!snippetsByHash.has(hash))snippetsByHash.set(hash,s);
    const url=safeUrl(s.source?.url);
    if(!url)continue;
    for(const key of new Set([url,canonicalizeSourceUrl(url)]))appendIndex(snippetsByUrl,key,s);
    appendIndex(snippetsByOrigin,sourceOriginKey(url),s);
  }
  const entryViews=new Map();
  for(const [id,raw] of entriesById){
    const contexts=contextsByEntry.get(id)||[],view=lexicalEntry(raw,contexts);
    const origins=new Set(),registers=new Set(),senses=new Set();
    for(const c of contexts){
      const origin=sourceOriginKey(c.source?.url);
      if(origin)origins.add(origin);
      if(c.register)registers.add(c.register);
      senses.add(senseId(c));
    }
    for(const revisit of data.revisits?.[id]||[])if(revisit.origin)origins.add(revisit.origin);
    Object.assign(view,languagePair(raw),{stage:entryStage(raw),paused:entryStage(raw)==='paused',
      distinctOrigins:origins.size,distinctRegisters:registers.size,senseCount:senses.size});
    entryViews.set(id,view);
  }
  return {data,entriesById,entryViews,contextsByEntry,contextsByHash,snippetsById,snippetsByHash,snippetsByUrl,snippetsByOrigin};
}
const accents=['ipaUK','ipaUS'];
function backfillExpression(entry,expression,replace=false) {
  const lang=entryTargetLang(entry),components=cleanComponents(expression.components,lang);
  if(lang!=='en'){
    if(!entry.manualReading){
      const {reading,readingKind,romanization}=singleReading(expression,lang,components);
      if(reading&&(!entry.reading||replace))Object.assign(entry,{reading,readingKind});
      if(romanization&&(!entry.romanization||replace))entry.romanization=romanization;
    }
  }else for(const accent of accents){
    const ipa=normalizeIpa(expression[accent]),current=normalizeIpa(entry[accent]);
    // Only explicit regeneration can fill an accent the reader cleared.
    if(entry.manualIpa?.includes(accent)&&(current||!replace))continue;
    if(ipa&&(!current||replace))entry[accent]=ipa;
  }
  if(expression.partOfSpeech&&(!entry.partOfSpeech||replace))entry.partOfSpeech=expression.partOfSpeech;
  if(components.length&&(!entry.components?.length||replace))entry.components=components;
}
function newEntry(expression,aliases,pair,stage,now,learningStatus){
  return {id:crypto.randomUUID(),canonical:norm(expression.canonical),aliases,kind:expressionKind(expression),...pair,
    ...(pair.targetLanguage==='en'?{ipa:normalizeIpa(expression.ipa),ipaUK:'',ipaUS:''}:{reading:'',readingKind:'',romanization:''}),
    partOfSpeech:'',components:[],baseMeanings:expression.baseMeanings,note:expression.note,stage,paused:stage==='paused',edited:false,
    createdAt:now,updatedAt:now,contextCount:0,learning:{status:learningStatus}};
}

export function createRepository(adapter) {
  let cache, loading, indexState, queue = Promise.resolve(),changedListener=()=>{};
  const peek = async () => { if (!cache) {loading ||= Promise.resolve().then(()=>adapter.read()).then(value=>{cache=value||emptyLibrary();}).finally(()=>{loading=null;});await loading;}return cache; };
  const read = async () => structuredClone(await peek());
  const indexes=async()=>{const data=await peek();return indexState?.data===data?indexState:(indexState=buildIndexes(data));};
  const mutate=(fn,{remote=false}={})=>{
    const task=queue.then(async()=>{
      const before=await peek(),data=structuredClone(before),result=await fn(data);
      const changed=!remote&&await captureCloud(before,data);
      await adapter.write(data);cache=data;indexState=undefined;
      if(changed)queueMicrotask(()=>{Promise.resolve().then(changedListener).catch(()=>{});});
      return structuredClone(result);
    });
    queue=task.catch(()=>{});return task;
  };
  const entryIndex=(e,forms)=>({id:e.id,canonical:e.canonical,...phraseIndex(e,forms),kind:e.kind,...languagePair(e),
    ipa:e.ipa,ipaUK:e.ipaUK,ipaUS:e.ipaUS,reading:e.reading,readingKind:e.readingKind,romanization:e.romanization,
    partOfSpeech:e.partOfSpeech,components:e.components||[],baseMeanings:e.baseMeanings,
    stage:entryStage(e),paused:e.paused,contextCount:e.contextCount||0});
  function restoreLearning(raw,version){
    if(!raw||typeof raw!=='object')return {status:'empty'};
    const result=learningFields(raw,version);
    if(raw.status==='pending'||raw.status==='failed')result.status='failed';
    else if(raw.status==='ready'||result.etymology)result.status='ready';
    return result;
  }
  function setStage(id,stage,unpause=false){
    return mutate(d=>{
      if(!ENTRY_STAGES.includes(stage))throw new Error('无效的标记状态。');
      const entry=d.entries.find(e=>e.id===id);
      if(!entry)throw new Error('表达已不存在。');
      if(unpause&&entryStage(entry)!=='paused')return entry;
      Object.assign(entry,{stage,paused:stage==='paused',stageEdited:true,updatedAt:new Date().toISOString()});
      return entry;
    });
  }
  function termEntry(data,id){
    const raw=data.entries.find(e=>e.id===id);
    return raw&&lexicalEntry(raw,data.contexts.filter(c=>c.entryId===id));
  }
  function resolveEntry(data,canonical,entryId,targetLanguage='en'){
    const key=entryIdentityKey(canonical,targetLanguage);
    let raw=data.entries.find(e=>entryId?e.id===entryId:identity(e)===key);
    if(entryId&&(!raw||entryTargetLang(raw)!==targetLanguage))throw Object.assign(new Error('表达已不存在或目标语言不一致。'),{code:'model'});
    if(!raw&&!entryId&&targetLanguage==='en')raw=data.entries.find(e=>e.kind==='phrase'&&expressionKind(e)==='word'&&keyOf(collapsedPhrase(e,data.contexts.filter(c=>c.entryId===e.id))?.name)===key);
    if(!raw||raw.kind!=='phrase'||expressionKind(raw)!=='word')return raw||null;
    const contexts=data.contexts.filter(c=>c.entryId===raw.id),collapsed=collapsedPhrase(raw,contexts);
    if(collapsed){
      const {name}=collapsed;
      if(!name)throw Object.assign(new Error('旧词条混存了多个短语。请先在知识库核对原文，再单独收录。'),{code:'model'});
      if(data.entries.some(e=>e!==raw&&identity(e)===entryIdentityKey(name,targetLanguage))){
        throw Object.assign(new Error('知识库已有这条完整短语。请先核对两条记录，以免把不同历史合到一起。'),{code:'model'});
      }
      const view=lexicalEntry(raw,contexts);
      // Keep the original study material and context IDs; the old short
      // canonical and its shorter match form were the corrupted fields.
      raw.aliases=paintForms(raw,view,contexts);
      raw.canonical=name;raw.kind=view.kind;
    }
    return entryId||identity(raw)===key?raw:null;
  }
  function saveTerm(data,expression,request,hash,provider,entryId='',options={}){
    const {replace=false,contextId='',addAlias=true}=options,now=new Date().toISOString();
    const pair=languagePair({targetLanguage:options.targetLanguage??request.targetLanguage??expression.targetLanguage??provider?.targetLanguage,
      nativeLanguage:options.nativeLanguage??request.nativeLanguage??expression.nativeLanguage??provider?.nativeLanguage});
    const canonical=norm(expression.canonical),surface=norm(expression.surface||request.selected);
    if(!canonical||canonical.length>160)throw Object.assign(new Error('表达长度无效。'),{code:'model'});
    let entry=resolveEntry(data,canonical,entryId,pair.targetLanguage);
    const created=!entry;
    if(created){
      entry=newEntry(expression,[...new Set([canonical,surface])],pair,'active',now,'pending');
      data.entries.push(entry);
    }else if(!entry.contextCount&&!entry.aliases.length){
      // The first real encounter supplies the previously unobserved form.
      entry.aliases.push(entry.canonical);
      if(!entry.edited&&!entry.baseMeanings.length&&expression.baseMeanings?.length){
        entry.baseMeanings=expression.baseMeanings;entry.nativeLanguage=pair.nativeLanguage;
      }
    }
    backfillExpression(entry,expression,replace);
    if(replace&&!created){
      entry.kind=expressionKind(expression);
      const ipa=normalizeIpa(expression.ipa);if(ipa&&pair.targetLanguage==='en')entry.ipa=ipa;
      if(!entry.edited){entry.baseMeanings=expression.baseMeanings;entry.note=expression.note;entry.nativeLanguage=pair.nativeLanguage;}
    }
    if(addAlias&&surface&&!entry.aliases.some(a=>keyOf(a)===keyOf(surface)))entry.aliases.push(surface);
    const previous=replace&&data.contexts.find(c=>c.entryId===entry.id&&(contextId?c.id===contextId:c.hash===hash));
    const result={hash,...pair,meaning:expression.meaning||expression.contextMeaning||'',explanation:expression.note||'',
      uncertainty:expression.uncertainty||'',provider,...metadata(expression,contextFields)};
    if(previous){
      for(const key of contextFields)if(previous[key]&&!result[key])result[key]='';
      const aliases=entryTargetLang(previous)===pair.targetLanguage&&entryNativeLang(previous)===pair.nativeLanguage?[previous.hash,...(previous.hashAliases||[])]:[];
      Object.assign(previous,result,{hashAliases:[...new Set(aliases)],updatedAt:now});
    }else if(!data.contexts.some(c=>c.entryId===entry.id&&c.hash===hash)){
      data.contexts.push({id:crypto.randomUUID(),entryId:entry.id,...result,selected:request.selected,surface,sentence:request.sentence,
        context:request.context,before:request.before||'',after:request.after||'',source:request.source,createdAt:now});
    }
    entry.contextCount=data.contexts.filter(c=>c.entryId===entry.id).length;entry.updatedAt=now;
    return {entry,created};
  }
  return {
    // Operational tasks stay in the same atomic local transaction as their result,
    // but are never part of knowledge exports or imports.
    internal:read,
    internalPeek:peek, // Read only: mutate publishes a new cache object after the write.
    transaction:mutate,
    onKnowledgeChange:listener=>{changedListener=listener;},
    cloudStatus:async()=>{const d=await peek();return {device:d.cloudMeta?.device||'',version:d.cloudMeta?.version||0,acknowledged:d.cloudMeta?.acknowledged||0};},
    cloudPayload:()=>mutate(async d=>{await captureCloud(null,d);return {envelope:cloudEnvelope(d),device:d.cloudMeta.device,version:d.cloudMeta.version,acknowledged:d.cloudMeta.acknowledged};},{remote:true}),
    mergeCloud:envelopes=>mutate(d=>mergeCloud(d,envelopes),{remote:true}),
    acknowledgeCloud:version=>mutate(d=>{if(d.cloudMeta)d.cloudMeta.acknowledged=Math.max(d.cloudMeta.acknowledged,Math.min(version,d.cloudMeta.version));return true;},{remote:true}),
    applyTerm:saveTerm,
    termEntry,
    snapshot:async()=>backupSnapshot(await peek()),
    entrySnapshot:async()=>{
      const {data,entryViews}=await indexes();
      return structuredClone({version:knowledgeVersion(data),entries:[...entryViews.values()],contexts:data.contexts,snippets:data.snippets});
    },
    indexedLanguage:async(entryId,snippetId)=>{
      const index=await indexes();
      const saved=entryId?index.entriesById.get(entryId):index.snippetsById.get(snippetId);
      return saved&&entryTargetLang(saved);
    },
    index:async({targetLanguage='en'}={})=>{
      const index=await indexes(),lang=normalizeTargetLanguage(targetLanguage);
      index.paintIndex??=new Map();
      if(!index.paintIndex.has(lang)){
        const items=[];
        for(const e of index.entryViews.values())if(lang==='auto'||e.targetLanguage===lang)items.push(entryIndex(e,paintForms(index.entriesById.get(e.id),e,index.contextsByEntry.get(e.id)||[])));
        index.paintIndex.set(lang,items);
      }
      return structuredClone(index.paintIndex.get(lang));
    },
    passageIndex:async(url,{extraUrls=[],includeOrigin=false,targetLanguage='en'}={})=>{
      const {snippetsByUrl,snippetsByOrigin}=await indexes(),snippets=new Map(),lang=normalizeTargetLanguage(targetLanguage);
      for(const source of [url,...extraUrls])for(const snippet of snippetsByUrl.get(canonicalizeSourceUrl(source))||[])snippets.set(snippet.id,snippet);
      if(includeOrigin)for(const snippet of snippetsByOrigin.get(sourceOriginKey(url))||[])snippets.set(snippet.id,snippet);
      return structuredClone([...snippets.values()].flatMap(s=>{
        if(lang!=='auto'&&entryTargetLang(s)!==lang)return [];
        const anchor=Object.hasOwn(s,'before')&&Object.hasOwn(s,'after')?{before:s.before,after:s.after}:surroundings(s.context,s.text);
        return anchor?[{id:s.id,request:{kind:'passage',selected:s.text,context:s.context,sentence:s.sentence,...anchor,source:s.source}}]:[];
      }));
    },
    getSnippet:async id=>{
      const snippet=(await indexes()).snippetsById.get(id);
      if(!snippet)return null;
      const result=structuredClone({kind:'passage',snippet,cached:true});
      for(const candidate of result.snippet.candidates||[])candidate.targetLanguage=entryTargetLang(snippet);
      return result;
    },
    get:async(id,hash='',request=null)=>{
      const {entryViews,contextsByEntry,contextsByHash}=await indexes(),entry=entryViews.get(id);if(!entry)return null;
      const contexts=contextsByEntry.get(id)||[],exact=contextsByHash.get(hash);
      const current=exact?.entryId===id?exact:request||exact?findMatchingContext(entry,contexts,exact?hash:'',request):null;
      return structuredClone({entry,contexts,current});
    },
    cached:async (hash,entryId='')=>{
      const {snippetsByHash,contextsByHash,entryViews,contextsByEntry}=await indexes(),snippet=snippetsByHash.get(hash);
      if(snippet&&!entryId)return structuredClone({kind:'passage',snippet,cached:true});
      const indexed=contextsByHash.get(hash),current=!entryId||indexed?.entryId===entryId?indexed:
        contextsByEntry.get(entryId)?.find(c=>c.hash===hash||c.hashAliases?.includes(hash));
      const entry=entryViews.get(current?.entryId);
      return entry?structuredClone({kind:'term',entry,contexts:contextsByEntry.get(entry.id)||[],current,cached:true}):null;
    },
    saveTerm:(expression,request,hash,provider,entryId='',options)=>mutate(d=>saveTerm(d,expression,request,hash,provider,entryId,options)),
    saveSnippet:(result,request,hash,provider)=>mutate(d=>{
      let s=d.snippets.find(v=>v.hash===hash||v.hashAliases?.includes(hash));
      if(!s){
        const pair=languagePair({targetLanguage:request.targetLanguage??result.targetLanguage,nativeLanguage:request.nativeLanguage??result.nativeLanguage});
        s={id:crypto.randomUUID(),hash,...pair,text:request.selected,context:request.context,sentence:request.sentence,before:request.before||'',after:request.after||'',
          meaning:result.meaning,explanation:result.explanation,uncertainty:result.uncertainty,candidates:result.candidates,source:request.source,provider,createdAt:new Date().toISOString()};
        d.snippets.push(s);
      }
      return s;
    }),
    learning:(id,learning)=>mutate(d=>{const e=d.entries.find(e=>e.id===id);if(!e)return null;if(!e.learning?.edited)e.learning=learning;return e;}),
    setStage:(id,stage)=>setStage(id,stage),
    pause:(id,paused)=>setStage(id,paused?'paused':'active',!paused),
    readingEcho:async(id,url,contextId)=>{
      const {data,contextsByEntry}=await indexes();
      const contexts=contextsByEntry.get(id)||[],visits=data.revisits?.[id]||[];
      const origins=new Set(contexts.map(c=>sourceOriginKey(c.source?.url)).filter(Boolean));
      for(const r of visits)origins.add(r.origin);
      const origin=sourceOriginKey(url);
      if(origin)origins.add(origin);
      const previous=contexts.find(c=>c.id!==contextId);
      const visit=visits.find(r=>canonicalizeSourceUrl(r.url)!==canonicalizeSourceUrl(url));
      const recent=visit&&(!previous||visit.at>previous.createdAt);
      return {distinctOrigins:origins.size,source:recent?{url:visit.url,title:visit.title}:previous?.source,
        contextId:recent?contexts.find(c=>canonicalizeSourceUrl(c.source?.url)===canonicalizeSourceUrl(visit.url))?.id:previous?.id};
    },
    recordRevisit:(id,{url,title,sentenceHint})=>mutate(d=>{
      if(!d.entries.some(e=>e.id===id))return false;
      const safe=safeUrl(url).slice(0,1000),origin=sourceOriginKey(safe),canonical=canonicalizeSourceUrl(safe);
      if(!origin||!canonical)return false;
      const item={url:safe,origin,title:norm(title).slice(0,160),sentenceHint:norm(sentenceHint).slice(0,200),at:new Date().toISOString()};
      d.revisits??={};
      const items=d.revisits[id]??=[];
      const prior=items.findIndex(r=>r.origin===origin&&canonicalizeSourceUrl(r.url)===canonical);
      if(prior!==-1)items.splice(prior,1);
      items.unshift(item);if(items.length>20)items.pop();
      return true;
    },{remote:true}),
    edit:(id,patch)=>mutate(d=>{
      const e=d.entries.find(e=>e.id===id);if(!e)throw new Error('表达已不存在。');
      if(typeof patch.base==='string'){e.baseMeanings=patch.base.split(/[；\n]/).map(norm).filter(Boolean).slice(0,6);e.edited=true;}
      if(typeof patch.note==='string'){e.note=patch.note.slice(0,4000);e.edited=true;}
      const lang=entryTargetLang(e);
      if(lang!=='en'&&(typeof patch.reading==='string'||typeof patch.romanization==='string')){
        const pronunciation=singleReading({reading:patch.reading??e.reading??'',readingKind:patch.readingKind??e.readingKind??'',romanization:patch.romanization??e.romanization??''},lang);
        if(Object.keys(pronunciation).some(k=>pronunciation[k]!==e[k]))Object.assign(e,pronunciation,{manualReading:true});
      }
      if(lang==='en')for(const accent of accents)if(typeof patch[accent]==='string'){
        const ipa=normalizeIpa(patch[accent]);if(ipa===normalizeIpa(e[accent]))continue;
        e[accent]=ipa;
        const manual=new Set(e.manualIpa||[]);manual.add(accent);
        e.manualIpa=[...manual];
      }
      e.updatedAt=new Date().toISOString();return e;
    }),
    deleteEntry:id=>mutate(d=>{
      const entry=d.entries.find(e=>e.id===id);
      if(entry){d.deletionRevision=(d.deletionRevision||0)+1;(d.deletedEntries||=[]).push({id,canonical:identity(entry),at:Date.now(),revision:d.deletionRevision});}
      for(const t of d.tasks||[])if(t.entryId===id||t.request?.entryId===id){t.state='canceled';t.attempt++;t.updatedAt=Date.now();delete t.output;}
      delete d.revisits?.[id];
      d.entries=d.entries.filter(e=>e.id!==id);d.contexts=d.contexts.filter(c=>c.entryId!==id);return true;
    }),
    deleteContext:id=>mutate(async d=>{const c=d.contexts.find(c=>c.id===id);if(c){const entry=d.entries.find(e=>e.id===c.entryId);d.deletionRevision=(d.deletionRevision||0)+1;if(entry)(d.deletedCloudContexts||=[]).push({key:await cloudContextKey(entry.canonical,c),contextId:id,revision:d.deletionRevision});}if(c)for(const t of d.tasks||[])if(t.kind==='quick'&&(t.resultHash===c.hash||t.replaceContextId===id)){t.state='canceled';t.attempt++;t.updatedAt=Date.now();delete t.output;}d.contexts=d.contexts.filter(v=>v.id!==id);if(c){const e=d.entries.find(e=>e.id===c.entryId);if(e)e.contextCount=d.contexts.filter(v=>v.entryId===e.id).length;}return true;}),
    deleteSnippet:id=>mutate(async d=>{
      const snippet=d.snippets.find(s=>s.id===id);if(!snippet)return true;
      recordSnippetDeletion(d,await cloudSnippetKey(snippet),id);
      d.snippets=d.snippets.filter(s=>s.id!==id);return true;
    }),
    async importSeeds(input){
      const {rows,count,stage}=parseWordList(input),pair=languagePair(input);
      return mutate(async d=>{
        const byCanonical=new Map(d.entries.map(e=>[identity(e),e])),now=new Date().toISOString();
        // Check the committed library inside the write queue, before hashing
        // examples. Existing terms can still receive a gloss at capacity.
        if(d.entries.length+rows.size>MAX_LIBRARY_ENTRIES){
          let total=d.entries.length;
          for(const key of rows.keys())if(!byCanonical.has(key)&&++total>MAX_LIBRARY_ENTRIES){
            throw new Error('导入后知识库将超过 30,000 条，请减少新增词条。');
          }
        }
        let added=0,filled=0;
        for(const [key,{canonical,meaning,sentence}] of rows){
          const existing=byCanonical.get(key);
          if(existing){
            if(meaning&&!existing.edited&&!existing.baseMeanings.length){
              existing.baseMeanings=[meaning];existing.nativeLanguage=pair.nativeLanguage;existing.updatedAt=now;filled++;
            }
            continue;
          }
          // A bare headword is already paintable. No invented alias, URL,
          // background task or placeholder context for a word never seen.
          const entry=newEntry({canonical,baseMeanings:meaning?[meaning]:[],note:''},sentence?[canonical]:[],pair,stage,now,'empty');
          d.entries.push(entry);added++;
          if(!sentence)continue;
          const context={id:crypto.randomUUID(),entryId:entry.id,...pair,selected:canonical,surface:canonical,sentence,context:sentence,
            before:'',after:'',...surroundings(sentence,canonical),meaning,explanation:'',uncertainty:'',source:{url:'',title:''},
            provider:{mode:'import',model:'',service:'word-list'},createdAt:now};
          context.hash=await cloudContextKey(canonical,context);
          d.contexts.push(context);entry.contextCount=1;
        }
        return {added,merged:count-added,filled};
      });
    },
    import:incoming=>mutate(d=>{
      if(!incoming||![1,2].includes(incoming.version)||!Array.isArray(incoming.entries)||!Array.isArray(incoming.contexts)||!Array.isArray(incoming.snippets))throw new Error('这不是受支持的语境备份。');
      if(incoming.entries.length>MAX_LIBRARY_ENTRIES||incoming.contexts.length>120000||incoming.snippets.length>30000)throw new Error('备份规模超出当前导入限制。');
      const {version}=incoming,ids=new Map(),byCanonical=new Map(d.entries.map(e=>[identity(e),e]));let added=0;
      for(const raw of incoming.entries){
        if(typeof raw?.canonical!=='string'||!raw.canonical.trim()||raw.canonical.length>160)throw new Error('备份中有无效表达。');
        const extra=knowledgeExtras('entries',raw,version),lang=extra.targetLanguage,key=identity(raw);
        const components=version===2?checkedComponents(raw.components??[],lang,version):cleanComponents(raw.components);
        const learning=restoreLearning(raw.learning,version);
        let e=byCanonical.get(key);
        if(!e){
          const now=new Date().toISOString();
          e={id:crypto.randomUUID(),canonical:norm(raw.canonical),...extra,
            aliases:Array.isArray(raw.aliases)?raw.aliases.filter(v=>typeof v==='string'&&v.length<=240).slice(0,30):[norm(raw.canonical)],
            kind:['word','phrase','compound'].includes(raw.kind)?raw.kind:'word',
            ...(lang==='en'?{ipa:normalizeIpa(raw.ipa),ipaUK:'',ipaUS:''}:singleReading(raw,lang)),
            components,partOfSpeech:String(raw.partOfSpeech||'').slice(0,120),
            baseMeanings:Array.isArray(raw.baseMeanings)?raw.baseMeanings.filter(v=>typeof v==='string').map(v=>v.slice(0,400)).slice(0,6):[],
            note:String(raw.note||'').slice(0,4000),paused:extra.stage==='paused',edited:!!raw.edited,
            ...(raw.stageEdited||extra.stage!=='active'?{stageEdited:true}:{}),createdAt:String(raw.createdAt||now),updatedAt:now,contextCount:0,learning};
          d.entries.push(e);byCanonical.set(key,e);added++;
        }else{
          if(!e.stageEdited&&(raw.stageEdited||extra.stage!=='active'))Object.assign(e,{stage:extra.stage,paused:extra.stage==='paused',stageEdited:true});
          if(!e.manualReading&&raw.manualReading)Object.assign(e,singleReading(raw,lang),{manualReading:true});
          if(!e.learning?.edited&&learning.edited)e.learning=learning;
        }
        const importedManual=Array.isArray(raw.manualIpa)?accents.filter(accent=>!e[accent]&&raw.manualIpa.includes(accent)&&normalizeIpa(raw[accent])):[];
        backfillExpression(e,{...raw,components});
        if(importedManual.length)e.manualIpa=[...new Set([...(e.manualIpa||[]),...importedManual])];
        ids.set(raw.id,e);
      }
      const seenContexts=new Set(d.contexts.map(c=>c.entryId+':'+c.hash)),seenSnippets=new Set(d.snippets.flatMap(s=>[s.hash,...(s.hashAliases||[])]));
      for(const group of ['contexts','snippets'])for(const raw of incoming[group]){
        const isTerm=group==='contexts',entry=isTerm&&ids.get(raw.entryId),extra=knowledgeExtras(group,raw,version);
        if(isTerm&&!entry||!isTerm&&typeof raw.text!=='string'||typeof raw.hash!=='string')continue;
        if(isTerm&&entryTargetLang(entry)!==extra.targetLanguage)throw new Error('备份中的语境与表达语言不一致。');
        const hash=raw.hash.slice(0,100),key=isTerm?entry.id+':'+hash:hash,seen=isTerm?seenContexts:seenSnippets;
        const candidates=!isTerm&&Array.isArray(raw.candidates)?raw.candidates.slice(0,8).filter(c=>typeof c?.canonical==='string'&&typeof c.surface==='string').map(c=>candidateFields(c,extra.targetLanguage,version)):[];
        if(seen.has(key))continue;
        seen.add(key);
        const hashAliases=Array.isArray(raw.hashAliases)?raw.hashAliases.filter(v=>typeof v==='string'&&/^[a-f0-9]{64}$/.test(v)).slice(0,isTerm?8:24):[];
        if(!isTerm)for(const alias of hashAliases)seen.add(alias);
        const record={id:crypto.randomUUID(),hash,hashAliases,...extra,context:String(raw.context||'').slice(0,3200),sentence:String(raw.sentence||raw.text||'').slice(0,2200),
          meaning:String(raw.meaning||'').slice(0,4000),explanation:String(raw.explanation||'').slice(0,4000),uncertainty:String(raw.uncertainty||'').slice(0,1000),
          source:{url:safeUrl(raw.source?.url),title:String(raw.source?.title||'').slice(0,240)},
          provider:raw.provider&&typeof raw.provider==='object'?{mode:String(raw.provider.mode||'import').slice(0,60),model:String(raw.provider.model||'').slice(0,160),service:String(raw.provider.service||'').slice(0,160)}:{mode:'import',model:'',service:'import'},
          createdAt:String(raw.createdAt||new Date().toISOString())};
        if(isTerm||typeof raw.before==='string'&&typeof raw.after==='string')Object.assign(record,{before:String(raw.before||'').slice(-400),after:String(raw.after||'').slice(0,400)});
        if(isTerm)Object.assign(record,{entryId:entry.id,selected:String(raw.selected||'').slice(0,1600),surface:String(raw.surface||'').slice(0,240)});
        else Object.assign(record,{text:raw.text.slice(0,1600),candidates});
        d[group].push(record);
      }
      const counts=new Map();for(const c of d.contexts)counts.set(c.entryId,(counts.get(c.entryId)||0)+1);
      for(const e of d.entries)e.contextCount=counts.get(e.id)||0;return {added,total:d.entries.length};
    })
  };
}
export function indexedAdapter() {
  let opening;
  const open=()=>opening ||= new Promise((resolve,reject)=>{const r=indexedDB.open('context-reader',1);r.onupgradeneeded=()=>r.result.createObjectStore('library');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});
  return {async read(){const db=await open();return new Promise((resolve,reject)=>{const r=db.transaction('library').objectStore('library').get('main');r.onsuccess=()=>resolve(r.result);r.onerror=()=>reject(r.error);});},async write(value){const db=await open();return new Promise((resolve,reject)=>{const t=db.transaction('library','readwrite');t.objectStore('library').put(value,'main');t.oncomplete=()=>resolve();t.onerror=()=>reject(new Error('本地保存失败，请导出已有资料并检查存储空间。'));t.onabort=()=>reject(new Error('本地保存中断，资料尚未写入。'));});}};
}

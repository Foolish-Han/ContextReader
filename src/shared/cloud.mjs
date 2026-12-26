import {digest,keyOf,norm,safeUrl,cleanComponents,COMPONENT_LIMITS,MAX_COMPONENTS,ENTRY_STAGES,entryStage,
  metadata,READING_FIELDS,GLOSS_FIELDS,SENSE_FIELDS,exampleTarget,exampleNative,normalizeIpa,singleReading} from './core.mjs';
import {entryIdentityKey,entryTargetLang,entryNativeLang,languagePair,TARGET_LANGUAGES,NATIVE_LANGUAGES} from './languages.mjs';

const FIELDS_V1={
 entries:['canonical','aliases','kind','ipa','ipaUK','ipaUS','partOfSpeech','baseMeanings','note','paused','edited','learning','createdAt'],
 contexts:['entryKey','hash','hashAliases','selected','surface','sentence','context','before','after','meaning','explanation','uncertainty','source','provider','createdAt'],
 snippets:['hash','text','context','sentence','before','after','meaning','explanation','uncertainty','candidates','source','provider','createdAt']
};
const languages=['targetLanguage','nativeLanguage'];
const optional={entries:['stage',...languages,...READING_FIELDS,'manualReading'],contexts:[...languages,...GLOSS_FIELDS,...SENSE_FIELDS],snippets:languages};
const groups=Object.keys(FIELDS_V1);
const FIELDS_V2=Object.fromEntries(groups.map(group=>[group,[...FIELDS_V1[group],...optional[group]]]));
const optionalField=(group,name)=>optional[group].includes(name)||group==='snippets'&&['before','after'].includes(name);
const text=(v,n=4000)=>String(v??'').slice(0,n);
const source=v=>({url:safeUrl(v?.url),title:text(v?.title,240)});
const provider=v=>({mode:text(v?.mode,60),model:text(v?.model,160),service:text(v?.service,160)});
const plainObject=v=>v!==null&&typeof v==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
const invalidField=()=>new Error('知识字段校验失败，未覆盖本机数据。');
const otherPair=v=>entryTargetLang(v)!=='en'||entryNativeLang(v)!=='zh-CN';
const newExample=ex=>plainObject(ex)&&('target' in ex||'native' in ex);
const hasReading=v=>v.reading||v.romanization||v.readingKind||v.manualReading||v.components?.some(c=>c?.reading||c?.romanization);
const hasGloss=v=>GLOSS_FIELDS.some(k=>v[k]);
function needsV2(group,v){
 if(otherPair(v))return true;
 if(group==='entries')return ['internalized','dimmed'].includes(v.stage)||hasReading(v)||v.learning?.registerContrast||v.learning?.examples?.some(newExample);
 if(group==='contexts')return hasGloss(v)||v.senseRelation||v.matchedSenseId;
 return v.candidates?.some(c=>hasReading(c)||hasGloss(c));
}
export const knowledgeVersion=d=>groups.some(group=>d[group].some(v=>needsV2(group,v)))?2:1;

// Backup and cloud readers share the same bounded, typed additions. Legacy
// backup fields remain tolerant, but never import arbitrary object properties.
export function knowledgeExtras(group,v,version){
 if(v.targetLanguage!==undefined&&!TARGET_LANGUAGES.includes(v.targetLanguage)||v.nativeLanguage!==undefined&&!NATIVE_LANGUAGES.includes(v.nativeLanguage))throw invalidField();
 if(version===1&&needsV2(group,v))throw invalidField();
 const result=languagePair(v);
 if(group==='entries'){
  if(v.stage!==undefined&&!ENTRY_STAGES.includes(v.stage)||v.manualReading!==undefined&&typeof v.manualReading!=='boolean'||v.stageEdited!==undefined&&typeof v.stageEdited!=='boolean')throw invalidField();
  result.stage=entryStage(v);
  if(v.manualReading!==undefined)result.manualReading=v.manualReading;
  Object.assign(result,metadata(v,READING_FIELDS));
 }else if(group==='contexts')Object.assign(result,metadata(v,GLOSS_FIELDS),metadata(v,SENSE_FIELDS));
 return result;
}
export function learningFields(v,version=2){
 const etymologySource=safeUrl(v?.etymologySource),examples=[];
 for(const x of (Array.isArray(v?.examples)?v.examples:[]).slice(0,4)){
  if(!plainObject(x))throw invalidField();
  if(newExample(x)){
   if(version!==2||typeof x.target!=='string'||typeof x.native!=='string'||x.target.length>1500||x.native.length>1500)throw invalidField();
   examples.push({target:exampleTarget(x),native:exampleNative(x)});
  }else examples.push({english:text(exampleTarget(x),1500),chinese:text(exampleNative(x),1500)});
 }
 const result={status:v?.usage||v?.memory||examples.length||v?.registerContrast?'ready':'empty',usage:text(v?.usage),memory:text(v?.memory),
  etymology:etymologySource?text(v?.etymology):'',etymologySource,examples};
 if(v?.registerContrast!==undefined){
  if(version!==2)throw invalidField();
  const {registerContrast}=metadata(v,['registerContrast']);
  if(registerContrast)result.registerContrast=registerContrast;
 }
 if(v?.edited===true)result.edited=true;
 return result;
}
const componentFields={...COMPONENT_LIMITS,reading:160,romanization:160};
export function checkedComponents(items,lang,version){
 const allowed=version===2?componentFields:COMPONENT_LIMITS;
 if(!Array.isArray(items)||items.length>MAX_COMPONENTS||items.some(c=>!plainObject(c)||!Object.keys(COMPONENT_LIMITS).every(k=>Object.hasOwn(c,k))||
    !Object.entries(c).every(([k,v])=>Object.hasOwn(allowed,k)&&typeof v==='string'&&v.length<=allowed[k])||!c.word.trim()))throw new Error('云端拆解字段校验失败，未覆盖本机数据。');
 return cleanComponents(items,lang);
}
export function candidateFields(v,lang,version){
 if(!plainObject(v))throw invalidField();
 const components=version===2&&v.components!==undefined?checkedComponents(v.components,lang,version):cleanComponents(v.components,lang);
 if(version===1&&(GLOSS_FIELDS.some(k=>Object.hasOwn(v,k))||READING_FIELDS.some(k=>Object.hasOwn(v,k))||hasReading(v)))throw invalidField();
 const gloss=metadata(v,GLOSS_FIELDS);
 for(const key of GLOSS_FIELDS)if(!gloss[key])delete gloss[key];
 if(lang==='en'&&version===2)metadata(v,READING_FIELDS);
 const pronunciation=lang==='en'?{ipa:normalizeIpa(v.ipa),ipaUK:normalizeIpa(v.ipaUK),ipaUS:normalizeIpa(v.ipaUS)}:singleReading(v,lang,components);
 return {canonical:text(v.canonical,160),surface:text(v.surface,240),kind:['word','phrase','compound'].includes(v.kind)?v.kind:'word',...pronunciation,
  partOfSpeech:text(v.partOfSpeech,120),baseMeanings:(Array.isArray(v.baseMeanings)?v.baseMeanings:[]).slice(0,6).map(x=>text(x,400)),
  meaning:text(v.meaning),note:text(v.note),...gloss,...(components.length?{components}:{})};
}
function field(name,value,lang,version){
 if(name==='source')return source(value);
 if(name==='provider')return provider(value);
 if(name==='learning')return learningFields(value,version);
 if(name==='candidates')return (Array.isArray(value)?value:[]).slice(0,8).map(v=>candidateFields(v,lang,version));
 if(['aliases','hashAliases','baseMeanings'].includes(name)){
  const items=[...new Set((Array.isArray(value)?value:[]).filter(x=>typeof x==='string').map(x=>text(x,name==='baseMeanings'?400:240)))];
  if(name!=='baseMeanings')items.sort();
  return items.slice(0,name==='baseMeanings'?6:name==='aliases'?40:24);
 }
 if(['paused','edited'].includes(name))return !!value;
 if(name==='canonical'&&(typeof value!=='string'||!norm(value)||value.length>160))throw invalidField();
 if(name==='entryKey'&&(typeof value!=='string'||value.length>(version===1?160:200)))throw invalidField();
 return text(value,({canonical:160,entryKey:200,hash:100,kind:20,ipa:160,ipaUK:160,ipaUS:160,partOfSpeech:120,createdAt:40,selected:1600,surface:240,sentence:2200,context:3200,before:400,after:400,uncertainty:1000,text:1600})[name]||4000);
}

// Local IDs, alias order and pending/failed learning status belong in a backup,
// not in Drive. Select fields rather than serializing operational state.
export function backupSnapshot(d){
 const backup={version:knowledgeVersion(d)};
 for(const group of groups)backup[group]=d[group].map(raw=>{
  const item={id:raw.id};
  for(const key of FIELDS_V2[group])if(key!=='entryKey'&&Object.hasOwn(raw,key))item[key]=raw[key];
  if(raw.updatedAt)item.updatedAt=raw.updatedAt;
  if(group==='entries'){
   item.contextCount=raw.contextCount;
   item.components=cleanComponents(raw.components,entryTargetLang(raw));
   if(raw.manualIpa)item.manualIpa=raw.manualIpa.filter(k=>accentField(k));
   if(raw.stageEdited)item.stageEdited=true;
   if(raw.learning){
    item.learning=learningFields(raw.learning);
    for(const name of Object.keys(item.learning))if(!Object.hasOwn(raw.learning,name))delete item.learning[name];
    item.learning.status=raw.learning.status;
   }
  }else{
   if(group==='contexts')item.entryId=raw.entryId;
   if(raw.hashAliases)item.hashAliases=raw.hashAliases;
   item.source=source(raw.source);item.provider=provider(raw.provider);
   if(group==='snippets')item.candidates=field('candidates',raw.candidates,entryTargetLang(raw));
  }
  return item;
 });
 return structuredClone(backup);
}
const stampOrder=(a,b)=>a[0]-b[0]||a[1].localeCompare(b[1]);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const accentField=name=>name==='ipaUK'||name==='ipaUS';
const manualMeaning=name=>name==='baseMeanings'||name==='note';
const manualProtected=name=>manualMeaning(name)||accentField(name)||READING_FIELDS.includes(name)||['stage','paused','learning'].includes(name);
function winner(a,b,name){if(!a)return b;if(!b)return a;
 if(manualProtected(name)&&!!a.manual!==!!b.manual)return a.manual?a:b;
 const order=stampOrder(a.stamp,b.stamp),selected=order>=0?a:b;
 // v0.7.5 can echo the same register after dropping newer optional metadata.
 if(!order&&name==='candidates')return {...a,value:a.value.map((candidate,i)=>{
  const {components,...base}=b.value[i]||{};
  return !candidate.components?.length&&components?.length&&same(candidate,base)?{...candidate,components}:candidate;
 })};
 if(name==='aliases'||name==='hashAliases')return {...selected,value:[...new Set([...a.value,...b.value])].sort().slice(0,name==='aliases'?40:24)};
 if(name==='createdAt')return {...selected,value:[a.value,b.value].filter(Boolean).sort()[0]||''};
 if(name==='edited'||name==='manualReading')return {...selected,value:!!a.value||!!b.value};
 return selected;
}
// A read projection, not a register: a legacy unpause can leave a dimmed or
// internalized stage intact without becoming the author of that stage.
function pairedStage({stage,paused}){
 const latest=winner(stage,paused,'stage');
 if(latest===stage)return {value:stage.value,manual:stage.manual};
 const retained=stage&&stage.value!=='paused'?stage.value:'active';
 return {value:paused.value?'paused':retained,manual:paused.manual};
}
function languageDigest(parts,value){
 if(otherPair(value))parts.push(entryTargetLang(value),entryNativeLang(value));
 return digest(JSON.stringify(parts));
}
export function cloudContextKey(canonical,c){return languageDigest([keyOf(canonical),...['selected','sentence','context','before','after'].map(k=>norm(c[k])),safeUrl(c.source?.url),provider(c.provider)],c);}
export function cloudSnippetKey(s){return languageDigest([s.text,s.context,s.sentence,safeUrl(s.source?.url),provider(s.provider),...(Object.hasOwn(s,'before')&&Object.hasOwn(s,'after')?[norm(s.before),norm(s.after)]:[])],s);}
export function recordSnippetDeletion(d,key,snippetId,cloudStamp='') {
 const deleted=d.deletedCloudSnippets||=[];
 if(cloudStamp&&deleted.some(t=>t.cloudStamp===cloudStamp))return;
 const revision=d.deletionRevision=(d.deletionRevision||0)+1;
 deleted.push({key,snippetId,revision,...(cloudStamp?{cloudStamp}:{})});
 if(snippetId)for(const t of d.tasks||[])if(t.code!=='deleted-snippet'&&(t.replaceContextId===snippetId||t.snippetId===snippetId)){
  t.state='canceled';t.attempt++;t.code='deleted-snippet';t.error='这条句段解释已删除。';t.updatedAt=Date.now();delete t.output;
 }
}
const identity=e=>entryIdentityKey(e.canonical,e.targetLanguage);
async function flatten(data){
 const records=new Map(),entries=new Map(data.entries.map(e=>[e.id,e]));
 for(const group of groups)for(const raw of data[group]){
  const entry=group==='entries'?raw:entries.get(raw.entryId);
  if(group==='contexts'&&!entry)continue;
  const key=group==='entries'?identity(raw):group==='contexts'?await cloudContextKey(entry.canonical,raw):await cloudSnippetKey(raw);
  const id=group+':'+(group==='entries'?await digest(key):key),lang=entryTargetLang(raw),values={},manual=new Set();
  for(const name of FIELDS_V1[group]){
   if(optionalField(group,name)&&!Object.hasOwn(raw,name))continue;
   const value=name==='entryKey'?identity(entry):name==='hashAliases'?[...(raw.hashAliases||[]),raw.hash].filter(Boolean):raw[name];
   values[name]=field(name,value,lang);
  }
  const extra=knowledgeExtras(group,raw,2);
  for(const name of optional[group]){
   if(extra[name]!==undefined)values[name]=extra[name];
  }
  if(group==='entries'){
   values.paused=values.stage==='paused';
   if(raw.stageEdited||values.stage!=='active'){manual.add('stage');manual.add('paused');}
   if(raw.edited){manual.add('baseMeanings');manual.add('note');}
   for(const name of raw.manualIpa||[])if(accentField(name))manual.add(name);
   if(raw.manualReading)for(const name of READING_FIELDS){manual.add(name);values[name]??='';}
   if(raw.learning?.edited)manual.add('learning');
  }
  records.set(id,{id,group,key,values,manual,localId:raw.id,...(group==='entries'?{components:cleanComponents(raw.components,lang)}:{})});
 }
 return records;
}
function meta(d){const m=d.cloudMeta||={device:crypto.randomUUID(),clock:0,version:0,acknowledged:0,documents:{}};m.entryComponents||={};return m;}
const nextStamp=m=>[m.clock=Math.max(Date.now(),m.clock+1),m.device];
const signature=d=>JSON.stringify([d.entries,d.contexts,d.snippets]);
const afterReset=(doc,stamp)=>!doc.reset||stampOrder(stamp,doc.reset)>0;
// Capture ONLY knowledge fields. Tokens, settings, task records and in-flight
// learning state never cross the Drive boundary.
export async function captureCloud(before,d){
 const existed=!!d.cloudMeta,m=meta(d);if(existed&&before&&signature(before)===signature(d))return false;
 const current=await flatten(d),previous=before?await flatten(before):new Map();let changed=false;
 for(const [id,record] of current){let doc=m.documents[id];const old=previous.get(id);
  if(!doc){doc=m.documents[id]={id,group:record.group,key:record.key,present:{value:true,stamp:nextStamp(m)},fields:{}};changed=true;}
  else if(old&&old.localId!==record.localId&&record.group==='entries'){
   // A repaired old phrase moved out of this key. An independently saved
   // word must not inherit old aliases or manual registers on another device.
   const reset=nextStamp(m);
   doc=m.documents[id]={id,group:record.group,key:record.key,reset,present:{value:true,stamp:nextStamp(m)},fields:{}};
   delete m.entryComponents[id];changed=true;
  }else if(!old&&!doc.present.value){doc.present={value:true,stamp:nextStamp(m)};doc.fields={};delete m.entryComponents[id];changed=true;}
  if(record.group==='entries'){
   const prior=doc.fields.paused&&pairedStage(doc.fields),manual=record.manual.has('stage'),value=record.values.stage;
   if(!prior||prior.value!==value||!!prior.manual!==manual){
    const stage={value,stamp:nextStamp(m),...(manual?{manual:true}:{})};
    doc.fields.stage=stage;doc.fields.paused={...stage,value:value==='paused'};changed=true;
   }
  }
  for(const [name,value] of Object.entries(record.values)){
   if(name==='stage'||name==='paused')continue;
   const prior=doc.fields[name],manual=record.manual.has(name);
   if(prior&&!!prior.manual===manual&&(same(prior.value,value)||old&&same(old.values[name],value)))continue;
   if(!prior&&!manual&&optional[record.group].includes(name)&&(!value||name==='targetLanguage'&&value==='en'||name==='nativeLanguage'&&value==='zh-CN'))continue;
   doc.fields[name]={value,stamp:nextStamp(m),...(manual?{manual:true}:{})};changed=true;
  }
  if(record.components?.length){
   const prior=m.entryComponents[id];
   if(!prior||!afterReset(doc,prior.stamp)||!same(prior.value,record.components)){
    m.entryComponents[id]={value:record.components,stamp:nextStamp(m)};changed=true;
   }
  }
 }
 for(const [id,record] of previous)if(!current.has(id)&&m.documents[id]?.present.value!==false){
  const stamp=nextStamp(m);
  m.documents[id]={id,group:record.group,key:record.key,present:{value:false,stamp},reset:stamp,fields:{}};
  delete m.entryComponents[id];changed=true;
  if(record.group==='snippets'){
   const deletion=d.deletedCloudSnippets?.findLast(t=>t.key===record.key&&!t.cloudStamp);
   if(deletion)deletion.cloudStamp=JSON.stringify(stamp);
  }
 }
 if(changed)m.version++;return changed;
}
export function cloudEnvelope(d){
 const m=meta(d),docs=Object.values(m.documents);
 // v1 has just one clock. Collapsing a retained manual stage and a later
 // legacy unpause would re-author even an explicit active at the relay.
 const requiresV2=docs.some(({key,fields:{stage,paused}})=>key.length>160||
  stage?.manual&&stage.value!=='paused'&&paused.manual&&!paused.value&&stampOrder(stage.stamp,paused.stamp)!==0);
 const version=requiresV2?2:knowledgeVersion(d);
 const documents=docs.map(doc=>{
  if(!doc.present.value)return {...doc,fields:{}};
  const fields={...doc.fields};
  // Relay the two independently merged registers verbatim. In v1 an explicit
  // manual false means "set active"; do not upgrade a legacy unpause to it.
  if(version===1){
   if(fields.paused?.manual&&!fields.paused.value&&!fields.stage?.manual)fields.paused={value:false,stamp:fields.paused.stamp};
   for(const key of optional[doc.group])delete fields[key];
  }
  return {...doc,fields};
 });
 const componentRegisters=Object.entries(m.entryComponents).filter(([id,register])=>{
  const doc=m.documents[id];return doc?.group==='entries'&&doc.present.value&&register.value.length&&afterReset(doc,register.stamp);
 });
 return {format:'context-reader-sync',version,device:m.device,documents,...(componentRegisters.length?{extensions:{entryComponents:Object.fromEntries(componentRegisters)}}:{})};
}
function validatedEnvelope(input){
 if(input?.format!=='context-reader-sync'||![1,2].includes(input.version)||!Array.isArray(input.documents)||input.documents.length>180000)throw new Error('Google 云端知识格式不受支持，未覆盖本机数据。');
 const {version}=input,fields=version===1?FIELDS_V1:FIELDS_V2;
 const validStamp=s=>Array.isArray(s)&&s.length===2&&Number.isSafeInteger(s[0])&&s[0]>=0&&s[0]<Date.now()+366*86400000&&typeof s[1]==='string'&&/^[a-zA-Z0-9-]{1,100}$/.test(s[1]);
 const documents=[];
 for(const raw of input.documents){
  if(!raw||!Object.hasOwn(fields,raw.group)||typeof raw.id!=='string'||!new RegExp('^'+raw.group+':[a-f0-9]{64}$').test(raw.id)||typeof raw.key!=='string'||raw.key.length>(version===1?160:200)||
     version===2&&raw.group==='entries'&&raw.key.startsWith('lang:')&&!/^lang:(?:ja|es|fr|de|ko|ru|pt|it|zh|ar):.+$/u.test(raw.key)||
     typeof raw.present?.value!=='boolean'||!validStamp(raw.present.stamp)||!plainObject(raw.fields)||raw.reset&&!validStamp(raw.reset))throw new Error('云端有无效记录，未覆盖本机数据。');
  const doc={id:raw.id,group:raw.group,key:raw.key,present:{value:raw.present.value,stamp:raw.present.stamp},fields:{},...(raw.reset?{reset:raw.reset}:!raw.present.value?{reset:raw.present.stamp}:{})};
  const additions={};
  for(const [name,register] of Object.entries(raw.fields)){
   if(!fields[raw.group].includes(name)||!plainObject(register)||!validStamp(register.stamp)||register.manual!==undefined&&typeof register.manual!=='boolean')throw invalidField();
   if(!Object.hasOwn(register,'value'))throw invalidField();
   if(optional[raw.group].includes(name))additions[name]=register.value;
  }
  const extra=knowledgeExtras(raw.group,additions,version);
  for(const [name,register] of Object.entries(raw.fields)){
   const value=optional[raw.group].includes(name)?extra[name]:field(name,register.value,extra.targetLanguage,version);
   if(name==='paused'&&typeof register.value!=='boolean')throw invalidField();
   // Old clients did not stamp manual intent. Their initial false precedes
   // createdAt; a later unpause or any true is an explicit edit.
   const legacyPause=version===1&&name==='paused'&&(value||validStamp(raw.fields.createdAt?.stamp)&&stampOrder(register.stamp,raw.fields.createdAt.stamp)>0);
   const manual=raw.group==='entries'&&(register.manual&&manualProtected(name)||legacyPause||name==='learning'&&value.edited);
   doc.fields[name]={value,stamp:register.stamp,...(manual?{manual:true}:{})};
  }
  if(doc.present.value&&fields[doc.group].some(name=>!optionalField(doc.group,name)&&!doc.fields[name]))throw new Error('云端记录不完整，未覆盖本机数据。');
  if(doc.present.value&&doc.group==='entries'){
   if(entryIdentityKey(doc.fields.canonical.value,extra.targetLanguage)!==doc.key)throw new Error('云端表达名校验失败。');
   // Remember an actual legacy pause as a stage, not just a projected boolean.
   // Otherwise the next unpause can revive a superseded internalized stage.
   // An explicit manual bit on v1 false is the v2 writer's deliberate active
   // transition; an old client's bare false must not undo dimming.
   const {paused}=doc.fields;
   if(version===1&&(paused.value||raw.fields.paused.manual))doc.fields.stage={...paused,value:paused.value?'paused':'active'};
  }
  documents.push(doc);
 }
 const entryComponents=[];
 if(Object.hasOwn(input,'extensions')){
  const invalid=()=>new Error('云端拆解字段校验失败，未覆盖本机数据。');
  const extension=input.extensions;
  if(!plainObject(extension)||Object.keys(extension).some(key=>key!=='entryComponents'))throw invalid();
  if(Object.hasOwn(extension,'entryComponents')){
   const registers=extension.entryComponents;
   if(!plainObject(registers))throw invalid();
   const entries=new Map(documents.filter(doc=>doc.group==='entries'&&doc.present.value).map(doc=>[doc.id,doc]));
   for(const [id,register] of Object.entries(registers)){
    const entry=entries.get(id);
    if(!entry||!plainObject(register)||Object.keys(register).length!==2||!validStamp(register.stamp)||!register.value?.length)throw invalid();
    const value=checkedComponents(register.value,entry.fields.targetLanguage?.value||'en',version);
    entryComponents.push({id,present:entry.present.stamp,register:{value,stamp:register.stamp}});
   }
  }
 }
 return {documents,entryComponents};
}
export function validateCloud(input){return validatedEnvelope(input).documents;}
export async function mergeCloud(d,envelopes){
 const batches=envelopes.map(validatedEnvelope),m=meta(d);
 const priorPresent=new Map(Object.values(m.documents).filter(doc=>doc.group==='entries').map(doc=>[doc.key,doc.present.stamp]));
 let changed=false;
 for(const {documents} of batches)for(const incoming of documents){
  if(incoming.id!==incoming.group+':'+(incoming.group==='entries'?await digest(incoming.key):incoming.key))throw new Error('云端表达身份不一致。');
  const previous=m.documents[incoming.id];if(!previous){m.documents[incoming.id]=structuredClone(incoming);changed=true;}
  else{
   const floor=[previous.reset,incoming.reset].filter(Boolean).sort(stampOrder).at(-1),joined={...previous,present:winner(previous.present,incoming.present,'present'),fields:{},...(floor?{reset:floor}:{})};
   for(const name of new Set([...Object.keys(previous.fields),...Object.keys(incoming.fields)])){
    const a=previous.fields[name],b=incoming.fields[name],keptA=a&&(!floor||stampOrder(a.stamp,floor)>0)?a:null,keptB=b&&(!floor||stampOrder(b.stamp,floor)>0)?b:null;
    const selected=winner(keptA,keptB,name);if(selected)joined.fields[name]=selected;
   }
   if(!joined.present.value)joined.fields={};if(!same(previous,joined)){m.documents[incoming.id]=joined;changed=true;}
   if(m.entryComponents[incoming.id]&&(!joined.present.value||!afterReset(joined,previous.present.stamp))){delete m.entryComponents[incoming.id];changed=true;}
  }
  for(const register of [incoming.present,...Object.values(incoming.fields)])m.clock=Math.max(m.clock,register.stamp[0]);
 }
 for(const {entryComponents} of batches)for(const {id,present,register} of entryComponents){
  m.clock=Math.max(m.clock,register.stamp[0]);
  const doc=m.documents[id],previous=m.entryComponents[id];
  if(doc.present.value&&afterReset(doc,present)&&afterReset(doc,register.stamp)&&(!previous||stampOrder(register.stamp,previous.stamp)>0)){
   m.entryComponents[id]=structuredClone(register);changed=true;
  }
 }
 if(!changed)return false;
 const previousEntries=new Map(d.entries.map(e=>[identity(e),e])),previousSnippets=new Map(d.snippets.map(s=>[s.id,s])),previousRecords=await flatten(d),localIds=new Map([...previousRecords].map(([id,r])=>[id,r.localId]));
 const entries=[],contexts=[],snippets=[],entriesByKey=new Map();
 const values=doc=>Object.fromEntries(Object.entries(doc.fields).map(([name,reg])=>[name,structuredClone(reg.value)]));
 for(const doc of Object.values(m.documents))if(doc.group==='entries'&&doc.present.value){
  const v=values(doc);if(!v.canonical||identity(v)!==doc.key)throw new Error('云端表达名校验失败。');
  const prior=priorPresent.get(doc.key),existing=prior&&!afterReset(doc,prior)?null:previousEntries.get(doc.key),register=m.entryComponents[doc.id];
  const stage=pairedStage(doc.fields),manualIpa=['ipaUK','ipaUS'].filter(accent=>doc.fields[accent]?.manual);
  const entry={...v,...languagePair(v),stage:stage.value,paused:stage.value==='paused',...(stage.manual?{stageEdited:true}:{}),
   components:register&&afterReset(doc,register.stamp)?structuredClone(register.value):[],...(manualIpa.length?{manualIpa}:{}),
   id:existing?.id||crypto.randomUUID(),contextCount:0,updatedAt:new Date(Math.max(doc.present.stamp[0],register?.stamp[0]||0,...Object.values(doc.fields).map(r=>r.stamp[0]))).toISOString()};
  if(READING_FIELDS.some(k=>doc.fields[k]?.manual))entry.manualReading=true;
  if(doc.fields.learning.manual)entry.learning.edited=true;
  if(existing?.learning?.status==='pending'&&!entry.learning.edited)entry.learning={...entry.learning,status:'pending',refreshing:!!entry.learning.usage};
  entries.push(entry);entriesByKey.set(doc.key,entry);
 }
 for(const doc of Object.values(m.documents))if(doc.group!=='entries'&&doc.present.value){
  const v=values(doc),id=localIds.get(doc.id)||crypto.randomUUID();
  if(doc.group==='contexts'){
   const entry=entriesByKey.get(v.entryKey);if(!entry)continue;
   if(entryTargetLang(entry)!==entryTargetLang(v)||await cloudContextKey(entry.canonical,v)!==doc.key)throw new Error('云端语境身份校验失败。');
   delete v.entryKey;contexts.push({...v,...languagePair(v),id,entryId:entry.id});entry.contextCount++;
  }else{
   const previous=previousSnippets.get(id),hashAliases=[...new Set([previous?.hash,...(previous?.hashAliases||[])])].filter(hash=>hash&&hash!==v.hash).slice(0,24);
   snippets.push({...v,...languagePair(v),id,...(hashAliases.length?{hashAliases}:{})});
  }
 }
 // Remote deletions invalidate local in-flight callbacks exactly like a local
 // deletion. Field updates alone cannot resurrect a tombstoned expression.
 for(const doc of Object.values(m.documents))if(!doc.present.value&&doc.group==='entries'){
  const existing=previousEntries.get(doc.key);if(!(d.deletedEntries||[]).some(t=>t.cloudStamp===JSON.stringify(doc.present.stamp))){d.deletionRevision=(d.deletionRevision||0)+1;(d.deletedEntries||=[]).push({id:existing?.id||'',canonical:doc.key,revision:d.deletionRevision,at:Date.now(),cloudStamp:JSON.stringify(doc.present.stamp)});}
 }
 for(const doc of Object.values(m.documents))if(!doc.present.value&&doc.group==='contexts'&&!(d.deletedCloudContexts||[]).some(t=>t.cloudStamp===JSON.stringify(doc.present.stamp))){d.deletionRevision=(d.deletionRevision||0)+1;(d.deletedCloudContexts||=[]).push({key:doc.key,contextId:localIds.get(doc.id)||'',revision:d.deletionRevision,cloudStamp:JSON.stringify(doc.present.stamp)});}
 for(const doc of Object.values(m.documents))if(!doc.present.value&&doc.group==='snippets')recordSnippetDeletion(d,doc.key,localIds.get(doc.id)||'',JSON.stringify(doc.present.stamp));
 for(const t of d.tasks||[])if(t.replaceContextId&&(d.deletedCloudContexts||[]).some(x=>x.contextId===t.replaceContextId&&x.revision>(t.deletionRevision||0))){t.state='canceled';t.attempt++;delete t.output;}
 const ids=new Set(entries.map(e=>e.id));
 for(const t of d.tasks||[])if((t.entryId&&!ids.has(t.entryId))||(t.request?.entryId&&!ids.has(t.request.entryId))){t.state='canceled';t.attempt++;delete t.output;}
 for(const id of Object.keys(d.revisits||{}))if(!ids.has(id))delete d.revisits[id];
 d.entries=entries;d.contexts=contexts;d.snippets=snippets;m.version++;return true;
}

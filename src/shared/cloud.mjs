import {digest,keyOf,norm,safeUrl,cleanComponents,COMPONENT_LIMITS,MAX_COMPONENTS} from './core.mjs';

const FIELDS={
 entries:['canonical','aliases','kind','ipa','ipaUK','ipaUS','partOfSpeech','baseMeanings','note','paused','edited','learning','createdAt'],
 contexts:['entryKey','hash','hashAliases','selected','surface','sentence','context','before','after','meaning','explanation','uncertainty','source','provider','createdAt'],
 snippets:['hash','text','context','sentence','before','after','meaning','explanation','uncertainty','candidates','source','provider','createdAt']
};
const optionalField=(group,name)=>group==='snippets'&&['before','after'].includes(name);
const text=(v,n=4000)=>String(v??'').slice(0,n);
const source=v=>({url:safeUrl(v?.url),title:text(v?.title,240)});
const provider=v=>({mode:text(v?.mode,60),model:text(v?.model,160),service:text(v?.service,160)});
function learning(v){return {status:v?.usage||v?.memory||v?.examples?.length?'ready':'empty',usage:text(v?.usage),memory:text(v?.memory),etymology:v?.etymologySource?text(v?.etymology):'',etymologySource:safeUrl(v?.etymologySource),examples:(Array.isArray(v?.examples)?v.examples:[]).slice(0,4).map(x=>({english:text(x.english,1500),chinese:text(x.chinese,1500)}))};}
function expression(v){const components=cleanComponents(v?.components);return {canonical:text(v?.canonical,160),surface:text(v?.surface,240),kind:['word','phrase','compound'].includes(v?.kind)?v.kind:'word',ipa:text(v?.ipa,160),ipaUK:text(v?.ipaUK,160),ipaUS:text(v?.ipaUS,160),partOfSpeech:text(v?.partOfSpeech,120),baseMeanings:(Array.isArray(v?.baseMeanings)?v.baseMeanings:[]).slice(0,6).map(x=>text(x,400)),meaning:text(v?.meaning),note:text(v?.note),...(components.length?{components}:{})};}
function field(group,name,value){
 if(name==='source')return source(value);if(name==='provider')return provider(value);if(name==='learning')return learning(value);
 if(name==='candidates')return (Array.isArray(value)?value:[]).slice(0,8).map(expression);
 if(['aliases','hashAliases','baseMeanings'].includes(name)){const items=[...new Set((Array.isArray(value)?value:[]).filter(x=>typeof x==='string').map(x=>text(x,name==='baseMeanings'?400:240)))];if(name!=='baseMeanings')items.sort();return items.slice(0,name==='baseMeanings'?6:name==='aliases'?40:24);}
 if(['paused','edited'].includes(name))return !!value;
 return text(value,({canonical:160,entryKey:160,hash:100,kind:20,ipa:160,ipaUK:160,ipaUS:160,partOfSpeech:120,createdAt:40,selected:1600,surface:240,sentence:2200,context:3200,before:400,after:400,uncertainty:1000,text:1600})[name]||4000);
}
const stampOrder=(a,b)=>a[0]-b[0]||a[1].localeCompare(b[1]);
const same=(a,b)=>JSON.stringify(a)===JSON.stringify(b);
const accentField=name=>name==='ipaUK'||name==='ipaUS';
const manualMeaning=name=>name==='baseMeanings'||name==='note';
const manualProtected=name=>manualMeaning(name)||accentField(name);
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
 if(name==='edited')return {...selected,value:!!a.value||!!b.value};
 return selected;
}
export async function cloudContextKey(canonical,c){return digest(JSON.stringify([keyOf(canonical),...['selected','sentence','context','before','after'].map(k=>norm(c[k])),safeUrl(c.source?.url),provider(c.provider)]));}
export async function cloudSnippetKey(s){return digest(JSON.stringify([s.text,s.context,s.sentence,safeUrl(s.source?.url),provider(s.provider),...(Object.hasOwn(s,'before')&&Object.hasOwn(s,'after')?[norm(s.before),norm(s.after)]:[])]));}
export function recordSnippetDeletion(d,key,snippetId,cloudStamp='') {
 const deleted=d.deletedCloudSnippets||=[];
 if(cloudStamp&&deleted.some(t=>t.cloudStamp===cloudStamp))return;
 const revision=d.deletionRevision=(d.deletionRevision||0)+1;
 deleted.push({key,snippetId,revision,...(cloudStamp?{cloudStamp}:{})});
 if(snippetId)for(const t of d.tasks||[])if(t.code!=='deleted-snippet'&&(t.replaceContextId===snippetId||t.snippetId===snippetId)){
  t.state='canceled';t.attempt++;t.code='deleted-snippet';t.error='这条句段解释已删除。';t.updatedAt=Date.now();delete t.output;
 }
}
async function flatten(data){const records=new Map(),entryKeys=new Map(data.entries.map(e=>[e.id,keyOf(e.canonical)]));
 for(const group of Object.keys(FIELDS))for(const raw of data[group]){
  const canonical=group==='entries'?keyOf(raw.canonical):entryKeys.get(raw.entryId);if(group==='contexts'&&!canonical)continue;
  const key=group==='entries'?canonical:group==='contexts'?await cloudContextKey(canonical,raw):await cloudSnippetKey(raw);
  const id=group+':'+(group==='entries'?await digest(key):key),values={};for(const name of FIELDS[group]){if(optionalField(group,name)&&!Object.hasOwn(raw,name))continue;values[name]=field(group,name,name==='entryKey'?canonical:name==='hashAliases'?[...(raw.hashAliases||[]),raw.hash].filter(Boolean):raw[name]);}
  records.set(id,{id,group,key,values,localId:raw.id,...(group==='entries'?{components:cleanComponents(raw.components),manualIpa:raw.manualIpa||[]}:{})});
 }return records;
}
function meta(d){const m=d.cloudMeta||={device:crypto.randomUUID(),clock:0,version:0,acknowledged:0,documents:{}};m.entryComponents||={};return m;}
const nextStamp=m=>[m.clock=Math.max(Date.now(),m.clock+1),m.device];
const signature=d=>JSON.stringify([d.entries,d.contexts,d.snippets]);
const afterReset=(doc,stamp)=>!doc.reset||stampOrder(stamp,doc.reset)>0;
// Capture ONLY knowledge fields. Tokens, settings, task records and in-flight
// learning state never cross the Drive boundary.
export async function captureCloud(before,d){const existed=!!d.cloudMeta,m=meta(d);if(existed&&before&&signature(before)===signature(d))return false;
 const current=await flatten(d),previous=before?await flatten(before):new Map();let changed=false;
 for(const [id,record] of current){let doc=m.documents[id];const old=previous.get(id);
  if(!doc){doc=m.documents[id]={id,group:record.group,key:record.key,present:{value:true,stamp:nextStamp(m)},fields:{}};changed=true;}
  else if(old&&old.localId!==record.localId&&record.group==='entries'){
   // A repaired old phrase moved out of this key. The independently saved
   // word must not inherit its old aliases or manual registers on another device.
   const reset=nextStamp(m);
   doc=m.documents[id]={id,group:record.group,key:record.key,reset,present:{value:true,stamp:nextStamp(m)},fields:{}};
   delete m.entryComponents[id];changed=true;
  }else if(!old&&!doc.present.value){doc.present={value:true,stamp:nextStamp(m)};doc.fields={};delete m.entryComponents[id];changed=true;}
  for(const [name,value] of Object.entries(record.values)){
   const prior=doc.fields[name],manualAccent=accentField(name)&&record.manualIpa?.includes(name);
   const manualChanged=accentField(name)&&!!prior?.manual!==!!manualAccent;
   if(old&&same(old.values[name],value)&&prior&&!manualChanged)continue;
   if(prior&&same(prior.value,value)&&!manualChanged)continue;
   doc.fields[name]={value,stamp:nextStamp(m),...(manualAccent||manualMeaning(name)&&record.values.edited?{manual:true}:{})};changed=true;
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
 const m=meta(d),documents=Object.values(m.documents).map(doc=>doc.present.value?doc:{...doc,fields:{}});
 // v1 clients ignore top-level extensions but reject unknown document fields.
 const componentRegisters=Object.entries(m.entryComponents).filter(([id,register])=>{
  const doc=m.documents[id];return doc?.group==='entries'&&doc.present.value&&register.value.length&&afterReset(doc,register.stamp);
 });
 return {format:'context-reader-sync',version:1,device:m.device,documents,...(componentRegisters.length?{extensions:{entryComponents:Object.fromEntries(componentRegisters)}}:{})};
}
const plainObject=v=>v!==null&&typeof v==='object'&&[Object.prototype,null].includes(Object.getPrototypeOf(v));
function validatedEnvelope(input){
 if(input?.format!=='context-reader-sync'||input.version!==1||!Array.isArray(input.documents)||input.documents.length>180000)throw new Error('Google 云端知识格式不受支持，未覆盖本机数据。');
 const validStamp=s=>Array.isArray(s)&&s.length===2&&Number.isSafeInteger(s[0])&&s[0]>=0&&s[0]<Date.now()+366*86400000&&typeof s[1]==='string'&&/^[a-zA-Z0-9-]{1,100}$/.test(s[1]);
 const documents=[];
 for(const raw of input.documents){if(!raw||!Object.hasOwn(FIELDS,raw.group)||typeof raw.id!=='string'||!new RegExp('^'+raw.group+':[a-f0-9]{64}$').test(raw.id)||typeof raw.key!=='string'||raw.key.length>160||typeof raw.present?.value!=='boolean'||!validStamp(raw.present.stamp)||!raw.fields||typeof raw.fields!=='object'||raw.reset&&!validStamp(raw.reset))throw new Error('云端有无效记录，未覆盖本机数据。');
  const doc={id:raw.id,group:raw.group,key:raw.key,present:{value:raw.present.value,stamp:raw.present.stamp},fields:{},...(raw.reset?{reset:raw.reset}:!raw.present.value?{reset:raw.present.stamp}:{})};
  for(const [name,register] of Object.entries(raw.fields)){if(!FIELDS[raw.group].includes(name)||!register||!validStamp(register.stamp))throw new Error('云端字段校验失败，未覆盖本机数据。');doc.fields[name]={value:field(raw.group,name,register.value),stamp:register.stamp,...(register.manual&&(manualMeaning(name)||accentField(name)&&raw.group==='entries')?{manual:true}:{})};}
  if(doc.present.value&&FIELDS[doc.group].some(name=>!optionalField(doc.group,name)&&!doc.fields[name]))throw new Error('云端记录不完整，未覆盖本机数据。');documents.push(doc);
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
    if(!entry||!plainObject(register)||Object.keys(register).length!==2||!validStamp(register.stamp)||
       !Array.isArray(register.value)||!register.value.length||register.value.length>MAX_COMPONENTS)throw invalid();
    for(const component of register.value){
     if(!plainObject(component)||Object.keys(component).length!==Object.keys(COMPONENT_LIMITS).length||
        !Object.entries(COMPONENT_LIMITS).every(([key,limit])=>Object.hasOwn(component,key)&&typeof component[key]==='string'&&component[key].length<=limit)||!component.word.trim())throw invalid();
    }
    entryComponents.push({id,present:entry.present.stamp,register:{value:cleanComponents(register.value),stamp:register.stamp}});
   }
  }
 }
 return {documents,entryComponents};
}
export function validateCloud(input){return validatedEnvelope(input).documents;}
export async function mergeCloud(d,envelopes){const batches=envelopes.map(validatedEnvelope),m=meta(d);
 const priorPresent=new Map(Object.values(m.documents).filter(doc=>doc.group==='entries').map(doc=>[doc.key,doc.present.stamp]));
 let changed=false;
 for(const {documents} of batches)for(const incoming of documents){
  if(incoming.group==='entries'&&incoming.id!=='entries:'+await digest(incoming.key))throw new Error('云端表达身份不一致。');
  const previous=m.documents[incoming.id];if(!previous){m.documents[incoming.id]=structuredClone(incoming);changed=true;}
  else{const floor=[previous.reset,incoming.reset].filter(Boolean).sort(stampOrder).at(-1),joined={...previous,present:winner(previous.present,incoming.present,'present'),fields:{},...(floor?{reset:floor}:{})};
   for(const name of new Set([...Object.keys(previous.fields),...Object.keys(incoming.fields)])){const a=previous.fields[name],b=incoming.fields[name],keptA=a&&(!floor||stampOrder(a.stamp,floor)>0)?a:null,keptB=b&&(!floor||stampOrder(b.stamp,floor)>0)?b:null;const selected=winner(keptA,keptB,name);if(selected)joined.fields[name]=selected;}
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
 const previousEntries=new Map(d.entries.map(e=>[keyOf(e.canonical),e])),previousSnippets=new Map(d.snippets.map(s=>[s.id,s])),previousRecords=await flatten(d),localIds=new Map([...previousRecords].map(([id,r])=>[id,r.localId]));
 const entries=[],contexts=[],snippets=[],entriesByKey=new Map();
 const values=doc=>Object.fromEntries(Object.entries(doc.fields).map(([name,reg])=>[name,structuredClone(reg.value)]));
 for(const doc of Object.values(m.documents))if(doc.group==='entries'&&doc.present.value){const v=values(doc);if(!v.canonical||keyOf(v.canonical)!==doc.key)throw new Error('云端表达名校验失败。');const prior=priorPresent.get(doc.key),existing=prior&&!afterReset(doc,prior)?null:previousEntries.get(doc.key),register=m.entryComponents[doc.id],manualIpa=['ipaUK','ipaUS'].filter(accent=>doc.fields[accent]?.manual),entry={...v,components:register&&afterReset(doc,register.stamp)?structuredClone(register.value):[],...(manualIpa.length?{manualIpa}:{}),id:existing?.id||crypto.randomUUID(),contextCount:0,updatedAt:new Date(Math.max(doc.present.stamp[0],register?.stamp[0]||0,...Object.values(doc.fields).map(r=>r.stamp[0]))).toISOString()};
  // A local task still owns its pending state, even while ready data is pulled.
  if(existing?.learning?.status==='pending')entry.learning={...entry.learning,status:'pending',refreshing:!!entry.learning.usage};entries.push(entry);entriesByKey.set(doc.key,entry);
 }
 for(const doc of Object.values(m.documents))if(doc.group!=='entries'&&doc.present.value){const v=values(doc),id=localIds.get(doc.id)||crypto.randomUUID();if(doc.group==='contexts'){
   const entry=entriesByKey.get(v.entryKey);if(!entry)continue;if(await cloudContextKey(v.entryKey,v)!==doc.key)throw new Error('云端语境身份校验失败。');delete v.entryKey;contexts.push({...v,id,entryId:entry.id});entry.contextCount++;
  }else{const previous=previousSnippets.get(id),hashAliases=[...new Set([previous?.hash,...(previous?.hashAliases||[])])].filter(hash=>hash&&hash!==v.hash).slice(0,24);snippets.push({...v,id,...(hashAliases.length?{hashAliases}:{})});}
 }
 // Remote deletions invalidate local in-flight callbacks exactly like a local
 // deletion. Field updates alone cannot resurrect a tombstoned expression.
 for(const doc of Object.values(m.documents))if(!doc.present.value&&doc.group==='entries'){
  const existing=previousEntries.get(doc.key);if(!(d.deletedEntries||[]).some(t=>t.cloudStamp===JSON.stringify(doc.present.stamp))){d.deletionRevision=(d.deletionRevision||0)+1;(d.deletedEntries||=[]).push({id:existing?.id||'',canonical:doc.key,revision:d.deletionRevision,at:Date.now(),cloudStamp:JSON.stringify(doc.present.stamp)});}
 }
 for(const doc of Object.values(m.documents))if(!doc.present.value&&doc.group==='contexts'&&!(d.deletedCloudContexts||[]).some(t=>t.cloudStamp===JSON.stringify(doc.present.stamp))){d.deletionRevision=(d.deletionRevision||0)+1;(d.deletedCloudContexts||=[]).push({key:doc.key,contextId:localIds.get(doc.id)||'',revision:d.deletionRevision,cloudStamp:JSON.stringify(doc.present.stamp)});}
 for(const doc of Object.values(m.documents))if(!doc.present.value&&doc.group==='snippets')recordSnippetDeletion(d,doc.key,localIds.get(doc.id)||'',JSON.stringify(doc.present.stamp));
 for(const t of d.tasks||[])if(t.replaceContextId&&(d.deletedCloudContexts||[]).some(x=>x.contextId===t.replaceContextId&&x.revision>(t.deletionRevision||0))){t.state='canceled';t.attempt++;delete t.output;}
 for(const t of d.tasks||[])if((t.entryId&&!entries.some(e=>e.id===t.entryId))||(t.request?.entryId&&!entries.some(e=>e.id===t.request.entryId))){t.state='canceled';t.attempt++;delete t.output;}
 d.entries=entries;d.contexts=contexts;d.snippets=snippets;m.version++;return true;
}

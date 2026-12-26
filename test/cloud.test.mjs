import test from 'node:test';
import assert from 'node:assert/strict';
import {createRepository} from '../src/shared/store.mjs';
import {createCloudSync} from '../src/background/cloud-sync.mjs';
import {createGoogleDrive,DRIVE_SCOPE} from '../src/background/google-drive.mjs';
import {validateCloud,cloudContextKey,cloudSnippetKey} from '../src/shared/cloud.mjs';
import {digest} from '../src/shared/core.mjs';
const adapter=()=>{let saved;return {read:async()=>structuredClone(saved),write:async d=>{saved=structuredClone(d);}};};
const repository=()=>createRepository(adapter());
const expression={canonical:'tacitly',surface:'tacitly',kind:'word',ipa:'',ipaUK:'/ˈtæs.ɪt.li/',ipaUS:'/ˈtæs.ɪt.li/',partOfSpeech:'副词',baseMeanings:['默示地'],meaning:'隐性地学会',note:'与 explicitly 对照。'};
const request=(context='It is learned tacitly.')=>({kind:'term',selected:'tacitly',sentence:context,context,before:context.slice(0,context.indexOf('tacitly')).trim(),after:context.slice(context.indexOf('tacitly')+7).trim(),source:{url:'https://example.com/post',title:'Post'}});
const save=(r,hash='one',context)=>r.saveTerm(expression,request(context),hash,{mode:'api',model:'fast',service:'openai-sdk'});
const envelope=async r=>(await r.cloudPayload()).envelope;
const entryFields=payload=>payload.documents.find(doc=>doc.group==='entries').fields;
test('passage position anchors sync and legacy cloud documents remain readable without invented positions',async()=>{
 const a=repository(),b=repository(),req={...request('Read it. Read it.'),kind:'passage',selected:'Read it.',before:'',after:'Read it.'};
 await a.saveSnippet({meaning:'第一句',explanation:'',uncertainty:'',candidates:[]},req,'passage',{});const current=await envelope(a);await b.mergeCloud([current]);assert.equal((await b.snapshot()).snippets[0].after,'Read it.');
 const legacy=structuredClone(current);for(const doc of legacy.documents)if(doc.group==='snippets'){delete doc.fields.before;delete doc.fields.after;}const c=repository();await c.mergeCloud([legacy]);assert.equal(Object.hasOwn((await c.snapshot()).snippets[0],'before'),false);assert.deepEqual(await c.passageIndex(req.source.url),[]);await c.mergeCloud([current]);assert.equal((await c.passageIndex(req.source.url)).length,1);assert.equal((await c.snapshot()).snippets.length,1);
});
test('two saved positions of the same sentence survive a cloud merge as separate passages',async()=>{
 const a=repository(),b=repository(),base={...request('Read it. Read it.'),kind:'passage',selected:'Read it.'},result={meaning:'句意',explanation:'',uncertainty:'',candidates:[]};
 await a.saveSnippet(result,{...base,before:'',after:'Read it.'},'first',{});await a.saveSnippet(result,{...base,before:'Read it.',after:''},'second',{});await b.mergeCloud([await envelope(a)]);assert.equal((await b.snapshot()).snippets.length,2);assert.deepEqual((await b.passageIndex(base.source.url)).map(p=>p.request.before).sort(),['','Read it.']);
});
test('merging unrelated cloud changes preserves local passage cache aliases without uploading them',async()=>{
 const a=repository(),b=repository(),req={...request('Read it.'),kind:'passage',selected:'Read it.',before:'',after:''},alias='a'.repeat(64);
 await a.saveSnippet({meaning:'句意',explanation:'',uncertainty:'',candidates:[]},req,'current',{});await a.transaction(d=>{d.snippets[0].hashAliases=[alias];});const sent=await envelope(a);assert.equal(sent.documents.find(d=>d.group==='snippets').fields.hashAliases,undefined);
 await b.mergeCloud([sent]);await save(b,'other','She tacitly accepted it.');await a.mergeCloud([await envelope(b)]);assert.equal((await a.cached(alias)).snippet.meaning,'句意');
});
test('merging the same passage from two devices preserves each device’s local cache identity',async()=>{
 const a=repository(),b=repository(),req={...request('Read it.'),kind:'passage',selected:'Read it.',before:'',after:''},result={meaning:'句意',explanation:'',uncertainty:'',candidates:[]},provider={mode:'api',model:'fast',service:'fixture'};
 await a.saveSnippet(result,req,'device-a',provider);await b.saveSnippet(result,req,'device-b',provider);await a.mergeCloud([await envelope(b)]);await b.mergeCloud([await envelope(a)]);assert.ok(await a.cached('device-a'));assert.ok(await b.cached('device-b'));assert.equal((await a.snapshot()).snippets.length,1);assert.equal((await b.snapshot()).snippets.length,1);
});
async function exchange(a,b){await a.mergeCloud([await envelope(b)]);await b.mergeCloud([await envelope(a)]);}
test('v1 identities remain byte-for-byte stable; only non-default pairs salt context and snippet IDs',async()=>{
 const provider={mode:'api',model:'fast',service:'openai-sdk'},c={...request(),provider},url=c.source.url;
 const parts=['tacitly',c.selected,c.sentence,c.context,c.before,c.after,url,provider],s={...c,text:c.selected},snippet=[s.text,s.context,s.sentence,url,provider,s.before,s.after];
 for(const pair of [{},{targetLanguage:'en',nativeLanguage:'zh-CN'},{targetLanguage:'de',nativeLanguage:'zh-CN'},{targetLanguage:'en',nativeLanguage:'fr'}]){
  const salt=pair.targetLanguage==='de'||pair.nativeLanguage==='fr'?[pair.targetLanguage,pair.nativeLanguage]:[];
  assert.equal(await cloudContextKey('Tacitly',{...c,...pair}),await digest(JSON.stringify([...parts,...salt])));
  assert.equal(await cloudSnippetKey({...s,...pair}),await digest(JSON.stringify([...snippet,...salt])));
 }
 const a=repository(),b=repository(),{entry}=await save(a);
 const first=await envelope(a);checkV075(first);await b.mergeCloud([first]);
 assert.equal(entryFields(first).paused.manual,undefined);assert.equal(entryFields(first).stage,undefined);
 await a.setStage(entry.id,'dimmed');const upgraded=await envelope(a);
 assert.equal(upgraded.version,2);assert.throws(()=>checkV075(upgraded));
 await b.mergeCloud([upgraded]);assert.equal((await b.snapshot()).contexts.length,1);
 assert.equal((await b.index())[0].stage,'dimmed');await b.setStage((await b.index())[0].id,'active');
 const active=await envelope(b);checkV075(active);await a.mergeCloud([active]);
 assert.equal((await a.index())[0].stage,'active');
});
test('three peers converge across relays without lending an unpause clock to a retained stage',async t=>{
 let time=100000;t.mock.method(Date,'now',()=>time);
 const a=repository(),c=repository(),{entry}=await save(a);
 const b=await envelope(a);checkV075(b);
 time=102000;await a.setStage(entry.id,'internalized');
 const marked=await envelope(a);await c.mergeCloud([marked]);
 time=104000;await c.setStage((await c.index())[0].id,'active');
 const active=await envelope(c);
 const moreRecent=repository();await moreRecent.mergeCloud([active]);
 time=105500;await moreRecent.setStage((await moreRecent.index())[0].id,'dimmed');
 const dimmed=await envelope(moreRecent);
 entryFields(b).paused={value:false,stamp:[106000,'legacy-b']};
 await a.mergeCloud([b]);
 const relayed=await envelope(a);
 assert.deepEqual(entryFields(relayed).stage,entryFields(marked).stage);
 assert.deepEqual(entryFields(relayed).paused.stamp,entryFields(b).paused.stamp);
 await c.mergeCloud([relayed]);
 assert.equal((await c.index())[0].stage,'active');

 // Relay after the first two deliveries for every permutation, including
 // forwarding B alone. A late, older pause must not survive B's unpause.
 const stale=structuredClone(b);entryFields(stale).paused={value:true,stamp:[105000,'legacy-b']};
 const legacyRelay=repository();await legacyRelay.mergeCloud([b]);
 const unpaused=await envelope(legacyRelay);
 for(const order of [[marked,unpaused,active],[marked,active,unpaused],[unpaused,marked,active],
                     [unpaused,active,marked],[active,marked,unpaused],[active,unpaused,marked]]){
  const relay=repository(),receiver=repository();
  await relay.mergeCloud(order.slice(0,2));
  await receiver.mergeCloud([order[2],await envelope(relay)]);
  const [current]=await receiver.index();
  assert.equal(current.stage,'active');assert.equal(current.paused,false);
  const forwarded=entryFields(await envelope(receiver));
  assert.deepEqual(forwarded.stage.stamp,entryFields(active).paused.stamp);
  assert.deepEqual(forwarded.paused.stamp,entryFields(b).paused.stamp);
  await receiver.mergeCloud([stale]);
  assert.equal((await receiver.index())[0].stage,'active');
  await receiver.mergeCloud([dimmed]);
  assert.equal((await receiver.index())[0].stage,'dimmed');
 }
});
test('manual lifecycle edits beat a skewed default, but later legacy pause/unpause stays reversible',async t=>{
 const a=repository(),b=repository(),{entry}=await save(a);
 await a.setStage(entry.id,'internalized');
 const marked=entryFields(await envelope(a));assert.equal(marked.stage.manual,true);assert.equal(marked.paused.manual,true);
 const time=marked.stage.stamp[0]+10000;t.mock.method(Date,'now',()=>time);await save(b);
 const legacy=await envelope(b);assert.ok(entryFields(legacy).paused.stamp[0]>marked.stage.stamp[0]);
 await exchange(a,b);
 for(const db of [a,b])assert.equal((await db.index())[0].stage,'internalized');
 for(const [i,value,stage] of [[1,false,'internalized'],[2,true,'paused'],[3,false,'active']]){
  entryFields(legacy).paused={stamp:[time+i*100,'legacy'],value};await a.mergeCloud([legacy]);
  const [current]=await a.index();assert.equal(current.stage,stage);assert.equal(current.paused,value);
  const sent=await envelope(a);assert.equal(entryFields(sent).paused.value,value);
  if(sent.version===2)assert.equal(entryFields(sent).stage.value,stage);
 }
});
test('v2 accepts multilingual readings and examples, protects manual corrections across simultaneous saves and clears remote revisits',async t=>{
 const a=repository(),b=repository(),req={...request(),targetLanguage:'ja',nativeLanguage:'en',selected:'手紙'};
 const word={...expression,canonical:'手紙',surface:'手紙',reading:'てがみ',readingKind:'kana',romanization:'tegami',components:[{word:'手紙',reading:'てがみ',romanization:'tegami'}],register:'literary'};
 const {entry}=await a.saveTerm(word,req,'ja',{});await b.mergeCloud([await envelope(a)]);
 const remote=(await b.cached('ja')).entry;await b.recordRevisit(remote.id,{url:'https://another.example/read'});
 await a.edit(entry.id,{reading:'',romanization:''});await a.learning(entry.id,{status:'ready',edited:true,usage:'human',registerContrast:'formal',examples:[{target:'手紙',native:'letter'}]});
 const fields=entryFields(await envelope(a));assert.equal(fields.reading.manual,true);assert.equal(fields.romanization.manual,true);
 const later=fields.learning.stamp[0]+1000;t.mock.method(Date,'now',()=>later);
 await b.saveTerm({...word,reading:'べつ'},req,'second',{},remote.id,{replace:true});await b.learning(remote.id,{status:'ready',usage:'model'});
 await exchange(a,b);
 for(const db of [a,b]){
  const [saved]=(await db.snapshot()).entries;assert.equal(saved.reading,'');assert.equal(saved.romanization,'');assert.equal(saved.manualReading,true);
  assert.equal(saved.components[0].reading,'てがみ');assert.equal(saved.learning.usage,'human');assert.equal(saved.learning.registerContrast,'formal');
  assert.deepEqual(saved.learning.examples,[{target:'手紙',native:'letter'}]);
 }
 await a.deleteEntry(entry.id);await b.mergeCloud([await envelope(a)]);assert.equal((await b.internal()).revisits[remote.id],undefined);
});
test('cloud and backup project only knowledge; v2 field errors abort the entire batch before writes',async()=>{
 const a=repository(),b=repository();
 await a.saveTerm({...expression,l2Gloss:'without saying so',register:'formal'},request(),'one',{});
 const privateFields=['apiKey','apiKeyReferences','apiKeyOrigin','settings','tasks','taskBlocks','appearance','readingDisabledOrigins','readingIntensity','readingScaffold','uiLocale','revisits','oauthAttemptId','chatgptAccounts','chatgptSession','context-reader-auth','localSync'];
 await a.transaction(d=>{
  for(const k of privateFields){d[k]={value:'PRIVATE'};d.entries[0][k]='PRIVATE';d.contexts[0].provider[k]='PRIVATE';}
 });
 const good=await envelope(a);assert.equal(good.version,2);
 for(const exported of [good,await a.snapshot()]){
  const json=JSON.stringify(exported);assert.doesNotMatch(json,/PRIVATE/);
  for(const key of privateFields)assert.ok(!json.includes(`\"${key}\"`),key);
 }
 await save(b,'existing');const before=await b.snapshot(),v1=await envelope(b);
 for(const change of [
  doc=>{doc.version=3;},doc=>{doc.version=1;},doc=>{doc.documents[0].key='lang:xx:invalid';},doc=>{doc.documents[0].key='n'.repeat(201);},
  doc=>{entryFields(doc).stage.value='invalid';},doc=>{entryFields(doc).privateData=entryFields(doc).stage;},
  doc=>{doc.documents.find(d=>d.group==='contexts').fields.register.value='invalid';},
  doc=>{doc.documents.find(d=>d.group==='contexts').fields.l2Gloss.value='x'.repeat(161);},doc=>{doc.extensions={privateData:{}};}
 ]){
  const malformed=structuredClone(good);change(malformed);
  await assert.rejects(b.mergeCloud([good,malformed]));assert.deepEqual(await b.snapshot(),before);
 }
 entryFields(v1).stage={value:'active',stamp:[1,'device']};assert.throws(()=>validateCloud(v1),/字段/);
});

test('two devices merge the same canonical word and distinct contexts without replacing local IDs',async()=>{
 const a=repository(),b=repository();const x=await save(a),y=await save(b,'two','She tacitly accepted it.');await exchange(a,b);const left=await a.snapshot(),right=await b.snapshot();assert.equal(left.entries.length,1);assert.equal(left.entries[0].id,x.entry.id);assert.equal(right.entries[0].id,y.entry.id);assert.equal(left.contexts.length,2);assert.equal(right.contexts.length,2);assert.equal(left.entries[0].ipaUS,expression.ipaUS);assert.equal(left.entries[0].contextCount,2);await exchange(a,b);assert.equal((await a.snapshot()).contexts.length,2);
});
test('the same context from different device credential references merges once and retains both cache hashes',async()=>{
 const a=repository(),b=repository();await save(a,'hash-device-a');await save(b,'hash-device-b');await exchange(a,b);assert.equal((await a.snapshot()).contexts.length,1);assert.ok(await a.cached('hash-device-a'));assert.ok(await a.cached('hash-device-b'));
});
test('manual meaning and independent learning updates survive simultaneous changes',async()=>{
 const a=repository(),b=repository();const {entry}=await save(a);await b.mergeCloud([await envelope(a)]);const remote=(await b.snapshot()).entries[0];await a.edit(entry.id,{base:'人工修订',note:'人工说明'});await b.learning(remote.id,{status:'ready',usage:'在另一台设备补充的用法',memory:'记忆',examples:[]});await exchange(a,b);const left=(await a.snapshot()).entries[0];assert.deepEqual(left.baseMeanings,['人工修订']);assert.equal(left.note,'人工说明');assert.equal(left.learning.usage,'在另一台设备补充的用法');assert.deepEqual((await b.snapshot()).entries[0].baseMeanings,['人工修订']);
});
test('offline IPA edits beat a newer model regeneration on either device',async t=>{
 const a=repository(),b=repository(),{entry}=await save(a);
 await b.mergeCloud([await envelope(a)]);
 const edited={ipaUK:'/ˈtæsɪtli/',ipaUS:'/ˈtæsətli/'};
 await a.edit(entry.id,edited);
 const manual=entryFields(await envelope(a));
 t.mock.method(Date,'now',()=>Math.max(manual.ipaUK.stamp[0],manual.ipaUS.stamp[0])+100);
 const {entry:remote,current}=await b.cached('one');
 const regenerated={...expression,ipaUK:'/ˈteɪsɪtli/',ipaUS:'/ˈteɪsətli/',meaning:'重新生成的语境'};
 await b.transaction(d=>b.applyTerm(d,regenerated,request(),'regenerated',{},remote.id,{replace:true,contextId:current.id}));
 const model=entryFields(await envelope(b));
 for(const accent of ['ipaUK','ipaUS']){
  assert.equal(manual[accent].manual,true);
  assert.equal(model[accent].manual,undefined);
  assert.equal(model[accent].value,regenerated[accent]);
  assert.ok(model[accent].stamp[0]>manual[accent].stamp[0]);
 }
 await exchange(a,b);
 for(const repo of [a,b]){
  const snap=await repo.snapshot(),[saved]=snap.entries,fields=entryFields(await envelope(repo));
  assert.deepEqual(saved.manualIpa,['ipaUK','ipaUS']);
  for(const accent of ['ipaUK','ipaUS']){
   assert.equal(saved[accent],edited[accent]);
   assert.deepEqual(fields[accent],manual[accent]);
  }
  assert.equal(snap.contexts[0].meaning,regenerated.meaning);
 }
});
test('a newer manual IPA edit wins over an older manual edit of the same accent',async t=>{
 const a=repository(),b=repository(),{entry}=await save(a);
 await b.mergeCloud([await envelope(a)]);
 await a.edit(entry.id,{ipaUK:'/ˈtæsɪtli/'});
 const older=entryFields(await envelope(a)).ipaUK;
 const [remote]=(await b.snapshot()).entries;
 t.mock.method(Date,'now',()=>older.stamp[0]+100);
 await b.edit(remote.id,{ipaUK:'/ˈtæsɪtəli/'});
 const newer=entryFields(await envelope(b)).ipaUK;
 assert.equal(older.manual,true);
 assert.equal(newer.manual,true);
 assert.ok(newer.stamp[0]>older.stamp[0]);
 await exchange(a,b);
 for(const repo of [a,b]){
  const [saved]=(await repo.snapshot()).entries;
  assert.equal(saved.ipaUK,newer.value);
  assert.deepEqual(saved.manualIpa,['ipaUK']);
  assert.deepEqual(entryFields(await envelope(repo)).ipaUK,newer);
 }
});
test('an explicitly cleared IPA wins over an unchanged manual correction and newer model output',async t=>{
 const a=repository(),b=repository(),c=repository(),{entry}=await save(a);
 await c.mergeCloud([await envelope(a)]); // C goes offline before either manual edit.
 await a.edit(entry.id,{ipaUK:'/wrong/'});
 await b.mergeCloud([await envelope(a)]);
 const stale=await envelope(b),older=entryFields(stale).ipaUK;
 assert.equal(older.manual,true);
 assert.equal((await b.snapshot()).entries[0].ipaUK,'/wrong/');

 await a.edit(entry.id,{ipaUK:''});
 const cleared=entryFields(await envelope(a)).ipaUK;
 assert.equal(cleared.value,'');assert.equal(cleared.manual,true);assert.ok(cleared.stamp[0]>older.stamp[0]);
 await a.mergeCloud([stale]);
 await b.mergeCloud([await envelope(a)]);
 for(const repo of [a,b]){
  const [saved]=(await repo.snapshot()).entries;
  assert.equal(saved.ipaUK,'');assert.deepEqual(saved.manualIpa,['ipaUK']);
 }

 const regenerate=async(repo,ipaUK)=>{
  const {entry,current}=await repo.cached('one');
  await repo.transaction(d=>repo.applyTerm(d,{...expression,ipaUK},request(),'one',current.provider,entry.id,{replace:true,contextId:current.id}));
 };
 t.mock.method(Date,'now',()=>cleared.stamp[0]+100);
 await regenerate(c,'/model/');
 const offline=await envelope(c),model=entryFields(offline).ipaUK;
 assert.equal(model.value,'/model/');assert.equal(model.manual,undefined);assert.ok(model.stamp[0]>cleared.stamp[0]);
 await a.mergeCloud([offline]);
 assert.deepEqual(entryFields(await envelope(a)).ipaUK,cleared);

 await regenerate(a,'/right/');
 await a.mergeCloud([stale]);
 await b.mergeCloud([await envelope(a)]);
 for(const repo of [a,b]){
  const [saved]=(await repo.snapshot()).entries;
  assert.equal(saved.ipaUK,'/right/');assert.deepEqual(saved.manualIpa,['ipaUK']);
 }
});
test('a v0.7.5 echo without manual metadata keeps the original IPA register and flag',async()=>{
 const a=repository(),b=repository(),{entry}=await save(a);
 await a.edit(entry.id,{ipaUK:'/ˈtæsɪtli/'});
 const sent=await envelope(a),manual=entryFields(sent).ipaUK;
 const legacy=structuredClone(sent);
 delete entryFields(legacy).ipaUK.manual;
 checkV075(legacy);
 await b.mergeCloud([legacy]);
 const echo=await envelope(b);
 assert.deepEqual(entryFields(echo).ipaUK,{stamp:manual.stamp,value:manual.value});
 await a.mergeCloud([echo]);
 await b.mergeCloud([sent]);
 for(const repo of [a,b]){
  const [saved]=(await repo.snapshot()).entries;
  assert.equal(saved.ipaUK,manual.value);
  assert.deepEqual(saved.manualIpa,['ipaUK']);
  assert.deepEqual(entryFields(await envelope(repo)).ipaUK,manual);
 }
});
test('deletion wins over a stale offline learning update; explicit later re-add remains possible',async()=>{
 const a=repository(),b=repository();const {entry}=await save(a);await b.mergeCloud([await envelope(a)]);const other=(await b.snapshot()).entries[0];await a.deleteEntry(entry.id);await b.learning(other.id,{status:'ready',usage:'迟到的资料',memory:'',examples:[]});await exchange(a,b);assert.equal((await a.snapshot()).entries.length,0);assert.equal((await b.snapshot()).entries.length,0);await save(b,'new-attempt');await exchange(a,b);assert.equal((await a.snapshot()).entries.length,1);
});
test('a deliberate re-add resets old manual fields so deleted incorrect definitions cannot return',async()=>{
 const a=repository(),b=repository();const {entry}=await save(a);await a.edit(entry.id,{base:'旧的人工错误义'});await b.mergeCloud([await envelope(a)]);await a.deleteEntry(entry.id);await exchange(a,b);await save(a,'new-definition');await exchange(a,b);assert.deepEqual((await a.snapshot()).entries[0].baseMeanings,['默示地']);assert.deepEqual((await b.snapshot()).entries[0].baseMeanings,['默示地']);assert.equal((await b.snapshot()).entries[0].edited,false);
});
test('deleting one context syncs without restoring it from another device or deleting another context',async()=>{
 const a=repository(),b=repository();await save(a);await save(a,'two','She tacitly accepted it.');await b.mergeCloud([await envelope(a)]);const before=await a.snapshot();await a.deleteContext(before.contexts[0].id);await exchange(a,b);assert.equal((await a.snapshot()).contexts.length,1);assert.equal((await b.snapshot()).contexts.length,1);assert.equal((await b.snapshot()).entries[0].contextCount,1);
});
test('malformed cloud batches reject atomically and operational credentials are never exported',async()=>{
 const a=repository(),b=repository();await save(a);await a.transaction(d=>{d.fakeSecret='SECRET';d.entries[0].apiKey='SECRET';d.tasks=[{id:'task',token:'SECRET'}];});const incoming=await envelope(a);assert.equal(JSON.stringify(incoming).includes('SECRET'),false);const bad=structuredClone(incoming);bad.documents[0].fields.accessToken={value:'SECRET',stamp:[Date.now(),'bad']};await assert.rejects(b.mergeCloud([incoming,bad]),/字段/);assert.equal((await b.snapshot()).entries.length,0);assert.equal('cloudMeta' in await a.snapshot(),false);
});
function network(){const documents=new Map();let count=0,writes=0,accountId='google-account',fail=false,writeHook;return {documents,get writes(){return writes;},account:id=>{accountId=id;},fail:value=>{fail=value;},hook:fn=>{writeHook=fn;},driver:()=>({configured:true,authorize:async()=>true,account:async()=>({id:accountId,name:'Test user',email:'test@example.com'}),files:async()=>[...documents.values()].map(({body,...f})=>structuredClone(f)),read:async f=>structuredClone(documents.get(f.id).body),write:async(body,id)=>{if(fail)throw Object.assign(new Error('offline'),{code:'network'});if(writeHook){const hook=writeHook;writeHook=null;await hook();}writes++;const file={id:id||'file-'+(++count),modifiedTime:String(Date.now())+'-'+writes,appProperties:{device:body.device},body:structuredClone(body)};documents.set(file.id,file);const {body:ignored,...metadata}=file;return metadata;},disconnect:async()=>{}})};}
function storage(){const values={};return {get:async name=>({[name]:structuredClone(values[name])}),set:async patch=>Object.assign(values,structuredClone(patch))};}
const engine=(repo,net,store=storage())=>createCloudSync({repository:repo,storage:store,drive:net.driver(),clientId:'test-client',debounceMs:20});
async function automaticUntil(predicate){for(let i=0;i<120;i++){if(await predicate())return;await new Promise(resolve=>setTimeout(resolve,5));}throw new Error('Automatic sync did not complete');}
test('knowledge mutations automatically upload, including edits and deletion, with no manual sync',async()=>{
 const net=network(),r=repository(),store=storage(),sync=engine(r,net,store);r.onKnowledgeChange(()=>sync.schedule());await sync.connect();
 try{const {entry}=await save(r);await automaticUntil(async()=>net.writes===2&&!(await sync.state()).pending);await r.edit(entry.id,{base:'自动上传的修订'});await automaticUntil(async()=>net.writes===3&&!(await sync.state()).pending);await r.deleteEntry(entry.id);await automaticUntil(async()=>net.writes===4&&!(await sync.state()).pending);assert.equal((await sync.state()).status,'synced');assert.equal(net.documents.size,1);}
 finally{await sync.disconnect();}
});
test('a fresh worker initializes saved authorization and uploads offline changes without connecting again',async()=>{
 const net=network(),r=repository(),store=storage(),before=engine(r,net,store);await before.connect();await save(r);let wakes=0;
 const resumed=createCloudSync({repository:r,storage:store,drive:net.driver(),clientId:'test-client',setWake:async enabled=>{if(enabled)wakes++;}});await resumed.initialize();
 try{await automaticUntil(async()=>net.writes===2&&!(await resumed.state()).pending);assert.ok(wakes>0);assert.equal((await resumed.state()).status,'synced');}
 finally{await resumed.disconnect();}
});
test('disconnect stops automatic submission while retaining local knowledge',async()=>{
 const net=network(),r=repository(),sync=engine(r,net);r.onKnowledgeChange(()=>sync.schedule());await sync.connect();await sync.disconnect();const writes=net.writes;await save(r);await new Promise(resolve=>setTimeout(resolve,50));assert.equal(net.writes,writes);assert.equal((await r.snapshot()).entries.length,1);assert.equal((await sync.state()).pending,true);
});
test('real sync coordinator restores a fresh device, propagates edits/deletions and isolates per-device writes',async()=>{
 const net=network(),a=repository(),b=repository(),x=engine(a,net),y=engine(b,net);const {entry}=await save(a);await x.connect();assert.equal((await x.state()).status,'synced');await y.connect();assert.equal((await b.snapshot()).entries.length,1);assert.equal(net.documents.size,2);await a.edit(entry.id,{base:'从设备 A 修订'});await x.sync({manual:true});await y.sync({manual:true});assert.deepEqual((await b.snapshot()).entries[0].baseMeanings,['从设备 A 修订']);await b.deleteEntry((await b.snapshot()).entries[0].id);await y.sync({manual:true});await x.sync({manual:true});assert.equal((await a.snapshot()).entries.length,0);await x.disconnect();await y.disconnect();
});
test('simultaneous device additions remain in cloud and merge on a third device',async()=>{
 const net=network(),a=repository(),b=repository(),c=repository(),x=engine(a,net),y=engine(b,net),z=engine(c,net);await x.connect();await y.connect();await save(a);await b.saveTerm({...expression,canonical:'hone',surface:'honed'},request('Skills are honed.'),'another',{});await Promise.all([x.sync({manual:true}),y.sync({manual:true})]);await z.connect();assert.deepEqual((await c.snapshot()).entries.map(e=>e.canonical).sort(),['hone','tacitly']);await Promise.all([x.disconnect(),y.disconnect(),z.disconnect()]);
});
test('failed uploads do not acknowledge dirty local data or falsely report cloud success',async()=>{
 const net=network(),r=repository(),sync=engine(r,net);await sync.connect();const last=(await sync.state()).lastSyncAt;await save(r);net.fail(true);await sync.sync({manual:true});const state=await sync.state();assert.equal(state.pending,true);assert.equal(state.status,'error');assert.equal(state.lastSyncAt,last);assert.equal((await r.snapshot()).entries.length,1);net.fail(false);await sync.sync({manual:true});assert.equal((await sync.state()).pending,false);await sync.disconnect();
});
test('an account change is blocked before reading or writing another account',async()=>{
 const net=network(),r=repository(),sync=engine(r,net);await save(r);await sync.connect();const writes=net.writes;net.account('another-account');await sync.sync({manual:true});assert.equal((await sync.state()).status,'account-mismatch');assert.equal(net.writes,writes);assert.equal((await r.snapshot()).entries.length,1);await sync.disconnect();
});
test('a change during upload stays pending until another confirmed upload',async()=>{
 const net=network(),r=repository(),sync=engine(r,net);await save(r);
 const id=(await r.snapshot()).entries[0].id;net.hook(()=>r.edit(id,{note:'上传期间的新修改'}));await sync.connect();assert.equal((await sync.state()).pending,true);await sync.sync({manual:true});assert.equal((await sync.state()).pending,false);await sync.disconnect();
});
test('missing OAuth configuration never opens a login or accesses Google',async()=>{
 let calls=0;const drive=createGoogleDrive({identity:{getAuthToken:()=>{calls++;}},clientId:'',fetcher:()=>{calls++;}});assert.equal(drive.configured,false);await assert.rejects(drive.authorize(true),/Client ID/);assert.equal(calls,0);
});
test('Drive wire requests use only appDataFolder and keep OAuth tokens out of returned metadata',async()=>{
 const sent=[],tokens=[];const drive=createGoogleDrive({clientId:'1234-public.apps.googleusercontent.com',identity:{getAuthToken:async options=>{tokens.push(options);return {token:'TEST_ONLY_TOKEN',grantedScopes:[DRIVE_SCOPE]};},removeCachedAuthToken:async()=>{}},fetcher:async(url,options)=>{sent.push({url,options});if(url.includes('/about?'))return Response.json({user:{permissionId:'account',displayName:'Test'}});if(url.includes('/files?')&&!url.includes('/upload/'))return Response.json({files:[]});return Response.json({id:'file-1',modifiedTime:'now'});}});
 await drive.authorize(true);assert.equal((await drive.account()).id,'account');await drive.files();const r=repository();await save(r);await drive.write(await envelope(r));assert.deepEqual(tokens[0].scopes,[DRIVE_SCOPE]);assert.equal(new URL(sent[1].url).searchParams.get('spaces'),'appDataFolder');assert.ok(sent[2].options.body.includes('"parents":["appDataFolder"]'));assert.ok(sent.every(s=>s.options.headers.Authorization==='Bearer TEST_ONLY_TOKEN'));
});

const compound={...expression,canonical:'domain-agnostic',surface:'domain-agnostic',kind:'compound',ipaUK:'/dəʊmeɪn æɡnɒstɪk/',ipaUS:'/doʊmeɪn æɡnɑstɪk/',components:[
 {word:'domain',ipaUK:'/dəʊmeɪn/',ipaUS:'/doʊmeɪn/',partOfSpeech:'名词',meaning:'领域'},
 {word:'agnostic',ipaUK:'/æɡnɒstɪk/',ipaUS:'/æɡnɑstɪk/',partOfSpeech:'形容词',meaning:'不依赖特定领域'}
]};
const compoundRequest={...request(),selected:compound.surface,sentence:'It is domain-agnostic.',context:'It is domain-agnostic.',before:'It is',after:'.'};
const entryRegisters=payload=>payload.extensions.entryComponents;
const snippetResult={meaning:'句意',explanation:'结构',uncertainty:'',candidates:[compound]};
const snippetRequest={...compoundRequest,kind:'passage',selected:compoundRequest.sentence,before:'',after:''};

// Exact field allowlists shipped in v0.7.5. Its validator looks at version and
// documents, ignores top-level extras, and rejects unknown document fields.
const V075_FIELDS={
 entries:'canonical aliases kind ipa ipaUK ipaUS partOfSpeech baseMeanings note paused edited learning createdAt'.split(' '),
 contexts:'entryKey hash hashAliases selected surface sentence context before after meaning explanation uncertainty source provider createdAt'.split(' '),
 snippets:'hash text context sentence before after meaning explanation uncertainty candidates source provider createdAt'.split(' ')
};
function checkV075(payload){
 assert.equal(payload.format,'context-reader-sync');assert.equal(payload.version,1);
 for(const doc of payload.documents){
  for(const name of Object.keys(doc.fields))assert.ok(V075_FIELDS[doc.group].includes(name),`${doc.group}.${name}`);
  if(doc.present.value)for(const name of V075_FIELDS[doc.group])assert.ok(doc.fields[name],`${doc.group}.${name}`);
 }
}
test('v1 cloud wire remains valid for v0.7.5 and v0.8 peers sync breakdowns and candidate data',async()=>{
 const a=repository(),b=repository();await save(a,'ordinary');await a.saveTerm(compound,compoundRequest,'compound',{});
 await a.saveSnippet(snippetResult,snippetRequest,'snippet',{});
 const sent=await envelope(a);assert.doesNotThrow(()=>checkV075(sent));assert.doesNotThrow(()=>validateCloud(sent));
 const ids=Object.keys(entryRegisters(sent));assert.equal(ids.length,1);assert.equal(sent.documents.find(doc=>doc.id===ids[0]).key,compound.canonical);
 const legacy=structuredClone(sent);delete legacy.extensions;
 const legacySnippet=legacy.documents.find(doc=>doc.group==='snippets');
 for(const candidate of legacySnippet.fields.candidates.value)delete candidate.components;
 await b.mergeCloud([legacy]);const before=await b.cached('compound');assert.deepEqual(before.entry.components,[]);assert.equal(before.entry.id,(await b.index()).find(e=>e.canonical===compound.canonical).id);
 assert.equal(await b.mergeCloud([sent]),true);
 const after=await b.cached('compound');assert.equal(after.entry.id,before.entry.id);assert.deepEqual(after.entry.components,compound.components);
 assert.deepEqual((await b.index()).find(e=>e.id===after.entry.id).components,compound.components);
 assert.deepEqual((await b.cached('snippet')).snippet.candidates[0].components,compound.components);
 await a.mergeCloud([legacy]);assert.deepEqual((await a.cached('compound')).entry.components,compound.components);
});

test('component registers merge deterministically by Lamport stamp, even with identical base documents',async()=>{
 const a=repository(),b=repository(),third=repository();await a.saveTerm(compound,compoundRequest,'compound',{});
 const left=await envelope(a),right=structuredClone(left),low=Object.values(entryRegisters(left))[0],high=Object.values(entryRegisters(right))[0];
 low.stamp=[low.stamp[0],'a-device'];high.stamp=[low.stamp[0],'z-device'];high.value[0].meaning='由另一台设备更新';
 await b.mergeCloud([right,left]);await third.mergeCloud([left,right]);
 assert.equal((await b.cached('compound')).entry.components[0].meaning,'由另一台设备更新');
 assert.deepEqual((await third.cached('compound')).entry.components,(await b.cached('compound')).entry.components);
 assert.equal(await b.mergeCloud([left,right]),false);
});

test('component validation rejects the full cloud batch on bad stamps, references, types, lengths and extra fields',async()=>{
 const a=repository(),b=repository();await a.saveTerm(compound,compoundRequest,'compound',{});const good=await envelope(a);
 const badCases=[
  input=>{input.extensions=[];},input=>{input.extensions.foreign={};},input=>{input.extensions.entryComponents=null;},
  input=>{entryRegisters(input)['entries:'+'0'.repeat(64)]=Object.values(entryRegisters(input))[0];},
  (_input,reg)=>{reg.stamp=[-1,'invalid'];},(_input,reg)=>{reg.unexpected=true;},(_input,reg)=>{reg.value=[];},
  (_input,reg)=>{reg.value=Array(11).fill(reg.value[0]);},(_input,reg)=>{reg.value[0].meaning='义'.repeat(401);},
  (_input,reg)=>{reg.value[0].extra='no';},(_input,reg)=>{reg.value[0].word={};},(_input,reg)=>{delete reg.value[0].ipaUS;}
 ];
 for(const change of badCases){
  const malformed=structuredClone(good);change(malformed,Object.values(entryRegisters(malformed))[0]);
  assert.throws(()=>validateCloud(malformed),/拆解字段/);
  await assert.rejects(b.mergeCloud([good,malformed]),/拆解字段/);
  assert.equal((await b.snapshot()).entries.length,0);assert.equal((await b.cloudStatus()).version,0);
 }
});

test('entry deletion and immediate offline re-add reset obsolete components, even from a later offline field stamp',async()=>{
 const a=repository(),b=repository(),c=repository();const saved=await a.saveTerm(compound,compoundRequest,'old',{}),before=await envelope(a);
 await b.mergeCloud([before]);assert.equal((await b.cached('old')).entry.components.length,2);
 await a.deleteEntry(saved.entry.id);const gone=await envelope(a);
 assert.equal(gone.extensions,undefined);assert.equal(gone.documents.find(d=>d.group==='entries').present.value,false);
 await a.saveTerm({...compound,components:[]},compoundRequest,'reborn',{});const reborn=await envelope(a);
 const entryDoc=reborn.documents.find(d=>d.group==='entries');assert.ok(entryDoc.reset);assert.equal(reborn.extensions,undefined);
 const stale=structuredClone(before);Object.values(entryRegisters(stale))[0].stamp=[entryDoc.present.stamp[0]+100,'stale-device'];
 await b.mergeCloud([reborn,stale]);await c.mergeCloud([stale,gone,reborn]);
 for(const repo of [b,c]){
  const rebuilt=(await repo.snapshot()).entries[0];assert.equal(rebuilt.canonical,compound.canonical);assert.deepEqual(rebuilt.components,[]);
  assert.equal((await envelope(repo)).extensions,undefined);
 }
});

test('snippet deletion emits a v1 tombstone, invalidates both devices’ indexes and cancels remote target tasks',async()=>{
 const a=repository(),b=repository(),first=await a.saveSnippet(snippetResult,snippetRequest,'passage',{});
 await a.saveSnippet(snippetResult,{...snippetRequest,source:{url:'https://example.com/other'}},'keep',{});
 const before=await envelope(a);await b.mergeCloud([before]);
 const {snippet:remote}=await b.cached('passage');assert.equal((await b.getSnippet(remote.id)).snippet.meaning,'句意');
 await b.transaction(d=>{d.tasks=[{id:'replace',replaceContextId:remote.id,state:'running',attempt:3,output:{data:'old'}},{id:'result',snippetId:remote.id,state:'queued',attempt:0}];});
 await a.deleteSnippet(first.id);const deleted=await envelope(a),tombstone=deleted.documents.find(doc=>doc.group==='snippets'&&!doc.present.value);
 assert.ok(tombstone?.reset);assert.deepEqual(tombstone.fields,{});assert.doesNotThrow(()=>checkV075(deleted));
 assert.equal((await a.internal()).deletedCloudSnippets[0].snippetId,first.id);
 await b.mergeCloud([deleted,before]);await a.mergeCloud([await envelope(b)]);
 for(const repo of [a,b]){assert.equal(await repo.cached('passage'),null);assert.ok(await repo.cached('keep'));assert.deepEqual(await repo.passageIndex(snippetRequest.source.url),[]);}
 const tasks=(await b.internal()).tasks;assert.deepEqual(tasks.map(t=>[t.state,t.attempt]),[['canceled',4],['canceled',1]]);assert.ok(!Object.hasOwn(tasks[0],'output'));
 assert.equal(await b.getSnippet(remote.id),null);
});

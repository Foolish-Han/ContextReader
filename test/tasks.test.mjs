import test from 'node:test';
import assert from 'node:assert/strict';
import {createRepository} from '../src/shared/store.mjs';
import {createTaskQueue,connectionIdentity,taskConfig} from '../src/background/tasks.mjs';
import {DEFAULTS,sanitizeRequest,locateOccurrence,contextKey,providerIdentity} from '../src/shared/core.mjs';
const wait=async fn=>{for(let i=0;i<300;i++){const r=await fn();if(r)return r;await new Promise(r=>setTimeout(r,2));}throw new Error('condition not reached');};
const request=(selected='honed',context='Skills can be honed.')=>sanitizeRequest({kind:'term',selected,context,sentence:context,before:context.slice(0,context.indexOf(selected)),after:context.slice(context.indexOf(selected)+selected.length),source:{url:'https://example.com/article',title:'Test'}});
const output=(surface='honed',canonical=surface==='honed'?'hone':surface)=>({data:{kind:'term',expression:{surface,canonical,kind:'word',ipa:'',partOfSpeech:'动词',baseMeanings:['测试义'],meaning:'测试含义',note:'测试用法'},meaning:'本次测试语义',explanation:'测试用法',uncertainty:'',candidates:[]},model:'fast',provider:'fixture'});
const learnOutput={data:{usage:'用法',memory:'记忆',examples:[]},model:'fast',provider:'fixture'};
function harness(initial){let disk=structuredClone(initial),fail=false;const adapter={read:async()=>structuredClone(disk),write:async d=>{if(fail)throw new Error('disk full');disk=structuredClone(d);}};const repository=createRepository(adapter),calls=[];let settings={...DEFAULTS,mode:'api',model:'fast',apiKeyId:'key-reference',baseUrl:'http://127.0.0.1:1234/v1'};
 const options={repository,getSettings:async()=>settings,getCredential:async()=>{if(!settings.apiKeyId)throw Object.assign(new Error('missing key'),{code:'connection'});return 'secret-not-for-task';},runInference:(config,key,kind,payload,{signal})=>new Promise((resolve,reject)=>calls.push({config,key,kind,payload,signal,resolve,reject}))};
 const queue=createTaskQueue(options);return {queue,repository,calls,options,adapter,disk:()=>disk,config:()=>settings,change:patch=>{settings={...settings,...patch};},fail:value=>{fail=value;}};
}
test('changing languages or learning model leaves a submitted pair and its learning task frozen without poisoning the connection',async()=>{
 const h=harness(),pair={targetLanguage:'ja',nativeLanguage:'en'},req=request('食べた','昨日食べた。');
 h.change({...pair,learnModel:'careful',apiKeyOrigin:'http://127.0.0.1:1234'});
 const config=taskConfig(h.config());
 assert.deepEqual(Object.keys(config),['mode','preset','model','learnModel','oauthModel','oauthLearnModel','oauthProfileId','baseUrl','protocol','apiKeyId','apiKeyOrigin','nativeLanguage','targetLanguage']);
 const {task}=await h.queue.submit(req);await wait(()=>h.calls.length===1);
 h.change({targetLanguage:'en',nativeLanguage:'zh-CN',learnModel:'changed'});await h.queue.connectionChanged();
 assert.equal(connectionIdentity(config),connectionIdentity(h.config()));assert.equal(await h.queue.lookup(req),null);
 assert.deepEqual(h.disk().tasks[0].config,config);assert.equal(h.calls[0].signal.aborted,false);
 const answer=output('食べた','食べる');Object.assign(answer.data.expression,{reading:'たべる',readingKind:'kana',romanization:'taberu',register:'formal'});
 answer.data.senseRelation='same';answer.data.matchedSenseId='invented';h.calls[0].resolve(answer);
 await wait(()=>h.calls.length===2);
 const learn=h.calls[1];assert.equal(learn.config.model,'careful');assert.equal(learn.config.targetLanguage,'ja');assert.equal(learn.config.nativeLanguage,'en');
 assert.equal(learn.payload.missingPronunciation,false);
 const {entry,current}=(await h.queue.get(task.id)).data;
 assert.equal(current.register,'formal');assert.equal(current.senseRelation,'');assert.equal(current.matchedSenseId,'');assert.equal(entry.canonical,'食べる');
 await h.repository.edit(entry.id,{reading:'たべます',romanization:'tabemasu'});
 await h.repository.setStage(entry.id,'internalized');
 learn.resolve({data:{usage:'Use with objects',registerContrast:'plain',examples:[{target:'食べた。',native:'I ate.'}],reading:'モデル',readingKind:'kana',romanization:'model'}});
 await wait(async()=>(await h.repository.get(entry.id)).entry.learning.status==='ready');
 const saved=(await h.repository.get(entry.id)).entry;
 assert.equal(saved.reading,'たべます');assert.equal(saved.romanization,'tabemasu');assert.equal(saved.stage,'internalized');assert.equal(saved.learning.registerContrast,'plain');
});
test('only a targeted explanation can compare up to three minimal sense summaries',async()=>{
 const h=harness();let entryId;
 for(let i=0;i<5;i++){
  const seed={...output('bank').data.expression,meaning:`义项 ${i}`,matchedSenseId:`s${i}`,register:'formal'};
  const prior=request('bank',`Private excerpt ${i}: bank.`);
  entryId=(await h.repository.saveTerm(seed,{...prior,source:{url:'https://private.example/old',title:'Private'}},`old-${i}`,{})).entry.id;
 }
 const {task}=await h.queue.submit({...request('bank','She went to the bank.'),entryId});await wait(()=>h.calls.length===1);
 const {knownSenses}=h.calls[0].payload;assert.equal(knownSenses.length,3);
 assert.doesNotMatch(JSON.stringify(h.calls[0].payload),/private/i);
 for(const sense of knownSenses)assert.deepEqual(Object.keys(sense),['id','label','register']);
 const result=output('bank');Object.assign(result.data,{senseRelation:'nuance',matchedSenseId:knownSenses[0].id});h.calls[0].resolve(result);
 const current=await wait(async()=>(await h.queue.get(task.id)).data?.current);
 assert.equal(current.matchedSenseId,knownSenses[0].id);assert.equal(current.senseRelation,'nuance');
});
test('regeneration reserves previous for the replaced context and all three sense slots for other history',async t=>{
 t.mock.timers.enable({apis:['Date'],now:Date.UTC(2026,0,1)});
 for(const count of [0,3]){
  const h=harness(),req=request('bank','She went to the bank.');
  const seed=output('bank').data.expression;
  for(let i=0;i<count;i++)await h.repository.saveTerm({...seed,meaning:`history ${i}`,matchedSenseId:`s${i}`},request('bank',`Earlier ${i}: bank.`),`past-${i}`,{});
  t.mock.timers.tick(1000);
  const {entry}=await h.repository.saveTerm({...seed,meaning:'old meaning',matchedSenseId:'self',register:'formal'},req,'old',{});
  const {current}=await h.repository.cached('old');
  const {task}=await h.queue.regenerate({request:{...req,entryId:entry.id},contextId:current.id});
  await wait(()=>h.calls.length===1);
  const {previous,knownSenses}=h.calls[0].payload;
  assert.equal(previous.meaning,'old meaning');
  if(count)assert.deepEqual(knownSenses.map(s=>s.id).sort(),['s0','s1','s2']);
  else assert.equal(knownSenses,undefined);
  await h.queue.cancel(task.id);
 }
});
test('mixed-script passage candidates are filtered against the submitted target language',async()=>{
 const h=harness(),text='我们学习context这个词。',req={...request(text,text),kind:'passage'};
 const {task}=await h.queue.submit(req);await wait(()=>h.calls.length===1);
 h.change({targetLanguage:'zh'});
 h.calls[0].resolve({data:{kind:'passage',meaning:'句意',explanation:'',uncertainty:'',candidates:['学习','context','这个词'].map(w=>output(w).data.expression)},provider:'fixture',model:'fast'});
 const snippet=await wait(async()=>(await h.queue.get(task.id)).data?.snippet);
 assert.deepEqual(snippet.candidates.map(c=>c.surface),['context']);assert.equal(snippet.targetLanguage,'en');
});

test('durable receipt, concurrent submissions and cross-tab equivalent dedup use one identity',async()=>{
 const h=harness(),receipts=await Promise.all(Array.from({length:8},()=>h.queue.submit(request())));assert.equal(new Set(receipts.map(r=>r.task.id)).size,1);await wait(()=>h.calls.length===1);assert.equal(h.disk().tasks[0].id,receipts[0].task.id);assert.equal((await h.queue.lookup(request())).task.state,'running');assert.equal(h.calls[0].kind,'quick');h.calls[0].resolve(output());await wait(async()=>(await h.queue.get(receipts[0].task.id)).state==='done');assert.equal((await h.queue.submit(request())).data.current.meaning,'本次测试语义');
 assert.equal(JSON.stringify(h.disk().tasks).includes('secret-not-for-task'),false);assert.equal('tasks' in await h.repository.snapshot(),false);
});
test('a later active retry is returned instead of an older failed task for the same occurrence',async()=>{
 const h=harness(),req=request(),first=(await h.queue.submit(req)).task.id;await wait(()=>h.calls.length===1);h.calls[0].reject(new Error('old failure'));await wait(async()=>(await h.queue.get(first)).state==='failed');
 const current=(await h.queue.regenerate({request:req})).task;await wait(()=>h.calls.length===2);assert.equal((await h.queue.lookup(req)).task.id,current.id);assert.equal((await h.queue.submit(req)).task.id,current.id);await h.queue.cancel(current.id);await h.queue.retry(first);assert.equal((await h.queue.lookup(req)).task.id,first);assert.equal((await h.queue.submit(req)).task.id,first);await h.queue.cancel(first);
});
test('two slots, fast explanations first and at most one learning request',async()=>{
 const h=harness();const ids=[];for(const word of ['honed','agnostic','tacitly'])ids.push((await h.queue.submit(request(word,`Read ${word} here.`))).task.id);
 await wait(()=>h.calls.length===2);assert.equal((await h.queue.get(ids[2])).state,'queued');h.calls[0].resolve(output('honed'));await wait(()=>h.calls.length===3);assert.equal(h.calls[2].kind,'quick');assert.equal(h.calls[2].payload.selected,'tacitly');
 h.calls[1].resolve(output('agnostic'));await wait(()=>h.calls.length===4);assert.equal(h.calls[3].kind,'learn');h.calls[2].resolve(output('tacitly'));await wait(async()=>(await h.queue.get(ids[2])).state==='done');await new Promise(r=>setTimeout(r,10));assert.equal(h.calls.length,4);h.calls[3].resolve(learnOutput);await wait(()=>h.calls.length===5);assert.equal(h.calls[4].kind,'learn');
});
test('different contexts remain separate and canonical learning is shared once',async()=>{
 const h=harness();const a=(await h.queue.submit(request())).task,b=(await h.queue.submit(request('honed','A blade is honed.'))).task;assert.notEqual(a.id,b.id);await wait(()=>h.calls.length===2);h.calls[0].resolve(output());h.calls[1].resolve(output());await wait(()=>h.calls.some(c=>c.kind==='learn'));const snapshot=await h.repository.snapshot();assert.equal(snapshot.contexts.length,2);assert.equal(snapshot.entries.length,1);assert.equal((await h.queue.get(a.id)).learning.id,(await h.queue.get(b.id)).learning.id);assert.equal(h.calls.filter(c=>c.kind==='learn').length,1);
});
test('a known word accepts a contextual phrase without changing its identity, aliases or earlier history',async()=>{
 const h=harness(),first=request('out','She spoke out.'),seed=output('out','out');seed.data.meaning='说出来';await h.repository.saveTerm({...seed.data.expression,meaning:seed.data.meaning},first,'seed',{});
 const initial=await h.repository.snapshot(),entry=initial.entries[0];await h.repository.edit(entry.id,{base:'人工释义',note:'人工备注'});
 const next={...request('out','My heart goes out to them.'),entryId:entry.id},id=(await h.queue.submit(next)).task.id;await wait(()=>h.calls.length===1);
 assert.deepEqual(h.calls[0].payload.target,{canonical:'out',kind:'word'});
 const phrase=output('goes out','go out');phrase.data.meaning='向他们表达同情';h.calls[0].resolve(phrase);
 const done=await wait(async()=>{const t=await h.queue.get(id);return ['done','failed'].includes(t.state)?t:null;});assert.equal(done.state,'done',done.error);
 const snapshot=await h.repository.snapshot();assert.equal(snapshot.entries.length,1);assert.equal(snapshot.entries[0].canonical,'out');assert.deepEqual(snapshot.entries[0].aliases,['out']);assert.deepEqual(snapshot.entries[0].baseMeanings,['人工释义']);assert.equal(snapshot.entries[0].note,'人工备注');assert.equal(snapshot.contexts.length,2);assert.equal(snapshot.contexts.find(c=>c.id===initial.contexts[0].id).meaning,'说出来');assert.equal(done.data.current.selected,'out');assert.equal(done.data.current.surface,'out');assert.equal(done.data.current.meaning,'向他们表达同情');assert.equal(h.calls.length,1);
});
test('regenerating a previously unexplained occurrence adds history without replacing the entry',async()=>{
 const h=harness(),first=request('out','She spoke out.'),seed=output('out','out');await h.repository.saveTerm({...seed.data.expression,meaning:'原语境'},first,'seed',{});
 const initial=await h.repository.snapshot(),entry=initial.entries[0],next={...request('out','My heart goes out to them.'),entryId:entry.id},id=(await h.queue.regenerate({request:next})).task.id;
 await wait(()=>h.calls.length===1);const phrase=output('goes out','go out');phrase.data.expression.baseMeanings=['不同释义'];h.calls[0].resolve(phrase);
 const done=await wait(async()=>{const t=await h.queue.get(id);return ['done','failed'].includes(t.state)?t:null;});assert.equal(done.state,'done',done.error);
 const snapshot=await h.repository.snapshot();assert.equal(snapshot.contexts.length,2);assert.deepEqual(snapshot.entries[0].baseMeanings,entry.baseMeanings);assert.deepEqual(snapshot.entries[0].aliases,['out']);assert.equal(h.calls.length,1);
});
test('a missing target entry is never silently recreated or sent to inference',async()=>{
 const h=harness(),id=(await h.queue.submit({...request(),entryId:'missing-entry'})).task.id;
 const failed=await wait(async()=>{const t=await h.queue.get(id);return t.state==='failed'?t:null;});assert.match(failed.error,/不存在/);assert.equal(h.calls.length,0);assert.equal((await h.repository.snapshot()).entries.length,0);
});
test('regeneration refuses a deleted or unrelated context before making a model request',async()=>{
 const h=harness(),req=request(),seed=output();await h.repository.saveTerm({...seed.data.expression,meaning:'原解释'},req,'seed',{});const saved=await h.repository.snapshot(),entryId=saved.entries[0].id;
 await assert.rejects(h.queue.regenerate({request:{...req,entryId},contextId:'missing-context'}),/原语境已不存在/);assert.equal(h.calls.length,0);assert.equal((await h.repository.snapshot()).contexts[0].meaning,'原解释');
});
test('regeneration refuses to overwrite a different history record with the same current cache identity',async()=>{
 const h=harness(),req=request(),seed=output(),hash=await contextKey(req,providerIdentity(h.config()));
 await h.repository.saveTerm({...seed.data.expression,meaning:'模型 B 的历史'},req,hash,{mode:'api',model:'fast',service:'fixture'});await h.repository.saveTerm({...seed.data.expression,meaning:'模型 A 的历史'},req,'old-hash',{mode:'api',model:'old',service:'fixture'});
 const initial=await h.repository.snapshot(),entryId=initial.entries[0].id,target=initial.contexts.find(c=>c.hash==='old-hash');
 await assert.rejects(h.queue.regenerate({request:{...req,entryId},contextId:target.id}),/另一条.*语境|另一条.*历史/);assert.equal(h.calls.length,0);assert.deepEqual((await h.repository.snapshot()).contexts.map(c=>c.meaning),['模型 B 的历史','模型 A 的历史']);
});
test('regeneration preserves both records when different credentials produce the same cloud identity',async()=>{
 const h=harness(),req=request(),seed=output();await h.repository.saveTerm({...seed.data.expression,meaning:'模型 B 的历史'},req,'other-credential-hash',{mode:'api',model:'fast',service:'fixture'});await h.repository.saveTerm({...seed.data.expression,meaning:'模型 A 的历史'},req,'old-hash',{mode:'api',model:'old',service:'fixture'});
 const initial=await h.repository.snapshot(),entryId=initial.entries[0].id,target=initial.contexts.find(c=>c.hash==='old-hash'),id=(await h.queue.regenerate({request:{...req,entryId},contextId:target.id})).task.id;await wait(()=>h.calls.length===1);h.calls[0].resolve(output());
 const failed=await wait(async()=>{const t=await h.queue.get(id);return ['done','failed'].includes(t.state)?t:null;});assert.equal(failed.state,'failed');assert.match(failed.error,/另一条.*语境/);assert.deepEqual((await h.repository.snapshot()).contexts.map(c=>c.meaning),['模型 B 的历史','模型 A 的历史']);
});
test('failed task acceptance never starts a model request',async()=>{
 const h=harness();await h.queue.initialize();h.fail(true);await assert.rejects(h.queue.submit(request()),/disk/);assert.equal(h.calls.length,0);
});
test('recovery storage failures keep existing knowledge and task reads available without dispatch',async()=>{
 const h=harness(),id=(await h.queue.submit(request())).task.id;await wait(()=>h.calls.length===1);const restored=harness(h.disk());restored.fail(true);const task=await restored.queue.get(id);assert.equal(task.state,'blocked');assert.equal(task.code,'storage');assert.equal((await restored.queue.list()).length,1);assert.equal(restored.calls.length,0);assert.ok(await restored.repository.snapshot());restored.fail(false);assert.equal((await restored.queue.get(id)).state,'interrupted');
});
test('cancel queued or running prevents dispatch or a late result from reviving knowledge',async()=>{
 const h=harness();const a=(await h.queue.submit(request())).task,b=(await h.queue.submit(request('other','Read other here.'))).task,c=(await h.queue.submit(request('third','Read third here.'))).task;await wait(()=>h.calls.length===2);await h.queue.cancel(c.id);await h.queue.cancel(a.id);assert.equal(h.calls[0].signal.aborted,true);h.calls[0].resolve(output());await new Promise(r=>setTimeout(r,10));assert.equal((await h.queue.get(a.id)).state,'canceled');assert.equal((await h.repository.snapshot()).entries.length,0);assert.equal(h.calls.length,2);await h.queue.cancel(b.id);
});
test('worker recovery resumes unsent work and never automatically repeats unconfirmed requests',async()=>{
 const h=harness();const a=(await h.queue.submit(request())).task;await h.queue.submit(request('other','Read other here.'));const c=(await h.queue.submit(request('third','Read third here.'))).task;await wait(()=>h.calls.length===2);
 const newer=harness(h.disk());await newer.queue.initialize();await wait(()=>newer.calls.length===1);assert.equal(newer.calls[0].payload.selected,'third');assert.equal((await newer.queue.get(a.id)).state,'interrupted');assert.equal((await newer.queue.get(c.id)).state,'running');assert.equal(newer.calls.some(c=>c.payload.selected==='honed'),false);
});
test('boundary suggestion persists and both original and expanded requests reuse its result',async()=>{
 const h=harness();const req=request('boils','It boils down to one choice.'),id=(await h.queue.submit(req)).task.id;await wait(()=>h.calls.length===1);h.calls[0].resolve(output('boils down to','boil down to'));await wait(async()=>(await h.queue.get(id)).state==='confirm');
 const restored=harness(h.disk());assert.equal((await restored.queue.lookup(req)).task.state,'confirm');assert.equal(restored.calls.length,0);const accepted=await restored.queue.confirm(id);assert.equal(accepted.data.entry.canonical,'boil down to');assert.equal((await restored.queue.submit(req)).data.entry.id,accepted.data.entry.id);assert.equal((await restored.queue.submit(request('boils down to','It boils down to one choice.'))).data.entry.id,accepted.data.entry.id);
});
test('save failure keeps generated output for saving again without a second inference',async()=>{
 const h=harness(),id=(await h.queue.submit(request())).task.id;await wait(()=>h.calls.length===1);h.fail(true);h.calls[0].resolve(output());await wait(async()=>(await h.queue.get(id)).state==='save_failed');assert.equal((await h.repository.snapshot()).entries.length,0);assert.equal((await h.queue.get(id)).volatile,true);h.fail(false);await h.queue.retry(id);assert.equal((await h.queue.get(id)).state,'done');assert.equal(h.calls.filter(c=>c.kind==='quick').length,1);
});
test('learning failure keeps quick result and retry executes learning only',async()=>{
 const h=harness(),id=(await h.queue.submit(request())).task.id;await wait(()=>h.calls.length===1);h.calls[0].resolve(output());await wait(()=>h.calls.length===2);h.calls[1].reject(new Error('learn offline'));await wait(async()=>(await h.queue.get(id)).learning?.state==='failed');assert.equal((await h.queue.get(id)).data.current.meaning,'本次测试语义');await h.queue.retry((await h.queue.get(id)).learning.id);await wait(()=>h.calls.length===3);assert.equal(h.calls[2].kind,'learn');h.calls[2].resolve(learnOutput);await wait(async()=>(await h.queue.get(id)).learning?.state==='done');assert.equal(h.calls.filter(c=>c.kind==='quick').length,1);
});
test('explicit regeneration bypasses cache, replaces the same context and refreshes learning once',async()=>{
 const h=harness(),first=(await h.queue.submit(request())).task.id;await wait(()=>h.calls.length===1);h.calls[0].resolve(output());await wait(()=>h.calls.length===2);h.calls[1].resolve(learnOutput);await wait(async()=>(await h.queue.get(first)).learning?.state==='done');const saved=(await h.queue.get(first)).data;
 const req={...request(),entryId:saved.entry.id},fresh=(await h.queue.regenerate({request:req,contextId:saved.current.id})).task;const duplicate=(await h.queue.regenerate({request:req,contextId:saved.current.id})).task;assert.equal(fresh.id,duplicate.id);await wait(()=>h.calls.length===3);assert.deepEqual((await h.repository.snapshot()).entries[0].baseMeanings,['测试义']);const next=output();next.data.expression.baseMeanings=['更新后的释义'];next.data.expression.ipaUK='/uk/';next.data.expression.ipaUS='/us/';next.data.meaning='新语境义';h.calls[2].resolve(next);await wait(async()=>(await h.queue.get(fresh.id)).state==='done');const snapshot=await h.repository.snapshot();assert.equal(snapshot.contexts.length,1);assert.equal(snapshot.contexts[0].id,saved.current.id);assert.equal(snapshot.contexts[0].meaning,'新语境义');assert.deepEqual(snapshot.entries[0].baseMeanings,['更新后的释义']);assert.equal(snapshot.entries[0].ipaUK,'/uk/');assert.equal(snapshot.entries[0].ipaUS,'/us/');await wait(()=>h.calls.length===4);assert.equal(h.calls[3].kind,'learn');assert.equal(snapshot.entries[0].learning.usage,'用法');h.calls[3].resolve(learnOutput);
});
test('failed regeneration preserves old content, and successful regeneration preserves manual edits',async()=>{
 const h=harness(),first=(await h.queue.submit(request())).task.id;await wait(()=>h.calls.length===1);h.calls[0].resolve(output());await wait(()=>h.calls.length===2);h.calls[1].resolve(learnOutput);await wait(async()=>(await h.queue.get(first)).learning?.state==='done');const saved=(await h.queue.get(first)).data;
 const req={...request(),entryId:saved.entry.id},bad=(await h.queue.regenerate({request:req,contextId:saved.current.id})).task.id;await wait(()=>h.calls.length===3);h.calls[2].reject(new Error('model unavailable'));await wait(async()=>(await h.queue.get(bad)).state==='failed');assert.equal((await h.repository.snapshot()).contexts[0].meaning,'本次测试语义');await h.repository.edit(saved.entry.id,{base:'人工释义',note:'人工备注'});const retry=(await h.queue.regenerate({request:req,contextId:saved.current.id})).task.id;await wait(()=>h.calls.length===4);h.calls[3].resolve(output());await wait(async()=>(await h.queue.get(retry)).state==='done');assert.deepEqual((await h.repository.snapshot()).entries[0].baseMeanings,['人工释义']);
});
test('older completed tasks still resolve the same context after regeneration with another model',async()=>{
 const h=harness(),req=request(),first=(await h.queue.submit(req)).task.id;await wait(()=>h.calls.length===1);h.calls[0].resolve(output());const completed=await wait(async()=>{const t=await h.queue.get(first);return t.state==='done'?t:null;});
 h.change({model:'another-model'});const id=(await h.queue.regenerate({request:{...req,entryId:completed.entryId},contextId:completed.data.current.id})).task.id;await wait(()=>h.calls.filter(c=>c.kind==='quick').length===2);h.calls.filter(c=>c.kind==='quick')[1].resolve(output());await wait(async()=>(await h.queue.get(id)).state==='done');
 assert.equal((await h.queue.get(first)).data.current.id,completed.data.current.id);
});
test('regeneration keeps an existing occurrence and does not save the model’s expanded phrase as an alias',async()=>{
 const h=harness(),req=request('out','My heart goes out to them.'),seed=output('out','out');await h.repository.saveTerm({...seed.data.expression,meaning:'旧解释'},req,'seed',{});const initial=await h.repository.snapshot(),entry=initial.entries[0],id=(await h.queue.regenerate({request:{...req,entryId:entry.id},contextId:initial.contexts[0].id})).task.id;
 await wait(()=>h.calls.length===1);h.calls[0].resolve(output('goes out','out'));const done=await wait(async()=>{const t=await h.queue.get(id);return ['done','failed'].includes(t.state)?t:null;});assert.equal(done.state,'done',done.error);const saved=await h.repository.snapshot();assert.equal(saved.contexts.length,1);assert.equal(saved.contexts[0].id,initial.contexts[0].id);assert.equal(saved.contexts[0].selected,'out');assert.deepEqual(saved.entries[0].aliases,['out']);
});
test('rate limiting pauses the remaining connection without draining queued requests',async()=>{
 const h=harness();const a=(await h.queue.submit(request())).task;await h.queue.submit(request('other','Read other here.'));const c=(await h.queue.submit(request('third','Read third here.'))).task;await wait(()=>h.calls.length===2);h.calls[0].reject(Object.assign(new Error('rate limit'),{code:'rate-limit'}));await wait(async()=>(await h.queue.get(a.id)).state==='blocked');assert.equal((await h.queue.get(c.id)).state,'blocked');assert.equal((await h.queue.submit(request('fourth','Read fourth here.'))).task.state,'blocked');assert.equal(h.calls.length,2);
});
test('retrying cancellation waits for its old attempt to stop and never loses a concurrency slot',async()=>{
 const h=harness(),id=(await h.queue.submit(request())).task.id;await wait(()=>h.calls.length===1);await h.queue.cancel(id);await h.queue.retry(id);await new Promise(r=>setTimeout(r,10));assert.equal(h.calls.length,1);h.calls[0].resolve(output());await wait(()=>h.calls.length===2);assert.equal((await h.queue.get(id)).state,'running');assert.equal((await h.repository.snapshot()).entries.length,0);h.calls[1].resolve(output());await wait(async()=>(await h.queue.get(id)).state==='done');assert.equal((await h.repository.snapshot()).contexts.length,1);
});
test('deleting a saved context invalidates its task and permits an explicit fresh attempt',async()=>{
 const h=harness(),id=(await h.queue.submit(request())).task.id;await wait(()=>h.calls.length===1);h.calls[0].resolve(output());const done=await wait(async()=>{const t=await h.queue.get(id);return t.state==='done'?t:null;});await h.repository.deleteContext(done.data.current.id);assert.equal((await h.queue.lookup(request())).task.state,'canceled');await h.queue.retry(id);await wait(()=>h.calls.filter(c=>c.kind==='quick').length===2);assert.equal((await h.repository.snapshot()).contexts.length,0);
});
test('a changed model keeps task model; replaced credentials block old work and discard late output',async()=>{
 const h=harness(),id=(await h.queue.submit(request())).task.id;await wait(()=>h.calls.length===1);h.change({model:'another'});await h.queue.connectionChanged();assert.equal(h.calls[0].signal.aborted,false);assert.equal(h.calls[0].config.model,'fast');h.change({apiKeyId:'replacement'});await h.queue.connectionChanged();assert.equal(h.calls[0].signal.aborted,true);assert.equal((await h.queue.get(id)).state,'blocked');h.calls[0].resolve(output());await new Promise(r=>setTimeout(r,10));assert.equal((await h.repository.snapshot()).entries.length,0);
 assert.notEqual(connectionIdentity(h.config()),connectionIdentity({...h.config(),apiKeyId:'old'}));
});
test('deletion blocks resurrection; later contextual results preserve human edits',async()=>{
 const h=harness(),id=(await h.queue.submit(request())).task.id;await wait(()=>h.calls.length===1);h.calls[0].resolve(output());await wait(()=>h.calls.length===2);const saved=(await h.queue.get(id)).data.entry;await h.repository.edit(saved.id,{base:'人工释义',note:'人工备注'});const other=(await h.queue.submit(request('honed','A blade is honed.'))).task.id;await wait(()=>h.calls.length===3);h.calls[2].resolve(output());await wait(async()=>(await h.queue.get(other)).state==='done');assert.deepEqual((await h.repository.get(saved.id)).entry.baseMeanings,['人工释义']);
 await h.repository.deleteEntry(saved.id);await h.queue.reconcile();h.calls[1].resolve(learnOutput);await new Promise(r=>setTimeout(r,10));assert.equal((await h.repository.snapshot()).entries.length,0);
});
test('occurrence anchoring handles inline whitespace, distinguishes repeats and rejects changed text',()=>{
 const a=request('bank','The bank is near the river bank.');assert.deepEqual(locateOccurrence('The bank is near the river bank.',a),{start:4,end:8});const b={...a,before:'The bank is near the river',after:'.'};assert.deepEqual(locateOccurrence(a.context,b),{start:27,end:31});assert.equal(locateOccurrence('The bank was near the river bank.',a),null);assert.equal(locateOccurrence('bank and bank',{selected:'bank',context:'bank',before:'',after:''}),null);const spaced=request('boils down to','It boils down to one choice.');assert.equal(locateOccurrence('It boils\n down  to one choice.',spaced).end,18);
});

test('leftward boundary expansion anchors the original occurrence and ignores phrases elsewhere',async()=>{
 const h=harness(),req=request('up','It was fouled up yesterday. Another fouled up event.'),id=(await h.queue.submit(req)).task.id;await wait(()=>h.calls.length===1);h.calls[0].resolve(output('fouled up','foul up'));await wait(async()=>(await h.queue.get(id)).state==='confirm');const task=(await h.queue.pageTasks(req.source.url))[0];assert.equal(task.suggested,'fouled up');const saved=await h.queue.confirm(id);assert.equal(saved.data.current.before,'It was');assert.equal(saved.data.current.after,'yesterday. Another fouled up event.');
 const wrong=harness(),other=(await wrong.queue.submit(request('honed','Skills are honed, not boiled down.'))).task.id;await wait(()=>wrong.calls.length===1);wrong.calls[0].resolve(output('boiled down','boil down'));await wait(async()=>(await wrong.queue.get(other)).state==='failed');assert.equal((await wrong.repository.snapshot()).entries.length,0);
});
test('regeneration carries the complete previous expression, keeps missing IPA and rejects a different lexical identity',async()=>{
 const h=harness(),req=request('jack-alls','Check jack-alls before possible data loss.');await h.repository.saveTerm({...output('jack-alls','jack-all').data.expression,ipaUK:'/uk/',ipaUS:'/us/'},req,'seed',{});const saved=(await h.repository.snapshot()),entry=saved.entries[0],context=saved.contexts[0],regenerate=()=>h.queue.regenerate({request:{...req,entryId:entry.id},contextId:context.id});
 const first=(await regenerate()).task;await wait(()=>h.calls.length===1);assert.equal(h.calls[0].payload.previous.canonical,'jack-all');assert.equal(h.calls[0].payload.previous.ipaUK,'/uk/');h.calls[0].resolve(output('jack-alls','jack-all'));await wait(async()=>(await h.queue.get(first.id)).state==='done');assert.equal((await h.repository.get(entry.id)).entry.ipaUS,'/us/');await wait(()=>h.calls.some(c=>c.kind==='learn'));h.calls.find(c=>c.kind==='learn').resolve(learnOutput);
 const second=(await regenerate()).task;await wait(()=>h.calls.filter(c=>c.kind==='quick').length===2);h.calls.filter(c=>c.kind==='quick')[1].resolve(output('jack-alls','jack'));await wait(async()=>(await h.queue.get(second.id)).state==='failed');assert.equal((await h.repository.get(entry.id)).entry.canonical,'jack-all');assert.equal((await h.repository.snapshot()).contexts[0].id,context.id);
});
test('passage task commits occurrence positions together with its saved explanation',async()=>{
 const h=harness(),req={...request('Read it.','Read it. Read it.'),kind:'passage'},id=(await h.queue.submit(req)).task.id;await wait(()=>h.calls.length===1);h.calls[0].resolve({data:{kind:'passage',meaning:'句意',explanation:'结构',uncertainty:'',candidates:[]},model:'fast',provider:'fixture'});await wait(async()=>(await h.queue.get(id)).state==='done');assert.equal((await h.repository.passageIndex(req.source.url))[0].request.after,'Read it.');assert.equal(h.calls.length,1);
});
test('regenerating a passage with another model retains both cache identities and the same note',async()=>{
 const h=harness(),req={...request('Read it.','Read it. Read it.'),kind:'passage'},first=(await h.queue.submit(req)).task.id;await wait(()=>h.calls.length===1);const passage=meaning=>({data:{kind:'passage',meaning,explanation:'结构',uncertainty:'',candidates:[]},model:'fast',provider:'fixture'});h.calls[0].resolve(passage('原句意'));
 const initial=await wait(async()=>{const t=await h.queue.get(first);return t.state==='done'?t.data.snippet:null;}),oldHash=initial.hash;h.change({model:'another'});const nextHash=await contextKey(req,providerIdentity(h.config())),id=(await h.queue.regenerate({request:req,contextId:initial.id})).task.id;await wait(()=>h.calls.length===2);h.calls[1].resolve({...passage('新句意'),model:'another'});await wait(async()=>(await h.queue.get(id)).state==='done');
 const snapshot=await h.repository.snapshot();assert.equal(snapshot.snippets.length,1);assert.equal(snapshot.snippets[0].id,initial.id);assert.equal((await h.repository.cached(oldHash)).snippet.meaning,'新句意');assert.equal((await h.repository.cached(nextHash)).snippet.id,initial.id);
 const imported=harness();await imported.repository.import(snapshot);assert.equal((await imported.repository.cached(oldHash)).snippet.meaning,'新句意');assert.equal((await imported.repository.cached(nextHash)).snippet.meaning,'新句意');
});
test('passage regeneration does not collapse another note with the same cloud identity',async()=>{
 const h=harness(),req={...request('Read it.','Read it.'),kind:'passage'},result={meaning:'句意',explanation:'结构',uncertainty:'',candidates:[]};
 await h.repository.saveSnippet({...result,meaning:'模型 B 的句意'},req,'other-credential-hash',{mode:'api',model:'fast',service:'fixture'});await h.repository.saveSnippet({...result,meaning:'模型 A 的句意'},req,'old-hash',{mode:'api',model:'old',service:'fixture'});const target=(await h.repository.snapshot()).snippets.find(s=>s.hash==='old-hash');
 const id=(await h.queue.regenerate({request:req,contextId:target.id})).task.id;await wait(()=>h.calls.length===1);h.calls[0].resolve({data:{kind:'passage',...result},model:'fast',provider:'fixture'});const failed=await wait(async()=>{const t=await h.queue.get(id);return ['done','failed'].includes(t.state)?t:null;});assert.equal(failed.state,'failed');assert.deepEqual((await h.repository.snapshot()).snippets.map(s=>s.meaning),['模型 B 的句意','模型 A 的句意']);
});

test('outer punctuation may be trimmed without substituting a different expression',async()=>{
 const h=harness(),req=request('"honed,"','The word is "honed," here.'),id=(await h.queue.submit(req)).task.id;await wait(()=>h.calls.length===1);h.calls[0].resolve(output('honed','hone'));const saved=await wait(async()=>{const t=await h.queue.get(id);return t.state==='done'?t:null;});assert.equal(saved.data.current.selected,'honed');assert.equal(saved.data.current.before,'The word is "');assert.equal(saved.data.current.after,'," here.');assert.equal((await h.queue.pageTasks(req.source.url)).length,0);
});

test('only the latest task marks an occurrence; successful regeneration retires stale failure marks',async()=>{
 const h=harness(),req=request(),first=(await h.queue.submit(req)).task.id;await wait(()=>h.calls.length===1);h.calls[0].reject(new Error('old failure'));await wait(async()=>(await h.queue.get(first)).state==='failed');const newer=(await h.queue.regenerate({request:req})).task.id;await wait(()=>h.calls.length===2);assert.deepEqual((await h.queue.pageTasks(req.source.url)).map(t=>t.id),[newer]);h.calls[1].resolve(output());await wait(async()=>(await h.queue.get(newer)).state==='done');assert.deepEqual(await h.queue.pageTasks(req.source.url),[]);assert.equal((await h.queue.get(first)).state,'failed');assert.equal(h.disk().tasks.find(t=>t.id===first).supersededBy,newer);
 await h.queue.retry(first);await wait(()=>h.calls.filter(c=>c.kind==='quick').length===3);assert.deepEqual((await h.queue.pageTasks(req.source.url)).map(t=>t.id),[first]);await h.queue.cancel(first);assert.deepEqual(await h.queue.pageTasks(req.source.url),[]);
});

const part=(word,ipaUK,ipaUS,partOfSpeech='名词')=>({word,ipaUK,ipaUS,partOfSpeech,meaning:`${word} 在此的词义`});
test('keeping the original selection saves only its contiguous components and independent accents',async()=>{
 const h=harness(),req=request('great deal','It was a great deal for us.'),full=request('a great deal',req.context),id=(await h.queue.submit(req)).task.id;
 await wait(()=>h.calls.length===1);
 const components=[part('a','/ə/','/ə/','冠词'),part('great','/ɡreɪt/','/ɡreɪt/','形容词'),part('deal','/diːl/','/dil/')],expanded=output('a great deal');
 Object.assign(expanded.data.expression,{kind:'phrase',ipaUK:'/ə ɡreɪt diːl/',ipaUS:'/ə ɡreɪt dil/',components});h.calls[0].resolve(expanded);
 await wait(async()=>(await h.queue.get(id)).state==='confirm');
 assert.equal((await h.queue.lookup(full)).task.id,id);
 const {data}=await h.queue.confirm(id,true);
 assert.equal(data.entry.canonical,'great deal');assert.deepEqual(data.entry.components,components.slice(1));
 assert.equal(data.entry.ipaUK,'/ɡreɪt diːl/');assert.equal(data.entry.ipaUS,'/ɡreɪt dil/');
 assert.equal(data.current.before,'It was a');assert.equal(data.current.selected,'great deal');
 assert.equal(await h.repository.cached(await contextKey(full,providerIdentity(h.config()))),null);
 assert.equal(await h.queue.lookup(full),null);
});

test('keeping "boils" copies IPA only from the exact form and keeps the lemma’s part of speech',async()=>{
 for(const [word,ipa,expectedIpa,expectedPos] of [['boil','/bɔɪl/','','动词'],['boils','/bɔɪlz/','/bɔɪlz/','动词'],['a','/ə/','','']]){
  const h=harness(),req=request('boils','It boils down to one choice.'),id=(await h.queue.submit(req)).task.id;
  await wait(()=>h.calls.length===1);
  const expanded=output('boils down to','boil down to');
  Object.assign(expanded.data.expression,{kind:'phrase',ipa:'/whole phrase/',ipaUK:'/bɔɪlz daʊn tuː/',ipaUS:'/bɔɪlz daʊn tu/',components:[part(word,ipa,ipa,'动词'),part('down','/daʊn/','/daʊn/'),part('to','/tuː/','/tu/')]});
  h.calls[0].resolve(expanded);await wait(async()=>(await h.queue.get(id)).state==='confirm');
  const {entry}=(await h.queue.confirm(id,true)).data;
  assert.equal(entry.canonical,'boils');assert.equal(entry.kind,'word');assert.deepEqual(entry.components,[]);
  assert.equal(entry.ipa,'');assert.equal(entry.ipaUK,expectedIpa);assert.equal(entry.ipaUS,expectedIpa);assert.equal(entry.partOfSpeech,expectedPos);
  const learn=await wait(()=>h.calls.find(c=>c.kind==='learn'));
  assert.equal(learn.payload.canonical,'boils');assert.equal(learn.payload.missingPronunciation,!expectedIpa);
  learn.resolve(expectedIpa?learnOutput:{...learnOutput,data:{...learnOutput.data,ipaUK:'/bɔɪlz/',ipaUS:'/bɔɪlz/'}});
  await wait(async()=>(await h.queue.get(id)).learning?.state==='done');
  const saved=(await h.repository.get(entry.id)).entry;
  assert.equal(saved.ipaUK,'/bɔɪlz/');assert.equal(saved.ipaUS,'/bɔɪlz/');
 }
});

test('contextual phrase IPA cannot backfill the wrong known lexical entry',async()=>{
 const h=harness(),req=request('out','My heart goes out to them.'),once=output('out');
 const {entry}=await h.repository.saveTerm({...once.data.expression,partOfSpeech:''},request('out','She spoke out.'),'earlier',{});
 const id=(await h.queue.submit({...req,entryId:entry.id})).task.id;await wait(()=>h.calls.length===1);
 const phrase=output('goes out','go out');
 Object.assign(phrase.data.expression,{kind:'phrase',ipaUK:'/ɡəʊ aʊt/',ipaUS:'/ɡoʊ aʊt/',components:[part('go','/ɡəʊ/','/ɡoʊ/','动词'),part('out','/aʊt/','/aʊt/','副词')]});
 h.calls[0].resolve(phrase);await wait(async()=>(await h.queue.get(id)).state==='done');
 const saved=(await h.repository.get(entry.id)).entry;
 assert.equal(saved.ipaUK,'/aʊt/');assert.equal(saved.ipaUS,'/aʊt/');assert.equal(saved.partOfSpeech,'副词');assert.deepEqual(saved.components,[]);
});

test('learning requests receive components and backfill just the missing accent outside the learning record',async()=>{
 for(const present of [false,true]){
  const h=harness(),req=request('rule of thumb','Use a rule of thumb.'),breakdown=[part('rule','/ruːl/','/rul/')];
  const {entry}=await h.repository.saveTerm({...output(req.selected).data.expression,ipaUK:'/ruːl əv θʌm/',ipaUS:present?'/rul əv θʌm/':'',components:breakdown},req,'existing',{});
  const id=(await h.queue.enrich(entry.id)).id;await wait(()=>h.calls.length===1);
  assert.equal(h.calls[0].kind,'learn');assert.equal(h.calls[0].payload.missingPronunciation,!present);assert.deepEqual(h.calls[0].payload.components,breakdown);
  h.calls[0].resolve({...learnOutput,data:{...learnOutput.data,ipaUK:'/overwriting would be wrong/',ipaUS:' [ruːl əv θʌm] '}});
  await wait(async()=>(await h.queue.get(id)).state==='done');
  const saved=(await h.repository.get(entry.id)).entry;
  assert.equal(saved.ipaUK,entry.ipaUK);assert.equal(saved.ipaUS,present?entry.ipaUS:'/ruːl əv θʌm/');assert.deepEqual(saved.learning,{status:'ready',...learnOutput.data});
 }
});
test('a learning result cannot fill an accent the reader cleared while it was running',async()=>{
 const h=harness(),req=request(),{entry}=await h.repository.saveTerm({...output().data.expression,ipaUK:'/wrong/'},req,'existing',{});
 const {id}=await h.queue.enrich(entry.id);await wait(()=>h.calls.length===1);
 await h.repository.edit(entry.id,{ipaUK:''});
 h.calls[0].resolve({...learnOutput,data:{...learnOutput.data,ipaUK:'/model/',ipaUS:'/hoʊn/'}});
 await wait(async()=>(await h.queue.get(id)).state==='done');
 const saved=(await h.repository.get(entry.id)).entry;
 assert.equal(saved.ipaUK,'');assert.deepEqual(saved.manualIpa,['ipaUK']);
 assert.equal(saved.ipaUS,'/hoʊn/');assert.deepEqual(saved.learning,{status:'ready',...learnOutput.data});
});

test('task reads are detached from the zero-clone cache and page anchors accept canonical visible post URLs',async t=>{
 const h=harness(),original={...request(),source:{url:'https://mobile.twitter.com/Alice/status/123/photo/1',title:'Post'}},id=(await h.queue.submit(original)).task.id;
 await wait(()=>h.calls.length===1);
 t.mock.method(h.repository,'internal',()=>{throw new Error('Unexpected full clone');});
 const detail='https://x.com/alice/status/123',feed='https://x.com/home',urls=['https://www.x.com/Alice/status/123/likes',detail];
 assert.deepEqual(await h.queue.pageTasks(feed),[]);
 const preview=await h.queue.pageTasks(feed,urls);assert.deepEqual(preview.map(task=>task.id),[id]);
 assert.deepEqual((await h.queue.pageTasks(detail)).map(task=>task.id),[id]);
 const receipt=await h.queue.get(id),list=await h.queue.list(),lookup=await h.queue.lookup(original,{pendingOnly:true});
 lookup.task.source.title='not the cache';receipt.request.selected='not the cache';list[0].source.url='not the cache';preview[0].request.source.title='not the cache';
 assert.equal((await h.queue.get(id)).source.title,'Post');assert.equal((await h.queue.lookup(original)).task.request.selected,'honed');
 await h.queue.observeAnchors(feed,[id],urls);assert.equal((await h.queue.get(id)).anchorStatus,'found');
 await h.queue.observeAnchors(feed,[],urls);assert.equal((await h.queue.get(id)).anchorStatus,'found');
 await h.queue.observeAnchors(detail,[]);assert.equal((await h.queue.get(id)).anchorStatus,'changed');
 await h.queue.cancel(id);
 assert.equal(await h.queue.lookup(original,{pendingOnly:true}),null);
});

const passageOutput={data:{kind:'passage',meaning:'句意',explanation:'结构',uncertainty:'',candidates:[]},model:'fast',provider:'fixture'};
test('deleting a passage cancels its regeneration without replay, and permits a later explicit submission',async()=>{
 const h=harness(),req={...request('Read it.','Read it.'),kind:'passage'},original=(await h.queue.submit(req)).task.id;
 await wait(()=>h.calls.length===1);h.calls[0].resolve(passageOutput);
 const saved=await wait(async()=>{const t=await h.queue.get(original);return t.state==='done'?t.data.snippet:null;});
 const id=(await h.queue.regenerate({request:req,contextId:saved.id})).task.id;await wait(()=>h.calls.length===2);
 const task=await h.queue.get(id);assert.equal((await h.queue.lookup(req,{pendingOnly:true})).task.id,id);
 await h.repository.deleteSnippet(saved.id);await h.queue.reconcile();assert.equal(h.calls[1].signal.aborted,true);
 h.calls[1].resolve(passageOutput);await wait(async()=>(await h.queue.get(id)).state==='canceled');
 assert.equal((await h.queue.get(id)).attempt,task.attempt+1);assert.equal(await h.repository.getSnippet(saved.id),null);
 assert.equal(await h.queue.lookup(req),null);await assert.rejects(h.queue.retry(id),/已删除/);
 const fresh=(await h.queue.submit(req)).task.id;assert.notEqual(fresh,original);await wait(()=>h.calls.length===3);h.calls[2].resolve(passageOutput);
 await wait(async()=>(await h.queue.get(fresh)).state==='done');assert.notEqual((await h.queue.get(fresh)).data.snippet.id,saved.id);
});

test('remote passage tombstone stops a matching late result even if no local snippet ID existed at acceptance',async()=>{
 const h=harness(),remote=harness(),req={...request('Read it.','Read it.'),kind:'passage'},id=(await h.queue.submit(req)).task.id;
 await wait(()=>h.calls.length===1);
 const snippet=await remote.repository.saveSnippet(passageOutput.data,req,'remote',{mode:'api',model:'fast',service:'fixture'});
 await remote.repository.deleteSnippet(snippet.id);await h.repository.mergeCloud([(await remote.repository.cloudPayload()).envelope]);
 h.calls[0].resolve(passageOutput);await wait(async()=>(await h.queue.get(id)).state==='canceled');
 assert.equal((await h.repository.snapshot()).snippets.length,0);
});

function libraryDatabase(data){
 const db={transaction(){
  const transaction={objectStore:()=>({
   get(){const result={result:structuredClone(data)};queueMicrotask(()=>result.onsuccess());return result;},
   put(value){data=structuredClone(value);queueMicrotask(()=>transaction.oncomplete());}
  })};return transaction;
 }};
 return {open(){const request={result:db};queueMicrotask(()=>request.onsuccess());return request;}};
}

test('background card and page RPCs are read-only for content, while private candidate collection and passage deletion work',async t=>{
 const local=harness(),config=local.config(),event={addListener(){}},reads=[];
 const storage={setAccessLevel:async()=>{},get:async key=>{reads.push(key);return key==='settings'?{settings:config}:{};}};
 const feed={url:'https://x.com/home'},detail={url:'https://twitter.com/Alice/status/123/photo/1?s=2'},ui={url:'chrome-extension://test/card.html'};
 const source={url:detail.url,title:'A synthetic article'},req={...request('honed','Skills can be honed.'),source};
 const {entry}=await local.repository.saveTerm(output().data.expression,req,'known-entry',{});
 const passage=sanitizeRequest({kind:'passage',selected:'Use a rule of thumb.',sentence:'Use a rule of thumb.',source});
 const candidate={...output('rule of thumb').data.expression,kind:'phrase',ipaUK:'/ruːl əv θʌm/',ipaUS:'/rul əv θʌm/',partOfSpeech:'名词短语',components:[part('rule','/ruːl/','/rul/')]};
 const snippet=await local.repository.saveSnippet({...passageOutput.data,candidates:[candidate]},passage,'stored-passage',{});
 const hash=await contextKey(passage,providerIdentity(config)),occurrence=await contextKey(passage);
 await local.repository.transaction(d=>{
  d.tasks=[{id:'attention',kind:'quick',state:'failed',attempt:1,request:passage,config,hashes:[hash],occurrences:[occurrence],replaceContextId:snippet.id,createdAt:1,updatedAt:1,error:'重试提示'}];
  d.taskBlocks={[connectionIdentity(config)]:{code:'connection',error:'离线测试阻挡学习任务'}};
 });
 globalThis.indexedDB=libraryDatabase(await local.repository.internal());
 globalThis.chrome={storage:{local:storage,session:storage,onChanged:event},webRequest:{onBeforeRequest:event},
  runtime:{getURL:path=>'chrome-extension://test/'+path,getManifest:()=>({}),sendMessage:async()=>{},onMessage:event,onConnect:event,onInstalled:event,onStartup:event},
  alarms:{onAlarm:event,get:async()=>null,clear:async()=>true},tabs:{onRemoved:event,query:async()=>[]},commands:{onCommand:event}};
 t.after(()=>{delete globalThis.chrome;delete globalThis.indexedDB;});
 t.mock.method(globalThis,'fetch',async()=>assert.fail('A read or blocked task must not use the network'));
 const {dispatch}=await import('../src/background/main.mjs');
 const known=await dispatch('CR_CARD_LOAD',{mode:'known',entryId:entry.id,request:{...req,source:{url:feed.url}}},feed);
 assert.equal(known.task,null);assert.equal(known.data.current.hash,'known-entry');
 assert.deepEqual(await dispatch('CR_CARD_LOAD',{mode:'selection',request:request('unseen','An unseen occurrence.')},feed),{task:null,data:null});
 const loaded=await dispatch('CR_CARD_LOAD',{mode:'passage',snippetId:snippet.id,request:passage},feed);
 assert.equal(loaded.data.snippet.id,snippet.id);assert.equal(loaded.task.id,'attention');assert.equal(loaded.task.state,'failed');
 for(const field of ['config','connection','mode','model','apiKey'])assert.equal(field in loaded.task,false);
 assert.deepEqual(await dispatch('CR_CARD_LOAD',{mode:'passage',snippetId:snippet.id},ui),{task:null,data:loaded.data});
 assert.equal(reads.includes('apiKey'),false);
 assert.deepEqual(await dispatch('CR_PAGE_PASSAGES',{},feed),[]);
 assert.deepEqual((await dispatch('CR_PAGE_PASSAGES',{includeOrigin:true},feed)).map(n=>n.id),[snippet.id]);
 const urls=['javascript:void 0','https://www.x.com/alice/status/123/likes'];
 assert.deepEqual((await dispatch('CR_PAGE_TASKS',{urls},feed)).map(task=>task.id),['attention']);
 assert.deepEqual(await dispatch('CR_PAGE_TASKS',{urls:[...Array(100).fill('file:///discard'),urls[1]]},feed),[]);
 await dispatch('CR_TASK_ANCHORS',{urls,found:['attention']},feed);assert.equal((await dispatch('CR_TASK_GET',{id:'attention'},ui)).anchorStatus,'found');
 await assert.rejects(dispatch('CR_DELETE_SNIPPET',{id:snippet.id},feed),/只允许从扩展界面/);
 const collected=await dispatch('CR_SAVE_CANDIDATE',{snippetId:snippet.id,index:0},ui);
 assert.equal(collected.entry.ipaUK,candidate.ipaUK);assert.equal(collected.entry.ipaUS,candidate.ipaUS);assert.equal(collected.entry.partOfSpeech,candidate.partOfSpeech);assert.deepEqual(collected.entry.components,candidate.components);
 assert.equal(await dispatch('CR_DELETE_SNIPPET',{id:snippet.id},ui),true);
 assert.deepEqual(await dispatch('CR_CARD_LOAD',{mode:'passage',snippetId:snippet.id,request:passage},feed),{task:null,data:null});
});

test('clipped and full selections share one durable submission and one full-surface explanation',async()=>{
 const h=harness(),text="As long as this continues we're doomed.",partial=request('doom',text),full=request('doomed',text);
 const one=(await h.queue.submit(partial)).task,two=(await h.queue.submit(full)).task;
 assert.equal(one.id,two.id);
 await wait(()=>h.calls.length===1);
 assert.equal(h.calls[0].payload.selected,'doomed');
 assert.equal(h.calls[0].payload.after,'.');
 h.calls[0].resolve(output('doomed','doom'));
 const done=await wait(async()=>{const task=await h.queue.get(one.id);return task.state==='done'&&task;});
 assert.equal(done.data.entry.canonical,'doom');
 assert.equal(done.data.current.selected,'doomed');
 assert.equal(done.data.current.before,"As long as this continues we're");
 assert.deepEqual((await h.repository.index())[0].forms,['doom','doomed']);
 assert.equal((await h.queue.submit(partial)).data.current.id,done.data.current.id);
 assert.equal(h.calls.filter(c=>c.kind==='quick').length,1);
});

test('a model-proposed headword cannot turn a saved phrase or a compound into a standalone mark',async()=>{
 for(const [surface,head,kind] of [['designed to','design','phrase'],['co-founders','founder','compound']]){
  const h=harness(),req=request(surface,`They read “${surface}” in the note.`),{task}=await h.queue.submit(req);
  await wait(()=>h.calls.length===1);
  const result=output(surface,head);result.data.expression.kind='phrase';result.data.expression.ipaUK='/wrong scope/';
  h.calls[0].resolve(result);
  const done=await wait(async()=>{const value=await h.queue.get(task.id);return value.state==='done'&&value;});
  assert.equal(done.data.entry.canonical,surface);
  assert.equal(done.data.entry.kind,kind);
  assert.equal(done.data.entry.ipaUK,'');
  assert.equal(done.data.current.meaning,result.data.meaning);
  assert.deepEqual((await h.repository.index())[0].forms,[surface]);
 }
});

test('the same spelling at one location does not return another matched entry’s task or cache',async()=>{
 const h=harness(),req=request('saw','I saw it.'),config=providerIdentity(h.config()),hash=await contextKey(req,config);
 const {entry:verb}=await h.repository.saveTerm(output('saw','see').data.expression,req,hash,{});
 const {entry:noun}=await h.repository.saveTerm(output('saw','saw').data.expression,request('saw','A saw is in the shed.'),'noun',{});
 assert.equal(await h.queue.lookup({...req,entryId:noun.id}),null);
 assert.equal((await h.queue.lookup({...req,entryId:verb.id})).data.entry.id,verb.id);
 const receipt=await h.queue.submit({...req,entryId:noun.id});assert.ok(receipt.task);
 await wait(()=>h.calls.length===1);assert.equal(h.calls[0].payload.target.canonical,'saw');
 h.calls[0].resolve(output('saw','saw'));
 await wait(async()=>(await h.queue.get(receipt.task.id)).state==='done');
 assert.equal((await h.queue.submit({...req,entryId:verb.id})).data.entry.id,verb.id);
 assert.equal((await h.queue.submit({...req,entryId:noun.id})).data.entry.id,noun.id);
});

test('learning requests and their saved pronunciation use the recovered phrase, not its old headword',async()=>{
 const h=harness(),req=request('designed to','It was designed to last.');
 await h.repository.import({version:1,entries:[{id:'legacy',canonical:'design',kind:'phrase',aliases:['design','designed to'],learning:{status:'empty'}}],
  contexts:[{...req,entryId:'legacy',surface:req.selected,hash:'legacy-phrase',meaning:'旨在耐用'}],snippets:[]});
 const [entry]=(await h.repository.snapshot()).entries;
 assert.equal((await h.repository.get(entry.id)).entry.canonical,'designed to');
 const queued=await h.queue.enrich(entry.id);
 await wait(()=>h.calls.length===1);
 assert.equal(h.calls[0].payload.canonical,'designed to');
 assert.equal((await h.queue.get(queued.id)).selected,'designed to');
 h.calls[0].resolve({...learnOutput,data:{...learnOutput.data,usage:'designed to 引出设计目的。',ipaUS:'/dɪˈzaɪnd tə/'}});
 await wait(async()=>(await h.queue.get(queued.id)).state==='done');
 const saved=await h.repository.get(entry.id);
 assert.equal(saved.entry.ipaUS,'/dɪˈzaɪnd tə/');
 assert.equal(saved.entry.learning.usage,'designed to 引出设计目的。');
 assert.equal(saved.contexts[0].hash,'legacy-phrase');
});

test('a delayed learning result cannot attach the previous phrase to a changed expression scope',async()=>{
 const h=harness(),req=request('designed to','It was designed to last.');
 await h.repository.import({version:1,entries:[{id:'legacy',canonical:'design',kind:'phrase',aliases:['design','designed to']}],
  contexts:[{...req,entryId:'legacy',surface:req.selected,hash:'legacy-phrase',meaning:'旨在耐用'}],snippets:[]});
 const [entry]=(await h.repository.snapshot()).entries,task=await h.queue.enrich(entry.id);
 await wait(()=>h.calls.length===1);
 assert.equal(h.calls[0].payload.canonical,'designed to');
 // A synced standalone context proves the old entry also covered the word.
 const standalone=request('design','The design was simple.');
 await h.repository.transaction(d=>d.contexts.push({...d.contexts[0],...standalone,entryId:entry.id,id:'standalone',hash:'standalone',surface:'design'}));
 assert.equal((await h.repository.get(entry.id)).entry.canonical,'design');
 h.calls[0].resolve({...learnOutput,data:{...learnOutput.data,ipaUS:'/old scope/'}});
 const failed=await wait(async()=>{const t=await h.queue.get(task.id);return ['done','failed'].includes(t.state)&&t;});
 assert.equal(failed.state,'failed');
 assert.match(failed.error,/范围已变化/);
 assert.equal((await h.repository.get(entry.id)).entry.ipaUS,'');
 await h.queue.retry(task.id);
 await wait(()=>h.calls.length===2);
 assert.equal(h.calls[1].payload.canonical,'design');
 await h.queue.cancel(task.id);
});

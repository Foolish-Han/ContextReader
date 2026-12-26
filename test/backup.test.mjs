import test from 'node:test';
import assert from 'node:assert/strict';
import {createRepository} from '../src/shared/store.mjs';

test('a backup keeps occurrence positions, provider provenance and uncollected passage candidates',async()=>{
  const adapter=()=>{let d;return {read:async()=>d,write:async v=>{d=structuredClone(v);}};};
  const a=createRepository(adapter());
  const expression={canonical:'hone',surface:'honed',kind:'word',ipa:'',partOfSpeech:'verb',baseMeanings:['磨练'],meaning:'技能得到磨练',note:''};
  const request={kind:'term',selected:'honed',sentence:'Skills can be honed.',context:'Skills can be honed.',before:'Skills can be',after:'.',source:{url:'https://example.com/post',title:'Post'}};
  const provider={mode:'codex',model:'configured',service:'codex-sdk'};
  await a.saveTerm(expression,request,'one',provider);
  await a.saveSnippet({meaning:'句意',explanation:'结构',uncertainty:'',candidates:[expression]},request,'snippet',provider);
  const b=createRepository(adapter());await b.import(await a.snapshot());const d=await b.snapshot();
  assert.equal(d.contexts[0].before,'Skills can be');assert.equal(d.contexts[0].after,'.');assert.deepEqual(d.contexts[0].provider,provider);assert.equal(d.snippets[0].candidates[0].canonical,'hone');assert.deepEqual(d.snippets[0].provider,provider);
  assert.equal(d.snippets[0].before,request.before);assert.equal(d.snippets[0].after,request.after);
});

test('passage index is source-scoped, keeps selected positions and conservatively restores legacy anchors',async()=>{
 const repository=createRepository({read:async()=>undefined,write:async()=>{}}),source={url:'https://example.com/read',title:'Read'};
 await repository.saveSnippet({meaning:'句意',explanation:'',uncertainty:'',candidates:[]},{selected:'Read it.',context:'Read it. Read it.',sentence:'Read it. Read it.',before:'',after:'Read it.',source},'new',{});
 await repository.import({version:1,entries:[],contexts:[],snippets:[{id:'old',hash:'old',text:'A legacy sentence.',context:'A legacy sentence.',source},{id:'ambiguous',hash:'ambiguous',text:'Again.',context:'Again. Again.',source}]});
 const index=await repository.passageIndex(source.url);assert.equal(index.length,2);assert.equal(index[0].request.after,'Read it.');assert.equal(index[1].request.before,'');assert.deepEqual(await repository.passageIndex('https://example.com/other'),[]);assert.equal((await repository.getSnippet(index[0].id)).snippet.meaning,'句意');assert.equal('meaning' in index[0],false);
});

test('backup import keeps saved learning during an interrupted refresh and preserves human edits',async()=>{
 const repository=createRepository({read:async()=>undefined,write:async()=>{}});
 const previous={usage:'之前保存的用法',memory:'之前的记忆',examples:[{english:'An example.',chinese:'一个例句。'}]};
 await repository.import({version:1,entries:[
  {id:'refreshing',canonical:'refreshing',learning:{status:'pending',refreshing:true,...previous}},
  {id:'failed',canonical:'failed',learning:{status:'failed',...previous}},
  {id:'edited',canonical:'edited',learning:{status:'ready',edited:true,...previous}}
 ],contexts:[],snippets:[]});
 const saved=await repository.snapshot(),byName=name=>saved.entries.find(e=>e.canonical===name);
 for(const name of ['refreshing','failed']){
  const learning=byName(name).learning;
  assert.equal(learning.status,'failed');
  assert.equal(learning.usage,previous.usage);
  assert.deepEqual(learning.examples,previous.examples);
 }
 assert.equal(byName('edited').learning.edited,true);
 await repository.learning(byName('edited').id,{status:'ready',usage:'模型覆盖'});
 assert.equal((await repository.snapshot()).entries.find(e=>e.canonical==='edited').learning.usage,previous.usage);
 assert.equal((await repository.internal()).tasks?.length||0,0);
});

const setup=()=>createRepository({read:async()=>undefined,write:async()=>{}});
test('v2 backup round trip preserves manual reading, cognitive fields, candidates and edited cards; malformed additions roll back',async()=>{
 const a=setup(),b=setup(),pair={targetLanguage:'ja',nativeLanguage:'en'};
 const word={canonical:'手紙',surface:'手紙',reading:'てがみ',readingKind:'kana',romanization:'tegami',register:'formal',l2Gloss:'書状',coreBridge:'A written message.',collocationFrame:'手紙を書く',senseRelation:'new-sense',components:[{word:'手紙',reading:'てがみ'}]};
 const req={...pair,kind:'term',context:'手紙を書く。',sentence:'手紙を書く。',selected:'手紙',before:'',after:'を書く。',source:{url:'https://example.org/'}};
 const {entry}=await a.saveTerm(word,req,'one',{});await a.setStage(entry.id,'internalized');await a.edit(entry.id,{romanization:'te-gami'});
 await a.learning(entry.id,{status:'ready',edited:true,usage:'Write',registerContrast:'Formal',etymology:'unverified',examples:[{target:'手紙',native:'letter'}]});
 await a.saveSnippet({meaning:'write',candidates:[word]},{...req,selected:req.sentence,kind:'passage',after:''},'two',{});
 const backup=await a.snapshot();assert.equal(backup.version,2);await b.import(backup);
 const {entries:[saved],contexts:[context],snippets:[snippet]}=await b.snapshot();
 assert.equal(saved.stage,'internalized');assert.equal(saved.manualReading,true);assert.equal(saved.romanization,'te-gami');
 assert.equal(saved.learning.etymology,'');assert.equal(saved.learning.edited,true);assert.deepEqual(saved.learning.examples,[{target:'手紙',native:'letter'}]);
 assert.equal(context.register,'formal');assert.equal(context.coreBridge,word.coreBridge);assert.equal(context.senseRelation,'new-sense');
 assert.equal(snippet.candidates[0].reading,'てがみ');assert.equal(snippet.candidates[0].components[0].reading,'てがみ');
 for(const change of [
  d=>{d.entries[0].stage='bad';},d=>{d.entries[0].readingKind='bad';},d=>{d.entries[0].targetLanguage='xx';},
  d=>{d.entries[0].learning.registerContrast='x'.repeat(601);},d=>{d.contexts[0].nativeLanguage='invalid';},
  d=>{d.contexts[0].senseRelation='invalid';},d=>{d.contexts[0].coreBridge='x'.repeat(201);},d=>{d.snippets[0].candidates[0].reading='x'.repeat(161);},
  d=>{d.entries[0].components[0].foreign='no';},d=>{d.snippets[0].candidates[0].components[0].romanization='x'.repeat(161);}
 ]){
  const bad=structuredClone(backup);change(bad);const target=setup();
  await assert.rejects(target.import(bad));assert.equal((await target.snapshot()).entries.length,0);
 }
});
const phrase={canonical:'rule of thumb',surface:'rule of thumb',kind:'phrase',partOfSpeech:'',baseMeanings:['经验法则'],meaning:'经验法则',note:''};
const phraseRequest={kind:'term',selected:phrase.surface,sentence:'Use a rule of thumb.',context:'Use a rule of thumb.',before:'Use a',after:'.',source:{url:'https://example.com/read'}};
const breakdown=[{word:'rule',ipaUK:' [ruːl] ',ipaUS:'ruːl',partOfSpeech:'名词',meaning:'法则'}];
test('new contexts backfill missing lexical fields; passive saves and imports respect a manual clear',async()=>{
 const repo=setup(),{entry}=await repo.saveTerm(phrase,phraseRequest,'one',{});
 assert.deepEqual((await repo.index())[0].components,[]);
 await repo.edit(entry.id,{base:'人工释义',note:'人工备注',ipaUS:' [ruːl əv θʌm] '});
 const rich={...phrase,ipaUK:'[ruːl əv θʌm]',ipaUS:'/other/',partOfSpeech:'名词短语',components:breakdown};
 assert.equal((await repo.saveTerm(rich,phraseRequest,'two',{},entry.id)).created,false);
 let latest=(await repo.get(entry.id,'two')).entry;
 assert.equal(latest.ipaUK,'/ruːl əv θʌm/');assert.equal(latest.ipaUS,'/ruːl əv θʌm/');assert.equal(latest.partOfSpeech,'名词短语');
 assert.deepEqual(latest.components,[{...breakdown[0],ipaUK:'/ruːl/',ipaUS:'/ruːl/'}]);
 assert.deepEqual(latest.baseMeanings,['人工释义']);assert.equal(latest.note,'人工备注');
 await repo.edit(entry.id,{ipaUK:' [待确认] '});
 const afterClear=await repo.saveTerm(rich,phraseRequest,'three',{},entry.id);
 assert.equal(afterClear.entry.ipaUK,'');
 const backup={version:1,entries:[{...rich,canonical:'RULE OF THUMB',manualIpa:['ipaUK'],components:[{word:'different'}],baseMeanings:['其他义'],note:'其他备注'}],contexts:[],snippets:[]};
 assert.deepEqual(await repo.import(backup),{added:0,total:1});
 latest=(await repo.get(entry.id)).entry;
 assert.equal(latest.ipaUK,'');assert.equal(latest.ipaUS,'/ruːl əv θʌm/');assert.equal(latest.components[0].word,'rule');
 assert.deepEqual(latest.manualIpa,['ipaUS','ipaUK']);
 assert.deepEqual(latest.baseMeanings,['人工释义']);assert.equal(latest.note,'人工备注');

 const restored=setup();await restored.import(await repo.snapshot());
 const [imported]=(await restored.snapshot()).entries;
 assert.equal(imported.ipaUK,'');assert.equal(imported.ipaUS,latest.ipaUS);
 assert.deepEqual(imported.manualIpa,['ipaUS'],'backup import only restores provenance for non-empty accents');
});

test('regeneration replaces populated model fields, never clears good fields or overwrites a human IPA correction',async()=>{
 const repo=setup(),{entry}=await repo.saveTerm({...phrase,ipaUK:'/ruːl əv θʌm/',ipaUS:'/ruːl əv θʌm/',components:breakdown},phraseRequest,'initial',{});
 const contextId=(await repo.cached('initial')).current.id;
 const noteOnly=await repo.edit(entry.id,{note:'人工备注',ipaUK:' [ruːl əv θʌm] ',ipaUS:'/ruːl əv θʌm/'});
 assert.equal(noteOnly.manualIpa,undefined);
 const correction=await repo.edit(entry.id,{ipaUK:'[ruːl ɒv θʌm]',ipaUS:'/ruːl əv θʌm/'});
 assert.deepEqual(correction.manualIpa,['ipaUK']);
 const regenerate=(patch,hash)=>repo.transaction(d=>repo.applyTerm(d,{...phrase,...patch},phraseRequest,hash,{},entry.id,{replace:true,contextId}));
 const fresh=await regenerate({ipaUK:'/fresh/',ipaUS:'/rul əv θʌm/',partOfSpeech:'固定短语',components:[{word:'thumb',meaning:'拇指'}]},'fresh');
 assert.equal(fresh.entry.ipaUK,'/ruːl ɒv θʌm/');assert.equal(fresh.entry.ipaUS,'/rul əv θʌm/');assert.equal(fresh.entry.partOfSpeech,'固定短语');assert.equal(fresh.entry.components[0].word,'thumb');
 assert.deepEqual(fresh.entry.manualIpa,['ipaUK']);assert.equal(fresh.entry.note,'人工备注');
 const empty=await regenerate({ipaUK:'',ipaUS:'—',components:[]},'empty');
 assert.equal(empty.entry.ipaUK,fresh.entry.ipaUK);assert.equal(empty.entry.ipaUS,fresh.entry.ipaUS);assert.deepEqual(empty.entry.components,fresh.entry.components);assert.equal(empty.entry.partOfSpeech,fresh.entry.partOfSpeech);
 assert.equal((await repo.cached('initial')).current.id,contextId);
});

test('backup import validates and bounds entry and passage breakdowns, including backfill on duplicate entries',async()=>{
 const repo=setup(),{entry}=await repo.saveTerm(phrase,phraseRequest,'existing',{});
 const raw=[null,{word:''},...Array.from({length:12},(_,n)=>({...breakdown[0],word:`part${n}`,meaning:'义'.repeat(500),untrusted:true}))];
 const result=await repo.import({version:1,entries:[{id:'old',...phrase,ipaUK:'[ruːl əv θʌm]',manualIpa:['ipaUK'],components:raw},{id:'new',...phrase,canonical:'rulebook',components:raw}],contexts:[],snippets:[{hash:'passage',text:'Use a rule of thumb.',candidates:[{...phrase,ipaUS:'[ruːl əv θʌm]',components:breakdown}]}]});
 assert.deepEqual(result,{added:1,total:2});
 for(const item of await repo.index()){
  assert.equal(item.components.length,8);assert.equal(item.components[0].word,'part0');assert.equal(item.components[0].meaning.length,400);assert.equal('untrusted' in item.components[0],false);
 }
 const merged=(await repo.get(entry.id)).entry;
 assert.equal(merged.components[0].ipaUK,'/ruːl/');assert.equal(merged.ipaUK,'/ruːl əv θʌm/');assert.deepEqual(merged.manualIpa,['ipaUK']);
 const {snippet}=await repo.cached('passage');assert.equal(snippet.candidates[0].components[0].ipaUS,'/ruːl/');assert.equal(snippet.candidates[0].ipaUS,'/ruːl əv θʌm/');
});

test('passage lookup opts into same-origin siblings and canonicalizes visible URLs without duplicating notes',async()=>{
 const repo=setup(),result={meaning:'句意',explanation:'',uncertainty:'',candidates:[]};
 const save=(hash,url)=>repo.saveSnippet(result,{...phraseRequest,kind:'passage',source:{url}},hash,{});
 const tweet=await save('tweet','https://twitter.com/Alice/status/123/photo/1?s=20');
 const another=await save('another','https://x.com/bob/status/456');
 const external=await save('external','https://example.com/read');
 assert.deepEqual(await repo.passageIndex('https://x.com/home'),[]);
 assert.deepEqual((await repo.passageIndex('https://mobile.x.com/Alice/status/123/quotes')).map(p=>p.id),[tweet.id]);
 const options={includeOrigin:true,extraUrls:['https://www.x.com/alice/status/123/likes','https://example.com/read?utm_source=test','file:///foo']};
 assert.deepEqual(new Set((await repo.passageIndex('https://mobile.twitter.com/home',options)).map(p=>p.id)),new Set([tweet.id,another.id,external.id]));
 assert.equal((await repo.passageIndex('https://mobile.twitter.com/home',options)).length,3);
 assert.deepEqual((await repo.passageIndex('https://x.com/home',{extraUrls:options.extraUrls})).map(p=>p.id),[tweet.id,external.id]);
});

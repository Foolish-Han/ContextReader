import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {TARGET_LANGUAGES,TARGET_LANGUAGE_OPTIONS,NATIVE_LANGUAGES,normalizeNativeLanguage,normalizeTargetLanguage,normalizeUiLocale,
  entryIdentityKey,defaultSpeechLang,isRtl,detectTargetLanguage,selectionLanguage,declaredLanguage} from '../src/shared/languages.mjs';
import {readingIndex,selectionEdges,completeTermSelection,expandSelection} from '../src/shared/text.mjs';
import {createTaskQueue} from '../src/background/tasks.mjs';
import {createEngine} from '../src/background/engine.mjs';
import {DEFAULTS,selectionKind,passageCandidateRequest,providerIdentity,exampleTarget,exampleNative,entryStage,makeMatcher} from '../src/shared/core.mjs';
import {QUICK_SCHEMA,LEARN_SCHEMA,SYSTEM,LEARNING_SYSTEM,quickSchemaFor,learnSchemaFor,promptFor,parseResult} from '../src/shared/model.mjs';
import {createRepository} from '../src/shared/store.mjs';
import {createI18n,readingLocale,resolveUiLocale} from '../src/shared/i18n.mjs';

test('automatic UI follows the native language, not the text or the service settings',()=>{
 for(const native of ['zh','zh-CN','zh-TW','zh-Hant-HK'])assert.equal(resolveUiLocale('auto',native),'zh-CN');
 for(const native of ['es','en','ja','ar','fr'])assert.equal(resolveUiLocale('auto',native),'en');
 assert.equal(resolveUiLocale('en','zh-CN'),'en');
 assert.equal(resolveUiLocale('zh-CN','es'),'zh-CN');
 assert.deepEqual(readingLocale({...DEFAULTS,nativeLanguage:'es'}),{uiLocale:'en',targetLanguage:'en'});
 assert.deepEqual(readingLocale({...DEFAULTS,targetLanguage:'ar'}),{uiLocale:'zh-CN',targetLanguage:'ar'});
});

test('the interface localizes counts, dates, self-names and the polyglot preference',()=>{
 const en=createI18n('en'),zh=createI18n('zh-CN');
 assert.deepEqual([0,1,3].map(n=>en.formatPlural(n,'contexts')),['0 contexts','1 context','3 contexts']);
 assert.equal(zh.formatPlural(3,'contexts'),'3 条语境');
 assert.equal(en.t('menu.explain'),'Explain selection with Context Reader');
 assert.equal(zh.t('menu.explain'),'用语境解释所选内容');
 assert.equal(en.t('missing.key'),'missing.key');
 assert.equal(en.languageName('auto'),'Auto-detect (polyglot)');
 assert.equal(zh.languageName('auto'),'自动识别（多语混读）');
 assert.match(en.languageName('es'),/Spanish.*español/iu);
 assert.match(zh.languageName('ja'),/日语.*日本語/u);
 assert.notEqual(en.languageName('zh-CN'),en.languageName('zh-TW'));
 const instant=Date.UTC(2026,7,14),options={month:'long',day:'numeric',timeZone:'UTC'};
 assert.equal(en.formatDate(instant,options),'August 14');
 assert.equal(zh.formatDate(instant,options),'8月14日');
});

const repository=()=>createRepository({read:async()=>undefined,write:async()=>{}});
const source={url:'https://example.org/read',title:'Read'};
const term=(word,targetLanguage='en',nativeLanguage='zh-CN')=>({kind:'term',selected:word,sentence:word,context:word,before:'',after:'',source,targetLanguage,nativeLanguage});
const expression={canonical:'食べる',surface:'食べた',kind:'word',reading:'/たべる/',readingKind:'kana',romanization:'taberu',partOfSpeech:'動詞',baseMeanings:['吃'],meaning:'吃过',note:'过去式',components:[],l2Gloss:'食事をした',register:'conversational',collocationFrame:'[物] を食べる',coreBridge:'把食物吃下去。'};
const result={kind:'term',expression,meaning:'吃过',explanation:'过去式',uncertainty:'',candidates:[],senseRelation:'nuance',matchedSenseId:'s1'};
const parse=(targetLanguage,extra={})=>parseResult(JSON.stringify({...result,...extra}),'quick',{targetLanguage});

test('all 132 supported pairs have distinct explanation cache keys, pronunciation schemas and usable example shapes',()=>{
 assert.deepEqual(TARGET_LANGUAGES,['en','ja','es','fr','de','ko','ru','pt','it','zh','ar']);
 assert.deepEqual(NATIVE_LANGUAGES,['zh-CN','zh-TW','en','ja','es','fr','de','ko','ru','pt','it','ar']);
 assert.equal(normalizeTargetLanguage('JA_jp'),'ja');assert.equal(normalizeTargetLanguage('unknown'),'en');
 assert.equal(normalizeNativeLanguage('zh-Hant-HK'),'zh-TW');assert.equal(normalizeNativeLanguage('unknown'),'zh-CN');
 assert.equal(normalizeUiLocale('fr'),'auto');assert.equal(defaultSpeechLang('zh-TW'),'zh-TW');assert.ok(isRtl('ar'));
 const identities=new Set();
 for(const targetLanguage of TARGET_LANGUAGES)for(const nativeLanguage of NATIVE_LANGUAGES){
  const pair={targetLanguage,nativeLanguage},legacy=targetLanguage==='en'&&nativeLanguage==='zh-CN';
  identities.add(providerIdentity({...DEFAULTS,...pair}));
  const quick=quickSchemaFor(targetLanguage),learn=learnSchemaFor(targetLanguage,nativeLanguage);
  for(const item of [quick.properties.expression,quick.properties.candidates.items]){
   for(const k of ['l2Gloss','register','collocationFrame','coreBridge'])assert.ok(item.required.includes(k));
   for(const k of ['ipaUK','ipaUS'])assert.equal(k in item.properties,targetLanguage==='en');
   for(const k of ['reading','readingKind','romanization'])assert.equal(k in item.properties,targetLanguage!=='en');
  }
  assert.deepEqual(learn.properties.examples.items.required,legacy?['english','chinese']:['target','native']);
  assert.ok(learn.required.includes('registerContrast'));
  const {system}=promptFor('quick',{selected:'test'},pair);
  if(targetLanguage!=='en'){assert.doesNotMatch(system,/ipaUK|ipaUS/);assert.match(system,/reading/);}
  if(legacy){assert.equal(quick,QUICK_SCHEMA);assert.equal(learn,LEARN_SCHEMA);assert.equal(system,SYSTEM);assert.equal(promptFor('learn',{},pair).system,LEARNING_SYSTEM);}
 }
 assert.equal(identities.size,132);
 assert.match(promptFor('quick',{},{targetLanguage:'en',nativeLanguage:'en'}).system,/monolingual/);
 assert.match(promptFor('quick',{},{targetLanguage:'fr',nativeLanguage:'es'}).system,/Spanish \(es\)/);
 assert.match(promptFor('quick',{},{targetLanguage:'ja'}).system,/假名.*Hepburn/);
});

test('auto distinguishes the selected script from its surroundings and defers ambiguous words',()=>{
 assert.ok(TARGET_LANGUAGE_OPTIONS.includes('auto'));
 assert.equal(normalizeTargetLanguage('auto'),'auto');
 assert.equal(normalizeNativeLanguage('auto'),'zh-CN');
 assert.throws(()=>entryIdentityKey('pain','auto'),/语言/);
 for(const [word,sentence,lang] of [
  ['食べる','Reading about 食べる','ja'],['研究','この研究を読む。','ja'],['논문','','ko'],['статья','','ru'],['كتاب','','ar'],
  ['研究','研究方法。','zh'],['paper','この paper is useful.','auto'],['paper','This paper is useful.','en'],['arbre','Les branches de cet arbre sont vertes.','fr'],
  ['l’école','','fr'],['qu’il','','fr'],['señal','','es'],['libro','El libro y las notas.','es'],
  ['Straße','','de'],['Buch','Das Buch ist neu.','de'],['coração','','pt'],['livro','Uma página do livro.','auto'],['livro','Uma referência aos capítulos do livro.','pt'],
  ['dell’acqua','','it'],['libro','Questo libro è nuovo.','it'],['café','café','auto'],['pain','pain','auto'],
 ])assert.equal(detectTargetLanguage(word,sentence,'en'),lang,word);
 assert.equal(detectTargetLanguage('文字','文字','zh-TW'),'auto');
 assert.equal(selectionKind('この文章は長いです。','auto'),'passage');
 const schema=quickSchemaFor('auto');
 assert.ok(schema.required.includes('detectedTargetLanguage'));
 assert.deepEqual(schema.properties.detectedTargetLanguage.enum,TARGET_LANGUAGES);
 for(const nativeLanguage of ['zh-CN','en'])assert.match(promptFor('quick',term('pain'),{targetLanguage:'auto',nativeLanguage}).system,/detectedTargetLanguage/);
 for(const detectedTargetLanguage of [undefined,'auto','invalid','en-GB'])assert.throws(()=>parse('auto',{detectedTargetLanguage}),/语言/);
 assert.equal(parse('auto',{detectedTargetLanguage:'ja'}).expression.reading,'たべる');
 const english=parse('auto',{detectedTargetLanguage:'en',expression:{...expression,canonical:'pain',surface:'pain',ipaUK:'/peɪn/',ipaUS:'/peɪn/'}});
 assert.equal(english.expression.ipaUS,'/peɪn/');assert.ok(!('reading' in english.expression));
});

test('one weak Latin cue, repeated cues and cross-language homographs defer to the quick explanation',()=>{
 for(const [word,sentence] of [
  ['left','My son left.'],['well','as well as expected'],['updates','OS updates'],['hard','die hard'],['day','per day'],
  ['fangen','Wir fangen an.'],['Buch','Wir fangen an.'],['book','The book.'],['time','The time, the place.'],
  ['pain','Le pain est the one that matters.'],['work','As OS work per day.'],
 ])assert.equal(detectTargetLanguage(word,sentence,'zh-CN'),'auto',sentence);
 assert.equal(selectionLanguage({selected:'left',sentence:'My son left.',languageHint:'en'},'zh-CN'),'en');
});

function selectedIn(selected,context){
 const start=context.indexOf(selected);
 return {...term(selected),context,sentence:context,...selectionEdges(context,start,start+selected.length)};
}

test('sentence evidence wins over the page root for selection and passive homographs; native Han stays undecided',()=>{
 const hint=lang=>{
  const doc=new JSDOM(`<html lang="${lang}"><body><p><em>word</em></p></body></html>`).window.document;
  return declaredLanguage(doc.querySelector('em').firstChild);
 };
 const en=hint('en'),zh=hint('zh-CN');
 const pain={...selectedIn('pain','Le pain est bon.'),languageHint:en};
 assert.equal(selectionLanguage({...selectedIn('jardin','Je suis dans le jardin pour voir les fleurs.'),languageHint:en},'zh-CN'),'fr');
 assert.equal(selectionLanguage({...selectedIn('niño','A niño.'),languageHint:en},'zh-CN'),'es');
 assert.equal(selectionLanguage({...selectedIn('学习','我在学习英语。'),languageHint:zh},'zh-CN'),'auto');
 const entries=[['pain','en'],['pain','fr'],['手紙','ja'],['手紙','zh']].map(([canonical,targetLanguage])=>({id:targetLanguage,canonical,targetLanguage}));
 const zhReader=readingIndex(entries,'auto','zh-TW'),enReader=readingIndex(entries,'auto','en');
 assert.equal(zhReader.select(pain).entryId,'fr');
 assert.deepEqual(zhReader.matcher(pain.sentence,()=>en).map(m=>m.entry.id),['fr']);
 const han={...selectedIn('手紙','手紙'),languageHint:zh};
 assert.equal(zhReader.select(han).entryId,undefined);
 assert.equal(enReader.select(han).entryId,'zh');
 assert.equal(enReader.select(selectedIn('手紙','手紙を読む。')).entryId,'ja');
});

test('auto completion and expansion share French and Italian elision boundaries, not arbitrary apostrophes',()=>{
 for(const [context,word,expanded,prefix] of [['l’arbre est grand.','arbre','arbre est','l’'],['dell’arte moderna.','arte','arte moderna','dell’']]){
  const request=selectedIn(word,context);
  assert.equal(completeTermSelection(request,'auto').selected,word);
  assert.deepEqual(expandSelection(request,expanded,'auto'),selectedIn(expanded,context));
  assert.equal(expandSelection(request,expanded,'auto').before,prefix);
  assert.equal(expandSelection(request,expanded,'en'),null);
 }
 assert.equal(expandSelection(selectedIn('t',"don't stop"),'t stop','auto'),null);
});

test('auto combines saved forms, disambiguates homographs and only reopens retired words on selection',async()=>{
 const repo=repository();
 for(const [word,lang,stage] of [['learn','en'],['勉強','ja'],['arbre','fr','dimmed'],['pain','en'],['pain','fr'],['休止','ja','paused'],['覚えた','ja','internalized']]){
  const {entry}=await repo.saveTerm({canonical:word,surface:word,baseMeanings:[lang]},term(word,lang),lang+word,{});
  if(stage)await repo.setStage(entry.id,stage);
 }
 const entries=await repo.index({targetLanguage:'auto'}),{matcher,select}=readingIndex(entries,'auto');
 const hits=(text,hint)=>matcher(text,hint).map(m=>[text.slice(m.start,m.end),m.entry.targetLanguage]);
 assert.deepEqual(hits('learn learner 勉強する。l’arbre。休止 覚えた 母语原文。'),[['learn','en'],['勉強','ja'],['arbre','fr']]);
 assert.deepEqual(hits('Le pain est bon. The pain is gone.'),[['pain','fr'],['pain','en']]);
 assert.deepEqual(hits('pain'),[]);assert.deepEqual(hits('pain',()=>'fr'),[['pain','fr']]);
 assert.deepEqual(hits('勉強',()=>'en'),[['勉強','ja']]);
 assert.deepEqual(hits('勉強',()=>'zh'),[]);
 const id=(word,lang)=>entries.find(e=>e.canonical===word&&e.targetLanguage===lang).id;
 assert.equal(select({...term('pain'),languageHint:'fr'}).entryId,id('pain','fr'));
 assert.equal(select(term('覚えた')).entryId,id('覚えた','ja'));
 assert.equal(select(term('休止')).entryId,undefined);
 assert.equal(select({...term('arbre'),sentence:'l’arbre',context:'l’arbre',before:'l’'}).entryId,id('arbre','fr'));
 const snapshot=await repo.snapshot();
 snapshot.entries[0].targetLanguage='auto';
 await assert.rejects(repository().import(snapshot),/字段|语言|格式/);
});

test('auto resolves once through the quick schema; cache, learning, passage and explicit modes share concrete identities',async()=>{
 let settings={...DEFAULTS,mode:'api',protocol:'gemini',baseUrl:'http://localhost:8080/v1',model:'quick',learnModel:'learn',targetLanguage:'auto'},disk;
 const repo=createRepository({read:async()=>disk,write:async value=>{disk=value;}});
 const learned=Promise.withResolvers(),saved=Promise.withResolvers(),calls=[];
 const french={...expression,canonical:'pain',surface:'pain',reading:'/pɛ̃/',readingKind:'ipa',romanization:'',baseMeanings:['面包']};
 const rpc=createEngine({repository:repo,settingsStore:{get:async()=>settings,set:async value=>{settings=value;}},
  publish:async()=>{
   const failed=disk?.tasks.find(t=>t.state==='failed'||t.state==='blocked'||t.state==='save_failed');
   if(failed)(disk.entries[0]?.learning.status==='ready'?saved:learned).reject(new Error(failed.error));
   if(disk?.entries[0]?.learning.status==='ready')learned.resolve();
   if(disk?.snippets.length)saved.resolve();
  },
  fetcher:async(url,init)=>{
   const body=JSON.parse(init.body),schema=body.generationConfig.responseJsonSchema;
   calls.push({schema,system:body.systemInstruction.parts[0].text});
   const answer=schema.properties.usage?{usage:'du pain',memory:'',etymology:'',etymologySource:'',examples:[]}:
    {...result,expression:french,detectedTargetLanguage:'fr',kind:calls.length===1?'term':'passage'};
   return new Response('data: '+JSON.stringify({candidates:[{content:{parts:[{text:JSON.stringify(answer)}]},finishReason:'STOP'}]})+'\n\n',
    {headers:{'Content-Type':'text/event-stream'}});
  }}).dispatch;
 const req=term('pain','en'),passage={...req,kind:'passage'};
 await rpc('CR_SUBMIT',req);await learned.promise;
 const [entry]=await rpc('CR_GET_INDEX');
 assert.equal(entry.targetLanguage,'fr');assert.ok(calls[0].schema.required.includes('detectedTargetLanguage'));
 assert.match(calls[1].system,/（fr）/);
 assert.equal((await rpc('CR_CARD_LOAD',{mode:'known',entryId:entry.id,request:req})).data.current.targetLanguage,'fr');
 assert.equal((await rpc('CR_SUBMIT',req)).cached,true);
 await rpc('CR_SUBMIT',passage);await saved.promise;
 assert.equal((await rpc('CR_PAGE_PASSAGES',{url:source.url})).length,1);
 assert.equal((await rpc('CR_SUBMIT',passage)).data.snippet.targetLanguage,'fr');
 await rpc('CR_SAVE_LANGUAGES',{targetLanguage:'fr',nativeLanguage:'zh-CN'});
 assert.equal((await rpc('CR_SUBMIT',req)).cached,true);
 assert.equal((await rpc('CR_SUBMIT',passage)).cached,true);
 await rpc('CR_SAVE_LANGUAGES',{targetLanguage:'en',nativeLanguage:'zh-CN'});
 assert.equal(await rpc('CR_TASK_LOOKUP',req),null);
 assert.deepEqual(await rpc('CR_PAGE_PASSAGES',{url:source.url}),[]);
 assert.equal(calls.length,3);
 const snapshot=await repo.snapshot();
 for(const item of [...snapshot.entries,...snapshot.contexts,...snapshot.snippets])assert.equal(item.targetLanguage,'fr');
});

test('an existing fixed passage keeps its auto lookup after completed tasks expire',async()=>{
 let disk,now=Date.UTC(2026,0,1),calls=0;
 const adapter={read:async()=>structuredClone(disk),write:async value=>{disk=structuredClone(value);}};
 const request={...term('Merci beaucoup.'),kind:'passage'};
 function start(targetLanguage){
  const done=Promise.withResolvers();
  const queue=createTaskQueue({repository:createRepository(adapter),now:()=>now,getSettings:async()=>({...DEFAULTS,targetLanguage}),
   getCredential:async()=>'',runInference:async config=>{
    calls++;
    return {data:{...result,kind:'passage',meaning:'answer '+calls,...(config.targetLanguage==='auto'?{detectedTargetLanguage:'fr'}:{})},model:'quick',provider:'fixture'};
   },
   publish:async()=>{
    const task=disk.tasks.at(-1);
    if(task?.state==='done')done.resolve();
    if(task?.error)done.reject(new Error(task.error));
   }});
  return {queue,done:done.promise};
 }
 const fixed=start('fr');
 await fixed.queue.submit(request);await fixed.done;
 const original=disk.snippets[0];
 const auto=start('auto');
 await auto.queue.submit(request);await auto.done;
 assert.equal(calls,2);assert.equal(disk.snippets.length,1);
 const [snippet]=disk.snippets;
 assert.equal(snippet.id,original.id);assert.equal(snippet.meaning,original.meaning);
 assert.deepEqual(snippet.hashAliases,[disk.tasks.at(-1).hashes[1]]);
 now+=8*86400000;
 const {queue}=start('auto');
 await queue.initialize();
 assert.deepEqual(disk.tasks,[]);
 assert.equal((await queue.lookup(request)).data.snippet.id,original.id);
 assert.equal((await queue.submit(request)).cached,true);
 assert.equal(calls,2);
});

test('reading normalization, component fallback, short cognitive fields and verified-source-only learning',()=>{
 const quick=parse('ja');assert.equal(quick.expression.reading,'たべる');assert.equal(quick.expression.romanization,'taberu');
 assert.equal(quick.expression.collocationFrame,'[物] を食べる');assert.equal(quick.matchedSenseId,'s1');assert.equal(quick.senseRelation,'nuance');
 assert.equal(parse('fr',{expression:{...expression,reading:'[aʁbʁ]',readingKind:'ipa'}}).expression.reading,'/aʁbʁ/');
 assert.equal(parse('zh',{expression:{...expression,reading:'/yǔ jìng/',readingKind:'pinyin'}}).expression.reading,'yǔ jìng');
 const components=[{word:'de',reading:'/də/'},{word:'nuit',reading:'/nɥi/'}];
 assert.equal(parse('fr',{expression:{...expression,components,reading:'',readingKind:'ipa'}}).expression.reading,'/də nɥi/');
 for(const [key,value] of [['readingKind','accent'],['reading','x'.repeat(161)],['romanization','x'.repeat(161)],['register','bogus'],['collocationFrame','x'.repeat(121)],['coreBridge','x'.repeat(201)],['l2Gloss','x'.repeat(161)]]){
  assert.throws(()=>parse('ja',{expression:{...expression,[key]:value}}),/字段/);
 }
 assert.throws(()=>parse('ja',{senseRelation:'novel'}),/字段/);assert.throws(()=>parse('ja',{matchedSenseId:'y'.repeat(65)}),/字段/);
 const card={usage:'example',memory:'hint',etymology:'unsupported',etymologySource:'https://example.org/',registerContrast:'polite vs casual',examples:[{target:'食べた。',native:'I ate.'}]};
 const learn=overrides=>parseResult(JSON.stringify({...card,...overrides}),'learn',{targetLanguage:'ja',nativeLanguage:'en'});
 const saved=learn();assert.equal(saved.etymology,'');assert.equal(saved.etymologySource,'');assert.equal(saved.registerContrast,card.registerContrast);
 assert.equal(exampleTarget(saved.examples[0]),'食べた。');assert.equal(exampleNative(saved.examples[0]),'I ate.');
 assert.equal(exampleTarget({english:'eat'}),'eat');assert.equal(exampleNative({chinese:'吃'}),'吃');
 assert.throws(()=>learn({registerContrast:'x'.repeat(601)}),/字段/);
});

test('prompt never serializes old contexts, even if a caller passes rich sense objects',()=>{
 const knownSenses=Array.from({length:5},(_,i)=>({id:`s${i}`,label:'释义',register:'formal',sentence:'PRIVATE',source:{title:'PRIVATE'},explanation:'PRIVATE'}));
 const target={canonical:'gift',kind:'word'};
 const {input}=promptFor('quick',{target,knownSenses});
 assert.doesNotMatch(input,/PRIVATE/);assert.deepEqual(JSON.parse(input).knownSenses.map(s=>s.id),['s0','s1','s2']);
 assert.equal(JSON.parse(promptFor('quick',{knownSenses}).input).knownSenses,undefined);
});

test('continuous sentences, mixed-script paragraphs and unambiguous candidate spans',()=>{
 for(const [lang,text,word] of [['zh','我们在真实语境中自然习得语言。','语境'],['ja','彼女は毎日新しい日本語を勉強しています。','勉強']]){
  assert.equal(selectionKind(text,lang),'passage');assert.equal(selectionKind(word,lang),'term');
  const found=makeMatcher([{id:word,canonical:word,targetLanguage:lang}])(text);
  assert.deepEqual(found.map(({start,end})=>text.slice(start,end)),[word]);
 }
 assert.equal(selectionKind('我今天早上去学校跟同学一起学习中文','zh'),'passage');
 const text='学生、生活、生。';assert.deepEqual(makeMatcher([{id:'s',canonical:'生',targetLanguage:'zh'}])(text).map(x=>x.start),[6]);
 for(const context of ['我们正在学习context这个词。','私はcontextを学ぶ']){
  const snippet={text:context,context,source,targetLanguage:'en'};
  assert.equal(passageCandidateRequest(snippet,{surface:'context'}).selected,'context');
  assert.equal(passageCandidateRequest(snippet,{surface:'学习'}),null);
  const entries=['context','学习','这个词'].map(canonical=>({id:canonical,canonical,targetLanguage:'en'}));
  assert.deepEqual(makeMatcher(entries)(context).map(m=>m.entry.id),['context']);
 }
});

test('homographs stay separate through import, Drive merge and language-filtered paint indexes',async()=>{
 const a=repository(),b=repository(),c=repository();
 const words=[['gift','en'],['Gift','de'],['pain','en'],['pain','fr'],['手紙','ja'],['手紙','zh'],['ü'.repeat(160),'de']];
 for(const [word,lang] of words)await a.saveTerm({canonical:word,surface:word,baseMeanings:[lang]},term(word,lang),lang+word,{});
 const exported=await a.snapshot(),{envelope}=await a.cloudPayload();assert.equal(exported.version,2);assert.equal(envelope.version,2);
 assert.deepEqual(envelope.documents.filter(d=>d.group==='entries').map(d=>d.key),['gift','lang:de:gift','pain','lang:fr:pain','lang:ja:手紙','lang:zh:手紙','lang:de:'+'ü'.repeat(160)]);
 await b.import(exported);await b.import(exported);await c.mergeCloud([envelope]);await c.mergeCloud([envelope]);
 for(const repo of [a,b,c]){
  assert.equal((await repo.snapshot()).entries.length,words.length);
  assert.deepEqual((await repo.index()).map(e=>e.canonical),['gift','pain']);
  for(const [word,lang] of words){
   const entry=(await repo.index({targetLanguage:lang})).find(e=>e.canonical===word);
   assert.equal(entry.baseMeanings[0],lang);assert.equal((await repo.get(entry.id)).contexts.length,1);
   assert.equal(entryIdentityKey(word,lang),lang==='en'?word:`lang:${lang}:${word.toLowerCase()}`);
  }
 }
});

test('regenerating a legacy context retains aliases only for the implicit en × zh-CN pair',async()=>{
 const word={canonical:'gift',surface:'gift',meaning:'礼物',baseMeanings:['礼物']};
 const legacy={version:1,entries:[{id:'gift',...word,kind:'word',aliases:['gift'],contextCount:1,paused:false}],
  contexts:[{id:'old',entryId:'gift',hash:'zh-hash-1',hashAliases:['zh-alias'],selected:'gift',surface:'gift',meaning:'礼物',context:'A gift.',sentence:'A gift.',source}],snippets:[]};
 for(const native of ['zh-CN','ja']){
  const db=createRepository({read:async()=>structuredClone(legacy),write:async()=>{}});
  const meaning=native==='ja'?'贈り物':'礼品';
  await db.saveTerm({...word,meaning},term('gift','en',native),'fresh',{},'gift',{replace:true,contextId:'old'});
  const {current}=await db.cached('fresh','gift');
  assert.equal(current.id,'old');assert.equal(current.nativeLanguage,native);assert.equal(current.meaning,meaning);
  for(const hash of ['zh-hash-1','zh-alias']){
   const cached=await db.cached(hash,'gift');
   if(native==='ja')assert.equal(cached,null);
   else assert.equal(cached.current.meaning,'礼品');
  }
 }
});

test('manual stages are reversible and never silently undone by unpause, learning or passive saves',async()=>{
 const repo=repository(),request=term('word'),word={canonical:'word',surface:'word'}, {entry}=await repo.saveTerm(word,request,'original',{});
 assert.equal(entryStage({paused:true}),'paused');assert.equal(entryStage(entry),'active');
 await assert.rejects(repo.setStage(entry.id,'unknown'),/无效的标记状态。/);
 for(const stage of ['dimmed','internalized']){
  await repo.setStage(entry.id,stage);await repo.pause(entry.id,false);await repo.saveTerm(word,request,stage,{});await repo.learning(entry.id,{status:'ready',usage:'usage'});
  const [record]=await repo.index();assert.equal(record.stage,stage);assert.equal(record.paused,false);
  assert.equal(makeMatcher([record])('word').length,stage==='dimmed'?1:0);
  assert.equal((await repo.get(entry.id)).entry.edited,false);assert.equal((await repo.snapshot()).version,2);
 }
 await repo.pause(entry.id,true);assert.equal((await repo.index())[0].stage,'paused');assert.equal(makeMatcher(await repo.index())('word').length,0);
 await repo.pause(entry.id,false);assert.equal((await repo.index())[0].stage,'active');assert.equal((await repo.snapshot()).version,1);
});

test('revisits are local, bounded, deduplicated by canonical URL and excluded from Drive notifications and exports',async()=>{
 const repo=repository(),request=term('word'),word={canonical:'word',surface:'word',register:'formal'}, {entry}=await repo.saveTerm(word,request,'a',{});
 await repo.saveTerm({...word,register:'slang',senseRelation:'new-sense'},{...request,context:'word again'},'b',{});
 await repo.saveTerm({...word,senseRelation:'same',matchedSenseId:'b'},{...request,context:'that word'},'c',{});
 const before=await repo.cloudPayload();let changes=0;repo.onKnowledgeChange(()=>changes++);
 for(const suffix of ['?page=1','?page=4'])await repo.recordRevisit(entry.id,{url:'zotero://open-pdf/library/items/ABCD1234'+suffix,title:'T'.repeat(170),sentenceHint:'x'.repeat(210)});
 const visits=(await repo.internal()).revisits[entry.id];assert.equal(visits.length,1);assert.match(visits[0].url,/page=4/);
 assert.equal(visits[0].title.length,160);assert.equal(visits[0].sentenceHint.length,200);
 const view=(await repo.entrySnapshot()).entries[0];assert.equal(view.distinctOrigins,2);assert.equal(view.distinctRegisters,2);assert.equal(view.senseCount,2);
 for(let i=0;i<21;i++)await repo.recordRevisit(entry.id,{url:`https://site${i}.example.net/page?token=discard`,title:'LOCAL'});
 const latest=(await repo.internal()).revisits[entry.id];assert.equal(latest.length,20);assert.equal(latest.at(-1).url,'https://site1.example.net/page');
 assert.deepEqual(await repo.cloudPayload(),before);assert.equal(changes,0);assert.doesNotMatch(JSON.stringify(await repo.snapshot()),/LOCAL|revisits|distinctOrigins|distinctRegisters|senseCount/);
 await repo.deleteEntry(entry.id);assert.equal((await repo.internal()).revisits[entry.id],undefined);assert.equal(await repo.recordRevisit(entry.id,source),false);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import {JSDOM} from 'jsdom';
import {learningHtml,termHeading,componentsHtml,needsEnrichBackfill,historyHtml,contextUncertainty,quote} from '../src/ui/components.mjs';
import {QUICK_SCHEMA,parseResult,SYSTEM,LEARNING_SYSTEM} from '../src/shared/model.mjs';
import {markTypes,markPalette,markStyle} from '../src/shared/marks.mjs';
import {initLocale} from '../src/ui/locale.mjs';
import {englishError} from '../src/ui/errors.mjs';
import {taskActions,taskLabel,taskSummary} from '../src/ui/tasks.mjs';

test('English controls and Arabic content remain independent; Chinese still works after switching back',t=>{
 const dom=new JSDOM('<!doctype html><body></body>'),doc=dom.window.document;
 globalThis.document=doc;
 t.after(()=>{initLocale('card',{uiLocale:'zh-CN'});delete globalThis.document;dom.window.close();});
 const entry={canonical:'كتاب',targetLanguage:'ar',nativeLanguage:'es',reading:'kitaab',
  learning:{status:'ready',usage:'Libro',examples:[{target:'هذا كتاب.',native:'Este es un libro.'}]}};
 const task={id:'queued',state:'queued',kind:'quick'};
 initLocale('card',{uiLocale:'en',targetLanguage:'ar'});
 doc.body.innerHTML=termHeading(entry)+learningHtml(entry)+quote('هذا كتاب.','كتاب',entry)+taskActions(task);
 assert.equal(doc.documentElement.lang,'en');
 assert.equal(doc.title,'Reading card — Context Reader');
 assert.equal(doc.querySelector('.term-title[dir=rtl] bdi[lang=ar]').textContent,entry.canonical);
 assert.equal(doc.querySelector('.example bdi[lang=ar][dir=rtl]').textContent,'هذا كتاب.');
 assert.equal(doc.querySelector('.example-translation bdi[lang=es][dir=ltr]').textContent,'Este es un libro.');
 assert.equal(doc.querySelector('.source-quote[dir=rtl] bdi mark').textContent,entry.canonical);
 assert.equal(doc.querySelector('[data-task-cancel]').textContent,'Cancel task');
 assert.equal(taskLabel(task),'Queued');
 assert.equal(taskSummary([task]).text,'1 explanation pending');
 assert.equal(doc.querySelector('[data-speak]').dataset.lang,'ar-SA');
 assert.doesNotMatch(doc.body.innerHTML,/\p{Script=Han}/u);
 initLocale('card',{uiLocale:'zh-CN',targetLanguage:'ar'});
 assert.equal(doc.documentElement.lang,'zh-CN');
 assert.equal(doc.title,'语境解释');
 assert.equal(taskLabel(task),'已排队');
 assert.match(taskActions(task),/取消任务/u);
 assert.match(learningHtml(entry),/怎么用/u);
});

test('shared error translations preserve status codes, redaction and unknown provider details',()=>{
 for(const [message,expected] of [
  ['云端语境身份校验失败。',/context ID/],
  ['OpenRouter 登录未完成。',/OpenRouter sign-in/],
  ['无法读取或保存本机登录凭据。现有数据已保留，请重试。',/Existing data is unchanged/],
  ['此操作只允许从扩展界面发起。',/extension/],
  ['本地保存中断，资料尚未写入。',/haven’t been saved/],
  ['读音或语境字段格式不正确。',/pronunciation or context/],
  ['例句格式不正确。',/invalid examples/],
  ['模型未能确认所选原文的语言。',/identify the language/],
  ['收录前需要确定表达的语言。',/reading language/],
  ['本地保存失败，请检查 Zotero 数据目录权限与磁盘空间。',/Zotero data directory/],
  ['模型服务请求失败（HTTP 502），请检查服务地址和协议。',/HTTP 502/],
  ['Google Drive 请求失败（HTTP 409），本机资料保持不变。',/HTTP 409/],
  ['本机 Zotero 同步失败（HTTP 503），稍后自动重试。',/HTTP 503/],
 ]){
  const text=englishError(message);
  assert.match(text,expected);
  assert.doesNotMatch(text,/\p{Script=Han}/u);
 }
 assert.equal(englishError('Google 登录或授权未完成。Google 返回：用户取消了本次授权'),'Google sign-in or authorization didn’t finish. Google reported: Authorization canceled.');
 assert.equal(englishError('Google 登录或授权未完成。Google 返回：detail [已隐藏]'),'Google sign-in or authorization didn’t finish. Google reported: detail [redacted]');
 assert.equal(englishError('Provider: 例句格式不正确。'),'Provider: 例句格式不正确。');
});

function relativeLuminance(hex){
 const [r,g,b]=hex.slice(1).match(/../g).map(value=>{
  const s=parseInt(value,16)/255;
  return s<=0.04045?s/12.92:((s+0.055)/1.055)**2.4;
 });
 return 0.2126*r+0.7152*g+0.0722*b;
}
test('all eight editorial marker layers meet WCAG AA text contrast in light and dark',()=>{
 assert.deepEqual(Object.keys(markTypes),['passage','known','phrase','overlap','pending','suggestion','confirm','attention']);
 assert.deepEqual(Object.values(markTypes).map(type=>type.priority),[0,1,2,3,4,5,6,6]);
 for(const dark of [false,true]){
  for(const [kind,type] of Object.entries(markTypes)){
   const {background,ink,underline}=markPalette(kind,dark);
   const l=[relativeLuminance(ink),relativeLuminance(background)];
   const ratio=(Math.max(...l)+0.05)/(Math.min(...l)+0.05);
   assert.ok(ratio>=4.5,`${kind} (${dark?'dark':'light'}): ${ratio.toFixed(2)}:1`);
   if(!dark)assert.deepEqual({background:type.background,ink:type.ink,underline:type.underline},{background,ink,underline});
  }
  assert.notEqual(markPalette('known',dark).background,markPalette('phrase',dark).background);
 }
});
test('overlap combines a warm word fill and the phrase’s continuous double underline in both themes',()=>{
 for(const dark of [false,true]){
  const overlap=markPalette('overlap',dark),word=markPalette('known',dark),phrase=markPalette('phrase',dark);
  assert.equal(overlap.ink,word.ink);
  assert.notEqual(overlap.background,word.background);
  assert.equal(overlap.underline,phrase.underline);
  assert.equal(markStyle('overlap',dark),
   `background-color:${overlap.background};color:${overlap.ink};text-decoration:underline double ${overlap.underline} 2px;text-underline-offset:2px;text-decoration-skip-ink:none;text-shadow:none;`);
 }
 assert.equal(markStyle('known'),markStyle('known',false));
 assert.notEqual(markStyle('known'),markStyle('known',true));
});
test('quotes prefer standalone words and keep hyphenated components eligible',()=>{
 const text='About this change: it will start rolling out tomorrow.';
 const doc=new JSDOM(quote(text,'out')+quote('A domain-agnostic method.','agnostic')).window.document;
 const [sentence,compound]=doc.querySelectorAll('blockquote');
 assert.equal(sentence.textContent,text);
 assert.equal(sentence.innerHTML,'About this change: it will start rolling <mark>out</mark> tomorrow.');
 assert.equal(compound.innerHTML,'A domain-<mark>agnostic</mark> method.');
});
test('quotes escape source text and mark only the attested occurrence, including an older partial selection',()=>{
 const partial={context:'用中文解释。选中中文片段。',selected:'中文',before:'用中文解释。选中',after:'片段。'};
 const repeat={context:'The bank faces the river bank.',selected:'bank',before:'The bank faces the river',after:'.'};
 const doc=new JSDOM(quote('İn About, Out & a+b.','out')+quote('A <b> tag contains a+b.','a+b')+
  quote(partial.context,partial.selected,partial)+quote(repeat.context,repeat.selected,repeat)+quote('We are doomed.','doom')).window.document;
 assert.deepEqual([...doc.querySelectorAll('mark')].map(mark=>mark.textContent),['Out','a+b','中文','bank']);
 assert.equal(doc.querySelectorAll('blockquote')[3].innerHTML,'The bank faces the river <mark>bank</mark>.');
 assert.equal(doc.querySelector('b'),null);
});

test('learning disclosures default open while remaining user-collapsible',()=>{const document=new JSDOM(learningHtml({learning:{status:'ready',usage:'用法',memory:'联想',examples:[]}})).window.document;assert.equal(document.querySelectorAll('details[open]').length,2);const first=document.querySelector('details');first.open=false;assert.equal(first.open,false);});
test('British and American IPA are separate; legacy IPA never gets silently relabeled',()=>{const doc=new JSDOM(termHeading({canonical:'hone',ipaUK:'/həʊn/',ipaUS:'/hoʊn/',partOfSpeech:'动词'})).window.document;assert.deepEqual([...doc.querySelectorAll('.ipa-pair')].map(x=>x.textContent),['英/həʊn/','美/hoʊn/']);const old=new JSDOM(termHeading({canonical:'hone',ipa:'/legacy/'})).window.document;assert.ok(old.body.textContent.includes('尚未区分英美'));assert.equal(old.querySelectorAll('.ipa-pair').length,1);assert.ok(QUICK_SCHEMA.properties.expression.required.includes('ipaUK'));assert.ok(QUICK_SCHEMA.properties.expression.required.includes('ipaUS'));assert.ok(SYSTEM.includes('默 tacit地'));});
test('a hyphenated expression with unconfirmed pronunciation is visibly a compound and retains uncertainty',()=>{
 const result=parseResult(JSON.stringify({kind:'term',expression:{canonical:'jack-all',surface:'jack-alls',kind:'word',ipaUK:'',ipaUS:'',partOfSpeech:'名词',baseMeanings:['待核对'],meaning:'所给语境不足',note:''},meaning:'所给语境不足',explanation:'保留完整拼写',uncertainty:'可能是非常规用法。',candidates:[]}),'quick');
 assert.equal(result.expression.kind,'compound');assert.match(result.uncertainty,/非常规用法/);assert.match(result.uncertainty,/未确认.*读音/);const document=new JSDOM(termHeading(result.expression)).window.document;assert.equal(document.querySelector('.expression-kind').textContent,'复合词');assert.equal(document.querySelector('.ipa-unavailable').textContent,'读音待确认');assert.equal(document.querySelectorAll('.ipa-pair').length,0);
});

const properName={canonical:'Goldman Sachs Group',surface:'Goldman Sachs Group',kind:'phrase',ipaUK:'[ˈɡəʊldmən sæks ɡruːp]',ipaUS:'ˈɡoʊldmən sæks ɡruːp',partOfSpeech:'专有名词',baseMeanings:['高盛集团'],meaning:'高盛集团',note:''};
const component=(word,ipaUK,ipaUS)=>({word,ipaUK,ipaUS,partOfSpeech:'名词',meaning:'名称构成'});
const breakdown=[component('Goldman','[ˈɡəʊldmən]','ˈɡoʊldmən'),component('Sachs','sæks','sæks'),component('Group','ɡruːp','ɡruːp')];
const quick=(expression,extras={})=>parseResult(JSON.stringify({kind:'term',expression,meaning:'所给表达的意思',explanation:'',uncertainty:'',candidates:[],...extras}),'quick');
test('long phrases are compact and both accent chips play the canonical expression',()=>{
 const word=quick({...properName,components:breakdown}).expression;
 const doc=new JSDOM(termHeading(word)).window.document;
 assert.equal(doc.querySelector('h1.is-long[lang=en]').textContent,word.canonical);
 const chips=[...doc.querySelectorAll('button.ipa-pair.ipa-chip[type=button]')];
 assert.deepEqual(chips.map(chip=>[chip.dataset.lang,chip.dataset.speak,chip.textContent]),[
  ['en-GB',word.canonical,'英/ˈɡəʊldmən sæks ɡruːp/'],['en-US',word.canonical,'美/ˈɡoʊldmən sæks ɡruːp/'],
 ]);
 assert.equal(doc.querySelector('[data-copy][aria-label="复制表达"]').dataset.copy,word.canonical);
 const blank=new JSDOM(termHeading({...word,ipaUK:'',ipaUS:''},{showCopy:false})).window.document;
 assert.equal(blank.querySelector('.ipa-unavailable').textContent,'读音待确认');
 assert.equal(blank.querySelector('[data-copy]'),null);
});

test('breakdown opens by default, plays the specific word, and backfill detects missing data',()=>{
 const entry=quick({...properName,components:breakdown}).expression;
 const doc=new JSDOM(componentsHtml(entry)).window.document;
 assert.match(doc.querySelector('details.breakdown-block[open] summary').textContent,/逐词拆解.*3 词/u);
 assert.deepEqual([...doc.querySelectorAll('.component-head b')].map(word=>word.textContent),['Goldman','Sachs','Group']);
 assert.equal(doc.querySelector('[data-speak="Sachs"][data-lang="en-US"]').textContent,'美/sæks/');
 assert.equal(doc.querySelector('.component-meaning').textContent,breakdown[0].meaning);
 assert.equal(needsEnrichBackfill(entry),false);
 assert.equal(needsEnrichBackfill({...entry,ipaUK:''}),true);
 assert.equal(needsEnrichBackfill({...entry,components:[]}),true);
 assert.equal(needsEnrichBackfill({...entry,canonical:'rule-of-thumb',components:[]}),true);
 assert.equal(needsEnrichBackfill({...entry,canonical:'rule',components:[]}),false);
 assert.equal(componentsHtml({}), '');
});

test('one language-specific speech track, branch grouping and exact Zotero pages survive multilingual records',()=>{
 const entry={targetLanguage:'ja',canonical:'走る',reading:'はしる',romanization:'hashiru',ipaUK:'/stale/'};
 const records=[{hash:'second',senseRelation:'new-sense',source:{url:'zotero://open-pdf/library/items/ABCD1234?page=37',title:'文献'},
  meaning:'运行',register:'technical',collocationFrame:'コードが走る',coreBridge:'从奔跑到执行'},
  {hash:'same',matchedSenseId:'second',meaning:'执行'},{hash:'first',meaning:'奔跑'}];
 const doc=new JSDOM(termHeading(entry)+historyHtml(records,{entry})).window.document;
 assert.equal(doc.querySelectorAll('[data-speak]').length,1);
 assert.equal(doc.querySelector('[data-speak]').dataset.lang,'ja-JP');
 assert.equal(doc.querySelector('.term-title').lang,'ja');
 assert.match(doc.querySelector('.ipa-single').textContent,/はしる\s*hashiru/u);
 assert.doesNotMatch(doc.body.textContent,/stale/);
 assert.deepEqual([...doc.querySelectorAll('.sense-branch')].map(b=>b.querySelectorAll('.history-record').length),[2,1]);
 assert.equal(doc.querySelector('[data-zotero-source]').dataset.zoteroSource,records[0].source.url);
 assert.match(doc.querySelector('.source-domain').textContent,/p\.37/);
 assert.match(doc.querySelector('.context-cues').textContent,/专业\s*コードが走る/);
 assert.equal(doc.querySelector('.core-bridge').textContent,records[0].coreBridge);
});

test('history links open the canonical source and hide only obsolete pronunciation caveats',()=>{
 const entry={ipaUK:'/həʊn/'},context={id:'context-one',source:{url:'https://mobile.twitter.com/ALICE/status/123/photo/1?utm_source=example'},
  createdAt:'2026-11-12T16:00:00Z',provider:{model:'fixture'},meaning:'磨炼',sentence:'They honed their skills.',surface:'honed',
  uncertainty:'含义需核对，未提供音标。'};
 assert.equal(contextUncertainty(context,entry),'含义需核对。');
 assert.equal(contextUncertainty(context,{}),context.uncertainty);
 const doc=new JSDOM(historyHtml([context],{entry,allowDelete:true})).window.document;
 assert.equal(doc.querySelector('.source-domain a').href,'https://x.com/alice/status/123');
 assert.equal(doc.querySelector('.source-quote mark').textContent,'honed');
 assert.equal(doc.querySelector('.model-badge').textContent,'fixture');
 assert.equal(doc.querySelector('[data-delete-context]').dataset.deleteContext,context.id);
 assert.equal(doc.querySelector('.uncertainty').textContent,'含义需核对。');
});
test('quick schema requires separate accents and ordered component fields for every target and candidate',()=>{
 const {expression,candidates}=QUICK_SCHEMA.properties;
 for(const schema of [expression,candidates.items]){
  assert.ok(['canonical','surface','kind','ipaUK','ipaUS','components','partOfSpeech','baseMeanings','meaning','note'].every(name=>schema.required.includes(name)));
  assert.deepEqual(schema.properties.components.items.required,['word','ipaUK','ipaUS','partOfSpeech','meaning']);
  assert.equal(schema.properties.components.items.additionalProperties,false);
 }
 assert.match(SYSTEM,/每个目标表达和句段中的每个候选.*ipaUK.*ipaUS/);
 assert.match(SYSTEM,/Goldman Sachs Group/);assert.match(SYSTEM,/components.*最多 10 项/);
 assert.match(SYSTEM,/previous.*待复核/);assert.match(SYSTEM,/target.*保持/);
 assert.doesNotMatch(SYSTEM,/某一项没有把握就留空|短语、句段不编造整句音标/);
 const term=quick({...properName,components:breakdown});
 assert.equal(term.expression.ipaUK,'/ˈɡəʊldmən sæks ɡruːp/');assert.equal(term.expression.ipaUS,'/ˈɡoʊldmən sæks ɡruːp/');
 assert.deepEqual(term.expression.components.map(c=>[c.word,c.ipaUK,c.ipaUS]),[['Goldman','/ˈɡəʊldmən/','/ˈɡoʊldmən/'],['Sachs','/sæks/','/sæks/'],['Group','/ɡruːp/','/ɡruːp/']]);
 const passage=quick({canonical:'',surface:'',kind:'phrase',partOfSpeech:'',baseMeanings:[],meaning:'',note:''},{kind:'passage',candidates:[{...properName,components:breakdown}]});
 assert.deepEqual(passage.expression.components,[]);assert.equal(passage.uncertainty,'');assert.deepEqual(passage.candidates[0],term.expression);
});

test('quick results synthesize each accent only when complete and remove only obsolete IPA caveats',()=>{
 const both=quick({...properName,components:breakdown,ipaUK:'读音待确认',ipaUS:null},{uncertainty:'可能是作者自造词，含义仅为语境推测，未提供音标。'});
 assert.equal(both.expression.ipaUK,'/ˈɡəʊldmən sæks ɡruːp/');assert.equal(both.expression.ipaUS,'/ˈɡoʊldmən sæks ɡruːp/');
 assert.equal(both.uncertainty,'可能是作者自造词，含义仅为语境推测。');
 const ukOnly=quick({...properName,components:breakdown.map((c,i)=>i?c:{...c,ipaUS:'n/a'}),ipaUK:'',ipaUS:''});
 assert.equal(ukOnly.expression.ipaUK,both.expression.ipaUK);assert.equal(ukOnly.expression.ipaUS,'');assert.equal(ukOnly.uncertainty,'');
 const suppliedUs=quick({...properName,components:breakdown,ipaUK:'[ custom UK ]'});
 assert.equal(suppliedUs.expression.ipaUK,'/custom UK/');assert.equal(suppliedUs.expression.ipaUS,both.expression.ipaUS);
 const noIpa=quick({...properName,ipa:'[unknown]',ipaUK:'待确认',ipaUS:'—'},{uncertainty:'疑似公司名称。'});
 assert.deepEqual(noIpa.expression.components,[]);assert.match(noIpa.uncertainty,/疑似公司名称。.*未确认此表达的读音/u);
 const legacy=quick({...properName,ipa:'[ruːl]',ipaUK:'',ipaUS:''},{uncertainty:'未提供音标。含义需核对。'});
 assert.equal(legacy.expression.ipa,'/ruːl/');assert.equal(legacy.uncertainty,'含义需核对。');
 const bounded=quick({...properName,components:[null,{},...Array.from({length:12},()=>({...breakdown[0],ignored:true,meaning:'义'.repeat(500)}))]});
 assert.equal(bounded.expression.components.length,8);assert.equal(bounded.expression.components[0].meaning.length,400);assert.equal('ignored' in bounded.expression.components[0],false);
});

test('learning JSON stays backward-compatible and accepts independently normalized IPA backfill',()=>{
 const learning={usage:'用法',memory:'记忆',etymology:'',etymologySource:'',examples:[]};
 assert.deepEqual(parseResult(JSON.stringify(learning),'learn'),learning);
 assert.deepEqual(parseResult(JSON.stringify({...learning,ipaUK:' [ɡəʊ] ',ipaUS:' 未提供 '}),'learn'),{...learning,ipaUK:'/ɡəʊ/'});
 assert.match(LEARNING_SYSTEM,/missingPronunciation.*ipaUK.*ipaUS/);assert.match(LEARNING_SYSTEM,/components.*用法和记忆联想/);
});

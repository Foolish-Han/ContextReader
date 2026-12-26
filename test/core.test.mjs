import test from 'node:test';
import assert from 'node:assert/strict';
import { makeMatcher,contextKey,sanitizeRequest,providerIdentity,safeUrl,validateEndpoint,escapeHtml,emptyLibrary,surroundings,normalizeIpa,cleanPronunciationUncertainty,extractSentence,canonicalizeSourceUrl,equivalentOrigin,matchRetainedTokens,sourceLabel } from '../src/shared/core.mjs';
import { createRepository } from '../src/shared/store.mjs';
import { parseResult } from '../src/shared/model.mjs';
import {DEFAULTS,effectiveModel,isLoopbackEndpoint,errorText} from '../src/shared/core.mjs';

test('explanation-v3 cache identity separates credentials, language pair and per-task models, not UI preferences',()=>{
 const cfg={...DEFAULTS,mode:'api',baseUrl:'https://example.org/v1',protocol:'chat',model:'quick',learnModel:'slow',apiKeyId:'ref'};
 assert.deepEqual(JSON.parse(providerIdentity(cfg)),['api','quick',cfg.baseUrl,'chat','explanation-v3','zh-CN','en','ref']);
 for(const patch of [{uiLocale:'en'},{readingIntensity:'minimal'},{readingScaffold:'l2-first'},{learnModel:'next'}])assert.equal(providerIdentity({...cfg,...patch}),providerIdentity(cfg));
 for(const patch of [{apiKeyId:'other'},{baseUrl:'https://example.net'},{model:'other'},{protocol:'responses'},{targetLanguage:'de'},{nativeLanguage:'ja'}])assert.notEqual(providerIdentity({...cfg,...patch}),providerIdentity(cfg));
 assert.equal(effectiveModel(cfg,'learn'),'slow');assert.equal(effectiveModel({...cfg,learnModel:''},'learn'),'quick');
 const oauth={...cfg,mode:'oauth',oauthProfileId:'account',oauthLearnModel:'deep'};
 assert.deepEqual(JSON.parse(providerIdentity(oauth,'learn')),['oauth','deep','https://api.openai.com/v1','responses','explanation-v3','zh-CN','en','account']);
 assert.equal(effectiveModel(oauth),'gpt-6-luna');assert.equal(effectiveModel({...oauth,oauthModel:'',oauthLearnModel:''},'learn'),'quick');
 assert.equal(providerIdentity(oauth),providerIdentity({...oauth,oauthLearnModel:'another'}));
});
test('only exact loopback HTTP hosts qualify; userinfo, queries, fragments and non-loopback HTTP fail closed',()=>{
 for(const host of ['localhost','127.0.0.1','[::1]'])assert.equal(isLoopbackEndpoint(`http://${host}:11434/v1`),true);
 for(const host of ['192.168.0.10','10.1.0.1','0.0.0.0','169.254.169.254','127.0.0.1.evil.com','localhost.evil.org','[::]','name@localhost','localhost?key=x','localhost/#anchor']){
  const url=`http://${host}`;assert.equal(isLoopbackEndpoint(url),false);assert.throws(()=>validateEndpoint(url));
 }
 assert.equal(isLoopbackEndpoint('https://localhost'),false);
 assert.equal(validateEndpoint('http://127.0.0.1:1180/',{bridge:true}),'http://127.0.0.1:1180');
});
test('service errors hide credential families and URL secrets without swallowing surrounding Chinese',()=>{
 for(const prefix of ['sk-','AIza','gsk_','ghp_','gho_','ghu_','ghs_','ghr_','github_pat_','Bearer ']){
  assert.equal(errorText(new Error('凭据'+prefix+'x'.repeat(32)+'无效')),'凭据[已隐藏]无效');
 }
 for(const key of ['key','api_key','code','code_verifier','state','access_token','id_token','refresh_token']){
  assert.equal(errorText(`https://example.org/?${key}=discard&ok=1`),`https://example.org/?${key}=[已隐藏]&ok=1`);
 }
});
const request=sanitizeRequest({kind:'term',selected:'honed',sentence:'Her skills can be honed.',context:'Her skills can be honed.',source:{url:'https://example.com/post?utm_source=test',title:'Example'}});
const expression={canonical:'hone',surface:'honed',kind:'word',ipa:'/hoʊn/',partOfSpeech:'动词',baseMeanings:['磨利','磨练'],meaning:'磨练技能',note:'此处为技能被磨练。'};
function memoryAdapter(){let saved;return {read:async()=>structuredClone(saved),write:async value=>{saved=structuredClone(value);}};}
test('exact word boundaries exclude lookalikes inside a word and unknown inflections',()=>{const matcher=makeMatcher([{id:'art',canonical:'art',aliases:[]},{id:'agnostic',canonical:'agnostic',aliases:[]},{id:'boil',canonical:'boil',aliases:[]},{id:'phrase',canonical:'boil down to',aliases:['boils down to']}]);const text='partial art domain-agnostic agnostic boils down to';const found=matcher(text);assert.deepEqual(found.map(m=>m.entry.id),['art','agnostic','agnostic','phrase']);assert.deepEqual(found.map(m=>text.slice(m.start,m.end)),['art','agnostic','agnostic','boils down to']);});
test('confirmed aliases and whitespace work; unknown inflections do not get guessed',()=>{const matcher=makeMatcher([{id:'hone',canonical:'hone',aliases:['honed']},{id:'phrase',canonical:'boil down to',aliases:[]}]);const t='Honed honing boil\n down  to';assert.deepEqual(matcher(t).map(m=>[m.entry.id,t.slice(m.start,m.end)]),[['hone','Honed'],['phrase','boil\n down  to']]);});
test('paused entries are retained but excluded from page matches',()=>assert.equal(makeMatcher([{id:'1',canonical:'hone',aliases:['honed'],paused:true}])('honed').length,0));
test('context identity changes with meaning context, source or provider',async()=>{const a=await contextKey(request,'one');assert.equal(a,await contextKey({...request,context:'Her  skills can be honed.'},'one'));assert.notEqual(a,await contextKey({...request,context:'She honed the blade.'},'one'));assert.notEqual(a,await contextKey({...request,source:{...request.source,url:'https://example.com/other'}},'one'));assert.notEqual(a,await contextKey(request,'two'));});
test('two identical words in the same paragraph have separate occurrence identities',async()=>{const a={...request,selected:'bank',sentence:'The bank is near the river bank.',context:'The bank is near the river bank.',before:'The',after:'is near the river bank.'};const b={...a,before:'The bank is near the river',after:'.'};assert.notEqual(await contextKey(a),await contextKey(b));assert.equal(surroundings('boils down to a choice','boils down to').after,'a choice');assert.equal(surroundings('bank and bank','bank'),null);});
test('inputs are bounded and source URLs never keep credentials',()=>{assert.equal(safeUrl('https://user:pass@example.com/post?token=secret&utm_source=x&a=1#foo'),'https://example.com/post?a=1');assert.equal(safeUrl('javascript:alert(1)'), '');assert.throws(()=>sanitizeRequest({...request,selected:'x'.repeat(1601)}));assert.throws(()=>validateEndpoint('http://example.com/v1'));assert.throws(()=>validateEndpoint('http://localhost:1',{bridge:true}));assert.equal(escapeHtml('<img src=x onerror="alert(1)">'),'&lt;img src=x onerror=&quot;alert(1)&quot;&gt;');});
test('two contexts share one entry; repeat lookup does not create another record',async()=>{const repo=createRepository(memoryAdapter());const a=await repo.saveTerm(expression,request,'hash-a',{model:'one'});await repo.saveTerm(expression,request,'hash-a',{});await repo.saveTerm({...expression,meaning:'磨利刀刃'}, {...request,context:'She honed a blade.'},'hash-b',{},a.entry.id);const d=await repo.snapshot();assert.equal(d.entries.length,1);assert.equal(d.contexts.length,2);assert.equal(d.entries[0].contextCount,2);assert.equal((await repo.cached('hash-a')).current.meaning,'磨练技能');assert.equal((await repo.cached('different')),null);});
test('concurrent saves are serialized without losing history',async()=>{const repo=createRepository(memoryAdapter());await Promise.all(Array.from({length:12},(_,i)=>repo.saveTerm(expression,request,'h'+i,{})));const d=await repo.snapshot();assert.equal(d.entries.length,1);assert.equal(d.contexts.length,12);});
test('user correction survives later contextual explanations and exports contain no settings',async()=>{const repo=createRepository(memoryAdapter());const {entry}=await repo.saveTerm(expression,request,'a',{});await repo.edit(entry.id,{base:'人工释义',note:'人工备注'});await repo.saveTerm({...expression,baseMeanings:['替换尝试']},request,'b',{},entry.id);const snapshot=await repo.snapshot();assert.deepEqual(snapshot.entries[0].baseMeanings,['人工释义']);assert.equal(snapshot.entries[0].note,'人工备注');assert.equal('settings' in snapshot,false);assert.equal('apiKey' in snapshot,false);});
test('failed storage does not claim success or pollute the cached library',async()=>{const adapter=memoryAdapter();const repo=createRepository(adapter);await repo.snapshot();adapter.write=async()=>{throw new Error('quota');};await assert.rejects(repo.saveTerm(expression,request,'a',{}),/quota/);assert.equal((await repo.snapshot()).entries.length,0);});
test('backup merge is idempotent and rejects unsupported input without modifying data',async()=>{const original=createRepository(memoryAdapter());await original.saveTerm(expression,request,'one',{});const incoming=await original.snapshot();incoming.apiKey='DO-NOT-IMPORT';incoming.entries[0].apiKey='DO-NOT-IMPORT';const repo=createRepository(memoryAdapter());assert.equal((await repo.import(incoming)).added,1);assert.equal((await repo.import(incoming)).added,0);const d=await repo.snapshot();assert.equal(d.contexts.length,1);assert.equal(JSON.stringify(d).includes('DO-NOT-IMPORT'),false);await assert.rejects(repo.import({version:77}),/备份/);assert.equal((await repo.snapshot()).entries.length,1);});
test('deleting one occurrence keeps the other; deleting an entry removes its occurrences',async()=>{const repo=createRepository(memoryAdapter());const {entry}=await repo.saveTerm(expression,request,'one',{});await repo.saveTerm(expression,request,'two',{});const d=await repo.snapshot();await repo.deleteContext(d.contexts[0].id);assert.equal((await repo.get(entry.id)).contexts.length,1);await repo.deleteEntry(entry.id);assert.deepEqual(await repo.snapshot(),emptyLibrary());});
test('model validation refuses malformed results and unverified etymology',()=>{assert.throws(()=>parseResult('not JSON','quick'),/结构化/);assert.throws(()=>parseResult('{}','quick'),/类型/);const l=parseResult(JSON.stringify({usage:'用法',memory:'联想',etymology:'编造',etymologySource:'',examples:[]}),'learn');assert.equal(l.etymology,'');});

const lexicalMatches=(entries,text)=>makeMatcher(entries)(text).map(({entry,start,end})=>[entry.id,start,end,text.slice(start,end)]);
test('a saved compound and both saved components match across ASCII and typographic hyphens',()=>{
 const entries=[{id:'agnostic',canonical:'agnostic'},{id:'domain',canonical:'domain'},{id:'compound',canonical:'domain-agnostic'}];
 assert.deepEqual(lexicalMatches(entries,'domain-agnostic domain‑agnostic agnostically diagnostic'),[
  ['compound',0,15,'domain-agnostic'],['domain',0,6,'domain'],['agnostic',7,15,'agnostic'],
  ['compound',16,31,'domain‑agnostic'],['domain',16,22,'domain'],['agnostic',23,31,'agnostic'],
 ]);
});
test('a lexical phrase does not swallow a saved word nested inside it',()=>{
 const entries=[{id:'word',canonical:'out'},{id:'phrase',canonical:'rolling out'}];
 assert.deepEqual(lexicalMatches(entries,'Start rolling out tomorrow.'),[
  ['phrase',6,17,'rolling out'],['word',14,17,'out'],
 ]);
});
test('partially overlapping phrases both match',()=>{
 const entries=[{id:'inner',canonical:'out of'},{id:'outer',canonical:'rolling out'}];
 assert.deepEqual(lexicalMatches(entries,'rolling out of control'),[
  ['outer',0,11,'rolling out'],['inner',8,14,'out of'],
 ]);
});
test('same-start matches put the longer phrase first and preserve entry order for alias collisions',()=>{
 const entries=[
  {id:'word',canonical:'roll'},
  {id:'first',canonical:'start',aliases:['roll out','ROLL OUT','roll\u00ad out']},
  {id:'second',canonical:'roll out'},
  {id:'first',canonical:'roll out'},
  {id:'paused',canonical:'roll out',paused:true},
 ];
 assert.deepEqual(lexicalMatches(entries,'roll out'),[
  ['first',0,8,'roll out'],['second',0,8,'roll out'],['word',0,4,'roll'],
 ]);
});
test('invisible formatting inside a saved word preserves the original DOM offsets',()=>{
 const entries=[{id:'word',canonical:'agnostic'}],text='A domain-ag\u200bnostic and ag\u00adno\ufeffstic method.';
 assert.deepEqual(lexicalMatches(entries,text),[['word',9,18,'ag\u200bnostic'],['word',23,33,'ag\u00adno\ufeffstic']]);
 assert.deepEqual(lexicalMatches(entries,"diagnostic agnostically can't_agnostic"),[]);
});
test('case folding and Unicode letters before matches preserve UTF-16 boundaries and offsets',()=>{
 const entries=[{id:'out',canonical:'out'},{id:'letter',canonical:'\u{10400}'}];
 assert.deepEqual(lexicalMatches(entries,'İ \u{10400}out OUT \u{10428}'),[
  ['out',8,11,'OUT'],['letter',12,14,'\u{10428}'],
 ]);
});

test('IPA normalization preserves phones and spaces but rejects refusals and punctuation-only or oversized output',()=>{
 assert.equal(normalizeIpa(' [ ˈɡəʊld.mən\n  sæks ] '),'/ˈɡəʊld.mən sæks/');
 assert.equal(normalizeIpa('/ n̩  ˈɹuːl /'),'/n̩ ˈɹuːl/');
 assert.equal(normalizeIpa('a'.repeat(156)).length,158);
 for(const v of [null,5,{},'','   ','待确认','[读音待确认]','［暂无］','(未知)','无','略','不适用','无法确定','未提供','没有提供音标','n/a','N / A','na','None','null','Unknown','unavailable','Varies','TBD','not provided','-','—','?','/ /','[…]','/ˈ ˌ/','a'.repeat(157)])assert.equal(normalizeIpa(v),'',JSON.stringify(v));
});

test('removing IPA refusals preserves every independent spelling and semantic caveat',()=>{
 for(const clause of ['未提供音标','未确认此表达的读音','音标留空','公司名称的 IPA 未填写','读音可能因说话者习惯而异','No IPA provided','Pronunciation could not be verified'])assert.equal(cleanPronunciationUncertainty(clause,true),'',clause);
 const caveats=new Map([
  ['模型未确认此表达的读音；非常规拼写和含义需结合原文核对。','非常规拼写和含义需结合原文核对。'],
  ['可能是作者自造词，含义仅为语境推测，未提供音标。','可能是作者自造词，含义仅为语境推测。'],
  ['词形可能有误，音标留空；也可能是专名。','词形可能有误，也可能是专名。'],
  ['拼写少见（音标未标注），释义需核对，但是未提供音标。','拼写少见，释义需核对。'],
  ['IPA not provided. Meaning may be figurative.','Meaning may be figurative.'],
  ['Meaning is inferred from context and no IPA is available.','Meaning is inferred from context.'],
  ['可能是临时造词，并未提供英式和美式音标。','可能是临时造词。'],
  ['音标、拼写和含义都未确认。','音标、拼写和含义都未确认。'],
  ['Pronunciation could be verified.','Pronunciation could be verified.'],
  ['此处可能借用了品牌名的读音作双关。','此处可能借用了品牌名的读音作双关。']
 ]);
 for(const [original,expected] of caveats)assert.equal(cleanPronunciationUncertainty(original,true),expected,original);
 assert.equal(cleanPronunciationUncertainty('  未提供音标。\n  ',false),'未提供音标。');
});

test('sentence selection merges abbreviations, initials and numbers without swallowing adjacent sentences',()=>{
 const sentences=[
  'Dr. I. K. Miller met Prof. Smith and Mr. Jones in the U.S. Senate.',
  'Mrs. Chan and Ms. Lee met Bob Jr. Miller near St. John and the U.K. embassy.',
  'The staff of Acme Inc. Finance and Sales Co. Research, Ltd. Personnel, and H. Q. Corp. Media arrived.',
  'Compare results from No. 3 vs. No. 4, e.g. Fig. 2 and Fig. 3, etc.',
  'After that, use v0.8.2 and 3.14, i.e. the requested versions.'
 ];
 for(const sentence of sentences){
  const text=`Earlier sentence. ${sentence} Next comes a new point.`;
  for(const pick of ['Dr.','Miller','Smith','Senate','Chan','Lee','John','embassy','Finance','Research','Personnel','Media','No.','Fig.','v0.8.2','3.14'].filter(word=>sentence.includes(word))){
   const start=text.indexOf(pick);assert.equal(extractSentence(text,start,start+pick.length),sentence,pick);
  }
  const next=text.indexOf('Next');assert.equal(extractSentence(text,next,next+4),'Next comes a new point.');
 }
 const text='They signed with Acme Inc. Its team responded. Next.';
 assert.equal(extractSentence(text,text.indexOf('team'),text.indexOf('team')+4),'Its team responded.');
 const paragraph='Earlier. Dr.\n\nNext paragraph.';
 assert.equal(extractSentence(paragraph,paragraph.indexOf('Next'),paragraph.length),'Next paragraph.');
});

test('tight book punctuation respects titles and sentence boundaries without changing offsets',()=>{
 const text='Mr.Bennet told his wife.However,Mrs.Long disagreed!Then they left.';
 const sentence=pick=>extractSentence(text,text.indexOf(pick),text.indexOf(pick)+pick.length);
 assert.equal(sentence('Bennet'),'Mr.Bennet told his wife.');
 assert.equal(sentence('Long'),'However,Mrs.Long disagreed!');
 assert.equal(sentence('wife.However'),'Mr.Bennet told his wife.However,Mrs.Long disagreed!');
 assert.equal(sentence('Then'),'Then they left.');
 const technical='See e.g.Example 3.14 in the U.S.Senate at https://www.Example.org.';
 assert.equal(extractSentence(technical,technical.indexOf('Senate'),technical.indexOf('Senate')+6),technical);
});

test('sentence selection spans exactly the touched sentences and bounds long text around the actual selection',()=>{
 const block='First sentence. A second claim is here. Now the third! The fourth ends.';
 const start=block.indexOf('claim'),end=block.indexOf('third')+5;
 assert.equal(extractSentence(block,start,end),'A second claim is here. Now the third!');
 assert.equal(extractSentence(block,-50,6),'First sentence.');
 assert.equal(extractSentence(block,block.length+3,Infinity),'The fourth ends.');
 assert.equal(extractSentence(block,2,3,0),'');
 const long=`Earlier sentence. ${'x'.repeat(2000)}TARGET${'y'.repeat(2000)}. Next sentence.`;
 const at=long.indexOf('TARGET');
 assert.equal(extractSentence(long,at,at+6,30),'x'.repeat(12)+'TARGET'+'y'.repeat(12));
 assert.equal(extractSentence(long,at,at+6,3),'TAR');
});

test('source URLs canonicalize X post identity without changing existing cache or origin rules',()=>{
 for(const host of ['x.com','www.x.com','mobile.x.com','twitter.com','www.twitter.com','mobile.twitter.com'])for(const suffix of ['','/','/photo/1','/video/2/','/analytics','/quotes','/likes','/retweets']){
  assert.equal(sourceLabel({url:`https://${host}/home`}), 'x.com');
  assert.equal(canonicalizeSourceUrl(`https://${host}/Alice/status/123${suffix}?s=20&t=share#media`),'https://x.com/alice/status/123');
  assert.ok(equivalentOrigin(`https://${host}/home`,'https://x.com/alice/status/123'));
 }
 assert.equal(canonicalizeSourceUrl('https://mobile.twitter.com/MixedCase?utm_campaign=demo'),'https://x.com/MixedCase');
 assert.equal(safeUrl('https://twitter.com/Alice/status/123/photo/1?s=20'),'https://twitter.com/Alice/status/123/photo/1?s=20');
 assert.equal(canonicalizeSourceUrl('https://example.com/Alice/status/123?s=20'),'https://example.com/Alice/status/123?s=20');
 assert.ok(equivalentOrigin('http://example.com/a','http://example.com/b'));
 assert.ok(!equivalentOrigin('http://x.com/home','http://twitter.com/post'));
 assert.ok(!equivalentOrigin('http://x.com/home','https://x.com/home'));
 assert.ok(!equivalentOrigin('https://x.com.evil.invalid/home','https://x.com/home'));
 assert.ok(!equivalentOrigin('file:///one','file:///two'));
 assert.equal(canonicalizeSourceUrl('javascript:void 0'),'');
});

test('retained token matching requires contiguous lexical boundaries, exact order and unique simple inflections',()=>{
 const components=(...words)=>words.map(word=>({word})),matched=(selected,words)=>matchRetainedTokens(selected,components(...words)).map(c=>c.word);
 assert.deepEqual(matched('“Great Deal,”',['a','great','deal']),['great','deal']);
 assert.deepEqual(matched('domain‑agnostic rules',['a','domain','agnostic','rules']),['domain','agnostic','rules']);
 assert.deepEqual(matched('DOMAIN-AGNOSTIC',[ 'domain-agnostic','domain','agnostic']),['domain-agnostic']);
 assert.deepEqual(matched('“don’t”',['do','don\'t']),["don't"]);
 assert.deepEqual(matched('boils',['boil','down','to']),['boil']);
 assert.deepEqual(matched('boils',['boil','boils','down','to']),['boils']);
 assert.deepEqual(matched('studies',['study','later']),['study']);
 assert.deepEqual(matched('great deal',['great','big','deal']),[]);
 assert.deepEqual(matched('great',['a']),[]);
 assert.deepEqual(matched('can',["can't"]),[]);
 assert.deepEqual(matched('boils',['boil','down','boil']),[]);
 assert.deepEqual(matched('agnostic',['domain-agnostic']),[]);
});
test('exact retained token matching skips inflections but keeps exact and hyphen-split spans',()=>{
 const exact=(selected,words)=>matchRetainedTokens(selected,words.map(word=>({word})),{allowInflection:false}).map(c=>c.word);
 assert.deepEqual(exact('boils',['boil','down','to']),[]);
 assert.deepEqual(exact('boils',['boil','boils','down','to']),['boils']);
 assert.deepEqual(exact('boil',['boil','down','to']),['boil']);
 assert.deepEqual(exact('“Great Deal,”',['a','great','deal']),['great','deal']);
 assert.deepEqual(exact('domain‑agnostic',['domain','agnostic','rules']),['domain','agnostic']);
});

function bankRequest(context,url,{sentence=context,last=false,...overrides}={}){
 const selected='bank',at=last?context.lastIndexOf(selected):context.indexOf(selected);
 return sanitizeRequest({kind:'term',selected,sentence,context,before:context.slice(0,at),after:context.slice(at+selected.length),source:{url},...overrides});
}
const bank={...expression,canonical:'bank',surface:'bank'};
const feed='https://x.com/home',tweet='https://x.com/alice/status/123';
test('context lookup prefers a hash or alias, then canonical URL, then exact same-site occurrence',async()=>{
 const repo=createRepository(memoryAdapter()),context='Investors watch the bank when the market falls.';
 const onFeed=bankRequest(context,feed),onTweet=bankRequest(context,'https://www.twitter.com/Alice/status/123/photo/1?s=20');
 const {entry}=await repo.saveTerm(bank,onFeed,'feed',{model:'one'});
 await repo.saveTerm(bank,onTweet,'tweet',{model:'two'});
 await repo.transaction(d=>{d.contexts.find(c=>c.hash==='feed').hashAliases=['older-feed'];});
 const canonical=bankRequest(context,tweet,{selected:'BANK'});
 assert.equal((await repo.get(entry.id,'older-feed',canonical)).current.hash,'feed');
 assert.equal((await repo.get(entry.id,'',canonical)).current.hash,'tweet');
 assert.equal((await repo.get(entry.id,'',bankRequest(context,'https://mobile.twitter.com/home'))).current.hash,'feed');
 assert.ok((await repo.get(entry.id,'',bankRequest(context,'https://x.com/notifications'))).current);
 assert.equal((await repo.get(entry.id,'',bankRequest(context,'https://example.com/home'))).current,null);
});

test('resilient same-site matching recognizes trimmed previews in both directions and verified sentence anchors',async()=>{
 const truncated='Investors watch the bank carefully before adjusting their plans',full=`Market desk: ${truncated} if rates change.`,preview=truncated+'… Show more';
 const a=createRepository(memoryAdapter()),{entry}=await a.saveTerm(bank,bankRequest(preview,feed),'preview',{});
 assert.equal((await a.get(entry.id,'',bankRequest(full,tweet))).current.hash,'preview');
 const b=createRepository(memoryAdapter()),saved=await b.saveTerm(bank,bankRequest(full,tweet),'detail',{});
 assert.equal((await b.get(saved.entry.id,'',bankRequest(truncated+'... show more',feed))).current.hash,'detail');
 const sentence='A careful investor tracks the bank for credible signs.';
 const other=createRepository(memoryAdapter()),onArticle=await other.saveTerm(bank,bankRequest(`Long intro. ${sentence}`,feed,{sentence}),'article',{});
 assert.equal((await other.get(onArticle.entry.id,'',bankRequest(`${sentence} A footnote follows.`,tweet,{sentence}))).current.hash,'article');
 const bounded='The bank remained open to visitors.';
 const first=await other.saveTerm(bank,bankRequest(`A different wrapper. ${bounded}`,feed,{before:'',after:'',sentence:bounded}),'no-anchors',{});
 const detail=bankRequest(`${bounded} A closing footnote.`,tweet,{before:'',after:'',sentence:bounded});
 assert.equal((await other.get(first.entry.id,'',detail)).current.hash,'no-anchors');
 const ambiguous=bankRequest(`Two notices. ${bounded} ${bounded}`,tweet,{before:'',after:'',sentence:bounded});
 assert.equal((await other.get(first.entry.id,'',ambiguous)).current,null);
});

test('repeated text and distinct known post identities never inherit a different occurrence',async()=>{
 const repo=createRepository(memoryAdapter()),context='The bank is near the river bank.';
 const {entry}=await repo.saveTerm(bank,bankRequest(context,feed),'first',{});
 assert.equal((await repo.get(entry.id,'',bankRequest(context,tweet,{last:true}))).current,null);
 const preview='Readers talk about the bank near the bridge',full=`${preview} and ${preview} each morning.`;
 const repeat=createRepository(memoryAdapter()),saved=await repeat.saveTerm(bank,bankRequest(preview+'…',feed),'preview',{});
 assert.equal((await repeat.get(saved.entry.id,'',bankRequest(full,tweet,{last:true}))).current,null);
 const postRepo=createRepository(memoryAdapter()),line='Investors compared what the bank reported.',otherTweet='https://x.com/bob/status/456';
 const first=await postRepo.saveTerm(bank,bankRequest(line,tweet),'one',{model:'one'});
 await postRepo.saveTerm(bank,bankRequest(line,otherTweet),'other',{model:'one'});
 assert.equal((await postRepo.get(first.entry.id,'',bankRequest(line,feed))).current,null);
 assert.equal((await postRepo.get(first.entry.id,'',bankRequest(line,tweet+'/video/1'))).current.hash,'one');
});

test('equivalent cross-page histories choose the newest context only for the same occurrence',async()=>{
 const repo=createRepository(memoryAdapter()),context='The main bank raised its lending rates again.';
 const {entry}=await repo.saveTerm(bank,bankRequest(context,tweet),'early',{model:'one'});
 await repo.saveTerm(bank,bankRequest(context,tweet),'later',{model:'two'});
 await repo.transaction(d=>{d.contexts[0].createdAt='2025-01-01';d.contexts[1].createdAt='2025-01-02';});
 const match=await repo.get(entry.id,'',bankRequest(context,feed));
 assert.deepEqual(match.contexts.map(c=>c.hash),['later','early']);assert.equal(match.current.hash,'later');
});

test('read indexes clone only returned data, then reflect edits, aliases and deletions',async t=>{
 const repo=createRepository(memoryAdapter()),{entry}=await repo.saveTerm({...expression,components:[{word:'hone'}]},request,'hash',{});
 const snippet=await repo.saveSnippet({meaning:'句意',candidates:[]},request,'snippet',{});
 await repo.transaction(d=>{d.contexts[0].hashAliases=['alias'];d.snippets[0].hashAliases=['snippet-alias'];});
 const internal=await repo.internalPeek(),clone=structuredClone,inputs=[];
 assert.equal(await repo.internalPeek(),internal);
 t.mock.method(globalThis,'structuredClone',value=>{inputs.push(value);return clone(value);});
 const index=await repo.index(),term=await repo.get(entry.id,'alias'),cached=await repo.cached('alias');
 const passage=await repo.getSnippet(snippet.id),passageCache=await repo.cached('snippet-alias'),passages=await repo.passageIndex(request.source.url);
 await repo.cloudStatus();
 assert.equal(inputs.some(value=>value===internal||value?.entries&&value?.contexts&&value?.snippets),false);
 assert.equal(term.current.hash,'hash');assert.equal(cached.current.hash,'hash');assert.equal(passageCache.snippet.id,snippet.id);
 index[0].components[0].word='changed';term.entry.aliases.push('changed');cached.current.source.title='changed';passage.snippet.meaning='changed';passages[0].request.source.title='changed';
 assert.equal((await repo.index())[0].components[0].word,'hone');assert.equal((await repo.cached('alias')).current.source.title,'Example');assert.equal((await repo.getSnippet(snippet.id)).snippet.meaning,'句意');
 const snapshot=await repo.snapshot(),copy=await repo.internal();snapshot.entries.length=0;copy.contexts.length=0;
 await repo.edit(entry.id,{ipaUK:' [həʊn] '});assert.notEqual(await repo.internalPeek(),internal);assert.equal((await repo.get(entry.id)).entry.ipaUK,'/həʊn/');
 await repo.deleteContext(term.current.id);await repo.deleteSnippet(snippet.id);
 assert.equal(await repo.cached('alias'),null);assert.equal(await repo.cached('snippet-alias'),null);assert.deepEqual(await repo.passageIndex(request.source.url),[]);
});

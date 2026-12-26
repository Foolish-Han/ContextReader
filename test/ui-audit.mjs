import {chromium} from 'playwright';
import {inspectOAuthVault} from './oauth-fixture.mjs';
import {generateKeyPair,exportJWK,SignJWT} from 'jose';
import {readFile,writeFile,mkdir,cp,truncate} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import {extensionId} from '../src/shared/extension-id.mjs';
const root=resolve('.'),out=join(root,'test-results','ui-audit-'+Date.now()),extension=join(out,'extension');await mkdir(out,{recursive:true});await cp('dist',extension,{recursive:true});
const manifest=JSON.parse(await readFile(join(extension,'manifest.json'),'utf8')),origin='chrome-extension://'+extensionId(manifest.key);
const report={version:manifest.version,realBrowser:true,realGoogle:false,realLlm:false,checks:[],screenshots:[],errors:[],metrics:[]};
const sleep=ms=>new Promise(r=>setTimeout(r,ms)),until=async(fn,label='condition')=>{for(let i=0;i<350;i++){const result=await fn();if(result)return result;await sleep(35);}throw new Error('Timed out: '+label);};
const pass=name=>{report.checks.push(name);console.log('PASS '+name);};
let mode='success',modelCalls=0,domainEnriched=false;const quickInputs=[];
const partial='The narrow footpath stays above the water',wholeSentence=partial+' even at high tide.';
const {privateKey,publicKey}=await generateKeyPair('RS256'),jwk=await exportJWK(publicKey);jwk.kid='ui-fixture';const refreshIdentity=await new SignJWT({email:'reader@example.com'}).setProtectedHeader({alg:'RS256',kid:jwk.kid}).setIssuer('https://auth.openai.com').setAudience('oaiapp_ui_fixture').setSubject('ui-reader').setIssuedAt().setExpirationTime('30m').sign(privateKey);
const expression=word=>{
 const phrase=word==='boils',compound=word==='domain-agnostic';
 const ipa={tacitly:['/ˈtæs.ɪt.li/','/ˈtæs.ɪt.li/'],honed:['/həʊn/','/hoʊn/'],unto:['/ˈʌn.tuː/','/ˈʌn.tuː/'],recoverable:['/rɪˈkʌv.ər.ə.bəl/','/rɪˈkʌv.ɚ.ə.bəl/'],
  boils:['/bɔɪl daʊn tuː/','/bɔɪl daʊn tuː/'],decided:['/dɪˈsaɪd/','/dɪˈsaɪd/'],footpath:['/ˈfʊt.pɑːθ/','/ˈfʊt.pæθ/'],
  'domain-agnostic':domainEnriched?['/dəˈmeɪn æɡˈnɒs.tɪk/','/doʊˈmeɪn æɡˈnɑː.stɪk/']:['','']}[word]||['',''];
 const components=phrase?[
  {word:'boil',partOfSpeech:'动词',ipaUK:'/bɔɪl/',ipaUS:'/bɔɪl/',meaning:'沸腾；在这里指提炼要点'},
  {word:'down',partOfSpeech:'副词',ipaUK:'/daʊn/',ipaUS:'/daʊn/',meaning:'缩减到核心'},
  {word:'to',partOfSpeech:'介词',ipaUK:'/tuː/',ipaUS:'/tuː/',meaning:'引出归结后的结果'},
 ]:compound&&domainEnriched?[
  {word:'domain',partOfSpeech:'名词',ipaUK:'/dəˈmeɪn/',ipaUS:'/doʊˈmeɪn/',meaning:'专业领域'},
  {word:'agnostic',partOfSpeech:'形容词',ipaUK:'/æɡˈnɒs.tɪk/',ipaUS:'/æɡˈnɑː.stɪk/',meaning:'不依赖特定条件'},
 ]:[];
 const meanings={tacitly:['默示地','心照不宣地','隐性地'],'domain-agnostic':['不依赖特定领域的'],honed:['磨炼','精进'],unto:['向','到'],recoverable:['可恢复的','可挽回的'],boils:['归结为'],decided:['决定'],footpath:['步道','小径']};
 return {canonical:word==='honed'?'hone':word==='decided'?'decide':phrase?'boil down to':word,surface:phrase?'boils down to':word,kind:phrase?'phrase':compound?'compound':'word',
  ipaUK:ipa[0],ipaUS:ipa[1],components,partOfSpeech:phrase?'动词短语':{tacitly:'副词',honed:'动词',decided:'动词',unto:'介词',footpath:'名词'}[word]||'形容词',
  baseMeanings:meanings[word]||['本处含义'],meaning:{tacitly:'隐性地习得',honed:'通过练习磨炼排查问题的能力',decided:'作者决定改进自己的方法',footpath:'沿水而建的小径'}[word]||'在本处语境中的意思',note:'结合上下文理解这个表达。'};
};
const learning={usage:'tacitly 强调没有明确说出口，却在行为或过程中体现。常见搭配有 tacitly agree（默许）、tacitly accept（默认接受）。在这里，它修饰 learned，与 explicitly 形成对照：你有意识地学习某项技能，同时也在不知不觉中学会排查问题。',memory:'把 tacitly 理解为“没有明说，但已经发生”。排查问题的能力往往伴随着另一项技能的练习自然形成。',etymology:'',etymologySource:'',examples:[{english:'She tacitly accepted the change.',chinese:'她默许了这项改变。'},{english:'Many practical skills are learned tacitly.',chinese:'许多实践技能是在潜移默化中习得的。'}]};
const phraseLearning={...learning,usage:'boil down to 用来指出复杂情况的核心。to 后接名词或动名词；说「计划归根结底取决于时间」，可以用 boils down to timing。',memory:'像把汤熬到最后，只留下浓缩的味道。boil down to 指浓缩后的要点。',examples:[{english:'It all boils down to timing.',chinese:'说到底，还是时机问题。'},{english:'The decision boils down to two trade-offs.',chinese:'这个决定归根结底就是两项取舍。'}]};
const article=`<!doctype html><html lang="en"><meta charset="utf-8"><title>Troubleshooting — reading audit</title><style>body{background:#f7f8fa;color:#293039;margin:0}article{max-width:760px;margin:60px auto;padding:24px;font:23px/1.9 Georgia}h1{font:600 44px/1.2 Georgia}p{margin:30px 0}header{font:14px Arial;color:#747980;margin-bottom:36px}</style><article><header>Autodidacts / Notes on learning</header><h1>Troubleshooting</h1><p id="a">Troubleshooting is often learned tacitly, in the process of explicitly learning the skill.</p><p id="b">But many features of an effective approach to troubleshooting are domain-agnostic.</p><p id="c">The skill of troubleshooting can be honed separately from the domain it is applied to.</p><p id="d">The way I do it, troubleshooting mostly boils down to scratching my head, Googling the error message, and thinking up and testing hypotheses to narrow the search space.</p><p id="failure">These mistakes are recoverable.</p><p id="long">Realizing that I spend more time troubleshooting than I do building or doing, and that the skill of troubleshooting can be honed separately from the domain it is applied to, I decided to try to figure out how to improve my troubleshooting skills.</p><p id="out-first">She spoke out yesterday.</p><p id="out-next">My heart goes out to them.</p><p id="scope">A first sentence ends here. ${wholeSentence} A third sentence follows.</p></article></html>`;
const server=http.createServer(async(req,res)=>{try{
 if(req.method==='GET'){res.writeHead(200,{'Content-Type':req.url==='/v1/models'?'application/json':'text/html;charset=utf-8'});res.end(req.url==='/v1/models'?JSON.stringify({object:'list',data:[{id:'audit-fast'}]}):article);return;}
 let body='';for await(const part of req)body+=part;const input=JSON.parse(body),payload=JSON.parse(input.input.slice(input.input.indexOf('{'))),learn=input.text?.format?.type==='json_object';modelCalls++;if(!learn)quickInputs.push(payload);
 if(mode==='fail'&&payload.selected==='recoverable'){res.writeHead(503,{'Content-Type':'application/json'});res.end(JSON.stringify({error:{message:'测试服务暂不可用，请重试。'}}));return;}
 const tide=payload.selected?.includes('footpath');
 let data;if(learn)data=payload.canonical==='boil down to'?phraseLearning:learning;else if(payload.kind==='passage')data={kind:'passage',expression:{...expression('boils'),canonical:'',surface:'',components:[]},
  meaning:tide?'这条狭窄的步道在水面之上。':'作者把排查问题视为一项可以单独练习的技能。他希望改进自己的方法，从而在不同领域中更有效地解决问题。',
  explanation:tide?'stays above 表示位置持续高于水面。':'Realizing 引导原因，主句是 I decided；that 引导两个并列的认识。',uncertainty:'',
  candidates:tide?[expression('footpath')]:[expression('honed'),expression('decided')]};
 else data={kind:'term',expression:payload.selected==='out'&&payload.context.includes('heart goes')?{...expression('out'),canonical:'go out',surface:'goes out'}:expression(payload.selected),
  meaning:payload.selected==='tacitly'?'排查问题的能力，往往是在明确学习某项技能的过程中附带学会的。':'这种排查方法的有效性不依赖特定的专业领域。',explanation:'理解作者在本处的表达，而不是机械套用字面含义。',uncertainty:'',candidates:[]};
 res.writeHead(200,{'Content-Type':'text/event-stream'});res.write(': accepted\n\n');setTimeout(()=>{if(res.destroyed)return;res.write('data: '+JSON.stringify({type:'response.output_text.delta',delta:JSON.stringify(data)})+'\n\n');res.write('data: '+JSON.stringify({type:'response.completed',response:{usage:{input_tokens:1,output_tokens:1}}})+'\n\n');res.end('data: [DONE]\n\n');},learn?200:850);
 }catch(error){report.errors.push('server: '+error.message);res.writeHead(500);res.end('{}');}});await new Promise(r=>server.listen(0,'127.0.0.1',r));const site='http://127.0.0.1:'+server.address().port;
const context=await chromium.launchPersistentContext(join(out,'profile'),{channel:'chromium',ignoreDefaultArgs:['--disable-extensions'],headless:true,viewport:{width:1440,height:1000},acceptDownloads:true,args:['--accept-lang=zh-CN',`--load-extension=${extension}`,`--disable-extensions-except=${extension}`]});
context.on('weberror',event=>report.errors.push(event.error().message));
context.on('console',message=>{if(message.type()==='error')report.errors.push(message.text());});
await context.addInitScript(extensionOrigin=>{
 if(location.origin!==extensionOrigin)return;
 const played=[],cancels=[];
 const localVoices=[{lang:'en-GB',name:'Fixture UK',localService:true},{lang:'en-US',name:'Fixture US',localService:true}];
 let utterance,voices=localVoices;
 window.__auditSpeech={played,cancels,finish:()=>utterance?.onend?.(),fail:()=>utterance?.onerror?.({error:'network'}),setVoices:value=>{voices=value||localVoices;}};
 Object.defineProperty(window,'SpeechSynthesisUtterance',{value:class {constructor(text){this.text=text;}}});
 Object.defineProperty(window,'speechSynthesis',{value:{
  getVoices:()=>voices,
  speak(next){utterance=next;played.push([next.text,next.lang,next.voice?.name]);},
  cancel(){cancels.push(true);utterance?.onerror?.({error:'canceled'});utterance=null;},
 }});
 window.__auditCopies=[];
 if(location.pathname==='/card.html'){
  Object.defineProperty(navigator,'clipboard',{value:undefined});
  document.addEventListener('copy',event=>{
   const field=document.querySelector('.clipboard-field');
   if(field){__auditCopies.push(field.value.slice(field.selectionStart,field.selectionEnd));event.preventDefault();}
  });
 }else Object.defineProperty(navigator,'clipboard',{value:{async writeText(text){__auditCopies.push(text);}}});
},origin);
const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');
await worker.evaluate(({jwk,refreshIdentity})=>{globalThis.__auditUnexpected=0;const original=fetch;globalThis.fetch=(url,options)=>{const u=String(url?.url||url),issuer='https://auth.openai.com';if(u===issuer+'/.well-known/openid-configuration')return Promise.resolve(Response.json({issuer,authorization_endpoint:issuer+'/authorize',token_endpoint:issuer+'/token',jwks_uri:issuer+'/jwks'}));if(u===issuer+'/jwks')return Promise.resolve(Response.json({keys:[jwk]}));if(u===issuer+'/token')return Promise.resolve(Response.json({access_token:'AUDIT_ONLY',refresh_token:'AUDIT_REFRESH',id_token:refreshIdentity,token_type:'Bearer',expires_in:3600,scope:'openid offline_access chatgpt.tokens.use.direct'}));if(u==='https://api.openai.com/v1/models')return Promise.resolve(Response.json({models:[{slug:'gpt-6-luna',display_name:'GPT-6 Luna',visibility:'list'},{slug:'hidden',display_name:'Hidden',visibility:'hidden'}]}));if(u.startsWith('https://api.openai.com/')||u.startsWith(issuer)||u.startsWith('https://www.googleapis.com/')){globalThis.__auditUnexpected++;throw new Error('Real services are forbidden in UI audit');}return original.call(globalThis,url,options);};},{jwk,refreshIdentity});
const rpc=(page,type,payload={})=>page.evaluate(async({type,payload})=>{const r=await chrome.runtime.sendMessage({type,payload});if(!r?.ok)throw new Error(r?.error||'No RPC response');return r.data;},{type,payload});
const options=await context.newPage();let page,library,popup;
async function screen(target,name,{card=false,fullPage=false}={}){await target.evaluate(()=>document.fonts.ready);const path=join(out,name);if(card)await target.locator('#context-reader-host').screenshot({path});else if(name.startsWith('toolbar-'))await target.locator('body').screenshot({path});else await target.screenshot({path,fullPage});report.screenshots.push(name);}
async function cardFrame(){return until(async()=>{const f=page.frames().filter(f=>f.url().startsWith(origin+'/card.html')&&!f.isDetached()).at(-1);return f&&await f.locator('.selection-preview,.term-heading,.task-receipt,.passage-meaning').count()?f:null;},'card frame');}
async function settleCard(frame){await frame.locator('.loading-text').waitFor({state:'detached'});await frame.evaluate(async()=>{await document.fonts.ready;await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));});await page.locator('#context-reader-host').evaluate(async host=>{let last='',stable=0;for(let i=0;i<120;i++){await new Promise(requestAnimationFrame);const r=host.getBoundingClientRect(),next=[r.x,r.y,r.width,r.height].join(',');stable=next===last?stable+1:0;last=next;if(stable>=6)return;}throw new Error('Parent card geometry did not settle');});}
async function select(id,text){await page.bringToFront();await page.evaluate(({id,text})=>{const node=document.getElementById(id).firstChild,at=node.textContent.indexOf(text),r=document.createRange();r.setStart(node,at);r.setEnd(node,at+text.length);node.parentElement.scrollIntoView({block:'center',behavior:'instant'});getSelection().removeAllRanges();getSelection().addRange(r);node.parentElement.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));},{id,text});const frame=await cardFrame();await settleCard(frame);return frame;}
async function closeCard(){const f=page.frames().find(f=>f.url().startsWith(origin+'/card.html'));if(f){await settleCard(f);await f.locator('#close').click();await page.mouse.move(2,2);await page.waitForSelector('#context-reader-host',{state:'detached'});}await page.evaluate(()=>getSelection().removeAllRanges());}
async function hover(word){await page.bringToFront();await closeCard();const pt=await page.evaluate(word=>{const r=[...CSS.highlights.get('context-reader-known')].find(r=>r.toString()===word);if(!r)throw new Error('No highlight for '+word);let b=r.getClientRects()[0];scrollBy(0,b.y-innerHeight*.4);b=r.getClientRects()[0];return {x:b.x+b.width/2,y:b.y+b.height/2};},word);await page.mouse.move(2,2);await page.mouse.move(pt.x,pt.y);const f=await cardFrame();await f.locator('.term-title').waitFor();return f;}
const widths=[320,390,768,1024,1440],typeScale=['14px','16px','20px','44px'];
async function assertFit(target,label){
 const metrics=await target.evaluate(()=>{
  const visible=element=>element.getClientRects().length&&getComputedStyle(element).visibility==='visible'&&!element.closest('.sr-only');
  return {width:innerWidth,scroll:document.documentElement.scrollWidth,sizes:[...new Set([document.body,...document.querySelectorAll('body *')].filter(visible).map(e=>getComputedStyle(e).fontSize))],
   paneOverflow:[...document.querySelectorAll('.card-content,.layer-switcher,.boundary-status,.library-main,#list,.library-detail,.settings-main,.popup-content,dialog[open]')].filter(e=>visible(e)&&e.scrollWidth>e.clientWidth+1).map(e=>e.className||e.id)};
 });
 assert.ok(metrics.scroll<=metrics.width+1,label+' overflows '+JSON.stringify(metrics));
 assert.deepEqual(metrics.paneOverflow,[],label+' has horizontal overflow in a pane');
 assert.ok(metrics.sizes.every(size=>typeScale.includes(size)),label+' has text outside the four-size scale: '+JSON.stringify(metrics.sizes));
 report.metrics.push({surface:label,...metrics});
}
try{
 await options.goto(origin+'/options.html');await options.getByRole('button',{name:'Continue with ChatGPT'}).waitFor();await screen(options,'settings-oauth-light.png',{fullPage:true});
 await options.locator('.oauth-guide summary').click();await options.locator('.oauth-guide[open]').waitFor();await options.locator('.oauth-guide summary').click();
 await options.locator('.oauth-guide').evaluate(el=>Promise.allSettled(el.getAnimations({subtree:true}).map(animation=>animation.finished)));
 const settingsNav=options.getByRole('navigation',{name:'设置分节',exact:true}),currentSection=settingsNav.locator('[aria-current="location"]');
 await settingsNav.getByRole('link',{name:'外观',exact:true}).click();
 await options.waitForFunction(()=>{const {top,bottom}=document.querySelector('#appearance h2').getBoundingClientRect();return location.hash==='#appearance'&&top>=0&&bottom<=innerHeight;});
 // Let the scroll observer run before checking the settled link, not its transient click state.
 await options.evaluate(()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve))));
 assert.equal(await currentSection.getAttribute('href'),'#appearance');
 await settingsNav.getByRole('link',{name:'数据',exact:true}).press('Enter');
 await options.waitForFunction(()=>location.hash==='#data');
 assert.equal(await currentSection.getAttribute('href'),'#data');
 await options.goBack();
 await settingsNav.locator('[href="#appearance"][aria-current="location"]').waitFor();
 pass('settings section highlights stay on visible fragment targets at the page bottom, including keyboard activation and history');
 await options.getByRole('button',{name:'深色',exact:true}).click();await options.locator('html.dark').waitFor();await screen(options,'settings-oauth-dark.png',{fullPage:true});
 await options.getByRole('button',{name:'跟随系统',exact:true}).click();await options.emulateMedia({colorScheme:'dark'});await options.locator('html.dark').waitFor();await options.emulateMedia({colorScheme:'light'});await options.locator('html.light').waitFor();await options.getByRole('button',{name:'浅色',exact:true}).click();pass('settings appearance choices and system color-scheme changes apply immediately');
 await options.locator('[href="#settings-form"]').click();await options.getByRole('radio',{name:'API Key',exact:true}).check();await options.locator('[name=baseUrl]').fill(site+'/v1');await options.locator('[name=apiKey]').fill('AUDIT_ONLY_KEY');await options.locator('[name=model]').fill('audit-fast');await options.locator('[name=protocol]').selectOption('chat');await options.getByRole('button',{name:'保存连接',exact:true}).click();await options.locator('#status').filter({hasText:'连接已保存'}).waitFor();assert.equal((await rpc(options,'CR_GET_SETTINGS')).protocol,'chat');await options.locator('[name=protocol]').selectOption('responses');await options.getByRole('button',{name:'保存并检查连接',exact:true}).click();await options.locator('#status').filter({hasText:'API 服务可连接'}).waitFor();await screen(options,'settings-api-light.png',{fullPage:true});pass('API settings, protocol changes, saved key and model-list connection check operate through actual controls');
 page=await context.newPage();await page.goto(site+'/article');let card=await select('a','tacitly');
 await card.getByRole('button',{name:'查词并收录',exact:true}).waitFor();await card.getByRole('button',{name:'解析所在整句',exact:true}).waitFor();
 assert.equal(await card.locator('.selection-preview').textContent(),'tacitly');assert.equal(await card.locator('.card-label').textContent(),'词条选区');
 await screen(page,'reading-selection.png',{card:true});await settleCard(card);await card.locator('#run').click();await card.locator('.task-receipt').waitFor();await screen(page,'reading-running.png',{card:true});await closeCard();card=await select('b','domain-agnostic');await card.locator('#run').click();await until(async()=>(await rpc(options,'CR_SNAPSHOT')).entries.length===2,'two saved expressions');await until(async()=>(await rpc(options,'CR_SNAPSHOT')).entries.every(e=>e.learning.status==='ready'),'learning data');pass('two explanations submit asynchronously through separate selection cards while reading continues');
 card=await hover('tacitly');await card.locator('.current-context .context-meaning').waitFor();await screen(page,'reading-compact-light.png',{card:true});await settleCard(card);
 await card.locator('.ipa-pair[data-lang="en-GB"]').click();await card.locator('.ipa-pair.is-speaking[data-lang="en-GB"]').waitFor();
 await card.locator('.ipa-pair[data-lang="en-US"]').click();
 assert.deepEqual(await card.evaluate(()=>__auditSpeech.played),[['tacitly','en-GB','Fixture UK'],['tacitly','en-US','Fixture US']]);
 assert.equal(await card.locator('.ipa-pair.is-speaking').getAttribute('data-lang'),'en-US');
 assert.equal(await card.evaluate(()=>__auditSpeech.cancels.length),2);
 await card.evaluate(()=>__auditSpeech.finish());assert.equal(await card.locator('.is-speaking').count(),0);
 await card.evaluate(()=>__auditSpeech.setVoices([
  {lang:'en-US',name:'Fred',default:true,localService:true},
  {lang:'en-US',name:'Samantha',localService:true},
  {lang:'en-US',name:'Google US English',localService:false},
 ]));
 await card.locator('.ipa-pair[data-lang="en-US"]').click();
 assert.deepEqual(await card.evaluate(()=>__auditSpeech.played.at(-1)),['tacitly','en-US','Google US English']);
 await card.evaluate(()=>__auditSpeech.fail());
 await card.waitForFunction(()=>__auditSpeech.played.at(-1)[2]==='Samantha');
 await card.evaluate(()=>{__auditSpeech.finish();__auditSpeech.setVoices();});
 await card.locator('.ipa-pair[data-lang="en-GB"]').press('s');
 await card.locator('.ipa-pair.is-speaking[data-lang="en-US"]').waitFor();
 await card.locator('.ipa-pair[data-lang="en-US"]').press('Shift+s');
 await card.locator('.ipa-pair.is-speaking[data-lang="en-GB"]').waitFor();
 await card.evaluate(()=>__auditSpeech.finish());
 await card.getByRole('button',{name:'复制表达',exact:true}).click();await card.locator('[data-copied="true"]').waitFor();
 assert.deepEqual(await card.evaluate(()=>__auditCopies),['tacitly']);assert.equal(await card.locator('#live-status').textContent(),'已复制');
 await page.mouse.move(2,2);await page.waitForTimeout(240);
 assert.equal(card.isDetached(),false,'reading-tool clicks pin the hover card');
 const fonts=await card.evaluate(async()=>{
  const faces=[['Geist Variable','Notes'],['Inter Variable','/həʊn/'],['Noto Sans SC Variable','语境'],['Literata Variable','tacitly'],['Noto Serif SC Variable','释义']];
  const loaded=await Promise.all(faces.map(async([family,text])=>[family,(await document.fonts.load('16px "'+family+'"',text)).length]));
  return {loaded,styles:[...document.styleSheets].map(sheet=>new URL(sheet.href).pathname)};
 });
 assert.deepEqual(fonts.styles,['/ui.css']);assert.ok(fonts.loaded.every(([,count])=>count>0));report.fonts=fonts;
 pass('UK/US audio selects natural voices and falls back locally; pronunciation and copy pin the card with one stylesheet and five loaded faces');
 await card.locator('#expand').click();await card.locator('.entry-detail .learning-block').first().waitFor();assert.equal(await card.locator('details.learning-block:not([open])').count(),0);await card.evaluate(()=>document.fonts.ready);await screen(page,'reading-expanded-light.png',{card:true});
 for(const details of await card.locator('details.learning-block').all()){await details.locator('summary').click();assert.equal(await details.getAttribute('open'),null);await details.locator('summary').click();}
 await card.getByRole('tab',{name:/历史/}).click();await card.locator('.history-record').waitFor();await screen(page,'reading-history-light.png',{card:true});await card.getByRole('tab',{name:/历史/}).press('Home');await card.locator('.learning-block').first().waitFor();
 await card.locator('.card-content').evaluate(el=>el.scrollTo(0,el.scrollHeight));assert.ok(await card.locator('#close').isVisible());await screen(page,'reading-expanded-bottom.png',{card:true});
 await options.getByRole('button',{name:'深色',exact:true}).click();await card.locator('html.dark').waitFor();await card.locator('.card-content').evaluate(el=>el.scrollTo(0,0));await screen(page,'reading-expanded-dark.png',{card:true});assert.equal(await rpc(options,'CR_APPEARANCE'),'dark');
 for(const width of widths){
  await page.setViewportSize({width,height:width===320?390:850});await page.waitForTimeout(180);await settleCard(card);
  await assertFit(card,'reading '+width);
  const m=await card.evaluate(()=>({height:innerHeight,doc:document.documentElement.scrollHeight,scrollers:[...document.querySelectorAll('*')].filter(e=>['auto','scroll'].includes(getComputedStyle(e).overflowY)&&e.scrollHeight>e.clientHeight+2).map(e=>e.className)}));
  assert.ok(m.doc<=m.height+1,JSON.stringify(m));assert.deepEqual(m.scrollers,['card-content']);assert.ok(await card.locator('#close').isVisible());
  if(width===320)await screen(page,'reading-short-dark.png',{card:true});
 }
 await page.setViewportSize({width:1440,height:1000});await options.getByRole('button',{name:'浅色',exact:true}).click();await closeCard();pass('reading disclosures, keyboard tabs, original quotes, both themes, 320px and short viewports preserve one scroll area');
 library=await context.newPage();await library.addInitScript(()=>{const connect=chrome.runtime.connect.bind(chrome.runtime);window.__pendingSnapshots=0;chrome.runtime.connect=(...args)=>{const port=connect(...args),types=new Map();return {onMessage:{addListener:listener=>port.onMessage.addListener(message=>{if(window.__delaySnapshot&&types.get(message.id)==='CR_SNAPSHOT'){window.__pendingSnapshots++;setTimeout(()=>{window.__pendingSnapshots--;listener(message);},250);}else listener(message);})},onDisconnect:port.onDisconnect,postMessage:message=>{if(message.id)types.set(message.id,message.type);port.postMessage(message);}};};});await library.goto(origin+'/library.html');await library.locator('[data-view=entries]').click();const base=await rpc(options,'CR_SNAPSHOT'),entry=base.entries.find(e=>e.canonical==='tacitly');
 const extra=['honed','boils','unto'].map((word,i)=>({id:'extra-'+i,...expression(word),aliases:[word],createdAt:new Date(Date.now()-i*86400000).toISOString(),learning:word==='boils'?phraseLearning:learning}));
 await rpc(options,'CR_IMPORT',{version:1,entries:extra,contexts:extra.map((e,i)=>({id:'extra-context-'+i,entryId:e.id,hash:'extra-hash-'+i,surface:e.surface,selected:e.surface,sentence:'Skills can be '+e.surface+'.',context:'Skills can be '+e.surface+'.',meaning:'理解这个表达在具体阅读语境中的意思。',explanation:'从上下文判断这个表达的实际用法。',source:{url:'https://www.autodidacts.io/troubleshooting/',title:'Troubleshooting'},provider:{mode:'audit',model:'fixture'},createdAt:new Date().toISOString()})),snippets:[]});
 const entryRow=library.locator(`[data-entry="${entry.id}"]`),rows=library.locator('[data-entry]');
 await until(async()=>await rows.count()===5,'library refresh');
 await library.getByRole('button',{name:'单词',exact:true}).click();assert.equal(await rows.count(),3);
 await library.getByRole('button',{name:'短语与复合词',exact:true}).click();assert.equal(await rows.count(),2);
 await library.getByRole('button',{name:'待补音标',exact:true}).click();assert.equal(await rows.count(),1);
 assert.equal(await rows.first().locator('.row-word [lang=en]').textContent(),'domain-agnostic');
 await library.keyboard.press('Escape');assert.equal(await rows.count(),5);
 await library.locator('#sort').selectOption('alphabetical');
 assert.equal(await rows.first().locator('.row-word [lang=en]').textContent(),'boil down to');
 const first=await rows.first().getAttribute('data-entry'),second=await rows.nth(1).getAttribute('data-entry');
 await rows.first().press('ArrowDown');
 assert.equal(await library.evaluate(()=>document.activeElement.dataset.entry),second);
 assert.equal(await library.locator('.entry-row.is-selected').getAttribute('data-entry'),second);
 await rows.nth(1).press('ArrowUp');
 assert.equal(await library.evaluate(()=>document.activeElement.dataset.entry),first);
 await library.keyboard.press('/');assert.equal(await library.evaluate(()=>document.activeElement.id),'search');
 await library.locator('#search').fill('缩减到核心');assert.equal(await rows.count(),1);
 assert.match(await rows.first().locator('.row-match').textContent(),/匹配拆解/);
 await library.locator('#search').press('Escape');assert.equal(await rows.count(),5);
 await library.locator('#sort').selectOption('recent');
 pass('library kind and missing-IPA filters, sorting, focus-preserving arrow keys and slash search work together');
 await rows.filter({hasText:'boil down to'}).click();
 await library.locator('.breakdown-block[open] .component-row').first().waitFor();
 assert.equal(await library.locator('.component-row').count(),3);
 await library.locator('.component-row [data-speak="down"][data-lang="en-US"]').click();
 assert.deepEqual(await library.evaluate(()=>__auditSpeech.played.at(-1)),['down','en-US','Fixture US']);
 await library.getByRole('button',{name:'复制表达',exact:true}).click();
 await library.locator('[data-copied="true"]').waitFor();assert.deepEqual(await library.evaluate(()=>__auditCopies),['boil down to']);
 await screen(library,'library-breakdown-light.png');
 await entryRow.click();await library.locator('[data-tab=history]').click();await library.locator('.history-record').waitFor();await screen(library,'library-history-light.png');
 await library.setViewportSize({width:1440,height:680});
 await library.locator('[data-tab=edit]').click();await library.locator('[name=base]').fill('默示地；心照不宣地；隐性地');
 const note=library.locator('[name=note]');
 await note.fill('与 explicitly 对照');await library.evaluate(()=>{window.__delaySnapshot=true;});
 const xSentence='She tacitly accepted the revised plan.';
 await rpc(options,'CR_IMPORT',{version:1,entries:[entry],contexts:[{id:'extra-tacitly',entryId:entry.id,hash:'extra-tacitly',
  surface:'tacitly',selected:'tacitly',sentence:xSentence,context:xSentence,before:'She',after:'accepted the revised plan.',
  meaning:'她默许了修改后的计划。',explanation:'没有明说同意。',uncertainty:'未提供音标。',source:{url:'https://mobile.twitter.com/ALICE/status/2026/photo/1?utm_source=fixture',title:'Fixture X post'},
  provider:{mode:'audit',model:'fixture'},createdAt:new Date().toISOString()}],snippets:[]});
 await until(()=>library.evaluate(()=>window.__pendingSnapshots>0),'delayed library snapshot');
 const draft='与 explicitly 对照，强调隐性习得。';
 await note.fill(draft);
 await note.evaluate(el=>{el.setSelectionRange(2,12,'backward');document.querySelector('#reader-detail').scrollTop=115;window.__draftScroll=document.querySelector('#reader-detail').scrollTop;});
 await library.locator('[data-tab=history]').filter({hasText:'历史 2'}).waitFor();
 assert.equal(await note.inputValue(),draft);
 assert.deepEqual(await note.evaluate(el=>[document.activeElement===el,el.selectionStart,el.selectionEnd,el.selectionDirection,window.__draftScroll>0&&document.querySelector('#reader-detail').scrollTop===window.__draftScroll]),[true,2,12,'backward',true]);
 await library.evaluate(()=>{window.__delaySnapshot=false;});
 await library.getByRole('button',{name:'保存修订',exact:true}).click();
 await until(async()=>(await rpc(options,'CR_SNAPSHOT')).entries.find(e=>e.id===entry.id).edited);
 await library.locator('#status').filter({hasText:'修订已保存'}).waitFor();await library.locator('[data-tab=usage]').click();
 await library.setViewportSize({width:1440,height:1000});
 await library.locator('#sort').selectOption('contexts');assert.equal(await rows.first().getAttribute('data-entry'),entry.id);
 await screen(library,'library-light.png');await library.locator('#sort').selectOption('recent');
 await library.locator('#search').fill('磨炼');assert.equal(await library.locator('[data-entry]').count(),1);await library.locator('#search').fill('nothing-found-8624');await library.getByRole('heading',{name:'没有匹配结果'}).waitFor();await screen(library,'library-search-empty.png');await library.locator('#search').fill('');
 const download=async format=>{
  await library.getByRole('button',{name:'导出备份',exact:true}).click();
  await library.locator('#export-format').selectOption(format);
  if(format==='tsv')await screen(library,'anki-dialog.png');
  const dl=library.waitForEvent('download');await library.locator('#export-action').click();
  const downloaded=await dl,path=join(out,'audit-backup.'+format);
  await downloaded.saveAs(path);return path;
 };
 await library.locator('#search').fill('默示地');
 assert.equal(await rows.count(),1);
 const tsv=await readFile(await download('tsv'),'utf8'),md=await readFile(await download('md'),'utf8');
 assert.equal(tsv[0],'\ufeff');assert.equal(tsv.split('\n').length,2);
 assert.ok(tsv.split('\n').every(row=>row.split('\t')[0].includes('{{c1::tacitly}}')));
 assert.match(md,/^---\nsource: context-reader/);assert.match(md,/> She \*\*tacitly\*\* accepted/);
 assert.doesNotMatch(md,/## hone/);
 const path=await download('json'),backup=JSON.parse(await readFile(path,'utf8'));
 assert.equal(backup.entries.length,5);assert.equal(JSON.stringify(backup).includes('AUDIT_ONLY_KEY'),false);
 await library.locator('#search').fill('');
 pass('filtered study exports produce one cloze per occurrence and quoted Markdown; full backup ignores the filter');
 const chooseBackup=async file=>{
  await library.locator('#import').click();
  await library.locator('#words-tab').press('ArrowRight');
  await library.locator('#backup-tab[aria-selected=true]:focus').waitFor();
  const [chooser]=await Promise.all([library.waitForEvent('filechooser'),library.locator('#choose-backup').click()]);
  await chooser.setFiles(file);
 };
 await chooseBackup(path);await library.locator('#confirm-dialog[open][aria-modal=true]').waitFor();await screen(library,'library-import-dialog.png');await library.locator('#confirm-action').click();await until(async()=>(await rpc(options,'CR_SNAPSHOT')).entries.length===5);pass('library search, history, revision and round-trip backup use real UI without duplicate data or credential export');
 await entryRow.click();await library.locator('#pause').click();await library.getByRole('button',{name:'恢复标记',exact:true}).waitFor();
 await library.getByRole('button',{name:'已暂停',exact:true}).click();assert.equal(await rows.count(),1);await rows.locator('.paused-badge').waitFor();
 await library.keyboard.press('Escape');await library.locator('#pause').click();await library.getByRole('button',{name:'暂停标记',exact:true}).waitFor();
 await library.locator('#delete').click();await library.locator('#confirm-dialog[open]').waitFor();await library.getByRole('button',{name:'取消',exact:true}).click();assert.equal((await rpc(options,'CR_SNAPSHOT')).entries.length,5);
 await library.locator('[data-entry]').filter({hasText:'unto'}).click();await library.locator('#delete').click();await library.locator('#confirm-action').click();await until(async()=>(await rpc(options,'CR_SNAPSHOT')).entries.length===4);pass('pause/resume marking and both cancel/confirm deletion paths work');
 await entryRow.click();await library.locator('[data-tab=history]').click();
 const xRecord=library.locator('.history-record').filter({hasText:xSentence});
 assert.equal(await xRecord.locator('.source-domain a').getAttribute('href'),'https://x.com/alice/status/2026');
 assert.equal(await xRecord.locator('.uncertainty').count(),0);
 const contextButton=xRecord.locator('[data-delete-context]'),deletedContext=await contextButton.getAttribute('data-delete-context');
 await contextButton.click();await library.locator('#confirm-dialog[open]').waitFor();
 assert.equal(await library.evaluate(()=>document.activeElement.value),'cancel');
 await library.keyboard.press('Escape');await library.locator('#confirm-dialog[open]').waitFor({state:'detached'});
 assert.equal(await xRecord.count(),1,'Escape must not reuse a previous confirm value');
 await contextButton.click();await library.locator('#confirm-action').click();await xRecord.waitFor({state:'detached'});
 const afterDeleteContext=await rpc(options,'CR_SNAPSHOT');
 assert.equal(afterDeleteContext.contexts.some(c=>c.id===deletedContext),false);
 assert.equal(afterDeleteContext.contexts.filter(c=>c.entryId===entry.id).length,1);
 assert.equal(afterDeleteContext.entries.find(e=>e.id===entry.id).note,draft);
 pass('history opens canonical sources, removes stale IPA caveats and deletes one context only after safe confirmation');

 const domain=afterDeleteContext.entries.find(e=>e.canonical==='domain-agnostic'),savedDomain=afterDeleteContext.contexts.find(c=>c.entryId===domain.id);
 await library.locator(`[data-entry="${domain.id}"]`).click();await library.locator('[data-tab=edit]').click();
 await library.locator('[name=ipaUK]').fill('[dəˈmeɪn æɡˈnɒstɪk]');
 await library.locator('[name=ipaUS]').waitFor();await library.getByRole('button',{name:'保存修订',exact:true}).click();
 await library.locator('#status').filter({hasText:'修订已保存'}).waitFor();
 domainEnriched=true;await library.locator('[data-backfill]').click();
 await library.locator('.task-result #open-entry').waitFor();
 const expanded=await rpc(options,'CR_SNAPSHOT'),enriched=expanded.entries.find(e=>e.id===domain.id);
 assert.equal(enriched.ipaUK,'/dəˈmeɪn æɡˈnɒstɪk/');assert.deepEqual(enriched.manualIpa,['ipaUK']);
 assert.ok(enriched.ipaUS);assert.equal(enriched.components.length,2);
 assert.deepEqual(expanded.contexts.filter(c=>c.entryId===domain.id).map(c=>c.id),[savedDomain.id]);
 await library.locator('#open-entry').click();await library.locator('.breakdown-block[open]').waitFor();
 assert.equal(await library.locator('[data-backfill]').count(),0);
 pass('explicit backfill completes the accents and breakdown without losing the context or a manually edited accent');
 await worker.evaluate(async()=>{await chrome.storage.local.set({chatgptAccounts:{selected:'audit-profile',profiles:[{id:'audit-profile',clientId:'oaiapp_ui_fixture',subject:'ui-reader',label:'Reading account',identity:{email:'reader@example.com'}}]}});});await worker.evaluate(inspectOAuthVault,{replace:{'audit-profile':{refreshToken:'AUDIT_REFRESH',subject:'ui-reader',identity:{email:'reader@example.com'},scopes:['openid','offline_access','chatgpt.tokens.use.direct']}}});await options.getByRole('radio',{name:'ChatGPT 订阅',exact:true}).check();await options.locator('#auth-card').getByRole('heading',{name:'ChatGPT 已登录',exact:true}).waitFor();await options.locator('#oauth-model option[value="gpt-6-luna"]').waitFor({state:'attached'});assert.equal(await options.locator('#status').textContent(),'');await screen(options,'settings-connected-light.png',{fullPage:true});assert.equal(await options.locator('#oauth-model option').count(),1);await options.getByRole('radio',{name:'API Key',exact:true}).check();await options.getByRole('button',{name:'保存连接',exact:true}).click();await options.locator('#status').filter({hasText:'连接已保存'}).waitFor();await until(async()=>(await rpc(options,'CR_GET_SETTINGS')).mode==='api','switch back to API');pass('ChatGPT connected account, model loading and API mode switching render without a real login or model request');
 await closeCard();card=await select('long','Realizing that I spend more time troubleshooting than I do building or doing, and that the skill of troubleshooting can be honed separately from the domain it is applied to, I decided to try to figure out how to improve my troubleshooting skills.');await card.evaluate(()=>{window.__auditPointers=[];for(const type of ['pointerdown','pointerup','click'])document.addEventListener(type,event=>window.__auditPointers.push({type,id:event.target.id,tag:event.target.tagName,x:event.clientX,y:event.clientY}),{capture:true});});await card.locator('#run').hover();await card.evaluate(()=>window.__heldSubmit=document.querySelector('#run'));await page.mouse.down();await rpc(options,'CR_IMPORT',{version:1,entries:[],contexts:[],snippets:[]});await page.waitForTimeout(180);report.controlSurvivedBackgroundRefresh=await card.evaluate(()=>window.__heldSubmit.isConnected);await page.mouse.up();report.passageClick=await card.evaluate(()=>({events:window.__auditPointers,button:document.querySelector('#run')?.outerHTML||'',hostSize:[innerWidth,innerHeight]}));assert.ok(report.controlSurvivedBackgroundRefresh,'Unchanged background refresh replaced a pressed submit button');assert.ok(report.passageClick.events.some(e=>e.type==='click'&&e.id==='run'),'Passage submit did not receive a click: '+JSON.stringify(report.passageClick));await card.locator('.passage-meaning').waitFor();await screen(page,'reading-passage.png',{card:true});await card.locator('.original-toggle summary').click();await card.locator('.original-toggle summary').click();await library.locator('[data-view=snippets]').click();await until(async()=>await library.locator('[data-entry]').count()===1);await library.locator('[data-entry]').first().click();await screen(library,'library-passage.png');pass('long passage explanation, original disclosure and saved snippet detail render together');
 const beforeCandidate=await rpc(options,'CR_SNAPSHOT'),longSnippet=beforeCandidate.snippets[0];
 assert.equal(await card.locator('.candidate-row .ipa-chip').count(),4);
 await card.locator('.candidate-row [data-speak="hone"][data-lang="en-GB"]').click();
 assert.deepEqual(await card.evaluate(()=>__auditSpeech.played.at(-1)),['hone','en-GB','Fixture UK']);
 await card.getByRole('button',{name:'复制句段释义',exact:true}).click();
 assert.deepEqual(await card.evaluate(()=>__auditCopies),[longSnippet.meaning]);
 // Leave the disclosure closed across a genuinely changed candidate button.
 await card.locator('.original-toggle summary').click();assert.equal(await card.locator('.original-toggle').getAttribute('open'),null);
 await card.locator('[data-candidate="1"]').click();await card.locator('[data-candidate="1"][data-saved]').waitFor();
 assert.equal(await card.locator('.original-toggle').getAttribute('open'),null);
 await library.locator('#search').fill('通过练习磨炼排查问题的能力');await rows.locator('.row-match').filter({hasText:'匹配候选'}).waitFor();
 await library.locator('#search').press('Escape');
 await library.locator('[data-candidate="1"][data-saved]').waitFor();
 await library.locator('[data-candidate="0"]').click();
 await library.locator('[data-candidate="0"][data-saved]').waitFor();
 const collected=await rpc(options,'CR_SNAPSHOT'),hone=collected.entries.find(e=>e.canonical==='hone');
 assert.ok(collected.contexts.some(c=>c.entryId===hone.id&&c.context===longSnippet.context));
 await closeCard();await page.waitForFunction(()=>CSS.highlights.get('context-reader-passage')?.size===1);
 await library.locator('#delete-snippet').click();await library.locator('#confirm-action').click();
 await library.getByRole('heading',{name:'还没有句段笔记'}).waitFor();
 await page.waitForFunction(()=>!CSS.highlights.get('context-reader-passage')?.size);
 const afterSnippetDelete=await rpc(options,'CR_SNAPSHOT');
 assert.equal(afterSnippetDelete.snippets.some(s=>s.id===longSnippet.id),false);
 assert.ok(afterSnippetDelete.contexts.some(c=>c.entryId===hone.id&&c.context===longSnippet.context));
 pass('sentence candidates support accent playback and collection from both views; deleting the note removes its mark, not collected expressions');

 card=await select('scope',partial);
 assert.equal(await card.locator('.card-label').textContent(),'句段选区');
 assert.equal(await card.locator('.selection-preview').textContent(),partial);
 await card.getByRole('button',{name:'扩至所在整句',exact:true}).waitFor();
 await screen(page,'reading-selection-passage.png',{card:true});
 await card.getByRole('button',{name:'解析所选句段',exact:true}).press('Enter');
 await card.locator('.passage-meaning').waitFor();assert.equal(await card.locator('.card-label').textContent(),'句段解析');assert.equal(await card.locator('blockquote').textContent(),partial);
 assert.equal(quickInputs.at(-1).selected,partial);assert.equal(quickInputs.at(-1).kind,'passage');
 await closeCard();card=await select('scope','footpath');
 await card.getByRole('button',{name:'查词并收录',exact:true}).waitFor();
 await card.getByRole('button',{name:'解析所在整句',exact:true}).click();
 await card.locator('.passage-meaning').waitFor();assert.equal(await card.locator('blockquote').textContent(),wholeSentence);
 assert.equal(quickInputs.at(-1).selected,wholeSentence);assert.equal(quickInputs.at(-1).kind,'passage');
 const scopes=(await rpc(options,'CR_SNAPSHOT')).snippets;
 assert.deepEqual(scopes.map(s=>s.text),[partial,wholeSentence]);
 assert.equal(scopes[1].before,'A first sentence ends here.');assert.equal(scopes[1].after,'A third sentence follows.');
 pass('passage primary preserves the exact highlighted clause; the word secondary sends only the sentence, not its neighbors');

 // Count completed card reads so an unchanged heading is checked after the
 // refresh, not just while the notice is still debouncing.
 await page.addInitScript(extensionOrigin=>{
  if(location.origin!==extensionOrigin||location.pathname!=='/card.html')return;
  window.__auditCardLoads=0;
  const connect=chrome.runtime.connect.bind(chrome.runtime);
  chrome.runtime.connect=(...args)=>{
   const port=connect(...args),loads=new Set();
   port.onMessage.addListener(message=>{if(loads.delete(message.id))requestAnimationFrame(()=>{window.__auditCardLoads++;});});
   return {onMessage:port.onMessage,onDisconnect:port.onDisconnect,postMessage(message){
    if(message.type==='CR_CARD_LOAD')loads.add(message.id);
    port.postMessage(message);
   }};
  };
 },origin);
 await closeCard();card=await select('scope','footpath');
 const beforeCache=quickInputs.length;
 await card.getByRole('button',{name:'解析所在整句',exact:true}).click();
 await card.locator('#live-status').filter({hasText:'已读取本地解释。'}).waitFor({state:'attached'});
 const readsBeforePause=await card.evaluate(()=>window.__auditCardLoads);
 await rpc(options,'CR_PAUSE',{id:entry.id,paused:true});
 await card.waitForFunction(before=>window.__auditCardLoads>before,readsBeforePause);
 assert.equal(await card.getByRole('heading',{name:'这段在说什么',exact:true}).count(),1);
 assert.equal(await card.locator('blockquote').textContent(),wholeSentence);
 assert.equal(await card.locator('.selection-footer').count(),0);
 await screen(page,'reading-cached-sentence.png',{card:true});
 await rpc(options,'CR_PAUSE',{id:entry.id,paused:false});
 await rpc(options,'CR_DELETE_SNIPPET',{id:scopes[1].id});
 await card.getByText('这条句段解释已不存在。',{exact:true}).waitFor();
 assert.equal(await card.locator('.selection-footer').count(),0);
 assert.equal(quickInputs.length,beforeCache);
 pass('a cached expanded sentence survives an unrelated library change without inference and shows a notice if deleted');

 await closeCard();card=await select('d','boils');await card.locator('#run').click();await card.getByRole('button',{name:'收录完整表达',exact:true}).waitFor();
 assert.equal(await card.locator('.term-title+.context-meaning').evaluate(el=>getComputedStyle(el).marginTop),'12px');
 const boundary=card.locator('.boundary-status'),statusBackground=()=>boundary.evaluate(el=>getComputedStyle(el).backgroundColor);
 const lightBoundary=await statusBackground();
 await options.getByRole('button',{name:'深色',exact:true}).click();await card.locator('html.dark').waitFor();
 assert.notEqual(await statusBackground(),lightBoundary);
 await page.setViewportSize({width:320,height:390});await settleCard(card);
 await assertFit(card,'boundary dark 320');
 await screen(page,'reading-boundary-dark-320.png',{card:true});
 await page.setViewportSize({width:1440,height:1000});
 await options.getByRole('button',{name:'浅色',exact:true}).click();await card.locator('html.light').waitFor();
 assert.equal(await statusBackground(),lightBoundary);
 await assertFit(card,'boundary light 1440');
 await settleCard(card);await screen(page,'reading-boundary.png',{card:true});await card.evaluate(()=>{window.__boundaryClicks=0;document.addEventListener('click',()=>window.__boundaryClicks++,{capture:true});});await card.getByRole('button',{name:'收录完整表达',exact:true}).click();assert.ok(await card.evaluate(()=>window.__boundaryClicks)>0,'Native click must reach the confirmation frame');await card.locator('.term-title').filter({hasText:'boil down to'}).waitFor();pass('incomplete phrase confirmation remains an explicit choice before collection');
 mode='fail';await closeCard();card=await select('failure','recoverable');await card.locator('#run').click();await card.locator('[data-task-retry]').waitFor();await screen(page,'reading-failed.png',{card:true});await library.locator('[data-view=tasks]').click();await library.locator('[data-filter=attention]').click();await until(async()=>await library.locator('[data-task]').count()===1);await library.locator('[data-task]').click();await screen(library,'library-task-failed.png');mode='success';await library.locator('[data-task-retry]').click();await library.locator('[data-filter=done]').click();await until(async()=>await library.locator('[data-task]').count()>0);await library.locator('[data-filter=active]').click();await library.locator('[data-filter=all]').click();pass('failed generation, attention filter, task retry and completed/active filters are interactive');
 await until(async()=>(await rpc(options,'CR_TASK_LIST')).every(t=>!['running','queued','preparing'].includes(t.state)&&!['running','queued','preparing'].includes(t.learning?.state)),'all test generation');
 await library.locator('[data-view=entries]').click();await library.locator('[data-entry]').filter({hasText:'tacitly'}).click();await library.getByRole('button',{name:'切换深色',exact:true}).click();await library.locator('html.dark').waitFor();await screen(library,'library-dark.png');await options.locator('html.dark').waitFor();await screen(options,'settings-api-dark.png',{fullPage:true});
 for(const width of widths){
  for(const p of [library,options]){await p.setViewportSize({width,height:900});await assertFit(p,p===library?'library detail '+width:'settings '+width);}
  if(width<=960){
   if(width===390){await screen(library,'library-mobile-dark.png');await screen(options,'settings-mobile-dark.png',{fullPage:true});}
   await library.keyboard.press('Escape');await library.locator('#reader-detail').waitFor({state:'hidden'});
   await assertFit(library,'library list '+width);
   if(width===390){
    await library.locator('#list').evaluate(el=>{el.scrollTop=0;});await screen(library,'library-list-mobile-dark.png');
    await rows.first().press('ArrowDown');assert.equal(await library.evaluate(()=>document.activeElement.dataset.entry),await rows.nth(1).getAttribute('data-entry'));
    assert.equal(await library.locator('#reader-detail').isVisible(),false);
    await rows.nth(1).press('Enter');await library.locator('#reader-detail').waitFor();
    await library.keyboard.press('Escape');
   }
   await entryRow.click();
  }
 }
 await library.setViewportSize({width:1440,height:1000});await options.setViewportSize({width:1440,height:1000});pass('settings and library in dark mode fit 320/390/768/1024/1440px, including mobile list/detail navigation');
 await page.bringToFront();const pageId=await worker.evaluate(async url=>(await chrome.tabs.query({})).find(t=>t.url===url).id,page.url());await worker.evaluate(id=>chrome.tabs.update(id,{active:true}),pageId);popup=await context.newPage();await worker.evaluate(id=>chrome.tabs.update(id,{active:true}),pageId);await popup.goto(origin+'/popup.html');await popup.setViewportSize({width:360,height:620});
 await popup.locator('#toggle-marks[aria-pressed="false"]').waitFor();
 await popup.bringToFront();
 assert.match(await popup.locator('#page-count').textContent(),/^本页已识别 [1-9]\d* 处$/u);
 const initialMarkCount=Number((await popup.locator('#page-count').textContent()).match(/\d+/u)[0]);
 await page.locator('article').evaluate(el=>{const p=document.createElement('p');p.textContent='Another tacitly accepted decision.';el.append(p);});
 await popup.locator('#page-count').filter({hasText:'本页已识别 '+(initialMarkCount+1)+' 处'}).waitFor();
 await screen(popup,'toolbar-popup.png');
 const jump=popup.locator(`[data-jump="${entry.id}"]`),count=jump.locator('.recurrence-count');
 assert.equal(await count.textContent(),'×2');
 for(const [index,position] of [['1/2',0],['2/2',1],['1/2',0]]){
  await jump.click();await count.filter({hasText:index}).waitFor();
  const frame=await cardFrame();await frame.locator('.term-title').filter({hasText:'tacitly'}).waitFor();
  await page.waitForFunction(position=>{
   const target=[...document.querySelectorAll('article p')].filter(el=>el.textContent.includes('tacitly'))[position];
   const rect=target.getBoundingClientRect();return rect.top>=0&&rect.bottom<innerHeight;
  },position);
 }
 await jump.hover();await popup.locator(`[data-internalize="${entry.id}"]`).click();
 await jump.waitFor({state:'detached'});assert.equal((await rpc(options,'CR_SNAPSHOT')).entries.find(e=>e.id===entry.id).stage,'internalized');
 await popup.locator('#undo-stage').click();await jump.waitFor();
 pass('popup receives live counts, cycles locations, opens the card, internalizes and restores without polling');
 await popup.getByRole('button',{name:'暂隐本页标记',exact:true}).click();await popup.locator('#toggle-marks[aria-pressed="true"]').waitFor();
 await page.waitForFunction(()=>![...CSS.highlights.keys()].some(key=>key.startsWith('context-reader-')));
 await popup.getByRole('button',{name:'显示本页标记',exact:true}).click();await popup.locator('#toggle-marks[aria-pressed="false"]').waitFor();
 await page.waitForFunction(()=>CSS.highlights.get('context-reader-known')?.size>0);
 assert.equal((await rpc(options,'CR_SITE_STATE',{tabId:pageId})).enabled,true);
 await popup.locator('#enable').click();assert.equal((await rpc(options,'CR_SITE_STATE',{tabId:pageId})).enabled,false);
 await popup.locator('#enable').click();assert.equal((await rpc(options,'CR_SITE_STATE',{tabId:pageId})).enabled,true);
 await popup.locator('#page-count').filter({hasText:'本页已识别 '+(initialMarkCount+1)+' 处'}).waitFor();
 await popup.locator('.mark-legend summary').click();
 const backgrounds=()=>popup.locator('.mark-legend [data-mark-kind]').evaluateAll(nodes=>nodes.map(el=>getComputedStyle(el).backgroundColor));
 const darkSwatches=await backgrounds();
 await popup.locator('[data-theme-toggle]').click();await popup.locator('html.light').waitFor();
 assert.equal(await popup.locator('.mark-legend[open] dd').count(),8);
 const lightSwatches=await backgrounds();
 assert.ok(lightSwatches.every((bg,index)=>bg!==darkSwatches[index]));
 await screen(popup,'toolbar-popup-light.png');
 for(const width of widths){await popup.setViewportSize({width,height:620});await assertFit(popup,'toolbar '+width);}
 pass('toolbar toggles all eight marks without opting out; the open legend recolors with the theme and fits every width');
 await library.setViewportSize({width:1440,height:1000});await options.setViewportSize({width:1440,height:1000});await library.locator('[data-tab=history]').click();await library.locator('[data-tab=history]').press('Home');await library.emulateMedia({reducedMotion:'reduce'});await library.locator('[data-tab=usage]').focus();assert.notEqual(await library.locator('[data-tab=usage]').evaluate(e=>getComputedStyle(e).outlineStyle),'none');
 for(const p of [library,options]){const sizes=await p.evaluate(()=>[...new Set([...document.querySelectorAll('body *')].filter(e=>e.getClientRects().length&&!e.classList.contains('sr-only')).map(e=>getComputedStyle(e).fontSize))]);report.metrics.push({surface:p===library?'library':'settings',sizes});assert.ok(sizes.every(n=>['14px','16px','20px','44px'].includes(n)),JSON.stringify(sizes));}
 await page.bringToFront();await closeCard();page=await context.newPage();await page.goto(site+'/context-search');card=await select('out-first','out');await card.locator('#run').scrollIntoViewIfNeeded();await settleCard(card);await card.evaluate(()=>{window.__outEvents=[];for(const type of ['pointerdown','pointerup','click'])document.addEventListener(type,event=>window.__outEvents.push({type,id:event.target.id}),{capture:true});});report.outGeometry={button:await card.locator('#run').boundingBox(),frame:await (await card.frameElement()).boundingBox(),page:await page.evaluate(()=>({scrollY,innerHeight,host:document.querySelector('#context-reader-host')?.getBoundingClientRect().toJSON()}))};await card.locator('#run').click({scroll:'none'});report.outEvents=await card.evaluate(()=>window.__outEvents);assert.ok(report.outEvents.some(event=>event.type==='click'&&event.id==='run'),'selection action must receive a native click: '+JSON.stringify({events:report.outEvents,geometry:report.outGeometry}));await until(async()=>(await rpc(options,'CR_SNAPSHOT')).entries.some(e=>e.canonical==='out'),'first out saved');await until(async()=>(await rpc(options,'CR_SNAPSHOT')).entries.find(e=>e.canonical==='out')?.learning.status==='ready','out learning saved');
 await closeCard();await page.locator('#out-next').scrollIntoViewIfNeeded();await until(()=>page.evaluate(()=>[...CSS.highlights.get('context-reader-dimmed')||[]].some(r=>r.startContainer.parentElement.closest('#out-next'))),'repeated out dimmed');const outPoint=await page.evaluate(()=>{const r=[...CSS.highlights.get('context-reader-dimmed')].find(r=>r.startContainer.parentElement.closest('#out-next')).getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};});await page.mouse.move(2,2);await page.mouse.move(outPoint.x,outPoint.y);card=await cardFrame();await card.getByRole('button',{name:'解释此处'}).waitFor();await settleCard(card);await card.getByRole('button',{name:'解释此处'}).click();await until(async()=>{const s=await rpc(options,'CR_SNAPSHOT'),e=s.entries.find(v=>v.canonical==='out');return s.contexts.filter(c=>c.entryId===e.id).length===2;},'known word new context');
 const afterOut=await rpc(options,'CR_SNAPSHOT'),outEntry=afterOut.entries.find(e=>e.canonical==='out');assert.deepEqual(outEntry.aliases,['out']);assert.equal(afterOut.contexts.find(c=>c.entryId===outEntry.id&&c.context.includes('heart goes')).selected,'out');assert.deepEqual(quickInputs.find(v=>v.selected==='out'&&v.context.includes('heart goes')).target,{canonical:'out',kind:'word'});pass('known-word contextual explanation saves a model-proposed phrase to the original entry without changing its aliases');
 await rpc(options,'CR_IMPORT',{version:1,entries:[{id:'outside-fixture',canonical:'outside',aliases:['outside'],baseMeanings:['外面'],createdAt:'2042-08-17T00:00:00.000Z'}],contexts:[],snippets:[]});await library.locator('[data-view=entries]').click();await library.locator('#search').fill('out');await until(async()=>await library.locator('[data-entry]').count()>=2,'ranked search');assert.equal(await library.locator('[data-entry]').first().locator('.row-word').innerText(),'out');await library.locator('#search').fill('2042-08-17');await library.getByRole('heading',{name:'没有匹配结果'}).waitFor();await library.locator('[data-view=tasks]').click();await library.locator('[data-filter=all]').click();await library.locator('#search').fill('heart goes');await until(async()=>await library.locator('[data-task]').count()===1,'search task original text');assert.match(await library.locator('[data-task]').first().innerText(),/out/);await library.locator('#search').fill('');pass('library search prioritizes the exact expression, excludes internal metadata and searches task originals');
 const taskRows=library.locator('[data-task]');
 await taskRows.first().press('ArrowDown');
 assert.equal(await library.evaluate(()=>document.activeElement.dataset.task),await taskRows.nth(1).getAttribute('data-task'));
 await taskRows.nth(1).press('ArrowUp');
 assert.equal(await library.evaluate(()=>document.activeElement.dataset.task),await taskRows.first().getAttribute('data-task'));
 await page.bringToFront();await closeCard();
 await rpc(options,'CR_IMPORT',{version:1,entries:[{canonical:'agnostic',kind:'word',baseMeanings:['不依赖特定条件']}],contexts:[],snippets:[]});
 await page.waitForFunction(()=>CSS.highlights.get('context-reader-overlap')?.size===1);
 await page.setViewportSize({width:320,height:390});
 card=await hover('agnostic');await settleCard(card);
 const layerPills=card.locator('.layer-pill');
 assert.deepEqual(await layerPills.locator('.layer-kind').allTextContents(),['单词','复合词']);
 assert.equal(await layerPills.first().getAttribute('aria-pressed'),'true');
 await layerPills.first().press('ArrowRight');assert.equal(await card.evaluate(()=>document.activeElement.dataset.layer),'1');
 await layerPills.nth(1).press('ArrowLeft');assert.equal(await card.evaluate(()=>document.activeElement.dataset.layer),'0');
 await layerPills.first().press('End');assert.equal(await card.evaluate(()=>document.activeElement.dataset.layer),'1');
 await layerPills.nth(1).press('Home');assert.equal(await card.evaluate(()=>document.activeElement.dataset.layer),'0');
 assert.equal(await layerPills.first().getAttribute('aria-pressed'),'true','moving focus must not switch layers');
 await layerPills.first().press('End');await layerPills.nth(1).press('Enter');
 await card.getByRole('heading',{name:'domain-agnostic',exact:true}).waitFor();
 await settleCard(card);
 await assertFit(card,'layer switcher 320');
 assert.deepEqual(await card.locator('.layer-switcher, .layer-switcher *').evaluateAll(nodes=>[...new Set(nodes.map(el=>getComputedStyle(el).fontSize))]),['14px']);
 const scrollers=await card.evaluate(()=>[...document.querySelectorAll('*')].filter(el=>['auto','scroll'].includes(getComputedStyle(el).overflowY)).map(el=>el.className));
 assert.deepEqual(scrollers,['card-content']);
 assert.equal(await card.evaluate(()=>document.activeElement.dataset.layer),'1');
 assert.notEqual(await layerPills.nth(1).evaluate(el=>getComputedStyle(el).outlineStyle),'none');
 await screen(page,'reading-layer-switcher-320.png',{card:true});
 pass('the 14px layer switcher keeps a visible focus ring, selects by keyboard, and fits a 320px card with one scroll area');
 await closeCard();
 const savedBefore=modelCalls;
 await rpc(options,'CR_IMPORT',{version:2,entries:[
  {id:'weather',canonical:'天気',targetLanguage:'ja',readingKind:'kana',reading:'てんき',romanization:'tenki',baseMeanings:['天气']},
  {id:'bank',canonical:'bank',baseMeanings:['银行','河岸']},
 ],contexts:['a','b','c'].map((host,i)=>({entryId:'bank',hash:'bank-'+host,selected:'bank',sentence:'A bank.',context:'A bank.',
   source:{url:`https://${host}.example.com/`},senseRelation:i===2?'new-sense':'same',meaning:i===2?'河岸':'银行'})),snippets:[]});
 await library.locator('[data-view=entries]').click();await library.locator('#language').selectOption('ja');
 await until(async()=>await rows.count()===1&&await rows.first().locator('.row-word [lang=ja]').count()===1,'Japanese language filter');
 await rows.first().click();
 const japanese=library.locator('.ipa-single[data-lang=ja-JP]');
 const priorSpeech=await library.evaluate(()=>__auditSpeech.played.length);
 await japanese.click();
 assert.equal(await library.locator('#live-status').textContent(),'此设备没有可播放的发音。');
 assert.equal(await library.evaluate(()=>__auditSpeech.played.length),priorSpeech);
 await library.evaluate(()=>__auditSpeech.setVoices([...speechSynthesis.getVoices(),{lang:'ja-JP',name:'Kyoko',localService:true}]));
 await japanese.click();
 assert.deepEqual(await library.evaluate(()=>__auditSpeech.played.at(-1)),['天気','ja-JP','Kyoko']);
 await library.evaluate(()=>__auditSpeech.finish());
 await library.keyboard.press('Escape');await library.locator('#sort').selectOption('distinctOrigins');
 assert.equal(await rows.first().locator('.row-word [lang=en]').textContent(),'bank');
 for(const filter of ['ready','polysemy']){
  await library.locator(`[data-entry-filter=${filter}]`).click();
  assert.equal(await rows.count(),1);assert.equal(await rows.first().locator('.row-word [lang=en]').textContent(),'bank');
 }
 await rows.first().click();await library.locator('[data-tab=history]').click();
 assert.equal(await library.locator('.sense-branch').count(),2);
 await screen(library,'library-senses.png');
 for(const stage of ['dimmed','internalized','active']){
  await library.locator(`[data-stage=${stage}]`).click();
  await library.locator(`[data-stage=${stage}][aria-pressed=true]`).waitFor();
  await library.locator(`[data-entry-filter=${stage}]`).click();
  await rows.filter({hasText:'bank'}).waitFor();
 }
 await options.locator('[name=readingScaffold]').selectOption('l2-first');
 await until(async()=>(await rpc(options,'CR_READING_LOCALE')).readingScaffold==='l2-first','local scaffold');
 await options.locator('[name=readingIntensity]').selectOption('distinct');
 await until(async()=>(await rpc(options,'CR_READING_LOCALE')).readingIntensity==='distinct','local intensity');
 await options.locator('[name=dimRepeats]').uncheck();
 await until(async()=>(await rpc(options,'CR_READING_LOCALE')).dimRepeats===false,'same-page opt-out');
 assert.equal(modelCalls,savedBefore);
 pass('language, distinct-source and sense filters, stage controls, single-track speech and local reading settings require no inference');
 assert.equal(await options.locator('html').getAttribute('lang'),'zh-CN');
 const polyglot=options.locator('[name=targetLanguage] option[value=auto]');
 assert.equal(await polyglot.textContent(),'自动识别（多语混读）');
 assert.equal(await polyglot.evaluate(option=>option.index),0);
 assert.equal(await library.locator('#language option[value=auto]').count(),0);
 await page.setViewportSize({width:1280,height:900});
 card=await select('a','explicitly');
 await card.getByRole('button',{name:'查词并收录',exact:true}).waitFor();
 const languageOptions=options.locator('[name=uiLocale]');
 assert.equal(await languageOptions.inputValue(),'auto');
 const keyDraft=options.locator('[name=apiKey]');
 await keyDraft.fill('unsaved draft');
 await options.locator('[name=nativeLanguage]').selectOption('es');
 await options.getByRole('button',{name:'Save connection',exact:true}).waitFor();
 await library.locator('[data-view=entries]').filter({hasText:'Expressions'}).waitFor();
 await card.getByRole('button',{name:'Look up & save',exact:true}).waitFor();
 await popup.getByRole('button',{name:'Settings',exact:true}).waitFor();
 assert.equal(await keyDraft.inputValue(),'unsaved draft');
 await keyDraft.fill('');
 const cfg=await rpc(options,'CR_GET_SETTINGS');
 assert.deepEqual([cfg.nativeLanguage,cfg.targetLanguage,cfg.uiLocale],['es','en','auto']);
 assert.equal(await polyglot.textContent(),'Auto-detect (polyglot)');
 assert.equal(await worker.evaluate(()=>chrome.action.getTitle({})),'Context Reader: Manage this site');
 const setup=await context.newPage(),receipt=await context.newPage();
 await setup.goto(origin+'/google-setup.html');await receipt.goto(origin+'/oauth-result.html');
 const surfaces=[[options,'Settings'],[library,'Library'],[popup,'On this page'],[card,'Reading card'],[setup,'Google Drive setup'],[receipt,'Sign-in status']];
 for(const [surface,title] of surfaces){
  await surface.locator('html[lang=en]').waitFor();
  await surface.waitForFunction(prefix=>document.title.startsWith(prefix),title);
  // Saved definitions and article text keep their original language inside result rows.
  const controls=await surface.locator('button,summary,nav a,[aria-label],[placeholder]').evaluateAll(nodes=>nodes.map(node=>
   [node.matches('button:not([data-entry],[data-task],[data-jump]),summary:not(.sense-branch summary),nav a')?node.innerText:'',node.title,node.getAttribute('aria-label'),node.getAttribute('placeholder')].join(' ')
  ).filter(text=>/\p{Script=Han}/u.test(text)));
  assert.deepEqual(controls,[],title+' has Chinese interface text');
  if(surface!==setup){
   assert.ok(await surface.locator('[aria-live=polite]').count(),title+' has a live status');
   assert.deepEqual(await surface.evaluate(()=>[...document.querySelectorAll('.icon-button,[aria-controls],[role=tab]')].filter(el=>
    el.classList.contains('icon-button')&&!el.getAttribute('aria-label')?.trim()||
    el.hasAttribute('aria-controls')&&!document.getElementById(el.getAttribute('aria-controls'))||
    el.getAttribute('role')==='tab'&&(!el.closest('[role=tablist]')||document.getElementById(el.getAttribute('aria-controls'))?.getAttribute('role')!=='tabpanel')
   ).map(el=>el.id||el.className)),[],title+' has an unnamed icon or broken control relationship');
  }
 }
 await settleCard(card);await assertFit(card,'English selection');await screen(page,'reading-selection-en.png',{card:true});
 await closeCard();
 await options.locator('#settings-form').scrollIntoViewIfNeeded();
 await screen(options,'settings-en.png',{fullPage:true});
 await screen(library,'library-en.png');
 await screen(popup,'toolbar-en.png');
 const targetOptions=options.locator('[name=targetLanguage]');
 await targetOptions.selectOption('auto');
 await until(async()=>(await rpc(options,'CR_GET_SETTINGS')).targetLanguage==='auto','save polyglot reading mode');
 await options.reload();
 assert.equal(await targetOptions.inputValue(),'auto');
 assert.equal(await polyglot.textContent(),'Auto-detect (polyglot)');
 await library.locator('#sort').selectOption('alphabetical');
 assert.equal(await library.locator('#language option[value=auto]').count(),0);
 pass('polyglot reading persists in English settings and the library sorts by concrete languages only');
 const invalidBackup={version:2,entries:[{id:'bad',canonical:'bad',targetLanguage:'en',components:[{word:'x'}]}],contexts:[],snippets:[]};
 const beforeImport=(await rpc(options,'CR_SNAPSHOT')).entries.map(entry=>entry.id);
 await chooseBackup({name:'invalid.json',mimeType:'application/json',buffer:Buffer.from(JSON.stringify(invalidBackup))});
 await library.getByRole('dialog',{name:'Import backup'}).getByRole('button',{name:'Import',exact:true}).click();
 const importFailure=library.getByRole('dialog',{name:'Import failed'});
 await importFailure.waitFor();
 assert.equal(await importFailure.locator('#confirm-copy').textContent(),'Invalid word breakdown. Local data is unchanged.');
 await screen(library,'library-import-error-en.png');
 await importFailure.getByRole('button',{name:'Got it'}).click();
 assert.deepEqual((await rpc(options,'CR_SNAPSHOT')).entries.map(entry=>entry.id),beforeImport);
 pass('invalid word breakdowns in local backups show an English import error and leave the library intact');
 const importButton=library.locator('#import'),dialog=library.getByRole('dialog',{name:'Import into library'});
 const wordsTab=dialog.locator('#words-tab[aria-selected=true]:focus'),backupTab=dialog.locator('#backup-tab[aria-selected=true]:focus');
 const seedInput=dialog.locator('#seed-text'),seedResult=dialog.locator('#seed-status[role=status][aria-live=polite]');
 await importButton.press('Enter');
 await wordsTab.waitFor();
 assert.equal(await dialog.getAttribute('aria-modal'),'true');
 assert.deepEqual(await dialog.locator('select').evaluateAll(nodes=>nodes.map(el=>el.value)),['en','active']);
 await library.keyboard.press('Shift+Tab');
 await dialog.locator('#seed-import:focus-visible').waitFor();
 assert.deepEqual(await dialog.locator('#seed-import').evaluate(el=>[getComputedStyle(el).outlineWidth,getComputedStyle(el).outlineStyle]),['2px','solid']);
 await library.keyboard.press('Tab');
 await wordsTab.waitFor();
 await wordsTab.press('End');
 await backupTab.waitFor();
 await dialog.locator('#backup-panel').waitFor({state:'visible'});
 await backupTab.press('Home');
 await wordsTab.waitFor();
 await seedInput.waitFor({state:'visible'});
 await screen(library,'library-seeds-en.png');
 await seedInput.fill('tacitly\n'.repeat(120));
 await dialog.locator('#seed-import').click();await seedResult.filter({hasText:'Added: 0. Merged: 120. Missing meanings filled: 0.'}).waitFor();
 assert.deepEqual((await rpc(options,'CR_SNAPSHOT')).entries.map(entry=>entry.id),beforeImport);
 await seedInput.fill('hypotheses\n- tacitly: should not replace an edit');
 await dialog.locator('#seed-import').click();await seedResult.filter({hasText:'Added: 1. Merged: 1. Missing meanings filled: 0.'}).waitFor();
 const notes=join(out,'notes.tsv');
 const chooseNotes=async()=>{
  const [files]=await Promise.all([library.waitForEvent('filechooser'),dialog.locator('#choose-seeds').click()]);
  await files.setFiles(notes);
 };
 await writeFile(notes,'');await truncate(notes,25*1024*1024+1);await chooseNotes();
 await seedResult.filter({hasText:'25 MB or less'}).waitFor();
 assert.equal(await dialog.locator('#seed-file').inputValue(),'');
 const repeated='hypotheses\thipótesis\tThe hypotheses must be tested against observations before the result can be interpreted as evidence for the proposed explanation.\n';
 await writeFile(notes,'#separator:tab\n'+repeated.repeat(15000)+'signal\tseñal\tA clear signal.');
 await chooseNotes();await seedResult.filter({hasText:'Selected notes.tsv'}).waitFor();
 assert.equal(await seedInput.inputValue(),'','file content stays out of the editable DOM');
 await screen(library,'library-seeds-file-en.png');
 await seedInput.fill('tacitly');
 assert.equal(await dialog.locator('#seed-file').inputValue(),'','typing replaces the selected file');
 await chooseNotes();await seedResult.filter({hasText:'Selected notes.tsv'}).waitFor();
 await dialog.locator('#seed-stage').selectOption('dimmed');
 await dialog.locator('#seed-import').click();await seedResult.filter({hasText:'Added: 1. Merged: 15000. Missing meanings filled: 1.'}).waitFor();
 const seeded=await rpc(options,'CR_SNAPSHOT'),seed=seeded.entries.find(item=>item.canonical==='hypotheses');
 assert.deepEqual([seed.stage,seed.contextCount,seed.baseMeanings],['active',0,['hipótesis']]);
 assert.equal(seeded.entries.find(item=>item.canonical==='signal').stage,'dimmed');
 await library.setViewportSize({width:320,height:760});await assertFit(library,'320px import');
 assert.ok(await dialog.evaluate(el=>el.scrollHeight<=el.clientHeight+1),'the result and actions fit together at 320 × 760');
 await screen(library,'library-seeds-en-320.png');
 await library.keyboard.press('Escape');await library.locator('#import:focus').waitFor();
 await page.bringToFront();
 await page.waitForFunction(()=>[...CSS.highlights.get('context-reader-known')||[]].some(range=>range.toString()==='hypotheses'));
 card=await hover('hypotheses');
 await card.locator('.seed-hint').filter({hasText:'Explain here'}).waitFor();
 await card.getByRole('button',{name:'Explain here',exact:true}).waitFor();await settleCard(card);
 await screen(page,'reading-seed-en.png',{card:true});await closeCard();
 assert.equal(modelCalls,savedBefore);
 pass('keyboard-trapped import, duplicate paste, oversized file retry, large Anki file and seed hover work without inference');
 for(const width of widths){
  await options.setViewportSize({width,height:900});await assertFit(options,'English settings '+width);
  await library.setViewportSize({width,height:900});await assertFit(library,'English library '+width);
 }
 await rpc(options,'CR_IMPORT',{version:2,entries:[
  {id:'book-ar',canonical:'كتاب',targetLanguage:'ar',nativeLanguage:'es',baseMeanings:['libro'],reading:'kitaab',readingKind:'romanization'},
 ],contexts:[],snippets:[]});
 await library.locator('[data-entry-filter=all]').click();await library.locator('#language').selectOption('ar');
 await rows.filter({hasText:'كتاب'}).click();
 const arabic=library.locator('.term-title[dir=rtl] bdi[lang=ar]');
 await arabic.waitFor();
 assert.deepEqual(await arabic.evaluate(word=>[getComputedStyle(word).direction,getComputedStyle(word).unicodeBidi,getComputedStyle(word.closest('.term-heading')).direction]),['rtl','isolate','ltr']);
 await screen(library,'library-ar-en.png');
 await languageOptions.selectOption('zh-CN');
 await library.locator('html[lang="zh-CN"]').waitFor();await options.getByRole('navigation',{name:'设置分节'}).waitFor();
 assert.equal(await arabic.textContent(),'كتاب');
 await options.locator('[name=nativeLanguage]').selectOption('zh-CN');
 await languageOptions.selectOption('en');
 await library.locator('html[lang=en]').waitFor();
 await languageOptions.selectOption('auto');
 await library.locator('html[lang="zh-CN"]').waitFor();
 assert.equal(await options.locator('[name=nativeLanguage]').inputValue(),'zh-CN');
 assert.equal(modelCalls,savedBefore);
 pass('automatic and pinned UI languages update open settings, cards, toolbar, library and standalone pages without losing drafts, changing text direction or calling a model');
 await library.setViewportSize({width:1280,height:900});
 await library.locator('#view-entries').press('ArrowDown');
 await library.locator('#view-snippets[aria-selected=true]:focus').waitFor();
 assert.equal(await library.locator('#collection').getAttribute('aria-labelledby'),'view-snippets');
 await library.locator('#view-snippets').press('Home');
 await library.locator('#view-entries[aria-selected=true]:focus').waitFor();
 await targetOptions.selectOption('ja');
 await until(async()=>(await rpc(options,'CR_READING_LOCALE')).targetLanguage==='ja','Japanese reading mode');
 await importButton.press('Enter');await library.getByRole('dialog',{name:'导入知识库'}).waitFor();
 assert.equal(await library.locator('#seed-language').inputValue(),'ja');
 await library.locator('#seed-text').fill('- 図書館: 图书馆');
 await library.locator('#seed-import').click();await library.locator('#seed-status').filter({hasText:'新增 1 条，合并 0 条'}).waitFor();
 await screen(library,'library-seeds-zh.png');await library.keyboard.press('Escape');
 await targetOptions.selectOption('en');await page.bringToFront();
 await page.waitForFunction(()=>[...CSS.highlights.get('context-reader-known')||[]].some(range=>range.toString()==='hypotheses'));
 card=await hover('hypotheses');await card.locator('.seed-hint').filter({hasText:'首个真实语境'}).waitFor();await settleCard(card);
 assert.equal(modelCalls,savedBefore);
 await card.getByRole('button',{name:'解释此处',exact:true}).click();
 await until(async()=>(await rpc(options,'CR_SNAPSHOT')).contexts.some(c=>c.entryId===seed.id&&c.source.url.startsWith(site)),'first real seed context');
 card=await hover('hypotheses');await card.locator('#reveal').click();
 await card.locator('.current-context').waitFor();assert.equal(await card.locator('.seed-hint').count(),0);
 await closeCard();
 assert.ok(modelCalls>savedBefore);
 pass('vertical tabs, Chinese import with current concrete language, and explicit first-context capture retain the original seed identity');
 await options.locator('#forget').click();await options.locator('#status').filter({hasText:'已移除 API Key'}).waitFor();assert.equal((await rpc(options,'CR_GET_SETTINGS')).hasApiKey,false);assert.equal(await options.locator('[name=apiKey]').getAttribute('placeholder'),'填写 API Key');pass('removing the API key updates stored state and the visible field immediately');assert.equal(await worker.evaluate(()=>globalThis.__auditUnexpected),0);assert.equal(report.errors.length,0);report.modelFixtureCalls=modelCalls;report.passed=true;pass('keyboard focus, reduced motion, four-size typography and absence of real service calls are verified');
}catch(error){report.passed=false;report.failure=error.stack;report.tasks=await rpc(options,'CR_TASK_LIST').catch(()=>[]);console.error(error.stack);for(const [name,p] of [['options',options],['library',library],['article',page]])if(p)await p.screenshot({path:join(out,'failure-'+name+'.png'),fullPage:true}).catch(()=>{});process.exitCode=1;}
finally{await writeFile(join(out,'report.json'),JSON.stringify(report,null,2));console.log('REPORT '+out);await context.close();await new Promise(r=>server.close(r));}

import {chromium} from 'playwright';
import {readFile,writeFile,mkdir,cp} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import http from 'node:http';import assert from 'node:assert/strict';
import {extensionId} from '../src/shared/extension-id.mjs';
import {locateOccurrence} from '../src/shared/core.mjs';
import {markTypes,markPalette} from '../src/shared/marks.mjs';
import {clickCardControl} from './card-pointer.mjs';
const out=resolve('test-results/marks-'+Date.now()),extension=join(out,'extension');await mkdir(out,{recursive:true});await cp('dist',extension,{recursive:true});
const manifest=JSON.parse(await readFile(join(extension,'manifest.json'),'utf8')),origin='chrome-extension://'+extensionId(manifest.key);
const report={realBrowser:true,realX:false,realLlm:false,checks:[],screenshots:[],errors:[]},pass=name=>{report.checks.push(name);console.log('PASS '+name);};let calls=0,jackCalls=0;
const article='<!doctype html><meta charset="utf-8"><title>Reading marks</title><style>body{margin:0;background:#fafafa;color:#242424;font:24px/1.9 Georgia}main{max-width:800px;margin:50px auto;padding:24px}article{margin:24px 0}h1{font-size:36px}a{color:#ed7d00;text-decoration:underline}.hidden{display:none}</style><nav>agnostic</nav><main><article id="first"><h1>A reading note</h1><p>Skills can be honed.</p></article><article><p id="compound">This method is domain-<em>agnostic</em> and works across fields.</p><p id="split">An ag<span>nos</span>tic reader asks questions.</p><p><a id="linked" href="#linked-result">A saved agnostic expression is still a working link.</a></p><p id="excluded"><code>agnostic</code><span contenteditable>agnostic</span><button>agnostic</button></p><p id="hidden" class="hidden">A hidden agnostic expression.</p></article><article><p id="prior"><a id="prior-link" href="#prior-result">prior</a> and prior</p><p id="sentence">An agnostic method can still be useful. An agnostic method can still be useful.</p><p id="boundary">It was fouled <span>up</span> yesterday. Another fouled up event.</p><p id="uncertain">Check jack-alls before possible data loss.</p><div id="multi"><p>Read this first paragraph carefully.</p><p>Then consider this second paragraph.</p></div></article></main>';
const feed='<!doctype html><meta charset="utf-8"><title>Virtual feed fixture</title><style>body{margin:0;background:#fff;color:#171717;font:22px/1.7 system-ui}main{max-width:650px;margin:auto}article{padding:20px;border-bottom:1px solid #ddd}</style><main><article><div>Unrelated first post.</div></article></main><div id="counter" aria-hidden="true"></div>';
const overlapSentence='This change will start rolling out tomorrow.',overlapTail='Also rolling out of control.';
const layeredArticle=`<!doctype html><html lang="en"><meta charset="utf-8"><title>Release note</title>
<style>body{margin:0;background:#fafafa;color:#242424;font:24px/1.8 Georgia}main{max-width:800px;margin:64px auto;padding:24px}h1{font-size:36px}</style>
<main><article><h1>Release note</h1><p id="overlap-text">This change will start rolling <span>out</span> tomorrow. Also <span>rolling</span> out of control.</p></article></main>`;
const server=http.createServer(async(req,res)=>{if(req.method==='GET'){res.writeHead(200,{'Content-Type':'text/html;charset=utf-8'});res.end(req.url==='/feed'?feed:req.url==='/layered'?layeredArticle:article);return;}let body='';for await(const part of req)body+=part;const input=JSON.parse(body),learn=input.text?.format?.type==='json_object',payload=JSON.parse(input.input.slice(input.input.indexOf('{')));calls++;const selected=payload.selected||'',surface=['fouled','up'].includes(selected)?'fouled up':selected,canonical=surface==='fouled up'?'foul up':selected==='jack-alls'?(++jackCalls===1?'jack-all':'jack'):selected==='doomed'?'doom':selected==='designed to'?'design':selected;
const expression={canonical,surface,kind:surface.includes(' ')?'phrase':'word',ipaUK:selected==='agnostic'?'/æɡˈnɒstɪk/':selected==='doomed'?'/duːm/':'',ipaUS:selected==='agnostic'?'/æɡˈnɑːstɪk/':selected==='doomed'?'/dum/':'',partOfSpeech:['doomed','designed to','design'].includes(selected)?'动词':'形容词',baseMeanings:selected==='doomed'?['使注定失败','使陷入不可挽回的境地']:['合成测试释义'],meaning:'合成测试语境义',note:'这是合成服务返回的说明。'};
const data=learn?{usage:'合成用法',memory:'合成记忆',etymology:'',etymologySource:'',examples:[{english:'The approach is domain-agnostic.',chinese:'该方法不依赖具体领域。'},{english:'The tool is platform-agnostic.',chinese:'这个工具不依赖具体平台。'}]}:{
 ...(input.text?.format?.schema?.required.includes('detectedTargetLanguage')?{detectedTargetLanguage:'en'}:{}),
 kind:payload.kind,expression:payload.kind==='passage'?{...expression,canonical:'',surface:'',kind:'phrase'}:expression,meaning:{doomed:'照这样下去，我们就完了。','designed to':'特意做成这样，以便达到目的。',design:'这里指设计方案。'}[selected]||'这里是保存的语境解释。',
 explanation:selected==='doomed'?'doomed 在这里指结局已很难挽回。':'结合完整原文理解。',uncertainty:selected==='jack-alls'?'非常规复合表达，所给语境不足以确定含义。':'',candidates:[]};res.writeHead(200,{'Content-Type':'text/event-stream'});res.end('data: '+JSON.stringify({type:'response.output_text.delta',delta:JSON.stringify(data)})+'\n\ndata: '+JSON.stringify({type:'response.completed',response:{usage:{input_tokens:1,output_tokens:1}}})+'\n\n');});await new Promise(r=>server.listen(0,'127.0.0.1',r));const site='http://127.0.0.1:'+server.address().port;
const context=await chromium.launchPersistentContext(join(out,'profile'),{channel:'chromium',headless:true,ignoreDefaultArgs:['--disable-extensions'],viewport:{width:1280,height:900},args:['--accept-lang=zh-CN','--load-extension='+extension,'--disable-extensions-except='+extension]});
context.on('page',p=>p.on('pageerror',e=>report.errors.push(e.message)));
const rpc=(page,type,payload={})=>page.evaluate(async({type,payload})=>{const r=await chrome.runtime.sendMessage({type,payload});if(!r?.ok)throw new Error(r?.error||'No response');return r.data;},{type,payload});
const isCardFrame=frame=>!frame.isDetached()&&frame.url().startsWith(origin+'/card.html');
async function waitCardFrame(page,timeoutMs=5000){
 const deadline=performance.now()+timeoutMs;
 await page.locator('#context-reader-host').waitFor({state:'attached',timeout:timeoutMs});
 // The host can attach while the iframe is still about:blank. Recheck after
 // each matching navigation in case that frame detached before we resumed.
 for(;;){
  const frame=page.frames().find(isCardFrame);
  if(frame)return frame;
  const remaining=Math.ceil(deadline-performance.now());
  if(remaining<=0)throw new Error('Card iframe did not navigate to '+origin+'/card.html');
  await page.waitForEvent('framenavigated',{predicate:isCardFrame,timeout:remaining});
 }
}
async function settleFrame(page,frame){await frame.locator('.loading-text').waitFor({state:'detached'});await frame.evaluate(()=>document.fonts.ready);await page.locator('#context-reader-host').evaluate(async host=>{let last='',stable=0;for(let i=0;i<120;i++){await new Promise(requestAnimationFrame);const r=host.getBoundingClientRect(),next=[r.x,r.y,r.width,r.height].join(',');stable=next===last?stable+1:0;last=next;if(stable>=6)return;}throw new Error('Parent card geometry did not settle');});}
async function clickFrameControl(page,frame,selector){
 const control=frame.locator(selector),record=async phase=>{const owner=await frame.frameElement();(report.pointerGeometry||=[]).push({selector,phase,parent:await page.evaluate(()=>({scrollY,viewport:{height:innerHeight,pageTop:visualViewport?.pageTop},host:document.querySelector('#context-reader-host').getBoundingClientRect().toJSON()})),iframe:await owner.evaluate(e=>e.getBoundingClientRect().toJSON()),box:await control.boundingBox(),inside:await control.evaluate(e=>{const rect=e.getBoundingClientRect(),hit=document.elementFromPoint(rect.left+rect.width/2,rect.top+rect.height/2),content=document.querySelector('.card-content');return {rect:rect.toJSON(),scrollY,rootScrollTop:document.documentElement.scrollTop,bodyScrollTop:document.body.scrollTop,contentScrollTop:content?.scrollTop,hit:hit?.outerHTML};})});};
 // Complete the cross-frame scroll before settling and delivering the pointer.
 await record('before-scroll');
 // A completed learning task can replace the result markup before input.
 // Re-resolve only a detached scroll target; real action failures still fail.
 for(let attempt=0;;attempt++){try{await control.scrollIntoViewIfNeeded();break;}catch(error){if(attempt>=4||!error.message.includes('Element is not attached to the DOM'))throw error;await control.waitFor({state:'visible'});}}
 await settleFrame(page,frame);await record('after-scroll-and-settle');await clickCardControl(page,frame,selector);
}
const marked=()=>[...CSS.highlights.get('context-reader-known')||[]].map(r=>({text:r.toString(),parent:r.commonAncestorContainer.nodeType===3?r.commonAncestorContainer.parentElement.id:r.commonAncestorContainer.id}));
const kinds=Object.keys(markTypes);
const cssRgb=hex=>'rgb('+hex.slice(1).match(/../gu).map(channel=>parseInt(channel,16)).join(', ')+')';
const luminance=value=>{
 const [r,g,b]=value.match(/[\d.]+/gu).slice(0,3).map(v=>{v=Number(v)/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4;});
 return .2126*r+.7152*g+.0722*b;
};
function assertAA({foreground,background},label){
 const [high,low]=[luminance(foreground),luminance(background)].sort((a,b)=>b-a);
 assert.ok((high+.05)/(low+.05)>=4.5,`${label} fails AA: ${foreground} on ${background}`);
}
async function pagePalette(page,dark){
 const expected=cssRgb(markPalette('known',dark).background);
 await page.waitForFunction(value=>getComputedStyle(document.body,'::highlight(context-reader-known)').backgroundColor===value,expected);
 const styles=await page.evaluate(kinds=>Object.fromEntries(kinds.map(kind=>{
  const s=getComputedStyle(document.body,`::highlight(context-reader-${kind})`);
  return [kind,{foreground:s.color,background:s.backgroundColor}];
 })),kinds);
 for(const [kind,style] of Object.entries(styles))assertAA(style,`${dark?'dark':'light'} page ${kind}`);
 assert.notEqual(styles.known.background,styles.phrase.background);
 return styles;
}
async function verifyLayeredReading(library){
 const source={url:site+'/layered',title:'Release note'},text=overlapSentence+' '+overlapTail;
 await rpc(library,'CR_IMPORT',{version:1,entries:[
  {canonical:'roll out',aliases:['rolling out'],kind:'phrase',baseMeanings:['推出']},
  {canonical:'out',kind:'word',baseMeanings:['向外']},
  {canonical:'out of',kind:'phrase',baseMeanings:['超出']},
 ],contexts:[],snippets:[{hash:'layered-fixture',text:overlapSentence,context:text,sentence:overlapSentence,before:'',after:overlapTail,meaning:'这项改动将于明天开始推出。',source}]});
 const page=await context.newPage();
 await page.setViewportSize({width:1000,height:750});
 await page.goto(source.url);
 await page.waitForFunction(()=>CSS.highlights.get('context-reader-overlap')?.size===2&&CSS.highlights.get('context-reader-passage')?.size===1);
 const painted=await page.evaluate(kinds=>Object.fromEntries(kinds.map(kind=>{
  const highlight=CSS.highlights.get('context-reader-'+kind);
  return [kind,{priority:highlight.priority,texts:[...highlight].map(range=>range.toString())}];
 })),kinds);
 assert.deepEqual(kinds.map(kind=>painted[kind].priority),[0,1,2,3,4,5,6,6]);
 assert.deepEqual(painted.overlap.texts,['out','out']);
 assert.deepEqual(painted.phrase.texts,['rolling out','rolling out','out of']);
 assert.deepEqual(painted.known.texts,['rolling out','out','rolling out','out of','out']);
 assert.deepEqual(painted.passage.texts,[overlapSentence]);
 pass('eight paint priorities preserve both lexical registries and merge only the exact two lexical overlap intersections');

 const callsBefore=calls;
 async function point(needle,occurrence=0,edge=false){
  return page.locator('#overlap-text').evaluate((el,{needle,occurrence,edge})=>{
   const full=el.textContent;let at=-1;
   for(let i=0;i<=occurrence;i++)at=full.indexOf(needle,at+1);
   const r=document.createRange(),walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT);
   let offset=0,node;
   while(node=walker.nextNode()){
    const end=offset+node.length;
    if(at>=offset&&at<end){r.setStart(node,at-offset);r.setEnd(node,at-offset+needle.length);break;}
    offset=end;
   }
   const rect=r.getClientRects()[0];
   return {x:rect.x+rect.width/2,y:edge?rect.bottom-2:rect.y+rect.height/2};
  },{needle,occurrence,edge});
 }
 async function hover(needle,occurrence=0){
  const {x,y}=await point(needle,occurrence);
  await page.mouse.move(x,y);
  const frame=await waitCardFrame(page);await frame.locator('#close').waitFor();
  return frame;
 }
 async function close(frame){
  await clickFrameControl(page,frame,'#close');
  await page.locator('#context-reader-host').waitFor({state:'detached'});await page.mouse.move(2,2);
 }
 const pills=frame=>frame.locator('.layer-pill');
 const labels=frame=>pills(frame).evaluateAll(nodes=>nodes.map(p=>[p.querySelector('.layer-kind').textContent,p.querySelector('.layer-label').textContent]));
 const shot=async frame=>{
  await settleFrame(page,frame);
  const theme=await frame.locator('html').getAttribute('data-theme'),name=`layered-overlap-${theme}.png`;
  await page.screenshot({path:join(out,name)});report.screenshots.push(name);
 };
 await library.evaluate(()=>chrome.storage.local.set({appearance:'light'}));
 let frame=await hover('out');
 await frame.getByRole('heading',{name:'out',exact:true}).waitFor();
 assert.deepEqual((await labels(frame)).slice(0,2),[['单词','out'],['短语','roll out']]);
 const [passageBadge,passageLabel]=(await labels(frame))[2];
 assert.equal(passageBadge,'句段');assert.ok(overlapSentence.startsWith(passageLabel.replace(/…$/u,'')));
 assert.equal(await frame.locator('.card-header + .layer-switcher + .card-content').count(),1);
 await shot(frame);
 const frameUrl=frame.url();
 await pills(frame).nth(1).click();
 await frame.getByRole('heading',{name:'roll out',exact:true}).waitFor();
 assert.equal(await pills(frame).nth(1).getAttribute('aria-pressed'),'true');
 assert.equal(await frame.evaluate(()=>document.activeElement.dataset.layer),'1');
 await pills(frame).nth(2).click();
 await frame.getByRole('heading',{name:'这段在说什么'}).waitFor();
 assert.equal(await frame.locator('blockquote').innerText(),overlapSentence);
 assert.equal(await pills(frame).nth(2).getAttribute('aria-pressed'),'true');
 assert.equal(frame.url(),frameUrl);
 assert.equal(calls,callsBefore);
 await page.mouse.move(2,2);await page.waitForTimeout(240);
 assert.equal(await page.locator('#context-reader-host').count(),1,'switching layers pins the original iframe');
 await close(frame);
 pass('out opens first; phrase and passage switches reuse the iframe, keep focus, and make zero model requests');

 await page.setViewportSize({width:1000,height:650});
 frame=await hover('rolling');
 await frame.getByRole('heading',{name:'roll out',exact:true}).waitFor();
 assert.deepEqual(await labels(frame),[['短语','roll out'],['单词','out'],[passageBadge,passageLabel]]);
 // Briefly cross the nested word en route to the card; the neighbor should not take over.
 await settleFrame(page,frame);
 const cross=await point('out',0,true),host=await page.locator('#context-reader-host').boundingBox();
 assert.ok(host.y>cross.y&&host.y+host.height<=650,'the tall card fits below the anchor instead of covering the overlap');
 await page.mouse.move(cross.x,cross.y);await page.waitForTimeout(110);
 assert.equal(frame.isDetached(),false);
 await page.mouse.move(host.x+host.width/2,host.y+16);
 await page.waitForTimeout(100);
 assert.equal(frame.isDetached(),false,'entering the iframe cancels the pending hover switch');
 await frame.getByRole('heading',{name:'roll out',exact:true}).waitFor();
 await close(frame);
 frame=await hover('rolling');
 await frame.getByRole('heading',{name:'roll out',exact:true}).waitFor();
 const wordPoint=await point('out');
 await Promise.all([
  page.waitForEvent('framenavigated',{predicate:f=>isCardFrame(f)&&f!==frame,timeout:15000}),
  page.mouse.move(wordPoint.x,wordPoint.y),
 ]);
 frame=await waitCardFrame(page);await frame.getByRole('heading',{name:'out',exact:true}).waitFor();
 assert.equal(await pills(frame).first().getAttribute('aria-pressed'),'true');
 await close(frame);
 frame=await hover('change');
 await frame.getByRole('heading',{name:'这段在说什么'}).waitFor();
 assert.equal(await pills(frame).count(),0,'a passage alone does not search for unrelated lexical marks');
 await close(frame);
 pass('hovering rolling exposes its out companion, a direct out hit becomes active, and the pointer corridor preserves the card on approach');

 await page.setViewportSize({width:1000,height:750});
 // Change only the reading surface while the browser prefers light and body is still light.
 await page.emulateMedia({colorScheme:'light'});
 await page.locator('main').evaluate(el=>el.style.backgroundColor='color(srgb .063 .067 .071 / .8)');
 await pagePalette(page,true);
 await page.locator('main').evaluate(el=>el.style.backgroundColor='color(srgb .063 .067 .071 / .19)');
 await pagePalette(page,false);
 await page.locator('main').evaluate(el=>el.style.backgroundColor='color(srgb .063 .067 .071 / .8)');
 await pagePalette(page,true);
 await page.evaluate(()=>{
  window.originalHighlightStyles=document.querySelector('style[data-context-reader="highlights"]').firstChild;
  document.body.style.cssText='background:#101112;color:#ecebea';
  document.querySelector('main').style.backgroundColor='transparent';
 });
 await library.evaluate(()=>chrome.storage.local.set({appearance:'dark'}));
 frame=await hover('out',1);
 await frame.locator('html.dark').waitFor();
 await frame.getByRole('heading',{name:'out',exact:true}).waitFor();
 assert.deepEqual(await labels(frame),[['单词','out'],['短语','out of'],['短语','roll out']]);
 await shot(frame);
 assert.equal(await page.evaluate(()=>document.querySelector('style[data-context-reader="highlights"]').firstChild===window.originalHighlightStyles),true,
  'an appearance change or same-polarity rescan must not rewrite highlight styles');
 await close(frame);
 frame=await hover('rolling',1);
 await frame.getByRole('heading',{name:'roll out',exact:true}).waitFor();
 assert.deepEqual(await labels(frame),[['短语','roll out'],['单词','out'],['短语','out of']]);
 await close(frame);
 await page.evaluate(()=>{document.body.style.backgroundColor='transparent';document.documentElement.style.backgroundColor='transparent';});
 await pagePalette(page,true);
 await page.evaluate(()=>document.body.style.color='#242424');
 await pagePalette(page,false);
 // An ink format the luminance parser cannot read leaves the OS as the fallback.
 await page.evaluate(()=>document.body.style.color='oklch(25% 0 0)');
 await page.emulateMedia({colorScheme:'dark'});
 await pagePalette(page,true);
 assert.equal(calls,callsBefore);
 pass('crossing phrases join the second stack, and real surface, transparent ink, and system fallback drive the page palette independently');
 await library.evaluate(()=>chrome.storage.local.set({appearance:'light'}));
 await page.close();
}
async function verifyXReading(library){
 const status='https://x.com/alice/status/1234567890',home='https://x.com/home';
 const second='The sinuous coastline made the final leg memorable.';
 const original='The train slowed at dawn. '+second+' We waited for the tide.';
 const passage='The sinuous coastline made the final leg';
 const post=(id,text,url)=>`<article data-testid="tweet"><div data-testid="User-Name">agnostic <a href="${url}"><time>2h</time></a></div><div data-testid="tweetText"><span id="${id}">${text}</span><span data-testid="tweet-text-show-more-link"> Show more agnostic</span></div><div data-testid="like">agnostic likes</div></article>`;
 const preview=post('x-text',original,status+'?utm_source=timeline');
 const detail=`<article data-testid="tweet"><header>Different author layout</header><section><div data-testid="tweetText"><span id="x-text">${original}</span></div></section><time>10:30 AM</time><div data-testid="retweet">agnostic</div></article>`;
 await context.route('https://x.com/**',route=>route.fulfill({status:200,contentType:'text/html;charset=utf-8',body:`<!doctype html><meta charset="utf-8"><title>X reading fixture</title><style>body{margin:0;min-height:1200px;font:22px/1.6 Georgia;color:#e2e2e2;background:#101112}main{max-width:800px;margin:50px auto}article{padding:20px 0}a{color:inherit} [data-testid="User-Name"],[data-testid="like"],[data-testid="retweet"]{font-size:14px}</style><main>${preview}</main><div data-testid="sidebarColumn"><p id="x-sidebar">What's happening: agnostic</p></div>`}));
 const x=await context.newPage();
 await x.emulateMedia({colorScheme:'dark'});await library.evaluate(()=>chrome.storage.local.set({appearance:'system'}));
 await x.addInitScript(extensionOrigin=>{
  if(location.origin===extensionOrigin&&location.pathname==='/card.html'){
   window.cardMessages=[];window.cardReads=[];
   const connect=chrome.runtime.connect.bind(chrome.runtime);
   chrome.runtime.connect=(...args)=>{
    const port=connect(...args);
    return {onMessage:port.onMessage,onDisconnect:port.onDisconnect,postMessage(message){
     if(message.id)cardReads.push(message.type);
     port.postMessage(message);
    }};
   };
   const first=new MutationObserver(()=>{
    if(!document.querySelector('.term-title'))return;
    window.cardFirstMarkup={title:document.querySelector('.term-title').textContent,base:!!document.querySelector('.base-meaning'),
     context:!!document.querySelector('.current-context .context-meaning'),loading:!!document.querySelector('.loading-text'),theme:document.documentElement.dataset.theme};
    first.disconnect();
   });
   first.observe(document,{subtree:true,childList:true});
   window.addEventListener('message',event=>{const data=event.data;if(event.source===parent&&event.isTrusted&&data?.nonce===location.hash.slice(1)&&['cr-init','cr-layer','cr-data'].includes(data.type))cardMessages.push(data);});
  }else if(location.hostname==='x.com'){
   window.hoverTiming={};const now=()=>performance.timeOrigin+performance.now();
   document.addEventListener('pointermove',event=>{if(event.isTrusted)hoverTiming.pointerAt=now();},true);
   let host;new MutationObserver(()=>{const next=document.getElementById('context-reader-host');if(next&&next!==host)hoverTiming.mountAt=now();host=next;}).observe(document,{subtree:true,childList:true});
  }
 },origin);
 const cdp=await context.newCDPSession(x),worlds=[];
 cdp.on('Runtime.executionContextCreated',({context:world})=>{if(world.auxData?.type==='isolated')worlds.push(world.id);});
 await cdp.send('Runtime.enable');await x.goto(home);await x.waitForFunction(()=>CSS.highlights.has('context-reader-known'));
 let extensionWorld;
 for(const contextId of worlds){
  const {result}=await cdp.send('Runtime.evaluate',{contextId,expression:`window.__contextReaderController===true && chrome.runtime.id===${JSON.stringify(origin.slice('chrome-extension://'.length))}`}).catch(()=>({}));
  if(result?.value===true){extensionWorld=contextId;break;}
 }
 assert.ok(extensionWorld,'the production content script must run in the isolated extension world');
 async function inspect(fn){
  const result=await cdp.send('Runtime.evaluate',{contextId:extensionWorld,expression:`(${fn})()`,returnByValue:true,awaitPromise:true});
  assert.equal(result.exceptionDetails,undefined,JSON.stringify(result.exceptionDetails));return result.result.value;
 }
 // Measure the real runtime RPCs without replacing the service worker or card.
 await inspect(()=>{
  const send=chrome.runtime.sendMessage.bind(chrome.runtime),watched=new Set(['CR_GET_INDEX','CR_PAGE_TASKS','CR_PAGE_PASSAGES','CR_TASK_ANCHORS','CR_CARD_LOAD']);
  const probe=window.readProbe={records:[],gate:null,hold(){this.gate=new Promise(resolve=>this.release=resolve);},resume(){this.release();this.gate=null;}};
  chrome.runtime.sendMessage=async(message,...args)=>{
   if(!watched.has(message.type))return send(message,...args);
   const {type,payload}=message;
   const record={type,payload,at:performance.timeOrigin+performance.now(),mounted:!!document.getElementById('context-reader-host')};
   probe.records.push(record);
   const gate=type==='CR_CARD_LOAD'&&payload.mode==='known'?probe.gate:null;
   const result=await send(message,...args);if(gate)await gate;
   record.settled=true;return result;
  };
 });
 const reads=()=>inspect(()=>readProbe.records),init=frame=>frame.evaluate(()=>cardMessages.find(message=>message.type==='cr-init'));
 const knownLoads=async()=> (await reads()).filter(r=>r.type==='CR_CARD_LOAD'&&r.payload.mode==='known');
 async function card(){
  const frame=await waitCardFrame(x);
  await frame.locator('#close').waitFor();return frame;
 }
 async function closeX(frame){
  await clickFrameControl(x,frame,'#close');
  await x.locator('#context-reader-host').waitFor({state:'detached'});await x.mouse.move(1,1);await x.evaluate(()=>getSelection().removeAllRanges());
 }
 async function select(text){
  await x.locator('#x-text').evaluate((el,text)=>{
   const n=el.firstChild,at=n.textContent.indexOf(text),range=document.createRange();
   range.setStart(n,at);range.setEnd(n,at+text.length);
   getSelection().removeAllRanges();getSelection().addRange(range);el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));
  },text);
  const frame=await card();await settleFrame(x,frame);return frame;
 }
 async function point(id,text){
  return x.locator('#'+id).evaluate((el,text)=>{
   const n=el.firstChild,at=n.textContent.indexOf(text),range=document.createRange();range.setStart(n,at);range.setEnd(n,at+text.length);
   const r=range.getClientRects()[0];return {x:r.x+r.width/2,y:r.y+r.height/2};
  },text);
 }
 async function hover(text,id='x-text'){
  const p=await point(id,text);await x.mouse.move(p.x,p.y);return card();
 }
 const current=frame=>frame.locator('.current-context .context-meaning').waitFor();

 let frame=await select('sinuous');
 const request=(await init(frame)).payload.request;
 assert.equal(request.kind,'term');assert.equal(request.sentence,second);assert.equal(request.context,original);assert.equal(request.source.url,status);assert.equal(request.source.title,'@alice on X');
 await frame.locator('#run').click();
 const deadline=Date.now()+15000;let saved;
 while(Date.now()<deadline){
  const snapshot=await rpc(library,'CR_SNAPSHOT'),entry=snapshot.entries.find(e=>e.canonical==='sinuous');
  if(entry?.learning.status==='ready'){saved=snapshot.contexts.find(c=>c.entryId===entry.id);break;}
  await new Promise(resolve=>setTimeout(resolve,25));
 }
 assert.ok(saved);assert.equal(saved.sentence,second);assert.equal(saved.context,original);assert.equal(saved.source.url,status);
 await x.waitForFunction(()=>[...CSS.highlights.get('context-reader-known')||[]].map(r=>r.toString()).join()==='sinuous');
 await closeX(frame);pass('X preview saves the canonical status and second sentence, excluding chrome and the right sidebar from reading');

 frame=await select(passage);
 assert.equal((await init(frame)).payload.request.kind,'passage','seven words without punctuation are a passage');
 assert.equal(await frame.locator('#run').innerText(),'解析所选句段');
 assert.equal(await frame.locator('#sentence').innerText(),'扩至所在整句');
 await frame.locator('#run').click();
 await x.waitForFunction(()=>CSS.highlights.get('context-reader-passage')?.size===1);
 await frame.getByRole('heading',{name:'这段在说什么'}).waitFor();await closeX(frame);
 const beforeHover=calls;
 frame=await hover('sinuous');await current(frame);await closeX(frame);
 const previewLoads=await knownLoads();assert.equal(previewLoads.length,1);assert.equal(previewLoads[0].settled,true);
 const beforeNavigation=await reads();
 await inspect(()=>readProbe.hold());
 await x.evaluate(detail=>{history.pushState({},'', '/alice/status/1234567890');document.querySelector('main').innerHTML=detail;},detail);
 await x.waitForFunction(()=>CSS.highlights.get('context-reader-passage')?.size===1&&CSS.highlights.get('context-reader-known')?.size===1);
 assert.equal(x.url(),status);
 const navigationReads=(await reads()).slice(beforeNavigation.length);
 assert.ok(navigationReads.some(r=>r.type==='CR_PAGE_TASKS'&&r.payload.urls.includes(status)));
 assert.ok(navigationReads.some(r=>r.type==='CR_PAGE_PASSAGES'&&r.payload.includeOrigin&&r.payload.urls.includes(status)));
 assert.equal(navigationReads.some(r=>r.type==='CR_GET_INDEX'),false);
 assert.equal(await x.evaluate(()=>[...CSS.highlights.get('context-reader-passage')][0].toString()),passage);
 frame=await hover('sinuous');await frame.locator('.base-meaning').waitFor();
 assert.deepEqual(await frame.evaluate(()=>cardFirstMarkup),{title:'sinuous',base:true,context:false,loading:false,theme:'dark'});
 assert.equal((await knownLoads()).length,2,'SPA navigation invalidates the preview card cache for the same canonical key');
 const coldRead=(await knownLoads()).at(-1),coldInit=await init(frame),coldTiming=await x.evaluate(()=>hoverTiming);
 assert.equal(coldRead.mounted,false);assert.equal(coldRead.settled,undefined);assert.ok(coldRead.at<=coldTiming.mountAt);
 assert.equal(coldInit.payload.prefetched,undefined,'iframe receives init even while the read is held');
 assert.deepEqual(coldInit.payload.request, {...request,entryId:coldRead.payload.entryId});
 await x.evaluate(()=>document.addEventListener('keydown',event=>{window.pageKey=event.code;},{once:true}));
 await x.keyboard.press('m');
 assert.equal(await x.evaluate(()=>window.pageKey),'KeyM','an unresolved card must leave shortcuts to the page');
 const frameUrl=new URL(frame.url());assert.equal(frameUrl.searchParams.get('theme'),'dark');assert.equal(frameUrl.hash.slice(1),coldInit.nonce);
 await inspect(()=>readProbe.resume());
 await frame.waitForFunction(()=>cardMessages.some(message=>message.type==='cr-data'));
 await current(frame);
 const late=await frame.evaluate(()=>cardMessages.map(m=>({type:m.type,nonce:m.nonce,id:m.result?.data?.current?.id})));
 assert.deepEqual(late,[{type:'cr-init',nonce:coldInit.nonce,id:undefined},{type:'cr-data',nonce:coldInit.nonce,id:saved.id}]);
 await settleFrame(x,frame);await x.screenshot({path:join(out,'x-detail-hover.png')});report.screenshots.push('x-detail-hover.png');
 await closeX(frame);
 frame=await hover('sinuous');await current(frame);const warmTiming=await x.evaluate(()=>hoverTiming),warmInit=await init(frame);
 assert.equal((await knownLoads()).length,2,'warm opens reuse the resolved read');
 assert.equal(warmInit.payload.prefetched.data.current.id,saved.id);
 assert.equal(await frame.evaluate(()=>cardMessages.length),1);
 assert.deepEqual(await frame.evaluate(()=>cardReads),[],'warm prefetched cards do not even open a duplicate worker RPC');
 assert.deepEqual(await frame.evaluate(()=>cardFirstMarkup),{title:'sinuous',base:true,context:true,loading:false,theme:'dark'});
 assert.equal(calls,beforeHover);
 const latency=t=>Math.round(t.mountAt-t.pointerAt);
 report.hover={coldMountMs:latency(coldTiming),warmMountMs:latency(warmTiming),warmCardLoadRequests:0,additionalInference:0};
 for(const ms of [report.hover.coldMountMs,report.hover.warmMountMs])assert.ok(ms>=0&&ms<250,'pointer-to-host latency: '+ms+'ms');
 pass('X SPA detail preserves the term context and parallel prefetch; delayed reads deliver once via cr-data and warm reads ship with cr-init');
 await closeX(frame);
 await inspect(()=>{
  const caret=document.caretPositionFromPoint.bind(document);readProbe.hitTests=0;
  document.caretPositionFromPoint=(...args)=>{readProbe.hitTests++;return caret(...args);};
 });
 const unchangedOnScroll=await x.evaluate(async()=>{
  const highlights=CSS.highlights.get('context-reader-known');
  for(let i=0;i<20;i++)document.dispatchEvent(new PointerEvent('pointermove',{clientX:i+1,clientY:1}));
  await new Promise(requestAnimationFrame);
  scrollTo(0,40);await new Promise(resolve=>setTimeout(resolve,180));
  const unchanged=scrollY===40&&CSS.highlights.get('context-reader-known')===highlights;
  scrollTo(0,0);
  // A queued scroll can close the next unpinned hover card.
  await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
  window.highlightBeforeIndexRefresh=CSS.highlights.get('context-reader-known');
  return unchanged;
 });
 report.hover.hitTestsPerTwentyMoves=await inspect(()=>readProbe.hitTests);
 assert.equal(report.hover.hitTestsPerTwentyMoves,1);assert.equal(unchangedOnScroll,true);
 pass('twenty consecutive pointer events coalesce to one hit test; ordinary scroll leaves the highlight index intact');
 await library.evaluate(async url=>{
  const [tab]=await chrome.tabs.query({url});await chrome.tabs.sendMessage(tab.id,{type:'CR_INDEX_CHANGED'});
 },status);
 await x.waitForFunction(()=>{
  const highlight=CSS.highlights.get('context-reader-known');
  return highlight!==window.highlightBeforeIndexRefresh&&[...highlight||[]].some(range=>range.toString()==='sinuous');
 });
 frame=await hover('sinuous');await current(frame);assert.equal((await knownLoads()).length,3,'index changes invalidate the card cache');
 await closeX(frame);frame=await hover('final leg');await frame.getByRole('heading',{name:'这段在说什么'}).waitFor();
 assert.equal(await frame.locator('.original-toggle blockquote').innerText(),passage);
 assert.equal(calls,beforeHover);await closeX(frame);
 pass('the passage saved on X preview marks and hovers in the detail page with zero extra inference');

 const beforeReplace=(await reads()).length;
 await x.evaluate(()=>history.replaceState({},'', '?view=fixture'));
 const replaceReads=(await reads()).slice(beforeReplace);
 assert.ok(replaceReads.some(r=>r.type==='CR_PAGE_TASKS'),'replaceState refreshes even without a DOM mutation or scroll');
 assert.ok(replaceReads.some(r=>r.type==='CR_PAGE_PASSAGES'));
 assert.equal(replaceReads.some(r=>r.type==='CR_GET_INDEX'),false);
 // An identical post with a different ID must not inherit Alice's passage.
 const copy=post('x-copy',original,'https://x.com/other/status/555');
 await x.evaluate(copy=>{history.pushState({},'', '/home');document.querySelector('main').innerHTML=copy;},copy);
 await x.waitForFunction(()=>CSS.highlights.get('context-reader-known')?.size===1&&!CSS.highlights.get('context-reader-passage')?.size);
 const beforeGrowth=(await reads()).length;
 await x.locator('main').evaluate((el,html)=>el.insertAdjacentHTML('beforeend',html),preview);
 await x.waitForFunction(()=>CSS.highlights.get('context-reader-passage')?.size===1);
 const growth=(await reads()).slice(beforeGrowth);
 assert.ok(growth.some(r=>r.type==='CR_PAGE_TASKS'&&r.payload.urls.includes(status)));
 assert.ok(growth.some(r=>r.type==='CR_PAGE_PASSAGES'&&r.payload.includeOrigin&&r.payload.urls.includes(status)));
 assert.equal(growth.some(r=>r.type==='CR_GET_INDEX'),false);
 assert.equal(await x.evaluate(()=>[...CSS.highlights.get('context-reader-passage')][0].startContainer.parentElement.id),'x-text');
 assert.equal(calls,beforeHover);pass('new X feed rows refresh only passage/task data and identical text in a different tweet does not inherit a passage');

 const taskSource='https://x.com/hedy/status/8080',taskText='They fouled up the timing for everyone.';
 const {task}=await rpc(library,'CR_SUBMIT',{kind:'term',selected:'fouled',sentence:taskText,context:taskText,before:'They',after:'up the timing for everyone.',source:{url:taskSource,title:'@hedy on X'}});
 let confirmed;
 for(let i=0;i<300;i++){
  confirmed=await rpc(library,'CR_TASK_GET',{id:task.id});if(confirmed?.state==='confirm')break;
  await new Promise(resolve=>setTimeout(resolve,25));
 }
 assert.equal(confirmed?.state,'confirm');assert.equal(await x.evaluate(()=>CSS.highlights.get('context-reader-confirm')?.size||0),0);
 await x.locator('main').evaluate((el,html)=>el.insertAdjacentHTML('beforeend',html),post('x-task',taskText,taskSource));
 await x.waitForFunction(()=>CSS.highlights.get('context-reader-confirm')?.size===1&&CSS.highlights.get('context-reader-suggestion')?.size===1);
 const taskReads=await reads();
 assert.ok(taskReads.some(r=>r.type==='CR_PAGE_TASKS'&&r.payload.urls.includes(taskSource)));
 assert.ok(taskReads.some(r=>r.type==='CR_TASK_ANCHORS'&&r.payload.urls.includes(taskSource)&&r.payload.found.includes(task.id)));
 const beforeConfirmHover=calls;
 for(let i=0;i<2;i++){frame=await hover('fouled','x-task');await frame.locator('.boundary-status').waitFor();await closeX(frame);}
 assert.equal((await reads()).filter(r=>r.type==='CR_CARD_LOAD'&&r.payload.request.source.url===taskSource).length,2,'a confirmation task is never cached');
 await rpc(library,'CR_IMPORT',{version:1,entries:[{canonical:'fouled',kind:'word',baseMeanings:['弄脏']}],contexts:[],snippets:[]});
 await x.waitForFunction(()=>[...CSS.highlights.get('context-reader-known')].some(r=>r.toString()==='fouled'));
 frame=await hover('fouled','x-task');await frame.locator('.boundary-status').waitFor();
 const taskPill=frame.getByRole('button',{name:'待确认 fouled',exact:true}),savedPill=frame.getByRole('button',{name:'单词 fouled',exact:true});
 assert.equal(await taskPill.getAttribute('aria-pressed'),'true');
 await inspect(()=>readProbe.hold());
 await savedPill.click();
 await savedPill.and(frame.locator('[aria-pressed="true"]')).waitFor();
 const wordIndex=Number(await savedPill.getAttribute('data-layer'));
 await taskPill.click();
 await frame.locator('.boundary-status').waitFor();
 await inspect(()=>readProbe.resume());
 await inspect(async()=>{for(let i=0;i<60;i++){if(readProbe.records.some(r=>r.type==='CR_CARD_LOAD'&&r.payload.savedOnly&&r.payload.request.selected==='fouled'&&r.settled))return;await new Promise(requestAnimationFrame);}throw new Error('The held layer read did not settle');});
 await frame.evaluate(()=>new Promise(requestAnimationFrame));
 assert.equal(await frame.evaluate(index=>cardMessages.some(m=>m.type==='cr-data'&&m.layerIndex===index),wordIndex),false,'the prior layer cannot post stale data into the task layer');
 await savedPill.click();
 await frame.locator('.context-status').filter({hasText:'这处用法尚未解释'}).waitFor();
 assert.equal(await frame.locator('.term-title').innerText(),'fouled');
 assert.equal(await frame.evaluate(index=>cardMessages.findLast(m=>m.type==='cr-layer'&&m.index===index).prefetched?.data?.entry?.canonical,wordIndex),'fouled');
 await closeX(frame);
 assert.equal(calls,beforeConfirmHover);await rpc(library,'CR_TASK_CANCEL',{id:task.id});
 pass('an X feed row restores its uncached confirmation; its saved-word layer reads separately, caches, and drops stale responses without inference');
 await cdp.detach();
}
async function verifySiteReading(){
 const page=await context.newPage(),before=calls;
 await page.addInitScript(extensionOrigin=>{
  if(location.origin===extensionOrigin)window.addEventListener('message',event=>{
   if(event.source===parent&&event.data.type==='cr-init')window.readingRequest=event.data.payload.request;
  });
 },origin);
 const visit=async(url,body)=>{
  await page.route(url,route=>route.fulfill({contentType:'text/html;charset=utf-8',body:`<!doctype html><title>Fixture</title>
    <style>body{background:white;color:#242424;font:24px/1.7 Georgia;margin:60px}video{display:block;width:480px;height:100px}
    #caption{color:white;background:#171717}#caption,[data-e2e="video-desc"]{user-select:none}#scroll{overflow:auto;height:210px}
    .caption-window{user-select:none}transcript-segment-view-model,ytd-transcript-segment-renderer{display:block}</style>${body}`}));
  await page.goto(url);await page.waitForFunction(()=>CSS.highlights.has('context-reader-known'));
 };
 const ids=()=>page.evaluate(()=>[...CSS.highlights.get('context-reader-known')].map(r=>r.startContainer.parentElement.id).sort());
 const hover=async id=>{
  const point=await page.evaluate(id=>{
   const range=[...CSS.highlights.get('context-reader-known')].find(r=>r.startContainer.parentElement.id===id);
   const rect=range.getBoundingClientRect();return {x:rect.x+rect.width/2,y:rect.y+rect.height/2};
  },id);
  await page.mouse.move(point.x,point.y);
  const frame=await waitCardFrame(page);await frame.locator('#close').waitFor();await settleFrame(page,frame);return frame;
 };
 const dismiss=async()=>{
  await page.mouse.move(4,4);await page.locator('#context-reader-host').waitFor({state:'detached'});
 };
 await visit('https://x.com/fixture',`<ul><li style="transform:translateY(22px)"><div role="article"><article role="none">
   <div class="x-middot-group">agnostic <a href="/NASA/status/123456">2h</a></div><span id="post">An agnostic view.</span>
   <button>agnostic</button></article></div></li></ul><aside>agnostic</aside>`);
 assert.deepEqual(await ids(),['post']);
 let frame=await hover('post');
 assert.equal((await frame.evaluate(()=>readingRequest)).source.url,'https://x.com/nasa/status/123456');
 assert.equal(await page.evaluate(async()=>{
  document.querySelector('li').remove();await Promise.resolve();
  return !document.querySelector('#context-reader-host')&&CSS.highlights.get('context-reader-known').size===0;
 }),true,'a recycled row must lose both live ranges and its hover before the next scan');
 await page.mouse.move(4,4);
 pass('2026 X timestamp ownership, chrome filtering and immediate virtual row eviction');
 await visit('https://github.com/example/project/pull/12/files',`<div class="react-directory-row">agnostic</div>
  <div class="markdown-body"><p id="prose">An agnostic reply.</p><a class="btn">agnostic</a><div class="blob-code-inner">agnostic</div></div>
  <table><tr><td class="blob-code">agnostic</td><td><span class="react-code-text">agnostic</span></td></tr></table>
  <div data-testid="issue-viewer-metadata-pane"><p class="markdown-body">agnostic</p></div>`);
 assert.deepEqual(await ids(),['prose']);
 await visit('https://arxiv.org/html/1234.56789v1',`<p id="paper">The agnostic<math><mi>x</mi><mtext>agnostic</mtext></math>reader<span class="katex">agnostic</span>learns.</p>
   <div class="ltx_equation">agnostic</div><faceplate-screen-reader-content>agnostic</faceplate-screen-reader-content>`);
 assert.deepEqual(await ids(),['paper']);
 frame=await hover('paper');assert.equal((await frame.evaluate(()=>readingRequest)).context,'The agnostic reader learns.');await dismiss();
 pass('GitHub Diff and tree contain no source marks; inline MathML and KaTeX leave separated prose and clean context');
 for(const [host,body] of [
  ['developer.mozilla.org','<div class="left-sidebar"><p>agnostic</p></div><div class="document-toc"><p>agnostic</p></div><p id="prose">An agnostic approach.</p>'],
  ['docs.python.org','<div class="sphinxsidebar"><p>agnostic</p></div><dl><dt class="sig">agnostic</dt><dd><p id="prose">An agnostic API.</p></dd></dl>'],
  ['docs.example.org','<div class="theme-doc-sidebar-container"><p>agnostic</p></div><div class="theme-doc-markdown"><p id="prose">An agnostic API.</p><div class="pagination-nav">agnostic</div></div>'],
  ['stackoverflow.com','<div class="s-prose"><p id="prose">An agnostic design.</p><code>agnostic</code></div><span class="comment-copy" id="comment">agnostic</span><div class="post-menu">agnostic</div>'],
 ]){
  await visit('https://'+host+'/article',body);
  assert.deepEqual(await ids(),host==='stackoverflow.com'?['comment','prose']:['prose'],host);
 }
 pass('MDN, Sphinx, Docusaurus and Stack Overflow keep prose and comments without sidebar, signature, code or pagination ink');
 await visit('https://www.reddit.com/r/programming/',`<shreddit-post permalink="/r/programming/comments/abc/test/">
   <p slot="title" id="title">An agnostic reader</p><time>agnostic</time><faceplate-timeago>agnostic</faceplate-timeago>
   <p class="text-caption-1 text-neutral-content-weak">agnostic</p><div slot="text-body" id="body">agnostic</div>
   <shreddit-comment><div slot="comment" id="reply">agnostic</div></shreddit-comment></shreddit-post>`);
 assert.deepEqual(await ids(),['body','reply','title']);
 pass('Reddit keeps titles, posts and comments but excludes timestamps and weak list summaries');

 for(const youtube of [true,false]){
  const url=youtube?'https://www.youtube.com/watch?v=abc123&list=mix&t=9s':'https://www.tiktok.com/@reader/video/12345?is_copy_url=1';
  const videoUrl=youtube?'https://www.youtube.com/watch?v=abc123':'https://www.tiktok.com/@reader/video/12345';
  const captions=youtube?`<style>
    #movie_player{position:relative;width:1000px;height:568px;background:#171717;overflow:hidden}
    #movie_player video{width:100%;height:100%}#scroll h1{margin:0;font-size:20px}
    .ytp-caption-window-container{position:absolute;inset:0;z-index:41;pointer-events:none}
    .caption-window{position:absolute;left:352px;bottom:11px;z-index:41;pointer-events:auto;font:24px/29px Georgia}
    .ytp-chrome-bottom{position:absolute;bottom:0;left:0;right:0;height:59px;z-index:59;background:#303030}
    #movie_player:not(:hover) .ytp-chrome-bottom{opacity:0;transform:translateY(100%)}
    .ytp-left-controls{position:absolute;inset:0}
    .ytp-progress-bar-container{position:absolute;inset:0 0 auto;height:8px;border:none;background:#ccc}
    .ytp-play-button{position:absolute;left:12px;bottom:4px;height:40px}
   </style>
   <div class="ytp-caption-window-container"><div class="caption-window" draggable="true"><span class="ytp-caption-segment" id="caption">agnostic</span><br>
    <span class="ytp-caption-segment dualsub-translation">agnostic</span></div></div>
   <div class="ytp-chrome-bottom"><div class="ytp-left-controls">
    <button class="ytp-play-button" onclick="this.textContent='Playing'">Play</button>
    <button class="ytp-progress-bar-container" onclick="this.textContent='Seek'"></button>
   </div></div>`:
   `<div data-e2e="video-closed-caption" id="caption">agnostic</div><div data-e2e="video-closed-caption" class="lln-translation">agnostic</div>`;
  const extra=youtube?`<ytd-watch-metadata><div id="title"><h1>Lecture</h1></div></ytd-watch-metadata>
    <div id="secondary"><yt-lockup-view-model>agnostic</yt-lockup-view-model>
    <macro-markers-panel-item-view-model role="button"><transcript-segment-view-model>
    <div class="ytwTranscriptSegmentViewModelTimestamp" aria-hidden="true">1:24</div>
    <div class="ytwTranscriptSegmentViewModelTimestampA11yLabel">agnostic 84 seconds</div>
    <span class="ytAttributedStringHost" role="text" id="row">An agnostic reader.</span><button>agnostic</button>
    </transcript-segment-view-model></macro-markers-panel-item-view-model>
    <ytd-transcript-segment-renderer role="button"><span class="segment-timestamp">1:28</span><span id="old" class="segment-text">Another agnostic reader.</span></ytd-transcript-segment-renderer></div>
    <ytd-comment-view-model><span id="content-text">An agnostic reply.</span></ytd-comment-view-model>`:
   `<div data-e2e="video-desc" id="desc">An agnostic description</div>
    <div data-e2e="video-detail-related-video">agnostic</div><div data-e2e="comment-username-1">agnostic</div>
    <div data-e2e="comment-level-1" id="comment">An agnostic reply.</div>`;
  await page.setViewportSize({width:youtube?1440:1280,height:900});
  await visit(url,`<main><section ${youtube?'id="movie_player"':''}><video muted playsinline></video>${captions}</section><div id="scroll">${extra}<div style="height:500px"></div></div></main>`);
  assert.deepEqual(await ids(),youtube?['caption','content-text','old','row']:['caption','comment','desc']);
  if(youtube){
   frame=await hover('row');const request=await frame.evaluate(()=>readingRequest);
   assert.equal(request.context,'An agnostic reader.');assert.equal(request.source.url,videoUrl+'&t=84s');
   await page.locator('#scroll').evaluate(el=>el.scrollTop=40);await page.locator('#context-reader-host').waitFor({state:'detached'});
   await page.mouse.move(4,4);
  }else assert.equal(await page.locator('#desc').evaluate(el=>getComputedStyle(el).userSelect),'text');
  const palette=await page.locator('#caption').evaluate(el=>({select:getComputedStyle(el).userSelect,background:getComputedStyle(el,'::highlight(context-reader-known)').backgroundColor}));
  assert.deepEqual(palette,{select:'text',background:cssRgb(markPalette('known',true).background)});
  const incremental=await page.evaluate(async()=>{
   const highlight=CSS.highlights.get('context-reader-known'),other=[...highlight].find(r=>r.startContainer.parentElement.id!=='caption');
   const next=()=>new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   const caption=document.querySelector('#caption');
   caption.firstChild.data='unmarked';await next();
   const removed=![...highlight].some(r=>r.startContainer===caption.firstChild||r.collapsed);
   caption.textContent='agnostic';await next();
   return removed&&highlight===CSS.highlights.get('context-reader-known')&&highlight.has(other)&&[...highlight].some(r=>r.startContainer===caption.firstChild&&r.toString()==='agnostic');
  });
  assert.equal(incremental,true,'a caption update must not invalidate unrelated ranges');
  // A real local MediaStream exercises native asynchronous pause/play events.
  await page.evaluate(async()=>{
   const canvas=document.createElement('canvas'),ctx=canvas.getContext('2d'),video=document.querySelector('video');
   setInterval(()=>ctx.fillRect(0,0,canvas.width,canvas.height),40);
   video.srcObject=canvas.captureStream();await video.play();
  });
  const paused=()=>page.locator('video').evaluate(video=>video.paused);
  if(youtube){
   const caption=page.locator('#caption'),bar=page.locator('.ytp-chrome-bottom');
   const asleep=await caption.boundingBox();
   await page.mouse.move(100,100);
   assert.deepEqual(await caption.boundingBox(),asleep,'waking the controls must not displace the target');
   const hit=await caption.evaluate(el=>{
    const window=document.querySelector('.caption-window'),bar=document.querySelector('.ytp-chrome-bottom');
    const range=document.createRange();range.selectNodeContents(el);
    const rect=range.getBoundingClientRect(),x=rect.left+rect.width/2,y=rect.top+rect.height/2;
    return {windowBottom:window.getBoundingClientRect().bottom,barTop:bar.getBoundingClientRect().top,
     nativeBottom:window.offsetTop+window.offsetHeight+window.offsetParent.getBoundingClientRect().top,
     hit:document.elementFromPoint(x,y)===el,caret:document.caretPositionFromPoint(x,y)?.offsetNode===el.firstChild};
   });
   assert.equal(hit.barTop,569);assert.equal(hit.nativeBottom-hit.barTop,48);
   assert.ok(hit.windowBottom<hit.barTop&&hit.hit&&hit.caret,JSON.stringify(hit));
   for(const [selector,label] of [['.ytp-play-button','Playing'],['.ytp-progress-bar-container','Seek']]){
    await page.locator(selector).click();assert.equal(await page.locator(selector).textContent(),label);
   }
   await bar.evaluate(el=>el.style.height='86px');
   await page.waitForFunction(()=>document.querySelector('.caption-window').getBoundingClientRect().bottom<document.querySelector('.ytp-chrome-bottom').getBoundingClientRect().top);
   await bar.evaluate(el=>el.style.removeProperty('height'));
   await page.waitForFunction(y=>document.querySelector('#caption').getBoundingClientRect().top===y,asleep.y);
  }
  assert.equal(await paused(),false);
  frame=await hover('caption');assert.equal(await paused(),true);
  await frame.locator('.term-title').filter({hasText:'agnostic'}).waitFor();
  assert.equal((await frame.evaluate(()=>readingRequest)).source.url,videoUrl);
  const card=await page.locator('#context-reader-host').boundingBox();
  await page.mouse.move(card.x+card.width/2,card.y+20);await page.waitForTimeout(280);
  assert.equal(await paused(),true);assert.equal(frame.isDetached(),false);
  if(youtube){await page.screenshot({path:join(out,'caption-hover.png')});report.screenshots.push('caption-hover.png');}
  await dismiss();await page.waitForFunction(()=>!document.querySelector('video').paused);
  if(youtube){
   await hover('caption');await page.keyboard.press('k');await dismiss();
   assert.equal(await paused(),true,'the player shortcut relinquishes automatic resume');
   pass('YouTube 41/59 stacking and 48px overlap: caption hit and caret, pause, card, resume, K takeover and clickable controls');
  }
  await page.locator('video').evaluate(video=>video.pause());await hover('caption');await dismiss();
  assert.equal(await paused(),true,'a user-paused video stays paused');
  await page.locator('video').evaluate(video=>video.play());await hover('caption');
  await page.locator('video').evaluate(async video=>{await video.play();video.pause();});
  await dismiss();assert.equal(await paused(),true,'manual play then pause transfers ownership');
  const box=await page.locator('#caption').evaluate(el=>{const r=document.createRange();r.selectNodeContents(el);return r.getBoundingClientRect().toJSON();});
  await page.locator('video').evaluate(video=>video.play());
  await page.mouse.move(box.left+1,box.top+box.height/2);await page.mouse.down();
  await page.mouse.move(box.right-1,box.top+box.height/2,{steps:10});await page.mouse.up();
  assert.equal(await page.evaluate(()=>getSelection().toString().trim()),'agnostic');
  frame=await waitCardFrame(page);await frame.locator('.selection-preview').waitFor();await page.mouse.move(1,1);await page.waitForTimeout(280);
  assert.equal(await paused(),true,'pinned selection keeps the video paused');
  await page.evaluate(()=>{history.pushState({},'',location.hostname.includes('youtube')?'/watch?v=next':'/@reader/video/67890');document.dispatchEvent(new Event('yt-navigate-finish'));});
  await page.locator('#context-reader-host').waitFor({state:'detached'});assert.equal(await paused(),true,'do not start a different video after SPA navigation');
  pass((youtube?'YouTube transcript and':'TikTok description and')+' live captions: fast local repaint, contrast, drag, hover, card transit, manual takeover, SPA reset');
 }
 assert.equal(calls,before);await page.close();
}

async function verifyPolyglot(library){
 const before=calls,url=site+'/polyglot';
 const entries=[['勉強','ja','学习'],['arbre','fr','树'],['gift','en','礼物'],['Gift','de','毒物'],['休止','ja','暂停','paused'],['既読','ja','已读','internalized']]
  .map(([canonical,targetLanguage,meaning,stage='active'])=>({canonical,targetLanguage,stage,kind:'word',baseMeanings:[meaning]}));
 await rpc(library,'CR_IMPORT',{version:2,entries,contexts:[],snippets:[]});
 const choose=targetLanguage=>rpc(library,'CR_SAVE_LANGUAGES',{targetLanguage,nativeLanguage:'zh-CN',uiLocale:'auto'});
 await choose('auto');
 const page=await context.newPage();
 await page.route(url,route=>route.fulfill({contentType:'text/html;charset=utf-8',body:`<!doctype html><style>article{font:26px/2 Georgia;margin:100px}</style>
  <article><p>毎日勉強します。An agnostic approach. Sous l’arbre.</p>
  <p><span lang="en">gift</span> / <span lang="de-DE" id="german">Gift</span></p><p>休止 既読 这是母语。</p>
  <p><span id="unknown">crystalline</span></p></article>`}));
 await page.goto(url);await page.waitForFunction(()=>CSS.highlights.get('context-reader-known')?.size===5);
 const ranges=()=>page.evaluate(()=>[...CSS.highlights.get('context-reader-known')].map(String));
 assert.deepEqual(await ranges(),['勉強','agnostic','arbre','gift','Gift']);
 await page.screenshot({path:join(out,'polyglot.png')});report.screenshots.push('polyglot.png');
 await page.locator('#german').hover();
 const frame=await waitCardFrame(page);
 await frame.locator('.base-meaning').filter({hasText:'毒物'}).waitFor();
 await page.mouse.move(2,2);await page.locator('#context-reader-host').waitFor({state:'detached'});
 await page.locator('#german').evaluate(el=>el.lang='en');
 await page.waitForFunction(()=>[...CSS.highlights.get('context-reader-dimmed')||[]].some(r=>String(r)==='Gift'));
 assert.equal(calls,before);
 pass('Auto reads mixed Japanese, English and French, resolves inline homographs and updates repeats without inference');
 const box=await page.locator('#unknown').boundingBox();
 await page.mouse.move(box.x+1,box.y+box.height/2);await page.mouse.down();
 await page.mouse.move(box.x+box.width-1,box.y+box.height/2,{steps:10});await page.mouse.up();
 const card=await waitCardFrame(page);
 await card.locator('.selection-preview').filter({hasText:'crystalline'}).waitFor();
 await clickFrameControl(page,card,'#run');
 await page.waitForFunction(()=>[...CSS.highlights.get('context-reader-known')].some(r=>String(r)==='crystalline'));
 const saved=(await rpc(library,'CR_SNAPSHOT')).entries.find(e=>e.canonical==='crystalline');
 assert.equal(saved.targetLanguage,'en');
 await choose('en');
 await page.waitForFunction(()=>CSS.highlights.get('context-reader-known')?.size===3);
 assert.deepEqual(await ranges(),['agnostic','gift','crystalline']);
 await page.close();pass('A manually selected ambiguous term returns in the identified fixed language');
}

async function verifyRecurrence(library){
 const before=calls,url=site+'/recurrence',example='She picked them up after the concert.';
 const old='The receiver can pick up a weak signal.';
 await rpc(library,'CR_IMPORT',{version:2,entries:[
  {id:'pick',canonical:'pick up',kind:'phrase',baseMeanings:['拾起','接收'],partOfSpeech:'动词短语',ipaUK:'/pɪk ʌp/',ipaUS:'/pɪk ʌp/'},
  {id:'rule',canonical:'boil down to',kind:'phrase',baseMeanings:['归结为']},
 ],contexts:[
  {hash:'radio',entryId:'pick',selected:'pick up',sentence:old,context:old,meaning:'接收到信号',source:{title:'The radio',url:'zotero://open-pdf/library/items/ABCD1234?page=26'},createdAt:'2025-05-02'},
  {hash:'concert',entryId:'pick',selected:'picked them up',sentence:example,context:example,before:'She',after:'after the concert.',source:{url},createdAt:'2025-05-03',
   meaning:'她接走了他们',senseRelation:'new-sense',l2Gloss:'collect someone by car',register:'conversational',collocationFrame:'pick somebody up',coreBridge:'把人接上车'},
 ],snippets:[]});
 const set=readingIntensity=>rpc(library,'CR_SET_READING_PREFERENCES',{readingIntensity,dimRepeats:true,readingScaffold:'l2-first'});
 await set('minimal');
 const page=await context.newPage();await page.emulateMedia({reducedMotion:'reduce'});
 await page.route(url,route=>route.fulfill({contentType:'text/html',body:`<!doctype html><style>article{font:24px/2 Georgia;margin:100px}</style>
  <article><p>She picked <i>them</i> up after the concert.</p><input>
  <p style="padding-block:200vh">It boils down to timing.</p>
  <p>They pick this one up.</p><p>They picked the bags up.</p></article>`}));
 await page.goto(url);
 await page.waitForFunction(()=>CSS.highlights.get('context-reader-phrase')?.size===3);
 const ink=()=>page.evaluate(()=>['phrase','dimmed'].map(k=>[...CSS.highlights.get('context-reader-'+k)].map(r=>r.toString())));
 assert.deepEqual(await ink(),[['picked','up','boils down to'],['pick','up']]);
 const bg=()=>page.evaluate(()=>getComputedStyle(document.body,'::highlight(context-reader-phrase)').backgroundColor);
 assert.equal(await bg(),'rgba(0, 0, 0, 0)');
 await set('distinct');
 await page.waitForFunction(value=>getComputedStyle(document.body,'::highlight(context-reader-phrase)').backgroundColor===value,cssRgb(markPalette('phrase',false,'distinct').background));
 await page.locator('input').focus();await page.keyboard.press('Alt+j');assert.equal(await page.locator('#context-reader-host').count(),0);
 await page.locator('input').blur();await page.keyboard.press('Alt+j');
 let card=await waitCardFrame(page);await card.locator('#reveal').waitFor();
 assert.equal(await card.locator('.base-meaning,.context-meaning').count(),0);
 assert.match(await card.locator('.direct-reading').innerText(),/collect someone by car/);
 await card.locator('.memory-echo a').filter({hasText:'p.26'}).waitFor();
 assert.match(await card.locator('.memory-echo').innerText(),/跨 2 处来源/);
 await settleFrame(page,card);await page.screenshot({path:join(out,'direct-reading.png')});report.screenshots.push('direct-reading.png');
 assert.equal(await card.locator('#reveal kbd').evaluate(el=>getComputedStyle(el).borderWidth),'0px');
 await page.keyboard.press('Space');await card.locator('.sense-change').waitFor();
 assert.equal(await card.locator('.memory-echo p').innerText(),'接收到信号');
 assert.match(await card.locator('.context-cues').innerText(),/pick somebody up/);
 assert.equal(await card.locator('.core-bridge').innerText(),'把人接上车');
 await page.keyboard.press('h');await card.locator('.sense-branch').first().waitFor();
 assert.equal(await card.locator('.sense-branch').count(),2);
 await page.keyboard.press('u');await card.locator('[data-tab=usage][aria-selected=true]').waitFor();
 await clickFrameControl(page,card,'[data-stage=dimmed]');
 await page.waitForFunction(()=>CSS.highlights.get('context-reader-dimmed')?.size===4);
 await page.keyboard.press('m');await card.locator('#undo-stage').waitFor();
 await page.waitForFunction(()=>!CSS.highlights.get('context-reader-dimmed')?.size);
 assert.deepEqual(await ink(),[['boils down to'],[]]);
 await clickFrameControl(page,card,'#undo-stage');await page.waitForFunction(()=>CSS.highlights.get('context-reader-dimmed')?.size===4);
 await clickFrameControl(page,card,'[data-stage=active]');await page.waitForFunction(()=>CSS.highlights.get('context-reader-dimmed')?.size===2);
 const jump=async key=>{
  // Clicking a button doesn't focus it on every platform. Exercise the iframe path explicitly.
  const button=card.locator('[data-stage=active][aria-pressed=true]');
  await button.focus();
  assert.ok(await button.evaluate(el=>document.hasFocus()&&document.activeElement===el),key+' starts inside the card');
  await Promise.all([
   page.waitForEvent('framedetached',{predicate:f=>f===card,timeout:15000}),
   page.keyboard.press(key),
  ]);
  return waitCardFrame(page);
 };
 card=await jump('Alt+j');await card.locator('.term-title').filter({hasText:'boil down to'}).waitFor();
 const hit=await page.evaluate(()=>{
  const target=[...CSS.highlights.get('context-reader-phrase')].find(r=>r.toString()==='boils down to');
  const {top,bottom}=target.getBoundingClientRect();
  return {top,bottom,height:target.startContainer.parentElement.getBoundingClientRect().height,viewport:innerHeight};
 });
 assert.ok(hit.height>hit.viewport&&hit.top>=0&&hit.bottom<=hit.viewport,JSON.stringify(hit));
 pass('Alt+J keeps the matched range in view inside a tall paragraph with reduced motion');
 card=await jump('Alt+k');await card.locator('#reveal').waitFor();
 assert.equal(await card.locator('.term-title').innerText(),'pick up');
 pass('Alt+J and Alt+K from a focused card button navigate the owning page in both directions');
 await settleFrame(page,card);await card.locator('#reveal').hover();
 await card.locator('.context-meaning').waitFor();
 await page.keyboard.press('Escape');await page.locator('#context-reader-host').waitFor({state:'detached'});
 await page.mouse.move(1,1);await page.keyboard.press('Alt+j');card=await waitCardFrame(page);
 await card.locator('#reveal').waitFor();await clickFrameControl(page,card,'#reveal');
 assert.equal(await card.locator('.context-meaning').innerText(),'她接走了他们');
 await page.close();await rpc(library,'CR_SET_READING_PREFERENCES',{readingIntensity:'standard',readingScaffold:'l1-first',dimRepeats:true});
 assert.equal(calls,before);pass('split ink, three intensities, Echo and Zotero page, direct reading, sense branches, stages, undo and trusted jumps use no inference');
}

async function verifyLexicalReading(library){
 const url='https://x.com/reading_fixture/status/9000123',page=await context.newPage();
 const sentences=`<div data-testid="User-Name"><b>Reading notes</b> <a href="${url}"><time>1h</time></a></div>
 <div data-testid="tweetText" id="reading">The system was <span id="purpose">designed to</span> help readers.<br><br>
 If we keep ignoring our readers, we're <span id="doom"><span id="clipped-word">doom</span>ed</span>.<br><br>
 The <span id="bare" style="display:contents">design</span> still needs work.</div>`;
 await page.route(url,route=>route.fulfill({contentType:'text/html;charset=utf-8',body:`<!doctype html><html lang="en">
 <meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Reading notes</title>
 <style>body{background:#0e1012;color:#e8ebed;margin:0;font:21px/1.55 system-ui}article{max-width:630px;margin:56px auto;padding:24px;border-block:1px solid #333}a{color:#92979c;text-decoration:none}
 [data-testid="User-Name"]{margin-bottom:18px;font-size:16px} @media(max-width:500px){article{padding:18px;margin:32px auto;font-size:18px}}</style>
 <main><article data-testid="tweet">${sentences}</article></main></html>`}));
 await page.setViewportSize({width:1280,height:800});
 await page.emulateMedia({colorScheme:'dark'});
 await page.goto(url);
 await page.waitForFunction(()=>CSS.highlights.has('context-reader-known'));
 const screenshot=async name=>{await page.screenshot({path:join(out,name)});report.screenshots.push(name);};
 const drag=async selector=>{
  const box=await page.locator(selector).evaluate(el=>{
   const range=document.createRange();range.selectNodeContents(el);
   const rect=range.getBoundingClientRect();return {left:rect.left,right:rect.right,y:(rect.top+rect.bottom)/2};
  });
  await page.mouse.move(box.left+1,box.y);await page.mouse.down();
  await page.mouse.move(box.right-1,box.y,{steps:10});await page.mouse.up();
  const frame=await waitCardFrame(page);await settleFrame(page,frame);return frame;
 };
 const close=async frame=>{await clickFrameControl(page,frame,'#close');await page.locator('#context-reader-host').waitFor({state:'detached'});await page.mouse.move(1,1);};
 const expected=[['context-reader-known','doomed'],['context-reader-phrase','designed to']];
 let frame=await drag('#clipped-word');
 assert.equal(await page.evaluate(()=>String(getSelection())),'doom','the native browser selection really stops before -ed');
 await frame.locator('.selection-preview').filter({hasText:/^doomed$/}).waitFor();
 await frame.getByText('已补全选区里截断的词。',{exact:true}).waitFor();
 await screenshot('lexical-partial-selection-dark.png');
 await clickFrameControl(page,frame,'#run');
 await frame.getByRole('heading',{name:'doom',exact:true}).waitFor();
 await frame.getByText('原文词形：doomed',{exact:true}).waitFor();
 await page.waitForFunction(()=>[...CSS.highlights.get('context-reader-known')].some(r=>r.toString()==='doomed'));
 const saved=(await rpc(library,'CR_SNAPSHOT')).contexts.find(c=>c.source.url===url&&c.selected==='doomed');
 assert.ok(saved);
 assert.equal(saved.sentence,"If we keep ignoring our readers, we're doomed.");
 await close(frame);
 frame=await drag('#purpose');await frame.getByRole('button',{name:'查词并收录',exact:true}).waitFor();
 await clickFrameControl(page,frame,'#run');
 await frame.getByRole('heading',{name:'designed to',exact:true}).waitFor();
 await page.waitForFunction(want=>want.every(([name,text])=>[...CSS.highlights.get(name)].some(r=>r.toString()===text)),expected);
 const marks=await page.evaluate(()=>Object.fromEntries(['known','phrase'].map(kind=>[kind,[...CSS.highlights.get('context-reader-'+kind)].map(r=>r.toString())])));
 assert.deepEqual(marks.phrase,['designed to']);
 assert.deepEqual(marks.known.sort(),['designed to','doomed']);
 await close(frame);
 await page.locator('#doom').hover();
 frame=await waitCardFrame(page);
 await frame.getByText('照这样下去，我们就完了。',{exact:true}).waitFor();
 await settleFrame(page,frame);await screenshot('lexical-marked-desktop.png');
 await close(frame);
 // Wait for the explicit submissions' learning calls before measuring read-only use.
 for(let i=0;i<300;i++){
  const saved=(await rpc(library,'CR_SNAPSHOT')).entries.filter(e=>['doom','designed to'].includes(e.canonical));
  if(saved.length===2&&saved.every(e=>e.learning.status==='ready'))break;
  await new Promise(resolve=>setTimeout(resolve,25));
 }
 const before=calls;
 await page.setViewportSize({width:390,height:750});await page.reload();
 await page.waitForFunction(want=>want.every(([name,text])=>[...CSS.highlights.get(name)||[]].some(r=>r.toString()===text)),expected);
 await page.locator('#doom').hover();
 frame=await waitCardFrame(page);
 await frame.getByText('照这样下去，我们就完了。',{exact:true}).waitFor();
 await settleFrame(page,frame);await screenshot('lexical-restored-hover-narrow.png');
 assert.equal(calls,before);
 await close(frame);
 frame=await drag('#bare');await frame.getByRole('button',{name:'查词并收录',exact:true}).waitFor();
 await clickFrameControl(page,frame,'#run');
 await frame.getByRole('heading',{name:'design',exact:true}).waitFor();
 await frame.locator('.expression-kind').filter({hasText:'单词'}).waitFor();
 await page.waitForFunction(()=>[...CSS.highlights.get('context-reader-known')].some(r=>r.toString()==='design'&&r.startContainer.parentElement.id==='bare'));
 assert.deepEqual(await page.evaluate(()=>[...CSS.highlights.get('context-reader-phrase')].map(r=>r.toString())),['designed to']);
 await close(frame);
 await page.locator('#reading').evaluate(reading=>{
  const paragraph=document.createElement('p');paragraph.id='source-formatting';
  paragraph.textContent='The tool was designed\n\n  to help readers.';
  const separated=document.createElement('p');separated.id='explicit-breaks';
  separated.append('The tool was designed',document.createElement('br'),document.createTextNode('\n  '),document.createElement('br'),'to help readers.');
  reading.append(paragraph,separated);
 });
 await page.waitForFunction(()=>[...CSS.highlights.get('context-reader-phrase')||[]]
  .some(r=>r.startContainer.parentElement.id==='source-formatting'&&r.toString().replace(/\s+/gu,' ')==='designed to'),null,{timeout:3000});
 assert.deepEqual(await page.evaluate(()=>[...CSS.highlights.get('context-reader-phrase')].map(r=>r.toString().replace(/\s+/gu,' '))),['designed to','designed to']);
 await page.close();
 pass('a real clipped drag submits doomed, reload restores its exact saved context, and design remains distinct from designed to');
 pass('collapsed blank lines in HTML source do not suppress valid phrase marks, but two real line breaks do');
}

try{
 const library=await context.newPage();await library.goto(origin+'/library.html');await rpc(library,'CR_SAVE_SETTINGS',{mode:'api',apiKey:'MARKS_FIXTURE_ONLY',baseUrl:site+'/v1',model:'fixture',protocol:'responses',rememberKey:true});
 const page=await context.newPage();await page.goto(site+'/article');const htmlBefore=await page.locator('#compound').innerHTML();await page.evaluate(()=>{const n=document.querySelector('#compound em').firstChild,r=document.createRange();r.selectNodeContents(n);getSelection().removeAllRanges();getSelection().addRange(r);n.parentElement.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));});
 const frame=await waitCardFrame(page);
 await frame.locator('#run').waitFor();await settleFrame(page,frame);await frame.locator('#run').click();await page.waitForFunction(()=>[...CSS.highlights.get('context-reader-known')||[]].some(r=>r.startContainer.parentElement.closest('#compound')));
 // Poll resolved snapshots in Node: waitForFunction treats a Promise as truthy.
 const learningDeadline=Date.now()+30000;let learningReady=false;
 while(Date.now()<learningDeadline){learningReady=(await rpc(library,'CR_SNAPSHOT')).entries[0]?.learning.status==='ready';if(learningReady)break;await new Promise(resolve=>setTimeout(resolve,25));}
 assert.ok(learningReady,'the saved expression must finish its learning request');
 assert.equal(await page.locator('#compound').innerHTML(),htmlBefore);assert.equal(calls,2);pass('explaining agnostic inside domain-agnostic immediately marks the saved occurrence without modifying article markup');
 await clickFrameControl(page,frame,'#close');await page.mouse.move(2,2);await page.evaluate(()=>getSelection().removeAllRanges());await page.waitForSelector('#context-reader-host',{state:'detached'});
 const firstPass=await page.evaluate(()=>['known','dimmed'].map(kind=>[...CSS.highlights.get('context-reader-'+kind)].map(r=>r.toString())));
 assert.deepEqual(firstPass,[['agnostic'],Array(4).fill('agnostic')]);
 const pointRepeat=await page.evaluate(()=>{const r=[...CSS.highlights.get('context-reader-dimmed')][0].getClientRects()[0];return [r.x+r.width/2,r.y+r.height/2];});
 await page.mouse.move(...pointRepeat);
 const repeatCard=await waitCardFrame(page);
 await repeatCard.locator('.term-title').filter({hasText:'agnostic'}).waitFor();
 await clickFrameControl(page,repeatCard,'#close');await page.mouse.move(1,1);
 await rpc(library,'CR_SET_READING_PREFERENCES',{dimRepeats:false});
 await page.waitForFunction(()=>CSS.highlights.get('context-reader-dimmed')?.size===0&&CSS.highlights.get('context-reader-known')?.size===5);
 pass('same-page repeats default to thin hoverable marks and the opt-out restores all five full highlights');
 const words=await page.evaluate(marked);assert.equal(words.length,5);assert.ok(words.some(r=>r.parent==='split'));assert.ok(words.some(r=>r.parent==='linked'));assert.equal(words.some(r=>r.parent==='excluded'),false);pass('all article blocks, inline-split words and reading links mark; navigation, code and editors remain excluded');
 await page.locator('#linked').click();assert.ok(page.url().endsWith('#linked-result'));await page.locator('#hidden').evaluate(el=>el.classList.remove('hidden'));await page.waitForFunction(()=>CSS.highlights.get('context-reader-known').size===6);pass('link navigation and CSS-only visibility changes retain marking behavior');
 const pageBackgrounds=[];
 for(const dark of [false,true]){
  await page.evaluate(dark=>{document.body.style.background=dark?'#101112':'#fafafa';document.body.style.color=dark?'#efefef':'#242424';},dark);
  await page.emulateMedia({colorScheme:dark?'light':'dark'});
  await library.evaluate(appearance=>chrome.storage.local.set({appearance}),dark?'light':'dark');
  pageBackgrounds.push((await pagePalette(page,dark)).known.background);
  for(const width of [1280,390]){
   const name=`marks-${dark?'dark':'light'}-${width}.png`;
   await page.setViewportSize({width,height:900});
   await page.screenshot({path:join(out,name),fullPage:true});report.screenshots.push(name);
  }
 }
 assert.notEqual(...pageBackgrounds);
 pass('all eight rendered page styles meet 4.5:1 in both palettes, even opposite to the browser and extension themes');
 await page.route(site+'/plain',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Plain reading fixture</title><body style="color:#242424"><p id="plain-word">An agnostic reader asks questions.</p>'}));
 await page.emulateMedia({colorScheme:'dark'});
 await page.goto(site+'/plain');
 await page.waitForFunction(()=>CSS.highlights.get('context-reader-known')?.size===1);
 const plainBackground=await page.locator('#plain-word').evaluate(el=>getComputedStyle(el,'::highlight(context-reader-known)').backgroundColor);
 assert.equal(plainBackground,cssRgb(markPalette('known',false).background),'a transparent page with dark text uses the light highlight palette under dark OS');
 pass('plain reading pages with dark text use light-page highlights under dark OS');
 const stream=await context.newPage();await stream.goto(site+'/feed');await stream.evaluate(()=>{window.churn=setInterval(()=>document.querySelector('#counter').textContent=String(Date.now()),25);setTimeout(()=>{const row=document.createElement('article');row.innerHTML='<div id="tweet">A domain-<span>agnostic</span> post in the second row.</div>';document.querySelector('main').append(row);},50);});
 await stream.waitForFunction(()=>CSS.highlights.get('context-reader-known')?.size===1,null,{timeout:1600});assert.equal(await stream.evaluate(()=>typeof window.churn),'number');await stream.evaluate(()=>clearInterval(window.churn));pass('a later virtualized feed row marks during continuous DOM updates instead of waiting for an idle gap');
 assert.equal(await stream.evaluate(async()=>{
  const highlight=CSS.highlights.get('context-reader-known'),range=[...highlight][0];
  const row=document.querySelector('#tweet');
  for(let i=0;i<12;i++){
   row.style.transform=`translateX(${i%2}px)`;document.querySelector('#counter').textContent=String(i);
   await new Promise(resolve=>setTimeout(resolve,25));
  }
  return CSS.highlights.get('context-reader-known')?.has(range);
 }),true,'decorative animation and hidden counters must not replace the live reading range');
 pass('irrelevant styles and hidden updates preserve the active highlight range');
 await stream.evaluate(()=>{document.querySelector('main').outerHTML='<main><article><div>No saved word.</div></article><article><div id="recycled">An agnostic post after client-side navigation.</div></article></main>';history.pushState({},'', '/feed/later');});await stream.waitForFunction(()=>[...CSS.highlights.get('context-reader-known')||[]].some(r=>r.startContainer.parentElement.id==='recycled'));
 const point=await stream.evaluate(()=>{const r=[...CSS.highlights.get('context-reader-known')][0].getBoundingClientRect();return {x:r.x+r.width/2,y:r.y+r.height/2};});await stream.mouse.move(point.x,point.y);const hover=await waitCardFrame(stream);await hover.locator('.term-title').filter({hasText:'agnostic'}).waitFor();assert.equal(calls,2);pass('recycled feed DOM and client-side navigation preserve hover lookup with no extra inference');
 await stream.evaluate(()=>{document.querySelector('main').setAttribute('aria-hidden','true');const dialog=document.createElement('div');dialog.setAttribute('role','dialog');dialog.innerHTML='<article><div id="dialog-post">An agnostic post in an overlay outside main.</div></article>';document.body.append(dialog);});await stream.waitForFunction(()=>{const ranges=[...CSS.highlights.get('context-reader-known')||[]];return ranges.length===1&&ranges[0].startContainer.parentElement.id==='dialog-post';});pass('visible overlay posts outside main mark while hidden background posts are excluded');
 await verifyLayeredReading(library);
 const detail=await context.newPage();await detail.goto(site+'/hierarchy');
 const cardFor=async()=>{const frame=await waitCardFrame(detail);await frame.locator('#close').waitFor({state:'attached'});await settleFrame(detail,frame);return frame;};
 const closeCard=async()=>{const frame=detail.frames().find(isCardFrame);if(frame){await clickFrameControl(detail,frame,'#close');await detail.locator('#context-reader-host').waitFor({state:'detached'});}await detail.mouse.move(1,1);await detail.evaluate(()=>getSelection().removeAllRanges());};
 const select=async(id,text)=>{await closeCard();await detail.locator('#'+id).scrollIntoViewIfNeeded();await detail.evaluate(({id,text})=>{const el=document.getElementById(id),walker=document.createTreeWalker(el,NodeFilter.SHOW_TEXT),nodes=[];let n,full='';while(n=walker.nextNode()){nodes.push({n,at:full.length});full+=n.textContent;}const at=full.indexOf(text),last=at+text.length;if(at<0)throw new Error('Selection missing');const first=nodes.findLast(x=>x.at<=at),end=nodes.findLast(x=>x.at<last),r=document.createRange();r.setStart(first.n,at-first.at);r.setEnd(end.n,last-end.at);getSelection().removeAllRanges();getSelection().addRange(r);el.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));},{id,text});return cardFor();};
 await rpc(library,'CR_IMPORT',{version:1,entries:[{id:'prior-fixture',canonical:'prior',aliases:['prior'],kind:'word',baseMeanings:['先验'],learning:{status:'empty'}}],contexts:[],snippets:[]});
 await detail.waitForFunction(()=>[...CSS.highlights.get('context-reader-known')||[]].some(r=>r.startContainer.parentElement.id==='prior-link'));
 const originalLink=await detail.locator('#prior-link').getAttribute('href');await detail.locator('#prior-link').focus();await detail.keyboard.press('Enter');assert.ok(detail.url().endsWith('#prior-result'));assert.equal(await detail.locator('#prior-link').getAttribute('href'),originalLink);pass('orange hyperlink text receives the same saved marker while keyboard navigation keeps the original link');
 const sentence='An agnostic method can still be useful.';let card=await select('sentence',sentence);await card.locator('#run').click();await detail.waitForFunction(()=>CSS.highlights.get('context-reader-passage')?.size===1);
 assert.equal(await detail.evaluate(()=>[...CSS.highlights.get('context-reader-passage')][0].toString()),sentence);assert.equal((await rpc(library,'CR_SNAPSHOT')).snippets.filter(s=>s.source.url===site+'/hierarchy').length,1);pass('quick sentence explanations mark the exact selected occurrence, not the identical sentence later in the paragraph');
 await closeCard();const beforeHover=calls;await rpc(library,'CR_SAVE_SETTINGS',{mode:'api',baseUrl:site+'/v1',model:'another-fixture',protocol:'responses',rememberKey:true});await detail.reload();await detail.waitForFunction(()=>CSS.highlights.get('context-reader-passage')?.size===1);
 const hoverRange=async(name,substring)=>{await closeCard();const point=await detail.evaluate(({name,substring})=>{const source=[...CSS.highlights.get(name)].find(r=>r.toString().includes(substring)),r=source.cloneRange();if(substring){const walker=document.createTreeWalker(source.commonAncestorContainer.nodeType===3?source.commonAncestorContainer.parentElement:source.commonAncestorContainer,NodeFilter.SHOW_TEXT);let n;while(n=walker.nextNode()){const at=n.textContent.indexOf(substring);if(at>=0){r.setStart(n,at);r.setEnd(n,at+substring.length);break;}}}const rect=r.getClientRects()[0];return {x:rect.x+rect.width/2,y:rect.y+rect.height/2};},{name,substring});await detail.mouse.move(point.x,point.y);return cardFor();};
 card=await hoverRange('context-reader-passage','useful');await card.getByRole('heading',{name:'这段在说什么'}).waitFor();await closeCard();card=await hoverRange('context-reader-known','agnostic');await card.locator('.term-title').filter({hasText:'agnostic'}).waitFor();assert.equal(calls,beforeHover);pass('saved sentence hover survives reload and a model change; an overlapping word opens its own entry without inference');
 card=await select('multi','Read this first paragraph carefully.Then consider this second paragraph.');await card.locator('#run').click();await detail.waitForFunction(()=>CSS.highlights.get('context-reader-passage')?.size===2);pass('passage anchors span separate paragraphs without replacing their DOM');
 card=await select('boundary','fouled');await card.locator('#run').click();await detail.waitForFunction(()=>CSS.highlights.get('context-reader-confirm')?.size===1&&CSS.highlights.get('context-reader-suggestion')?.size===1);await card.locator('.boundary-status').waitFor();assert.equal(await detail.evaluate(()=>[...CSS.highlights.get('context-reader-confirm')][0].toString()),'fouled');assert.equal(await detail.evaluate(()=>[...CSS.highlights.get('context-reader-suggestion')][0].toString()),'fouled up');
 await settleFrame(detail,card);
 // Full-page capture can offset clicks in the fixed card iframe on scrolled pages in Windows Chromium.
 await detail.screenshot({path:join(out,'boundary-confirmation.png')});report.screenshots.push('boundary-confirmation.png');
 await clickFrameControl(detail,card,'[data-task-cancel]');await detail.waitForFunction(()=>!CSS.highlights.get('context-reader-confirm')?.size&&!CSS.highlights.get('context-reader-suggestion')?.size);assert.equal((await rpc(library,'CR_SNAPSHOT')).entries.some(e=>e.canonical==='foul up'),false);pass('boundary confirmation visibly marks original and proposed ranges; cancellation removes both without collecting');
 card=await select('boundary','up');await card.locator('#run').click();await card.locator('.boundary-status').waitFor();await detail.waitForFunction(()=>[...CSS.highlights.get('context-reader-suggestion')||[]].some(r=>r.toString()==='fouled up'));await clickFrameControl(detail,card,'[data-commit="full"]');await detail.waitForFunction(()=>CSS.highlights.get('context-reader-phrase')?.size===2&&!CSS.highlights.get('context-reader-confirm')?.size);pass('leftward boundary expansion resolves to the selected occurrence, and confirmation changes to saved phrase marks');
 card=await select('uncertain','jack-alls');await card.locator('#run').click();await card.locator('.expression-kind').filter({hasText:'复合词'}).waitFor();await card.locator('.ipa-unavailable').filter({hasText:'读音待确认'}).waitFor();await card.locator('.uncertainty').filter({hasText:'非常规复合表达'}).waitFor();const old=(await rpc(library,'CR_SNAPSHOT')).contexts.find(c=>c.surface==='jack-alls');await clickFrameControl(detail,card,'#regenerate');await detail.waitForFunction(()=>CSS.highlights.get('context-reader-attention')?.size===1);assert.equal((await rpc(library,'CR_SNAPSHOT')).contexts.find(c=>c.id===old.id).meaning,old.meaning);pass('unconfirmed compound pronunciation and uncertainty are visible; a regeneration that changes the lexical identity preserves the old explanation');
 await closeCard();await detail.locator('#sentence').evaluate(el=>el.firstChild.textContent=el.textContent.replace('method','approach'));await detail.waitForFunction(()=>CSS.highlights.get('context-reader-passage')?.size===1);await detail.reload();await detail.waitForFunction(()=>CSS.highlights.get('context-reader-passage')?.size===2);pass('changed original text drops only the affected passage mark; unchanged saved anchors recover after refresh');
 await detail.evaluate(()=>{const p=document.createElement('p');p.id='long-repeat';p.textContent='FIRST needle early. '+('ordinary filler '.repeat(300))+'UNIQUE second needle near the end.';document.querySelector('article').append(p);});await detail.evaluate(()=>{const p=document.querySelector('#long-repeat'),n=p.firstChild,at=n.textContent.lastIndexOf('needle'),r=document.createRange();r.setStart(n,at);r.setEnd(n,at+6);getSelection().removeAllRanges();getSelection().addRange(r);scrollBy(0,r.getBoundingClientRect().top-innerHeight/2);p.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));});card=await cardFor();await clickFrameControl(detail,card,'#run');let longTask;for(let i=0;i<200;i++){const task=(await rpc(library,'CR_TASK_LIST')).find(t=>t.selected==='needle');if(task){longTask=await rpc(library,'CR_TASK_GET',{id:task.id});break;}await detail.waitForTimeout(20);}assert.ok(longTask);const longText=await detail.locator('#long-repeat').innerText();assert.equal(locateOccurrence(longText,longTask.request)?.start,longText.lastIndexOf('needle'));assert.ok(longTask.request.context.includes('UNIQUE second needle'));assert.ok(longTask.request.sentence.includes('UNIQUE second needle'));assert.equal(longTask.request.context.includes('FIRST needle'),false);await closeCard();await detail.locator('#long-repeat').evaluate(el=>el.remove());pass('a repeated selection in a long block uses the actual occurrence for both its model context and anchor');
 for(const dark of [false,true])for(const width of [1280,390]){await detail.setViewportSize({width,height:1000});await detail.emulateMedia({colorScheme:dark?'dark':'light'});await detail.evaluate(dark=>{document.body.style.background=dark?'#101112':'#fafafa';document.body.style.color=dark?'#efefef':'#242424';},dark);await detail.screenshot({path:join(out,`hierarchy-${dark?'dark':'light'}-${width}.png`),fullPage:true});report.screenshots.push(`hierarchy-${dark?'dark':'light'}-${width}.png`);}
 await verifySiteReading();
 await verifyXReading(library);
 await verifyLexicalReading(library);
 await verifyRecurrence(library);
 await verifyPolyglot(library);
 await library.evaluate(()=>chrome.storage.local.set({appearance:'light'}));
 const popup=await context.newPage();await popup.goto(origin+'/popup.html');await popup.locator('.mark-legend summary').click();
 const swatches=popup.locator('.mark-legend dt span');
 for(const theme of ['light','dark']){
  if(theme==='dark')await popup.locator('[data-theme-toggle]').click();
  await popup.locator('html.'+theme).waitFor();
  assert.equal(await popup.locator('.mark-legend[open] dd').count(),8);
  const samples=await swatches.evaluateAll(nodes=>nodes.map(node=>{
   const style=getComputedStyle(node);return {kind:node.dataset.markKind,foreground:style.color,background:style.backgroundColor};
  }));
  for(const sample of samples){
   assert.equal(sample.background,cssRgb(markPalette(sample.kind,theme==='dark').background));
   assertAA(sample,theme+' toolbar '+sample.kind);
  }
  const name=`marker-legend-${theme}.png`;await popup.screenshot({path:join(out,name)});report.screenshots.push(name);
 }
 pass('all eight toolbar swatches update in place and meet 4.5:1 after toggling from light to dark');
 assert.deepEqual(report.errors,[]);report.modelRequests=calls;report.passed=true;
}catch(error){report.passed=false;report.failure=error.stack;const ui=context.pages().find(p=>p.url().startsWith(origin));if(ui)report.library=await rpc(ui,'CR_SNAPSHOT').catch(()=>null);report.pages=await Promise.all(context.pages().filter(p=>p.url().startsWith(site)).map(async p=>({url:p.url(),marks:await p.evaluate(()=>[...CSS.highlights].map(([key,h])=>[key,[...h].map(r=>r.toString())])).catch(()=>null)})));console.error(error.stack);await context.pages().at(-1)?.screenshot({path:join(out,'failure.png')}).catch(()=>{});process.exitCode=1;}
finally{await writeFile(join(out,'report.json'),JSON.stringify(report,null,2));await context.close();await new Promise(r=>server.close(r));console.log('REPORT '+out);}

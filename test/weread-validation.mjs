// Production WeRead adapter regression. The fixture and optional public preview
// use a fresh browser profile and a synthetic model service; no real login or
// native note submission is performed. npm run build && npm run test:weread
import {chromium} from 'playwright';
import {cp,mkdir,readFile,writeFile} from 'node:fs/promises';
import {join,resolve} from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import {extensionId} from '../src/shared/extension-id.mjs';
import {markPalette} from '../src/shared/marks.mjs';
import {clickCardControl} from './card-pointer.mjs';

const live=process.argv.includes('--live');
const out=resolve('test-results/weread-'+(live?'live-':'fixture-')+Date.now()),extension=join(out,'extension');
await mkdir(out,{recursive:true});await cp('dist',extension,{recursive:true});
const manifest=JSON.parse(await readFile(join(extension,'manifest.json'),'utf8'));
const origin='chrome-extension://'+extensionId(manifest.key);
const fixtureUrl='https://weread.qq.com/web/reader/context-reader-fixture';
const previewUrl='https://weread.qq.com/web/reader/b9f329705b6af5b9ffcf076k06932ec027e069059b7e512';
const paragraph='It is a truth universally acknowledged, that a single man in possession of a good fortune, must be in want of a wife. The whole paragraph continues beyond the visible page with its original ending.';
const wrappedParagraph='A domain-agnostic reader can follow a phrase across wrapped lines, preserving its original meaning.';
const report={productionAdapter:true,realWeRead:live,realLlm:false,personalProfile:false,checks:[],screenshots:[],errors:[],limitations:[
 'The live preview uses public, unauthenticated reading only and a synthetic model response.',
 'Real account note persistence and authenticated editor behavior require manual acceptance.',
 'Readable 2D fillText is covered; image-only, WebGL, PDF and obfuscated glyph rendering are not represented by this fixture.'
]};
const pass=name=>{report.checks.push(name);console.log('PASS '+name);};
const submitted=[];let calls=0,quickCalls=0,learningCalls=0,context,page,library,learningObserved;
const learningRequest=new Promise(resolve=>{learningObserved=resolve;});
const quickResponse=Promise.withResolvers();
const fixture=`<!doctype html><meta charset="utf-8"><title>WeRead native-selection fixture</title>
<style>
body{margin:0;background:#fafafa;color:#242424;font:16px system-ui}header{padding:14px 24px;display:flex;gap:16px;align-items:center}button,a,textarea{font:inherit}button{padding:8px}main.readerChapterContent{margin:8px 24px}.renderTargetCanvasContainer{display:flex;gap:32px;flex-wrap:wrap}canvas{width:440px;height:570px;max-width:calc(100vw - 48px);background:#fff;border-radius:8px}#preRenderContainer{position:absolute;left:-10000px;top:0;width:440px}.wr-translation{display:none}.reader_toolbar_container{position:fixed;display:flex;width:330px;height:56px;z-index:30;background:#303236;color:white;border-radius:10px;box-shadow:0 3px 14px #0003}.reader_toolbar_container button{width:110px;border:0;background:none;color:inherit}.wr_selection{position:fixed;pointer-events:none;background:#478ce84a;z-index:12}.fixture-native-saved-mark{position:fixed;pointer-events:none;border-bottom:2px solid #d7a000;z-index:11}.reader_float_review_writer{position:fixed;inset:180px 24px auto;z-index:40;background:#fff;color:#242424;padding:20px;box-shadow:0 0 0 9999px #0005}.reader_float_review_writer[hidden]{display:none}.reader_float_review_writer textarea{display:block;width:calc(100% - 20px);min-height:100px;margin:12px 0}.dark{background:#17191b;color:#eceef0}.dark canvas{background:#111315}.dark .reader_float_review_writer{background:#272a2d;color:#eceef0}
</style>
<header><button id="next">Next page</button><button id="redraw">Redraw</button><button id="reset">Reset bitmap</button><a id="fixture-link" href="#native-link">Native link</a><span id="native-count">Native marks: 0</span></header>
<main class="readerChapterContent"><div class="renderTargetCanvasContainer"><canvas width="880" height="1140"></canvas><canvas width="880" height="1140"></canvas></div></main>
<div class="reader_float_search_panel_wrapper" style="position:fixed;inset:0;pointer-events:none"><div class="wr_mask" hidden></div></div>
<div id="preRenderContainer" class="preRenderContainer"><div id="preRenderContent" class="preRenderContent"></div></div><div id="native-selection"></div>
<div class="reader_float_review_writer" hidden><label>Native thought draft<textarea class="reader_float_review_writer_editor_textarea" placeholder="写下这一刻的想法"></textarea></label><button id="close-native-writer">Close native draft</button></div>
<script>
document.body.classList.toggle('dark',matchMedia('(prefers-color-scheme: dark)').matches);
const paragraphs=${JSON.stringify([paragraph,wrappedParagraph,'A second fortune appears here.'])};
window.fixture={nativeStarts:0,nativeMarks:0,nativeThoughts:0,glyphs:[],next:false};let dragStart=null,lastSelected=[];
function dismissNative(){document.getElementById('native-selection').replaceChildren();document.querySelector('[data-wr-role="selectionToolbar"]')?.remove();lastSelected=[];}
function nativeRect(g){const r=g.canvas.getBoundingClientRect(),rx=r.width/440,ry=r.height/570;return {left:r.left+g.x*rx,top:r.top+(g.y-12.5)*ry,right:r.left+(g.x+g.width)*rx,bottom:r.top+(g.y+12.5)*ry,width:g.width*rx,height:25*ry};}
function hit(point){return window.fixture.glyphs.findIndex(g=>{const r=nativeRect(g);return point.x>=r.left-.1&&point.x<r.right+.1&&point.y>=r.top-3&&point.y<=r.bottom+3;});}
function selectedBetween(first,last){const a=hit(first),b=hit(last);if(a<0||b<0)return [];const x=Math.min(a,b),y=Math.max(a,b);if(window.fixture.glyphs[x].canvas!==window.fixture.glyphs[y].canvas)return [];return window.fixture.glyphs.slice(x,y+1);}
function selectionRects(glyphs){const rows=[];for(const g of glyphs){const r=nativeRect(g),prior=rows.at(-1);if(prior&&Math.abs(prior.top-r.top)<1&&prior.canvas===g.canvas)prior.right=r.right;else rows.push({...r,canvas:g.canvas});}return rows.map(r=>({left:r.left+2,top:r.top,width:r.right-r.left,height:r.height}));}
function showNative(glyphs){dismissNative();if(!glyphs.length)return;lastSelected=glyphs;const rects=selectionRects(glyphs),selection=document.getElementById('native-selection');for(const r of rects){const e=document.createElement('div');e.className='wr_selection';Object.assign(e.style,{left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'});selection.append(e);}const menu=document.createElement('div');menu.className='reader_toolbar_container';menu.dataset.wrRole='selectionToolbar';menu.style.left=Math.max(8,Math.min(innerWidth-338,rects[0].left-100))+'px';menu.style.top=Math.max(8,rects[0].top-72)+'px';menu.innerHTML='<button class="toolbarItem underlineBg">马克笔</button><button class="toolbarItem review">写想法</button><button class="toolbarItem wr_copy">复制</button>';menu.querySelector('.underlineBg').onclick=()=>{window.fixture.nativeMarks++;document.getElementById('native-count').textContent='Native marks: '+window.fixture.nativeMarks;for(const r of rects){const e=document.createElement('div');e.className='fixture-native-saved-mark';Object.assign(e.style,{left:r.left+'px',top:r.top+'px',width:r.width+'px',height:r.height+'px'});document.body.append(e);}dismissNative();};menu.querySelector('.review').onclick=()=>{window.fixture.nativeThoughts++;menu.remove();document.querySelector('.reader_float_review_writer').hidden=false;document.querySelector('textarea').focus();};menu.querySelector('.wr_copy').onclick=()=>{window.fixture.copySelected=lastSelected.map(g=>g.text).join('');dismissNative();};document.body.append(menu);}
document.addEventListener('selectstart',event=>event.preventDefault());
document.addEventListener('mousedown',event=>{if(event.target.closest('canvas')){window.fixture.nativeStarts++;dragStart={x:event.clientX,y:event.clientY};}else if(!event.target.closest('[data-wr-role="selectionToolbar"],.reader_float_review_writer,#context-reader-host')){dragStart=null;dismissNative();}});
document.addEventListener('mouseup',event=>{if(!dragStart)return;const first=dragStart;dragStart=null;showNative(selectedBetween(first,{x:event.clientX,y:event.clientY}));});
document.getElementById('close-native-writer').onclick=()=>{document.querySelector('.reader_float_review_writer').hidden=true;dismissNative();};
async function paint(){dismissNative();window.fixture.glyphs=[];const source=document.getElementById('preRenderContent');const texts=window.fixture.next?['A different page with no saved expression.']:paragraphs;const stale=document.createElement('p');stale.dataset.wrCo='100';stale.textContent=paragraphs[0].replace('original ending.','OLD_STALE_ENDING');source.replaceChildren(stale);source.replaceChildren(...texts.map((text,index)=>{const p=document.createElement('p');p.dataset.wrCo=String(100+index*1000);let co=101+index*1000;for(const ch of text){const span=document.createElement('span');span.dataset.wrId='layout';span.dataset.wrRole='text';span.dataset.wrCo=String(co++);span.textContent=ch;p.append(span);}return p;}));const hidden=document.createElement('p');hidden.className='wr-translation';hidden.dataset.wrCo='99999';hidden.textContent='NATIVE_HIDDEN_TRANSLATION must never become explanation context';source.append(hidden);await Promise.resolve();source.replaceChildren();document.querySelectorAll('canvas').forEach((canvas,index)=>{const ctx=canvas.getContext('2d');ctx.setTransform(1,0,0,1,0,0);ctx.clearRect(0,0,canvas.width,canvas.height);ctx.setTransform(2,0,0,2,0,0);ctx.font='20px Georgia';ctx.textBaseline='middle';ctx.fillStyle=document.body.classList.contains('dark')?'#eceef0':'#242424';const lines=window.fixture.next?['A different page with no saved expression.']:index?['A second fortune appears here.']:['It is a truth universally acknowledged,','that a single man in possession of a good','fortune, must be in want of a wife.','A domain-agnostic reader can follow','a phrase across wrapped lines.'];lines.forEach((line,row)=>{let x=28;for(const text of line){ctx.fillText(text,x,60+row*38);const width=ctx.measureText(text).width;window.fixture.glyphs.push({canvas,text,x,y:60+row*38,width});x+=width;}});});}
window.paint=paint;document.getElementById('next').onclick=()=>{window.fixture.next=!window.fixture.next;paint();};document.getElementById('redraw').onclick=paint;document.getElementById('reset').onclick=()=>{dismissNative();for(const c of document.querySelectorAll('canvas'))c.width=c.width;};
let initialPaint=false;const startPaint=()=>{if(!initialPaint){initialPaint=true;requestAnimationFrame(paint);}};
if(new URLSearchParams(location.search).has('early-paint'))document.addEventListener('DOMContentLoaded',startPaint);
else{window.addEventListener('message',event=>{if(event.source===window&&event.origin===location.origin&&event.data?.channel==='context-reader-weread'&&event.data.type==='capture'&&event.data.enabled===true)startPaint();});window.postMessage({channel:'context-reader-weread',type:'ready'},location.origin);}
</script>`;

const server=http.createServer(async(req,res)=>{
 if(req.method==='OPTIONS'){res.writeHead(204,{'Access-Control-Allow-Origin':'*','Access-Control-Allow-Headers':'*'});res.end();return;}
 if(req.method==='GET'){res.writeHead(200,{'Content-Type':'application/json'});res.end(JSON.stringify({data:[{id:'fixture'}]}));return;}
 let body='';for await(const part of req)body+=part;
 try{
  const input=JSON.parse(body),learning=input.text?.format?.type==='json_object';
  const payload=JSON.parse(input.input.slice(input.input.indexOf('{')));calls++;
  if(learning){learningCalls++;learningObserved();}else{quickCalls++;submitted.push(payload);if(!live)await quickResponse.promise;}
  const selected=payload.selected||'fortune';
  const data=learning?{usage:'仅用于验证的学习资料',memory:'合成记忆',etymology:'',etymologySource:'',examples:[{english:'A small fortune.',chinese:'一笔财富。'},{english:'Good fortune.',chinese:'好运。'}]}:{kind:payload.kind,expression:{canonical:selected,surface:selected,kind:selected.includes(' ')?'phrase':'word',ipaUK:'',ipaUS:'',partOfSpeech:'名词',baseMeanings:['合成测试释义'],meaning:'合成测试语境义',note:'本地模拟响应。'},meaning:'用于验证划词流程的合成解释。',explanation:'这是本地测试服务的响应。',uncertainty:'',candidates:[]};
  res.writeHead(200,{'Content-Type':'text/event-stream','Access-Control-Allow-Origin':'*'});res.end('data: '+JSON.stringify({type:'response.output_text.delta',delta:JSON.stringify(data)})+'\n\ndata: '+JSON.stringify({type:'response.completed',response:{usage:{input_tokens:1,output_tokens:1}}})+'\n\n');
 }catch(error){res.writeHead(500);res.end(error.message);}
});
await new Promise(r=>server.listen(0,'127.0.0.1',r));const api='http://127.0.0.1:'+server.address().port;
const rpc=(type,payload={})=>library.evaluate(async({type,payload})=>{const r=await chrome.runtime.sendMessage({type,payload});if(!r?.ok)throw new Error(r?.error||'No extension response');return r.data;},{type,payload});
const mirrorMarks=()=>[...document.querySelectorAll('[data-cr-weread-mark="known"]')].map(row=>({
 text:[...row.children].map(run=>run.dataset.crInk).join(''),rect:row.getBoundingClientRect().toJSON()
}));
const fortuneMarked=count=>{
 const rows=[...document.querySelectorAll('[data-cr-weread-mark="known"]')];
 const hits=rows.filter(row=>[...row.children].map(run=>run.dataset.crInk).join('')==='fortune');
 return count?hits.length===count:hits.length>0;
};
const rgb=hex=>'rgb('+hex.slice(1).match(/../gu).map(c=>parseInt(c,16)).join(', ')+')';
async function card(){await page.locator('#context-reader-host').waitFor({timeout:5000});for(let attempt=0;attempt<150;attempt++){const frame=page.frames().find(f=>f.url().startsWith(origin+'/card.html'));if(frame&&await frame.locator('#close').count()){await frame.locator('.loading-text').waitFor({state:'detached'});await frame.evaluate(()=>document.fonts.ready);await settledCard();return frame;}await page.waitForTimeout(25);}throw new Error('Card iframe did not load');}
async function closeCard(){
 const frame=page.frames().filter(f=>!f.isDetached()&&f.url().startsWith(origin+'/card.html')).at(-1);assert.ok(frame,'a current annotation frame must exist before dismissal');const button=frame.locator('#close');await button.waitFor({state:'visible'});await frame.evaluate(()=>document.fonts.ready);
 const token=crypto.randomUUID();await page.evaluate(token=>{window.__wereadCloseProbe={token,host:document.querySelector('#context-reader-host'),events:[],messages:[],pageEvents:[]};if(!window.__wereadCloseListener){window.__wereadCloseListener=true;window.addEventListener('message',event=>{const d=window.__wereadCloseProbe;if(!d)return;if(event.data?.__wereadCloseProbe===d.token){d.source=event.source;d.events.push(event.data.event);}else if(event.data?.type==='cr-close')d.messages.push({origin:event.origin,currentSource:event.source===d.source,nonce:event.data.nonce});});for(const type of ['pointerdown','pointerup','click'])document.addEventListener(type,event=>{const d=window.__wereadCloseProbe;if(d)d.pageEvents.push({type,x:event.clientX,y:event.clientY,target:event.target?.id||event.target?.tagName});},true);}},token);
 await frame.evaluate(token=>{window.__wereadFrameEvents=[];for(const type of ['pointermove','pointerdown','pointerup','click'])document.addEventListener(type,event=>{const detail={type,id:event.target.id,close:!!event.target.closest('#close'),trusted:event.isTrusted,x:event.clientX,y:event.clientY};window.__wereadFrameEvents.push(detail);parent.postMessage({__wereadCloseProbe:token,event:detail},'*');},{capture:true});},token);
 for(let attempt=0;;attempt++){try{await button.scrollIntoViewIfNeeded();break;}catch(error){if(attempt>=4||!error.message.includes('Element is not attached to the DOM'))throw error;await button.waitFor({state:'visible'});}}
 await settledCard();const owner=await frame.frameElement(),diagnostic={frameCount:page.frames().filter(f=>!f.isDetached()&&f.url().startsWith(origin+'/card.html')).length,parent:await page.evaluate(()=>({scrollY,host:document.querySelector('#context-reader-host').getBoundingClientRect().toJSON()})),iframe:await owner.evaluate(e=>e.getBoundingClientRect().toJSON()),box:await button.boundingBox(),inside:await button.evaluate(e=>{const r=e.getBoundingClientRect();return {rect:r.toJSON(),scrollY,rootScrollTop:document.documentElement.scrollTop,bodyScrollTop:document.body.scrollTop,hit:document.elementFromPoint(r.left+r.width/2,r.top+r.height/2)?.outerHTML};})};(report.closeDiagnostics||=[]).push(diagnostic);
 try{
  await clickCardControl(page,frame,'#close');
  await page.waitForFunction(()=>window.__wereadCloseProbe.events.some(e=>e.type==='click'),null,{timeout:3000});
  const events=await page.evaluate(()=>window.__wereadCloseProbe.events);
  assert.deepEqual(events.filter(e=>e.type!=='pointermove').map(e=>[e.type,e.close,e.trusted]),[['pointerdown',true,true],['pointerup',true,true],['click',true,true]],'the real press, release and click must reach #close');
  await page.mouse.move(1,1);
  await page.locator('#context-reader-host').waitFor({state:'detached'});
 }
 finally{Object.assign(diagnostic,await page.evaluate(box=>{const d=window.__wereadCloseProbe,hit=box&&document.elementFromPoint(box.x+box.width/2,box.y+box.height/2);return {events:d.events,messages:d.messages,pageEvents:d.pageEvents,parentHit:hit?.id||hit?.tagName,hostPresent:!!document.querySelector('#context-reader-host'),sameHost:document.querySelector('#context-reader-host')===d.host};},diagnostic.box));if(!frame.isDetached())diagnostic.frameEvents=await frame.evaluate(()=>window.__wereadFrameEvents).catch(()=>null);}
}
async function wordRange(wanted){return page.evaluate(wanted=>{for(const scope of document.querySelectorAll('[data-cr-weread-scope]')){const nodes=[],walker=document.createTreeWalker(scope,NodeFilter.SHOW_TEXT);let node,raw='';while(node=walker.nextNode()){nodes.push({node,at:raw.length});raw+=node.textContent;}let normalized='',offsets=[],space=false;for(let i=0;i<raw.length;i++){if(/\s/.test(raw[i])){if(!space){normalized+=' ';offsets.push(i);}space=true;}else{normalized+=raw[i];offsets.push(i);space=false;}}const at=normalized.indexOf(wanted);if(at<0)continue;const from=offsets[at],end=offsets[at+wanted.length-1]+1,first=nodes.findLast(n=>n.at<=from),last=nodes.findLast(n=>n.at<end),range=document.createRange();range.setStart(first.node,from-first.at);range.setEnd(last.node,end-last.at);const a=first.node.parentElement.closest('[data-cr-weread-glyph]'),b=last.node.parentElement.closest('[data-cr-weread-glyph]');if(!a||!b)continue;return{text:range.toString(),first:a.getBoundingClientRect().toJSON(),last:b.getBoundingClientRect().toJSON(),scope:raw};}return null;},wanted);}
async function nativeDrag(wanted){const target=await wordRange(wanted);assert.ok(target,'Visible mirror is missing '+wanted);await page.mouse.move(target.first.x+Math.min(1,target.first.width/4),target.first.y+target.first.height/2);await page.mouse.down();await page.mouse.move(target.last.right-Math.min(1,target.last.width/4),target.last.y+target.last.height/2,{steps:20});await page.mouse.up();await page.locator('[data-wr-role="selectionToolbar"]').waitFor({state:'visible'});assert.equal(await page.evaluate(()=>getSelection().toString()),'');return target;}
async function dismissNative(){const c=await page.locator('canvas').first().boundingBox();await page.mouse.click(c.x+10,c.y+c.height-20);await page.mouse.move(1,1);await page.locator('[data-wr-role="selectionToolbar"]').waitFor({state:'hidden'});await page.waitForFunction(()=>{const root=document.querySelector('#context-reader-weread-text');return root&&getComputedStyle(root).opacity==='1';});await page.locator('#context-reader-host').waitFor({state:'detached'});}
async function snapshot(name){const path=join(out,name+'.png');await page.screenshot({path});report.screenshots.push(path);}
async function noToolbarOverlap(){const [a,b]=await Promise.all([page.locator('#context-reader-host').boundingBox(),page.locator('[data-wr-role="selectionToolbar"]').boundingBox()]);assert.ok(a&&b);assert.ok(a.x+a.width<=b.x||b.x+b.width<=a.x||a.y+a.height<=b.y||b.y+b.height<=a.y,'ContextReader must leave the native toolbar uncovered');}
async function settledCard(){await page.locator('#context-reader-host').evaluate(async host=>{let last='',stable=0;for(let n=0;n<120;n++){await new Promise(requestAnimationFrame);const r=host.getBoundingClientRect(),next=[r.x,r.y,r.width,r.height].join(',');stable=next===last?stable+1:0;last=next;if(stable>=6)return;}throw new Error('Reader card geometry did not settle');});}
async function notifyPage(){await library.evaluate(async()=>{const tabs=await chrome.tabs.query({url:'https://weread.qq.com/*'});await Promise.all(tabs.map(t=>chrome.tabs.sendMessage(t.id,{type:'CR_INDEX_CHANGED'})));chrome.runtime.sendMessage({type:'CR_LIBRARY_CHANGED'}).catch(()=>{});});}
// A DOMRect alone passed even when the compositor kept the old pixels on screen.
async function checkPixels(name,rect,previous){
 const path=join(out,name+'.png'),png=await page.screenshot({path});report.screenshots.push(path);
 const result=await page.evaluate(async({png,rect,previous,palette})=>{
  const image=new Image();image.src='data:image/png;base64,'+png;await image.decode();
  const canvas=document.createElement('canvas');canvas.width=image.width;canvas.height=image.height;
  const ctx=canvas.getContext('2d');ctx.drawImage(image,0,0);
  const scale=image.width/innerWidth;
  function sample(box){
   const x=Math.ceil((box.left+1)*scale),y=Math.floor(box.top*scale);
   const w=Math.floor((box.right-1)*scale)-x,h=Math.ceil(box.bottom*scale)-y;
   const {data}=ctx.getImageData(x,y,w,h);
   const columns={background:0,ink:0,underline:0};
   for(let i=0;i<w;i++){
    const colors=new Set();
    for(let j=0;j<h;j++){
     const index=4*(i+w*j);colors.add((data[index]<<16)|(data[index+1]<<8)|data[index+2]);
    }
    for(const key of Object.keys(columns))if(colors.has(parseInt(palette[key].slice(1),16)))columns[key]++;
   }
   return {width:w,...columns};
  }
  return {now:sample(rect),old:previous&&sample(previous)};
 },{png:png.toString('base64'),rect,previous,palette:markPalette('known',false)});
 assert.equal(result.now.background,result.now.width,name+': continuous background across every glyph');
 assert.equal(result.now.underline,result.now.width,name+': uninterrupted underline');
 assert.ok(result.now.ink>0,name+': highlighted text must remain legible');
 if(previous)assert.equal(result.old.background,0,'no frozen highlight at the old viewport position');
}
async function verifyLayout(){
 await page.evaluate(()=>{
  document.body.style.minHeight='2100px';document.querySelector('main').style.paddingTop='370px';
  window.originalWords=[...document.querySelectorAll('[data-cr-weread-glyph]')].filter(el=>el.textContent==='fortune').map(el=>el.firstChild);
 });
 const check=async()=>{
  const words=await page.evaluate(async()=>{
   await new Promise(resolve=>requestAnimationFrame(()=>requestAnimationFrame(resolve)));
   const rows=[...document.querySelectorAll('[data-cr-weread-mark="known"]')];
   return rows.map((row,i)=>{
    const canvas=document.querySelectorAll('canvas')[i],rect=canvas.getBoundingClientRect(),box=row.getBoundingClientRect();
    const node=originalWords[i];
    return {stable:node?.isConnected&&node.data==='fortune',rect:box.toJSON(),
     aligned:Math.abs(box.top-rect.top-(i?60:136)+10)<6&&Math.abs(box.left-node.parentElement.getBoundingClientRect().left)<1,
     native:document.elementFromPoint(box.left+box.width/2,box.top+box.height/2)===canvas};
   });
  });
  assert.equal(words.length,2);
  for(const word of words)assert.ok(word.stable&&word.aligned,JSON.stringify(word));
  return words[0];
 };
 const before=await check();assert.ok(before.native);await checkPixels('before-scroll',before.rect);
 await page.evaluate(()=>scrollBy(0,350));
 const after=await check();assert.ok(after.native);assert.equal(before.rect.top-after.rect.top,350);
 await checkPixels('after-scroll',after.rect,before.rect);
 assert.equal(await page.evaluate(()=>[...CSS.highlights.values()].some(h=>[...h].some(r=>r.startContainer.parentElement.closest('[data-cr-weread-scope]')))),false);
 await page.mouse.move(after.rect.left+after.rect.width/2,after.rect.top+after.rect.height/2);
 const hover=await card();await hover.locator('.term-title').filter({hasText:'fortune'}).waitFor();await closeCard();
 pass('350px scroll moves actual highlight pixels with the canvas, leaves no ghost and preserves native targeting and hover');
 await page.setViewportSize({width:960,height:720});await check();
 await page.evaluate(()=>{scrollTo(0,0);document.querySelector('main').style.removeProperty('padding-top');});
 await page.setViewportSize({width:1480,height:1000});await check();
 await nativeDrag('fortune');await card();
 const side=await page.locator('#context-reader-host').boundingBox(),last=await page.locator('canvas').last().boundingBox();
 assert.ok(side.x>=last.x+last.width,'the empty right margin is preferred over the next lines');
 await page.keyboard.press('Escape');await page.locator('#context-reader-host').waitFor({state:'detached'});
 assert.ok(await page.locator('.wr_selection').count());
 assert.equal(await page.locator('#context-reader-weread-text').evaluate(el=>getComputedStyle(el).opacity),'1');
 await dismissNative();
 await page.setViewportSize({width:1280,height:1000});
 await page.evaluate(()=>document.body.style.removeProperty('min-height'));
 pass('scroll and responsive reflow preserve live word nodes, single-height ranges, sidebar placement and visible marks after Escape');
}

async function verifyHorizontal(){
 page=await context.newPage();
 await page.addInitScript(extensionOrigin=>{
  if(location.origin===extensionOrigin)window.addEventListener('message',e=>{
   if(e.source===parent&&e.data.type==='cr-init')window.cardRequest=e.data.payload.request;
  });
 },origin);
 await page.goto(fixtureUrl);
 await page.waitForFunction(fortuneMarked,2);
 await page.evaluate(()=>{
  document.querySelector('#preRenderContainer').remove();
  document.body.classList.add('wr_horizontalReader','wr_whiteTheme');
  document.body.style.cssText='color:rgb(238,240,244);background:transparent';
  const chapter=document.createElement('div');chapter.className='readerCatalog_list_item_selected';chapter.textContent='Chapter One';document.body.append(chapter);
  fixture.glyphs=[];
  for(const canvas of document.querySelectorAll('canvas')){
   canvas.style.display='none';canvas.width=canvas.width;
   const ctx=canvas.getContext('2d');ctx.scale(2,2);ctx.font='20px Georgia';ctx.textBaseline='middle';
   if(canvas!==document.querySelector('canvas')){
    canvas.style.fontFamily='monospace';ctx.font='20px "Unloaded book face"';
   }
   let x=28;
   for(const text of ['A',' ','littl','e',' ','fi','e','l','d',' ','f','o','r','t','u','n','e','.']){
    ctx.fillText(text,x,60);const width=ctx.measureText(text).width;fixture.glyphs.push({canvas,text,x,y:60,width});
    x+=width+.375; // Fractional tracking forces separate glyph runs at DPR two.
   }
  }
  for(let i=0;i<24;i++){
   const probe=document.createElement('canvas').getContext('2d');probe.font='14px Arial';probe.fillText('abcdefghijklmnopqrstuvwxyz',0,10);probe.fillRect(0,0,20,20);
  }
 });
 await page.waitForFunction(()=>!document.querySelector('[data-cr-weread-glyph]'));
 await page.evaluate(()=>document.querySelectorAll('canvas').forEach(c=>c.style.removeProperty('display')));
 await page.waitForFunction(fortuneMarked,2);
 assert.equal(await page.locator('[data-cr-weread-canvas]').count(),2);
 const widths=await page.evaluate(()=>{
  const marks=[...document.querySelectorAll('[data-cr-weread-mark="known"]')];
  return [...document.querySelectorAll('canvas')].map(canvas=>{
   const run=fixture.glyphs.filter(g=>g.canvas===canvas).slice(-8,-1).map(nativeRect);
   const mirror=marks.map(r=>r.getBoundingClientRect()).find(r=>Math.abs(r.left-run[0].left)<1);
   return [mirror.width,run.at(-1).right-run[0].left];
  });
 });
 for(const [mirror,native] of widths)assert.ok(Math.abs(mirror-native)<1,`word width ${mirror} must match canvas ${native} even with a missing font`);
 const rows=await page.evaluate(mirrorMarks);assert.equal(rows.length,2);
 await checkPixels('fractional-runs',rows[0].rect);
 pass('fractionally spaced runs paint as a single solid word with an unbroken underline');
 const selectRun=async()=>{
  const box=await page.evaluate(()=>nativeRect(fixture.glyphs.find(g=>g.text==='littl')));
  await page.mouse.move(box.left+1,box.top+10);await page.mouse.down();
  await page.mouse.move(box.left+box.width/2,box.top+10,{steps:8});await page.mouse.up();
  const frame=await card();assert.equal(await frame.locator('.selection-preview').innerText(),'little');
  await frame.getByText('已补全选区里截断的词。',{exact:true}).waitFor();
  const request=await frame.evaluate(()=>window.cardRequest);await closeCard();await dismissNative();return request;
 };
 const first=await selectRun();assert.match(first.source.title,/Chapter One/);assert.equal(first.context,'A little field fortune.');
 await page.evaluate(()=>document.querySelector('.readerCatalog_list_item_selected').textContent='Chapter Two');
 const second=await selectRun();assert.notEqual(first.source.url,second.source.url);assert.equal(page.url(),fixtureUrl);
 const palette=async dark=>{
  const {background,ink,underline}=markPalette('known',dark);
  await page.waitForFunction(expected=>{
   const row=document.querySelector('[data-cr-weread-mark="known"]');if(!row)return false;
   const style=getComputedStyle(row);
   return style.backgroundColor===expected.background&&style.borderBottomColor===expected.underline&&
    getComputedStyle(row.firstElementChild,'::before').color===expected.ink;
  },{background:rgb(background),ink:rgb(ink),underline:rgb(underline)});
 };
 await palette(false);
 await page.evaluate(()=>{document.body.classList.remove('wr_whiteTheme');document.querySelector('main').style.backgroundColor='rgb(16,17,18)';});
 await palette(true);
 await page.evaluate(()=>{
  const panel=document.createElement('div');panel.className='wr_float_panel_container';
  panel.innerHTML='<div class="reader_float_panel_reviewDetail" style="position:fixed;top:380px;left:30px;background:white;color:black;font:24px Georgia"><span id="review-word">fortune</span></div>';
  document.body.append(panel);
 });
 await page.waitForFunction(()=>[...CSS.highlights.get('context-reader-known')].some(r=>r.startContainer.parentElement.id==='review-word'));
 await page.locator('#review-word').hover();const frame=await card();await frame.locator('.term-title').filter({hasText:'fortune'}).waitFor();
 await closeCard();await page.close();
 pass('prepainted dual columns survive detached font probes; merged run snaps to a word, chapter anchors, white-theme sampling and read-only review hover stay distinct');
}

async function waitSaved(){
 await Promise.race([learningRequest,new Promise((_,reject)=>{const timer=setTimeout(()=>reject(new Error('Learning request did not reach synthetic service')),30000);timer.unref();})]);
 // Await each RPC before testing its result, rather than a truthy Promise.
 const deadline=Date.now()+30000;let ready=false;
 while(Date.now()<deadline){ready=(await rpc('CR_SNAPSHOT')).entries.some(e=>e.canonical==='fortune'&&e.learning.status==='ready');if(ready)break;await new Promise(resolve=>setTimeout(resolve,25));}
 assert.ok(ready,'the saved fortune entry must finish its learning request');await page.waitForFunction(fortuneMarked);assert.equal(quickCalls,1);assert.equal(learningCalls,1);
}

try{
 // The extension card runs in a separate renderer. Emulating DPR on just
 // the tab gives it half the correct viewport on a 1x headless display.
 context=await chromium.launchPersistentContext(join(out,'profile'),{channel:'chromium',headless:true,ignoreDefaultArgs:['--disable-extensions'],viewport:{width:1280,height:1000},deviceScaleFactor:2,args:['--accept-lang=zh-CN','--force-device-scale-factor=2','--load-extension='+extension,'--disable-extensions-except='+extension]});
 context.on('page',p=>p.on('pageerror',e=>report.errors.push(e.message)));
 await context.route('**/api.openai.com/**',route=>route.abort());
 if(!live)await context.route('https://weread.qq.com/**',route=>route.fulfill({status:200,contentType:'text/html;charset=utf-8',body:fixture}));
 if(!live)await context.addInitScript(()=>window.addEventListener('message',event=>{if(event.source===window&&event.data?.channel==='context-reader-weread'&&event.data.type==='snapshot')window.__wereadValidationSnapshot=event.data;}));
 library=await context.newPage();await library.goto(origin+'/library.html');await rpc('CR_SAVE_SETTINGS',{mode:'api',apiKey:'WEREAD_FIXTURE_ONLY',baseUrl:api+'/v1',model:'fixture',protocol:'responses',rememberKey:true});
 if(!live){
  const worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');await worker.evaluate(()=>{const get=chrome.storage.local.get.bind(chrome.storage.local),barrier=new Promise(resolve=>globalThis.__releaseWereadPolicy=resolve);globalThis.__wereadPolicyGet=get;globalThis.__wereadPolicyReads=0;chrome.storage.local.get=async key=>{if(key==='readingDisabledOrigins'){globalThis.__wereadPolicyReads++;await barrier;}return get(key);};});
  page=await context.newPage();try{await page.goto(fixtureUrl+'?early-paint',{waitUntil:'domcontentloaded'});await page.waitForFunction(()=>window.fixture.glyphs.length>0);assert.ok(await worker.evaluate(async()=>{for(let n=0;n<100;n++){if(globalThis.__wereadPolicyReads>0)return true;await new Promise(r=>setTimeout(r,10));}return false;}),'the startup policy read must be held until after the first paint');assert.equal(await page.locator('[data-cr-weread-glyph]').count(),0);}finally{await worker.evaluate(()=>{chrome.storage.local.get=globalThis.__wereadPolicyGet;globalThis.__releaseWereadPolicy();delete globalThis.__wereadPolicyGet;delete globalThis.__releaseWereadPolicy;});}
  const tabId=await library.evaluate(async url=>(await chrome.tabs.query({url:'https://weread.qq.com/*'})).find(t=>t.url===url).id,page.url());let state;const deadline=Date.now()+5000;while(Date.now()<deadline){state=await library.evaluate(tabId=>chrome.tabs.sendMessage(tabId,{type:'CR_PAGE_STATE'}),tabId).catch(()=>null);if(state?.readingSupport?.needsRefresh)break;await page.waitForTimeout(25);}
  assert.equal(state?.readingSupport?.needsRefresh,true,'late policy must report that the existing bitmap needs a new draw');report.latePolicyState=state;assert.equal(state.readingSupport.ready,false);assert.equal(await page.locator('[data-cr-weread-glyph]').count(),0);assert.deepEqual(await page.evaluate(()=>window.__wereadValidationSnapshot.canvases),[]);assert.equal(calls,0);
  const popup=await context.newPage();await worker.evaluate(id=>chrome.tabs.update(id,{active:true}),tabId);await popup.goto(origin+'/popup.html');await popup.locator('#site-hint').filter({hasText:'尚未捕获正文'}).waitFor();await popup.close();
  await page.locator('#redraw').click();await page.waitForFunction(()=>[...document.querySelectorAll('[data-cr-weread-scope]')].some(p=>p.textContent.includes('fortune')));assert.equal((await library.evaluate(tabId=>chrome.tabs.sendMessage(tabId,{type:'CR_PAGE_STATE'}),tabId)).readingSupport.ready,true);assert.equal(calls,0);await page.close();pass('early paint before delayed site policy stays uncaptured, shows refresh guidance and recovers on explicit redraw without inference');
 }
 page=await context.newPage();await page.goto(live?previewUrl:fixtureUrl,{waitUntil:'domcontentloaded',timeout:60000});
 await page.waitForFunction(()=>[...document.querySelectorAll('[data-cr-weread-scope]')].some(p=>p.textContent.includes('fortune')),null,{timeout:45000});
 assert.equal(await page.locator('#context-reader-weread-text [data-cr-weread-glyph]').evaluateAll(es=>es.every(e=>getComputedStyle(e).pointerEvents==='none')),true);
 assert.equal(calls,0);pass('shipped document-start adapter captures readable canvas text without model calls or pointer interception');
 await nativeDrag('fortune');let frame=await card();assert.equal(await frame.locator('.selection-preview').innerText(),'fortune');await noToolbarOverlap();assert.equal(calls,0);
 if(!live)assert.equal(await page.evaluate(()=>window.fixture.nativeStarts),1);
 pass('native selection stays active, excludes adjacent comma, and opens the existing card beside the native toolbar');await snapshot('native-selection');
 if(!live){
  const button=frame.locator('#run');await frame.evaluate(()=>window.__pressedControl=document.querySelector('#run'));const box=await button.boundingBox();await page.mouse.move(box.x+box.width/2,box.y+box.height/2);await page.mouse.down();await notifyPage();await page.waitForTimeout(180);assert.equal(await frame.evaluate(()=>window.__pressedControl===document.querySelector('#run')),true);await page.mouse.up();
  pass('background notifications preserve a pressed explain control and its click');
  try{
   await page.waitForFunction(()=>document.querySelector('[data-cr-weread-mark="pending"]'));
   assert.equal(await page.locator('[data-cr-weread-mark="pending"]').count(),1,'only the submitted occurrence is pending');
  }finally{quickResponse.resolve();}
 }else await frame.locator('#run').click();
 await waitSaved();assert.equal(calls,2);assert.equal(submitted[0].selected,'fortune');assert.equal(new URL(submitted[0].source.url).hostname,'weread.qq.com');
 if(!live){assert.equal(submitted[0].context,paragraph);assert.equal(submitted[0].sentence,paragraph.slice(0,paragraph.indexOf('. The whole')+1));assert.equal(submitted[0].context.includes('NATIVE_HIDDEN_TRANSLATION'),false);assert.ok(submitted[0].context.includes('original ending.'));}
 const saved=await rpc('CR_SNAPSHOT'),savedContext=saved.contexts.find(c=>c.surface==='fortune');assert.equal(savedContext.source.url,live?previewUrl:fixtureUrl);
 report.explanation={selected:submitted[0].selected,context:submitted[0].context,source:submitted[0].source};pass('explicit explanation stores original source and full original paragraph beyond visible lines, excluding hidden translations');
 await closeCard();await dismissNative();
 if(!live){
  await page.waitForFunction(()=>document.querySelectorAll('[data-cr-weread-mark="dimmed"]').length===1);
  assert.equal(await page.locator('[data-cr-weread-mark="dimmed"] [data-cr-ink]').count(),0);
  assert.deepEqual((await page.evaluate(mirrorMarks)).map(m=>m.text),['fortune']);
  await rpc('CR_SET_READING_PREFERENCES',{dimRepeats:false});
  await page.waitForFunction(fortuneMarked,2);
 }
 const marks=await page.evaluate(mirrorMarks);assert.ok(marks.length>=1);
 if(!live){
  assert.deepEqual(marks.map(m=>m.text),['fortune','fortune']);
  assert.equal(await page.locator('[data-cr-weread-mark="pending"]').count(),0);
  pass('the submitted occurrence alone receives a task row and completion replaces it with known words');
 }
 report.markCount=marks.length;
 const r=marks[0].rect;await page.mouse.move(r.x+r.width/2,r.y+r.height/2);frame=await card();await frame.locator('.term-title').filter({hasText:'fortune'}).waitFor();assert.equal(calls,2);pass('saved words highlight and hover reads the existing card with zero inference');await snapshot('saved-hover');await closeCard();
 if(!live){
  await verifyLayout();
  await nativeDrag('fortune');await card();await page.locator('[data-wr-role="selectionToolbar"] .underlineBg').click();assert.equal(await page.evaluate(()=>window.fixture.nativeMarks),1);await page.locator('#context-reader-host').waitFor({state:'detached'});assert.equal(calls,2);pass('native marker handler runs unchanged and dismisses the ContextReader card');
  await nativeDrag('fortune');await card();await page.locator('[data-wr-role="selectionToolbar"] .review').click();await page.locator('#context-reader-host').waitFor({state:'detached'});const editor=page.locator('.reader_float_review_writer_editor_textarea');await editor.fill('Native draft survives background updates');await notifyPage();assert.equal(await editor.inputValue(),'Native draft survives background updates');assert.equal(await page.evaluate(()=>window.fixture.nativeThoughts),1);await page.locator('#close-native-writer').click();assert.equal(calls,2);pass('native thought editor keeps focus and draft through background updates without any note submission');
  const sentence=paragraph.slice(0,paragraph.indexOf('. The whole')+1);
  await rpc('CR_IMPORT',{version:1,entries:[
   {id:'phrase-fixture',canonical:'follow a phrase',aliases:[],kind:'phrase',baseMeanings:['合成短语']},
   {id:'nested-fixture',canonical:'a phrase',aliases:[],kind:'phrase',baseMeanings:['嵌套短语']}],contexts:[],
   snippets:[{hash:'wr-sentence',text:sentence,context:paragraph,sentence,before:'',after:paragraph.slice(sentence.length).trim(),meaning:'合成句段',source:{url:fixtureUrl,title:'WeRead'}}]});
  await page.waitForFunction(()=>document.querySelectorAll('[data-cr-weread-mark="passage"]').length===3);
  const contents=kind=>page.locator(`[data-cr-weread-mark="${kind}"]`).evaluateAll(rows=>rows.map(row=>[...row.children].map(el=>el.dataset.crInk).join('')));
  assert.deepEqual(await contents('phrase'),['follow','a phrase','a phrase']);
  assert.deepEqual(await contents('overlap'),['a phrase']);
  await nativeDrag('follow a phrase');frame=await card();assert.equal(await frame.locator('.selection-preview').innerText(),'follow a phrase');assert.equal(await frame.locator('#run').innerText(),'解释此处');assert.equal(calls,2);await closeCard();await dismissNative();pass('saved passages and phrases have one box per line and native selection remains exact across wrapping');
  await page.locator('#fixture-link').click();assert.ok(page.url().endsWith('#native-link'));pass('pointer-transparent mirror preserves native links');
  await page.locator('#next').click();await page.waitForFunction(()=>[...document.querySelectorAll('[data-cr-weread-scope]')].some(p=>p.textContent.includes('different page')));await page.waitForFunction(()=>!document.querySelector('[data-cr-weread-mark]'));await page.locator('#next').click();await page.waitForFunction(fortuneMarked,2);pass('canvas page reuse removes stale text and restores saved marks on return');
  const noMirror=()=>!document.querySelector('[data-cr-weread-glyph],[data-cr-weread-mark]')&&!CSS.highlights.get('context-reader-known')?.size;
  await page.locator('#reset').click();await page.waitForFunction(noMirror);await page.locator('#redraw').click();await page.waitForFunction(fortuneMarked,2);pass('equal-size bitmap resets clear stale text before redraw');
  const tabId=await library.evaluate(async()=>{const tabs=await chrome.tabs.query({url:'https://weread.qq.com/*'});return tabs[0].id;});
  const toggle=()=>library.evaluate(id=>chrome.tabs.sendMessage(id,{type:'CR_TOGGLE_MARKS'}),tabId);
  await toggle();assert.equal(await page.locator('[data-cr-weread-mark]').count(),0);
  await toggle();await page.waitForFunction(fortuneMarked,2);
  await rpc('CR_SET_SITE_ENABLED',{tabId,enabled:false});await page.waitForFunction(noMirror);await page.locator('#redraw').click();assert.equal(await page.locator('[data-cr-weread-glyph]').count(),0);await rpc('CR_SET_SITE_ENABLED',{tabId,enabled:true});await page.locator('#redraw').click();await page.waitForFunction(fortuneMarked,2);assert.equal(calls,2);pass('mark toggle and origin opt-out remove overlays and re-enable restores marks without model requests');
  const beforeTasks=(await rpc('CR_TASK_LIST')).length;await page.evaluate(()=>{const forged={kind:'term',selected:'malicious bridge request',sentence:'untrusted page',context:'untrusted page',source:{url:location.href,title:document.title}};window.postMessage({type:'CR_SUBMIT',payload:forged},location.origin);window.postMessage({channel:'context-reader-weread',type:'snapshot',page:location.pathname,revision:999999999,canvases:[{fontFamily:'invalid',glyphs:[{text:'forged',font:'20px Georgia',scaleX:NaN,scaleY:1}]}],request:forged},location.origin);window.postMessage({channel:'context-reader-weread',type:'submit',request:forged},location.origin);});await notifyPage();assert.equal((await rpc('CR_TASK_LIST')).length,beforeTasks);assert.equal(calls,2);pass('malformed page bridge messages cannot submit model tasks');
  // A fresh navigation per viewport/theme tests the real reading path without
  // changing DevTools device metrics on a previously active cross-process card.
  await page.close();
  await verifyHorizontal();
  for(const colorScheme of ['light','dark'])for(const width of [1280,390]){
    await library.evaluate(appearance=>chrome.storage.local.set({appearance}),colorScheme);
    page=await context.newPage();
    if(page.viewportSize().width!==width)await page.setViewportSize({width,height:1000});
    await page.emulateMedia({colorScheme});
    await page.goto(fixtureUrl,{waitUntil:'domcontentloaded'});
    await page.waitForFunction(fortuneMarked,2);
    await page.waitForFunction(()=>{const c=document.querySelector('canvas'),g=document.querySelector('[data-cr-weread-glyph]');if(!c||!g)return false;const r=c.getBoundingClientRect();return Math.abs(g.getBoundingClientRect().left-r.left-28*r.width/440)<1.5;});
    const target=await wordRange('fortune'),expected=await page.locator('canvas').first().evaluate(c=>{const r=c.getBoundingClientRect();return{x:r.left+28*r.width/440,y:r.top+136*r.height/570};});
    assert.ok(Math.abs(target.first.x-expected.x)<1.5);
    assert.ok(Math.abs(target.first.y+target.first.height/2-expected.y)<5);
    await nativeDrag('fortune');
    frame=await card();
    assert.equal(await frame.locator('html').getAttribute('data-theme'),colorScheme);
    await noToolbarOverlap();
    await snapshot(colorScheme+'-'+width);
    await closeCard();
    await dismissNative();
    if(colorScheme!=='dark'||width!==390)await page.close();
  }
  await nativeDrag('fortune');frame=await card();await frame.evaluate(()=>{window.__wereadExpandClicks=0;document.addEventListener('click',event=>{if(event.target.closest('#expand'))window.__wereadExpandClicks++;},true);});await frame.locator('#expand').click();assert.equal(await frame.evaluate(()=>window.__wereadExpandClicks),1,'the native mouse click must reach the settled expand control');await frame.locator('.reading-card.is-expanded').waitFor();await settledCard();await noToolbarOverlap();assert.equal(await frame.locator('#close').isVisible(),true);await notifyPage();assert.equal(await frame.locator('.reading-card.is-expanded').count(),1);await closeCard();await dismissNative();
  assert.equal(calls,2);pass('DPR-two geometry, light/dark themes and narrow native toolbar coexistence remain aligned');pass('expanded narrow cards settle beside native actions and preserve their state on background updates');
 }
 await page.reload({waitUntil:'domcontentloaded'});await page.waitForFunction(fortuneMarked,null,{timeout:45000});assert.equal(calls,2);pass('reload restores shipped capture and saved highlights without inference');
 if(!live){await page.evaluate(()=>{history.pushState({},'', '/web/shelf');document.querySelector('.readerChapterContent').remove();});await page.waitForFunction(()=>!document.querySelector('#context-reader-weread-text')&&!CSS.highlights.get('context-reader-known')?.size);assert.equal(calls,2);pass('SPA navigation away from the reader clears captured text and all stale highlights');}
 if(!live)assert.deepEqual(report.errors,[]);report.passed=true;
}catch(error){report.passed=false;report.failure=error.stack;console.error(error.stack);if(page){await snapshot('failure').catch(()=>{});report.adapter=await page.locator('#context-reader-weread-text').evaluate(e=>({status:{...e.dataset},text:e.textContent.slice(0,1200)})).catch(()=>null);report.native=await page.locator('.wr_selection').evaluateAll(es=>es.map(e=>e.getBoundingClientRect().toJSON())).catch(()=>null);if(!live)report.captureSnapshot=await page.evaluate(()=>window.__wereadValidationSnapshot).catch(()=>null);}process.exitCode=1;
}finally{report.modelRequests=calls;report.quickRequests=quickCalls;report.learningRequests=learningCalls;await writeFile(join(out,'report.json'),JSON.stringify(report,null,2));console.log('REPORT '+join(out,'report.json'));await context?.close();await new Promise(r=>server.close(r));}

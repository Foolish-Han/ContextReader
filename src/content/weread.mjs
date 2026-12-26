import {safeUrl,norm} from '../shared/core.mjs';
import {markTypes,markPalette} from '../shared/marks.mjs';
import {buildWeReadScopes,rectsForWeReadRange,selectionFromWeReadRects,requestForWeReadSelection,locateWeReadRequest} from './weread-text.mjs';

const CHANNEL='context-reader-weread',ROOT='context-reader-weread-text';
const READER_SURFACE='.readerChapterContent,.renderTargetCanvasContainer';
const CANVASES='.readerChapterContent canvas,.renderTargetCanvasContainer canvas';
const CHAPTER='.readerCatalog_list_item_selected,.readerTopBar_chapterName,[data-wr-role="chapterTitle"]';
const TOOLBAR='[data-wr-role="selectionToolbar"],.reader_toolbar_container,.review_section_toolbar_wrapper';
const REVIEW='.reader_float_panel_reviewDetail,.readerReviewDetailPanel,.reader_float_review_with_range_panel_wrapper,.reader_float_top_reviews_panel_wrapper';
const WRITER='.reader_float_review_writer,.readerWriteReviewPanel';
const PANEL='.wr_dialog,[role="dialog"],.wr_float_panel_container > *,.reader_float_search_panel_wrapper,.wr_mask_Show,.font-panel-content';
const CONTROLS='.readerTopBar,.readerControls,.renderTarget_pager';
const EDITOR='input,textarea,select,[contenteditable]:not([contenteditable="false"])';
const own=node=>!!(node.nodeType===1?node:node.parentElement)?.closest('#'+ROOT+',#context-reader-host');
const rectOf=e=>e.getBoundingClientRect();
const visible=e=>{const r=rectOf(e),s=getComputedStyle(e);return r.width>0&&r.height>0&&s.visibility==='visible'&&s.opacity!=='0';};
// WeRead keeps full-page, pointer-transparent panel shells mounted even
// when closed. Native selection boxes and canvases need no pointer target.
const interactive=e=>visible(e)&&getComputedStyle(e).pointerEvents!=='none';
const boxes=(selector,accept=visible)=>[...document.querySelectorAll(selector)].filter(accept).map(rectOf);
const union=rects=>{const left=Math.min(...rects.map(r=>r.left)),top=Math.min(...rects.map(r=>r.top)),right=Math.max(...rects.map(r=>r.right)),bottom=Math.max(...rects.map(r=>r.bottom));return {left,top,right,bottom,width:right-left,height:bottom-top};};
export const getWeReadAdapter=()=>globalThis.__contextReaderWeReadAdapter;

// Keep the searchable mirror transparent. Only ordinary row boxes paint over
// the canvas; generated ink never adds text to a range across two pages.
function markStyles(kinds,dark,intensity){
 const row=`#${ROOT} [data-cr-weread-mark]`;
 const unit=length=>`calc(${length} * var(--cr-bitmap-unit))`;
 return `${row}{all:initial;position:absolute;pointer-events:none;user-select:none;overflow:clip;}
 ${row} [data-cr-ink]::before{content:attr(data-cr-ink);}
 `+kinds.map(kind=>{
  const type=markPalette(kind==='dimmed'?'known':kind,dark,intensity,kind==='dimmed');
  const {background,ink,underline}=type;
  const line=type.line==='wavy'?
   `background-image:url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns="http://www.w3.org/2000/svg" width="8" height="4"><path d="M0 3 Q2 0 4 3 T8 3" fill="none" stroke="${underline}" stroke-width="1.5"/></svg>`)}");background-repeat:repeat-x;background-position:left bottom;background-size:${unit('8px')} ${unit('4px')};padding-bottom:${unit('2px')};`:
   `border-bottom:${unit(type.line==='double'?'3px':type.thickness)} ${type.line} ${underline};`;
  return `#${ROOT} [data-cr-weread-mark="${kind}"]{background-color:${background};color:${ink};z-index:${markTypes[kind]?.priority??0};${line}}`;
 }).join('')+`@media(forced-colors:active){${row}{background:Highlight!important;color:HighlightText!important;border-color:HighlightText!important;}}`;
}

function renderScope(scope,canvas,measure){
 const p=document.createElement('p'),records=[];
 p.dataset.crWereadScope=scope.id;
 p.style.cssText='all:initial;position:absolute;inset:0;pointer-events:none;color:transparent;white-space:pre;user-select:none;';
 function append(span,start,end,glyph){
  const node=document.createTextNode(scope.text.slice(start,end));
  span.dataset.crWereadGlyph='';span.append(node);p.append(span);records.push({node,start,end,glyph});
 }
 const glyphs=scope.glyphs;
 for(let i=0;i<glyphs.length;){
  const g=glyphs[i++];let last=g;
  if(records.length&&records.at(-1).end<g.start){
   const space=document.createElement('span');space.style.cssText='position:absolute;font-size:0;pointer-events:none;';
   append(space,records.at(-1).end,g.start);
  }
  if(/^[a-z]+$/iu.test(g.text))while(i<glyphs.length){
   const next=glyphs[i];
   if(next.start!==last.end||next.y!==g.y||next.font!==g.font||next.height!==g.height||next.scaleX!==g.scaleX||
      next.letterSpacing!==g.letterSpacing||next.fontKerning!==g.fontKerning||Math.abs(next.x-last.x-last.width)>.5||!/^[a-z]+$/iu.test(next.text))break;
   last=next;i++;
  }
  const span=document.createElement('span');
  span.style.cssText='all:initial;position:absolute;pointer-events:none;color:transparent;white-space:pre;transform-origin:0 0;user-select:none;';
  span.style.font=g.font;
  if(canvas.fontFamily)span.style.fontFamily+=','+canvas.fontFamily;
  // A missing book font may resolve to the canvas element's fallback in
  // the mirror, not the measuring context's default face.
  measure.font=span.style.font;
  span.style.fontKerning=g.fontKerning||'auto';span.style.letterSpacing=g.letterSpacing||'0px';span.style.wordSpacing=g.wordSpacing||'0px';
  measure.fontKerning=span.style.fontKerning;
  measure.letterSpacing=span.style.letterSpacing;measure.wordSpacing=span.style.wordSpacing;
  const metric=measure.measureText(scope.text.slice(g.start,last.end));
  // The captured box is one em; fitting the font's full ascent/descent into
  // that em would compress the ink, especially with WeRead's fallback fonts.
  const width=last.x+last.width-g.x,height=g.height/g.scaleY;
  span.style.left=g.x+'px';span.style.top=g.y+'px';span.style.lineHeight=height+'px';span.style.height=height+'px';
  span.style.transform=`scale(${metric.width?width/metric.width:g.scaleX},${g.scaleY})`;
  append(span,g.start,last.end,g);
 }
 return {p,records};
}

function placeCard(anchor,width,height){
 const vw=document.documentElement.clientWidth,vh=innerHeight;
 const pages=boxes(CANVASES).filter(r=>r.bottom>0&&r.top<vh&&r.right>0&&r.left<vw);
 const obstacles=boxes([TOOLBAR,CONTROLS,PANEL,REVIEW].join(','),interactive).filter(r=>r.width<vw||r.height<vh);
 // Choose the region independently of the iframe height so expanding the card
 // cannot oscillate between two viewport limits.
 function fit(left,side){
  const blocked=obstacles.filter(r=>r.left<left+width+8&&r.right>left-8&&r.bottom>0&&r.top<vh);
  if(!side)blocked.push(anchor);
  let top=12;const spaces=[];
  for(const r of blocked.sort((a,b)=>a.top-b.top)){
   if(r.top-8>top)spaces.push({top,bottom:Math.min(vh-12,r.top-8)});
   top=Math.max(top,r.bottom+8);
  }
  if(top<vh-12)spaces.push({top,bottom:vh-12});
  const free=spaces.sort((a,b)=>(b.bottom-b.top)-(a.bottom-a.top))[0];
  if(!free||free.bottom-free.top<88)return null;
  const maxHeight=free.bottom-free.top,h=Math.min(height,maxHeight);
  return {left,top:Math.max(free.top,Math.min(side?anchor.top:anchor.bottom+8,free.bottom-h)),height:h,maxHeight};
 }
 if(pages.length){
  const area=union(pages),sides=[area.right+8,area.left-width-8].filter(x=>x>=12&&x+width<=vw-12);
  for(const x of sides.sort((a,b)=>Math.abs(a+width/2-anchor.left)-Math.abs(b+width/2-anchor.left))){
   const placement=fit(x,true);if(placement)return placement;
  }
 }
 return obstacles.length?fit(Math.max(12,Math.min(anchor.left,vw-width-12)),false):null;
}

// Only the isolated script owns the mirror, extension policy and requests.
export function installWeReadAdapter(){
 if(location.hostname!=='weread.qq.com'||location.protocol!=='https:'||getWeReadAdapter())return getWeReadAdapter();
 const layers=new Map(),nodes=new Map(),listeners=new Set(),measure=document.createElement('canvas').getContext('2d');
 let enabled=false,policyRevision=0,root,scopes=[],timer,layoutFrame,geometryDirty=false,targetLanguage='en';
 let lastPage='',lastSelection='',pendingSelection=false,dragging=false;
 let lastSnapshot=null,revision=0,receivedAt=0,armedAt=0;
 const onReader=()=>location.pathname.startsWith('/web/reader/');
 const emit=(type,value={})=>{for(const listener of listeners)listener({type,...value});};
 const control=()=>window.postMessage({channel:CHANNEL,type:'capture',enabled},location.origin);
 const writerVisible=()=>[...document.querySelectorAll(WRITER)].some(visible);
 const nativeRects=()=>boxes('.wr_selection').filter(r=>r.width>.5&&r.height>.5).slice(0,200);
 // A native menu can disappear immediately before the next pointer move.
 // Read live obstacles rather than retaining a stale busy flag between gestures.
 const isBlocked=()=>dragging||writerVisible()||!!document.activeElement?.closest(EDITOR)||
  !document.querySelector(`:is(${REVIEW}):hover`)&&[...document.querySelectorAll(`.wr_selection,${TOOLBAR},${PANEL}`)]
   .some(e=>(e.matches('.wr_selection')?visible(e):interactive(e))&&!e.matches(REVIEW)&&!e.querySelector(REVIEW));
 function source(){
  const horizontal=!!document.querySelector('.wr_horizontalReader')&&!/k[\da-f]+$/iu.test(location.pathname);
  const chapter=horizontal?norm(document.querySelector(CHAPTER)?.textContent):'';
  return {url:safeUrl(location.href),title:document.title,horizontal,chapter};
 }
 function mount(){
  if(root?.isConnected)return;
  root=document.createElement('div');root.id=ROOT;
  root.lang=targetLanguage;
  root.style.cssText='position:fixed;inset:0;z-index:10;pointer-events:none;overflow:hidden;user-select:none;-webkit-user-select:none;';
  document.body.append(root);
 }
 function rangeFor(scope,start,end){
  const records=nodes.get(scope.id)||scope.parts?.flatMap(part=>(nodes.get(part.id)||[]).map(record=>({...record,start:record.start+part.start,end:record.end+part.start})));if(!records)return null;
  const first=records.find(r=>start>=r.start&&start<r.end),last=records.find(r=>end>r.start&&end<=r.end);
  if(!first||!last)return null;
  const range=document.createRange();range.setStart(first.node,start-first.start);range.setEnd(last.node,end-last.start);return range;
 }
 function endpoint(node,offset){
  const id=node.parentElement?.closest('[data-cr-weread-scope]')?.dataset.crWereadScope;
  const record=nodes.get(id)?.find(r=>r.node===node);
  return record&&{id,offset:record.start+offset};
 }
 function requestForRange(range,kind){
  const first=endpoint(range.startContainer,range.startOffset),last=endpoint(range.endContainer,range.endOffset);
  if(!first||first.id!==last?.id)return null;
  const request=requestForWeReadSelection(scopes.find(s=>s.id===first.id),{start:first.offset,end:last.offset});
  return request&&{...request,...(kind?{kind}:{})};
 }
 function paintMark(mark,kind,range,underlineOnly){
  const first=endpoint(range.startContainer,range.startOffset);
  if(!first)return;
  const last=endpoint(range.endContainer,range.endOffset);if(!last)return;
  mark.rows??=[];
  for(let i=scopes.findIndex(s=>s.id===first.id);i>=0&&i<scopes.length;i++){
   const scope=scopes[i],records=nodes.get(scope.id),item=layers.get(scope.canvasId);
   const from=scope.id===first.id?first.offset:0,to=scope.id===last.id?last.offset:scope.text.length;
   let cursor=0;
   for(const rect of rectsForWeReadRange(scope,from,to,{bitmap:true})){
    const row=document.createElement('span');row.dataset.crWereadMark=kind;
    Object.assign(row.style,{left:rect.left+'px',top:rect.top+'px',width:rect.width+'px',height:rect.height+'px'});
    // Reuse the measured advances and fallback fonts. The continuous background
    // and underline belong to the row, never to these individually scaled runs.
    while(!underlineOnly&&cursor<records.length&&records[cursor].start<rect.end){
     const {node,end,glyph}=records[cursor++];
     if(end<=rect.start)continue;
     const ink=node.parentElement.cloneNode(false);
     delete ink.dataset.crWereadGlyph;ink.dataset.crInk=node.data;
     Object.assign(ink.style,{left:glyph.x-rect.left+'px',top:glyph.y-rect.top+'px',color:'inherit'});
     row.append(ink);
    }
    item.paint.append(row);mark.rows.push(row);
   }
   if(scope.id===last.id)break;
  }
 }
 function paintMarks(marks=[],overlaps=[],intensity){
  if(!layers.size)return;
  for(const mark of marks)for(const range of mark.ranges||[mark.range]){
   paintMark(mark,mark.dimmed?'dimmed':mark.kind,range,mark.dimmed||intensity==='minimal'&&!mark.task);
  }
  for(const mark of overlaps)paintMark(mark,'overlap',mark.range,intensity==='minimal');
  for(const item of layers.values())item.overlay.replaceChildren(item.paint);
 }
 function follow(){
  layoutFrame=0;
  for(const {canvas,element,layer} of layers.values()){
   const rect=rectOf(element);
   if(!element.isConnected||!rect.width||!rect.height){layer.hidden=true;continue;}
   if(layer.hidden)layer.hidden=false;
   const transform=`translate(${rect.left}px,${rect.top}px) scale(${rect.width/canvas.width},${rect.height/canvas.height})`;
   if(layer.style.transform!==transform)layer.style.transform=transform;
   const unit=String(canvas.height/rect.height);
   if(layer.style.getPropertyValue('--cr-bitmap-unit')!==unit)layer.style.setProperty('--cr-bitmap-unit',unit);
   if(['left','top','width','height'].some(k=>canvas.rect[k]!==rect[k])){canvas.rect=rect;geometryDirty=true;}
  }
 }
 function scheduleLayout(){if(enabled&&layers.size&&!layoutFrame)layoutFrame=requestAnimationFrame(follow);}
 const resize=new ResizeObserver(scheduleLayout);
 function clear(){
  resize.disconnect();cancelAnimationFrame(layoutFrame);layoutFrame=0;
  root?.remove();root=null;scopes=[];nodes.clear();layers.clear();lastSnapshot=null;lastPage='';lastSelection='';
  dragging=pendingSelection=false;clearTimeout(timer);timer=null;
 }
 function project(){
  scopes=buildWeReadScopes([...layers.values()].map(l=>l.canvas),source(),lastSnapshot.paragraphs);
  geometryDirty=false;
 }
 function render(snapshot){
  if(!enabled||!document.body)return;
  if(!onReader()){clear();emit('content',{pageChanged:true});return;}
  mount();
  const elements=document.querySelectorAll(CANVASES),keep=new Set();
  for(const canvas of snapshot.canvases){
   const element=elements[canvas.index];if(!element||element.width!==canvas.width||element.height!==canvas.height)continue;
   const id=String(canvas.id);keep.add(id);
   let item=layers.get(id);
   if(!item){
    const layer=document.createElement('div');layer.dataset.crWereadCanvas=id;
    layer.style.cssText='position:absolute;left:0;top:0;transform-origin:0 0;pointer-events:none;';
    const overlay=document.createElement('div');overlay.setAttribute('aria-hidden','true');
    overlay.style.cssText='position:absolute;inset:0;pointer-events:none;overflow:hidden;';
    root.append(layer);item={layer,overlay,paint:document.createDocumentFragment(),ids:[]};layers.set(id,item);
   }
   if(item.element!==element){if(item.element)resize.unobserve(item.element);resize.observe(element);item.element=element;}
   item.canvas=canvas;canvas.rect=rectOf(element);
   canvas.chapter=element.closest('[data-chapter-uid],[data-chapter-id]')?.dataset.chapterUid||element.closest('[data-chapter-id]')?.dataset.chapterId;
  }
  for(const [id,item] of layers)if(!keep.has(id)){
   resize.unobserve(item.element);item.layer.remove();layers.delete(id);for(const key of item.ids)nodes.delete(key);
  }
  follow();project();
  for(const [id,item] of layers){
   const {canvas,layer}=item,parts=scopes.filter(s=>s.canvasId===id);
   // Capture versions change only with local glyph geometry or paint, never with scroll/zoom.
   const signature=JSON.stringify([canvas.width,canvas.height,canvas.version,canvas.fontFamily,...parts.map(s=>s.id)]);
   if(signature===item.signature)continue;
   for(const key of item.ids)nodes.delete(key);
   item.signature=signature;item.ids=parts.map(s=>s.id);
   layer.style.width=canvas.width+'px';layer.style.height=canvas.height+'px';
   layer.replaceChildren(...parts.map(scope=>{
    const {p,records}=renderScope(scope,canvas,measure);nodes.set(scope.id,records);return p;
   }),item.overlay);
  }
  const page=JSON.stringify([...new Set(scopes.map(s=>s.source.url))]),pageChanged=page!==lastPage;lastPage=page;
  root.dataset.status=scopes.length?'ready':'waiting';root.dataset.glyphCount=String(scopes.reduce((n,s)=>n+s.glyphs.length,0));
  emit('content',{pageChanged});
 }
 function readSelection(){
  const rects=nativeRects();if(!rects.length||!lastSnapshot)return null;
  follow();if(geometryDirty)project();
  const selection=selectionFromWeReadRects(scopes,rects);if(!selection)return null;
  const request=requestForWeReadSelection(selection.scope,selection);if(!request)return null;
  return {request,rect:union(rects)};
 }
 function updateNative(){
  timer=null;if(!enabled)return;
  if(writerVisible()){pendingSelection=false;emit('native');return;}
  if(!pendingSelection||dragging)return;
  const value=readSelection();if(!value)return;
  const key=JSON.stringify(value.request);if(key===lastSelection)return;
  lastSelection=key;pendingSelection=false;emit('selection',value);
 }
 function scheduleNative(){if(!timer)timer=setTimeout(updateNative,40);}
 const observer=new MutationObserver(changes=>{
  if(!enabled||changes.every(c=>own(c.target)||c.type==='childList'&&[...c.addedNodes,...c.removedNodes].every(own)))return;
  scheduleLayout();
  if(lastSnapshot&&changes.some(c=>c.target.parentElement?.closest(CHAPTER)||c.target.closest?.(CHAPTER)||
   c.attributeName?.startsWith('data-chapter-')||[...c.addedNodes].some(n=>n.matches?.(CHAPTER))))render(lastSnapshot);
  if(pendingSelection||changes.some(c=>c.target.closest?.(TOOLBAR+','+WRITER)))scheduleNative();
 });
 function observe(){
  observer.observe(document,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['style','class','data-chapter-id','data-chapter-uid']});
 }
 function setEnabled(value){
  const next=!!value;if(next===enabled){control();return;}enabled=next;armedAt=performance.now();control();
  if(enabled)observe();
  else{observer.disconnect();clear();emit('content',{pageChanged:true});}
 }
 window.addEventListener('message',event=>{
  if(event.source!==window||event.origin!==location.origin||event.data?.channel!==CHANNEL)return;
  if(event.data.type==='ready'){control();return;}
  const data=event.data;if(data.type!=='snapshot'||!enabled||data.page!==location.pathname||!Number.isSafeInteger(data.revision)||data.revision<revision||!Array.isArray(data.canvases)||data.canvases.length>8)return;
  let count=0;for(const c of data.canvases){if(!c||!Number.isSafeInteger(c.index)||!Number.isSafeInteger(c.id)||!Number.isSafeInteger(c.version)||!Array.isArray(c.glyphs)||(count+=c.glyphs.length)>16000||typeof c.fontFamily!=='string'||c.fontFamily.length>500)return;for(const g of c.glyphs)if(typeof g?.font!=='string'||g.font.length>400||typeof g.text!=='string'||g.text.length>1600||![g.scaleX,g.scaleY].every(n=>Number.isFinite(n)&&n>0&&n<=100))return;}
  if(data.paragraphs&&(!Array.isArray(data.paragraphs)||data.paragraphs.length>2000||data.paragraphs.reduce((n,p)=>n+(typeof p?.text==='string'?p.text.length:1e6),0)>200000))return;
  revision=data.revision;receivedAt=performance.now();lastSnapshot=data;render(data);scheduleNative();
 });
 window.addEventListener('scroll',scheduleLayout,{capture:true,passive:true});
 window.addEventListener('resize',scheduleLayout,{passive:true});
 window.addEventListener('pointerdown',event=>{
  if(!enabled||own(event.target))return;
  if(event.target.closest?.([TOOLBAR,WRITER,EDITOR,PANEL].join(','))){pendingSelection=false;emit('native');return;}
  if(event.target.closest?.(READER_SURFACE)){dragging=true;pendingSelection=false;lastSelection='';emit('native');}
 },{capture:true,passive:true});
 window.addEventListener('mouseup',()=>{if(dragging){dragging=false;pendingSelection=true;scheduleNative();}},{capture:true,passive:true});
 window.addEventListener('pointercancel',()=>{dragging=false;pendingSelection=false;},{capture:true,passive:true});
 window.addEventListener('focusin',event=>{if(!own(event.target)&&event.target.closest?.(EDITOR)){pendingSelection=false;emit('native');}},true);
 document.addEventListener('DOMContentLoaded',()=>{if(enabled&&lastSnapshot)render(lastSnapshot);},{once:true});
 const api={setEnabled,subscribe(fn){listeners.add(fn);return ()=>listeners.delete(fn);},selection:readSelection,requestForRange,placeCard,markStyles,paintMarks,
  setLanguage(lang){targetLanguage=lang==='auto'?'':lang;if(root&&root.lang!==targetLanguage)root.lang=targetLanguage;},
  containsRange:range=>!!range?.startContainer?.parentElement?.closest('#'+ROOT),blocked:isBlocked,
  surfaceElement:()=>document.querySelector(READER_SURFACE)||document.querySelector('.app_content'),
  visibleUrls:()=>[...new Set(scopes.map(s=>s.source.url))],
  containsPoint:(x,y)=>!!document.elementFromPoint(x,y)?.closest(READER_SURFACE),
  locate(request){const match=locateWeReadRequest(scopes,request);return match&&rangeFor(match.scope,match.start,match.end);},
  state(){return onReader()?{reader:'weread',ready:scopes.length>0,needsRefresh:enabled&&!scopes.length&&performance.now()-armedAt>1000&&!!document.querySelector(CANVASES),lastCapture:receivedAt}:null;}
 };
 globalThis.__contextReaderWeReadAdapter=api;
 chrome.runtime.onMessage.addListener(message=>{if(message.type==='CR_READING_CHANGED'){policyRevision++;setEnabled(message.enabled);}});
 chrome.runtime.sendMessage({type:'CR_READING_POLICY'}).then(response=>{if(!policyRevision&&response?.ok)setEnabled(response.data.enabled);}).catch(()=>{});
 return api;
}

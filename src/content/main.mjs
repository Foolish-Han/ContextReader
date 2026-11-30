import {makeMatcher,norm,safeUrl,locateOccurrence,expandSelection,extractSentence} from '../shared/core.mjs';
import {sand,sandDark} from '@radix-ui/colors';
import {markTypes,markStyle,taskMark} from '../shared/marks.mjs';
import {createSiteAdapter} from './sites.mjs';
import {getWeReadAdapter} from './weread.mjs';
(() => {
  if(window.__contextReaderController||!['text/html','application/xhtml+xml'].includes(document.contentType))return;window.__contextReaderController=true;
  let enabled=false,policyRevision=0,indexRevision=0,pageRevision=0,lastAnchors='',appearancePreference='system';
  let lastHref=location.href,lastLocation=safeUrl(lastHref),lastVisibleUrls='',pageUrls=[];
  const themeMedia=matchMedia('(prefers-color-scheme: dark)');
  const isDark=()=>appearancePreference==='dark'||appearancePreference==='system'&&themeMedia.matches;
  let entries=[],passages=[],pageTasks=[],matcher=()=>[],marks=[],nodeHits=new WeakMap(),scanTimer;
  let frame,host,shadow,nonce,initCard,pinned=false,hovering=false,anchorRect=null,visible=true,lastKey='',activeMark=null,frameExpanded=false,geometryLocked=false,pendingGeometry=null;
  let hoverTimer,closeTimer,hoverCandidate,pointerFrame,pointerX,pointerY;
  const HOVER_INTENT_MS=85,CARD_CACHE_LIMIT=64;
  const cardCache=new Map(),uncacheableStates=new Set(['queued','preparing','running','confirm']);
  let cacheRevision=0;
  const extensionOrigin=`chrome-extension://${chrome.runtime.id}`;
  const site=createSiteAdapter(document,location),weread=getWeReadAdapter();let cardMaxHeight=Math.min(820,innerHeight-28);
  const call=async(type,payload={})=>{const response=await chrome.runtime.sendMessage({type,payload});if(!response?.ok)throw new Error(response?.error||'扩展后台没有响应。');return response.data;};
  const outside=['script,style,code,pre,nav,header,footer,button,input,textarea,select,[role="button"],[role="menu"],[role="navigation"],[contenteditable]:not([contenteditable="false"]),[role="textbox"],[aria-hidden="true"],#context-reader-host',site.extraOutsideSelector].filter(Boolean).join(',');
  const blockSelector='p,li,h1,h2,h3,h4,h5,h6,blockquote,td,th,figcaption,div,section,article';
  const readingBlock=node=>(node?.nodeType===Node.TEXT_NODE?node.parentElement:node)?.closest?.(blockSelector)||document.body;
  function textScope(nodes,blockFor=readingBlock){let text='',previous;const segments=[];for(const node of nodes){const block=blockFor(node);if(text&&block!==previous)text+=' ';segments.push({node,start:text.length,end:text.length+node.textContent.length});text+=node.textContent;previous=block;}return {text,segments};}
  function fragmentText(root){const nodes=[],walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT);let node;while(node=walker.nextNode())if(!node.parentElement?.closest(outside))nodes.push(node);return textScope(nodes).text;}
  function scheduleScan(){if(!scanTimer)scanTimer=setTimeout(scan,120);}
  function cancelClose(){clearTimeout(closeTimer);closeTimer=null;}
  function cancelHover(){clearTimeout(hoverTimer);hoverTimer=null;hoverCandidate=null;}
  function close(){
    geometryLocked=false;pendingGeometry=null;cancelHover();cancelClose();
    if(pointerFrame){cancelAnimationFrame(pointerFrame);pointerFrame=0;}
    host?.remove();host=null;frame=null;shadow=null;nonce=null;initCard=null;pinned=false;hovering=false;lastKey='';activeMark=null;frameExpanded=false;
  }
  function invalidateCardCache(){cacheRevision++;cardCache.clear();}
  function rememberCard(key,record){
    cardCache.delete(key);cardCache.set(key,record);
    if(cardCache.size>CARD_CACHE_LIMIT)cardCache.delete(cardCache.keys().next().value);
  }
  function position(height=240,width=430){if(!host||!anchorRect)return;if(geometryLocked){pendingGeometry={height,width};return;}const vw=document.documentElement.clientWidth,vh=innerHeight;const w=Math.min(width,vw-24);let h=Math.min(height,vh-24),x=Math.max(12,Math.min(anchorRect.left,vw-w-12)),y=anchorRect.bottom+8;if(y+h>vh-12||anchorRect.bottom>vh/2&&anchorRect.top>=h+20)y=Math.max(12,anchorRect.top-h-8);const placement=weread?.placeCard(anchorRect,w,h);if(placement){x=placement.left;y=placement.top;h=Math.min(h,placement.height||h);}const maxHeight=Math.min(820,placement?.maxHeight||vh-28);if(cardMaxHeight!==maxHeight){cardMaxHeight=maxHeight;frame?.contentWindow.postMessage({type:'cr-viewport',nonce,maxHeight},extensionOrigin);}host.style.left=x+'px';host.style.top=y+'px';host.style.width=w+'px';host.style.height=h+'px';}
  function open(payload,rect,pin=false){
    if(!enabled)return;
    const {mode,request}=payload,entryId=payload.entry?.id||request?.entryId||'',snippetId=payload.snippetId||'';
    const key=mode==='notice'?'':JSON.stringify([mode,entryId,snippetId,request.kind,request.selected,request.before,request.after,request.source?.url]);
    const identity=key&&JSON.stringify([key,request.context,request.sentence]);
    cancelHover();cancelClose();
    if(frame&&(payload.entry||snippetId)&&lastKey===identity){if(pin)pinned=true;return;}
    close();pinned=pin;anchorRect=rect;lastKey=identity;
    const openNonce=nonce=crypto.randomUUID(),revision=cacheRevision,dark=isDark();
    let openedFrame,prefetched,initSent=false;
    if(key){
      const cached=cardCache.get(key);
      if(cached?.identity===identity){
        prefetched=cached.result;rememberCard(key,cached);
      }else void prefetch();
    }
    async function prefetch(){
      try{
        const result=await call('CR_CARD_LOAD',{mode,entryId,snippetId,request});
        if(revision!==cacheRevision)return;
        if(!uncacheableStates.has(result?.task?.state))rememberCard(key,{identity,result});
        if(nonce!==openNonce||frame!==openedFrame)return;
        prefetched=result;
        if(initSent)openedFrame.contentWindow.postMessage({type:'cr-data',nonce:openNonce,result},extensionOrigin);
      }catch{/* The reader retains its regular RPC fallback. */}
    }
    host=document.createElement('div');host.id='context-reader-host';host.style.cssText='position:fixed;z-index:2147483647;display:block;pointer-events:auto;border:0;background:transparent;';
    shadow=host.attachShadow({mode:'closed'});const glass=document.createElement('div');glass.setAttribute('aria-hidden','true');glass.dataset.readerGlass='';glass.style.cssText='position:absolute;inset:10px;border-radius:20px;pointer-events:none;backdrop-filter:blur(24px);-webkit-backdrop-filter:blur(24px);';glass.style.backgroundColor='color-mix(in srgb,'+(dark?sandDark:sand).sand2+' 35%,transparent)';shadow.append(glass);
    openedFrame=frame=document.createElement('iframe');frame.title=mode==='selection'?'语境划选操作':'语境解释';
    frame.src=chrome.runtime.getURL('card.html')+'?theme='+(dark?'dark':'light')+'#'+openNonce;
    frame.style.cssText='position:relative;display:block;width:100%;height:100%;border:0;background:transparent;color-scheme:'+(dark?'dark':'light')+';';
    initCard=()=>{
      if(initSent||nonce!==openNonce||frame!==openedFrame)return;
      initSent=true;
      openedFrame.contentWindow.postMessage({type:'cr-init',nonce:openNonce,payload:{...payload,maxHeight:cardMaxHeight,...(prefetched===undefined?{}:{prefetched})}},extensionOrigin);
    };
    frame.addEventListener('load',initCard,{once:true});
    host.addEventListener('pointerenter',()=>{hovering=true;cancelHover();cancelClose();});host.addEventListener('pointerleave',()=>{hovering=false;if(!pinned)closeTimer ||= setTimeout(close,220);});
    shadow.append(frame);document.documentElement.append(host);position(mode==='selection'?128:220);
  }
  window.addEventListener('message',event=>{if(!frame||event.source!==frame.contentWindow||event.origin!==extensionOrigin||!event.isTrusted||event.data?.nonce!==nonce)return;const message=event.data;if(message.type==='cr-ready'){initCard();return;}if(message.type==='cr-interaction'){geometryLocked=!!message.active;if(!geometryLocked&&pendingGeometry){const next=pendingGeometry;pendingGeometry=null;position(next.height,next.width);}return;}if(message.type==='cr-size'){frameExpanded=!!message.expanded;position(Math.max(88,Math.min(820,Number(message.height)||240)),frameExpanded?478:430);}if(message.type==='cr-pin'){pinned=true;window.getSelection()?.removeAllRanges();}if(message.type==='cr-background'){pinned=false;window.getSelection()?.removeAllRanges();}if(message.type==='cr-close')close();});
  function selectionPayload(text,range,kind){
    if(weread?.containsRange(range)){const request=weread.requestForRange(range,kind);if(request)return request;}
    const node=range?.commonAncestorContainer,block=site.readingBlock(node,readingBlock);
    text=norm(range?fragmentText(range.cloneContents()):text);
    const original=norm(range?fragmentText(block)||text:text);
    let before='',after='',prefixLength=0;
    if(range){
      const pre=document.createRange(),post=document.createRange();
      pre.selectNodeContents(block);pre.setEnd(range.startContainer,range.startOffset);
      post.selectNodeContents(block);post.setStart(range.endContainer,range.endOffset);
      const rawPrefix=fragmentText(pre.cloneContents()),prefix=norm(rawPrefix);
      prefixLength=prefix.length+Number(!!prefix&&/\s$/u.test(rawPrefix));
      before=prefix.slice(-400);after=norm(fragmentText(post.cloneContents())).slice(0,400);
    }
    const occurrence=locateOccurrence(original,{selected:text,context:original,before,after});
    const start=occurrence?.start??Math.min(prefixLength,Math.max(0,original.length-text.length)),end=occurrence?.end??Math.min(start+text.length,original.length);
    const contextStart=Math.max(0,Math.min(start-Math.floor((3000-(end-start))/2),original.length-3000));
    const context=original.slice(contextStart,contextStart+3000);
    const sentence=extractSentence(original,start,end,2200)||text;
    const words=text.split(/\s+/u).filter(Boolean).length;
    const passage=text.length>80||words>=7||/[.!?]\s+\S/u.test(text)||(/\s/u.test(text)&&/[.!?]["'’”)]*$/u.test(text));
    return {kind:kind||(passage?'passage':'term'),selected:text,sentence,context,before,after,source:site.canonicalSource(node,location.href,document.title)};
  }
  function showSelection(fallback=''){
    if(!enabled)return;
    const native=weread?.selection();if(native){open({mode:'selection',request:native.request},native.rect,true);return;}
    const selection=window.getSelection();const text=norm(selection?.toString()||fallback);if(!text)return;
    if(text.length>1600){open({mode:'notice',message:'请选择较短的片段，最多 1600 个字符。'},selection?.rangeCount?selection.getRangeAt(0).getBoundingClientRect():{left:24,top:40,bottom:60},true);return;}
    const range=selection?.rangeCount&&!selection.isCollapsed?selection.getRangeAt(0):null;
    const node=range?.commonAncestorContainer,element=node?.nodeType===Node.TEXT_NODE?node.parentElement:node;
    if(site.extraOutsideSelector&&element?.closest?.(site.extraOutsideSelector))return;
    const rect=range?.getBoundingClientRect(),request=selectionPayload(text,range);if(request.selected)open({mode:'selection',request},rect&&rect.width?rect:{left:24,top:40,bottom:60},true);
  }
  function clearHighlights(){for(const kind of Object.keys(markTypes))window.CSS?.highlights?.delete('context-reader-'+kind);}
  const urlSignature=urls=>JSON.stringify([...urls].sort());
  function resetPage(){pageUrls=[];pageTasks=[];passages=[];lastAnchors='';lastVisibleUrls='';}
  function syncLocation(){
    if(location.href===lastHref)return false;
    const previous=lastLocation;
    lastHref=location.href;lastLocation=safeUrl(lastHref);invalidateCardCache();
    if(enabled){
      close();resetPage();marks=[];nodeHits=new WeakMap();
      // Keep paint stable for an ordinary document fragment change.
      if(lastLocation!==previous)clearHighlights();
      void refreshPage(site.visibleUrls());
    }
    return true;
  }
  function onRouteChange(){if(syncLocation()&&enabled)scheduleScan();}
  async function refreshPage(urls,signature=urlSignature(urls)){
    const revision=++pageRevision;
    lastVisibleUrls=signature;
    try {
      const [tasks,savedPassages]=await Promise.all([call('CR_PAGE_TASKS',{urls}),call('CR_PAGE_PASSAGES',{urls,includeOrigin:true})]);
      if(!enabled||revision!==pageRevision)return;
      pageUrls=urls;pageTasks=tasks;passages=savedPassages;
      scheduleScan();
    }catch{}
  }
  async function refresh(){
    if(!enabled)return;
    const revision=++indexRevision,urls=site.visibleUrls(),indexRead=call('CR_GET_INDEX');
    void refreshPage(urls);
    try{
      const index=await indexRead;
      if(!enabled||revision!==indexRevision)return;
      entries=index;matcher=makeMatcher(entries);scheduleScan();
    }catch{}
  }
  function scan(){
    clearTimeout(scanTimer);scanTimer=null;if(!enabled)return;
    syncLocation();
    const urls=site.visibleUrls(),signature=urlSignature(urls);
    // Discovery runs inside the fixed scan throttle, including on an empty index.
    if(signature!==lastVisibleUrls)void refreshPage(urls,signature);
    marks=[];nodeHits=new WeakMap();if(!entries.length&&!pageTasks.length&&!passages.length){clearHighlights();return;}
    const root=document.body;if(!root)return;if(!style.isConnected)document.documentElement.append(style);
    const blocks=new Map(),allNodes=[],elements=new Map();
    const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT,{acceptNode(node){
      const p=node.parentElement;if(!p||!node.textContent)return NodeFilter.FILTER_REJECT;
      if(!elements.has(p)){
        const isVisible=!p.closest(outside)&&p.getClientRects().length>0&&getComputedStyle(p).visibility==='visible';
        const structure=isVisible?readingBlock(p):null;
        elements.set(p,isVisible?{block:site.readingBlock(p,()=>structure),structure}:null);
      }
      return elements.get(p)?NodeFilter.FILTER_ACCEPT:NodeFilter.FILTER_REJECT;
    }});
    let node;while((node=walker.nextNode())){allNodes.push(node);const {block}=elements.get(node.parentElement);if(!blocks.has(block))blocks.set(block,[]);blocks.get(block).push(node);}
    const segmentsFor=nodes=>textScope(nodes,n=>elements.get(n.parentElement).structure);
    const add=(match,scope)=>{const {text,segments}=scope,first=segments.find(s=>match.start>=s.start&&match.start<s.end),last=segments.find(s=>match.end>s.start&&match.end<=s.end);if(!first||!last)return null;
      const range=document.createRange();range.setStart(first.node,match.start-first.start);range.setEnd(last.node,match.end-last.start);if(norm(range.toString()).replace(/\s/g,'')!==norm(text.slice(match.start,match.end)).replace(/\s/g,''))return null;
      return {range,...match,surface:range.toString(),hitNodes:segments.slice(segments.indexOf(first),segments.indexOf(last)+1).map(s=>s.node)};};
    const scopes=new Map([...blocks].map(([block,nodes])=>[block,segmentsFor(nodes)]));
    // A selection may span inline nodes or several paragraphs. Consider their
    // reading ancestors, and accept one unique range only. Repeated unchanged
    // paragraphs without enough positional evidence remain unmarked.
    const anchors=[...passages.map(p=>({passage:p,request:p.request})),...pageTasks.map(task=>({task,request:task.request}))];
    if(anchors.length){
      const parents=new Map(),anchorScopes=[...scopes.values()].map(scope=>({scope,context:norm(scope.text)}));
      const contexts=[...new Set(anchors.map(a=>norm(a.request.context)))];
      for(const block of blocks.keys())for(let p=block.parentElement;p;p=p.parentElement){if(!parents.has(p)&&p.matches(blockSelector))parents.set(p,[]);if(p===root)break;}
      // Build cross-block candidates from the already-filtered text in DOM order.
      for(const node of allNodes)for(let p=node.parentElement;p;p=p.parentElement){
        parents.get(p)?.push(node);if(p===root)break;
      }
      for(const nodes of parents.values()){
        const scope=segmentsFor(nodes),context=norm(scope.text);
        if(contexts.some(value=>context.includes(value)))anchorScopes.push({scope,context});
      }
      const locate=request=>{
        const found=[],native=weread?.locate(request),context=norm(request.context);
        if(native)found.push({range:native,surface:native.toString(),hitNodes:allNodes.filter(n=>native.intersectsNode(n))});
        for(const candidate of anchorScopes){
          if(!candidate.context.includes(context))continue;
          const match=locateOccurrence(candidate.scope.text,request);
          const mark=match&&add(match,candidate.scope);if(!mark)continue;
          const {range}=mark,source=request.source?.url;
          if(!site.matchesAnchor(range.startContainer,source)||range.startContainer!==range.endContainer&&!site.matchesAnchor(range.endContainer,source))continue;
          if(!found.some(m=>m.range.compareBoundaryPoints(Range.START_TO_START,range)===0&&m.range.compareBoundaryPoints(Range.END_TO_END,range)===0))found.push(mark);
        }
        return found.length===1?found[0]:null;
      };
      for(const anchor of anchors){const match=locate(anchor.request);if(!match)continue;marks.push({...match,...anchor,kind:anchor.task?taskMark(anchor.task.state):'passage'});
        if(anchor.task?.state==='confirm'&&anchor.task.suggested){const expanded=expandSelection(anchor.request,anchor.task.suggested),proposed=expanded&&locate(expanded);if(proposed)marks.push({...proposed,...anchor,kind:'suggestion'});}
      }
    }
    for(const scope of scopes.values())for(const match of matcher(scope.text)){const mark=add(match,scope);if(mark)marks.push({...mark,kind:match.entry.kind==='word'?'known':'phrase'});}
    // Specific tasks win hit testing, then lexical entries, then broad passages.
    marks.sort((a,b)=>(a.task?2:a.entry?1:0)-(b.task?2:b.entry?1:0)||b.surface.length-a.surface.length);
    for(const mark of marks)for(const n of mark.hitNodes){const list=nodeHits.get(n)||[];list.push({from:n===mark.range.startContainer?mark.range.startOffset:0,to:n===mark.range.endContainer?mark.range.endOffset:n.textContent.length,mark});nodeHits.set(n,list);}
    if(window.CSS?.highlights&&window.Highlight)for(const [kind,type] of Object.entries(markTypes)){const name='context-reader-'+kind;if(visible){const ranges=marks.filter(m=>m.kind===kind||kind==='known'&&m.kind==='phrase').map(m=>m.range),highlight=new Highlight(...ranges);highlight.priority=type.priority;CSS.highlights.set(name,highlight);}else CSS.highlights.delete(name);}
    const found=[...new Set(marks.filter(m=>m.task).map(m=>m.task.id))],anchorsSignature=JSON.stringify([lastLocation,pageUrls,pageTasks.map(t=>t.id),found]);
    if(pageTasks.length&&anchorsSignature!==lastAnchors){
      lastAnchors=anchorsSignature;void call('CR_TASK_ANCHORS',{found,urls:pageUrls}).catch(()=>{if(lastAnchors===anchorsSignature)lastAnchors='';});
    }
  }
  const style=document.createElement('style');style.dataset.contextReader='highlights';
  function updateAppearance(){const dark=isDark();
    style.textContent=Object.keys(markTypes).map(kind=>`::highlight(context-reader-${kind}){${markStyle(kind)}}`).join('')+'@media(forced-colors:active){'+Object.keys(markTypes).map(kind=>`::highlight(context-reader-${kind}){background-color:Highlight;color:HighlightText;text-decoration-color:HighlightText;}`).join('')+'}';
    const glass=shadow?.querySelector('[data-reader-glass]');if(glass)glass.style.backgroundColor='color-mix(in srgb,'+(dark?sandDark:sand).sand2+' 35%,transparent)';if(frame)frame.style.colorScheme=dark?'dark':'light';}

  updateAppearance();void call('CR_APPEARANCE').then(value=>{appearancePreference=value;updateAppearance();}).catch(()=>{});
  themeMedia.addEventListener('change',()=>{if(appearancePreference==='system')updateAppearance();});
  const inRect=(x,y,rect)=>x>=rect.left&&x<=rect.right&&y>=rect.top&&y<=rect.bottom;
  function atPoint(x,y){
    const caret=document.caretPositionFromPoint?.(x,y),r=caret?{startContainer:caret.offsetNode,startOffset:caret.offset}:document.caretRangeFromPoint?.(x,y);
    const hits=r&&nodeHits.get(r.startContainer);
    for(let i=(hits?.length||0)-1;i>=0;i--){
      const hit=hits[i];if(r.startOffset<hit.from||r.startOffset>hit.to)continue;
      for(const rect of hit.mark.range.getClientRects())if(inRect(x,y,rect))return hit.mark;
    }
    if(weread?.containsPoint(x,y))for(let i=marks.length-1;i>=0;i--){
      const mark=marks[i];
      if(!weread.containsRange(mark.range)||!inRect(x,y,mark.range.getBoundingClientRect()))continue;
      for(const rect of mark.range.getClientRects())if(inRect(x,y,rect))return mark;
    }
    return null;
  }
  const canTrackHover=()=>enabled&&visible&&!pinned&&!hovering&&marks.length;
  const canOpenHover=()=>canTrackHover()&&!window.getSelection()?.toString().trim()&&!weread?.blocked();
  function sameMark(a,b){
    if(a===b)return true;
    if(!a||!b||a.kind!==b.kind||a.entry?.id!==b.entry?.id||a.task?.id!==b.task?.id||a.passage?.id!==b.passage?.id)return false;
    const x=a.range,y=b.range;
    return x.startContainer===y.startContainer&&x.startOffset===y.startOffset&&x.endContainer===y.endContainer&&x.endOffset===y.endOffset;
  }
  function updateHover(){
    pointerFrame=0;
    if(!canOpenHover()){cancelHover();return;}
    const mark=atPoint(pointerX,pointerY);
    if(!mark){
      cancelHover();
      if(host)closeTimer ||= setTimeout(close,220);
      return;
    }
    cancelClose();
    if(frame&&sameMark(activeMark,mark)){cancelHover();return;}
    if(sameMark(hoverCandidate,mark))return;
    cancelHover();hoverCandidate=mark;
    hoverTimer=setTimeout(()=>{
      cancelHover();if(!canOpenHover())return;
      const current=atPoint(pointerX,pointerY);
      if(!sameMark(mark,current))return;
      const request=current.task?.request||current.passage?.request||selectionPayload(current.surface,current.range,'term');
      if(current.entry)request.entryId=current.entry.id;
      open({mode:current.task?'selection':current.passage?'passage':'known',entry:current.entry,snippetId:current.passage?.id,request},current.range.getBoundingClientRect());
      activeMark=current;
    },HOVER_INTENT_MS);
  }
  document.addEventListener('pointermove',event=>{
    // Layout and WeRead's native-widget checks run once per frame, never per pixel.
    if(!canTrackHover()||event.buttons||event.pointerType==='touch'||event.target===host)return;
    pointerX=event.clientX;pointerY=event.clientY;
    if(!pointerFrame)pointerFrame=requestAnimationFrame(updateHover);
  },{passive:true});
  document.addEventListener('pointerout',event=>{
    if(event.relatedTarget!==null)return;
    cancelHover();if(pointerFrame){cancelAnimationFrame(pointerFrame);pointerFrame=0;}
  },{passive:true});
  document.addEventListener('mouseup',event=>{if(!enabled||event.composedPath().includes(host))return;setTimeout(()=>{if(!enabled)return;const sel=window.getSelection();if(sel?.rangeCount&&norm(sel.toString())&&sel.anchorNode?.parentElement&&!sel.anchorNode.parentElement.closest('input,textarea,[contenteditable="true"]'))showSelection();},0);});
  document.addEventListener('keydown',event=>{if(event.key==='Escape')close();});
  document.addEventListener('pointerdown',event=>{cancelHover();if(host&&!event.composedPath().includes(host)&&!window.getSelection()?.toString().trim())close();});
  window.addEventListener('popstate',onRouteChange);
  window.addEventListener('hashchange',onRouteChange);
  window.navigation?.addEventListener?.('currententrychange',onRouteChange);
  window.addEventListener('scroll',()=>{if(!pinned)close();if(location.href!==lastHref&&safeUrl(location.href)!==lastLocation)onRouteChange();},{passive:true});
  window.addEventListener('resize',()=>{if(!frame)return;if(!pinned){close();return;}position(host.clientHeight,frameExpanded?478:430);});
  const ownNode=node=>node===style||node.id==='context-reader-host';
  const observer=new MutationObserver(changes=>{if(!enabled||changes.every(c=>ownNode(c.target)||host?.contains(c.target)||(c.type==='childList'&&[...c.addedNodes,...c.removedNodes].length&&[...c.addedNodes,...c.removedNodes].every(ownNode))))return;scheduleScan();});
  weread?.subscribe(event=>{if(!enabled)return;if(event.type==='selection')open({mode:'selection',request:event.request},event.rect,true);if(event.type==='native')close();if(event.type==='content'){if(event.pageChanged&&!geometryLocked)close();scheduleScan();}});
  function applyEnabled(value){const next=!!value;if(next===enabled)return;enabled=next;indexRevision++;pageRevision++;visible=true;resetPage();
    weread?.setEnabled(next);
    if(enabled){
      document.documentElement.append(style);
      observer.observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['hidden','aria-hidden','class','style','href','rel','data-testid','role']});
      void refresh();
    }
    else{invalidateCardCache();observer.disconnect();clearTimeout(scanTimer);scanTimer=null;close();marks=[];nodeHits=new WeakMap();entries=[];matcher=()=>[];clearHighlights();style.remove();}
  }
  const pageState=()=>({enabled,marks:enabled&&visible,count:marks.filter(m=>!m.task).length,pendingCount:marks.filter(m=>m.task).length,...(weread?{readingSupport:weread.state()}:{})});
  chrome.runtime.onMessage.addListener((message,_sender,respond)=>{if(message.type==='CR_APPEARANCE_CHANGED'){appearancePreference=message.appearance;updateAppearance();respond({ok:true});}if(message.type==='CR_INDEX_CHANGED'){invalidateCardCache();void refresh();respond({ok:true});}if(message.type==='CR_EXPLAIN_SELECTION'){showSelection(message.text);respond({ok:enabled});}if(message.type==='CR_PAGE_STATE')respond(pageState());if(message.type==='CR_READING_CHANGED'){policyRevision++;applyEnabled(message.enabled);respond(pageState());}if(message.type==='CR_TOGGLE_MARKS'){if(enabled){visible=!visible;scan();close();}respond(pageState());}});
  void call('CR_READING_POLICY').then(policy=>{if(!policyRevision)applyEnabled(policy.enabled);if(enabled&&window.getSelection()?.toString().trim())showSelection();}).catch(()=>{});
})();

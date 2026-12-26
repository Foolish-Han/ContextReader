import {norm,safeUrl,locateOccurrence,expandSelection,extractSentence,expressionKind,selectionKind} from '../shared/core.mjs';
import {readingIndex,buildReadingIndex,selectionEdges,formKey} from '../shared/text.mjs';
import {declaredLanguage} from '../shared/languages.mjs';
import {createI18n} from '../shared/i18n.mjs';
import {layerMetadata} from '../shared/card-layers.mjs';
import {sand,sandDark} from '@radix-ui/colors';
import {markTypes,markStyle,taskMark,dimMark,readingPreferences} from '../shared/marks.mjs';
import {createSiteAdapter} from './sites.mjs';
import {getWeReadAdapter} from './weread.mjs';
(() => {
  if(window.__contextReaderController||!['text/html','application/xhtml+xml'].includes(document.contentType))return;window.__contextReaderController=true;
  let enabled=false,policyRevision=0,indexRevision=0,pageRevision=0,lastAnchors='',appearancePreference='system';
  let lastHref=location.href,lastLocation=safeUrl(lastHref),lastVisibleUrls='',pageUrls=[];
  const themeMedia=matchMedia('(prefers-color-scheme: dark)');
  const isDark=()=>appearancePreference==='dark'||appearancePreference==='system'&&themeMedia.matches;
  const site=createSiteAdapter(document,location),weread=getWeReadAdapter();
  const visibleUrls=()=>weread?.visibleUrls()||site.visibleUrls();
  let pageDark=detectPageDark();
  const markKinds=[...Object.keys(markTypes),'dimmed'],subscribers=new Set();
  let reading=readingPreferences(),ui=createI18n('zh-CN'),jumpAnchor;
  let passages=[],pageTasks=[],index=readingIndex([]),marks=[],nodeHits=new WeakMap(),seen=new Set(),scanTimer,scanRevision=0;
  let frame,host,shadow,nonce,initCard,pinned=false,hovering=false,anchorRect=null,visible=true,frameExpanded=false,frameWidth=430,frameHeight=240,geometryLocked=false,pendingGeometry=null;
  let activeMarks=[],activeLayers=[],activeLayerIndex=0,layerRevision=0,cardKeys;
  let hoverTimer,closeTimer,hoverCandidate,pointerFrame,pointerX,pointerY,prevPointerX,prevPointerY;
  const HOVER_INTENT_MS=85,CORRIDOR_INTENT_MS=170,CARD_CACHE_LIMIT=64;
  const cardCache=new Map(),uncacheableStates=new Set(['queued','preparing','running','confirm']);
  let cacheRevision=0;
  const extensionOrigin=`chrome-extension://${chrome.runtime.id}`;
  let cardMaxHeight=Math.min(820,innerHeight-28);
  const captionRoots=new Set();
  let captionFrame=0,captionMarks=[],overlaps=[],captionOverlaps=[],media=null;
  const call=async(type,payload={})=>{const response=await chrome.runtime.sendMessage({type,payload});if(!response?.ok)throw new Error(response?.error||ui.t('error.worker'));return response.data;};
  const math='math,mjx-container,.katex,.katex-mathml,.ltx_Math,.ltx_equation,.ltx_equationgroup,annotation,script[type^="math/"]';
  const outside=['script,style,code,pre,nav,header,footer,button,input,textarea,select,[role="menu"],[role="navigation"],[contenteditable]:not([contenteditable="false"]),[role="textbox"],[aria-hidden="true"],[data-cr-ignore],faceplate-screen-reader-content,#context-reader-host',math,site.extraOutsideSelector].filter(Boolean).join(',');
  const blockSelector='p,li,h1,h2,h3,h4,h5,h6,blockquote,td,th,figcaption,div,section,article';
  const readingBlock=node=>(node?.nodeType===Node.TEXT_NODE?node.parentElement:node)?.closest?.(blockSelector)||document.body;
  function readingUnits(root,skipCaptions=false){
    const elements=new Map();
    const visibleElement=element=>{
      const style=getComputedStyle(element);
      if(style.visibility!=='visible')return false;
      if(style.display!=='contents')return element.getClientRects().length>0;
      // display:contents has no box of its own, but may still contain visible text.
      let parent=element.parentElement;
      while(parent&&getComputedStyle(parent).display==='contents')parent=parent.parentElement;
      return !!parent?.getClientRects().length;
    };
    const walker=document.createTreeWalker(root,NodeFilter.SHOW_TEXT|NodeFilter.SHOW_ELEMENT,{acceptNode(node){
      const element=node.nodeType===Node.ELEMENT_NODE;
      if(element&&skipCaptions&&site.caption&&node.matches(site.caption))return NodeFilter.FILTER_REJECT;
      const formula=element&&node.matches(math);
      if(element&&!formula&&!node.matches('br'))return NodeFilter.FILTER_SKIP;
      const p=element&&!formula?node:node.parentElement;
      if(!p||!element&&!node.length)return NodeFilter.FILTER_REJECT;
      if(!elements.has(p)){
        const structure=!p.closest(outside)&&site.accepts(p)&&visibleElement(p)?readingBlock(p):null;
        elements.set(p,structure?{block:site.readingBlock(p,()=>structure),structure}:null);
      }
      return elements.get(p)?NodeFilter.FILTER_ACCEPT:NodeFilter.FILTER_REJECT;
    }});
    function* nodes(){let node;while((node=walker.nextNode()))yield node;}
    return {nodes:nodes(),info:node=>elements.get(node.localName==='br'?node:node.parentElement)};
  }
  function textScope(nodes,info){
    let text='',previous,lastBreak;const segments=[],barriers=[];
    for(const node of nodes){
      const {structure}=info(node);
      if(text&&structure!==previous){
        barriers.push(text.length);text+='\n\n';lastBreak=undefined;
      }
      if(node.nodeType===Node.TEXT_NODE){
        segments.push({node,start:text.length,end:text.length+node.length});text+=node.data;
        if(/\S/u.test(node.data))lastBreak=undefined;
      }else if(node.localName!=='br'){
        // Keep MathML out of both matches and context, without gluing its neighbours.
        barriers.push(text.length);
        if(text&&!/\s$/u.test(text))text+=' ';
      }else{
        if(lastBreak!==undefined)barriers.push(text.length);
        lastBreak=text.length;text+='\n';
      }
      previous=structure;
    }
    return {text,segments,barriers};
  }
  function rangeOffsets(range,segments){
    let start,end;
    for(const segment of segments){
      const {node}=segment;
      if(range.comparePoint(node,node.length)<0)continue;
      if(range.comparePoint(node,0)>0)break;
      const from=node===range.startContainer?range.startOffset:0,to=node===range.endContainer?range.endOffset:node.length;
      if(to>from){start??=segment.start+from;end=segment.start+to;}
    }
    return start===undefined?null:{start,end};
  }
  // Check the clock at batch boundaries, not for every character or node.
  // No idle window is required: a continuously updating feed still progresses.
  async function inSlices(steps,current){
    let start=performance.now();
    for(;;){
      const step=steps.next();
      if(step.done)return step.value;
      if(performance.now()-start<6)continue;
      if(globalThis.scheduler?.yield)await scheduler.yield();
      else await new Promise(resolve=>setTimeout(resolve,0));
      if(!current())return;
      start=performance.now();
    }
  }
  function scheduleScan(){if(!scanTimer)scanTimer=setTimeout(scan,120);}
  function cancelClose(){clearTimeout(closeTimer);closeTimer=null;}
  function cancelHover(){clearTimeout(hoverTimer);hoverTimer=null;hoverCandidate=null;}
  function trackCardPointer(inside){
    hovering=inside;
    if(inside){cancelHover();cancelClose();}
    else if(!pinned)closeTimer ||= setTimeout(close,220);
  }
  function releaseMedia(resume=true){
    const held=media;media=null;
    if(!held)return;
    const {video,src,pausedByCR}=held;
    if(resume&&pausedByCR&&video.isConnected&&video.currentSrc===src&&video.paused&&!video.ended)void video.play().catch(()=>{});
  }
  function holdCaption(node){
    if(!site.caption)return;
    const caption=node?.parentElement?.closest(site.caption);
    if(!caption){releaseMedia();return;}
    if(media?.caption===caption&&media.video.isConnected)return;
    // Prefer the nearest player. Never resume another item in a recycled feed.
    let video;
    for(let parent=caption.parentElement;parent;parent=parent.parentElement){
      const videos=parent.querySelectorAll('video');
      if(!videos.length)continue;
      if(videos.length===1)video=videos[0];
      break;
    }
    if(video&&media?.video===video)return;
    releaseMedia();
    if(!video||video.ended)return;
    const pausedByCR=!video.paused;
    media={caption,video,src:video.currentSrc,pausedByCR,awaitingPause:pausedByCR};
    if(pausedByCR)video.pause();
  }
  if(site.caption){
    const onPlayback=event=>{
      if(event.target!==media?.video)return;
      if(event.type==='pause'&&media.awaitingPause){media.awaitingPause=false;return;}
      media.pausedByCR=false;
    };
    for(const type of ['play','pause','emptied','seeking','ended'])document.addEventListener(type,onPlayback,true);
  }
  function close(keepMedia=false){
    if(!keepMedia)releaseMedia();
    geometryLocked=false;pendingGeometry=null;cancelHover();cancelClose();
    if(pointerFrame){cancelAnimationFrame(pointerFrame);pointerFrame=0;}
    host?.remove();host=null;frame=null;shadow=null;nonce=null;initCard=null;pinned=false;hovering=false;frameExpanded=false;frameWidth=430;frameHeight=240;
    activeMarks=[];activeLayers=[];activeLayerIndex=0;jumpAnchor=null;cardKeys=null;
  }
  function invalidateCardCache(){cacheRevision++;cardCache.clear();}
  function rememberCard(key,record){
    cardCache.delete(key);cardCache.set(key,record);
    if(cardCache.size>CARD_CACHE_LIMIT)cardCache.delete(cardCache.keys().next().value);
  }
  function position(height=240,width=430){
    if(!host||!anchorRect)return;
    if(geometryLocked){pendingGeometry={height,width};return;}
    const vw=document.documentElement.clientWidth,vh=innerHeight,w=Math.min(width,vw-24);
    let h=Math.min(height,vh-24),x=Math.max(12,Math.min(anchorRect.left,vw-w-12)),y=anchorRect.bottom+8,maxHeight=Math.min(820,vh-28);
    const placement=weread?.placeCard(anchorRect,w,h);
    if(placement){
      x=placement.left;y=placement.top;h=Math.min(h,placement.height||h);maxHeight=Math.min(820,placement.maxHeight);
    }else{
      const above=anchorRect.top-20,below=vh-y-12,moreAbove=above>below,room=Math.max(above,below);
      const anchorOnScreen=anchorRect.left>=0&&anchorRect.right<=vw&&anchorRect.top>=0&&anchorRect.bottom<=vh;
      const rightRoom=anchorOnScreen?vw-(anchorRect.right+2)-12:0,leftRoom=anchorOnScreen?anchorRect.left-2-12:0;
      if(activeMarks.length<=1&&room<360&&h>room+24&&(rightRoom>=w||leftRoom>=w)){
        maxHeight=Math.min(820,vh-28);h=Math.min(h,maxHeight);
        x=Math.max(12,Math.min(rightRoom>=w?anchorRect.right+2:anchorRect.left-w-2,vw-w-12));
        y=Math.max(12,Math.min(anchorRect.top-24,vh-h-12));
      }else if(activeMarks.length&&room>=100){
        // Size the scrollable body in the larger free region so a tall hover
        // card cannot cover the marks it came from. The side is height-independent.
        maxHeight=Math.min(maxHeight,room);h=Math.min(h,maxHeight);
        if(moreAbove)y=anchorRect.top-h-8;
      }else if(y+h>vh-12||anchorRect.bottom>vh/2&&anchorRect.top>=h+20)y=Math.max(12,anchorRect.top-h-8);
      x=Math.max(12,Math.min(x,vw-w-12));
      y=Math.max(12,Math.min(y,vh-h-12));
    }
    if(cardMaxHeight!==maxHeight){cardMaxHeight=maxHeight;frame?.contentWindow.postMessage({type:'cr-viewport',nonce,maxHeight},extensionOrigin);}
    host.style.left=x+'px';host.style.top=y+'px';host.style.width=w+'px';host.style.height=h+'px';
  }
  function cardLayer(payload){
    if(payload.mode==='notice')return {payload,key:''};
    const {mode,request,savedOnly}=payload,entryId=payload.entry?.id||request?.entryId||'',snippetId=payload.snippetId||'';
    const key=JSON.stringify([mode,entryId,snippetId,savedOnly,request.kind,request.selected,request.languageHint,request.before,request.after,request.source?.url]);
    return {payload,entryId,snippetId,key,identity:JSON.stringify([key,request.context,request.sentence])};
  }
  function cachedLayer({key,identity}){
    const cached=cardCache.get(key);
    if(!cached||cached.identity!==identity)return;
    rememberCard(key,cached);
    return cached;
  }
  async function prefetchLayer({payload:{mode,request,savedOnly},entryId,snippetId,key,identity},receive){
    const revision=cacheRevision;
    try{
      const result=await call('CR_CARD_LOAD',{mode,entryId,snippetId,request,savedOnly});
      if(revision!==cacheRevision)return;
      if(!uncacheableStates.has(result?.task?.state))rememberCard(key,{identity,result});
      receive(result);
    }catch{/* The reader retains its regular RPC fallback. */}
  }
  function markPayload(mark,multiMatch){
    const request=mark.task?.request||mark.passage?.request||selectionPayload(mark.surface,mark.range,'term',mark.entry.targetLanguage)||selectionPayload(mark.surface,null,'term',mark.entry.targetLanguage);
    if(mark.entry)request.entryId=mark.entry.id;
    return {mode:mark.task?'selection':mark.passage?'passage':'known',entry:mark.entry,snippetId:mark.passage?.id,request,savedOnly:multiMatch&&!mark.task};
  }
  function setLanguage(locale){
    if(ui.locale===locale)return;
    ui=createI18n(locale);
    if(frame)frame.title=ui.t(activeLayers[activeLayerIndex].payload.mode==='selection'?'title.selection':'title.card');
  }
  function open(payload,rect,pin=false,stack=[],anchorNode=stack[0]?.range.startContainer){
    if(!enabled)return;
    holdCaption(anchorNode);
    close(true);pinned=pin;anchorRect=rect;activeMarks=stack;
    const primary=cardLayer(payload),mode=payload.mode;
    activeLayers=[primary,...stack.slice(1).map(mark=>cardLayer(markPayload(mark,true)))];
    const layers=stack.map(layerMetadata),dark=isDark();
    const openNonce=nonce=crypto.randomUUID(),revision=++layerRevision;
    let prefetched=payload.autoSubmit?undefined:cachedLayer(primary)?.result,initSent=false;
    if(primary.key&&!payload.autoSubmit&&prefetched===undefined)void prefetchLayer(primary,result=>{
      if(nonce!==openNonce||activeLayerIndex!==0||layerRevision!==revision)return;
      prefetched=result;
      if(initSent)frame.contentWindow.postMessage({type:'cr-data',nonce:openNonce,result,layerIndex:0},extensionOrigin);
    });
    host=document.createElement('div');host.id='context-reader-host';host.style.cssText='position:fixed;z-index:2147483647;display:block;pointer-events:auto;border:0;background:transparent;';
    shadow=host.attachShadow({mode:'closed'});const glass=document.createElement('div');glass.setAttribute('aria-hidden','true');glass.dataset.readerGlass='';glass.style.cssText='position:absolute;inset:10px;border-radius:20px;pointer-events:none;backdrop-filter:blur(24px);-webkit-backdrop-filter:blur(24px);';glass.style.backgroundColor='color-mix(in srgb,'+(dark?sandDark:sand).sand2+' 35%,transparent)';shadow.append(glass);
    const openedFrame=frame=document.createElement('iframe');frame.title=ui.t(mode==='selection'?'title.selection':'title.card');
    frame.src=chrome.runtime.getURL('card.html')+'?theme='+(dark?'dark':'light')+'#'+openNonce;
    frame.style.cssText='position:relative;display:block;width:100%;height:100%;border:0;background:transparent;color-scheme:'+(dark?'dark':'light')+';';
    initCard=()=>{
      if(initSent||nonce!==openNonce||frame!==openedFrame)return;
      initSent=true;
      openedFrame.contentWindow.postMessage({type:'cr-init',nonce:openNonce,payload:{...payload,layers,activeLayer:0,uiLocale:ui.locale,targetLanguage:reading.targetLanguage,readingScaffold:reading.readingScaffold,maxHeight:cardMaxHeight,...(prefetched===undefined?{}:{prefetched})}},extensionOrigin);
    };
    frame.addEventListener('load',initCard,{once:true});
    host.addEventListener('pointerenter',()=>trackCardPointer(true));
    host.addEventListener('pointerleave',()=>trackCardPointer(false));
    const compactStart=mode==='selection'&&!payload.autoSubmit;
    frameWidth=compactStart?368:430;frameHeight=compactStart?112:220;
    shadow.append(frame);document.documentElement.append(host);position(frameHeight,frameWidth);
  }
  function pinCard(){pinned=true;cancelClose();cancelHover();window.getSelection()?.removeAllRanges();}
  function switchLayer(index){
    const layer=Number.isInteger(index)&&activeLayers[index];
    if(!layer)return;
    pinCard();
    if(index===activeLayerIndex)return;
    activeLayerIndex=index;cardKeys=null;
    const openNonce=nonce,revision=++layerRevision,cached=cachedLayer(layer);
    frame.contentWindow.postMessage({type:'cr-layer',nonce:openNonce,index,payload:layer.payload,...(cached?{prefetched:cached.result}:{})},extensionOrigin);
    if(!cached)void prefetchLayer(layer,result=>{
      if(nonce!==openNonce||activeLayerIndex!==index||layerRevision!==revision)return;
      frame.contentWindow.postMessage({type:'cr-data',nonce:openNonce,result,layerIndex:index},extensionOrigin);
    });
  }
  window.addEventListener('message',event=>{
    if(!frame||event.source!==frame.contentWindow||event.origin!==extensionOrigin||!event.isTrusted||event.data?.nonce!==nonce)return;
    const message=event.data;
    if(message.type==='cr-ready')initCard();
    if(message.type==='cr-interaction'){
      geometryLocked=!!message.active;
      if(!geometryLocked&&pendingGeometry){const next=pendingGeometry;pendingGeometry=null;position(next.height,next.width);}
    }
    if(message.type==='cr-size'){frameExpanded=!!message.expanded;frameWidth=Number(message.width)||(frameExpanded?478:430);frameHeight=Math.max(84,Math.min(820,Number(message.height)||240));position(frameHeight,frameWidth);}
    if(message.type==='cr-pointer'){
      if(message.inside===true||media)trackCardPointer(message.inside===true);
      else hovering=false; // A resized iframe may move away from a stationary pointer.
    }
    if(message.type==='cr-pin')pinCard();
    if(message.type==='cr-shortcuts'&&message.layer===activeLayerIndex)cardKeys=message.active?message:null;
    if(message.type==='cr-switch-layer')switchLayer(message.index);
    if(message.type==='cr-background'){pinned=false;window.getSelection()?.removeAllRanges();}
    // Finish the cross-process click or key event before replacing its target.
    if(message.type==='cr-close'||message.type==='cr-jump')requestAnimationFrame(()=>{
      if(event.source!==frame?.contentWindow)return;
      if(message.type==='cr-jump')jumpRelative(message.direction);
      else close();
    });
  });
  function selectionPayload(text,range,kind,targetLanguage=reading.targetLanguage){
    if(weread?.containsRange(range)){const request=weread.requestForRange(range,kind);if(request)return request;}
    const node=range?.commonAncestorContainer,block=site.readingBlock(node,readingBlock);
    let raw=text,start=0,end=text.length;
    if(range){
      const {nodes,info}=readingUnits(block),scope=textScope(nodes,info),offsets=rangeOffsets(range,scope.segments);
      if(!offsets)return null;
      raw=scope.text;({start,end}=offsets);
    }
    text=norm(raw.slice(start,end));
    const languageHint=targetLanguage==='auto'&&declaredLanguage(range?.startContainer);
    const sentence=extractSentence(raw,start,end,2200,targetLanguage)||text;
    const original=norm(raw),edges=selectionEdges(raw,start,end);
    let context=original;
    if(original.length>3000){
      const at=locateOccurrence(original,{selected:text,context:original,...edges})?.start??norm(raw.slice(0,start)).length;
      const from=Math.max(0,Math.min(at-Math.floor((3000-text.length)/2),original.length-3000));
      context=norm(original.slice(from,from+3000));
    }
    return {kind:kind||selectionKind(text,targetLanguage),selected:text,sentence,context,...edges,...(languageHint?{languageHint}:{}),source:site.canonicalSource(node,location.href,document.title)};
  }
  function openSelection(original,rect,{autoSubmit=false}={},anchorNode){
    if(!original?.selected)return;
    const request=index.select(original);
    open({mode:'selection',request,completedWord:request.selected.length>original.selected.length,autoSubmit},rect,true,[],anchorNode);
  }
  function showSelection(fallback='',options={}){
    if(!enabled)return;
    const selection=window.getSelection(),native=selection?.isCollapsed&&weread?.selection();
    if(native){openSelection(native.request,native.rect,options);return;}
    const text=norm(selection?.toString()||fallback);if(!text)return;
    if(text.length>1600){open({mode:'notice',message:'selection.limit'},selection?.rangeCount?selection.getRangeAt(0).getBoundingClientRect():{left:24,top:40,bottom:60},true);return;}
    const range=selection?.rangeCount&&!selection.isCollapsed?selection.getRangeAt(0):null;
    const node=range?.commonAncestorContainer,element=node?.nodeType===Node.TEXT_NODE?node.parentElement:node;
    if(element?.closest?.(outside))return;
    const rect=range?.getBoundingClientRect();
    openSelection(selectionPayload(text,range),rect&&rect.width?rect:{left:24,top:40,bottom:60},options,range?.startContainer);
  }
  function clearHighlights(){
    weread?.paintMarks();
    for(const kind of markKinds)window.CSS?.highlights?.delete('context-reader-'+kind);
  }
  const urlSignature=urls=>JSON.stringify([...urls].sort());
  function resetPage(){
    scanRevision++;seen.clear();
    pageUrls=[];pageTasks=[];passages=[];lastAnchors='';lastVisibleUrls='';
    cancelAnimationFrame(captionFrame);captionFrame=0;captionRoots.clear();captionMarks=[];captionOverlaps=[];overlaps=[];
  }
  function syncLocation(force=false){
    if(!force&&location.href===lastHref)return false;
    const previous=lastLocation;
    lastHref=location.href;lastLocation=safeUrl(lastHref);invalidateCardCache();
    if(enabled){
      releaseMedia(false);close();resetPage();marks=[];nodeHits=new WeakMap();
      // Keep paint stable for an ordinary document fragment change.
      if(force||lastLocation!==previous)clearHighlights();
      void refreshPage(visibleUrls());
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
      scanRevision++;pageUrls=urls;pageTasks=tasks;passages=savedPassages;
      scheduleScan();
    }catch{}
  }
  async function refresh(){
    if(!enabled)return;
    const revision=++indexRevision,urls=visibleUrls();
    void refreshPage(urls);
    try{
      const [items,next,policy]=await Promise.all([call('CR_GET_INDEX'),call('CR_READING_LOCALE'),call('CR_READING_POLICY')]);
      if(!enabled||revision!==indexRevision)return;
      const prepared=await inSlices(buildReadingIndex(items,next.targetLanguage,next.nativeLanguage,index),()=>revision===indexRevision);
      if(!enabled||revision!==indexRevision)return;
      const intensityChanged=reading.readingIntensity!==next.readingIntensity;
      reading={...next,dimRepeats:policy.dimRepeats};
      setLanguage(next.uiLocale);
      weread?.setLanguage(reading.targetLanguage);
      if(intensityChanged)updateHighlightStyles();
      scanRevision++;index=prepared;scheduleScan();
    }catch{}
  }
  async function scan(){
    clearTimeout(scanTimer);scanTimer=null;if(!enabled)return;
    syncPageTheme();
    syncLocation();
    const urls=visibleUrls(),signature=urlSignature(urls);
    // Discovery runs inside the fixed scan throttle, including on an empty index.
    if(signature!==lastVisibleUrls)void refreshPage(urls,signature);
    const revision=++scanRevision,root=document.body;
    if(!root)return;
    if(!style.isConnected)document.documentElement.append(style);
    const next=[],ranges=[],encountered=new Set(),hits=new WeakMap();
    const empty=!index.entries.length&&!pageTasks.length&&!passages.length;
    if(!empty){
      const current=()=>revision===scanRevision&&root===document.body;
      await inSlices(collectMarks(root,next,ranges,encountered,hits),current);
      if(!current())return;
    }
    // Keep the previous paint and its hover index together until every block
    // is ready. A stale navigation, disabled site or older index cannot win.
    marks=next;overlaps=ranges;nodeHits=hits;seen=encountered;captionMarks=[];captionOverlaps=[];
    if(empty){clearHighlights();site.layoutCaptions?.(true);notifyPage();return;}
    paintPage();
    if(site.caption){
      cancelAnimationFrame(captionFrame);captionFrame=0;captionRoots.clear();
      for(const element of root.querySelectorAll(site.caption))captionRoots.add(element);
      scanCaptions();
    }else reportAnchors();
  }
  function paintPage(){
    if(!visible)clearHighlights();
    else{
      weread?.paintMarks(marks,overlaps,reading.readingIntensity);
      if(window.CSS?.highlights&&window.Highlight){
        for(const kind of markKinds){
          const highlight=new Highlight();
          highlight.priority=markTypes[kind]?.priority??0;
          CSS.highlights.set('context-reader-'+kind,highlight);
        }
        paint(marks,overlaps,'add');
        if(captionMarks.length)paint(captionMarks,captionOverlaps,'add');
      }
    }
  }
  function segmentAt(segments,offset){
    let lo=0,hi=segments.length;
    while(lo<hi){
      const mid=(lo+hi)>>>1;
      if(segments[mid].end<=offset)lo=mid+1;else hi=mid;
    }
    return segments[lo]?.start<=offset?lo:-1;
  }
  function* collectMarks(root,marks,overlapRanges,encountered,hits){
    const caption=root!==document.body,firstMark=marks.length;
    const blocks=new Map(),{nodes,info}=readingUnits(root,!caption);
    const allNodes=passages.length||pageTasks.length?[]:null;
    let work=0;
    for(const node of nodes){
      const {block}=info(node);
      if(!blocks.has(block))blocks.set(block,[]);
      blocks.get(block).push(node);allNodes?.push(node);
      if(++work%64===0)yield;
    }
    const segmentsFor=nodes=>textScope(nodes,info);
    const add=({start,end,...rest},{text,segments})=>{
      const from=segmentAt(segments,start),to=segmentAt(segments,end-1);
      if(from<0||to<0)return null;
      const first=segments[from],last=segments[to],surface=norm(text.slice(start,end));
      const range=document.createRange();
      range.setStart(first.node,start-first.start);range.setEnd(last.node,end-last.start);
      if(from!==to&&norm(range.toString()).replace(/\s/g,'')!==surface.replace(/\s/g,''))return null;
      const hitNodes=[];
      for(let i=from;i<=to;i++)hitNodes.push(segments[i].node);
      return {range,start,end,...rest,surface,hitNodes};
    };
    const scopes=[];
    for(const group of blocks.values()){
      scopes.push(segmentsFor(group));
      if(++work%64===0)yield;
    }
    // A selection may span inline nodes or several paragraphs. Consider their
    // reading ancestors, and accept one unique range only. Repeated unchanged
    // paragraphs without enough positional evidence remain unmarked.
    const anchors=[...passages.map(p=>({passage:p,request:p.request})),...pageTasks.map(task=>({task,request:task.request}))];
    if(anchors.length){
      const parents=new Map(),anchorScopes=scopes.map(scope=>({scope,context:norm(scope.text)}));
      const contexts=[...new Set(anchors.map(a=>norm(a.request.context)))];
      if(!caption)for(const block of blocks.keys()){
        for(let p=block.parentElement;p;p=p.parentElement){
          if(!parents.has(p)&&p.matches(blockSelector))parents.set(p,[]);
          if(p===root)break;
        }
        if(++work%64===0)yield;
      }
      // Build cross-block candidates from the already-filtered text in DOM order.
      for(const node of allNodes){
        for(let p=node.parentElement;p;p=p.parentElement){
          parents.get(p)?.push(node);if(p===root)break;
        }
        if(++work%64===0)yield;
      }
      for(const nodes of parents.values()){
        const scope=segmentsFor(nodes),context=norm(scope.text);
        if(contexts.some(value=>context.includes(value)))anchorScopes.push({scope,context});
        if(++work%32===0)yield;
      }
      const locate=request=>{
        const found=[],native=!caption&&weread?.locate(request),context=norm(request.context);
        if(native)found.push({range:native,surface:native.toString(),hitNodes:allNodes.filter(n=>native.intersectsNode(n))});
        for(const candidate of anchorScopes){
          if(!candidate.context.includes(context))continue;
          const match=locateOccurrence(candidate.scope.text,request);
          const mark=match&&add(match,candidate.scope);if(!mark)continue;
          const {range}=mark,source=request.source?.url;
          if(weread?.containsRange(range))continue;
          if(!site.matchesAnchor(range.startContainer,source)||range.startContainer!==range.endContainer&&!site.matchesAnchor(range.endContainer,source))continue;
          if(!found.some(m=>m.range.compareBoundaryPoints(Range.START_TO_START,range)===0&&m.range.compareBoundaryPoints(Range.END_TO_END,range)===0))found.push(mark);
        }
        return found.length===1?found[0]:null;
      };
      for(const anchor of anchors){const match=locate(anchor.request);if(!match)continue;marks.push({...match,...anchor,kind:anchor.task?taskMark(anchor.task.state):'passage'});
        if(anchor.task?.state==='confirm'&&anchor.task.suggested){const expanded=expandSelection(anchor.request,anchor.task.suggested,anchor.request.targetLanguage||reading.targetLanguage),proposed=expanded&&locate(expanded);if(proposed)marks.push({...proposed,...anchor,kind:'suggestion'});}
      }
    }
    for(const scope of scopes){
      if(++work%32===0)yield;
      let active=[],nextBarrier=0;
      const intersections=[];
      let segment=0;
      const languageAt=reading.targetLanguage==='auto'?start=>{
        while(scope.segments[segment].end<=start)segment++;
        return declaredLanguage(scope.segments[segment].node);
      }:undefined;
      const matches=yield* index.scan(scope.text,languageAt);
      for(const match of matches){
        if(++work%64===0)yield;
        // Raw HTML source newlines collapse to a space. Only real block/line
        // transitions in this projection can veto a lexical match.
        while(scope.barriers[nextBarrier]<=match.start)nextBarrier++;
        if(scope.barriers[nextBarrier]<match.end)continue;
        const mark=add(match,scope);if(!mark)continue;
        if(match.parts){
          mark.ranges=match.parts.map(part=>add(part,scope)?.range);
          if(mark.ranges.some(range=>!range))continue;
        }
        mark.kind=expressionKind(mark.entry)==='word'?'known':'phrase';
        mark.dimmed=dimMark(mark.entry,encountered,reading.dimRepeats);
        mark.companions=[];
        marks.push(mark);
        // Keep one hover target and one count. Intersect ink spans only,
        // not the pronouns between a verb and its particle.
        active=active.filter(other=>other.end>mark.start);
        for(const other of active){
          if(other.entry.id===mark.entry.id)continue;
          let touches=false;
          for(const a of mark.parts||[mark])for(const b of other.parts||[other]){
            const start=Math.max(a.start,b.start),end=Math.min(a.end,b.end);
            if(start>=end)continue;
            touches=true;
            if(!mark.dimmed&&!other.dimmed)intersections.push({start,end});
          }
          if(touches){mark.companions.push(other);other.companions.push(mark);}
        }
        active.push(mark);
      }
      intersections.sort((a,b)=>a.start-b.start);
      for(let i=0;i<intersections.length;i++){
        const intersection=intersections[i];
        while(intersections[i+1]?.start<=intersection.end)intersection.end=Math.max(intersection.end,intersections[++i].end);
        const mark=add(intersection,scope);if(mark)overlapRanges.push(mark);
      }
    }
    for(let i=firstMark;i<marks.length;i++){
      if(++work%128===0)yield;
      const mark=marks[i];
      for(const n of mark.hitNodes){
        const list=hits.get(n)||[];
        list.push({from:n===mark.range.startContainer?mark.range.startOffset:0,to:n===mark.range.endContainer?mark.range.endOffset:n.textContent.length,mark});
        hits.set(n,list);
      }
    }
  }
  function paint(items,intersections,operation){
    if(!visible||!window.CSS?.highlights)return;
    for(const mark of items){
      if(mark.rows)continue;
      const kind=mark.dimmed?'dimmed':mark.kind;
      for(const range of mark.ranges||[mark.range]){
        CSS.highlights.get('context-reader-'+kind)?.[operation](range);
        if(kind==='phrase')CSS.highlights.get('context-reader-known')?.[operation](range);
      }
    }
    const overlap=CSS.highlights.get('context-reader-overlap');
    if(overlap)for(const {range,rows} of intersections)if(!rows)overlap[operation](range);
  }
  function scanCaptions(){
    captionFrame=0;
    if(!enabled)return;
    site.layoutCaptions?.(true);
    paint(captionMarks,captionOverlaps,'delete');
    for(const mark of captionMarks)for(const node of mark.hitNodes)nodeHits.delete(node);
    captionMarks=[];captionOverlaps=[];
    const captionSeen=new Set();
    // Caption churn must not copy or rescan the page-wide vocabulary.
    const encountered={has:id=>seen.has(id)||captionSeen.has(id),add:id=>captionSeen.add(id)};
    for(const root of captionRoots){
      if(!root.isConnected||!root.matches(site.caption)){captionRoots.delete(root);continue;}
      // Caption roots are tiny and must finish within this video frame.
      for(const _ of collectMarks(root,captionMarks,captionOverlaps,encountered,nodeHits)){}
    }
    paint(captionMarks,captionOverlaps,'add');
    reportAnchors();
  }
  function reportAnchors(){
    notifyPage();
    if(!pageTasks.length)return;
    const found=[...new Set([...marks,...captionMarks].filter(m=>m.task).map(m=>m.task.id))],anchorsSignature=JSON.stringify([lastLocation,pageUrls,pageTasks.map(t=>t.id),found]);
    if(anchorsSignature!==lastAnchors){
      lastAnchors=anchorsSignature;void call('CR_TASK_ANCHORS',{found,urls:pageUrls}).catch(()=>{if(lastAnchors===anchorsSignature)lastAnchors='';});
    }
  }
  const style=document.createElement('style');style.dataset.contextReader='highlights';
  function colorLuminance(value,minAlpha=0){
    const rgb=value.match(/^rgba?\((.+)\)$/u),srgb=value.match(/^color\(srgb\s+(.+)\)$/u);
    const channels=(rgb?.[1]||srgb?.[1]||'').trim().split(/[\s,/]+/u);
    if(channels.length<3)return null;
    const unit=(value,scale)=>value==='none'?0:value.endsWith('%')?Number(value.slice(0,-1))/100:Number(value)/scale;
    const [r,g,b,alpha='1']=channels;
    const opacity=unit(alpha,1);
    if(!Number.isFinite(opacity)||opacity<minAlpha)return null;
    const linear=[r,g,b].map(value=>{
      const s=Math.max(0,Math.min(1,unit(value,rgb?255:1)));
      return s<=0.04045?s/12.92:((s+0.055)/1.055)**2.4;
    });
    if(!linear.every(Number.isFinite))return null;
    return 0.2126*linear[0]+0.7152*linear[1]+0.0722*linear[2];
  }
  function detectPageDark(){
    const body=document.body,reading=weread?.surfaceElement()||(site.surface&&document.querySelector(site.surface))||document.querySelector('main, article, [role="main"]')||body||document.documentElement;
    if(weread&&body?.classList.contains('wr_whiteTheme'))return false;
    for(let el=reading;el;el=el.parentElement){
      const luminance=colorLuminance(getComputedStyle(el).backgroundColor,0.2);
      if(luminance!==null)return luminance<0.32;
    }
    const ink=body?colorLuminance(getComputedStyle(body).color):null;
    return ink!==null?ink>0.55:themeMedia.matches;
  }
  function updateHighlightStyles(){
    const captions=site.caption?`:is(${site.caption},${site.caption} *)`:'';
    const css=(kind,dark)=>markStyle(kind==='dimmed'?'known':kind,dark,reading.readingIntensity,kind==='dimmed');
    style.textContent=(site.selectable?`:is(${site.selectable}),:is(${site.selectable}) *{-webkit-user-select:text!important;user-select:text!important;cursor:text;}`:'')+
      (site.captionStyles||'')+(weread?.markStyles(markKinds,pageDark,reading.readingIntensity)||'')+
      markKinds.map(kind=>`::highlight(context-reader-${kind}){${css(kind,pageDark)}}`+
        (captions?`${captions}::highlight(context-reader-${kind}){${css(kind,true)}}`:'')).join('')+
      '@media(forced-colors:active){'+markKinds.map(kind=>`::highlight(context-reader-${kind}){background-color:Highlight!important;color:HighlightText!important;text-decoration-color:HighlightText!important;}`).join('')+'}';
  }
  function syncPageTheme(){
    const dark=detectPageDark();
    if(dark!==pageDark){pageDark=dark;updateHighlightStyles();}
  }
  function updateAppearance(){syncPageTheme();const dark=isDark();
    const glass=shadow?.querySelector('[data-reader-glass]');if(glass)glass.style.backgroundColor='color-mix(in srgb,'+(dark?sandDark:sand).sand2+' 35%,transparent)';if(frame)frame.style.colorScheme=dark?'dark':'light';}

  updateHighlightStyles();void call('CR_APPEARANCE').then(value=>{appearancePreference=value;updateAppearance();}).catch(()=>{});
  themeMedia.addEventListener('change',updateAppearance);
  const inRect=(x,y,rect)=>x>=rect.left&&x<=rect.right&&y>=rect.top&&y<=rect.bottom;
  const distanceSquared=(x,y,rect)=>Math.max(0,rect.left-x,x-rect.right)**2+Math.max(0,rect.top-y,y-rect.bottom)**2;
  const hitRank={confirm:4,attention:4,pending:3,suggestion:2,known:1,phrase:1,passage:0};
  const markKey=mark=>mark.task?'task:'+mark.task.id:mark.entry?'entry:'+mark.entry.id:'passage:'+mark.passage.id;
  const rowAtPoint=(mark,x,y)=>mark.rows?.find(row=>inRect(x,y,row.getBoundingClientRect()));
  function marksAtPoint(x,y){
    const exact=new Set();
    const hitsPoint=mark=>(mark.ranges||[mark.range]).some(range=>[...range.getClientRects()].some(rect=>inRect(x,y,rect)));
    const caret=document.caretPositionFromPoint?.(x,y),r=caret?{startContainer:caret.offsetNode,startOffset:caret.offset}:document.caretRangeFromPoint?.(x,y);
    for(const {from,to,mark} of r&&nodeHits.get(r.startContainer)||[]){
      if(r.startOffset>=from&&r.startOffset<=to&&hitsPoint(mark))exact.add(mark);
    }
    if(weread?.containsPoint(x,y))for(const mark of marks){
      if(rowAtPoint(mark,x,y))exact.add(mark);
    }
    const seen=new Set(),unique=mark=>{
      const key=markKey(mark);if(seen.has(key))return false;
      seen.add(key);return true;
    };
    const canonicalHit=mark=>Number(!!mark.entry&&formKey(mark.surface)===formKey(mark.entry.canonical));
    const hits=[...exact].sort((a,b)=>hitRank[b.kind]-hitRank[a.kind]||a.surface.length-b.surface.length||canonicalHit(b)-canonicalHit(a)).filter(unique);
    if(hits[0]?.entry&&hits[0].companions.length){
      const companions=hits[0].companions.slice().sort((a,b)=>a.start-b.start||a.end-b.end).filter(unique);
      const passage=hits.findIndex(mark=>mark.passage);
      hits.splice(passage<0?hits.length:passage,0,...companions);
    }
    return hits;
  }
  const canTrackHover=()=>enabled&&visible&&!pinned&&!hovering&&(marks.length||captionMarks.length||media);
  const canOpenHover=()=>canTrackHover()&&!window.getSelection()?.toString().trim()&&!weread?.blocked();
  function sameMark(a,b){
    if(a===b)return true;
    if(a.kind!==b.kind||markKey(a)!==markKey(b))return false;
    const x=a.range,y=b.range;
    return x.startContainer===y.startContainer&&x.startOffset===y.startOffset&&x.endContainer===y.endContainer&&x.endOffset===y.endOffset;
  }
  const sameStack=(a,b)=>a?.length===b.length&&a.every((mark,i)=>sameMark(mark,b[i]));
  function updateHover(){
    pointerFrame=0;
    if(!canOpenHover()){cancelHover();return;}
    const hits=marksAtPoint(pointerX,pointerY);
    if(!hits.length){
      cancelHover();
      if(host||media)closeTimer ||= setTimeout(close,220);
      return;
    }
    cancelClose();
    if(site.caption&&hits[0].range.startContainer.parentElement.closest(site.caption))holdCaption(hits[0].range.startContainer);
    if(frame&&sameStack(activeMarks,hits)){cancelHover();return;}
    if(sameStack(hoverCandidate,hits))return;
    cancelHover();hoverCandidate=hits;
    let delay=HOVER_INTENT_MS;
    if(frame&&!pinned&&host&&prevPointerX!==undefined){
      const bounds=host.getBoundingClientRect();
      if(distanceSquared(pointerX,pointerY,bounds)<distanceSquared(prevPointerX,prevPointerY,bounds))delay=CORRIDOR_INTENT_MS;
    }
    hoverTimer=setTimeout(()=>{
      cancelHover();if(!canOpenHover())return;
      const current=marksAtPoint(pointerX,pointerY);
      if(!sameStack(hits,current))return;
      const anchor=rowAtPoint(current[0],pointerX,pointerY)||current[0].range;
      open(markPayload(current[0],current.length>1),anchor.getBoundingClientRect(),false,current);
    },delay);
  }
  document.addEventListener('pointermove',event=>{
    // Layout and WeRead's native-widget checks run once per frame, never per pixel.
    if(event.buttons||event.pointerType==='touch'||event.target===host)return;
    // A cross-process iframe can consume pointerleave. A move back in the
    // article is also proof of exit, even if the iframe postMessage is late.
    if(hovering)trackCardPointer(false);
    if(!canTrackHover())return;
    prevPointerX=pointerX;prevPointerY=pointerY;pointerX=event.clientX;pointerY=event.clientY;
    if(!pointerFrame)pointerFrame=requestAnimationFrame(updateHover);
  },{passive:true});
  document.addEventListener('pointerout',event=>{
    if(event.relatedTarget!==null)return;
    cancelHover();if(pointerFrame){cancelAnimationFrame(pointerFrame);pointerFrame=0;}
    if(media&&!pinned&&!hovering)closeTimer ||= setTimeout(close,220);
  },{passive:true});
  document.addEventListener('mouseup',event=>{if(!enabled||event.composedPath().includes(host))return;setTimeout(()=>{if(!enabled)return;const sel=window.getSelection();if(sel?.rangeCount&&norm(sel.toString())&&sel.anchorNode?.parentElement&&!sel.anchorNode.parentElement.closest('input,textarea,[contenteditable="true"]'))showSelection();},0);});
  document.addEventListener('keydown',event=>{
    if(event.isComposing||event.keyCode===229)return;
    if(event.key==='Escape')close();
    if(!enabled||!visible||!event.isTrusted||event.defaultPrevented||event.repeat||event.metaKey||event.ctrlKey||
      event.composedPath().some(n=>n.isContentEditable||n.matches?.('input,textarea,select,[role="textbox"]')))return;
    if(event.altKey&&!event.shiftKey&&['KeyJ','KeyK'].includes(event.code)){
      if(jumpRelative(event.code==='KeyJ'?1:-1)){event.preventDefault();event.stopPropagation();}
      return;
    }
    if(cardKeys&&!event.altKey&&activeMarks[activeLayerIndex]?.entry&&
      (event.code==='KeyS'||!event.shiftKey&&(['KeyM','KeyH','KeyU'].includes(event.code)||event.code==='Space'&&cardKeys.reveal))){
      event.preventDefault();event.stopPropagation();
      // Runtime-only channel: a web parent must not be able to synthesize M.
      chrome.runtime.sendMessage({type:'CR_CARD_SHORTCUT',nonce,code:event.code,shift:event.shiftKey}).catch(()=>{});
      return;
    }
    if(media&&[' ','k','K','MediaPlayPause'].includes(event.key)&&!event.target.closest?.('input,textarea,[contenteditable="true"]'))media.pausedByCR=false;
  },true);
  document.addEventListener('pointerdown',event=>{
    cancelHover();cancelAnimationFrame(pointerFrame);pointerFrame=0;
    if(event.composedPath().includes(host))return;
    if(media&&event.target.closest?.('video,.ytp-play-button,[data-e2e="video-play"],[data-e2e="video-pause"]'))media.pausedByCR=false;
    if((host||media)&&!window.getSelection()?.toString().trim())close();
  },true);
  window.addEventListener('popstate',onRouteChange);
  window.addEventListener('hashchange',onRouteChange);
  window.navigation?.addEventListener?.('currententrychange',onRouteChange);
  for(const type of ['yt-navigate-finish','turbo:load','soft-nav:end'])document.addEventListener(type,()=>{
    if(enabled){syncLocation(true);scheduleScan();}
  });
  window.addEventListener('scroll',()=>{
    if(location.href!==lastHref&&safeUrl(location.href)!==lastLocation)onRouteChange();
    if(!pinned)close();
    else if(jumpAnchor){anchorRect=jumpAnchor.getBoundingClientRect();position(frameHeight,frameWidth);}
  },{passive:true,capture:true});
  window.addEventListener('resize',()=>{if(!frame)return;if(!pinned){close();return;}position(frameHeight||host.clientHeight,frameWidth||(frameExpanded?478:430));});
  const ownNode=node=>node===style||node.id==='context-reader-host'||weread&&node.closest?.('#context-reader-weread-text');
  // Live DOM Ranges can collapse onto a *connected* parent when a virtual
  // row disappears. Check the original text nodes, not just startContainer.
  const detached=mark=>mark.range.collapsed||mark.hitNodes.some(node=>!node.isConnected);
  function pruneDetached(){
    const removed=marks.filter(detached),removedOverlaps=overlaps.filter(detached);
    if(removed.length||removedOverlaps.length){
      paint(removed,removedOverlaps,'delete');
      marks=marks.filter(m=>!detached(m));overlaps=overlaps.filter(m=>!detached(m));
      for(const mark of removed)for(const node of mark.hitNodes){
        const live=nodeHits.get(node)?.filter(hit=>!detached(hit.mark));
        if(live?.length)nodeHits.set(node,live);else nodeHits.delete(node);
      }
    }
    if(!pinned&&activeMarks.some(detached))close();
    if(hoverCandidate?.some(detached))cancelHover();
  }
  function captionChange(change){
    const element=change.target.nodeType===1?change.target:change.target.parentElement;
    const root=element?.closest(site.caption);
    if(root)captionRoots.add(root);
    if(root||captionRoots.has(element))return true;
    let onlyCaptions=change.type==='childList';
    for(const node of [...change.addedNodes,...change.removedNodes]){
      if(node.nodeType!==1){onlyCaptions=false;continue;}
      if(node.matches(site.caption)){if(node.isConnected)captionRoots.add(node);}
      else{
        if(node.isConnected)for(const child of node.querySelectorAll(site.caption))captionRoots.add(child);
        if(!site.captionContainer||!node.matches(site.captionContainer))onlyCaptions=false;
      }
    }
    return onlyCaptions||site.captionContainer&&element?.closest(site.captionContainer);
  }
  const layoutStyle=/(?:^|;)\s*(?:display|visibility|content-visibility|white-space|all)\s*:/i;
  let themeFrame;
  function affectsReading({type,target,attributeName,oldValue}){
    // Permalinks may be in a navigation/header outside the reading text.
    if(attributeName==='href'||attributeName==='rel'||attributeName==='permalink')return true;
    const parent=type==='childList'?target:target.parentElement;
    if(parent?.closest(outside))return false;
    if(attributeName==='style'){
      const style=target.getAttribute('style')||'';
      if(!layoutStyle.test(style)&&!layoutStyle.test(oldValue)){
        if(!themeFrame&&/color|background|--/i.test(style+';'+oldValue)){
          themeFrame=requestAnimationFrame(()=>{themeFrame=0;if(enabled)syncPageTheme();});
        }
        return false;
      }
    }
    return true;
  }
  const observer=new MutationObserver(changes=>{
    if(!enabled)return;
    let full=false,removed=false,captions=false;
    for(const change of changes){
      if(ownNode(change.target)||host?.contains(change.target)||change.type==='childList'&&[...change.addedNodes,...change.removedNodes].every(ownNode))continue;
      if(site.caption&&captionChange(change)){captions=true;continue;}
      if(!affectsReading(change))continue;
      full=true;
      if(change.removedNodes.length||change.type==='characterData')removed=true;
    }
    if(removed){scanRevision++;pruneDetached();}
    if(captions&&!pinned&&activeMarks.some(detached))close();
    if(captions&&!captionFrame)captionFrame=requestAnimationFrame(scanCaptions);
    if(full)scheduleScan();
  });
  weread?.subscribe(event=>{
    if(!enabled)return;
    if(event.type==='selection')openSelection(event.request,event.rect);
    if(event.type==='native')close();
    if(event.type==='content'){
      if(event.pageChanged){invalidateCardCache();if(!geometryLocked)close();}
      scan();
    }
  });
  function applyEnabled(value){const next=!!value;if(next===enabled)return;enabled=next;indexRevision++;pageRevision++;visible=true;resetPage();
    weread?.setEnabled(next);
    if(enabled){
      document.documentElement.append(style);
      site.layoutCaptions?.(true);
      observer.observe(document.documentElement,{subtree:true,childList:true,characterData:true,attributes:true,attributeOldValue:true,attributeFilter:['hidden','aria-hidden','class','style','lang','href','rel','data-testid','data-e2e','role','permalink']});
      void refresh();
    }
    else{invalidateCardCache();observer.disconnect();site.layoutCaptions?.(false);clearTimeout(scanTimer);scanTimer=null;close();marks=[];nodeHits=new WeakMap();index=readingIndex([]);clearHighlights();style.remove();}
  }
  const allMarks=()=>captionMarks.length?[...marks,...captionMarks]:marks;
  function pageState(){
    const expressions=new Map();
    let count=0,pendingCount=0;
    if(enabled)for(const {task,entry,surface} of allMarks()){
      if(task){pendingCount++;continue;}
      count++;
      if(!entry)continue;
      if(!expressions.has(entry.id))expressions.set(entry.id,{id:entry.id,canonical:entry.canonical,surface,stage:entry.stage,
        targetLanguage:entry.targetLanguage,meaning:entry.baseMeanings?.[0]||'',count:0});
      expressions.get(entry.id).count++;
    }
    return {enabled,marks:enabled&&visible,count,pendingCount,expressions:[...expressions.values()],...(weread?{readingSupport:weread.state()}:{})};
  }
  function notifyPage(){
    if(!subscribers.size)return;
    const state=pageState();
    for(const port of subscribers)port.postMessage(state);
  }
  chrome.runtime.onConnect.addListener(port=>{
    if(port.name!=='cr-page'||port.sender.url!==chrome.runtime.getURL('popup.html'))return;
    subscribers.add(port);port.onDisconnect.addListener(()=>subscribers.delete(port));
    port.postMessage(pageState());
  });
  const jumpTarget=mark=>mark.rows?.[0]||mark.ranges?.[0]||mark.range;
  function jump(mark){
    const target=jumpTarget(mark),element=target.startContainer?.parentElement||target;
    const behavior=matchMedia('(prefers-reduced-motion: reduce)').matches?'instant':'smooth';
    if(element.getBoundingClientRect().height>innerHeight)window.scrollBy({top:target.getBoundingClientRect().top-innerHeight/2,behavior});
    else element.scrollIntoView({block:'center',inline:'nearest',behavior});
    open(markPayload(mark,false),target.getBoundingClientRect(),true,[mark]);
    jumpAnchor=target;
    return true;
  }
  function jumpRelative(direction){
    if(!enabled||!visible)return false;
    const items=allMarks().filter(m=>m.entry&&!detached(m));
    if(!items.length)return false;
    const current=activeMarks[activeLayerIndex],index=current?items.findIndex(m=>sameMark(m,current)):-1;
    if(index!==-1)return jump(items[(index+direction+items.length)%items.length]);
    const next=direction===1?items.find(m=>jumpTarget(m).getBoundingClientRect().top>=0):items.findLast(m=>jumpTarget(m).getBoundingClientRect().bottom<=innerHeight);
    return jump(next||items.at(direction===1?0:-1));
  }
  chrome.runtime.onMessage.addListener((message,_sender,respond)=>{
    switch(message.type){
      case 'CR_APPEARANCE_CHANGED':appearancePreference=message.appearance;updateAppearance();respond({ok:true});break;
      case 'CR_LOCALE_CHANGED':setLanguage(message.uiLocale);respond({ok:true});break;
      case 'CR_INDEX_CHANGED':invalidateCardCache();void refresh();respond({ok:true});break;
      case 'CR_EXPLAIN_SELECTION':showSelection(message.text,{autoSubmit:true});respond({ok:enabled});break;
      case 'CR_PAGE_STATE':respond(pageState());break;
      case 'CR_ACTIVE_REVISIT':{
        const layer=activeLayers[activeLayerIndex]?.payload;
        const request=layer?.mode==='known'&&layer.entry?.id===message.id&&nonce===message.nonce&&layer.request;
        respond(request?{...request.source,sentenceHint:request.sentence}:null);break;
      }
      case 'CR_READING_CHANGED':policyRevision++;applyEnabled(message.enabled);notifyPage();respond(pageState());break;
      case 'CR_TOGGLE_MARKS':if(enabled){visible=!visible;paintPage();close();notifyPage();}respond(pageState());break;
      case 'CR_JUMP_TO_MARK':{
        const items=enabled&&visible?allMarks().filter(m=>m.entry?.id===message.entryId&&!detached(m)):[];
        const index=message.occurrenceIndex%items.length;
        respond(items[index]&&jump(items[index])?{index,count:items.length}:null);break;
      }
    }
  });
  void call('CR_READING_POLICY').then(policy=>{if(!policyRevision)applyEnabled(policy.enabled);if(enabled&&window.getSelection()?.toString().trim())showSelection();}).catch(()=>{});
})();

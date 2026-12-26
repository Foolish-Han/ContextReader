import {sand,sandDark} from '@radix-ui/colors';
import {expressionKind} from '../shared/core.mjs';

const XHTML='http://www.w3.org/1999/xhtml';
const CARD_CACHE_LIMIT=64;
const UNCACHEABLE=new Set(['queued','preparing','running','confirm']);

// Mounts the shared Context Reader editorial card (card.html) inside Zotero's
// main chrome window so it can float cleanly above nested PDF/EPUB iframes,
// expand smoothly, and never be clipped by PDF page containers.
export function createCardHost({getMainWindow,bridge,uiBridgeHub,isDark,getCardUrl}){
  let host=null,frame=null,glass=null,win=null,nonce='',pinned=false,hovering=false;
  let anchorRect=null,frameExpanded=false,frameWidth=430,frameHeight=240,geometryLocked=false,pendingGeometry=null;
  let activeMarks=[],activeLayers=[],activeLayerIndex=0,layerRevision=0,cardMaxHeight=720;
  let closeTimer=null,cacheRevision=0,initCard=null,lastWinW=0,lastWinH=0,frameBridge=null;
  const cardCache=new Map();
  let anchorOwner=null,measureAnchor=null;

  const clearTimer=()=>{if(closeTimer){clearTimeout(closeTimer);closeTimer=null;}};

  function invalidateCache(){cacheRevision++;cardCache.clear();}
  function rememberCard(key,record){
    cardCache.delete(key);cardCache.set(key,record);
    if(cardCache.size>CARD_CACHE_LIMIT)cardCache.delete(cardCache.keys().next().value);
  }
  function cardLayer(payload){
    if(payload.mode==='notice')return {payload,key:''};
    const {mode,request,savedOnly}=payload,entryId=payload.entry?.id||request?.entryId||'',snippetId=payload.snippetId||'';
    const key=JSON.stringify([mode,entryId,snippetId,savedOnly,request.kind,request.selected,request.before,request.after,request.source?.url]);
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
      const result=await bridge.rpc('CR_CARD_LOAD',{mode,entryId,snippetId,request,savedOnly});
      if(revision!==cacheRevision)return;
      if(!UNCACHEABLE.has(result?.task?.state))rememberCard(key,{identity,result});
      receive(result);
    }catch{}
  }
  function layerMetadata({kind,entry,task,passage}){
    if(entry)return {kind,badge:{word:'单词',compound:'复合词',phrase:'短语'}[expressionKind(entry)]||'单词',label:entry.canonical};
    if(task)return {kind,badge:kind==='pending'?'生成中':kind==='attention'?'需处理':'待确认',label:task.request.selected};
    const text=passage.request.selected;
    return {kind,badge:'句段',label:text.length>24?text.slice(0,23).trimEnd()+'…':text};
  }

  function postToCard(msg){
    frameBridge?.post(msg);
  }

  function position(height=240,width=430){
    if(!host||!anchorRect||!win)return;
    if(geometryLocked){pendingGeometry={height,width};return;}
    const vw=win.innerWidth||win.document.documentElement.clientWidth||1200;
    const vh=win.innerHeight||win.document.documentElement.clientHeight||800;
    const w=Math.min(width,Math.max(280,vw-24));
    let h=Math.min(height,Math.max(120,vh-24));
    let x=Math.max(12,Math.min(anchorRect.left,vw-w-12));
    let y=anchorRect.bottom+8;
    let maxHeight=Math.min(820,vh-28);
    const above=anchorRect.top-20,below=vh-y-12,moreAbove=above>below,room=Math.max(above,below);
    const anchorOnScreen=anchorRect.left>=0&&anchorRect.right<=vw&&anchorRect.top>=0&&anchorRect.bottom<=vh;
    const rightRoom=anchorOnScreen?vw-(anchorRect.right+2)-12:0,leftRoom=anchorOnScreen?anchorRect.left-2-12:0;
    if(activeMarks.length<=1&&room<360&&h>room+24&&(rightRoom>=w||leftRoom>=w)){
      maxHeight=Math.min(820,vh-28);
      h=Math.min(h,maxHeight);
      x=Math.max(12,Math.min(rightRoom>=w?anchorRect.right+2:anchorRect.left-w-2,vw-w-12));
      y=Math.max(12,Math.min(anchorRect.top-24,vh-h-12));
    }else if(activeMarks.length&&room>=120){
      maxHeight=Math.min(maxHeight,room);
      h=Math.min(h,maxHeight);
      if(moreAbove)y=Math.max(12,anchorRect.top-h-8);
    }else if(y+h>vh-12||anchorRect.bottom>vh/2&&anchorRect.top>=h+20){
      y=Math.max(12,anchorRect.top-h-8);
    }
    x=Math.max(12,Math.min(x,vw-w-12));
    y=Math.max(12,Math.min(y,vh-h-12));
    if(cardMaxHeight!==maxHeight){
      cardMaxHeight=maxHeight;
      postToCard({type:'cr-viewport',nonce,maxHeight});
    }
    host.style.left=Math.round(x)+'px';
    host.style.top=Math.round(y)+'px';
    host.style.width=Math.round(w)+'px';
    host.style.height=Math.round(h)+'px';
  }

  function trackPointer(inside){
    hovering=inside;
    if(inside)clearTimer();
    else if(!pinned)closeTimer||=setTimeout(()=>close('pointerleave-timer'),220);
  }

  function pin(){pinned=true;clearTimer();}

  function switchLayer(index){
    const layer=Number.isInteger(index)&&activeLayers[index];
    if(!layer)return;
    pin();
    if(index===activeLayerIndex)return;
    activeLayerIndex=index;
    const openNonce=nonce,revision=++layerRevision,cached=cachedLayer(layer);
    postToCard({type:'cr-layer',nonce:openNonce,index,payload:layer.payload,...(cached?{prefetched:cached.result}:{})});
    if(!cached)void prefetchLayer(layer,result=>{
      if(nonce!==openNonce||activeLayerIndex!==index||layerRevision!==revision)return;
      postToCard({type:'cr-data',nonce:openNonce,result,layerIndex:index});
    });
  }

  function handleCardMessage(message){
    if(!frame||message?.nonce!==nonce)return;
    if(message.type==='cr-ready')initCard?.();
    if(message.type==='cr-interaction'){
      geometryLocked=!!message.active;
      if(!geometryLocked&&pendingGeometry){
        const next=pendingGeometry;pendingGeometry=null;
        position(next.height,next.width);
      }
    }
    if(message.type==='cr-size'){
      frameExpanded=!!message.expanded;
      frameWidth=Number(message.width)||(frameExpanded?478:430);
      frameHeight=Math.max(84,Math.min(820,Number(message.height)||240));
      position(frameHeight,frameWidth);
    }
    if(message.type==='cr-pointer'){
      if(message.inside===true)trackPointer(true);
      else hovering=false;
    }
    if(message.type==='cr-pin')pin();
    if(message.type==='cr-switch-layer')switchLayer(message.index);
    if(message.type==='cr-background')pinned=false;
    if(message.type==='cr-close')close();
  }

  function onWindowPointerDown(event){
    if(!host)return;
    const path=event.composedPath?.()||[];
    if(path.includes(host)||host.contains(event.target))return;
    close('outside-pointerdown');
  }

  function onWindowKeyDown(event){
    if(event.key==='Escape'&&!event.isComposing&&event.keyCode!==229&&host)close();
  }

  function onWindowResize(event){
    if(!host||!win)return;
    if(event&&event.target&&event.target!==win)return;
    const w=win.innerWidth,h=win.innerHeight;
    if(w===lastWinW&&h===lastWinH)return;
    lastWinW=w;lastWinH=h;
    reposition();
  }

  function reposition(){
    if(!host)return;
    const rect=measureAnchor?.();
    if(rect)anchorRect=rect;
    // A mark can disappear during a stage change before the card's pin
    // message arrives. Keep the last rect while the reader is interacting.
    else if(measureAnchor&&!pinned&&!hovering&&!geometryLocked){close();return;}
    position(frameHeight,frameWidth);
  }

  function detachWindowListeners(){
    if(!win)return;
    try{
      win.removeEventListener('pointerdown',onWindowPointerDown,true);
      win.removeEventListener('keydown',onWindowKeyDown,true);
      win.removeEventListener('resize',onWindowResize);
    }catch{}
  }

  function close(){
    clearTimer();
    detachWindowListeners();
    try{frameBridge?.detach();}catch{}
    frameBridge=null;
    geometryLocked=false;pendingGeometry=null;
    try{host?.remove();}catch{}
    host=null;frame=null;glass=null;win=null;nonce='';initCard=null;
    anchorOwner=null;measureAnchor=null;anchorRect=null;
    pinned=false;hovering=false;frameExpanded=false;frameWidth=430;frameHeight=240;
    activeMarks=[];activeLayers=[];activeLayerIndex=0;
  }

  function open(payload,rect,{pin:shouldPin=false,stack=[],markPayloadFn=null,owner=null,measure=null,mainWin=getMainWindow()}={}){
    if(!mainWin?.document?.documentElement)return;
    close();
    win=mainWin;
    lastWinW=win.innerWidth;lastWinH=win.innerHeight;
    pinned=shouldPin;
    anchorRect=rect;
    anchorOwner=owner;
    measureAnchor=measure;
    activeMarks=stack;
    const primary=cardLayer(payload);
    activeLayers=[primary,...stack.slice(1).map(m=>cardLayer(markPayloadFn(m,true)))];
    const layers=stack.map(layerMetadata);
    const dark=isDark();
    const openNonce=nonce=crypto.randomUUID();
    const revision=++layerRevision;
    let prefetched=payload.autoSubmit?undefined:cachedLayer(primary)?.result,initSent=false;
    if(primary.key&&!payload.autoSubmit&&prefetched===undefined){
      void prefetchLayer(primary,result=>{
        if(nonce!==openNonce||activeLayerIndex!==0||layerRevision!==revision)return;
        prefetched=result;
        if(initSent)postToCard({type:'cr-data',nonce:openNonce,result,layerIndex:0});
      });
    }

    const doc=win.document;
    host=doc.createElementNS(XHTML,'div');
    host.id='context-reader-zotero-host';
    host.style.cssText='position:fixed;z-index:2147483640;display:block;pointer-events:auto;border:0;background:transparent;';

    glass=doc.createElementNS(XHTML,'div');
    glass.setAttribute('aria-hidden','true');
    glass.style.cssText='position:absolute;inset:10px;border-radius:20px;pointer-events:none;';
    updateTheme();
    host.appendChild(glass);

    const openedFrame=frame=doc.createXULElement('iframe');
    openedFrame.setAttribute('type','content');
    openedFrame.setAttribute('transparent','true');
    openedFrame.setAttribute('flex','1');
    openedFrame.setAttribute('title',payload.mode==='selection'?'语境划选操作':'语境解释');
    openedFrame.style.cssText=`position:relative;display:block;width:100%;height:100%;border:0;background:transparent;color-scheme:${dark?'dark':'light'};`;
    frameBridge=uiBridgeHub.attachFrame(openedFrame,{
      onCardMessage:message=>{
        if(nonce===openNonce&&frame===openedFrame)handleCardMessage(message);
      },
    });

    initCard=()=>{
      if(initSent||nonce!==openNonce||frame!==openedFrame)return;
      initSent=true;
      postToCard({
        type:'cr-init',
        nonce:openNonce,
        payload:{
          ...payload,
          layers,
          activeLayer:0,
          maxHeight:cardMaxHeight,
          ...(prefetched===undefined?{}:{prefetched}),
        },
      });
    };

    host.addEventListener('pointerenter',()=>trackPointer(true));
    host.addEventListener('pointerleave',()=>trackPointer(false));

    win.addEventListener('pointerdown',onWindowPointerDown,true);
    win.addEventListener('keydown',onWindowKeyDown,true);
    win.addEventListener('resize',onWindowResize);

    host.appendChild(openedFrame);
    doc.documentElement.appendChild(host);
    const compactStart=payload.mode==='selection'&&!payload.autoSubmit;
    frameWidth=compactStart?368:430;frameHeight=compactStart?112:220;
    openedFrame.setAttribute('src',`${getCardUrl()}?theme=${dark?'dark':'light'}#${openNonce}`);
    position(frameHeight,frameWidth);
  }

  function updateTheme(){
    if(!host)return;
    const dark=isDark();
    if(glass){
      glass.style.backgroundColor=dark?sandDark.sand2:sand.sand1;
      glass.style.boxShadow=dark
        ?'0 12px 40px rgba(0,0,0,0.5), 0 2px 8px rgba(0,0,0,0.32)'
        :'0 12px 40px rgba(0,0,0,0.14), 0 2px 8px rgba(0,0,0,0.08)';
    }
    if(frame)frame.style.colorScheme=dark?'dark':'light';
  }

  return {
    open,
    close,
    updateTheme,
    reposition,
    get owner(){return anchorOwner;},
    invalidateCache,
    cancelDismiss:clearTimer,
    scheduleDismiss(){if(host&&!pinned&&!hovering)closeTimer||=setTimeout(()=>close('schedule-dismiss'),220);},
    dismissIfUnpinned(){if(host&&!pinned)close('unpinned-scroll');},
    dismissOnOutsidePointer(){if(host)close('reader-pointerdown');},
    get isOpen(){return !!host;},
    get isPinned(){return pinned;},
    get isHovering(){return hovering;},
    get activeMarks(){return activeMarks;},
    get hostElement(){return host;},
    get frameElement(){return frame;},
  };
}

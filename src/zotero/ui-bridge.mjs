import {errorText} from '../shared/core.mjs';

const RPC_CHANNEL='cr-zotero-rpc';
const RESOURCE_PREFIX='resource://context-reader/';

// Central least-privilege bridge between privileged Zotero chrome code and
// resource://context-reader/ UI iframes (card, library, options).
// Uses Gecko's content-document-global-created observer + Cu.exportFunction
// with a JSON string boundary so:
//   1. UI pages run under non-system resource:// principal (no Firefox chrome
//      innerHTML button/form stripping and no XPCOM exposure).
//   2. __crPostToHost is guaranteed to exist before <script type="module"> runs.
//   3. Zero cross-compartment Xray wrapper issues.
export function createUiBridgeHub({bridge}){
  const frames=new Map(); // iframeElement -> { onCardMessage }
  const windows=new Map(); // contentWindow -> { frame, onCardMessage, unsubscribe }

  function dispatchToWindow(contentWin,payload){
    if(!contentWin||contentWin.closed)return;
    try{
      const detail=JSON.stringify(payload);
      const init=Components.utils.cloneInto({detail},contentWin);
      contentWin.dispatchEvent(new contentWin.CustomEvent('cr-from-host',init));
    }catch(err){
      Zotero.logError?.(err);
    }
  }

  // Always deliver on a fresh main-thread task (matching window.postMessage
  // semantics) so chrome replies never re-enter content JS mid-module or
  // mid-handler.
  function sendToWindow(contentWin,payload){
    if(!contentWin||contentWin.closed)return;
    Services.tm.dispatchToMainThread(()=>dispatchToWindow(contentWin,payload));
  }

  function handleFromWindow(contentWin,rawJson){
    let data;
    try{data=JSON.parse(String(rawJson||''));}catch{return;}
    if(!data||typeof data!=='object')return;
    const entry=windows.get(contentWin);
    if(data.channel===RPC_CHANNEL&&data.kind==='rpc'){
      const {id,type,payload}=data;
      if(type==='__CR_DIAGNOSTICS__'){
        sendToWindow(contentWin,{channel:RPC_CHANNEL,kind:'rpc-reply',id,ok:true,data:bridge.info()});
        return;
      }
      Promise.resolve()
        .then(()=>bridge.rpc(type,payload||{}))
        .then(result=>sendToWindow(contentWin,{channel:RPC_CHANNEL,kind:'rpc-reply',id,ok:true,data:result}))
        .catch(error=>sendToWindow(contentWin,{channel:RPC_CHANNEL,kind:'rpc-reply',id,ok:false,error:errorText(error)}));
      return;
    }
    entry?.onCardMessage?.(data);
  }

  const observer={
    observe(subject,topic){
      if(topic!=='content-document-global-created')return;
      let href='';
      try{href=String(subject?.location?.href||'');}catch{return;}
      if(!href.startsWith(RESOURCE_PREFIX))return;

      let matchedFrame=null,matchedMeta=null;
      for(const [frame,meta] of frames){
        try{
          if(frame.contentWindow===subject){matchedFrame=frame;matchedMeta=meta;break;}
        }catch{}
      }
      if(!matchedFrame)return;

      const unsubscribe=bridge.subscribe(event=>{
        sendToWindow(subject,{channel:RPC_CHANNEL,kind:'event',event});
      });
      const rec={frame:matchedFrame,onCardMessage:matchedMeta.onCardMessage,unsubscribe};
      windows.set(subject,rec);
      matchedMeta.contentWin=subject;

      Components.utils.exportFunction(
        rawJson=>handleFromWindow(subject,rawJson),
        subject,
        {defineAs:'__crPostToHost'}
      );
      if(matchedMeta.queued?.length){
        const pending=matchedMeta.queued;matchedMeta.queued=[];
        for(const msg of pending)sendToWindow(subject,msg);
      }
      subject.addEventListener('unload',()=>{
        unsubscribe();
        windows.delete(subject);
        if(matchedMeta.contentWin===subject)matchedMeta.contentWin=null;
      },{once:true});
    },
  };

  Services.obs.addObserver(observer,'content-document-global-created');

  return {
    attachFrame(frame,{onCardMessage=null}={}){
      const meta={onCardMessage,contentWin:null,queued:[]};
      frames.set(frame,meta);
      return {
        post(payload){
          if(meta.contentWin)sendToWindow(meta.contentWin,payload);
          else meta.queued.push(payload);
        },
        detach(){
          frames.delete(frame);
          if(meta.contentWin){
            const rec=windows.get(meta.contentWin);
            rec?.unsubscribe?.();
            windows.delete(meta.contentWin);
            meta.contentWin=null;
          }
          meta.queued=[];
        },
      };
    },
    destroy(){
      try{Services.obs.removeObserver(observer,'content-document-global-created');}catch{}
      for(const rec of windows.values()){try{rec.unsubscribe?.();}catch{}}
      windows.clear();
      frames.clear();
    },
  };
}

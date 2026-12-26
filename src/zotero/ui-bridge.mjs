import {errorText} from '../shared/core.mjs';

const RPC_CHANNEL='cr-zotero-rpc';
const RESOURCE_PREFIX='resource://context-reader/';
const TOPIC='content-document-global-created';

// WindowProxy survives iframe navigation. Bind the exported RPC function and
// every queued reply to the particular trusted document, not just its window.
export function createUiBridgeHub({bridge}){
  const frames=new Map();
  function observe(win){
    if(!String(win?.location?.href||'').startsWith(RESOURCE_PREFIX))return;
    for(const [frame,meta] of frames){
      if(frame.contentWindow!==win)continue;
      meta.unbind?.();
      const doc=win.document;
      const current=()=>meta.unbind===unbind&&!win.closed&&frame.contentWindow===win&&win.document===doc;
      function post(payload){
        // Avoid synchronous re-entry into the receiving module/handler.
        Services.tm.dispatchToMainThread(()=>{
          if(!current())return;
          const init=Components.utils.cloneInto({detail:JSON.stringify(payload)},win);
          win.dispatchEvent(new win.CustomEvent('cr-from-host',init));
        });
      }
      const unsubscribe=bridge.subscribe(event=>post({channel:RPC_CHANNEL,kind:'event',event}));
      function unbind(){
        if(meta.unbind!==unbind)return;
        meta.unbind=null;
        meta.post=null;
        unsubscribe();
        win.removeEventListener('unload',unbind);
      }
      meta.unbind=unbind;
      meta.post=post;
      win.addEventListener('unload',unbind);
      Components.utils.exportFunction(raw=>{
        if(!current())return;
        let data;
        try{data=JSON.parse(raw);}catch{return;}
        if(!data||typeof data!=='object')return;
        if(data.channel!==RPC_CHANNEL||data.kind!=='rpc'){
          meta.onCardMessage?.(data);
          return;
        }
        const {id,type,payload}=data;
        const reply={channel:RPC_CHANNEL,kind:'rpc-reply',id};
        Promise.resolve().then(()=>{
          if(!current())return;
          return type==='__CR_DIAGNOSTICS__'?bridge.info():bridge.rpc(type,payload||{});
        }).then(result=>post({...reply,ok:true,data:result}),error=>post({...reply,ok:false,error:errorText(error)}));
      },win,{defineAs:'__crPostToHost'});
      for(const msg of meta.queued)post(msg);
      meta.queued.length=0;
      break;
    }
  }
  const observer={observe};
  Services.obs.addObserver(observer,TOPIC);
  return {
    attachFrame(frame,{onCardMessage=null}={}){
      const meta={onCardMessage,queued:[]};
      frames.set(frame,meta);
      return {
        post(payload){
          if(meta.post)meta.post(payload);
          else if(frames.get(frame)===meta)meta.queued.push(payload);
        },
        detach(){
          frames.delete(frame);
          meta.unbind?.();
          meta.queued.length=0;
        },
      };
    },
    destroy(){
      Services.obs.removeObserver(observer,TOPIC);
      for(const meta of frames.values())meta.unbind?.();
      frames.clear();
    },
  };
}

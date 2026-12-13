import {errorText,validateEndpoint} from '../shared/core.mjs';

const KEY='localSync';
const DEFAULT_ENDPOINT='http://127.0.0.1:23119';

// Exchanges ONLY knowledge CRDT envelopes over 127.0.0.1 loopback with an
// explicit pairing token. Never transfers credentials, settings, or tasks.
export function createLocalSync({
  repository,
  storage,
  fetcher=(...args)=>globalThis.fetch(...args),
  notify=async()=>{},
  setWake=async()=>{},
  retainWorker=()=>()=>{},
  debounceMs=1200,
  AbortSignalCtor=globalThis.AbortSignal,
}={}){
  let running,timer;
  const read=async()=>({enabled:false,endpoint:DEFAULT_ENDPOINT,token:'',status:'disconnected',lastSyncAt:'',error:'',...(await storage.get(KEY))[KEY]});
  const write=async cfg=>{await storage.set({[KEY]:cfg});try{await notify();}catch{}};

  function normalizeEndpoint(raw){
    const clean=validateEndpoint(raw||DEFAULT_ENDPOINT,{bridge:true});
    return clean.replace(/\/context-reader\/sync$/,'');
  }

  async function state(){
    const cfg=await read();
    return {
      enabled:!!cfg.enabled,
      endpoint:cfg.endpoint||DEFAULT_ENDPOINT,
      hasToken:!!cfg.token,
      status:cfg.enabled?cfg.status:'disconnected',
      lastSyncAt:cfg.lastSyncAt||'',
      error:cfg.error||'',
    };
  }

  async function configure({enabled,endpoint,token}={}){
    const current=await read();
    const nextEndpoint=endpoint!==undefined?normalizeEndpoint(endpoint):current.endpoint;
    const nextToken=token!==undefined?String(token||'').trim().slice(0,256):current.token;
    const nextEnabled=enabled!==undefined?!!enabled:current.enabled;
    if(nextEnabled&&!nextToken)throw new Error('请先填入 Zotero 中生成的配对令牌。');
    await write({...current,enabled:nextEnabled,endpoint:nextEndpoint,token:nextToken,status:nextEnabled?'pending':'disconnected',error:''});
    await setWake(nextEnabled);
    if(nextEnabled)return sync({manual:true});
    return state();
  }

  async function sync({manual=false}={}){
    if(running)return running;
    running=(async()=>{
      const cfg=await read();
      if(!cfg.enabled||!cfg.token)return state();
      const release=retainWorker();
      try{
        const url=normalizeEndpoint(cfg.endpoint)+'/context-reader/sync';
        const payload=await repository.cloudPayload();
        const response=await fetcher(url,{
          method:'POST',
          headers:{'Content-Type':'application/json; charset=UTF-8','X-Context-Reader-Token':cfg.token},
          body:JSON.stringify({envelope:payload.envelope}),
          signal:AbortSignalCtor.timeout(15000),
          redirect:'error',
        });
        if(response.status===401||response.status===403)throw new Error('配对令牌无效，请重新从 Zotero 复制配对令牌。');
        if(!response.ok)throw new Error('无法连接本机 Zotero（HTTP '+response.status+'）。请确认 Zotero 正在运行且已安装语境插件。');
        const body=await response.json();
        if(!body?.ok||!body.envelope)throw new Error('本机 Zotero 返回了无效同步响应。');
        if(await repository.mergeCloud([body.envelope]))await notify();
        const latest=await read();
        if(latest.enabled){
          await write({...latest,status:'synced',lastSyncAt:new Date().toISOString(),error:''});
        }
        return state();
      }catch(error){
        const latest=await read();
        if(latest.enabled){
          const msg=error?.name==='TypeError'?'未检测到运行中的 Zotero，稍后自动重试。':errorText(error);
          await write({...latest,status:'error',error:msg});
        }
        if(manual)throw error;
        return state();
      }finally{release();}
    })();
    try{return await running;}finally{running=null;}
  }

  async function initialize(){
    const cfg=await read();
    await setWake(!!cfg.enabled&&!!cfg.token);
    if(cfg.enabled&&cfg.token)void sync().catch(()=>{});
  }

  async function schedule(){
    const cfg=await read();
    if(!cfg.enabled||!cfg.token)return;
    clearTimeout(timer);
    timer=setTimeout(()=>void sync().catch(()=>{}),debounceMs);
  }

  async function disconnect(){
    clearTimeout(timer);
    const cfg=await read();
    await write({...cfg,enabled:false,status:'disconnected',error:''});
    await setWake(false);
    return state();
  }

  return {state,initialize,configure,sync,schedule,disconnect};
}

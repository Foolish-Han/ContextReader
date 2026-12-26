import {validateEndpoint} from '../shared/core.mjs';

const KEY='localSync';
const DEFAULT_ENDPOINT='http://127.0.0.1:23119';
const ROUTE='/context-reader/sync';
const WAKE_INTERVAL=60000; // Existing cr-local-sync alarm also wakes suspended MV3 workers.

function normalizeEndpoint(raw){
  const url=new URL(validateEndpoint(raw||DEFAULT_ENDPOINT,{bridge:true}));
  if(url.pathname!=='/'&&url.pathname!==ROUTE)throw new Error('请使用 Zotero 设置中显示的本机同步地址。');
  return url.origin;
}

// A single exchange per pairing. Serialize configuration writes, never hold the
// configuration queue over network I/O or a repository transaction.
export function createLocalSync({
  repository,
  storage,
  fetcher=(...args)=>globalThis.fetch(...args),
  notify=async()=>{},
  setWake=async()=>{},
  retainWorker=()=>()=>{},
  debounceMs=1200,
  AbortControllerCtor=globalThis.AbortController,
  AbortSignalCtor=globalThis.AbortSignal,
}={}){
  let running=null,controller=null,epoch=0,timer,dirty=false,queue=Promise.resolve();
  const read=async()=>({enabled:false,endpoint:DEFAULT_ENDPOINT,token:'',status:'disconnected',lastSyncAt:'',error:'',...(await storage.get(KEY))[KEY]});
  const serial=fn=>{
    const task=queue.then(fn);
    queue=task.catch(()=>{});
    return task;
  };
  async function write(cfg){
    await storage.set({[KEY]:cfg});
    try{await notify();}catch{}
  }
  async function state(){
    const cfg=await read();
    return {
      enabled:!!cfg.enabled,endpoint:cfg.endpoint||DEFAULT_ENDPOINT,hasToken:!!cfg.token,
      status:cfg.enabled?cfg.status:'disconnected',lastSyncAt:cfg.lastSyncAt||'',error:cfg.error||'',
    };
  }
  function arm(delay){
    clearTimeout(timer);
    timer=setTimeout(()=>void sync().catch(()=>{}),delay);
    timer.unref?.();
  }

  async function configure({enabled,endpoint,token}={}){
    const address=endpoint===undefined?undefined:normalizeEndpoint(endpoint);
    const generation=++epoch;
    controller?.abort();
    controller=running=null;
    clearTimeout(timer);
    dirty=false;
    const connect=await serial(async()=>{
      const current=await read();
      const next={...current,enabled:enabled??current.enabled,endpoint:address??current.endpoint,
        token:token===undefined?current.token:String(token||'').trim(),error:'',retryDelay:0,nextAttemptAt:0,pairingRequired:false};
      if(next.enabled&&!next.token)throw new Error('请先填入 Zotero 中生成的配对令牌。');
      if(next.endpoint!==current.endpoint||next.token!==current.token)next.lastSyncAt='';
      next.status=next.enabled?'pending':'disconnected';
      await write(next);
      await setWake(next.enabled);
      return next.enabled;
    });
    return connect&&generation===epoch?sync({manual:true}):state();
  }

  async function exchange(generation,signal,manual){
    await queue;
    const cfg=await read();
    if(generation!==epoch||!cfg.enabled||!cfg.token)return state();
    if(!manual&&cfg.pairingRequired)return state();
    if(!manual&&cfg.nextAttemptAt>Date.now()){
      arm(cfg.nextAttemptAt-Date.now());
      return state();
    }
    const release=retainWorker();
    let pairingRequired=false,problem='未检测到运行中的 Zotero，稍后自动重试。';
    try{
      const url=normalizeEndpoint(cfg.endpoint)+ROUTE;
      const {envelope}=await repository.cloudPayload();
      if(signal.aborted)return state();
      const response=await fetcher(url,{
        method:'POST',redirect:'error',credentials:'omit',cache:'no-store',
        headers:{'Content-Type':'application/json; charset=UTF-8','X-Context-Reader-Token':cfg.token,'Zotero-Allowed-Request':'true'},
        body:JSON.stringify({envelope}),signal:AbortSignalCtor.any([AbortSignalCtor.timeout(15000),signal]),
      });
      if(signal.aborted)return state();
      if(!response.ok){
        pairingRequired=response.status===401||response.status===403;
        problem=pairingRequired?'配对令牌无效，请重新从 Zotero 复制配对令牌。':`本机 Zotero 同步失败（HTTP ${response.status}），稍后自动重试。`;
        throw new Error(problem);
      }
      problem='本机 Zotero 返回了无效同步响应，未确认同步。';
      const body=await response.json();
      if(signal.aborted)return state();
      if(body?.ok!==true||!body.envelope)throw new Error(problem);
      problem='本机知识库合并失败，稍后自动重试。';
      await repository.mergeCloud([body.envelope]);
      await serial(async()=>{
        if(generation!==epoch)return;
        await write({...cfg,status:dirty?'pending':'synced',lastSyncAt:new Date().toISOString(),error:'',retryDelay:0,nextAttemptAt:0,pairingRequired:false});
      });
    }catch{
      if(signal.aborted)return state();
      // Do not persist or forward raw transport/JSON errors (they can quote responses).
      await serial(async()=>{
        if(generation!==epoch)return;
        const retryDelay=pairingRequired?0:Math.min(WAKE_INTERVAL,cfg.retryDelay*2||debounceMs);
        await write({...cfg,status:'error',error:problem,pairingRequired,retryDelay,nextAttemptAt:Date.now()+retryDelay});
        if(!pairingRequired&&generation===epoch)arm(retryDelay);
      });
      if(manual&&!signal.aborted)throw new Error(problem);
    }finally{release();}
    return state();
  }

  async function sync({manual=false}={}){
    if(running)return running;
    clearTimeout(timer);
    controller=new AbortControllerCtor();
    const task=running=exchange(epoch,controller.signal,manual);
    try{return await task;}finally{
      if(running===task){
        running=controller=null;
        if(dirty){dirty=false;await schedule();}
      }
    }
  }

  async function initialize(){
    await serial(async()=>{
      const cfg=await read();
      await setWake(!!cfg.enabled&&!!cfg.token);
    });
    return sync();
  }

  async function schedule(){
    if(running){dirty=true;return;}
    const generation=epoch,cfg=await read();
    if(generation!==epoch||!cfg.enabled||!cfg.token||cfg.pairingRequired)return;
    if(running){dirty=true;return;}
    arm(Math.max(debounceMs,(cfg.nextAttemptAt||0)-Date.now()));
  }

  return {state,initialize,configure,sync,schedule,disconnect:()=>configure({enabled:false})};
}

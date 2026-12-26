// Thin UI runtime bridge shared identically between Chrome extension pages and
// Zotero resource://context-reader/ HTML pages (card, library, options).

const RPC_CHANNEL='cr-zotero-rpc';
const IS_ZOTERO=typeof location==='object'&&location.protocol==='resource:'&&location.host==='context-reader';
if(IS_ZOTERO&&typeof document==='object')document.documentElement?.classList?.add('zotero-ui');

let zoteroPending,zoteroSubscribers,zoteroCardHandlers,zoteroInfo={platform:'zotero',version:'',id:'context-reader@foolish-han.cn'};

function sendZoteroHost(payload){
  if(typeof window.__crPostToHost==='function'){
    window.__crPostToHost(JSON.stringify(payload));
  }
}

function ensureZoteroTransport(){
  if(zoteroPending)return;
  zoteroPending=new Map();
  zoteroSubscribers=new Set();
  zoteroCardHandlers=new Set();
  window.addEventListener('cr-from-host',event=>{
    let data;
    try{data=JSON.parse(String(event.detail||''));}catch{return;}
    if(!data||typeof data!=='object')return;
    if(data.channel===RPC_CHANNEL){
      if(data.kind==='rpc-reply'){
        const job=zoteroPending.get(data.id);
        if(!job)return;
        zoteroPending.delete(data.id);
        data.ok?job.resolve(data.data):job.reject(new Error(data.error||'操作未完成。'));
      }else if(data.kind==='event'&&data.event){
        for(const fn of [...zoteroSubscribers]){
          try{fn(data.event);}catch(err){console.error('[ContextReader]',err);}
        }
      }
      return;
    }
    for(const fn of [...zoteroCardHandlers]){
      try{fn(data);}catch(err){console.error('[ContextReader]',err);}
    }
  });
  void zoteroRequest('__CR_DIAGNOSTICS__',{}).then(info=>{if(info)zoteroInfo=info;}).catch(()=>{});
}

function zoteroRequest(type,payload={}){
  ensureZoteroTransport();
  return new Promise((resolve,reject)=>{
    const id=crypto.randomUUID();
    zoteroPending.set(id,{resolve,reject});
    sendZoteroHost({channel:RPC_CHANNEL,kind:'rpc',id,type,payload});
  });
}

let chromePort,chromeRuntime;
const chromePending=new Map();
const chromeDisconnected=()=>Object.assign(new Error('扩展连接已中断，请重试。'),{code:'disconnected'});
function chromeConnect(){
  if(chromePort&&chromeRuntime===chrome.runtime)return chromePort;
  chromeRuntime=chrome.runtime;
  chromePort=chrome.runtime.connect({name:'cr-rpc'});
  chromePort.onMessage.addListener(message=>{
    const job=chromePending.get(message.id);
    if(!job)return;
    if(message.progress){job.progress?.(message.progress);return;}
    chromePending.delete(message.id);
    clearInterval(job.keepalive);
    message.ok?job.resolve(message.data):job.reject(new Error(message.error||'操作未完成。'));
  });
  chromePort.onDisconnect.addListener(()=>{
    chromePort=null;
    for(const job of chromePending.values()){clearInterval(job.keepalive);job.reject(chromeDisconnected());}
    chromePending.clear();
  });
  return chromePort;
}
function chromeRequest(type,payload,progress){
  return new Promise((resolve,reject)=>{
    const id=crypto.randomUUID(),current=chromeConnect();
    const keepalive=setInterval(()=>{try{current.postMessage({type:'ping'});}catch{}},10000);
    chromePending.set(id,{resolve,reject,progress,keepalive});
    try{current.postMessage({id,type,payload});}
    catch{chromePending.delete(id);clearInterval(keepalive);chromePort=null;reject(chromeDisconnected());}
  });
}

const reconnectReads=new Set(['CR_CARD_LOAD','CR_READING_LOCALE','CR_READING_ECHO','CR_GET_PASSAGE','CR_GET_ENTRY','CR_GET_SETTINGS','CR_SNAPSHOT','CR_TASK_GET','CR_TASK_LOOKUP','CR_TASK_LIST','CR_SITE_STATE','CR_OAUTH_STATE','CR_CLOUD_STATE','CR_LOCAL_SYNC_STATE','CR_ZOTERO_STATE']);

export const isZoteroUi=()=>IS_ZOTERO;

export async function platformRpc(type,payload={},progress){
  if(IS_ZOTERO)return zoteroRequest(type,payload);
  try{return await chromeRequest(type,payload,progress);}
  catch(error){
    if(error.code!=='disconnected'||!reconnectReads.has(type))throw error;
    await new Promise(r=>setTimeout(r,50));
    return chromeRequest(type,payload,progress);
  }
}

export function onPlatformMessage(listener){
  if(IS_ZOTERO){
    ensureZoteroTransport();
    zoteroSubscribers.add(listener);
    return ()=>zoteroSubscribers.delete(listener);
  }
  if(globalThis.chrome?.runtime?.onMessage){
    chrome.runtime.onMessage.addListener(listener);
    return ()=>chrome.runtime.onMessage.removeListener(listener);
  }
  return ()=>{};
}

export async function getStoredAppearance(){
  if(IS_ZOTERO)return zoteroRequest('CR_APPEARANCE');
  const {appearance}=await chrome.storage.local.get('appearance');
  return appearance;
}

export async function setStoredAppearance(value){
  if(IS_ZOTERO)return zoteroRequest('CR_SET_APPEARANCE',{appearance:value});
  await chrome.storage.local.set({appearance:value});
}

export function onAppearanceStorageChange(listener){
  if(IS_ZOTERO){
    return onPlatformMessage(message=>{
      if(message?.type==='CR_APPEARANCE_CHANGED')listener(message.appearance);
    });
  }
  if(globalThis.chrome?.storage?.onChanged){
    const handler=(changes,area)=>{if(area==='local'&&changes.appearance)listener(changes.appearance.newValue);};
    chrome.storage.onChanged.addListener(handler);
    return ()=>chrome.storage.onChanged.removeListener(handler);
  }
  return ()=>{};
}

export async function requestOriginPermission(origin){
  if(IS_ZOTERO)return true;
  return chrome.permissions.request({origins:[origin]});
}

export function runtimeDiagnostics(){
  if(IS_ZOTERO){
    ensureZoteroTransport();
    return zoteroInfo;
  }
  return {
    platform:'chrome',
    version:chrome.runtime.getManifest().version,
    id:chrome.runtime.id,
  };
}

export function postToCardHost(message){
  if(IS_ZOTERO){sendZoteroHost(message);return;}
  parent.postMessage(message,'*');
}

export function onCardHostMessage(nonce,handler){
  if(IS_ZOTERO){
    ensureZoteroTransport();
    const wrapped=msg=>{if(msg?.nonce===nonce)handler(msg);};
    zoteroCardHandlers.add(wrapped);
    return ()=>zoteroCardHandlers.delete(wrapped);
  }
  const onMsg=event=>{
    if(event.source!==parent||!event.isTrusted||event.data?.nonce!==nonce)return;
    handler(event.data);
  };
  window.addEventListener('message',onMsg);
  return ()=>window.removeEventListener('message',onMsg);
}

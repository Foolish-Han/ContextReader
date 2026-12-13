// Single-realm Gecko Web API resolution and atomic file-backed storage adapters
// for Zotero 8–10 (Firefox 140 ESR). Never touches zotero.sqlite.

export function resolveRuntimeApis(){
  let win=null;
  try{win=Zotero.getMainWindow?.()||null;}catch{}
  if(!win){
    try{win=Services.wm.getMostRecentWindow('navigator:browser');}catch{}
  }
  // Prefer the ESM module's own globalThis so fetch, AbortController, and
  // AbortSignal belong to the exact same realm as bundled libraries (openai, jose).
  const host=typeof globalThis.fetch==='function'&&typeof globalThis.AbortController==='function'?globalThis:(win||globalThis);
  const timerHost=typeof globalThis.setTimeout==='function'?globalThis:(win||globalThis);
  const fetchFn=(...args)=>host.fetch.apply(host,args);
  const ControllerCtor=host.AbortController;
  const NativeSignal=host.AbortSignal;
  // Gecko system ESM has no DOM window, so NativeSignal.timeout() throws
  // "AbortSignal.timeout: Could not find window.". Provide a same-realm safe wrapper.
  const SafeAbortSignal={
    timeout(ms){
      const ac=new ControllerCtor();
      const id=timerHost.setTimeout(()=>{
        const err=new Error('The operation timed out.');
        err.name='TimeoutError';
        ac.abort(err);
      },ms);
      ac.signal.addEventListener?.('abort',()=>timerHost.clearTimeout(id),{once:true});
      return ac.signal;
    },
    any(signals){
      if(typeof NativeSignal?.any==='function'){
        try{return NativeSignal.any(signals);}catch{}
      }
      const ac=new ControllerCtor();
      for(const s of signals||[]){
        if(!s)continue;
        if(s.aborted){ac.abort(s.reason);return ac.signal;}
        s.addEventListener?.('abort',()=>ac.abort(s.reason),{once:true});
      }
      return ac.signal;
    },
  };
  return {
    window:win,
    fetch:fetchFn,
    AbortController:ControllerCtor,
    AbortSignal:SafeAbortSignal,
    Response:host.Response,
    Headers:host.Headers,
    TextEncoder:host.TextEncoder||globalThis.TextEncoder,
    TextDecoder:host.TextDecoder||globalThis.TextDecoder,
    crypto:host.crypto||win?.crypto||globalThis.crypto,
    setTimeout:(fn,ms)=>timerHost.setTimeout(fn,ms),
    clearTimeout:id=>timerHost.clearTimeout(id),
    setInterval:(fn,ms)=>timerHost.setInterval(fn,ms),
    clearInterval:id=>timerHost.clearInterval(id),
  };
}

export function createAtomicJsonFile(filePath){
  let queue=Promise.resolve();
  const dir=PathUtils.parent(filePath);
  const ensureDir=()=>IOUtils.makeDirectory(dir,{createAncestors:true,ignoreExisting:true});

  const enqueue=fn=>{
    const next=queue.then(fn);
    queue=next.catch(()=>{});
    return next;
  };

  return {
    path:filePath,
    read:()=>enqueue(async()=>{
      try{
        if(!await IOUtils.exists(filePath))return null;
        const raw=await IOUtils.readUTF8(filePath);
        return raw?JSON.parse(raw):null;
      }catch(error){
        Zotero.logError?.(error);
        return null;
      }
    }),
    write:value=>enqueue(async()=>{
      await ensureDir();
      const json=JSON.stringify(value);
      await IOUtils.writeUTF8(filePath,json,{tmpPath:filePath+'.tmp'});
    }),
  };
}

export function createZoteroLibraryAdapter(dataDir=Zotero.DataDirectory.dir){
  const filePath=PathUtils.join(dataDir,'context-reader','library.json');
  const file=createAtomicJsonFile(filePath);
  return {
    path:filePath,
    read:async()=>file.read(),
    write:async value=>{
      try{await file.write(value);}
      catch{throw new Error('本地保存失败，请检查 Zotero 数据目录权限与磁盘空间。');}
    },
  };
}

export function createZoteroStateStore(dataDir=Zotero.DataDirectory.dir){
  const filePath=PathUtils.join(dataDir,'context-reader','state.json');
  const file=createAtomicJsonFile(filePath);
  let cache=null,loading=null,queue=Promise.resolve();

  async function load(){
    if(cache)return cache;
    loading??=file.read().then(data=>{cache=data&&typeof data==='object'?data:{};}).finally(()=>{loading=null;});
    await loading;
    return cache;
  }

  const mutate=fn=>{
    const task=queue.then(async()=>{
      const current=structuredClone(await load());
      const result=await fn(current);
      await file.write(current);
      cache=current;
      return result;
    });
    queue=task.catch(()=>{});
    return task;
  };

  return {
    path:filePath,
    async get(keys){
      const data=await load();
      if(keys===undefined)return structuredClone(data);
      if(typeof keys==='string')return {[keys]:structuredClone(data[keys])};
      if(Array.isArray(keys))return Object.fromEntries(keys.map(k=>[k,structuredClone(data[k])]));
      return structuredClone(data);
    },
    async set(patch){
      await mutate(data=>{Object.assign(data,structuredClone(patch));});
    },
    async remove(keys){
      const list=Array.isArray(keys)?keys:[keys];
      await mutate(data=>{for(const key of list)delete data[key];});
    },
  };
}

export function createMemorySessionStore(){
  const map=new Map();
  return {
    async get(keys){
      if(typeof keys==='string')return {[keys]:structuredClone(map.get(keys))};
      if(Array.isArray(keys))return Object.fromEntries(keys.map(k=>[k,structuredClone(map.get(k))]));
      return Object.fromEntries([...map.entries()].map(([k,v])=>[k,structuredClone(v)]));
    },
    async set(patch){
      for(const [k,v] of Object.entries(patch))map.set(k,structuredClone(v));
    },
    async remove(keys){
      for(const k of (Array.isArray(keys)?keys:[keys]))map.delete(k);
    },
  };
}

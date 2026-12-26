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
  const deadlines=new Set();
  let disposed=false;
  const SafeAbortSignal={
    timeout(ms){
      const ac=new ControllerCtor();
      if(disposed){ac.abort();return ac.signal;}
      deadlines.add(ac);
      const id=timerHost.setTimeout(()=>{
        const err=new Error('The operation timed out.');
        err.name='TimeoutError';
        ac.abort(err);
      },ms);
      ac.signal.addEventListener('abort',()=>{
        deadlines.delete(ac);
        timerHost.clearTimeout(id);
      },{once:true});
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
    dispose(){
      disposed=true;
      for(const ac of deadlines)ac.abort();
    },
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

export function createAtomicJsonFile(filePath,{io=globalThis.IOUtils,pathUtils=globalThis.PathUtils}={}){
  let queue=Promise.resolve();
  const dir=pathUtils.parent(filePath);
  const ensureDir=()=>io.makeDirectory(dir,{createAncestors:true,ignoreExisting:true});

  const enqueue=fn=>{
    const next=queue.then(fn);
    queue=next.catch(()=>{});
    return next;
  };

  return {
    path:filePath,
    read:()=>enqueue(async()=>{
      if(!await io.exists(filePath))return null;
      try{
        const data=JSON.parse(await io.readUTF8(filePath));
        // null is reserved for a missing file. Never overwrite an existing
        // invalid state, library or vault as though this were a fresh profile.
        if(!data||typeof data!=='object'||Array.isArray(data))throw new Error('Invalid document');
        return data;
      }catch{
        // JSON.parse errors may contain fragments of the document.
        throw Object.assign(
          new Error('无法读取已有本地数据文件，已中止覆盖以保护原数据。'),
          {code:'storage_read_failed'}
        );
      }
    }),
    write:value=>enqueue(async()=>{
      await ensureDir();
      const json=JSON.stringify(value);
      await io.writeUTF8(filePath,json,{tmpPath:filePath+'.tmp'});
    }),
  };
}

export function createZoteroLibraryAdapter(dataDir=Zotero.DataDirectory.dir,opts={}){
  const pathUtils=opts.pathUtils||globalThis.PathUtils;
  const filePath=pathUtils.join(dataDir,'context-reader','library.json');
  const file=createAtomicJsonFile(filePath,opts);
  return {
    path:filePath,
    read:async()=>file.read(),
    write:async value=>{
      try{await file.write(value);}
      catch{throw new Error('本地保存失败，请检查 Zotero 数据目录权限与磁盘空间。');}
    },
  };
}

export function createZoteroStateStore(dataDir=Zotero.DataDirectory.dir,opts={}){
  const pathUtils=opts.pathUtils||globalThis.PathUtils;
  const filePath=pathUtils.join(dataDir,'context-reader','state.json');
  const file=createAtomicJsonFile(filePath,opts);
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

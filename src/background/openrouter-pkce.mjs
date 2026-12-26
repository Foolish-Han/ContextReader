import {OPENROUTER} from '../shared/providers.mjs';

const ATTEMPT='openrouterAttempt',TTL=600_000;
const fail=code=>Object.assign(new Error('OpenRouter 登录未完成。'),{code});
const base64url=bytes=>btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');

// The only callback sources are the initiating identity promise and a fresh
// loopback listener. There is deliberately no callback RPC or tab observer.
export function createOpenRouterAuth({sessionStorage,identity,startLoopbackListener,launchURL,
  fetcher=(...args)=>globalThis.fetch(...args),cryptoObj=globalThis.crypto,now=Date.now,
  AbortControllerCtor=globalThis.AbortController,AbortSignalCtor=globalThis.AbortSignal,
  showResult=async()=>{},
}){
  const random=()=>base64url(cryptoObj.getRandomValues(new Uint8Array(32)));
  let active;
  async function prepare(callbackUrl){
    const verifier=random();
    const challenge=base64url(new Uint8Array(await cryptoObj.subtle.digest('SHA-256',new TextEncoder().encode(verifier))));
    await sessionStorage.set({[ATTEMPT]:{verifier,challenge,created:now()}});
    const url=new URL('https://openrouter.ai/auth');
    url.search=new URLSearchParams({callback_url:callbackUrl,code_challenge:challenge,code_challenge_method:'S256'});
    return url.href;
  }
  async function exchange(redirect,callbackUrl,signal){
    const attempt=(await sessionStorage.get(ATTEMPT))[ATTEMPT];
    await sessionStorage.remove(ATTEMPT);
    if(!attempt||now()>=attempt.created+TTL)throw fail('expired');
    const url=new URL(redirect);
    if(url.origin+url.pathname!==callbackUrl||url.username||url.password||url.hash)throw fail('invalid_response');
    if(url.searchParams.has('error'))throw fail('access_denied');
    const codes=url.searchParams.getAll('code');
    if(codes.length!==1||!codes[0])throw fail('invalid_response');
    signal.throwIfAborted();
    const response=await fetcher(OPENROUTER.baseUrl+'/auth/keys',{
      method:'POST',redirect:'error',headers:{'Content-Type':'application/json'},
      body:JSON.stringify({code:codes[0],code_verifier:attempt.verifier,code_challenge_method:'S256'}),
      signal:AbortSignalCtor.any([signal,AbortSignalCtor.timeout(30000)]),
    });
    if(!response.ok)throw fail(response.status===400?'invalid_grant':'service_error');
    const data=await response.json();
    if(typeof data?.key!=='string'||!/^sk-or-[\w-]+$/.test(data.key)||data.key.length>512)throw fail('invalid_response');
    return data.key;
  }
  async function signIn({results,save}){
    if(active)throw fail('connection_busy');
    const controller=new AbortControllerCtor();active=controller;
    const timeout=AbortSignalCtor.timeout(TTL),signal=AbortSignalCtor.any([controller.signal,timeout]);
    let listener,started=false;
    try{
      await results.begin('openrouter');started=true;
      if(!identity)listener=startLoopbackListener({port:0,expectedPath:'/auth/openrouter/'+random(),timeoutMs:TTL,
        title:'语境 OpenRouter 登录',successMessage:'已收到授权回调，请关闭此页面并返回 Zotero。'});
      const callbackUrl=listener?listener.callbackUrl:identity.getRedirectURL('openrouter');
      const url=await prepare(callbackUrl);
      signal.throwIfAborted();
      const waiting=listener?listener.promise.then(result=>result.url):identity.launchWebAuthFlow({url,interactive:true});
      // launchURL can throw before the race observes the loopback promise.
      waiting.catch(()=>{});
      if(listener)launchURL(url);
      const redirect=await Promise.race([waiting,new Promise((_,reject)=>signal.addEventListener('abort',()=>reject(signal.reason),{once:true}))]);
      if(!redirect)throw fail('cancelled');
      const key=await exchange(redirect,callbackUrl,signal);
      signal.throwIfAborted();
      await save(key);
      await results.set('openrouter','complete',{sharing:true});
    }catch(error){
      if(!started)throw error;
      const cancelled=controller.signal.aborted||error.code==='cancelled'||/user (?:did not approve|cancelled|canceled|closed)/i.test(error.message);
      const code=cancelled?'cancelled':timeout.aborted?'expired':error.code||'network_error';
      await results.set('openrouter',cancelled?'cancelled':'error',{errorCode:code});
    }finally{
      if(listener&&!listener.settled){listener.promise.catch(()=>{});listener.close();}
      try{if(started)await sessionStorage.remove(ATTEMPT);}finally{active=null;}
    }
    const result=await results.read();
    if(result.status!=='cancelled')await showResult().catch(()=>{});
    return result;
  }
  return {signIn,cancel:()=>active?.abort(),get pending(){return !!active;}};
}

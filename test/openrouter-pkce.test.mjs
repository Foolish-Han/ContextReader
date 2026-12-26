import test from 'node:test';
import assert from 'node:assert/strict';
import {createMemorySessionStore} from '../src/zotero/runtime.mjs';
import {createOpenRouterAuth} from '../src/background/openrouter-pkce.mjs';
import {createOAuth} from '../src/background/oauth.mjs';
import {createEngine} from '../src/background/engine.mjs';
import {createRepository} from '../src/shared/store.mjs';

const redirect='https://extension.chromiumapp.org/openrouter';
const fakeKey='sk-or-'+'synthetic';
function fixture(overrides={}){
  const sessionStorage=createMemorySessionStore();
  let clock=1,launch,exchange,saved,settings={},disk,preferences;
  const now=()=>clock;
  const oauth=createOAuth({sessionStorage,now});
  const identity={getRedirectURL:path=>'https://extension.chromiumapp.org/'+path,launchWebAuthFlow:async options=>{
    launch={...options,attempt:(await sessionStorage.get('openrouterAttempt')).openrouterAttempt};
    return redirect+'?code=synthetic';
  }};
  const openRouterAuth=createOpenRouterAuth({sessionStorage,identity,now,fetcher:async(url,init)=>{
    exchange={url,init,attempt:(await sessionStorage.get('openrouterAttempt')).openrouterAttempt};
    return Response.json({key:fakeKey});
  },...overrides});
  const repository=createRepository({read:async()=>disk,write:async value=>{disk=structuredClone(value);}});
  const engine=createEngine({repository,openRouterAuth,oauth,isPrivateSender:s=>s.private,
    readingStore:{get:async()=>preferences,set:async value=>{preferences=value;}},
    settingsStore:{get:async()=>settings,set:async cfg=>{settings=cfg;}},
    apiKeyStore:{ensureReference:async()=> 'ref',get:async()=>saved?.key,set:async(key,{remember})=>{saved={key,remember};},clear:async()=>{saved=null;}},
  });
  const rpc=(type,payload)=>engine.dispatch(type,payload,{private:true});
  return {rpc,engine,oauth,sessionStorage,advance:ms=>clock+=ms,get launch(){return launch;},get exchange(){return exchange;},get saved(){return saved;}};
}
for(const rememberKey of [true,false])test(`identity promise burns S256 verifier before exchange and stores only the bound API key (remember ${rememberKey})`,async()=>{
  const f=fixture();
  const result=await f.rpc('CR_OPENROUTER_START',{rememberKey});
  assert.equal(result.status,'complete');assert.equal(result.sharing,true);assert.equal(result.email,'');
  assert.equal(f.launch.interactive,true);
  const auth=new URL(f.launch.url),body=JSON.parse(f.exchange.init.body);
  assert.equal(auth.origin+auth.pathname,'https://openrouter.ai/auth');
  assert.equal(auth.searchParams.get('callback_url'),redirect);
  assert.equal(auth.searchParams.get('code_challenge_method'),'S256');
  assert.equal(Buffer.from(f.launch.attempt.verifier,'base64url').length,32);
  const challenge=Buffer.from(await crypto.subtle.digest('SHA-256',new TextEncoder().encode(f.launch.attempt.verifier))).toString('base64url');
  assert.equal(auth.searchParams.get('code_challenge'),challenge);
  assert.equal(auth.searchParams.has('code_verifier'),false);
  assert.equal(f.exchange.url,'https://openrouter.ai/api/v1/auth/keys');
  assert.equal(f.exchange.init.method,'POST');assert.equal(f.exchange.init.redirect,'error');
  assert.equal(f.exchange.attempt,undefined);
  assert.deepEqual(body,{code:'synthetic',code_verifier:f.launch.attempt.verifier,code_challenge_method:'S256'});
  assert.equal(f.saved.key===fakeKey,true);assert.equal(f.saved.remember,rememberKey);
  const config=await f.rpc('CR_GET_SETTINGS');
  assert.deepEqual([config.mode,config.preset,config.baseUrl,config.apiKeyOrigin,config.protocol],['api','openrouter','https://openrouter.ai/api/v1','https://openrouter.ai','chat']);
  const publicData=JSON.stringify([result,config,await f.rpc('CR_EXPORT'),await f.sessionStorage.get(null)]);
  assert.ok(!publicData.includes(fakeKey)&&!publicData.includes(body.code_verifier));
  for(const type of ['CR_OAUTH_LAST_RESULT','CR_OPENROUTER_START','CR_OPENROUTER_CANCEL','CR_CHECK_CONNECTION','CR_GET_SETTINGS',
    'CR_SET_READING_PREFERENCES','CR_RECORD_REVISIT','CR_SET_STAGE'])await assert.rejects(f.engine.dispatch(type,{},{}),/扩展界面/);
  await f.rpc('CR_SET_READING_PREFERENCES',{readingIntensity:'distinct',readingScaffold:'l2-first',dimRepeats:false,...config});
  assert.deepEqual(await f.engine.dispatch('CR_READING_LOCALE',{},{}),{
    targetLanguage:'en',uiLocale:'auto',readingIntensity:'distinct',readingScaffold:'l2-first',
  });
  assert.equal((await f.rpc('CR_READING_LOCALE')).dimRepeats,false);
  await f.rpc('CR_FORGET_KEY');assert.equal((await f.rpc('CR_OAUTH_LAST_RESULT')).status,'idle');
});

test('Zotero uses a new unpredictable path on an ephemeral listener, independent of query state',async()=>{
  const paths=[];let callback,resolve;
  const f=fixture({identity:null,startLoopbackListener:({port,expectedPath})=>{
    assert.equal(port,0);assert.match(expectedPath,/^\/auth\/openrouter\/[\w-]{43}$/);paths.push(expectedPath);
    callback='http://127.0.0.1:54321'+expectedPath;
    return {callbackUrl:callback,promise:new Promise(done=>resolve=done),settled:true};
  },launchURL:url=>{
    assert.equal(new URL(url).searchParams.get('callback_url'),callback);
    resolve({url:callback+'?code=synthetic'});
  }});
  for(let i=0;i<2;i++)assert.equal((await f.rpc('CR_OPENROUTER_START')).status,'complete');
  assert.notEqual(paths[0],paths[1]);
});

test('stale, duplicated, denied and wrong callback redirects never reach exchange',async()=>{
  for(const url of [redirect+'?code=a&code=b',redirect+'?error=access_denied&code=a',redirect+'?code=a#b',redirect+'/other?code=a','https://example.com/openrouter?code=a',redirect+'?code=expired']){
    const f=fixture({identity:{getRedirectURL:()=>redirect,launchWebAuthFlow:async()=>{if(url.endsWith('expired'))f.advance(600000);return url;}}});
    assert.equal((await f.rpc('CR_OPENROUTER_START')).status,'error');
    assert.equal(f.exchange,undefined);assert.equal(f.saved,undefined);
    assert.equal((await f.sessionStorage.get('openrouterAttempt')).openrouterAttempt,undefined);
  }
});
test('exclusive attempt, cancellation and late completion cannot save a credential',async()=>{
  let started,finish;
  const launched=new Promise(resolve=>started=resolve);
  const f=fixture({identity:{getRedirectURL:()=>redirect,launchWebAuthFlow:()=>new Promise(resolve=>{finish=resolve;started();})}});
  const first=f.rpc('CR_OPENROUTER_START');await launched;
  await assert.rejects(f.rpc('CR_OPENROUTER_START'),{code:'connection_busy'});
  assert.equal((await f.rpc('CR_OAUTH_LAST_RESULT')).status,'pending');
  await f.rpc('CR_OPENROUTER_CANCEL');assert.equal((await first).status,'cancelled');
  finish(redirect+'?code=late');await Promise.resolve();
  assert.equal(f.saved,undefined);assert.equal(f.exchange,undefined);
  assert.equal((await f.sessionStorage.get('openrouterAttempt')).openrouterAttempt,undefined);
});
for(const outcome of ['cancelled','expired'])test(`late identity rejection cannot replace a ${outcome} receipt`,async()=>{
  const deadline=new AbortController(),launched=Promise.withResolvers(),auth=Promise.withResolvers();
  const f=fixture({
    identity:{getRedirectURL:()=>redirect,launchWebAuthFlow:()=>{launched.resolve();return auth.promise;}},
    AbortSignalCtor:{any:signals=>AbortSignal.any(signals),timeout:()=>deadline.signal},
  });
  const login=f.rpc('CR_OPENROUTER_START');await launched.promise;
  if(outcome==='expired')deadline.abort();else await f.rpc('CR_OPENROUTER_CANCEL');
  const result=await login;
  assert.equal(result.status,outcome==='expired'?'error':'cancelled');assert.equal(result.errorCode,outcome);
  auth.reject(new Error('window closed late'));await new Promise(resolve=>setImmediate(resolve));
  assert.deepEqual(await f.rpc('CR_OAUTH_LAST_RESULT'),result);
  assert.equal(f.exchange,undefined);assert.equal(f.saved,undefined);
  assert.equal((await f.sessionStorage.get('openrouterAttempt')).openrouterAttempt,undefined);
});
test('Zotero launch failure closes the outstanding callback without overwriting the original error',async()=>{
  const callback=Promise.withResolvers();
  const f=fixture({identity:null,startLoopbackListener:({expectedPath})=>({
    callbackUrl:'http://127.0.0.1:54321'+expectedPath,promise:callback.promise,
    close:()=>callback.reject(new Error('listener closed')),
  }),launchURL:()=>{throw Object.assign(new Error('failed to launch'),{code:'loopback_unavailable'});}});
  const result=await f.rpc('CR_OPENROUTER_START');await new Promise(resolve=>setImmediate(resolve));
  assert.equal(result.errorCode,'loopback_unavailable');assert.equal(f.exchange,undefined);
  assert.equal((await f.sessionStorage.get('openrouterAttempt')).openrouterAttempt,undefined);
});
test('invalid key lengths, wrong prefixes and exchange errors are never echoed or stored',async()=>{
  for(const value of [null,123,'wrong','sk-or-'+'x'.repeat(507),'sk-or-foo\nbar']){
    const f=fixture({fetcher:async()=>Response.json({key:value,error:'untrusted error'})});
    const result=await f.rpc('CR_OPENROUTER_START');
    assert.equal(result.status,'error');assert.equal(result.errorCode,'invalid_response');
    assert.doesNotMatch(JSON.stringify(result),/untrusted|sk-or-|wrong/);assert.equal(f.saved,undefined);
  }
});

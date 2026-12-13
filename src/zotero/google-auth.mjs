import {DRIVE_SCOPE} from '../background/google-drive.mjs';
import {startLoopbackListener} from './loopback.mjs';

const AUTH_ENDPOINT='https://accounts.google.com/o/oauth2/v2/auth';
const TOKEN_ENDPOINT='https://oauth2.googleapis.com/token';

function base64Url(bytes){
  return btoa(String.fromCharCode(...bytes)).replaceAll('+','-').replaceAll('/','_').replaceAll('=','');
}

// Desktop OAuth 2.0 (Loopback + PKCE S256) identity adapter implementing the
// exact contract expected by createGoogleDrive(). Shares the same GCP project's
// appDataFolder with the Chrome extension when configured with a Desktop client
// under the same Google Cloud project.
export function createZoteroGoogleIdentity({
  vault,
  getConfig,
  fetcher=(...args)=>globalThis.fetch(...args),
  launchUrl=url=>Zotero.launchURL(url),
  cryptoObj=globalThis.crypto,
  AbortSignalCtor=globalThis.AbortSignal,
  startLoopback=startLoopbackListener,
  now=Date.now,
}={}){
  let activeLoopback=null;
  let memoryToken=null;

  async function randomBase64Url(len=32){
    const bytes=new Uint8Array(len);
    cryptoObj.getRandomValues(bytes);
    return base64Url(bytes);
  }

  async function challengeFor(verifier){
    const hash=await cryptoObj.subtle.digest('SHA-256',new TextEncoder().encode(verifier));
    return base64Url(new Uint8Array(hash));
  }

  async function tokenRequest(params){
    const response=await fetcher(TOKEN_ENDPOINT,{
      method:'POST',
      headers:{'Content-Type':'application/x-www-form-urlencoded',Accept:'application/json'},
      body:new URLSearchParams(params),
      signal:AbortSignalCtor.timeout(30000),
      redirect:'error',
    });
    const data=await response.json().catch(()=>({}));
    if(!response.ok){
      const detail=data.error_description||data.error||`HTTP ${response.status}`;
      throw Object.assign(new Error(detail),{code:data.error==='invalid_grant'?'auth':'token_error'});
    }
    return data;
  }

  async function loadStored(){
    if(memoryToken)return memoryToken;
    const saved=await vault.getGoogleTokens().catch(()=>null);
    if(saved&&typeof saved==='object')memoryToken=saved;
    return memoryToken;
  }

  async function saveStored(record){
    memoryToken=record;
    await vault.setGoogleTokens(record);
  }

  async function getAuthToken({interactive=false,scopes=[DRIVE_SCOPE]}={}){
    const {clientId,clientSecret}=await getConfig();
    if(!/^\d+-[\w-]+\.apps\.googleusercontent\.com$/.test(clientId||'')){
      throw new Error('缺少 Google Desktop OAuth Client ID。');
    }
    let stored=await loadStored();
    if(stored&&stored.clientId!==clientId){
      stored=null;
      memoryToken=null;
      await vault.clearGoogleTokens().catch(()=>{});
    }
    if(stored?.accessToken&&stored.expiresAt>now()+30000){
      return {token:stored.accessToken,grantedScopes:stored.scopes||scopes};
    }
    if(stored?.refreshToken){
      try{
        const body={
          grant_type:'refresh_token',
          client_id:clientId,
          refresh_token:stored.refreshToken,
          ...(clientSecret?{client_secret:clientSecret}:{}),
        };
        const data=await tokenRequest(body);
        if(!data.access_token)throw new Error('Google 未返回访问令牌。');
        const next={
          clientId,
          accessToken:data.access_token,
          refreshToken:data.refresh_token||stored.refreshToken,
          expiresAt:now()+Math.max(60,Number(data.expires_in)||3600)*1000,
          scopes:typeof data.scope==='string'?data.scope.split(/\s+/).filter(Boolean):(stored.scopes||scopes),
        };
        await saveStored(next);
        return {token:next.accessToken,grantedScopes:next.scopes};
      }catch(error){
        if(error.code==='auth'){
          memoryToken=null;
          await vault.clearGoogleTokens().catch(()=>{});
        }
        if(!interactive)throw error;
      }
    }

    if(!interactive)throw new Error('需要重新授权 Google Drive。');

    if(activeLoopback){activeLoopback.close();activeLoopback=null;}
    const state=await randomBase64Url(24);
    const verifier=await randomBase64Url(32);
    const challenge=await challengeFor(verifier);
    const loopback=startLoopback({
      port:0,
      expectedPath:'/oauth/google',
      expectedState:state,
      timeoutMs:300000,
      title:'语境 Google Drive 同步',
      successMessage:'Google Drive 授权已完成，请关闭此标签页并返回 Zotero。',
    });
    activeLoopback=loopback;
    try{
      const authUrl=new URL(AUTH_ENDPOINT);
      authUrl.search=new URLSearchParams({
        client_id:clientId,
        redirect_uri:loopback.callbackUrl,
        response_type:'code',
        scope:scopes.join(' '),
        access_type:'offline',
        prompt:'consent',
        state,
        code_challenge:challenge,
        code_challenge_method:'S256',
      });
      launchUrl(authUrl.href);
      const callback=await loopback.promise;
      if(callback.searchParams.get('state')!==state)throw new Error('Google 授权状态校验失败，请重试。');
      if(callback.searchParams.has('error'))throw new Error(callback.searchParams.get('error_description')||callback.searchParams.get('error'));
      const code=callback.searchParams.get('code');
      if(!code)throw new Error('Google 未返回授权码。');
      const data=await tokenRequest({
        grant_type:'authorization_code',
        client_id:clientId,
        ...(clientSecret?{client_secret:clientSecret}:{}),
        code,
        code_verifier:verifier,
        redirect_uri:loopback.callbackUrl,
      });
      if(!data.access_token)throw new Error('Google 未返回访问令牌。');
      const grantedScopes=typeof data.scope==='string'?data.scope.split(/\s+/).filter(Boolean):scopes;
      const next={
        clientId,
        accessToken:data.access_token,
        refreshToken:data.refresh_token||stored?.refreshToken||'',
        expiresAt:now()+Math.max(60,Number(data.expires_in)||3600)*1000,
        scopes:grantedScopes,
      };
      await saveStored(next);
      return {token:next.accessToken,grantedScopes};
    }finally{
      if(activeLoopback===loopback)activeLoopback=null;
      if(typeof loopback.finishGracefully==='function'&&loopback.settled)loopback.finishGracefully();
      else loopback.close();
    }
  }

  async function removeCachedAuthToken({token}={}){
    if(memoryToken&&(!token||memoryToken.accessToken===token)){
      memoryToken={...memoryToken,accessToken:'',expiresAt:0};
      await vault.setGoogleTokens(memoryToken).catch(()=>{});
    }
  }

  // Clear only local Zotero tokens; never globally revoke the shared GCP
  // project grant so Chrome's Google Drive connection stays intact.
  async function clearAllCachedAuthTokens(){
    if(activeLoopback){activeLoopback.close();activeLoopback=null;}
    memoryToken=null;
    await vault.clearGoogleTokens().catch(()=>{});
  }

  return {getAuthToken,removeCachedAuthToken,clearAllCachedAuthTokens};
}

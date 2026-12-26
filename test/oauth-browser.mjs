import {chromium} from 'playwright';
import {inspectOAuthVault} from './oauth-fixture.mjs';
import {generateKeyPair,exportJWK,SignJWT} from 'jose';
import {readFile,mkdir,writeFile,cp} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import assert from 'node:assert/strict';
import {extensionId} from '../src/shared/extension-id.mjs';
const out=resolve('test-results/oauth-browser-'+Date.now()),extension=join(out,'extension');await mkdir(out,{recursive:true});await cp('dist',extension,{recursive:true});
const manifest=JSON.parse(await readFile(join(extension,'manifest.json'),'utf8')),origin='chrome-extension://'+extensionId(manifest.key),issuer='https://auth.openai.com';
const {privateKey,publicKey}=await generateKeyPair('RS256'),key=await exportJWK(publicKey);key.kid='browser-fixture';
const report={realBrowser:true,realOAuth:false,realLlm:false,checks:[]},pass=name=>{report.checks.push(name);console.log('PASS '+name);};
const mockFetch=({key,issuer})=>{
  globalThis.fixtureToken='';globalThis.fixtureCalls=[];globalThis.fetch=async(url,init={})=>{
   const raw=String(url?.url||url),path=new URL(raw).pathname;globalThis.fixtureCalls.push(path);
   if(raw===issuer+'/.well-known/openid-configuration')return Response.json({issuer,authorization_endpoint:issuer+'/authorize',token_endpoint:issuer+'/token',jwks_uri:issuer+'/jwks',revocation_endpoint:issuer+'/revoke'});
   if(raw===issuer+'/jwks')return Response.json({keys:[key]});
   if(raw===issuer+'/token')return Response.json({access_token:'BROWSER_FIXTURE_ACCESS',refresh_token:'BROWSER_FIXTURE_REFRESH',token_type:'Bearer',expires_in:3600,scope:globalThis.fixtureScope??'openid offline_access chatgpt.tokens.use.direct',id_token:globalThis.fixtureToken});
   if(raw===issuer+'/revoke')return new Response('',{status:200});
   if(raw==='https://api.openai.com/v1/models')return Response.json({models:[{slug:'gpt-6-luna',display_name:'GPT-6 Luna',visibility:'list'}]});
   throw new Error('Unexpected network request in OAuth fixture');
  };
 };
const installMock=worker=>worker.evaluate(mockFetch,{key,issuer});
await writeFile(join(extension,'background.js'),'('+mockFetch.toString()+')('+JSON.stringify({key,issuer})+');\n'+await readFile(join(extension,'background.js'),'utf8'));
let context;const launch=()=>chromium.launchPersistentContext(join(out,'profile'),{channel:'chromium',headless:true,ignoreDefaultArgs:['--disable-extensions'],args:['--accept-lang=zh-CN','--load-extension='+extension]});
context=await launch();
const rpc=(page,type,payload={})=>page.evaluate(async({type,payload})=>{const r=await chrome.runtime.sendMessage({type,payload});if(!r?.ok)throw new Error(r?.error||'No response');return r.data;},{type,payload});
try{
 // Every auth navigation is synthetic. No person is signed in or authorized.
 await context.route(issuer+'/**',async route=>{
  const auth=new URL(route.request().url());if(auth.pathname==='/finish'){await route.fulfill({status:302,headers:{Location:auth.searchParams.get('callback')}});return;}const callback=new URL('http://127.0.0.1:43821/auth/callback');callback.search=new URLSearchParams({state:auth.searchParams.get('state'),code:'BROWSER_FIXTURE_CODE',client_id:'oaiapp_browser_fixture'});
  await route.fulfill({contentType:'text/html',body:'<!doctype html><title>Synthetic consent</title><a id="allow" href="'+(issuer+'/finish?callback='+encodeURIComponent(callback.href)).replaceAll('&','&amp;')+'">Allow synthetic account</a>'});
 });
 let worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');

 await installMock(worker);
 let options=await context.newPage();await options.goto(origin+'/options.html');
 await options.getByRole('button',{name:'Continue with ChatGPT'}).click();
 await options.getByRole('heading',{name:'正在等待 OpenAI 授权'}).waitFor();
 const consent=context.pages().find(p=>p!==options&&p.url()!=='about:blank')||context.pages().at(-1);await consent.waitForURL(issuer+'/**');
 const nonce=new URL(consent.url()).searchParams.get('nonce');
 const token=await new SignJWT({nonce,email:'synthetic@example.com'}).setProtectedHeader({alg:'RS256',kid:key.kid}).setIssuer(issuer).setAudience('oaiapp_browser_fixture').setSubject('synthetic-reader').setIssuedAt().setExpirationTime('5m').sign(privateKey);
 await worker.evaluate(token=>globalThis.fixtureToken=token,token);
 // Reload the settings page during login to verify attempt recovery and polling.
 await options.reload();await options.getByRole('heading',{name:'正在等待 OpenAI 授权'}).waitFor();
 await consent.locator('#allow').click();
 await options.getByRole('heading',{name:'ChatGPT 已登录'}).waitFor({timeout:15000});
 await options.locator('#oauth-model option[value="gpt-6-luna"]').waitFor({state:'attached'});
 assert.equal(consent.url(),origin+'/oauth-result.html');
 await consent.locator('#receipt[data-state=success]').waitFor();
 const receipt=await rpc(options,'CR_OAUTH_LAST_RESULT');assert.deepEqual(Object.keys(receipt).sort(),['completedAt','email','errorCode','errorMessage','label','provider','sharing','status']);
 assert.equal(receipt.status,'complete');assert.equal(receipt.sharing,true);
 await consent.emulateMedia({colorScheme:'dark'});await consent.locator('html.dark').waitFor();
 await consent.screenshot({path:join(out,'receipt-dark.png')});
 const closed=consent.waitForEvent('close');await consent.locator('#return-settings').click();await closed;
 assert.equal(context.pages().filter(p=>p.url().startsWith(origin+'/options.html')).length,1);
 pass('allowlisted private OAuth receipt has a clean URL and returns to the existing settings tab');
 assert.equal((await rpc(options,'CR_OAUTH_STATE')).session.sharing,true);
 assert.equal((await rpc(options,'CR_GET_SETTINGS')).oauthModel,'gpt-6-luna');
 pass('actual Chrome callback observation completes PKCE/OIDC login with no loopback helper listening');
 const state=await rpc(options,'CR_OAUTH_STATE'),exported=await rpc(options,'CR_EXPORT');
 assert.equal(/Token|BROWSER_FIXTURE_(?:ACCESS|REFRESH)/.test(JSON.stringify({state,exported})),false);
 assert.equal(await options.evaluate(async()=>JSON.stringify(await chrome.storage.local.get(null)).includes('BROWSER_FIXTURE_REFRESH')),false);
 const calls=await worker.evaluate(()=>globalThis.fixtureCalls);assert.equal(calls.filter(p=>p==='/token').length,1);assert.equal(calls.some(p=>p==='/responses'),false);
 await options.screenshot({path:join(out,'settings-connected-light.png'),fullPage:true});
 await options.getByRole('button',{name:'深色',exact:true}).click();await options.screenshot({path:join(out,'settings-connected-dark.png'),fullPage:true});
 pass('settings reload preserves pending login; account/model state and exports expose no credentials');
 // Closing the persistent context terminates the browser process and worker.
 // The replacement context uses the same isolated profile, no session state.
 const originalProfile=(await rpc(options,'CR_OAUTH_STATE')).session.profileId;
 assert.deepEqual(await worker.evaluate(inspectOAuthVault),{accounts:1,keyExtractable:false,encrypted:true,containsPlainFixture:false});
 await context.close();context=await launch();worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');await installMock(worker);
 options=await context.newPage();await options.goto(origin+'/options.html');await options.getByRole('heading',{name:'ChatGPT 已登录'}).waitFor();await options.locator('#oauth-model option[value="gpt-6-luna"]').waitFor({state:'attached'});
 assert.equal((await rpc(options,'CR_OAUTH_STATE')).session.profileId,originalProfile);
 assert.equal(await worker.evaluate(()=>globalThis.fixtureCalls.filter(p=>p==='/token').length),0);
 assert.equal(context.pages().some(p=>p.url().startsWith(issuer)),false);
 pass('full Chrome shutdown and restart retain the login without new consent or premature refresh');
 // Expired access is renewed using the retained rotating grant, without login.
 const refreshed=await new SignJWT({email:'synthetic@example.com'}).setProtectedHeader({alg:'RS256',kid:key.kid}).setIssuer(issuer).setAudience('oaiapp_browser_fixture').setSubject('synthetic-reader').setIssuedAt().setExpirationTime('5m').sign(privateKey);
 await worker.evaluate(value=>globalThis.fixtureToken=value,refreshed);await worker.evaluate(inspectOAuthVault,{expire:true});await rpc(options,'CR_OAUTH_MODELS');
 assert.equal(await worker.evaluate(()=>globalThis.fixtureCalls.filter(p=>p==='/token').length),1);
 assert.equal(context.pages().some(p=>p.url().startsWith(issuer)),false);pass('expired access refreshes automatically after restart without repeating browser authentication');
 // Exercise actual extension reload and an unpacked version upgrade in the
 // same installation directory. Account metadata and the vault must survive.
 for(const upgrade of [false,true]){
  for(const page of context.pages().filter(p=>p.url().startsWith(origin)))await page.close();
  if(upgrade){const next={...manifest,version:manifest.version.split('.').map((v,i)=>i===2?String(Number(v)+1):v).join('.')};await writeFile(join(extension,'manifest.json'),JSON.stringify(next));}
  const management=await context.newPage();await management.goto('chrome://extensions');await management.evaluate(()=>chrome.developerPrivate.updateProfileConfiguration({inDeveloperMode:true}));
  // Use the extension manager's reload action, matching the user's update flow.
  await management.evaluate(id=>new Promise((resolve,reject)=>chrome.developerPrivate.reload(id,()=>chrome.runtime.lastError?reject(new Error(chrome.runtime.lastError.message)):resolve())),extensionId(manifest.key));
  await management.waitForFunction(id=>new Promise(resolve=>chrome.developerPrivate.getExtensionsInfo({includeDisabled:true},items=>resolve(items.some(item=>item.id===id&&item.state==='ENABLED'&&!item.disableReasons.reloading)))),extensionId(manifest.key),{timeout:20000});options=await context.newPage();await options.goto(origin+'/options.html');await management.close();await options.getByRole('heading',{name:'ChatGPT 已登录'}).waitFor();await options.locator('#oauth-model option[value="gpt-6-luna"]').waitFor({state:'attached'});
  worker=context.serviceWorkers().find(w=>w.url()===origin+'/background.js');assert.ok(worker);assert.equal(await options.evaluate(()=>chrome.runtime.getManifest().version),upgrade?manifest.version.split('.').map((v,i)=>i===2?String(Number(v)+1):v).join('.'):manifest.version);
  assert.equal((await rpc(options,'CR_OAUTH_STATE')).session.profileId,originalProfile);assert.equal(await worker.evaluate(()=>globalThis.fixtureCalls.filter(p=>p==='/token').length),0);assert.equal(context.pages().some(p=>p.url().startsWith(issuer)),false);
  pass(upgrade?'an extension version upgrade reuses the same verified account without authorization':'reloading the extension preserves the encrypted login and account selection');
 }
 await context.route(issuer+'/**',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><title>Synthetic pending sign-in</title><a href="/finish">Finish consent</a>'}));
 await options.locator('#logout').click();await options.getByRole('button',{name:'Continue with ChatGPT'}).waitFor();
 await options.getByRole('button',{name:'Continue with ChatGPT'}).click();await options.locator('#cancel-auth').waitFor();
 const waiting=await context.newPage();await waiting.goto(origin+'/oauth-result.html');await waiting.locator('#receipt[data-state=waiting]').waitFor();
 await options.locator('#cancel-auth').click();await options.getByRole('button',{name:'Continue with ChatGPT'}).waitFor();
 await waiting.locator('#receipt[data-state=cancelled] h1').filter({hasText:'取消'}).waitFor();await waiting.close();
 const disconnected=await context.newPage();
 await disconnected.addInitScript(()=>{chrome.runtime.connect=()=>{throw new Error('offline');};});
 await disconnected.goto(origin+'/oauth-result.html');
 assert.equal(await disconnected.locator('#receipt[data-state=failed] h1').textContent(),'授权未完成');
 await disconnected.close();
 assert.equal((await rpc(options,'CR_OAUTH_STATE')).session.status,'disconnected');assert.equal((await worker.evaluate(inspectOAuthVault)).accounts,0);pass('logout and cancel controls clear credentials and close the pending login tab');
 const ordinary=await context.newPage();await context.route('http://example.test/**',route=>route.fulfill({body:'<p>Offline article</p>',contentType:'text/html'}));await ordinary.goto('http://example.test/article');
 assert.equal((await rpc(options,'CR_OAUTH_LAST_RESULT')).status,'cancelled');
 for(const denied of [true,false]){
   const launched=context.waitForEvent('page');await options.locator('#sign-in').click();
   const tab=await launched;await tab.waitForURL(issuer+'/**');await options.locator('#cancel-auth').waitFor();
   const auth=new URL(tab.url()),callback=new URL('http://127.0.0.1:43821/auth/callback');
   callback.search=new URLSearchParams({state:auth.searchParams.get('state'),client_id:'oaiapp_browser_fixture',...(denied?{error:'access_denied',error_description:'never echo this text'}:{code:'BROWSER_FIXTURE_CODE'})});
   if(!denied){
     const identity=await new SignJWT({nonce:auth.searchParams.get('nonce'),email:'synthetic@example.com'}).setProtectedHeader({alg:'RS256',kid:key.kid}).setIssuer(issuer).setAudience('oaiapp_browser_fixture').setSubject('synthetic-reader').setIssuedAt().setExpirationTime('5m').sign(privateKey);
     await worker.evaluate(value=>{globalThis.fixtureToken=value;globalThis.fixtureScope='openid offline_access';},identity);
   }
   await tab.route(issuer+'/finish',route=>route.fulfill({status:302,headers:{Location:callback.href}}));
   await tab.getByRole('link',{name:'Finish consent'}).click();
   await tab.locator(denied?'#receipt[data-state=failed]':'#receipt[data-state=warning]').waitFor();
   assert.equal(tab.url(),origin+'/oauth-result.html');
   const result=await rpc(options,'CR_OAUTH_LAST_RESULT');assert.equal(result.sharing,false);assert.equal(result.status,denied?'error':'complete');
   assert.doesNotMatch(await tab.locator('body').innerText(),/never echo|BROWSER_FIXTURE/);
   await tab.close();
   if(!denied){await options.locator('#enable-plan').waitFor();await options.locator('#logout').click();}
   await options.locator('#sign-in').waitFor();
 }
 pass('pending, cancelled, denied and identity-only consent show distinct receipts with no raw provider error');
 const denied=await worker.evaluate(async()=>{const tab=(await chrome.tabs.query({})).find(t=>t.url==='http://example.test/article');const [result]=await chrome.scripting.executeScript({target:{tabId:tab.id},func:async()=>Promise.all(['CR_OAUTH_STATE','CR_OAUTH_LAST_RESULT','CR_OPENROUTER_START','CR_CHECK_CONNECTION','CR_DISABLED_ORIGINS'].map(type=>chrome.runtime.sendMessage({type}).then(r=>!r.ok)))});return result.result;});assert.ok(denied.every(Boolean));pass('content scripts cannot read credential, account, receipt or site-management RPCs');
 await worker.evaluate(()=>{
   chrome.identity.launchWebAuthFlow=async({url})=>new URL(url).searchParams.get('callback_url')+'?code=synthetic';
   globalThis.fetch=async(url,options)=>{
     if(options.redirect!=='error')throw new Error('unexpected redirect policy');
     if(String(url)==='https://openrouter.ai/api/v1/auth/keys')return Response.json({key:'sk-or-'+'synthetic'});
     if(String(url)==='https://openrouter.ai/api/v1/models'&&options.headers.Authorization==='Bearer sk-or-'+'synthetic')return Response.json({data:[{id:'fixture/fast'}]});
     throw new Error('unexpected OpenRouter request');
   };
 });
 const modelInputs=options.locator('#api-fields [name=model]:visible, #api-fields [name=learnModel]:visible');
 for(const width of [1440,390]){
   await options.setViewportSize({width,height:900});
   await options.getByRole('radio',{name:'API Key',exact:true}).check();assert.equal(await modelInputs.count(),2);
   await options.getByRole('radio',{name:'OpenRouter'}).check();
   assert.equal(await modelInputs.count(),0);assert.equal(await options.locator('#save').isVisible(),false);
   await options.screenshot({path:join(out,`openrouter-before-${width}.png`)});
 }
 await options.locator('[name=rememberKey]').check();
 const routerPage=context.waitForEvent('page');await options.locator('#router-start').click();
 const routerReceipt=await routerPage;await routerReceipt.locator('#receipt[data-state=success]').waitFor();assert.equal(routerReceipt.url(),origin+'/oauth-result.html');
 await options.locator('#models option[value=\"fixture/fast\"]').waitFor({state:'attached'});
 assert.equal(await modelInputs.count(),2);assert.equal(await options.locator('#save').isVisible(),true);
 for(const theme of ['light','dark']){
   await options.locator(`[data-theme-choice="${theme}"]`).click();
   await routerReceipt.locator('html.'+theme).waitFor();await routerReceipt.evaluate(()=>document.fonts.ready);
   const detail=routerReceipt.locator('#receipt .micro-copy');
   assert.equal(await detail.evaluate(el=>Math.round(el.getBoundingClientRect().height/parseFloat(getComputedStyle(el).lineHeight))),1);
   await routerReceipt.screenshot({path:join(out,`openrouter-receipt-${theme}.png`)});
 }
 assert.equal(await worker.evaluate(async()=>{const local=await chrome.storage.local.get(null),session=await chrome.storage.session.get(null);return !!local.apiKey&&!session.openrouterAttempt&&!JSON.stringify([local,session]).includes('sk-or-'+'synthetic');}),true);
 assert.equal((await worker.evaluate(inspectOAuthVault)).accounts,0);
 await routerReceipt.locator('#close-tab').click();await options.locator('#forget').click();
 await options.locator('#status').filter({hasText:'已移除 API Key'}).waitFor();
 assert.equal(await modelInputs.count(),0);
 await options.getByRole('radio',{name:'本地模型'}).check();assert.equal(await modelInputs.count(),2);
 pass('PKCE browser path burns verifier and stores only ciphertext outside the subscription vault');
 const setup=await context.newPage();await setup.goto(origin+'/google-setup.html');await setup.locator('.command-bar button').first().waitFor();
 await setup.screenshot({path:join(out,'google-setup.png'),fullPage:true});await setup.close();
 report.passed=true;
}catch(error){report.passed=false;report.error=error.stack;console.error(error.stack);process.exitCode=1;}
finally{await writeFile(join(out,'report.json'),JSON.stringify(report,null,2));await context.close();console.log('REPORT '+out);}

import {chromium} from 'playwright';
import {readFile,writeFile,cp,mkdir} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import http from 'node:http';
import assert from 'node:assert/strict';
import {extensionId} from '../src/shared/extension-id.mjs';
const root=resolve('.'),out=join(root,'test-results','auto-enable-'+Date.now()),extension=join(out,'extension'),profile=join(out,'profile');await mkdir(out,{recursive:true});await cp('dist',extension,{recursive:true});
const manifest=JSON.parse(await readFile(join(extension,'manifest.json'),'utf8')),origin='chrome-extension://'+extensionId(manifest.key);
const report={version:manifest.version,realBrowser:true,realLlm:false,checks:[],modelRequests:0};
const pass=name=>{report.checks.push(name);console.log('PASS '+name);};
const servers=[];async function site(){const server=http.createServer((_req,res)=>{res.writeHead(200,{'Content-Type':'text/html; charset=utf-8'});res.end('<!doctype html><html><body><article style="max-width:650px;margin:80px auto;font:24px/2 Georgia"><h1>A reading test</h1><p id="text">Skills can be honed through practice.</p><p id="unknown">An unfamiliar expression.</p></article></body></html>');});await new Promise(r=>server.listen(0,'127.0.0.1',r));servers.push(server);return 'http://127.0.0.1:'+server.address().port;}
const first=await site(),other=await site();
let context,worker,popup;
async function guardModelRequests(){await worker.evaluate(()=>{const original=globalThis.fetch;globalThis.__unexpectedModelCalls=0;globalThis.fetch=function(...args){if(String(args[0]?.url||args[0]).includes('/responses')){globalThis.__unexpectedModelCalls++;throw new Error('Model inference is forbidden in the auto-enable test');}return original.apply(this,args);};});}
async function launch(){context=await chromium.launchPersistentContext(profile,{channel:'chromium',ignoreDefaultArgs:['--disable-extensions'],headless:true,viewport:{width:1100,height:800},args:['--accept-lang=zh-CN',`--load-extension=${extension}`,`--disable-extensions-except=${extension}`]});worker=context.serviceWorkers()[0]||await context.waitForEvent('serviceworker');await guardModelRequests();}
const rpc=(page,type,payload={})=>page.evaluate(async({type,payload})=>{const r=await chrome.runtime.sendMessage({type,payload});if(!r.ok)throw new Error(r.error);return r.data;},{type,payload});
async function tabId(page){return worker.evaluate(async url=>{const tabs=await chrome.tabs.query({});const tab=tabs.find(t=>t.url===url)||(!/^https?:/.test(url)&&tabs.find(t=>t.active));if(!tab)throw new Error('Could not identify the test tab');return tab.id;},page.url());}
async function state(page){return worker.evaluate(async id=>chrome.tabs.sendMessage(id,{type:'CR_PAGE_STATE'}),await tabId(page));}
async function waitMarks(page){await page.waitForFunction(()=>CSS.highlights.get('context-reader-known')?.size>0);}
async function select(page){await page.evaluate(()=>{const n=document.querySelector('#unknown').firstChild,r=document.createRange();r.setStart(n,3);r.setEnd(n,13);getSelection().removeAllRanges();getSelection().addRange(r);n.parentElement.dispatchEvent(new MouseEvent('mouseup',{bubbles:true}));});}
async function popupFor(page){if(!popup||popup.isClosed())popup=await context.newPage();const id=await tabId(page);await worker.evaluate(id=>chrome.tabs.update(id,{active:true}),id);await popup.goto(origin+'/popup.html');await popup.locator('#enable').waitFor();assert.equal(await popup.evaluate(async()=>((await chrome.tabs.query({active:true,currentWindow:true}))[0]).id),id);return popup;}
try{
 assert.deepEqual(manifest.content_scripts[0].matches,['http://*/*','https://*/*']);assert.deepEqual(manifest.host_permissions,['http://*/*','https://*/*']);
 await launch();const library=await context.newPage();await library.goto(origin+'/library.html');await rpc(library,'CR_IMPORT',{version:1,entries:[{id:'known',canonical:'hone',aliases:['honed'],kind:'word',baseMeanings:['磨练']}],contexts:[],snippets:[]});
 const a=await context.newPage();await a.goto(first+'/one');await waitMarks(a);const b=await context.newPage();await b.goto(first+'/two');await waitMarks(b);const c=await context.newPage();await c.goto(other+'/one');await waitMarks(c);pass('new pages on different sites mark known expressions without any enable action');
 await select(a);await a.waitForFunction(()=>!!document.querySelector('#context-reader-host'));pass('selecting an unknown expression opens the reading control automatically');
 await popupFor(a);await popup.getByRole('button',{name:'停用此网站',exact:true}).click();await popup.getByRole('button',{name:'在此网站启用',exact:true}).waitFor();
 for(const p of [a,b]){assert.equal((await state(p)).enabled,false);assert.equal(await p.evaluate(()=>CSS.highlights.has('context-reader-known')),false);assert.equal(await p.locator('#context-reader-host').count(),0);assert.equal(await p.locator('style[data-context-reader]').count(),0);}
 assert.equal((await state(c)).enabled,true);await waitMarks(c);pass('popup opt-out immediately removes marks and the open card on all tabs of that site');
 await a.reload();await a.waitForFunction(()=>document.readyState==='complete');await state(a);assert.equal((await state(a)).enabled,false);await select(a);await a.waitForTimeout(400);assert.equal(await a.locator('#context-reader-host').count(),0);
 await a.evaluate(()=>{const p=document.createElement('p');p.textContent='Another skill is honed.';document.querySelector('article').append(p);});await a.waitForTimeout(350);assert.equal(await a.evaluate(()=>CSS.highlights.has('context-reader-known')),false);pass('disabled sites stay inactive after refresh, selection and dynamic text changes');
 const next=await context.newPage();await next.goto(first+'/later');await state(next);assert.equal((await state(next)).enabled,false);pass('new pages on an opted-out site inherit the saved off state');
 const apiConfigBefore=await rpc(library,'CR_GET_SETTINGS');await rpc(library,'CR_SAVE_SETTINGS',{...apiConfigBefore,mode:'api',model:'offline-only',apiKey:'synthetic-test-key',rememberKey:false});assert.equal((await state(next)).enabled,false);assert.equal((await rpc(library,'CR_GET_SETTINGS')).mode,'api');pass('saving model settings preserves site opt-outs');
 await worker.evaluate(origin=>chrome.scripting.registerContentScripts([{id:'cr-legacy-opt-in',matches:[origin+'/*'],js:['content.js'],runAt:'document_idle'}]),first);
 report.modelRequests+=await worker.evaluate(()=>globalThis.__unexpectedModelCalls);await context.close();popup=null;await launch();
 const restored=await context.newPage();await restored.goto(first+'/restart');await state(restored);assert.equal((await state(restored)).enabled,false);const unaffected=await context.newPage();await unaffected.goto(other+'/restart');await waitMarks(unaffected);pass('browser restart preserves the off state and the knowledge library');
 assert.equal((await worker.evaluate(()=>chrome.scripting.getRegisteredContentScripts())).length,0);pass('browser startup retires the legacy per-site opt-in registration');
 await popupFor(restored);await popup.getByRole('button',{name:'在此网站启用',exact:true}).click();await popup.getByRole('button',{name:'停用此网站',exact:true}).waitFor();await waitMarks(restored);await select(restored);await restored.waitForFunction(()=>!!document.querySelector('#context-reader-host'));await popupFor(restored);assert.equal(await popup.getByRole('checkbox').count(),0);pass('one click re-enables the site immediately; the old per-site permission checkbox is gone');
 await restored.reload();await waitMarks(restored);assert.equal(await restored.locator('style[data-context-reader]').count(),1);pass('re-enabled sites remain enabled after reload without duplicate content scripts');
 const settings=await context.newPage();await settings.goto(origin+'/options.html#sites');
 await settings.locator('[name=site]').fill(first+'/path?discard=true');await settings.locator('#site-form button').click();
 const listed=settings.locator('#disabled-list .setting-row');
 await listed.getByText(first,{exact:true}).waitFor();assert.deepEqual(await rpc(settings,'CR_DISABLED_ORIGINS'),[first]);
 await restored.waitForFunction(()=>!CSS.highlights.has('context-reader-known'));await waitMarks(unaffected);
 await listed.getByRole('button',{name:'恢复启用'}).click();await waitMarks(restored);
 await settings.locator('[name=site]').fill('chrome://extensions');await settings.locator('#site-form button').click();
 await settings.locator('#site-status').filter({hasText:'无法更新'}).waitFor();assert.deepEqual(await rpc(settings,'CR_DISABLED_ORIGINS'),[]);
 await popupFor(restored);await popup.locator('#enable').click();await listed.getByText(first,{exact:true}).waitFor();
 await listed.locator('button').click();await waitMarks(restored);
 pass('settings normalize origins, reject protected pages and reflect live popup changes without touching another port');
 await settings.locator('[name=apiKey]').fill('synthetic-unsaved');await settings.locator('[name=mode][value=local]').check();
 assert.equal(await settings.locator('[name=apiKey]').inputValue(),'');assert.equal(await settings.locator('[name=protocol]').inputValue(),'chat');
 await settings.locator('[name=mode][value=api]').check();await settings.locator('[data-preset=gemini]').click();
 assert.equal(await settings.locator('[name=protocol]').inputValue(),'gemini');assert.equal(await settings.locator('[name=apiKey]').inputValue(),'');
 await settings.locator('[name=targetLanguage]').selectOption('fr');await settings.locator('#language-status').filter({hasText:'已保存'}).waitFor();
 assert.equal((await rpc(settings,'CR_GET_SETTINGS')).targetLanguage,'fr');assert.equal(await settings.locator('#paper [data-mark-kind]').count(),8);
 await settings.locator('[data-paper=dark]').click();await settings.locator('#paper.dark').waitFor();
 pass('switching presets protects unsaved credentials, persists language preferences and previews all eight marks without inference');
 const internal=await context.newPage();await internal.goto('chrome://extensions');await popupFor(internal);assert.equal(await popup.getByRole('button',{name:'此页面不可用',exact:true}).isDisabled(),true);pass('protected browser pages show an unavailable control');
 report.modelRequests+=await worker.evaluate(()=>globalThis.__unexpectedModelCalls);assert.equal(report.modelRequests,0);pass('automatic activation, toggles and restoration make zero model requests');report.passed=true;
 await popupFor(unaffected);await popup.evaluate(async()=>{await document.fonts.load('16px "Noto Sans SC Variable"','所有普通网页默认启用此网站停用继续读随时查');await document.fonts.ready;});report.popupFonts=await popup.evaluate(()=>({body:getComputedStyle(document.body).fontFamily,title:getComputedStyle(document.querySelector('h1')).fontFamily,loaded:[...document.fonts].filter(f=>f.status==='loaded').map(f=>f.family)}));await popup.locator('body').screenshot({path:join(out,'popup-enabled.png')});
}catch(error){report.passed=false;report.failure=error.stack;console.error(error.stack);process.exitCode=1;}finally{await writeFile(join(out,'report.json'),JSON.stringify(report,null,2));console.log('REPORT '+out);await context?.close();await Promise.all(servers.map(s=>new Promise(r=>s.close(r))));}

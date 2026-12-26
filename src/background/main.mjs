import {DEFAULTS,errorText,digest,isZoteroSourceUrl} from '../shared/core.mjs';
import {NATIVE_LANGUAGES} from '../shared/languages.mjs';
import {createI18n,readingLocale} from '../shared/i18n.mjs';
import {createRepository,indexedAdapter} from '../shared/store.mjs';
import {createBrowserOAuth,OAUTH_CALLBACK} from './oauth.mjs';
import {createOpenRouterAuth} from './openrouter-pkce.mjs';
import {createReadingController} from './reading.mjs';
import {createGoogleDrive} from './google-drive.mjs';
import {createCloudSync} from './cloud-sync.mjs';
import {createLocalSync} from './local-sync.mjs';
import {createEngine} from './engine.mjs';

const reading=createReadingController(chrome);
const repository=createRepository(indexedAdapter());
const retainWorker=()=>{const timer=setInterval(()=>chrome.runtime.getPlatformInfo().catch(()=>{}),20000);return ()=>clearInterval(timer);};
const privateUi=sender=>sender.url?.startsWith(chrome.runtime.getURL(''));
let locale;
const initialize=Promise.all([
  chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'}),
  chrome.storage.session.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'}),
]).then(async()=>{
  let {settings}=await chrome.storage.local.get('settings');
  if(!settings||!Object.keys(settings).length){
    const {entries,contexts,snippets}=await repository.internalPeek();
    if(!entries.length&&!contexts.length&&!snippets.length){
      const primary=(navigator.language||chrome.i18n.getUILanguage()).split('-')[0].toLowerCase();
      const nativeLanguage=primary==='zh'?'zh-CN':NATIVE_LANGUAGES.includes(primary)?primary:'en';
      settings={nativeLanguage,targetLanguage:'en',uiLocale:'auto'};
      await chrome.storage.local.set({settings});
    }
  }
  locale=readingLocale({...DEFAULTS,...settings});
});

const oauth=createBrowserOAuth({chrome});
const openRouterAuth=createOpenRouterAuth({
  sessionStorage:chrome.storage.session,identity:chrome.identity,
  showResult:()=>chrome.tabs.create({url:chrome.runtime.getURL('oauth-result.html')}),
});
void initialize.then(async()=>{
  // launchWebAuthFlow has no resumable promise after a worker restart.
  const {openrouterAttempt,lastOAuthResult}=await chrome.storage.session.get(['openrouterAttempt','lastOAuthResult']);
  if(openRouterAuth.pending)return;
  if(openrouterAttempt)await chrome.storage.session.remove('openrouterAttempt');
  if(lastOAuthResult?.provider==='openrouter'&&lastOAuthResult.status==='pending')await oauth.results.set('openrouter','error',{errorCode:'interrupted'});
});
chrome.webRequest.onBeforeRequest.addListener(details=>{void initialize.then(()=>oauth.callback(details)).catch(()=>{});},{urls:['http://127.0.0.1/*'],types:['main_frame']});
chrome.tabs.onUpdated?.addListener((tabId,changeInfo)=>{
  if(typeof changeInfo?.url==='string'&&changeInfo.url.startsWith(OAUTH_CALLBACK)){
    void initialize.then(()=>oauth.callback({type:'main_frame',frameId:0,tabId,url:changeInfo.url})).catch(()=>{});
  }
});
chrome.tabs.onRemoved.addListener(tabId=>{void initialize.then(()=>oauth.tabClosed(tabId)).catch(()=>{});});

async function publish(){
  const tabs=await chrome.tabs.query({});
  await Promise.allSettled(tabs.filter(t=>t.id).map(t=>chrome.tabs.sendMessage(t.id,{type:'CR_INDEX_CHANGED'})));
  chrome.runtime.sendMessage({type:'CR_LIBRARY_CHANGED'}).catch(()=>{});
  chrome.runtime.sendMessage({type:'CR_TASKS_CHANGED'}).catch(()=>{});
}

const googleClientId=chrome.runtime.getManifest().oauth2?.client_id||'';
const cloud=createCloudSync({
  repository,
  storage:chrome.storage.local,
  clientId:googleClientId,
  drive:createGoogleDrive({identity:chrome.identity,clientId:googleClientId}),
  retainWorker,
  notify:async()=>{await engine.tasks.reconcile();await publish();chrome.runtime.sendMessage({type:'CR_CLOUD_CHANGED'}).catch(()=>{});},
  setWake:async needed=>{if(needed){if(!await chrome.alarms.get('cr-cloud'))await chrome.alarms.create('cr-cloud',{periodInMinutes:1});}else await chrome.alarms.clear('cr-cloud');},
});

const localSync=createLocalSync({
  repository,
  storage:chrome.storage.local,
  retainWorker,
  notify:async()=>{await engine.tasks.reconcile();await publish();chrome.runtime.sendMessage({type:'CR_CLOUD_CHANGED'}).catch(()=>{});},
  setWake:async needed=>{if(needed){if(!await chrome.alarms.get('cr-local-sync'))await chrome.alarms.create('cr-local-sync',{periodInMinutes:1});}else await chrome.alarms.clear('cr-local-sync');},
});

// API keys have their own nonextractable wrapping key. Neither the knowledge
// database nor the ChatGPT token vault is opened for this path.
async function wrappingKey(create){
  const db=await new Promise((resolve,reject)=>{
    const req=indexedDB.open('context-reader-api',1);
    req.onupgradeneeded=()=>req.result.createObjectStore('keys');
    req.onsuccess=()=>resolve(req.result);
    req.onerror=()=>reject(req.error);
  });
  try{
    const key=create?await crypto.subtle.generateKey({name:'AES-GCM',length:256},false,['encrypt','decrypt']):null;
    return await new Promise((resolve,reject)=>{
      const tx=db.transaction('keys',create?'readwrite':'readonly'),store=tx.objectStore('keys');
      const req=store.get('wrapping');
      req.onsuccess=()=>{if(!req.result&&create)store.add(key,'wrapping');};
      tx.oncomplete=()=>resolve(req.result||key);
      tx.onabort=()=>reject(tx.error);
    });
  }finally{db.close();}
}
async function readApiKey(){
  const session=(await chrome.storage.session.get('apiKey')).apiKey;
  if(session)return session;
  const {apiKey}=await chrome.storage.local.get('apiKey');
  if(!apiKey||typeof apiKey==='string')return apiKey||'';
  const key=await wrappingKey(false);
  if(!key)return '';
  const bytes=await crypto.subtle.decrypt({name:'AES-GCM',iv:new Uint8Array(apiKey.iv)},key,new Uint8Array(apiKey.bytes));
  return new TextDecoder().decode(bytes);
}

const engine=createEngine({
  repository,
  settingsStore:{
    get:async()=>(await chrome.storage.local.get('settings')).settings||{},
    set:async cfg=>chrome.storage.local.set({settings:cfg}),
  },
  apiKeyStore:{
    get:readApiKey,
    set:async(value,{remember})=>{
      if(remember){
        const iv=crypto.getRandomValues(new Uint8Array(12));
        const bytes=await crypto.subtle.encrypt({name:'AES-GCM',iv},await wrappingKey(true),new TextEncoder().encode(value));
        await chrome.storage.local.set({apiKey:{iv:[...iv],bytes:[...new Uint8Array(bytes)]}});
        await chrome.storage.session.remove('apiKey');
      }else{await chrome.storage.session.set({apiKey:value});await chrome.storage.local.remove('apiKey');}
    },
    demoteToSession:async()=>{
      const value=await readApiKey();
      if(value)await chrome.storage.session.set({apiKey:value});
      await chrome.storage.local.remove('apiKey');
    },
    clear:async()=>{await chrome.storage.local.remove('apiKey');await chrome.storage.session.remove('apiKey');},
    ensureReference:async key=>{
      const fingerprint=await digest('context-reader-key-reference:'+key);
      const refs=(await chrome.storage.local.get('apiKeyReferences')).apiKeyReferences||{};
      const id=refs[fingerprint]||crypto.randomUUID();
      refs[fingerprint]=id;
      await chrome.storage.local.set({apiKeyReferences:refs});
      return id;
    },
    referenceFor:async key=>{
      const refs=(await chrome.storage.local.get('apiKeyReferences')).apiKeyReferences||{};
      return refs[await digest('context-reader-key-reference:'+key)]||'';
    },
  },
  oauth,openRouterAuth,
  oauthAttemptStore:{
    get:async()=>(await chrome.storage.session.get('oauthAttemptId')).oauthAttemptId||'',
    set:async id=>chrome.storage.session.set({oauthAttemptId:id}),
    clear:async()=>chrome.storage.session.remove('oauthAttemptId'),
  },
  cloud,
  localSync,
  readingStore:{
    get:async()=>(await chrome.storage.local.get('readingPreferences')).readingPreferences,
    set:async value=>chrome.storage.local.set({readingPreferences:value}),
  },
  appearanceStore:{
    get:async()=>(await chrome.storage.local.get('appearance')).appearance,
    set:async value=>chrome.storage.local.set({appearance:value}),
  },
  publish,
  retainWorker,
  setTaskWake:async needed=>{if(needed){if(!await chrome.alarms.get('cr-tasks'))await chrome.alarms.create('cr-tasks',{periodInMinutes:1});}else await chrome.alarms.clear('cr-tasks');},
  openLibrary:async payload=>{
    await chrome.tabs.create({url:chrome.runtime.getURL('library.html')+(payload.view==='tasks'?'?view=tasks'+(payload.taskId?'&task='+encodeURIComponent(payload.taskId):''):(payload.id?'?entry='+encodeURIComponent(payload.id):''))});
    return true;
  },
  openSettings:async payload=>{
    await chrome.tabs.create({url:chrome.runtime.getURL('options.html')+(payload?.hash?'#'+payload.hash:'')});
    return true;
  },
  openSource:async payload=>{
    if(isZoteroSourceUrl(payload?.url)){await chrome.tabs.create({url:payload.url});return true;}
    return false;
  },
  openGoogleSetup:async()=>{await chrome.tabs.create({url:chrome.runtime.getURL('google-setup.html')});return true;},
  platformInfo:()=>({platform:'chrome',version:chrome.runtime.getManifest().version,id:chrome.runtime.id}),
  isPrivateSender:privateUi,
  extraDispatch:async(type,payload,sender,{publicPhase})=>{
    if(publicPhase&&type==='CR_READING_POLICY'){
      const [state,{readingPreferences}]=await Promise.all([reading.state(sender.url),chrome.storage.local.get('readingPreferences')]);
      return {...state,dimRepeats:readingPreferences?.dimRepeats!==false};
    }
    if(!publicPhase){
      if(type==='CR_RECORD_REVISIT'){
        // card.html is web-accessible. A page-created frame cannot attest to
        // a visit; only the isolated controller can supply the active source.
        if(!sender.tab||!sender.url.startsWith(chrome.runtime.getURL('card.html')))return false;
        const visit=await chrome.tabs.sendMessage(sender.tab.id,{type:'CR_ACTIVE_REVISIT',nonce:payload.nonce,id:payload.id},{frameId:0});
        if(!visit||!await repository.recordRevisit(payload.id,visit))return false;
        chrome.runtime.sendMessage({type:'CR_REVISITS_CHANGED'}).catch(()=>{});
        return true;
      }
      if(type==='CR_DISABLED_ORIGINS')return reading.disabledOrigins();
      if(type==='CR_SET_SITE_ENABLED_BY_ORIGIN')return reading.setOrigin(payload.origin,payload.enabled===true);
      if(type==='CR_OPEN_SHORTCUTS'){await chrome.tabs.create({url:'chrome://extensions/shortcuts'});return true;}
      if(type==='CR_ENABLE')return reading.setEnabled(payload.tabId,true);
      if(type==='CR_SITE_STATE')return reading.tabState(payload.tabId);
      if(type==='CR_SET_SITE_ENABLED')return reading.setEnabled(payload.tabId,!!payload.enabled);
    }
    return undefined;
  },
});

repository.onKnowledgeChange(()=>{cloud.schedule();localSync.schedule();});
void initialize.then(()=>Promise.all([engine.tasks.initialize(),cloud.initialize(),localSync.initialize()])).catch(()=>{});

chrome.alarms.onAlarm.addListener(alarm=>{
  if(alarm.name==='cr-tasks')void engine.tasks.initialize().then(()=>engine.tasks.wake());
  if(alarm.name==='cr-cloud')void cloud.sync().catch(()=>{});
  if(alarm.name==='cr-local-sync')void localSync.sync().catch(()=>{});
});

export async function dispatch(type,payload,sender){
  await initialize;
  const data=await engine.dispatch(type,payload,sender);
  // The article gets only the resolved UI language, never the user's settings.
  if(type==='CR_READING_LOCALE')data.uiLocale=locale.uiLocale;
  return data;
}

chrome.runtime.onMessage.addListener((message,sender,respond)=>{
  if(!message?.type?.startsWith('CR_')||['CR_LIBRARY_CHANGED','CR_REVISITS_CHANGED','CR_TASKS_CHANGED','CR_CLOUD_CHANGED','CR_CARD_SHORTCUT','CR_LOCALE_CHANGED'].includes(message.type))return;
  dispatch(message.type,message.payload||{},sender).then(data=>respond({ok:true,data})).catch(error=>respond({ok:false,error:errorText(error)}));
  return true;
});
chrome.runtime.onConnect.addListener(port=>{
  if(port.name!=='cr-rpc'||!privateUi(port.sender))return;
  port.onMessage.addListener(message=>{
    if(message.type==='ping')return;
    const send=event=>{try{port.postMessage({...event,id:message.id});}catch{}};
    dispatch(message.type,message.payload||{},port.sender).then(data=>send({ok:true,data})).catch(error=>send({ok:false,error:errorText(error)}));
  });
});
function updateMenu(create=false){
  const {t}=createI18n(locale.uiLocale),title=t('menu.explain');
  if(create)chrome.contextMenus.create({id:'cr-explain',title,contexts:['selection']});
  else chrome.contextMenus.update('cr-explain',{title});
  void chrome.action.setTitle({title:t('menu.manage')});
}
if(chrome.contextMenus)void initialize.then(()=>chrome.contextMenus.removeAll(()=>updateMenu(true)));
chrome.contextMenus?.onClicked.addListener(async(info,tab)=>{
  if(info.menuItemId==='cr-explain'&&tab?.id){
    try{const policy=await reading.ensure(tab.id);if(policy.enabled)await chrome.tabs.sendMessage(tab.id,{type:'CR_EXPLAIN_SELECTION',text:info.selectionText});}
    catch{await chrome.runtime.openOptionsPage();}
  }
});
chrome.commands.onCommand.addListener(async command=>{
  if(command==='explain-selection'){
    const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
    if(tab?.id){try{const policy=await reading.ensure(tab.id);if(policy.enabled)await chrome.tabs.sendMessage(tab.id,{type:'CR_EXPLAIN_SELECTION'});}catch{}}
  }
});
const initializeReading=()=>{void initialize.then(()=>reading.initialize()).catch(()=>{});};
chrome.runtime.onInstalled.addListener(initializeReading);
chrome.runtime.onStartup.addListener(initializeReading);

async function notifySites(message){
  const tabs=await chrome.tabs.query({url:['http://*/*','https://*/*']});
  await Promise.allSettled(tabs.map(tab=>chrome.tabs.sendMessage(tab.id,message)));
}
chrome.storage.onChanged.addListener((changes,area)=>{
  if(area!=='local')return;
  if(changes.settings&&locale){
    const next=readingLocale({...DEFAULTS,...changes.settings.newValue});
    const changed=next.uiLocale!==locale.uiLocale;
    if(changed||next.targetLanguage!==locale.targetLanguage){
      locale=next;
      const message={type:'CR_LOCALE_CHANGED',...locale};
      if(changed){updateMenu();void notifySites(message);}
      chrome.runtime.sendMessage(message).catch(()=>{});
    }
  }
  if(changes.appearance){
    const appearance=['light','dark'].includes(changes.appearance.newValue)?changes.appearance.newValue:'system';
    void notifySites({type:'CR_APPEARANCE_CHANGED',appearance});
  }
});

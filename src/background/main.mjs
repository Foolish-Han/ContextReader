import {errorText,digest,isZoteroSourceUrl} from '../shared/core.mjs';
import {createRepository,indexedAdapter} from '../shared/store.mjs';
import {createBrowserOAuth,OAUTH_CALLBACK} from './oauth.mjs';
import {createReadingController} from './reading.mjs';
import {createGoogleDrive} from './google-drive.mjs';
import {createCloudSync} from './cloud-sync.mjs';
import {createLocalSync} from './local-sync.mjs';
import {createEngine} from './engine.mjs';

const reading=createReadingController(chrome);
const repository=createRepository(indexedAdapter());
const retainWorker=()=>{const timer=setInterval(()=>chrome.runtime.getPlatformInfo().catch(()=>{}),20000);return ()=>clearInterval(timer);};
const privateUi=sender=>sender.url?.startsWith(chrome.runtime.getURL(''));
const initialize=Promise.all([
  chrome.storage.local.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'}),
  chrome.storage.session.setAccessLevel({accessLevel:'TRUSTED_CONTEXTS'}),
]);

const oauth=createBrowserOAuth({chrome});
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

const engine=createEngine({
  repository,
  settingsStore:{
    get:async()=>(await chrome.storage.local.get('settings')).settings||{},
    set:async cfg=>chrome.storage.local.set({settings:cfg}),
  },
  apiKeyStore:{
    get:async()=>(await chrome.storage.session.get('apiKey')).apiKey||(await chrome.storage.local.get('apiKey')).apiKey||'',
    set:async(value,{remember})=>{
      if(remember){await chrome.storage.local.set({apiKey:value});await chrome.storage.session.remove('apiKey');}
      else{await chrome.storage.session.set({apiKey:value});await chrome.storage.local.remove('apiKey');}
    },
    demoteToSession:async()=>{
      const value=(await chrome.storage.local.get('apiKey')).apiKey||'';
      await chrome.storage.local.remove('apiKey');
      if(value)await chrome.storage.session.set({apiKey:value});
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
  oauth,
  oauthAttemptStore:{
    get:async()=>(await chrome.storage.session.get('oauthAttemptId')).oauthAttemptId||'',
    set:async id=>chrome.storage.session.set({oauthAttemptId:id}),
    clear:async()=>chrome.storage.session.remove('oauthAttemptId'),
  },
  cloud,
  localSync,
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
    if(publicPhase&&type==='CR_READING_POLICY')return reading.state(sender.url);
    if(!publicPhase){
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
  return engine.dispatch(type,payload,sender);
}

chrome.runtime.onMessage.addListener((message,sender,respond)=>{
  if(!message?.type?.startsWith('CR_')||['CR_LIBRARY_CHANGED','CR_TASKS_CHANGED','CR_CLOUD_CHANGED'].includes(message.type))return;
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
chrome.contextMenus?.removeAll(()=>{chrome.contextMenus.create({id:'cr-explain',title:'用语境解释所选内容',contexts:['selection']});});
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

chrome.storage.onChanged.addListener((changes,area)=>{
  if(area!=='local'||!changes.appearance)return;
  const appearance=['light','dark'].includes(changes.appearance.newValue)?changes.appearance.newValue:'system';
  void chrome.tabs.query({}).then(tabs=>Promise.allSettled(tabs.filter(tab=>/^https?:/.test(tab.url||'')).map(tab=>chrome.tabs.sendMessage(tab.id,{type:'CR_APPEARANCE_CHANGED',appearance}))));
});

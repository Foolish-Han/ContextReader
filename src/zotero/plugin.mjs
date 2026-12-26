import {digest,errorText} from '../shared/core.mjs';
import {createI18n,readingLocale} from '../shared/i18n.mjs';
import {createRepository} from '../shared/store.mjs';
import {createOAuth,OAUTH_CALLBACK} from '../background/oauth.mjs';
import {createOpenRouterAuth} from '../background/openrouter-pkce.mjs';
import {createGoogleDrive} from '../background/google-drive.mjs';
import {createCloudSync} from '../background/cloud-sync.mjs';
import {createEngine} from '../background/engine.mjs';
import {resolveRuntimeApis,createZoteroLibraryAdapter,createZoteroStateStore,createMemorySessionStore} from './runtime.mjs';
import {createZoteroVault} from './vault.mjs';
import {startLoopbackListener,closeAllLoopbacks} from './loopback.mjs';
import {createZoteroGoogleIdentity} from './google-auth.mjs';
import {createZoteroSyncServer} from './sync-server.mjs';
import {createCardHost} from './card-host.mjs';
import {createReaderController} from './reader-controller.mjs';
import {createTabsController} from './tabs.mjs';
import {createUiBridgeHub} from './ui-bridge.mjs';

const CHROME_BASE='chrome://context-reader/content/';
const RESOURCE_BASE='resource://context-reader/';
const messages={
  googleClientId:['Google Desktop Client ID 格式不正确。','Enter a valid Google desktop client ID.'],
};

function randomTokenHex(cryptoObj){
  const bytes=new Uint8Array(24);
  cryptoObj.getRandomValues(bytes);
  return [...bytes].map(b=>b.toString(16).padStart(2,'0')).join('');
}

export function createZoteroPlugin({id,version,rootURI,bundledGoogle={}}){
  let started=false,stopped=false;
  let taskWakeTimer=null,cloudWakeTimer=null,prefPaneID=null;
  let openRouterAuth;
  const menuIDs=[];
  const uiSubscribers=new Set();
  const activeOAuthLoopbacks=new Map();

  let apis,libraryAdapter,stateStore,sessionStore,vault,repository,oauth,googleIdentity,drive,cloud,syncServer,engine,uiBridgeHub,cardHost,readerController,tabsController;
  let cachedConfig={marksEnabled:true,skipReferences:true,googleClientId:bundledGoogle.clientId||'',syncToken:''};
  let cachedAppearance='system';
  let locale,ui;
  const getUi=()=>ui;
  let configQueue=Promise.resolve();

  const getMainWindow=()=>Zotero.getMainWindow?.()||null;

  function broadcastUi(message){
    for(const listener of [...uiSubscribers]){
      try{listener(message);}catch{uiSubscribers.delete(listener);}
    }
  }

  function updateLocale(cfg){
    const next=readingLocale(cfg),previous=locale;
    if(previous?.uiLocale===next.uiLocale&&previous.targetLanguage===next.targetLanguage)return;
    locale=next;
    const changed=previous?.uiLocale!==next.uiLocale;
    if(changed)ui=createI18n(next.uiLocale);
    if(!previous)return;
    broadcastUi({type:'CR_LOCALE_CHANGED',...next});
    if(changed){
      tabsController.updateLocale();
      cardHost.updateLocale();
      readerController.updateLocale();
    }
  }

  function isDark(){
    if(cachedAppearance==='dark')return true;
    if(cachedAppearance==='light')return false;
    try{return !!getMainWindow()?.matchMedia?.('(prefers-color-scheme: dark)')?.matches;}catch{return false;}
  }

  async function loadZoteroConfig(){
    const stored=(await stateStore.get('zoteroConfig')).zoteroConfig||{};
    let changed=false;
    if(!stored.syncToken){stored.syncToken=randomTokenHex(apis.crypto);changed=true;}
    if(stored.marksEnabled===undefined){stored.marksEnabled=true;changed=true;}
    if(stored.skipReferences===undefined){stored.skipReferences=true;changed=true;}
    if(changed)await stateStore.set({zoteroConfig:stored});
    cachedConfig={
      marksEnabled:stored.marksEnabled!==false,
      skipReferences:stored.skipReferences!==false,
      googleClientId:stored.googleClientId||bundledGoogle.clientId||'',
      syncToken:stored.syncToken,
    };
    const app=(await stateStore.get('appearance')).appearance;
    cachedAppearance=['light','dark'].includes(app)?app:'system';
    return cachedConfig;
  }

  function saveZoteroConfig(patch){
    // Settings and token rotation can be submitted by different windows.
    const task=configQueue.then(async()=>{
      const current=(await stateStore.get('zoteroConfig')).zoteroConfig;
      const next={...current,...patch};
      await stateStore.set({zoteroConfig:next});
      cachedConfig={...cachedConfig,...patch,googleClientId:next.googleClientId||bundledGoogle.clientId||''};
      if('marksEnabled' in patch||'skipReferences' in patch)readerController?.rescanAll();
      return {marksEnabled:cachedConfig.marksEnabled,skipReferences:cachedConfig.skipReferences};
    });
    configQueue=task.catch(()=>{});
    return task;
  }

  async function getGoogleDesktopConfig(){
    const secret=(await vault.getGoogleSecret().catch(()=>''))||bundledGoogle.clientSecret||'';
    return {clientId:cachedConfig.googleClientId||'',clientSecret:secret};
  }

  const bridge={
    rpc(type,payload={}){
      const result=engine.dispatch(type,payload,{privateUi:true});
      return type==='CR_READING_LOCALE'?result.then(reading=>({...reading,...locale})):result;
    },
    subscribe:listener=>{
      uiSubscribers.add(listener);
      return ()=>uiSubscribers.delete(listener);
    },
    info:()=>({platform:'zotero',version,id}),
  };

  async function publish(){
    await readerController?.refreshIndex();
    broadcastUi({type:'CR_LIBRARY_CHANGED'});
    broadcastUi({type:'CR_TASKS_CHANGED'});
  }

  function initPreferences(doc){
    const byId=id=>doc.getElementById('cr-pref-'+id);
    const local=byId('local'),summary=byId('summary'),marks=byId('marks-enabled'),refs=byId('skip-refs');
    const set=(el,key,args)=>doc.l10n.setAttributes(el,'context-reader-prefs-'+key,args);
    async function refresh(){
      const [state,cloud]=await Promise.all([bridge.rpc('CR_ZOTERO_STATE'),bridge.rpc('CR_CLOUD_STATE')]);
      marks.checked=state.marksEnabled;
      refs.checked=state.skipReferences;
      if(state.syncServerActive)set(local,'ready',{endpoint:state.syncEndpoint});
      else set(local,'offline');
      set(byId('readers'),'readers',{count:state.readerStats.attachedViews});
      const status=!cloud.enabled?'disconnected':cloud.status==='synced'&&!cloud.pending?'synced':'pending';
      set(summary,'summary',{count:state.readerStats.entries,status});
    }
    const failed=()=>set(summary,'failed');
    byId('open-library').addEventListener('command',()=>tabsController.openLibrary());
    byId('open-settings').addEventListener('command',()=>tabsController.openSettings());
    byId('rescan').addEventListener('command',()=>bridge.rpc('CR_ZOTERO_RESCAN').then(refresh).catch(failed));
    marks.addEventListener('command',()=>bridge.rpc('CR_ZOTERO_CONFIG',{marksEnabled:marks.checked}).catch(failed));
    refs.addEventListener('command',()=>bridge.rpc('CR_ZOTERO_CONFIG',{skipReferences:refs.checked}).catch(failed));
    return refresh().catch(()=>set(local,'failed'));
  }

  function registerMenus(){
    if(!Zotero.MenuManager?.registerMenu)return;
    const menus=[
      {
        menuID:'context-reader-tools',
        pluginID:id,
        target:'main/menubar/tools',
        menus:[
          {
            menuType:'submenu',
            l10nID:'context-reader-menu-root',
            menus:[
              {menuType:'menuitem',l10nID:'context-reader-menu-library',onCommand:()=>void tabsController.openLibrary()},
              {menuType:'menuitem',l10nID:'context-reader-menu-settings',onCommand:()=>void tabsController.openSettings()},
              {menuType:'menuitem',l10nID:'context-reader-menu-toggle',onCommand:()=>void saveZoteroConfig({marksEnabled:!cachedConfig.marksEnabled})},
            ],
          },
        ],
      },
      {
        menuID:'context-reader-reader-view',
        pluginID:id,
        target:'reader/menubar/view',
        menus:[
          {menuType:'menuitem',l10nID:'context-reader-menu-toggle',onCommand:()=>void saveZoteroConfig({marksEnabled:!cachedConfig.marksEnabled})},
          {menuType:'menuitem',l10nID:'context-reader-menu-library',onCommand:()=>void tabsController.openLibrary()},
        ],
      },
    ];
    for(const spec of menus){
      try{
        const reg=Zotero.MenuManager.registerMenu(spec);
        if(reg)menuIDs.push(reg);
      }catch(error){Zotero.logError?.(error);}
    }
  }

  async function startup(){
    if(started)return;
    started=true;
    await Zotero.initializationPromise;
    if(stopped)return;
    apis=resolveRuntimeApis();
    libraryAdapter=createZoteroLibraryAdapter(Zotero.DataDirectory.dir);
    stateStore=createZoteroStateStore(Zotero.DataDirectory.dir);
    sessionStore=createMemorySessionStore();
    vault=createZoteroVault({profileDir:Zotero.Profile.dir});
    repository=createRepository(libraryAdapter);

    await loadZoteroConfig();
    if(stopped)return;

    const callbackPort=Number(new URL(OAUTH_CALLBACK).port)||43821;
    oauth=createOAuth({
      localStorage:stateStore,
      sessionStorage:sessionStore,
      vault:vault.oauthVault,
      fetch:apis.fetch,
      AbortControllerCtor:apis.AbortController,
      AbortSignalCtor:apis.AbortSignal,
      ResponseCtor:apis.Response,
      agentNameHint:'Context Reader for Zotero',
      openAuth:async({id:attemptId,url,onCallback})=>{
        for(const [prevId,prevLb] of [...activeOAuthLoopbacks]){
          try{prevLb.close();}catch{}
          activeOAuthLoopbacks.delete(prevId);
        }
        const loopback=startLoopbackListener({
          port:callbackPort,
          expectedPath:'/auth/callback',
          expectedState:attemptId,
          timeoutMs:600000,
          provider:'chatgpt',getUi,
        });
        activeOAuthLoopbacks.set(attemptId,loopback);
        void loopback.promise.then(res=>{
          activeOAuthLoopbacks.delete(attemptId);
          onCallback(res.url);
        }).catch(()=>{
          activeOAuthLoopbacks.delete(attemptId);
        });
        return {
          tabId:attemptId,
          navigate:async targetUrl=>{Zotero.launchURL(targetUrl);},
        };
      },
      closeAuth:async tabId=>{
        const lb=activeOAuthLoopbacks.get(tabId);
        if(lb){lb.close();activeOAuthLoopbacks.delete(tabId);}
      },
      finishAuth:async tabId=>{
        const lb=activeOAuthLoopbacks.get(tabId);
        if(lb){lb.finishGracefully();activeOAuthLoopbacks.delete(tabId);}
      },
    });

    googleIdentity=createZoteroGoogleIdentity({
      vault,
      getUi,
      getConfig:getGoogleDesktopConfig,
      fetcher:apis.fetch,
      cryptoObj:apis.crypto,
      AbortSignalCtor:apis.AbortSignal,
    });

    drive=createGoogleDrive({
      identity:googleIdentity,
      getClientId:()=>cachedConfig.googleClientId||'',
      fetcher:apis.fetch,
      AbortSignalCtor:apis.AbortSignal,
    });

    cloud=createCloudSync({
      repository,
      storage:stateStore,
      drive,
      getClientId:()=>cachedConfig.googleClientId||'',
      AbortControllerCtor:apis.AbortController,
      notify:async()=>{
        await engine.tasks.reconcile();
        await publish();
        broadcastUi({type:'CR_CLOUD_CHANGED'});
      },
      setWake:async needed=>{
        if(cloudWakeTimer){apis.clearInterval(cloudWakeTimer);cloudWakeTimer=null;}
        if(needed&&!stopped)cloudWakeTimer=apis.setInterval(()=>void cloud.sync().catch(()=>{}),60000);
      },
    });

    syncServer=createZoteroSyncServer({
      repository,
      getToken:async()=>cachedConfig.syncToken,
      onMerged:async()=>{
        await engine.tasks.reconcile();
        await publish();
        broadcastUi({type:'CR_CLOUD_CHANGED'});
      },
    });
    syncServer.start({allowFallback:true});

    uiBridgeHub=createUiBridgeHub({bridge});

    tabsController=createTabsController({
      getMainWindow,
      getUi,
      uiBridgeHub,
      baseUiUri:RESOURCE_BASE,
    });

    cardHost=createCardHost({
      getMainWindow,
      getUi,
      getReadingLocale:()=>locale,
      bridge,
      uiBridgeHub,
      isDark,
      getCardUrl:()=>RESOURCE_BASE+'card.html',
    });

    openRouterAuth=createOpenRouterAuth({
      sessionStorage:sessionStore,cryptoObj:apis.crypto,fetcher:apis.fetch,
      AbortSignalCtor:apis.AbortSignal,AbortControllerCtor:apis.AbortController,
      startLoopbackListener:options=>startLoopbackListener({...options,provider:'openrouter',getUi}),
      launchURL:url=>Zotero.launchURL(url),
    });
    engine=createEngine({
      repository,
      settingsStore:{
        get:async()=>(await stateStore.get('settings')).settings||{},
        set:async cfg=>{
          await stateStore.set({settings:cfg});
          if(!stopped)updateLocale(cfg);
        },
      },
      apiKeyStore:{
        get:async()=>(await sessionStore.get('apiKey')).apiKey||(await vault.getApiKey().catch(()=>''))||'',
        set:async(value,{remember})=>{
          if(remember){await vault.setApiKey(value);await sessionStore.remove('apiKey');}
          else{await vault.clearApiKey();await sessionStore.set({apiKey:value});}
        },
        demoteToSession:async()=>{
          const saved=await vault.getApiKey();
          await vault.clearApiKey();
          if(saved)await sessionStore.set({apiKey:saved});
        },
        clear:async()=>{await vault.clearApiKey();await sessionStore.remove('apiKey');},
        ensureReference:async key=>{
          const fp=await digest('context-reader-key-reference:'+key);
          const refs=(await stateStore.get('apiKeyReferences')).apiKeyReferences||{};
          const refId=refs[fp]||apis.crypto.randomUUID();
          refs[fp]=refId;
          await stateStore.set({apiKeyReferences:refs});
          return refId;
        },
        referenceFor:async key=>{
          const refs=(await stateStore.get('apiKeyReferences')).apiKeyReferences||{};
          return refs[await digest('context-reader-key-reference:'+key)]||'';
        },
      },
      oauth,openRouterAuth,
      oauthAttemptStore:{
        get:async()=>(await sessionStore.get('oauthAttemptId')).oauthAttemptId||'',
        set:async val=>sessionStore.set({oauthAttemptId:val}),
        clear:async()=>sessionStore.remove('oauthAttemptId'),
      },
      cloud,
      readingStore:{
        get:async()=>(await stateStore.get('readingPreferences')).readingPreferences,
        set:async value=>stateStore.set({readingPreferences:value}),
      },
      appearanceStore:{
        get:async()=>cachedAppearance,
        set:async value=>{
          cachedAppearance=value;
          await stateStore.set({appearance:value});
          cardHost.updateTheme();
          broadcastUi({type:'CR_APPEARANCE_CHANGED',appearance:value});
        },
      },
      publish,
      setTaskWake:async needed=>{
        if(taskWakeTimer){apis.clearInterval(taskWakeTimer);taskWakeTimer=null;}
        if(needed&&!stopped)taskWakeTimer=apis.setInterval(()=>void engine.tasks.initialize().then(()=>engine.tasks.wake()),60000);
      },
      openLibrary:payload=>tabsController.openLibrary(payload),
      openSettings:payload=>tabsController.openSettings(payload),
      openSource:payload=>readerController.openSource(payload?.url),
      fetcher:apis.fetch,
      AbortControllerCtor:apis.AbortController,
      AbortSignalCtor:apis.AbortSignal,
      platformInfo:()=>({platform:'zotero',version,id}),
      isPrivateSender:()=>true,
      extraDispatch:async(type,payload,_sender,{publicPhase})=>{
        if(publicPhase)return undefined;
        if(type==='CR_ZOTERO_RESCAN'){
          await readerController.refreshIndex();
          readerController.rescanAll();
          return readerController.stats();
        }
        if(type==='CR_ZOTERO_STATE'){
          const gCfg=await getGoogleDesktopConfig();
          return {
            marksEnabled:cachedConfig.marksEnabled,
            skipReferences:cachedConfig.skipReferences,
            googleClientId:gCfg.clientId,
            hasGoogleSecret:!!gCfg.clientSecret,
            syncServerActive:syncServer.active,
            syncEndpoint:syncServer.endpoint,
            syncToken:cachedConfig.syncToken,
            readerStats:readerController.stats(),
          };
        }
        if(type==='CR_ZOTERO_CONFIG'){
          const patch={};
          if(typeof payload.marksEnabled==='boolean')patch.marksEnabled=payload.marksEnabled;
          if(typeof payload.skipReferences==='boolean')patch.skipReferences=payload.skipReferences;
          return saveZoteroConfig(patch);
        }
        if(type==='CR_ZOTERO_GOOGLE_CONFIG'){
          const clientId=String(payload.clientId||'').trim();
          if(clientId&&!/^\d+-[\w-]+\.apps\.googleusercontent\.com$/.test(clientId)){
            throw new Error(ui.t('googleClientId',undefined,messages));
          }
          const changedClient=clientId!==cachedConfig.googleClientId;
          await saveZoteroConfig({googleClientId:clientId});
          if(payload.clientSecret)await vault.setGoogleSecret(String(payload.clientSecret).trim());
          if(changedClient)await googleIdentity.clearAllCachedAuthTokens().catch(()=>{});
          broadcastUi({type:'CR_CLOUD_CHANGED'});
          return {saved:true};
        }
        if(type==='CR_ZOTERO_ROTATE_TOKEN'){
          const token=randomTokenHex(apis.crypto);
          await saveZoteroConfig({syncToken:token});
          broadcastUi({type:'CR_CLOUD_CHANGED'});
          return {syncToken:token};
        }
        return undefined;
      },
    });

    updateLocale(await engine.settings());
    if(stopped)return;
    readerController=createReaderController({
      pluginID:id,
      getUi,
      engine,
      cardHost,
      getMainWindow,
      getConfig:()=>cachedConfig,
      toggleMarksGlobal:async()=>{await saveZoteroConfig({marksEnabled:!cachedConfig.marksEnabled});},
    });

    repository.onKnowledgeChange(()=>cloud.schedule());
    await engine.tasks.initialize().catch(()=>{});
    if(stopped)return;
    await cloud.initialize().catch(()=>{});
    if(stopped)return;

    registerMenus();
    try{
      if(Zotero.PreferencePanes?.register){
        prefPaneID=await Zotero.PreferencePanes.register({
          pluginID:id,
          src:CHROME_BASE+'prefs.xhtml',
          label:await new Localization(['context-reader.ftl']).formatValue('context-reader-name'),
          image:CHROME_BASE+'icons/context-reader.svg',
        });
      }
    }catch(error){Zotero.logError?.(error);}

    if(stopped){
      if(prefPaneID)Zotero.PreferencePanes.unregister(prefPaneID);
      return;
    }
    readerController.start();

    Zotero.ContextReader={
      version,
      id,
      rpc:bridge.rpc,
      initPreferences,
      openLibrary:payload=>tabsController.openLibrary(payload),
      openSettings:payload=>tabsController.openSettings(payload),
      openSource:url=>readerController.openSource(url),
      syncReaders:()=>readerController.syncAttachedReaders(),
      rescan:()=>readerController.rescanAll(),
      readerStats:()=>readerController.stats(),
      cardHost,
      readerController,
      syncServer,
      vault,
      repository,
    };
  }

  function onMainWindowLoad(win){
    try{win?.MozXULElement?.insertFTLIfNeeded?.('context-reader.ftl');}catch{}
    readerController?.syncAttachedReaders();
  }

  function onMainWindowUnload(win){
    readerController?.unloadWindow(win);
    tabsController?.unloadWindow(win);
    try{win?.document?.querySelector?.('[href="context-reader.ftl"]')?.remove();}catch{}
    if(cardHost?.hostElement?.ownerDocument===win?.document)cardHost.close();
  }

  function shutdown(){
    stopped=true;
    openRouterAuth?.cancel();
    apis?.dispose();
    repository?.onKnowledgeChange(()=>{});
    if(taskWakeTimer){try{apis?.clearInterval(taskWakeTimer);}catch{}taskWakeTimer=null;}
    if(cloudWakeTimer){try{apis?.clearInterval(cloudWakeTimer);}catch{}cloudWakeTimer=null;}
    for(const lb of activeOAuthLoopbacks.values()){try{lb.close();}catch{}}
    activeOAuthLoopbacks.clear();
    try{closeAllLoopbacks();}catch{}
    try{readerController?.stop();}catch{}
    try{cardHost?.close();}catch{}
    try{tabsController?.closeAll();}catch{}
    try{uiBridgeHub?.destroy();}catch{}
    try{syncServer?.stop();}catch{}
    for(const menuID of menuIDs){try{Zotero.MenuManager?.unregisterMenu(menuID);}catch{}}
    menuIDs.length=0;
    if(prefPaneID){try{Zotero.PreferencePanes?.unregister(prefPaneID);}catch{}prefPaneID=null;}
    for(const win of (Zotero.getMainWindows?.()||[]))onMainWindowUnload(win);
    uiSubscribers.clear();
    try{delete Zotero.ContextReader;}catch{}
  }

  return {startup,shutdown,onMainWindowLoad,onMainWindowUnload};
}

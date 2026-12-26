import {
  DEFAULTS,sanitizeRequest,contextKey,providerIdentity,errorText,isLoopbackEndpoint,
  passageCandidateRequest,safeUrl,canonicalizeSourceUrl,
} from '../shared/core.mjs';
import {languagePair} from '../shared/languages.mjs';
import {readingPreferences} from '../shared/marks.mjs';
import {termIdentity} from '../shared/lexical-identity.mjs';
import {infer,listOAuthModels,checkConnection} from './provider.mjs';
import {OPENROUTER,providerSettings,modelEndpoint} from '../shared/providers.mjs';
import {createTaskQueue} from './tasks.mjs';

const pageUrls=urls=>Array.isArray(urls)?urls.slice(0,100).filter(url=>typeof url==='string').map(canonicalizeSourceUrl).filter(Boolean):[];
const cardTask=task=>{if(!task)return null;const {mode,model,...state}=task;return state;};

// Shared platform-agnostic RPC engine used identically by Chrome and Zotero.
export function createEngine({
  repository,
  settingsStore,
  apiKeyStore,
  oauth,
  oauthAttemptStore,
  openRouterAuth,
  cloud,
  localSync,
  appearanceStore,
  readingStore,
  publish=async()=>{},
  retainWorker=()=>()=>{},
  setTaskWake=async()=>{},
  openLibrary=async()=>true,
  openSettings=async()=>true,
  openSource=async()=>false,
  openGoogleSetup=async()=>true,
  fetcher=(...args)=>globalThis.fetch(...args),
  AbortControllerCtor=globalThis.AbortController,
  AbortSignalCtor=globalThis.AbortSignal,
  platformInfo=()=>({platform:'chrome',version:'',id:''}),
  isPrivateSender=()=>true,
  extraDispatch=null,
}={}){
  const oauthControllers=new Set();

  const settings=async()=>providerSettings(await settingsStore.get());
  const connectionError=message=>Object.assign(new Error(message),{code:'connection'});
  let writes=Promise.resolve(),revision=0;
  const checks=new Map();
  function updateSettings(change){
    const job=writes.then(async()=>{
      const previous=await settings(),cfg=await change(previous);
      if(previous.mode==='oauth'&&cfg.mode!=='oauth')stopOAuthRequests();
      await settingsStore.set(cfg);
      revision++;
      return cfg;
    });
    writes=job.catch(()=>{});
    return job;
  }

  async function boundKey(cfg){
    const endpoint=modelEndpoint(cfg.baseUrl);
    if(new URL(endpoint).origin!==cfg.apiKeyOrigin){
      if(isLoopbackEndpoint(endpoint))return '';
      throw connectionError('服务地址已变更，请重新填写该服务的 API Key。');
    }
    const key=await apiKeyStore.get();
    if(!key)throw connectionError('此任务需要原 API Key。请到连接设置中恢复。');
    if(!cfg.apiKeyId||await apiKeyStore.referenceFor(key)!==cfg.apiKeyId)throw connectionError('密钥与此任务的连接不一致，请重新保存原连接。');
    return key;
  }

  function connection(previous,payload){
    const cfg=providerSettings({...previous,...payload,apiKeyOrigin:previous.apiKeyOrigin,apiKeyId:previous.apiKeyId,oauthProfileId:previous.oauthProfileId});
    if(cfg.mode==='api')cfg.baseUrl=modelEndpoint(cfg.baseUrl);
    return cfg;
  }
  function suppliedKey(payload){
    const key=payload.apiKey?.trim()||'';
    if(key.length>2000||/[\r\n]/.test(key))throw connectionError('API Key 格式不正确。');
    return key;
  }
  async function saveConnection(payload,{routerRevision}={}){
    await updateSettings(async previous=>{
      const router=routerRevision!==undefined;
      if(router&&routerRevision!==revision)throw connectionError('设置已变更，请重新授权。');
      const cfg=connection(previous,payload);
      if(cfg.mode==='api'&&!cfg.model&&!router)throw new Error('请填写模型名称。');
      const key=cfg.mode==='api'?suppliedKey(payload):'';
      if(key){
        cfg.apiKeyId=await apiKeyStore.ensureReference(key);
        cfg.apiKeyOrigin=new URL(cfg.baseUrl).origin;
        await apiKeyStore.set(key,{remember:cfg.rememberKey});
      }else if(cfg.mode==='api'&&cfg.apiKeyOrigin===new URL(cfg.baseUrl).origin&&cfg.rememberKey!==previous.rememberKey){
        if(cfg.rememberKey)await apiKeyStore.set(await boundKey(cfg),{remember:true});
        else await apiKeyStore.demoteToSession();
      }else cfg.rememberKey=previous.rememberKey;
      return cfg;
    });
    await tasks.connectionChanged();
    return {saved:true};
  }
  async function probe(payload){
    const cfg=connection(await settings(),payload),oauthMode=cfg.mode==='oauth';
    const id=payload.checkId,controller=new AbortControllerCtor();
    if(id)checks.set(id,controller);
    const signal=AbortSignalCtor.any([controller.signal,AbortSignalCtor.timeout(20000)]);
    try{
      const state=oauthMode?await oauth.state():{};
      if(oauthMode&&!state.session.sharing)throw connectionError('请先通过 Continue with ChatGPT 登录并授权使用订阅额度。');
      const key=oauthMode?(await authorize(cfg,signal)).accessToken:suppliedKey(payload)||await boundKey(cfg);
      return {...state,...await checkConnection(cfg,key,{signal,fetcher})};
    }finally{if(id)checks.delete(id);}
  }

  async function authorize(cfg,signal){
    try{return await oauth.access(cfg.oauthProfileId,{signal});}
    catch(error){throw Object.assign(error,{code:'connection'});}
  }

  async function languageInfer(cfg,key,task,payload,options={}){
    const controller=new AbortControllerCtor();
    if(cfg.mode==='oauth')oauthControllers.add(controller);
    try{
      return await infer(cfg,key,task,payload,{
        ...options,
        fetcher,AbortControllerCtor,
        signal:AbortSignalCtor.any([AbortSignalCtor.timeout(120000),controller.signal,...(options.signal?[options.signal]:[])]),
        authorize:()=>key,
      });
    }finally{oauthControllers.delete(controller);}
  }

  function stopOAuthRequests(){for(const controller of oauthControllers)controller.abort();}

  async function saveOAuthSelection(session,models=[],activate=false){
    const saved=await updateSettings(cfg=>{
      if(activate)cfg.mode='oauth';
      cfg.oauthProfileId=session.profileId||'';
      if(models.length){
        if(!models.some(m=>m.slug===cfg.oauthModel))cfg.oauthModel=models.some(m=>m.slug===DEFAULTS.oauthModel)?DEFAULTS.oauthModel:'';
        if(!models.some(m=>m.slug===cfg.oauthLearnModel))cfg.oauthLearnModel='';
      }
      return cfg;
    });
    await tasks.connectionChanged();
    return saved;
  }

  async function oauthModels(cfg){
    return listOAuthModels(()=>authorize(cfg),{signal:AbortSignalCtor.timeout(20000),fetcher});
  }

  const tasks=createTaskQueue({
    repository,
    getSettings:settings,
    retainWorker,
    publish,
    getCredential:(cfg,{signal})=>cfg.mode==='oauth'?authorize(cfg,signal):boundKey(cfg),
    runInference:languageInfer,
    setWake:setTaskWake,
  });

  async function commitCandidate(result,request,hash,provider){
    const saved=await repository.saveTerm({...result.expression,meaning:result.meaning,note:result.explanation,uncertainty:result.uncertainty},request,hash,provider);
    if(saved.created)await tasks.enrich(saved.entry.id);
    await publish();
    return {kind:'term',...(await repository.get(saved.entry.id,hash)),cached:false};
  }

  async function loadCard({mode,entryId,snippetId,request,savedOnly}){
    const req=request?sanitizeRequest(request):null,id=(typeof entryId==='string'?entryId.slice(0,80):'')||req?.entryId;
    if(req?.kind==='term'&&id)req.entryId=id;
    if(mode==='passage'&&snippetId){
      const [receipt,data]=await Promise.all([savedOnly!==true&&req?.kind==='passage'?tasks.lookup(req,{pendingOnly:true,contextId:snippetId}):null,repository.getSnippet(snippetId)]);
      return {task:cardTask(receipt?.task),data};
    }
    const config=req&&await tasks.requestConfig(req);
    const hash=req?await contextKey(req,providerIdentity(config)):'';
    const receipt=req&&!(savedOnly===true&&mode==='known')?await tasks.lookup(req,{hash,config}):null;
    const task=cardTask(receipt?.task);
    const data=receipt?.data||task?.data||((mode==='known'||id)?await repository.get(id,hash,req):null);
    if(mode!=='known'||!data?.entry)return {task,data};
    const echo=await repository.readingEcho(data.entry.id,req?.source?.url,data.current?.id);
    return {task,data,echo};
  }

  async function dispatch(type,payload={},sender={}){
    if(type==='CR_GET_INDEX')return repository.index(await settings());
    if(type==='CR_PAGE_PASSAGES')return repository.passageIndex(safeUrl(payload.url||sender.url),{
      extraUrls:pageUrls(payload.urls),includeOrigin:payload.includeOrigin===true,targetLanguage:(await settings()).targetLanguage,
    });
    if(type==='CR_GET_PASSAGE')return repository.getSnippet(payload.id);
    if(type==='CR_GET_ENTRY'){
      const req=payload.request?sanitizeRequest({...payload.request,entryId:payload.id}):null;
      return repository.get(payload.id,req?await contextKey(req,providerIdentity(await tasks.requestConfig(req))):'',req);
    }
    if(type==='CR_CARD_LOAD')return loadCard(payload);
    if(type==='CR_PAGE_TASKS')return tasks.pageTasks(safeUrl(payload.url||sender.url),pageUrls(payload.urls));
    if(type==='CR_TASK_ANCHORS')return tasks.observeAnchors(safeUrl(payload.url||sender.url),payload.found,pageUrls(payload.urls));
    if(type==='CR_APPEARANCE'){const value=await appearanceStore.get();return ['light','dark'].includes(value)?value:'system';}
    if(type==='CR_READING_LOCALE'){
      const [cfg,value]=await Promise.all([settings(),readingStore.get()]);
      const {dimRepeats,...reading}=readingPreferences(value);
      const {targetLanguage,nativeLanguage,uiLocale}=cfg;
      return {targetLanguage,uiLocale,...(targetLanguage==='auto'?{nativeLanguage}:{}),...reading,...(isPrivateSender(sender)?{dimRepeats}:{})};
    }
    if(type==='CR_PLATFORM_INFO')return platformInfo();
    if(extraDispatch){
      const publicResult=await extraDispatch(type,payload,sender,{publicPhase:true});
      if(publicResult!==undefined)return publicResult;
    }
    if(!isPrivateSender(sender))throw new Error('此操作只允许从扩展界面发起。');
    if(type==='CR_SET_APPEARANCE'){const value=['light','dark','system'].includes(payload.appearance)?payload.appearance:'system';await appearanceStore.set(value);return value;}
    if(type==='CR_CLOUD_STATE')return cloud.state();
    if(type==='CR_CLOUD_CONNECT')return cloud.connect();
    if(type==='CR_CLOUD_SYNC')return cloud.sync({manual:true});
    if(type==='CR_CLOUD_DISCONNECT')return cloud.disconnect();
    if(type==='CR_OPEN_GOOGLE_SETUP')return openGoogleSetup();
    if(type==='CR_LOCAL_SYNC_STATE')return localSync?localSync.state():{supported:false};
    if(type==='CR_LOCAL_SYNC_CONFIGURE'){if(!localSync)throw new Error('当前环境不支持本机联动同步。');return localSync.configure(payload);}
    if(type==='CR_LOCAL_SYNC_NOW'){if(!localSync)throw new Error('当前环境不支持本机联动同步。');return localSync.sync({manual:true});}
    if(type==='CR_LOCAL_SYNC_DISCONNECT'){if(!localSync)throw new Error('当前环境不支持本机联动同步。');return localSync.disconnect();}
    if(type==='CR_SUBMIT'||type==='CR_EXPLAIN')return tasks.submit(payload);
    if(type==='CR_REGENERATE'){
      if(payload.request)return tasks.regenerate(payload);
      const data=await repository.get(payload.entryId);const context=data?.contexts.find(c=>c.id===payload.contextId)||data?.contexts[0];
      if(!context)throw new Error('还没有可用原文，请回到文章划选后重新生成。');
      return tasks.regenerate({contextId:context.id,request:{kind:'term',...context,entryId:data.entry.id}});
    }
    if(type==='CR_TASK_LOOKUP')return tasks.lookup(payload);
    if(type==='CR_TASK_GET')return tasks.get(payload.id);
    if(type==='CR_TASK_LIST')return tasks.list();
    if(type==='CR_TASK_RETRY')return tasks.retry(payload.id);
    if(type==='CR_TASK_CANCEL')return tasks.cancel(payload.id);
    if(type==='CR_COMMIT')return tasks.confirm(payload.id,!!payload.original);
    if(type==='CR_GET_SETTINGS'){const cfg=await settings();return {...cfg,hasApiKey:!!await apiKeyStore.get()};}
    if(type==='CR_SAVE_SETTINGS')return saveConnection(payload);
    if(type==='CR_SAVE_LANGUAGES'){
      const {nativeLanguage,targetLanguage,uiLocale}=payload;
      let refresh;
      await updateSettings(cfg=>{
        const next=providerSettings({...cfg,nativeLanguage,targetLanguage,uiLocale});
        refresh=next.targetLanguage!==cfg.targetLanguage||next.targetLanguage==='auto'&&next.nativeLanguage!==cfg.nativeLanguage;
        return next;
      });
      if(refresh)await publish();
      return {saved:true};
    }
    if(type==='CR_FORGET_KEY'){
      openRouterAuth?.cancel();
      await updateSettings(async cfg=>{
        await apiKeyStore.clear();
        return {...cfg,apiKeyId:'',apiKeyOrigin:'',rememberKey:false};
      });
      if((await oauth.lastResult()).provider==='openrouter')await oauth.results.clear();
      await tasks.connectionChanged();
      return true;
    }
    if(type==='CR_OAUTH_LAST_RESULT')return oauth.lastResult();
    if(type==='CR_OPENROUTER_START'){
      const routerRevision=revision;
      const previous=await settings();
      const same=previous.baseUrl===OPENROUTER.baseUrl;
      return openRouterAuth.signIn({results:oauth.results,save:key=>saveConnection({
        mode:'api',preset:OPENROUTER.id,baseUrl:OPENROUTER.baseUrl,protocol:OPENROUTER.protocol,
        model:same?previous.model:'',learnModel:same?previous.learnModel:'',
        apiKey:key,rememberKey:payload.rememberKey===true,
      },{routerRevision})});
    }
    if(type==='CR_OPENROUTER_CANCEL'){openRouterAuth.cancel();return true;}
    if(type==='CR_OAUTH_STATE')return {...await oauth.state(),pendingAttemptId:(await oauthAttemptStore.get())||''};
    if(type==='CR_OAUTH_START'){
      await tasks.connectionChanged({oauthOnly:true,force:true});stopOAuthRequests();
      const result=await oauth.begin({profileId:payload.profileId||'',reconsent:!!payload.reconsent});
      await oauthAttemptStore.set(result.attemptId);
      return {attemptId:result.attemptId};
    }
    if(type==='CR_OAUTH_POLL'){
      const pending=await oauthAttemptStore.get(),id=String(payload.attemptId||pending||'');
      if(!pending||pending!==id)return {status:'expired'};
      const cfg=await settings();
      const result=await oauth.poll(id);
      if(result.status==='complete'){
        const next={...cfg,oauthProfileId:result.session.profileId};let models=[],catalogError='';
        if(result.session.sharing)try{models=await oauthModels(next);}catch(error){catalogError=errorText(error);}
        if(await oauthAttemptStore.get()!==id)return {status:'cancelled'};
        const saved=await saveOAuthSelection(result.session,models,true);
        await oauthAttemptStore.clear();
        return {...result,models,settings:saved,catalogError};
      }
      if(result.status!=='pending'&&await oauthAttemptStore.get()===id)await oauthAttemptStore.clear();
      return result;
    }
    if(type==='CR_OAUTH_CANCEL'){
      const id=String(payload.attemptId||'');
      const result=await oauth.cancel(id);
      if(await oauthAttemptStore.get()===id)await oauthAttemptStore.clear();
      return result;
    }
    if(type==='CR_OAUTH_SELECT'){
      await tasks.connectionChanged({oauthOnly:true,force:true});stopOAuthRequests();
      const cfg=await settings(),result=await oauth.select(payload.profileId);
      await oauthAttemptStore.clear();
      const next={...cfg,oauthProfileId:result.session.profileId};let models=[],catalogError='';
      if(result.session.sharing)try{models=await oauthModels(next);}catch(error){catalogError=errorText(error);}
      const saved=await saveOAuthSelection(result.session,models);
      return {...result,models,settings:saved,catalogError};
    }
    if(type==='CR_OAUTH_LOGOUT'){
      await tasks.connectionChanged({oauthOnly:true,force:true});stopOAuthRequests();
      const cfg=await settings();
      await oauthAttemptStore.clear();
      try{return await oauth.disconnect(cfg.oauthProfileId);}
      finally{await updateSettings(current=>({...current,oauthModel:'',oauthLearnModel:''}));}
    }
    if(type==='CR_OAUTH_MODELS')return oauthModels(await settings());
    if(type==='CR_CHECK_CONNECTION')return probe(payload);
    if(type==='CR_CANCEL_CHECK'){checks.get(payload.checkId)?.abort();return true;}
    if(type==='CR_SNAPSHOT')return repository.entrySnapshot();
    if(type==='CR_EXPORT')return {format:'context-reader',exportedAt:new Date().toISOString(),...await repository.snapshot()};
    if(type==='CR_IMPORT'){const r=await repository.import(payload);await publish();return r;}
    if(type==='CR_IMPORT_SEEDS'){
      const {nativeLanguage}=await settings();
      const result=await repository.importSeeds({...payload,nativeLanguage});
      if(result.added||result.filled)await publish();
      return result;
    }
    if(type==='CR_SET_READING_PREFERENCES'){
      const value=readingPreferences(payload);
      await readingStore.set(value);await publish();return value;
    }
    if(type==='CR_SET_STAGE'){const r=await repository.setStage(payload.id,payload.stage);await publish();return r.stage;}
    if(type==='CR_RECORD_REVISIT')return repository.recordRevisit(payload.id,payload);
    if(type==='CR_PAUSE'){const r=await repository.pause(payload.id,payload.paused);await publish();return r;}
    if(type==='CR_EDIT'){const r=await repository.edit(payload.id,payload);await publish();return r;}
    if(type==='CR_DELETE_ENTRY'){const r=await repository.deleteEntry(payload.id);await tasks.reconcile();await publish();return r;}
    if(type==='CR_DELETE_CONTEXT'){const r=await repository.deleteContext(payload.id);await publish();return r;}
    if(type==='CR_DELETE_SNIPPET'){const r=await repository.deleteSnippet(payload.id);await tasks.reconcile();await publish();return r;}
    if(type==='CR_ENRICH')return tasks.enrich(payload.id);
    if(type==='CR_SAVE_CANDIDATE'){
      const {snippet}=(await repository.getSnippet(payload.snippetId))||{},candidate=snippet?.candidates[payload.index];
      if(!candidate)throw new Error('候选表达已不存在。');
      const request=passageCandidateRequest(snippet,candidate);
      if(!request)throw new Error('这条候选无法在所选句段中定位。请回原文划选要收录的那一处。');
      // A candidate keeps the originating passage's pair, not today's preference.
      const hash=await contextKey(request,providerIdentity({...await settings(),...languagePair(request)}));
      return commitCandidate({expression:termIdentity(candidate,request.selected,request),meaning:candidate.meaning,explanation:candidate.note,uncertainty:snippet.uncertainty},request,hash,snippet.provider);
    }
    if(type==='CR_OPEN_LIBRARY')return openLibrary(payload);
    if(type==='CR_OPEN_SETTINGS')return openSettings(payload);
    if(type==='CR_OPEN_SOURCE')return openSource(payload);
    if(extraDispatch){
      const privateResult=await extraDispatch(type,payload,sender,{publicPhase:false});
      if(privateResult!==undefined)return privateResult;
    }
    throw new Error('不支持的操作。');
  }

  return {dispatch,tasks,settings,stopOAuthRequests};
}

import {
  DEFAULTS,sanitizeRequest,contextKey,providerIdentity,errorText,validateEndpoint,
  passageCandidateRequest,safeUrl,digest,canonicalizeSourceUrl,
} from '../shared/core.mjs';
import {termIdentity} from '../shared/lexical-identity.mjs';
import {infer,listOAuthModels} from './provider.mjs';
import {createTaskQueue,connectionIdentity,taskConfig} from './tasks.mjs';

const pageUrls=urls=>Array.isArray(urls)?urls.slice(0,100).filter(url=>typeof url==='string').map(canonicalizeSourceUrl).filter(Boolean):[];
const cardTask=task=>{if(!task)return null;const {mode,model,...state}=task;return state;};

// Shared platform-agnostic RPC engine used identically by Chrome and Zotero.
export function createEngine({
  repository,
  settingsStore,
  apiKeyStore,
  oauth,
  oauthAttemptStore,
  cloud,
  localSync,
  appearanceStore,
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

  async function settings(){
    const cfg={...DEFAULTS,...(await settingsStore.get())};
    if(cfg.mode==='codex')cfg.mode='oauth';
    delete cfg.oauthUrl;
    return cfg;
  }

  async function authorize(cfg,signal){
    try{return await oauth.access(cfg.oauthProfileId,{signal});}
    catch(error){throw Object.assign(error,{code:'connection'});}
  }

  async function languageInfer(cfg,key,task,payload,options={}){
    const controller=new AbortControllerCtor();
    if(cfg.mode==='oauth')oauthControllers.add(controller);
    try{
      return await infer({...cfg,model:cfg.mode==='oauth'?cfg.oauthModel:cfg.model},key,task,payload,{
        ...options,
        fetcher,
        signal:AbortSignalCtor.any([AbortSignalCtor.timeout(120000),controller.signal,...(options.signal?[options.signal]:[])]),
        authorize:()=>key&&typeof key==='object'?Promise.resolve(key):authorize(cfg),
      });
    }finally{oauthControllers.delete(controller);}
  }

  function stopOAuthRequests(){for(const controller of oauthControllers)controller.abort();}

  async function saveOAuthSelection(session,models=[],activate=false){
    const cfg=await settings();
    if(activate)cfg.mode='oauth';
    cfg.oauthProfileId=session.profileId||'';
    cfg.oauthModel=models.some(m=>m.slug===cfg.oauthModel)?cfg.oauthModel:models.some(m=>m.slug===DEFAULTS.oauthModel)?DEFAULTS.oauthModel:'';
    await settingsStore.set(cfg);
    return cfg;
  }

  async function oauthModels(cfg){
    return listOAuthModels(()=>authorize(cfg),{signal:AbortSignalCtor.timeout(20000),fetcher});
  }

  async function requestHash(request){
    return contextKey(request,providerIdentity(await settings()));
  }

  const tasks=createTaskQueue({
    repository,
    getSettings:settings,
    retainWorker,
    publish,
    getCredential:async(config,{signal}={})=>{
      if(connectionIdentity(taskConfig(await settings()))!==connectionIdentity(config)){
        throw Object.assign(new Error('提交时的连接已改变，请恢复原连接或重新提交。'),{code:'connection'});
      }
      if(config.mode==='oauth')return authorize(config,signal);
      const key=await apiKeyStore.get();
      if(config.mode==='api'){
        if(!key)throw Object.assign(new Error('此任务需要原 API Key。请到连接设置中恢复。'),{code:'connection'});
        if(config.apiKeyId){
          const ref=await apiKeyStore.referenceFor(key);
          if(ref!==config.apiKeyId)throw Object.assign(new Error('密钥与此任务的连接不一致，请重新保存原连接。'),{code:'connection'});
        }
      }
      return key;
    },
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
      const [receipt,data]=await Promise.all([savedOnly!==true&&req?.kind==='passage'?tasks.lookup(req,{pendingOnly:true}):null,repository.getSnippet(snippetId)]);
      return {task:cardTask(receipt?.task),data};
    }
    const hash=req?await requestHash(req):'';
    if(savedOnly===true&&mode==='known')return {task:null,data:await repository.get(id,hash,req)};
    const receipt=req?await tasks.lookup(req,{hash}):null;
    const task=cardTask(receipt?.task),data=receipt?.data||task?.data||null;
    return {task,data:data||((mode==='known'||id)?await repository.get(id,hash,req):null)};
  }

  async function dispatch(type,payload={},sender={}){
    if(type==='CR_GET_INDEX')return repository.index();
    if(type==='CR_PAGE_PASSAGES')return repository.passageIndex(safeUrl(payload.url||sender.url),{extraUrls:pageUrls(payload.urls),includeOrigin:payload.includeOrigin===true});
    if(type==='CR_GET_PASSAGE')return repository.getSnippet(payload.id);
    if(type==='CR_GET_ENTRY'){const req=payload.request?sanitizeRequest(payload.request):null;return repository.get(payload.id,req?await requestHash(req):'',req);}
    if(type==='CR_CARD_LOAD')return loadCard(payload);
    if(type==='CR_PAGE_TASKS')return tasks.pageTasks(safeUrl(payload.url||sender.url),pageUrls(payload.urls));
    if(type==='CR_TASK_ANCHORS')return tasks.observeAnchors(safeUrl(payload.url||sender.url),payload.found,pageUrls(payload.urls));
    if(type==='CR_APPEARANCE'){const value=await appearanceStore.get();return ['light','dark'].includes(value)?value:'system';}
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
    if(type==='CR_SAVE_SETTINGS'){
      const previous=await settings();
      const cfg={
        ...previous,
        mode:payload.mode==='api'?'api':'oauth',
        model:String(payload.model??previous.model??'').trim().slice(0,100),
        oauthModel:String(payload.oauthModel??previous.oauthModel??'').trim().slice(0,100),
        protocol:payload.protocol==='chat'?'chat':'responses',
        baseUrl:validateEndpoint(payload.baseUrl||DEFAULTS.baseUrl),
        rememberKey:!!payload.rememberKey,
      };
      if(cfg.mode==='api'&&!cfg.model)throw new Error('请填写 Model Name。');
      if(payload.apiKey&&payload.apiKey.length>2000)throw new Error('API Key 格式不正确。');
      if(payload.apiKey){
        cfg.apiKeyId=await apiKeyStore.ensureReference(payload.apiKey.trim());
      }
      if(previous.mode==='oauth'&&cfg.mode!=='oauth')stopOAuthRequests();
      await settingsStore.set(cfg);
      if(payload.apiKey){
        await apiKeyStore.set(payload.apiKey.trim(),{remember:cfg.rememberKey});
      }else if(!cfg.rememberKey&&previous.rememberKey){
        await apiKeyStore.demoteToSession();
      }
      await tasks.connectionChanged();
      return {saved:true};
    }
    if(type==='CR_FORGET_KEY'){
      await apiKeyStore.clear();
      const cfg=await settings();cfg.apiKeyId=crypto.randomUUID();
      await settingsStore.set(cfg);
      await tasks.connectionChanged();
      return true;
    }
    if(type==='CR_OAUTH_STATE')return {...await oauth.state(),pendingAttemptId:(await oauthAttemptStore.get())||''};
    if(type==='CR_OAUTH_START'){
      await tasks.connectionChanged({oauthOnly:true,force:true});stopOAuthRequests();
      const result=await oauth.begin({profileId:payload.profileId||'',reconsent:!!payload.reconsent});
      await oauthAttemptStore.set(result.attemptId);
      return {attemptId:result.attemptId};
    }
    if(type==='CR_OAUTH_POLL'){
      const cfg=await settings(),id=String(payload.attemptId||(await oauthAttemptStore.get())||'');
      const result=await oauth.poll(id);
      if(result.status==='complete'){
        const next={...cfg,oauthProfileId:result.session.profileId};let models=[],catalogError='';
        if(result.session.sharing)try{models=await oauthModels(next);}catch(error){catalogError=errorText(error);}
        const saved=await saveOAuthSelection(result.session,models,true);
        await oauthAttemptStore.clear();
        return {...result,models,settings:saved,catalogError};
      }
      if(result.status!=='pending')await oauthAttemptStore.clear();
      return result;
    }
    if(type==='CR_OAUTH_CANCEL'){const id=String(payload.attemptId||'');const result=await oauth.cancel(id);await oauthAttemptStore.clear();return result;}
    if(type==='CR_OAUTH_SELECT'){
      await tasks.connectionChanged({oauthOnly:true,force:true});stopOAuthRequests();
      const cfg=await settings(),result=await oauth.select(payload.profileId);
      const next={...cfg,oauthProfileId:result.session.profileId};let models=[],catalogError='';
      if(result.session.sharing)try{models=await oauthModels(next);}catch(error){catalogError=errorText(error);}
      const saved=await saveOAuthSelection(result.session,models);
      return {...result,models,settings:saved,catalogError};
    }
    if(type==='CR_OAUTH_LOGOUT'){
      await tasks.connectionChanged({oauthOnly:true,force:true});stopOAuthRequests();
      const cfg=await settings();
      try{return await oauth.disconnect(cfg.oauthProfileId);}
      finally{cfg.oauthModel='';await settingsStore.set(cfg);}
    }
    if(type==='CR_OAUTH_MODELS')return oauthModels(await settings());
    if(type==='CR_CHECK_CONNECTION'){
      const cfg=await settings();
      if(cfg.mode==='oauth'){
        const state=await oauth.state();
        if(!state.session.sharing)throw new Error('请先通过 Continue with ChatGPT 登录并授权使用订阅额度。');
        const models=await oauthModels(cfg);
        return {ready:true,provider:'openai-sdk-oauth',...state,models};
      }
      const {default:OpenAI}=await import('openai');
      const client=new OpenAI({apiKey:await apiKeyStore.get(),baseURL:cfg.baseUrl,dangerouslyAllowBrowser:true,maxRetries:0,timeout:15000,...(fetcher?{fetch:fetcher}:{})});
      await client.models.list();
      return {ready:true,provider:'openai-sdk'};
    }
    if(type==='CR_SNAPSHOT')return repository.entrySnapshot();
    if(type==='CR_EXPORT')return {format:'context-reader',exportedAt:new Date().toISOString(),...await repository.snapshot()};
    if(type==='CR_IMPORT'){const r=await repository.import(payload);await publish();return r;}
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
      const hash=await requestHash(request);
      return commitCandidate({expression:termIdentity(candidate,request.selected),meaning:candidate.meaning,explanation:candidate.note,uncertainty:snippet.uncertainty},request,hash,snippet.provider);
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

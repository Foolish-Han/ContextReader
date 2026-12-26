import OpenAI from 'openai';
import {Stream} from 'openai/core/streaming';
import {DEFAULTS,effectiveModel,isLoopbackEndpoint} from '../shared/core.mjs';
import {modelEndpoint} from '../shared/providers.mjs';
import {promptFor,parseResult,quickSchemaFor,learnSchemaFor} from '../shared/model.mjs';
const failure=(message,code='model')=>Object.assign(new Error(message),{code});
const incomplete=()=>failure('模型流未正常完成，结果没有保存。');
const provider=cfg=>cfg.mode==='oauth'?'openai-sdk-oauth':['gemini','anthropic'].includes(cfg.protocol)?cfg.protocol+'-rest':'openai-sdk';
const credential=(url,key)=>{
  if(key)return key;
  if(isLoopbackEndpoint(url))return 'local-no-key';
  throw failure('请先在设置中填写 API Key。','connection');
};
function headers(protocol,key){
  if(protocol==='gemini')return {'x-goog-api-key':key};
  if(protocol==='anthropic')return {'x-api-key':key,'anthropic-version':'2023-06-01','anthropic-dangerous-direct-browser-access':'true'};
  return {Authorization:'Bearer '+key};
}
// Never pass through an upstream message, request URL or SDK error body.
function serviceError(error,baseUrl,oauth,signal){
  if(signal?.aborted)return failure(signal.reason?.name==='TimeoutError'?'模型请求超时，已有解释已保留，可手动重试。':'这次模型请求已取消，已有解释已保留。');
  if(error.status===401)return failure(oauth?'ChatGPT 授权未通过验证，请在设置中重新登录。':'API Key 未通过验证，请检查密钥和服务地址。','connection');
  if(error.status===403)return failure(oauth?'ChatGPT 订阅访问被拒绝，请检查应用授权或服务可用地区。':'模型服务拒绝访问，请检查账户权限。','connection');
  if(error.status===429)return failure(oauth?'ChatGPT 订阅额度或速率受限。请到“管理用量”查看。':'模型服务额度或速率受限，请稍后重试或检查账户额度。','rate-limit');
  if(error.status===400)return failure('模型不支持当前请求格式，请检查模型名称和请求协议。');
  if(error.status)return failure(`模型服务请求失败（HTTP ${error.status}），请检查服务地址和协议。`);
  if(error instanceof TypeError||error instanceof OpenAI.APIConnectionError){
    if(isLoopbackEndpoint(baseUrl))return failure('无法连接本机服务，请检查端口与跨域访问设置（CORS）。','cors');
    return failure('无法连接模型服务，请检查服务地址、网络或代理。','connection');
  }
  return incomplete();
}

export async function listOAuthModels(authorize,options){
  const {accessToken}=await authorize();
  return listModels({mode:'oauth'},accessToken,options);
}
export async function listModels(settings,key,{signal,fetcher=globalThis.fetch}={}){
  const oauth=settings.mode==='oauth',protocol=oauth?'responses':settings.protocol;
  const baseUrl=oauth?DEFAULTS.baseUrl:modelEndpoint(settings.baseUrl);
  const auth=headers(protocol,oauth?key:credential(baseUrl,key));
  const models=[],pages=new Set();
  let query='';
  do{
    pages.add(query);
    let data;
    try{
      signal?.throwIfAborted();
      const response=await fetcher(baseUrl+'/models'+query,{method:'GET',headers:auth,signal,redirect:'error',cache:'no-store'});
      if(!response.ok)throw response;
      data=await response.json();
      signal?.throwIfAborted();
    }catch(error){throw serviceError(error,baseUrl,oauth,signal);}
    const gemini=protocol==='gemini',rows=oauth||gemini?data?.models:data?.data;
    if(!Array.isArray(rows))throw failure('模型目录格式不正确，请检查服务地址和协议。');
    for(const row of rows){
      if(oauth&&row?.visibility!=='list')continue;
      if(gemini&&!(Array.isArray(row?.supportedGenerationMethods)&&row.supportedGenerationMethods.includes('generateContent')))continue;
      const id=oauth?row?.slug:gemini?row?.name:row?.id;
      if(typeof id!=='string'||!id.trim())continue;
      const slug=gemini?id.replace(/^models\//,''):id;
      const name=row.displayName||row.display_name||row.name;
      models.push({slug,displayName:typeof name==='string'&&name!==id?name:slug});
    }
    query='';
    if(gemini&&typeof data.nextPageToken==='string'&&data.nextPageToken)query='?pageToken='+encodeURIComponent(data.nextPageToken);
    if(protocol==='anthropic'&&data.has_more&&typeof data.last_id==='string')query='?after_id='+encodeURIComponent(data.last_id);
    if(query&&pages.has(query))throw failure('模型目录分页未正常完成。');
  }while(query);
  return models;
}
export async function checkConnection(cfg,key,options){
  const start=performance.now();
  const models=await listModels(cfg,key,options);
  return {ready:true,provider:provider(cfg),latencyMs:Math.round(performance.now()-start),models,checkedAt:Date.now()};
}

function nativeRequest(protocol,model,prompt,schema){
  if(protocol==='gemini')return {
    path:'/models/'+encodeURIComponent(model.replace(/^models\//,''))+':streamGenerateContent?alt=sse',
    body:{systemInstruction:{parts:[{text:prompt.system}]},contents:[{role:'user',parts:[{text:prompt.input}]}],
      generationConfig:{responseMimeType:'application/json',responseJsonSchema:schema}},
  };
  return {path:'/messages',body:{model,system:prompt.system,messages:[{role:'user',content:prompt.input}],stream:true,max_tokens:4096,
    tools:[{name:'submit_reading',description:'Submit structured reading result JSON.',input_schema:schema}],tool_choice:{type:'tool',name:'submit_reading'}}};
}
async function nativeStream({protocol,baseUrl,key,model,prompt,schema,fetcher,signal,onProgress,AbortControllerCtor}){
  const {path,body}=nativeRequest(protocol,model,prompt,schema);
  const response=await fetcher(baseUrl+path,{method:'POST',headers:{...headers(protocol,key),'Content-Type':'application/json',Accept:'text/event-stream'},body:JSON.stringify(body),signal,redirect:'error'});
  if(!response.ok)throw response;
  let text='',usage=null,requestId=response.headers.get('request-id')||'',completed=false,toolIndex,toolEnded=false;
  // Reuse the existing SSE decoder for split UTF-8 code points, CRLF and named events.
  for await(const event of Stream.fromSSEResponse(response,new AbortControllerCtor())){
    signal?.throwIfAborted();
    if(!event||typeof event!=='object'||Array.isArray(event))throw incomplete();
    if(protocol==='gemini'){
      const candidate=event.candidates?.[0];
      if(event.promptFeedback?.blockReason)throw incomplete();
      for(const part of candidate?.content?.parts||[]){
        if(part.thought)continue;
        if(typeof part.text!=='string'||completed)throw incomplete();
        text+=part.text;
      }
      if(candidate?.finishReason){if(candidate.finishReason!=='STOP')throw incomplete();completed=true;}
      if(typeof event.responseId==='string')requestId=event.responseId;
      if(event.usageMetadata)usage=event.usageMetadata;
    }else{
      if(event.type==='message_start'){
        if(typeof event.message?.id==='string')requestId=event.message.id;
        usage=event.message?.usage||null;
      }else if(event.type==='content_block_start'&&event.content_block?.type==='tool_use'){
        if(event.content_block.name!=='submit_reading'||toolIndex!==undefined||!Number.isInteger(event.index))throw incomplete();
        toolIndex=event.index;
      }else if(event.type==='content_block_delta'&&event.delta?.type==='input_json_delta'){
        if(toolEnded||toolIndex===undefined||event.index!==toolIndex||typeof event.delta.partial_json!=='string')throw incomplete();
        text+=event.delta.partial_json;
      }else if(event.type==='content_block_stop'&&event.index===toolIndex)toolEnded=true;
      else if(event.type==='message_delta'){
        if(event.delta?.stop_reason){if(event.delta.stop_reason!=='tool_use'||!toolEnded)throw incomplete();completed=true;}
        if(event.usage)usage={...usage,...event.usage};
      }else if(event.type==='message_stop')break;
      else if(event.type==='error')throw incomplete();
    }
    onProgress('正在生成解释…');
  }
  if(!completed)throw incomplete();
  return {text,usage,requestId};
}

async function openAIStream({protocol,baseUrl,key,model,prompt,schema,fetcher,signal,onProgress,oauth,task}){
  const client=new OpenAI({apiKey:key,baseURL:baseUrl,dangerouslyAllowBrowser:true,maxRetries:0,timeout:110000,fetch:fetcher,
    organization:null,project:null,logLevel:'off',fetchOptions:{redirect:'error'}});
  let text='',usage=null,requestId='',completed=false;
  if(protocol==='chat'){
    const system=prompt.system+(task==='learn'?'':'\n输出必须符合以下 JSON Schema：'+JSON.stringify(schema));
    const stream=await client.chat.completions.create({model,messages:[{role:'system',content:system},{role:'user',content:prompt.input}],response_format:{type:'json_object'},stream:true},{signal});
    for await(const event of stream){
      const choice=event.choices?.[0];
      if(choice?.delta?.refusal)throw incomplete();
      if(choice?.delta?.content){if(completed||typeof choice.delta.content!=='string')throw incomplete();text+=choice.delta.content;}
      if(choice?.finish_reason){if(choice.finish_reason!=='stop')throw incomplete();completed=true;}
      if(event.usage)usage=event.usage;
      if(typeof event.id==='string')requestId=event.id;
      onProgress('正在生成解释…');
    }
  }else{
    const format=task==='learn'?{type:'json_object'}:{type:'json_schema',name:'reading',strict:true,schema};
    const stream=await client.responses.create({model,instructions:prompt.system,input:oauth?[{role:'user',content:prompt.input}]:prompt.input,text:{format},stream:true,store:false},{signal,headers:{accept:'text/event-stream'}});
    for await(const event of stream){
      if(event.type==='response.output_text.delta')text+=event.delta;
      if(event.type==='response.completed'){completed=true;usage=event.response.usage;requestId=event.response.id||'';break;}
      if(['response.failed','response.incomplete','error'].includes(event.type))throw incomplete();
      onProgress(oauth?'正在使用 ChatGPT 订阅生成解释…':'正在生成解释…');
    }
  }
  if(!completed)throw incomplete();
  return {text,usage,requestId};
}

export async function infer(settings,apiKey,task,payload,{signal,onProgress=()=>{},authorize,fetcher=globalThis.fetch,AbortControllerCtor=globalThis.AbortController}={}){
  const oauth=settings.mode==='oauth',protocol=oauth?'responses':settings.protocol;
  if(oauth&&!authorize)throw failure('请先独立登录 ChatGPT，并授权使用订阅额度。','connection');
  const model=effectiveModel(settings,task).trim();
  if(!model)throw failure(oauth?'请先选择 ChatGPT 账户可用的模型。':'请先填写模型名称。');
  signal?.throwIfAborted();
  const baseUrl=oauth?DEFAULTS.baseUrl:modelEndpoint(settings.baseUrl),key=oauth?(await authorize()).accessToken:credential(baseUrl,apiKey);
  const prompt=promptFor(task,payload,settings);
  const schema=task==='learn'?learnSchemaFor(settings.targetLanguage,settings.nativeLanguage):quickSchemaFor(settings.targetLanguage);
  const run=protocol==='gemini'||protocol==='anthropic'?nativeStream:openAIStream;
  let output;
  try{
    signal?.throwIfAborted();
    output=await run({protocol,baseUrl,key,model,prompt,schema,fetcher,signal,onProgress,oauth,task,AbortControllerCtor});
    signal?.throwIfAborted();
  }catch(error){throw serviceError(error,baseUrl,oauth,signal);}
  const {text,usage,requestId}=output;
  try{return {data:parseResult(text,task,settings),usage,requestId,provider:provider(settings),model};}
  catch(error){throw failure(error.message);}
}

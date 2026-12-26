import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {infer,checkConnection} from '../src/background/provider.mjs';
import {isLoopbackEndpoint} from '../src/shared/core.mjs';
import {PRESETS,modelEndpoint,providerSettings} from '../src/shared/providers.mjs';
import {createEngine} from '../src/background/engine.mjs';
import {createRepository} from '../src/shared/store.mjs';
const data={kind:'term',expression:{canonical:'hone',surface:'honed',kind:'word',ipa:'',partOfSpeech:'verb',baseMeanings:['磨练'],meaning:'磨练',note:'被动语态'},meaning:'能力可以磨练',explanation:'honed 对应 hone。',uncertainty:'',candidates:[]};
const payload={kind:'term',selected:'honed',sentence:'Skills can be honed.',context:'Skills can be honed.',source:{url:'https://example.com',title:'Example'},entryId:''};
test('OpenAI SDK Responses and compatible Chat Completions wire formats are exercised offline',async t=>{
  const observed=[];const server=http.createServer(async(req,res)=>{let text='';for await(const chunk of req)text+=chunk;observed.push({path:req.url,body:JSON.parse(text),auth:req.headers.authorization});res.writeHead(200,{'Content-Type':'text/event-stream'});if(req.url.endsWith('/responses')){res.write('data: '+JSON.stringify({type:'response.output_text.delta',delta:JSON.stringify(data)})+'\n\n');res.write('data: '+JSON.stringify({type:'response.completed',response:{usage:{input_tokens:1,output_tokens:1}}})+'\n\n');}else{res.write('data: '+JSON.stringify({choices:[{delta:{content:JSON.stringify(data)},finish_reason:null}]})+'\n\n');res.write('data: '+JSON.stringify({choices:[{delta:{},finish_reason:'stop'}]})+'\n\n');}res.end('data: [DONE]\n\n');});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));const base={mode:'api',baseUrl:`http://127.0.0.1:${server.address().port}/v1`,model:'test-model'};for(const protocol of ['responses','chat'])assert.equal((await infer({...base,protocol},'offline-contract-key','quick',payload)).data.expression.canonical,'hone');assert.equal(observed[0].path,'/v1/responses');assert.equal(observed[0].body.text.format.type,'json_schema');assert.equal(observed[1].path,'/v1/chat/completions');assert.equal(observed[1].body.model,'test-model');assert.equal(observed[1].auth,'Bearer offline-contract-key');
  const schema=observed[0].body.text.format.schema;
  assert.ok(schema.properties.expression.required.includes('components'));assert.deepEqual(schema.properties.candidates.items.properties.components.items.required,['word','ipaUK','ipaUS','partOfSpeech','meaning']);
  assert.ok(observed[1].body.messages[0].content.endsWith(JSON.stringify(schema)));
});
test('Chat Completions never treats a truncated or unconfirmed stream as a successful result',async t=>{
 let finish='length';const server=http.createServer(async(req,res)=>{for await(const _ of req){}res.writeHead(200,{'Content-Type':'text/event-stream'});res.write('data: '+JSON.stringify({choices:[{delta:{content:JSON.stringify(data)},finish_reason:null}]})+'\n\n');if(finish)res.write('data: '+JSON.stringify({choices:[{delta:{},finish_reason:finish}]})+'\n\n');res.end('data: [DONE]\n\n');});await new Promise(r=>server.listen(0,'127.0.0.1',r));t.after(()=>new Promise(r=>server.close(r)));const settings={mode:'api',protocol:'chat',baseUrl:`http://127.0.0.1:${server.address().port}/v1`,model:'test-model'};
 for(const reason of ['length','content_filter','']){finish=reason;await assert.rejects(infer(settings,'offline-contract-key','quick',payload),/没有完整|未正常完成/);}
 finish='stop';assert.equal((await infer(settings,'offline-contract-key','quick',payload)).data.meaning,data.meaning);
});

test('only validated loopbacks may omit a key; presets do not include retired endpoints',async()=>{
  assert.deepEqual(PRESETS.map(p=>p.id),['openai','gemini','anthropic','openrouter','deepseek','siliconflow','qwen','kimi','glm','groq','ollama','lm-studio','custom']);
  for(const host of ['localhost','127.0.0.1','[::1]'])assert.equal(isLoopbackEndpoint(`http://${host}:11434/v1`),true);
  for(const host of ['192.168.1.1','10.0.0.2','0.0.0.0','169.254.169.254','127.0.0.1.evil.com','localhost.example','127.0.0.2']){
    assert.equal(isLoopbackEndpoint('http://'+host),false);
    assert.throws(()=>modelEndpoint('http://'+host));
  }
  for(const url of ['https://user:pw@example.org','https://example.org/?key=a','https://example.org/#a','https://example.org/?','https://models.github.ai/inference'])assert.throws(()=>modelEndpoint(url));
  assert.equal(isLoopbackEndpoint('https://localhost:11434'),false);
  await assert.rejects(infer({mode:'api',model:'example',baseUrl:'https://localhost'},'','quick',payload),{code:'connection'});
  const defaults=providerSettings({nativeLanguage:'constructor',targetLanguage:null,uiLocale:'invalid',preset:'github-models'});
  assert.deepEqual([defaults.nativeLanguage,defaults.targetLanguage,defaults.uiLocale,defaults.apiKeyOrigin],['zh-CN','en','auto','']);
  const local=providerSettings({baseUrl:PRESETS.find(p=>p.id==='ollama').baseUrl,targetLanguage:'ja-JP',nativeLanguage:'zh-Hant'});
  assert.deepEqual([local.preset,local.targetLanguage,local.nativeLanguage],['ollama','ja','zh-TW']);
});

function events(protocol,output,finish=true){
  const text=JSON.stringify(output),parts=[text.slice(0,23),text.slice(23)];
  return protocol==='gemini'?parts.map((text,i)=>({responseId:'gemini-response',candidates:[{content:{parts:[{text}]},...(finish&&i===1?{finishReason:'STOP'}:{})}]})):[
    {type:'message_start',message:{id:'claude-response',usage:{input_tokens:8}}},
    {type:'content_block_start',index:1,content_block:{type:'tool_use',name:'submit_reading'}},
    ...parts.map(partial_json=>({type:'content_block_delta',index:1,delta:{type:'input_json_delta',partial_json}})),
    {type:'content_block_stop',index:1},
    {type:'message_delta',delta:{stop_reason:finish?'tool_use':'max_tokens'},usage:{output_tokens:20}},
    {type:'message_stop'},
  ];
}
function sse(events){
  const raw=events.map(frame=>`${frame.type?'event: '+frame.type+'\r\n':''}data: ${JSON.stringify(frame)}\r\n\r\n`).join('');
  const bytes=new TextEncoder().encode(raw);
  return new Response(new ReadableStream({start(controller){
    for(let i=0;i<bytes.length;i+=7)controller.enqueue(bytes.subarray(i,i+7));
    controller.close();
  }}),{headers:{'Content-Type':'text/event-stream'}});
}
for(const protocol of ['gemini','anthropic'])test(`${protocol}: native SSE, split UTF-8, schemas, explicit finish and independent learn model`,async()=>{
  const baseUrl='https://example.org/v1',model=protocol==='gemini'?'models/test/model':'sonnet';
  const cfg={mode:'api',protocol,baseUrl,model,learnModel:'background'};
  const card={usage:'惯用搭配',memory:'联想',etymology:'',etymologySource:'',examples:[]};
  const requests=[];
  const fetcher=async(url,init)=>{requests.push({url,init});return sse(events(protocol,requests.length===1?data:card));};
  const quick=await infer(cfg,'fixture','quick',payload,{fetcher});
  assert.equal(quick.data.meaning,data.meaning);assert.equal(quick.provider,protocol+'-rest');assert.ok(quick.requestId);
  const learn=await infer(cfg,'fixture','learn',payload,{fetcher});
  assert.equal(learn.model,'background');assert.equal(learn.data.usage,card.usage);
  const [{url,init},second]=requests,body=JSON.parse(init.body),next=JSON.parse(second.init.body);
  assert.equal(init.redirect,'error');assert.equal(second.init.redirect,'error');assert.ok(!url.includes('fixture'));
  if(protocol==='gemini'){
    assert.equal(url,baseUrl+'/models/test%2Fmodel:streamGenerateContent?alt=sse');
    assert.equal(second.url,baseUrl+'/models/background:streamGenerateContent?alt=sse');
    assert.equal(init.headers['x-goog-api-key'],'fixture');
    assert.equal(body.generationConfig.responseMimeType,'application/json');
    assert.ok(body.systemInstruction.parts[0].text);assert.ok(body.generationConfig.responseJsonSchema.properties.expression);
    assert.ok(next.generationConfig.responseJsonSchema.properties.usage);
  }else{
    assert.equal(url,baseUrl+'/messages');assert.equal(init.headers['x-api-key'],'fixture');
    assert.equal(init.headers['anthropic-version'],'2023-06-01');assert.equal(init.headers['anthropic-dangerous-direct-browser-access'],'true');
    assert.equal(body.messages.length,1);assert.equal(body.messages[0].role,'user');assert.ok(body.system);
    assert.deepEqual(body.tool_choice,{type:'tool',name:'submit_reading'});assert.equal(body.max_tokens,4096);
    assert.ok(body.tools[0].input_schema.properties.expression);assert.ok(next.tools[0].input_schema.properties.usage);
    assert.equal(next.model,'background');assert.equal(quick.usage.output_tokens,20);
  }
  for(const frames of [events(protocol,data,false),[{error:{message:'untrusted'}}]])await assert.rejects(infer(cfg,'fixture','quick',payload,{fetcher:async()=>sse(frames)}),{code:'model'});
  const controller=new AbortController();
  await assert.rejects(infer(cfg,'fixture','quick',payload,{fetcher:async()=>sse(events(protocol,data)),signal:controller.signal,onProgress:()=>controller.abort()}),/取消/);
});
test('a queued native request keeps both models and its language pair; reader indexes follow the current target',async()=>{
  let settings={},disk;
  const repository=createRepository({read:async()=>disk,write:async value=>{disk=value;}});
  const savedPassage=Promise.withResolvers(),sent=Promise.withResolvers(),resume=Promise.withResolvers(),learned=Promise.withResolvers(),calls=[];
  const expression={canonical:'食べる',surface:'食べた',kind:'word',reading:'たべる',readingKind:'kana',romanization:'taberu',
    partOfSpeech:'verb',components:[],baseMeanings:['eat'],meaning:'ate',note:'past tense',register:'conversational'};
  const examples=[{target:'食べた。',native:'I ate.'}];
  const engine=createEngine({repository,settingsStore:{get:async()=>settings,set:async value=>{settings=value;}},
    publish:async()=>{
      if(disk?.snippets.length)savedPassage.resolve(disk.snippets[0]);
      if(disk?.entries[0]?.learning.status==='ready')learned.resolve();
    },
    fetcher:async(url,init)=>{
      calls.push({url,body:JSON.parse(init.body)});
      if(calls.length===1)return sse(events('gemini',{kind:'passage',expression,meaning:'Ate again.',explanation:'',uncertainty:'',candidates:[expression]}));
      if(calls.length===2){
        sent.resolve();await resume.promise;
        return sse(events('gemini',{kind:'term',expression,meaning:'ate',explanation:'past tense',uncertainty:'',candidates:[]}));
      }
      return sse(events('gemini',{usage:'eat something',memory:'',etymology:'',etymologySource:'',registerContrast:'plain form',examples}));
    }});
  const rpc=engine.dispatch,pair={nativeLanguage:'en',targetLanguage:'ja'};
  const cfg={mode:'api',protocol:'gemini',baseUrl:'http://localhost:8080/v1',model:'quick',learnModel:'careful'};
  const req={kind:'term',selected:'食べた',context:'昨日食べた。',sentence:'昨日食べた。',before:'昨日',after:'。',source:payload.source};
  await rpc('CR_SAVE_SETTINGS',cfg);
  await rpc('CR_SAVE_LANGUAGES',pair);
  await rpc('CR_SUBMIT',{kind:'passage',selected:'また食べた。',source:req.source});
  const snippet=await savedPassage.promise;
  await rpc('CR_SUBMIT',req);await sent.promise;
  await rpc('CR_SAVE_SETTINGS',{...cfg,learnModel:'another'});
  await rpc('CR_SAVE_LANGUAGES',{targetLanguage:'en',nativeLanguage:'zh-CN'});
  assert.equal(await engine.tasks.lookup(req),null);
  resume.resolve();await learned.promise;
  assert.deepEqual(calls.map(c=>c.url),['quick','quick','careful'].map(model=>`${cfg.baseUrl}/models/${model}:streamGenerateContent?alt=sse`));
  for(const {body} of calls)assert.match(body.systemInstruction.parts[0].text,/Japanese \(ja\).*English \(en\)/);
  const [,quick,learn]=calls.map(c=>c.body.generationConfig.responseJsonSchema.properties);
  assert.ok(quick.expression.required.includes('reading'));assert.ok(!quick.expression.required.includes('ipaUK'));
  assert.deepEqual(learn.examples.items.required,['target','native']);
  const [entry]=(await repository.snapshot()).entries;
  assert.equal(entry.reading,'たべる');assert.deepEqual(entry.learning.examples,examples);
  assert.equal(entry.learning.registerContrast,'plain form');
  const page=()=>rpc('CR_PAGE_PASSAGES',{url:req.source.url});
  assert.deepEqual(await rpc('CR_GET_INDEX'),[]);assert.deepEqual(await page(),[]);
  const collected=await rpc('CR_SAVE_CANDIDATE',{snippetId:snippet.id,index:0});
  assert.equal(collected.entry.id,entry.id);assert.equal(collected.current.targetLanguage,'ja');
  const candidate={...collected.current,kind:'term'};
  assert.equal(await engine.tasks.lookup(candidate),null);
  await rpc('CR_SAVE_LANGUAGES',{...pair,uiLocale:'en'});
  assert.deepEqual((await rpc('CR_GET_INDEX')).map(item=>item.id),[entry.id]);
  assert.deepEqual((await page()).map(item=>item.id),[snippet.id]);
  assert.equal((await rpc('CR_SUBMIT',req)).data.entry.id,entry.id);
  assert.equal((await rpc('CR_SUBMIT',candidate)).data.entry.id,entry.id);
  assert.equal(calls.length,3);
});
test('model discovery filters and normalizes catalogs; failures never echo upstream credentials',async()=>{
  for(const protocol of ['gemini','anthropic','responses','chat']){
    const cfg={mode:'api',baseUrl:'https://api.example.test/v1',protocol};
    const response=protocol==='gemini'?{models:[{name:'models/visible',displayName:'Visible',supportedGenerationMethods:['generateContent']},{name:'models/hidden',supportedGenerationMethods:['embedContent']}]}:{data:[{id:'visible',display_name:'Visible'}]};
    const calls=[];
    const result=await checkConnection(cfg,'fixture',{fetcher:async(url,init)=>{calls.push({url,init});return Response.json(response);}});
    assert.deepEqual(result.models,[{slug:'visible',displayName:'Visible'}]);assert.ok(result.latencyMs>=0&&result.checkedAt>0);
    assert.equal(calls.length,1);assert.equal(calls[0].url,cfg.baseUrl+'/models');assert.equal(calls[0].init.method,'GET');assert.equal(calls[0].init.redirect,'error');
    assert.equal(calls[0].init.headers[protocol==='gemini'?'x-goog-api-key':protocol==='anthropic'?'x-api-key':'Authorization'],['chat','responses'].includes(protocol)?'Bearer fixture':'fixture');
    for(const [status,code] of [[400,'model'],[401,'connection'],[403,'connection'],[429,'rate-limit'],[200,'model']]){
      await assert.rejects(checkConnection(cfg,'fixture',{fetcher:async()=>Response.json({error:'?key=fixture&code=secret'},{status})}),error=>error.code===code&&!/fixture|secret/.test(error.message));
    }
  }
  await assert.rejects(checkConnection({baseUrl:'http://localhost:1234/v1',protocol:'chat'},'',{fetcher:async()=>{throw new TypeError('refused');}}),{code:'cors'});
});
test('saved changes, previews and queued model calls share the same strict credential binding',async()=>{
  let config={},key='',disk,ref='',calls=[];
  const repository=createRepository({read:async()=>disk,write:async value=>{disk=structuredClone(value);}});
  const engine=createEngine({repository,settingsStore:{get:async()=>config,set:async next=>{config=next;}},
    apiKeyStore:{get:async()=>key,set:async value=>{key=value;},ensureReference:async()=>ref=crypto.randomUUID(),referenceFor:async()=>ref},
    fetcher:async(url,init)=>{
      calls.push({url:String(url),auth:new Headers(init.headers).get('Authorization'),redirect:init.redirect});
      if(String(url).endsWith('/models'))return Response.json({data:[{id:'local'}]});
      const request=JSON.parse(init.body);
      return sse([{choices:[{delta:{content:JSON.stringify(request.model==='extra'?{usage:'用法',memory:'',etymology:'',etymologySource:'',examples:[]}:data)},finish_reason:'stop'}]}]);
    }});
  const rpc=engine.dispatch;
  const save=cfg=>rpc('CR_SAVE_SETTINGS',{mode:'api',model:'local',learnModel:'extra',protocol:'chat',...cfg});
  await save({apiKey:'fixture',baseUrl:'https://api.openai.com/v1',preset:'openai'});
  await rpc('CR_CHECK_CONNECTION');
  assert.equal(calls.pop().auth,'Bearer fixture');
  await assert.rejects(rpc('CR_CHECK_CONNECTION',{baseUrl:'https://other.example',apiKeyOrigin:'https://other.example'}),{code:'connection'});
  await save({baseUrl:'https://other.example'});await assert.rejects(rpc('CR_CHECK_CONNECTION'),{code:'connection'});
  assert.equal(calls.length,0);
  await save({baseUrl:'http://localhost:11434/v1',preset:'ollama'});
  await rpc('CR_CHECK_CONNECTION');await rpc('CR_SUBMIT',payload);
  while((await engine.tasks.list()).some(t=>['queued','preparing','running'].includes(t.state)||['queued','preparing','running'].includes(t.learning?.state)))await new Promise(resolve=>setImmediate(resolve));
  assert.equal(calls.length,3);assert.ok(calls.every(c=>c.auth==='Bearer local-no-key'&&c.redirect==='error'));
  assert.equal((await repository.snapshot()).entries[0].learning.usage,'用法');
  await save({baseUrl:'http://127.0.0.1:8080/v1',apiKey:'local-secret'});
  await rpc('CR_CHECK_CONNECTION',{baseUrl:'http://127.0.0.1:11434/v1'});assert.equal(calls.pop().auth,'Bearer local-no-key');
  await rpc('CR_CHECK_CONNECTION',{baseUrl:'http://127.0.0.1:8080/v2'});assert.equal(calls.pop().auth,'Bearer local-secret');
  await rpc('CR_SAVE_LANGUAGES',{nativeLanguage:'zh-TW',targetLanguage:'ja',uiLocale:'en'});
  const settings=await rpc('CR_GET_SETTINGS');
  assert.deepEqual([settings.nativeLanguage,settings.targetLanguage,settings.uiLocale,settings.learnModel],['zh-TW','ja','en','extra']);
  assert.ok(!JSON.stringify(settings).includes('local-secret'));
});

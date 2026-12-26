// Temporary 127.0.0.1 loopback HTTP listener backed by Gecko's built-in
// HttpServer (chrome://remote/content/server/httpd.sys.mjs) so real Chromium
// redirects always receive a complete, flushed HTTP/1.1 HTML receipt instead
// of a prematurely reset socket (ERR_EMPTY_RESPONSE / ERR_CONNECTION_REFUSED).
// Closed after a brief grace drain once the matching callback arrives, or
// immediately on cancel, timeout, replacement, or plugin shutdown.

import {escapeHtml} from '../shared/core.mjs';

const messages={
  'chatgpt.title':['语境 ChatGPT 登录','ChatGPT sign-in'],
  'chatgpt.received':['ChatGPT 授权回调已收到，请关闭此页面并返回 Zotero。','Close this tab and return to Zotero to finish signing in with ChatGPT.'],
  'google.title':['语境 Google Drive 同步','Google Drive sync'],
  'google.received':['Google Drive 授权已完成，请关闭此标签页并返回 Zotero。','Close this tab and return to Zotero to finish connecting Google Drive.'],
  'openrouter.title':['语境 OpenRouter 登录','OpenRouter sign-in'],
  'openrouter.received':['已收到授权回调，请关闭此页面并返回 Zotero。','Close this tab and return to Zotero to finish signing in with OpenRouter.'],
  expiredLink:['此授权链接已过期，请关闭此页面并在新打开的登录页面中完成授权。','This link has expired. Use the most recent sign-in tab instead.'],
  incomplete:['本次登录未完成，请关闭此页面并返回 Zotero 查看详情。','Sign-in didn’t finish. Close this tab and return to Zotero for details.'],
  portBusy:['本机回调端口 {port} 已被占用，请关闭冲突程序后重试。','Port {port} is in use. Close the app using it and try again.'],
  unavailable:['无法启动本机 OAuth 回调监听。','Couldn’t start the local sign-in service.'],
  timeout:['登录已超时，请重试。','Sign-in timed out. Try again.'],
  cancelled:['登录已取消。','Sign-in canceled.'],
};

function receiptHtml(ui,provider,status){
  const title=escapeHtml(ui.t(`${provider}.title`,undefined,messages));
  const body=escapeHtml(ui.t(status,undefined,messages));
  return `<!doctype html><html lang="${escapeHtml(ui.locale)}"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#faf9f7;color:#21201c;font:15px/1.65 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
main{max-width:420px;padding:28px 30px;border:.5px solid #dad8d2;border-radius:16px;background:#fff;box-shadow:0 12px 36px rgba(0,0,0,.06)}
h1{margin:0 0 10px;font-size:20px;font-weight:600}p{margin:0;color:#63625c}
@media(prefers-color-scheme:dark){body{background:#111110;color:#eeeeec}main{background:#191918;border-color:#2e2e2b}p{color:#b5b3ad}}</style>
</head><body><main><h1>${title}</h1><p>${body}</p></main></body></html>`;
}

const encoder=new TextEncoder();
const activeByPort=new Map();

export function closeAllLoopbacks(){
  for(const control of [...activeByPort.values()]){
    try{control.stopNow();}catch{}
  }
  activeByPort.clear();
}

function loadHttpServerCtor(){
  const mod=ChromeUtils.importESModule('chrome://remote/content/server/httpd.sys.mjs');
  return mod.HttpServer||mod.nsHttpServer;
}

function writeUtf8Response(response,httpVersion,statusCode,statusText,contentType,body){
  const bytes=encoder.encode(body);
  response.setStatusLine(httpVersion||'1.1',statusCode,statusText);
  response.setHeader('Content-Type',`${contentType}; charset=utf-8`,false);
  response.setHeader('Content-Length',String(bytes.length),false);
  response.setHeader('Cache-Control','no-store',false);
  response.setHeader('Connection','close',false);
  if(bytes.length>0){
    const bin=Cc['@mozilla.org/binaryoutputstream;1'].createInstance(Ci.nsIBinaryOutputStream);
    bin.setOutputStream(response.bodyOutputStream);
    bin.writeByteArray(bytes);
  }
}

export function startLoopbackListener({
  port=0,
  expectedPath='/auth/callback',
  expectedState='',
  timeoutMs=600000,
  graceMs=2500,
  provider,
  getUi,
}){
  const t=(key,vars)=>getUi().t(key,vars,messages);
  const receipt=status=>receiptHtml(getUi(),provider,status);
  // Stop any previous/draining listener on the same fixed port before re-binding.
  if(port&&activeByPort.has(port)){
    try{activeByPort.get(port).stopNow();}catch{}
    activeByPort.delete(port);
  }

  const HttpServer=loadHttpServerCtor();
  const server=new HttpServer();
  let settled=false,stopped=false,matchedHtml='',timer=null,drainTimer=null;
  let resolvePromise,rejectPromise;
  const promise=new Promise((resolve,reject)=>{resolvePromise=resolve;rejectPromise=reject;});

  let boundPort=0;

  function stopNow(){
    if(timer){clearTimeout(timer);timer=null;}
    if(drainTimer){clearTimeout(drainTimer);drainTimer=null;}
    if(boundPort&&activeByPort.get(boundPort)===control)activeByPort.delete(boundPort);
    if(!stopped){
      stopped=true;
      try{server.stop(()=>{});}catch{}
    }
  }

  function scheduleDrain(){
    if(timer){clearTimeout(timer);timer=null;}
    if(drainTimer||stopped)return;
    drainTimer=setTimeout(()=>stopNow(),graceMs);
  }

  function fail(err){
    if(settled)return;
    settled=true;
    stopNow();
    rejectPromise(err);
  }

  server.registerPathHandler('/favicon.ico',(request,response)=>{
    response.setStatusLine(request.httpVersion||'1.1',204,'No Content');
    response.setHeader('Cache-Control','no-store',false);
    response.setHeader('Connection','close',false);
  });

  server.registerPathHandler(expectedPath,(request,response)=>{
    if(request.method!=='GET'){
      writeUtf8Response(response,request.httpVersion,405,'Method Not Allowed','text/plain','Method Not Allowed');
      return;
    }
    const query=request.queryString?`?${request.queryString}`:'';
    const reqUrl=new URL(request.path+query,`http://127.0.0.1:${boundPort}`);

    // During the brief post-callback grace drain, replay the receipt HTML cleanly
    // (e.g. if the browser retries or the user hits reload) without re-triggering auth.
    if(settled){
      writeUtf8Response(response,request.httpVersion,200,'OK','text/html',matchedHtml||receipt(`${provider}.received`));
      return;
    }

    // Ignore stale callbacks from earlier tabs/attempts so they never kill an active login.
    if(expectedState){
      const states=reqUrl.searchParams.getAll('state');
      if(states.length!==1||states[0]!==expectedState){
        writeUtf8Response(
          response,
          request.httpVersion,
          200,
          'OK',
          'text/html',
          receipt('expiredLink')
        );
        return;
      }
    }

    const hasError=reqUrl.searchParams.has('error');
    matchedHtml=receipt(hasError?'incomplete':`${provider}.received`);
    writeUtf8Response(response,request.httpVersion,200,'OK','text/html',matchedHtml);
    settled=true;
    scheduleDrain();
    resolvePromise({url:reqUrl.href,path:reqUrl.pathname,searchParams:reqUrl.searchParams});
  });

  try{
    server.start(port?port:-1);
    boundPort=server.identity.primaryPort;
    // Register 127.0.0.1 explicitly alongside localhost so HttpServer accepts
    // Host: 127.0.0.1:<port> requests from Chromium.
    server.identity.add('http','127.0.0.1',boundPort);
  }catch(error){
    try{server.stop(()=>{});}catch{}
    throw Object.assign(
      new Error(port?t('portBusy',{port}):t('unavailable')),
      {code:'loopback_unavailable',cause:error}
    );
  }

  const callbackUrl=`http://127.0.0.1:${boundPort}${expectedPath}`;
  const control={stopNow};
  activeByPort.set(boundPort,control);
  timer=setTimeout(()=>fail(Object.assign(new Error(t('timeout')),{code:'expired'})),timeoutMs);

  return {
    port:boundPort,
    callbackUrl,
    promise,
    get settled(){return settled;},
    close(){
      if(!settled){
        fail(Object.assign(new Error(t('cancelled')),{code:'cancelled'}));
      }else{
        stopNow();
      }
    },
    finishGracefully(){
      if(settled)scheduleDrain();
      else fail(Object.assign(new Error(t('cancelled')),{code:'cancelled'}));
    },
  };
}

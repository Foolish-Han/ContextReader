// Temporary 127.0.0.1 loopback HTTP listener using Gecko nsIServerSocket.
// Used strictly during interactive OAuth flows (OpenAI SIWC and Google Desktop)
// and closed immediately once the callback arrives, times out, or cancels.

const RECEIPT_HTML=(title,body)=>`<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title>
<style>body{margin:0;min-height:100vh;display:grid;place-items:center;background:#faf9f7;color:#21201c;font:15px/1.65 -apple-system,BlinkMacSystemFont,"Segoe UI",sans-serif}
main{max-width:420px;padding:28px 30px;border:.5px solid #dad8d2;border-radius:16px;background:#fff;box-shadow:0 12px 36px rgba(0,0,0,.06)}
h1{margin:0 0 10px;font-size:20px;font-weight:600}p{margin:0;color:#63625c}
@media(prefers-color-scheme:dark){body{background:#111110;color:#eeeeec}main{background:#191918;border-color:#2e2e2b}p{color:#b5b3ad}}</style>
</head><body><main><h1>${title}</h1><p>${body}</p></main></body></html>`;

function writeHttpResponse(outputStream,status,contentType,body){
  const encoder=new TextEncoder();
  const bodyBytes=encoder.encode(body);
  const header=`HTTP/1.1 ${status}\r\nContent-Type: ${contentType}; charset=utf-8\r\nContent-Length: ${bodyBytes.length}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n`;
  const headerBytes=encoder.encode(header);
  const full=new Uint8Array(headerBytes.length+bodyBytes.length);
  full.set(headerBytes,0);
  full.set(bodyBytes,headerBytes.length);
  const binary=Cc['@mozilla.org/binaryoutputstream;1'].createInstance(Ci.nsIBinaryOutputStream);
  binary.setOutputStream(outputStream);
  binary.writeByteArray(full);
  binary.flush();
  binary.close();
}

export function startLoopbackListener({
  port=0,
  expectedPath='/auth/callback',
  timeoutMs=600000,
  title='语境 Context Reader',
  successMessage='已完成授权回调，请关闭此页面并返回 Zotero。',
}={}){
  const serverSocket=Cc['@mozilla.org/network/server-socket;1'].createInstance(Ci.nsIServerSocket);
  try{
    serverSocket.init(port,true,-1);
  }catch(error){
    throw Object.assign(
      new Error(port?`本机回调端口 ${port} 已被占用，请关闭冲突程序后重试。`:'无法启动本机 OAuth 回调监听。'),
      {code:'loopback_unavailable',cause:error}
    );
  }

  const boundPort=serverSocket.port;
  const callbackUrl=`http://127.0.0.1:${boundPort}${expectedPath}`;
  let settled=false,timer=null;
  let resolvePromise,rejectPromise;
  const promise=new Promise((resolve,reject)=>{resolvePromise=resolve;rejectPromise=reject;});

  function close(){
    if(timer){clearTimeout(timer);timer=null;}
    try{serverSocket.close();}catch{}
  }

  function finish(err,value){
    if(settled)return;
    settled=true;
    close();
    if(err)rejectPromise(err);
    else resolvePromise(value);
  }

  timer=setTimeout(()=>finish(Object.assign(new Error('登录已超时，请重试。'),{code:'expired'})),timeoutMs);

  const listener={
    onSocketAccepted(_socket,transport){
      let input=null,output=null;
      try{
        input=transport.openInputStream(0,0,0);
        output=transport.openOutputStream(Ci.nsITransport.OPEN_BLOCKING,0,0);
        const asyncInput=input.QueryInterface(Ci.nsIAsyncInputStream);
        const scriptInput=Cc['@mozilla.org/scriptableinputstream;1'].createInstance(Ci.nsIScriptableInputStream);
        scriptInput.init(input);

        let raw='';
        const readNext=()=>{
          try{
            const avail=scriptInput.available();
            if(avail>0)raw+=scriptInput.read(Math.min(avail,16384));
            const endOfHeaders=raw.indexOf('\r\n\r\n');
            if(endOfHeaders<0&&raw.length<16384&&avail>0){
              asyncInput.asyncWait({onInputStreamReady:()=>readNext()},0,0,Services.tm.currentThread);
              return;
            }
            const firstLine=raw.split('\r\n')[0]||'';
            const match=firstLine.match(/^GET\s+(\S+)\s+HTTP\/1\.[01]$/i);
            if(!match){
              writeHttpResponse(output,'400 Bad Request','text/plain','Bad Request');
              transport.close(Cr.NS_OK);
              return;
            }
            const reqUrl=new URL(match[1],`http://127.0.0.1:${boundPort}`);
            if(reqUrl.pathname!==expectedPath){
              writeHttpResponse(output,'404 Not Found','text/plain','Not Found');
              transport.close(Cr.NS_OK);
              return;
            }
            const hasError=reqUrl.searchParams.has('error');
            const html=RECEIPT_HTML(
              title,
              hasError?'本次登录未完成，请关闭此页面并返回 Zotero 查看详情。':successMessage
            );
            writeHttpResponse(output,'200 OK','text/html',html);
            try{transport.close(Cr.NS_OK);}catch{}
            finish(null,{url:reqUrl.href,path:reqUrl.pathname,searchParams:reqUrl.searchParams});
          }catch{
            try{transport.close(Cr.NS_OK);}catch{}
          }
        };

        asyncInput.asyncWait({onInputStreamReady:()=>readNext()},0,0,Services.tm.currentThread);
      }catch{
        try{output?.close();}catch{}
        try{input?.close();}catch{}
        try{transport.close(Cr.NS_OK);}catch{}
      }
    },
    onStopListening(){
      if(!settled)finish(Object.assign(new Error('登录已取消。'),{code:'cancelled'}));
    },
  };

  serverSocket.asyncListen(listener);
  return {
    port:boundPort,
    callbackUrl,
    promise,
    close(){
      if(!settled){
        settled=true;
        close();
        rejectPromise(Object.assign(new Error('登录已取消。'),{code:'cancelled'}));
      }
    },
  };
}

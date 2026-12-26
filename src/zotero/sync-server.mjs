const ROUTE='/context-reader/sync';
const MAX_BODY_BYTES=26*1024*1024;
const encoder=new TextEncoder();

function constantTimeEqual(a,b){
  const left=String(a||''),right=String(b||'');
  if(!left||left.length!==right.length)return false;
  let diff=0;
  for(let i=0;i<left.length;i++)diff|=left.charCodeAt(i)^right.charCodeAt(i);
  return diff===0;
}

// The unpacked distribution and the Web Store build have different IDs.
const EXTENSIONS=new Set([
  'chrome-extension://hndhiknbifkbmpebjflifdecfpcliddd',
  'chrome-extension://banjmjolcpgknnlnkkbghnegkenohofp',
]);
function allowed(origin,referer){
  if(origin!==undefined&&!EXTENSIONS.has(origin))return false;
  if(referer===undefined)return true;
  const base=String(referer).split('/',3).join('/');
  return EXTENSIONS.has(base)&&(!origin||origin===base);
}

function loadHttpServerCtor(){
  const mod=ChromeUtils.importESModule('chrome://remote/content/server/httpd.sys.mjs');
  return mod.HttpServer||mod.nsHttpServer;
}

function statusTextFor(code){
  return ({200:'OK',400:'Bad Request',401:'Unauthorized',403:'Forbidden',404:'Not Found',405:'Method Not Allowed',413:'Payload Too Large',500:'Internal Server Error'})[code]||'OK';
}

// Exposes a pairing-token-protected loopback CRDT knowledge sync route on
// Zotero's built-in 127.0.0.1 HTTP server (Zotero.Server.Endpoints) with an
// optional standalone Gecko HttpServer fallback when Zotero.Server isn't bound
// (e.g. secondary isolated test profile). Never serves credentials or tasks.
export function createZoteroSyncServer({repository,getToken,onMerged=async()=>{}}={}){
  let registered=null,stopped=false;
  let fallbackServer=null;
  let activePort=0;

  async function handleRequest({method,headers={},body=''}){
    const lower=Object.fromEntries(Object.entries(headers).map(([k,v])=>[k.toLowerCase(),v]));
    if(stopped||!allowed(lower.origin,lower.referer)){
      return {status:403,body:JSON.stringify({ok:false,error:'Forbidden origin'})};
    }
    const fetchMode=String(lower['sec-fetch-mode']||'').toLowerCase();
    if(fetchMode==='no-cors'||fetchMode==='navigate'){
      return {status:403,body:JSON.stringify({ok:false,error:'Forbidden fetch mode'})};
    }
    try{
      const expected=await getToken();
      if(stopped||!constantTimeEqual(lower['x-context-reader-token'],expected)){
        return {status:401,body:JSON.stringify({ok:false,error:'Invalid pairing token'})};
      }
      if(method==='GET'){
        const payload=await repository.cloudPayload();
        return {status:200,body:JSON.stringify({ok:true,envelope:payload.envelope,device:payload.device,version:payload.version})};
      }
      if(method==='POST'){
        const parsed=typeof body==='string'?JSON.parse(body||'{}'):body;
        if(!parsed?.envelope)return {status:400,body:JSON.stringify({ok:false,error:'Missing envelope'})};
        const merged=await repository.mergeCloud([parsed.envelope]);
        if(merged&&!stopped)await onMerged();
        const payload=await repository.cloudPayload();
        return {status:200,body:JSON.stringify({ok:true,merged,envelope:payload.envelope,device:payload.device,version:payload.version})};
      }
      return {status:405,body:JSON.stringify({ok:false,error:'Method not allowed'})};
    }catch{
      return {status:400,body:JSON.stringify({ok:false,error:'Knowledge exchange failed'})};
    }
  }

  function registerZoteroEndpoint(){
    try{
      if(!Zotero.Server?.Endpoints)return false;
      const Endpoint=function(){};
      Endpoint.prototype={
        supportedMethods:['GET','POST'],
        supportedDataTypes:['application/json'],
        permitBookmarklet:false,
        // Chrome extension fetch() sends a Mozilla/ User-Agent and chrome-extension://
        // Origin. Opt out of Zotero.Server's generic browser socket-drop guard and
        // enforce strict chrome-extension Origin + Referer + pairing-token checks above
        // (while Chrome v0.9.1+ also sends Zotero-Allowed-Request: true).
        allowRequestsFromUnsafeWebContent:true,
        async init(requestData){
          const headers={};
          if(requestData?.headers){
            for(const [k,v] of Object.entries(requestData.headers))headers[k]=v;
          }
          const result=await handleRequest({
            method:requestData?.method||'POST',
            headers,
            body:requestData?.data??'',
          });
          // Zotero.Server.responseCodes omits 401/405; map to 403/400 so status
          // lines stay RFC-valid (Chrome local-sync treats both 401 and 403 as invalid token).
          const httpStatus=result.status===401?403:result.status===405?400:result.status;
          return [httpStatus,'application/json',result.body];
        },
      };
      Zotero.Server.Endpoints[ROUTE]=Endpoint;
      registered=Endpoint;
      try{activePort=Number(Zotero.Server.port)||0;}catch{activePort=0;}
      return activePort>0;
    }catch{
      return false;
    }
  }

  function startFallbackServer(port=0){
    try{
      const HttpServer=loadHttpServerCtor();
      const server=new HttpServer();
      const sendJson=(response,httpVersion,status,json)=>{
        const bytes=encoder.encode(json);
        response.setStatusLine(httpVersion||'1.1',status,statusTextFor(status));
        response.setHeader('Content-Type','application/json; charset=utf-8',false);
        response.setHeader('Content-Length',String(bytes.length),false);
        response.setHeader('Cache-Control','no-store',false);
        response.setHeader('Connection','close',false);
        if(bytes.length>0){
          const bin=Cc['@mozilla.org/binaryoutputstream;1'].createInstance(Ci.nsIBinaryOutputStream);
          bin.setOutputStream(response.bodyOutputStream);
          bin.writeByteArray(bytes);
        }
      };
      server.registerPathHandler(ROUTE,(request,response)=>{
        response.processAsync();
        (async()=>{
          try{
            const headers={};
            const enumHeaders=request.headers;
            while(enumHeaders.hasMoreElements()){
              const name=enumHeaders.getNext().QueryInterface(Ci.nsISupportsString).data;
              headers[name.toLowerCase()]=request.getHeader(name);
            }
            const len=Number(headers['content-length']||0);
            if(len>MAX_BODY_BYTES){
              sendJson(response,request.httpVersion,413,JSON.stringify({ok:false,error:'Payload too large'}));
              return;
            }
            let body='';
            if(request.method==='POST'&&request.bodyInputStream){
              const binIn=Cc['@mozilla.org/binaryinputstream;1'].createInstance(Ci.nsIBinaryInputStream);
              binIn.setInputStream(request.bodyInputStream);
              const chunks=[];
              let total=0;
              while(true){
                let avail=0;
                try{avail=binIn.available();}catch{break;}
                if(avail<=0)break;
                const chunk=new Uint8Array(binIn.readByteArray(Math.min(avail,262144)));
                total+=chunk.length;
                if(total>MAX_BODY_BYTES){
                  sendJson(response,request.httpVersion,413,JSON.stringify({ok:false,error:'Payload too large'}));
                  return;
                }
                chunks.push(chunk);
              }
              const merged=new Uint8Array(total);
              let off=0;for(const c of chunks){merged.set(c,off);off+=c.length;}
              body=new TextDecoder().decode(merged);
            }
            const result=await handleRequest({method:request.method,headers,body});
            sendJson(response,request.httpVersion,result.status,result.body);
          }catch{
            sendJson(response,request.httpVersion,500,JSON.stringify({ok:false,error:'Knowledge exchange failed'}));
          }finally{
            try{response.finish();}catch{}
          }
        })();
      });
      server.start(port?port:-1);
      const boundPort=server.identity.primaryPort;
      server.identity.add('http','127.0.0.1',boundPort);
      fallbackServer=server;
      activePort=boundPort;
      return true;
    }catch{
      return false;
    }
  }

  return {
    start({allowFallback=true}={}){
      if(activePort)return;
      stopped=false;
      const ok=registerZoteroEndpoint();
      if(!ok&&allowFallback)startFallbackServer(0);
    },
    stop(){
      stopped=true;
      if(registered&&Zotero.Server?.Endpoints?.[ROUTE]===registered)delete Zotero.Server.Endpoints[ROUTE];
      registered=null;
      if(fallbackServer){
        try{fallbackServer.stop(()=>{});}catch{}
        fallbackServer=null;
      }
      activePort=0;
    },
    get active(){return activePort>0;},
    get port(){return activePort;},
    get endpoint(){return activePort?`http://127.0.0.1:${activePort}`:'http://127.0.0.1:23119';},
    handleRequest,
  };
}

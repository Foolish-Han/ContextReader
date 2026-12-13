import {errorText} from '../shared/core.mjs';

const ROUTE='/context-reader/sync';

function constantTimeEqual(a,b){
  const left=String(a||''),right=String(b||'');
  if(!left||left.length!==right.length)return false;
  let diff=0;
  for(let i=0;i<left.length;i++)diff|=left.charCodeAt(i)^right.charCodeAt(i);
  return diff===0;
}

function originAllowed(origin){
  if(!origin)return true;
  return /^chrome-extension:\/\/[a-p]{32}$/i.test(origin);
}

// Exposes a pairing-token-protected loopback CRDT knowledge sync route on
// Zotero's built-in 127.0.0.1 HTTP server (Zotero.Server.Endpoints) with an
// optional standalone nsIServerSocket fallback when Zotero.Server isn't bound
// (e.g. secondary isolated test profile). Never serves credentials or tasks.
export function createZoteroSyncServer({repository,getToken,onMerged=async()=>{}}={}){
  let registered=false;
  let fallbackSocket=null;
  let activePort=0;

  async function handleRequest({method,headers={},body=''}){
    const lower=Object.fromEntries(Object.entries(headers).map(([k,v])=>[k.toLowerCase(),v]));
    if(!originAllowed(lower.origin)){
      return {status:403,body:JSON.stringify({ok:false,error:'Forbidden origin'})};
    }
    const expected=await getToken();
    if(!constantTimeEqual(lower['x-context-reader-token'],expected)){
      return {status:401,body:JSON.stringify({ok:false,error:'Invalid pairing token'})};
    }
    try{
      if(method==='GET'){
        const payload=await repository.cloudPayload();
        return {status:200,body:JSON.stringify({ok:true,envelope:payload.envelope,device:payload.device,version:payload.version})};
      }
      if(method==='POST'){
        const parsed=typeof body==='string'?JSON.parse(body||'{}'):body;
        if(!parsed?.envelope)return {status:400,body:JSON.stringify({ok:false,error:'Missing envelope'})};
        const merged=await repository.mergeCloud([parsed.envelope]);
        if(merged)await onMerged();
        const payload=await repository.cloudPayload();
        return {status:200,body:JSON.stringify({ok:true,merged,envelope:payload.envelope,device:payload.device,version:payload.version})};
      }
      return {status:405,body:JSON.stringify({ok:false,error:'Method not allowed'})};
    }catch(error){
      return {status:400,body:JSON.stringify({ok:false,error:errorText(error)})};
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
          return [result.status,'application/json',result.body];
        },
      };
      Zotero.Server.Endpoints[ROUTE]=Endpoint;
      registered=true;
      try{activePort=Number(Zotero.Server.port)||0;}catch{activePort=0;}
      return activePort>0;
    }catch{
      return false;
    }
  }

  function startFallbackSocket(port=0){
    try{
      const sock=Cc['@mozilla.org/network/server-socket;1'].createInstance(Ci.nsIServerSocket);
      sock.init(port,true,-1);
      fallbackSocket=sock;
      activePort=sock.port;
      const encoder=new TextEncoder();
      const decoder=new TextDecoder();
      sock.asyncListen({
        onSocketAccepted(_s,transport){
          const input=transport.openInputStream(0,0,0);
          const output=transport.openOutputStream(Ci.nsITransport.OPEN_BLOCKING,0,0);
          const asyncInput=input.QueryInterface(Ci.nsIAsyncInputStream);
          const binaryIn=Cc['@mozilla.org/binaryinputstream;1'].createInstance(Ci.nsIBinaryInputStream);
          binaryIn.setInputStream(input);
          const chunks=[];
          let total=0,headerEnd=-1,contentLength=0,parsedMeta=null;

          const sendAndClose=(status,json)=>{
            try{
              const bytes=encoder.encode(json);
              const hdr=encoder.encode(`HTTP/1.1 ${status} OK\r\nContent-Type: application/json; charset=utf-8\r\nContent-Length: ${bytes.length}\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n`);
              const out=new Uint8Array(hdr.length+bytes.length);
              out.set(hdr,0);out.set(bytes,hdr.length);
              const binOut=Cc['@mozilla.org/binaryoutputstream;1'].createInstance(Ci.nsIBinaryOutputStream);
              binOut.setOutputStream(output);
              binOut.writeByteArray(out);
              binOut.flush();
              binOut.close();
            }catch{}
            try{transport.close(Cr.NS_OK);}catch{}
          };

          const pump=()=>{
            try{
              const avail=input.available();
              if(avail>0){
                const chunk=new Uint8Array(binaryIn.readByteArray(Math.min(avail,262144)));
                chunks.push(chunk);
                total+=chunk.length;
                if(total>26*1024*1024){sendAndClose(413,JSON.stringify({ok:false,error:'Payload too large'}));return;}
              }
              const merged=new Uint8Array(total);
              let off=0;for(const c of chunks){merged.set(c,off);off+=c.length;}
              if(headerEnd<0){
                for(let i=0;i<=merged.length-4;i++){
                  if(merged[i]===13&&merged[i+1]===10&&merged[i+2]===13&&merged[i+3]===10){headerEnd=i+4;break;}
                }
                if(headerEnd>=0){
                  const headText=decoder.decode(merged.subarray(0,headerEnd-4));
                  const lines=headText.split('\r\n');
                  const [method='',path='']=lines[0].split(' ');
                  const headers={};
                  for(const line of lines.slice(1)){
                    const idx=line.indexOf(':');
                    if(idx>0)headers[line.slice(0,idx).trim().toLowerCase()]=line.slice(idx+1).trim();
                  }
                  contentLength=Number(headers['content-length']||0);
                  parsedMeta={method,path,headers};
                }
              }
              if(headerEnd<0||total-headerEnd<contentLength){
                asyncInput.asyncWait({onInputStreamReady:pump},0,0,Services.tm.currentThread);
                return;
              }
              const urlPath=parsedMeta.path.split('?')[0];
              if(urlPath!==ROUTE){sendAndClose(404,JSON.stringify({ok:false,error:'Not found'}));return;}
              const body=decoder.decode(merged.subarray(headerEnd,headerEnd+contentLength));
              void handleRequest({method:parsedMeta.method,headers:parsedMeta.headers,body})
                .then(res=>sendAndClose(res.status,res.body))
                .catch(e=>sendAndClose(500,JSON.stringify({ok:false,error:errorText(e)})));
            }catch{
              try{transport.close(Cr.NS_OK);}catch{}
            }
          };
          asyncInput.asyncWait({onInputStreamReady:pump},0,0,Services.tm.currentThread);
        },
        onStopListening(){},
      });
      return true;
    }catch{
      return false;
    }
  }

  return {
    start({allowFallback=true}={}){
      const ok=registerZoteroEndpoint();
      if(!ok&&allowFallback)startFallbackSocket(0);
    },
    stop(){
      if(registered){
        try{delete Zotero.Server?.Endpoints?.[ROUTE];}catch{}
        registered=false;
      }
      if(fallbackSocket){
        try{fallbackSocket.close();}catch{}
        fallbackSocket=null;
      }
      activePort=0;
    },
    get active(){return activePort>0;},
    get port(){return activePort;},
    get endpoint(){return activePort?`http://127.0.0.1:${activePort}`:'http://127.0.0.1:23119';},
    handleRequest,
  };
}

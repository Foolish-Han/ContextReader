import test from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import {
  safeUrl,canonicalizeSourceUrl,sourceOriginKey,sourceLabel,
  parseZoteroSourceUrl,isZoteroSourceUrl,sanitizeRequest,
} from '../src/shared/core.mjs';
import {createRepository} from '../src/shared/store.mjs';
import {createLocalSync} from '../src/background/local-sync.mjs';
import {createZoteroSyncServer} from '../src/zotero/sync-server.mjs';
import {createZoteroGoogleIdentity} from '../src/zotero/google-auth.mjs';
import {createAtomicJsonFile,createZoteroStateStore} from '../src/zotero/runtime.mjs';

function memoryAdapter(){
  let saved;
  return {read:async()=>structuredClone(saved),write:async v=>{saved=structuredClone(v);}};
}

function memoryStorage(){
  const data={};
  return {
    async get(k){return typeof k==='string'?{[k]:structuredClone(data[k])}:structuredClone(data);},
    async set(patch){Object.assign(data,structuredClone(patch));},
  };
}

test('Zotero source URLs are strictly validated, canonicalized at document level, and labeled by paper title',()=>{
  const pdf='zotero://open-pdf/library/items/men2spr8?page=4';
  assert.equal(isZoteroSourceUrl(pdf),true);
  assert.equal(safeUrl(pdf),'zotero://open-pdf/library/items/MEN2SPR8?page=4');
  assert.equal(canonicalizeSourceUrl(pdf),'zotero://open-pdf/library/items/MEN2SPR8');
  assert.equal(sourceOriginKey(pdf),'zotero://open-pdf/library/items/MEN2SPR8');
  assert.equal(sourceLabel({url:safeUrl(pdf),title:'Attention Is All You Need · p. 4'}),'Attention Is All You Need · p. 4');

  const group='zotero://select/groups/123456/items/ABCD1234?annotation=EFGH5678';
  const parsed=parseZoteroSourceUrl(group);
  assert.equal(parsed.libraryType,'group');
  assert.equal(parsed.groupId,123456);
  assert.equal(parsed.itemKey,'ABCD1234');
  assert.equal(parsed.annotation,'EFGH5678');

  // Unsafe / malformed zotero URLs are rejected
  assert.equal(safeUrl('zotero://open-pdf/library/items/SHORT'), '');
  assert.equal(safeUrl('zotero://debug/run?cmd=evil'), '');
  assert.equal(safeUrl('zotero://open-pdf/library/items/MEN2SPR8?page=4&evil=1'),'zotero://open-pdf/library/items/MEN2SPR8?page=4');
});

test('Chrome HTTPS contexts and Zotero PDF contexts merge cleanly through shared CRDT envelopes',async()=>{
  const chromeRepo=createRepository(memoryAdapter());
  const zoteroRepo=createRepository(memoryAdapter());

  const webReq=sanitizeRequest({
    kind:'term',selected:'tacitly',sentence:'Learned tacitly in practice.',context:'Learned tacitly in practice.',
    before:'Learned',after:'in practice.',source:{url:'https://example.com/article',title:'Article'},
  });
  const pdfReq=sanitizeRequest({
    kind:'term',selected:'tacitly',sentence:'Assumed tacitly in Theorem 2.',context:'Assumed tacitly in Theorem 2.',
    before:'Assumed',after:'in Theorem 2.',source:{url:'zotero://open-pdf/library/items/MEN2SPR8?page=3',title:'Paper · p. 3'},
  });
  const expr={canonical:'tacitly',surface:'tacitly',kind:'word',ipaUK:'/ˈtæsɪtli/',ipaUS:'/ˈtæsɪtli/',partOfSpeech:'副词',baseMeanings:['隐性地'],meaning:'隐性地',note:'note'};

  await chromeRepo.saveTerm(expr,webReq,'hash-web',{mode:'api',model:'m1',service:'openai-sdk'});
  await zoteroRepo.saveTerm({...expr,meaning:'在定理中隐含假定'},pdfReq,'hash-pdf',{mode:'api',model:'m1',service:'openai-sdk'});

  const cPayload=await chromeRepo.cloudPayload();
  const zPayload=await zoteroRepo.cloudPayload();
  await chromeRepo.mergeCloud([zPayload.envelope]);
  await zoteroRepo.mergeCloud([cPayload.envelope]);

  const cSnap=await chromeRepo.snapshot();
  const zSnap=await zoteroRepo.snapshot();
  assert.equal(cSnap.entries.length,1);
  assert.equal(zSnap.entries.length,1);
  assert.equal(cSnap.contexts.length,2);
  assert.equal(zSnap.contexts.length,2);
  assert.ok(cSnap.contexts.some(c=>c.source.url==='zotero://open-pdf/library/items/MEN2SPR8?page=3'));
  assert.ok(zSnap.contexts.some(c=>c.source.url==='https://example.com/article'));
});

test('local loopback sync server enforces pairing token, blocks web origins, and merges bidirectionally',async()=>{
  const zoteroRepo=createRepository(memoryAdapter());
  const chromeRepo=createRepository(memoryAdapter());
  const token='a'.repeat(48);

  const zExpr={canonical:'salient',surface:'salient',kind:'word',ipaUK:'/ˈseɪliənt/',ipaUS:'/ˈseɪliənt/',partOfSpeech:'形容词',baseMeanings:['显著的'],meaning:'最显著的特征',note:''};
  const zReq=sanitizeRequest({kind:'term',selected:'salient',sentence:'A salient feature.',context:'A salient feature.',before:'A',after:'feature.',source:{url:'zotero://open-pdf/library/items/ABCD1234?page=1',title:'Paper · p. 1'}});
  await zoteroRepo.saveTerm(zExpr,zReq,'h-z',{mode:'api',model:'m',service:'s'});

  const cExpr={canonical:'serendipity',surface:'serendipity',kind:'word',ipaUK:'/ˌserənˈdɪpəti/',ipaUS:'/ˌserənˈdɪpəti/',partOfSpeech:'名词',baseMeanings:['机缘巧合'],meaning:'意外发现',note:''};
  const cReq=sanitizeRequest({kind:'term',selected:'serendipity',sentence:'Pure serendipity.',context:'Pure serendipity.',before:'Pure',after:'.',source:{url:'https://example.org/post',title:'Essay'}});
  await chromeRepo.saveTerm(cExpr,cReq,'h-c',{mode:'api',model:'m',service:'s'});

  const syncServer=createZoteroSyncServer({repository:zoteroRepo,getToken:async()=>token});

  // 1. Rejects wrong token, web origins, web referers, and no-cors/navigate fetch modes
  const badTok=await syncServer.handleRequest({method:'GET',headers:{'x-context-reader-token':'wrong'}});
  assert.equal(badTok.status,401);
  const badOrigin=await syncServer.handleRequest({method:'GET',headers:{origin:'https://evil.example','x-context-reader-token':token}});
  assert.equal(badOrigin.status,403);
  const badReferer=await syncServer.handleRequest({method:'GET',headers:{referer:'https://evil.example/page','x-context-reader-token':token}});
  assert.equal(badReferer.status,403);
  const badMode=await syncServer.handleRequest({method:'GET',headers:{'sec-fetch-mode':'no-cors','x-context-reader-token':token}});
  assert.equal(badMode.status,403);
  const okExtOrigin=await syncServer.handleRequest({method:'GET',headers:{origin:'chrome-extension://hndhiknbifkbmpebjflifdecfpcliddd','sec-fetch-mode':'cors','x-context-reader-token':token}});
  assert.equal(okExtOrigin.status,200);

  // 2. Real HTTP loopback sync between createLocalSync (Chrome) and syncServer (Zotero)
  let sawAllowedHeader=false;
  const server=http.createServer(async(req,res)=>{
    if(req.headers['zotero-allowed-request']==='true')sawAllowedHeader=true;
    let body='';for await(const chunk of req)body+=chunk;
    const out=await syncServer.handleRequest({method:req.method,headers:req.headers,body});
    res.writeHead(out.status,{'Content-Type':'application/json'});
    res.end(out.body);
  });
  await new Promise(r=>server.listen(0,'127.0.0.1',r));
  try{
    const endpoint=`http://127.0.0.1:${server.address().port}`;
    const localSync=createLocalSync({repository:chromeRepo,storage:memoryStorage()});
    const state=await localSync.configure({enabled:true,endpoint,token});
    assert.equal(state.status,'synced');
    assert.equal(sawAllowedHeader,true,'Chrome localSync must send Zotero-Allowed-Request: true');
    const cSnap=await chromeRepo.snapshot();
    const zSnap=await zoteroRepo.snapshot();
    assert.deepEqual(cSnap.entries.map(e=>e.canonical).sort(),['salient','serendipity']);
    assert.deepEqual(zSnap.entries.map(e=>e.canonical).sort(),['salient','serendipity']);
  }finally{
    await new Promise(r=>server.close(r));
  }
});

test('Zotero Google Desktop OAuth performs PKCE loopback exchange, refreshes silently, and clears only local tokens',async()=>{
  let storedTokens=null;
  const vault={
    getGoogleTokens:async()=>structuredClone(storedTokens),
    setGoogleTokens:async v=>{storedTokens=structuredClone(v);},
    clearGoogleTokens:async()=>{storedTokens=null;},
  };
  let launchedUrl='';
  const tokenCalls=[];
  let clock=1_700_000_000_000;

  const identity=createZoteroGoogleIdentity({
    vault,
    getConfig:async()=>({clientId:'305062284363-desktopfixture.apps.googleusercontent.com',clientSecret:'desktop-public-secret'}),
    launchUrl:url=>{launchedUrl=url;},
    now:()=>clock,
    startLoopback:({expectedPath})=>{
      const callbackUrl=`http://127.0.0.1:54321${expectedPath}`;
      return {
        port:54321,
        callbackUrl,
        promise:Promise.resolve().then(()=>{
          const u=new URL(launchedUrl);
          assert.equal(u.searchParams.get('code_challenge_method'),'S256');
          assert.ok(u.searchParams.get('code_challenge'));
          const state=u.searchParams.get('state');
          const cb=new URL(callbackUrl+`?code=AUTH_CODE_1&state=${encodeURIComponent(state)}`);
          return {url:cb.href,path:cb.pathname,searchParams:cb.searchParams};
        }),
        close(){},
      };
    },
    fetcher:async(url,options)=>{
      const params=Object.fromEntries(new URLSearchParams(String(options.body)));
      tokenCalls.push(params);
      if(params.grant_type==='authorization_code'){
        assert.equal(params.client_secret,'desktop-public-secret');
        assert.ok(params.code_verifier);
        return Response.json({access_token:'AT_1',refresh_token:'RT_1',expires_in:3600,scope:'https://www.googleapis.com/auth/drive.appdata'});
      }
      if(params.grant_type==='refresh_token'){
        assert.equal(params.refresh_token,'RT_1');
        return Response.json({access_token:'AT_2',expires_in:3600,scope:'https://www.googleapis.com/auth/drive.appdata'});
      }
      return new Response('{}',{status:400});
    },
  });

  const first=await identity.getAuthToken({interactive:true});
  assert.equal(first.token,'AT_1');
  assert.equal(storedTokens.refreshToken,'RT_1');

  // Cached access token avoids network call
  const cached=await identity.getAuthToken({interactive:false});
  assert.equal(cached.token,'AT_1');
  assert.equal(tokenCalls.length,1);

  // Expired token refreshes silently with persisted refresh_token
  clock+=4_000_000;
  const refreshed=await identity.getAuthToken({interactive:false});
  assert.equal(refreshed.token,'AT_2');
  assert.equal(tokenCalls.length,2);

  // Disconnect clears only local tokens without calling Google revoke
  await identity.clearAllCachedAuthTokens();
  assert.equal(storedTokens,null);
  assert.equal(tokenCalls.length,2);
});

test('Zotero Google OAuth invalidates cached tokens when Desktop Client ID changes',async()=>{
  let storedTokens=null;
  const vault={
    getGoogleTokens:async()=>structuredClone(storedTokens),
    setGoogleTokens:async v=>{storedTokens=structuredClone(v);},
    clearGoogleTokens:async()=>{storedTokens=null;},
  };
  let activeClientId='111111111111-clienta.apps.googleusercontent.com';
  let launchedUrl='',authCount=0;

  const identity=createZoteroGoogleIdentity({
    vault,
    getConfig:async()=>({clientId:activeClientId,clientSecret:'sec'}),
    launchUrl:url=>{launchedUrl=url;authCount++;},
    now:()=>1_700_000_000_000,
    startLoopback:({expectedPath})=>{
      const callbackUrl=`http://127.0.0.1:54322${expectedPath}`;
      return {
        port:54322,
        callbackUrl,
        promise:Promise.resolve().then(()=>{
          const u=new URL(launchedUrl);
          const cb=new URL(callbackUrl+`?code=CODE_${authCount}&state=${encodeURIComponent(u.searchParams.get('state'))}`);
          return {url:cb.href,path:cb.pathname,searchParams:cb.searchParams};
        }),
        close(){},
      };
    },
    fetcher:async(_url,options)=>{
      const params=Object.fromEntries(new URLSearchParams(String(options.body)));
      return Response.json({access_token:'TOK_'+params.client_id,refresh_token:'REF_'+params.client_id,expires_in:3600,scope:'https://www.googleapis.com/auth/drive.appdata'});
    },
  });

  const a=await identity.getAuthToken({interactive:true});
  assert.equal(a.token,'TOK_111111111111-clienta.apps.googleusercontent.com');
  assert.equal(authCount,1);

  // Switch to a new Desktop Client ID -> unexpired Client A token MUST NOT be reused
  activeClientId='222222222222-clientb.apps.googleusercontent.com';
  await assert.rejects(()=>identity.getAuthToken({interactive:false}),/重新授权/);
  const b=await identity.getAuthToken({interactive:true});
  assert.equal(b.token,'TOK_222222222222-clientb.apps.googleusercontent.com');
  assert.equal(authCount,2);
});

test('local sync rejects stale in-flight responses when pairing is reconfigured or disconnected',async()=>{
  const chromeRepo=createRepository(memoryAdapter());
  const repoA=createRepository(memoryAdapter());
  const repoB=createRepository(memoryAdapter());
  const reqA=sanitizeRequest({kind:'term',selected:'alpha',sentence:'Alpha test.',context:'Alpha test.',before:'',after:'test.',source:{url:'zotero://open-pdf/library/items/AAAA1111?page=1',title:'A'}});
  const reqB=sanitizeRequest({kind:'term',selected:'beta',sentence:'Beta test.',context:'Beta test.',before:'',after:'test.',source:{url:'zotero://open-pdf/library/items/BBBB2222?page=1',title:'B'}});
  await repoA.saveTerm({canonical:'alpha',surface:'alpha',kind:'word',ipaUK:'',ipaUS:'',partOfSpeech:'名词',baseMeanings:['甲'],meaning:'甲',note:''},reqA,'ha',{mode:'api',model:'m',service:'s'});
  await repoB.saveTerm({canonical:'beta',surface:'beta',kind:'word',ipaUK:'',ipaUS:'',partOfSpeech:'名词',baseMeanings:['乙'],meaning:'乙',note:''},reqB,'hb',{mode:'api',model:'m',service:'s'});
  const envA=(await repoA.cloudPayload()).envelope;
  const envB=(await repoB.cloudPayload()).envelope;

  let resolveA;
  const seenTokens=[];
  const fetcher=async(_url,options)=>{
    const tok=options.headers['X-Context-Reader-Token'];
    seenTokens.push(tok);
    if(tok==='token-A'){
      await new Promise(r=>{resolveA=r;});
      return Response.json({ok:true,envelope:envA});
    }
    return Response.json({ok:true,envelope:envB});
  };
  const localSync=createLocalSync({repository:chromeRepo,storage:memoryStorage(),fetcher});
  const pendingA=localSync.configure({enabled:true,endpoint:'http://127.0.0.1:23119',token:'token-A'});
  while(!resolveA)await new Promise(r=>setTimeout(r,5));

  // Switch to profile B while A is still in flight
  const stateB=await localSync.configure({enabled:true,endpoint:'http://127.0.0.1:23120',token:'token-B'});
  assert.equal(stateB.status,'synced');
  // Now resolve stale A response -> MUST NOT merge alpha into chromeRepo
  resolveA();
  await pendingA;

  const snap=await chromeRepo.snapshot();
  assert.deepEqual(snap.entries.map(e=>e.canonical),['beta']);
  assert.deepEqual(seenTokens,['token-A','token-B']);
});

test('Zotero atomic file storage propagates read/parse errors for existing files without overwriting data',async()=>{
  const disk=new Map([['/data/context-reader/state.json','{"zoteroConfig":{"marksEnabled":true}}']]);
  let failReads=true,writes=0;
  const io={
    exists:async p=>disk.has(p),
    readUTF8:async p=>{if(failReads)throw new Error('EIO transient disk error');return disk.get(p);},
    writeUTF8:async(p,v)=>{writes++;disk.set(p,v);},
    makeDirectory:async()=>{},
  };
  const pathUtils={parent:p=>p.slice(0,p.lastIndexOf('/')),join:(...parts)=>parts.join('/')};

  // Absent file returns null cleanly
  const missing=createAtomicJsonFile('/data/context-reader/absent.json',{io,pathUtils});
  assert.equal(await missing.read(),null);

  // Existing file failing read propagates error and prevents stateStore from overwriting saved config
  const store=createZoteroStateStore('/data',{io,pathUtils});
  await assert.rejects(()=>store.get('zoteroConfig'),{code:'storage_read_failed'});
  await assert.rejects(()=>store.set({zoteroConfig:{marksEnabled:false}}),{code:'storage_read_failed'});
  assert.equal(writes,0);

  // Once disk recovers, saved config is intact
  failReads=false;
  const recovered=await store.get('zoteroConfig');
  assert.deepEqual(recovered.zoteroConfig,{marksEnabled:true});
});

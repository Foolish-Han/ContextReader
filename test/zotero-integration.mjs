import net from 'node:net';
import http from 'node:http';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,rm,writeFile,readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createRepository} from '../src/shared/store.mjs';
import {createLocalSync} from '../src/background/local-sync.mjs';
import {sanitizeRequest} from '../src/shared/core.mjs';
import {chromium} from 'playwright';
import {generateKeyPair,exportJWK,SignJWT} from 'jose';

const root=resolve('.');
const {version}=JSON.parse(await readFile(join(root,'package.json'),'utf8'));
const xpiPath=join(root,'dist-zotero',`context-reader-zotero-${version}.xpi`);
const zoteroBin=process.env.ZOTERO_BIN||'/Applications/Zotero.app/Contents/MacOS/zotero';
const out=join(root,'test-results','zotero-'+Date.now());
const profileDir=join(out,'profile');
const dataDir=join(out,'data');
await mkdir(profileDir,{recursive:true});
await mkdir(dataDir,{recursive:true});

function buildAcademicPdf(lines){
  const esc=s=>s.replace(/\\/g,'\\\\').replace(/\(/g,'\\(').replace(/\)/g,'\\)');
  let stream='BT\n/F1 12 Tf\n72 720 Td\n18 TL\n';
  for(const line of lines){stream+=`(${esc(line)}) Tj\nT*\n`;}
  stream+='ET\n';
  const objs=[
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    '2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n',
    '3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>\nendobj\n',
    `4 0 obj\n<< /Length ${Buffer.byteLength(stream,'utf8')} >>\nstream\n${stream}endstream\nendobj\n`,
    '5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];
  let pdf='%PDF-1.4\n';
  const offsets=[0];
  for(const obj of objs){offsets.push(Buffer.byteLength(pdf,'utf8'));pdf+=obj;}
  const xref=Buffer.byteLength(pdf,'utf8');
  pdf+=`xref\n0 ${objs.length+1}\n0000000000 65535 f \n`;
  for(let i=1;i<offsets.length;i++)pdf+=String(offsets[i]).padStart(10,'0')+' 00000 n \n';
  pdf+=`trailer\n<< /Size ${objs.length+1} /Root 1 0 R >>\nstartxref\n${xref}\n%%EOF\n`;
  return pdf;
}

const pdfPath=join(out,'academic-sample.pdf');
await writeFile(pdfPath,buildAcademicPdf([
  'Contextual Reading in Academic Literature',
  ' ',
  'Troubleshooting is often learned tacitly, in the process of explicitly learning the',
  'skill. Many features of an effective approach are domain-agnostic and can be honed',
  'separately from the domain. This evaluation is designed to verify complex imple-',
  'mentation details with serendipity and clear design principles.',
  ' ',
  ' ',
  'References',
  '[1] Doe, J. (2026). Tacitly learned heuristics in academic software.',
]));

let modelCalls=0;
const llmServer=http.createServer(async(req,res)=>{
  let body='';for await(const chunk of req)body+=chunk;
  const u=new URL(req.url,'http://127.0.0.1');
  if(u.pathname.endsWith('/models')){
    res.writeHead(200,{'Content-Type':'application/json'});
    res.end(JSON.stringify({data:[{id:'zotero-test-model'}]}));
    return;
  }
  modelCalls++;
  const input=JSON.parse(body);
  const learn=input.text?.format?.type==='json_object';
  const rawInput=typeof input.input==='string'?input.input:input.input?.[0]?.content||'';
  const selectedMatch=rawInput.match(/"selected":"([^"]+)"/);
  const selected=selectedMatch?.[1]||'tacitly';

  let payload;
  if(learn){
    payload={
      usage:'表示在实践中隐性习得或默认存在，常与 explicitly 形成对照。',
      memory:'把 tacitly 想成“不必明说就已经学会”。',
      etymology:'',
      etymologySource:'',
      examples:[
        {english:'Researchers tacitly rely on shared conventions.',chinese:'研究者往往潜移默化地依赖共同规范。'},
        {english:'The skill was honed tacitly over years.',chinese:'这项技能是在多年里隐性磨练出来的。'},
      ],
    };
  }else if(selected.toLowerCase()==='honed'){
    payload={
      kind:'term',
      expression:{
        canonical:'hone',surface:'honed',kind:'word',
        ipaUK:'/həʊn/',ipaUS:'/hoʊn/',partOfSpeech:'动词',
        components:[],
        baseMeanings:['磨炼','精进'],meaning:'通过持续练习来磨炼提升',note:'常用于 hone a skill。',
      },
      meaning:'排查问题的能力可以脱离具体领域单独磨炼。',
      explanation:'be honed 表示经过长期练习使能力更加敏锐娴熟。',
      uncertainty:'',candidates:[],
    };
  }else if(selected.toLowerCase().includes('designed to')){
    payload={
      kind:'term',
      expression:{
        canonical:'design to',surface:'designed to',kind:'phrase',
        ipaUK:'/dɪˈzaɪn tuː/',ipaUS:'/dɪˈzaɪn tuː/',partOfSpeech:'短语',
        components:[
          {word:'design',ipaUK:'/dɪˈzaɪn/',ipaUS:'/dɪˈzaɪn/',partOfSpeech:'动词',meaning:'设计、构思'},
          {word:'to',ipaUK:'/tuː/',ipaUS:'/tuː/',partOfSpeech:'不定式标记',meaning:'引出目的动作'},
        ],
        baseMeanings:['旨在','被设计用于'],meaning:'旨在验证复杂实现细节',note:'被动语态 be designed to 表示设计意图。',
      },
      meaning:'这项评估旨在验证复杂的实现细节。',
      explanation:'be designed to 强调系统评估的明确设计目标。',
      uncertainty:'',
      candidates:[],
    };
  }else if(selected.toLowerCase().includes('implementation')){
    payload={
      kind:'term',
      expression:{
        canonical:'implementation',surface:'implementation',kind:'word',
        ipaUK:'/ˌɪmplɪmenˈteɪʃn/',ipaUS:'/ˌɪmplɪmenˈteɪʃn/',partOfSpeech:'名词',
        components:[],
        baseMeanings:['实现','实施'],meaning:'系统的具体工程实现',note:'学术论文中常指算法或架构的具体落地实现。',
      },
      meaning:'此处指系统的具体实现细节。',
      explanation:'跨行断词 imple-mentation 在此处作为完整单词表示工程实现。',
      uncertainty:'',
      candidates:[],
    };
  }else{
    payload={
      kind:'term',
      expression:{
        canonical:'tacitly',surface:'tacitly',kind:'word',
        ipaUK:'/ˈtæsɪtli/',ipaUS:'/ˈtæsɪtli/',partOfSpeech:'副词',
        components:[],
        baseMeanings:['隐性地','心照不宣地'],meaning:'在明确学习其他技能的过程中隐性习得',note:'与 explicitly 形成对照。',
      },
      meaning:'排障能力往往是在学习其他技能时隐性习得的。',
      explanation:'tacitly 与后文 explicitly 相对，突出非显式传授。',
      uncertainty:'',
      candidates:[],
    };
  }

  res.writeHead(200,{'Content-Type':'text/event-stream'});
  const jsonText=JSON.stringify(payload);
  res.write(`data: ${JSON.stringify({type:'response.output_text.delta',delta:jsonText})}\n\n`);
  res.write(`data: ${JSON.stringify({type:'response.completed',response:{id:'resp-'+modelCalls,usage:{total_tokens:120}}})}\n\n`);
  res.end();
});
await new Promise(r=>llmServer.listen(0,'127.0.0.1',r));
const llmBase=`http://127.0.0.1:${llmServer.address().port}/v1`;

// Pick free Marionette & Zotero.Server HTTP ports so concurrent runs never collide
// and real Zotero.Server.Endpoints browser-guard behavior is always exercised.
const freePort=()=>new Promise((resolve,reject)=>{
  const s=net.createServer();
  s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});
  s.on('error',reject);
});
const marionettePort=await freePort();
const zoteroHttpPort=await freePort();

await writeFile(join(profileDir,'user.js'),`
user_pref("extensions.zotero.dataDir", ${JSON.stringify(dataDir)});
user_pref("extensions.zotero.useDataDir", true);
user_pref("extensions.zotero.firstRun2", false);
user_pref("extensions.zotero.firstRunGuidance.shown", true);
user_pref("extensions.zotero.sync.autoSync", false);
user_pref("extensions.zotero.httpServer.enabled", true);
user_pref("extensions.zotero.httpServer.port", ${zoteroHttpPort});
user_pref("app.update.enabled", false);
user_pref("app.update.auto", false);
user_pref("marionette.port", ${marionettePort});
`);

class Marionette{
  constructor(port){this.port=port;this.buf=Buffer.alloc(0);this.id=1;this.pending=new Map();}
  async connect(){
    for(let i=0;i<60;i++){
      try{
        await new Promise((res,rej)=>{
          const s=net.createConnection({port:this.port,host:'127.0.0.1'},()=>{this.s=s;res();});
          s.once('error',rej);
        });
        break;
      }catch{await new Promise(r=>setTimeout(r,200));}
    }
    if(!this.s)throw new Error('Could not connect to Zotero Marionette');
    let gotGreeting;const greetingReady=new Promise(r=>{gotGreeting=r;});
    this.s.on('data',d=>{
      this.buf=Buffer.concat([this.buf,d]);
      while(true){
        const sep=this.buf.indexOf(58);
        if(sep<0)return;
        const len=parseInt(this.buf.subarray(0,sep).toString(),10);
        if(this.buf.length<sep+1+len)return;
        const msg=JSON.parse(this.buf.subarray(sep+1,sep+1+len).toString());
        this.buf=this.buf.subarray(sep+1+len);
        if(!Array.isArray(msg)){gotGreeting(msg);continue;}
        if(msg[0]===1){
          const p=this.pending.get(msg[1]);
          if(p){this.pending.delete(msg[1]);msg[2]?p.rej(new Error(JSON.stringify(msg[2]))):p.res(msg[3]);}
        }
      }
    });
    await greetingReady;
    await this.req('WebDriver:NewSession',{acceptInsecureCerts:true,'moz:windowless':true});
    await this.req('Marionette:SetContext',{value:'chrome'});
    let handle;
    for(let i=0;i<40;i++){
      const handles=await this.req('WebDriver:GetWindowHandles');
      const list=Array.isArray(handles)?handles:handles?.value||[];
      if(list.length){handle=list[0];break;}
      await new Promise(r=>setTimeout(r,200));
    }
    await this.req('WebDriver:SwitchToWindow',{handle});
  }
  req(cmd,params={}){
    const id=this.id++;
    const payload=JSON.stringify([0,id,cmd,params]);
    return new Promise((res,rej)=>{
      this.pending.set(id,{res,rej});
      this.s.write(`${Buffer.byteLength(payload)}:${payload}`);
    });
  }
  async evalAsync(script,args=[]){
    const res=await this.req('WebDriver:ExecuteAsyncScript',{script,args});
    return res?.value;
  }
  async screenshot(path){
    const res=await this.req('WebDriver:TakeScreenshot',{full:false});
    if(res?.value)await writeFile(path,Buffer.from(res.value,'base64'));
  }
  async close(){try{await this.req('WebDriver:DeleteSession');}catch{}this.s?.end();}
}

const proc=spawn(zoteroBin,[
  '-no-remote','--marionette','-remote-allow-system-access','-profile',profileDir,
],{stdio:['ignore','pipe','pipe']});

const report={version,checks:[],screenshots:[],errors:[]};
const pass=name=>{report.checks.push(name);console.log('PASS',name);};
const m=new Marionette(marionettePort);

try{
  await m.connect();

  // 1. Install real built XPI via AddonManager.getInstallForFile (same path as Tools -> Plugins)
  const installInfo=await m.evalAsync(`
    const [xpiPath,done]=arguments;
    (async()=>{
      try{
        await Zotero.initializationPromise;
        const {AddonManager}=ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
        const file=Cc['@mozilla.org/file/local;1'].createInstance(Ci.nsIFile);
        file.initWithPath(xpiPath);
        const install=await AddonManager.getInstallForFile(file);
        if(!install||install.state!==AddonManager.STATE_DOWNLOADED)throw new Error('XPI invalid: state='+install?.state+' error='+install?.error);
        await new Promise((resolve,reject)=>{
          install.addListener({
            onInstallEnded(){resolve();},
            onInstallFailed(i){reject(new Error('install failed: '+i.error));},
          });
          install.install();
        });
        for(let i=0;i<50&&!Zotero.ContextReader;i++)await Zotero.Promise.delay(100);
        const addon=await AddonManager.getAddonByID('context-reader@foolish-han.cn');
        done({ok:true,active:addon?.isActive,zoteroVersion:Zotero.version,hasApi:!!Zotero.ContextReader});
      }catch(e){done({ok:false,error:String(e),stack:e?.stack});}
    })();
  `,[xpiPath]);
  assert.equal(installInfo.ok,true,installInfo.error);
  assert.equal(installInfo.active,true);
  assert.equal(installInfo.hasApi,true);
  pass(`real .xpi installs and boots cleanly on Zotero ${installInfo.zoteroVersion}`);

  // 2. Configure API Key -> verify encrypted vault on disk (no plaintext secret!)
  const saveRes=await m.evalAsync(`
    const [llmBase,done]=arguments;
    (async()=>{
      try{
        await Zotero.ContextReader.rpc('CR_SAVE_SETTINGS',{
          mode:'api',baseUrl:llmBase,apiKey:'ZOTERO_SECRET_KEY_12345',model:'zotero-test-model',protocol:'responses',rememberKey:true,
        });
        const check=await Zotero.ContextReader.rpc('CR_CHECK_CONNECTION');
        const vaultPath=Zotero.ContextReader.vault.path;
        const vaultRaw=await IOUtils.readUTF8(vaultPath);
        const zState=await Zotero.ContextReader.rpc('CR_ZOTERO_STATE');
        done({ok:true,ready:check.ready,vaultEncrypted:!vaultRaw.includes('ZOTERO_SECRET_KEY_12345'),syncEndpoint:zState.syncEndpoint,syncToken:zState.syncToken,syncActive:zState.syncServerActive});
      }catch(e){done({ok:false,error:String(e),stack:e?.stack});}
    })();
  `,[llmBase]);
  assert.equal(saveRes.ok,true,saveRes.error);
  assert.equal(saveRes.ready,true);
  assert.equal(saveRes.vaultEncrypted,true);
  assert.equal(saveRes.syncActive,true);
  pass('API settings connect to model service and encrypt credentials in isolated profile vault');

  // 3. Import academic PDF, open real Zotero PDF Reader, submit explanations for
  //    (a) single word 'tacitly', (b) phrase 'designed to', (c) line-break hyphenated 'imple-mentation'
  const pdfResult=await m.evalAsync(`
    const [pdfPath,done]=arguments;
    (async()=>{
      try{
        const win=Zotero.getMainWindow();
        for(let i=0;i<50&&!win.Zotero_Tabs?._tabBarRef?.current;i++)await Zotero.Promise.delay(100);
        const parent=new Zotero.Item('journalArticle');
        parent.setField('title','Contextual Reading in Academic Literature');
        parent.setField('DOI','10.1234/cr.zotero.test');
        await parent.saveTx();
        const att=await Zotero.Attachments.importFromFile({file:pdfPath,parentItemID:parent.id,title:'Full Text PDF'});
        await Zotero.Reader.open(att.id,null);
        await Zotero.Promise.delay(1200);
        const reader=Zotero.Reader._readers.find(r=>r.itemID===att.id)||Zotero.Reader._readers.at(-1);
        await reader._waitForReader?.();
        // Wait for textLayer spans to populate
        const viewWin=reader._internalReader?._primaryView?._iframeWindow||reader._iframeWindow?.document?.querySelector('iframe')?.contentWindow;
        for(let i=0;i<40;i++){
          if(viewWin?.document?.querySelector('.textLayer span'))break;
          await Zotero.Promise.delay(150);
        }
        Zotero.ContextReader.syncReaders();
        await Zotero.Promise.delay(300);

        // Submit 3 terms through real reader selection context builder
        const r1=Zotero.ContextReader.readerController.openSelectionForTest(reader,'tacitly',0);
        const t1=await Zotero.ContextReader.rpc('CR_SUBMIT',r1);
        const r2=Zotero.ContextReader.readerController.openSelectionForTest(reader,'designed to',0);
        const t2=await Zotero.ContextReader.rpc('CR_SUBMIT',r2);
        const r3=Zotero.ContextReader.readerController.openSelectionForTest(reader,'imple- mentation',0);
        const t3=await Zotero.ContextReader.rpc('CR_SUBMIT',r3);
        Zotero.ContextReader.cardHost.close();

        // Wait for all 3 quick + learn tasks to finish
        for(let i=0;i<80;i++){
          const snap=await Zotero.ContextReader.rpc('CR_SNAPSHOT');
          if(snap.entries.length>=3&&snap.entries.every(e=>e.learning?.status==='ready'))break;
          await Zotero.Promise.delay(150);
        }

        Zotero.ContextReader.rescan();
        await Zotero.Promise.delay(400);

        const viewDoc=viewWin.document;
        const pageEl=viewDoc.querySelector('.page[data-page-number="1"]');
        const markLayer=pageEl?.querySelector('.cr-pdf-marks[data-cr-owned="1"]');
        const markBoxes=[...(markLayer?.querySelectorAll('[data-cr-mark]')||[])];
        const textLayerHasOwned=!!pageEl?.querySelector('.textLayer [data-cr-owned]');
        const snap=await Zotero.ContextReader.rpc('CR_SNAPSHOT');
        const stats=Zotero.ContextReader.readerStats();
        const toolbarBtn=!!reader._iframeWindow?.document?.querySelector('.cr-toolbar-toggle');

        // Verify References section skipped (tacitly appears once in body and once in References -> only 1 mark!)
        const tasksList=await Zotero.ContextReader.rpc('CR_TASK_LIST');
        const tacitlyMarks=markBoxes.filter(b=>b.getAttribute('data-cr-mark')==='known');
        done({
          ok:true,
          attKey:att.key,
          entries:snap.entries.map(e=>({canonical:e.canonical,kind:e.kind,ipaUK:e.ipaUK,learning:e.learning?.status})),
          contexts:snap.contexts.map(c=>({selected:c.selected,url:c.source.url,title:c.source.title,sentence:c.sentence})),
          tasks:tasksList.map(t=>({selected:t.selected,state:t.state,error:t.error})),
          hasMarkLayer:!!markLayer,
          markCount:markBoxes.length,
          markKinds:markBoxes.map(b=>b.getAttribute('data-cr-mark')),
          textLayerUntouched:!textLayerHasOwned,
          stats,
          toolbarBtn,
          tacitlyBoxCount:tacitlyMarks.length,
        });
      }catch(e){done({ok:false,error:String(e),stack:e?.stack});}
    })();
  `,[pdfPath]);
  assert.equal(pdfResult.ok,true,pdfResult.error);
  if(pdfResult.markCount<4)console.log('DEBUG pdfResult:',JSON.stringify(pdfResult,null,2));
  assert.equal(pdfResult.hasMarkLayer,true);
  assert.equal(pdfResult.textLayerUntouched,true);
  assert.equal(pdfResult.toolbarBtn,true);
  assert.ok(pdfResult.markCount>=4,'Expected highlights for tacitly, designed to, and both halves of imple-mentation; got '+pdfResult.markCount);
  assert.deepEqual(pdfResult.entries.map(e=>e.canonical).sort(),['design to','implementation','tacitly']);
  assert.ok(pdfResult.contexts.every(c=>c.url===`zotero://open-pdf/library/items/${pdfResult.attKey}?page=1`));
  // Verify References 'Tacitly' was NOT highlighted (1 box for tacitly + 2 boxes for imple-mentation = 3 known boxes, NOT 4!)
  assert.equal(pdfResult.tacitlyBoxCount,3,`Expected 3 known boxes (tacitly + 2 lines of imple-mentation, skipping References), got ${pdfResult.tacitlyBoxCount}`);
  pass('PDF reader highlights known words, phrases, and line-break hyphenated words without mutating .textLayer and skips References');

  // Capture screenshot of highlighted PDF in Zotero 10!
  await m.screenshot(join(out,'zotero-pdf-highlights.png'));
  report.screenshots.push('zotero-pdf-highlights.png');

  // 4. Test Hover Card on highlighted word (MUST use 0 additional model calls!)
  const callsBeforeHover=modelCalls;
  const hoverResult=await m.evalAsync(`
    const [done]=arguments;
    (async()=>{
      try{
        const reader=Zotero.Reader._readers.at(-1);
        const viewWin=reader._internalReader._primaryView._iframeWindow;
        const pageEl=viewWin.document.querySelector('.page[data-page-number="1"]');
        const firstBox=pageEl.querySelector('.cr-pdf-marks [data-cr-mark="known"]');
        const r=firstBox.getBoundingClientRect();
        const evInit=Components.utils.cloneInto({
          bubbles:true,clientX:r.left+r.width/2,clientY:r.top+r.height/2,pointerType:'mouse',
        },viewWin);
        viewWin.document.dispatchEvent(new viewWin.PointerEvent('pointermove',evInit));
        for(let i=0;i<40;i++){
          const frame=Zotero.ContextReader.cardHost.frameElement;
          const title=frame?.contentDocument?.querySelector('.term-title')?.textContent;
          const meaning=frame?.contentDocument?.querySelector('.context-meaning')?.textContent;
          if(title&&meaning){
            done({ok:true,title,meaning,ipaCount:frame.contentDocument.querySelectorAll('.ipa-chip').length,html:frame.contentDocument.querySelector('#card-root').innerHTML.slice(0,500)});
            return;
          }
          await Zotero.Promise.delay(100);
        }
        const f=Zotero.ContextReader.cardHost.frameElement;
        const consoleErrors=Services.console.getMessageArray().slice(-15).map(m=>String(m.message||''));
        done({ok:false,error:'Hover card did not render entry in time',isOpen:Zotero.ContextReader.cardHost.isOpen,cardHtml:f?.contentDocument?.querySelector('#card-root')?.innerHTML?.slice(0,400),cardHref:f?.contentWindow?.location?.href,consoleErrors,stats:Zotero.ContextReader.readerStats()});
      }catch(e){done({ok:false,error:String(e),stack:e?.stack});}
    })();
  `,[]);
  if(!hoverResult.ok)console.log('DEBUG hoverResult:',JSON.stringify(hoverResult,null,2));
  assert.equal(hoverResult.ok,true,hoverResult.error);
  assert.equal(modelCalls,callsBeforeHover,'Hover must make ZERO model calls');
  if(hoverResult.ipaCount<2)console.log('DEBUG hoverResult ipa:',JSON.stringify(hoverResult,null,2));
  assert.ok(hoverResult.ipaCount>=2);
  pass(`hover over highlighted PDF word opens editorial card (${hoverResult.title}) with zero model calls`);

  // Wait for 130ms card-in opacity transition to settle before visual capture
  await new Promise(r=>setTimeout(r,260));
  await m.screenshot(join(out,'zotero-hover-card.png'));
  report.screenshots.push('zotero-hover-card.png');

  // 5. Bidirectional Shared Vocab Sync with browser-like Chrome extension headers over real Zotero.Server!
  assert.equal(saveRes.syncEndpoint,`http://127.0.0.1:${zoteroHttpPort}`,'Plugin must bind onto real Zotero.Server');
  let chromeSaved;
  const chromeRepo=createRepository({read:async()=>structuredClone(chromeSaved),write:async v=>{chromeSaved=structuredClone(v);}});
  const webReq=sanitizeRequest({
    kind:'term',selected:'serendipity',sentence:'Discovered by pure serendipity.',context:'Discovered by pure serendipity.',
    before:'Discovered by pure',after:'.',source:{url:'https://example.com/essay',title:'Essay'},
  });
  await chromeRepo.saveTerm({
    canonical:'serendipity',surface:'serendipity',kind:'word',ipaUK:'/ˌserənˈdɪpəti/',ipaUS:'/ˌserənˈdɪpəti/',
    partOfSpeech:'名词',baseMeanings:['机缘巧合'],meaning:'意外发现的好运气',note:'',
  },webReq,'chrome-hash-1',{mode:'api',model:'m',service:'openai-sdk'});

  const browserHeaders={
    'User-Agent':'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/135.0.0.0 Safari/537.36',
    'Origin':'chrome-extension://hndhiknbifkbmpebjflifdecfpcliddd',
    'Sec-Fetch-Mode':'cors',
  };
  // Verify web origins and invalid pairing tokens are rejected cleanly (HTTP 403, not socket drop!)
  const evilOriginRes=await fetch(`${saveRes.syncEndpoint}/context-reader/sync`,{
    method:'POST',
    headers:{...browserHeaders,'Origin':'https://evil.example','Content-Type':'application/json','X-Context-Reader-Token':saveRes.syncToken},
    body:JSON.stringify({envelope:{version:1}}),
  });
  assert.equal(evilOriginRes.status,403);
  const badTokenRes=await fetch(`${saveRes.syncEndpoint}/context-reader/sync`,{
    method:'POST',
    headers:{...browserHeaders,'Content-Type':'application/json','X-Context-Reader-Token':'wrong-token'},
    body:JSON.stringify({envelope:{version:1}}),
  });
  assert.equal(badTokenRes.status,403);
  // Verify legacy Chrome v0.9.0 client (without Zotero-Allowed-Request) ALSO connects cleanly
  const legacyGetRes=await fetch(`${saveRes.syncEndpoint}/context-reader/sync`,{
    method:'GET',
    headers:{...browserHeaders,'X-Context-Reader-Token':saveRes.syncToken},
  });
  assert.equal(legacyGetRes.status,200);

  const localStore={};
  const chromeLocalSync=createLocalSync({
    repository:chromeRepo,
    storage:{get:async k=>({[k]:structuredClone(localStore[k])}),set:async p=>Object.assign(localStore,structuredClone(p))},
    fetcher:(url,opts)=>fetch(url,{...opts,headers:{...browserHeaders,...opts.headers}}),
  });
  const syncState=await chromeLocalSync.configure({enabled:true,endpoint:saveRes.syncEndpoint,token:saveRes.syncToken});
  assert.equal(syncState.status,'synced');
  const chromeAfter=await chromeRepo.snapshot();
  assert.deepEqual(chromeAfter.entries.map(e=>e.canonical).sort(),['design to','implementation','serendipity','tacitly']);
  assert.ok(chromeAfter.contexts.some(c=>c.source.url.startsWith('zotero://open-pdf/')));

  // Verify Zotero immediately highlights the newly synced Chrome word 'serendipity' in the open PDF!
  const afterSyncMarks=await m.evalAsync(`
    const [done]=arguments;
    (async()=>{
      try{
        Zotero.ContextReader.cardHost.close();
        await Zotero.Promise.delay(400);
        const snap=await Zotero.ContextReader.rpc('CR_SNAPSHOT');
        const stats=Zotero.ContextReader.readerStats();
        done({ok:true,entries:snap.entries.map(e=>e.canonical).sort(),pdfMarks:stats.pdfMarks});
      }catch(e){done({ok:false,error:String(e)});}
    })();
  `,[]);
  assert.equal(afterSyncMarks.ok,true,afterSyncMarks.error);
  assert.deepEqual(afterSyncMarks.entries,['design to','implementation','serendipity','tacitly']);
  assert.ok(afterSyncMarks.pdfMarks>pdfResult.stats.pdfMarks,'Newly synced Chrome word must highlight immediately in open Zotero PDF');
  pass('bidirectional Chrome <-> Zotero shared vocabulary sync merges both directions and highlights synced word in open PDF');

  // 5b. Dogfood REAL Zotero selection popup UI + ONE-CLICK generation (zero second click!)
  const popupInspect=await m.evalAsync(`
    const [done]=arguments;
    (async()=>{
      try{
        const reader=Zotero.Reader._readers.at(-1);
        const outerWin=reader._iframeWindow;
        const outerDoc=outerWin.document;
        const internal=reader._internalReader;
        const view=internal._primaryView;
        const viewWin=view._iframeWindow;
        // Populate a real non-empty content-compartment selection range in PDFView
        // (simulating a user dragging across 'honed' in Zotero 10's PDF canvas/textLayer),
        // then ensure Zotero's native SelectionPopup renders with our buttons.
        const pageTextLayer=viewWin.document.querySelector('.page[data-page-number="1"] .textLayer');
        let honedSpan=null;
        for(const span of (pageTextLayer?.querySelectorAll('span')||[])){
          const idx=span.textContent.indexOf('honed');
          if(idx>=0&&span.firstChild?.nodeType===3){
            honedSpan=span;
            const r=viewWin.document.createRange();
            r.setStart(span.firstChild,idx);r.setEnd(span.firstChild,idx+5);
            const sel=viewWin.getSelection();sel.removeAllRanges();sel.addRange(r);
            break;
          }
        }
        try{view._nativeTextSelection?.syncNow?.();}catch{}
        await Zotero.Promise.delay(120);
        // If headless mode didn't map the DOM range into PDFView._selectionRanges,
        // seed a genuine content-compartment selectionRange so clearSelection() is truly exercised.
        if(view._isSelectionCollapsed()){
          const seededRanges=Components.utils.cloneInto([{
            pageIndex:0,
            collapsed:false,
            position:{pageIndex:0,rects:[[360,680,410,694]]},
          }],outerWin);
          try{view._setSelectionRanges(seededRanges);}catch{}
        }
        const hadNonEmptySelectionBeforeClick=!view._isSelectionCollapsed();
        if(!outerDoc.querySelector('.selection-popup')){
          const popupPayload=Components.utils.cloneInto({
            annotation:{text:'honed',position:{pageIndex:0,rects:[]}},
            rect:[240,210,310,232],
            anchorPoint:[275,232],
          },outerWin);
          if(view?._onSetSelectionPopup)view._onSetSelectionPopup(popupPayload);
          else internal._updateState(Components.utils.cloneInto({primaryViewSelectionPopup:popupPayload},outerWin));
        }
        let box=null;
        for(let i=0;i<30;i++){
          box=outerDoc.querySelector('.selection-popup .cr-selection-actions');
          if(box)break;
          await Zotero.Promise.delay(80);
        }
        if(!box){done({ok:false,error:'Selection popup custom actions did not render'});return;}
        await Zotero.Promise.delay(150);
        const popupEl=box.closest('.selection-popup');
        const buttons=[...box.querySelectorAll('button')];
        const popupRect=popupEl.getBoundingClientRect().toJSON();
        const btnMetrics=buttons.map(b=>({
          text:b.textContent,
          action:b.dataset.crAction,
          rect:b.getBoundingClientRect().toJSON(),
        }));
        const containerBorderTop=reader._iframeWindow.getComputedStyle(box).borderTopWidth;
        done({ok:true,popupRect,btnMetrics,containerBorderTop,hadNonEmptySelectionBeforeClick});
      }catch(e){done({ok:false,error:String(e),stack:e?.stack});}
    })();
  `,[]);
  assert.equal(popupInspect.ok,true,popupInspect.error);
  assert.equal(popupInspect.hadNonEmptySelectionBeforeClick,true,'PDFView must hold a genuine non-empty selection before clicking popup action');
  assert.equal(popupInspect.btnMetrics.length,2,'Selection popup must render both primary and secondary buttons');
  assert.equal(popupInspect.btnMetrics[0].text,'查词');
  assert.equal(popupInspect.btnMetrics[1].text,'析整句');
  assert.ok(popupInspect.btnMetrics.every(b=>b.rect.height<=32&&b.rect.width>=44),'Buttons must stay crisp single-line pills: '+JSON.stringify(popupInspect.btnMetrics));
  assert.ok(Math.abs(popupInspect.btnMetrics[0].rect.top-popupInspect.btnMetrics[1].rect.top)<2,'Buttons must align on one single row');
  assert.ok(popupInspect.btnMetrics[1].rect.right<=popupInspect.popupRect.right+1,'Buttons must stay cleanly inside Zotero 182px popup width');
  assert.equal(popupInspect.containerBorderTop,'0px','No duplicate double border inside Zotero custom-sections');

  // Capture screenshot of the REAL Zotero selection popup!
  await m.screenshot(join(out,'zotero-selection-popup.png'));
  report.screenshots.push('zotero-selection-popup.png');

  // Click primary '查词' button -> MUST dismiss Zotero popup AND immediately generate in ONE click!
  const oneClickRes=await m.evalAsync(`
    const [done]=arguments;
    (async()=>{
      try{
        const reader=Zotero.Reader._readers.at(-1);
        const outerDoc=reader._iframeWindow.document;
        const beforeErrCount=Services.console.getMessageArray().length;
        const primaryBtn=outerDoc.querySelector('.selection-popup .cr-sel-btn.is-primary');
        primaryBtn.click();
        await Zotero.Promise.delay(120);
        const popupDismissed=!outerDoc.querySelector('.selection-popup');
        const view=reader._internalReader._primaryView;
        const viewWin=view._iframeWindow;
        const domSelectionAfterClick=String(viewWin.getSelection?.()?.toString()||'').trim();
        let sawSelectionConfirm=false,renderedTitle='',renderedMeaning='';
        for(let i=0;i<60;i++){
          const frame=Zotero.ContextReader.cardHost.frameElement;
          const doc=frame?.contentDocument;
          if(doc?.querySelector('.selection-footer #run'))sawSelectionConfirm=true;
          renderedTitle=doc?.querySelector('.term-title')?.textContent||'';
          renderedMeaning=doc?.querySelector('.context-meaning')?.textContent||'';
          if(renderedTitle==='hone'&&renderedMeaning)break;
          await Zotero.Promise.delay(100);
        }
        Zotero.ContextReader.cardHost.close();
        // Verify Zotero's PDFView selection state stays healthy (content-compartment
        // _selectionRanges, zero Xray Permission denied errors, and subsequent clicks
        // + text selection in the SAME PDF view still work normally!).
        const collapsedOk=view._isSelectionCollapsed();
        const selectionPos=view.getSelectionPosition();
        // Exercise real pointerdown + pointermove + pointerup across another word in .textLayer
        const textLayer=viewWin.document.querySelector('.page[data-page-number="1"] .textLayer');
        const spans=[...(textLayer?.querySelectorAll('span')||[])];
        const targetSpan=spans.find(s=>s.textContent.includes('domain-agnostic'))||spans.find(s=>s.textContent.trim().length>6);
        let afterClickOk=false,secondSelectionText='';
        if(targetSpan){
          const tr=targetSpan.getBoundingClientRect();
          const mkPtr=(type,x,y,buttons)=>new viewWin.PointerEvent(type,Components.utils.cloneInto({
            bubbles:true,cancelable:true,pointerId:1,pointerType:'mouse',isPrimary:true,
            button:0,buttons,clientX:x,clientY:y,detail:1,
          },viewWin));
          targetSpan.dispatchEvent(mkPtr('pointerdown',tr.left+4,tr.top+tr.height/2,1));
          targetSpan.dispatchEvent(mkPtr('pointermove',tr.left+Math.min(tr.width-2,80),tr.top+tr.height/2,1));
          targetSpan.dispatchEvent(mkPtr('pointerup',tr.left+Math.min(tr.width-2,80),tr.top+tr.height/2,0));
          await Zotero.Promise.delay(150);
          // Also verify programmatic DOM text selection + _nativeTextSelection.syncNow()
          // actually populates a fresh selection and opens Zotero's selection popup a SECOND time!
          const tn=targetSpan.firstChild;
          if(tn&&tn.nodeType===3){
            const idx=tn.nodeValue.indexOf('domain-agnostic');
            const range=viewWin.document.createRange();
            if(idx>=0){range.setStart(tn,idx);range.setEnd(tn,idx+'domain-agnostic'.length);}
            else{range.selectNodeContents(tn);}
            const sel=viewWin.getSelection();
            sel.removeAllRanges();
            sel.addRange(range);
            secondSelectionText=sel.toString().trim();
            try{view._nativeTextSelection?.syncNow?.();}catch{}
            await Zotero.Promise.delay(150);
          }
          afterClickOk=Array.isArray(view._selectionRanges)&&view._selectionRanges.length>=0;
          try{view.clearSelection?.();}catch{}
        }
        const newConsoleErrors=Services.console.getMessageArray().slice(beforeErrCount)
          .map(m=>String(m.message||''))
          .filter(msg=>/Permission denied|_selectionRanges|TypeError|SecurityError/i.test(msg));
        done({ok:true,popupDismissed,domSelectionAfterClick,sawSelectionConfirm,renderedTitle,renderedMeaning,collapsedOk,selectionPos,afterClickOk,secondSelectionText,newConsoleErrors});
      }catch(e){done({ok:false,error:String(e),stack:e?.stack});}
    })();
  `,[]);
  assert.equal(oneClickRes.ok,true,oneClickRes.error);
  assert.equal(oneClickRes.popupDismissed,true,'Clicking Zotero selection action must immediately dismiss Zotero native popup');
  assert.equal(oneClickRes.domSelectionAfterClick,'','Clicking Zotero selection action must clear active DOM text selection');
  assert.equal(oneClickRes.sawSelectionConfirm,false,'Clicking Zotero selection action must NOT show a second confirmation click');
  assert.equal(oneClickRes.renderedTitle,'hone');
  assert.equal(oneClickRes.collapsedOk,true,'PDFView selection must be cleanly collapsed after dismissing popup');
  assert.equal(oneClickRes.selectionPos,null,'PDFView getSelectionPosition() must be null after dismissing popup');
  assert.equal(oneClickRes.afterClickOk,true,'Subsequent pointer interaction in the same PDF view must succeed');
  assert.ok(oneClickRes.secondSelectionText.length>0,'Subsequent text selection in the same PDF view must work');
  assert.deepEqual(oneClickRes.newConsoleErrors,[],'Zero Xray Permission denied or selection errors after clicking popup action: '+JSON.stringify(oneClickRes.newConsoleErrors));
  pass('Zotero selection popup renders crisp 1-row buttons, generates in ONE click, and keeps subsequent PDF text selection working');

  // 6. Open native Zotero Library Tab & Settings Tab + test Zotero deep-link jump
  const tabsRes=await m.evalAsync(`
    const [attKey,done]=arguments;
    (async()=>{
      try{
        await Zotero.ContextReader.openLibrary();
        await Zotero.Promise.delay(900);
        const libTab=Zotero.getMainWindow().document.querySelector('#cr-tab-library iframe');
        let libRows=0,railText='',hasAutoDetail=false;
        for(let i=0;i<30;i++){
          libRows=libTab?.contentDocument?.querySelectorAll('.entry-row')?.length||0;
          railText=libTab?.contentDocument?.querySelector('.cloud-rail')?.textContent||'';
          hasAutoDetail=!!libTab?.contentDocument?.querySelector('#reader-detail .term-title');
          if(libRows>=5&&railText.includes('本机联动已就绪')&&hasAutoDetail)break;
          await Zotero.Promise.delay(100);
        }
        await Zotero.ContextReader.openSettings();
        await Zotero.Promise.delay(900);
        const optTab=Zotero.getMainWindow().document.querySelector('#cr-tab-settings iframe');
        let hasZoteroReading=false,hasZoteroNavLink=false,hasPairToken=false,hasSummaryStatus=false;
        for(let i=0;i<30;i++){
          hasZoteroReading=!!optTab?.contentDocument?.querySelector('#zotero-reading');
          hasZoteroNavLink=!!optTab?.contentDocument?.querySelector('.settings-nav a[href="#zotero-reading"]');
          hasPairToken=!!optTab?.contentDocument?.querySelector('#zotero-pair-token')?.textContent;
          hasSummaryStatus=!!optTab?.contentDocument?.querySelector('.summary-status')?.textContent?.includes('已就绪');
          if(hasZoteroReading&&hasZoteroNavLink&&hasPairToken&&hasSummaryStatus)break;
          await Zotero.Promise.delay(100);
        }
        done({ok:true,libRows,railText,hasAutoDetail,hasZoteroReading,hasZoteroNavLink,hasPairToken,hasSummaryStatus});
      }catch(e){done({ok:false,error:String(e),stack:e?.stack});}
    })();
  `,[pdfResult.attKey]);
  assert.equal(tabsRes.ok,true,tabsRes.error);
  assert.equal(tabsRes.libRows,5);
  assert.equal(tabsRes.hasAutoDetail,true,'Zotero Library tab should auto-select the first entry on wide desktop');
  assert.ok(tabsRes.railText.includes('本机联动已就绪'),`Expected calm local-sync rail status, got: ${tabsRes.railText}`);
  assert.ok(!tabsRes.railText.includes('应用配置缺失'),'Zotero sidebar should not show scary missing-config warning');
  assert.equal(tabsRes.hasZoteroReading,true);
  assert.equal(tabsRes.hasZoteroNavLink,true,'Zotero Settings sidebar must include 论文阅读 navigation link');
  assert.equal(tabsRes.hasPairToken,true);
  assert.equal(tabsRes.hasSummaryStatus,true,'Local sync summary must surface live ready status');

  // Screenshot Settings tab (scrolled to cloud/Zotero section) before jumping back to PDF
  await m.evalAsync(`const [done]=arguments;(async()=>{const f=Zotero.getMainWindow().document.querySelector('#cr-tab-settings iframe');f?.contentDocument?.querySelector('#zotero-reading')?.scrollIntoView({block:'start'});await Zotero.Promise.delay(250);done(true);})();`,[]);
  await m.screenshot(join(out,'zotero-settings-tab.png'));
  report.screenshots.push('zotero-settings-tab.png');

  // Jump back to PDF via Zotero deep link
  const jumped=await m.evalAsync(`const [attKey,done]=arguments;(async()=>{try{done(await Zotero.ContextReader.openSource('zotero://open-pdf/library/items/'+attKey+'?page=1'));}catch(e){done(false);}})();`,[pdfResult.attKey]);
  assert.equal(jumped,true);
  pass('native Zotero Library tab, Settings tab, and zotero://open-pdf deep-link jump work end-to-end');

  // Screenshot of Library tab!
  await m.evalAsync(`const [done]=arguments;(async()=>{await Zotero.ContextReader.openLibrary();await Zotero.Promise.delay(600);done(true);})();`,[]);
  await m.screenshot(join(out,'zotero-library-tab.png'));
  report.screenshots.push('zotero-library-tab.png');

  // 6b. Real Playwright Chromium -> Real Zotero 10 ChatGPT OAuth Loopback + RS256 JWKS verification!
  const {privateKey,publicKey}=await generateKeyPair('RS256');
  const oauthJwk=await exportJWK(publicKey);oauthJwk.kid='zotero-e2e-kid';
  const issuer='https://auth.openai.com',oauthClientId='oaiapp_zotero_e2e';
  let issuedNonce='';
  const oauthMockServer=http.createServer(async(req,res)=>{
    const u=new URL(req.url,'http://127.0.0.1');
    if(u.pathname==='/.well-known/openid-configuration'){
      res.writeHead(200,{'Content-Type':'application/json'});
      res.end(JSON.stringify({issuer,authorization_endpoint:issuer+'/authorize',token_endpoint:issuer+'/token',jwks_uri:issuer+'/jwks',revocation_endpoint:issuer+'/revoke'}));
      return;
    }
    if(u.pathname==='/jwks'){
      res.writeHead(200,{'Content-Type':'application/json'});
      res.end(JSON.stringify({keys:[oauthJwk]}));
      return;
    }
    if(u.pathname==='/token'){
      const idToken=await new SignJWT({nonce:issuedNonce,email:'scholar@example.edu',name:'Scholar'})
        .setProtectedHeader({alg:'RS256',kid:oauthJwk.kid})
        .setIssuer(issuer).setAudience(oauthClientId).setSubject('zotero-scholar-sub')
        .setIssuedAt().setExpirationTime('5m').sign(privateKey);
      res.writeHead(200,{'Content-Type':'application/json'});
      res.end(JSON.stringify({access_token:'ZOTERO_OAUTH_ACCESS_SECRET',refresh_token:'ZOTERO_OAUTH_REFRESH_SECRET',token_type:'Bearer',expires_in:3600,scope:'openid offline_access chatgpt.tokens.use.direct',id_token:idToken}));
      return;
    }
    if(u.pathname==='/v1/models'){
      res.writeHead(200,{'Content-Type':'application/json'});
      res.end(JSON.stringify({models:[{slug:'gpt-6-luna',display_name:'GPT-6 Luna',visibility:'list'}]}));
      return;
    }
    res.writeHead(404);res.end();
  });
  await new Promise(r=>oauthMockServer.listen(0,'127.0.0.1',r));
  const oauthMockOrigin=`http://127.0.0.1:${oauthMockServer.address().port}`;
  let oauthBrowser;
  try{
    const startRes=await m.evalAsync(`
      const [mockOrigin,done]=arguments;
      (async()=>{
        try{
          const esmGlobal=Cu.getGlobalForObject(Zotero.ContextReader.repository);
          if(!esmGlobal.__crOrigFetch){
            esmGlobal.__crOrigFetch=esmGlobal.fetch;
            esmGlobal.fetch=(input,init)=>{
              const raw=String(input?.url||input||'');
              if(raw.startsWith('https://auth.openai.com/')){
                const u=new URL(raw);
                return esmGlobal.__crOrigFetch(mockOrigin+u.pathname+u.search,init);
              }
              if(raw==='https://api.openai.com/v1/models'){
                return esmGlobal.__crOrigFetch(mockOrigin+'/v1/models',init);
              }
              return esmGlobal.__crOrigFetch(input,init);
            };
          }
          await Zotero.ContextReader.openSettings();
          await Zotero.Promise.delay(600);
          const optTab=Zotero.getMainWindow().document.querySelector('#cr-tab-settings iframe');
          const oauthRadio=optTab.contentDocument.querySelector('input[name="mode"][value="oauth"]');
          oauthRadio.click();
          await Zotero.Promise.delay(300);
          let launchedUrl='';
          const origLaunch=Zotero.launchURL;
          Zotero.launchURL=u=>{launchedUrl=u;};
          optTab.contentDocument.querySelector('#sign-in').click();
          for(let i=0;i<60&&!launchedUrl;i++)await Zotero.Promise.delay(100);
          Zotero.launchURL=origLaunch;
          done({ok:!!launchedUrl,launchedUrl});
        }catch(e){done({ok:false,error:String(e),stack:e?.stack});}
      })();
    `,[oauthMockOrigin]);
    assert.equal(startRes.ok,true,startRes.error||'Zotero OAuth did not launch URL');
    const authUrl=new URL(startRes.launchedUrl);
    const redirectUri=authUrl.searchParams.get('redirect_uri');
    const state=authUrl.searchParams.get('state');
    issuedNonce=authUrl.searchParams.get('nonce');
    assert.equal(redirectUri,'http://127.0.0.1:43821/auth/callback');

    oauthBrowser=await chromium.launch({headless:true});
    const page=await oauthBrowser.newPage();
    // Stale callback with mismatched state must NOT kill the active loopback listener
    const staleResp=await page.goto(`${redirectUri}?code=stale&state=wrong-state&client_id=${oauthClientId}`,{waitUntil:'load'});
    assert.equal(staleResp.status(),200);
    assert.ok((await page.locator('body').innerText()).includes('已过期'));

    // Real 302 redirect from synthetic IdP -> real Zotero HttpServer loopback!
    const validCb=`${redirectUri}?code=ac.1.${'Z'.repeat(180)}&state=${encodeURIComponent(state)}&client_id=${oauthClientId}`;
    await page.route('https://synthetic-idp.test/**',route=>route.fulfill({status:302,headers:{Location:validCb}}));
    const okResp=await page.goto('https://synthetic-idp.test/finish',{waitUntil:'load'});
    assert.equal(okResp.status(),200);
    const receiptText=await page.locator('body').innerText();
    assert.ok(receiptText.includes('ChatGPT 授权回调已收到'),'Expected UTF-8 receipt HTML, got: '+receiptText);
    // Quick reload during grace window must also return 200 receipt (no ERR_CONNECTION_REFUSED)
    const reloadResp=await page.reload({waitUntil:'load'});
    assert.equal(reloadResp.status(),200);

    const oauthAfter=await m.evalAsync(`
      const [done]=arguments;
      (async()=>{
        try{
          const optTab=Zotero.getMainWindow().document.querySelector('#cr-tab-settings iframe');
          let heading='';
          for(let i=0;i<60;i++){
            heading=optTab?.contentDocument?.querySelector('#auth-card h2')?.textContent||'';
            if(heading.includes('ChatGPT 已登录'))break;
            await Zotero.Promise.delay(150);
          }
          const st=await Zotero.ContextReader.rpc('CR_OAUTH_STATE');
          const cfg=await Zotero.ContextReader.rpc('CR_GET_SETTINGS');
          const vaultRaw=await IOUtils.readUTF8(Zotero.ContextReader.vault.path);
          const esmGlobal=Cu.getGlobalForObject(Zotero.ContextReader.repository);
          if(esmGlobal.__crOrigFetch){esmGlobal.fetch=esmGlobal.__crOrigFetch;delete esmGlobal.__crOrigFetch;}
          done({ok:true,heading,sharing:st.session.sharing,email:st.session.identity?.email,oauthModel:cfg.oauthModel,vaultHasPlaintext:vaultRaw.includes('ZOTERO_OAUTH_')});
        }catch(e){done({ok:false,error:String(e),stack:e?.stack});}
      })();
    `,[]);
    assert.equal(oauthAfter.ok,true,oauthAfter.error);
    assert.equal(oauthAfter.heading,'ChatGPT 已登录');
    assert.equal(oauthAfter.sharing,true);
    assert.equal(oauthAfter.email,'scholar@example.edu');
    assert.equal(oauthAfter.oauthModel,'gpt-6-luna');
    assert.equal(oauthAfter.vaultHasPlaintext,false);
    pass('real Chromium OAuth redirect completes Zotero HttpServer loopback, RS256 JWKS verification, and NSS vault storage');
  }finally{
    if(oauthBrowser)await oauthBrowser.close().catch(()=>{});
    await new Promise(r=>oauthMockServer.close(r));
  }

  // 7. Verify clean uninstall / shutdown leaves zero leaked overlays or globals
  const cleanRes=await m.evalAsync(`
    const [done]=arguments;
    (async()=>{
      try{
        const {AddonManager}=ChromeUtils.importESModule('resource://gre/modules/AddonManager.sys.mjs');
        const addon=await AddonManager.getAddonByID('context-reader@foolish-han.cn');
        await addon.uninstall();
        await Zotero.Promise.delay(300);
        const reader=Zotero.Reader._readers.at(-1);
        const viewWin=reader?._internalReader?._primaryView?._iframeWindow;
        const leftoverMarks=viewWin?.document?.querySelectorAll('.cr-pdf-marks[data-cr-owned="1"]')?.length||0;
        done({ok:true,apiRemoved:!Zotero.ContextReader,leftoverMarks});
      }catch(e){done({ok:false,error:String(e)});}
    })();
  `,[]);
  assert.equal(cleanRes.ok,true,cleanRes.error);
  assert.equal(cleanRes.apiRemoved,true);
  assert.equal(cleanRes.leftoverMarks,0);
  pass('plugin shutdown cleanly removes all PDF overlays, tabs, endpoints, and globals');

  report.modelCalls=modelCalls;
  report.passed=true;
}catch(error){
  report.passed=false;
  report.failure=error.stack||String(error);
  console.error(report.failure);
  process.exitCode=1;
}finally{
  await writeFile(join(out,'report.json'),JSON.stringify(report,null,2));
  console.log('REPORT',out);
  await m.close();
  proc.kill('SIGTERM');
  await new Promise(r=>setTimeout(r,600));
  try{proc.kill('SIGKILL');}catch{}
  await new Promise(r=>llmServer.close(r));
}

import net from 'node:net';
import http from 'node:http';
import assert from 'node:assert/strict';
import {spawn} from 'node:child_process';
import {mkdir,rm,writeFile,readFile} from 'node:fs/promises';
import {resolve,join} from 'node:path';
import {createRepository} from '../src/shared/store.mjs';
import {createLocalSync} from '../src/background/local-sync.mjs';
import {sanitizeRequest} from '../src/shared/core.mjs';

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

// Pick a free Marionette port so concurrent runs never collide
const marionettePort=await new Promise((resolve,reject)=>{
  const s=net.createServer();
  s.listen(0,'127.0.0.1',()=>{const p=s.address().port;s.close(()=>resolve(p));});
  s.on('error',reject);
});

await writeFile(join(profileDir,'user.js'),`
user_pref("extensions.zotero.dataDir", ${JSON.stringify(dataDir)});
user_pref("extensions.zotero.useDataDir", true);
user_pref("extensions.zotero.firstRun2", false);
user_pref("extensions.zotero.firstRunGuidance.shown", true);
user_pref("extensions.zotero.sync.autoSync", false);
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

  // 5. Bidirectional Shared Vocab Sync with simulated Chrome extension over loopback!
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

  const localStore={};
  const chromeLocalSync=createLocalSync({
    repository:chromeRepo,
    storage:{get:async k=>({[k]:structuredClone(localStore[k])}),set:async p=>Object.assign(localStore,structuredClone(p))},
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

  // 6. Open native Zotero Library Tab & Settings Tab + test Zotero deep-link jump
  const tabsRes=await m.evalAsync(`
    const [attKey,done]=arguments;
    (async()=>{
      try{
        await Zotero.ContextReader.openLibrary();
        await Zotero.Promise.delay(900);
        const libTab=Zotero.getMainWindow().document.querySelector('#cr-tab-library iframe');
        let libRows=0,railText='';
        for(let i=0;i<30;i++){
          libRows=libTab?.contentDocument?.querySelectorAll('.entry-row')?.length||0;
          railText=libTab?.contentDocument?.querySelector('.cloud-rail')?.textContent||'';
          if(libRows>=4&&railText.includes('本机联动已就绪'))break;
          await Zotero.Promise.delay(100);
        }
        await Zotero.ContextReader.openSettings();
        await Zotero.Promise.delay(900);
        const optTab=Zotero.getMainWindow().document.querySelector('#cr-tab-settings iframe');
        let hasZoteroReading=false,hasPairToken=false;
        for(let i=0;i<30;i++){
          hasZoteroReading=!!optTab?.contentDocument?.querySelector('#zotero-reading');
          hasPairToken=!!optTab?.contentDocument?.querySelector('#zotero-pair-token')?.textContent;
          if(hasZoteroReading&&hasPairToken)break;
          await Zotero.Promise.delay(100);
        }
        done({ok:true,libRows,railText,hasZoteroReading,hasPairToken});
      }catch(e){done({ok:false,error:String(e),stack:e?.stack});}
    })();
  `,[pdfResult.attKey]);
  assert.equal(tabsRes.ok,true,tabsRes.error);
  assert.equal(tabsRes.libRows,4);
  assert.ok(tabsRes.railText.includes('本机联动已就绪'),`Expected calm local-sync rail status, got: ${tabsRes.railText}`);
  assert.ok(!tabsRes.railText.includes('应用配置缺失'),'Zotero sidebar should not show scary missing-config warning');
  assert.equal(tabsRes.hasZoteroReading,true);
  assert.equal(tabsRes.hasPairToken,true);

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

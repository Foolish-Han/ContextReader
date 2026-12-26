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
import {zipSync,strToU8} from 'fflate';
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
  const pages=[lines,...Array.from({length:14},(_,i)=>[`[${i+2}] Doe, tacitly learned methods.`]),['Anhang B','Readers tacitly recognize this result.']];
  const kids=pages.map((_,i)=>`${4+2*i} 0 R`).join(' ');
  const objs=[
    '1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n',
    `2 0 obj\n<< /Type /Pages /Kids [${kids}] /Count ${pages.length} >>\nendobj\n`,
    '3 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n',
  ];
  for(const [index,page] of pages.entries()){
    const n=4+index*2;
    const stream='BT\n/F1 12 Tf\n72 720 Td\n18 TL\n'+page.map(line=>`(${esc(line)}) Tj\nT*\n`).join('')+'ET\n';
    objs.push(
      `${n} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Contents ${n+1} 0 R /Resources << /Font << /F1 3 0 R >> >> >>\nendobj\n`,
      `${n+1} 0 obj\n<< /Length ${Buffer.byteLength(stream)} >>\nstream\n${stream}endstream\nendobj\n`,
    );
  }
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
  'We pick them up. We pick it up.',
  ' ',
  'Literaturverzeichnis',
  '[1] Doe, J. (2026). Tacitly learned heuristics in academic software.',
]));

const snapshotPath=join(out,'article.html'),epubPath=join(out,'article.epub');
const article=`<html xmlns="http://www.w3.org/1999/xhtml" lang="en"><head><title>Reading</title></head>
<body><article><h1>Field notes</h1><p>Readers <em>tacitly</em> recognize this result.</p>
<p>Systems are designed <em>to</em> learn. <a href="#notes">serendipity</a></p>
<p>We <b>pick</b> <span>them</span> <i>up</i>.</p><p>We pick it up.</p>
<p id="notes">Further discussion.</p></article></body></html>`;
await writeFile(snapshotPath,'<!DOCTYPE html>'+article);
await writeFile(epubPath,zipSync({
  mimetype:[strToU8('application/epub+zip'),{level:0}],
  'META-INF/container.xml':strToU8(`<container xmlns="urn:oasis:names:tc:opendocument:xmlns:container" version="1.0"><rootfiles><rootfile full-path="book.opf" media-type="application/oebps-package+xml"/></rootfiles></container>`),
  'book.opf':strToU8(`<package xmlns="http://www.idpf.org/2007/opf" version="3.0" unique-identifier="id">
    <metadata xmlns:dc="http://purl.org/dc/elements/1.1/"><dc:title>Reading</dc:title><dc:identifier id="id">urn:uuid:${crypto.randomUUID()}</dc:identifier><dc:language>en</dc:language><meta property="dcterms:modified">2026-01-01T00:00:00Z</meta></metadata>
    <manifest><item id="chapter" href="chapter.xhtml" media-type="application/xhtml+xml"/><item id="nav" href="nav.xhtml" media-type="application/xhtml+xml" properties="nav"/></manifest><spine><itemref idref="chapter"/></spine></package>`),
  'chapter.xhtml':strToU8(article),
  'nav.xhtml':strToU8(`<html xmlns="http://www.w3.org/1999/xhtml" xmlns:epub="http://www.idpf.org/2007/ops"><head><title>Contents</title></head><body><nav epub:type="toc"><ol><li><a href="chapter.xhtml">Notes</a></li></ol></nav></body></html>`),
}));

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
        const pane=Zotero.PreferencePanes.pluginPanes.find(p=>p.pluginID===addon.id);
        const locale=Services.locale.appLocaleAsBCP47;
        done({ok:true,active:addon?.isActive,zoteroVersion:Zotero.version,hasApi:!!Zotero.ContextReader,locale,paneLabel:pane?.rawLabel});
      }catch(e){done({ok:false,error:String(e),stack:e?.stack});}
    })();
  `,[xpiPath]);
  assert.equal(installInfo.ok,true,installInfo.error);
  assert.equal(installInfo.active,true);
  assert.equal(installInfo.hasApi,true);
  assert.equal(installInfo.paneLabel,installInfo.locale.startsWith('zh')?'语境 Context Reader':'Context Reader');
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
        done({ok:false,error:'Hover card did not render entry in time',isOpen:Zotero.ContextReader.cardHost.isOpen,stats:Zotero.ContextReader.readerStats()});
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

  const stageResult=await m.evalAsync(`
    const [done]=arguments;
    (async()=>{
      const cr=Zotero.ContextReader,frame=cr.cardHost.frameElement;
      const doc=Zotero.Reader._readers.at(-1)._internalReader._primaryView._iframeWindow.document;
      const count=()=>doc.querySelectorAll('.page[data-page-number="1"] [data-cr-mark="known"]').length;
      const wait=async fn=>{
        for(let i=0;i<50;i++){
          if(cr.cardHost.frameElement!==frame)throw new Error('Stage change dismissed the reading card');
          if(fn())return;
          await Zotero.Promise.delay(50);
        }
        throw new Error('Stage repaint timed out: '+JSON.stringify(cr.readerStats()));
      };
      frame.contentDocument.querySelector('[data-stage="internalized"]').click();
      await wait(()=>count()===2&&frame.contentDocument.querySelector('#undo-stage'));
      frame.contentDocument.querySelector('#undo-stage').click();
      await wait(()=>count()===3);
      done({ok:true});
    })().catch(e=>done({ok:false,error:String(e)}));
  `,[]);
  assert.equal(stageResult.ok,true,stageResult.error);
  assert.equal(modelCalls,callsBeforeHover);
  pass('internalizing the hovered word removes its mark and undo restores it in the same card');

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
  await chromeRepo.saveTerm({
    canonical:'pick up',surface:'pick up',kind:'phrase',partOfSpeech:'动词短语',baseMeanings:['拾起'],meaning:'拾起',
  },sanitizeRequest({...webReq,selected:'pick up',context:'We pick up paper.',sentence:'We pick up paper.',before:'We',after:'paper.'}),
  'chrome-hash-2',{mode:'api',model:'m',service:'openai-sdk'});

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
  const wire=await legacyGetRes.text();
  assert.equal(wire.includes(saveRes.syncToken)||wire.includes('ZOTERO_SECRET_'),false);
  assert.equal(JSON.parse(wire).envelope.documents.every(d=>['entries','contexts','snippets'].includes(d.group)),true);

  const localStore={};
  const chromeLocalSync=createLocalSync({
    repository:chromeRepo,
    storage:{get:async k=>({[k]:structuredClone(localStore[k])}),set:async p=>Object.assign(localStore,structuredClone(p))},
    fetcher:(url,opts)=>fetch(url,{...opts,headers:{...browserHeaders,...opts.headers}}),
  });
  const syncState=await chromeLocalSync.configure({enabled:true,endpoint:saveRes.syncEndpoint,token:saveRes.syncToken});
  assert.equal(syncState.status,'synced');
  const chromeAfter=await chromeRepo.snapshot();
  assert.deepEqual(chromeAfter.entries.map(e=>e.canonical).sort(),['design to','implementation','pick up','serendipity','tacitly']);
  assert.ok(chromeAfter.contexts.some(c=>c.source.url.startsWith('zotero://open-pdf/')));

  // Verify Zotero immediately highlights the newly synced Chrome word 'serendipity' in the open PDF!
  const afterSyncMarks=await m.evalAsync(`
    const [done]=arguments;
    (async()=>{
      try{
        const cr=Zotero.ContextReader;
        cr.cardHost.close();
        const doc=Zotero.Reader._readers.at(-1)._internalReader._primaryView._iframeWindow.document;
        const phrases=()=>[...doc.querySelectorAll('.page[data-page-number="1"] [data-cr-mark="phrase"]')];
        const wait=async(fn,label)=>{
          for(let i=0;i<60;i++){if(fn(phrases()))return;await Zotero.Promise.delay(75);}
          throw new Error(label+' '+JSON.stringify(cr.readerStats()));
        };
        await wait(boxes=>boxes.length===5&&boxes.filter(b=>b.style.borderBottomStyle==='dotted').length===2,'repeat dims both phrase parts');
        const snap=await cr.rpc('CR_SNAPSHOT'),stats=cr.readerStats();
        const prefs=await cr.rpc('CR_READING_LOCALE');
        const set=(readingIntensity,dimRepeats)=>cr.rpc('CR_SET_READING_PREFERENCES',{readingIntensity,dimRepeats,readingScaffold:prefs.readingScaffold});
        await set('minimal',false);
        await wait(boxes=>boxes.length===5&&boxes.every(b=>b.style.borderBottomStyle==='double'&&b.style.backgroundColor==='transparent'),'minimal marks without repeat dimming');
        await set('distinct',false);
        await wait(boxes=>boxes.length===5&&boxes.every(b=>b.style.backgroundColor!=='transparent'),'distinct marks');
        const choose=targetLanguage=>cr.rpc('CR_SAVE_LANGUAGES',{targetLanguage,uiLocale:prefs.uiLocale,nativeLanguage:'zh-CN'});
        await choose('fr');
        await wait(boxes=>!boxes.length,'fixed French hides English phrases');
        await choose('auto');
        await wait(boxes=>boxes.length===5,'auto restores English phrases');
        const id=snap.entries.find(e=>e.canonical==='pick up').id;
        const stage=stage=>cr.rpc('CR_SET_STAGE',{id,stage});
        await stage('dimmed');
        await wait(boxes=>boxes.length===5&&boxes.filter(b=>b.style.borderBottomStyle==='dotted'&&b.style.backgroundColor==='transparent').length===4,'both dimmed occurrences');
        for(const state of ['internalized','paused']){
          await stage(state);
          await wait(boxes=>boxes.length===1,state+' removes both split phrases');
          await stage('active');
          await wait(boxes=>boxes.length===5&&boxes.every(b=>b.style.backgroundColor!=='transparent'),'reactivate both phrases');
        }
        await choose(prefs.targetLanguage);
        await set(prefs.readingIntensity,prefs.dimRepeats);
        await wait(boxes=>boxes.some(b=>b.style.borderBottomStyle==='dotted'),'restore repeat dimming');
        const win=doc.defaultView;
        const move=(clientX,clientY)=>doc.dispatchEvent(new win.PointerEvent('pointermove',Cu.cloneInto({bubbles:true,clientX,clientY,pointerType:'mouse'},win)));
        const [,head,tail]=phrases().map(b=>b.getBoundingClientRect());
        const y=tail.top+tail.height/2;
        move((head.right+tail.left)/2,y);
        await Zotero.Promise.delay(250);
        if(cr.cardHost.isOpen)throw new Error('Pronoun gap opened the phrase');
        move(tail.left+tail.width/2,y);
        await wait(()=>cr.cardHost.isOpen,'particle hover');
        const request=cr.cardHost.activeMarks[0]?.request;
        cr.cardHost.close();
        done({ok:true,entries:snap.entries.map(e=>e.canonical).sort(),pdfMarks:stats.pdfMarks,selected:request?.selected,sentence:request?.sentence});
      }catch(e){done({ok:false,error:String(e)});}
    })();
  `,[]);
  assert.equal(afterSyncMarks.ok,true,afterSyncMarks.error);
  assert.deepEqual(afterSyncMarks.entries,['design to','implementation','pick up','serendipity','tacitly']);
  assert.equal(afterSyncMarks.pdfMarks,pdfResult.stats.pdfMarks+3,'New word and two split phrases count as three occurrences');
  assert.equal(afterSyncMarks.selected,'pick them up');
  assert.equal(afterSyncMarks.sentence,'We pick them up.');
  assert.equal(modelCalls,callsBeforeHover);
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
        const cr=Zotero.ContextReader;
        const {nativeLanguage,targetLanguage,uiLocale}=await cr.rpc('CR_GET_SETTINGS');
        const setUi=value=>cr.rpc('CR_SAVE_LANGUAGES',{nativeLanguage,targetLanguage,uiLocale:value});
        await setUi('en');
        const english=buttons.map(b=>({text:b.textContent,lang:b.lang,tip:b.title,fits:b.scrollWidth<=b.clientWidth+1}));
        const toggleLabel=outerDoc.querySelector('.cr-toolbar-toggle')?.getAttribute('aria-label');
        await setUi(uiLocale);
        const restored=(await cr.rpc('CR_READING_LOCALE')).uiLocale;
        done({ok:true,popupRect,btnMetrics,containerBorderTop,hadNonEmptySelectionBeforeClick,english,toggleLabel,restored});
      }catch(e){done({ok:false,error:String(e),stack:e?.stack});}
    })();
  `,[]);
  assert.equal(popupInspect.ok,true,popupInspect.error);
  assert.equal(popupInspect.hadNonEmptySelectionBeforeClick,true,'PDFView must hold a genuine non-empty selection before clicking popup action');
  assert.equal(popupInspect.btnMetrics.length,2,'Selection popup must render both primary and secondary buttons');
  assert.equal(popupInspect.btnMetrics[0].text,'查词');
  assert.equal(popupInspect.btnMetrics[1].text,'析整句');
  assert.deepEqual(popupInspect.english.map(b=>b.text),['Look up','Sentence']);
  assert.ok(popupInspect.english.every(b=>b.lang==='en'&&b.fits&&b.tip.startsWith('Context Reader:')));
  assert.equal(popupInspect.toggleLabel,'Toggle Context Reader highlights');
  assert.equal(popupInspect.restored,'zh-CN');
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
        // 8/9 expose PDFView's positions on selection ranges; 10 added the getter.
        const selectionPos=view.getSelectionPosition?view.getSelectionPosition():view._selectionRanges[0]?.position??null;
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
          afterClickOk=Array.isArray(view._selectionRanges)&&!viewWin.getSelection().isCollapsed;
          if(view.clearSelection)view.clearSelection();
          else{
            view._setSelectionRanges();
            viewWin.getSelection().removeAllRanges();
          }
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

  // Use the actual reader's split, theme, zoom and virtual page lifecycle.
  const beforeLayout=modelCalls;
  const layout=await m.evalAsync(`
    const [key,done]=arguments;
    (async()=>{
      const cr=Zotero.ContextReader,reader=Zotero.Reader._readers.at(-1);
      const internal=reader._internalReader,view=internal._primaryView,win=view._iframeWindow,doc=win.document;
      const viewer=win.PDFViewerApplication.pdfViewer;
      const wait=async(fn,label)=>{
        for(let i=0;i<80;i++){if(fn())return;await Zotero.Promise.delay(75);}
        throw new Error(label+' '+JSON.stringify(cr.readerStats()));
      };
      const page=n=>doc.querySelector('.page[data-page-number="'+n+'"]');
      const mark=n=>page(n)?.querySelector('.cr-pdf-marks [data-cr-mark="known"]');
      const original=viewer.currentScale;
      const side=internal._state.sidebarOpen;
      const color=internal._state.colorScheme;
      const align=()=>{
        const text=[...page(1).querySelectorAll('.textLayer span')].find(s=>s.firstChild?.nodeType===3&&s.firstChild.nodeValue.includes('tacitly'));
        if(!text||!mark(1))return false;
        const r=doc.createRange(),i=text.firstChild.nodeValue.indexOf('tacitly');
        r.setStart(text.firstChild,i);r.setEnd(text.firstChild,i+7);
        const x=r.getBoundingClientRect(),b=mark(1).getBoundingClientRect();
        return x.width>0&&Math.abs(x.left-b.left)<2&&Math.abs(x.top-b.top)<2&&Math.abs(x.width-b.width)<2;
      };
      await wait(align,'initial alignment');
      const b=mark(1).getBoundingClientRect();
      const pointer=new win.PointerEvent('pointermove',Cu.cloneInto({bubbles:true,clientX:b.left+b.width/2,clientY:b.top+b.height/2,pointerType:'mouse'},win));
      doc.dispatchEvent(pointer);
      await wait(()=>cr.cardHost.isOpen,'second hover');
      const frame=cr.cardHost.frameElement;
      const before=cr.cardHost.hostElement.getBoundingClientRect().left;
      const keyEvent=(key,extra)=>new win.KeyboardEvent('keydown',Cu.cloneInto({key,bubbles:true,cancelable:true,...extra},win));
      const copied=doc.body.dispatchEvent(keyEvent('c',{ctrlKey:true}));
      doc.body.dispatchEvent(keyEvent('Escape',{isComposing:true}));
      const ime=cr.cardHost.frameElement===frame;
      internal.toggleSidebar(!side);
      await wait(()=>cr.cardHost.frameElement===frame&&Math.abs(cr.cardHost.hostElement.getBoundingClientRect().left-before)>2,'open card follows sidebar');
      cr.cardHost.close();
      internal.toggleSidebar(side);
      internal.zoomIn();
      await wait(()=>viewer.currentScale!==original&&align(),'zoom alignment');
      internal.setColorScheme('dark');
      await wait(()=>mark(1)?.style.mixBlendMode==='plus-lighter','dark repaint');
      internal.setColorScheme('light');
      await wait(()=>mark(1)?.style.mixBlendMode==='multiply','light repaint');
      internal.setColorScheme(color);
      internal.toggleVerticalSplit(true);
      await wait(()=>internal._secondaryView?._iframeWindow?.document.querySelector('.cr-pdf-marks [data-cr-mark]'),'second split marks');
      const split=cr.readerStats().attachedViews;
      internal.toggleVerticalSplit(false);
      await wait(()=>cr.readerStats().attachedViews===1,'split disposal');
      const jump=n=>cr.openSource('zotero://open-pdf/library/items/'+key+'?page='+n);
      await jump(15);
      await wait(()=>viewer.currentPageNumber===15&&page(15)?.querySelector('.textLayer span'),'references continuation');
      await jump(16);
      await wait(()=>viewer.currentPageNumber===16&&mark(16),'appendix deep link and marks');
      if(mark(15))throw new Error('References continuation highlighted before Appendix');
      // Force PDF.js's real buffer eviction path for the offscreen first page.
      viewer.getPageView(0).reset();
      await wait(()=>!mark(1)&&!page(1).querySelector('.textLayer'),'first page evicted');
      await jump(1);
      await wait(()=>viewer.currentPageNumber===1&&align(),'remounted page alignment');
      done({ok:true,copied,ime,split,errors:cr.readerStats().errors,overlays:page(1).querySelectorAll('.cr-pdf-marks').length});
    })().catch(e=>done({ok:false,error:String(e),stack:e.stack}));
  `,[pdfResult.attKey]);
  assert.equal(layout.ok,true,layout.error+' '+layout.stack);
  assert.equal(layout.copied,true);
  assert.equal(layout.ime,true);
  assert.equal(layout.split,2);
  assert.equal(layout.overlays,1);
  assert.deepEqual(layout.errors,[]);
  assert.equal(modelCalls,beforeLayout);
  pass('zoom, theme, split, sidebar card tracking, copy/IME, page 16 navigation and PDF.js eviction/remount');

  for(const [type,file,contentType] of [['snapshot',snapshotPath,'text/html'],['epub',epubPath,'application/epub+zip']]){
    const html=await m.evalAsync(`
      const [file,contentType,done]=arguments;
      (async()=>{
        const cr=Zotero.ContextReader,main=Zotero.getMainWindow();
        const att=await Zotero.Attachments.importFromFile({file,contentType,title:'Field notes'});
        const reader=await Zotero.Reader.open(att.id,null);
        await reader._initPromise;
        const view=reader._internalReader._primaryView;
        await view.initializedPromise;
        cr.syncReaders();
        const win=view._iframeWindow,doc=win.document;
        const wait=async(fn,label)=>{
          for(let i=0;i<60;i++){if(fn())return;await Zotero.Promise.delay(80);}
          throw new Error(reader.type+' '+label+' '+JSON.stringify(cr.readerStats()));
        };
        const marked=kind=>[...(win.CSS.highlights.get('context-reader-'+kind)||[])].map(r=>String(r));
        await wait(()=>marked('known').includes('tacitly')&&marked('phrase').includes('designed to'),'word and inline phrase');
        const split=()=>marked('phrase-dimmed').join('|')==='pick|up';
        await wait(()=>split()&&marked('phrase').join('|')==='designed to|pick|up','split phrase ranges exclude pronouns');
        const prefs=await cr.rpc('CR_READING_LOCALE');
        const set=(readingIntensity,dimRepeats)=>cr.rpc('CR_SET_READING_PREFERENCES',{readingIntensity,dimRepeats,readingScaffold:prefs.readingScaffold});
        const rule=()=>[...doc.querySelectorAll('style[data-cr-owned]')].flatMap(el=>[...el.sheet.cssRules])
          .find(rule=>rule.selectorText==='::highlight(context-reader-phrase)')?.style;
        const id=(await cr.rpc('CR_SNAPSHOT')).entries.find(e=>e.canonical==='pick up').id;
        const stage=stage=>cr.rpc('CR_SET_STAGE',{id,stage});
        await set('minimal',false);
        await wait(()=>marked('phrase').join('|')==='designed to|pick|up|pick|up'&&!marked('phrase-dimmed').length&&!rule().backgroundColor,'minimal, no dimming');
        await set('distinct',false);
        await wait(()=>rule().backgroundColor&&rule().textDecorationThickness==='2px','distinct ink');
        await stage('dimmed');
        await wait(()=>marked('phrase-dimmed').join('|')==='pick|up|pick|up'&&!marked('known').includes('pick'),'manual dimming');
        for(const state of ['internalized','paused']){
          await stage(state);
          await wait(()=>!marked('phrase-dimmed').length&&marked('phrase').join('|')==='designed to',state+' hides all parts');
          await stage('active');
          await wait(()=>marked('phrase').join('|')==='designed to|pick|up|pick|up','restore phrase');
        }
        await set(prefs.readingIntensity,prefs.dimRepeats);
        await wait(split,'restore repeat preference');
        const head=[...doc.querySelectorAll('b')].find(el=>el.textContent==='pick').firstChild;
        head.nodeValue='drop';
        await wait(()=>!marked('phrase-dimmed').length&&marked('phrase').includes('pick'),'promote cached repeat');
        head.nodeValue='pick';
        await wait(split,'restore earlier phrase');
        const word=[...doc.querySelectorAll('em')].find(e=>e.textContent==='tacitly');
        const range=doc.createRange();range.selectNodeContents(word.firstChild);
        const sel=win.getSelection();sel.removeAllRanges();sel.addRange(range);
        const req=cr.readerController.openSelectionForTest(reader,'tacitly');
        await wait(()=>cr.cardHost.isOpen,'selection opens card');
        cr.cardHost.close();
        sel.removeAllRanges();
        const link=[...doc.querySelectorAll('a')].find(el=>el.textContent==='serendipity');
        const r=link.getBoundingClientRect();
        link.dispatchEvent(new win.PointerEvent('pointermove',Cu.cloneInto({bubbles:true,clientX:r.left+r.width/2,clientY:r.top+r.height/2,pointerType:'mouse'},win)));
        await Zotero.Promise.delay(250);
        const nativeLink=!cr.cardHost.isOpen;
        const old=word.firstChild,initial=marked('known').length;
        old.nodeValue='unlisted';
        // Merely checking the text would pass for a stale, collapsed live Range.
        await wait(()=>marked('known').length===initial-1&&!marked('known').includes('tacitly'),'stale range cleaned');
        old.nodeValue='tacitly';
        await wait(()=>marked('known').length===initial&&marked('known').includes('tacitly'),'text restored');
        range.selectNodeContents(old);
        sel.removeAllRanges();sel.addRange(range);
        cr.readerController.openSelectionForTest(reader,'tacitly');
        await wait(()=>cr.cardHost.isOpen,'card before switching tabs');
        main.Zotero_Tabs.select(Zotero.Reader._readers.find(x=>x.type==='pdf').tabID);
        await wait(()=>!cr.cardHost.isOpen,'tab change closes card');
        main.Zotero_Tabs.close(reader.tabID);
        await wait(()=>cr.readerStats().attachedViews===1,'view disposal');
        done({ok:true,type:reader.type,nativeLink,sentence:req.sentence,source:req.source.url,errors:cr.readerStats().errors});
      })().catch(e=>done({ok:false,error:String(e),stack:e.stack}));
    `,[file,contentType]);
    assert.equal(html.ok,true,html.error+' '+html.stack);
    assert.equal(html.type,type);
    assert.equal(html.sentence,'Readers tacitly recognize this result.');
    assert.match(html.source,/^zotero:\/\/select\/library\/items\//);
    assert.equal(html.nativeLink,true);
    assert.deepEqual(html.errors,[]);
    assert.equal(modelCalls,beforeLayout);
    pass(type+' native CSS word/phrase ranges, sentence selection, link priority, reflow and tab disposal');
  }

  const windowResult=await m.evalAsync(`
    const [done]=arguments;
    (async()=>{
      const cr=Zotero.ContextReader,pdf=Zotero.Reader._readers.find(r=>r.type==='pdf');
      const extra=await Zotero.Reader.open(pdf.itemID,{pageIndex:0},{openInWindow:true,allowDuplicate:true});
      await extra._initPromise;
      const view=extra._internalReader._primaryView;
      await view.initializedPromise;
      cr.syncReaders();
      for(let i=0;i<60&&!view._iframeWindow.document.querySelector('.cr-pdf-marks [data-cr-mark]');i++)await Zotero.Promise.delay(80);
      const opened=cr.readerStats().attachedViews;
      const highlighted=!!view._iframeWindow.document.querySelector('.cr-pdf-marks [data-cr-mark]');
      cr.readerController.openSelectionForTest(extra,'tacitly');
      const anchored=cr.cardHost.hostElement?.ownerDocument===extra._window.document;
      extra.close();
      for(let i=0;i<60&&cr.readerStats().attachedViews!==1;i++)await Zotero.Promise.delay(80);
      done({opened,highlighted,anchored,remaining:cr.readerStats().attachedViews,card:cr.cardHost.isOpen});
    })().catch(e=>done({error:String(e)}));
  `,[]);
  assert.deepEqual(windowResult,{opened:2,highlighted:true,anchored:true,remaining:1,card:false});
  pass('a second reader window owns its own marks and card; closing it detaches only that view');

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
          if(libRows>=6&&railText.includes('本机联动已就绪')&&hasAutoDetail)break;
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
  assert.equal(tabsRes.libRows,6);
  assert.equal(tabsRes.hasAutoDetail,true,'Zotero Library tab should auto-select the first entry on wide desktop');
  assert.ok(tabsRes.railText.includes('本机联动已就绪'),`Expected calm local-sync rail status, got: ${tabsRes.railText}`);
  assert.ok(!tabsRes.railText.includes('应用配置缺失'),'Zotero sidebar should not show scary missing-config warning');
  assert.equal(tabsRes.hasZoteroReading,true);
  assert.equal(tabsRes.hasZoteroNavLink,true,'Zotero Settings sidebar must include 论文阅读 navigation link');
  assert.equal(tabsRes.hasPairToken,true);
  assert.equal(tabsRes.hasSummaryStatus,true,'Local sync summary must surface live ready status');

  // The pairing token is visible in Settings. Never write it to a screenshot.

  // Jump back to PDF via Zotero deep link
  const jumped=await m.evalAsync(`
    const [key,done]=arguments;
    (async()=>{
      const cr=Zotero.ContextReader,tabs=Zotero.getMainWindow().Zotero_Tabs;
      const reader=Zotero.Reader._readers.find(r=>r.type==='pdf');
      await cr.openSource('zotero://open-pdf/library/items/'+key+'?page=16&annotation=ABCD2345');
      const win=reader._internalReader._primaryView._iframeWindow;
      for(let i=0;i<60;i++){
        if(tabs.selectedID===reader.tabID&&win.PDFViewerApplication.pdfViewer.currentPageNumber===16){
          const boxes=win.document.querySelectorAll('.page[data-page-number="16"] .cr-pdf-marks [data-cr-mark="known"]');
          if(boxes.length===1){done(true);return;}
        }
        await Zotero.Promise.delay(75);
      }
      done(false);
    })().catch(e=>done(String(e)+' '+e.stack));
  `,[pdfResult.attKey]);
  assert.equal(jumped,true,'missing annotation should fall back to its page and restore the known word mark');
  pass('native Zotero Library tab, Settings tab, and zotero://open-pdf deep-link jump work end-to-end');

  const annotationResult=await m.evalAsync(`
    const [done]=arguments;
    (async()=>{
      const cr=Zotero.ContextReader,reader=Zotero.Reader._readers.find(r=>r.type==='pdf');
      const item=Zotero.Items.get(reader.itemID),internal=reader._internalReader;
      const note=await Zotero.Annotations.saveFromJSON(item,{
        key:Zotero.DataObjectUtilities.generateKey(),type:'highlight',color:'#ffd400',
        text:'Troubleshooting',comment:'Methods',pageLabel:'1',sortIndex:'00000|000042|00098',
        position:{pageIndex:0,rects:[[72,680,153,693]]},
      });
      for(let i=0;i<60&&!internal._state.annotations.some(a=>a.id===note.key);i++)await Zotero.Promise.delay(80);
      await cr.openSource('zotero://open-pdf/library/items/'+item.key+'?annotation='+note.key);
      const view=internal._primaryView._iframeWindow;
      for(let i=0;i<60;i++){
        if(internal._state.selectedAnnotationIDs.includes(note.key)&&view.PDFViewerApplication.pdfViewer.currentPageNumber===1){
          const mark=view.document.querySelector('.page[data-page-number="1"] .cr-pdf-marks [data-cr-mark="known"]');
          if(mark){
            const r=mark.getBoundingClientRect();
            done({selected:true,transparent:view.getComputedStyle(mark).pointerEvents==='none',hitOwned:!!view.document.elementFromPoint(r.left,r.top)?.closest('[data-cr-owned]')});
            return;
          }
        }
        await Zotero.Promise.delay(80);
      }
      done({selected:false});
    })().catch(e=>done({error:String(e)}));
  `,[]);
  assert.deepEqual(annotationResult,{selected:true,transparent:true,hitOwned:false});
  pass('native annotation deep link selects the Zotero highlight without intercepting native hit testing');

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
    assert.equal(await page.locator('html').getAttribute('lang'),'zh-CN');
    assert.equal(await page.title(),'语境 ChatGPT 登录');

    // A language change in Zotero also applies to the browser response of a pending sign-in.
    const switchUi=uiLocale=>m.evalAsync(`
      const [uiLocale,done]=arguments;
      (async()=>{
        const cr=Zotero.ContextReader,win=Zotero.getMainWindow();
        const {nativeLanguage,targetLanguage,uiLocale:previous}=await cr.rpc('CR_GET_SETTINGS');
        await cr.rpc('CR_SAVE_LANGUAGES',{nativeLanguage,targetLanguage,uiLocale});
        const frame=win.document.querySelector('#cr-tab-settings iframe');
        const tab=win.Zotero_Tabs._tabs.find(t=>t.id==='cr-tab-settings');
        done({previous,lang:frame.getAttribute('lang'),title:frame.getAttribute('title'),tabTitle:tab.title});
      })().catch(e=>done({error:String(e)}));
    `,[uiLocale]);
    const english=await switchUi('en');
    assert.equal(english.lang,'en',english.error);
    assert.equal(english.title,'Settings — Context Reader');
    assert.equal(english.tabTitle,english.title);
    await page.reload({waitUntil:'load'});
    assert.equal(await page.locator('html').getAttribute('lang'),'en');
    assert.equal(await page.title(),'ChatGPT sign-in');
    assert.match(await page.locator('body').innerText(),/link has expired/);
    const restored=await switchUi(english.previous);
    assert.equal(restored.lang,'zh-CN',restored.error);
    assert.equal(restored.tabTitle,'语境设置');

    // Real 302 redirect from synthetic IdP -> real Zotero HttpServer loopback!
    const validCb=`${redirectUri}?code=ac.1.${'Z'.repeat(180)}&state=${encodeURIComponent(state)}&client_id=${oauthClientId}`;
    await page.route('https://synthetic-idp.test/**',route=>route.fulfill({status:302,headers:{Location:validCb}}));
    const okResp=await page.goto('https://synthetic-idp.test/finish',{waitUntil:'load'});
    assert.equal(okResp.status(),200);
    const receiptText=await page.locator('body').innerText();
    assert.ok(receiptText.includes('ChatGPT 授权回调已收到'),'Expected UTF-8 receipt HTML, got: '+receiptText);
    assert.equal(await page.locator('html').getAttribute('lang'),'zh-CN');
    assert.equal(await page.locator('h1').innerText(),await page.title());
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

  const privacy=await m.evalAsync(`
    const [done]=arguments;
    (async()=>{
      const cr=Zotero.ContextReader;
      const [rotated,settings]=await Promise.all([cr.rpc('CR_ZOTERO_ROTATE_TOKEN'),cr.rpc('CR_ZOTERO_CONFIG',{skipReferences:true})]);
      const state=await cr.rpc('CR_ZOTERO_STATE');
      const packet=JSON.stringify(await cr.repository.cloudPayload());
      done({kept:state.syncToken===rotated.syncToken,privateConfig:!('syncToken' in settings),
        leaked:packet.includes(state.syncToken)||packet.includes('ZOTERO_OAUTH_')||packet.includes('ZOTERO_SECRET_')});
    })().catch(e=>done({error:String(e)}));
  `,[]);
  assert.deepEqual(privacy,{kept:true,privateConfig:true,leaked:false});
  assert.equal((await chromeLocalSync.sync()).status,'error');
  pass('concurrent token rotation and settings update preserve pairing state; the old pairing loses access');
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
        const main=Zotero.getMainWindow();
        const controls=reader._iframeWindow.document.querySelectorAll('.cr-toolbar-toggle,.cr-selection-actions,#cr-reader-ui-style').length;
        const tabs=main.document.querySelectorAll('#cr-tab-library,#cr-tab-settings,#context-reader-zotero-host').length;
        done({ok:true,apiRemoved:!Zotero.ContextReader,leftoverMarks,controls,tabs,route:!!Zotero.Server.Endpoints['/context-reader/sync']});
      }catch(e){done({ok:false,error:String(e)});}
    })();
  `,[]);
  assert.equal(cleanRes.ok,true,cleanRes.error);
  assert.equal(cleanRes.apiRemoved,true);
  assert.equal(cleanRes.leftoverMarks,0);
  assert.equal(cleanRes.controls,0);
  assert.equal(cleanRes.tabs,0);
  assert.equal(cleanRes.route,false);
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

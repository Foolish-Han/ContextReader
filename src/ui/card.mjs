import {
  rpc,announce,wireTabs,wireReadingTools,candidateCollection,rememberDisclosures,restoreDisclosures,
} from './client.mjs';
import {onPlatformMessage,postToCardHost,onCardHostMessage} from './platform.mjs';
import {escapeHtml as e,norm,expandSelection,passageCandidateRequest,entryStage,entryTargetLang,entryNativeLang} from '../shared/core.mjs';
import {formKey} from '../shared/text.mjs';
import {
  closeIcon,bookIcon,quote,historyHtml,learningHtml,termHeading,baseMeaning,
  componentsHtml,backfillStrip,contextUncertainty,copyButton,candidatesHtml,contextCues,sourceLink,stageControl,
} from './components.mjs';
import {taskLabel,taskActions,liveStates} from './tasks.mjs';
import {icon} from './icons.mjs';
import './appearance.mjs';

const root=document.querySelector('#card-root'),nonce=location.hash.slice(1);
const narrowCard=matchMedia('(max-width: 335px)');
const state={expanded:false,tab:'usage',loading:false,checking:true,data:null,task:null,readError:'',submitError:'',actionError:''};
const disclosures=new Map();
const candidates=candidateCollection({
  render:()=>render({preserveScroll:true}),
  reportError:message=>{state.actionError=message;announce(message);},
});
const parentMessage=(type,payload={})=>postToCardHost({type,nonce,...payload});
let init,busy=false,lastHeight=0,lastWidth=0,lastExpanded=false,desiredWidth=430,readRevision=0,lastMarkup='',renderedLayer,readingPinned=false;
let prefetchPending=false,fallbackTimer,refreshTimer,trackedTaskId='',historicalBackfill=false;
function pinReading(){readingPinned=true;parentMessage('cr-pin');}
let revealTimer,revisitTimer,undoTimer,encounter;
function resetEncounter(){
  clearTimeout(revealTimer);clearTimeout(revisitTimer);clearTimeout(undoTimer);
  encounter=null;state.revealed=false;state.undo=null;
}
function observeEncounter(data,echo){
  if(init.mode!=='known'||!data?.entry||encounter?.id===data.entry.id)return;
  const {id}=data.entry,{source,sentence}=init.request;
  const record=encounter={id,echo};
  revisitTimer=setTimeout(()=>{
    if(encounter!==record||document.hidden)return;
    void rpc('CR_RECORD_REVISIT',{id,nonce,...source,sentenceHint:sentence}).catch(error=>announce(error.message));
  },600);
}
function reveal(){
  if(!root.querySelector('#reveal'))return;
  clearTimeout(revealTimer);state.revealed=true;
  render({preserveScroll:true});
}
async function changeStage(stage){
  const entry=state.data?.entry;
  if(!entry||busy||entryStage(entry)===stage)return;
  const previous=entryStage(entry);
  pinReading();busy=true;beginWrite();
  try{
    await rpc('CR_SET_STAGE',{id:entry.id,stage});
    if(state.data?.entry?.id!==entry.id)return;
    Object.assign(state.data.entry,{stage,paused:stage==='paused'});
    clearTimeout(undoTimer);state.undo=null;
    if(stage==='internalized'){
      state.undo=previous;
      undoTimer=setTimeout(()=>{state.undo=null;render({preserveScroll:true});},4000);
    }
    render({preserveScroll:true});
  }catch(error){showActionError(error);}
  finally{busy=false;}
}
const shortcutsActive=()=>!!state.data?.entry&&!state.readError&&!!root.querySelector('.stage-control');
const editing=el=>el?.isContentEditable||el?.closest('input,textarea,select,[role="textbox"]');
function shortcut(code,shift){
  if(!shortcutsActive()||editing(document.activeElement))return false;
  if(code==='KeyS'){
    const accent=shift?'en-GB':'en-US';
    const chip=root.querySelector(`.term-heading [data-lang="${accent}"]`)||root.querySelector('.term-heading [data-speak]');
    chip?.click();return !!chip;
  }
  if(shift)return false;
  if(code==='Space'&&root.querySelector('#reveal')){reveal();return true;}
  if(code==='KeyM'){
    void changeStage(entryStage(state.data.entry)==='internalized'?state.undo||'active':'internalized');
    return true;
  }
  if(code!=='KeyU'&&code!=='KeyH')return false;
  pinReading();state.expanded=true;state.tab=code==='KeyU'?'usage':'history';
  render({focusId:'entry-tab-'+state.tab});
  root.querySelector('.detail-navigation')?.scrollIntoView({block:'nearest'});
  return true;
}

// Pointer events inside a browsing context don't reach the embedding host.
document.documentElement.addEventListener('pointerenter',()=>parentMessage('cr-pointer',{inside:true}));
document.documentElement.addEventListener('pointerleave',()=>parentMessage('cr-pointer',{inside:false}));

// Keep controls mounted between pointer/key down and their native click event.
let interactionActive=false,pendingRender=null,interactionTimer;
const beginInteraction=()=>{clearTimeout(interactionTimer);interactionActive=true;parentMessage('cr-interaction',{active:true});};
const finishInteraction=()=>{
  clearTimeout(interactionTimer);
  interactionTimer=setTimeout(()=>{
    interactionActive=false;
    const next=pendingRender;pendingRender=null;
    if(next)render(next);
    parentMessage('cr-interaction',{active:false});
  },0);
};
root.addEventListener('pointerdown',beginInteraction,{capture:true});
root.addEventListener('pointerleave',()=>{if(interactionActive)finishInteraction();});
document.addEventListener('pointerup',finishInteraction,{capture:true});
document.addEventListener('pointercancel',finishInteraction,{capture:true});
root.addEventListener('keydown',event=>{if(['Enter',' '].includes(event.key)&&event.target.closest('button,summary'))beginInteraction();},{capture:true});
// A jump replaces this iframe. Keep it alive for both halves of the trusted key press.
let jumpKey;
document.addEventListener('keyup',event=>{
  if(['Enter',' '].includes(event.key))finishInteraction();
  if(!event.isTrusted||!jumpKey||event.code!==jumpKey)return;
  jumpKey=null;
  if(!event.isComposing&&event.keyCode!==229&&!editing(event.target))
    parentMessage('cr-jump',{direction:event.code==='KeyJ'?1:-1});
},{capture:true});
window.addEventListener('blur',()=>{jumpKey=null;finishInteraction();});

function naturalHeight(){
  const bodyH=Math.ceil(document.body.getBoundingClientRect().height);
  const content=root.querySelector('.card-content');
  if(!content)return bodyH;
  const overflow=Math.max(0,Math.ceil(content.scrollHeight-content.clientHeight));
  return Math.min(820,bodyH+overflow);
}
function reportSize(){
  const height=naturalHeight();
  if(Math.abs(height-lastHeight)<1&&lastExpanded===state.expanded&&lastWidth===desiredWidth)return;
  lastHeight=height;lastExpanded=state.expanded;lastWidth=desiredWidth;
  parentMessage('cr-size',{height,expanded:state.expanded,width:desiredWidth});
}
new ResizeObserver(reportSize).observe(document.body);
document.addEventListener('keydown',event=>{
  if(event.isComposing||event.keyCode===229||event.defaultPrevented||event.repeat||!event.isTrusted)return;
  if(event.key==='Escape'){parentMessage('cr-close');return;}
  if(event.ctrlKey||event.metaKey||editing(event.target))return;
  if(event.altKey){
    if(!event.shiftKey&&['KeyJ','KeyK'].includes(event.code)){
      event.preventDefault();jumpKey=event.code;
    }
    return;
  }
  if(!(event.code==='Space'&&event.target.closest('button,a,summary'))&&shortcut(event.code,event.shiftKey)){event.preventDefault();return;}
  if(event.key==='Enter'&&init?.mode==='selection'&&!event.target.closest('button,a,summary,input,textarea')){
    const runButton=root.querySelector('.selection-footer #run');
    if(runButton){event.preventDefault();runButton.click();}
  }
});
root.addEventListener('click',event=>{
  const tool=event.target.closest('button[data-speak],button[data-copy],details > summary,.layer-pill,[data-tab]');
  if(!tool)return;
  pinReading();
  if(tool.matches('.layer-pill')&&!busy)parentMessage('cr-switch-layer',{index:Number(tool.dataset.layer)});
},{capture:true});
root.addEventListener('keydown',event=>{
  const pill=event.target.closest('.layer-pill');
  if(event.isComposing||event.keyCode===229||!pill||!['ArrowLeft','ArrowRight','Home','End'].includes(event.key))return;
  const buttons=[...pill.parentElement.querySelectorAll('.layer-pill')],i=buttons.indexOf(pill);
  const next=event.key==='Home'?0:event.key==='End'?buttons.length-1:(i+(event.key==='ArrowRight'?1:-1)+buttons.length)%buttons.length;
  event.preventDefault();buttons[next].focus({preventScroll:true});
});
wireReadingTools(root);
narrowCard.addEventListener('change',()=>render({preserveScroll:true}));
const viewport=maxHeight=>document.documentElement.style.setProperty('--card-max',Math.max(100,maxHeight||700)+'px');
function stopPrefetch(){prefetchPending=false;clearTimeout(fallbackTimer);}
function loadLayer(prefetched,focusId){
  if(prefetched!==undefined){applyRead(prefetched,{preserveScroll:false,focusId});return;}
  prefetchPending=true;
  render({focusId});
  fallbackTimer=setTimeout(()=>void refreshCard(),180);
}
onCardHostMessage(nonce,message=>{
  if(message.type==='cr-viewport'&&init){viewport(message.maxHeight);lastHeight=0;requestAnimationFrame(reportSize);return;}
  if(message.type==='cr-data'&&prefetchPending){
    if(message.layerIndex!==undefined&&message.layerIndex!==init?.activeLayer)return;
    stopPrefetch();readRevision++;
    applyRead(message.result);
    return;
  }
  if(message.type==='cr-layer'&&init){
    stopPrefetch();clearTimeout(refreshTimer);readRevision++;resetEncounter();
    readingPinned=true;
    init={...init,...message.payload,activeLayer:message.index};
    Object.assign(state,{expanded:false,tab:'usage',checking:message.prefetched===undefined,data:null,task:null,request:null,readError:'',submitError:'',actionError:''});
    trackedTaskId='';historicalBackfill=false;
    loadLayer(message.prefetched,document.activeElement?.closest('.layer-pill')?.id);
    return;
  }
  if(message.type!=='cr-init'||init)return;
  init=message.payload;viewport(init.maxHeight);
  if(init.mode==='notice'){state.checking=false;render();return;}
  if(init.autoSubmit&&init.mode==='selection'&&init.request){
    state.checking=false;
    void submit(init.request);
    return;
  }
  loadLayer(init.prefetched);
});
parentMessage('cr-ready');

function layerSwitcher(){
  if(!(init?.layers?.length>1))return '';
  return `<nav class="layer-switcher" aria-label="同处命中表达">${init.layers.map(({kind,badge,label},i)=>
    `<button type="button" class="layer-pill" id="layer-pill-${i}" data-layer="${i}" aria-pressed="${i===init.activeLayer}"><span class="layer-kind is-${e(kind)}">${e(badge)}</span><span class="layer-label" lang="en">${e(label)}</span></button>`).join('')}</nav>`;
}
const header=(label='阅读注释')=>`<header class="card-header"><span class="card-brand"><span class="card-logo">${bookIcon}</span><span>语境</span><span class="card-label">${e(label)}</span></span><button type="button" class="icon-button" id="close" aria-label="关闭">${closeIcon}</button></header>`+layerSwitcher();
const preview=text=>`<div class="selection-preview" lang="en">${e(text)}</div>`;
const selectionLabel=r=>r.kind==='passage'?'句段选区':'词条选区';
function sentenceChoice(r){
  const sentence=norm(r.sentence||'');
  if(sentence.length<=r.selected.length||sentence.length>1600)return null;
  const scope=expandSelection(r,sentence);
  return scope?{...scope,kind:'passage',sentence:scope.selected,entryId:''}:null;
}
function selectionCard(r,known=false){
  const passage=r.kind==='passage',canExpand=!!sentenceChoice(r);
  const note=init.completedWord?'已补全选区里截断的词。':known?'已收录，可补充此处的语境含义。':'';
  return `<div class="selection-bar-head"><span class="card-logo" aria-hidden="true">${bookIcon}</span><span class="card-label sr-only">${e(selectionLabel(r))}</span><div class="card-content selection-content">${preview(r.selected)}</div><button type="button" class="icon-button selection-close" id="close" aria-label="关闭">${closeIcon}</button></div>
  <footer class="selection-footer">
    <div class="action-row"><button type="button" class="button primary" id="run">${passage?'解析所选句段':known?'解释此处':'查词并收录'}</button>
    ${canExpand?`<button type="button" class="button secondary" id="sentence">${icon('corner-down-right')}${passage?'扩至所在整句':'解析所在整句'}</button>`:''}</div>
    ${note?`<p class="selection-hint">${note}</p>`:''}
  </footer>`;
}
function expandToSentence(){
  const request=sentenceChoice(init.request);
  if(request)void submit(request);
}

function bind(){
  const click=(selector,handler)=>root.querySelector(selector)?.addEventListener('click',handler);
  click('#close',()=>parentMessage('cr-close'));
  click('#run',()=>submit(init.request));
  click('#sentence',expandToSentence);
  click('#expand',event=>{state.expanded=true;pinReading();render(event.detail===0?{focusId:'entry-tab-'+state.tab}:{});});
  click('#reveal',reveal);
  const hint=root.querySelector('#reveal');
  parentMessage('cr-shortcuts',{layer:init.activeLayer,active:shortcutsActive(),reveal:!!hint});
  hint?.addEventListener('pointerenter',event=>{
    if(event.pointerType==='mouse')revealTimer=setTimeout(()=>{if(hint.isConnected)reveal();},400);
  });
  hint?.addEventListener('pointerleave',()=>clearTimeout(revealTimer));
  root.querySelectorAll('[data-stage]').forEach(button=>button.onclick=()=>changeStage(button.dataset.stage));
  click('#undo-stage',()=>changeStage(state.undo));
  click('#collapse',event=>{state.expanded=false;render(event.detail===0?{focusId:'expand'}:{});});
  click('#settings',()=>rpc('CR_OPEN_SETTINGS').catch(showActionError));
  click('#library',()=>rpc('CR_OPEN_LIBRARY',{id:state.data?.entry?.id}).catch(showActionError));
  click('#regenerate',()=>regenerate(false));
  click('[data-backfill]',()=>regenerate(true));
  click('#retry',()=>submit(state.request||init.request));
  click('#retry-read',()=>refreshCard());
  click('#tasks',()=>rpc('CR_OPEN_LIBRARY',{view:'tasks',taskId:state.task?.id}).catch(showActionError));
  root.querySelectorAll('[data-task-retry]').forEach(b=>b.addEventListener('click',()=>taskAction('CR_TASK_RETRY',b.dataset.taskRetry,b)));
  root.querySelectorAll('[data-task-cancel]').forEach(b=>b.addEventListener('click',()=>taskAction('CR_TASK_CANCEL',b.dataset.taskCancel,b)));
  click('[data-task-settings]',()=>rpc('CR_OPEN_SETTINGS').catch(showActionError));
  wireTabs(root,tab=>{state.tab=tab;render({preserveScroll:true,focusId:'entry-tab-'+tab});});
  click('[data-enrich]',()=>entryAction('CR_ENRICH',{id:state.data.entry.id}));
  click('#pause',()=>entryAction('CR_PAUSE',{id:state.data.entry.id,paused:!state.data.entry.paused}));
  root.querySelectorAll('[data-commit]').forEach(b=>b.addEventListener('click',()=>commit(b.dataset.commit==='original')));
  root.querySelectorAll('[data-candidate]').forEach(b=>b.addEventListener('click',()=>{
    state.actionError='';void candidates.save(state.data.snippet,Number(b.dataset.candidate));
  }));
}
const readRetry=()=>`<p class="status error" role="alert">${e(state.readError)}</p><button type="button" class="small-button" id="retry-read">重新读取</button>`;
const actionError=()=>state.actionError?`<p class="status error card-action-error" role="alert">${e(state.actionError)}</p>`:'';
function knownCard(entry,current,contexts){
  const uncertainty=contextUncertainty(current,entry),lang=entryTargetLang(entry);
  const echo=encounter?.echo;
  const previous=echo?.source?contexts.find(c=>c.id===echo.contextId):contexts.find(c=>c.id!==current?.id);
  const clue=current||previous||contexts[0];
  const direct=init.mode==='known'&&init.readingScaffold==='l2-first';
  const concealed=direct&&!state.revealed&&!state.expanded;
  const memory=init.mode==='known'&&(echo?.source||previous)?`<aside class="memory-echo">
    <div>${icon('quote')}<span>${(echo?.distinctOrigins||entry.distinctOrigins)>1?`跨 ${echo?.distinctOrigins||entry.distinctOrigins} 处来源`:'又见面了'}</span>
      <span>上次在</span>${sourceLink(echo?.source||previous.source)}</div>
    ${!concealed&&previous?.meaning?`<p dir="auto">${e(previous.meaning)}</p>`:''}
  </aside>`:'';
  const hints=direct&&clue?`<section class="direct-reading">
    ${clue.l2Gloss?`<p lang="${lang}" dir="auto">${!current?'<span>上次用法</span> ':''}${e(clue.l2Gloss)}</p>`:''}
    ${concealed&&clue.sentence?quote(clue.sentence,clue.selected||clue.surface,clue):''}
  </section>`:'';
  const currentHtml=current?`<section class="current-context"><h2>此处含义${current.senseRelation==='new-sense'?'<span class="sense-change">新义项</span>':''}</h2>
    <p class="context-meaning" lang="${entryNativeLang(entry)}" dir="auto">${e(current.meaning)}</p>${contextCues(current,entry)}
    ${current.explanation?`<p class="explanation">${e(current.explanation)}</p>`:''}
    ${uncertainty?`<p class="uncertainty" role="note">${e(uncertainty)}</p>`:''}</section>`
    :state.checking?'<section class="current-context"><h2>此处含义</h2><p class="context-status" role="status">正在查找本处的已存语境…</p></section>'
    :state.readError?readRetry()
    :`<p class="context-status">这处用法尚未解释${entry.contextCount?`，已积累 ${entry.contextCount} 条历史语境。`:'。'}</p>`;
  const backfill=backfillStrip(entry,!!current||contexts.length>0);
  const expandedHtml=state.expanded?`<div class="detail-navigation"><div class="entry-tabs" role="tablist" aria-label="表达详情">
    <button type="button" role="tab" data-tab="usage" aria-selected="${state.tab==='usage'}">用法</button>
    <button type="button" role="tab" data-tab="history" aria-selected="${state.tab==='history'}">历史 <span class="tab-count">${contexts.length}</span></button>
    </div><button type="button" class="text-button" id="collapse">收起</button></div>
    <section class="entry-detail" id="entry-panel" role="tabpanel" aria-labelledby="entry-tab-${state.tab}">
      ${state.tab==='history'?historyHtml(contexts,{entry}):componentsHtml(entry)+learningHtml(entry)}
    </section>
    ${current&&state.tab==='usage'?`<details class="original-toggle" data-disclosure="current-source" open><summary>本处原句${icon('chevron')}</summary>${quote(current.sentence,current.selected||current.surface,current)}</details>`:''}
    <div class="entry-tools"><button type="button" class="text-button" id="regenerate">重新生成</button><button type="button" class="text-button" id="pause">${entry.paused?'恢复标记':'暂停标记'}</button><button type="button" class="text-button" id="library">在知识库修订</button></div>`:'';
  const sentenceAction=init.mode==='selection'&&sentenceChoice(init.request)?
    `<button type="button" class="text-button" id="sentence">${icon('corner-down-right')}解析所在整句</button>`:'';
  const actions=`<div class="action-row reading-actions">${!current?'<button type="button" class="button primary" id="run">解释此处</button>':''}<button type="button" class="button secondary" id="expand">用法与历史<span class="expand-glyph" aria-hidden="true">${icon('expand')}</span></button>${current?`<button type="button" class="text-button regenerate-link" id="regenerate">${icon('refresh')}重新生成</button>`:''}${sentenceAction}</div>`;
  const common=baseMeaning(entry);
  const meanings=concealed&&!state.readError?state.checking?'':'<button type="button" id="reveal" aria-keyshortcuts="Space">查看母语释义 <kbd>空格</kbd></button>':
    narrowCard.matches?currentHtml+common:common+currentHtml;
  const surface=init.mode==='known'?init.request.selected:current?.selected||init.request.selected;
  const originalForm=formKey(surface)!==formKey(entry.canonical)?`<p class="context-status">原文词形：<bdi lang="${lang}">${e(surface)}</bdi></p>`:'';
  const retired=init.mode==='selection'&&entryStage(entry)==='internalized'?'<p class="context-status">已内化，原文不再标记。可切回关注中。</p>':'';
  return header()+`<div class="card-content">${termHeading(entry)}${originalForm}${retired}${memory}${hints}${meanings}
    ${state.checking||!state.data?.entry?'':(state.expanded?backfill+expandedHtml:actions+backfill)+stageControl(entry)}
    ${actionError()}
  </div>${state.undo&&entryStage(entry)==='internalized'?'<div class="stage-undo" role="status">已从原文隐去<button id="undo-stage" class="text-button">撤销</button></div>':''}`;
}
function passageCard(s){
  return header('句段解析')+`<div class="card-content">
    <div class="heading-tools"><h1 class="compact-title">这段在说什么</h1>${copyButton(s.meaning,'复制句段释义')}</div>
    <p class="passage-meaning">${e(s.meaning)}</p>
    ${s.explanation?`<p class="explanation">${e(s.explanation)}</p>`:''}
    ${s.uncertainty?`<p class="uncertainty" role="note">${e(s.uncertainty)}</p>`:''}
    <details class="original-toggle" data-disclosure="passage-source" open><summary>对照原文${icon('chevron')}</summary>${quote(s.text,'',s)}</details>
    ${candidatesHtml(s,(i,c)=>passageCandidateRequest(s,c)?candidates.state(s,i):'unlocated')}${actionError()}
    <div class="entry-tools"><button type="button" class="text-button" id="regenerate">${icon('refresh')}重新生成</button></div>
    <p class="micro-copy card-footnote"><span class="status-dot" aria-hidden="true"></span>句段已保存，只收录你选择的表达。</p>
  </div>`;
}
function skeletonHtml(){
  return '<div class="skeleton-lines" aria-hidden="true"><span class="skeleton-line"></span><span class="skeleton-line is-short"></span></div>';
}
function taskCard(task,entry){
  const live=liveStates.has(task.state);
  const ahead=task.state==='queued'&&task.ahead?`前面还有 ${task.ahead} 项，`:'';
  return header('生成任务')+`<div class="card-content task-receipt" data-task-id="${e(task.id)}">${entry?termHeading(entry):preview(task.selected)}
    <p class="task-state ${live?'':'needs-attention'}" role="status"><span class="status-dot ${live?'is-pending':''}" aria-hidden="true"></span>${e(taskLabel(task))}</p>
    ${live?skeletonHtml():''}
    ${task.error?`<p class="task-error" role="alert">${e(task.error)}</p>`:`<p class="micro-copy task-hint">${ahead}${live?'关闭浮层仍会继续，完成后自动收录。':'已有的解释会保留。'}</p>`}
    ${entry?baseMeaning(entry):''}
    <div class="action-row"><button type="button" class="text-button" id="tasks">查看任务</button>${taskActions(task)}</div>
    ${actionError()}
  </div>`;
}
function boundaryCard(data){
  const word=data.result.expression.surface;
  return header('确认表达')+`<div class="card-content">
    <p class="boundary-status" role="status">${icon('help')}待确认，尚未收录</p>
    <div class="selection-caption">所选 ${e(data.request.selected)}</div><h1 class="term-title${word.length>18?' is-long':''}" lang="en">${e(word)}</h1>
    <p class="context-meaning">${e(data.result.meaning)}</p><p class="explanation">橙色双线是原选区，虚线是建议补全的范围。请选择要收录的边界。</p>
    <div class="action-row"><button type="button" class="button primary" data-commit="full">收录完整表达</button><button type="button" class="button secondary" data-commit="original">保留原选区</button><button type="button" class="text-button" data-task-cancel="${e(data.pendingId)}">取消</button></div>
    ${actionError()}
  </div>`;
}

function render({preserveScroll=false,focusId}={}){
  if(!init)return;
  if(interactionActive){pendingRender={preserveScroll,focusId:focusId||pendingRender?.focusId};return;}
  const {data,task}=state,entry=data?.entry||init.entry;
  const passage=state.request?.kind==='passage'||init.mode==='passage';
  let html,isSelection=false;
  if(init.mode==='notice')html=header()+`<div class="card-content notice-content"><p>${e(init.message)}</p></div>`;
  else if(state.loading||state.checking&&!entry){
    const r=state.request||init.request;
    html=header(init.mode==='selection'?selectionLabel(r):undefined)+`<div class="card-content">${entry?termHeading(entry):preview(r.selected)}<p class="loading-text" role="status"><span class="status-dot is-pending" aria-hidden="true"></span>${state.loading?'正在提交生成…':'正在查找已存解释…'}</p>${state.loading?skeletonHtml():''}</div>`;
  }else if(state.submitError){
    html=header()+`<div class="card-content"><h1 class="compact-title">解释没有完成</h1><p class="error" role="alert">${e(state.submitError)}</p><div class="action-row"><button type="button" class="button primary" id="retry">重试</button><button type="button" class="text-button" id="settings">连接设置</button></div></div>`;
  }else if(task&&task.state!=='done'&&task.state!=='confirm')html=taskCard(task,entry);
  else if(data?.kind==='boundary')html=boundaryCard(data);
  else if(data?.kind==='passage')html=passageCard(data.snippet);
  else if(init.mode==='selection'&&data?.entry&&entryStage(data.entry)!=='internalized'&&!data.current&&!task){isSelection=true;html=selectionCard(init.request,true);}
  else if(data?.entry||entry&&init.mode==='known'&&(state.checking||state.readError))html=knownCard(entry,data?.current,data?.contexts||[]);
  else if(state.readError)html=header()+`<div class="card-content">${readRetry()}</div>`;
  else if(passage||init.mode==='known')html=header()+`<div class="card-content notice-content"><p>${passage?'这条句段解释已不存在。':'这个表达已不在知识库。'}</p></div>`;
  else{isSelection=true;html=selectionCard(init.request);}

  desiredWidth=state.expanded?478:(isSelection&&(init.request?.selected?.length||0)<=44?368:430);
  root.className='reading-card'+(state.expanded?' is-expanded':'')+(isSelection?' is-selection':'');
  if(html===lastMarkup){reportSize();return;}
  const focus=focusId||(preserveScroll?document.activeElement?.id:'');
  const scroll=preserveScroll?root.querySelector('.card-content')?.scrollTop||0:0;
  if(renderedLayer===init.activeLayer)rememberDisclosures(root,disclosures);
  else disclosures.clear();
  renderedLayer=init.activeLayer;
  lastMarkup=html;root.innerHTML=html;
  restoreDisclosures(root,disclosures);
  bind();
  if(preserveScroll)root.querySelector('.card-content')?.scrollTo(0,scroll);
  if(focus)root.querySelector('#'+CSS.escape(focus))?.focus({preventScroll:true});
  reportSize();
}

function applyRead(result,{preserveScroll=true,focusId}={}){
  const task=result?.task||null,data=result?.data||task?.data||null;
  if(data?.kind==='boundary'&&state.data?.kind!=='boundary')parentMessage('cr-pin');
  Object.assign(state,{task,data,checking:false,readError:''});
  observeEncounter(data,result?.echo);
  if(data?.kind==='passage'&&(!task||task.state==='done'))state.expanded=true;
  render({preserveScroll,focusId});
  if(!readingPinned&&liveStates.has(task?.state))parentMessage('cr-background');
}
async function refreshCard(){
  if(!init||init.mode==='notice'||state.loading)return;
  const revision=++readRevision;
  try{
    const task=trackedTaskId?await rpc('CR_TASK_GET',{id:trackedTaskId}):null;
    if(revision!==readRevision)return;
    // When filling data from another saved occurrence, reopen the actual page
    // context after success, not the context that supplied the backfill.
    const reload=historicalBackfill&&task?.state==='done';
    const request=state.request||init.request,submittedPassage=state.request?.kind==='passage';
    const mode=submittedPassage?'passage':init.mode;
    const entryId=submittedPassage?'':(state.data?.entry?.id||init.entry?.id);
    const snippetId=submittedPassage?(state.data?.snippet?.id||''):init.snippetId;
    const savedOnly=submittedPassage?false:init.savedOnly;
    const result=task&&!reload?{task,data:task.data||(task.state==='done'?null:state.data)}
      :await rpc('CR_CARD_LOAD',{mode,entryId,snippetId,request,savedOnly});
    if(revision!==readRevision)return;
    if(!task||reload){trackedTaskId='';historicalBackfill=false;}
    stopPrefetch();applyRead(result);
  }catch(error){
    if(revision!==readRevision)return;
    state.checking=false;state.readError=error.message;render({preserveScroll:true});
  }
}
onPlatformMessage(message=>{
  if(message.type==='CR_CARD_SHORTCUT'&&message.nonce===nonce){shortcut(message.code,message.shift);return;}
  if(!init||init.mode==='notice'||state.loading||!['CR_LIBRARY_CHANGED','CR_TASKS_CHANGED'].includes(message.type))return;
  // A publish invalidates earlier read snapshots. Coalesce its two notices.
  stopPrefetch();readRevision++;
  clearTimeout(refreshTimer);refreshTimer=setTimeout(()=>void refreshCard(),20);
});

function beginWrite(){
  stopPrefetch();clearTimeout(refreshTimer);readRevision++;
  state.actionError='';state.submitError='';state.readError='';
}
function showActionError(error){state.actionError=error.message;announce(error.message);render({preserveScroll:true});}
function acceptReceipt(receipt,{historical=false}={}){
  trackedTaskId=receipt.task?.id||'';historicalBackfill=historical;
  state.loading=false;
  applyRead({task:receipt.task,data:receipt.data||receipt.task?.data||state.data},{preserveScroll:false});
  if(trackedTaskId)void refreshCard();
}
async function submit(request){
  if(busy)return;
  busy=true;beginWrite();state.loading=true;state.request=request;
  parentMessage('cr-pin');render();
  try{
    const receipt=await rpc('CR_SUBMIT',request);
    acceptReceipt(receipt);announce(receipt.data?'已读取本地解释。':'任务已提交，可以继续读。');
  }catch(error){
    state.loading=false;state.submitError='未提交成功。'+error.message;render();
  }finally{busy=false;}
}
async function regenerate(backfill){
  if(busy)return;
  busy=true;beginWrite();state.loading=true;render();
  try{
    const {entry,current,contexts,snippet}=state.data||{},historical=backfill&&!current&&!!contexts?.length;
    const saved=current||(historical?contexts[0]:null);
    const request=snippet?{
      kind:'passage',selected:snippet.text,sentence:snippet.sentence,context:snippet.context,
      before:snippet.before,after:snippet.after,source:snippet.source,
    }:saved?{
      kind:'term',selected:saved.selected,sentence:saved.sentence,context:saved.context,
      before:saved.before,after:saved.after,source:saved.source,entryId:entry.id,
    }:{...(state.request||init.request),entryId:entry?.id||init.request.entryId||''};
    const receipt=await rpc('CR_REGENERATE',{request,contextId:saved?.id||snippet?.id||''});
    state.expanded=false;
    acceptReceipt(receipt,{historical});
    readingPinned=false;
    parentMessage('cr-background');
  }catch(error){state.loading=false;showActionError(error);}
  finally{busy=false;}
}
async function commit(original){
  if(busy)return;
  busy=true;beginWrite();
  try{
    const task=await rpc('CR_COMMIT',{id:state.data.pendingId,original});
    acceptReceipt({task});
  }catch(error){showActionError(error);}
  finally{busy=false;}
}
async function taskAction(type,id,button){
  if(busy)return;
  busy=true;beginWrite();button.disabled=true;
  try{await rpc(type,{id});await refreshCard();}
  catch(error){showActionError(error);}
  finally{button.disabled=false;busy=false;}
}
async function entryAction(type,payload){
  if(busy)return;
  busy=true;beginWrite();
  try{await rpc(type,payload);await refreshCard();}
  catch(error){showActionError(error);}
  finally{busy=false;}
}

import {
  rpc,announce,wireTabs,wireReadingTools,candidateCollection,rememberDisclosures,restoreDisclosures,
} from './client.mjs';
import {onPlatformMessage,postToCardHost,onCardHostMessage} from './platform.mjs';
import {escapeHtml as e,norm,expandSelection,passageCandidateRequest,entryStage,entryTargetLang,entryNativeLang} from '../shared/core.mjs';
import {formKey} from '../shared/text.mjs';
import {
  closeIcon,bookIcon,quote,historyHtml,learningHtml,termHeading,baseMeaning,langAttrs,
  componentsHtml,backfillStrip,contextUncertainty,copyButton,candidatesHtml,contextCues,sourceLink,stageControl,
} from './components.mjs';
import {taskLabel,taskActions,liveStates} from './tasks.mjs';
import {icon} from './icons.mjs';
import './appearance.mjs';
import {initLocale,translator,localizeError} from './locale.mjs';

const t=translator({
  layers:['同处命中表达','Overlapping highlights'],generating:['生成中','In progress'],attention:['需处理','Needs attention'],confirm:['待确认','To confirm'],
  annotation:['阅读注释','Reading note'],passageSelection:['句段选区','Selected passage'],termSelection:['词条选区','Selected expression'],
  completed:['已补全选区里截断的词。','Selection expanded to whole words.'],known:['已收录，可补充此处的语境含义。','Already saved. Add this use to your history.'],
  explainPassage:['解析所选句段','Explain passage'],explainHere:['解释此处','Explain here'],collect:['查词并收录','Look up & save'],
  extend:['扩至所在整句','Use full sentence'],sentence:['解析所在整句','Explain sentence'],
  reread:['重新读取','Reload'],across:['跨 {count} 处来源','Seen in {count} sources'],again:['又见面了','Seen before'],lastSeen:['上次在','Last seen in'],previous:['上次用法','Previous use'],
  meaning:['此处含义','In this context'],newSense:['新义项','New sense'],checking:['正在查找本处的已存语境…','Checking saved contexts…'],
  unexplained:['这处用法尚未解释。','No explanation for this use yet.'],
  seed:['导入词单种子。点击「解释此处」记录首个真实语境。','Imported from a word list. Choose “Explain here” to save your first example in context.'],
  historical:['这处用法尚未解释，已积累 {count} 条历史语境。',{one:'Not explained here yet. {count} other context saved.',other:'Not explained here yet. {count} other contexts saved.'}],
  details:['表达详情','Expression details'],collapse:['收起','Collapse'],original:['本处原句','Original sentence'],regenerate:['重新生成','Regenerate'],
  resume:['恢复标记','Resume highlights'],pause:['暂停标记','Pause highlights'],edit:['在知识库修订','Edit in library'],expand:['用法与历史','Usage & history'],
  reveal:['查看母语释义','Show translation'],space:['空格','Space'],form:['原文词形：','In the text: '],
  retired:['已内化，原文不再标记。可切回关注中。','Marked as learned. Choose Learning to see highlights again.'],hidden:['已从原文隐去','Highlights removed'],
  passageNote:['句段解析','Passage'],summary:['这段在说什么','What it means'],copyMeaning:['复制句段释义','Copy explanation'],compare:['对照原文','Original text'],
  savedPassage:['句段已保存，只收录你选择的表达。','Passage saved. Choose which expressions to keep.'],
  ahead:['前面还有 {count} 项，',{one:'{count} task ahead. ',other:'{count} tasks ahead. '}],task:['生成任务','Task'],
  background:['关闭浮层仍会继续，完成后自动收录。','You can close this card. The result will be saved automatically.'],retained:['已有的解释会保留。','Your previous explanation is still saved.'],
  viewTasks:['查看任务','View tasks'],confirmExpression:['确认表达','Confirm selection'],selected:['所选','Selected:'],
  boundary:['橙色双线是原选区，虚线是建议补全的范围。请选择要收录的边界。','The double underline shows your selection. The dashed line suggests a longer expression. Which would you like to save?'],
  full:['收录完整表达','Save full expression'],originalOnly:['保留原选区','Keep selection'],
  submitting:['正在提交生成…','Submitting…'],looking:['正在查找已存解释…','Checking saved explanations…'],failed:['解释没有完成','Couldn’t explain this selection'],
  connection:['连接设置','Connection settings'],missingPassage:['这条句段解释已不存在。','This passage is no longer saved.'],missingEntry:['这个表达已不在知识库。','This expression is no longer in your library.'],
  local:['已读取本地解释。','Showing saved explanation.'],submitted:['任务已提交，可以继续读。','Submitted. You can keep reading.'],notSent:['未提交成功。','Couldn’t submit. '],
});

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
  initLocale('card',init,locale=>{
    Object.assign(init,locale);
    render({preserveScroll:true});
  });
  if(init.mode==='notice'){state.checking=false;render();return;}
  if(init.autoSubmit&&init.mode==='selection'&&init.request){
    state.checking=false;
    void submit(init.request);
    return;
  }
  loadLayer(init.prefetched);
});
parentMessage('cr-ready');
if(!nonce)void rpc('CR_READING_LOCALE').then(reading=>initLocale('card',reading));
const targetAttrs=lang=>langAttrs(lang||init.targetLanguage||'auto');

function layerSwitcher(){
  if(!(init?.layers?.length>1))return '';
  return `<nav class="layer-switcher" aria-label="${t('layers')}">${init.layers.map(({kind,badge,label,targetLanguage},i)=>
    `<button type="button" class="layer-pill" id="layer-pill-${i}" data-layer="${i}" aria-pressed="${i===init.activeLayer}"><span class="layer-kind is-${e(kind)}">${e(t(badge))}</span><bdi class="layer-label" ${targetAttrs(targetLanguage)}>${e(label)}</bdi></button>`).join('')}</nav>`;
}
const header=(label=t('annotation'))=>`<header class="card-header"><span class="card-brand"><span class="card-logo">${bookIcon}</span><span>${t('brand')}</span><span class="card-label">${e(label)}</span></span><button type="button" class="icon-button" id="close" aria-label="${t('close')}">${closeIcon}</button></header>`+layerSwitcher();
const preview=(text,lang)=>`<div class="selection-preview" ${targetAttrs(lang)}><bdi ${targetAttrs(lang)}>${e(text)}</bdi></div>`;
const selectionLabel=r=>t(r.kind==='passage'?'passageSelection':'termSelection');
function sentenceChoice(r){
  const sentence=norm(r.sentence||'');
  if(sentence.length<=r.selected.length||sentence.length>1600)return null;
  const scope=expandSelection(r,sentence);
  return scope?{...scope,kind:'passage',sentence:scope.selected,entryId:''}:null;
}
function selectionCard(r,known=false){
  const passage=r.kind==='passage',canExpand=!!sentenceChoice(r);
  const note=init.completedWord?t('completed'):known?t('known'):'';
  return `<div class="selection-bar-head"><span class="card-logo" aria-hidden="true">${bookIcon}</span><span class="card-label sr-only">${e(selectionLabel(r))}</span><div class="card-content selection-content">${preview(r.selected,r.targetLanguage)}</div><button type="button" class="icon-button selection-close" id="close" aria-label="${t('close')}">${closeIcon}</button></div>
  <footer class="selection-footer">
    <div class="action-row"><button type="button" class="button primary" id="run">${t(passage?'explainPassage':known?'explainHere':'collect')}</button>
    ${canExpand?`<button type="button" class="button secondary" id="sentence">${icon('corner-down-right')}${t(passage?'extend':'sentence')}</button>`:''}</div>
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
const readRetry=()=>`<p class="status error" role="alert">${e(localizeError(state.readError))}</p><button type="button" class="small-button" id="retry-read">${t('reread')}</button>`;
const actionError=()=>state.actionError?`<p class="status error card-action-error" role="alert">${e(localizeError(state.actionError))}</p>`:'';
function knownCard(entry,current,contexts){
  const uncertainty=contextUncertainty(current,entry),lang=entryTargetLang(entry);
  const echo=encounter?.echo;
  const previous=echo?.source?contexts.find(c=>c.id===echo.contextId):contexts.find(c=>c.id!==current?.id);
  const clue=current||previous||contexts[0];
  const direct=init.mode==='known'&&init.readingScaffold==='l2-first';
  const seed=!state.checking&&!state.readError&&!entry.contextCount&&!entry.aliases?.length;
  const concealed=direct&&!state.revealed&&!state.expanded&&(!seed||entry.baseMeanings?.length);
  const origins=echo?.distinctOrigins||entry.distinctOrigins;
  const native=langAttrs(entryNativeLang(current?.nativeLanguage?current:entry));
  const memory=init.mode==='known'&&(echo?.source||previous)?`<aside class="memory-echo">
    <div>${icon('quote')}<span>${origins>1?t('across',{count:origins}):t('again')}</span>
      <span>${t('lastSeen')}</span>${sourceLink(echo?.source||previous.source)}</div>
    ${!concealed&&previous?.meaning?`<p ${langAttrs(entryNativeLang(previous))}>${e(previous.meaning)}</p>`:''}
  </aside>`:'';
  const hints=direct&&clue?`<section class="direct-reading">
    ${clue.l2Gloss?`<p>${!current?`<span>${t('previous')}</span> `:''}<bdi ${langAttrs(lang)}>${e(clue.l2Gloss)}</bdi></p>`:''}
    ${concealed&&clue.sentence?quote(clue.sentence,clue.selected||clue.surface,clue):''}
  </section>`:'';
  const currentHtml=current?`<section class="current-context"><h2>${t('meaning')}${current.senseRelation==='new-sense'?`<span class="sense-change">${t('newSense')}</span>`:''}</h2>
    <p class="context-meaning" ${native}>${e(current.meaning)}</p>${contextCues(current,entry)}
    ${current.explanation?`<p class="explanation" ${native}>${e(current.explanation)}</p>`:''}
    ${uncertainty?`<p class="uncertainty" role="note" ${native}>${e(uncertainty)}</p>`:''}</section>`
    :state.checking?`<section class="current-context"><h2>${t('meaning')}</h2><p class="context-status" role="status">${t('checking')}</p></section>`
    :state.readError?readRetry()
    :seed?'':`<p class="context-status">${entry.contextCount?t('historical',{count:entry.contextCount}):t('unexplained')}</p>`;
  const backfill=backfillStrip(entry,!!current||contexts.length>0);
  const expandedHtml=state.expanded?`<div class="detail-navigation"><div class="entry-tabs" role="tablist" aria-label="${t('details')}">
    <button type="button" role="tab" data-tab="usage" aria-selected="${state.tab==='usage'}">${t('usage')}</button>
    <button type="button" role="tab" data-tab="history" aria-selected="${state.tab==='history'}">${t('history')} <span class="tab-count">${contexts.length}</span></button>
    </div><button type="button" class="text-button" id="collapse">${t('collapse')}</button></div>
    <section class="entry-detail" id="entry-panel" role="tabpanel" tabindex="0" aria-labelledby="entry-tab-${state.tab}">
      ${state.tab==='history'?historyHtml(contexts,{entry}):componentsHtml(entry)+learningHtml(entry)}
    </section>
    ${current&&state.tab==='usage'?`<details class="original-toggle" data-disclosure="current-source" open><summary>${t('original')}${icon('chevron')}</summary>${quote(current.sentence,current.selected||current.surface,current)}</details>`:''}
    <div class="entry-tools">${seed?`<button type="button" class="button primary" id="run">${t('explainHere')}</button>`:`<button type="button" class="text-button" id="regenerate">${t('regenerate')}</button>`}<button type="button" class="text-button" id="pause">${t(entry.paused?'resume':'pause')}</button><button type="button" class="text-button" id="library">${t('edit')}</button></div>`:'';
  const sentenceAction=init.mode==='selection'&&sentenceChoice(init.request)?
    `<button type="button" class="text-button" id="sentence">${icon('corner-down-right')}${t('sentence')}</button>`:'';
  const actions=`<div class="action-row reading-actions">${!current?`<button type="button" class="button primary" id="run">${t('explainHere')}</button>`:''}<button type="button" class="button secondary" id="expand">${t('expand')}<span class="expand-glyph" aria-hidden="true">${icon('expand')}</span></button>${current?`<button type="button" class="text-button regenerate-link" id="regenerate">${icon('refresh')}${t('regenerate')}</button>`:''}${sentenceAction}</div>`;
  const common=baseMeaning(entry);
  const meanings=concealed&&!state.readError?state.checking?'':`<button type="button" id="reveal" aria-keyshortcuts="Space">${t('reveal')} <kbd>${t('space')}</kbd></button>`:
    narrowCard.matches?currentHtml+common:common+currentHtml;
  const surface=init.mode==='known'?init.request.selected:current?.selected||init.request.selected;
  const originalForm=formKey(surface)!==formKey(entry.canonical)?`<p class="context-status">${t('form')}<bdi ${langAttrs(lang)}>${e(surface)}</bdi></p>`:'';
  const retired=init.mode==='selection'&&entryStage(entry)==='internalized'?`<p class="context-status">${t('retired')}</p>`:'';
  return header()+`<div class="card-content">${termHeading(entry)}${originalForm}${retired}${memory}${hints}${meanings}
    ${seed?`<p class="context-status seed-hint" role="status" aria-live="polite">${t('seed')}</p>`:''}
    ${state.checking||!state.data?.entry?'':(state.expanded?backfill+expandedHtml:actions+backfill)+stageControl(entry)}
    ${actionError()}
  </div>${state.undo&&entryStage(entry)==='internalized'?`<div class="stage-undo" role="status">${t('hidden')}<button id="undo-stage" class="text-button">${t('undo')}</button></div>`:''}`;
}
function passageCard(s){
  const native=langAttrs(entryNativeLang(s));
  return header(t('passageNote'))+`<div class="card-content">
    <div class="heading-tools"><h1 class="compact-title">${t('summary')}</h1>${copyButton(s.meaning,t('copyMeaning'))}</div>
    <p class="passage-meaning" ${native}>${e(s.meaning)}</p>
    ${s.explanation?`<p class="explanation" ${native}>${e(s.explanation)}</p>`:''}
    ${s.uncertainty?`<p class="uncertainty" role="note" ${native}>${e(s.uncertainty)}</p>`:''}
    <details class="original-toggle" data-disclosure="passage-source" open><summary>${t('compare')}${icon('chevron')}</summary>${quote(s.text,'',s)}</details>
    ${candidatesHtml(s,(i,c)=>passageCandidateRequest(s,c)?candidates.state(s,i):'unlocated')}${actionError()}
    <div class="entry-tools"><button type="button" class="text-button" id="regenerate">${icon('refresh')}${t('regenerate')}</button></div>
    <p class="micro-copy card-footnote"><span class="status-dot" aria-hidden="true"></span>${t('savedPassage')}</p>
  </div>`;
}
function skeletonHtml(){
  return '<div class="skeleton-lines" aria-hidden="true"><span class="skeleton-line"></span><span class="skeleton-line is-short"></span></div>';
}
function taskCard(task,entry){
  const live=liveStates.has(task.state);
  const ahead=task.state==='queued'&&task.ahead?t('ahead',{count:task.ahead}):'';
  return header(t('task'))+`<div class="card-content task-receipt" data-task-id="${e(task.id)}">${entry?termHeading(entry):preview(task.selected,task.targetLanguage)}
    <p class="task-state ${live?'':'needs-attention'}" role="status"><span class="status-dot ${live?'is-pending':''}" aria-hidden="true"></span>${e(taskLabel(task))}</p>
    ${live?skeletonHtml():''}
    ${task.error?`<p class="task-error" role="alert">${e(localizeError(task.error))}</p>`:`<p class="micro-copy task-hint">${ahead}${t(live?'background':'retained')}</p>`}
    ${entry?baseMeaning(entry):''}
    <div class="action-row"><button type="button" class="text-button" id="tasks">${t('viewTasks')}</button>${taskActions(task)}</div>
    ${actionError()}
  </div>`;
}
function boundaryCard(data){
  const word=data.result.expression.surface,attrs=targetAttrs(state.task?.targetLanguage||data.request.targetLanguage);
  return header(t('confirmExpression'))+`<div class="card-content">
    <p class="boundary-status" role="status">${icon('help')}${t('mark.confirm')}</p>
    <div class="selection-caption">${t('selected')} <bdi ${attrs}>${e(data.request.selected)}</bdi></div><h1 class="term-title${word.length>18?' is-long':''}" ${attrs}><bdi ${attrs}>${e(word)}</bdi></h1>
    <p class="context-meaning" dir="auto">${e(data.result.meaning)}</p><p class="explanation">${t('boundary')}</p>
    <div class="action-row"><button type="button" class="button primary" data-commit="full">${t('full')}</button><button type="button" class="button secondary" data-commit="original">${t('originalOnly')}</button><button type="button" class="text-button" data-task-cancel="${e(data.pendingId)}">${t('cancel')}</button></div>
    ${actionError()}
  </div>`;
}

function render({preserveScroll=false,focusId}={}){
  if(!init)return;
  if(interactionActive){pendingRender={preserveScroll,focusId:focusId||pendingRender?.focusId};return;}
  const {data,task}=state,entry=data?.entry||init.entry;
  const passage=state.request?.kind==='passage'||init.mode==='passage';
  let html,isSelection=false;
  if(init.mode==='notice')html=header()+`<div class="card-content notice-content"><p>${e(t(init.message))}</p></div>`;
  else if(state.loading||state.checking&&!entry){
    const r=state.request||init.request;
    html=header(init.mode==='selection'?selectionLabel(r):undefined)+`<div class="card-content">${entry?termHeading(entry):preview(r.selected,r.targetLanguage)}<p class="loading-text" role="status"><span class="status-dot is-pending" aria-hidden="true"></span>${t(state.loading?'submitting':'looking')}</p>${state.loading?skeletonHtml():''}</div>`;
  }else if(state.submitError){
    html=header()+`<div class="card-content"><h1 class="compact-title">${t('failed')}</h1><p class="error" role="alert">${t('notSent')}${e(localizeError(state.submitError))}</p><div class="action-row"><button type="button" class="button primary" id="retry">${t('retry')}</button><button type="button" class="text-button" id="settings">${t('connection')}</button></div></div>`;
  }else if(task&&task.state!=='done'&&task.state!=='confirm')html=taskCard(task,entry);
  else if(data?.kind==='boundary')html=boundaryCard(data);
  else if(data?.kind==='passage')html=passageCard(data.snippet);
  else if(init.mode==='selection'&&data?.entry&&entryStage(data.entry)!=='internalized'&&!data.current&&!task){isSelection=true;html=selectionCard(init.request,true);}
  else if(data?.entry||entry&&init.mode==='known'&&(state.checking||state.readError))html=knownCard(entry,data?.current,data?.contexts||[]);
  else if(state.readError)html=header()+`<div class="card-content">${readRetry()}</div>`;
  else if(passage||init.mode==='known')html=header()+`<div class="card-content notice-content"><p>${t(passage?'missingPassage':'missingEntry')}</p></div>`;
  else{isSelection=true;html=selectionCard(init.request);}

  desiredWidth=state.expanded?478:(isSelection&&(init.request?.selected?.length||0)<=44?368:430);
  root.className='reading-card'+(state.expanded?' is-expanded':'')+(isSelection?' is-selection':'');
  root.setAttribute('aria-label',isSelection?selectionLabel(init.request):t('annotation'));
  root.setAttribute('aria-busy',String(state.loading||state.checking));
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
    acceptReceipt(receipt);announce(t(receipt.data?'local':'submitted'));
  }catch(error){
    state.loading=false;state.submitError=error.message;render();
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

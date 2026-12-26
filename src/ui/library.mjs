import {
  rpc,$,brand,announce,wireTabs,wireReadingTools,candidateCollection,rememberDisclosures,restoreDisclosures,wireAppNavigation,
} from './client.mjs';
import {onPlatformMessage} from './platform.mjs';
import {escapeHtml as e,keyOf,norm,expressionKind,canonicalizeSourceUrl,passageCandidateRequest,entryStage,displayReading,entryTargetLang,entryNativeLang} from '../shared/core.mjs';
import {entryIdentityKey,TARGET_LANGUAGES,isRtl} from '../shared/languages.mjs';
import {ENTRY_STAGES} from '../shared/text.mjs';
import {exceedsImportBytes,MAX_IMPORT_BYTES,WORD_LIST_TOO_LARGE} from '../shared/word-list.mjs';
import {ui,initLocale,localizeError} from './locale.mjs';
import {t} from './library-messages.mjs';
import {studyExport} from './export.mjs';
import {
  historyHtml,learningHtml,termHeading,quote,closeIcon,bookIcon,baseMeaning,sourceLink,
  componentsHtml,backfillStrip,copyButton,candidatesHtml,stageControl,stageLabel,langAttrs,localizedSourceLabel,
} from './components.mjs';
import {mountCloudStatus} from './cloud-ui.mjs';
import {icon} from './icons.mjs';
import {themeButton,appearanceReady} from './appearance.mjs';
import {taskLabel,taskGroup,taskActions,taskSummary,liveStates} from './tasks.mjs';
import {searchKnowledge,matchExcerpt} from './search.mjs';

const params=new URL(location.href).searchParams;
const views=[['entries','library'],['snippets','passage'],['tasks','tasks']];
const entryFilters=[['all'],['active','stage.active'],['ready'],['polysemy'],['dimmed','stage.dimmed'],
  ['internalized','stage.internalized'],['paused','stage.paused'],['word'],['multi'],['missing-ipa','missingIpa']];
const taskFilters=[['all'],['active'],['attention'],['done']];
const filterControls=(filters,attribute)=>filters.map(([value,label=value])=>`<button type="button" ${attribute}="${value}" data-library-text="${label}" aria-pressed="${value==='all'}"></button>`).join('');
const narrow=matchMedia('(max-width: 960px)'),reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
const taskDate={month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'};
let alphabetical;
let [snapshot,tasks,reading]=await Promise.all([rpc('CR_SNAPSHOT'),rpc('CR_TASK_LIST'),rpc('CR_READING_LOCALE'),appearanceReady]);
initLocale('library',reading,changeLocale);
let view=params.get('view')==='tasks'?'tasks':'entries',selected=params.get(view==='tasks'?'task':'entry')||'';
let detailOpen=!!selected,userClosedDetail=false,query='',tab='usage',sort='recent',entryFilter='all',taskFilter='all';
let detailRevision=0,refreshRevision=0;

$('#app').innerHTML=`<header class="app-header">${brand()}<nav data-library-label="tools">
  <button type="button" class="text-button" id="export" aria-haspopup="dialog" data-library-label="exportBackup" title="">${icon('download')}<span class="header-action-label" data-library-text="export"></span></button>
  <button type="button" class="text-button" id="import" aria-haspopup="dialog" data-library-label="importTitle" title="">${icon('upload')}<span class="header-action-label" data-library-text="import"></span></button>
  <a href="options.html" class="inline-meta" data-library-label="settings" title="">${icon('settings')}<span class="header-action-label" data-library-text="settings"></span></a>${themeButton()}
</nav></header>
<main class="library-layout"><aside class="library-rail">
  <h1 data-library-text="library"></h1>
  <div class="library-nav" role="tablist" data-library-label="types">${views.map(([name,glyph])=>`<button type="button" role="tab" id="view-${name}" data-view="${name}" data-tab="${name}" aria-controls="collection"${name==='tasks'?' data-library-label="generationTasks"':''}>${icon(glyph)}<span data-library-text="${name}"></span><span class="nav-count" id="count-${name}"></span></button>`).join('')}</div>
  <div class="rail-footer"><p class="library-summary" id="library-summary"></p><div class="cloud-rail"></div></div>
</aside>
<div class="library-main" id="collection" role="tabpanel">
  <header class="collection-header">
    <div class="collection-topline"><h2 id="collection-title"></h2>
      <div class="entry-sort">
        <select id="language" data-library-label="language"><option value="" data-library-text="allLanguages"></option>${TARGET_LANGUAGES.map(id=>`<option value="${e(id)}"></option>`).join('')}</select>
        ${icon('arrow-up-down')}<select id="sort" data-library-label="sort">${['recent','distinctOrigins','contexts','alphabetical'].map(key=>`<option value="${key}" data-library-text="${key}"></option>`).join('')}</select>
      </div>
    </div>
    <div class="search-box"><label class="sr-only" for="search" data-library-text="search"></label><input id="search" type="search" dir="auto" aria-keyshortcuts="/" aria-controls="list" autocomplete="off">${icon('search')}<kbd aria-hidden="true">/</kbd><button type="button" class="icon-button search-clear" id="search-clear" data-library-label="clear" hidden>${closeIcon}</button></div>
    <div class="collection-filters entry-filters" role="group" data-library-label="filterEntries">${filterControls(entryFilters,'data-entry-filter')}</div>
    <div class="collection-filters task-filters" role="group" data-library-label="filterTasks" hidden>${filterControls(taskFilters,'data-filter')}</div>
  </header>
  <span id="result-count" class="sr-only" role="status" aria-live="polite"></span><div id="list"></div>
</div>
<aside id="reader-detail" class="library-detail" data-library-label="detail" tabindex="-1"></aside></main>
<dialog id="confirm-dialog" closedby="any" aria-modal="true" aria-labelledby="confirm-title" aria-describedby="confirm-copy"><form method="dialog">
  <h1 id="confirm-title"></h1><p id="confirm-copy"></p>
  <div class="action-row"><button class="button secondary" value="cancel" autofocus data-library-text="cancel"></button><button class="button primary" id="confirm-action" value="confirm"></button></div>
</form></dialog>`;

const layout=$('.library-layout'),list=$('#list'),search=$('#search'),searchClear=$('#search-clear'),panel=$('#reader-detail'),dialog=$('#confirm-dialog');
const rowSelector='[data-entry],[data-task]',rowId=row=>row.dataset.entry||row.dataset.task;
let listMarkup='',detailMarkup='',detailKey='',detailOwner='';
const disclosures=new Map();

function localizeControls(){
  for(const node of document.querySelectorAll('[data-library-text]'))node.textContent=t(node.dataset.libraryText);
  for(const node of document.querySelectorAll('[data-library-label]')){
    const label=t(node.dataset.libraryLabel);
    node.setAttribute('aria-label',label);
    if(node.hasAttribute('title'))node.title=label;
  }
  for(const select of [language,seedLanguage])for(const option of select.options)if(option.value)option.textContent=ui.languageName(option.value);
  for(const option of seedStage.options)option.textContent=stageLabel(option.value);
  seedText.placeholder=t('seedExample');
  renderSeedStatus();
}
function changeLocale(next){
  const changed=reading.uiLocale!==next.uiLocale;
  reading=next;alphabetical=null;
  if(!changed&&sort!=='alphabetical')return;
  const scroll=list.scrollTop;
  if(changed){
    localizeControls();
    $('#live-status').textContent='';
    if(dialog.open)renderConfirmation();
    if(exportDialog.open)populateSources(source.value);
  }
  renderList();list.scrollTop=scroll;
  if(changed)void renderDetail();
  if(exportDialog.open)previewExport();
}

let renderConfirmation;
function confirm(title,copy,action){
  renderConfirmation=()=>{
    $('#confirm-title').textContent=t(title);
    $('#confirm-copy').textContent=typeof copy==='function'?copy():t(copy);
    $('#confirm-action').textContent=t(action);
  };
  renderConfirmation();dialog.showModal();
  return new Promise(resolve=>dialog.addEventListener('close',()=>{
    renderConfirmation=null;
    for(const node of dialog.querySelectorAll('#confirm-title,#confirm-copy,#confirm-action'))node.textContent='';
    const confirmed=dialog.returnValue==='confirm';
    dialog.returnValue='';
    resolve(confirmed);
  },{once:true}));
}
// showModal makes the document inert and restores the opener. Keep Tab
// inside the dialog as well, rather than letting focus escape to browser UI.
for(const modal of document.querySelectorAll('dialog')){
  modal.addEventListener('keydown',event=>{
    if(event.isComposing||event.keyCode===229||event.key!=='Tab')return;
    const controls=[...modal.querySelectorAll('button,select,textarea,input')].filter(el=>!el.disabled&&el.tabIndex>=0&&el.getClientRects().length);
    const first=controls[0],last=controls.at(-1);
    if(document.activeElement===(event.shiftKey?first:last)){
      event.preventDefault();(event.shiftKey?last:first).focus();
    }
  });
  if('closedBy' in modal)continue;
  const outside=event=>{
    const {left,right,top,bottom}=modal.getBoundingClientRect();
    return event.clientX<left||event.clientX>right||event.clientY<top||event.clientY>bottom;
  };
  let pressedOutside=false;
  modal.addEventListener('pointerdown',event=>{pressedOutside=outside(event);});
  modal.addEventListener('pointerup',event=>{if(pressedOutside&&outside(event))modal.close();pressedOutside=false;});
}

const language=$('#language'),entryNeedsIpa=entry=>entryTargetLang(entry)==='en'?!entry.ipaUK||!entry.ipaUS:!entry.reading;
function matchesFilter(item){
  if(language.value&&entryTargetLang(item)!==language.value)return false;
  const stage=entryStage(item);
  switch(entryFilter){
    case 'all':return true;
    case 'ready':return (stage==='active'||stage==='dimmed')&&item.distinctOrigins>=3;
    case 'polysemy':return item.senseCount>1;
    case 'word':return expressionKind(item)==='word';
    case 'multi':return expressionKind(item)!=='word';
    case 'missing-ipa':return entryNeedsIpa(item);
    default:return stage===entryFilter;
  }
}
function filteredEntries(){
  const matches=searchKnowledge(snapshot,'entries',query,ui.locale).filter(({item})=>matchesFilter(item));
  if(sort==='contexts')matches.sort((a,b)=>b.item.contextCount-a.item.contextCount);
  else if(sort==='distinctOrigins')matches.sort((a,b)=>b.item.distinctOrigins-a.item.distinctOrigins);
  else if(sort==='alphabetical'){
    const targetLanguage=language.value||(reading.targetLanguage==='auto'?ui.locale:reading.targetLanguage);
    alphabetical??=new Intl.Collator(targetLanguage,{sensitivity:'base',numeric:true});
    matches.sort((a,b)=>alphabetical.compare(a.item.canonical,b.item.canonical));
  }
  return matches;
}
function searchMatch(match,item){
  if(!match.label)return '';
  const lang=match.target?entryTargetLang(item):entryNativeLang(item);
  return `<p class="row-match"><strong>${e(match.label)}</strong> <bdi ${langAttrs(lang)}>${e(matchExcerpt(match.text,query))}</bdi></p>`;
}
const rowWord=(text,item)=>`<bdi class="row-word-text target-text" ${langAttrs(entryTargetLang(item))}>${e(text)}</bdi>`;
function renderCollection(){
  const entries=view==='entries';
  const sources=new Map();
  if(entries){
    for(const context of snapshot.contexts){
      const previous=sources.get(context.entryId);
      if(!previous||context.createdAt>previous.createdAt)sources.set(context.entryId,context);
    }
  }
  const visible=entries?filteredEntries():searchKnowledge(snapshot,view,query,ui.locale);
  if(!visible.length){
    const filtered=!!keyOf(query)||(entries&&(entryFilter!=='all'||language.value));
    const title=t(filtered?'noMatches':entries?'noEntries':'noSnippets');
    const hint=t(keyOf(query)?'trySearch':filtered?'tryAll':'saveHint');
    return `<div class="collection-empty"><span class="empty-mark" aria-hidden="true">${icon(entries?'book':'passage')}</span><h3>${title}</h3><p>${hint}</p>${!filtered?`<a class="text-link" href="options.html">${t('modelSettings')}</a>`:''}</div>`;
  }
  return visible.map(({item,match})=>{
    const native=entryNativeLang(item);
    if(!entries){
      const src=localizedSourceLabel(item.source),target=langAttrs(entryTargetLang(item));
      return `<button type="button" class="entry-row snippet-row" tabindex="-1" data-entry="${e(item.id)}">
      <p class="snippet-summary" ${langAttrs(native)}>${e(item.meaning)}</p><p class="snippet-text target-text" ${target}><bdi ${target}>${e(item.text.slice(0,160))}${item.text.length>160?'…':''}</bdi></p>
      ${searchMatch(match,item)}<span class="row-meta" title="${e(src)}"><bdi>${e(src)}</bdi></span></button>`;
    }
    const source=sources.get(item.id)?.source,src=source?localizedSourceLabel(source):'',ipa=displayReading(item),stage=entryStage(item);
    return `<button type="button" class="entry-row" tabindex="-1" data-entry="${e(item.id)}">
      <div class="row-word">${rowWord(item.canonical,item)}${ipa?`<bdi class="row-ipa ipa-text">${e(ipa)}</bdi>`:''}${stage!=='active'?`<span class="subtle-badge ${stage}-badge">${stageLabel(stage)}</span>`:''}</div>
      <p ${langAttrs(native)}>${e(item.baseMeanings.join(native.startsWith('zh')?'；':'; '))}</p>${searchMatch(match,item)}
      <div class="row-meta"><span>${ui.formatPlural(item.contextCount,'contexts')}</span>${item.distinctOrigins?`<span>${ui.formatPlural(item.distinctOrigins,'sources')}</span>`:''}${src?`<span class="row-source" title="${e(src)}"><bdi>${e(src)}</bdi></span>`:''}</div>
    </button>`;
  }).join('');
}
function renderTasks(){
  const needle=keyOf(query);
  const items=tasks.filter(task=>(taskFilter==='all'||taskGroup(task)===taskFilter)&&(!needle||keyOf([task.selected,task.source?.title,localizedSourceLabel(task.source),task.original,taskLabel(task)].join(' ')).includes(needle)));
  return `<p class="task-summary">${e(taskSummary(tasks).text)}</p>`+(items.length?items.map(task=>{
    const group=taskGroup(task),source=e(localizedSourceLabel(task.source));
    return `<button type="button" class="entry-row task-row" tabindex="-1" data-task="${e(task.id)}">
    <div class="task-row-status ${group==='attention'?'needs-attention':''}"><span class="status-dot ${group==='active'?'is-pending':''}" aria-hidden="true"></span>${e(taskLabel(task))}</div>
    <div class="row-word">${rowWord(task.selected,task)}</div><div class="row-meta"><span class="row-source" style="text-align:left" title="${source}"><bdi>${source}</bdi></span><time>${e(ui.formatDate(task.createdAt,taskDate))}</time></div></button>`;
  }).join('')
    :`<div class="collection-empty"><h3>${t(needle?'noTaskMatches':taskFilter==='active'?'noActive':taskFilter==='attention'?'noAttention':'noTasks')}</h3><p>${t('taskHint')}</p></div>`)
    +`<p class="task-retention">${t('retention')}</p>`;
}
function syncRows(){
  const previous=list.querySelector('.is-selected'),current=selected?list.querySelector(`[data-${view==='tasks'?'task':'entry'}="${CSS.escape(selected)}"]`):null;
  if(previous!==current){
    previous?.classList.remove('is-selected');previous?.removeAttribute('aria-current');
    current?.classList.add('is-selected');current?.setAttribute('aria-current','true');
  }
  const first=list.querySelector(rowSelector);
  if(previous&&previous!==current)previous.tabIndex=-1;
  if(first)first.tabIndex=current&&first!==current?-1:0;
  if(current)current.tabIndex=0;
  return current;
}
function renderList(){
  $('#count-entries').textContent=snapshot.entries.length;
  $('#count-snippets').textContent=snapshot.snippets.length;
  $('#count-tasks').textContent=tasks.filter(t=>taskGroup(t)!=='done').length;
  $('#library-summary').textContent=t('total',{contexts:ui.formatPlural(snapshot.contexts.length,'contexts')});
  $('#collection-title').textContent=t(view==='tasks'?'generationTasks':view);
  $('.entry-sort').hidden=view!=='entries';
  $('.entry-filters').hidden=view!=='entries';
  $('.task-filters').hidden=view!=='tasks';
  const showIpaFilter=snapshot.entries.some(entryNeedsIpa);
  $('[data-entry-filter="missing-ipa"]').hidden=!showIpaFilter;
  if(!showIpaFilter&&entryFilter==='missing-ipa')entryFilter='all';
  search.placeholder=t(view==='tasks'?'taskSearchHint':'searchHint');
  $('#collection').setAttribute('aria-labelledby','view-'+view);
  for(const button of layout.querySelectorAll('[data-view]')){
    const active=button.dataset.view===view;
    button.setAttribute('aria-selected',String(active));button.tabIndex=active?0:-1;
  }
  for(const [selector,filter] of [['.entry-filters',entryFilter],['.task-filters',taskFilter]]){
    layout.querySelectorAll(selector+' button').forEach(b=>b.setAttribute('aria-pressed',String((b.dataset.entryFilter||b.dataset.filter)===filter)));
  }
  const markup=view==='tasks'?renderTasks():renderCollection();
  const focused=document.activeElement.closest(rowSelector);
  if(markup!==listMarkup){
    listMarkup=markup;list.innerHTML=markup;
    $('#result-count').textContent=ui.formatPlural(list.querySelectorAll(rowSelector).length,view==='entries'?'expressions':view==='snippets'?'passages':'tasks');
    if(focused)[...list.querySelectorAll(rowSelector)].find(row=>rowId(row)===rowId(focused))?.focus({preventScroll:true});
  }
  searchClear.hidden=!query;
  if(!narrow.matches&&!selected&&!userClosedDetail){
    const first=list.querySelector(rowSelector);
    // Desktop previews the first row; only explicit navigation opens a narrow detail.
    if(first)selected=rowId(first);
  }
  syncRows();
}

const fields=form=>[...form.elements].filter(el=>el.name&&'defaultValue' in el);
const draftFields=form=>fields(form).filter(input=>input.value!==input.defaultValue);
let detailStatus='',detailError=false;
function setDetailStatus(text,error=false){
  detailStatus=text;detailError=error;
  const status=panel.querySelector('#status,#task-error');
  if(status){status.textContent=!text?'':error?localizeError(text):t(text);status.className=error?'status error':'status';status.setAttribute('role',error?'alert':'status');}
}
function replaceDetail(markup,key,owner){
  if(key===detailKey&&markup===detailMarkup)return false;
  const preserve=detailKey===key,oldForm=preserve?panel.querySelector('#edit-form'):null;
  const drafts=oldForm?draftFields(oldForm).map(input=>[input.name,input.value]):[];
  const active=panel.contains(document.activeElement)?document.activeElement:null;
  const selection=oldForm?.contains(active)&&active.name?{name:active.name,start:active.selectionStart,end:active.selectionEnd,direction:active.selectionDirection,scroll:active.scrollTop}:null;
  const scroll=panel.scrollTop;
  if(owner===detailOwner)rememberDisclosures(panel,disclosures);else disclosures.clear();
  detailKey=key;detailOwner=owner;detailMarkup=markup;panel.innerHTML=markup;
  restoreDisclosures(panel,disclosures);
  if(preserve){
    const form=panel.querySelector('#edit-form');
    for(const [name,value] of drafts){const input=form?.elements.namedItem(name);if(input)input.value=value;}
    if(selection){
      const input=form?.elements.namedItem(selection.name);
      input?.focus({preventScroll:true});input?.setSelectionRange(selection.start,selection.end,selection.direction);
      if(input)input.scrollTop=selection.scroll;
    }else if(active?.dataset.tab)panel.querySelector(`[data-tab="${CSS.escape(active.dataset.tab)}"]`)?.focus({preventScroll:true});
    else if(active?.id)panel.querySelector('#'+CSS.escape(active.id))?.focus({preventScroll:true});
    panel.scrollTop=scroll;
  }else panel.scrollTop=0;
  setDetailStatus(detailStatus,detailError);
  return true;
}

const detailTopline=label=>`<div class="detail-topline"><span>${e(label)}</span><button type="button" class="icon-button" id="close-detail" aria-label="${t('closeDetail')}">${closeIcon}</button></div>`;
const detailStatusNode='<p id="status" class="status" aria-live="polite"></p>';
function expressionDetail(entry,contexts){
  const native=entryNativeLang(entry);
  const edit=tab==='edit'?`<form id="edit-form">
    <label class="field">${t('base')}<textarea name="base" rows="3" ${langAttrs(native)}>${e(entry.baseMeanings.join(native.startsWith('zh')?'；':'\n'))}</textarea></label>
    <label class="field">${t('note')}<textarea name="note" rows="4" ${langAttrs(native)}>${e(entry.note)}</textarea></label>
    <div class="edit-ipa-fields">
      ${(entryTargetLang(entry)==='en'?['ipaUK','ipaUS']:['reading','romanization']).map(name=>
        `<label class="field">${t(name)}<input name="${name}" dir="auto" value="${e(entry[name]||'')}" spellcheck="false" autocomplete="off"></label>`).join('')}
    </div>
    <button type="submit" class="button primary" id="save-edits">${t('saveEdits')}</button><p class="micro-copy">${t('keepEdits')}</p>
  </form>`:'';
  const stats=[entry.distinctOrigins&&ui.formatPlural(entry.distinctOrigins,'sources'),entry.senseCount&&ui.formatPlural(entry.senseCount,'senses'),entry.distinctRegisters&&t('registers',{count:entry.distinctRegisters})].filter(Boolean);
  return `${detailTopline(stats.length?stats.join(t('separator')):t('entryNotes'))}${termHeading(entry)}${baseMeaning(entry)}${stageControl(entry)}${backfillStrip(entry,contexts.length>0)}
  <div class="entry-tabs" role="tablist" aria-label="${t('entryData')}">
    <button type="button" role="tab" data-tab="usage" aria-selected="${tab==='usage'}">${t('usage')}</button>
    <button type="button" role="tab" data-tab="history" aria-selected="${tab==='history'}">${t('history')} <span class="tab-count">${contexts.length}</span></button>
    <button type="button" role="tab" data-tab="edit" aria-selected="${tab==='edit'}">${t('edit')}</button>
  </div>
  <div class="entry-detail" id="entry-panel" role="tabpanel" tabindex="0" aria-labelledby="entry-tab-${tab}">${tab==='history'?historyHtml(contexts,{entry,allowDelete:true}):tab==='edit'?edit:componentsHtml(entry)+learningHtml(entry)}</div>
  <div class="entry-tools">
    ${contexts.length?`<button type="button" class="text-button" id="regenerate-entry">${icon('refresh')}${t('regenerate')}</button>`:''}
    <button type="button" class="text-button" id="pause">${icon(entry.paused?'eye':'eye-off')}${t(entry.paused?'resume':'pause')}</button>
    <button type="button" class="text-button danger" id="delete">${icon('trash')}${t('deleteEntry')}</button>
  </div>${detailStatusNode}`;
}
function snippetDetail(snippet){
  const saved=new Set(),url=canonicalizeSourceUrl(snippet.source?.url);
  for(const c of snapshot.contexts){
    if(canonicalizeSourceUrl(c.source?.url)===url&&norm(c.context)===norm(snippet.context)){
      saved.add(JSON.stringify([c.entryId,keyOf(c.selected),norm(c.before),norm(c.after)]));
    }
  }
  const ids=new Map(snapshot.entries.map(entry=>[entryIdentityKey(entry.canonical,entry.targetLanguage),entry.id]));
  const stateFor=(i,c)=>{
    const request=passageCandidateRequest(snippet,c);
    if(!request)return 'unlocated';
    const collected=saved.has(JSON.stringify([ids.get(entryIdentityKey(c.canonical,snippet.targetLanguage)),keyOf(request.selected),request.before,request.after]));
    return collected?'saved':candidates.state(snippet,i);
  };
  const native=langAttrs(entryNativeLang(snippet));
  return `${detailTopline(t('snippetNotes'))}<div class="heading-tools"><h2 class="passage-heading">${t('snippetHeading')}</h2>${copyButton(snippet.meaning,t('copySnippet'))}</div>
    <p class="passage-meaning" ${native}>${e(snippet.meaning)}</p>
    ${snippet.explanation?`<p class="explanation" ${native}>${e(snippet.explanation)}</p>`:''}
    ${snippet.uncertainty?`<p class="uncertainty" role="note" ${native}>${e(snippet.uncertainty)}</p>`:''}
    ${quote(snippet.text,'',snippet)}<p class="source-line">${sourceLink(snippet.source)}</p>
    ${candidatesHtml(snippet,stateFor)}
    <div class="entry-tools"><button type="button" class="text-button danger" id="delete-snippet">${icon('trash')}${t('deleteSnippet')}</button></div>${detailStatusNode}`;
}
function taskDetail(task){
  const item=task.data?.entry||task.data?.snippet||tasks.find(row=>row.id===task.id)||task;
  const targetLanguage=entryTargetLang(item),target=langAttrs(targetLanguage),native=langAttrs(entryNativeLang(item));
  return `${detailTopline(t('generationTasks'))}
    <h2 class="task-selection target-text${task.selected.length>18?' is-long':''}" ${target}><bdi ${target}>${e(task.selected)}</bdi></h2>
    <p class="task-state ${taskGroup(task)==='attention'?'needs-attention':''}" role="status"><span class="status-dot ${taskGroup(task)==='active'?'is-pending':''}" aria-hidden="true"></span>${e(taskLabel(task))}</p>
    <p class="task-provider">${task.mode==='oauth'?t('subscription'):'API'} <span><bdi>${e(task.model)}</bdi></span></p>
    ${task.anchorStatus==='changed'?`<p class="task-anchor-note">${t('moved')}</p>`:''}
    ${task.error?`<p class="task-error" role="alert">${e(localizeError(task.error))}</p>`:''}
    ${task.learning?.error?`<p class="task-error">${e(t('learningError',{error:localizeError(task.learning.error)}))}</p>`:''}
    ${task.state==='queued'?`<p class="explanation">${task.ahead?t('ahead',{count:task.ahead}):t('queued')}</p>`:''}
    ${task.state==='confirm'?`<section class="current-context"><h3 class="target-text" ${target}><bdi ${target}>${e(task.data.result.expression.surface)}</bdi></h3><p class="context-meaning" ${native}>${e(task.data.result.meaning)}</p><p class="explanation">${t('boundary')}</p></section><div class="action-row"><button type="button" class="button primary" data-confirm="full">${t('fullExpression')}</button><button type="button" class="text-button" data-confirm="original">${t('keepSelection')}</button></div>`:''}
    ${task.data?.kind==='term'?`<section class="task-result"><p class="context-meaning" ${native}>${e(task.data.current?.meaning||'')}</p><button type="button" class="text-button" id="open-entry">${t('openEntry')}</button></section>`:''}
    ${task.data?.kind==='passage'?`<section class="task-result"><p class="context-meaning" ${native}>${e(task.data.snippet.meaning)}</p><button type="button" class="text-button" id="open-snippet">${t('openSnippet')}</button></section>`:''}
    <div class="action-row">${taskActions(task)}</div>
    ${liveStates.has(task.state)?`<p class="micro-copy">${t('background')}</p>`:''}
    ${task.request?`<details class="original-toggle" data-disclosure="task-source" open><summary>${t('taskOriginal')}${icon('chevron')}</summary>${quote(task.request.context,task.request.selected,{...task.request,targetLanguage})}</details>`:''}
    ${task.source?.url?`<p class="source-line">${sourceLink(task.source)}</p>`:''}<p id="task-error" class="status" aria-live="polite"></p>`;
}

async function renderDetail(){
  const revision=++detailRevision;
  layout.classList.toggle('has-detail',!!selected&&detailOpen);
  const owner=`${view}:${selected}`,key=`${owner}:${tab}`;
  if(!selected){
    replaceDetail(`<div class="detail-placeholder"><span class="placeholder-icon" aria-hidden="true">${view==='entries'?bookIcon:icon(view==='tasks'?'tasks':'passage')}</span><p>${t(view==='entries'?'chooseEntry':view==='snippets'?'chooseSnippet':'chooseTask')}</p></div>`,key,owner);
    return;
  }
  const click=(selector,fn)=>panel.querySelector(selector)?.addEventListener('click',fn);
  if(view==='tasks'){
    let task;
    try{task=await rpc('CR_TASK_GET',{id:selected});}
    catch(error){
      if(revision===detailRevision)replaceDetail(detailTopline(t('generationTasks'))+`<p class="error" role="alert">${e(error.message)}</p>`,key,owner);
    }
    if(revision!==detailRevision)return;
    if(task===null){closeDetail();return;}
    if(task&&replaceDetail(taskDetail(task),key,owner))bindTask(task);
  }else if(view==='snippets'){
    const snippet=snapshot.snippets.find(item=>item.id===selected);
    if(!snippet){closeDetail();return;}
    if(replaceDetail(snippetDetail(snippet),key,owner)){
      panel.querySelectorAll('[data-candidate]').forEach(b=>b.addEventListener('click',()=>{
        setDetailStatus('');void candidates.save(snippet,Number(b.dataset.candidate));
      }));
      click('#delete-snippet',event=>removeSnippet(snippet,event.currentTarget));
    }
  }else{
    const entry=snapshot.entries.find(item=>item.id===selected);
    if(!entry){closeDetail();return;}
    const contexts=snapshot.contexts.filter(c=>c.entryId===entry.id).sort((a,b)=>b.createdAt.localeCompare(a.createdAt));
    if(replaceDetail(expressionDetail(entry,contexts),key,owner))bindEntry(entry,contexts);
  }
  panel.querySelector('#close-detail')?.addEventListener('click',closeDetail);
}
function clearDetailStatus(){detailStatus='';detailError=false;}
function closeDetail(){
  const restore=syncRows();
  selected='';detailOpen=false;userClosedDetail=true;clearDetailStatus();syncRows();void renderDetail();
  if(restore)restore.focus({preventScroll:true});else search.focus({preventScroll:true});
}
function selectRow(row,{reveal=false}={}){
  const id=rowId(row);
  userClosedDetail=false;
  if(selected!==id){selected=id;tab='usage';clearDetailStatus();}
  detailOpen=reveal||!narrow.matches;
  syncRows();
  void renderDetail().then(()=>{
    if(reveal&&narrow.matches&&id===selected&&detailOpen)(panel.querySelector('#close-detail')||panel).focus({preventScroll:true});
  });
}
function switchView(next,id=''){
  view=next;selected=id;detailOpen=!!id;userClosedDetail=false;tab='usage';query='';search.value='';clearDetailStatus();
  if(id){if(next==='tasks')taskFilter='all';else if(next==='entries')resetEntryFilters();}
  $('.library-main').scrollTop=0;renderList();void renderDetail();
}
async function runAction(button,action){
  const owner=detailOwner;button.disabled=true;setDetailStatus('');
  try{await action();}
  catch(error){
    if(owner===detailOwner)setDetailStatus(error.message,true);
    announce(error.message);
  }finally{button.disabled=false;}
}
function bindEntry(entry,contexts){
  wireTabs(panel,value=>{
    tab=value;clearDetailStatus();void renderDetail();
    panel.querySelector('#entry-tab-'+value)?.focus({preventScroll:true});
  });
  const regenerate=event=>runAction(event.currentTarget,async()=>{
    const receipt=await rpc('CR_REGENERATE',{entryId:entry.id,contextId:contexts[0]?.id});
    if(view==='entries'&&selected===entry.id)switchView('tasks',receipt.task.id);
    await refresh();
  });
  panel.querySelector('#regenerate-entry')?.addEventListener('click',regenerate);
  panel.querySelector('[data-backfill]')?.addEventListener('click',regenerate);
  panel.querySelector('[data-enrich]')?.addEventListener('click',event=>runAction(event.currentTarget,async()=>{
    await rpc('CR_ENRICH',{id:entry.id});await refresh();
  }));
  for(const button of panel.querySelectorAll('[data-stage]'))button.onclick=()=>{
    const {stage}=button.dataset;
    if(entryStage(entry)===stage)return;
    void runAction(button,async()=>{
      await rpc('CR_SET_STAGE',{id:entry.id,stage});await refresh();
      announce(stageLabel(stage));
    });
  };
  panel.querySelector('#pause').addEventListener('click',event=>runAction(event.currentTarget,async()=>{
    await rpc('CR_PAUSE',{id:entry.id,paused:!entry.paused});await refresh();
  }));
  panel.querySelector('#edit-form')?.addEventListener('submit',event=>{
    event.preventDefault();
    const changed=draftFields(event.currentTarget),patch=Object.fromEntries(changed.map(input=>[input.name,input.value]));
    if(!changed.length){setDetailStatus('unchanged');return;}
    void runAction(event.submitter||event.currentTarget.querySelector('[type=submit]'),async()=>{
      await rpc('CR_EDIT',{id:entry.id,...patch});
      await refresh();announce(t('savedAnnouncement'));
      if(view==='entries'&&selected===entry.id)setDetailStatus('saved');
    });
  });
  panel.querySelector('#delete').addEventListener('click',async event=>{
    const button=event.currentTarget;
    const expression=isRtl(entryTargetLang(entry))?`\u2067${entry.canonical}\u2069`:entry.canonical;
    if(!await confirm('removeEntry',()=>t('removeEntryCopy',{expression,contexts:ui.formatPlural(contexts.length,'contexts')}),'delete'))return;
    void runAction(button,async()=>{
      await rpc('CR_DELETE_ENTRY',{id:entry.id});announce(t('entryDeleted'));await refresh();
    });
  });
  for(const button of panel.querySelectorAll('[data-delete-context]')){
    button.addEventListener('click',async()=>{
      if(!await confirm('removeContext','removeContextCopy','delete'))return;
      void runAction(button,async()=>{
        await rpc('CR_DELETE_CONTEXT',{id:button.dataset.deleteContext});announce(t('contextDeleted'));await refresh();
      });
    });
  }
}
async function removeSnippet(snippet,button){
  if(!await confirm('removeSnippet','removeSnippetCopy','deleteSnippet'))return;
  void runAction(button,async()=>{
    await rpc('CR_DELETE_SNIPPET',{id:snippet.id});announce(t('snippetDeleted'));await refresh();
  });
}
function bindTask(task){
  const act=(type,payload,button)=>runAction(button,async()=>{await rpc(type,payload);await refresh();});
  panel.querySelectorAll('[data-task-retry]').forEach(b=>b.addEventListener('click',()=>act('CR_TASK_RETRY',{id:b.dataset.taskRetry},b)));
  panel.querySelectorAll('[data-task-cancel]').forEach(b=>b.addEventListener('click',()=>act('CR_TASK_CANCEL',{id:b.dataset.taskCancel},b)));
  panel.querySelector('[data-task-settings]')?.addEventListener('click',event=>runAction(event.currentTarget,()=>rpc('CR_OPEN_SETTINGS')));
  panel.querySelectorAll('[data-confirm]').forEach(b=>b.addEventListener('click',()=>act('CR_COMMIT',{id:task.id,original:b.dataset.confirm==='original'},b)));
  panel.querySelector('#open-entry')?.addEventListener('click',()=>switchView('entries',task.entryId));
  panel.querySelector('#open-snippet')?.addEventListener('click',()=>switchView('snippets',task.data.snippet.id));
}

const candidates=candidateCollection({
  render:()=>{if(view==='snippets')void renderDetail();},
  refresh,
  reportError:message=>{if(view==='snippets')setDetailStatus(message,true);announce(message);},
});
async function refresh(){
  const revision=++refreshRevision,data=await Promise.all([rpc('CR_SNAPSHOT'),rpc('CR_TASK_LIST')]);
  if(revision!==refreshRevision)return;
  [snapshot,tasks]=data;
  renderList();await renderDetail();
}
wireAppNavigation(document);
wireReadingTools(panel);
list.addEventListener('click',event=>{
  const row=event.target.closest(rowSelector);
  if(row)selectRow(row,{reveal:true});
});
function navigateRows(event,from){
  const adjacent=event.key==='ArrowDown'?from?.nextElementSibling:from?.previousElementSibling;
  const next=from?adjacent?.matches(rowSelector)?adjacent:from:list.querySelector(rowSelector);
  if(!next)return;
  event.preventDefault();selectRow(next);
  next.focus({preventScroll:true});
  next.scrollIntoView({block:'nearest',behavior:reducedMotion.matches?'instant':'smooth'});
}
list.addEventListener('keydown',event=>{
  if(event.isComposing||event.keyCode===229)return;
  const row=event.target.closest(rowSelector);
  if(row&&['ArrowDown','ArrowUp'].includes(event.key))navigateRows(event,row);
});
search.addEventListener('keydown',event=>{if(!event.isComposing&&event.keyCode!==229&&event.key==='ArrowDown')navigateRows(event,null);});
search.addEventListener('input',()=>{
  query=search.value;$('.library-main').scrollTop=0;renderList();
});
searchClear.addEventListener('click',()=>{
  query='';search.value='';$('.library-main').scrollTop=0;renderList();search.focus({preventScroll:true});
});
document.addEventListener('keydown',event=>{
  if(dialog.open||exportDialog.open||importDialog.open||event.isComposing||event.keyCode===229)return;
  if(event.key==='/'&&!event.ctrlKey&&!event.metaKey&&!event.altKey&&!event.target.closest('input,textarea,select,[contenteditable]')){
    event.preventDefault();
    if(narrow.matches&&detailOpen){detailOpen=false;layout.classList.remove('has-detail');}
    search.focus();
  }
  if(event.key==='Escape'){
    const filtered=view==='entries'?entryFilter!=='all'||language.value:view==='tasks'&&taskFilter!=='all';
    if(query||filtered){
      event.preventDefault();query='';search.value='';
      if(view==='entries')resetEntryFilters();else if(view==='tasks')taskFilter='all';
      renderList();
      if(narrow.matches&&detailOpen){detailOpen=false;layout.classList.remove('has-detail');}
      search.focus();
    }else if(detailOpen&&narrow.matches){event.preventDefault();closeDetail();}
  }
});
const viewTabs=$('.library-nav'),horizontalTabs=matchMedia('(max-width: 640px)');
const orientViews=()=>viewTabs.setAttribute('aria-orientation',horizontalTabs.matches?'horizontal':'vertical');
orientViews();horizontalTabs.addEventListener('change',orientViews);
wireTabs(viewTabs,next=>switchView(next));
for(const b of layout.querySelectorAll('[data-filter],[data-entry-filter]'))b.addEventListener('click',()=>{
  if(view==='entries')entryFilter=b.dataset.entryFilter;else taskFilter=b.dataset.filter;
  $('.library-main').scrollTop=0;renderList();
});
$('#sort').addEventListener('change',event=>{sort=event.target.value;$('.library-main').scrollTop=0;renderList();});

function resetEntryFilters(){
  entryFilter='all';language.value='';alphabetical=null;
  $('.entry-filters').scrollLeft=0;
}
language.onchange=()=>{
  alphabetical=null;list.scrollTop=0;renderList();
};

const exportDialog=$('#export-dialog'),format=$('#export-format'),scope=$('#export-scope'),source=$('#export-source');
let prepared;
function previewExport(){
  const full=format.value==='json',bySource=scope.value==='source';
  $('#scope-field').hidden=full;$('#source-field').hidden=full||!bySource;
  const date=new Date().toISOString().slice(0,10);
  if(full){
    prepared={date};
    $('#export-preview').textContent=t('backupPreview');
  }else{
    const entries=scope.value==='filtered'?filteredEntries().map(({item})=>item):
      scope.value==='learning'?snapshot.entries.filter(item=>entryStage(item)!=='internalized'):snapshot.entries;
    const contexts=bySource?snapshot.contexts.filter(c=>canonicalizeSourceUrl(c.source?.url)===source.value):snapshot.contexts;
    prepared={date,...studyExport(format.value,entries,contexts,date,ui.locale)};
    $('#export-preview').textContent=t('exportCount',{contexts:ui.formatPlural(prepared.count,'contexts')})+
      (prepared.skipped?t('skipped',{count:prepared.skipped}):'')+t(format.value==='tsv'?'tsvPreview':'mdPreview');
  }
  $('#export-action').disabled=!full&&!prepared.count;
}
function populateSources(selectedUrl){
  const sources=new Map();
  for(const {source:item} of snapshot.contexts){
    const key=canonicalizeSourceUrl(item?.url);
    if(key&&!sources.has(key))sources.set(key,item.title||localizedSourceLabel(item));
  }
  source.replaceChildren(...Array.from(sources,([url,label])=>new Option(label,url)));
  if(sources.has(selectedUrl))source.value=selectedUrl;
  scope.querySelector('[value=source]').disabled=!sources.size;
}
$('#export').onclick=()=>{
  populateSources();
  scope.querySelector('[value=filtered]').disabled=view!=='entries';
  scope.value=view==='entries'&&(entryFilter!=='all'||language.value||query)?'filtered':'learning';
  previewExport();exportDialog.showModal();
};
exportDialog.onchange=previewExport;
exportDialog.onclose=()=>{prepared=null;};
$('#export-cancel').onclick=()=>exportDialog.close();
exportDialog.querySelector('form').onsubmit=async event=>{
  event.preventDefault();
  const ext=format.value,{date,text}=prepared;
  try{
    const content=ext==='json'?JSON.stringify(await rpc('CR_EXPORT'),null,2):text;
    const type={json:'application/json',tsv:'text/tab-separated-values;charset=utf-8',md:'text/markdown;charset=utf-8'}[ext];
    const url=URL.createObjectURL(new Blob([content],{type}));
    const a=document.createElement('a');a.href=url;a.download=`context-reader-${date}.${ext}`;a.click();
    setTimeout(()=>URL.revokeObjectURL(url),1000);exportDialog.close();
  }catch(error){$('#export-preview').textContent=error.message;}
};
const importDialog=$('#import-dialog'),seedLanguage=$('#seed-language'),seedStage=$('#seed-stage');
const seedText=$('#seed-text'),seedFile=$('#seed-file'),seedSubmit=$('#seed-import'),seedStatus=$('#seed-status');
for(const code of TARGET_LANGUAGES)seedLanguage.add(new Option('',code));
for(const stage of ENTRY_STAGES)seedStage.add(new Option('',stage));
let seedMessage='',seedCounts;
function renderSeedStatus(message=seedMessage,counts=seedCounts){
  seedMessage=message;seedCounts=counts;
  seedStatus.classList.toggle('error',!!message&&!['seedSelected','importing','seedsImported'].includes(message));
  seedStatus.textContent=message?localizeError(t(message,counts)):'';
}
function importTab(name){
  for(const button of importDialog.querySelectorAll('[role=tab]')){
    const active=button.dataset.tab===name;
    button.tabIndex=active?0:-1;button.setAttribute('aria-selected',String(active));
    document.getElementById(button.getAttribute('aria-controls')).hidden=!active;
  }
}
wireTabs(importDialog,importTab);
$('#import').onclick=()=>{
  if(seedSubmit.getAttribute('aria-disabled')==='true'){importDialog.showModal();return;}
  importTab('words');renderSeedStatus('');
  seedLanguage.value=reading.targetLanguage==='auto'?language.value||'en':reading.targetLanguage;
  seedStage.value='active';seedText.value='';seedFile.value='';
  importDialog.showModal();
};
for(const button of importDialog.querySelectorAll('[data-close-import]'))button.onclick=()=>importDialog.close();
$('#choose-backup').onclick=()=>$('#import-file').click();
$('#choose-seeds').onclick=()=>seedFile.click();
seedText.oninput=()=>{seedFile.value='';renderSeedStatus('');};
seedFile.onchange=()=>{
  const file=seedFile.files[0];if(!file)return;
  if(file.size>MAX_IMPORT_BYTES){seedFile.value='';renderSeedStatus(WORD_LIST_TOO_LARGE);return;}
  seedText.value='';
  renderSeedStatus('seedSelected',{name:file.name});
};
$('#seed-form').onsubmit=async event=>{
  event.preventDefault();
  if(seedSubmit.getAttribute('aria-disabled')==='true')return;
  const file=seedFile.files[0];
  let text=seedText.value;
  if(exceedsImportBytes(text)){renderSeedStatus(WORD_LIST_TOO_LARGE);return;}
  if(!file&&!text.trim()){renderSeedStatus('请先选择文件或粘贴词单。');seedText.focus();return;}
  const busy=value=>{
    seedSubmit.setAttribute('aria-disabled',String(value));
    seedText.readOnly=value;
    for(const el of [seedLanguage,seedStage,$('#choose-seeds'),$('#backup-tab')])el.disabled=value;
  };
  busy(true);renderSeedStatus('importing');
  try{
    if(file){
      try{text=await file.text();}
      catch{seedFile.value='';renderSeedStatus('seedReadFailed');return;}
    }
    const result=await rpc('CR_IMPORT_SEEDS',{text,targetLanguage:seedLanguage.value,stage:seedStage.value});
    renderSeedStatus('seedsImported',result);
    seedText.value='';seedFile.value='';
  }catch(error){renderSeedStatus(error.message);return;}
  finally{busy(false);if(!importDialog.open)announce(seedStatus.textContent);}
  if(refreshTimer){clearTimeout(refreshTimer);refreshTimer=null;}
  await refresh().catch(error=>announce(error.message));
};
$('#import-file').addEventListener('change',async event=>{
  const file=event.target.files[0];
  if(!file)return;
  importDialog.close();
  try{
    if(file.size>MAX_IMPORT_BYTES)return await confirm('importFailed','tooLarge','gotIt');
    const data=JSON.parse(await file.text());
    if(!Array.isArray(data?.entries)||!Array.isArray(data.contexts))return await confirm('importFailed','invalid','gotIt');
    if(await confirm('importBackup',()=>t('importCopy',{expressions:ui.formatPlural(data.entries.length,'expressions'),contexts:ui.formatPlural(data.contexts.length,'contexts')}),'import')){
      const result=await rpc('CR_IMPORT',data);announce(t('imported',{expressions:ui.formatPlural(result.added,'expressions')}));await refresh();
    }
  }catch(error){await confirm('importFailed',error instanceof SyntaxError?'invalid':()=>localizeError(error.message),'gotIt');}
  finally{event.target.value='';}
});
let refreshTimer;
onPlatformMessage(message=>{
  if(['CR_LIBRARY_CHANGED','CR_TASKS_CHANGED','CR_REVISITS_CHANGED'].includes(message.type)){
    clearTimeout(refreshTimer);refreshTimer=setTimeout(()=>void refresh().catch(error=>announce(error.message)),40);
  }
});
localizeControls();renderList();void renderDetail();mountCloudStatus($('.cloud-rail'),{compact:true});

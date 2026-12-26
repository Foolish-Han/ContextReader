import {
  rpc,$,brand,announce,wireTabs,wireReadingTools,candidateCollection,rememberDisclosures,restoreDisclosures,wireAppNavigation,
} from './client.mjs';
import {onPlatformMessage} from './platform.mjs';
import {escapeHtml as e,keyOf,norm,expressionKind,sourceLabel,canonicalizeSourceUrl,passageCandidateRequest,entryStage,displayReading,entryTargetLang} from '../shared/core.mjs';
import {entryIdentityKey,TARGET_LANGUAGES} from '../shared/languages.mjs';
import {studyExport} from './export.mjs';
import {
  historyHtml,learningHtml,termHeading,quote,closeIcon,bookIcon,baseMeaning,sourceLink,
  componentsHtml,backfillStrip,copyButton,candidatesHtml,stageControl,stageLabel,
} from './components.mjs';
import {mountCloudStatus} from './cloud-ui.mjs';
import {icon} from './icons.mjs';
import {themeButton,appearanceReady} from './appearance.mjs';
import {taskLabel,taskGroup,taskActions,taskSummary,liveStates} from './tasks.mjs';
import {searchKnowledge,matchExcerpt} from './search.mjs';

const params=new URL(location.href).searchParams;
const views=[['entries','library','表达'],['snippets','passage','句段'],['tasks','tasks','任务']];
const entryFilters=[['all','全部'],['active','关注中'],['ready','高重逢待毕业'],['polysemy','多义演变'],['dimmed','眼熟渐淡'],
  ['internalized','已内化'],['paused','已暂停'],['word','单词'],['multi','短语与复合词'],['missing-ipa','待补音标']];
const languageNames=new Intl.DisplayNames(['zh-CN'],{type:'language'});
const taskFilters=[['all','全部'],['active','进行中'],['attention','需处理'],['done','已完成']];
const filterControls=(filters,attribute)=>filters.map(([value,label])=>`<button type="button" ${attribute}="${value}" aria-pressed="${value==='all'}">${label}</button>`).join('');
const narrow=matchMedia('(max-width: 960px)'),reducedMotion=matchMedia('(prefers-reduced-motion: reduce)');
let alphabetical;
const taskDate=new Intl.DateTimeFormat('zh-CN',{month:'numeric',day:'numeric',hour:'2-digit',minute:'2-digit'});

let [snapshot,tasks]=await Promise.all([rpc('CR_SNAPSHOT'),rpc('CR_TASK_LIST'),appearanceReady]);
let view=params.get('view')==='tasks'?'tasks':'entries',selected=params.get(view==='tasks'?'task':'entry')||'';
let detailOpen=!!selected,userClosedDetail=false,query='',tab='usage',sort='recent',entryFilter='all',taskFilter='all';
let detailRevision=0,refreshRevision=0;

$('#app').innerHTML=`<header class="app-header">${brand()}<nav aria-label="知识库工具">
  <button type="button" class="text-button" id="export" title="导出备份" aria-label="导出备份">${icon('download')}<span class="header-action-label">导出</span></button>
  <button type="button" class="text-button" id="import" title="导入备份" aria-label="导入备份">${icon('upload')}<span class="header-action-label">导入</span></button>
  <a href="options.html" class="inline-meta" aria-label="设置" title="设置">${icon('settings')}<span class="header-action-label">设置</span></a>${themeButton()}
</nav></header>
<div class="library-layout"><aside class="library-rail">
  <h1>知识库</h1>
  <nav class="library-nav" aria-label="知识类型">${views.map(([name,glyph,label])=>`<button type="button" data-view="${name}"${name==='tasks'?' aria-label="生成任务"':''}>${icon(glyph)}${label}<span class="nav-count" id="count-${name}"></span></button>`).join('')}</nav>
  <div class="rail-footer"><p class="library-summary" id="library-summary"></p><div class="cloud-rail"></div></div>
</aside>
<main class="library-main">
  <header class="collection-header">
    <div class="collection-topline"><h2 id="collection-title">表达</h2>
      <div class="entry-sort">
        <select id="language" aria-label="按语言筛选"><option value="">全部语言</option>${TARGET_LANGUAGES.map(id=>`<option value="${id}">${e(languageNames.of(id))}</option>`).join('')}</select>
        ${icon('arrow-up-down')}<select id="sort" aria-label="表达排序"><option value="recent">最近更新</option><option value="distinctOrigins">跨来源最多</option><option value="contexts">语境最多</option><option value="alphabetical">按字母</option></select>
      </div>
    </div>
    <label class="search-box"><span class="sr-only">搜索知识库</span><input id="search" type="search" placeholder="查找表达、含义、拆解或原句" aria-keyshortcuts="/" autocomplete="off">${icon('search')}<kbd aria-hidden="true">/</kbd><button type="button" class="icon-button search-clear" id="search-clear" aria-label="清空搜索" hidden>${closeIcon}</button></label>
    <div class="collection-filters entry-filters" role="group" aria-label="筛选表达">${filterControls(entryFilters,'data-entry-filter')}</div>
    <div class="collection-filters task-filters" role="group" aria-label="筛选任务" hidden>${filterControls(taskFilters,'data-filter')}</div>
  </header>
  <div id="list"></div>
</main>
<aside id="reader-detail" class="library-detail" aria-label="条目详情" tabindex="-1"></aside></div>
<input type="file" id="import-file" accept="application/json,.json" hidden>
<dialog id="confirm-dialog" closedby="any" aria-labelledby="confirm-title" aria-describedby="confirm-copy"><form method="dialog">
  <h1 id="confirm-title"></h1><p id="confirm-copy"></p>
  <div class="action-row"><button class="button secondary" value="cancel" autofocus>取消</button><button class="button primary" id="confirm-action" value="confirm">确认</button></div>
</form></dialog>`;

const layout=$('.library-layout'),list=$('#list'),search=$('#search'),searchClear=$('#search-clear'),panel=$('#reader-detail'),dialog=$('#confirm-dialog');
const rowSelector='[data-entry],[data-task]',rowId=row=>row.dataset.entry||row.dataset.task;
let listMarkup='',detailMarkup='',detailKey='',detailOwner='';
const disclosures=new Map();

function confirm(title,copy,action){
  $('#confirm-title').textContent=title;
  $('#confirm-copy').textContent=copy;
  $('#confirm-action').textContent=action;
  dialog.showModal();
  return new Promise(resolve=>dialog.addEventListener('close',()=>{
    const confirmed=dialog.returnValue==='confirm';
    dialog.returnValue='';
    resolve(confirmed);
  },{once:true}));
}
// Older Chrome keeps native Escape dismissal; only backdrop clicks need help.
if(!('closedBy' in HTMLDialogElement.prototype)){
  const outside=event=>{
    const {left,right,top,bottom}=dialog.getBoundingClientRect();
    return event.clientX<left||event.clientX>right||event.clientY<top||event.clientY>bottom;
  };
  let pressedOutside=false;
  dialog.addEventListener('pointerdown',event=>{pressedOutside=outside(event);});
  dialog.addEventListener('pointerup',event=>{if(pressedOutside&&outside(event))dialog.close();pressedOutside=false;});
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
  const matches=searchKnowledge(snapshot,'entries',query).filter(({item})=>matchesFilter(item));
  if(sort==='contexts')matches.sort((a,b)=>b.item.contextCount-a.item.contextCount);
  else if(sort==='distinctOrigins')matches.sort((a,b)=>b.item.distinctOrigins-a.item.distinctOrigins);
  else if(sort==='alphabetical'){
    alphabetical??=new Intl.Collator(language.value||undefined,{sensitivity:'base',numeric:true});
    matches.sort((a,b)=>alphabetical.compare(a.item.canonical,b.item.canonical));
  }
  return matches;
}
const searchMatch=match=>match.label?`<p class="row-match"><strong>${e(match.label)}</strong> ${e(matchExcerpt(match.text,query))}</p>`:'';
function renderCollection(){
  const entries=view==='entries';
  const sources=new Map();
  if(entries){
    for(const context of snapshot.contexts){
      const previous=sources.get(context.entryId);
      if(!previous||context.createdAt>previous.createdAt)sources.set(context.entryId,context);
    }
  }
  const visible=entries?filteredEntries():searchKnowledge(snapshot,view,query);
  if(!visible.length){
    const filtered=!!keyOf(query)||(entries&&(entryFilter!=='all'||language.value));
    const title=filtered?'没有匹配结果':entries?'还没有收录表达':'还没有句段笔记';
    const hint=keyOf(query)?'试试中文含义或原句片段。':filtered?'切换到「全部」查看其他表达。':'在文章中划选词句，解释后会保存在这里。';
    return `<div class="collection-empty"><span class="empty-mark" aria-hidden="true">${icon(entries?'book':'passage')}</span><h3>${title}</h3><p>${hint}</p>${!filtered?'<a class="text-link" href="options.html">模型连接设置</a>':''}</div>`;
  }
  return visible.map(({item,match})=>{
    if(!entries){
      const src=sourceLabel(item.source);
      return `<button type="button" class="entry-row snippet-row" data-entry="${e(item.id)}">
      <p class="snippet-summary" dir="auto">${e(item.meaning)}</p><p lang="${entryTargetLang(item)}" dir="auto">${e(item.text.slice(0,160))}${item.text.length>160?'…':''}</p>
      ${searchMatch(match)}<span class="row-meta" title="${e(src)}">${e(src)}</span></button>`;
    }
    const source=sources.get(item.id)?.source,src=source?sourceLabel(source):'',ipa=displayReading(item),stage=entryStage(item);
    return `<button type="button" class="entry-row" data-entry="${e(item.id)}">
      <div class="row-word"><span lang="${entryTargetLang(item)}" dir="auto">${e(item.canonical)}</span>${ipa?`<bdi class="row-ipa">${e(ipa)}</bdi>`:''}${stage!=='active'?`<span class="subtle-badge ${stage}-badge">${stageLabel[stage]}</span>`:''}</div>
      <p dir="auto">${e(item.baseMeanings.join('；'))}</p>${searchMatch(match)}
      <div class="row-meta"><span>${item.contextCount} 条语境</span>${item.distinctOrigins?`<span>${item.distinctOrigins} 处来源</span>`:''}${src?`<span class="row-source" title="${e(src)}">${e(src)}</span>`:''}</div>
    </button>`;
  }).join('');
}
function renderTasks(){
  const needle=keyOf(query);
  const items=tasks.filter(t=>(taskFilter==='all'||taskGroup(t)===taskFilter)&&keyOf([t.selected,t.source?.title,sourceLabel(t.source),t.original,taskLabel(t)].join(' ')).includes(needle));
  return `<p class="task-summary">${e(taskSummary(tasks).text)}</p>`+(items.length?items.map(t=>`<button type="button" class="entry-row task-row" data-task="${e(t.id)}">
    <div class="task-row-status ${taskGroup(t)==='attention'?'needs-attention':''}"><span class="status-dot ${taskGroup(t)==='active'?'is-pending':''}" aria-hidden="true"></span>${e(taskLabel(t))}</div>
    <div class="row-word"><span lang="en">${e(t.selected)}</span></div><div class="row-meta"><span class="row-source" style="text-align:left" title="${e(sourceLabel(t.source))}">${e(sourceLabel(t.source))}</span><time>${e(taskDate.format(t.createdAt))}</time></div></button>`).join('')
    :`<div class="collection-empty"><h3>${needle?'没有找到匹配任务。':taskFilter==='active'?'没有正在生成的解释。':taskFilter==='attention'?'暂时没有需要处理的任务。':'还没有生成任务'}</h3><p>在文章中划选词句后提交解释。</p></div>`)
    +'<p class="task-retention">完成和取消记录保留 7 天；知识库不随记录清理。</p>';
}
function syncRows(){
  const rows=[...list.querySelectorAll(rowSelector)],current=rows.find(row=>rowId(row)===selected),focusable=current||rows[0];
  for(const row of rows){
    row.classList.toggle('is-selected',row===current);
    if(row===current)row.setAttribute('aria-current','true');else row.removeAttribute('aria-current');
    row.tabIndex=row===focusable?0:-1;
  }
  return current;
}
function renderList(){
  $('#count-entries').textContent=snapshot.entries.length;
  $('#count-snippets').textContent=snapshot.snippets.length;
  $('#count-tasks').textContent=tasks.filter(t=>taskGroup(t)!=='done').length;
  $('#library-summary').textContent=`共 ${snapshot.contexts.length} 条语境`;
  $('#collection-title').textContent=view==='entries'?'表达':view==='tasks'?'生成任务':'句段';
  $('.entry-sort').hidden=view!=='entries';
  $('.entry-filters').hidden=view!=='entries';
  $('.task-filters').hidden=view!=='tasks';
  const showIpaFilter=snapshot.entries.some(entryNeedsIpa);
  $('[data-entry-filter="missing-ipa"]').hidden=!showIpaFilter;
  if(!showIpaFilter&&entryFilter==='missing-ipa')entryFilter='all';
  search.placeholder=view==='tasks'?'查找任务、原文或来源':'查找表达、含义、拆解或原句';
  for(const button of layout.querySelectorAll('[data-view]')){
    button.setAttribute('aria-current',button.dataset.view===view?'page':'false');
  }
  for(const [selector,filter] of [['.entry-filters',entryFilter],['.task-filters',taskFilter]]){
    layout.querySelectorAll(selector+' button').forEach(b=>b.setAttribute('aria-pressed',String((b.dataset.entryFilter||b.dataset.filter)===filter)));
  }
  const markup=view==='tasks'?renderTasks():renderCollection();
  const focused=document.activeElement.closest(rowSelector);
  if(markup!==listMarkup){
    listMarkup=markup;list.innerHTML=markup;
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
  if(status){status.textContent=text;status.className=error?'status error':'status';status.setAttribute('role',error?'alert':'status');}
}
function replaceDetail(markup,key,owner){
  if(key===detailKey&&markup===detailMarkup)return false;
  const preserve=detailKey===key,oldForm=preserve?panel.querySelector('#edit-form'):null;
  const drafts=oldForm?draftFields(oldForm).map(input=>[input.name,input.value]):[];
  const active=panel.contains(document.activeElement)?document.activeElement:null;
  const selection=oldForm?.contains(active)&&active.name?{name:active.name,start:active.selectionStart,end:active.selectionEnd,direction:active.selectionDirection}:null;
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
    }else if(active?.id)panel.querySelector('#'+CSS.escape(active.id))?.focus({preventScroll:true});
    panel.scrollTop=scroll;
  }else panel.scrollTop=0;
  setDetailStatus(detailStatus,detailError);
  return true;
}

const detailTopline=label=>`<div class="detail-topline"><span>${label}</span><button type="button" class="icon-button" id="close-detail" aria-label="关闭详情">${closeIcon}</button></div>`;
const detailStatusNode='<p id="status" class="status" aria-live="polite"></p>';
function expressionDetail(entry,contexts){
  const edit=`<form id="edit-form">
    <label class="field">基础释义<textarea name="base" rows="3">${e(entry.baseMeanings.join('；'))}</textarea></label>
    <label class="field">用法备注<textarea name="note" rows="4">${e(entry.note)}</textarea></label>
    <div class="edit-ipa-fields">
      ${(entryTargetLang(entry)==='en'?[['ipaUK','英式音标'],['ipaUS','美式音标']]:[['reading','标准读音'],['romanization','罗马化']]).map(([name,label])=>
        `<label class="field">${label}<input name="${name}" dir="auto" value="${e(entry[name]||'')}" spellcheck="false" autocomplete="off"></label>`).join('')}
    </div>
    <button type="submit" class="button primary">保存修订</button><p class="micro-copy">新增语境不会覆盖你的修订。</p>
  </form>`;
  const stats=[entry.distinctOrigins&&`${entry.distinctOrigins} 处来源`,entry.senseCount&&`${entry.senseCount} 个义项`,entry.distinctRegisters&&`${entry.distinctRegisters} 种语域`].filter(Boolean);
  return `${detailTopline(stats.length?stats.join('，'):'表达笔记')}${termHeading(entry)}${baseMeaning(entry)}${stageControl(entry)}${backfillStrip(entry,contexts.length>0)}
  <div class="entry-tabs" role="tablist" aria-label="表达资料">
    <button type="button" role="tab" data-tab="usage" aria-selected="${tab==='usage'}">用法</button>
    <button type="button" role="tab" data-tab="history" aria-selected="${tab==='history'}">历史 <span class="tab-count">${contexts.length}</span></button>
    <button type="button" role="tab" data-tab="edit" aria-selected="${tab==='edit'}">修订</button>
  </div>
  <div class="entry-detail" id="entry-panel" role="tabpanel" aria-labelledby="entry-tab-${tab}">${tab==='history'?historyHtml(contexts,{entry,allowDelete:true}):tab==='edit'?edit:componentsHtml(entry)+learningHtml(entry)}</div>
  <div class="entry-tools">
    <button type="button" class="text-button" id="regenerate-entry">${icon('refresh')}重新生成</button>
    <button type="button" class="text-button" id="pause">${icon(entry.paused?'eye':'eye-off')}${entry.paused?'恢复标记':'暂停标记'}</button>
    <button type="button" class="text-button danger" id="delete">${icon('trash')}删除表达</button>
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
  return `${detailTopline('句段笔记')}<div class="heading-tools"><h2 class="passage-heading">这段在说什么</h2>${copyButton(snippet.meaning,'复制句段释义')}</div>
    <p class="passage-meaning">${e(snippet.meaning)}</p>
    ${snippet.explanation?`<p class="explanation">${e(snippet.explanation)}</p>`:''}
    ${snippet.uncertainty?`<p class="uncertainty" role="note">${e(snippet.uncertainty)}</p>`:''}
    ${quote(snippet.text,'',snippet)}<p class="source-line">${sourceLink(snippet.source)}</p>
    ${candidatesHtml(snippet,stateFor)}
    <div class="entry-tools"><button type="button" class="text-button danger" id="delete-snippet">${icon('trash')}删除句段</button></div>${detailStatusNode}`;
}
function taskDetail(task){
  return `${detailTopline('生成任务')}
    <h2 class="task-selection${task.selected.length>18?' is-long':''}" lang="en">${e(task.selected)}</h2>
    <p class="task-state ${taskGroup(task)==='attention'?'needs-attention':''}" role="status"><span class="status-dot ${taskGroup(task)==='active'?'is-pending':''}" aria-hidden="true"></span>${e(taskLabel(task))}</p>
    <p class="task-provider">${task.mode==='oauth'?'ChatGPT 订阅':'API'} <span>${e(task.model)}</span></p>
    ${task.anchorStatus==='changed'?'<p class="task-anchor-note">上次打开的原文位置已变化，页面未标记。已提交的内容仍在下方保留。</p>':''}
    ${task.error?`<p class="task-error" role="alert">${e(task.error)}</p>`:''}
    ${task.learning?.error?`<p class="task-error">学习资料：${e(task.learning.error)}</p>`:''}
    ${task.state==='queued'?`<p class="explanation">${task.ahead?`前面还有 ${task.ahead} 项。`:'已排队，等待可用位置。'}</p>`:''}
    ${task.state==='confirm'?`<section class="current-context"><h3 lang="en">${e(task.data.result.expression.surface)}</h3><p class="context-meaning">${e(task.data.result.meaning)}</p><p class="explanation">建议收录完整表达，也可以保留原选区。</p></section><div class="action-row"><button type="button" class="button primary" data-confirm="full">收录完整表达</button><button type="button" class="text-button" data-confirm="original">保留原选区</button></div>`:''}
    ${task.data?.kind==='term'?`<section class="task-result"><p class="context-meaning">${e(task.data.current?.meaning||'')}</p><button type="button" class="text-button" id="open-entry">查看表达与历史</button></section>`:''}
    ${task.data?.kind==='passage'?`<section class="task-result"><p class="context-meaning">${e(task.data.snippet.meaning)}</p><button type="button" class="text-button" id="open-snippet">查看句段笔记</button></section>`:''}
    <div class="action-row">${taskActions(task)}</div>
    ${liveStates.has(task.state)?'<p class="micro-copy">关闭本页，任务仍继续。完全退出 Chrome 后，未发送的任务会在下次恢复。</p>':''}
    ${task.request?`<details class="original-toggle" data-disclosure="task-source" open><summary>本次原文${icon('chevron')}</summary>${quote(task.request.context,task.request.selected)}</details>`:''}
    ${task.source?.url?`<p class="source-line">${sourceLink(task.source)}</p>`:''}<p id="task-error" class="status" aria-live="polite"></p>`;
}

async function renderDetail(){
  const revision=++detailRevision;
  layout.classList.toggle('has-detail',!!selected&&detailOpen);
  const owner=`${view}:${selected}`,key=`${owner}:${tab}`;
  if(!selected){
    replaceDetail(`<div class="detail-placeholder"><span class="placeholder-icon" aria-hidden="true">${view==='entries'?bookIcon:icon(view==='tasks'?'tasks':'passage')}</span><p>${view==='entries'?'选择表达，查看用法与历史':view==='snippets'?'选择句段，读原文与解释':'选择任务，查看生成进度'}</p></div>`,key,owner);
    return;
  }
  const click=(selector,fn)=>panel.querySelector(selector)?.addEventListener('click',fn);
  if(view==='tasks'){
    let task;
    try{task=await rpc('CR_TASK_GET',{id:selected});}
    catch(error){
      if(revision===detailRevision)replaceDetail(detailTopline('生成任务')+`<p class="error" role="alert">${e(error.message)}</p>`,key,owner);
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
  panel.querySelector('#regenerate-entry').addEventListener('click',regenerate);
  panel.querySelector('[data-backfill]')?.addEventListener('click',regenerate);
  panel.querySelector('[data-enrich]')?.addEventListener('click',event=>runAction(event.currentTarget,async()=>{
    await rpc('CR_ENRICH',{id:entry.id});await refresh();
  }));
  for(const button of panel.querySelectorAll('[data-stage]'))button.onclick=()=>{
    const {stage}=button.dataset;
    if(entryStage(entry)===stage)return;
    void runAction(button,async()=>{
      await rpc('CR_SET_STAGE',{id:entry.id,stage});await refresh();
      announce(stageLabel[stage]);
    });
  };
  panel.querySelector('#pause').addEventListener('click',event=>runAction(event.currentTarget,async()=>{
    await rpc('CR_PAUSE',{id:entry.id,paused:!entry.paused});await refresh();
  }));
  panel.querySelector('#edit-form')?.addEventListener('submit',event=>{
    event.preventDefault();
    const changed=draftFields(event.currentTarget),patch=Object.fromEntries(changed.map(input=>[input.name,input.value]));
    if(!changed.length){setDetailStatus('没有需要保存的改动');return;}
    void runAction(event.submitter||event.currentTarget.querySelector('[type=submit]'),async()=>{
      await rpc('CR_EDIT',{id:entry.id,...patch});
      await refresh();announce('修订已保存。');
      if(view==='entries'&&selected===entry.id)setDetailStatus('修订已保存');
    });
  });
  panel.querySelector('#delete').addEventListener('click',async event=>{
    const button=event.currentTarget;
    if(!await confirm('删除这个表达？',`将同时删除“${entry.canonical}”的学习资料和 ${contexts.length} 条语境。`,'删除'))return;
    void runAction(button,async()=>{
      await rpc('CR_DELETE_ENTRY',{id:entry.id});announce('表达已删除。');await refresh();
    });
  });
  for(const button of panel.querySelectorAll('[data-delete-context]')){
    button.addEventListener('click',async()=>{
      if(!await confirm('删除这条语境？','表达、学习资料与其他历史语境会保留。','删除'))return;
      void runAction(button,async()=>{
        await rpc('CR_DELETE_CONTEXT',{id:button.dataset.deleteContext});announce('已删除这条语境。');await refresh();
      });
    });
  }
}
async function removeSnippet(snippet,button){
  if(!await confirm('删除这条句段？','原文中的句段标记也会移除。已收录的表达会保留。','删除句段'))return;
  void runAction(button,async()=>{
    await rpc('CR_DELETE_SNIPPET',{id:snippet.id});announce('句段已删除。');await refresh();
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
  const rows=[...list.querySelectorAll(rowSelector)],index=rows.indexOf(from);
  const next=rows[Math.min(rows.length-1,Math.max(0,index+(event.key==='ArrowDown'?1:-1)))];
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
  if(dialog.open||exportDialog.open||event.isComposing||event.keyCode===229)return;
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
for(const b of layout.querySelectorAll('[data-view]'))b.addEventListener('click',()=>switchView(b.dataset.view));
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
    $('#export-preview').textContent='完整备份包含所有表达、语境与句段，不含模型凭据。';
  }else{
    const entries=scope.value==='filtered'?filteredEntries().map(({item})=>item):
      scope.value==='learning'?snapshot.entries.filter(item=>entryStage(item)!=='internalized'):snapshot.entries;
    const contexts=bySource?snapshot.contexts.filter(c=>canonicalizeSourceUrl(c.source?.url)===source.value):snapshot.contexts;
    prepared={date,...studyExport(format.value,entries,contexts,date)};
    $('#export-preview').textContent=`可导出 ${prepared.count} 条语境。`+(prepared.skipped?`有 ${prepared.skipped} 条无法定位原文，已跳过。`:'')+
      (format.value==='tsv'?'每行一道填空题。导入 Anki 时选择填空题型并允许 HTML。':'按表达分组，保留原句、此处含义与来源。');
  }
  $('#export-action').disabled=!full&&!prepared.count;
}
$('#export').onclick=()=>{
  const sources=new Map();
  for(const {source:item} of snapshot.contexts){
    const key=canonicalizeSourceUrl(item?.url);
    if(key&&!sources.has(key))sources.set(key,item.title||sourceLabel(item));
  }
  source.replaceChildren(...Array.from(sources,([url,label])=>new Option(label,url)));
  scope.querySelector('[value=source]').disabled=!sources.size;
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
$('#import').addEventListener('click',()=>$('#import-file').click());
$('#import-file').addEventListener('change',async event=>{
  const file=event.target.files[0];
  if(!file)return;
  try{
    if(file.size>25*1024*1024)throw new Error('备份文件超过 25 MB，请拆分后导入。');
    const data=JSON.parse(await file.text());
    if(!Array.isArray(data.entries)||!Array.isArray(data.contexts))throw new Error('备份格式不正确。');
    if(await confirm('导入备份',`包含 ${data.entries.length} 个表达与 ${data.contexts.length} 条语境。已有同名表达会保留，重复语境不会翻倍。`,'导入')){
      const result=await rpc('CR_IMPORT',data);announce(`已新增 ${result.added} 个表达。`);await refresh();
    }
  }catch(error){await confirm('导入没有完成',error.message,'知道了');}
  finally{event.target.value='';}
});
let refreshTimer;
onPlatformMessage(message=>{
  if(['CR_LIBRARY_CHANGED','CR_TASKS_CHANGED','CR_REVISITS_CHANGED'].includes(message.type)){
    clearTimeout(refreshTimer);refreshTimer=setTimeout(()=>void refresh().catch(error=>announce(error.message)),40);
  }
});
renderList();void renderDetail();mountCloudStatus($('.cloud-rail'),{compact:true});

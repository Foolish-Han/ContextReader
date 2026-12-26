import {rpc,$,brand,flash,announce} from './client.mjs';
import {escapeHtml as e} from '../shared/core.mjs';
import {taskSummary} from './tasks.mjs';
import {icon} from './icons.mjs';
import {markTypes,markStyle} from '../shared/marks.mjs';
import {themeButton,appearanceReady} from './appearance.mjs';
import {langAttrs} from './components.mjs';
import {initLocale,translator} from './locale.mjs';

const t=translator({
  here:['本页复现表达','On this page'],hidden:['已从原文隐去','Highlights removed'],legend:['原文标记说明','Highlight guide'],
  guide:['眼熟的表达只留微线，已内化的表达不再标记。','Familiar expressions get a faint underline. Learned expressions stay unmarked.'],
  viewTasks:['查看任务','View tasks'],unavailable:['此页面不可用','Unavailable here'],disable:['停用此网站','Disable on this site'],enable:['在此网站启用','Enable on this site'],
  protected:['浏览器保护的页面无法启用。','Your browser protects this page. Open a regular website instead.'],
  off:['本站已停用，其他网站不受影响。','Off for this site only.'],refresh:['尚未捕获正文。请刷新页面，或翻页后返回。','No text found yet. Reload or turn the page and come back.'],
  count:['本页已识别 {count} 处',{one:'{count} match',other:'{count} matches'}],pending:['进行中 {count}','{count} in progress'],
  hide:['暂隐本页标记','Hide highlights'],show:['显示本页标记','Show highlights'],
  learned:['标为已内化','Mark as learned'],markLearned:['将 {word} 标为已内化','Mark {word} as learned'],
  none:['本页还没有重逢的表达。','No saved expressions on this page.'],
  noResponse:['原文没有响应，请刷新页面。','The page isn’t responding. Reload it and try again.'],
  enabled:['此网站已启用','Enabled on this site'],disabled:['此网站已停用','Disabled on this site'],
  moved:['原文已变化，请重新定位。','The text changed. Try again.'],position:['已定位到第 {index} 处，共 {count} 处。','Match {index} of {count}'],
});

const [[tab],reading]=await Promise.all([chrome.tabs.query({active:true,currentWindow:true}),rpc('CR_READING_LOCALE'),appearanceReady]);
initLocale('popup',reading);
const positions=new Map();
let page={},taskRevision=0,undoTimer,lastList='';
$('#app').innerHTML=`<header class="popup-header">${brand()}${themeButton()}</header>
  <section class="popup-content">
    <div class="site-status"><span class="status-dot" aria-hidden="true"></span><h1 class="site-host"></h1><button type="button" class="small-button" id="enable" aria-controls="page-reading" aria-describedby="site-hint" disabled></button></div>
    <p class="muted" id="site-hint" role="status" aria-live="polite" hidden></p>
    <div id="page-reading" hidden>
      <div class="page-metrics"><span id="page-count" role="status" aria-live="polite"></span><span id="page-pending" role="status" hidden></span><button type="button" class="text-button" id="toggle-marks" aria-controls="expressions"></button></div>
      <details class="recurrence" open><summary>${t('here')}${icon('chevron')}</summary><div id="expressions"></div></details>
      <div class="stage-undo" hidden role="status">${t('hidden')}<button type="button" id="undo-stage" class="text-button">${t('undo')}</button></div>
    </div>
    <details class="mark-legend"><summary>${t('legend')}${icon('chevron')}</summary>
      <dl>${Object.entries(markTypes).map(([kind,m])=>`<div><dt><span lang="en" data-mark-kind="${kind}">${e(m.sample)}</span></dt><dd>${t('mark.'+kind)}</dd></div>`).join('')}</dl>
      <p class="micro-copy">${t('guide')}</p>
    </details>
    <button type="button" id="task-summary" class="popup-task-summary" hidden><span id="task-summary-text"></span><span class="task-view-link">${t('viewTasks')}</span></button>
    <p id="status" class="status" aria-live="polite"></p>
  </section>
  <footer class="popup-footer"><button type="button" class="text-button" id="library">${icon('library')}${t('library')}</button><button type="button" class="text-button" id="settings">${icon('settings')}${t('settings')}</button></footer>`;
const list=$('#expressions'),enable=$('#enable'),toggle=$('#toggle-marks'),undo=$('.stage-undo');
const available=()=>page.supported&&page.available;
function render(next){
  Object.assign(page,next);
  const active=available()&&page.enabled;
  $('.site-status .status-dot').classList.toggle('is-connected',!!active);
  $('.site-host').textContent=page.origin?new URL(page.origin).host:t('brand');
  enable.textContent=t(!available()?'unavailable':active?'disable':'enable');
  const hint=$('#site-hint');
  hint.textContent=!available()?t('protected'):!active?t('off'):page.readingSupport?.needsRefresh?t('refresh'):'';
  hint.hidden=!hint.textContent;
  $('#page-reading').hidden=!active;
  if(!active)return;
  const count=t('count',{count:page.count||0}),pending=page.pendingCount?t('pending',{count:page.pendingCount}):'';
  if($('#page-count').textContent!==count)$('#page-count').textContent=count;
  $('#page-pending').hidden=!pending;
  if($('#page-pending').textContent!==pending)$('#page-pending').textContent=pending;
  if(toggle.getAttribute('aria-pressed')!==String(!page.marks)){
    toggle.setAttribute('aria-pressed',String(!page.marks));
    toggle.innerHTML=page.marks?icon('eye-off')+t('hide'):icon('eye')+t('show');
  }
  const html=(page.expressions||[]).map(({id,canonical,surface,meaning,targetLanguage,count})=>{
    const at=positions.get(id);
    return `<div class="recurrence-row"><button type="button" data-jump="${e(id)}" ${page.marks?'':'disabled'} title="${e(canonical)}">
      <bdi class="target-text" ${langAttrs(targetLanguage)}>${e(surface)}</bdi><bdi class="recurrence-gloss">${e(meaning)}</bdi>
      <span class="recurrence-count">${at<count?`${at+1}/${count}`:'×'+count}</span></button>
      <button type="button" class="icon-button" data-internalize="${e(id)}" title="${t('learned')}" aria-label="${e(t('markLearned',{word:canonical}))}">${icon('check')}</button></div>`;
  }).join('')||`<p class="micro-copy">${t('none')}</p>`;
  if(html===lastList)return;
  const focus=document.activeElement.dataset,scroll=list.scrollTop;
  lastList=html;list.innerHTML=html;list.scrollTop=scroll;
  if(focus.jump||focus.internalize)list.querySelector(`[data-${focus.jump?'jump':'internalize'}="${CSS.escape(focus.jump||focus.internalize)}"]`)?.focus({preventScroll:true});
}
async function changePage(change){
  const focused=document.activeElement;
  enable.disabled=toggle.disabled=true;
  try{
    const result=await change();
    if(!result)throw new Error(t('noResponse'));
    render(result);
  }catch(error){flash(error.message,true);}
  finally{
    toggle.disabled=false;enable.disabled=!available();
    if(document.activeElement===document.body&&(focused===toggle||focused===enable))focused.focus();
  }
}
enable.onclick=()=>changePage(async()=>{
  const result=await rpc('CR_SET_SITE_ENABLED',{tabId:tab.id,enabled:!page.enabled});
  announce(t(result.enabled?'enabled':'disabled'));return result;
});
toggle.onclick=()=>changePage(()=>chrome.tabs.sendMessage(tab.id,{type:'CR_TOGGLE_MARKS'}));
list.onclick=async event=>{
  const button=event.target.closest('button');if(!button)return;
  const {jump,internalize}=button.dataset,id=jump||internalize;
  try{
    if(jump){
      const index=(positions.get(id)??-1)+1;
      const result=await chrome.tabs.sendMessage(tab.id,{type:'CR_JUMP_TO_MARK',entryId:id,occurrenceIndex:index});
      if(!result)throw new Error(t('moved'));
      positions.set(id,result.index);render({});
      announce(t('position',{index:result.index+1,count:result.count}));
    }else{
      const {stage}=page.expressions.find(item=>item.id===id);
      const keyboard=event.detail===0;
      button.disabled=true;await rpc('CR_SET_STAGE',{id,stage:'internalized'});
      clearTimeout(undoTimer);undo.hidden=false;
      const undoButton=$('#undo-stage');
      if(keyboard&&document.activeElement===document.body)undoButton.focus();
      const dismiss=()=>{
        if(document.activeElement===undoButton)toggle.focus();
        undo.hidden=true;
      };
      undoTimer=setTimeout(()=>{if(document.activeElement!==undoButton)dismiss();},4000);
      undoButton.onclick=async()=>{
        try{await rpc('CR_SET_STAGE',{id,stage});clearTimeout(undoTimer);dismiss();}
        catch(error){flash(error.message,true);}
      };
    }
  }catch(error){flash(error.message,true);button.disabled=false;}
};
async function refreshTasks(){
  const revision=++taskRevision;
  try{
    const summary=taskSummary(await rpc('CR_TASK_LIST'));
    if(revision!==taskRevision)return;
    $('#task-summary').hidden=!summary.quick&&!summary.learning&&!summary.attention;
    $('#task-summary-text').textContent=summary.text;
  }catch(error){flash(error.message,true);}
}
function legend(){
  const dark=document.documentElement.classList.contains('dark');
  for(const swatch of document.querySelectorAll('.mark-legend [data-mark-kind]'))swatch.style.cssText=markStyle(swatch.dataset.markKind,dark,reading.readingIntensity);
}
document.addEventListener('cr-appearance',legend);legend();
for(const [selector,type,payload] of [['#library','CR_OPEN_LIBRARY'],['#settings','CR_OPEN_SETTINGS'],['#task-summary','CR_OPEN_LIBRARY',{view:'tasks'}]]){
  $(selector).onclick=()=>rpc(type,payload).catch(error=>flash(error.message,true));
}
chrome.runtime.onMessage.addListener(message=>{if(message.type==='CR_TASKS_CHANGED')void refreshTasks();});
void refreshTasks();
try{
  render(tab?.id?await rpc('CR_SITE_STATE',{tabId:tab.id}):{});
  if(available()){
    enable.disabled=false;
    const port=chrome.tabs.connect(tab.id,{name:'cr-page',frameId:0});
    port.onMessage.addListener(render);
    port.onDisconnect.addListener(()=>{render({available:false});enable.disabled=true;});
  }
}catch(error){flash(error.message,true);}

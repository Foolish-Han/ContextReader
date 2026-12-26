import {rpc,$,brand,flash,announce} from './client.mjs';
import {escapeHtml as e} from '../shared/core.mjs';
import {taskSummary} from './tasks.mjs';
import {icon} from './icons.mjs';
import {markTypes,markStyle} from '../shared/marks.mjs';
import {themeButton,appearanceReady} from './appearance.mjs';

const [[tab],reading]=await Promise.all([chrome.tabs.query({active:true,currentWindow:true}),rpc('CR_READING_LOCALE'),appearanceReady]);
const positions=new Map();
let page={},taskRevision=0,undoTimer,lastList='';
$('#app').innerHTML=`<header class="popup-header">${brand()}${themeButton()}</header>
  <section class="popup-content">
    <div class="site-status"><span class="status-dot"></span><h1 class="site-host"></h1><button type="button" class="small-button" id="enable" disabled></button></div>
    <p class="muted" id="site-hint" hidden></p>
    <div id="page-reading" hidden>
      <div class="page-metrics"><span id="page-count"></span><span id="page-pending" hidden></span><button type="button" class="text-button" id="toggle-marks"></button></div>
      <details class="recurrence" open><summary>本页复现表达${icon('chevron')}</summary><div id="expressions"></div></details>
      <div class="stage-undo" hidden role="status">已从原文隐去<button type="button" id="undo-stage" class="text-button">撤销</button></div>
    </div>
    <details class="mark-legend"><summary>原文标记说明${icon('chevron')}</summary>
      <dl>${Object.entries(markTypes).map(([kind,m])=>`<div><dt><span lang="en" data-mark-kind="${kind}">${e(m.sample)}</span></dt><dd>${e(m.label)}</dd></div>`).join('')}</dl>
      <p class="micro-copy">眼熟的表达只留微线，已内化的表达不再标记。</p>
    </details>
    <button type="button" id="task-summary" class="popup-task-summary" hidden><span id="task-summary-text"></span><span class="task-view-link">查看任务</span></button>
    <p id="status" class="status" aria-live="polite"></p>
  </section>
  <footer class="popup-footer"><button type="button" class="text-button" id="library">${icon('library')}知识库</button><button type="button" class="text-button" id="settings">${icon('settings')}设置</button></footer>`;
const list=$('#expressions'),enable=$('#enable'),toggle=$('#toggle-marks'),undo=$('.stage-undo');
const available=()=>page.supported&&page.available;
function render(next){
  Object.assign(page,next);
  const active=available()&&page.enabled;
  $('.site-status .status-dot').classList.toggle('is-connected',!!active);
  $('.site-host').textContent=page.origin?new URL(page.origin).host:'此页面不可用';
  enable.textContent=!available()?'此页面不可用':active?'停用此网站':'在此网站启用';
  const hint=$('#site-hint');
  hint.textContent=!available()?'浏览器保护的页面无法启用。':!active?'本站已停用，其他网站不受影响。':page.readingSupport?.needsRefresh?'尚未捕获正文。请刷新页面，或翻页后返回。':'';
  hint.hidden=!hint.textContent;
  $('#page-reading').hidden=!active;
  if(!active)return;
  $('#page-count').textContent=`本页已识别 ${page.count||0} 处`;
  $('#page-pending').hidden=!page.pendingCount;
  $('#page-pending').textContent=`进行中 ${page.pendingCount}`;
  if(toggle.getAttribute('aria-pressed')!==String(!page.marks)){
    toggle.setAttribute('aria-pressed',String(!page.marks));
    toggle.innerHTML=page.marks?icon('eye-off')+'暂隐本页标记':icon('eye')+'显示本页标记';
  }
  const html=(page.expressions||[]).map(({id,canonical,surface,meaning,targetLanguage,count})=>{
    const at=positions.get(id);
    return `<div class="recurrence-row"><button type="button" data-jump="${e(id)}" ${page.marks?'':'disabled'} title="${e(canonical)}">
      <bdi lang="${e(targetLanguage)}">${e(surface)}</bdi><bdi class="recurrence-gloss">${e(meaning)}</bdi>
      <span class="recurrence-count">${at<count?`${at+1}/${count}`:'×'+count}</span></button>
      <button type="button" class="icon-button" data-internalize="${e(id)}" title="标为已内化" aria-label="将 ${e(canonical)} 标为已内化">${icon('check')}</button></div>`;
  }).join('')||'<p class="micro-copy">本页还没有重逢的表达。</p>';
  if(html===lastList)return;
  const focus=document.activeElement.dataset,scroll=list.scrollTop;
  lastList=html;list.innerHTML=html;list.scrollTop=scroll;
  if(focus.jump||focus.internalize)list.querySelector(`[data-${focus.jump?'jump':'internalize'}="${CSS.escape(focus.jump||focus.internalize)}"]`)?.focus({preventScroll:true});
}
async function changePage(change){
  enable.disabled=toggle.disabled=true;
  try{
    const result=await change();
    if(!result)throw new Error('原文没有响应，请刷新页面。');
    render(result);
  }catch(error){flash(error.message,true);}
  finally{toggle.disabled=false;enable.disabled=!available();}
}
enable.onclick=()=>changePage(async()=>{
  const result=await rpc('CR_SET_SITE_ENABLED',{tabId:tab.id,enabled:!page.enabled});
  announce(result.enabled?'此网站已启用':'此网站已停用');return result;
});
toggle.onclick=()=>changePage(()=>chrome.tabs.sendMessage(tab.id,{type:'CR_TOGGLE_MARKS'}));
list.onclick=async event=>{
  const button=event.target.closest('button');if(!button)return;
  const {jump,internalize}=button.dataset,id=jump||internalize;
  try{
    if(jump){
      const index=(positions.get(id)??-1)+1;
      const result=await chrome.tabs.sendMessage(tab.id,{type:'CR_JUMP_TO_MARK',entryId:id,occurrenceIndex:index});
      if(!result)throw new Error('原文已变化，请重新定位。');
      positions.set(id,result.index);render({});
      announce(`已定位到第 ${result.index+1} 处，共 ${result.count} 处。`);
    }else{
      const {stage}=page.expressions.find(item=>item.id===id);
      button.disabled=true;await rpc('CR_SET_STAGE',{id,stage:'internalized'});
      clearTimeout(undoTimer);undo.hidden=false;
      undoTimer=setTimeout(()=>{undo.hidden=true;},4000);
      $('#undo-stage').onclick=async()=>{
        try{await rpc('CR_SET_STAGE',{id,stage});undo.hidden=true;}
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

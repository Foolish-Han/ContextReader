import {rpc,$,brand,flash,announce} from './client.mjs';
import {escapeHtml as e} from '../shared/core.mjs';
import {taskSummary} from './tasks.mjs';
import {icon} from './icons.mjs';
import {markTypes,markStyle} from '../shared/marks.mjs';
import {themeButton,appearanceReady} from './appearance.mjs';

const [tab]=await chrome.tabs.query({active:true,currentWindow:true});
const unavailable={supported:false,available:false};
const isDarkTheme=()=>document.documentElement.classList.contains('dark');
let page=unavailable,initialError='',stateRevision=0,taskRevision=0,changing=false;
await appearanceReady;
if(tab?.id){
  try{page=await rpc('CR_SITE_STATE',{tabId:tab.id});}
  catch(error){initialError=error.message;}
}
const available=()=>page.supported&&page.available;
const markAction=()=>page.marks?'暂隐本页标记':'显示本页标记';
function render(){
  const legendOpen=$('.mark-legend')?.open;
  const hostname=page.origin?new URL(page.origin).host:'';
  const heading=!available()?'此页面不可用':page.enabled?'此网站已启用':'此网站已停用';
  $('#app').innerHTML=`<header class="popup-header">${brand()}${themeButton()}</header>
    <section class="popup-content">
      <div class="site-status"><span class="status-dot ${available()&&page.enabled?'is-connected':''}" aria-hidden="true"></span><h1>${heading}</h1></div>
      ${hostname?`<p class="site-host">${e(hostname)}</p>`:''}
      <p class="muted">${!available()?'Chrome 内部页、扩展页或浏览器保护的页面无法启用。':page.enabled?'悬停查看已收录表达，划选词句生成解释。':'此网站不显示标记或划选浮层，其他网站不受影响。'}</p>
      ${available()&&page.enabled?`<div class="page-metrics">
        <div class="metrics-counts"><span id="page-count"></span><span id="page-pending" hidden></span></div>
        <button type="button" class="text-button" id="toggle-marks" aria-pressed="${!page.marks}">${icon(page.marks?'eye-off':'eye')}${markAction()}</button>
      </div>`:''}
      <button type="button" class="button ${page.enabled?'secondary':'primary'} popup-main" id="enable" ${available()?'':'disabled'}>${!available()?'此页面不可用':page.enabled?'停用此网站':'在此网站启用'}</button>
      <details class="mark-legend" ${legendOpen?'open':''}><summary>原文标记说明${icon('chevron')}</summary>
        <dl>${Object.entries(markTypes).map(([kind,m])=>`<div><dt><span lang="en" data-mark-kind="${kind}" style="${markStyle(kind,isDarkTheme())}">${e(m.sample)}</span></dt><dd>${e(m.label)}</dd></div>`).join('')}</dl>
        <p class="micro-copy">标记表示已保存的解释或任务状态，不表示已掌握。</p>
      </details>
      <button type="button" id="task-summary" class="popup-task-summary" hidden><span id="task-summary-text"></span><span class="task-view-link">查看任务</span></button>
      <p id="status" class="status" aria-live="polite"></p>
    </section>
    <footer class="popup-footer"><button type="button" class="text-button" id="library">${icon('library')}知识库</button><button type="button" class="text-button" id="settings">${icon('settings')}设置</button></footer>`;
  if(available()&&page.enabled)updateMetrics();
  if(available()&&page.enabled&&page.readingSupport?.needsRefresh)flash('尚未捕获正文。如果阅读页已显示正文，请刷新页面，或翻页后返回。');
  $('#enable').addEventListener('click',changeSite);
  $('#toggle-marks')?.addEventListener('click',toggleMarks);
  $('#library').addEventListener('click',()=>open('CR_OPEN_LIBRARY'));
  $('#settings').addEventListener('click',()=>open('CR_OPEN_SETTINGS'));
  $('#task-summary').addEventListener('click',()=>open('CR_OPEN_LIBRARY',{view:'tasks'}));
}
async function open(type,payload){try{await rpc(type,payload);}catch(error){flash(error.message,true);}}
function updateMetrics(){
  const count=$('#page-count');if(!count)return;
  count.textContent=`本页已识别 ${page.count||0} 处`;
  const pending=$('#page-pending');
  pending.hidden=!(page.pendingCount>0);
  if(page.pendingCount>0)pending.innerHTML=`<span class="status-dot is-pending" aria-hidden="true"></span>进行中 ${page.pendingCount}`;
  else pending.textContent='';
  const button=$('#toggle-marks'),pressed=String(!page.marks);
  if(button.getAttribute('aria-pressed')!==pressed){
    button.setAttribute('aria-pressed',pressed);button.innerHTML=icon(page.marks?'eye-off':'eye')+markAction();
  }
}
async function readPage(){
  if(!available()||changing)return;
  const revision=++stateRevision;
  try{
    const result=await chrome.tabs.sendMessage(tab.id,{type:'CR_PAGE_STATE'});
    if(!result||revision!==stateRevision)return;
    const enabled=page.enabled;
    page={...page,...result};
    if(enabled!==page.enabled){render();void refreshTasks();}
    else if(page.enabled)updateMetrics();
  }catch{/* The tab may be navigating or closing. */}
}
async function changeSite(event){
  const button=event.currentTarget;
  if(changing)return;
  const marks=$('#toggle-marks');if(marks)marks.disabled=true;
  changing=true;button.disabled=true;stateRevision++;
  try{
    page={...page,...await rpc('CR_SET_SITE_ENABLED',{tabId:tab.id,enabled:!page.enabled})};
    if(page.enabled){
      try{page={...page,...await chrome.tabs.sendMessage(tab.id,{type:'CR_PAGE_STATE'})};}
      catch{/* The new page will provide metrics after it loads. */}
    }
    render();$('#enable').focus({preventScroll:true});void refreshTasks();
    announce(page.enabled?'此网站已启用':'此网站已停用');
  }catch(error){flash(error.message,true);}
  finally{changing=false;button.disabled=false;if(marks)marks.disabled=false;}
}
async function toggleMarks(event){
  const button=event.currentTarget,enable=$('#enable');
  if(changing)return;
  changing=true;button.disabled=true;enable.disabled=true;stateRevision++;
  try{
    const result=await chrome.tabs.sendMessage(tab.id,{type:'CR_TOGGLE_MARKS'});
    if(!result)throw new Error('原文没有响应，请刷新页面。');
    stateRevision++;page={...page,...result};updateMetrics();
  }catch(error){flash(error.message,true);}
  finally{changing=false;button.disabled=false;enable.disabled=false;}
}
async function refreshTasks(){
  const revision=++taskRevision;
  try{
    const summary=taskSummary(await rpc('CR_TASK_LIST'));
    if(revision!==taskRevision)return;
    $('#task-summary').hidden=!summary.quick&&!summary.learning&&!summary.attention;
    $('#task-summary-text').textContent=summary.text;
  }catch{/* Site controls can still be used when the task list is unavailable. */}
}
chrome.runtime.onMessage.addListener(message=>{
  if(message.type==='CR_TASKS_CHANGED')void refreshTasks();
});
document.addEventListener('cr-appearance',()=>{
  const dark=isDarkTheme();
  document.querySelectorAll('.mark-legend [data-mark-kind]').forEach(swatch=>{swatch.style.cssText=markStyle(swatch.dataset.markKind,dark);});
});
render();
if(initialError)flash(initialError,true);
void refreshTasks();
// The article may rescan after an enable or a virtualized feed update, with
// no worker event. While the toolbar is visible, read its latest counters.
if(available())setInterval(()=>{if(!document.hidden)void readPage();},400);

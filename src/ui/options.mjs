import {rpc,$,brand,flash,copyText,wireAppNavigation} from './client.mjs';
import {escapeHtml as e,isLoopbackEndpoint} from '../shared/core.mjs';
import {NATIVE_LANGUAGES,TARGET_LANGUAGES,UI_LOCALES} from '../shared/languages.mjs';
import {PRESETS,PROTOCOLS,OPENROUTER,modelEndpoint} from '../shared/providers.mjs';
import {markTypes,markStyle} from '../shared/marks.mjs';
import {mountCloudStatus} from './cloud-ui.mjs';
import {icon} from './icons.mjs';
import {themeButton,appearanceChoices,appearanceReady} from './appearance.mjs';
import {requestOriginPermission,isZoteroUi,runtimeDiagnostics} from './platform.mjs';

let [settings,reading]=await Promise.all([rpc('CR_GET_SETTINGS'),rpc('CR_READING_LOCALE'),appearanceReady]);
const zotero=isZoteroUi(),runtime=runtimeDiagnostics();
const routes=[['oauth','ChatGPT 订阅','使用已订阅的账号','sparkles'],['router','OpenRouter','登录获取密钥','plug'],['api','API Key','选择厂商或自定义服务','sliders'],['local','本地模型','Ollama / LM Studio 免密钥','system']];
const localIds=['ollama','lm-studio'];
const initialRoute=settings.mode==='oauth'?'oauth':localIds.includes(settings.preset)?'local':settings.baseUrl===OPENROUTER.baseUrl&&settings.hasApiKey?'router':'api';
const languageNames=new Intl.DisplayNames(['zh-CN'],{type:'language'});
const languageLabel=(id,field)=>{
  if(id==='auto')return '跟随系统';
  if(id==='zh-CN')return '简体中文';
  if(id==='zh-TW')return '繁體中文';
  return field==='uiLocale'&&id==='en'?'English':languageNames.of(id);
};
const choices=(items,selected,label)=>items.map(id=>`<option value="${id}" ${id===selected?'selected':''}>${label(id)}</option>`).join('');
const nav=(target,label,glyph)=>`<a href="#${target}">${icon(glyph)}${label}</a>`;
const shortcuts=[...zotero?[]:[['解释网页选区','Alt','Shift','E'],['下一处 / 上一处复现','Alt','J / K']],
  ['确认选区操作','Enter'],['切换重叠标记','←','→'],['首个或末个标记','Home','End'],
  ['内化 / 恢复关注','M'],['发音 / 英式发音','S','Shift + S'],['用法 / 历史','U / H'],['揭晓母语释义','空格'],
  ['关闭阅读卡','Esc'],['搜索知识库','/'],['切换知识库条目','↑','↓']];
const guide=(title,body,cls='')=>`<details class="connection-guide ${cls}"><summary>${title}${icon('chevron')}</summary>${body}</details>`;
$('#app').innerHTML=`<header class="app-header">${brand()}<nav><a href="library.html" class="inline-meta">${icon('back')}知识库</a>${themeButton()}</nav></header>
<div class="settings-layout"><aside><h1>设置</h1><nav class="settings-nav" aria-label="设置分节">
  <span>连接与模型</span>${nav('settings-form','模型连接','plug')}${nav('shortcuts','快捷键','sliders')}
  <span>阅读体验</span>${nav('reading','阅读与标记','book')}${zotero?nav('zotero-reading','论文阅读','passage'):nav('sites','站点管理','layers')}${nav('appearance','外观','palette')}
  <span>数据与同步</span>${nav('cloud','云端与本机联动','cloud')}${nav('data','数据','shield')}
</nav><p class="micro-copy">${zotero?'Zotero':'Chrome'}  v${e(runtime.version)}</p></aside>
<div class="settings-main">
<form id="settings-form" novalidate>
  <h2>模型连接</h2><p class="section-note">解释词句和补充学习资料时调用。高亮、悬停和回看历史不调用模型。</p>
  <fieldset class="connection-choice"><legend class="sr-only">连接方式</legend>${routes.map(([value,name,hint,glyph])=>`<label><input type="radio" name="mode" value="${value}" aria-label="${name}" ${initialRoute===value?'checked':''}>${icon(glyph)}<span><strong>${name}</strong><small>${hint}</small></span>${icon('check')}</label>`).join('')}</fieldset>
  <section id="oauth-fields">
    <div id="auth-card"></div>
    <div class="field-grid"><label class="field">划词与句段解释<select name="oauthModel" id="oauth-model" disabled></select></label>
    <label class="field">学习资料<select name="oauthLearnModel" disabled></select></label></div>
    ${guide('登录与凭据','<p>在 OpenAI 页面登录并允许使用订阅额度。凭据加密保存在本机，不进入网页、知识库或同步。退出后清除本机登录。</p>','oauth-guide')}
  </section>
  <section id="api-fields" hidden>
    <div id="router-auth" class="inline-meta" hidden><button class="button primary" type="button" id="router-start">Sign in with OpenRouter</button><button type="button" class="text-button" id="router-cancel" hidden>取消授权</button><a href="https://openrouter.ai/settings/keys" target="_blank" rel="noopener noreferrer">管理用量与密钥 ${icon('external')}</a></div>
    <div id="presets" role="group" aria-label="服务预设">${PRESETS.map(p=>`<button type="button" data-preset="${p.id}">${p.name}</button>`).join('')}</div>
    <div class="field-grid endpoint-fields"><label class="field">服务地址<input name="baseUrl" type="url" spellcheck="false" value="${e(settings.baseUrl)}" placeholder="https://api.openai.com/v1"></label>
      <label class="field">请求协议<select name="protocol">${choices(Object.keys(PROTOCOLS),settings.protocol,id=>PROTOCOLS[id])}</select></label></div>
    <div id="key-field"><div class="field-caption"><label for="api-key">API Key</label><a id="key-link" target="_blank" rel="noopener noreferrer">申请密钥 ${icon('external')}</a></div>
      <div class="field secret-field"><input id="api-key" name="apiKey" type="password" autocomplete="off" spellcheck="false"><button type="button" class="icon-button" aria-label="显示输入的密钥" id="show-key">${icon('eye')}</button></div></div>
    <div class="inline-meta key-options"><label class="check-field"><input type="checkbox" name="rememberKey" ${settings.rememberKey?'checked':''}>保存在此设备</label><button type="button" class="text-button" id="forget" hidden>移除已保存的 API Key</button></div>
    <p class="section-note" id="key-note"></p>
    <div class="command-bar" id="cors" hidden><code></code><button type="button" class="small-button">${icon('copy')}复制</button></div>
    <div class="field-grid" id="api-models"><label class="field">划词与句段解释<input name="model" list="models" spellcheck="false" value="${e(settings.model)}"></label>
      <label class="field">学习资料<input name="learnModel" list="models" spellcheck="false" value="${e(settings.learnModel)}" placeholder="跟随主模型"></label></div><datalist id="models"></datalist>
  </section>
  <p class="section-note" id="model-note">划词解释优先速度。后台补充用法与例句时，可另选更经济的模型。</p>
  <div class="settings-actions"><span id="health" role="status"></span><button type="button" class="button secondary" id="check">检查连接</button><button type="submit" class="button primary" id="save">保存连接</button></div>
  <p id="status" class="status" aria-live="polite"></p><p class="section-note" id="direct"></p>
</form>
<section id="shortcuts"><h2>快捷键</h2><dl class="shortcut-list">${shortcuts.map(([text,...keys])=>`<div><dt>${text}</dt><dd>${keys.map(k=>`<kbd>${k}</kbd>`).join('')}</dd></div>`).join('')}</dl>
${zotero?'':'<button type="button" class="text-button" id="edit-shortcuts">前往浏览器快捷键设置 '+icon('external')+'</button>'}</section>
<section id="reading"><h2>阅读与标记</h2>
  <div class="field-grid languages">${[['nativeLanguage','解释语言',NATIVE_LANGUAGES],['targetLanguage','阅读语言',TARGET_LANGUAGES],['uiLocale','界面语言',UI_LOCALES]].map(([name,label,items])=>`<label class="field">${label}<select name="${name}">${choices(items,settings[name],id=>languageLabel(id,name))}</select></label>`).join('')}</div>
  <form id="reading-preferences">
    <label class="setting-row">阅读方式<select name="readingScaffold">${choices(['l1-first','l2-first'],reading.readingScaffold,id=>id==='l2-first'?'直读进阶':'理解优先')}</select></label>
    <label class="setting-row">标记强度<select name="readingIntensity">${choices(['minimal','standard','distinct'],reading.readingIntensity,id=>({minimal:'克制',standard:'纸面',distinct:'醒目'})[id])}</select></label>
    <label class="setting-row">淡化同页重复表达<input name="dimRepeats" role="switch" type="checkbox" ${reading.dimRepeats?'checked':''}></label>
  </form>
  <div class="field-caption"><h3>纸面预览</h3><div class="paper-choices" role="group" aria-label="预览底色"><button type="button" data-paper="light">浅纸</button><button type="button" data-paper="dark">深纸</button></div></div>
  <div id="paper"></div><div id="legend"></div><p id="language-status" role="status" class="status"></p>
</section>
${zotero?`<section id="zotero-reading"><h2>论文阅读</h2>
  <label class="setting-row">自动高亮已收录表达<input type="checkbox" id="zotero-marks-enabled" role="switch"></label>
  <label class="setting-row">忽略论文参考文献区<input type="checkbox" id="zotero-skip-refs" role="switch"></label>
  <div class="setting-row"><span id="reader-count"></span><button type="button" class="small-button" id="rescan">刷新高亮索引</button></div></section>`:
  `<section id="sites"><h2>站点管理</h2><p class="section-note">普通网页默认启用，仅以下地址已停用。代码区、输入框与编辑区自动跳过。</p><div id="disabled-list"></div>
   <form id="site-form"><label class="field">添加停用网站<input name="site" required placeholder="example.com 或完整网址" spellcheck="false"></label><button class="button secondary">停用网站</button></form><p class="status" role="status" id="site-status"></p></section>`}
<section id="appearance"><h2>外观</h2>${appearanceChoices()}</section>
<section id="cloud" class="cloud-settings" aria-label="Google 云端同步"></section>
<section id="data"><h2>数据与隐私</h2><div class="action-row"><a class="text-button" href="library.html">${icon('download')}前往知识库导出备份</a><button type="button" class="text-button" id="remove-key" hidden>移除已保存的 API Key</button></div>
  <p class="status" role="status" id="data-status"></p>
${guide('原文与凭据','<p>解释时仅发送选区和有限的附近原文。同步和备份不包含密钥、登录凭据、站点偏好与生成队列。卸载前请先导出本机知识库。</p>')}</section>
</div></div>`;

const form=$('#settings-form'),f=form.elements,route=()=>f.mode.value;
let preset=settings.preset,checkId='',authVersion=0,attemptId='',pollTimer,routerBusy=false;
const drafts=new Map();
const origin=()=>{try{return new URL(modelEndpoint(f.baseUrl.value)).origin;}catch{return '';}};
const optionsFor=models=>models.map(m=>`<option value="${e(m.slug)}">${e(m.displayName)}</option>`).join('');
function health(state,label){
  $('#health').dataset.state=state;
  $('#health').innerHTML=`<span class="status-dot ${state==='connected'?'is-connected':state==='testing'?'is-pending':''}"></span>${e(label)}`;
}
function invalidate(){
  if(checkId)void rpc('CR_CANCEL_CHECK',{checkId}).catch(()=>{});
  checkId='';$('#check').disabled=false;$('#models').replaceChildren();
  health('idle','未检查');flash('');
}
function keyVisibility(show){
  f.apiKey.type=show?'text':'password';
  $('#show-key').innerHTML=icon(show?'eye-off':'eye');
  $('#show-key').setAttribute('aria-label',show?'隐藏输入的密钥':'显示输入的密钥');
}
function updateKey(){
  const current=origin(),bound=current&&settings.apiKeyOrigin===current&&settings.hasApiKey;
  const local=current&&isLoopbackEndpoint(current),router=route()==='router';
  keyVisibility(false);
  f.apiKey.value=drafts.get(current)||'';
  f.apiKey.placeholder=bound?'已保存，留空保持不变':'填写 API Key';
  $('#forget').hidden=$('#remove-key').hidden=!settings.hasApiKey;
  $('#key-note').textContent=settings.hasApiKey&&!bound?`已保存的密钥${settings.apiKeyOrigin?'仅用于 '+settings.apiKeyOrigin:'尚未绑定服务地址，请重新填写'}。`:local?'本机服务可留空密钥。若连接被拒绝，请检查跨域设置。':router?'授权后获得此设备的 API Key，不使用 ChatGPT 订阅。':'未勾选时，密钥仅保留到退出应用。';
  if(f.baseUrl.value.includes('models.github.ai'))$('#key-note').textContent='GitHub Models 已于 2026-07-30 下线，请迁往 OpenRouter 或其他服务。';
  const command=preset==='ollama'?zotero?'ollama serve':`OLLAMA_ORIGINS="chrome-extension://${runtime.id}" ollama serve`:preset==='lm-studio'?'lms server start --cors=true':'';
  $('#cors').hidden=!local||!command;$('#cors code').textContent=command;
  $('#router-start').textContent=bound?'重新登录 OpenRouter':'Sign in with OpenRouter';
  $('#direct').textContent=(route()==='oauth'?'直连 api.openai.com':current?'直连 '+new URL(current).host:'请填写服务地址')+'。检查只读模型列表，不消耗额度。';
}
function updatePreset(){
  const selected=PRESETS.find(p=>p.id===preset);
  for(const button of document.querySelectorAll('[data-preset]')){
    button.hidden=route()==='local'&&!localIds.includes(button.dataset.preset);
    button.setAttribute('aria-pressed',String(button.dataset.preset===preset));
  }
  f.model.placeholder=selected.hint;
  $('#key-link').hidden=!selected.keyUrl;
  if(selected.keyUrl)$('#key-link').href=selected.keyUrl;
  updateKey();
}
function choosePreset(id){
  const next=PRESETS.find(p=>p.id===id);
  if(next.baseUrl){f.baseUrl.value=next.baseUrl;f.protocol.value=next.protocol;}
  preset=id;invalidate();updatePreset();
}
function syncMode(){
  invalidate();authVersion++;
  const oauth=route()==='oauth',router=route()==='router';
  $('#oauth-fields').hidden=!oauth;$('#api-fields').hidden=oauth;
  $('#presets').hidden=router;$('#router-auth').hidden=!router;
  $('#key-field').hidden=router;$('.endpoint-fields').hidden=router;
  if(router)choosePreset('openrouter');
  else if(route()==='local'&&!localIds.includes(preset))choosePreset('ollama');
  else updatePreset();
  if(oauth)void refreshAuth();
  adjustActions();
}
function adjustActions(){
  const oauth=route()==='oauth';
  $('#check').textContent=!oauth&&!f.model.value.trim()?'检查连接':'保存并检查连接';
  const needsRouterKey=route()==='router'&&(!settings.hasApiKey||origin()!==settings.apiKeyOrigin);
  $('#api-models').hidden=needsRouterKey;
  $('.settings-actions').hidden=$('#model-note').hidden=needsRouterKey||(oauth&&f.oauthModel.disabled);
}
function showModels(result){
  if(route()==='oauth'){
    const options=optionsFor(result.models);
    for(const name of ['oauthModel','oauthLearnModel']){
      const input=f[name],has=result.models.some(m=>m.slug===settings[name]);
      input.innerHTML=(name==='oauthLearnModel'?'<option value="">跟随主模型</option>':has?'':'<option value="">请选择可用模型</option>')+options;
      input.value=has?settings[name]:'';input.disabled=!result.models.length;
    }
    adjustActions();
  }else $('#models').innerHTML=optionsFor(result.models);
  if(result.latencyMs!=null)health('connected',`已连接 ${result.latencyMs} ms  /  ${result.models.length} 个模型`);
}
async function check(payload,quiet=false){
  const id=checkId=crypto.randomUUID();
  $('#check').disabled=true;health('testing','正在检查…');
  try{
    const result=await rpc('CR_CHECK_CONNECTION',{...payload,checkId:id});
    if(checkId!==id)return;
    showModels(result);
    if(!quiet)flash(result.provider==='openai-sdk-oauth'?'已读取账号可用模型。':'API 服务可连接，请选择或填写模型名称。');
  }catch(error){if(checkId===id){health('error','连接未完成');flash(error.message,true);}}
  finally{if(checkId===id){checkId='';$('#check').disabled=false;}}
}
async function save(probe=false){
  const oauth=route()==='oauth';
  const payload=oauth?{mode:'oauth',oauthModel:f.oauthModel.value,oauthLearnModel:f.oauthLearnModel.value}:{mode:'api',preset,baseUrl:f.baseUrl.value,protocol:f.protocol.value,model:f.model.value.trim(),learnModel:f.learnModel.value.trim(),rememberKey:f.rememberKey.checked,apiKey:route()==='router'?'':f.apiKey.value};
  const version=authVersion;
  try{
    if(!oauth){
      payload.baseUrl=modelEndpoint(payload.baseUrl);
      if(!await requestOriginPermission(new URL(payload.baseUrl).origin+'/*'))throw new Error('未授予服务访问权限。请在扩展管理页允许访问此网站后重试。');
      if(version!==authVersion)return;
      if(probe&&!payload.model)return check(payload);
    }
    $('#save').disabled=$('#check').disabled=true;
    await rpc('CR_SAVE_SETTINGS',payload);
    settings=await rpc('CR_GET_SETTINGS');
    if(version!==authVersion)return;
    if(!oauth){drafts.clear();updateKey();}
    flash('连接已保存。');
    if(probe)await check({mode:payload.mode});
  }catch(error){if(version===authVersion)flash(error.message,true);}
  finally{$('#save').disabled=false;if(!checkId)$('#check').disabled=false;}
}

// The account card owns login state; connection health belongs only to the probe.
function renderAuth({session:s,profiles}){
  const connected=s.status==='connected';
  const button=(id,label)=>`<button type="button" class="text-button" id="${id}">${label}</button>`;
  const account=profiles.find(p=>p.id===s.profileId);
  $('#auth-card').innerHTML=attemptId?`<h3><span class="status-dot is-pending"></span>正在等待 OpenAI 授权</h3>${button('cancel-auth','取消本次登录')}`:
    `<div class="account-row">${connected?`<div class="account-heading"><img src="icons/chatgpt.svg" alt="" width="21" height="21"><h2>ChatGPT 已登录</h2>${profiles.length===1?`<span class="account-identity">${e(s.identity?.email||s.identity?.name||account?.label)}</span>`:''}</div>${s.sharing?'<a id="plan-state" href="https://chatgpt.com/settings/usage" target="_blank" rel="noopener noreferrer">管理订阅用量</a>':'<button class="button primary" type="button" id="enable-plan">授权订阅调用</button>'}`:
    '<button type="button" class="button primary chatgpt-signin" id="sign-in"><img src="icons/chatgpt.svg" alt="" width="21" height="21">Continue with ChatGPT</button>'}</div>
    ${profiles.length>1||(!connected&&profiles.length)?`<label class="field">已保存账号<select id="profile-picker">${profiles.map(p=>`<option value="${e(p.id)}" ${p.id===s.profileId?'selected':''}>${e(p.identity?.email||p.label)}${p.status==='connected'?'':'（需登录）'}</option>`).join('')}</select></label>`:''}
    <div class="oauth-tools">${connected?button('reconnect','重新登录')+button('logout','退出此账号'):''}${profiles.length?button('add-account','添加账号'):''}${s.sharing?button('models-refresh','刷新模型'):''}</div>`;
  $('#oauth-fields .field-grid').hidden=!s.sharing||!!attemptId;
  if(!s.sharing||attemptId){f.oauthModel.disabled=f.oauthLearnModel.disabled=true;adjustActions();}
  else health('connected','已授权订阅调用');
  $('#auth-card').onclick=async event=>{
    const id=event.target.closest('button')?.id;
    if(['sign-in','enable-plan','add-account','reconnect'].includes(id)){
      const profileId=id==='add-account'?'':account?.id||'';
      try{
        event.target.closest('button').disabled=true;invalidate();
        const result=await rpc('CR_OAUTH_START',{profileId,reconsent:id==='enable-plan'});
        attemptId=result.attemptId;renderAuth({session:s,profiles});void poll(attemptId);
      }catch(error){renderAuth({session:s,profiles});flash(error.message,true);}
    }else if(id==='cancel-auth'||id==='logout'){
      clearTimeout(pollTimer);invalidate();authVersion++;
      try{await rpc(id==='logout'?'CR_OAUTH_LOGOUT':'CR_OAUTH_CANCEL',{attemptId});flash(id==='logout'?'已退出此账号。':'本次登录已取消。');}
      catch(error){flash(error.message,true);}
      attemptId='';await refreshAuth();
    }else if(id==='models-refresh')await check({mode:'oauth'});
  };
  $('#profile-picker')?.addEventListener('change',event=>{invalidate();void refreshAuth(event.target.value);});
}
async function refreshAuth(profileId){
  const version=++authVersion;
  try{
    let state=await rpc('CR_OAUTH_STATE');
    if(version!==authVersion)return;
    attemptId=state.pendingAttemptId;
    if(attemptId){renderAuth(state);void poll(attemptId);return;}
    if(profileId||state.session.profileId&&settings.oauthProfileId!==state.session.profileId){
      state=await rpc('CR_OAUTH_SELECT',{profileId:profileId||state.session.profileId});
      if(version!==authVersion)return;
      settings={...settings,...state.settings};
      renderAuth(state);showModels(state);
      if(state.catalogError)flash(state.catalogError,true);
    }else{
      renderAuth(state);
      if(state.session.sharing)await check({mode:'oauth'},true);
    }
  }catch(error){if(version===authVersion)flash(error.message,true);}
}
async function poll(id){
  clearTimeout(pollTimer);
  try{
    const result=await rpc('CR_OAUTH_POLL',{attemptId:id});
    if(id!==attemptId)return;
    if(result.status==='pending'){pollTimer=setTimeout(()=>poll(id),1000);return;}
    attemptId='';
    if(result.status==='complete'){
      settings={...settings,...result.settings};
      const state=await rpc('CR_OAUTH_STATE');
      if(route()!=='oauth')return;
      renderAuth(state);showModels(result);
      if(result.catalogError)flash(result.catalogError,true);
    }else{await refreshAuth();flash(result.error?.message||'本次登录已取消。',result.status!=='cancelled');}
  }catch(error){if(id===attemptId)flash(error.message,true);}
}
$('#router-start').onclick=async()=>{
  if(routerBusy)return;
  try{
    if(!await requestOriginPermission(new URL(OPENROUTER.baseUrl).origin+'/*'))throw new Error('请允许访问 OpenRouter 后重试。');
    invalidate();routerBusy=true;$('#router-start').disabled=true;$('#router-cancel').hidden=false;
    flash('正在等待 OpenRouter 授权…');
    const result=await rpc('CR_OPENROUTER_START',{rememberKey:f.rememberKey.checked});
    if(route()!=='router')return;
    if(result.status!=='complete'){flash(result.errorMessage,result.status!=='cancelled');return;}
    settings=await rpc('CR_GET_SETTINGS');drafts.clear();
    f.model.value=settings.model;f.learnModel.value=settings.learnModel;updateKey();adjustActions();
    await check({mode:'api'});
  }catch(error){flash(error.message,true);}
  finally{routerBusy=false;$('#router-start').disabled=false;$('#router-cancel').hidden=true;}
};
$('#router-cancel').onclick=()=>rpc('CR_OPENROUTER_CANCEL');
$('#remove-key').onclick=$('#forget').onclick=async event=>{
  const status=event.currentTarget.id==='remove-key'?$('#data-status'):$('#status');
  try{
    await rpc('CR_FORGET_KEY');settings=await rpc('CR_GET_SETTINGS');drafts.clear();
    if(route()!=='oauth')invalidate();
    f.rememberKey.checked=false;updateKey();adjustActions();
    status.classList.remove('error');status.textContent='已移除 API Key。';
  }catch(error){status.classList.add('error');status.textContent=error.message;}
};
$('#show-key').onclick=()=>keyVisibility(f.apiKey.type==='password');
$('#cors button').onclick=event=>copyText($('#cors code').textContent,event.currentTarget);
$('#presets').onclick=event=>{const id=event.target.dataset.preset;if(id){authVersion++;choosePreset(id);}};
for(const input of f.mode)input.onchange=()=>{
  if(routerBusy)void rpc('CR_OPENROUTER_CANCEL');
  if(attemptId){clearTimeout(pollTimer);void rpc('CR_OAUTH_CANCEL',{attemptId});attemptId='';}
  syncMode();
};
form.oninput=event=>{
  const name=event.target.name;
  if(name==='mode')return;
  authVersion++;flash('');
  if(['baseUrl','protocol','apiKey'].includes(name))invalidate();
  if(name==='baseUrl'){
    const current=origin();
    preset=PRESETS.find(p=>p.baseUrl&&new URL(p.baseUrl).origin===current)?.id||'custom';
    updatePreset();
  }
  if(name==='apiKey')drafts.set(origin(),f.apiKey.value);
  if(name==='apiKey'||name==='rememberKey')$('#data-status').textContent='';
  adjustActions();
};
form.onsubmit=event=>{event.preventDefault();void save();};
$('#check').onclick=()=>save(true);
window.addEventListener('pagehide',()=>{clearTimeout(pollTimer);if(checkId)void rpc('CR_CANCEL_CHECK',{checkId}).catch(()=>{});});

function paper(dark){
  for(const button of document.querySelectorAll('[data-paper]'))button.setAttribute('aria-pressed',String(button.dataset.paper===(dark?'dark':'light')));
  const mark=(kind,text)=>`<span data-mark-kind="${kind}" style="${markStyle(kind,dark,reading.readingIntensity)}">${text}</span>`;
  $('#paper').className=dark?'dark':'light';
  $('#paper').innerHTML=`<p>As teams ${mark('phrase','roll out')} updates, engineers learn ${mark('known','tacitly')} from one another. ${mark('passage','A saved sentence remains legible')} even where ${mark('overlap','two expressions')} overlap.</p><p>The editor is ${mark('pending','generating')} a note. Compare the ${mark('suggestion','full expression')} with the ${mark('confirm','selected words')} to see what ${mark('attention','needs attention')}.</p>`;
  $('#legend').innerHTML=Object.entries(markTypes).map(([kind,m])=>`<span>${mark(kind,'Aa')} ${m.label}</span>`).join('');
}
for(const button of document.querySelectorAll('[data-paper]'))button.onclick=()=>paper(button.dataset.paper==='dark');
document.addEventListener('cr-appearance',event=>paper(event.detail==='dark'));
paper(document.documentElement.dataset.theme==='dark');
$('#reading-preferences').onchange=async event=>{
  const controls=event.currentTarget.elements,input=event.target;
  const next={readingIntensity:controls.readingIntensity.value,readingScaffold:controls.readingScaffold.value,dimRepeats:controls.dimRepeats.checked};
  input.disabled=true;
  try{
    reading=await rpc('CR_SET_READING_PREFERENCES',next);
    paper($('#paper').classList.contains('dark'));
    $('#language-status').textContent='阅读偏好已保存。';
  }catch(error){
    if(input.type==='checkbox')input.checked=reading.dimRepeats;else input.value=reading[input.name];
    $('#language-status').textContent=error.message;
  }finally{input.disabled=false;}
};
$('.languages').onchange=async()=>{
  const fields=Object.fromEntries([...document.querySelectorAll('.languages select')].map(input=>[input.name,input.value]));
  try{await rpc('CR_SAVE_LANGUAGES',fields);$('#language-status').textContent='语言偏好已保存。';}
  catch(error){$('#language-status').textContent=error.message;}
};
if(zotero){
  const info=$('#reader-count');
  async function refreshReaders(scan=false){
    try{
      if(scan)await rpc('CR_ZOTERO_RESCAN');
      const state=await rpc('CR_ZOTERO_STATE');
      info.textContent=`已挂载 ${state.readerStats.attachedViews} 个阅读视图`;
      for(const [id,key] of [['#zotero-marks-enabled','marksEnabled'],['#zotero-skip-refs','skipReferences']]){
        const input=$(id);input.checked=state[key];
        input.onchange=async()=>{try{await rpc('CR_ZOTERO_CONFIG',{[key]:input.checked});}catch(error){input.checked=!input.checked;info.textContent=error.message;}};
      }
    }catch(error){info.textContent=error.message;}
  }
  $('#rescan').onclick=()=>refreshReaders(true);void refreshReaders();
}else{
  $('#edit-shortcuts').onclick=()=>rpc('CR_OPEN_SHORTCUTS');
  const list=$('#disabled-list'),site=$('[name=site]');
  async function refreshSites(){
    const sites=await rpc('CR_DISABLED_ORIGINS');
    list.innerHTML=sites.length?sites.map(value=>`<div class="setting-row"><span>${e(value)}</span><button type="button" class="text-button" data-origin="${e(value)}">恢复启用</button></div>`).join(''):'<p class="micro-copy">目前没有停用任何网站。</p>';
  }
  async function setSite(value,enabled){
    try{
      const url=new URL(/^[a-z][\w+.-]*:\/\//i.test(value)?value:'https://'+value);
      if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw new Error();
      await rpc('CR_SET_SITE_ENABLED_BY_ORIGIN',{origin:url.origin,enabled});
      if(!enabled)site.value='';
      $('#site-status').textContent='';await refreshSites();
    }catch{$('#site-status').textContent='无法更新站点，请检查域名或 HTTP / HTTPS 地址。';}
  }
  $('#site-form').onsubmit=event=>{event.preventDefault();void setSite(site.value.trim(),false);};
  list.onclick=event=>{if(event.target.dataset.origin)void setSite(event.target.dataset.origin,true);};
  chrome.storage.onChanged.addListener((changes,area)=>{if(area==='local'&&changes.readingDisabledOrigins)void refreshSites();});
  void refreshSites();
}
for(const button of document.querySelectorAll('[data-theme-choice]')){
  const themes=button.dataset.themeChoice==='system'?['light','dark']:[button.dataset.themeChoice];
  button.insertAdjacentHTML('afterbegin',`<span class="theme-sample" aria-hidden="true">${themes.map(t=>`<i class="${t}"></i>`).join('')}</span>`);
}
wireAppNavigation();syncMode();mountCloudStatus($('#cloud'));
const links=[...document.querySelectorAll('.settings-nav a')];
const visible=new Set();
function highlight(current){
  for(const link of links){if(link===current)link.setAttribute('aria-current','location');else link.removeAttribute('aria-current');}
}
const anchored=()=>links.find(link=>link.hash===location.hash);
function highlightVisible(){
  const candidates=links.filter(link=>visible.has(link.hash));
  if(candidates.length)highlight(candidates.includes(anchored())?anchored():candidates[0]);
}
const observer=new IntersectionObserver(entries=>{
  for(const entry of entries){const hash='#'+entry.target.id;if(entry.isIntersecting)visible.add(hash);else visible.delete(hash);}
  highlightVisible();
},{rootMargin:'-56px 0px 0px'});
for(const link of links){observer.observe($(link.hash));link.onclick=()=>highlight(link);}
window.addEventListener('hashchange',()=>anchored()?highlight(anchored()):highlightVisible());
highlight(anchored()||links[0]);
if(anchored())$(anchored().hash).scrollIntoView();

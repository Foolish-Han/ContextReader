import {rpc,$,brand,flash,copyText,wireAppNavigation} from './client.mjs';
import {escapeHtml as e,isLoopbackEndpoint} from '../shared/core.mjs';
import {NATIVE_LANGUAGES,TARGET_LANGUAGE_OPTIONS,UI_LOCALES} from '../shared/languages.mjs';
import {PRESETS,PROTOCOLS,OPENROUTER,modelEndpoint} from '../shared/providers.mjs';
import {markTypes,markStyle} from '../shared/marks.mjs';
import {mountCloudStatus} from './cloud-ui.mjs';
import {icon} from './icons.mjs';
import {themeButton,appearanceChoices,appearanceReady} from './appearance.mjs';
import {requestOriginPermission,isZoteroUi,runtimeDiagnostics} from './platform.mjs';
import {ui,initLocale,localizeError} from './locale.mjs';
import {t} from './options-messages.mjs';

let [settings,reading]=await Promise.all([rpc('CR_GET_SETTINGS'),rpc('CR_READING_LOCALE'),appearanceReady]);
initLocale('options',reading,changeLocale);
const zotero=isZoteroUi(),runtime=runtimeDiagnostics();
const routes=[['oauth','sparkles'],['router','plug'],['api','sliders'],['local','system']];
const localIds=['ollama','lm-studio'];
const initialRoute=settings.mode==='oauth'?'oauth':localIds.includes(settings.preset)?'local':settings.baseUrl===OPENROUTER.baseUrl&&settings.hasApiKey?'router':'api';
const englishProviders={siliconflow:'SiliconFlow',qwen:'Alibaba Cloud Qwen',glm:'Zhipu GLM'};
const languages={nativeLanguage:NATIVE_LANGUAGES,targetLanguage:TARGET_LANGUAGE_OPTIONS,uiLocale:UI_LOCALES};
const choices=(items,selected,label)=>items.map(id=>`<option value="${id}" ${id===selected?'selected':''}>${e(label(id))}</option>`).join('');
const caption=key=>`<span data-opt="${key}"></span>`;
const nav=(target,key,glyph)=>`<a href="#${target}">${icon(glyph)}${caption(key)}</a>`;
const shortcuts=[...zotero?[]:[['explainSelection','Alt','Shift','E'],['nextMatch','Alt','J / K']],
  ['confirmSelection','Enter'],['switchHighlight','←','→'],['boundaryHighlight','Home','End'],
  ['toggleMastery','M'],['pronunciation','S','Shift + S'],['usageHistory','U / H'],['reveal','space'],
  ['closeCard','Esc'],['searchLibrary','/'],['switchEntry','↑','↓']];
const guide=(title,body,cls='')=>`<details class="connection-guide ${cls}"><summary>${caption(title)}${icon('chevron')}</summary><p data-opt="${body}"></p></details>`;
$('#app').innerHTML=`<header class="app-header">${brand()}<nav data-opt-label="tools"><a href="library.html" class="inline-meta">${icon('back')}${caption('library')}</a>${themeButton()}</nav></header>
<div class="settings-layout"><aside><h1 data-opt="settings"></h1><nav class="settings-nav" data-opt-label="sections">
  ${caption('connections')}${nav('settings-form','connection','plug')}${nav('shortcuts','shortcuts','sliders')}
  ${caption('reading')}${nav('reading','highlights','book')}${zotero?nav('zotero-reading','papers','passage'):nav('sites','sites','layers')}${nav('appearance','appearance','palette')}
  ${caption('dataSync')}${nav('cloud','sync','cloud')}${nav('data','data','shield')}
</nav><p class="micro-copy">${zotero?'Zotero':'Chrome'}  v${e(runtime.version)}</p></aside>
<div class="settings-main">
<form id="settings-form" novalidate>
  <h2 data-opt="connection"></h2><p class="section-note" data-opt="modelUses"></p>
  <fieldset class="connection-choice"><legend class="sr-only" data-opt="method"></legend>${routes.map(([value,glyph])=>`<label><input type="radio" name="mode" value="${value}" data-opt-label="${value}" ${initialRoute===value?'checked':''}>${icon(glyph)}<span><strong data-opt="${value}"></strong><small data-opt="${value}Hint"></small></span>${icon('check')}</label>`).join('')}</fieldset>
  <section id="oauth-fields">
    <div id="auth-card" aria-live="polite"></div>
    <div class="field-grid"><label class="field">${caption('explanations')}<select name="oauthModel" id="oauth-model" disabled></select></label>
    <label class="field">${caption('notes')}<select name="oauthLearnModel" disabled></select></label></div>
    ${guide('credentials','credentialDetails','oauth-guide')}
  </section>
  <section id="api-fields" hidden>
    <div id="router-auth" class="inline-meta" hidden><button class="button primary" type="button" id="router-start"></button><button type="button" class="text-button" id="router-cancel" hidden data-opt="cancelAuth"></button><a href="https://openrouter.ai/settings/keys" target="_blank" rel="noopener noreferrer">${caption('manageKeys')} ${icon('external')}</a></div>
    <div id="presets" role="group" data-opt-label="presets">${PRESETS.map(p=>`<button type="button" data-preset="${p.id}"></button>`).join('')}</div>
    <div class="field-grid endpoint-fields"><label class="field">${caption('endpoint')}<input name="baseUrl" type="url" spellcheck="false" value="${e(settings.baseUrl)}" placeholder="https://api.openai.com/v1"></label>
      <label class="field">${caption('protocol')}<select name="protocol">${choices(Object.keys(PROTOCOLS),settings.protocol,id=>PROTOCOLS[id])}</select></label></div>
    <div id="key-field"><div class="field-caption"><label for="api-key">API Key</label><a id="key-link" target="_blank" rel="noopener noreferrer">${caption('getKey')} ${icon('external')}</a></div>
      <div class="field secret-field"><input id="api-key" name="apiKey" type="password" aria-describedby="key-note" autocomplete="off" spellcheck="false"><button type="button" class="icon-button" id="show-key" aria-controls="api-key">${icon('eye')}</button></div></div>
    <div class="inline-meta key-options"><label class="check-field"><input type="checkbox" name="rememberKey" ${settings.rememberKey?'checked':''}>${caption('rememberKey')}</label><button type="button" class="text-button" id="forget" hidden data-opt="forgetKey"></button></div>
    <p class="section-note" id="key-note"></p>
    <div class="command-bar" id="cors" hidden><code></code><button type="button" class="small-button">${icon('copy')}${caption('copy')}</button></div>
    <div class="field-grid" id="api-models"><label class="field">${caption('explanations')}<input name="model" list="models" spellcheck="false" value="${e(settings.model)}"></label>
      <label class="field">${caption('notes')}<input name="learnModel" list="models" spellcheck="false" value="${e(settings.learnModel)}" data-opt-placeholder="sameModel"></label></div><datalist id="models"></datalist>
  </section>
  <p class="section-note" id="model-note" data-opt="modelHint"></p>
  <div class="settings-actions"><span id="health" role="status" aria-live="polite"><span class="status-dot" aria-hidden="true"></span><span></span></span><button type="button" class="button secondary" id="check" aria-controls="health"></button><button type="submit" class="button primary" id="save" data-opt="saveConnection"></button></div>
  <p id="status" class="status" aria-live="polite"></p><p class="section-note" id="direct"></p>
</form>
<section id="shortcuts"><h2 data-opt="shortcuts"></h2><dl class="shortcut-list">${shortcuts.map(([key,...keys])=>`<div><dt data-opt="${key}"></dt><dd>${keys.map(k=>k==='space'?'<kbd data-opt="space"></kbd>':`<kbd>${k}</kbd>`).join('')}</dd></div>`).join('')}</dl>
${zotero?'':`<button type="button" class="text-button" id="edit-shortcuts">${caption('editShortcuts')} ${icon('external')}</button>`}</section>
<section id="reading"><h2 data-opt="highlights"></h2>
  <div class="field-grid languages">${Object.entries(languages).map(([name,items])=>`<label class="field">${caption(name)}<select name="${name}">${choices(items,settings[name],id=>languageLabel(name,id))}</select></label>`).join('')}</div>
  <form id="reading-preferences">
    <label class="setting-row">${caption('readingMode')}<select name="readingScaffold">${choices(['l1-first','l2-first'],reading.readingScaffold,t)}</select></label>
    <label class="setting-row">${caption('intensity')}<select name="readingIntensity">${choices(['minimal','standard','distinct'],reading.readingIntensity,t)}</select></label>
    <label class="setting-row">${caption('dimRepeats')}<input name="dimRepeats" role="switch" type="checkbox" ${reading.dimRepeats?'checked':''}></label>
  </form>
  <div class="field-caption"><h3 data-opt="preview"></h3><div class="paper-choices" role="group" data-opt-label="background"><button type="button" data-paper="light" data-opt="lightPaper"></button><button type="button" data-paper="dark" data-opt="darkPaper"></button></div></div>
  <div id="paper" lang="en"></div><div id="legend"></div><p id="language-status" role="status" aria-live="polite" class="status"></p>
</section>
${zotero?`<section id="zotero-reading"><h2 data-opt="papers"></h2>
  <label class="setting-row">${caption('autoHighlight')}<input type="checkbox" id="zotero-marks-enabled" role="switch"></label>
  <label class="setting-row">${caption('skipReferences')}<input type="checkbox" id="zotero-skip-refs" role="switch"></label>
  <div class="setting-row"><span id="reader-count"></span><button type="button" class="small-button" id="rescan" data-opt="rescan"></button></div></section>`:
  `<section id="sites"><h2 data-opt="sites"></h2><p class="section-note" data-opt="sitesHint"></p><div id="disabled-list"></div>
   <form id="site-form"><label class="field">${caption('addSite')}<input name="site" required data-opt-placeholder="siteExample" spellcheck="false"></label><button class="button secondary" data-opt="disable"></button></form><p class="status" role="status" id="site-status"></p></section>`}
<section id="appearance"><h2 data-opt="appearance"></h2>${appearanceChoices()}</section>
<section id="cloud" class="cloud-settings" data-opt-label="cloudSync"></section>
<section id="data"><h2 data-opt="privacy"></h2><div class="action-row"><a class="text-button" href="library.html">${icon('download')}${caption('export')}</a><button type="button" class="text-button" id="remove-key" hidden data-opt="forgetKey"></button></div>
  <p class="status" role="status" id="data-status"></p>
${guide('source','sourceDetails')}</section>
</div></div>`;

const form=$('#settings-form'),f=form.elements,route=()=>f.mode.value;
let preset=settings.preset,checkId='',authVersion=0,attemptId='',pollTimer,routerBusy=false;
const drafts=new Map();
const notices=new Map();
let displayedLocale=ui.locale;
function languageLabel(name,id){
  if(name!=='uiLocale')return ui.languageName(id);
  return id==='auto'?t('autoUi'):id==='zh-CN'?'简体中文':'English';
}
function translateText(root){
  for(const node of root.querySelectorAll('[data-opt]'))node.textContent=t(node.dataset.opt);
  for(const node of root.querySelectorAll('[data-login-name]'))node.textContent=t('needsLogin',{name:node.dataset.loginName});
  for(const node of root.querySelectorAll('[data-origin]'))node.setAttribute('aria-label',t('enableSite',{site:node.dataset.origin}));
}
function translatePage(){
  translateText(document);
  for(const node of document.querySelectorAll('[data-opt-label]'))node.setAttribute('aria-label',t(node.dataset.optLabel));
  for(const node of document.querySelectorAll('[data-opt-placeholder]'))node.placeholder=t(node.dataset.optPlaceholder);
  for(const {id,name} of PRESETS){
    $(`[data-preset="${id}"]`).textContent=id==='custom'?t('custom'):(ui.locale==='en'&&englishProviders[id])||name;
  }
}
// Translate in place: no mode changes, credential resets, login restarts or lost drafts.
function changeLocale(){
  if(displayedLocale===ui.locale)return;
  displayedLocale=ui.locale;
  translatePage();
  for(const option of document.querySelectorAll('.languages option'))option.textContent=languageLabel(option.parentElement.name,option.value);
  for(const option of document.querySelectorAll('#reading-preferences option'))option.textContent=t(option.value);
  keyLabel();
  keyCopy();
  modelHint();
  checkLabel();
  for(const render of notices.values())render();
}
function status(node,key,vars,error=key==='error'){
  if(!key){
    notices.delete(node);
    if(node.id==='status')flash('');else node.textContent='';
    return;
  }
  const render=()=>{
    const text=key==='error'?localizeError(vars):t(key,vars);
    if(node.id==='status')flash(text,error);else node.textContent=text;
  };
  notices.set(node,render);render();
}
const notify=(key,vars,error)=>status($('#status'),key,vars,error);
translatePage();
const origin=()=>{try{return new URL(modelEndpoint(f.baseUrl.value)).origin;}catch{return '';}};
const optionsFor=models=>models.map(m=>`<option value="${e(m.slug)}">${e(m.displayName)}</option>`).join('');
function health(state,key,vars){
  const node=$('#health');
  node.dataset.state=state;
  node.firstElementChild.className=`status-dot ${state==='connected'?'is-connected':state==='testing'?'is-pending':''}`;
  status(node.lastElementChild,key,vars);
}
function invalidate(){
  if(checkId)void rpc('CR_CANCEL_CHECK',{checkId}).catch(()=>{});
  checkId='';$('#check').disabled=false;$('#models').replaceChildren();
  health('idle','unchecked');notify('');
}
function keyVisibility(show){
  f.apiKey.type=show?'text':'password';
  $('#show-key').innerHTML=icon(show?'eye-off':'eye');
  keyLabel();
}
function keyLabel(){
  const button=$('#show-key');
  button.title=t(f.apiKey.type==='text'?'hideKey':'showKey');button.setAttribute('aria-label',button.title);
}
function keyCopy(current=origin(),local=current&&isLoopbackEndpoint(current)){
  const bound=current&&settings.apiKeyOrigin===current&&settings.hasApiKey;
  f.apiKey.placeholder=t(bound?'keepKey':'enterKey');
  const note=f.baseUrl.value.includes('models.github.ai')?'githubRetired':
    settings.hasApiKey&&!bound?settings.apiKeyOrigin?'boundKey':'unboundKey':
    local?'localKey':route()==='router'?'routerKey':'temporaryKey';
  $('#key-note').textContent=t(note,{origin:settings.apiKeyOrigin});
  $('#router-start').textContent=t(bound?'routerReconnect':'routerLogin');
  const host=route()==='oauth'?'api.openai.com':current&&new URL(current).host;
  $('#direct').textContent=host?t('direct',{host}):t('noEndpoint');
}
function updateKey(){
  const current=origin();
  keyVisibility(false);
  f.apiKey.value=drafts.get(current)||'';
  $('#forget').hidden=$('#remove-key').hidden=!settings.hasApiKey;
  const command=preset==='ollama'?zotero?'ollama serve':`OLLAMA_ORIGINS="chrome-extension://${runtime.id}" ollama serve`:preset==='lm-studio'?'lms server start --cors=true':'';
  const local=current&&isLoopbackEndpoint(current);
  $('#cors').hidden=!command||!local;$('#cors code').textContent=command;
  keyCopy(current,local);
}
function modelHint(selected=PRESETS.find(p=>p.id===preset)){
  f.model.placeholder=preset==='custom'?t('customHint'):preset==='lm-studio'?t('studioHint'):selected.hint;
}
function updatePreset(){
  const selected=PRESETS.find(p=>p.id===preset);
  for(const button of document.querySelectorAll('[data-preset]')){
    button.hidden=route()==='local'&&!localIds.includes(button.dataset.preset);
    button.setAttribute('aria-pressed',String(button.dataset.preset===preset));
  }
  modelHint(selected);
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
function checkLabel(){
  $('#check').textContent=t(route()!=='oauth'&&!f.model.value.trim()?'check':'saveCheck');
}
function adjustActions(){
  const oauth=route()==='oauth';
  checkLabel();
  const needsRouterKey=route()==='router'&&(!settings.hasApiKey||origin()!==settings.apiKeyOrigin);
  $('#api-models').hidden=needsRouterKey;
  $('.settings-actions').hidden=$('#model-note').hidden=needsRouterKey||(oauth&&f.oauthModel.disabled);
}
function showModels(result){
  if(route()==='oauth'){
    const options=optionsFor(result.models);
    for(const name of ['oauthModel','oauthLearnModel']){
      const input=f[name],has=result.models.some(m=>m.slug===settings[name]);
      const prompt=name==='oauthLearnModel'?'sameModel':has?'':'chooseModel';
      input.innerHTML=(prompt?`<option value="" data-opt="${prompt}">${e(t(prompt))}</option>`:'')+options;
      input.value=has?settings[name]:'';input.disabled=!result.models.length;
    }
    adjustActions();
  }else $('#models').innerHTML=optionsFor(result.models);
  if(result.latencyMs!=null)health('connected','connected',{latency:result.latencyMs,count:result.models.length});
}
async function check(payload,quiet=false){
  const id=checkId=crypto.randomUUID();
  $('#check').disabled=true;health('testing','checking');
  try{
    const result=await rpc('CR_CHECK_CONNECTION',{...payload,checkId:id});
    if(checkId!==id)return;
    showModels(result);
    if(!quiet)notify(result.provider==='openai-sdk-oauth'?'modelsLoaded':'apiConnected');
  }catch(error){if(checkId===id){health('error','checkFailed');notify('error',error.message);}}
  finally{if(checkId===id){checkId='';$('#check').disabled=false;}}
}
async function save(probe=false){
  const oauth=route()==='oauth';
  const payload=oauth?{mode:'oauth',oauthModel:f.oauthModel.value,oauthLearnModel:f.oauthLearnModel.value}:{mode:'api',preset,baseUrl:f.baseUrl.value,protocol:f.protocol.value,model:f.model.value.trim(),learnModel:f.learnModel.value.trim(),rememberKey:f.rememberKey.checked,apiKey:route()==='router'?'':f.apiKey.value};
  const version=authVersion;
  try{
    if(!oauth){
      payload.baseUrl=modelEndpoint(payload.baseUrl);
      const granted=await requestOriginPermission(new URL(payload.baseUrl).origin+'/*');
      if(version!==authVersion)return;
      if(!granted)return notify('allowAccess',null,true);
      if(probe&&!payload.model)return check(payload);
    }
    $('#save').disabled=$('#check').disabled=true;
    await rpc('CR_SAVE_SETTINGS',payload);
    settings=await rpc('CR_GET_SETTINGS');
    if(version!==authVersion)return;
    if(!oauth){drafts.clear();updateKey();}
    notify('saved');
    if(probe)await check({mode:payload.mode});
  }catch(error){if(version===authVersion)notify('error',error.message);}
  finally{$('#save').disabled=false;if(!checkId)$('#check').disabled=false;}
}

// The account card owns login state; connection health belongs only to the probe.
function renderAuth({session:s,profiles}){
  const connected=s.status==='connected';
  const button=(id,key)=>`<button type="button" class="text-button" id="${id}" data-opt="${key}"></button>`;
  const account=profiles.find(p=>p.id===s.profileId);
  const profileOption=p=>{
    const name=e(p.identity?.email||p.label),login=p.status!=='connected';
    return `<option value="${e(p.id)}" ${p.id===s.profileId?'selected':''} ${login?`data-login-name="${name}"`:''}>${login?'':name}</option>`;
  };
  $('#auth-card').innerHTML=attemptId?`<h3><span class="status-dot is-pending"></span>${caption('waiting')}</h3>${button('cancel-auth','cancelLogin')}`:
    `<div class="account-row">${connected?`<div class="account-heading"><img src="icons/chatgpt.svg" alt="" width="21" height="21"><h2 data-opt="signedIn"></h2>${profiles.length===1?`<span class="account-identity">${e(s.identity?.email||s.identity?.name||account?.label)}</span>`:''}</div>${s.sharing?'<a id="plan-state" href="https://chatgpt.com/settings/usage" target="_blank" rel="noopener noreferrer" data-opt="usagePlan"></a>':'<button class="button primary" type="button" id="enable-plan" data-opt="enablePlan"></button>'}`:
    '<button type="button" class="button primary chatgpt-signin" id="sign-in"><img src="icons/chatgpt.svg" alt="" width="21" height="21">Continue with ChatGPT</button>'}</div>
    ${profiles.length>1||(!connected&&profiles.length)?`<label class="field">${caption('accounts')}<select id="profile-picker">${profiles.map(profileOption).join('')}</select></label>`:''}
    <div class="oauth-tools">${connected?button('reconnect','reconnect')+button('logout','signOut'):''}${profiles.length?button('add-account','addAccount'):''}${s.sharing?button('models-refresh','refreshModels'):''}</div>`;
  translateText($('#auth-card'));
  $('#oauth-fields .field-grid').hidden=!s.sharing||!!attemptId;
  if(!s.sharing||attemptId){f.oauthModel.disabled=f.oauthLearnModel.disabled=true;adjustActions();}
  else health('connected','authorized');
  $('#auth-card').onclick=async event=>{
    const id=event.target.closest('button')?.id;
    if(['sign-in','enable-plan','add-account','reconnect'].includes(id)){
      const profileId=id==='add-account'?'':account?.id||'';
      try{
        event.target.closest('button').disabled=true;invalidate();
        const result=await rpc('CR_OAUTH_START',{profileId,reconsent:id==='enable-plan'});
        attemptId=result.attemptId;renderAuth({session:s,profiles});void poll(attemptId);
      }catch(error){renderAuth({session:s,profiles});notify('error',error.message);}
    }else if(id==='cancel-auth'||id==='logout'){
      clearTimeout(pollTimer);invalidate();authVersion++;
      try{await rpc(id==='logout'?'CR_OAUTH_LOGOUT':'CR_OAUTH_CANCEL',{attemptId});notify(id==='logout'?'signedOut':'cancelled');}
      catch(error){notify('error',error.message);}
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
      if(state.catalogError)notify('error',state.catalogError);
    }else{
      renderAuth(state);
      if(state.session.sharing)await check({mode:'oauth'},true);
    }
  }catch(error){if(version===authVersion)notify('error',error.message);}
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
      if(result.catalogError)notify('error',result.catalogError);
    }else{
      await refreshAuth();
      if(result.error?.message)notify('error',result.error.message,result.status!=='cancelled');
      else notify('cancelled',null,result.status!=='cancelled');
    }
  }catch(error){if(id===attemptId)notify('error',error.message);}
}
$('#router-start').onclick=async()=>{
  if(routerBusy)return;
  try{
    if(!await requestOriginPermission(new URL(OPENROUTER.baseUrl).origin+'/*'))return notify('routerPermission',null,true);
    invalidate();routerBusy=true;$('#router-start').disabled=true;$('#router-cancel').hidden=false;
    notify('routerWaiting');
    const result=await rpc('CR_OPENROUTER_START',{rememberKey:f.rememberKey.checked});
    if(route()!=='router')return;
    if(result.status!=='complete'){notify('error',result.errorMessage,result.status!=='cancelled');return;}
    settings=await rpc('CR_GET_SETTINGS');drafts.clear();
    f.model.value=settings.model;f.learnModel.value=settings.learnModel;updateKey();adjustActions();
    await check({mode:'api'});
  }catch(error){notify('error',error.message);}
  finally{routerBusy=false;$('#router-start').disabled=false;$('#router-cancel').hidden=true;}
};
$('#router-cancel').onclick=()=>rpc('CR_OPENROUTER_CANCEL');
$('#remove-key').onclick=$('#forget').onclick=async event=>{
  const node=event.currentTarget.id==='remove-key'?$('#data-status'):$('#status');
  try{
    await rpc('CR_FORGET_KEY');settings=await rpc('CR_GET_SETTINGS');drafts.clear();
    if(route()!=='oauth')invalidate();
    f.rememberKey.checked=false;updateKey();adjustActions();
    node.classList.remove('error');status(node,'keyRemoved');
  }catch(error){node.classList.add('error');status(node,'error',error.message);}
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
  authVersion++;notify('');
  if(['baseUrl','protocol','apiKey'].includes(name))invalidate();
  if(name==='baseUrl'){
    const current=origin();
    preset=PRESETS.find(p=>p.baseUrl&&new URL(p.baseUrl).origin===current)?.id||'custom';
    updatePreset();
  }
  if(name==='apiKey')drafts.set(origin(),f.apiKey.value);
  if(name==='apiKey'||name==='rememberKey')status($('#data-status'),'');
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
  $('#legend').innerHTML=Object.keys(markTypes).map(kind=>`<span>${mark(kind,'Aa')} ${caption('mark.'+kind)}</span>`).join('');
  translateText($('#legend'));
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
    status($('#language-status'),'readingSaved');
  }catch(error){
    if(input.type==='checkbox')input.checked=reading.dimRepeats;else input.value=reading[input.name];
    status($('#language-status'),'error',error.message);
  }finally{input.disabled=false;}
};
$('.languages').onchange=async()=>{
  const fields=Object.fromEntries([...document.querySelectorAll('.languages select')].map(input=>[input.name,input.value]));
  try{await rpc('CR_SAVE_LANGUAGES',fields);status($('#language-status'),'languageSaved');}
  catch(error){status($('#language-status'),'error',error.message);}
};
if(zotero){
  const info=$('#reader-count');
  async function refreshReaders(scan=false){
    try{
      if(scan)await rpc('CR_ZOTERO_RESCAN');
      const state=await rpc('CR_ZOTERO_STATE');
      status(info,'views',{count:state.readerStats.attachedViews});
      for(const [id,key] of [['#zotero-marks-enabled','marksEnabled'],['#zotero-skip-refs','skipReferences']]){
        const input=$(id);input.checked=state[key];
        input.onchange=async()=>{try{await rpc('CR_ZOTERO_CONFIG',{[key]:input.checked});}catch(error){input.checked=!input.checked;status(info,'error',error.message);}};
      }
    }catch(error){status(info,'error',error.message);}
  }
  $('#rescan').onclick=()=>refreshReaders(true);void refreshReaders();
}else{
  $('#edit-shortcuts').onclick=()=>rpc('CR_OPEN_SHORTCUTS');
  const list=$('#disabled-list'),site=$('[name=site]');
  async function refreshSites(){
    const sites=await rpc('CR_DISABLED_ORIGINS');
    list.innerHTML=sites.length?sites.map(value=>`<div class="setting-row"><span>${e(value)}</span><button type="button" class="text-button" data-origin="${e(value)}" data-opt="enable"></button></div>`).join(''):'<p class="micro-copy" data-opt="emptySites"></p>';
    translateText(list);
  }
  async function setSite(value,enabled){
    try{
      const url=new URL(/^[a-z][\w+.-]*:\/\//i.test(value)?value:'https://'+value);
      if(!['http:','https:'].includes(url.protocol)||url.username||url.password)throw new Error();
      await rpc('CR_SET_SITE_ENABLED_BY_ORIGIN',{origin:url.origin,enabled});
      if(!enabled)site.value='';
      status($('#site-status'),'');await refreshSites();
    }catch{status($('#site-status'),'invalidSite');}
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
for(const link of links){
  const section=$(link.hash);
  section.tabIndex=-1;observer.observe(section);link.onclick=()=>highlight(link);
}
window.addEventListener('hashchange',()=>anchored()?highlight(anchored()):highlightVisible());
highlight(anchored()||links[0]);
if(anchored())$(anchored().hash).scrollIntoView();

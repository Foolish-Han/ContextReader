import {rpc,copyText} from './client.mjs';
import {escapeHtml as e} from '../shared/core.mjs';
import {icon} from './icons.mjs';
import {onPlatformMessage,runtimeDiagnostics,isZoteroUi} from './platform.mjs';
import {ui,localizeError} from './locale.mjs';
import {t} from './cloud-messages.mjs';

const dot=(ready,pending=false)=>`<span class="status-dot ${ready?'is-connected':pending?'is-pending':''}" aria-hidden="true"></span>`;
const lastSync=value=>t('lastSync',{time:ui.formatDate(new Date(value),{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'})});
const driveStatuses=['not-configured','disconnected','syncing','synced','pending','error','needs-auth','account-mismatch'];
const localStatuses=['disconnected','pending','synced','error'];

export function mountCloudStatus(root,{compact=false}={}){
  const zotero=isZoteroUi(),diag=runtimeDiagnostics(),find=selector=>root.querySelector(selector);
  let revision=0,googleBusy=false,lastGoogle='',lastLocal='',driveState,localState;
  const alert='<p class="cloud-action-error error" role="alert"></p>';
  // Localize labels in place: never detach an editor or collapse an open disclosure.
  const text=key=>`<span data-cloud-text="${key}"></span>`;
  root.innerHTML=compact?`<div class="rail-state"></div>${alert}`:`<h2 data-cloud-text="heading"></h2>
    <p class="section-note" data-cloud-text="overview"></p>
    <div class="sync-grid">
      <section><h3>${icon('cloud')}Google Drive</h3><div id="drive-state"></div>${alert}</section>
      <section><h3>${icon('system')}${text(zotero?'localChrome':'localZotero')}</h3><div id="local-state"></div>
        ${zotero?`<p class="micro-copy" data-cloud-text="pairHint"></p>
          <code id="zotero-pair-token" class="pair-token"></code>
          <div class="action-row"><button type="button" class="small-button" data-copy-token disabled></button><button type="button" class="text-button" data-rotate-token data-cloud-text="regenerate"></button></div>`:
        `<label class="field">${text('endpoint')}<input id="local-sync-endpoint" spellcheck="false" placeholder="http://127.0.0.1:23119"></label>
          <label class="field" for="local-sync-token" data-cloud-text="token"></label><div class="field secret-field"><input id="local-sync-token" type="password" spellcheck="false" autocomplete="off"><button type="button" class="icon-button" data-toggle-token>${icon('eye')}</button></div>
          <div class="action-row"><button type="button" class="small-button" data-local-connect data-cloud-text="connectLocal"></button><button type="button" class="text-button" data-local-disconnect data-cloud-text="disconnectLocal" hidden></button></div>`}
        <p class="status" id="local-sync-msg" role="status"></p>
      </section>
    </div>
    ${zotero?`<details class="connection-guide" data-cloud-details="google-desktop"><summary>${text('desktop')}${icon('chevron')}</summary>
      <p data-cloud-text="desktopHint"></p>
      <label class="field">Desktop Client ID<input id="zotero-google-id" placeholder="xxxxx.apps.googleusercontent.com" spellcheck="false" autocomplete="off"></label>
      <label class="field">Desktop Client Secret<input id="zotero-google-secret" type="password" autocomplete="off"></label>
      <button type="button" class="small-button" data-save-google-desktop data-cloud-text="saveGoogle"></button><p id="zotero-google-msg" class="status" role="status"></p></details>`:''}
    <details class="connection-guide" data-cloud-details="sync"><summary>${text('syncDetails')}${icon('chevron')}</summary><p data-cloud-text="syncHint"></p></details>
    <details class="connection-guide cloud-diagnostics" data-cloud-details="diagnostics"><summary>${text('diagnostics')}${icon('chevron')}</summary><p>${text('platform')}${text(zotero?'zoteroPlugin':'chromeExtension')}<br>${text('version')}${e(diag.version)}<br>${text('id')}<code>${e(diag.id)}</code><br>${text('clientId')}<code id="drive-client"></code></p></details>`;

  function google(state,local){
    const missing=zotero&&!state.configured,enabled=state.enabled,healthy=state.status==='synced'&&!state.pending;
    const connected=enabled&&!['needs-auth','account-mismatch'].includes(state.status);
    const key=state.pending&&state.status==='synced'?'pending':state.status;
    const label=t(missing?'noGoogle':driveStatuses.includes(key)?'drive.'+key:'local.pending');
    const status=dot(healthy,enabled),disabled=googleBusy?'disabled':'';
    const connect=`<button type="button" class="${compact?'text':'small'}-button" data-cloud-connect ${disabled}>${t('connectDrive')}</button>`;
    const name=state.account?.name;
    const html=compact?`<span class="cloud-rail-status" role="status">${missing?dot(local.syncServerActive):status}<span>${missing?t(local.syncServerActive?'localReady':'localOnly'):healthy?t('autoEnabled'):label}</span></span>${!missing&&!connected?connect:''}<a href="options.html#cloud">${t('syncSettings')}</a>`:
      `<span class="cloud-state" role="status">${status}${label}</span>
       ${enabled?`<div class="cloud-account-row"><span class="account-symbol">${icon(healthy?'cloud-check':'cloud')}</span><div><p class="cloud-account">${e(state.account?.email||(name==='Google 账号'?t('googleAccount'):name)||'Google Drive')}</p><p class="micro-copy">${state.lastSyncAt?lastSync(state.lastSyncAt):t('firstSync')}</p></div></div>`:
        `<p class="cloud-description">${t(missing?'configureHint':'driveHint')}</p>`}
       ${state.error?`<p class="cloud-error" role="alert">${e(localizeError(state.error))}</p>`:''}
       ${missing?'':`<div class="action-row">${!connected?connect:`<button type="button" class="small-button" data-cloud-sync ${googleBusy||state.status==='syncing'?'disabled':''}>${icon('refresh')}${t('syncNow')}</button>`}${enabled?`<button type="button" class="text-button" data-cloud-disconnect ${disabled}>${t('disconnect')}</button>`:''}</div>`}`;
    if(html!==lastGoogle){find(compact?'.rail-state':'#drive-state').innerHTML=html;lastGoogle=html;}
    if(!compact)find('#drive-client').textContent=state.clientId||t('notConfigured');
  }
  function localStatus(local){
    const ready=zotero?local.syncServerActive:local.status==='synced';
    const label=t(zotero?ready?'listening':'waitingPort':localStatuses.includes(local.status)?'local.'+local.status:'local.disconnected');
    const html=`<span class="summary-status" role="status">${dot(ready,local.enabled)}${label}</span>${zotero?`<p class="micro-copy">${e(local.syncEndpoint)}</p>`:local.lastSyncAt?`<p class="micro-copy">${lastSync(local.lastSyncAt)}</p>`:''}${local.error?`<p class="cloud-error" role="alert">${e(localizeError(local.error))}</p>`:''}`;
    if(html!==lastLocal){find('#local-state').innerHTML=html;lastLocal=html;}
    if(zotero){
      find('#zotero-pair-token').textContent=local.syncToken?'•••• •••• •••• ••••':t('noToken');
      find('[data-copy-token]').disabled=!local.syncToken;
      find('#zotero-google-id').defaultValue=local.googleClientId||'';
      find('#zotero-google-secret').placeholder=t(local.hasGoogleSecret?'saved':'secretHint');
    }else{
      find('#local-sync-endpoint').defaultValue=local.endpoint||'http://127.0.0.1:23119';
      find('#local-sync-token').placeholder=t(local.hasToken?'saved':'tokenHint');
      find('[data-local-connect]').textContent=t(local.enabled?'saveSync':'connectLocal');
      find('[data-local-disconnect]').hidden=!local.enabled;
    }
  }
  const notices=new Map();
  function notice(output,key='',error=''){
    if(key||error)notices.set(output,{key,error});else notices.delete(output);
    output.textContent=error?localizeError(error):key?t(key):'';
    output.classList.toggle('error',!!error);
  }
  function tokenLabel(){
    const button=find('[data-toggle-token]');
    button.title=t(find('#local-sync-token').type==='password'?'showToken':'hideToken');
    button.setAttribute('aria-controls','local-sync-token');button.setAttribute('aria-label',button.title);
  }
  function localize(){
    for(const node of root.querySelectorAll('[data-cloud-text]'))node.textContent=t(node.dataset.cloudText);
    if(!compact){
      if(zotero){
        // Copy feedback restores the original markup on a timer. Keep it on the old button.
        const old=find('[data-copy-token]'),button=old.onclick?old.cloneNode(false):old;
        delete button.dataset.copied;delete button.dataset.copyFailed;
        button.innerHTML=icon('copy')+t('copyToken');
        button.onclick=()=>copyText(localState.syncToken,button);
        if(old!==button){
          const focused=document.activeElement===old;
          old.replaceWith(button);if(focused)button.focus({preventScroll:true});
        }
      }else tokenLabel();
    }
    if(driveState)google(driveState,localState);
    if(!compact&&localState)localStatus(localState);
    for(const [output,{key,error}] of notices)notice(output,key,error);
  }
  async function refresh(){
    const version=++revision;
    try{
      const [state,local]=await Promise.all([rpc('CR_CLOUD_STATE'),zotero?rpc('CR_ZOTERO_STATE'):compact?null:rpc('CR_LOCAL_SYNC_STATE')]);
      if(version!==revision)return;
      driveState=state;localState=local;
      google(state,local);if(!compact)localStatus(local);
    }catch(error){if(version===revision)notice(find('.cloud-action-error'),'',error.message);}
  }
  async function action(button,output,fn){
    button.disabled=true;notice(output);
    try{notice(output,await fn());}
    catch(error){notice(output,'',error.message);}
    finally{button.disabled=false;await refresh();}
  }
  for(const [name,type] of [['connect','CR_CLOUD_CONNECT'],['sync','CR_CLOUD_SYNC'],['disconnect','CR_CLOUD_DISCONNECT']]){
    root.addEventListener('click',async event=>{
      const button=event.target.closest(`[data-cloud-${name}]`);
      if(!button||googleBusy)return;
      googleBusy=true;
      await action(button,find('.cloud-action-error'),async()=>{try{await rpc(type);}finally{googleBusy=false;}});
    });
  }
  if(!compact){
    const msg=find('#local-sync-msg');
    if(zotero){
      find('[data-rotate-token]').onclick=event=>{
        if(!window.confirm(t('rotateConfirm')))return;
        void action(event.currentTarget,msg,async()=>{await rpc('CR_ZOTERO_ROTATE_TOKEN');return 'rotated';});
      };
      find('[data-save-google-desktop]').onclick=event=>action(event.currentTarget,find('#zotero-google-msg'),async()=>{
        const secret=find('#zotero-google-secret');
        await rpc('CR_ZOTERO_GOOGLE_CONFIG',{clientId:find('#zotero-google-id').value.trim(),clientSecret:secret.value.trim()});
        secret.value='';return 'googleSaved';
      });
    }else{
      const input=find('#local-sync-token'),toggle=find('[data-toggle-token]'),endpoint=find('#local-sync-endpoint');
      function reveal(show){input.type=show?'text':'password';toggle.innerHTML=icon(show?'eye-off':'eye');tokenLabel();}
      toggle.onclick=()=>reveal(input.type==='password');
      find('[data-local-connect]').onclick=event=>action(event.currentTarget,msg,async()=>{
        const token=input.value.trim(),address=endpoint.value.trim();
        if(!token&&address!==endpoint.defaultValue)throw new Error('地址已变更，请重新填写配对令牌。');
        const result=await rpc('CR_LOCAL_SYNC_CONFIGURE',{enabled:true,endpoint:address,...(token?{token}:{})});
        input.value='';reveal(false);
        return result.status==='synced'?'localSynced':'';
      });
      find('[data-local-disconnect]').onclick=event=>action(event.currentTarget,msg,async()=>{await rpc('CR_LOCAL_SYNC_DISCONNECT');input.value='';reveal(false);});
    }
  }
  localize();document.addEventListener('cr-locale',localize);
  onPlatformMessage(message=>{if(message.type==='CR_CLOUD_CHANGED')void refresh();});void refresh();return refresh;
}

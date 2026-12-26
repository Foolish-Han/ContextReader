import {rpc,copyText} from './client.mjs';
import {escapeHtml as e} from '../shared/core.mjs';
import {icon} from './icons.mjs';
import {onPlatformMessage,runtimeDiagnostics,isZoteroUi} from './platform.mjs';

const labels={'not-configured':'应用配置缺失',disconnected:'尚未连接',syncing:'正在同步',synced:'已同步至 Google Drive',pending:'正在等待自动同步',error:'同步未完成','needs-auth':'需要重新授权','account-mismatch':'Google 账号不一致'};
const localLabels={disconnected:'未连接',pending:'等待同步',synced:'已与本机 Zotero 同步',error:'连接未完成'};
const dot=(ready,pending=false)=>`<span class="status-dot ${ready?'is-connected':pending?'is-pending':''}" aria-hidden="true"></span>`;
const time=value=>value?new Intl.DateTimeFormat('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(value)):'';

export function mountCloudStatus(root,{compact=false}={}){
  const zotero=isZoteroUi(),diag=runtimeDiagnostics(),find=selector=>root.querySelector(selector);
  let revision=0,googleBusy=false,lastGoogle='',lastLocal='',pairToken='';
  const connect='<button type="button" class="text-button" data-cloud-connect>连接 Google Drive</button>';
  const alert='<p class="cloud-action-error error" role="alert"></p>';
  // Keep editable fields mounted when a background sync updates status.
  root.innerHTML=compact?`<div class="rail-state"></div>${alert}`:`<h2>云端与本机联动</h2>
    <p class="section-note">同步词条、音标、学习资料、语境和句段。密钥、凭据与站点偏好只留在本机。</p>
    <div class="sync-grid">
      <section><h3>${icon('cloud')}Google Drive</h3><div id="drive-state"></div>${alert}</section>
      <section><h3>${icon('system')}本机 ${zotero?'Chrome':'Zotero'} 联动</h3><div id="local-state"></div>
        ${zotero?`<p class="micro-copy">在同机 Chrome 扩展中粘贴配对令牌，直接交换知识库。</p>
          <code id="zotero-pair-token" class="pair-token"></code>
          <div class="action-row"><button type="button" class="small-button" data-copy-token>${icon('copy')}复制配对令牌</button><button type="button" class="text-button" data-rotate-token>重新生成</button></div>`:
        `<label class="field">本机 Zotero 地址<input id="local-sync-endpoint" spellcheck="false" placeholder="http://127.0.0.1:23119"></label>
          <label class="field" for="local-sync-token">配对令牌</label><div class="field secret-field"><input id="local-sync-token" type="password" spellcheck="false" autocomplete="off"><button type="button" class="icon-button" aria-label="显示配对令牌" data-toggle-token>${icon('eye')}</button></div>
          <div class="action-row"><button type="button" class="small-button" data-local-connect>连接并同步</button><button type="button" class="text-button" data-local-disconnect hidden>断开联动</button></div>`}
        <p class="status" id="local-sync-msg" role="status"></p>
      </section>
    </div>
    ${zotero?`<details class="connection-guide" data-cloud-details="google-desktop"><summary>Google 桌面端应用配置${icon('chevron')}</summary>
      <p>在与 Chrome 扩展相同的 Google Cloud 项目下创建 Desktop app 客户端，让两端共享应用数据区。</p>
      <label class="field">Desktop Client ID<input id="zotero-google-id" placeholder="xxxxx.apps.googleusercontent.com" spellcheck="false" autocomplete="off"></label>
      <label class="field">Desktop Client Secret<input id="zotero-google-secret" type="password" autocomplete="off"></label>
      <button type="button" class="small-button" data-save-google-desktop>保存 Google 配置</button><p id="zotero-google-msg" class="status" role="status"></p></details>`:''}
    <details class="connection-guide" data-cloud-details="sync"><summary>同步内容与频率${icon('chevron')}</summary><p>新增、修订和删除后自动同步。运行期间每分钟检查云端，启动时恢复检查。断网保留本机改动，恢复连接后重试。断开连接不会删除已有云端数据。</p></details>
    <details class="connection-guide cloud-diagnostics" data-cloud-details="diagnostics"><summary>连接诊断${icon('chevron')}</summary><p>平台：${zotero?'Zotero 插件':'Chrome 扩展'}<br>版本：${e(diag.version)}<br>标识：<code>${e(diag.id)}</code><br>应用 Client ID：<code id="drive-client"></code></p></details>`;

  function google(state,local){
    const missing=zotero&&!state.configured,enabled=state.enabled,healthy=state.status==='synced'&&!state.pending;
    const connected=enabled&&!['needs-auth','account-mismatch'].includes(state.status);
    const label=missing?'未配置 Google 云端':state.pending&&state.status==='synced'?labels.pending:labels[state.status]||'等待同步';
    const status=dot(healthy,enabled),disabled=googleBusy?'disabled':'';
    const html=compact?`<span class="cloud-rail-status" role="status">${missing?dot(local.syncServerActive):status}<span>${missing?local.syncServerActive?'本机联动已就绪':'仅保存在本机':healthy?'自动同步已开启':label}</span></span>${!missing&&!connected?connect:''}<a href="options.html#cloud">同步设置</a>`:
      `<span class="cloud-state" role="status">${status}${label}</span>
       ${enabled?`<div class="cloud-account-row"><span class="account-symbol">${icon(healthy?'cloud-check':'cloud')}</span><div><p class="cloud-account">${e(state.account?.email||state.account?.name||'Google Drive')}</p><p class="micro-copy">${state.lastSyncAt?'上次同步 '+time(state.lastSyncAt):'等待首次同步'}</p></div></div>`:
        `<p class="cloud-description">${missing?'请在下方配置 Google 桌面端应用，也可直接使用本机联动。':'登录自己的 Google 账号，跨设备同步到私有应用数据区。离线仍可查阅和收录。'}</p>`}
       ${state.error?`<p class="cloud-error" role="alert">${e(state.error)}</p>`:''}
       ${missing?'':`<div class="action-row">${!connected?'<button type="button" class="small-button" data-cloud-connect '+disabled+'>连接 Google Drive</button>':'<button type="button" class="small-button" data-cloud-sync '+(googleBusy||state.status==='syncing'?'disabled':'')+'>'+icon('refresh')+'立即同步</button>'}${enabled?'<button type="button" class="text-button" data-cloud-disconnect '+disabled+'>断开连接</button>':''}</div>`}`;
    if(html!==lastGoogle){find(compact?'.rail-state':'#drive-state').innerHTML=html;lastGoogle=html;}
    if(!compact)find('#drive-client').textContent=state.clientId||'未配置';
  }
  function localStatus(local){
    const ready=zotero?local.syncServerActive:local.status==='synced';
    const label=zotero?ready?'监听已就绪':'等待端口':localLabels[local.status]||'未连接';
    const html=`<span class="summary-status" role="status">${dot(ready,local.enabled)}${label}</span>${zotero?`<p class="micro-copy">${e(local.syncEndpoint)}</p>`:local.lastSyncAt?`<p class="micro-copy">上次同步 ${time(local.lastSyncAt)}</p>`:''}${local.error?`<p class="cloud-error" role="alert">${e(local.error)}</p>`:''}`;
    if(html!==lastLocal){find('#local-state').innerHTML=html;lastLocal=html;}
    if(zotero){
      pairToken=local.syncToken;
      find('#zotero-pair-token').textContent=pairToken?'•••• •••• •••• ••••':'未生成令牌';
      find('[data-copy-token]').disabled=!pairToken;
      find('#zotero-google-id').defaultValue=local.googleClientId||'';
      find('#zotero-google-secret').placeholder=local.hasGoogleSecret?'已保存，留空保持不变':'填写 Google Desktop Client Secret';
    }else{
      find('#local-sync-endpoint').defaultValue=local.endpoint||'http://127.0.0.1:23119';
      find('#local-sync-token').placeholder=local.hasToken?'已保存，留空保持不变':'从 Zotero 设置页复制配对令牌';
      find('[data-local-connect]').textContent=local.enabled?'保存并立即同步':'连接并同步';
      find('[data-local-disconnect]').hidden=!local.enabled;
    }
  }
  async function refresh(){
    const version=++revision;
    try{
      const [state,local]=await Promise.all([rpc('CR_CLOUD_STATE'),zotero?rpc('CR_ZOTERO_STATE'):compact?null:rpc('CR_LOCAL_SYNC_STATE')]);
      if(version!==revision)return;
      google(state,local);if(!compact)localStatus(local);
    }catch(error){if(version===revision)find('.cloud-action-error').textContent=error.message;}
  }
  async function action(button,output,fn){
    button.disabled=true;output.textContent='';output.classList.remove('error');
    try{output.textContent=await fn()||'';}
    catch(error){output.textContent=error.message;output.classList.add('error');}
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
      find('[data-copy-token]').onclick=event=>copyText(pairToken,event.currentTarget);
      find('[data-rotate-token]').onclick=event=>{
        if(!window.confirm('重新生成后，已配对的浏览器需要重新连接。是否继续？'))return;
        void action(event.currentTarget,msg,async()=>{await rpc('CR_ZOTERO_ROTATE_TOKEN');return '已生成新的配对令牌。';});
      };
      find('[data-save-google-desktop]').onclick=event=>action(event.currentTarget,find('#zotero-google-msg'),async()=>{
        const secret=find('#zotero-google-secret');
        await rpc('CR_ZOTERO_GOOGLE_CONFIG',{clientId:find('#zotero-google-id').value.trim(),clientSecret:secret.value.trim()});
        secret.value='';return 'Google 桌面端配置已保存。';
      });
    }else{
      const input=find('#local-sync-token'),toggle=find('[data-toggle-token]'),endpoint=find('#local-sync-endpoint');
      function reveal(show){input.type=show?'text':'password';toggle.innerHTML=icon(show?'eye-off':'eye');toggle.setAttribute('aria-label',show?'隐藏配对令牌':'显示配对令牌');}
      toggle.onclick=()=>reveal(input.type==='password');
      find('[data-local-connect]').onclick=event=>action(event.currentTarget,msg,async()=>{
        const token=input.value.trim(),address=endpoint.value.trim();
        if(!token&&address!==endpoint.defaultValue)throw new Error('地址已变更，请重新填写配对令牌。');
        const result=await rpc('CR_LOCAL_SYNC_CONFIGURE',{enabled:true,endpoint:address,...(token?{token}:{})});
        input.value='';reveal(false);
        return result.status==='synced'?'已与本机 Zotero 完成同步。':'';
      });
      find('[data-local-disconnect]').onclick=event=>action(event.currentTarget,msg,async()=>{await rpc('CR_LOCAL_SYNC_DISCONNECT');input.value='';reveal(false);});
    }
  }
  onPlatformMessage(message=>{if(message.type==='CR_CLOUD_CHANGED')void refresh();});void refresh();return refresh;
}

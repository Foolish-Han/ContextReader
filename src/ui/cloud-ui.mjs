import {rpc,copyText} from './client.mjs';
import {escapeHtml as e} from '../shared/core.mjs';
import {icon} from './icons.mjs';
import {onPlatformMessage,runtimeDiagnostics,isZoteroUi} from './platform.mjs';

const labels={'not-configured':'应用配置缺失',disconnected:'尚未连接',syncing:'正在同步',synced:'已同步至 Google Drive',pending:'正在等待自动同步',error:'同步未完成','needs-auth':'需要重新授权','account-mismatch':'Google 账号不一致'};
const localLabels={disconnected:'未连接',pending:'等待同步',synced:'已与本机 Zotero 同步',error:'连接未完成'};

export function mountCloudStatus(root,{compact=false}={}){
 let busy=false,revision=0,lastHtml='',initialized=false;
 const zotero=isZoteroUi();
 const diag=runtimeDiagnostics();

 async function refresh(){const version=++revision;try{
  const [state,localState,zoteroState]=await Promise.all([
   rpc('CR_CLOUD_STATE'),
   compact||zotero?Promise.resolve(null):rpc('CR_LOCAL_SYNC_STATE').catch(()=>null),
   zotero?rpc('CR_ZOTERO_STATE').catch(()=>null):Promise.resolve(null),
  ]);
  if(version!==revision)return;
  const zoteroUnconfigured=zotero&&!state.configured;
  const label=zoteroUnconfigured?'未配置 Google 云端':(state.pending&&state.status==='synced'?labels.pending:labels[state.status]||'等待同步');
  const connected=state.enabled&&!['needs-auth','account-mismatch'].includes(state.status),healthy=state.status==='synced'&&!state.pending;
  const timestamp=state.lastSyncAt?new Intl.DateTimeFormat('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(state.lastSyncAt)):'';
  const dot=`<span class="status-dot ${healthy?'is-connected':state.enabled?'is-pending':''}" aria-hidden="true"></span>`;
  let html;
  if(compact){
   if(zoteroUnconfigured){
    const localReady=!!zoteroState?.syncServerActive;
    html=`<span class="cloud-rail-status" role="status"><span class="status-dot ${localReady?'is-connected':''}" aria-hidden="true"></span><span>${localReady?'本机联动已就绪':'仅保存在本机'}</span></span><a href="options.html#cloud">同步设置</a><span class="cloud-action-error" role="alert"></span>`;
   }else{
    html=`<span class="cloud-rail-status" role="status">${dot}<span>${state.enabled&&healthy?'自动同步已开启':e(label)}</span></span>${!connected?'<button type="button" class="text-button" data-cloud-connect '+(busy?'disabled':'')+'>连接 Google Drive</button>':''}<a href="options.html#cloud">同步设置</a><span class="cloud-action-error" role="alert"></span>`;
   }
  }else{
   const localSyncHtml=zotero&&zoteroState?`<details class="connection-guide" data-cloud-details="local-sync"><summary><span>本机 Chrome 扩展联动同步</span><span class="summary-status"><span class="status-dot ${zoteroState.syncServerActive?'is-connected':''}" aria-hidden="true"></span>${zoteroState.syncServerActive?'已就绪':'等待端口'}</span>${icon('chevron')}</summary>
<p>无需 Google 账号即可与同机 Chrome 扩展实时共享词库（仅经由 <code>127.0.0.1</code> 交换知识库，不传输任何凭据或密钥）。</p>
<p>本机同步地址：<code>${e(zoteroState.syncEndpoint||'http://127.0.0.1:23119')}</code>${zoteroState.syncServerActive?'（已就绪）':'（等待本机端口）'}</p>
<div class="action-row"><code id="zotero-pair-token" class="pair-token">${e(zoteroState.syncToken||'')}</code><button type="button" class="small-button" data-copy-token>${icon('copy')}复制配对令牌</button><button type="button" class="text-button" data-rotate-token>重新生成</button></div>
<p class="micro-copy">在 Chrome 扩展「设置 → 云端同步 → 本机 Zotero 联动同步」粘贴此令牌即可双向同步。</p>
</details>
<details class="connection-guide" data-cloud-details="google-desktop"><summary>Google 桌面端应用配置（同项目共享词库）${icon('chevron')}</summary>
<p>在与 Chrome 扩展相同的 Google Cloud 项目下创建 <strong>Desktop app</strong> OAuth 客户端，填写后两端的 <code>appDataFolder</code> 自动互通。</p>
<label class="field">Desktop Client ID<input id="zotero-google-id" value="${e(zoteroState.googleClientId||'')}" placeholder="xxxxx.apps.googleusercontent.com" spellcheck="false" autocomplete="off"></label>
<label class="field">Desktop Client Secret<input id="zotero-google-secret" type="password" placeholder="${zoteroState.hasGoogleSecret?'已保存，留空保持不变':'填写 Google Desktop Client Secret'}" autocomplete="off"></label>
<div class="action-row"><button type="button" class="small-button" data-save-google-desktop>保存 Google 配置</button></div>
<p class="micro-copy" id="zotero-google-msg" role="status"></p>
</details>`:(!zotero&&localState?`<details class="connection-guide" data-cloud-details="local-sync"><summary><span>本机 Zotero 联动同步</span><span class="summary-status"><span class="status-dot ${localState.status==='synced'?'is-connected':localState.enabled?'is-pending':''}" aria-hidden="true"></span>${e(localLabels[localState.status]||localState.status)}</span>${icon('chevron')}</summary>
<p>与同机运行的 Zotero 插件直接同步词库，状态：<strong>${e(localLabels[localState.status]||localState.status)}</strong>${localState.lastSyncAt?'（'+e(new Intl.DateTimeFormat('zh-CN',{month:'short',day:'numeric',hour:'2-digit',minute:'2-digit'}).format(new Date(localState.lastSyncAt)))+'）':''}。</p>
${localState.error?`<p class="cloud-error" role="alert">${e(localState.error)}</p>`:''}
<label class="field">本机 Zotero 地址<input id="local-sync-endpoint" value="${e(localState.endpoint||'http://127.0.0.1:23119')}" spellcheck="false"></label>
<label class="field">配对令牌<input id="local-sync-token" type="password" placeholder="${localState.hasToken?'已保存，留空保持不变':'从 Zotero 设置页复制配对令牌'}" autocomplete="off"></label>
<div class="action-row"><button type="button" class="small-button" data-local-connect>${localState.enabled?'保存并立即同步':'连接并同步'}</button>${localState.enabled?'<button type="button" class="text-button" data-local-disconnect>断开联动</button>':''}</div>
<p class="micro-copy" id="local-sync-msg" role="status"></p>
</details>`:'');

   html=`<div class="cloud-heading"><h2>云端同步</h2><span class="cloud-state" role="status">${dot}${e(label)}</span></div>
${state.enabled?`<div class="cloud-account-row"><span class="account-symbol">${icon(healthy?'cloud-check':'cloud')}</span><div><p class="cloud-account">${e(state.account?.email||state.account?.name||'Google Drive')}</p><p class="micro-copy">${timestamp?'上次同步 '+e(timestamp):'等待首次同步'}</p></div></div><p class="cloud-auto-label">${icon(connected?'check':'cloud-off')}${connected?'自动同步已开启':'自动同步已暂停'}</p>`:`<p class="cloud-description">${zoteroUnconfigured?'可直接使用下方「本机 Chrome 扩展联动同步」与同机浏览器共享词库；若需多设备云端同步，可在下方填入 Google 桌面端配置后连接 Google Drive。':'连接 Google Drive，在 Chrome 与 Zotero 等设备间自动同步知识库。离线时仍可查阅和收录。'}</p>`}
${!state.configured&&!zotero?'<p class="cloud-error" role="alert">此安装包缺少应用配置，请更新扩展。无需自行创建 Google 开发者项目。</p>':''}
${state.error?`<p class="cloud-error" role="alert">${e(state.error)}</p>`:''}
${zoteroUnconfigured?'':`<div class="action-row">${!connected?'<button type="button" class="button primary" data-cloud-connect '+(busy?'disabled':'')+'>连接 Google Drive</button>':'<button type="button" class="text-button" data-cloud-sync '+(busy||state.status==='syncing'?'disabled':'')+'>'+icon('refresh')+'立即同步</button>'}${state.enabled?'<button type="button" class="text-button" data-cloud-disconnect '+(busy?'disabled':'')+'>断开连接</button>':''}</div>`}
<p class="cloud-action-error error" role="alert"></p>
${localSyncHtml}
<details class="connection-guide" data-cloud-details="sync"><summary>同步内容与频率${icon('chevron')}</summary><p>新增、修订和删除后自动同步；运行期间每分钟检查云端，启动时恢复检查。断网后保留本机改动，连接恢复后自动重试。</p><p>同步包括表达、英美音标、学习资料和语境历史。API Key、ChatGPT 凭据、站点偏好和生成队列仅留在本机。</p></details>
<details class="connection-guide cloud-diagnostics" data-cloud-details="diagnostics"><summary>连接诊断${icon('chevron')}</summary><p>平台：${e(diag.platform==='zotero'?'Zotero 插件':'Chrome 扩展')}<br>版本：${e(diag.version)}<br>标识：<code>${e(diag.id)}</code><br>应用 Client ID：<code>${e(state.clientId||'未配置')}</code></p><p>更新后请重新加载，并刷新本页。</p></details>`;
  }
  if(html===lastHtml)return;lastHtml=html;
  const open=initialized?[...root.querySelectorAll('details[open]')].map(el=>el.dataset.cloudDetails):(zoteroUnconfigured?['local-sync']:[]);
  initialized=true;
  root.innerHTML=html;root.querySelectorAll('details').forEach(el=>{el.open=open.includes(el.dataset.cloudDetails);});
  root.querySelector('[data-cloud-connect]')?.addEventListener('click',event=>action('CR_CLOUD_CONNECT',event.currentTarget));
  root.querySelector('[data-cloud-sync]')?.addEventListener('click',event=>action('CR_CLOUD_SYNC',event.currentTarget));
  root.querySelector('[data-cloud-disconnect]')?.addEventListener('click',event=>action('CR_CLOUD_DISCONNECT',event.currentTarget));
  root.querySelector('[data-copy-token]')?.addEventListener('click',event=>{
   const token=root.querySelector('#zotero-pair-token')?.textContent||'';
   if(token)void copyText(token,event.currentTarget);
  });
  root.querySelector('[data-rotate-token]')?.addEventListener('click',async()=>{
   try{await rpc('CR_ZOTERO_ROTATE_TOKEN');lastHtml='';await refresh();}catch(error){const n=root.querySelector('.cloud-action-error');if(n)n.textContent=error.message;}
  });
  root.querySelector('[data-save-google-desktop]')?.addEventListener('click',async()=>{
   const msg=root.querySelector('#zotero-google-msg');
   try{
    await rpc('CR_ZOTERO_GOOGLE_CONFIG',{
     clientId:root.querySelector('#zotero-google-id')?.value?.trim()||'',
     clientSecret:root.querySelector('#zotero-google-secret')?.value?.trim()||'',
    });
    lastHtml='';await refresh();
    const next=root.querySelector('#zotero-google-msg');if(next)next.textContent='Google 桌面端配置已保存。';
   }catch(error){if(msg)msg.textContent=error.message;}
  });
  root.querySelector('[data-local-connect]')?.addEventListener('click',async event=>{
   const button=event.currentTarget,msg=root.querySelector('#local-sync-msg');
   button.disabled=true;
   try{
    const endpoint=root.querySelector('#local-sync-endpoint')?.value?.trim();
    const token=root.querySelector('#local-sync-token')?.value?.trim();
    await rpc('CR_LOCAL_SYNC_CONFIGURE',{enabled:true,endpoint,...(token?{token}:{})});
    lastHtml='';await refresh();
    const next=root.querySelector('#local-sync-msg');if(next)next.textContent='已与本机 Zotero 完成同步。';
   }catch(error){if(msg)msg.textContent=error.message;}
   finally{button.disabled=false;}
  });
  root.querySelector('[data-local-disconnect]')?.addEventListener('click',async()=>{
   try{await rpc('CR_LOCAL_SYNC_DISCONNECT');lastHtml='';await refresh();}catch{}
  });
 }catch(error){if(version===revision){lastHtml='';root.innerHTML=`<p class="micro-copy" role="alert">同步状态暂不可用：${e(error.message)}</p>`;}}}
 async function action(type,button){if(busy)return;busy=true;button.disabled=true;const previous=root.querySelector('.cloud-action-error');if(previous)previous.textContent='';try{await rpc(type);}catch(error){const node=root.querySelector('.cloud-action-error');if(node)node.textContent=error.message;}finally{busy=false;lastHtml='';const node=root.querySelector('.cloud-action-error'),error=node?.textContent;await refresh();if(error){const next=root.querySelector('.cloud-action-error');if(next)next.textContent=error;}}}
 onPlatformMessage(message=>{if(message.type==='CR_CLOUD_CHANGED')void refresh();});void refresh();return refresh;
}

import {$,rpc,brand,copyText} from './client.mjs';
import {icon} from './icons.mjs';
import {appearanceReady,themeButton} from './appearance.mjs';
import {escapeHtml as e} from '../shared/core.mjs';
import {initLocale,translator,localizeError} from './locale.mjs';

const t=translator({
  backSync:['返回同步设置','Back to sync settings'],
  setup:['Google Drive 接入说明','Set up Google Drive'],
  skip:['普通用户无需执行本页步骤。','Not publishing the extension? Skip these steps.'],
  builtIn:['发行包内置应用标识，直接在',' The release includes a client ID. Open '],
  syncSettings:['同步设置','Sync settings'],
  signIn:['连接自己的 Google 账号即可。',' and connect your Google account.'],
  publishers:['发布者配置','For publishers'],
  inConsole:['在','In the'],
  project:['创建或选择项目，启用 Google Drive API。配置 Google Auth Platform 应用名称、支持邮箱和受众。个人测试选择 External / Testing，并将自己的邮箱加入 Test users。','create or select a project and enable the Google Drive API. In Google Auth Platform, set the app name, support email, and audience. For personal testing, choose External, keep the publishing status set to Testing, and add your email to Test users.'],
  scope:['在 Data Access 添加以下权限，只访问应用自己的隐藏数据区。','Under Data Access, add this scope. It grants access only to the app’s hidden data folder.'],
  createClient:['在 Clients 创建 Chrome Extension 类型的 OAuth 客户端。开发版 Item ID 为','Under Clients, create an OAuth client of type Chrome Extension. For development builds, use the item ID'],
  verify:['，按控制台提示验证所有权。复制以','. Follow the prompts to verify ownership. Copy the public client ID ending in'],
  noSecret:['结尾的公开 Client ID，无需 Client Secret。','(no client secret required).'],
  command:['将下方 CLIENT_ID 替换为公开应用标识，在项目目录运行。用','Replace CLIENT_ID with your public client ID and run this command from the project directory. Use'],
  directory:['指定其他已加载副本的 dist 目录。','to specify the dist directory of another loaded copy.'],
  reload:['在 Chrome 扩展管理页重新加载语境，返回同步设置，连接 Google Drive。确认同步完成后，再用同一账号连接其他设备。Chrome for Testing 可能不支持完整的 Google 登录。','Reload Context Reader on Chrome’s Extensions page, then connect Google Drive in Sync settings. Wait for sync to finish before connecting other devices with the same account. Chrome for Testing may not fully support Google sign-in.'],
  syncScope:['同步范围','What syncs'],
  merge:['设备间按字段版本合并知识库，保留不同语境，人工释义优先。离线时保留本机修改，连接恢复后重试。断开连接不会删除云端数据。','Context Reader merges your library across devices using the latest version of each field. It keeps distinct contexts and gives your own definitions priority. Offline edits stay on this device and sync when you’re back online. Disconnecting won’t delete data from Drive.'],
  privacy:['应用数据区不会出现在普通 Drive 文件列表中。密钥、登录凭据、站点偏好和生成队列只留在本机。','The app data folder doesn’t appear in your Drive file list. API keys, sign-in credentials, site preferences, and queued tasks stay on this device.'],
  chromeDocs:['Chrome OAuth 配置','Chrome OAuth setup'],
  driveDocs:['Drive 应用数据区','Drive app data folder'],
  loading:['正在读取授权结果','Checking sign-in status…'],
  backSettings:['返回语境设置','Back to settings'],
  reauthorize:['前往设置重新授权','Review access in settings'],
  closeTab:['关闭标签页','Close tab'],
  product:['语境 Context Reader','Context Reader'],
  direct:['本机直连','Direct connection from this device'],
  closeNote:['若浏览器限制自动关闭，请按 ⌘W 或 Ctrl+W 关闭标签页。','If this tab stays open, press ⌘W or Ctrl+W to close it.'],
  unavailable:['无法读取授权状态，请返回设置查看连接。','Couldn’t read the sign-in status. Check your connection in settings.'],
  idle:['没有近期授权记录','No recent sign-in attempts'],
  checkSettings:['请返回设置查看当前连接。','Check your current connection in settings.'],
  confirming:['正在确认 {label} 授权','Verifying {label} access…'],
  waiting:['正在完成安全校验，请稍候。','Finishing security checks…'],
  stillWaiting:['校验仍在进行，请返回设置查看进度，无需重复登录。','Verification is still in progress. Check settings for updates. You don’t need to sign in again.'],
  connected:['{label} 已连接','{label} connected'],
  noSharing:['已完成登录，但尚未允许使用订阅额度','Signed in without subscription access'],
  routerHint:['请在设置中选模型，在 OpenRouter 管理密钥。','Choose a model in settings. Manage your API key in OpenRouter.'],
  credentials:['登录凭据仅在本机加密保存。','Your credentials are encrypted and stored only on this device.'],
  sharingHint:['请返回设置，重新授权订阅调用。','Return to settings to grant access to your subscription.'],
  apiAccess:['已取得此设备的 API 访问权限','API access granted for this device'],
  identity:['身份读取，仅用于识别当前账号','Profile access to identify your account'],
  subscription:['订阅调用，仅在主动请求解释或学习资料时使用','Subscription access only when you request an explanation or study notes'],
  canceled:['已取消本次登录','Sign-in canceled'],
  unchanged:['未修改现有连接配置。','Your connection settings haven’t changed.'],
  providerFailed:['{label} 授权未完成','Couldn’t authorize {label}'],
  failed:['授权未完成','Authorization failed'],
});

// Keep the receipt and its navigation usable even if the extension worker is offline.
const [reading]=await Promise.all([rpc('CR_READING_LOCALE').catch(()=>({uiLocale:'zh-CN'})),appearanceReady]);
const setup=$('.google-setup');
initLocale(setup?'setup':'oauth',reading);
for(const node of document.querySelectorAll('[data-text]'))node.textContent=t(node.dataset.text);
if(setup){
  $('.app-header .wordmark').outerHTML=brand();
  $('.app-header nav').insertAdjacentHTML('beforeend',themeButton());
  for(const button of document.querySelectorAll('.command-bar button')){
    button.innerHTML=icon('copy')+t('copy');
    button.onclick=()=>copyText(button.previousElementSibling.textContent,button);
  }
}else{
  $('footer').prepend(t('product')+' ');
  const close=()=>{
    window.close();
    $('#close-note').textContent=t('closeNote');
  };
  $('#close-tab').onclick=close;
  $('#return-settings').onclick=async()=>{
    const url=chrome.runtime.getURL('options.html');
    const existing=(await chrome.tabs.query({})).find(tab=>tab.url?.split(/[?#]/)[0]===url);
    if(!existing){location.replace(url);return;}
    try{
      await chrome.tabs.update(existing.id,{active:true});
      await chrome.windows.update(existing.windowId,{focused:true});
      close();
    }catch{location.replace(url);}
  };
  const started=performance.now();
  let previous='';
  async function refresh(){
    let result;
    try{result=await rpc('CR_OAUTH_LAST_RESULT');}
    catch{result={status:'error',errorMessage:t('unavailable')};}
    const {status,sharing,email,label,errorMessage}=result,router=result.provider==='openrouter';
    const waiting=status==='pending'&&performance.now()-started<15000;
    if(waiting)setTimeout(refresh,500);
    const key=JSON.stringify([result,waiting]);
    if(key===previous)return;
    previous=key;
    let kind='idle',symbol='shield',title=t('idle'),detail=t('checkSettings'),permissions=[];
    if(status==='pending'){
      kind='waiting';symbol='refresh';title=t('confirming',{label});
      detail=t(waiting?'waiting':'stillWaiting');
    }else if(status==='complete'){
      kind=sharing?'success':'warning';symbol=sharing?'check':'alert';
      title=sharing?t('connected',{label}):t('noSharing');
      detail=t(router?'routerHint':sharing?'credentials':'sharingHint');
      permissions=router?['apiAccess']:sharing?['identity','subscription']:['identity'];
    }else if(status==='cancelled'){
      kind='cancelled';symbol='close';title=t('canceled');detail=t('unchanged');
    }else if(status==='error'){
      kind='failed';symbol='close';title=label?t('providerFailed',{label}):t('failed');detail=localizeError(errorMessage);
    }
    $('#return-settings').textContent=t(kind==='warning'?'reauthorize':'backSettings');
    $('#receipt').dataset.state=kind;
    $('#receipt').innerHTML=`<div class="receipt-link"><img src="icons/icon-48.png" width="36" height="36" alt="${e(t('brand'))}"><span class="receipt-symbol">${icon(symbol)}</span>
      <span class="provider-mark">${router?icon('plug'):label?'<img src="icons/chatgpt.svg" alt="ChatGPT" width="21" height="21">':icon('shield')}</span></div>
      <h1 id="receipt-title">${e(title)}</h1>${email?`<p class="account-identity">${e(email)}</p>`:''}
      ${permissions.length?`<ul>${permissions.map(key=>`<li>${icon('check')}${e(t(key))}</li>`).join('')}</ul>`:''}<p class="micro-copy">${e(detail)}</p>`;
  }
  await refresh();
}

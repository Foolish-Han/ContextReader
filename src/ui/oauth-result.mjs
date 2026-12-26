import {$,rpc,brand,copyText} from './client.mjs';
import {icon} from './icons.mjs';
import {appearanceReady,themeButton} from './appearance.mjs';
import {escapeHtml as e} from '../shared/core.mjs';

await appearanceReady;
if($('.google-setup')){
  $('.app-header .wordmark').outerHTML=brand();
  $('.app-header nav').insertAdjacentHTML('beforeend',themeButton());
  for(const button of document.querySelectorAll('.command-bar button')){
    button.innerHTML=icon('copy')+'复制';
    button.onclick=()=>copyText(button.previousElementSibling.textContent,button);
  }
}else{
  const close=()=>{
    window.close();
    $('#close-note').textContent='若浏览器限制自动关闭，请按 ⌘W 或 Ctrl+W 关闭标签页。';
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
    catch{result={status:'error',errorMessage:'无法读取授权状态，请返回设置查看连接。'};}
    const {status,sharing,email,label,errorMessage}=result,router=result.provider==='openrouter';
    const waiting=status==='pending'&&performance.now()-started<15000;
    if(waiting)setTimeout(refresh,500);
    const key=JSON.stringify([result,waiting]);
    if(key===previous)return;
    previous=key;
    let kind='idle',symbol='shield',title='没有近期授权记录',detail='请返回设置查看当前连接。',permissions=[];
    if(status==='pending'){
      kind='waiting';symbol='refresh';title=`正在确认 ${label} 授权`;
      detail=waiting?'正在完成安全校验，请稍候。':'校验仍在进行，请返回设置查看进度，无需重复登录。';
    }else if(status==='complete'){
      kind=sharing?'success':'warning';symbol=sharing?'check':'alert';
      title=sharing?`${label} 已连接`:'已完成登录，但尚未允许使用订阅额度';
      detail=router?'请在设置中选模型，在 OpenRouter 管理密钥。':sharing?'登录凭据仅在本机加密保存。':'请返回设置，重新授权订阅调用。';
      permissions=router?['已取得此设备的 API 访问权限']:['身份读取，仅用于识别当前账号',...(sharing?['订阅调用，仅在主动请求解释或学习资料时使用']:[])];
    }else if(status==='cancelled'){
      kind='cancelled';symbol='close';title='已取消本次登录';detail='未修改现有连接配置。';
    }else if(status==='error'){
      kind='failed';symbol='close';title=label?`${label} 授权未完成`:'授权未完成';detail=errorMessage;
    }
    $('#return-settings').textContent=kind==='warning'?'前往设置重新授权':'返回语境设置';
    $('#receipt').dataset.state=kind;
    $('#receipt').innerHTML=`<div class="receipt-link"><img src="icons/icon-48.png" width="36" height="36" alt="语境"><span class="receipt-symbol">${icon(symbol)}</span>
      <span class="provider-mark">${router?icon('plug'):label?'<img src="icons/chatgpt.svg" alt="ChatGPT" width="21" height="21">':icon('shield')}</span></div>
      <h1>${e(title)}</h1>${email?`<p class="account-identity">${e(email)}</p>`:''}
      ${permissions.length?`<ul>${permissions.map(text=>`<li>${icon('check')}${text}</li>`).join('')}</ul>`:''}<p class="micro-copy">${e(detail)}</p>`;
  }
  await refresh();
}

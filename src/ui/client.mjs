import { bookIcon } from './components.mjs';
import {icon} from './icons.mjs';
let port;const pending=new Map();
const disconnected=()=>Object.assign(new Error('扩展连接已中断，请重试。'),{code:'disconnected'});
function connect(){if(port)return port;port=chrome.runtime.connect({name:'cr-rpc'});port.onMessage.addListener(message=>{const job=pending.get(message.id);if(!job)return;if(message.progress){job.progress?.(message.progress);return;}pending.delete(message.id);clearInterval(job.keepalive);message.ok?job.resolve(message.data):job.reject(new Error(message.error||'操作未完成。'));});port.onDisconnect.addListener(()=>{port=null;for(const job of pending.values()){clearInterval(job.keepalive);job.reject(disconnected());}pending.clear();});return port;}
function request(type,payload,progress){return new Promise((resolve,reject)=>{const id=crypto.randomUUID();const current=connect();const keepalive=setInterval(()=>{try{current.postMessage({type:'ping'});}catch{}},10000);pending.set(id,{resolve,reject,progress,keepalive});try{current.postMessage({id,type,payload});}catch{pending.delete(id);clearInterval(keepalive);port=null;reject(disconnected());}});}
const reconnectReads=new Set(['CR_CARD_LOAD','CR_GET_PASSAGE','CR_GET_ENTRY','CR_GET_SETTINGS','CR_SNAPSHOT','CR_TASK_GET','CR_TASK_LOOKUP','CR_TASK_LIST','CR_SITE_STATE','CR_OAUTH_STATE','CR_CLOUD_STATE']);
export async function rpc(type,payload={},progress){try{return await request(type,payload,progress);}catch(error){if(error.code!=='disconnected'||!reconnectReads.has(type))throw error;await new Promise(r=>setTimeout(r,50));return request(type,payload,progress);}}
export const $=selector=>document.querySelector(selector);
export function announce(text){const node=$('#live-status');if(node)node.textContent=node.textContent===text?text+'\u00a0':text;}
export function flash(text,error=false){const node=$('#status');if(node){node.textContent=text;node.className=error?'status error':'status';node.setAttribute('role',error?'alert':'status');}}
export function brand(){return `<a class="wordmark" href="library.html" target="_blank" rel="noopener"><span class="brand-mark">${bookIcon}</span><span>语境</span><span class="brand-name">Context Reader</span></a>`;}
export function wireTabs(root,onSelect){const tabs=[...root.querySelectorAll('[data-tab]')];tabs.forEach((button,i)=>{button.id='entry-tab-'+button.dataset.tab;button.tabIndex=button.getAttribute('aria-selected')==='true'?0:-1;button.setAttribute('aria-controls','entry-panel');button.addEventListener('click',()=>onSelect(button.dataset.tab));button.addEventListener('keydown',event=>{const keys=['ArrowLeft','ArrowRight','Home','End'];if(!keys.includes(event.key))return;event.preventDefault();const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(i+(event.key==='ArrowRight'?1:-1)+tabs.length)%tabs.length;const name=tabs[next].dataset.tab;onSelect(name);root.querySelector('[data-tab="'+name+'"]')?.focus();});});}

let speaking;
export function speakExpression(text,lang,button){
 const synthesis=window.speechSynthesis;
 if(!synthesis||typeof window.SpeechSynthesisUtterance!=='function'){announce('此浏览器无法播放发音。');return;}
 speaking?.finish();
 try{
  synthesis.cancel();
  const utterance=new SpeechSynthesisUtterance(text);
  utterance.lang=lang;
  const matching=synthesis.getVoices().filter(voice=>voice.lang.toLowerCase()===lang.toLowerCase());
  const voice=matching.find(voice=>voice.localService)||matching[0];
  if(voice)utterance.voice=voice;
  const active={utterance,finish(){
   if(speaking!==active)return;
   button.classList.remove('is-speaking');speaking=null;
  }};
  speaking=active;button.classList.add('is-speaking');
  utterance.onend=active.finish;
  utterance.onerror=()=>{
   if(speaking!==active)return;
   active.finish();announce('此设备没有可播放的发音。');
  };
  synthesis.speak(utterance);
 }catch{speaking?.finish();announce('此浏览器无法播放发音。');}
}

function copySelection(text){
 const active=document.activeElement,selection=getSelection();
 const ranges=selection?Array.from({length:selection.rangeCount},(_,i)=>selection.getRangeAt(i).cloneRange()):[];
 const field=document.createElement('textarea');
 field.value=text;field.readOnly=true;field.className='clipboard-field';
 document.body.append(field);
 try{field.select();return document.execCommand('copy');}
 catch{return false;}
 finally{
  field.remove();active?.focus({preventScroll:true});
  if(ranges.length){selection.removeAllRanges();for(const range of ranges)selection.addRange(range);}
 }
}
const copyTimers=new WeakMap();
export async function copyText(text,button){
 let copied=false;
 // Embedded reading cards can be on HTTP sites or outside the frame's
 // clipboard-write policy. Keep the user-initiated selection fallback.
 if(navigator.clipboard?.writeText&&document.featurePolicy?.allowsFeature('clipboard-write')!==false){
  try{await navigator.clipboard.writeText(text);copied=true;}catch{}
 }
 if(!copied)copied=copySelection(text);
 clearTimeout(copyTimers.get(button));
 button.toggleAttribute('data-copy-failed',!copied);
 if(copied)button.dataset.copied='true';else delete button.dataset.copied;
 button.innerHTML=icon(copied?'check':'alert');
 announce(copied?'已复制':'没有复制成功，请选中文字后复制。');
 copyTimers.set(button,setTimeout(()=>{
  delete button.dataset.copied;delete button.dataset.copyFailed;
  button.innerHTML=icon('copy');
 },1400));
}

export function wireReadingTools(root){
 root.addEventListener('click',event=>{
  const button=event.target.closest('button[data-speak],button[data-copy]');
  if(!button)return;
  if(button.hasAttribute('data-speak'))speakExpression(button.dataset.speak,button.dataset.lang,button);
  else void copyText(button.dataset.copy,button);
 });
}

export function rememberDisclosures(root,states){
 for(const detail of root.querySelectorAll('details[data-disclosure]'))states.set(detail.dataset.disclosure,detail.open);
}
export function restoreDisclosures(root,states){
 for(const detail of root.querySelectorAll('details[data-disclosure]')){
  if(states.has(detail.dataset.disclosure))detail.open=states.get(detail.dataset.disclosure);
 }
}

export function candidateCollection({render,refresh,reportError}){
 const states=new Map(),key=(snippet,index)=>JSON.stringify([snippet.id,index,snippet.candidates[index]?.canonical]);
 return {
  state:(snippet,index)=>states.get(key(snippet,index)),
  async save(snippet,index){
   if(!snippet?.candidates?.[index])return;
   const id=key(snippet,index);
   if(states.has(id))return;
   states.set(id,'pending');render();
   try{
    await rpc('CR_SAVE_CANDIDATE',{snippetId:snippet.id,index});
    announce('已收录这一个表达。');
    if(refresh)await refresh();else states.set(id,'saved');
   }catch(error){reportError(error.message);}
   finally{if(states.get(id)==='pending')states.delete(id);render();}
  },
 };
}

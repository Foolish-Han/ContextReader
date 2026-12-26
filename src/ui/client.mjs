import { bookIcon } from './components.mjs';
import {icon} from './icons.mjs';
import {selectSpeechVoice,speechRateFor} from '../shared/speech.mjs';
import {platformRpc,isZoteroUi} from './platform.mjs';
import {ui,translator,localizeError} from './locale.mjs';
const t=translator({
 unsupported:['此浏览器无法播放发音。','This browser doesn’t support speech playback.'],
 unavailable:['此设备没有可播放的发音。','No {language} voice is available on this device.'],
 copied:['已复制','Copied'],failed:['复制失败','Copy failed'],selectToCopy:['没有复制成功，请选中文字后复制。','Select the text and copy it manually.'],
 saved:['已收录这一个表达。','Expression saved.'],
});
export async function rpc(type,payload={},progress){
 try{return await platformRpc(type,payload,progress);}
 catch(error){error.message=localizeError(error.message);throw error;}
}
export function wireAppNavigation(root=document){
  if(!isZoteroUi())return;
  root.addEventListener('click',event=>{
    if(event.defaultPrevented)return;
    const link=event.target.closest('a[href]');
    if(!link)return;
    const href=link.getAttribute('href')||'';
    if(href==='library.html'||href.startsWith('library.html?')){
      event.preventDefault();
      const params=new URL(href,location.href).searchParams;
      void rpc('CR_OPEN_LIBRARY',{view:params.get('view')||'',id:params.get('entry')||'',taskId:params.get('task')||''}).catch(()=>{});
    }else if(href==='options.html'||href.startsWith('options.html#')){
      event.preventDefault();
      const hash=href.includes('#')?href.slice(href.indexOf('#')+1):'';
      void rpc('CR_OPEN_SETTINGS',{hash}).catch(()=>{});
    }else if(/^https?:\/\//i.test(href)){
      event.preventDefault();
      void rpc('CR_OPEN_SOURCE',{url:href}).catch(error=>announce(error.message));
    }
  });
}
export const $=selector=>document.querySelector(selector);
export function announce(text){const node=$('#live-status');if(node)node.textContent=node.textContent===text?text+'\u00a0':text;}
export function flash(text,error=false){const node=$('#status');if(node){node.textContent=text;node.className=error?'status error':'status';node.setAttribute('role',error?'alert':'status');}}
export function brand(){return `<a class="wordmark" href="library.html" target="_blank" rel="noopener"><span class="brand-mark">${bookIcon}</span><span class="brand-title">${t('brand')}</span><span class="brand-name"${ui.locale==='en'?' hidden':''}>Context Reader</span></a>`;}
export function wireTabs(root,onSelect){
 const tabs=[...root.querySelectorAll('[role="tab"]')];
 tabs.forEach((button,i)=>{
  button.id||='entry-tab-'+button.dataset.tab;button.tabIndex=button.getAttribute('aria-selected')==='true'?0:-1;
  if(!button.hasAttribute('aria-controls'))button.setAttribute('aria-controls','entry-panel');
  button.addEventListener('click',()=>onSelect(button.dataset.tab));
  button.addEventListener('keydown',event=>{
   const vertical=button.parentElement.getAttribute('aria-orientation')==='vertical';
   const back=vertical?'ArrowUp':'ArrowLeft',forward=vertical?'ArrowDown':'ArrowRight';
   if(event.isComposing||event.keyCode===229||event.altKey||event.metaKey||event.ctrlKey||![back,forward,'Home','End'].includes(event.key))return;
   event.preventDefault();
   const next=event.key==='Home'?0:event.key==='End'?tabs.length-1:(i+(event.key===forward?1:-1)+tabs.length)%tabs.length;
   if(tabs[next].disabled)return;
   const name=tabs[next].dataset.tab;onSelect(name);root.querySelector('[data-tab="'+name+'"]')?.focus();
  });
 });
}

function waitForSpeechVoices(synthesis,signal){
 return new Promise(resolve=>{
  const finish=voices=>{
   clearTimeout(timer);
   synthesis.removeEventListener('voiceschanged',onChange);
   signal.removeEventListener('abort',onAbort);
   resolve(voices);
  };
  const onChange=()=>{const voices=synthesis.getVoices();if(voices.length)finish(voices);};
  const onAbort=()=>finish([]);
  const timer=setTimeout(()=>finish(synthesis.getVoices()),220);
  synthesis.addEventListener('voiceschanged',onChange);
  signal.addEventListener('abort',onAbort,{once:true});
 });
}
function playUtterance(synthesis,utterance,signal){
 return new Promise(resolve=>{
  const finish=played=>{
   clearTimeout(watchdog);
   signal.removeEventListener('abort',onAbort);
   utterance.onstart=utterance.onend=utterance.onerror=null;
   resolve(played);
  };
  const onAbort=()=>finish(false);
  const watchdog=utterance.voice&&!utterance.voice.localService?setTimeout(()=>finish(false),1200):undefined;
  utterance.onstart=()=>clearTimeout(watchdog);
  utterance.onend=()=>finish(true);
  utterance.onerror=()=>finish(false);
  signal.addEventListener('abort',onAbort,{once:true});
  try{synthesis.speak(utterance);}catch{finish(false);}
 });
}

let speaking;
function setSpeaking(button,active){
 button.classList.toggle('is-speaking',active);
 button.setAttribute('aria-pressed',String(active));
}
export async function speakExpression(text,lang,button){
 const {speechSynthesis:synthesis,SpeechSynthesisUtterance:Utterance}=window;
 const unavailable=()=>announce(t('unavailable',{language:ui.languageName(lang.split('-')[0])}));
 if(!synthesis||typeof Utterance!=='function'){announce(t('unsupported'));return;}
 const previous=speaking;
 if(previous){
  previous.controller.abort();
  setSpeaking(previous.button,false);
  speaking=null;
 }
 try{synthesis.cancel();}catch{announce(t('unsupported'));return;}
 if(previous?.button===button)return;

 const controller=new AbortController(),{signal}=controller,active=speaking={button,controller};
 setSpeaking(button,true);
 const play=voice=>{
  const utterance=new Utterance(text);
  utterance.lang=lang==='en'&&!voice?'en-US':lang;
  utterance.rate=speechRateFor(text,lang);
  if(voice)utterance.voice=voice;
  return playUtterance(synthesis,utterance,signal);
 };
 try{
  let voices=synthesis.getVoices();
  if(!voices.length)voices=await waitForSpeechVoices(synthesis,signal);
  if(signal.aborted)return;
  const voice=selectSpeechVoice(voices,lang,{online:window.navigator.onLine!==false});
  // An unknown voice list can still have a browser default; a known rejected list cannot.
  if(!voice&&voices.length){unavailable();return;}
  let played=await play(voice);
  if(signal.aborted)return;
  if(!played&&voice&&!voice.localService){
   synthesis.cancel();
   const local=selectSpeechVoice(synthesis.getVoices(),lang,{localOnly:true});
   if(local)played=await play(local);
  }
  if(!played&&!signal.aborted)unavailable();
 }catch{
  if(!signal.aborted)announce(t('unsupported'));
 }finally{
  if(speaking===active){
   speaking=null;
   setSpeaking(button,false);
  }
 }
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
 copyTimers.get(button)?.();
 const html=button.innerHTML,hasLabel=button.textContent.trim().length>0;
 button.toggleAttribute('data-copy-failed',!copied);
 if(copied)button.dataset.copied='true';else delete button.dataset.copied;
 button.innerHTML=icon(copied?'check':'alert')+(hasLabel?t(copied?'copied':'failed'):'');
 announce(t(copied?'copied':'selectToCopy'));
 const restore=()=>{
  clearTimeout(timer);
  copyTimers.delete(button);
  document.removeEventListener('cr-locale',restore,true);
  delete button.dataset.copied;delete button.dataset.copyFailed;
  button.innerHTML=html;
 };
 const timer=setTimeout(restore,1400);
 copyTimers.set(button,restore);
 document.addEventListener('cr-locale',restore,true);
}

export function wireReadingTools(root){
 root.addEventListener('click',event=>{
  if(event.defaultPrevented)return;
  const source=event.target.closest('a[data-zotero-source]');
  if(source){
   event.preventDefault();
   void rpc('CR_OPEN_SOURCE',{url:source.dataset.zoteroSource}).catch(error=>announce(error.message));
   return;
  }
  if(isZoteroUi()){
   const ext=event.target.closest('a[href^="http://"],a[href^="https://"]');
   if(ext){
    event.preventDefault();
    void rpc('CR_OPEN_SOURCE',{url:ext.getAttribute('href')}).catch(error=>announce(error.message));
    return;
   }
  }
  const button=event.target.closest('button[data-speak],button[data-copy]');
  if(!button)return;
  if(button.hasAttribute('data-speak'))void speakExpression(button.dataset.speak,button.dataset.lang,button);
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
    announce(t('saved'));
    if(refresh)await refresh();else states.set(id,'saved');
   }catch(error){reportError(error.message);}
   finally{if(states.get(id)==='pending')states.delete(id);render();}
  },
 };
}

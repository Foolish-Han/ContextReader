import {icon} from './icons.mjs';
import {announce} from './client.mjs';

const modes=['system','light','dark'],names={system:'跟随系统',light:'浅色',dark:'深色'};
const media=matchMedia('(prefers-color-scheme: dark)'),root=document.documentElement;
const embeddedTheme=new URLSearchParams(location.search).get('theme');
const valid=value=>modes.includes(value)?value:'system';
let preference=valid(embeddedTheme),settleFrame,revision=0;

function apply(){
 const theme=preference==='system'?(media.matches?'dark':'light'):preference;
 if(root.dataset.theme!==theme){
  root.classList.add('theme-changing');
  cancelAnimationFrame(settleFrame);
  root.dataset.theme=theme;
  root.classList.toggle('dark',theme==='dark');
  root.classList.toggle('light',theme==='light');
  document.dispatchEvent(new CustomEvent('cr-appearance',{detail:theme}));
  settleFrame=requestAnimationFrame(()=>{settleFrame=requestAnimationFrame(()=>root.classList.remove('theme-changing'));});
 }
 refreshControls();
}
const toggleLabel=()=>root.dataset.theme==='dark'?'切换浅色':'切换深色';
const toggleIcon=()=>icon(root.dataset.theme==='dark'?'sun':'moon');
function refreshControls(){
 document.querySelectorAll('[data-theme-choice]').forEach(button=>button.setAttribute('aria-pressed',String(button.dataset.themeChoice===preference)));
 document.querySelectorAll('[data-theme-toggle]').forEach(button=>{
  if(button.title===toggleLabel())return;
  button.innerHTML=toggleIcon();button.title=toggleLabel();button.setAttribute('aria-label',button.title);
 });
}
export async function setAppearance(value){
 if(!modes.includes(value))return;
 await chrome.storage.local.set({appearance:value});
}
export function themeButton(){
 return `<button type="button" class="icon-button theme-toggle" data-theme-toggle aria-label="${toggleLabel()}" title="${toggleLabel()}">${toggleIcon()}</button>`;
}
export function appearanceChoices(){
 return `<div class="appearance-choices" role="group" aria-label="界面外观">${modes.map(mode=>`<button type="button" data-theme-choice="${mode}" aria-pressed="${preference===mode}">${icon(mode==='light'?'sun':mode==='dark'?'moon':'system')}<span>${names[mode]}</span></button>`).join('')}</div>`;
}

apply();
chrome.storage.onChanged.addListener((changes,area)=>{
 if(area!=='local'||!changes.appearance)return;
 revision++;preference=valid(changes.appearance.newValue);apply();
});
export const appearanceReady=(async()=>{
 const version=revision;
 try{
  const {appearance}=await chrome.storage.local.get('appearance');
  if(version===revision){preference=valid(appearance);apply();}
 }catch{/* The embedded or system scheme is already applied. */}
})();
media.addEventListener('change',()=>{if(preference==='system')apply();});
document.addEventListener('click',async event=>{
 const button=event.target.closest('[data-theme-choice],[data-theme-toggle]');if(!button)return;
 try{await setAppearance(button.dataset.themeChoice||(root.dataset.theme==='dark'?'light':'dark'));}
 catch{announce('外观未保存，请重试。');}
});

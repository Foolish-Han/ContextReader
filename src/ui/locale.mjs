import {createI18n} from '../shared/i18n.mjs';
import {onPlatformMessage} from './platform.mjs';
import {englishError} from './errors.mjs';

// Each document has its own module graph. Components read the current binding
// at render time, independently of the language of any saved expression.
export let ui=createI18n('zh-CN');
export const translator=messages=>(key,vars)=>ui.t(key,vars,messages);
export const localizeError=message=>ui.locale==='en'?englishError(message):message;

export function initLocale(page,reading,onChange){
  let target=reading.targetLanguage;
  function apply(locale){
    if(ui.locale!==locale)ui=createI18n(locale);
    document.documentElement.lang=locale;
    document.title=ui.t('title.'+page);
    const name=document.querySelector('.brand-title');
    if(name){
      name.textContent=ui.t('brand');
      name.nextElementSibling.hidden=locale==='en';
    }
  }
  apply(reading.uiLocale);
  return onPlatformMessage(message=>{
    if(message.type!=='CR_LOCALE_CHANGED')return;
    const {uiLocale,targetLanguage}=message,changed=uiLocale!==ui.locale;
    if(!changed&&target===targetLanguage)return;
    target=targetLanguage;
    if(changed){
      apply(uiLocale);
      document.dispatchEvent(new CustomEvent('cr-locale'));
    }
    if(onChange)onChange({uiLocale,targetLanguage});
    else if(changed)location.reload();
  });
}

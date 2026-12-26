const noveltyName=/^(?:albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred|junior|kathy|ralph|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley|espeak)(?=$|[\s(])/i;
const multilingualVoice=/^(?:Kyoko|Otoya|O-Ren|Hattori|Tingting|Meijia|Sinji|Yuna|Thomas|Amélie|Audrey|Anna|Markus|Petra|Mónica|Paulina|Luciana|Joana|Alice|Federica|Milena|Yuri|Maged|Laila|Microsoft (?:Nanami|Keita|Xiaoxiao|Yunxi|SunHi|Denise|Katja|Elvira|Hamed))(?=$|[\s(])/iu;
const googleNames={
 'en-us':/^google us english$/i,
 'en-gb':/^google uk english (?:female|male)$/i,
};
const neuralName=/\b(?:natural|neural)\b|^microsoft (?:aria|jenny|guy|andrew|brian|emma|ava|steffan|sonia|ryan|libby|maisie)(?=$|[\s(])/i;
const macNaturalName=/\bsiri\b|\((?:premium|enhanced)\)/i;
const standardNames={
 'en-us':/^(?:samantha|alex|ava|allison|nicky|aaron|zoe|microsoft (?:zira|david|mark))(?=$|[\s(])/i,
 'en-gb':/^(?:daniel|serena|kate|oliver|arthur|martha|jamie|stephanie|microsoft (?:hazel|george|susan))(?=$|[\s(])/i,
};
const localeTag=lang=>(lang??'').trim().replaceAll('_','-').toLowerCase();
const voiceName=voice=>(voice?.name??'').trim();

export const isNoveltyVoice=voice=>noveltyName.test(voiceName(voice));

function voiceTier(voice,locale,allowRemote){
 const name=voiceName(voice);
 const english=locale==='en'||locale.startsWith('en-');
 if(allowRemote&&(english?googleNames[locale]?.test(name):/^Google\s/iu.test(name)))return 4;
 if(neuralName.test(name)||voice.localService&&macNaturalName.test(name))return 3;
 if(english?standardNames[locale]?.test(name):multilingualVoice.test(name))return 2;
 return 1;
}

export function selectSpeechVoice(voices,lang,{localOnly=false,online=true}={}){
 const requested=localeTag(lang),primary=requested.split('-')[0],allowRemote=online&&!localOnly;
 const traditional=tag=>/^zh-(?:tw|hk|mo|hant)(?:-|$)/u.test(tag);
 let best=null,bestScore=-1;
 for(const voice of voices){
  const locale=localeTag(voice.lang);
  if(!primary||locale.split('-')[0]!==primary||!allowRemote&&!voice.localService||isNoveltyVoice(voice))continue;
  // Locale outranks any difference in quality, default or locality.
  const region=locale===requested&&requested!=='en'?2:primary==='zh'&&traditional(locale)===traditional(requested)?1:0;
  const score=20*region+4*voiceTier(voice,locale,allowRemote)+(voice.default?2:0)+(voice.localService?1:0);
  if(score>bestScore){best=voice;bestScore=score;}
 }
 return best;
}

export function speechRateFor(text,lang='en'){
 if(/^(ja|zh)(?:-|$)/u.test(localeTag(lang)))return [...text.replace(/[\s\p{P}]/gu,'')].length<=6?0.94:0.98;
 return text.trim().split(/\s+/u).length<=3?0.94:0.98;
}

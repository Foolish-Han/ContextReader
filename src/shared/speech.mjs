const noveltyName=/^(?:albert|bad news|bahh|bells|boing|bubbles|cellos|good news|jester|organ|superstar|trinoids|whisper|wobble|zarvox|fred|junior|kathy|ralph|eddy|flo|grandma|grandpa|reed|rocko|sandy|shelley|espeak)(?=$|[\s(])/i;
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
 if(allowRemote&&googleNames[locale]?.test(name))return 4;
 if(neuralName.test(name)||voice.localService&&macNaturalName.test(name))return 3;
 if(standardNames[locale]?.test(name))return 2;
 return 1;
}

export function selectSpeechVoice(voices,lang,{localOnly=false,online=true}={}){
 const locale=localeTag(lang),allowRemote=online&&!localOnly;
 const available=voices.filter(voice=>!isNoveltyVoice(voice)&&(allowRemote||voice.localService))
  .map(voice=>({voice,locale:localeTag(voice.lang)}));
 const exact=locale==='en'?[]:available.filter(candidate=>candidate.locale===locale);
 const candidates=exact.length?exact:available.filter(({locale})=>locale==='en'||locale.startsWith('en-'));
 let best=null,bestScore=-1;
 for(const {voice,locale} of candidates){
  const score=4*voiceTier(voice,locale,allowRemote)+(voice.default?2:0)+(voice.localService?1:0);
  if(score>bestScore){best=voice;bestScore=score;}
 }
 return best;
}

export const speechRateFor=text=>text.trim().split(/\s+/u).length<=3?0.94:0.98;

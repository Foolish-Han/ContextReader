// Canonical tags are also the storage and wire allowlists. Locale aliases are
// accepted at the settings boundary only, never as a second database identity.
const speech={en:'en-US',ja:'ja-JP',es:'es-ES',fr:'fr-FR',de:'de-DE',ko:'ko-KR',ru:'ru-RU',pt:'pt-BR',it:'it-IT',zh:'zh-CN',ar:'ar-SA'};
export const TARGET_LANGUAGES=Object.freeze(Object.keys(speech));
export const TARGET_LANGUAGE_OPTIONS=Object.freeze(['auto',...TARGET_LANGUAGES]);
export const NATIVE_LANGUAGES=Object.freeze(['zh-CN','zh-TW',...TARGET_LANGUAGES.filter(code=>code!=='zh')]);
export const UI_LOCALES=Object.freeze(['auto','zh-CN','en']);
const languageTag=value=>typeof value==='string'?value.trim().toLowerCase().replaceAll('_','-'):'';
function concreteTag(tag){
  const primary=tag.slice(0,2);
  return TARGET_LANGUAGES.includes(primary)&&/^[a-z]{2}(?:-[a-z]{4})?(?:-[a-z]{2}|-\d{3})?$/u.test(tag)?primary:'';
}
export function normalizeTargetLanguage(value){
  return TARGET_LANGUAGE_OPTIONS.includes(value)?value:concreteTag(languageTag(value))||'en';
}
export function declaredLanguage(node){
  const element=node?.nodeType===1?node:node?.parentElement;
  return concreteTag(languageTag(element?.closest('[lang]')?.getAttribute('lang')));
}
export function normalizeNativeLanguage(value){
  if(NATIVE_LANGUAGES.includes(value))return value;
  const tag=languageTag(value),primary=concreteTag(tag);
  if(primary==='zh')return /^zh-(?:hant|tw|hk|mo)(?:-|$)/u.test(tag)?'zh-TW':'zh-CN';
  return primary||'zh-CN';
}
export const normalizeUiLocale=value=>UI_LOCALES.includes(value)?value:'auto';
export const entryTargetLang=entry=>normalizeTargetLanguage(entry?.targetLanguage);
export const entryNativeLang=entry=>normalizeNativeLanguage(entry?.nativeLanguage);
export const languagePair=value=>({targetLanguage:entryTargetLang(value),nativeLanguage:entryNativeLang(value)});
export const defaultSpeechLang=lang=>normalizeNativeLanguage(lang)==='zh-TW'?'zh-TW':speech[normalizeTargetLanguage(lang)];
export const isContinuous=lang=>lang==='ja'||lang==='zh';
export const isRtl=lang=>normalizeTargetLanguage(lang)==='ar';
export const readingMode=lang=>lang==='en'?'dual-ipa':lang==='ja'?'kana':lang==='zh'?'pinyin':'ipa';
export const READING_KINDS=Object.freeze(['ipa','kana','pinyin','romanization','']);
export const norm=value=>String(value??'').normalize('NFC').replace(/\s+/gu,' ').trim();
export const keyOf=(value,lang='en-US')=>norm(value).toLocaleLowerCase(lang);
export function entryIdentityKey(canonical,targetLanguage='en'){
  const lang=normalizeTargetLanguage(targetLanguage);
  if(lang==='auto')throw new Error('收录前需要确定表达的语言。');
  return lang==='en'?keyOf(canonical):`lang:${lang}:${keyOf(canonical,lang)}`;
}

const latin=/\p{Script=Latin}/u;
const scripts={ja:/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]/u,zh:/\p{Script=Han}/u,
  ko:/\p{Script=Hangul}/u,ru:/\p{Script=Cyrillic}/u,ar:/\p{Script=Arabic}/u};
export const matchesTargetScript=(surface,lang='en')=>typeof surface==='string'&&(scripts[lang]||latin).test(surface);

const kana=/[\p{Script=Hiragana}\p{Script=Katakana}]/u;
// Short homographs (as, an, die, son, per, …) are not language evidence.
// Count distinct cues, never repetitions of the same word.
const functionWords=new Map();
for(const [lang,words] of Object.entries({
  en:'the and of with for this that these those is are was were from they we you its have has not',
  fr:'le les une est sont dans pour avec sur aux cette ces pas vous nous je suis',
  es:'el los las unos unas pero está están hay más',
  de:'der das dem ein eine einer einen und oder ist sind nicht für auf von zu auch',
  pt:'uma umas ao aos não são também',
  it:'gli della delle degli nella che anche questo è',
})){
  for(const word of words.split(' '))functionWords.set(word,lang);
}
function latinClue(text){
  if(/[ñ¿¡]|ci(?:ones|ón)\b/u.test(text))return 'es';
  if(/[ãõ]/u.test(text))return 'pt';
  if(/[äöß]/u.test(text))return 'de';
  if(/[œæëîïûÿ]|(?:^|[^\p{L}])(?:(?:qu|j|jusqu|lorsqu|puisqu)['’ʼ]|l['’ʼ][éèê])/u.test(text))return 'fr';
  if(/[ìò]|ità(?!\p{L})|(?:^|[^\p{L}])(?:dell|all|nell|sull|dall|un|gl)['’ʼ]/u.test(text))return 'it';
}
export function detectTargetLanguage(selectionText,sentenceContext='',nativeLanguage='zh-CN'){
  const text=norm(selectionText);
  if(kana.test(text))return 'ja';
  if(scripts.ko.test(text))return 'ko';
  if(scripts.ru.test(text))return 'ru';
  if(scripts.ar.test(text))return 'ar';
  if(scripts.zh.test(text)){
    if(kana.test(sentenceContext))return 'ja';
    if(scripts.ko.test(sentenceContext))return 'ko';
    return normalizeNativeLanguage(nativeLanguage).startsWith('zh')?'auto':'zh';
  }
  if(!latin.test(text))return 'auto';
  const selected=text.toLowerCase(),sentence=sentenceContext?norm(sentenceContext).toLowerCase():selected;
  const clue=latinClue(selected)||(sentence!==selected&&latinClue(sentence));
  if(clue)return clue;
  const counts=new Map(),seen=new Set();
  for(const [word] of sentence.matchAll(/[\p{Script=Latin}\p{M}]+/gu)){
    const lang=functionWords.get(word);
    if(!lang||word===selected||seen.has(word))continue;
    seen.add(word);
    counts.set(lang,(counts.get(lang)||0)+1);
  }
  let best='auto',max=1;
  for(const [lang,count] of counts){
    if(count>max){best=lang;max=count;}
    else if(count===max)best='auto';
  }
  return best;
}
export function selectionLanguage({selected,sentence,context,languageHint},nativeLanguage){
  const detected=detectTargetLanguage(selected,sentence||context,nativeLanguage);
  // A page's language can break a Latin tie, not overrule the sentence or
  // turn a native reader's undecided Han selection into a Chinese entry.
  if(detected!=='auto'||!languageHint||scripts[languageHint]||!latin.test(selected)||scripts.zh.test(selected))return detected;
  return languageHint;
}
// A segmentation locale is not evidence for a persistent language identity.
export function textLocale(lang,selected,context){
  if(lang!=='auto')return normalizeTargetLanguage(lang);
  const detected=detectTargetLanguage(selected,context);
  return detected==='auto'?(scripts.zh.test(selected)?'zh':'en'):detected;
}
// Unknown scripts keep the conservative lexical boundary of older libraries.
export function scriptGroup(char){
  if(latin.test(char))return 'latin';
  if(scripts.ja.test(char))return 'cjk';
  if(scripts.ko.test(char))return 'hangul';
  if(scripts.ru.test(char))return 'cyrillic';
  if(scripts.ar.test(char))return 'arabic';
  return '';
}
const elision={
  fr:/(?:^|[^\p{Script=Latin}\p{M}\p{N}_])(?:l|d|j|n|s|t|c|m|qu|jusqu|lorsqu|puisqu|quoiqu)['’ʼ]$/iu,
  it:/(?:^|[^\p{Script=Latin}\p{M}\p{N}_])(?:l|d|un|dell|all|nell|sull|dall|gl|c|m|t|s|n|v)['’ʼ]$/iu,
};
export function hasElision(text,start,lang){
  const prefix=text.slice(Math.max(0,start-10),start);
  return lang==='auto'?elision.fr.test(prefix)||elision.it.test(prefix):!!elision[lang]?.test(prefix);
}
const abbreviations={
  de:/(?:^|\s)(?:z\.\s?B|d\.\s?h|Dr|Prof|bzw|usw)\.$/iu,
  fr:/(?:^|\s)(?:M|Mme|Mlle|Dr|p\.\s?ex)\.$/iu,
  es:/(?:^|\s)(?:Sr|Sra|Srta|Dr|Dra|p\.\s?ej)\.$/iu,
  ru:/(?:^|\s)(?:т\.\s?[деп]|г|ул|напр)\.$/iu,
  it:/(?:^|\s)(?:Sig|Sig\.ra|Dott|Prof)\.$/iu,
  pt:/(?:^|\s)(?:Sr|Sra|Dr|Dra|p\.\s?ex)\.$/iu,
};
export const isAbbreviation=(text,lang)=>!!abbreviations[lang]?.test(text);
const segmenters=new Map();
export function getSegmenter(lang,granularity){
  const key=lang+':'+granularity;
  if(!segmenters.has(key))segmenters.set(key,new Intl.Segmenter(lang,{granularity}));
  return segmenters.get(key);
}

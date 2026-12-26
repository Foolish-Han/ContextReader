// Canonical tags are also the storage and wire allowlists. Locale aliases are
// accepted at the settings boundary only, never as a second database identity.
const speech={en:'en-US',ja:'ja-JP',es:'es-ES',fr:'fr-FR',de:'de-DE',ko:'ko-KR',ru:'ru-RU',pt:'pt-BR',it:'it-IT',zh:'zh-CN',ar:'ar-SA'};
export const TARGET_LANGUAGES=Object.freeze(Object.keys(speech));
export const NATIVE_LANGUAGES=Object.freeze(['zh-CN','zh-TW',...TARGET_LANGUAGES.filter(code=>code!=='zh')]);
export const UI_LOCALES=Object.freeze(['auto','zh-CN','en']);
const languageTag=value=>typeof value==='string'?value.trim().toLowerCase().replaceAll('_','-'):'';
export function normalizeTargetLanguage(value){
  if(TARGET_LANGUAGES.includes(value))return value;
  const tag=languageTag(value);
  if(!/^[a-z]{2}(?:-[a-z]{4})?(?:-[a-z]{2}|-\d{3})?$/u.test(tag))return 'en';
  const primary=tag.slice(0,2);
  return TARGET_LANGUAGES.includes(primary)?primary:'en';
}
export function normalizeNativeLanguage(value){
  if(NATIVE_LANGUAGES.includes(value))return value;
  const tag=languageTag(value),primary=normalizeTargetLanguage(tag);
  if(primary==='zh')return /^zh-(?:hant|tw|hk|mo)(?:-|$)/u.test(tag)?'zh-TW':'zh-CN';
  return primary!=='en'||/^en(?:-[a-z]{4})?(?:-[a-z]{2}|-\d{3})?$/u.test(tag)?primary:'zh-CN';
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
  return lang==='en'?keyOf(canonical):`lang:${lang}:${keyOf(canonical,lang)}`;
}

const latin=/\p{Script=Latin}/u;
const scripts={ja:/[\p{Script=Han}\p{Script=Hiragana}\p{Script=Katakana}ー]/u,zh:/\p{Script=Han}/u,
  ko:/\p{Script=Hangul}/u,ru:/\p{Script=Cyrillic}/u,ar:/\p{Script=Arabic}/u};
export const matchesTargetScript=(surface,lang='en')=>typeof surface==='string'&&(scripts[lang]||latin).test(surface);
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
export const hasElision=(text,start,lang)=>!!elision[lang]?.test(text.slice(Math.max(0,start-10),start));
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

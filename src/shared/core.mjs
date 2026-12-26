import {norm,keyOf,formText,literalRanges,locateOccurrence,selectionEdges,PREFIX_ABBREVIATION,ABBREVIATION,INITIAL} from './text.mjs';
import {entryTargetLang,entryNativeLang,languagePair,textLocale,TARGET_LANGUAGES,isContinuous,getSegmenter,isAbbreviation,matchesTargetScript,readingMode,READING_KINDS} from './languages.mjs';
export {entryTargetLang,entryNativeLang} from './languages.mjs';
export {norm,keyOf,makeMatcher,locateOccurrence,expandSelection,ENTRY_STAGES,entryStage} from './text.mjs';
export const VERSION = 1;
export const DEFAULTS = Object.freeze({
  mode:'oauth',preset:'openai',model:'',learnModel:'',oauthModel:'gpt-6-luna',oauthLearnModel:'',oauthProfileId:'',
  baseUrl:'https://api.openai.com/v1',protocol:'responses',rememberKey:false,apiKeyOrigin:'',
  nativeLanguage:'zh-CN',targetLanguage:'en',uiLocale:'auto',
});
export const exampleTarget=example=>example?.target??example?.english??'';
export const exampleNative=example=>example?.native??example?.chinese??'';
export const displayReading=entry=>entryTargetLang(entry)==='en'?entry.ipaUS||entry.ipaUK||entry.ipa||'':entry.reading||entry.ipa||'';
export const REGISTERS=Object.freeze(['academic','formal','journalistic','conversational','technical','literary','idiomatic','slang','']);
export const SENSE_RELATIONS=Object.freeze(['same','nuance','new-sense','']);
export const GLOSS_FIELDS=Object.freeze(['l2Gloss','register','collocationFrame','coreBridge']);
export const SENSE_FIELDS=Object.freeze(['senseRelation','matchedSenseId']);
export const READING_FIELDS=Object.freeze(['reading','readingKind','romanization']);
const limits={l2Gloss:160,collocationFrame:120,coreBridge:200,matchedSenseId:64,registerContrast:600,reading:160,romanization:160};
const enums={register:REGISTERS,senseRelation:SENSE_RELATIONS,readingKind:READING_KINDS};
export function metadata(value,fields){
  const result={};
  for(const key of fields){
    if(!Object.hasOwn(value,key))continue;
    const v=value[key];
    if(typeof v!=='string'||(enums[key]?!enums[key].includes(v):v.length>limits[key]))throw new Error('读音或语境字段格式不正确。');
    result[key]=v.trim();
  }
  return result;
}
export const senseId=context=>context.matchedSenseId||(context.senseRelation==='new-sense'?context.hash.slice(0,64):'s1');
export const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const ZOTERO_SOURCE=/^zotero:\/\/(open-pdf|select)\/(library|groups\/(\d+))\/items\/([A-Z0-9]{8})(?:\?([a-z0-9=&_-]*))?$/i;
export function parseZoteroSourceUrl(value) {
  if(typeof value!=='string')return null;
  const match=value.trim().match(ZOTERO_SOURCE);
  if(!match)return null;
  const action=match[1].toLowerCase(),libraryPath=match[3]?`groups/${match[3]}`:'library',itemKey=match[4].toUpperCase();
  const params=new URLSearchParams(match[5]||'');
  const rawPage=params.get('page'),page=rawPage&&/^[1-9]\d{0,5}$/.test(rawPage)?Number(rawPage):0;
  const rawAnnotation=params.get('annotation'),annotation=rawAnnotation&&/^[A-Z0-9]{8}$/i.test(rawAnnotation)?rawAnnotation.toUpperCase():'';
  const query=new URLSearchParams();
  if(page)query.set('page',String(page));
  if(annotation)query.set('annotation',annotation);
  const base=`zotero://${action}/${libraryPath}/items/${itemKey}`;
  return {action,libraryType:match[3]?'group':'user',groupId:match[3]?Number(match[3]):0,itemKey,page,annotation,base,url:query.size?`${base}?${query}`:base};
}
export const isZoteroSourceUrl=value=>!!parseZoteroSourceUrl(value);
export function safeUrl(value) {
  const zotero=parseZoteroSourceUrl(value);
  if(zotero)return zotero.url;
  try { const u = new URL(value); if (!['https:', 'http:'].includes(u.protocol)) return ''; u.username = ''; u.password = ''; u.hash = ''; for (const name of [...u.searchParams.keys()]) if (/^(utm_|token$|auth$|session$|key$|signature$)/i.test(name)) u.searchParams.delete(name); return u.href; } catch { return ''; }
}
const X_HOSTS = new Set(['x.com','www.x.com','mobile.x.com','twitter.com','www.twitter.com','mobile.twitter.com']);
export function canonicalizeSourceUrl(value) {
  const zotero=parseZoteroSourceUrl(value);
  if(zotero)return zotero.base;
  const safe=safeUrl(value);if(!safe)return '';
  const url=new URL(safe);if(!X_HOSTS.has(url.hostname))return safe;
  const tweet=url.pathname.match(/^\/([a-z0-9_]+)\/status\/(\d+)(?:\/(?:photo|video)(?:\/.*)?|\/(?:analytics|quotes|likes|retweets))?\/?$/i);
  if(tweet)return `https://x.com/${tweet[1].toLowerCase()}/status/${tweet[2]}`;
  url.hostname='x.com';return url.href;
}
export function sourceOriginKey(value) {
  const zotero=parseZoteroSourceUrl(value);
  if(zotero)return zotero.base;
  try {
    const url=new URL(value);
    if(url.protocol==='https:'&&X_HOSTS.has(url.hostname))return 'https://x.com';
    return ['http:','https:'].includes(url.protocol)?url.origin:'';
  } catch { return ''; }
}
export function equivalentOrigin(a,b) { const origin=sourceOriginKey(a);return !!origin&&origin===sourceOriginKey(b); }

const IPA_PLACEHOLDER=/^(?:(?:(?:英式|美式|英美)?(?:读音|发音|音标|IPA)\s*)?(?:待确认|待核实|待定|暂无|未知|无|略|不详|不适用|无法确定|未提供|暂未提供|未确认|留空)|n\s*\/?\s*a|none|null|unknown|unavailable|varies|tbd|not (?:available|provided|applicable|known|confirmed)|(?:IPA|pronunciation) (?:unavailable|unknown|not provided))$/iu;
export function normalizeIpa(value) {
  if(typeof value!=='string')return '';
  let inner=norm(value);
  while(inner.length>=2&&(inner.startsWith('/')&&inner.endsWith('/')||inner.startsWith('[')&&inner.endsWith(']')))inner=inner.slice(1,-1).trim();
  const placeholder=inner.replace(/^[\p{P}\s]+|[\p{P}\s]+$/gu,'');
  if(inner.length>156||!/[\p{Ll}\p{Lu}\p{Lo}]/u.test(inner)||IPA_PLACEHOLDER.test(placeholder)||pronunciationOnly(placeholder))return '';
  return `/${inner}/`;
}

export function normalizeReading(value,kind){
  if(kind==='ipa')return normalizeIpa(value);
  if(typeof value!=='string')return '';
  const reading=norm(value).replace(/^[/[]+|[/\]]+$/gu,'').trim();
  return reading.length<=160&&/\p{L}/u.test(reading)&&!IPA_PLACEHOLDER.test(reading)&&!pronunciationOnly(reading)?reading:'';
}
export function singleReading(value,lang,components=[]){
  const fields=metadata(value,READING_FIELDS),kind=fields.readingKind||readingMode(lang);
  const reading=normalizeReading(fields.reading,kind)||joinComponentReading(components,kind);
  return {reading,readingKind:reading?kind:'',romanization:normalizeReading(fields.romanization,'romanization')};
}
export function joinComponentReading(components,kind){
  if(!components.length||!components.every(c=>c.reading))return '';
  return normalizeReading(components.map(c=>kind==='ipa'?c.reading.replace(/^\/|\/$/gu,''):c.reading).join(' '),kind);
}
export const MAX_COMPONENTS=10;
export const COMPONENT_LIMITS=Object.freeze({word:160,ipaUK:160,ipaUS:160,partOfSpeech:120,meaning:400});
export function cleanComponents(value,lang='en') {
  if(!Array.isArray(value))return [];
  const bounded=(v,key)=>typeof v==='string'?norm(v).slice(0,COMPONENT_LIMITS[key]):'';
  const components=[];
  for(const raw of value.slice(0,MAX_COMPONENTS)){
    const word=typeof raw?.word==='string'?norm(raw.word):'';
    if(!word||word.length>COMPONENT_LIMITS.word)continue;
    const item={word,ipaUK:normalizeIpa(raw.ipaUK),ipaUS:normalizeIpa(raw.ipaUS),partOfSpeech:bounded(raw.partOfSpeech,'partOfSpeech'),meaning:bounded(raw.meaning,'meaning')};
    if(lang!=='en'){
      const reading=normalizeReading(raw.reading,readingMode(lang)),romanization=normalizeReading(raw.romanization,'romanization');
      if(reading)item.reading=reading;
      if(romanization)item.romanization=romanization;
    }
    components.push(item);
  }
  return components;
}
export function joinComponentIpa(components,accent) {
  const ipa=components.map(c=>normalizeIpa(c[accent]));
  return ipa.every(Boolean)?normalizeIpa(ipa.map(v=>v.slice(1,-1)).join(' ')):'';
}

const pronunciation='(?:(?:英式(?:(?:、|和|与|及)美式)?|美式|英美(?:两种)?)\\s*)?(?:IPA|音标|读音|发音|假名|拼音)';
const pronunciationSubject='(?:(?:(?:此|该|这个|这项|上述|这家)?(?:表达|词语|短语|单词|词|缩写|名称|公司名称|机构名称|专名|专有名词|人名|品牌)(?:的)?|[\\p{L}\\p{M}\\d \'’_-]+的)\\s*)?';
const pronunciationRefusal='(?:(?:[尚暂]?(?:未(?:能)?|没有|不|无法|不能))\\s*(?:提供|给出|确认|确定|填写|核实|标注|查证|收录)|待(?:确认|核对|核实|查证)|暂无|缺失|留空|为空|不可用|不详|未知)';
const PRONUNCIATION_ONLY_ZH=new RegExp(`^(?:(?:模型\\s*)?${pronunciationRefusal}\\s*${pronunciationSubject}${pronunciation}|${pronunciationSubject}${pronunciation}\\s*(?:(?:目前|现|仍)?${pronunciationRefusal}|(?:可能)?(?:因|随)(?:说话者|个人|口音|地区|方言)(?:习惯)?而异))$`,'iu');
const PRONUNCIATION_ONLY_EN=/^(?:(?:the )?(?:(?:UK|US|British|American) )?(?:IPA|pronunciation) (?:(?:is |was )?(?:not (?:available|provided|confirmed|known)|unavailable|unknown|unconfirmed|missing|omitted|left blank)|(?:could not|cannot|can not) be (?:verified|determined|confirmed)|(?:may vary|varies) (?:by|with) (?:speaker|region|accent)s?)|no (?:IPA|pronunciation)(?: (?:is |was )?(?:available|provided|confirmed))?)$/i;
const pronunciationOnly=value=>{
  const clause=norm(value).replace(/^(?:但(?:是)?|不过|然而|并且?|而且|且|也|亦|同时|and\s+|but\s+)/iu,'').trim();
  return PRONUNCIATION_ONLY_ZH.test(clause)||PRONUNCIATION_ONLY_EN.test(clause);
};
export function cleanPronunciationUncertainty(text,hasIpa) {
  const value=norm(text);if(!hasIpa||!value)return value;
  const sentences=value.split(/([。！？!?]+|\.(?=\s|$))/u);
  let result='';
  for(let i=0;i<sentences.length;i+=2){
    const original=sentences[i],stop=sentences[i+1]||'';
    const body=original.replace(/[（(]([^()（）]*)[）)]/gu,(whole,inner)=>pronunciationOnly(inner)?'':whole);
    const clauses=body.split(/([，,；;]+)|(?=但|不过|然而|并且|并未|而且|同时|\b(?:and|but)\b)/iu),kept=[];
    for(let j=0;j<clauses.length;j+=2)if(norm(clauses[j])&&!pronunciationOnly(clauses[j]))kept.push(j);
    if(!kept.length)continue;
    if(body===original&&kept.length===Math.ceil(clauses.length/2)){result+=original+stop;continue;}
    const remaining=kept.map((j,k)=>clauses[j]+(k<kept.length-1?(clauses[j+1]||''):'')).join('').trim();
    const sentence=kept[0]>0?remaining.replace(/^(?:但(?:是)?|不过|然而|并且|而且|同时|and\s+|but\s+)/iu,'').trimStart():remaining;
    result+=(result?original.match(/^\s*/u)[0]:'')+sentence+stop;
  }
  return norm(result);
}

const NEW_SENTENCE=/^(?:I|He|She|It|Its|We|They|The|This|That|These|Those|Then|Next|However|Meanwhile|But|And|Another|Afterwards?|In|On|At|For|When|After|Before)\b/u;
function isFalseSentenceBreak(text,index,lang) {
  const left=text.slice(0,index),right=text.slice(index),tail=left.trimEnd(),head=right.trimStart();
  if(/\n[^\S\n]*\n/u.test(left.slice(tail.length)+right.slice(0,right.length-head.length)))return false;
  if(left===tail&&/\d\.$/u.test(tail)&&/^\d/u.test(right))return true; // split inside a decimal or version
  if(!/^[\p{L}\p{N}]/u.test(head))return false;
  const suffix=tail.slice(-16);
  if(lang!=='en')return isAbbreviation(suffix,lang);
  return PREFIX_ABBREVIATION.test(suffix)||
    (ABBREVIATION.test(suffix)||INITIAL.test(suffix))&&(!NEW_SENTENCE.test(head)||/^[A-Z]\./u.test(head));
}
export function extractSentence(text,start,end,maxLen=2200,lang='en') {
  const input=String(text??''),length=input.length;
  const clamp=(v,min,max)=>Math.max(min,Math.min(max,Math.trunc(v)||0));
  const from=clamp(start,0,length),to=clamp(end,from,length),limit=clamp(maxLen,0,length);
  if(!length||!limit)return '';
  // An undersized caller-supplied limit cannot contain the whole selection.
  if(to-from>=limit)return norm(input.slice(from,from+limit));
  lang=textLocale(lang,lang==='auto'?input.slice(from,to):'');
  const segments=getSegmenter(lang,'sentence').segment(input);
  const first=segments.containing(Math.min(from,length-1)),last=segments.containing(Math.min(Math.max(from,to-1),length-1));
  let lo=first.index,hi=last.index+last.segment.length;
  while(lo>0&&isFalseSentenceBreak(input,lo,lang))lo=segments.containing(lo-1).index;
  while(hi<length&&isFalseSentenceBreak(input,hi,lang)){const next=segments.containing(hi);hi=next.index+next.segment.length;}
  // Some books omit the space after sentence punctuation. Split inside the
  // touched segments only; keep offsets in the original string and respect titles.
  const firstBoundary=lo;
  for(const match of input.slice(lo,hi).matchAll(/[.!?](?=\p{Lu}\p{Ll})/gu)){
    const boundary=firstBoundary+match.index+1;
    if(isFalseSentenceBreak(input,boundary,lang)||/(?:https?:\/\/|www\.|@)\S*$/iu.test(input.slice(lo,boundary)))continue;
    if(boundary<=from)lo=boundary;
    else if(boundary>=to){hi=boundary;break;}
  }
  if(hi-lo>limit){lo=Math.max(lo,Math.min(hi-limit,from-Math.floor((limit-(to-from))/2)));hi=lo+limit;}
  return norm(input.slice(lo,hi));
}

export function selectionKind(value,targetLanguage='en'){
  const text=norm(value),lang=textLocale(targetLanguage,text);
  if(isContinuous(lang)){
    if(text.length>(lang==='zh'?24:30)||text.length>1&&/[。！？!?]/u.test(text))return 'passage';
    let count=0;
    for(const part of getSegmenter(lang,'word').segment(text))if(part.isWordLike&&++count>=7)return 'passage';
    return 'term';
  }
  const words=text.split(/\s+/u);
  if(text.length>80||words.length>=7)return 'passage';
  if(words.length<2)return 'term';
  const tail=text.replace(/["'’”)]*$/u,'');
  const stop=/[.!?؟]$/u.test(tail)&&!(lang==='en'?PREFIX_ABBREVIATION.test(tail)||ABBREVIATION.test(tail)||INITIAL.test(tail):isAbbreviation(tail,lang));
  return stop||extractSentence(text,0,1,2200,lang).length<text.length?'passage':'term';
}

const lexicalTokens=value=>keyOf(formText(value)).match(/[\p{L}\p{M}\p{N}]+(?:['-][\p{L}\p{M}\p{N}]+)*/gu)||[];
function regularInflection(base,word) {
  if(!/^[a-z]{2,}$/u.test(base))return false;
  const consonantY=/[^aeiou]y$/u.test(base),stem=consonantY?base.slice(0,-1)+'i':base;
  const doubled=/[^aeiou][aeiou][bcdfgklmnprstz]$/u.test(base)?base+base.at(-1):null;
  return word===(consonantY?stem+'es':/(?:s|x|z|ch|sh|o)$/u.test(base)?base+'es':base+'s')||
    word===(base.endsWith('e')?base+'d':stem+'ed')||word===(base.endsWith('ie')?base.slice(0,-2)+'ying':base.replace(/[^e]e$/u,s=>s[0])+'ing')||
    !!doubled&&(word===doubled+'ed'||word===doubled+'ing');
}
export function matchRetainedTokens(selected,components,{allowInflection=true,targetLanguage='en'}={}) {
  const tokens=lexicalTokens(selected);if(!tokens.length||!Array.isArray(components))return [];
  const words=components.map(c=>{const parts=lexicalTokens(c?.word);return parts.length===1?parts[0]:'';});
  function spans(splitHyphens){
    const matches=[];
    for(let start=0;start<words.length;start++){
      let end=start;
      for(const token of tokens){
        let matched=words[end++]||'';
        if(splitHyphens)while(matched&&token.startsWith(matched+'-')&&words[end])matched+='-'+words[end++];
        if(token!==matched){end=start;break;}
      }
      if(end>start)matches.push(components.slice(start,end));
    }
    return matches;
  }
  const exact=spans(false);if(exact.length)return exact.length===1?exact[0]:[];
  const split=spans(true);if(split.length)return split.length===1?split[0]:[];
  if(targetLanguage!=='en'||!allowInflection||tokens.length!==1)return [];
  const inflected=components.filter((_,i)=>regularInflection(words[i],tokens[0])||regularInflection(tokens[0],words[i]));
  return inflected.length===1?inflected:[];
}
const loopback=url=>url.protocol==='http:'&&['127.0.0.1','localhost','[::1]'].includes(url.hostname);
export function validateEndpoint(value,{bridge=false}={}){
  const u=new URL(value);
  if(u.username||u.password||/[?#]/u.test(u.href))throw new Error('连接地址不能包含账号、密码、查询参数或片段。');
  if(bridge?u.protocol!=='http:'||u.hostname!=='127.0.0.1':u.protocol!=='https:'&&!loopback(u))throw new Error(bridge?'本机连接只允许 http://127.0.0.1。':'模型地址需要 HTTPS；本机服务可使用 HTTP。');
  return u.href.replace(/\/$/, '');
}
export function isLoopbackEndpoint(value){
  try{return loopback(new URL(validateEndpoint(value)));}catch{return false;}
}
export function sanitizeRequest(input) {
  if (!input || !['term', 'passage'].includes(input.kind)) throw new Error('请选择要解释的表达或句段。');
  const selected = norm(input.selected); if (!selected || selected.length > 1600) throw new Error('请选择 1–1600 个字符；内容过长时请分段查询。');
  const sentence = norm(input.sentence).slice(0, 2200);
  const context = norm(input.context || sentence || selected).slice(0, 3200);
  return { kind: input.kind, selected, sentence: sentence || selected, context, before:norm(input.before).slice(-400),after:norm(input.after).slice(0,400),source: { url: safeUrl(input.source?.url), title: norm(input.source?.title).slice(0, 240) }, entryId: typeof input.entryId === 'string' ? input.entryId.slice(0, 80) : '',
    ...(TARGET_LANGUAGES.includes(input.languageHint)?{languageHint:input.languageHint}:{}) };
}
export async function digest(value) { const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)); return [...new Uint8Array(bytes)].map(x => x.toString(16).padStart(2, '0')).join(''); }
export function effectiveModel(s,task='quick'){
  const oauth=s.mode==='oauth';
  return (task==='learn'&&(oauth?s.oauthLearnModel:s.learnModel))||(oauth&&s.oauthModel)||s.model||'';
}
export function providerIdentity(s,task='quick'){
  const oauth=s.mode==='oauth',authRef=oauth?s.oauthProfileId||'':s.apiKeyId||'no-key';
  return JSON.stringify([s.mode,effectiveModel(s,task),oauth?DEFAULTS.baseUrl:s.baseUrl,oauth?'responses':s.protocol,
    'explanation-v3',entryNativeLang(s),entryTargetLang(s),authRef]);
}
export async function contextKey(request, provider = '') { return digest(JSON.stringify([request.kind, keyOf(request.selected), norm(request.sentence), norm(request.context),norm(request.before),norm(request.after),request.source.url, provider])); }
export function surroundings(context,surface){
  const text=norm(context),spans=literalRanges(text,surface,{whole:false});
  return spans.length===1?selectionEdges(text,spans[0].start,spans[0].end):null;
}

export function passageCandidateRequest(snippet,candidate){
  const targetLanguage=entryTargetLang(snippet);
  if(!matchesTargetScript(candidate.surface,targetLanguage))return null;
  const context=norm(snippet.context||snippet.text);
  const anchored=typeof snippet.before==='string'&&typeof snippet.after==='string';
  const found=anchored&&locateOccurrence(context,{...snippet,selected:snippet.text,context});
  const spans=anchored?(found?[found]:[]):literalRanges(context,snippet.text,{whole:false});
  if(spans.length!==1)return null;
  const within=spans[0],matches=literalRanges(context,candidate.surface,{targetLanguage}).filter(range=>range.start>=within.start&&range.end<=within.end);
  if(matches.length!==1)return null;
  const {start,end}=matches[0],selected=context.slice(start,end);
  if(selected.length>160)return null;
  return {kind:'term',selected,context,sentence:extractSentence(context,start,end,2200,targetLanguage)||selected,
    ...languagePair(snippet),...selectionEdges(context,start,end),source:snippet.source,entryId:''};
}
const credentials=/(?:sk-[\w-]{8,}|AIza[\w-]{20,}|gsk_[\w-]{16,}|(?:gh[pousr]|github_pat)_[\w-]{16,}|Bearer\s+[\w.~+/=-]+|eyJ[\w-]+\.[\w-]+\.[\w-]+|([?&](?:key|api_key|code|code_verifier|state|access_token|id_token|refresh_token)=)[^&\s#\p{Script=Han}，。；！？]+)/giu;
export function errorText(error){
  return String(error?.message||error||'请求未完成。').replace(credentials,'$1[已隐藏]').slice(0,500);
}
export function sourceLabel(source) {
  if(isZoteroSourceUrl(source?.url))return norm(source?.title)||'Zotero 文献';
  try {
    const host=new URL(source.url).hostname;
    return X_HOSTS.has(host)?'x.com':host.replace(/^www\./, '');
  } catch { return source?.title || '原文'; }
}
export function emptyLibrary() { return { version: VERSION, entries: [], contexts: [], snippets: [] }; }
export function expressionKind(expression){
  const canonical=formText(expression.canonical);
  if(/[\p{L}\p{N}]-[\p{L}\p{N}]/u.test(canonical)||expression.kind==='compound')return 'compound';
  return /\S\s+\S/u.test(canonical)?'phrase':'word';
}

export const VERSION = 1;
export const DEFAULTS = Object.freeze({ mode: 'oauth', model: '', oauthModel:'gpt-6-luna', oauthProfileId:'', baseUrl: 'https://api.openai.com/v1', protocol: 'responses', rememberKey: false });
export const norm = value => String(value ?? '').normalize('NFC').replace(/\s+/gu, ' ').trim();
export const keyOf = value => norm(value).toLocaleLowerCase('en-US');
export const escapeHtml = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
export function safeUrl(value) {
  try { const u = new URL(value); if (!['https:', 'http:'].includes(u.protocol)) return ''; u.username = ''; u.password = ''; u.hash = ''; for (const name of [...u.searchParams.keys()]) if (/^(utm_|token$|auth$|session$|key$|signature$)/i.test(name)) u.searchParams.delete(name); return u.href; } catch { return ''; }
}
const X_HOSTS = new Set(['x.com','www.x.com','mobile.x.com','twitter.com','www.twitter.com','mobile.twitter.com']);
export function canonicalizeSourceUrl(value) {
  const safe=safeUrl(value);if(!safe)return '';
  const url=new URL(safe);if(!X_HOSTS.has(url.hostname))return safe;
  const tweet=url.pathname.match(/^\/([a-z0-9_]+)\/status\/(\d+)(?:\/(?:photo|video)(?:\/.*)?|\/(?:analytics|quotes|likes|retweets))?\/?$/i);
  if(tweet)return `https://x.com/${tweet[1].toLowerCase()}/status/${tweet[2]}`;
  url.hostname='x.com';return url.href;
}
export function sourceOriginKey(value) {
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

export const MAX_COMPONENTS=10;
export const COMPONENT_LIMITS=Object.freeze({word:160,ipaUK:160,ipaUS:160,partOfSpeech:120,meaning:400});
export function cleanComponents(value) {
  if(!Array.isArray(value))return [];
  const bounded=(v,key)=>typeof v==='string'?norm(v).slice(0,COMPONENT_LIMITS[key]):'';
  const components=[];
  for(const raw of value.slice(0,MAX_COMPONENTS)){
    const word=typeof raw?.word==='string'?norm(raw.word):'';
    if(!word||word.length>COMPONENT_LIMITS.word)continue;
    components.push({word,ipaUK:normalizeIpa(raw.ipaUK),ipaUS:normalizeIpa(raw.ipaUS),partOfSpeech:bounded(raw.partOfSpeech,'partOfSpeech'),meaning:bounded(raw.meaning,'meaning')});
  }
  return components;
}
export function joinComponentIpa(components,accent) {
  const ipa=components.map(c=>normalizeIpa(c[accent]));
  return ipa.every(Boolean)?normalizeIpa(ipa.map(v=>v.slice(1,-1)).join(' ')):'';
}

const pronunciation='(?:(?:英式(?:(?:、|和|与|及)美式)?|美式|英美(?:两种)?)\\s*)?(?:IPA|音标|读音|发音)';
const pronunciationSubject='(?:(?:(?:此|该|这个|这项|上述|这家)?(?:表达|词语|短语|单词|词|缩写|名称|公司名称|机构名称|专名|专有名词|人名|品牌)(?:的)?|[a-z\\d \'’_-]+\\s*的)\\s*)?';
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

const sentenceSegmenter=new Intl.Segmenter('en',{granularity:'sentence'});
const PREFIX_ABBREVIATION=/(?:^|[^\p{L}\p{N}])(?:Mr|Mrs|Ms|Dr|Prof|vs|e\.g|i\.e)\.$/iu;
const ABBREVIATION=/(?:^|[^\p{L}\p{N}])(?:Sr|Jr|St|etc|No|Fig|Inc|Ltd|Corp|Co|U\.S|U\.K)\.$/iu;
const INITIAL=/(?:^|[^\p{L}\p{N}])[A-Z]\.$/u;
const NEW_SENTENCE=/^(?:I|He|She|It|Its|We|They|The|This|That|These|Those|Then|Next|However|Meanwhile|But|And|Another|Afterwards?|In|On|At|For|When|After|Before)\b/u;
function isFalseSentenceBreak(text,index) {
  const left=text.slice(0,index),right=text.slice(index),tail=left.trimEnd(),head=right.trimStart();
  if(/\n[^\S\n]*\n/u.test(left.slice(tail.length)+right.slice(0,right.length-head.length)))return false;
  if(left===tail&&/\d\.$/u.test(tail)&&/^\d/u.test(right))return true; // split inside a decimal or version
  if(!/^[\p{L}\p{N}]/u.test(head))return false;
  const suffix=tail.slice(-16);
  return PREFIX_ABBREVIATION.test(suffix)||
    (ABBREVIATION.test(suffix)||INITIAL.test(suffix))&&(!NEW_SENTENCE.test(head)||/^[A-Z]\./u.test(head));
}
export function extractSentence(text,start,end,maxLen=2200) {
  const input=String(text??''),length=input.length;
  const clamp=(v,min,max)=>Math.max(min,Math.min(max,Math.trunc(v)||0));
  const from=clamp(start,0,length),to=clamp(end,from,length),limit=clamp(maxLen,0,length);
  if(!length||!limit)return '';
  // An undersized caller-supplied limit cannot contain the whole selection.
  if(to-from>=limit)return norm(input.slice(from,from+limit));
  const segments=sentenceSegmenter.segment(input);
  const first=segments.containing(Math.min(from,length-1)),last=segments.containing(Math.min(Math.max(from,to-1),length-1));
  let lo=first.index,hi=last.index+last.segment.length;
  while(lo>0&&isFalseSentenceBreak(input,lo))lo=segments.containing(lo-1).index;
  while(hi<length&&isFalseSentenceBreak(input,hi)){const next=segments.containing(hi);hi=next.index+next.segment.length;}
  if(hi-lo>limit){lo=Math.max(lo,Math.min(hi-limit,from-Math.floor((limit-(to-from))/2)));hi=lo+limit;}
  return norm(input.slice(lo,hi));
}

const lexicalTokens=value=>keyOf(value).replace(/’/gu,"'").replace(/[\u2010-\u2015]/gu,'-').match(/[\p{L}\p{M}\p{N}]+(?:['-][\p{L}\p{M}\p{N}]+)*/gu)||[];
function regularInflection(base,word) {
  if(!/^[a-z]{2,}$/u.test(base))return false;
  const consonantY=/[^aeiou]y$/u.test(base),stem=consonantY?base.slice(0,-1)+'i':base;
  const doubled=/[^aeiou][aeiou][bcdfgklmnprstz]$/u.test(base)?base+base.at(-1):null;
  return word===(consonantY?stem+'es':/(?:s|x|z|ch|sh|o)$/u.test(base)?base+'es':base+'s')||
    word===(base.endsWith('e')?base+'d':stem+'ed')||word===(base.endsWith('ie')?base.slice(0,-2)+'ying':base.replace(/[^e]e$/u,s=>s[0])+'ing')||
    !!doubled&&(word===doubled+'ed'||word===doubled+'ing');
}
export function matchRetainedTokens(selected,components,{allowInflection=true}={}) {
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
  if(!allowInflection||tokens.length!==1)return [];
  const inflected=components.filter((_,i)=>regularInflection(words[i],tokens[0])||regularInflection(tokens[0],words[i]));
  return inflected.length===1?inflected:[];
}
export function validateEndpoint(value, { bridge = false } = {}) {
  const u = new URL(value); if (u.username || u.password || u.search || u.hash) throw new Error('连接地址不能包含账号、密码、查询参数或片段。');
  if (bridge ? u.protocol !== 'http:' || u.hostname !== '127.0.0.1' : u.protocol !== 'https:' && !(u.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(u.hostname))) throw new Error(bridge ? '本机连接只允许 http://127.0.0.1。' : '模型地址需要 HTTPS；本机服务可使用 HTTP。');
  return u.href.replace(/\/$/, '');
}
export function sanitizeRequest(input) {
  if (!input || !['term', 'passage'].includes(input.kind)) throw new Error('请选择要解释的表达或句段。');
  const selected = norm(input.selected); if (!selected || selected.length > 1600) throw new Error('请选择 1–1600 个字符；内容过长时请分段查询。');
  const sentence = norm(input.sentence).slice(0, 2200);
  const context = norm(input.context || sentence || selected).slice(0, 3200);
  return { kind: input.kind, selected, sentence: sentence || selected, context, before:norm(input.before).slice(-400),after:norm(input.after).slice(0,400),source: { url: safeUrl(input.source?.url), title: norm(input.source?.title).slice(0, 240) }, entryId: typeof input.entryId === 'string' ? input.entryId.slice(0, 80) : '' };
}
export async function digest(value) { const bytes = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(value)); return [...new Uint8Array(bytes)].map(x => x.toString(16).padStart(2, '0')).join(''); }
export function providerIdentity(s) { return JSON.stringify([s.mode, s.mode==='oauth'?s.oauthModel||s.model||'':s.model||'', s.mode==='oauth'?'https://api.openai.com/v1':s.baseUrl, s.mode==='oauth'?'responses':s.protocol, 'explanation-v2',...(s.mode==='oauth'?[s.oauthProfileId||'']:s.apiKeyId?[s.apiKeyId]:[])]); }
export async function contextKey(request, provider = '') { return digest(JSON.stringify([request.kind, keyOf(request.selected), norm(request.sentence), norm(request.context),norm(request.before),norm(request.after),request.source.url, provider])); }
export function surroundings(context,surface,hint=''){const text=norm(context),needle=norm(surface);const positions=[];let i=-1;while((i=text.toLowerCase().indexOf(needle.toLowerCase(),i+1))>=0){if(!hint||norm(text.slice(0,i)).endsWith(norm(hint).slice(-100)))positions.push(i);if(!needle)break;}if(positions.length!==1)return null;const at=positions[0];return {before:norm(text.slice(0,at)).slice(-400),after:norm(text.slice(at+needle.length)).slice(0,400)};}
export function errorText(error) { return String(error?.message || error || '请求未完成。').replace(/(?:sk-[\w-]{8,}|Bearer\s+\S+|eyJ[\w-]+\.[\w-]+\.[\w-]+)/gi, '[已隐藏]').slice(0, 500); }
export function sourceLabel(source) { try { return new URL(source.url).hostname.replace(/^www\./, ''); } catch { return source.title || '原文'; } }
export function emptyLibrary() { return { version: VERSION, entries: [], contexts: [], snippets: [] }; }
export function expressionKind(expression){const canonical=norm(expression.canonical);return expression.kind==='word'&&/[\p{L}\p{N}][\-\u2010-\u2015][\p{L}\p{N}]/u.test(canonical)?'compound':expression.kind;}

// Reattach only an unambiguous occurrence in an unchanged context. Never mark
// every spelling of a submitted word or guess a new position after text edits.
export function locateOccurrence(text,request){
 if(text.normalize('NFC')!==text)return null;
 const clean=[],offsets=[];let space=false;
 for(let i=0;i<text.length;i++){if(/\s/u.test(text[i])){if(!space){clean.push(' ');offsets.push(i);}space=true;}else{space=false;clean.push(text[i]);offsets.push(i);}}
 let normalized=clean.join('');if(normalized.startsWith(' ')){normalized=normalized.slice(1);offsets.shift();}normalized=normalized.trimEnd();
 const context=norm(request.context),needle=norm(request.selected);if(!needle||!context||!normalized.includes(context))return null;
 const hits=[];let at=-1;while((at=normalized.toLowerCase().indexOf(needle.toLowerCase(),at+1))>=0){const before=norm(normalized.slice(0,at)).slice(-400),after=norm(normalized.slice(at+needle.length)).slice(0,400);if(before===norm(request.before)&&after===norm(request.after))hits.push({start:offsets[at],end:offsets[at+needle.length-1]+1});}
 return hits.length===1?hits[0]:null;
}
// A boundary suggestion must contain the submitted occurrence, including when
// it expands to the left. Trimming only outer punctuation is also allowed. A matching phrase elsewhere is not evidence.
export function expandSelection(request,surface){const context=norm(request.context),selected=norm(surface),original=locateOccurrence(context,request);if(!selected||!original)return null;const positions=[];let at=-1;while((at=context.toLowerCase().indexOf(selected.toLowerCase(),at+1))>=0)if(at<=original.start&&at+selected.length>=original.end||at>=original.start&&at+selected.length<=original.end&&/^[\s\p{P}]*$/u.test(context.slice(original.start,at)+context.slice(at+selected.length,original.end)))positions.push(at);if(positions.length!==1)return null;const start=positions[0];return {...request,selected,before:norm(context.slice(0,start)).slice(-400),after:norm(context.slice(start+selected.length)).slice(0,400)};}

// Hyphens separate exact lexical components; they do not license guessed inflections.
export const WORD_CHAR = /[\p{L}\p{N}_'’]/u;
const wordChar = c => !!c && WORD_CHAR.test(c);
const invisible = /[\u00ad\u200b\ufeff]/u;
const invisibles = new RegExp(invisible.source, 'gu');
const matchChar=c=>/[\u2010-\u2015]/u.test(c)?'-':c.toLowerCase();
export function makeMatcher(entries) {
  const root = new Map();
  for (const entry of entries) {
    if (entry.paused) continue;
    const aliases = new Set([entry.canonical, ...(entry.aliases || [])].map(value => norm(String(value ?? '').replace(invisibles, ''))));
    for (const alias of aliases) {
      if (!alias || alias.length > 150) continue;
      let node = root;
      for (const original of alias) {
        const c = matchChar(original);
        if (!node.has(c)) node.set(c, new Map());
        node = node.get(c);
      }
      if (!node.has(null)) node.set(null, []);
      const terminal = node.get(null);
      if (!terminal.some(other => other.id === entry.id)) terminal.push(entry);
    }
  }
  return text => {
    // Keep normalized characters separate from their original UTF-16 DOM offsets.
    const haystack = [], offsets = [], matches = [];
    let offset = 0, inSpace = false;
    for (const c of text) {
      const start = offset;
      offset += c.length;
      if (invisible.test(c)) continue;
      const space = /\s/u.test(c);
      if (!space || !inSpace) {
        haystack.push(space ? ' ' : matchChar(c));
        offsets.push(start);
      }
      inSpace = space;
    }
    for (let i = 0; i < haystack.length; i++) {
      if (wordChar(haystack[i - 1])) continue;
      let node = root;
      for (let j = i; j < haystack.length; j++) {
        node = node.get(haystack[j]);
        if (!node) break;
        const terminal = node.get(null);
        if (!terminal || wordChar(haystack[j + 1])) continue;
        const last = offsets[j], end = last + (text.codePointAt(last) > 0xffff ? 2 : 1);
        for (const entry of terminal) matches.push({start:offsets[i],end,entry});
      }
    }
    // The stable sort keeps the original entry order for identical ranges.
    return matches.sort((a,b) => a.start-b.start || b.end-a.end);
  };
}

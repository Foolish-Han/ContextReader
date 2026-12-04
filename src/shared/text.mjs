export const norm = value => String(value ?? '').normalize('NFC').replace(/\s+/gu, ' ').trim();
export const keyOf = value => norm(value).toLocaleLowerCase('en-US');

const LETTER = /[\p{L}\p{M}\p{N}_]/u;
const ATOM = /[\p{L}\p{M}\p{N}_]+(?:['’ʼ][\p{L}\p{M}\p{N}_]+)*/gu;
const APOSTROPHE = /['’ʼ]/u;
const HYPHEN = /[\u2010\u2011]/gu;
const INVISIBLE = /[\u00ad\u200b\ufeff]/u;
const INVISIBLES = /[\u00ad\u200b\ufeff]/gu;

// Em/en dashes separate text; they are not interchangeable with a hyphen.
export const formText = value => norm(String(value ?? '').replace(INVISIBLES, '')).replace(HYPHEN, '-').replace(/[’ʼ]/gu, "'");
export const formKey = value => keyOf(formText(value));
const typographic = c => c.replace(HYPHEN,'-').replace(APOSTROPHE,"'");
export const PREFIX_ABBREVIATION=/(?:^|[^\p{L}\p{N}])(?:Mr|Mrs|Ms|Dr|Prof|vs|e\.g|i\.e)\.$/iu;
export const ABBREVIATION=/(?:^|[^\p{L}\p{N}])(?:Sr|Jr|St|etc|No|Fig|Inc|Ltd|Corp|Co|U\.S|U\.K)\.$/iu;
export const INITIAL=/(?:^|[^\p{L}\p{N}])[A-Z]\.$/u;
const graphemes = new Intl.Segmenter('en', {granularity:'grapheme'});

function* units(text) {
  if (text.normalize('NFC') !== text) {
    for (const {segment,index} of graphemes.segment(text)) yield [segment.normalize('NFC'),index,index+segment.length];
  } else {
    let offset=0;
    for (const char of text) { const start=offset;offset+=char.length;yield [char,start,offset]; }
  }
}

// Map normalized UTF-16 offsets back to original text. This also handles a
// combining mark in a different DOM text node from the letter it belongs to.
export function normalizeMap(source, {lexical=false}={}) {
  const chars=[],starts=[],ends=[];
  for (const [unit,start,end] of units(source)) {
    if(lexical&&INVISIBLE.test(unit))continue;
    const space=/^\s+$/u.test(unit);
    if(space&&!chars.length)continue;
    if(space&&chars.at(-1)===' '){ends[ends.length-1]=end;continue;}
    const value=space?' ':lexical?typographic(unit):unit;
    for(let i=0;i<value.length;i++){chars.push(value[i]);starts.push(start);ends.push(end);}
  }
  if(chars.at(-1)===' '){chars.pop();starts.pop();ends.pop();}
  return {text:chars.join(''),starts,ends};
}
const charAt=(text,index)=>index>=0&&index<text.length?String.fromCodePoint(text.codePointAt(index)):'';
const charBefore=(text,index)=>charAt(text,index-(text.charCodeAt(index-1)>=0xdc00&&text.charCodeAt(index-1)<=0xdfff?2:1));
const inner=(c,other)=>LETTER.test(c)||APOSTROPHE.test(c)&&LETTER.test(other);
function wholeAt(text,start,end) {
  const left=charBefore(text,start),right=charAt(text,end);
  return !inner(left,charBefore(text,start-left.length))&&!inner(right,charAt(text,end+right.length));
}
const escapePattern=text=>text.replace(/[.*+?^${}()|[\]\\]/gu,'\\$&');
function* positions(text,needle) {
  if(!needle)return;
  // Lookahead retains overlapping occurrences; /iu keeps indices in source
  // coordinates even when lowercasing a Unicode character changes its length.
  for(const match of text.matchAll(new RegExp(`(?=(${escapePattern(needle)}))`,'giu')))yield match.index;
}
function mappedSpan(map,start,end) {
  if(start<0||end>map.text.length||start>=end)return null;
  // Never split a surrogate pair or grapheme normalized from several code points.
  if(map.starts[start]===map.starts[start-1]||map.ends[end-1]===map.ends[end])return null;
  return {start:map.starts[start],end:map.ends[end-1]};
}
export function literalRanges(text, surface, {whole=true}={}) {
  const needle=formText(surface),spans=[];
  if(!needle)return spans;
  const map=normalizeMap(text,{lexical:true});
  for(const start of positions(map.text,needle)){
    const end=start+needle.length;
    const span=(!whole||wholeAt(map.text,start,end))&&mappedSpan(map,start,end);
    if(span)spans.push(span);
  }
  return spans;
}
export function selectionEdges(text,start,end) {
  return {before:norm(text.slice(0,start)).slice(-400),after:norm(text.slice(end)).slice(0,400)};
}
export function locateOccurrence(text,request){
  const normalized=norm(text),context=norm(request.context),needle=norm(request.selected);
  if(!needle||!context||!normalized.includes(context))return null;
  const before=norm(request.before),after=norm(request.after),map=text===normalized?null:normalizeMap(text);
  let found=null;
  for(const start of positions(normalized,needle)){
    const end=start+needle.length,edges=selectionEdges(normalized,start,end);
    if(edges.before!==before||edges.after!==after)continue;
    const span=map?mappedSpan(map,start,end):{start,end};
    if(!span)continue;
    if(found)return null;
    found=span;
  }
  return found;
}
function withRange(request,text,{start,end}) {
  return {...request,selected:norm(text.slice(start,end)),...selectionEdges(text,start,end)};
}

// Complete only a clipped lexical atom, before asking the model. A complete
// component of a hyphenated expression is a valid deliberate selection.
export function completeTermSelection(request){
  if(request.kind!=='term'||!request.context)return request;
  const text=norm(request.context),span=locateOccurrence(text,request);
  if(!span)return request;
  let {start,end}=span;
  const map=INVISIBLE.test(text)?normalizeMap(text,{lexical:true}):null;
  for(const match of (map?.text||text).matchAll(ATOM)){
    const lo=match.index,hi=lo+match[0].length,atom=map?mappedSpan(map,lo,hi):{start:lo,end:hi};
    if(!atom)continue;
    if(atom.start<start&&start<atom.end)start=atom.start;
    if(atom.start<end&&end<atom.end)end=atom.end;
    if(atom.start>=end)break;
  }
  const wrappers={'"':'"',"'":"'",'“':'”','‘':'’','(':')','[':']','«':'»'};
  function trimTerminal(){
    while(end-start>1&&/[,;:!?，；：！？]/u.test(text[end-1]))end--;
    const selected=text.slice(start,end);
    if(selected.endsWith('.')&&!selected.endsWith('..')&&!PREFIX_ABBREVIATION.test(selected)&&!ABBREVIATION.test(selected)&&!INITIAL.test(selected))end--;
  }
  // Strip sentence punctuation and matched wrappers, not lexical punctuation
  // such as the periods in U.S. or the symbols in C++, C# and .NET.
  trimTerminal();
  if(wrappers[text[start]]===text[end-1]&&end-start>2){start++;end--;trimTerminal();}
  return (start!==span.start||end!==span.end)&&end-start<=160&&LETTER.test(text.slice(start,end))?withRange(request,text,{start,end}):request;
}

// A model may add real adjacent text or remove wrapping punctuation, but
// it cannot relocate the selection or discard any of its lexical content.
export function expandSelection(request,surface){
  const text=norm(request.context),original=locateOccurrence(text,request);
  if(!original)return null;
  const spans=literalRanges(text,surface).filter(({start,end})=>{
    const prefix=start>original.start?text.slice(original.start,start):'',suffix=end<original.end?text.slice(end,original.end):'';
    return start<original.end&&end>original.start&&!prefix.endsWith('.')&&/^[\s.,;:!?'"“”‘’()[\]{}«»…，。！？；：]*$/u.test(prefix+suffix);
  });
  return spans.length===1?withRange(request,text,spans[0]):null;
}

// The trie contains whole saved forms, not inferred stems. Offsets are always
// those of the page, including inline typography or invisible formatting.
export function makeMatcher(entries) {
  const root=new Map();
  for(const entry of entries){
    if(entry.paused)continue;
    for(const alias of new Set((entry.forms??[entry.canonical,...(entry.aliases||[])]).map(formKey))){
      if(!alias||alias.length>240)continue;
      let node=root;
      for(const char of alias){
        if(!node.has(char))node.set(char,new Map());
        node=node.get(char);
      }
      if(!node.has(null))node.set(null,[]);
      const terminal=node.get(null);
      if(!terminal.some(other=>other.id===entry.id))terminal.push(entry);
    }
  }
  if(!root.size)return ()=>[];
  return text=>{
    const tokens=[],starts=[],ends=[],matches=[];
    let space=false;
    for(const [unit,start,end] of units(text)){
      if(INVISIBLE.test(unit))continue;
      const isSpace=/^\s+$/u.test(unit);
      if(isSpace&&space){ends[ends.length-1]=end;continue;}
      for(const c of (isSpace?' ':typographic(unit).toLowerCase())){
        tokens.push(c);starts.push(start);ends.push(end);
      }
      space=isSpace;
    }
    for(let i=0;i<tokens.length;i++){
      if(starts[i]===starts[i-1]||inner(tokens[i-1]||'',tokens[i-2]||''))continue;
      let node=root;
      for(let j=i;j<tokens.length;j++){
        node=node.get(tokens[j]);
        if(!node)break;
        const terminal=node.get(null);
        if(!terminal||ends[j]===ends[j+1]||inner(tokens[j+1]||'',tokens[j+2]||''))continue;
        for(const entry of terminal)matches.push({start:starts[i],end:ends[j],entry});
      }
    }
    return matches.sort((a,b)=>a.start-b.start||b.end-a.end);
  };
}

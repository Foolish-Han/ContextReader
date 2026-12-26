import {norm,keyOf,entryTargetLang,textLocale,selectionLanguage,matchesTargetScript,scriptGroup,isContinuous,hasElision,isAbbreviation,getSegmenter} from './languages.mjs';
export {norm,keyOf} from './languages.mjs';

export const ENTRY_STAGES=Object.freeze(['active','dimmed','internalized','paused']);
export function entryStage(entry){
  return ENTRY_STAGES.includes(entry?.stage)?entry.stage:entry?.paused?'paused':'active';
}

const LETTER = /[\p{L}\p{M}\p{N}_]/u;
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

function* units(text) {
  if (text.normalize('NFC') !== text) {
    for (const {segment,index} of getSegmenter('en','grapheme').segment(text)) yield [segment.normalize('NFC'),index,index+segment.length];
  } else {
    let offset=0;
    for (const char of text) { const start=offset;offset+=char.length;yield [char,start,offset]; }
  }
}

// Map normalized UTF-16 offsets back to original text. This also handles a
// combining mark in a different DOM text node from the letter it belongs to.
export function normalizeMap(source,options) {
  return finish(mapUnits(source,options));
}
function* mapUnits(source,{lexical=false,fold=false}={}) {
  const chars=[],starts=[],ends=[];
  let count=0;
  for (const [unit,start,end] of units(source)) {
    if(++count%2048===0)yield;
    if(lexical&&INVISIBLE.test(unit))continue;
    const space=/^\s+$/u.test(unit);
    if(space&&!chars.length)continue;
    if(space&&chars.at(-1)===' '){ends[ends.length-1]=end;continue;}
    let value=space?' ':lexical?typographic(unit):unit;
    // Supported locales share Unicode default casing. Map every expanded unit.
    if(fold)value=value.toLowerCase();
    for(let i=0;i<value.length;i++){chars.push(value[i]);starts.push(start);ends.push(end);}
  }
  if(chars.at(-1)===' '){chars.pop();starts.pop();ends.pop();}
  return {text:chars.join(''),starts,ends};
}
const charAt=(text,index)=>index>=0&&index<text.length?String.fromCodePoint(text.codePointAt(index)):'';
const charBefore=(text,index)=>charAt(text,index-(text.charCodeAt(index-1)>=0xdc00&&text.charCodeAt(index-1)<=0xdfff?2:1));
function joined(a,b){
  if(!LETTER.test(a)||!LETTER.test(b))return false;
  const left=scriptGroup(a),right=scriptGroup(b);
  return !left||!right||left===right;
}
function wholeAt(text,start,end,lang,words){
  const first=charAt(text,start),last=charBefore(text,end);
  if(isContinuous(lang)&&matchesTargetScript(first,lang)&&matchesTargetScript(last,lang)){
    if(end-start!==first.length)return true;
    // ICU splits some saved compounds; only single characters need its veto.
    const segments=words[lang]??=getSegmenter(lang,'word').segment(text);
    const part=segments.containing(start);
    return part.isWordLike&&part.index===start&&part.segment.length===first.length;
  }
  const left=charBefore(text,start),right=charAt(text,end);
  if(APOSTROPHE.test(left)&&!hasElision(text,start,lang)&&joined(charBefore(text,start-left.length),first))return false;
  if(APOSTROPHE.test(right)&&joined(last,charAt(text,end+right.length)))return false;
  return !joined(left,first)&&!joined(last,right);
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
export function literalRanges(text,surface,{whole=true,targetLanguage='en'}={}) {
  const needle=formText(surface),spans=[],words={};
  if(!needle)return spans;
  const map=normalizeMap(text,{lexical:true});
  for(const start of positions(map.text,needle)){
    const end=start+needle.length;
    const span=(!whole||wholeAt(map.text,start,end,targetLanguage,words))&&mappedSpan(map,start,end);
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
export function completeTermSelection(request,targetLanguage=request.targetLanguage){
  if(request.kind!=='term'||!request.context)return request;
  const text=norm(request.context),span=locateOccurrence(text,request);
  if(!span)return request;
  let {start,end}=span;
  const lang=textLocale(targetLanguage,request.selected,request.sentence||text);
  if(isContinuous(lang)){
    if(end-start<=16&&(lang==='ja'||end-start===charAt(text,start).length)){
      const words=getSegmenter(lang,'word').segment(text),first=words.containing(start),last=words.containing(end-1);
      if(first.isWordLike)start=first.index;
      if(last.isWordLike)end=last.index+last.segment.length;
    }
  }else{
    // Walk just the clipped edges. Keep contractions together but leave a
    // complete French/Italian article outside the selected lexical atom.
    const map=INVISIBLE.test(text)?normalizeMap(text,{lexical:true}):null,source=map?.text||text;
    let lo=map?map.starts.findIndex(i=>i>=start):start,hi=map?map.ends.findLastIndex(i=>i<=end)+1:end;
    if(lo>=0&&hi>lo){
      while(lo>0){
        const a=charBefore(source,lo),b=charAt(source,lo);
        if(APOSTROPHE.test(a)){
          const prefix=charBefore(source,lo-a.length);
          if(!joined(prefix,b)||hasElision(source,lo,targetLanguage==='auto'?'auto':lang))break;
          lo-=prefix.length;
        }else if(!joined(a,b))break;
        lo-=a.length;
      }
      while(hi<source.length){
        const a=charBefore(source,hi),b=charAt(source,hi);
        if(APOSTROPHE.test(b)){
          const next=charAt(source,hi+b.length);
          if(!joined(a,next))break;
          hi+=next.length;
        }else if(!joined(a,b))break;
        hi+=b.length;
      }
      start=map?map.starts[lo]:lo;end=map?map.ends[hi-1]:hi;
    }
  }
  const wrappers={'"':'"',"'":"'",'“':'”','‘':'’','(':')','[':']','«':'»','»':'«','„':'“','「':'」','『':'』','《':'》','【':'】','（':'）','¿':'?','¡':'!'};
  function trimTerminal(){
    while(end-start>1&&/[,;:!?，；：！？。、؟،]/u.test(text[end-1])&&wrappers[text[start]]!==text[end-1])end--;
    const selected=text.slice(start,end);
    if(selected.endsWith('.')&&!selected.endsWith('..')&&!PREFIX_ABBREVIATION.test(selected)&&!ABBREVIATION.test(selected)&&!INITIAL.test(selected)&&!isAbbreviation(selected,lang))end--;
  }
  // Strip sentence punctuation and matched wrappers, not lexical punctuation
  // such as the periods in U.S. or the symbols in C++, C# and .NET.
  trimTerminal();
  if(wrappers[text[start]]===text[end-1]&&end-start>2){start++;end--;trimTerminal();}
  return (start!==span.start||end!==span.end)&&end-start<=160&&LETTER.test(text.slice(start,end))?withRange(request,text,{start,end}):request;
}

// A model may add real adjacent text or remove wrapping punctuation, but
// it cannot relocate the selection or discard any of its lexical content.
export function expandSelection(request,surface,targetLanguage=request.targetLanguage){
  const text=norm(request.context),original=locateOccurrence(text,request);
  if(!original)return null;
  const spans=literalRanges(text,surface,{targetLanguage}).filter(({start,end})=>{
    const prefix=start>original.start?text.slice(original.start,start):'',suffix=end<original.end?text.slice(end,original.end):'';
    return start<original.end&&end>original.start&&!prefix.endsWith('.')&&/^[\s.,;:!?'"“”‘’()[\]{}«»…，。！？；：「」『』《》【】（）¿¡„、]*$/u.test(prefix+suffix);
  });
  return spans.length===1?withRange(request,text,spans[0]):null;
}

const objects=new Set('it them him her me us you this that these those something anything one myself himself herself themselves'.split(' '));
export const objectSlot=word=>objects.has(word);

// Printable ASCII with single spaces has identity offsets and needs neither
// Unicode normalization nor an offset array. Keep the full map for everything else.
const plainAscii=/^[!-~]+(?: [!-~]+)*$/u;
const indexKey=value=>typeof value==='string'&&plainAscii.test(value)?value.toLowerCase():formKey(value);
function* compileTrie(entries){
  const root=new Map();
  for(let at=0;at<entries.length;at++){
    if(at&&at%128===0)yield;
    const entry=entries[at],stage=entryStage(entry),lang=entryTargetLang(entry);
    if(stage==='paused'||stage==='internalized')continue;
    const suffix=lang==='en'&&entry.separable?indexKey(entry.canonical).slice(entry.canonical.indexOf(' ')):'';
    for(const form of entry.forms??[entry.canonical,...(entry.aliases||[])]){
      const alias=indexKey(form);
      if(!alias||alias.length>240)continue;
      if(!matchesTargetScript(alias,lang)&&(entry.targetLanguage||scriptGroup(charAt(alias,0))))continue;
      const split=alias.indexOf(' ');
      // An observed separated form already takes the same route as the
      // canonical phrase. A literal second hit would paint the pronouns.
      if(suffix&&alias.endsWith(suffix)&&alias.slice(split)!==suffix)continue;
      let node=root;
      for(let i=0;i<alias.length;i++){
        const char=alias[i];
        if(suffix&&i===split&&alias.slice(i)===suffix)node.separable=true;
        let child=node.get(char);
        if(!child)node.set(char,child=new Map());
        node=child;
      }
      const terminal=node.terminal??=[];
      if(terminal.length&&terminal[0].lang!==lang)terminal.multilingual=true;
      if(!terminal.some(other=>entries[other.at].id===entry.id))terminal.push({at,lang});
    }
  }
  return root;
}
function finish(steps){
  let step;
  do{step=steps.next();}while(!step.done);
  return step.value;
}
export function makeMatcher(entries,nativeLanguage){
  return bindTrie(finish(compileTrie(entries)),entries,nativeLanguage).matcher;
}

// Terminals store positions, not mutable entry objects. Fresh definitions,
// pronunciations and stages can thus use the same routes without stale metadata.
function bindTrie(root,entries,nativeLanguage){
  function* scan(text,languageAt,selectedLanguage){
    if(!root.size)return [];
    // Pause *within* long paragraphs, retaining offsets, language hints and
    // phrase boundaries rather than cutting the source into independent strings.
    const map=/[^\x20-\x7e]|  /u.test(text)?yield* mapUnits(text,{lexical:true,fold:true}):null;
    const tokens=map?map.text:text.toLowerCase(),matches=[],words={};
    const startAt=i=>map?map.starts[i]:i,endAt=i=>map?map.ends[i]:i+1;
    let sentences;
    const languageFor=(terminal,i,j)=>{
      // Explicit selections already used the surrounding sentence, which is
      // unavailable when the trie is called with just the selected word.
      if(selectedLanguage)return selectedLanguage;
      const languageHint=languageAt?.(startAt(i));
      if(!terminal.multilingual&&(!languageHint||languageHint===terminal[0].lang))return '';
      const selected=tokens.slice(i,j+1);
      if(!terminal.multilingual&&!matchesTargetScript(selected,languageHint))return '';
      sentences??=getSegmenter('en','sentence').segment(text);
      const sentence=sentences.containing(startAt(i)).segment;
      return selectionLanguage({selected,sentence,languageHint},nativeLanguage);
    };
    for(let i=0;i<tokens.length;i++){
      if(i&&i%2048===0)yield;
      if(map&&map.starts[i]===map.starts[i-1])continue;
      let node=root;
      for(let j=i;j<tokens.length;j++){
        node=node.get(tokens[j]);
        if(!node)break;
        if(node.separable&&tokens[j+1]===' '){
          let slot=j+2;
          for(let n=0;n<2;n++){
            const space=tokens.indexOf(' ',slot);
            if(space<0||!objectSlot(tokens.slice(slot,space)))break;
            let tail=node;
            for(let k=space;k<tokens.length;k++){
              tail=tail.get(tokens[k]);if(!tail)break;
              const candidates=tail.terminal;
              if(!candidates||map&&map.ends[k]===map.ends[k+1])continue;
              const hint=languageFor(candidates,i,k);
              if(hint&&hint!=='en')continue;
              for(const {at,lang} of candidates){
                const entry=entries[at];
                if(!entry.separable||lang!=='en'||!wholeAt(tokens,i,k+1,lang,words))continue;
                matches.push({start:startAt(i),end:endAt(k),entry,parts:[
                  {start:startAt(i),end:endAt(j)},{start:startAt(space+1),end:endAt(k)},
                ]});
              }
            }
            slot=space+1;
          }
        }
        const terminal=node.terminal;
        if(!terminal||map&&map.ends[j]===map.ends[j+1])continue;
        const hint=languageFor(terminal,i,j);
        for(const {at,lang} of terminal)if((!hint||lang===hint)&&wholeAt(tokens,i,j+1,lang,words))matches.push({start:startAt(i),end:endAt(j),entry:entries[at]});
      }
    }
    return matches.sort((a,b)=>a.start-b.start||b.end-a.end);
  }
  return {scan,matcher:(text,languageAt,selectedLanguage)=>finish(scan(text,languageAt,selectedLanguage))};
}

export function readingIndex(entries,targetLanguage,nativeLanguage){
  return finish(buildReadingIndex(entries,targetLanguage,nativeLanguage));
}
function sameRoutes(a,b){
  return a.id===b.id&&a.canonical===b.canonical&&a.targetLanguage===b.targetLanguage&&a.separable===b.separable&&
    entryStage(a)===entryStage(b)&&a.forms&&b.forms&&a.forms.length===b.forms.length&&a.forms.every((form,i)=>form===b.forms[i]);
}
export function* buildReadingIndex(entries,targetLanguage,nativeLanguage,previous){
  const reuse=previous?.entries.length===entries.length&&entries.every((entry,i)=>sameRoutes(entry,previous.entries[i]));
  const trie=reuse?previous.trie:yield* compileTrie(entries);
  const {scan,matcher}=bindTrie(trie,entries,nativeLanguage);
  // Explicit selections alone may reopen a retired expression.
  let retired;
  function select(original){
    const request=completeTermSelection(original,targetLanguage);
    if(request.kind!=='term')return request;
    const lang=targetLanguage==='auto'?selectionLanguage(request,nativeLanguage):'';
    const exact=match=>match(request.selected,undefined,lang==='auto'?'':lang).filter(m=>m.start===0&&m.end===request.selected.length);
    let matches=exact(matcher);
    if(!matches.length){
      retired??=makeMatcher(entries.filter(e=>entryStage(e)==='internalized').map(e=>({...e,stage:'active'})),nativeLanguage);
      matches=exact(retired);
    }
    return matches.length===1?{...request,entryId:matches[0].entry.id}:request;
  }
  return {matcher,scan,select,entries,trie};
}

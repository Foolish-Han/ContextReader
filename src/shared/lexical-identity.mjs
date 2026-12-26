import inflectors from 'en-inflectors';
import {expressionKind} from './core.mjs';
import {completeTermSelection,formKey,norm,objectSlot} from './text.mjs';
import {entryTargetLang,matchesTargetScript,normalizeTargetLanguage} from './languages.mjs';

const {Inflectors,infinitives}=inflectors;
const parts=value=>formKey(value).split(/[ -]/u);
const simple=/^[a-z]{2,}$/u;
const posOf=value=>({
  noun:/名词|专名|\bnouns?\b/i.test(value||''),
  verb:/动词|\bverbs?\b/i.test(value||''),
  adj:/形容词|\b(?:adjective|adj)\b/i.test(value||''),
});

function inflection(base,surface,pos) {
  const allowed=posOf(pos),any=!Object.values(allowed).some(Boolean);
  if(allowed.noun&&/^([a-z]+)(?:'s|(?<=s)')$/u.test(surface)){
    const owner=surface.replace(/'s$|'$/u,'');
    return owner===base||inflection(base,owner,'noun');
  }
  if(!simple.test(base)||!simple.test(surface))return false;
  const word=new Inflectors(base);
  // A reverse check excludes singular/mass nouns that merely look plural.
  if((any||allowed.noun)&&word.toPlural()===surface&&new Inflectors(surface).toSingular()!==surface)return true;
  if(allowed.verb||any&&Object.hasOwn(infinitives,base)){
    if([word.toPast(),word.toPastParticiple(),word.toGerund(),word.toPresentS()].includes(surface))return true;
    // The forward table may list only one spelling (e.g. traveled/travelled).
    if(/(?:ed|ing)$/u.test(surface)&&new Inflectors(surface).toPresent()===base)return true;
  }
  return allowed.adj&&[word.comparative(),word.superlative()].includes(surface);
}

const particle=/^(?:up|down|out|off|on|in|back|away|over|through|apart|aside|along|around|about|into|together)$/u;
function verbPhrase(canonical,pos,firstPos){
  if(!/^[a-z]+(?: [a-z]+)+$/u.test(canonical))return;
  const [head,...tail]=canonical.split(' '),tag=posOf(firstPos||pos);
  if(tag.noun||tag.adj||!tag.verb&&!Object.hasOwn(infinitives,head)||['be','do','have'].includes(head))return;
  return {head,tail,separable:tail.length<=3&&particle.test(tail[0])};
}

// Compile verbs once per library index. No inflector tables in article scripts,
// and generated forms never enter aliases, backups or the sync envelope.
export function phraseIndex(entry,forms){
  if(!forms.length||entryTargetLang(entry)!=='en'||entry.kind!=='phrase')return {forms};
  const phrase=verbPhrase(entry.canonical,entry.partOfSpeech,entry.components?.[0]?.partOfSpeech);
  if(!phrase)return {forms};
  const {head,tail,separable}=phrase,word=new Inflectors(head),suffix=' '+tail.join(' ');
  const all=new Set(forms.map(formKey));
  for(const inflected of [word.toPresentS(),word.toPast(),word.toPastParticiple(),word.toGerund()]){
    if(simple.test(inflected))all.add(inflected+suffix);
  }
  return {forms:[...all],separable};
}

export function sameLexicalForm(canonical,surface,pos,lang='en') {
  const left=formKey(canonical),right=formKey(surface);
  if(!left||!right)return false;
  if(left===right)return true;
  if(lang!=='en'){
    if(lang==='zh'||!matchesTargetScript(left,lang)||!matchesTargetScript(right,lang))return false;
    if(lang==='ja'){
      if(left.length>right.length+4)return false;
      return /[\p{Script=Hiragana}\p{Script=Katakana}]/u.test(left[0])&&left[0]===right[0]||
        [...left].some(c=>/\p{Script=Han}/u.test(c)&&right.includes(c));
    }
    return parts(left).length===parts(right).length;
  }
  const a=parts(left),b=parts(right);
  if(a.length!==b.length){
    const phrase=verbPhrase(canonical,pos),gap=b.length-a.length;
    return !!phrase?.separable&&gap>=1&&gap<=2&&!right.includes('-')&&
      b.slice(1,1+gap).every(objectSlot)&&phrase.tail.every((word,i)=>word===b[1+gap+i])&&
      (phrase.head===b[0]||inflection(phrase.head,b[0],'verb'));
  }
  return a.every((word,i)=>word&&b[i]&&(word===b[i]||inflection(word,b[i],a.length===1?pos:i===0&&posOf(pos).verb?'verb':'')));
}

export function termIdentity(expression,selected,{targetLanguage=expression.targetLanguage}={}) {
  const canonical=norm(expression.canonical),surface=norm(selected),lang=normalizeTargetLanguage(targetLanguage);
  if(sameLexicalForm(canonical,surface,expression.partOfSpeech,lang)){
    return {...expression,canonical,surface,kind:expressionKind({...expression,canonical})};
  }
  // The contextual answer concerns the original text. Lexical metadata about
  // the model's different headword (IPA/definition/components) does not.
  return {...expression,canonical:surface,surface,kind:expressionKind({canonical:surface}),
    ...(lang==='en'?{ipa:'',ipaUK:'',ipaUS:''}:{reading:'',readingKind:'',romanization:''}),partOfSpeech:'',components:[],baseMeanings:[]};
}

export function restoredTermOccurrence(entry,context) {
  if(entryTargetLang(entry)!=='en'||!sameLexicalForm(entry.canonical,context.selected))return null;
  const request={...context,kind:'term'},full=completeTermSelection(request);
  return full!==request&&sameLexicalForm(entry.canonical,full.selected)?full:null;
}

// Before the boundary check, a model could store “designed to” under “design”.
// Repair a name only with a single coherent full expression and no evidence
// that this entry was also used for the standalone word.
export function collapsedPhrase(entry,contexts) {
  if(entryTargetLang(entry)!=='en'||entry.kind!=='phrase'||expressionKind(entry)!=='word')return null;
  const canonical=entry.canonical;
  if(contexts.some(c=>sameLexicalForm(canonical,c.selected)))return null;
  const expanded=[...new Map([...(entry.aliases||[]),...contexts.map(c=>c.selected)].map(form=>[formKey(form),norm(form)])).values()]
    .filter(form=>form.length<=160&&parts(form).length>1&&parts(form).some(token=>sameLexicalForm(canonical,token)));
  return expanded.length?{name:expanded.find(base=>expanded.every(form=>sameLexicalForm(base,form)))||''}:null;
}

export function lexicalEntry(entry,contexts) {
  const repaired=collapsedPhrase(entry,contexts)?.name;
  return repaired?{...entry,canonical:repaired,kind:expressionKind({canonical:repaired})}:
    {...entry,kind:expressionKind(entry)};
}

export function paintForms(raw,entry,contexts) {
  // A legacy single-word phrase without enough evidence to recover its scope
  // is still readable in history, but is not evidence to mark the bare word.
  const lang=entryTargetLang(entry);
  if(lang==='en'&&raw.kind==='phrase'&&expressionKind(raw)==='word'&&entry.canonical===raw.canonical&&
     !contexts.some(c=>sameLexicalForm(raw.canonical,c.selected)))return [];
  if(!contexts.length&&!entry.aliases?.length)return [entry.canonical];
  const known=new Map();
  function remember(form){
    const key=formKey(form);
    if(!known.has(key)&&sameLexicalForm(entry.canonical,form,entry.partOfSpeech,lang))known.set(key,form);
  }
  remember(entry.canonical);
  for(const alias of entry.aliases||[])remember(alias);
  for(const context of contexts)remember(restoredTermOccurrence(entry,context)?.selected||context.selected);
  return [...known.values()];
}

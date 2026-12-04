import inflectors from 'en-inflectors';
import {expressionKind} from './core.mjs';
import {completeTermSelection,formKey,norm} from './text.mjs';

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

// The reader/model already saw this form. Inflection is a validation step,
// never a source of speculative aliases to paint on pages.
export function sameLexicalForm(canonical,surface,pos) {
  const left=formKey(canonical),right=formKey(surface);
  if(!left||!right)return false;
  if(left===right)return true;
  const a=parts(left),b=parts(right);
  return a.length===b.length&&a.every((word,i)=>word&&b[i]&&(word===b[i]||inflection(word,b[i],a.length===1?pos:'')));
}

export function termIdentity(expression,selected) {
  const canonical=norm(expression.canonical),surface=norm(selected);
  if(sameLexicalForm(canonical,surface,expression.partOfSpeech)){
    return {...expression,canonical,surface,kind:expressionKind({...expression,canonical})};
  }
  // The contextual answer concerns the original text. Lexical metadata about
  // the model's different headword (IPA/definition/components) does not.
  return {...expression,canonical:surface,surface,kind:expressionKind({canonical:surface}),
    ipa:'',ipaUK:'',ipaUS:'',partOfSpeech:'',components:[],baseMeanings:[]};
}

export function restoredTermOccurrence(entry,context) {
  if(!sameLexicalForm(entry.canonical,context.selected))return null;
  const request={...context,kind:'term'},full=completeTermSelection(request);
  return full!==request&&sameLexicalForm(entry.canonical,full.selected)?full:null;
}

// Before the boundary check, a model could store “designed to” under “design”.
// Repair a name only with a single coherent full expression and no evidence
// that this entry was also used for the standalone word.
export function collapsedPhrase(entry,contexts) {
  if(entry.kind!=='phrase'||expressionKind(entry)!=='word')return null;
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
  if(raw.kind==='phrase'&&expressionKind(raw)==='word'&&entry.canonical===raw.canonical&&
     !contexts.some(c=>sameLexicalForm(raw.canonical,c.selected)))return [];
  const known=new Map();
  for(const form of [entry.canonical,...(entry.aliases||[])])if(!known.has(formKey(form))&&sameLexicalForm(entry.canonical,form,entry.partOfSpeech))known.set(formKey(form),form);
  for(const context of contexts){
    if(!sameLexicalForm(entry.canonical,context.selected,entry.partOfSpeech))continue;
    const form=restoredTermOccurrence(entry,context)?.selected||context.selected,key=formKey(form);
    if(!known.has(key))known.set(key,form);
  }
  return [...known.values()];
}

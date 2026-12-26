import test from 'node:test';
import assert from 'node:assert/strict';
import {completeTermSelection,expandSelection,locateOccurrence,makeMatcher,selectionEdges} from '../src/shared/text.mjs';
import {passageCandidateRequest,selectionKind} from '../src/shared/core.mjs';
import {sameLexicalForm,termIdentity} from '../src/shared/lexical-identity.mjs';
import {createRepository} from '../src/shared/store.mjs';

const source={url:'https://example.com/notes',title:'Reading notes'};
function selection(context,selected,at=context.indexOf(selected)){
  return {kind:'term',selected,sentence:context,context,...selectionEdges(context,at,at+selected.length),source};
}
const repo=()=>{let state;return createRepository({read:async()=>structuredClone(state),write:async value=>{state=structuredClone(value);}});};

test('elided articles are not word stems; mixed-script clipping and typographic wrappers preserve the selected atom',()=>{
 for(const [lang,text,word] of [['fr',"l'arbre",'arbre'],['fr','d’accord','accord'],['fr',"qu'il",'il'],['it','dellʼarte','arte'],['it',"un'idea",'idea'],['en','学习context这个词','context']]){
  const [match]=makeMatcher([{id:'1',canonical:word,targetLanguage:lang}])(text);
  assert.equal(text.slice(match.start,match.end),word);
  assert.equal(completeTermSelection(selection(text,word.slice(1)),lang).selected,word);
 }
 assert.deepEqual(makeMatcher([{id:1,canonical:'can',targetLanguage:'en'}])("can't"),[]);
 assert.deepEqual(makeMatcher([{id:1,canonical:'arbre',targetLanguage:'fr'}])("mal'arbre"),[]);
 for(const [lang,context,word] of [['es','¿niño español?','niño español'],['de','„Wort“','Wort'],['ja','「勉強」','勉強'],['zh','《语境》','语境']]){
  assert.equal(completeTermSelection(selection(context,context),lang).selected,word);
 }
 assert.equal(completeTermSelection(selection('勉強している','強'),'ja').selected,'勉強');
 for(const [lang,word] of [['fr','élégant'],['fr','café'],['es','niño'],['de','Straße']]){
  const original=word.normalize('NFD'),text=`…。${original}!`;
  const [match]=makeMatcher([{id:1,canonical:word,targetLanguage:lang}])(text);
  assert.equal(text.slice(match.start,match.end),original);
 }
});
test('non-English dictionary forms retain readings and only attested inflections are painted',async()=>{
 for(const [lang,canonical,surface,reading] of [['ja','食べる','食べた','たべる'],['es','comer','comieron','/koˈmeɾ/'],['de','essen','gegessen','/ˈɛsn̩/'],['ru','книга','книгу','/knʲiɡə/']]){
  const item={canonical,surface,reading,baseMeanings:['释义'],components:[{word:canonical,reading}]};
  const saved=termIdentity(item,surface,{targetLanguage:lang});assert.equal(saved.canonical,canonical);assert.equal(saved.reading,reading);
  assert.deepEqual(saved.components,item.components);assert.deepEqual(saved.baseMeanings,item.baseMeanings);
  const db=repo();await db.saveTerm(saved,{...selection(surface,surface),targetLanguage:lang},lang,{});
  const index=await db.index({targetLanguage:lang});assert.deepEqual(index[0].forms,[canonical,surface]);
  if(lang==='ja')assert.deepEqual(makeMatcher(index)('食べた。食べている。').map(m=>m.start),[0]);
 }
});

test('completes the actual clipped form at either edge; a complete compound component is intentional',()=>{
  for(const [context,selected,full] of [
    ["We're doomed, not just talking about doom.",'doom','doomed'],
    ["We're doomed, honestly.",'doomed,','doomed'],
    ['She wrote “doomed,” and left.','“doomed,”','doomed'],
    ['This feels doomed.','doomed.','doomed'],
    ['Check the U.S. list.','U.S.','U.S.'],
    ['The runners are running.','unning','running'],
    ['Her children’s books are here.','children','children’s'],
    ['It was a non‑disruptive change.','disrupt','disruptive'],
    ['Check the state-of-the-art tools.','of-the-art','of-the-art'],
    ['We analysed the numbers.','nalysed the num','analysed the numbers'],
    ['The phrase is “designed to” here.','“designed to”','designed to'],
    ['C# and C++ differ.','C#','C#'],
    ['A .NET project.','.NET','.NET'],
  ]){
    const r=completeTermSelection(selection(context,selected));
    assert.equal(r.selected,full,context);
    const at=locateOccurrence(context,r);
    assert.equal(context.slice(at.start,at.end),full);
  }
  const text='Another doom. We are doomed.';
  const partial=selection(text,'doom',text.lastIndexOf('doom'));
  assert.equal(completeTermSelection(partial).selected,'doomed');
  assert.equal(completeTermSelection({...partial,before:'not the right location'}).selected,'doom');
  const passage={...partial,kind:'passage'};
  assert.equal(completeTermSelection(passage),passage);
});

test('lexical boundaries handle quotes, smart apostrophes, hidden joiners, dashes and NFC offsets',()=>{
  const chars='“A cafe\u0301,” said the co‑owner. One co—owner; a reader’s copy, readers’ copies, and they’re here.';
  const entries=['café','co-owner','owner','reader','readers','reader\'s','they','they\'re'].map((canonical,id)=>({id,canonical}));
  const matches=makeMatcher(entries)(chars).map(m=>[m.entry.canonical,chars.slice(m.start,m.end)]);
  assert.deepEqual(matches,[['café','cafe\u0301'],['co-owner','co‑owner'],['owner','owner'],['owner','owner'],
    ["reader's",'reader’s'],['readers','readers'],["they're",'they’re']]);
  const req=selection(chars.normalize('NFC'),'café');
  assert.deepEqual(locateOccurrence(chars,req),{start:3,end:8});
  assert.equal(expandSelection(selection('The framework is C#.', 'C#'),'C'),null);
  assert.equal(expandSelection(selection('It runs on .NET.', '.NET'),'NET'),null);
  assert.equal(expandSelection(selection('We used the compiler.','compiler'),'compile'),null);
  assert.equal(expandSelection(selection('At the end. The next end is unrelated.','end'),'next end'),null);
});

test('the shared selection classifier keeps abbreviations and proper names in word mode',()=>{
  for(const text of ['designed to','U.S. officials','Goldman Sachs Inc.','Dr. Ada Smith','state‑of‑the‑art','developer’s'])assert.equal(selectionKind(text),'term');
  for(const text of ['This works.','We shipped it!','The team agreed. We left.','This short passage has at least seven words'])assert.equal(selectionKind(text),'passage');
});

test('only attested forms can share an identity; preserve all components and discard unrelated lexical fields',()=>{
  for(const [base,surface,pos] of [
    ['doom','doomed','动词'],['stop','stopping','verb'],['write','written','verb'],['carry','carries','verb'],
    ['travel','travelled','verb'],['study','studies','名词'],['person','people','noun'],['child','children','noun'],
    ['analysis','analyses','名词'],['axis','axes','noun'],['child','children’s','名词'],['writer','writers’','noun'],
    ['take over','took over','动词短语'],['design to','designed to','短语'],['mother-in-law','mothers‑in‑law','名词'],
    ['co-founder','co founders','名词'],['good','better','形容词'],
  ])assert.equal(sameLexicalForm(base,surface,pos),true,`${base} → ${surface}`);
  for(const [base,surface] of [['design','designed to'],['design to','designed'],['take over','takes under'],['jack','jack-alls'],
    ['economy','economic'],['new','news'],['able','not able'],['nowhere','now here'],['read','reader'],['can','can’t']]){
    assert.equal(sameLexicalForm(base,surface),false,`${base} → ${surface}`);
  }
  const model={canonical:'design',kind:'phrase',ipaUS:'/head-only/',partOfSpeech:'动词',baseMeanings:['不用于这条短语'],components:[{word:'design'}],meaning:'旨在做到某事'};
  assert.deepEqual(termIdentity(model,'designed to'),{...model,canonical:'designed to',surface:'designed to',ipa:'',ipaUK:'',ipaUS:'',
    partOfSpeech:'',baseMeanings:[],components:[]});
  assert.equal(termIdentity({...model,canonical:'design to'},'designed to').canonical,'design to');
});

test('English verb heads inflect at index time, with one hit and two ink spans around closed objects',async()=>{
  const db=repo();
  for(const canonical of ['boil down to','pick up','take into account','figure out','design system','Goldman Sachs','pick-up','pick']){
    const partOfSpeech=canonical==='design system'?'名词短语':'';
    const surface=canonical==='pick up'?'picked them up':canonical;
    const expression=termIdentity({canonical,partOfSpeech,baseMeanings:['释义']},surface);
    assert.equal(expression.canonical,canonical);
    await db.saveTerm(expression,selection(surface,surface),canonical,{});
  }
  const match=makeMatcher(await db.index());
  for(const text of ['boils down to','boiled down to','boiling down to']){
    assert.deepEqual(match(text).map(m=>[m.entry.canonical,m.start,m.end]),[['boil down to',0,text.length]]);
  }
  for(const [surface,canonical,spans] of [
    ['picked them up','pick up',['picked','up']],['picking it up','pick up',['picking','up']],
    ['took that into account','take into account',['took','into account']],
    ['take it into account','take into account',['take','into account']],
    ['figure that out','figure out',['figure','out']],['figuring them out','figure out',['figuring','out']],
    ['take this one into account','take into account',['take','into account']],
  ]){
    const text=`Read: ${surface}.`,hits=match(text).filter(m=>m.entry.kind==='phrase');
    assert.deepEqual(hits.map(m=>[m.entry.canonical,text.slice(m.start,m.end),m.parts.map(p=>text.slice(p.start,p.end))]),[[canonical,surface,spans]]);
    assert.ok(sameLexicalForm(canonical,surface,'动词短语'));
  }
  for(const text of ['picked a completely unrelated long sentence up','picked it this one up','picked him, up','picked it upside',
    'outpicked it up','picked the book up','figured.it out','took it into accounts','designed system','Goldmans Sachs','picked-up','picked']){
    assert.deepEqual(match(text),[],text);
  }
  assert.equal(sameLexicalForm('pick up','picked the book up','verb'),false);
  assert.deepEqual((await db.snapshot()).entries.find(e=>e.canonical==='boil down to').aliases,['boil down to']);
  await db.saveTerm({canonical:'pick up',partOfSpeech:'verb',baseMeanings:['释义']},{...selection('pick up','pick up'),targetLanguage:'de'},'german',{});
  assert.deepEqual(makeMatcher(await db.index({targetLanguage:'de'}))('picked it up, picks up'),[]);
});

test('candidate resolution stays inside the selected occurrence and refuses invented or ambiguous locations',()=>{
  const context='A river bank. A city bank. Bank and bank.';
  const at=context.indexOf('A city'),middle=selection(context,'A city bank.',at),snippet={...middle,text:middle.selected};
  const request=passageCandidateRequest(snippet,{surface:'BANK'});
  assert.equal(request.selected,'bank');
  assert.equal(request.sentence,'A city bank.');
  assert.equal(request.before,'A river bank. A city');
  assert.equal(passageCandidateRequest(snippet,{surface:'river bank'}),null);
  assert.equal(passageCandidateRequest(snippet,{surface:'ban'}),null);
  assert.equal(passageCandidateRequest({...snippet,before:'wrong'}, {surface:'bank'}),null);
  const end=selection(context,'Bank and bank.');
  assert.equal(passageCandidateRequest({...end,text:end.selected},{surface:'bank'}),null);
  const long='multisyllabic '.repeat(15).trim(),large=selection(long,long);
  assert.equal(passageCandidateRequest({...large,text:long},{surface:long}),null);
});

test('legacy partial history restores the whole observed form without writing, replay, or matching lookalikes',async()=>{
  const db=repo(),old=selection("We're doomed here. They're doomed elsewhere.",'doom');
  await db.import({version:1,entries:[{id:'old',canonical:'doom',kind:'word',aliases:['doom'],partOfSpeech:'动词',baseMeanings:['注定失败']}],
    contexts:[{...old,entryId:'old',surface:'doom',meaning:'这里指无可挽回',hash:'old'}],snippets:[]});
  const unchanged=await db.snapshot(),[entry]=await db.index(),match=makeMatcher([entry]);
  assert.deepEqual(match('doomsday doom doomed dooming').map(m=>[m.start,m.end]),[[9,13],[14,20]]);
  assert.equal((await db.get(entry.id,'',selection(old.context,'doomed'))).current.meaning,'这里指无可挽回');
  assert.equal((await db.get(entry.id,'',selection(old.context,'doomed',old.context.lastIndexOf('doomed')))).current,null);
  assert.deepEqual(await db.snapshot(),unchanged,'reading did not rewrite original history');
  await db.pause(entry.id,true);assert.equal(makeMatcher(await db.index())(old.context).length,0);
});

test('a recovered old phrase and a newly collected standalone word stay separate across Drive and backup',async()=>{
  const a=repo(),b=repo(),phrase=selection('It was designed to last.','designed to');
  await a.import({version:1,entries:[{id:'legacy',canonical:'design',kind:'phrase',aliases:['design','designed to'],
    ipaUS:'/design/',manualIpa:['ipaUS'],baseMeanings:['人工修订：为某事设计'],edited:true}],
    contexts:[{...phrase,entryId:'legacy',surface:phrase.selected,meaning:'旨在长久使用',hash:'phrase'}],snippets:[]});
  const before=await a.snapshot(),oldId=before.entries[0].id,oldContext=before.contexts[0].id;
  const cloudA=await a.cloudPayload();await b.mergeCloud([cloudA.envelope]);
  const [view]=await b.index();
  assert.equal(view.canonical,'designed to');
  assert.deepEqual(makeMatcher([view])('designed to, design, designing').map(m=>m.entry.kind),['phrase']);
  assert.equal((await a.snapshot()).entries[0].canonical,'design');

  const word=selection('The design looks good.','design');
  await a.saveTerm({kind:'word',canonical:'design',surface:'design',baseMeanings:['设计'],meaning:'设计方案'},word,'standalone',{});
  const updated=await a.snapshot(),old=updated.entries.find(e=>e.id===oldId);
  assert.equal(old.canonical,'designed to');
  assert.equal(updated.contexts.find(c=>c.entryId===oldId).id,oldContext);
  assert.deepEqual(old.baseMeanings,['人工修订：为某事设计']);
  const current=(await a.cloudPayload()).envelope;
  await b.mergeCloud([current]);
  await b.mergeCloud([cloudA.envelope]); // An offline device still has the old key.
  const received=await b.snapshot();
  assert.deepEqual(received.entries.map(e=>e.canonical).sort(),['design','designed to']);
  const bare=received.entries.find(e=>e.canonical==='design');
  assert.deepEqual(bare.baseMeanings,['设计']);assert.equal(bare.edited,false);assert.equal(bare.ipaUS,'');
  assert.equal(received.contexts.length,2);
  assert.equal(received.contexts.find(c=>c.hash==='standalone').entryId,bare.id);
  const c=repo();await c.import(updated);
  assert.deepEqual(makeMatcher(await c.index())('design and designed to').map(m=>m.entry.kind),['word','phrase']);
});

test('ambiguous old phrase histories are kept, not silently merged into a newly requested word',async()=>{
  const db=repo(),old={version:1,entries:[{id:'legacy',canonical:'run',kind:'phrase',aliases:['run','ran into','running out of']}],contexts:[],snippets:[]};
  await db.import(old);
  const previous=await db.snapshot();
  assert.deepEqual(makeMatcher(await db.index())('run, ran into, running out of'),[]);
  await assert.rejects(db.saveTerm({kind:'word',canonical:'run',surface:'run',baseMeanings:['跑']},selection('I run.','run'),'new',{}),/多个短语/);
  assert.deepEqual(await db.snapshot(),previous);
});

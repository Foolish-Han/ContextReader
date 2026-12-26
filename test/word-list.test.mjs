import test from 'node:test';
import assert from 'node:assert/strict';
import {createRepository} from '../src/shared/store.mjs';
import {createEngine} from '../src/background/engine.mjs';
import {makeMatcher} from '../src/shared/text.mjs';
import {parseWordList} from '../src/shared/word-list.mjs';
import {englishError} from '../src/ui/errors.mjs';

const repository=()=>createRepository({read:async()=>undefined,write:async()=>{}});
const words=(text,extra={})=>({text,targetLanguage:'en',...extra});
const parsed=text=>[...parseWordList(words(text)).rows.values()].map(row=>[row.canonical,row.meaning,row.sentence]);

test('plain lists and Markdown preserve phrases, punctuation and the first supplied gloss',()=>{
  assert.deepEqual(parsed('\ufeff# Saved\r\n  pick   up \r\n\r\n- Pick up: collect, gather\n* subtle：not obvious: slight\n+ C++\ncat'),[
    ['pick up','collect, gather',''],['subtle','not obvious: slight',''],['C++','',''],['cat','',''],
  ]);
});
test('quoted CSV, TSV and Anki exports preserve commas, multiline text, doubled quotes and blank fields',()=>{
  assert.deepEqual(parsed('词条,简明释义,原句\r\n"hedge","抵御, 防范","They said ""hedge""\r\nagainst risk."\r\nrisk,,Risk is real.'),[
    ['hedge','抵御, 防范','They said "hedge" against risk.'],['risk','','Risk is real.'],
  ]);
  assert.deepEqual(parsed('#separator:tab\n#html:true\n#columns:Front\tBack\tSentence\nFront\tBack\tSentence\n<b>credit</b>\t信用, 学分\tGive credit.\tdeck\ncarry on\t继续'),[
    ['credit','信用, 学分','Give credit.'],['carry on','继续',''],
  ]);
  assert.deepEqual(parsed('one\tfirst, only\t"One\tday."\ntwo\tsecond'),[['one','first, only','One day.'],['two','second','']]);
});
test('private import dispatch publishes changes only, with no inference, tasks, URL or invented context',async()=>{
  const db=repository();let requests=0,published=0;
  const {dispatch}=createEngine({repository:db,settingsStore:{get:async()=>({nativeLanguage:'es'})},isPrivateSender:s=>s.private,
    publish:async()=>{published++;},fetcher:async()=>{requests++;throw new Error('Unexpected network request');}});
  const input=words('pick up\nPick up,recoger\nhedge,cobertura,We hedge our bets.',{nativeLanguage:'fr'});
  await assert.rejects(dispatch('CR_IMPORT_SEEDS',input),/扩展界面/);
  const run=()=>dispatch('CR_IMPORT_SEEDS',input,{private:true});
  assert.deepEqual(await run(),{added:2,merged:1,filled:0});
  const saved=await db.snapshot(),[bare,withExample]=saved.entries;
  assert.deepEqual([bare.kind,bare.nativeLanguage,bare.stage,bare.baseMeanings,bare.contextCount,bare.learning.status],['phrase','es','active',['recoger'],0,'empty']);
  assert.equal(saved.contexts.length,1);
  const [context]=saved.contexts;
  assert.deepEqual([context.entryId,context.sentence,context.before,context.after,context.source.url,context.provider.mode],[withExample.id,'We hedge our bets.','We','our bets.','','import']);
  assert.equal((await db.get(withExample.id)).entry.distinctOrigins,0);
  assert.deepEqual(makeMatcher(await db.index())('They picked them up.').map(hit=>hit.parts),[[{start:5,end:11},{start:17,end:19}]]);
  assert.deepEqual(await run(),{added:0,merged:3,filled:0});
  assert.deepEqual(await db.snapshot(),saved);
  assert.deepEqual([requests,published,(await db.internal()).tasks?.length||0],[0,1,0]);
});
test('one transaction merges by target language without disturbing edits, cleared definitions, stages or original history',async()=>{
  const db=repository(),request={selected:'pain',context:'The pain went away.',sentence:'The pain went away.',source:{url:'https://example.org/a'}};
  const {entry}=await db.saveTerm({canonical:'pain',baseMeanings:['ache'],note:'body'},request,'prior',{});
  await db.edit(entry.id,{base:'',note:'my own note'});await db.setStage(entry.id,'paused');
  await db.importSeeds(words('light\nheavy,weighty',{stage:'dimmed'}));
  const prior=await db.snapshot();
  const [english,french]=await Promise.all([db.importSeeds(words('PAIN,hurt,New sentence.\nLight,illumination\nheavy,override')),
    db.importSeeds(words('pain,pain de mie',{targetLanguage:'fr',stage:'internalized'}))]);
  assert.deepEqual(english,{added:0,merged:3,filled:1});assert.equal(french.added,1);
  const next=await db.snapshot();
  assert.deepEqual(next.entries[0],prior.entries[0]);assert.deepEqual(next.entries[2],prior.entries[2]);assert.deepEqual(next.contexts,prior.contexts);
  assert.deepEqual(next.entries.map(e=>[e.targetLanguage,e.stage,e.baseMeanings]),[
    ['en','paused',[]],['en','dimmed',['illumination']],['en','dimmed',['weighty']],['fr','internalized',['pain de mie']],
  ]);
  assert.deepEqual(makeMatcher(await db.index({targetLanguage:'auto'}))('pain light heavy').map(m=>m.entry.canonical),['light','heavy']);
});
test('seeds round-trip through backup and cloud; first explicit explanation attaches to the same entry',async()=>{
  const db=repository(),restore=repository(),remote=repository();
  await db.importSeeds(words('猫\n学校\t学校\t学校に行く。',{targetLanguage:'ja',stage:'dimmed'}));
  await restore.import(await db.snapshot());await remote.mergeCloud([(await db.cloudPayload()).envelope]);
  for(const store of [restore,remote]){
    const saved=await store.snapshot(),cat=saved.entries.find(e=>e.canonical==='猫');
    assert.deepEqual([cat.contextCount,cat.stage,saved.contexts.length,saved.contexts[0].sentence],[0,'dimmed',1,'学校に行く。']);
    const request={targetLanguage:'ja',selected:'猫',sentence:'猫です。',context:'猫です。',source:{url:'https://example.org/cat'}};
    await store.saveTerm({canonical:'猫',baseMeanings:['猫咪'],meaning:'小猫'},request,'first',{},cat.id,{addAlias:false});
    const result=await store.get(cat.id,'first');
    assert.deepEqual([result.entry.baseMeanings,result.entry.contextCount,result.current.source.url,result.entry.stage],[['猫咪'],1,request.source.url,'dimmed']);
    assert.equal((await store.snapshot()).entries.length,2);
  }
});
test('a missing meaning adopts its explanation language without changing pronunciation, stage or history',async()=>{
  const db=repository();
  await db.import({version:2,entries:[{id:'cat',canonical:'猫',targetLanguage:'ja',nativeLanguage:'en',reading:'ねこ',readingKind:'kana',stage:'dimmed',baseMeanings:[]}],contexts:[],snippets:[]});
  const {entries:[cat]}=await db.snapshot();
  assert.deepEqual(await db.importSeeds({text:'猫,猫咪,猫が走る。',targetLanguage:'ja',nativeLanguage:'zh-CN'}),{added:0,merged:1,filled:1});
  const {entry,contexts}=await db.get(cat.id);
  assert.deepEqual([entry.baseMeanings,entry.nativeLanguage,entry.reading,entry.stage,contexts],[['猫咪'],'zh-CN','ねこ','dimmed',[]]);
  await db.importSeeds({text:'猫,cat',targetLanguage:'ja',nativeLanguage:'en'});
  assert.deepEqual((await db.get(cat.id)).entry,entry);
});

const wordLines=n=>Array.from({length:n},(_,i)=>`term${i}`).join('\n');
test('only unique words consume capacity, including across concurrently queued imports',async()=>{
  const db=repository();
  assert.deepEqual(await db.importSeeds(words('first\n'+'duplicate\n'.repeat(5000))),{added:2,merged:4999,filled:0});
  for(const size of [6000,15000,30000]){
    const {rows}=parseWordList(words(wordLines(size)+'\nTERM0,first'));
    assert.equal(rows.size,size);assert.equal(rows.get('term0').meaning,'first');
  }
  const list=wordLines(29998);
  const [saved,rejected]=await Promise.allSettled([db.importSeeds(words('FIRST\n'+list)),db.importSeeds(words('first,changed\nnew'))]);
  assert.deepEqual(saved.value,{added:29998,merged:1,filled:0});
  assert.equal(rejected.status,'rejected');
  assert.match(englishError(rejected.reason.message),/library limit of 30,000/);
  assert.deepEqual(await db.importSeeds(words('first,filled\nFIRST')), {added:0,merged:2,filled:1});
});

test('the 25 MB limit measures UTF-8 bytes, including skipped input',()=>{
  const prefix='# '+'猫'.repeat(Math.floor((25*1024*1024-7)/3));
  const text=prefix.padEnd(prefix.length+(25*1024*1024-7)%3)+'\nword';
  assert.equal(Buffer.byteLength(text),25*1024*1024);
  assert.deepEqual(parsed(text),[['word','','']]);
  assert.throws(()=>parsed(text+'s'),error=>/25 MB/.test(englishError(error.message)));
});

test('invalid and oversized lists fail atomically with localized errors',async()=>{
  const db=repository();await db.importSeeds(words('safe'));
  const before=await db.snapshot();
  for(const input of [words(''),words('# List\n \n'),words('word',{stage:'other'}),words('word',{targetLanguage:'auto'}),words('a\n猫'),
    words('valid\n"bad'),words('new\n,missing'),words('a'.repeat(161)),words('ok,'+'b'.repeat(401)),words('ok,short,'+'c'.repeat(2201)),
    words(wordLines(30001))]){
    await assert.rejects(db.importSeeds(input),error=>{
      assert.doesNotMatch(englishError(error.message),/\p{Script=Han}/u);
      if(input.text.startsWith('term0'))assert.match(englishError(error.message),/30,000 unique entries/);
      return true;
    });
  }
  assert.deepEqual(await db.snapshot(),before);
});

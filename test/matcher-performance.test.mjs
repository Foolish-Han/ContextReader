import test from 'node:test';
import assert from 'node:assert/strict';
import {buildReadingIndex,makeMatcher,readingIndex} from '../src/shared/text.mjs';
import {createRepository} from '../src/shared/store.mjs';

test('5,000 imported entries with inflected and separable phrases scan 50,000 characters',async t=>{
  const db=createRepository({read:async()=>undefined,write:async()=>{}});
  const terms=['pick up','take into account','boil down to','algorithm'];
  for(let i=0;terms.length<5000;i++){
    const suffix=String.fromCharCode(97+Math.floor(i/676),97+Math.floor(i/26)%26,97+i%26);
    terms.push(i%5===0?'take into consideration'+suffix:'parameter'+suffix);
  }
  const {added}=await db.importSeeds({text:terms.join('\n'),targetLanguage:'en'});
  assert.equal(added,5000);
  const entries=await db.index();
  const paragraph='The algorithm picked them up and took this one into account. It boils down to the measured latency. ';
  const text=paragraph.repeat(Math.ceil(50000/paragraph.length)).slice(0,50000);
  const start=performance.now(),match=makeMatcher(entries),built=performance.now();
  const hits=match(text),end=performance.now();
  t.diagnostic(`5000 entries / ${text.length} chars: build ${(built-start).toFixed(2)} ms; scan ${(end-built).toFixed(2)} ms; ${hits.length} hits`);
  assert.deepEqual(hits.map(hit=>text.slice(hit.start,hit.end)),text.match(/algorithm|picked them up|took this one into account|boils down to/gu));
  assert.deepEqual(hits[2].parts.map(p=>text.slice(p.start,p.end)),['took','into account']);
  // Allow for CPU contention in the parallel, multi-platform node:test run.
  assert.ok(built-start<250,`cold build took ${built-start} ms`);
  assert.ok(end-built<150,`scan took ${end-built} ms`);
});

test('a long multilingual paragraph preserves exact original offsets across scan slices',()=>{
  const index=readingIndex([
    {id:'cafe',canonical:'café',targetLanguage:'fr'},
    {id:'pick',canonical:'pick up',targetLanguage:'en',separable:true},
  ],'auto','en');
  const text='the '.repeat(511)+'cafe\u0301 '+'. '.repeat(1021)+'pick it up.';
  const scan=index.scan(text);
  let step;
  do{step=scan.next();}while(!step.done);
  assert.deepEqual(step.value.map(hit=>text.slice(hit.start,hit.end)),['cafe\u0301','pick it up']);
  assert.deepEqual(step.value[1].parts.map(part=>text.slice(part.start,part.end)),['pick','up']);
});

test('a refreshed reading index uses current metadata and invalidates changed forms, languages and visibility',()=>{
  let entries=[{id:'1',canonical:'pick up',targetLanguage:'en',separable:true,forms:['pick up','picked up'],stage:'active',baseMeanings:[]}];
  let index=readingIndex(entries,'auto','en');
  const update=patch=>{
    entries=[{...entries[0],...patch}];
    const steps=buildReadingIndex(entries,'auto','en',index);let step;
    do{step=steps.next();}while(!step.done);
    index=step.value;
    return index.matcher('They picked it up.');
  };
  assert.deepEqual(update({baseMeanings:['collected']})[0].entry.baseMeanings,['collected']);
  assert.deepEqual(update({separable:false}),[]);
  assert.deepEqual(update({separable:true,forms:['pick up']}),[]);
  assert.deepEqual(update({forms:['picked up'],targetLanguage:'fr'}),[]);
  assert.deepEqual(update({targetLanguage:'en',stage:'internalized'}),[]);
  assert.equal(update({stage:'dimmed'})[0].entry.stage,'dimmed');
});

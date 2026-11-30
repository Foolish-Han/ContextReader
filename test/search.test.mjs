import test from 'node:test';
import assert from 'node:assert/strict';
import {searchKnowledge,matchExcerpt} from '../src/ui/search.mjs';

const entry=(id,canonical,extra={})=>({id,canonical,aliases:[canonical],baseMeanings:[],createdAt:'2026-01-01',...extra});
const snapshot={entries:[
 entry('unrelated','humanity',{updatedAt:'2026-11-10',internalOutput:'out',learning:{usage:'描述人类'}}),
 entry('context','fellow',{updatedAt:'2026-11-11'}),
 entry('prefix','outside',{updatedAt:'2026-11-12'}),
 entry('exact','out',{updatedAt:'2026-01-01',baseMeanings:['向外']}),
 entry('alias','go',{aliases:['go','went'],baseMeanings:['去']})
],contexts:[{entryId:'context',meaning:'同伴',sentence:'They went out together.',context:'They went out together.'}],snippets:[{id:'passage',text:'A longer passage about study.',meaning:'关于学习',context:'A longer passage about study.',createdAt:'2026-01-01'}]};

test('search ranks exact expressions above prefixes and historical sentences and ignores internal fields',()=>{
 const results=searchKnowledge(snapshot,'entries',' OUT ');assert.deepEqual(results.map(r=>r.item.id),['exact','prefix','context']);assert.equal(results[2].match.label,'匹配原句');assert.match(matchExcerpt(results[2].match.text,'out'),/went out together/);
});
test('aliases, Chinese meanings, historical explanations and passage text remain searchable',()=>{
 assert.equal(searchKnowledge(snapshot,'entries','WENT')[0].item.id,'alias');assert.equal(searchKnowledge(snapshot,'entries','向外')[0].item.id,'exact');assert.equal(searchKnowledge(snapshot,'entries','同伴')[0].item.id,'context');assert.equal(searchKnowledge(snapshot,'snippets','study')[0].item.id,'passage');assert.equal(searchKnowledge(snapshot,'snippets','学习')[0].item.id,'passage');assert.equal(searchKnowledge(snapshot,'entries','internalOutput').length,0);
});
test('empty search keeps recent-first order and excerpts preserve text around a distant match',()=>{
 assert.equal(searchKnowledge(snapshot,'entries','  ')[0].item.id,'prefix');const excerpt=matchExcerpt('a'.repeat(300)+' target '+'b'.repeat(300),'target');assert.ok(excerpt.startsWith('…'));assert.ok(excerpt.includes('target'));assert.ok(excerpt.endsWith('…'));
});

test('component and candidate matches expose their text, not IDs, notes or URLs',()=>{
 const rich={...snapshot,entries:[entry('term-id','walk in step',{components:[{word:'step',meaning:'步伐一致',id:'component-id',ipaUS:'/stɛp/'}]})],
  snippets:[{id:'snippet-id',text:'She honed her skills.',meaning:'技能有所提升。',source:{url:'https://internal-url.example'},candidates:[{canonical:'hone',meaning:'磨炼',note:'candidate-private-note'}]}]};
 assert.deepEqual(searchKnowledge(rich,'entries','步伐')[0].match,{score:6,label:'匹配拆解',text:'步伐一致'});
 // An exact headword wins over the same text in its breakdown.
 assert.equal(searchKnowledge(rich,'entries','walk in step')[0].match.label,'');
 const parts={...rich,entries:[entry('metadata','paraphrase',{components:[{word:'lexeme',meaning:'词位'}]})]};
 assert.equal(searchKnowledge(parts,'entries','lexeme')[0].match.label,'匹配拆解');
 assert.equal(searchKnowledge(rich,'snippets','磨炼')[0].match.label,'匹配候选');
 assert.equal(searchKnowledge({...rich,snippets:[{...rich.snippets[0],text:'They worked hard.'}]},'snippets','hone')[0].match.label,'匹配候选');
 for(const query of ['component-id','term-id','stɛp'])assert.equal(searchKnowledge(rich,'entries',query).length,0);
 for(const query of ['snippet-id','internal-url','candidate-private-note'])assert.equal(searchKnowledge(rich,'snippets',query).length,0);
});

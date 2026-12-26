import test from 'node:test';
import assert from 'node:assert/strict';
import {makeMatcher} from '../src/shared/core.mjs';
import {phraseIndex} from '../src/shared/lexical-identity.mjs';
import {buildPdfLayout,matchPdfLayout,locatePdfAnchor,requestForPdfSelection,buildPdfRequest} from '../src/shared/pdf-text.mjs';

const span=(id,text,left,top,width,height=14)=>({id,text,left,top,right:left+width,bottom:top+height,width,height});

test('inserts virtual spaces between lines and separated spans without breaking kerning-split words',()=>{
  const layout=buildPdfLayout([
    span(1,'Troubleshooting is learned ta',72,100,180),
    span(2,'citly,',252.5,100,32), // tight kerning gap -> joins directly
    span(3,'in the',291,100,36),   // wider word gap -> inserts space
    span(4,'process of learning.',72,118,140),
  ]);
  assert.equal(layout.paragraphs.length,1);
  assert.equal(layout.paragraphs[0].joined.text,'Troubleshooting is learned tacitly, in the process of learning.');
  const matcher=makeMatcher([{id:'tacitly',canonical:'tacitly'}]);
  const {matches}=matchPdfLayout(layout,matcher);
  assert.equal(matches.length,1);
  assert.equal(matches[0].surface,'tacitly');
  assert.deepEqual(matches[0].slices,[
    {spanId:1,rawStart:27,rawEnd:29},
    {spanId:2,rawStart:0,rawEnd:5},
  ]);
});

test('a separable phrase keeps one full context but only its printed parts overlap other words',()=>{
  const layout=buildPdfLayout([span(1,'We pick them',50,100,120),span(2,'up.',50,118,30)]);
  const entry={id:'phrase',canonical:'pick up',kind:'phrase',partOfSpeech:'verb',targetLanguage:'en'};
  const matcher=makeMatcher([
    {...entry,...phraseIndex(entry,[entry.canonical])},
    {id:'gap',canonical:'them'},{id:'particle',canonical:'up'},
    {id:'retired',canonical:'pick',stage:'internalized'},{id:'paused',canonical:'pick',stage:'paused'},
  ]);
  const {matches,overlaps}=matchPdfLayout(layout,matcher);
  assert.deepEqual(matches.map(m=>m.entry.id),['phrase','gap','particle']);
  const [phrase,gap,particle]=matches;
  assert.deepEqual(phrase.slices,[{spanId:1,rawStart:3,rawEnd:7},{spanId:2,rawStart:0,rawEnd:2}]);
  assert.deepEqual(gap.companions,[]);
  assert.deepEqual(phrase.companions.map(m=>m.entry.id),['particle']);
  assert.deepEqual(overlaps.map(o=>o.slices),[particle.slices]);
  const req=buildPdfRequest(phrase.paragraph,phrase.start,phrase.end,{},'term',phrase.projection);
  assert.equal(req.selected,'pick them up');
  assert.equal(req.sentence,'We pick them up.');
});

test('PDF selection classification uses the reading language, including unlocated selections',()=>{
  const layout=buildPdfLayout([span(1,'学会阅读。',50,100,140)]);
  for(const selected of ['学会阅读。','别的句子。']){
    assert.equal(requestForPdfSelection(layout,selected,[],{},undefined,{targetLanguage:'zh'}).kind,'passage');
  }
});

test('handles line-break hyphenated words AND true compounds broken across lines',()=>{
  const layout=buildPdfLayout([
    span(1,'Our model evaluates complex imple-',72,100,240),
    span(2,'mentation details using a domain-',72,118,230),
    span(3,'agnostic strategy.',72,136,120),
  ]);
  assert.equal(layout.paragraphs.length,1);
  assert.equal(layout.paragraphs[0].joined.text,'Our model evaluates complex implementation details using a domainagnostic strategy.');
  assert.equal(layout.paragraphs[0].hyphenated.text,'Our model evaluates complex imple-mentation details using a domain-agnostic strategy.');

  const matcher=makeMatcher([
    {id:'impl',canonical:'implementation'},
    {id:'compound',canonical:'domain-agnostic',kind:'compound'},
    {id:'agnostic',canonical:'agnostic'},
  ]);
  const {matches}=matchPdfLayout(layout,matcher);
  assert.deepEqual(matches.map(m=>[m.entry.id,m.surface]),[
    ['impl','implementation'],
    ['compound','domain-agnostic'],
    ['agnostic','agnostic'],
  ]);
  assert.deepEqual(matches[0].slices,[
    {spanId:1,rawStart:28,rawEnd:33},
    {spanId:2,rawStart:0,rawEnd:9},
  ]);
  assert.deepEqual(matches[1].slices,[
    {spanId:2,rawStart:26,rawEnd:33},
    {spanId:3,rawStart:0,rawEnd:8},
  ]);

  // Building a request from a hyphenated-projection match must slice the hyphenated text accurately
  const compoundMatch=matches[1];
  const compoundReq=buildPdfRequest(compoundMatch.paragraph,compoundMatch.start,compoundMatch.end,{url:'zotero://open-pdf/library/items/ABCD1234?page=1',title:'Paper (p.1)'},'term',compoundMatch.projection);
  assert.equal(compoundReq.selected,'domain-agnostic');
  assert.ok(compoundReq.sentence.includes('domain-agnostic'));

  // Selecting a hyphenated compound split across a line break locates it on the hyphenated projection
  const selCompound=requestForPdfSelection(layout,'domain-agnostic',[],{url:'zotero://open-pdf/library/items/ABCD1234?page=1',title:'Paper (p.1)'});
  assert.equal(selCompound.selected,'domain-agnostic');
});

test('expands PDF ligatures while preserving exact DOM offsets',()=>{
  const layout=buildPdfLayout([
    span(1,'An e\ufb03cient work\ufb02ow de\ufb01nes results.',72,100,240),
  ]);
  const matcher=makeMatcher([
    {id:'eff',canonical:'efficient'},
    {id:'wf',canonical:'workflow'},
    {id:'def',canonical:'defines'},
  ]);
  const {matches}=matchPdfLayout(layout,matcher);
  assert.deepEqual(matches.map(m=>[m.entry.id,m.surface]),[
    ['eff','efficient'],
    ['wf','workflow'],
    ['def','defines'],
  ]);
  // 'e' (3) + 'ﬃ' (4..5) + 'cient' (5..10) => rawStart 3, rawEnd 10
  assert.deepEqual(matches[0].slices,[{spanId:1,rawStart:3,rawEnd:10}]);
});

test('separates multi-column paragraphs and skips References section when requested',()=>{
  const layout=buildPdfLayout([
    // Left column
    span(1,'Left column mentions tacitly.',50,100,190),
    span(2,'Second line in left column.',50,118,180),
    // Right column (y jumps back up to 100)
    span(3,'Right column mentions honed.',320,100,190),
    // References heading + entry below vertical gap
    span(4,'References',320,170,80,16),
    span(5,'[1] Smith, tacitly honed methods, 2025.',320,196,210,12),
  ]);
  assert.equal(layout.paragraphs.length,4);
  assert.equal(layout.paragraphs[0].isReferenceSection,false);
  assert.equal(layout.paragraphs[1].isReferenceSection,false);
  assert.equal(layout.paragraphs[2].isReferenceSection,true);
  assert.equal(layout.paragraphs[3].isReferenceSection,true);

  const matcher=makeMatcher([{id:'t',canonical:'tacitly'},{id:'h',canonical:'honed'}]);
  assert.equal(matchPdfLayout(layout,matcher,{skipReferences:false}).matches.length,4);
  assert.equal(matchPdfLayout(layout,matcher,{skipReferences:true}).matches.length,2);
});

test('disambiguates repeated words within the same span by character-range rects and locates saved anchors',()=>{
  const layout=buildPdfLayout([
    span(1,'The bank lends money. We sat on the bank.',72,100,287),
  ]);
  const source={url:'zotero://open-pdf/library/items/ABCD1234?page=2',title:'Paper (p.2)'};
  // Second 'bank' sits near the end of the span (x ~ 325..352)
  const req=requestForPdfSelection(layout,'bank',[{left:322,top:100,right:356,bottom:114}],source);
  assert.ok(req);
  assert.equal(req.selected,'bank');
  assert.equal(req.sentence,'We sat on the bank.');
  assert.equal(req.before,'The bank lends money. We sat on the');
  assert.equal(req.after,'.');

  const located=locatePdfAnchor(layout,req);
  assert.ok(located);
  assert.equal(located.surface,'bank');
  assert.deepEqual(located.slices,[{spanId:1,rawStart:36,rawEnd:40}]);
});

test('preserves reference-section skipping across continuation pages and resumes on Appendix',()=>{
  const page1=buildPdfLayout([
    span(1,'Body mentions tacitly.',50,100,150),
    span(2,'References',50,150,80,16),
    span(3,'[1] Doe, tacitly learned, 2025.',50,180,200,12),
  ],{pageIndex:0});
  assert.equal(page1.hasReferenceHeading,true);
  assert.equal(page1.endsInReferences,true);

  const page2=buildPdfLayout([
    span(4,'[2] Smith, tacitly verified, 2026.',50,100,200,12),
    span(5,'Appendix A',50,160,90,16),
    span(6,'Appendix discusses tacitly in detail.',50,190,220,12),
  ],{pageIndex:1,startsInReferences:page1.endsInReferences});
  assert.equal(page2.hasAppendixHeading,true);
  assert.equal(page2.paragraphs[0].isReferenceSection,true);
  assert.equal(page2.paragraphs[2].isReferenceSection,false);

  const matcher=makeMatcher([{id:'t',canonical:'tacitly'}]);
  assert.equal(matchPdfLayout(page1,matcher,{skipReferences:true}).matches.length,1);
  assert.equal(matchPdfLayout(page2,matcher,{skipReferences:true}).matches.length,1);
  assert.equal(matchPdfLayout(page2,matcher,{skipReferences:true}).matches[0].paragraph.index,2);
});

test('row-major three-column streams read down each gutter at different zoom levels, below a spanning title',()=>{
  for(const scale of [0.5,1,2]){
    const at=(id,text,x,y,w,h=12)=>span(id,text,x*scale,y*scale,w*scale,h*scale);
    const layout=buildPdfLayout([
      at(0,'Three cohorts',20,20,418,18),
      at(1,'First cohort',20,60,126),at(2,'Second cohort',162,59,126),at(3,'Third cohort',304,61,126),
      at(4,'reports results.',20,76,110),at(5,'shows promise.',162,77,112),at(6,'ends here.',304,76,95),
    ]);
    assert.deepEqual(layout.paragraphs.map(p=>p.text),['Three cohorts','First cohort reports results.','Second cohort shows promise.','Third cohort ends here.']);
    const {matches}=matchPdfLayout(layout,makeMatcher([{id:'bad',canonical:'cohort second'},{id:'good',canonical:'cohort reports'}]));
    assert.deepEqual(matches.map(m=>m.entry.id),['good']);
  }
});

test('reading context restores mixed discretionary breaks and preserves real compounds with exact slices',()=>{
  const layout=buildPdfLayout([
    span(1,'Our imple-  ',10,20,210),span(2,'  mentation uses state-of-',10,38,210),
    span(3,'the-art self-',10,56,210),span(4,'attention and cross-',10,74,210),
    span(5,'entropy for classi\u00ad',10,92,210),span(6,'fication.',10,110,80),
  ]);
  const sentence='Our implementation uses state-of-the-art self-attention and cross-entropy for classification.';
  assert.equal(layout.paragraphs[0].text,sentence);
  for(const selected of ['implementation','state-of-the-art','self-attention','cross-entropy','classification']){
    const req=requestForPdfSelection(layout,selected,[]);
    assert.equal(req.sentence,sentence);
    assert.equal(locatePdfAnchor(layout,req).surface,selected);
  }
  const req=requestForPdfSelection(layout,'self- attention',[]);
  assert.equal(req.selected,'self-attention');
  assert.deepEqual(locatePdfAnchor(layout,req).slices,[{spanId:3,rawStart:8,rawEnd:13},{spanId:4,rawStart:0,rawEnd:9}]);
});

test('page and saved spellings resolve otherwise ambiguous printed hyphens without guessing from fragments',()=>{
  const layout=buildPdfLayout([
    span(1,'Read the article. An arti-',30,100,200),
    span(2,'cle on spectral decom-',30,118,200),
    span(3,'position and re‑',30,136,200),span(4,'entry.',30,154,80),
  ],{matcher:makeMatcher([{id:'d',canonical:'decomposition'}])});
  assert.equal(layout.paragraphs[0].text,'Read the article. An article on spectral decomposition and re‑entry.');
});

test('margin furniture, equations and footnote glyphs do not become words or shift original ranges',()=>{
  const layout=buildPdfLayout([
    span(1,'Journal of Methods',80,12,120,9),span(2,'17',10,100,15,12),
    span(3,'A word[1,2] and eﬃcient¹²',50,100,190),span(4,'12',240,96,8,8),
    span(5,'methods.',50,118,120),span(6,'∑ x = y²',110,156,60),
    span(7,'The word12 remains. BERT12 and p53.',50,196,280),span(8,'Page 3 of 9',100,780,90,10),
  ],{pageHeight:800});
  assert.deepEqual(layout.paragraphs.map(p=>p.text),['A word and efficient methods.','The word12 remains. BERT12 and p53.']);
  const entries=['word','efficient','methods','BERT','p','journal','x'].map(canonical=>({canonical,id:canonical}));
  const {matches}=matchPdfLayout(layout,makeMatcher(entries));
  assert.deepEqual(matches.map(m=>m.surface),['word','efficient','methods','word']);
  assert.deepEqual(matches[1].slices,[{spanId:3,rawStart:16,rawEnd:23}]);
  assert.deepEqual(matches[3].slices,[{spanId:7,rawStart:4,rawEnd:8}]);
  assert.equal(requestForPdfSelection(layout,'eﬃcient¹²').sentence,'A word and efficient methods.');
});

test('localized standalone bibliography headings persist across pages and end at the local appendix',()=>{
 const matcher=makeMatcher([{id:'word',canonical:'tacitly'}]);
 for(const [refs,appendix] of [
  ['Literatur','Anhang A'],['7. Literaturverzeichnis','Anhänge'],['Références','Annexe B'],['Bibliographie','Annexes'],
  ['Referencias','Apéndice A'],['Bibliografía','Anexo 2'],['Referências','Apêndice B'],['Bibliografia','Anexos'],
  ['Riferimenti bibliografici','Appendice A'],['参考文献','附录A'],['引用文献：','付録B'],['參考文獻','附錄 1'],
  ['Список литературы','Приложение Б'],['Литература','Приложения'],
 ]){
  const first=buildPdfLayout([span(1,refs+' in prose: tacitly.',50,40,210),span(2,refs,50,100,140),span(3,'[1] tacitly.',50,130,125)]);
  const second=buildPdfLayout([span(4,'[2] tacitly.',50,40,125),span(5,appendix,50,90,120),span(6,'Read tacitly.',50,130,125)],
   {startsInReferences:first.endsInReferences,pageIndex:1});
  const ids=(layout,skipReferences)=>matchPdfLayout(layout,matcher,{skipReferences}).matches.map(m=>m.slices[0].spanId);
  assert.equal(first.endsInReferences,true,refs);
  assert.deepEqual(ids(first,true),[1],refs);
  assert.deepEqual(ids(second,true),[6],appendix);
  assert.deepEqual(ids(second,false),[4,6],appendix);
  assert.equal(second.endsInReferences,false,appendix);
 }
});

test('a heading low in column one suppresses column two until a standalone appendix, not body prose',()=>{
  for(const title of ['4.2 References:', 'VI. BIBLIOGRAPHY', 'Acknowledgements.', 'ACKNOWLEDGMENTS', 'Literature Cited']){
    const layout=buildPdfLayout([
      span(1,'References to earlier work.',20,50,165),span(2,'[2] Previous work.',205,51,156),
      span(3,title,20,68,145),span(4,'Appendix discusses the work.',205,68,175),
      span(5,'[1] Past work.',20,86,155),span(6,'Appendix B — Results',205,86,130),
      span(7,'Further work.',205,104,125),
    ]);
    const {matches}=matchPdfLayout(layout,makeMatcher([{canonical:'work',id:'w'}]),{skipReferences:true});
    assert.deepEqual(matches.map(m=>m.slices[0].spanId),[1,7]);
    assert.equal(layout.endsInReferences,false);
  }
});

test('cross-paragraph native selections round-trip to source glyphs without enabling cross-block phrase marks',()=>{
  const layout=buildPdfLayout([
    span(1,'A prior sentence. Our eﬃcient',50,100,220),
    span(2,'method[2] works. Next sentence.',50,144,220),
  ]);
  const req=requestForPdfSelection(layout,'eﬃcient method[2]',[],{},'passage',{
    range:{startId:1,startOffset:22,endId:2,endOffset:9},
  });
  assert.equal(req.sentence,'Our efficient method works.');
  assert.equal(req.before,'A prior sentence. Our');
  assert.equal(req.after,'works. Next sentence.');
  assert.deepEqual(locatePdfAnchor(layout,req).slices,[{spanId:1,rawStart:22,rawEnd:29},{spanId:2,rawStart:0,rawEnd:6}]);
  assert.equal(matchPdfLayout(layout,makeMatcher([{id:'f',canonical:'efficient method'}])).matches.length,0);
  const unmatched=requestForPdfSelection(layout,'absent text',[{left:50,right:200,top:100,bottom:114}]);
  assert.equal(unmatched.context,'absent text');
});

test('native selection endpoints override an imprecise PDF rectangle when the same word appears twice',()=>{
  const layout=buildPdfLayout([span(1,'First bank. Next bank.',50,50,180)]);
  const request=requestForPdfSelection(layout,'bank',[{left:100,top:50,right:135,bottom:64}],{},'term',{
    range:{startId:1,startOffset:17,endId:1,endOffset:21},
  });
  assert.equal(request.sentence,'Next bank.');
  assert.deepEqual(locatePdfAnchor(layout,request).slices,[{spanId:1,rawStart:17,rawEnd:21}]);
});

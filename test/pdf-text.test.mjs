import test from 'node:test';
import assert from 'node:assert/strict';
import {makeMatcher} from '../src/shared/core.mjs';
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

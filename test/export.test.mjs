import test from 'node:test';
import assert from 'node:assert/strict';
import {studyExport} from '../src/ui/export.mjs';
import {quoteRange} from '../src/shared/occurrence.mjs';

const date='2026-04-03';
const entry={id:'run',canonical:'run',ipaUK:'/rʌn/',ipaUS:'/ɹʌn/',partOfSpeech:'动词',baseMeanings:['跑','经营']};
const first={entryId:'run',sentence:'They ran, then ran again.',selected:'ran',surface:'run',meaning:'又跑了',
  context:'Earlier. They ran, then ran again. Later.',before:'Earlier. They ran, then',after:'again. Later.',
  source:{title:'Field notes',url:'https://reader:pass@notes.example/run?utm_medium=x&token=private&t=42#part'}};
const second={entryId:'run',sentence:'She runs a café.',surface:'runs',meaning:'经营',
  source:{title:'Chapter 2',url:'zotero://open-pdf/groups/23/items/ABCD1234?page=17&annotation=FGHI5678'}};

test('Anki exports one six-field note per included context, preserving the chosen inflection and exact source',()=>{
  const {text,count,skipped}=studyExport('tsv',[entry],[first,{...first,entryId:'excluded'},second],date);
  assert.equal(count,2);assert.equal(skipped,0);
  assert.deepEqual([...new TextEncoder().encode(text).slice(0,3)],[0xef,0xbb,0xbf]);
  assert.deepEqual(text.slice(1).split('\n').map(row=>row.split('\t')),[
    ['They ran, then {{c1::ran}} again.','run','英 /rʌn/ 美 /ɹʌn/','又跑了','跑；经营','Field notes https://notes.example/run?t=42 context-reader::notes.example'],
    ['She {{c1::runs}} a café.','run','英 /rʌn/ 美 /ɹʌn/','经营','跑；经营','Chapter 2 zotero://open-pdf/groups/23/items/ABCD1234?page=17&amp;annotation=FGHI5678 context-reader::zotero'],
  ]);
});

test('Markdown groups contexts once, counts actual quotes, and keeps precise Zotero and canonical web links',()=>{
  const other={id:'cafe',canonical:'café',ipa:'/kafeɪ/'};
  const web={entryId:'cafe',sentence:'The cafe\u0301 closed.',selected:'café',meaning:'咖啡馆',source:{url:'https://mobile.twitter.com/Reader/status/123/photo/1?s=20'}};
  const {text,count,skipped}=studyExport('md',[entry,other,{id:'empty',canonical:'hidden'}],
    [first,web,second,{entryId:'empty',selected:'go',sentence:'gone'},{...first,entryId:'excluded'}],date);
  assert.equal(count,3);assert.equal(skipped,1);
  assert.ok(text.startsWith(`---\nsource: context-reader\nexported: ${date}\ncount: 3\n---\n\n## run\n\n英 /rʌn/ 美 /ɹʌn/ 动词 跑；经营`));
  assert.deepEqual(text.match(/^## .+$/gmu),['## run','## café']);
  assert.ok(text.includes('> They ran, then **ran** again.\n\n- 本处：又跑了\n- 来源：[Field notes](https://notes.example/run?t=42)'));
  assert.ok(text.includes('> She **runs** a café.\n\n- 本处：经营\n- 来源：[Chapter 2](zotero://open-pdf/groups/23/items/ABCD1234?page=17&annotation=FGHI5678)'));
  assert.ok(text.includes('## café\n\n/kafeɪ/\n\n> The **café** closed.'));
  assert.ok(text.includes('[x.com](https://x.com/reader/status/123)'));
});

test('ambiguous, missing, partial or contradictory occurrences never move to a convenient nearby word',()=>{
  const contexts=[
    {sentence:'Run and run.',selected:'run'},
    {sentence:'We run.'},
    {sentence:'She runs.',selected:'run'},
    {sentence:'Run, then run.',selected:'run',context:'Run, then run.',before:'stale',after:'.'},
    {sentence:'Run.',selected:'run',context:'Run. We run.',before:'Run. We',after:'.'},
    {sentence:'We run.',selected:'ran',surface:'run'},
    {sentence:'She runs. We run.',selected:'run',context:'She runs. We run.',before:'She',after:'s. We run.'},
  ].map(context=>({entryId:'run',...context}));
  for(const format of ['tsv','md']){
    const {text,count,skipped}=studyExport(format,[entry],[...contexts,second],date);
    assert.equal(skipped,contexts.length);assert.equal(count,1);
    assert.doesNotMatch(text,/Run|We run|She runs\./u);
  }
});

test('quote offsets stay in original UTF-16 coordinates; script boundaries and non-English readings survive',()=>{
  const raw='The  cafe\u0301 and cafe\u0301.';
  const range=quoteRange(raw,'café',{context:'The café and café.',selected:'café',before:'The café and',after:'.'});
  assert.equal(range.start,raw.lastIndexOf('c'));assert.equal(raw.slice(range.start,range.end),'cafe\u0301');
  const entries=[{id:'ja',canonical:'食べる',targetLanguage:'ja',reading:'たべる',romanization:'taberu'},
    {id:'zh',canonical:'语境',targetLanguage:'zh',reading:'yǔ jìng'}, {id:'fr',canonical:'arbre',targetLanguage:'fr',reading:'/aʁbʁ/'}];
  const contexts=[{entryId:'ja',sentence:'朝ご飯を食べたよ。',selected:'食べた'},
    {entryId:'zh',sentence:'语境和语境不同。',context:'语境和语境不同。',selected:'语境',before:'语境和',after:'不同。'},
    {entryId:'fr',sentence:'C’est l’arbre.',selected:'arbre'}];
  const {text}=studyExport('tsv',entries,contexts,date);
  assert.deepEqual(text.slice(1).split('\n').map(row=>row.split('\t').slice(0,3)),[
    ['朝ご飯を{{c1::食べた}}よ。','食べる','たべる taberu'],['语境和{{c1::语境}}不同。','语境','yǔ jìng'],['C’est l’{{c1::arbre}}.','arbre','/aʁbʁ/'],
  ]);
});

test('Anki input cannot add rows, fields, hints, media, markup, formulas or file directives',()=>{
  const unsafe={id:'code',canonical:'=1+1',ipa:'@name',baseMeanings:['-2\t{{c9::hidden}}','[sound:bad.mp3]']};
  const context={entryId:'code',sentence:' #separator:tab\r\n"<img>"\tstd::move {{c2::evil}}',selected:'std::move',meaning:'\n+sum(1)\t&',
    source:{title:'@x\r\n=42',url:'https://example.org/?access_token=private&api_key=hidden'},provider:{model:'not-for-export'}};
  const {text}=studyExport('tsv',[unsafe],[context],date);
  const fields=text.slice(1).split('\t');
  assert.equal(fields.length,6);
  assert.ok(fields.every(field=>!/^\s*[=+@#-]/u.test(field)));
  assert.doesNotMatch(text,/[\r\n<>"\[\]]|private|api_key|access_token|not-for-export/u);
  assert.ok(fields[0].includes('&quot;&lt;img&gt;&quot; {{c1::std&#58;&#58;move}}'));
  assert.equal(text.match(/\{\{|\}\}/gu).length,2);
});

test('Markdown keeps hostile source text, titles and links out of document structure',()=>{
  const bad={id:'bad',canonical:'word\n---\n# header',baseMeanings:['<script>','![[embed]]']};
  const context={entryId:'bad',sentence:'[!note] word\n## heading',selected:'word',meaning:'**fake**\n- [run](javascript:bad)',
    source:{title:'x](javascript:bad) <b>',url:'javascript:alert(1)'}};
  const {text}=studyExport('md',[bad],[context,{...context,source:{title:'safe',url:'https://example.org/a)(b?key=private'}}],date);
  const quote='> \\[!note\\] **word** \\#\\# heading\n\n- 本处：\\*\\*fake\\*\\* - \\[run\\]\\(javascript:bad)\n- 来源：';
  assert.equal(text,`---\nsource: context-reader\nexported: ${date}\ncount: 2\n---\n\n`+
    '## word --- \\# header\n\n&lt;script&gt;；!\\[\\[embed\\]\\]\n\n'+
    quote+'x\\]\\(javascript:bad) &lt;b&gt;\n\n'+quote+'[safe](https://example.org/a%29%28b)\n');
  assert.throws(()=>studyExport('md',[bad],[context],'2026-04-03\nmalicious: true'),/日期/u);
});

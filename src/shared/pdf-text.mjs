import {norm,extractSentence,expressionKind,selectionKind} from './core.mjs';
import {locateOccurrence,selectionEdges,literalRanges,formKey} from './text.mjs';

const LIGATURES=new Map([
  ['\ufb00','ff'],['\ufb01','fi'],['\ufb02','fl'],['\ufb03','ffi'],['\ufb04','ffl'],['\ufb05','ft'],['\ufb06','st'],
]);
const LINE_END_HYPHEN=/([\p{L}\p{M}])[\-\u00ad\u2010\u2011]$/u;
const STARTS_LETTER=/^[\p{L}\p{M}]/u;
const numbered=String.raw`^(?:(?:\d+(?:\.\d+)*|[IVXLCDM]+)[.)]?\s+)?`;
const REFERENCE_HEADING=new RegExp(numbered+'(?:'+[
  'references(?: and notes)?','(?:selected )?bibliography','works cited','literature cited','acknowledg(?:e)?ments?',
  'literatur(?:verzeichnis)?','références(?: bibliographiques)?','bibliographie',
  'refer[eê]ncias(?: bibliogr[áa]ficas)?','bibliograf[íi]a','riferimenti bibliografici',
  '[参參]考文[献獻]','引用文[献獻]','список (?:использованной )?литературы','литература',
].join('|')+String.raw`)\s*[:：.]?$`,'iu');
const APPENDIX_HEADING=new RegExp(numbered+'(?:'+[
  'appendix','appendices','supplementary (?:material|information|data)','anhang','anhänge','annexes?',
  'ap[éê]ndices?','anexos?','appendice','appendici','付録','附[录録錄]','приложени[ея]',
].join('|')+String.raw`)(?:\s*(?:[A-ZА-ЯЁ]|\d+|[IVXLCDM]+))?(?:\s*[:：.\-–—].*)?$`,'iu');
const CITATION=/\[\s*\d+(?:\s*[,;–—-]\s*\d+)*\s*\]|[⁰¹²³⁴⁵⁶⁷⁸⁹₀-₉]+/gu;
const isHeading=text=>REFERENCE_HEADING.test(text)||APPENDIX_HEADING.test(text);

function expandLigatures(text) {
  let out='';
  const map=[];
  for (let i=0;i<text.length;i++) {
    const ch=text[i],expanded=LIGATURES.get(ch);
    if (expanded) {
      for (let k=0;k<expanded.length;k++) { out+=expanded[k]; map.push({start:i,end:i+1}); }
    } else {
      out+=ch; map.push({start:i,end:i+1});
    }
  }
  return {text:out,map};
}

function median(values,fallback=12) {
  if (!values.length) return fallback;
  const sorted=[...values].sort((a,b)=>a-b);
  return sorted[Math.floor(sorted.length/2)]||fallback;
}

function overlapY(a,b) {
  const top=Math.max(a.top,b.top),bottom=Math.min(a.bottom,b.bottom);
  const minH=Math.max(1,Math.min(a.height,b.height));
  return (bottom-top)/minH;
}

function unionRect(items) {
  const left=Math.min(...items.map(i=>i.left)),top=Math.min(...items.map(i=>i.top));
  const right=Math.max(...items.map(i=>i.right)),bottom=Math.max(...items.map(i=>i.bottom));
  return {left,top,right,bottom,width:right-left,height:bottom-top};
}

// PDF content streams may be row-major, column-major or paint individual
// glyphs out of order. Split visual rows at gutters before reading down columns.
// A line spanning a gutter (e.g. a title) separates two independent bands.
function readingOrder(lines,cuts) {
  if (lines.length<2||!cuts.length) return lines;
  const [x,...rest]=cuts,ordered=[],left=[],right=[];
  const flush=()=>{
    ordered.push(...left,...readingOrder(right,rest));
    left.length=right.length=0;
  };
  for (const line of lines) {
    if (line.rect.right<=x) left.push(line);
    else if (line.rect.left>=x) right.push(line);
    else { flush(); ordered.push(line); }
  }
  flush();
  return ordered;
}

function groupLines(rawSpans,pageHeight) {
  const spans=rawSpans
    .filter(s=>s&&typeof s.text==='string'&&s.text.trim()&&Number.isFinite(s.left)&&Number.isFinite(s.top)&&Number.isFinite(s.width)&&Number.isFinite(s.height)&&s.width>=0&&s.height>0)
    .map(s=>({...s,right:s.right??s.left+s.width,bottom:s.bottom??s.top+s.height}))
    .sort((a,b)=>(a.top+a.bottom)-(b.top+b.bottom)||a.left-b.left);
  const em=median(spans.map(s=>s.height));
  const rows=[];
  for (const span of spans) {
    const row=rows.at(-1);
    if (row&&overlapY(row.base,span)>=0.5) {
      row.spans.push(span);
      if (span.height>row.base.height) row.base=span;
    } else rows.push({base:span,spans:[span]});
  }
  // A narrow gutter is distinguishable from word spacing when it repeats
  // at the same x coordinate on successive rows.
  const starts=new Map();
  const column=x=>Math.round(x/em);
  for (const {spans:parts} of rows) {
    parts.sort((a,b)=>a.left-b.left);
    for (let i=1;i<parts.length;i++) {
      const x=column(parts[i].left);
      if (parts[i].left-parts[i-1].right>=em*0.7) starts.set(x,(starts.get(x)||0)+1);
    }
  }
  const lines=[],cuts=[];
  for (const row of rows) {
    const parts=row.spans;
    let run=[];
    const finish=()=>{
      if (!run.length) return;
      const rect=unionRect(run),height=median(run.map(s=>s.height));
      const line={spans:run,rect,height};
      run=[];
      const text=norm(lineTextPreview(line));
      if (/^(?:[-–—] ?)?(?:page )?\d+(?: (?:of|\/) \d+)?(?: ?[-–—])?$/i.test(text)) return;
      if (pageHeight&&height<em&&(rect.bottom<pageHeight*0.07||rect.top>pageHeight*0.93)) return;
      if (/[=∑∫√±≈≤≥]/u.test(text)&&!/\p{L}{3}/u.test(text)) return;
      lines.push(line);
    };
    for (const span of parts) {
      const last=run.at(-1);
      const digits=/^[\d,;()[\]–-]+$/u.test(span.text.trim());
      if (digits&&span.height<row.base.height*0.8&&Math.abs(span.bottom-row.base.bottom)>row.base.height*0.12) continue;
      const gap=last?span.left-last.right:0;
      if (gap>=em*1.15||gap>=em*0.7&&starts.get(column(span.left))>1) {
        if (!/^\d+$/u.test(last.text.trim())&&!digits) cuts.push(span.left-em*0.5);
        finish();
      }
      run.push(span);
    }
    finish();
  }
  const gutters=cuts.sort((a,b)=>a-b).filter((x,i)=>!i||x-cuts[i-1]>em);
  return readingOrder(lines,gutters);
}

function lineTextPreview(line) {
  let out='';
  for (let i=0;i<line.spans.length;i++) {
    const span=line.spans[i],prev=line.spans[i-1];
    if (prev&&!/\s$/u.test(prev.text)&&!/^\s/u.test(span.text)) {
      const gap=span.left-prev.right;
      if (gap>Math.max(1.2,Math.min(prev.height,span.height)*0.18)) out+=' ';
    }
    out+=span.text;
  }
  return out;
}

function shouldBreakParagraph(prev,next,bodyHeight) {
  const prevText=norm(lineTextPreview(prev));
  const nextText=norm(lineTextPreview(next));
  if (isHeading(prevText)||isHeading(nextText)) return true;
  const dy=next.rect.top-prev.rect.bottom;
  // Column wrap: y jumped sharply upward to start a new column
  if (next.rect.top<prev.rect.top+bodyHeight*0.4) return true;
  if (next.rect.left>=prev.rect.right||prev.rect.left>=next.rect.right) return true;
  // Vertical gap significantly larger than normal inter-line leading
  if (dy>Math.max(prev.height,next.height,bodyHeight)*0.72) return true;
  // Font size jump (heading <-> body)
  const sizeRatio=Math.max(prev.height,next.height)/Math.max(1,Math.min(prev.height,next.height));
  if (sizeRatio>=1.28) return true;
  // Clear first-line paragraph indent when previous line ended with terminal punctuation
  if (/[.!?]["'’”)\]]*$/u.test(prevText)&&next.rect.left-prev.rect.left>bodyHeight*0.85&&next.rect.left-prev.rect.left<bodyHeight*4) return true;
  return false;
}

// A printed ASCII hyphen is ambiguous. Prefer attested spellings, then
// structural evidence. Keep ambiguous compounds intact in reading context;
// the compact projection still makes an unseen line-broken word searchable.
function joinBreak(left,right,forms,matcher) {
  if (left.endsWith('\u00ad')) return true;
  if (left.endsWith('\u2011')) return false;
  const a=left.slice(0,-1).match(/[\p{L}\p{M}‐‑-]+$/u)?.[0]||'';
  const b=right.match(/^[\p{L}\p{M}‐‑-]+/u)?.[0]||'';
  const joined=formKey(a+b),compound=formKey(a+'-'+b);
  const known=word=>forms.has(word)||matcher?.(word).some(m=>m.start===0&&m.end===word.length);
  if (known(compound)) return false;
  if (known(joined)) return true;
  if (/[-‐‑]/u.test(a+b)||/^\p{Lu}/u.test(b)) return false;
  return /^(?:[st]ion|ation|ition|ment(?:ation)?|ness|ity|ously|able|ible|ing|ally|ically|ization|isation)s?$/iu.test(b);
}

function buildProjections(lines,forms,matcher) {
  let text='';
  const charOwners=[],breaks=new Map();
  const space=()=>{if (text&&!/\s$/u.test(text)) { text+=' '; charOwners.push(null); }};
  for (let li=0;li<lines.length;li++) {
    const line=lines[li],nextLine=lines[li+1];
    for (let si=0;si<line.spans.length;si++) {
      const span=line.spans[si],prev=line.spans[si-1];
      if (prev&&span.left-prev.right>Math.min(prev.height,span.height)*0.18&&!/^\s/u.test(span.text)) space();
      const {text:expanded,map}=expandLigatures(span.text);
      const start=si===0?expanded.length-expanded.trimStart().length:0;
      for (let ci=start;ci<expanded.length;ci++) {
        text+=expanded[ci];
        charOwners.push({spanId:span.id,rawStart:map[ci].start,rawEnd:map[ci].end});
      }
    }
    text=text.trimEnd();
    charOwners.length=text.length;
    if (!nextLine) continue;
    const next=lineTextPreview(nextLine).trimStart();
    if (LINE_END_HYPHEN.test(text)&&STARTS_LETTER.test(next)) {
      breaks.set(text.length-1,joinBreak(text,next,forms,matcher));
    } else space();
  }
  // Delete only the citation glyphs, never their neighbours' DOM offsets.
  // Keep baseline digits (e.g. a model number) unless the lexicon
  // recognizes the bare word, but not the full alphanumeric form.
  const omit=new Set();
  for (const hit of text.matchAll(CITATION)) {
    for (let i=hit.index;i<hit.index+hit[0].length;i++) omit.add(i);
  }
  if (matcher) {
    for (const hit of text.matchAll(/\b([a-z]{3,})(\d+)\b/gu)) {
      const full=word=>matcher(word).some(m=>m.start===0&&m.end===word.length);
      if (!full(hit[1])||full(hit[0])) continue;
      for (let i=hit[1].length;i<hit[0].length;i++) omit.add(hit.index+i);
    }
  }
  const filter=skip=>{
    let out='';
    const owners=[];
    for (let i=0;i<text.length;i++) {
      if (omit.has(i)||text[i]==='\u00ad'||breaks.has(i)&&skip(breaks.get(i))) continue;
      out+=text[i]; owners.push(charOwners[i]);
    }
    return {text:out,charOwners:owners};
  };
  const hyphenated=omit.size||text.includes('\u00ad')?filter(()=>false):{text,charOwners};
  const joined=breaks.size?filter(()=>true):hyphenated;
  const choices=new Set(breaks.values());
  const reading=!choices.has(true)?hyphenated:!choices.has(false)?joined:filter(join=>join);
  return {joined,hyphenated,reading};
}

function projections(paragraph) {
  const {reading,joined,hyphenated}=paragraph;
  return [...new Set([reading,joined,hyphenated])];
}

export function slicesForRange(projection,start,end) {
  const {charOwners}=projection;
  const slices=[];
  for (let i=Math.max(0,start);i<Math.min(end,charOwners.length);i++) {
    const owner=charOwners[i];
    if (!owner) continue;
    const prev=slices.at(-1);
    if (prev&&prev.spanId===owner.spanId&&owner.rawStart<=prev.rawEnd) {
      prev.rawEnd=Math.max(prev.rawEnd,owner.rawEnd);
    } else {
      slices.push({spanId:owner.spanId,rawStart:owner.rawStart,rawEnd:owner.rawEnd});
    }
  }
  return slices;
}

const sliceSignature=slices=>slices.map(s=>`${s.spanId}:${s.rawStart}-${s.rawEnd}`).join('|');

export function buildPdfLayout(rawSpans,{pageIndex=0,startsInReferences=false,pageHeight,matcher}={}) {
  const lines=groupLines(rawSpans,pageHeight);
  if (!lines.length) {
    return {pageIndex,paragraphs:[],spansById:new Map(),hasReferenceHeading:false,hasAppendixHeading:false,endsInReferences:!!startsInReferences};
  }
  const bodyHeight=median(lines.map(l=>l.height),12);
  const groups=[];
  let current=[lines[0]];
  for (let i=1;i<lines.length;i++) {
    if (shouldBreakParagraph(lines[i-1],lines[i],bodyHeight)) {
      groups.push(current);
      current=[lines[i]];
    } else {
      current.push(lines[i]);
    }
  }
  groups.push(current);

  const forms=new Set();
  if (lines.some(line=>LINE_END_HYPHEN.test(line.spans.at(-1).text.trimEnd()))) {
    for (const line of lines) {
      for (const word of formKey(lineTextPreview(line)).match(/[\p{L}\p{M}-]+/gu)||[]) forms.add(word);
    }
  }
  const spansById=new Map();
  let inReferences=!!startsInReferences;
  let hasReferenceHeading=false;
  let hasAppendixHeading=false;
  const paragraphs=groups.map((paraLines,index)=>{
    const spans=paraLines.flatMap(l=>l.spans);
    for (const s of spans) spansById.set(s.id,s);
    const {joined,hyphenated,reading}=buildProjections(paraLines,forms,matcher);
    const heading=paraLines.length===1?norm(lineTextPreview(paraLines[0])):'';
    const isRefHeading=REFERENCE_HEADING.test(heading);
    const isAppendixHeading=APPENDIX_HEADING.test(heading);
    if (isRefHeading) { inReferences=true; hasReferenceHeading=true; }
    else if (isAppendixHeading) { inReferences=false; hasAppendixHeading=true; }
    return {
      index,
      pageIndex,
      lines:paraLines,
      spans,
      rect:unionRect(paraLines.map(l=>l.rect)),
      joined,
      hyphenated,
      reading,
      text:reading.text,
      isReferenceSection:inReferences,
    };
  });
  return {pageIndex,paragraphs,spansById,hasReferenceHeading,hasAppendixHeading,endsInReferences:inReferences};
}

export function buildPdfRequest(paragraph,start,end,source,kind,projectionName='reading',targetLanguage) {
  return buildReaderRequest(paragraph[projectionName].text,start,end,source,kind,targetLanguage);
}

export function buildReaderRequest(raw,start,end,source,kind,targetLanguage) {
  const selected=norm(raw.slice(start,end));
  if (!selected) return null;
  const sentence=extractSentence(raw,start,end,2200,targetLanguage)||selected;
  const original=norm(raw);
  const edges=selectionEdges(raw,start,end);
  let context=original;
  if (original.length>3000) {
    const at=locateOccurrence(original,{selected,context:original,...edges})?.start??norm(raw.slice(0,start)).length;
    const from=Math.max(0,Math.min(at-Math.floor((3000-selected.length)/2),original.length-3000));
    context=norm(original.slice(from,from+3000));
  }
  return {
    kind:kind||selectionKind(selected,targetLanguage),
    selected,
    sentence,
    context,
    ...edges,
    source,
  };
}

export function matchPdfLayout(layout,matcher,{skipReferences=false}={}) {
  const matches=[],overlaps=[];
  for (const paragraph of layout.paragraphs) {
    if (skipReferences&&paragraph.isReferenceSection) continue;
    const byEntryAndSlices=new Set();
    const paraMarks=[];

    const collect=projection=>{
      const hits=matcher(projection.text);
      for (const suffix of projection.text.matchAll(/\b([a-z]{3,})\d+\b/gu)) {
        const start=suffix.index,end=start+suffix[1].length;
        if (hits.some(hit=>hit.start<=start&&hit.end>end)) continue;
        for (const hit of matcher(suffix[1])) {
          if (hit.start===0&&hit.end===suffix[1].length) hits.push({...hit,start,end});
        }
      }
      for (const hit of hits) {
        // Keep a single context anchor, but never paint the intervening pronoun.
        const partSlices=hit.parts?.map(p=>slicesForRange(projection,p.start,p.end));
        const slices=partSlices?partSlices.flat():slicesForRange(projection,hit.start,hit.end);
        if (!slices.length) continue;
        const sig=`${hit.entry.id}@${sliceSignature(slices)}`;
        if (byEntryAndSlices.has(sig)) continue;
        byEntryAndSlices.add(sig);
        const surface=norm(projection.text.slice(hit.start,hit.end));
        paraMarks.push({
          paragraph,
          projection:projection===paragraph.reading?'reading':projection===paragraph.joined?'joined':'hyphenated',
          start:hit.start,
          end:hit.end,
          slices,
          partSlices,
          surface,
          entry:hit.entry,
          kind:expressionKind(hit.entry)==='word'?'known':'phrase',
          companions:[],
        });
      }
    };

    for (const projection of projections(paragraph)) collect(projection);

    // Compute overlapping marks within this paragraph using span order.
    const spanOrder=new Map(paragraph.spans.map((s,i)=>[s.id,i]));
    const order=(a,b)=>spanOrder.get(a.spanId)-spanOrder.get(b.spanId);
    const first=m=>m.slices[0],last=m=>m.slices.at(-1);
    paraMarks.sort((a,b)=>order(first(a),first(b))||first(a).rawStart-first(b).rawStart||
      order(last(b),last(a))||last(b).rawEnd-last(a).rawEnd);
    let active=[];
    for (const mark of paraMarks) {
      active=active.filter(other=>(order(last(other),first(mark))||last(other).rawEnd-first(mark).rawStart)>0);
      for (const other of active) {
        if (other.entry.id===mark.entry.id) continue;
        // Intersect actual glyphs, not enclosing offsets: the projections
        // can differ, and a word in a separable phrase's gap is independent.
        const slices=[];
        let i=0,j=0;
        while (i<mark.slices.length&&j<other.slices.length) {
          const a=mark.slices[i],b=other.slices[j],delta=order(a,b);
          if (!delta) {
            const rawStart=Math.max(a.rawStart,b.rawStart),rawEnd=Math.min(a.rawEnd,b.rawEnd);
            if (rawStart<rawEnd) slices.push({spanId:a.spanId,rawStart,rawEnd});
          }
          if ((delta||a.rawEnd-b.rawEnd)<=0) i++;
          if ((delta||a.rawEnd-b.rawEnd)>=0) j++;
        }
        if (!slices.length) continue;
        mark.companions.push(other);
        other.companions.push(mark);
        overlaps.push({paragraph,slices,mark,other});
      }
      active.push(mark);
      matches.push(mark);
    }
  }
  return {matches,overlaps};
}

// A user selection may span paragraphs. Never give this page-wide projection
// to the word matcher: a phrase must not be inferred across paragraph breaks.
function pageProjection(layout) {
  const charOwners=[];
  let text='';
  for (const {reading} of layout.paragraphs) {
    if (text) { text+=' '; charOwners.push(null); }
    text+=reading.text;
    for (const owner of reading.charOwners) charOwners.push(owner);
  }
  return {text,charOwners};
}

export function locatePdfAnchor(layout,request) {
  if (!request?.selected||!request?.context) return null;
  const context=norm(request.context);
  const found=[];
  function collect(paragraph,proj) {
    if (!norm(proj.text).includes(context)) return;
    const loc=locateOccurrence(proj.text,request);
    if (!loc) return;
    const slices=slicesForRange(proj,loc.start,loc.end);
    if (!slices.length) return;
    const sig=sliceSignature(slices);
    if (!found.some(item=>item.sig===sig)) {
      found.push({sig,paragraph,...loc,slices,surface:norm(proj.text.slice(loc.start,loc.end))});
    }
  }
  for (const paragraph of layout.paragraphs) {
    for (const proj of projections(paragraph)) collect(paragraph,proj);
  }
  if (!found.length&&layout.paragraphs.length>1) collect(null,pageProjection(layout));
  return found.length===1?found[0]:null;
}

function rectOverlapArea(a,b) {
  const x=Math.max(0,Math.min(a.right,b.right)-Math.max(a.left,b.left));
  const y=Math.max(0,Math.min(a.bottom,b.bottom)-Math.max(a.top,b.top));
  return x*y;
}

function rectDistanceSq(a,b) {
  const dx=Math.max(0,a.left-b.right,b.left-a.right);
  const dy=Math.max(0,a.top-b.bottom,b.top-a.bottom);
  return dx*dx+dy*dy;
}

function estimatedSliceRects(layout,slices) {
  const rects=[];
  for (const sl of slices) {
    const sp=layout.spansById.get(sl.spanId);
    if (!sp) continue;
    const len=Math.max(1,sp.text.length);
    const lo=Math.max(0,Math.min(1,sl.rawStart/len));
    const hi=Math.max(lo,Math.min(1,sl.rawEnd/len));
    const left=sp.left+sp.width*lo;
    const right=sp.left+sp.width*hi;
    rects.push({left,top:sp.top,right:Math.max(left,right),bottom:sp.bottom});
  }
  return rects;
}

export function requestForPdfSelection(layout,selectedText,selectionRects=[],source={url:'',title:''},kind,{rectsForSlices,range,targetLanguage}={}) {
  const cleanSelected=norm(expandLigatures(String(selectedText||'')).text.replace(CITATION,''));
  if (!cleanSelected) return null;
  const wrap=/([\p{L}\p{M}])[-\u00ad\u2010\u2011]\s+(?=[\p{L}\p{M}])/gu;
  const compound=cleanSelected.replace(wrap,'$1-'),compact=cleanSelected.replace(wrap,'$1');
  const needles=new Set([cleanSelected,compound,compact]);
  const candidates=[];
  function collect(projection) {
    const {text,charOwners}=projection;
    // Native Range endpoints distinguish even identical words on a single line.
    if (range) {
      const start=charOwners.findIndex(o=>o?.spanId===range.startId&&o.rawEnd>range.startOffset);
      const end=charOwners.findLastIndex(o=>o?.spanId===range.endId&&o.rawStart<range.endOffset)+1;
      if (start>=0&&end>start) {
        const fold=value=>formKey(value).replace(/-(?=\p{L})/gu,'');
        if (fold(text.slice(start,end))===fold(compact)) {
          return buildReaderRequest(text,start,end,source,kind,targetLanguage);
        }
      }
    }
    for (const needle of needles) {
      for (const {start,end} of literalRanges(text,needle,{whole:false})) {
        let overlap=0,distance=Infinity;
        if (selectionRects.length) {
          const slices=slicesForRange(projection,start,end);
          for (const box of rectsForSlices?.(slices)??estimatedSliceRects(layout,slices)) {
            for (const sr of selectionRects) {
              overlap+=rectOverlapArea(box,sr);
              distance=Math.min(distance,rectDistanceSq(box,sr));
            }
          }
        }
        candidates.push({projection,start,end,overlap,distance});
      }
    }
  }
  for (const paragraph of layout.paragraphs) {
    const exact=collect(paragraph.reading);
    if (exact) return exact;
  }
  if (layout.paragraphs.length>1&&(range||!candidates.length)) {
    const exact=collect(pageProjection(layout));
    if (exact) return exact;
  }
  if (!candidates.length) {
    for (const paragraph of layout.paragraphs) {
      for (const projection of projections(paragraph)) {
        if (projection!==paragraph.reading) collect(projection);
      }
    }
  }
  if (candidates.length) {
    candidates.sort((a,b)=>b.overlap-a.overlap||a.distance-b.distance);
    const {projection,start,end}=candidates[0];
    return buildReaderRequest(projection.text,start,end,source,kind,targetLanguage);
  }

  // Never attach unrelated text to an unlocatable or cross-page selection.
  const fallbackSelected=compound;
  return {
    kind:kind||selectionKind(fallbackSelected,targetLanguage),
    selected:fallbackSelected,
    sentence:fallbackSelected.slice(0,2200),
    context:fallbackSelected,
    before:'',
    after:'',
    source,
  };
}

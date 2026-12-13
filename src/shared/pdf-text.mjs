import {norm,extractSentence,expressionKind,selectionKind} from './core.mjs';
import {locateOccurrence,selectionEdges,literalRanges,formKey} from './text.mjs';

const LIGATURES=new Map([
  ['\ufb00','ff'],['\ufb01','fi'],['\ufb02','fl'],['\ufb03','ffi'],['\ufb04','ffl'],['\ufb05','ft'],['\ufb06','st'],
]);
const LINE_END_HYPHEN=/([\p{L}\p{M}])[\-\u00ad\u2010\u2011]$/u;
const STARTS_LETTER=/^[\p{L}\p{M}]/u;
const REFERENCE_HEADING=/^(?:\d+\.?\s*)?(?:references|bibliography|works cited|acknowledg(?:e)?ments?)$/i;
const APPENDIX_HEADING=/^(?:appendix|appendices|supplementary\s+(?:material|information|data))(?:\s+[A-Z0-9]+)?(?:\s*[:.\-].*)?$/i;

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

function groupLines(rawSpans) {
  const spans=rawSpans
    .filter(s=>s&&typeof s.text==='string'&&s.text.length>0&&Number.isFinite(s.left)&&Number.isFinite(s.top)&&s.width>=0&&s.height>0)
    .map(s=>({
      id:s.id,
      text:s.text,
      left:s.left,
      top:s.top,
      right:s.right??(s.left+s.width),
      bottom:s.bottom??(s.top+s.height),
      width:s.width,
      height:s.height,
    }));
  if (!spans.length) return [];

  // PDF.js textLayer spans are emitted in content-stream reading order, which
  // naturally preserves column order in multi-column papers. Cluster consecutive
  // spans that lie on the same visual line; split on column jumps or line drops.
  const lines=[];
  let current=null;
  for (const span of spans) {
    if (!current) {
      current={spans:[span],rect:{...span},height:span.height};
      continue;
    }
    const last=current.spans.at(-1);
    const sameRow=overlapY(current.rect,span)>=0.42;
    const hugeHorizontalJump=span.left>last.right+Math.max(60,current.height*5.5);
    const backwardColumnJump=span.right<current.rect.left-current.height*1.5;
    if (sameRow&&!hugeHorizontalJump&&!backwardColumnJump) {
      current.spans.push(span);
      current.rect=unionRect(current.spans);
      current.height=median(current.spans.map(s=>s.height),current.height);
    } else {
      current.spans.sort((a,b)=>a.left-b.left);
      current.rect=unionRect(current.spans);
      lines.push(current);
      current={spans:[span],rect:{...span},height:span.height};
    }
  }
  if (current) {
    current.spans.sort((a,b)=>a.left-b.left);
    current.rect=unionRect(current.spans);
    lines.push(current);
  }
  return lines;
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
  if (REFERENCE_HEADING.test(prevText)||REFERENCE_HEADING.test(nextText)) return true;
  const dy=next.rect.top-prev.rect.bottom;
  // Column wrap: y jumped sharply upward to start a new column
  if (next.rect.top<prev.rect.top-bodyHeight*1.5) return true;
  // Distinct horizontal column shift
  if (next.rect.left>prev.rect.right+bodyHeight*2||prev.rect.left>next.rect.right+bodyHeight*2) return true;
  // Vertical gap significantly larger than normal inter-line leading
  if (dy>Math.max(prev.height,next.height,bodyHeight)*0.72) return true;
  // Font size jump (heading <-> body)
  const sizeRatio=Math.max(prev.height,next.height)/Math.max(1,Math.min(prev.height,next.height));
  if (sizeRatio>=1.28) return true;
  // Clear first-line paragraph indent when previous line ended with terminal punctuation
  if (/[.!?]["'’”)\]]*$/u.test(prevText)&&next.rect.left-prev.rect.left>bodyHeight*0.85&&next.rect.left-prev.rect.left<bodyHeight*4) return true;
  return false;
}

function buildProjection(lines,{dehyphenate}) {
  let text='';
  const charOwners=[];
  for (let li=0;li<lines.length;li++) {
    const line=lines[li],nextLine=lines[li+1];
    const linePreview=lineTextPreview(line).trimEnd();
    const nextPreview=nextLine?lineTextPreview(nextLine).trimStart():'';
    const hasLineBreakHyphen=!!nextLine&&LINE_END_HYPHEN.test(linePreview)&&STARTS_LETTER.test(nextPreview);

    let lastNonSpaceSpanIndex=-1;
    if (hasLineBreakHyphen) {
      for (let si=line.spans.length-1;si>=0;si--) {
        if (line.spans[si].text.trim().length>0) { lastNonSpaceSpanIndex=si; break; }
      }
    }

    for (let si=0;si<line.spans.length;si++) {
      const span=line.spans[si],prevSpan=line.spans[si-1];
      if (si>0&&!/\s$/u.test(prevSpan.text)&&!/^\s/u.test(span.text)) {
        const gap=span.left-prevSpan.right;
        if (gap>Math.max(1.2,Math.min(prevSpan.height,span.height)*0.18)) {
          text+=' ';
          charOwners.push(null);
        }
      }
      const {text:expanded,map}=expandLigatures(span.text);
      let limit=expanded.length;
      if (dehyphenate&&si===lastNonSpaceSpanIndex) {
        let trimmed=expanded.length;
        while (trimmed>0&&/\s/u.test(expanded[trimmed-1])) trimmed--;
        if (trimmed>0&&/[\-\u00ad\u2010\u2011]/u.test(expanded[trimmed-1])) limit=trimmed-1;
      }
      for (let ci=0;ci<limit;ci++) {
        text+=expanded[ci];
        charOwners.push({spanId:span.id,rawStart:map[ci].start,rawEnd:map[ci].end});
      }
    }

    if (nextLine) {
      if (!hasLineBreakHyphen) {
        if (!text.endsWith(' ')&&!/^\s/u.test(nextPreview)) {
          text+=' ';
          charOwners.push(null);
        }
      } else if (!dehyphenate) {
        // Keep the trailing hyphen attached directly to the next line's first letter
        while (text.endsWith(' ')) { text=text.slice(0,-1); charOwners.pop(); }
      }
    }
  }
  return {text,charOwners};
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

export function buildPdfLayout(rawSpans,{pageIndex=0,startsInReferences=false}={}) {
  const lines=groupLines(rawSpans);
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

  const spansById=new Map();
  let inReferences=!!startsInReferences;
  let hasReferenceHeading=false;
  let hasAppendixHeading=false;
  const paragraphs=groups.map((paraLines,index)=>{
    const spans=paraLines.flatMap(l=>l.spans);
    for (const s of spans) spansById.set(s.id,s);
    const joined=buildProjection(paraLines,{dehyphenate:true});
    const hyphenated=buildProjection(paraLines,{dehyphenate:false});
    const heading=norm(joined.text);
    const isRefHeading=heading.length<=40&&REFERENCE_HEADING.test(heading);
    const isAppendixHeading=inReferences&&heading.length<=60&&APPENDIX_HEADING.test(heading);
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
      text:joined.text,
      isReferenceSection:inReferences,
    };
  });
  return {pageIndex,paragraphs,spansById,hasReferenceHeading,hasAppendixHeading,endsInReferences:inReferences};
}

export function buildPdfRequest(paragraph,start,end,source,kind,projectionName='joined') {
  const projection=projectionName==='hyphenated'?paragraph.hyphenated:paragraph.joined;
  const raw=projection.text;
  const selected=norm(raw.slice(start,end));
  if (!selected) return null;
  const sentence=extractSentence(raw,start,end,2200)||selected;
  const original=norm(raw);
  const edges=selectionEdges(raw,start,end);
  let context=original;
  if (original.length>3000) {
    const at=locateOccurrence(original,{selected,context:original,...edges})?.start??norm(raw.slice(0,start)).length;
    const from=Math.max(0,Math.min(at-Math.floor((3000-selected.length)/2),original.length-3000));
    context=norm(original.slice(from,from+3000));
  }
  return {
    kind:kind||selectionKind(selected),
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

    const collect=(projection,preferJoined)=>{
      for (const hit of matcher(projection.text)) {
        const slices=slicesForRange(projection,hit.start,hit.end);
        if (!slices.length) continue;
        const sig=`${hit.entry.id}@${sliceSignature(slices)}`;
        if (byEntryAndSlices.has(sig)) continue;
        byEntryAndSlices.add(sig);
        const surface=norm(projection.text.slice(hit.start,hit.end));
        paraMarks.push({
          paragraph,
          projection:preferJoined?'joined':'hyphenated',
          start:hit.start,
          end:hit.end,
          slices,
          surface,
          entry:hit.entry,
          kind:expressionKind(hit.entry)==='word'?'known':'phrase',
          companions:[],
        });
      }
    };

    collect(paragraph.joined,true);
    if (paragraph.hyphenated.text!==paragraph.joined.text) collect(paragraph.hyphenated,false);

    // Compute overlapping marks within this paragraph using span order.
    const spanOrder=new Map(paragraph.spans.map((s,i)=>[s.id,i]));
    const bounds=mark=>{
      const first=mark.slices[0],last=mark.slices.at(-1);
      return {
        lo:(spanOrder.get(first.spanId)??0)*100000+first.rawStart,
        hi:(spanOrder.get(last.spanId)??0)*100000+last.rawEnd,
      };
    };
    paraMarks.sort((a,b)=>bounds(a).lo-bounds(b).lo||bounds(b).hi-bounds(a).hi);
    let active=[];
    for (const mark of paraMarks) {
      const mb=bounds(mark);
      active=active.filter(other=>bounds(other).hi>mb.lo);
      for (const other of active) {
        if (other.entry.id===mark.entry.id) continue;
        mark.companions.push(other);
        other.companions.push(mark);
        // Compute overlapping slices on the shared projection if both came from joined
        if (mark.projection===other.projection) {
          const proj=mark.projection==='joined'?paragraph.joined:paragraph.hyphenated;
          const oStart=Math.max(mark.start,other.start),oEnd=Math.min(mark.end,other.end);
          if (oEnd>oStart) {
            const oSlices=slicesForRange(proj,oStart,oEnd);
            if (oSlices.length) overlaps.push({paragraph,slices:oSlices});
          }
        }
      }
      active.push(mark);
      matches.push(mark);
    }
  }
  return {matches,overlaps};
}

export function locatePdfAnchor(layout,request) {
  if (!request?.selected||!request?.context) return null;
  const context=norm(request.context);
  const found=[];
  for (const paragraph of layout.paragraphs) {
    for (const proj of paragraph.hyphenated.text===paragraph.joined.text?[paragraph.joined]:[paragraph.joined,paragraph.hyphenated]) {
      if (!norm(proj.text).includes(context)) continue;
      const loc=locateOccurrence(proj.text,request);
      if (!loc) continue;
      const slices=slicesForRange(proj,loc.start,loc.end);
      if (!slices.length) continue;
      const sig=sliceSignature(slices);
      if (!found.some(item=>item.sig===sig)) {
        found.push({sig,paragraph,start:loc.start,end:loc.end,slices,surface:norm(proj.text.slice(loc.start,loc.end))});
      }
    }
  }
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

export function requestForPdfSelection(layout,selectedText,selectionRects=[],source={url:'',title:''},kind,{rectsForSlices=null}={}) {
  const cleanSelected=norm(selectedText);
  if (!cleanSelected) return null;

  // Normalize line-break hyphens that Zotero may include in annotation.text
  const dehyphenated=norm(cleanSelected.replace(/([\p{L}\p{M}])[\-\u00ad\u2010\u2011]\s+([\p{L}\p{M}])/gu,'$1$2'));
  const compoundNeedle=norm(cleanSelected.replace(/([\p{L}\p{M}])[\-\u00ad\u2010\u2011]\s+([\p{L}\p{M}])/gu,'$1-$2'));
  const candidates=[];
  const collectFrom=(paragraph,projectionName,needles)=>{
    const projection=projectionName==='hyphenated'?paragraph.hyphenated:paragraph.joined;
    for (const needle of needles) {
      const spans=literalRanges(projection.text,needle,{whole:false});
      for (const span of spans) {
        const slices=slicesForRange(projection,span.start,span.end);
        let overlap=0,distance=Infinity;
        if (selectionRects?.length&&slices.length) {
          const sliceBoxes=(typeof rectsForSlices==='function'?rectsForSlices(slices):null)||estimatedSliceRects(layout,slices);
          for (const box of sliceBoxes) {
            for (const sr of selectionRects) {
              overlap+=rectOverlapArea(box,sr);
              distance=Math.min(distance,rectDistanceSq(box,sr));
            }
          }
        }
        candidates.push({
          paragraph,
          projectionName,
          start:span.start,
          end:span.end,
          overlap,
          distance,
          exact:formKey(projection.text.slice(span.start,span.end))===formKey(needle),
        });
      }
      if (spans.length) return true;
    }
    return false;
  };
  for (const paragraph of layout.paragraphs) {
    const joinedNeedles=dehyphenated&&dehyphenated!==cleanSelected?[dehyphenated,cleanSelected]:[cleanSelected];
    const foundJoined=collectFrom(paragraph,'joined',joinedNeedles);
    if (!foundJoined&&paragraph.hyphenated.text!==paragraph.joined.text) {
      const hyphenNeedles=compoundNeedle&&compoundNeedle!==cleanSelected?[compoundNeedle,cleanSelected]:[cleanSelected];
      collectFrom(paragraph,'hyphenated',hyphenNeedles);
    }
  }

  if (candidates.length) {
    candidates.sort((a,b)=>b.overlap-a.overlap||a.distance-b.distance||Number(b.exact)-Number(a.exact));
    const best=candidates[0];
    const req=buildPdfRequest(best.paragraph,best.start,best.end,source,kind,best.projectionName);
    if (req) return req;
  }

  // Fallback when selection spans multiple pages or non-standard text layer:
  // use the closest overlapping paragraph if available, else selectedText itself.
  let bestPara=null,bestArea=0;
  if (selectionRects?.length) {
    for (const paragraph of layout.paragraphs) {
      const area=selectionRects.reduce((sum,sr)=>sum+rectOverlapArea(paragraph.rect,sr),0);
      if (area>bestArea) { bestArea=area; bestPara=paragraph; }
    }
  }
  const fallbackSelected=dehyphenated||cleanSelected;
  const fallbackContext=bestPara?norm(bestPara.joined.text).slice(0,3000):fallbackSelected;
  return {
    kind:kind||selectionKind(fallbackSelected),
    selected:fallbackSelected,
    sentence:fallbackSelected.slice(0,2200),
    context:fallbackContext,
    before:'',
    after:'',
    source,
  };
}

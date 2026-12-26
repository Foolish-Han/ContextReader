import {norm, safeUrl, locateOccurrence, extractSentence, selectionKind} from '../shared/core.mjs';
import {normalizeMap,literalRanges} from '../shared/text.mjs';

// Captured glyphs use canvas bitmap coordinates. Selection rectangles use
// viewport CSS pixels, like WeRead's native .wr_selection boxes.
const LIMIT = 16000;
const finite = Number.isFinite;
const median = values => { const sorted = [...values].sort((a,b)=>a-b); return sorted[Math.floor(sorted.length/2)] || 0; };
const unsupportedText = text => /[\p{Co}\u0000-\u0008\u000e-\u001f\u007f]/u.test(text);
function rectangle(value) {
  if (!value) return null;
  const left=value.left??value.x, top=value.top??value.y;
  const width=value.width??value.right-left, height=value.height??value.bottom-top;
  if (![left,top,width,height].every(finite)||width<0||height<0) return null;
  return {left,top,width,height,right:left+width,bottom:top+height,x:left,y:top};
}
function union(rects) {
  if (!rects.length) return null;
  const left=Math.min(...rects.map(r=>r.left)),top=Math.min(...rects.map(r=>r.top));
  return rectangle({left,top,width:Math.max(...rects.map(r=>r.right))-left,height:Math.max(...rects.map(r=>r.bottom))-top});
}
function fingerprint(text) {
  let a=2166136261,b=5381;
  for(let i=0;i<text.length;i++){a=Math.imul(a^text.charCodeAt(i),16777619);b=Math.imul(b,33)^text.charCodeAt(i);}
  return (a>>>0).toString(36)+(b>>>0).toString(36);
}
function sourceOf(source={}) { return {url:safeUrl(source.url),title:norm(source.title).slice(0,240)}; }
function paragraphSources(paragraphs) {
  if(!Array.isArray(paragraphs))return [];
  let size=0;
  return paragraphs.slice(0,2000).flatMap((p,index)=>{
    if(!p||typeof p.text!=='string'||unsupportedText(p.text)||p.text.length>100000||(size+=p.text.length)>500000)return [];
    const text=norm(p.text);return text?[{offset:p.offset??index,text,index}]:[];
  });
}
function attachParagraph(scope,paragraphs) {
  const visible=normalizeMap(scope.text);if(!visible?.text)return;
  const matches=[];
  for(const paragraph of paragraphs){let at=-1;while((at=paragraph.text.indexOf(visible.text,at+1))>=0){matches.push({paragraph,at});if(matches.length>1)return;}}
  if(matches.length!==1)return;
  const {paragraph,at}=matches[0];
  scope.fullContext={text:paragraph.text,offset:paragraph.offset,index:paragraph.index,start:at,end:at+visible.text.length};
  scope.paragraphSources=paragraphs;scope.contextStatus='captured-paragraph';
}
function paragraphForLine(line,paragraphs) {
  const text=norm(line.glyphs.map(g=>g.text).join(''));if(!text)return null;
  let found=null;
  for(const paragraph of paragraphs)if(paragraph.text.includes(text)){if(found)return null;found=paragraph;}
  return found;
}

function measuredGlyphs(raw,clipped) {
  const ends=raw.advances;
  if(clipped||!Array.isArray(ends)||ends.length!==raw.text.length||ends.at(-1)!==1||
    !/^[a-z]{2,}$/iu.test(raw.text)||!ends.every((end,i)=>finite(end)&&end>(ends[i-1]??0)))return [raw];
  return ends.map((end,i)=>{
    const start=ends[i-1]??0;
    return {...raw,text:raw.text[i],x:raw.x+raw.width*start,width:raw.width*(end-start),runStart:i===0,runEnd:end===1};
  });
}

// A line wrap at a bitmap seam is evidence of continuity, not a complete
// source paragraph. Never join columns, gaps, indents, clipped or missing pages.
function attachFragments(scopes) {
  function continues(a,b) {
    if(a.fullContext||b.fullContext||a.source.url!==b.source.url||a.boundaries.end!=='canvas-end'||b.boundaries.start!=='canvas-start')return false;
    const last=a.lines.at(-1),first=b.lines[0],em=last.rect.height;
    const gap=b.page.top-a.page.bottom;
    return b.order===a.order+1&&Math.abs(a.page.left-b.page.left)<em/2&&Math.abs(a.page.width-b.page.width)<em/2&&
      Math.abs(gap)<=em&&a.page.bottom-last.rect.bottom<=em*1.5&&first.rect.top-b.page.top<=em*1.5&&
      Math.abs(first.rect.height-em)<em*.2&&Math.abs(first.left-a.margin)<em*.5&&Math.abs(first.left-b.margin)<em*.5&&
      !last.glyphs.at(-1).clipped&&!first.glyphs[0].clipped&&!/[.!?…。！？-]["'’”)]*\s*$/u.test(a.text);
  }
  for(let i=0;i<scopes.length;){
    const start=i++;
    while(i<scopes.length&&continues(scopes[i-1],scopes[i]))i++;
    if(i===start+1)continue;
    const parts=scopes.slice(start,i),text=parts.map(s=>norm(s.text)).join(' ');
    let at=0;
    for(const scope of parts){
      const end=at+norm(scope.text).length;
      scope.fragmentContext={text,start:at,end};at=end+1;
    }
  }
}

/** Build geometry-bounded paragraph fragments; no absent words or spaces are inferred. */
export function buildWeReadScopes(canvases, source={}, paragraphs=source.paragraphs) {
  if (!Array.isArray(canvases)) return [];
  const scopes=[],cleanSource=sourceOf(source),authoritative=paragraphSources(paragraphs);
  const ordered=canvases.slice(0,16).map((canvas,index)=>({canvas,index,rect:rectangle(canvas?.rect)}))
    .filter(item=>item.rect&&item.rect.width>0&&item.rect.height>0)
    .sort((a,b)=>Math.abs(a.rect.left-b.rect.left)>4?a.rect.left-b.rect.left:a.rect.top-b.rect.top||a.index-b.index);
  for(const [order,{canvas,index,rect}] of ordered.entries()){
    if (![canvas.width,canvas.height].every(n=>finite(n)&&n>0)||!Array.isArray(canvas.glyphs)||canvas.glyphs.length>LIMIT) continue;
    const rx=rect.width/canvas.width,ry=rect.height/canvas.height,glyphs=[];
    let invalid=false;
    for(const raw of canvas.glyphs){
      if(!raw||typeof raw.text!=='string'||!raw.text.length||raw.text.length>1600||unsupportedText(raw.text)||
        ![raw.x,raw.y,raw.width,raw.height,raw.baseline].every(finite)||raw.width<0||raw.height<=0){invalid=true;break;}
      if(raw.x+raw.width<=0||raw.y+raw.height<=0||raw.x>=canvas.width||raw.y>=canvas.height) continue;
      const clipped=raw.x<-.5||raw.y<-.5||raw.x+raw.width>canvas.width+.5||raw.y+raw.height>canvas.height+.5;
      if(glyphs.length+(raw.advances?raw.text.length:1)>LIMIT){invalid=true;break;}
      for(const g of measuredGlyphs(raw,clipped)){
        const glyphRect=rectangle({left:rect.left+g.x*rx,top:rect.top+g.y*ry,width:g.width*rx,height:g.height*ry});
        glyphs.push({...g,rect:glyphRect,cssBaseline:rect.top+g.baseline*ry,clipped});
      }
    }
    // A partially decoded canvas would silently join the words around a bad run.
    if(invalid||!glyphs.length) continue;
    glyphs.sort((a,b)=>a.cssBaseline-b.cssBaseline||a.rect.left-b.rect.left);
    const lines=[];
    for(const glyph of glyphs){
      const last=lines.at(-1),tolerance=Math.max(.5,Math.min(2,glyph.rect.height*.1));
      if(!last||Math.abs(last.baseline-glyph.cssBaseline)>tolerance)lines.push({baseline:glyph.cssBaseline,glyphs:[glyph]});
      else last.glyphs.push(glyph);
    }
    for(const line of lines){line.glyphs.sort((a,b)=>a.rect.left-b.rect.left);line.rect=union(line.glyphs.map(g=>g.rect));line.left=line.glyphs.find(g=>/\S/u.test(g.text))?.rect.left??line.rect.left;line.sourceParagraph=paragraphForLine(line,authoritative);}
    const gaps=lines.slice(1).map((line,i)=>line.baseline-lines[i].baseline).filter(n=>n>0);
    const normalGap=median(gaps),normalLeft=Math.min(...lines.map(line=>line.left));
    let pageSource=cleanSource;
    if(source.horizontal&&cleanSource.url){
      const heading=norm(lines[0].glyphs.map(g=>g.text).join(''));
      const chapter=norm(canvas.chapter||source.chapter)||heading;
      const url=new URL(cleanSource.url);
      url.searchParams.set('cr_chapter',fingerprint(chapter));
      pageSource={url:url.href,title:source.chapter||canvas.chapter?norm(`${cleanSource.title} ${chapter}`).slice(0,240):cleanSource.title};
    }
    let paragraph=[],paragraphIndex=0,boundary='canvas-start';
    const flush=endBoundary=>{
      if(!paragraph.length)return;
      let text='';const mapped=[],mappedLines=[];
      for(const line of paragraph){
        // Newlines represent observed line changes. They are not reconstructed
        // paragraph punctuation or an inferred missing word-space.
        if(text)text+='\n';const start=text.length,lineGlyphs=[];
        for(const glyph of line.glyphs){const mappedGlyph={...glyph,start:text.length,end:text.length+glyph.text.length};mapped.push(mappedGlyph);lineGlyphs.push(mappedGlyph);text+=glyph.text;}
        mappedLines.push({...line,start,end:text.length,glyphs:lineGlyphs});
      }
      const canvasId=String(canvas.id??index),id='weread-'+fingerprint(JSON.stringify([pageSource.url,canvasId,paragraphIndex++,text]));
      const scope={id,canvasId,text,glyphs:mapped,lines:mappedLines,rect:union(mapped.map(g=>g.rect)),source:pageSource,page:rect,order,margin:normalLeft,
        partial:true,boundaries:{start:boundary,end:endBoundary},contextStatus:'visible-fragment'};
      attachParagraph(scope,authoritative);scopes.push(scope);
      paragraph=[];boundary=endBoundary;
    };
    for(const line of lines){
      const previous=paragraph.at(-1),em=median(line.glyphs.map(g=>g.rect.height));
      const gap=previous&&line.baseline-previous.baseline;
      const indented=previous&&line.left-normalLeft>em*.75&&Math.abs(previous.left-line.left)>em*.5;
      const knownParagraph=paragraph.find(part=>part.sourceParagraph)?.sourceParagraph;
      const sourceChange=knownParagraph&&line.sourceParagraph&&knownParagraph!==line.sourceParagraph;
      const sourceContinuation=knownParagraph&&knownParagraph===line.sourceParagraph;
      if(sourceChange)flush('source-paragraph');
      else if(previous&&!sourceContinuation&&(normalGap&&gap>normalGap*1.45||gap>em*2||indented))flush(indented?'indent':'line-gap');
      paragraph.push(line);
    }
    flush('canvas-end');
  }
  attachFragments(scopes);
  return scopes;
}

function validRange(scope, start, end) {
  return !!scope&&typeof scope.text==='string'&&Number.isInteger(start)&&Number.isInteger(end)&&start>=0&&end>start&&end<=scope.text.length;
}

/** Native selection uses viewport boxes; paint stays in the bitmap's coordinate system. */
export function rectsForWeReadRange(scope, start, end, {bitmap=false}={}) {
  if(!validRange(scope,start,end))return [];
  const rows=[];
  for(const line of scope.lines){
    if(line.end<=start)continue;
    if(line.start>=end)break;
    let left=Infinity,top=Infinity,right=-Infinity,bottom=-Infinity;
    for(const glyph of line.glyphs){
      if(glyph.end<=start)continue;
      if(glyph.start>=end)break;
      // Measured Latin runs have character boundaries. Other runs remain indivisible.
      if(glyph.clipped||glyph.start<start||glyph.end>end)return [];
      const {x,y,width,height}=bitmap?glyph:glyph.rect;
      left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x+width);bottom=Math.max(bottom,y+height);
    }
    if(left===Infinity)continue;
    const rect=rectangle({left,top,width:right-left,height:bottom-top});
    if(bitmap){rect.start=Math.max(start,line.start);rect.end=Math.min(end,line.end);}
    rows.push(rect);
  }
  return rows;
}

function compositeScope(scopes) {
  let text='';const glyphs=[],lines=[],parts=[];
  for(const scope of scopes){
    if(text)text+='\n\n';const offset=text.length;text+=scope.text;
    const mapped=scope.glyphs.map(g=>({...g,start:g.start+offset,end:g.end+offset}));
    const map=new Map(scope.glyphs.map((g,i)=>[g,mapped[i]]));glyphs.push(...mapped);
    lines.push(...scope.lines.map(line=>({...line,start:line.start+offset,end:line.end+offset,glyphs:line.glyphs.map(g=>map.get(g))})));
    parts.push({id:scope.id,start:offset,end:text.length,scope});
  }
  return {id:'weread-'+fingerprint(scopes.map(s=>s.id).join('|')),text,glyphs,lines,parts,source:scopes[0].source,
    rect:union(scopes.map(s=>s.rect)),partial:true,contextStatus:'visible-fragment'};
}

// Native boxes use advance widths but can be translated a few CSS pixels from
// the actual canvas run. Centre overlap alone can accidentally select a comma.
function candidatesForRect(scopes,rect) {
  const candidates=[];
  for(let scopeIndex=0;scopeIndex<scopes.length;scopeIndex++)for(const line of scopes[scopeIndex].lines){
    const cy=(line.rect.top+line.rect.bottom)/2;if(cy<rect.top-1||cy>rect.bottom+1)continue;
    const glyphs=line.glyphs;
    for(let first=0;first<glyphs.length;first++){
      const startGlyph=glyphs[first],dx=rect.left-startGlyph.rect.left;
      if(Math.abs(dx)>4||startGlyph.clipped)continue;
      for(let last=first;last<glyphs.length;last++){
        const endGlyph=glyphs[last],next=glyphs[last+1];
        const right=next?next.rect.left:endGlyph.rect.right,width=right-startGlyph.rect.left;
        if(width>rect.width+1)break;
        if(Math.abs(width-rect.width)>1||endGlyph.clipped)continue;
        const selected=glyphs.slice(first,last+1);
        if(selected.some(g=>g.clipped))continue;
        candidates.push({scopeIndex,start:startGlyph.start,end:endGlyph.end,glyphs:selected,dx,widthError:Math.abs(width-rect.width)});
        if(candidates.length>64)return [];
      }
    }
  }
  // Native DOM widths are quantized to CSS pixels independently of the canvas
  // scale. Prefer the half-pixel precision tier when available; at narrow widths
  // a shifted neighbouring substring can otherwise fit the broad 1px allowance.
  const precise=candidates.filter(candidate=>candidate.widthError<=.5);
  const tier=precise.length?precise:candidates;
  const snapped=tier.filter(c=>c.glyphs[0].runStart!==false&&c.glyphs.at(-1).runEnd!==false);
  if(snapped.length)return snapped;
  // Equal-width letters inside one measured run can both fall in the native
  // translation tolerance. Use the closest advance only within that run;
  // ties, separate draws and overlapping pages remain ambiguous.
  const run=tier[0]?.glyphs[0].advances;
  if(!run||tier.length<2||!tier.every(c=>c.scopeIndex===tier[0].scopeIndex&&c.glyphs.every(g=>g.advances===run)))return tier;
  const distance=Math.min(...tier.map(c=>Math.abs(c.dx)));
  return tier.filter(c=>Math.abs(c.dx)===distance);
}

/** Native selection rectangles must identify one uninterrupted glyph sequence. */
export function selectionFromWeReadRects(scopes, selectionRects) {
  if(!Array.isArray(scopes)||!scopes.length||!Array.isArray(selectionRects)||!selectionRects.length||selectionRects.length>200)return null;
  const rects=selectionRects.map(rectangle);if(rects.some(r=>!r||!r.width||!r.height))return null;
  const lists=rects.map(r=>candidatesForRect(scopes,r));if(lists.some(list=>!list.length))return null;
  // A common translation across lines can disambiguate a narrow letter. Keep
  // every consistent solution, then require one exact set of character ranges.
  const solutions=new Map();let visits=0,exhausted=false;
  const walk=(index,chosen,minDx,maxDx)=>{
    if(++visits>4096){exhausted=true;return;}
    if(solutions.size>1)return;
    if(index===lists.length){const sorted=[...chosen].sort((a,b)=>a.scopeIndex-b.scopeIndex||a.start-b.start),key=sorted.map(c=>[c.scopeIndex,c.start,c.end].join(':')).join('|');solutions.set(key,sorted);return;}
    for(const candidate of lists[index]){const lo=Math.min(minDx,candidate.dx),hi=Math.max(maxDx,candidate.dx);if(hi-lo<=1)walk(index+1,[...chosen,candidate],lo,hi);}
  };
  walk(0,[],Infinity,-Infinity);if(exhausted||solutions.size!==1)return null;
  const chosen=[...solutions.values()][0],hits=chosen.flatMap(c=>c.glyphs.map(glyph=>({scopeIndex:c.scopeIndex,glyph})));
  const first=hits[0],last=hits.at(-1),involved=scopes.slice(first.scopeIndex,last.scopeIndex+1);
  if(involved.some(s=>s.source?.url!==involved[0].source?.url))return null;
  const selected=new Set(hits.map(hit=>hit.glyph));
  for(let i=first.scopeIndex;i<=last.scopeIndex;i++)for(const g of scopes[i].glyphs){
    if(i===first.scopeIndex&&g.end<=first.glyph.start||i===last.scopeIndex&&g.start>=last.glyph.end)continue;
    if(/\S/u.test(g.text)&&!selected.has(g))return null;
  }
  if(first.scopeIndex===last.scopeIndex)return {scope:scopes[first.scopeIndex],start:first.glyph.start,end:last.glyph.end};
  const scope=compositeScope(scopes),start=scope.parts[first.scopeIndex].start+first.glyph.start,end=scope.parts[last.scopeIndex].start+last.glyph.end;
  return {scope,start,end};
}

function mappedContext(scope,start,end) {
  const context=scope.fullContext||scope.fragmentContext;
  if(context){
    const prefix=scope.text.slice(0,start),at=norm(prefix).length+(/\s$/u.test(prefix)&&norm(prefix)?1:0);
    return {text:context.text,start:context.start+at,end:context.start+at+norm(scope.text.slice(start,end)).length};
  }
  if(!scope.parts)return null;
  const first=scope.parts.find(p=>p.start<=start&&p.end>start),last=scope.parts.find(p=>p.start<end&&p.end>=end);
  if(!first?.scope.fullContext||!last?.scope.fullContext)return null;
  const sources=first.scope.paragraphSources;if(!sources||sources!==last.scope.paragraphSources)return null;
  const firstContext=mappedContext(first.scope,start-first.start,Math.min(first.end,end)-first.start),lastContext=mappedContext(last.scope,Math.max(last.start,start)-last.start,end-last.start);
  const firstIndex=sources.findIndex(p=>p.index===first.scope.fullContext.index),lastIndex=sources.findIndex(p=>p.index===last.scope.fullContext.index);
  if(firstIndex<0||lastIndex<firstIndex)return null;
  const selectedSources=sources.slice(firstIndex,lastIndex+1),text=selectedSources.map(p=>p.text).join(' ');
  const offset=selectedSources.slice(0,-1).reduce((sum,p)=>sum+p.text.length+1,0);
  const mapped={text,start:firstContext.start,end:offset+lastContext.end};
  return norm(text.slice(mapped.start,mapped.end))===norm(scope.text.slice(start,end))?mapped:null;
}

/** Project a saved full-paragraph occurrence back onto its captured page fragment. */
export function locateWeReadRequest(scopes,request) {
  if(!Array.isArray(scopes)||!request)return null;
  if(request.source?.url){
    const url=safeUrl(request.source.url);
    scopes=scopes.filter(s=>s.source.url===url);
  }
  const found=[];
  for(const scope of scopes){
    const context=scope.fullContext||scope.fragmentContext;
    if(!context){const match=locateOccurrence(scope.text,request);if(match&&rectsForWeReadRange(scope,match.start,match.end).length)found.push({scope,...match});continue;}
    const match=locateOccurrence(context.text,request),map=normalizeMap(scope.text);
    if(!match||match.start<context.start||match.end>context.end)continue;
    const start=map.starts[match.start-context.start],end=map.ends[match.end-context.start-1];
    if(rectsForWeReadRange(scope,start,end).length)found.push({scope,start,end});
  }
  if(found.length===1)return found[0];
  if(found.length||scopes.length<2)return null;
  const scope=compositeScope(scopes),needle=norm(request.selected);
  if(!needle)return null;
  const candidates=[];
  for(const {start,end} of literalRanges(scope.text,needle,{whole:false})){
    const candidate=requestForWeReadSelection(scope,{start,end});
    if(candidate&&candidate.before===norm(request.before)&&candidate.after===norm(request.after)&&
      (mappedContext(scope,start,end)?.text||norm(scope.text)).includes(norm(request.context)))candidates.push({scope,start,end});
    if(candidates.length>1)return null;
  }
  return candidates.length===1?candidates[0]:null;
}

function boundedWindow(text,start,end,limit) {
  if(text.length<=limit)return norm(text);
  const remaining=limit-(end-start),left=Math.min(start,Math.floor(remaining/2)),right=Math.min(text.length-end,remaining-left);
  const from=Math.max(0,start-(remaining-right));
  return norm(text.slice(from,Math.min(text.length,end+right)));
}

/** Build a normal existing-task request from captured text, never from inferred text. */
export function requestForWeReadSelection(scope, range, source=scope?.source) {
  let {start,end}=range||{};if(!validRange(scope,start,end))return null;
  while(start<end&&/\s/u.test(scope.text[start]))start++;while(end>start&&/\s/u.test(scope.text[end-1]))end--;
  if(start===end||!rectsForWeReadRange(scope,start,end).length)return null;
  const selected=norm(scope.text.slice(start,end));if(!selected||selected.length>1600)return null;
  const full=mappedContext(scope,start,end),text=full?.text||norm(scope.text),prefix=scope.text.slice(0,start);
  const at=full?.start??norm(prefix).length+(/\s$/u.test(prefix)&&norm(prefix)?1:0),finish=full?.end??at+selected.length;
  if(norm(text.slice(at,finish))!==selected)return null;
  const before=norm(text.slice(0,at)).slice(-400),after=norm(text.slice(finish)).slice(0,400);
  return {kind:selectionKind(selected),
    selected,sentence:extractSentence(text,at,finish,2200)||selected,
    context:boundedWindow(text,at,finish,3200),before,after,source:sourceOf(source)};
}

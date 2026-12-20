import {
  makeMatcher,norm,expandSelection,extractSentence,expressionKind,selectionKind,
  parseZoteroSourceUrl,canonicalizeSourceUrl,locateOccurrence,safeUrl,
} from '../shared/core.mjs';
import {completeTermSelection,selectionEdges,formKey} from '../shared/text.mjs';
import {markTypes,markPalette,markStyle,taskMark} from '../shared/marks.mjs';
import {buildPdfLayout,matchPdfLayout,locatePdfAnchor,buildPdfRequest,requestForPdfSelection} from '../shared/pdf-text.mjs';

const XHTML='http://www.w3.org/1999/xhtml';
const HOVER_INTENT_MS=85;
const CORRIDOR_INTENT_MS=170;
const HIT_RANK={confirm:4,attention:4,pending:3,suggestion:2,known:1,phrase:1,passage:0};
const MARK_KINDS=Object.keys(markTypes);
const WAVY_SVG=color=>`url("data:image/svg+xml,${encodeURIComponent(`<svg xmlns='http://www.w3.org/2000/svg' width='8' height='4' viewBox='0 0 8 4'><path d='M0 3 Q2 0 4 3 T8 3' fill='none' stroke='${color}' stroke-width='1.5'/></svg>`)}")`;

const inRect=(x,y,r)=>x>=r.left&&x<=r.right&&y>=r.top&&y<=r.bottom;
const distSq=(x,y,r)=>Math.max(0,r.left-x,x-r.right)**2+Math.max(0,r.top-y,y-r.bottom)**2;
const markKey=m=>m.task?'task:'+m.task.id:m.entry?'entry:'+m.entry.id:'passage:'+m.passage.id;

function unionRect(rects){
  if(!rects.length)return {left:0,top:0,right:0,bottom:0,width:0,height:0};
  const left=Math.min(...rects.map(r=>r.left)),top=Math.min(...rects.map(r=>r.top));
  const right=Math.max(...rects.map(r=>r.right)),bottom=Math.max(...rects.map(r=>r.bottom));
  return {left,top,right,bottom,width:right-left,height:bottom-top};
}

function mergeLineRects(rects){
  if(rects.length<=1)return rects;
  const sorted=[...rects].sort((a,b)=>a.top-b.top||a.left-b.left);
  const merged=[];
  for(const r of sorted){
    const last=merged.at(-1);
    if(last&&Math.abs(last.top-r.top)<3&&Math.abs(last.bottom-r.bottom)<3&&r.left<=last.right+2){
      last.right=Math.max(last.right,r.right);
      last.top=Math.min(last.top,r.top);
      last.bottom=Math.max(last.bottom,r.bottom);
      last.width=last.right-last.left;
      last.height=last.bottom-last.top;
    }else merged.push({...r,width:r.right-r.left,height:r.bottom-r.top});
  }
  return merged;
}

function toMainWindowRect(viewWin,mainWin,viewportRect){
  const dx=(Number(viewWin?.mozInnerScreenX)||0)-(Number(mainWin?.mozInnerScreenX)||0);
  const dy=(Number(viewWin?.mozInnerScreenY)||0)-(Number(mainWin?.mozInnerScreenY)||0);
  return {
    left:viewportRect.left+dx,
    top:viewportRect.top+dy,
    right:viewportRect.right+dx,
    bottom:viewportRect.bottom+dy,
    width:viewportRect.width,
    height:viewportRect.height,
  };
}

export function sourceForReader(reader,pageIndex=null){
  const item=reader?.itemID?Zotero.Items.get(reader.itemID):null;
  if(!item)return {url:'',title:'Zotero 文献'};
  const library=Zotero.Libraries.get(item.libraryID);
  const libraryPath=library?.libraryType==='group'?`groups/${Zotero.Groups.getGroupIDFromLibraryID(item.libraryID)}`:'library';
  const action=reader.type==='pdf'?'open-pdf':'select';
  const base=`zotero://${action}/${libraryPath}/items/${item.key}`;
  const page=Number.isInteger(pageIndex)&&pageIndex>=0?pageIndex+1:0;
  const url=page&&action==='open-pdf'?`${base}?page=${page}`:base;
  let title='';
  try{
    const parent=item.parentItemID?Zotero.Items.get(item.parentItemID):null;
    title=norm(parent?.getField?.('title')||item.getField?.('title')||item.attachmentFilename||'Zotero 文献');
  }catch{title='Zotero 文献';}
  if(page&&action==='open-pdf')title=`${title.slice(0,220)} (p.${page})`;
  return {url,title:title.slice(0,240)};
}

// Collects every visible text node inside a PDF page's .textLayer without
// modifying any DOM node inside .textLayer (preserving Zotero's native text
// selection & annotation offset mapping).
function extractPdfPageSpans(viewDoc,pageEl){
  const textLayer=pageEl.querySelector('.textLayer');
  if(!textLayer)return null;
  const pageRect=pageEl.getBoundingClientRect();
  if(!pageRect||pageRect.width<=0||pageRect.height<=0)return null;
  const spans=[],nodeById=new Map();
  const walker=viewDoc.createTreeWalker(textLayer,viewDoc.defaultView.NodeFilter.SHOW_TEXT);
  let node,id=0;
  while((node=walker.nextNode())){
    const text=String(node.nodeValue||'');
    if(!text)continue;
    const parent=node.parentElement;
    if(!parent||parent.closest('[data-cr-owned]'))continue;
    const range=viewDoc.createRange();
    range.selectNodeContents(node);
    const rect=range.getBoundingClientRect();
    if(!rect||rect.height<=0)continue;
    const spanId=++id;
    nodeById.set(spanId,node);
    spans.push({
      id:spanId,
      text,
      left:rect.left-pageRect.left,
      top:rect.top-pageRect.top,
      right:rect.right-pageRect.left,
      bottom:rect.bottom-pageRect.top,
      width:rect.width,
      height:rect.height,
    });
  }
  return {spans,nodeById,pageRect};
}

function rectsForSlices(viewDoc,nodeById,pageRect,slices){
  const raw=[];
  for(const slice of slices){
    const node=nodeById.get(slice.spanId);
    if(!node)continue;
    const len=node.nodeValue.length;
    const start=Math.max(0,Math.min(slice.rawStart,len));
    const end=Math.max(start,Math.min(slice.rawEnd,len));
    if(end<=start)continue;
    try{
      const range=viewDoc.createRange();
      range.setStart(node,start);
      range.setEnd(node,end);
      for(const r of range.getClientRects()){
        if(r.width<=0.5||r.height<=0.5)continue;
        raw.push({
          left:r.left-pageRect.left,
          top:r.top-pageRect.top,
          right:r.right-pageRect.left,
          bottom:r.bottom-pageRect.top,
          width:r.width,
          height:r.height,
        });
      }
    }catch{}
  }
  return mergeLineRects(raw);
}

function createMarkBox(viewDoc,rect,kind,dark){
  const type=markTypes[kind]||markTypes.known;
  const pal=markPalette(kind,dark);
  const el=viewDoc.createElementNS(XHTML,'span');
  el.setAttribute('data-cr-mark',kind);
  el.setAttribute('data-cr-owned','1');
  const blend=dark?'plus-lighter':'multiply';
  const alpha=dark?(kind==='overlap'?42:34):(kind==='overlap'?58:48);
  let underlineStyle='';
  if(type.line==='wavy'){
    underlineStyle=`background-image:${WAVY_SVG(pal.underline)};background-repeat:repeat-x;background-position:left bottom;background-size:8px 4px;padding-bottom:2px;`;
  }else{
    const width=type.line==='double'?'3px':type.thickness||'1.5px';
    underlineStyle=`border-bottom:${width} ${type.line} ${pal.underline};`;
  }
  el.style.cssText=`position:absolute;box-sizing:border-box;pointer-events:none;border-radius:2px;left:${rect.left.toFixed(2)}px;top:${rect.top.toFixed(2)}px;width:${rect.width.toFixed(2)}px;height:${rect.height.toFixed(2)}px;background-color:color-mix(in srgb,${pal.background} ${alpha}%,transparent);mix-blend-mode:${blend};${underlineStyle}`;
  return el;
}

export function createReaderController({
  pluginID,
  engine,
  cardHost,
  getMainWindow,
  getConfig,
  toggleMarksGlobal,
}){
  let entries=[],matcher=()=>[],destroyed=false,pollTimer=null;
  const attachedViews=new Map(); // viewWin -> controller state
  const toolbarButtons=new Set();
  const readerStyles=new Set();
  const readerListeners=[];

  const SVG_NS='http://www.w3.org/2000/svg';
  function createBookSvg(doc){
    const svg=doc.createElementNS(SVG_NS,'svg');
    svg.setAttribute('viewBox','0 0 24 24');
    svg.setAttribute('width','13');
    svg.setAttribute('height','13');
    svg.setAttribute('fill','none');
    svg.setAttribute('stroke','currentColor');
    svg.setAttribute('stroke-width','2');
    svg.setAttribute('stroke-linecap','round');
    svg.setAttribute('stroke-linejoin','round');
    svg.setAttribute('aria-hidden','true');
    for(const d of ['M12 7v14','M3 18a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1h5a4 4 0 0 1 4 4 4 4 0 0 1 4-4h5a1 1 0 0 1 1 1v13a1 1 0 0 1-1 1h-6a3 3 0 0 0-3 3 3 3 0 0 0-3-3z']){
      const p=doc.createElementNS(SVG_NS,'path');
      p.setAttribute('d',d);
      svg.appendChild(p);
    }
    return svg;
  }

  const READER_UI_CSS=`
    .selection-popup .custom-sections:has(.cr-selection-actions) { padding-top: 4px; }
    .selection-popup .custom-sections .section:has(.cr-selection-actions) {
      padding: 6px 0 0;
      border-top: 0.5px solid var(--color-border50, color-mix(in srgb, var(--fill-primary, currentColor) 14%, transparent));
    }
    .cr-selection-actions {
      display: flex;
      align-items: center;
      gap: 5px;
      width: 100%;
      font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", "PingFang SC", "Noto Sans SC", sans-serif;
    }
    .cr-sel-btn {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 4px;
      height: 28px;
      min-width: 0;
      padding: 0 9px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 550;
      line-height: 1;
      letter-spacing: -0.005em;
      white-space: nowrap;
      cursor: pointer;
      user-select: none;
      box-sizing: border-box;
      transition: background-color 140ms ease-out, border-color 140ms ease-out, opacity 140ms ease-out;
    }
    .cr-sel-btn:focus-visible {
      outline: 2px solid #12a594;
      outline-offset: 1px;
    }
    .cr-sel-btn svg {
      width: 13px;
      height: 13px;
      flex-shrink: 0;
    }
    .cr-sel-btn.is-primary {
      flex: 1.15 1 0;
      border: 0.5px solid transparent;
      background: #21201c;
      color: #fdfdfc;
    }
    .cr-sel-btn.is-primary svg { color: #2dd4bf; }
    .cr-sel-btn.is-primary:hover { background: #3b3a35; }
    .cr-sel-btn.is-secondary {
      flex: 0.95 1 0;
      border: 0.5px solid var(--color-border, rgba(0, 0, 0, 0.14));
      background: var(--fill-quinary, rgba(0, 0, 0, 0.04));
      color: var(--fill-primary, #21201c);
      font-weight: 500;
    }
    .cr-sel-btn.is-secondary:hover {
      background: var(--fill-quarternary, rgba(0, 0, 0, 0.09));
      border-color: var(--fill-tertiary, rgba(0, 0, 0, 0.22));
    }
    :root[data-color-scheme="dark"] .cr-sel-btn.is-primary {
      background: #eeeeec;
      color: #191918;
    }
    :root[data-color-scheme="dark"] .cr-sel-btn.is-primary svg { color: #0d9488; }
    :root[data-color-scheme="dark"] .cr-sel-btn.is-primary:hover { background: #dcdad3; }
    @media (prefers-color-scheme: dark) {
      :root:not([data-color-scheme="light"]) .cr-sel-btn.is-primary {
        background: #eeeeec;
        color: #191918;
      }
      :root:not([data-color-scheme="light"]) .cr-sel-btn.is-primary svg { color: #0d9488; }
      :root:not([data-color-scheme="light"]) .cr-sel-btn.is-primary:hover { background: #dcdad3; }
    }
    .cr-toolbar-toggle {
      display: inline-flex;
      align-items: center;
      justify-content: center;
      gap: 6px;
      width: auto !important;
      min-width: auto !important;
      padding: 0 10px !important;
      height: 26px;
      border-radius: 6px;
      font-size: 12px;
      font-weight: 500;
      line-height: 1;
      white-space: nowrap;
      flex-shrink: 0;
      cursor: pointer;
      border: 0.5px solid var(--color-border, color-mix(in srgb, currentColor 24%, transparent));
      background: transparent;
      color: var(--fill-primary, currentColor);
      transition: background-color 140ms ease-out, border-color 140ms ease-out, opacity 140ms ease-out;
    }
    .cr-toolbar-toggle:hover {
      background: var(--fill-quinary, rgba(128, 128, 128, 0.12));
      border-color: var(--fill-tertiary, color-mix(in srgb, currentColor 36%, transparent));
    }
    .cr-toolbar-toggle:focus-visible {
      outline: 2px solid #12a594;
      outline-offset: 1px;
    }
    .cr-toolbar-toggle .cr-toolbar-dot {
      width: 6px;
      height: 6px;
      border-radius: 50%;
      flex-shrink: 0;
      transition: background-color 160ms ease-out;
    }
    @media (prefers-reduced-motion: no-preference) {
      .cr-sel-btn, .cr-toolbar-toggle {
        transition: background-color 140ms ease-out, border-color 140ms ease-out, opacity 140ms ease-out, scale 100ms ease-out;
      }
      .cr-sel-btn:active, .cr-toolbar-toggle:active { scale: 0.97; }
    }
  `;

  function ensureReaderUiStyle(doc){
    if(!doc?.head)return;
    let styleEl=doc.getElementById('cr-reader-ui-style');
    if(!styleEl){
      styleEl=doc.createElementNS(XHTML,'style');
      styleEl.id='cr-reader-ui-style';
      styleEl.setAttribute('data-cr-owned','1');
      doc.head.appendChild(styleEl);
      readerStyles.add(styleEl);
    }
    if(styleEl.textContent!==READER_UI_CSS)styleEl.textContent=READER_UI_CSS;
  }

  function dismissZoteroSelectionPopup(reader){
    try{
      const internal=reader?._internalReader;
      const views=Array.isArray(internal?._views)?internal._views:[internal?._primaryView,internal?._secondaryView].filter(Boolean);
      for(const view of views){
        // Always use Zotero's own clearSelection() (or _setSelectionRanges() with
        // no args) so _selectionRanges stays a content-compartment Array; passing
        // a chrome-compartment [] triggers Xray Permission Denied on all later clicks.
        if(typeof view?.clearSelection==='function'){
          try{view.clearSelection();}catch{}
        }else if(typeof view?._setSelectionRanges==='function'){
          try{view._setSelectionRanges();}catch{}
        }
        try{view?._clearPointerAction?.();}catch{}
        try{view?._onSetSelectionPopup?.(null);}catch{}
        try{view?._render?.();}catch{}
      }
      const outerWin=reader?._iframeWindow;
      if(internal?._updateState){
        const patch={primaryViewSelectionPopup:null,secondaryViewSelectionPopup:null};
        internal._updateState(outerWin&&typeof Components!=='undefined'?Components.utils.cloneInto(patch,outerWin):patch);
      }
    }catch{}
    for(const {win:vw} of getActiveViews(reader)){
      try{vw.getSelection?.()?.removeAllRanges?.();}catch{}
    }
  }

  function selectionAnchorInMainWindow(reader,doc,fallbackRect,mainWin){
    for(const {win:vw} of getActiveViews(reader)){
      try{
        const sel=vw.getSelection?.();
        if(sel&&sel.rangeCount&&!sel.isCollapsed){
          const r=sel.getRangeAt(0).getBoundingClientRect();
          if(r&&r.width>0&&r.height>0)return toMainWindowRect(vw,mainWin,r);
        }
      }catch{}
    }
    return toMainWindowRect(doc.defaultView,mainWin,fallbackRect);
  }

  function getActiveViews(reader){
    const result=[];
    const seenDocs=new Set();
    const push=(win,view,isPdfHint)=>{
      if(!win)return;
      try{
        const doc=win.document;
        if(!doc?.documentElement||seenDocs.has(doc))return;
        seenDocs.add(doc);
        result.push({win,view,isPdf:isPdfHint});
      }catch{}
    };
    const internal=reader?._internalReader;
    const views=Array.isArray(internal?._views)?internal._views:[internal?._primaryView,internal?._secondaryView].filter(Boolean);
    for(const view of views){
      const vw=view?._iframeWindow;
      const href=String(vw?.location?.href||'');
      const isPdf=href.includes('/pdf/')||!!vw?.document?.querySelector('.pdfViewer,.page .canvasWrapper');
      push(vw,view,isPdf);
    }
    if(!result.length){
      try{
        const outerDoc=reader?._iframeWindow?.document;
        if(outerDoc){
          for(const frame of outerDoc.querySelectorAll('iframe')){
            const fw=frame.contentWindow;
            const href=String(fw?.location?.href||'');
            if(!href||href==='about:blank')continue;
            const isPdf=href.includes('/pdf/')||!!fw?.document?.querySelector('.pdfViewer,.page .canvasWrapper');
            push(fw,internal?._primaryView||null,isPdf);
          }
        }
      }catch{}
    }
    return result;
  }

  function isViewDark(view,viewWin){
    try{
      if(view?._themeColorScheme==='dark')return true;
      if(view?._themeColorScheme==='light')return false;
      const bg=viewWin.getComputedStyle(viewWin.document.body).backgroundColor;
      const m=bg.match(/\d+/g);
      if(m&&m.length>=3){
        const lum=(0.2126*Number(m[0])+0.7152*Number(m[1])+0.0722*Number(m[2]))/255;
        return lum<0.35;
      }
    }catch{}
    return false;
  }

  function markPayload(mark,multiMatch){
    const request=mark.task?.request||mark.passage?.request||mark.request;
    const next=mark.entry?{...request,entryId:mark.entry.id}:request;
    return {
      mode:mark.task?'selection':mark.passage?'passage':'known',
      entry:mark.entry,
      snippetId:mark.passage?.id,
      request:next,
      savedOnly:multiMatch&&!mark.task,
    };
  }

  function openSelectionRequest(original,anchorMainRect,{autoSubmit=false}={}){
    if(!original?.selected)return;
    let request=completeTermSelection(original);
    const exact=request.kind==='term'?matcher(request.selected).filter(m=>m.start===0&&m.end===request.selected.length):[];
    if(exact.length===1)request={...request,entryId:exact[0].entry.id};
    cardHost.open(
      {mode:'selection',request,completedWord:request.selected.length>original.selected.length,autoSubmit},
      anchorMainRect,
      {pin:true,stack:[],markPayloadFn:markPayload}
    );
  }

  function attachView(reader,viewWin,view,isPdf){
    if(attachedViews.has(viewWin))return attachedViews.get(viewWin);
    const viewDoc=viewWin.document;
    const state={
      reader,
      viewWin,
      view,
      isPdf,
      pages:new Map(), // pageEl -> { pageIndex, layout, nodeById, marks, pageRect }
      refStartPage:Infinity,
      appendixAfterRefPage:Infinity,
      htmlMarks:[],
      htmlNodeHits:new WeakMap(),
      htmlStyle:null,
      passages:[],
      pageTasks:[],
      scanTimer:null,
      hoverTimer:null,
      hoverCandidate:null,
      pointerFrame:0,
      pointerX:0,
      pointerY:0,
      prevPointerX:undefined,
      prevPointerY:undefined,
      observer:null,
      disposed:false,
    };

    const docUrl=canonicalizeSourceUrl(sourceForReader(reader).url);

    function clearPdfOverlays(){
      try{
        for(const layer of viewDoc.querySelectorAll('.cr-pdf-marks[data-cr-owned="1"]'))layer.remove();
      }catch{}
      state.pages.clear();
    }

    function clearHtmlHighlights(){
      try{
        for(const kind of MARK_KINDS)viewWin.CSS?.highlights?.delete('context-reader-'+kind);
      }catch{}
      state.htmlMarks=[];
      state.htmlNodeHits=new WeakMap();
    }

    async function refreshDocAnchors(){
      if(!docUrl||state.disposed)return;
      try{
        const [tasks,savedPassages]=await Promise.all([
          engine.dispatch('CR_PAGE_TASKS',{url:docUrl}),
          engine.dispatch('CR_PAGE_PASSAGES',{url:docUrl,includeOrigin:true}),
        ]);
        if(state.disposed)return;
        state.pageTasks=tasks||[];
        state.passages=savedPassages||[];
      }catch{}
    }

    function scanPdf(){
      const cfg=getConfig();
      if(!cfg.marksEnabled||(!entries.length&&!state.pageTasks.length&&!state.passages.length)){
        clearPdfOverlays();
        return;
      }
      const dark=isViewDark(state.view,viewWin);
      const pageEls=[...viewDoc.querySelectorAll('.page[data-page-number]')]
        .map(el=>({el,pageNum:parseInt(el.dataset.pageNumber,10)}))
        .filter(item=>Number.isInteger(item.pageNum)&&item.pageNum>=1)
        .sort((a,b)=>a.pageNum-b.pageNum);
      const activeSet=new Set(pageEls.map(item=>item.el));
      for(const el of [...state.pages.keys()])if(!activeSet.has(el))state.pages.delete(el);

      const anchors=[
        ...state.passages.map(p=>({passage:p,request:p.request})),
        ...state.pageTasks.map(task=>({task,request:task.request})),
      ];
      const foundTaskIds=new Set();

      // Pass 1: extract visible pages in reading order and update document-level
      // References / Appendix page boundaries so multi-page bibliographies stay skipped.
      const prepared=[];
      for(const {el:pageEl,pageNum} of pageEls){
        const pageIndex=pageNum-1;
        const extracted=extractPdfPageSpans(viewDoc,pageEl);
        if(!extracted||!extracted.spans.length){
          pageEl.querySelector('.cr-pdf-marks[data-cr-owned="1"]')?.remove();
          state.pages.delete(pageEl);
          continue;
        }
        const probe=buildPdfLayout(extracted.spans,{
          pageIndex,
          startsInReferences:pageIndex>state.refStartPage&&pageIndex<state.appendixAfterRefPage,
        });
        if(probe.hasReferenceHeading&&pageIndex<state.refStartPage){
          state.refStartPage=pageIndex;
          if(state.appendixAfterRefPage<=pageIndex)state.appendixAfterRefPage=Infinity;
        }
        if(probe.hasAppendixHeading&&pageIndex>state.refStartPage&&pageIndex<state.appendixAfterRefPage){
          state.appendixAfterRefPage=pageIndex;
        }
        prepared.push({pageEl,pageIndex,extracted,probe});
      }

      // Pass 2: finalize layouts using up-to-date document reference boundaries and paint overlays.
      for(const {pageEl,pageIndex,extracted,probe} of prepared){
        const {spans,nodeById,pageRect}=extracted;
        const startsInReferences=pageIndex>state.refStartPage&&pageIndex<state.appendixAfterRefPage;
        const layout=(startsInReferences&&!probe.paragraphs[0]?.isReferenceSection&&!probe.hasAppendixHeading)
          ?buildPdfLayout(spans,{pageIndex,startsInReferences})
          :probe;
        const source=sourceForReader(reader,pageIndex);
        const {matches,overlaps}=matchPdfLayout(layout,matcher,{skipReferences:cfg.skipReferences});
        const pageMarks=[];

        for(const anchor of anchors){
          const loc=locatePdfAnchor(layout,anchor.request);
          if(!loc)continue;
          const rects=rectsForSlices(viewDoc,nodeById,pageRect,loc.slices);
          if(!rects.length)continue;
          if(anchor.task)foundTaskIds.add(anchor.task.id);
          pageMarks.push({
            ...anchor,
            kind:anchor.task?taskMark(anchor.task.state):'passage',
            surface:loc.surface,
            rects,
            union:unionRect(rects),
            companions:[],
            request:anchor.request,
          });
          if(anchor.task?.state==='confirm'&&anchor.task.suggested){
            const expanded=expandSelection(anchor.request,anchor.task.suggested);
            const proposed=expanded&&locatePdfAnchor(layout,expanded);
            if(proposed){
              const pRects=rectsForSlices(viewDoc,nodeById,pageRect,proposed.slices);
              if(pRects.length){
                pageMarks.push({
                  ...anchor,
                  kind:'suggestion',
                  surface:proposed.surface,
                  rects:pRects,
                  union:unionRect(pRects),
                  companions:[],
                  request:expanded,
                });
              }
            }
          }
        }

        const markByMatch=new Map();
        for(const m of matches){
          const rects=rectsForSlices(viewDoc,nodeById,pageRect,m.slices);
          if(!rects.length)continue;
          const req=buildPdfRequest(m.paragraph,m.start,m.end,source,'term',m.projection);
          if(!req)continue;
          const item={
            entry:m.entry,
            kind:m.kind,
            surface:m.surface,
            rects,
            union:unionRect(rects),
            companions:[],
            request:req,
          };
          markByMatch.set(m,item);
          pageMarks.push(item);
        }
        for(const [m,item] of markByMatch){
          item.companions=m.companions.map(c=>markByMatch.get(c)).filter(Boolean);
        }

        let layer=pageEl.querySelector('.cr-pdf-marks[data-cr-owned="1"]');
        if(!pageMarks.length){
          layer?.remove();
          state.pages.set(pageEl,{pageIndex,layout,nodeById,marks:[],pageRect});
          continue;
        }
        if(!layer){
          layer=viewDoc.createElementNS(XHTML,'div');
          layer.className='cr-pdf-marks';
          layer.setAttribute('data-cr-owned','1');
          layer.setAttribute('aria-hidden','true');
          layer.style.cssText='position:absolute;inset:0;z-index:2;pointer-events:none;overflow:hidden;';
          const textLayer=pageEl.querySelector('.textLayer');
          if(textLayer)pageEl.insertBefore(layer,textLayer);
          else pageEl.appendChild(layer);
        }
        while(layer.firstChild)layer.firstChild.remove();
        const paintOrder=[...pageMarks].sort((a,b)=>(markTypes[a.kind]?.priority??0)-(markTypes[b.kind]?.priority??0));
        for(const item of paintOrder){
          for(const r of item.rects)layer.appendChild(createMarkBox(viewDoc,r,item.kind,dark));
        }
        for(const overlap of overlaps){
          const oRects=rectsForSlices(viewDoc,nodeById,pageRect,overlap.slices);
          for(const r of oRects)layer.appendChild(createMarkBox(viewDoc,r,'overlap',dark));
        }
        state.pages.set(pageEl,{pageIndex,layout,nodeById,marks:pageMarks,pageRect});
      }

      if(state.pageTasks.length){
        void engine.dispatch('CR_TASK_ANCHORS',{url:docUrl,found:[...foundTaskIds]}).catch(()=>{});
      }
    }

    function scanHtml(){
      const cfg=getConfig();
      if(!cfg.marksEnabled||(!entries.length&&!state.pageTasks.length&&!state.passages.length)){
        clearHtmlHighlights();
        return;
      }
      const root=viewDoc.body;
      if(!root)return;
      const dark=isViewDark(state.view,viewWin);
      if(!state.htmlStyle||!state.htmlStyle.isConnected){
        state.htmlStyle=viewDoc.createElementNS(XHTML,'style');
        state.htmlStyle.setAttribute('data-cr-owned','1');
        viewDoc.documentElement.appendChild(state.htmlStyle);
      }
      state.htmlStyle.textContent=MARK_KINDS.map(kind=>`::highlight(context-reader-${kind}){${markStyle(kind,dark)}}`).join('');

      const blockSel='p,li,h1,h2,h3,h4,h5,h6,blockquote,td,th,figcaption,div,section,article';
      const outside='script,style,code,pre,button,input,textarea,select,[aria-hidden="true"],[data-cr-owned]';
      const blocks=new Map();
      const walker=viewDoc.createTreeWalker(root,viewWin.NodeFilter.SHOW_TEXT);
      let node;
      while((node=walker.nextNode())){
        const p=node.parentElement;
        if(!p||!node.nodeValue||p.closest(outside)||!p.getClientRects().length)continue;
        const block=p.closest(blockSel)||root;
        if(!blocks.has(block))blocks.set(block,[]);
        blocks.get(block).push(node);
      }
      const source=sourceForReader(reader);
      const nextMarks=[],nextHits=new WeakMap(),overlapRanges=[];
      for(const nodes of blocks.values()){
        let text='';
        const segments=[];
        for(const n of nodes){
          segments.push({node:n,start:text.length,end:text.length+n.nodeValue.length});
          text+=n.nodeValue;
        }
        const add=(match)=>{
          const first=segments.find(s=>match.start>=s.start&&match.start<s.end);
          const last=segments.find(s=>match.end>s.start&&match.end<=s.end);
          if(!first||!last)return null;
          const range=viewDoc.createRange();
          range.setStart(first.node,match.start-first.start);
          range.setEnd(last.node,match.end-last.start);
          const hitNodes=segments.slice(segments.indexOf(first),segments.indexOf(last)+1).map(s=>s.node);
          const surface=norm(text.slice(match.start,match.end));
          const sentence=extractSentence(text,match.start,match.end,2200)||surface;
          const edges=selectionEdges(text,match.start,match.end);
          const req={kind:'term',selected:surface,sentence,context:norm(text).slice(0,3000),...edges,source};
          return {range,hitNodes,surface,entry:match.entry,start:match.start,end:match.end,kind:expressionKind(match.entry)==='word'?'known':'phrase',companions:[],request:req};
        };
        let active=[];
        for(const m of matcher(text)){
          const item=add(m);
          if(!item)continue;
          active=active.filter(other=>other.end>item.start);
          for(const other of active){
            if(other.entry.id===item.entry.id)continue;
            item.companions.push(other);other.companions.push(item);
            const oStart=Math.max(item.start,other.start),oEnd=Math.min(item.end,other.end);
            if(oEnd>oStart){
              const oMark=add({start:oStart,end:oEnd,entry:item.entry});
              if(oMark)overlapRanges.push(oMark.range);
            }
          }
          active.push(item);
          nextMarks.push(item);
        }
        for(const anchor of [...state.passages.map(p=>({passage:p,request:p.request})),...state.pageTasks.map(task=>({task,request:task.request}))]){
          const loc=locateOccurrence(text,anchor.request);
          if(!loc)continue;
          const first=segments.find(s=>loc.start>=s.start&&loc.start<s.end);
          const last=segments.find(s=>loc.end>s.start&&loc.end<=s.end);
          if(!first||!last)continue;
          const range=viewDoc.createRange();
          range.setStart(first.node,loc.start-first.start);
          range.setEnd(last.node,loc.end-last.start);
          const hitNodes=segments.slice(segments.indexOf(first),segments.indexOf(last)+1).map(s=>s.node);
          nextMarks.push({...anchor,range,hitNodes,surface:norm(text.slice(loc.start,loc.end)),kind:anchor.task?taskMark(anchor.task.state):'passage',companions:[],request:anchor.request});
        }
      }
      for(const mark of nextMarks){
        for(const n of mark.hitNodes){
          const list=nextHits.get(n)||[];
          list.push({from:n===mark.range.startContainer?mark.range.startOffset:0,to:n===mark.range.endContainer?mark.range.endOffset:n.nodeValue.length,mark});
          nextHits.set(n,list);
        }
      }
      state.htmlMarks=nextMarks;
      state.htmlNodeHits=nextHits;
      if(viewWin.CSS?.highlights&&viewWin.Highlight){
        const buckets=Object.fromEntries(MARK_KINDS.map(k=>[k,[]]));
        buckets.overlap=overlapRanges;
        for(const m of nextMarks){
          buckets[m.kind]?.push(m.range);
          if(m.kind==='phrase')buckets.known.push(m.range);
        }
        for(const kind of MARK_KINDS){
          const hl=new viewWin.Highlight(...buckets[kind]);
          hl.priority=markTypes[kind].priority;
          viewWin.CSS.highlights.set('context-reader-'+kind,hl);
        }
      }
    }

    function scan(){
      state.scanTimer=null;
      if(state.disposed)return;
      try{
        if(state.isPdf)scanPdf();
        else scanHtml();
      }catch(error){
        state.lastError=String(error)+'\n'+(error?.stack||'');
        Zotero.logError?.(error);
      }
    }

    function scheduleScan(delay=90){
      if(state.disposed||state.scanTimer)return;
      state.scanTimer=setTimeout(scan,delay);
    }

    function cancelHover(){
      if(state.hoverTimer){clearTimeout(state.hoverTimer);state.hoverTimer=null;}
      state.hoverCandidate=null;
    }

    function hitTestPdf(clientX,clientY){
      const hits=[];
      for(const [pageEl,data] of state.pages){
        if(!data.marks.length)continue;
        const pageRect=pageEl.getBoundingClientRect();
        if(!inRect(clientX,clientY,pageRect))continue;
        const px=clientX-pageRect.left,py=clientY-pageRect.top;
        for(const mark of data.marks){
          if(!inRect(px,py,mark.union))continue;
          if(mark.rects.some(r=>inRect(px,py,r))){
            hits.push({mark,anchorViewport:{
              left:pageRect.left+mark.union.left,
              top:pageRect.top+mark.union.top,
              right:pageRect.left+mark.union.right,
              bottom:pageRect.top+mark.union.bottom,
              width:mark.union.width,
              height:mark.union.height,
            }});
          }
        }
      }
      return rankHits(hits);
    }

    function hitTestHtml(clientX,clientY){
      const caret=viewDoc.caretPositionFromPoint?.(clientX,clientY);
      if(!caret)return [];
      const hits=[];
      for(const {from,to,mark} of state.htmlNodeHits.get(caret.offsetNode)||[]){
        if(caret.offset<from||caret.offset>to)continue;
        const rects=[...mark.range.getClientRects()];
        if(rects.some(r=>inRect(clientX,clientY,r))){
          const b=mark.range.getBoundingClientRect();
          hits.push({mark,anchorViewport:{left:b.left,top:b.top,right:b.right,bottom:b.bottom,width:b.width,height:b.height}});
        }
      }
      return rankHits(hits);
    }

    function rankHits(rawHits){
      const seen=new Set();
      const unique=item=>{const k=markKey(item.mark);if(seen.has(k))return false;seen.add(k);return true;};
      const canonicalHit=m=>Number(!!m.entry&&formKey(m.surface)===formKey(m.entry.canonical));
      const ranked=rawHits
        .sort((a,b)=>(HIT_RANK[b.mark.kind]??0)-(HIT_RANK[a.mark.kind]??0)||a.mark.surface.length-b.mark.surface.length||canonicalHit(b.mark)-canonicalHit(a.mark))
        .filter(unique);
      if(ranked[0]?.mark.entry&&ranked[0].mark.companions?.length){
        const companions=ranked[0].mark.companions.map(c=>({mark:c,anchorViewport:ranked[0].anchorViewport})).filter(unique);
        const passageIdx=ranked.findIndex(x=>x.mark.passage);
        ranked.splice(passageIdx<0?ranked.length:passageIdx,0,...companions);
      }
      return ranked;
    }

    function sameStack(a,b){
      if(!a||!b||a.length!==b.length)return false;
      return a.every((item,i)=>markKey(item.mark)===markKey(b[i].mark)&&item.mark.kind===b[i].mark.kind);
    }

    function updateHover(){
      state.pointerFrame=0;
      try{
        if(state.disposed||!getConfig().marksEnabled||cardHost.isPinned||cardHost.isHovering)return;
        if(viewWin.getSelection?.()?.toString().trim()){cancelHover();return;}
        const hits=state.isPdf?hitTestPdf(state.pointerX,state.pointerY):hitTestHtml(state.pointerX,state.pointerY);
        state.lastHits=hits.length;
        if(!hits.length){
          cancelHover();
          cardHost.scheduleDismiss();
          return;
        }
        cardHost.cancelDismiss();
        const activeStack=cardHost.activeMarks;
        if(cardHost.isOpen&&activeStack.length===hits.length&&activeStack.every((m,i)=>markKey(m)===markKey(hits[i].mark))){
          cancelHover();return;
        }
        if(sameStack(state.hoverCandidate,hits))return;
        cancelHover();
        state.hoverCandidate=hits;

        let delay=HOVER_INTENT_MS;
        const mainWin=getMainWindow();
        if(cardHost.isOpen&&!cardHost.isPinned&&cardHost.hostElement&&state.prevPointerX!==undefined&&mainWin){
          const mainPt=toMainWindowRect(viewWin,mainWin,{left:state.pointerX,top:state.pointerY,right:state.pointerX,bottom:state.pointerY,width:0,height:0});
          const prevPt=toMainWindowRect(viewWin,mainWin,{left:state.prevPointerX,top:state.prevPointerY,right:state.prevPointerX,bottom:state.prevPointerY,width:0,height:0});
          const bounds=cardHost.hostElement.getBoundingClientRect();
          if(distSq(mainPt.left,mainPt.top,bounds)<distSq(prevPt.left,prevPt.top,bounds))delay=CORRIDOR_INTENT_MS;
        }
        state.hoverTimer=setTimeout(()=>{
          try{
            cancelHover();
            if(state.disposed||cardHost.isPinned||cardHost.isHovering)return;
            const current=state.isPdf?hitTestPdf(state.pointerX,state.pointerY):hitTestHtml(state.pointerX,state.pointerY);
            if(!sameStack(hits,current))return;
            const mw=getMainWindow();
            if(!mw)return;
            const stackMarks=current.map(x=>x.mark);
            const anchorMain=toMainWindowRect(viewWin,mw,current[0].anchorViewport);
            cardHost.open(markPayload(stackMarks[0],stackMarks.length>1),anchorMain,{pin:false,stack:stackMarks,markPayloadFn:markPayload});
          }catch(err){
            state.lastError=String(err)+'\n'+(err?.stack||'');
            Zotero.logError?.(err);
          }
        },delay);
      }catch(err){
        state.lastError=String(err)+'\n'+(err?.stack||'');
        Zotero.logError?.(err);
      }
    }

    const onPointerMove=event=>{
      if(state.disposed||!getConfig().marksEnabled||event.buttons||event.pointerType==='touch'||cardHost.isPinned||cardHost.isHovering)return;
      state.prevPointerX=state.pointerX;state.prevPointerY=state.pointerY;
      state.pointerX=event.clientX;state.pointerY=event.clientY;
      if(!state.pointerFrame){
        state.pointerFrame=setTimeout(updateHover,16);
      }
    };
    const onPointerDown=()=>{cancelHover();cardHost.dismissOnOutsidePointer();};
    const onScroll=()=>{cancelHover();cardHost.dismissIfUnpinned();};
    const onKeyDown=event=>{if(event.key==='Escape')cardHost.close();};
    const onResize=()=>scheduleScan(120);

    viewDoc.addEventListener('pointermove',onPointerMove,true,true);
    viewDoc.addEventListener('pointerdown',onPointerDown,true,true);
    viewDoc.addEventListener('keydown',onKeyDown,true,true);
    viewWin.addEventListener('scroll',onScroll,true);
    viewWin.addEventListener('resize',onResize,false);

    const isOwnedMutation=m=>{
      const own=n=>n?.nodeType===1&&(n.getAttribute?.('data-cr-owned')==='1'||n.closest?.('[data-cr-owned="1"]'));
      if(own(m.target))return true;
      if(m.type==='childList'){
        const nodes=[...m.addedNodes,...m.removedNodes];
        if(nodes.length&&nodes.every(own))return true;
      }
      return false;
    };
    const ObserverCtor=getMainWindow()?.MutationObserver||viewWin.MutationObserver;
    state.observer=new ObserverCtor(mutations=>{
      if(state.disposed||mutations.every(isOwnedMutation))return;
      scheduleScan(90);
    });
    const observeOpts={subtree:true,childList:true,characterData:!isPdf,attributes:true,attributeFilter:['class','style','data-loaded']};
    state.observer.observe(
      viewDoc.documentElement,
      ObserverCtor===viewWin.MutationObserver&&typeof Components!=='undefined'?Components.utils.cloneInto(observeOpts,viewWin):observeOpts
    );

    state.rescan=async({reloadAnchors=false}={})=>{
      if(reloadAnchors)await refreshDocAnchors();
      scheduleScan(20);
    };
    state.dispose=()=>{
      if(state.disposed)return;
      state.disposed=true;
      cancelHover();
      if(state.scanTimer){try{clearTimeout(state.scanTimer);}catch{}}
      if(state.pointerFrame){try{clearTimeout(state.pointerFrame);}catch{}}
      try{state.observer?.disconnect();}catch{}
      try{
        viewDoc.removeEventListener('pointermove',onPointerMove,true);
        viewDoc.removeEventListener('pointerdown',onPointerDown,true);
        viewDoc.removeEventListener('keydown',onKeyDown,true);
        viewWin.removeEventListener('scroll',onScroll,true);
        viewWin.removeEventListener('resize',onResize,false);
      }catch{}
      clearPdfOverlays();
      clearHtmlHighlights();
      try{state.htmlStyle?.remove();}catch{}
      attachedViews.delete(viewWin);
    };

    attachedViews.set(viewWin,state);
    void refreshDocAnchors().then(()=>scheduleScan(40));
    return state;
  }

  function syncAttachedReaders(){
    if(destroyed)return;
    const liveWins=new Set();
    for(const reader of (Zotero.Reader?._readers||[])){
      for(const {win,view,isPdf} of getActiveViews(reader)){
        liveWins.add(win);
        if(!attachedViews.has(win))attachView(reader,win,view,isPdf);
      }
    }
    for(const [win,state] of [...attachedViews]){
      if(!liveWins.has(win)||win.closed)state.dispose();
    }
  }

  function buildSelectionRequestForReader(reader,params,forcedKind){
    const text=norm(params?.annotation?.text||'');
    if(!text)return null;
    const pos=params?.annotation?.position;
    const pageIndex=Number.isInteger(pos?.pageIndex)?pos.pageIndex:null;
    const source=sourceForReader(reader,pageIndex);
    // Find the matching attached PDF view & page layout for rich paragraph context
    for(const {win,view,isPdf} of getActiveViews(reader)){
      const state=attachedViews.get(win);
      if(!state)continue;
      if(isPdf&&pageIndex!==null){
        const pageEl=win.document.querySelector(`.page[data-page-number="${pageIndex+1}"]`);
        let pageData=pageEl&&state.pages.get(pageEl);
        if(pageEl&&!pageData){
          const extracted=extractPdfPageSpans(win.document,pageEl);
          if(extracted?.spans.length){
            const startsInReferences=pageIndex>state.refStartPage&&pageIndex<state.appendixAfterRefPage;
            pageData={layout:buildPdfLayout(extracted.spans,{pageIndex,startsInReferences}),nodeById:extracted.nodeById,pageRect:extracted.pageRect};
          }
        }
        if(pageData?.layout){
          const selRects=[];
          // Convert Zotero PDF coordinates -> page CSS pixels if viewport transform available
          const pdfPage=view?._pages?.[pageIndex]||view?._iframeWindow?.PDFViewerApplication?.pdfViewer?._pages?.[pageIndex];
          const tfm=pdfPage?.viewport?.transform;
          if(Array.isArray(pos?.rects)&&Array.isArray(tfm)&&tfm.length===6){
            for(const r of pos.rects){
              const x1=tfm[0]*r[0]+tfm[2]*r[1]+tfm[4],y1=tfm[1]*r[0]+tfm[3]*r[1]+tfm[5];
              const x2=tfm[0]*r[2]+tfm[2]*r[3]+tfm[4],y2=tfm[1]*r[2]+tfm[3]*r[3]+tfm[5];
              selRects.push({left:Math.min(x1,x2),top:Math.min(y1,y2),right:Math.max(x1,x2),bottom:Math.max(y1,y2)});
            }
          }
          const sliceMeasurer=pageData.nodeById&&pageData.pageRect
            ?slices=>rectsForSlices(win.document,pageData.nodeById,pageData.pageRect,slices)
            :null;
          const req=requestForPdfSelection(pageData.layout,text,selRects,source,forcedKind,{rectsForSlices:sliceMeasurer});
          if(req)return req;
        }
      }
    }
    return {
      kind:forcedKind||selectionKind(text),
      selected:text,
      sentence:text.slice(0,2200),
      context:text.slice(0,3000),
      before:'',
      after:'',
      source,
    };
  }

  function registerReaderHooks(){
    const onSelectionPopup=event=>{
      try{
        const {reader,doc,params,append}=event;
        const selectedText=norm(params?.annotation?.text||'');
        if(!selectedText||selectedText.length>1600)return;
        ensureReaderUiStyle(doc);
        const container=doc.createElementNS(XHTML,'div');
        container.className='cr-selection-actions';
        container.setAttribute('data-cr-owned','1');

        const inferred=selectionKind(selectedText);
        const makeBtn=(label,primary,kind,tooltip)=>{
          const btn=doc.createElementNS(XHTML,'button');
          btn.type='button';
          btn.className=`cr-sel-btn ${primary?'is-primary':'is-secondary'}`;
          btn.dataset.crAction=kind;
          btn.title=tooltip;
          if(primary){
            btn.appendChild(createBookSvg(doc));
          }
          const span=doc.createElementNS(XHTML,'span');
          span.textContent=label;
          btn.appendChild(span);
          btn.addEventListener('click',ev=>{
            ev.stopPropagation();
            const mainWin=getMainWindow();
            if(!mainWin)return;
            const btnRect=btn.getBoundingClientRect();
            const anchor=selectionAnchorInMainWindow(reader,doc,btnRect,mainWin);
            let request=buildSelectionRequestForReader(reader,params,kind);
            if(request&&kind==='passage'&&inferred==='term'&&request.sentence&&request.sentence.length>request.selected.length){
              const expanded=expandSelection({...request,kind:'term'},request.sentence);
              if(expanded)request={...expanded,kind:'passage',sentence:expanded.selected,entryId:''};
            }
            dismissZoteroSelectionPopup(reader);
            if(request)openSelectionRequest(request,anchor,{autoSubmit:true});
          });
          return btn;
        };

        container.appendChild(makeBtn(
          inferred==='passage'?'解析句段':'查词',
          true,
          inferred,
          inferred==='passage'?'语境：立即解析所选句段':'语境：立即查词并收录'
        ));
        if(inferred==='term'){
          container.appendChild(makeBtn('析整句',false,'passage','语境：立即解析所在整句'));
        }
        append(container);
      }catch(error){
        Zotero.logError?.(error);
      }
    };

    const onToolbar=event=>{
      try{
        const {doc,append}=event;
        ensureReaderUiStyle(doc);
        const btn=doc.createElementNS(XHTML,'button');
        btn.type='button';
        btn.className='toolbar-button cr-toolbar-toggle';
        btn.setAttribute('data-cr-owned','1');
        btn.title='语境 Context Reader：切换上下文高亮';
        btn.setAttribute('aria-label','切换语境上下文高亮');
        const dot=doc.createElementNS(XHTML,'span');
        dot.className='cr-toolbar-dot';
        const label=doc.createElementNS(XHTML,'span');
        label.textContent='语境高亮';
        btn.appendChild(dot);
        btn.appendChild(label);
        const syncBtn=()=>{
          const on=getConfig().marksEnabled;
          dot.style.backgroundColor=on?'#12a594':'#8e8c87';
          btn.style.opacity=on?'1':'0.56';
          btn.setAttribute('aria-pressed',String(on));
        };
        syncBtn();
        btn.addEventListener('click',()=>{
          void toggleMarksGlobal().then(syncBtn).catch(()=>{});
        });
        toolbarButtons.add({btn,syncBtn});
        append(btn);
      }catch(error){
        Zotero.logError?.(error);
      }
    };

    Zotero.Reader.registerEventListener('renderTextSelectionPopup',onSelectionPopup,pluginID);
    Zotero.Reader.registerEventListener('renderToolbar',onToolbar,pluginID);
    readerListeners.push(['renderTextSelectionPopup',onSelectionPopup],['renderToolbar',onToolbar]);
  }

  async function refreshIndex(){
    if(destroyed)return;
    try{
      entries=await engine.dispatch('CR_GET_INDEX');
      matcher=makeMatcher(entries);
      cardHost.invalidateCache();
      for(const state of attachedViews.values())void state.rescan({reloadAnchors:true});
    }catch(error){
      Zotero.logError?.(error);
    }
  }

  function updateToolbarButtons(){
    for(const record of [...toolbarButtons]){
      if(!record.btn.isConnected){toolbarButtons.delete(record);continue;}
      record.syncBtn();
    }
  }

  async function openSource(url){
    const parsed=parseZoteroSourceUrl(url);
    if(!parsed){
      const external=safeUrl(url);
      if(/^https?:\/\//i.test(external)){
        Zotero.launchURL(external);
        return true;
      }
      return false;
    }
    const libraryID=parsed.libraryType==='group'
      ?Zotero.Groups.getLibraryIDFromGroupID(parsed.groupId)
      :Zotero.Libraries.userLibraryID;
    const item=Zotero.Items.getByLibraryAndKey(libraryID,parsed.itemKey);
    if(!item)throw new Error('在当前 Zotero 文库中未找到该文献附件。');
    const location=parsed.page?{pageIndex:parsed.page-1}:null;
    const reader=await Zotero.Reader.open(item.id,location);
    if(location&&reader?.navigate)await reader.navigate(location).catch(()=>{});
    await reader?.focus?.().catch(()=>{});
    return true;
  }

  function start(){
    registerReaderHooks();
    void refreshIndex();
    syncAttachedReaders();
    const win=getMainWindow();
    if(win)pollTimer=win.setInterval(syncAttachedReaders,900);
  }

  function stop(){
    destroyed=true;
    if(pollTimer){try{getMainWindow()?.clearInterval(pollTimer);}catch{}pollTimer=null;}
    for(const [type,fn] of readerListeners){
      try{Zotero.Reader.unregisterEventListener(type,fn);}catch{}
    }
    readerListeners.length=0;
    for(const state of [...attachedViews.values()])state.dispose();
    attachedViews.clear();
    for(const styleEl of readerStyles){try{styleEl.remove();}catch{}}
    readerStyles.clear();
    toolbarButtons.clear();
    cardHost.close();
  }

  return {
    start,
    stop,
    refreshIndex,
    syncAttachedReaders,
    rescanAll(){
      updateToolbarButtons();
      for(const state of attachedViews.values())void state.rescan({reloadAnchors:true});
    },
    openSource,
    openSelectionForTest(reader,text,pageIndex=0){
      const req=buildSelectionRequestForReader(reader,{annotation:{text,position:{pageIndex,rects:[]}}});
      if(!req)return null;
      openSelectionRequest(req,{left:180,top:180,right:260,bottom:200,width:80,height:20});
      return req;
    },
    stats(){
      let pdfPages=0,pdfMarks=0,htmlMarks=0;
      for(const state of attachedViews.values()){
        if(state.isPdf){
          pdfPages+=state.pages.size;
          for(const p of state.pages.values())pdfMarks+=p.marks.length;
        }else htmlMarks+=state.htmlMarks.length;
      }
      const errors=[...attachedViews.values()].map(s=>s.lastError).filter(Boolean);
      return {attachedViews:attachedViews.size,pdfPages,pdfMarks,htmlMarks,entries:entries.length,errors};
    },
  };
}

import {
  norm,expandSelection,expressionKind,selectionKind,
  parseZoteroSourceUrl,canonicalizeSourceUrl,locateOccurrence,safeUrl,
} from '../shared/core.mjs';
import {readingIndex,formKey} from '../shared/text.mjs';
import {declaredLanguage} from '../shared/languages.mjs';
import {markTypes,markPalette,markStyle,taskMark,dimMark,readingPreferences} from '../shared/marks.mjs';
import {buildPdfLayout,matchPdfLayout,locatePdfAnchor,buildPdfRequest,buildReaderRequest,requestForPdfSelection} from '../shared/pdf-text.mjs';

const messages={
  item:['Zotero 文献','Zotero item'],
  missingAttachment:['在当前 Zotero 文库中未找到该文献附件。','This attachment isn’t in your Zotero library.'],
  term:['查词','Look up'],
  termTitle:['语境：立即查词并收录','Context Reader: Look up and save the selection'],
  passage:['解析句段','Explain passage'],
  passageTitle:['语境：立即解析所选句段','Context Reader: Explain the selected passage'],
  sentence:['析整句','Sentence'],
  sentenceTitle:['语境：立即解析所在整句','Context Reader: Explain the full sentence'],
  highlights:['语境高亮','Highlights'],
  toggleTitle:['语境 Context Reader：切换上下文高亮','Context Reader: Toggle highlights'],
  toggleLabel:['切换语境上下文高亮','Toggle Context Reader highlights'],
};

const XHTML='http://www.w3.org/1999/xhtml';
const HOVER_INTENT_MS=85;
const CORRIDOR_INTENT_MS=170;
const HIT_RANK={confirm:4,attention:4,pending:3,suggestion:2,known:1,phrase:1,passage:0};
const highlightKey=(kind,dimmed)=>dimmed?kind+'-dimmed':kind;
const HIGHLIGHTS=Object.keys(markTypes).map(kind=>({kind,key:kind})).concat(
  ['known','phrase'].map(kind=>({kind,key:highlightKey(kind,true),dimmed:true}))
);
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

export function sourceForReader(reader,pageIndex,t){
  const item=reader?.itemID?Zotero.Items.get(reader.itemID):null;
  if(!item)return {url:'',title:t('item')};
  const library=Zotero.Libraries.get(item.libraryID);
  const libraryPath=library?.libraryType==='group'?`groups/${Zotero.Groups.getGroupIDFromLibraryID(item.libraryID)}`:'library';
  const action=reader.type==='pdf'?'open-pdf':'select';
  const base=`zotero://${action}/${libraryPath}/items/${item.key}`;
  const page=Number.isInteger(pageIndex)&&pageIndex>=0?pageIndex+1:0;
  const url=page&&action==='open-pdf'?`${base}?page=${page}`:base;
  let title='';
  try{
    const parent=item.parentItemID?Zotero.Items.get(item.parentItemID):null;
    title=norm(parent?.getField?.('title')||item.getField?.('title')||item.attachmentFilename)||t('item');
  }catch{title=t('item');}
  if(page&&action==='open-pdf')title=`${title.slice(0,220)} (p.${page})`;
  return {url,title:title.slice(0,240)};
}

// An absolute child of .page is positioned against the padding box, not
// getBoundingClientRect()'s border box. Keep hit tests and PDF.js in that space.
function pageBounds(el){
  const r=el.getBoundingClientRect();
  return {left:r.left+el.clientLeft,top:r.top+el.clientTop,width:el.clientWidth,height:el.clientHeight};
}

// Reader views expose waived wrappers; Gecko MutationRecords deliver Xrays.
// Normalize identity only at the boundary of caches shared by both.
const nodeKey=node=>Components.utils.unwaiveXrays(node);
const BLOCK='p,li,h1,h2,h3,h4,h5,h6,blockquote,td,th,figcaption,div,section,article';
const EXCLUDED='script,style,code,pre,button,input,textarea,select,[hidden],[contenteditable="true"],[aria-hidden="true"],[data-cr-owned]';
const INTERACTIVE='a[href],button,input,textarea,select,[contenteditable="true"],[role="link"],[data-annotation-id],.annotationLayer,.selection-popup,.annotation-popup';

function htmlBlocks(root){
  const doc=root.ownerDocument,blocks=new Map();
  const walker=doc.createTreeWalker(root,doc.defaultView.NodeFilter.SHOW_TEXT);
  let node;
  while((node=walker.nextNode())){
    const p=node.parentElement;
    if(!p||!node.nodeValue||p.closest(EXCLUDED)||!p.getClientRects().length)continue;
    const block=nodeKey(p.closest(BLOCK)||root);
    if(!blocks.has(block))blocks.set(block,[]);
    blocks.get(block).push(node);
  }
  return blocks;
}

function htmlSelection(win,source,kind,selected,targetLanguage){
  const sel=win.getSelection();
  if(!sel?.rangeCount||sel.isCollapsed)return null;
  const range=sel.getRangeAt(0);
  const root=range.commonAncestorContainer;
  const parent=root.nodeType===1?root:root.parentElement;
  const blocks=htmlBlocks(parent.closest(BLOCK)||win.document.body);
  let text='',start,end;
  for(const nodes of blocks.values()){
    if(text)text+=' ';
    for(const node of nodes){
      if(node===range.startContainer)start=text.length+range.startOffset;
      if(node===range.endContainer)end=text.length+range.endOffset;
      text+=node.nodeValue;
    }
  }
  if(start===undefined||end===undefined||norm(text.slice(start,end))!==selected)return null;
  const request=buildReaderRequest(text,start,end,source,kind,targetLanguage);
  if(targetLanguage==='auto')request.languageHint=declaredLanguage(range.startContainer);
  return request;
}

// Collects every visible text node inside a PDF page's .textLayer without
// modifying any DOM node inside .textLayer (preserving Zotero's native text
// selection & annotation offset mapping).
function extractPdfPageSpans(viewDoc,pageEl){
  const textLayer=pageEl.querySelector('.textLayer');
  if(!textLayer)return null;
  const pageRect=pageBounds(pageEl);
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

function createMarkBox(viewDoc,rect,kind,dark,intensity,dimmed){
  const pal=markPalette(kind,dark,intensity,dimmed);
  const el=viewDoc.createElementNS(XHTML,'span');
  el.setAttribute('data-cr-mark',kind);
  el.setAttribute('data-cr-owned','1');
  const blend=dark?'plus-lighter':'multiply';
  const alpha=dark?(kind==='overlap'?42:34):(kind==='overlap'?58:48);
  const background=pal.background==='transparent'?'transparent':`color-mix(in srgb,${pal.background} ${alpha}%,transparent)`;
  let underlineStyle='';
  if(pal.line==='wavy'){
    underlineStyle=`background-image:${WAVY_SVG(pal.underline)};background-repeat:repeat-x;background-position:left bottom;background-size:8px 4px;padding-bottom:2px;`;
  }else{
    const width=pal.line==='double'&&pal.thickness==='2px'?'3px':pal.thickness;
    underlineStyle=`border-bottom:${width} ${pal.line} ${pal.underline};`;
  }
  el.style.cssText=`position:absolute;box-sizing:border-box;pointer-events:none;border-radius:2px;left:${rect.left.toFixed(2)}px;top:${rect.top.toFixed(2)}px;width:${rect.width.toFixed(2)}px;height:${rect.height.toFixed(2)}px;background-color:${background};mix-blend-mode:${blend};${underlineStyle}`;
  return el;
}

export function createReaderController({
  pluginID,
  getUi,
  engine,
  cardHost,
  getMainWindow,
  getConfig,
  toggleMarksGlobal,
}){
  let entries=[],index=readingIndex([]),destroyed=false,pollTimer=null,tabObserver=null,indexRevision=0;
  let {readingIntensity,readingScaffold,dimRepeats}=readingPreferences(),targetLanguage='en';
  const attachedViews=new Map(); // viewWin -> controller state
  const readerListeners=[];
  const t=key=>getUi().t(key,undefined,messages);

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
    .cr-sel-btn:lang(en) { padding-inline: 6px; }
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
    }
    if(styleEl.textContent!==READER_UI_CSS)styleEl.textContent=READER_UI_CSS;
  }

  function dismissZoteroSelectionPopup(reader,active){
    if(!active)return;
    const {win,view}=active;
    // Never inject a chrome-compartment array into PDFView._selectionRanges.
    try{
      if(view?.clearSelection)view.clearSelection();
      else view?._setSelectionRanges?.();
      view?._clearPointerAction?.();
      view?._onSetSelectionPopup?.(null);
      view?._render?.();
      const internal=reader._internalReader;
      if(internal?._updateState){
        const secondary=view===internal._secondaryView||view===internal._secondarySDTView;
        const patch=secondary?{secondaryViewSelectionPopup:null}:{primaryViewSelectionPopup:null};
        internal._updateState(Components.utils.cloneInto(patch,reader._iframeWindow));
      }
    }catch{}
    try{win.getSelection()?.removeAllRanges();}catch{}
  }

  function getActiveViews(reader){
    const result=[];
    const seenDocs=new Set();
    const push=(win,view)=>{
      if(!win)return;
      try{
        const doc=win.document;
        if(win.closed||!doc?.body||seenDocs.has(doc)||win.location.href==='about:blank')return;
        seenDocs.add(doc);
        const isPdf=win.location.href.includes('/pdf/')||!!doc.querySelector('.pdfViewer,.page .canvasWrapper');
        result.push({win,view,isPdf});
      }catch{}
    };
    const internal=reader?._internalReader;
    const views=[internal?._activePrimaryView||internal?._primaryView,internal?._activeSecondaryView||internal?._secondaryView].filter(Boolean);
    if(!views.length&&Array.isArray(internal?._views))views.push(...internal._views);
    for(const view of views){
      try{push(view._iframeWindow,view);}catch{}
    }
    if(!result.length){
      try{
        const outerDoc=reader?._iframeWindow?.document;
        if(outerDoc){
          for(const frame of outerDoc.querySelectorAll('iframe')){
            push(frame.contentWindow,internal?._primaryView||null);
          }
        }
      }catch{}
    }
    const last=internal?._lastView;
    if(last&&result.at(-1)?.view===last)result.reverse();
    return result;
  }

  function isViewDark(view,viewWin){
    try{
      if(view?._themeColorScheme==='dark')return true;
      if(view?._themeColorScheme==='light')return false;
      for(const el of [viewWin.document.body,viewWin.document.documentElement]){
        const m=viewWin.getComputedStyle(el).backgroundColor.match(/[\d.]+/g)?.map(Number);
        if(m&&m.length>=3&&m[3]!==0)return (0.2126*m[0]+0.7152*m[1]+0.0722*m[2])/255<0.35;
      }
      return viewWin.matchMedia('(prefers-color-scheme: dark)').matches;
    }catch{}
    return false;
  }

  function markPayload(mark,multiMatch){
    const request=mark.task?.request||mark.passage?.request||mark.request;
    const next=mark.entry?{...request,entryId:mark.entry.id}:request;
    return {
      mode:mark.task?'selection':mark.passage?'passage':'known',
      readingScaffold,
      entry:mark.entry,
      snippetId:mark.passage?.id,
      request:next,
      savedOnly:multiMatch&&!mark.task,
    };
  }

  function openSelectionRequest(original,anchorMainRect,{autoSubmit=false,...anchor}={}){
    if(!original?.selected)return;
    const request=index.select(original);
    cardHost.open(
      {mode:'selection',request,readingScaffold,completedWord:request.selected.length>original.selected.length,autoSubmit},
      anchorMainRect,
      {pin:true,...anchor}
    );
  }

  function attachView(reader,viewWin,view,isPdf){
    if(attachedViews.has(viewWin))return attachedViews.get(viewWin);
    const viewDoc=viewWin.document;
    const state={
      reader,
      viewWin,viewDoc,
      view,
      isPdf,
      pages:new Map(),
      sections:new Map(), // Last section transition per page survives virtual page removal.
      dirtyPages:new Set(),
      htmlBlocks:new Map(),
      anchorRevision:0,
      revision:0,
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

    const docUrl=canonicalizeSourceUrl(sourceForReader(reader,null,t).url);

    function clearPdfOverlays(){
      try{
        for(const layer of viewDoc.querySelectorAll('.cr-pdf-marks[data-cr-owned="1"]'))layer.remove();
      }catch{}
      state.pages.clear();
      state.dirtyPages.clear();
    }

    function clearHtmlHighlights(){
      try{
        for(const {key} of HIGHLIGHTS)viewWin.CSS?.highlights?.delete('context-reader-'+key);
      }catch{}
      state.htmlMarks=[];
      state.htmlBlocks.clear();
      state.htmlNodeHits=new WeakMap();
    }

    async function refreshDocAnchors(){
      if(!docUrl||state.disposed)return;
      const revision=++state.anchorRevision;
      try{
        const [tasks,savedPassages]=await Promise.all([
          engine.dispatch('CR_PAGE_TASKS',{url:docUrl}),
          engine.dispatch('CR_PAGE_PASSAGES',{url:docUrl,includeOrigin:true}),
        ]);
        if(state.disposed||revision!==state.anchorRevision)return;
        state.pageTasks=tasks||[];
        state.passages=savedPassages||[];
      }catch{}
    }

    function startsInReferences(pageIndex){
      let latest=-1,inside=false;
      for(const [page,flag] of state.sections){
        if(page<pageIndex&&page>latest){latest=page;inside=flag;}
      }
      return inside;
    }

    function readPage(pageEl,pageIndex){
      const layer=pageEl.querySelector('.textLayer');
      if(!layer)return null;
      const cached=state.pages.get(pageEl);
      const starts=startsInReferences(pageIndex);
      if(cached&&cached.pageIndex===pageIndex&&cached.layer===layer&&!state.dirtyPages.has(nodeKey(pageEl))
        &&cached.starts===starts&&cached.revision===state.revision
        &&pageEl.clientWidth===cached.pageRect.width&&pageEl.clientHeight===cached.pageRect.height)return cached;
      const extracted=extractPdfPageSpans(viewDoc,pageEl);
      if(!extracted?.spans.length)return null;
      const {spans,nodeById,pageRect}=extracted;
      const layout=buildPdfLayout(spans,{pageIndex,startsInReferences:starts,pageHeight:pageRect.height,matcher:index.matcher});
      if(layout.hasReferenceHeading||layout.hasAppendixHeading)state.sections.set(pageIndex,layout.endsInReferences);
      else state.sections.delete(pageIndex);
      return {pageIndex,layout,nodeById,pageRect,layer,starts,revision:state.revision};
    }
    state.readPage=readPage;

    function dropPage(el){
      el.querySelector('.cr-pdf-marks[data-cr-owned="1"]')?.remove();
      state.pages.delete(el);
    }

    function scanPdf(){
      const cfg=getConfig();
      if(!cfg.marksEnabled||(!entries.length&&!state.pageTasks.length&&!state.passages.length)){
        clearPdfOverlays();
        return;
      }
      const dark=state.dark;
      const pages=[...viewDoc.querySelectorAll('.page[data-page-number] .textLayer')]
        .map(layer=>layer.closest('.page[data-page-number]'))
        .sort((a,b)=>a.dataset.pageNumber-b.dataset.pageNumber);
      const active=new Set(pages);
      for(const el of state.pages.keys())if(!active.has(el))dropPage(el);
      const anchors=[
        ...state.passages.map(p=>({passage:p,request:p.request})),
        ...state.pageTasks.map(task=>({task,request:task.request})),
      ].map(a=>({...a,page:parseZoteroSourceUrl(a.request.source?.url)?.page}));
      for(const pageEl of active){
        const pageIndex=Number(pageEl.dataset.pageNumber)-1;
        if(!Number.isInteger(pageIndex)||pageIndex<0){dropPage(pageEl);continue;}
        const data=readPage(pageEl,pageIndex);
        if(!data){dropPage(pageEl);continue;}
        if(data===state.pages.get(pageEl)&&data.dark===dark&&(!data.marks.length||data.overlay?.isConnected))continue;
        const {layout,nodeById}=data;
        const pageRect=pageBounds(pageEl);
        const source=sourceForReader(reader,pageIndex,t);
        const {matches,overlaps}=matchPdfLayout(layout,index.matcher,{skipReferences:cfg.skipReferences});
        const pageMarks=[];

        for(const anchor of anchors){
          if(anchor.page&&anchor.page!==pageIndex+1)continue;
          const loc=locatePdfAnchor(layout,anchor.request);
          if(!loc)continue;
          const rects=rectsForSlices(viewDoc,nodeById,pageRect,loc.slices);
          if(!rects.length)continue;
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
            const expanded=expandSelection(anchor.request,anchor.task.suggested,anchor.request.targetLanguage||targetLanguage);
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

        const markByMatch=new Map(),seen=new Set();
        const measure=slices=>rectsForSlices(viewDoc,nodeById,pageRect,slices);
        for(const m of matches){
          // At low zoom even the pronoun gap can be within the line-merge tolerance.
          const rects=m.partSlices?m.partSlices.flatMap(measure):measure(m.slices);
          if(!rects.length)continue;
          const req=buildPdfRequest(m.paragraph,m.start,m.end,source,'term',m.projection,m.entry.targetLanguage);
          if(!req)continue;
          const item={
            entry:m.entry,
            kind:m.kind,
            dimmed:dimMark(m.entry,seen,dimRepeats),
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
          state.pages.set(pageEl,{...data,marks:[],dark,overlay:null});
          continue;
        }
        if(!layer){
          layer=viewDoc.createElementNS(XHTML,'div');
          layer.className='cr-pdf-marks';
          layer.setAttribute('data-cr-owned','1');
          layer.setAttribute('aria-hidden','true');
          layer.style.cssText='position:absolute;inset:0;z-index:2;pointer-events:none;overflow:hidden;';
          const textLayer=pageEl.querySelector('.textLayer');
          if(textLayer?.parentNode===pageEl)pageEl.insertBefore(layer,textLayer);
          else pageEl.appendChild(layer);
        }
        while(layer.firstChild)layer.firstChild.remove();
        const paintOrder=[...pageMarks].sort((a,b)=>(markTypes[a.kind]?.priority??0)-(markTypes[b.kind]?.priority??0));
        for(const item of paintOrder){
          for(const r of item.rects)layer.appendChild(createMarkBox(viewDoc,r,item.kind,dark,readingIntensity,item.dimmed));
        }
        for(const {mark,other,slices} of overlaps){
          const a=markByMatch.get(mark),b=markByMatch.get(other);
          if(!a||!b||a.dimmed||b.dimmed)continue;
          const oRects=measure(slices);
          for(const r of oRects)layer.appendChild(createMarkBox(viewDoc,r,'overlap',dark,readingIntensity));
        }
        state.pages.set(pageEl,{...data,marks:pageMarks,dark,overlay:layer});
      }
      state.dirtyPages.clear();

      // The task store interprets every absent id as changed. An unmounted
      // virtual page (including one in the other split) is not negative evidence.
      if(state.pageTasks.length){
        const loaded=new Set(),found=new Set();
        for(const data of state.pages.values()){
          loaded.add(data.pageIndex+1);
          for(const mark of data.marks)if(mark.task)found.add(mark.task.id);
        }
        if(anchors.every(a=>!a.task||found.has(a.task.id)||loaded.has(a.page))){
          void engine.dispatch('CR_TASK_ANCHORS',{url:docUrl,found:[...found]}).catch(()=>{});
        }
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
      const dark=state.dark;
      if(!state.htmlStyle||!state.htmlStyle.isConnected){
        state.htmlStyle=viewDoc.createElementNS(XHTML,'style');
        state.htmlStyle.setAttribute('data-cr-owned','1');
        viewDoc.documentElement.appendChild(state.htmlStyle);
      }
      const css=HIGHLIGHTS.map(({key,kind,dimmed})=>`::highlight(context-reader-${key}){${markStyle(kind,dark,readingIntensity,dimmed)}}`).join('');
      if(state.htmlStyle.textContent!==css)state.htmlStyle.textContent=css;

      const blocks=htmlBlocks(root);
      const source=sourceForReader(reader,null,t);
      const nextMarks=[],nextHits=new WeakMap(),overlapRanges=[];
      for(const block of state.htmlBlocks.keys())if(!blocks.has(block))state.htmlBlocks.delete(block);
      const anchors=[...state.passages.map(p=>({passage:p,request:p.request})),...state.pageTasks.map(task=>({task,request:task.request}))];
      for(const [block,nodes] of blocks){
        const cached=state.htmlBlocks.get(block);
        if(cached&&cached.revision===state.revision&&cached.nodes.length===nodes.length&&nodes.every((n,i)=>cached.nodes[i]===n)){
          nextMarks.push(...cached.marks);
          overlapRanges.push(...cached.overlaps);
          continue;
        }
        const markStart=nextMarks.length,overlapStart=overlapRanges.length;
        let text='';
        const ends=nodes.map(node=>{text+=node.nodeValue;return text.length;});
        const fragment=({start,end})=>{
          const first=ends.findIndex(offset=>offset>start),last=ends.findIndex(offset=>offset>=end);
          const range=viewDoc.createRange();
          range.setStart(nodes[first],start-(ends[first-1]||0));
          range.setEnd(nodes[last],end-(ends[last-1]||0));
          return {start,end,range,nodes,first,last};
        };
        let active=[];
        let segment=0;
        const languageAt=targetLanguage==='auto'?start=>{
          while(ends[segment]<=start)segment++;
          return declaredLanguage(nodes[segment]);
        }:undefined;
        for(const match of index.matcher(text,languageAt)){
          const {start,end,entry}=match;
          const request=buildReaderRequest(text,start,end,source,'term',entry.targetLanguage);
          const parts=match.parts?match.parts.map(fragment):[fragment(match)];
          const item={parts,end,entry,request,surface:request.selected,kind:expressionKind(entry)==='word'?'known':'phrase',companions:[]};
          active=active.filter(other=>other.end>start);
          for(const other of active){
            if(other.entry.id===entry.id)continue;
            const before=overlapRanges.length;
            for(const a of parts)for(const b of other.parts){
              const lo=Math.max(a.start,b.start),hi=Math.min(a.end,b.end);
              if(hi>lo)overlapRanges.push({range:fragment({start:lo,end:hi}).range,item,other});
            }
            if(overlapRanges.length>before){
              item.companions.push(other);other.companions.push(item);
            }
          }
          active.push(item);
          nextMarks.push(item);
        }
        for(const anchor of anchors){
          const loc=locateOccurrence(text,anchor.request);
          if(!loc)continue;
          nextMarks.push({...anchor,parts:[fragment(loc)],surface:norm(text.slice(loc.start,loc.end)),kind:anchor.task?taskMark(anchor.task.state):'passage'});
        }
        state.htmlBlocks.set(block,{nodes,marks:nextMarks.slice(markStart),overlaps:overlapRanges.slice(overlapStart),revision:state.revision});
      }
      // An earlier block may have changed even if this block's ranges are cached.
      const seen=new Set();
      for(const mark of nextMarks){
        if(mark.entry)mark.dimmed=dimMark(mark.entry,seen,dimRepeats);
        for(const {range,nodes,first,last} of mark.parts)for(let i=first;i<=last;i++){
          const n=nodes[i],list=nextHits.get(n)||[];
          list.push({from:i===first?range.startOffset:0,to:i===last?range.endOffset:n.nodeValue.length,range,mark});
          nextHits.set(n,list);
        }
      }
      state.htmlMarks=nextMarks;
      state.htmlNodeHits=nextHits;
      if(viewWin.CSS?.highlights&&viewWin.Highlight){
        const buckets=Object.fromEntries(HIGHLIGHTS.map(({key})=>[key,new viewWin.Highlight()]));
        for(const {kind,dimmed,parts} of nextMarks)for(const {range} of parts){
          buckets[highlightKey(kind,dimmed)].add(range);
          if(kind==='phrase'&&!dimmed)buckets.known.add(range);
        }
        for(const {range,item,other} of overlapRanges){
          if(!item.dimmed&&!other.dimmed)buckets.overlap.add(range);
        }
        for(const {key,kind,dimmed} of HIGHLIGHTS){
          const hl=buckets[key];
          hl.priority=dimmed?-1:markTypes[kind].priority;
          viewWin.CSS.highlights.set('context-reader-'+key,hl);
        }
      }
    }

    function scan(){
      state.scanTimer=null;
      if(state.disposed)return;
      try{
        state.dark=isViewDark(view,viewWin);
        if(state.isPdf)scanPdf();
        else scanHtml();
        if(cardHost.owner===viewWin)cardHost.reposition();
        if(state.hoverAfterScan){
          state.hoverAfterScan=false;
          updateHover();
        }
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
        if(!data.marks.length||!data.layer.isConnected||state.dirtyPages.has(nodeKey(pageEl)))continue;
        const pageRect=pageBounds(pageEl);
        const px=clientX-pageRect.left,py=clientY-pageRect.top;
        if(px<0||py<0||px>pageRect.width||py>pageRect.height)continue;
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
      for(const {from,to,mark,range} of state.htmlNodeHits.get(caret.offsetNode)||[]){
        if(caret.offset<from||caret.offset>to)continue;
        const rects=[...range.getClientRects()];
        if(rects.some(r=>inRect(clientX,clientY,r))){
          hits.push({mark,range,anchorViewport:range.getBoundingClientRect()});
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
      return a?.length===b.length&&a.every((item,i)=>item.mark===b[i].mark);
    }

    const activeTab=()=>!reader.tabID||reader._window?.Zotero_Tabs?.selectedID===reader.tabID;
    function hoverBlocked(){
      return state.disposed||!activeTab()||!getConfig().marksEnabled||cardHost.isPinned||cardHost.isHovering||
        !viewWin.getSelection()?.isCollapsed||view?._selectionPopup||view?._annotationPopup||
        viewDoc.elementFromPoint(state.pointerX,state.pointerY)?.closest(INTERACTIVE);
    }

    // Keep only a logical anchor for PDF: a page can get a new text layer at
    // any zoom. For HTML a live Range follows normal layout changes.
    state.anchor=(request,range)=>{
      const mainWin=reader._window||getMainWindow();
      const page=parseZoteroSourceUrl(request.source?.url)?.page;
      let measuredLayout,relative;
      const measure=()=>{
        if(state.disposed)return null;
        let rect;
        if(page&&isPdf){
          const el=viewDoc.querySelector(`.page[data-page-number="${page}"]`);
          const data=el&&state.pages.get(el);
          if(data?.layer.isConnected){
            const bounds=pageBounds(el);
            if(data.layout!==measuredLayout){
              const loc=locatePdfAnchor(data.layout,request);
              relative=loc&&unionRect(rectsForSlices(viewDoc,data.nodeById,bounds,loc.slices));
              measuredLayout=data.layout;
            }
            if(relative)rect={left:relative.left+bounds.left,right:relative.right+bounds.left,top:relative.top+bounds.top,bottom:relative.bottom+bounds.top,width:relative.width,height:relative.height};
          }
        }
        if(!rect&&range?.startContainer?.isConnected)rect=range.getBoundingClientRect();
        return rect?.width&&rect.height?toMainWindowRect(viewWin,mainWin,rect):null;
      };
      return {mainWin,owner:viewWin,measure};
    };

    function cancelPointer(){
      state.hoverAfterScan=false;
      cancelHover();
      clearTimeout(state.pointerFrame);
      state.pointerFrame=0;
    }
    state.sync=()=>{
      if(!activeTab()){
        cancelPointer();
        if(cardHost.owner===viewWin)cardHost.close();
      }else if(state.dark!==isViewDark(view,viewWin))scheduleScan(0);
    };

    function updateHover(){
      state.pointerFrame=0;
      try{
        if(hoverBlocked()){cancelHover();return;}
        if(state.dirtyPages.size&&state.scanTimer){
          state.hoverAfterScan=true;
          return;
        }
        const hits=state.isPdf?hitTestPdf(state.pointerX,state.pointerY):hitTestHtml(state.pointerX,state.pointerY);
        if(!hits.length){
          cancelHover();
          cardHost.scheduleDismiss();
          return;
        }
        cardHost.cancelDismiss();
        const activeStack=cardHost.activeMarks;
        if(cardHost.owner===viewWin&&activeStack.length===hits.length&&activeStack.every((m,i)=>m===hits[i].mark)){
          cancelHover();return;
        }
        if(sameStack(state.hoverCandidate,hits))return;
        cancelHover();
        state.hoverCandidate=hits;

        let delay=HOVER_INTENT_MS;
        const mainWin=reader._window||getMainWindow();
        if(cardHost.isOpen&&!cardHost.isPinned&&cardHost.hostElement&&state.prevPointerX!==undefined&&mainWin){
          const mainPt=toMainWindowRect(viewWin,mainWin,{left:state.pointerX,top:state.pointerY,right:state.pointerX,bottom:state.pointerY,width:0,height:0});
          const prevPt=toMainWindowRect(viewWin,mainWin,{left:state.prevPointerX,top:state.prevPointerY,right:state.prevPointerX,bottom:state.prevPointerY,width:0,height:0});
          const bounds=cardHost.hostElement.getBoundingClientRect();
          if(distSq(mainPt.left,mainPt.top,bounds)<distSq(prevPt.left,prevPt.top,bounds))delay=CORRIDOR_INTENT_MS;
        }
        state.hoverTimer=setTimeout(()=>{
          try{
            cancelHover();
            if(hoverBlocked())return;
            const current=state.isPdf?hitTestPdf(state.pointerX,state.pointerY):hitTestHtml(state.pointerX,state.pointerY);
            // A pending selection/zoom repaint can replace the mark object
            // while the pointer is stationary. Hit-test fresh geometry.
            if(!sameStack(hits,current)){updateHover();return;}
            const stackMarks=current.map(x=>x.mark);
            const first=stackMarks[0],anchor=state.anchor(first.request,current[0].range);
            if(!anchor.mainWin)return;
            const rect=toMainWindowRect(viewWin,anchor.mainWin,current[0].anchorViewport);
            cardHost.open(markPayload(first,stackMarks.length>1),rect,{...anchor,stack:stackMarks,markPayloadFn:markPayload});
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
      if(event.buttons||event.pointerType==='touch'||event.target?.closest?.(INTERACTIVE)){
        cancelPointer();
        if(cardHost.owner===viewWin)cardHost.dismissIfUnpinned();
        return;
      }
      if(state.disposed||!getConfig().marksEnabled||cardHost.isPinned||cardHost.isHovering)return;
      state.prevPointerX=state.pointerX;state.prevPointerY=state.pointerY;
      state.pointerX=event.clientX;state.pointerY=event.clientY;
      if(!state.pointerFrame){
        state.pointerFrame=setTimeout(updateHover,16);
      }
    };
    const onPointerDown=()=>{cancelPointer();cardHost.dismissOnOutsidePointer();};
    const onScroll=()=>{
      cancelPointer();
      if(cardHost.owner===viewWin)cardHost.reposition();
    };
    const onSelectionChange=()=>{
      if(viewWin.getSelection()?.isCollapsed)return;
      cancelPointer();
      if(cardHost.owner===viewWin)cardHost.dismissIfUnpinned();
    };
    const onKeyDown=event=>{
      if(event.key==='Escape'&&!event.isComposing&&event.keyCode!==229&&!event.defaultPrevented&&cardHost.owner===viewWin)cardHost.close();
    };
    const onResize=()=>{cancelPointer();scheduleScan(60);};
    const onPageHide=()=>state.dispose();

    viewDoc.addEventListener('pointermove',onPointerMove,true,true);
    viewDoc.addEventListener('pointerdown',onPointerDown,true,true);
    viewDoc.addEventListener('pointerleave',cancelPointer);
    viewDoc.addEventListener('keydown',onKeyDown,true,true);
    viewWin.addEventListener('scroll',onScroll,true);
    viewWin.addEventListener('resize',onResize,false);
    viewWin.addEventListener('pagehide',onPageHide);
    viewDoc.addEventListener('selectionchange',onSelectionChange);

    const isOwnedMutation=m=>{
      const own=n=>n?.nodeType===1&&(n.getAttribute?.('data-cr-owned')==='1'||n.closest?.('[data-cr-owned="1"]'));
      if(own(m.target))return true;
      if(m.type==='childList'){
        const nodes=[...m.addedNodes,...m.removedNodes];
        if(nodes.length&&nodes.every(own))return true;
      }
      return false;
    };
    state.observer=new viewWin.MutationObserver(mutations=>{
      if(state.disposed)return;
      let dirty=false;
      for(const mutation of mutations){
        if(isOwnedMutation(mutation))continue;
        const el=mutation.target.nodeType===1?mutation.target:mutation.target.parentElement;
        if(!el)continue;
        if(isPdf){
          const page=el.closest('.page[data-page-number]');
          if(page){
            if(el===page&&mutation.type==='childList'){
              const changed=[...mutation.addedNodes,...mutation.removedNodes];
              if(!changed.some(node=>node.matches?.('.textLayer')))continue;
            }else if(el!==page&&!el.closest('.textLayer'))continue;
            state.dirtyPages.add(nodeKey(page));
          }
        }else if(mutation.attributeName==='lang')state.htmlBlocks.clear();
        else state.htmlBlocks.delete(nodeKey(el.closest(BLOCK)||viewDoc.body));
        dirty=true;
      }
      if(dirty)scheduleScan();
    });
    const observeOpts={subtree:true,childList:true,characterData:true,attributes:true,attributeFilter:['class','style','lang','data-loaded','data-page-number','data-color-scheme','hidden','aria-hidden']};
    state.observer.observe(viewDoc.documentElement,Components.utils.cloneInto(observeOpts,viewWin));

    state.rescan=async({reloadAnchors=false}={})=>{
      if(reloadAnchors)await refreshDocAnchors();
      state.revision++;
      scheduleScan(20);
    };
    state.dispose=()=>{
      if(state.disposed)return;
      state.disposed=true;
      cancelPointer();
      if(cardHost.owner===viewWin)cardHost.close();
      clearTimeout(state.scanTimer);
      try{state.observer?.disconnect();}catch{}
      try{
        viewDoc.removeEventListener('pointermove',onPointerMove,true);
        viewDoc.removeEventListener('pointerdown',onPointerDown,true);
        viewDoc.removeEventListener('pointerleave',cancelPointer);
        viewDoc.removeEventListener('keydown',onKeyDown,true);
        viewWin.removeEventListener('scroll',onScroll,true);
        viewWin.removeEventListener('resize',onResize,false);
        viewWin.removeEventListener('pagehide',onPageHide);
        viewDoc.removeEventListener('selectionchange',onSelectionChange);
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

  // Never keep toolbar or style nodes from closed reader windows. In Gecko
  // even reading isConnected on a discarded window's wrapper can throw.
  function* liveReaders(){
    for(const reader of (Zotero.Reader?._readers||[])){
      if(!reader._isTabClosed&&!reader._window?.closed&&reader._iframeWindow)yield reader;
    }
  }

  function syncAttachedReaders(){
    if(destroyed)return;
    const liveWins=new Set();
    for(const reader of liveReaders()){
      for(const {win,view,isPdf} of getActiveViews(reader)){
        liveWins.add(win);
        const state=attachedViews.get(win);
        if(state&&(state.viewDoc!==win.document||state.reader!==reader||state.isPdf!==isPdf||state.view!==view))state.dispose();
        attachView(reader,win,view,isPdf).sync();
      }
    }
    for(const [win,state] of attachedViews)if(!liveWins.has(win)||win.closed)state.dispose();
  }

  function buildSelectionRequestForReader(reader,params,forcedKind,active=getActiveViews(reader)[0]){
    const text=norm(params?.annotation?.text||'');
    if(!text)return null;
    const pos=params?.annotation?.position;
    const sel=active?.win.getSelection();
    const domRange=sel?.rangeCount&&!sel.isCollapsed?sel.getRangeAt(0):null;
    const startPage=domRange?.startContainer?.parentElement?.closest('.page[data-page-number]');
    const pageIndex=Number.isInteger(pos?.pageIndex)&&pos.pageIndex>=0?pos.pageIndex:startPage?Number(startPage.dataset.pageNumber)-1:null;
    const source=sourceForReader(reader,pageIndex,t);
    if(active){
      const {win,view,isPdf}=active;
      const state=attachView(reader,win,view,isPdf);
      if(!isPdf){
        const req=htmlSelection(win,source,forcedKind,text,targetLanguage);
        if(req)return req;
      }else if(pageIndex!==null){
        const pageEl=win.document.querySelector(`.page[data-page-number="${pageIndex+1}"]`);
        const pageData=pageEl&&state.readPage(pageEl,pageIndex);
        if(pageData){
          const selRects=[],bounds=pageBounds(pageEl);
          let range;
          if(domRange&&startPage===pageEl){
            range={startOffset:domRange.startOffset,endOffset:domRange.endOffset};
            for(const [id,node] of pageData.nodeById){
              if(node===domRange.startContainer)range.startId=id;
              if(node===domRange.endContainer)range.endId=id;
            }
            for(const r of domRange.getClientRects()){
              selRects.push({left:r.left-bounds.left,right:r.right-bounds.left,top:r.top-bounds.top,bottom:r.bottom-bounds.top});
            }
          }
          // Convert Zotero PDF coordinates -> page CSS pixels if viewport transform available
          const tfm=view?._pages?.[pageIndex]?.viewport?.transform||win.PDFViewerApplication?.pdfViewer?.getPageView?.(pageIndex)?.viewport?.transform;
          if(!selRects.length&&Array.isArray(pos?.rects)&&tfm?.length===6){
            for(const r of pos.rects){
              const x1=tfm[0]*r[0]+tfm[2]*r[1]+tfm[4],y1=tfm[1]*r[0]+tfm[3]*r[1]+tfm[5];
              const x2=tfm[0]*r[2]+tfm[2]*r[3]+tfm[4],y2=tfm[1]*r[2]+tfm[3]*r[3]+tfm[5];
              selRects.push({left:Math.min(x1,x2),top:Math.min(y1,y2),right:Math.max(x1,x2),bottom:Math.max(y1,y2)});
            }
          }
          const req=requestForPdfSelection(pageData.layout,text,selRects,source,forcedKind,{
            range,targetLanguage,rectsForSlices:slices=>rectsForSlices(win.document,pageData.nodeById,bounds,slices),
          });
          if(req)return req;
        }
      }
    }
    return {
      kind:forcedKind||selectionKind(text,targetLanguage),
      selected:text,
      sentence:text.slice(0,2200),
      context:text.slice(0,3000),
      before:'',
      after:'',
      source,
    };
  }

  function labelSelection(btn){
    const action=btn.classList.contains('is-secondary')?'sentence':btn.dataset.crAction;
    btn.lang=getUi().locale;
    btn.title=t(action+'Title');
    btn.setAttribute('aria-label',btn.title);
    btn.lastElementChild.textContent=t(action);
  }

  function labelToolbar(btn){
    btn.lang=getUi().locale;
    btn.title=t('toggleTitle');
    btn.setAttribute('aria-label',t('toggleLabel'));
    btn.lastElementChild.textContent=t('highlights');
  }

  function updateLocale(){
    for(const reader of liveReaders()){
      const doc=reader._iframeWindow.document;
      for(const btn of doc.querySelectorAll('.cr-toolbar-toggle[data-cr-owned]'))labelToolbar(btn);
      for(const btn of doc.querySelectorAll('.cr-selection-actions[data-cr-owned] .cr-sel-btn'))labelSelection(btn);
    }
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

        const inferred=selectionKind(selectedText,targetLanguage);
        const makeBtn=(kind,primary)=>{
          const btn=doc.createElementNS(XHTML,'button');
          btn.type='button';
          btn.className=`cr-sel-btn ${primary?'is-primary':'is-secondary'}`;
          btn.dataset.crAction=kind;
          if(primary)btn.appendChild(createBookSvg(doc));
          btn.appendChild(doc.createElementNS(XHTML,'span'));
          labelSelection(btn);
          btn.addEventListener('click',ev=>{
            ev.stopPropagation();
            if(destroyed)return;
            const active=getActiveViews(reader)[0];
            const mainWin=reader._window||getMainWindow();
            if(!mainWin)return;
            let request=buildSelectionRequestForReader(reader,params,kind,active);
            if(request&&kind==='passage'&&inferred==='term'&&request.sentence&&request.sentence.length>request.selected.length){
              const expanded=expandSelection({...request,kind:'term'},request.sentence,targetLanguage);
              if(expanded)request={...expanded,kind:'passage',sentence:expanded.selected,entryId:''};
            }
            if(!request)return;
            const sel=active?.win.getSelection();
            const range=sel?.rangeCount&&!sel.isCollapsed?sel.getRangeAt(0).cloneRange():null;
            const anchor=attachedViews.get(active?.win)?.anchor(request,range);
            const rect=anchor?.measure()||toMainWindowRect(doc.defaultView,mainWin,btn.getBoundingClientRect());
            dismissZoteroSelectionPopup(reader,active);
            openSelectionRequest(request,rect,{autoSubmit:true,mainWin,...anchor});
          });
          return btn;
        };

        container.appendChild(makeBtn(inferred,true));
        if(inferred==='term')container.appendChild(makeBtn('passage',false));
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
        const dot=doc.createElementNS(XHTML,'span');
        dot.className='cr-toolbar-dot';
        btn.appendChild(dot);
        btn.appendChild(doc.createElementNS(XHTML,'span'));
        labelToolbar(btn);
        syncToolbarButton(btn);
        btn.addEventListener('click',()=>void toggleMarksGlobal().catch(error=>Zotero.logError(error)));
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
      const revision=++indexRevision;
      const [items,locale]=await Promise.all([engine.dispatch('CR_GET_INDEX'),engine.dispatch('CR_READING_LOCALE',{},{privateUi:true})]);
      if(destroyed||revision!==indexRevision)return;
      ({targetLanguage,readingIntensity,readingScaffold,dimRepeats}=locale);
      entries=items;
      index=readingIndex(entries,targetLanguage,locale.nativeLanguage);
      cardHost.invalidateCache();
      for(const state of attachedViews.values())void state.rescan({reloadAnchors:true});
    }catch(error){
      Zotero.logError?.(error);
    }
  }

  function syncToolbarButton(btn){
    const on=getConfig().marksEnabled;
    btn.querySelector('.cr-toolbar-dot').style.backgroundColor=on?'#12a594':'#8e8c87';
    btn.style.opacity=on?'1':'0.56';
    btn.setAttribute('aria-pressed',String(on));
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
    const item=libraryID&&Zotero.Items.getByLibraryAndKey(libraryID,parsed.itemKey);
    if(!item||item.deleted||!item.isAttachment())throw new Error(t('missingAttachment'));
    const location={};
    if(parsed.page)location.pageIndex=parsed.page-1;
    if(parsed.annotation)location.annotationID=parsed.annotation;
    // A second jump during ReaderTab startup would call navigate() on an
    // uninitialized reader. Wait only for the host that owns this attachment.
    if(parsed.page||parsed.annotation){
      const reader=Zotero.Reader._readers.find(r=>r.itemID===item.id&&!r._isTabClosed);
      if(reader&&!reader._internalReader)await reader._initPromise;
      if(destroyed)return false;
    }
    // Reader.open also navigates existing tabs and can return undefined when
    // restoring a suspended one. Do not repeat navigation or steal focus.
    await Zotero.Reader.open(item.id,parsed.page||parsed.annotation?location:null);
    syncAttachedReaders();
    return true;
  }

  function start(){
    registerReaderHooks();
    void refreshIndex();
    syncAttachedReaders();
    tabObserver=Zotero.Notifier.registerObserver({notify:syncAttachedReaders},['tab'],pluginID);
    pollTimer=setInterval(syncAttachedReaders,900);
  }

  function stop(){
    destroyed=true;
    clearInterval(pollTimer);
    if(tabObserver)Zotero.Notifier.unregisterObserver(tabObserver);
    for(const [type,fn] of readerListeners){
      try{Zotero.Reader.unregisterEventListener(type,fn);}catch{}
    }
    readerListeners.length=0;
    for(const state of [...attachedViews.values()])state.dispose();
    attachedViews.clear();
    for(const reader of liveReaders()){
      const doc=reader._iframeWindow.document;
      for(const el of doc.querySelectorAll('.cr-selection-actions[data-cr-owned],.cr-toolbar-toggle[data-cr-owned],#cr-reader-ui-style[data-cr-owned]'))el.remove();
    }
    cardHost.close();
  }

  return {
    start,
    stop,
    refreshIndex,
    updateLocale,
    syncAttachedReaders,
    unloadWindow(win){
      for(const state of attachedViews.values())if(state.reader._window===win)state.dispose();
    },
    rescanAll(){
      for(const reader of liveReaders()){
        for(const btn of reader._iframeWindow.document.querySelectorAll('.cr-toolbar-toggle[data-cr-owned]'))syncToolbarButton(btn);
      }
      for(const state of attachedViews.values())void state.rescan({reloadAnchors:true});
    },
    openSource,
    openSelectionForTest(reader,text,pageIndex=0){
      const active=getActiveViews(reader)[0];
      const req=buildSelectionRequestForReader(reader,{annotation:{text,position:{pageIndex,rects:[]}}},undefined,active);
      if(!req)return null;
      const sel=active?.win.getSelection();
      const range=sel?.rangeCount&&!sel.isCollapsed?sel.getRangeAt(0).cloneRange():null;
      const anchor=attachedViews.get(active?.win)?.anchor(req,range);
      const rect=anchor?.measure();
      if(rect)openSelectionRequest(req,rect,anchor);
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

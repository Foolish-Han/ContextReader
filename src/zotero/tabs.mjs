// Opens reusable Zotero main-window tabs for the shared Context Reader Library
// and Settings HTML surfaces served from least-privilege resource://context-reader/.
export function createTabsController({getMainWindow,uiBridgeHub,baseUiUri,getUi}){
  const windows=new Map();
  let stopped=false;

  function unloadWindow(win){
    const tabs=windows.get(win);
    if(!tabs)return;
    windows.delete(win);
    for(const {id,frameBridge} of tabs.values()){
      frameBridge.detach();
      if(!win.closed)win.Zotero_Tabs.close(id);
    }
  }

  const tabTitle=kind=>getUi().t(kind==='library'?'title.library':'title.options');

  function labelFrame(frame,title){
    frame.setAttribute('title',title);
    frame.setAttribute('lang',getUi().locale);
  }

  async function openTab(kind,url){
    const win=getMainWindow();
    if(!win)return false;
    await Zotero.uiReadyPromise;
    if(stopped||win.closed||!win.Zotero_Tabs)return false;
    const openTabs=windows.get(win)||new Map();
    windows.set(win,openTabs);
    const existing=openTabs.get(kind);
    if(existing&&win.Zotero_Tabs._tabs?.some(t=>t.id===existing.id)){
      win.Zotero_Tabs.select(existing.id);
      if(existing.frame&&existing.frame.getAttribute('src')!==url){
        existing.frame.setAttribute('src',url);
      }
      return true;
    }

    existing?.frameBridge.detach();
    const tabId='cr-tab-'+kind;
    const title=tabTitle(kind);
    let frameBridge=null;
    const added=win.Zotero_Tabs.add({
      id:tabId,
      type:'library',
      title,
      select:true,
      data:{},
      onClose:()=>{
        try{frameBridge?.detach();}catch{}
        if(openTabs.get(kind)?.frameBridge===frameBridge)openTabs.delete(kind);
      },
    });
    if(!added?.container)return false;
    const frame=win.document.createXULElement('iframe');
    frame.setAttribute('type','content');
    frame.setAttribute('flex','1');
    labelFrame(frame,title);
    frame.style.cssText='width:100%;height:100%;border:0;display:block;flex:1;';
    frameBridge=uiBridgeHub.attachFrame(frame);
    added.container.replaceChildren(frame);
    frame.setAttribute('src',url);
    openTabs.set(kind,{id:added.id,frame,frameBridge});
    return true;
  }

  return {
    openLibrary:(payload={})=>{
      const query=payload.view==='tasks'
        ?'?view=tasks'+(payload.taskId?'&task='+encodeURIComponent(payload.taskId):'')
        :(payload.id?'?entry='+encodeURIComponent(payload.id):'');
      return openTab('library',`${baseUiUri}library.html${query}`);
    },
    openSettings:(payload={})=>{
      const hash=payload?.hash?'#'+payload.hash:'';
      return openTab('settings',`${baseUiUri}options.html${hash}`);
    },
    updateLocale(){
      for(const [win,tabs] of windows){
        if(win.closed)continue;
        for(const [kind,{id,frame}] of tabs){
          const title=tabTitle(kind);
          labelFrame(frame,title);
          void win.Zotero_Tabs.rename(id,title);
        }
      }
    },
    unloadWindow,
    closeAll(){
      stopped=true;
      for(const win of windows.keys())unloadWindow(win);
    },
  };
}

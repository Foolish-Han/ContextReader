// Opens reusable Zotero main-window tabs for the shared Context Reader Library
// and Settings HTML surfaces served from least-privilege resource://context-reader/.
export function createTabsController({getMainWindow,uiBridgeHub,baseUiUri}){
  const openTabs=new Map(); // kind ('library'|'settings') -> { id, frame, frameBridge }

  async function waitForTabBar(win){
    for(let i=0;i<50;i++){
      if(win?.Zotero_Tabs?._tabBarRef?.current)return true;
      await new Promise(r=>win.setTimeout(r,80));
    }
    return !!win?.Zotero_Tabs;
  }

  async function openTab(kind,{title,url}){
    const win=getMainWindow();
    if(!win)return false;
    await waitForTabBar(win);
    const existing=openTabs.get(kind);
    if(existing&&win.Zotero_Tabs._tabs?.some(t=>t.id===existing.id)){
      win.Zotero_Tabs.select(existing.id);
      if(existing.frame&&existing.frame.getAttribute('src')!==url){
        existing.frame.setAttribute('src',url);
      }
      return true;
    }

    const tabId='cr-tab-'+kind;
    let frameBridge=null;
    const added=win.Zotero_Tabs.add({
      id:tabId,
      type:'library',
      title,
      select:true,
      data:{},
      onClose:()=>{
        try{frameBridge?.detach();}catch{}
        openTabs.delete(kind);
      },
    });
    if(!added?.container)return false;
    const frame=win.document.createXULElement('iframe');
    frame.setAttribute('type','content');
    frame.setAttribute('flex','1');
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
      return openTab('library',{title:'语境知识库',url:`${baseUiUri}library.html${query}`});
    },
    openSettings:(payload={})=>{
      const hash=payload?.hash?'#'+payload.hash:'';
      return openTab('settings',{title:'语境设置',url:`${baseUiUri}options.html${hash}`});
    },
    closeAll(){
      const win=getMainWindow();
      for(const {id,frameBridge} of [...openTabs.values()]){
        try{frameBridge?.detach();}catch{}
        try{win?.Zotero_Tabs?.close(id);}catch{}
      }
      openTabs.clear();
    },
    openTabs,
  };
}

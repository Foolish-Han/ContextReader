/* global Cc, Ci, Services, ChromeUtils, Zotero */
var chromeHandle=null;
var pluginInstance=null;

function registerChromeResources(rootURI){
  if(chromeHandle)return;
  const aomStartup=Cc['@mozilla.org/addons/addon-manager-startup;1'].getService(Ci.amIAddonManagerStartup);
  const manifestURI=Services.io.newURI(rootURI+'manifest.json');
  chromeHandle=aomStartup.registerChrome(manifestURI,[
    ['content','context-reader','content/'],
  ]);
  const resHandler=Services.io.getProtocolHandler('resource').QueryInterface(Ci.nsIResProtocolHandler);
  resHandler.setSubstitution('context-reader',Services.io.newURI(rootURI+'content/'));
}

async function startup({id,version,rootURI}){
  try{
    registerChromeResources(rootURI);
    let bundledGoogle={};
    try{
      const resp=await fetch('chrome://context-reader/content/google-oauth.json');
      if(resp.ok)bundledGoogle=await resp.json();
    }catch{}
    if(!chromeHandle)return;
    const mod=ChromeUtils.importESModule('chrome://context-reader/content/zotero-plugin.mjs');
    const instance=pluginInstance=mod.createZoteroPlugin({id,version,rootURI,bundledGoogle});
    await instance.startup();
    if(pluginInstance!==instance)return;
    for(const win of (Zotero.getMainWindows?.()||[])){
      pluginInstance.onMainWindowLoad(win);
    }
  }catch(error){
    shutdown();
    Zotero.logError?.(error);
    throw error;
  }
}

function onMainWindowLoad({window}){
  pluginInstance?.onMainWindowLoad(window);
}

function onMainWindowUnload({window}){
  pluginInstance?.onMainWindowUnload(window);
}

function shutdown(){
  try{pluginInstance?.shutdown();}catch(error){Zotero.logError?.(error);}
  pluginInstance=null;
  try{
    const resHandler=Services.io.getProtocolHandler('resource').QueryInterface(Ci.nsIResProtocolHandler);
    resHandler.setSubstitution('context-reader',null);
  }catch{}
  if(chromeHandle){
    try{chromeHandle.destruct();}catch{}
    chromeHandle=null;
  }
}

function install(){}
function uninstall(){}

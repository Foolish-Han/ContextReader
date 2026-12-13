import {createAtomicJsonFile} from './runtime.mjs';

// Isolated credential vault in Zotero's profile directory (never in Zotero's
// synced DataDirectory, knowledge exports, or Google Drive sync). Uses Gecko's
// native NSS PKCS#11 SecretDecoderRing so plaintext credentials stay in memory.
const unavailable=()=>Object.assign(new Error('无法读取或保存本机凭据，已有数据已保留。'),{code:'credential_storage_unavailable'});

function getSecretDecoderRing(){
  try{
    return Cc['@mozilla.org/security/sdr;1'].getService(Ci.nsISecretDecoderRing);
  }catch{
    return null;
  }
}

export function createZoteroVault({profileDir=Zotero.Profile.dir,sdr=getSecretDecoderRing()}={}){
  const filePath=PathUtils.join(profileDir,'context-reader-vault.json');
  const file=createAtomicJsonFile(filePath);
  let queue=Promise.resolve();

  const serial=fn=>{
    const next=queue.then(fn);
    queue=next.catch(()=>{});
    return next;
  };

  async function readAll(){
    const raw=await file.read();
    if(!raw)return {};
    if(raw.version!==1||typeof raw.ciphertext!=='string')throw unavailable();
    if(!sdr)throw unavailable();
    try{
      const plain=sdr.decryptString(raw.ciphertext);
      const parsed=JSON.parse(plain);
      if(!parsed||typeof parsed!=='object'||Array.isArray(parsed))throw new Error();
      return parsed;
    }catch{
      throw unavailable();
    }
  }

  async function writeAll(data){
    if(!sdr)throw unavailable();
    try{
      const ciphertext=sdr.encryptString(JSON.stringify(data));
      await file.write({version:1,encoding:'sdr',ciphertext});
    }catch{
      throw unavailable();
    }
  }

  async function getBucket(name,fallback={}){
    return serial(async()=>{
      const all=await readAll();
      return structuredClone(all[name]??fallback);
    });
  }

  async function setBucket(name,value){
    return serial(async()=>{
      let all={};
      try{all=await readAll();}catch(e){if(await IOUtils.exists(filePath))throw e;}
      all[name]=structuredClone(value);
      await writeAll(all);
    });
  }

  async function deleteBucket(name){
    return serial(async()=>{
      if(!await IOUtils.exists(filePath))return;
      const all=await readAll();
      delete all[name];
      await writeAll(all);
    });
  }

  return {
    path:filePath,
    oauthVault:{
      read:()=>getBucket('chatgptConnections',{}),
      write:connections=>setBucket('chatgptConnections',connections),
    },
    getGoogleTokens:()=>getBucket('googleTokens',null),
    setGoogleTokens:tokens=>setBucket('googleTokens',tokens),
    clearGoogleTokens:()=>deleteBucket('googleTokens'),
    getGoogleSecret:async()=>String((await getBucket('googleDesktopSecret',''))||''),
    setGoogleSecret:secret=>secret?setBucket('googleDesktopSecret',String(secret)):deleteBucket('googleDesktopSecret'),
    getApiKey:async()=>String((await getBucket('apiKey',''))||''),
    setApiKey:key=>key?setBucket('apiKey',String(key)):deleteBucket('apiKey'),
    clearApiKey:()=>deleteBucket('apiKey'),
  };
}

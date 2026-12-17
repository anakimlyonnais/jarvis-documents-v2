'use strict';
// Standalone page of the Documents module: asks for an access key once per tab, then mounts the
// same explorer as JARVIS on the module's own API (/api/documents, Authorization: Bearer).
(() => {
  const KEY='jarvis-documents-key';
  const $=id=>document.getElementById(id);
  const lib=window.JARVIS_DOCUMENTS_EXPLORER_V2;
  let handle=null;
  function showLogin(message=''){
    $('login').hidden=false;$('logout').hidden=true;$('docs').replaceChildren();
    $('loginError').textContent=message;$('key').focus();
  }
  async function open(key){
    const provider=lib.providers.api({base:'/api/documents',headers:{Authorization:'Bearer '+key},cookieAuth:false});
    try{
      handle?.unmount();
      const host=document.createElement('div');$('docs').replaceChildren(host);
      handle=await lib.mount(host,{provider,assets:{pdf:new URL('/pdf.mjs',location.href).href,pdfWorker:new URL('/pdf.worker.mjs',location.href).href}});
      $('login').hidden=true;$('logout').hidden=false;
    }catch(e){
      sessionStorage.removeItem(KEY);
      showLogin(e?.status===401?'Clé refusée.':(e?.message||'Service indisponible.'));
    }
  }
  $('login').addEventListener('submit',e=>{
    e.preventDefault();const key=$('key').value.trim();if(!key)return;
    sessionStorage.setItem(KEY,key);$('key').value='';open(key);
  });
  $('logout').addEventListener('click',()=>{sessionStorage.removeItem(KEY);handle?.unmount();handle=null;showLogin();});
  if(!lib){showLogin('Explorateur introuvable : fichiers web incomplets.');return;}
  const saved=sessionStorage.getItem(KEY);
  if(saved)open(saved);else showLogin();
})();

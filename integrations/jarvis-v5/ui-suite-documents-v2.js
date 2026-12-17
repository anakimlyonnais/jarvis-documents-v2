'use strict';
/* JARVIS V5 — Documents V2: mounts the explorer island in the Documents module.
 * - Data: the Documents service (/api/v5/documents: full index, content search, previews) when it
 *   answers; otherwise the verified public name snapshot (documents-index-v2.js), clearly labelled
 *   as partial, without previews.
 * - The explorer (vendor/documents-explorer-v2: SVAR React File Manager, MIT; pdf.js, Apache-2.0)
 *   is loaded only when Documents is opened and kept in one persistent element across re-renders.
 * - If the bundle cannot load or mount, ui-suite-dropbox-global.js shows the original browser.
 * Read-only. No third-party host is contacted by the page; Dropbox links open in a new tab.
 */
(() => {
  const ui=window.JARVIS_UI_SUITE,index=window.JARVIS_DOCUMENTS_INDEX;
  if(!ui||!index)return;
  const DIR='./vendor/documents-explorer-v2/';
  const BASE=DIR+'documents-explorer-v2';
  const BUILD='svar-2.6.0-r2';
  const API='/api/v5/documents';
  const host=document.createElement('div');
  host.id='v5DocsExplorerV2';host.className='v5-docs-explorer-v2';
  let state='idle',error='',handle=null,loading=null,pendingReveal='',provider='';

  function loadBundle(){
    if(window.JARVIS_DOCUMENTS_EXPLORER_V2)return Promise.resolve();
    if(loading)return loading;
    loading=new Promise((resolve,reject)=>{
      if(!document.querySelector('link[data-docs-v2]')){
        const css=document.createElement('link');
        css.rel='stylesheet';css.href=BASE+'.css?v='+BUILD;css.dataset.docsV2='';
        document.head.append(css);
      }
      const s=document.createElement('script');
      s.src=BASE+'.js?v='+BUILD;s.async=true;
      s.onload=()=>window.JARVIS_DOCUMENTS_EXPLORER_V2?resolve():reject(Error('Explorateur absent du paquet'));
      s.onerror=()=>reject(Error('Paquet de l’explorateur introuvable'));
      document.head.append(s);
    });
    return loading;
  }
  // The service is used when it answers for this session; any failure falls back to the snapshot.
  // With the service, Search V1 gets the full-index document search (names, folders, content).
  function registerSearch(){
    window.JARVIS_SEARCH?.register({id:'documents',label:'Documents WFG',kind:'documents',order:30,groups:{dropbox:'Documents WFG'},
      async search(q,{signal,limit=40}){
        const u=API+'?op=search&limit='+Math.min(60,limit)+'&q='+encodeURIComponent(q);
        const res=await fetch(u,{credentials:'same-origin',cache:'no-store',headers:{Accept:'application/json'},signal});
        if(!res.ok)throw Error('service Documents HTTP '+res.status);
        const r=await res.json();
        return (r.results||[]).map((h,i)=>({type:'dropbox',title:h.name,matched:true,score:80-i,dbPath:h.path,folder:h.type==='folder',
          detail:h.snippet?.length?'… '+h.snippet.map(p=>p.text).join('')+' …':h.path,
          source:'Documents WFG · '+(h.match==='content'?'trouvé dans le contenu':'nom ou dossier')}));
      },
      open:item=>window.JARVIS_GLOBAL_SEARCH_V4?.openDocument?.(item)});
  }
  async function pickProvider(lib){
    const api=lib.providers.api({base:API,cookieAuth:true});
    try{await api.status();registerSearch();return api;}
    catch{
      if(!index.index)await index.load();
      return lib.providers.snapshot(index);
    }
  }
  function fail(e){
    state='failed';error=String(e?.message||e||'erreur').slice(0,120);
    try{handle?.unmount();}catch{}
    handle=null;host.replaceChildren();
    if(window.JARVIS_CRM_BRIDGE?.state?.module==='documents')ui.render('documents');
  }
  function start(){
    if(state!=='idle')return;
    state='loading';
    loadBundle()
      .then(async()=>{
        const lib=window.JARVIS_DOCUMENTS_EXPLORER_V2,p=await pickProvider(lib);
        const abs=f=>new URL(DIR+f,location.href).href;
        handle=await lib.mount(host,{provider:p,initialPath:pendingReveal,
          assets:{pdf:abs('pdfjs/pdf.min.mjs?v='+BUILD),pdfWorker:abs('pdfjs/pdf.worker.min.mjs?v='+BUILD)}});
        provider=p.kind;pendingReveal='';state='ready';
      })
      .catch(fail);
  }
  // Moving the host to the new slot resets every scroll offset inside it, while SVAR's virtual
  // list keeps its own: remember offsets as they change and give them back after each move.
  const offsets=new Map();
  host.addEventListener('scroll',e=>{if(e.target instanceof Element)offsets.set(e.target,e.target.scrollTop);},true);
  function attach(){
    const slot=document.getElementById('v5DocsExplorerSlot');
    if(!slot||state==='failed')return;
    if(host.parentNode!==slot){
      slot.replaceChildren(host);
      for(const [el,top] of offsets){
        if(!host.contains(el)){offsets.delete(el);continue;}
        el.scrollTop=top;el.dispatchEvent(new Event('scroll'));
      }
    }
    start();
  }
  const original=ui.render;
  ui.render=function(module,...rest){
    const out=original.call(this,module,...rest);
    if(module==='documents'){attach();queueMicrotask(attach);}
    return out;
  };
  window.JARVIS_DOCUMENTS_V2={
    build:BUILD,
    /** True while the V2 explorer is wanted; false after a load or mount failure. */
    active:()=>state!=='failed',
    get state(){return state;},get error(){return error;},
    /** 'api' (Documents service) or 'snapshot' (fallback), once mounted. */
    get provider(){return provider;},
    /** Show a path (from the global search). */
    reveal(path){
      if(state==='ready'&&handle)return handle.reveal(path);
      pendingReveal=path;return false;
    }
  };
  if(window.JARVIS_CRM_BRIDGE?.state?.module==='documents')ui.render('documents');
})();

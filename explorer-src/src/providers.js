// Data providers for the Documents explorer. The explorer never knows where documents come from:
//  - apiProvider: the Documents service (JARVIS route /api/v5/documents or the standalone
//    /api/documents): lazy folders, content search, real previews.
//  - snapshotProvider: the verified public WFG name snapshot (documents-index-v2.js), used only
//    when the service is unreachable. Names and links only: no content search, no preview.
const PREVIEWABLE={pdf:'pdf',png:'image',jpg:'image',jpeg:'image',gif:'image',webp:'image',bmp:'image',
  md:'markdown',markdown:'markdown',txt:'text',csv:'text',tsv:'text',json:'text',log:'text',
  docx:'office',pptx:'office',xlsx:'office',odt:'office',odp:'office',ods:'office'};
export const previewKindOf=ext=>PREVIEWABLE[String(ext||'').toLowerCase()]||'none';
const dl=url=>{if(!url)return null;try{const u=new URL(url);u.searchParams.set('dl','1');return u.toString();}catch{return null;}};

export class ProviderError extends Error{constructor(message,status=0,code=''){super(message);this.status=status;this.code=code;}}

export function apiProvider({base,headers={},cookieAuth=true,source=null}){
  let sourceId=source,meta=null;
  const q=(op,params={})=>{
    const u=new URL(base,location.href);u.searchParams.set('op',op);
    if(sourceId)u.searchParams.set('source',sourceId);
    for(const [k,v] of Object.entries(params))if(v!=null&&v!=='')u.searchParams.set(k,v);
    return u.toString();
  };
  async function get(op,params,as='json'){
    let res;
    try{res=await fetch(q(op,params),{headers,credentials:'same-origin',cache:'no-store'});}
    catch{throw new ProviderError('Service Documents injoignable.',0,'network');}
    if(!res.ok){
      let msg='Erreur du service Documents ('+res.status+').',code='';
      try{const j=await res.json();msg=j.error||msg;code=j.code||'';}catch{}
      throw new ProviderError(msg,res.status,code);
    }
    return as==='json'?res.json():res.arrayBuffer();
  }
  return {
    kind:'api',
    async status(){
      const s=await get('status');
      const src=s.sources.find(x=>x.id===sourceId)||s.sources[0];
      if(!src)throw new ProviderError('Aucune source documentaire autorisée.',403,'source');
      sourceId=src.id;
      meta={...src,canSync:!!s.canSync};
      return meta;
    },
    get meta(){return meta;},
    list:path=>get('list',{path}).then(r=>r.items),
    search:(text,{limit=60}={})=>get('search',{q:text,limit}),
    entry:path=>get('entry',{path}),
    preview:path=>get('preview',{path}),
    content:path=>get('content',{path},'buffer'),
    previewKind:item=>item.preview||previewKindOf(item.ext),
    /** Official Dropbox download when the file link is known; else the service (cookie auth only). */
    downloadHref:item=>dl(item.viewUrl)||(cookieAuth?q('download',{path:item.path}):null),
    /** Without cookies (access key), the file is fetched through the service and saved locally. */
    async download(item){
      let res;
      try{res=await fetch(q('download',{path:item.path}),{headers,credentials:'same-origin'});}
      catch{throw new ProviderError('Service Documents injoignable.',0,'network');}
      if(!res.ok){let m='Téléchargement impossible ('+res.status+').';try{m=(await res.json()).error||m;}catch{}throw new ProviderError(m,res.status);}
      const url=URL.createObjectURL(await res.blob());
      const a=document.createElement('a');a.href=url;a.download=item.name;a.rel='noopener';document.body.append(a);a.click();a.remove();
      setTimeout(()=>URL.revokeObjectURL(url),30000);
    },
    async sync(){
      const res=await fetch(q('sync'),{method:'POST',headers,credentials:'same-origin'});
      if(!res.ok&&res.status!==202)throw new ProviderError('Synchronisation refusée ('+res.status+').',res.status);
      return res.json();
    }
  };
}

export function snapshotProvider(lib){
  const db=lib.index;
  const item=e=>({path:e.path,name:e.name,type:e.type,ext:String(e.ext||'').toLowerCase(),parent:lib.parentOf(e.path),
    size:null,modified:null,viewUrl:e.url||null,preview:e.type==='file'?previewKindOf(e.ext):'none',content:null,synthetic:!!e.synthetic});
  const unavailable=()=>Promise.reject(new ProviderError('Aperçu indisponible : le service Documents n’est pas joignable. Le fichier reste consultable dans Dropbox.',0,'offline'));
  return {
    kind:'snapshot',
    async status(){
      return {id:'wfg-snapshot',title:db.title,viewUrl:db.rootUrl,mode:'snapshot',canSync:false,
        counts:{files:db.files,folders:db.folders+db.deducedFolders,content_indexed:0},lastSync:null,exhaustive:false,
        limitation:'Instantané des noms relevé le '+(db.indexedOn||'—')+' : liste partielle, recherche dans les noms et dossiers seulement.'};
    },
    all:()=>db.entries.map(item),
    list:async path=>lib.children(db,path).map(item),
    async search(text,{limit=60}={}){
      const r=lib.search(db,text);
      return {q:text,total:r.length,results:r.slice(0,limit).map(e=>({...item(e),match:'name',name_parts:[{text:e.name,hit:false}],snippet:[]}))};
    },
    entry:async path=>{const e=db.byPath.get(path);if(!e)throw new ProviderError('Élément introuvable.',404);return item(e);},
    preview:unavailable,content:unavailable,
    previewKind:()=>'offline',
    downloadHref:i=>dl(i.viewUrl)
  };
}

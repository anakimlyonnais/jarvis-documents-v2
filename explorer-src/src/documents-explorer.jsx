// JARVIS Documents explorer island (V2).
// SVAR React File Manager (MIT) displays folders; everything else is JARVIS: the data provider
// (Documents service or verified snapshot), the search (names + folders + file content), the
// preview panel and the status. The bundle contacts no third-party host and injects no inline
// script or style element, so it runs under a strict Content-Security-Policy.
import {createRoot} from 'react-dom/client';
import {useCallback,useEffect,useMemo,useRef,useState} from 'react';
import {Filemanager,WillowDark} from '@svar-ui/react-filemanager';
import {Locale} from '@svar-ui/react-core';
import '@svar-ui/react-filemanager/all.css';
import './documents-explorer.css';
import {fr} from './locale-fr.js';
import {fileIcon} from './icons.js';
import {apiProvider,snapshotProvider,previewKindOf} from './providers.js';
import {Preview} from './preview.jsx';

const VERSION='documents-explorer-v2/svar-2.6.0-r2';
const toId=path=>'/'+path;
const fromId=id=>String(id||'').replace(/^\/+/,'');
const parentOf=p=>String(p).split('/').slice(0,-1).join('/');
const fmtWhen=s=>{const d=s&&new Date(s);return d&&!isNaN(d)?d.toLocaleString('fr-CA',{dateStyle:'medium',timeStyle:'short'}):'';};
const PHONE='(max-width: 700px)',NARROW='(max-width: 980px)';
const useMedia=q=>{
  const [m,setM]=useState(()=>!!window.matchMedia?.(q).matches);
  useEffect(()=>{const mq=window.matchMedia?.(q);if(!mq)return;const f=()=>setM(mq.matches);mq.addEventListener('change',f);return()=>mq.removeEventListener('change',f);},[q]);
  return m;
};
const toSvar=(i,lazy=true)=>i.type==='folder'
  ?{id:toId(i.path),type:'folder',lazy}
  :{id:toId(i.path),type:'file',size:i.size??undefined,date:i.modified?new Date(i.modified):undefined};

function Parts({parts}){return parts.map((p,i)=>p.hit?<mark key={i}>{p.text}</mark>:<span key={i}>{p.text}</span>);}

function Results({state,onPick,onClear}){
  if(state.loading&&!state.data)return <p className="jv-docs-note" role="status">Recherche…</p>;
  if(state.error)return <p className="jv-docs-error" role="alert">{state.error}</p>;
  const r=state.data;if(!r)return null;
  return <div className="jv-docs-results">
    <div className="jv-docs-results-head">
      <span role="status" aria-live="polite"><strong>{r.total}</strong> résultat{r.total>1?'s':''} pour « {r.q} »{r.total>r.results.length?` · ${r.results.length} premiers affichés`:''}</span>
      <button type="button" className="jv-link" onClick={onClear}>Effacer la recherche</button>
    </div>
    {r.results.length===0?<p className="jv-docs-note">Aucun document ne correspond. Essayez un autre mot ou une partie du nom.</p>:
    <ul className="jv-docs-hits" aria-label="Résultats de recherche">
      {r.results.map(h=><li key={h.path}>
        <button type="button" className="jv-docs-hit" onClick={()=>onPick(h)}>
          <img src={fileIcon(h)||undefined} alt="" width="24" height="24"/>
          <span className="jv-hit-main">
            <span className="jv-hit-name"><Parts parts={h.name_parts?.length?h.name_parts:[{text:h.name,hit:false}]}/></span>
            <span className="jv-hit-where">{parentOf(h.path)||'Racine'}{h.match==='content'?' · trouvé dans le contenu':h.match==='path'?' · trouvé dans le dossier':''}</span>
            {h.snippet?.length>0&&<span className="jv-hit-snippet"><Parts parts={h.snippet}/></span>}
          </span>
        </button>
      </li>)}
    </ul>}
  </div>;
}

function StatusLine({meta,provider,onSync,syncing}){
  // The limits popover closes on a click elsewhere or on Escape, so it never hides the results.
  const det=useRef(null);
  useEffect(()=>{
    const close=e=>{const d=det.current;if(d?.open&&(e.type==='keydown'?e.key==='Escape':!d.contains(e.target)))d.open=false;};
    document.addEventListener('click',close);document.addEventListener('keydown',close,true);
    return()=>{document.removeEventListener('click',close);document.removeEventListener('keydown',close,true);};
  },[]);
  if(!meta)return null;
  const c=meta.counts||{},last=meta.lastSync;
  const content=provider.kind==='api'?` · contenu indexé : ${c.content_indexed||0}/${c.files||0}`:'';
  return <div className="jv-docs-meta">
    <span><strong>{c.files||0}</strong> fichiers · <strong>{c.folders||0}</strong> dossiers{content}</span>
    {meta.exhaustive
      ?<span className="jv-badge jv-ok">Index complet · {fmtWhen(last?.at)}</span>
      :<details ref={det} className="jv-docs-limit"><summary><span className="jv-badge jv-warn">Index partiel</span></summary>
        <div className="jv-docs-limit-body">
          <p>{meta.limitation||'La dernière synchronisation n’a pas pu tout parcourir.'}</p>
          {last&&<p>Dernière synchronisation : {fmtWhen(last.at)} ({last.status==='ok'?'réussie':last.status==='partial'?'partielle':'échec'}){last.note?' — '+last.note:''}</p>}
          {last?.errorsDetail?.length>0&&<ul>{last.errorsDetail.map((e,i)=><li key={i}>{e.path||'/'} : {e.message}</li>)}</ul>}
        </div>
      </details>}
    {last&&meta.exhaustive&&last.errors>0&&<span className="jv-badge jv-warn">{last.errors} erreur(s)</span>}
    {meta.canSync&&<button type="button" className="jv-link" onClick={onSync} disabled={syncing||meta.running}>{syncing||meta.running?'Synchronisation…':'Synchroniser'}</button>}
  </div>;
}

function Explorer({provider,meta:initialMeta,rootItems,assets,initialPath,onPathChange,bindApi}){
  const phone=useMedia(PHONE),narrow=useMedia(NARROW);
  const [meta,setMeta]=useState(initialMeta);
  const [query,setQuery]=useState('');
  const [search,setSearch]=useState({loading:false,error:'',data:null});
  const [preview,setPreview]=useState(null);
  const [cols,setCols]=useState({size:false,date:false});
  const [notice,setNotice]=useState('');
  const [syncing,setSyncing]=useState(false);
  const apiRef=useRef(null),items=useRef(new Map()),folderItems=useRef(new Map());
  const [mode]=useState(()=>phone?'cards':'table');

  const remember=useCallback((folder,list)=>{
    for(const i of list)items.current.set(i.path,i);
    folderItems.current.set(folder,list);
  },[]);
  const data=useMemo(()=>{
    if(provider.all){
      // Snapshot: the whole (small) verified tree is known up front.
      const all=provider.all(),by=new Map();
      for(const i of all){items.current.set(i.path,i);const p=parentOf(i.path);if(!by.has(p))by.set(p,[]);by.get(p).push(i);}
      for(const [p,list] of by)folderItems.current.set(p,list);
      return all.map(i=>toSvar(i,false));
    }
    remember('',rootItems);
    return rootItems.map(i=>toSvar(i));
  },[provider,rootItems,remember]);
  // Size and date columns are shown only when the folder on screen really has those values.
  const refreshCols=useCallback(folder=>{
    const list=folderItems.current.get(folder)||[];
    setCols({size:list.some(i=>i.type==='file'&&i.size!=null),date:list.some(i=>i.modified)});
  },[]);

  const openItem=useCallback(i=>{if(i&&i.type==='file')setPreview(i);},[]);
  const loadFolder=useCallback(async folder=>{
    if(folderItems.current.has(folder))return folderItems.current.get(folder);
    const list=await provider.list(folder);remember(folder,list);return list;
  },[provider,remember]);
  const reveal=useCallback(async path=>{
    const api=apiRef.current;if(!api)return false;
    setQuery('');
    try{
      if(!provider.all){
        // Load every folder on the way so SVAR can open the target folder.
        const parts=path.split('/');
        for(let n=0;n<parts.length;n++){
          const folder=parts.slice(0,n).join('/');
          if(folderItems.current.has(folder))continue;
          const list=await loadFolder(folder);
          api.exec('provide-data',{id:folder?toId(folder):'/',data:list.map(i=>toSvar(i))});
        }
      }
      let it=items.current.get(path);
      if(!it){it=await provider.entry(path);items.current.set(path,it);}
      const folder=it.type==='folder'?it.path:parentOf(it.path);
      api.exec('set-path',{id:folder?toId(folder):'/',selected:it.type==='file'?[toId(it.path)]:[]});
      if(it.type==='file')setPreview(it);
      return true;
    }catch(e){setNotice(e?.message||'Élément introuvable.');return false;}
  },[provider,loadFolder]);

  const init=useCallback(api=>{
    apiRef.current=api;
    api.on('request-data',async ({id})=>{
      const folder=fromId(id);
      try{const list=await loadFolder(folder);api.exec('provide-data',{id,data:list.map(i=>toSvar(i))});refreshCols(folder);}
      catch(e){setNotice('Dossier non chargé : '+(e?.message||'erreur')+'. Rouvrez-le pour réessayer.');}
    });
    // SVAR's own search box and results view are replaced by the JARVIS search above the explorer.
    api.intercept('filter-files',()=>false);
    api.on('open-file',ev=>openItem(items.current.get(fromId(ev?.id))));
    // A simple click (or keyboard selection) on a file opens its preview.
    api.on('select-file',ev=>{if(ev?.id&&!ev.toggle&&!ev.range){const i=items.current.get(fromId(ev.id));if(i?.type==='file')openItem(i);}});
    api.on('set-path',ev=>{if(ev&&ev.id!=null){const f=fromId(ev.id);onPathChange(f);refreshCols(f);}});
    refreshCols('');
    bindApi({reveal});
    if(initialPath)setTimeout(()=>reveal(initialPath),0);
  },[loadFolder,openItem,refreshCols,initialPath,onPathChange,bindApi,reveal]);

  // JARVIS search: debounced, server-side (names, folders, content) or snapshot names.
  useEffect(()=>{
    const q=query.trim();
    if(!q){setSearch({loading:false,error:'',data:null});return;}
    let gone=false;
    setSearch(s=>({...s,loading:true,error:''}));
    const t=setTimeout(()=>provider.search(q,{limit:60}).then(data=>!gone&&setSearch({loading:false,error:'',data}),
      e=>!gone&&setSearch({loading:false,error:e?.message||'Recherche impossible.',data:null})),220);
    return()=>{gone=true;clearTimeout(t);};
  },[query,provider]);

  const menuOptions=useCallback((m,item)=>{
    const i=item&&items.current.get(fromId(item.id));
    if(!i||i.type!=='file')return [];
    const out=[{id:'jv-preview',text:'Aperçu',handler:()=>openItem(i)}];
    if(i.viewUrl)out.push({id:'jv-open-dropbox',text:'Ouvrir dans Dropbox ↗',handler:()=>window.open(i.viewUrl,'_blank','noopener,noreferrer')});
    return out;
  },[openItem]);
  const icons=useCallback(f=>fileIcon({...f,ext:items.current.get(fromId(f?.id))?.ext||f?.ext}),[]);

  // Keyboard: arrows move between rows, Enter opens a folder or previews a file.
  const onKeyDown=useCallback(e=>{
    const cell=e.target.closest?.('.wx-cell[data-row-id]');
    if(!cell||!['ArrowDown','ArrowUp','Enter'].includes(e.key))return;
    const id=cell.getAttribute('data-row-id').replace(/^:/,'');
    const api=apiRef.current;
    if(e.key==='Enter'){
      e.preventDefault();
      if(id==='/wx-filemanager-parent-link'){
        const st=api?.getState(),cur=fromId(st?.panels?.[st.activePanel]?.path||'/');
        const up=parentOf(cur);api?.exec('set-path',{id:up?toId(up):'/'});return;
      }
      const i=items.current.get(fromId(id));
      if(i?.type==='folder')api?.exec('set-path',{id:toId(i.path)});else if(i)openItem(i);
      return;
    }
    const rows=[...e.currentTarget.querySelectorAll('.wx-row .wx-cell[data-col-id=":name"]')];
    const at=rows.findIndex(r=>r.getAttribute('data-row-id')===cell.getAttribute('data-row-id'));
    const next=rows[at+(e.key==='ArrowDown'?1:-1)];
    if(next){e.preventDefault();rows.forEach(r=>r.setAttribute('tabindex','-1'));next.setAttribute('tabindex','0');next.focus();}
  },[openItem]);

  const doSync=async()=>{
    setSyncing(true);setNotice('');
    try{
      await provider.sync();setNotice('Synchronisation lancée. Les compteurs se mettent à jour à la fin.');
      const poll=async(n=0)=>{try{const m=await provider.status();setMeta(m);if(m.running&&n<240)setTimeout(()=>poll(n+1),5000);else{setSyncing(false);setNotice('Synchronisation terminée.');}}
        catch(e){setSyncing(false);setNotice(e?.message||'État de synchronisation indisponible.');}};
      setTimeout(poll,3000);
    }catch(e){setNotice(e?.message||'Synchronisation impossible.');setSyncing(false);}
  };

  const searching=!!query.trim();
  const showSide=preview&&!narrow;
  const cls='jv-docs-v2'+(cols.size?'':' jv-no-size')+(cols.date?'':' jv-no-date')+(showSide?' jv-with-preview':'');
  return <div className={cls} data-docs-v2-ready="true" data-provider={provider.kind}>
    <div className="jv-docs-bar">
      <label className="jv-docs-find">
        <span className="jv-sr">Rechercher dans les documents</span>
        <input type="search" value={query} onChange={e=>setQuery(e.target.value)} enterKeyHint="search" autoComplete="off"
          placeholder={provider.kind==='api'?'Rechercher un nom, un dossier ou un mot du contenu…':'Rechercher un nom ou un dossier…'}
          onKeyDown={e=>{if(e.key==='Escape'&&query){e.stopPropagation();setQuery('');}}}/>
      </label>
      <StatusLine meta={meta} provider={provider} onSync={doSync} syncing={syncing}/>
    </div>
    <p className="jv-docs-status" id="jvDocsV2Status" role="status" aria-live="polite">{notice}</p>
    <div className="jv-docs-body">
      <div className="jv-docs-frame" hidden={searching} onKeyDown={onKeyDown}>
        <WillowDark fonts={false}>
          <Locale words={fr}>
            <Filemanager data={data} mode={mode} readonly={true} preview={false} init={init}
              menuOptions={menuOptions} icons={icons} previews={()=>null}/>
          </Locale>
        </WillowDark>
      </div>
      {searching&&<div className="jv-docs-frame jv-docs-results-frame">
        <Results state={search} onPick={h=>{items.current.set(h.path,h);setPreview(h);}} onClear={()=>setQuery('')}/>
      </div>}
      {preview&&<Preview key={preview.path} item={preview} provider={provider} assets={assets} folderUrl={meta?.viewUrl}
        modal={narrow} onClose={()=>setPreview(null)}/>}
    </div>
  </div>;
}

/** Mount into `element`. options.provider: providers.api({...}) or providers.snapshot(index). */
async function mount(element,{provider,assets,initialPath='',onPathChange=()=>{}}){
  if(!provider)throw Error('Fournisseur documentaire manquant');
  const meta=await provider.status();
  const rootItems=provider.all?[]:await provider.list('');
  const root=createRoot(element);
  let api=null;
  root.render(<Explorer provider={provider} meta={meta} rootItems={rootItems} assets={assets||{}}
    initialPath={initialPath} onPathChange={onPathChange} bindApi={a=>{api=a;}}/>);
  return {version:VERSION,provider:provider.kind,
    reveal(path){return api?api.reveal(path):false;},
    unmount(){root.unmount();}};
}

window.JARVIS_DOCUMENTS_EXPLORER_V2={version:VERSION,mount,providers:{api:apiProvider,snapshot:snapshotProvider},previewKindOf};

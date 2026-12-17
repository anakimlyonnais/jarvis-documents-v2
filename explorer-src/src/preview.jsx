// Preview panel: side panel on wide screens, full-screen dialog on phones.
// Shows only what was really read from the file; anything else gets an honest fallback.
import {useEffect,useLayoutEffect,useRef,useState} from 'react';
import {Markdown} from './markdown.jsx';
import {fileIcon} from './icons.js';

const fmtSize=n=>n==null?'':n<1024?n+' o':n<1048576?(n/1024).toFixed(0)+' Ko':(n/1048576).toFixed(1).replace('.',',')+' Mo';
const fmtDate=s=>{const d=s&&new Date(s);return d&&!isNaN(d)?d.toLocaleDateString('fr-CA',{year:'numeric',month:'long',day:'numeric'}):'';};
const PDF_FIRST=4;

let pdfLib=null;
function loadPdf(assets){
  // pdf.js is loaded on first use from the same origin (never a CDN); the URL is not a literal
  // so the bundler leaves this dynamic import to the browser.
  if(!pdfLib)pdfLib=import(/* @vite-ignore */ assets.pdf).then(m=>{m.GlobalWorkerOptions.workerSrc=assets.pdfWorker;return m;})
    .catch(e=>{pdfLib=null;throw e;});
  return pdfLib;
}

function PdfView({data,assets,name}){
  const box=useRef(null);
  const [state,setState]=useState({pages:0,shown:0,error:''});
  const docRef=useRef(null);
  useEffect(()=>{
    let gone=false;
    (async()=>{
      try{
        const pdfjs=await loadPdf(assets);
        const doc=await pdfjs.getDocument({data:new Uint8Array(data),isEvalSupported:false,enableXfa:false,disableAutoFetch:true}).promise;
        if(gone){doc.destroy();return;}
        docRef.current=doc;
        setState({pages:doc.numPages,shown:Math.min(PDF_FIRST,doc.numPages),error:''});
      }catch(e){if(!gone)setState({pages:0,shown:0,error:'Lecture du PDF impossible : '+(e?.message||'fichier illisible')});}
    })();
    return()=>{gone=true;docRef.current?.destroy();docRef.current=null;};
  },[data,assets]);
  useEffect(()=>{
    const doc=docRef.current,el=box.current;if(!doc||!el)return;
    let cancelled=false;
    (async()=>{
      for(let n=el.childElementCount+1;n<=state.shown&&!cancelled;n++){
        const page=await doc.getPage(n);
        const width=Math.max(200,el.clientWidth-2);
        const vp0=page.getViewport({scale:1}),scale=width/vp0.width,ratio=Math.min(2,window.devicePixelRatio||1);
        const vp=page.getViewport({scale:scale*ratio});
        const canvas=document.createElement('canvas');
        canvas.width=Math.floor(vp.width);canvas.height=Math.floor(vp.height);
        canvas.className='jv-pdf-page';
        canvas.setAttribute('role','img');canvas.setAttribute('aria-label',`${name} — page ${n} sur ${state.pages}`);
        el.append(canvas);
        await page.render({canvasContext:canvas.getContext('2d'),viewport:vp}).promise;
      }
    })().catch(e=>!cancelled&&setState(s=>({...s,error:'Rendu du PDF interrompu : '+(e?.message||e)})));
    return()=>{cancelled=true;};
  },[state.shown,state.pages,name]);
  return <div className="jv-pdf">
    {state.error&&<p className="jv-pv-error" role="alert">{state.error}</p>}
    {!state.pages&&!state.error&&<p className="jv-pv-loading">Ouverture du PDF…</p>}
    {state.pages>0&&<p className="jv-pv-note">{state.pages} page{state.pages>1?'s':''}</p>}
    <div ref={box} className="jv-pdf-pages"/>
    {state.shown<state.pages&&<button type="button" className="jv-btn" onClick={()=>setState(s=>({...s,shown:Math.min(s.pages,s.shown+PDF_FIRST)}))}>
      Afficher les pages suivantes ({state.shown}/{state.pages})</button>}
  </div>;
}

function ImageView({data,ext,name}){
  const [url,setUrl]=useState('');
  useEffect(()=>{
    const type={png:'image/png',jpg:'image/jpeg',jpeg:'image/jpeg',gif:'image/gif',webp:'image/webp',bmp:'image/bmp'}[ext]||'application/octet-stream';
    const u=URL.createObjectURL(new Blob([data],{type}));setUrl(u);
    return()=>URL.revokeObjectURL(u);
  },[data,ext]);
  return url?<img className="jv-pv-image" src={url} alt={name}/>:null;
}

function OfficeView({outline}){
  const note=<p className="jv-pv-note">Aperçu du texte du document : la mise en page, les images et la mise en forme ne sont pas reproduites.</p>;
  if(outline.kind==='slides')return <div>{note}{outline.slides.map((s,i)=><section key={i} className="jv-pv-slide" aria-label={'Diapositive '+(i+1)}>
    <h4>Diapositive {i+1}</h4>{s.paragraphs.length?s.paragraphs.map((t,j)=><p key={j}>{t}</p>):<p className="jv-pv-muted">(aucun texte)</p>}</section>)}</div>;
  if(outline.kind==='sheets')return <div>{note}{outline.sheets.map((sh,i)=><section key={i} className="jv-pv-sheet">
    <h4>{sh.name}</h4>
    <div className="jv-pv-tablewrap"><table><tbody>{sh.rows.map((r,j)=><tr key={j}>{r.map((c,k)=><td key={k}>{c}</td>)}</tr>)}</tbody></table></div>
    {sh.truncated&&<p className="jv-pv-muted">Feuille tronquée pour l’aperçu.</p>}</section>)}</div>;
  return <div>{note}{(outline.paragraphs||[]).map((p,i)=><p key={i}>{p}</p>)}</div>;
}

function Body({item,provider,assets}){
  const kind=provider.previewKind(item);
  const [st,setSt]=useState({loading:true,error:'',value:null});
  useEffect(()=>{
    let gone=false;
    setSt({loading:true,error:'',value:null});
    const job=kind==='pdf'||kind==='image'?provider.content(item.path):['text','markdown','office'].includes(kind)?provider.preview(item.path):null;
    if(!job){setSt({loading:false,error:'',value:null});return;}
    job.then(value=>!gone&&setSt({loading:false,error:'',value}),e=>!gone&&setSt({loading:false,error:e?.message||'Aperçu impossible.',value:null}));
    return()=>{gone=true;};
  },[item.path,kind,provider]);
  if(kind==='offline')return <p className="jv-pv-fallback">Aperçu indisponible : le service Documents n’est pas joignable. Le fichier reste consultable dans Dropbox.</p>;
  if(kind==='none')return <p className="jv-pv-fallback">Aucun aperçu intégré pour ce format{item.ext?' (.'+item.ext+')':''}. Téléchargez le fichier ou ouvrez-le dans Dropbox.</p>;
  if(st.loading)return <p className="jv-pv-loading" role="status">Chargement de l’aperçu…</p>;
  if(st.error)return <p className="jv-pv-error" role="alert">{st.error}</p>;
  if(kind==='pdf')return <PdfView data={st.value} assets={assets} name={item.name}/>;
  if(kind==='image')return <ImageView data={st.value} ext={item.ext} name={item.name}/>;
  if(kind==='markdown')return <><Markdown text={st.value.text}/>{st.value.truncated&&<p className="jv-pv-muted">Texte tronqué pour l’aperçu.</p>}</>;
  if(kind==='text')return <><pre className="jv-pv-text">{st.value.text}</pre>{st.value.truncated&&<p className="jv-pv-muted">Texte tronqué pour l’aperçu.</p>}</>;
  if(kind==='office')return <OfficeView outline={st.value.outline}/>;
  return null;
}

export function Preview({item,provider,assets,folderUrl,modal,onClose}){
  const ref=useRef(null),closeRef=useRef(null);
  const [copied,setCopied]=useState('');
  useLayoutEffect(()=>{
    const before=document.activeElement;
    closeRef.current?.focus({preventScroll:true});
    return()=>{if(before&&before.isConnected&&typeof before.focus==='function')before.focus({preventScroll:true});};
  },[]);
  useEffect(()=>{setCopied('');},[item.path]);
  const onKey=e=>{
    if(e.key==='Escape'){e.stopPropagation();onClose();return;}
    if(modal&&e.key==='Tab'){
      const f=[...ref.current.querySelectorAll('a[href],button:not([disabled]),[tabindex="0"]')];
      if(!f.length)return;
      const first=f[0],last=f[f.length-1];
      if(e.shiftKey&&document.activeElement===first){e.preventDefault();last.focus();}
      else if(!e.shiftKey&&document.activeElement===last){e.preventDefault();first.focus();}
    }
  };
  const link=item.viewUrl||null;
  const href=provider.downloadHref(item);
  const copy=async()=>{
    const value=link||folderUrl;
    try{await navigator.clipboard.writeText(value);setCopied('Lien copié.');}
    catch{setCopied('Copie impossible : '+value);}
  };
  const where=item.parent||item.path.split('/').slice(0,-1).join('/');
  const facts=[item.ext&&item.ext.toUpperCase(),fmtSize(item.size),fmtDate(item.modified)].filter(Boolean).join(' · ');
  return <div ref={ref} className={'jv-preview'+(modal?' jv-preview-modal':'')} onKeyDown={onKey}
    role={modal?'dialog':'complementary'} aria-modal={modal?'true':undefined} aria-labelledby="jvPvTitle">
    <header className="jv-pv-head">
      <img src={fileIcon(item)||undefined} alt="" width="28" height="28"/>
      <div className="jv-pv-titles">
        <h3 id="jvPvTitle" title={item.name}>{item.name}</h3>
        <p>{where||'Racine'}{facts?' · '+facts:''}</p>
      </div>
      <button ref={closeRef} type="button" className="jv-icon-btn" onClick={onClose} aria-label="Fermer l’aperçu">✕</button>
    </header>
    <div className="jv-pv-actions">
      {href?<a className="jv-btn" href={href} download={item.name} rel="noopener noreferrer">Télécharger</a>
        :provider.download?<button type="button" className="jv-btn" onClick={()=>provider.download(item).then(()=>setCopied(''),e=>setCopied(e?.message||'Téléchargement impossible.'))}>Télécharger</button>
        :<button type="button" className="jv-btn" disabled title="Lien de téléchargement inconnu">Télécharger</button>}
      <a className="jv-btn" href={link||folderUrl} target="_blank" rel="noopener noreferrer">{link?'Ouvrir dans Dropbox':'Ouvrir le dossier partagé'} ↗</a>
      <button type="button" className="jv-btn" onClick={copy}>Copier le lien</button>
      <span className="jv-pv-copied" role="status" aria-live="polite">{copied}</span>
    </div>
    <div className="jv-pv-body" tabIndex={0} aria-label={'Aperçu de '+item.name}>
      <Body item={item} provider={provider} assets={assets}/>
    </div>
  </div>;
}

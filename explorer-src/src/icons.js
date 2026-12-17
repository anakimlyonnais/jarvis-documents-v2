// Local icons for the SVAR file manager. SVAR loads its icon font and file-type pictures from
// cdn.svar.dev by default; JARVIS serves everything itself, so no request leaves the page.
// Simple original geometry (24×24, stroke), used as CSS masks (UI) or <img> data URIs (files).

const stroke=(body,w=2)=>`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="#000" stroke-width="${w}" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`;
const uri=svg=>'url("data:image/svg+xml,'+encodeURIComponent(svg)+'")';

// UI glyphs used by @svar-ui/react-filemanager, -grid, -core, -menu and -uploader 2.6.x.
export const UI_GLYPHS={
  search:'<circle cx="11" cy="11" r="7"/><path d="M20 20l-3.5-3.5"/>',
  close:'<path d="M6 6l12 12M18 6L6 18"/>',
  check:'<path d="M5 12.5l4.5 4.5L19 7.5"/>',
  alert:'<path d="M12 3l10 18H2z"/><path d="M12 10v5M12 18v.5"/>',
  'angle-down':'<path d="M6 9l6 6 6-6"/>',
  'angle-up':'<path d="M6 15l6-6 6 6"/>',
  'angle-left':'<path d="M15 6l-6 6 6 6"/>',
  'angle-right':'<path d="M9 6l6 6-6 6"/>',
  'angle-dbl-left':'<path d="M12 6l-6 6 6 6M18 6l-6 6 6 6"/>',
  'angle-dbl-right':'<path d="M6 6l6 6-6 6M12 6l6 6-6 6"/>',
  'arrow-left':'<path d="M19 12H5M11 6l-6 6 6 6"/>',
  'arrow-up':'<path d="M12 19V5M6 11l6-6 6 6"/>',
  'arrow-down':'<path d="M12 5v14M6 13l6 6 6-6"/>',
  'menu-down':'<path d="M7 10l5 5 5-5z" fill="#000"/>',
  'menu-right':'<path d="M10 7l5 5-5 5z" fill="#000"/>',
  'dots-v':'<circle cx="12" cy="5" r="1.4" fill="#000"/><circle cx="12" cy="12" r="1.4" fill="#000"/><circle cx="12" cy="19" r="1.4" fill="#000"/>',
  drag:'<circle cx="9" cy="6" r="1.2" fill="#000"/><circle cx="15" cy="6" r="1.2" fill="#000"/><circle cx="9" cy="12" r="1.2" fill="#000"/><circle cx="15" cy="12" r="1.2" fill="#000"/><circle cx="9" cy="18" r="1.2" fill="#000"/><circle cx="15" cy="18" r="1.2" fill="#000"/>',
  eye:'<path d="M2 12s3.5-7 10-7 10 7 10 7-3.5 7-10 7S2 12 2 12z"/><circle cx="12" cy="12" r="3"/>',
  folder:'<path d="M3 6.5A1.5 1.5 0 0 1 4.5 5H9l2 2.5h8.5A1.5 1.5 0 0 1 21 9v9.5a1.5 1.5 0 0 1-1.5 1.5h-15A1.5 1.5 0 0 1 3 18.5z"/>',
  subtask:'<path d="M4 5h16M8 12h12M8 19h12M4 5v14"/>',
  refresh:'<path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 5v6h-6"/>',
  'dots-h':'<circle cx="5" cy="12" r="1.4" fill="#000"/><circle cx="12" cy="12" r="1.4" fill="#000"/><circle cx="19" cy="12" r="1.4" fill="#000"/>',
  download:'<path d="M12 4v11M7 10l5 5 5-5M5 20h14"/>',
  edit:'<path d="M4 20h4L19 9l-4-4L4 16z"/>',
  empty:'<rect x="4" y="4" width="16" height="16" rx="2" stroke-dasharray="2 2.5"/>',
  'content-copy':'<rect x="8" y="8" width="12" height="12" rx="1.5"/><path d="M16 8V5.5A1.5 1.5 0 0 0 14.5 4h-9A1.5 1.5 0 0 0 4 5.5v9A1.5 1.5 0 0 0 5.5 16H8"/>',
  'content-cut':'<circle cx="6" cy="18" r="2.5"/><circle cx="18" cy="18" r="2.5"/><path d="M8 16.5L18 4M16 16.5L6 4"/>',
  'content-paste':'<rect x="5" y="5" width="14" height="16" rx="1.5"/><path d="M9 3h6v4H9z"/>',
  file:'<path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M14 3v5h5"/>',
  multiple:'<path d="M8 3h7l4 4v10a1 1 0 0 1-1 1H8a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z"/><path d="M4 7v13a1 1 0 0 0 1 1h10"/>',
  none:'<path d="M7 3h7l5 5v12a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z" stroke-dasharray="2 2.5"/>',
  calendar:'<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>',
  clock:'<circle cx="12" cy="12" r="8.5"/><path d="M12 7.5V12l3 2"/>',
  loading:'<path d="M12 3a9 9 0 1 0 9 9"/>',
  spin:'<path d="M12 3a9 9 0 1 0 9 9"/>',
  'view-sequential':'<path d="M4 6h16M4 12h16M4 18h16"/>',
  'view-grid':'<rect x="4" y="4" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="4" width="6.5" height="6.5" rx="1"/><rect x="4" y="13.5" width="6.5" height="6.5" rx="1"/><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1"/>',
  'view-column':'<rect x="4" y="4" width="16" height="16" rx="1.5"/><path d="M9.5 4v16M14.5 4v16"/>'
};

export function iconCss(){
  // The glyph is drawn by ::before (SVAR's font CSS would have used it), so the element keeps
  // SVAR's own size, hover circle and layout. Unknown names fall back to a small dot.
  const dot=uri(stroke('<circle cx="12" cy="12" r="2" fill="#000"/>'));
  let css='[class^="wxi-"],[class*=" wxi-"]{font-style:normal;line-height:1}\n'+
    '[class^="wxi-"]::before,[class*=" wxi-"]::before{content:""!important;display:inline-block;width:1em;height:1em;vertical-align:-0.125em;'+
    'background-color:currentColor;-webkit-mask:var(--jv-icon,'+dot+') center/contain no-repeat;mask:var(--jv-icon,'+dot+') center/contain no-repeat}\n'+
    '.wxi-loading::before,.wxi-spin::before{animation:jv-wxi-spin 1s linear infinite}@keyframes jv-wxi-spin{to{transform:rotate(360deg)}}\n';
  for(const [name,body] of Object.entries(UI_GLYPHS))
    css+=`.wxi-${name}{--jv-icon:${uri(stroke(body))}}\n`;
  return css;
}

// File-type pictures (JARVIS palette), returned through the Filemanager `icons` prop.
const KIND_BY_EXT={
  PDF:'pdf',DOC:'doc',DOCX:'doc',ODT:'doc',RTF:'doc',TXT:'doc',MD:'doc',PAGES:'doc',
  XLS:'sheet',XLSX:'sheet',CSV:'sheet',ODS:'sheet',NUMBERS:'sheet',
  PPT:'slides',PPTX:'slides',KEY:'slides',ODP:'slides',
  JPG:'image',JPEG:'image',PNG:'image',GIF:'image',SVG:'image',WEBP:'image',HEIC:'image',
  MP4:'video',MOV:'video',AVI:'video',MKV:'video',WEBM:'video',
  MP3:'audio',WAV:'audio',M4A:'audio',
  ZIP:'archive',RAR:'archive','7Z':'archive'
};
const KIND_STYLE={
  folder:['#65a3f1',null],pdf:['#ef5365','PDF'],doc:['#65a3f1','DOC'],sheet:['#32c995','XLS'],
  slides:['#f0be64','PPT'],image:['#b18cf1','IMG'],video:['#ef5365','VID'],audio:['#32c995','SON'],
  archive:['#99a4b0','ZIP'],file:['#99a4b0','']
};
const pictures=new Map();
function picture(kind){
  if(pictures.has(kind))return pictures.get(kind);
  const [color,label]=KIND_STYLE[kind]||KIND_STYLE.file;
  const svg=kind==='folder'
    ?`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><path d="M5 13a3 3 0 0 1 3-3h10l4 4.5h18a3 3 0 0 1 3 3V37a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3z" fill="${color}"/><path d="M5 19h38v18a3 3 0 0 1-3 3H8a3 3 0 0 1-3-3z" fill="#fff" fill-opacity=".14"/></svg>`
    :`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><path d="M11 4h18l10 10v28a2 2 0 0 1-2 2H11a2 2 0 0 1-2-2V6a2 2 0 0 1 2-2z" fill="#202a34" stroke="${color}" stroke-width="2"/><path d="M29 4v10h10" fill="none" stroke="${color}" stroke-width="2"/>`+
      (label?`<text x="24" y="35" text-anchor="middle" font-family="system-ui,sans-serif" font-size="9" font-weight="700" fill="${color}">${label}</text>`:'')+'</svg>';
  const url='data:image/svg+xml,'+encodeURIComponent(svg);
  pictures.set(kind,url);
  return url;
}
export function kindOf(file){
  if(!file||file.type==='folder')return 'folder';
  if(file.type==='search'||file.type==='multiple'||file.type==='none')return null;
  const ext=String(file.ext||String(file.name||'').split('.').pop()||'').toUpperCase();
  return KIND_BY_EXT[ext]||'file';
}
export function fileIcon(file){
  const kind=kindOf(file);
  return kind?picture(kind):false;
}

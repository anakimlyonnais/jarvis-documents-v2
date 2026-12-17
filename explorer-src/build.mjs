// Build the prebuilt /v5 React islands (today: Documents V2 explorer).
//   node build.mjs          writes public/v5/vendor/documents-explorer-v2/documents-explorer-v2.{js,css,LICENSES.txt}
//   node build.mjs --check  rebuilds in memory and fails if the committed files differ
// The output is committed: the deployer and the frozen /v5 export never run this build.
import {build} from 'esbuild';
import {createHash} from 'node:crypto';
import {readFileSync,writeFileSync,existsSync,mkdirSync} from 'node:fs';
import {dirname,resolve,join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {iconCss} from './src/icons.js';

const here=dirname(fileURLToPath(import.meta.url));
// --out <dir> writes elsewhere (e.g. the Documents module package); default: the JARVIS /v5 vendor folder.
const outAt=process.argv.indexOf('--out');
const out=outAt>0?resolve(process.argv[outAt+1]):resolve(here,'../../public/v5/vendor/documents-explorer-v2');
const check=process.argv.includes('--check');
const NAME='documents-explorer-v2';

const result=await build({
  entryPoints:[join(here,'src/documents-explorer.jsx')],
  bundle:true,minify:true,format:'iife',target:['es2020'],jsx:'automatic',
  define:{'process.env.NODE_ENV':'"production"'},
  legalComments:'none',charset:'utf8',write:false,metafile:true,
  outdir:out,entryNames:NAME,absWorkingDir:here,logLevel:'warning'
});

const files={};
for(const f of result.outputFiles){
  let text=f.text;
  if(f.path.endsWith('.css')){
    // SVAR ships @font-face rules on cdn.svar.dev; the island uses the JARVIS fonts instead.
    text=text.replace(/@font-face\{[^}]*cdn\.svar\.dev[^}]*\}/g,'');
    if(/cdn\.svar\.dev/.test(text))throw Error('CSS still references cdn.svar.dev');
    // Local icon glyphs live in the stylesheet (no runtime <style>: strict CSP friendly).
    text+='\n/* JARVIS local icons */\n'+iconCss();
  }
  files[NAME+(f.path.endsWith('.css')?'.css':'.js')]=text;
}

// Third-party notices for every package that ends up in the bundle (all MIT today).
const pkgs=new Map();
for(const input of Object.keys(result.metafile.inputs)){
  const m=/node_modules\/((?:@[^/]+\/)?[^/]+)\//.exec(input);
  if(!m||pkgs.has(m[1]))continue;
  const dir=join(here,'node_modules',m[1]);
  const pj=JSON.parse(readFileSync(join(dir,'package.json'),'utf8'));
  const licFile=['LICENSE','LICENSE.md','LICENSE.txt','license.txt','license','LICENCE'].map(n=>join(dir,n)).find(existsSync);
  pkgs.set(m[1],{version:pj.version,license:pj.license,text:licFile?readFileSync(licFile,'utf8').trim():''});
}
// pdf.js (Apache-2.0) is not bundled: its two prebuilt ES modules are copied as-is and loaded on
// the first PDF preview, from the same origin.
const PDFJS=join(here,'node_modules/pdfjs-dist');
const pdfPkg=JSON.parse(readFileSync(join(PDFJS,'package.json'),'utf8'));
if(pdfPkg.license!=='Apache-2.0')throw Error('pdfjs-dist licence changed: '+pdfPkg.license);
files['pdfjs/pdf.min.mjs']=readFileSync(join(PDFJS,'build/pdf.min.mjs'));
files['pdfjs/pdf.worker.min.mjs']=readFileSync(join(PDFJS,'build/pdf.worker.min.mjs'));
files['pdfjs/LICENSE.txt']='pdfjs-dist@'+pdfPkg.version+' (Apache-2.0)\n\n'+readFileSync(join(PDFJS,'LICENSE'),'utf8');
const allowed=new Set(['MIT']);
const bad=[...pkgs].filter(([,p])=>!allowed.has(p.license));
if(bad.length)throw Error('Unexpected licence: '+bad.map(([n,p])=>n+' '+p.license).join(', '));
files[NAME+'.LICENSES.txt']='Third-party software bundled in '+NAME+'.js / .css\n\n'+
  [...pkgs].sort(([a],[b])=>a.localeCompare(b)).map(([n,p])=>'== '+n+'@'+p.version+' ('+p.license+')\n'+(p.text||'(licence text not shipped in the package; '+p.license+' per package.json)')).join('\n\n')+'\n';

let drift=0;
for(const [name,text] of Object.entries(files)){
  const path=join(out,name),bytes=Buffer.isBuffer(text)?text:Buffer.from(text,'utf8'),sha=createHash('sha256').update(bytes).digest('hex');
  if(check){
    const cur=existsSync(path)?readFileSync(path):null;
    if(!cur||!cur.equals(bytes)){drift++;console.error('DIFFERS',name);}else console.log('OK',name,sha.slice(0,12));
  }else{mkdirSync(dirname(path),{recursive:true});writeFileSync(path,bytes);console.log('wrote',name,bytes.length,'bytes sha256',sha);}
}
if(drift)process.exit(1);

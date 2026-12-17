// Text extraction for search and for honest "text" previews of Office documents.
// Works on an in-memory buffer that the caller discards afterwards: nothing is written to disk.
import { readZipDirectory, readZipEntry } from './zip.mjs';

export const TEXT_EXT = new Set(['txt', 'md', 'markdown', 'csv', 'tsv', 'json', 'log']);
export const OFFICE_EXT = new Set(['docx', 'pptx', 'xlsx', 'odt', 'odp', 'ods']);
export const PDF_EXT = new Set(['pdf']);
export const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'svg', 'bmp']);
export const EXTRACTABLE = new Set([...TEXT_EXT, ...OFFICE_EXT, ...PDF_EXT]);
export const MAX_TEXT = 300_000;

export const extOf = name => {
  const m = /\.([A-Za-z0-9]{1,10})$/.exec(String(name || ''));
  return m ? m[1].toLowerCase() : '';
};

/** What a viewer can do with this format (never claims more than is implemented). */
export function previewKind(ext) {
  ext = String(ext || '').toLowerCase();
  if (PDF_EXT.has(ext)) return 'pdf';
  if (IMAGE_EXT.has(ext)) return 'image';
  if (ext === 'md' || ext === 'markdown') return 'markdown';
  if (TEXT_EXT.has(ext)) return 'text';
  if (OFFICE_EXT.has(ext)) return 'office';
  return 'none';
}

export function decodeText(buf) {
  let s = buf.toString('utf8');
  if (s.charCodeAt(0) === 0xfeff) s = s.slice(1);
  // Not valid UTF-8: Windows text files from WFG are often Latin-1.
  if (s.includes('�')) s = buf.toString('latin1');
  return s;
}

const ENT = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
const unescapeXml = s => s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e) => {
  if (e[0] === '#') {
    const n = e[1] === 'x' || e[1] === 'X' ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
    return Number.isFinite(n) && n > 0 && n < 0x110000 ? String.fromCodePoint(n) : '';
  }
  return ENT[e.toLowerCase()] ?? m;
});
/** Paragraph texts: `para` is the paragraph element, `run` the text element (namespaced names). */
function paragraphs(xml, para, run) {
  const out = [];
  const pr = new RegExp(`<${para}[\\s>][\\s\\S]*?</${para}>|<${para}/>`, 'g');
  const rr = new RegExp(`<${run}(?:\\s[^>]*)?>([\\s\\S]*?)</${run}>|<(?:w:tab|w:br|a:br|text:tab|text:line-break)\\b[^>]*/>`, 'g');
  for (const p of xml.match(pr) || []) {
    let t = '';
    for (const m of p.matchAll(rr)) t += m[1] !== undefined ? unescapeXml(m[1].replace(/<[^>]+>/g, '')) : ' ';
    t = t.replace(/[ \t ]+/g, ' ').trim();
    if (t) out.push(t);
  }
  return out;
}
const numbered = (entries, re) => [...entries.keys()].map(n => [n, re.exec(n)]).filter(([, m]) => m)
  .sort((a, b) => Number(a[1][1]) - Number(b[1][1])).map(([n]) => n);

/** Structured, text-only view of an Office document. */
export function officeOutline(buf, ext, { maxRows = 60, maxCols = 20, maxSheets = 6 } = {}) {
  const dir = readZipDirectory(buf);
  const xml = name => { const b = readZipEntry(buf, dir.get(name)); return b ? b.toString('utf8') : ''; };
  if (ext === 'docx') return { kind: 'document', paragraphs: paragraphs(xml('word/document.xml'), 'w:p', 'w:t') };
  if (ext === 'pptx') return {
    kind: 'slides',
    slides: numbered(dir, /^ppt\/slides\/slide(\d+)\.xml$/).map((n, i) => ({ number: i + 1, paragraphs: paragraphs(xml(n), 'a:p', 'a:t') }))
  };
  if (ext === 'xlsx') {
    const shared = (xml('xl/sharedStrings.xml').match(/<si>[\s\S]*?<\/si>/g) || [])
      .map(si => unescapeXml([...si.matchAll(/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g)].map(m => m[1]).join('')));
    const names = [...xml('xl/workbook.xml').matchAll(/<sheet\b[^>]*\bname="([^"]*)"/g)].map(m => unescapeXml(m[1]));
    const sheets = numbered(dir, /^xl\/worksheets\/sheet(\d+)\.xml$/).slice(0, maxSheets).map((n, i) => {
      const rows = [];
      for (const r of (xml(n).match(/<row\b[\s\S]*?<\/row>/g) || []).slice(0, maxRows)) {
        const row = [];
        for (const c of r.match(/<c\b[^>]*?(?:\/>|>[\s\S]*?<\/c>)/g) || []) {
          const ref = /\br="([A-Z]+)\d+"/.exec(c)?.[1] || '';
          const col = ref ? [...ref].reduce((a, ch) => a * 26 + ch.charCodeAt(0) - 64, 0) - 1 : row.length;
          if (col >= maxCols) continue;
          const type = /\bt="([^"]+)"/.exec(c)?.[1];
          const v = /<v>([\s\S]*?)<\/v>/.exec(c)?.[1];
          let val = type === 's' ? shared[Number(v)] ?? '' : type === 'inlineStr'
            ? unescapeXml((/<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/.exec(c) || [])[1] || '') : unescapeXml(v ?? '');
          row[col] = val;
        }
        rows.push(Array.from(row, v => v ?? ''));
      }
      return { name: names[i] || `Feuille ${i + 1}`, rows };
    });
    return { kind: 'sheets', sheets };
  }
  if (ext === 'odt' || ext === 'odp' || ext === 'ods') {
    // Headings and paragraphs in document order; inline spans are flattened first.
    const c = xml('content.xml').replace(/<text:span\b[^>]*>|<\/text:span>/g, '').replace(/<text:h\b/g, '<text:p').replace(/<\/text:h>/g, '</text:p>');
    const out = [];
    for (const m of c.matchAll(/<text:p\b[^>]*>([\s\S]*?)<\/text:p>/g)) {
      const t = unescapeXml(m[1].replace(/<text:(?:tab|line-break|s)\b[^>]*\/>/g, ' ').replace(/<[^>]+>/g, '')).replace(/\s+/g, ' ').trim();
      if (t) out.push(t);
    }
    return { kind: 'document', paragraphs: out };
  }
  throw new Error('Format Office non pris en charge');
}

export function outlineText(o) {
  if (o.kind === 'document') return o.paragraphs.join('\n');
  if (o.kind === 'slides') return o.slides.map(s => s.paragraphs.join('\n')).join('\n\n');
  if (o.kind === 'sheets') return o.sheets.map(s => s.name + '\n' + s.rows.map(r => r.join('\t')).join('\n')).join('\n\n');
  return '';
}

let pdfjs = null;
async function loadPdfjs() {
  if (pdfjs) return pdfjs;
  try { pdfjs = await import('pdfjs-dist/legacy/build/pdf.mjs'); }
  catch { throw new Error('pdfjs-dist absent : extraction PDF indisponible'); }
  return pdfjs;
}
export async function pdfText(buf, { maxPages = 300 } = {}) {
  const lib = await loadPdfjs();
  const doc = await lib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false, disableFontFace: true,
    useSystemFonts: false, verbosity: 0 }).promise;
  try {
    const parts = [];
    const n = Math.min(doc.numPages, maxPages);
    for (let i = 1; i <= n; i++) {
      const page = await doc.getPage(i);
      const tc = await page.getTextContent();
      parts.push(tc.items.map(it => it.str + (it.hasEOL ? '\n' : ' ')).join('').replace(/[ \t]+/g, ' ').trim());
      page.cleanup();
    }
    return { text: parts.join('\n\n'), pages: doc.numPages, truncated: doc.numPages > n };
  } finally { await doc.destroy(); }
}

/** Searchable text of a file, or a precise reason why it has none. */
export async function extractText(buf, ext) {
  ext = String(ext || '').toLowerCase();
  if (TEXT_EXT.has(ext)) return { text: decodeText(buf).slice(0, MAX_TEXT) };
  if (OFFICE_EXT.has(ext)) return { text: outlineText(officeOutline(buf, ext, { maxRows: 2000, maxCols: 50, maxSheets: 50 })).slice(0, MAX_TEXT) };
  if (PDF_EXT.has(ext)) {
    const r = await pdfText(buf);
    return { text: r.text.slice(0, MAX_TEXT), pages: r.pages, note: r.text.trim() ? '' : 'PDF sans texte (image numérisée) : contenu non indexable sans OCR' };
  }
  return { text: '', skipped: 'Format sans texte indexable' };
}

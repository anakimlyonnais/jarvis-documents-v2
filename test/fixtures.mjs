// Test fixtures built in memory: a stored ZIP writer (for DOCX/PPTX/XLSX), a minimal text PDF,
// and a fake Dropbox (official API + public shared-link download) over a mutable tree.
import { createHash } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';

const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
const crc32 = b => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 0xff] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };

export function zip(files, { deflate = true } = {}) {
  const locals = [], centrals = []; let off = 0;
  for (const [name, content] of Object.entries(files)) {
    const raw = Buffer.from(content), data = deflate ? deflateRawSync(raw) : raw, nm = Buffer.from(name);
    const h = Buffer.alloc(30); h.writeUInt32LE(0x04034b50, 0); h.writeUInt16LE(20, 4); h.writeUInt16LE(0x800, 6); h.writeUInt16LE(deflate ? 8 : 0, 8);
    h.writeUInt32LE(crc32(raw), 14); h.writeUInt32LE(data.length, 18); h.writeUInt32LE(raw.length, 22); h.writeUInt16LE(nm.length, 26);
    const c = Buffer.alloc(46); c.writeUInt32LE(0x02014b50, 0); c.writeUInt16LE(20, 4); c.writeUInt16LE(20, 6); c.writeUInt16LE(0x800, 8); c.writeUInt16LE(deflate ? 8 : 0, 10);
    c.writeUInt32LE(crc32(raw), 16); c.writeUInt32LE(data.length, 20); c.writeUInt32LE(raw.length, 24); c.writeUInt16LE(nm.length, 28); c.writeUInt32LE(off, 42);
    locals.push(h, nm, data); centrals.push(c, nm); off += 30 + nm.length + data.length;
  }
  const cd = Buffer.concat(centrals), e = Buffer.alloc(22);
  e.writeUInt32LE(0x06054b50, 0); e.writeUInt16LE(centrals.length / 2, 8); e.writeUInt16LE(centrals.length / 2, 10); e.writeUInt32LE(cd.length, 12); e.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cd, e]);
}
const esc = s => s.replace(/&/g, '&amp;').replace(/</g, '&lt;');
export const docx = paras => zip({ '[Content_Types].xml': '<Types/>', 'word/document.xml':
  `<w:document xmlns:w="w"><w:body>${paras.map(p => `<w:p><w:r><w:t>${esc(p)}</w:t></w:r></w:p>`).join('')}</w:body></w:document>` });
export const pptx = slides => zip(Object.fromEntries(slides.map((t, i) => [`ppt/slides/slide${i + 1}.xml`, `<p:sld xmlns:a="a" xmlns:p="p"><a:p><a:r><a:t>${esc(t)}</a:t></a:r></a:p></p:sld>`])));
export const xlsx = cells => zip({ 'xl/workbook.xml': '<workbook><sheets><sheet name="Feuille1" sheetId="1" r:id="rId1"/></sheets></workbook>',
  'xl/sharedStrings.xml': `<sst>${cells.map(c => `<si><t>${esc(c)}</t></si>`).join('')}</sst>`,
  'xl/worksheets/sheet1.xml': `<worksheet><sheetData><row r="1">${cells.map((_, i) => `<c r="${String.fromCharCode(65 + i)}1" t="s"><v>${i}</v></c>`).join('')}</row></sheetData></worksheet>` });

export function pdf(text) {
  const objs = ['<< /Type /Catalog /Pages 2 0 R >>', '<< /Type /Pages /Kids [3 0 R] /Count 1 >>',
    '<< /Type /Page /Parent 2 0 R /MediaBox [0 0 300 144] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> >> >>', null,
    '<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>'];
  const stream = `BT /F1 12 Tf 10 100 Td (${text.replace(/[()\\]/g, m => '\\' + m)}) Tj ET`;
  objs[3] = `<< /Length ${Buffer.byteLength(stream, 'latin1')} >>\nstream\n${stream}\nendstream`;
  let out = '%PDF-1.4\n'; const offs = [];
  objs.forEach((o, i) => { offs.push(Buffer.byteLength(out, 'latin1')); out += `${i + 1} 0 obj\n${o}\nendobj\n`; });
  const x = Buffer.byteLength(out, 'latin1');
  out += `xref\n0 ${objs.length + 1}\n0000000000 65535 f \n${offs.map(o => String(o).padStart(10, '0') + ' 00000 n \n').join('')}`;
  out += `trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${x}\n%%EOF\n`;
  return Buffer.from(out, 'latin1');
}

export const LINK = 'https://www.dropbox.com/scl/fo/abc123def/AAAtoken?rlkey=k1k2k3&dl=0';
export const fileLink = p => `https://www.dropbox.com/scl/fo/abc123def/${encodeURIComponent(p)}?rlkey=k1k2k3&dl=0`;

/** Fake Dropbox. tree: Map path -> {type, data?, rev?}. Records every request. */
export function fakeDropbox(tree, { token = 'tok', pageSize = 2, rate = {}, failList = new Set(), noHead = false } = {}) {
  const calls = [], cursors = new Map(); let n = 0;
  const meta = (p, v) => {
    const name = p.split('/').pop();
    if (v.type === 'folder') return { '.tag': 'folder', name, id: 'id:' + p };
    const h = createHash('sha256').update(v.data).digest('hex');
    return { '.tag': 'file', name, size: v.data.length, server_modified: v.modified || '2026-12-01T10:00:00Z', rev: v.rev || h.slice(0, 9), content_hash: h };
  };
  const json = (status, body, headers = {}) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json', ...headers } });
  const fetch = async (url, init = {}) => {
    url = String(url); calls.push({ url, method: init.method || 'GET', body: init.body, headers: init.headers });
    for (const [k, v] of Object.entries(rate)) if (url.includes(k) && v.count > 0) { v.count--; return json(429, { error_summary: 'too_many_requests/' }, { 'retry-after': '0' }); }
    if (url.startsWith('https://api.dropboxapi.com/2/') || url.startsWith('https://content.dropboxapi.com/2/')) {
      if (init.headers?.Authorization !== 'Bearer ' + token) return json(401, { error_summary: 'invalid_access_token/' });
      if (url.endsWith('/files/list_folder') || url.endsWith('/files/list_folder/continue')) {
        const b = JSON.parse(init.body);
        let st;
        if (b.cursor) st = cursors.get(b.cursor);
        else {
          if (b.shared_link?.url !== LINK.replace('dl=0', 'dl=0')) return json(409, { error_summary: 'shared_link_not_found/' });
          const folder = b.path ? b.path.slice(1) : '';
          if (failList.has(folder)) return json(409, { error_summary: 'path/not_found/..' });
          if (folder && tree.get(folder)?.type !== 'folder') return json(409, { error_summary: 'path/not_found/' });
          const kids = [...tree].filter(([p]) => p.split('/').slice(0, -1).join('/') === folder).map(([p, v]) => meta(p, v));
          st = { kids, i: 0 };
        }
        const page = st.kids.slice(st.i, st.i + pageSize); st.i += pageSize;
        const c = 'c' + (++n); cursors.set(c, st);
        return json(200, { entries: page, cursor: c, has_more: st.i < st.kids.length });
      }
      if (url.endsWith('/sharing/get_shared_link_file')) {
        const a = JSON.parse(init.headers['Dropbox-API-Arg']);
        const v = tree.get(a.path.slice(1));
        if (!v || v.type !== 'file') return json(409, { error_summary: 'shared_link_file_error/not_found/' });
        return new Response(v.data, { status: 200, headers: { 'content-length': String(v.data.length) } });
      }
      return json(400, { error_summary: 'unknown' });
    }
    // Public shared-link download: www.dropbox.com/... ?dl=1 -> 302 -> dl.dropboxusercontent.com/<path>
    const u = new URL(url);
    if (u.hostname === 'www.dropbox.com' && u.searchParams.get('dl') === '1') {
      const p = decodeURIComponent(u.pathname.split('/').slice(4).join('/'));
      return new Response(null, { status: 302, headers: { location: 'https://uc123.dl.dropboxusercontent.com/f/' + encodeURIComponent(p) } });
    }
    if (u.hostname.endsWith('.dl.dropboxusercontent.com')) {
      const p = decodeURIComponent(u.pathname.slice(3));
      const v = tree.get(p);
      if (!v || v.type !== 'file') return new Response('<html>gone</html>', { status: 404, headers: { 'content-type': 'text/html' } });
      if (noHead && init.method === 'HEAD') return new Response(null, { status: 405 });
      const etag = '"' + createHash('md5').update(v.data).digest('hex') + '"';
      if (init.headers?.Range === 'bytes=0-0') return new Response(v.data.subarray(0, 1), { status: 206, headers: { 'content-type': 'application/binary', etag, 'content-range': `bytes 0-0/${v.data.length}` } });
      return new Response(init.method === 'HEAD' ? null : v.data, { status: 200, headers: { 'content-type': 'application/binary', etag, 'content-length': String(v.data.length) } });
    }
    return new Response('blocked', { status: 599 });
  };
  return { fetch, calls };
}

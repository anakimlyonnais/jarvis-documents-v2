// Minimal, defensive ZIP reader for Office Open XML / OpenDocument files (read-only, in memory).
// Only "stored" and "deflate" entries; sizes are bounded to resist zip bombs.
import { inflateRawSync } from 'node:zlib';

const EOCD = 0x06054b50, CEN = 0x02014b50, LOC = 0x04034b50;

export class ZipError extends Error {}

/** Returns Map<name, {method, compressedSize, size, offset}> from the central directory. */
export function readZipDirectory(buf, { maxEntries = 5000 } = {}) {
  if (!Buffer.isBuffer(buf) || buf.length < 22) throw new ZipError('Archive trop courte');
  const min = Math.max(0, buf.length - 22 - 0xffff);
  let eocd = -1;
  for (let i = buf.length - 22; i >= min; i--) if (buf.readUInt32LE(i) === EOCD) { eocd = i; break; }
  if (eocd < 0) throw new ZipError('Fin d’archive introuvable');
  const count = buf.readUInt16LE(eocd + 10), cdSize = buf.readUInt32LE(eocd + 12), cdOffset = buf.readUInt32LE(eocd + 16);
  if (count > maxEntries) throw new ZipError('Trop d’entrées');
  if (cdOffset + cdSize > buf.length) throw new ZipError('Répertoire central invalide');
  const entries = new Map();
  let p = cdOffset;
  for (let n = 0; n < count; n++) {
    if (p + 46 > buf.length || buf.readUInt32LE(p) !== CEN) throw new ZipError('Entrée centrale invalide');
    const method = buf.readUInt16LE(p + 10), compressedSize = buf.readUInt32LE(p + 20), size = buf.readUInt32LE(p + 24);
    const nameLen = buf.readUInt16LE(p + 28), extraLen = buf.readUInt16LE(p + 30), commentLen = buf.readUInt16LE(p + 32);
    const offset = buf.readUInt32LE(p + 42);
    const name = buf.subarray(p + 46, p + 46 + nameLen).toString('utf8');
    entries.set(name, { method, compressedSize, size, offset });
    p += 46 + nameLen + extraLen + commentLen;
  }
  return entries;
}

export function readZipEntry(buf, entry, { maxSize = 20 * 1024 * 1024 } = {}) {
  if (!entry) return null;
  if (entry.size > maxSize) throw new ZipError('Entrée trop volumineuse');
  const p = entry.offset;
  if (p + 30 > buf.length || buf.readUInt32LE(p) !== LOC) throw new ZipError('En-tête local invalide');
  const start = p + 30 + buf.readUInt16LE(p + 26) + buf.readUInt16LE(p + 28);
  const data = buf.subarray(start, start + entry.compressedSize);
  if (entry.method === 0) return Buffer.from(data);
  if (entry.method === 8) {
    const out = inflateRawSync(data, { maxOutputLength: maxSize });
    if (out.length > maxSize) throw new ZipError('Entrée trop volumineuse');
    return out;
  }
  throw new ZipError('Compression non prise en charge');
}

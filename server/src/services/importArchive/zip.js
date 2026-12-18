// The ZIP of pictures and documents that goes with an import workbook. An
// upload is untrusted: the whole archive is refused when it is unsafe (a path
// that climbs out, a link, encryption, a bomb), and a single file is marked
// unusable when it is only wrong (type, size, damage). Entry names are never
// used as paths on disk: every extracted file gets a name chosen here.
const crypto = require('crypto');
const fs = require('fs/promises');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const { HttpError } = require('../../utils/helpers');
const { detectType } = require('../../utils/fileSignature');
const { crc32 } = require('../../utils/xlsx');

const MB = 1024 * 1024;
const env = (name, fallback) => Number(process.env[name]) || fallback;
/** Read on each use, so a deployment (or a test) can change them. */
const limits = () => ({
  zipBytes: env('BULK_ZIP_MAX_MB', 100) * MB,
  totalBytes: env('BULK_ZIP_MAX_EXTRACTED_MB', 300) * MB,
  files: env('BULK_ZIP_MAX_FILES', 2000),
  ratio: env('BULK_ZIP_MAX_RATIO', 200),
  imageBytes: 5 * MB, // the same caps as the single-file uploads
  documentBytes: 8 * MB,
});

const TYPES = {
  jpg: 'image/jpeg', jpeg: 'image/jpeg', png: 'image/png', webp: 'image/webp', gif: 'image/gif', avif: 'image/avif', pdf: 'application/pdf',
};
// what operating systems add to an archive on their own
const JUNK = /(^|\/)(__MACOSX(\/|$)|\.[^/]*$|thumbs\.db$|desktop\.ini$)/i;

const bad = (message, status = 400) => new HttpError(status, message);
const BROKEN = 'This ZIP file is damaged or is not a ZIP archive. Create it again and upload it.';
const unsafe = (why) => bad(`The ZIP was refused: ${why}.`);

async function readAt(handle, position, length) {
  const buffer = Buffer.alloc(length);
  const { bytesRead } = await handle.read(buffer, 0, length, position);
  if (bytesRead !== length) throw bad(BROKEN);
  return buffer;
}

/** The central directory, checked. Nothing is unpacked here. */
async function directory(handle, size, max) {
  if (size < 22) throw bad(BROKEN);
  const signature = (await readAt(handle, 0, 4)).readUInt32LE(0);
  if (signature !== 0x04034b50 && signature !== 0x06054b50) throw bad(BROKEN);
  const tail = await readAt(handle, Math.max(0, size - 65557), Math.min(size, 65557));
  let end = -1;
  for (let i = tail.length - 22; i >= 0; i -= 1) if (tail.readUInt32LE(i) === 0x06054b50) { end = i; break; }
  if (end < 0) throw bad(BROKEN);
  const count = tail.readUInt16LE(end + 10);
  const length = tail.readUInt32LE(end + 12);
  const start = tail.readUInt32LE(end + 16);
  if (count === 0xffff || start === 0xffffffff) throw bad('ZIP64 archives are not supported. Split the files into a smaller ZIP.');
  if (count > max.files * 2) throw bad(`The ZIP holds more than ${max.files} files.`, 413);
  if (start + length > size || length > count * 1200) throw bad(BROKEN);

  const table = await readAt(handle, start, length);
  const entries = [];
  let at = 0;
  for (let n = 0; n < count; n += 1) {
    if (at + 46 > table.length || table.readUInt32LE(at) !== 0x02014b50) throw bad(BROKEN);
    const nameLength = table.readUInt16LE(at + 28);
    const next = at + 46 + nameLength + table.readUInt16LE(at + 30) + table.readUInt16LE(at + 32);
    if (next > table.length) throw bad(BROKEN);
    entries.push({
      flags: table.readUInt16LE(at + 8), method: table.readUInt16LE(at + 10), crc: table.readUInt32LE(at + 16),
      packed: table.readUInt32LE(at + 20), size: table.readUInt32LE(at + 24), mode: table.readUInt32LE(at + 38) >>> 16,
      offset: table.readUInt32LE(at + 42), name: table.toString('utf8', at + 46, at + 46 + nameLength),
    });
    at = next;
  }

  // two entries sharing bytes is how a small file unpacks into an enormous one
  let free = 0;
  for (const e of [...entries].sort((a, b) => a.offset - b.offset)) {
    if (e.offset < free) throw unsafe('its entries overlap');
    free = e.offset + 30 + e.packed;
    if (free > start) throw bad(BROKEN);
  }
  return entries;
}

/** "a\\b" → "a/b", refused when it could point outside the folder it is unpacked into. */
function safeName(raw) {
  const name = raw.replace(/\\/g, '/').normalize('NFC');
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f]/.test(name)) throw unsafe('a file name holds control characters');
  if (name.startsWith('/') || /^[a-z]:/i.test(name) || name.split('/').includes('..')) {
    throw unsafe(`"${name.slice(0, 80)}" points outside the archive`);
  }
  if (name.length > 400) throw unsafe('a file path is too long');
  return name.split('/').filter((part) => part && part !== '.').join('/') + (name.endsWith('/') ? '/' : '');
}

async function unpack(handle, e, size) {
  const head = await readAt(handle, e.offset, 30);
  if (head.readUInt32LE(0) !== 0x04034b50) throw bad(BROKEN);
  const data = await readAt(handle, e.offset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28), e.packed);
  if (e.method === 0) return data;
  try {
    // never more than the archive said, whatever the compressed bytes try to produce
    return zlib.inflateRawSync(data, { maxOutputLength: Math.max(1, size) });
  } catch (err) {
    if (err.code === 'ERR_BUFFER_TOO_LARGE') throw unsafe('a file unpacks to more than the archive declares');
    return null;
  }
}

/**
 * Checks and extracts the archive at `file` into its own temporary directory.
 * → { files: [{ path, folder, size, type, problem, disk }], dispose() }
 * `folder` is 'media' or 'documents' (or null); `problem` is why a file cannot
 * be used.
 */
async function openArchive(file) {
  const max = limits();
  const { size } = await fs.stat(file);
  if (size > max.zipBytes) throw bad(`The ZIP is larger than ${max.zipBytes / MB} MB. Split it and import in parts.`, 413);
  const handle = await fs.open(file, 'r');
  let dir;
  const dispose = async () => { if (dir) await fs.rm(dir, { recursive: true, force: true }).catch(() => {}); };
  try {
    const entries = [];
    let total = 0;
    for (const e of await directory(handle, size, max)) {
      const kind = e.mode & 0o170000;
      if (kind && kind !== 0o100000 && kind !== 0o040000) throw unsafe('it holds a symbolic link or a special file');
      if (e.flags & 1) throw bad('Password protected ZIP files cannot be imported.');
      const name = safeName(e.name);
      if (!name || name.endsWith('/') || JUNK.test(name)) continue;
      total += e.size;
      if (total > max.totalBytes) throw bad(`The ZIP unpacks to more than ${max.totalBytes / MB} MB. Split it and import in parts.`, 413);
      if (e.size > MB && e.size / Math.max(1, e.packed) > max.ratio) throw unsafe('a file is compressed far beyond what pictures or documents allow');
      entries.push({ ...e, path: name });
    }
    if (entries.length > max.files) throw bad(`The ZIP holds more than ${max.files} files.`, 413);

    // "RNI_Bulk_Import/media/…" is the same as "media/…"
    const roots = new Set(entries.map((e) => (e.path.includes('/') ? e.path.split('/')[0] : '')));
    const [root] = roots;
    const strip = roots.size === 1 && root && !/^(media|documents)$/i.test(root) ? root.length + 1 : 0;

    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'rni-zip-'));
    const files = [];
    const seen = new Map();
    for (const [n, e] of entries.entries()) {
      const where = e.path.slice(strip);
      const parts = where.split('/');
      const first = parts.length > 1 ? parts[0].toLowerCase() : '';
      const item = { path: where, folder: first === 'media' || first === 'documents' ? first : null, size: e.size, type: null, problem: null, disk: null };
      files.push(item);

      const twin = seen.get(where.toLowerCase());
      if (twin) { twin.problem = item.problem = 'This path appears more than once in the ZIP'; continue; }
      seen.set(where.toLowerCase(), item);

      const expected = TYPES[path.extname(where).slice(1).toLowerCase()];
      const cap = expected === 'application/pdf' || item.folder === 'documents' ? max.documentBytes : max.imageBytes;
      if (!expected) { item.problem = 'Unsupported file type. Use JPG, PNG, WEBP or PDF'; continue; }
      if (e.method !== 0 && e.method !== 8) { item.problem = 'Compressed in a way that is not supported'; continue; }
      if (e.size > cap) { item.problem = `Larger than ${cap / MB} MB`; continue; }
      const data = await unpack(handle, e, e.size);
      if (!data || data.length !== e.size || crc32(data) !== e.crc) { item.problem = 'The file is damaged inside the ZIP'; continue; }
      // the bytes decide; a JPEG named .png is still a picture, a page named .jpg is not
      const real = detectType(data);
      if (!real || (real === 'application/pdf') !== (expected === 'application/pdf')) {
        item.problem = 'The content of the file does not match its extension';
        continue;
      }
      item.type = real;
      item.disk = path.join(dir, `${n}-${crypto.randomBytes(8).toString('hex')}`);
      await fs.writeFile(item.disk, data, { flag: 'wx' });
    }
    return { files, dispose };
  } catch (e) {
    await dispose();
    throw e.status ? e : bad(BROKEN);
  } finally {
    await handle.close();
  }
}

module.exports = { openArchive, limits };

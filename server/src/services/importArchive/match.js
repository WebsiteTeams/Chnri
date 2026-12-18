// Matches the file names written in an import file against what its ZIP holds.
// Shared by the property and bank auction imports; it knows nothing of either.
const IMAGE_TYPES = ['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/avif'];

const norm = (v) => String(v ?? '').normalize('NFC').replace(/\\/g, '/').trim().replace(/^(\.\/|\/)+/, '').toLowerCase();
const baseName = (p) => p.slice(p.lastIndexOf('/') + 1);

/** A reference as written must be a plain name or a relative path. */
function referenceProblem(value) {
  const v = String(value ?? '').trim().replace(/\\/g, '/');
  if (!v || v.length > 200) return 'Give a file name of at most 200 characters';
  if (/:|^\/|(^|\/)\.\.(\/|$)/.test(v)) return 'Give a file name or a path inside the ZIP, such as front.jpg or SKY-01/front.jpg';
  return '';
}

/**
 * `manifest`: the files of openArchive(). `recordKeys`: every property or
 * auction key in the import file, to spot a file sitting in another's folder.
 */
function matcher(manifest, recordKeys = []) {
  const byPath = new Map();
  const byName = new Map();
  for (const f of manifest) {
    const p = norm(f.path);
    byPath.set(p, f);
    const name = baseName(p);
    if (!byName.has(name)) byName.set(name, []);
    if (!byName.get(name).includes(p)) byName.get(name).push(p);
  }
  const keys = new Set(recordKeys.map(norm).filter(Boolean));
  const used = new Set();
  let missing = 0;

  /** → { file } or { error }. `folder` is 'media' or 'documents'. */
  function resolve(folder, reference, key, allowed = IMAGE_TYPES) {
    const wanted = norm(reference);
    const own = norm(key);
    let hit;
    if (wanted.startsWith('media/') || wanted.startsWith('documents/')) hit = wanted;
    else if (wanted.includes('/')) hit = `${folder}/${wanted}`;
    else {
      const found = (byName.get(wanted) || []).filter((p) => p.startsWith(`${folder}/`));
      const mine = found.filter((p) => p.split('/').slice(1, -1).includes(own));
      const pick = mine.length ? mine : found;
      if (pick.length > 1) {
        for (const p of pick) used.add(p);
        return { error: `"${reference}" matches ${pick.length} files (${pick.slice(0, 3).join(', ')}). Write its path, or rename one` };
      }
      [hit] = pick;
    }
    const file = hit && byPath.get(hit);
    if (!file) {
      const elsewhere = (byName.get(baseName(wanted)) || [])[0];
      if (elsewhere && !elsewhere.startsWith(`${folder}/`)) {
        used.add(elsewhere);
        return { error: `"${reference}" is in the wrong place (${byPath.get(elsewhere).path}). Put it inside the ${folder}/ folder` };
      }
      missing += 1;
      return { error: `"${reference}" was not found in the ZIP`, missing: true };
    }
    used.add(hit);
    if (!hit.startsWith(`${folder}/`)) return { error: `"${reference}" must be inside the ${folder}/ folder` };
    const parts = hit.split('/').slice(1, -1);
    const other = parts.find((p) => p !== own && keys.has(p));
    if (other && !parts.includes(own)) return { error: `"${reference}" sits in the folder of "${other}", not of "${key}"` };
    if (file.problem) return { error: `"${reference}": ${file.problem}` };
    if (!allowed.includes(file.type)) return { error: `"${reference}" is not a file type accepted here` };
    return { file };
  }

  /** The counts and lists shown before an import is confirmed. */
  function stats() {
    const unused = manifest.filter((f) => !used.has(norm(f.path)));
    const names = [...byName].filter(([, paths]) => paths.length > 1).map(([name]) => name);
    const repeated = manifest.filter((f) => /more than once/.test(f.problem || '')).map((f) => baseName(norm(f.path)));
    const good = (folder) => manifest.filter((f) => f.folder === folder && !f.problem).length;
    return {
      total_files: manifest.length,
      valid_media: good('media'),
      valid_documents: good('documents'),
      invalid_files: manifest.filter((f) => f.problem).length,
      duplicate_filenames: new Set([...names, ...repeated]).size,
      missing_references: missing,
      unreferenced_files: unused.length,
      unreferenced: unused.slice(0, 200).map((f) => f.path),
      invalid: manifest.filter((f) => f.problem).slice(0, 200).map((f) => ({ path: f.path, problem: f.problem })),
      duplicates: [...new Set([...names, ...repeated])].slice(0, 200),
    };
  }

  return { resolve, stats };
}

module.exports = { matcher, referenceProblem, IMAGE_TYPES, norm, baseName };

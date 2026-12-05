// Copies files from the old on-disk folders into the database, and reports any
// the database refers to that exist in neither place.
//
//   npm run files:migrate                 report only, writes nothing
//   npm run files:migrate -- --apply      copy, then verify each copy
//   --uploads-dir <dir>  --documents-dir <dir>   read from copies of the folders
//
// It never deletes or edits a local file or a database record, and can be run
// again at any time: files already copied are only re-verified.
require('dotenv').config();
// inspecting a database must not create or alter indexes on it
require('mongoose').set('autoIndex', false);
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { connect, disconnect, mongoose } = require('../config/db');
const store = require('../utils/fileStore');
const { detectType } = require('../utils/fileSignature');

const arg = (name, fallback) => {
  const i = process.argv.indexOf(`--${name}`);
  return i > -1 && process.argv[i + 1] ? path.resolve(process.argv[i + 1]) : fallback;
};
const APPLY = process.argv.includes('--apply');
const UPLOADS = arg('uploads-dir', path.join(__dirname, '..', '..', 'uploads'));
const DOCUMENTS = arg('documents-dir', path.join(__dirname, '..', '..', 'secure-storage'));

const sha = (buf) => crypto.createHash('sha256').update(buf).digest('hex');
const filesIn = (dir) => (fs.existsSync(dir)
  ? fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile() && !e.name.startsWith('.')).map((e) => e.name)
  : []);

async function copyFolder(label, dir, bucket, typeOf) {
  const tally = { found: 0, copied: 0, alreadyStored: 0, toCopy: 0, skipped: 0, failed: 0 };
  for (const name of filesIn(dir)) {
    tally.found += 1;
    const bytes = fs.readFileSync(path.join(dir, name));
    const type = typeOf(name, bytes);
    if (!type) { tally.skipped += 1; console.log(`  - ${label}/${name}: not a recognised file, left alone`); continue; }
    try {
      const existing = await store.read(bucket, name);
      if (existing) {
        if (sha(existing) !== sha(bytes)) throw new Error('a different file is already stored under this name');
        tally.alreadyStored += 1;
        continue;
      }
      if (!APPLY) { tally.toCopy += 1; continue; }
      await store.put(bucket, name, bytes, type);
      const copy = await store.read(bucket, name);
      if (!copy || sha(copy) !== sha(bytes)) {
        await store.remove(bucket, name);
        throw new Error('the stored copy does not match the original');
      }
      tally.copied += 1;
    } catch (e) {
      tally.failed += 1;
      console.log(`  ✖ ${label}/${name}: ${e.message}`);
    }
  }
  console.log(`${label.padEnd(10)} ${dir}\n           ${JSON.stringify(tally)}`);
  return tally;
}

/** Every file name the database refers to that is stored nowhere. */
async function reportMissing() {
  const db = mongoose.connection.db;
  const missing = [];

  for (const collection of ['agentdocuments', 'builderdocuments', 'serviceproviderdocuments', 'projectdocuments']) {
    for (const d of await db.collection(collection).find({}, { projection: { fileKey: 1 } }).toArray()) {
      if (!d.fileKey) continue;
      if (fs.existsSync(path.join(DOCUMENTS, path.basename(d.fileKey)))) continue;
      if (await store.find(store.PRIVATE_DOCUMENTS, d.fileKey)) continue;
      missing.push(`${collection} ${d._id}: document ${d.fileKey}`);
    }
  }

  // image addresses can sit in many fields, so look through whole records
  const places = ['properties', 'propertyimages', 'projects', 'projectimages', 'serviceofferings', 'users',
    'agentprofiles', 'plotmaps', 'plotmapunits', 'publishedmaps', 'microsites', 'micrositesections'];
  const checked = new Map();
  for (const collection of places) {
    for (const record of await db.collection(collection).find({}).toArray()) {
      for (const [, name] of JSON.stringify(record).matchAll(/\/uploads\/([\w.-]+)/g)) {
        if (!checked.has(name)) {
          checked.set(name, fs.existsSync(path.join(UPLOADS, name)) || !!(await store.find(store.PUBLIC_IMAGES, name)));
        }
        if (!checked.get(name)) missing.push(`${collection} ${record._id}: image ${name}`);
      }
    }
  }

  console.log(`\nReferred to by the database but stored nowhere: ${missing.length}`);
  missing.forEach((m) => console.log(`  ${m}`));
}

async function main() {
  await connect();
  console.log(`\n▶ file migration ${APPLY ? '(copying)' : '(report only — add --apply to copy)'} → database "${mongoose.connection.name}"\n`);
  const images = await copyFolder('images', UPLOADS, store.PUBLIC_IMAGES, (_n, bytes) => {
    const type = detectType(bytes);
    return type && type.startsWith('image/') ? type : null;
  });
  const documents = await copyFolder('documents', DOCUMENTS, store.PRIVATE_DOCUMENTS,
    (name) => (name.endsWith('.enc') ? 'application/octet-stream' : null));
  await reportMissing();
  if (images.failed || documents.failed) process.exitCode = 1;
}

main()
  .catch((e) => { console.error(`✖ ${e.message}`); process.exitCode = 1; })
  .finally(() => disconnect());

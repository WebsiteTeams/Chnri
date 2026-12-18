// Durable file storage in MongoDB (GridFS). The API server's own disk is
// wiped whenever the host redeploys it; the database is not.
//
// Two separate buckets, so a confidential file can never be reached through
// the public image route:
//   public_images      listing photos and map images, served at /uploads/<name>
//   private_documents  verification documents, already encrypted before they
//                      get here and only readable through authorised routes
const fs = require('fs');
const { Readable } = require('stream');
const { pipeline } = require('stream/promises');
const mongoose = require('mongoose');

const PUBLIC_IMAGES = 'public_images';
const PRIVATE_DOCUMENTS = 'private_documents';
// uploaded import workbooks and ZIPs, encrypted (services/importArchive)
const IMPORT_ARCHIVES = 'import_archives';

const bucket = (name) => new mongoose.mongo.GridFSBucket(mongoose.connection.db, { bucketName: name });

/** Stores a Buffer, or the file at a path, under `filename`. */
async function put(bucketName, filename, source, contentType) {
  const input = Buffer.isBuffer(source) ? Readable.from([source]) : fs.createReadStream(source);
  await pipeline(input, bucket(bucketName).openUploadStream(filename, { metadata: { contentType } }));
}

/** A stream that stores what is written to it, for files too large to hold in memory. */
const openUpload = (bucketName, filename) => bucket(bucketName).openUploadStream(filename);

/** The stored file's record, or null. */
async function find(bucketName, filename) {
  const [file] = await bucket(bucketName).find({ filename }).sort({ uploadDate: -1 }).limit(1).toArray();
  return file || null;
}

const openDownload = (bucketName, file, range) => bucket(bucketName).openDownloadStream(file._id, range);

/** The whole file, or null when it is not stored. */
async function read(bucketName, filename) {
  const file = await find(bucketName, filename);
  if (!file) return null;
  const chunks = [];
  for await (const chunk of openDownload(bucketName, file)) chunks.push(chunk);
  return Buffer.concat(chunks);
}

async function remove(bucketName, filename) {
  const files = await bucket(bucketName).find({ filename }).toArray();
  for (const f of files) await bucket(bucketName).delete(f._id);
}

module.exports = { PUBLIC_IMAGES, PRIVATE_DOCUMENTS, IMPORT_ARCHIVES, openUpload, put, find, openDownload, read, remove };

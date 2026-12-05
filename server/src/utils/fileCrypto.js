// Verification documents: encrypted with AES-256-GCM, then kept in the private
// GridFS bucket (utils/fileStore.js). Documents saved before that live in
// server/secure-storage/ and are still read from there.
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const store = require('./fileStore');
const { HttpError } = require('./helpers');

const LEGACY_DIR = path.join(__dirname, '..', '..', 'secure-storage');

function getKey() {
  const hex = process.env.DOCUMENT_ENCRYPTION_KEY;
  if (!hex || !/^[0-9a-fA-F]{64}$/.test(hex)) {
    throw new Error(
      'DOCUMENT_ENCRYPTION_KEY is missing or not 32 bytes (64 hex chars). ' +
      'Generate one with: node -e "console.log(require(\'crypto\').randomBytes(32).toString(\'hex\'))"'
    );
  }
  return Buffer.from(hex, 'hex');
}

/** Encrypts and stores a document. Returns { fileKey, iv, authTag }. */
async function saveDocument(buffer) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const encrypted = Buffer.concat([cipher.update(buffer), cipher.final()]);
  // random name: nothing the uploader typed is part of the key
  const fileKey = `${Date.now()}-${crypto.randomBytes(16).toString('hex')}.enc`;
  await store.put(store.PRIVATE_DOCUMENTS, fileKey, encrypted, 'application/octet-stream');
  return { fileKey, iv: iv.toString('hex'), authTag: cipher.getAuthTag().toString('hex') };
}

async function encryptedBytes(fileKey) {
  const stored = await store.read(store.PRIVATE_DOCUMENTS, fileKey);
  if (stored) return stored;
  const legacy = path.join(LEGACY_DIR, path.basename(fileKey));
  return fs.existsSync(legacy) ? fs.promises.readFile(legacy) : null;
}

/** The decrypted contents of a document record { fileKey, iv, authTag }. */
async function readDocument({ fileKey, iv, authTag }) {
  const encrypted = await encryptedBytes(fileKey);
  if (!encrypted) throw new HttpError(404, 'This file is no longer available on the server. Please upload it again.');
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(), Buffer.from(iv, 'hex'));
    decipher.setAuthTag(Buffer.from(authTag, 'hex'));
    return Buffer.concat([decipher.update(encrypted), decipher.final()]);
  } catch (e) {
    console.error(`[documents] could not decrypt ${fileKey}: ${e.message}`);
    throw new HttpError(500, 'This document could not be opened. Please contact support.');
  }
}

/** Answers a request with a document. Callers must have authorised it first. */
async function sendDocument(res, doc) {
  const buffer = await readDocument(doc);
  const name = String(doc.originalName || 'document').replace(/[^\w.\- ]/g, '_');
  res.setHeader('Content-Type', doc.mimeType || 'application/octet-stream');
  res.setHeader('Content-Disposition', `inline; filename="${name}"`);
  res.setHeader('Cache-Control', 'no-store');
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.send(buffer);
}

/** Last 4 characters visible, rest masked — for PAN/gov-ID numbers in list views. */
function maskValue(value) {
  if (!value) return null;
  const s = String(value);
  if (s.length <= 4) return '*'.repeat(s.length);
  return `${'*'.repeat(s.length - 4)}${s.slice(-4)}`;
}

/** A short private value (a home address), encrypted for storage in a record. */
function sealText(value) {
  const iv = crypto.randomBytes(12);
  const cipher = crypto.createCipheriv('aes-256-gcm', getKey(), iv);
  const data = Buffer.concat([cipher.update(String(value), 'utf8'), cipher.final()]);
  return { data: data.toString('base64'), iv: iv.toString('hex'), authTag: cipher.getAuthTag().toString('hex') };
}

/** The value back, or null when there is none or it cannot be decrypted. */
function openText(sealed) {
  if (!sealed?.data) return null;
  try {
    const decipher = crypto.createDecipheriv('aes-256-gcm', getKey(), Buffer.from(sealed.iv, 'hex'));
    decipher.setAuthTag(Buffer.from(sealed.authTag, 'hex'));
    return Buffer.concat([decipher.update(Buffer.from(sealed.data, 'base64')), decipher.final()]).toString('utf8');
  } catch (e) {
    console.error('[documents] could not decrypt a stored value:', e.message);
    return null;
  }
}

module.exports = { saveDocument, readDocument, sendDocument, sealText, openText, maskValue, LEGACY_DIR };

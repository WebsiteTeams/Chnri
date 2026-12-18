// What an import looks like to the person who uploaded it and to a reviewer.
const { STALE_AFTER } = require('./run');
const { detailsOf } = require('./template');
const fields = require('./fields');

const id = (v) => (v ? String(v) : null);
const stalled = (b) => b.status === 'processing' && Date.now() - new Date(b.heartbeatAt || b.confirmedAt || 0).getTime() > STALE_AFTER;

function batchView(b, extra = {}) {
  const t = b.totals || {};
  return {
    id: id(b._id), reference: b.reference, fileName: b.fileName, fileType: b.fileType, status: b.status, stalled: stalled(b),
    uploadedAt: b.createdAt, confirmedAt: b.confirmedAt || null, completedAt: b.completedAt || null,
    totals: { rows: t.rows || 0, valid: t.valid || 0, invalid: t.invalid || 0, duplicate: t.duplicate || 0, imported: t.imported || 0, failed: t.failed || 0 },
    progress: { done: b.processed || 0, of: b.toProcess || 0 },
    attempts: b.attempts || 0,
    fileSize: b.originals?.file?.size ?? null, zipName: b.originals?.zip?.name || null, zipSize: b.originals?.zip?.size ?? null,
    originalsKept: !!b.originals?.zip?.fileKey,
    zip: b.zip?.total_files !== undefined ? b.zip : null,
    refProblems: b.refProblems || [],
    validation: !b.totals?.invalid && !b.refProblems?.length ? 'passed' : b.totals?.valid || b.totals?.imported ? 'passed_with_errors' : 'failed',
    canRetry: ['partial', 'failed'].includes(b.status) || stalled(b),
    ...extra,
  };
}

/** One row, for the preview table and the batch report. */
const rowView = (r) => ({
  row: r.row, status: r.status, errors: [...(r.problems || []), ...(r.fileProblems || [])].map((e) => ({ field: e.field, message: e.message })),
  files: (r.files || []).map((f) => ({ kind: f.kind, name: f.name, path: f.path, size: f.size, order: f.order, cover: !!f.cover, docKind: f.docKind || null })),
  duplicate: r.duplicate ? { kind: r.duplicate.kind, row: r.duplicate.row ?? null, title: r.duplicate.title || null, listingId: id(r.duplicate.listing) } : null,
  values: r.values || {}, message: r.message || null, details: detailsOf(r), listingId: id(r.listing),
});

/** The rows a filter name selects. */
const FILTERS = { all: {}, valid: { status: { $in: ['valid', 'importing'] } }, invalid: { status: 'invalid' }, duplicate: { status: 'duplicate' }, imported: { status: 'imported' }, failed: { status: 'failed' } };

const mappingView = (b) => ({
  headers: b.headers, mapping: b.mapping || {}, missing: fields.missingRequired(b.mapping || {}),
});

module.exports = { batchView, rowView, FILTERS, mappingView };

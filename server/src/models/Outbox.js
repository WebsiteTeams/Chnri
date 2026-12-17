const mongoose = require('mongoose');

// Messages waiting to go out over email or WhatsApp.
//
// status: queued (pending) -> processing (claimed by one worker) -> sent
//                                         \-> retry (temporary failure, try again at nextAttemptAt)
//                                         \-> failed (gave up) | skipped (channel not configured)
// A row is only `sent` after the provider confirmed it. See services/notify.js.
const outboxSchema = new mongoose.Schema(
  {
    channel: { type: String, enum: ['email', 'whatsapp'], required: true },
    toAddress: { type: String, required: true, trim: true, maxlength: 200 },
    subject: { type: String, trim: true, maxlength: 240 },
    body: { type: String, required: true },
    template: { type: String, trim: true, maxlength: 60 },
    lead: { type: mongoose.Schema.Types.ObjectId, ref: 'Lead', index: true },
    property: { type: mongoose.Schema.Types.ObjectId, ref: 'Property', index: true },
    createdBy: { type: mongoose.Schema.Types.ObjectId, ref: 'User', index: true },
    status: { type: String, enum: ['queued', 'processing', 'retry', 'sent', 'failed', 'skipped'], default: 'queued' },
    error: { type: String, trim: true, maxlength: 300 },
    sentAt: { type: Date },
    // delivery bookkeeping (Phase 2)
    priority: { type: Number, default: 0 },          // higher goes first; manual messages use 10
    attempts: { type: Number, default: 0 },          // how many times a send was tried
    nextAttemptAt: { type: Date },                   // set while status is `retry`
    claimedBy: { type: String, maxlength: 60 },      // worker id while `processing`
    claimedAt: { type: Date },
    providerMessageId: { type: String, maxlength: 200 }, // the provider's receipt, kept as proof of delivery
    provider: { type: String, maxlength: 40 },
    // optional: the same key is never queued twice (e.g. one price drop = one message)
    dedupeKey: { type: String, maxlength: 200 },
  },
  { timestamps: true }
);

outboxSchema.index({ status: 1, channel: 1 });
// what the claim query reads: due rows, important first, oldest first
outboxSchema.index({ status: 1, priority: -1, _id: 1 });
outboxSchema.index({ status: 1, nextAttemptAt: 1 });
outboxSchema.index({ status: 1, claimedAt: 1 });
outboxSchema.index({ dedupeKey: 1 }, { unique: true, partialFilterExpression: { dedupeKey: { $type: 'string' } } });

module.exports = mongoose.model('Outbox', outboxSchema);

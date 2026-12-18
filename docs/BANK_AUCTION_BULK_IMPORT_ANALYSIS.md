# Bank Auction Bulk Import: codebase analysis

What was inspected before anything was written, and the decisions that followed from it.

## What already exists

| Area | Where | What it gave us |
|---|---|---|
| Listing model | `server/src/models/BankAuction.js` | `BankAuctionProperty` with `submitter`, `bank`, `auction`, `property`, `financial`, `legal` groups; three independent status fields (`verificationStatus`, `publicationStatus`, `auctionStatus`); `dedupeKey`; `quota`. Imports write into this model. No second model was created. |
| Field rules | `server/src/services/bankAuction/input.js` | The zod `draftSchema` the listing form is validated with, `officialUrlProblem`, `dedupeKeyOf` (normalised bank + notice number), `toPaths`. The import runs every row through the same schema, so it cannot accept what the form would refuse. |
| Submission and verification | `routes/bank-auction.routes.js`, `routes/admin-bank-auction.routes.js`, `services/bankAuction/workflow.js` | A submitted listing is `PENDING` + `UNPUBLISHED`; only an administrator's `approve` makes it `APPROVED`, and it refuses a listing without the notice documents and a photo. Corrections, rejection and publication all live there. Imports end in the same state and use the same admin actions. |
| Subscription and quota | `services/subscription.js`, `models/Subscription.js` | `entitlementOf`, `assertCanSubmit`, and the idempotent ledger (`reserveQuota`, `releaseQuota`, `refundQuota`, keyed `reserve:<listingId>`). One unit is taken when a listing is submitted. Imports use the ledger as is. |
| Spreadsheet infrastructure | `utils/xlsx.js` (reader and writer with size, entry, DTD and formula safeguards) | Reused for `.xlsx` reading and for the template and report writers. |
| Existing property import | `routes/property-import.routes.js`, `services/bulkImport/*`, `components/import/*`, `styles/bulk-import.css` | A pattern for batches, claims and stale-run detection, and the wizard styles. It is Excel only, single-sheet-per-purpose and tied to `Property`, so it could not be extended; its patterns and CSS were reused. |
| Auth and roles | `middleware/auth.js` | `requireAuth`, `requireRole`, `requireApproved`; `subscription.SUBMIT_ROLES` = owner, agent, builder, service. |
| Audit and notifications | `services/audit.js`, `workflow.logAction`, `workflow.notifyAdmins` | Used as is. |
| Rate limiting | `express-rate-limit`, used per account in the bank auction routes | Same approach for uploads. |

There is no CSV reader in the code base, and no background job framework. The existing property import runs in `setImmediate` after replying and lets the page poll; the bank auction import does the same.

## Decisions

1. **No new listing model, no parallel workflow.** Imported rows become ordinary `BankAuctionProperty` documents. Two small additions: an `importMeta` sub-document (batch, row, document links, notes, inspection time, contact) and a unique partial index on `importMeta.batch + importMeta.row`.
2. **Two new collections for the import itself**: `BankAuctionImport` (the batch) and `BankAuctionImportRow` (one row each, with its own status, so retry is exact).
3. **Submitting identity.** `submitter.type` is derived from the account role (owner and builder: property owner; agent: agent; service: broker). Bank-official submissions are not available through import because they need the individual identity and authorization verification.
4. **Fields the file cannot carry.** A normal submission also requires the auction notice documents and at least one photo. A spreadsheet cannot supply files, so imported listings are saved `PENDING` and cannot be approved until an administrator requests corrections and the submitter adds the missing items through the normal editing flow. This keeps verification intact; nothing is bypassed.
5. **Duplicates.** Same rule as manual submission: normalised bank name + notice number, against submitted listings that are not rejected, plus earlier rows in the same file.
6. **Quota.** Checked before the import starts (all or nothing at the gate) and again row by row through the ledger, so a plan that runs short mid-run fails only the rows it cannot cover.
7. **No MongoDB transaction.** The deployment may be a standalone server; correctness comes from idempotent steps instead (see the implementation document).
8. **Not done, by design:** scraping, URL extraction, email, auto-publication, bank-official imports.

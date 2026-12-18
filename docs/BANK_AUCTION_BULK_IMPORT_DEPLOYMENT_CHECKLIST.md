# Bank Auction Bulk Import: deployment checklist

Nothing here has been deployed. These are the steps for whoever releases it.

## Before release
- [ ] Review the branch diff (`server/src/models/BankAuction.js` gains `importMeta` and one index; `models/BankAuctionImport.js` is new; routes, services, client pages are new).
- [ ] Run `npm test` in `server/` against a local MongoDB (never against the Atlas database). All suites must pass.
- [ ] `npm run build` in `client/` succeeds.
- [ ] Decide the environment settings (all optional): `BANK_AUCTION_IMPORT_MAX_ROWS` (500), `BANK_AUCTION_IMPORTS_PER_10_MIN` (20).

## Database
- [ ] No migration and no data change. Existing listings do not have `importMeta`.
- [ ] Mongoose creates three indexes on first start: the unique partial index on `importMeta.batch + importMeta.row` (only listings that have a batch are indexed), and the indexes on the two new collections (`bankauctionimports`, `bankauctionimportrows`). On a large production collection, create the first index ahead of time in a quiet period if auto-indexing is disabled: `db.bankauctionproperties.createIndex({ 'importMeta.batch': 1, 'importMeta.row': 1 }, { unique: true, partialFilterExpression: { 'importMeta.batch': { $exists: true } } })`.
- [ ] Take a backup before the release as usual.

## Server and proxy
- [ ] Request body limit and any upload limit at the reverse proxy must allow a 5 MB multipart upload to `/api/bank-auction-imports`.
- [ ] The import runs in the API process after it replies. A restart mid-import is safe: the batch shows as stalled after two minutes and **Retry** finishes the remaining rows without duplicates. Prefer restarting between imports.
- [ ] Running several API instances is safe: row and batch claims are atomic.

## Access
- [ ] Only accounts with a plan that includes Bank Auction listings can import. Make sure the intended listers have a plan and enough quota (admin: Plans and subscriptions).
- [ ] Administrators get the new "Auction Imports" sidebar link and an "Imported" badge on listings.

## After release (smoke test on a staging copy)
- [ ] Download both templates; upload the CSV template after deleting the example row and filling one real row; match columns; confirm.
- [ ] The listing appears for the admin as Pending verification and **not** on `/bank-auction-properties`.
- [ ] Re-upload the same file: the row is a duplicate and nothing is created.
- [ ] Exceed the quota with a file: the import is refused before anything is created.
- [ ] Request corrections as admin, complete as the lister, approve: only then is the listing public.

## Rollback
The feature is additive. To switch it off, remove the `/api/bank-auction-imports` mount in `server/src/app.js` and the routes and sidebar links in the client. Imported listings are ordinary listings and keep working; the `importMeta` field is harmless.

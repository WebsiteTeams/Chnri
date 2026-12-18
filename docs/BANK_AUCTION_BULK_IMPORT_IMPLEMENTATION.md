# Bank Auction Bulk Import: implementation

## Files

Server
- `models/BankAuctionImport.js`: batch and row models. `models/BankAuction.js`: `importMeta` and its unique partial index.
- `utils/csv.js`: strict CSV reader, formula-safe writer.
- `services/bankAuctionImport/fields.js`: the one list of columns, readers, mapping and the row checker. `file.js`: file type detection and parsing. `batch.js`: creating batches, mapping, correcting, duplicate settling. `run.js`: the import itself. `template.js`: templates and reports. `shape.js`: API shapes.
- `routes/bank-auction-import.routes.js` (submitter, `/api/bank-auction-imports`) and `routes/admin-bank-auction-import.routes.js` (administrators, `/api/admin/bank-auctions/imports`).

Client
- `pages/dashboard/BankAuctionImport.jsx` (wizard), `BankAuctionImports.jsx` (history), `pages/dashboard/admin/AdminBankAuctionImports.jsx`, `components/auctionImport/*`, `utils/auctionImport.js`. Sidebar, routes, a "Bulk Import" button on My Bank Auctions, an "Imported" badge and filter in the admin list, and an import panel on the admin listing page.

## Flow

1. **Template.** `.xlsx` (Instructions, Field guide, Auctions, Example sheets; drop-downs for the choice columns) or `.csv` (headings + one example row). The example row is refused on upload on purpose.
2. **Upload.** Type is judged by name *and* bytes (ZIP signature for `.xlsx`; for `.csv`, no ZIP/PDF/EXE/NUL bytes). 5 MB and 500 rows. Rejects password-protected and macro workbooks (existing reader). The batch and every row are stored; nothing else happens.
3. **Columns.** Headings are matched by name and aliases (case, punctuation and `*` ignored). Unmatched ones can be chosen by hand. Required columns that are unmatched block the next step, on the server too (422 with the list).
4. **Preview.** Every row is checked on the server: `fields.evaluate()` reads each cell, then hands the result to the listing's own `draftSchema`. Row statuses: valid, invalid, duplicate. Rows can be edited in place; the file is re-checked for duplicates after each edit.
5. **Confirm.** Shows counts and quota (listings this will use, left, left afterwards). Needs a declaration. The server refuses if the valid rows exceed the remaining quota.
6. **Run.** Returns 202; the page polls the batch. Rows are processed in chunks of 25, sequentially.
7. **Result.** Imported / duplicates / failed counts, batch ID, failed-row and duplicate reports (`.xlsx`; `.csv` with `?format=csv`), retry.

## Reliability

- **One run per batch.** `claim()` is a conditional update (`validated|partial|failed`, or `processing` with a stale heartbeat), so a double click starts one run.
- **One import per row.** Each row is claimed `valid|failed → importing` with a conditional update. Its listing id is fixed on first claim; the listing carries `importMeta.batch/row` under a unique index. A crash after saving a listing and before marking the row is finished by the next run (it finds the listing and marks the row imported); rows stuck in `importing` after a stop are returned to the queue by `releaseStuck` only when no run is alive.
- **Quota.** `reserveQuota(user, listingId)` is idempotent per listing. If the listing cannot be saved, `releaseQuota` gives the unit back. A rejected import listing is refunded by the normal rejection path (it has `quota.subscription`).
- **Partial failures** leave rows `failed` with a reason; the batch is `partial` (or `failed`). Retry imports only `valid` and `failed` rows and re-checks quota first.
- **Revalidation.** `run` evaluates the row again and re-checks duplicates immediately before saving.

## Pictures

Two ways, usable together:
- **Image URLs column** → saved in `property.images` when the listing is created (same schema rule as the manual form: http(s) address). Links are not fetched or checked beyond being safe-looking public addresses.
- **Image Files column + upload step.** The sheet names files (`front.jpg; hall.png`). After the import the result page lists every named file per listing; the person selects the files from their computer and each is sent to `POST /:id/images` with its row number. The server matches the name (case-insensitive) to what the sheet named for that row, checks the bytes (JPG/PNG/WEBP only, 5 MB), stores it with the same public image store as other listing photos, appends its address to `property.images` and records it in `importMeta.imageFilesDone`. The "done" mark is claimed with a conditional update before the file is stored and released if storing fails, so a picture cannot be attached twice. Files not named in the sheet are skipped in the browser and refused by the server. Remaining pictures can be added later from the batch's page in Import History while the listing is Pending, Under review or Correction required; after that the normal edit screen is used.

Pictures do not replace verification: approval still needs the notice documents.

## What an imported listing looks like

`verificationStatus: PENDING`, `publicationStatus: UNPUBLISHED`, `submittedAt` set, no slug (assigned only on approval), `auctionStatus` from the dates, `dedupeKey`, quota reserved, a `IMPORTED` entry in its verification history. Nothing in the import code can set `APPROVED` or `PUBLISHED`.

## Security

Authentication + role + approved account on every route; batches are scoped to their uploader (others get 404); administrators have a read-only view. Per-account rate limits on upload and actions. Row, file, cell and column limits while parsing. Cells beginning `= + - @` or tab are refused (numbers and `+` phone numbers are exempt); reports and CSV output are written formula-safe (leading `'`). Control characters are stripped. URLs must be http(s), contain no credentials and no private or local host; document links are stored as text for the reviewer and are never fetched. Responses for downloads use `Cache-Control: no-store` and `nosniff`. Audit entries: `bank_auction_import_uploaded|confirmed|retried|discarded`; per-listing history `IMPORTED`; administrators are notified when listings are imported.

## Limits and settings

`BANK_AUCTION_IMPORT_MAX_ROWS` (default 500), `BANK_AUCTION_IMPORTS_PER_10_MIN` (default 20 uploads). File size 5 MB is fixed with the shared spreadsheet reader.

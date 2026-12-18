# Bank Auction Bulk Import: test report

Run on 2026-12-17 against a local MongoDB (throwaway databases; the Atlas database was never touched).

## Automated results

| Suite | Result |
|---|---|
| `server/test/bank-auction-import.test.js` (new) | 28 / 28 pass (24 + 4 picture tests) |
| `client/test/auction-import.test.js` (new) | 3 / 3 pass |
| Full server suite (`npm test`), all 689 tests | 682 pass, 7 failed, all in `password policy` (see below) |
| Re-run after fixing those: `security-phase1`, `bank-auction`, `bank-auction-import` | 112 / 112 pass |
| `vite build` | succeeds |

The 7 failures were not caused by the import. They were registration tests that encoded the *old* sign-up password rule (12 characters, common-word and personal-detail checks), which was relaxed earlier in this session at the owner's request to: at least 8 characters with upper-case, lower-case, a number and a special character. The tests were rewritten for the new rule. The change-password and reset rules are unchanged and still covered.

## Covered by `bank-auction-import.test.js`

| Requirement | Test |
|---|---|
| Template downloads (XLSX with Instructions, Field guide, Auctions, Example sheets; CSV with example row) | templates and permissions |
| Unauthorised: visitor, buyer, admin, account awaiting approval, account without a plan; another account's batch (GET, rows, report, mapping, confirm, delete all 404) | templates and permissions |
| Valid XLSX upload / valid CSV upload | uploading |
| Invalid files: wrong extension, fake `.xlsx`, executable or ZIP named `.csv`, empty file, headings only, unclosed quote, no file | uploading |
| Missing required columns block the next step; manual mapping unblocks it | uploading |
| Invalid dates, prices, times, URLs (ftp, localhost, `javascript:`), type, possession, email, PIN, length, latitude/longitude pairing, missing required cells, EMD above reserve: row-specific messages | uploading |
| CSV formula injection (`=`, `@`, `-` openers refused; report output defanged) | uploading |
| The template's example row is refused | uploading |
| Row correction in the preview, re-check, 404 for an unknown row | uploading |
| Duplicates inside one file (case, spacing, punctuation differences) | duplicates |
| Duplicate of an existing listing, even from another account; existing record never overwritten; one `dedupeKey` remains | duplicates |
| 501 rows refused; 500 rows accepted and checked | uploading |
| Imported listings are `PENDING` + `UNPUBLISHED`, have no slug, quota reserved in the ledger, history entry written, bank master list used, not visible on the public list | importing |
| Double click: exactly one run (202 and 409), 3 listings, 3 units | importing |
| Quota exceeded: refused before anything is created, usage unchanged; removing a row makes it fit | importing |
| Partial failure (plan runs short mid-run): imported 1, failed 2, reasons shown; retry refused until quota exists; retry imports only the failed rows; no duplicate listings; unique listing per row | importing |
| Crash between saving a listing and noting it: retry completes without a second listing or quota unit | importing |
| Discard before start; rows removed | importing |
| Import history with counts and batch ID format | history |
| Failed-rows report downloads with the reason | history |
| Admin: all batches, uploader, rows with the original uploaded data, listing status, non-admins refused, `imported` filter and marker, import panel data | history |
| Admin verification: an imported listing cannot be approved without notice documents and photos (422), stays unpublished; corrections can be requested; the submitter completes it through the normal edit route | history |

## Pictures (added later)

Covered by the `pictures` suite: image links are validated (ftp refused) and saved on the listing; bad file names (`../../etc/passwd`, `notes.txt`, repeats) are refused per row; the named files are listed; a picture is attached by name (case-insensitive) and stored as what its bytes are; the same picture twice is `409`; a name the sheet did not give, a name given for another row, an unknown row, another account's batch (`404`) and a non-picture file (`400`, nothing marked done) are refused; pictures do not make a listing approvable without the notice documents. Re-run with the bank-auction suite: 58 / 58. Browser: imported 2 rows naming 3 files, selected 3 files (one not named), 2 matched and attached, the third row's file stayed "Waiting for the file", the unnamed file was reported and skipped; no console errors.

The full 689-test run was done before this addition; only the import suite and bank-auction suite were re-run after it.

## Browser check (real app, throwaway database)

A scripted Chromium run as the demo owner: template step, upload of a 4-row CSV (1 valid, 1 invalid, 1 duplicate, 1 valid), column step, preview with filter cards, fixing the invalid row in the row editor, confirm with quota and declaration, import progress and result (3 imported, 1 duplicate skipped, batch ID shown), history page. Then as admin: batch list, batch detail, original data of a row, the imported-only listing filter. No console errors or page errors in either run. At 390 px wide the first step has no horizontal overflow; the preview tables scroll inside their own container.

## Not covered / limits of this testing

- No live bank data, no production data, no deployment was involved.
- Mobile was checked for page overflow at one width, not on a physical device, and only the first step was screenshot-checked at that width.
- Load: a 500-row file was imported in the automated tests on a local database; timing against Atlas was not measured. The import runs in the API process after it replies; very long runs on a slow database are handled by polling and the retry path rather than a separate worker.
- Excel files saved with the time column as a time type (not text) arrive as a date; the checker asks for the time as text. Decimal time fractions are converted.
- Document links are recorded for the reviewer and never fetched, so their targets are not validated beyond being safe-looking http(s) addresses.
- Other modules (property import, jobs, FAIRA, telecalling, microsites, rentals) were covered only by the existing full-suite run above.

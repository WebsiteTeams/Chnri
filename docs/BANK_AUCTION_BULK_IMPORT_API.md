# Bank Auction Bulk Import: API

All paths are under `/api`. Everything needs a signed-in account.

## Submitter: `/bank-auction-imports`

Roles: owner, agent, builder, service, with an approved account. Upload and confirm also need an active plan with Bank Auction access (`403` with `code` `NO_SUBSCRIPTION`, `QUOTA_EXHAUSTED`, `ACCOUNT_NOT_APPROVED`, …). A batch another account made is `404`.

| Method and path | Purpose |
|---|---|
| `GET /template?format=xlsx\|csv` | Download a template. |
| `GET /guide` | Column definitions (key, header, required, help, example, choices) and limits. |
| `GET /` | This account's batches, newest first (`page`, `limit`). |
| `POST /` | Upload (`multipart`, field `file`, `.xlsx` or `.csv`). `201` with the batch. `400` unreadable or wrong type, `413` over 5 MB, `422` no data rows or over the row limit, `429` rate limited. |
| `GET /:id` | The batch: status, totals, `headers`, `mapping`, `missing` required columns, `quota` `{ eligible, remaining, willUse, enough }`. |
| `PUT /:id/mapping` | Body `{ "mapping": { "<fieldKey>": <columnIndex or null> } }`. Re-checks every row. `422` with `missing` if a required column is not matched. Only before the import starts. |
| `GET /:id/rows?filter=all\|valid\|invalid\|duplicate\|imported\|failed&page&limit` | Rows: `{ row, status, errors[{field,message}], duplicate, values, details, message, listingId }`. |
| `PUT /:id/rows/:row` | Body `{ "values": { "<fieldKey>": "text" } }`. Corrects one row, re-checks it and the file's duplicates. Returns `{ row, totals }`. `409` once imported. |
| `GET /:id/images` | The picture files the sheet named, per imported listing: `{ row, listingId, title, fileName, attached, open }`, plus `awaiting`. |
| `POST /:id/images` | Attach one picture (`multipart`: `row` and `file`). The file name must be one the sheet named for that row (case ignored). The bytes must be a JPG, PNG or WEBP (5 MB, 20 pictures per listing). `404` name or row not in the sheet, `409` already attached or the listing is no longer open for edits here, `400` not a picture, `429` upload limit. |
| `POST /:id/confirm` | Body `{ "confirm": true, "declared": true }`. Starts the import (first run) or retries `failed` rows. `202` with the batch. `409` nothing valid, already running or completed; `403 QUOTA_EXCEEDED` if the valid rows exceed the remaining quota. |
| `GET /:id/report?type=failed\|duplicates\|all&format=xlsx\|csv` | Download rows with result, reason and every template column. |
| `DELETE /:id` | Discard a batch that has not started. |

Batch `status`: `uploaded` (columns to match), `validated`, `processing`, `completed`, `partial`, `failed`, `cancelled`. Row `status`: `valid`, `invalid`, `duplicate`, `importing`, `imported`, `failed`.

## Administrator: `/admin/bank-auctions/imports`

Read only, role `admin`.

| Method and path | Purpose |
|---|---|
| `GET /` | Every batch with `uploadedBy` (`q` searches file name and batch ID). |
| `GET /:id` | One batch plus `verification` counts of its listings by status. |
| `GET /:id/rows?filter&page&limit` | Rows with `original` (the cells exactly as uploaded, by heading) and the linked listing's verification and publication status. |
| `GET /:id/report?format` | Full report. |

Imported listings are found with `GET /admin/bank-auctions?tab=all&imported=1`, and `imported` is present on list items and on the listing detail (`batchId`, `reference`, `row`, `documentUrls`, `notes`, `inspectionTime`, contact). Approval, correction requests, rejection and publication are the existing `/admin/bank-auctions/:id/...` actions.

## Template columns

Required: Bank Name, Bank Branch, Auction Notice Number, Property Title, Property Type, Property Address, State, District, City, Reserve Price, EMD Amount, Auction Date, Auction Time, Possession Status, Official Auction URL, Property Description.
Optional: PIN Code, Property Area, Area Unit, Latitude, Longitude, Contact Person, Contact Number, Contact Email, Inspection Date, Inspection Time, Document URLs, Image URLs, Image Files, Additional Notes, Auction Type, Auction Platform.

| Column | Stored in | Rule |
|---|---|---|
| Bank Name / Branch | `bank.name`, `bank.branchName` | ≤160 |
| Auction Notice Number | `auction.referenceNumber` | ≤120; with bank name it is the duplicate key |
| Property Title | `property.title` | 8–200 |
| Property Type | `property.category` + `property.type` | a category (Residential, Commercial, Industrial, Land, Agricultural) or a type of the listing form; common words (Flat, House, Plot, Godown…) are mapped |
| Property Address | `property.fullAddress` | ≤500 |
| State / District / City | `property.state/district/city` | ≤80 |
| Reserve Price / EMD Amount | `financial.reservePrice/emdAmount` | rupees, > 0; EMD ≤ reserve; `₹`, commas and spaces ignored |
| Auction Date | `auction.startDate` | `YYYY-MM-DD` or `DD/MM/YYYY`, a real date, 2000–2100 |
| Auction Time | `auction.time` | `HH:mm` or `h:mm AM/PM` (IST) |
| Possession Status | `legal.possessionStatus` | Physical, Symbolic, Constructive, Not specified |
| Official Auction URL | `auction.url` | http(s), public host, no credentials |
| Property Description | `property.description` | ≤5000 |
| PIN Code | `property.pincode` | 6 digits |
| Property Area, Area Unit | `property.landArea`, `landAreaUnit` | unit defaults to sq.ft; unit without area is an error |
| Latitude / Longitude | `property.latitude/longitude` | both or neither |
| Image URLs | `property.images` | up to 10 http(s) links, public hosts, each ≤500 characters. Shown as given once the listing is approved; never fetched by RNI |
| Image Files | `importMeta.imageFiles` | up to 10 plain file names (`.jpg .jpeg .png .webp`), no paths, no repeats. The files are uploaded after the import (see `/images`) |
| Contact Person/Number/Email | `bank.contactDetails` (private), `importMeta` | never public |
| Inspection Date / Time | `auction.inspectionStart`, `importMeta.inspectionTime` | date ≤ auction date; time needs a date |
| Document URLs | `importMeta.documentUrls` | up to 5 http(s) links, recorded for the reviewer, never fetched |
| Additional Notes | `importMeta.notes` | ≤1000 |
| Auction Type / Platform | `auction.type`, `auction.platform` | E-auction or Public auction; ≤160 |

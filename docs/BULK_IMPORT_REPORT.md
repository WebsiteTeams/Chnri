# Bulk property import and unit management

RNI Real Estate Portal · 5 December 2026

Owners, agents, builders and admins can now import many properties from Excel, including apartment buildings with all their flats under one listing. Nothing has been committed, pushed or deployed. All testing used a local MongoDB.

## Read before release

1. **Approval no longer makes a listing public.** The lister now publishes it: admin approves, the listing stays private as "Ready to publish", then the lister chooses **Publish listing**. This applies to hand-posted and imported listings. Listings already live are unaffected. Listings pending at release will need publishing after approval, as will a live listing that is materially edited and approved again. An admin's own hand-posted listing still goes live at once; an admin's import goes through approval and publishing.
2. **The template is new.** No file named `RNI_Bulk_Property_Import_Template.xlsx` was found, so one was created with the five requested sheets: [docs/RNI_Bulk_Property_Import_Template.xlsx](RNI_Bulk_Property_Import_Template.xlsx). It is also downloadable in the app. The older `rni_estate_bulk_import_template.xlsx` is rejected with an explanation.
3. **Flats are not shown to buyers yet.** Units are managed in the dashboard and seen by admins during review. The public listing page and microsite do not list them.

## 1. Architecture audit

| Found | Decision |
|---|---|
| `Property` holds a listing, with owner, status and verification | One building is one `Property` |
| No child-unit record for listings | New `PropertyUnit` collection |
| `PlotMapUnit` needs a drawn shape on a map | Left unchanged, not linked to units |
| `Project` is builder-only with its own verification | Not used |
| `propertyInput.js` validates hand-posted listings | Imports are validated by the same rules |
| Images in GridFS; legal documents encrypted in private storage | Both reused |
| No spreadsheet library | Small reader/writer written for this, with strict limits; no new dependency |

## 2. Excel to database field mapping

Columns marked * are required. Optional columns BHK, Bathrooms, Balcony, Floor Number, Total Floors, Furnishing, Carpet Area and Availability Status were added to Properties because the listing model already has them.

### Properties → Property

| Column | Stored in |
|---|---|
| Import Property Key * | importSource.key |
| Property Title * | title |
| Property Type * | propertyType |
| Listing Type * | purpose |
| Description | description |
| Availability Date | availabilityDate |
| Country | location.country |
| State | state |
| District | location.district |
| City * | city |
| Locality/Area * | locality |
| Street Name | location.street |
| Door Number | location.doorNumber |
| Survey Number | location.surveyNumber |
| Pincode | pincode |
| Google Maps URL/Coordinates | latitude + longitude, or location.mapUrl |
| Nearby Landmarks | location.landmark |
| Total Area | specs.totalArea |
| Area Unit * | areaUnit |
| Plot Area | specs.plotArea |
| Built-up Area | builtUpArea |
| BHK | bhk |
| Bathrooms | bathrooms |
| Balcony | balconies |
| Floor Number | floorNo |
| Total Floors | totalFloors |
| Furnishing | furnishing |
| Carpet Area | carpetArea |
| Facing | facing |
| Road Width | specs.roadWidth |
| Parking | specs.coveredParking / openParking |
| Property Age | ageYears |
| Water Facility | specs.water |
| Electricity | specs.electricity |
| Amenities | amenities |
| Availability Status | availability |
| Expected Price | price |
| Price per Sq.ft | (calculated, not stored) |
| Negotiable | priceNegotiable |
| Advance Amount | pricing.advance |
| Monthly Rent | price (rent, lease, PG) |
| Maintenance Charges | maintenance |
| Brokerage | pricing.brokerage |
| Owner Minimum Expected Price | pricing.ownerMinPrice |
| Payment Terms | pricing.paymentTerms |
| RERA Registration Number | reraNumber |
| Owner Information | ownerInfo.name |
| Ownership Type | ownerInfo.ownershipType |
| Joint Owner Details | ownerInfo.jointOwnersEnc |
| Authorization Letter Reference | Documents sheet reference |

### Units → PropertyUnit

| Column | Stored in |
|---|---|
| Parent Property Key * | PropertyUnit.property |
| Unit Number * | unitNumber |
| Unit Type | unitType |
| BHK * | bhk |
| Bathrooms | bathrooms |
| Balcony | balconies |
| Floor Number | floorNo |
| Total Floors | totalFloors |
| Built-up Area * | builtUpArea |
| Area Unit | areaUnit |
| Facing | facing |
| Expected Price | price |
| Price per Sq.ft | (calculated, not stored) |
| Monthly Rent | rent |
| Advance Amount | advance |
| Maintenance Charges | maintenance |
| Availability Status | availability |
| Unit Description | description |
| Unit-specific Amenities | amenities |

### Media → PropertyImage, PropertyUnit.images

| Column | Stored in |
|---|---|
| Parent Property Key * | links to the property |
| Unit Number | links to the unit |
| Media Type * | image category / video / 360 view |
| File Name | file to upload after import |
| URL | videoUrl / tourUrl |
| Caption | picture caption |

### Documents → PropertyDocument (private)

| Column | Stored in |
|---|---|
| Parent Property Key * | links to the property |
| Document Type * | PropertyDocument.type |
| Document Reference * | matches the file to upload (kept on the import record) |
| File Name * | file to upload after import |

Rules:

- Coordinates are saved only when typed as "latitude, longitude". A Google Maps link is kept as a private link; nothing is derived from it.
- Price per Sq.ft is calculated by the portal. A typed value that disagrees raises a warning.
- A building with no price or area of its own takes the lowest unit amount and smallest unit area, with a warning.
- Columns for verification, publishing, owner or user ID are refused. So are unknown columns and sheets.
- Cells that look like Aadhaar or PAN numbers are rejected and not echoed back.

## 3. Files

**New (server):** `utils/xlsx.js`, `models/PropertyUnit.js`, `models/PropertyImport.js`, `services/unitInput.js`, `services/bulkImport/{columns,template,parse,run}.js`, `routes/property-import.routes.js`, `routes/property-units.routes.js`, `test/bulk-import.test.js`

**Modified (server):** `app.js`, `models/Property.js`, `models/PropertyFields.js`, `services/propertyInput.js`, `services/propertyVerification.js`, `routes/property.routes.js` (deleting a listing deletes its units), `routes/upload.routes.js` (shares the upload quota), `db/seed.js`

**Also changed for the publish step:** `services/propertyLifecycle.js`, `services/enquiry.js`, `services/plotMap.js`, `routes/{admin,admin-properties,microsite,plotmap,property}.routes.js`; client `components/property/{PublishListing,Timeline}.jsx`, `components/property/lifecycle.js`, `components/CompareTray.jsx`, the property, status, microsite builder and admin pages, and `styles/globals.css`; tests `property`, `api`, `phase1`, `bulk-import` and new `client/test/publish.test.js`. Existing tests that expected approval to make a listing live now publish it first.

**New (client):** `pages/dashboard/{BulkImport,ImportHistory,PropertyUnits}.jsx`, `components/import/{UploadStep,PreviewStep,ResultStep}.jsx`, `components/units/{UnitsManager,UnitForm}.jsx`, `utils/bulkImport.js`, `styles/bulk-import.css`, `test/bulk-import.test.js`

**Modified (client):** `App.jsx`, `main.jsx`, `pages/dashboard/MyProperties.jsx`, `pages/dashboard/PropertyStatus.jsx`, `pages/dashboard/admin/AdminPropertyReview.jsx`, `components/property/lifecycle.js`

## 4. Database changes

All additive. No migration; existing records are untouched. New indexes are built when the server starts. Listing status gains the value `approved` (verified, not yet published).

- `PropertyUnit`: property, unit number (unique per property, ignoring case, spaces and hyphens), type, BHK, bathrooms, balconies, floor, total floors, area and unit, facing, price, rent, advance, maintenance, availability, description, amenities, images, creator, import batch, timestamps.
- `PropertyImport`: owner, import reference, file name and hash, status, totals, preview, issues, results, files awaiting upload, progress, timestamps. Rows awaiting confirmation are encrypted and removed after a complete import.
- `Property`: optional `importSource` (batch, key, complete) and optional private `location.mapUrl`.

## 5. API endpoints

| Method and path | Purpose |
|---|---|
| GET `/api/property-imports/template` | Download the template |
| POST `/api/property-imports/analyze` | Check a workbook; creates no listings |
| GET `/api/property-imports` and `/:id` | History and one import |
| GET `/api/property-imports/:id/errors` | Error report (.xlsx) |
| POST `/api/property-imports/:id/confirm` | Start or retry; needs confirmation and an ownership declaration |
| DELETE `/api/property-imports/:id` | Discard an unconfirmed upload |
| POST `/api/property-imports/:id/files/:fileId` | Upload a named picture or document |
| GET, POST `/api/properties/:id/units` | List (with filters) and add |
| PUT, DELETE `/api/properties/:id/units/:unitId` | Edit and delete |
| POST `/api/properties/:id/units/bulk` | Bulk availability, price or rent |
| POST `/api/properties/:id/publish` | Publish an approved listing. The lister, or an admin on their behalf (audited) |

## 6. Import workflow

1. My Properties → **Bulk Import Properties** → download the template or upload a workbook.
2. The server checks every sheet. The preview shows counts, each property with its units, and errors and warnings by sheet, row and field, with a downloadable report.
3. A property with any error in its own row, units, media or documents is **held back whole**. Other properties can be imported. Correct and re-upload for the rest.
4. The owner confirms the counts and declares ownership or authority.
5. Properties are saved one group at a time, in a transaction where the database supports it (Atlas does), otherwise with cleanup on failure. The page shows saved progress.
6. The result shows imported, failed and left-out items, the reference and date. Named pictures and documents are then uploaded.
7. Retry creates only what failed. Listings already imported or already present are skipped and never overwritten. An interrupted import can be resumed.

Every imported listing starts under verification, including an admin's. Owners can keep editing and design the microsite meanwhile.

After approval the lister publishes the listing, from My Properties or its status page. Until then it is private, takes no enquiries, and its microsite and map cannot be published. Employees cannot publish. There is no separate unpublish step; pausing through availability works as before.

## 7. Unit management

For apartment listings (**Units** on My Properties or the status page): totals by availability; table with view, add, edit, delete and quick availability change; filters for BHK, floor, availability, price or rent range and area range; bulk availability and price or rent updates; unit pictures. The employee assigned to the owner can view but not change.

## 8. Security

- Import endpoints need a signed-in, approved lister account. A batch is visible only to the account that uploaded it.
- Owner, status and verification come from the server, never from the file or request.
- Workbooks: .xlsx only, 5 MB, capped unpacked size, sheet, row and cell limits (200 properties, 1000 units); macros, password protection and XML DTDs refused; formulas never evaluated.
- **The server fetches no URL from a workbook.** Picture links are not accepted; video and 360 links must be public https addresses, and 360 links from a supported provider.
- Uploaded files are identified by their content. Documents are encrypted, private, and opening them is audited as before.
- Pending listings and all units have no public route. Door number, survey number, minimum price, owner details and map links stay out of public responses.
- Rate limits per account; picture uploads share the existing upload quota; imports and staff unit changes are audited.
- Attaching a building picture from an import to an approved listing sends it back for review, as editing its photos does. Unit pictures do not.

## 9. Tests and results

| Check | Result |
|---|---|
| Server tests (`npm test`, standalone local MongoDB) | 218 of 218 passed |
| Import tests on a temporary local replica set (transaction path) | 20 of 20 passed; run before the publish step and a validation message change, not since |
| Client tests | 55 of 55 passed |
| Client build | Succeeded |
| Lint for undefined names | No errors apart from rules of a plugin the lint setup does not load |
| Browser checks (headless Chrome, local database) | Import and units 11 of 11, publishing 2 of 2, no page errors |
| Template opened and re-saved in Microsoft Excel | Opened; the re-saved copy parsed with the same row counts |

The 20 requested scenarios are covered by the new server tests, with the manual-posting regression also covered by the existing suite. Three older tests need something listening on `http://localhost:5173`; they were run with a small stand-in server.

## 10. Known limitations and remaining tasks

- Units are not shown on public listing pages or microsites.
- No update mode: an existing listing is skipped, and a workbook cannot add flats to it. Add them on the Units screen.
- Duplicates are detected by import key, or by matching title, type, purpose, city, locality, door and survey number. A renamed copy is not detected.
- Changing units on an approved listing does not send it back for review, and does not recalculate the building's price or area. Revisit this if units become public.
- Pictures are uploaded after import and count against the upload limit (100 files an hour, 400 a day by default). A large import may need several sessions.
- Documents attach to the building, not to single units.
- Large imports run inside the API process, not a separate job queue. After a server restart the import shows as interrupted and must be retried.
- Workbook size and row limits bound processing; there is no separate time limit.
- Workbooks from LibreOffice and Google Sheets, physical mobile devices, other browsers and screen readers were not tested. Nothing was tested against Atlas.

Suggested next steps: add a public unit table with its own re-review rule; try a real owner workbook before release.

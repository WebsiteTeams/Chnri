# Service provider: gap report (before changes)

RNI Real Estate Portal · 5 December 2026 · from reading the current code

## What already works and is kept

- Account creation, JWT sign-in, `service` role, pending-until-approved accounts.
- Category rule engine (`serviceCategoryRules.js`) with 12 professions.
- Encrypted private documents, byte-level file checks, masked ID numbers, audited reveal.
- Staff scoping (`staffScope.js`), audit log, in-app notifications.
- Listing create, edit, delete with ownership checks; public search, city and category filters, pagination.
- Enquiry to `Lead` with `source: 'service'`, 24-hour duplicate protection, shared CRM.

## Gaps against the brief

| # | Gap | Effect | Severity |
|---|---|---|---|
| 1 | `GET /services/:idOrSlug` does not check status | Inactive listings are public | High |
| 2 | Public lists ignore the owner's state | Listings of suspended, pending or rejected providers stay public and accept enquiries | High |
| 3 | Public detail returns the provider's account email | Private contact exposed | High |
| 4 | Rejecting a track leaves an approved account approved | A rejected provider can keep publishing | High |
| 5 | Admin decisions never update document records | Provider sees "submitted" forever; no per-document reason | High |
| 6 | Optional qualification: admin buttons shown, API returns 409; provider page says "not required" | Broken workflow | Medium |
| 7 | Submission accepts any qualification file for required categories, and rejected tracks without a new upload | Incomplete applications reach review | Medium |
| 8 | Verified details can be edited during resubmission without re-review | Verification no longer matches the data | Medium |
| 9 | Public verified badge reads `User.isVerified`, which approval never sets | Approved providers show no badge; the badge can be toggled separately | Medium |
| 10 | No check between profession and listing category | Any provider can publish any category | Medium |
| 11 | No assignment or "under review" state | Two staff can review the same application | Medium |
| 12 | Document views by staff are not audited | Incomplete audit trail | Medium |
| 13 | Going back in the wizard can call registration again | "Account already exists" error | Medium |
| 14 | GST and partnership deed have no upload control | Unreachable document types | Low |
| 15 | New listings get a default 4.5 rating with no review system | Fabricated rating shown publicly | Medium |
| 16 | Six hard-coded "What's included" chips on every service | Claims the provider never made | Medium |
| 17 | Generic detail page; no tagline, gallery, features, process, contact or branding fields | No service microsite | Feature |
| 18 | No per-listing SEO metadata | Poor sharing and search results | Feature |
| 19 | Basic dashboard and listing table | Missing enquiry figures and listing actions | Feature |
| 20 | No automated tests for this feature | Regressions go unnoticed | Medium |

## Plan

1. One server module answers "may this provider publish" and "is this provider verified", from the account approval and the verification profile. Suspension stays on the account.
2. Document review writes to documents and tracks together; the latest upload of each type is "current" and older ones are kept.
3. Review ownership on the profile: assigned reviewer, claim, release, start review, reject, reopen.
4. Optional listing fields for the microsite; existing records keep working.
5. Public responses built from an explicit list of fields.
6. Microsite at the existing `/service/:idOrSlug` address; dashboard, form, queue and marketplace improved in place.

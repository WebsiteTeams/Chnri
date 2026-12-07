# Responsive UI report

_Generated 2026-12-06 16:01 UTC from `client/tests/e2e/reports/results.json`. Eight screen sizes, each page of each role._

Each scenario opens the role's key pages at one size and checks: no sideways page scroll, no broken image in view, a way to navigate (links or a menu button), and a page that is not empty. Screenshots of every page at 1920 px and 375 px are attached to the results; failing sizes keep a screenshot too.

| Total | Passed | Failed | Blocked | Not executed | Pass % |
|---:|---:|---:|---:|---:|---:|
| 8 | 5 | 3 | 0 | 0 | 62.5% |

## Matrix

| Role | Desktop 1920×1080 | Desktop 1440×900 | Desktop 1366×768 | Tablet 1024×768 | Tablet 768×1024 | Mobile 430×932 | Mobile 390×844 | Mobile 375×812 |
|---|---|---|---|---|---|---|---|---|
| Buyer | Pass | Pass | Pass | Pass | Pass | FAIL | FAIL | FAIL |

## Problems found

### RESP-BUYER-430: buyer, Mobile 430×932

- Error: /account/enquiries: the main heading starts 0px from the screen edge (no side margin)
- /account/shortlist: the main heading starts 0px from the screen edge (no side margin)
- /account/settings: the main heading starts 0px from the screen edge (no side margin)

Screenshots: `client/tests/e2e/reports/artifacts/responsive-responsive--RES-294af--430×932-›-Pages-at-430×932-chromium/attachments/buyer-430x932--account-enquiries-014a867464e2ebe1bceb1c92b94a2df2cc8f6bc7.png`, `client/tests/e2e/reports/artifacts/responsive-responsive--RES-294af--430×932-›-Pages-at-430×932-chromium/attachments/buyer-430x932--account-shortlist-65fb424dcc546bc52a049013eb871578ef26079c.png`, `client/tests/e2e/reports/artifacts/responsive-responsive--RES-294af--430×932-›-Pages-at-430×932-chromium/attachments/buyer-430x932--account-settings-4fafac3f9fb70d692bdfa79b605fe0199f1bd326.png`, `client/tests/e2e/reports/artifacts/responsive-responsive--RES-294af--430×932-›-Pages-at-430×932-chromium/attachments/buyer-430x932--account-visits-19428233cdffeda3d4c295404d4d992e833503cd.png`

### RESP-BUYER-390: buyer, Mobile 390×844

- Error: /account/enquiries: the main heading starts 0px from the screen edge (no side margin)
- /account/shortlist: the main heading starts 0px from the screen edge (no side margin)
- /account/settings: the main heading starts 0px from the screen edge (no side margin)

Screenshots: `client/tests/e2e/reports/artifacts/responsive-responsive--RES-30d53--390×844-›-Pages-at-390×844-chromium/attachments/buyer-390x844--account-enquiries-ff4a54644da0a2e72bc9d25fbc3646bd7a557d69.png`, `client/tests/e2e/reports/artifacts/responsive-responsive--RES-30d53--390×844-›-Pages-at-390×844-chromium/attachments/buyer-390x844--account-shortlist-5ce868eb88d403cc196f2ed57e9b3e3e4f155fd0.png`, `client/tests/e2e/reports/artifacts/responsive-responsive--RES-30d53--390×844-›-Pages-at-390×844-chromium/attachments/buyer-390x844--account-settings-7800ca6a03b563773b876c464e35c1acfb61a654.png`, `client/tests/e2e/reports/artifacts/responsive-responsive--RES-30d53--390×844-›-Pages-at-390×844-chromium/attachments/buyer-390x844--account-visits-05d7513bb9c548c3dfc82931cafaff3e37d42983.png`

### RESP-BUYER-375: buyer, Mobile 375×812

- Error: /account/enquiries: the main heading starts 0px from the screen edge (no side margin)
- /account/shortlist: the main heading starts 0px from the screen edge (no side margin)
- /account/settings: the main heading starts 0px from the screen edge (no side margin)

Screenshots: `client/tests/e2e/reports/artifacts/responsive-responsive--RES-7c0df--375×812-›-Pages-at-375×812-chromium/attachments/buyer-375x812--account-enquiries-bedda29481afaf3c67410aee0cb77bdea24e35e8.png`, `client/tests/e2e/reports/artifacts/responsive-responsive--RES-7c0df--375×812-›-Pages-at-375×812-chromium/attachments/buyer-375x812--account-shortlist-590af6538ba532783916df4eb52d27a4752eb4e0.png`, `client/tests/e2e/reports/artifacts/responsive-responsive--RES-7c0df--375×812-›-Pages-at-375×812-chromium/attachments/buyer-375x812--account-settings-4dceb55ef9c35051655528c09397d84dbe935d10.png`, `client/tests/e2e/reports/artifacts/responsive-responsive--RES-7c0df--375×812-›-Pages-at-375×812-chromium/attachments/buyer-375x812--account-visits-bb097eab671e33339e34e882860adc1b69ae75ba.png`

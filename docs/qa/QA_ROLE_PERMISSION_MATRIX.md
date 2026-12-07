# QA role and permission matrix

Rules are taken from the code (`App.jsx` guards, `DashSidebar.jsx`, `StaffLayout.jsx`, `requireRole(...)` in `server/src/routes`, `staffScope.js`, `rental/access.js`). Each cell says what the rule is and the suite checks it in the browser and at the API. The results are in the role reports and `QA_MASTER_REPORT.md`; this page is the expectation the tests are written against.

Legend: **Test** the role may use it, and it is tested · **Scoped** only for assigned users · **Own** only the person's own records · **No access** must be refused (sign-in page, redirect, 401 or 403) · **Review** the role reviews other people's items.

## Portal roles

| Feature | Visitor | Buyer | Owner | Agent | Builder | Service | Employee | Admin |
|---|---|---|---|---|---|---|---|---|
| Browse and search the public site | Test | Test | Test | Test | Test | Test | Test | Test |
| Send an enquiry | Test | Test | Test | Test | Test | Test | Test | Test |
| Register / sign in | Test | n/a | n/a | n/a | n/a | n/a | n/a | n/a |
| Own account, password | No access | Own | Own | Own | Own | Own | Own (Staff profile) | Own |
| Shortlist, site visits, My Enquiries | No access | Own | Own | Own | Own | Own | Own | Own |
| `/dashboard` shell | No access | No access | Test | Test | Test | Test | Redirected to `/staff` | Test |
| Post and manage properties | No access | No access | Own | Own | Own | No access | No access | All |
| Bulk import | No access | No access | Own | Own | Own | No access | No access | Test |
| Property microsites | No access | No access | Own | Own | Own | No access | Scoped (review) | All |
| Projects (create, edit, delete) | No access | No access | No access | No access | Own | No access | No access | All |
| Service listings and microsite | Public read | Public read | No access | No access | No access | Own | No access | All |
| Agent KYC / RERA verification page | No access | No access | No access | Own | No access | No access | Review (scoped) | Review |
| Builder verification page | No access | No access | No access | No access | Own | No access | Review (scoped) | Review |
| Service provider verification page | No access | No access | No access | No access | No access | Own | Review (scoped) | Review |
| Leads | No access | Own (as sender) | Own | Own | Own | Own | Scoped | All |
| Approve / reject a new account | No access | No access | No access | No access | No access | No access | Scoped | Test |
| Property verification and approval | No access | No access | No access | No access | No access | No access | Scoped | Test |
| Project verification | No access | No access | No access | No access | No access | No access | Scoped | Test |
| Feature / unfeature a property or project | No access | No access | No access | No access | No access | No access | Scoped | Test |
| Home page lists (trending, elite, featured projects) | No access | No access | No access | No access | No access | No access | No access | Test |
| Employees (create, assign, reset, remove) | No access | No access | No access | No access | No access | No access | No access | Test |
| Users: list, open, suspend, reactivate | No access | No access | No access | No access | No access | No access | Scoped | Test |
| Audit log | No access | No access | No access | No access | No access | No access | Scoped (approval history) | Test |
| Staff Portal `/staff` | No access (login page) | No access | No access | No access | No access | No access | Test | Redirected to admin dashboard |
| Rental management: open | No access | Test | Test | Test | Test | Test | Redirected to `/staff` | Test |
| Rental management: create an organization | No access | No access | Test (approved) | Test (approved) | Test (approved) | No access | No access | Test |
| Rental platform: all organizations | No access | No access | No access | No access | No access | No access | No access | Test |

Cross-checks the suite runs for every role: opening every protected address directly; calling 40 sensitive API endpoints directly; forged and expired tokens; another user's records by id; private document routes without sign-in.

## Rental management roles

Pages (sidebar) and permissions, checked for each role with its own account in one shared organization, plus a second organization that nobody in the first may see.

| Feature (permission) | Owner | Manager | Warden | Accountant | Receptionist | Maintenance | Security |
|---|---|---|---|---|---|---|---|
| Dashboard, properties (view) | Test | Test | Test | Test | Test | Test | Test |
| Enquiries (`lead.view`, `lead.manage`) | Test | Test | No access | No access | Test | No access | No access |
| Tenants (`tenant.view`) | Test | Test | Test | Test | Test | No access | No access |
| Tenants: add, edit (`tenant.manage`) | Test | Test | Test | No access | Test | No access | No access |
| Bookings (`booking.view`) | Test | Test | Test | Test | Test | No access | No access |
| Bookings: create, cancel (`booking.manage`) | Test | Test | No access | No access | Test | No access | No access |
| Property edit (`property.edit`) | Test | Test | No access | No access | No access | No access | No access |
| Floors, rooms, beds (`structure.edit`) | Test | Test | No access | No access | No access | No access | No access |
| Prices and deposits visible (`pricing.view`) | Test | Test | No access | Test | Test | No access | No access |
| Activity history (`activity.view`) | Test | Test | No access | Test | No access | No access | No access |
| Team (`members.manage`) | Test | No access | No access | No access | No access | No access | No access |
| Organization settings (`org.manage`) | Test | No access | No access | No access | No access | No access | No access |
| Create or archive a property (`property.create`, `property.archive`) | Test | No access | No access | No access | No access | No access | No access |
| Another organization's data | No access | No access | No access | No access | No access | No access | No access |

Tenants do not sign in; their data is reached only through the roles above.

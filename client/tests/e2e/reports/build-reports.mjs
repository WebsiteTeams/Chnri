// Builds the role-wise QA reports in docs/qa from the Playwright results file.
// Nothing in a report is typed in by hand except what is in tests/e2e/triage.json
// (a person's classification of a failure) and the static description of each
// role below. Pass / fail / blocked come only from tests/e2e/reports/results.json.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const here = path.dirname(fileURLToPath(import.meta.url));
const e2e = path.resolve(here, '..');
const client = path.resolve(e2e, '../..');
const repo = path.resolve(client, '..');
const out = path.join(repo, 'docs', 'qa');
fs.mkdirSync(out, { recursive: true });

const results = JSON.parse(fs.readFileSync(path.join(here, 'results.json'), 'utf8'));
const env = fs.existsSync(path.join(here, 'environment.json')) ? JSON.parse(fs.readFileSync(path.join(here, 'environment.json'), 'utf8')) : {};
const triage = fs.existsSync(path.join(e2e, 'triage.json')) ? JSON.parse(fs.readFileSync(path.join(e2e, 'triage.json'), 'utf8')) : {};
const logOf = (name) => { const f = path.join(here, 'logs', name); return fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : null; };

/* ------------------------------------------------------------------ roles */
const ROLES = {
  public: { label: 'Public visitor (not signed in)', file: 'PUBLIC_USER_REPORT.md', dashboard: '/ (public site)', account: 'none', permission: 'Browse, search, enquire, register and sign in. No private data, no dashboards.', modules: 'Home, Properties, Projects, Agents, Builders, Services (marketplace and microsites), About, Contact, Register, Login' },
  buyer: { label: 'Buyer', file: 'ROLE_BUYER_REPORT.md', dashboard: '/account/* (no dashboard shell)', account: 'buyer@qa.test', permission: 'Enquire, shortlist, book site visits, manage own account. Cannot post or manage anything.', modules: 'My Enquiries, My Site Visits, Shortlist, Account Settings, Rental Management (only as a team member)' },
  owner: { label: 'Owner', file: 'ROLE_OWNER_REPORT.md', dashboard: '/dashboard', account: 'owner@demo.com', permission: 'Post and manage own properties, microsites and leads; bulk import; rental organization owner.', modules: 'Overview, My Properties, Post Property, Microsites, Leads, Site Visits, Shortlist, Rental Management, Account' },
  agent: { label: 'Agent', file: 'ROLE_AGENT_REPORT.md', dashboard: '/dashboard', account: 'agent@demo.com', permission: 'As an owner, plus KYC and RERA verification.', modules: 'Overview, My Properties, Post Property, Microsites, Leads, Site Visits, Shortlist, Rental Management, Account, Verification' },
  builder: { label: 'Builder', file: 'ROLE_BUILDER_REPORT.md', dashboard: '/dashboard', account: 'builder@demo.com', permission: 'As an owner, plus projects and company verification.', modules: 'Overview, My Properties, Post Property, Microsites, My Projects, Add Project, Leads, Site Visits, Shortlist, Rental Management, Account, Verification' },
  service: { label: 'Service Provider', file: 'ROLE_SERVICE_PROVIDER_REPORT.md', dashboard: '/dashboard', account: 'service@demo.com (and a new provider registered during the run)', permission: 'Service listings and microsites, enquiries, own verification. Cannot post properties or projects.', modules: 'Overview, Verification, My Services, Add Service, Enquiries / Leads, Site Visits, Shortlist, Rental Management, Profile & Business' },
  admin: { label: 'Admin (super admin)', file: 'ROLE_ADMIN_REPORT.md', dashboard: '/dashboard/admin', account: 'admin@demo.com', permission: 'Everything: all users, employees, listings, verification, home page, audit log, rental platform.', modules: 'All dashboard modules plus Admin: Overview, Home Page, Employees, Users, Properties, Applications, Projects, Services, Enquiries, Microsites, Audit Log' },
  employee: { label: 'Employee (staff)', file: 'ROLE_EMPLOYEE_REPORT.md', dashboard: '/staff', account: 'staff@qa.test (owner and agent types assigned)', permission: 'Only the users assigned to them (by type or by name), and through them their listings, leads and documents.', modules: 'Dashboard, Assigned Users, User Verification, Properties Under Verification, Property Verification, Leads, Approval History, Profile' },
  'rental-owner': { label: 'Rental Owner', file: 'ROLE_RENTAL_OWNER_REPORT.md', dashboard: '/rentals', account: 'rental.owner@qa.test', permission: 'Owner of a rental organization: every rental permission, team and settings.', modules: 'Dashboard, Properties, Enquiries, Tenants, Bookings and stays, Team, Organization' },
  'rental-manager': { label: 'Rental Manager', file: 'ROLE_RENTAL_MANAGER_REPORT.md', dashboard: '/rentals', account: 'rental.manager@qa.test', permission: 'Edit properties and structure, bed status, enquiries, bookings, tenants, verification, pricing, activity.', modules: 'Dashboard, Properties, Enquiries, Tenants, Bookings and stays' },
  'rental-warden': { label: 'Rental Warden', file: 'ROLE_RENTAL_WARDEN_REPORT.md', dashboard: '/rentals', account: 'rental.warden@qa.test', permission: 'Bed status and maintenance, view bookings, manage tenants. No prices.', modules: 'Dashboard, Properties, Tenants, Bookings and stays' },
  'rental-accountant': { label: 'Rental Accountant', file: 'ROLE_RENTAL_ACCOUNTANT_REPORT.md', dashboard: '/rentals', account: 'rental.accountant@qa.test', permission: 'View pricing, activity, bookings and tenants. Read only.', modules: 'Dashboard, Properties, Tenants, Bookings and stays' },
  'rental-receptionist': { label: 'Rental Receptionist', file: 'ROLE_RENTAL_RECEPTIONIST_REPORT.md', dashboard: '/rentals', account: 'rental.receptionist@qa.test', permission: 'Enquiries, bookings, tenants and tenant documents; sees pricing.', modules: 'Dashboard, Properties, Enquiries, Tenants, Bookings and stays' },
  'rental-maintenance': { label: 'Rental Maintenance', file: 'ROLE_RENTAL_MAINTENANCE_REPORT.md', dashboard: '/rentals', account: 'rental.maintenance@qa.test', permission: 'Bed maintenance only.', modules: 'Dashboard, Properties' },
  'rental-security': { label: 'Rental Security', file: 'ROLE_RENTAL_SECURITY_REPORT.md', dashboard: '/rentals', account: 'rental.security@qa.test', permission: 'View assigned properties only.', modules: 'Dashboard, Properties' },
};

/* --------------------------------------------------------- read the results */
const strip = (s = '') => String(s).replace(/\x1b\[[0-9;]*m/g, '');
const rel = (p) => (p ? path.relative(repo, p).replace(/\\/g, '/') : '');
const tests = [];
(function walk(suite) {
  for (const spec of suite.specs || []) {
    for (const t of spec.tests || []) {
      const idm = spec.title.match(/^\[([A-Z0-9-]+)\]\s*(.*)$/);
      if (!idm) continue;
      const ann = Object.fromEntries((t.annotations || []).map((a) => [a.type, a.description]));
      const [feature, ...rest] = idm[2].split(' › ');
      const last = t.results[t.results.length - 1] || {};
      const err = strip((last.error?.message || (last.errors || []).map((e) => e.message).join('\n') || '')).split('\n').filter((l) => l.trim()).slice(0, 3).join(' | ').slice(0, 420);
      const attachments = (last.attachments || []).filter((a) => a.path).map((a) => ({ name: a.name, path: rel(a.path), type: a.contentType }));
      let status;
      if (t.status === 'expected') status = 'Passed';
      else if (t.status === 'flaky') status = 'Passed';
      else if (t.status === 'unexpected') status = 'Failed';
      else if (t.status === 'skipped') status = ann.outcome ? ann.outcome : ann.skip || (t.annotations || []).some((a) => a.type === 'skip') ? 'Blocked' : 'Not Executed';
      else status = 'Not Executed';
      const skipReason = (t.annotations || []).find((a) => a.type === 'skip')?.description || ann.reason || (status === 'Not Executed' ? 'An earlier step in the same journey failed, so this step did not run.' : '');
      tests.push({
        id: idm[1], feature, title: rest.join(' › ') || feature, project: t.projectName, status, flaky: t.status === 'flaky',
        role: ann.role || 'public', area: ann.area || 'feature', expected: ann.expected || '', severity: ann.severity || 'Medium', url: ann.url || '',
        error: err, skipReason, attachments, duration: last.duration || 0,
      });
    }
  }
  for (const s of suite.suites || []) walk(s);
})({ suites: results.suites });

const main = tests.filter((t) => t.project === 'chromium');
const cross = tests.filter((t) => t.project !== 'chromium');
const count = (list) => {
  const c = { total: list.length, Passed: 0, Failed: 0, Blocked: 0, 'Not Executed': 0, 'Not Implemented': 0, 'Not Applicable': 0 };
  for (const t of list) c[t.status] = (c[t.status] || 0) + 1;
  const run = c.Passed + c.Failed;
  c.pct = run ? `${((c.Passed / run) * 100).toFixed(1)}%` : 'N/A';
  return c;
};
const esc = (s) => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
const SEV_ORDER = ['Critical', 'High', 'Medium', 'Low', 'Informational'];
const triageOf = (t) => triage[t.id] || null;
const sevOf = (t) => triageOf(t)?.severity || t.severity;
const mark = { Passed: 'Pass', Failed: 'FAIL', Blocked: 'Blocked', 'Not Executed': 'Not executed', 'Not Implemented': 'Not implemented', 'Not Applicable': 'Not applicable' };
const AREA_ORDER = ['auth', 'dashboard', 'navigation', 'feature', 'public', 'service-provider', 'bank-auction', 'security', 'responsive'];
const AREA_LABEL = { auth: 'Authentication', dashboard: 'Dashboard', navigation: 'Navigation', feature: 'Features', public: 'Public pages', 'service-provider': 'Service provider journey', 'bank-auction': 'Bank auction properties', security: 'Permissions and data isolation', responsive: 'Responsive layout' };
const byArea = (list) => [...list].sort((a, b) => AREA_ORDER.indexOf(a.area) - AREA_ORDER.indexOf(b.area) || a.id.localeCompare(b.id, 'en', { numeric: true }));
const actual = (t) => (t.status === 'Passed' ? (t.flaky ? 'As expected (passed on a retry)' : 'As expected') : t.status === 'Failed' ? t.error || 'Failed' : t.skipReason || t.status);

const header = (title, intro) => `# ${title}\n\n_Generated ${new Date().toISOString().slice(0, 16).replace('T', ' ')} UTC from \`client/tests/e2e/reports/results.json\`. ${intro || ''}_\n\n`;
const summaryTable = (c) => `| Total | Passed | Failed | Blocked | Not executed | Pass % |\n|---:|---:|---:|---:|---:|---:|\n| ${c.total} | ${c.Passed} | ${c.Failed} | ${c.Blocked + c['Not Implemented'] + c['Not Applicable']} | ${c['Not Executed']} | ${c.pct} |\n`;

/* --------------------------------------------------------------- role reports */
function failureBlock(t) {
  const tr = triageOf(t);
  const shot = t.attachments.find((a) => a.type === 'image/png' && /fail|other-role/.test(a.name + a.path));
  const trace = t.attachments.find((a) => /trace/.test(a.name) || a.path.endsWith('.zip'));
  return [
    `#### ${t.id}: ${t.feature} › ${t.title}`,
    `- **Page / route:** \`${t.url || 'n/a'}\``,
    `- **Steps to reproduce:** start the app (\`npm run test:e2e:chromium -- -g "${t.id}"\` runs this exact scenario). The scenario: ${t.title.toLowerCase()}.`,
    `- **Expected:** ${t.expected}`,
    `- **Actual:** ${t.error || 'failed'}`,
    `- **Severity:** ${sevOf(t)}${tr ? ` · **Classification:** ${tr.classification}` : ' · **Classification:** not yet triaged'}`,
    `- **Screenshot:** ${shot ? `\`${shot.path}\`` : 'none captured (no browser page was open at failure)'}`,
    `- **Trace:** ${trace ? `\`${trace.path}\`` : 'none (API-level test)'}`,
    `- **Suspected source:** ${tr?.source ? `\`${tr.source}\`` : 'not identified'}`,
    tr?.note ? `- **Note:** ${tr.note}` : '',
    '',
  ].filter((l) => l !== '').join('\n') + '\n';
}

function roleReport(key) {
  const R = ROLES[key];
  const mine = byArea(main.filter((t) => t.role === key));
  const c = count(mine);
  const login = mine.find((t) => /^AUTH-.*-01$/.test(t.id));
  const failed = mine.filter((t) => t.status === 'Failed');
  const sec = mine.filter((t) => t.area === 'security');
  const resp = mine.filter((t) => t.area === 'responsive');
  const crossFor = cross.filter((t) => t.role === key);
  let md = header(`${R.label}: QA report`, 'Chromium results; Firefox and WebKit results for this role are listed in section 6.');

  md += `## 1. Role overview\n\n| | |\n|---|---|\n| Role | ${R.label} |\n| Dashboard route | \`${R.dashboard}\` |\n| Test account | ${R.account} |\n| Login status | ${login ? mark[login.status] + ` (${login.id})` : 'no sign-in test for this role'} |\n| Permission summary | ${R.permission} |\n| Accessible modules | ${R.modules} |\n\n`;

  md += `## 2. Feature-wise test results\n\n`;
  for (const area of AREA_ORDER) {
    const rows = mine.filter((t) => t.area === area);
    if (!rows.length) continue;
    md += `### ${AREA_LABEL[area]}\n\n| Test ID | Feature | Test scenario | Expected result | Actual result | Status |\n|---|---|---|---|---|---|\n`;
    for (const t of rows) md += `| ${t.id} | ${esc(t.feature)} | ${esc(t.title)} | ${esc(t.expected)} | ${esc(actual(t))} | ${mark[t.status]} |\n`;
    md += '\n';
  }
  if (!mine.length) md += '_No test was written or run for this role._\n\n';

  md += `## 3. Role-wise test summary\n\n${summaryTable(c)}\nPass percentage = Passed / (Passed + Failed) × 100. Blocked and not-executed cases are left out of the denominator.\n\n`;

  md += `## 4. Failed test details\n\n`;
  md += (failed.length ? failed.map(failureBlock).join('\n') : '_No test failed for this role._\n') + '\n';

  md += `## 5. Permission testing\n\n`;
  if (sec.length) {
    const sc = count(sec);
    md += `${sec.length} permission and data-isolation scenarios: ${sc.Passed} passed, ${sc.Failed} failed, ${sc.Blocked} blocked.\n\n| Test ID | What was tried | Expected | Actual | Status |\n|---|---|---|---|---|\n`;
    for (const t of sec) md += `| ${t.id} | ${esc(t.feature)}: ${esc(t.title)} | ${esc(t.expected)} | ${esc(actual(t))} | ${mark[t.status]} |\n`;
    md += '\nThe API checks call the server directly with this role\'s own session, without the interface, because hiding a link is not a security boundary.\n\n';
  } else md += '_No permission scenarios are filed under this role._\n\n';

  md += `## 6. UI and responsive results\n\n`;
  if (resp.length) {
    md += `| Screen | Result | Problems found | Screenshots |\n|---|---|---|---|\n`;
    for (const t of resp) {
      const shots = screensFor(key, t.id).map((p) => `\`${p}\``).join('<br>');
      md += `| ${esc(t.feature.replace('Responsive: ', ''))} | ${mark[t.status]} | ${t.status === 'Failed' ? esc(t.error) : 'none'} | ${shots || 'none kept'} |\n`;
    }
    md += '\n';
  } else md += '_This role has no responsive scenario._\n\n';
  if (crossFor.length) {
    md += `**Other browsers** (tests tagged for Firefox and WebKit):\n\n| Test ID | Browser | Status |\n|---|---|---|\n`;
    for (const t of crossFor) md += `| ${t.id} | ${t.project} | ${mark[t.status]}${t.status === 'Failed' ? ': ' + esc(t.error.slice(0, 120)) : ''} |\n`;
    md += '\n';
  }

  const by = (s) => failed.filter((t) => sevOf(t) === s);
  const defects = failed.filter((t) => !/test (problem|defect)|environment|data/i.test(triageOf(t)?.classification || ''));
  const verdict = c.Passed + c.Failed === 0 ? 'Not tested' : by('Critical').length || by('High').length ? 'FAIL: serious problems found' : failed.length ? 'PASS WITH ISSUES' : 'PASS';
  md += `## 7. Final role assessment\n\n**Result: ${verdict}.** ${c.Passed} of ${c.Passed + c.Failed} executed scenarios passed (${c.pct}).\n\n`;
  md += `| Critical | High | Medium | Low | Informational | Blocked |\n|---:|---:|---:|---:|---:|---:|\n| ${by('Critical').length} | ${by('High').length} | ${by('Medium').length} | ${by('Low').length} | ${by('Informational').length} | ${c.Blocked} |\n\n`;
  if (failed.length) {
    md += `**Recommended fixes, most serious first:**\n\n`;
    for (const t of [...failed].sort((a, b) => SEV_ORDER.indexOf(sevOf(a)) - SEV_ORDER.indexOf(sevOf(b)))) md += `- **${sevOf(t)}** ${t.id}: ${triageOf(t)?.fix || triageOf(t)?.note || t.title} ${triageOf(t)?.classification ? `_(${triageOf(t).classification})_` : '_(not yet triaged)_'}\n`;
    md += '\n';
  }
  const blocked = mine.filter((t) => ['Blocked', 'Not Implemented', 'Not Applicable'].includes(t.status));
  if (blocked.length) md += `**Blocked or not applicable:**\n\n${blocked.map((t) => `- ${t.id}: ${t.skipReason}`).join('\n')}\n\n`;
  void defects;
  return { md, c, failed };
}

const screensDir = path.join(here, 'screens');
const screensFor = (role, id) => { const vp = id.split('-').pop(); return fs.existsSync(screensDir) ? fs.readdirSync(screensDir).filter((f) => f.startsWith(role + '-' + vp)).map((f) => rel(path.join(screensDir, f))) : []; };

const perRole = {};
const tested = new Set(main.map((t) => t.role));
for (const key of Object.keys(ROLES).filter((k) => tested.has(k))) {
  const { md, c, failed } = roleReport(key);
  fs.writeFileSync(path.join(out, ROLES[key].file), md);
  perRole[key] = { c, failed };
}

/* ------------------------------------------------------------- bug list */
const allFailed = main.filter((t) => t.status === 'Failed');
const classes = (t) => triageOf(t)?.classification || 'Not yet triaged';
let bugs = header('Bugs and issues', 'Every failed scenario, with severity and what kind of problem it is.');
bugs += `Categories: **Critical** authentication bypass, unauthorized data access or data corruption; **High** a core workflow or a role permission is broken; **Medium** partly broken, or a validation or functional problem; **Low** a small interface problem; **Informational** an observation. Each failure is also classified as an application defect, a test problem, a test environment problem, missing credentials or data, an external integration failure, or a browser limitation. A test is marked *Blocked*, not failed, when something it needs is missing.\n\n`;
bugs += `| Severity | Count |\n|---|---:|\n${SEV_ORDER.map((s) => `| ${s} | ${allFailed.filter((t) => sevOf(t) === s).length} |`).join('\n')}\n\n`;
for (const s of SEV_ORDER) {
  const list = allFailed.filter((t) => sevOf(t) === s);
  if (!list.length) continue;
  bugs += `## ${s} (${list.length})\n\n| ID | Role | Where | What went wrong | Classification | Suspected source |\n|---|---|---|---|---|---|\n`;
  for (const t of list) bugs += `| ${t.id} | ${t.role} | \`${esc(t.url)}\` | ${esc(triageOf(t)?.note || t.error)} | ${esc(classes(t))} | ${triageOf(t)?.source ? '`' + triageOf(t).source + '`' : '-'} |\n`;
  bugs += '\n';
}
if (!allFailed.length) bugs += '_No scenario failed in this run._\n';
fs.writeFileSync(path.join(out, 'BUGS_AND_ISSUES.md'), bugs);

/* -------------------------------------------------------------- security */
const sec = main.filter((t) => t.area === 'security' || t.area === 'auth');
const secC = count(sec);
let sr = header('Security test report', 'Authentication, role-based access control and data isolation, across every role.');
sr += `Scope: sign-in and session handling, every protected page opened directly as every role, every sensitive API endpoint called directly as every role (the interface is bypassed), cross-user data isolation, private document access, forged tokens, throttling, and what the public pages and APIs reveal.\n\n${summaryTable(secC)}\n`;
sr += `## Results by role\n\n| Role | Scenarios | Passed | Failed | Blocked |\n|---|---:|---:|---:|---:|\n`;
for (const key of Object.keys(ROLES)) { const c = count(sec.filter((t) => t.role === key)); if (c.total) sr += `| ${ROLES[key].label} | ${c.total} | ${c.Passed} | ${c.Failed} | ${c.Blocked} |\n`; }
sr += `\n## Failed security scenarios\n\n`;
const secFailed = sec.filter((t) => t.status === 'Failed');
sr += secFailed.length ? secFailed.map(failureBlock).join('\n') : '_No security scenario failed._\n';
sr += `\n## All security scenarios\n\n| Test ID | Role | Scenario | Expected | Status |\n|---|---|---|---|---|\n`;
for (const t of sec) sr += `| ${t.id} | ${t.role} | ${esc(t.feature)}: ${esc(t.title)} | ${esc(t.expected)} | ${mark[t.status]} |\n`;
fs.writeFileSync(path.join(out, 'SECURITY_TEST_REPORT.md'), sr);

/* ------------------------------------------------------------ responsive */
const resp = main.filter((t) => t.area === 'responsive');
let rr = header('Responsive UI report', 'Eight screen sizes, each page of each role.');
rr += `Each scenario opens the role's key pages at one size and checks: no sideways page scroll, no broken image in view, a way to navigate (links or a menu button), and a page that is not empty. Screenshots of every page at 1920 px and 375 px are attached to the results; failing sizes keep a screenshot too.\n\n${summaryTable(count(resp))}\n`;
const vps = [...new Set(resp.map((t) => t.feature.replace('Responsive: ', '')))];
rr += `## Matrix\n\n| Role | ${vps.join(' | ')} |\n|---|${vps.map(() => '---').join('|')}|\n`;
for (const key of Object.keys(ROLES)) {
  const rows = resp.filter((t) => t.role === key);
  if (!rows.length) continue;
  rr += `| ${ROLES[key].label} | ${vps.map((v) => { const t = rows.find((x) => x.feature.endsWith(v)); return t ? mark[t.status] : '-'; }).join(' | ')} |\n`;
}
rr += `\n## Problems found\n\n`;
const rf = resp.filter((t) => t.status === 'Failed');
rr += rf.length ? rf.map((t) => `### ${t.id}: ${t.role}, ${t.feature.replace('Responsive: ', '')}\n\n${t.error.split(' | ').map((l) => `- ${l}`).join('\n')}\n\nScreenshots: ${t.attachments.filter((a) => a.type === 'image/png').slice(0, 4).map((a) => '`' + a.path + '`').join(', ') || 'none'}\n`).join('\n') : '_No layout problem was found._\n';
fs.writeFileSync(path.join(out, 'RESPONSIVE_UI_REPORT.md'), rr);

/* ---------------------------------------------------------------- master */
const total = count(main);
const engines = {};
for (const t of tests) { (engines[t.project] ||= []).push(t); }
const buildLog = logOf('build.log');
const unitLog = logOf('unit-tests.log');
const features = new Set(main.filter((t) => t.area === 'feature' || t.area === 'public' || t.area === 'service-provider').map((t) => t.feature.split(':')[0]));
let m = header('QA master report', 'Playwright end-to-end assessment of the whole application.');
m += `## 1. Overview\n\nA Playwright test suite was installed in \`client/\` and run against a local copy of the application: the real API and the production build of the real client, on a throwaway local database loaded with the demo data. Every role was signed in through the real sign-in endpoint and tested in its own browser session. Tests call the API directly as well as the interface, so permissions are checked at the server and not only in the screen. No production data was touched; the suite refuses any address that is not local.\n\n`;
const ranRoles = Object.keys(perRole).map((k) => ROLES[k].label);
const notRan = Object.keys(ROLES).filter((k) => !perRole[k]).map((k) => ROLES[k].label);
m += `**Scope of this run:** ${ranRoles.join(', ')}. ${notRan.length ? `Tests are written for ${notRan.join(', ')} but were not run for this report, so there are no results to report for them and none are claimed.` : 'Every role was run.'}\n\n`;
m += `## 2. Playwright installation\n\n- \`@playwright/test\` ${env.playwright || ''} added as a dev dependency of \`client/\` (the project has no root package; \`client/\` already holds the front end and its test scripts).\n- Browsers installed: Chromium, Firefox and WebKit.\n- Config: \`client/playwright.config.ts\`. HTML report, JSON results, screenshots, video and trace on failure, retries in CI, base URL from \`E2E_BASE_URL\`, one saved session per role.\n- Scripts: \`test:e2e\`, \`test:e2e:ui\`, \`test:e2e:headed\`, \`test:e2e:chromium\`, \`test:e2e:firefox\`, \`test:e2e:webkit\`, \`test:e2e:report\`, \`test:e2e:reports\` (rebuild these documents).\n\n`;
m += `## 3. Browser versions and environment\n\n| | |\n|---|---|\n| Chromium | ${env.browsers?.chromium || 'n/a'} |\n| Firefox | ${env.browsers?.firefox || 'n/a'} |\n| WebKit | ${env.browsers?.webkit || 'n/a'} |\n| Node | ${env.node || 'n/a'} |\n| Operating system | ${env.os || 'n/a'} |\n| Web | ${env.web || ''} (production build, served locally) |\n| API | ${env.api || ''} (real Express server) |\n| Database | ${env.database || ''} |\n| Run started | ${env.startedAt || ''} |\n\n`;
m += `## 4. Roles found in the code\n\nPortal roles (\`server/src/models/User.js\`): buyer, owner, agent, builder, service, admin, employee. Rental team roles (\`server/src/models/rental.js\`, held through a rental organization, not a portal role): owner of the organization, manager, warden, accountant, receptionist, maintenance, security. Plus the signed-out visitor. There is no separate "super admin" above admin, and tenants are records inside rental management, not people who sign in. Details: \`QA_APPLICATION_INVENTORY.md\` and \`QA_ROLE_PERMISSION_MATRIX.md\`.\n\n`;
m += `## 5. Totals (Chromium)\n\n| Feature modules covered | Total | Passed | Failed | Blocked / n.a. | Not executed | Pass % |\n|---:|---:|---:|---:|---:|---:|---:|\n| ${features.size} | ${total.total} | ${total.Passed} | ${total.Failed} | ${total.Blocked + total['Not Implemented'] + total['Not Applicable']} | ${total['Not Executed']} | ${total.pct} |\n\nPass percentage = Passed / (Passed + Failed) × 100; blocked and not-executed scenarios are left out.\n\n`;
m += `## 6. Role-wise comparison\n\n| Role | Total | Passed | Failed | Blocked | Not run | Pass % | Report |\n|---|---:|---:|---:|---:|---:|---:|---|\n`;
for (const key of Object.keys(perRole)) { const { c } = perRole[key]; m += `| ${ROLES[key].label} | ${c.total} | ${c.Passed} | ${c.Failed} | ${c.Blocked + c['Not Implemented'] + c['Not Applicable']} | ${c['Not Executed']} | ${c.pct} | [${ROLES[key].file}](${ROLES[key].file}) |\n`; }
m += `\n## 7. Other browsers\n\nFirefox and WebKit ran the scenarios tagged for them (sign-in, public pages, each role's dashboard).\n\n| Browser | Scenarios | Passed | Failed |\n|---|---:|---:|---:|\n`;
for (const [name, list] of Object.entries(engines)) { const c = count(list); m += `| ${name} | ${c.total} | ${c.Passed} | ${c.Failed} |\n`; }
const sevList = (s) => allFailed.filter((t) => sevOf(t) === s);
m += `\n## 8. Issues by severity\n\nFull list with classification and suspected source: [BUGS_AND_ISSUES.md](BUGS_AND_ISSUES.md).\n\n`;
for (const s of ['Critical', 'High', 'Medium', 'Low']) {
  const list = sevList(s);
  m += `### ${s} (${list.length})\n\n${list.length ? list.map((t) => `- **${t.id}** (${t.role}): ${triageOf(t)?.note || t.error} _[${classes(t)}]_`).join('\n') : '_None._'}\n\n`;
}
m += `## 9. Security assessment\n\n${secC.Passed} of ${secC.Passed + secC.Failed} authentication and permission scenarios passed. ${secFailed.length ? `Failed: ${secFailed.map((t) => t.id).join(', ')}.` : 'None failed.'} Details: [SECURITY_TEST_REPORT.md](SECURITY_TEST_REPORT.md).\n\n`;
const rc = count(resp);
m += `## 10. Responsive UI assessment\n\n${rc.Passed} of ${rc.Passed + rc.Failed} size-by-role scenarios passed. Details and screenshots: [RESPONSIVE_UI_REPORT.md](RESPONSIVE_UI_REPORT.md).\n\n`;
m += `## 11. Build and existing test results\n\n${buildLog ? '```\n' + strip(buildLog).trim().split('\n').slice(-6).join('\n') + '\n```' : '_No build log was captured._'}\n\n${unitLog ? '```\n' + strip(unitLog).trim() + '\n```' : ''}\n`;
const verdict = sevList('Critical').length ? 'Not ready: at least one critical problem is open.' : sevList('High').length ? 'Usable, with high-priority problems to fix first.' : allFailed.length ? 'Sound, with minor issues.' : 'No failures found in this run.';
m += `## 12. Overall assessment\n\n**${verdict}** ${total.Passed} of ${total.Passed + total.Failed} executed end-to-end scenarios passed.\n\n`;
m += `Not covered by this run (so nothing here says they work): ${[
  'file downloads and exports (no export feature was found besides the Excel import template)',
  'live link previews and any third-party integration (maps, payments, AI assistant: no keys are configured in the test environment)',
  'real email or SMS delivery (none exists in the product)',
  'load and performance',
  'screen-reader behaviour beyond the accessible-name checks',
  'bulk import with a real Excel workbook (the page and the upload rules were checked; the import engine has its own server tests)',
  'the plot-map editor and the microsite builder canvas (covered by the earlier server and unit tests, not by browser tests here)',
].join('; ')}.\n\n`;
m += `## 13. Recommended next actions\n\n`;
const next = [...allFailed].sort((a, b) => SEV_ORDER.indexOf(sevOf(a)) - SEV_ORDER.indexOf(sevOf(b)));
m += next.length ? next.slice(0, 12).map((t, i) => `${i + 1}. **${sevOf(t)}**: ${triageOf(t)?.fix || triageOf(t)?.note || t.title} (${t.id})`).join('\n') : 'None from this run.';
m += `\n\nFixes were not made during testing. Each is a separate step once approved, followed by re-running the affected scenarios.\n\n`;
m += `## 14. How to run and rebuild\n\n\`\`\`\ncd client\nnpm run test:e2e:chromium     # whole suite in Chromium (starts API, builds and serves the client, seeds a local test database)\nnpm run test:e2e              # all three browsers (Firefox and WebKit run the tagged scenarios)\nnpm run test:e2e:report       # open the HTML report\nnpm run test:e2e:reports      # rebuild docs/qa from the last run\n\`\`\`\n\nRequires a local MongoDB on 127.0.0.1:27017. Nothing reads \`server/.env\`.\n`;
fs.writeFileSync(path.join(out, 'QA_MASTER_REPORT.md'), m);
console.log(`Wrote ${Object.keys(perRole).length + 4} reports to ${out}. ${total.total} scenarios: ${total.Passed} passed, ${total.Failed} failed, ${total.Blocked} blocked, ${total['Not Executed']} not executed.`);

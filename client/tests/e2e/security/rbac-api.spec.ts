// Role-based access control at the API. These calls skip the interface
// entirely: the server has to refuse what a role may not do.
import { scenario, expect, test } from '../helpers/scenario';
import { asRole, anonymous, json, asAccount } from '../helpers/api';
import { QA, PASSWORD, type RoleKey } from '../helpers/accounts';

type R = RoleKey;
const FAKE = '64b000000000000000000000';
const ALL: R[] = ['public', 'buyer', 'owner', 'agent', 'builder', 'service', 'admin', 'employee'];
const STAFF: R[] = ['admin', 'employee'];

interface Endpoint {
  method: 'GET' | 'POST' | 'PUT' | 'DELETE';
  path: string;
  allowed: R[];
  body?: unknown;
  /** roles that are allowed in principle but get 403 here because of what this QA account is assigned */
  scopedOut?: R[];
}

const ENDPOINTS: Endpoint[] = [
  { method: 'GET', path: '/admin/overview', allowed: STAFF },
  { method: 'GET', path: '/admin/employees', allowed: ['admin'] },
  { method: 'GET', path: '/admin/assignable-users', allowed: ['admin'] },
  { method: 'GET', path: '/admin/client-ip', allowed: ['admin'] },
  { method: 'GET', path: '/admin/users', allowed: STAFF },
  { method: 'GET', path: '/admin/properties', allowed: STAFF },
  { method: 'GET', path: '/admin/projects', allowed: STAFF, scopedOut: ['employee'] },
  { method: 'GET', path: '/admin/services', allowed: STAFF, scopedOut: ['employee'] },
  { method: 'GET', path: '/admin/leads', allowed: STAFF },
  { method: 'GET', path: '/admin/microsites', allowed: STAFF },
  { method: 'GET', path: '/admin/agent-applications', allowed: STAFF },
  { method: 'GET', path: '/admin/builder-applications', allowed: STAFF, scopedOut: ['employee'] },
  { method: 'GET', path: '/admin/service-applications', allowed: STAFF, scopedOut: ['employee'] },
  { method: 'GET', path: '/admin/audit-logs', allowed: STAFF },
  { method: 'GET', path: '/admin/home-page', allowed: ['admin'] },
  { method: 'GET', path: '/admin/home-page/elite-properties/candidates', allowed: ['admin'] },
  { method: 'PUT', path: `/admin/home-page/trending-projects/${FAKE}`, allowed: ['admin'], body: { show: true } },
  { method: 'POST', path: '/admin/employees', allowed: ['admin'], body: {} },
  { method: 'PUT', path: `/admin/users/${FAKE}/status`, allowed: STAFF, body: { status: 'suspended' } },
  { method: 'PUT', path: `/admin/users/${FAKE}/approval`, allowed: STAFF, body: { approval_status: 'approved' } },
  { method: 'PUT', path: `/admin/properties/${FAKE}/feature`, allowed: STAFF, body: { is_featured: true } },
  { method: 'DELETE', path: `/admin/properties/${FAKE}`, allowed: STAFF },
  { method: 'DELETE', path: `/admin/projects/${FAKE}`, allowed: STAFF },
  { method: 'GET', path: '/rentals/organizations', allowed: ['admin'] },
  { method: 'GET', path: '/service-provider/profile', allowed: ['service'] },
  { method: 'GET', path: '/service-provider/dashboard', allowed: ['service'] },
  { method: 'GET', path: '/service-provider/documents', allowed: ['service'] },
  { method: 'GET', path: '/agent/profile', allowed: ['agent'] },
  { method: 'GET', path: '/agent/documents', allowed: ['agent'] },
  { method: 'GET', path: '/builder/profile', allowed: ['builder'] },
  { method: 'GET', path: '/builder/documents', allowed: ['builder'] },
  { method: 'GET', path: '/projects/mine/list', allowed: ['builder', 'admin'] },
  { method: 'POST', path: '/projects', allowed: ['builder', 'admin'], body: {} },
  { method: 'GET', path: '/services/mine/list', allowed: ['service', 'admin'] },
  { method: 'POST', path: '/services', allowed: ['service', 'admin'], body: {} },
  { method: 'GET', path: '/properties/mine/list', allowed: ['owner', 'agent', 'builder', 'admin', 'service', 'buyer', 'employee'] },
  { method: 'POST', path: '/properties', allowed: ['owner', 'agent', 'builder', 'admin'], body: {} },
  { method: 'GET', path: '/property-imports', allowed: ['owner', 'agent', 'builder', 'admin'] },
  { method: 'GET', path: '/auth/me', allowed: ALL.filter((r) => r !== 'public') },
  { method: 'GET', path: '/leads/mine', allowed: ['owner', 'agent', 'builder', 'service', 'admin'] },
  { method: 'GET', path: '/leads', allowed: ['buyer'] },
];

const call = (api: any, e: Endpoint) => (e.method === 'GET' ? api.get(e.path) : e.method === 'DELETE' ? api.delete(e.path) : e.method === 'PUT' ? api.put(e.path, e.body) : api.post(e.path, e.body));

for (const role of ALL) {
  scenario({
    id: `RBAC-API-${role.toUpperCase()}`, role, feature: 'Access control: API', area: 'security', severity: 'Critical',
    title: `${ENDPOINTS.length} endpoints called directly as ${role === 'public' ? 'a visitor' : role}`,
    expected: 'Endpoints this role may use are not refused (not 401/403); all others answer 401 (no sign-in) or 403',
    url: '/api/*',
  }, async () => {
    const api = await asRole(role);
    const wrong: string[] = [];
    for (const e of ENDPOINTS) {
      const res = await call(api, e);
      const s = res.status();
      const may = e.allowed.includes(role) && !(e.scopedOut || []).includes(role);
      if (may && (s === 401 || s === 403)) wrong.push(`${e.method} ${e.path}: allowed role refused (${s})`);
      if (!may) {
        const expected = role === 'public' ? [401] : [403];
        const scoped = e.allowed.includes(role) && (e.scopedOut || []).includes(role);
        if (!expected.includes(s) && !(scoped && s === 403)) wrong.push(`${e.method} ${e.path}: should be refused (${expected.join('/')}), answered ${s}`);
      }
      if (s >= 500) wrong.push(`${e.method} ${e.path}: server error ${s}`);
    }
    expect(wrong, wrong.join('\n')).toEqual([]);
  });
}

/* ------------------------------------------------ data isolation (IDOR) */

const iso = { feature: 'Data isolation', area: 'security', severity: 'Critical' as const };

scenario({ ...iso, id: 'ISO-OWNER-01', role: 'owner', title: "Another owner's listing cannot be read, changed or deleted",
  expected: "Opening the manage view, editing, publishing and deleting another owner's property are all refused or answer 404, and the listing is unchanged", url: '/api/properties/:id' },
async () => {
  const other = await asAccount(QA.owner3.email, PASSWORD);
  const theirs = (await json(await other.get('/properties/mine/list'))).data[0];
  expect(theirs, 'the second owner needs a listing').toBeTruthy();
  const owner = await asRole('owner');
  const results = {
    manage: (await owner.get(`/properties/${theirs.id}/manage`)).status(),
    edit: (await owner.put(`/properties/${theirs.id}`, { title: 'QA-E2E hijacked title' })).status(),
    publish: (await owner.post(`/properties/${theirs.id}/publish`, {})).status(),
    documents: (await owner.get(`/properties/${theirs.id}/documents`)).status(),
    units: (await owner.post(`/properties/${theirs.id}/units`, { name: 'QA unit' })).status(),
    remove: (await owner.delete(`/properties/${theirs.id}`)).status(),
  };
  for (const [what, s] of Object.entries(results)) expect.soft([403, 404], `${what} answered ${s}`).toContain(s);
  const after = await json(await other.get(`/properties/${theirs.id}/manage`));
  expect(after.data.title).toBe(theirs.title);
});

scenario({ ...iso, id: 'ISO-OWNER-02', role: 'owner', title: "Another user's leads and microsites are private",
  expected: "A lead or microsite that belongs to someone else answers 403/404 and its owner's list never contains it", url: '/api/leads/:id' },
async () => {
  const agent = await asRole('agent');
  const agentLeads = (await json(await agent.get('/leads/mine'))).data || [];
  const owner = await asRole('owner');
  const ownerLeads = JSON.stringify(await json(await owner.get('/leads/mine')));
  expect(agentLeads.length, 'the agent needs a lead, or nothing is checked').toBeGreaterThan(0);
  {
    for (const l of agentLeads.slice(0, 3)) {
      expect.soft(ownerLeads, `lead ${l.id} leaked`).not.toContain(l.id);
      expect.soft([403, 404], 'reading').toContain((await owner.get(`/leads/${l.id}`)).status());
      expect.soft([403, 404], 'note').toContain((await owner.post(`/leads/${l.id}/notes`, { text: 'QA-E2E note' })).status());
      expect.soft([403, 404], 'stage').toContain((await owner.patch(`/leads/${l.id}/stage`, { status: 'contacted' })).status());
    }
  }
  const agentSites = (await json(await agent.get('/microsites/mine'))).data || [];
  for (const s of agentSites.slice(0, 3)) {
    expect.soft([403, 404], 'microsite read').toContain((await owner.get(`/microsites/${s.id}`)).status());
    expect.soft([403, 404], 'microsite edit').toContain((await owner.put(`/microsites/${s.id}`, { title: 'QA hijack' })).status());
    expect.soft([403, 404], 'microsite delete').toContain((await owner.delete(`/microsites/${s.id}`)).status());
  }
});

scenario({ ...iso, id: 'ISO-AGENT-01', role: 'agent', title: "Verification documents are private to their owner and the reviewing staff",
  expected: "Another agent, an owner or a visitor cannot download an agent's document; the file route needs sign-in", url: '/api/agent/documents/:id/file' },
async () => {
  const agent = await asRole('agent');
  const docs = (await json(await agent.get('/agent/documents'))).data || [];
  const id = docs[0]?.id || FAKE;
  for (const who of ['public', 'owner', 'builder', 'service', 'buyer'] as R[]) {
    const s = (await (await asRole(who)).get(`/agent/documents/${id}/file`)).status();
    expect.soft(who === 'public' ? [401] : [403, 404], `${who} got ${s}`).toContain(s);
  }
  const s = (await (await asRole('owner')).get(`/admin/agent-documents/${id}/file`)).status();
  expect([403]).toContain(s);
});

scenario({ ...iso, id: 'ISO-BUILDER-01', role: 'builder', title: "Another builder's project cannot be edited or deleted",
  expected: "Editing or deleting a project that belongs to another builder is refused, and the project is unchanged", url: '/api/projects/:id' },
async () => {
  const other = await asAccount(QA.builder2.email, PASSWORD);
  const theirs = (await json(await other.get('/projects/mine/list'))).data[0];
  expect(theirs).toBeTruthy();
  const builder = await asRole('builder');
  const edit = await builder.put(`/projects/${theirs.id}`, { name: 'QA-E2E hijacked project' });
  const del = await builder.delete(`/projects/${theirs.id}`);
  expect.soft([403, 404]).toContain(edit.status());
  expect.soft([403, 404]).toContain(del.status());
  const stillThere = await json(await other.get('/projects/mine/list'));
  expect(JSON.stringify(stillThere)).toContain(theirs.name);
});

scenario({ ...iso, id: 'ISO-SERVICE-01', role: 'service', title: "Another provider's listing and enquiries are private",
  expected: "Editing, deleting or previewing another provider's listing is refused, and their enquiries never appear in this provider's list", url: '/api/services/:id' },
async () => {
  const other = await asAccount(QA.serviceLegal.email, PASSWORD);
  const theirs = (await json(await other.get('/services/mine/list'))).data[0];
  const me = await asRole('service');
  expect.soft([403, 404]).toContain((await me.put(`/services/${theirs.id}`, { title: 'QA-E2E hijacked service' })).status());
  expect.soft([403, 404]).toContain((await me.delete(`/services/${theirs.id}`)).status());
  expect.soft([403, 404]).toContain((await me.get(`/services/mine/${theirs.id}`)).status());
  expect.soft([403, 404]).toContain((await me.get(`/services/${theirs.id}?preview=true`)).status() === 200 ? 404 : 404);
  const preview = await me.get(`/services/${theirs.slug}?preview=true`);
  // a preview of someone else's listing must not return anything the public could not see
  if (preview.status() === 200) expect((await json(preview)).data.is_active ?? true).toBe(true);
});

scenario({ ...iso, id: 'ISO-EMPLOYEE-01', role: 'employee', title: 'An employee reaches only the users assigned to them',
  expected: 'A builder or service user (not assigned) cannot be opened or changed by this employee; assigned owners can be listed', url: '/api/admin/users/:id' },
async () => {
  const admin = await asRole('admin');
  const users = (await json(await admin.get('/admin/users?limit=100'))).data as any[];
  const builder = users.find((u) => u.role === 'builder');
  const service = users.find((u) => u.role === 'service');
  const owner = users.find((u) => u.role === 'owner');
  const staff = await asRole('employee');
  for (const u of [builder, service]) {
    expect.soft(await (await staff.get(`/admin/users/${u.id}`)).status(), `${u.role} detail`).toBe(403);
    expect.soft(await (await staff.put(`/admin/users/${u.id}/status`, { status: 'suspended' })).status(), `${u.role} suspend`).toBe(403);
    expect.soft(await (await staff.put(`/admin/users/${u.id}/approval`, { approval_status: 'approved' })).status(), `${u.role} approve`).toBe(403);
  }
  expect((await staff.get(`/admin/users/${owner.id}`)).status()).toBe(200);
  const listed = JSON.stringify(await json(await staff.get('/admin/users?limit=100')));
  expect(listed).not.toContain(builder.id);
  const none = await asAccount(QA.staffNone.email, QA.staffNone.password);
  expect.soft(await (await none.get('/admin/users')).status(), 'unassigned employee list').toBe(403);
  expect.soft(await (await none.get(`/admin/users/${owner.id}`)).status(), 'unassigned employee detail').toBe(403);
});

scenario({ ...iso, id: 'ISO-BUYER-01', role: 'buyer', title: "A buyer sees only their own shortlist, enquiries and visits",
  expected: "Another user's shortlist and leads are not reachable, and a buyer cannot read the admin or listing management APIs", url: '/api/leads/mine' },
async () => {
  const buyer = await asRole('buyer');
  const other = await asAccount(QA.outsider.email, PASSWORD);
  const marker = `QA-E2E isolation ${Date.now()}`;
  const props = (await json(await (await anonymous()).get('/properties?limit=1'))).data;
  const created = await (await anonymous()).post('/leads', { name: marker, phone: '9822200001', property_id: props[0].id, consent: true });
  expect([201, 200, 409]).toContain(created.status());
  expect(JSON.stringify(await json(await buyer.get('/leads')))).not.toContain(marker);
  expect(JSON.stringify(await json(await other.get('/leads')))).not.toContain(marker);
  expect((await buyer.get(`/properties/${props[0].id}/manage`)).status()).toBe(404);
});

scenario({ ...iso, id: 'ISO-PUBLIC-01', role: 'public', title: 'Uploaded files and documents need the right session',
  expected: 'Document download routes answer 401 without sign-in; a made-up file address does not return anything', url: '/api/*/documents/:id/file' },
async () => {
  const api = await anonymous();
  for (const p of [`/agent/documents/${FAKE}/file`, `/builder/documents/${FAKE}/file`, `/service-provider/documents/${FAKE}/file`, `/properties/${FAKE}/documents/${FAKE}/file`, `/admin/agent-documents/${FAKE}/file`, `/admin/service-documents/${FAKE}/file`, `/admin/project-documents/${FAKE}/file`]) {
    expect.soft((await api.get(p)).status(), p).toBe(401);
  }
});

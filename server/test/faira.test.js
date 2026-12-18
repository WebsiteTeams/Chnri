const { test, before, after, describe } = require('node:test');
const assert = require('node:assert');
const h = require('./helpers');
const User = require('../src/models/User');
const Notification = require('../src/models/Notification');
const AuditLog = require('../src/models/AuditLog');

let admin, adminTok;
before(async () => { await h.start(); admin = await h.makeUser('admin'); adminTok = await h.login(admin); });
after(() => h.stop());

const PDF = Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(64, 2)]);
const DETAILS = {
  membership_id: 'FAIRA/TN/0042', designation: 'State Secretary',
  board_affiliation: 'State Board', state: 'Tamil Nadu', district: 'Chennai',
};
function form(over = {}, files = {}) {
  const fd = new FormData();
  for (const [k, v] of Object.entries({ ...DETAILS, ...over })) if (v !== undefined) fd.append(k, v);
  const f = { certificate: [PDF, 'application/pdf', 'c.pdf'], id_card: [h.JPEG, 'image/jpeg', 'i.jpg'], photo: [h.PNG, 'image/png', 'p.png'], ...files };
  for (const [k, v] of Object.entries(f)) if (v) fd.append(k, new Blob([v[0]], { type: v[1] }), v[2]);
  return fd;
}
const ids = new Map();
let seq = 0;
async function member(role = 'agent') {
  const u = await h.makeUser(role);
  const tok = await h.login(u);
  seq += 1; ids.set(tok, `FAIRA/TN/${1000 + seq}`);
  return { u, tok };
}
// every member has their own membership id, unless a test says otherwise
const submit = (tok, over, files) => h.api('PUT', '/faira/me', { token: tok, body: form({ membership_id: ids.get(tok), ...over }, files) });
const adm = (m, url, body) => h.api(m, `/admin/faira${url}`, { token: adminTok, body });

describe('submission', () => {
  test('agent and builder can submit; status is pending and independent of account approval', async () => {
    for (const role of ['agent', 'builder']) {
      const { u, tok } = await member(role);
      const r = await submit(tok);
      assert.equal(r.status, 200, r.text);
      assert.equal(r.json.data.status, 'pending');
      assert.equal(r.json.data.certificate.original_name, 'c.pdf');
      assert.ok(!r.text.includes('fileKey') && !r.text.includes('authTag'));
      assert.equal((await User.findById(u._id)).approvalStatus, 'approved');
    }
  });
  test('"No" is recorded as not_member without any FAIRA fields', async () => {
    const { tok } = await member();
    const r = await h.api('POST', '/faira/me/not-member', { token: tok });
    assert.equal(r.json.data.status, 'not_member');
    assert.equal(r.json.data.is_member, false);
  });
  test('required fields, conditional fields and file types are enforced', async () => {
    const { tok } = await member();
    assert.equal((await submit(tok, { membership_id: '' })).status, 422);
    assert.equal((await submit(tok, { designation: 'Other' })).status, 422);
    assert.equal((await submit(tok, { board_affiliation: 'State Board', state: undefined })).status, 422);
    assert.equal((await submit(tok, { board_affiliation: 'District Board', district: undefined })).status, 422);
    assert.equal((await submit(tok, { board_affiliation: 'Other' })).status, 422);
    assert.equal((await submit(tok, {}, { certificate: null })).status, 422);
    assert.equal((await submit(tok, {}, { photo: [PDF, 'image/png', 'p.png'] })).status, 400, 'a PDF is not a profile photo');
    assert.equal((await submit(tok, {}, { certificate: [Buffer.from('<html>hi there friend</html>'), 'application/pdf', 'c.pdf'] })).status, 400, 'bytes decide, not the label');
  });
  test('national board drops state/district; Other designation and board keep custom text', async () => {
    const { tok } = await member();
    const r = await submit(tok, { board_affiliation: 'National Board', state: 'Kerala', designation: 'Other', custom_designation: 'Zonal Lead' });
    assert.equal(r.status, 200, r.text);
    assert.equal(r.json.data.state, null);
    assert.equal(r.json.data.custom_designation, 'Zonal Lead');
    const r2 = await submit(tok, { board_affiliation: 'Other', custom_board_affiliation: 'Coastal Chapter' });
    assert.equal(r2.json.data.custom_board_affiliation, 'Coastal Chapter');
  });
  test('district board needs state and district', async () => {
    const { tok } = await member();
    assert.equal((await submit(tok, { board_affiliation: 'District Board' })).status, 200);
  });
  test('only agents and builders; not owners, buyers or anonymous', async () => {
    for (const role of ['owner', 'buyer']) {
      const { tok } = await member(role);
      assert.equal((await submit(tok)).status, 403);
    }
    assert.equal((await h.api('GET', '/faira/me')).status, 401);
  });
  test('a duplicate membership id is refused across accounts, case-insensitively', async () => {
    const a = await member(); const b = await member('builder');
    assert.equal((await submit(a.tok, { membership_id: 'DUP-100' })).status, 200);
    assert.equal((await submit(b.tok, { membership_id: 'dup-100' })).status, 409);
    // released once rejected
    assert.equal((await adm('POST', `/${a.u._id}/reject`, { reason: 'Photo unreadable' })).status, 200);
    assert.equal((await submit(b.tok, { membership_id: 'dup-100' })).status, 200);
  });
});

describe('admin review', () => {
  test('approve → verified, audited, member notified; reject needs a reason', async () => {
    const { u, tok } = await member();
    await submit(tok);
    assert.equal((await adm('POST', `/${u._id}/reject`, {})).status, 422);
    const ok = await adm('POST', `/${u._id}/approve`);
    assert.equal(ok.status, 200, ok.text);
    assert.equal(ok.json.data.status, 'verified');
    const row = await User.findById(u._id).select('+fairaMembership');
    assert.equal(String(row.fairaMembership.verifiedBy), String(admin._id));
    assert.ok(row.fairaMembership.verifiedAt);
    assert.ok(await AuditLog.findOne({ targetUser: u._id, action: 'faira_approve' }));
    assert.ok(await Notification.findOne({ user: u._id, title: /verified/i }));
    assert.equal((await adm('POST', `/${u._id}/approve`)).status, 409, 'cannot approve twice');
  });
  test('reject shows the reason to the member, who can correct and resubmit', async () => {
    const { u, tok } = await member();
    await submit(tok, { membership_id: 'REJ-1' });
    assert.equal((await adm('POST', `/${u._id}/reject`, { reason: 'Certificate is blurred' })).status, 200);
    const me = (await h.api('GET', '/faira/me', { token: tok })).json.data;
    assert.equal(me.status, 'rejected');
    assert.equal(me.rejection_reason, 'Certificate is blurred');
    assert.ok(await Notification.findOne({ user: u._id, body: /blurred/ }));
    const again = await submit(tok, { membership_id: 'REJ-1' });
    assert.equal(again.json.data.status, 'pending');
    assert.equal(again.json.data.rejection_reason, null);
  });
  test('correction request → member sees instructions → resubmits', async () => {
    const { u, tok } = await member();
    await submit(tok);
    assert.equal((await adm('POST', `/${u._id}/request-correction`, { instructions: 'Upload a clearer ID card' })).status, 200);
    const me = (await h.api('GET', '/faira/me', { token: tok })).json.data;
    assert.equal(me.status, 'correction_required');
    assert.equal(me.correction_instructions, 'Upload a clearer ID card');
    const r = await submit(tok, {}, { id_card: [h.PNG, 'image/png', 'new.png'] });
    assert.equal(r.json.data.status, 'pending');
    assert.equal(r.json.data.id_card.original_name, 'new.png');
  });
  test('summary, list and detail', async () => {
    const s = (await adm('GET', '/summary')).json.data;
    assert.ok(s.total >= 1 && s.verified >= 1 && s.pending >= 1);
    const list = (await adm('GET', '/?status=verified&role=agent')).json;
    assert.ok(list.data.length >= 1 && list.data.every((r) => r.status === 'verified' && r.role === 'agent'));
    const d = (await adm('GET', `/${list.data[0].user_id}`)).json.data;
    assert.ok(d.user.email && d.history.length >= 1);
  });
  test('expire removes verified standing', async () => {
    const { u, tok } = await member();
    await submit(tok); await adm('POST', `/${u._id}/approve`);
    assert.equal((await adm('POST', `/${u._id}/expire`, {})).json.data.status, 'expired');
    assert.equal((await h.api('GET', `/users/${u._id}`)).json.data.faira_member, null);
  });
  test('non-admins (members, employees, anonymous) cannot review', async () => {
    const { u, tok } = await member();
    const other = await member('builder');
    await submit(tok);
    const emp = await h.login(await h.makeUser('employee'));
    for (const t of [tok, other.tok, emp]) {
      assert.equal((await h.api('POST', `/admin/faira/${u._id}/approve`, { token: t })).status, 403);
      assert.equal((await h.api('GET', `/admin/faira/${u._id}`, { token: t })).status, 403);
      assert.equal((await h.api('GET', `/admin/faira/${u._id}/files/certificate`, { token: t })).status, 403);
    }
    assert.equal((await h.api('POST', `/admin/faira/${u._id}/approve`)).status, 401);
    assert.equal((await h.api('GET', '/faira/me/files/certificate', { token: other.tok })).status, 404, 'someone else has no files of yours');
  });
});

describe('privacy and re-verification', () => {
  test('documents are served only to the owner and admins, decrypted, never public', async () => {
    const { u, tok } = await member();
    await submit(tok);
    const own = await h.api('GET', '/faira/me/files/certificate', { token: tok });
    assert.equal(own.status, 200);
    assert.equal(own.headers.get('content-type'), 'application/pdf');
    assert.equal(own.headers.get('cache-control'), 'no-store');
    assert.ok(own.text.startsWith('%PDF-'));
    assert.equal((await h.api('GET', `/admin/faira/${u._id}/files/id_card`, { token: adminTok })).status, 200);
    assert.ok(await AuditLog.findOne({ targetUser: u._id, action: 'faira_view_document' }));
    assert.equal((await h.api('GET', `/admin/faira/${u._id}/files/certificate`)).status, 401);
    assert.equal((await h.api('GET', '/faira/me/files/../../x', { token: tok })).status, 404);
  });
  test('badge: only verified; designation only with consent; no private data ever', async () => {
    const { u, tok } = await member();
    await submit(tok, { show_publicly: 'false' });
    const pub = () => h.api('GET', `/users/${u._id}`);
    for (const to of ['pending']) assert.equal((await pub()).json.data.faira_member, null, to);
    await adm('POST', `/${u._id}/approve`);
    let body = (await pub()).json.data.faira_member;
    assert.deepEqual(body, { verified: true });
    await h.api('PATCH', '/faira/me/consent', { token: tok, body: { show_publicly: true } });
    body = (await pub()).json.data.faira_member;
    assert.equal(body.designation, 'State Secretary');
    assert.equal(body.board_affiliation, 'State Board');
    const raw = (await pub()).text;
    for (const secret of ['FAIRA/TN/', 'fileKey', 'authTag', 'certificate', 'rejection', 'membership_id']) assert.ok(!raw.includes(secret), secret);
    const list = (await h.api('GET', '/users?role=agent')).json.data.find((x) => x.id === String(u._id));
    assert.equal(list.faira_member.verified, true);
    // not in the session payloads either
    const me = await h.api('GET', '/auth/me', { token: tok });
    assert.ok(!me.text.includes('authTag') && !me.text.includes('fileKey'));
  });
  test('changing verified details suspends the badge until re-approved', async () => {
    const { u, tok } = await member();
    await submit(tok); await adm('POST', `/${u._id}/approve`);
    // same details again: nothing changes
    assert.equal((await submit(tok, {}, { certificate: null, id_card: null, photo: null })).json.data.status, 'verified');
    // a different designation: back to pending, badge gone
    const r = await submit(tok, { designation: 'State President' }, { certificate: null, id_card: null, photo: null });
    assert.equal(r.json.data.status, 'pending');
    assert.equal(r.json.data.verified_at, null);
    assert.equal((await h.api('GET', `/users/${u._id}`)).json.data.faira_member, null);
    assert.ok(await AuditLog.findOne({ targetUser: u._id, action: 'faira_reverification' }));
    // replacing a document also counts
    await adm('POST', `/${u._id}/approve`);
    assert.equal((await submit(tok, {}, { photo: [h.PNG, 'image/png', 'new.png'] })).json.data.status, 'pending');
  });
  test('the owner id is never taken from the request', async () => {
    const a = await member(); const b = await member('builder');
    const fd = form({ membership_id: 'OWN-1' }); fd.append('user_id', String(b.u._id)); fd.append('user', String(b.u._id));
    await h.api('PUT', '/faira/me', { token: a.tok, body: fd });
    assert.equal((await h.api('GET', '/faira/me', { token: b.tok })).json.data.status, 'not_member');
    assert.equal((await h.api('GET', '/faira/me', { token: a.tok })).json.data.membership_id, 'OWN-1');
  });
});

describe('home page carousels', () => {
  test('only verified, consenting members appear, by board; photo is public only for them', async () => {
    const nat = await member(); const st = await member('builder'); const hidden = await member(); const pend = await member();
    await h.api('PUT', '/faira/me', { token: nat.tok, body: form({ membership_id: ids.get(nat.tok), board_affiliation: 'National Board', designation: 'National President', show_publicly: 'true' }) });
    await submit(st.tok, { show_publicly: 'true' });
    await submit(hidden.tok, { show_publicly: 'false' });
    await submit(pend.tok, { show_publicly: 'true' });
    for (const m of [nat, st, hidden]) await adm('POST', `/${m.u._id}/approve`);
    const r = (await h.api('GET', '/home/faira-members')).json.data;
    assert.deepEqual(r.national.map((x) => x.id), [String(nat.u._id)]);
    assert.equal(r.national[0].designation, 'National President');
    const stateIds = r.state.map((x) => x.id);
    assert.ok(stateIds.includes(String(st.u._id)));
    for (const m of [hidden, pend, nat]) assert.ok(!stateIds.includes(String(m.u._id)));
    assert.ok(!JSON.stringify(r).includes('FAIRA/TN'), 'no membership ids');
    const photo = await h.api('GET', `/home/faira-members/${nat.u._id}/photo`);
    assert.equal(photo.status, 200);
    assert.equal(photo.headers.get('content-type'), 'image/png');
    for (const m of [hidden, pend]) assert.equal((await h.api('GET', `/home/faira-members/${m.u._id}/photo`)).status, 404);
    assert.equal((await h.api('GET', `/home/faira-members/${nat.u._id}/certificate`)).status, 404);
  });
});

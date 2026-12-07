// Bank auction properties, from the submitter's side: plan and quota, the eight-step
// form, drafts, documents, corrections and what a submitter may touch.
import { scenario, expect, test } from '../helpers/scenario';
import { expectHealthy, field, pathOf, settle } from '../helpers/page';
import { asRole, json } from '../helpers/api';
import { registerFresh, approve } from '../helpers/fresh';
import { PDF, auctionBody, inDays, newSubmitter, readyListing, submittedListing, upload } from '../helpers/bank';

const base = { area: 'bank-auction', feature: 'Bank auction: submitting' };
const remaining = async (api: any) => (await json(await api.get('/bank-auctions/entitlement'))).data.remaining as number;

async function fillStep(page: any, steps: Record<number, () => Promise<void>>, upTo = 8) {
  for (let s = 1; s <= upTo; s += 1) { if (steps[s]) await steps[s](); }
}

scenario({ ...base, role: 'owner', id: 'BA-SUB-01', title: 'My auction listings page and plan', expected: 'The dashboard link opens the page; it shows the plan\'s remaining listings and a button to submit', severity: 'High', url: '/dashboard/bank-auctions' },
  async ({ as }) => {
    const sub = await newSubmitter('owner');
    const page = await as({ token: sub.token });
    await page.goto('/dashboard');
    await page.locator('aside.app-sidebar').getByRole('link', { name: 'Bank Auctions' }).click();
    await page.waitForURL('**/dashboard/bank-auctions');
    await expectHealthy(page);
    await expect(page.getByText(/Your plan allows 500 more/)).toBeVisible();
    await expect(page.getByRole('link', { name: /Submit a new auction property/ })).toBeVisible();
    await expect(page.getByText('You have not submitted a bank auction property yet')).toBeVisible();
  });

scenario({ ...base, role: 'owner', id: 'BA-SUB-02', title: 'No plan means no submission', expected: 'A person without an active plan sees why they cannot submit, and the server refuses a direct request', severity: 'Critical', url: '/dashboard/bank-auction/new' },
  async ({ as }) => {
    const u = await registerFresh('owner', 'noplan');
    await approve(await asRole('admin'), u.id);
    const page = await as({ token: u.token });
    await page.goto('/dashboard/bank-auction/new');
    await expect(page.getByRole('heading', { name: 'You cannot submit a bank auction listing yet' })).toBeVisible();
    await expect(page.getByText(/active plan that includes Bank Auction listings/)).toBeVisible();
    const res = await u.api.post('/bank-auctions', auctionBody());
    expect(res.status()).toBe(403);
    expect((await json(res)).code).toBe('NO_SUBSCRIPTION');
  });

scenario({ ...base, role: 'owner', id: 'BA-SUB-03', title: 'The whole form, from first step to submission', expected: 'All eight steps can be completed; a draft costs no quota; submitting uses exactly one unit and the listing is pending and not public', severity: 'Critical', url: '/dashboard/bank-auction/new' },
  async ({ as }) => {
    test.setTimeout(150_000);
    const sub = await newSubmitter('owner');
    const page = await as({ token: sub.token });
    const b = auctionBody();
    await page.goto('/dashboard/bank-auction/new');
    await expect(page.getByText('Step 1 of 8')).toBeVisible();
    await page.getByRole('radio', { name: /Property owner/ }).click();
    await page.getByRole('button', { name: /Save and continue/ }).click();
    await page.waitForURL(/\/bank-auction\/[0-9a-f]{24}\/edit/);
    const id = page.url().match(/bank-auction\/([0-9a-f]{24})/)![1];
    expect(await remaining(sub.api), 'a draft is free').toBe(500);

    await expect(page.getByText('Step 2 of 8')).toBeVisible();
    await field(page, 'Full name').fill('QA Submitter');
    await field(page, 'Email').fill(sub.email);
    await field(page, /^Mobile number/).fill('9876500001');
    await page.getByRole('button', { name: /^Next/ }).click();
    await field(page, 'Bank name').fill(b.bank.name);
    await field(page, 'Branch name').fill('Adyar branch');
    await page.getByRole('button', { name: /^Next/ }).click();
    await field(page, 'Auction reference number').fill(b.auction.referenceNumber);
    await field(page, 'Notice publication date').fill(b.auction.noticeDate);
    await field(page, 'Auction type').selectOption('E_AUCTION');
    await field(page, 'Official auction platform').fill('Official e-auction portal');
    await field(page, 'Official auction website address').fill('https://auction.example.org/lot/9');
    await field(page, 'Auction date').fill(inDays(40));
    await field(page, 'Auction start time').fill('11:00');
    await page.getByRole('button', { name: /^Next/ }).click();
    await field(page, 'Property title').fill(`QA UI auction flat ${Date.now().toString(36)}`);
    await field(page, 'Category').selectOption('RESIDENTIAL');
    await field(page, 'Property type').selectOption('Apartment');
    await expect(page.getByLabel('Bedrooms')).toBeVisible();
    await field(page, 'State').fill('Tamil Nadu'); await field(page, 'District').fill('Chennai'); await field(page, 'City').fill('Chennai');
    await field(page, 'Pincode').fill('600020'); await field(page, 'Full address').fill('12 Main Road, Adyar');
    await page.getByPlaceholder('…or paste an image URL').fill(b.property.images[0]);
    await page.getByRole('button', { name: /Add$/ }).click();
    await page.getByRole('button', { name: /^Next/ }).click();
    await field(page, /^Reserve price/).fill('5500000');
    await field(page, /^EMD amount/).fill('550000');
    await field(page, 'Possession status').selectOption('PHYSICAL');
    await page.getByRole('button', { name: /^Next/ }).click();
    for (const label of ['Official bank auction notice', 'Sale notice / e-auction notice']) {
      const slot = page.locator('div.card-p').filter({ hasText: label }).filter({ has: page.locator('input[type="file"]') }).first();
      await slot.locator('input[type="file"]').setInputFiles({ name: 'notice.pdf', mimeType: 'application/pdf', buffer: PDF });
      await slot.getByRole('button', { name: /Upload/ }).click();
      await expect(slot.getByText(/Uploaded \(version 1\)/)).toBeVisible();
    }
    await page.getByRole('button', { name: /^Next/ }).click();
    await expect(page.getByRole('heading', { name: 'Review and submit' })).toBeVisible();
    await expect(page.getByText('Everything required is filled in.')).toBeVisible();
    const submit = page.getByRole('button', { name: 'Submit for verification' });
    await expect(submit, 'confirmation is required').toBeDisabled();
    await page.getByLabel(/I confirm these details match/).check();
    await submit.click();
    await page.waitForURL(`**/dashboard/bank-auctions/${id}`);
    await expect(page.getByText('Pending verification')).toBeVisible();
    expect(await remaining(sub.api)).toBe(499);
    const stored = (await json(await sub.api.get(`/bank-auctions/${id}`))).data;
    expect(stored.verificationStatus).toBe('PENDING'); expect(stored.publicationStatus).toBe('UNPUBLISHED');
    expect((await json(await (await asRole('public')).get('/public/bank-auctions?status=all&limit=60'))).data.some((c: any) => c.id === id)).toBe(false);
  });

scenario({ ...base, role: 'owner', id: 'BA-SUB-04', title: 'Drafts save by themselves and can be resumed', expected: 'Typed values are still there after a reload and when the draft is reopened from the list', severity: 'High', url: '/dashboard/bank-auction/:id/edit' },
  async ({ as }) => {
    const sub = await newSubmitter('owner');
    const page = await as({ token: sub.token });
    await page.goto('/dashboard/bank-auction/new');
    await page.getByRole('radio', { name: /^Agent/ }).click();
    await page.getByRole('button', { name: /Save and continue/ }).click();
    await page.waitForURL(/\/edit/);
    await Promise.all([
      page.waitForResponse((r) => r.request().method() === 'PUT' && /bank-auctions\/[0-9a-f]{24}$/.test(r.url()) && (r.request().postData() || '').includes('QA Realty Agency')),
      field(page, 'Company or agency name').fill('QA Realty Agency'),
    ]);
    const sid = page.url().match(/bank-auction\/([0-9a-f]{24})/)![1];
    expect((await json(await sub.api.get(`/bank-auctions/${sid}`))).data.submitter.companyName, 'saved on the server').toBe('QA Realty Agency');
    await page.getByRole('button', { name: /^Next/ }).click();
    await Promise.all([
      page.waitForResponse((r) => r.request().method() === 'PUT' && /bank-auctions\/[0-9a-f]{24}$/.test(r.url()) && (r.request().postData() || '').includes('Autosave Test Bank')),
      field(page, 'Bank name').fill('Autosave Test Bank'),
    ]);
    await page.reload();
    await expect(page.getByText('Step 3 of 8')).toBeVisible();
    await expect(field(page, 'Bank name')).toHaveValue('Autosave Test Bank');
    await page.getByRole('button', { name: /Previous/ }).click();
    await expect(field(page, 'Company or agency name')).toHaveValue('QA Realty Agency');
    await page.goto('/dashboard/bank-auctions');
    await page.getByRole('tab', { name: /Drafts/ }).click();
    await page.getByRole('link', { name: 'Continue' }).first().click();
    await page.waitForURL(/\/edit/);
    await expect(page.getByText(/Step \d of 8/)).toBeVisible();
  });

scenario({ ...base, role: 'owner', id: 'BA-SUB-05', title: 'Clear messages for what is wrong or missing', expected: 'A bad value shows a message and is not saved; the review lists every missing item with a link to its step; submitting stays blocked', severity: 'High', url: '/dashboard/bank-auction/:id/edit' },
  async ({ as }) => {
    const sub = await newSubmitter('owner');
    const page = await as({ token: sub.token });
    await page.goto('/dashboard/bank-auction/new');
    await page.getByRole('button', { name: /Save and continue/ }).click();
    await expect(page.getByText('Choose who is submitting')).toBeVisible();
    await page.getByRole('radio', { name: /Property owner/ }).click();
    await page.getByRole('button', { name: /Save and continue/ }).click();
    await page.waitForURL(/\/edit/);
    const id = page.url().match(/bank-auction\/([0-9a-f]{24})/)![1];
    for (let i = 0; i < 2; i += 1) await page.getByRole('button', { name: /^Next/ }).click();
    await field(page, 'Official auction website address').fill('javascript:alert(1)');
    await expect(page.getByText(/Not saved:/)).toBeVisible({ timeout: 8000 });
    await expect(page.getByText('Enter a web address starting with https://').first()).toBeVisible();
    expect((await json(await sub.api.get(`/bank-auctions/${id}`))).data.auction.url).toBeUndefined();
    await field(page, 'Official auction website address').fill('');
    await page.getByRole('button', { name: /^Next/ }).click();
    await field(page, 'Pincode').fill('12');
    await expect(page.getByText('Pincode has 6 digits').first()).toBeVisible({ timeout: 8000 });
    await field(page, 'Pincode').fill('');
    await page.getByRole('button', { name: /Review/ }).or(page.locator('.ba-steps button').nth(7)).first().click();
    await expect(page.getByText(/items? still needs? your attention|items? still need your attention/)).toBeVisible();
    await expect(page.getByText('Upload the official bank auction notice')).toBeVisible();
    await page.getByLabel(/I confirm these details match/).check();
    await page.getByRole('button', { name: 'Submit for verification' }).click();
    await expect(page.getByText(/Complete \d+ required item/).or(page.getByText(/still need/)).first()).toBeVisible();
    expect(pathOf(page)).toContain('/edit');
  });

scenario({ ...base, role: 'owner', id: 'BA-SUB-06', title: 'Documents: type checks, replacement and privacy', expected: 'A wrong file is refused; a replacement becomes version 2; the stored key never appears; another person cannot download it', severity: 'High', url: '/api/bank-auctions/:id/documents' },
  async () => {
    const sub = await newSubmitter('owner');
    const other = await newSubmitter('owner', 'other');
    const id = await readyListing(sub);
    const text = await sub.api.post(`/bank-auctions/${id}/documents`, undefined, { multipart: { kind: 'SUPPORTING', file: { name: 'a.txt', mimeType: 'text/plain', buffer: Buffer.from('plain text') } } });
    expect(text.status()).toBe(400);
    const fake = await sub.api.post(`/bank-auctions/${id}/documents`, undefined, { multipart: { kind: 'SUPPORTING', file: { name: 'a.pdf', mimeType: 'application/pdf', buffer: Buffer.from('this is not a pdf at all, just text') } } });
    expect(fake.status()).toBe(400);
    const second = await upload(sub.api, id, 'AUCTION_NOTICE', 'replacement.pdf');
    expect((await json(second)).data.version).toBe(2);
    const view = JSON.stringify(await json(await sub.api.get(`/bank-auctions/${id}`)));
    for (const secret of ['fileKey', 'authTag', '"iv"']) expect(view).not.toContain(secret);
    const doc = (await json(await sub.api.get(`/bank-auctions/${id}`))).data.documents[0];
    expect((await sub.api.get(`/bank-auctions/${id}/documents/${doc.id}/file`)).status()).toBe(200);
    expect((await other.api.get(`/bank-auctions/${id}/documents/${doc.id}/file`)).status()).toBe(404);
  });

scenario({ ...base, role: 'owner', id: 'BA-SUB-07', title: 'Corrections: see the comments, fix, resubmit without paying again', expected: 'The submitter sees the reviewer\'s comment on the list and the status page, edits through the form, resubmits, and no second unit is used', severity: 'High', url: '/dashboard/bank-auctions/:id' },
  async ({ as }) => {
    const sub = await newSubmitter('owner');
    const id = await submittedListing(sub);
    const used = await remaining(sub.api);
    const admin = await asRole('admin');
    expect((await admin.post(`/admin/bank-auctions/${id}/request-corrections`, { comments: [{ field: 'financial.reservePrice', comment: 'The reserve price does not match the notice' }] })).status()).toBe(200);
    const page = await as({ token: sub.token });
    await page.goto('/dashboard/bank-auctions');
    await expect(page.getByText(/The reviewer asked for 1 change/)).toBeVisible();
    await page.getByRole('link', { name: 'Status and comments' }).click();
    await expect(page.getByText('The reserve price does not match the notice').first()).toBeVisible();
    await page.getByRole('link', { name: /Edit and resubmit/ }).first().click();
    await expect(page.getByText('The reviewer asked for changes:')).toBeVisible();
    await page.locator('.ba-steps button').nth(5).click();
    await field(page, /^Reserve price/).fill('4800000');
    await expect(page.getByText('All changes saved')).toBeVisible({ timeout: 8000 });
    await page.locator('.ba-steps button').nth(7).click();
    await page.getByLabel(/I confirm these details match/).check();
    await page.getByRole('button', { name: 'Resubmit for verification' }).click();
    await page.waitForURL(`**/dashboard/bank-auctions/${id}`);
    await expect(page.getByText('Pending verification')).toBeVisible();
    expect(await remaining(sub.api), 'no second charge').toBe(used);
    expect((await json(await sub.api.get(`/bank-auctions/${id}`))).data.financial.reservePrice).toBe(4800000);
  });

scenario({ ...base, role: 'owner', id: 'BA-SUB-08', title: 'Changing important details of a live listing', expected: 'A warning names the changed fields; confirming takes the listing off the public site until it is approved again; a small edit does not', severity: 'High', url: '/dashboard/bank-auction/:id/edit' },
  async ({ as }) => {
    const sub = await newSubmitter('owner');
    const id = await submittedListing(sub);
    const { approveListing } = await import('../helpers/bank');
    const { slug } = await approveListing(id);
    const pub = async () => (await (await asRole('public')).get(`/public/bank-auctions/${slug}`)).status();
    expect(await pub()).toBe(200);
    const page = await as({ token: sub.token });
    await page.goto(`/dashboard/bank-auction/${id}/edit`);
    await expect(page.getByText(/This listing is approved and live/)).toBeVisible();
    await page.locator('.ba-steps button').nth(4).click();
    await field(page, 'Description').fill('A small wording change');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect(page.getByText('Changes saved')).toBeVisible();
    expect(await pub(), 'a small edit leaves it live').toBe(200);
    await page.locator('.ba-steps button').nth(5).click();
    await field(page, /^Reserve price/).fill('4100000');
    await page.getByRole('button', { name: 'Save changes' }).click();
    const warning = page.getByRole('dialog');
    await expect(warning.getByText('financial.reservePrice')).toBeVisible();
    await warning.getByRole('button', { name: 'Save and send for verification' }).click();
    await page.waitForURL(`**/dashboard/bank-auctions/${id}`);
    expect(await pub(), 'the new price is not shown before approval').toBe(404);
    await expect(page.getByText('Pending verification')).toBeVisible();
  });

scenario({ ...base, role: 'owner', id: 'BA-SUB-09', title: 'Nobody else can open, change or submit a listing', expected: 'Another person gets "not found" in the form and from every submitter route', severity: 'Critical', url: '/dashboard/bank-auction/:id/edit' },
  async ({ as }) => {
    const owner = await newSubmitter('owner');
    const intruder = await newSubmitter('owner', 'intruder');
    const id = await readyListing(owner);
    const page = await as({ token: intruder.token });
    await page.goto(`/dashboard/bank-auction/${id}/edit`);
    await expect(page.getByText(/Listing not found/)).toBeVisible();
    await page.goto(`/dashboard/bank-auctions/${id}`);
    await expect(page.getByText(/Listing not found/)).toBeVisible();
    for (const [m, p, body] of [['get', ''], ['put', '', { bank: { name: 'X' } }], ['post', '/submit', {}], ['delete', '']] as const) {
      const res = await (intruder.api as any)[m](`/bank-auctions/${id}${p}`, body);
      expect(res.status(), `${m} ${p}`).toBe(404);
    }
    expect(JSON.stringify(await json(await intruder.api.get('/bank-auctions/my-listings')))).not.toContain(id);
  });

scenario({ ...base, role: 'owner', id: 'BA-SUB-10', title: 'Quota: one unit per listing, a refund after rejection, none for a repeat press', expected: 'Submitting twice uses one unit; a rejection gives it back once; two listings racing for the last unit: one wins', severity: 'Critical', url: '/api/bank-auctions/:id/submit' },
  async () => {
    const sub = await newSubmitter('owner');
    const id = await readyListing(sub);
    const [a, b] = await Promise.all([sub.api.post(`/bank-auctions/${id}/submit`, {}), sub.api.post(`/bank-auctions/${id}/submit`, {})]);
    expect([a.status(), b.status()].sort()).toEqual([200, 409]);
    expect(await remaining(sub.api)).toBe(499);
    const admin = await asRole('admin');
    const r = await admin.post(`/admin/bank-auctions/${id}/reject`, { reason: 'The notice is not an official notice' });
    expect((await json(r)).refunded).toBe(true);
    expect(await remaining(sub.api)).toBe(500);
    expect((await admin.post(`/admin/bank-auctions/${id}/reject`, { reason: 'again, same listing' })).status()).toBe(409);
    expect(await remaining(sub.api), 'refunded once').toBe(500);
    // the last unit
    const adminApi = await asRole('admin');
    const small = await json(await adminApi.post('/admin/subscriptions/plans', { name: `One unit ${Date.now().toString(36)}`, bankAuctionListings: true, bankAuctionQuota: 1 }));
    const racer = await registerFresh('owner', 'racer');
    await approve(adminApi, racer.id);
    expect((await adminApi.post('/admin/subscriptions', { userId: racer.id, planId: small.data.id })).status()).toBe(201);
    const [l1, l2] = [await readyListing(racer as any), await readyListing(racer as any)];
    const results = await Promise.all([racer.api.post(`/bank-auctions/${l1}/submit`, {}), racer.api.post(`/bank-auctions/${l2}/submit`, {})]);
    expect(results.map((x) => x.status()).sort()).toEqual([200, 403]);
  });

scenario({ ...base, role: 'owner', id: 'BA-SUB-11', title: 'Bank official: extra details and authorization', expected: 'A bank official must give designation and official contact and upload an authorization letter; the form says so', severity: 'High', url: '/dashboard/bank-auction/new' },
  async ({ as }) => {
    const sub = await newSubmitter('owner', 'official');
    const page = await as({ token: sub.token });
    await page.goto('/dashboard/bank-auction/new');
    await page.getByRole('radio', { name: /Bank official/ }).click();
    await page.getByRole('button', { name: /Save and continue/ }).click();
    await page.waitForURL(/\/edit/);
    await page.getByRole('button', { name: /^Next/ }).click();
    await expect(page.getByRole('heading', { name: /Bank official details/ })).toBeVisible();
    await expect(field(page, 'Designation')).toBeVisible();
    await expect(field(page, 'Official bank email')).toBeVisible();
    await page.locator('.ba-steps button').nth(6).click();
    await expect(page.getByText('Authorization letter from the bank')).toBeVisible();
    const id = page.url().match(/bank-auction\/([0-9a-f]{24})/)![1];
    const res = await sub.api.post(`/bank-auctions/${id}/submit`, {});
    expect(res.status()).toBe(422);
    expect(JSON.stringify(await json(res))).toContain('documents.AUTHORIZATION_LETTER');
    void settle;
  });

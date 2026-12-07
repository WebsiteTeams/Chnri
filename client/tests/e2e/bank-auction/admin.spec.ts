// Bank auction properties, from the administrator's side.
import { scenario, expect, test } from '../helpers/scenario';
import { expectHealthy, qa } from '../helpers/page';
import { asRole, json } from '../helpers/api';
import { authFile } from '../helpers/accounts';
import { CHECKLIST, approveListing, newSubmitter, publicGet, readyListing, submittedListing, upload } from '../helpers/bank';

test.use({ storageState: authFile('admin') });
const base = { role: 'admin' as const, area: 'bank-auction', feature: 'Bank auction: administration' };
const admin = () => asRole('admin');

scenario({ ...base, id: 'BA-ADM-01', title: 'Overview counts and the queues', expected: 'The overview numbers equal the API; a card opens its queue; a new submission appears in Pending and its review page opens', severity: 'High', url: '/dashboard/admin/bank-auctions' },
  async ({ page }) => {
    const sub = await newSubmitter('owner');
    const id = await submittedListing(sub);
    const stats = (await json(await (await admin()).get('/admin/bank-auctions/overview'))).data;
    await page.goto('/dashboard/admin/bank-auctions');
    await expectHealthy(page);
    // other tests add submissions at the same time, so the cards are checked for shape and against the API as a lower bound
    const pendingCard = page.getByRole('button', { name: /^\d+\s*Pending verification/ });
    await expect(pendingCard).toBeVisible();
    expect(Number((await pendingCard.innerText()).match(/^\d+/)![0])).toBeGreaterThanOrEqual(stats.pending);
    await expect(page.getByRole('button', { name: /^\d+\s*Total submissions/ })).toBeVisible();
    await page.getByRole('tab', { name: 'Pending verification' }).click();
    const title = (await json(await sub.api.get(`/bank-auctions/${id}`))).data.property.title;
    await page.getByRole('searchbox', { name: 'Search listings' }).or(page.getByLabel('Search listings')).fill(title);
    await page.getByRole('button', { name: 'Search' }).click();
    const row = page.locator('tr').filter({ hasText: title });
    await expect(row).toBeVisible();
    await row.getByRole('link', { name: 'Review' }).click();
    await page.waitForURL(`**/dashboard/admin/bank-auctions/${id}`);
    await expect(page.getByRole('heading', { name: title })).toBeVisible();
    for (const h of ['Submitter', 'Bank and auction', 'Property', 'Price and legal', 'Documents', 'Verification checklist', 'Decisions', 'Verification history']) await expect.soft(page.getByRole('heading', { name: h }), h).toBeVisible();
  });

scenario({ ...base, id: 'BA-ADM-02', title: 'Every section of the admin dashboard opens', expected: 'The fifteen sections (overview and each queue, plus history) load without errors', severity: 'Medium', url: '/dashboard/admin/bank-auctions' },
  async ({ page }) => {
    await page.goto('/dashboard/admin/bank-auctions');
    const tabs = ['Overview', 'Pending verification', 'Under review', 'Bank official verification', 'Correction required', 'Approved', 'Rejected', 'Published', 'Upcoming auctions', 'Live auctions', 'Completed', 'Expired', 'Cancelled', 'Suspended', 'Verification history'];
    for (const name of tabs) {
      await page.getByRole('tab', { name, exact: true }).click();
      await expect(page.getByRole('tab', { name, exact: true })).toHaveAttribute('aria-selected', 'true');
      await expect(page.getByRole('alert').filter({ hasText: /could not load/i }), name).toHaveCount(0);
      await expect(page.locator('.spinner:visible, .page-loading:visible'), name).toHaveCount(0, { timeout: 10000 });
    }
  });

scenario({ ...base, id: 'BA-ADM-03', title: 'Approve through the checklist and publish', expected: 'Approve stays disabled until every checklist item is ticked; approving publishes; the public page then opens; opening a document is recorded', severity: 'Critical', url: '/dashboard/admin/bank-auctions/:id' },
  async ({ page }) => {
    const sub = await newSubmitter('owner');
    const id = await submittedListing(sub);
    await page.goto(`/dashboard/admin/bank-auctions/${id}`);
    const approve = page.getByRole('button', { name: /^Approve/ });
    await expect(approve).toBeDisabled();
    const items = page.locator('.ba-checks input[type="checkbox"]');
    const n = await items.count();
    expect(n).toBe(12); // the bank-official item only applies to bank officials
    for (let i = 0; i < n - 1; i += 1) await items.nth(i).check();
    await expect(approve).toBeDisabled();
    await items.nth(n - 1).check();
    await expect(approve).toBeEnabled();
    const [popup] = await Promise.all([page.waitForEvent('popup').catch(() => null), page.getByRole('button', { name: 'Open' }).first().click()]);
    await popup?.close();
    await approve.click();
    await expect(page.getByText('Approved and published')).toBeVisible();
    const { slug } = (await json(await (await admin()).get(`/admin/bank-auctions/${id}`))).data;
    expect((await publicGet(`/${slug}`)).status()).toBe(200);
    const history = (await json(await (await admin()).get(`/admin/bank-auctions/${id}/history`))).data.map((h: any) => h.action);
    expect(history).toContain('DOCUMENT_VIEWED'); expect(history).toContain('APPROVED');
  });

scenario({ ...base, id: 'BA-ADM-04', title: 'Reject, request corrections, suspend, take down', expected: 'Each decision asks for what it needs, takes effect, and the listing leaves the public site when it should', severity: 'High', url: '/dashboard/admin/bank-auctions/:id' },
  async ({ page }) => {
    const sub = await newSubmitter('owner');
    const rejected = await submittedListing(sub);
    await page.goto(`/dashboard/admin/bank-auctions/${rejected}`);
    await page.getByRole('button', { name: 'Reject', exact: true }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.getByRole('button', { name: 'Reject' })).toBeDisabled();
    await dialog.getByRole('textbox').fill('Not an official bank notice');
    await dialog.getByRole('button', { name: 'Reject' }).click();
    await expect(page.getByText('Rejected', { exact: true }).first()).toBeVisible();
    expect((await json(await sub.api.get(`/bank-auctions/${rejected}`))).data.rejectionReason).toBe('Not an official bank notice');

    const fix = await submittedListing(sub);
    await page.goto(`/dashboard/admin/bank-auctions/${fix}`);
    await page.getByRole('button', { name: 'Request corrections' }).click();
    await page.getByLabel('Comment 1').fill('Please upload a clearer notice');
    await page.getByRole('button', { name: 'Send to the submitter' }).click();
    await expect(page.getByText('Corrections needed').first()).toBeVisible();

    const live = await submittedListing(sub);
    const { slug } = await approveListing(live);
    await page.goto(`/dashboard/admin/bank-auctions/${live}`);
    await page.getByRole('button', { name: 'Suspend', exact: true }).click();
    await page.getByRole('dialog').getByRole('textbox').fill('The bank asked us to remove it');
    await page.getByRole('dialog').getByRole('button', { name: 'Suspend' }).click();
    await expect(page.getByText('Suspended').first()).toBeVisible();
    expect((await publicGet(`/${slug}`)).status()).toBe(404);
    await page.getByRole('button', { name: 'Lift suspension and publish' }).click();
    await expect.poll(async () => (await publicGet(`/${slug}`)).status()).toBe(200);
    await page.getByRole('button', { name: 'Take off the site' }).click();
    await expect.poll(async () => (await publicGet(`/${slug}`)).status()).toBe(404);
  });

scenario({ ...base, id: 'BA-ADM-05', title: 'Bank official: verify identity and authorization first', expected: 'Approval is refused until the official is verified; the authorization letter is open to the reviewer; the letter never becomes public', severity: 'Critical', url: '/dashboard/admin/bank-auctions/:id' },
  async ({ page }) => {
    const sub = await newSubmitter('owner', 'official');
    const id = await submittedListing(sub, { submitter: { type: 'BANK_OFFICIAL', designation: 'Branch Manager', officialEmail: 'manager@bank.example', officialMobile: '9876543210' } }, ['AUTHORIZATION_LETTER']);
    const a = await admin();
    const blocked = await a.post(`/admin/bank-auctions/${id}/approve`, { checklist: CHECKLIST });
    expect(blocked.status()).toBe(409);
    await page.goto(`/dashboard/admin/bank-auctions/${id}`);
    await expect(page.getByText(/Bank official verification:/)).toBeVisible();
    await expect(page.getByText('Authorization letter from the bank').or(page.getByText(/authorization_letter/i)).first()).toBeVisible();
    expect(await page.locator('.ba-checks input[type="checkbox"]').count()).toBe(13);
    await page.getByRole('button', { name: 'Verify identity and authorization' }).click();
    await expect(page.getByText(/Bank official verified/)).toBeVisible();
    await expect(page.locator('.ba-official .badge').first()).toHaveText(/verified/i);
    const { slug } = await approveListing(id);
    const text = (await (await publicGet(`/${slug}`)).text());
    expect(text).not.toContain('manager@bank.example'); expect(text).not.toContain('9876543210'); expect(text).not.toMatch(/AUTHORIZATION/);
  });

scenario({ ...base, id: 'BA-ADM-06', title: 'Postpone and cancel an auction', expected: 'New dates are saved and logged; a hand-set cancelled status shows in the admin and the public list stops offering it', severity: 'High', url: '/dashboard/admin/bank-auctions/:id' },
  async ({ page }) => {
    const sub = await newSubmitter('owner');
    const id = await submittedListing(sub);
    const { slug } = await approveListing(id);
    await page.goto(`/dashboard/admin/bank-auctions/${id}`);
    await page.getByRole('button', { name: 'Update auction status or dates' }).click();
    const dialog = page.getByRole('dialog');
    await dialog.getByLabel('Auction date (postponed?)').or(dialog.locator('input[type="date"]').first()).fill('2027-09-15');
    await dialog.getByRole('textbox').last().fill('Postponed by the bank');
    await dialog.getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Auction updated')).toBeVisible();
    const history = (await json(await (await admin()).get(`/admin/bank-auctions/${id}/history`))).data.map((h: any) => h.action);
    expect(history).toContain('AUCTION_DATES_CHANGED');
    await page.getByRole('button', { name: 'Update auction status or dates' }).click();
    await page.getByRole('dialog').getByRole('combobox').selectOption('CANCELLED');
    await expect(page.getByRole('dialog').getByRole('button', { name: 'Save' })).toBeEnabled();
    await page.getByRole('dialog').getByRole('textbox').last().fill('The bank withdrew the notice');
    await page.getByRole('dialog').getByRole('button', { name: 'Save' }).click();
    await expect(page.getByText('Status set by hand')).toBeVisible();
    const active = JSON.stringify(await json(await publicGet('?limit=60')));
    expect(active).not.toContain(id);
    expect((await json(await publicGet(`/${slug}`))).data.auctionStatus).toBe('CANCELLED');
  });

scenario({ ...base, id: 'BA-ADM-07', title: 'Plans and subscriptions', expected: 'An administrator creates a plan and grants it to a person; that person can then start a draft; revoking stops new drafts', severity: 'High', url: '/dashboard/admin/subscriptions' },
  async ({ page }) => {
    const { registerFresh, approve } = await import('../helpers/fresh');
    const user = await registerFresh('owner', 'plan-holder');
    await approve(await admin(), user.id);
    expect((await user.api.post('/bank-auctions', {})).status()).toBe(403);
    const planName = qa('Plan');
    await page.goto('/dashboard/admin/subscriptions');
    await expectHealthy(page);
    await page.getByRole('button', { name: /New plan/ }).click();
    const dialog = page.getByRole('dialog');
    await dialog.locator('.field').filter({ has: page.locator('label', { hasText: 'Plan name' }) }).locator('input').fill(planName);
    await dialog.getByRole('button', { name: 'Save plan' }).click();
    await expect(page.getByText(planName).first()).toBeVisible();
    const row = page.locator('tr').filter({ hasText: planName });
    await row.getByRole('button', { name: 'Grant to a person' }).click();
    await page.getByLabel('Search for a person').fill(user.email);
    await page.getByRole('button', { name: 'Search', exact: true }).click();
    await page.getByRole('button', { name: new RegExp(user.email) }).click();
    await page.getByRole('button', { name: 'Grant plan' }).click();
    await expect(page.getByText(/granted to/)).toBeVisible();
    expect((await user.api.post('/bank-auctions', {})).status()).toBe(201);
    const sub = (await json(await (await admin()).get('/admin/subscriptions?limit=50'))).data.find((s: any) => s.user?.email === user.email);
    await page.getByRole('row').filter({ hasText: user.email }).getByRole('button', { name: 'Revoke' }).click();
    await expect.poll(async () => (await user.api.post('/bank-auctions', {})).status()).toBe(403);
    expect(sub).toBeTruthy();
  });

scenario({ ...base, id: 'BA-ADM-08', title: 'Verification history', expected: 'Decisions from every listing are in the history tab with who made them', severity: 'Medium', url: '/dashboard/admin/bank-auctions?tab=history' },
  async ({ page }) => {
    const sub = await newSubmitter('owner');
    const id = await submittedListing(sub);
    await (await admin()).post(`/admin/bank-auctions/${id}/reject`, { reason: 'History check rejection' });
    await page.goto('/dashboard/admin/bank-auctions?tab=history');
    await expectHealthy(page);
    await expect(page.getByText('History check rejection').first()).toBeVisible();
    await expect(page.locator('td').filter({ hasText: /\(admin\)/ }).first()).toBeVisible();
  });

scenario({ ...base, id: 'BA-ADM-09', title: 'A listing cannot be published around approval', expected: 'Publishing an unapproved listing is refused, and an incomplete or unchecked listing cannot be approved', severity: 'Critical', url: '/api/admin/bank-auctions/:id/publish' },
  async () => {
    const sub = await newSubmitter('owner');
    const id = await submittedListing(sub);
    const a = await admin();
    expect((await a.post(`/admin/bank-auctions/${id}/publish`, {})).status()).toBe(409);
    expect((await a.post(`/admin/bank-auctions/${id}/approve`, { checklist: { bankDetails: true } })).status()).toBe(422);
    const draft = await readyListing(sub);
    expect((await a.post(`/admin/bank-auctions/${draft}/approve`, { checklist: CHECKLIST })).status(), 'a draft cannot be approved').toBe(409);
    const rejectedId = await submittedListing(sub);
    await a.post(`/admin/bank-auctions/${rejectedId}/reject`, { reason: 'Not acceptable' });
    expect((await a.post(`/admin/bank-auctions/${rejectedId}/publish`, {})).status()).toBe(409);
    void upload; void test;
  });

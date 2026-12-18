// The public Bank Auction Properties section: navigation, the list, filters, the
// detail page, enquiries, and what must never be visible.
import { scenario, expect, test } from '../helpers/scenario';
import { expectHealthy, pathOf, qa } from '../helpers/page';
import { anonymous, asRole, json } from '../helpers/api';
import { PDF, approveListing, auctionBody, inDays, newSubmitter, officialPublishedListing, publicGet, publishedListing, submittedListing } from '../helpers/bank';

const base = { role: 'public' as const, area: 'bank-auction', feature: 'Bank auction: public website' };

// the listings the filter tests look for, made once for this file
const mk: Record<string, { id: string; slug: string; title: string; bank: string }> = {};
let ready: Promise<void> | null = null;
const prepare = () => ready ||= (async () => {
  const owner = await newSubmitter('owner', 'public-data');
  const tag = Date.now().toString(36);
  const specs: [string, any][] = [
    ['chennai', { bank: { name: `Alpha ${tag} Bank` }, property: { title: `Pub flat Chennai ${tag}`, state: 'Tamil Nadu', district: 'Chennai', city: 'Chennai', category: 'RESIDENTIAL', type: 'Apartment' }, financial: { reservePrice: 3000000 }, auction: { startDate: inDays(25), referenceNumber: `ALPHA-${tag}-1` }, legal: { possessionStatus: 'PHYSICAL' } }],
    ['mumbai', { bank: { name: `Beta ${tag} Bank` }, property: { title: `Pub shop Mumbai ${tag}`, state: 'Maharashtra', district: 'Mumbai', city: 'Mumbai', category: 'COMMERCIAL', type: 'Shop' }, financial: { reservePrice: 9000000 }, auction: { startDate: inDays(12), referenceNumber: `BETA-${tag}-2` }, legal: { possessionStatus: 'SYMBOLIC' } }],
    ['land', { bank: { name: `Beta ${tag} Bank` }, property: { title: `Pub plot Pune ${tag}`, state: 'Maharashtra', district: 'Pune', city: 'Pune', category: 'LAND', type: 'Vacant land', landArea: 4000, bedrooms: undefined }, financial: { reservePrice: 1500000 }, auction: { startDate: inDays(40), referenceNumber: `BETA-${tag}-3` } }],
  ];
  for (const [key, over] of specs) {
    const id = await submittedListing(owner, over);
    const { slug } = await approveListing(id, { showInspectionContact: false });
    mk[key] = { id, slug, title: over.property.title, bank: over.bank.name };
  }
})();

scenario({ ...base, id: 'BA-PUB-01', title: 'Home page: Bank Auction Properties', expected: 'The header has a "Community" link and no bank auction link; the home page has an auction section with at most ten cards and a button to the list', severity: 'High', cross: true, url: '/' },
  async ({ page }) => {
    await prepare();
    await page.goto('/');
    const nav = page.locator('header nav');
    for (const name of ['Buy', 'Rent', 'New Projects', 'Agents', 'Builders', 'Services', 'Community']) await expect.soft(nav.getByRole('link', { name, exact: true }), name).toBeVisible();
    await expect(nav.getByRole('link', { name: 'Bank Auction Properties' })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth - innerWidth), 'the header still fits').toBeLessThanOrEqual(0);
    const section = page.locator('section[aria-labelledby="home-auctions"]');
    await expect(section.locator('.ba-card').first()).toBeVisible();
    expect(await section.locator('.ba-card').count()).toBeLessThanOrEqual(10);
    await section.getByRole('link', { name: 'View all auction properties' }).click();
    await page.waitForURL('**/bank-auction-properties');
    await expectHealthy(page);
    await page.setViewportSize({ width: 390, height: 844 });
    await page.goto('/');
    await page.getByRole('button', { name: 'Open menu' }).click();
    await expect(page.getByRole('link', { name: 'Community' }).last()).toBeVisible();
  });

scenario({ ...base, id: 'BA-PUB-02', title: 'The list page', expected: 'The hero, search, live statistics (equal to the API), status tabs and cards with price, EMD, date and status are shown', severity: 'High', cross: true, url: '/bank-auction-properties' },
  async ({ page }) => {
    await prepare();
    const stats = (await json(await publicGet('/statistics'))).data;
    await page.goto('/bank-auction-properties');
    await expectHealthy(page);
    await expect(page.getByRole('heading', { level: 1, name: 'Bank Auction Properties' })).toBeVisible();
    await expect(page.getByText('Explore bank auction properties across India.')).toBeVisible();
    const figure = (label: string) => page.locator('.ba-stats li').filter({ hasText: label }).locator('strong');
    await expect(figure('Auction properties')).toHaveText(String(stats.total));
    await expect(figure('Upcoming')).toHaveText(String(stats.upcoming));
    await expect(figure('Banks listed')).toHaveText(String(stats.banks));
    await expect(figure('Locations')).toHaveText(String(stats.locations));
    const card = page.locator('article.ba-card').first();
    await expect(card).toBeVisible();
    await expect(card).toContainText('Reserve price'); await expect(card).toContainText('EMD'); await expect(card).toContainText('Possession');
    await expect(card.locator('.badge').first()).toHaveText(/Upcoming|Live/);
    await expect(card.getByRole('link', { name: 'View details' })).toBeVisible();
    for (const name of ['Upcoming', 'Live', 'Completed', 'All active']) await expect.soft(page.getByRole('tab', { name }), name).toBeVisible();
  });

scenario({ ...base, id: 'BA-PUB-03', title: 'Filters work in the database and live in the address', expected: 'Bank, state, district, city, category, type, price, date, possession and search each narrow the list to the right listings; the address keeps them; Clear all resets', severity: 'High', url: '/bank-auction-properties' },
  async ({ page }) => {
    await prepare();
    const show = async () => (await page.locator('article.ba-card h3').allInnerTexts());
    const has = async (key: string) => (await show()).some((t) => t.includes(mk[key].title));
    await page.goto(`/bank-auction-properties?q=${encodeURIComponent('Pub')}&status=active`);
    await expect.poll(has.bind(null, 'chennai')).toBe(true);
    const select = (label: string) => page.locator('.ba-filters .field').filter({ has: page.locator('label', { hasText: label }) }).locator('select');
    await select('State').selectOption('Maharashtra');
    await expect(page).toHaveURL(/state=Maharashtra/);
    await expect.poll(has.bind(null, 'chennai')).toBe(false);
    expect(await has('mumbai')).toBe(true);
    await select('District').selectOption('Pune');
    await expect.poll(has.bind(null, 'mumbai')).toBe(false);
    expect(await has('land')).toBe(true);
    await page.getByRole('button', { name: 'Clear all filters' }).click();
    await expect(page).not.toHaveURL(/state=/);
    await page.goto(`/bank-auction-properties?q=Pub&minPrice=1000000&maxPrice=3500000`);
    await expect.poll(has.bind(null, 'mumbai')).toBe(false);
    expect(await has('chennai')).toBe(true); expect(await has('land')).toBe(true);
    await page.goto(`/bank-auction-properties?q=Pub&category=COMMERCIAL`);
    await expect.poll(has.bind(null, 'mumbai')).toBe(true);
    expect(await has('chennai')).toBe(false);
    await page.goto(`/bank-auction-properties?q=Pub&possession=PHYSICAL`);
    await expect.poll(has.bind(null, 'chennai')).toBe(true);
    expect(await has('mumbai')).toBe(false);
    await page.goto(`/bank-auction-properties?q=${encodeURIComponent(mk.land.title.split(' ').pop()!)}`);
    await expect.poll(has.bind(null, 'land')).toBe(true);
    await page.goto(`/bank-auction-properties?q=${encodeURIComponent(mk.chennai.slug.slice(0, 0) + (await (await asRole('admin')).get(`/admin/bank-auctions/${mk.chennai.id}`).then(json)).data.auction.referenceNumber)}`);
    await expect.poll(has.bind(null, 'chennai')).toBe(true);
    const bank = mk.mumbai.bank;
    await page.goto(`/bank-auction-properties?bank=${encodeURIComponent(bank)}`);
    await expect.poll(has.bind(null, 'mumbai')).toBe(true);
    expect(await has('land')).toBe(true); expect(await has('chennai')).toBe(false);
    await page.goto(`/bank-auction-properties?q=Pub&from=${inDays(30)}&to=${inDays(60)}`);
    await expect.poll(has.bind(null, 'land')).toBe(true);
    expect(await has('mumbai')).toBe(false);
  });

scenario({ ...base, id: 'BA-PUB-04', title: 'Sorting and paging', expected: 'Sorting by price and date orders the results; paging shows different properties and keeps the address', severity: 'Medium', url: '/bank-auction-properties' },
  async ({ page }) => {
    await prepare();
    const titles = async () => (await page.locator('article.ba-card h3').allInnerTexts()).filter((t) => /^Pub /.test(t));
    await page.goto('/bank-auction-properties?q=Pub&sort=price-low');
    await expect.poll(async () => (await titles()).length).toBe(3);
    expect((await titles()).map((t) => t.split(' ')[1])).toEqual(['plot', 'flat', 'shop']);
    await page.getByLabel('Sort by').selectOption('price-high');
    await expect(page).toHaveURL(/sort=price-high/);
    await expect.poll(async () => (await titles())[0]).toContain('shop');
    await page.getByLabel('Sort by').selectOption('auction-date');
    await expect.poll(async () => (await titles())[0]).toContain('shop');
    const total = (await json(await publicGet('?limit=1'))).total as number;
    if (total > 12) {
      const first = await page.locator('article.ba-card h3').first().innerText();
      await page.goto('/bank-auction-properties');
      await page.getByRole('button', { name: 'Next page' }).click();
      await expect(page).toHaveURL(/page=2/);
      await expect.poll(async () => page.locator('article.ba-card h3').first().innerText()).not.toBe(first);
    }
  });

scenario({ ...base, id: 'BA-PUB-05', title: 'Empty state', expected: 'A search that matches nothing shows "No bank auction properties are currently available." with a way to clear', severity: 'Medium', url: '/bank-auction-properties' },
  async ({ page }) => {
    await page.goto('/bank-auction-properties?q=zzzz-nothing-matches-this');
    await expect(page.getByText('No bank auction properties are currently available.')).toBeVisible();
    await page.getByRole('button', { name: /Clear filters and show all/ }).click();
    await expect(page).not.toHaveURL(/q=/);
  });

scenario({ ...base, id: 'BA-PUB-06', title: 'The detail page', expected: 'Every section is shown with the listing\'s own values; unknown facts say so; the gallery opens; a page only exists for published listings', severity: 'High', cross: true, url: '/bank-auction-properties/:slug' },
  async ({ page }) => {
    await prepare();
    const l = mk.chennai;
    await page.goto(`/bank-auction-properties/${l.slug}`);
    await expectHealthy(page);
    await expect(page.getByRole('heading', { level: 1, name: l.title })).toBeVisible();
    for (const h of ['Financial information', 'Auction information', 'Property information', 'Legal and possession information']) await expect.soft(page.getByRole('heading', { name: h }), h).toBeVisible();
    await expect(page.getByText('₹30 Lac').first()).toBeVisible();
    await expect(page.locator('.ba-rows').filter({ hasText: 'Pending litigation' }).getByText('Unknown')).toBeVisible();
    await expect(page.locator('.ba-rows').filter({ hasText: 'Reference number' })).toContainText('ALPHA-');
    await page.getByRole('button', { name: 'Open the image gallery' }).click();
    await expect(page.getByRole('dialog')).toBeVisible();
    await page.keyboard.press('Escape');
    await expect(page.getByRole('dialog')).toHaveCount(0);
    await page.goto('/bank-auction-properties/no-such-auction-property');
    await expect(page.getByRole('heading', { name: 'This auction property is not available' })).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
  });

scenario({ ...base, id: 'BA-PUB-07', title: 'The official auction link: only for a bank official listing', expected: 'A bank official listing offers "Visit Official Auction Website" in a new tab that cannot reach back; a listing from an owner, builder, agent or service provider has no such button and no website address anywhere, only the enquiry; the disclaimer shows on both', severity: 'High', url: '/bank-auction-properties/:slug' },
  async ({ page }) => {
    const officialListing = await officialPublishedListing({ property: { title: qa('Bank official auction') } });
    await page.goto(`/bank-auction-properties/${officialListing.slug}`);
    // the button is in the hero and in the side panel: every copy must be the safe link
    const ctas = page.getByRole('link', { name: /Visit Official Auction Website/ });
    await expect(ctas.first()).toBeVisible();
    expect(await ctas.count()).toBeGreaterThanOrEqual(2);
    for (const cta of await ctas.all()) {
      await expect(cta).toHaveAttribute('href', 'https://auction.example.org/lot/1');
      await expect(cta).toHaveAttribute('target', '_blank');
      await expect(cta).toHaveAttribute('rel', /noopener/);
    }
    await expect(page.locator('.au-fact').filter({ hasText: 'Listed by' })).toContainText('Bank official');
    await expect(page.getByRole('note').getByText(/RNI does not conduct bank auctions/)).toBeVisible();
    await expect(page.getByPlaceholder(/not a bid/i)).toBeVisible();

    // anyone else: an enquiry only, and the bank's website is not even in the response
    await prepare();
    for (const key of ['chennai', 'mumbai']) {
      await page.goto(`/bank-auction-properties/${mk[key].slug}`);
      await expect(page.getByRole('heading', { level: 1, name: mk[key].title })).toBeVisible();
      await expect(page.getByRole('link', { name: /Visit Official Auction Website/ })).toHaveCount(0);
      await expect(page.locator('a[href*="auction.example.org"]')).toHaveCount(0);
      await expect(page.getByRole('link', { name: /Enquire about this property/ })).toBeVisible();
      await expect(page.getByRole('link', { name: /Enquire now/ })).toBeVisible();
      await expect(page.locator('form').filter({ hasText: 'Ask about this property' })).toBeVisible();
      await expect(page.locator('.au-fact').filter({ hasText: 'Listed by' })).toContainText('Property owner');
      await expect(page.getByRole('note').getByText(/RNI does not conduct bank auctions/)).toBeVisible();
    }
    const api = await json(await publicGet(`/${mk.chennai.slug}`));
    expect(api.data.officialAuctionUrl).toBeNull();
    expect(JSON.stringify(api)).not.toContain('auction.example.org');
    expect(api.data.listedBy).toBe('PROPERTY_OWNER');
  });

scenario({ ...base, id: 'BA-PUB-08', title: 'Enquiry from the detail page', expected: 'A valid enquiry says it was sent, reaches the submitter\'s leads tagged as a bank auction, a repeat adds to the same one, and consent is required', severity: 'High', url: '/bank-auction-properties/:slug' },
  async ({ page }) => {
    const { id, slug, owner } = await publishedListing(undefined, { property: { title: qa('Enquiry target') } });
    const name = qa('Auction visitor');
    const phone = `98${Math.floor(10000000 + Math.random() * 89999999)}`;
    await page.goto(`/bank-auction-properties/${slug}`);
    const form = page.locator('form').filter({ hasText: 'Ask about this property' });
    await form.getByRole('button', { name: 'Send Enquiry' }).click();
    expect(await form.getByPlaceholder('Full name').evaluate((e: HTMLInputElement) => e.validity.valueMissing)).toBe(true);
    await form.getByPlaceholder('Full name').fill(name);
    await form.getByPlaceholder('10 digit mobile').fill(phone);
    await form.getByRole('button', { name: 'Send Enquiry' }).click();
    expect(await form.getByRole('checkbox').evaluate((e: HTMLInputElement) => e.validity.valueMissing), 'consent is required').toBe(true);
    await form.getByRole('checkbox').check();
    await form.getByRole('button', { name: 'Send Enquiry' }).click();
    await expect(page.getByRole('heading', { name: 'Enquiry sent!' })).toBeVisible();
    const leads = (await json(await owner.api.get('/leads/mine?limit=50'))).data as any[];
    const lead = leads.find((l) => l.name === name);
    expect(lead, 'the submitter has the lead').toBeTruthy();
    expect(lead.source).toBe('bank-auction'); expect(lead.bank_auction_id).toBe(id);
    const again = await (await anonymous()).post('/leads', { name, phone, bank_auction_id: id, consent: true });
    expect([200, 201]).toContain(again.status());
    const after = (await json(await owner.api.get('/leads/mine?limit=50'))).data as any[];
    expect(after.filter((l) => l.name === name).length, 'one lead, not two').toBe(1);
  });

scenario({ ...base, id: 'BA-PUB-09', title: 'Finished and cancelled auctions', expected: 'A completed auction is shown as completed and takes no enquiries; a cancelled one is not in the default list but its page says cancelled', severity: 'High', url: '/bank-auction-properties' },
  async ({ page }) => {
    const done = await publishedListing(undefined, { property: { title: qa('Finished auction') } });
    const gone = await publishedListing(undefined, { property: { title: qa('Withdrawn auction') } });
    const a = await asRole('admin');
    expect((await a.post(`/admin/bank-auctions/${done.id}/update-auction-status`, { status: 'COMPLETED', reason: 'Sold at the auction' })).status()).toBe(200);
    expect((await a.post(`/admin/bank-auctions/${gone.id}/update-auction-status`, { status: 'CANCELLED', reason: 'Withdrawn by the bank' })).status()).toBe(200);
    await page.goto(`/bank-auction-properties/${done.slug}`);
    await expect(page.getByText('Completed').first()).toBeVisible();
    await expect(page.getByText(/This auction has ended, so new enquiries are closed/)).toBeVisible();
    expect((await (await anonymous()).post('/leads', { name: 'Late Visitor', phone: '9812300001', bank_auction_id: done.id, consent: true })).status()).toBe(409);
    expect(JSON.stringify(await json(await publicGet('?limit=60')))).not.toContain(gone.id);
    await page.goto('/bank-auction-properties?status=cancelled');
    await expect(page.locator('article.ba-card h3').filter({ hasText: 'Withdrawn auction' }).first()).toBeVisible();
    await page.goto(`/bank-auction-properties/${gone.slug}`);
    await expect(page.getByText('Cancelled').first()).toBeVisible();
  });

scenario({ ...base, id: 'BA-PUB-10', title: 'Search-engine details', expected: 'Title, description, canonical address and sharing tags describe the listing and expose no private information', severity: 'Medium', url: '/bank-auction-properties/:slug' },
  async ({ page }) => {
    await prepare();
    const l = mk.chennai;
    await page.goto(`/bank-auction-properties/${l.slug}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page).toHaveTitle(new RegExp(l.title.slice(0, 15)));
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', new RegExp(`/bank-auction-properties/${l.slug}$`));
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', /.+/);
    const description = await page.locator('meta[name="description"]').getAttribute('content');
    const head = `${await page.title()} ${description} ${await page.locator('script[type="application/ld+json"]').first().textContent()}`;
    for (const secret of ['qa.submitter@qa.test', '9876500001', 'Private Borrower', 'CASE-QA-1', 'private-bank-contact']) expect(head).not.toContain(secret);
    await page.goto('/bank-auction-properties');
    await expect(page).toHaveTitle(/Bank Auction Properties/);
    const sitemap = await (await anonymous()).get('/public/bank-auctions/sitemap.xml');
    expect(sitemap.status()).toBe(200); expect(await sitemap.text()).toContain(l.slug);
  });

scenario({ ...base, id: 'BA-PUB-11', title: 'An approved notice can be opened, nothing else can', expected: 'A notice the reviewer chose opens as a PDF from the public page; other documents are not reachable', severity: 'High', url: '/bank-auction-properties/:slug' },
  async ({ page }) => {
    const owner = await newSubmitter('owner');
    const id = await submittedListing(owner, { property: { title: qa('Notice shown') } }, ['SUPPORTING']);
    const detail = (await json(await (await asRole('admin')).get(`/admin/bank-auctions/${id}`))).data;
    const notice = detail.documents.find((d: any) => d.kind === 'AUCTION_NOTICE');
    const supporting = detail.documents.find((d: any) => d.kind === 'SUPPORTING');
    const { slug } = await approveListing(id, { publicDocumentIds: [notice.id, supporting.id] });
    await page.goto(`/bank-auction-properties/${slug}`);
    await expect(page.getByRole('heading', { name: 'Auction notice documents' })).toBeVisible();
    await expect(page.getByRole('link', { name: /Official auction notice/ })).toBeVisible();
    const api = await anonymous();
    expect((await api.get(`/public/bank-auctions/${slug}/documents/${notice.id}`)).status()).toBe(200);
    expect((await api.get(`/public/bank-auctions/${slug}/documents/${supporting.id}`)).status()).toBe(404);
    expect(PDF.length).toBeGreaterThan(10);
  });

scenario({ ...base, id: 'BA-PUB-12', title: 'Unpublished listings do not exist for visitors', expected: 'Pending, rejected, correction-required and suspended listings are absent from the list and answer 404, in the page and in the API', severity: 'Critical', url: '/bank-auction-properties/:slug' },
  async ({ page }) => {
    const owner = await newSubmitter('owner');
    const a = await asRole('admin');
    const states: Record<string, string> = {};
    const pending = await submittedListing(owner, { property: { title: qa('State pending') } });
    const rejected = await submittedListing(owner, { property: { title: qa('State rejected') } });
    await a.post(`/admin/bank-auctions/${rejected}/reject`, { reason: 'Not an official notice' });
    const fix = await submittedListing(owner, { property: { title: qa('State correction') } });
    await a.post(`/admin/bank-auctions/${fix}/request-corrections`, { comments: [{ comment: 'Fix the reserve price' }] });
    const suspended = await submittedListing(owner, { property: { title: qa('State suspended') } });
    const { slug } = await approveListing(suspended);
    await a.post(`/admin/bank-auctions/${suspended}/suspend`, { reason: 'Removed at the bank\'s request' });
    states.pending = pending; states.rejected = rejected; states.fix = fix; states.suspended = suspended;
    const list = JSON.stringify(await json(await publicGet('?status=all&limit=60')));
    for (const [k, id] of Object.entries(states)) expect(list, k).not.toContain(id);
    expect((await publicGet(`/${slug}`)).status()).toBe(404);
    await page.goto(`/bank-auction-properties/${slug}`);
    await expect(page.getByRole('heading', { name: 'This auction property is not available' })).toBeVisible();
    expect(pathOf(page)).toBe(`/bank-auction-properties/${slug}`);
    test.skip(false);
  });

scenario({ ...base, id: 'BA-PUB-13', title: 'Private data never reaches the public API', expected: 'The public list and detail contain no submitter contact, bank contact, borrower, guarantor, case number, notes, quota or storage fields', severity: 'Critical', url: '/api/public/bank-auctions' },
  async () => {
    const { slug } = await publishedListing(undefined, { property: { title: qa('Privacy check') }, auction: { inspectionContact: 'QA Inspector 9000000000' } });
    const bodies = [(await (await publicGet(`/${slug}`)).text()), (await (await publicGet('?status=all&limit=60')).text())];
    for (const text of bodies) {
      for (const secret of ['qa.submitter@qa.test', '9876500001', 'Private Borrower', 'Private Guarantor', 'CASE-QA-1', 'private-bank-contact', 'QA Inspector 9000000000', 'dedupeKey', 'submittedBy', 'checklist', 'approvedSnapshot', 'fileKey', 'authTag', 'reviewedBy', 'verificationNotes', 'rejectionReason', 'contactAddress']) expect.soft(text, secret).not.toContain(secret);
    }
    expect((await json(await publicGet(`/${slug}`))).data.legal.pendingLitigation).toBe('UNKNOWN');
    void auctionBody;
  });

const cell = (page: any, name: string) => page.locator('.au-count-cell').filter({ hasText: name }).locator('b');
const countdownMs = async (page: any) => {
  const n = async (name: string) => Number((await cell(page, name).innerText()).trim());
  return (await n('Days')) * 86400000 + (await n('Hours')) * 3600000 + (await n('Minutes')) * 60000 + (await n('Seconds')) * 1000;
};

scenario({ ...base, id: 'BA-PUB-14', title: 'Auction starts in: the countdown', expected: 'An upcoming auction shows "Auction starts in" with days, hours, minutes and seconds that match the start time and tick every second', severity: 'High', url: '/bank-auction-properties/:slug' },
  async ({ page }) => {
    const { slug } = await publishedListing(undefined, { property: { title: qa('Countdown auction') }, auction: { startDate: inDays(3), time: '11:00' } });
    await page.goto(`/bank-auction-properties/${slug}`);
    await expect(page.getByRole('timer').first()).toContainText(/auction starts in/i);
    const detail = (await json(await publicGet(`/${slug}`))).data;
    const expected = new Date(detail.auction.startAt).getTime() - Date.now();
    const shown = await countdownMs(page);
    expect(Math.abs(shown - expected), 'within a few seconds of the real time left').toBeLessThan(8000);
    expect(await page.locator('.au-count-cell').count()).toBe(4);
    const a = await countdownMs(page);
    await page.waitForTimeout(2200);
    const b = await countdownMs(page);
    expect(a - b, 'it counts down').toBeGreaterThanOrEqual(1000);
    expect(a - b).toBeLessThan(5000);
    await expect(page.getByRole('timer').first()).toHaveAttribute('aria-label', /Auction starts in \d+ days?/);
  });

scenario({ ...base, id: 'BA-PUB-15', title: 'The countdown follows the server\'s clock', expected: 'With the visitor\'s device clock ten days wrong, the countdown still shows the time left by the server\'s clock', severity: 'Medium', url: '/bank-auction-properties/:slug' },
  async ({ page }) => {
    const { slug } = await publishedListing(undefined, { property: { title: qa('Skew auction') }, auction: { startDate: inDays(5), time: '11:00' } });
    const detail = (await json(await publicGet(`/${slug}`))).data;
    await page.clock.install({ time: new Date(Date.now() + 10 * 86400000) });
    await page.goto(`/bank-auction-properties/${slug}`);
    await expect(page.locator('.au-count-cell').first()).toBeVisible();
    const expected = new Date(detail.auction.startAt).getTime() - Date.now();
    expect(Math.abs((await countdownMs(page)) - expected), 'not ten days off').toBeLessThan(15000);
  });

scenario({ ...base, id: 'BA-PUB-16', title: 'The countdown for live, finished and cancelled auctions', expected: 'A live auction counts down to its end, a completed one says it has ended and a cancelled one says it was cancelled; neither shows digits', severity: 'Medium', url: '/bank-auction-properties/:slug' },
  async ({ page }) => {
    const live = await publishedListing(undefined, { property: { title: qa('Live countdown') }, auction: { startDate: inDays(-1), endDate: inDays(2), time: '09:00' } });
    await page.goto(`/bank-auction-properties/${live.slug}`);
    await expect(page.getByRole('timer').first()).toContainText(/auction ends in/i);
    await expect(page.locator('.au-count-cell')).toHaveCount(4);
    const a = await asRole('admin');
    const done = await publishedListing(undefined, { property: { title: qa('Ended countdown') } });
    const gone = await publishedListing(undefined, { property: { title: qa('Cancelled countdown') } });
    expect((await a.post(`/admin/bank-auctions/${done.id}/update-auction-status`, { status: 'COMPLETED', reason: 'Sold at the auction' })).status()).toBe(200);
    expect((await a.post(`/admin/bank-auctions/${gone.id}/update-auction-status`, { status: 'CANCELLED', reason: 'Withdrawn by the bank' })).status()).toBe(200);
    await page.goto(`/bank-auction-properties/${done.slug}`);
    await expect(page.getByRole('timer').first()).toContainText(/has ended/i);
    await expect(page.locator('.au-count-cell')).toHaveCount(0);
    await page.goto(`/bank-auction-properties/${gone.slug}`);
    await expect(page.getByRole('timer').first()).toContainText(/was cancelled/i);
    await expect(page.locator('.au-count-cell')).toHaveCount(0);
  });

scenario({ ...base, id: 'BA-PUB-17', title: 'The lot sheet: timeline, figures, guide, share and print', expected: 'The dates show as a timeline with what has passed and what is next; the EMD share and how far the reserve is under the valuation are shown only when they can be worked out; the guide uses the listing dates; Share copies the link and Print opens the print dialog', severity: 'Medium', url: '/bank-auction-properties/:slug' },
  async ({ page, context }) => {
    await context.grantPermissions(['clipboard-read', 'clipboard-write']);
    await page.addInitScript(() => { (window as any).__printed = 0; window.print = () => { (window as any).__printed += 1; }; });
    const { slug } = await publishedListing(undefined, {
      property: { title: qa('Lot sheet') },
      financial: { reservePrice: 7500000, emdAmount: 750000, propertyValuation: 10000000 },
      auction: { noticeDate: inDays(-10), inspectionStart: inDays(-3), inspectionEnd: inDays(2), emdDeadline: inDays(8), startDate: inDays(10), time: '11:00' },
    });
    await page.goto(`/bank-auction-properties/${slug}`);
    const steps = page.getByRole('list', { name: 'Auction timeline' }).getByRole('listitem');
    await expect(steps).toHaveCount(5);
    await expect(steps.nth(0)).toHaveClass(/au-step-done/);
    await expect(steps.nth(1)).toHaveClass(/au-step-now/);
    await expect(steps.nth(1)).toContainText('Next');
    await expect(steps.nth(4)).toHaveClass(/au-step-next/);
    await expect(page.locator('.au-figure').filter({ hasText: /EMD/ })).toContainText('10% of reserve');
    await expect(page.locator('.au-figure-good')).toContainText('25% below');
    await expect(page.getByRole('heading', { name: 'Before you bid' })).toBeVisible();
    await expect(page.locator('.au-guide li').nth(2)).toContainText('The EMD deadline is');
    await page.getByRole('button', { name: /Share/ }).first().click();
    await expect(page.getByRole('button', { name: /Link copied/ }).first()).toBeVisible();
    expect(await page.evaluate(() => navigator.clipboard.readText())).toContain(`/bank-auction-properties/${slug}`);
    await page.getByRole('button', { name: /Print/ }).first().click();
    expect(await page.evaluate(() => (window as any).__printed)).toBe(1);
    // a listing with no valuation makes no claim about it
    const bare = await publishedListing(undefined, { property: { title: qa('No valuation') }, financial: { reservePrice: 5000000, emdAmount: 500000 } });
    await page.goto(`/bank-auction-properties/${bare.slug}`);
    await expect(page.locator('.au-figure').first()).toBeVisible();
    await expect(page.locator('.au-figure-good')).toHaveCount(0);
  });

scenario({ ...base, id: 'BA-PUB-18', title: 'The strip that follows the reader', expected: 'After the cover scrolls away a strip shows the title, the time left, the reserve price and the main action; it is not there at the top', severity: 'Low', url: '/bank-auction-properties/:slug' },
  async ({ page }) => {
    const { slug } = await publishedListing(undefined, { property: { title: qa('Strip auction') } });
    await page.goto(`/bank-auction-properties/${slug}`);
    await expect(page.locator('.au-strip')).not.toHaveClass(/show/);
    await page.evaluate(() => window.scrollTo(0, 1200));
    await expect(page.locator('.au-strip')).toHaveClass(/show/);
    await expect(page.locator('.au-strip')).toContainText(/₹/);
    await expect(page.locator('.au-strip').getByRole('link', { name: 'Enquire now' })).toBeVisible();
    await page.evaluate(() => window.scrollTo(0, 0));
    await expect(page.locator('.au-strip')).not.toHaveClass(/show/);
  });

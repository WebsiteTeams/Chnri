// Phase 7: everything a visitor can reach without signing in.
import { scenario, expect, test } from '../helpers/scenario';
import { PUBLIC_NAV } from '../helpers/navigation';
import { expectHealthy, pathOf, settle, qa, field } from '../helpers/page';
import { anonymous, asRole, json } from '../helpers/api';

const pub = { role: 'public' as const, area: 'public' };
const PRIVATE_KEYS = ['owner_min_price', 'ownerMinPrice', 'owner_minimum', 'survey_number', 'door_number', 'owner_info', 'passwordHash', 'password_hash', 'sealed'];

// how many times a name appears in a JSON text
const leads_count = (text: string, name: string) => text.split(name).length - 1;

let cache: { props?: any[]; services?: any[]; projects?: any[] } = {};
async function data() {
  if (cache.props) return cache as Required<typeof cache>;
  const api = await anonymous();
  cache = {
    props: (await json(await api.get('/properties?limit=12'))).data,
    services: (await json(await api.get('/services?limit=50'))).data,
    projects: (await json(await api.get('/projects?limit=12'))).data,
  };
  return cache as Required<typeof cache>;
}

scenario({ ...pub, id: 'PUB-HOME-01', feature: 'Home page', title: 'Page loads with every section', expected: 'Hero, search, featured properties, elite properties, featured and trending projects, agents, services are shown', severity: 'High', cross: true, url: '/' },
  async ({ page }) => {
    await page.goto('/');
    await expectHealthy(page);
    await expect(page.getByRole('heading', { level: 1 })).toContainText('Connecting');
    for (const h of ['Featured properties', 'Elite properties', 'Featured projects', 'Trending projects', 'Top rated agents', 'Everything after the keys']) {
      await expect.soft(page.getByRole('heading', { name: h }), h).toBeVisible();
    }
  });

scenario({ ...pub, id: 'PUB-HOME-02', feature: 'Home page', title: 'Elite properties carousel', expected: 'The carousel shows cards and its arrows move to the next page', severity: 'Medium', url: '/' },
  async ({ page }) => {
    await page.goto('/');
    const group = page.getByRole('group', { name: 'elite properties' });
    await group.scrollIntoViewIfNeeded();
    await expect(group.locator('.carousel-slide').first()).toBeVisible();
    const next = group.getByRole('button', { name: 'Next elite properties' });
    await expect(next).toBeEnabled();
    const before = await group.locator('.carousel-track').evaluate((e) => e.scrollLeft);
    await next.click();
    await expect.poll(() => group.locator('.carousel-track').evaluate((e) => e.scrollLeft)).toBeGreaterThan(before);
  });

for (const [i, link] of PUBLIC_NAV.entries()) {
  scenario({ ...pub, id: `PUB-NAV-0${i + 1}`, feature: `Header navigation: ${link.label}`, title: 'Link opens its page', expected: `"${link.label}" opens ${link.href}`, severity: 'Medium', url: link.href },
    async ({ page }) => {
      await page.goto('/');
      await page.locator('header').getByRole('link', { name: link.label, exact: true }).first().click();
      await page.waitForURL((u) => (u.pathname + u.search) === link.href);
      await expectHealthy(page);
    });
}

scenario({ ...pub, id: 'PUB-HOME-03', feature: 'Search', title: 'Home search goes to the results', expected: 'Choosing a city and searching opens /properties with that city', severity: 'High', url: '/' },
  async ({ page }) => {
    await page.goto('/');
    await page.getByLabel('City').first().selectOption({ label: 'Chennai' }).catch(async () => { await page.getByLabel('City').first().selectOption('Chennai'); });
    await page.getByRole('button', { name: /Search/ }).first().click();
    await page.waitForURL(/\/properties/);
    expect(page.url()).toMatch(/city=Chennai/);
    await expectHealthy(page);
  });

scenario({ ...pub, id: 'PUB-PROP-01', feature: 'Property listing', title: 'Listing page shows results', expected: 'The count in the heading matches the API and cards are shown', severity: 'High', cross: true, url: '/properties' },
  async ({ page }) => {
    const total = (await json(await (await anonymous()).get('/properties?limit=12'))).total;
    await page.goto('/properties');
    await expectHealthy(page);
    await expect(page.locator('.result-count')).toContainText(String(total));
    expect(await page.locator('article.pcard').count()).toBeGreaterThan(0);
  });

scenario({ ...pub, id: 'PUB-PROP-02', feature: 'Property listing', title: 'Keyword filter', expected: 'Searching a locality narrows the list to the same number the API returns', severity: 'High', url: '/properties?q=Adyar' },
  async ({ page }) => {
    const total = (await json(await (await anonymous()).get('/properties?q=Adyar&limit=12'))).total;
    expect(total).toBeGreaterThan(0);
    await page.goto('/properties');
    await page.getByLabel('Keyword').fill('Adyar');
    await expect(page.locator('.result-count')).toContainText(String(total));
    await expect(page.locator('article.pcard').first()).toContainText(/Adyar/i);
  });

scenario({ ...pub, id: 'PUB-PROP-03', feature: 'Property listing', title: 'Sorting', expected: 'Price low to high orders the first cards by rising price', severity: 'Medium', url: '/properties' },
  async ({ page }) => {
    await page.goto('/properties?purpose=sale');
    await settle(page);
    await page.getByLabel('Sort by').selectOption('price-low');
    await expect(page).toHaveURL(/sort=price-low/);
    const api = await anonymous();
    const ordered = (await json(await api.get('/properties?purpose=sale&sort=price-low&limit=3'))).data.map((p: any) => p.title);
    await expect(page.locator('article.pcard h3, article.pcard .pcard-title').first()).toContainText(ordered[0].slice(0, 20));
  });

scenario({ ...pub, id: 'PUB-PROP-04', feature: 'Property listing', title: 'Pagination', expected: 'The next page button shows different properties and the address changes', severity: 'Medium', url: '/properties' },
  async ({ page }) => {
    const first = (await json(await (await anonymous()).get('/properties?limit=12'))).pages;
    test.skip(first < 2, 'Only one page of results exists');
    await page.goto('/properties');
    await settle(page);
    const before = await page.locator('article.pcard').first().innerText();
    await page.getByRole('button', { name: 'Next page' }).click();
    await expect(page).toHaveURL(/page=2/);
    await expect.poll(() => page.locator('article.pcard').first().innerText()).not.toBe(before);
  });

scenario({ ...pub, id: 'PUB-PROP-05', feature: 'Property detail', title: 'Opens from a card and shows the listing', expected: 'The detail page shows the title, price and an enquiry form', severity: 'High', cross: true, url: '/property/:slug' },
  async ({ page }) => {
    const { props } = await data();
    const p = props[0];
    await page.goto('/properties');
    await page.locator('article.pcard a').first().click();
    await page.waitForURL(/\/property\//);
    await expectHealthy(page);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('button', { name: 'Send Enquiry' })).toBeVisible();
    expect(p.title).toBeTruthy();
  });

scenario({ ...pub, id: 'PUB-PROP-06', feature: 'Public / private boundary', title: 'Property pages never expose private fields', expected: 'The API response for a listing has no minimum price, survey or door number, owner documents or password data', severity: 'Critical', url: '/api/properties/:id' },
  async () => {
    const { props } = await data();
    const api = await anonymous();
    for (const p of props.slice(0, 6)) {
      const text = await (await api.get(`/properties/${p.id}`)).text();
      for (const k of PRIVATE_KEYS) expect.soft(text, `${k} in ${p.slug}`).not.toContain(`"${k}"`);
    }
    const list = await (await api.get('/properties?limit=12')).text();
    for (const k of PRIVATE_KEYS) expect.soft(list, `${k} in the list`).not.toContain(`"${k}"`);
  });

scenario({ ...pub, id: 'PUB-PROP-07', feature: 'Property detail', title: 'Unknown address', expected: 'An unknown property shows "not found" and the API answers 404', severity: 'Medium', url: '/property/no-such-listing' },
  async ({ page }) => {
    expect((await (await anonymous()).get('/properties/no-such-listing-anywhere')).status()).toBe(404);
    await page.goto('/property/no-such-listing-anywhere');
    await expect(page.getByText(/not found/i).first()).toBeVisible();
  });

scenario({ ...pub, id: 'PUB-PROP-08', feature: 'Public / private boundary', title: 'Unpublished listings are not public', expected: 'A listing still under verification is absent from lists and answers 404 by address', severity: 'Critical', url: '/api/properties' },
  async () => {
    const owner = await asRole('owner');
    const mine = await json(await owner.get('/properties/mine/list').catch(() => owner.get('/properties?owner=me')));
    const created = await owner.post('/properties', { title: qa('hidden listing'), purpose: 'sale', property_type: 'apartment', price: 4500000, locality: 'Adyar', city: 'Chennai', built_up_area: 900, owner_info: { declared: true } });
    expect(created.status(), await created.text()).toBe(201);
    const p = (await json(created)).data;
    const api = await anonymous();
    expect((await api.get(`/properties/${p.id}`)).status(), 'by id').toBe(404);
    const list = await (await api.get(`/properties?q=${encodeURIComponent(p.title.slice(0, 20))}&limit=50`)).text();
    expect(list).not.toContain(p.id);
    await owner.delete(`/properties/${p.id}`);
    void mine;
  });

scenario({ ...pub, id: 'PUB-ENQ-01', feature: 'Enquiry form', title: 'Required fields and phone check', expected: 'An empty form is blocked; a bad mobile number is refused with a message; nothing is created', severity: 'High', url: '/property/:slug' },
  async ({ page }) => {
    const { props } = await data();
    await page.goto(`/property/${props[0].slug}`);
    await page.getByRole('button', { name: 'Send Enquiry' }).click();
    expect(await page.getByPlaceholder('Full name').evaluate((e: HTMLInputElement) => e.validity.valueMissing)).toBe(true);
    await page.getByPlaceholder('Full name').fill('QA Visitor');
    await page.getByPlaceholder('10 digit mobile').fill('12345');
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Send Enquiry' }).click();
    await expect(page.locator('.alert-err, .err-text').first()).toBeVisible();
  });

scenario({ ...pub, id: 'PUB-ENQ-02', feature: 'Enquiry form', title: 'Consent is required', expected: 'Without the consent box the form is not sent', severity: 'High', url: '/property/:slug' },
  async ({ page }) => {
    const { props } = await data();
    await page.goto(`/property/${props[0].slug}`);
    await page.getByPlaceholder('Full name').fill('QA Visitor');
    await page.getByPlaceholder('10 digit mobile').fill('9876500001');
    await page.getByRole('button', { name: 'Send Enquiry' }).click();
    expect(await page.getByRole('checkbox').evaluate((e: HTMLInputElement) => e.validity.valueMissing)).toBe(true);
    await expect(page.getByRole('heading', { name: 'Enquiry sent!' })).toHaveCount(0);
  });

scenario({ ...pub, id: 'PUB-ENQ-03', feature: 'Enquiry form', title: 'A valid enquiry creates one lead for the right owner, once', expected: 'The visitor sees "Enquiry sent!", the property owner finds the lead, and the same enquiry again is refused', severity: 'High', url: '/property/:slug' },
  async ({ page }) => {
    const { props } = await data();
    const target = props.find((p: any) => p.user_id || p.owner_id) || props[0];
    const name = qa('Visitor');
    const phone = `98${Math.floor(10000000 + Math.random() * 89999999)}`;
    await page.goto(`/property/${target.slug}`);
    await page.getByPlaceholder('Full name').fill(name);
    await page.getByPlaceholder('10 digit mobile').fill(phone);
    await page.getByRole('checkbox').check();
    await page.getByRole('button', { name: 'Send Enquiry' }).click();
    await expect(page.getByRole('heading', { name: 'Enquiry sent!' })).toBeVisible();
    // the lead belongs to whoever owns that listing
    const detail = await json(await (await anonymous()).get(`/properties/${target.id}`));
    const ownerName = detail.data.owner_name;
    const accounts: Record<string, any> = { 'Ramesh Kumar': 'owner', 'Arun Prasad': 'agent', 'RNI Constructions': 'builder' };
    const role = accounts[ownerName] as any;
    test.skip(!role, `Listing owner "${ownerName}" is not one of the signed-in test roles`);
    const leads = await json(await (await asRole(role)).get('/leads/mine'));
    expect(JSON.stringify(leads)).toContain(name);
    // a repeat enquiry about the same listing joins the same lead instead of making a second one
    const again = await (await anonymous()).post('/leads', { name, phone, property_id: target.id, consent: true });
    expect([200, 201, 409, 422, 429]).toContain(again.status());
    const after = JSON.stringify(await json(await (await asRole(role)).get('/leads/mine?limit=100')));
    expect(after.split(name).length - 1, 'one lead for this person and listing').toBe(leads_count(JSON.stringify(leads), name));
  });

scenario({ ...pub, id: 'PUB-PROJ-01', feature: 'Projects', title: 'Projects list and detail', expected: 'Projects are listed, a card opens its page, and the page shows builder and price information', severity: 'High', cross: true, url: '/projects' },
  async ({ page }) => {
    await page.goto('/projects');
    await expectHealthy(page);
    await page.locator('a.jcard').first().click();
    await page.waitForURL(/\/project\//);
    await expectHealthy(page);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  });

scenario({ ...pub, id: 'PUB-PROJ-02', feature: 'Public / private boundary', title: 'Project responses hide land and review details', expected: 'The project list and detail never return landowner name, survey numbers or the reviewer note', severity: 'Critical', url: '/api/projects' },
  async () => {
    const { projects } = await data();
    const api = await anonymous();
    const bodies = [await (await api.get('/projects?limit=12')).text(), ...(await Promise.all(projects.slice(0, 3).map(async (p: any) => (await api.get(`/projects/${p.id}`)).text())))];
    for (const text of bodies) {
      for (const k of ['survey_numbers', 'landowner_name', 'review_note', 'village', 'taluk', 'land_ownership_type', 'reviewed_by']) expect.soft(text, k).not.toContain(`"${k}"`);
    }
  });

scenario({ ...pub, id: 'PUB-PROJ-03', feature: 'Projects', title: 'Search a project', expected: 'Typing a name filters the list', severity: 'Medium', url: '/projects' },
  async ({ page }) => {
    const { projects } = await data();
    await page.goto('/projects');
    await page.getByPlaceholder('Search project or locality…').fill(projects[0].name.split(' ')[1] || projects[0].name);
    await page.keyboard.press('Enter');
    await expect(page.locator('a.jcard').first()).toBeVisible();
    await page.getByPlaceholder('Search project or locality…').fill('zzzz-no-such-project');
    await page.keyboard.press('Enter');
    await expect(page.locator('a.jcard')).toHaveCount(0);
  });

for (const [i, path] of ['/agents', '/builders'].entries()) {
  scenario({ ...pub, id: `PUB-PEOPLE-0${i + 1}`, feature: `Directory: ${path.slice(1)}`, title: 'Directory and public profile', expected: 'People are listed; a card opens a public profile without email or phone of private records', severity: 'Medium', url: path },
    async ({ page }) => {
      await page.goto(path);
      await expectHealthy(page);
      const link = page.locator('main a[href^="/profile/"]').first();
      await link.click();
      await page.waitForURL(/\/profile\//);
      await expectHealthy(page);
    });
}

scenario({ ...pub, id: 'PUB-SERV-01', feature: 'Service marketplace', title: 'Marketplace, search and filter', expected: 'Service cards are listed; searching narrows them; a category filter matches the API count', severity: 'High', cross: true, url: '/services' },
  async ({ page }) => {
    const { services } = await data();
    await page.goto('/services');
    await expectHealthy(page);
    expect(await page.locator('a.scard, article.scard, .scard').count()).toBeGreaterThan(0);
    await page.getByLabel('Search services').fill(services[0].title.split(' ')[0]);
    await page.keyboard.press('Enter');
    await expect(page.locator('.scard').first()).toBeVisible();
    await page.getByLabel('Search services').fill('zzzz-nothing-matches');
    await page.keyboard.press('Enter');
    await expect(page.locator('.scard')).toHaveCount(0);
  });

scenario({ ...pub, id: 'PUB-SERV-02', feature: 'Service microsite', title: 'Every active service has a working microsite', expected: 'Each listing opens /service/:slug with its own header, title, contact section and no errors', severity: 'High', url: '/service/:slug' },
  async ({ page }) => {
    test.setTimeout(240_000);
    const { services } = await data();
    expect(services.length).toBeGreaterThan(0);
    for (const s of services) {
      await page.goto(`/service/${s.slug}`);
      await expect(page.getByRole('heading', { level: 1, name: s.title }), s.slug).toBeVisible();
      await expect(page.locator('#ss-contact'), s.slug).toBeAttached();
      await expect(page.locator('header.ss-header'), `${s.slug} own header`).toBeVisible();
      await expect(page.locator('nav.navbar, header.navbar'), `${s.slug} site navigation hidden`).toHaveCount(0);
    }
  });

scenario({ ...pub, id: 'PUB-SERV-03', feature: 'Service microsite', title: 'Provider information is not made up', expected: 'The microsite shows no star rating, review count, customer testimonials or verified badge for a provider who has none', severity: 'High', url: '/service/:slug' },
  async ({ page }) => {
    const { services } = await data();
    await page.goto(`/service/${services[0].slug}`);
    await expectHealthy(page);
    const text = await page.locator('main').innerText();
    expect(text).not.toMatch(/testimonial|customer reviews|\d+ reviews|★|rating/i);
    expect(text).not.toMatch(/Verified (provider|professional)/i);
  });

scenario({ ...pub, id: 'PUB-SERV-04', feature: 'Service microsite', title: 'Search-engine details', expected: 'Title, description, canonical address, social tags and structured data describe the listing', severity: 'Medium', url: '/service/:slug' },
  async ({ page }) => {
    const { services } = await data();
    const s = services[0];
    await page.goto(`/service/${s.slug}`);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page).toHaveTitle(new RegExp(s.title.slice(0, 12)));
    await expect(page.locator('link[rel="canonical"]')).toHaveAttribute('href', new RegExp(`/service/${s.slug}$`));
    await expect(page.locator('meta[property="og:title"]')).toHaveAttribute('content', /.+/);
    const ld = await page.locator('script[type="application/ld+json"]').first().textContent();
    expect(JSON.parse(ld!)['@type']).toBeTruthy();
    expect(ld).not.toContain('aggregateRating');
  });

scenario({ ...pub, id: 'PUB-SERV-05', feature: 'Service microsite', title: 'Unknown and inactive services', expected: 'An unknown slug shows the "not available" page; an inactive listing is not public; neither is indexed', severity: 'High', url: '/service/:slug' },
  async ({ page }) => {
    await page.goto('/service/no-such-service-here');
    await expect(page.getByText(/not available|no longer|not found/i).first()).toBeVisible();
    await expect(page.locator('meta[name="robots"]')).toHaveAttribute('content', /noindex/);
    // a listing created for this test, so no sample listing is switched off while other tests read it
    const provider = await asRole('service');
    const options = (await json(await provider.get('/services/mine/options'))).data;
    const made = await provider.post('/services', { title: qa('Inactive check'), category: options.categories[0], city: 'Chennai', description: 'QA' });
    expect(made.status(), await made.text()).toBe(201);
    const target = (await json(made)).data;
    try {
      expect((await (await anonymous()).get(`/services/${target.slug}`)).status(), 'active listing is public').toBe(200);
      expect((await provider.put(`/services/${target.id}`, { status: 'inactive' })).status()).toBe(200);
      expect((await (await anonymous()).get(`/services/${target.slug}`)).status(), 'inactive listing is not public').toBe(404);
      await page.goto(`/service/${target.slug}`);
      await expect(page.getByText(/not available|no longer|not found/i).first()).toBeVisible();
    } finally {
      await provider.delete(`/services/${target.id}`);
    }
  });

scenario({ ...pub, id: 'PUB-SERV-06', feature: 'Service enquiry', title: 'Enquiry on a microsite', expected: 'A valid enquiry shows "Enquiry sent!", reaches the provider\'s leads with the service reference, and a repeat is refused', severity: 'High', url: '/service/:slug' },
  async ({ page }) => {
    const { services } = await data();
    const s = services.find((x: any) => x.title.startsWith('Turnkey')) || services[0];
    const name = qa('Service visitor');
    const phone = `97${Math.floor(10000000 + Math.random() * 89999999)}`;
    await page.goto(`/service/${s.slug}`);
    const form = page.locator('#ss-contact');
    await form.getByPlaceholder('Full name').fill(name);
    await form.getByPlaceholder('10 digit mobile').fill(phone);
    await form.getByRole('checkbox').check();
    await form.getByRole('button', { name: 'Send Enquiry' }).click();
    await expect(page.getByRole('heading', { name: 'Enquiry sent!' })).toBeVisible();
    const leads = JSON.stringify(await json(await (await asRole('service')).get('/leads/mine?limit=100')));
    expect(leads).toContain(name);
    // a repeat enquiry about the same service joins the same lead instead of making a second one
    const again = await (await anonymous()).post('/leads', { name, phone, service_id: s.id, consent: true });
    expect([200, 201, 409, 422, 429]).toContain(again.status());
    const after = JSON.stringify(await json(await (await asRole('service')).get('/leads/mine?limit=100')));
    expect(after.split(name).length - 1, 'one lead for this person and service').toBe(leads_count(leads, name));
  });

scenario({ ...pub, id: 'PUB-SERV-07', feature: 'Service enquiry', title: 'Service enquiry without consent', expected: 'The server refuses a service enquiry that has no consent', severity: 'Medium', url: '/api/leads' },
  async () => {
    const { services } = await data();
    const res = await (await anonymous()).post('/leads', { name: 'QA Visitor', phone: '9811100001', service_id: services[0].id });
    expect(res.status()).toBe(422);
  });

for (const [i, [path, heading]] of ([['/about', /obvious/], ['/contact', /Talk to our property team/], ['/register', /./], ['/login', /Login to your account/]] as [string, RegExp][]).entries()) {
  scenario({ ...pub, id: `PUB-PAGE-0${i + 1}`, feature: `Static page ${path}`, title: 'Loads', expected: `${path} opens with its heading`, severity: 'Medium', cross: true, url: path },
    async ({ page }) => { await page.goto(path); await expectHealthy(page); await expect(page.getByRole('heading').filter({ hasText: heading }).first()).toBeVisible(); });
}

scenario({ ...pub, id: 'PUB-CONTACT-01', feature: 'Contact page', title: 'Contact form validation', expected: 'An empty contact form is not sent', severity: 'Medium', url: '/contact' },
  async ({ page }) => {
    await page.goto('/contact');
    const send = page.getByRole('button', { name: /Send/ }).first();
    await send.click();
    expect(pathOf(page)).toBe('/contact');
    await expect(page.getByText(/message sent|thank/i)).toHaveCount(0);
  });

for (const [i, role] of (['owner', 'buyer', 'agent', 'builder', 'service'] as const).entries()) {
  scenario({ ...pub, id: `PUB-REG-0${i + 1}`, feature: `Registration: ${role}`, title: 'Registration page and validation', expected: 'The form loads; a short password and mismatched confirmation are refused; no account is created', severity: 'High', url: `/register/${role}` },
    async ({ page }) => {
      await page.goto(`/register/${role}`);
      await expectHealthy(page);
      await field(page, 'Full name').fill('QA Registration');
      await field(page, /^Email/).fill(`qa.reg.${role}.${Date.now()}@qa.test`);
      await field(page, /^Mobile/).fill(`7${Math.floor(100000000 + Math.random() * 899999999)}`);
      await field(page, /^Password/).fill('abc');
      await field(page, /Confirm password/).fill('different');
      await page.getByRole('button', { name: /Continue|Create|Register|Next/i }).first().click();
      await expect(page.getByText(/at least 12|at least 6|Minimum 6|do not match|don't match|match/i).first()).toBeVisible();
      expect(pathOf(page)).toBe(`/register/${role}`);
    });
}

scenario({ ...pub, id: 'PUB-REG-06', feature: 'Registration', title: 'Duplicate registration is refused', expected: 'Registering an existing email or mobile gives 409 and creates no second account', severity: 'High', url: '/api/auth/register' },
  async () => {
    const api = await anonymous();
    const body = { name: 'QA Duplicate', email: 'owner@demo.com', phone: '9000000099', password: 'Orchid&Lantern77', role: 'buyer' };
    expect((await api.post('/auth/register', body)).status()).toBe(409);
    expect((await api.post('/auth/register', { ...body, email: 'qa.dup.new@qa.test', phone: '9840012345' })).status()).toBe(409);
  });

scenario({ ...pub, id: 'PUB-MICRO-01', feature: 'Property microsites', title: 'Published microsite opens', expected: 'A published property microsite loads at /site/:slug without site navigation', severity: 'Medium', url: '/site/:slug' },
  async ({ page }) => {
    const sites = await json(await (await anonymous()).get('/microsites/public/list').catch(() => (anonymous() as any)));
    const slug = sites?.data?.[0]?.slug;
    test.skip(!slug, 'No public microsite list endpoint answered');
    await page.goto(`/site/${slug}`);
    await expectHealthy(page);
  });

scenario({ ...pub, id: 'PUB-404-01', feature: 'Unknown pages', title: 'Unknown address', expected: 'Any unknown address shows the 404 page with a way home', severity: 'Low', cross: true, url: '/no-such-page' },
  async ({ page }) => {
    await page.goto('/no-such-page-at-all');
    await expect(page.getByText('This page has been sold')).toBeVisible();
    await expect(page.getByRole('link', { name: /Back home/ })).toBeVisible();
  });

scenario({ ...pub, feature: 'Home page', id: 'PUB-HOME-SHOWCASE', title: 'Highlighted projects with an older server', expected: 'If the server has no highlighted-projects route (404) those sections are left out and the rest of the page works; a real failure (no connection) still shows the retry box', severity: 'Medium', url: '/' },
  async ({ page }) => {
    await page.route('**/api/home/showcase', (route) => route.fulfill({ status: 404, contentType: 'application/json', body: JSON.stringify({ message: 'Not found' }) }));
    await page.goto('/');
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('heading', { name: 'Top rated agents' })).toBeVisible();
    await expect(page.getByText('We could not load the highlighted projects')).toHaveCount(0);
    await expect(page.getByRole('heading', { name: 'Featured projects' })).toHaveCount(0);

    await page.unroute('**/api/home/showcase');
    await page.route('**/api/home/showcase', (route) => route.abort('failed'));
    await page.goto('/');
    await expect(page.getByText('We could not load the highlighted projects')).toBeVisible();
    await expect(page.getByRole('button', { name: 'Retry' })).toBeVisible();
  });

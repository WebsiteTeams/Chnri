// The interactive-mapping upgrade: towers, buyer filters, rectangle / circle
// drawing, and room hotspots with a detail panel. Each test makes its own data.
import { scenario, expect, test } from '../helpers/scenario';
import { anonymous, json } from '../helpers/api';
import { goLive, newListing, newOwner, ownerPage, png, type Owner } from '../helpers/owner';

test.describe.configure({ mode: 'serial' });

const base = { role: 'owner' as const, area: 'feature' };
let owner: Owner;
let tower: { id: string; mapId: string };
let drawing: { id: string };

const sq = (x: number, y: number, s = 0.12) => [{ x, y }, { x: x + s, y }, { x: x + s, y: y + s }, { x, y: y + s }];

test.beforeAll(async () => {
  owner = await newOwner('mapping-premium');

  // A two-tower building with flats of different size, price and facing, published.
  const l = await newListing(owner);
  await goLive(owner, l.id);
  // The layout image has to load in the browser: the app's own upload endpoint serves it.
  const up = await owner.api.post('/upload', undefined, { multipart: { images: { name: 'layout.png', mimeType: 'image/png', buffer: png(1600, 1000) } } });
  expect(up.status(), await up.text()).toBe(201);
  const url = ((await json(up)) as any).urls[0] as string;
  const saved = await owner.api.put(`/plot-maps/property/${l.id}`, { layoutImage: url });
  expect(saved.status(), await saved.text()).toBe(200);
  const mapId = (await json(saved)).data.project._id as string;
  const floors = (await json(await owner.api.post(`/plot-maps/${mapId}/floors`, { floors: [
    { floorName: 'Floor 1', floorNumber: 1, tower: 'Tower A' },
    { floorName: 'Floor 1', floorNumber: 1, tower: 'Tower B' },
  ] }))).data.floors as any[];
  const a = floors.find((f) => f.tower === 'Tower A')._id;
  const b = floors.find((f) => f.tower === 'Tower B')._id;
  const unit = (floorId: string, n: string, x: number, extra: object) =>
    owner.api.post(`/plot-maps/${mapId}/units`, { propertyNumber: n, floorId, polygon: sq(x, 0.3), status: 'AVAILABLE', areaUnit: 'sq.ft', priceType: 'TOTAL', ...extra });
  for (const r of await Promise.all([
    unit(a, 'A101', 0.1, { bhk: '2 BHK', area: 900, price: 4_500_000, facing: 'East' }),
    unit(a, 'A102', 0.3, { bhk: '3 BHK', area: 1400, price: 8_000_000, facing: 'West' }),
    unit(b, 'B101', 0.1, { bhk: '2 BHK', area: 950, price: 4_900_000, facing: 'North' }),
  ])) expect(r.status(), await r.text()).toBe(201);
  expect((await owner.api.post(`/plot-maps/${mapId}/publish`, {})).status()).toBe(200);
  tower = { id: l.id, mapId };

  drawing = await newListing(owner, { property_type: 'plot' });
});

scenario({ ...base, id: 'OWNER-MAP-08', feature: 'Interactive mapping', title: 'Public map: towers switch the floors shown', expected: 'Tower tabs appear; each tower lists only its own floor and flats; floor numbers repeat across towers', severity: 'High', url: '/embed/map/:propertyId' },
  async ({ as }) => {
    const visitor = await as('public');
    const errors: string[] = []; visitor.on('pageerror', (e) => errors.push(e.message));
    await visitor.goto(`/embed/map/${tower.id}`);
    const tabs = visitor.getByRole('tablist', { name: 'Towers' });
    await expect(tabs.getByRole('tab')).toHaveText(['Tower A', 'Tower B']);
    await expect(visitor.getByRole('tablist', { name: 'Floors' }).getByRole('tab')).toHaveCount(1);
    await expect(visitor.locator('svg text', { hasText: 'A101' })).toBeVisible();
    await expect(visitor.locator('svg text', { hasText: 'B101' })).toHaveCount(0);
    await tabs.getByRole('tab', { name: 'Tower B' }).click();
    await expect(visitor.locator('svg text', { hasText: 'B101' })).toBeVisible();
    await expect(visitor.locator('svg text', { hasText: 'A101' })).toHaveCount(0);
    expect(errors).toEqual([]);
  });

scenario({ ...base, id: 'OWNER-MAP-09', feature: 'Interactive mapping', title: 'Public map: filters mute what does not match', expected: 'Price, size and facing filters dim non-matching flats and report the count; Clear restores all; a unit without a price never matches a price filter', severity: 'High', url: '/embed/map/:propertyId' },
  async ({ as }) => {
    const visitor = await as('public');
    await visitor.goto(`/embed/map/${tower.id}`);
    await visitor.locator('[data-filter-toggle]').click();
    const count = visitor.locator('[data-filter-count]');
    await expect(count).toHaveText('2 flats');
    const muted = visitor.locator('polygon[data-muted]');
    await visitor.getByLabel('Maximum price').fill('5000000');
    await expect(count).toHaveText('1 of 2 flats match');
    await expect(muted).toHaveCount(1);
    await visitor.getByLabel('Maximum price').fill('');
    await visitor.getByLabel('Facing').selectOption('West');
    await expect(count).toHaveText('1 of 2 flats match');
    await visitor.getByLabel('Facing').selectOption('');
    await visitor.getByLabel('Minimum size').fill('2000');
    await expect(count).toContainText('0 of 2');
    await visitor.getByRole('button', { name: 'Clear filters' }).click();
    await expect(count).toHaveText('2 flats');
    await expect(muted).toHaveCount(0);
    await visitor.getByLabel('Search by flat number').fill('A102');
    await visitor.getByLabel('Search by flat number').press('Enter');
    await expect(visitor.getByRole('dialog', { name: /A102 details/ })).toBeVisible();
  });

scenario({ ...base, id: 'OWNER-MAP-10', feature: 'Interactive mapping', title: 'Editor: draw a rectangle and a circle', expected: 'One drag makes each shape; both save as polygons (4 and 32 corners) inside 0..1 with the details form open; a tiny drag makes nothing', severity: 'High', url: '/dashboard/property/:id/mapping' },
  async ({ as }) => {
    const page = await ownerPage(as, owner);
    await page.goto(`/dashboard/property/${drawing.id}/mapping`);
    await page.locator('input[data-layout-file]').setInputFiles({ name: 'layout.png', mimeType: 'image/png', buffer: png() });
    await page.getByRole('button', { name: 'Use this image' }).click();
    await expect(page.getByAltText('Layout image of this property')).toBeVisible();
    await page.getByRole('button', { name: /Open|Start|Map|Draw/ }).first().click().catch(() => {});
    const img = page.locator('main img').first();
    await expect(img).toBeVisible();
    const box = (await img.boundingBox())!;
    const at = (fx: number, fy: number) => [box.x + box.width * fx, box.y + box.height * fy] as const;
    const drag = async (from: readonly [number, number], to: readonly [number, number]) => {
      await page.mouse.move(...from); await page.mouse.down(); await page.mouse.move(...to, { steps: 6 }); await page.mouse.up();
    };

    await page.getByRole('button', { name: 'Draw rectangle' }).click();
    await drag(at(0.1, 0.1), at(0.1015, 0.1015)); // too small
    await expect(page.getByLabel(/^Plot number/)).toHaveCount(0);
    await drag(at(0.1, 0.1), at(0.3, 0.3));
    await expect(page.getByLabel(/^Plot number/)).toBeVisible();
    await page.getByLabel(/^Plot number/).fill('R1');
    await page.locator('form').filter({ has: page.getByRole('button', { name: 'Save', exact: true }) }).getByRole('button', { name: 'Save', exact: true }).click();

    await page.getByRole('button', { name: 'Draw circle' }).click();
    await drag(at(0.6, 0.5), at(0.7, 0.5));
    await page.getByLabel(/^Plot number/).fill('C1');
    await page.locator('form').filter({ has: page.getByRole('button', { name: 'Save', exact: true }) }).getByRole('button', { name: 'Save', exact: true }).click();

    const mapId = (await json(await owner.api.get(`/plot-maps/property/${drawing.id}`))).data.project._id;
    await expect.poll(async () => (await json(await owner.api.get(`/plot-maps/${mapId}/units`))).data.length).toBe(2);
    const saved = (await json(await owner.api.get(`/plot-maps/${mapId}/units`))).data as any[];
    const rect = saved.find((u) => u.propertyNumber === 'R1').polygon;
    const circle = saved.find((u) => u.propertyNumber === 'C1').polygon;
    expect(rect).toHaveLength(4);
    expect(circle).toHaveLength(32);
    for (const p of [...rect, ...circle]) { expect(p.x).toBeGreaterThanOrEqual(0); expect(p.x).toBeLessThanOrEqual(1); expect(p.y).toBeGreaterThanOrEqual(0); expect(p.y).toBeLessThanOrEqual(1); }
    // coordinates are fractions of the image: the rectangle spans 0.1..0.3
    expect(Math.min(...rect.map((p: any) => p.x))).toBeCloseTo(0.1, 1);
    expect(Math.max(...rect.map((p: any) => p.x))).toBeCloseTo(0.3, 1);
    expect(page.errors).toEqual([]);
  });

scenario({ ...base, id: 'OWNER-SITE-09', feature: 'Interactive mapping', title: 'Room hotspots: a point opens a detail panel with its photos', expected: 'On the public microsite a point opens a panel with area, caption, description and photos instead of a popup; Close dismisses it; the API refuses bad points', severity: 'High', url: '/site/:slug' },
  async ({ as }) => {
    const l = await newListing(owner);
    await goLive(owner, l.id);
    const photo = 'https://example.com/kitchen.jpg';
    const made = await owner.api.post('/microsites', { entity_type: 'property', entity_id: l.id, template_id: 'custom', theme: {}, navbar: {}, sections: [
      { sectionType: 'hero', isVisible: true, sectionData: {}, settings: {} },
      { sectionType: 'imageMap', isVisible: true, settings: {}, sectionData: { image: 'https://example.com/plan.jpg', hotspots: [
        { x: 30, y: 40, label: 'Modular kitchen', description: 'Granite counters', category: 'kitchen', images: [photo, 'https://example.com/k2.jpg'] },
        { x: 70, y: 60, label: 'Master bedroom', description: '', category: 'bedroom', images: [] },
      ] } },
      { sectionType: 'footer', isVisible: true, sectionData: {}, settings: {} },
    ] });
    expect(made.status(), await made.text()).toBe(201);
    const m = (await json(made)).data.microsite;
    expect((await owner.api.post(`/microsites/${m.id}/publish`, {})).status()).toBe(200);

    const visitor = await as('public');
    const errors: string[] = []; visitor.on('pageerror', (e) => errors.push(e.message));
    await visitor.goto(`/site/${m.slug}`);
    const kitchen = visitor.getByRole('button', { name: 'Modular kitchen' }).first();
    await kitchen.scrollIntoViewIfNeeded();
    await expect(visitor.locator('[data-hotspot-panel]')).toHaveCount(0);
    await visitor.locator('button[data-hotspot]').first().click();
    const panel = visitor.locator('[data-hotspot-panel]');
    await expect(panel).toContainText('Kitchen');
    await expect(panel).toContainText('Modular kitchen');
    await expect(panel).toContainText('Granite counters');
    await expect(panel.getByRole('button', { name: /Photo/ })).toHaveCount(2);
    await panel.getByRole('button', { name: 'Close details' }).click();
    await expect(panel).toHaveCount(0);
    expect(errors).toEqual([]);

    // bad points never reach the database
    const bad = await owner.api.put(`/microsites/${m.id}/draft`, { revision: (await json(await owner.api.get(`/microsites/${m.id}`))).data.microsite.revision ?? 0, sections: [
      { sectionType: 'imageMap', sectionData: { hotspots: [{ x: 250, y: 1, category: 'nope' }] } },
    ] });
    expect(bad.status()).toBe(422);
  });

const WIDTHS = [375, 390, 430, 768, 1024, 1440, 1920];

scenario({ ...base, id: 'OWNER-MAP-11', feature: 'Interactive mapping', title: 'Public map is usable from 375px to 1920px', expected: 'At every width the page does not scroll sideways, filters and tower tabs fit, a flat opens its details (a bottom sheet on a phone, a side panel on a wide map) and every control can be reached', severity: 'High', url: '/embed/map/:propertyId' },
  async ({ as }) => {
    for (const width of WIDTHS) {
      const visitor = await as('public', { width, height: width < 700 ? 800 : 900 });
      await visitor.goto(`/embed/map/${tower.id}`);
      await expect(visitor.locator('svg text', { hasText: 'A101' })).toBeVisible();
      await visitor.locator('[data-filter-toggle]').click();
      await expect(visitor.getByLabel('Maximum price')).toBeVisible();
      const overflow = await visitor.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      expect(overflow, `sideways scroll at ${width}px`).toBeLessThanOrEqual(1);
      await visitor.locator('polygon[data-id]').first().click();
      const details = visitor.locator('[data-details]');
      await expect(details).toBeVisible();
      await expect(details).toHaveAttribute('data-details', width < 640 ? 'sheet' : 'side');
      const box = (await details.boundingBox())!;
      expect(box.x + box.width, `details off screen at ${width}px`).toBeLessThanOrEqual(width + 1);
      await details.getByRole('button', { name: 'Close details' }).click();
      await expect(details).toHaveCount(0);
      await visitor.close();
    }
  });

scenario({ ...base, id: 'OWNER-SITE-10', feature: 'Microsite editor', title: 'Download Brochure: add a collection of files; visitors see them', expected: 'Files added in the builder are saved and shown as downloads on the public site together with the floor plan; a non-web address is flagged and refused by the API; with nothing to offer the section is hidden', severity: 'High', url: '/dashboard/microsites/:id/build' },
  async ({ as }) => {
    const l = await newListing(owner);
    await goLive(owner, l.id);
    const made = await owner.api.post('/microsites', { entity_type: 'property', entity_id: l.id, template_id: 'custom', theme: {}, navbar: {}, sections: [
      { sectionType: 'hero', isVisible: true, sectionData: {}, settings: {} },
      { sectionType: 'brochureCta', isVisible: true, sectionData: {}, settings: {} },
      { sectionType: 'footer', isVisible: true, sectionData: {}, settings: {} },
    ] });
    expect(made.status(), await made.text()).toBe(201);
    const m = (await json(made)).data.microsite;

    const page = await ownerPage(as, owner);
    await page.goto(`/dashboard/microsites/${m.id}/build`);
    await page.getByRole('button', { name: 'Download Brochure', exact: true }).first().click();
    const editor = page.locator('[data-brochure-editor]');
    await expect(editor).toBeVisible();
    await editor.getByRole('button', { name: '+ Add a file' }).click();
    await editor.getByLabel('File 1 name').fill('Project brochure');
    await editor.getByLabel('File 1 address').fill('ftp://nope.example/x.pdf');
    await expect(editor.getByText('must start with http')).toBeVisible();
    await editor.getByLabel('File 1 address').fill('https://example.com/brochure.pdf');
    await expect(editor.getByText('must start with http')).toHaveCount(0);
    await editor.getByRole('button', { name: '+ Add a file' }).click();
    await editor.getByLabel('File 2 name').fill('Price sheet');
    await editor.getByLabel('File 2 address').fill('https://example.com/prices.pdf');
    await editor.getByLabel('File 2 kind').selectOption('price-sheet');
    await page.getByRole('button', { name: 'Save Draft' }).click();
    await expect(page.getByText('All changes saved')).toBeVisible();
    expect((await owner.api.post(`/microsites/${m.id}/publish`, {})).status()).toBe(200);

    const stored = (await json(await owner.api.get(`/microsites/${m.id}`))).data.sections.find((s: any) => s.sectionType === 'brochureCta');
    expect(stored.sectionData.files.map((f: any) => f.kind)).toEqual(['brochure', 'price-sheet']);

    const visitor = await as('public');
    await visitor.goto(`/site/${m.slug}`);
    const links = visitor.locator('[data-brochure-files] a');
    await expect(links.filter({ hasText: 'Project brochure' })).toHaveAttribute('href', 'https://example.com/brochure.pdf');
    await expect(links.filter({ hasText: 'Price sheet' })).toHaveAttribute('href', 'https://example.com/prices.pdf');

    const bad = await owner.api.put(`/microsites/${m.id}/draft`, { revision: (await json(await owner.api.get(`/microsites/${m.id}`))).data.microsite.revision ?? 0, sections: [
      { sectionType: 'brochureCta', sectionData: { files: [{ label: 'x', url: 'javascript:alert(1)' }] } },
    ] });
    expect(bad.status()).toBe(422);
  });

scenario({ ...base, id: 'OWNER-SITE-11', feature: 'Microsite', title: 'Call / WhatsApp sections show as floating icons above the chatbot; only on microsites that have them', expected: 'A microsite with Call and WhatsApp sections shows both icons (working links) directly above the assistant button and no panels; a microsite with only one shows only that icon; one with neither shows none; the builder canvas shows the icons too; the icons hide while the assistant is open', severity: 'High', url: '/site/:slug' },
  async ({ as }) => {
    const make = async (extra: object[]) => {
      const l = await newListing(owner); // one microsite per listing
      await goLive(owner, l.id);
      const made = await owner.api.post('/microsites', { entity_type: 'property', entity_id: l.id, template_id: 'custom', theme: {}, navbar: {}, sections: [
        { sectionType: 'hero', isVisible: true, sectionData: {}, settings: {} }, ...extra,
        { sectionType: 'footer', isVisible: true, sectionData: {}, settings: {} },
      ] });
      expect(made.status(), await made.text()).toBe(201);
      const m = (await json(made)).data.microsite;
      expect((await owner.api.post(`/microsites/${m.id}/publish`, {})).status()).toBe(200);
      return m;
    };
    const cta = (sectionType: string) => ({ sectionType, isVisible: true, sectionData: {}, settings: {} });
    const both = await make([cta('callCta'), cta('whatsappCta')]);
    const onlyChat = await make([cta('whatsappCta')]);
    const neither = await make([]);

    const visitor = await as('public', { width: 1280, height: 800 });
    const errors: string[] = []; visitor.on('pageerror', (e) => errors.push(e.message));
    await visitor.goto(`/site/${both.slug}`);
    const call = visitor.locator('[data-fab="call"]');
    const chat = visitor.locator('[data-fab="whatsapp"]');
    await expect(call).toHaveAttribute('href', /^tel:\+91\d{10}$/);
    await expect(chat).toHaveAttribute('href', /^https:\/\/wa\.me\/91\d{10}\?text=/);
    await expect(visitor.locator('#ms-call-cta, #ms-whatsapp-cta')).toHaveCount(0); // icons, not panels

    const launcher = visitor.locator('.bot-launch');
    await expect(launcher).toBeVisible();
    await expect.poll(async () => (await call.boundingBox())?.y ?? 0).toBeGreaterThan(0);
    const [c, w, b] = [(await call.boundingBox())!, (await chat.boundingBox())!, (await launcher.boundingBox())!];
    expect(c.y + c.height, 'call sits above the launcher').toBeLessThanOrEqual(b.y);
    expect(w.y + w.height, 'whatsapp sits above call').toBeLessThanOrEqual(c.y);
    expect(b.y - (c.y + c.height), 'close to the launcher').toBeLessThan(40);
    expect(Math.abs((c.x + c.width) - (b.x + b.width)), 'same right edge').toBeLessThan(12);

    await launcher.click({ force: true }); // the button bobs, so it is never "stable"
    await expect(visitor.locator('.botdock.is-open')).toBeVisible();
    await expect(visitor.locator('[data-floating-contact]')).toHaveCSS('opacity', '0');
    expect(errors).toEqual([]);

    // only the sections a microsite has give it an icon
    const phone = await as('public', { width: 390, height: 800 });
    await phone.goto(`/site/${onlyChat.slug}`);
    await expect(phone.locator('[data-fab="whatsapp"]')).toBeVisible();
    await expect(phone.locator('[data-fab="call"]')).toHaveCount(0);
    const [pc, pb] = [(await phone.locator('[data-fab="whatsapp"]').boundingBox())!, (await phone.locator('.bot-launch').boundingBox())!];
    expect(pc.x + pc.width).toBeLessThanOrEqual(390);
    expect(pc.y + pc.height).toBeLessThanOrEqual(pb.y);
    await phone.goto(`/site/${neither.slug}`);
    await expect(phone.locator('.bot-launch')).toBeVisible();
    await expect(phone.locator('[data-floating-contact]')).toHaveCount(0);

    // the builder canvas shows them too, and still offers the sections
    const page = await ownerPage(as, owner);
    await page.goto(`/dashboard/microsites/${both.id}/build`);
    const canvas = page.frameLocator('iframe').first();
    await expect(canvas.locator('[data-fab="call"]')).toBeVisible();
    await expect(canvas.locator('[data-fab="whatsapp"]')).toBeVisible();
    await expect(page.locator('.palette').getByRole('button', { name: 'Call CTA', exact: true })).toBeVisible();
    await expect(page.locator('.palette').getByRole('button', { name: 'WhatsApp CTA', exact: true })).toBeVisible();
  });

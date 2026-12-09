// The owner's plot / flat mapping editor (/dashboard/property/:id/mapping), end
// to end: image, floors, drawn units, availability, publishing, the public map.
import type { Page } from '@playwright/test';
import { scenario, expect, test } from '../helpers/scenario';
import { anonymous, json } from '../helpers/api';
import { goLive, newListing, newOwner, ownerPage, png, type Owner } from '../helpers/owner';

test.describe.configure({ mode: 'serial' }); // one journey: each step uses what the one before saved

const base = { role: 'owner' as const, area: 'feature' };
let owner: Owner;
let flats: { id: string; title: string };
let land: { id: string; title: string };

test.beforeAll(async () => {
  owner = await newOwner('mapper');
  flats = await newListing(owner);
  land = await newListing(owner, { property_type: 'plot' });
  await goLive(owner, flats.id);
});

const url = (id: string) => `/dashboard/property/${id}/mapping`;
const draft = async (id: string) => (await json(await owner.api.get(`/plot-maps/property/${id}`))).data;
const units = async (id: string) => (await json(await owner.api.get(`/plot-maps/${(await draft(id)).project._id}/units`))).data as any[];
const published = async (id: string) => (await anonymous()).get(`/plot-maps/public/property/${id}`);

async function uploadLayout(page: Page) {
  await page.locator('input[data-layout-file]').setInputFiles({ name: 'layout.png', mimeType: 'image/png', buffer: png() });
  await page.getByRole('button', { name: 'Use this image' }).click();
  await expect(page.getByAltText('Layout image of this property')).toBeVisible();
}

/** Draws a rectangle on the canvas; x and y are fractions of the image. */
async function draw(page: Page, x: number, y: number) {
  await page.getByRole('button', { name: 'Draw polygon' }).click();
  const img = page.locator('main img').first();
  await expect(img).toBeVisible();
  const box = (await img.boundingBox())!;
  for (const [dx, dy] of [[0, 0], [0.15, 0], [0.15, 0.2], [0, 0.2]]) {
    await page.mouse.click(box.x + box.width * (x + dx), box.y + box.height * (y + dy));
  }
  await page.keyboard.press('Enter');
  await expect(page.getByLabel(/^(Flat|Plot) number/)).toBeVisible();
}
const form = (page: Page) => page.locator('form').filter({ has: page.getByRole('button', { name: 'Save', exact: true }) });

scenario({ ...base, id: 'OWNER-MAP-01', feature: 'Plot / flat mapping', title: 'Open the editor, upload the image, add floors', expected: 'The mapping page opens; the layout image uploads; two floors are saved in the database', severity: 'High', url: '/dashboard/property/:id/mapping' },
  async ({ as }) => {
    const page = await ownerPage(as, owner);
    await page.goto(url(flats.id));
    await expect(page.getByText('Interactive image mapping')).toBeVisible();
    await uploadLayout(page);
    await page.getByLabel('Floor number').fill('1');
    await page.getByLabel('Up to (optional)').fill('2');
    await page.getByRole('button', { name: 'Add 2 floors' }).click();
    await expect(page.locator('[data-floor="Floor 2"]')).toBeVisible();
    expect((await draft(flats.id)).floors.map((f: any) => f.floorName)).toEqual(['Floor 1', 'Floor 2']);
    expect(page.errors).toEqual([]);
  });

scenario({ ...base, id: 'OWNER-MAP-02', feature: 'Plot / flat mapping', title: 'Draw flats and save their details; a duplicate number is refused', expected: 'A drawn flat saves with floor, number, BHK, area and price; the same number on that floor is refused in the page and by the API; it is still there after a reload', severity: 'High', url: '/dashboard/property/:id/mapping' },
  async ({ as }) => {
    const page = await ownerPage(as, owner);
    await page.goto(url(flats.id));
    await page.locator('[data-floor="Floor 1"]').getByRole('button', { name: 'Map' }).click();
    await draw(page, 0.2, 0.2);
    await page.getByLabel(/^Flat number/).fill('101');
    await page.getByLabel('BHK').selectOption('2 BHK');
    await page.getByLabel('Area', { exact: true }).fill('950');
    await page.getByLabel('Price (₹)').fill('4500000');
    await form(page).getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(async () => (await units(flats.id)).length).toBe(1);

    await draw(page, 0.5, 0.2);
    await page.getByLabel(/^Flat number/).fill('101');
    await form(page).getByRole('button', { name: 'Save', exact: true }).click();
    await expect(page.getByRole('alert').filter({ hasText: 'already exists on this floor' })).toBeVisible();
    const map = (await draft(flats.id));
    const [first] = await units(flats.id);
    const dup = await owner.api.post(`/plot-maps/${map.project._id}/units`, { propertyNumber: '101', floorId: map.floors[0]._id, polygon: first.polygon });
    expect(dup.status()).toBe(409);
    await page.getByLabel(/^Flat number/).fill('102');
    await form(page).getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(async () => (await units(flats.id)).map((u) => u.propertyNumber).sort()).toEqual(['101', '102']);
    expect(first).toMatchObject({ floorName: 'Floor 1', bhk: '2 BHK', area: 950, price: 4500000, status: 'AVAILABLE' });

    await page.goto(url(flats.id));
    await expect(page.locator('[data-unit="101"]')).toContainText('2 BHK');
    expect(page.errors).toEqual([]);
  });

scenario({ ...base, id: 'OWNER-MAP-03', feature: 'Plot / flat mapping', title: 'Edit a flat, move it to another floor, change availability', expected: 'The edits are saved and still shown after a reload', severity: 'High', url: '/dashboard/property/:id/mapping' },
  async ({ as }) => {
    const page = await ownerPage(as, owner);
    await page.goto(url(flats.id));
    await page.getByRole('button', { name: 'Edit 102' }).click();
    await page.getByLabel('Flat name').fill('Corner flat');
    await page.getByLabel(/^Floor \*?$/).selectOption({ label: 'Floor 2' });
    await form(page).getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(async () => (await units(flats.id)).find((u) => u.propertyNumber === '102')?.floorName).toBe('Floor 2');
    await page.getByLabel('Availability of 101').selectOption('SOLD');
    await expect.poll(async () => (await units(flats.id)).find((u) => u.propertyNumber === '101')?.status).toBe('SOLD');
    await page.reload();
    await expect(page.getByLabel('Availability of 101')).toHaveValue('SOLD');
    await expect(page.locator('[data-unit="102"]')).toContainText('Corner flat');
    expect(page.errors).toEqual([]);
  });

scenario({ ...base, id: 'OWNER-MAP-04', feature: 'Plot / flat mapping', title: 'Publish: the public map shows the units and availability', expected: 'Before publishing the public map is a 404; after it, visitors get both flats with their status; later draft edits stay private; the public page renders', severity: 'High', url: '/embed/map/:propertyId' },
  async ({ as }) => {
    expect((await published(flats.id)).status()).toBe(404);
    const page = await ownerPage(as, owner);
    await page.goto(url(flats.id));
    await page.getByRole('button', { name: /Review & publish/ }).click();
    await page.getByRole('button', { name: 'Publish map' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Publish' }).click();
    await expect(page.locator('[data-published]')).toBeVisible();
    const view = (await json(await published(flats.id))).data;
    expect(Object.fromEntries(view.properties.map((u: any) => [u.propertyNumber, u.status]))).toEqual({ 101: 'SOLD', 102: 'AVAILABLE' });

    const [one] = await units(flats.id);
    await owner.api.put(`/plot-maps/units/${one._id}`, { status: 'BOOKED' });
    expect((await json(await published(flats.id))).data.properties.find((u: any) => u.propertyNumber === '101').status).toBe('SOLD');

    const visitor = await as('public');
    await visitor.goto(`/embed/map/${flats.id}`);
    await expect(visitor.locator('img').first()).toBeVisible();
    await expect(visitor.locator('svg polygon').first()).toBeAttached();
    expect(page.errors).toEqual([]);
  });

scenario({ ...base, id: 'OWNER-MAP-05', feature: 'Plot / flat mapping', title: 'Delete: Cancel keeps the flat, Delete removes it', expected: 'Cancel leaves the unit in the database; confirming removes it', severity: 'High', url: '/dashboard/property/:id/mapping' },
  async ({ as }) => {
    const page = await ownerPage(as, owner);
    await page.goto(url(flats.id));
    await page.getByRole('button', { name: 'Delete 102' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Cancel' }).click();
    await expect(page.locator('[data-unit="102"]')).toBeVisible();
    expect(await units(flats.id)).toHaveLength(2);
    await page.getByRole('button', { name: 'Delete 102' }).click();
    await page.getByRole('alertdialog').getByRole('button', { name: 'Delete', exact: true }).click();
    await expect(page.locator('[data-unit="102"]')).toHaveCount(0);
    await expect.poll(async () => (await units(flats.id)).length).toBe(1);
    expect(page.errors).toEqual([]);
  });

scenario({ ...base, id: 'OWNER-MAP-06', feature: 'Plot / flat mapping', title: 'Land listing: draw a plot; publishing waits for approval', expected: 'A plot needs no floor and saves; while the listing is under verification the map cannot be published and has no public view', severity: 'Medium', url: '/dashboard/property/:id/mapping' },
  async ({ as }) => {
    const page = await ownerPage(as, owner);
    await page.goto(url(land.id));
    await uploadLayout(page);
    await page.getByRole('button', { name: 'Open the editor' }).click();
    await draw(page, 0.3, 0.3);
    await page.getByLabel(/^Plot number/).fill('P-1');
    await form(page).getByRole('button', { name: 'Save', exact: true }).click();
    await expect.poll(async () => (await units(land.id)).map((u) => u.type)).toEqual(['PLOT']);
    await expect(page.getByRole('button', { name: 'Publish map' })).toBeDisabled();
    expect((await owner.api.post(`/plot-maps/${(await draft(land.id)).project._id}/publish`, {})).status()).toBe(409);
    expect((await published(land.id)).status()).toBe(404);
    expect(page.errors).toEqual([]);
  });

scenario({ ...base, id: 'OWNER-MAP-07', feature: 'Plot / flat mapping', area: 'security', title: 'Nobody else can open or change the map', expected: 'Another owner gets 403 on read, add, edit, delete and publish, and sees a refusal in the page; a visitor gets 401; the data is unchanged', severity: 'Critical', url: '/api/plot-maps' },
  async ({ as }) => {
    const stranger = await newOwner('map-stranger');
    const map = (await draft(flats.id)).project._id;
    const [unit] = await units(flats.id);
    const anon = await anonymous();
    const tries = (api: Owner['api']) => [
      api.get(`/plot-maps/property/${flats.id}`), api.get(`/plot-maps/${map}/units`),
      api.post(`/plot-maps/${map}/units`, { propertyNumber: 'X', polygon: unit.polygon }),
      api.put(`/plot-maps/units/${unit._id}`, { status: 'AVAILABLE' }), api.delete(`/plot-maps/units/${unit._id}`),
      api.post(`/plot-maps/${map}/publish`, {}), api.delete(`/plot-maps/property/${flats.id}`),
    ];
    expect((await Promise.all(tries(stranger.api))).map((r) => r.status())).toEqual(Array(7).fill(403));
    expect((await Promise.all(tries(anon))).map((r) => r.status())).toEqual(Array(7).fill(401));
    expect(await units(flats.id)).toEqual([unit]);
    const page = await ownerPage(as, stranger);
    await page.goto(url(flats.id));
    await expect(page.getByText(/do not have permission to map this property/)).toBeVisible();
  });

// The owner's microsite builder (/dashboard/microsites/:id/build): sections,
// content, saving, publishing and what visitors do and do not see.
import type { Page } from '@playwright/test';
import { scenario, expect, test } from '../helpers/scenario';
import { anonymous, json } from '../helpers/api';
import { goLive, newListing, newOwner, ownerPage, type Owner } from '../helpers/owner';
import type { AsRole } from '../fixtures';

test.describe.configure({ mode: 'serial' });

const base = { role: 'owner' as const, area: 'feature', url: '/dashboard/microsites/:id/build' };
const PHOTO = 'https://images.unsplash.com/photo-1545324418-cc1a3fa10c00?auto=format&fit=crop&w=400&q=60';
let owner: Owner;
let title: string;
let id: string;
let slug: string;

test.beforeAll(async () => {
  owner = await newOwner('site-editor');
  const listing = await newListing(owner);
  title = listing.title;
  await goLive(owner, listing.id);
  const made = await owner.api.post('/microsites', { entity_type: 'property', entity_id: listing.id, template_id: 'custom', sections: [
    { sectionType: 'hero', isVisible: true, sectionData: {}, settings: {} },
    { sectionType: 'overview', isVisible: true, sectionData: {}, settings: {} },
    { sectionType: 'footer', isVisible: true, sectionData: {}, settings: {} },
  ], theme: {}, navbar: {} });
  expect(made.status(), await made.text()).toBe(201);
  const m = (await json(made)).data.microsite;
  id = m.id;
  slug = m.slug;
});

const server = async () => (await json(await owner.api.get(`/microsites/${id}`))).data;
const types = async () => (await server()).sections.map((s: any) => s.sectionType);
const row = (page: Page, label: string) => page.locator('[data-row]').filter({ has: page.getByRole('button', { name: label, exact: true }) });
const addSection = (page: Page, label: string) => page.locator('.palette').getByRole('button', { name: label, exact: true }).click();

async function open(as: AsRole) {
  const page = await ownerPage(as, owner);
  await page.goto(`/dashboard/microsites/${id}/build`);
  await expect(row(page, 'Hero')).toBeVisible();
  return page;
}
async function save(page: Page) {
  await page.getByRole('button', { name: 'Save Draft' }).click();
  await expect(page.getByText('All changes saved')).toBeVisible();
}
async function publish(page: Page) {
  await page.getByRole('button', { name: 'Publish', exact: true }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Publish', exact: true }).click();
  await expect(page.getByText(/^Published at/)).toBeVisible();
}
const publicPage = async () => (await anonymous()).get(`/microsites/public/${slug}`);

scenario({ ...base, id: 'OWNER-SITE-01', feature: 'Microsite editor', title: 'Add sections, edit text and an image, save draft', expected: 'New sections land above the footer; their text and image address are saved and still there after a reload', severity: 'High' },
  async ({ as }) => {
    const page = await open(as);
    await addSection(page, 'Text');
    await page.getByLabel('Heading').fill('QA heading');
    await page.getByRole('textbox', { name: 'Text', exact: true }).fill('QA body copy for the microsite');
    await addSection(page, 'Image');
    await page.getByLabel('Image URL').fill(PHOTO);
    await save(page);
    expect(await types()).toEqual(['hero', 'overview', 'text', 'image', 'footer']);
    await page.reload();
    await row(page, 'Text').getByRole('button', { name: 'Text', exact: true }).click();
    await expect(page.getByLabel('Heading')).toHaveValue('QA heading');
    expect((await server()).sections.find((s: any) => s.sectionType === 'image').sectionData.image).toBe(PHOTO);
    expect(page.errors).toEqual([]);
  });

scenario({ ...base, id: 'OWNER-SITE-02', feature: 'Microsite editor', title: 'Reorder with the buttons and by keyboard drag', expected: 'The new order is saved', severity: 'Medium' },
  async ({ as }) => {
    const page = await open(as);
    await row(page, 'Text').getByRole('button', { name: 'Text', exact: true }).click();
    await page.getByRole('button', { name: 'Move selected up' }).click();
    await save(page);
    expect(await types()).toEqual(['hero', 'text', 'overview', 'image', 'footer']);
    const handle = page.getByRole('button', { name: 'Reorder Image' });
    await handle.focus();
    for (const key of ['Space', 'ArrowUp', 'Space']) { await page.keyboard.press(key); await page.waitForTimeout(250); } // the drag library animates each step
    await save(page);
    expect(await types()).toEqual(['hero', 'text', 'image', 'overview', 'footer']);
    expect(page.errors).toEqual([]);
  });

scenario({ ...base, id: 'OWNER-SITE-03', feature: 'Microsite editor', title: 'Delete a section: Cancel keeps it, Remove deletes it, Undo restores it', expected: 'Only a confirmed removal changes the saved page, and Undo brings the section back', severity: 'Medium' },
  async ({ as }) => {
    const page = await open(as);
    // a row shows its delete button only while pointed at or selected
    const remove = async () => {
      await row(page, 'Property Overview').hover();
      await row(page, 'Property Overview').getByRole('button', { name: 'Remove Property Overview' }).click();
    };
    await remove();
    await page.getByRole('dialog').getByRole('button', { name: 'Cancel' }).click();
    await expect(row(page, 'Property Overview')).toHaveCount(1);
    await remove();
    await page.getByRole('button', { name: 'Remove section' }).click();
    await save(page);
    expect(await types()).toEqual(['hero', 'text', 'image', 'footer']);
    await page.getByRole('button', { name: 'Undo' }).click();
    await save(page);
    expect(await types()).toEqual(['hero', 'text', 'image', 'overview', 'footer']);
    expect(page.errors).toEqual([]);
  });

scenario({ ...base, id: 'OWNER-SITE-04', feature: 'Microsite editor', title: 'Publish: visitors see the saved page without hidden sections', expected: 'A hidden section is not sent to visitors; the visible text shows on the public page', severity: 'High' },
  async ({ as }) => {
    expect((await publicPage()).status()).toBe(404);
    const page = await open(as);
    await row(page, 'Image').getByRole('button', { name: 'Hide Image' }).click();
    await save(page);
    await publish(page);
    const body = await (await publicPage()).text();
    expect(body).toContain('QA body copy for the microsite');
    expect(body).not.toContain(PHOTO);
    const visitor = await as('public');
    await visitor.goto(`/site/${slug}`);
    await expect(visitor.getByText('QA body copy for the microsite')).toBeVisible();
    await expect(visitor.locator(`img[src="${PHOTO}"]`)).toHaveCount(0);
    expect(page.errors).toEqual([]);
  });

scenario({ ...base, id: 'OWNER-SITE-05', feature: 'Microsite editor', title: 'Unpublished edits stay private until published again', expected: 'A saved edit and a shown section are not public until Publish; then they are', severity: 'Critical' },
  async ({ as }) => {
    const page = await open(as);
    await row(page, 'Text').getByRole('button', { name: 'Text', exact: true }).click();
    await page.getByRole('textbox', { name: 'Text', exact: true }).fill('QA secret draft wording');
    await row(page, 'Image').getByRole('button', { name: 'Show Image' }).click();
    await save(page);
    await expect(page.getByText('Changes not published')).toBeVisible();
    const before = await (await publicPage()).text();
    expect(before).not.toContain('QA secret draft wording');
    expect(before).not.toContain(PHOTO);
    expect((await (await anonymous()).get(`/microsites/public/${slug}?preview=1`)).status()).toBe(401);
    await publish(page);
    const after = await (await publicPage()).text();
    expect(after).toContain('QA secret draft wording');
    expect(after).toContain(PHOTO);
    expect(page.errors).toEqual([]);
  });

scenario({ ...base, id: 'OWNER-SITE-06', feature: 'Microsite editor', title: 'The public microsite on desktop and phone', expected: 'At 1440 and 375 px the page shows the title and text with no sideways scroll', severity: 'Medium', url: '/site/:slug' },
  async ({ as }) => {
    for (const viewport of [{ width: 1440, height: 900 }, { width: 375, height: 812 }]) {
      const visitor = await as('public', viewport);
      await visitor.goto(`/site/${slug}`);
      await expect(visitor.getByText(title).first()).toBeVisible();
      await expect(visitor.getByText('QA secret draft wording')).toBeVisible();
      expect(await visitor.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), `${viewport.width}px`).toBeLessThanOrEqual(1);
    }
  });

scenario({ ...base, id: 'OWNER-SITE-07', feature: 'Microsite editor', title: 'Unpublish takes the page offline and keeps the draft', expected: 'Visitors get 404; the draft sections remain', severity: 'High' },
  async ({ as }) => {
    const page = await open(as);
    await page.getByRole('button', { name: 'Unpublish' }).click();
    await page.getByRole('dialog').getByRole('button', { name: 'Unpublish' }).click();
    await expect.poll(async () => (await publicPage()).status()).toBe(404);
    expect(await types()).toEqual(['hero', 'text', 'image', 'overview', 'footer']);
    const visitor = await as('public');
    await visitor.goto(`/site/${slug}`);
    await expect(visitor.getByText('QA secret draft wording')).toHaveCount(0);
    expect(page.errors).toEqual([]);
  });

scenario({ ...base, id: 'OWNER-SITE-08', feature: 'Microsite editor', area: 'security', title: 'Nobody else can open or change the microsite', expected: 'Another owner is refused (403 or 404) on read, save, publish, unpublish and delete; the draft is unchanged', severity: 'Critical', url: '/api/microsites/:id' },
  async () => {
    const stranger = await newOwner('site-stranger');
    const before = await server();
    const results = await Promise.all([
      stranger.api.get(`/microsites/${id}`), stranger.api.put(`/microsites/${id}/draft`, { revision: before.microsite.revision, sections: [{ sectionType: 'text' }] }),
      stranger.api.post(`/microsites/${id}/publish`, {}), stranger.api.post(`/microsites/${id}/unpublish`, {}), stranger.api.delete(`/microsites/${id}`),
    ]);
    for (const r of results) expect([403, 404]).toContain(r.status());
    expect((await server()).sections).toEqual(before.sections);
  });

// The owner's rental management (/rentals): organization, property, rooms and
// beds, tenants, bookings, stays, history, validation and isolation.
// The app records a token amount that staff say they received; it does not take
// payments, so there is no payment workflow to test beyond that record.
import type { Page } from '@playwright/test';
import { scenario, expect, test } from '../helpers/scenario';
import { anonymous, json } from '../helpers/api';
import { newOwner, ownerPage, type Owner } from '../helpers/owner';
import type { AsRole } from '../fixtures';

test.describe.configure({ mode: 'serial' });

const base = { role: 'owner' as const, area: 'feature', url: '/rentals' };
const day = (offset: number) => new Date(Date.now() + offset * 864e5).toLocaleDateString('en-CA');
let owner: Owner;
let stranger: Owner;
let org: string;
let pid: string;
let tenantId: string;
let bookingId: string;

test.beforeAll(async () => {
  owner = await newOwner('rental-flow');
  stranger = await newOwner('rental-other');
});

const get = async (path: string) => {
  const r = await owner.api.get(path);
  expect(r.status(), `${path}: ${await r.text()}`).toBe(200);
  return json(r);
};
const root = () => `/rentals/organizations/${org}`;
const board = () => get(`/rentals/properties/${pid}/board`);
const allBeds = async () => {
  const b = await board();
  return (b.data ?? b.floors).flatMap((f: any) => f.rooms.flatMap((r: any) => r.beds.map((bed: any) => ({ ...bed, room: r.number }))));
};
const bedStatus = async (number: string) => (await allBeds()).find((b: any) => b.number === number)?.status;
const dialog = (page: Page) => page.getByRole('dialog');
// labels carry a required marker, so match from the start of the name
const field = (page: Page, label: string) => dialog(page).getByLabel(new RegExp(`^${label.replace(/[()₹]/g, '\\$&')}`));

async function open(as: AsRole, path: string) {
  const page = await ownerPage(as, owner);
  await page.goto(path);
  return page;
}
async function pickBed(page: Page, number: string) {
  const select = field(page, 'Bed');
  const option = select.locator('option', { hasText: `Bed ${number}` });
  await expect(option).toHaveCount(1);
  await select.selectOption((await option.getAttribute('value'))!);
}

scenario({ ...base, id: 'OWNER-RENTAL-01', feature: 'Rental organization', title: 'Create and edit the organization, with validation', expected: 'An empty name is refused; the organization is created once and edits survive a reload', severity: 'High' },
  async ({ as }) => {
    const page = await open(as, '/rentals');
    await page.getByRole('button', { name: 'Create organization' }).click();
    await expect(page.locator('span.err', { hasText: 'Enter the organization name' })).toBeVisible();
    expect((await get('/rentals/me')).organizations).toHaveLength(0);

    await page.getByLabel(/^Business or organization name/).fill('QA-E2E Rentals');
    await page.getByRole('button', { name: 'Create organization' }).click();
    await expect.poll(async () => (await get('/rentals/me')).organizations.length).toBe(1);
    org = (await get('/rentals/me')).organizations[0].id;
    expect((await owner.api.post('/rentals/organizations', { name: 'Second one' })).status()).toBe(409);

    await page.goto('/rentals/settings');
    await page.getByLabel(/^Business or organization name/).fill('QA-E2E Rentals edited');
    await page.getByLabel(/^Phone/).fill('9876501234');
    await page.getByRole('button', { name: 'Save changes' }).click();
    await expect.poll(async () => (await get('/rentals/me')).organizations[0].name).toBe('QA-E2E Rentals edited');
    await page.reload();
    await expect(page.getByLabel(/^Phone/)).toHaveValue('9876501234');
    expect(page.errors).toEqual([]);
  });

scenario({ ...base, id: 'OWNER-RENTAL-02', feature: 'Rental property and rooms', title: 'Add a property, a floor, a room and its beds', expected: 'Required fields are enforced; duplicate room numbers are refused; the board holds two available beds', severity: 'High' },
  async ({ as }) => {
    const page = await open(as, '/rentals/properties/new');
    await page.getByRole('button', { name: 'Add property' }).click();
    await expect(page.getByText('Enter the property name').first()).toBeVisible();

    await page.getByLabel(/^Property name/).fill('QA-E2E PG');
    await page.getByLabel(/^Locality/).fill('Adyar');
    await page.getByLabel(/^City/).fill('Chennai');
    await page.getByRole('button', { name: 'Add property' }).click();
    await page.waitForURL(/\/rentals\/properties\/[0-9a-f]{24}/);
    pid = page.url().match(/properties\/([0-9a-f]{24})/)![1];

    await page.getByRole('button', { name: 'Add floor' }).click();
    await field(page, 'Floor number').fill('1');
    await dialog(page).getByRole('button', { name: 'Save floor' }).click();
    await expect(dialog(page)).toHaveCount(0);

    const addRoom = async () => {
      await page.getByRole('button', { name: 'Room', exact: true }).click();
      await field(page, 'Room number').fill('101');
      await field(page, 'Monthly rent per bed').fill('7000');
      await dialog(page).getByRole('button', { name: 'Save room' }).click();
    };
    await addRoom();
    await expect(page.getByRole('article', { name: 'Room 101' })).toBeVisible();
    await addRoom();
    await expect(dialog(page).getByText(/already/i).first()).toBeVisible();
    await dialog(page).getByRole('button', { name: 'Cancel' }).click();

    if ((await allBeds()).length === 0) {
      await page.getByRole('button', { name: 'Add beds to room 101' }).click();
      await dialog(page).getByRole('button', { name: 'Add beds' }).click();
    }
    await expect.poll(async () => (await allBeds()).map((b: any) => `${b.number}:${b.status}`)).toEqual(['A:available', 'B:available']);
    expect(page.errors).toEqual([]);
  });

scenario({ ...base, id: 'OWNER-RENTAL-03', feature: 'Rental availability', title: 'Block a bed and make it available again', expected: 'The new bed status is saved, shown on the board and kept out of the vacancy list', severity: 'Medium' },
  async ({ as }) => {
    const page = await open(as, `/rentals/properties/${pid}`);
    const set = async (from: string, to: string) => {
      await page.getByRole('button', { name: `Bed B, ${from}` }).click();
      await field(page, 'Status').selectOption(to);
      await dialog(page).getByRole('button', { name: 'Save bed' }).click();
      await expect(dialog(page)).toHaveCount(0);
    };
    await set('Available', 'blocked');
    await page.reload();
    await expect(page.getByRole('button', { name: 'Bed B, Blocked' })).toBeVisible();
    expect((await get(`${root()}/vacancies?property=${pid}`)).data.map((b: any) => b.bed)).toEqual(['A']);
    await set('Blocked', 'available');
    await expect.poll(() => bedStatus('B')).toBe('available');
  });

scenario({ ...base, id: 'OWNER-RENTAL-04', feature: 'Tenants', title: 'Register and edit a tenant, with validation', expected: 'Missing name and phone are refused, a repeated phone gives 409, edits are saved', severity: 'High' },
  async ({ as }) => {
    const page = await open(as, '/rentals/tenants');
    await page.getByRole('button', { name: 'Register tenant' }).click();
    await dialog(page).getByRole('button', { name: 'Register' }).click();
    await expect(dialog(page).getByText('Enter the tenant’s name').first()).toBeVisible();
    expect((await get(`${root()}/tenants`)).pagination.total).toBe(0);

    await field(page, 'Full name').fill('QA-E2E Tenant');
    await dialog(page).getByLabel(/^Phone/).first().fill('9876500001');
    await dialog(page).getByRole('button', { name: 'Register' }).click();
    await page.waitForURL(/\/rentals\/tenants\/[0-9a-f]{24}/);
    tenantId = page.url().match(/tenants\/([0-9a-f]{24})/)![1];

    const again = await owner.api.post(`${root()}/tenants`, { property_id: pid, name: 'Same phone', phone: '9876500001' });
    expect(again.status()).toBe(409);

    await page.getByRole('button', { name: 'Edit', exact: true }).click();
    await field(page, 'Occupation').fill('Engineer');
    await dialog(page).getByRole('button', { name: 'Save' }).click();
    await expect(dialog(page)).toHaveCount(0);
    await page.reload();
    await expect(page.getByText('Engineer')).toBeVisible();
    expect(page.errors).toEqual([]);
  });

scenario({ ...base, id: 'OWNER-RENTAL-05', feature: 'Bookings', title: 'Book a bed with a token record, then cancel with a reason', expected: 'The bed is reserved and cannot be booked twice; past dates are refused; cancelling needs a reason and frees the bed', severity: 'Critical' },
  async ({ as }) => {
    const free = (await get(`${root()}/vacancies?property=${pid}&for=booking`)).data;
    const bedA = free.find((b: any) => b.bed === 'A').id;
    const past = await owner.api.post(`${root()}/bookings`, { tenant_id: tenantId, bed_id: bedA, move_in_date: day(-3) });
    expect(past.status()).toBe(422);

    const page = await open(as, `/rentals/tenants/${tenantId}`);
    await page.getByRole('button', { name: 'Book a bed' }).click();
    await pickBed(page, 'A');
    await field(page, 'Move-in date').fill(day(5));
    await field(page, 'Token amount received').fill('2000');
    await field(page, 'Token note').fill('QA cash');
    await dialog(page).getByRole('button', { name: 'Confirm booking' }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect.poll(() => bedStatus('A')).toBe('reserved');
    const made = (await get(`${root()}/bookings?status=confirmed`)).data;
    expect(made).toHaveLength(1);
    expect(made[0].token_amount).toBe(2000);
    bookingId = made[0].id;

    const other = (await json(await owner.api.post(`${root()}/tenants`, { property_id: pid, name: 'QA-E2E Second', phone: '9876500002' }))).data;
    const twice = await owner.api.post(`${root()}/bookings`, { tenant_id: other.id, bed_id: bedA, move_in_date: day(5) });
    expect(twice.status()).toBe(409);

    await page.getByRole('button', { name: 'Cancel booking' }).click();
    await dialog(page).getByRole('button', { name: 'Cancel booking' }).click();
    await expect(dialog(page).getByText('Give a reason').first()).toBeVisible();
    expect(await bedStatus('A')).toBe('reserved');
    await field(page, 'Reason').fill('QA plans changed');
    await dialog(page).getByRole('button', { name: 'Cancel booking' }).click();
    await expect(dialog(page)).toHaveCount(0);
    await expect.poll(() => bedStatus('A')).toBe('available');
    expect((await get(`${root()}/bookings?status=cancelled`)).data[0].id).toBe(bookingId);
    expect((await owner.api.post(`${root()}/bookings/${bookingId}/cancel`, { reason: 'again' })).status()).toBe(409);
  });

scenario({ ...base, id: 'OWNER-RENTAL-06', feature: 'Stays and history', title: 'Book, move in, give notice, transfer, move out, read the history', expected: 'Booking turns into a stay, bed statuses follow each step, and the tenant page keeps the full history', severity: 'Critical' },
  async ({ as }) => {
    const page = await open(as, `/rentals/tenants/${tenantId}`);
    const submit = async (name: string) => {
      await dialog(page).getByRole('button', { name, exact: true }).click();
      await expect(dialog(page)).toHaveCount(0);
    };
    await page.getByRole('button', { name: 'Book a bed' }).click();
    await pickBed(page, 'A');
    await submit('Confirm booking');
    await expect.poll(() => bedStatus('A')).toBe('reserved');

    await page.getByRole('button', { name: 'Move in', exact: true }).click();
    await submit('Move in');
    await expect.poll(() => bedStatus('A')).toBe('occupied');
    await expect(page.getByRole('region', { name: 'Current stay' })).toBeVisible();
    expect((await get(`${root()}/bookings?status=checked_in`)).data).toHaveLength(1);

    await page.getByRole('button', { name: 'Record notice' }).click();
    await field(page, 'Expected move-out date').fill(day(20));
    await submit('Save notice');
    expect((await get(`${root()}/stays?view=notice`)).data).toHaveLength(1);

    await page.getByRole('button', { name: 'Transfer', exact: true }).click();
    await pickBed(page, 'B');
    await submit('Transfer');
    await expect.poll(() => bedStatus('B')).toBe('occupied');
    expect(await bedStatus('A')).toBe('available');

    await page.getByRole('button', { name: 'Move out', exact: true }).click();
    await submit('Confirm move-out');
    await expect.poll(() => bedStatus('B')).toBe('available');

    const detail = await get(`${root()}/tenants/${tenantId}`);
    expect(detail.data.status).toBe('moved_out');
    expect(detail.stays.map((s: any) => s.end_reason).sort()).toEqual(['moved_out', 'transferred']);
    expect(detail.bookings.map((b: any) => b.status).sort()).toEqual(['cancelled', 'checked_in']);
    await page.reload();
    await expect(page.getByRole('heading', { name: 'Stay history' })).toBeVisible();
    await expect(page.getByText(/· transferred/)).toBeVisible();
    await expect(page.getByText(/· moved out/)).toBeVisible();
    expect(page.errors).toEqual([]);
  });

scenario({ ...base, id: 'OWNER-RENTAL-07', feature: 'Rental isolation', title: 'Another owner and a visitor cannot reach the records', expected: 'Every read and write by another owner is 403 or 404, anonymous is 401, and nothing changes', severity: 'Critical', area: 'security' },
  async () => {
    const calls = (api: typeof owner.api) => [
      api.get(`${root()}/summary`),
      api.get(`${root()}/tenants`),
      api.get(`${root()}/tenants/${tenantId}`),
      api.get(`${root()}/bookings`),
      api.get(`/rentals/properties/${pid}`),
      api.get(`/rentals/properties/${pid}/board`),
      api.put(`/rentals/organizations/${org}`, { name: 'Taken over' }),
      api.put(`${root()}/tenants/${tenantId}`, { name: 'Taken over' }),
      api.post(`${root()}/tenants`, { property_id: pid, name: 'Intruder', phone: '9876500099' }),
      api.post(`${root()}/bookings/${bookingId}/cancel`, { reason: 'intrusion' }),
      api.post(`/rentals/properties/${pid}/floors`, { number: 9 }),
    ];
    for (const r of await Promise.all(calls(stranger.api))) expect([403, 404], r.url()).toContain(r.status());
    for (const r of await Promise.all(calls(await anonymous()))) expect(r.status(), r.url()).toBe(401);

    expect((await get('/rentals/me')).organizations[0].name).toBe('QA-E2E Rentals edited');
    expect((await get(`${root()}/tenants/${tenantId}`)).data.name).toBe('QA-E2E Tenant');
    expect((await get(`${root()}/tenants`)).pagination.total).toBe(2);
  });

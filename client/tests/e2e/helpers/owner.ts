// Building blocks for the owner workflow tests: each test makes its own approved
// owner and records, so the files can run side by side.
import zlib from 'node:zlib';
import { expect, type Page } from '@playwright/test';
import type { AsRole } from '../fixtures';
import { asRole, json } from './api';
import { registerFresh, approve, sampleProperty } from './fresh';
import { qa } from './page';

export type Owner = Awaited<ReturnType<typeof registerFresh>>;

export async function newOwner(label = 'flow') {
  const u = await registerFresh('owner', label as any);
  await approve(await asRole('admin'), u.id);
  return u;
}

export async function newListing(u: Owner, over: Record<string, unknown> = {}) {
  const r = await u.api.post('/properties', { ...sampleProperty(qa('workflow listing')), ...over });
  expect(r.status(), await r.text()).toBe(201);
  return (await json(r)).data as { id: string; title: string; slug: string };
}

/** Admin approval, then the owner publishes. */
export async function goLive(u: Owner, id: string) {
  const r = await (await asRole('admin')).put(`/admin/properties/${id}/review`, { decision: 'approved', override_reason: 'Approved by the browser tests' });
  expect(r.status(), await r.text()).toBe(200);
  const p = await u.api.post(`/properties/${id}/publish`, {});
  expect(p.status(), await p.text()).toBe(200);
}

/** A page signed in as this owner. `errors` collects uncaught page errors. */
export async function ownerPage(as: AsRole, u: Owner, viewport?: { width: number; height: number }) {
  const page: Page & { errors: string[] } = Object.assign(await as({ token: u.token }, viewport), { errors: [] as string[] });
  page.on('pageerror', (e) => page.errors.push(e.message));
  await page.addInitScript(() => { try { localStorage.setItem('rni.mapping.guide.v1', '1'); } catch { /* no storage */ } });
  return page;
}

/** A plain grey PNG of the given size, made here so no outside image is needed. */
export function png(width = 1600, height = 1000) {
  const crcTable = Array.from({ length: 256 }, (_, n) => { let c = n; for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1; return c >>> 0; });
  const crc = (b: Buffer) => { let c = 0xffffffff; for (const x of b) c = crcTable[(c ^ x) & 255] ^ (c >>> 8); return (c ^ 0xffffffff) >>> 0; };
  const chunk = (type: string, data: Buffer) => {
    const body = Buffer.concat([Buffer.from(type), data]);
    const head = Buffer.alloc(4); head.writeUInt32BE(data.length);
    const tail = Buffer.alloc(4); tail.writeUInt32BE(crc(body));
    return Buffer.concat([head, body, tail]);
  };
  const ihdr = Buffer.alloc(13); ihdr.writeUInt32BE(width, 0); ihdr.writeUInt32BE(height, 4); ihdr[8] = 8; ihdr[9] = 0;
  const raw = Buffer.alloc((width + 1) * height, 200);
  for (let y = 0; y < height; y += 1) raw[y * (width + 1)] = 0;
  return Buffer.concat([Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]), chunk('IHDR', ihdr), chunk('IDAT', zlib.deflateSync(raw)), chunk('IEND', Buffer.alloc(0))]);
}

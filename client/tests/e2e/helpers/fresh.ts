import { request } from '@playwright/test';
import { API_URL } from './env';
import { Api, anonymous, json } from './api';
import { FRESH_PASSWORD } from './accounts';

let counter = 0;

/** Registers a brand-new account through the public API. Its email is on the reserved qa.test domain. */
export async function registerFresh(role: 'owner' | 'buyer' | 'agent' | 'builder' | 'service', label = role) {
  counter += 1;
  const email = `qa.${label}.${Date.now().toString(36)}${counter}@qa.test`;
  const phone = `6${String(Date.now()).slice(-6)}${String(counter).padStart(3, '0')}`.slice(0, 10).padEnd(10, '1');
  const ctx = await request.newContext();
  const res = await ctx.post(`${API_URL}/auth/register`, { data: { name: `QA Fresh ${label} ${counter}`, email, phone, password: FRESH_PASSWORD, role } });
  if (res.status() !== 201) throw new Error(`register failed: ${res.status()} ${await res.text()}`);
  const body = await res.json();
  return { id: body.user.id as string, email, phone, name: body.user.name as string, token: body.token as string, api: new Api(ctx, body.token) };
}

export async function approve(admin: Api, userId: string) {
  const res = await admin.put(`/admin/users/${userId}/approval`, { approval_status: 'approved' });
  if (!res.ok()) throw new Error(`approve failed: ${res.status()} ${await res.text()}`);
}

export const sampleProperty = (title: string) => ({
  title, purpose: 'sale', property_type: 'apartment', price: 6500000, locality: 'Adyar', city: 'Chennai', built_up_area: 1100,
  owner_info: { declared: true },
});

export { anonymous, json };

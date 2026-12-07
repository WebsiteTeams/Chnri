import { request, type APIRequestContext, type APIResponse } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';
import { API_URL, AUTH_DIR } from './env';
import { ROLES, authFile, type RoleKey } from './accounts';

export interface Json { [k: string]: any }

/** An API client for one signed-in role (or nobody). Each call is a real HTTP request to the real API. */
export class Api {
  constructor(private ctx: APIRequestContext, public token?: string) {}
  private headers(extra: Record<string, string> = {}) {
    return { ...(this.token ? { Authorization: `Bearer ${this.token}` } : {}), ...extra };
  }
  get(url: string, opts: { headers?: Record<string, string> } = {}) { return this.ctx.get(API_URL + url, { headers: this.headers(opts.headers) }); }
  post(url: string, data?: unknown, opts: { headers?: Record<string, string>; multipart?: Record<string, any> } = {}) {
    return this.ctx.post(API_URL + url, { headers: this.headers(opts.headers), ...(opts.multipart ? { multipart: opts.multipart } : { data }) });
  }
  put(url: string, data?: unknown) { return this.ctx.put(API_URL + url, { headers: this.headers(), data }); }
  patch(url: string, data?: unknown) { return this.ctx.patch(API_URL + url, { headers: this.headers(), data }); }
  delete(url: string) { return this.ctx.delete(API_URL + url, { headers: this.headers() }); }
  dispose() { return this.ctx.dispose(); }
}

export async function anonymous() { return new Api(await request.newContext()); }

export async function login(email: string, password: string, headers: Record<string, string> = {}) {
  const ctx = await request.newContext();
  const res = await ctx.post(`${API_URL}/auth/login`, { data: { email, password }, headers });
  return { res, ctx, body: (await res.json().catch(() => ({}))) as Json };
}

export function tokenOf(role: RoleKey): string {
  return JSON.parse(fs.readFileSync(path.join(AUTH_DIR, `${role}.token.json`), 'utf8')).token;
}

export async function asRole(role: RoleKey) {
  if (role === 'public') return anonymous();
  return new Api(await request.newContext(), tokenOf(role));
}

export async function asAccount(email: string, password: string) {
  const { res, ctx, body } = await login(email, password);
  if (!res.ok()) throw new Error(`QA login failed for ${email}: ${res.status()} ${JSON.stringify(body)}`);
  return new Api(ctx, body.token);
}

export async function json(res: APIResponse): Promise<Json> {
  return (await res.json().catch(() => ({}))) as Json;
}

/** Fixture ids written by global setup (organizations, properties of the rental team). */
export function fixtures(): Json {
  return JSON.parse(fs.readFileSync(path.join(AUTH_DIR, 'fixtures.json'), 'utf8'));
}

export const emailOf = (role: RoleKey) => ROLES[role].email!;

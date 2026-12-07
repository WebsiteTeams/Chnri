import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const WEB_PORT = process.env.E2E_WEB_PORT || '5773';
export const API_PORT = process.env.E2E_API_PORT || '5701';
export const WEB_URL = process.env.E2E_BASE_URL || `http://localhost:${WEB_PORT}`;
export const API_URL = process.env.E2E_API_URL || `http://localhost:${API_PORT}/api`;

/** The suite creates, edits and deletes records, so it only ever runs against a local copy. */
export function assertLocal(url: string) {
  const host = new URL(url).hostname;
  if (!['localhost', '127.0.0.1', '[::1]', '::1'].includes(host)) {
    throw new Error(`E2E tests create and change data. Refusing to run against ${host}; use a local environment.`);
  }
}

export const E2E_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const AUTH_DIR = path.join(E2E_DIR, 'reports', '.auth');
export const REPORT_DIR = path.join(E2E_DIR, 'reports');

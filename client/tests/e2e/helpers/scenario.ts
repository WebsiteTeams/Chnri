// Every test is registered through `scenario`, which records, as annotations in
// the results file, which role it belongs to and what it expects. The role
// reports (docs/qa) are built from those annotations and the real outcomes: a
// test that was not run is never reported as passed.
import { test, expect, type AsRole } from '../fixtures';
import type { Page, TestInfo, Browser } from '@playwright/test';
import type { RoleKey } from './accounts';

export type Severity = 'Critical' | 'High' | 'Medium' | 'Low' | 'Informational';
export interface Meta {
  /** e.g. ADMIN-NAV-03: unique */
  id: string;
  role: RoleKey;
  feature: string;
  title: string;
  /** the behaviour a correct application shows */
  expected: string;
  /** what kind of check: dashboard, navigation, auth, feature, security, responsive, public, service-provider */
  area?: string;
  /** how serious a failure would be */
  severity?: Severity;
  /** run on Firefox and WebKit too */
  cross?: boolean;
  /** the page or API route under test */
  url?: string;
}

type Body = (args: { page: Page; browser: Browser; request: any; as: AsRole }, info: TestInfo) => Promise<void>;

const seen = new Set<string>();

const annotations = (m: Meta, extra: { type: string; description: string }[] = []) => [
  { type: 'role', description: m.role },
  { type: 'feature', description: m.feature },
  { type: 'expected', description: m.expected },
  { type: 'severity', description: m.severity || 'Medium' },
  { type: 'area', description: m.area || 'feature' },
  ...(m.url ? [{ type: 'url', description: m.url }] : []),
  ...extra,
];

export function scenario(m: Meta, body: Body) {
  if (seen.has(m.id)) throw new Error(`Duplicate scenario id ${m.id}`);
  seen.add(m.id);
  test(`[${m.id}] ${m.feature} › ${m.title}`, { annotation: annotations(m), tag: m.cross ? ['@cross'] : [] }, body as any);
}

/** A scenario that cannot be run here. `outcome` says why, and it is reported as such, never as a pass. */
export function unavailable(m: Meta, outcome: 'Blocked' | 'Not Implemented' | 'Not Applicable', reason: string) {
  if (seen.has(m.id)) throw new Error(`Duplicate scenario id ${m.id}`);
  seen.add(m.id);
  test(`[${m.id}] ${m.feature} › ${m.title}`, {
    annotation: annotations(m, [{ type: 'outcome', description: outcome }, { type: 'reason', description: reason }]),
  }, async () => { test.skip(true, `${outcome}: ${reason}`); });
}

export { test, expect };

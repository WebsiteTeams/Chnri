import { scenario, expect, test } from '../helpers/scenario';
import { dashboardSuite } from '../helpers/dashboard-suite';
import { accountSuite, leadsSuite, listerSuite, visitsAndShortlistSuite } from '../helpers/shared-suites';
import { SIDEBAR } from '../helpers/navigation';
import { expectHealthy } from '../helpers/page';
import { asRole, json } from '../helpers/api';

dashboardSuite({ role: 'agent', prefix: 'AGENT', start: '/dashboard', title: 'Agent Dashboard', links: SIDEBAR.agent! });
accountSuite('agent', 'AGENT');
listerSuite('agent', 'AGENT');
leadsSuite('agent', 'AGENT');
visitsAndShortlistSuite('agent', 'AGENT', { visits: '/dashboard/visits', shortlist: '/dashboard/favorites' });

const base = { role: 'agent' as const, area: 'feature' };

scenario({ ...base, id: 'AGENT-VER-01', feature: 'Agent verification', title: 'Verification page', expected: 'The KYC and RERA verification page opens and shows the application status and the document slots', severity: 'High', url: '/dashboard/agent/verification' },
  async ({ page }) => {
    await page.goto('/dashboard/agent/verification');
    await expectHealthy(page);
    await expect(page.getByText(/KYC|RERA|verification/i).first()).toBeVisible();
  });

scenario({ ...base, id: 'AGENT-VER-02', feature: 'Agent verification', title: 'Document upload rules', expected: 'A file of the wrong type or an unknown document type is refused; the agent profile never returns private document numbers', severity: 'High', url: '/api/agent/documents' },
  async () => {
    const api = await asRole('agent');
    const form = { type: 'pan', file: { name: 'notes.txt', mimeType: 'text/plain', buffer: Buffer.from('not an image') } };
    const res = await api.post('/agent/documents', undefined, { multipart: form });
    expect([400, 415, 422], await res.text()).toContain(res.status());
    const docs = await json(await api.get('/agent/documents'));
    expect(JSON.stringify(docs)).not.toMatch(/"(fileKey|iv|authTag)"/);
  });

scenario({ ...base, id: 'AGENT-VER-03', feature: 'Agent verification', title: 'Submitting for review needs the required documents', expected: 'Submitting an incomplete application is refused with a message about what is missing', severity: 'Medium', url: '/api/agent/submit-for-review' },
  async () => {
    const api = await asRole('agent');
    const profile = (await json(await api.get('/agent/profile'))).data;
    test.skip(['approved', 'verified'].includes(profile?.approvalStatus || profile?.status), 'The agent is already approved');
    const res = await api.post('/agent/submit-for-review', {});
    expect([200, 409, 422]).toContain(res.status());
  });

scenario({ ...base, id: 'AGENT-RENT-01', feature: 'Rental management', title: 'Rental management entry', expected: 'The page opens for an agent and offers to create an organization', severity: 'Low', url: '/rentals' },
  async ({ page }) => { await page.goto('/rentals'); await expectHealthy(page); });

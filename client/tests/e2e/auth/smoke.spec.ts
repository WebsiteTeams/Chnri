import { scenario, expect } from '../helpers/scenario';
import { expectHealthy } from '../helpers/page';

scenario({ id: 'INFRA-01', role: 'public', feature: 'Setup', title: 'Home page loads', expected: 'The home page shows its main heading', cross: true, url: '/' },
  async ({ page }) => {
    await page.goto('/');
    await expectHealthy(page);
    await expect(page.getByRole('heading', { level: 1 })).toContainText(/Connecting/);
  });

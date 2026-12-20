import { expect, test } from './fixtures.js';

test('status page reports the API and database as available', async ({ page }) => {
  await page.goto('/status');
  await expect(page).toHaveTitle('System status · OpsTrack');
  await expect(page.getByRole('heading', { name: 'System status' })).toBeVisible();
  await expect(page.getByRole('listitem').filter({ hasText: 'API server' })).toContainText(
    'Operational',
  );
  await expect(page.getByRole('listitem').filter({ hasText: 'MongoDB' })).toContainText(
    'Operational',
  );
});

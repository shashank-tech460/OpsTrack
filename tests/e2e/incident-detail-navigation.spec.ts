import { expect, test } from './fixtures.js';
import { seedIncident, seedService, signIn, signInApi } from './workflow-helpers.js';

test('recovers an invalid detail read and ignores an older response after opening a different incident', async ({
  page,
  request,
  opsTrack,
}) => {
  const headers = await signInApi(request, opsTrack.origin, opsTrack.admin);
  const service = await seedService(request, headers, 'Webhook delivery');
  const { incident: older } = await seedIncident(request, headers, {
    serviceId: service.id,
    title: 'Webhook backlog',
  });
  const { incident: newer } = await seedIncident(request, headers, {
    serviceId: service.id,
    title: 'Webhook status missing',
  });
  await page.addInitScript((id) => {
    const fetchReal = window.fetch.bind(window);
    let holdOnce = true;
    window.fetch = async (resource, init) => {
      if (holdOnce && resource === `/api/v1/incidents/${id}`) {
        holdOnce = false;
        const response = await fetchReal(resource, { ...init, signal: null });
        const body = await response.text();
        document.documentElement.dataset.detailHeld = 'true';
        await new Promise<void>((resolve) =>
          window.addEventListener('release-detail', () => resolve(), { once: true }),
        );
        document.documentElement.dataset.detailReleased = 'true';
        return new Response(body, { status: response.status, headers: response.headers });
      }
      return fetchReal(resource, init);
    };
  }, older.id);
  await page.goto('/incidents');
  await signIn(page, opsTrack.member);
  await page.getByRole('link', { name: older.title }).click();
  await expect(page.getByText('Loading incident…')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-detail-held', 'true');
  await expect(page).toHaveTitle('Loading incident · OpsTrack');
  await page.getByRole('link', { name: 'Back to incidents' }).click();
  await page.route(
    `**/api/v1/incidents/${newer.id}`,
    async (route) => {
      const response = await route.fetch();
      await route.fulfill({
        response,
        headers: { ...response.headers(), etag: `W/${response.headers().etag}` },
      });
    },
    { times: 1 },
  );
  await page.getByRole('link', { name: newer.title }).click();
  await expect(page.getByRole('alert')).toContainText('unexpected incident version');
  await expect(page).toHaveTitle('Incident unavailable · OpsTrack');
  await page.getByRole('button', { name: 'Retry incident' }).click();
  await expect(page).toHaveTitle('Incident details · OpsTrack');
  await expect(page.getByRole('heading', { name: newer.title })).toBeVisible();
  await page.evaluate(async () => {
    window.dispatchEvent(new Event('release-detail'));
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
  await expect(page.locator('html')).toHaveAttribute('data-detail-released', 'true');
  await expect(page.getByRole('heading', { name: newer.title })).toBeVisible();
  await expect(page.getByRole('heading', { name: older.title })).toHaveCount(0);
  await page.goto('/incidents/invalid-id');
  await expect(page.getByRole('heading', { name: 'Incident not found' })).toBeVisible();
  await expect(page).toHaveTitle('Incident not found · OpsTrack');
  await page.goto('/unknown-route');
  await expect(page).toHaveTitle('Page not found · OpsTrack');
});

test('an expired mutation session signs in again at the same detail and never repeats the write', async ({
  page,
  request,
  opsTrack,
}) => {
  const headers = await signInApi(request, opsTrack.origin, opsTrack.admin);
  const service = await seedService(request, headers, 'Build service');
  const { incident } = await seedIncident(request, headers, {
    serviceId: service.id,
    title: 'Build queue delayed',
  });
  // Expire only after the setup session has been revoked.
  expect((await request.post('/api/v1/auth/logout', { headers })).status()).toBe(204);
  const path = `/incidents/${incident.id}?status=open&sort=created_asc`;
  await page.goto(path);
  await signIn(page, opsTrack.member);
  await page.getByRole('button', { name: 'Edit incident' }).click();
  await page.getByLabel('Incident title').fill('Build queue stopped');
  let writes = 0;
  page.on('request', (sent) => {
    if (sent.method() === 'PATCH') writes++;
  });
  await opsTrack.expireSessions();
  const rejection = page.waitForResponse((response) => response.request().method() === 'PATCH');
  await page.getByRole('button', { name: 'Save changes' }).click();
  expect((await rejection).status()).toBe(401);
  await expect(page.getByRole('status')).toContainText('Your session has ended.');
  await expect(page).toHaveTitle('Sign in · OpsTrack');
  await signIn(page, opsTrack.member);
  await expect(page).toHaveURL(path);
  await expect(page.getByRole('heading', { name: incident.title })).toBeVisible();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(writes).toBe(1);
});

test('390px detail supports keyboard actions, visible focus, accessible errors and safe draft cancellation', async ({
  page,
  request,
  opsTrack,
}) => {
  const headers = await signInApi(request, opsTrack.origin, opsTrack.admin);
  const service = await seedService(request, headers, 'API gateway');
  const { incident } = await seedIncident(request, headers, {
    serviceId: service.id,
    title: 'A'.repeat(120),
    description: 'X'.repeat(350),
  });
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/incidents?environment=production');
  await signIn(page, opsTrack.member);
  await page
    .getByRole('list', { name: 'Incidents' })
    .getByRole('link', { name: incident.title })
    .press('Enter');
  const title = page.getByRole('heading', { name: incident.title });
  await expect(title).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  const edit = page.getByRole('button', { name: 'Edit incident' });
  await edit.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Edit incident' });
  const field = dialog.getByLabel('Incident title');
  await expect(field).toBeFocused();
  expect(await dialog.evaluate((element) => element.scrollWidth <= element.clientWidth)).toBe(true);
  await page.keyboard.press('Escape');
  await expect(dialog).toHaveCount(0);
  await expect(edit).toBeFocused();
  await expect(edit).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Enter');
  await field.fill('x');
  await dialog.getByRole('button', { name: 'Save changes' }).press('Enter');
  await expect(field).toHaveAttribute('aria-invalid', 'true');
  await expect(field).toHaveAccessibleDescription(/3 to 120 characters/);
  await expect(field).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog.getByRole('button', { name: 'Keep editing' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(field).toHaveValue('x');
  await expect(field).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog.getByRole('button', { name: 'Keep editing' })).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Discard changes' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(edit).toBeFocused();
  await expect(dialog).toHaveCount(0);
  await expect(title).toHaveText(incident.title);
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});

import { apiSuccessSchema, dashboardWindowDays, incidentDetailSchema } from '@opstrack/contracts';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.js';
import { seedIncident, seedService, signIn, signInApi } from './workflow-helpers.js';

function metric(page: Page, label: string) {
  return page
    .getByRole('region', { name: 'Incident summary' })
    .locator('div')
    .filter({
      has: page.getByRole('term').filter({ hasText: label }),
    })
    .getByRole('definition')
    .first();
}

test('displays persisted metrics and recent incidents with detail navigation on desktop', async ({
  page,
  request,
  opsTrack,
}) => {
  const headers = await signInApi(request, opsTrack.origin, opsTrack.admin);
  const service = await seedService(request, headers, 'Warehouse dispatch');
  await seedIncident(request, headers, {
    serviceId: service.id,
    title: 'Dispatch route unavailable',
    severity: 'SEV1',
  });
  const investigating = await seedIncident(request, headers, {
    serviceId: service.id,
    title: 'Delayed stock reconciliation',
    severity: 'SEV3',
  });
  const investigated = await request.post(
    `/api/v1/incidents/${investigating.incident.id}/transitions`,
    {
      headers: { ...headers, 'If-Match': investigating.etag },
      data: { to: 'investigating' },
    },
  );
  expect(investigated.status()).toBe(200);
  const report = await seedIncident(request, headers, {
    serviceId: service.id,
    title: 'Dispatch export delayed',
  });
  const resolved = await request.post(`/api/v1/incidents/${report.incident.id}/transitions`, {
    headers: { ...headers, 'If-Match': report.etag },
    data: { to: 'resolved', notes: 'Restored the export job.' },
  });
  expect(resolved.status()).toBe(200);
  const detail = apiSuccessSchema(incidentDetailSchema).parse(await resolved.json()).data;
  const removed = await seedIncident(request, headers, {
    serviceId: service.id,
    title: 'Duplicate dispatch report',
    severity: 'SEV4',
  });
  expect(
    (
      await request.delete(`/api/v1/incidents/${removed.incident.id}`, {
        headers: { ...headers, 'If-Match': removed.etag },
      })
    ).status(),
  ).toBe(204);

  await page.goto('/dashboard');
  await signIn(page, opsTrack.member);
  await expect(metric(page, 'Active incidents')).toHaveText('2');
  await expect(metric(page, 'Resolved in window')).toHaveText('1');
  expect(detail.resolvedAt).toBeTruthy();
  const minutes =
    Math.round((Date.parse(detail.resolvedAt ?? '') - Date.parse(detail.createdAt)) / 6000) / 10;
  await expect(metric(page, 'Mean resolution time')).toHaveText(`${minutes.toFixed(1)} min`);
  const severity = page.getByRole('region', { name: 'Active incidents by severity' });
  await expect(severity.getByRole('definition')).toHaveText(['1', '0', '1', '0']);
  const trend = page.getByRole('region', { name: 'Resolutions by day' });
  await expect(trend.locator('.recharts-surface')).toBeVisible();
  await trend.getByText('View daily counts').click();
  const table = trend.getByRole('table', { name: 'Daily resolution counts (UTC)' });
  await expect(table.getByRole('row')).toHaveCount(8);
  await expect(
    table
      .getByRole('row')
      .filter({ has: page.locator(`time[datetime="${detail.resolvedAt?.slice(0, 10)}"]`) })
      .getByRole('cell'),
  ).toHaveText('1');

  const recent = page.getByRole('region', { name: 'Recent incidents' });
  await expect(recent.getByRole('listitem')).toHaveCount(3);
  await expect(recent.getByRole('listitem').first()).toContainText(report.incident.title);
  await expect(recent.getByText(removed.incident.title)).toHaveCount(0);
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await recent.getByRole('link', { name: report.incident.title }).press('Enter');
  await expect(page).toHaveURL(`/incidents/${report.incident.id}?sort=created_desc`);
  await expect(page.getByRole('heading', { name: report.incident.title })).toBeFocused();
});

test('contains a blocked chart chunk while preserving metrics, exact counts and navigation', async ({
  page,
  request,
  opsTrack,
}) => {
  const headers = await signInApi(request, opsTrack.origin, opsTrack.admin);
  const service = await seedService(request, headers, 'Chart failure service');
  const { incident, etag } = await seedIncident(request, headers, {
    serviceId: service.id,
    title: 'Chart failure fixture',
  });
  const resolved = await request.post(`/api/v1/incidents/${incident.id}/transitions`, {
    headers: { ...headers, 'If-Match': etag },
    data: { to: 'resolved', notes: 'Resolved for the chart failure check.' },
  });
  expect(resolved.status()).toBe(200);
  const { resolvedAt } = apiSuccessSchema(incidentDetailSchema).parse(await resolved.json()).data;
  expect(resolvedAt).toBeTruthy();

  const chunk = /\/assets\/resolution-chart-[\w-]+\.js$/;
  await page.route(chunk, (route) => route.abort('failed'));
  await page.goto('/dashboard');
  const blocked = page.waitForEvent('requestfailed', (sent) => chunk.test(sent.url()));
  await signIn(page, opsTrack.member);
  expect((await blocked).resourceType()).toBe('script');

  const trend = page.getByRole('region', { name: 'Resolutions by day' });
  await expect(trend.getByRole('alert')).toHaveText('Chart unavailable. View daily counts below.');
  await expect(metric(page, 'Active incidents')).toHaveText('0');
  await expect(metric(page, 'Resolved in window')).toHaveText('1');
  await expect(page.getByRole('region', { name: 'Recent incidents' })).toContainText(
    incident.title,
  );
  await trend.getByText('View daily counts', { exact: true }).press('Enter');
  const table = trend.getByRole('table', { name: 'Daily resolution counts (UTC)' });
  await expect(table.getByRole('row')).toHaveCount(dashboardWindowDays + 1);
  await expect(
    table
      .getByRole('row')
      .filter({ has: page.locator(`time[datetime="${resolvedAt?.slice(0, 10)}"]`) })
      .getByRole('cell'),
  ).toHaveText('1');
  await expect(table.getByRole('cell', { name: '0', exact: true })).toHaveCount(
    dashboardWindowDays - 1,
  );
  await page.getByRole('link', { name: 'Incidents', exact: true }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Incidents' })).toBeFocused();
  await expect(page.getByRole('link', { name: incident.title })).toBeVisible();
});

test('shows zero counts, no available mean, and a report action in an empty workspace', async ({
  page,
  opsTrack,
}) => {
  await page.goto('/dashboard');
  await signIn(page, opsTrack.member);
  await expect(metric(page, 'Active incidents')).toHaveText('0');
  await expect(metric(page, 'Resolved in window')).toHaveText('0');
  await expect(metric(page, 'Mean resolution time')).toHaveText('—');
  await expect(page.getByRole('region', { name: 'Incident summary' })).toContainText(
    'No resolutions in this window',
  );
  const severity = page.getByRole('region', { name: 'Active incidents by severity' });
  await expect(severity.getByRole('definition')).toHaveText(['0', '0', '0', '0']);
  await page.getByText('View daily counts').click();
  await expect(
    page.getByRole('table', { name: 'Daily resolution counts (UTC)' }).getByRole('cell'),
  ).toHaveText(['0', '0', '0', '0', '0', '0', '0']);
  const recent = page.getByRole('region', { name: 'Recent incidents' });
  await expect(recent).toContainText('No incidents have been reported.');
  await recent.getByRole('link', { name: 'Report incident' }).click();
  await expect(page).toHaveURL('/incidents/new');
});

test('retries a dashboard API error and recent list network failure independently', async ({
  page,
  opsTrack,
}) => {
  await page.route(
    '**/api/v1/dashboard',
    (route) =>
      route.fulfill({
        status: 503,
        json: {
          error: {
            code: 'DATABASE_UNAVAILABLE',
            message: 'The database is temporarily unavailable.',
            requestId: 'dashboard-retry-test',
          },
        },
      }),
    { times: 1 },
  );
  await page.route(
    (url) => url.pathname === '/api/v1/incidents' && url.searchParams.get('limit') === '5',
    (route) => route.abort('failed'),
    { times: 1 },
  );
  await page.goto('/dashboard');
  await signIn(page, opsTrack.member);
  await expect(
    page.getByRole('alert').filter({ hasText: 'The database is temporarily unavailable.' }),
  ).toContainText('dashboard-retry-test');
  await expect(
    page.getByRole('alert').filter({ hasText: 'Could not reach OpsTrack.' }),
  ).toBeVisible();
  await page.getByRole('button', { name: 'Retry metrics' }).click();
  await expect(metric(page, 'Active incidents')).toHaveText('0');
  await expect(page.getByRole('button', { name: 'Retry recent incidents' })).toBeVisible();
  await page.getByRole('button', { name: 'Retry recent incidents' }).click();
  await expect(page.getByRole('region', { name: 'Recent incidents' })).toContainText(
    'No incidents have been reported.',
  );
  await expect(page.getByRole('alert')).toHaveCount(0);
});

test('refreshes after a persisted change and ignores a superseded dashboard response', async ({
  page,
  request,
  opsTrack,
}) => {
  const headers = await signInApi(request, opsTrack.origin, opsTrack.admin);
  const service = await seedService(request, headers, 'Data transfer');
  const { incident, etag } = await seedIncident(request, headers, {
    serviceId: service.id,
    title: 'Transfer queue stalled',
  });

  await page.addInitScript(() => {
    const fetchReal = window.fetch.bind(window);
    let hold = false;
    window.addEventListener('hold-next-dashboard-read', () => {
      hold = true;
    });
    window.fetch = async (resource, init) => {
      if (resource !== '/api/v1/dashboard' || !hold) return fetchReal(resource, init);
      hold = false;
      const response = await fetchReal(resource, { ...init, signal: null });
      const body = await response.text();
      document.documentElement.dataset.dashboardRead = 'ready';
      await new Promise<void>((resolve) =>
        window.addEventListener('release-dashboard-read', () => resolve(), { once: true }),
      );
      document.documentElement.dataset.dashboardRead = 'released';
      return new Response(body, { headers: response.headers, status: response.status });
    };
  });
  await page.goto('/dashboard');
  await signIn(page, opsTrack.member);
  await expect(metric(page, 'Active incidents')).toHaveText('1');
  await page.evaluate(() => window.dispatchEvent(new Event('hold-next-dashboard-read')));
  const refresh = page.getByRole('button', { name: 'Refresh dashboard' });
  await refresh.click();
  await expect(page.getByText('Loading dashboard metrics…')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-dashboard-read', 'ready');

  const response = await request.post(`/api/v1/incidents/${incident.id}/transitions`, {
    headers: { ...headers, 'If-Match': etag },
    data: { to: 'resolved', notes: 'Corrected the blocked transfer.' },
  });
  expect(response.status()).toBe(200);
  await refresh.press('Enter');
  await expect(metric(page, 'Active incidents')).toHaveText('0');
  await expect(metric(page, 'Resolved in window')).toHaveText('1');
  const recent = page.getByRole('region', { name: 'Recent incidents' });
  await expect(recent.getByRole('listitem').first()).toContainText('Resolved');
  await page.evaluate(async () => {
    window.dispatchEvent(new Event('release-dashboard-read'));
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
  await expect(page.locator('html')).toHaveAttribute('data-dashboard-read', 'released');
  await expect(metric(page, 'Resolved in window')).toHaveText('1');
  await expect(metric(page, 'Active incidents')).toHaveText('0');
});

test('fits a 390px viewport and exposes exact chart values by keyboard', async ({
  page,
  request,
  opsTrack,
}) => {
  const headers = await signInApi(request, opsTrack.origin, opsTrack.admin);
  const service = await seedService(request, headers, 'Synthetic gateway');
  const { incident, etag } = await seedIncident(request, headers, {
    serviceId: service.id,
    title: 'Z'.repeat(120),
    severity: 'SEV2',
  });
  const response = await request.post(`/api/v1/incidents/${incident.id}/transitions`, {
    headers: { ...headers, 'If-Match': etag },
    data: { to: 'resolved', notes: 'Synthetic fix.' },
  });
  expect(response.status()).toBe(200);
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/dashboard');
  await signIn(page, opsTrack.member);
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeFocused();
  const trend = page.getByRole('region', { name: 'Resolutions by day' });
  const chart = trend.locator('.recharts-surface');
  await expect(chart).toBeVisible();
  expect((await chart.boundingBox())?.width).toBeLessThan(350);
  const summary = trend.getByText('View daily counts');
  await summary.press('Enter');
  await expect(summary).toBeFocused();
  await expect(summary).toHaveCSS('outline-style', 'solid');
  const table = trend.getByRole('table', { name: 'Daily resolution counts (UTC)' });
  await expect(table.getByRole('columnheader', { name: 'UTC date' })).toBeVisible();
  await expect(table.getByRole('cell', { name: '1', exact: true })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page
    .getByRole('region', { name: 'Recent incidents' })
    .getByRole('link', { name: incident.title })
    .press('Enter');
  await expect(page.getByRole('heading', { name: incident.title })).toBeFocused();
});

test('returns to sign-in when a dashboard refresh detects an expired session', async ({
  page,
  opsTrack,
}) => {
  await page.goto('/dashboard');
  await signIn(page, opsTrack.member);
  await expect(metric(page, 'Active incidents')).toHaveText('0');
  await opsTrack.expireSessions();
  await page.getByRole('button', { name: 'Refresh dashboard' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Your session has ended.' }),
  ).toBeVisible();
  await signIn(page, opsTrack.member);
  await expect(page).toHaveURL('/dashboard');
  await expect(metric(page, 'Active incidents')).toHaveText('0');
});

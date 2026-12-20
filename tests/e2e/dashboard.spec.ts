import {
  apiSuccessSchema,
  dashboardSchema,
  dashboardWindowDays,
  incidentDetailSchema,
} from '@opstrack/contracts';
import { expect, test } from './fixtures.js';
import {
  dashboardMetric as metric,
  seedIncident,
  seedService,
  signIn,
  signInApi,
} from './workflow-helpers.js';

test.use({ locale: 'en-US' });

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
  await expect(trend.locator('.recharts-yAxis-tick-labels text')).toHaveText(['0', '1']);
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
  await expect(page).toHaveURL('/incidents');
  await expect(page.getByRole('heading', { name: 'Incidents', exact: true })).toBeFocused();
  await expect(page.getByRole('link', { name: incident.title })).toBeVisible();
});

test('distinguishes a measured zero-minute mean from an empty dashboard', async ({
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
  await expect(page.getByText('No resolutions in these seven UTC dates.')).toBeVisible();
  await page.getByText('View daily counts').click();
  await expect(
    page.getByRole('table', { name: 'Daily resolution counts (UTC)' }).getByRole('cell'),
  ).toHaveText(['0', '0', '0', '0', '0', '0', '0']);
  const recent = page.getByRole('region', { name: 'Recent incidents' });
  await expect(recent).toContainText('No incidents have been reported.');
  await page.route(
    '**/api/v1/dashboard',
    async (route) => {
      const response = await route.fetch();
      const { data } = apiSuccessSchema(dashboardSchema).parse(await response.json());
      await route.fulfill({
        response,
        json: {
          data: {
            ...data,
            resolvedCount: 1,
            meanResolutionMinutes: 0,
            resolvedByDay: data.resolvedByDay.map((bucket, index) => ({
              ...bucket,
              count: index === dashboardWindowDays - 1 ? 1 : 0,
            })),
          },
        },
      });
    },
    { times: 1 },
  );
  await page.getByRole('button', { name: 'Refresh dashboard' }).click();
  await expect(metric(page, 'Resolved in window')).toHaveText('1');
  await expect(metric(page, 'Mean resolution time')).toHaveText('0.0 min');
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
  const recentTop = () =>
    page
      .locator('#recent-incidents')
      .evaluate((node) => node.getBoundingClientRect().top + scrollY);
  const readyTop = await recentTop();
  await page.evaluate(() => window.dispatchEvent(new Event('hold-next-dashboard-read')));
  const refresh = page.getByRole('button', { name: 'Refresh dashboard' });
  await refresh.click();
  await expect(page.getByText('Loading dashboard metrics…')).toBeVisible();
  await expect(page.locator('html')).toHaveAttribute('data-dashboard-read', 'ready');

  await expect(metric(page, 'Active incidents')).toHaveText('1');
  expect(Math.abs((await recentTop()) - readyTop)).toBeLessThanOrEqual(2);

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

  // A failed refresh must retire its old metrics while the recent list stays usable.
  await page.route('**/api/v1/dashboard', (route) => route.abort('failed'), { times: 1 });
  await refresh.press('Enter');
  const retry = page.getByRole('button', { name: 'Retry metrics' });
  await expect(retry).toBeVisible();
  await expect(page.getByRole('region', { name: 'Incident summary' })).toHaveCount(0);
  await expect(recent.getByRole('link', { name: incident.title })).toBeVisible();
  await retry.press('Enter');
  await expect(metric(page, 'Resolved in window')).toHaveText('1');
  await expect(refresh).toBeFocused();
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

test('reserves summary space on first load and fits large daily counts at reflow', async ({
  page,
  opsTrack,
}) => {
  await page.setViewportSize({ width: 1280, height: 800 });
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route('**/api/v1/dashboard', async (route) => {
    const response = await route.fetch();
    const body = await response.json();
    body.data.resolvedCount = 12345678;
    body.data.resolvedByDay[6].count = 12345678;
    body.data.meanResolutionMinutes = 1.5;
    await gate;
    await route.fulfill({ response, json: body });
  });
  await page.goto('/dashboard');
  await signIn(page, opsTrack.member);
  const recent = page.getByRole('region', { name: 'Recent incidents' });
  let top: number;
  try {
    await expect(recent).toBeVisible();
    await expect(page.getByText('Loading dashboard metrics…')).toBeVisible();
    top = await recent.evaluate((node) => node.getBoundingClientRect().top);
  } finally {
    release();
  }
  await expect(metric(page, 'Resolved in window')).toHaveText('12,345,678');
  expect(
    Math.abs((await recent.evaluate((node) => node.getBoundingClientRect().top)) - top),
  ).toBeLessThanOrEqual(2);
  await page.setViewportSize({ width: 320, height: 600 });
  await expect(page.locator('.recharts-bar-rectangle path').last()).toBeVisible();
  await page.getByText('View daily counts').press('Enter');
  await expect(page.getByRole('cell', { name: '12,345,678' })).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
});

test('drops prior dashboard and incident data when visible tabs discover a different session', async ({
  page,
  opsTrack,
  request,
}) => {
  const headers = await signInApi(request, opsTrack.origin, opsTrack.admin);
  const service = await seedService(request, headers, 'Session fixture');
  const { incident } = await seedIncident(request, headers, {
    serviceId: service.id,
    title: 'Earlier session record',
  });
  await page.goto('/dashboard');
  await signIn(page, opsTrack.member);
  await expect(page.getByRole('link', { name: incident.title })).toBeVisible();
  const detail = await page.context().newPage();
  await detail.goto(`/incidents/${incident.id}`);
  const title = detail.getByRole('heading', { name: incident.title });
  await expect(title).toBeVisible();
  const session = await (await page.request.get('/api/v1/auth/me')).json();
  expect(
    (
      await page.request.post('/api/v1/auth/logout', {
        headers: { Origin: opsTrack.origin, 'X-CSRF-Token': session.data.csrfToken },
      })
    ).status(),
  ).toBe(204);
  await signInApi(page.request, opsTrack.origin, opsTrack.admin);
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.context().route(/\/api\/v1\/(dashboard|incidents[/?])/, async (route) => {
    await gate;
    await route.continue();
  });
  try {
    await page.bringToFront();
    await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(page.getByRole('link', { name: 'Services' })).toBeVisible();
    await expect(page.getByText('Loading dashboard metrics…')).toBeVisible();
    await expect(page.getByRole('link', { name: incident.title })).toHaveCount(0);
    await expect(metric(page, 'Active incidents')).toHaveText('');
    await detail.bringToFront();
    await detail.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
    await expect(detail.getByRole('link', { name: 'Services' })).toBeVisible();
    await expect(detail.getByRole('status').filter({ hasText: 'Loading incident' })).toBeVisible();
    await expect(title).toHaveCount(0);
    await expect(detail.getByRole('region', { name: 'Activity timeline' })).toHaveCount(0);
  } finally {
    release();
  }
  await expect(page.getByRole('link', { name: incident.title })).toBeVisible();
  await expect(title).toBeVisible();
  await expect(detail.getByRole('button', { name: 'Remove incident' })).toBeVisible();
});

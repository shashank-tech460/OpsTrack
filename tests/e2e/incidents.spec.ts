import { apiPageSchema, incidentSummarySchema } from '@opstrack/contracts';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.js';
import { seedIncident, seedService, signIn, signInApi } from './workflow-helpers.js';

async function fillReport(page: Page, service: string, title: string) {
  await page.getByLabel('Incident title').fill(title);
  await page.getByLabel('Affected service').selectOption(service);
  await page.getByLabel('Environment').selectOption('staging');
  await page.getByLabel('Severity').selectOption('SEV2');
  await page.getByLabel('Description').fill('Requests are timing out in the staging gateway.');
}

test('confirms dirty report Back navigation by keyboard and preserves all fields when editing continues', async ({
  page,
  request,
  opsTrack,
}) => {
  const headers = await signInApi(request, opsTrack.origin, opsTrack.admin);
  const service = await seedService(request, headers, 'Draft service');
  const listPath = `/incidents?status=open&environment=staging&serviceId=${service.id}`;
  const reportPath = listPath.replace('/incidents?', '/incidents/new?');
  await page.goto(listPath);
  await signIn(page, opsTrack.member);
  await page.getByRole('link', { name: 'Report incident', exact: true }).first().click();
  await expect(page).toHaveURL(reportPath);
  await expect(page).toHaveTitle('Report incident · OpsTrack');
  const title = 'Incomplete staging report';
  await fillReport(page, service.id, title);
  const back = page.getByRole('link', { name: 'Back to incidents' });
  const dialog = page.getByRole('dialog', { name: 'Discard incident report?' });
  const keep = dialog.getByRole('button', { name: 'Keep editing' });
  await back.press('Enter');
  await expect(keep).toBeFocused();
  await expect(keep).toHaveCSS('outline-style', 'solid');
  await page.keyboard.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(back).toBeFocused();
  await expect(page).toHaveURL(reportPath);
  await expect(page.getByLabel('Incident title')).toHaveValue(title);
  await expect(page.getByLabel('Affected service')).toHaveValue(service.id);
  await expect(page.getByLabel('Environment')).toHaveValue('staging');
  await expect(page.getByLabel('Severity')).toHaveValue('SEV2');
  await expect(page.getByLabel('Description')).toHaveValue(
    'Requests are timing out in the staging gateway.',
  );

  await page.keyboard.press('Enter');
  await expect(keep).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(back).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(keep).toBeFocused();
  await page.keyboard.press('Tab');
  await expect(dialog.getByRole('button', { name: 'Discard changes' })).toBeFocused();
  await page.keyboard.press('Enter');
  await expect(page).toHaveURL(listPath);
  await expect(page.getByRole('heading', { name: 'Incidents', exact: true })).toBeFocused();
  await page.goBack();
  await expect(page.getByLabel('Incident title')).toHaveValue('');
  await expect(page).toHaveTitle('Report incident · OpsTrack');
  await page.goForward();
  await expect(page).toHaveTitle('Incidents · OpsTrack');
});

test('pristine and cleared report forms return to the filtered list immediately', async ({
  page,
  opsTrack,
}) => {
  const listPath = '/incidents?status=open';
  await page.goto('/incidents/new?status=open');
  await signIn(page, opsTrack.member);
  await page.getByRole('link', { name: 'Back to incidents' }).press('Enter');
  await expect(page).toHaveURL(listPath);
  await page.goBack();
  const title = page.getByLabel('Incident title');
  await title.fill('A draft');
  await title.fill('   ');
  await page.getByRole('link', { name: 'Back to incidents' }).press('Enter');
  await expect(page).toHaveURL(listPath);
  await expect(page.getByRole('dialog')).toHaveCount(0);
});

test('validates a report, preserves fields on server rejection and saves once under repeated clicks', async ({
  page,
  request,
  opsTrack,
}) => {
  const headers = await signInApi(request, opsTrack.origin, opsTrack.admin);
  const service = await seedService(request, headers, 'Staging ingress');
  await page.goto('/incidents/new');
  await signIn(page, opsTrack.member);
  await expect(page).toHaveURL('/incidents/new');
  await expect(page.getByRole('link', { name: 'Incidents', exact: true })).toHaveAttribute(
    'aria-current',
    'page',
  );
  const submit = page.getByRole('button', { name: 'Submit incident' });
  await expect(submit).toBeEnabled();
  await submit.press('Enter');
  await expect(page.getByLabel('Incident title')).toBeFocused();
  await expect(page.getByLabel('Incident title')).toHaveAccessibleDescription(
    'Enter an incident title of 3 to 120 characters. 3–120 characters.',
  );
  await expect(page.getByLabel('Affected service')).toHaveAccessibleDescription(
    'Select an affected service.',
  );
  await expect(page.getByLabel('Description')).toHaveAccessibleDescription(
    'Enter a description of 1 to 4,000 characters. 1–4,000 characters.',
  );

  const titleField = page.getByLabel('Incident title');
  await titleField.fill('x');
  await titleField.press('Tab');
  await expect(titleField).toHaveAttribute('aria-invalid', 'true');
  await titleField.fill('Fixed');
  await titleField.press('Tab');
  await expect(titleField).not.toHaveAttribute('aria-invalid');
  await expect(titleField).toHaveAccessibleDescription('3–120 characters.');
  await expect(page.getByLabel('Affected service')).toBeFocused();
  await expect(page.getByLabel('Description')).toHaveAttribute('aria-invalid', 'true');
  await page.getByLabel('Affected service').selectOption(service.id);
  await expect(page.getByLabel('Affected service')).not.toHaveAttribute('aria-invalid');
  await expect(page.getByLabel('Severity')).toHaveAccessibleDescription('Select a severity.');

  const title = 'Gateway health checks timing out';
  await fillReport(page, service.id, title);
  await page.route(
    '**/api/v1/incidents',
    (route) =>
      route.fulfill({
        status: 422,
        json: {
          error: {
            code: 'VALIDATION_FAILED',
            message: 'The request contains invalid input.',
            requestId: 'report-validation-test',
            fields: { description: ['Review the description.'] },
          },
        },
      }),
    { times: 1 },
  );
  await submit.click();
  await expect(page.getByLabel('Description')).toHaveAccessibleDescription(
    'Review the description. 1–4,000 characters.',
  );
  await expect(page.getByLabel('Description')).toBeFocused();
  await expect(page.getByLabel('Incident title')).toHaveValue(title);
  await expect(page.getByLabel('Affected service')).toHaveValue(service.id);
  await expect(page.getByLabel('Description')).toHaveValue(
    'Requests are timing out in the staging gateway.',
  );

  const description = page.getByLabel('Description');
  await description.press('Tab');
  await expect(description).toHaveAccessibleDescription(
    'Review the description. 1–4,000 characters.',
  );
  await description.fill('Updated description of the staging outage.');
  await description.press('Tab');
  await expect(description).not.toHaveAttribute('aria-invalid');
  await expect(submit).toBeFocused();

  let posts = 0;
  let continueWrite = () => {};
  const held = new Promise<void>((resolve) => {
    continueWrite = resolve;
  });
  await page.route('**/api/v1/incidents', async (route) => {
    if (route.request().method() === 'POST') {
      posts++;
      await held;
    }
    await route.continue();
  });
  try {
    await submit.dblclick();
    await expect(page.getByRole('button', { name: 'Reporting…' })).toBeDisabled();
    const back = page.getByRole('link', { name: 'Back to incidents' });
    await expect(back).toHaveAttribute('aria-disabled', 'true');
    await expect(back).toHaveCSS('cursor', 'not-allowed');
    await back.press('Enter');
    await expect(page).toHaveURL('/incidents/new');
    await expect(page.getByRole('dialog')).toHaveCount(0);
  } finally {
    continueWrite();
  }
  await expect(page).toHaveURL(/\/incidents\/[a-f0-9]{24}\?sort=created_desc$/);
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await expect(page.getByRole('status').filter({ hasText: 'Incident reported.' })).toBeVisible();
  expect(posts).toBe(1);
  await page.reload();
  await expect(page.getByRole('heading', { name: title })).toBeVisible();
  await page.getByRole('link', { name: 'Back to incidents' }).click();
  await expect(page).toHaveURL('/incidents?sort=created_desc');
  const row = page.getByRole('row', { name: new RegExp(title) });
  await expect(row).toContainText('Staging ingress');
  await expect(row).toContainText('Staging');
  await expect(row).toContainText('SEV2');
  await expect(row).toContainText('Open');
  await expect(row).toContainText('Unassigned');
  await expect(row.locator('time')).toHaveAttribute('datetime', /T.*Z$/);
});

test('keeps the draft and blocks automatic resubmission after a committed response is lost', async ({
  page,
  request,
  opsTrack,
}) => {
  const headers = await signInApi(request, opsTrack.origin, opsTrack.admin);
  const service = await seedService(request, headers, 'Worker scheduler');
  await page.setViewportSize({ width: 320, height: 200 });
  await page.goto('/incidents/new');
  await signIn(page, opsTrack.member);
  const title = 'Worker queue scheduling unavailable';
  await fillReport(page, service.id, title);
  let posts = 0;
  await page.route('**/api/v1/incidents', async (route) => {
    if (route.request().method() !== 'POST') return route.continue();
    posts++;
    expect((await route.fetch()).status()).toBe(201);
    await route.abort('failed');
  });
  await page.getByRole('button', { name: 'Submit incident' }).click();
  const guidance =
    'OpsTrack could not confirm the result. Check the incident list before submitting again.';
  await expect(page.getByRole('status')).toContainText('OpsTrack could not confirm the result.');
  const check = page.getByRole('link', { name: 'Check incident list (opens in a new tab)' });
  await expect(check).toBeFocused();
  await expect(check).toHaveAccessibleDescription(guidance);
  await expect(page.getByText(guidance)).toBeInViewport({ ratio: 1 });
  await expect(check).toBeInViewport({ ratio: 1 });
  await expect(page.getByLabel('Environment')).toHaveValue('staging');
  await expect(page.getByLabel('Severity')).toHaveValue('SEV2');
  await expect(page.getByLabel('Description')).toHaveValue(
    'Requests are timing out in the staging gateway.',
  );
  await page.keyboard.press('Tab');
  const enable = page.getByRole('button', { name: 'I checked. Enable submission' });
  await expect(enable).toBeFocused();
  await expect(enable).toBeInViewport();
  await page.setViewportSize({ width: 640, height: 400 });
  await expect(enable).toBeFocused();
  await expect(page.getByRole('button', { name: 'Submit incident' })).toBeDisabled();
  await expect(
    page.getByRole('link', { name: 'Check incident list (opens in a new tab)' }),
  ).toHaveAttribute('target', '_blank');
  await expect(page.getByLabel('Incident title')).toHaveValue(title);
  await expect(page.getByLabel('Affected service')).toHaveValue(service.id);
  await page.getByRole('link', { name: 'Back to incidents' }).press('Enter');
  await expect(page.getByRole('button', { name: 'Keep editing' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(page.getByRole('button', { name: 'Submit incident' })).toBeDisabled();
  await expect(page.getByLabel('Incident title')).toHaveValue(title);
  const persisted = await page.request.get('/api/v1/incidents');
  const result = apiPageSchema(incidentSummarySchema).parse(await persisted.json());
  expect(result.meta.total).toBe(1);
  expect(result.data[0]?.title).toBe(title);
  await enable.press('Enter');
  await expect(page.getByRole('button', { name: 'Submit incident' })).toBeEnabled();
  await expect(page.getByLabel('Incident title')).toHaveValue(title);
  expect(posts).toBe(1);
});

test('a member can read the catalog and report at 390px while Services remains admin-only', async ({
  page,
  request,
  opsTrack,
}) => {
  const headers = await signInApi(request, opsTrack.origin, opsTrack.admin);
  const service = await seedService(request, headers, 'Public API');
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('/incidents');
  await signIn(page, opsTrack.member);
  await page.getByRole('link', { name: 'Report incident', exact: true }).press('Enter');
  await expect(page.getByRole('heading', { name: 'Report incident' })).toBeFocused();
  const menu = page.getByRole('button', { name: 'Open navigation' });
  await menu.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog.getByRole('link', { name: 'Incidents' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(dialog.getByRole('link', { name: 'Services' })).toHaveCount(0);
  await page.keyboard.press('Escape');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await fillReport(page, service.id, 'Public API intermittent failures');
  await page.getByRole('button', { name: 'Submit incident' }).press('Enter');
  await expect(
    page.getByRole('heading', { name: 'Public API intermittent failures' }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Back to incidents' }).click();
  const cards = page.getByRole('list', { name: 'Incidents', exact: true });
  await expect(cards.getByRole('listitem')).toContainText('Public API intermittent failures');
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  await page.goto('/services');
  await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();
});

test('combines supported filters with literal title-prefix search', async ({
  page,
  request,
  opsTrack,
}) => {
  const headers = await signInApi(request, opsTrack.origin, opsTrack.admin);
  const gateway = await seedService(request, headers, 'Development gateway');
  const fallback = await seedService(request, headers, 'Other service');
  const expected = { serviceId: gateway.id, severity: 'SEV3', environment: 'development' } as const;
  await seedIncident(request, headers, { ...expected, title: 'Timeout [edge] route' });
  await seedIncident(request, headers, { ...expected, title: 'Timeout edge route' });
  await seedIncident(request, headers, { ...expected, title: 'Proxy timeout [edge] route' });
  await seedIncident(request, headers, {
    ...expected,
    title: 'Timeout [edge] staging',
    environment: 'staging',
  });
  await seedIncident(request, headers, {
    ...expected,
    title: 'Timeout [edge] severe',
    severity: 'SEV1',
  });
  await seedIncident(request, headers, {
    ...expected,
    title: 'Timeout [edge] fallback',
    serviceId: fallback.id,
  });
  const { incident, etag } = await seedIncident(request, headers, {
    ...expected,
    title: 'Timeout [edge] investigation',
  });
  const transition = await request.post(`/api/v1/incidents/${incident.id}/transitions`, {
    headers: { ...headers, 'If-Match': etag },
    data: { to: 'investigating' },
  });
  expect(transition.status()).toBe(200);

  await page.goto('/incidents');
  await signIn(page, opsTrack.member);
  await page.getByLabel('Service', { exact: true }).selectOption(gateway.id);
  await page.getByLabel('Status', { exact: true }).selectOption('open');
  await page.getByLabel('Severity', { exact: true }).selectOption('SEV3');
  await page.getByLabel('Environment', { exact: true }).selectOption('development');
  await page.getByLabel('Sort by').selectOption('created_asc');
  const search = page.getByRole('searchbox', { name: 'Title starts with' });
  await search.fill('x');
  await search.press('Enter');
  await expect(search).toHaveAccessibleDescription(
    'Enter a title prefix of 2 to 80 characters. 2–80 characters.',
  );
  await search.fill('TIMEOUT [EDGE]');
  await search.press('Tab');
  await expect(search).not.toHaveAttribute('aria-invalid');
  await search.press('Enter');
  await expect(page.getByRole('status')).toHaveText('1 of 1 incident');
  const rows = page.getByRole('table', { name: 'Incidents' }).getByRole('row');
  await expect(rows).toHaveCount(2);
  await expect(rows.last()).toContainText('Timeout [edge] route');
  const query = new URL(page.url()).searchParams;
  expect(Object.fromEntries(query)).toEqual({
    q: 'TIMEOUT [EDGE]',
    serviceId: gateway.id,
    severity: 'SEV3',
    environment: 'development',
    status: 'open',
    sort: 'created_asc',
  });
  await search.fill('unfinished prefix');
  await page.getByRole('button', { name: 'Remove environment Development' }).press('Enter');
  await expect(search).toBeFocused();
  await expect(search).toHaveValue('unfinished prefix');
  expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual({
    q: 'TIMEOUT [EDGE]',
    serviceId: gateway.id,
    severity: 'SEV3',
    status: 'open',
    sort: 'created_asc',
  });
  await page.goBack();
  await expect(page.getByLabel('Environment', { exact: true })).toHaveValue('development');
  await page.goForward();
  await expect(page.getByLabel('Environment', { exact: true })).toHaveValue('');
  await page.getByRole('button', { name: 'Clear filters' }).click();
  await expect(page).toHaveURL('/incidents');
  await expect(rows).toHaveCount(8);
});

test('keeps full selected service names and filter values readable on narrow screens', async ({
  page,
  request,
  opsTrack,
}) => {
  const headers = await signInApi(request, opsTrack.origin, opsTrack.admin);
  const prefix = 'A'.repeat(79);
  await seedService(request, headers, prefix + '1');
  const service = await seedService(request, headers, prefix + '2');
  const query = '?status=investigating&environment=development&serviceId=' + service.id;
  await page.goto('/incidents' + query);
  await signIn(page, opsTrack.member);
  const selected = page.locator('p').filter({ hasText: service.name });
  const status = page.getByLabel('Status', { exact: true });
  const environment = page.getByLabel('Environment', { exact: true });
  for (const width of [768, 390, 360, 320]) {
    await page.setViewportSize({ width, height: 800 });
    const toggle = page.getByRole('button', { name: /Filters and sort/ });
    if (width === 390) await toggle.press('Enter');
    await expect(page).toHaveURL('/incidents' + query);
    await expect(page.getByLabel('Service', { exact: true })).toHaveValue(service.id);
    await expect(selected).toBeVisible();
    await expect(status).toHaveValue('investigating');
    await expect(environment).toHaveValue('development');
    for (const field of [status, environment]) {
      expect(
        await field.evaluate((control: HTMLSelectElement) => {
          const style = getComputedStyle(control);
          const context = document.createElement('canvas').getContext('2d')!;
          context.font = style.font;
          const label = control.selectedOptions[0]?.text ?? '';
          return (
            control.clientWidth -
            parseFloat(style.paddingLeft) -
            parseFloat(style.paddingRight) -
            context.measureText(label).width
          );
        }),
      ).toBeGreaterThanOrEqual(16);
    }
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
  }
  await page.getByRole('link', { name: 'Report incident', exact: true }).press('Enter');
  await page.getByLabel('Affected service').selectOption(service.id);
  await expect(selected).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(320);
  await page.getByRole('button', { name: 'Submit incident' }).press('Enter');
  await expect(page.getByLabel('Incident title')).toBeFocused();
  await expect(page.getByLabel('Affected service')).toHaveValue(service.id);
});

test('paginates on the server and restores filters with Back, Forward and reload', async ({
  page,
  request,
  opsTrack,
}) => {
  const headers = await signInApi(request, opsTrack.origin, opsTrack.admin);
  const service = await seedService(request, headers, 'Paging service');
  for (let index = 1; index <= 5; index++) {
    await seedIncident(request, headers, {
      serviceId: service.id,
      title: `Paging incident ${index}`,
    });
  }
  await page.goto('/incidents?limit=2&sort=created_asc');
  await signIn(page, opsTrack.member);
  await expect(page.getByRole('status')).toContainText('1–2 of 5 incidents');
  await page.getByRole('link', { name: 'Next' }).press('Enter');
  await expect(page).toHaveURL(/page=2/);
  await expect(
    page
      .getByRole('region', { name: 'Incident results' })
      .getByRole('heading', { name: 'Incident results' }),
  ).toBeFocused();
  await expect(page.getByRole('status')).toContainText('3–4 of 5 incidents');
  await expect(page.getByRole('row', { name: /Paging incident 3/ })).toBeVisible();
  await page.getByLabel('Status', { exact: true }).selectOption('open');
  await expect(page).not.toHaveURL(/page=/);
  await expect(page.getByRole('status')).toContainText('1–2 of 5 incidents');
  await page.goBack();
  await expect(page.getByLabel('Status', { exact: true })).toHaveValue('');
  await expect(page.getByRole('status')).toContainText('3–4 of 5 incidents');
  await page.goForward();
  await expect(page.getByLabel('Status', { exact: true })).toHaveValue('open');
  await page.reload();
  await expect(page.getByLabel('Sort by')).toHaveValue('created_asc');
  await expect(page.getByLabel('Status', { exact: true })).toHaveValue('open');
  await expect(page.getByRole('status')).toContainText('1–2 of 5 incidents');

  const mixed = `/incidents?q=Paging&serviceId=${service.id}&status=invalid&severity=SEV2&severity=SEV1&limit=2&unknown=value`;
  for (const navigate of [() => page.goto(mixed), () => page.reload()]) {
    const list = page.waitForResponse((response) => {
      const url = new URL(response.url());
      return url.pathname === '/api/v1/incidents' && url.searchParams.get('q') === 'Paging';
    });
    await navigate();
    const response = await list;
    expect(response.status()).toBe(200);
    expect(Object.fromEntries(new URL(response.url()).searchParams)).toEqual({
      q: 'Paging',
      serviceId: service.id,
      limit: '2',
    });
    await expect(page.getByRole('searchbox', { name: 'Title starts with' })).toHaveValue('Paging');
    await expect(page.getByLabel('Service', { exact: true })).toHaveValue(service.id);
    await expect(page.getByRole('combobox', { name: 'Status', exact: true })).toHaveValue('');
    await expect(page.getByRole('combobox', { name: 'Severity', exact: true })).toHaveValue('');
    await expect(page.getByRole('status')).toContainText('1–2 of 5 incidents');
    await expect(page.getByRole('link', { name: 'Paging incident 5' })).toBeVisible();
  }
});

test('does not replace a newer result with an older response even if abort is ignored', async ({
  page,
  request,
  opsTrack,
}) => {
  const headers = await signInApi(request, opsTrack.origin, opsTrack.admin);
  const service = await seedService(request, headers, 'Read race service');
  await seedIncident(request, headers, { serviceId: service.id, title: 'Old result' });
  await seedIncident(request, headers, { serviceId: service.id, title: 'New result' });
  await page.addInitScript(() => {
    const fetchReal = window.fetch.bind(window);
    window.fetch = async (resource, init) => {
      const url = typeof resource === 'string' ? new URL(resource, location.origin) : null;
      if (url?.pathname === '/api/v1/incidents' && url.searchParams.get('q') === 'Old') {
        const response = await fetchReal(resource, { ...init, signal: null });
        const body = await response.text();
        document.documentElement.dataset.oldResponseReady = 'true';
        await new Promise<void>((resolve) =>
          window.addEventListener('release-old-response', () => resolve(), { once: true }),
        );
        document.documentElement.dataset.oldResponseReleased = 'true';
        return new Response(body, { headers: response.headers, status: response.status });
      }
      return fetchReal(resource, init);
    };
  });
  await page.goto('/incidents');
  await signIn(page, opsTrack.member);
  const search = page.getByRole('searchbox', { name: 'Title starts with' });
  await search.fill('Old');
  await search.press('Enter');
  await expect(page.locator('html')).toHaveAttribute('data-old-response-ready', 'true');
  await search.fill('New');
  await search.press('Enter');
  await expect(page.getByRole('status')).toHaveText('1 of 1 incident');
  await expect(page.getByRole('row', { name: /New result/ })).toBeVisible();
  await page.evaluate(async () => {
    window.dispatchEvent(new Event('release-old-response'));
    await new Promise<void>((resolve) =>
      requestAnimationFrame(() => requestAnimationFrame(() => resolve())),
    );
  });
  await expect(page.locator('html')).toHaveAttribute('data-old-response-released', 'true');
  await expect(page.getByRole('row', { name: /New result/ })).toBeVisible();
  await expect(page.getByRole('row', { name: /Old result/ })).toHaveCount(0);
});

test('rejects an incomplete pagination envelope and recovers with a read retry', async ({
  page,
  opsTrack,
}) => {
  await page.route(
    '**/api/v1/incidents',
    (route) => route.fulfill({ status: 200, json: { data: [] } }),
    { times: 1 },
  );
  await page.goto('/incidents');
  await signIn(page, opsTrack.member);
  await expect(page.getByRole('alert')).toContainText('The API returned an unexpected response.');
  await page.getByRole('button', { name: 'Retry incidents' }).click();
  await expect(page.getByRole('heading', { name: 'No incidents yet' })).toBeVisible();
  await expect(page.getByRole('status')).toHaveText('0 incidents');
});
for (const role of ['admin', 'member'] as const) {
  test(`guides the ${role} through an empty reporting catalog and retains the draft`, async ({
    page,
    request,
    opsTrack,
  }) => {
    let release = () => {};
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    await page.route(
      '**/api/v1/services',
      async (route) => {
        await gate;
        await route.abort('failed');
      },
      { times: 1 },
    );
    await page.goto('/incidents/new');
    await signIn(page, opsTrack[role]);
    try {
      await expect(page.getByText('Loading service catalog…')).toBeVisible();
      await expect(page.getByRole('button', { name: 'Refresh services' })).toHaveCount(0);
    } finally {
      release();
    }
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByRole('link', { name: /Manage services/ })).toHaveCount(0);
    await page.getByRole('button', { name: 'Retry services' }).press('Enter');
    const refresh = page.getByRole('button', { name: 'Refresh services' });
    const setup = page.getByRole('link', { name: 'Manage services (opens in a new tab)' });
    const pristineSetup = page.getByRole('link', { name: 'Manage services', exact: true });
    await expect(refresh).toBeVisible();
    await expect(page.getByRole('button', { name: 'Submit incident' })).toBeDisabled();
    if (role === 'admin') {
      await expect(pristineSetup).toHaveAttribute('href', '/services');
      await expect(pristineSetup).not.toHaveAttribute('target');
    } else {
      await expect(pristineSetup).toHaveCount(0);
    }
    await page.getByLabel('Incident title').fill('Unsent report');
    if (role === 'admin') {
      const popup = page.waitForEvent('popup');
      await setup.click();
      const catalog = await popup;
      await catalog.getByRole('button', { name: 'Add service' }).click();
      await catalog.getByLabel('Service name').fill('API');
      await catalog.getByRole('button', { name: 'Create service' }).click();
      await expect(catalog.getByRole('button', { name: 'Rename API' })).toBeVisible();
      await catalog.close();
    } else {
      await expect(setup).toHaveCount(0);
      await expect(page.getByRole('status')).toContainText('Ask an administrator');
      const headers = await signInApi(request, opsTrack.origin, opsTrack.admin);
      await seedService(request, headers, 'API');
    }
    await refresh.press('Enter');
    await expect(
      page.getByLabel('Affected service').getByRole('option', { name: 'API' }),
    ).toBeAttached();
    await expect(page.getByLabel('Incident title')).toHaveValue('Unsent report');
  });
}
test('keeps mobile paging focus through a delayed read and resets the page on chip removal', async ({
  page,
  request,
  opsTrack,
}) => {
  const headers = await signInApi(request, opsTrack.origin, opsTrack.admin);
  const service = await seedService(request, headers, 'Mobile paging');
  for (const title of ['First report', 'Second report'])
    await seedIncident(request, headers, { title, serviceId: service.id });
  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/incidents?limit=1&sort=created_asc&status=open');
  await signIn(page, opsTrack.member);
  const first = page
    .getByRole('list', { name: 'Incidents', exact: true })
    .getByRole('listitem')
    .first();
  await expect(first.getByRole('link', { name: 'First report' })).toBeInViewport({ ratio: 1 });
  await expect(first.getByText('SEV2')).toBeInViewport({ ratio: 1 });
  await expect(page.getByRole('button', { name: /Filters and sort/ })).toHaveAttribute(
    'aria-expanded',
    'false',
  );
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    (url) => url.pathname === '/api/v1/incidents' && url.searchParams.get('page') === '2',
    async (route) => {
      await gate;
      await route.continue();
    },
    { times: 1 },
  );
  const results = page.getByRole('region', { name: 'Incident results' });
  const heading = results.getByRole('heading', { name: 'Incident results' });
  try {
    const next = page.getByRole('navigation', { name: 'Incident pagination' }).getByRole('link', {
      name: 'Next',
    });
    await page.emulateMedia({ reducedMotion: 'no-preference' });
    await expect(next).toHaveCSS('transition-duration', '0.15s');
    await page.emulateMedia({ reducedMotion: 'reduce' });
    await expect(next).toHaveCSS('transition-duration', '0s');
    expect((await next.boundingBox())?.height).toBeGreaterThanOrEqual(40);
    await next.press('Enter');
    await expect(results.getByRole('status')).toHaveText('Loading incidents…');
    await expect(heading).toBeFocused();
    await expect(heading).toBeInViewport({ ratio: 1 });
  } finally {
    release();
  }
  await expect(results.getByRole('link', { name: 'Second report' })).toBeInViewport({ ratio: 1 });
  await expect(heading).toBeFocused();
  await page.getByRole('button', { name: 'Remove status Open' }).press('Enter');
  expect(Object.fromEntries(new URL(page.url()).searchParams)).toEqual({
    limit: '1',
    sort: 'created_asc',
  });
  await page.goBack();
  await expect(results.getByRole('status')).toHaveText('2 of 2 incidents');
  await expect(page.getByRole('button', { name: 'Remove status Open' })).toBeVisible();
  await page.goForward();
  await expect(results.getByRole('status')).toHaveText('1 of 2 incidents');
  await page.reload();
  await expect(results.getByRole('status')).toHaveText('1 of 2 incidents');
  await expect(page.getByRole('button', { name: 'Remove status Open' })).toHaveCount(0);
});

import { apiSuccessSchema, incidentDetailSchema } from '@opstrack/contracts';
import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.js';
import { seedIncident, seedService, signIn, signInApi } from './workflow-helpers.js';

async function detail(page: Page, title: string) {
  await expect(page.getByRole('heading', { name: title, exact: true })).toBeVisible();
}

test('renders persisted markup-like text in the catalog, incident and timeline', async ({
  page,
  request,
  opsTrack,
}) => {
  const headers = await signInApi(request, opsTrack.origin, opsTrack.admin);
  const marker = (value: string) => `<qa-stored-content>${value}</qa-stored-content>`;
  const title = marker('Dispatch 🧭');
  const description = `${marker('Descrição')}\n\n${'Telemetry🛰'.repeat(40)}`;
  const notes = `${marker('Résumé 🚦')}\n\n${'Recovered🧭'.repeat(30)}`;
  const service = await seedService(request, headers, marker('Équipe 📟'));
  const { incident, etag } = await seedIncident(request, headers, {
    title,
    description,
    serviceId: service.id,
  });
  const endpoint = `/api/v1/incidents/${incident.id}`;
  const saved = await request.post(`${endpoint}/transitions`, {
    headers: { ...headers, 'If-Match': etag },
    data: { to: 'resolved', notes },
  });
  expect(saved.status()).toBe(200);

  await page.setViewportSize({ width: 360, height: 800 });
  await page.goto('/incidents');
  await signIn(page, opsTrack.admin);
  const results = page.getByRole('list', { name: 'Incidents', exact: true });
  await expect(results.getByText(service.name, { exact: true })).toBeVisible();
  const scripts = await page.locator('script').count();
  const allowedReads = new Set(['/api/v1/auth/me', '/api/v1/services', endpoint]);
  const unexpectedRequests: string[] = [];
  const navigations: string[] = [];
  const pageErrors: string[] = [];
  page.on('request', (request) => {
    const url = new URL(request.url());
    if (
      url.origin !== opsTrack.origin ||
      !allowedReads.has(url.pathname) ||
      request.method() !== 'GET'
    ) {
      unexpectedRequests.push(url.pathname);
    }
  });
  page.on('framenavigated', (frame) => {
    if (frame === page.mainFrame()) navigations.push(new URL(frame.url()).pathname);
  });
  page.on('pageerror', (error) => pageErrors.push(error.message));
  await expect(page.locator('qa-stored-content')).toHaveCount(0);
  await page.getByRole('link', { name: title, exact: true }).press('Enter');
  await detail(page, title);
  await expect(page.getByText(service.name, { exact: true })).toBeVisible();
  for (const [region, text] of [
    ['Description', description],
    ['Resolution', notes],
    ['Activity timeline', notes],
  ] as const) {
    const storedText = page
      .getByRole('region', { name: region, exact: true })
      .getByText(text, { exact: true });
    await expect(storedText).toBeVisible();
    await expect(storedText).toHaveJSProperty('textContent', text);
    await expect(storedText).toHaveCSS('white-space', 'pre-wrap');
  }
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(360);
  await expect(page.locator('qa-stored-content')).toHaveCount(0);

  await page.getByRole('button', { name: 'Open navigation' }).press('Enter');
  await page
    .getByRole('dialog', { name: 'Workspace navigation' })
    .getByRole('link', { name: 'Services' })
    .press('Enter');
  await expect(page.getByRole('rowheader').filter({ hasText: service.name })).toBeVisible();
  await expect(page.locator('qa-stored-content')).toHaveCount(0);
  await expect(page.locator('script')).toHaveCount(scripts);
  expect(navigations).toEqual([`/incidents/${incident.id}`, '/services']);
  expect(unexpectedRequests).toEqual([]);
  expect(pageErrors).toEqual([]);
});

test('opens a persisted incident from filtered results and edits only permitted fields once', async ({
  page,
  request,
  opsTrack,
}) => {
  const headers = await signInApi(request, opsTrack.origin, opsTrack.admin);
  const service = await seedService(request, headers, 'Checkout API');
  const replacement = await seedService(request, headers, 'Checkout worker');
  const { incident, etag } = await seedIncident(request, headers, {
    serviceId: service.id,
    title: 'Checkout timeout',
  });
  const query = 'page=1&limit=3&status=open&sort=created_asc';
  await page.goto(`/incidents?${query}&returnTo=https://example.test`);
  await signIn(page, opsTrack.member);
  await page.getByRole('link', { name: incident.title }).press('Enter');
  await expect(page).toHaveURL(new RegExp(`/incidents/${incident.id}\\?${query}$`));
  await detail(page, incident.title);
  await expect(page.getByRole('heading', { name: incident.title })).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth)).toBe(true);
  await expect(page.getByText('Checkout API', { exact: true })).toBeVisible();
  await expect(page.getByText('Synthetic browser fixture')).toBeVisible();
  await expect(page.getByText('Unassigned', { exact: true })).toBeVisible();
  await expect(page.getByText('Production', { exact: true })).toBeVisible();
  await expect(page.getByText('SEV2', { exact: true })).toBeVisible();
  await expect(page.locator('time[datetime]')).toHaveCount(3);

  await page.getByRole('button', { name: 'Edit incident' }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Edit incident' });
  const title = dialog.getByLabel('Incident title');
  const description = dialog.getByLabel('Description');
  const save = dialog.getByRole('button', { name: 'Save changes' });
  await expect(title).toBeFocused();
  await expect(title).toHaveValue(incident.title);
  await expect(dialog.getByLabel('Affected service')).toHaveValue(service.id);
  await expect(dialog.getByLabel('Environment')).toHaveValue('production');
  await expect(dialog.getByLabel('Severity')).toHaveValue('SEV2');
  await expect(description).toHaveValue(incident.description);
  await expect(dialog.getByLabel('Assignee')).toHaveCount(0);

  await title.fill('x');
  await save.press('Enter');
  await expect(title).toBeFocused();
  await expect(title).toHaveAccessibleDescription(
    'Enter an incident title of 3 to 120 characters. 3–120 characters.',
  );
  const newTitle = 'Checkout worker timeout';
  await title.fill(newTitle);
  await title.press('Tab');
  await expect(title).not.toHaveAttribute('aria-invalid');
  await expect(dialog.getByLabel('Affected service')).toBeFocused();
  await description.fill('Worker queue is above the configured limit.');
  await dialog.getByLabel('Affected service').selectOption(replacement.id);
  await dialog.getByLabel('Environment').selectOption('staging');
  await dialog.getByLabel('Severity').selectOption('SEV1');

  const endpoint = `**/api/v1/incidents/${incident.id}`;
  const affected = dialog.getByLabel('Affected service');
  await page.route(
    endpoint,
    (route) =>
      route.fulfill({
        status: 422,
        json: {
          error: {
            code: 'VALIDATION_FAILED',
            message: 'Review the submitted fields.',
            requestId: 'edit-service-validation',
            fields: { serviceId: ['Review the affected service.'] },
          },
        },
      }),
    { times: 1 },
  );
  await save.click();
  await expect(affected).toHaveAccessibleDescription('Review the affected service.');
  await expect(affected).toBeFocused();
  await affected.selectOption(service.id);
  await expect(affected).not.toHaveAttribute('aria-invalid');
  await affected.selectOption(replacement.id);

  await page.route(
    endpoint,
    (route) =>
      route.fulfill({
        status: 422,
        json: {
          error: {
            code: 'VALIDATION_FAILED',
            message: 'Review the submitted fields.',
            requestId: 'edit-validation',
            fields: { description: ['Review the description.'] },
          },
        },
      }),
    { times: 1 },
  );
  await save.click();
  await expect(description).toBeFocused();
  await expect(description).toHaveAccessibleDescription(
    'Review the description. 1–4,000 characters.',
  );
  await expect(title).toHaveValue(newTitle);

  let patches = 0;
  let release = () => {};
  const hold = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(endpoint, async (route) => {
    if (route.request().method() === 'PATCH') {
      patches++;
      expect(route.request().headers()['if-match']).toBe(etag);
      expect(route.request().postDataJSON()).toEqual({
        title: newTitle,
        description: 'Worker queue is above the configured limit.',
        serviceId: replacement.id,
        environment: 'staging',
        severity: 'SEV1',
      });
      await hold;
    }
    await route.continue();
  });
  try {
    await save.dblclick();
    await expect(dialog.getByRole('button', { name: 'Saving changes…' })).toBeDisabled();
    await detail(page, incident.title);
  } finally {
    release();
  }
  await detail(page, newTitle);
  expect(patches).toBe(1);
  await page.reload();
  await detail(page, newTitle);
  await expect(page.getByText('Checkout worker', { exact: true })).toBeVisible();
  await expect(page.getByText('Staging', { exact: true })).toBeVisible();
  await expect(page.getByText('SEV1', { exact: true })).toBeVisible();
  await expect(page.getByText('Worker queue is above the configured limit.')).toBeVisible();
  await expect(
    page.getByRole('region', { name: 'Activity timeline' }).getByText('Incident edited'),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Back to incidents' }).click();
  await expect(page).toHaveURL(new RegExp(`/incidents\\?${query}$`));
  await expect(page.getByLabel('Status', { exact: true })).toHaveValue('open');
  await expect(page.getByRole('link', { name: newTitle })).toBeVisible();
});

test('claims and releases ownership with distinct member and admin permissions', async ({
  page,
  browser,
  request,
  opsTrack,
}) => {
  const headers = await signInApi(request, opsTrack.origin, opsTrack.admin);
  const service = await seedService(request, headers, 'Alert routing');
  const { incident } = await seedIncident(request, headers, {
    serviceId: service.id,
    title: 'Alert routing delayed',
  });
  const url = `${opsTrack.origin}/incidents/${incident.id}`;
  await page.goto(url);
  await signIn(page, opsTrack.member);
  await page.getByRole('button', { name: 'Claim incident' }).click();
  await expect(
    page.getByRole('status').filter({ hasText: 'Incident assigned to you.' }),
  ).toBeVisible();
  await expect(page.getByRole('button', { name: 'Claim incident' })).toHaveCount(0);
  await expect(page.getByRole('button', { name: 'Remove incident' })).toHaveCount(0);

  const otherMember = await browser.newContext();
  const administrator = await browser.newContext();
  try {
    const other = await otherMember.newPage();
    await other.goto(url);
    await signIn(other, opsTrack.secondMember);
    await detail(other, incident.title);
    await expect(other.getByRole('button', { name: 'Release assignment' })).toHaveCount(0);
    await expect(other.getByRole('button', { name: 'Claim incident' })).toHaveCount(0);
    await expect(other.getByRole('button', { name: 'Edit incident' })).toBeVisible();

    const release = page.getByRole('button', { name: 'Release assignment' });
    await release.click();
    await page.getByRole('dialog').getByRole('button', { name: 'Release assignment' }).click();
    await expect(
      page.getByRole('status').filter({ hasText: 'Assignment released.' }),
    ).toBeVisible();
    await page.getByRole('button', { name: 'Claim incident' }).click();
    await expect(release).toBeVisible();

    const admin = await administrator.newPage();
    await admin.goto(url);
    await signIn(admin, opsTrack.admin);
    await admin.getByRole('button', { name: 'Release assignment' }).click();
    await admin.getByRole('dialog').getByRole('button', { name: 'Release assignment' }).click();
    await expect(
      admin.getByRole('status').filter({ hasText: 'Assignment released.' }),
    ).toBeVisible();
    await page.reload();
    await expect(page.getByRole('button', { name: 'Claim incident' })).toBeVisible();
    const events = page.getByRole('region', { name: 'Activity timeline' }).getByRole('listitem');
    await expect(events).toHaveCount(5);
    await expect(events.first()).toContainText('Browser Admin');
    await expect(events.first()).toContainText('From Browser Member to Unassigned');

    const actions = admin.getByRole('group', { name: 'Incident actions' });
    const administration = admin.getByRole('group', { name: 'Administration' });
    await expect(administration.getByRole('button', { name: 'Remove incident' })).toBeVisible();
    await expect(actions.getByRole('button', { name: 'Remove incident' })).toHaveCount(0);
    await actions.getByRole('button', { name: 'Resolve incident' }).click();
    const resolutionDialog = admin.getByRole('dialog', { name: 'Resolve incident' });
    await resolutionDialog.getByLabel('Resolution notes').fill('Restored alert delivery.');
    await resolutionDialog.getByRole('button', { name: 'Resolve incident' }).click();
    for (const name of ['Reopen incident', 'Close incident']) {
      await expect(actions.getByRole('button', { name })).toHaveClass(/\bborder-control\b/);
    }
    await expect(actions.getByRole('button', { name: 'Claim incident' })).toBeVisible();
    await actions.getByRole('button', { name: 'Close incident' }).click();
    await admin.getByRole('dialog').getByRole('button', { name: 'Close incident' }).click();
    await expect(actions).toHaveCount(0);
    await expect(administration.getByRole('button', { name: 'Remove incident' })).toBeVisible();
  } finally {
    await otherMember.close();
    await administrator.close();
  }
});

test('investigates, requires resolution notes, reopens, resolves again and closes with persisted history', async ({
  page,
  request,
  opsTrack,
}) => {
  const headers = await signInApi(request, opsTrack.origin, opsTrack.admin);
  const service = await seedService(request, headers, 'Job scheduler');
  const { incident } = await seedIncident(request, headers, {
    serviceId: service.id,
    title: 'Scheduled jobs delayed',
  });
  await page.goto(`/incidents/${incident.id}`);
  await signIn(page, opsTrack.member);
  await expect(page.getByRole('button', { name: 'Resolve incident' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Close incident' })).toHaveCount(0);
  const investigate = page.getByRole('button', { name: 'Start investigation' });
  await expect(investigate).toHaveClass(/\bbg-accent-strong\b/);
  await investigate.click();
  await expect(page.getByLabel('Incident status and severity')).toContainText('Investigating');
  await expect(page.getByRole('button', { name: 'Start investigation' })).toHaveCount(0);
  const resolveIncident = page.getByRole('button', { name: 'Resolve incident' });
  await expect(resolveIncident).toHaveClass(/\bbg-accent-strong\b/);
  await resolveIncident.click();
  const dialog = page.getByRole('dialog');
  const notes = dialog.getByLabel('Resolution notes');
  await dialog.getByRole('button', { name: 'Resolve incident' }).click();
  await expect(notes).toHaveAccessibleDescription(
    'Enter resolution notes of 1 to 2,000 characters. Required · 1–2,000 characters.',
  );
  await expect(notes).toBeFocused();
  await notes.fill('Restarted the scheduler worker.');
  await notes.press('Tab');
  await expect(notes).not.toHaveAttribute('aria-invalid');
  await expect(notes).toHaveAccessibleDescription('Required · 1–2,000 characters.');
  await dialog.getByRole('button', { name: 'Resolve incident' }).click();
  const resolution = page.getByRole('region', { name: 'Resolution', exact: true });
  await expect(resolution).toContainText('Restarted the scheduler worker.');
  await expect(resolution.locator('time')).toHaveAttribute('datetime', /T.*Z$/);

  await page.getByRole('button', { name: 'Reopen incident' }).click();
  await dialog.getByRole('button', { name: 'Reopen incident' }).click();
  const previous = page.getByRole('region', { name: 'Latest previous resolution' });
  await expect(previous).toContainText('Restarted the scheduler worker.');
  await expect(resolution).toContainText('No current resolution.');
  await page.getByRole('button', { name: 'Resolve incident' }).click();
  await notes.fill('Corrected scheduler concurrency and monitored the queue.');
  await dialog.getByRole('button', { name: 'Resolve incident' }).click();
  await expect(resolution).toContainText('Corrected scheduler concurrency');
  await page.getByRole('button', { name: 'Close incident' }).click();
  await expect(dialog).toContainText('Closing prevents further edits');
  await dialog.getByRole('button', { name: 'Close incident' }).click();
  await expect(page.getByLabel('Incident status and severity')).toContainText('Closed');

  await page.reload();
  await expect(page.getByLabel('Incident status and severity')).toContainText('Closed');
  await expect(page.getByRole('group', { name: 'Incident actions' })).toHaveCount(0);
  await expect(previous).toContainText('Restarted the scheduler worker.');
  await expect(resolution).toContainText('Corrected scheduler concurrency');
  await expect(page.getByText('Closed', { exact: true }).last()).toBeVisible();
  const timeline = page.getByRole('region', { name: 'Activity timeline' });
  await expect(timeline).toContainText('retains up to 100 events');
  const events = timeline.getByRole('listitem');
  await expect(events).toHaveCount(6);
  await expect(events.first()).toContainText('From Resolved to Closed');
  await expect(events.nth(2)).toContainText('From Resolved to Investigating');
  await expect(events.nth(2)).toContainText('Restarted the scheduler worker.');
  await expect(events.nth(1).locator('time')).toHaveCount(1);
  await expect(events.nth(2).locator('time')).toHaveCount(2);
  await expect(events.last()).toContainText('Incident reported');
  const persisted = apiSuccessSchema(incidentDetailSchema).parse(
    await (await page.request.get(`/api/v1/incidents/${incident.id}`)).json(),
  ).data;
  expect(persisted.closedAt).toBeTruthy();
  expect(persisted.timeline.map(({ version }) => version)).toEqual([1, 2, 3, 4, 5, 6]);
  expect(
    await events.evaluateAll((items) =>
      items.map((item) => item.querySelector('time')?.getAttribute('datetime')),
    ),
  ).toEqual(persisted.timeline.map(({ at }) => at).reverse());
});

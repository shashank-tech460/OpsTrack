import { expect, test } from './fixtures.js';
import { seedIncident, seedService, signIn, signInApi } from './workflow-helpers.js';

test('a stale edit retains the losing draft and only submits changed fields after refresh and review', async ({
  page,
  browser,
  request,
  opsTrack,
}) => {
  const headers = await signInApi(request, opsTrack.origin, opsTrack.admin);
  const service = await seedService(request, headers, 'Replication');
  const { incident, etag } = await seedIncident(request, headers, {
    serviceId: service.id,
    title: 'Replication paused',
  });
  const path = `/incidents/${incident.id}`;
  const endpoint = `/api/v1${path}`;
  await page.goto(path);
  await signIn(page, opsTrack.member);
  await page.getByRole('button', { name: 'Edit incident' }).click();
  const dialog = page.getByRole('dialog');
  const title = dialog.getByLabel('Incident title');
  await title.fill('Replication paused in two regions');

  const winnerContext = await browser.newContext({ baseURL: opsTrack.origin });
  try {
    const winner = await winnerContext.newPage();
    await winner.goto(path);
    await signIn(winner, opsTrack.secondMember);
    await winner.getByRole('button', { name: 'Edit incident' }).click();
    const winnerDialog = winner.getByRole('dialog');
    await winnerDialog.getByLabel('Incident title').fill('Replication lag exceeds threshold');
    await winnerDialog
      .getByLabel('Description')
      .fill('Second operator confirmed the failure in both queues.');
    await winnerDialog.getByRole('button', { name: 'Save changes' }).click();
    await expect(
      winner.getByRole('heading', { name: 'Replication lag exceeds threshold' }),
    ).toBeVisible();
  } finally {
    await winnerContext.close();
  }

  const writes: { etag: string | undefined; body: unknown }[] = [];
  page.on('request', (sent) => {
    if (new URL(sent.url()).pathname === endpoint && sent.method() === 'PATCH') {
      writes.push({ etag: sent.headers()['if-match'], body: sent.postDataJSON() });
    }
  });
  const stale = page.waitForResponse(
    (response) => response.url().endsWith(endpoint) && response.request().method() === 'PATCH',
  );
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  expect((await stale).status()).toBe(412);
  await expect(
    dialog.getByText('This incident changed while you were working.', { exact: false }),
  ).toBeVisible();
  await expect(title).toHaveValue('Replication paused in two regions');
  await expect(dialog.getByRole('button', { name: 'Save changes' })).toBeDisabled();

  const fresh = page.waitForResponse(
    (response) => response.url().endsWith(endpoint) && response.request().method() === 'GET',
  );
  await dialog.getByRole('button', { name: 'Refresh incident' }).click();
  const authoritative = await fresh;
  expect(authoritative.status()).toBe(200);
  await expect(dialog.getByText('Review the current incident')).toBeVisible();
  await expect(
    dialog.getByRole('definition').filter({ hasText: 'Replication lag exceeds threshold' }),
  ).toBeVisible();
  await expect(title).toHaveValue('Replication paused in two regions');
  await expect(dialog.getByLabel('Description')).toHaveValue(
    'Second operator confirmed the failure in both queues.',
  );
  await expect(dialog.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'I reviewed the changes' }).click();
  await expect(dialog.getByRole('button', { name: 'Save changes' })).toBeEnabled();
  expect(writes).toEqual([{ etag, body: { title: 'Replication paused in two regions' } }]);

  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(
    page.getByRole('heading', { name: 'Replication paused in two regions' }),
  ).toBeVisible();
  expect(writes).toEqual([
    { etag, body: { title: 'Replication paused in two regions' } },
    { etag: authoritative.headers().etag, body: { title: 'Replication paused in two regions' } },
  ]);
  await page.reload();
  await expect(
    page.getByText('Second operator confirmed the failure in both queues.'),
  ).toBeVisible();
});

test('requires review after a lost committed response and retries only the failed read', async ({
  page,
  request,
  opsTrack,
}) => {
  const headers = await signInApi(request, opsTrack.origin, opsTrack.admin);
  const service = await seedService(request, headers, 'Messaging');
  const { incident } = await seedIncident(request, headers, {
    serviceId: service.id,
    title: 'Messaging is delayed',
  });
  await page.goto(`/incidents/${incident.id}`);
  await signIn(page, opsTrack.member);
  await page.getByRole('button', { name: 'Edit incident' }).click();
  const dialog = page.getByRole('dialog');
  const title = dialog.getByLabel('Incident title');
  const newTitle = 'Messaging delay confirmed';
  await title.fill(newTitle);
  let writes = 0;
  let reads = 0;
  await page.route(`**/api/v1/incidents/${incident.id}`, async (route) => {
    if (route.request().method() === 'PATCH') {
      writes++;
      expect((await route.fetch()).status()).toBe(200);
      await route.abort('failed');
      return;
    }
    reads++;
    if (reads === 1) await route.abort('failed');
    else await route.continue();
  });
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(
    dialog.getByText('OpsTrack could not confirm the result', { exact: false }),
  ).toBeVisible();
  await expect(page.locator('h1')).toHaveText(incident.title);
  await expect(title).toHaveValue(newTitle);
  await dialog.getByRole('button', { name: 'Refresh incident' }).click();
  await expect.poll(() => reads).toBe(1);
  await expect(
    dialog.getByRole('alert').filter({ hasText: 'Could not reach OpsTrack' }),
  ).toHaveCount(2);
  await expect(dialog.getByRole('button', { name: 'Save changes' })).toBeDisabled();
  await dialog.getByRole('button', { name: 'Refresh incident' }).click();
  await expect(dialog.getByText('The current incident matches your draft.')).toBeVisible();
  await expect(page.locator('h1')).toHaveText(newTitle);
  await dialog.getByRole('button', { name: 'I reviewed the changes' }).click();
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog.getByText('Change at least one field before saving.')).toBeVisible();
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  expect(writes).toBe(1);
  expect(reads).toBe(2);
  await expect(
    page.getByRole('region', { name: 'Activity timeline' }).getByText('Incident edited'),
  ).toHaveCount(1);
});

test('announces an unavailable incident write and requires a fresh read and review before retry', async ({
  page,
  request,
  opsTrack,
}) => {
  const headers = await signInApi(request, opsTrack.origin, opsTrack.admin);
  const service = await seedService(request, headers, 'Fault recovery');
  const { incident } = await seedIncident(request, headers, {
    serviceId: service.id,
    title: 'Synthetic storage interruption',
  });
  const path = `/incidents/${incident.id}`;
  await page.goto(path);
  await signIn(page, opsTrack.member);
  await page.getByRole('button', { name: 'Edit incident' }).press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Edit incident' });
  const draft = dialog.getByLabel('Incident title');
  await draft.fill('Draft during storage interruption');
  let writes = 0;
  await page.route(`**/api/v1${path}`, async (route) => {
    if (route.request().method() !== 'PATCH' || ++writes > 1) return route.continue();
    await route.fulfill({
      status: 503,
      json: {
        error: {
          code: 'DATABASE_UNAVAILABLE',
          message: 'The database is temporarily unavailable.',
          requestId: 'browser-storage-fault',
        },
      },
    });
  });
  const save = dialog.getByRole('button', { name: 'Save changes' });
  await save.press('Enter');
  await expect(dialog.getByRole('alert')).toContainText('The database is temporarily unavailable.');
  await expect(draft).toHaveValue('Draft during storage interruption');
  await expect(save).toBeDisabled();
  const refresh = dialog.getByRole('button', { name: 'Refresh incident' });
  await expect(refresh).toBeFocused();
  await refresh.press('Enter');
  const review = dialog.getByRole('button', { name: 'I reviewed the changes' });
  await expect(review).toBeFocused();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(incident.title);
  await expect(draft).toHaveValue('Draft during storage interruption');
  await expect(save).toBeDisabled();
  expect(writes).toBe(1);
  await review.press('Enter');
  await expect(save).toBeEnabled();
  await save.press('Enter');
  await expect(dialog).toBeHidden();
  await expect(page.getByRole('heading', { level: 1 })).toHaveText(
    'Draft during storage interruption',
  );
  expect(writes).toBe(2);
});

test('a mutation against an incident removed in another context produces safe not-found navigation', async ({
  page,
  browser,
  request,
  opsTrack,
}) => {
  const headers = await signInApi(request, opsTrack.origin, opsTrack.admin);
  const service = await seedService(request, headers, 'Search');
  const { incident } = await seedIncident(request, headers, {
    serviceId: service.id,
    title: 'Search results delayed',
  });
  const path = `/incidents/${incident.id}`;
  await page.goto(`${path}?status=open`);
  await signIn(page, opsTrack.member);
  await page.getByRole('button', { name: 'Edit incident' }).click();
  await page.getByRole('dialog').getByLabel('Incident title').fill('Search results unavailable');
  const adminContext = await browser.newContext({ baseURL: opsTrack.origin });
  try {
    const admin = await adminContext.newPage();
    await admin.goto(path);
    await signIn(admin, opsTrack.admin);
    await admin.getByRole('button', { name: 'Remove incident' }).click();
    await admin.getByRole('dialog').getByRole('button', { name: 'Remove incident' }).click();
    await expect(
      admin.getByRole('status').filter({ hasText: 'from operational lists.' }),
    ).toBeVisible();
  } finally {
    await adminContext.close();
  }
  const missing = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/v1${path}`) && response.request().method() === 'PATCH',
  );
  await page.getByRole('dialog').getByRole('button', { name: 'Save changes' }).click();
  expect((await missing).status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'Incident not found' })).toBeFocused();
  await expect(page.getByRole('dialog')).toHaveCount(0);
  await expect(page.getByRole('group', { name: 'Incident actions' })).toHaveCount(0);
  await page.getByRole('link', { name: 'Back to incidents' }).click();
  await expect(page).toHaveURL('/incidents?status=open');
  await expect(page.getByRole('heading', { name: 'No matching incidents' })).toBeVisible();
});

test('admin confirms conditional removal after a stale delete and can remove the now-closed incident', async ({
  page,
  request,
  opsTrack,
}) => {
  const headers = await signInApi(request, opsTrack.origin, opsTrack.admin);
  const service = await seedService(request, headers, 'Metrics collector');
  const { incident, etag } = await seedIncident(request, headers, {
    serviceId: service.id,
    title: 'Duplicate collector incident',
  });
  const endpoint = `/api/v1/incidents/${incident.id}`;
  await page.goto(`/incidents/${incident.id}?serviceId=${service.id}`);
  await signIn(page, opsTrack.admin);
  const remove = page.getByRole('button', { name: 'Remove incident' });
  await remove.click();
  const dialog = page.getByRole('dialog', { name: 'Remove incident' });
  await expect(dialog).toContainText(incident.title);
  await expect(dialog.getByRole('button', { name: 'Cancel' })).toBeFocused();
  await expect(dialog).toContainText(incident.id);
  await expect(dialog).toContainText('record is retained in storage');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(remove).toBeFocused();
  expect((await request.get(endpoint)).status()).toBe(200);

  await remove.click();
  const resolved = await request.post(`${endpoint}/transitions`, {
    headers: { ...headers, 'If-Match': etag },
    data: { to: 'resolved', notes: 'Collector recovered.' },
  });
  expect(resolved.status()).toBe(200);
  const closed = await request.post(`${endpoint}/transitions`, {
    headers: { ...headers, 'If-Match': resolved.headers().etag ?? '' },
    data: { to: 'closed' },
  });
  expect(closed.status()).toBe(200);
  const confirm = dialog.getByRole('button', { name: 'Remove incident' });
  const attempts: (string | undefined)[] = [];
  let finish = () => {};
  const hold = new Promise<void>((resolve) => {
    finish = resolve;
  });
  await page.route(`**${endpoint}`, async (route) => {
    if (route.request().method() === 'DELETE') {
      attempts.push(route.request().headers()['if-match']);
      if (attempts.length > 1) await hold;
    }
    await route.continue();
  });
  const stale = page.waitForResponse(
    (response) => response.url().endsWith(endpoint) && response.request().method() === 'DELETE',
  );
  await confirm.click();
  expect((await stale).status()).toBe(412);
  await expect(confirm).toBeDisabled();
  await dialog.getByRole('button', { name: 'Refresh incident' }).click();
  await expect(dialog.getByText(`${incident.title} · Closed · Unassigned`)).toBeVisible();
  await dialog.getByRole('button', { name: 'I reviewed the changes' }).click();
  expect(attempts).toEqual([etag]);
  try {
    await confirm.dblclick();
    await expect(dialog.getByRole('button', { name: 'Removing incident…' })).toBeDisabled();
  } finally {
    finish();
  }
  await expect(page).toHaveURL(`/incidents?serviceId=${service.id}`);
  await expect(page.getByRole('status').filter({ hasText: 'from operational lists.' })).toHaveText(
    'Incident removed from operational lists.',
  );
  await expect(page.getByRole('heading', { name: 'No matching incidents' })).toBeVisible();
  expect(attempts).toEqual([etag, closed.headers().etag]);
  expect((await request.get(endpoint)).status()).toBe(404);
});

test('removal feedback appears once without putting the title into browser history', async ({
  page,
  request,
  opsTrack,
}) => {
  const headers = await signInApi(request, opsTrack.origin, opsTrack.admin);
  const service = await seedService(request, headers, 'Removal service');
  const { incident } = await seedIncident(request, headers, {
    serviceId: service.id,
    title: 'Duplicate report for removal',
  });
  const { incident: remaining } = await seedIncident(request, headers, {
    serviceId: service.id,
    title: 'Report still visible',
  });
  const listPath = `/incidents?status=open&serviceId=${service.id}`;
  await page.goto(listPath);
  await signIn(page, opsTrack.admin);
  await page.getByRole('link', { name: incident.title }).click();
  const before = await page.evaluate(() => history.length);
  await page.getByRole('button', { name: 'Remove incident' }).click();
  await page.getByRole('dialog').getByRole('button', { name: 'Remove incident' }).click();
  await expect(page).toHaveURL(listPath);
  const notice = page.getByRole('status').filter({ hasText: 'from operational lists.' });
  expect(await page.evaluate(() => JSON.stringify(history.state))).not.toContain(incident.title);
  expect(await page.evaluate(() => history.length)).toBe(before);
  await expect(notice).toHaveText('Incident removed from operational lists.');
  const removed = page.getByRole('link', { name: incident.title });
  const visible = page.getByRole('link', { name: remaining.title });
  await expect(visible).toBeVisible();
  await expect(removed).toHaveCount(0);

  // Move between entries on the same route, then revisit the removal entry before reloading.
  await page.getByLabel('Status', { exact: true }).selectOption('');
  await expect(page).toHaveURL(`/incidents?serviceId=${service.id}`);
  await expect(notice).toHaveCount(0);
  await page.goBack();
  await expect(page).toHaveURL(listPath);
  await expect(visible).toBeVisible();
  await expect(notice).toHaveCount(0);
  await page.goForward();
  await expect(page).toHaveURL(`/incidents?serviceId=${service.id}`);
  await expect(notice).toHaveCount(0);
  await page.goBack();
  await page.reload();
  await expect(page).toHaveURL(listPath);
  await expect(visible).toBeVisible();
  await expect(notice).toHaveCount(0);
  await expect(removed).toHaveCount(0);
});

import { apiSuccessSchema, authContextSchema, serviceListSchema } from '@opstrack/contracts';
import { expect, test } from './fixtures.js';
import { seedIncident, seedService, signIn, signInApi } from './workflow-helpers.js';

test('creates a service, rejects a duplicate and renames it without changing its ID', async ({
  page,
  request,
  opsTrack,
}) => {
  await page.goto('/services');
  await signIn(page, opsTrack.admin);
  await expect(page.getByRole('heading', { name: 'No services yet' })).toBeVisible();
  const trigger = page.getByRole('button', { name: 'Add service' });
  await trigger.press('Enter');
  const dialog = page.getByRole('dialog', { name: 'Create service' });
  const name = dialog.getByRole('textbox', { name: 'Service name' });
  await expect(name).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(dialog).toBeHidden();
  await expect(trigger).toBeFocused();
  await trigger.press('Enter');
  await dialog.getByRole('button', { name: 'Create service' }).press('Enter');
  await expect(name).toHaveAccessibleDescription(
    'Enter a service name of 1 to 80 characters. Required · 1–80 characters.',
  );
  await expect(name).toBeFocused();
  await name.fill('Edge Gateway');
  await name.press('Tab');
  await expect(name).not.toHaveAttribute('aria-invalid');
  const create = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/v1/services') && response.request().method() === 'POST',
  );
  await dialog.getByRole('button', { name: 'Create service' }).click();
  expect((await create).status()).toBe(201);
  await expect(page.getByRole('rowheader', { name: 'Edge Gateway' })).toBeVisible();

  const before = await page.request.get('/api/v1/services');
  const [original] = apiSuccessSchema(serviceListSchema).parse(await before.json()).data;
  if (!original) throw new Error('Expected the newly created service.');

  await trigger.click();
  await name.fill(' edge gateway ');
  const duplicate = page.waitForResponse(
    (response) =>
      response.url().endsWith('/api/v1/services') && response.request().method() === 'POST',
  );
  await dialog.getByRole('button', { name: 'Create service' }).click();
  expect((await duplicate).status()).toBe(409);
  await expect(name).toHaveAccessibleDescription(
    'A service with this name already exists. Required · 1–80 characters.',
  );
  await name.press('Tab');
  await expect(name).toHaveAccessibleDescription(
    'A service with this name already exists. Required · 1–80 characters.',
  );
  await name.fill('Unique gateway');
  await name.press('Tab');
  await expect(name).not.toHaveAttribute('aria-invalid');
  await dialog.getByRole('button', { name: 'Cancel' }).click();

  const headers = await signInApi(request, opsTrack.origin, opsTrack.member);
  await seedIncident(request, headers, {
    serviceId: original.id,
    title: 'Gateway health check degraded',
  });
  await page.getByRole('button', { name: 'Rename Edge Gateway' }).click();
  const rename = page.getByRole('dialog', { name: 'Rename service' });
  await expect(rename.getByLabel('Service name')).toHaveValue('Edge Gateway');
  const session = await page.request.get('/api/v1/auth/me');
  const { csrfToken } = apiSuccessSchema(authContextSchema).parse(await session.json()).data;
  const overlappingRename = await page.request.patch(`/api/v1/services/${original.id}`, {
    headers: { Origin: opsTrack.origin, 'X-CSRF-Token': csrfToken },
    data: { name: 'Alternate Gateway' },
  });
  expect(overlappingRename.status()).toBe(200);
  await rename.getByLabel('Service name').fill('Core Gateway');
  const update = page.waitForResponse(
    (response) =>
      response.url().endsWith(`/api/v1/services/${original.id}`) &&
      response.request().method() === 'PATCH',
  );
  await rename.getByRole('button', { name: 'Save name' }).click();
  expect((await update).status()).toBe(200);
  await expect(page.getByRole('rowheader', { name: 'Core Gateway' })).toBeVisible();
  await expect(page.getByRole('button', { name: 'Rename Core Gateway' })).toBeFocused();
  const after = await page.request.get('/api/v1/services');
  expect(apiSuccessSchema(serviceListSchema).parse(await after.json()).data).toEqual([
    expect.objectContaining({ id: original.id, name: 'Core Gateway' }),
  ]);
  await page
    .getByRole('navigation', { name: 'Workspace' })
    .getByRole('link', { name: 'Incidents' })
    .click();
  await expect(page.getByRole('row', { name: /Gateway health check degraded/ })).toContainText(
    'Core Gateway',
  );
});

test('retries a failed catalog read and fits the service table on mobile', async ({
  page,
  opsTrack,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.route(
    '**/api/v1/services',
    (route) =>
      route.fulfill({
        status: 503,
        json: {
          error: {
            code: 'DATABASE_UNAVAILABLE',
            message: 'Catalog temporarily unavailable.',
            requestId: 'catalog-read-test',
          },
        },
      }),
    { times: 1 },
  );
  await page.goto('/services');
  await signIn(page, opsTrack.admin);
  await expect(page.getByRole('alert')).toContainText('Catalog temporarily unavailable.');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page.getByRole('heading', { name: 'No services yet' })).toBeVisible();
  await page.getByRole('button', { name: 'Add service' }).click();
  await page.getByLabel('Service name').fill('Private networking and certificate management');
  await page.getByRole('dialog').getByRole('button', { name: 'Create service' }).click();
  await expect(page.getByRole('rowheader', { name: /Private networking/ })).toBeVisible();
  const rename = page.getByRole('button', { name: /Rename Private networking/ });
  await expect(rename).toBeInViewport();
  await rename.press('Enter');
  await expect(page.getByRole('textbox', { name: 'Service name' })).toBeFocused();
  await page.keyboard.press('Escape');
  await expect(rename).toBeFocused();
  await rename.press('Enter');
  await page.getByRole('button', { name: 'Cancel' }).press('Enter');
  await expect(rename).toBeFocused();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
});
test('preserves a later focus choice while a reordered catalog reloads', async ({
  page,
  request,
  opsTrack,
}) => {
  const headers = await signInApi(request, opsTrack.origin, opsTrack.admin);
  await seedService(request, headers, 'Alpha');
  await seedService(request, headers, 'Beta');
  await page.goto('/services');
  await signIn(page, opsTrack.admin);
  await page.getByRole('button', { name: 'Rename Alpha' }).click();
  await page.getByLabel('Service name').fill('Zebra');
  let release = () => {};
  const gate = new Promise<void>((resolve) => {
    release = resolve;
  });
  await page.route(
    '**/api/v1/services',
    async (route) => {
      await gate;
      await route.continue();
    },
    { times: 1 },
  );
  const dashboard = page
    .getByRole('navigation', { name: 'Workspace' })
    .getByRole('link', { name: 'Dashboard' });
  try {
    await page.getByRole('button', { name: 'Save name' }).press('Enter');
    await expect(page.getByText('Loading services…')).toBeVisible();
    await dashboard.focus();
  } finally {
    release();
  }
  await expect(page.getByRole('rowheader').last()).toHaveText('Zebra', { useInnerText: true });
  await expect(dashboard).toBeFocused();

  await page.getByRole('button', { name: 'Rename Zebra' }).press('Enter');
  await page.getByLabel('Service name').fill('Delta');
  await page.route('**/api/v1/services', (route) => route.abort('failed'), { times: 1 });
  await page.getByRole('button', { name: 'Save name' }).press('Enter');
  await expect(page.getByRole('alert')).toBeVisible();
  await expect(page.getByRole('button', { name: 'Add service' })).toBeFocused();
  await page.getByRole('button', { name: 'Try again' }).press('Enter');
  await expect(page.getByRole('button', { name: 'Rename Delta' })).toBeVisible();
});

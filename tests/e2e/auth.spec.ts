import { expect, test } from './fixtures.js';
import { signIn } from './workflow-helpers.js';

test('protects a deep link and returns to it after real login', async ({ page, opsTrack }) => {
  await page.goto('/incidents?status=open&sort=created_asc#incident-filters');
  await expect(page).toHaveURL('/login');
  await expect(page).toHaveTitle('Sign in · OpsTrack');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByLabel('Email address')).toBeFocused();
  await expect(page.getByLabel('Email address')).toHaveAccessibleDescription(
    'Enter a valid email address.',
  );
  await expect(page.getByLabel('Password')).toHaveAccessibleDescription(
    'Enter a password of 1 to 128 bytes.',
  );

  await page.getByLabel('Email address').fill(opsTrack.member.email);
  await page.keyboard.press('Tab');
  await expect(page.getByLabel('Email address')).not.toHaveAttribute('aria-invalid');
  await expect(page.getByLabel('Password')).toBeFocused();
  await expect(page.getByLabel('Password')).toHaveAttribute('aria-invalid', 'true');
  const response = page.waitForResponse('**/api/v1/auth/login');
  await signIn(page, opsTrack.member);
  const login = await response;
  expect(login.status()).toBe(200);
  expect(await login.request().headerValue('X-OpsTrack-Intent')).toBe('login');
  expect(await login.request().headerValue('Origin')).toBe(opsTrack.origin);
  await expect(page).toHaveURL('/incidents?status=open&sort=created_asc#incident-filters');
  await expect(page.getByRole('heading', { name: 'Incidents', exact: true })).toBeVisible();
  await expect(page).toHaveTitle('Incidents · OpsTrack');
  await expect(page.getByRole('combobox', { name: 'Status', exact: true })).toHaveValue('open');
  await expect(page.getByLabel('Sort by')).toHaveValue('created_asc');
  await expect(page.getByRole('heading', { name: 'No matching incidents' })).toBeVisible();
  await expect(page.getByRole('link', { name: 'Incidents' })).toHaveAttribute(
    'aria-current',
    'page',
  );
  await expect(page.getByRole('link', { name: 'Services' })).toHaveCount(0);
  const sidebar = page.getByRole('complementary');
  await expect(sidebar.getByText(opsTrack.member.displayName)).toBeVisible();
  await expect(sidebar.getByText('Member', { exact: true })).toBeVisible();
});

test('shows invalid credentials and lets the member try again', async ({ page, opsTrack }) => {
  await page.goto('/login');
  const response = page.waitForResponse('**/api/v1/auth/login');
  await signIn(page, { ...opsTrack.member, password: 'incorrect-password' });
  expect((await response).status()).toBe(401);
  await expect(page.getByRole('alert')).toContainText('Email or password is incorrect.');
  await expect(page.getByLabel('Email address')).toHaveValue(opsTrack.member.email);
  await expect(page.getByLabel('Password')).toHaveValue('');
  await expect(page.getByLabel('Password')).toBeFocused();
  await expect(page).toHaveURL('/login');

  await signIn(page, opsTrack.member);
  await expect(page).toHaveURL('/dashboard');
});

test('restores the session on reload and blocks a member from Services', async ({
  page,
  opsTrack,
}) => {
  await page.goto('/login');
  await signIn(page, opsTrack.member);
  await expect(page).toHaveURL('/dashboard');
  const response = page.waitForResponse('**/api/v1/auth/me');
  await page.reload();
  expect((await response).status()).toBe(200);
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await expect(page).toHaveTitle('Dashboard · OpsTrack');
  const cookie = (await page.context().cookies()).find(({ name }) => name === 'opstrack_sid');
  expect(cookie?.httpOnly).toBe(true);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);

  await page.goto('/services');
  await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();
  await expect(page).toHaveTitle('Access denied · OpsTrack');
  await expect(page.getByRole('link', { name: 'Services' })).toHaveCount(0);
});

test('lets an administrator navigate to Services and sign out with session CSRF', async ({
  page,
  opsTrack,
}) => {
  await page.goto('/login');
  await signIn(page, opsTrack.admin);
  await expect(
    page.getByRole('complementary').getByText('Administrator', { exact: true }),
  ).toBeVisible();
  await page.getByRole('link', { name: 'Services' }).click();
  await expect(page.getByRole('heading', { name: 'Services', exact: true })).toBeFocused();
  await expect(page.getByRole('link', { name: 'Services' })).toHaveAttribute(
    'aria-current',
    'page',
  );

  await expect(page).toHaveTitle('Services · OpsTrack');
  const before = await page.request.get('/api/v1/auth/me');
  const auth = await before.json();
  const response = page.waitForResponse('**/api/v1/auth/logout');
  await page.getByRole('button', { name: 'Sign out' }).click();
  const logout = await response;
  expect(logout.status()).toBe(204);
  expect(await logout.request().headerValue('X-CSRF-Token')).toBe(auth.data.csrfToken);
  await expect(page.getByRole('status')).toHaveText('You have signed out.');
  await expect(page).toHaveTitle('Sign in · OpsTrack');
  expect((await page.request.get('/api/v1/auth/me')).status()).toBe(401);
  expect((await page.context().cookies()).some(({ name }) => name === 'opstrack_sid')).toBe(false);
});

test('returns an active browser to sign-in when a protected request detects expiry', async ({
  page,
  opsTrack,
}) => {
  await page.goto('/incidents');
  await signIn(page, opsTrack.member);
  await expect(page).toHaveURL('/incidents');
  await opsTrack.expireSessions();
  const response = page.waitForResponse('**/api/v1/auth/logout');
  await page.getByRole('button', { name: 'Sign out' }).click();
  expect((await response).status()).toBe(401);
  await expect(page.getByRole('status')).toHaveText('Your session has ended. Sign in to continue.');
  await signIn(page, opsTrack.member);
  await expect(page).toHaveURL('/incidents');
});

test('clears a session that reaches its fixed deadline while idle', async ({ page, opsTrack }) => {
  await page.clock.install();
  await page.goto('/login');
  await signIn(page, opsTrack.member);
  await expect(page).toHaveURL('/dashboard');
  await opsTrack.expireSessions();
  await page.clock.fastForward(8 * 60 * 60 * 1000 + 2000);
  await expect(page.getByRole('status')).toHaveText('Your session has ended. Sign in to continue.');
  await expect(page).toHaveURL('/login');
});

test('rechecks the session when the tab becomes visible', async ({ page, opsTrack }) => {
  await page.goto('/login');
  await signIn(page, opsTrack.member);
  await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeVisible();
  await opsTrack.expireSessions();
  const response = page.waitForResponse('**/api/v1/auth/me');
  await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')));
  expect((await response).status()).toBe(401);
  await expect(page.getByRole('status')).toHaveText('Your session has ended. Sign in to continue.');
});

test('recovers from a session-check outage and an interrupted login', async ({
  page,
  opsTrack,
}) => {
  await page.route(
    '**/api/v1/auth/me',
    (route) =>
      route.fulfill({
        status: 503,
        json: {
          error: {
            code: 'DATABASE_UNAVAILABLE',
            message: 'The database is temporarily unavailable.',
            requestId: 'auth-check-test',
          },
        },
      }),
    { times: 1 },
  );
  await page.goto('/dashboard');
  await expect(page.getByRole('alert')).toContainText('The database is temporarily unavailable.');
  await expect(page.getByRole('alert')).toContainText('Request ID auth-check-test');
  await expect(page).toHaveTitle('Session unavailable · OpsTrack');
  await page.getByRole('button', { name: 'Try again' }).click();
  await expect(page).toHaveURL('/login');

  await page.route('**/api/v1/auth/login', (route) => route.abort('failed'), { times: 1 });
  await signIn(page, opsTrack.member);
  await expect(page.getByRole('alert')).toContainText('Could not reach OpsTrack.');
  await expect(page.getByLabel('Email address')).toHaveValue(opsTrack.member.email);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page).toHaveURL('/dashboard');
});

test('keeps the session after a non-JSON logout failure and allows retry', async ({
  page,
  opsTrack,
}) => {
  await page.goto('/login');
  await signIn(page, opsTrack.member);
  await expect(page).toHaveURL('/dashboard');
  await page.route(
    '**/api/v1/auth/logout',
    (route) =>
      route.fulfill({
        status: 502,
        contentType: 'text/html',
        body: '<p>Bad gateway</p>',
        headers: { 'X-Request-Id': 'logout-proxy-test' },
      }),
    { times: 1 },
  );
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page.getByRole('alert')).toContainText('The API could not complete the request.');
  await expect(page.getByRole('alert')).toContainText('Request ID logout-proxy-test');
  expect((await page.request.get('/api/v1/auth/me')).status()).toBe(200);
  await page.getByRole('button', { name: 'Sign out' }).click();
  await expect(page).toHaveURL('/login');
});

test('falls back to the dashboard for a foreign return destination', async ({ page, opsTrack }) => {
  await page.goto('/login');
  await page.evaluate(() =>
    history.replaceState({ ...history.state, usr: { returnTo: '//elsewhere.example.test' } }, ''),
  );
  await page.reload();
  await signIn(page, opsTrack.member);
  await expect(page).toHaveURL('/dashboard');
});

test('falls back to the dashboard for a same-origin return outside the allowlist', async ({
  page,
  opsTrack,
}) => {
  await page.goto('/login');
  await page.evaluate(() =>
    history.replaceState({ ...history.state, usr: { returnTo: '/status' } }, ''),
  );
  await page.reload();
  await signIn(page, opsTrack.member);
  await expect(page).toHaveURL('/dashboard');
});

for (const role of ['admin', 'member'] as const) {
  test(`keeps the ${role} drawer navigable at short reflow heights`, async ({ page, opsTrack }) => {
    await page.setViewportSize({ width: 320, height: 200 });
    await page.goto('/dashboard');
    await signIn(page, opsTrack[role]);
    const trigger = page.getByRole('button', { name: 'Open navigation' });
    const drawer = page.getByRole('dialog', { name: 'Workspace navigation' });
    const routes = drawer.getByRole('navigation').getByRole('link');
    const names =
      role === 'admin' ? ['Dashboard', 'Incidents', 'Services'] : ['Dashboard', 'Incidents'];
    if (role === 'member') await page.emulateMedia({ forcedColors: 'active' });
    for (const height of [200, 225]) {
      await page.setViewportSize({ width: 320, height });
      await trigger.press('Enter');
      await expect(drawer.getByRole('button', { name: 'Close navigation' })).toBeFocused();
      await expect(routes).toHaveText(names);
      await expect(routes.first()).toBeInViewport({ ratio: 1 });
      for (const link of await routes.all()) {
        await page.keyboard.press('Tab');
        await expect(link).toBeFocused();
        await expect(link).toBeInViewport({ ratio: 1 });
      }
      if (role === 'member') {
        const current = drawer.getByRole('link', { name: 'Dashboard' });
        await expect(current).toHaveAttribute('aria-current', 'page');
        await expect(current).toHaveCSS('text-decoration-line', 'underline');
        await expect(routes.last()).toHaveCSS('text-decoration-line', 'none');
        await page.keyboard.press('Shift+Tab');
        await expect(current).toBeFocused();
        await expect(current).toHaveCSS('outline-style', 'solid');
        await expect(current).toHaveCSS('outline-width', '2px');
        await page.keyboard.press('Tab');
      }
      await page.keyboard.press('Tab');
      const logout = drawer.getByRole('button', { name: 'Sign out' });
      await expect(logout).toBeFocused();
      await expect(logout).toBeInViewport({ ratio: 1 });
      await page.keyboard.press('Shift+Tab');
      await expect(routes.last()).toBeFocused();
      await page.keyboard.press('Escape');
      await expect(trigger).toBeFocused();
      await expect(drawer).toBeHidden();
    }
    await trigger.press('Enter');
    await page.setViewportSize({ width: 1024, height: 768 });
    await expect(drawer).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Dashboard' })).toBeFocused();
  });
}

test.describe('mobile workspace', () => {
  test.use({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true });

  test('fits a narrow viewport and supports navigation by keyboard and touch', async ({
    page,
    opsTrack,
  }) => {
    await page.goto('/login');
    await expect(page.getByRole('heading', { name: 'Sign in to OpsTrack' })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
    await page.keyboard.press('Tab');
    await expect(page.getByRole('link', { name: 'Skip to content' })).toBeFocused();
    await page.keyboard.press('Enter');
    await expect(page.getByRole('main')).toBeFocused();
    await signIn(page, opsTrack.admin);
    await expect(page).toHaveURL('/dashboard');
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);

    const trigger = page.getByRole('button', { name: 'Open navigation' });
    const dialog = page.getByRole('dialog', { name: 'Workspace navigation' });
    await trigger.tap();
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole('button', { name: 'Close navigation' })).toBeFocused();
    await expect(dialog.getByText(opsTrack.admin.displayName)).toBeVisible();
    await page.keyboard.press('Tab');
    await expect(dialog.getByRole('link', { name: 'Dashboard' })).toBeFocused();
    await page.locator('#content').evaluate((element) => element.focus());
    await expect(dialog.getByRole('link', { name: 'Dashboard' })).toBeFocused();
    await page.keyboard.press('Escape');
    await expect(dialog).toBeHidden();
    await expect(trigger).toBeFocused();
    await trigger.press('Enter');
    await dialog.getByRole('link', { name: 'Incidents' }).tap();
    await expect(dialog).toBeHidden();
    await expect(page.getByRole('heading', { name: 'Incidents', exact: true })).toBeFocused();
    await trigger.tap();
    await expect(dialog.getByRole('link', { name: 'Incidents' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await dialog.getByRole('button', { name: 'Sign out' }).tap();
    await expect(page).toHaveURL('/login');
  });
});

test('reveals the password by keyboard and uses only supplied throttle delays', async ({
  page,
  opsTrack,
}) => {
  await page.goto('/login');
  const password = page.getByLabel('Password', { exact: true });
  await password.fill('synthetic value');
  await expect(password).toHaveAttribute('type', 'password');
  await page.getByRole('button', { name: 'Show password' }).press('Enter');
  await expect(password).toHaveAttribute('type', 'text');
  await expect(password).toHaveValue('synthetic value');
  await expect(password).toHaveAttribute('autocomplete', 'current-password');
  await page.getByRole('button', { name: 'Hide password' }).press('Space');
  await expect(password).toHaveAttribute('type', 'password');
  for (const header of ['120', '', 'invalid']) {
    await page.route(
      '**/api/v1/auth/login',
      (route) =>
        route.fulfill({
          status: 429,
          headers: header ? { 'Retry-After': header } : {},
          json: {
            error: {
              code: 'LOGIN_THROTTLED',
              message: 'Try signing in again later.',
              requestId: 'synthetic-throttle',
            },
          },
        }),
      { times: 1 },
    );
    await page.getByRole('button', { name: 'Show password' }).press('Enter');
    await signIn(page, opsTrack.member);
    await expect(password).toHaveAttribute('type', 'password');
    await expect(page.getByRole('alert')).toHaveText(
      header === '120'
        ? 'Too many sign-in attempts. Try again after 120 seconds.'
        : 'Too many sign-in attempts. Try again later.',
    );
  }
  await page.getByText('Support details').press('Enter');
  await expect(page.getByText('Request ID synthetic-throttle')).toBeVisible();
  await signIn(page, opsTrack.member);
  await expect(page).toHaveTitle('Dashboard · OpsTrack');
});

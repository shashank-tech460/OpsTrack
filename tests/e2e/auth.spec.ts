import type { Page } from '@playwright/test';
import { expect, test } from './fixtures.js';

async function signIn(page: Page, account: { email: string; password: string }) {
  await page.getByLabel('Email address').fill(account.email);
  await page.getByLabel('Password').fill(account.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

test('protects a deep link and returns to it after real login', async ({ page, opsTrack }) => {
  await page.goto('/incidents?view=all#latest');
  await expect(page).toHaveURL('/login');
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByLabel('Email address')).toBeFocused();
  await expect(page.getByLabel('Email address')).toHaveAccessibleDescription(
    'Enter a valid email address.',
  );
  await expect(page.getByLabel('Password')).toHaveAccessibleDescription(
    'Enter a password of 1 to 128 bytes.',
  );

  const response = page.waitForResponse('**/api/v1/auth/login');
  await signIn(page, opsTrack.member);
  const login = await response;
  expect(login.status()).toBe(200);
  expect(await login.request().headerValue('X-OpsTrack-Intent')).toBe('login');
  expect(await login.request().headerValue('Origin')).toBe(opsTrack.origin);
  await expect(page).toHaveURL('/incidents?view=all#latest');
  await expect(page.getByRole('heading', { name: 'Incidents' })).toBeVisible();
  await expect(
    page.getByText('The incidents screen is a temporary development placeholder.'),
  ).toBeVisible();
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
  const cookie = (await page.context().cookies()).find(({ name }) => name === 'opstrack_sid');
  expect(cookie?.httpOnly).toBe(true);
  expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([0, 0]);

  await page.goto('/services');
  await expect(page.getByRole('heading', { name: 'Access denied' })).toBeVisible();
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

  const before = await page.request.get('/api/v1/auth/me');
  const auth = await before.json();
  const response = page.waitForResponse('**/api/v1/auth/logout');
  await page.getByRole('button', { name: 'Sign out' }).click();
  const logout = await response;
  expect(logout.status()).toBe(204);
  expect(await logout.request().headerValue('X-CSRF-Token')).toBe(auth.data.csrfToken);
  await expect(page.getByRole('status')).toHaveText('You have signed out.');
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
    await expect(page.getByRole('heading', { name: 'Incidents' })).toBeFocused();
    await trigger.tap();
    await expect(dialog.getByRole('link', { name: 'Incidents' })).toHaveAttribute(
      'aria-current',
      'page',
    );
    await dialog.getByRole('button', { name: 'Sign out' }).tap();
    await expect(page).toHaveURL('/login');
  });
});

import { fork } from 'node:child_process';
import { once } from 'node:events';
import { mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { chromium, expect, request } from '@playwright/test';
import type { Page } from '@playwright/test';
import type { TestServerInfo } from '../e2e/test-server.js';
import { seedIncident, seedService, signIn, signInApi } from '../e2e/workflow-helpers.js';

function dimensions(page: Page) {
  return page.evaluate(() => ({
    width: innerWidth,
    height: innerHeight,
    pixelRatio: devicePixelRatio,
    pinchScale: visualViewport?.scale,
    scrollWidth: document.documentElement.scrollWidth,
  }));
}

async function run() {
  const profile = await mkdtemp(join(tmpdir(), 'opstrack-edge-zoom-'));
  const fixture = fork(new URL('../e2e/test-server.ts', import.meta.url), {
    execArgv: ['--import', 'tsx'],
    stdio: ['ignore', 'ignore', 'inherit', 'ipc'],
  });
  const exit = once(fixture, 'exit');
  try {
    const [info] = (await Promise.race([
      once(fixture, 'message', { signal: AbortSignal.timeout(15_000) }),
      exit.then(() => {
        throw new Error('The isolated browser fixture exited before startup.');
      }),
    ])) as [TestServerInfo];
    const api = await request.newContext({ baseURL: info.origin });
    let path: string;
    try {
      const headers = await signInApi(api, info.origin, info.admin);
      const service = await seedService(api, headers, 'Zoom paging');
      await seedIncident(api, headers, { serviceId: service.id, title: 'First zoom report' });
      const { incident } = await seedIncident(api, headers, {
        serviceId: service.id,
        title: 'Second zoom report',
      });
      path = `/incidents/${incident.id}`;
    } finally {
      await api.dispose();
    }

    const browser = await chromium.launchPersistentContext(profile, {
      channel: 'msedge',
      viewport: null,
      args: ['--window-size=1306,895', '--lang=en-US'],
    });
    try {
      browser.setDefaultTimeout(8000);
      const settings = await browser.newPage();
      await settings.goto('edge://settings/appearance');
      const page = await browser.newPage();
      const listing = `${info.origin}/incidents?limit=1&sort=created_asc`;
      await page.goto(listing);
      await signIn(page, info.member);
      await expect(page.getByRole('link', { name: 'First zoom report' })).toBeVisible();
      const baseline = await dimensions(page);

      let previous = 100;
      for (const zoom of [200, 400]) {
        // Set native Edge page zoom in the temporary profile. The viewport stays unconfigured.
        await settings.getByText(`${previous}%`, { exact: true }).filter({ visible: true }).click();
        await settings.getByRole('menuitemradio', { name: `${zoom}%`, exact: true }).click();
        await page.goto(listing);
        await expect(page.getByRole('link', { name: 'First zoom report' })).toBeVisible();
        const reflow = await dimensions(page);
        expect(reflow.pixelRatio / baseline.pixelRatio).toBeCloseTo(zoom / 100);
        expect(reflow.pinchScale).toBe(1);
        expect(Math.abs((reflow.width * zoom) / 100 - baseline.width)).toBeLessThanOrEqual(
          zoom / 100,
        );
        expect(reflow.scrollWidth).toBe(reflow.width);

        const results = page.getByRole('region', { name: 'Incident results' });
        await page.getByRole('link', { name: 'Next' }).press('Enter');
        await expect(results.getByRole('status')).toHaveText('2 of 2 incidents');
        const resultsHeading = results.getByRole('heading', { name: 'Incident results' });
        await expect(resultsHeading).toBeFocused();
        await expect(resultsHeading).toBeInViewport();

        await page.goto(`${info.origin}/incidents/new`);
        const submit = page.getByRole('button', { name: 'Submit incident' });
        await expect(submit).toBeEnabled();
        await submit.press('Enter');
        const titleError = page.getByText('Enter an incident title of 3 to 120 characters.', {
          exact: true,
        });
        const title = page.getByLabel('Incident title');
        await expect(title).toBeFocused();
        await expect(title).toHaveAccessibleDescription(/Enter an incident title/);
        await expect(titleError).toBeInViewport();
        expect((await dimensions(page)).scrollWidth).toBe(reflow.width);

        await page.goto(info.origin + path);
        await page.getByRole('button', { name: 'Edit incident' }).press('Enter');
        const dialog = page.getByRole('dialog', { name: 'Edit incident' });
        await dialog.getByLabel('Incident title').fill('Zoom recovery draft');
        await page.route(
          `**/api/v1${path}`,
          async (route) => {
            expect(route.request().method()).toBe('PATCH');
            await route.fulfill({
              status: 503,
              json: {
                error: {
                  code: 'DATABASE_UNAVAILABLE',
                  message: 'The database is temporarily unavailable.',
                  requestId: 'zoom-recovery',
                },
              },
            });
          },
          { times: 1 },
        );
        await dialog.getByRole('button', { name: 'Save changes' }).press('Enter');
        const refresh = dialog.getByRole('button', { name: 'Refresh incident' });
        await expect(dialog.getByRole('alert')).toContainText(
          'The database is temporarily unavailable.',
        );
        await expect(refresh).toBeFocused();
        await expect(refresh).toBeInViewport();
        await refresh.press('Enter');
        const review = dialog.getByRole('button', { name: 'I reviewed the changes' });
        await expect(review).toBeFocused();
        await expect(review).toBeInViewport();
        console.log(
          JSON.stringify({
            zoomPercent: zoom,
            ...reflow,
            paging: 'pass',
            validation: 'pass',
            recovery: 'pass',
          }),
        );
        previous = zoom;
      }
    } finally {
      await browser.close();
    }
  } finally {
    try {
      if (fixture.connected) fixture.disconnect();
      await exit;
    } finally {
      await rm(profile, { recursive: true, force: true });
    }
  }
  if (fixture.exitCode !== 0) throw new Error('The browser fixture did not clean up successfully.');
}

try {
  await run();
} catch (error) {
  console.error(error);
  process.exitCode = 1;
}

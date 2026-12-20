import {
  apiErrorSchema,
  apiSuccessSchema,
  authContextSchema,
  incidentDetailSchema,
  serviceSchema,
} from '@opstrack/contracts';
import type { IncidentDetail } from '@opstrack/contracts';
import type { APIResponse, BrowserContext, Page, Response } from '@playwright/test';
import { expect, test } from './fixtures.js';
import type { DatabaseSnapshot } from './test-server.js';
import { dashboardMetric, signIn } from './workflow-helpers.js';

type StoredIncident = NonNullable<DatabaseSnapshot<'incidents'>['record']>;
const serviceName = 'Parcel Routing';
const renamedService = 'Regional Parcel Routing';
const title = 'Parcel dispatch stalled in staging';
const description = 'Dispatch retries saturated the regional queue after the staging rollout.';
const firstNotes = 'Reverted the routing rules and drained the backlog.';
const secondNotes = 'Corrected the retry limit and verified delivery in both regions.';

function responseFor(page: Page, path: string, method = 'GET') {
  return page.waitForResponse(
    (response) =>
      new URL(response.url()).pathname === path && response.request().method() === method,
  );
}

function feedback(page: Page, message: string) {
  return expect(page.getByRole('status').filter({ hasText: message })).toBeVisible();
}

async function readDetail(response: Response | APIResponse, status = 200) {
  expect(response.status()).toBe(status);
  return apiSuccessSchema(incidentDetailSchema).parse(await response.json()).data;
}

async function expectDashboard(page: Page, incident: IncidentDetail | null) {
  const active = incident?.status === 'open' || incident?.status === 'investigating' ? 1 : 0;
  const resolution = incident?.resolution;
  const mean = resolution
    ? (
        Math.round((Date.parse(resolution.resolvedAt) - Date.parse(incident.createdAt)) / 6000) / 10
      ).toFixed(1)
    : null;
  await expect(dashboardMetric(page, 'Active incidents')).toHaveText(String(active));
  await expect(dashboardMetric(page, 'Resolved in window')).toHaveText(resolution ? '1' : '0');
  await expect(dashboardMetric(page, 'Mean resolution time')).toHaveText(
    mean === null ? '—' : `${mean} min`,
  );
  await expect(
    page.getByRole('region', { name: 'Active incidents by severity' }).getByRole('definition'),
  ).toHaveText(['0', String(active), '0', '0']);
  const recent = page.getByRole('region', { name: 'Recent incidents' });
  if (!incident) {
    await expect(recent).toContainText('No incidents have been reported.');
    return;
  }
  await expect(recent.getByRole('link', { name: title })).toHaveAttribute(
    'href',
    `/incidents/${incident.id}?sort=created_desc`,
  );
  await expect(recent.getByRole('listitem')).toContainText(
    { open: 'Open', investigating: 'Investigating', resolved: 'Resolved', closed: 'Closed' }[
      incident.status
    ],
  );
  if (resolution) {
    const table = page.getByRole('table', { name: 'Daily resolution counts (UTC)' });
    if (!(await table.isVisible()))
      await page.getByText('View daily counts', { exact: true }).click();
    await expect(table.getByRole('cell')).toHaveCount(7);
    await expect(table.getByRole('cell', { name: '0', exact: true })).toHaveCount(6);
    await expect(
      table
        .getByRole('row')
        .filter({ has: page.locator(`time[datetime="${resolution.resolvedAt.slice(0, 10)}"]`) })
        .getByRole('cell'),
    ).toHaveText('1');
  }
}

async function competeForEdit(
  endpoint: string,
  before: StoredIncident,
  editors: { page: Page; userId: string; draft: string }[],
  readStored: () => Promise<StoredIncident>,
) {
  let sendBoth = () => {};
  const bothReady = new Promise<void>((resolve) => {
    sendBoth = resolve;
  });
  const heldEdits = new Map<Page, string | undefined>();
  const attempts = await Promise.all(
    editors.map(async ({ page, userId, draft }) => {
      const dialog = page.getByRole('dialog', { name: 'Edit incident' });
      const save = dialog.getByRole('button', { name: 'Save changes' });
      await page.getByRole('button', { name: 'Edit incident' }).click();
      await dialog.getByLabel('Description').fill(draft);
      const writes: { tag: string | undefined; body: unknown }[] = [];
      page.on('request', (request) => {
        if (new URL(request.url()).pathname === endpoint && request.method() === 'PATCH') {
          writes.push({ tag: request.headers()['if-match'], body: request.postDataJSON() });
        }
      });
      await page.route(`**${endpoint}`, async (route) => {
        if (route.request().method() === 'PATCH' && !heldEdits.has(page)) {
          heldEdits.set(page, route.request().headers()['if-match']);
          if (heldEdits.size === editors.length) sendBoth();
          await bothReady;
        }
        await route.continue();
      });
      return { page, userId, draft, dialog, save, writes };
    }),
  );

  let outcomes;
  try {
    outcomes = await Promise.all(
      attempts.map(async (attempt) => {
        const pending = responseFor(attempt.page, endpoint, 'PATCH');
        await attempt.save.click();
        return { ...attempt, response: await pending };
      }),
    );
  } finally {
    sendBoth();
  }
  const startingTag = `"incident:${before._id}:v${before.version}"`;
  expect([...heldEdits.values()]).toEqual([startingTag, startingTag]);
  expect(outcomes.map(({ response }) => response.status()).sort()).toEqual([200, 412]);
  const winner = outcomes.find(({ response }) => response.status() === 200)!;
  const loser = outcomes.find(({ response }) => response.status() === 412)!;
  expect(apiErrorSchema.parse(await loser.response.json()).error.code).toBe('STALE_VERSION');
  const committed = await readDetail(winner.response);
  const stored = await readStored();
  expect(committed.description).toBe(winner.draft);
  expect(stored.description).toBe(winner.draft);
  expect(stored.version).toBe(before.version + 1);
  expect(stored.timeline).toEqual([
    ...before.timeline,
    {
      version: stored.version,
      actorId: winner.userId,
      type: 'edited',
      at: stored.updatedAt,
      detail: { fields: ['description'] },
    },
  ]);
  await feedback(winner.page, 'Incident details saved.');

  const field = loser.dialog.getByLabel('Description');
  await expect(loser.dialog).toContainText('This incident changed while you were working.');
  await expect(field).toHaveValue(loser.draft);
  await expect(loser.save).toBeDisabled();
  const refresh = responseFor(loser.page, endpoint);
  await loser.dialog.getByRole('button', { name: 'Refresh incident' }).click();
  const fresh = await refresh;
  expect(await readDetail(fresh)).toEqual(committed);
  await expect(loser.dialog).toContainText('Review the current incident');
  await expect(loser.dialog).toContainText(winner.draft);
  await expect(field).toHaveValue(loser.draft);
  await expect(loser.save).toBeDisabled();
  await loser.dialog.getByRole('button', { name: 'I reviewed the changes' }).click();
  await expect(loser.save).toBeEnabled();
  const initialWrite = { tag: startingTag, body: { description: loser.draft } };
  expect(loser.writes).toEqual([initialWrite]);
  expect(await readStored()).toEqual(stored);

  const retry = responseFor(loser.page, endpoint, 'PATCH');
  await loser.save.click();
  const retried = await readDetail(await retry);
  expect(loser.writes).toEqual([
    initialWrite,
    { tag: fresh.headers().etag, body: { description: loser.draft } },
  ]);
  expect(winner.writes).toHaveLength(1);
  expect(retried.version).toBe(stored.version + 1);
  expect(retried.description).toBe(loser.draft);
  expect(await readStored()).toMatchObject({
    version: retried.version,
    description: loser.draft,
    timeline: [
      ...stored.timeline,
      {
        version: retried.version,
        type: 'edited',
        actorId: loser.userId,
        detail: { fields: ['description'] },
      },
    ],
  });
  await feedback(loser.page, 'Incident details saved.');
}

test.use({ locale: 'en-US', actionTimeout: 10_000 });

test('shares one incident across four isolated browser sessions through removal and logout', async ({
  page: admin,
  browser,
  opsTrack,
}) => {
  test.setTimeout(120_000);
  const contexts: BrowserContext[] = [];
  try {
    for (let index = 0; index < 3; index++) {
      contexts.push(await browser.newContext({ baseURL: opsTrack.origin, locale: 'en-US' }));
    }
    const [memberA, memberB, visitor] = await Promise.all(
      contexts.map((context) => context.newPage()),
    );
    if (!memberA || !memberB || !visitor) throw new Error('Expected all four browser contexts.');
    const authenticated = [
      { page: admin, account: opsTrack.admin, role: 'Administrator' },
      { page: memberA, account: opsTrack.member, role: 'Member' },
      { page: memberB, account: opsTrack.secondMember, role: 'Member' },
    ];

    const sessions =
      await test.step('Sign in independently and restore the correct role on reload', async () => {
        await visitor.goto('/incidents');
        await expect(visitor.getByRole('heading', { name: 'Sign in' })).toBeVisible();
        expect((await visitor.request.get('/api/v1/incidents')).status()).toBe(401);
        const identities = [];
        const cookies = new Set<string>();
        for (const { page, account, role } of authenticated) {
          await page.goto('/login');
          await signIn(page, account);
          await expect(page).toHaveURL('/dashboard');
          await page.reload();
          const sidebar = page.getByRole('complementary');
          await expect(sidebar.getByText(account.displayName, { exact: true })).toBeVisible();
          await expect(sidebar.getByText(role, { exact: true })).toBeVisible();
          await expect(page.getByRole('link', { name: 'Services' })).toHaveCount(
            role === 'Administrator' ? 1 : 0,
          );
          expect(await page.evaluate(() => [localStorage.length, sessionStorage.length])).toEqual([
            0, 0,
          ]);
          const cookie = (await page.context().cookies()).find(
            ({ name }) => name === 'opstrack_sid',
          )!;
          expect(cookie.httpOnly).toBe(true);
          cookies.add(cookie.value);
          const me = await page.request.get('/api/v1/auth/me');
          expect(me.status()).toBe(200);
          const session = apiSuccessSchema(authContextSchema).parse(await me.json()).data;
          expect(session.user).toMatchObject({
            displayName: account.displayName,
            role: role === 'Administrator' ? 'admin' : 'member',
          });
          identities.push({
            user: session.user,
            cookie: `${cookie.name}=${cookie.value}`,
            headers: { Origin: opsTrack.origin, 'X-CSRF-Token': session.csrfToken },
          });
        }
        expect(cookies.size).toBe(3);
        expect(await visitor.context().cookies()).toHaveLength(0);
        const [adminSession, a, b] = identities;
        if (!adminSession || !a || !b) throw new Error('Expected all three browser sessions.');
        return { adminSession, a, b };
      });

    const service =
      await test.step('Admin creates and renames a service that both members can select', async () => {
        for (const member of [memberA, memberB]) {
          await member.goto('/services');
          await expect(member.getByRole('heading', { name: 'Access denied' })).toBeVisible();
          await member.getByRole('link', { name: 'Incidents', exact: true }).click();
          await member.getByRole('link', { name: 'Report incident', exact: true }).click();
          await expect(
            member.getByText('Ask an administrator to add a service before reporting an incident.'),
          ).toBeVisible();
        }
        await admin.getByRole('link', { name: 'Services' }).click();
        await admin.getByRole('button', { name: 'Add service' }).click();
        const dialog = admin.getByRole('dialog');
        await dialog.getByLabel('Service name').fill(serviceName);
        const create = responseFor(admin, '/api/v1/services', 'POST');
        await dialog.getByRole('button', { name: 'Create service' }).click();
        const created = await create;
        expect(created.status()).toBe(201);
        const original = apiSuccessSchema(serviceSchema).parse(await created.json()).data;
        await feedback(admin, `Created ${serviceName}.`);
        const createdRecord = await opsTrack.inspect('services', original.id);
        expect(createdRecord.record).toMatchObject({
          name: serviceName,
          createdBy: sessions.adminSession.user.id,
          createdAt: original.createdAt,
        });
        await admin.getByRole('button', { name: `Rename ${serviceName}` }).click();
        await dialog.getByLabel('Service name').fill(renamedService);
        const rename = responseFor(admin, `/api/v1/services/${original.id}`, 'PATCH');
        await dialog.getByRole('button', { name: 'Save name' }).click();
        const renamed = await rename;
        expect(renamed.status()).toBe(200);
        const service = apiSuccessSchema(serviceSchema).parse(await renamed.json()).data;
        expect(service).toMatchObject({ id: original.id, name: renamedService });
        await feedback(admin, `Renamed service to ${renamedService}.`);
        await expect(admin.getByRole('rowheader', { name: renamedService })).toBeVisible();
        const stored = await opsTrack.inspect('services', service.id);
        expect(stored.count).toBe(1);
        expect(stored.record).toMatchObject({
          _id: original.id,
          name: renamedService,
          createdBy: sessions.adminSession.user.id,
          createdAt: original.createdAt,
        });

        for (const [member, session] of [
          [memberA, sessions.a],
          [memberB, sessions.b],
        ] as const) {
          await member.reload();
          const select = member.getByLabel('Affected service');
          await select.selectOption({ label: renamedService });
          await expect(select).toHaveValue(service.id);
          const denied = await member.request.patch(`/api/v1/services/${service.id}`, {
            headers: session.headers,
            data: { name: 'Member attempted rename' },
          });
          expect(denied.status()).toBe(403);
        }
        expect(await opsTrack.inspect('services', service.id)).toEqual(stored);
        return service;
      });

    const reported =
      await test.step('Member A reports the incident through the real form', async () => {
        await memberA.getByLabel('Incident title').fill(title);
        await memberA.getByLabel('Description').fill(description);
        await memberA.getByLabel('Severity').selectOption('SEV2');
        await memberA.getByLabel('Environment').selectOption('staging');
        const create = responseFor(memberA, '/api/v1/incidents', 'POST');
        await memberA.getByRole('button', { name: 'Submit incident' }).click();
        const incident = await readDetail(await create, 201);
        await expect(memberA).toHaveURL(`/incidents/${incident.id}?sort=created_desc`);
        await expect(memberA.getByRole('heading', { name: title })).toBeVisible();
        await feedback(memberA, 'Incident reported.');
        await expect(memberA.getByRole('region', { name: 'Activity timeline' })).toContainText(
          'Incident reported',
        );
        expect(incident).toMatchObject({
          title,
          description,
          serviceId: service.id,
          severity: 'SEV2',
          environment: 'staging',
          status: 'open',
          version: 1,
          assignee: null,
          timeline: [{ version: 1, type: 'created', actor: { id: sessions.a.user.id } }],
        });
        return incident;
      });

    const path = `/incidents/${reported.id}`;
    const endpoint = `/api/v1${path}`;
    const readStored = async () => {
      const { record } = await opsTrack.inspect('incidents', reported.id);
      if (!record) throw new Error('Expected the shared incident to remain in MongoDB.');
      return record;
    };
    const storedReport = await readStored();
    expect(storedReport).toMatchObject({
      title,
      description,
      severity: 'SEV2',
      environment: 'staging',
      status: 'open',
      version: 1,
      timeline: [{ version: 1, type: 'created', at: storedReport.createdAt }],
    });
    expect(storedReport.serviceId).toBe(service.id);
    expect(storedReport.timeline[0]?.actorId).toBe(sessions.a.user.id);

    await test.step('Admin and Member B find the same report, with Member B returning to filtered results', async () => {
      await admin.getByRole('link', { name: 'Dashboard' }).click();
      await expectDashboard(admin, reported);
      for (const page of [admin, memberB]) {
        await page.getByRole('link', { name: 'Incidents', exact: true }).click();
        const link = page.getByRole('link', { name: title });
        await expect(link).toHaveAttribute('href', path);
        const row = page.getByRole('row').filter({ has: link });
        for (const value of [renamedService, 'SEV2', 'Staging', 'Open']) {
          await expect(row).toContainText(value);
        }
      }
      const search = memberB.getByRole('searchbox', { name: 'Title starts with' });
      await search.fill('Parcel dispatch');
      await search.press('Enter');
      await memberB.getByLabel('Service', { exact: true }).selectOption(service.id);
      await memberB.getByLabel('Severity', { exact: true }).selectOption('SEV2');
      await memberB.getByLabel('Environment', { exact: true }).selectOption('staging');
      await memberB.getByLabel('Status', { exact: true }).selectOption('resolved');
      await expect(memberB.getByRole('heading', { name: 'No matching incidents' })).toBeVisible();
      await memberB.getByLabel('Status', { exact: true }).selectOption('open');
      await expect(memberB.getByRole('link', { name: title })).toBeVisible();
      expect(Object.fromEntries(new URL(memberB.url()).searchParams)).toEqual({
        q: 'Parcel dispatch',
        serviceId: service.id,
        severity: 'SEV2',
        environment: 'staging',
        status: 'open',
      });
      await memberB.getByRole('button', { name: 'Remove environment Staging' }).click();
      const list = new URL(memberB.url());
      expect(list.searchParams.has('environment')).toBe(false);
      await memberB.reload();
      await expect(search).toHaveValue('Parcel dispatch');
      await expect(memberB.getByRole('combobox', { name: 'Status', exact: true })).toHaveValue(
        'open',
      );
      await memberB.getByRole('link', { name: title }).click();
      await expect(memberB).toHaveURL(path + list.search);
      await expect(memberB.getByText(description, { exact: true })).toBeVisible();
      await memberB.getByRole('link', { name: 'Back to incidents' }).click();
      await expect(memberB).toHaveURL(list.href);
      await expect(memberB.getByRole('link', { name: title })).toBeVisible();
    });

    await test.step('Member A claims ownership while Member B and Admin see policy-appropriate actions', async () => {
      await memberA.getByRole('button', { name: 'Claim incident' }).click();
      await feedback(memberA, 'Incident assigned to you.');
      await expect(memberA.getByRole('button', { name: 'Release assignment' })).toBeVisible();
      await memberB.getByRole('link', { name: title }).click();
      await admin.getByRole('link', { name: title }).click();
      const assignment = memberB
        .locator('dl div')
        .filter({ has: memberB.getByRole('term').filter({ hasText: /^Assignee$/ }) })
        .getByRole('definition');
      await expect(assignment).toHaveText(opsTrack.member.displayName);
      await expect(memberB.getByRole('button', { name: 'Release assignment' })).toHaveCount(0);
      await expect(memberB.getByRole('button', { name: 'Claim incident' })).toHaveCount(0);
      await expect(admin.getByRole('button', { name: 'Release assignment' })).toBeVisible();
      await expect(admin.getByRole('button', { name: 'Claim incident' })).toHaveCount(0);
      const fresh = await memberB.request.get(endpoint);
      expect((await readDetail(fresh)).assignee).toMatchObject({ id: sessions.a.user.id });
      const denied = await memberB.request.post(`${endpoint}/assignment`, {
        headers: { ...sessions.b.headers, 'If-Match': fresh.headers().etag! },
        data: { action: 'release' },
      });
      expect(denied.status()).toBe(403);
      expect(apiErrorSchema.parse(await denied.json()).error.code).toBe('FORBIDDEN');
    });

    await test.step('Two same-version edits compete and only one commits before explicit review', async () => {
      const before = await readStored();
      expect(before.version).toBe(2);
      expect(before.assigneeId).toBe(sessions.a.user.id);
      const compareVersions = await Promise.all(
        [memberA, memberB].map(async (page) => {
          const read = responseFor(page, endpoint);
          await page.reload();
          const response = await read;
          expect((await readDetail(response)).version).toBe(before.version);
          return response.headers().etag;
        }),
      );
      expect(compareVersions).toEqual(Array(2).fill(`"incident:${reported.id}:v2"`));
      await competeForEdit(
        endpoint,
        before,
        [
          {
            page: memberA,
            userId: sessions.a.user.id,
            draft: 'Dispatch retries saturated the queue after the regional rules rollout.',
          },
          {
            page: memberB,
            userId: sessions.b.user.id,
            draft: 'Dispatch stalled in two regions with the same retry signature.',
          },
        ],
        readStored,
      );
    });

    const closed =
      await test.step('Both responders take the incident through investigation, recurrence, resolution and closure', async () => {
        await admin.getByRole('link', { name: 'Dashboard' }).click();
        const updateDashboard = async (incident: IncidentDetail | null) => {
          await admin.getByRole('button', { name: 'Refresh dashboard' }).click();
          await expectDashboard(admin, incident);
        };
        const transition = async (page: Page, action: string, message: string, notes?: string) => {
          const pending = responseFor(page, `${endpoint}/transitions`, 'POST');
          await page.getByRole('button', { name: action }).click();
          if (action !== 'Start investigation') {
            const dialog = page.getByRole('dialog', { name: action });
            const confirm = dialog.getByRole('button', { name: action });
            if (notes) {
              await confirm.click();
              const field = dialog.getByLabel('Resolution notes');
              await expect(field).toHaveAttribute('aria-invalid', 'true');
              await field.fill(notes);
            }
            await confirm.click();
          }
          const incident = await readDetail(await pending);
          await feedback(page, message);
          expect(incident.assignee?.id).toBe(sessions.a.user.id);
          return incident;
        };

        await memberA.reload();
        await expect(memberA.getByLabel('Incident status and severity')).toContainText('Open');
        await expect(memberA.getByRole('button', { name: 'Close incident' })).toHaveCount(0);
        const investigating = await transition(
          memberA,
          'Start investigation',
          'Investigation started.',
        );
        expect(investigating.status).toBe('investigating');
        await expect(memberA.getByRole('button', { name: 'Start investigation' })).toHaveCount(0);
        await memberB.reload();
        await expect(memberB.getByLabel('Incident status and severity')).toContainText(
          'Investigating',
        );
        const resolved = await transition(
          memberB,
          'Resolve incident',
          'Incident resolved.',
          firstNotes,
        );
        expect(resolved.resolution).toMatchObject({
          notes: firstNotes,
          resolvedBy: { id: sessions.b.user.id },
        });
        await updateDashboard(resolved);

        await memberA.reload();
        const reopened = await transition(
          memberA,
          'Reopen incident',
          'Incident reopened for investigation.',
        );
        expect(reopened).toMatchObject({
          status: 'investigating',
          resolution: null,
          resolvedAt: null,
          previousResolution: resolved.resolution,
        });
        await expect(
          memberA.getByRole('region', { name: 'Resolution', exact: true }),
        ).toContainText('No current resolution.');
        await expect(
          memberA.getByRole('region', { name: 'Latest previous resolution' }),
        ).toContainText(opsTrack.secondMember.displayName);
        await updateDashboard(reopened);

        await memberB.reload();
        const resolvedAgain = await transition(
          memberB,
          'Resolve incident',
          'Incident resolved.',
          secondNotes,
        );
        expect(resolvedAgain.resolution).toMatchObject({
          notes: secondNotes,
          resolvedBy: { id: sessions.b.user.id },
        });
        await updateDashboard(resolvedAgain);
        const closed = await transition(memberB, 'Close incident', 'Incident closed.');
        expect(closed).toMatchObject({
          status: 'closed',
          resolution: resolvedAgain.resolution,
          previousResolution: resolved.resolution,
        });
        expect(closed.closedAt).toBeTruthy();
        await updateDashboard(closed);

        const reload = responseFor(memberB, endpoint);
        await memberB.reload();
        expect(await readDetail(await reload)).toEqual(closed);
        await expect(memberB.getByLabel('Incident status and severity')).toContainText('Closed');
        await expect(memberB.getByRole('group', { name: 'Incident actions' })).toHaveCount(0);
        await expect(
          memberB.getByRole('region', { name: 'Resolution', exact: true }),
        ).toContainText(secondNotes);
        const previous = memberB.getByRole('region', { name: 'Latest previous resolution' });
        await expect(previous).toContainText(firstNotes);
        await expect(previous).toContainText(opsTrack.secondMember.displayName);
        const events = memberB
          .getByRole('region', { name: 'Activity timeline' })
          .getByRole('listitem');
        await expect(events).toHaveCount(9);
        expect(
          await events.evaluateAll((items) =>
            items.map((item) => item.querySelector('time')?.dateTime),
          ),
        ).toEqual(closed.timeline.map(({ at }) => at).reverse());
        expect(closed.timeline.map(({ version, type }) => [version, type])).toEqual([
          [1, 'created'],
          [2, 'assignment_changed'],
          [3, 'edited'],
          [4, 'edited'],
          [5, 'status_changed'],
          [6, 'status_changed'],
          [7, 'status_changed'],
          [8, 'status_changed'],
          [9, 'status_changed'],
        ]);
        const transitions = closed.timeline.filter((event) => event.type === 'status_changed');
        expect(transitions.map(({ actor, detail }) => [actor.id, detail.from, detail.to])).toEqual([
          [sessions.a.user.id, 'open', 'investigating'],
          [sessions.b.user.id, 'investigating', 'resolved'],
          [sessions.a.user.id, 'resolved', 'investigating'],
          [sessions.b.user.id, 'investigating', 'resolved'],
          [sessions.b.user.id, 'resolved', 'closed'],
        ]);
        const blocked = await memberB.request.patch(endpoint, {
          headers: { ...sessions.b.headers, 'If-Match': `"incident:${reported.id}:v9"` },
          data: { title: 'Closed incident attempted edit' },
        });
        expect(blocked.status()).toBe(409);
        expect(apiErrorSchema.parse(await blocked.json()).error.code).toBe('INCIDENT_CLOSED');
        return closed;
      });

    await test.step('Admin cancels once, then removes the report without destroying its audit history', async () => {
      await admin.getByRole('link', { name: title }).click();
      await expect(admin.getByRole('group', { name: 'Incident actions' })).toHaveCount(0);
      const remove = admin
        .getByRole('group', { name: 'Administration' })
        .getByRole('button', { name: 'Remove incident' });
      const before = await readStored();
      expect(before).toMatchObject({
        version: closed.version,
        status: 'closed',
        deletedAt: null,
        deletedBy: null,
      });
      expect(before.assigneeId).toBe(sessions.a.user.id);
      expect(before.closedAt).toBe(closed.closedAt);
      expect(before.resolution).toEqual({
        notes: secondNotes,
        resolvedAt: closed.resolution?.resolvedAt,
        resolvedBy: sessions.b.user.id,
      });
      expect(before.previousResolution).toEqual({
        notes: firstNotes,
        resolvedAt: closed.previousResolution?.resolvedAt,
        resolvedBy: sessions.b.user.id,
      });
      await remove.click();
      const dialog = admin.getByRole('dialog', { name: 'Remove incident' });
      await expect(dialog).toContainText(title);
      await expect(dialog).toContainText('The record is retained in storage.');
      await dialog.getByRole('button', { name: 'Cancel' }).click();
      await expect(dialog).toBeHidden();
      expect(await readStored()).toEqual(before);
      await remove.click();
      const pending = responseFor(admin, endpoint, 'DELETE');
      await dialog.getByRole('button', { name: 'Remove incident' }).click();
      expect((await pending).status()).toBe(204);
      await feedback(admin, 'Incident removed from operational lists.');
      for (const member of [memberA, memberB]) {
        await member.getByRole('link', { name: 'Incidents', exact: true }).click();
        await expect(member.getByRole('heading', { name: 'No incidents yet' })).toBeVisible();
        await expect(member.getByRole('link', { name: title })).toHaveCount(0);
        const missing = responseFor(member, endpoint);
        await member.goto(path);
        expect((await missing).status()).toBe(404);
        await expect(
          member.getByRole('heading', { name: 'This incident is unavailable' }),
        ).toBeVisible();
        await member.getByRole('link', { name: 'Dashboard' }).click();
        await expectDashboard(member, null);
      }
      const deleted = await readStored();
      expect(deleted.deletedBy).toBe(sessions.adminSession.user.id);
      expect(deleted.deletedAt).toMatch(/T.*Z$/);
      expect(deleted).toEqual({
        ...before,
        deletedAt: deleted.updatedAt,
        deletedBy: deleted.deletedBy,
        updatedAt: deleted.updatedAt,
        version: before.version + 1,
        timeline: [
          ...before.timeline,
          {
            type: 'soft_deleted',
            version: before.version + 1,
            at: deleted.updatedAt,
            actorId: deleted.deletedBy,
            detail: {},
          },
        ],
      });
      expect((await opsTrack.inspect('incidents', reported.id)).count).toBe(1);
    });

    await test.step('Each logout revokes only its own session and the visitor stays anonymous', async () => {
      const logout = async (page: Page, cookie: string) => {
        const pending = responseFor(page, '/api/v1/auth/logout', 'POST');
        await page.getByRole('button', { name: 'Sign out' }).click();
        expect((await pending).status()).toBe(204);
        await expect(page.getByRole('heading', { name: 'Sign in' })).toBeVisible();
        expect((await page.request.get('/api/v1/incidents')).status()).toBe(401);
        expect(
          (await page.request.get('/api/v1/incidents', { headers: { Cookie: cookie } })).status(),
        ).toBe(401);
      };
      await logout(memberA, sessions.a.cookie);
      await memberA.goto(path);
      await expect(memberA.getByRole('heading', { name: 'Sign in' })).toBeVisible();
      for (const [page, user] of [
        [memberB, sessions.b.user],
        [admin, sessions.adminSession.user],
      ] as const) {
        await page.reload();
        await expect(
          page.getByRole('complementary').getByText(user.displayName, { exact: true }),
        ).toBeVisible();
        expect((await page.request.get('/api/v1/incidents')).status()).toBe(200);
      }
      await logout(memberB, sessions.b.cookie);
      expect((await admin.request.get('/api/v1/incidents')).status()).toBe(200);
      await logout(admin, sessions.adminSession.cookie);
      await expect(visitor.getByRole('heading', { name: 'Sign in' })).toBeVisible();
      expect((await visitor.request.get(endpoint)).status()).toBe(401);
      expect(await visitor.context().cookies()).toHaveLength(0);
    });
  } finally {
    await Promise.all(contexts.map((context) => context.close()));
  }
});

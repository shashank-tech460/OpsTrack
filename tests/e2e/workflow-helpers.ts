import {
  apiSuccessSchema,
  authContextSchema,
  incidentDetailSchema,
  serviceSchema,
} from '@opstrack/contracts';
import type { IncidentCreateBody } from '@opstrack/contracts';
import { expect } from '@playwright/test';
import type { APIRequestContext, Page } from '@playwright/test';

type Credentials = { email: string; password: string };

export function dashboardMetric(page: Page, label: string) {
  return page
    .getByRole('region', { name: 'Incident summary' })
    .locator('div')
    .filter({ has: page.getByRole('term').filter({ hasText: label }) })
    .getByRole('definition')
    .first();
}

export async function signIn(page: Page, account: Credentials) {
  await page.getByLabel('Email address').fill(account.email);
  await page.getByLabel('Password').fill(account.password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
}

export async function signInApi(request: APIRequestContext, origin: string, account: Credentials) {
  const response = await request.post('/api/v1/auth/login', {
    headers: { Origin: origin, 'X-OpsTrack-Intent': 'login' },
    data: { email: account.email, password: account.password },
  });
  expect(response.status()).toBe(200);
  const { data } = apiSuccessSchema(authContextSchema).parse(await response.json());
  return { Origin: origin, 'X-CSRF-Token': data.csrfToken };
}

export async function seedService(
  request: APIRequestContext,
  headers: Record<string, string>,
  name: string,
) {
  const response = await request.post('/api/v1/services', { headers, data: { name } });
  expect(response.status()).toBe(201);
  return apiSuccessSchema(serviceSchema).parse(await response.json()).data;
}

export async function seedIncident(
  request: APIRequestContext,
  headers: Record<string, string>,
  input: Pick<IncidentCreateBody, 'serviceId' | 'title'> & Partial<IncidentCreateBody>,
) {
  const response = await request.post('/api/v1/incidents', {
    headers,
    data: {
      description: 'Synthetic browser fixture',
      severity: 'SEV2',
      environment: 'production',
      ...input,
    },
  });
  expect(response.status()).toBe(201);
  return {
    incident: apiSuccessSchema(incidentDetailSchema).parse(await response.json()).data,
    etag: response.headers().etag ?? '',
  };
}

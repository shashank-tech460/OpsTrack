import { randomBytes } from 'node:crypto';
import { expect, it } from 'vitest';
import { hashPassword, verifyPassword } from '../src/password.js';

it('uses the chosen Argon2id work parameters and verifies only the correct password', async () => {
  const candidate = randomBytes(24).toString('base64url');
  const first = await hashPassword(candidate);
  const second = await hashPassword(candidate);
  expect(first.startsWith('$argon2id$v=19$m=19456,t=2,p=1$')).toBe(true);
  expect(first.split('$')[4] !== second.split('$')[4]).toBe(true);
  await expect(verifyPassword(first, candidate)).resolves.toBe(true);
  await expect(verifyPassword(first, candidate + 'incorrect')).resolves.toBe(false);
});

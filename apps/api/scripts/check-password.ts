import { randomBytes } from 'node:crypto';
import { performance } from 'node:perf_hooks';
import { hashPassword, verifyPassword } from '../src/password.js';

const password = randomBytes(24).toString('base64url');
const start = performance.now();
const first = await hashPassword(password);
const second = await hashPassword(password);
const meanHashMs = Math.round((performance.now() - start) / 2);

const parametersMatch = [first, second].every((hash) =>
  hash.startsWith('$argon2id$v=19$m=19456,t=2,p=1$'),
);
const acceptsCorrect = await verifyPassword(first, password);
const rejectsIncorrect = !(await verifyPassword(first, password + 'x'));
const distinctSalts = first.split('$')[4] !== second.split('$')[4];

console.log(
  JSON.stringify({
    algorithm: 'Argon2id',
    parametersMatch,
    acceptsCorrect,
    rejectsIncorrect,
    distinctSalts,
    meanHashMs,
  }),
);
if (!(parametersMatch && acceptsCorrect && rejectsIncorrect && distinctSalts)) process.exitCode = 1;

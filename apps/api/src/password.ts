import argon2 from 'argon2';

const options = {
  type: argon2.argon2id,
  memoryCost: 19 * 1024,
  timeCost: 2,
  parallelism: 1,
};

export function hashPassword(password: string): Promise<string> {
  return argon2.hash(password, options);
}

export function verifyPassword(encodedHash: string, password: string): Promise<boolean> {
  if (!encodedHash.startsWith('$argon2id$')) {
    return Promise.reject(new Error('Unsupported password hash format.'));
  }
  return argon2.verify(encodedHash, password);
}

import { randomBytes } from 'node:crypto';
import { isTestDatabaseName, isTestMongoUri } from '../src/config.js';
import { connectDatabase } from '../src/database.js';

export function requireTestUri(uri: string | undefined): string {
  if (!uri || !isTestMongoUri(uri)) {
    throw new Error('Set MONGODB_TEST_URI to a database-free loopback MongoDB URI.');
  }
  return uri;
}

export function assertTestDatabase(expected: string, actual: string): void {
  if (!isTestDatabaseName(expected) || expected !== actual) {
    throw new Error('The database does not match the namespace allocated to this test run.');
  }
}

export async function openTestDatabase(uri: string | undefined) {
  const MONGODB_URI = requireTestUri(uri);
  const name = 'opstrack_test_' + randomBytes(12).toString('hex');
  const connection = await connectDatabase({ MONGODB_URI, MONGODB_DB_NAME: name });

  try {
    assertTestDatabase(name, connection.name);
  } catch (error) {
    await connection.close();
    throw error;
  }

  return {
    connection,
    name,
    async cleanup() {
      try {
        assertTestDatabase(name, connection.name);
        await connection.dropDatabase();
      } finally {
        await connection.close();
      }
    },
  };
}

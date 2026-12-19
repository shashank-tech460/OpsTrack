import mongoose from 'mongoose';
import type { Connection } from 'mongoose';
import type { AppConfig } from './config.js';

export async function connectDatabase(
  config: Pick<AppConfig, 'MONGODB_URI' | 'MONGODB_DB_NAME'>,
): Promise<Connection> {
  const connection = mongoose.createConnection(config.MONGODB_URI, {
    dbName: config.MONGODB_DB_NAME,
    bufferCommands: false,
    connectTimeoutMS: 2000,
    serverSelectionTimeoutMS: 2000,
    socketTimeoutMS: 5000,
    waitQueueTimeoutMS: 2000,
    maxPoolSize: 10,
  });

  try {
    return await connection.asPromise();
  } catch (error) {
    await connection.close().catch(() => undefined);
    throw error;
  }
}

export async function isDatabaseReady(connection: Connection): Promise<boolean> {
  if (connection.readyState !== mongoose.STATES.connected || !connection.db) return false;

  try {
    await connection.db.command({ ping: 1 }, { timeoutMS: 2000 });
    return true;
  } catch {
    return false;
  }
}

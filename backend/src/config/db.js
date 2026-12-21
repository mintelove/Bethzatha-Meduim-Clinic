import mongoose from 'mongoose';

mongoose.set('strictQuery', true);

let listenersRegistered = false;

const registerListeners = () => {
  if (listenersRegistered) return;
  listenersRegistered = true;

  mongoose.connection.on('error', (err) => {
    console.error('[DB] Connection error:', err.message);
  });

  mongoose.connection.on('disconnected', () => {
    if (process.env.NODE_ENV !== 'test') {
      console.warn('[DB] MongoDB connection disconnected.');
    }
  });

  mongoose.connection.on('reconnected', () => {
    console.log('[DB] MongoDB connection reconnected.');
  });
};

export const connectDatabase = async (uri, dbName = undefined) => {
  if (!uri) {
    throw new Error('MongoDB connection URI is not configured.');
  }

  registerListeners();

  const options = {
    serverSelectionTimeoutMS: 10000,
    socketTimeoutMS: 45000,
  };
  if (dbName) {
    options.dbName = dbName;
  }

  await mongoose.connect(uri, options);
  return mongoose.connection;
};

export const disconnectDatabase = async () => {
  if (mongoose.connection.readyState !== 0) {
    await mongoose.disconnect();
  }
};

export const pingDatabase = async () => {
  if (mongoose.connection.readyState !== 1 || !mongoose.connection.db) {
    return false;
  }
  try {
    const result = await mongoose.connection.db.admin().command({ ping: 1 });
    return result?.ok === 1;
  } catch {
    return false;
  }
};

export const getDatabaseStatus = async () => {
  const states = {
    0: 'disconnected',
    1: 'connected',
    2: 'connecting',
    3: 'disconnecting',
  };
  const state = mongoose.connection.readyState;
  const pingOk = state === 1 ? await pingDatabase() : false;

  return {
    state: states[state] || 'unknown',
    connected: state === 1 && pingOk,
    pingOk,
    databaseName: state === 1 && pingOk ? mongoose.connection.name : null,
  };
};

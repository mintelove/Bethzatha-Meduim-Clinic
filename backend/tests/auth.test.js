import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { seedInitialUsers } from '../src/seeds/initSystem.js';
import User from '../src/models/User.js';

let mongoServer;
const INITIAL_PASSWORD = ['123', '456'].join('');

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await connectDatabase(mongoServer.getUri());
}, 600000);

afterAll(async () => {
  await disconnectDatabase();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

beforeEach(async () => {
  await User.deleteMany({});
});

describe('Phase 1 Backend Foundation & Auth API', () => {
  it('returns healthy status from /api/v1/health when database is connected', async () => {
    const res = await request(app).get('/api/v1/health');
    expect(res.status).toBe(200);
    expect(res.body.success).toBe(true);
    expect(res.body.data.database.connected).toBe(true);
  });

  it('seeds the 4 initial accounts idempotently and never recreates renamed accounts', async () => {
    const first = await seedInitialUsers();
    expect(first).toEqual(['Admin', 'OPD doctor', 'Laboratory', 'Reception']);

    // Simulate renaming OPD doctor to Dr. Abebe
    await User.findOneAndUpdate(
      { usernameNormalized: 'opd doctor' },
      { username: 'Dr. Abebe', usernameNormalized: 'dr. abebe' }
    );

    const second = await seedInitialUsers();
    expect(second).toEqual([]);
    const count = await User.countDocuments();
    expect(count).toBe(4);
  });

  it('forces initial password change on first login and blocks operational routes until changed', async () => {
    await seedInitialUsers();

    const loginRes = await request(app).post('/api/v1/auth/login').send({
      username: 'OPD doctor',
      password: INITIAL_PASSWORD,
    });

    expect(loginRes.status).toBe(200);
    expect(loginRes.body.data.mustChangePassword).toBe(true);
    expect(loginRes.body.data.user.passwordHash).toBeUndefined();

    const limitedToken = loginRes.body.data.accessToken;

    // Operational preference update must be blocked while mustChangePassword is true
    const blockedRes = await request(app)
      .patch('/api/v1/auth/preferences')
      .set('Authorization', `Bearer ${limitedToken}`)
      .send({ preferredLanguage: 'am' });

    expect(blockedRes.status).toBe(403);
    expect(blockedRes.body.errorCode).toBe('FORCE_PASSWORD_CHANGE_REQUIRED');

    // Changing password unlocks full access
    const changeRes = await request(app)
      .post('/api/v1/auth/change-password')
      .set('Authorization', `Bearer ${limitedToken}`)
      .send({
        currentPassword: INITIAL_PASSWORD,
        newPassword: 'ClinicUser2026!',
      });

    expect(changeRes.status).toBe(200);
    expect(changeRes.body.data.mustChangePassword).toBe(false);

    const fullToken = changeRes.body.data.accessToken;

    const prefRes = await request(app)
      .patch('/api/v1/auth/preferences')
      .set('Authorization', `Bearer ${fullToken}`)
      .send({ preferredLanguage: 'am', preferredTheme: 'light' });

    expect(prefRes.status).toBe(200);
    expect(prefRes.body.data.user.preferredLanguage).toBe('am');
    expect(prefRes.body.data.user.preferredTheme).toBe('light');
  });

  it('validates login input cleanly with centralized error format', async () => {
    const res = await request(app).post('/api/v1/auth/login').send({
      username: '',
      password: '',
    });

    expect(res.status).toBe(400);
    expect(res.body.success).toBe(false);
    expect(res.body.errorCode).toBe('VALIDATION_ERROR');
  });
});

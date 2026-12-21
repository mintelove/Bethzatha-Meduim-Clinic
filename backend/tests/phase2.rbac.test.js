import { describe, it, expect, beforeAll, afterAll, beforeEach } from 'vitest';
import request from 'supertest';
import { MongoMemoryServer } from 'mongodb-memory-server';
import app from '../src/app.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { seedInitialUsers } from '../src/seeds/initSystem.js';
import User from '../src/models/User.js';
import AuditLog from '../src/models/AuditLog.js';

let mongoServer;
const INIT_PWD = ['123', '456'].join('');

const loginAndCompletePasswordChange = async (username, newPassword) => {
  const loginRes = await request(app)
    .post('/api/v1/auth/login')
    .send({ username, password: INIT_PWD });
  const tempToken = loginRes.body.data.accessToken;

  const changeRes = await request(app)
    .post('/api/v1/auth/change-password')
    .set('Authorization', `Bearer ${tempToken}`)
    .send({ currentPassword: INIT_PWD, newPassword });

  return {
    token: changeRes.body.data.accessToken,
    user: changeRes.body.data.user,
  };
};

beforeAll(async () => {
  mongoServer = await MongoMemoryServer.create();
  await connectDatabase(mongoServer.getUri());
}, 120000);

afterAll(async () => {
  await disconnectDatabase();
  if (mongoServer) {
    await mongoServer.stop();
  }
});

beforeEach(async () => {
  await Promise.all([User.deleteMany({}), AuditLog.deleteMany({})]);
  await seedInitialUsers();
});

describe('Phase 2 RBAC, User Management, Username Renaming, Password Reset & Audit Logs', () => {
  it('enforces backend RBAC blocking OPD Doctor, Laboratory, and Receptionist from Admin routes', async () => {
    const doctor = await loginAndCompletePasswordChange('OPD doctor', 'DoctorPass2026');
    const lab = await loginAndCompletePasswordChange('Laboratory', 'LabPass2026');
    const reception = await loginAndCompletePasswordChange('Reception', 'ReceptionPass2026');

    for (const actor of [doctor, lab, reception]) {
      const usersRes = await request(app)
        .get('/api/v1/users')
        .set('Authorization', `Bearer ${actor.token}`);
      expect(usersRes.status).toBe(403);
      expect(usersRes.body.errorCode).toBe('FORBIDDEN_ROLE');

      const auditRes = await request(app)
        .get('/api/v1/audit-logs')
        .set('Authorization', `Bearer ${actor.token}`);
      expect(auditRes.status).toBe(403);
      expect(auditRes.body.errorCode).toBe('FORBIDDEN_ROLE');

      // Cannot escalate own role via preferences
      const prefRes = await request(app)
        .patch('/api/v1/auth/preferences')
        .set('Authorization', `Bearer ${actor.token}`)
        .send({ preferredLanguage: 'am', role: 'SYSTEM_ADMIN' });
      expect(prefRes.status).toBe(200);
      expect(prefRes.body.data.user.role).toBe(actor.user.role);
    }

    // Unauthenticated rejected
    const unauth = await request(app).get('/api/v1/users');
    expect(unauth.status).toBe(401);
  });

  it('supports user creation, duplicate prevention, username renaming preserving _id, and audit logging', async () => {
    const admin = await loginAndCompletePasswordChange('Admin', 'AdminPass2026');

    // Create new doctor
    const createRes = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        username: 'Dr. Selam',
        displayName: 'Dr. Selamawit Bekele',
        role: 'OPD_DOCTOR',
        department: 'OPD',
        initialPassword: 'TempDoctor2026',
      });

    expect(createRes.status).toBe(201);
    const createdUser = createRes.body.data.user;
    expect(createdUser.mustChangePassword).toBe(true);
    expect(createdUser.passwordHash).toBeUndefined();

    // Duplicate username rejected (case-insensitive)
    const dupRes = await request(app)
      .post('/api/v1/users')
      .set('Authorization', `Bearer ${admin.token}`)
      .send({
        username: 'dr. selam',
        displayName: 'Duplicate',
        role: 'OPD_DOCTOR',
        initialPassword: 'TempDoctor2026',
      });
    expect(dupRes.status).toBe(409);

    // Rename initial OPD doctor preserving exact _id and role
    const opdDoc = await User.findOne({ usernameNormalized: 'opd doctor' });
    const originalId = opdDoc._id.toString();

    const renameRes = await request(app)
      .patch(`/api/v1/users/${originalId}/rename`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ newUsername: 'Dr. Abebe' });

    expect(renameRes.status).toBe(200);
    expect(renameRes.body.data.user._id).toBe(originalId);
    expect(renameRes.body.data.user.username).toBe('Dr. Abebe');
    expect(renameRes.body.data.user.role).toBe('OPD_DOCTOR');

    // Audit logs recorded without secrets
    const logsRes = await request(app)
      .get('/api/v1/audit-logs?action=USER_RENAMED')
      .set('Authorization', `Bearer ${admin.token}`);

    expect(logsRes.status).toBe(200);
    expect(logsRes.body.data.logs.length).toBe(1);
    expect(logsRes.body.data.logs[0].metadata.oldUsername).toBe('OPD doctor');
    expect(logsRes.body.data.logs[0].metadata.newUsername).toBe('Dr. Abebe');
    expect(JSON.stringify(logsRes.body.data.logs)).not.toContain('TempDoctor2026');
  });

  it('protects last active Admin from deactivation/demotion and blocks inactive login', async () => {
    const admin = await loginAndCompletePasswordChange('Admin', 'AdminPass2026');

    // Self deactivation blocked
    const selfDeactivate = await request(app)
      .patch(`/api/v1/users/${admin.user._id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ isActive: false });
    expect(selfDeactivate.status).toBe(400);

    // Initial Admin cannot lose SYSTEM_ADMIN role
    const demoteRes = await request(app)
      .patch(`/api/v1/users/${admin.user._id}`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ role: 'RECEPTIONIST' });
    expect(demoteRes.status).toBe(409);

    // Deactivate Receptionist and confirm login fails + session revoked
    const reception = await loginAndCompletePasswordChange('Reception', 'Reception2026');
    const deactivateRec = await request(app)
      .patch(`/api/v1/users/${reception.user._id}/status`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ isActive: false });
    expect(deactivateRec.status).toBe(200);

    const oldTokenCheck = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${reception.token}`);
    expect(oldTokenCheck.status).toBe(403);

    const loginInactive = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'Reception', password: 'Reception2026' });
    expect(loginInactive.status).toBe(403);
    expect(loginInactive.body.errorCode).toBe('ACCOUNT_DEACTIVATED');
  });

  it('enforces Admin password reset forcing temporary password change and locks out after 5 failed logins', async () => {
    const admin = await loginAndCompletePasswordChange('Admin', 'AdminPass2026');
    const lab = await loginAndCompletePasswordChange('Laboratory', 'LabPass2026');

    // Reset Laboratory password
    const resetRes = await request(app)
      .post(`/api/v1/users/${lab.user._id}/reset-password`)
      .set('Authorization', `Bearer ${admin.token}`)
      .send({ generateTemporary: true });

    expect(resetRes.status).toBe(200);
    const tempPwd = resetRes.body.data.temporaryPassword;
    expect(tempPwd).toBeTruthy();

    // Old Lab token is immediately revoked
    const oldMe = await request(app)
      .get('/api/v1/auth/me')
      .set('Authorization', `Bearer ${lab.token}`);
    expect(oldMe.status).toBe(401);

    // Logging in with temporary password forces password change
    const tempLogin = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'Laboratory', password: tempPwd });
    expect(tempLogin.status).toBe(200);
    expect(tempLogin.body.data.mustChangePassword).toBe(true);

    // Brute force lockout after 5 failed attempts
    for (let i = 0; i < 5; i += 1) {
      await request(app)
        .post('/api/v1/auth/login')
        .send({ username: 'OPD doctor', password: 'WrongPassword1' });
    }
    const lockedRes = await request(app)
      .post('/api/v1/auth/login')
      .send({ username: 'OPD doctor', password: INIT_PWD });
    expect(lockedRes.status).toBe(423);
    expect(lockedRes.body.errorCode).toBe('ACCOUNT_TEMPORARILY_LOCKED');
  });
});

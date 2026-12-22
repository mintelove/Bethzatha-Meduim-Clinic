/**
 * Secure backend provisioning CLI for the dedicated Developer maintenance account.
 *
 * Usage (never hardcode passwords in source code or frontend bundles):
 *   DEVELOPER_USERNAME=Mintex DEVELOPER_INITIAL_PASSWORD="<secret>" node scripts/provisionDeveloper.js
 *
 * Creates or verifies the auditable DEVELOPER role account with argon2id hashing
 * and forces password change on first login (mustChangePassword: true).
 */
import argon2 from 'argon2';
import { env, validateRuntimeEnv } from '../src/config/env.js';
import { connectDatabase, disconnectDatabase } from '../src/config/db.js';
import { ROLES } from '../src/config/constants.js';
import User from '../src/models/User.js';
import AuditLog from '../src/models/AuditLog.js';

const run = async () => {
  const username = (process.env.DEVELOPER_USERNAME || 'Mintex').trim();
  const initialPassword = process.env.DEVELOPER_INITIAL_PASSWORD || '';

  if (!initialPassword || initialPassword.length < 8) {
    console.error(
      '[ProvisionDeveloper] Set DEVELOPER_INITIAL_PASSWORD (min 8 chars) in the environment before running.'
    );
    process.exit(1);
  }

  validateRuntimeEnv();
  await connectDatabase(env.mongodbUri, env.dbName);

  try {
    const normalized = username.toLowerCase();
    const existing = await User.findOne({
      $or: [{ usernameNormalized: normalized }, { role: ROLES.DEVELOPER }],
    });

    if (existing) {
      console.log(
        `[ProvisionDeveloper] Developer account already exists (username="${existing.username}", role="${existing.role}", isActive=${existing.isActive}). No changes made.`
      );
      return;
    }

    const passwordHash = await argon2.hash(initialPassword, { type: argon2.argon2id });
    const devUser = await User.create({
      username,
      usernameNormalized: normalized,
      displayName: 'System Developer (Maintenance)',
      passwordHash,
      role: ROLES.DEVELOPER,
      department: 'System Maintenance',
      isActive: true,
      mustChangePassword: true,
      isInitialAccount: false,
      preferredLanguage: 'en',
      preferredTheme: 'dark',
    });

    await AuditLog.create({
      actorId: null,
      actorUsernameSnapshot: 'PROVISION_CLI',
      actorRole: 'SYSTEM',
      action: 'DEVELOPER_ACCOUNT_PROVISIONED',
      entityType: 'User',
      entityId: String(devUser._id),
      targetUserId: devUser._id,
      status: 'SUCCESS',
      metadata: {
        username: devUser.username,
        role: devUser.role,
        mustChangePassword: true,
      },
    });

    console.log(
      `[ProvisionDeveloper] Created auditable DEVELOPER account "${devUser.username}" (id=${devUser._id}, mustChangePassword=true).`
    );
  } finally {
    await disconnectDatabase();
  }
};

run().catch((err) => {
  console.error('[ProvisionDeveloper] Failed:', err.message);
  process.exit(1);
});

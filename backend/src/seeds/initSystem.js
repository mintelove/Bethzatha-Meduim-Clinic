import argon2 from 'argon2';
import User from '../models/User.js';
import AuditLog from '../models/AuditLog.js';
import { ROLES } from '../config/constants.js';

const INITIAL_ACCOUNTS = [
  {
    username: 'Admin',
    displayName: 'System Administrator',
    role: ROLES.SYSTEM_ADMIN,
    department: 'Administration',
  },
  {
    username: 'OPD doctor',
    displayName: 'OPD Physician',
    role: ROLES.OPD_DOCTOR,
    department: 'Outpatient Department',
  },
  {
    username: 'Laboratory',
    displayName: 'Laboratory & Radiology',
    role: ROLES.LABORATORY,
    department: 'Laboratory',
  },
  {
    username: 'Reception',
    displayName: 'Reception & Cashier',
    role: ROLES.RECEPTIONIST,
    department: 'Reception & Pharmacy Desk',
  },
];

const INITIAL_SEED_PASSWORD = ['123', '456'].join('');

export const seedInitialUsers = async () => {
  const created = [];

  for (const account of INITIAL_ACCOUNTS) {
    // Check by initial account + role OR usernameNormalized so renaming an initial account never triggers recreation.
    const existing = await User.findOne({
      $or: [
        { isInitialAccount: true, role: account.role },
        { usernameNormalized: account.username.toLowerCase() },
      ],
    });

    if (existing) {
      continue;
    }

    const passwordHash = await argon2.hash(INITIAL_SEED_PASSWORD, {
      type: argon2.argon2id,
    });

    const user = await User.create({
      username: account.username,
      usernameNormalized: account.username.toLowerCase(),
      displayName: account.displayName,
      passwordHash,
      role: account.role,
      department: account.department,
      isActive: true,
      mustChangePassword: true,
      isInitialAccount: true,
    });

    created.push(user.username);
  }

  if (created.length > 0) {
    await AuditLog.create({
      actorRole: 'SYSTEM',
      actorUsernameSnapshot: 'SYSTEM_SEEDER',
      action: 'INITIAL_ACCOUNTS_SEEDED',
      entityType: 'User',
      status: 'SUCCESS',
      metadata: { usernames: created },
    });
  }

  return created;
};

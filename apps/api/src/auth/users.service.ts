import { Inject, Injectable } from '@nestjs/common';
import { and, eq, inArray, roles, userRoles, users, type DatabaseHandle } from '@atlas365/database';
import type { AppRole } from '@atlas365/shared-types';
import { DATABASE } from '../common/tokens.js';

export interface IdentityInput {
  authProvider: 'entra' | 'development';
  tenantId: string;
  subject: string;
  displayName: string;
  email: string | null;
  roles: AppRole[];
}

const REFRESH_MS = 5 * 60_000;

/**
 * Maps authenticated identities to local user records and keeps a snapshot of their application
 * roles (the identity provider remains the source of truth for roles).
 */
@Injectable()
export class UsersService {
  private readonly cache = new Map<string, { id: string; at: number; fingerprint: string }>();

  constructor(@Inject(DATABASE) private readonly database: DatabaseHandle) {}

  async resolve(identity: IdentityInput): Promise<string> {
    const key = `${identity.authProvider}|${identity.tenantId}|${identity.subject}`;
    const fingerprint = `${identity.displayName}|${identity.email}|${[...identity.roles].sort().join(',')}`;
    const cached = this.cache.get(key);
    if (cached && cached.fingerprint === fingerprint && Date.now() - cached.at < REFRESH_MS)
      return cached.id;

    const db = this.database.db;
    const id = await db.transaction(async (tx) => {
      const [user] = await tx
        .insert(users)
        .values({
          authProvider: identity.authProvider,
          tenantId: identity.tenantId,
          subject: identity.subject,
          displayName: identity.displayName,
          email: identity.email,
          lastLoginAt: new Date(),
        })
        .onConflictDoUpdate({
          target: [users.authProvider, users.tenantId, users.subject],
          set: {
            displayName: identity.displayName,
            email: identity.email,
            lastLoginAt: new Date(),
            updatedAt: new Date(),
          },
        })
        .returning({ id: users.id });
      const userId = user!.id;
      const roleRows = identity.roles.length
        ? await tx.select({ id: roles.id }).from(roles).where(inArray(roles.key, identity.roles))
        : [];
      await tx.delete(userRoles).where(eq(userRoles.userId, userId));
      if (roleRows.length > 0) {
        await tx.insert(userRoles).values(
          roleRows.map((r) => ({
            userId,
            roleId: r.id,
            source: identity.authProvider === 'entra' ? 'token' : 'development',
          })),
        );
      }
      return userId;
    });
    this.cache.set(key, { id, at: Date.now(), fingerprint });
    return id;
  }

  async exists(userId: string): Promise<boolean> {
    const rows = await this.database.db
      .select({ id: users.id })
      .from(users)
      .where(and(eq(users.id, userId)))
      .limit(1);
    return rows.length > 0;
  }
}

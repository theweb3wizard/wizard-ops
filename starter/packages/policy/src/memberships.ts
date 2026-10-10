import type { Role } from './roles.js';

/** Server-side membership source of truth. Never trust client/model tenant claims. */
export class MembershipStore {
  private roles = new Map<string, Role>();

  set(tenantId: string, userId: string, role: Role): void {
    this.roles.set(`${tenantId}:${userId}`, role);
  }

  remove(tenantId: string, userId: string): void {
    this.roles.delete(`${tenantId}:${userId}`);
  }

  roleOf(tenantId: string, userId: string): Role | null {
    return this.roles.get(`${tenantId}:${userId}`) ?? null;
  }
}

/** Append-only audit log. No secrets, no raw message bodies. Tenant-scoped reads. */

export type AuditOutcome = 'proposed' | 'authorized' | 'attempted' | 'confirmed' | 'failed' | 'blocked';

export interface AuditEntry {
  id: string;
  tenantId: string;
  actorType: 'agent' | 'manager' | 'system';
  actorId: string;
  action: string;
  policyVersion: string;
  approvalId?: string;
  outcome: AuditOutcome;
  sourceUpdateId?: number;
  createdAt: number;
}

function uuid(): string {
  const c = globalThis.crypto;
  if (c && 'randomUUID' in c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `audit-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}

export class AuditLog {
  private entries: AuditEntry[] = [];

  record(e: Omit<AuditEntry, 'id' | 'createdAt'> & { createdAt?: number }): AuditEntry {
    const entry: AuditEntry = { ...e, id: uuid(), createdAt: e.createdAt ?? Date.now() };
    this.entries.push(entry);
    return entry;
  }

  forTenant(tenantId: string): AuditEntry[] {
    return this.entries.filter((e) => e.tenantId === tenantId);
  }

  /** Retention purge: drops entries older than `retainMs`. Returns removed count. */
  purgeOlderThan(now: number, retainMs: number): number {
    const cutoff = now - retainMs;
    const before = this.entries.length;
    this.entries = this.entries.filter((e) => e.createdAt >= cutoff);
    return before - this.entries.length;
  }

  deleteTenant(tenantId: string): number {
    const before = this.entries.length;
    this.entries = this.entries.filter((e) => e.tenantId !== tenantId);
    return before - this.entries.length;
  }

  get all(): ReadonlyArray<AuditEntry> {
    return this.entries;
  }
}

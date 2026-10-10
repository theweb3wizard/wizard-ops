/** Usage ledger: every model call recorded. No secrets, no message bodies. */

export interface UsageRecord {
  id: string;
  tenantId: string;
  taskId: string;
  provider: string;
  model: string;
  callType: 'classification' | 'draft' | 'fallback';
  inputTokens: number;
  outputTokens: number;
  estimatedCostUsd: number;
  latencyMs: number;
  createdAt: number;
}

function uuid(): string {
  const c = globalThis.crypto;
  if (c && 'randomUUID' in c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `use-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}

export class UsageLedger {
  private rows: UsageRecord[] = [];

  record(r: Omit<UsageRecord, 'id' | 'createdAt'> & { createdAt?: number }): UsageRecord {
    const row: UsageRecord = { ...r, id: uuid(), createdAt: r.createdAt ?? Date.now() };
    this.rows.push(row);
    return row;
  }

  forTenant(tenantId: string): UsageRecord[] {
    return this.rows.filter((r) => r.tenantId === tenantId);
  }

  totalCostFor(tenantId: string): number {
    return this.forTenant(tenantId).reduce((s, r) => s + r.estimatedCostUsd, 0);
  }

  purgeOlderThan(now: number, retainMs: number): number {
    const cutoff = now - retainMs;
    const before = this.rows.length;
    this.rows = this.rows.filter((r) => r.createdAt >= cutoff);
    return before - this.rows.length;
  }

  deleteTenant(tenantId: string): number {
    const before = this.rows.length;
    this.rows = this.rows.filter((r) => r.tenantId !== tenantId);
    return before - this.rows.length;
  }
}

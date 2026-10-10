/** Spend ledger with pre-call reservation. Amounts in USD. */

export class BudgetError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'BudgetError';
  }
}

export class BudgetLedger {
  private tenantSpent = new Map<string, number>();
  private globalSpent = 0;
  private globalDay = '';

  constructor(
    private tenantMonthlyCap: number = 5,
    private globalDailyCap: number = 2
  ) {}

  private dayOf(now: number): string {
    return new Date(now).toISOString().slice(0, 10);
  }

  reserve(tenantId: string, estimateUsd: number, now = Date.now()): void {
    const day = this.dayOf(now);
    if (day !== this.globalDay) {
      this.globalDay = day;
      this.globalSpent = 0;
    }
    if (this.globalSpent + estimateUsd > this.globalDailyCap) {
      throw new BudgetError('budget_exhausted:global_daily');
    }
    const spent = this.tenantSpent.get(tenantId) ?? 0;
    if (spent + estimateUsd > this.tenantMonthlyCap) {
      throw new BudgetError('budget_exhausted:tenant_monthly');
    }
  }

  reconcile(tenantId: string, actualUsd: number, now = Date.now()): void {
    const day = this.dayOf(now);
    if (day !== this.globalDay) {
      this.globalDay = day;
      this.globalSpent = 0;
    }
    this.globalSpent += actualUsd;
    this.tenantSpent.set(tenantId, (this.tenantSpent.get(tenantId) ?? 0) + actualUsd);
  }

  spentFor(tenantId: string): number {
    return this.tenantSpent.get(tenantId) ?? 0;
  }
}

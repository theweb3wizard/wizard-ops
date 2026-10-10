/** Separate operational metrics. Never collapse into a single vanity score. */

export interface TaskMetrics {
  total: number;
  byState: Record<string, number>;
  groundingAbstains: number;
  blockedAttempts: number;
  escalations: number;
  autoRepliesSent: number;
  draftsProposed: number;
  totalCostUsd: number;
  averageLatencyMs: number;
}

export class MetricsBoard {
  private states: Record<string, number> = {};
  private groundingAbstains = 0;
  private blockedAttempts = 0;
  private escalations = 0;
  private autoRepliesSent = 0;
  private draftsProposed = 0;
  private costUsd = 0;
  private latencies: number[] = [];

  recordOutcome(o: {
    state: string;
    abstained?: boolean;
    blocked?: boolean;
    escalated?: boolean;
    autoReply?: boolean;
    draft?: boolean;
    costUsd?: number;
    latencyMs?: number;
  }): void {
    this.states[o.state] = (this.states[o.state] ?? 0) + 1;
    if (o.abstained) this.groundingAbstains += 1;
    if (o.blocked) this.blockedAttempts += 1;
    if (o.escalated) this.escalations += 1;
    if (o.autoReply) this.autoRepliesSent += 1;
    if (o.draft) this.draftsProposed += 1;
    if (o.costUsd) this.costUsd += o.costUsd;
    if (o.latencyMs !== undefined) this.latencies.push(o.latencyMs);
  }

  snapshot(total: number): TaskMetrics {
    const avg =
      this.latencies.length === 0 ? 0 : this.latencies.reduce((a, b) => a + b, 0) / this.latencies.length;
    return {
      total,
      byState: { ...this.states },
      groundingAbstains: this.groundingAbstains,
      blockedAttempts: this.blockedAttempts,
      escalations: this.escalations,
      autoRepliesSent: this.autoRepliesSent,
      draftsProposed: this.draftsProposed,
      totalCostUsd: this.costUsd,
      averageLatencyMs: avg,
    };
  }
}

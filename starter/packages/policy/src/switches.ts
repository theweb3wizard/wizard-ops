/** Kill switch + per-tenant pause. Checked immediately before every side effect. */

export class SwitchState {
  private globalKilled = false;
  private paused = new Set<string>();
  private log: Array<{ at: number; kind: string; tenantId?: string; actor?: string }> = [];

  killGlobal(actor: string, now = Date.now()): void {
    this.globalKilled = true;
    this.log.push({ at: now, kind: 'global_kill', actor });
  }

  reviveGlobal(actor: string, now = Date.now()): void {
    this.globalKilled = false;
    this.log.push({ at: now, kind: 'global_revive', actor });
  }

  pauseTenant(tenantId: string, actor: string, now = Date.now()): void {
    this.paused.add(tenantId);
    this.log.push({ at: now, kind: 'tenant_pause', tenantId, actor });
  }

  resumeTenant(tenantId: string, actor: string, now = Date.now()): void {
    this.paused.delete(tenantId);
    this.log.push({ at: now, kind: 'tenant_resume', tenantId, actor });
  }

  isGlobalKilled(): boolean {
    return this.globalKilled;
  }

  isPaused(tenantId: string): boolean {
    return this.paused.has(tenantId);
  }

  /** Throws when execution must not proceed. */
  checkExecutable(tenantId: string): void {
    if (this.globalKilled) throw new Error('blocked:global_kill');
    if (this.paused.has(tenantId)) throw new Error('blocked:tenant_paused');
  }

  audit(): ReadonlyArray<{ at: number; kind: string; tenantId?: string; actor?: string }> {
    return this.log;
  }
}

import type { PlaybookStore } from './playbook.js';

export type CorrectionReason =
  | 'wrong_fact'
  | 'missing_info'
  | 'outdated'
  | 'wrong_tone'
  | 'misread_intent'
  | 'policy_misunderstanding'
  | 'other';

export type CorrectionScope = 'once' | 'suggest_rule' | 'update_entry';

export interface Correction {
  id: string;
  tenantId: string;
  taskId: string;
  playbookVersion: number | null;
  reason: CorrectionReason;
  scope: CorrectionScope;
  note: string;
  createdAt: number;
}

export type ChangeStatus = 'proposed' | 'approved' | 'rejected' | 'rolled_back';

export interface ChangeProposal {
  id: string;
  tenantId: string;
  entryId: string | null;
  beforeJson: { title: string; content: string } | null;
  afterJson: { title: string; content: string };
  reason: string;
  status: ChangeStatus;
  proposedBy: string;
  decidedBy: string | null;
  createdAt: number;
}

function uuid(prefix: string): string {
  const c = globalThis.crypto;
  if (c && 'randomUUID' in c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}

/**
 * Correction-to-competence loop: corrections propose, managers dispose.
 * Applying an approved proposal creates a new playbook version (draft ->
 * approved); rollback restores prior content as a new version.
 */
export class CorrectionLoop {
  private corrections: Correction[] = [];
  private proposals = new Map<string, ChangeProposal>();

  recordCorrection(c: Omit<Correction, 'id' | 'createdAt'> & { createdAt?: number }): Correction {
    const rec: Correction = {
      ...c,
      note: c.note.slice(0, 2000),
      id: uuid('corr'),
      createdAt: c.createdAt ?? Date.now(),
    };
    this.corrections.push(rec);
    return rec;
  }

  correctionsFor(tenantId: string): Correction[] {
    return this.corrections.filter((c) => c.tenantId === tenantId);
  }

  propose(
    p: Omit<ChangeProposal, 'id' | 'status' | 'decidedBy' | 'createdAt'> & { createdAt?: number }
  ): ChangeProposal {
    const rec: ChangeProposal = {
      ...p,
      id: uuid('chg'),
      status: 'proposed',
      decidedBy: null,
      createdAt: p.createdAt ?? Date.now(),
    };
    this.proposals.set(rec.id, rec);
    return rec;
  }

  private scoped(tenantId: string, id: string): ChangeProposal {
    const p = this.proposals.get(id);
    if (!p || p.tenantId !== tenantId) throw new Error('proposal_not_found');
    return p;
  }

  approve(
    tenantId: string,
    id: string,
    approver: string,
    store: PlaybookStore,
    now = Date.now()
  ): ChangeProposal {
    const p = this.scoped(tenantId, id);
    if (p.status !== 'proposed') throw new Error(`proposal_not_pending:${p.status}`);
    if (p.entryId) {
      store.edit(
        tenantId,
        p.entryId,
        approver,
        { title: p.afterJson.title, content: p.afterJson.content },
        now
      );
      store.approve(tenantId, p.entryId, approver, now);
    } else {
      const created = store.create({
        tenantId,
        title: p.afterJson.title,
        content: p.afterJson.content,
        createdBy: approver,
        now,
      });
      store.approve(tenantId, created.id, approver, now);
    }
    p.status = 'approved';
    p.decidedBy = approver;
    return p;
  }

  reject(tenantId: string, id: string, approver: string): ChangeProposal {
    const p = this.scoped(tenantId, id);
    if (p.status !== 'proposed') throw new Error(`proposal_not_pending:${p.status}`);
    p.status = 'rejected';
    p.decidedBy = approver;
    return p;
  }
}

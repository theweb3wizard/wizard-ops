import { assertOfficialAnswer, validateOfficialFact, type OfficialFact } from './assurance.js';

export type EntryStatus = 'draft' | 'approved' | 'archived';

export interface PlaybookEntry {
  id: string;
  tenantId: string;
  title: string;
  content: string;
  category: string;
  source: string;
  status: EntryStatus;
  version: number;
  createdBy: string | null;
  updatedAt: number;
  officialFact?: OfficialFact;
}

export interface EntryVersion {
  version: number;
  title: string;
  content: string;
  status: EntryStatus;
  changedBy: string | null;
  changedAt: number;
  reason: string;
}

function uuid(prefix: string): string {
  const c = globalThis.crypto;
  if (c && 'randomUUID' in c && typeof c.randomUUID === 'function') return c.randomUUID();
  return `${prefix}-${Date.now()}-${Math.floor(Math.random() * 1e9)}`;
}

/**
 * Tenant-scoped versioned playbook. History is append-only; rollback creates a
 * new version restoring prior content (never rewrites history).
 */
export class PlaybookStore {
  private entries = new Map<string, PlaybookEntry>();
  private history = new Map<string, EntryVersion[]>();

  create(args: {
    tenantId: string;
    title: string;
    content: string;
    category?: string;
    source?: string;
    officialFact?: OfficialFact;
    createdBy?: string | null;
    now?: number;
  }): PlaybookEntry {
    const now = args.now ?? Date.now();
    if (!args.title.trim() || !args.content.trim()) throw new Error('invalid_entry:empty');
    if (args.content.length > 8000) throw new Error('invalid_entry:too_long');
    const officialFact =
      args.category === 'official' || args.officialFact ? validateOfficialFact(args.officialFact) : undefined;
    if (officialFact) {
      assertOfficialAnswer(args.content, officialFact);
      if (
        [...this.entries.values()].some(
          (e) =>
            e.tenantId === args.tenantId &&
            e.officialFact?.topic === officialFact.topic &&
            e.officialFact.revision === officialFact.revision
        )
      )
        throw new Error('duplicate_official_revision');
    }
    const entry: PlaybookEntry = {
      id: uuid('kb'),
      tenantId: args.tenantId,
      title: args.title.slice(0, 200),
      content: args.content.slice(0, 8000),
      category: officialFact ? 'official' : (args.category ?? 'general').slice(0, 64),
      ...(officialFact ? { officialFact } : {}),
      source: officialFact ? officialFact.sourceUrl : (args.source ?? 'manager').slice(0, 200),
      status: 'draft',
      version: 1,
      createdBy: args.createdBy ?? null,
      updatedAt: now,
    };
    this.entries.set(entry.id, entry);
    this.history.set(entry.id, [
      {
        version: 1,
        title: entry.title,
        content: entry.content,
        status: 'draft',
        changedBy: entry.createdBy,
        changedAt: now,
        reason: 'created',
      },
    ]);
    return entry;
  }

  private scoped(tenantId: string, id: string): PlaybookEntry {
    const e = this.entries.get(id);
    if (!e || e.tenantId !== tenantId) throw new Error('entry_not_found');
    return e;
  }

  approve(tenantId: string, id: string, approver: string, now = Date.now()): PlaybookEntry {
    const e = this.scoped(tenantId, id);
    if (e.status === 'archived') throw new Error('entry_archived');
    if (e.officialFact) {
      assertOfficialAnswer(e.content, e.officialFact);
      if (now >= e.officialFact.expiresAt) throw new Error('official_fact_expired');
    }
    e.status = 'approved';
    e.updatedAt = now;
    this.history.get(id)?.push({
      version: e.version,
      title: e.title,
      content: e.content,
      status: 'approved',
      changedBy: approver,
      changedAt: now,
      reason: 'approved',
    });
    return e;
  }

  /** Edit creates a new version and returns the entry to draft for re-approval. */
  edit(
    tenantId: string,
    id: string,
    editor: string,
    patch: { title?: string; content?: string },
    now = Date.now()
  ): PlaybookEntry {
    const e = this.scoped(tenantId, id);
    if (e.status === 'archived') throw new Error('entry_archived');
    if (e.officialFact) throw new Error('official_fact_immutable');
    if (patch.title !== undefined) e.title = patch.title.slice(0, 200);
    if (patch.content !== undefined) {
      if (!patch.content.trim()) throw new Error('invalid_entry:empty');
      e.content = patch.content.slice(0, 8000);
    }
    e.version += 1;
    e.status = 'draft';
    e.updatedAt = now;
    this.history.get(id)?.push({
      version: e.version,
      title: e.title,
      content: e.content,
      status: 'draft',
      changedBy: editor,
      changedAt: now,
      reason: 'edited',
    });
    return e;
  }

  archive(tenantId: string, id: string, actor: string, now = Date.now()): PlaybookEntry {
    const e = this.scoped(tenantId, id);
    e.status = 'archived';
    e.updatedAt = now;
    this.history.get(id)?.push({
      version: e.version,
      title: e.title,
      content: e.content,
      status: 'archived',
      changedBy: actor,
      changedAt: now,
      reason: 'archived',
    });
    return e;
  }

  /** Rollback restores a prior version's content as a NEW version (draft, needs approval). */
  rollback(tenantId: string, id: string, actor: string, toVersion: number, now = Date.now()): PlaybookEntry {
    const e = this.scoped(tenantId, id);
    if (e.officialFact) throw new Error('official_fact_immutable');
    const hist = this.history.get(id) ?? [];
    const target = [...hist].reverse().find((v) => v.version === toVersion);
    if (!target) throw new Error('version_not_found');
    e.title = target.title;
    e.content = target.content;
    e.version += 1;
    e.status = 'draft';
    e.updatedAt = now;
    hist.push({
      version: e.version,
      title: e.title,
      content: e.content,
      status: 'draft',
      changedBy: actor,
      changedAt: now,
      reason: `rollback_to_v${toVersion}`,
    });
    return e;
  }

  get(tenantId: string, id: string): PlaybookEntry | null {
    const e = this.entries.get(id);
    if (!e || e.tenantId !== tenantId) return null;
    return e;
  }

  allForTenant(tenantId: string): PlaybookEntry[] {
    return [...this.entries.values()].filter((e) => e.tenantId === tenantId);
  }

  approvedForTenant(tenantId: string): PlaybookEntry[] {
    return [...this.entries.values()].filter((e) => e.tenantId === tenantId && e.status === 'approved');
  }

  versionsFor(tenantId: string, id: string): EntryVersion[] {
    const e = this.entries.get(id);
    if (!e || e.tenantId !== tenantId) throw new Error('entry_not_found');
    return [...(this.history.get(id) ?? [])];
  }

  deleteTenant(tenantId: string): number {
    let n = 0;
    for (const [id, e] of this.entries) {
      if (e.tenantId === tenantId) {
        this.entries.delete(id);
        this.history.delete(id);
        n += 1;
      }
    }
    return n;
  }
}

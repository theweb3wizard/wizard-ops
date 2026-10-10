import { createContext, useContext, useMemo, useState, type ReactNode } from 'react';

/**
 * Browser-session-only records for workflows the backend does not expose yet
 * (correction editor, issue reports, knowledge-gap resolutions, playbook
 * proposals). Always rendered with a "kept in this browser session only"
 * label — never presented as server state.
 */

export interface CorrectionRecord {
  id: string;
  createdAt: number;
  taskId: string;
  original: string;
  corrected: string;
  reason: string;
  scope: 'once' | 'suggest_rule' | 'update_entry';
  note: string;
}

export interface IssueReport {
  id: string;
  createdAt: number;
  taskId: string;
  summary: string;
}

export interface GapResolution {
  taskId: string;
  createdAt: number;
  action: 'answered' | 'linked' | 'not_answerable' | 'dismissed';
  detail: string;
}

interface LocalCtx {
  corrections: CorrectionRecord[];
  addCorrection: (c: Omit<CorrectionRecord, 'id' | 'createdAt'>) => void;
  issues: IssueReport[];
  addIssue: (c: Omit<IssueReport, 'id' | 'createdAt'>) => void;
  gaps: GapResolution[];
  resolveGap: (g: Omit<GapResolution, 'createdAt'>) => void;
}

const Ctx = createContext<LocalCtx | null>(null);

let seq = 0;
function nid(prefix: string): string {
  seq += 1;
  return `${prefix}-local-${Date.now()}-${seq}`;
}

export function LocalProvider({ children }: { children: ReactNode }) {
  const [corrections, setCorrections] = useState<CorrectionRecord[]>([]);
  const [issues, setIssues] = useState<IssueReport[]>([]);
  const [gaps, setGaps] = useState<GapResolution[]>([]);

  const value = useMemo<LocalCtx>(
    () => ({
      corrections,
      addCorrection: (c) =>
        setCorrections((prev) => [...prev, { ...c, id: nid('corr'), createdAt: Date.now() }]),
      issues,
      addIssue: (c) => setIssues((prev) => [...prev, { ...c, id: nid('issue'), createdAt: Date.now() }]),
      gaps,
      resolveGap: (g) =>
        setGaps((prev) => [...prev.filter((x) => x.taskId !== g.taskId), { ...g, createdAt: Date.now() }]),
    }),
    [corrections, issues, gaps]
  );

  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function useLocal(): LocalCtx {
  const ctx = useContext(Ctx);
  if (!ctx) throw new Error('useLocal outside provider');
  return ctx;
}

export const CORRECTION_REASONS: Array<{ value: string; label: string }> = [
  { value: 'wrong_fact', label: 'Wrong project fact' },
  { value: 'missing_info', label: 'Missing information' },
  { value: 'outdated', label: 'Outdated information' },
  { value: 'wrong_tone', label: 'Wrong tone' },
  { value: 'length', label: 'Too long or too short' },
  { value: 'misread_intent', label: 'Misread intent' },
  { value: 'policy', label: 'Policy misunderstanding' },
  { value: 'other', label: 'Other' },
];

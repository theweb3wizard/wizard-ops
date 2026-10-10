import type { PlaybookEntry } from './playbook.js';

export interface ScoredEntry {
  entry: PlaybookEntry;
  score: number;
}

export interface RetrievalResult {
  results: ScoredEntry[];
  found: boolean;
  confidence: 'low' | 'medium' | 'high';
}

const STOP = new Set([
  'the',
  'a',
  'an',
  'is',
  'are',
  'how',
  'do',
  'does',
  'to',
  'of',
  'in',
  'on',
  'for',
  'what',
  'when',
  'where',
  'i',
  'my',
  'me',
  'it',
  'and',
  'or',
  'please',
  'can',
  'you',
]);

function tokens(s: string): Set<string> {
  return new Set(
    s
      .toLowerCase()
      .split(/[^a-z0-9]+/)
      .filter((t) => t.length > 2 && !STOP.has(t))
  );
}

/**
 * Keyword retrieval over APPROVED same-tenant entries only.
 * Score = |query ∩ doc| / |query|. Thresholds are explicit; below threshold
 * the caller must abstain/escalate rather than draft.
 */
export function retrieve(
  query: string,
  approvedEntries: PlaybookEntry[],
  tenantId: string,
  topK = 3,
  threshold = 0.2
): RetrievalResult {
  const mine = approvedEntries.filter((e) => e.tenantId === tenantId && e.status === 'approved');
  const q = tokens(query);
  if (q.size === 0) return { results: [], found: false, confidence: 'low' };
  const scored: ScoredEntry[] = mine.map((entry) => {
    const doc = tokens(`${entry.title} ${entry.content} ${entry.category}`);
    let hit = 0;
    for (const t of q) if (doc.has(t)) hit += 1;
    return { entry, score: hit / q.size };
  });
  const above = scored
    .filter((s) => s.score >= threshold)
    .sort((a, b) => b.score - a.score)
    .slice(0, topK);
  if (above.length === 0) return { results: [], found: false, confidence: 'low' };
  const best = above[0].score;
  return { results: above, found: true, confidence: best >= 0.6 ? 'high' : best >= 0.35 ? 'medium' : 'low' };
}

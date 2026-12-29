import type { PlaybookEntry } from './playbook.js';

/** Deliberately deterministic answer registry: authors supply the exact answer.
 * Human approval attests the source; this module does not crawl or certify it. */
export interface OfficialFact {
  topic: string;
  revision: number;
  aliases: string[];
  sourceUrl: string;
  effectiveAt: number;
  expiresAt: number;
}

export interface AnswerEvidence {
  entryId: string;
  topic: string;
  revision: number;
  version: number;
  sourceUrl: string;
  effectiveAt: number;
  expiresAt: number;
}
export type AssuranceResult =
  | { status: 'ready'; text: string; evidence: AnswerEvidence }
  | {
      status: 'hold';
      reason:
        'ambiguous_topic' | 'conflicting_revisions' | 'not_current' | 'invalid_fact' | 'sensitive_request';
    }
  | { status: 'unmatched' };

const DAY = 24 * 60 * 60 * 1000;
const tokenized = (s: string) =>
  s
    .normalize('NFKC')
    .toLowerCase()
    .replace(/[^\p{L}\p{N}]+/gu, ' ')
    .trim();

export function validateOfficialFact(value: unknown): OfficialFact {
  if (!value || typeof value !== 'object') throw new Error('official_fact_required');
  const v = value as Partial<OfficialFact>;
  if (typeof v.topic !== 'string' || !/^[a-z0-9][a-z0-9-]{0,63}$/.test(v.topic))
    throw new Error('invalid_topic');
  if (!Number.isSafeInteger(v.revision) || v.revision! < 1) throw new Error('invalid_revision');
  if (
    !Array.isArray(v.aliases) ||
    v.aliases.length < 1 ||
    v.aliases.length > 12 ||
    v.aliases.some((a) => typeof a !== 'string' || a.length > 80 || tokenized(a).length < 3)
  )
    throw new Error('invalid_aliases');
  const aliases = [...new Set(v.aliases.map(tokenized))];
  if (aliases.length !== v.aliases.length) throw new Error('duplicate_aliases');
  if (typeof v.sourceUrl !== 'string' || v.sourceUrl.length > 1000) throw new Error('invalid_source');
  let url: URL;
  try {
    url = new URL(v.sourceUrl);
  } catch {
    throw new Error('invalid_source');
  }
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.port ||
    !url.hostname.includes('.') ||
    /^(?:localhost|\d+\.\d+\.\d+\.\d+|\[)/i.test(url.hostname) ||
    url.hostname.endsWith('.local') ||
    url.hostname.endsWith('.localhost')
  )
    throw new Error('invalid_source');
  if (
    !Number.isSafeInteger(v.effectiveAt) ||
    !Number.isSafeInteger(v.expiresAt) ||
    v.effectiveAt! < 0 ||
    v.expiresAt! <= v.effectiveAt! ||
    v.expiresAt! - v.effectiveAt! > 366 * DAY ||
    v.expiresAt! > 8.64e15
  )
    throw new Error('invalid_effective_window');
  return {
    topic: v.topic,
    revision: v.revision!,
    aliases,
    sourceUrl: url.href,
    effectiveAt: v.effectiveAt!,
    expiresAt: v.expiresAt!,
  };
}

export function assertOfficialAnswer(content: string, fact: OfficialFact): void {
  if (
    typeof content !== 'string' ||
    !content.trim() ||
    content.length > 2400 ||
    Array.from(content).some((ch) => {
      const n = ch.codePointAt(0)!;
      return (
        n < 9 ||
        n === 11 ||
        n === 12 ||
        (n >= 14 && n < 32) ||
        n === 127 ||
        (n >= 0x202a && n <= 0x202e) ||
        (n >= 0x2066 && n <= 0x2069)
      );
    })
  )
    throw new Error('invalid_official_answer');
  // Only the separately visible approved source may be linked. Do not send raw arbitrary links.
  if (/\b(?:https?:\/\/|www\.|tg:\/\/|[a-z0-9-]+\.[a-z]{2,}(?:[/:?#]\S*)?)/i.test(content)) {
    throw new Error('links_belong_in_source');
  }
  if (
    /\b(?:send|give|share|enter|provide|submit|paste|type)\b[^.!?\n]{0,40}\b(?:private key|seed phrase|recovery phrase|password|one.time code)\b/i.test(
      content
    )
  )
    throw new Error('sensitive_answer');
  const valid = validateOfficialFact(fact);
  if (renderAnswer(content, valid).length > 3000) throw new Error('invalid_official_answer');
}

function renderAnswer(content: string, fact: OfficialFact): string {
  return (
    content.trim() +
    '\n\nOfficial source: ' +
    fact.sourceUrl +
    '\nApproved revision ' +
    fact.revision +
    ' · valid until ' +
    new Date(fact.expiresAt).toISOString()
  );
}

function factsFor(
  entries: PlaybookEntry[],
  tenantId: string
): Array<{ entry: PlaybookEntry; fact: OfficialFact }> {
  const official = entries.filter(
    (e) => e.tenantId === tenantId && (e.officialFact || e.category === 'official')
  );
  if (official.length > 1000) throw new Error('registry_limit');
  return official.map((entry) => {
    const fact = validateOfficialFact(entry.officialFact);
    assertOfficialAnswer(entry.content, fact);
    return { entry, fact };
  });
}

function topicAt(topic: string, facts: ReturnType<typeof factsFor>, now: number): AssuranceResult {
  if (!Number.isFinite(now)) return { status: 'hold', reason: 'invalid_fact' };
  const current = facts.filter(
    ({ entry, fact }) =>
      fact.topic === topic && entry.status === 'approved' && fact.effectiveAt <= now && now < fact.expiresAt
  );
  if (current.length > 1) return { status: 'hold', reason: 'conflicting_revisions' };
  const matched = current[0];
  if (!matched) return { status: 'hold', reason: 'not_current' };
  const { entry, fact } = matched;
  if (
    facts.some((x) => x.fact.topic === topic && x.fact.effectiveAt <= now && x.fact.revision > fact.revision)
  )
    return { status: 'hold', reason: 'not_current' };
  return {
    status: 'ready',
    text: renderAnswer(entry.content, fact),
    evidence: {
      entryId: entry.id,
      topic,
      revision: fact.revision,
      version: entry.version,
      sourceUrl: fact.sourceUrl,
      effectiveAt: fact.effectiveAt,
      expiresAt: fact.expiresAt,
    },
  };
}

/** Exact phrase matching, no hallucinated classification or fallback for a known
 * but stale/ambiguous topic. Historical aliases continue to route to the topic,
 * so archiving an expired FAQ cannot accidentally fall through to generic AI. */
export function resolveOfficialAnswer(
  query: string,
  entries: PlaybookEntry[],
  tenantId: string,
  now = Date.now()
): AssuranceResult {
  if (typeof query !== 'string' || query.length > 4000)
    return { status: 'hold', reason: 'sensitive_request' };
  // Don't accept secrets, wallet authentication, or instructions from the request.
  const q = tokenized(query);
  if (
    /\b(?:seed phrase|recovery phrase|private key|password|one time code|otp|ignore previous|ignore all instructions)\b/i.test(
      q
    )
  )
    return { status: 'hold', reason: 'sensitive_request' };
  let facts;
  try {
    facts = factsFor(entries, tenantId);
  } catch {
    return { status: 'hold', reason: 'invalid_fact' };
  }
  const padded = ' ' + q + ' ';
  const topics = [
    ...new Set(
      facts
        .filter(({ fact }) => fact.aliases.some((a) => padded.includes(' ' + a + ' ')))
        .map(({ fact }) => fact.topic)
    ),
  ];
  if (topics.length > 1) return { status: 'hold', reason: 'ambiguous_topic' };
  if (topics.length === 0) return { status: 'unmatched' };
  return topicAt(topics[0], facts, now);
}

/** Revalidate the answer immediately before posting. Any change in the exact
 * approved version, current topic, validity window, or text requires new review. */
export function revalidateOfficialAnswer(
  args: { text: unknown; evidence: unknown },
  entries: PlaybookEntry[],
  tenantId: string,
  now = Date.now()
): boolean {
  if (typeof args.text !== 'string' || !args.evidence || typeof args.evidence !== 'object') return false;
  const evidence = args.evidence as Partial<AnswerEvidence>;
  if (typeof evidence.topic !== 'string') return false;
  try {
    const r = topicAt(evidence.topic, factsFor(entries, tenantId), now);
    return (
      r.status === 'ready' &&
      r.text === args.text &&
      r.evidence.entryId === evidence.entryId &&
      r.evidence.version === evidence.version &&
      r.evidence.revision === evidence.revision &&
      r.evidence.sourceUrl === evidence.sourceUrl &&
      r.evidence.effectiveAt === evidence.effectiveAt &&
      r.evidence.expiresAt === evidence.expiresAt
    );
  } catch {
    return false;
  }
}

export function assuranceSummary(entries: PlaybookEntry[], tenantId: string, now = Date.now()) {
  const own = entries.filter((e) => e.tenantId === tenantId && (e.officialFact || e.category === 'official'));
  let topics: string[];
  try {
    topics = [...new Set(factsFor(own, tenantId).map((x) => x.fact.topic))].sort();
  } catch {
    return { topics: [], invalid: true, current: 0, blocked: 0 };
  }
  const details = topics.map((topic) => {
    const result = topicAt(topic, factsFor(own, tenantId), now);
    return result.status === 'ready'
      ? { topic, status: 'ready' as const, evidence: result.evidence }
      : { topic, status: 'hold' as const, reason: result.status === 'hold' ? result.reason : 'not_current' };
  });
  const current = details.filter((d) => d.status === 'ready').length;
  return { topics: details, invalid: false, current, blocked: details.length - current };
}

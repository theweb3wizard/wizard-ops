import { describe, expect, it } from 'vitest';
import { mockClassify, mockDraft } from '../packages/models/src/mockProvider.js';
import { DraftResultSchema } from '../packages/validation/src/schemas.js';

describe('deterministic mock provider', () => {
  it('classifies the same input identically (no randomness)', () => {
    const a = mockClassify('How do I stake?');
    const b = mockClassify('How do I stake?');
    expect(a).toEqual(b);
    expect(a.intent).toBe('support');
  });

  it('escalates moderation signals', () => {
    const r = mockClassify('how to ban this user is a scam, hack help');
    expect(r.intent).toBe('moderation_signal');
    expect(r.shouldEscalate).toBe(true);
  });

  it('abstains when no approved knowledge exists (never invents facts)', () => {
    const r = mockDraft({ userMessage: 'What is the token price?', approvedKnowledge: [] });
    expect(r.uncertainty).toBe('high');
    expect(r.needsHumanReview).toBe(true);
    expect(r.citedKnowledgeIds).toEqual([]);
    expect(() => DraftResultSchema.parse(r)).not.toThrow();
  });

  it('cites only supplied sourceIds when knowledge exists', () => {
    const r = mockDraft({
      userMessage: 'What are the rules?',
      approvedKnowledge: [{ title: 'Rules', content: 'Be kind.', sourceId: 'kb-1' }],
    });
    expect(r.citedKnowledgeIds).toEqual(['kb-1']);
    const again = mockDraft({
      userMessage: 'What are the rules?',
      approvedKnowledge: [{ title: 'Rules', content: 'Be kind.', sourceId: 'kb-1' }],
    });
    expect(again).toEqual(r);
  });
});

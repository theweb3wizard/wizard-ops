import { describe, expect, it } from 'vitest';
import { authorizeAction } from '../packages/policy/src/authorize.js';

describe('starter policy guardrails', () => {
  it('does not allow punitive moderation actions automatically', () => {
    for (const action of ['delete_message', 'mute_member', 'kick_member', 'ban_member'] as const) {
      const result = authorizeAction(action, true);
      expect(result.allowed).toBe(false);
      expect(result.requiresApproval).toBe(true);
    }
  });

  it('keeps auto FAQ replies disabled by default', () => {
    const result = authorizeAction('reply_approved_faq', false);
    expect(result.allowed).toBe(false);
    expect(result.requiresApproval).toBe(true);
  });

  it('allows a playbook change to be proposed but not silently published', () => {
    const result = authorizeAction('propose_playbook_change', false);
    expect(result.allowed).toBe(true);
    expect(result.requiresApproval).toBe(true);
  });
});

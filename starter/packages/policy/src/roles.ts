import type { ActionType } from '../../domain/src/types.js';

export type Role = 'owner' | 'admin' | 'operator' | 'moderator' | 'viewer';

/** Who may approve an approval-gated action. Requesters: owner/admin/operator/moderator. */
export function canApprove(role: Role, action: ActionType): boolean {
  if (role === 'owner' || role === 'admin') return true;
  if (role === 'operator') {
    return action === 'publish_playbook_change' || action === 'publish_announcement';
  }
  if (role === 'moderator') {
    return action === 'delete_message' || action === 'mute_member';
  }
  return false;
}

export function canRequest(role: Role): boolean {
  return role === 'owner' || role === 'admin' || role === 'operator' || role === 'moderator';
}

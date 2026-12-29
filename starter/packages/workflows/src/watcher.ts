import type { TaskStorePort, ApprovalPort, PlaybookPort } from '../../db/src/ports.js';
import type { SafeSender } from '../../telegram/src/sender.js';
import { revalidateOfficialAnswer } from '../../knowledge/src/assurance.js';
import type { Role } from '../../policy/src/roles.js';

export interface WatcherDeps {
  tasks: TaskStorePort;
  approvals: ApprovalPort;
  playbooks: PlaybookPort;
  sender: SafeSender;
  log?: (msg: string) => void;
  assuranceOnly?: boolean;
  canExecute?: (tenantId: string) => Promise<boolean>;
}

const asRecord = (v: unknown): Record<string, unknown> =>
  typeof v === 'object' && v !== null ? (v as Record<string, unknown>) : {};

/**
 * Scheduled work shared by the Cloudflare cron handler and the local runner:
 * executes manager-approved replies/announcements and applies approved playbook
 * changes, then runs the lease/retry sweep. Single-use + exact-args enforced
 * by the approval store; ambiguous sends are left for explicit reconcile.
 */
export async function watchApprovals(
  deps: WatcherDeps
): Promise<{ sent: number; applied: number; skipped: number }> {
  let sent = 0;
  let applied = 0;
  let skipped = 0;
  const say = deps.log ?? (() => {});
  let pending: Awaited<ReturnType<ApprovalPort['pendingApproved']>> = [];
  try {
    pending = await deps.approvals.pendingApproved();
  } catch (e) {
    say('watch_approvals_list_failed=' + (e instanceof Error ? e.message : 'unknown'));
    return { sent, applied, skipped };
  }
  for (const a of pending) {
    try {
      if (deps.canExecute && !(await deps.canExecute(a.tenantId))) {
        skipped++;
        continue;
      }
      if (a.action === 'reply_approved_faq' || a.action === 'publish_announcement') {
        const task = await deps.tasks.getTaskScoped(a.tenantId, a.taskId);
        if (!task || task.state !== 'needs_approval') {
          skipped++;
          continue;
        }
        const args = asRecord(a.proposedArgs);
        if (
          (deps.assuranceOnly || args.evidence !== undefined) &&
          (a.action !== 'reply_approved_faq' ||
            !revalidateOfficialAnswer(
              { text: args.text, evidence: args.evidence },
              await deps.playbooks.allForTenant(a.tenantId),
              a.tenantId
            ))
        ) {
          await deps.approvals.invalidateApproved(a.tenantId, a.id);
          await deps.tasks.transitionTask(a.taskId, 'rejected', Date.now(), 'assurance:stale_or_conflicting');
          skipped++;
          continue;
        }
        // SafeSender consumes the exact single-use approval; never consume twice.
        await deps.sender.sendOnce({
          intentKey: `approval:${a.id}`,
          tenantId: a.tenantId,
          taskId: a.taskId,
          action: a.action,
          request: { chatId: String(args.chatId ?? ''), text: String(args.text ?? '') },
          requesterRole: 'owner' as Role,
          requesterId: typeof a.approvedBy === 'string' && a.approvedBy ? a.approvedBy : 'manager',
          approvalId: a.id,
          approvalArgs: a.proposedArgs,
        });
        try {
          await deps.tasks.transitionTask(a.taskId, 'processing', Date.now());
          await deps.tasks.transitionTask(a.taskId, 'completed', Date.now());
        } catch {
          /* race safe */
        }
        sent += 1;
      } else if (a.action === 'publish_playbook_change' && !deps.assuranceOnly) {
        const args = asRecord(a.proposedArgs);
        await deps.approvals.consumeForExecution({
          tenantId: a.tenantId,
          approvalId: a.id,
          taskId: a.taskId,
          action: a.action,
          actualArgs: a.proposedArgs,
        });
        if (typeof args.entryId === 'string' && args.entryId) {
          await deps.playbooks.edit(a.tenantId, args.entryId, 'manager', {
            title: typeof args.title === 'string' ? args.title : undefined,
            content: typeof args.content === 'string' ? args.content : undefined,
          });
          await deps.playbooks.approve(a.tenantId, args.entryId, 'manager');
        } else if (typeof args.content === 'string' && args.content.trim()) {
          const created = await deps.playbooks.create({
            tenantId: a.tenantId,
            title: typeof args.title === 'string' && args.title ? args.title : 'Untitled',
            content: args.content,
            createdBy: 'manager',
          });
          await deps.playbooks.approve(a.tenantId, created.id, 'manager');
        } else {
          throw new Error('publish_args_invalid');
        }
        applied += 1;
      } else {
        skipped += 1;
      }
    } catch (e) {
      // Do not claim a transport success when a consumed single-use approval
      // encounters uncertainty. The in-flight outcome needs explicit reconciliation.
      const reason = e instanceof Error ? e.message : 'unknown';
      say('watch_approval_skipped=' + reason);
      if (reason.startsWith('ambiguous_send:')) {
        try {
          const task = await deps.tasks.getTaskScoped(a.tenantId, a.taskId);
          if (task?.state === 'needs_approval')
            await deps.tasks.transitionTask(
              a.taskId,
              'rejected',
              Date.now(),
              'assurance:uncertain_send_manual_reconciliation'
            );
        } catch {
          /* never blindly resend */
        }
      }
      skipped += 1;
    }
  }
  return { sent, applied, skipped };
}

export async function sweepTasks(
  store: TaskStorePort,
  log?: (msg: string) => void
): Promise<{ published: number; requeued: number; deadLettered: number; leaseReleased: number }> {
  const say = log ?? (() => {});
  try {
    const received = await store.listByState('received');
    let published = 0;
    for (const t of received) {
      try {
        await store.transitionTask(t.id, 'queued', Date.now());
        published += 1;
      } catch {
        /* already moved */
      }
    }
    const swept = await store.sweep(Date.now());
    return { published, ...swept };
  } catch (e) {
    say('sweep_failed=' + (e instanceof Error ? e.message : 'unknown'));
    return { published: 0, requeued: 0, deadLettered: 0, leaseReleased: 0 };
  }
}

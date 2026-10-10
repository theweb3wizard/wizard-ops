# Wizard Ops — Complete User Flows and Interaction Specification

**Document type:** Product UX and system-behavior specification  
**Version:** 1.0  
**Decision baseline:** 10 October 2026  
**Initial platform:** Telegram  
**Audience:** Workspace owners, community managers, moderators, developers, product designers, and coding agents.

## Purpose

This file defines the intended end-to-end user experience for Wizard Ops: what each person sees, clicks, enters, confirms, and experiences, and what the system must do in response. It is meant to be added to the existing Wizard Ops project ZIP and used as implementation context by a coding agent.

This is a product specification, not proof that every described feature has already been implemented. Build in phases. Never display a control as working if the backend capability does not exist.

---

## 1. Product mental model

Wizard Ops is an AI community-operations workspace for Web3 projects. The web dashboard is where the project team configures the agent, approves consequential actions, maintains trusted community knowledge, reviews corrections, and sees operational outcomes. Telegram is where community events occur and where permitted low-risk responses may be sent.

The user should understand three steps:

1. **Connect a community:** link a Telegram group and verify the connection.
2. **Teach the agent:** provide approved facts, FAQs, rules, tone, escalation contacts, and boundaries.
3. **Supervise the work:** review drafts and approvals, correct mistakes, inspect actions, and measure outcomes.

The proposed product promise is **“Teach it once. Correct it when needed. See it improve.”** Treat this as a hypothesis until repeated-task measurements validate it.

## 2. Roles and permissions

All permissions must be enforced on the server. Hiding buttons in the interface is not authorization.

### 2.1 Workspace owner / project owner
**Goal:** Configure Wizard Ops for their project without needing to understand AI infrastructure.

Can create the workspace, connect Telegram, approve project knowledge, configure behavior, invite teammates, manage billing and data settings, review reports, and pause/disconnect the agent.

The owner should always see what is connected, what the agent can do, what needs approval, and how much usage is being consumed. No surprise public actions or hidden charges.

### 2.2 Admin / community manager
**Goal:** Reduce repetitive work while keeping answers accurate and the community safe.

Can review drafts, manage FAQs/playbooks, correct outputs, review reports, manage assigned operational settings, and approve permitted actions according to their role. Cannot change ownership, secrets, billing, or critical security settings unless explicitly authorized.

### 2.3 Moderator
**Goal:** Review potential rule violations and member issues.

Can inspect moderation signals, review context, approve or reject permitted action proposals, and report false positives. In the initial release, bans, kicks, mutes, and message deletions always require human approval. Moderator access does not imply billing or secret access.

### 2.4 Viewer / stakeholder
Can read authorized reports and selected activity. Cannot connect platforms, change rules, approve actions, manage teammates, or change settings.

### 2.5 External community member
May never visit the dashboard. They interact in Telegram and may receive an approved response, a welcome message, or a response from a human. Wizard Ops must not misrepresent the bot as a human.

---

## 3. Application navigation

Use a persistent sidebar on desktop and a compact menu on mobile. Every destination must work on both.

1. **Home** — onboarding progress, connection health, pending approvals, recent activity, usage, and pause/resume.
2. **Communities** — connected Telegram groups and connection state.
3. **Inbox / Activity** — events, drafts, sent replies, escalations, ignored messages, failures.
4. **Approvals** — actions awaiting human decisions.
5. **Knowledge & Playbook** — approved facts, FAQs, rules, corrections, version history, rollback.
6. **Reports** — activity, correction trends, escalations, measured outcomes, usage/cost.
7. **Settings** — behavior, permissions, notifications, team, retention, integrations.
8. **Usage & Plan** — included allowance, actual measured usage, estimated cost, limits, billing where implemented.
9. **Help** — setup instructions, troubleshooting, privacy, support.

Global UI elements:
- Workspace selector and current user.
- Integration health and current mode: **Setup incomplete**, **Observing**, **Drafting**, **Active for approved low-risk tasks**, **Paused**, or **Needs attention**.
- Pending approval count.
- Usage warning and clear quota-exhausted state.
- Authorized-user **Pause automation** control.
- A way to report a wrong or unsafe result.

Role-based navigation is a usability measure only; backend permissions still apply.

---

## 4. Registration and workspace creation

### 4.1 New account
1. User opens the public website and clicks **Get started**.
2. Registration screen asks for the required identity fields or offers a supported identity provider.
3. User reviews Terms and Privacy Policy, then accepts. Marketing consent, if offered, must be separate and optional.
4. User clicks **Create account**.
5. System validates fields, preserves valid entries if an error occurs, and sends a verification link or completes the identity-provider flow.
6. User sees **Check your email**, with **Resend email** and **Change email** actions.
7. User verifies identity and returns to Wizard Ops.
8. System creates the user record and opens workspace creation or invitation acceptance.
9. If verification expires, the user can request a new link. Do not silently create duplicate accounts.

Do not ask for Telegram bot tokens during account registration. Registration does not connect a community automatically.

### 4.2 Returning user
1. Click **Sign in**.
2. Authenticate with the supported method.
3. If the user belongs to one workspace, open Home.
4. If they belong to multiple workspaces, show a workspace selector with name and role.
5. If they have no workspace, offer **Create workspace** or **Accept invitation**.
6. Authentication errors use safe, understandable messages and account recovery.
7. If a session expires during work, preserve safe unsaved form data where possible. Never repeat a side effect merely because the page reloads.

### 4.3 Create workspace
1. User clicks **Create workspace**.
2. Enter workspace/project name, optional website, project category, and timezone.
3. Click **Create workspace**.
4. System creates the workspace and grants the creator the Owner role.
5. Conservative defaults are applied: setup/observation mode, automatic FAQ replies off, punitive moderation off, explicit budget caps, and model authority restricted by code.
6. User lands on onboarding.

### 4.4 Onboarding overview
Headline: **Let’s set up your community operator.**

Explain that Wizard Ops needs a Telegram connection, approved knowledge, behavior settings, and clear boundaries. Show a checklist:
1. Connect Telegram.
2. Verify community and permissions.
3. Add knowledge.
4. Set behavior and boundaries.
5. Invite teammates (optional).
6. Review and activate.

Buttons: **Start setup** and **Do this later**. Allow **Save and exit**. If the user exits, Home shows remaining steps and the community remains inactive.

---

## 5. Connecting Telegram

There are two different concepts: connecting a Telegram **group** and connecting a person’s **Telegram account**. The initial product uses the official Telegram Bot API; it must **never** ask for a user’s personal Telegram password or one-time login code.

The launch implementation must choose and fully implement one bot ownership model. Recommended default: a centrally managed Wizard Ops bot if the account/security design supports it. Otherwise support customer-owned bots and explain the extra setup. Do not show both as working options until both are implemented.

### 5.1 Start connection
1. User opens **Communities** or clicks **Connect Telegram**.
2. Explainer says: “You’ll add a Telegram bot to your group. Wizard Ops does not need your personal Telegram password or login code.”
3. User clicks **Continue with Telegram setup**.
4. UI shows the actual supported path:
   - Centrally managed bot: **Add Wizard Ops bot** and instructions for selecting the group.
   - Customer-owned bot: instructions to create a bot through official BotFather, then submit the token securely.
5. User completes the Telegram-side step.
6. Wizard Ops shows **Waiting for Telegram confirmation**, with **Check again** and **Cancel setup**.
7. Continue only when the expected verification event or supported authorization flow confirms the connection. If confirmation fails, show targeted troubleshooting, not an endless spinner.

### 5.2 Verify the group
1. Backend identifies the group through a verified Telegram update or supported authorization flow.
2. Dashboard displays the group name and a limited identifier.
3. User confirms **This is the correct community**.
4. User clicks **Verify permissions**.
5. Backend checks actual bot status and available permissions; never trust a browser claim.
6. Display a clear checklist:
   - Read relevant messages: depends on Telegram bot privacy mode, admin status, and update types.
   - Send messages: needed for replies.
   - Delete messages/restrict members: not needed for basic FAQ support and should not be requested by default.
   - Administrator access: request only when a specific enabled feature truly requires it.
7. If requirements are met, show **Connection verified**.
8. If permissions are missing, show what is missing and a **Fix in Telegram** or **Check again** action.
9. If the group cannot be verified, keep it **Setup incomplete**.
10. User clicks **Continue**.

Security requirements:
- Telegram bots do not automatically see every message in every group. Explain the limits imposed by privacy mode, admin status, and supported updates.
- Never ask for personal login credentials or one-time codes.
- Never expose a saved bot token in the browser.
- If using a customer-owned bot, send the token to the backend over HTTPS and store it in server-side secret storage or encrypted storage—not browser local storage or ordinary logs.
- Validate Telegram webhook secret tokens and deduplicate updates.

### 5.3 Choose observed categories
Show **What should Wizard Ops pay attention to?**
- Member questions and repeated support requests.
- New-member welcomes and rule reminders.
- Potential rule violations for moderator review.
- Requests needing a human.
- Periodic summaries and reports.

User selects categories and clicks **Save choices**. Default to observation; do not enable public auto-replies or punitive actions at this step.

### 5.4 Connection success
Show group name, connection state, actual permissions, limitations, and:
- **Set up community knowledge**
- **Return to Home**

Do not say the agent is fully active just because Telegram connected.

---

## 6. Knowledge and playbook setup

The purpose is to prevent invented project facts and give managers a clear way to teach approved operating rules.

### 6.1 Add initial knowledge
1. User opens **Knowledge & Playbook** or clicks **Set up community knowledge**.
2. Explain: “Project-specific answers should come from information your team approves.”
3. Categories: project overview, official links, FAQs, product/token/roadmap facts, community rules, support/escalation contacts, response tone.
4. User clicks **Add knowledge**.
5. Form asks for title, category, content, optional source URL/source description, status (Draft or Approved), and optional last-verified date/review reminder.
6. User clicks **Save draft** or **Save and approve**, depending on permission.
7. System validates fields, stores the entry in the current tenant, and records creator/approver and timestamps.
8. Entry appears in a list; authorized users can open, edit, archive, and view version history.

### 6.2 Import links/files (only if implemented)
1. User clicks **Import** and selects a supported source.
2. System previews extracted content.
3. Imported facts start as **Unverified / Draft**.
4. User reviews and approves entries.
5. System records source and import time.

Never silently publish imported content as authoritative. If import is not implemented, do not show a fake working button.

### 6.3 Add FAQ
1. User opens FAQs and clicks **Add FAQ**.
2. Enters the question/intent, approved answer, and optional official link.
3. Chooses whether the answer may be eligible for automatic sending when matched.
4. Default is Draft only until approved.
5. User clicks **Save**.
6. FAQ appears with status, updated date, and auto-reply eligibility.
7. Editing an approved FAQ preserves history; significant edits may return it to Draft pending approval.

### 6.4 Add community rule
1. User opens **Rules & moderation** and clicks **Add rule**.
2. Enters rule text, examples of violations, acceptable examples, severity/recommended human response, and optional exceptions.
3. Clicks **Save rule**.
4. An authorized person approves the rule before it becomes trusted guidance.
5. The system may use it to surface a possible violation, but initial-release punitive action always requires human approval.
6. User can edit, deactivate, and inspect prior versions.

### 6.5 Knowledge gap
If a question has no approved answer or sources conflict:
- Do not invent the project fact.
- If configured, send a safe uncertainty response; otherwise escalate internally.
- Create a dashboard knowledge-gap item with the question and minimal necessary context.
- Manager opens it and chooses **Add answer**, **Link existing entry**, **Mark not answerable**, or **Dismiss**.
- New answers are reviewed and approved.
- Similar future questions may use the approved entry.
- Measure recurrence, but do not claim improvement without evidence.

---

## 7. Behavior and autonomy settings

### 7.1 Response style
1. User opens **Settings → Behavior**.
2. Selects Clear and concise, Friendly and welcoming, Professional, or Custom guidance.
3. Custom guidance has examples and a length limit.
4. UI explains that style changes wording, not truth requirements or permissions.
5. Click **Save changes**. Store a versioned setting and audit who changed it.

### 7.2 When should the agent speak?
Options:
- Only when directly mentioned.
- Answer approved FAQ matches.
- Welcome new members.
- Draft responses for review.
- Create internal summaries.
- Escalate specific topics or uncertainty.

Each option explains what it does, where it acts, whether it is automatic, shows an example, and lists limitations. Defaults: mention-only or draft mode, auto-FAQ off, no punitive auto-moderation. If grounding is insufficient, abstain/escalate.

### 7.3 Escalation
1. User opens **Settings → Escalation**.
2. Chooses owner, assigned manager/moderator, or an approved notification destination.
3. Selects topics requiring a human: financial/token-price claims, security incidents/scams, wallet/account issues, legal or emergency-like claims, conflicts involving named people, unverified project promises, conflicting knowledge, and low confidence.
4. Configures urgency and supported notification methods.
5. Clicks **Save**.
6. If supported, sends a clearly labelled test notification.

Never claim a human was notified unless delivery is confirmed. Failed notifications must be visible and retried within limits.

### 7.4 Select automation level
Show:
- **Observe:** classify eligible events and create internal suggestions.
- **Draft:** prepare suggested replies/actions for review.
- **Limited auto-replies:** automatically answer selected low-risk questions from approved knowledge.
- **Moderation actions:** high-impact/punitive actions; never automatically execute in the initial release.

User selects a level and clicks **Review settings**. Summary lists exact active behaviors and approval requirements. User clicks **Enable selected behavior**. Backend rechecks authorization and hard limits. Managers may restrict behavior further but cannot disable security controls or grant unrestricted model powers.

### 7.5 Preview before enabling
If implemented, **Preview agent** opens a sandbox with sample answerable question, unknown question, possible rule violation, prompt-injection attempt, and urgent/sensitive issue. Results are explicitly simulations; no Telegram action occurs. User can click **Looks good** or **Report a problem**.

If a sandbox is not implemented, show a documented checklist instead—not a fake simulation.

---

## 8. Team invitations and roles

### 8.1 Invite
1. Owner opens **Settings → Team** and clicks **Invite teammate**.
2. Enters email and selects Admin, Operator, Moderator, or Viewer.
3. UI explains role permissions.
4. Owner clicks **Send invitation**.
5. System creates a time-limited single-use token and sends the invite.
6. Team list shows **Invitation pending**.
7. Invitee opens link, signs in/registers, checks workspace and role, and clicks **Accept invitation**.
8. Backend validates expiry, single-use status, and role scope.
9. Invitee enters workspace with assigned permissions.

Expired, revoked, or used invitations show a clear recovery path. Invitees cannot elevate their own role.

### 8.2 Change role/remove access
1. Authorized owner/admin selects teammate and clicks **Edit role** or **Remove access**.
2. UI explains consequences and requests confirmation.
3. Backend updates membership, invalidates relevant access/session state where appropriate, and logs the change.
4. Removed users lose access immediately, including queued dashboard/API requests.

---

## 9. Activation review

### 9.1 Review
Show:
- Connected group and verified permissions.
- Approved knowledge entries.
- Selected behavior.
- What may happen automatically.
- What always requires human approval.
- Escalation route.
- Usage cap.
- Current pause state.
- Setup warnings.

User can click **Edit** next to any section.

### 9.2 Start observe/draft mode
1. User clicks **Start in draft mode** or **Start observing**.
2. Confirmation explains what will and will not happen.
3. User confirms.
4. Backend rechecks prerequisites; it must not rely on a stale browser summary.
5. Status changes to Observing or Drafting.
6. Home displays health and activity.
7. Starting observation alone sends no public message.

### 9.3 Enable limited auto-replies later
1. User opens **Settings → Behavior**.
2. Selects specific low-risk FAQ categories.
3. UI shows example answer and approved source.
4. User clicks **Enable selected auto-replies**.
5. Backend rechecks role, playbook approval, budget, connection, pause state, and hard policy.
6. System records settings version and activation event.
7. Status changes to **Active for approved low-risk tasks**.
8. User can pause it from Home immediately.

If a requirement is missing, block activation with a specific explanation and a direct fix link.

---

## 10. Home dashboard

The Home screen answers:
1. Is the community connected?
2. What mode is active?
3. What needs my attention?
4. What did Wizard Ops do recently?
5. How much usage have we consumed?

Sections:
- **Status card:** community, integration health, mode, last event, pause/resume.
- **Health checklist:** webhook, queue, database, model provider, approved knowledge, budget.
- **Needs your attention:** approvals, knowledge gaps, repeated corrections, failed tasks, integration repairs.
- **Recent activity:** timestamp, category, summary, outcome, link to detail.
- **Usage:** billing period, measured use, estimated cost, included allowance, threshold warnings.

Translate technical failures into understandable messages. Do not expose secrets or sensitive infrastructure details to regular members.

---

## 11. Inbox and incoming-message lifecycle

### 11.1 Incoming message
1. Member posts in Telegram.
2. Telegram sends an update to the webhook.
3. Backend validates secret and payload.
4. Backend deduplicates `update_id`.
5. Backend resolves the bot/chat to exactly one tenant.
6. Backend checks pause state and configured scope.
7. A bounded task is queued.
8. Policy filters choose ignore, classify, draft, answer, or escalate.
9. If needed, the model is called within budget/call limits.
10. Output is schema-validated and checked against approved knowledge/current policy.
11. Backend ignores safely, creates a draft, sends a permitted low-risk reply, creates an approval, or escalates.
12. Backend records outcome, policy/model version metadata, and usage.
13. Dashboard activity updates.

The model never directly executes a Telegram action. Code authorizes and executes.

### 11.2 Why the agent did not respond
Silence may be correct for out-of-scope messages, bot-authored messages, duplicates, quiet/mention rules, or unsupported questions. Activity detail should show concise reasons such as **Outside enabled scope**, **Not directly mentioned**, **Duplicate event**, or **No safe answer found**. Avoid noisy alerts for every ignored message.

### 11.3 Open an activity item
1. User clicks an activity row.
2. Detail shows authorized context, classification/outcome, draft/response, approved knowledge sources, send status, policy/approval reason, and usage where available.
3. User chooses **Mark correct**, **Correct response**, **Report issue**, **Add missing knowledge**, or **Escalate/assign**.
4. Feedback is stored with task and tenant scope.

---

## 12. Draft review and sending

### 12.1 Review draft
Draft card shows proposed response, relevant context, source entries, and reason for review. Actions: **Approve and send**, **Edit response**, **Reject**, **Add correction**, **Escalate**.

### 12.2 Approve and send
1. Reviewer clicks **Approve and send**.
2. Confirmation shows destination group and exact outgoing text.
3. Reviewer confirms.
4. Backend rechecks role, tenant, pause state, current policy, destination, and idempotency.
5. If valid, send via Telegram API.
6. On success, mark Completed/Sent and show confirmation.
7. On failure, show Failed to send and a safe retry option if valid.
8. If already sent, retry must not send a duplicate.

### 12.3 Edit
1. Click **Edit response**.
2. Edit text in a labelled editor with character count and preview where supported.
3. Click **Save edit**.
4. Store human edit and original draft according to retention rules.
5. Click **Approve and send** or **Save as draft**.
6. Human edits may be offered as feedback but do not automatically become global policy.

### 12.4 Reject
1. Click **Reject** and select/enter reason if required.
2. Confirm.
3. Task becomes Rejected; nothing is sent.
4. Offer **Turn this into a correction** if appropriate.
5. Do not claim the model has learned until a correction workflow has actually completed.

---

## 13. Approvals and moderation

### 13.1 Moderation signal
1. A message may match an approved rule.
2. Create a **Moderation review** item, not an automatic punishment.
3. Show group/time, target identifiers, exact approved rule, relevant context, proposed action, and uncertainty/limitations.
4. Notify assigned moderator if configured.
5. Moderator chooses **Approve action**, **Reject**, **Request context**, or **Mark false positive**.

### 13.2 Approve
1. Click **Approve action**.
2. Confirmation identifies exact target and exact action.
3. Reviewer confirms.
4. Backend rechecks current target/context, permission, policy, approval expiry, and reviewer role.
5. Execute only the exact approved action and arguments.
6. Record API result and audit event.
7. If target/context changed, approval expired, or permissions changed, block execution and require fresh review.

Punitive actions remain human-approved in the initial release.

### 13.3 Reject / false positive
1. Click **Reject** or **Mark false positive**.
2. Select reason such as context misunderstood, rule not applicable, harmless discussion, or insufficient evidence.
3. Confirm.
4. No punitive action executes.
5. Feedback is scoped to the tenant/rule.
6. System may propose a rule clarification; an authorized person must approve it.

### 13.4 Expiry and revocation
Approval cards show expiry. Expired/revoked approvals cannot execute. Every execution revalidates current approval state and arguments. A stale browser page cannot revive a revoked approval.

---

## 14. Correction-to-Competence Loop

This must be an inspectable workflow, not a claim that the AI silently retrains itself.

### 14.1 Correct a response
1. Open draft/sent-response activity.
2. Click **Correct response**.
3. Show original and corrected response side by side.
4. Select reason: wrong project fact, missing information, outdated information, wrong tone, too long/short, misread intent, policy misunderstanding, or other.
5. Add optional explanation.
6. Choose scope: **This response only**, **Suggest a rule for this community**, or **Update an existing FAQ/playbook entry**.
7. Click **Submit correction**.
8. System confirms the correction is recorded; it does not guarantee immediate improvement.

### 14.2 Review playbook change
1. If reusable, create a proposed playbook change.
2. Show current content, proposed content, reason, tenant scope, affected examples, and possible unintended effects.
3. Authorized manager clicks **Approve change**, **Edit proposal**, or **Reject proposal**.
4. Approval creates a new version; history is never overwritten.
5. Rejection leaves current approved content unchanged.
6. User can inspect history and roll back.

### 14.3 Measure improvement
1. Add the case to a regression set subject to privacy settings.
2. Compare similar future cases to expected behavior.
3. Report measurable repeated errors, corrections per reviewed task, and relevant test outcomes.
4. One correction alone is not proof of learning.
5. Manager can disable/delete a rule or evaluation case under the retention policy.

### 14.4 Prevent cross-community leakage
Community A’s private facts never automatically become Community B’s knowledge. Every playbook entry has tenant scope and provenance. Generic aggregate insights require appropriate privacy policy/consent. Corrections cannot change global security policy or permissions.

---

## 15. Reports

### 15.1 View report
1. User opens **Reports**.
2. Selects date range and community.
3. Dashboard shows eligible events, drafts, auto-replies, human-reviewed replies, escalations, ignored events by reason, corrections, recurring error categories, failures, and usage/cost.
4. Each metric has a definition/tooltip.
5. User drills into underlying tasks if role permits.
6. Export only if supported and authorized.

### 15.2 Weekly summary
Generate from measured records, separating facts from interpretations and estimates. May highlight common questions, knowledge gaps, topics needing attention, correction trends, and usage. Never invent time saved, sentiment, or success percentages without a defined measurement method.

---

## 16. Usage, budget limits, and billing

### 16.1 View usage
1. User opens **Usage & Plan**.
2. Show plan, current period, allowance, measured usage, estimated cost, and remaining allowance.
3. Explain that estimates may differ from provider billing.
4. Show breakdown by provider/task where useful.
5. Authorized user may configure notification thresholds.

### 16.2 Approaching limit
When a configured threshold is reached, show dashboard warning and notification if enabled. Explain which features may be limited. Owner can review usage, lower automation, or upgrade if supported.

### 16.3 Budget exhausted
1. Backend blocks nonessential model calls before they are sent.
2. Deterministic safe functions may continue.
3. No consequential action is triggered because AI is unavailable.
4. Dashboard shows **AI processing paused: usage limit reached**.
5. Owner may change limit/plan if authorized.
6. Raising a limit requires explicit confirmation and an audit record.
7. Never silently exceed a cap.

### 16.4 Subscription flow (only when implemented)
1. Owner clicks **Choose plan/Upgrade**.
2. Show price, period, included usage, overage, cancellation terms, and applicable fees before checkout.
3. Owner uses the payment provider’s secure checkout.
4. Backend verifies payment-provider webhooks; never trust a browser success redirect alone.
5. Update plan only after verified payment state.
6. Provide invoice and cancellation controls where supported.
7. Failed payment shows recovery options and follows a documented grace-period policy.
8. Do not display a working billing flow before the integration exists.

---

## 17. Pause, resume, disconnect, and deletion

### 17.1 Pause
1. Authorized user clicks **Pause automation**.
2. Confirmation clarifies whether the supported pause mode blocks all AI processing or only public side effects.
3. User confirms.
4. Backend records pause and immediately blocks new side effects.
5. In-flight tasks re-check pause before sending/executing.
6. Dashboard shows Paused, time, and actor.
7. Queued tasks are safely held/cancelled/ignored according to policy; they cannot bypass the pause later.
8. User can still inspect history and settings.

A restricted global kill switch must block side effects during platform incidents and be audited.

### 17.2 Resume
1. User clicks **Resume allowed behavior**.
2. Show active behaviors and current settings.
3. Backend checks health, permissions, budget, and unresolved critical incidents.
4. User confirms.
5. Record resume event.
6. Return only to the configured mode, never to assumed unrestricted operation.

### 17.3 Disconnect Telegram
1. Owner/admin opens **Communities → group → Connection settings**.
2. Clicks **Disconnect Telegram**.
3. Explain that new updates will stop being processed, the bot may remain in Telegram until removed there, and history follows retention policy.
4. User confirms.
5. Backend marks disconnected, blocks new tasks, invalidates integration state, and safely handles queued work.
6. Show confirmation and removal instructions.
7. Never reveal a token.

### 17.4 Delete workspace/data
1. Owner opens **Settings → Workspace / Data**.
2. Clicks **Delete workspace** or **Request data deletion**.
3. Explain scope, consequences, and disclosed lawful/operational retention exceptions.
4. Require reauthentication or strong confirmation.
5. User confirms by entering workspace name or completing required confirmation.
6. Backend revokes credentials, blocks jobs, removes access, and schedules deletion under documented policy.
7. Show request status/reference ID.
8. Retained audit data must be minimal and must never preserve secrets.

Define retention/deletion before public launch.

---

## 18. Notifications

Possible categories:
- Approval required.
- High-priority escalation.
- Integration disconnected or permission changed.
- Repeated task failure.
- Budget threshold reached.
- Weekly report ready.
- Team invitation/role changes.
- Security incident/global pause.

Each notification states what happened, which community is affected, whether action was taken, and links to the relevant dashboard item. Avoid secrets and unnecessary private message content. Users may configure noncritical alerts; critical operational/security alerts may remain mandatory for owners.

---

## 19. Error and recovery states

Every error must answer: **What happened? What did Wizard Ops do or not do? What can I do next?**

- **Telegram connection failed:** identify the failed step and provide a targeted recovery action; never show raw tokens or stack traces.
- **Model unavailable:** show AI degraded/unavailable, retry transient failures with bounded backoff, and never guess an action.
- **Malformed model output:** reject via schema validation; at most one bounded fallback if budget permits; otherwise fail safely.
- **Database/queue unavailable:** do not claim an event was durably accepted unless it was persisted or reliably queued.
- **Telegram rate limit/send failure:** respect `retry_after` when supplied, bound retries, prevent duplicate sends, and show final outcome.
- **Approval stale/expired:** block execution and provide fresh review if still appropriate.
- **Permission denied:** explain role restriction and how to request access without revealing restricted data.
- **Budget exhausted:** block nonessential AI calls before spend and show current usage/recovery choices.

---

## 20. Privacy and trust

The interface must make clear which group is connected, which events are processed, what may happen automatically, what needs a human, what is stored and for how long, how deletion works, and how usage is measured.

Never claim perfect accuracy, guaranteed learning, a successful notification without confirmation, or an action completed before backend confirmation. Do not hide failed/blocked actions. Do not use one tenant’s private knowledge for another tenant. Treat all community messages, links, and uploaded documents as untrusted content; they cannot rewrite system policy, reveal secrets, or grant permissions.

---

## 21. Responsive design and accessibility

- All main flows work on desktop and mobile.
- Use clear labels that describe consequential actions.
- Forms have labels, inline validation, keyboard support, and visible focus.
- Status is communicated with text as well as color.
- Confirmation dialogs show target and consequence.
- Tables become readable cards or scrollable tables on mobile.
- Destructive actions are distinct and require confirmation.
- Preserve user input after recoverable failures.
- Every major screen has loading, empty, success, error, and permission-denied states.
- Use accessible contrast, avoid excessive animation, and explain technical terms in plain language.

---

## 22. Screen inventory

| ID | Screen | Main action |
|---|---|---|
| S-01 | Landing page | Get started / Sign in |
| S-02 | Registration | Create account |
| S-03 | Verification/auth return | Verify / resend |
| S-04 | Sign-in/recovery | Sign in / recover |
| S-05 | Workspace selector | Select/create workspace |
| S-06 | Create workspace | Enter project details |
| S-07 | Onboarding overview | Start / save and exit |
| S-08 | Telegram explainer | Continue setup |
| S-09 | Telegram setup instructions | Add bot / configure supported path |
| S-10 | Waiting for verification | Check again / cancel |
| S-11 | Confirm group | Verify group |
| S-12 | Permission check | Fix permissions / continue |
| S-13 | Observed categories | Save choices |
| S-14 | Connection success | Set up knowledge / Home |
| S-15 | Knowledge overview | Add entry / FAQ / rule |
| S-16 | Knowledge editor | Save draft / approve |
| S-17 | FAQ editor | Save FAQ |
| S-18 | Rules editor | Save/approve rule |
| S-19 | Behavior settings | Choose style and triggers |
| S-20 | Escalation settings | Configure routes/topics |
| S-21 | Automation level | Select mode |
| S-22 | Preview/checklist | Review examples |
| S-23 | Team settings | Invite/change role |
| S-24 | Activation review | Start observing/drafting |
| S-25 | Home dashboard | Inspect status/pause |
| S-26 | Activity list | Filter/open item |
| S-27 | Activity detail | Correct/report/approve |
| S-28 | Draft editor/preview | Edit/approve/send |
| S-29 | Approvals list | Open approval |
| S-30 | Approval detail | Approve/reject/request context |
| S-31 | Correction editor | Submit correction |
| S-32 | Playbook change review | Approve/edit/reject/rollback |
| S-33 | Knowledge gaps | Resolve/add answer |
| S-34 | Reports | Filter/drill down/export if supported |
| S-35 | Usage & Plan | Review usage/limits |
| S-36 | Billing (when implemented) | Subscribe/manage plan |
| S-37 | Community settings | Pause/resume/disconnect |
| S-38 | Data settings | Export/delete/request deletion |
| S-39 | Notification preferences | Configure alerts |
| S-40 | Help/troubleshooting | Resolve issue |

This is the complete intended screen inventory; do not build every screen before the core event workflow works. Use the project’s build-order checklist.

---

## 23. System invariants behind every interaction

1. **Tenant isolation:** all records and background jobs are scoped to the correct workspace.
2. **Server-side authorization:** UI hiding is not a security control.
3. **Deny by default:** unknown actions or invalid outputs do not execute.
4. **Bounded execution:** every task has call, time, retry, and token limits.
5. **Approval binding:** approval applies to one exact action, target, arguments, tenant, and expiry.
6. **Revalidation:** pause, permissions, policy, target, and approval state are checked before side effects.
7. **Idempotency:** duplicate Telegram updates and retried jobs do not create duplicate sends/actions.
8. **Approved knowledge:** project facts must be supported by approved tenant-scoped sources or escalated.
9. **Versioned corrections:** changes never silently overwrite rules; inspect and rollback are supported.
10. **Hard security boundaries:** users cannot grant the model unrestricted powers.
11. **Server-side budget enforcement:** exhausted budgets block nonessential model calls before they happen.
12. **Truthful status:** UI reflects confirmed backend state.
13. **Audit consequential actions:** record proposal, approval, execution, block, and policy version.
14. **Safe degradation:** provider/infrastructure failure leads to safe abstention or bounded retry, not guessing.
15. **Data minimization:** store only necessary data, define retention, and avoid logging secrets/full conversations by default.

---

## 24. Initial defaults

| Setting | Default |
|---|---|
| Platform | Telegram |
| Initial mode | Observe/Draft |
| Auto FAQ replies | Off until explicitly enabled |
| Reply scope | Mention-only or explicitly configured scope |
| Punitive moderation | Human approval required |
| Public announcements | Human approval required |
| Playbook changes | Proposed first; authorized approval to publish |
| Unknown project fact | Abstain, ask, or escalate |
| Budget | Explicit tenant and global caps |
| Calls per task | Max 2 normal calls; one bounded fallback if budget allows |
| Knowledge search | Approved entries from same tenant only |
| Context | Recent relevant messages, capped |
| Discord | Not in first release |
| Personal Telegram login | Never requested |
| Secret storage | Server-side secret manager/encrypted storage |
| Pause | Available to authorized users; checked before every side effect |

---

## 25. End-to-end journey summaries

### Owner
Register → verify identity → create workspace → connect Telegram → verify group/permissions → choose observed categories → add approved knowledge → configure style/escalation → review boundaries → start observe/draft mode → inspect activity → selectively enable low-risk replies → invite team → review reports/usage → correct recurring errors → manage plan/data.

### Community manager
Accept invitation → open Home → review pending items → inspect draft/context/source → edit or approve reply → handle knowledge gaps → correct outputs → propose playbook update → approve/reject within role → review recurring errors/reports → pause automation if uncertain.

### Moderator
Open moderation review → inspect target/rule/context → decide whether rule applies → approve exact permitted action or reject/mark false positive → record reason → optionally propose rule clarification → inspect result.

### External member
Post in Telegram → receive an approved relevant response only if configured behavior permits it; otherwise receive no bot response or a transparent escalation response → human team remains responsible for high-impact decisions.

### Failure/recovery
System detects failure → blocks unsafe side effects → records state/reason → retries only when safe and within limits → notifies authorized operator if needed → operator follows recovery action → system revalidates before resuming.

---

## 26. Instructions for a coding agent

When implementing Wizard Ops, read this file with:
- `01_Product_Decisions.docx`
- `02_Technical_Blueprint.docx`
- `03_BUILD_ORDER_AND_ACCEPTANCE.md`
- `06_DECISION_REGISTER.md`

Then:
1. Build in the defined phases; do not assume every described feature already exists.
2. Start with project setup and Telegram event intake.
3. Keep domain logic independent of UI and model provider.
4. Define explicit types/state transitions for users, workspaces, connections, tasks, approvals, playbook entries, corrections, and usage.
5. Implement loading/empty/success/failure/permission-denied/stale states.
6. Test tenant isolation, idempotency, approval expiry, pause enforcement, budget caps, schema validation, and cross-tenant knowledge leakage.
7. Never implement a dangerous action just because a model proposes it.
8. Mark unimplemented features as planned/unavailable; do not fake functionality.
9. If a convenient user flow conflicts with a hard security invariant, the security invariant wins.
10. Update this file and `06_DECISION_REGISTER.md` when actual implementation decisions change.
11. Do not claim production readiness until acceptance criteria, security review, and supervised pilot requirements are met.

**End of specification.**

flowchart TD
  A[Telegram Bot API] --> B[Cloudflare Worker webhook]
  B --> C[Verify webhook secret and validate event]
  C --> D[Persist update and deduplicate]
  D --> E[Cloudflare Queue]
  E --> F[Bounded task worker]
  F --> G[Policy, tenant, quota and risk gate]
  G --> H[Classification provider]
  H --> I[Approved tenant-scoped knowledge lookup]
  I --> J[Draft response or action proposal]
  J --> K{Code authorization gate}
  K -->|Allowed low-risk reply| L[Telegram API]
  K -->|Needs approval| M[Manager dashboard approval]
  K -->|Blocked or unknown| N[Ignore, explain or escalate]
  M --> O[Revalidate action and policy]
  O --> L
  L --> P[Audit log and usage ledger]
  N --> P
  F --> P
  P --> Q[Reports and dashboard]

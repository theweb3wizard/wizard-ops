# Security policy

## Supported version

Wizard Ops 0.2 is a supervised-beta candidate, not a production-secured infrastructure claim. Do not expose the development session stub or load customer data until the hosted release gate is complete.

## Responsible disclosure

Report suspected vulnerabilities privately to the project owner using GitHub's available private vulnerability reporting feature if enabled, or the contact route on [The Web3 Wizard website](https://theweb3wizard.xyz/). Do not disclose user data or exploit live deployments. Include safe reproducible synthetic inputs, affected version, expected behavior and mitigation suggestions.

## Principles

- Deny by default. A model, web page or group message is not authority to send or change settings.
- Keep official answers immutable with human-verified source, effective time and mandatory expiry.
- Protect tenant isolation and validate freshness before approved delivery.
- No wallet signing or custody; never ask for passwords, wallet keys, seed phrases or one-time codes.
- Hold live operations by default. No public chat scraping or dataset/model training.
- Consent, deletion and retention, encrypted data storage, key rotation, durable approval execution, paused-state behavior and recovery drills must be checked on the intended staging infrastructure.

See [technical handoff](docs/SUPERVISED_BETA.md) and [release verification](docs/RELEASE_VERIFICATION.md).

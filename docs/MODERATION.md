# Copyright moderation

[Documentation](README.md) / Moderation · 18 December 2026

The panel supports case review, evidence preservation, reasoned decisions and reversible access restrictions. A decision changes access on Aftertake. It cannot determine ownership. **Company, public copyright contact and appeal channel remain TODO.** See the [draft copyright procedure](legal/COPYRIGHT-PROCEDURE.md).

## Moderator access

Moderators need an existing non-demo account. Registration and profile settings cannot grant administrative privileges. There are no default administrative credentials.

1. Create the designated person’s account and verify their identity through a trusted channel. Signup currently lacks email verification.
2. On the intended server, open the repository root and use the exact account email. If needed, append `--data-dir "path to data directory"` to select a different database.

```powershell
node --env-file-if-exists=.env scripts/manage-moderator.mjs grant --email moderator@example.com
```

3. Reload Aftertake or sign in again to see the copyright moderation panel. The server verifies privileges on each administrative request.

To remove moderator access while keeping the account, use the same environment and email.

```powershell
node --env-file-if-exists=.env scripts/manage-moderator.mjs revoke --email moderator@example.com
```

Revocation takes effect on the next administrative request, including in an existing session. The CLI logs grants and revocations separately. Assign individual accounts and keep session tokens private.

## Review and decisions

Filter the paginated queue by status. Read the precise target, claim, declarations, private contact, available audio and history. The server does not automatically retrieve external evidence links.

Each action requires **20–4,000 characters** explaining the relevant facts and basis for the decision. Both parties receive this reason. Omit the other party’s private information. The client submits the version reviewed. A 409 conflict requires reloading the case and reading the newer decision before proceeding.

| Action | Effect |
| --- | --- |
| `review` | Opens review and preserves existing restrictions. |
| `request_information` | Records the missing information and preserves any restriction. A reply channel still needs to be established. |
| `restrict` | Hides the target and blocks stream and file access. Deleted targets cannot be restricted. |
| `restore` | Lifts only the current case’s restriction. Other restrictions stay in effect. |
| `no_action` | Closes the case. First lift any active restriction from this case explicitly. |

Restricting a **contribution** leaves the idea and other contributions visible. Restricting an **idea** hides its page and all dependent recordings. The checks cover direct audio URLs, byte ranges, HEAD requests, source downloads and returned stems or mixes. Editing the idea cannot remove a restriction. Deleting the work does not erase the case or retained evidence.

Previously downloaded files, captures and caches remain outside the API’s control. Restoring visibility grants no new license and cannot settle a dispute by itself. See [moderation contracts](API.md#copyright-moderation).

## Evidence and retention

Each notice captures a target snapshot and, where available, a private WAV identified by SHA-256 in `<DATA_DIR>/copyright-evidence/`. Evidence access requires a moderator session with the bearer header. Keep tokens out of URLs. Older notices can recover only files still available at migration.

Decisions append to the history. SQLite triggers reject updates and deletes to those rows. The server operator still controls the database, so use appropriate external safeguards if independent preservation is required.

Notices, evidence and decision histories survive target and account deletion. There is no automatic expiry. The operator must define retention periods, authority and export or deletion procedures covering history, deduplicated files and backups. Evidence consumes storage outside the published audio quotas.

## Decision delivery

An author with an existing account receives an in-app notification without the claimant’s contact details. Separate outgoing messages for the claimant and author are stored before attempted delivery. See [email configuration](EMAIL.md).

| Status | Meaning |
| --- | --- |
| `disabled` | No delivery transport configured. |
| `queued` | Prepared for sending. |
| `local` | Written to the private test outbox without external delivery. |
| `sent` | Accepted by SMTP. Inbox placement and reading remain unconfirmed. |
| `failed` | Delivery failed and can be retried from the case. |

Delivery failure leaves the decision in force. Retry pending or failed messages explicitly. A retry can process up to 50 records and skips previously sent and locally captured messages. There is no periodic delivery worker. The review contact remains `null` until the operator supplies it.

## Release checklist

- Assign the review team and backup, publish contact details and define sustainable response times.
- Set up an appeal channel, assign a reviewer and tailor the procedure to the operator.
- Verify SMTP, approve retention and test restoration without republishing restricted works.
- Establish handling for general and message reports, plus a repeat-infringement policy. The present panel handles copyright notices only.
- Introduce signup email verification and evaluate additional administrator authentication.

See [testing](TESTING.md) for coverage and remaining checks. These controls need active staffing and legal review.

# Aftertake operations and incident response

[Documentation](README.md) / Operations · 18 December 2026

This guide describes the work needed to run the service. Support staffing, automatic alerts and an approved retention policy are still pending. **Company, operator, responsible staff and contacts remain TODO.**

## Keep environments separate

| Environment | Data | Configuration |
| --- | --- | --- |
| Development | Local database and personal test recordings | `data/aftertake/` over localhost HTTP or [local HTTPS](LOCAL-HTTPS.md) |
| Automated testing | Synthetic data in temporary directories | Isolated servers and databases created by tests |
| Staging | Test accounts and recordings only | Separate domain, disk, credentials and backups |
| Production | User content | Public HTTPS, persistent disk, limited access and designated operator |

Use synthetic test fixtures instead of copying production data into QA. Exclude private messages, addresses, recordings, tokens and passwords from public screenshots, tickets and logs. Grant administrative access only to authorized staff.

## Startup checks

1. Confirm the resolved data directory, persistent mount and free disk space. Before an update, review the target schema and backwards compatibility. Starting older code against a migrated database may fail or cause data loss.
2. Start one API instance for that database. Verify `GET /api/health` returns `{"ok":true,"app":"aftertake"}`. Record the deployed version. Check public support and legal pages.
3. Check web and native origins, login and audio playback with seeking. Keep session tokens out of logs. Test a browser-visible interface on a supported workstation, including left and right selection, stereo capture and device disconnection.
4. Use two test accounts for a private message, a restricted source request and approval, an authorized WAV download and a returned mix. Verify the separate return grant, then revoke access and retry. A third account must have no access to the private chat or restricted download endpoints. Public playback remains available unless moderated.
5. Check `GET /api/auth/recovery-status`, open a fresh test link and verify all sessions expire after reset. In production, confirm real delivery through the configured [email provider](EMAIL.md).
6. Verify moderator access and refusal for an ordinary artist. Review a synthetic claim and inspect both notifications and download restrictions. Follow the [moderation procedure](MODERATION.md).

## Consistent backups

For the beta, take a complete copy **with the server stopped**.

1. Schedule a maintenance window, stop writes and close the API using this data directory.
2. Confirm that the process has exited. Copy the full directory, including `music.sqlite`, any SQLite sidecars, `audio/` and `copyright-evidence/`. A development `mail-outbox/` may contain private messages and secret links. Protect it accordingly.
3. Store the copy outside the live directory in a protected location. Keep a separate copy off the live disk to cover disk failure. Exclude backups from Git.
4. Record the application version, schema, timestamp, file count, size and verification results.
5. Restart the service and check health, sign-in, ideas and audio.

Copying only `music.sqlite` while WAL writes continue can omit recent transactions or capture a different point in time from the audio files. A live backup process needs a separate consistency design and recovery test.

**Proposed targets for operator approval** are daily backups plus one before each release, at most 24 hours of data loss and a four-hour recovery time. Confirm costs, access, retention and objectives before adopting them. Validate the targets in recovery drills. Backups can contain personal data and private conversations.

## Restore and verify

Restore to a new directory in an isolated environment first. Keep external delivery disabled during the drill. Use code compatible with the restored schema. Check SQLite integrity and foreign keys, verify referenced audio and evidence files, and exercise login, playback, permissions and chat using test accounts. Record elapsed time and results.

For a production restore, identify the latest recoverable point and quantify the changes at risk. Stop writes and preserve the current state before replacement. Reapply later deletion requests, restrictions and revoked permissions. Verify that removed works remain unavailable, including direct audio and returned tracks. Record the decision and obtain operational sign-off before reopening.

## Monitoring to configure

| Signal | Response |
| --- | --- |
| Failed health check or HTTP 5xx | Check the process, database and disk. Alert the responsible person. |
| Disk pressure | Leave headroom for database sidecars, logs and evidence. Publication quotas cover only stored audio. |
| Upload errors, 413 or 429 | Distinguish invalid formats, body size, quota exhaustion, concurrent uploads, abuse and proxy limits. |
| Memory or latency spikes | Measure two simultaneous stereo WAV uploads and downloads. Check process restarts, private staging space and proxy timeouts. |
| Repeated login failures or denied resource access | Investigate potential abuse without collecting credentials or tokens. |
| New and aging reports | Assign an owner, triage and track response time. |
| Failed, disabled or queued moderation emails | Check SMTP and retry from the case. Verify delivery status separately from the decision. |
| Backups and restores | Alert on failed backups. Run scheduled recovery drills. |
| Certificates and store access | Track renewals and designate alternate responsible staff. |

The browser accepts up to 220 MiB before conversion. Binary uploads allow up to 110 MiB of mono or stereo PCM16 WAV at 8–48 kHz and 0.1–600 seconds. Allow up to 115,408,900 bytes per binary request, including framing and metadata. Legacy audio JSON is limited to 46 MiB per request and 34 MiB decoded WAV. Other JSON routes have a 64 KiB cap.

Interrupted transfers normally remove their staging files. After an abrupt process or host failure, check the private audio directory for leftover `.aftertake-<UUID>.part` files. Stop all writers and confirm that a file is an abandoned partial upload before reclaiming its space. Never remove published WAVs or active uploads as part of this check.

The server allows two concurrent uploads per process. Budget an additional 220 MiB of disk for private `.part` files during staging. Check for abandoned files after an interruption without disturbing active transfers. Stored audio defaults to 256 MiB per artist with a 512 MiB total. See [server limits](../server/README.md#audio-and-timing).

General rate limits use process memory. [Recovery counters](EMAIL.md#request-limits-and-delivery) persist in SQLite. Check client identification behind the proxy. Use trusted edge controls and avoid relying on arbitrary internet-supplied `X-Forwarded-For` headers.

## Copyright and abuse

Follow the [copyright procedure](legal/COPYRIGHT-PROCEDURE.md). Avoid promising automatic removal on receipt of a report. A submission, an audio hash or a permission record cannot prove ownership.

For each case, record the identifier, target work or message, necessary evidence, decision, reasons, communications and appeal route. Limit access to claimant details and confidential evidence. Keep these out of public idea pages.

Blocking chat and revoking future downloads cannot remove copies already obtained or cancel existing valid CC BY permissions. Review the claim separately. For public restrictions, test direct URLs, byte ranges, HEAD requests, original WAV downloads and returned track downloads as well as the visible card.

## Technical or data incident

1. Appoint a lead. Record the time, affected services and confirmed facts.
2. Contain the incident while preserving necessary evidence. Suspend the affected feature or compromised access where appropriate.
3. Keep a minimal protected investigation record. Rotate affected credentials and revoke relevant sessions.
4. Involve the operator and legal adviser to assess notification duties and applicable deadlines.
5. Restore service in a controlled manner, verify the fix and notify relevant people through authorized channels.
6. Record the cause, impact, resolution and prevention measures. Update tests and documentation.

## Retention and deletion

The operator must approve retention rules for accounts, recordings, conversations, source and return grants, reports, logs and backups. Separate data needed to deliver the service from evidence kept for a defined purpose and data due for deletion. Retaining a specific item of evidence does not justify retaining the entire account indefinitely.

Copyright notices, target snapshots, captured evidence and decision histories survive deletion of the idea, contribution or author account. References to removed content become null. Dependent conversations, download requests and permission events can be deleted by cascade with the idea or account. Cases have no scheduled expiry. Define and implement retention, access, export and controlled deletion before release.

Align the actual deletion behavior and exceptions with the [privacy notice](legal/PRIVACY-DRAFT.md) and the App Privacy and Data safety declarations. Verify that the web account deletion procedure still works after uninstalling the app.

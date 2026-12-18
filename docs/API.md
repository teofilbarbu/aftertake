# Aftertake API contracts

[Documentation](README.md) / Integration guide · 18 December 2026

See the [server reference](../server/README.md) for startup, account and song endpoints, quotas and rate limits. This guide follows the workflow from discovering an idea through downloading a WAV, sending back a mix and managing the rights to each file.

## Client conventions

Web clients normally use the current origin. For a native build, set `VITE_API_URL` to the HTTPS API origin without a trailing `/api`. Prefix relative media URLs with that origin. Send JSON bodies with `Content-Type: application/json`. Use `application/octet-stream` for new audio uploads. Private calls require `Authorization: Bearer <token>`. Keep tokens out of URLs, logs and downloaded files.

Check the HTTP status before reading a response. Errors normally carry JSON such as `{"error":"Sign in to continue."}`. Use the status for control flow and the message for display.

| Status | Meaning |
| --- | --- |
| 200 / 201 | Request succeeded / record created. A received report still needs review. |
| 202 | Password reset request accepted. This reveals neither account existence nor inbox delivery. |
| 206 / 416 | Audio byte range served / invalid or unsatisfiable range. |
| 400 | Invalid field, required confirmation missing or unsupported transition. |
| 401 / 403 | Missing or expired session / insufficient permission, blocked interaction or disallowed origin. |
| 404 | Resource missing, moderated or unavailable to this participant. |
| 409 | State or version conflict. Reload the resource before deciding again. |
| 413 / 415 | Body or storage quota exceeded / unsupported content type. |
| 429 | Rate or upload concurrency limit reached. Retry later. |
| 503 | Password recovery unavailable or at capacity. |

## Download an idea

1. Read `GET /api/ideas/:id/download-access`. The response includes `canDownload`, `isOwner`, `request`, `requests`, `scopeVersion`, `scopeText`, `license`, `requiresAuth` and `isDemo`. Include a session when available. Only the owner sees the list of requests.
2. For a restricted idea by another artist, show the supplied scope. After explicit agreement, send `POST /api/ideas/:id/download-requests` with `{"note":"I’d like to add a guitar part.","acceptedScope":true}`. The note can contain up to 1,000 characters. The API returns `{request}`. The same pending or approved request is reused.
3. The owner sends `PATCH /api/ideas/:id/download-requests/:requestId` with `{"status":"approved","acceptedScope":true}` to approve. A pending request can also be `declined`. An approved one can be `revoked`. After a decline or revocation, the requester can apply again with fresh consent.
4. Save the WAV from `GET /api/ideas/:id/download` and the JSON receipt from `GET /api/ideas/:id/download-license`. Both endpoints enforce the same permission and support `HEAD`. The WAV response includes `Content-Type: audio/wav`, `Content-Disposition`, `Content-Length`, `Cache-Control: private, no-store` and `X-Content-SHA256`. Use authenticated fetch for private downloads.

The author can download their own idea. CC BY 4.0 ideas are publicly downloadable under that license. Demo artists cannot review requests. Restricted grants cover one copy for offline recording or editing and a credited contribution on Aftertake. External release, commercial use and redistribution require separate permission. The grant assigns neither ownership nor royalty shares. Revocation blocks future downloads through Aftertake and leaves previous copies and previously authorized uses intact.

A request identifies its requester, note, status, timestamps and agreed scope. A receipt includes `ideaId`, `title`, `author`, `license`, `sourcePath`, `sha256`, `filename`, `publishedAt`, `rightsVersion`, `scopeVersion`, `scopeText`, `grant`, `issuedAt` and `notice`. A restricted grant includes its ID, requester and approval time. Owner and open downloads have `grant:null`. New restricted requests use `aftertake-offline-collaboration-2026-12-18-v2-en`. Receipts for older agreements retain the text and version originally accepted.

The hash identifies the file. The receipt records the stated permission. Neither establishes ownership, and an authorized GET does not prove a completed transfer. Listening streams remain public and can be copied. See [music rights](MUSIC-RIGHTS.md).

## Send back a mix or a stem

Export a stereo mix containing the original or a separate part aligned to the original timeline. Choose the matching mode when calling `POST /api/ideas/:id/contributions` with a session. The following metadata example assumes the artist has confirmed their rights.

```json
{
  "title": "Guitars and keys",
  "note": "The chorus comes in at 0:42.",
  "role": "Mixing & mastering",
  "mode": "full",
  "offsetMs": 0,
  "rightsConfirmed": true
}
```

Both `POST /api/ideas` and `POST /api/ideas/:id/contributions` use the same binary format. Use the metadata for the chosen endpoint. Encode it as UTF-8 JSON without an `audioData` field. Count bytes after encoding, since a title may include non-ASCII characters. Send the unsigned four-byte length in big-endian order, the metadata bytes and the raw WAV in that order. In a browser, `wav` below is the normalized WAV Blob.

```js
function audioRequest(metadata, wav, token) {
  const json = new TextEncoder().encode(JSON.stringify(metadata));
  if (json.byteLength > 65_536) throw new RangeError('Metadata exceeds 64 KiB.');
  if (wav.size > 110 * 1024 * 1024) throw new RangeError('WAV exceeds 110 MiB.');
  const header = new DataView(new ArrayBuffer(4));
  header.setUint32(0, json.byteLength, false);
  return {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + token,
      'Content-Type': 'application/octet-stream',
    },
    body: new Blob([header.buffer, json, wav]),
  };
}
```

- `full` is a complete mix played on its own. Its offset must be zero.
- `layer` is a separate part for playback over the source. A positive offset delays the part. A negative offset skips that much of its beginning during playback. Downloads contain the unchanged stored track.
- The API accepts 0.1–600 seconds of mono or stereo 16-bit PCM WAV at 8–48 kHz. The new binary format allows 110 MiB of WAV plus up to 65,540 bytes of framing and metadata, for a maximum request body of 115,408,900 bytes. Two uploads can run concurrently per server process.
- Legacy clients may still submit JSON with an `audioData` base64 WAV data URL. These requests retain the 46 MiB body limit and 34 MiB decoded WAV limit. Use the binary format for larger files. See [file and timing limits](../server/README.md#audio-and-timing).
- A successful upload returns `201 {contribution}`. Its license comes from the source idea. The API rejects demos, closed ideas, blocked interactions and moderated material. Sending a contribution and downloading a restricted source are separate actions. Online recording does not require the offline download grant.

### Share a returned file

`GET /api/ideas/:id` includes `allowOwnerDownload` on each contribution. This is a grant flag, not a general access decision. It starts as `false` for existing and new tracks. To let the idea owner download a restricted contribution, its creator must explicitly change the flag after upload.

| Endpoint | Contract |
| --- | --- |
| `PATCH /api/ideas/:id/contributions/:trackId/download-access` | Contributor only. Send `{"allowOwnerDownload":true}` to grant or `{"allowOwnerDownload":false}` to revoke. Returns `{allowOwnerDownload}`. Repeating the same setting creates no extra decision event. |
| `GET /api/ideas/:id/contributions/:trackId/download` | Returns the stored WAV as an attachment, with its length and `Cache-Control: private, no-store`. |
| `HEAD /api/ideas/:id/contributions/:trackId/download` | Checks the same authorization and returns headers only. |

The contributor may download their own file. For another artist’s restricted contribution, only the idea owner with an active grant and no block can use this download. A source approval does not grant reciprocal access. When both licenses are `cc-by-4.0` the download is public. Attempting to grant access to an open track or to oneself returns 409. Missing, mismatched and restricted-by-moderation tracks return 404.

The return grant `aftertake-return-2026-12-18-v1` covers offline work on this collaboration. External distribution, release or commercial use requires separate permission. Changes and authorized downloads produce `return-approved`, `return-revoked` or `return-downloaded` events, including the contribution ID, parties, license, mode, scope and file hash when available. Only the source download currently offers a separate receipt endpoint.

## Private collaboration chat

| Endpoint | Request and response |
| --- | --- |
| `GET /api/conversations` | `{conversations}` for the current participant. |
| `POST /api/conversations` | A collaborator sends `{ideaId}`. An owner also supplies `artistId` to identify the collaborator. Creates or reuses `{conversation}`. |
| `GET /api/conversations/:id` | Participants receive `{conversation,messages,hasMore,nextBefore}`. |
| `GET /api/conversations/:id?before=<messageId>` | Earlier messages in this same conversation. |
| `POST /api/conversations/:id/messages` | Send `{text}`, 1–2,000 characters. Returns `{message}`. Limit 30 per user per minute. |

Each page contains up to 100 messages in chronological order. Each message includes its ID, conversation, public author, text and timestamp. Render as plain text. Conversations include the other artist, idea ID and title, latest message, timestamps, `blockedByMe` and `blockedByOther`. They omit the other artist’s email. Chat requires no download approval and grants no automatic commercial rights. The beta lacks end-to-end encryption and push notifications.

`POST /api/blocks` with `{artistId}` prevents new interactions between the two accounts in either direction, including messages, conversations, restricted downloads, new comments and contributions. Existing history remains readable to the participants. `DELETE /api/blocks/:artistId` removes only the caller’s block. Public listening and CC BY permissions remain available.

Participants can report a received message using `POST /api/message-reports` with `{messageId,reason}`. Reasons must be 3–1,000 characters. `{id,status:"received"}` confirms private storage. Repeated reports from the same participant reuse the record. Filing does not trigger deletion or notifications.

## Password recovery

| Public endpoint | Contract |
| --- | --- |
| `GET /api/auth/recovery-status` | `200 {available,delivery,tokenLifetimeMinutes:30}`. Delivery is `disabled`, `file` or `smtp`. |
| `POST /api/auth/forgot-password` | Send `{email}`. With delivery enabled, `202 {ok:true,message}` says “If an account exists for this email address, you’ll receive password reset instructions.” |
| `POST /api/auth/reset-password` | Send `{token,password}`. On success, `200 {ok:true,message}` says “Your password has been changed. Sign in again on your devices.” |

Requests receive identical responses for existing, unknown and demo accounts. Account lookup and delivery run after the response. File mode writes to a private development outbox. Disabled mode returns 503. Invalid email syntax returns 400. Rate limits apply regardless of account existence.

The single-use token contains 43 base64url characters derived from 32 random bytes. The client removes `#reset-password=…` from the URL immediately and keeps the token in form memory only. Passwords must be 10–128 characters. Invalid, expired, used or undelivered links return 400 with “This password reset link is invalid or has expired. Request a new one.”

Tokens expire in 30 minutes. The reset transaction consumes the token, changes the password, invalidates the other links and revokes all sessions. The artist must sign in again. A separate confirmation email is scheduled. See [email configuration and rate limits](EMAIL.md).

## Copyright notices without an account

`POST /api/copyright-notices` accepts these fields.

| Field | Validation |
| --- | --- |
| `ideaId` | Required, existing idea. |
| `contributionId` | Optional. Must belong to that idea. |
| `claimantName` | 2–120 characters. |
| `contactEmail` | Email syntax only. Identity is still unverified. |
| `relationship` | `owner` or `representative`. |
| `originalWork` | 10–2,000 characters identifying the original work. |
| `evidenceUrl` | Optional HTTP(S) URL, at most 2,000 characters, no embedded credentials. |
| `details` | 20–3,000 characters explaining the alleged infringement. |
| `goodFaith` and `accuracyConfirmed` | Both must be `true` after explicit confirmation. |

The API returns `201 {id,status:"received"}` and permits five submissions per connection address per minute. New notices use `aftertake-copyright-notice-2026-12-18-v2-en`. The record and claimant contact have no public read endpoint. The case retains a snapshot and, when available, a private audio copy even after deletion of the work or artist. Filing alone neither restricts content nor notifies the parties. The [copyright procedure](legal/COPYRIGHT-PROCEDURE.md) still needs company, appeal contact and retention details.

## Copyright moderation

The current account’s `user.isModerator` is available at registration, login and `GET /api/me`. Public artist records omit it. Only the [administrative CLI](MODERATION.md#moderator-access) can change this role for an existing non-demo account. The server verifies each request and checks again after reading a decision body. Revocation affects existing sessions.

| Moderator endpoint | Contract |
| --- | --- |
| `GET /api/moderation/copyright-notices` | `{notices,total,limit,offset}`. Defaults are `status=all`, `limit=20`, `offset=0`. Limit 1–100, offset a nonnegative integer. |
| `GET /api/moderation/copyright-notices/:id` | `{notice}` with claimant details, history, evidence and delivery records. |
| `POST /api/moderation/copyright-notices/:id/decisions` | `{action,reason,expectedVersion}` returns `200 {notice}` with an updated version. |
| `GET` or `HEAD /api/moderation/copyright-notices/:id/audio` | Private WAV evidence. Requires bearer authorization, returns `Cache-Control: private, no-store` and `X-Content-SHA256`. Unavailable evidence returns 404. |
| `POST /api/moderation/copyright-notices/:id/notifications/retry` | Retries up to 50 outstanding emails in that case and returns `{notice}`. |

Filter by `all`, `received` or a resulting status below. Each summary has `id`, `status`, `version`, `createdAt`, `updatedAt`, `targetType`, `targetId`, `title`, `claimantName`, `restrictionActive` and `targetAvailable`. A full record adds `claim`, `targetSnapshot`, `currentTarget` or `null`, `history`, `evidence`, `notifications` and `reviewContact:null`. Evidence metadata includes `available`, `sha256`, `bytes` and `audioUrl`. External evidence links are never automatically fetched.

The reason must be 20–4,000 characters. Both parties see it, so omit private details. Send the nonnegative integer version you reviewed. A stale version returns 409 and requires another read.

| Action | Resulting status | Effect |
| --- | --- | --- |
| `review` | `reviewing` | Preserves any restriction. |
| `request_information` | `information_requested` | Preserves any restriction. The response channel is still pending. |
| `restrict` | `restricted` | Restricts the target. Deleted targets return 409. |
| `restore` | `restored` | Lifts this case’s restriction only. A case without an active restriction returns 409. |
| `no_action` | `no_action` | Closes the case. An active restriction must first be lifted or the call returns 409. |

A restricted idea disappears from lists and detail pages. Its audio, dependent tracks, direct URLs, HEAD requests and downloads return 404. Restricting one contribution leaves the others visible. Ordinary editing cannot override restrictions. Restoring one case leaves other active restrictions intact. Previously received copies remain outside the API’s control. Moderator requests are limited to 120 per minute per moderator.

## Decision notifications

| Endpoint | Contract |
| --- | --- |
| `GET /api/me/moderation-notifications` | `{notifications,unreadCount,total,limit,offset,hasMore}`. Latest first, limit 1–100 (default 100), offset ≥0 (default 0). The unread count covers all of this artist’s notifications. |
| `POST /api/me/moderation-notifications/:id/read` | Idempotent `{ok:true}`. Unknown IDs and another artist’s notifications return 404. |

Artist notifications contain `id`, `noticeId`, `title`, `action`, `reason`, `createdAt`, `readAt` and `reviewContact:null`. They omit the claim and claimant’s address. Separate delivery records in the moderator case include `id`, `recipientType` (`claimant` or `author`), `channel:"email"`, `status`, `createdAt` and `sentAt`.

The transaction commits the decision, history, in-app alert and outgoing messages before attempting delivery. A 200 response may include `failed` or `disabled` messages. A decision attempts up to two pending messages from that case, possibly older ones. Manual retries cover `queued`, `disabled` and `failed` only. See [delivery states and operating limits](MODERATION.md#decision-delivery).

## Verification

Run `pnpm test` for the current music suite. Tests use isolated data. Validate the real SMTP provider and file saving on physical Safari and Capacitor devices separately. See [testing](TESTING.md).

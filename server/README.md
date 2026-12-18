# Aftertake server

[Documentation](../docs/README.md) · [API contracts](../docs/API.md) · [Architecture](../docs/ARCHITECTURE.md) · [Operations](../docs/OPERATIONS.md)

The local beta runs on Node.js 24 and SQLite. The active entry point is `server/index.mjs`. It loads `music-app.mjs` and the collaboration, returns, password recovery, email and moderation modules.

## Startup and configuration

From the repository root, run `pnpm dev` for Vite and the API. Run `pnpm build` followed by `pnpm start` to serve the compiled web client from `dist/`. To run just the API with local settings, use this command.

```powershell
node --env-file-if-exists=.env server/index.mjs
```

| Variable | Default | Purpose |
| --- | --- | --- |
| `HOST` | `127.0.0.1` | HTTP bind address. `0.0.0.0` listens on all interfaces for LAN or hosted access. |
| `PORT` | `3001` | HTTP port. |
| `DATA_DIR` | `data/aftertake` | Private SQLite database and sidecars, `audio/`, `copyright-evidence/` and optional `mail-outbox/`. |
| `CORS_ORIGINS` | Empty | Comma-separated list of additional exact origins. |
| `SEED_DEMO` | Enabled | Set to `false` to skip inserting fictional examples. Existing built-in examples can still receive updated metadata. |
| `MAIL_MODE` | `disabled` | Also supports `file` in development and `smtp`. |
| `PUBLIC_APP_URL` | Unset | Required when delivery is enabled. Use the fixed HTTPS web base URL in production. |
| `MAIL_FROM` | Unset for SMTP | One authorized sender. The file-mode default is `aftertake@localhost.test`. |
| `SMTP_HOST`, `SMTP_PORT` | Required host, port `587` | SMTP service details. |
| `SMTP_SECURE` | `true` on port 465, otherwise `false` | Immediate TLS or required STARTTLS. Both verify certificates. |
| `SMTP_USER`, `SMTP_PASS` | Unset | Set together in server secrets. Keep them out of `VITE_*` variables. |

HTTP(S) origins on `localhost`, `127.0.0.1` and `[::1]` plus `capacitor://localhost` are allowed locally. For LAN testing add the entire page origin, including the Vite port, even when using a proxy. The entry point adds `RENDER_EXTERNAL_URL` when set. Headers supplied by clients cannot extend this list. CORS controls origins. Each private operation also checks permissions in the API.

Keep `DATA_DIR` outside `dist/` and `public/`. User audio is served at relative URLs under `/uploads/audio/`. Native clients prefix these with the API origin. Private evidence requires moderator authorization and the outbox has no public route. [Email configuration](../docs/EMAIL.md) runs at startup without contacting a provider.

## Accounts and sessions

Use JSON with `Content-Type: application/json`. Private routes require `Authorization: Bearer <token>`. The API returns errors as `{error}` with the appropriate HTTP status. See [client conventions](../docs/API.md#client-conventions).

| Endpoint | Contract |
| --- | --- |
| `GET /api/health` | Public. Returns `{ok:true,app:"aftertake"}`. |
| `POST /api/auth/register` | Public. Send `{displayName,email,password,acceptTerms:true}` to create an account. Returns `201 {token,user}`. |
| `POST /api/auth/login` | Public. Send `{email,password}` to create a session. Returns `200 {token,user}`. |
| `POST /api/auth/logout` | Revokes the caller’s session. |
| `GET /api/me` | Returns `{user}` including the owner’s email, profile, saved and liked IDs and `isModerator`. |
| `PATCH /api/me` | Updates `displayName` (2–60 characters), `bio` (up to 600), `location` (up to 80) or `roles` (up to six). |
| `DELETE /api/me` | Requires `{password}`. Removes the account, sessions and dependent content, including other artists’ contributions to removed ideas. |

Passwords contain 10–128 characters and use salted scrypt hashes. Session tokens expire after 30 days and are stored as hashes on the server. Public artist records omit email and moderator privileges. Only the [administrative CLI](../docs/MODERATION.md#moderator-access) can designate moderators. Profile roles confer no administrative access.

[Password recovery](../docs/API.md#password-recovery) includes `GET /api/auth/recovery-status`, `POST /api/auth/forgot-password` and `POST /api/auth/reset-password`. Reset links are single-use, expire in 30 minutes and revoke all sessions on success. Registration still lacks email verification.

## Ideas and contributions

| Endpoint | Contract |
| --- | --- |
| `GET /api/ideas` | Public `{ideas}`. Filters include `q`, `genre` and `role`. Search ignores case and diacritics. Filters recognize old Romanian and current English preset labels. |
| `GET /api/ideas/:id` | Public `{idea,contributions,comments}` with visible tracks only. |
| `POST /api/ideas` | Signed-in artist. Creates a recording and returns `201 {idea}`. |
| `PATCH /api/ideas/:id` | Owner only. Change title, description or status (`open`, `in-progress`, `closed`). The license is fixed at publication. |
| `DELETE /api/ideas/:id` | Owner only. Removes the idea and dependent contributions, comments, relationships and audio files. |
| `POST /api/ideas/:id/contributions` | Signed-in artist. Creates a layer or mix and returns `201 {contribution}`. Demos and closed ideas reject submissions. |
| `DELETE /api/ideas/:id/contributions/:trackId` | Contributor only. Deletes this track and frees its audio storage. |
| `POST /api/ideas/:id/comments` | Signed-in artist. Send `{text}` for a public comment of 1–2,000 characters. |
| `PUT /api/ideas/:id/save` | Send `{saved:boolean}` to update `{savedIds}`. |
| `PUT /api/ideas/:id/like` | Send `{liked:boolean}` to update `{likedIds,likeCount}`. |
| `POST /api/reports` | Send `{ideaId,reason,details}` to file a private report. Returns `{id,status:"received"}`. |

Send a WAV together with metadata. An idea requires `title` (2–100 characters), `description` (5–2,500), `genre` (1–40), `license` (`restricted` or `cc-by-4.0`) and `rightsConfirmed:true`. Optional fields are `bpm` (30–300), `key`, `mood` and `neededRoles` (up to six). A contribution requires `title` and `rightsConfirmed:true`. It can include `note` (up to 2,000 characters), `role`, `mode` and `offsetMs`. The API inherits the idea’s license. New account and publication confirmations record a timestamp and `aftertake-2026-12-18-collaboration-v3-en`. Older confirmations remain unchanged.

## Audio and timing

Both publishing endpoints accept `Content-Type: application/octet-stream`. Send a four-byte unsigned big-endian metadata length, then that many bytes of UTF-8 JSON metadata without `audioData`, then the raw WAV. The [client example](../docs/API.md#send-back-a-mix-or-a-stem) shows how to build this body. Older clients may still send `application/json` with `audioData` set to a base64 WAV data URL.

The client can reuse a standard 44-byte-header PCM16 WAV without re-encoding. It converts other supported audio locally. The server stages binary uploads as private `.part` files outside public routes. It validates RIFF/WAVE structure, PCM format, byte alignment, duration and rights before publishing. It rejects unsupported chunks and derives a 64-bin waveform from both channels where present. Keep original sessions and higher-resolution stems separately.

| Limit | Value |
| --- | --- |
| Input file before browser conversion | Up to 220 MiB, browser-supported audio |
| Normalized WAV | 0.1–600 seconds, 16-bit PCM, one or two channels, 8–48 kHz |
| Binary upload | WAV up to 110 MiB, metadata up to 65,536 bytes, plus a four-byte length prefix. Maximum body 115,408,900 bytes. |
| Legacy audio JSON | 46 MiB for the whole request body, up to 34 MiB decoded WAV |
| Other JSON request bodies | 64 KiB |
| Simultaneous audio body reads | Two per process |
| Default stored audio | 256 MiB per artist, 512 MiB total |

A ten-minute 48 kHz stereo WAV with a 44-byte header occupies 115,200,044 bytes. Artist quotas combine ideas and contributions. At this size the default limits fit two tracks per artist and four across an otherwise empty instance. Leave additional space for concurrent staging, SQLite and moderation evidence.

`mode:"full"` is the default and requires zero offset. `mode:"layer"` accepts an integer offset in milliseconds between `-(trackDurationSeconds - 0.1) * 1000` and `ideaDurationSeconds * 1000`, with an absolute cap of 600,000. Negative offsets skip the beginning of the layer. Positive offsets delay it. Playback leaves stored samples unchanged.

`GET` and `HEAD` on `/uploads/audio/<id>.wav` and `/audio/demos/<asset>.wav` support single byte ranges, including suffixes. Responses use `Accept-Ranges: bytes`, 206 for valid partial requests and 416 for invalid ones. Public playback also applies to restricted collaborations. Moderation can remove access to the stream. File serving checks canonical paths, but these checks provide no malware scan.

## Download permissions and chat

- [Source download](../docs/API.md#download-an-idea) uses `GET /api/ideas/:id/download-access`, `POST /api/ideas/:id/download-requests` and owner decisions through `PATCH /api/ideas/:id/download-requests/:requestId`. Approved artists, owners and open-license listeners can retrieve the WAV at `/download` and the JSON receipt at `/download-license` under that idea.
- [Returned audio](../docs/API.md#share-a-returned-file) uses `PATCH /api/ideas/:id/contributions/:trackId/download-access` with `{allowOwnerDownload:boolean}`. Only that contributor may grant or withdraw permission. `GET` and `HEAD` on `/api/ideas/:id/contributions/:trackId/download` check this grant separately. The contributor retains access to their own file. CC BY downloads are public.
- [Private chat](../docs/API.md#private-collaboration-chat) works without download approval. It supports participant-only history, blocking and private reports. Deleting the idea or account can cascade to dependent requests, permission events, conversations and message reports.
- Demo practice stays local. Saving a practice recording never creates a contribution to a demo.

## Moderation and notifications

[Public copyright notices](../docs/API.md#copyright-notices-without-an-account) identify an idea or contribution. [Moderator endpoints](../docs/API.md#copyright-moderation) handle case review, evidence, decisions, restriction and restoration. [Notifications](../docs/API.md#decision-notifications) separate artist alerts from email delivery. A decision can succeed with a failed email.

Cases, original IDs, snapshots, history and private evidence survive deletion of the artist or work. Foreign keys to deleted content become null. The server migrates early cascade schemas transactionally. The operator must define retention and handling of disputes before release. General and message reports are outside the copyright panel.

## Request limits and release checks

Most counters use one-minute windows in process memory. Limits include 20 authentication attempts per connection address and 12 per email, 10 ideas, 15 contributions, 30 comments, eight reports and five account deletion attempts per artist, and 120 administrative requests per moderator. Source download requests allow 12 per artist, decisions 30 and download checks 60. Recovery counters persist in SQLite over 30-minute windows. See [recovery limits](../docs/EMAIL.md#request-limits-and-delivery).

The server uses the socket address. Several clients may share a proxy address. Test these limits at the hosting edge and measure memory under concurrent uploads. Run `pnpm test` for `tests/music*.test.mjs`. See [testing](../docs/TESTING.md) and [release readiness](../docs/RELEASE.md) for physical-device checks, operator details, verified SMTP, HTTPS, backup and restoration.

# Transactional email and password recovery

[Documentation](README.md) / Email · 18 December 2026

Aftertake sends a password reset link to the address on the account. Production needs a verified sending domain and an SMTP provider. **Company and official contact remain TODO.** Signup email verification is still pending and must be addressed separately.

## Delivery modes

| `MAIL_MODE` | Behavior |
| --- | --- |
| `disabled` (default) | Recovery is unavailable. Requests return HTTP 503. |
| `file` | Development only. Messages stay in the private `<DATA_DIR>/mail-outbox/` directory. External delivery is off. Starting with `NODE_ENV=production` rejects this mode. |
| `smtp` | Sends mail through SMTP with TLS and certificate verification. |

`GET /api/auth/recovery-status` exposes only `available`, `delivery` and `tokenLifetimeMinutes`. The response omits addresses, provider configuration, messages and tokens.

## Local testing

Set these values in the local `.env` and restart the API.

```dotenv
MAIL_MODE=file
PUBLIC_APP_URL=http://127.0.0.1:5173
```

1. Register a test account. Open the sign-in form and choose **Forgot your password?**
2. Request a reset. Read the newest matching JSON file in `data/aftertake/mail-outbox/` locally. Open the link in its `text` field.
3. Choose a new password and sign in again. Confirm the old link, old password and previous sessions all fail.
4. Repeat with an unknown address. The response should be identical without creating a message.

Outbox files contain addresses and secret links. Keep `data/` out of Git and outside `dist/` and `public/`. The server rejects a file outbox inside the configured static directory. It requests POSIX permissions `0700` for new directories and `0600` for messages. On Windows, restrict directory access to the intended accounts. Remove test mail after verification. Never publish or attach it to bug reports. The API has no public outbox endpoint.

On a phone, `127.0.0.1` means the phone itself. Set `PUBLIC_APP_URL` to an accessible [HTTPS test address](LOCAL-HTTPS.md) with a certificate trusted by the device. Recovery opens the web client. Native universal links and app links are unnecessary for this flow.

## Production SMTP

Set these placeholders in the hosting platform’s server secrets, replacing all example values.

```dotenv
NODE_ENV=production
MAIL_MODE=smtp
PUBLIC_APP_URL=https://app.example.com
MAIL_FROM=accounts@example.com
SMTP_HOST=smtp.example.com
SMTP_PORT=587
SMTP_SECURE=false
SMTP_USER=REPLACE_WITH_SMTP_USERNAME
SMTP_PASS=REPLACE_WITH_SMTP_PASSWORD
```

Use one provider-authorized address for `MAIL_FROM`. Set `SMTP_USER` and `SMTP_PASS` together, or omit both for a separately managed relay. Keep credentials out of `VITE_*` variables and version control.

On port 587, `SMTP_SECURE=false` requires a STARTTLS upgrade before authentication and delivery. On port 465 use `SMTP_SECURE=true` for immediate TLS. The transport requires TLS 1.2 or higher, verifies certificates and sets 10-second connection and greeting timeouts plus a 20-second socket inactivity timeout. Startup validates the configuration without connecting or sending. See [Nodemailer SMTP](https://nodemailer.com/smtp).

Use the fixed HTTPS web base URL for `PUBLIC_APP_URL`, including the base path if needed. Credentials, query strings and fragments are rejected. Development also accepts HTTP on loopback. Incoming request headers cannot choose the reset link origin.

Before release, verify sender and DNS configuration with the provider, including SPF, DKIM and DMARC. Record the provider, processing region, retention and data-processing arrangement in the privacy documentation. Test inbox and spam placement using controlled addresses on multiple services. Monitor errors and sender reputation. Set access and retention rules for provider logs, and disable request body logging for recovery endpoints and proxies.

## Request limits and delivery

`POST /api/auth/forgot-password` receives `{email}`. When enabled, it returns the same 202 response for real, unknown and demo accounts before scheduling the lookup and delivery. Failed delivery leaves the link unusable and logs only an event code. Invalid input returns 400, rate limiting 429, and disabled delivery or a full queue 503.

| Operation | Limit per 30 minutes |
| --- | --- |
| Request a reset | 10 per connection address and 3 per email |
| Submit a new password | 20 attempts per connection address |

SQLite persists counters with hashed keys. Treat those keys as sensitive. The server uses the socket address and ignores client-supplied forwarding headers. Behind a reverse proxy, check shared-limit effects and apply real client address controls at the trusted edge.

`POST /api/auth/reset-password` receives `{token,password}`. Passwords must contain 10–128 characters. Each token uses 32 random bytes, encoded as base64url. SQLite retains only its SHA-256 hash. It expires 30 minutes after creation and works once, only after the transport accepts the message. The email link carries `#reset-password=…` in the URL fragment. The web client strips it immediately and keeps it in form memory. Exclude it from analytics and local storage.

After deriving the new scrypt hash, the server rechecks the token and expiry inside a transaction. The new password, consumption of the token, revocation of all sessions and invalidation of other links commit together. The artist signs in again. Login also rechecks the password hash after asynchronous verification to reject stale credentials during a concurrent reset. A separate confirmation email omits both password and token. See the [OWASP Forgot Password Cheat Sheet](https://cheatsheetseries.owasp.org/cheatsheets/Forgot_Password_Cheat_Sheet.html).

The recovery queue holds up to 32 jobs in memory. Token states `pending`, `sent` and `failed` persist in SQLite. There is no automatic retry. If shutdown interrupts delivery, a pending link remains unusable and the artist must request a new one. Confirmation email failure cannot undo the reset. Expired records are removed when another link is generated. Include them in retention planning. Before scaling, provide a durable queue and operational monitoring.

[Moderation email](MODERATION.md#decision-delivery) has separate persistent delivery records and manual retries. SMTP acceptance alone cannot verify inbox delivery or reading.

## Automated checks

```powershell
node --test tests/music-mail.test.mjs tests/music-recovery.test.mjs
```

Tests use synthetic accounts, temporary databases and injected transports. A loopback SMTP server verifies that the real transport refuses a connection without STARTTLS before sending credentials or mail. These tests avoid external delivery and leave the application database untouched.

# Hosting Aftertake

[Documentation](README.md) / Hosting · [Release plan](RELEASE.md) · [Operations and backups](OPERATIONS.md)

The local `render.yaml` defines a single Node.js web service with an API and a persistent disk. Hosting still requires a separate deployment. No service, public address or paid resource is created by editing this file.

## Prepared configuration

| Setting | Value in the project |
| --- | --- |
| Service | `aftertake` |
| Source | [teofilbarbu/aftertake](https://github.com/teofilbarbu/aftertake) |
| Blueprint branch | `main`. Publish the tested code to the chosen deployment branch before deploying. |
| Runtime | Node.js 24.22.3 from `.node-version` and pnpm 11.25.0 from `package.json` |
| Region and plan | Frankfurt, `0.5c-512mb` |
| Build | Enable Corepack, install with the frozen lockfile and development dependencies, run the Aftertake tests, then build with TypeScript and Vite. |
| Start command and health endpoint | `node server/index.mjs` and `/api/health` |
| Disk | `aftertake-data`, 1 GB, mounted at `/var/data` |
| Data directory | `/var/data/aftertake` |
| Database and audio | `/var/data/aftertake/music.sqlite` and `/var/data/aftertake/audio/` |
| New database | `SEED_DEMO=false` skips sample projects. |
| Email | `MAIL_MODE=disabled` until SMTP is configured and tested. |
| Automatic deployment | Off. Deploy manually. |

Confirm that the configured plan is available and review the current quote before enabling paid resources. See the [Render Blueprint specification](https://render.com/docs/blueprint-spec).

## Deployment checklist

1. Run `pnpm test` and `pnpm build`. Verify authentication, collaboration and the [offline mix workflow](API.md#send-back-a-mix-or-a-stem). Select the tested commit on your deployment branch.
2. Sign in to Render with the intended GitHub account. Grant the integration access to the repository. Local Git sign-in and Render’s repository authorization are separate.
3. Create the Blueprint from `render.yaml`. Confirm the branch, service, region, disk and cost before activation.
4. Check build and startup logs. On the assigned HTTPS origin, `GET /api/health` should return `{"ok":true,"app":"aftertake"}`. The project does not reserve a subdomain.
5. With two test accounts, publish a restricted idea. Request and approve the WAV, save the receipt, then send back a mix. Verify that the owner can download the restricted mix only after the contributor grants access. Check revocation in both directions. Use a third account to verify that protected download routes and private conversations stay unavailable to outsiders. Public listening streams remain available unless moderated.
6. Verify playback and seeking, login on another device, reporting, account deletion and persistence across a service restart. Use test content and verify moderation restrictions after the restart.

Keep local databases, artists’ files, `.env`, tokens, passwords and signing keys out of Git. A new service starts with its own data. Deploying the code leaves local content on the computer.

## Web, API and devices

The service binds to `HOST=0.0.0.0` on the platform’s `PORT`. The entry point adds `RENDER_EXTERNAL_URL` to the allowed origins. For web hosting on the same origin, leave `VITE_API_URL` empty so requests use relative `/api` and `/uploads/audio` paths.

For a custom domain, configure DNS, complete verification and check certificate status in Render. Add the exact HTTPS origin to `CORS_ORIGINS`. See [Render custom domains](https://render.com/docs/custom-domains).

For iOS and Android, set `VITE_API_URL` to the real HTTPS API origin without a trailing `/api`. Remove `CAPACITOR_SERVER_URL` and `CAPACITOR_ALLOW_HTTP` before rebuilding and syncing the native projects. Devices must use the same server to share an account. See [mobile builds](MOBILE.md).

## Persistence and migration

Keep all runtime data on the mounted disk. Files outside it can disappear on restart or redeployment. The configuration uses one instance for SQLite and audio storage. Review [Render persistent disks](https://render.com/docs/disks) before changing the mount or plan.

Local Aftertake data defaults to `data/aftertake/`. Before migrating an existing installation, back up its data. Follow the [backup and restore procedure](OPERATIONS.md#consistent-backups).

## Audio capacity

The proposed 1 GB disk is a starting point. The API limits published audio to 256 MiB per artist and 512 MiB in total by default. A ten-minute stereo WAV at 48 kHz and 16 bits occupies 115,200,044 bytes with a standard header. Four such files nearly fill the total publication quota. Deleting ideas or contributions frees the associated publication storage. Allow additional room for two concurrent private `.part` uploads, SQLite sidecars, logs, backups and private copyright evidence.

The browser accepts supported files up to 220 MiB before conversion. The binary upload endpoints accept up to 110 MiB of normalized PCM16 WAV per file, 0.1–600 seconds, mono or stereo at 8–48 kHz. Account for 65,540 bytes of metadata and framing above the WAV limit. Check every proxy and timeout against a **115,408,900-byte request body**. Legacy JSON audio requests retain a 46 MiB body limit and a 34 MiB decoded WAV limit. Ordinary JSON remains limited to 64 KiB.

Measure process memory and response times under two simultaneous large uploads on the selected plan. Test transfers, seeking and restricted download authorization through the deployment proxy. Evaluate object storage and a managed database before scaling beyond one instance. Independent instances writing to separate local directories would diverge.

## Before public release

- Configure [SMTP and the public web URL](EMAIL.md) and check real deliveries. Test signup and reset separately. Signup email verification is still pending.
- Use the [moderation CLI](MODERATION.md#moderator-access) only for designated accounts. Assign staff, publish the appeal route and finalize the terms, privacy notice and retention plan. **Company, operator and public support and copyright contacts remain TODO.**
- Review [music rights](MUSIC-RIGHTS.md), the [copyright procedure](legal/COPYRIGHT-PROCEDURE.md) and [incident response](OPERATIONS.md). Verify access rules, proxy handling, operational limits, alerts, backups and restoration.
- Test the release on physical iPhone and Android devices, including microphone access and saving downloads. Web deployment and store submissions are separate release steps.

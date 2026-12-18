# Aftertake architecture

[Documentation](README.md) / Architecture · 18 December 2026

A React and TypeScript client runs in the browser and in the iOS and Android Capacitor projects. One Node.js process serves the API, SQLite database and audio files. In production it also serves the built web client. Audio conversion happens on the artist’s device.

```mermaid
flowchart LR
  Input[Microphone or audio interface] -->|Artist permission| Capture[Web Audio and MediaRecorder]
  Capture -->|Local preview| Client[Web or Capacitor client]
  Client -->|Explicit publish| API[Node.js API]
  API --> DB[(SQLite)]
  API --> Files[PCM WAV files]
  API --> Web[Web build in dist]
  API --> Mail[SMTP or private test outbox]
  API --> Evidence[Private copyright evidence]
  API -->|Authorized WAV download| DAW[Artist recording software]
  DAW -->|Export stem or mix| Client
```

Vite on port 5173 proxies API and audio requests to port 3001. [Local HTTPS](LOCAL-HTTPS.md) can also use port 5174. In production the hosting proxy terminates TLS and Node listens on the platform’s assigned port. Native clients use the HTTPS origin configured in `VITE_API_URL`.

## Code map

| Area | Main files | Responsibilities |
| --- | --- | --- |
| Interface | `src/music/`, `src/music.css`, `src/music-vector.css` | Idea browsing, accounts, publishing and visual design |
| Inputs | `AudioInputPicker.tsx`, `audio-input.ts` | Device discovery, exact selection, channel routing and cleanup |
| Recording | `AudioRecorder.tsx`, `recording.ts`, `recording-browser.ts` | Countdown, recorded takes, interruptions and browser resources |
| Audio | `audio.ts`, `preview-track.ts`, `LayerPlayer.tsx`, `PracticeSession.tsx` | WAV preparation, synchronized playback and local practice |
| Client API | `src/music/api.ts`, `types.ts` | Sessions, requests, downloads, media URLs and TypeScript contracts |
| Server | `server/index.mjs`, `server/music-app.mjs`, `server/music-audio.mjs` | Startup, authentication, binary uploads, WAV validation, routing and storage |
| Collaboration | `server/music-collaboration.mjs`, `server/music-returns.mjs` | Source and return grants, event records, conversations, blocking and claims |
| Moderation | `server/music-moderation.mjs`, `scripts/manage-moderator.mjs` | Moderator access, evidence, decisions and notifications |
| Recovery | `server/music-recovery.mjs`, `server/music-mail.mjs` | Expiring tokens, session revocation and email delivery |
| Configuration | `.env.example`, `vite.config.ts`, `capacitor.config.ts`, `render.yaml` | Local development, native builds and hosting |
| Tests | `tests/music*.test.mjs` | API, HTTPS configuration and simulated audio hardware and recording sessions |

## From interface to contribution

1. **Find inputs** lists browser-visible microphones and interfaces. If names are hidden, this action may briefly request microphone access. Discovery discards the probe stream and stops its tracks. The list can update on device changes or manual refresh. Device names and IDs stay on the client.
2. **System default** lets the OS and browser pick the input. Choosing a device requests its exact ID. A missing or unconfirmed device requires the artist to reconnect or select another input. **Auto** requests stereo when possible. Left, right and stereo selection require a confirmed two-channel pair. Left or right routes the chosen side to a mono recording bus.
3. Channel numbers refer to the pair exposed by the browser. Hardware-specific routing, exclusive drivers and additional inputs may require configuration in the operating system or recording software. For an unavailable input, record in a DAW and import the exported WAV.
4. The recorder requests capture without echo cancellation, automatic gain control or noise suppression. Browser and hardware support vary. After the countdown, the reference plays to the artist’s headphones. It stays outside the digital capture path. The artist can preview, retake or keep the separate part. The browser’s recording codec and hardware affect quality and timing.
5. The client accepts imports up to 220 MiB. A standard mono or stereo PCM16 WAV with a supported rate and a 44-byte header can pass through without decoding or re-encoding. For other files, the client decodes audio locally and prepares PCM16 WAV at a recognized WAV rate or 48 kHz. Imports longer than 600 seconds are rejected. Only a live take with up to two seconds of extra recorder or codec tail may be trimmed to 600 seconds. Keep the original high-resolution session.
6. On explicit publication the client sends [metadata and binary audio](API.md#send-back-a-mix-or-a-stem). The API streams the WAV to a private `.part` file and reads it in small windows to derive duration and a waveform. Before publishing, the server verifies the session again, checks permissions and quotas and assigns a generated filename. The binary path accepts 0.1–600 seconds and up to 110 MiB of WAV. Legacy JSON uploads are capped at 46 MiB per body and 34 MiB of decoded WAV. Practice recordings on demos stay local.
7. For a `layer` the player aligns the part to the idea using `offsetMs`. Standard PCM16 sources are read in eight-second blocks and scheduled against a shared Web Audio clock. For compressed takes, the browser decodes the whole file. For `full` it plays the complete mix alone at offset zero. The server stores each file separately. It creates neither a master nor a royalty agreement.

## Permission and storage boundaries

The private directory `data/aftertake/` contains `music.sqlite`, SQLite sidecars and `audio/`. It is excluded from Git. Startup refreshes only the known fictional ideas, leaving artist content and earlier consent versions intact.

Passwords use salted scrypt. The server retains hashes of session tokens with their expiration times. The client stores its bearer token in local storage and sends it in `Authorization`. Native Keychain and Keystore integration is still pending. Authorization is enforced on the API for each private operation.

Public author information and listening streams are accessible to visitors unless moderated. Restricted collaboration controls permitted uses and official WAV downloads. Anyone with stream access can still capture audio. See [music rights](MUSIC-RIGHTS.md).

The original author can approve individual source downloads. A contributor controls the separate `allowOwnerDownload` grant on a returned track. Existing contributions receive a default of false through an additive SQLite column. CC BY works retain open access. [API contracts](API.md) describe scope versions, blocking and event records. Hashes identify files, while the database records who granted permission and when. Operators retain control over the database.

Only participants can access chat through the API. Messages are stored by the operator without end-to-end encryption. Blocking prevents new interactions, including private messages and restricted downloads. Requests, permission events, conversations and message reports can be removed by cascade when their parent records are deleted.

[Copyright cases](MODERATION.md) have separate retention. Content references become null on deletion, but original IDs, snapshots, claims, available private audio evidence and decision histories survive. A transactional migration upgrades older cascade schemas. Each case can independently restrict an idea or contribution. Restriction checks include playback URLs and both download directions. Automatic expiry and administrative export, deletion and litigation-hold procedures are still pending.

## Operations

- Run one instance with persistent storage. Before scaling, evaluate a managed database, object storage, background processing, pagination and distributed limits. General counters live in memory. Recovery counters live in SQLite.
- [Password resets](EMAIL.md) use a configured web origin, single-use 30-minute tokens and atomic revocation of sessions and other links. SMTP verifies TLS certificates. Development file delivery is disabled in production. Moderation delivery records persist and support manual retries.
- The service worker caches only the offline page and icon. API responses, accounts and uploaded audio stay out of Cache Storage. Offline editing, offline messaging, push notifications, signup email verification and royalty distribution are outside the current beta.

Review [operations](OPERATIONS.md), [testing](TESTING.md) and [release readiness](RELEASE.md) before making a local installation public.

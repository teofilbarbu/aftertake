# Aftertake beta testing and evidence

[Documentation](README.md) / Testing · [Release plan](RELEASE.md) · [Device setup](MOBILE.md)

Updated 18 December 2026.

## What has been checked

| Check | Evidence | Limits |
| --- | --- | --- |
| Ten-minute release candidate, 18 December 2026 | All **113 music tests** passed, including 14 session and 14 input/adapter tests. TypeScript, Vite build and both Capacitor syncs passed. | Simulated recorder clock and inputs. Native packages still need physical testing. |
| Maximum-size stereo round trip | Generated one ten-minute, 48 kHz, stereo PCM16 fixture (115,200,044 bytes). Passed it through the client file preparation and binary encoder. Uploaded an idea and a full mix to the real API. Both authorized downloads matched the input SHA-256. Verified the last right-channel sample through a ranged preview. | Isolated loopback Node server and temporary SQLite database. This exercised the client modules under Node, without a hardware recording, public proxy or physical mobile device. |
| Duration boundary | Both the client and the binary API refused 600 seconds plus one stereo frame. The audio directory retained just the two accepted files. | Imported files are never silently trimmed. Only in-app recordings have a bounded codec-tail allowance. |
| Earlier integrated checks on 18 December 2026 | All 100 music tests passed. The English web build and both Capacitor syncs passed. | Historical baseline before the ten-minute binary upload change. Native builds and store distribution remain pending. |
| Earlier three-minute transfer | A generated three-minute, 48 kHz, 16-bit stereo WAV (34,560,044 bytes) returned the same SHA-256 after upload and authorized download. | Historical transfer test under the previous file limits. It did not exercise the ten-minute path. |
| Earlier full mix in the browser | A fictional collaborator opened an approved idea, chose **Return a mix**, imported a two-second 48 kHz stereo WAV, posted a full mix and enabled then revoked access. The idea showed one contribution. The recorder fit a 390 × 844 viewport with stereo selected. | Synthetic audio and a temporary server. No microphone or physical hardware was activated. The permission wording was polished after this run. |
| Earlier recorder and audio inputs | 22 tests passed on 18 December, including 12 session tests and 10 input and routing tests | Simulated devices, media graph, timers and browser events |
| Earlier local HTTPS | 7 tests passed after translating the setup commands | Explicit test trust in a loopback client. Real iPhone trust and permissions remain unverified. |
| Previous integrated baseline | 85 tests passed before the new interface and mix changes, including 18 backend, 11 collaboration, 7 HTTPS, 12 recording, 13 moderation and 24 recovery and email tests | Historical evidence only. Run the entire current suite for each release. |
| Earlier browser checks | Two fictional artists, a shared idea, Web Audio playback, private chat, permission approval, file downloads, moderation and recovery screens | Isolated test data. Retest on physical devices. |
| Earlier responsive checks | Vector UI and studio reviewed at 1280 px and 390 × 844 px | Simulated browser sizes |
| Earlier web and native preparation | Web build and Capacitor sync passed. JSON, XML, plist, SVG, service worker syntax and icon dimensions were checked. | Sync copies assets and configuration. It does not compile or sign packages. |
| Physical microphone, PC interface, iPhone, Android and native packages | **Hardware validation pending** | No claim of driver compatibility, measured recording latency, native save behavior or signed APK, AAB or IPA delivery |

## Run the checks

From the repository root, use Node 24 and the project's pinned pnpm version. The first command runs all `tests/music*.test.mjs` files. Use the other commands for targeted checks and build verification.

```powershell
pnpm.cmd test
node --test tests/music-recording.test.mjs tests/music-input.test.mjs
node --test tests/music-mix.test.mjs tests/music-collaboration.test.mjs
pnpm.cmd build
pnpm.cmd exec cap sync
```

Tests use temporary directories and fictional data. A local HTTP test blocked with `EACCES` in a restricted environment is inconclusive. Rerun where loopback is permitted. The web build checks TypeScript and creates production assets. Native compilation, signing and installation are separate checks.

Record the revision, date, hardware, driver, browser or WebView version, OS, steps, result and issue reference for each release scenario. Keep any credentials, raw reports and private evidence out of screenshots and Git. Mark untested cases explicitly.

## PC interface and mobile recording

Use [device setup](MOBILE.md) and a disposable test session. Record test tones you control. Keep the headphone level comfortable. Run the same checks on a PC with a built-in microphone, an external USB microphone, and a two-channel interface. Include an interface with more physical inputs if available. On iPhone and Android, check the browser and the bundled app separately.

| Scenario | Expected behavior |
| --- | --- |
| Open **Try a live take** on a demo | No permission prompt or live capture on mount. No account needed. |
| Choose **Find inputs** and grant access | Only browser-visible audio inputs are listed. A temporary microphone stream may open for labels. It closes promptly, including on failure, cancellation and a late permission grant. |
| Deny access, then retry | Clear English recovery steps and no active recording. The input list or recording can be retried after changing permission. |
| Connect an interface before and after opening the list | The list refreshes when the browser signals a device change. **Refresh inputs** also works. New devices do not silently replace the selected source. |
| Select a named USB interface while a laptop microphone is the system default | Play a signal only through the interface. Check the displayed name, meter, solo preview and saved track. The laptop microphone must not be used. |
| Choose **Auto** on a mono input | Recording starts without requiring stereo. Confirm a clean centered take. |
| Route different test signals to left and right | **1 · Left mono** captures only the left signal centered. **2 · Right mono** captures only the right signal centered. **1 + 2 · Stereo** preserves their separation. Check the actual saved file in a DAW. |
| Request an explicit side on a mono-only device | The app reports an unavailable channel pair and suggests **Auto**. It must not substitute a silent or downmixed track. |
| Use a driver available only in the DAW | Check the OS recording devices and interface mixer. Document what the browser exposes. Verify the file-import path independently. |
| Unplug the selected device before recording, during count-in and mid-take | No silent switch to another input. A missing input blocks or fails capture. Interruption stops recording and offers any usable partial take. Reconnect and refresh or select a different source. |
| Press **Start recording** | Permission and decoding complete before the 3–2–1 count-in. Capture does not begin early. Confirm the input name and meter. No automatic microphone monitoring through speakers. |
| Record over an original with wired headphones | Adjust the original level. **Solo take** contains the input alone. **With original** plays both parts. Check acoustic leakage and hardware loopback separately. |
| Record to the limit | Verify the recorder stops near 10 minutes, leaves a usable preview and releases the input. Verify the actual file length and test a long backing track on each target device. |
| Stop, retake, close the dialog and repeat | Capture indicators clear, tracks stop, the reference stops and stale callbacks cannot restart recording. Closing during a permission prompt must also release a later grant. |
| Switch tabs or apps, lock the screen, receive a call, change headphones | A hidden page or interrupted source stops the take. Check recovery and any valid partial preview. The app must never resume recording without a deliberate action. |
| Save from practice | **Save take** downloads the browser-encoded input only. Verify the actual file and check that no recording reached the API. Closing a practice session does not automatically save a copy. |
| Check latency | Compare wired and Bluetooth headphones, speaker leakage and playback timing. Test positive and negative offsets by ear. Record the observed delay for each device. |
| Check physical phones | Verify the input picker, permission retry, camera-free capture, focus, touch targets, rotation, app switching, Files or Downloads, and upload from Voice Memos. Recheck storage on native WebViews. |

## File import and round trip through a DAW

Use two artists **A** and **B** and an unrelated account **C**. Use isolated QA storage, separate from the user's database.

1. A posts a restricted idea. B accepts the displayed scope and chooses **Request download**. Confirm that B cannot download before A grants permission. Private chat must already be available.
2. A checks the request and approves it. B chooses **Download WAV** and **Save permission receipt**. Confirm that the receipt identifies the requester, scope and approval time. Compare its SHA-256 with the saved WAV.
3. B opens the WAV at 0:00 in a DAW and exports an isolated part and a complete stereo mix. Preserve leading silence. Use different left and right test signals to detect downmixing or swapped channels.
4. B uploads the isolated part as **Separate track**. Verify **Preview with the original**, solo playback and timing offsets. Negative offsets skip the beginning of the layer and must leave at least 0.1 seconds. Positive offsets delay playback and must start by the end of the original.
5. B chooses **Return a mix**, confirms **Full mix**, selects the combined file, previews and uses **Post full mix**. Confirm that it plays alone at zero offset, with no second copy of the original. Check the artist credit, inherited license and public visibility.
6. On the restricted return, B can download their own contribution. A must wait for **Allow owner to download**. Verify **Download mix WAV** or **Download track WAV** as A, then test **Revoke download access**. C cannot download the restricted contribution, change permissions or reuse the ID on another idea. Check blocking, deletion and moderation restrictions too.
7. For CC BY 4.0, verify that the license and attribution details are available and no separate approval is required. Check that a closed idea refuses new submissions, including a slow upload started before closure.

Check these boundaries on the browser and API paths.

- Import supported WAV, M4A, MP3 and phone recordings. Reject empty, corrupt, too-short, overlong and oversized files. Test **0.1–600 seconds** and the **220 MiB** raw import cap. Export more than two channels as a mono stem or stereo mix first.
- The publication form prepares **PCM16 WAV, mono or stereo, up to 48 kHz**. Check **Save WAV**, common 44.1 and 48 kHz WAV rates, channel order, clipping, duration, waveform and header lengths. The normalized WAV limit is **110 MiB**. A local practice download retains the browser's recording codec. Keep production masters separately.
- Post a ten-minute 48 kHz stereo WAV with a standard 44-byte header (115,200,044 bytes). Compare its normalized file hash with the authorized download. Reject one extra frame even when the file still fits the byte limit. Test UTF-8 titles, malformed length prefixes, truncated metadata, truncated audio and requests above 115,408,900 bytes. Verify the legacy JSON path separately with its 46 MiB body and 34 MiB decoded WAV caps.
- Check quotas and cleanup when deleting content. Default storage limits are 256 MiB per artist and 512 MiB total. Start two uploads, check how the server handles a third and interrupt one transfer. Verify that staged `.part` files have no public route, abandoned uploads release their quota and failed requests leave no published track. Retry with a valid file.
- A restricted license limits permitted uses. Published audio remains publicly playable. Rights confirmation and publication dates do not certify ownership or assign revenue shares. Consult [music rights](MUSIC-RIGHTS.md).

## Collaboration acceptance matrix

| Scenario | Release condition |
| --- | --- |
| Request and conversation IDs | Only authorized accounts can act. Changing an ID as C reveals no private data. |
| A declines or revokes | Future restricted downloads are blocked. Existing copies are accurately described. |
| A and B discuss before approval | Both can chat. A message does not automatically grant commercial rights. Public comments stay separate. |
| A blocks B or vice versa | New messages and restricted interactions stop. Removing one block preserves an independent block by the other person. |
| A participant reports a message | Only participants can report. The UI confirms receipt without promising automatic removal. |
| A visitor files a copyright notice | Required contact fields and declarations are validated. A reference is returned. Private contacts stay private. |
| Restart and deletion | Requests and chat survive restart. Dependent rows are removed as documented. A copyright notice retains its target snapshot after deletion of the work or artist. Verify the retention notice. |
| Mobile and accessibility | Test keyboard navigation, focus, history pagination, touch controls, permission denial and file storage. Test portrait, landscape, zoom at 200%, contrast, reduced motion, VoiceOver and TalkBack. |

## Automated coverage

- **Core API and deployment** cover terms acceptance, password and session hashing, public profile fields, session expiry, sign-out, authentication limits, small non-audio requests and concurrent upload limits. The server validates WAV structure, duration, rights and license and calculates audio metadata. Tests cover ownership, credits, positive and negative offsets, likes, saves, private reports, `HEAD`, ranges and suffix ranges, canonical static paths and junction escape prevention. They also cover deletion and released quota, demo restrictions and metadata refresh, persistence, legacy data separation and origin checks in the real process with configured or Render origins.
- **HTTPS** checks certificate and key matching, validity dates, host names, private paths, rejection of a CA as the site certificate, LAN discovery, ports and HTTPS with explicit test trust. The suite does not install a profile.
- **Recording** checks single-start behavior, count-in, cancellation during access and decoding, interruption, valid partial takes, manual and timed stops, empty or short takes, encoder failures, cleanup and reference level. Input tests use fake devices and a simulated browser audio graph to check filtered discovery, exact selection, permission races, disabled speech processing requests, explicit left and right routing, stereo, backing isolation and disconnect handling.
- **Collaboration and returned mixes** cover restricted and open downloads, permission records, return permissions, PCM16 channel integrity, private chat, blocking, reporting and unauthenticated copyright notices. The migration test preserves previous notices. API responses cannot prove that a phone actually saved the files.
- **Moderation** covers server-only role grants and revocation, private cases and evidence, exact restrictions on ideas and contributions, range and `HEAD` access, independent restoration across notices, version conflicts, history, restart, retention, delivery failure, retry and shutdown. A 101-notification case checks pages of 100 and 1, marking the oldest item read and the global unread count.
- **Recovery and email** cover generic responses, hashed tokens, 30-minute expiry, concurrent single use, session revocation, persistent limits and delivery failure. HTTP checks include the new password, refusal of the old credentials and sessions, and login or account deletion racing with reset. The loopback SMTP test requires STARTTLS before authentication or sending. The outbox remains private and file delivery is blocked in production.

## Remaining release checks

Test the same account on two devices against one API, expired sessions, account deletion and recovery with a real inbox. Validate a consistent database and audio backup, restore to a fresh directory, low disk space, traffic limits and monitoring. Confirm the operator, contact details, appeals, delivery, retention and handling of reports outside the copyright dashboard. Complete native builds, signing, store account checks and physical device testing.

Follow [local HTTPS](LOCAL-HTTPS.md) for a trusted iPhone session, [mobile setup](MOBILE.md) for LAN configuration, [hosting](HOSTING.md) for a public HTTPS service and [release](RELEASE.md) for distribution.

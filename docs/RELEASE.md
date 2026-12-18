# Aftertake · from local beta to release

[Documentation](README.md) / Release · Updated **18 December 2026**

**Status — local beta.** The project includes a web interface and Capacitor projects for iOS and Android. This plan has not published an app. Signed packages, developer accounts, a public Aftertake instance and store approval remain unconfirmed. The company and operator details remain **TODO** at the project owner's request.

## Recommended sequence

| Stage | Goal | Owner | Ready to proceed when |
| --- | --- | --- | --- |
| 1. Preparation | Reproducible build and complete documents | Owner, developers and legal adviser | The common launch checks below are resolved. |
| 2. Staging | Separate HTTPS service with test data | Developers and operations | Two artists can collaborate, a third account cannot access private data, and restart and restore checks pass. |
| 3. Beta | Desktop, mobile browsers and native devices | QA and invited artists | Recording, device permissions, chat, downloads and returning a mix work on the target hardware. |
| 4. Public web | Live domain, support and moderation | Owner and operations | The owner approves release and the team has tested backup and incident procedures. |
| 5. Stores | Signed builds and complete listings | Apple and Google account holders | Platform testing and store review are complete. |
| 6. Maintenance | Updates, report handling and error monitoring | Assigned team | Named staff have time and coverage for ongoing work. |

This sequence is a project recommendation. Store approval and review dates are outside the team's control.

## Before public access

- [ ] **Operator** — Identify the company or individual operating the service, address, supported countries, age policy and contacts for support, copyright and data protection. Resolve all public TODO fields.
- [ ] **Legal review** — Have a qualified adviser review the [terms](legal/TERMS-DRAFT.md), [privacy notice](legal/PRIVACY-DRAFT.md), [copyright procedure](legal/COPYRIGHT-PROCEDURE.md) and [legal release checklist](legal/RELEASE-LEGAL-CHECKLIST.md). Assess obligations specific to a music platform. Do not assume a disclaimer eliminates liability.
- [ ] **Accounts** — Password recovery is implemented. Configure SMTP and test actual receipt, link expiry and session revocation in staging. Registration email verification remains open. Test deletion and explain any retained records. See [email setup](EMAIL.md).
- [ ] **Moderation** — The copyright dashboard, roles, history and reversible restrictions are implemented. Assign a moderator and backup, verify real notifications and provide an appeal channel. Assess filtering and handling of other types of abuse. See [moderation](MODERATION.md).
- [ ] **Data** — Inventory actual data flows and suppliers. Approve retention periods, supplier terms, requests from users about their data and incident procedures. Distinguish the local device scan and practice audio from contributions sent to the server.
- [ ] **Operations** — Verify HTTPS, persistent storage, monitoring, quotas, separate backups and successful restoration. Use a dedicated staging database.
- [ ] **QA** — Complete the [acceptance matrix](TESTING.md), including real PC audio interfaces, phone microphones, file storage and the restricted download round trip. Confirm that a third account cannot access private chat or restricted downloads.
- [ ] **Public pages** — Make support, terms, privacy, copyright reporting and account deletion requests accessible without signing in. Replace draft documents containing TODOs before publication.
- [ ] **English experience** — Review the web app, bundled mobile screens, permission descriptions, error states, system emails and help pages. Keep artist-supplied names, recordings and messages intact.

Review all user content surfaces, including audio, profiles, comments and chat. [Apple guideline 1.2](https://developer.apple.com/app-store/review/guidelines/#user-generated-content) calls for objectionable content filtering, reporting with timely responses, blocking abusive users and published contact information. [Google Play's user-generated content policy](https://support.google.com/googleplay/android-developer/answer/9876937) covers continuing moderation, rules accepted before contributions, and reporting and blocking controls appropriate to the service.

## Audio checks for the release candidate

1. On a PC with both a built-in microphone and a USB interface, try a demo. Check **Find inputs**, explicit permission, exact device selection and **Refresh inputs**. Disconnect the interface before and during a take. Confirm the recorder does not silently switch to the built-in microphone.
2. Test **Auto** on a mono input. On a confirmed stereo pair use separate signals to verify left mono, right mono and stereo in the downloaded recording. Document the browser, OS, driver and routing tested. Only advertise support for inputs the browser can access. See [device setup](MOBILE.md).
3. Confirm that countdown, signal level, solo preview and playback with the original work on actual phones. Verify that **Save take** contains the performer's input alone. Check that a demo recording stays on the device.
4. Sign in as two test artists. Have one approve a restricted original download. Verify **Download WAV** and **Save permission receipt**, then export a separate track and a full mix from a DAW. Check **Return a mix**, standalone playback without doubling the backing track, and the timing control for separate tracks.
5. The contributor can grant and revoke the original artist's access to a restricted return. Check both actions, denial for an unrelated account and the open-license path. Confirm that published work is publicly playable and the interface accurately describes previously downloaded copies.
6. Verify recordings of 0.1–600 seconds, a 220 MiB raw import limit and a 110 MiB normalized PCM16 WAV limit at up to 48 kHz, mono or stereo. Test peak memory, the 115,408,900-byte binary request ceiling, storage quotas, two concurrent uploads and cleanup after interruption before choosing hosting capacity. Record results in the [test report](TESTING.md).

## Web release

1. Choose the domain and operator. Prepare DNS, GitHub access and the hosting account. Confirm current costs before activating paid resources.
2. Push only the reviewed version. Exclude `.env`, user data, QA artifacts, certificates and keys. Record the selected commit and schema changes.
3. Set up staging using [hosting instructions](HOSTING.md). Use Node 24, one instance, a persistent disk, `DATA_DIR`, CORS and HTTPS. Serving the web client and API from one origin simplifies configuration.
4. Run the tests and web build, then repeat the critical artist workflows with fictional accounts. Restart the service, verify persistence and restore a backup into a separate directory before accepting real content.
5. Complete public pages and contacts. Check anonymous copyright reporting, account deletion and the moderator's actual response process.
6. Take a pre-release backup and explicitly deploy the approved version. Verify `/api/health`, login, playback and a test contribution. Keep a database-compatible previous version available for rollback.

Render supports [web services and HTTPS](https://render.com/docs/web-services). This project needs an attached [persistent disk](https://render.com/docs/disks) for SQLite and uploaded files. The project's `render.yaml` disables automatic deployment. Review [the hosting procedure](HOSTING.md) and the target branch before deployment.

## iOS and App Store

### Preparation

The owner should confirm the Apple Developer account holder, legal identity, App Store Connect access and authority to accept agreements. Verify fees and account requirements at enrollment. Confirm name availability and the `ro.aftertake.app` bundle ID before registration. Prepare a Mac and a physical iPhone.

[Capacitor 8](https://capacitorjs.com/docs/getting-started/environment-setup) requires macOS and Xcode 26 or later for iOS. Since 28 April 2026, Apple requires Xcode 26 or newer and the iOS 26 SDK or newer for uploads. Since 9 September 2026, the minimum deployment target is iOS 13. This project targets iOS 15.0. Recheck [Apple's submission requirements](https://developer.apple.com/news/upcoming-requirements/) on upload day.

### Build and beta

On the Mac, replace the example URL with the target HTTPS API and remove development overrides.

```sh
unset CAPACITOR_SERVER_URL CAPACITOR_ALLOW_HTTP
export VITE_API_URL='https://api.example.com'
pnpm install --frozen-lockfile
pnpm test
pnpm build
pnpm exec cap sync ios
pnpm exec cap open ios
```

These commands prepare the Xcode project. Check the signing team, bundle ID, version, build number, microphone usage description and bundled configuration. `cap sync` copies assets. Compilation and signing happen in Xcode.

Create the App Store Connect record, archive the app, validate it and [upload the build](https://developer.apple.com/help/app-store-connect/manage-builds/upload-builds/). Test it through [TestFlight](https://developer.apple.com/help/app-store-connect/test-a-beta-version/testflight-overview/) using the [device scenarios](MOBILE.md). External distribution may involve beta review.

### Submission

Prepare a description, real screenshots on the target devices, categories, age rating, support information, privacy policy, export declarations and content rights information. Complete EU trader status where applicable. Give reviewers dedicated test accounts and steps for recording, collaboration, download approval, returning a mix, reporting, blocking and account deletion. Keep the server running during review.

Complete [App Privacy](https://developer.apple.com/app-store/app-privacy-details/) based on actual collection by the app and its providers. Review profile and email details, uploaded audio, message content, identifiers and supplier data. A blanket declaration of no collection would conflict with these account and publishing features.

Apple requires an in-app way to initiate [account deletion](https://developer.apple.com/help/app-review/guideline-reference/5-1-1-account-deletion) when the app offers account creation. Verify the submitted build and the effect on associated data.

Submit for review after completing the checklist. After approval, use manual release so the team can verify support and server availability before public access.

## Android and Google Play

### Preparation and build

1. Identify the Play Console account holder and complete the required account checks. Confirm the application ID `ro.aftertake.app`.
2. Use Android Studio 2025.2.1 or later for Capacitor 8 and install the project SDK. In `android/variables.gradle`, `compileSdkVersion=36`, `targetSdkVersion=36` and `minSdkVersion=24`.
3. Since 31 August 2026, Google Play requires new mobile apps and updates to target API 36 or later. These project values meet the numeric target. Verify the final build and recheck [Google Play target API rules](https://support.google.com/googleplay/android-developer/answer/11926878) before uploading.

Replace the example URL with the real HTTPS API before the build.

```powershell
Remove-Item Env:CAPACITOR_SERVER_URL -ErrorAction SilentlyContinue
Remove-Item Env:CAPACITOR_ALLOW_HTTP -ErrorAction SilentlyContinue
$env:VITE_API_URL = 'https://api.example.com'
pnpm.cmd build
pnpm.cmd exec cap sync android
pnpm.cmd exec cap open android
```

In Android Studio, create a **release Android App Bundle (.aab)** signed with the upload key and set up [Play App Signing](https://developer.android.com/studio/publish/app-signing). Store the keystore and passwords in a separate vault with documented recovery, outside Git. Increase `versionCode` for each new upload and set `versionName`.

### Testing and listing

Start with internal testing. On real devices, test permissions, resuming after backgrounding, actual file saves in Files or Downloads, and chat in the WebView. Test the bundle distributed by Play even if the debug APK works.

For personal developer accounts created after 13 November 2023, [Google Play's testing requirements](https://support.google.com/googleplay/android-developer/answer/14151465) call for a closed test with at least 12 testers continuously opted in for at least 14 days before applying for production access. Check the requirement displayed for the actual account. Organization accounts may follow a different path.

Complete the store listing, contact details, content rating, target audience, reviewer access, ads declaration and [Data safety form](https://support.google.com/googleplay/android-developer/answer/10787469). Describe audio, profiles, messages and usage data based on the actual app and SDKs. Publish an accessible privacy policy.

For accounts created in the app, Google requires [account and data deletion](https://support.google.com/googleplay/android-developer/answer/13327111) through an in-app path and a working web resource. People must be able to request deletion even after uninstalling the app. Enter that URL in Play Console.

After testing and production access, submit for review. Monitor crash reports, user complaints and storage use. For eligible updates, use a staged rollout and pause expansion if issues appear.

## Release approval record

Keep a copy of this table for each release. Exclude secrets and private account data.

| Field | Complete at release |
| --- | --- |
| Version, commit, iOS and Android build numbers | TODO |
| Environment, domain and operator | TODO |
| Automated results, devices, interfaces and drivers checked | Link to the actual report |
| Schema changes and verified backup | Date, owner and backup identifier |
| Terms, privacy and download permissions | Versions displayed and accepted |
| Support, moderator and backup | Named people and working channels |
| Rollback and database compatibility | Compatible version, procedure and owner |
| Approval | Authorized holder, date and approved platforms |

Recheck store policies for each submission. Activating resources, accepting contracts and publishing remain separate decisions for the authorized account holder.

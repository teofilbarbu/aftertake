# Recording on desktop, iPhone and Android

[Documentation](README.md) / Devices · [Test plan](TESTING.md) · [Signing, TestFlight and release](RELEASE.md)

Aftertake shares its React interface across browsers, iOS and Android. Capacitor bundles the web build from `dist/`. Accounts and published audio live on the Node server with SQLite and file storage. The current app ID is `ro.aftertake.app`.

## Record from a PC audio interface

1. Connect the interface and install its manufacturer's driver if necessary. Confirm that the input appears in your computer's sound settings and responds to a signal. If the interface has a mixer, route the instrument or microphone to the recording pair. Avoid a loopback mix that includes speaker output.
2. Open [Aftertake on this PC](http://127.0.0.1:5173/) with the development server running, or use the HTTPS site. Choose **Try a live take** on a demo to test without an account. For your own idea, choose **Record live**. On a real idea, choose **Record a part**.
3. **System default** works without a device scan. To select a particular interface, click **Find inputs**, allow microphone access if prompted, then choose the device in **Audio input**. The browser may briefly open a microphone to make its list available. Aftertake releases that temporary stream without recording or uploading it. Device identifiers stay in the open recorder. Use **Refresh inputs** after changing hardware if the list has not updated.
4. Choose **Input channels** using the table below. Wear wired headphones. For direct monitoring of your own instrument, use the interface's monitor control. Aftertake sends the backing track to playback and records the selected input separately.
5. Press **Start recording**, allow access, wait for the **3–2–1** count-in and perform. Check the displayed input, meter and gain. Use **Original in headphones** to change the backing level. Press **Stop recording** when finished.
6. Listen to **Solo take** and **With original**. **Save take** downloads only your input in the browser's recording format. **Retake** discards the preview. **Use take** moves the recording into the next step. Save your take before closing the session if you want to keep it.

| Input channels | Use it for |
| --- | --- |
| Auto | A phone, a mono microphone or the format the browser provides. Aftertake requests stereo when available. |
| 1 · Left mono | One instrument routed to the left side of a stereo pair. The take plays centered. |
| 2 · Right mono | One instrument routed to the right side. The left input stays out of the take. |
| 1 + 2 · Stereo | A stereo keyboard, a mixer or two channels that should stay together. |

The numbers describe the **pair exposed by the browser**. They can differ from the physical socket numbers. Explicit channel choices require a confirmed two-channel stream. For a mono device, choose **Auto**. If the browser cannot confirm a specifically requested input, recording stops instead of switching to another source.

### When an interface is missing

The browser lists only the inputs available to the OS and allowed by its permissions. A driver visible exclusively to a DAW through ASIO, or an interface's extra channels, may be unavailable to a browser. Check system and site microphone permission, close other applications holding the device, check the interface's routing and refresh the list. If the phone exposes one input, select it in system settings and try **System default**. You can always record in a DAW and import the result. See MDN on [enumerating devices](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/enumerateDevices), [changes to connected devices](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/devicechange_event) and [capture constraints](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia).

Keep the page visible and the screen awake. If recording is interrupted, review any valid partial take before continuing. Wired headphones can help with timing. The app does not guarantee sample-accurate alignment or automatic latency compensation.

## Download, mix and send a contribution back

Demo practice stays on the device. Aftertake plays the synthetic original separately and does not send the practice take to the API. A contribution to another artist's open idea requires an account and explicit rights confirmation.

For a real collaboration, open **Mix in your own studio** on the idea. If the artist chose restricted collaboration, accept the scope, choose **Request download** and wait for approval before downloading the original. You can message the artist meanwhile. CC BY 4.0 permits reuse under its terms, including attribution. Choose **Download WAV** and **Save permission receipt**. Keep the two files together. Review [music rights](MUSIC-RIGHTS.md) before publishing elsewhere. A restricted collaboration can still be heard publicly.

To work in a DAW, import the authorized original at the start of the session. Export one audio file from the same starting point, including any leading silence. Open the same idea in Aftertake. Choose **Return a mix** to start with a full mix or **Upload a track** to start with a separate track. Check the **Contribution type**.

- **Separate track** for your performance alone. Choose **Upload a separate track**. Use **Preview with the original** and adjust **Timing offset (seconds)**. A positive offset delays your entry. A negative offset skips the start of your part to advance it. Confirm the rights and choose **Post contribution**.
- **Full mix** for an export that already contains the original and your parts. Use **Choose mix file**, preview the result by itself and select **Post full mix**. This prevents doubling the original.

Once you post a restricted contribution, the original artist can listen. Use **Allow owner to download** on your contribution if you also want them to save a copy for this collaboration. **Revoke download access** stops new downloads. Existing copies remain on the recipient’s device.

Import a browser-decodable recording of **0.1–600 seconds (10 minutes), up to 220 MiB**. The publication form prepares mono or stereo **PCM16 WAV up to 48 kHz**, with a **110 MiB** limit on the normalized file. **Save WAV** saves that version locally. A ten-minute stereo track at 48 kHz is roughly 110 MiB, and previewing two tracks can require much more working memory. Check available storage and keep the app in the foreground. Browser capture can use a compressed codec. Keep your original recordings and DAW session for production. Export multichannel sessions as a mono stem or stereo mix.

## Try it on an iPhone without the App Store

For live recording in Safari, use [local HTTPS](LOCAL-HTTPS.md) or a publicly trusted HTTPS host. A phone cannot access its microphone at an ordinary private LAN HTTP address. The test certificate on this PC must cover its current IP address, and the phone owner must explicitly verify and trust the local certificate. See [MDN on secure microphone access](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia). A hosted site can also be added to the Home Screen from Safari. App Store distribution is a separate step.

For a quick playback and file upload test, connect the phone and computer to the same private Wi-Fi network. Find the PC's IPv4 address with `ipconfig` and replace the example address. Stop the existing development server before restarting with these settings at the project root.

```powershell
$env:HOST = '127.0.0.1'
$env:WEB_HOST = '0.0.0.0'
$env:CORS_ORIGINS = 'http://192.168.1.20:5173'
pnpm.cmd dev
```

Open the **Network** URL printed by Vite in Safari. The origin, including the port, must exactly match `CORS_ORIGINS` because the API checks the origin even behind Vite's proxy. The API can stay on loopback. On the phone, `127.0.0.1` points to the phone itself. Use a private test network, synthetic content and disposable test accounts for HTTP. Keep any necessary firewall access limited to the test network and leave router ports closed.

For iPhone file import, save a Voice Memos recording to Files, then select it in Aftertake. Verify that Safari can decode it and that it meets the limits above.

## Native projects and permissions

The Android app ID, namespace, Java package and iOS bundle ID are `ro.aftertake.app`. Confirm availability before registering the store listings. Both projects include Aftertake artwork and splash screens.

[Capacitor 8 environment requirements](https://capacitorjs.com/docs/v8/getting-started/environment-setup) include macOS and Xcode 26+ for iOS, or Android Studio 2025.2.1+ and the project SDK for Android. A Windows machine cannot compile the iOS app locally.

Replace the example URL with the real reachable HTTPS API. Build and sync before opening the native project.

```powershell
$env:VITE_API_URL = 'https://api.example.com'
pnpm.cmd build
pnpm.cmd exec cap sync android
pnpm.cmd exec cap open android
```

On macOS, set `VITE_API_URL` in the shell, then run `pnpm build`, `pnpm exec cap sync ios` and `pnpm exec cap open ios`. Select a signing team and device in Xcode. See the [Capacitor workflow](https://capacitorjs.com/docs/v8/basics/workflow). Sync copies the web build and configuration. It does not update installed apps or generate signed APK, AAB or IPA packages.

Android declares `RECORD_AUDIO` and `MODIFY_AUDIO_SETTINGS`. Microphone hardware is optional so devices without it can still play and upload files. iOS includes `NSMicrophoneUsageDescription`. Keep Capacitor's default `localhost` hostname for APIs requiring a secure context. See the [Android permission](https://developer.android.com/reference/android/Manifest.permission#RECORD_AUDIO), [iOS usage description](https://developer.apple.com/documentation/bundleresources/information-property-list/nsmicrophoneusagedescription) and [Capacitor configuration](https://capacitorjs.com/docs/v8/config).

## Android emulator and development settings

The [Android emulator](https://developer.android.com/studio/run/emulator-networking-address) reaches the host's loopback interface at `10.0.2.2`. Start the API separately. To allow HTTP only for this local development build, run

```powershell
$env:VITE_API_URL = 'http://10.0.2.2:3001'
$env:CAPACITOR_ALLOW_HTTP = 'true'
pnpm.cmd build
pnpm.cmd exec cap sync android
```

A physical phone connecting **directly** to a local API needs the PC's LAN IP and an API bound to that interface, for example `HOST=0.0.0.0` on a private test network. Prefer HTTPS, especially on iOS. The project includes no global HTTP exception in `Info.plist`.

`CAPACITOR_SERVER_URL` loads the entire app from a development host. A LAN HTTP origin may disable recording. Test the bundled build or use HTTPS for recording. Export `CAPACITOR_*` variables in the shell before syncing. Do not rely on the Capacitor CLI reading `.env`.

Before preparing a distribution build, remove development settings and supply the real HTTPS API URL.

```powershell
Remove-Item Env:CAPACITOR_SERVER_URL -ErrorAction SilentlyContinue
Remove-Item Env:CAPACITOR_ALLOW_HTTP -ErrorAction SilentlyContinue
$env:VITE_API_URL = 'https://api.example.com'
pnpm.cmd mobile:sync
```

## Physical device checks

Run the [hardware and collaboration test plan](TESTING.md) on iPhone and Android, separately in mobile browsers and native WebViews. Check permission denial and retry, interruptions, device switching, signal and timing, saving a take, importing files, downloading the WAV and receipt, posting a layer and a full mix, chat privacy and account deletion. Confirm that files actually appear in Files or Downloads. The simulated recorder tests do not establish device compatibility.

Password recovery opens a web link and requires configured SMTP for external delivery. `PUBLIC_APP_URL` must be reachable from the phone over HTTPS. See [email setup](EMAIL.md). Account email verification, physical testing, signing, public support and privacy pages, store data declarations and operational moderation remain launch work.

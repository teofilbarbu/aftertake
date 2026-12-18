<img src="public/favicon.svg" width="72" alt="Aftertake waveform" />

# Aftertake

Share an unfinished piece of music, find a collaborator and hear the result on the same idea. Aftertake runs on React and TypeScript, with a Node.js and SQLite API and Capacitor projects for iOS and Android.

**Open-source beta** · [MIT license](LICENSE) · [Contributing](CONTRIBUTING.md)

Run it locally and try a demo without an account. Pick an idea, plug in headphones, record a part and hear it alongside the original. The web app is ready for local testing. Hosting, production operator details, signed mobile builds and store releases are still in progress.

[Documentation](docs/README.md) · [Recording guide](docs/MOBILE.md) · [Music rights](docs/MUSIC-RIGHTS.md) · [Testing](docs/TESTING.md) · [Release plan](docs/RELEASE.md)

## Start locally

Use Node.js 24.12 or later in the 24.x line (`.node-version` pins 24.22.3) and pnpm 11.25.0. Clone the project and run

```sh
git clone https://github.com/teofilbarbu/aftertake.git
cd aftertake
pnpm install --frozen-lockfile
pnpm dev
```

Open [Aftertake](http://127.0.0.1:5173/). Vite proxies requests to the local API on port 3001. Press Ctrl+C to stop the processes launched by the command.

To try the compiled site, stop the development instance first, then run

```sh
pnpm test
pnpm build
pnpm start
```

The compiled site and API share [port 3001](http://127.0.0.1:3001/).

## Record with your own equipment

1. Plug in your interface and headphones. Select **Try recording** on a demo to practice without an account. For an artist’s idea, sign in and choose **Record a part**. To start your own, choose **Post an idea → Record live**.
2. Select **Find inputs**, allow microphone access and choose the device in **Audio input**. The browser may briefly open the default microphone for discovery. Device IDs stay in the local recording UI.
3. Choose **Auto** for the channels the browser supplies. For a confirmed stereo pair, select **1 · Left mono**, **2 · Right mono** or **1 + 2 · Stereo**. A single instrument on one side of the interface is usually best recorded as mono. Choose **Refresh inputs** after changing equipment.
4. Set the backing volume, select **Start recording** and wait for the count-in. The recorder captures your selected input. Use headphones and disable loopback on the hardware if the backing leaks into the take.
5. Listen solo or with the original. **Save take** keeps the browser recording. **Use take** opens the next step. On a real submission, **Save WAV** saves your prepared part before posting. Check the timing offset by ear. Practice sessions stay local.

Aftertake can select inputs [exposed to the browser](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/enumerateDevices). If your interface is available only through a dedicated driver or if you need more channels, record in your audio software and export a mono or stereo file. For iPhone or Android, see [device setup](docs/MOBILE.md) and [trusted local HTTPS](docs/LOCAL-HTTPS.md).

## Take an idea into your DAW

- **Get the source.** Open a real idea and find **Mix in your own studio**. For a restricted idea, request access and wait for approval. Select **Download WAV** and **Save permission receipt**. The idea owner can always download their own idea. Open CC BY 4.0 tracks already permit reuse under the license.
- **Record and mix.** Import at 0:00 and use the BPM and key where supplied. Keep your high-resolution originals and session files. A separate part should contain only your performance. A full mix should include everything the listener needs.
- **Return it.** Reopen the same idea and choose **Return a mix → Choose mix file → Post full mix**. For a separate stem, use **Upload a track** and preview it with the original. Posting creates a public contribution under your name with the original license. A full mix plays on its own. You can send a private text message to discuss revisions.
- **Share the returned WAV.** For a restricted track, only its contributor can enable **Allow owner to download** after posting. **Revoke download access** stops future delivery through Aftertake. Existing copies remain. A grant covers work on this collaboration. Agree separately on distribution, release, commercial use and revenue splits.

Import a browser-supported file up to **220 MiB** and **10 minutes** long. Aftertake prepares a **16-bit PCM WAV** with one or two channels, up to 48 kHz and 110 MiB after conversion. A full ten-minute stereo WAV at 48 kHz occupies 115,200,044 bytes with a standard 44-byte header. Keep the original session for production. A WAV export cannot restore detail lost to a browser recording codec. Previously posted files keep their existing audio quality. The app controls its download buttons and endpoints. Public playback can still be captured.

## Artist accounts and safety

Explore by genre or role, edit your profile, save or like ideas, comment in public and use private conversations to discuss a project. Settings include account deletion. Artists can delete their own contributions, report abuse and block contact. Designated moderators review copyright notices with private evidence, reasons and reversible restrictions. See [moderation](docs/MODERATION.md) and the [rights guide](docs/MUSIC-RIGHTS.md).

The server uses salted scrypt passwords and expiring sessions. Account email addresses are private. Single-use password reset links last 30 minutes. A reset revokes previous sessions. Production email requires [SMTP setup](docs/EMAIL.md). Sign-up email verification is still pending.

## Configuration and release

- See `.env.example` for `HOST`, `PORT`, `DATA_DIR`, `CORS_ORIGINS` and `SEED_DEMO`. Keep the SQLite database at `data/aftertake/music.sqlite` and its audio directory together on persistent storage, using one instance. Keep local data, QA files, signing material, certificates and secrets out of Git.
- For same-origin web, leave `VITE_API_URL` empty. For the native package `ro.aftertake.app`, set it to the real HTTPS API before building. All `VITE_*` values are public. Keep LAN addresses and `CAPACITOR_SERVER_URL` out of releases.
- `pnpm test` runs `tests/music*.test.mjs`. `pnpm mobile:sync` builds and synchronizes the web bundle with the native projects. Signing and device testing follow separately. Check [test evidence](docs/TESTING.md) for what has actually been exercised.
- Finish the legal documents, public contact details, moderator onboarding, mail delivery, backup restoration and hardware checks before public access. See the [release plan](docs/RELEASE.md), [hosting](docs/HOSTING.md), [operations](docs/OPERATIONS.md), [architecture](docs/ARCHITECTURE.md) and [API reference](server/README.md).

## Help improve Aftertake

Try the demo with a phone, a laptop microphone or an audio interface. Tell us which inputs appeared, how playback lined up and what you expected to hear. The [contribution guide](CONTRIBUTING.md) explains how to report a problem without sharing private recordings.

## Software and music rights

Aftertake's source code is available under the [MIT license](LICENSE). See the [third-party notices](public/THIRD_PARTY_NOTICES.md) for bundled libraries, fonts and other components. The six demo loops were synthesized by the [demo generator](scripts/generate-demo-audio.mjs) and are included under MIT.

Artists keep their rights in music they upload. The software license grants no permission to reuse their compositions, recordings or performances. Check each idea's [permissions](docs/MUSIC-RIGHTS.md) before downloading, recording or distributing a mix.

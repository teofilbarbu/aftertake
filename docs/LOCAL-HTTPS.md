# Local HTTPS for recording on an iPhone

[Documentation](README.md) / [Mobile setup](MOBILE.md) / Local HTTPS

A phone on the same Wi-Fi network can preview Aftertake over HTTP. Live microphone and interface access require a secure context and user permission. On the iPhone, `localhost` refers to the phone itself. Use a trusted HTTPS address to record against a developer PC. See [MDN on microphone access](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia) and [secure contexts](https://developer.mozilla.org/en-US/docs/Web/Security/Defenses/Secure_Contexts).

For a PC recording test on the machine running Aftertake, open [the local app](http://127.0.0.1:5173/) after starting `pnpm.cmd dev`. No phone profile or local CA is necessary for that test.

## 1. Check the test certificate and network

Run `ipconfig` on the PC. Substitute your actual private IPv4 address in the examples below. If the certificate does not include that address, follow the [replacement instructions](#new-computer-or-lan-address) before starting HTTPS.

Create your own certificate using the [setup instructions](#new-computer-or-lan-address) before testing. The address `192.168.1.20` is only an example. Local certificates and keys live under `.certs/` and are excluded from Git, the web build and the native packages. The scripts do not install certificates, change OS trust or publish the app.

Run the certificate check from the project root without starting any servers.

```powershell
$env:LOCAL_HTTPS_HOST = '192.168.1.20'
node --env-file-if-exists=.env scripts/dev-https.mjs --check
Get-FileHash -LiteralPath '.certs/rootCA.cer' -Algorithm SHA256
```

The check verifies file locations, PEM format, validity dates, the site certificate and private key pair, and host coverage. It can select a single matching LAN address automatically. If there are multiple matches, set `LOCAL_HTTPS_HOST` explicitly. Verify that the PC still has that address. The script cannot verify trust on a phone.

Use the SHA-256 hash printed above to verify your own public root certificate. If you have only a PEM file, use `certutil -decode "PATH_TO_PUBLIC_ROOT_CA.pem" .certs/rootCA.cer` to create the public DER copy before running `Get-FileHash`. Never use a private key as input.

## 2. Trust the public test certificate on your own test iPhone

A trusted root can validate other certificates it signs. Only do this on a test device you control. Prefer transferring the public file `.certs/rootCA.cer` directly from the PC. The development server also serves [the public certificate](http://192.168.1.20:5173/__local-ca.cer) when configured for LAN access as shown below. Verify the received certificate against the fingerprint on the PC through an independent trusted channel before installation. If it differs, stop.

**Keep `rootCA-key.pem` and `aftertake-key.pem` private on the PC.** Never distribute them or place certificates or keys in `public/` or `dist/`.

Open the public certificate on the iPhone. Install its profile in **Settings → Profile Downloaded**. Then open **Settings → General → About → Certificate Trust Settings** and enable full trust for this test root. See [Apple's certificate trust guide](https://support.apple.com/en-us/102390) and [mkcert mobile setup](https://github.com/FiloSottile/mkcert#mobile-devices). Remove the test profile and any development trust you added when testing is finished. Public users should access a publicly trusted HTTPS host.

## 3. Start the server

Use a private test network. Keep the PC awake. If a firewall rule is necessary, limit it to the private test network. No router port forwarding is needed. Stop conflicting development processes before reusing ports. Keep one API process per database.

### HTTPS only

This starts the Node API on `127.0.0.1:3001` and the HTTPS web app on port `5173` by default. The script adds the HTTPS origin to the API's CORS allowlist and uses relative API URLs via Vite. Open the HTTPS address printed by the command in Safari.

```powershell
$env:LOCAL_HTTPS_HOST = '192.168.1.20'
$env:LOCAL_HTTPS_PORT = '5173'
pnpm.cmd dev:https
```

The same options can be saved in the local `.env`. For certificates kept elsewhere, supply paths to their private directory.

```dotenv
LOCAL_HTTPS_HOST=192.168.1.20
LOCAL_HTTPS_PORT=5173
LOCAL_HTTPS_CERT=.certs/aftertake.pem
LOCAL_HTTPS_KEY=.certs/aftertake-key.pem
```

### Optional HTTP and HTTPS side by side

Start the API and HTTP web server in the first PowerShell terminal. Configure both origins before the API starts. This allows certificate retrieval over HTTP and recording over HTTPS on a separate port.

```powershell
$env:CORS_ORIGINS = 'http://192.168.1.20:5173,https://192.168.1.20:5174,http://127.0.0.1:5173,https://127.0.0.1:5174'
$env:WEB_HOST = '0.0.0.0'
$env:HOST = '127.0.0.1'
pnpm.cmd dev
```

In a second terminal at the same project root, start the HTTPS web server only.

```powershell
$env:LOCAL_HTTPS_HOST = '192.168.1.20'
$env:LOCAL_HTTPS_PORT = '5174'
node --env-file-if-exists=.env scripts/dev-https.mjs --web-only
```

The `--web-only` option reuses the existing API and cannot change its CORS settings. With both processes running, [HTTP on 5173](http://192.168.1.20:5173/) is available for preview and the public certificate. Use [HTTPS on 5174](https://192.168.1.20:5174/) for recording after enabling trust. These are example LAN URLs, available only when the addresses and servers match.

## 4. Verify recording

Open a demo practice session over HTTPS. Wear wired headphones, leave **System default** and **Auto** selected, then press **Start recording**. Allow microphone access. Record a few seconds after the count-in, stop, preview the solo take and save your own file. For a real post, sign in on the HTTPS origin and confirm your rights. Sessions on HTTP and HTTPS are separate. See [input selection and recording](MOBILE.md) for connected interfaces.

If Safari reports a certificate error, stop and check the profile, trust setting, current IP address and phone clock. Do not bypass the warning. If the page loads but access is denied, check the website's microphone permission and reload. See [MDN on capture failures](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia#exceptions). A successful HTTPS check on the PC leaves iPhone permissions and actual recording unverified.

## New computer or LAN address

Private certificate files do not travel with a Git checkout. If you choose [mkcert for Windows](https://github.com/FiloSottile/mkcert#windows), install the tool and replace the example IP with your own. The first command below changes trust on the PC. Only run it if you intend to install a local root. Keep existing keys secure and use new output names if you need to preserve the previous pair.

```powershell
mkcert -install
New-Item -ItemType Directory -Force .certs | Out-Null
mkcert -cert-file .certs/aftertake.pem -key-file .certs/aftertake-key.pem localhost 127.0.0.1 ::1 192.168.1.20
mkcert -CAROOT
```

Transfer only the public `rootCA.pem` from the directory printed by the last command and verify it directly. The Vite certificate route always serves `.certs/rootCA.cer`, which may belong to a different authority. Each new root has a different fingerprint and requires separate trust. See [mkcert options](https://github.com/FiloSottile/mkcert#advanced-options).

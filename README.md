# Vitrin

Dijital menü panosu. Kafe ve restoranlar televizyonda tam ekran menü gösterir. İşletme sahibi fiyatı telefondan değiştirir, ekran birkaç saniye içinde güncellenir.

## Türkçe özet

Üç yol var:

1. Televizyon ilk açılışta **ekran kimliği** ve **ekran şifresi** gösterir. Aynı bilgiler ayarlar ekranındadır (kumandada Tamam / Enter).
2. Televizyondaki **QR kod** siteyi o ekranın düzenleme sayfasında açar (`/tv/KIMLIK`). Şifreyi yazınca menü düzenlenir.
3. İşletme sitesinden hesap açar, birden fazla televizyonu kimlik + şifre ile ekler, hepsini panelden görür (çevrimiçi / çevrimdışı) ve menülerini günceller.

Menü iki türlüdür: yüklenmiş hazır görseller (slayt) veya ürün + fiyat şablonu. Şablon, tasarımcıya ihtiyaç duymadan fiyat değiştirmeyi sağlar.

Ürün sahibi (süper yönetici) işletme açar ve aboneliği durdurup açar. Abonelik durunca televizyon menü yerine kısa bir duyuru gösterir.

### Ücretsiz yayın

Başlamak için ücretli sunucu gerekmez. Seçilen yığın **Cloudflare Workers + D1 + R2** ve `*.workers.dev` adresidir. Görseller R2’de durur. Adımlar aşağıda, İngilizce bölümde tek tek yazılıdır. Daha sonra aynı uygulama Docker Compose ile bir VPS’te de çalışır.

### Ekran hiç kapanmasın

Uygulama açıkken televizyonun kendisi de uyumamalıdır. Uygulama şunları yapar:

- Android TV: `FLAG_KEEP_SCREEN_ON`, ekran wake lock, kısmi wake lock, ön plan servisi, süreç ölürse yeniden başlatma, açılışta otomatik başlama. Ayarlarda son kontrol kaydı durur.
- Samsung Tizen: `tizen.power.request("SCREEN", "SCREEN_NORMAL")`, `webapis.appcommon.setScreenSaver(OFF)`, aynı çağrılar her dakika yinelenir. Ayarlarda kayıt durur.

Bunlar **Auto Power Off / Eco Solution / HDMI-CEC** zamanlayıcılarını her modelde tek başına yenemez. Aşağıdaki ayarları kapatın.

**Android TV / Google TV / kutular**

- Ayarlar → Cihaz tercihleri → Ekran koruyucu → **Yok** (Daydream / Ambient mode kapalı).
- Ayarlar → Cihaz tercihleri → Enerji tasarrufu veya Sistem → Güç → Uyku / Hareketsizlik → **Asla**.
- Ayarlar → Ekran ve ses → HDMI-CEC (bazı kutularda Girişler → CEC) → **Cihazı uykuya al** ve **otomatik kapat** kapalı. Hem kutuda hem televizyonda kapatın; aksi halde biri diğerinin gücünü keser.
- Varsa Vitrin → Pil → **Kısıtlama yok**.
- Uygulamayı “durdurmaya zorla” ile kapatmak, bir sonraki elle açılışa kadar açılışta başlamayı da iptal eder.

**Samsung Smart TV (Tizen)**

- Ayarlar → Genel → Güç ve Enerji Tasarrufu (eski modellerde Sistem → Eco Solution) → **Otomatik kapanma → Kapalı**.
- **Uyku zamanlayıcısı → Kapalı** (Genel → Sistem yöneticisi → Saat, veya Sistem → Saat).
- Sinyal yokken kapanma ve eko sensörü / ortam ışığı ile kısma → Kapalı.
- Uygulamanın güç isteği bu menüleri değiştirmez; Auto Power Off açık kaldığı sürece panel yine kapanabilir.

Uygulamadaki küçük gösterge yeşilse tutma çağrıları başarılıdır. Amber ise okunabilen bir sistem zamanlayıcısı hâlâ açıktır. Kayıt, ayarlar ekranında ve Android’de `adb logcat -s VitrinAwake` altındadır.

### Hızlı yerel çalıştırma

```bash
npm ci
npm test
npm run build
npm start
```

Panel: http://localhost:8080  
TV oynatıcı: http://localhost:8080/play/

![Giriş](docs/screenshots/panel-login.png)

![Ekran kimliği ve QR](docs/screenshots/player-setup.png)

![Fiyat şablonu](docs/screenshots/player-price-updated.png)

![Uyanıklık kaydı](docs/screenshots/player-awake-log.png)  
Süper yönetici: `cem@vitrin.local` / `VitrinAdmin1` (Compose varsayılanı; `.env` ile değiştirin)  
Demo işletme (yalnızca `SEED_DEMO=true`): `demo@vitrin.local` / `demokafe1`

---

## English

Vitrin is a multi-tenant menu board. Each restaurant is a business. TVs are screens with a public screen ID and a screen password. Owners edit prices in a phone browser. Players poll a published manifest about every 5 seconds and keep the last menu on disk when the network drops.

### Architecture

```
browser / Android TV WebView / Tizen
        │  screen ID + password + QR
        ▼
admin SPA  +  /play player
        │
        ▼
Hono API  ── SQLite (node:sqlite locally, D1 on Cloudflare)
        │
        └── image + manifest files (disk locally, R2 on Cloudflare)
```

| Piece | Role |
| --- | --- |
| `src/` | API. Same routes on Node and on the Worker. |
| `admin/` | React panel. Turkish by default, English via the TR/EN switch. |
| `player/` | Fullscreen player: slideshow, price template, offline cache, awake self-check. |
| `android/` | Kotlin shell: immersive WebView, wake locks, foreground service, boot. |
| `tizen/` | Samsung widget shell. Signs and installs with Tizen Studio. |

Tenants are isolated by `business_id`. A screen password session can edit only that screen’s current menu. Passwords are PBKDF2-SHA256 (15k iterations) over an HMAC keyed by `JWT_SECRET`, so a copied database is not enough to test guesses. The iteration count stays inside the Workers Free 10 ms CPU budget. Screen IDs use an unambiguous alphabet and are stored hashed only as the password and device token; the human password is shown once on the TV and kept on the device.

Content updates: every edit republishes `screens/<id>/manifest.json`. The player compares `revision` and re-renders when it changes. With `R2_PUBLIC_BASE_URL` set, TVs fetch that file and the images directly from R2. Heartbeats hit the Worker about every 45 seconds so the panel can show online / offline (`last_seen` within 150 seconds).

### Free Cloudflare deploy

Workers Free (checked against Cloudflare’s pricing docs): 100,000 requests/day, 10 ms CPU per request, static assets unmetered. D1: 5 million row reads/day, 100,000 writes/day, 5 GB. R2: 10 GB, 1 million Class A and 10 million Class B operations/month, egress free. The site is `https://vitrin.<account>.workers.dev`.

A TV that polls the Worker every 5 seconds uses on the order of 17,000 requests/day, so only a handful of always-on screens fit in the free request quota. Publish the manifest and images on the public R2 URL and the playback GETs stay off the Worker. Heartbeats are about 2,000 Worker requests and about 1,400 D1 writes per TV per day. R2 Class B at a 5 second poll is about 500,000 reads per TV per month, so the free 10 million covers on the order of 15–20 always-on screens before the small Class B overage ($0.36 per extra million). That is the free start; a busy rollout moves to Workers Paid ($5/month includes 10 million requests) or a VPS.

1. Create a free Cloudflare account.
2. `npm ci && npm run build`
3. `npx wrangler login`
4. `npx wrangler d1 create vitrin` and paste `database_id` into `wrangler.jsonc`.
5. `npx wrangler r2 bucket create vitrin-media`
6. `npx wrangler d1 execute vitrin --remote --file=./migrations/0001_init.sql`
7. `npx wrangler secret put JWT_SECRET` (use `openssl rand -base64 32`)
8. `npx wrangler secret put SUPER_ADMIN_PASSWORD`
9. In the R2 bucket, enable the public r2.dev URL. Add to `wrangler.jsonc` `vars`:
   `"R2_PUBLIC_BASE_URL": "https://pub-xxxx.r2.dev"`
   Then `npx wrangler r2 bucket cors set vitrin-media --file r2-cors.json` (or the dashboard CORS editor) so Tizen and the browser can read the files.
10. `npx wrangler deploy`
11. Open the workers.dev URL. Sign in with `SUPER_ADMIN_EMAIL` (default `cem@vitrin.local`) and the password from step 8.

Leave `SEED_DEMO` false on this deploy. The demo password ships in the repo and is only for local Compose.

The first request also runs `CREATE TABLE IF NOT EXISTS`, so a missed migrate still comes up. Prefer the explicit migrate so the first hit stays inside the CPU limit.

### Docker Compose (VPS later)

```bash
docker compose up --build -d
```

One container, SQLite and images on the `vitrin-data` volume, port 8080. Change `JWT_SECRET`, `SUPER_ADMIN_PASSWORD`, and set `SEED_DEMO=false` before the port is public. Put Caddy or nginx with HTTPS in front when you have a domain. WebSockets are not required; the player polls.

Local Node without Docker:

```bash
cp .env.example .env
npm ci
npm test
npm run build
npm start
```

`npm run dev` reloads the API. `npm run dev:admin` is the Vite panel on port 5173, proxying the API.

### Onboard a business

1. Open `/play/` (or install the APK / widget) and note the screen ID, password, and QR.
2. Either scan the QR and edit that screen immediately, or create a business account and add the screen with the same ID and password.
3. Add priced items, or switch the menu to images and upload boards. Assign a menu per TV from the dashboard.
4. Change a price. The player picks it up on the next poll (about 5 seconds) without a reboot.
5. As super admin, pause the business. The TV switches to the paused screen on the next poll.

### Keep the TV on

The player shows a chip: **Screen staying on**, **Check a TV setting**, or **Cannot keep the screen on**. Open it with OK / Enter. It lists each hold and the last log lines. Android also mirrors the log to logcat tag `VitrinAwake`.

The web preview uses the Screen Wake Lock API when the browser allows it. A desktop browser may release that lock when the tab is hidden; the chip records the release. The TV shells do not depend on it.

#### Android TV / Google TV / boxes

While the activity is in front:

- `WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON`
- `setTurnScreenOn(true)` and `setShowWhenLocked(true)`, plus the older window flags for boxes that still honor them
- a `SCREEN_BRIGHT_WAKE_LOCK` acquired with `ACQUIRE_CAUSES_WAKEUP` (deprecated, still the hold many firmwares actually honor)
- immersive sticky fullscreen, both orientations

`KeepAwakeService` is a foreground service (`specialUse`: this is a signage display, not a media session) with a partial wake lock and `START_STICKY`. If the process or the activity is destroyed, the service and a 4 second `AlarmManager` broadcast start it again. After the activity has been paused for 2 minutes (Home pressed), the service brings the menu back. That pause gives you time to change system settings. Force-stop cancels the alarms until the next manual launch; that is Android’s rule.

The self-check reads, when the OS allows a third-party app to read them:

- `screen_off_timeout` (warns unless it is already “never” / at least 24 hours)
- `screensaver_enabled`
- `hdmi_control_auto_device_off_enabled`
- whether battery optimizations ignore Vitrin

Turn these off on the device. Menu names vary by brand and year:

- Settings → Device Preferences → Screen saver → **None**. Also turn off Daydream and Ambient mode.
- Settings → Device Preferences → Energy saver, or System → Power → Sleep / Inactivity → **Never**.
- Settings → Display & Sound → Advanced → HDMI-CEC, sometimes under Inputs. Turn off **Set device to sleep** / **Auto device off** on the box and on the TV. CEC lets either side cut power to the other.
- If a battery screen exists: Apps → Vitrin → Battery → **Unrestricted**.
- Some cheap boxes hide a “sleep when idle” switch in their vendor settings app. Set it to never.
- Do not rely on the HDMI source’s power sync to keep a commercial display on.

The app is also registered as a launcher (`HOME` + `LEANBACK_LAUNCHER`) so a box can boot straight into the menu. On Android 10 and newer, starting an activity from boot is sometimes blocked until the app has been opened once or is the default home app. Set Vitrin as the home app on a dedicated box.

Build a sideloadable APK:

```bash
node scripts/sync-player.mjs
cd android && chmod +x ./gradlew && ./gradlew assembleDebug
```

The debug APK is signed with the Android debug key and installs with `adb install -r app/build/outputs/apk/debug/app-debug.apk`. GitHub Actions workflow `Android APK` uploads that artifact. Replace the debug keystore before any store listing.

#### Samsung Tizen

`player/awake.js` runs on a timer (every 60 seconds) and again whenever the page becomes visible:

- `tizen.power.request("SCREEN", "SCREEN_NORMAL")`
- `tizen.power.turnScreenOn()` when that method exists
- `webapis.appcommon.setScreenSaver(SCREEN_SAVER_OFF)` (numeric `0` if the enum is missing)

Success and failure are appended to the on-screen log. `config.xml` asks for `http://tizen.org/privilege/power` and `http://developer.samsung.com/privilege/productinfo` (AppCommon). If the packager rejects the productinfo privilege, remove that line; the `try/catch` keeps the app on screen and the log shows the failure.

These calls do not flip **Auto Power Off**. On the TV:

- Settings → General → Power and Energy Saving. Older Tizen: Settings → System → Eco Solution. Set **Auto Power Off** to **Off**.
- **Sleep Timer** off. It may live under General → System Manager → Time, or System → Time → Sleep Timer.
- **No Signal Power Off** off, and the eco sensor / ambient dimming off if the panel still dims.
- The self-check cannot read those menus. If the panel still sleeps while the chip says the power request is OK, Auto Power Off is still on.

Portrait and landscape both follow the viewport. The widget’s `screen-orientation` is landscape because most Samsung TV browsers start that way; a commercial display rotated in its own service menu gets the portrait layout from CSS.

**Install (developer mode)**

1. On the TV, open Apps and press `1 2 3 4 5` on the remote (some models: Settings → Support → Device Care → Developer mode). Turn Developer Mode on and enter your computer’s IP. Reboot the TV.
2. Install [Tizen Studio](https://developer.tizen.org/development/tizen-studio/download) with the TV extension and the Certificate Manager.
3. Device Manager → scan or add the TV (port 26101). Note the DUID.
4. Certificate Manager → Samsung TV certificate for that DUID. Author and distributor certificates are both required.
5. Package and install:

```bash
bash scripts/build-wgt.sh
# produces dist-pkg/Vitrin.wgt — unsigned, not installable yet
tizen package -t wgt -s <YourProfile> -- project/tizen
tizen install -n Vitrin.wgt -t <DeviceName>
```

The repo script zips `config.xml`, `index.html`, `icon.png`, and the player scripts into an unsigned `.wgt`. CI uploads that unsigned archive as `vitrin-tizen-wgt`. A TV rejects it until Tizen Studio signs it. Developer certificates typically expire after about a year; the app then fails to launch until you re-sign. That looks like a dead screen, not a sleep timer.

**Samsung Seller Office**

A public store listing needs a Samsung partner account, a store signing certificate (separate from the sideload certificate), privacy policy, screenshots, and an age rating. Reviewers look at privileges. `power` and productinfo may need a short justification: the app is a menu board and must suppress the screensaver. Signage fleets more often sideload, or use Samsung’s B2B tools (LYNK REACH / MagicINFO / Knox), than the consumer store. Hosted-web-app submissions that are only a browser pointed at a URL are a poor fit; this package ships the player and calls TV power APIs.

### Security

- Argon-style cost is PBKDF2 with a server pepper (`JWT_SECRET`). Set a long random secret.
- Screen passwords and device tokens are not returned after bootstrap. Device tokens are stored as SHA-256.
- Cross-tenant IDs respond 404.
- Uploads are limited to 6 MB and must match PNG, JPEG, WEBP, or GIF magic bytes.
- Login and bootstrap are rate-limited per isolate. That is a best-effort brake, not a global firewall.
- Menu images are public by unguessable URL because a television in a dining room is displaying them.
- Cookies are `HttpOnly` and `Secure` on HTTPS. The panel also keeps a bearer token in `sessionStorage`.

### Tests

`npm test` covers health, hashed passwords, screen-password price edits and manifest refresh, tenant isolation, claim conflicts, subscription pause, and image upload. It uses in-memory `node:sqlite`.

### What was exercised here

The API tests, the admin TypeScript build, the Node server, and a headless browser pass over the panel and the player (pairing card, template menu, price change, awake chip) ran in this workspace. Docker Compose is the VPS path; this environment has no Docker daemon, so the image was not booted here. The container command is `node dist/index.node.js`, which is the same process used locally.

Not run on hardware: a physical Android TV or box, a Samsung Tizen TV, HDMI-CEC power behavior, and a live Cloudflare account. The awake self-check is there so the first install on a real set shows which hold succeeded and which system timer is still armed.

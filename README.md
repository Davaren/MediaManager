# Media Manager

Media Manager is a cross-platform desktop app for organizing, browsing, and editing your photo and video library. Add folders on your computer as managed locations—the app indexes them in place (no copying required) and keeps the index up to date with incremental rescans. Browse thousands of items in a fast virtualized grid, open a full-screen lightbox, edit photos non-destructively, find and remove duplicates, and optionally run local AI analysis for faces, people grouping, scene tags, and vision captions.

Phone backup browsing (iOS and Android) lets you explore photos, messages, and other media from device backups without restoring to a phone. A companion mobile app (Android and iPhone) provides a lighter gallery experience on the go; full library management and AI features are available on desktop.

Built with **Electron**, **React**, **Vite**, and **TypeScript**. The same UI can also run in a browser against a local Node server, and a **Capacitor** shell provides mobile gallery access.

## What you can do

- **Managed locations** — Add folders to your library; indexed in place and rescanned incrementally.
- **Media library** — Virtualized thumbnail grid with sorting, filtering, and a lightbox viewer.
- **Duplicate removal** — SHA-256 exact copies and dHash visual similarity with an adjustable threshold.
- **Photo editor** — Non-destructive layered editing with export.
- **Local AI** (desktop) — Face detection, people grouping, scene tags, and Ollama vision captions.
- **Phone backups** (desktop) — Browse iOS and Android backup media and messages.
- **Light & dark themes** — Follow system preference or override manually.

---

## Install and run — Windows

### Prerequisites

- **Windows 10 or 11**
- **Node.js 20+** — [nodejs.org](https://nodejs.org/) (includes npm)
- **Git** (optional) — only needed if cloning the repository

### From source (development)

1. Clone or download this repository.
2. Open **PowerShell** or **Command Prompt** in the project folder.
3. Install dependencies and start the app:

```bash
npm install
npm run dev
```

The first `npm install` may take several minutes while native modules (`sharp`, `ffmpeg-static`, `canvas`, etc.) download Windows binaries.

`npm run dev` starts the Vite dev server and opens the Electron window. Leave the terminal open while developing.

### Build a Windows installer

```bash
npm run dist:win
```

Output: `dist/*.exe` (NSIS installer). Run the installer like any other Windows application—no Node.js required on the target machine.

### App data (Windows)

Settings, the media index, and thumbnails are stored at:

`%APPDATA%\media-manager`

---

## Install and run — macOS

### Prerequisites

- **macOS 12 (Monterey) or later** — Apple Silicon or Intel
- **Node.js 20+** — [nodejs.org](https://nodejs.org/) or [Homebrew](https://brew.sh/) (`brew install node`)
- **Xcode Command Line Tools** — required for native module compilation:

```bash
xcode-select --install
```

### From source (development)

1. Clone or download this repository.
2. Open **Terminal** in the project folder.
3. Install dependencies and start the app:

```bash
npm install
npm run dev
```

Run `npm install` on macOS so native modules fetch the correct darwin binaries. The first install may take several minutes.

`npm run dev` starts the Vite dev server and opens the Electron window. Leave the terminal open while developing.

### Build a macOS app

```bash
npm run dist:mac
```

Output: `dist/*.dmg` and `dist/*.zip`. Open the `.dmg`, drag Media Manager to Applications, and launch from there.

### App data (macOS)

Settings, the media index, and thumbnails are stored at:

`~/Library/Application Support/media-manager`

---

## Supported platforms

| Platform | Shell | Backend | Feature set |
| --- | --- | --- | --- |
| Windows / macOS | Electron | `server/core/` via IPC | **Full** — folders, organize, dupes, editor, trash, AI |
| Any OS (browser) | Vite + HTTP | `server/index.ts` on `:8787` | **Near-full** — no reveal-in-folder, open-external, or recycle-bin |
| Android / iPhone | Capacitor WebView | `src/platform/mobile/` | **Subset** — device gallery, browse, lightbox, editor, dupes; no AI or organize-in-place |

**AI policy:** Face detection, people, scene tags, and Ollama are **desktop/server-only**. The mobile app hides Analyze, People, and AI Settings.

## Server / browser mode

Run the React UI in a browser with a headless Node server backend. Useful on Linux or for remote access.

### Development

```bash
npm install
npm run dev:web
```

Vite serves the UI on `http://127.0.0.1:2958` and proxies `/api` to the server on port `8787`.

### Production build

```bash
npm run dist:web
node dist-server/index.js
```

Serve the `dist/` folder with any static host and point `VITE_API_BASE` at the server API.

### App data

`~/.media-manager` (or set `MEDIA_MANAGER_DATA_DIR`).

Permanent delete is used instead of recycle-bin/trash in browser mode.

### Security (server / browser mode)

- **`MEDIA_MANAGER_HOST`** — bind address for the API server (default `127.0.0.1`). Use `127.0.0.1` for local-only access; set to `0.0.0.0` only when you intend to expose the server on your network.
- **`MEDIA_MANAGER_TOKEN`** — when set, every `/api/*` request (including SSE `/api/events`) must include `Authorization: Bearer <token>`. Omit on trusted localhost dev; set a strong random token when the server is reachable beyond your machine.

Example:

```bash
MEDIA_MANAGER_HOST=127.0.0.1 MEDIA_MANAGER_TOKEN=your-secret-token node dist-server/index.js
```

### Mobile browser (phone / tablet)

The same browser UI adapts to narrow viewports (≤900px width):

- **Navigation hub** (≤600px): Browse (with location tree), People, Tools, Tasks, and Settings — drill in with a back button; no bottom tab bar
- **App rail + location scope** (601px+): four primary zones in a left rail with a location tree below
- **Touch-first** photo grid (always-visible selection, swipe lightbox navigation, pinch-to-zoom)
- **Preview sheet** instead of a side preview panel
- **Mobile editor** with crop, rotate, flip, and basic adjustments (full desktop editor remains on wide screens)
- **Theme and global settings** live under Settings → Appearance (not in toolbars)
- **Add folder** prompts for a server-side path (folders are indexed where the Node server runs, not on the phone)

Test locally with Chrome DevTools device mode or open `http://<your-pc-ip>:2958` from a phone on the same network while `npm run dev:web` is running. Set `MEDIA_MANAGER_HOST=0.0.0.0` on the server if needed.

## Android (Capacitor)

### Prerequisites

- Android Studio (SDK 34+)
- JDK 17

### Development

```bash
npm install
npm run build:mobile
npm run open:android
```

Run from Android Studio on an emulator or USB device, or:

```bash
npx cap run android
```

### Permissions

`READ_MEDIA_IMAGES`, `READ_MEDIA_VIDEO` (and legacy storage on API ≤ 32).

### App data

Capacitor Preferences and app-private storage.

## iPhone / iPad (Capacitor)

### Prerequisites

- macOS with Xcode 15+
- Apple Developer account (device testing; App Store for release)

### Development

```bash
npm install
npm run build:mobile
npm run open:ios
```

Run from Xcode on a simulator or device.

### Permissions

`NSPhotoLibraryUsageDescription` in `ios/App/App/Info.plist`.

### App data

App sandbox via Capacitor Preferences.

### Mobile limits

- iOS: photo library only (no arbitrary folder scan).
- Android: device gallery; optional SAF folder grants planned as follow-up.
- No organize-in-place, AI analysis, or phone backup browsing on mobile.

## Scripts reference

| Script | Description |
| --- | --- |
| `npm run dev` | Electron desktop dev (Vite + Electron) |
| `npm run dev:web` | Browser UI + API server |
| `npm run dev:server` | API server only (`:8787`) |
| `npm run build` | Build renderer + Electron main |
| `npm run dist:win` | Windows Electron installer |
| `npm run dist:mac` | macOS Electron installer (dmg + zip) |
| `npm run dist:desktop` | Windows + macOS installers |
| `npm run dist` | Alias for `dist:win` |
| `npm run dist:web` | Production web + server bundles |
| `npm run build:mobile` | Vite build + `cap sync` |
| `npm run open:android` | Open Android Studio project |
| `npm run open:ios` | Open Xcode project |
| `npm run typecheck` | Type-check the project |
| `npm run test` | Run server and client tests |

## Platform feature differences

| Feature | Electron | Browser/server | Mobile |
| --- | --- | --- | --- |
| Managed folders | Yes | Yes | Device gallery |
| Organize in place | Yes | Yes | No |
| AI / People | Yes | Yes | No |
| Reveal in folder | Yes | No | No |
| Open externally | Yes | No | No |
| Recycle bin / Trash | Yes | Permanent delete | Gallery delete |
| Video thumbnails | Yes (ffmpeg) | Yes | Deferred (photos-first) |

Trash wording: **Recycle Bin** on Windows, **Trash** on macOS Electron.

## AI models (desktop / server)

Batch photo analysis and the **Library Assistant** use separate model roles when configured with **Ollama**:

| Role | Purpose | Recommended default |
| --- | --- | --- |
| **Vision** | Describe photo pixels (`/api/chat` + images) | `llama3.2-vision` |
| **Caption** | Format `CAPTION:` / `TAGS:` after vision | `llama3.2` |
| **Agent** | Natural language library search (Assistant only) | e.g. `qwen3.6` (opt-in) |

Cloud presets (OpenAI, Grok, etc.) use a **single multimodal model** for captions; vision and agent fields are hidden or optional.

Configure models under **Settings → AI**. Enable **Library Assistant** separately — the agent model is never loaded during batch analyze.

Open **Assistant** in the root nav to search your library in plain language (e.g. “photos of Sarah”, “beach vacation 2019”). Matching filters apply to Browse when you tap **View N photos**.

### Assistant tools

Under **Settings → AI → Assistant tools**, enable or disable individual capabilities:

| Category | Examples | Default |
| --- | --- | --- |
| Search | Search photos, find similar | On |
| Library info | List people/locations, describe a photo | On |
| Organize | Preview organize plan | On |
| Duplicates / Analysis | Start duplicate scan, start AI analysis | **Off** |

**Action** tools (organize apply, duplicate scan, analysis) require an explicit **Confirm** step in the Assistant chat before anything runs. The agent model is never used during batch photo analysis.

**Library Assistant** is desktop/server-only; the mobile app does not expose it.

## Architecture

```text
src/shell/           Bootstrap, AppContent, session providers
src/modules/         Feature modules (library, people, phone, editor, tools, assistant, settings)
src/kernel/          Cross-feature runtime (media-host, library-grid, photo-cache)
src/shared/          Types, API contract (routes.ts), parsers
src/navigation/      Route shells (import screens via @modules/*)
src/orchestration/   Event bus + per-domain subscribers
src/api.ts           Routes to Electron IPC, HTTP client, or mobile bridge
server/routes/       HTTP handlers split by domain
server/core/         Backend services, catalog, AI, backups
electron/            Thin Electron shell: window, protocols, IPC
src/platform/mobile/ Capacitor gallery bridge (subset MediaManagerApi)
```

See [docs/MODULES.md](docs/MODULES.md) for module layout, import rules, and path aliases (`@modules/*`, `@kernel/*`, `@shell/*`, `@shared/*`).

- **Electron:** custom `thumb://`, `media://`, `edit-base://` protocols.
- **Browser:** `/api/media/...` HTTP routes.
- **Mobile:** blob URLs from cached thumbnails and gallery assets.

Native dependencies (`sharp`, `ffmpeg-static`, `canvas`, `@vladmandic/face-api`, `better-sqlite3`) are unpacked from the Electron asar and must be installed on the OS where you build desktop installers.

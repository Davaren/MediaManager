# Media Manager

A cross-platform media manager and viewer built with Electron, React, Vite, and TypeScript. Browse managed folders, edit photos, find duplicates, and run local AI analysis on desktop and server mode. A Capacitor mobile shell provides gallery browsing on Android and iPhone.

## Supported platforms

| Platform | Shell | Backend | Feature set |
| --- | --- | --- | --- |
| Windows / macOS | Electron | `server/core/` via IPC | **Full** — folders, organize, dupes, editor, trash, AI |
| Any OS (browser) | Vite + HTTP | `server/index.ts` on `:8787` | **Near-full** — no reveal-in-folder, open-external, or recycle-bin |
| Android / iPhone | Capacitor WebView | `src/platform/mobile/` | **Subset** — device gallery, browse, lightbox, editor, dupes; no AI or organize-in-place |

**AI policy:** Face detection, people, scene tags, and Ollama are **desktop/server-only**. The mobile app hides Analyze, People, and AI Settings.

## Features

- **Managed locations** — add folders to your library; indexed in place and rescanned incrementally.
- **Media library** — virtualized thumbnail grid with sorting, location filtering, and lightbox viewer.
- **Light & dark themes** — system preference with manual override.
- **Duplicate removal** — SHA-256 exact copies and dHash visual similarity with adjustable threshold.
- **Photo editor** — non-destructive layered editing with export.
- **Local AI** (desktop/server) — face detection, people grouping, scene tags, Ollama vision captions.
- **Phone backups** (desktop/server) — browse iOS and Android backup media and messages.

## Prerequisites (all environments)

- Node.js 20+
- npm

## Windows (Electron)

### Development

```bash
npm install
npm run dev
```

### Build installer

```bash
npm run dist:win
```

Output: `dist/*.exe` (NSIS).

### App data

`%APPDATA%/media-manager`

## macOS (Electron)

### Prerequisites

- macOS 12+ (Apple Silicon or Intel)
- Xcode Command Line Tools (`xcode-select --install`)

### Development

```bash
npm install
npm run dev
```

### Build installer

```bash
npm run dist:mac
```

Output: `dist/*.dmg`, `dist/*.zip`.

Run `npm install` on macOS so native modules (`sharp`, `ffmpeg-static`, `canvas`, etc.) fetch darwin binaries.

### App data

`~/Library/Application Support/media-manager`

## Server / browser mode

Run the React UI in a browser with a headless Node server backend. Useful on Linux or for remote access.

### Development

```bash
npm install
npm run dev:web
```

Vite serves the UI on `http://127.0.0.1:5173` and proxies `/api` to the server on port `8787`.

### Production build

```bash
npm run dist:web
node dist-server/index.js
```

Serve the `dist/` folder with any static host and point `VITE_API_BASE` at the server API.

### App data

`~/.media-manager` (or set `MEDIA_MANAGER_DATA_DIR`).

Permanent delete is used instead of recycle-bin/trash in browser mode.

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

## Architecture

```text
src/          React UI (library, editor, wizards)
src/api.ts    Routes to Electron IPC, HTTP client, or mobile bridge
server/core/  Shared backend: scan, index, thumbs, dupes, organize, edits, AI
electron/     Thin Electron shell: window, protocols, IPC
server/       HTTP + SSE server for browser mode
src/platform/mobile/  Capacitor gallery bridge (subset MediaManagerApi)
```

- **Electron:** custom `thumb://`, `media://`, `edit-base://` protocols.
- **Browser:** `/api/media/...` HTTP routes.
- **Mobile:** blob URLs from cached thumbnails and gallery assets.

Native dependencies (`sharp`, `ffmpeg-static`, `canvas`, `@vladmandic/face-api`, `better-sqlite3`) are unpacked from the Electron asar and must be installed on the OS where you build desktop installers.

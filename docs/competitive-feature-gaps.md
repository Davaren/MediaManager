# Competitive Feature Gaps — Google Photos & Amazon Photos

Internal product reference for roadmap planning. Lists capabilities present in **Google Photos** and/or **Amazon Photos** that **Media Manager does not currently offer**, with notes on architectural context and partial overlaps.

**Last reviewed:** June 2026

---

## Architectural context

Media Manager is **local-first**: it indexes folders and phone backup files on disk, with optional local AI. Google Photos and Amazon Photos are **cloud-first**: automatic upload, cross-device sync, and social/sharing layers.

Many gaps below are intentional design choices, not oversights. Roadmap readers should not treat every cloud feature as a must-ship item.

**Media Manager baseline:** [README.md](../README.md), [application-manual.md](./application-manual.md), [src/platform/capabilities.ts](../src/platform/capabilities.ts)

```mermaid
flowchart LR
  subgraph cloud [GooglePhotos_AmazonPhotos]
    AutoUpload[Auto cloud backup]
    Sync[Cross-device sync]
    Share[Sharing and collaboration]
    CloudAI[Cloud AI editing]
    Print[Print and merchandise]
    SmartHome[Echo FireTV Chromecast]
  end
  subgraph local [MediaManager]
    Index[In-place folder indexing]
    BackupBrowse[Local phone backup browse]
    LocalAI[Local AI faces tags assistant]
    Editor[Manual layered editor]
    Dupes[Duplicate removal]
    Organize[File organizer]
  end
  cloud -.->|"not in MM"| local
```

---

## Summary matrix

| Feature area | Google Photos | Amazon Photos | MM status | Notes |
| --- | --- | --- | --- | --- |
| Cloud storage & backup | Yes | Yes | **Missing** | MM indexes local folders; no upload pipeline |
| Cross-device sync | Yes | Yes | **Missing** | Client↔server index sync only, not cloud library sync |
| Sharing & collaboration | Yes | Yes | **Missing** | HTML/person/query export only |
| Cloud AI photo editing | Yes (extensive) | Basic | **Missing** | MM has manual layered editor + separate ComfyUI wizard |
| AI organization & curation | Yes | Yes | **Missing** | No Memories, Photo Stacks, or auto montages |
| Natural-language search | Yes | Yes | **Partial** | Search Hub + Library Assistant (local NL → filters) |
| Face/people grouping | Yes | Yes | **Partial** | Local AI People hub; no pet groups, no partner auto-share |
| Duplicate handling | Yes (auto) | No | **Partial** | SHA-256 + dHash review/trash; manual workflow |
| Image/video generation | Yes | No | **Different approach** | ComfyUI integration; not one-tap in-viewer edits |
| Map & places | Yes | Yes | **Partial** | EXIF map + Nominatim geocoding; no cloud place albums |
| Privacy (locked/hidden albums) | Yes | No | **Missing** | Files on disk with normal OS permissions |
| Print & merchandise | Yes | Yes | **Missing** | HTML export only |
| Smart home / TV display | Partial | Yes | **Missing** | Desktop, browser server, Capacitor mobile only |
| Subscription / storage billing | Yes | Yes | **Missing** | One-time purchase local app |

---

## Gap details

### A. Cloud storage and backup `[Both]`

- Automatic photo/video upload from phone camera roll
- Cross-device library sync (phone, tablet, web, TV)
- Cloud storage tiers (Google: 15 GB free account storage shared with Gmail/Drive; Google One paid plans; Amazon: Prime unlimited photos + 5 GB video, 5 GB combined for non-Prime, paid expansion)
- Auto-save / backup-on-WiFi with "free up device space" after upload
- Device-loss protection via cloud copy
- Migration/import wizards from other cloud providers (Amazon explicitly offers provider migration)

**MM context:** Media Manager indexes local folders and reads local iOS/Android backup files; there is no network upload pipeline (`server/core/backups/`). iCloud network backup is flagged as out of scope in commercial-licensing rules.

---

### B. Sharing and collaboration `[Both]`

- Share individual photos, albums, or highlight videos to contacts
- Shared albums with multi-user contribution
- Share via link, QR code `[Google]`, SMS/email/social apps
- Comments and reactions on shared content `[Amazon]` (Sharing Groups)
- **Partner sharing** — auto-sync all or selected-person photos with one trusted partner `[Google]`
- **Family Vault** — up to six members with shared collection plus private accounts `[Amazon]`
- **Sharing Groups** — up to 2,500 groups, 50 members each `[Amazon]`
- Recipients need no account `[Amazon]` / work without the Google Photos app `[Google]`

**MM context:** Export wizards only (`server/core/export/photosExport.ts`); no recipient management, shared libraries, or real-time collaboration.

---

### C. Cloud AI photo/video editing `[Google primary]`

Google-specific (Amazon offers basic edit/upload, not this depth):

- Magic Eraser / object removal
- Photo Unblur
- Reimagine (generative scene modification)
- Move / reposition objects
- Auto frame (composition)
- Help me edit — conversational Gemini edits by text or voice
- Portrait lighting adjustment
- Remix — style transforms (anime, watercolor, sketch, 3D)
- Photo to Video — ~6-second animated clips (Veo)
- Highlight Video — auto-generated memory montages
- Create tab — collages, remixes, photo-to-video in one flow
- C2PA Content Credentials / AI edit transparency

**MM context:** Non-destructive **manual** layered editor (`src/editor/tools/index.ts`); ComfyUI image/video generation is a separate AI Hub wizard, not integrated one-tap in-viewer cloud edits.

---

### D. AI organization and curation `[Both]`

- **Memories** / "on this day" curated slideshows with music
- **Photo Stacks** — AI groups burst/similar shots under one thumbnail with top-pick selection `[Google]`
- Auto document albums (screenshots, receipts, notes) `[Google]`
- Automatic cloud duplicate cleanup `[Google]`
- Curated "top shots" / highlight reels for sharing `[Google]`
- "Re-live memories" date-based resurfacing with music `[Amazon]`

**MM context:** Group-by date, place, and type filters exist; no proactive memory surfacing, burst stacking UI, or auto-generated highlight reels.

---

### E. Search and discovery `[Both]`

- Cloud natural-language search across full backed-up library ("beach sunset", birthday themes) — beyond MM's local NL parser
- Search by arbitrary objects, food emoji, activities without prior tagging
- Pet face groups `[Google]`
- Alexa voice search on Echo/Fire TV ("show my photos of sunsets") `[Amazon]`

**MM context:** Search Hub + Library Assistant cover structured natural language → filter chips locally; no Alexa/Echo integration; pet-specific grouping is not a documented AI capability (`src/shared/aiCapabilities.ts`).

---

### F. Privacy and access control `[Google]`

- Locked Folder — passcode-protected hidden album (with optional cloud backup)
- Block faces from Memories
- Partner-sharing exclusion rules for archived/locked content

**MM context:** No encrypted or hidden album concept; files remain on disk with normal OS file permissions.

---

### G. Print and physical products `[Both]`

- Photo prints (multiple sizes and paper types)
- Photo books
- Canvas / wall art `[Google]`
- Holiday cards and custom gifts `[Amazon]`
- Prime free print delivery / Shutterfly discounts `[Amazon US]`

**MM context:** HTML export only; no print fulfillment or merchandise pipeline.

---

### H. Smart home and device ecosystem `[Amazon primary, Google partial]`

**Amazon:**

- Echo Show / Echo Spot photo frame and slideshow
- Fire TV screensaver from Amazon Photos
- Alexa voice commands for photo display
- Fire Tablet deep integration

**Google:**

- Chromecast / Google TV photo display
- Deep iOS onboarding sync (Google Photos as iPhone gallery companion)

**MM context:** Desktop Electron, browser+server, and Capacitor mobile; no TV or smart-display targets.

---

### I. Subscription and account model `[Both]`

- Prime membership bundling `[Amazon]`
- Google One storage plans `[Google]`
- Household / family plan benefit sharing
- Storage quota management and upgrade flows

**MM context:** One-time purchase local app; no cloud storage billing or account tiers.

---

## Not gaps — Media Manager differentiators

These capabilities are **not** offered by Google Photos or Amazon Photos (or are materially different). Included so roadmap readers see the full competitive picture.

| Capability | Notes |
| --- | --- |
| In-place folder indexing | Files stay on disk; no cloud lock-in or upload required |
| Local iOS/Android backup browsing | Messages, contacts, calendar, notes, email, browser history, music, camera roll from iTunes/Finder folders or `.ab` files |
| Corrupted JPEG repair | Detect and recover damaged files with `.bak` preserved |
| Auto-straighten | Detect and fix sideways photos; per-photo restore |
| Date/type file organizer | Move files into folder patterns with preview plan |
| Local-only AI | Face detection, people grouping, scene tags, captions without uploading library to a cloud |
| Duplicate removal | SHA-256 exact + dHash visual similarity with review workflow |
| Phone backup export/merge | Export or merge backup contents to browsable folder structures |
| Metadata embed | Write caption, tags, rating, notes, date-taken into originals (JPEG, PNG, WebP, TIFF, AVIF, video containers) |
| Non-destructive layered editor | Full manual editing toolkit; originals untouched until export |
| Library Assistant + ComfyUI | Local NL search/chat and optional image/video generation |
| HTML/person/query export | Self-contained exports for offline viewing or archival |

---

## Sources

Cloud products change frequently; AI editing features especially roll out by region and device.

- [Google Photos product page](https://www.google.com/intl/en_us/photos/about/)
- [Google Photos Help — Photo Stacks](https://support.google.com/photos/answer/14169846)
- [Google Photos Help — Partner sharing](https://support.google.com/photos/answer/7378858)
- [Amazon Photos Help — Features](https://www.amazon.com/gp/help/customer/display.html?nodeId=GLSS4222BAQWWB3S)
- [Amazon Photos — Prime overview](https://www.aboutamazon.com/news/amazon-prime/how-to-use-amazon-photos-storage)
- [Amazon Help — Echo photo display](https://www.amazon.com/gp/help/customer/display.html?nodeId=GX89AZF5HTVZCPT7)

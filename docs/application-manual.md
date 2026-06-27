# Media Manager — Application Manual

Media Manager is a cross-platform desktop application for organizing, browsing, and editing your photo and video library. Add folders on your computer as **managed locations**—the app indexes them in place (no copying required) and keeps the index up to date with incremental rescans. Browse thousands of items in a fast virtualized grid, open a full-screen lightbox, edit photos non-destructively, find and remove duplicates, and optionally run local AI analysis for faces, people grouping, scene tags, and vision captions.

A companion mobile app (Android and iPhone) provides a lighter gallery experience on the go. Full library management and AI features are available on desktop.

For installation and build instructions, see the [project README](../README.md).

Developers: the codebase is organized into feature modules (`library`, `people`, `phone`, etc.) with a shared kernel and application shell. See [MODULES.md](MODULES.md) for layout and import rules.

---

## Table of contents

1. [Main interface](#main-interface)
2. [Managed locations](#managed-locations)
3. [Library](#library)
4. [Preview and lightbox](#preview-and-lightbox)
5. [Selection and bulk actions](#selection-and-bulk-actions)
6. [Duplicates](#duplicates)
7. [Organizer](#organizer)
8. [Repair photos](#repair-photos)
9. [Image editor](#image-editor)
10. [People and AI analysis](#people-and-ai-analysis)
11. [AI settings](#ai-settings)
12. [Phone backups](#phone-backups)
13. [Background tasks](#background-tasks)
14. [Keyboard shortcuts](#keyboard-shortcuts)
15. [Themes and appearance](#themes-and-appearance)
16. [Platform differences](#platform-differences)
17. [Data storage](#data-storage)
18. [Troubleshooting](#troubleshooting)

---

## Main interface

The app is organized around a **sidebar** on the left and a **main content area** on the right.

### Sidebar navigation

| Item | Purpose |
| --- | --- |
| **Library** | Browse your indexed photos and videos. Expand to see managed locations. |
| **People** | AI hub: browse people, run analysis, and review face/tag suggestions. (Desktop/server only.) |
| **Image Editor** | Open the non-destructive photo editor. |
| **Duplicates** | Find and remove exact and visually similar duplicates. |
| **Organizer** | Move files into date- or type-based folder structures. (Desktop/server only.) |
| **Repair photos** | Detect and recover corrupted image files. (Desktop/server only.) |

At the bottom of the sidebar, the **background tasks** panel shows running and recent operations (scans, duplicate searches, AI analysis, etc.).

### Toolbar

The top toolbar provides:

- **Search** — filter the library by filename, metadata, people, and tags.
- **View mode** — thumbnail size and layout (extra large through small icons, list, details, tiles).
- **Sort** — newest first, oldest first, or by name.
- **Filters** — media kind (photos, videos, music), grouping, backup source, edited-only, person, and tag filters.
- **Theme** — light, dark, or follow system preference.
- **Settings** — AI configuration (desktop/server only).

---

## Managed locations

A **managed location** is a folder on disk that Media Manager indexes and tracks. Files stay where they are; the app builds a searchable index with thumbnails and metadata.

### Adding a folder location

1. Click **+** next to **Library** in the sidebar, or
2. Drag a folder from your file manager onto the Library section in the sidebar.

The app scans the folder and indexes supported media files. Progress appears on the location row and in background tasks.

### Location actions

Each location row shows an icon, name, file count, and action buttons:

| Action | Description |
| --- | --- |
| **Rename** (✎) | Double-click the name or use the rename button. |
| **Rescan** (⟳) | Re-index the folder incrementally. |
| **Remove** (✕) | Remove the location from the app (does not delete files on disk). |
| **Unlock** (🔒) | Appears on locked phone backups; enter the backup password to browse contents. |

Click a location to filter the library to that folder. Child locations (nested folders added separately) appear indented under their parent.

### Supported media

The indexer recognizes common photo formats (JPEG, PNG, WebP, HEIC, GIF, etc.), video files (with ffmpeg-generated thumbnails), and audio files. Live Photos from iOS backups are linked when both still and video components are present.

---

## Library

The library is a virtualized grid that efficiently displays large collections.

### View modes

| Mode | Description |
| --- | --- |
| Extra large / Large / Medium / Small icons | Thumbnail grid at different sizes. |
| Tiles | Larger cells with filename below the thumbnail. |
| List | Compact rows with small thumbnails. |
| Details | List with column headers for sortable metadata. |

Your view mode preference is remembered between sessions.

### Sorting and grouping

- **Sort:** Newest first, oldest first, or by filename.
- **Group by:** None, year, month, day, or file type. Groups appear as labeled sections in the grid.

### Filtering

| Filter | Description |
| --- | --- |
| **Media kind** | All media, photos only, videos only, or music. |
| **Backup source** | For phone backups: camera roll, messages, music, or all. |
| **Edited only** | Show only photos with non-destructive edits. |
| **Person** | Filter to photos containing a specific person (from AI analysis). |
| **Tag** | Filter to photos with a specific scene tag. |
| **Similar** | After using "Show similar" on a photo, the library shows visually similar images. |
| **Search** | Text search across filenames, captions, tags, notes, and AI data. Open the **Search Hub** with **Ctrl+K** (or click the search field) for natural-language queries, quick scenarios, and filter previews. |

### Search Hub

Press **Ctrl+K** (or **Cmd+K** on macOS) anywhere in the library to open the Search Hub overlay. Type natural-language queries—the same parser powers the library assistant:

| Example | What it does |
| --- | --- |
| `Sarah` | Filter to photos of that person |
| `Darren and Tammara` | Both people in the same photo (`personMatch: all`) |
| `Darren or Tammara` | Either person (`personMatch: any`) |
| `photos of darren, jaden and paige` | Comma/Oxford lists = AND |
| `Sarah alone` | Only Sarah tagged (no other assigned people) |
| `rank 4+` / `★5 only` | Star rating from metadata |
| `tagged beach or sunset` | Tag OR (`tagMatch: any`) |
| `captioned "birthday cake"` | Caption/notes text search |
| `videos from 2024` | Kind + date range |
| `Thanksgiving 2024` | US holiday date range |
| `most recent 20` | Latest 20 items by date |
| `hide nsfw beach` | Text search while excluding photos tagged **nsfw** |
| `nsfw only` | Only photos tagged **nsfw** |

**Vision / activity phrases** (e.g. *smiling*, *playing*, *wearing red dress*) are searched as text against AI captions and scene tags—results require prior AI analysis on those photos.

**Pets and relations:** pet names may resolve via the People index or `pet`/`dog`/`cat` tags. Relational terms (`me`, `my mom`) resolve from assistant context when set; Search Hub may prompt for disambiguation.

The hub shows parsed filter chips before you apply. Use the scenario bar for one-click presets (Photos, Videos, Recent 20, etc.). Active filters appear as chips in the library toolbar with a **Clear all** action when any filter is set.

**Library Assistant** works for structured search **without a chat model** when *Library search* is enabled in Settings → AI. Connect a chat model for open-ended questions, library actions, and generation.

**NSFW filtering** uses the `nsfw` tag in the library index—not a separate analysis flag—so manual tags and AI suggestions behave the same way.


Toggle the preview pane from the toolbar to see a larger view of the selected photo alongside the grid. The preview pane supports:

- Previous/next navigation within the current view
- Zoom and pan (mouse wheel, drag, pinch on touch)
- Face overlay boxes (when AI analysis has run)
- Metadata editing
- Quick actions (edit, delete, show similar, etc.)

Resize the preview pane by dragging the handle between it and the grid.

### Opening photos

- **Single click** — select; opens preview if the pane is visible.
- **Double click** — open full-screen lightbox.
- **Right click** — context menu with all available actions.

---

## Preview and lightbox

### Lightbox

The lightbox is a full-screen viewer for photos and videos. It includes:

- **Navigation** — move between photos in the current filtered set.
- **Info panel** — metadata, AI analysis, faces, and tags.
- **Slideshow** — auto-advance through the current set (spacebar to toggle).
- **Face boxes** — toggle detected face rectangles.
- **Compare original** — view the unedited source image when edits exist.
- **Tag mode** — add or adjust face assignments directly on the image.

Videos play inline. Audio files show a playback control.

### Photo actions

Available actions depend on the photo type and platform. Common actions include:

| Action | Description |
| --- | --- |
| Open full screen | Enter lightbox from preview. |
| Edit | Open in the non-destructive image editor (photos only). |
| Edit metadata | Caption, tags, rating, notes, date taken. Stored in the app by default; use **Write to file** or **Embed metadata** to copy into the original file. |
| Show similar | Find visually similar photos using perceptual hashing. |
| Slideshow | Start slideshow from selection or current view. |
| AI Analyze | Queue selected photos for face/scene/caption analysis. |
| Send to folder | Move or copy files to another folder. |
| Download | Export photos from a phone backup to disk. |
| Reveal in folder | Open the file's location in the system file manager (desktop only). |
| Open externally | Open in the system's default app (desktop only). |
| View in Messages | Jump to the message thread for backup photos from Messages. |
| Repair | Attempt to fix a single corrupted photo. |
| Revert edits | Discard non-destructive edits and restore the original. |
| Delete | Move to Recycle Bin / Trash (desktop) or permanently delete (browser mode). |

---

## Selection and bulk actions

Select multiple photos to perform bulk operations.

| Input | Behavior |
| --- | --- |
| Click | Select one photo (replaces selection). |
| Ctrl+click | Toggle photo in selection. |
| Shift+click | Select a range from the anchor to the clicked photo. |

When photos are selected, a **selection banner** appears with counts and actions: send to folder, download (backup photos), embed metadata, delete, and clear selection.

### Embedding metadata in files

By default, captions, tags, ratings, notes, and date-taken values live in the app's own data store. Other apps will not see them until you embed metadata into the original files.

| Method | Description |
| --- | --- |
| **Write to file** | On a single photo's metadata panel, embed the current metadata after confirmation. |
| **Selection bar** | Embed metadata for all selected writable photos. |
| **Tools → Embed metadata** | Bulk embed for selected photos, the current library filter, or entire managed locations. |
| **Settings** | Enable **Write metadata to file when saving** to embed automatically after each metadata save. |

Supported formats include JPEG, PNG, WebP, TIFF, AVIF, and common video containers (metadata stream copy). HEIC, GIF, and BMP are skipped. Phone backup locations are read-only and are always skipped.

**Note:** embedding metadata in still images re-encodes the file at high quality (similar to rotate/export overwrite). Videos are updated without re-encoding the video stream.

---

## Duplicates

The Duplicates wizard finds exact copies and visually similar images across your managed folders.

### Steps

1. **Configure** — choose locations to scan, enable visual similarity, set the similarity threshold, and optionally enable empty-folder cleanup after deletion.
2. **Scanning** — the app hashes files (SHA-256 for exact matches, dHash for visual similarity) and groups duplicates.
3. **Review** — inspect each group side by side. Pick which copy to keep; others are marked for removal.
4. **Trashing** — confirmed duplicates are moved to the Recycle Bin / Trash.
5. **Done** — summary of removed files.

Phone backup locations are excluded from duplicate scans.

### Tips

- Start with exact duplicates only (disable visual similarity) for a faster first pass.
- Lower similarity thresholds find more near-duplicates but may include false positives.
- Use the preview pane within the review step to compare image quality before choosing which to keep.

---

## Organizer

The Organizer moves files into structured subfolders based on date or file type—without copying.

### Folder patterns

| Pattern | Example path |
| --- | --- |
| By year | `2024\IMG_0042.jpg` |
| By year and month | `2024\03 - March\IMG_0042.jpg` |
| By year, month, and day | `2024\03 - March\15\IMG_0042.jpg` |
| By file type | `JPG\IMG_0042.jpg` |

### Steps

1. **Configure** — select locations and a pattern. Optionally remove empty directories after moving.
2. **Preview** — review the planned moves before applying. No files are changed until you confirm.
3. **Applying** — files are moved on disk and the index is updated.
4. **Done** — summary of moved files.

Phone backup locations cannot be organized in place.

---

## Repair photos

The Repair wizard scans managed folders for photos that cannot be decoded (for example, truncated JPEGs). Recoverable files are re-encoded in place; the original is preserved as a `.bak` file next to it.

1. Select folder locations to scan.
2. Run the repair scan.
3. Review results: how many files were corrupt, how many were recovered, and per-file details.

This feature is available on desktop and server mode only.

---

## Image editor

The built-in editor provides non-destructive, layered editing. Original files on disk are never modified until you explicitly export or overwrite.

### Opening the editor

- Click **Image Editor** in the sidebar to start with a blank canvas, or
- Select a photo and choose **Edit** from the preview, lightbox, or context menu.

### Tools

| Group | Tools |
| --- | --- |
| **Selection** | Rectangle select, ellipse select, lasso, magic wand, move, move pixels |
| **Paint** | Pencil, brush, eraser, paint bucket, fill bucket, gradient, clone stamp, recolor, color picker |
| **Shapes** | Rectangle, ellipse, line, freeform, text |
| **View** | Pan, zoom |

Edits are stored as a layered project separate from the original file. Use **Revert edits** to discard all changes.

### Export

Export flattened images in JPEG, PNG, or WebP format. Options include:

- **Overwrite original** — replace the file on disk (with confirmation).
- **Export as new file** — save alongside the original.
- **Standalone export** — download from a blank-canvas session.

Set output dimensions, format, and quality before exporting.

---

## Places and GPS

Media Manager reads **GPS coordinates from photo EXIF** (and from iOS backup Photos.sqlite when available) during scan. This is separate from **managed folders** (library locations on disk).

### Terminology

| Term | Meaning |
| --- | --- |
| **Folder** | A managed library location (toolbar folder filter) |
| **Place** | Where a photo was taken (city/country from GPS) |

### Reverse geocoding (opt-in)

In **Settings → General → Places & GPS**, you can enable reverse geocoding. When enabled, coordinates are sent to [OpenStreetMap Nominatim](https://nominatim.org/) to resolve city and country names. Results are cached locally.

- **Re-read GPS from files** — backfill EXIF GPS for photos already in the library.
- **Geocode now** — resolve place names for photos that have coordinates but no cached place.

### Search and filters

- Search for **photos in Paris**, **from Italy**, **with location**, or **no location** in the search hub.
- Use the **Place** dropdown in the library toolbar to filter by city or geotagged status.
- **Group by country** or **Group by city** in the toolbar group menu.

### Map view

Click **Map** in the library toolbar to plot geotagged photos from the current filter on an OpenStreetMap map. Click a marker to open the photo.

---

## People and AI analysis

AI features run locally on desktop and server installations. The mobile app does not include analysis or people management.

### AI Hub tabs

| Tab | Purpose |
| --- | --- |
| **People** | Browse detected people, view their photos, merge duplicates, rename, and delete. |
| **Analyze** | Run face detection, scene tagging, and optional vision captions on selected locations or photos. |
| **Review** | Confirm or correct face clusters and accept/dismiss suggested scene tags. |

### Running analysis

1. Open **People** in the sidebar (AI Hub).
2. Go to the **Analyze** tab.
3. Select locations (or analyze only the currently selected photos).
4. Choose whether to generate captions (requires a configured remote LLM).
5. Start analysis. Progress appears in the wizard and background tasks panel.

Already-analyzed photos are skipped unless you enable **Force re-analyze**.

### People management

- **Create person** — add a named person manually.
- **Assign faces** — drag or pick faces from unknown clusters onto a person.
- **Merge people** — combine two person records into one.
- **Filter library** — click a person to show only their photos in the library.
- **Delete person** — remove the person label; faces become unknown again.

### Review queue

After analysis, the **Review** tab shows:

- **Faces** — clusters of similar unknown faces suggested as the same person. Accept, assign to an existing person, or exclude false matches.
- **Tags** — AI-suggested scene tags (e.g., "beach", "sunset"). Accept or dismiss in bulk.

A badge on the People nav item shows how many items need review.

---

## AI settings

Open **Settings** in the toolbar to configure AI behavior.

### Face detection tier

| Tier | Description |
| --- | --- |
| **Essential** | Face-api.js — fast, fully offline. Good default for most libraries. |
| **Enhanced** | AuraFace — higher accuracy; requires a one-time ~280 MB model download. |
| **Cloud** | AWS Rekognition or Azure Face — best accuracy; sends images to your cloud provider. |

### Vision captions

| Option | Description |
| --- | --- |
| **Off** | No automatic captions. |
| **Remote LLM** | Generate captions via Ollama, OpenAI-compatible APIs, or other configured endpoints. |

Configure the remote LLM base URL, model names, and caption prompt. Presets are available for common setups.

### Local image and video generation (ComfyUI)

Media Manager can generate images and short videos through a **local [ComfyUI](https://github.com/comfyanonymous/ComfyUI)** instance, from the **AI Hub → Generate** tab or the Library Assistant.

#### Setup

1. Install and run ComfyUI (default API: `http://127.0.0.1:8188`).
2. Place model checkpoints in ComfyUI’s `models/checkpoints` folder (or Flux UNET/CLIP/VAE files for the Flux preset).
3. In **Settings → AI → Library Assistant**, enable **Image generation** and/or **Video generation**.
4. Set the provider to **ComfyUI (local)** for each modality and enter your ComfyUI base URL.
5. Set the **checkpoint filename** to match a file in your ComfyUI models folder.

#### Bundled workflow presets

| Preset | Use |
| --- | --- |
| `flux-txt2img` | Text → image (Flux nodes: UNETLoader, DualCLIPLoader, VAELoader) |
| `sdxl-img2img` | Library photo → image (SDXL checkpoint + LoadImage) |
| `wan-t2v` | Text → video (requires **ComfyUI-VideoHelperSuite** for `VHS_VideoCombine`) |
| `wan-i2v` | Photo → video (same VHS requirement) |

Video presets expect Wan-style checkpoints; adjust the checkpoint name in Settings or use a **custom workflow** if your graph differs.

#### Custom workflows

1. In ComfyUI, build your graph and **Save (API Format)**.
2. In Settings, set **Custom workflow path** to the exported JSON file (overrides the bundled preset).
3. Optionally map logical keys (`prompt`, `negative`, `checkpoint`, `loadImage`, `editLoadImage1`–`3`, `ipLoadImage1`–`4`, `ipAdapterApply1`–`4`, `videoCombine`) to node ids under **advanced node mapping**.

#### Library Assistant

Ask the assistant to “generate an image of …” or “animate this photo”. With a photo in focus, reference-based img2img / i2v presets are selected automatically when using ComfyUI.

**Multi-reference image generation** (ComfyUI image presets: Qwen, Flux, SDXL):

- Select up to **7** library photos, or **6 photos plus a person avatar** when generating for someone on the People screen.
- The app sends two parallel reference paths:
  - **Edit slots (1–3):** full-frame photos for scene/composition (Qwen `image1`–`image3`).
  - **IP-Adapter slots (1–4):** portrait crops for likeness; the person avatar always uses IP slot 1 when available.
- Requires **ComfyUI_IPAdapter_plus** (or equivalent) and IP-Adapter model files configured under Settings → AI → Image generation → IP-Adapter model.
- **Best likeness:** use **1–3 solo portraits** where only the requested person’s face was detected. Group shots are used only when solo portraits are unavailable.
- The thumbnail strip in the assistant shows edit references; **IP-Adapter portrait crops** (avatar + face crops) drive identity.
- **Qwen person generation** defaults: IP-Adapter weight **0.85**, denoise **0.85** when portrait references are present. Override under Settings → AI → Image generation → IP-Adapter weight / Person likeness weight (Qwen).
- Remote providers (xAI, OpenAI) use a single reference image only — the first portrait or edit frame from the layout.

**AI Hub → Generate** uses the same multi-reference pipeline when you select photos in the library or on a **person’s photo grid** (People) before generating via the assistant or Generate tab.

#### Custom workflows (multi-reference)

When using a **custom workflow path**, map logical keys to your node ids (advanced node mapping):

`editLoadImage1`–`3`, `ipLoadImage1`–`4`, `ipAdapterLoader`, `ipAdapterApply1`–`4`, `clipVision`, `prompt`, `negative`, `checkpoint`, `sampler`, `latent`

Bundled presets include these nodes for Qwen, Flux, and SDXL. Custom graphs must provide compatible node types for multi-reference jobs.

### Likeness tuning

Adjust how aggressively the app clusters and matches faces:

- Cluster threshold
- Auto-assign and match score/margin thresholds

Use the **Re-embed faces** action after changing face tiers or likeness settings to rebuild face embeddings.

---

## Phone backups

Browse photos, messages, and other data from iOS and Android device backups without restoring to a phone.

### Adding a backup

1. Click the **📱** button next to Library in the sidebar.
2. Choose an:
   - **iPhone/iTunes backup folder** — contains `Manifest.db`
   - **Android `.ab` backup file**
3. For encrypted iOS backups, enter the backup password when prompted.

When the backup includes owner metadata (for example an iOS **Display Name** in `Info.plist`, or a Contacts “Me” card after unlock), the location is labeled automatically, e.g. `Sarah Chen - Jun 15, 2024 iOS 17.5.1`. That **owner name** is separate from the **device name** (`Sarah's iPhone`) shown in backup details. You can rename any location from the sidebar context menu.

### Browsing backup contents

Click a backup location to open the **phone browser**. Available categories depend on the backup type:

| Category | Contents |
| --- | --- |
| Messages | SMS/iMessage conversations with inline media |
| Contacts | Contact names, numbers, and emails |
| Calendar | Calendar events |
| Notes | Note titles and bodies |
| Email | Mail messages (when present in backup) |
| Music | Music library entries |
| Camera roll | Photos and videos from the device |

### Backup-specific actions

- **Export** — export backup data to files on disk.
- **Download** — copy individual photos from the backup to a folder on your computer.
- **View in Messages** — from a message-sourced photo, jump to the conversation it came from.

Locked backups show a lock icon; use **Unlock** before browsing or exporting.

Backup photos appear in the main library with a **backup source** filter (camera, messages, music).

---

## Background tasks

Long-running operations run in the background so you can continue browsing.

| Task type | Triggered by |
| --- | --- |
| Source scan | Adding or rescanning a location |
| Duplicate scan | Duplicates wizard |
| Duplicate trash | Confirming duplicate removal |
| Organize apply | Organizer wizard |
| AI analysis | Analyze wizard or per-photo analyze |
| Image repair | Repair wizard |

The tasks panel at the bottom of the sidebar shows progress, allows cancellation (where supported), and lets you return to completed wizard results. Click a completed task to reopen its review or summary screen.

---

## Keyboard shortcuts

Shortcuts work in the lightbox and preview viewer (when focus is not in a text field).

| Key | Action |
| --- | --- |
| ← / → | Previous / next photo |
| Escape | Close lightbox |
| F | Full screen (where applicable) |
| E | Edit current photo |
| T | Toggle tag mode (face assignment) |
| I | Toggle info panel |
| B | Toggle face boxes |
| A | Analyze current photo |
| Space | Toggle slideshow |
| + / = | Zoom in |
| - | Zoom out |
| 0 | Reset zoom |

---

## Themes and appearance

Choose **Light**, **Dark**, or **System** from the toolbar. System follows your operating system's appearance preference.

The sidebar and preview pane can be resized by dragging their edge handles.

---

## Platform differences

| Feature | Desktop (Electron) | Browser / server | Mobile |
| --- | --- | --- | --- |
| Managed folders | Yes | Yes | Device gallery only |
| Organize in place | Yes | Yes | No |
| AI / People | Yes | Yes | No |
| Phone backups | Yes | Yes | No |
| Reveal in folder | Yes | No | No |
| Open externally | Yes | No | No |
| Recycle Bin / Trash | Yes | Permanent delete | Gallery delete |
| Video thumbnails | Yes | Yes | Deferred |

Trash wording: **Recycle Bin** on Windows, **Trash** on macOS.

For server/browser mode security, set `MEDIA_MANAGER_HOST` and `MEDIA_MANAGER_TOKEN` environment variables when exposing the API beyond localhost. See the [README](../README.md) for details.

---

## Data storage

| Platform | Location |
| --- | --- |
| Windows | `%APPDATA%\media-manager` |
| macOS | `~/Library/Application Support/media-manager` |
| Browser / server | `~/.media-manager` (or `MEDIA_MANAGER_DATA_DIR`) |
| Mobile | App sandbox via Capacitor Preferences |

The data directory contains settings, the media index database, generated thumbnails, and AI model caches. Your original photos remain in the folders you added as managed locations.

---

## Troubleshooting

### Location scan is slow or stuck

- Large folders with many files take time on first scan. Check progress in background tasks.
- Click **Rescan** to restart an incremental scan.
- Ensure the folder is accessible (network drives connected, permissions granted).

### Thumbnails missing or broken

- Rescan the location. Thumbnails are regenerated during scan.
- For videos, ffmpeg must be available (bundled with the desktop app).

### AI analysis fails or skips photos

- Check **Settings** for model install status (Enhanced tier requires a download).
- For captions, verify the remote LLM endpoint is reachable and models are loaded.
- Photos already analyzed are skipped unless **Force re-analyze** is enabled.

### Encrypted iOS backup won't open

- Use the **Unlock** button on the backup location and enter the backup password.
- Ensure you selected the correct backup folder (must contain `Manifest.db`).

### Browser mode: cannot reveal in folder or use recycle bin

- These features require the Electron desktop app. Browser mode uses permanent delete instead of trash.

### Edits not visible in other apps

- Non-destructive edits are stored in the app's edit project until you **Export** or **Overwrite original**. Other applications see the original file until then.

### Duplicate scan finds too many false positives

- Increase the visual similarity threshold (stricter matching).
- Disable visual similarity and scan for exact duplicates only.

---

## Getting help

- **README** — [../README.md](../README.md) for install, build, and developer setup.
- **Background tasks** — check the tasks panel for error messages from failed operations.
- **Rescan** — many index issues are resolved by rescanning the affected location.

# Multi-reference person likeness for generateMedia

> Plan synced from Cursor plan `multi-ref_ip-adapter_generation`.  
> **Todos:** multi-ref-resolver · types-pipeline · image-presets-multi-ref · custom-workflow-multiref · settings-schema-prompts · assistant-selection-refs

## Current behavior (baseline)

Today, person-based image generation picks **one** reference:

- [`resolvePersonReference`](../../server/core/ai/agentTools/personReference.ts) returns a single `referenceImageBase64` — either a **portrait crop** around the face (`getFaceReferenceBuffer`) or the upscaled avatar.
- [`StartGenerationRequest`](../../src/shared/types.ts) carries only `referenceImageBase64` / `referencePhotoId`.
- ComfyUI uses that single image as img2img latent (Flux/SDXL) or `image1` on `TextEncodeQwenImageEditPlus` (Qwen). There is **no IP-Adapter workflow** in the repo.
- Assistant grid selection is not wired: only a single `focusPhotoId` reaches tools; `selectedPhotoIds` (up to 20) are omitted from the LLM prompt.

```mermaid
flowchart LR
  tool[generateMedia] --> singleRef[resolvePersonReference]
  singleRef --> oneImg[1 portrait crop or avatar]
  oneImg --> job[startGenerationJob]
  job --> comfy[ComfyUI img2img / Qwen image1]
```

## Target behavior

Two **separate** upstream inputs with different capacities:

| Path | Max slots | ComfyUI target |
|------|-----------|----------------|
| **Edit / image-generation input** | **3** | Bundled preset: `TextEncodeQwenImageEditPlus` `image1`–`image3` (or equivalent edit inputs) |
| **IP-Adapter conditioning** | **4** | Bundled preset: IP-Adapter LoadImage / apply nodes (wiring TBD per preset JSON) |

Shared constant: `MAX_SELECTED_REFERENCE_PHOTOS = 3` (grid selection and `referencePhotoIds`).

### External reference workflow (wiring guide only — not shipped)

The user-provided ComfyUI UI workflow at:

`C:\Users\ddown\Documents\ComfyUI\user\default\workflows\Qwen-Rapid-AIO.json`

is a **reference example** for how edit inputs and IP-Adapter inputs can coexist in one generation job. It is **not** intended to replace Media Manager’s bundled API workflows ([`qwen-rapid-aio.json`](../../server/core/ai/providers/comfyui/workflows/qwen-rapid-aio.json), `flux-txt2img`, `sdxl-img2img`, etc.).

**Implementation approach:**

- **Keep** existing presets and [`applyQwenReferencePath`](../../server/core/ai/providers/comfyui/workflowBuilder.ts) behavior for single-reference / text-only generation.
- **Extend** bundled graphs and `workflowBuilder` incrementally when `editReferenceImages` / `ipAdapterReferenceImages` are present (add LoadImage nodes, wire `image2`/`image3`, optional IP chain — only what the repo’s API-format graphs need).
- **Borrow patterns** from the reference file (input naming, slot counts, EmptyLatent vs img2img, IP toggle), not a verbatim copy of its subgraphs, CropToFace, or `easy ipadapterApply` unless we add equivalent nodes to our bundled JSON deliberately.

**What the reference file illustrates** (for mapping design → builder):

| Reference concept | MediaManager layout slot |
|-------------------|--------------------------|
| Subject / optional edit images (`image1`–`image3`) | `editImages[0..2]` — **full-frame photos** |
| IP reference inputs (`IP_image_1`–`IP_image_4`) | `ipAdapterImages[0..3]` — **portrait crops only** |
| Enable IP Adapter switch | Set when any IP slot populated |
| EmptyLatent + denoise 1.0 | Prefer for multi-ref person likeness (already partially true for Qwen bundled graph) |

The reference uses an **Image Editor** subgraph with CropToFace → ImageStitch → `easy ipadapterApply`. Our shipped workflows may use a **simpler** IP-Adapter wiring (e.g. direct LoadImage → IPAdapter nodes) as long as the **3 edit + 4 IP slot routing table** is honored at the builder layer.

### Edit path vs IP-Adapter path (image preparation)

The two upstream paths use **different crops** — do not share the same bytes between edit and IP slots.

| Path | Crop | Loader |
|------|------|--------|
| **Edit** (`image1`–`image3`) | **Full frame** (~1024px edge) | [`imagePathToBase64Jpeg`](../../server/core/ai/imageDecode.ts) |
| **IP-Adapter** (`ip1`–`ip4`) | **Portrait crop** (head & shoulders, 1024×1024) | Avatar: [`loadAvatarReferenceBase64`](../../server/core/ai/agentTools/personReference.ts); library photos: [`getFaceReferenceBuffer`](../../server/core/ai/faceCrop.ts) per photo/face |

**IP-Adapter role (likeness):** all four IP slots are portrait crops. Identity conditioning must not use full-frame library photos.

**Edit path role (scene / composition):** full-frame photos give Qwen (and optional img2img edit refs) scene context — pose, clothing, background — without diluting face signal on the IP chain.

### IP-Adapter slot policy (avatar always on ip1)

When a person is in scope and an avatar is available, **always** place it on **IP slot 1** (`ip1`). Library photos (selected, explicit, or auto-picked) fill **IP slots 2, 3, and 4 only** — never ip1.

| Condition | IP slot 1 | IP slots 2–4 |
|-----------|-----------|--------------|
| Avatar available | Avatar portrait | Up to 3 photo portrait crops (one per slot) |
| No avatar, photos available | Best photo portrait crop (representative face fallback) | Remaining photo portrait crops |
| No avatar, no photos | Empty | Empty |

Edit slots are independent: they always receive **full-frame** photos (or avatar full-frame only when 0 photos selected — see routing table).

### Reference routing table

Let `avatar` = person avatar portrait (via `loadAvatarReferenceBase64`). Let `photos[]` = ordered selected or resolved library photos (length 0–3). Let `photoPortrait[i]` = portrait crop of `photos[i]` for the known person’s face.

| Selection count | Edit input (image 1–3) — full frame | IP-Adapter (slot 1–4) — portrait crops |
|-----------------|---------------------------------------|----------------------------------------|
| **0 selected** | `image1` = avatar full-frame; 2–3 empty | `ip1` = avatar; 2–4 empty |
| **1–3 selected** | `image1..N` = `photos[0..N-1]` full-frame; rest empty | `ip1` = avatar (if available); `ip2..(N+1)` = `photoPortrait[0..N-1]`; rest empty |
| **>3 selected** | **Do not generate** — reply asking user to refine selection to at most 3 photos | — |

Examples:

- **0 selected:** avatar on edit slot 1 (full-frame) and IP slot 1 (portrait) only.
- **1 selected (beach photo):** edit `image1` = beach full-frame; IP `ip1` = avatar portrait, `ip2` = beach photo portrait crop.
- **3 selected:** edit `image1–3` = photos full-frame; IP `ip1` = avatar portrait, `ip2–4` = photo portrait crops.

When **no person** is in scope (no `personNames` / `personId` and no avatar): skip ip1 — edit `image1–3` = photos full-frame; IP `ip2–4` = photo portrait crops (ip1 empty). If 0 photos and no person, fall back to text-only generation.

When **>3** photos are selected (assistant context or explicit `referencePhotoIds`): return early with a conversational reply, e.g. *"Please select at most 3 photos for generation (you have N selected)."* Do not start a job.

```mermaid
flowchart TD
  tool[generateMedia] --> count{selected count}
  count -->|"> 3"| prompt[Reply refine selection]
  count -->|"0–3"| layout[resolveGenerationReferenceLayout]
  layout --> edit[editInputs max 3 full-frame]
  layout --> ip[ipAdapterInputs max 4 portrait]
  edit --> builder[workflowBuilder extends bundled preset]
  ip --> builder
  builder --> qwen[qwen-rapid-aio]
  builder --> flux[flux-txt2img]
  builder --> sdxl[sdxl-img2img]
  builder --> custom[customWorkflowPath optional]
```

### Scope: all supported image workflows

Media Manager registers **three bundled ComfyUI image presets** ([`COMFYUI_WORKFLOW_PRESETS`](../../src/shared/aiProviders.ts), `modality: 'image'`):

| Preset id | Bundled JSON | Today’s single-ref path |
|-----------|--------------|-------------------------|
| `qwen-rapid-aio` | [`qwen-rapid-aio.json`](../../server/core/ai/providers/comfyui/workflows/qwen-rapid-aio.json) | `applyQwenReferencePath` → `TextEncodeQwenImageEditPlus` `image1` |
| `flux-txt2img` | [`flux-txt2img.json`](../../server/core/ai/providers/comfyui/workflows/flux-txt2img.json) | `applyVaeEncodeReferencePath` → one LoadImage + VAEEncode img2img |
| `sdxl-img2img` | [`sdxl-img2img.json`](../../server/core/ai/providers/comfyui/workflows/sdxl-img2img.json) | `applyVaeEncodeReferencePath` → one LoadImage + VAEEncode img2img |

**Requirement:** when multi-ref layout is active, **every** preset above must wire the same routing table (3 edit + 4 IP slots). Implementation is preset-specific at the graph/node level, but the upstream layout and assistant selection behavior are shared.

Also in scope: **custom image workflows** via `ComfyuiConnectionSettings.customWorkflowPath` — same `editReferenceImages` / `ipAdapterReferenceImages` passed into `buildComfyuiWorkflow`; user-supplied `nodeMapping` can map logical keys to their node ids.

**Out of scope for full dual-path:** remote image APIs (xAI Grok Imagine, OpenAI DALL·E) — [`generateImageWithProvider`](../../server/core/ai/providers/registry.ts) accepts a single `referenceBase64` only. Multi-ref jobs on those providers use **degraded mode**: first defined edit image (or legacy single ref). Document in settings/help text.

**Not in scope:** `wan-video` (video modality only).

---

## 1. Multi-reference resolution (tool layer)

**New module in** [`personReference.ts`](../../server/core/ai/agentTools/personReference.ts) (or shared [`generationReferenceLayout.ts`](../../server/core/ai/generationReferenceLayout.ts)):

```typescript
export const MAX_SELECTED_REFERENCE_PHOTOS = 3;

export interface GenerationReferenceLayout {
  /** Sparse length-3 — edit / Qwen image1–image3 */
  editImages: (string | undefined)[];
  /** Sparse length-4 — IP-Adapter LoadImage 1–4 (base64) */
  ipAdapterImages: (string | undefined)[];
  referencePhotoIds?: string[];
  personId?: string;
  personName?: string;
}

export function layoutGenerationReferences(input: {
  avatarBase64?: string;
  selectedPhotoIds: string[];
  /** When selection empty and person known — auto-pick up to 3 library photos */
  autoPickPhotos?: string[];
}): GenerationReferenceLayout | { error: 'too_many_selected'; count: number };
```

**Selection guard (first):**

- If `selectedPhotoIds.length > MAX_SELECTED_REFERENCE_PHOTOS` → `{ error: 'too_many_selected' }`.
- [`execute.ts`](../../server/core/ai/agentTools/execute.ts) `generateMedia` case returns reply; no job.

**Photo source priority:**

1. Explicit `referencePhotoIds` from tool args (max 3 per schema).
2. Else `context.selectedPhotoIds` from assistant (must pass count guard before layout).
3. Else if person specified → `autoPickPhotos` (top 3 diverse photos via existing scoring in [`pickBestPersonReferencePhoto`](../../server/core/ai/agentTools/personReference.ts)).
4. Else empty array → avatar-only layout.

**Load images (per path):**

- **Edit slots:** full frame via [`imagePathToBase64Jpeg`](../../server/core/ai/imageDecode.ts) (~1024px edge).
- **IP slots:** portrait crop via `loadAvatarReferenceBase64` (ip1) and `getFaceReferenceBuffer` (ip2–ip4). Requires a detectable face for the person in each library photo; skip photos with no matching face.

**Layout function** implements the routing table and IP slot policy above.

Update [`execute.ts`](../../server/core/ai/agentTools/execute.ts) `resolveGenerationReference` / `generateMedia` to call layout helper and pass both arrays to `runAssistantGeneration`.

---

## 2. Shared types and job pipeline

Extend [`StartGenerationRequest`](../../src/shared/types.ts):

```typescript
/** Edit path — Qwen image1–image3 (max 3). */
editReferenceImagesBase64?: (string | undefined)[];
/** IP-Adapter path — slots 1–4 (max 4). */
ipAdapterReferenceImagesBase64?: (string | undefined)[];
personReference?: boolean;
```

Keep `referenceImageBase64` / `referenceImagesBase64` deprecated or mapped from `editImages[0]` for backward compatibility.

Update [`generationJobs.ts`](../../server/core/ai/generationJobs.ts):

- Upload sparse arrays; omit empty slots in ComfyUI graph wiring.
- Pass `editReferenceBuffers` and `ipAdapterReferenceBuffers` to ComfyUI client.
- Non-ComfyUI: use first defined IP portrait (ip1 preferred), else first edit full-frame, else avatar portrait. Document degraded likeness on remote providers.
- Deduplicate ComfyUI uploads: same bytes uploaded once, filename reused across slots if needed.

---

## 3. ComfyUI client and workflow builder

**Scope:** extend **all three bundled image presets** (and custom image workflows) — do **not** swap bundled JSON for the user’s UI workflow file.

### Client ([`client.ts`](../../server/core/ai/providers/comfyui/client.ts))

- Extend `ComfyuiGenerateOptions` with `editReferenceBuffers` (max 3) and `ipAdapterReferenceBuffers` (max 4).
- Upload each non-empty buffer via existing `uploadImage()`.
- Pass both filename lists into `buildComfyuiWorkflow` regardless of resolved preset (`qwen-rapid-aio` | `flux-txt2img` | `sdxl-img2img` | custom path).
- When arrays are empty or single legacy `referenceImageBase64` only, **existing code paths unchanged** for every preset.

### Shared builder entry ([`workflowBuilder.ts`](../../server/core/ai/providers/comfyui/workflowBuilder.ts))

Replace preset-specific-only routing with a unified gate:

```typescript
// After clone + prompt/seed/latent setup:
if (hasMultiRefLayout(params)) {
  applyMultiReferencePath(graph, map, params, preset);
} else {
  applyReferenceImageRouting(graph, map, params.inputImage, preset); // today
}
```

Extend [`ComfyuiWorkflowParams`](../../server/core/ai/providers/comfyui/types.ts) with `editInputImages?: string[]` and `ipAdapterInputImages?: string[]` (uploaded filenames, sparse).

Add shared logical keys to [`nodeMapping.ts`](../../server/core/ai/providers/comfyui/nodeMapping.ts) (per preset where nodes exist):

| Logical key | Purpose |
|-------------|---------|
| `editLoadImage1`–`editLoadImage3` | Edit / scene reference LoadImage nodes |
| `editPromptImage1`–`editPromptImage3` | Target input names on encode nodes (Qwen: `image1`–`image3`) |
| `ipLoadImage1`–`ipLoadImage4` | IP-Adapter reference LoadImage nodes |
| `ipAdapterApply` | IPAdapterAdvanced / IPAdapterBatch / equivalent apply node |
| `enableIpAdapter` | Optional boolean widget to bypass IP chain when empty |

### Per-preset implementation (all required)

**1. `qwen-rapid-aio`**

- Extend bundled JSON: extra LoadImage nodes; wire `TextEncodeQwenImageEditPlus` positive + negative `image1`–`image3`.
- Add IP-Adapter chain (LoadImage ×4 → apply node on MODEL path before KSampler) — simpler than user reference (direct IP nodes OK).
- Multi-ref person likeness: **EmptyLatent** + denoise 1.0; legacy single-ref may keep current behavior.
- External reference JSON informs Qwen + IP coexistence only.

**2. `flux-txt2img`**

- Today: optional single LoadImage → VAEEncode → img2img latent.
- Multi-ref: add up to 3 edit LoadImage nodes (primary edit ref can still drive latent OR switch to EmptySD3Latent + IP/edit conditioning when multi-ref active — prefer EmptyLatent + IP for person likeness parity with Qwen).
- Add Flux-compatible IP-Adapter nodes + 4 IP LoadImage inputs; extend `BUNDLED_NODE_MAPS['flux-txt2img']`.
- Requires Flux IP-Adapter weights in user ComfyUI + `ipAdapter` setting.

**3. `sdxl-img2img`**

- Same pattern as Flux: extend JSON with edit LoadImages (up to 3) and SDXL IP-Adapter Plus chain (4 refs).
- Extend `BUNDLED_NODE_MAPS['sdxl-img2img']`.
- Prefer EmptyLatent + IP for multi-ref; preserve single-ref img2img path when only legacy one image supplied.

**4. Custom workflow path**

- No bundled JSON change; `applyMultiReferencePath` sets inputs only when `nodeMapping` provides the logical keys above.
- Document expected keys in application manual for advanced users.

### Settings

- Add **`ipAdapter`** model filename to [`ComfyuiConnectionSettings`](../../src/shared/aiProviders.ts) — shown for **any** ComfyUI image preset when IP nodes are present (not a separate preset id).
- [`AiProviderConnectionForm`](../../src/components/ai/AiProviderConnectionForm.tsx): IP-Adapter field for image generation ComfyUI connections using flux or sdxl presets (and qwen when IP chain added).

---

## 4. Agent tool surface and prompts

**Schema** ([`agentSchemas.ts`](../../src/shared/agentSchemas.ts)):

- `referencePhotoIds: z.array(z.string()).max(3).optional()`.

**Catalog / LLM guidance** ([`agentTools.ts`](../../src/shared/agentTools.ts), [`agentPrompt.ts`](../../src/shared/agentPrompt.ts)):

- Edit input accepts up to **3** full-frame library photos; IP-Adapter accepts **4 portrait crops** (avatar always on IP slot 1 when available; photos on IP slots 2–4).
- If user has **more than 3** photos selected, assistant must ask them to narrow selection — do not call `generateMedia` until ≤3.
- Rule: when generating for a named person with no selection, avatar fills edit slot 1 (full-frame) and IP slot 1 (portrait).
- Shorten [`enrichGenerationPrompt`](../../server/core/ai/agentTools/personReference.ts) when IP layout has ≥2 portrait refs (likeness is upstream).

**Intent router** ([`assistantIntentRouter.ts`](../../src/shared/assistantIntentRouter.ts)):

- Before routing to `generateMedia`, if `context.selectedPhotoIds.length > 3` → fast-path session reply (refine selection), not a tool call.
- If 1–3 selected → pass `referencePhotoIds` (full selection, not slice silently).
- Replace single `referencePhotoId` injection with `referencePhotoIds` array.

**Assistant context → LLM** (`buildContextSection`):

- When selection exists: `Selected photos (N): …` — if N > 3, add note *"Generation supports at most 3; ask user to refine."*
- List at most first 3 ids when N ≤ 3.

**Execution fallback** ([`execute.ts`](../../server/core/ai/agentTools/execute.ts)):

- Count guard on `context.selectedPhotoIds` even when LLM omits `referencePhotoIds`.
- Same guard on explicit `referencePhotoIds.length > 3`.

---

## 5. Settings UI (minimal)

- **IP-Adapter model** filename on ComfyUI **image generation** connections (all presets that include IP nodes: qwen, flux, sdxl).
- Document dual-path routing, per-preset ComfyUI node requirements, and remote-provider single-ref fallback in [`application-manual.md`](../application-manual.md).

**Follow-on (same pipeline, lower priority):** AI Hub [`GeneratePanel.tsx`](../../src/components/GeneratePanel.tsx) — inherits multi-ref once `startGenerationJob` + ComfyUI client are extended; UI may still need selection guard messaging parity with assistant.

---

## 6. Tests

| File | Coverage |
|------|----------|
| `generationReferenceLayout.test.ts` | 0 selected → avatar on edit[0] + ip[0]; 1–3 selected → photos on edit full-frame, avatar on ip1, photo portraits on ip2–4; >3 → error; IP slots always portrait crops |
| [`personReference.test.ts`](../../server/core/ai/agentTools/personReference.test.ts) | Auto-pick fills photos when selection empty; respects `referencePhotoIds`; avatar always ip1 when available |
| [`workflowBuilder.test.ts`](../../server/core/ai/providers/comfyui/workflowBuilder.test.ts) | Multi-ref wiring for **qwen-rapid-aio**, **flux-txt2img**, and **sdxl-img2img**; legacy single-ref tests still pass per preset |
| Intent / execute tests | >3 selection returns refine reply; 1–3 proceeds; avatar-on-ip1 when photos present |

---

## Key design decisions

| Decision | Choice |
|----------|--------|
| Edit input capacity | **3** images (`image1`–`image3`) |
| IP-Adapter capacity | **4** images (`ip1`–`ip4`) |
| 0 selected | Avatar full-frame on **edit slot 1**; avatar portrait on **IP slot 1** |
| 1–3 selected | Photo **full-frames** on **edit 1–3**; **avatar portrait always on IP slot 1** (when available); photo **portrait crops** on **IP slots 2–4** |
| >3 selected | **No generation** — prompt user to refine to ≤3 |
| Edit crop | Full frame via `imagePathToBase64Jpeg` |
| IP-Adapter crop | **All IP slots portrait crops** — avatar via `loadAvatarReferenceBase64`; library photos via `getFaceReferenceBuffer` |
| Avatar on IP | **Always ip1** when avatar available; photos never occupy ip1 |
| Bundled workflows | **All 3 image presets** extended (qwen, flux, sdxl) + optional custom workflow nodeMapping |
| Backward compat | Single `referenceImageBase64` / text-only jobs behave as today on every preset |
| Remote providers | xAI / OpenAI: first edit ref only (no IP-Adapter path) |

## Prerequisites (user ComfyUI setup)

Per **selected image preset** in Settings → AI → Image generation:

| Preset | Checkpoint / models | Custom nodes for multi-ref |
|--------|---------------------|----------------------------|
| **qwen-rapid-aio** | Qwen-Rapid-AIO checkpoint | `TextEncodeQwenImageEditPlus`; IP-Adapter nodes added to bundled graph |
| **flux-txt2img** | Flux UNET + DualCLIP + VAE | Flux IP-Adapter weights + ComfyUI_IPAdapter_plus (or equivalent) |
| **sdxl-img2img** | SDXL base checkpoint | `ip-adapter-plus_sdxl_vit-h` + CLIP-ViT-H + ComfyUI_IPAdapter_plus |

Shared: user must install whatever node types appear in the **updated bundled JSON** for that preset. The external Qwen UI workflow may use additional nodes (`easy ipadapterApply`, SDPose, etc.) — those are **not** required unless we add them to our bundled files.

**Remote providers (xAI, OpenAI):** no ComfyUI setup; multi-ref layout collapses to one reference image automatically.

---

## Recommendations (plan review)

Incorporated into sections above where marked; remaining guidance for implementation:

### Phased delivery

| Phase | Deliverable |
|-------|-------------|
| **1** | `GenerationReferenceLayout` + selection guard + assistant context; Qwen edit `image1`–`image3` only |
| **2** | IP-Adapter portrait chain on `qwen-rapid-aio` |
| **3** | SDXL + Flux IP-Adapter extensions |
| **4** | Custom workflow `nodeMapping` + GeneratePanel parity |

### Avatar and photo edge cases

- **No avatar:** use representative-face portrait crop on ip1; shift remaining photo portraits to ip2–4.
- **Person not in selected photo:** validate face assignment when `personId` is known; exclude or warn on mismatch.
- **Video intent:** out of scope for multi-ref; single reference only; reply if user expects multi-photo video.

### Settings and diagnostics

- Add **`ipAdapterWeight`** (default ~0.7) to [`ComfyuiConnectionSettings`](../../src/shared/aiProviders.ts) for likeness tuning.
- Extend ComfyUI health / capability checks to probe required IP-Adapter node types when multi-ref layout is active.
- Verify **ComfyUI_IPAdapter_plus** (and any bundled node deps) SPDX for commercial distribution before shipping preset JSON.

### Assistant UX

- Wire **`context.personId`** from People screen when `personNames` omitted.
- Consider **best-3-of-N** with notice vs hard block when >3 photos selected (current plan: hard block).
- Expose **`selectedPhotoIds`** in [`buildContextSection`](../../src/shared/agentPrompt.ts) (already planned in §4).

### Observability

- Debug-log layout summary before job start: `{ personId, editSlotCount, ipSlotCount, photoIds, autoPicked }`.

### Qwen encode nodes

- Wire edit `image1`–`image3` on **both** positive and negative `TextEncodeQwenImageEditPlus` nodes unless node docs confirm negative should stay image-free.

import { useState } from 'react';
import type { AiModality, AiProviderConnection } from '../../../../shared/aiProviders';
import { COMFYUI_WORKFLOW_PRESETS } from '../../../../shared/aiProviders';

interface Props {
  modality: AiModality;
  connection: AiProviderConnection;
  disabled?: boolean;
  onDraft: (connection: AiProviderConnection) => void;
  onCommit: (connection: AiProviderConnection) => void;
}

export default function ComfyuiConnectionFields({
  modality,
  connection,
  disabled,
  onDraft,
  onCommit,
}: Props) {
  const [showAdvanced, setShowAdvanced] = useState(false);
  const comfy = connection.comfyui ?? {};
  const kind = modality === 'videoGeneration' ? 'video' : 'image';
  const presets = COMFYUI_WORKFLOW_PRESETS.filter((p) => p.modality === kind);

  const patchComfy = (patch: Partial<NonNullable<AiProviderConnection['comfyui']>>, commit = false) => {
    const next = {
      ...connection,
      comfyui: { ...comfy, ...patch },
    };
    if (commit) onCommit(next);
    else onDraft(next);
  };

  const mappingText = Object.entries(comfy.nodeMapping ?? {})
    .map(([k, v]) => `${k}=${v}`)
    .join('\n');

  return (
    <>
      <label className="metadata-field">
        <span>Workflow preset</span>
        <select
          value={connection.model ?? ''}
          disabled={disabled}
          onChange={(e) => onCommit({ ...connection, model: e.target.value })}
        >
          {presets.map((p) => (
            <option key={p.id} value={p.id}>
              {p.label}
            </option>
          ))}
        </select>
        <span className="metadata-hint">
          Bundled graph for this modality. Override with a custom workflow file below.
        </span>
      </label>

      <label className="metadata-field">
        <span>{kind === 'video' ? 'UNET / diffusion model' : 'Checkpoint filename'}</span>
        <input
          type="text"
          value={comfy.checkpoint ?? ''}
          placeholder={
            kind === 'video'
              ? 'e.g. wan2.1_t2v_1.3B_fp16.safetensors'
              : 'e.g. Qwen-Rapid-AIO-NSFW-v23.safetensors'
          }
          disabled={disabled}
          onChange={(e) => patchComfy({ checkpoint: e.target.value })}
          onBlur={(e) => patchComfy({ checkpoint: e.target.value }, true)}
        />
        <span className="metadata-hint">
          {kind === 'video'
            ? 'Text-to-video UNET in ComfyUI models/diffusion_models/.'
            : 'Text-only generation. Must match a file in ComfyUI models/checkpoints.'}
        </span>
      </label>

      <label className="metadata-field">
        <span>{kind === 'video' ? 'Reference UNET (optional)' : 'Reference checkpoint (optional)'}</span>
        <input
          type="text"
          value={comfy.referenceCheckpoint ?? ''}
          placeholder={
            kind === 'video'
              ? 'e.g. wan2.1_i2v_480p_14B_fp8_scaled.safetensors'
              : 'Same as above if omitted'
          }
          disabled={disabled}
          onChange={(e) => patchComfy({ referenceCheckpoint: e.target.value })}
          onBlur={(e) => patchComfy({ referenceCheckpoint: e.target.value }, true)}
        />
        <span className="metadata-hint">
          Used when a library reference photo is supplied. Leave blank to keep the primary model.
        </span>
      </label>

      {kind === 'image' && (
        <>
          <label className="metadata-field">
            <span>IP-Adapter model (person likeness)</span>
            <input
              type="text"
              value={comfy.ipAdapter ?? ''}
              placeholder="e.g. ip-adapter-plus_sdxl_vit-h.safetensors"
              disabled={disabled}
              onChange={(e) => patchComfy({ ipAdapter: e.target.value })}
              onBlur={(e) => patchComfy({ ipAdapter: e.target.value }, true)}
            />
            <span className="metadata-hint">
              Requires ComfyUI_IPAdapter_plus. Used when generating with person reference portraits.
            </span>
          </label>

          <label className="metadata-field">
            <span>CLIP vision (IP-Adapter)</span>
            <input
              type="text"
              value={comfy.clipVision ?? ''}
              placeholder="e.g. CLIP-ViT-H-14-laion2B-s32B-b79K.safetensors"
              disabled={disabled}
              onChange={(e) => patchComfy({ clipVision: e.target.value })}
              onBlur={(e) => patchComfy({ clipVision: e.target.value }, true)}
            />
          </label>

          <label className="metadata-field">
            <span>IP-Adapter weight</span>
            <input
              type="number"
              min={0}
              max={1}
              step={0.05}
              value={comfy.ipAdapterWeight ?? 0.7}
              disabled={disabled}
              onChange={(e) =>
                patchComfy({ ipAdapterWeight: Number(e.target.value) || undefined })
              }
              onBlur={(e) =>
                patchComfy({ ipAdapterWeight: Number(e.target.value) || undefined }, true)
              }
            />
            <span className="metadata-hint">
              Applies to all generations when set. Leave empty to use 0.85 for person likeness on
              Qwen and 0.7 otherwise.
            </span>
          </label>

          <label className="metadata-field">
            <span>Person likeness weight (Qwen)</span>
            <input
              type="number"
              min={0}
              max={1}
              step={0.05}
              value={comfy.personIpAdapterWeight ?? 0.85}
              disabled={disabled}
              onChange={(e) =>
                patchComfy({ personIpAdapterWeight: Number(e.target.value) || undefined })
              }
              onBlur={(e) =>
                patchComfy({ personIpAdapterWeight: Number(e.target.value) || undefined }, true)
              }
            />
            <span className="metadata-hint">
              Used for person-scoped Qwen jobs when IP-Adapter weight above is unset (default 0.85).
            </span>
          </label>
        </>
      )}

      {kind === 'video' && (
        <>
          <label className="metadata-field">
            <span>Text encoder (optional)</span>
            <input
              type="text"
              value={comfy.clip ?? ''}
              placeholder="e.g. umt5_xxl_fp8_e4m3fn_scaled.safetensors"
              disabled={disabled}
              onChange={(e) => patchComfy({ clip: e.target.value })}
              onBlur={(e) => patchComfy({ clip: e.target.value }, true)}
            />
            <span className="metadata-hint">Wan CLIPLoader model in models/text_encoders/.</span>
          </label>

          <label className="metadata-field">
            <span>VAE (optional)</span>
            <input
              type="text"
              value={comfy.vae ?? ''}
              placeholder="e.g. wan_2.1_vae.safetensors"
              disabled={disabled}
              onChange={(e) => patchComfy({ vae: e.target.value })}
              onBlur={(e) => patchComfy({ vae: e.target.value }, true)}
            />
            <span className="metadata-hint">Wan VAE in models/vae/.</span>
          </label>

          <label className="metadata-field">
            <span>CLIP vision (optional, for image-to-video)</span>
            <input
              type="text"
              value={comfy.clipVision ?? ''}
              placeholder="e.g. clip_vision_h.safetensors"
              disabled={disabled}
              onChange={(e) => patchComfy({ clipVision: e.target.value })}
              onBlur={(e) => patchComfy({ clipVision: e.target.value }, true)}
            />
            <span className="metadata-hint">Required when animating a reference photo. models/clip_vision/.</span>
          </label>
        </>
      )}

      <label className="metadata-field">
        <span>Default negative prompt</span>
        <textarea
          rows={2}
          value={comfy.negativePrompt ?? ''}
          disabled={disabled}
          onChange={(e) => patchComfy({ negativePrompt: e.target.value })}
          onBlur={(e) => patchComfy({ negativePrompt: e.target.value }, true)}
        />
      </label>

      <label className="metadata-field">
        <span>Custom workflow path (optional)</span>
        <input
          type="text"
          value={comfy.customWorkflowPath ?? ''}
          placeholder="C:\path\to\workflow.json"
          disabled={disabled}
          onChange={(e) => patchComfy({ customWorkflowPath: e.target.value })}
          onBlur={(e) => patchComfy({ customWorkflowPath: e.target.value }, true)}
        />
        <span className="metadata-hint">
          Export API-format JSON from ComfyUI. When set, overrides the bundled preset.
        </span>
      </label>

      <button
        type="button"
        className="button-link ai-settings-advanced-toggle"
        onClick={() => setShowAdvanced((v) => !v)}
      >
        {showAdvanced ? 'Hide' : 'Show'} advanced node mapping
      </button>

      {showAdvanced && (
        <label className="metadata-field">
          <span>Node mapping (one per line: key=nodeId)</span>
          <textarea
            rows={4}
            value={mappingText}
            disabled={disabled}
            placeholder={'prompt=6\nnegative=7\ncheckpoint=4'}
            onChange={(e) => {
              const nodeMapping: Record<string, string> = {};
              for (const line of e.target.value.split('\n')) {
                const trimmed = line.trim();
                if (!trimmed) continue;
                const eq = trimmed.indexOf('=');
                if (eq <= 0) continue;
                nodeMapping[trimmed.slice(0, eq).trim()] = trimmed.slice(eq + 1).trim();
              }
              patchComfy({ nodeMapping: Object.keys(nodeMapping).length ? nodeMapping : undefined });
            }}
            onBlur={() => onCommit(connection)}
          />
          <span className="metadata-hint">
            Keys: prompt, negative, checkpoint, editLoadImage1–3, ipLoadImage1–4, ipAdapterApply1–4, clipVision, ipAdapterLoader
          </span>
        </label>
      )}
    </>
  );
}

import type { ComfyuiWorkflowPresetId } from '../../../../../src/shared/aiProviders';

export interface ComfyuiWorkflowParams {
  prompt: string;
  negativePrompt: string;
  seed: number;
  width: number;
  height: number;
  checkpoint: string;
  /** When set with a reference image, overrides the text-only checkpoint. */
  referenceCheckpoint?: string;
  /** Wan video: UMT5 text encoder (CLIPLoader). */
  clipName?: string;
  /** Wan video: VAE loader filename. */
  vaeName?: string;
  /** Wan i2v: CLIP vision model filename. */
  clipVisionName?: string;
  /** SDXL / Flux IP-Adapter weights filename. */
  ipAdapterName?: string;
  /** IP-Adapter strength 0–1. */
  ipAdapterWeight?: number;
  /** Legacy single reference (ComfyUI uploaded filename). */
  inputImage?: string;
  /** Edit path uploaded filenames (image1–image3). */
  editInputImages?: (string | undefined)[];
  /** IP-Adapter uploaded filenames (slots 1–4). */
  ipAdapterInputImages?: (string | undefined)[];
  denoise?: number;
}

export interface ComfyuiOutputFile {
  filename: string;
  subfolder: string;
  type: string;
}

export interface ComfyuiHistoryEntry {
  outputs?: Record<
    string,
    {
      images?: ComfyuiOutputFile[];
      gifs?: ComfyuiOutputFile[];
      videos?: ComfyuiOutputFile[];
    }
  >;
  status?: {
    status_str?: string;
    messages?: unknown[];
  };
}

export interface ComfyuiGenerateResult {
  viewUrl: string;
  filename: string;
  mimeType: string;
  kind: 'image' | 'video';
}

export type ComfyuiPresetId = ComfyuiWorkflowPresetId;

export interface ComfyuiRunOptions {
  presetId: ComfyuiPresetId;
  params: ComfyuiWorkflowParams;
  customWorkflowPath?: string;
  nodeMapping?: Record<string, string>;
  timeoutMs?: number;
  onProgress?: (progress: number) => void;
}

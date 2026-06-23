import * as fs from 'fs';
import type { ComfyuiPresetId, ComfyuiWorkflowParams } from './types';
import { mergeNodeMapping, wanVideoVariant, type WanVideoVariant } from './nodeMapping';
import fluxTxt2imgWorkflow from './workflows/flux-txt2img.json';
import qwenRapidAioWorkflow from './workflows/qwen-rapid-aio.json';
import sdxlImg2imgWorkflow from './workflows/sdxl-img2img.json';
import wanVideoT2vWorkflow from './workflows/wan-video-t2v.json';
import wanVideoI2vWorkflow from './workflows/wan-video-i2v.json';

type WorkflowGraph = Record<string, { class_type: string; inputs: Record<string, unknown> }>;

const BUNDLED_WORKFLOW_GRAPHS: Record<ComfyuiPresetId | WanVideoVariant, WorkflowGraph> = {
  'flux-txt2img': fluxTxt2imgWorkflow as WorkflowGraph,
  'qwen-rapid-aio': qwenRapidAioWorkflow as WorkflowGraph,
  'sdxl-img2img': sdxlImg2imgWorkflow as WorkflowGraph,
  'wan-video': wanVideoT2vWorkflow as WorkflowGraph,
  'wan-video-t2v': wanVideoT2vWorkflow as WorkflowGraph,
  'wan-video-i2v': wanVideoI2vWorkflow as WorkflowGraph,
};

/** Legacy preset ids stored in older settings. */
const PRESET_ALIASES: Record<string, ComfyuiPresetId> = {
  'qwen-txt2img': 'qwen-rapid-aio',
  'qwen-img2img': 'qwen-rapid-aio',
  'wan-t2v': 'wan-video',
  'wan-i2v': 'wan-video',
};

function loadJsonWorkflow(filePath: string): WorkflowGraph {
  const raw = fs.readFileSync(filePath, 'utf8');
  return JSON.parse(raw) as WorkflowGraph;
}

function effectivePresetId(presetId: ComfyuiPresetId, params: ComfyuiWorkflowParams): ComfyuiPresetId | WanVideoVariant {
  if (presetId === 'wan-video') {
    return wanVideoVariant(Boolean(params.inputImage));
  }
  return presetId;
}

function loadBundledWorkflow(presetId: ComfyuiPresetId | WanVideoVariant): WorkflowGraph {
  return structuredClone(BUNDLED_WORKFLOW_GRAPHS[presetId]);
}

function setNodeInput(
  graph: WorkflowGraph,
  nodeId: string | undefined,
  key: string,
  value: unknown,
): void {
  if (!nodeId || !graph[nodeId]) return;
  graph[nodeId].inputs[key] = value;
}

function clearNodeInput(
  graph: WorkflowGraph,
  nodeId: string | undefined,
  key: string,
): void {
  if (!nodeId || !graph[nodeId]) return;
  delete graph[nodeId].inputs[key];
}

function removeNode(graph: WorkflowGraph, nodeId: string | undefined): void {
  if (!nodeId) return;
  delete graph[nodeId];
}

function applyVaeEncodeReferencePath(
  graph: WorkflowGraph,
  map: Record<string, string>,
  inputImage?: string,
): void {
  const { loadImage, vaeEncode, latent, sampler } = map;
  if (!sampler || !graph[sampler] || !vaeEncode || !graph[vaeEncode]) return;

  if (inputImage && loadImage && graph[loadImage]) {
    setNodeInput(graph, loadImage, 'image', inputImage);
    setNodeInput(graph, sampler, 'latent_image', [vaeEncode, 0]);
    removeNode(graph, latent);
    return;
  }

  removeNode(graph, loadImage);
  removeNode(graph, vaeEncode);
  if (latent && graph[latent]) {
    setNodeInput(graph, sampler, 'latent_image', [latent, 0]);
  }
}

function applyWanI2vReferencePath(
  graph: WorkflowGraph,
  map: Record<string, string>,
  inputImage?: string,
): void {
  const loadImageId = map.loadImage;
  if (!loadImageId || !graph[loadImageId]) return;

  if (inputImage) {
    setNodeInput(graph, loadImageId, 'image', inputImage);
    if (map.wanImageToVideo && map.wanStartImage) {
      setNodeInput(graph, map.wanImageToVideo, map.wanStartImage, [loadImageId, 0]);
    }
    if (map.clipVisionEncode) {
      setNodeInput(graph, map.clipVisionEncode, 'image', [loadImageId, 0]);
    }
    return;
  }

  removeNode(graph, loadImageId);
  if (map.clipVisionEncode) removeNode(graph, map.clipVisionEncode);
  if (map.clipVision) removeNode(graph, map.clipVision);
  if (map.wanImageToVideo && map.wanStartImage) {
    clearNodeInput(graph, map.wanImageToVideo, map.wanStartImage);
  }
}

function applyQwenReferencePath(
  graph: WorkflowGraph,
  map: Record<string, string>,
  inputImage?: string,
): void {
  const loadImageId = map.loadImage ?? map.editLoadImage1;
  if (!loadImageId || !graph[loadImageId]) return;

  if (inputImage) {
    setNodeInput(graph, loadImageId, 'image', inputImage);
    if (map.promptImage && map.prompt) {
      setNodeInput(graph, map.prompt, map.promptImage, [loadImageId, 0]);
    }
    return;
  }

  removeNode(graph, loadImageId);
  clearNodeInput(graph, map.prompt, map.promptImage);
}

function countDefinedFilenames(images?: (string | undefined)[]): number {
  return images?.filter((img) => Boolean(img?.length)).length ?? 0;
}

export function hasMultiRefLayout(params: ComfyuiWorkflowParams): boolean {
  const editCount = countDefinedFilenames(params.editInputImages);
  const ipCount = countDefinedFilenames(params.ipAdapterInputImages);
  if (editCount > 1 || ipCount > 0) return true;
  if (editCount === 1 && ipCount === 1) return true;
  return false;
}

const EDIT_LOAD_KEYS = ['editLoadImage1', 'editLoadImage2', 'editLoadImage3'] as const;
const EDIT_PROMPT_KEYS = ['image1', 'image2', 'image3'] as const;
const IP_LOAD_KEYS = ['ipLoadImage1', 'ipLoadImage2', 'ipLoadImage3', 'ipLoadImage4'] as const;
const IP_APPLY_KEYS = ['ipAdapterApply1', 'ipAdapterApply2', 'ipAdapterApply3', 'ipAdapterApply4'] as const;
/** Photo portrait IP slots use a fraction of the avatar slot weight. */
const IP_ADAPTER_PHOTO_WEIGHT_FACTOR = 0.85;

function stripMultiRefInfrastructure(
  graph: WorkflowGraph,
  map: Record<string, string>,
  preset: ComfyuiPresetId | WanVideoVariant,
): void {
  if (preset === 'wan-video-i2v' || preset === 'wan-video-t2v' || preset === 'wan-video') {
    return;
  }
  for (const key of [...EDIT_LOAD_KEYS.slice(1), ...IP_LOAD_KEYS, 'clipVision', 'ipAdapterLoader', ...IP_APPLY_KEYS]) {
    removeNode(graph, map[key]);
  }
}

function wireQwenEditImages(
  graph: WorkflowGraph,
  map: Record<string, string>,
  editImages?: (string | undefined)[],
): void {
  const promptNodes = [map.prompt, map.negative].filter(Boolean);
  for (let i = 0; i < 3; i++) {
    const loadId = map[EDIT_LOAD_KEYS[i]];
    const imageKey = EDIT_PROMPT_KEYS[i];
    const filename = editImages?.[i];
    if (filename && loadId && graph[loadId]) {
      setNodeInput(graph, loadId, 'image', filename);
      for (const promptId of promptNodes) {
        setNodeInput(graph, promptId, imageKey, [loadId, 0]);
      }
    } else if (loadId) {
      if (i === 0 && map.loadImage === loadId) {
        clearNodeInput(graph, map.prompt, map.promptImage ?? 'image1');
      }
      removeNode(graph, loadId);
      for (const promptId of promptNodes) {
        clearNodeInput(graph, promptId, imageKey);
      }
    }
  }
}

function resolveBaseModelNodeId(
  graph: WorkflowGraph,
  map: Record<string, string>,
): string | undefined {
  if (map.unet && graph[map.unet]) return map.unet;
  if (map.checkpoint && graph[map.checkpoint]) return map.checkpoint;
  return undefined;
}

function applyIpAdapterChain(
  graph: WorkflowGraph,
  map: Record<string, string>,
  params: ComfyuiWorkflowParams,
): void {
  const baseModelId = resolveBaseModelNodeId(graph, map);
  if (!baseModelId || !map.sampler) return;

  const ipImages = params.ipAdapterInputImages ?? [];
  const activeSlots = ipImages
    .map((img, index) => (img ? index : -1))
    .filter((index) => index >= 0);

  if (activeSlots.length === 0) {
    for (const key of [...IP_LOAD_KEYS, 'clipVision', 'ipAdapterLoader', ...IP_APPLY_KEYS]) {
      removeNode(graph, map[key]);
    }
    setNodeInput(graph, map.sampler, 'model', [baseModelId, 0]);
    return;
  }

  if (params.ipAdapterName && map.ipAdapterLoader && graph[map.ipAdapterLoader]) {
    setNodeInput(graph, map.ipAdapterLoader, 'ipadapter_file', params.ipAdapterName);
  }
  if (params.clipVisionName && map.clipVision && graph[map.clipVision]) {
    setNodeInput(graph, map.clipVision, 'clip_name', params.clipVisionName);
  }

  let modelSource: [string, number] = [baseModelId, 0];
  for (let slot = 0; slot < 4; slot++) {
    const filename = ipImages[slot];
    const loadId = map[IP_LOAD_KEYS[slot]];
    const applyId = map[IP_APPLY_KEYS[slot]];
    if (!filename || !loadId || !applyId || !graph[applyId]) {
      removeNode(graph, loadId);
      removeNode(graph, applyId);
      continue;
    }
    setNodeInput(graph, loadId, 'image', filename);
    setNodeInput(graph, applyId, 'model', modelSource);
    setNodeInput(graph, applyId, 'ipadapter', [map.ipAdapterLoader!, 0]);
    setNodeInput(graph, applyId, 'clip_vision', [map.clipVision!, 0]);
    setNodeInput(graph, applyId, 'image', [loadId, 0]);
    if (params.ipAdapterWeight != null) {
      const slotWeight =
        slot === 0
          ? params.ipAdapterWeight
          : params.ipAdapterWeight * IP_ADAPTER_PHOTO_WEIGHT_FACTOR;
      setNodeInput(graph, applyId, 'weight', slotWeight);
    }
    modelSource = [applyId, 0];
  }

  setNodeInput(graph, map.sampler, 'model', modelSource);
}

function applyMultiReferencePath(
  graph: WorkflowGraph,
  map: Record<string, string>,
  params: ComfyuiWorkflowParams,
  preset: ComfyuiPresetId | WanVideoVariant,
): void {
  if (preset === 'wan-video-i2v' || preset === 'wan-video-t2v' || preset === 'wan-video') {
    applyReferenceImageRouting(graph, map, params.inputImage, preset);
    return;
  }

  if (preset === 'qwen-rapid-aio') {
    wireQwenEditImages(graph, map, params.editInputImages);
  } else if (map.vaeEncode && graph[map.vaeEncode]) {
    removeNode(graph, map.vaeEncode);
    removeNode(graph, map.loadImage);
    for (const key of EDIT_LOAD_KEYS) {
      removeNode(graph, map[key]);
    }
    if (map.latent && graph[map.latent]) {
      setNodeInput(graph, map.sampler, 'latent_image', [map.latent, 0]);
    }
  }

  applyIpAdapterChain(graph, map, params);

  if (map.sampler && graph[map.sampler]?.class_type === 'KSampler') {
    setNodeInput(graph, map.sampler, 'denoise', params.denoise ?? 1);
  }
}

function applyReferenceImageRouting(
  graph: WorkflowGraph,
  map: Record<string, string>,
  inputImage?: string,
  preset?: ComfyuiPresetId | WanVideoVariant,
): void {
  if (preset === 'wan-video-i2v') {
    applyWanI2vReferencePath(graph, map, inputImage);
    return;
  }
  if (map.vaeEncode && graph[map.vaeEncode]) {
    applyVaeEncodeReferencePath(graph, map, inputImage);
    return;
  }
  applyQwenReferencePath(graph, map, inputImage);
}

/** Video Helper Suite requires pingpong and save_output on VHS_VideoCombine. */
function ensureVideoCombineDefaults(graph: WorkflowGraph): void {
  for (const node of Object.values(graph)) {
    if (node.class_type !== 'VHS_VideoCombine') continue;
    if (node.inputs.pingpong === undefined) node.inputs.pingpong = false;
    if (node.inputs.save_output === undefined) node.inputs.save_output = true;
  }
}

export function resolveComfyuiPresetId(configuredPreset?: string): ComfyuiPresetId | undefined {
  if (!configuredPreset) return undefined;
  if (configuredPreset in BUNDLED_WORKFLOW_GRAPHS) {
    return configuredPreset as ComfyuiPresetId;
  }
  return PRESET_ALIASES[configuredPreset];
}

function promptInputKey(classType: string | undefined): 'text' | 'prompt' {
  return classType === 'TextEncodeQwenImageEditPlus' ? 'prompt' : 'text';
}

function setPromptNodeText(
  graph: WorkflowGraph,
  nodeId: string | undefined,
  value: string,
): void {
  if (!nodeId || !graph[nodeId]) return;
  const key = promptInputKey(graph[nodeId].class_type);
  setNodeInput(graph, nodeId, key, value);
}

function applyWanModelParams(
  graph: WorkflowGraph,
  map: Record<string, string>,
  params: ComfyuiWorkflowParams,
): void {
  const unetName =
    params.inputImage && params.referenceCheckpoint
      ? params.referenceCheckpoint
      : params.checkpoint;

  if (unetName && map.unet && graph[map.unet]?.class_type === 'UNETLoader') {
    setNodeInput(graph, map.unet, 'unet_name', unetName);
  }
  if (params.clipName && map.clip && graph[map.clip]?.class_type === 'CLIPLoader') {
    setNodeInput(graph, map.clip, 'clip_name', params.clipName);
  }
  if (params.vaeName && map.vae && graph[map.vae]?.class_type === 'VAELoader') {
    setNodeInput(graph, map.vae, 'vae_name', params.vaeName);
  }
  if (
    params.clipVisionName &&
    map.clipVision &&
    graph[map.clipVision]?.class_type === 'CLIPVisionLoader'
  ) {
    setNodeInput(graph, map.clipVision, 'clip_name', params.clipVisionName);
  }
}

function applyCheckpointParams(
  graph: WorkflowGraph,
  map: Record<string, string>,
  params: ComfyuiWorkflowParams,
  preset: ComfyuiPresetId | WanVideoVariant,
): void {
  if (preset === 'wan-video-t2v' || preset === 'wan-video-i2v' || preset === 'wan-video') {
    applyWanModelParams(graph, map, params);
    return;
  }

  if (params.inputImage && params.referenceCheckpoint && map.checkpoint) {
    if (graph[map.checkpoint]?.class_type === 'CheckpointLoaderSimple') {
      setNodeInput(graph, map.checkpoint, 'ckpt_name', params.referenceCheckpoint);
    }
  } else if (params.checkpoint) {
    if (map.checkpoint && graph[map.checkpoint]?.class_type === 'CheckpointLoaderSimple') {
      setNodeInput(graph, map.checkpoint, 'ckpt_name', params.checkpoint);
    }
    if (map.unet && graph[map.unet]?.class_type === 'UNETLoader') {
      setNodeInput(graph, map.unet, 'unet_name', params.checkpoint);
    }
  }
}

export function buildComfyuiWorkflow(
  presetId: ComfyuiPresetId,
  params: ComfyuiWorkflowParams,
  options?: {
    customWorkflowPath?: string;
    nodeMapping?: Record<string, string>;
  },
): WorkflowGraph {
  const preset = effectivePresetId(presetId, params);
  const graph = options?.customWorkflowPath
    ? loadJsonWorkflow(options.customWorkflowPath)
    : loadBundledWorkflow(preset);

  const map = mergeNodeMapping(preset, options?.nodeMapping);

  setPromptNodeText(graph, map.prompt, params.prompt);
  setPromptNodeText(graph, map.negative, params.negativePrompt);

  if (map.sampler && graph[map.sampler]?.class_type === 'KSampler') {
    setNodeInput(graph, map.sampler, 'seed', params.seed);
    if (params.denoise != null) {
      setNodeInput(graph, map.sampler, 'denoise', params.denoise);
    }
  }

  if (map.latent) {
    const latentNode = graph[map.latent];
    if (
      latentNode?.class_type === 'EmptyLatentImage' ||
      latentNode?.class_type === 'EmptySD3LatentImage' ||
      latentNode?.class_type === 'EmptyHunyuanLatentVideo' ||
      latentNode?.class_type === 'WanImageToVideo'
    ) {
      setNodeInput(graph, map.latent, 'width', params.width);
      setNodeInput(graph, map.latent, 'height', params.height);
    }
  }

  applyCheckpointParams(graph, map, params, preset);
  if (hasMultiRefLayout(params)) {
    applyMultiReferencePath(graph, map, params, preset);
  } else {
    stripMultiRefInfrastructure(graph, map, preset);
    applyReferenceImageRouting(graph, map, params.inputImage, preset);
  }
  ensureVideoCombineDefaults(graph);

  return graph;
}

export function presetForGeneration(
  kind: 'image' | 'video',
  _hasReference: boolean,
  configuredPreset?: string,
): ComfyuiPresetId {
  const resolved = resolveComfyuiPresetId(configuredPreset);
  if (resolved) return resolved;
  return kind === 'video' ? 'wan-video' : 'qwen-rapid-aio';
}

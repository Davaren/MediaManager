export function embeddingToBlob(embedding: number[]): Buffer {
  return Buffer.from(new Float32Array(embedding).buffer);
}

export function blobToEmbedding(blob: Buffer | null | undefined): number[] {
  if (!blob || blob.length === 0) return [];
  const floats = new Float32Array(blob.buffer, blob.byteOffset, blob.byteLength / 4);
  return Array.from(floats);
}

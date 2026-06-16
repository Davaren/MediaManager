import type { EditorLoadResult, EditorSavePayload } from '../../shared/types';

const projects = new Map<string, EditorLoadResult>();

export function hasMobileEdits(photoId: string): boolean {
  return projects.has(photoId);
}

export function getMobileEditProject(photoId: string): EditorLoadResult | null {
  return projects.get(photoId) ?? null;
}

export function getMobileEditUpdatedAt(photoId: string): number | undefined {
  return getMobileEditProject(photoId)?.project.updatedAt;
}

export async function saveMobileEditProject(payload: EditorSavePayload): Promise<boolean> {
  const { Preferences } = await import('@capacitor/preferences');
  projects.set(payload.project.photoId, {
    project: payload.project,
    layers: payload.layers,
  });
  await Preferences.set({
    key: `mm-edit-${payload.project.photoId}`,
    value: JSON.stringify({
      project: payload.project,
      layers: payload.layers,
      renderBase64: payload.renderBase64,
    }),
  });
  return true;
}

export async function revertMobileEdits(photoId: string): Promise<boolean> {
  const { Preferences } = await import('@capacitor/preferences');
  projects.delete(photoId);
  await Preferences.remove({ key: `mm-edit-${photoId}` });
  return true;
}

export async function loadPersistedEdits(photoIds: string[]): Promise<void> {
  const { Preferences } = await import('@capacitor/preferences');
  for (const photoId of photoIds) {
    const { value } = await Preferences.get({ key: `mm-edit-${photoId}` });
    if (!value) continue;
    try {
      const parsed = JSON.parse(value) as EditorLoadResult;
      if (parsed.project) projects.set(photoId, parsed);
    } catch {
      // Ignore corrupt edit projects.
    }
  }
}

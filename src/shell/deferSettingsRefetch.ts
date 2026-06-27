/** True when settings IPC invalidation should be deferred (user is on a Settings screen). */
export function deferSettingsRefetchOnLeaf(contentNavLeafId: string | null | undefined): boolean {
  return contentNavLeafId?.startsWith('settings:') ?? false;
}

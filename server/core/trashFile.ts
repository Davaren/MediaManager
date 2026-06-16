import type { TrashItemFn } from './services/types';

export function createDefaultTrashItem(): TrashItemFn {
  return async (filePath: string) => {
    const trash = (await import('trash')).default;
    await trash(filePath);
  };
}

import { supportsRecycleBin, trashDestinationLabel } from './platform';

export function deleteActionLabel(count: number): string {
  if (supportsRecycleBin()) {
    const dest = trashDestinationLabel();
    return count === 1 ? `Move to ${dest}` : `Move ${count} to ${dest}`;
  }
  return count === 1 ? 'Delete permanently' : `Delete ${count} permanently`;
}

export function deleteConfirmMessage(count: number, sizeLabel: string): string {
  const files = `${count} file${count === 1 ? '' : 's'} (${sizeLabel})`;
  if (supportsRecycleBin()) {
    const dest = trashDestinationLabel();
    return `Move ${files} to the ${dest}?`;
  }
  return `Permanently delete ${files}? This cannot be undone.`;
}

export function deleteProgressTitle(count: number): string {
  if (supportsRecycleBin()) {
    const dest = trashDestinationLabel();
    return count === 1 ? `Moving 1 file to ${dest}` : `Moving ${count} files to ${dest}`;
  }
  return count === 1 ? 'Deleting 1 file' : `Deleting ${count} files`;
}

export function deleteProgressLabel(): string {
  if (supportsRecycleBin()) {
    return `Moving to ${trashDestinationLabel()}`;
  }
  return 'Deleting files';
}

export function deleteDoneMessage(count: number): string {
  if (supportsRecycleBin()) {
    const dest = trashDestinationLabel();
    return `Moved ${count} file${count === 1 ? '' : 's'} to the ${dest}.`;
  }
  return `Deleted ${count} file${count === 1 ? '' : 's'} permanently.`;
}

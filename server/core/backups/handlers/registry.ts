import type { ManagedLocation } from '../../../../src/shared/types';
import type { BackupHandler, BackupHandlerId } from './types';
import type { BackupSession, DetectedLocation } from '../types';
import { androidAbHandler } from './android/androidAbHandler';
import { androidFolderHandler } from './android/androidFolderHandler';
import { googleTakeoutHandler } from './takeout/googleTakeoutHandler';
import { samsungSmartSwitchHandler } from './samsung/smartSwitchHandler';
import { icloudBackupHandler } from './icloud/icloudBackupHandler';
import { iosManifestDbHandler, iosManifestMbdbHandler, iosManifestMdinfoHandler, iosManifestMdbackupHandler } from './ios/iosHandlers';

const HANDLERS: BackupHandler[] = [
  iosManifestDbHandler,
  iosManifestMbdbHandler,
  iosManifestMdinfoHandler,
  iosManifestMdbackupHandler,
  androidAbHandler,
  googleTakeoutHandler,
  samsungSmartSwitchHandler,
  androidFolderHandler,
  icloudBackupHandler,
];

const HANDLER_BY_ID = new Map<BackupHandlerId, BackupHandler>(
  HANDLERS.map((h) => [h.id, h]),
);

export function getBackupHandler(id: BackupHandlerId): BackupHandler {
  const handler = HANDLER_BY_ID.get(id);
  if (!handler) throw new Error(`Unknown backup handler: ${id}`);
  return handler;
}

export function detectBackupHandler(
  inputPath: string,
): { handler: BackupHandler; detected: DetectedLocation } | null {
  for (const handler of HANDLERS) {
    const detected = handler.detect(inputPath);
    if (detected) return { handler, detected };
  }
  return null;
}

export function getHandlerForSession(session: BackupSession): BackupHandler {
  return getBackupHandler(session.handlerId);
}

export function getHandlerForLocation(location: ManagedLocation): BackupHandler | null {
  const detected = detectBackupHandler(location.path);
  return detected?.handler ?? null;
}

export function getHandlerForKindAndPath(
  kind: string | undefined,
  path: string,
  storedHandlerId?: BackupHandlerId,
): BackupHandler | null {
  if (storedHandlerId) {
    try {
      return getBackupHandler(storedHandlerId);
    } catch {
      // fall through to detection
    }
  }
  if (kind === 'android-backup') {
    const detected = detectBackupHandler(path);
    if (detected?.handler.kind === 'android-backup') return detected.handler;
    return androidAbHandler;
  }
  if (kind === 'takeout-backup') return googleTakeoutHandler;
  if (kind === 'smart-switch-backup') return samsungSmartSwitchHandler;
  if (kind === 'icloud-backup') return icloudBackupHandler;
  if (kind === 'ios-backup') {
    const detected = detectBackupHandler(path);
    if (detected?.handler.kind === 'ios-backup') return detected.handler;
    return iosManifestDbHandler;
  }
  return null;
}

export { HANDLERS };

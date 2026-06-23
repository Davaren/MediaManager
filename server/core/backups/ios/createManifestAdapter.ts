import type { IosKeybagSession } from '../types';
import {
  createManifestDbAdapter,
  createManifestMbdbAdapter,
  createManifestMdinfoAdapter,
  createManifestMdbackupAdapter,
} from '../handlers/ios/manifestAdapter';
import type { ManifestAdapter } from '../handlers/types';

export function createIosManifestAdapter(session: IosKeybagSession): ManifestAdapter {
  if (session.handlerId === 'ios-manifest-mbdb') return createManifestMbdbAdapter(session);
  if (session.handlerId === 'ios-manifest-mdinfo') return createManifestMdinfoAdapter(session);
  if (session.handlerId === 'ios-manifest-mdbackup') return createManifestMdbackupAdapter(session);
  return createManifestDbAdapter(session);
}

import type { IosKeybagSession } from '../types';
import {
  createManifestDbAdapter,
  createManifestMbdbAdapter,
  createManifestMdinfoAdapter,
} from '../handlers/ios/manifestAdapter';
import type { ManifestAdapter } from '../handlers/types';

export function createIosManifestAdapter(session: IosKeybagSession): ManifestAdapter {
  if (session.handlerId === 'ios-manifest-mbdb') return createManifestMbdbAdapter(session);
  if (session.handlerId === 'ios-manifest-mdinfo') return createManifestMdinfoAdapter(session);
  return createManifestDbAdapter(session);
}

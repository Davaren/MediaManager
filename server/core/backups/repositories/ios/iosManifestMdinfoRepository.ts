import type { ManagedLocation } from '../../../../../src/shared/types';
import type { PhotoIndex } from '../../../store';
import { BaseIosPhoneRepository } from './baseIosPhoneRepository';

export class IosManifestMdinfoRepository extends BaseIosPhoneRepository {
  constructor(location: ManagedLocation, index: PhotoIndex) {
    super(location, index, 'ios-manifest-mdinfo');
  }
}

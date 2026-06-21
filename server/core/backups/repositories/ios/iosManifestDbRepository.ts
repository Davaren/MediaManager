import type { ManagedLocation } from '../../../../../src/shared/types';
import type { PhotoIndex } from '../../../store';
import { BaseIosPhoneRepository } from './baseIosPhoneRepository';

export class IosManifestDbRepository extends BaseIosPhoneRepository {
  constructor(location: ManagedLocation, index: PhotoIndex) {
    super(location, index, 'ios-manifest-db');
  }
}

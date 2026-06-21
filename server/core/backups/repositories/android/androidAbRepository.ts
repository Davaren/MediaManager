import type { ManagedLocation } from '../../../../../src/shared/types';
import type { PhotoIndex } from '../../../store';
import { BaseAndroidPhoneRepository } from './baseAndroidPhoneRepository';

export class AndroidAbRepository extends BaseAndroidPhoneRepository {
  constructor(location: ManagedLocation, index: PhotoIndex) {
    super(location, index, 'android-ab');
  }
}

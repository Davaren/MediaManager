import type { ManagedLocation } from '../../../../../src/shared/types';
import type { PhotoIndex } from '../../../store';
import { BaseAndroidPhoneRepository } from './baseAndroidPhoneRepository';

export class AndroidFolderRepository extends BaseAndroidPhoneRepository {
  constructor(location: ManagedLocation, index: PhotoIndex) {
    super(location, index, 'android-folder');
  }
}

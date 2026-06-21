import type { ManagedLocation } from '../../../../../src/shared/types';
import type { PhotoIndex } from '../../../store';
import { BaseAndroidPhoneRepository } from './baseAndroidPhoneRepository';

export class SamsungSmartSwitchRepository extends BaseAndroidPhoneRepository {
  constructor(location: ManagedLocation, index: PhotoIndex) {
    super(location, index, 'samsung-smart-switch');
  }
}

import type { PhoneCategory } from '../../../../src/shared/types';

export class PhoneCategoryUnsupportedError extends Error {
  readonly name = 'PhoneCategoryUnsupportedError';

  constructor(
    readonly category: PhoneCategory,
    message?: string,
  ) {
    super(message ?? `${category} is not available for this backup type.`);
  }
}

export { IOS_DB_CANDIDATES, iosDbCandidatePaths, type IosPhoneDbKey } from './ios';
export {
  ANDROID_BROWSER_HISTORY_PATTERNS,
  ANDROID_PHONE_DB_PATTERNS,
  androidPhoneDbCategoryFromPath,
  androidPhoneDbPatternsForCategory,
  isAndroidBrowserHistoryPath,
  shouldExtractAndroidPhoneDbEntry,
} from './android';
export type { DbPathCandidate, DbPathPattern } from './types';

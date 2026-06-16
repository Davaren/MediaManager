import { isMobileFirstLevelStackState } from './mobileNavDepth';
import { mobileNavigationRef } from './navigationRef';

export function isMobileFirstLevelNavigation(): boolean {
  if (!mobileNavigationRef.isReady()) return false;
  return isMobileFirstLevelStackState(mobileNavigationRef.getState() as Parameters<
    typeof isMobileFirstLevelStackState
  >[0]);
}

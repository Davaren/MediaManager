import type { PhoneMessageLink, PhotoSummary } from './types';

/** Action callbacks shared by Browse and People PhotoGrid hosts. */
export interface PhotoGridHostActions {
  onEdit?: (photo: PhotoSummary) => void;
  onShowSimilar?: (photo: PhotoSummary) => void;
  onSendToFolder?: (photoIds: string[]) => void;
  onAiAnalyze?: (photoIds: string[]) => void;
  onRepair?: (photoId: string) => void;
  onStraighten?: (photoIds: string[]) => void;
  onRestoreStraighten?: (photoId: string) => void;
  onDeleteSelected?: (photoIds: string[]) => void;
  onSlideshow?: (photoIds: string[], startAtId: string) => void;
  onViewInMessages?: (link: PhoneMessageLink) => void;
  onDownloadBackup?: (photoIds: string[]) => void;
  onExport?: (photoId: string) => void;
}

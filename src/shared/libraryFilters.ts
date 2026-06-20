import type { BackupSourceFilter, GroupBy, KindFilter, SortMode } from './types';

export const KIND_FILTER_OPTIONS: { value: KindFilter; label: string }[] = [
  { value: 'all', label: 'All media' },
  { value: 'photo', label: 'Photos' },
  { value: 'video', label: 'Videos' },
  { value: 'audio', label: 'Music' },
];

export const GROUP_BY_OPTIONS: { value: GroupBy; label: string }[] = [
  { value: 'none', label: 'No grouping' },
  { value: 'year', label: 'Group by year' },
  { value: 'month', label: 'Group by month' },
  { value: 'day', label: 'Group by day' },
  { value: 'type', label: 'Group by file type' },
  { value: 'country', label: 'Group by country' },
  { value: 'city', label: 'Group by city' },
];

export const SORT_OPTIONS: { value: SortMode; label: string }[] = [
  { value: 'date-desc', label: 'Newest first' },
  { value: 'date-asc', label: 'Oldest first' },
  { value: 'name', label: 'Name' },
];

export const BACKUP_SOURCE_OPTIONS: { value: BackupSourceFilter; label: string }[] = [
  { value: 'all', label: 'All sources' },
  { value: 'camera', label: 'Camera' },
  { value: 'messages', label: 'Messages' },
  { value: 'music', label: 'Music' },
];

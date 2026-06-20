import type { LibrarySearchState } from './librarySearchState';

export interface SearchScenario {
  id: string;
  label: string;
  description?: string;
  patch: Partial<LibrarySearchState>;
}

export const SEARCH_SCENARIOS: SearchScenario[] = [
  { id: 'photos', label: 'Photos', patch: { kind: 'photo' } },
  { id: 'videos', label: 'Videos', patch: { kind: 'video' } },
  { id: 'audio', label: 'Music', patch: { kind: 'audio' } },
  { id: 'camera', label: 'Camera roll', patch: { backupSource: 'camera' } },
  { id: 'messages', label: 'Messages', patch: { backupSource: 'messages' } },
  { id: 'music-backup', label: 'Backup music', patch: { backupSource: 'music' } },
  { id: 'faces', label: 'Has faces', patch: { hasFaces: true } },
  { id: 'hide-nsfw', label: 'Hide NSFW', patch: { hideNsfw: true, nsfwOnly: false } },
  { id: 'recent-20', label: 'Recent 20', patch: { resultLimit: 20, recencyIntent: true, sort: 'date-desc' } },
  { id: 'recent-50', label: 'Recent 50', patch: { resultLimit: 50, recencyIntent: true, sort: 'date-desc' } },
];

export const SEARCH_SCENARIO_EXAMPLES = [
  'Photos of Sarah',
  'Videos from 2024',
  'Most recent 20',
  'Show me 5 photos of John',
  'Beach vacation',
  'Hide NSFW',
];

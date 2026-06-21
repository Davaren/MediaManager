import { lazy } from 'react';

export const LibraryScreen = lazy(() =>
  import('./LibraryScreen').then((m) => ({ default: m.LibraryScreen })),
);
export const PeopleScreen = lazy(() =>
  import('./PeopleScreen').then((m) => ({ default: m.PeopleScreen })),
);
export const ToolScreen = lazy(() => import('./ToolScreen').then((m) => ({ default: m.ToolScreen })));
export const SettingsScreen = lazy(() =>
  import('./SettingsScreen').then((m) => ({ default: m.SettingsScreen })),
);
export const TasksScreen = lazy(() => import('./TasksScreen').then((m) => ({ default: m.TasksScreen })));
export const PhoneBrowserScreen = lazy(() =>
  import('./PhoneBrowserScreen').then((m) => ({ default: m.PhoneBrowserScreen })),
);

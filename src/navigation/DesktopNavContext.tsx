import { createContext, useContext } from 'react';
import type { NavPath } from '@shell/nav/types';

export interface DesktopNavContextValue {
  menuPath: NavPath;
  setMenuPath: (path: NavPath) => void;
  activeContentRoute: string | null;
}

export const DesktopNavContext = createContext<DesktopNavContextValue | null>(null);

export function useDesktopNav(): DesktopNavContextValue | null {
  return useContext(DesktopNavContext);
}

import { createContext, useContext } from 'react';

export type SettingsSectionActions = {
  activeSection: string;
  setActiveSection: (id: string) => void;
  scrollToSection: (id: string) => void;
};

const SettingsSectionActionsContext = createContext<SettingsSectionActions | null>(null);

export function SettingsSectionActionsProvider({
  value,
  children,
}: {
  value: SettingsSectionActions;
  children: React.ReactNode;
}) {
  return (
    <SettingsSectionActionsContext.Provider value={value}>
      {children}
    </SettingsSectionActionsContext.Provider>
  );
}

export function useSettingsSectionActions(): SettingsSectionActions | null {
  return useContext(SettingsSectionActionsContext);
}

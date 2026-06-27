import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SettingsView from './SettingsView';
import { DEFAULT_AI_SETTINGS } from '../../../shared/types';

vi.mock('../../../hooks/useViewport', () => ({
  useViewport: vi.fn(() => ({
    layout: 'desktop',
    width: 1280,
    touchPrimary: false,
  })),
}));

vi.mock('./AiSettingsPanel', () => ({
  default: () => <div>AI settings panel</div>,
}));

vi.mock('./GeneralSettingsPanel', () => ({
  default: ({ onThemeChange }: { onThemeChange: (theme: string) => void }) => (
    <div>
      <h3>Appearance</h3>
      <div role="tablist" aria-label="Theme">
        <button type="button" role="tab" onClick={() => onThemeChange('dark')}>
          Dark
        </button>
      </div>
      <h3>Storage &amp; cache</h3>
      <div>Cache panel</div>
    </div>
  ),
}));

vi.mock('./debug/DebugBypassPanel', () => ({
  default: () => <div>Debug panel</div>,
}));

vi.mock('../../../components/ContentToolbarLeading', () => ({
  default: () => null,
}));

const baseProps = {
  settings: DEFAULT_AI_SETTINGS,
  onAiUpdated: vi.fn(),
  theme: 'light' as const,
  onThemeChange: vi.fn(),
  embedMetadataOnSave: false,
  onEmbedMetadataOnSaveChange: vi.fn(),
  scanOnLoad: false,
  onScanOnLoadChange: vi.fn(),
  preserveAppleOriginalsOnExport: true,
  onPreserveAppleOriginalsOnExportChange: vi.fn(),
  hideLivePhotoCompanions: true,
  onHideLivePhotoCompanionsChange: vi.fn(),
  hideNsfw: true,
  onHideNsfwChange: vi.fn(),
  onSectionChange: vi.fn(),
};

describe('SettingsView', () => {
  afterEach(() => cleanup());

  it('renders General section with theme control', () => {
    const onThemeChange = vi.fn();
    render(
      <SettingsView {...baseProps} theme="system" onThemeChange={onThemeChange} section="general" />,
    );

    expect(screen.getByRole('heading', { name: 'Appearance' })).toBeTruthy();
    expect(screen.getByRole('tablist', { name: 'Theme' })).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Dark' }));
    expect(onThemeChange).toHaveBeenCalledWith('dark');
  });

  it('shows AI panel when section is ai', () => {
    render(<SettingsView {...baseProps} section="ai" />);

    expect(screen.getByText('AI settings panel')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Appearance' })).toBeNull();
  });

  it('shows storage panel in general section', () => {
    render(<SettingsView {...baseProps} section="general" />);

    expect(screen.getByRole('heading', { name: 'Storage & cache' })).toBeTruthy();
    expect(screen.getByText('Cache panel')).toBeTruthy();
  });

  it('renders top-level settings tabs and switches sections', () => {
    const onSectionChange = vi.fn();
    render(<SettingsView {...baseProps} section="general" onSectionChange={onSectionChange} />);

    const settingsTabs = screen.getByRole('tablist', { name: 'Settings sections' });
    expect(settingsTabs).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'AI' }));
    expect(onSectionChange).toHaveBeenCalledWith('ai');
  });
});

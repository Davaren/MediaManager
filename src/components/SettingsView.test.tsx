import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import SettingsView from './SettingsView';
import { DEFAULT_AI_SETTINGS } from '../shared/types';

vi.mock('../hooks/useViewport', () => ({
  useViewport: vi.fn(() => ({
    layout: 'desktop',
    width: 1280,
    touchPrimary: false,
  })),
}));

vi.mock('./AiSettingsPanel', () => ({
  default: () => <div>AI settings panel</div>,
}));

vi.mock('./CacheManagementPanel', () => ({
  default: () => <div>Cache panel</div>,
}));

vi.mock('./ContentToolbarLeading', () => ({
  default: () => null,
}));

describe('SettingsView', () => {
  afterEach(() => cleanup());

  it('renders General section with theme control', () => {
    const onThemeChange = vi.fn();
    render(
      <SettingsView
        settings={DEFAULT_AI_SETTINGS}
        onAiUpdated={vi.fn()}
        theme="system"
        onThemeChange={onThemeChange}
        embedMetadataOnSave={false}
        onEmbedMetadataOnSaveChange={vi.fn()}
        scanOnLoad={false}
        onScanOnLoadChange={vi.fn()}
        section="general"
      />,
    );

    expect(screen.getByRole('heading', { name: 'Appearance' })).toBeTruthy();
    expect(screen.getByRole('tablist', { name: 'Theme' })).toBeTruthy();

    fireEvent.click(screen.getByRole('tab', { name: 'Dark' }));
    expect(onThemeChange).toHaveBeenCalledWith('dark');
  });

  it('shows AI panel when section is ai', () => {
    render(
      <SettingsView
        settings={DEFAULT_AI_SETTINGS}
        onAiUpdated={vi.fn()}
        theme="light"
        onThemeChange={vi.fn()}
        embedMetadataOnSave={false}
        onEmbedMetadataOnSaveChange={vi.fn()}
        scanOnLoad={false}
        onScanOnLoadChange={vi.fn()}
        section="ai"
      />,
    );

    expect(screen.getByText('AI settings panel')).toBeTruthy();
  });

  it('shows cache panel in general section', () => {
    render(
      <SettingsView
        settings={DEFAULT_AI_SETTINGS}
        onAiUpdated={vi.fn()}
        theme="light"
        onThemeChange={vi.fn()}
        embedMetadataOnSave={false}
        onEmbedMetadataOnSaveChange={vi.fn()}
        scanOnLoad={false}
        onScanOnLoadChange={vi.fn()}
        section="general"
      />
    );

    expect(screen.getByRole('heading', { name: 'Cache' })).toBeTruthy();
    expect(screen.getByText('Cache panel')).toBeTruthy();
  });
});

import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';

vi.mock('../../../hooks/useViewport', () => ({
  useViewport: vi.fn(),
}));

vi.mock('../../../components/PlaceFilterControl', () => ({
  default: () => null,
}));

import { useViewport } from '../../../hooks/useViewport';
import LibraryToolbar from './LibraryToolbar';

const baseProps = {
  viewMode: 'large' as const,
  onViewModeChange: vi.fn(),
  sortMode: 'date-desc' as const,
  onSortModeChange: vi.fn(),
  title: 'Photos',
};

describe('LibraryToolbar', () => {
  afterEach(() => cleanup());
  it('renders inline filter groups on desktop', () => {
    vi.mocked(useViewport).mockReturnValue({
      layout: 'desktop',
      width: 1280,
      touchPrimary: false,
    });

    render(<LibraryToolbar {...baseProps} groupBy="none" onGroupByChange={vi.fn()} />);

    expect(screen.getByRole('region', { name: 'Library controls' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'View and filters' })).toBeNull();
    expect(screen.getByLabelText('Group by')).toBeTruthy();
  });

  it('renders compact layout with filters overflow button', () => {
    vi.mocked(useViewport).mockReturnValue({
      layout: 'compact',
      width: 768,
      touchPrimary: true,
    });

    render(<LibraryToolbar {...baseProps} searchQuery="" onSearchQueryChange={vi.fn()} />);

    const toolbar = document.querySelector('.library-toolbar');
    expect(toolbar).toBeTruthy();
    expect(within(toolbar as HTMLElement).getByRole('button', { name: 'View and filters' })).toBeTruthy();
    expect(within(toolbar as HTMLElement).getByLabelText('Search media')).toBeTruthy();
    expect(within(toolbar as HTMLElement).queryByLabelText('Group by')).toBeNull();
  });

  it('opens filter sheet on narrow layout', () => {
    vi.mocked(useViewport).mockReturnValue({
      layout: 'narrow',
      width: 375,
      touchPrimary: true,
    });

    const { container } = render(<LibraryToolbar {...baseProps} />);
    const toolbar = container.querySelector('.library-toolbar') as HTMLElement;

    fireEvent.click(within(toolbar).getByRole('button', { name: 'View and filters' }));
    expect(screen.getByRole('dialog', { name: 'View and filters' })).toBeTruthy();
  });
});

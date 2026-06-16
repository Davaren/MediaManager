import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import AppToolbar from './AppToolbar';

vi.mock('../hooks/useViewport', () => ({
  useViewport: vi.fn(),
}));

import { useViewport } from '../hooks/useViewport';

describe('AppToolbar', () => {
  afterEach(() => cleanup());

  it('renders title and back button', () => {
    vi.mocked(useViewport).mockReturnValue({
      layout: 'narrow',
      width: 375,
      touchPrimary: true,
    });

    const onBack = vi.fn();
    render(<AppToolbar title="Duplicate removal" showBack onBack={onBack} />);

    expect(screen.getByRole('heading', { name: 'Duplicate removal' })).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Back' }));
    expect(onBack).toHaveBeenCalledTimes(1);
  });

  it('shows overflow menu on compact layout', () => {
    vi.mocked(useViewport).mockReturnValue({
      layout: 'compact',
      width: 768,
      touchPrimary: true,
    });

    render(
      <AppToolbar
        title="Organize"
        overflowItems={<button type="button">Scope</button>}
      />,
    );

    expect(screen.getByRole('button', { name: 'More options' })).toBeTruthy();
  });
});

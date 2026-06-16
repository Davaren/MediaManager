import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import Dialog from './Dialog';

describe('Dialog', () => {
  it('renders title and children when open', () => {
    render(
      <Dialog open onClose={vi.fn()} title="Test dialog">
        <p>Dialog content</p>
      </Dialog>,
    );

    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(screen.getByText('Test dialog')).toBeTruthy();
    expect(screen.getByText('Dialog content')).toBeTruthy();
  });

  it('renders nothing when closed', () => {
    const { container } = render(
      <Dialog open={false} onClose={vi.fn()} title="Hidden">
        <p>Hidden content</p>
      </Dialog>,
    );

    expect(container.innerHTML).toBe('');
  });
});

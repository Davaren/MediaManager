import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { useMenuTrigger } from './useMenuTrigger';
import { Menu, MenuItem } from '../components/ui/Menu';

function TestMenu() {
  const { triggerProps, menuProps } = useMenuTrigger();

  return (
    <>
      <button {...triggerProps}>Open menu</button>
      <Menu {...menuProps} variant="dropdown">
        <MenuItem onSelect={vi.fn()}>First</MenuItem>
        <MenuItem onSelect={vi.fn()}>Second</MenuItem>
      </Menu>
    </>
  );
}

describe('useMenuTrigger', () => {
  afterEach(() => cleanup());
  it('wires ARIA attributes on the trigger', () => {
    render(<TestMenu />);
    const trigger = screen.getByRole('button', { name: 'Open menu' });

    expect(trigger.getAttribute('aria-haspopup')).toBe('menu');
    expect(trigger.getAttribute('aria-expanded')).toBe('false');
    expect(trigger.getAttribute('aria-controls')).toBeTruthy();
  });

  it('opens menu and traps focus with arrow keys', () => {
    render(<TestMenu />);
    const trigger = screen.getByRole('button', { name: 'Open menu' });

    fireEvent.click(trigger);
    expect(trigger.getAttribute('aria-expanded')).toBe('true');

    const menu = screen.getByRole('menu');
    expect(menu).toBeTruthy();

    const first = screen.getByRole('menuitem', { name: 'First' });
    const second = screen.getByRole('menuitem', { name: 'Second' });
    expect(document.activeElement).toBe(first);

    fireEvent.keyDown(menu, { key: 'ArrowDown' });
    expect(document.activeElement).toBe(second);

    fireEvent.keyDown(menu, { key: 'ArrowUp' });
    expect(document.activeElement).toBe(first);
  });

  it('closes on Escape and returns focus to trigger', () => {
    render(<TestMenu />);
    const trigger = screen.getByRole('button', { name: 'Open menu' });

    fireEvent.click(trigger);
    const menu = screen.getByRole('menu');

    fireEvent.keyDown(menu, { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });
});

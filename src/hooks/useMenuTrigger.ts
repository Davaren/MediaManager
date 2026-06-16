import { useCallback, useId, useRef, useState, type RefObject } from 'react';
import type { MenuAnchor } from './useFloatingMenu';

export interface UseMenuTriggerOptions {
  /** When controlled, pass open + onOpenChange */
  open?: boolean;
  onOpenChange?: (open: boolean) => void;
  align?: 'left' | 'right';
}

export interface MenuTriggerResult {
  open: boolean;
  setOpen: (open: boolean) => void;
  toggle: () => void;
  close: () => void;
  triggerRef: RefObject<HTMLButtonElement | null>;
  menuId: string;
  triggerProps: {
    ref: RefObject<HTMLButtonElement | null>;
    type: 'button';
    'aria-haspopup': 'menu';
    'aria-expanded': boolean;
    'aria-controls': string;
    onClick: () => void;
  };
  menuProps: {
    open: boolean;
    onClose: () => void;
    anchor: MenuAnchor;
    menuId: string;
    triggerRef: RefObject<HTMLButtonElement | null>;
  };
}

export function useMenuTrigger(options: UseMenuTriggerOptions = {}): MenuTriggerResult {
  const { align = 'right' } = options;
  const menuId = useId();
  const triggerRef = useRef<HTMLButtonElement>(null);
  const [internalOpen, setInternalOpen] = useState(false);

  const isControlled = options.open !== undefined;
  const open = isControlled ? options.open! : internalOpen;

  const setOpen = useCallback(
    (next: boolean) => {
      if (isControlled) options.onOpenChange?.(next);
      else setInternalOpen(next);
    },
    [isControlled, options.onOpenChange],
  );

  const toggle = useCallback(() => setOpen(!open), [open, setOpen]);
  const close = useCallback(() => setOpen(false), [setOpen]);

  return {
    open,
    setOpen,
    toggle,
    close,
    triggerRef,
    menuId,
    triggerProps: {
      ref: triggerRef,
      type: 'button',
      'aria-haspopup': 'menu',
      'aria-expanded': open,
      'aria-controls': menuId,
      onClick: toggle,
    },
    menuProps: {
      open,
      onClose: close,
      anchor: { mode: 'anchored', triggerRef, align },
      menuId,
      triggerRef,
    },
  };
}

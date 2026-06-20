import { useEffect, useLayoutEffect, useRef, type CSSProperties, type RefObject } from 'react';

export type MenuPositionMode = 'fixed' | 'anchored';

export interface FixedAnchor {
  mode: 'fixed';
  x: number;
  y: number;
}

export interface AnchoredAnchor {
  mode: 'anchored';
  triggerRef: RefObject<HTMLElement | null>;
  align?: 'left' | 'right';
}

export type MenuAnchor = FixedAnchor | AnchoredAnchor;

export interface UseFloatingMenuOptions {
  open: boolean;
  onClose: () => void;
  anchor?: MenuAnchor;
  dismissOnScroll?: boolean;
  dismissOnOutsideClick?: boolean;
  dismissOnEscape?: boolean;
}

export function useFloatingMenu({
  open,
  onClose,
  anchor,
  dismissOnScroll = false,
  dismissOnOutsideClick = true,
  dismissOnEscape = true,
}: UseFloatingMenuOptions) {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;

    const onKey = (e: KeyboardEvent) => {
      if (dismissOnEscape && e.key === 'Escape') onClose();
    };
    const onPointer = (e: PointerEvent) => {
      if (!dismissOnOutsideClick) return;
      if (e.button !== 0) return;
      const target = e.target as Node;
      if (menuRef.current?.contains(target)) return;
      if (anchor?.mode === 'anchored' && anchor.triggerRef.current?.contains(target)) return;
      onClose();
    };
    const onScroll = () => {
      if (dismissOnScroll) onClose();
    };

    if (dismissOnEscape) document.addEventListener('keydown', onKey);
    if (dismissOnOutsideClick) document.addEventListener('pointerdown', onPointer);
    if (dismissOnScroll) document.addEventListener('scroll', onScroll, true);

    return () => {
      if (dismissOnEscape) document.removeEventListener('keydown', onKey);
      if (dismissOnOutsideClick) document.removeEventListener('pointerdown', onPointer);
      if (dismissOnScroll) document.removeEventListener('scroll', onScroll, true);
    };
  }, [open, onClose, dismissOnScroll, dismissOnOutsideClick, dismissOnEscape]);

  useLayoutEffect(() => {
    if (!open) return;
    const menu = menuRef.current;
    if (!menu) return;

    const pad = 8;
    const rect = menu.getBoundingClientRect();
    let left: number;
    let top: number;

    if (!anchor || anchor.mode === 'fixed') {
      left = anchor?.mode === 'fixed' ? anchor.x : 0;
      top = anchor?.mode === 'fixed' ? anchor.y : 0;
    } else {
      const trigger = anchor.triggerRef.current;
      if (!trigger) return;
      const triggerRect = trigger.getBoundingClientRect();
      top = triggerRect.bottom + 4;
      if (anchor.align === 'right') {
        left = triggerRect.right - rect.width;
      } else {
        left = triggerRect.left;
      }
    }

    if (left + rect.width > window.innerWidth - pad) {
      left = Math.max(pad, window.innerWidth - rect.width - pad);
    }
    if (top + rect.height > window.innerHeight - pad) {
      top = Math.max(pad, window.innerHeight - rect.height - pad);
    }
    if (left < pad) left = pad;
    if (top < pad) top = pad;

    menu.style.position = 'fixed';
    menu.style.left = `${left}px`;
    menu.style.top = `${top}px`;
  }, [
    open,
    anchor?.mode === 'fixed' ? anchor.x : null,
    anchor?.mode === 'fixed' ? anchor.y : null,
    anchor?.mode === 'anchored' ? anchor.triggerRef : null,
    anchor?.mode === 'anchored' ? anchor.align : null,
  ]);

  const style: CSSProperties =
    anchor?.mode === 'fixed'
      ? { position: 'fixed', left: anchor.x, top: anchor.y }
      : anchor?.mode === 'anchored'
        ? { position: 'fixed' }
        : {};

  return { menuRef, style };
}

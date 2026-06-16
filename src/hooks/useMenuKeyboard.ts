import { useEffect, type RefObject } from 'react';

const FOCUSABLE =
  'button:not([disabled]), [href], input:not([disabled]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function getMenuItems(container: HTMLElement): HTMLElement[] {
  return Array.from(container.querySelectorAll<HTMLElement>(FOCUSABLE)).filter(
    (el) => el.closest('[role="separator"]') === null,
  );
}

export function useMenuKeyboard(
  open: boolean,
  menuRef: RefObject<HTMLElement | null>,
  onClose: () => void,
  triggerRef?: RefObject<HTMLElement | null>,
) {
  useEffect(() => {
    if (!open) return;
    const menu = menuRef.current;
    if (!menu) return;

    const items = getMenuItems(menu);
    if (items.length > 0) {
      items.forEach((item, i) => item.setAttribute('tabindex', i === 0 ? '0' : '-1'));
      items[0].focus();
    }

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
        triggerRef?.current?.focus();
        return;
      }

      const currentItems = getMenuItems(menu);
      if (currentItems.length === 0) return;

      const active = document.activeElement as HTMLElement | null;
      const idx = currentItems.indexOf(active!);

      if (e.key === 'ArrowDown') {
        e.preventDefault();
        const next = idx < 0 ? 0 : (idx + 1) % currentItems.length;
        currentItems.forEach((item, i) => item.setAttribute('tabindex', i === next ? '0' : '-1'));
        currentItems[next].focus();
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        const next = idx <= 0 ? currentItems.length - 1 : idx - 1;
        currentItems.forEach((item, i) => item.setAttribute('tabindex', i === next ? '0' : '-1'));
        currentItems[next].focus();
      } else if (e.key === 'Home') {
        e.preventDefault();
        currentItems.forEach((item, i) => item.setAttribute('tabindex', i === 0 ? '0' : '-1'));
        currentItems[0].focus();
      } else if (e.key === 'End') {
        e.preventDefault();
        const last = currentItems.length - 1;
        currentItems.forEach((item, i) => item.setAttribute('tabindex', i === last ? '0' : '-1'));
        currentItems[last].focus();
      } else if (e.key === 'Tab') {
        e.preventDefault();
        const next = e.shiftKey
          ? idx <= 0
            ? currentItems.length - 1
            : idx - 1
          : idx < 0 || idx >= currentItems.length - 1
            ? 0
            : idx + 1;
        currentItems.forEach((item, i) => item.setAttribute('tabindex', i === next ? '0' : '-1'));
        currentItems[next].focus();
      }
    };

    menu.addEventListener('keydown', onKeyDown);
    return () => {
      menu.removeEventListener('keydown', onKeyDown);
      triggerRef?.current?.focus();
    };
  }, [open, menuRef, onClose, triggerRef]);
}

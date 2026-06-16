import type { ReactNode, RefObject } from 'react';
import { createContext, useContext } from 'react';
import { useMenuKeyboard } from '../../hooks/useMenuKeyboard';
import {
  useFloatingMenu,
  type MenuAnchor,
} from '../../hooks/useFloatingMenu';

const MenuContext = createContext<{ close: () => void } | null>(null);

export type MenuVariant = 'context' | 'dropdown' | 'radio' | 'wide';

function panelClass(variant: MenuVariant, align?: 'left' | 'right'): string {
  const classes = ['menu-panel'];
  if (variant === 'context') classes.push('menu-panel--context');
  else if (variant === 'dropdown') {
    classes.push('menu-panel--dropdown');
    if (align === 'right') classes.push('menu-panel--dropdown-right');
  } else if (variant === 'radio') classes.push('menu-panel--radio');
  else if (variant === 'wide') classes.push('menu-panel--wide');
  return classes.join(' ');
}

interface MenuProps {
  open: boolean;
  onClose: () => void;
  variant?: MenuVariant;
  anchor?: MenuAnchor;
  align?: 'left' | 'right';
  dismissOnScroll?: boolean;
  className?: string;
  menuId?: string;
  triggerRef?: RefObject<HTMLElement | null>;
  children: ReactNode;
}

export function Menu({
  open,
  onClose,
  variant = 'context',
  anchor,
  align,
  dismissOnScroll = variant === 'context',
  className,
  menuId,
  triggerRef,
  children,
}: MenuProps) {
  const { menuRef, style } = useFloatingMenu({
    open,
    onClose,
    anchor,
    dismissOnScroll,
    dismissOnOutsideClick: true,
    dismissOnEscape: false,
  });

  useMenuKeyboard(open, menuRef, onClose, triggerRef ?? (anchor?.mode === 'anchored' ? anchor.triggerRef : undefined));

  if (!open) return null;

  return (
    <div
      ref={menuRef}
      id={menuId}
      className={[panelClass(variant, align), className].filter(Boolean).join(' ')}
      role="menu"
      style={style}
      onContextMenu={(e) => e.preventDefault()}
      onClick={(e) => e.stopPropagation()}
    >
      <MenuContext.Provider value={{ close: onClose }}>{children}</MenuContext.Provider>
    </div>
  );
}

interface MenuItemProps {
  children: ReactNode;
  onSelect: () => void;
  disabled?: boolean;
  variant?: 'default' | 'danger';
  active?: boolean;
  shortcut?: string;
  title?: string;
  role?: 'menuitem' | 'menuitemradio';
  checked?: boolean;
  className?: string;
  icon?: ReactNode;
}

export function MenuItem({
  children,
  onSelect,
  disabled,
  variant = 'default',
  active,
  shortcut,
  title,
  role = 'menuitem',
  checked,
  className,
  icon,
}: MenuItemProps) {
  const menuCtx = useContext(MenuContext);
  const classes = [
    variant === 'danger' ? 'menu-item--danger context-menu-danger' : '',
    active ? 'menu-item--active active' : '',
    className,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <button
      type="button"
      role={role}
      className={classes || undefined}
      disabled={disabled}
      title={title}
      tabIndex={-1}
      aria-checked={role === 'menuitemradio' ? checked : undefined}
      onClick={() => {
        if (disabled) return;
        onSelect();
        menuCtx?.close();
      }}
    >
      {icon}
      <span>{children}</span>
      {role === 'menuitemradio' && checked && (
        <span className="menu-item-check view-mode-check" aria-hidden="true">
          ✓
        </span>
      )}
      {shortcut && <span className="menu-item-shortcut">{shortcut}</span>}
    </button>
  );
}

export function MenuSeparator() {
  return <div className="menu-separator context-menu-separator" role="separator" />;
}

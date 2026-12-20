import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

export interface MenuItem {
  label: string;
  /** Shown faint on the right, such as a tab count. */
  hint?: string;
  /** A small coloured dot before the label (a group colour). */
  dot?: string;
  danger?: boolean;
  disabled?: boolean;
  onSelect?: () => void;
  /** Opens a second list in place of this one. */
  submenu?: (MenuItem | 'sep')[];
  /** Turns the row into a text field; Enter calls this with the value. */
  prompt?: { placeholder: string; value?: string; onSubmit: (value: string) => void };
}

export type MenuEntry = MenuItem | 'sep';

export interface MenuAt {
  x: number;
  y: number;
  items: MenuEntry[];
  /** Read out to screen readers, such as the tab's title. */
  label: string;
}

/**
 * A context menu at the pointer. Submenus open in place, with a back row, so the menu never
 * runs off the edge of a 380px popup. Arrow keys, Enter, Escape and Left/Right work.
 */
export function Menu({ at, onClose }: { at: MenuAt; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [stack, setStack] = useState<{ items: MenuEntry[]; title?: string }[]>([{ items: at.items }]);
  const [active, setActive] = useState(-1);
  const [pos, setPos] = useState({ left: at.x, top: at.y, origin: 'top left' });
  const [prompting, setPrompting] = useState<MenuItem | null>(null);
  const level = stack[stack.length - 1];
  const rows = level.items;
  const pick = rows.map((r, i) => (r !== 'sep' && !r.disabled ? i : -1)).filter((i) => i >= 0);

  // Keep the menu on screen, and grow it from the corner nearest the pointer.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const { width, height } = el.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const flipX = at.x + width > vw - 8;
    const flipY = at.y + height > vh - 8;
    setPos({
      left: Math.max(8, flipX ? at.x - width : at.x),
      top: Math.max(8, flipY ? Math.max(8, vh - height - 8) : at.y),
      origin: `${flipY ? 'bottom' : 'top'} ${flipX ? 'right' : 'left'}`,
    });
  }, [at.x, at.y, stack.length, prompting]);

  useEffect(() => {
    // Focus goes back where it was when the menu closes.
    const before = document.activeElement as HTMLElement | null;
    ref.current?.focus();
    // composedPath sees into the quick search overlay's shadow root, where e.target is the host.
    const away = (e: Event) => {
      if (ref.current && !e.composedPath().includes(ref.current)) onClose();
    };
    const blur = () => onClose();
    window.addEventListener('pointerdown', away, true);
    window.addEventListener('blur', blur);
    window.addEventListener('resize', blur);
    return () => {
      window.removeEventListener('pointerdown', away, true);
      window.removeEventListener('blur', blur);
      window.removeEventListener('resize', blur);
      if (before?.isConnected && !document.activeElement?.closest('input, textarea')) before.focus({ preventScroll: true });
    };
  }, []);

  const choose = (item: MenuItem) => {
    if (item.disabled) return;
    if (item.submenu) {
      setStack([...stack, { items: item.submenu, title: item.label }]);
      setActive(-1);
      return;
    }
    if (item.prompt) {
      setPrompting(item);
      return;
    }
    onClose();
    item.onSelect?.();
  };

  const back = () => {
    if (prompting) return setPrompting(null);
    if (stack.length > 1) {
      setStack(stack.slice(0, -1));
      setActive(-1);
    } else onClose();
  };

  const onKey = (e: KeyboardEvent) => {
    if ((e.target as HTMLElement).tagName === 'INPUT') {
      if (e.key === 'Escape') {
        e.preventDefault();
        setPrompting(null);
        ref.current?.focus();
      }
      return;
    }
    const at = pick.indexOf(active);
    if (e.key === 'ArrowDown') setActive(pick[(at + 1) % pick.length]);
    else if (e.key === 'ArrowUp') setActive(pick[(at - 1 + pick.length) % pick.length]);
    else if (e.key === 'Home') setActive(pick[0]);
    else if (e.key === 'End') setActive(pick[pick.length - 1]);
    else if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowRight') {
      const item = rows[active];
      if (item && item !== 'sep' && (e.key !== 'ArrowRight' || item.submenu)) choose(item);
    } else if (e.key === 'Escape' || e.key === 'ArrowLeft') back();
    else if (e.key === 'Tab') onClose();
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  return (
    <div
      ref={ref}
      class="menu"
      role="menu"
      aria-label={level.title ?? at.label}
      tabIndex={-1}
      style={{ left: pos.left, top: pos.top, transformOrigin: pos.origin }}
      onKeyDown={onKey}
      onContextMenu={(e) => e.preventDefault()}
    >
      {stack.length > 1 && (
        <>
          <button class="menu-row menu-back" role="menuitem" tabIndex={-1} onClick={back}>
            <svg width="12" height="12" viewBox="0 0 14 14" fill="none" stroke="currentColor" stroke-width="1.5" aria-hidden="true"><path d="M8.5 3L4.5 7l4 4" /></svg>
            {level.title}
          </button>
          <div class="menu-sep" role="separator" />
        </>
      )}
      <div class="menu-list">
        {rows.map((r, i) =>
          r === 'sep' ? (
            <div class="menu-sep" role="separator" />
          ) : prompting === r ? (
            <form
              class="menu-prompt"
              onSubmit={(e) => {
                e.preventDefault();
                const v = (e.currentTarget.elements.namedItem('v') as HTMLInputElement).value.trim();
                if (!v) return;
                onClose();
                r.prompt!.onSubmit(v);
              }}
            >
              <input
                name="v"
                class="menu-input"
                placeholder={r.prompt!.placeholder}
                aria-label={r.label}
                value={r.prompt!.value}
                autoFocus
                onFocus={(e) => (e.target as HTMLInputElement).select()}
              />
            </form>
          ) : (
            <button
              class={`menu-row${r.danger ? ' menu-danger' : ''}${i === active ? ' on' : ''}`}
              role="menuitem"
              tabIndex={-1}
              aria-disabled={r.disabled || undefined}
              aria-haspopup={r.submenu ? 'menu' : undefined}
              onPointerMove={() => !r.disabled && setActive(i)}
              onClick={() => choose(r)}
            >
              {r.dot && <span class="dot" style={{ background: r.dot, width: 7, height: 7 }} />}
              <span class="menu-label">{r.label}</span>
              {r.hint && <span class="menu-hint">{r.hint}</span>}
              {r.submenu && (
                <svg class="menu-more" width="10" height="10" viewBox="0 0 10 10" fill="none" stroke="currentColor" stroke-width="1.4" aria-hidden="true"><path d="M4 2l3 3-3 3" /></svg>
              )}
            </button>
          ),
        )}
      </div>
    </div>
  );
}

/** State for one menu per page, opened by right-click or by a row's "more" button. */
export function useMenu(): [MenuAt | null, (e: MouseEvent, label: string, items: MenuEntry[]) => void, () => void] {
  const [at, setAt] = useState<MenuAt | null>(null);
  const open = (e: MouseEvent, label: string, items: MenuEntry[]) => {
    e.preventDefault();
    e.stopPropagation();
    // A keyboard-opened menu (context menu key, or Enter on the more button) sits under the row.
    let { clientX: x, clientY: y } = e;
    if (!x && !y && e.currentTarget instanceof HTMLElement) {
      const r = e.currentTarget.getBoundingClientRect();
      x = r.right - 8;
      y = r.bottom;
    }
    setAt({ x, y, items, label });
  };
  return [at, open, () => setAt(null)];
}

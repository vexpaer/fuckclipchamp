import React, { useEffect, useRef } from 'react';

export interface ContextMenuItem {
  id: string;
  label: string;
  shortcut?: string;
  icon?: React.ReactNode;
  danger?: boolean;
  disabled?: boolean;
  dividerBefore?: boolean;
  onClick: () => void;
}

interface ContextMenuProps {
  x: number;
  y: number;
  items: ContextMenuItem[];
  onClose: () => void;
}

export const ContextMenu: React.FC<ContextMenuProps> = ({ x, y, items, onClose }) => {
  const menuRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const onPointerDown = (e: MouseEvent) => {
      if (menuRef.current && !menuRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [onClose]);

  const clampedX = typeof window !== 'undefined' ? Math.min(x, window.innerWidth - 220) : x;
  const clampedY = typeof window !== 'undefined' ? Math.min(y, window.innerHeight - items.length * 36 - 24) : y;

  return (
    <div
      ref={menuRef}
      style={{ left: Math.max(8, clampedX), top: Math.max(8, clampedY) }}
      onContextMenu={(e) => e.preventDefault()}
      className="fixed z-[100] min-w-[204px] py-1.5 rounded-xl bg-studio-panel/95 backdrop-blur-md border border-studio-border shadow-2xl shadow-black/60 text-xs"
    >
      {items.map((item) => (
        <React.Fragment key={item.id}>
          {item.dividerBefore && <div className="my-1 border-t border-studio-border/80" />}
          <button
            type="button"
            disabled={item.disabled}
            onClick={() => {
              if (item.disabled) return;
              item.onClick();
              onClose();
            }}
            className={`w-full px-3 py-1.5 flex items-center justify-between gap-4 text-left transition disabled:opacity-35 ${
              item.danger
                ? 'text-rose-400 hover:bg-rose-500/15'
                : 'text-slate-200 hover:bg-studio-accent/20 hover:text-white'
            }`}
          >
            <span className="flex items-center gap-2">
              {item.icon && <span className="w-3.5 h-3.5 flex items-center justify-center opacity-85">{item.icon}</span>}
              <span>{item.label}</span>
            </span>
            {item.shortcut && (
              <span className="text-[10px] font-mono text-slate-500">{item.shortcut}</span>
            )}
          </button>
        </React.Fragment>
      ))}
    </div>
  );
};

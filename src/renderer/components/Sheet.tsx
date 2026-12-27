import { useEffect, useRef, type ReactNode } from 'react';
import { Glass } from './Glass';
import { Close } from './icons';

/** A glass pane laid over the player. Focus moves in on open and back on close. */
export function Sheet({ title, className = '', onClose, children }: {
  title: string; className?: string; onClose(): void; children: ReactNode;
}) {
  const ref = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const before = document.activeElement as HTMLElement | null;
    const root = ref.current;
    (root?.querySelector<HTMLElement>('[data-autofocus]') ?? root)?.focus();
    return () => before?.focus();
  }, []);

  return (
    <div className="scrim" onMouseDown={(event) => event.target === event.currentTarget && onClose()}>
      <Glass className={`sheet ${className}`}>
        <div ref={ref} role="dialog" aria-modal="true" aria-label={title} tabIndex={-1} className="sheet-inner">
          <header>
            <h2>{title}</h2>
            <button className="icon-button minor" onClick={onClose} aria-label="Close" title="Close (Esc)"><Close /></button>
          </header>
          {children}
        </div>
      </Glass>
    </div>
  );
}

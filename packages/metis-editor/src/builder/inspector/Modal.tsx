/*
 * Copyright 2026 Seillen Ltd
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

/**
 * A minimal accessible modal dialog rendered into a portal: a dimmed overlay
 * and a centred panel with more surface area than the inspector. Escape or the
 * overlay/close button dismisses it; the panel takes focus on open. Motion is
 * handled in CSS (prefers-reduced-motion aware).
 */
import { useEffect, useRef, type ReactNode } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../ui/Icon.js';
import { useI18n } from '../../i18n.js';

export function Modal({
  title,
  onClose,
  children,
  wide,
  fullscreen,
  headerActions,
  dismissible = true,
}: {
  title: string;
  onClose(): void;
  children: ReactNode;
  /** A code editor at 520px is not worth opening. */
  wide?: boolean;
  fullscreen?: boolean;
  headerActions?: ReactNode;
  dismissible?: boolean;
}) {
  const { t } = useI18n();
  const panel = useRef<HTMLDivElement>(null);

  // Focus handling is split in two ON PURPOSE. `onClose` is usually an inline
  // arrow, so it has a new identity every render - putting the restore in the
  // same effect meant its cleanup ran on EVERY re-render and yanked focus back
  // to the opener mid-keystroke. In a dialog holding a code editor that showed
  // up as only the first character being typed.
  useEffect(() => {
    const opener = document.activeElement as HTMLElement | null;
    panel.current?.focus();
    return () => opener?.focus?.({ preventScroll: true });
  }, []);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // Only the top dialog handles Escape and Tab, including nested pickers.
      const dialogs = document.querySelectorAll('.modal-overlay [aria-modal="true"]');
      if (event.defaultPrevented || dialogs.item(dialogs.length - 1) !== panel.current) return;
      if (event.key === 'Escape') {
        if (dismissible) onClose();
        return;
      }
      if (event.key !== 'Tab' || !panel.current) return;
      // Trap. A dialog you can Tab out of leaves your focus somewhere you
      // cannot see, behind the overlay.
      const focusable = Array.from(panel.current.querySelectorAll<HTMLElement>(
        'a[href], button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), details > summary:first-child, [tabindex]:not([tabindex="-1"])',
      )).filter((element) => element.tabIndex >= 0 && element.getClientRects().length > 0);
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      if (!first || !last) return;
      if (event.shiftKey && (document.activeElement === first || document.activeElement === panel.current)) {
        event.preventDefault();
        last.focus();
      } else if (!event.shiftKey && document.activeElement === last) {
        event.preventDefault();
        first.focus();
      }
    };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [dismissible, onClose]);

  return createPortal(
    <div className="modal-overlay" onMouseDown={dismissible ? onClose : undefined}>
      <div
        className={`modal${wide || fullscreen ? ' modal-wide' : ''}${fullscreen ? ' modal-fullscreen' : ''}`}
        role="dialog"
        aria-modal="true"
        aria-label={title}
        tabIndex={-1}
        ref={panel}
        onMouseDown={(event) => event.stopPropagation()}
      >
        <div className="modal-head">
          <h2 className="modal-title">{title}</h2>
          <div className="modal-head-actions">
            {headerActions}
            {fullscreen ? <button type="button" className="btn" onClick={onClose} disabled={!dismissible}>
              <Icon name="arrow-left" size={15} /> {t('Back to canvas')}
            </button> : <button type="button" className="modal-close" aria-label={t('Close')} onClick={onClose} disabled={!dismissible}>
              <Icon name="x" />
            </button>}
          </div>
        </div>
        <div className="modal-body">{children}</div>
      </div>
    </div>,
    document.body,
  );
}

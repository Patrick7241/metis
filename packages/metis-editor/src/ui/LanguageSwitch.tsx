/*
 * Copyright 2026 Seillen Ltd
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
import { useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { useI18n, useLocale, type Locale } from '../i18n.js';
import { Icon } from './Icon.js';

const LANGUAGES = [
  { value: 'zh-CN', name: '简体中文' },
  { value: 'en', name: 'English' },
] as const satisfies readonly { value: Locale; name: string }[];

export function LanguageSwitch() {
  const { locale, t } = useI18n();
  const setLocale = useLocale((state) => state.setLocale);
  const [open, setOpen] = useState(false);
  const [focused, setFocused] = useState(0);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  const items = useRef<(HTMLButtonElement | null)[]>([]);
  const id = useId();
  const current = LANGUAGES.findIndex(({ value }) => value === locale);
  const currentName = LANGUAGES[current]?.name ?? locale;

  useEffect(() => {
    if (!open) return undefined;
    const dismiss = (event: Event) => {
      if (event.target instanceof Node && !root.current?.contains(event.target)) setOpen(false);
    };
    document.addEventListener('pointerdown', dismiss);
    document.addEventListener('focusin', dismiss);
    return () => {
      document.removeEventListener('pointerdown', dismiss);
      document.removeEventListener('focusin', dismiss);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (open) items.current[focused]?.focus();
  }, [open, focused]);

  const show = (index: number) => { setFocused(index); setOpen(true); };
  const close = () => { setOpen(false); trigger.current?.focus(); };

  return (
    <div className="language-control" ref={root}>
      <button className="btn language-trigger" type="button" ref={trigger} id={`${id}-trigger`}
        aria-label={t('Language: {name}', { name: currentName })} title={t('Language')} aria-haspopup="menu" aria-expanded={open}
        aria-controls={open ? id : undefined} onClick={() => { if (open) close(); else show(current); }}
        onKeyDown={(event) => {
          if (event.key === 'ArrowDown' || event.key === 'ArrowUp') {
            event.preventDefault();
            show(event.key === 'ArrowDown' ? 0 : LANGUAGES.length - 1);
          }
        }}>
        <Icon name="globe" size={16} />
        <span className="language-current" lang={locale}>{currentName}</span>
        <Icon name="chevron" className="language-chevron" size={13} />
      </button>
      {open && <div className="language-menu" id={id} role="menu" aria-labelledby={`${id}-trigger`} onKeyDown={(event) => {
        if (event.key === 'Escape') {
          event.stopPropagation();
          close();
          return;
        }
        if (event.key === 'Tab') { close(); return; }
        const count = LANGUAGES.length;
        const next = { ArrowDown: (focused + 1) % count, ArrowUp: (focused + count - 1) % count, Home: 0, End: count - 1 }[event.key];
        if (next === undefined) return;
        event.preventDefault();
        setFocused(next);
      }}>
        {LANGUAGES.map(({ value, name }, index) => (
          <button key={value} type="button" role="menuitemradio" aria-checked={locale === value} lang={value}
            tabIndex={focused === index ? 0 : -1} ref={(button) => { items.current[index] = button; }}
            onClick={() => { setLocale(value); close(); }}>
            <span>{name}</span>
            {locale === value && <Icon name="check" size={15} />}
          </button>
        ))}
      </div>}
    </div>
  );
}
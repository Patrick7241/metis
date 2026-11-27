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
 * The app shell for the list/overview surfaces: a fixed left sidebar (brand,
 * primary nav, theme toggle and sign-out) beside the scrolling page. The
 * builder and login render outside this frame - they own the whole viewport.
 * Collapses to an icon rail (<=1100px) then a bottom bar (<=780px).
 */
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router';
import { useTheme } from './theme.js';
import { api, clearToken } from './api.js';
import { ensureUplift, useUplift } from './uplift-store.js';
import { Icon, type IconName } from './ui/Icon.js';
import { useI18n, type Message } from './i18n.js';
import { LanguageSwitch } from './ui/LanguageSwitch.js';

/** The brand mark: two mirrored strokes forming an M, brand blue + cyan. */
function MetisMark() {
  return (
    <svg className="brand-mark" viewBox="0 0 100 100" fill="none" aria-hidden="true">
      <defs>
        <linearGradient id="mRoyal" x1="10" y1="8" x2="88" y2="92" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#2f55c0" />
          <stop offset="1" stopColor="#4d76b8" />
        </linearGradient>
        <linearGradient id="mCyan" x1="90" y1="8" x2="12" y2="92" gradientUnits="userSpaceOnUse">
          <stop offset="0" stopColor="#57c8f2" />
          <stop offset="1" stopColor="#9cdded" />
        </linearGradient>
      </defs>
      <polyline points="17,92 15,13 85,89" stroke="url(#mRoyal)" strokeWidth="15" strokeLinejoin="miter" strokeMiterlimit="4" />
      <polyline points="83,92 85,13 15,89" stroke="url(#mCyan)" strokeWidth="15" strokeLinejoin="miter" strokeMiterlimit="4" />
      <line x1="36" y1="36" x2="64" y2="66" stroke="url(#mRoyal)" strokeWidth="15" />
    </svg>
  );
}

type NavItem = { to: string; label: Message; icon: IconName; secondary?: boolean };
const OVERVIEW: NavItem = { to: '/', label: 'Overview', icon: 'grid' };
const WORKFLOWS: NavItem = { to: '/workflows', label: 'Workflows', icon: 'workflow' };
const CONNECTORS: NavItem = { to: '/connectors', label: 'Connectors', icon: 'plug', secondary: true };
const RUNS: NavItem = { to: '/operate', label: 'Operate', icon: 'play' };
const REVIEWS: NavItem = { to: '/reviews', label: 'Reviews', icon: 'stamp' };
const ACTIVITY: NavItem = { to: '/activity', label: 'Activity', icon: 'list', secondary: true };
const ACCOUNT: NavItem = { to: '/account', label: 'Account', icon: 'cloud', secondary: true };

function NavEntry({ item, onClick }: { item: NavItem; onClick?: () => void }) {
  const { t } = useI18n();
  const { pathname } = useLocation();
  // Persist the operation location for both runtime detail route families.
  const detail = item.to === '/operate' && pathname.startsWith('/executions/');
  return (
    <NavLink to={item.to} end={item.to === '/'} aria-label={t(item.label)} title={t(item.label)} onClick={onClick}
      className={({ isActive }) => `nav-item${isActive || detail ? ' on' : ''}${item.secondary ? ' nav-secondary' : ''}`}
    ><Icon name={item.icon} size={18} /><span>{t(item.label)}</span></NavLink>
  );
}

function NavGroup({ title, children, secondary }: { title: string; children: ReactNode; secondary?: boolean }) {
  return <div className={`nav-group${secondary ? ' nav-secondary' : ''}`} role="group" aria-label={title}>
    <p className="nav-group-title" aria-hidden="true">{title}</p>{children}
  </div>;
}

function Preferences({ signOut }: { signOut(): void }) {
  const { t } = useI18n();
  const { theme, toggle } = useTheme();
  return <div className="side-foot">
    <LanguageSwitch />
    <button type="button" className="nav-item" onClick={toggle} aria-label={t('Switch theme')} title={t('Switch theme')}>
      <Icon name={theme === 'light' ? 'moon' : 'sun'} size={18} />
      <span>{t(theme === 'light' ? 'Dark theme' : 'Light theme')}</span>
    </button>
    <button type="button" className="nav-item" onClick={signOut} aria-label={t('Sign out')} title={t('Sign out')}>
      <Icon name="logout" size={18} /><span>{t('Sign out')}</span>
    </button>
  </div>;
}

export function Shell({ children }: { children: ReactNode }) {
  const { t } = useI18n();
  const navigate = useNavigate();
  const location = useLocation();
  const [more, setMore] = useState(false);
  const moreButton = useRef<HTMLButtonElement>(null);
  // "Account" exists only when this instance has a cloud: the kill switch
  // ('disabled') removes the nav entry along with every other affordance.
  const cloud = useUplift((state) => state.cloud);
  useEffect(ensureUplift, []);
  const moreActive = [CONNECTORS.to, ACTIVITY.to, ACCOUNT.to].some((path) => location.pathname.startsWith(path));
  useEffect(() => setMore(false), [location.pathname]);
  const signOut = () => {
    // Ask the server to revoke BEFORE dropping the token, or the request goes
    // out with no bearer and the session stays alive on the server while this
    // browser thinks it is signed out. Not awaited: a dead or slow server must
    // not trap someone in a session they have asked to leave.
    api.logout().catch(() => undefined);
    clearToken();
    navigate('/login', { replace: true, state: { signedOut: true } });
  };
  return (
    <div className="app">
      <nav className="sidebar" aria-label={t('Primary')}>
        <NavLink to="/" className="brand" aria-label={t('Metis home')}>
          <MetisMark />
          <span className="brand-name">
            met<em>is</em>
          </span>
        </NavLink>
        <div className="side-nav">
          <NavGroup title={t('Workspace')}><NavEntry item={OVERVIEW} /></NavGroup>
          <NavGroup title={t('Build')}><NavEntry item={WORKFLOWS} /><NavEntry item={CONNECTORS} /></NavGroup>
          <NavGroup title={t('Operations')}><NavEntry item={RUNS} /><NavEntry item={REVIEWS} /></NavGroup>
          <NavGroup title={t('Administration')} secondary>
            <NavEntry item={ACTIVITY} />{cloud !== 'disabled' && <NavEntry item={ACCOUNT} />}
          </NavGroup>
        </div>
        <div className="side-desktop-preferences"><Preferences signOut={signOut} /></div>
        <div className="side-mobile-more" onKeyDown={(event) => {
          if (more && event.key === 'Escape') { setMore(false); moreButton.current?.focus(); }
        }}>
          <button type="button" ref={moreButton} className={`nav-item${moreActive ? ' on' : ''}`}
            aria-expanded={more} aria-controls="mobile-navigation" onClick={() => setMore((open) => !open)}
          ><Icon name="more" size={18} /><span>{t('More')}</span></button>
          <div id="mobile-navigation" className="mobile-navigation" hidden={!more}>
            <NavEntry item={CONNECTORS} onClick={() => setMore(false)} />
            <NavEntry item={ACTIVITY} onClick={() => setMore(false)} />
            {cloud !== 'disabled' && <NavEntry item={ACCOUNT} onClick={() => setMore(false)} />}
            <Preferences signOut={signOut} />
          </div>
        </div>
      </nav>
      {children}
    </div>
  );
}

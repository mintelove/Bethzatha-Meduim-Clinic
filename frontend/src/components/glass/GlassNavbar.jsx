import { useEffect, useRef, useState } from 'react';
import { Bell, Menu, LogOut, Sun, Moon, Languages, User, Search, Clock, Settings } from 'lucide-react';
import GlassButton from './GlassButton';
import GlassDropdown from './GlassDropdown';
import { BetezataLogo } from '../common/BetezataLogo';

export default function GlassNavbar({
  clinicName = 'Bethzatha Medium Clinic',
  departmentLabel = '',
  user,
  roleLabel,
  theme,
  language,
  onToggleTheme,
  onChangeLanguage,
  onOpenMobileMenu,
  onLogout,
  onOpenAccount = null,
  notificationCount = 0,
  bellRinging = false,
  notificationsOpen = false,
  onCloseNotifications = null,
  notificationDropdown = null,
  onToggleNotifications,
  onGlobalSearch = null,
  globalSearchSlot = null,
  labels = {},
}) {
  const [searchText, setSearchText] = useState('');
  const bellWrapRef = useRef(null);
  const [clockText, setClockText] = useState(() =>
    new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })
  );

  useEffect(() => {
    if (!notificationsOpen || !onCloseNotifications) return undefined;
    const handleDocClick = (e) => {
      if (bellWrapRef.current && !bellWrapRef.current.contains(e.target)) {
        onCloseNotifications();
      }
    };
    document.addEventListener('mousedown', handleDocClick);
    return () => document.removeEventListener('mousedown', handleDocClick);
  }, [notificationsOpen, onCloseNotifications]);

  useEffect(() => {
    const timer = window.setInterval(() => {
      setClockText(new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));
    }, 60000);
    return () => window.clearInterval(timer);
  }, []);

  const handleSearchSubmit = (e) => {
    e.preventDefault();
    if (onGlobalSearch && searchText.trim()) {
      onGlobalSearch(searchText.trim());
    }
  };

  return (
    <header className="glass-panel--high glass-navbar">
      <div className="glass-navbar__left">
        <GlassButton
          variant="ghost"
          size="sm"
          className="mobile-menu-btn"
          onClick={onOpenMobileMenu}
          aria-label={labels.openMenu || 'Open menu'}
        >
          <Menu size={20} />
        </GlassButton>
        <div style={{ display: 'flex', alignItems: 'center', gap: '0.5rem', flexWrap: 'nowrap', minWidth: 0 }}>
          <BetezataLogo
            variant="icon"
            size="navbar"
            animated
            alt={clinicName}
          />
          <span style={{ fontSize: '0.94rem', fontWeight: 850, letterSpacing: '-0.01em', whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' }}>
            {clinicName}
          </span>
          {departmentLabel && (
            <span
              className="glass-sidebar__badge hide-xs"
              style={{
                color: 'var(--accent-primary)',
                borderColor: 'var(--glass-border-strong)',
                background: 'var(--accent-soft)',
                whiteSpace: 'nowrap',
                flexShrink: 0,
              }}
            >
              {departmentLabel}
            </span>
          )}
        </div>
      </div>

      <div className="glass-navbar__right">
        {globalSearchSlot ||
          (onGlobalSearch && (
            <form className="navbar-search-form" onSubmit={handleSearchSubmit} role="search">
              <Search size={14} className="navbar-search-form__icon" />
              <input
                type="search"
                placeholder={labels.globalSearchPlaceholder || 'Global clinic search...'}
                value={searchText}
                onChange={(e) => setSearchText(e.target.value)}
                aria-label="Global search"
              />
            </form>
          ))}

        <span className="navbar-clock-pill" title="Clinic local time">
          <Clock size={13} style={{ color: 'var(--accent-primary)' }} />
          <span className="tabular-nums">{clockText}</span>
        </span>

        <GlassDropdown
          trigger={
            <GlassButton
              variant="secondary"
              size="sm"
              aria-label={labels.language || 'Language'}
              leftIcon={<Languages size={16} />}
            >
              {language === 'am' ? 'አማርኛ' : 'EN'}
            </GlassButton>
          }
          items={[
            {
              key: 'en',
              label: 'English (EN)',
              onClick: () => onChangeLanguage('en'),
            },
            {
              key: 'am',
              label: 'አማርኛ (AM)',
              onClick: () => onChangeLanguage('am'),
            },
          ]}
        />

        <GlassButton
          variant="secondary"
          size="sm"
          onClick={onToggleTheme}
          aria-label={labels.theme || 'Toggle theme'}
          leftIcon={theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
        >
          <span className="hide-xs">{theme === 'dark' ? labels.light || 'Light' : labels.dark || 'Dark'}</span>
        </GlassButton>

        <div className="glass-bell-wrap" ref={bellWrapRef}>
          <GlassButton
            variant="secondary"
            size="sm"
            onClick={onToggleNotifications}
            aria-label={labels.notifications || 'Notifications'}
            aria-expanded={notificationsOpen}
            leftIcon={
              <Bell
                size={16}
                className={bellRinging || notificationCount > 0 ? 'glass-bell-icon--ringing' : ''}
              />
            }
          >
            <span className={notificationCount > 0 ? 'glass-bell-badge--glow tabular-nums' : 'tabular-nums'}>
              {notificationCount}
            </span>
          </GlassButton>

          {notificationsOpen && notificationDropdown && (
            <div className="glass-surface-elevated glass-notif-dropdown" role="dialog" aria-label="Notifications panel">
              {notificationDropdown}
            </div>
          )}
        </div>

        <GlassDropdown
          trigger={
            <GlassButton
              variant="secondary"
              size="sm"
              leftIcon={<User size={16} />}
            >
              <span>{user?.displayName || user?.username}</span>
            </GlassButton>
          }
          items={[
            {
              key: 'role',
              label: `${user?.username || ''} (${roleLabel})`,
              onClick: () => {},
            },
            ...(onOpenAccount
              ? [
                  {
                    key: 'account',
                    label: labels.accountSettings || 'Account Settings',
                    icon: <Settings size={15} />,
                    onClick: onOpenAccount,
                  },
                ]
              : []),
            {
              key: 'logout',
              label: labels.logout || 'Sign Out',
              icon: <LogOut size={15} />,
              onClick: onLogout,
            },
          ]}
        />
      </div>
    </header>
  );
}

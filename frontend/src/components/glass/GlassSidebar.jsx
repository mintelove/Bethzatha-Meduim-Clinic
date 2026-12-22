import { useEffect, useRef, useState } from 'react';
import { NavLink, useLocation, useNavigate } from 'react-router-dom';
import {
  X,
  ChevronDown,
  ChevronRight,
  PanelLeftOpen,
  PanelLeftClose,
  PinOff,
  Sun,
  Moon,
  Languages,
  LogOut,
} from 'lucide-react';
import { BetezataLogo } from '../common/BetezataLogo';
import { LivingHeartbeat } from '../common/LivingHeartbeat';

const PIN_STORAGE_KEY = 'bmc_sidebar_pinned';

const checkDesktopHoverCapable = () => {
  if (typeof window === 'undefined') return true;
  if (window.innerWidth <= 1024) return false;
  if (typeof window.matchMedia === 'function') {
    const coarse = window.matchMedia('(hover: none) and (pointer: coarse)');
    if (coarse && coarse.matches) return false;
  }
  return true;
};

export default function GlassSidebar({
  clinicName = 'Bethzatha Medium Clinic',
  departmentLabel = '',
  navItems = [],
  mobileOpen = false,
  onCloseMobile = () => {},
  footer = null,
  user = null,
  roleLabel = '',
  theme = 'dark',
  language = 'en',
  onToggleTheme = null,
  onChangeLanguage = null,
  onLogout = null,
}) {
  const location = useLocation();
  const navigate = useNavigate();
  const leaveTimerRef = useRef(null);
  const suppressHoverRef = useRef(false);
  const asideRef = useRef(null);

  const [pinned, setPinned] = useState(() => {
    try {
      return window.localStorage?.getItem(PIN_STORAGE_KEY) === 'true';
    } catch {
      return false;
    }
  });
  const [hoverExpanded, setHoverExpanded] = useState(false);
  const [touchExpanded, setTouchExpanded] = useState(false);
  const [openSubmenus, setOpenSubmenus] = useState(() => ({}));

  useEffect(() => {
    const matchingKeys = [];
    for (const item of navItems) {
      if (item.children?.some((c) => location.pathname === c.to || location.pathname.startsWith(`${c.to}/`))) {
        matchingKeys.push(item.to);
      }
    }
    if (matchingKeys.length > 0) {
      setOpenSubmenus((prev) => {
        if (matchingKeys.every((k) => prev[k])) return prev;
        const next = { ...prev };
        for (const k of matchingKeys) next[k] = true;
        return next;
      });
    }
  }, [location.pathname, navItems]);

  useEffect(
    () => () => {
      if (leaveTimerRef.current) window.clearTimeout(leaveTimerRef.current);
    },
    []
  );

  useEffect(() => {
    if (!mobileOpen) return undefined;
    const handleKeyDown = (e) => {
      if (e.key === 'Escape') onCloseMobile();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [mobileOpen, onCloseMobile]);

  const isExpanded = Boolean(mobileOpen || pinned || hoverExpanded || touchExpanded);

  const togglePin = (e) => {
    e?.stopPropagation?.();
    if (leaveTimerRef.current) {
      window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }

    // If currently expanded (via pin, hover, or touch), always collapse immediately
    // even if the cursor is hovering over the toggle button inside the sidebar.
    const shouldCollapse = pinned || hoverExpanded || touchExpanded;
    if (shouldCollapse) {
      suppressHoverRef.current = true;
      setPinned(false);
      setHoverExpanded(false);
      setTouchExpanded(false);
      try {
        window.localStorage?.setItem(PIN_STORAGE_KEY, 'false');
      } catch {
        // Ignore storage errors
      }
    } else {
      suppressHoverRef.current = false;
      setPinned(true);
      setHoverExpanded(false);
      try {
        window.localStorage?.setItem(PIN_STORAGE_KEY, 'true');
      } catch {
        // Ignore storage errors
      }
    }
  };

  const handleToggleTouch = (e) => {
    e?.stopPropagation?.();
    const shouldCollapse = touchExpanded || pinned || hoverExpanded;
    if (shouldCollapse) {
      suppressHoverRef.current = true;
      setTouchExpanded(false);
      setPinned(false);
      setHoverExpanded(false);
      try {
        window.localStorage?.setItem(PIN_STORAGE_KEY, 'false');
      } catch {
        // Ignore storage errors
      }
    } else {
      suppressHoverRef.current = false;
      setTouchExpanded(true);
    }
  };

  const handleMouseEnter = () => {
    if (!checkDesktopHoverCapable()) return;
    if (leaveTimerRef.current) {
      window.clearTimeout(leaveTimerRef.current);
      leaveTimerRef.current = null;
    }
    if (suppressHoverRef.current) return;
    setHoverExpanded(true);
  };

  const handleMouseLeave = () => {
    if (!checkDesktopHoverCapable()) return;
    suppressHoverRef.current = false;
    if (leaveTimerRef.current) window.clearTimeout(leaveTimerRef.current);
    leaveTimerRef.current = window.setTimeout(() => {
      setHoverExpanded(false);
    }, 140);
  };

  const handleToggleSubmenu = (item) => {
    setOpenSubmenus((prev) => ({ ...prev, [item.to]: !prev[item.to] }));
    if (!item.toggleOnly && item.to && location.pathname !== item.to) {
      navigate(item.to);
    }
  };

  const userName = user?.displayName || user?.username || '';
  const userInitial = (userName.charAt(0) || 'B').toUpperCase();

  let lastGroup = null;

  return (
    <>
      <div
        className={`sidebar-overlay ${mobileOpen ? 'sidebar-overlay--open' : ''}`}
        onClick={onCloseMobile}
        aria-hidden="true"
      />
      <aside
        ref={asideRef}
        aria-label="Primary clinic navigation"
        onMouseEnter={handleMouseEnter}
        onMouseLeave={handleMouseLeave}
        className={`glass-surface-elevated glass-sidebar ${
          mobileOpen ? 'glass-sidebar--open' : ''
        } ${isExpanded ? 'glass-sidebar--expanded' : 'glass-sidebar--collapsed'}`}
      >
        <div className="glass-sidebar__brand">
          <BetezataLogo
            variant="icon"
            size="sm"
            animated
            alt={clinicName}
          />
          <div className="glass-sidebar__brand-text" style={{ minWidth: 0, flex: 1 }}>
            <div style={{ fontWeight: 850, fontSize: '0.92rem', lineHeight: 1.2 }}>
              {clinicName}
            </div>
            <div style={{ fontSize: '0.72rem', color: 'var(--accent-primary)', fontWeight: 700, marginTop: '0.1rem' }}>
              {departmentLabel}
            </div>
            <div style={{ marginTop: '0.2rem' }}>
              <LivingHeartbeat size="mini" />
            </div>
          </div>

          {!mobileOpen && (
            <>
              <button
                type="button"
                className={`glass-sidebar__pin-btn ${pinned || isExpanded ? 'glass-sidebar__pin-btn--active' : ''}`}
                onClick={togglePin}
                aria-expanded={isExpanded}
                aria-label={isExpanded ? 'Unpin sidebar' : 'Pin sidebar open'}
                title={isExpanded ? 'Collapse sidebar' : 'Expand & pin sidebar open'}
                data-testid="sidebar-toggle-btn"
              >
                {pinned ? <PinOff size={14} /> : isExpanded ? <PanelLeftClose size={14} /> : <PanelLeftOpen size={14} />}
              </button>

              <button
                type="button"
                className="sidebar-collapse-btn sidebar-touch-toggle"
                onClick={handleToggleTouch}
                aria-expanded={isExpanded}
                aria-label={isExpanded ? 'Collapse sidebar' : 'Expand sidebar'}
                title={isExpanded ? 'Collapse sidebar' : 'Expand sidebar'}
              >
                {isExpanded ? <PanelLeftClose size={15} /> : <PanelLeftOpen size={15} />}
              </button>
            </>
          )}

          {mobileOpen && (
            <button
              type="button"
              className="glass-btn glass-btn--ghost glass-btn--sm mobile-menu-btn"
              onClick={onCloseMobile}
              aria-label="Close navigation"
            >
              <X size={18} />
            </button>
          )}
        </div>

        {userName && (
          <div className="glass-sidebar__user-card">
            <div className="glass-sidebar__avatar" title={userName}>
              {userInitial}
            </div>
            <div className="glass-sidebar__user-meta" style={{ minWidth: 0, flex: 1 }}>
              <div
                style={{
                  fontWeight: 700,
                  fontSize: '0.84rem',
                  color: 'var(--text-primary)',
                  whiteSpace: 'nowrap',
                  overflow: 'hidden',
                  textOverflow: 'ellipsis',
                }}
              >
                {userName}
              </div>
              {roleLabel && (
                <div
                  style={{
                    fontSize: '0.68rem',
                    fontWeight: 700,
                    color: 'var(--accent-primary)',
                    textTransform: 'uppercase',
                    letterSpacing: '0.04em',
                  }}
                >
                  {roleLabel}
                </div>
              )}
            </div>
          </div>
        )}

        <nav className="glass-sidebar__nav" aria-label="Department navigation">
          {navItems.map((item) => {
            const Icon = item.icon;
            const hasChildren = Array.isArray(item.children) && item.children.length > 0;
            const showGroupHeader = item.group && item.group !== lastGroup;
            if (item.group) lastGroup = item.group;

            if (hasChildren) {
              const parentActive =
                location.pathname === item.to ||
                item.children.some(
                  (c) => location.pathname === c.to || location.pathname.startsWith(`${c.to}/`)
                );
              const subOpen = Boolean(openSubmenus[item.to] ?? parentActive);

              return (
                <div key={item.to} style={{ display: 'flex', flexDirection: 'column' }}>
                  {showGroupHeader && <div className="glass-sidebar__group">{item.group}</div>}
                  <button
                    type="button"
                    title={item.label}
                    data-tooltip={item.label}
                    aria-expanded={subOpen}
                    onClick={() => handleToggleSubmenu(item)}
                    className={`glass-sidebar__link ${parentActive ? 'glass-sidebar__link--active' : ''}`}
                  >
                    <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.7rem', minWidth: 0 }}>
                      {Icon && <Icon size={18} style={{ flexShrink: 0 }} />}
                      <span className="glass-sidebar__link-text">{item.label}</span>
                    </span>
                    <span className="glass-sidebar__chevron" style={{ display: 'inline-flex', opacity: 0.78 }}>
                      {subOpen ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    </span>
                    {parentActive && <span className="glass-sidebar__active-bar" aria-hidden="true" />}
                  </button>

                  {subOpen && (
                    <div className="glass-sidebar__submenu">
                      {item.children.map((sub) => {
                        const SubIcon = sub.icon;
                        return (
                          <NavLink
                            key={sub.to}
                            to={sub.to}
                            end={sub.end}
                            onClick={onCloseMobile}
                            className={({ isActive }) =>
                              `glass-sidebar__sublink ${isActive ? 'glass-sidebar__sublink--active' : ''}`
                            }
                          >
                            {SubIcon && <SubIcon size={14} style={{ flexShrink: 0 }} />}
                            <span>{sub.label}</span>
                          </NavLink>
                        );
                      })}
                    </div>
                  )}
                </div>
              );
            }

            return (
              <div key={item.to}>
                {showGroupHeader && <div className="glass-sidebar__group">{item.group}</div>}
                <NavLink
                  to={item.to}
                  end={item.end}
                  title={item.label}
                  data-tooltip={item.label}
                  onClick={onCloseMobile}
                  className={({ isActive }) =>
                    `glass-sidebar__link ${isActive ? 'glass-sidebar__link--active' : ''}`
                  }
                >
                  {({ isActive }) => (
                    <>
                      <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.7rem', minWidth: 0 }}>
                        {Icon && <Icon size={18} style={{ flexShrink: 0 }} />}
                        <span className="glass-sidebar__link-text">{item.label}</span>
                      </span>
                      {item.badge && <span className="glass-sidebar__badge">{item.badge}</span>}
                      {isActive && <span className="glass-sidebar__active-bar" aria-hidden="true" />}
                    </>
                  )}
                </NavLink>
              </div>
            );
          })}
        </nav>

        {(onToggleTheme || onChangeLanguage || onLogout) ? (
          <div className="glass-sidebar__footer-expanded">
            <div className="glass-sidebar__footer-utils">
              {onToggleTheme && (
                <button
                  type="button"
                  className="glass-btn glass-btn--secondary glass-btn--sm"
                  style={{ flex: 1 }}
                  onClick={onToggleTheme}
                  title="Toggle Light / Dark theme"
                >
                  {theme === 'dark' ? <Sun size={14} /> : <Moon size={14} />}
                  <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
                </button>
              )}
              {onChangeLanguage && (
                <button
                  type="button"
                  className="glass-btn glass-btn--secondary glass-btn--sm"
                  style={{ flex: 1 }}
                  onClick={() => onChangeLanguage(language === 'en' ? 'am' : 'en')}
                  title="Switch English / Amharic"
                >
                  <Languages size={14} />
                  <span>{language === 'en' ? 'አማርኛ' : 'EN'}</span>
                </button>
              )}
            </div>
            {onLogout && (
              <button
                type="button"
                className="glass-btn glass-btn--danger glass-btn--sm glass-btn--full"
                onClick={onLogout}
              >
                <LogOut size={14} />
                <span>Sign Out</span>
              </button>
            )}
          </div>
        ) : (
          footer && <div className="glass-sidebar__footer-expanded">{footer}</div>
        )}
      </aside>
    </>
  );
}

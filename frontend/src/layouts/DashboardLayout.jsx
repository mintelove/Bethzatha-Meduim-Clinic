import { useCallback, useEffect, useRef, useState } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { FlaskConical, Pill, Bell, AlertTriangle, CheckCircle2 } from 'lucide-react';
import {
  GlassSidebar,
  GlassNavbar,
  GlassNotification,
  GlassButton,
  PaymentSuccessToast,
} from '../components/glass';
import { useAuth } from '../context/AuthContext';
import { useTheme } from '../context/ThemeContext';
import { useSocket } from '../context/SocketContext';
import { useTransferSuccess } from '../context/TransferSuccessContext';
import { persistLanguage } from '../i18n';
import { labService } from '../services/lab.service';
import { advancedService } from '../services/advanced.service';
import GlobalPatientSearchBar from '../components/common/GlobalPatientSearchBar';

export function MainLayout({
  departmentLabel,
  navItems,
  children,
}) {
  const { t, i18n } = useTranslation();
  const navigate = useNavigate();
  const location = useLocation();
  const { user, logout } = useAuth();
  const workspace = (() => {
    const seg = (location.pathname || '').split('/')[1] || '';
    return ['admin', 'reception', 'opd', 'lab', 'developer'].includes(seg) ? seg : 'admin';
  })();
  const { theme, toggleTheme } = useTheme();
  const socketCtx = useSocket();
  const { showTransferSuccess } = useTransferSuccess();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    const handleResize = () => {
      if (window.innerWidth > 1024) {
        setMobileOpen(false);
      }
    };
    window.addEventListener('resize', handleResize);
    return () => window.removeEventListener('resize', handleResize);
  }, []);
  const [notificationsOpen, setNotificationsOpen] = useState(false);

  const roleSearchBase = {
    SYSTEM_ADMIN: '/admin/search',
    DEVELOPER: '/admin/search',
    RECEPTIONIST: '/reception/search',
    OPD_DOCTOR: '/opd/search',
    LABORATORY: '/lab/search',
  }[user?.role];

  const roleSearchPlaceholder = {
    RECEPTIONIST: 'Search patient (name, phone, ID) to reactivate or view...',
    OPD_DOCTOR: 'Search patient (name, phone, ID) to consult or view...',
    SYSTEM_ADMIN: 'Global patient search (name, phone, ID)...',
    DEVELOPER: 'Global patient search (name, phone, ID)...',
    LABORATORY: 'Search patient (name, phone, ID)...',
  }[user?.role] || 'Global patient search...';

  const handleGlobalSearch = (query) => {
    if (!roleSearchBase) return;
    navigate(`${roleSearchBase}?q=${encodeURIComponent(query)}`);
  };

  const [notifFilter, setNotifFilter] = useState('ALL');
  const [notifications, setNotifications] = useState([]);
  const [unreadCount, setUnreadCount] = useState(0);
  const [bellRinging, setBellRinging] = useState(false);
  const [paymentToasts, setPaymentToasts] = useState([]);
  const seenPaymentEventsRef = useRef(new Map());
  const toastTimersRef = useRef(new Map());
  const locationPathRef = useRef(location.pathname);
  const mountedAtRef = useRef(Date.now());
  const ringTimerRef = useRef(null);

  useEffect(() => {
    locationPathRef.current = location.pathname;
  }, [location.pathname]);

  const dismissPaymentToast = useCallback((toastId) => {
    const timers = toastTimersRef.current.get(toastId);
    if (timers?.autoClose) window.clearTimeout(timers.autoClose);
    if (timers?.remove) window.clearTimeout(timers.remove);

    setPaymentToasts((prev) =>
      prev.map((item) => (item.id === toastId ? { ...item, isClosing: true } : item))
    );
    const removeTimer = window.setTimeout(() => {
      setPaymentToasts((prev) => prev.filter((item) => item.id !== toastId));
      toastTimersRef.current.delete(toastId);
    }, 240);
    toastTimersRef.current.set(toastId, { remove: removeTimer });
  }, []);

  const pushPaymentToast = useCallback(
    (toastPayload) => {
      const id = toastPayload.id;
      const durationMs = Math.max(2000, Number(toastPayload.durationMs) || 5200);
      setPaymentToasts((prev) => {
        if (prev.some((tItem) => tItem.dedupeKey === toastPayload.dedupeKey)) {
          return prev;
        }
        return [{ ...toastPayload, isClosing: false, durationMs }, ...prev].slice(0, 3);
      });
      const autoClose = window.setTimeout(() => {
        dismissPaymentToast(id);
      }, durationMs);
      toastTimersRef.current.set(id, { autoClose });
    },
    [dismissPaymentToast]
  );

  useEffect(
    () => () => {
      if (ringTimerRef.current) window.clearTimeout(ringTimerRef.current);
      toastTimersRef.current.forEach((timers) => {
        if (timers?.autoClose) window.clearTimeout(timers.autoClose);
        if (timers?.remove) window.clearTimeout(timers.remove);
      });
      toastTimersRef.current.clear();
    },
    []
  );

  const hasSeenPaymentEvent = useCallback((eventKey) => {
    if (!eventKey) return false;
    const now = Date.now();
    seenPaymentEventsRef.current.forEach((ts, k) => {
      if (now - ts > 600000) seenPaymentEventsRef.current.delete(k);
    });
    if (seenPaymentEventsRef.current.has(eventKey)) return true;
    try {
      const raw = window.sessionStorage.getItem('bz_seen_payment_toasts_v1');
      if (raw) {
        const parsed = JSON.parse(raw);
        if (parsed && parsed[eventKey] && now - parsed[eventKey] < 600000) {
          seenPaymentEventsRef.current.set(eventKey, parsed[eventKey]);
          return true;
        }
      }
    } catch {
      // ignore storage errors
    }
    return false;
  }, []);

  const markPaymentEventSeen = useCallback((eventKey) => {
    if (!eventKey) return;
    const now = Date.now();
    seenPaymentEventsRef.current.set(eventKey, now);
    try {
      const raw = window.sessionStorage.getItem('bz_seen_payment_toasts_v1');
      const parsed = raw ? JSON.parse(raw) : {};
      const next = {};
      Object.entries(parsed || {}).forEach(([k, ts]) => {
        if (now - ts < 600000) next[k] = ts;
      });
      next[eventKey] = now;
      window.sessionStorage.setItem('bz_seen_payment_toasts_v1', JSON.stringify(next));
    } catch {
      // ignore storage errors
    }
  }, []);

  const maybeShowPaymentToast = useCallback(
    (payload = {}) => {
      const status = String(payload.status || payload.paymentStatus || '').toUpperCase();
      const category = String(
        payload.invoiceCategory || payload.category || payload.serviceCategory || ''
      ).toUpperCase();
      if (status !== 'PAID') return false;
      if (!['LABORATORY', 'ULTRASOUND'].includes(category)) return false;

      const role = user?.role;
      const isLab = role === 'LABORATORY';
      const isAdmin = role === 'SYSTEM_ADMIN' || role === 'DEVELOPER';
      const currentPath = locationPathRef.current || '';
      const doctorRef = payload.orderedByDoctorId || payload.requestedBy || null;

      let authorized = false;
      if (category === 'LABORATORY') {
        const isAuthorizedOpd =
          role === 'OPD_DOCTOR' &&
          (!doctorRef ||
            String(doctorRef) === String(user?._id) ||
            (payload.assignedDoctorId && String(payload.assignedDoctorId) === String(user?._id)) ||
            payload.orderedByDoctorRole === 'SYSTEM_ADMIN' ||
            (payload.visitId && currentPath.includes(String(payload.visitId))));
        authorized = isLab || isAdmin || isAuthorizedOpd;
      } else if (category === 'ULTRASOUND') {
        const isRequestingDoctor =
          role === 'OPD_DOCTOR' &&
          (!doctorRef || String(doctorRef) === String(user?._id));
        authorized = isAdmin || isRequestingDoctor;
      }

      if (!authorized) return false;

      const eventKey = String(
        payload.eventId ||
          payload.paymentId ||
          (category === 'ULTRASOUND' && payload.ultrasoundRequestId
            ? `us:${payload.ultrasoundRequestId}`
            : payload.invoiceId || '')
      ).trim();

      if (eventKey && hasSeenPaymentEvent(eventKey)) {
        return false;
      }
      if (eventKey) {
        markPaymentEventSeen(eventKey);
      }

      setBellRinging(true);
      if (ringTimerRef.current) window.clearTimeout(ringTimerRef.current);
      ringTimerRef.current = window.setTimeout(() => setBellRinging(false), 3500);

      const now = Date.now();
      const targetRoute =
        category === 'ULTRASOUND'
          ? isAdmin
            ? `/opd/ultrasound${payload.patientId ? `?patientId=${payload.patientId}${payload.visitId ? `&visitId=${payload.visitId}` : ''}${payload.ultrasoundRequestId ? `&ultrasoundRequestId=${payload.ultrasoundRequestId}` : ''}` : ''}`
            : payload.visitId
              ? `/opd/consultation/${payload.visitId}?tab=investigations`
              : ''
          : isLab
            ? payload.labRequestId
              ? `/lab/requests/${payload.labRequestId}${payload.patientId ? `?patientId=${payload.patientId}${payload.visitId ? `&visitId=${payload.visitId}` : ''}` : ''}`
              : '/lab/requests'
            : payload.visitId
              ? `/opd/consultation/${payload.visitId}?tab=investigations`
              : isAdmin && payload.labRequestId
                ? `/lab/requests/${payload.labRequestId}`
                : '';

      const serviceNames =
        Array.isArray(payload.investigationNames) && payload.investigationNames.length > 0
          ? payload.investigationNames
          : payload.examinationType
            ? [payload.examinationType]
            : [];

      pushPaymentToast({
        id: `pay-toast:${eventKey || now}:${now}`,
        dedupeKey: eventKey || `${payload.patientId || ''}:${payload.labRequestId || payload.ultrasoundRequestId || ''}:${now}`,
        paymentId: payload.paymentId || '',
        invoiceCategory: category,
        patientName: payload.patientName || 'Patient',
        patientCode: payload.patientCode || '',
        investigationNames: serviceNames,
        departmentTypes: Array.isArray(payload.departmentTypes)
          ? payload.departmentTypes
          : [],
        amountPaid: Number(
          payload.amountPaid || payload.feeAmount || payload.totalPaid || payload.totalAmount || 0
        ),
        currency: payload.currency || 'ETB',
        paymentStatus: 'PAID',
        targetRoute,
        actionLabel:
          category === 'ULTRASOUND'
            ? isAdmin
              ? 'Open Ultrasound Queue'
              : 'Open Consultation'
            : isLab
              ? 'Open Request'
              : 'Open Consultation',
        durationMs: 5500,
      });
      return true;
    },
    [user?.role, user?._id, hasSeenPaymentEvent, markPaymentEventSeen, pushPaymentToast]
  );

  const loadNotifications = useCallback(async () => {
    if (!user?._id) return;
    try {
      const data = await labService.listNotifications();
      const list = data.notifications || [];
      setNotifications(list);
      setUnreadCount(data.unreadCount || 0);

      // Reliable fallback sync: trigger top-right popup for freshly arrived unread PAYMENT notifications
      // created after this layout mounted (deduplicated against Socket.IO via eventId/paymentId).
      for (const n of list) {
        if (n.type !== 'PAYMENT' || n.isRead) continue;
        const createdTs = n.createdAt ? new Date(n.createdAt).getTime() : 0;
        if (createdTs < mountedAtRef.current - 5000) continue;
        const meta = n.metadata;
        if (meta && String(meta.paymentStatus || meta.status || '').toUpperCase() === 'PAID') {
          maybeShowPaymentToast(meta);
        }
      }
    } catch {
      // Ignore in test environments without live API
    }
  }, [user?._id, maybeShowPaymentToast]);

  useEffect(() => {
    loadNotifications();
  }, [loadNotifications]);

  // Fallback polling when Socket.IO is temporarily disconnected (paused when tab is hidden)
  useEffect(() => {
    if (!user?._id || socketCtx?.connected) return undefined;
    const timer = window.setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      loadNotifications();
    }, 20000);
    return () => window.clearInterval(timer);
  }, [user?._id, socketCtx?.connected, loadNotifications]);

  // Immediate re-sync after Socket.IO reconnect
  useEffect(() => {
    if ((socketCtx?.reconnectCount || 0) > 0) {
      loadNotifications();
    }
  }, [socketCtx?.reconnectCount, loadNotifications]);

  useEffect(() => {
    const socket = socketCtx?.socket;
    if (!socket) return undefined;
    const triggerRingAndRefresh = () => {
      setBellRinging(true);
      if (ringTimerRef.current) window.clearTimeout(ringTimerRef.current);
      ringTimerRef.current = window.setTimeout(() => setBellRinging(false), 3500);
      loadNotifications();
    };
    const handleUltrasoundPaid = (payload = {}) => {
      loadNotifications();
      maybeShowPaymentToast({
        ...payload,
        invoiceCategory: 'ULTRASOUND',
        status: 'PAID',
        paymentStatus: 'PAID',
        amountPaid: Number(payload.feeAmount || payload.amountPaid || 500),
        investigationNames: payload.examinationType ? [payload.examinationType] : ['Ultrasound Examination'],
      });
    };
    const handleUltrasoundReportReady = (payload = {}) => {
      triggerRingAndRefresh();
      if (user?.role === 'OPD_DOCTOR' || user?.role === 'SYSTEM_ADMIN' || user?.role === 'DEVELOPER') {
        showTransferSuccess({
          title: 'ULTRASOUND REPORT READY FOR REVIEW!',
          description: `${payload.patientName || 'Patient'} · ${payload.examinationType || 'Ultrasound'} (${payload.reportNumber || 'Finalized'}) is ready in consultation.`,
          meta: [
            ...(payload.reportNumber ? [{ label: 'Report', value: payload.reportNumber }] : []),
            ...(payload.visitNumber ? [{ label: 'Visit', value: payload.visitNumber }] : []),
          ],
          durationMs: 3800,
          dedupeKey: `socket-us-ready:${payload.reportId || payload.visitId || Date.now()}`,
        });
      }
    };
    const handlePaymentConfirmed = (payload = {}) => {
      loadNotifications();
      maybeShowPaymentToast(payload);
    };
    const refresh = () => loadNotifications();
    socket.on('lab:result_ready', triggerRingAndRefresh);
    socket.on('notification:new', triggerRingAndRefresh);
    socket.on('ultrasound:paid', handleUltrasoundPaid);
    socket.on('ultrasound:report_ready', handleUltrasoundReportReady);
    socket.on('queue:updated', refresh);
    socket.on('payment:confirmed', handlePaymentConfirmed);
    socket.on('stock:updated', refresh);
    return () => {
      socket.off('lab:result_ready', triggerRingAndRefresh);
      socket.off('notification:new', triggerRingAndRefresh);
      socket.off('ultrasound:paid', handleUltrasoundPaid);
      socket.off('ultrasound:report_ready', handleUltrasoundReportReady);
      socket.off('queue:updated', refresh);
      socket.off('payment:confirmed', handlePaymentConfirmed);
      socket.off('stock:updated', refresh);
    };
  }, [socketCtx?.socket, loadNotifications, user?.role, user?._id, showTransferSuccess, maybeShowPaymentToast]);

  const handleLogout = async () => {
    await logout();
    navigate('/login', { replace: true });
  };

  const handleMarkAllRead = async () => {
    try {
      await labService.markAllNotificationsRead();
      loadNotifications();
    } catch {
      // Ignore
    }
  };

  const handleOpenNotification = async (n) => {
    try {
      if (!n.isRead) await advancedService.markNotificationRead(n._id);
      loadNotifications();
    } catch {
      // Ignore
    }
    if (n.targetRoute) {
      setNotificationsOpen(false);
      navigate(n.targetRoute);
    }
  };

  const visibleNotifications =
    notifFilter === 'UNREAD'
      ? notifications.filter((n) => !n.isRead)
      : notifications;

  const getNotifVisual = (n) => {
    const isUrgent = !n.isRead && (n.severity === 'WARNING' || n.severity === 'CRITICAL');
    if (isUrgent) {
      return { cls: 'glass-notif-item--urgent', Icon: AlertTriangle, color: 'var(--status-warning)', state: 'URGENT' };
    }
    if (String(n.type || '').includes('LAB') || String(n.sourceDepartment || '').includes('LAB')) {
      return {
        cls: n.isRead ? 'glass-notif-item--read' : 'glass-notif-item--lab',
        Icon: FlaskConical,
        color: 'var(--accent-violet)',
        state: n.isRead ? 'READ' : n.type === 'LAB_READY' ? 'COMPLETED' : 'LAB',
      };
    }
    if (String(n.type || '').includes('PRESCRIPTION') || String(n.type || '').includes('STOCK')) {
      return {
        cls: n.isRead ? 'glass-notif-item--read' : 'glass-notif-item--rx',
        Icon: Pill,
        color: 'var(--accent-emerald)',
        state: n.isRead ? 'READ' : 'PHARMACY',
      };
    }
    return {
      cls: n.isRead ? 'glass-notif-item--read' : 'glass-notif-item--unread',
      Icon: n.isRead ? CheckCircle2 : Bell,
      color: 'var(--accent-primary)',
      state: n.isRead ? 'READ' : 'NEW',
    };
  };

  return (
    <div className={`app-shell app-shell--${workspace}`} data-workspace={workspace}>
      <GlassSidebar
        clinicName={t('app.clinicName')}
        departmentLabel={departmentLabel}
        navItems={navItems}
        mobileOpen={mobileOpen}
        onCloseMobile={() => setMobileOpen(false)}
        user={user}
        roleLabel={t(`roles.${user?.role}`)}
        theme={theme}
        language={i18n.language}
        onToggleTheme={toggleTheme}
        onChangeLanguage={persistLanguage}
        onLogout={handleLogout}
      />

      <div className="app-shell__main">
        <GlassNavbar
          clinicName={t('app.clinicName')}
          departmentLabel={departmentLabel}
          user={user}
          roleLabel={t(`roles.${user?.role}`)}
          theme={theme}
          language={i18n.language}
          onToggleTheme={toggleTheme}
          onChangeLanguage={persistLanguage}
          onOpenMobileMenu={() => setMobileOpen((prev) => !prev)}
          onLogout={handleLogout}
          onOpenAccount={() => navigate('/account')}
          notificationCount={unreadCount}
          bellRinging={bellRinging}
          notificationsOpen={notificationsOpen}
          onCloseNotifications={() => setNotificationsOpen(false)}
          onToggleNotifications={() => setNotificationsOpen((prev) => !prev)}
          notificationDropdown={
            <div style={{ display: 'flex', flexDirection: 'column', gap: '0.6rem' }}>
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.45rem', flexWrap: 'wrap' }}>
                <strong style={{ fontSize: '0.92rem' }}>{t('common.notifications')}</strong>
                <div style={{ display: 'flex', gap: '0.35rem', flexWrap: 'wrap' }}>
                  <GlassButton size="sm" variant={notifFilter === 'ALL' ? 'primary' : 'ghost'} onClick={() => setNotifFilter('ALL')}>
                    {t('common.all')} ({notifications.length})
                  </GlassButton>
                  <GlassButton size="sm" variant={notifFilter === 'UNREAD' ? 'primary' : 'ghost'} onClick={() => setNotifFilter('UNREAD')}>
                    Unread ({unreadCount})
                  </GlassButton>
                  {unreadCount > 0 && (
                    <GlassButton size="sm" variant="secondary" onClick={handleMarkAllRead}>
                      Mark all read
                    </GlassButton>
                  )}
                </div>
              </div>

              {visibleNotifications.length === 0 ? (
                <GlassNotification type="info" message={t('common.noNotifications')} />
              ) : (
                visibleNotifications.map((n) => {
                  const vis = getNotifVisual(n);
                  const NotifIcon = vis.Icon;
                  return (
                    <div
                      key={n._id}
                      role="button"
                      tabIndex={0}
                      className={`glass-notif-item ${vis.cls}`}
                      onClick={() => handleOpenNotification(n)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleOpenNotification(n);
                        }
                      }}
                    >
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                        <span style={{ display: 'inline-flex', alignItems: 'center', gap: '0.4rem', minWidth: 0 }}>
                          <NotifIcon size={14} style={{ color: vis.color, flexShrink: 0 }} />
                          <strong style={{ fontSize: '0.84rem' }}>
                            {i18n.language === 'am' && n.titleAm ? n.titleAm : n.titleEn}
                          </strong>
                        </span>
                        <div style={{ display: 'flex', gap: '0.3rem', alignItems: 'center' }}>
                          {n.sourceDepartment && (
                            <span className="glass-sidebar__badge" style={{ fontSize: '0.66rem' }}>
                              {n.sourceDepartment}
                            </span>
                          )}
                          <span className="glass-sidebar__badge" style={{ fontSize: '0.66rem', color: vis.color }}>
                            {vis.state}
                          </span>
                        </div>
                      </div>
                      <div style={{ fontSize: '0.79rem', color: 'var(--text-secondary)' }}>
                        {i18n.language === 'am' && n.messageAm ? n.messageAm : n.messageEn}
                      </div>
                      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap', marginTop: '0.1rem' }}>
                        <span style={{ fontSize: '0.7rem', color: 'var(--text-muted)' }}>
                          {new Date(n.createdAt).toLocaleString()}
                          {n.relatedPatientId?.fullName ? ` · ${n.relatedPatientId.fullName} (${n.relatedPatientId.patientCode})` : ''}
                        </span>
                        {!n.isRead && (
                          <GlassButton
                            size="sm"
                            variant="ghost"
                            onClick={async (e) => {
                              e.stopPropagation();
                              await advancedService.markNotificationRead(n._id);
                              loadNotifications();
                            }}
                          >
                            Mark Read
                          </GlassButton>
                        )}
                      </div>
                    </div>
                  );
                })
              )}
            </div>
          }
          onGlobalSearch={roleSearchBase ? handleGlobalSearch : null}
          globalSearchSlot={
            roleSearchBase ? (
              <GlobalPatientSearchBar
                role={user?.role}
                fullSearchRoute={roleSearchBase}
                placeholder={roleSearchPlaceholder}
              />
            ) : null
          }
          labels={{
            language: t('common.language'),
            theme: t('common.theme'),
            dark: t('common.dark'),
            light: t('common.light'),
            notifications: t('common.notifications'),
            openMenu: t('common.openMenu'),
            logout: t('common.logout'),
            accountSettings: t('nav.accountSettings', { defaultValue: 'Account Settings' }),
          }}
        />

        <main className="app-shell__content" style={{ flex: 1, display: 'flex', flexDirection: 'column', minWidth: 0 }}>
          {children}
        </main>
      </div>

      <PaymentSuccessToast
        toasts={paymentToasts}
        onDismiss={dismissPaymentToast}
        onNavigate={(route) => navigate(route)}
        currentPathname={location.pathname}
      />
    </div>
  );
}

export default MainLayout;

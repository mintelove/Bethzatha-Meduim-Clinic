import { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useNavigate } from 'react-router-dom';
import { ClinicLoadingAnimation } from './ClinicLoadingAnimation';
import {
  Search,
  X,
  RefreshCw,
  PlayCircle,
  Eye,
  ArrowRight,
  Loader2,
  AlertCircle,
} from 'lucide-react';
import { GlassButton } from '../glass';
import { advancedService } from '../../services/advanced.service';
import { opdService } from '../../services/opd.service';
import { getPatientStatusToneMeta } from '../../utils/visitStatus';
import PatientHistoryModal from './PatientHistoryModal';
import ReactivatePatientCardModal from './ReactivatePatientCardModal';

const dedupeById = (rows = []) => {
  const seen = new Set();
  const out = [];
  for (const r of rows) {
    const id = String(r?._id || '');
    if (!id || seen.has(id)) continue;
    seen.add(id);
    out.push(r);
  }
  return out;
};

export default function GlobalPatientSearchBar({
  role = 'RECEPTIONIST',
  fullSearchRoute = '/reception/search',
  placeholder = 'Search patient (name, phone, ID)...',
}) {
  const navigate = useNavigate();
  const wrapperRef = useRef(null);
  const inputRef = useRef(null);
  const mobileInputRef = useRef(null);
  const seqRef = useRef(0);

  const [query, setQuery] = useState('');
  const [dropdownOpen, setDropdownOpen] = useState(false);
  const [mobileSheetOpen, setMobileSheetOpen] = useState(false);
  const [results, setResults] = useState([]);
  const [loading, setLoading] = useState(false);
  const [errorMsg, setErrorMsg] = useState('');
  const [actionError, setActionError] = useState('');
  const [startingPatientId, setStartingPatientId] = useState(null);
  const startingLockRef = useRef(false);

  const [historyPatientId, setHistoryPatientId] = useState(null);
  const [reactivatePatient, setReactivatePatient] = useState(null);

  const canReactivate = ['RECEPTIONIST', 'SYSTEM_ADMIN', 'DEVELOPER'].includes(role);
  const canStartConsultation = ['OPD_DOCTOR', 'SYSTEM_ADMIN', 'DEVELOPER'].includes(role);

  const runSearch = useCallback(async (term) => {
    const trimmed = String(term || '').trim();
    if (!trimmed) {
      seqRef.current += 1;
      setResults([]);
      setLoading(false);
      setErrorMsg('');
      return;
    }
    const seq = ++seqRef.current;
    setLoading(true);
    setErrorMsg('');
    try {
      const res = await advancedService.search({
        q: trimmed,
        entity: 'PATIENTS',
        page: 1,
        limit: 8,
      });
      if (seq !== seqRef.current) return;
      setResults(dedupeById(res?.data?.items || []));
    } catch (err) {
      if (seq !== seqRef.current) return;
      setErrorMsg(
        err.response?.data?.message || 'Unable to search patients right now.'
      );
      setResults([]);
    } finally {
      if (seq === seqRef.current) setLoading(false);
    }
  }, []);

  useEffect(() => {
    const trimmed = query.trim();
    if (!trimmed) {
      setResults([]);
      setLoading(false);
      setErrorMsg('');
      return undefined;
    }
    if (!dropdownOpen && !mobileSheetOpen) return undefined;
    const timer = window.setTimeout(() => {
      runSearch(trimmed);
    }, 280);
    return () => window.clearTimeout(timer);
  }, [query, dropdownOpen, mobileSheetOpen, runSearch]);

  useEffect(() => {
    if (!dropdownOpen) return undefined;
    const onDocMouseDown = (e) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target)) {
        setDropdownOpen(false);
      }
    };
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        setDropdownOpen(false);
      }
    };
    document.addEventListener('mousedown', onDocMouseDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onDocMouseDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [dropdownOpen]);

  useEffect(() => {
    if (!mobileSheetOpen) return undefined;
    const timer = window.setTimeout(() => mobileInputRef.current?.focus(), 60);
    const onKeyDown = (e) => {
      if (e.key === 'Escape') setMobileSheetOpen(false);
    };
    document.addEventListener('keydown', onKeyDown);
    return () => {
      window.clearTimeout(timer);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [mobileSheetOpen]);

  const closeSearchOverlays = () => {
    setDropdownOpen(false);
    setMobileSheetOpen(false);
  };

  const handleSubmit = (e) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;
    closeSearchOverlays();
    navigate(`${fullSearchRoute}?q=${encodeURIComponent(trimmed)}`);
  };

  const handleClear = () => {
    seqRef.current += 1;
    setQuery('');
    setResults([]);
    setErrorMsg('');
    setActionError('');
  };

  const handleOpenHistory = (e, patient) => {
    e.stopPropagation();
    closeSearchOverlays();
    setHistoryPatientId(patient._id);
  };

  const handleOpenReactivate = (e, patient) => {
    e.stopPropagation();
    closeSearchOverlays();
    setReactivatePatient(patient);
  };

  const handleStartConsultation = async (e, patient) => {
    e.preventDefault();
    e.stopPropagation();
    const targetId = patient?._id;
    if (!targetId || startingLockRef.current || startingPatientId) return;
    startingLockRef.current = true;
    setStartingPatientId(targetId);
    setActionError('');
    try {
      const res = await opdService.startConsultationForPatient(targetId);
      const visitId = res?.visit?._id;
      if (!visitId) {
        setActionError('Unable to open consultation — visit ID missing from server response.');
        return;
      }
      closeSearchOverlays();
      navigate(`/opd/consultation/${visitId}`);
    } catch (err) {
      setActionError(
        err.response?.data?.message || err.message || 'Failed to start consultation for patient.'
      );
    } finally {
      startingLockRef.current = false;
      setStartingPatientId(null);
    }
  };

  const renderResultsBody = () => {
    const trimmed = query.trim();
    if (!trimmed) {
      return (
        <div className="global-patient-search__state">
          Type patient name, phone number, or BMC ID to search all registered records.
        </div>
      );
    }
    if (loading) {
      return (
        <div className="global-patient-search__state">
          <ClinicLoadingAnimation variant="sm" label="Searching clinic patients" />
        </div>
      );
    }
    if (errorMsg) {
      return (
        <div className="global-patient-search__state global-patient-search__state--error">
          <AlertCircle size={15} />
          <span>{errorMsg}</span>
          <GlassButton size="sm" variant="secondary" onClick={() => runSearch(trimmed)}>
            Retry
          </GlassButton>
        </div>
      );
    }
    if (results.length === 0) {
      return (
        <div className="global-patient-search__state">
          No matching existing patients found for &ldquo;{trimmed}&rdquo;.
        </div>
      );
    }

    return (
      <div className="global-patient-search__list" role="listbox" aria-label="Global patient search results">
        {actionError && (
          <div className="global-patient-search__state global-patient-search__state--error">
            <AlertCircle size={14} />
            <span>{actionError}</span>
          </div>
        )}
        {results.map((p) => {
          const st = p.currentStatus || { label: 'Registered', tone: 'info' };
          const toneMeta = getPatientStatusToneMeta(st.tone);
          const summary = p.roleSummary || {};
          const hasActiveVisit = Boolean(summary.hasActiveVisit);
          const hasUnpaidReg = Boolean(summary.hasUnpaidInitialRegistration);
          const isStarting = startingPatientId === p._id;

          return (
            <div
              key={p._id}
              className="global-patient-search__item"
              role="option"
              aria-selected="false"
              data-testid={`global-search-item-${p.patientCode}`}
              onClick={(e) => handleOpenHistory(e, p)}
            >
              <div className="global-patient-search__item-top">
                <div style={{ minWidth: 0 }}>
                  <div style={{ display: 'flex', alignItems: 'center', gap: '0.4rem', flexWrap: 'wrap' }}>
                    <strong style={{ fontSize: '0.9rem' }}>{p.fullName}</strong>
                    <code>{p.patientCode}</code>
                  </div>
                  <div className="global-patient-search__item-meta">
                    <span>{p.phone || 'No phone'}</span>
                    {p.sex && <span>· {p.sex}</span>}
                    {p.ageYears != null && <span>· {p.ageYears}y</span>}
                    <span>
                      · Last Visit:{' '}
                      {summary.lastVisitDate
                        ? new Date(summary.lastVisitDate).toLocaleDateString()
                        : 'None'}
                    </span>
                  </div>
                  {summary.previousVisitSummary && (
                    <div style={{ fontSize: '0.71rem', color: 'var(--text-muted)', marginTop: '0.1rem' }}>
                      {summary.previousVisitSummary}
                    </div>
                  )}
                </div>

                <span className={`patient-status-pill ${toneMeta.className}`} style={{ fontSize: '0.68rem', flexShrink: 0 }}>
                  <span
                    style={{
                      width: 6,
                      height: 6,
                      borderRadius: '999px',
                      background: toneMeta.dotColor,
                      flexShrink: 0,
                    }}
                  />
                  {st.label}
                </span>
              </div>

              <div className="global-patient-search__item-actions">
                {canReactivate && (
                  <GlassButton
                    type="button"
                    size="sm"
                    variant="primary"
                    disabled={hasActiveVisit || hasUnpaidReg}
                    leftIcon={<RefreshCw size={12} />}
                    title={
                      hasActiveVisit
                        ? `Active visit: ${summary.activeVisitNumber || 'In Progress'}`
                        : hasUnpaidReg
                        ? 'Initial registration payment pending in Cashier'
                        : 'Reactivate returning patient card (0.00 ETB registration fee)'
                    }
                    onClick={(e) => handleOpenReactivate(e, p)}
                    data-testid={`global-reactivate-btn-${p.patientCode}`}
                  >
                    {hasActiveVisit
                      ? 'Active Visit'
                      : hasUnpaidReg
                      ? 'Reg Unpaid'
                      : 'Reactivate Patient Card'}
                  </GlassButton>
                )}

                {canStartConsultation && (
                  <GlassButton
                    type="button"
                    size="sm"
                    variant="primary"
                    loading={isStarting}
                    leftIcon={<PlayCircle size={12} />}
                    onClick={(e) => handleStartConsultation(e, p)}
                    data-testid={`global-start-consult-btn-${p.patientCode}`}
                  >
                    Start New Consultation
                  </GlassButton>
                )}

                <GlassButton
                  type="button"
                  size="sm"
                  variant="secondary"
                  leftIcon={<Eye size={12} />}
                  onClick={(e) => handleOpenHistory(e, p)}
                  data-testid={`global-history-btn-${p.patientCode}`}
                >
                  View History
                </GlassButton>
              </div>
            </div>
          );
        })}

        <button
          type="button"
          className="global-patient-search__footer-btn"
          onClick={handleSubmit}
        >
          <span>Open Full Search Results for &ldquo;{trimmed}&rdquo;</span>
          <ArrowRight size={14} />
        </button>
      </div>
    );
  };

  const modalsPortal =
    typeof document !== 'undefined'
      ? createPortal(
          <>
            <PatientHistoryModal
              isOpen={Boolean(historyPatientId)}
              patientId={historyPatientId}
              onClose={() => setHistoryPatientId(null)}
            />
            <ReactivatePatientCardModal
              isOpen={Boolean(reactivatePatient)}
              patient={reactivatePatient}
              onClose={() => setReactivatePatient(null)}
              onSuccess={() => {
                if (query.trim()) runSearch(query.trim());
              }}
            />
          </>,
          document.body
        )
      : null;

  const mobileSheetPortal =
    mobileSheetOpen && typeof document !== 'undefined'
      ? createPortal(
          <div
            className="global-patient-search__mobile-backdrop"
            role="dialog"
            aria-modal="true"
            aria-label="Global Patient Search"
            onClick={(e) => {
              if (e.target === e.currentTarget) setMobileSheetOpen(false);
            }}
          >
            <div className="global-patient-search__mobile-sheet glass-surface-elevated">
              <form className="navbar-search-form global-patient-search__mobile-form" onSubmit={handleSubmit} role="search">
                <Search size={15} className="navbar-search-form__icon" />
                <input
                  ref={mobileInputRef}
                  type="search"
                  placeholder={placeholder}
                  value={query}
                  onChange={(e) => {
                    setQuery(e.target.value);
                    setActionError('');
                  }}
                  aria-label="Global patient search"
                  data-testid="global-patient-search-mobile-input"
                />
                {query && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    onClick={handleClear}
                    className="global-patient-search__clear-btn"
                  >
                    <X size={14} />
                  </button>
                )}
                <button
                  type="button"
                  aria-label="Close global search"
                  onClick={() => setMobileSheetOpen(false)}
                  className="global-patient-search__clear-btn"
                >
                  Close
                </button>
              </form>
              <div className="global-patient-search__mobile-results">
                {renderResultsBody()}
              </div>
            </div>
          </div>,
          document.body
        )
      : null;

  return (
    <div className="global-patient-search" ref={wrapperRef}>
      <form className="navbar-search-form" onSubmit={handleSubmit} role="search">
        <Search size={14} className="navbar-search-form__icon" />
        <input
          ref={inputRef}
          type="search"
          placeholder={placeholder}
          value={query}
          onFocus={() => setDropdownOpen(true)}
          onChange={(e) => {
            setQuery(e.target.value);
            setDropdownOpen(true);
            setActionError('');
          }}
          aria-label="Global search"
          data-testid="global-patient-search-input"
          autoComplete="off"
        />
        {query && (
          <button
            type="button"
            aria-label="Clear global search"
            onClick={() => {
              handleClear();
              inputRef.current?.focus();
            }}
            className="global-patient-search__clear-btn"
          >
            <X size={13} />
          </button>
        )}
      </form>

      <button
        type="button"
        className="global-patient-search__mobile-btn"
        aria-label="Open global patient search"
        data-testid="global-patient-search-mobile-trigger"
        onClick={() => setMobileSheetOpen(true)}
      >
        <Search size={16} />
      </button>

      {dropdownOpen && (query.trim().length > 0 || loading) && (
        <div
          className="global-patient-search__dropdown glass-surface-elevated"
          data-testid="global-patient-search-dropdown"
        >
          {renderResultsBody()}
        </div>
      )}

      {mobileSheetPortal}
      {modalsPortal}
    </div>
  );
}

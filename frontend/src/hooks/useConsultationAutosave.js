import { useCallback, useEffect, useRef, useState } from 'react';
import { opdService } from '../services/opd.service';

const DEFAULT_DEBOUNCE_MS = 900;
const AUTO_RETRY_DELAY_MS = 2500;

/**
 * Reliable, non-finalizing automatic draft saving engine for OPD consultations.
 *
 * Guarantees:
 * - Debounced autosave (default 900ms) on every section change
 * - Monotonic per-section sequence numbers so older responses never overwrite newer edits
 * - Strict per-visit isolation: flushes dirty drafts for the previous visit before switching
 * - Flushes dirty drafts on tab switch, pagehide, visibilitychange (hidden), and unmount
 * - Shows accurate status: idle | editing | saving | saved | error (only marks saved after HTTP 200)
 * - Automatic single retry on transient failure + manual Retry callback
 */
export function useConsultationAutosave({
  visitId,
  patientId = null,
  consultationId = null,
  activeTab = '',
  debounceMs = DEFAULT_DEBOUNCE_MS,
  enabled = true,
}) {
  const [status, setStatus] = useState('idle'); // idle | editing | saving | saved | error
  const [lastSavedAt, setLastSavedAt] = useState(null);
  const [lastSavedSection, setLastSavedSection] = useState('');
  const [errorMessage, setErrorMessage] = useState('');
  const [failedSections, setFailedSections] = useState([]);

  const visitRef = useRef({ visitId: '', patientId: null, consultationId: null, activeTab: '' });
  const pendingRef = useRef(new Map()); // section -> { data, seq, visitId, patientId, consultationId }
  const lastSubmittedSeqRef = useRef({}); // section -> seq
  const latestAcknowledgedSeqRef = useRef({}); // section -> seq
  const lastSerializedRef = useRef(new Map()); // `${visitId}:${section}` -> json
  const timerRef = useRef(null);
  const retryTimerRef = useRef(null);
  const autoRetriedKeysRef = useRef(new Set());
  const inFlightRef = useRef(false);
  const mountedRef = useRef(true);

  const safeSetState = useCallback((fn) => {
    if (mountedRef.current) fn();
  }, []);

  useEffect(() => {
    mountedRef.current = true;
    return () => {
      mountedRef.current = false;
    };
  }, []);

  const clearTimers = useCallback(() => {
    if (timerRef.current) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    if (retryTimerRef.current) {
      window.clearTimeout(retryTimerRef.current);
      retryTimerRef.current = null;
    }
  }, []);

  const flush = useCallback(
    async ({ overrideVisitId = null, keepalive = false } = {}) => {
      if (timerRef.current) {
        window.clearTimeout(timerRef.current);
        timerRef.current = null;
      }

      if (pendingRef.current.size === 0) return true;
      if (inFlightRef.current && !keepalive) {
        // Re-schedule flush right after current request completes
        return false;
      }

      // Group pending updates by their captured visitId so a patient switch NEVER mixes drafts!
      const grouped = new Map();
      for (const [section, entry] of pendingRef.current.entries()) {
        if (overrideVisitId && entry.visitId !== String(overrideVisitId)) continue;
        if (!entry.visitId) continue;
        if (!grouped.has(entry.visitId)) {
          grouped.set(entry.visitId, {
            visitId: entry.visitId,
            patientId: entry.patientId,
            consultationId: entry.consultationId,
            activeTab: entry.activeTab,
            sections: {},
            clientSeqs: {},
            entries: [],
          });
        }
        const bucket = grouped.get(entry.visitId);
        bucket.sections[section] = entry.data;
        bucket.clientSeqs[section] = entry.seq;
        bucket.entries.push([section, entry.seq]);
      }

      if (grouped.size === 0) return true;

      if (keepalive && typeof fetch === 'function') {
        // Best-effort keepalive flush when closing/reloading browser tab
        for (const bucket of grouped.values()) {
          const baseUrl = import.meta.env.VITE_API_BASE_URL || '/api/v1';
          const token = (() => {
            try {
              return window.localStorage.getItem('bmc_access_token') || '';
            } catch {
              return '';
            }
          })();
          if (!token) continue;
          try {
            fetch(`${baseUrl}/opd/visits/${encodeURIComponent(bucket.visitId)}/draft`, {
              method: 'PUT',
              keepalive: true,
              credentials: 'include',
              headers: {
                'Content-Type': 'application/json',
                Authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({
                patientId: bucket.patientId || undefined,
                consultationId: bucket.consultationId || undefined,
                activeTab: bucket.activeTab || undefined,
                sections: bucket.sections,
                clientSeqs: bucket.clientSeqs,
              }),
            }).catch(() => {});
          } catch {
            // ignore keepalive errors on unload
          }
        }
        return true;
      }

      inFlightRef.current = true;
      safeSetState(() => {
        setStatus('saving');
        setErrorMessage('');
      });

      let allOk = true;
      const newFailed = [];

      for (const bucket of grouped.values()) {
        try {
          if (typeof opdService.saveWorkspaceDraft !== 'function') {
            allOk = false;
            continue;
          }
          const res = await opdService.saveWorkspaceDraft(bucket.visitId, {
            patientId: bucket.patientId || undefined,
            consultationId: bucket.consultationId || undefined,
            activeTab: bucket.activeTab || undefined,
            sections: bucket.sections,
            clientSeqs: bucket.clientSeqs,
          });

          const savedTimestamp = res?.draft?.lastSavedAt || res?.draft?.updatedAt || new Date().toISOString();
          const savedSectionNames = Object.keys(bucket.sections);

          for (const [sec, sentSeq] of bucket.entries) {
            latestAcknowledgedSeqRef.current[`${bucket.visitId}:${sec}`] = Math.max(
              Number(latestAcknowledgedSeqRef.current[`${bucket.visitId}:${sec}`] || 0),
              sentSeq
            );
            const cur = pendingRef.current.get(sec);
            // Only remove from pending map if no NEWER edit occurred while this request was in flight
            if (cur && cur.visitId === bucket.visitId && cur.seq === sentSeq) {
              pendingRef.current.delete(sec);
            }
            autoRetriedKeysRef.current.delete(`${bucket.visitId}:${sec}`);
          }

          if (String(visitRef.current.visitId) === String(bucket.visitId)) {
            safeSetState(() => {
              setLastSavedAt(savedTimestamp);
              if (savedSectionNames.length > 0) {
                setLastSavedSection(savedSectionNames[savedSectionNames.length - 1]);
              }
            });
          }
        } catch (err) {
          allOk = false;
          const msg =
            err?.response?.data?.message ||
            err?.message ||
            'Unable to save draft. Check your connection and retry.';
          const sectionKeys = Object.keys(bucket.sections);
          newFailed.push(...sectionKeys);

          // Schedule one automatic retry for transient errors
          const shouldAutoRetry = sectionKeys.some(
            (sec) => !autoRetriedKeysRef.current.has(`${bucket.visitId}:${sec}`)
          );
          if (shouldAutoRetry && mountedRef.current) {
            sectionKeys.forEach((sec) => autoRetriedKeysRef.current.add(`${bucket.visitId}:${sec}`));
            if (retryTimerRef.current) window.clearTimeout(retryTimerRef.current);
            retryTimerRef.current = window.setTimeout(() => {
              retryTimerRef.current = null;
              flush();
            }, AUTO_RETRY_DELAY_MS);
          }

          safeSetState(() => {
            setErrorMessage(msg);
          });
        }
      }

      inFlightRef.current = false;

      if (pendingRef.current.size > 0 && allOk) {
        // Newer edits arrived while the previous request was in flight — save them now
        return flush();
      }

      safeSetState(() => {
        if (allOk) {
          setFailedSections([]);
          setErrorMessage('');
          setStatus(pendingRef.current.size > 0 ? 'editing' : 'saved');
        } else {
          setFailedSections(Array.from(new Set(newFailed)));
          setStatus('error');
        }
      });

      return allOk;
    },
    [safeSetState]
  );

  // Flush dirty drafts when switching from one visit/patient to another
  useEffect(() => {
    const prevVisitId = visitRef.current.visitId;
    const nextVisitId = visitId ? String(visitId) : '';
    if (prevVisitId && prevVisitId !== nextVisitId && pendingRef.current.size > 0) {
      flush({ overrideVisitId: prevVisitId });
    }
    visitRef.current = {
      visitId: nextVisitId,
      patientId: patientId ? String(patientId) : null,
      consultationId: consultationId ? String(consultationId) : null,
      activeTab: activeTab || '',
    };
    if (prevVisitId !== nextVisitId) {
      setStatus('idle');
      setErrorMessage('');
      setFailedSections([]);
      setLastSavedAt(null);
      setLastSavedSection('');
    }
  }, [visitId, patientId, consultationId, activeTab, flush]);

  // Flush on pagehide / visibility hidden / unmount
  useEffect(() => {
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'hidden' && pendingRef.current.size > 0) {
        flush({ keepalive: true });
      }
    };
    const handlePageHide = () => {
      if (pendingRef.current.size > 0) {
        flush({ keepalive: true });
      }
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);
    window.addEventListener('pagehide', handlePageHide);
    return () => {
      document.removeEventListener('visibilitychange', handleVisibilityChange);
      window.removeEventListener('pagehide', handlePageHide);
      clearTimers();
      if (pendingRef.current.size > 0) {
        flush();
      }
    };
  }, [flush, clearTimers]);

  /**
   * Registers the hydrated server baseline for a section so loading initial data
   * does NOT trigger a redundant autosave write.
   */
  const seedSectionBaseline = useCallback((section, data, targetVisitId = null) => {
    const vid = String(targetVisitId || visitRef.current.visitId || '');
    if (!vid || !section) return;
    try {
      lastSerializedRef.current.set(`${vid}:${section}`, JSON.stringify(data));
    } catch {
      // ignore circular JSON
    }
    // Clear any stale pending entry for this section belonging to this visit
    const cur = pendingRef.current.get(section);
    if (cur && cur.visitId === vid) {
      pendingRef.current.delete(section);
    }
  }, []);

  /**
   * Schedules a debounced autosave for a specific tab/section.
   */
  const queueSectionSave = useCallback(
    (section, data, { immediate = false } = {}) => {
      if (!enabled) return;
      const vid = visitRef.current.visitId;
      if (!vid || !section) return;

      let serialized = '';
      try {
        serialized = JSON.stringify(data);
      } catch {
        return;
      }

      const key = `${vid}:${section}`;
      if (lastSerializedRef.current.get(key) === serialized) {
        return;
      }
      lastSerializedRef.current.set(key, serialized);

      const seq = Number(lastSubmittedSeqRef.current[key] || 0) + 1;
      lastSubmittedSeqRef.current[key] = seq;
      autoRetriedKeysRef.current.delete(key);

      pendingRef.current.set(section, {
        data,
        seq,
        visitId: vid,
        patientId: visitRef.current.patientId,
        consultationId: visitRef.current.consultationId,
        activeTab: visitRef.current.activeTab,
      });

      safeSetState(() => {
        setStatus('editing');
        setErrorMessage('');
      });

      if (timerRef.current) window.clearTimeout(timerRef.current);
      if (immediate) {
        flush();
      } else {
        timerRef.current = window.setTimeout(() => {
          timerRef.current = null;
          flush();
        }, debounceMs);
      }
    },
    [enabled, debounceMs, flush, safeSetState]
  );

  /**
   * Clears a single section from the backend draft after explicit submit/finalize.
   * Never affects other tabs' drafts.
   */
  const clearSection = useCallback(
    async (section, targetVisitId = null) => {
      const vid = String(targetVisitId || visitRef.current.visitId || '');
      if (!vid || !section) return;
      pendingRef.current.delete(section);
      lastSerializedRef.current.delete(`${vid}:${section}`);
      if (typeof opdService.clearWorkspaceDraftSection === 'function') {
        try {
          await opdService.clearWorkspaceDraftSection(vid, section);
        } catch {
          // non-fatal cleanup error after explicit submit already succeeded
        }
      }
      safeSetState(() => {
        setFailedSections((prev) => prev.filter((s) => s !== section));
        if (pendingRef.current.size === 0) {
          setStatus('idle');
        }
      });
    },
    [safeSetState]
  );

  /**
   * Allows nested sub-views (e.g. embedded OpdUltrasoundPage) to report their save status
   * cleanly into the shared Consultation Workspace indicator.
   */
  const notifyExternalStatus = useCallback(
    (nextStatus, section = '', timestamp = null, message = '') => {
      safeSetState(() => {
        setStatus(nextStatus);
        if (section) setLastSavedSection(section);
        if (timestamp) setLastSavedAt(timestamp);
        if (nextStatus === 'error') {
          setErrorMessage(message || 'Failed to save draft.');
        } else if (nextStatus === 'saved') {
          setErrorMessage('');
        }
      });
    },
    [safeSetState]
  );

  const retry = useCallback(() => {
    autoRetriedKeysRef.current.clear();
    return flush();
  }, [flush]);

  const hasUnsavedChanges = pendingRef.current.size > 0;

  return {
    status,
    lastSavedAt,
    lastSavedSection,
    errorMessage,
    failedSections,
    hasUnsavedChanges,
    queueSectionSave,
    seedSectionBaseline,
    clearSection,
    flush,
    retry,
    notifyExternalStatus,
    setSavedSnapshot: (timestamp, section = '') => {
      if (timestamp) setLastSavedAt(timestamp);
      if (section) setLastSavedSection(section);
      setStatus((prev) => (prev === 'idle' ? 'saved' : prev));
    },
  };
}

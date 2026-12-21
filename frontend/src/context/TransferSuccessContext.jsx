import { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import TransferSuccessOverlay from '../components/glass/TransferSuccessOverlay';

const TransferSuccessContext = createContext(null);

const NOOP_CONTEXT = {
  showTransferSuccess: () => {},
  dismissTransferSuccess: () => {},
  activePopup: null,
};

const EXIT_ANIMATION_MS = 240;
const DEDUPE_WINDOW_MS = 2500;

export function TransferSuccessProvider({ children }) {
  const [activePopup, setActivePopup] = useState(null);
  const [isClosing, setIsClosing] = useState(false);

  const closeTimerRef = useRef(null);
  const removeTimerRef = useRef(null);
  const lastTriggerRef = useRef({ key: '', ts: 0 });
  const idCounterRef = useRef(0);

  const clearTimers = useCallback(() => {
    if (closeTimerRef.current) {
      window.clearTimeout(closeTimerRef.current);
      closeTimerRef.current = null;
    }
    if (removeTimerRef.current) {
      window.clearTimeout(removeTimerRef.current);
      removeTimerRef.current = null;
    }
  }, []);

  const dismissTransferSuccess = useCallback(() => {
    clearTimers();
    setIsClosing(true);
    removeTimerRef.current = window.setTimeout(() => {
      setActivePopup(null);
      setIsClosing(false);
      removeTimerRef.current = null;
    }, 220);
  }, [clearTimers]);

  const showTransferSuccess = useCallback(
    ({
      title = 'DATA SENT SUCCESSFULLY!',
      description = '',
      meta = [],
      durationMs = 2600,
      dedupeKey = '',
    } = {}) => {
      const normalizedTitle = String(title || 'DATA SENT SUCCESSFULLY!').trim();
      const normalizedDescription = String(description || '').trim();
      const resolvedKey = dedupeKey || `${normalizedTitle}|${normalizedDescription}`;
      const now = Date.now();

      if (
        lastTriggerRef.current.key === resolvedKey &&
        now - lastTriggerRef.current.ts < DEDUPE_WINDOW_MS
      ) {
        return;
      }

      lastTriggerRef.current = { key: resolvedKey, ts: now };
      clearTimers();

      const safeDuration = Number(durationMs) > 0 ? Number(durationMs) : 2600;
      idCounterRef.current += 1;

      setIsClosing(false);
      setActivePopup({
        id: idCounterRef.current,
        title: normalizedTitle,
        description: normalizedDescription,
        meta: Array.isArray(meta) ? meta.filter((m) => m && m.label && m.value) : [],
        durationMs: safeDuration,
        dedupeKey: resolvedKey,
      });

      closeTimerRef.current = window.setTimeout(() => {
        setIsClosing(true);
        closeTimerRef.current = null;
        removeTimerRef.current = window.setTimeout(() => {
          setActivePopup(null);
          setIsClosing(false);
          removeTimerRef.current = null;
        }, EXIT_ANIMATION_MS);
      }, safeDuration);
    },
    [clearTimers]
  );

  useEffect(() => () => clearTimers(), [clearTimers]);

  return (
    <TransferSuccessContext.Provider
      value={{
        showTransferSuccess,
        dismissTransferSuccess,
        activePopup,
      }}
    >
      {children}
      <TransferSuccessOverlay
        notification={activePopup}
        isClosing={isClosing}
        onClose={dismissTransferSuccess}
      />
    </TransferSuccessContext.Provider>
  );
}

export const useTransferSuccess = () => useContext(TransferSuccessContext) || NOOP_CONTEXT;

/**
 * Lightweight hardware-aware adaptive performance mode detector.
 * - Uses CPU cores (hardwareConcurrency), device RAM (deviceMemory),
 *   and prefers-reduced-motion — NEVER screen size alone.
 * - Safe fallback to "standard" when browser APIs are unavailable.
 * - Optional override via localStorage key "bmc_perf_mode" ("low" | "high" | "auto").
 */
const PERF_STORAGE_KEY = 'bmc_perf_mode';

export function detectPerformanceMode() {
  if (typeof window === 'undefined') return 'standard';

  try {
    const override = window.localStorage.getItem(PERF_STORAGE_KEY);
    if (override === 'low' || override === 'standard') return override;
    if (override === 'high') return 'standard';
  } catch {
    // Ignore storage errors
  }

  try {
    if (window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      return 'low';
    }
  } catch {
    // Ignore matchMedia errors
  }

  const cores = typeof navigator !== 'undefined' ? navigator.hardwareConcurrency : undefined;
  const mem = typeof navigator !== 'undefined' ? navigator.deviceMemory : undefined;

  // Older PCs typically report <= 4 logical cores or <= 4 GB RAM
  const lowCores = typeof cores === 'number' && cores > 0 && cores <= 4;
  const lowMem = typeof mem === 'number' && mem > 0 && mem <= 4;

  if (lowCores || lowMem) {
    return 'low';
  }
  return 'standard';
}

export function applyPerformanceMode(mode = detectPerformanceMode()) {
  if (typeof document === 'undefined') return mode;
  document.documentElement.setAttribute('data-perf', mode);
  return mode;
}

export function isLowPerfMode() {
  if (typeof document === 'undefined') return false;
  return document.documentElement.getAttribute('data-perf') === 'low';
}

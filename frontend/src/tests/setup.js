import '@testing-library/jest-dom';

if (typeof window !== 'undefined' && typeof window.localStorage?.clear !== 'function') {
  let store = {};
  Object.defineProperty(window, 'localStorage', {
    value: {
      getItem: (key) => (key in store ? store[key] : null),
      setItem: (key, value) => {
        store[key] = String(value);
      },
      removeItem: (key) => {
        delete store[key];
      },
      clear: () => {
        store = {};
      },
    },
    writable: true,
    configurable: true,
  });
}

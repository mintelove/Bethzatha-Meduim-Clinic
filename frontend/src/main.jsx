import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import './i18n';
import './styles/tokens.css';
import './styles/glass.css';
import './styles/global.css';
import './styles/command-center.css';
import './styles/login-hana.css';
import './styles/clinic-loader.css';
import './styles/expiry-alerts.css';
import './styles/transfer-success.css';
import './styles/perf-adaptive.css';
import { applyPerformanceMode } from './utils/performanceMode';
import App from './App';

applyPerformanceMode();

createRoot(document.getElementById('root')).render(
  <StrictMode>
    <App />
  </StrictMode>
);

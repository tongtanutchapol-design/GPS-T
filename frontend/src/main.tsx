import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import 'bootstrap/dist/css/bootstrap.min.css';
import 'bootstrap-icons/font/bootstrap-icons.min.css';
import '@fontsource/sarabun/thai-400.css';
import '@fontsource/sarabun/thai-600.css';
import '@fontsource/sarabun/latin-400.css';
import '@fontsource/sarabun/latin-600.css';
import 'leaflet/dist/leaflet.css';
import './styles.css';
import { applyTheme, getThemePreference } from './features/settings/theme';
import App from './app/App';

applyTheme(getThemePreference());

// Not inside the Android app: there the page must load from the network so its native GPS bridge is injected.
if (import.meta.env.PROD && 'serviceWorker' in navigator && !navigator.userAgent.includes('MileageTrackerAndroid')) {
  window.addEventListener('load', () => void navigator.serviceWorker.register('/sw.js', { scope: '/' }));
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

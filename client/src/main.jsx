import React from 'react';
import { createRoot } from 'react-dom/client';
import { BrowserRouter } from 'react-router-dom';
import App from './App';
import { AuthProvider } from './contexts/AuthContext';
import { safeSessionStorage } from './utils/safeStorage';
import './styles.css';
import './navbar.css';
import './landing-enhanced.css';
import './attendance-kiosk.css';
import './dashboard-luxury.css';

// Automatically recover from stale chunks when a new deployment occurs
window.addEventListener('vite:preloadError', (event) => {
  const lastReload = safeSessionStorage.getItem('vite_preload_reload');
  const now = Date.now();
  if (!lastReload || now - parseInt(lastReload, 10) > 10000) {
    safeSessionStorage.setItem('vite_preload_reload', String(now));
    window.location.reload();
  }
});

// Prevent mouse-wheel scroll from changing focused number input values
document.addEventListener('wheel', () => {
  if (document.activeElement?.tagName === 'INPUT' && document.activeElement.type === 'number') {
    document.activeElement.blur();
  }
}, { passive: true });

createRoot(document.getElementById('root')).render(
  <BrowserRouter>
    <AuthProvider>
      <App />
    </AuthProvider>
  </BrowserRouter>
);

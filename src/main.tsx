import React from 'react';
import ReactDOM from 'react-dom/client';
import { Capacitor } from '@capacitor/core';
import '@fontsource-variable/dm-sans/wght.css';
import '@fontsource-variable/manrope/wght.css';
import App from './App';
import { takePasswordResetLink } from './music/PasswordRecovery';
import './music.css';
import './music-vector.css';
import './music-collaboration.css';
import './music-moderation.css';

const initialPasswordReset = takePasswordResetLink();
ReactDOM.createRoot(document.getElementById('root')!).render(<React.StrictMode><App initialPasswordReset={initialPasswordReset} /></React.StrictMode>);

if (import.meta.env.PROD && !Capacitor.isNativePlatform() && 'serviceWorker' in navigator) {
  window.addEventListener('load', () => { navigator.serviceWorker.register('/sw.js').catch(() => {}); });
}

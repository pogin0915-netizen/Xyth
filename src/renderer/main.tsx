import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import '@fontsource-variable/sora';
import type { XythApi } from '../shared/api';
import { App } from './App';
import './styles/app.css';

declare global {
  interface Window {
    xyth: XythApi;
  }
}

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

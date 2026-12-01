import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import App from './App';
import { readStoredTheme } from '../theme';
import './styles.css';

document.documentElement.dataset.theme = readStoredTheme();

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);

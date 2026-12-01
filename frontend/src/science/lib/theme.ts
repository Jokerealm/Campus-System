import type { Palette } from './types';

export const dark: Palette = {
  bg: '#080d18',
  bgGrid: 'rgba(56,189,248,0.055)',
  panel: '#0e1830',
  stroke: 'rgba(148,163,184,0.45)',
  border: 'rgba(148,163,184,0.45)',
  text: '#e6edf7',
  muted: '#8fa3bf',
  primary: '#63b1ff',
  secondary: '#34d399',
  accent: '#f472b6',
  warm: '#fbbf24',
  warn: '#fbbf24',
  danger: '#fb7185',
  glow: 'rgba(56,189,248,0.28)',
  filling: 'rgba(56,189,248,0.14)',
};

export const light: Palette = {
  bg: '#f6f9fe',
  bgGrid: 'rgba(2,132,199,0.09)',
  panel: '#ffffff',
  stroke: 'rgba(71,85,105,0.42)',
  border: 'rgba(71,85,105,0.42)',
  text: '#0f172a',
  muted: '#5b6b82',
  primary: '#1f6fd0',
  secondary: '#0f9d76',
  accent: '#db2777',
  warm: '#d97706',
  warn: '#d97706',
  danger: '#dc2626',
  glow: 'rgba(2,132,199,0.18)',
  filling: 'rgba(2,132,199,0.1)',
};

export const palette = (theme: 'dark' | 'light'): Palette => (theme === 'dark' ? dark : light);

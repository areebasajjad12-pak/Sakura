import type { SlideThemeId } from '../types';

export interface SlideThemeSpec {
  id: SlideThemeId;
  label: string;
  shortLabel: string;
  isLight: boolean;
  // Hex colors without '#' for pptxgenjs
  pptxBg: string;
  pptxCard: string;
  pptxBorder: string;
  pptxText: string;
  pptxMuted: string;
  pptxAccent: string;
  pptxAccentText: string;
  // CSS values for preview, presenter, HTML & print
  bg: string;
  surface: string;
  cardBg: string;
  border: string;
  text: string;
  heading: string;
  muted: string;
  accent: string;
  accentSoft: string;
  accentBorder: string;
  glow: string;
  mermaidTheme: 'dark' | 'neutral' | 'base';
}

export const SLIDE_THEMES: Record<SlideThemeId, SlideThemeSpec> = {
  'sakura-dark': {
    id: 'sakura-dark',
    label: 'Sakura Dark',
    shortLabel: 'Sakura',
    isLight: false,
    pptxBg: '0D0F1A',
    pptxCard: '171A2B',
    pptxBorder: '2F334D',
    pptxText: 'F1F5F9',
    pptxMuted: '94A3B8',
    pptxAccent: 'F472B6',
    pptxAccentText: 'FBCFE8',
    bg: '#090b13',
    surface: 'linear-gradient(145deg, #16192a 0%, #0d0f1a 100%)',
    cardBg: 'rgba(255,255,255,0.045)',
    border: 'rgba(255,255,255,0.10)',
    text: '#e2e8f0',
    heading: '#ffffff',
    muted: '#94a3b8',
    accent: '#f472b6',
    accentSoft: 'rgba(244,114,182,0.14)',
    accentBorder: 'rgba(244,114,182,0.38)',
    glow: 'rgba(244,114,182,0.16)',
    mermaidTheme: 'dark',
  },
  'minimal-light': {
    id: 'minimal-light',
    label: 'Minimal Light (B&W)',
    shortLabel: 'Academic B&W',
    isLight: true,
    pptxBg: 'FFFFFF',
    pptxCard: 'F4F4F5',
    pptxBorder: 'D4D4D8',
    pptxText: '111827',
    pptxMuted: '52525B',
    pptxAccent: '18181B',
    pptxAccentText: '18181B',
    bg: '#f4f4f5',
    surface: '#ffffff',
    cardBg: '#f8fafc',
    border: '#d4d4d8',
    text: '#1f2937',
    heading: '#09090b',
    muted: '#52525b',
    accent: '#18181b',
    accentSoft: '#f4f4f5',
    accentBorder: '#a1a1aa',
    glow: 'transparent',
    mermaidTheme: 'neutral',
  },
  'ocean-slate': {
    id: 'ocean-slate',
    label: 'Ocean Slate',
    shortLabel: 'Ocean',
    isLight: false,
    pptxBg: '0A1525',
    pptxCard: '11223A',
    pptxBorder: '223D5E',
    pptxText: 'E2E8F0',
    pptxMuted: '93AECB',
    pptxAccent: '38BDF8',
    pptxAccentText: 'BAE6FD',
    bg: '#060d18',
    surface: 'linear-gradient(145deg, #102138 0%, #0a1525 100%)',
    cardBg: 'rgba(56,189,248,0.06)',
    border: 'rgba(148,197,255,0.14)',
    text: '#dbeafe',
    heading: '#f8fafc',
    muted: '#93aecb',
    accent: '#38bdf8',
    accentSoft: 'rgba(56,189,248,0.15)',
    accentBorder: 'rgba(56,189,248,0.38)',
    glow: 'rgba(56,189,248,0.14)',
    mermaidTheme: 'dark',
  },
};

export function resolveSlideTheme(themeId?: string): SlideThemeSpec {
  if (themeId && themeId in SLIDE_THEMES) {
    return SLIDE_THEMES[themeId as SlideThemeId];
  }
  return SLIDE_THEMES['sakura-dark'];
}

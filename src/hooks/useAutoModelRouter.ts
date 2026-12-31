import { useMemo } from 'react';
import type { RoutingMode, SakuraSettings } from '../types';

const HEAVY_KEYWORDS = [
  'architect', 'refactor', 'debug', 'algorithm', 'proof', 'analyze', 'compare',
  'design a', 'step by step', 'write code', 'typescript', 'rust', 'golang', 'sql',
  'plan', 'strategy', 'tradeoff', 'deep dive', 'optimize',
];

const LITE_KEYWORDS = ['hi', 'hello', 'hey', 'thanks', 'thank you', 'remind me', 'status', 'ram', 'cpu', 'time', 'ping'];

export interface RoutePreview {
  model: string;
  tier: 'lite' | 'balanced' | 'reasoning';
  label: string;
}

export function useAutoModelRouter(draft: string, mode: RoutingMode, settings: SakuraSettings | null): RoutePreview {
  return useMemo(() => {
    const primary = settings?.primaryModel ?? 'gemini-3.5-flash-lite';
    const reasoning = settings?.reasoningModel ?? 'gemini-3.1-pro-preview';
    const lite = settings?.liteModel ?? 'gemini-3.5-flash-lite';

    if (mode === 'primary') return { model: primary, tier: 'balanced', label: 'Balanced' };
    if (mode === 'reasoning') return { model: reasoning, tier: 'reasoning', label: 'Reasoning' };
    if (mode === 'lite') return { model: lite, tier: 'lite', label: 'Fast Lite' };

    const clean = draft.trim();
    const lower = clean.toLowerCase();
    const words = clean ? clean.split(/\s+/).length : 0;

    if (words > 0 && words <= 8 && LITE_KEYWORDS.some((k) => lower.includes(k))) {
      return { model: lite, tier: 'lite', label: 'Auto → Lite' };
    }
    if (words > 55 || clean.includes('```') || HEAVY_KEYWORDS.some((k) => lower.includes(k))) {
      return { model: reasoning, tier: 'reasoning', label: 'Auto → Pro' };
    }
    return { model: primary, tier: 'balanced', label: 'Auto → Flash-Lite' };
  }, [draft, mode, settings]);
}

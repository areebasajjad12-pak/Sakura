import React, { useEffect, useState } from 'react';
import { Minus, Square, Copy, X, Search, Sparkles } from 'lucide-react';
import type { ServerHealth } from '../types';

interface TitleBarProps {
  health: ServerHealth | null;
  online: boolean;
  hasGeminiKey: boolean;
  hotkey: string;
  onOpenPalette: () => void;
  onOpenSettings: () => void;
}

export const TitleBar: React.FC<TitleBarProps> = ({
  health,
  online,
  hasGeminiKey,
  hotkey,
  onOpenPalette,
  onOpenSettings,
}) => {
  const [maximized, setMaximized] = useState(false);

  useEffect(() => {
    if (!window.sakura?.onWindowState) return;
    return window.sakura.onWindowState((s) => setMaximized(s.maximized));
  }, []);

  const isElectron = Boolean(window.sakura);

  return (
    <header className="h-11 shrink-0 flex items-center justify-between px-3.5 border-b border-white/[0.06] bg-[#090b12]/80 backdrop-blur-xl app-drag select-none z-40">
      {/* Left Brand */}
      <div className="flex items-center gap-2.5 app-no-drag">
        <div className="w-6 h-6 rounded-lg accent-bg flex items-center justify-center shadow-lg shadow-pink-500/20">
          <Sparkles className="w-3.5 h-3.5 text-white" />
        </div>
        <span className="text-sm font-semibold tracking-tight text-slate-100">Sakura</span>
        <span className="text-xs font-mono uppercase tracking-wider px-1.5 py-0.5 rounded bg-white/[0.06] text-slate-400">
          Ambient OS
        </span>
      </div>

      {/* Center Command Trigger */}
      <button
        onClick={onOpenPalette}
        className="app-no-drag hidden sm:flex items-center gap-2.5 h-7 px-3 rounded-lg bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] text-xs text-slate-400 hover:text-slate-200 transition cursor-pointer min-w-[240px] justify-between"
      >
        <span className="flex items-center gap-2">
          <Search className="w-3 h-3 opacity-70" />
          <span>Command palette…</span>
        </span>
        <kbd className="font-mono text-xs px-1.5 py-0.5 rounded bg-white/[0.06] text-slate-400">
          Ctrl+K
        </kbd>
      </button>

      {/* Right Status Pills & Window Controls */}
      <div className="flex items-center gap-2 app-no-drag">
        <button
          onClick={onOpenSettings}
          title="System services status" aria-label="System services status"
          className="hidden md:flex items-center gap-2 h-6 px-2.5 rounded-full bg-white/[0.04] hover:bg-white/[0.08] border border-white/[0.07] text-xs transition cursor-pointer"
        >
          <span
            className={`w-1.5 h-1.5 rounded-full ${
              online ? 'bg-emerald-400 shadow-[0_0_8px_#34d399]' : 'bg-amber-400'
            }`}
          />
          <span className="text-slate-300">{online ? 'Brain Live' : 'Starting…'}</span>
          {health?.goEngine?.online && (
            <span className="text-xs font-mono text-sky-300 border-l border-white/10 pl-2">
              GO
            </span>
          )}
          <span
            className={`text-xs font-mono border-l border-white/10 pl-2 ${
              hasGeminiKey ? 'text-pink-300' : 'text-amber-300'
            }`}
          >
            {hasGeminiKey ? 'Gemini' : 'No Key'}
          </span>
        </button>

        <span className="hidden lg:inline-block text-xs font-mono text-slate-400 px-1">
          {hotkey}
        </span>

        {isElectron && (
          <div className="flex items-center ml-1 border-l border-white/[0.07] pl-1">
            <button
              onClick={() => window.sakura?.windowControl('minimize')}
              className="w-8 h-7 flex items-center justify-center rounded-md text-slate-400 hover:text-white hover:bg-white/[0.08] transition cursor-pointer"
              aria-label="Minimize"
            >
              <Minus className="w-3.5 h-3.5" />
            </button>
            <button
              onClick={() => window.sakura?.windowControl('maximize')}
              className="w-8 h-7 flex items-center justify-center rounded-md text-slate-400 hover:text-white hover:bg-white/[0.08] transition cursor-pointer"
              aria-label={maximized ? 'Restore' : 'Maximize'}
            >
              {maximized ? <Copy className="w-3 h-3" /> : <Square className="w-3 h-3" />}
            </button>
            <button
              onClick={() => window.sakura?.windowControl('close')}
              className="w-8 h-7 flex items-center justify-center rounded-md text-slate-400 hover:text-white hover:bg-rose-500/80 transition cursor-pointer"
              title="Minimize to tray"
              aria-label="Close to tray"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>
        )}
      </div>
    </header>
  );
};

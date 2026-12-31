import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Brain,
  FileText,
  MessageSquarePlus,
  Presentation,
  Settings,
  Zap,
  Search,
  Activity,
} from 'lucide-react';
import type { AppView } from '../types';

interface Props {
  open: boolean;
  onClose: () => void;
  onNavigate: (view: AppView) => void;
  onNewChat: () => void;
  onQuickPrompt: (prompt: string) => void;
}

export const CommandPalette: React.FC<Props> = ({
  open,
  onClose,
  onNavigate,
  onNewChat,
  onQuickPrompt,
}) => {
  const [query, setQuery] = useState('');
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setTimeout(() => inputRef.current?.focus(), 20);
    }
  }, [open]);

  const actions = useMemo(
    () => [
      { id: 'new-chat', label: 'Start New Conversation', hint: 'Chat', icon: MessageSquarePlus, run: () => onNewChat() },
      { id: 'go-brain', label: 'Open Local Brain & Memory Graph', hint: 'Brain', icon: Brain, run: () => onNavigate('brain') },
      { id: 'go-vault', label: 'Open Markdown Vault', hint: 'Vault', icon: FileText, run: () => onNavigate('vault') },
      { id: 'go-auto', label: 'Open Automations & Reminders', hint: 'Automations', icon: Zap, run: () => onNavigate('automations') },
      { id: 'go-slides', label: 'Open Slide Studio', hint: 'Slides', icon: Presentation, run: () => onNavigate('slides') },
      { id: 'go-settings', label: 'Open Settings & System Console', hint: 'Settings', icon: Settings, run: () => onNavigate('settings') },
      {
        id: 'sys-status',
        label: 'Check Live System Status (CPU & RAM)',
        hint: 'Ask Sakura',
        icon: Activity,
        run: () => onQuickPrompt('What is my current system status and RAM usage?'),
      },
    ],
    [onNavigate, onNewChat, onQuickPrompt]
  );

  const filtered = actions.filter((a) =>
    `${a.label} ${a.hint}`.toLowerCase().includes(query.toLowerCase())
  );

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-50 flex items-start justify-center pt-[14vh] bg-black/55 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg glass-panel rounded-2xl shadow-2xl shadow-black/60 overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-white/[0.08]">
          <Search className="w-4 h-4 text-slate-400" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && filtered[0]) {
                filtered[0].run();
                onClose();
              }
            }}
            placeholder="Jump to a view, tool, or ask Sakura…"
            className="flex-1 bg-transparent text-sm text-white placeholder-slate-500 outline-none"
          />
          <kbd className="font-mono text-[10px] px-1.5 py-0.5 rounded bg-white/[0.07] text-slate-400">
            ESC
          </kbd>
        </div>
        <div className="max-h-80 overflow-y-auto p-2 space-y-0.5">
          {filtered.map((a) => {
            const Icon = a.icon;
            return (
              <button
                key={a.id}
                onClick={() => {
                  a.run();
                  onClose();
                }}
                className="w-full flex items-center justify-between px-3 py-2.5 rounded-xl hover:bg-white/[0.07] text-left transition cursor-pointer group"
              >
                <span className="flex items-center gap-3">
                  <Icon className="w-4 h-4 text-slate-400 group-hover:text-pink-300 transition" />
                  <span className="text-sm text-slate-200">{a.label}</span>
                </span>
                <span className="text-[11px] font-mono text-slate-500">{a.hint}</span>
              </button>
            );
          })}
          {filtered.length === 0 && (
            <button
              onClick={() => {
                if (query.trim()) onQuickPrompt(query.trim());
                onClose();
              }}
              className="w-full px-3 py-3 rounded-xl hover:bg-white/[0.07] text-left text-sm text-pink-200 cursor-pointer"
            >
              Ask Sakura: “{query}”
            </button>
          )}
        </div>
      </div>
    </div>
  );
};

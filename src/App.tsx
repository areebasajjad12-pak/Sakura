import React from 'react';
import {
  Brain,
  FileText,
  MessageSquare,
  Presentation,
  Settings,
  Zap,
  CheckCircle2,
  AlertCircle,
  Info,
} from 'lucide-react';
import { TitleBar } from './components/TitleBar';
import { CommandPalette } from './components/CommandPalette';
import { ChatView } from './views/ChatView';
import { BrainView } from './views/BrainView';
import { VaultView } from './views/VaultView';
import { AutomationsView } from './views/AutomationsView';
const SlidesView = React.lazy(() =>
  import('./views/SlidesView').then((m) => ({ default: m.SlidesView }))
);
import { SettingsView } from './views/SettingsView';
import { HudView } from './views/HudView';
import { useUnifiedAssistantSessionController } from './hooks/useUnifiedAssistantSessionController';
import type { AppView } from './types';

const NAV_ITEMS: Array<{ id: AppView; label: string; icon: React.ComponentType<{ className?: string }> }> = [
  { id: 'chat', label: 'Chat', icon: MessageSquare },
  { id: 'brain', label: 'Brain', icon: Brain },
  { id: 'vault', label: 'Vault', icon: FileText },
  { id: 'automations', label: 'Automate', icon: Zap },
  { id: 'slides', label: 'Slides', icon: Presentation },
];

export default function App() {
  if (typeof window !== 'undefined' && window.location.hash === '#hud') {
    return <HudView />;
  }
  return <MainApp />;
}

function MainApp() {
  const s = useUnifiedAssistantSessionController();

  return (
    <div className="h-screen w-screen overflow-hidden flex flex-col ambient-bg text-slate-100">
      <TitleBar
        health={s.health}
        online={s.online}
        hasGeminiKey={s.hasGeminiKey}
        hotkey={s.config?.hotkey ?? 'Alt+Space'}
        onOpenPalette={() => s.setPaletteOpen(true)}
        onOpenSettings={() => s.setView('settings')}
      />

      <div className="flex-1 flex min-h-0">
        {/* Ambient Dock Rail */}
        <nav className="w-[68px] shrink-0 border-r border-white/[0.06] bg-[#090b12]/70 backdrop-blur-xl flex flex-col items-center py-3 justify-between select-none">
          <div className="flex flex-col items-center gap-1.5 w-full px-1.5">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = s.view === item.id;
              return (
                <button
                  key={item.id}
                  onClick={() => s.setView(item.id)}
                  aria-label={item.label}
                  aria-current={active ? 'page' : undefined}
                  className={`relative w-full py-2.5 rounded-xl flex flex-col items-center gap-1 transition cursor-pointer ${
                    active
                      ? 'bg-white/[0.09] text-white'
                      : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
                  }`}
                >
                  {active && (
                    <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-6 rounded-r-full accent-bg" />
                  )}
                  <Icon className={`w-[18px] h-[18px] ${active ? 'accent-text' : ''}`} />
                  <span className="text-xs font-medium tracking-tight">{item.label}</span>
                </button>
              );
            })}
          </div>

          <div className="flex flex-col items-center gap-1.5 w-full px-1.5">
            <button
              onClick={() => s.setView('settings')}
              aria-label="System settings"
              aria-current={s.view === 'settings' ? 'page' : undefined}
              className={`relative w-full py-2.5 rounded-xl flex flex-col items-center gap-1 transition cursor-pointer ${
                s.view === 'settings'
                  ? 'bg-white/[0.09] text-white'
                  : 'text-slate-400 hover:text-slate-200 hover:bg-white/[0.04]'
              }`}
            >
              {s.view === 'settings' && (
                <span className="absolute left-0 top-1/2 -translate-y-1/2 w-[3px] h-6 rounded-r-full accent-bg" />
              )}
              <Settings className={`w-[18px] h-[18px] ${s.view === 'settings' ? 'accent-text' : ''}`} />
              <span className="text-xs font-medium">System</span>
            </button>
          </div>
        </nav>

        {/* Active View Surface */}
        <main className="flex-1 min-w-0 min-h-0 relative">
          {!s.online && s.bootError && (
            <div className="absolute inset-x-6 top-4 z-30 glass-panel rounded-xl px-4 py-2.5 text-xs text-amber-200 border-amber-400/30">
              Waiting for local Sakura server ({s.bootError}). Make sure it is running on port 4177.
            </div>
          )}

          {s.view === 'chat' && (
            <ChatView
              conversations={s.conversations}
              activeConvId={s.activeConvId}
              messages={s.messages}
              sending={s.sending}
              hasGeminiKey={s.hasGeminiKey}
              routingMode={s.routingMode}
              setRoutingMode={s.setRoutingMode}
              settings={s.settings}
              lastMemories={s.lastMemories}
              lastEngine={s.lastEngine}
              lastModelUsed={s.lastModelUsed}
              lastRouteReason={s.lastRouteReason}
              isSpeaking={s.isSpeaking}
              onHaltVoice={s.haltVoice}
              onSelectConv={s.selectConversation}
              onNewChat={() => void s.startNewChat()}
              onDeleteConv={(id) => void s.deleteConversation(id)}
              onPinConv={(c) => void s.togglePinConversation(c)}
              onSend={(t, att) => void s.sendMessage(t, att)}
              onOpenSettings={() => s.setView('settings')}
              onToast={s.pushToast}
            />
          )}

          {s.view === 'brain' && (
            <BrainView
              onToast={s.pushToast}
              onChanged={() => void s.refreshHealth()}
            />
          )}

          {s.view === 'vault' && (
            <VaultView
              onToast={s.pushToast}
              onChanged={() => void s.refreshHealth()}
            />
          )}

          {s.view === 'automations' && (
            <AutomationsView onToast={s.pushToast} />
          )}

          {s.view === 'slides' && (
            <React.Suspense
              fallback={<div className="p-6 text-xs text-slate-400">Loading Slides Studio…</div>}
            >
              <SlidesView onToast={s.pushToast} />
            </React.Suspense>
          )}

          {s.view === 'settings' && (
            <SettingsView
              health={s.health}
              settings={s.settings}
              hasGeminiKey={s.hasGeminiKey}
              onUpdateSettings={s.updateSettings}
              onRefreshHealth={s.refreshHealth}
              onKeyChanged={s.setHasGeminiKey}
              onToast={s.pushToast}
            />
          )}
        </main>
      </div>

      {/* Command Palette */}
      <CommandPalette
        open={s.paletteOpen}
        onClose={() => s.setPaletteOpen(false)}
        onNavigate={(v) => s.setView(v)}
        onNewChat={() => void s.startNewChat()}
        onQuickPrompt={(p) => void s.sendMessage(p)}
      />

      {/* Toast Stack */}
      <div className="fixed bottom-4 right-4 z-50 flex flex-col gap-2 pointer-events-none">
        {s.toasts.map((t) => (
          <div
            key={t.id}
            className="glass-panel rounded-xl px-3.5 py-2.5 text-xs flex items-center gap-2 shadow-xl shadow-black/40 border-white/10"
          >
            {t.tone === 'success' ? (
              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            ) : t.tone === 'error' ? (
              <AlertCircle className="w-3.5 h-3.5 text-rose-400 shrink-0" />
            ) : (
              <Info className="w-3.5 h-3.5 text-sky-400 shrink-0" />
            )}
            <span className="text-slate-100">{t.title}</span>
          </div>
        ))}
      </div>
    </div>
  );
}

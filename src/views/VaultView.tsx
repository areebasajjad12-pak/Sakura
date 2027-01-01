import React, { useCallback, useEffect, useState } from 'react';
import {
  FileText,
  FolderOpen,
  Plus,
  RefreshCw,
  Save,
  Trash2,
  Eye,
  Edit3,
  Link2,
} from 'lucide-react';
import { api } from '../services/apiClient';
import { MarkdownRenderer } from '../components/MarkdownRenderer';
import { extractTags, extractWikiLinks, slugifyNoteTitle } from '../obsidian/vaultUtils';
import type { VaultNoteMeta } from '../types';

interface Props {
  onToast: (msg: string, tone?: 'info' | 'success' | 'error') => void;
  onChanged: () => void;
}

export const VaultView: React.FC<Props> = ({ onToast, onChanged }) => {
  const [notes, setNotes] = useState<VaultNoteMeta[]>([]);
  const [vaultDir, setVaultDir] = useState('');
  const [indexer, setIndexer] = useState<'go' | 'node'>('node');
  const [elapsedMs, setElapsedMs] = useState(0);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [content, setContent] = useState('');
  const [dirty, setDirty] = useState(false);
  const [viewMode, setViewMode] = useState<'split' | 'edit' | 'preview'>('split');
  const [syncing, setSyncing] = useState(false);

  const loadList = useCallback(async () => {
    try {
      const res = await api.listVaultNotes();
      setNotes(res.notes);
      setVaultDir(res.vaultDir);
      setIndexer(res.indexer);
      setElapsedMs(res.elapsedMs);
      if (!activePath && res.notes.length > 0) {
        const first = res.notes[0].path;
        setActivePath(first);
        const note = await api.readVaultNote(first);
        setContent(note.content);
        setDirty(false);
      }
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Failed to load vault', 'error');
    }
  }, [activePath, onToast]);

  useEffect(() => {
    void loadList();
  }, [loadList]);

  const openNote = async (p: string) => {
    try {
      const res = await api.readVaultNote(p);
      setActivePath(res.path);
      setContent(res.content);
      setDirty(false);
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Could not open note', 'error');
    }
  };

  const saveCurrent = async () => {
    if (!activePath) return;
    try {
      await api.saveVaultNote(activePath, content);
      setDirty(false);
      onToast('Note saved to disk', 'success');
      void loadList();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Save failed', 'error');
    }
  };

  const createNew = async () => {
    const title = `Note ${new Date().toLocaleDateString('en-CA')} ${Math.floor(Math.random() * 90 + 10)}`;
    const fileName = `${slugifyNoteTitle(title)}.md`;
    const body = `# ${title}\n\nWrite your thoughts here. Connect ideas with [[Welcome to Sakura Vault]]. #ideas\n`;
    await api.saveVaultNote(fileName, body);
    setActivePath(fileName);
    setContent(body);
    setDirty(false);
    onToast(`Created ${fileName}`, 'success');
    void loadList();
  };

  const removeCurrent = async () => {
    if (!activePath) return;
    await api.deleteVaultNote(activePath);
    setActivePath(null);
    setContent('');
    setDirty(false);
    onToast('Note deleted', 'info');
    void loadList();
    onChanged();
  };

  const syncToBrain = async () => {
    setSyncing(true);
    try {
      const res = await api.syncVault();
      onToast(`Synced ${res.indexed} vault note(s) into local brain`, 'success');
      onChanged();
    } catch (err) {
      onToast(err instanceof Error ? err.message : 'Sync failed', 'error');
    } finally {
      setSyncing(false);
    }
  };

  const linkExternalVault = async () => {
    if (!window.sakura?.pickFolder) {
      onToast('Folder picker requires the desktop Electron app.', 'info');
      return;
    }
    const picked = await window.sakura.pickFolder();
    if (!picked) return;
    await api.updateSettings({ externalVaultPath: picked });
    onToast(`Linked Obsidian folder: ${picked}`, 'success');
    setActivePath(null);
    void loadList();
  };

  const wikiLinks = extractWikiLinks(content);
  const tags = extractTags(content);

  return (
    <div className="flex h-full min-h-0">
      {/* Note List Sidebar */}
      <aside className="w-64 shrink-0 border-r border-white/[0.06] bg-black/20 flex flex-col min-h-0">
        <div className="p-3 space-y-2 border-b border-white/[0.06]">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold text-white flex items-center gap-1.5">
              <FileText className="w-3.5 h-3.5 accent-text" /> Markdown Vault
            </span>
            <span className="text-xs font-mono text-slate-400">
              {indexer.toUpperCase()} {elapsedMs}ms
            </span>
          </div>
          <div className="flex gap-1.5">
            <button
              onClick={() => void createNew()}
              className="flex-1 h-8 rounded-lg accent-bg text-white text-xs font-medium flex items-center justify-center gap-1 hover:brightness-110 cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" /> New Note
            </button>
            <button
              onClick={() => void syncToBrain()}
              disabled={syncing}
              title="Index all vault notes into local brain memory" aria-label="Index all vault notes into local brain memory"
              className="h-8 px-2.5 rounded-lg bg-white/[0.06] hover:bg-white/[0.12] text-slate-200 flex items-center gap-1 text-xs cursor-pointer"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${syncing ? 'animate-spin' : ''}`} />
              Sync
            </button>
          </div>
        </div>

        <div className="flex-1 overflow-y-auto p-2 space-y-0.5">
          {notes.map((n) => {
            const active = n.path === activePath;
            return (
              <button
                key={n.path}
                onClick={() => void openNote(n.path)}
                className={`w-full text-left px-2.5 py-2 rounded-xl transition cursor-pointer ${
                  active
                    ? 'bg-white/[0.09] text-white border border-white/[0.08]'
                    : 'text-slate-400 hover:bg-white/[0.04] hover:text-slate-200 border border-transparent'
                }`}
              >
                <div className="text-xs font-medium truncate">{n.title}</div>
                <div className="text-xs font-mono text-slate-400 truncate mt-0.5">{n.path}</div>
              </button>
            );
          })}
        </div>

        <div className="p-2.5 border-t border-white/[0.06] space-y-1.5">
          <button
            onClick={() => void linkExternalVault()}
            className="w-full h-8 px-2.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/[0.06] text-xs text-slate-300 flex items-center justify-center gap-1.5 cursor-pointer"
          >
            <FolderOpen className="w-3.5 h-3.5" /> Link Obsidian Vault
          </button>
          {vaultDir && (
            <button
              onClick={() => window.sakura?.openPath(vaultDir)}
              className="w-full text-xs font-mono text-slate-400 hover:text-slate-300 truncate text-center cursor-pointer"
              title={vaultDir}
            >
              {vaultDir}
            </button>
          )}
        </div>
      </aside>

      {/* Editor + Preview */}
      <div className="flex-1 flex flex-col min-w-0 min-h-0">
        {activePath ? (
          <>
            <div className="h-12 shrink-0 px-4 border-b border-white/[0.06] flex items-center justify-between gap-3">
              <div className="flex items-center gap-2 min-w-0">
                <span className="text-sm font-medium text-white truncate">{activePath}</span>
                {dirty && <span className="w-2 h-2 rounded-full bg-amber-400 shrink-0" title="Unsaved changes" />}
              </div>
              <div className="flex items-center gap-2 shrink-0">
                <div className="flex p-0.5 rounded-lg bg-white/[0.05] border border-white/[0.06] text-xs">
                  <button
                    onClick={() => setViewMode('edit')}
                    className={`px-2 py-1 rounded-md cursor-pointer ${viewMode === 'edit' ? 'bg-white/10 text-white' : 'text-slate-400'}`}
                    title="Edit" aria-label="Edit"
                  >
                    <Edit3 className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => setViewMode('split')}
                    className={`px-2 py-1 rounded-md cursor-pointer ${viewMode === 'split' ? 'bg-white/10 text-white' : 'text-slate-400'}`}
                  >
                    Split
                  </button>
                  <button
                    onClick={() => setViewMode('preview')}
                    className={`px-2 py-1 rounded-md cursor-pointer ${viewMode === 'preview' ? 'bg-white/10 text-white' : 'text-slate-400'}`}
                    title="Preview" aria-label="Preview"
                  >
                    <Eye className="w-3.5 h-3.5" />
                  </button>
                </div>
                <button
                  onClick={() => void saveCurrent()}
                  className="h-8 px-3 rounded-lg accent-bg text-white text-xs font-medium flex items-center gap-1.5 cursor-pointer"
                >
                  <Save className="w-3.5 h-3.5" /> Save
                </button>
                <button
                  onClick={() => void removeCurrent()}
                  className="h-8 w-8 rounded-lg bg-white/[0.05] hover:bg-rose-500/20 text-slate-400 hover:text-rose-300 flex items-center justify-center cursor-pointer"
                  title="Delete note" aria-label="Delete note"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </div>
            </div>

            <div className="flex-1 flex min-h-0">
              {(viewMode === 'edit' || viewMode === 'split') && (
                <textarea
                  value={content}
                  onChange={(e) => {
                    setContent(e.target.value);
                    setDirty(true);
                  }}
                  onKeyDown={(e) => {
                    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                      e.preventDefault();
                      void saveCurrent();
                    }
                  }}
                  className="flex-1 resize-none bg-[#090b13]/60 p-5 font-mono text-[13px] leading-relaxed text-slate-200 outline-none border-r border-white/[0.06]"
                  placeholder="# Start writing in Markdown…"
                />
              )}
              {(viewMode === 'preview' || viewMode === 'split') && (
                <div className="flex-1 overflow-y-auto p-6">
                  <MarkdownRenderer content={content} />
                </div>
              )}
            </div>

            {(wikiLinks.length > 0 || tags.length > 0) && (
              <div className="px-4 py-2 border-t border-white/[0.06] flex flex-wrap items-center gap-2 text-xs bg-black/20">
                {wikiLinks.map((lnk) => (
                  <span key={lnk} className="flex items-center gap-1 px-2 py-0.5 rounded-full bg-pink-500/12 border border-pink-400/25 text-pink-200">
                    <Link2 className="w-3 h-3" /> {lnk}
                  </span>
                ))}
                {tags.map((t) => (
                  <span key={t} className="text-slate-400 font-mono">#{t}</span>
                ))}
              </div>
            )}
          </>
        ) : (
          <div className="flex-1 flex flex-col items-center justify-center text-slate-400 text-sm gap-3">
            <FileText className="w-8 h-8 opacity-40" />
            <p>Select a note or create a new Markdown file.</p>
          </div>
        )}
      </div>
    </div>
  );
};

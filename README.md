# Sakura — Personal Ambient AI Operating System

Sakura is a local-first, polished desktop AI assistant built with **React + Electron + Express/SQLite + optional Go API Engine**, powered by **Google Gemini**.

It is designed for everyday desktop use on **Windows** and **Linux**: persistent local brain memory, Obsidian-compatible Markdown Vault, encrypted AES-256-GCM secret/token storage, safe desktop automations & reminders, voice input/output, slide deck studio, system tray presence, and a global `Alt+Space` summon hotkey.

## Architecture

```
Sakura/
├── electron/                    # Desktop shell (Electron main + typed preload IPC)
│   ├── main.ts                  # Frameless window, tray, global hotkey, spawns servers
│   └── preload.ts               # Context-isolated window.sakura bridge
├── server/                      # Local Express assistant backend (127.0.0.1:4177)
│   ├── server.ts                # Session-token-protected REST API + tool dispatcher
│   ├── server_db.ts             # Persistent SQLite DB via sql.js (zero native builds)
│   ├── server_memory.ts         # Hybrid BM25 + cosine vector memory & vault indexer
│   ├── crypto_vault.ts          # AES-256-GCM local secret & API key encryption
│   └── gemini_proxy.ts          # Gemini REST proxy, auto-routing, tool calls, embeddings
├── server-golang/               # Optional pure-Go API engine (127.0.0.1:4188)
│   ├── go.mod                   # Zero external CGO deps (cross-compiles Win/Linux)
│   └── main.go                  # Fast concurrent vault indexer & BM25/cosine re-ranker
├── src/                         # React 19 + TypeScript + Tailwind v4 ambient OS UI
│   ├── App.tsx                  # Dock shell, command palette, toasts
│   ├── components/              # TitleBar, AmbientOrb, MarkdownRenderer, MemoryGraph
│   ├── hooks/                   # useUnifiedAssistantSessionController, useAutoModelRouter
│   ├── services/                # apiClient, hybridVectorSearchEngine
│   ├── layer2_logic/            # voiceSync (STT/TTS), toolRegistry
│   ├── obsidian/                # Wiki-link & tag helpers
│   ├── slidesStudio/            # Standalone HTML deck exporter
│   └── views/                   # Chat, Brain, Vault, Automations, Slides, Settings
└── scripts/                     # Dev launcher, Go builder, procedural PNG/SVG icon gen
```

## Quick Start (Local Development)

```bash
npm install
npm run build:go    # Optional: builds the high-speed Go API engine if Go is installed
npm run dev         # Starts Vite, compiles Electron + Express, launches Sakura window
```

### First-Run Setup
1. Open **System (Settings)** in the bottom-left dock.
2. Paste your **Gemini API key** and click **Save Encrypted** (stored with AES-256-GCM in your local user data folder, never in browser `localStorage`).
3. Click **Test Connection** or **Fetch Models** to verify and pick your preferred Gemini models.
4. Even without an API key, Sakura runs in local-first mode for system telemetry, explicit memory storage, Vault notes, reminders, and automations.

## Where Your Data Is Stored

Everything lives locally on your machine under Electron's `userData` directory:
- **Windows:** `%APPDATA%\sakura-ambient-os\`
- **Linux:** `~/.config/sakura-ambient-os/`

Files inside:
- `sakura.db` — SQLite database (conversations, messages, memories, automations, reminders, encrypted tokens, slides, settings)
- `.sakura.key.enc` — local 256-bit AES key wrapped by OS safe storage (DPAPI on Windows, Keychain on macOS, libsecret/kwallet on Linux) via Electron `safeStorage`. A legacy plaintext `.sakura.key` from older versions is migrated automatically on first run and then deleted; the key itself does not change, so stored tokens keep working. Running the standalone server without Electron falls back to the legacy plaintext key file (dev/headless only) and cannot read a wrapped key.
- `vault/` — plain `.md` Markdown notes (Obsidian-compatible; you can also link an external Obsidian Vault folder in the Vault tab)

## Build & Package for Windows and Linux

```bash
# Typecheck + build frontend, Electron, Express server, icons, and Go binary
npm run build

# Build Windows installer (NSIS) + Portable .exe -> release/
npm run dist:win

# Cross-compile Go binary for Linux & build AppImage + .deb -> release/
npm run dist:linux
```

> **Note:** On Windows, building Linux `.deb` packages natively works best inside Linux/WSL or CI (`ubuntu-latest`); `npm run build:go:linux` cross-compiles the Go engine cleanly from Windows with `CGO_ENABLED=0`.

## Shortcuts & Daily Use
- `Alt+Space` — Global summon / hide Sakura from anywhere on your desktop
- `Ctrl+K` — Open Command Palette
- `Ctrl+S` — Save active Markdown note in Vault
- Closing the window hides Sakura to the system tray (right-click tray icon → **Quit Sakura** to fully exit).

import { app, BrowserWindow, Tray, Menu, globalShortcut, ipcMain, Notification, shell, dialog, clipboard, nativeImage, desktopCapturer, screen, safeStorage } from 'electron';
import { spawn, ChildProcess } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { startSakuraServer, SakuraServerHandle } from '../server/server';

let mainWindow: BrowserWindow | null = null;
let hudWindow: BrowserWindow | null = null;
let tray: Tray | null = null;
let serverHandle: SakuraServerHandle | null = null;
let goProcess: ChildProcess | null = null;
let isQuitting = false;
let clipboardWatcherEnabled = false;
let clipboardTimer: NodeJS.Timeout | null = null;
let lastClipboardText = '';
const clipboardHistory: Array<{ id: string; text: string; copiedAt: number }> = [];
const CLIPBOARD_MAX = 10;
const sessionToken = crypto.randomBytes(24).toString('hex');
const EXPRESS_PORT = Number(process.env.SAKURA_PORT || 4177);
const GO_PORT = Number(process.env.SAKURA_GO_PORT || 4188);

function resolveIconPath(): string {
  const candidates = [
    path.join(process.resourcesPath || '', 'icon.png'),
    path.join(app.getAppPath(), 'build', 'icon.png'),
    path.join(__dirname, '..', '..', 'build', 'icon.png'),
  ];
  return candidates.find((p) => p && fs.existsSync(p)) ?? '';
}

function resolveGoBinary(): string | null {
  const binName =
    process.platform === 'win32'
      ? 'sakura-go-windows-amd64.exe'
      : `sakura-go-linux-${process.arch === 'arm64' ? 'arm64' : 'amd64'}`;

  const candidates = [
    path.join(process.resourcesPath || '', 'go-server', binName),
    path.join(app.getAppPath(), 'server-golang', 'bin', binName),
    path.join(__dirname, '..', '..', 'server-golang', 'bin', binName),
  ];
  return candidates.find((p) => fs.existsSync(p)) ?? null;
}

function startGoEngine(vaultDir: string): string | null {
  const bin = resolveGoBinary();
  if (!bin) {
    console.log('[electron] Go engine binary not found — Express server handles search & vault indexing directly.');
    return null;
  }
  try {
    goProcess = spawn(bin, ['-port', String(GO_PORT), '-token', sessionToken, '-vault', vaultDir], {
      stdio: ['ignore', 'pipe', 'pipe'],
      windowsHide: true,
    });
    goProcess.stdout?.on('data', (d) => console.log(String(d).trim()));
    goProcess.stderr?.on('data', (d) => console.log(String(d).trim()));
    goProcess.on('exit', () => {
      goProcess = null;
      serverHandle?.setGoUrl(null);
    });
    return `http://127.0.0.1:${GO_PORT}`;
  } catch (err) {
    console.warn('[electron] Could not spawn Go engine:', err);
    return null;
  }
}

function showNotification(title: string, body: string) {
  if (Notification.isSupported()) {
    const n = new Notification({
      title,
      body,
      icon: resolveIconPath() || undefined,
    });
    n.on('click', () => {
      showWindow();
    });
    n.show();
  }
}

function showWindow() {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  mainWindow.show();
  mainWindow.focus();
}

function createWindow() {
  const iconPath = resolveIconPath();
  mainWindow = new BrowserWindow({
    width: 1320,
    height: 840,
    minWidth: 960,
    minHeight: 620,
    frame: false,
    backgroundColor: '#08090f',
    title: 'Sakura — Ambient OS',
    icon: iconPath || undefined,
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  mainWindow.once('ready-to-show', () => {
    mainWindow?.show();
  });

  mainWindow.on('maximize', () => {
    mainWindow?.webContents.send('sakura:window-state', { maximized: true });
  });
  mainWindow.on('unmaximize', () => {
    mainWindow?.webContents.send('sakura:window-state', { maximized: false });
  });

  mainWindow.on('close', (event) => {
    if (!isQuitting && tray) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void mainWindow.loadURL(devUrl);
  } else {
    void mainWindow.loadFile(path.join(__dirname, '..', '..', 'dist', 'index.html'));
  }
}

const HUD_WIDTH = 640;
const HUD_DEFAULT_HEIGHT = 92;

function positionHudWindow() {
  if (!hudWindow) return;
  const primary = screen.getPrimaryDisplay();
  const { x, y, width } = primary.workArea;
  hudWindow.setPosition(Math.round(x + (width - HUD_WIDTH) / 2), y + 40);
}

function createHudWindow() {
  hudWindow = new BrowserWindow({
    width: HUD_WIDTH,
    height: HUD_DEFAULT_HEIGHT,
    frame: false,
    transparent: true,
    alwaysOnTop: true,
    resizable: false,
    skipTaskbar: true,
    hasShadow: false,
    show: false,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  hudWindow.setAlwaysOnTop(true, 'floating');
  positionHudWindow();

  hudWindow.on('close', (event) => {
    if (!isQuitting) {
      event.preventDefault();
      hudWindow?.hide();
    }
  });

  const devUrl = process.env.VITE_DEV_SERVER_URL;
  if (devUrl) {
    void hudWindow.loadURL(`${devUrl}#hud`);
  } else {
    void hudWindow.loadFile(path.join(__dirname, '..', '..', 'dist', 'index.html'), { hash: 'hud' });
  }
}

let lastHudToggleAt = 0;

function showHudWindow() {
  if (!hudWindow) createHudWindow();
  if (!hudWindow) return;
  positionHudWindow();
  hudWindow.show();
  hudWindow.moveTop();
  hudWindow.focus();
  hudWindow.webContents.send('sakura:hud-show');
}

function toggleHudWindow() {
  const now = Date.now();
  if (now - lastHudToggleAt < 180) return;
  lastHudToggleAt = now;
  if (!hudWindow) {
    showHudWindow();
    return;
  }
  if (hudWindow.isVisible()) {
    hudWindow.hide();
  } else {
    showHudWindow();
  }
}

async function capturePrimaryScreen(): Promise<{
  dataUrl: string;
  base64: string;
  mimeType: string;
  width: number;
  height: number;
} | null> {
  const wasHudVisible = Boolean(hudWindow?.isVisible());
  if (wasHudVisible) {
    hudWindow?.hide();
    await new Promise((r) => setTimeout(r, 90));
  }
  try {
    const primary = screen.getPrimaryDisplay();
    const scale = Math.min(1, 1280 / Math.max(1, primary.size.width));
    const targetW = Math.round(primary.size.width * scale);
    const targetH = Math.round(primary.size.height * scale);
    const sources = await desktopCapturer.getSources({
      types: ['screen'],
      thumbnailSize: { width: Math.max(640, targetW), height: Math.max(360, targetH) },
    });
    const source =
      sources.find((s) => s.display_id === String(primary.id)) ?? sources[0];
    if (!source || source.thumbnail.isEmpty()) return null;

    let img = source.thumbnail;
    const sz = img.getSize();
    if (sz.width > 1280) {
      img = img.resize({ width: 1280, quality: 'good' });
    }
    const finalSize = img.getSize();
    const jpeg = img.toJPEG(82);
    const base64 = jpeg.toString('base64');
    return {
      dataUrl: `data:image/jpeg;base64,${base64}`,
      base64,
      mimeType: 'image/jpeg',
      width: finalSize.width,
      height: finalSize.height,
    };
  } catch (err) {
    console.warn('[electron] Screen capture failed:', err);
    return null;
  } finally {
    if (wasHudVisible) {
      hudWindow?.show();
    }
  }
}

function looksLikeSecret(text: string): boolean {
  const t = text.trim();
  if (!t) return true;
  // Single token (no whitespace) that looks like an API key, token, or password
  if (!/\s/.test(t)) {
    if (/^(sk-|AIza|ghp_|gho_|github_pat_|AKIA|xox[baprs]-|eyJ)/i.test(t)) return true;
    if (t.length >= 20 && /[A-Za-z]/.test(t) && /[0-9]/.test(t) && /[^A-Za-z0-9]/.test(t)) return true;
    if (t.length >= 32 && /^[A-Za-z0-9_\-+/=]+$/.test(t)) return true;
  }
  return false;
}

function recordClipboardText(raw: string): boolean {
  const text = raw.trim();
  if (!text || text.length > 8000 || text === lastClipboardText || looksLikeSecret(text)) {
    return false;
  }
  lastClipboardText = text;
  // Deduplicate if already present in ring buffer
  const existingIdx = clipboardHistory.findIndex((i) => i.text === text);
  if (existingIdx >= 0) clipboardHistory.splice(existingIdx, 1);
  clipboardHistory.unshift({ id: crypto.randomUUID(), text, copiedAt: Date.now() });
  if (clipboardHistory.length > CLIPBOARD_MAX) {
    clipboardHistory.length = CLIPBOARD_MAX;
  }
  return true;
}

async function setClipboardWatcher(enabled: boolean) {
  clipboardWatcherEnabled = enabled;
  if (clipboardTimer) {
    clearInterval(clipboardTimer);
    clipboardTimer = null;
  }
  if (enabled) {
    // Seed lastClipboardText so enabling doesn't immediately re-capture stale secret
    lastClipboardText = (await clipboard.readText()).trim();
    clipboardTimer = setInterval(() => {
      // Electron 45: clipboard.readText() is async.
      clipboard
        .readText()
        .then((current) => recordClipboardText(current))
        .catch(() => {
          // Ignore transient clipboard lock errors
        });
    }, 1200);
  }
}

async function getSafeClipboardPayload() {
  const current = await clipboard.readText();
  recordClipboardText(current);
  return {
    latest: clipboardHistory[0] ?? null,
    history: [...clipboardHistory],
  };
}

function createTray() {
  const iconPath = resolveIconPath();
  const img = iconPath ? nativeImage.createFromPath(iconPath).resize({ width: 18, height: 18 }) : nativeImage.createEmpty();
  tray = new Tray(img);
  tray.setToolTip('Sakura — Personal Ambient OS');
  const menu = Menu.buildFromTemplate([
    { label: 'Toggle Mini-HUD (Alt+Space)', click: () => toggleHudWindow() },
    {
      label: 'Capture Screen (Ctrl+Shift+S)',
      click: async () => {
        const cap = await capturePrimaryScreen();
        showHudWindow();
        if (cap) hudWindow?.webContents.send('sakura:hud-capture', cap);
      },
    },
    {
      label: 'Clipboard Quick-Capture (Ctrl+Shift+V)',
      click: async () => {
        const payload = await getSafeClipboardPayload();
        showHudWindow();
        hudWindow?.webContents.send('sakura:hud-clipboard', payload);
      },
    },
    { label: 'Open Full App', click: () => showWindow() },
    { type: 'separator' },
    { label: 'Open Data Folder', click: () => serverHandle && void shell.openPath(serverHandle.dataDir) },
    { type: 'separator' },
    {
      label: 'Quit Sakura',
      click: () => {
        isQuitting = true;
        app.quit();
      },
    },
  ]);
  tray.setContextMenu(menu);
  tray.on('double-click', () => showWindow());
  tray.on('click', () => {
    toggleHudWindow();
  });
}

function registerIpc() {
  ipcMain.handle('sakura:get-config', () => ({
    serverUrl: serverHandle?.url ?? `http://127.0.0.1:${EXPRESS_PORT}`,
    goUrl: goProcess ? `http://127.0.0.1:${GO_PORT}` : null,
    token: sessionToken,
    dataDir: serverHandle?.dataDir ?? app.getPath('userData'),
    vaultDir: serverHandle?.vaultDir ?? '',
    platform: process.platform,
    appVersion: app.getVersion(),
    hotkey: process.platform === 'darwin' ? 'Option+Space' : 'Alt+Space',
  }));

  ipcMain.handle('sakura:window-control', (_e, action: 'minimize' | 'maximize' | 'close') => {
    if (!mainWindow) return;
    if (action === 'minimize') mainWindow.minimize();
    else if (action === 'maximize') {
      if (mainWindow.isMaximized()) mainWindow.unmaximize();
      else mainWindow.maximize();
    } else if (action === 'close') {
      mainWindow.hide();
    }
  });

  ipcMain.handle('sakura:quit', () => {
    isQuitting = true;
    app.quit();
  });

  ipcMain.handle('sakura:notify', (_e, payload: { title: string; body: string }) => {
    showNotification(payload.title, payload.body);
    return true;
  });

  ipcMain.handle('sakura:open-external', async (_e, url: string) => {
    if (!/^https?:\/\//i.test(url)) return false;
    await shell.openExternal(url);
    return true;
  });

  ipcMain.handle('sakura:open-path', async (_e, targetPath: string) => {
    if (!targetPath || !fs.existsSync(targetPath)) return false;
    const err = await shell.openPath(targetPath);
    return err === '';
  });

  ipcMain.handle('sakura:pick-folder', async () => {
    if (!mainWindow) return null;
    const res = await dialog.showOpenDialog(mainWindow, {
      title: 'Select Obsidian Vault or Notes Folder',
      properties: ['openDirectory'],
    });
    return res.canceled ? null : res.filePaths[0] ?? null;
  });

  ipcMain.handle('sakura:save-file', async (_e, opts: { defaultName: string; content: string; filters?: Array<{ name: string; extensions: string[] }> }) => {
    if (!mainWindow) return null;
    const res = await dialog.showSaveDialog(mainWindow, {
      defaultPath: opts.defaultName,
      filters: opts.filters ?? [{ name: 'All Files', extensions: ['*'] }],
    });
    if (res.canceled || !res.filePath) return null;
    fs.writeFileSync(res.filePath, opts.content, 'utf8');
    return res.filePath;
  });

  ipcMain.handle('sakura:clipboard-read', () => clipboard.readText());
  ipcMain.handle('sakura:clipboard-write', async (_e, text: string) => {
    await clipboard.writeText(text);
    return true;
  });

  ipcMain.handle('sakura:system-info', () => ({
    hostname: os.hostname(),
    platform: os.platform(),
    arch: os.arch(),
    release: os.release(),
    totalMemGB: Math.round((os.totalmem() / 1024 ** 3) * 100) / 100,
    freeMemGB: Math.round((os.freemem() / 1024 ** 3) * 100) / 100,
    cpuCores: os.cpus().length,
    uptimeHours: Math.round((os.uptime() / 3600) * 10) / 10,
  }));

  ipcMain.handle('sakura:set-auto-launch', (_e, enabled: boolean) => {
    try {
      app.setLoginItemSettings({ openAtLogin: enabled });
      return true;
    } catch {
      return false;
    }
  });

  ipcMain.handle('sakura:capture-screen', () => capturePrimaryScreen());

  ipcMain.handle('sakura:hud-resize', (_e, height: number) => {
    if (!hudWindow) return;
    const clamped = Math.max(88, Math.min(540, Math.round(height)));
    hudWindow.setContentSize(HUD_WIDTH, clamped);
  });

  ipcMain.handle('sakura:hud-hide', () => {
    hudWindow?.hide();
  });

  ipcMain.handle('sakura:open-main', () => {
    if (hudWindow?.isVisible()) hudWindow.hide();
    showWindow();
  });

  ipcMain.handle('sakura:set-clipboard-watcher', async (_e, enabled: boolean) => {
    await setClipboardWatcher(Boolean(enabled));
    return clipboardWatcherEnabled;
  });

  ipcMain.handle('sakura:get-clipboard-history', () => getSafeClipboardPayload());
}

// Single-instance lock so everyday desktop use brings existing Sakura window forward
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    showWindow();
  });

  app.whenReady().then(async () => {
    const dataDir = process.env.SAKURA_DATA_DIR || app.getPath('userData');
    serverHandle = await startSakuraServer({
      port: EXPRESS_PORT,
      dataDir,
      token: sessionToken,
      onNotify: showNotification,
      // Vault key wrapped by OS safe storage (DPAPI on Windows);
      // migrates a legacy plaintext .sakura.key on first run.
      vaultKeyProtector: {
        isAvailable: () => safeStorage.isEncryptionAvailable(),
        encryptString: (plain) => safeStorage.encryptString(plain),
        decryptString: (encrypted) => safeStorage.decryptString(encrypted),
      },
    });

    const goUrl = startGoEngine(serverHandle.vaultDir);
    if (goUrl) serverHandle.setGoUrl(goUrl);

    registerIpc();
    createWindow();
    createHudWindow();
    createTray();

    // Alt+Space toggles the floating Mini-HUD overlay
    try {
      globalShortcut.register('Alt+Space', () => {
        toggleHudWindow();
      });
    } catch {
      // Ignore if OS already claimed hotkey
    }

    // Ctrl+Shift+S captures primary screen and pops up Mini-HUD with attachment
    try {
      globalShortcut.register('CommandOrControl+Shift+S', () => {
        void (async () => {
          const cap = await capturePrimaryScreen();
          showHudWindow();
          if (cap) {
            setTimeout(() => hudWindow?.webContents.send('sakura:hud-capture', cap), 60);
          }
        })();
      });
    } catch {
      // Ignore if OS already claimed hotkey
    }

    // Ctrl+Shift+V opens Mini-HUD with clipboard quick-capture actions
    try {
      globalShortcut.register('CommandOrControl+Shift+V', async () => {
        const payload = await getSafeClipboardPayload();
        showHudWindow();
        setTimeout(() => hudWindow?.webContents.send('sakura:hud-clipboard', payload), 60);
      });
    } catch {
      // Ignore if OS already claimed hotkey
    }

    app.on('activate', () => {
      if (BrowserWindow.getAllWindows().length === 0) createWindow();
      else showWindow();
    });
  });

  app.on('before-quit', async () => {
    isQuitting = true;
    globalShortcut.unregisterAll();
    if (clipboardTimer) {
      clearInterval(clipboardTimer);
      clipboardTimer = null;
    }
    if (goProcess && !goProcess.killed) {
      goProcess.kill();
      goProcess = null;
    }
    if (serverHandle) {
      await serverHandle.close();
      serverHandle = null;
    }
  });

  app.on('window-all-closed', () => {
    // Keep alive in system tray for ambient OS behavior
    if (process.platform === 'darwin' && !isQuitting) return;
    if (!tray) app.quit();
  });
}

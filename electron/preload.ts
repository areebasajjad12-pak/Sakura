import { contextBridge, ipcRenderer } from 'electron';

export interface SakuraBridgeConfig {
  serverUrl: string;
  goUrl: string | null;
  token: string;
  dataDir: string;
  vaultDir: string;
  platform: NodeJS.Platform;
  appVersion: string;
  hotkey: string;
}

export interface ScreenCapturePayload {
  dataUrl: string;
  base64: string;
  mimeType: string;
  width: number;
  height: number;
}

export interface ClipboardHistoryItem {
  id: string;
  text: string;
  copiedAt: number;
}

export interface ClipboardPayload {
  latest: ClipboardHistoryItem | null;
  history: ClipboardHistoryItem[];
}

const api = {
  getConfig: (): Promise<SakuraBridgeConfig> => ipcRenderer.invoke('sakura:get-config'),
  windowControl: (action: 'minimize' | 'maximize' | 'close'): Promise<void> =>
    ipcRenderer.invoke('sakura:window-control', action),
  quit: (): Promise<void> => ipcRenderer.invoke('sakura:quit'),
  notify: (title: string, body: string): Promise<boolean> =>
    ipcRenderer.invoke('sakura:notify', { title, body }),
  openExternal: (url: string): Promise<boolean> => ipcRenderer.invoke('sakura:open-external', url),
  openPath: (targetPath: string): Promise<boolean> => ipcRenderer.invoke('sakura:open-path', targetPath),
  pickFolder: (): Promise<string | null> => ipcRenderer.invoke('sakura:pick-folder'),
  saveFile: (opts: {
    defaultName: string;
    content: string;
    filters?: Array<{ name: string; extensions: string[] }>;
  }): Promise<string | null> => ipcRenderer.invoke('sakura:save-file', opts),
  readClipboard: (): Promise<string> => ipcRenderer.invoke('sakura:clipboard-read'),
  writeClipboard: (text: string): Promise<boolean> => ipcRenderer.invoke('sakura:clipboard-write', text),
  getSystemInfo: (): Promise<Record<string, unknown>> => ipcRenderer.invoke('sakura:system-info'),
  setAutoLaunch: (enabled: boolean): Promise<boolean> => ipcRenderer.invoke('sakura:set-auto-launch', enabled),
  captureScreen: (): Promise<ScreenCapturePayload | null> => ipcRenderer.invoke('sakura:capture-screen'),
  hudResize: (height: number): Promise<void> => ipcRenderer.invoke('sakura:hud-resize', height),
  hudHide: (): Promise<void> => ipcRenderer.invoke('sakura:hud-hide'),
  openMainWindow: (): Promise<void> => ipcRenderer.invoke('sakura:open-main'),
  onWindowState: (cb: (state: { maximized: boolean }) => void) => {
    const handler = (_e: unknown, state: { maximized: boolean }) => cb(state);
    ipcRenderer.on('sakura:window-state', handler);
    return () => ipcRenderer.removeListener('sakura:window-state', handler);
  },
  onHudShow: (cb: () => void) => {
    const handler = () => cb();
    ipcRenderer.on('sakura:hud-show', handler);
    return () => ipcRenderer.removeListener('sakura:hud-show', handler);
  },
  onHudCapture: (cb: (capture: ScreenCapturePayload) => void) => {
    const handler = (_e: unknown, capture: ScreenCapturePayload) => cb(capture);
    ipcRenderer.on('sakura:hud-capture', handler);
    return () => ipcRenderer.removeListener('sakura:hud-capture', handler);
  },
  setClipboardWatcher: (enabled: boolean): Promise<boolean> =>
    ipcRenderer.invoke('sakura:set-clipboard-watcher', enabled),
  getClipboardHistory: (): Promise<ClipboardPayload> =>
    ipcRenderer.invoke('sakura:get-clipboard-history'),
  onHudClipboard: (cb: (payload: ClipboardPayload) => void) => {
    const handler = (_e: unknown, payload: ClipboardPayload) => cb(payload);
    ipcRenderer.on('sakura:hud-clipboard', handler);
    return () => ipcRenderer.removeListener('sakura:hud-clipboard', handler);
  },
};

contextBridge.exposeInMainWorld('sakura', api);

import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import http from 'node:http';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const isWin = process.platform === 'win32';
const npmBin = isWin ? 'npm.cmd' : 'npm';
const npxBin = isWin ? 'npx.cmd' : 'npx';

function waitForUrl(url, timeoutMs = 20000) {
  const start = Date.now();
  return new Promise((resolve, reject) => {
    const check = () => {
      const req = http.get(url, (res) => {
        res.resume();
        resolve();
      });
      req.on('error', () => {
        if (Date.now() - start > timeoutMs) {
          reject(new Error(`Timed out waiting for ${url}`));
        } else {
          setTimeout(check, 250);
        }
      });
    };
    check();
  });
}

// 1. Ensure icons exist
if (!fs.existsSync(path.join(root, 'build', 'icon.png'))) {
  spawnSync(process.execPath, [path.join(root, 'scripts', 'generate-icons.mjs')], { cwd: root, stdio: 'inherit' });
}

// 2. Compile Electron + Express server
console.log('[dev] Compiling Electron & local server...');
const tscRes = spawnSync(npxBin, ['tsc', '-p', 'tsconfig.electron.json'], {
  cwd: root,
  stdio: 'inherit',
  shell: isWin,
});
if (tscRes.status !== 0) {
  process.exit(tscRes.status ?? 1);
}

// 3. Start Vite dev server
console.log('[dev] Starting Vite renderer server...');
const vite = spawn(npxBin, ['vite'], {
  cwd: root,
  stdio: 'inherit',
  shell: isWin,
});

// 4. Launch Electron once Vite is ready
let electronProc = null;
function shutdown() {
  if (electronProc && !electronProc.killed) electronProc.kill();
  if (vite && !vite.killed) vite.kill();
  process.exit(0);
}
process.on('SIGINT', shutdown);
process.on('SIGTERM', shutdown);

try {
  await waitForUrl('http://127.0.0.1:5173', 25000);
  console.log('[dev] Vite ready — launching Sakura desktop window...');
  electronProc = spawn(npxBin, ['electron', '.'], {
    cwd: root,
    stdio: 'inherit',
    shell: isWin,
    env: {
      ...process.env,
      VITE_DEV_SERVER_URL: 'http://127.0.0.1:5173',
      NODE_ENV: 'development',
    },
  });
  electronProc.on('exit', (code) => {
    if (vite && !vite.killed) vite.kill();
    process.exit(code ?? 0);
  });
} catch (err) {
  console.error('[dev] Failed to start:', err.message);
  shutdown();
}

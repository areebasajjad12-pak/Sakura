import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const goDir = path.join(root, 'server-golang');
const binDir = path.join(goDir, 'bin');
const crossLinux = process.argv.includes('--linux');

// Check if Go is installed
const goCheck = spawnSync('go', ['version'], { encoding: 'utf8' });
if (goCheck.status !== 0) {
  console.log('[build-go] Go toolchain not found — skipping optional Go engine build (Express fallback remains active).');
  process.exit(0);
}

fs.mkdirSync(binDir, { recursive: true });

function buildTarget(goos, goarch, outName) {
  const outPath = path.join(binDir, outName);
  console.log(`[build-go] Building ${outName} (${goos}/${goarch})...`);
  const res = spawnSync('go', ['build', '-ldflags=-s -w', '-o', outPath, '.'], {
    cwd: goDir,
    stdio: 'inherit',
    env: {
      ...process.env,
      GOOS: goos,
      GOARCH: goarch,
      CGO_ENABLED: '0',
    },
  });
  if (res.status !== 0) {
    console.error(`[build-go] Failed to build ${outName}`);
    process.exit(res.status ?? 1);
  }
  console.log(`[build-go] Built ${outPath}`);
}

if (crossLinux) {
  buildTarget('linux', 'amd64', 'sakura-go-linux-amd64');
} else if (process.platform === 'win32') {
  buildTarget('windows', 'amd64', 'sakura-go-windows-amd64.exe');
} else if (process.platform === 'linux') {
  buildTarget('linux', process.arch === 'arm64' ? 'arm64' : 'amd64', `sakura-go-linux-${process.arch === 'arm64' ? 'arm64' : 'amd64'}`);
} else {
  buildTarget(process.platform, process.arch, `sakura-go-${process.platform}-${process.arch}`);
}

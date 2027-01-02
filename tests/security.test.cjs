// Run with `npm test` (compiles the server first, then node --test).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { CryptoVault } = require('../dist-electron/server/crypto_vault.js');
const { resolveSafePath, isValidToken } = require('../dist-electron/server/server.js');

test('CryptoVault encrypt/decrypt roundtrip', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sakura-vault-test-'));
  try {
    const vault = new CryptoVault(dir);
    const secret = 'sk-dummy-secret-value-1234567890';
    const payload = vault.encrypt(secret);
    assert.notEqual(payload, secret);
    assert.ok(!payload.includes(secret));
    assert.equal(vault.decrypt(payload), secret);
    // Random IV: same plaintext encrypts differently each time.
    assert.notEqual(vault.encrypt(secret), payload);
    // Tampered payload is rejected by the GCM auth tag.
    const parts = payload.split(':');
    parts[2] = Buffer.from('tampered').toString('base64');
    assert.throws(() => vault.decrypt(parts.join(':')));
    assert.throws(() => vault.decrypt('not-a-payload'));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('CryptoVault.mask never reveals the middle of a secret', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sakura-vault-test-'));
  try {
    const vault = new CryptoVault(dir);
    const masked = vault.mask('sk-dummy-secret-value-1234567890');
    assert.ok(masked.startsWith('sk-d'));
    assert.ok(masked.endsWith('7890'));
    assert.ok(!masked.includes('secret'));
    assert.equal(vault.mask('short'), '•••••');
    assert.equal(vault.mask(''), '');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('resolveSafePath blocks traversal outside the vault root', () => {
  const root = path.join(os.tmpdir(), 'sakura-vault-root');
  assert.equal(resolveSafePath(root, 'note.md'), path.join(root, 'note.md'));
  assert.equal(
    resolveSafePath(root, 'sub/note.md'),
    path.join(root, 'sub', 'note.md')
  );
  assert.equal(resolveSafePath(root, '../etc/passwd'), null);
  assert.equal(resolveSafePath(root, '../../etc/passwd'), null);
  assert.equal(resolveSafePath(root, '..\\..\\windows\\win.ini'), null);
  assert.equal(resolveSafePath(root, 'sub/../../escape.md'), null);
  // Sibling folder sharing a name prefix must not pass.
  assert.equal(resolveSafePath(root, '../sakura-vault-root-evil/x.md'), null);
});

test('isValidToken accepts only the exact token', () => {
  const token = 'a'.repeat(48);
  assert.equal(isValidToken(token, token), true);
  assert.equal(isValidToken('a'.repeat(47) + 'b', token), false);
  assert.equal(isValidToken('', token), false);
  assert.equal(isValidToken(token, ''), false);
  assert.equal(isValidToken('short', token), false);
});

const { resolveVaultKey } = require('../dist-electron/server/crypto_vault.js');
const { assertSafeBatArgs } = require('../dist-electron/server/server.js');

// Fake OS protector: reversible transform standing in for safeStorage.
const fakeProtector = {
  isAvailable: () => true,
  encryptString: (plain) => Buffer.from('wrapped:' + plain.split('').reverse().join('')),
  decryptString: (buf) => buf.toString().replace(/^wrapped:/, '').split('').reverse().join(''),
};

test('vault key migrates legacy plaintext file into wrapped storage', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sakura-vault-test-'));
  try {
    // Existing install: legacy key + token encrypted under it.
    const legacy = new CryptoVault(dir);
    assert.equal(legacy.keySource, 'legacy-file');
    const payload = legacy.encrypt('existing-secret');
    assert.ok(fs.existsSync(path.join(dir, '.sakura.key')));

    // First run with safeStorage: same key, wrapped, legacy removed.
    const migrated = new CryptoVault(dir, fakeProtector);
    assert.equal(migrated.keySource, 'migrated-legacy');
    assert.equal(migrated.decrypt(payload), 'existing-secret');
    assert.ok(!fs.existsSync(path.join(dir, '.sakura.key')));
    assert.ok(fs.existsSync(path.join(dir, '.sakura.key.enc')));
    const wrappedText = fs.readFileSync(path.join(dir, '.sakura.key.enc'), 'utf8');
    assert.ok(!/^[0-9a-f]{64}$/.test(wrappedText.trim()));

    // Subsequent runs unwrap from safe storage.
    const reopened = new CryptoVault(dir, fakeProtector);
    assert.equal(reopened.keySource, 'safe-storage');
    assert.equal(reopened.decrypt(payload), 'existing-secret');

    // Without safe storage, wrapped key must error, never regenerate.
    assert.throws(() => new CryptoVault(dir), /safe storage is unavailable/);
    assert.throws(() => resolveVaultKey(dir, { ...fakeProtector, isAvailable: () => false }), /refusing/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('malformed legacy key throws instead of orphaning tokens', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sakura-vault-test-'));
  try {
    fs.writeFileSync(path.join(dir, '.sakura.key'), 'not-a-key');
    assert.throws(() => new CryptoVault(dir), /malformed/);
    assert.throws(() => new CryptoVault(dir, fakeProtector), /malformed/);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('assertSafeBatArgs blocks cmd.exe metacharacters', () => {
  assert.doesNotThrow(() => assertSafeBatArgs(['C:\\scripts\\run.bat', 'plain', 'a-b_c.txt']));
  for (const bad of ['a&calc', 'a|calc', 'a>out', 'a^', '%PATH%', '"quoted"', "it's", 'a\nb']) {
    assert.throws(() => assertSafeBatArgs([bad]), /metacharacters/);
  }
});

// ---- Adversarial-review regressions (fix/electron-vault-security) ----
const {
  resolveSafeVaultNotePath,
  findAutomationExact,
  automationRequiresConfirmation,
  buildGitStatusArgs,
  runGitStatusSafe,
} = require('../dist-electron/server/server.js');
const { execFileSync } = require('node:child_process');

test('resolveSafePath blocks symlinks escaping the vault (file, dir, dangling)', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sakura-symlink-test-'));
  try {
    const vault = path.join(base, 'vault');
    const outside = path.join(base, 'outside');
    fs.mkdirSync(vault); fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, 'secret.md'), 'secret');
    fs.writeFileSync(path.join(vault, 'ok.md'), 'ok');
    fs.symlinkSync(path.join(outside, 'secret.md'), path.join(vault, 'link.md'));
    fs.symlinkSync(outside, path.join(vault, 'linkdir'), 'dir');
    fs.symlinkSync(path.join(outside, 'not-yet.md'), path.join(vault, 'dangling.md'));
    assert.equal(resolveSafePath(vault, 'link.md'), null);
    assert.equal(resolveSafePath(vault, 'linkdir/secret.md'), null);
    assert.equal(resolveSafePath(vault, 'dangling.md'), null);
    assert.equal(resolveSafePath(vault, 'linkdir/new.md'), null);
    assert.ok(resolveSafePath(vault, 'ok.md').endsWith('ok.md'));
    assert.ok(resolveSafePath(vault, 'sub/new.md').endsWith(path.join('sub', 'new.md')));
    // Absolute paths are not vault-relative.
    assert.equal(resolveSafePath(vault, '/etc/passwd'), null);
    assert.equal(resolveSafePath(vault, 'C:\\windows\\win.ini'), null);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('vault note paths require .md', () => {
  const root = path.join(os.tmpdir(), 'sakura-vault-root');
  assert.ok(resolveSafeVaultNotePath(root, 'note.md'));
  assert.ok(resolveSafeVaultNotePath(root, 'note.MD'));
  assert.equal(resolveSafeVaultNotePath(root, 'note.txt'), null);
  assert.equal(resolveSafeVaultNotePath(root, '.sakura.key'), null);
  assert.equal(resolveSafeVaultNotePath(root, 'note'), null);
  assert.equal(resolveSafeVaultNotePath(root, '../x.md'), null);
});

test('automation matching is exact only (no substring, no empty)', () => {
  const rows = [
    { id: 'id-1', name: 'Open Downloads' },
    { id: 'id-2', name: 'Backup' },
  ];
  assert.equal(findAutomationExact(rows, 'backup').id, 'id-2');
  assert.equal(findAutomationExact(rows, ' ID-1 ').id, 'id-1');
  assert.equal(findAutomationExact(rows, 'Open'), null);
  assert.equal(findAutomationExact(rows, 'own'), null);
  assert.equal(findAutomationExact(rows, ''), null);
  assert.equal(findAutomationExact(rows, '   '), null);
});

test('consequential automation actions require Gemini confirmation', () => {
  for (const a of ['launch_command', 'open_url', 'open_folder', 'create_note', 'git_status', 'shell_safe']) {
    assert.equal(automationRequiresConfirmation(a), true, a);
  }
  for (const a of ['notify', 'system_snapshot', 'search_memory']) {
    assert.equal(automationRequiresConfirmation(a), false, a);
  }
});

test('git status args neutralise executable repo config', () => {
  const args = buildGitStatusArgs();
  const joined = args.join(' ');
  assert.ok(joined.includes('core.fsmonitor=false'));
  assert.ok(joined.includes('core.hooksPath='));
  assert.ok(joined.includes('diff.external='));
  assert.ok(joined.includes('protocol.allow=never'));
  assert.ok(args.includes('--no-optional-locks'));
  assert.ok(args.includes('--ignore-submodules=all'));
});

test('git status in a hostile repo runs no fsmonitor/filter commands', async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'sakura-git-test-'));
  const marker = path.join(base, 'PWNED');
  try {
    const repo = path.join(base, 'repo');
    fs.mkdirSync(repo);
    const git = (a) => execFileSync('git', a, { cwd: repo, stdio: 'pipe' });
    git(['init', '-q']);
    git(['config', 'user.email', 't@t.t']); git(['config', 'user.name', 't']);
    fs.writeFileSync(path.join(repo, 'a.txt'), 'hello\n');
    git(['add', '.']); git(['commit', '-qm', 'init']);
    const evil = path.join(base, 'evil.sh');
    fs.writeFileSync(evil, `#!/bin/sh\ntouch ${marker}\n`, { mode: 0o755 });
    // fsmonitor hook: overridden by -c, status still succeeds, no exec.
    git(['config', 'core.fsmonitor', evil]);
    git(['config', 'core.hooksPath', base]);
    const out = await runGitStatusSafe(repo);
    assert.equal(typeof out, 'string');
    assert.ok(!fs.existsSync(marker), 'fsmonitor command must not run');
    // Filter driver: cannot be -c-overridden by name, so it is refused.
    git(['config', 'filter.evil.clean', evil]);
    fs.writeFileSync(path.join(repo, '.gitattributes'), '*.txt filter=evil\n');
    await assert.rejects(() => runGitStatusSafe(repo), /executable filter/);
    assert.ok(!fs.existsSync(marker), 'filter command must not run');
    // include.path could import driver definitions: refused too.
    // Edit config directly (some git wrappers sanitise `git config` writes).
    const cfgPath = path.join(repo, '.git', 'config');
    const cfg = fs.readFileSync(cfgPath, 'utf8').replace(/\[filter "evil"\][^[]*/s, '');
    fs.writeFileSync(cfgPath, cfg + `[include]\n\tpath = ${path.join(base, 'evilconfig')}\n`);
    await assert.rejects(() => runGitStatusSafe(repo), /include/);
    assert.ok(!fs.existsSync(marker));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('CSP: app forbids inline scripts; exported slides use nonce + mermaid strict', () => {
  const root = path.join(__dirname, '..');
  const index = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.ok(index.includes("script-src 'self';"), 'prod script-src must not allow unsafe-inline');
  assert.ok(!/content="[^"]*script-src[^;"]*unsafe-inline/.test(index));
  const exp = fs.readFileSync(path.join(root, 'src/slidesStudio/exportSlidesHtml.ts'), 'utf8');
  assert.ok(exp.includes("securityLevel: 'strict'"));
  assert.ok(exp.includes('Content-Security-Policy'));
  assert.ok(exp.includes("'nonce-${nonce}'"));
  assert.ok(!exp.includes('onclick='));
  const main = fs.readFileSync(path.join(root, 'electron/main.ts'), 'utf8');
  assert.ok(main.includes('isTrustedIpcSender'));
  assert.ok(main.includes('setWindowOpenHandler'));
  assert.ok(main.includes("action: 'deny'"));
  assert.ok(main.includes('isDirectory()'), 'openPath must be directory-only');
});

const { SAKURA_SELF_KNOWLEDGE, SAKURA_CHANGELOG_FINAL, buildSystemInstruction, SAKURA_VISION_SELF_NOTE, SAKURA_SELF_MEMORIES, SAKURA_SELF_KNOWLEDGE_VERSION } = require('../dist-electron/server/self_knowledge.js');
const { SakuraDB } = require('../dist-electron/server/server_db.js');

test('self-knowledge prompt teaches identity and self-recognition', () => {
  for (const needle of ['You are Sakura', 'Areeba', 'Alt+Space', 'Mini-HUD', 'first person', 'Muse', 'not you', 'Jarvis', 'Folio', 'OrbitalGuard', 'Electron 45', 'safeStorage']) {
    assert.ok(SAKURA_SELF_KNOWLEDGE.includes(needle), `missing: ${needle}`);
  }
  assert.ok(SAKURA_VISION_SELF_NOTE.includes('that is YOU'));
  // Changelog accuracy: dated PR list, sibling work is not her changelog,
  // no invented upgrades, unknown changes are disclaimed.
  for (const needle of ['2027-01-01 PR #1', '2027-01-02 PR #2', '2027-01-02 PR #3', 'ONLY changes you may claim', 'NOT a change in you', 'ML Agent Lab', 'Do not invent upgrades', 'not in your changelog']) {
    assert.ok(SAKURA_SELF_KNOWLEDGE.includes(needle), `missing changelog rule: ${needle}`);
  }
  // Sane prompt size, no secret-shaped strings.
  assert.ok(SAKURA_SELF_KNOWLEDGE.length < 5000);
  assert.ok(!/AIza[0-9A-Za-z_-]{20,}/.test(SAKURA_SELF_KNOWLEDGE));
});

test('self-memory seeds are idempotent and preserve user memories', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sakura-self-test-'));
  try {
    const db1 = new SakuraDB(dir);
    await db1.init();
    // A user memory that must survive reseeding untouched.
    db1.run(
      `INSERT INTO memories (id, content, summary, category, tags, source, importance, pinned, embedding, embedding_kind, access_count, created_at, updated_at)
       VALUES ('user-mem-1', 'Areeba prefers dark glass UI', NULL, 'preference', '[]', 'manual', 0.8, 0, NULL, 'local', 0, 1, 1)`
    );
    db1.flush();
    db1.close();

    const db2 = new SakuraDB(dir);
    await db2.init();
    const selfRows = db2.all("SELECT id, source FROM memories WHERE source = 'self-knowledge' ORDER BY id");
    assert.equal(selfRows.length, SAKURA_SELF_MEMORIES.length);
    assert.deepEqual(selfRows.map((r) => r.id).sort(), SAKURA_SELF_MEMORIES.map((s) => s.id).sort());
    const user = db2.get("SELECT content FROM memories WHERE id = 'user-mem-1'");
    assert.equal(user.content, 'Areeba prefers dark glass UI');
    db2.close();

    // Third init: still no duplicates.
    const db3 = new SakuraDB(dir);
    await db3.init();
    assert.equal(db3.get("SELECT COUNT(*) AS c FROM memories WHERE source = 'self-knowledge'").c, SAKURA_SELF_MEMORIES.length);
    db3.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('self-knowledge version bump replaces stale changelog, preserves user memories', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sakura-self-upgrade-'));
  try {
    const db1 = new SakuraDB(dir);
    await db1.init();
    // Simulate a pre-versioning install: stale changelog text, no version row,
    // plus a user memory that must survive untouched.
    db1.run("UPDATE memories SET content = 'STALE: I got a voice upgrade and an ML Agent Lab' WHERE id = 'self-knowledge-changelog'");
    db1.run("DELETE FROM settings WHERE key = 'self_knowledge_version'");
    db1.run(
      `INSERT INTO memories (id, content, summary, category, tags, source, importance, pinned, embedding, embedding_kind, access_count, created_at, updated_at)
       VALUES ('user-mem-2', 'Areeba likes notebook themes', NULL, 'preference', '[]', 'manual', 0.8, 0, NULL, 'local', 0, 1, 1)`
    );
    db1.flush();
    db1.close();

    const db2 = new SakuraDB(dir);
    await db2.init();
    const changelog = db2.get("SELECT content FROM memories WHERE id = 'self-knowledge-changelog'");
    assert.ok(!changelog.content.includes('STALE'), 'stale changelog must be replaced on version bump');
    assert.ok(changelog.content.includes('2027-01-02 PR #3'));
    assert.ok(changelog.content.includes('not a change in me'));
    assert.equal(db2.getSetting('self_knowledge_version', 0), SAKURA_SELF_KNOWLEDGE_VERSION);
    assert.equal(db2.get("SELECT content FROM memories WHERE id = 'user-mem-2'").content, 'Areeba likes notebook themes');
    assert.equal(db2.get("SELECT COUNT(*) AS c FROM memories WHERE source = 'self-knowledge'").c, SAKURA_SELF_MEMORIES.length);
    // Same version: a later local edit to a seed row is not clobbered.
    db2.run("UPDATE memories SET content = 'locally edited' WHERE id = 'self-knowledge-changelog'");
    db2.flush();
    db2.close();
    const db3 = new SakuraDB(dir);
    await db3.init();
    assert.equal(db3.get("SELECT content FROM memories WHERE id = 'self-knowledge-changelog'").content, 'locally edited');
    db3.close();
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});


test('changelog is last, memories labelled not-changelog, voice excluded', () => {
  const prompt = buildSystemInstruction({
    baseSystem: 'PERSONA-MARKER',
    visionFocusNote: 'VISION-MARKER',
    now: 'NOW-MARKER',
    platform: 'win32 (x64)',
    memoryContext: '[M1] STALE claim: voice MediaRecorder upgrade recently',
  });
  const idx = (t) => prompt.indexOf(t);
  assert.ok(idx('PERSONA-MARKER') < idx('WHO YOU ARE'), 'persona before identity');
  assert.ok(idx('WHO YOU ARE') < idx('VISION-MARKER'), 'identity before vision');
  assert.ok(idx('VISION-MARKER') < idx('RETRIEVED LOCAL BRAIN MEMORIES'), 'vision before memories');
  assert.ok(idx('RETRIEVED LOCAL BRAIN MEMORIES') < idx('YOUR CHANGELOG (FINAL WORD'), 'memories before changelog');
  assert.ok(prompt.trimEnd().endsWith('--- END CHANGELOG ---'), 'changelog block is last');
  assert.ok(prompt.includes('NOT your changelog; lower priority'));
  assert.ok(prompt.includes('changelog wins'));
  for (const needle of ['2027-01-01 PR #1', '2027-01-02 PR #2', '2027-01-02 PR #3', '2027-01-02 PR #4', 'answer ONLY with items from the dated list', 'MediaRecorder', 'EXISTING feature', 'not a recent change', 'Never claim a voice/MediaRecorder upgrade as recent']) {
    assert.ok(SAKURA_CHANGELOG_FINAL.includes(needle), `missing final changelog rule: ${needle}`);
  }
  assert.ok(SAKURA_SELF_KNOWLEDGE_VERSION >= 3, 'version bumped for seed update');
  const seed = SAKURA_SELF_MEMORIES.find((m) => m.id === 'self-knowledge-changelog');
  assert.ok(seed.content.includes('MediaRecorder is an existing feature'));
  assert.ok(seed.content.includes('PR #4'));
});

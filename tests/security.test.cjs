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

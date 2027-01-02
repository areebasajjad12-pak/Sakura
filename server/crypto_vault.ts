import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';

/**
 * Key protection supplied by the Electron main process (safeStorage:
 * DPAPI on Windows, Keychain on macOS, libsecret/kwallet on Linux).
 * The standalone server has no protector and falls back to the legacy
 * plaintext key file — documented, dev/headless only.
 */
export interface VaultKeyProtector {
  isAvailable(): boolean;
  encryptString(plain: string): Buffer;
  decryptString(encrypted: Buffer): string;
}

export type VaultKeySource = 'safe-storage' | 'migrated-legacy' | 'legacy-file' | 'provided';

function parseKeyHex(hex: string, where: string): Buffer {
  const trimmed = hex.trim();
  if (!/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    // Never silently regenerate: a new key would orphan every stored token.
    throw new Error(`Vault key in ${where} is malformed; refusing to regenerate and orphan stored secrets.`);
  }
  return Buffer.from(trimmed, 'hex');
}

/**
 * Resolve the vault key, migrating a legacy plaintext `.sakura.key`
 * into safeStorage-wrapped `.sakura.key.enc` when a protector is
 * available. The key material itself never changes during migration,
 * so existing encrypted tokens keep decrypting.
 */
export function resolveVaultKey(
  dataDir: string,
  protector?: VaultKeyProtector | null
): { key: Buffer; source: VaultKeySource } {
  fs.mkdirSync(dataDir, { recursive: true });
  const legacyPath = path.join(dataDir, '.sakura.key');
  const wrappedPath = path.join(dataDir, '.sakura.key.enc');

  if (protector?.isAvailable()) {
    if (fs.existsSync(wrappedPath)) {
      const wrapped = Buffer.from(fs.readFileSync(wrappedPath, 'utf8').trim(), 'base64');
      return { key: parseKeyHex(protector.decryptString(wrapped), wrappedPath), source: 'safe-storage' };
    }
    let key: Buffer;
    let source: VaultKeySource;
    if (fs.existsSync(legacyPath)) {
      key = parseKeyHex(fs.readFileSync(legacyPath, 'utf8'), legacyPath);
      source = 'migrated-legacy';
    } else {
      key = crypto.randomBytes(32);
      source = 'safe-storage';
    }
    const wrapped = protector.encryptString(key.toString('hex'));
    // Verify the wrap round-trips before touching the legacy file.
    parseKeyHex(protector.decryptString(wrapped), wrappedPath);
    const tmpPath = `${wrappedPath}.tmp`;
    fs.writeFileSync(tmpPath, wrapped.toString('base64'), { mode: 0o600 });
    fs.renameSync(tmpPath, wrappedPath);
    if (source === 'migrated-legacy') fs.rmSync(legacyPath, { force: true });
    return { key, source };
  }

  if (fs.existsSync(wrappedPath)) {
    throw new Error(
      'Vault key is protected by OS safe storage (.sakura.key.enc) but safe storage is unavailable in this process. ' +
        'Start Sakura through the Electron app so the key can be unwrapped; refusing to generate a replacement key.'
    );
  }
  // Fallback (standalone server / headless dev): legacy plaintext key file.
  if (fs.existsSync(legacyPath)) {
    return { key: parseKeyHex(fs.readFileSync(legacyPath, 'utf8'), legacyPath), source: 'legacy-file' };
  }
  const key = crypto.randomBytes(32);
  fs.writeFileSync(legacyPath, key.toString('hex'), { mode: 0o600 });
  return { key, source: 'legacy-file' };
}

export class CryptoVault {
  private key: Buffer;
  readonly keySource: VaultKeySource;

  constructor(dataDir: string, protector?: VaultKeyProtector | null) {
    const resolved = resolveVaultKey(dataDir, protector);
    this.key = resolved.key;
    this.keySource = resolved.source;
  }

  encrypt(plaintext: string): string {
    const iv = crypto.randomBytes(12);
    const cipher = crypto.createCipheriv('aes-256-gcm', this.key, iv);
    const enc = Buffer.concat([cipher.update(plaintext, 'utf8'), cipher.final()]);
    const tag = cipher.getAuthTag();
    return `${iv.toString('base64')}:${tag.toString('base64')}:${enc.toString('base64')}`;
  }

  decrypt(payload: string): string {
    const parts = payload.split(':');
    if (parts.length !== 3) {
      throw new Error('Malformed encrypted payload');
    }
    const [ivB64, tagB64, dataB64] = parts;
    const decipher = crypto.createDecipheriv('aes-256-gcm', this.key, Buffer.from(ivB64, 'base64'));
    decipher.setAuthTag(Buffer.from(tagB64, 'base64'));
    const dec = Buffer.concat([decipher.update(Buffer.from(dataB64, 'base64')), decipher.final()]);
    return dec.toString('utf8');
  }

  mask(value: string): string {
    if (!value) return '';
    if (value.length <= 8) return '•'.repeat(value.length);
    return `${value.slice(0, 4)}${'•'.repeat(Math.min(18, value.length - 8))}${value.slice(-4)}`;
  }
}

/**
 * Layer 0 — atomic local file primitives.
 * Only Node builtins; no domain concepts (state, persona, HTTP) leak in here.
 */
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import path from 'node:path';

/** Best-effort text read: missing or unreadable files become an empty string. */
export function readTextFile(file) {
  try {
    return existsSync(file) ? readFileSync(file, 'utf8') : '';
  } catch {
    return '';
  }
}

export function fileExists(file) {
  try {
    return existsSync(file);
  } catch {
    return false;
  }
}

/**
 * Write text with owner-only permissions where supported. Prefer rename over a
 * same-directory temp file; fall back to a direct write on filesystems where
 * rename-over-existing is refused (notably some Windows/readonly setups).
 */
export function writeTextAtomic(file, data) {
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  writeFileSync(tmp, data, { encoding: 'utf8', mode: 0o600 });
  try { chmodSync(tmp, 0o600); } catch { /* Windows / restricted fs */ }
  try {
    renameSync(tmp, file);
  } catch {
    writeFileSync(file, data, { encoding: 'utf8', mode: 0o600 });
    try { chmodSync(file, 0o600); } catch { /* Windows / restricted fs */ }
  } finally {
    try { if (existsSync(tmp)) unlinkSync(tmp); } catch { /* best effort */ }
  }
}

/** Keep a timestamped copy of a corrupt file before the caller falls back. */
export function backupCorruptFile(file) {
  try {
    if (!existsSync(file)) return;
    copyFileSync(file, `${file}.corrupt-${Date.now()}`);
  } catch { /* best effort */ }
}

/** Stable nanosecond-mtime + size stamp used to detect external edits. */
export function fileStamp(file) {
  try {
    const info = statSync(file, { bigint: true });
    return `${file}:${info.mtimeNs}:${info.size}`;
  } catch {
    return `${file}:missing`;
  }
}

export function removeFile(file) {
  try { unlinkSync(file); } catch { /* absent or restricted */ }
}

#!/usr/bin/env node
/**
 * Build the Rust rules engine (WASM) and copy the release artifact next to the
 * bridge. Requires rustc/cargo and `rustup target add wasm32-unknown-unknown`.
 * Usage: node scripts/build-engine.mjs
 */
import { copyFileSync, existsSync, mkdirSync, statSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const crate = path.join(root, 'engine');
const out = path.join(crate, 'sweetfish_engine.wasm');
const built = path.join(crate, 'target', 'wasm32-unknown-unknown', 'release', 'sweetfish_engine.wasm');

if (!existsSync(path.join(crate, 'Cargo.toml'))) {
  console.error('engine/Cargo.toml not found');
  process.exit(1);
}

const result = spawnSync('cargo', ['build', '--target', 'wasm32-unknown-unknown', '--release'], {
  cwd: crate,
  stdio: 'inherit',
});
if (result.error) {
  console.error(`failed to run cargo: ${result.error.message}`);
  process.exit(1);
}
if (result.status !== 0) process.exit(result.status ?? 1);
if (!existsSync(built)) {
  console.error(`cargo succeeded but ${built} was not produced`);
  process.exit(1);
}
mkdirSync(path.dirname(out), { recursive: true });
copyFileSync(built, out);
console.log(`sweetfish_engine.wasm rebuilt: ${statSync(out).size} bytes -> ${path.relative(root, out)}`);

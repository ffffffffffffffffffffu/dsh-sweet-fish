/**
 * Layer 0 — locations and package constants.
 * Only Node builtins; knows nothing about HTTP, tools, or the WASM engine.
 */
import { readFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PACKAGE_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const BUNDLED_PERSONA_PATH = path.join(PACKAGE_ROOT, 'persona', 'brain.md');
export const ENGINE_WASM_PATH = path.join(PACKAGE_ROOT, 'engine', 'sweetfish_engine.wasm');
export const PACKAGE_INFO = JSON.parse(readFileSync(path.join(PACKAGE_ROOT, 'package.json'), 'utf8'));
export const API_PREFIX = '/api/sweet-fish';

export function resolveDshHome(dshHome) {
  if (typeof dshHome === 'string' && dshHome.trim() !== '') return dshHome.trim();
  if (typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.trim() !== '') return process.env.DSH_HOME.trim();
  return path.join(homedir(), '.dsh');
}

export function personalBrainFile(dshHome) {
  return path.join(resolveDshHome(dshHome), 'brain.md');
}

export function sweetFishDir(dshHome) {
  return path.join(resolveDshHome(dshHome), 'sweet-fish');
}

export function stateFile(dshHome) {
  return path.join(sweetFishDir(dshHome), 'state.json');
}

export function brainProposalFile(dshHome) {
  return path.join(sweetFishDir(dshHome), 'brain-proposal.json');
}

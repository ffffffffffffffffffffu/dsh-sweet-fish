/**
 * Layer 2 — resident state persistence service.
 * Depends on atomic-file + locations; the rules engine is injected (DI), so
 * this module never loads WASM, parses HTTP, or knows about DSH.
 */
import { backupCorruptFile, fileExists, fileStamp, readTextFile, writeTextAtomic } from './atomic-file.mjs';
import { stateFile } from './locations.mjs';

export function createStateStore({ engine, now = () => new Date().toISOString() }) {
  let loadedStatePath = null;
  let loadedStateStamp = null;

  function normalizeState(raw) {
    const result = engine.call({ op: 'normalize_state', state: raw ?? null, now: now() });
    if (!result.ok) throw new Error(result.error || 'dsh-sweet-fish: cannot normalize state');
    return result.state;
  }

  /** Parse the state file if present; malformed files become null after a backup copy. */
  function readRawState(dshHome) {
    const file = stateFile(dshHome);
    if (!fileExists(file)) return null;
    try {
      return JSON.parse(readTextFile(file));
    } catch {
      backupCorruptFile(file);
      return null;
    }
  }

  /** Stateless disk read used for conversation context. */
  function readState(dshHome) {
    return normalizeState(readRawState(dshHome));
  }

  function writeState(dshHome, state) {
    writeTextAtomic(stateFile(dshHome), `${JSON.stringify(state, null, 2)}\n`);
  }

  function markStateWritten(dshHome) {
    loadedStatePath = stateFile(dshHome);
    loadedStateStamp = fileStamp(stateFile(dshHome));
  }

  /*
   * Resident state cache. The Rust engine keeps normalized State inside its
   * WASM instance between requests, so mutations send only a small delta
   * { op, body, now, newId }. The file stamp still catches external edits.
   */
  function ensureStateLoaded(dshHome, timestamp) {
    const file = stateFile(dshHome);
    const stamp = fileStamp(file);
    if (loadedStatePath === file && loadedStateStamp === stamp) return;
    const result = engine.call({ op: 'state_load', state: readRawState(dshHome), now: timestamp || now() });
    if (!result.ok) throw new Error(result.error || 'dsh-sweet-fish: cannot load state');
    loadedStatePath = file;
    loadedStateStamp = stamp;
  }

  function restoreEngineStateFromDisk(dshHome) {
    try {
      const result = engine.call({ op: 'state_load', state: readRawState(dshHome), now: now() });
      if (result.ok) {
        loadedStatePath = stateFile(dshHome);
        loadedStateStamp = fileStamp(stateFile(dshHome));
      }
    } catch { /* best effort */ }
  }

  function readResidentState(dshHome, timestamp, { createFile = false } = {}) {
    ensureStateLoaded(dshHome, timestamp);
    const result = engine.call({ op: 'state_get' });
    if (!result.ok) {
      const error = new Error(result.error || 'operation failed');
      error.status = Number.isInteger(result.status) ? result.status : 400;
      throw error;
    }
    if (createFile && !fileExists(stateFile(dshHome))) {
      writeState(dshHome, result.state);
      markStateWritten(dshHome);
    }
    return result.state;
  }

  /** GET /state semantics: load resident state and persist a fresh default file if absent. */
  function getState(dshHome, timestamp) {
    return readResidentState(dshHome, timestamp, { createFile: true });
  }

  /** Export / proposal routes: read resident state without forcing a new file. */
  function peekState(dshHome, timestamp) {
    return readResidentState(dshHome, timestamp, { createFile: false });
  }

  /**
   * Run one stateful engine mutation and persist it. If persistence fails after
   * the WASM engine already mutated its resident state, reload from the durable
   * file so a later request cannot observe unpersisted state.
   */
  function runMutation(dshHome, request) {
    const timestamp = request.now || now();
    ensureStateLoaded(dshHome, timestamp);
    const result = engine.call(request);
    if (!result.ok) {
      const error = new Error(result.error || 'operation failed');
      error.status = Number.isInteger(result.status) ? result.status : 400;
      throw error;
    }
    try {
      writeState(dshHome, result.state);
      markStateWritten(dshHome);
    } catch (error) {
      loadedStatePath = null;
      loadedStateStamp = null;
      restoreEngineStateFromDisk(dshHome);
      throw error;
    }
    return result;
  }

  return {
    normalizeState,
    readState,
    getState,
    peekState,
    runMutation,
  };
}

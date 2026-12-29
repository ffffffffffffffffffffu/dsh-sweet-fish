/**
 * Host half of the Sweet Fish bundle — DSH/filesystem adapter only.
 *
 * 1. Persona injection: hands the bundled seed and the personal
 *    $DSH_HOME/brain.md text to the Rust rules engine, which decides which one
 *    to use and builds the context section.
 * 2. Local state + HTTP API: reads/writes $DSH_HOME/sweet-fish/state.json,
 *    while every rule (defaults, normalization, settings, emotion, memories,
 *    limits, persona parsing) is evaluated by the Rust WASM engine.
 *
 * The mascot and panel are rendered by the Client half (client.js).
 * Nothing outside the Sweet Fish data directory and the personal brain file is
 * ever written.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, statSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createEngine } from './engine/bridge.mjs';

export const inject = ['systemPrompt', 'webServer'];

const BUNDLED_PERSONA = fileURLToPath(new URL('./persona/brain.md', import.meta.url));
const PACKAGE_INFO = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const ENGINE_WASM = fileURLToPath(new URL('./engine/sweetfish_engine.wasm', import.meta.url));
const API_PREFIX = '/api/sweet-fish';

let engine;
try {
  engine = createEngine(ENGINE_WASM);
} catch (error) {
  throw new Error(`dsh-sweet-fish: Rust rules engine failed to load from ${ENGINE_WASM}: ${error instanceof Error ? error.message : String(error)}`);
}

/** Rule constants are owned by engine/rules/default.json, not duplicated in JS. */
export const MOODS = engine.moods;
export const MEMORY_KINDS = engine.memoryKinds;
const TRAIT_IDS = engine.traits;
const SETTING_KEYS = engine.settings;

function nowIso() {
  return new Date().toISOString();
}

function resolveDshHome(dshHome) {
  if (typeof dshHome === 'string' && dshHome.trim() !== '') return dshHome.trim();
  if (typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.trim() !== '') return process.env.DSH_HOME.trim();
  return path.join(homedir(), '.dsh');
}

/* ------------------------------------------------------------------ persona */

function readTextFile(file) {
  try {
    return existsSync(file) ? readFileSync(file, 'utf8') : '';
  } catch {
    return '';
  }
}

/**
 * Give every user their own personal brain.md.
 * On first run (missing or empty) copy the bundled seed to $DSH_HOME/brain.md.
 * Never overwrite a non-empty living brain, and never copy it back into a repo.
 * The "keep / copy_seed / fallback" decision is made by the Rust engine.
 */
export function ensurePersonalBrain(dshHome) {
  const home = resolveDshHome(dshHome);
  const living = path.join(home, 'brain.md');
  const livingRaw = readTextFile(living);
  const seedRaw = readTextFile(BUNDLED_PERSONA);
  const plan = engine.call({ op: 'persona_seed_plan', living: livingRaw, seed: seedRaw });
  if (!plan.ok) return BUNDLED_PERSONA;
  if (plan.action === 'keep') return living;
  if (plan.action !== 'copy_seed') return BUNDLED_PERSONA;
  try {
    mkdirSync(home, { recursive: true });
    writeFileSync(living, seedRaw, 'utf8');
    return living;
  } catch {
    return BUNDLED_PERSONA;
  }
}

/** Resolve the living persona path: $DSH_HOME/brain.md if non-empty, else the bundled seed. */
export function activePersonaPath(dshHome) {
  const home = resolveDshHome(dshHome);
  const living = path.join(home, 'brain.md');
  const raw = readTextFile(living);
  const result = engine.call({ op: 'persona_source', living: raw });
  return result.ok && result.source === 'living' ? living : BUNDLED_PERSONA;
}

/** Build the context section injected for every DSH conversation. */
export function buildPersonaContext(dshHome) {
  const home = resolveDshHome(dshHome);
  const livingRaw = readTextFile(path.join(home, 'brain.md'));
  const seedRaw = readTextFile(BUNDLED_PERSONA);
  const result = engine.call({ op: 'persona_context', living: livingRaw, seed: seedRaw });
  if (!result.ok) throw new Error(result.error || 'dsh-sweet-fish: cannot build persona context');
  return result.text;
}

function personaInfo(dshHome) {
  const home = resolveDshHome(dshHome);
  const living = path.join(home, 'brain.md');
  const result = engine.call({
    op: 'persona_info',
    living: readTextFile(living),
    seed: readTextFile(BUNDLED_PERSONA),
  });
  const source = result.ok ? result.personaSource : 'bundled';
  return {
    personaSource: source,
    personaPath: source === 'living' ? living : BUNDLED_PERSONA,
    personaText: result.ok ? result.personaText : '',
  };
}

/* ------------------------------------------------------------- local storage */

export function normalizeState(raw) {
  const result = engine.call({ op: 'normalize_state', state: raw ?? null, now: nowIso() });
  if (!result.ok) throw new Error(result.error || 'dsh-sweet-fish: cannot normalize state');
  return result.state;
}

export function stateFile(dshHome) {
  return path.join(resolveDshHome(dshHome), 'sweet-fish', 'state.json');
}

/** Parse the state file if present; malformed/missing files become null (engine default). */
function readRawState(dshHome) {
  try {
    const file = stateFile(dshHome);
    if (!existsSync(file)) return null;
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    return null;
  }
}

export function readState(dshHome) {
  return normalizeState(readRawState(dshHome));
}

function writeState(dshHome, state) {
  const file = stateFile(dshHome);
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp-${process.pid}`;
  writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  try {
    renameSync(tmp, file);
  } catch {
    writeFileSync(file, `${JSON.stringify(state, null, 2)}\n`, 'utf8');
  }
}

/*
 * Resident state cache. The Rust engine keeps the normalized State in its
 * WASM instance between requests, so mutation calls only send a small delta
 * { op, body, now, newId } instead of serializing/parsing the whole state
 * twice per request. We still check the file stamp so edits made outside the
 * plugin (or another process) are picked up.
 */
let loadedStatePath = null;
let loadedStateStamp = null;

function stateStamp(dshHome) {
  const file = stateFile(dshHome);
  try {
    const info = statSync(file);
    return `${file}:${info.mtimeMs}:${info.size}`;
  } catch {
    return `${file}:missing`;
  }
}

function markStateWritten(dshHome) {
  loadedStatePath = stateFile(dshHome);
  loadedStateStamp = stateStamp(dshHome);
}

function ensureEngineState(dshHome, now) {
  const file = stateFile(dshHome);
  const stamp = stateStamp(dshHome);
  if (loadedStatePath === file && loadedStateStamp === stamp) return;
  const result = engine.call({ op: 'state_load', state: readRawState(dshHome), now });
  if (!result.ok) throw new Error(result.error || 'dsh-sweet-fish: cannot load state');
  loadedStatePath = file;
  loadedStateStamp = stamp;
}

function buildMeta(dshHome) {
  return {
    version: PACKAGE_INFO.version,
    dataPath: stateFile(dshHome),
    ...personaInfo(dshHome),
    engine: engine.engineInfo,
  };
}

/* ---------------------------------------------------------------------- HTTP */

function sendJson(res, status, payload) {
  const body = JSON.stringify(payload);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'Content-Length': Buffer.byteLength(body),
  });
  res.end(body);
}

function sameOrigin(req) {
  const headers = req.headers || {};
  const site = headers['sec-fetch-site'];
  if (site === 'cross-site' || site === 'same-site') return false;
  const origin = headers.origin;
  if (origin === undefined || origin === '') return true;
  try {
    return new URL(origin).host === headers.host;
  } catch {
    return false;
  }
}

function isJsonRequest(req) {
  return String(req.headers?.['content-type'] || '').toLowerCase().startsWith('application/json');
}

function readJsonBody(req, limit = 64 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
      size += buf.length;
      if (size > limit) {
        const error = new Error('payload too large');
        error.status = 413;
        reject(error);
        req.destroy();
        return;
      }
      chunks.push(buf);
    });
    req.on('end', () => {
      try {
        const text = Buffer.concat(chunks).toString('utf8').trim();
        resolve(text === '' ? {} : JSON.parse(text));
      } catch {
        const error = new Error('invalid json');
        error.status = 400;
        reject(error);
      }
    });
    req.on('error', reject);
  });
}

function sendState(res, dshHome, state, extra = {}) {
  sendJson(res, 200, { ok: true, state, meta: buildMeta(dshHome), ...extra });
}

/** Run one engine operation and either persist its state or send its error. */
function applyOperation(res, dshHome, request) {
  const result = engine.call(request);
  if (!result.ok) {
    sendJson(res, Number.isInteger(result.status) ? result.status : 400, { ok: false, error: result.error || 'operation failed' });
    return;
  }
  writeState(dshHome, result.state);
  markStateWritten(dshHome);
  const extra = result.createdId === undefined ? {} : { createdId: result.createdId };
  sendState(res, dshHome, result.state, extra);
}

async function handleApi(req, res, dshHome, ctx) {
  const rawUrl = typeof req.url === 'string' ? req.url : '/';
  const pathname = rawUrl.split('?')[0];
  const route = pathname.startsWith(API_PREFIX) ? pathname.slice(API_PREFIX.length) || '/' : '/';
  if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: 'cross-origin request rejected' });
  if (req.method === 'POST' && !isJsonRequest(req)) return sendJson(res, 415, { ok: false, error: 'application/json required' });
  try {
    const now = nowIso();
    if (req.method === 'GET' && route === '/state') {
      ensureEngineState(dshHome, now);
      const result = engine.call({ op: 'state_get' });
      if (!result.ok) return sendJson(res, Number.isInteger(result.status) ? result.status : 400, { ok: false, error: result.error || 'operation failed' });
      if (!existsSync(stateFile(dshHome))) {
        writeState(dshHome, result.state);
        markStateWritten(dshHome);
      }
      return sendState(res, dshHome, result.state);
    }
    if (req.method === 'POST' && ['/settings', '/emotion/checkin', '/memories', '/memories/recall', '/memories/delete'].includes(route)) {
      ensureEngineState(dshHome, now);
    }
    if (req.method === 'POST' && route === '/settings') {
      const body = await readJsonBody(req);
      return applyOperation(res, dshHome, { op: 'state_update_settings', body, now });
    }
    if (req.method === 'POST' && route === '/emotion/checkin') {
      const body = await readJsonBody(req);
      return applyOperation(res, dshHome, { op: 'state_checkin_emotion', body, now });
    }
    if (req.method === 'POST' && route === '/memories') {
      const body = await readJsonBody(req);
      return applyOperation(res, dshHome, {
        op: 'state_create_memory',
        body,
        now,
        newId: randomUUID(),
      });
    }
    if (req.method === 'POST' && route === '/memories/recall') {
      const body = await readJsonBody(req);
      return applyOperation(res, dshHome, { op: 'state_recall_memory', body, now });
    }
    if (req.method === 'POST' && route === '/memories/delete') {
      const body = await readJsonBody(req);
      return applyOperation(res, dshHome, { op: 'state_delete_memory', body, now });
    }
    return sendJson(res, 404, { ok: false, error: 'not found' });
  } catch (error) {
    return sendJson(res, Number.isInteger(error?.status) ? error.status : 500, { ok: false, error: String(error?.message || error) });
  }
}

/* --------------------------------------------------------------------- apply */

export function apply(ctx) {
  try { ensurePersonalBrain(); } catch { /* fall back to bundled seed */ }
  ctx.effect(() => {
    try {
      return ctx.systemPrompt.context({
        name: 'sweet-fish:persona',
        order: 260,
        text: () => {
          if (readState().settings.injectPersona === false) return '';
          return buildPersonaContext();
        },
      });
    } catch (error) {
      if (error instanceof Error && error.message.includes('already registered')) return () => {};
      throw error;
    }
  }, 'dsh-sweet-fish: persona context');

  ctx.effect(
    () =>
      ctx.webServer.register({
        kind: 'prefix',
        path: API_PREFIX,
        handler: (req, res) => handleApi(req, res, undefined, ctx),
      }),
    'dsh-sweet-fish: local state API',
  );
}

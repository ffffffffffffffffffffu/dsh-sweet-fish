/**
 * Host half of the Sweet Fish bundle.
 *
 * 1. Persona injection: contributes the bundled zero-start persona to DSH's
 *    system prompt. A non-empty $DSH_HOME/brain.md overrides the bundled seed.
 * 2. Local state + HTTP API for the Sweet Fish panel: settings, personality,
 *    emotion check-ins and memories, stored as JSON under $DSH_HOME/sweet-fish/.
 *
 * The mascot is rendered by the Client half (client.js). Nothing outside the
 * Sweet Fish data directory is ever written.
 */
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';

export const inject = ['systemPrompt', 'webServer'];

const BUNDLED_PERSONA = fileURLToPath(new URL('./persona/brain.md', import.meta.url));
const PACKAGE_INFO = JSON.parse(readFileSync(new URL('./package.json', import.meta.url), 'utf8'));
const API_PREFIX = '/api/sweet-fish';

export const MOODS = {
  calm: { valence: 0.1, arousal: 0.2 },
  joy: { valence: 0.85, arousal: 0.7 },
  trust: { valence: 0.65, arousal: 0.35 },
  anticipation: { valence: 0.5, arousal: 0.6 },
  sadness: { valence: -0.6, arousal: 0.25 },
  fear: { valence: -0.45, arousal: 0.7 },
  anger: { valence: -0.5, arousal: 0.8 },
  tenderness: { valence: 0.6, arousal: 0.3 },
};
export const MEMORY_KINDS = ['fact', 'event', 'preference', 'thought', 'moment'];
const TRAIT_IDS = ['warmth', 'patience', 'humor', 'curiosity', 'directness', 'initiative', 'empathy', 'creativity'];
const SETTING_KEYS = ['showMascot', 'reduceMotion', 'injectPersona'];

function resolveDshHome(dshHome) {
  if (typeof dshHome === 'string' && dshHome.trim() !== '') return dshHome.trim();
  if (typeof process.env.DSH_HOME === 'string' && process.env.DSH_HOME.trim() !== '') return process.env.DSH_HOME.trim();
  return path.join(homedir(), '.dsh');
}

/* ------------------------------------------------------------------ persona */

function normalizePersona(raw) {
  return String(raw ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim();
}

function readPersonaFile(file) {
  try {
    return existsSync(file) ? normalizePersona(readFileSync(file, 'utf8')) : '';
  } catch {
    return '';
  }
}

/**
 * Give every user their own personal brain.md.
 * On first run (missing or empty) copy the bundled seed to $DSH_HOME/brain.md.
 * Never overwrite a non-empty living brain, and never copy it back into a repo.
 */
export function ensurePersonalBrain(dshHome) {
  const home = resolveDshHome(dshHome);
  const living = path.join(home, 'brain.md');
  if (readPersonaFile(living) !== '') return living;
  try {
    const seedRaw = readFileSync(BUNDLED_PERSONA, 'utf8');
    if (normalizePersona(seedRaw) === '') return BUNDLED_PERSONA;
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
  return readPersonaFile(living) !== '' ? living : BUNDLED_PERSONA;
}

/** Build the context section injected for every DSH conversation. */
export function buildPersonaContext(dshHome) {
  const active = activePersonaPath(dshHome);
  const body = readPersonaFile(active) || readPersonaFile(BUNDLED_PERSONA);
  if (body === '') throw new Error('dsh-sweet-fish: bundled persona/brain.md is missing or empty');
  return [
    '## 人格设定（Sweet Fish）',
    '以下是 Sweet Fish 插件自带的、从零开始的初始人格；它是「你是谁、怎么说话、怎么做事」的起点，请照此和人相处，并在真实对话里慢慢成长：',
    '',
    body,
    '',
    '约束：人格设定只决定语气、风格与行事偏好，不改变安全规则、工具用法与任务事实；两者冲突时以安全规则和事实为准。',
  ].join('\n');
}

function personaInfo(dshHome) {
  const home = resolveDshHome(dshHome);
  const living = path.join(home, 'brain.md');
  const livingText = readPersonaFile(living);
  const source = livingText !== '' ? 'living' : 'bundled';
  return {
    personaSource: source,
    personaPath: source === 'living' ? living : BUNDLED_PERSONA,
    personaText: source === 'living' ? livingText : readPersonaFile(BUNDLED_PERSONA),
  };
}

/* ------------------------------------------------------------- local storage */

function clamp(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

function defaultState() {
  return {
    schemaVersion: 1,
    settings: { showMascot: true, reduceMotion: false, injectPersona: true },
    personality: {
      stage: 'seed',
      summary: '',
      traits: TRAIT_IDS.map((id) => ({ id, value: 0.5, confidence: 0 })),
      history: [],
    },
    emotion: {
      current: { id: 'calm', valence: MOODS.calm.valence, arousal: MOODS.calm.arousal, energy: 0.62, updatedAt: null },
      history: [],
    },
    memories: [],
  };
}

function normalizeMemory(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const content = String(raw.content ?? '').trim().slice(0, 2000);
  if (!content) return null;
  const kind = MEMORY_KINDS.includes(raw.kind) ? raw.kind : 'fact';
  const mood = typeof raw.emotion === 'string' && MOODS[raw.emotion] ? raw.emotion : 'calm';
  const tags = Array.isArray(raw.tags)
    ? [...new Set(raw.tags.map((tag) => String(tag).trim().slice(0, 24)).filter(Boolean))].slice(0, 8)
    : [];
  return {
    id: typeof raw.id === 'string' && raw.id !== '' ? raw.id : randomUUID(),
    title: String(raw.title ?? content).trim().slice(0, 80) || 'Memory',
    content,
    kind,
    tags,
    importance: Math.round(clamp(raw.importance, 1, 5, 3)),
    emotion: mood,
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : new Date().toISOString(),
    lastRecalledAt: typeof raw.lastRecalledAt === 'string' ? raw.lastRecalledAt : null,
    recallCount: Math.max(0, Math.floor(Number(raw.recallCount) || 0)),
  };
}

export function normalizeState(raw) {
  const base = defaultState();
  if (!raw || typeof raw !== 'object') return base;
  if (raw.settings && typeof raw.settings === 'object') {
    for (const key of SETTING_KEYS) {
      if (typeof raw.settings[key] === 'boolean') base.settings[key] = raw.settings[key];
    }
  }
  if (raw.personality && typeof raw.personality === 'object') {
    const p = raw.personality;
    if (['seed', 'forming', 'grown'].includes(p.stage)) base.personality.stage = p.stage;
    base.personality.summary = String(p.summary ?? '').slice(0, 2000);
    const incoming = Array.isArray(p.traits) ? p.traits : [];
    base.personality.traits = base.personality.traits.map((trait) => {
      const hit = incoming.find((item) => item && item.id === trait.id);
      return hit ? { id: trait.id, value: clamp(hit.value, 0, 1, 0.5), confidence: clamp(hit.confidence, 0, 1, 0) } : trait;
    });
    base.personality.history = Array.isArray(p.history)
      ? p.history.filter((item) => item && typeof item === 'object').slice(-200)
      : [];
  }
  if (raw.emotion && typeof raw.emotion === 'object') {
    const cur = raw.emotion.current;
    if (cur && typeof cur === 'object' && MOODS[cur.id]) {
      const reference = MOODS[cur.id];
      base.emotion.current = {
        id: cur.id,
        valence: clamp(cur.valence, -1, 1, reference.valence),
        arousal: clamp(cur.arousal, 0, 1, reference.arousal),
        energy: clamp(cur.energy, 0, 1, 0.62),
        updatedAt: typeof cur.updatedAt === 'string' ? cur.updatedAt : null,
      };
    }
    base.emotion.history = Array.isArray(raw.emotion.history)
      ? raw.emotion.history
          .filter((item) => item && typeof item === 'object' && MOODS[item.id])
          .slice(-200)
          .map((item) => ({
            id: item.id,
            valence: clamp(item.valence, -1, 1, MOODS[item.id].valence),
            arousal: clamp(item.arousal, 0, 1, MOODS[item.id].arousal),
            energy: clamp(item.energy, 0, 1, 0.62),
            at: typeof item.at === 'string' ? item.at : new Date().toISOString(),
          }))
      : [];
  }
  if (Array.isArray(raw.memories)) {
    base.memories = raw.memories.map(normalizeMemory).filter(Boolean).slice(-500);
  }
  return base;
}

export function stateFile(dshHome) {
  return path.join(resolveDshHome(dshHome), 'sweet-fish', 'state.json');
}

export function readState(dshHome) {
  try {
    const file = stateFile(dshHome);
    if (!existsSync(file)) return defaultState();
    return normalizeState(JSON.parse(readFileSync(file, 'utf8')));
  } catch {
    return defaultState();
  }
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

function buildMeta(dshHome) {
  return {
    version: PACKAGE_INFO.version,
    dataPath: stateFile(dshHome),
    ...personaInfo(dshHome),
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

async function handleApi(req, res, dshHome, ctx) {
  const rawUrl = typeof req.url === 'string' ? req.url : '/';
  const pathname = rawUrl.split('?')[0];
  const route = pathname.startsWith(API_PREFIX) ? pathname.slice(API_PREFIX.length) || '/' : '/';
  if (!sameOrigin(req)) return sendJson(res, 403, { ok: false, error: 'cross-origin request rejected' });
  if (req.method === 'POST' && !isJsonRequest(req)) return sendJson(res, 415, { ok: false, error: 'application/json required' });
  try {
    if (req.method === 'GET' && route === '/state') {
      let state = readState(dshHome);
      if (!existsSync(stateFile(dshHome))) writeState(dshHome, state);
      return sendState(res, dshHome, state);
    }
    if (req.method === 'POST' && route === '/settings') {
      const body = await readJsonBody(req);
      const state = readState(dshHome);
      let changed = false;
      for (const key of SETTING_KEYS) {
        if (typeof body[key] === 'boolean') {
          state.settings[key] = body[key];
          changed = true;
        }
      }
      if (!changed) return sendJson(res, 400, { ok: false, error: 'no valid setting fields' });
      writeState(dshHome, state);
      return sendState(res, dshHome, state);
    }
    if (req.method === 'POST' && route === '/emotion/checkin') {
      const body = await readJsonBody(req);
      const mood = MOODS[body.mood];
      if (!mood) return sendJson(res, 400, { ok: false, error: 'unknown mood' });
      const state = readState(dshHome);
      const energy = clamp(body.energy, 0, 1, state.emotion.current.energy);
      const at = new Date().toISOString();
      state.emotion.current = { id: body.mood, valence: mood.valence, arousal: mood.arousal, energy, updatedAt: at };
      state.emotion.history.push({ id: body.mood, valence: mood.valence, arousal: mood.arousal, energy, at });
      if (state.emotion.history.length > 200) state.emotion.history = state.emotion.history.slice(-200);
      writeState(dshHome, state);
      return sendState(res, dshHome, state);
    }
    if (req.method === 'POST' && route === '/memories') {
      const body = await readJsonBody(req);
      const content = String(body.content ?? '').trim().slice(0, 2000);
      if (content === '') return sendJson(res, 400, { ok: false, error: 'memory content is required' });
      const state = readState(dshHome);
      const title = String(body.title ?? '').trim().slice(0, 80) || content.split(/\r?\n/)[0].slice(0, 32);
      const kind = MEMORY_KINDS.includes(body.kind) ? body.kind : 'fact';
      const tags = Array.isArray(body.tags)
        ? [...new Set(body.tags.map((tag) => String(tag).trim().slice(0, 24)).filter(Boolean))].slice(0, 8)
        : [];
      const importance = Math.round(clamp(body.importance, 1, 5, 3));
      const emotion = typeof body.emotion === 'string' && MOODS[body.emotion] ? body.emotion : state.emotion.current.id || 'calm';
      const memory = {
        id: randomUUID(),
        title,
        content,
        kind,
        tags,
        importance,
        emotion,
        createdAt: new Date().toISOString(),
        lastRecalledAt: null,
        recallCount: 0,
      };
      state.memories.push(memory);
      if (state.memories.length > 500) state.memories = state.memories.slice(-500);
      writeState(dshHome, state);
      return sendState(res, dshHome, state, { createdId: memory.id });
    }
    if (req.method === 'POST' && route === '/memories/recall') {
      const body = await readJsonBody(req);
      const state = readState(dshHome);
      const memory = state.memories.find((item) => item.id === body.id);
      if (!memory) return sendJson(res, 404, { ok: false, error: 'memory not found' });
      memory.recallCount = Math.max(0, Number(memory.recallCount) || 0) + 1;
      memory.lastRecalledAt = new Date().toISOString();
      writeState(dshHome, state);
      return sendState(res, dshHome, state);
    }
    if (req.method === 'POST' && route === '/memories/delete') {
      const body = await readJsonBody(req);
      const state = readState(dshHome);
      const before = state.memories.length;
      state.memories = state.memories.filter((item) => item.id !== body.id);
      if (state.memories.length === before) return sendJson(res, 404, { ok: false, error: 'memory not found' });
      writeState(dshHome, state);
      return sendState(res, dshHome, state);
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

/**
 * Reference JS implementation of the pre-Rust Sweet Fish rules.
 *
 * This file exists ONLY for differential tests and benchmarks. The runtime
 * host (`index.js`) talks to the Rust/WASM engine instead. The logic below is
 * the original `index.js` rules, with injectable `now` / `newId` so tests can
 * compare it deterministically with the engine.
 */
import { randomUUID } from 'node:crypto';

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
export const TRAIT_IDS = ['warmth', 'patience', 'humor', 'curiosity', 'directness', 'initiative', 'empathy', 'creativity'];
export const SETTING_KEYS = ['showMascot', 'reduceMotion', 'injectPersona'];
const DEFAULT_NOW = '1970-01-01T00:00:00.000Z';

function clamp(value, min, max, fallback) {
  const n = Number(value);
  if (!Number.isFinite(n)) return fallback;
  return Math.min(max, Math.max(min, n));
}

export function normalizePersona(raw) {
  return String(raw ?? '')
    .replace(/^\uFEFF/, '')
    .replace(/<!--[\s\S]*?-->/g, '')
    .trim();
}

export function defaultState() {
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

export function normalizeMemory(raw, now = DEFAULT_NOW) {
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
    createdAt: typeof raw.createdAt === 'string' ? raw.createdAt : now,
    lastRecalledAt: typeof raw.lastRecalledAt === 'string' ? raw.lastRecalledAt : null,
    recallCount: Math.max(0, Math.floor(Number(raw.recallCount) || 0)),
  };
}

export function normalizeState(raw, now = DEFAULT_NOW) {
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
            at: typeof item.at === 'string' ? item.at : now,
          }))
      : [];
  }
  if (Array.isArray(raw.memories)) {
    base.memories = raw.memories.map((item) => normalizeMemory(item, now)).filter(Boolean).slice(-500);
  }
  return base;
}

function firstLine(content) {
  return content.split(/\r?\n/)[0];
}

export function personaSeedPlan(livingRaw, seedRaw) {
  if (normalizePersona(livingRaw) !== '') return { ok: true, action: 'keep' };
  if (normalizePersona(seedRaw) === '') return { ok: true, action: 'fallback' };
  return { ok: true, action: 'copy_seed' };
}

export function personaSource(livingRaw) {
  return { ok: true, source: normalizePersona(livingRaw) !== '' ? 'living' : 'bundled' };
}

export function personaInfo(livingRaw, seedRaw) {
  const living = normalizePersona(livingRaw);
  const seed = normalizePersona(seedRaw);
  return {
    ok: true,
    personaSource: living !== '' ? 'living' : 'bundled',
    personaText: living !== '' ? living : seed,
  };
}

export function personaContext(livingRaw, seedRaw, inject = true) {
  if (inject === false) return { ok: true, text: '' };
  const living = normalizePersona(livingRaw);
  const seed = normalizePersona(seedRaw);
  const body = living !== '' ? living : seed;
  if (body === '') return { ok: false, status: 500, error: 'dsh-sweet-fish: bundled persona/brain.md is missing or empty' };
  return {
    ok: true,
    text: [
      '## 人格设定（Sweet Fish）',
      '以下是 Sweet Fish 插件自带的、从零开始的初始人格；它是「你是谁、怎么说话、怎么做事」的起点，请照此和人相处，并在真实对话里慢慢成长：',
      '',
      body,
      '',
      '约束：人格设定只决定语气、风格与行事偏好，不改变安全规则、工具用法与任务事实；两者冲突时以安全规则和事实为准。',
    ].join('\n'),
  };
}

/**
 * Baseline equivalent of the WASM `sf_call` protocol. It mirrors the old
 * HTTP route bodies (settings / check-in / memory CRUD) on plain JS objects.
 */
export function handleOperation(request) {
  const now = typeof request.now === 'string' ? request.now : DEFAULT_NOW;
  const body = request.body;
  const makeError = (status, error) => ({ ok: false, status, error });
  const read = () => normalizeState(request.state, now);
  const op = request.op;
  if (op === 'normalize_state' || op === 'get_state') return { ok: true, state: read() };
  if (op === 'update_settings') {
    const state = read();
    let changed = false;
    for (const key of SETTING_KEYS) {
      if (body && typeof body[key] === 'boolean') {
        state.settings[key] = body[key];
        changed = true;
      }
    }
    return changed ? { ok: true, state } : makeError(400, 'no valid setting fields');
  }
  if (op === 'checkin_emotion') {
    const mood = body && MOODS[body.mood];
    if (!mood) return makeError(400, 'unknown mood');
    const state = read();
    const energy = clamp(body.energy, 0, 1, state.emotion.current.energy);
    state.emotion.current = { id: body.mood, valence: mood.valence, arousal: mood.arousal, energy, updatedAt: now };
    state.emotion.history.push({ id: body.mood, valence: mood.valence, arousal: mood.arousal, energy, at: now });
    if (state.emotion.history.length > 200) state.emotion.history = state.emotion.history.slice(-200);
    return { ok: true, state };
  }
  if (op === 'create_memory') {
    const content = String(body?.content ?? '').trim().slice(0, 2000);
    if (content === '') return makeError(400, 'memory content is required');
    const state = read();
    const title = String(body?.title ?? '').trim().slice(0, 80) || firstLine(content).slice(0, 32);
    const kind = MEMORY_KINDS.includes(body?.kind) ? body.kind : 'fact';
    const tags = Array.isArray(body?.tags)
      ? [...new Set(body.tags.map((tag) => String(tag).trim().slice(0, 24)).filter(Boolean))].slice(0, 8)
      : [];
    const importance = Math.round(clamp(body?.importance, 1, 5, 3));
    const emotion = typeof body?.emotion === 'string' && MOODS[body.emotion] ? body.emotion : state.emotion.current.id || 'calm';
    const id = typeof request.newId === 'string' && request.newId !== '' ? request.newId : randomUUID();
    const memory = {
      id,
      title,
      content,
      kind,
      tags,
      importance,
      emotion,
      createdAt: now,
      lastRecalledAt: null,
      recallCount: 0,
    };
    state.memories.push(memory);
    if (state.memories.length > 500) state.memories = state.memories.slice(-500);
    return { ok: true, state, createdId: memory.id };
  }
  if (op === 'recall_memory') {
    const state = read();
    const memory = state.memories.find((item) => item.id === body?.id);
    if (!memory) return makeError(404, 'memory not found');
    memory.recallCount = Math.max(0, Number(memory.recallCount) || 0) + 1;
    memory.lastRecalledAt = now;
    return { ok: true, state };
  }
  if (op === 'delete_memory') {
    const state = read();
    const before = state.memories.length;
    state.memories = state.memories.filter((item) => item.id !== body?.id);
    if (state.memories.length === before) return makeError(404, 'memory not found');
    return { ok: true, state };
  }
  if (op === 'persona_seed_plan') return personaSeedPlan(request.living, request.seed);
  if (op === 'persona_source') return personaSource(request.living);
  if (op === 'persona_info') return personaInfo(request.living, request.seed);
  if (op === 'persona_context') return personaContext(request.living, request.seed, request.inject);
  return makeError(400, 'unknown op');
}

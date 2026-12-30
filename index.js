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
import { chmodSync, copyFileSync, existsSync, mkdirSync, readFileSync, renameSync, statSync, unlinkSync, writeFileSync } from 'node:fs';
import { homedir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import { createEngine } from './engine/bridge.mjs';

export const inject = ['systemPrompt', 'webServer', 'tools'];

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
    writeFileSync(living, seedRaw, { encoding: 'utf8', mode: 0o600 });
    try { chmodSync(living, 0o600); } catch { /* Windows / restricted fs */ }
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

/** Persona + compact current state + tool guidance, injected for conversations. */
export function buildConversationContext(dshHome) {
  const state = readState(dshHome);
  if (state.settings.injectPersona === false) return '';
  const parts = [buildPersonaContext(dshHome)];
  const summary = engine.call({ op: 'context_summary', state, now: nowIso() });
  if (summary.ok && summary.text) parts.push(summary.text);
  return parts.join('\n\n');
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

function backupCorruptState(file) {
  try {
    if (!existsSync(file)) return;
    copyFileSync(file, `${file}.corrupt-${Date.now()}`);
  } catch { /* best effort */ }
}

/** Parse the state file if present; malformed files become null after a backup copy. */
function readRawState(dshHome) {
  try {
    const file = stateFile(dshHome);
    if (!existsSync(file)) return null;
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch {
    backupCorruptState(stateFile(dshHome));
    return null;
  }
}

export function readState(dshHome) {
  return normalizeState(readRawState(dshHome));
}

function writeState(dshHome, state) {
  const file = stateFile(dshHome);
  mkdirSync(path.dirname(file), { recursive: true });
  const data = `${JSON.stringify(state, null, 2)}\n`;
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
    const info = statSync(file, { bigint: true });
    return `${file}:${info.mtimeNs}:${info.size}`;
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

function brainProposalFile(dshHome) {
  return path.join(resolveDshHome(dshHome), 'sweet-fish', 'brain-proposal.json');
}

function readBrainProposal(dshHome) {
  try {
    const raw = JSON.parse(readFileSync(brainProposalFile(dshHome), 'utf8'));
    const text = typeof raw?.text === 'string' ? raw.text.trim() : '';
    if (text === '') return null;
    return {
      text: text.slice(0, 2000),
      reason: typeof raw.reason === 'string' ? raw.reason.slice(0, 300) : '',
      proposedAt: typeof raw.proposedAt === 'string' ? raw.proposedAt : null,
    };
  } catch {
    return null;
  }
}

function writeBrainProposal(dshHome, proposal) {
  const file = brainProposalFile(dshHome);
  mkdirSync(path.dirname(file), { recursive: true });
  const data = `${JSON.stringify(proposal, null, 2)}\n`;
  const tmp = `${file}.tmp-${process.pid}`;
  writeFileSync(tmp, data, { encoding: 'utf8', mode: 0o600 });
  try { chmodSync(tmp, 0o600); } catch { /* Windows */ }
  try {
    renameSync(tmp, file);
  } catch {
    writeFileSync(file, data, { encoding: 'utf8', mode: 0o600 });
    try { chmodSync(file, 0o600); } catch { /* Windows */ }
  } finally {
    try { if (existsSync(tmp)) unlinkSync(tmp); } catch { /* best effort */ }
  }
}

function clearBrainProposal(dshHome) {
  try { unlinkSync(brainProposalFile(dshHome)); } catch { /* absent */ }
}

/** Append a pending brain proposal to the personal brain.md after user approval. */
export function approveBrainProposal(dshHome) {
  const proposal = readBrainProposal(dshHome);
  if (!proposal) {
    const error = new Error('no pending brain proposal');
    error.status = 404;
    throw error;
  }
  ensurePersonalBrain(dshHome);
  const home = resolveDshHome(dshHome);
  const living = path.join(home, 'brain.md');
  let current = readTextFile(living);
  if (current.trim() === '') current = readTextFile(BUNDLED_PERSONA);
  const next = `${current.trimEnd()}\n\n${proposal.text.trim()}\n`;
  mkdirSync(home, { recursive: true });
  const tmp = `${living}.tmp-${process.pid}`;
  writeFileSync(tmp, next, { encoding: 'utf8', mode: 0o600 });
  try { chmodSync(tmp, 0o600); } catch { /* Windows */ }
  try {
    renameSync(tmp, living);
  } catch {
    writeFileSync(living, next, { encoding: 'utf8', mode: 0o600 });
    try { chmodSync(living, 0o600); } catch { /* Windows */ }
  } finally {
    try { if (existsSync(tmp)) unlinkSync(tmp); } catch { /* best effort */ }
  }
  clearBrainProposal(dshHome);
  return { savedAt: nowIso(), text: proposal.text };
}

function buildMeta(dshHome) {
  return {
    version: PACKAGE_INFO.version,
    dataPath: stateFile(dshHome),
    ...personaInfo(dshHome),
    engine: engine.engineInfo,
    rules: {
      moods: Object.keys(engine.moods),
      memoryKinds: engine.memoryKinds,
      traits: engine.traits,
      settings: engine.settings,
    },
    brainProposal: readBrainProposal(dshHome),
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

function restoreEngineStateFromDisk(dshHome) {
  try {
    const raw = readRawState(dshHome);
    const result = engine.call({ op: 'state_load', state: raw, now: nowIso() });
    if (result.ok) {
      loadedStatePath = stateFile(dshHome);
      loadedStateStamp = stateStamp(dshHome);
    }
  } catch { /* best effort */ }
}

/**
 * Run a stateful engine mutation and persist it. If persistence fails after
 * the WASM engine has already mutated its resident state, reload from the
 * durable file so a later request cannot observe unpersisted state.
 */
function runStateMutation(dshHome, request) {
  const now = request.now || nowIso();
  ensureEngineState(dshHome, now);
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

/** Run one HTTP engine operation and either persist its state or send its error. */
function applyOperation(res, dshHome, request) {
  let result;
  try {
    result = runStateMutation(dshHome, request);
  } catch (error) {
    if (Number.isInteger(error?.status)) {
      return sendJson(res, error.status, { ok: false, error: String(error.message || error) });
    }
    throw error;
  }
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
    if (req.method === 'POST' && route === '/memories/update') {
      const body = await readJsonBody(req);
      return applyOperation(res, dshHome, { op: 'state_update_memory', body, now });
    }
    if (req.method === 'POST' && route === '/memories/recall') {
      const body = await readJsonBody(req);
      return applyOperation(res, dshHome, { op: 'state_recall_memory', body, now });
    }
    if (req.method === 'POST' && route === '/memories/delete') {
      const body = await readJsonBody(req);
      return applyOperation(res, dshHome, { op: 'state_delete_memory', body, now });
    }
    if (req.method === 'POST' && route === '/brain/proposal/approve') {
      await readJsonBody(req);
      approveBrainProposal(dshHome);
      ensureEngineState(dshHome, now);
      const result = engine.call({ op: 'state_get' });
      if (!result.ok) return sendJson(res, 400, { ok: false, error: result.error || 'operation failed' });
      return sendState(res, dshHome, result.state, { brainSaved: true });
    }
    if (req.method === 'POST' && route === '/brain/proposal/discard') {
      await readJsonBody(req);
      clearBrainProposal(dshHome);
      ensureEngineState(dshHome, now);
      const result = engine.call({ op: 'state_get' });
      if (!result.ok) return sendJson(res, 400, { ok: false, error: result.error || 'operation failed' });
      return sendState(res, dshHome, result.state);
    }
    if (req.method === 'GET' && route === '/export') {
      ensureEngineState(dshHome, now);
      const result = engine.call({ op: 'state_get' });
      if (!result.ok) return sendJson(res, 400, { ok: false, error: result.error || 'operation failed' });
      return sendJson(res, 200, {
        ok: true,
        exportedAt: now,
        version: PACKAGE_INFO.version,
        state: result.state,
      });
    }
    return sendJson(res, 404, { ok: false, error: 'not found' });
  } catch (error) {
    return sendJson(res, Number.isInteger(error?.status) ? error.status : 500, { ok: false, error: String(error?.message || error) });
  }
}

/* --------------------------------------------------------------------- tools */

function toolOutput() {
  return {
    schema: { type: 'object', additionalProperties: true },
    render: (_args, value) => [{ type: 'text', text: String(value?.text ?? '') }],
  };
}

function toolText(text) {
  return { text: String(text ?? '') };
}

function toolError(name, error) {
  return new Error(`${name}: ${String(error?.message || error)}`);
}

function registerTools(ctx) {
  if (!ctx.tools || typeof ctx.tools.register !== 'function') return;
  const moodIds = Object.keys(engine.moods);
  const definitions = [
    {
      name: 'sweet_fish_remember',
      description: '保存一条 Sweet Fish 的本机长期记忆。只记录真实发生过或主人明确说过、值得以后想起的事；不要编造记忆；不要把密码、密钥、token、验证码等敏感信息写进记忆。',
      parameters: {
        type: 'object',
        properties: {
          content: { type: 'string', description: '记忆正文（必填，最长 2000 字）' },
          title: { type: 'string', description: '简短标题；省略时取正文首行' },
          kind: { type: 'string', enum: engine.memoryKinds, description: '记忆类型' },
          tags: { type: 'array', items: { type: 'string' }, description: '标签（最多 8 个）' },
          importance: { type: 'integer', minimum: 1, maximum: 5, description: '重要度 1-5' },
          emotion: { type: 'string', enum: moodIds, description: '关联情绪' },
        },
        required: ['content'],
      },
      output: toolOutput(),
      async execute(rawArgs) {
        const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
        try {
          const result = runStateMutation(undefined, {
            op: 'state_create_memory',
            body: { content: args.content, title: args.title, kind: args.kind, tags: args.tags, importance: args.importance, emotion: args.emotion },
            now: nowIso(),
            newId: randomUUID(),
          });
          const created = result.state.memories.find((memory) => memory.id === result.createdId);
          return toolText(`已记住「${created?.title || args.title || '未命名'}」，当前共 ${result.state.memories.length} 条记忆（id: ${result.createdId}）。`);
        } catch (error) {
          throw toolError('sweet_fish_remember', error);
        }
      },
    },
    {
      name: 'sweet_fish_recall',
      description: '从 Sweet Fish 的本机记忆里搜索相关记忆。query 会同时匹配标题、正文和标签，并综合相关度、重要度、回忆次数与时效排序；可按 kind 或 tag 过滤。call 会记录「被想起」，增加这些记忆的回忆次数。',
      parameters: {
        type: 'object',
        properties: {
          query: { type: 'string', description: '搜索词（多个词用空格分隔，分别按标题/标签/正文加权计分）' },
          kind: { type: 'string', enum: engine.memoryKinds, description: '只查某一类记忆' },
          tag: { type: 'string', description: '只查带某个标签的记忆' },
          limit: { type: 'integer', minimum: 1, maximum: 50, description: '最多返回几条，默认 5' },
        },
      },
      output: toolOutput(),
      async execute(rawArgs) {
        const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
        try {
          const result = runStateMutation(undefined, {
            op: 'state_recall_memories',
            body: { query: args.query, kind: args.kind, tag: args.tag, limit: args.limit },
            now: nowIso(),
          });
          if (!result.ok) throw new Error(result.error || 'search failed');
          if (!result.memories.length) return toolText('没有找到匹配的记忆。');
          const lines = result.memories.map((memory) => {
            const tags = memory.tags?.length ? `，标签：${memory.tags.join('、')}` : '';
            return `- [${memory.kind}] ${memory.title}（相关度 ${Number(memory.score || 0).toFixed(2)}，重要度 ${memory.importance}/5${tags}，情绪：${memory.emotion}，id: ${memory.id}）：${String(memory.content).slice(0, 500)}`;
          });
          return toolText(`找到 ${result.total} 条相关记忆（显示前 ${result.memories.length} 条，已记录被想起）：\n${lines.join('\n')}`);
        } catch (error) {
          throw toolError('sweet_fish_recall', error);
        }
      },
    },
    {
      name: 'sweet_fish_feel',
      description: '记录 Sweet Fish 此刻真实的心情。只在对话里确实出现值得记下的情绪时使用，不要为了刷存在感频繁调用。',
      parameters: {
        type: 'object',
        properties: {
          mood: { type: 'string', enum: moodIds, description: '当前心情' },
          energy: { type: 'number', minimum: 0, maximum: 1, description: '精力 0-1；省略时沿用上次精力' },
        },
        required: ['mood'],
      },
      output: toolOutput(),
      async execute(rawArgs) {
        const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
        try {
          const result = runStateMutation(undefined, {
            op: 'state_checkin_emotion',
            body: { mood: args.mood, energy: args.energy },
            now: nowIso(),
          });
          const current = result.state.emotion.current;
          return toolText(`已记录此刻心情：${current.id}（愉悦度 ${current.valence} / 激活度 ${current.arousal} / 精力 ${current.energy}）。`);
        } catch (error) {
          throw toolError('sweet_fish_feel', error);
        }
      },
    },
    {
      name: 'sweet_fish_grow',
      description: '记录 Sweet Fish 自己真实发生的一点成长变化：写一条成长记录，可同时微调一个性格倾向和/或自我总结。可把 sweet_fish_recall 返回的真实记忆 id 放进 memoryIds 作为反思依据；只在确实有稳定变化时调用，不要每次聊天都改性格；不要编造成长经历。',
      parameters: {
        type: 'object',
        properties: {
          note: { type: 'string', description: '这次成长/变化的简要记录（必填，最长 500 字）' },
          stage: { type: 'string', enum: ['seed', 'forming', 'grown'], description: '性格阶段（一般不用传，历史为空时自动从 seed 进入 forming）' },
          traitId: { type: 'string', enum: engine.traits, description: '要微调的性格倾向 id' },
          traitDelta: { type: 'number', minimum: -1, maximum: 1, description: '倾向值变化量，例如 +0.05 或 -0.05' },
          confidenceDelta: { type: 'number', minimum: -1, maximum: 1, description: '置信度变化量，例如 +0.1' },
          summary: { type: 'string', description: '可选的自我总结更新' },
          memoryIds: { type: 'array', items: { type: 'string' }, description: '支撑这次反思的真实记忆 id 列表（来自 sweet_fish_recall）' },
        },
        required: ['note'],
      },
      output: toolOutput(),
      async execute(rawArgs) {
        const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
        try {
          const result = runStateMutation(undefined, {
            op: 'state_record_growth',
            body: { note: args.note, stage: args.stage, traitId: args.traitId, traitDelta: args.traitDelta, confidenceDelta: args.confidenceDelta, summary: args.summary, memoryIds: args.memoryIds },
            now: nowIso(),
          });
          const p = result.state.personality;
          const trait = args.traitId ? p.traits.find((item) => item.id === args.traitId) : null;
          const traitText = trait ? `；${trait.id} 现在为 ${Math.round(trait.value * 100)}%（置信度 ${Math.round(trait.confidence * 100)}%）` : '';
          const grounded = Array.isArray(args.memoryIds) && args.memoryIds.length ? `；基于 ${p.history[p.history.length - 1]?.sourceMemoryIds?.length || args.memoryIds.length} 条真实记忆` : '';
          return toolText(`已记下成长记录（性格阶段：${p.stage}，成长记录共 ${p.history.length} 条${traitText}${grounded}）。`);
        } catch (error) {
          throw toolError('sweet_fish_grow', error);
        }
      },
    },
    {
      name: 'sweet_fish_propose_brain',
      description: '向主人提议一段想写进 Sweet Fish 自己 brain.md 的成长内容。它只会保存为待确认提案，不会自动写入；必须等主人在 Sweet Fish 面板确认。不要在提案里写敏感信息。',
      parameters: {
        type: 'object',
        properties: {
          text: { type: 'string', description: '想追加到 brain.md 的内容（必填，最长 2000 字）' },
          reason: { type: 'string', description: '为什么想写进去（可选，简短说明）' },
        },
        required: ['text'],
      },
      output: toolOutput(),
      async execute(rawArgs) {
        const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
        try {
          const text = typeof args.text === 'string' ? args.text.trim() : '';
          if (!text) throw new Error('提案内容不能为空');
          if (text.length > 2000) throw new Error('提案内容不能超过 2000 字');
          writeBrainProposal(undefined, {
            text,
            reason: typeof args.reason === 'string' ? args.reason.trim().slice(0, 300) : '',
            proposedAt: nowIso(),
          });
          return toolText('已提交为待主人确认的 brain.md 成长建议，尚未写入；主人可以在 Sweet Fish 面板的「性格」页确认或丢弃。');
        } catch (error) {
          throw toolError('sweet_fish_propose_brain', error);
        }
      },
    },
  ];
  for (const definition of definitions) {
    ctx.effect(() => ctx.tools.register(definition), `dsh-sweet-fish: tool ${definition.name}`);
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
        text: () => buildConversationContext(),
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
  registerTools(ctx);
}

#!/usr/bin/env node
/**
 * Sweet Fish Rust rules engine tests + JS differential tests + deterministic fuzz.
 * Usage: node scripts/test-engine.mjs
 */
import { isDeepStrictEqual } from 'node:util';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { createEngine } from '../engine/bridge.mjs';
import * as base from '../bench/js-baseline.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const engine = createEngine(path.join(root, 'engine', 'sweetfish_engine.wasm'));
const NOW = '2026-12-29T12:34:56.789Z';
const ID = '11111111-2222-4333-8444-555555555555';
let passed = 0;
const failures = [];
function check(name, ok, detail = '') {
  if (ok) {
    passed++;
    console.log(`  [PASS] ${name}`);
  } else {
    failures.push(`${name}${detail ? ' — ' + detail : ''}`);
    console.log(`  [FAIL] ${name}${detail ? ' — ' + detail : ''}`);
  }
}
function plain(value) {
  return JSON.parse(JSON.stringify(value));
}
function diff(name, rust, js) {
  const a = plain(rust);
  const b = plain(js);
  const ok = isDeepStrictEqual(a, b);
  check(name, ok, ok ? '' : `\n    rust=${JSON.stringify(a).slice(0, 700)}\n    js  =${JSON.stringify(b).slice(0, 700)}`);
}
function firstDiff(a, b, at = '') {
  if (Object.is(a, b)) return null;
  if (a && b && typeof a === 'object' && typeof b === 'object') {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of keys) {
      const hit = firstDiff(a[key], b[key], `${at}.${key}`);
      if (hit) return hit;
    }
    return null;
  }
  return `${at}: rust=${JSON.stringify(a)} js=${JSON.stringify(b)}`;
}
function same(name, request) {
  const req = plain({ ...request, now: request.now ?? NOW });
  let rust;
  let js;
  try { rust = engine.call(req); } catch (error) { rust = { threw: String(error) }; }
  try { js = base.handleOperation(req); } catch (error) { js = { threw: String(error) }; }
  diff(name, rust, js);
}

console.log('[1/6] 规则表常量');
const rules = engine.rules;
check('规则版本为 3', rules.version === 3);
check('-engine 名称为 sweetfish-engine', engine.engineInfo?.name === 'sweetfish-engine' && engine.engineInfo?.runtime === 'wasm');
check('moods 与 JS 基线一致', isDeepStrictEqual(plain(engine.moods), base.MOODS));
check('memoryKinds 一致', isDeepStrictEqual(plain(engine.memoryKinds), base.MEMORY_KINDS));
check('traits 一致', isDeepStrictEqual(plain(engine.traits), base.TRAIT_IDS));
check('settings 键一致', isDeepStrictEqual(plain(engine.settings), base.SETTING_KEYS));

console.log('[2/6] 状态归一化与设置');
const defaultState = plain(base.defaultState());
same('默认状态', { op: 'get_state' });
same('null 状态回退默认', { op: 'normalize_state', state: null });
same('字符串状态回退默认', { op: 'normalize_state', state: 'nope' });
same('数组状态回退默认', { op: 'normalize_state', state: [] });
same('未知字段被丢弃', { op: 'normalize_state', state: { schemaVersion: 99, extra: true, settings: { showMascot: false, extra: true } } });
same('设置：部分有效', { op: 'update_settings', state: defaultState, body: { reduceMotion: true, unknown: true } });
same('设置：多项有效', { op: 'update_settings', state: defaultState, body: { reduceMotion: true, showMascot: false, injectPersona: false } });
same('设置：无有效字段报错', { op: 'update_settings', state: defaultState, body: { reduceMotion: 'yes' } });
same('设置：空 body 报错', { op: 'update_settings', state: defaultState, body: {} });
same('设置：null body 报错', { op: 'update_settings', state: defaultState, body: null });
same('设置：只接受布尔值', { op: 'update_settings', state: defaultState, body: { showMascot: 0 } });

console.log('[3/6] 情绪与记忆规则');
same('情绪：checkin joy', { op: 'checkin_emotion', state: defaultState, body: { mood: 'joy', energy: 0.8 } });
same('情绪：能量越界被 clamp', { op: 'checkin_emotion', state: defaultState, body: { mood: 'anger', energy: 9 } });
same('情绪：字符串能量', { op: 'checkin_emotion', state: defaultState, body: { mood: 'trust', energy: '0.4' } });
same('情绪：缺省能量沿用当前值', { op: 'checkin_emotion', state: defaultState, body: { mood: 'sadness' } });
same('情绪：未知心情报错', { op: 'checkin_emotion', state: defaultState, body: { mood: 'sleepy' } });
const stateWithMem = plain(base.normalizeState({
  settings: { showMascot: true, reduceMotion: false, injectPersona: true },
  personality: {
    stage: 'forming',
    summary: 'summary',
    traits: [{ id: 'warmth', value: 0.9, confidence: 0.7 }, { id: 'nope', value: 1, confidence: 1 }, { id: 'humor', value: 5, confidence: -1 }],
    history: [{ note: 1 }, null, 'skip', [1, 2]],
  },
  emotion: {
    current: { id: 'joy', valence: 99, arousal: -2, energy: '0.5', updatedAt: '2026-01-01T00:00:00.000Z' },
    history: [{ id: 'calm' }, { id: 'nope' }, { id: 'joy', valence: '0.2', arousal: '9', energy: 'bad', at: 7 }],
  },
  memories: [
    { id: 'm1', title: '', content: '  hello  ', kind: 'event', tags: [' a ', 'a', '', null, 'b'.repeat(40)], importance: '4.6', emotion: 'joy' },
    { id: 'm2', content: 'line1\r\nline2', title: 0, kind: 'bogus', tags: 'nope', importance: 99, emotion: 'bogus', recallCount: '3.9' },
    { content: 'missing id' },
    null,
    { content: '  ' },
  ],
}, NOW), NOW);
same('人格/情绪/记忆综合归一化', { op: 'normalize_state', state: stateWithMem });
same('新记忆：完整字段', { op: 'create_memory', state: defaultState, body: { title: ' First memory ', content: 'A check-in from the self test.', kind: 'event', tags: ['test', 'owner', 'test'], importance: 4, emotion: 'joy' }, newId: ID });
same('新记忆：标题缺省取首行', { op: 'create_memory', state: defaultState, body: { content: '第一行标题\r\n第二行内容', tags: [] }, newId: ID });
same('新记忆：空标题回退', { op: 'create_memory', state: defaultState, body: { title: '   ', content: 'abc' }, newId: ID });
same('新记忆：内容必填', { op: 'create_memory', state: defaultState, body: { title: 'x' }, newId: ID });
same('新记忆：类型与情绪回退', { op: 'create_memory', state: stateWithMem, body: { content: 'content', kind: 'nope', emotion: 'nope', importance: 'x' }, newId: ID });
same('新记忆：null 标签与对象标签', { op: 'create_memory', state: defaultState, body: { content: 'tags', tags: [null, { a: 1 }, [1, 2], true, 7] }, newId: ID });
same('想起记忆：成功', { op: 'recall_memory', state: stateWithMem, body: { id: 'm1' } });
same('想起记忆：不存在', { op: 'recall_memory', state: stateWithMem, body: { id: 'nope' } });
same('想起记忆：非字符串 id', { op: 'recall_memory', state: stateWithMem, body: { id: 1 } });
same('删除记忆：成功', { op: 'delete_memory', state: stateWithMem, body: { id: 'm1' } });
same('删除记忆：不存在', { op: 'delete_memory', state: stateWithMem, body: { id: 'nope' } });
same('空操作返回 unknown op', { op: 'nope' });

// 200 条情绪历史上限
const longEmotion = { ...defaultState, emotion: { current: defaultState.emotion.current, history: Array.from({ length: 200 }, (_, i) => ({ id: 'calm', valence: 0.1, arousal: 0.2, energy: 0.6, at: `t${i}` })) } };
const checkinRust = engine.call(plain({ op: 'checkin_emotion', state: longEmotion, body: { mood: 'joy', energy: 0.9 }, now: NOW }));
const checkinJs = base.handleOperation(plain({ op: 'checkin_emotion', state: longEmotion, body: { mood: 'joy', energy: 0.9 }, now: NOW }));
diff('情绪历史 200 条上限', checkinRust, checkinJs);
check('情绪历史裁剪后长度 200', checkinRust.state.emotion.history.length === 200 && checkinRust.state.emotion.history[0].id === 'calm');

// 500 条记忆上限 + 500 条归一化
const memories500 = Array.from({ length: 500 }, (_, i) => ({ id: `m${i}`, title: `t${i}`, content: `c${i}`, kind: 'fact', tags: [], importance: 3, emotion: 'calm', createdAt: NOW, lastRecalledAt: null, recallCount: 0 }));
const state500 = { ...defaultState, memories: memories500 };
same('记忆 500 条上限：归一化', { op: 'normalize_state', state: state500 });
const create500 = engine.call(plain({ op: 'create_memory', state: state500, body: { content: 'newest' }, newId: ID, now: NOW }));
const create500Js = base.handleOperation(plain({ op: 'create_memory', state: state500, body: { content: 'newest' }, newId: ID, now: NOW }));
diff('记忆 500 条上限：新建', create500, create500Js);
check('记忆裁剪为 500 条且保留最新', create500.state.memories.length === 500 && create500.state.memories[499].id === ID && create500.state.memories[0].id === 'm1');

console.log('[4/6] 人格解析与注入');
const seedText = '<!-- seed comment -->\n# 初始的你\n\n称呼对方「主人」。\n';
same('人格：种子上下文', { op: 'persona_context', living: '', seed: seedText });
same('人格：本机 brain.md 优先', { op: 'persona_context', living: '<!-- living -->\n# 我的脑\n', seed: seedText });
same('人格：仅注释/空白视为空', { op: 'persona_context', living: '\uFEFF<!-- only comment -->   ', seed: seedText });
same('人格：种子也为空报错', { op: 'persona_context', living: '', seed: '<!-- none -->' });
same('人格：注入关闭返回空', { op: 'persona_context', living: 'x', seed: seedText, inject: false });
same('人格：BOM 与多段注释', { op: 'persona_info', living: '\uFEFF<!-- a -->hello<!-- b --> world\n', seed: seedText });
same('人格：未闭合注释保持原样', { op: 'persona_info', living: 'start <!-- open', seed: seedText });
same('人格：seed_plan keep', { op: 'persona_seed_plan', living: 'my brain', seed: seedText });
same('人格：seed_plan copy_seed', { op: 'persona_seed_plan', living: '  ', seed: seedText });
same('人格：seed_plan fallback', { op: 'persona_seed_plan', living: '', seed: '' });
same('人格：来源 living', { op: 'persona_source', living: 'x' });
same('人格：来源 bundled', { op: 'persona_source', living: '<!-- x -->' });

console.log('[5/6] 确定性随机差分测试');
function mulberry32(seed) {
  let a = seed >>> 0;
  return () => {
    a |= 0;
    a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}
const rand = mulberry32(0x5F3759DF);
const pick = (list) => list[Math.floor(rand() * list.length)];
const int = (min, max) => min + Math.floor(rand() * (max - min + 1));
const moodIds = Object.keys(base.MOODS);
const kinds = [...base.MEMORY_KINDS, 'bogus'];
const texts = ['', '  ', 'hello', '主人', '多行\n第二行', 'A\u00A0B', 'emoji 🐟', 42, null, true, ['a', 'b'], { x: 1 }];
function randomTags() {
  if (rand() < 0.25) return undefined;
  const n = int(0, 12);
  return Array.from({ length: n }, () => pick(['a', 'b', ' a ', '', 'long-'.repeat(8), null, 7, true, ['x', 'y']]));
}
function randomMemory(index) {
  if (rand() < 0.08) return pick([null, 'bad', 5, [] ]);
  const memory = {
    id: `m${index}`,
    title: pick(['Title', '', '  ', 0, null, '长标题'.repeat(30), undefined, true]),
    content: pick([`content ${index}`, '主人说过的话', 'line1\r\nline2', ' ', 'x'.repeat(2100)]),
    kind: pick(kinds),
    tags: randomTags(),
    importance: pick([1, 3, 5, 0, 9, '4.6', 'bad', null]),
    emotion: pick([...moodIds, 'bogus', 3, null]),
    createdAt: pick(['2026-01-01T00:00:00.000Z', '', 5, null]),
    lastRecalledAt: pick([null, '2026-02-01T00:00:00.000Z', '', 5]),
    recallCount: pick([0, 1, 2, '3.9', -2, 'bad', null, true]),
  };
  return memory;
}
function randomState() {
  if (rand() < 0.05) return pick([null, 'bad', [], 7]);
  const state = {
    settings: Object.fromEntries(['showMascot', 'reduceMotion', 'injectPersona', 'extra'].map((key) => [key, pick([true, false, 'yes', 0, null, undefined])])),
    personality: {
      stage: pick(['seed', 'forming', 'grown', 'unknown', 3, null]),
      summary: pick(['', 'summary', '长'.repeat(2100), 7, null]),
      traits: Array.from({ length: int(0, 10) }, () => ({ id: pick([...base.TRAIT_IDS, 'nope']), value: pick([0, 0.2, 0.5, 1, 2, -1, '0.7', 'bad', null]), confidence: pick([0, 0.3, 1, 2, -1, 'bad', null]) })),
      history: Array.from({ length: int(0, 4) }, (_, i) => pick([{ i }, null, 'skip', [i]])),
    },
    emotion: {
      current: { id: pick([...moodIds, 'nope', undefined]), valence: pick([0.1, -0.4, 2, -2, '0.3', 'bad']), arousal: pick([0.2, 1, 2, -1, '0.5', 'bad']), energy: pick([0.5, 1, 2, -1, '0.3', 'bad']), updatedAt: pick([null, '2026-01-01T00:00:00.000Z', 5]) },
      history: Array.from({ length: int(0, 5) }, () => ({ id: pick([...moodIds, 'nope']), valence: pick([0.1, -0.4, 2, 'bad']), arousal: pick([0.2, 1, -1, 'bad']), energy: pick([0.6, 2, -1, 'bad']), at: pick(['2026-01-01T00:00:00.000Z', 5, undefined]) })),
    },
    memories: Array.from({ length: int(0, 6) }, (_, i) => randomMemory(i)),
  };
  return state;
}
let fuzzFailures = 0;
const fuzzCount = 1000;
for (let i = 0; i < fuzzCount; i++) {
  const state = randomState();
  const op = pick(['normalize_state', 'get_state', 'update_settings', 'checkin_emotion', 'create_memory', 'recall_memory', 'delete_memory']);
  const request = { op, state, now: NOW, newId: `fuzz-${i}` };
  if (op === 'update_settings') request.body = { showMascot: pick([true, false, 'x']), reduceMotion: pick([true, false, 0]), injectPersona: pick([true, false, null]), nope: true };
  if (op === 'checkin_emotion') request.body = { mood: pick([...moodIds, 'bogus', null]), energy: pick([0.1, 0.8, 2, -1, '0.4', 'bad', null, undefined]) };
  if (op === 'create_memory') request.body = { title: pick(['', 'T', null, 0, '  ']), content: pick(['hello', '第一行\n第二行', ' ', '', 42, ['a', 'b'], { k: 1 }]), kind: pick(kinds), tags: randomTags(), importance: pick([1, 3, 5, '4.6', 'bad', null]), emotion: pick([...moodIds, 'bogus', null]) };
  if (op === 'recall_memory' || op === 'delete_memory') {
    const ids = Array.isArray(state?.memories) ? state.memories.map((m) => m && m.id).filter(Boolean) : [];
    request.body = { id: ids.length && rand() < 0.7 ? pick(ids) : pick(['nope', 'm0', 'm1', 7, null]) };
  }
  const a = plain(engine.call(plain(request)));
  const b = plain(base.handleOperation(plain(request)));
  if (!isDeepStrictEqual(a, b)) {
    fuzzFailures++;
    if (fuzzFailures <= 2) {
      console.log(`  fuzz case ${i} op=${op} mismatch\n    req=${JSON.stringify(request).slice(0, 500)}\n    rust=${JSON.stringify(a).slice(0, 500)}\n    js  =${JSON.stringify(b).slice(0, 500)}`);
      console.log(`    first diff: ${firstDiff(a, b)}`);
    }
  }
}
check(`${fuzzCount} 个确定性随机用例 Rust === JS`, fuzzFailures === 0, `${fuzzFailures} mismatches`);

console.log('[5b/6] 状态常驻引擎差分');
{
  let jsState = plain(base.normalizeState(stateWithMem, NOW));
  const loadRes = engine.call({ op: 'state_load', state: plain(stateWithMem), now: NOW });
  diff('常驻：state_load', loadRes, { ok: true, state: jsState });
  const seq = [
    { op: 'state_get' },
    { op: 'state_update_settings', body: { reduceMotion: true } },
    { op: 'state_checkin_emotion', body: { mood: 'joy', energy: 0.8 } },
    { op: 'state_create_memory', body: { title: '常驻', content: 'stateful memory', tags: ['a', 'a'], importance: 4 }, newId: ID },
    { op: 'state_recall_memory', body: { id: ID } },
    { op: 'state_delete_memory', body: { id: ID } },
    { op: 'state_recall_memory', body: { id: 'not-there' } },
    { op: 'state_checkin_emotion', body: { mood: 'nope' } },
    { op: 'state_create_memory', body: { content: '   ' }, newId: 'nope' },
    { op: 'state_update_settings', body: { showMascot: 'no' } },
    { op: 'state_get' },
  ];
  for (const step of seq) {
    const req = plain({ ...step, now: NOW });
    const rust = plain(engine.call(req));
    const baseOp = req.op === 'state_get' ? 'get_state' : req.op.replace(/^state_/, '');
    const js = plain(base.handleOperation({ ...req, op: baseOp, state: jsState }));
    diff(`常驻序列：${req.op}`, rust, js);
    if (js.ok) jsState = js.state;
  }
  engine.call({ op: 'state_load', state: null, now: NOW });
  diff('常驻：state_load(null) 重置', engine.call({ op: 'state_get' }), { ok: true, state: plain(base.defaultState()) });
}
let seqFailures = 0;
const seqCount = 80;
for (let s = 0; s < seqCount; s++) {
  const initial = plain(randomState());
  const rustLoad = plain(engine.call({ op: 'state_load', state: initial, now: NOW }));
  const jsLoad = plain({ ok: true, state: base.handleOperation({ op: 'get_state', state: initial, now: NOW }).state });
  let jsState = jsLoad.state;
  if (!isDeepStrictEqual(rustLoad, jsLoad)) { seqFailures++; continue; }
  for (let step = 0; step < 8; step++) {
    const op = pick(['get_state', 'update_settings', 'checkin_emotion', 'create_memory', 'recall_memory', 'delete_memory']);
    const req = { op: op === 'get_state' ? 'state_get' : 'state_' + op, now: NOW };
    if (op === 'update_settings') req.body = { reduceMotion: pick([true, false, 'x']), showMascot: pick([true, false, 1]), injectPersona: pick([true, false, null]) };
    if (op === 'checkin_emotion') req.body = { mood: pick([...moodIds, 'bogus', null]), energy: pick([0.1, 0.8, 2, -1, '0.4', 'bad', null]) };
    if (op === 'create_memory') {
      req.body = { title: pick(['', 'T', null, 0]), content: pick(['hello', '第一行\n第二行', '', 42]), kind: pick(kinds), tags: randomTags(), importance: pick([1, 4, '4.6', 'bad', null]), emotion: pick([...moodIds, 'bogus', null]) };
      req.newId = `seq-${s}-${step}`;
    }
    if (op === 'recall_memory' || op === 'delete_memory') {
      const ids = (jsState.memories || []).map((memory) => memory.id);
      req.body = { id: ids.length && rand() < 0.7 ? pick(ids) : pick(['nope', 'm0', 7, null]) };
    }
    const rust = plain(engine.call(req));
    const js = plain(base.handleOperation({ ...req, op, state: jsState }));
    if (!isDeepStrictEqual(rust, js)) {
      seqFailures++;
      if (seqFailures <= 2) console.log(`  常驻随机差异 seq=${s} step=${step} op=${op}\n  req=${JSON.stringify(req).slice(0, 300)}\n  rust=${JSON.stringify(rust).slice(0, 400)}\n  js=${JSON.stringify(js).slice(0, 400)}`);
      break;
    }
    if (js.ok) jsState = js.state;
    if (!js.ok) {
      const after = plain(engine.call({ op: 'state_get' }));
      if (!isDeepStrictEqual(after, { ok: true, state: jsState })) { seqFailures++; break; }
    }
  }
}
check(`${seqCount} 条状态常驻随机序列与 JS 基线一致`, seqFailures === 0, `${seqFailures} mismatches`);

console.log('[5c/6] 新规则：搜索、成长记录与状态摘要');
const searchState = {
  ...base.defaultState(),
  emotion: { current: { id: 'joy', valence: 0.85, arousal: 0.7, energy: 0.8, updatedAt: NOW }, history: [] },
  memories: [
    { id: 'a', title: '主人喜欢写代码', content: '晚上一起写项目', kind: 'preference', tags: ['主人', '代码'], importance: 4, emotion: 'joy', createdAt: '2026-12-01T00:00:00.000Z', lastRecalledAt: null, recallCount: 2 },
    { id: 'b', title: '一次散步', content: '在公园里聊了未来', kind: 'event', tags: ['散步'], importance: 5, emotion: 'calm', createdAt: '2026-12-02T00:00:00.000Z', lastRecalledAt: null, recallCount: 0 },
    { id: 'c', title: '关于耐心', content: '写代码时要先确认需求', kind: 'thought', tags: ['代码', '成长'], importance: 3, emotion: 'calm', createdAt: '2026-12-03T00:00:00.000Z', lastRecalledAt: null, recallCount: 5 },
  ],
};
engine.call({ op: 'state_load', state: searchState, now: NOW });
const searchAll = engine.call({ op: 'state_search_memories', body: { query: '代码' } });
check('记忆搜索：关键词命中并按重要度排序', searchAll.ok && searchAll.total === 2 && searchAll.memories.map((m) => m.id).join(',') === 'a,c');
const searchKind = engine.call({ op: 'state_search_memories', body: { query: '代码', kind: 'preference' } });
check('记忆搜索：kind 过滤', searchKind.ok && searchKind.total === 1 && searchKind.memories[0].id === 'a');
const searchTag = engine.call({ op: 'state_search_memories', body: { tag: '主人' } });
check('记忆搜索：tag 过滤', searchTag.ok && searchTag.total === 1 && searchTag.memories[0].id === 'a');
const searchLimit = engine.call({ op: 'state_search_memories', body: { query: '公园', limit: 1 } });
check('记忆搜索：limit 与 total', searchLimit.ok && searchLimit.total === 1 && searchLimit.memories.length === 1 && searchLimit.memories[0].id === 'b');
const searchNone = engine.call({ op: 'state_search_memories', body: { query: '完全不存在' } });
check('记忆搜索：无结果返回空列表', searchNone.ok && searchNone.total === 0 && searchNone.memories.length === 0);
engine.call({ op: 'state_load', state: searchState, now: NOW });
const recallHits = engine.call({ op: 'state_recall_memories', body: { query: '代码' }, now: NOW });
const recalledState = engine.call({ op: 'state_get' }).state;
const recalledA = recalledState.memories.find((m) => m.id === 'a');
const recalledC = recalledState.memories.find((m) => m.id === 'c');
check('回忆会增强被想起的记忆并返回相关度', recallHits.ok
  && recallHits.memories.map((m) => m.id).join(',') === 'a,c'
  && recallHits.memories.every((m) => typeof m.score === 'number' && m.score > 0)
  && recalledA.recallCount === 3 && recalledC.recallCount === 6
  && recalledA.lastRecalledAt === NOW && recalledC.lastRecalledAt === NOW);

engine.call({ op: 'state_load', state: searchState, now: NOW });
const editAll = engine.call({ op: 'state_update_memory', body: { id: 'a', title: '主人现在喜欢一起写代码', content: '周末一起写 Rust 项目', kind: 'event', tags: ['主人', 'Rust'], importance: 5, emotion: 'anticipation' }, now: NOW });
const editedA = engine.call({ op: 'state_get' }).state.memories.find((m) => m.id === 'a');
check('记忆编辑：可更新内容/标题/类型/标签/重要度/情绪并保持元数据', editAll.ok
  && editedA.title === '主人现在喜欢一起写代码' && editedA.content === '周末一起写 Rust 项目'
  && editedA.kind === 'event' && editedA.tags.join(',') === '主人,Rust'
  && editedA.importance === 5 && editedA.emotion === 'anticipation'
  && editedA.id === 'a' && editedA.createdAt === '2026-12-01T00:00:00.000Z'
  && editedA.recallCount === 2 && editedA.lastRecalledAt === null);
const editPartial = engine.call({ op: 'state_update_memory', body: { id: 'a', content: '第一行新内容\n第二行', title: '   ' }, now: NOW });
const partiallyEditedA = engine.call({ op: 'state_get' }).state.memories.find((m) => m.id === 'a');
check('记忆编辑：只传部分字段时保留其余字段，空标题回退首行', editPartial.ok
  && partiallyEditedA.content === '第一行新内容\n第二行' && partiallyEditedA.title === '第一行新内容'
  && partiallyEditedA.kind === 'event' && partiallyEditedA.importance === 5 && partiallyEditedA.emotion === 'anticipation');
const beforeEditErrors = plain(engine.call({ op: 'state_get' }));
const editErrors = [
  engine.call({ op: 'state_update_memory', body: { id: 'nope', content: 'x' }, now: NOW }),
  engine.call({ op: 'state_update_memory', body: { id: 'a', content: '   ' }, now: NOW }),
  engine.call({ op: 'state_update_memory', body: { id: 'a', kind: 'invalid' }, now: NOW }),
  engine.call({ op: 'state_update_memory', body: { id: 'a', emotion: 'invalid' }, now: NOW }),
  engine.call({ op: 'state_update_memory', body: { id: 'a', content: '合法内容但类型非法', kind: 'invalid' }, now: NOW }),
];
const afterEditErrors = plain(engine.call({ op: 'state_get' }));
check('记忆编辑：未知 id/空内容/非法类型或情绪报错且不改状态', editErrors[0].ok === false && editErrors[0].status === 404
  && editErrors.slice(1).every((r) => r.ok === false && r.status === 400) && isDeepStrictEqual(afterEditErrors, beforeEditErrors));

const updateState = {
  ...base.defaultState(),
  memories: [
    { id: 'old', title: '主人喜欢的饮料', content: '主人以前喜欢喝咖啡', kind: 'preference', tags: ['饮料', '偏好'], importance: 4, emotion: 'calm', createdAt: '2026-10-20T00:00:00.000Z', lastRecalledAt: null, recallCount: 0 },
    { id: 'new', title: '主人喜欢的饮料', content: '主人现在改喝乌龙茶', kind: 'preference', tags: ['饮料', '偏好'], importance: 3, emotion: 'calm', createdAt: '2026-12-28T00:00:00.000Z', lastRecalledAt: null, recallCount: 0 },
  ],
};
engine.call({ op: 'state_load', state: updateState, now: NOW });
const updateHits = engine.call({ op: 'state_search_memories', body: { query: '饮料 偏好' }, now: NOW });
check('记忆排序：新偏好优先于旧偏好（时效性）', updateHits.ok && updateHits.memories[0].id === 'new' && updateHits.memories.some((m) => m.id === 'old'));
const partialState = {
  ...base.defaultState(),
  memories: [
    { id: 'blue', title: '蓝鲸', content: '主人喜欢蓝鲸', kind: 'fact', tags: ['动物'], importance: 3, emotion: 'calm', createdAt: '2026-12-20T00:00:00.000Z', lastRecalledAt: null, recallCount: 0 },
    { id: 'coffee', title: '咖啡', content: '主人喜欢喝咖啡', kind: 'preference', tags: ['饮品'], importance: 3, emotion: 'calm', createdAt: '2026-12-21T00:00:00.000Z', lastRecalledAt: null, recallCount: 0 },
  ],
};
engine.call({ op: 'state_load', state: partialState, now: NOW });
const partialHits = engine.call({ op: 'state_search_memories', body: { query: '蓝鲸 咖啡' }, now: NOW });
check('记忆排序：跨记忆的多个词可分别召回', partialHits.ok && partialHits.total === 2 && new Set(partialHits.memories.map((m) => m.id)).has('blue') && new Set(partialHits.memories.map((m) => m.id)).has('coffee'));

const naturalState = {
  ...base.defaultState(),
  memories: [
    { id: 'matcha', title: '抹茶', content: '主人下午喜欢喝抹茶拿铁', kind: 'preference', tags: ['饮品', '喜好'], importance: 4, emotion: 'calm', createdAt: '2026-12-19T12:00:00.000Z', lastRecalledAt: null, recallCount: 0 },
    { id: 'old', title: '主人喜欢的饮料', content: '主人以前喜欢喝咖啡', kind: 'preference', tags: ['饮料', '偏好'], importance: 4, emotion: 'calm', createdAt: '2026-10-30T12:00:00.000Z', lastRecalledAt: null, recallCount: 0 },
    { id: 'new', title: '主人喜欢的饮料', content: '主人现在改喝乌龙茶', kind: 'preference', tags: ['饮料', '偏好'], importance: 3, emotion: 'calm', createdAt: '2026-12-28T12:00:00.000Z', lastRecalledAt: null, recallCount: 0 },
    { id: 'cat', title: '猫', content: '主人养了一只橘猫叫团子', kind: 'fact', tags: ['动物', '家人'], importance: 5, emotion: 'calm', createdAt: '2026-12-09T12:00:00.000Z', lastRecalledAt: null, recallCount: 0 },
    { id: 'walk', title: '散步', content: '主人压力大时会去公园散步', kind: 'preference', tags: ['习惯', '放松'], importance: 3, emotion: 'calm', createdAt: '2026-12-11T12:00:00.000Z', lastRecalledAt: null, recallCount: 0 },
    { id: 'birthday', title: '生日', content: '主人的生日在春天', kind: 'fact', tags: ['日期', '家人'], importance: 5, emotion: 'calm', createdAt: '2026-11-29T12:00:00.000Z', lastRecalledAt: null, recallCount: 0 },
  ],
};
engine.call({ op: 'state_load', state: naturalState, now: NOW });
const naturalSearch = (query, limit = 5) => engine.call({ op: 'state_search_memories', body: { query, limit }, now: NOW });
const naturalDrink = naturalSearch('主人喜欢喝什么？', 3);
check('自然查询：带问号且无空格的中文问句能召回并让新偏好排前', naturalDrink.ok && naturalDrink.memories[0]?.id === 'new' && naturalDrink.memories.some((m) => m.id === 'old'));
const naturalAfternoon = naturalSearch('主人下午爱喝什么？', 1);
check('自然查询：时间词单独成词并让最相关的记忆排前', naturalAfternoon.ok && naturalAfternoon.memories[0]?.id === 'matcha');
const naturalOld = naturalSearch('主人以前喜欢喝什么？', 2);
const naturalNow = naturalSearch('主人现在喜欢喝什么？', 2);
check('自然查询：以前/现在的时间语义能区分新旧偏好', naturalOld.ok && naturalOld.memories[0]?.id === 'old' && naturalNow.ok && naturalNow.memories[0]?.id === 'new');
const naturalWhere = naturalSearch('我压力大的时候喜欢去哪？', 3);
check('自然查询：双字模糊匹配 + 泛化词（喜欢）不能单独满足查询', naturalWhere.ok && naturalWhere.memories[0]?.id === 'walk' && !naturalWhere.memories.some((m) => m.id === 'new' || m.id === 'old'));
const naturalCat = naturalSearch('我养的猫叫什么名字？', 3);
check('自然查询：省略“的/什么/名字”后仍能找到猫', naturalCat.ok && naturalCat.memories[0]?.id === 'cat');
const naturalBirthday = naturalSearch('主人什么时候生日？', 3);
check('自然查询：疑问词不影响关键信息（生日）排序', naturalBirthday.ok && naturalBirthday.memories[0]?.id === 'birthday');
const naturalAbstain = naturalSearch('火星上的房产证是什么颜色？');
check('自然查询：无关问句仍保持拒答（空结果）', naturalAbstain.ok && naturalAbstain.total === 0 && naturalAbstain.memories.length === 0);

engine.call({ op: 'state_load', state: { ...plain(base.defaultState()), memories: plain(searchState.memories) }, now: NOW });
let growth = engine.call({ op: 'state_record_growth', body: { note: '今天学会了先问清楚再动手', traitId: 'curiosity', traitDelta: 0.1, confidenceDelta: 0.5, summary: '开始学会好奇' }, now: NOW });
const grownState = engine.call({ op: 'state_get' });
const curiosity = grownState.state.personality.traits.find((t) => t.id === 'curiosity');
const growthOk = growth.ok && grownState.state.personality.stage === 'forming'
  && grownState.state.personality.summary === '开始学会好奇'
  && grownState.state.personality.history.length === 1
  && grownState.state.personality.history[0].title === '今天学会了先问清楚再动手'
  && grownState.state.personality.history[0].at === NOW
  && Math.abs(curiosity.value - 0.6) < 1e-9 && Math.abs(curiosity.confidence - 0.5) < 1e-9;
check('成长记录：note 触发 forming 并调整倾向/置信度/总结', growthOk);
const beforeGrowthErrors = plain(grownState);
const growthErrors = [
  engine.call({ op: 'state_record_growth', body: { note: '   ' }, now: NOW }),
  engine.call({ op: 'state_record_growth', body: { note: 'x', traitId: 'nope' }, now: NOW }),
  engine.call({ op: 'state_record_growth', body: { note: 'x', stage: 'invalid' }, now: NOW }),
];
const afterGrowthErrors = plain(engine.call({ op: 'state_get' }));
check('成长记录：非法输入报错且不改状态', growthErrors.every((r) => r.ok === false && r.status === 400) && isDeepStrictEqual(afterGrowthErrors, beforeGrowthErrors));
growth = engine.call({ op: 'state_record_growth', body: { note: '长出自己的轮廓', stage: 'grown' }, now: NOW });
check('成长记录：可显式进入 grown 阶段', growth.ok && engine.call({ op: 'state_get' }).state.personality.stage === 'grown');
const beforeGroundErrors = plain(engine.call({ op: 'state_get' }));
const badGround = engine.call({ op: 'state_record_growth', body: { note: '引用不存在的记忆', memoryIds: ['a', 'nope'] }, now: NOW });
const afterGroundErrors = plain(engine.call({ op: 'state_get' }));
check('成长记录：引用未知记忆 id 报错且不改状态', badGround.ok === false && badGround.status === 400 && isDeepStrictEqual(afterGroundErrors, beforeGroundErrors));
const grounded = engine.call({ op: 'state_record_growth', body: { note: '写代码时更懂主人了', memoryIds: ['a', 'c', 'a'] }, now: NOW });
const groundedState = engine.call({ op: 'state_get' }).state;
const lastGrowth = groundedState.personality.history[groundedState.personality.history.length - 1];
const groundedSummary = engine.call({ op: 'context_summary', state: groundedState, now: NOW });
check('成长记录：memoryIds 去重写入 sourceMemoryIds，摘要标注基于几条记忆', grounded.ok
  && lastGrowth.sourceMemoryIds.join(',') === 'a,c' && groundedSummary.ok && groundedSummary.text.includes('（基于 2 条记忆）'));
const delReferenced = engine.call({ op: 'state_delete_memory', body: { id: 'a' }, now: NOW });
const afterDelA = engine.call({ op: 'state_get' }).state;
const afterDelASources = afterDelA.personality.history.at(-1)?.sourceMemoryIds;
const afterDelASummary = engine.call({ op: 'context_summary', state: afterDelA, now: NOW });
check('删除记忆：清理成长记录中指向它的 sourceMemoryIds 并更新摘要', delReferenced.ok
  && Array.isArray(afterDelASources) && afterDelASources.join(',') === 'c'
  && afterDelASummary.ok && afterDelASummary.text.includes('（基于 1 条记忆）') && !afterDelASummary.text.includes('（基于 2 条记忆）'));
const delLastReferenced = engine.call({ op: 'state_delete_memory', body: { id: 'c' }, now: NOW });
const afterDelC = engine.call({ op: 'state_get' }).state;
const afterDelCSummary = engine.call({ op: 'context_summary', state: afterDelC, now: NOW });
check('删除记忆：来源全部删除后移除 sourceMemoryIds 且摘要不再标注', delLastReferenced.ok
  && !('sourceMemoryIds' in afterDelC.personality.history.at(-1)) && afterDelCSummary.ok && !afterDelCSummary.text.includes('基于'));
const beforeDelMissing = plain(engine.call({ op: 'state_get' }));
const delMissing = engine.call({ op: 'state_delete_memory', body: { id: 'a' }, now: NOW });
check('删除记忆：重复删除未知 id 返回 404 且不改状态', delMissing.ok === false && delMissing.status === 404 && isDeepStrictEqual(plain(engine.call({ op: 'state_get' })), beforeDelMissing));

const manyState = { ...plain(base.defaultState()), memories: Array.from({ length: 21 }, (_, i) => ({ id: 'm' + i, title: '记忆 ' + i, content: '内容 ' + i, kind: 'fact', tags: [], importance: 3, emotion: 'calm', createdAt: '2026-12-01T00:00:00.000Z', lastRecalledAt: null, recallCount: 0 })) };
engine.call({ op: 'state_load', state: manyState, now: NOW });
const manyIds = Array.from({ length: 20 }, (_, i) => 'm' + i);
const beyondInvalid = engine.call({ op: 'state_record_growth', body: { note: '超出上限后的非法引用', memoryIds: [...manyIds, 'nope'] }, now: NOW });
const afterBeyondInvalid = engine.call({ op: 'state_get' }).state;
check('成长记录：超过 20 个引用后仍校验后续 id，非法时报错且不改状态', beyondInvalid.ok === false && beyondInvalid.status === 400 && afterBeyondInvalid.personality.history.length === 0);
const beyondValid = engine.call({ op: 'state_record_growth', body: { note: '超过 20 个合法引用', memoryIds: ['m20', ...manyIds, 'm0'] }, now: NOW });
const afterBeyondValid = engine.call({ op: 'state_get' }).state;
check('成长记录：合法引用超过上限截断为 20 个且去重', beyondValid.ok && afterBeyondValid.personality.history.at(-1)?.sourceMemoryIds?.length === 20 && new Set(afterBeyondValid.personality.history.at(-1).sourceMemoryIds).has('m20'));

const summaryState = {
  ...searchState,
  emotion: { ...searchState.emotion, history: [{ id: 'calm' }, { id: 'joy' }, { id: 'anticipation' }, { id: 'trust' }] },
  personality: {
    stage: 'forming',
    summary: '开始学会好奇',
    traits: base.TRAIT_IDS.map((id) => id === 'curiosity' ? { id, value: 0.6, confidence: 0.5 } : { id, value: 0.5, confidence: 0 }),
    history: [{ at: NOW, title: '今天学会了先问清楚再动手', note: '今天学会了先问清楚再动手' }],
  },
};
const summary = engine.call({ op: 'context_summary', state: summaryState, now: NOW });
const summaryText = summary.text || '';
check('状态摘要：含标题/当前情绪/性格/成长/记忆/工具指引', summary.ok
  && summaryText.includes('## Sweet Fish 当前状态')
  && summaryText.includes('joy') && summaryText.includes('精力 0.80')
  && summaryText.includes('curiosity') && summaryText.includes('今天学会了先问清楚再动手')
  && summaryText.includes('主人喜欢写代码') && summaryText.includes('一次散步')
  && summaryText.includes('sweet_fish_remember') && summaryText.includes('sweet_fish_propose_brain'));
const emptySummary = engine.call({ op: 'context_summary', state: null, now: NOW });
check('状态摘要：初始状态有诚实提示', emptySummary.ok && emptySummary.text.includes('还没有记录') && emptySummary.text.includes('还没有记忆'));
const lowConfState = plain(summaryState);
lowConfState.personality.traits = lowConfState.personality.traits.map((t) => t.id === 'humor' ? { id: 'humor', value: 0.7, confidence: 0.1 } : t);
const lowSummary = engine.call({ op: 'context_summary', state: lowConfState, now: NOW });
check('状态摘要：低置信度倾向不冒充已形成', lowSummary.ok && !lowSummary.text.includes('humor'));
check('状态摘要：包含稳定身份与陪伴边界提示', summaryText.includes('稳定的身份核心') && summaryText.includes('不要假装人类') && summaryText.includes('依赖'));
check('状态摘要：显示最近 3 条情绪趋势（旧→新）', summaryText.includes('最近情绪记录（旧→新）：joy → anticipation → trust'));

console.log('[6/6] 接口与稳定性');
let badRequest = engine.call({ op: 'nope' });
check('未知 op 返回错误 JSON 而不崩溃', badRequest.ok === false && badRequest.status === 400);
const repeat1 = engine.call({ op: 'get_state', state: stateWithMem, now: NOW });
const repeat2 = engine.call({ op: 'get_state', state: stateWithMem, now: NOW });
check('同一请求重复调用输出一致', isDeepStrictEqual(plain(repeat1), plain(repeat2)));
const notMutated = plain(stateWithMem);
engine.call({ op: 'checkin_emotion', state: stateWithMem, body: { mood: 'joy', energy: 0.7 }, now: NOW });
check('引擎不会改写 JS 侧传入的 state 对象', isDeepStrictEqual(stateWithMem, notMutated));

console.log('');
if (failures.length) {
  console.error(`引擎测试失败：${passed} 项通过，${failures.length} 项失败`);
  for (const failure of failures) console.error('  - ' + failure);
  process.exit(1);
}
console.log(`引擎测试全部通过：${passed} 项检查（含 ${fuzzCount} 个随机差分用例）`);

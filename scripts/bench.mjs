#!/usr/bin/env node
/**
 * Sweet Fish performance comparison: Rust/WASM engine vs original JS rules.
 *
 * What is measured: one complete engine call including the JSON request /
 * response boundary (Rust crosses WASM linear memory as JSON; the JS baseline
 * gets the same JSON stringify/parse boundary so both sides are comparable).
 * Disk I/O and HTTP are excluded and identical for both implementations.
 *
 * Usage: node scripts/bench.mjs [--quick]
 * Writes bench/RESULTS.md.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { createEngine } from '../engine/bridge.mjs';
import * as base from '../bench/js-baseline.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const quick = process.argv.includes('--quick');
const engine = createEngine(path.join(root, 'engine', 'sweetfish_engine.wasm'));
const NOW = '2026-12-29T12:34:56.789Z';
const NOW2 = '2026-12-29T12:34:57.000Z';
const ROUNDS = quick ? 3 : 5;

function makeState(memoryCount, historyCount) {
  const memories = Array.from({ length: memoryCount }, (_, i) => ({
    id: `m${i}`,
    title: `Memory ${i}`,
    content: `Line ${i}: 主人和鱼一起做的一些事情，记录成一段记忆文本，用来测试规则引擎的归一化与检索性能。`,
    kind: i % 5 === 0 ? 'event' : i % 5 === 1 ? 'fact' : i % 5 === 2 ? 'preference' : i % 5 === 3 ? 'thought' : 'moment',
    tags: ['主人', `tag-${i % 7}`, 'sweet-fish', i % 3 === 0 ? 'important' : 'daily'],
    importance: (i % 5) + 1,
    emotion: ['calm', 'joy', 'trust', 'anticipation', 'tenderness'][i % 5],
    createdAt: `2026-12-01T00:${String(Math.floor(i / 60) % 60).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}.000Z`,
    lastRecalledAt: i % 4 === 0 ? '2026-12-28T08:00:00.000Z' : null,
    recallCount: i % 7,
  }));
  const history = Array.from({ length: historyCount }, (_, i) => ({
    id: ['calm', 'joy', 'trust', 'anticipation', 'tenderness'][i % 5],
    valence: [0.1, 0.85, 0.65, 0.5, 0.6][i % 5],
    arousal: [0.2, 0.7, 0.35, 0.6, 0.3][i % 5],
    energy: 0.62,
    at: `2026-12-20T00:${String(Math.floor(i / 60) % 60).padStart(2, '0')}:${String(i % 60).padStart(2, '0')}.000Z`,
  }));
  return {
    schemaVersion: 1,
    settings: { showMascot: true, reduceMotion: false, injectPersona: true },
    personality: {
      stage: 'forming',
      summary: '慢慢长大中',
      traits: base.TRAIT_IDS.map((id, i) => ({ id, value: 0.3 + i * 0.05, confidence: 0.4 })),
      history: Array.from({ length: Math.min(historyCount, 200) }, (_, i) => ({ note: i, at: NOW })),
    },
    emotion: { current: { id: 'calm', valence: 0.1, arousal: 0.2, energy: 0.62, updatedAt: null }, history },
    memories,
  };
}

// Mirror the old JS host boundary: request and response both cross JSON text.
function jsCall(request) {
  const parsedRequest = JSON.parse(JSON.stringify(request));
  const result = base.handleOperation(parsedRequest);
  return JSON.parse(JSON.stringify(result));
}

function rustCall(request) {
  return engine.call(request);
}

function digest(result) {
  return `${result?.ok}:${result?.state?.memories?.length ?? '-'}:${result?.state?.emotion?.history?.length ?? '-'}:${result?.createdId ?? ''}`;
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function measure(fn, request, iterations) {
  const began = process.hrtime.bigint();
  let sink = 0;
  for (let i = 0; i < iterations; i++) {
    const result = fn(request);
    sink ^= result.ok ? 1 : 0;
    if (result.ok && result.state) sink ^= result.state.memories.length;
  }
  const elapsed = Number(process.hrtime.bigint() - began) / 1000;
  // Keep the sink observable to the JIT without affecting the timer.
  if (sink === 0x7fffffff) console.error('');
  return elapsed / iterations;
}

function benchCase(workload, op, makeRequest, { smallIter, stressIter }) {
  const request = makeRequest();
  const iterations = workload.startsWith('stress') ? stressIter : smallIter;
  const warmup = Math.max(20, Math.floor(iterations / 4));
  const jsExpected = digest(jsCall(request));
  const rustExpected = digest(rustCall(request));
  if (jsExpected !== rustExpected) throw new Error(`benchmark mismatch for ${workload}/${op}: js=${jsExpected} rust=${rustExpected}`);
  for (let i = 0; i < warmup; i++) { jsCall(request); rustCall(request); }
  const jsSamples = [];
  const rustSamples = [];
  for (let round = 0; round < ROUNDS; round++) {
    if (round % 2 === 0) {
      jsSamples.push(measure(jsCall, request, iterations));
      rustSamples.push(measure(rustCall, request, iterations));
    } else {
      rustSamples.push(measure(rustCall, request, iterations));
      jsSamples.push(measure(jsCall, request, iterations));
    }
  }
  const jsUs = median(jsSamples);
  const rustUs = median(rustSamples);
  return {
    workload,
    op,
    iterations,
    jsonBytes: Buffer.byteLength(JSON.stringify(request)),
    jsUs,
    rustUs,
    jsOps: 1e6 / jsUs,
    rustOps: 1e6 / rustUs,
    speedup: jsUs / rustUs,
    winner: rustUs < jsUs ? 'Rust/WASM' : jsUs < rustUs ? 'JS' : 'tie',
  };
}

const small = makeState(20, 20);
const stress = makeState(500, 200);
const cases = [];
const iterations = {
  smallIter: quick ? 300 : 1000,
  stressIter: quick ? 30 : 80,
};
for (const [workload, state] of [['small (20 memories / 20 moods)', small], ['stress (500 memories / 200 moods)', stress]]) {
  const common = { now: NOW, newId: '11111111-2222-4333-8444-555555555555' };
  const ops = [
    ['normalize_state', () => ({ op: 'normalize_state', state, ...common })],
    ['update_settings', () => ({ op: 'update_settings', state, body: { reduceMotion: true }, ...common })],
    ['checkin_emotion', () => ({ op: 'checkin_emotion', state, body: { mood: 'joy', energy: 0.8 }, now: NOW2 })],
    ['create_memory', () => ({ op: 'create_memory', state, body: { title: 'bench', content: '基准测试写入的一段记忆', kind: 'event', tags: ['bench', '主人'], importance: 4, emotion: 'joy' }, ...common })],
    ['recall_memory', () => ({ op: 'recall_memory', state, body: { id: 'm5' }, now: NOW2 })],
    ['delete_memory', () => ({ op: 'delete_memory', state, body: { id: 'm5' }, now: NOW2 })],
  ];
  for (const [op, makeRequest] of ops) {
    const row = benchCase(workload, op, makeRequest, iterations);
    cases.push(row);
    console.log(`${row.workload.padEnd(32)} ${row.op.padEnd(18)} JS ${row.jsUs.toFixed(2).padStart(9)} µs  Rust ${row.rustUs.toFixed(2).padStart(9)} µs  x${row.speedup.toFixed(2)}  ${row.winner}`);
  }
}
// Persona parsing/wrapping is state-independent; test both living and seed paths.
const seedText = '<!-- seed -->\n# 初始的你\n\n称呼对方「主人」。\n';
const longLiving = `<!-- personal header -->\n# 我的脑\n\n${'真实对话里慢慢长出来的记录。\n'.repeat(60)}`;
for (const [label, req] of [
  ['persona_context (seed)', { op: 'persona_context', living: '', seed: seedText }],
  ['persona_context (living)', { op: 'persona_context', living: longLiving, seed: seedText }],
]) {
  const row = benchCase('persona', label, () => req, { smallIter: quick ? 500 : 4000, stressIter: 1000 });
  cases.push(row);
  console.log(`${row.workload.padEnd(32)} ${row.op.padEnd(18)} JS ${row.jsUs.toFixed(2).padStart(9)} µs  Rust ${row.rustUs.toFixed(2).padStart(9)} µs  x${row.speedup.toFixed(2)}  ${row.winner}`);
}

const cpu = os.cpus()[0]?.model || 'unknown CPU';
const rustWins = cases.filter((row) => row.winner === 'Rust/WASM').length;
const jsWins = cases.filter((row) => row.winner === 'JS').length;
let markdown = `# Sweet Fish engine performance\n\n`;
markdown += `Generated by \`node scripts/bench.mjs\` on ${new Date().toISOString()}.\n\n`;
markdown += `环境：Node ${process.version} / ${os.platform()} ${os.arch()} / ${cpu}；Rust 引擎编译为 WebAssembly，测试时进程内加载；${ROUNDS} 轮中位数，先预热。\n\n`;
markdown += `测的是**一次完整引擎调用**：Rust 侧包含 JS 请求序列化、WASM 线性内存拷贝、Rust JSON 解析/规则执行/序列化、JS 响应解析；JS 侧包含同样的 JSON 编解码边界。不含磁盘读写和 HTTP 传输（两边一致）。\n\n`;
markdown += `| 工作负载 | 操作 | 请求 JSON | JS 基线 µs/op | Rust/WASM µs/op | 提速 (JS/Rust) | 更快 |\n|---|---|---:|---:|---:|---:|---|\n`;
for (const row of cases) {
  markdown += `| ${row.workload} | ${row.op} | ${row.jsonBytes} B | ${row.jsUs.toFixed(2)} | ${row.rustUs.toFixed(2)} | ${row.speedup.toFixed(2)}× | ${row.winner} |\n`;
}
markdown += `\n汇总：Rust/WASM 更快 ${rustWins} 项，JS 更快 ${jsWins} 项，共 ${cases.length} 项。\n\n`;
markdown += `解读：本次比较的是一次完整引擎调用，包含 JSON 请求/响应边界；WASM 版本还要做一次线性内存拷贝并在 Rust 中重新解析、克隆、序列化完整状态。JS 基线直接运行在 V8 的对象模型上，字符串/对象分配更便宜。`;
if (jsWins > rustWins) {
  markdown += `本次 **JS 基线整体更快**：Rust/WASM 在纯规则层重写后并没有带来微基准优势，反而因为 JSON 边界和状态重建更慢。若目标是让 Rust 变快，下一步应把状态常驻在引擎内（或减少每次调用的整状态 JSON 往返），而不是只优化规则函数。\n`;
} else if (rustWins > jsWins) {
  markdown += `本次 **Rust/WASM 整体更快**，主要收益出现在需要遍历/裁剪较大状态的操作。\n`;
} else {
  markdown += `本次双方互有胜负。\n`;
}
markdown += `注意：微秒级差异在真实 DSH HTTP + 文件读写路径中占比更小；本表未包含磁盘 I/O 与 HTTP。\n`;
writeFileSync(path.join(root, 'bench', 'RESULTS.md'), markdown, 'utf8');
console.log(`\n${rustWins} Rust wins, ${jsWins} JS wins; wrote bench/RESULTS.md`);

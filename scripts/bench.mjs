#!/usr/bin/env node
/**
 * Sweet Fish performance comparison.
 *
 * Compares three paths on identical requests:
 *   1. legacy JS rules (`bench/js-baseline.mjs`), which re-normalized the full
 *      state on every call, as the old Host did;
 *   2. Rust/WASM stateless ops (the previous Rust engine version);
 *   3. Rust/WASM resident-state ops (current runtime): state stays inside the
 *      WASM instance, mutation requests carry only { op, body, now, newId }.
 *
 * Every path includes its JSON request/response boundary so the comparison is
 * about the actual engine call, not an in-process function shortcut. Disk I/O
 * and HTTP framing are excluded and identical for all paths.
 *
 * Usage: node scripts/bench.mjs [--quick]
 * Writes bench/RESULTS.md.
 */
import { writeFileSync } from 'node:fs';
import { isDeepStrictEqual } from 'node:util';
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

function makeState(memoryCount, historyCount, traitHistory) {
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
      history: Array.from({ length: traitHistory }, (_, i) => ({ note: i, at: NOW })),
    },
    emotion: { current: { id: 'calm', valence: 0.1, arousal: 0.2, energy: 0.62, updatedAt: null }, history },
    memories,
  };
}

function jsCall(request) {
  const parsedRequest = JSON.parse(JSON.stringify(request));
  const result = base.handleOperation(parsedRequest);
  return JSON.parse(JSON.stringify(result));
}

function rustCall(request) {
  return engine.call(request);
}

function plain(value) {
  return JSON.parse(JSON.stringify(value));
}

function median(values) {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? sorted[middle] : (sorted[middle - 1] + sorted[middle]) / 2;
}

function measure(fn, iterations) {
  const began = process.hrtime.bigint();
  let sink = 0;
  let last;
  for (let i = 0; i < iterations; i++) {
    last = fn();
    sink ^= last?.ok ? 1 : 0;
    if (last?.ok && last.state) sink ^= last.state.memories.length;
  }
  const elapsedUs = Number(process.hrtime.bigint() - began) / 1000;
  if (sink === 0x7fffffff) console.error('');
  // Keep a reference to the last result so the JIT cannot elide it.
  if (last === undefined) throw new Error('measure: no result');
  return elapsedUs / iterations;
}

function benchStateCase(workload, state, op, { body, now = NOW2, newId, iterations }) {
  const baseRequest = plain({ op, body, now, ...(newId ? { newId } : {}) });
  const jsRequest = plain({ ...baseRequest, state });
  const statelessRequest = plain({ ...baseRequest, state });
  const statefulRequest = plain({ ...baseRequest, op: op === 'get_state' ? 'state_get' : `state_${op}` });

  // One untimed check that all three paths produce the same first result.
  engine.call({ op: 'state_load', state, now: NOW });
  const rustStatefulFirst = plain(rustCall(statefulRequest));
  const rustStatelessFirst = plain(rustCall(statelessRequest));
  const jsFirst = plain(jsCall(jsRequest));
  if (!isDeepStrictEqual(rustStatefulFirst, jsFirst) || !isDeepStrictEqual(rustStatelessFirst, jsFirst)) {
    throw new Error(`benchmark mismatch for ${workload}/${op}`);
  }

  // Reset resident state before warmup/timing. All chosen ops are steady-state
  // at the configured caps (history 200, stress memories 500) or near-constant.
  engine.call({ op: 'state_load', state, now: NOW });
  const warmup = Math.max(10, Math.floor(iterations / 4));
  for (let i = 0; i < warmup; i++) {
    jsCall(jsRequest);
    engine.call(statelessRequest);
    engine.call(statefulRequest);
  }

  const samples = { js: [], rustStateless: [], rustState: [] };
  const variants = [
    ['js', () => jsCall(jsRequest)],
    ['rustStateless', () => engine.call(statelessRequest)],
    ['rustState', () => engine.call(statefulRequest)],
  ];
  for (let round = 0; round < ROUNDS; round++) {
    for (let offset = 0; offset < variants.length; offset++) {
      const [name, fn] = variants[(round + offset) % variants.length];
      samples[name].push(measure(fn, iterations));
    }
  }
  const jsUs = median(samples.js);
  const rustStatelessUs = median(samples.rustStateless);
  const rustStateUs = median(samples.rustState);
  return {
    group: 'state',
    workload,
    op,
    jsonBytes: Buffer.byteLength(JSON.stringify(jsRequest)),
    jsUs,
    rustStatelessUs,
    rustStateUs,
    speedupVsJs: jsUs / rustStateUs,
    speedupVsOldRust: rustStatelessUs / rustStateUs,
    winner: rustStateUs < jsUs ? 'Rust/WASM' : jsUs < rustStateUs ? 'JS' : 'tie',
  };
}

function benchPersonaCase(label, request, iterations) {
  const jsRequest = plain(request);
  const statelessRequest = plain(request);
  if (!isDeepStrictEqual(plain(rustCall(statelessRequest)), plain(jsCall(jsRequest)))) {
    throw new Error(`benchmark mismatch for ${label}`);
  }
  const warmup = Math.max(20, Math.floor(iterations / 4));
  for (let i = 0; i < warmup; i++) { jsCall(jsRequest); rustCall(statelessRequest); }
  const jsSamples = [];
  const rustSamples = [];
  for (let round = 0; round < ROUNDS; round++) {
    if (round % 2 === 0) {
      jsSamples.push(measure(() => jsCall(jsRequest), iterations));
      rustSamples.push(measure(() => rustCall(statelessRequest), iterations));
    } else {
      rustSamples.push(measure(() => rustCall(statelessRequest), iterations));
      jsSamples.push(measure(() => jsCall(jsRequest), iterations));
    }
  }
  const jsUs = median(jsSamples);
  const rustStatelessUs = median(rustSamples);
  return {
    group: 'persona',
    workload: 'persona',
    op: label,
    jsonBytes: Buffer.byteLength(JSON.stringify(jsRequest)),
    jsUs,
    rustStatelessUs,
    rustStateUs: null,
    speedupVsJs: jsUs / rustStatelessUs,
    speedupVsOldRust: null,
    winner: rustStatelessUs < jsUs ? 'Rust/WASM' : jsUs < rustStatelessUs ? 'JS' : 'tie',
  };
}

const small = makeState(20, 20, 20);
const typical = makeState(20, 200, 20);
const stress = makeState(500, 200, 200);
const iterations = {
  small: quick ? 200 : 500,
  stress: quick ? 20 : 80,
};
const cases = [];
const workloads = [
  ['small (20 memories / 20 moods)', small, iterations.small, false],
  ['typical (20 memories / 200 moods)', typical, iterations.small, true],
  ['stress (500 memories / 200 moods)', stress, iterations.stress, true],
];
for (const [workload, state, iter, hasCappedMoodHistory] of workloads) {
  const ops = [
    ['get_state', () => ({ iterations: iter })],
    ['update_settings', () => ({ body: { reduceMotion: true }, iterations: iter })],
    ['recall_memory', () => ({ body: { id: 'm5' }, iterations: iter })],
  ];
  // check-in grows the mood history until the 200-entry cap; only benchmark it
  // where the history is already at that steady-state cap.
  if (hasCappedMoodHistory) {
    ops.push(['checkin_emotion', () => ({ body: { mood: 'joy', energy: 0.8 }, iterations: iter })]);
  }
  if (workload.startsWith('stress')) {
    ops.push(['create_memory', () => ({
      body: { title: 'bench', content: '基准测试写入的一段记忆', kind: 'event', tags: ['bench', '主人'], importance: 4, emotion: 'joy' },
      newId: '11111111-2222-4333-8444-555555555555',
      iterations: iter,
    })]);
  }
  for (const [op, options] of ops) {
    const row = benchStateCase(workload, state, op, options());
    cases.push(row);
    console.log(
      `${row.workload.padEnd(36)} ${row.op.padEnd(16)} JS ${row.jsUs.toFixed(1).padStart(8)} µs  Rust-old ${row.rustStatelessUs.toFixed(1).padStart(8)} µs  Rust-new ${row.rustStateUs.toFixed(1).padStart(8)} µs  ${row.speedupVsJs.toFixed(2)}× vs JS  ${row.speedupVsOldRust.toFixed(2)}× vs old-Rust  ${row.winner}`,
    );
  }
}

// Persona parsing/wrapping is state-independent (no resident-state mode).
const seedText = '<!-- seed -->\n# 初始的你\n\n称呼对方「主人」。\n';
const longLiving = `<!-- personal header -->\n# 我的脑\n\n${'真实对话里慢慢长出来的记录。\n'.repeat(60)}`;
for (const [label, req] of [
  ['persona_context (seed)', { op: 'persona_context', living: '', seed: seedText }],
  ['persona_context (living)', { op: 'persona_context', living: longLiving, seed: seedText }],
]) {
  const row = benchPersonaCase(label, req, quick ? 500 : 3000);
  cases.push(row);
  console.log(`${row.workload.padEnd(36)} ${row.op.padEnd(16)} JS ${row.jsUs.toFixed(2).padStart(8)} µs  Rust ${row.rustStatelessUs.toFixed(2).padStart(8)} µs  ${row.speedupVsJs.toFixed(2)}×  ${row.winner}`);
}

const stateCases = cases.filter((row) => row.group === 'state');
const rustWins = stateCases.filter((row) => row.winner === 'Rust/WASM').length;
const jsWins = stateCases.filter((row) => row.winner === 'JS').length;
const avgVsJs = stateCases.reduce((sum, row) => sum + row.speedupVsJs, 0) / stateCases.length;
const avgVsOldRust = stateCases.reduce((sum, row) => sum + row.speedupVsOldRust, 0) / stateCases.length;
const avgOf = (rows, key) => rows.reduce((sum, row) => sum + row[key], 0) / rows.length;
const groups = ['small', 'typical', 'stress'].map((name) => [name, stateCases.filter((row) => row.workload.startsWith(name))]);

const cpu = os.cpus()[0]?.model || 'unknown CPU';
let markdown = `# Sweet Fish engine performance\n\n`;
markdown += `Generated by \`node scripts/bench.mjs\` on ${new Date().toISOString()}.\n\n`;
markdown += `环境：Node ${process.version} / ${os.platform()} ${os.arch()} / ${cpu}；Rust 引擎编译为 WebAssembly，进程内加载；${ROUNDS} 轮中位数，先预热。\n\n`;
markdown += `测的是**一次完整引擎调用**（含 JSON 请求/响应边界，不含磁盘和 HTTP）：\n\n`;
markdown += `- **JS 旧实现**：每次调用把完整 state 作为请求传入、归一化、执行规则并返回 state（旧 Host 的做法）；\n`;
markdown += `- **Rust 旧（无状态）**：上一版 Rust 引擎，同样每次传入完整 state；\n`;
markdown += `- **Rust 新（状态常驻）**：状态常驻 WASM 实例，变更请求只带 \`{ op, body, now, newId }\`，原地修改并直接从 Rust 结构体序列化响应（当前 Host 的运行时路径）。\n\n`;
markdown += `| 工作负载 | 操作 | 请求 JSON | JS 旧实现 µs/op | Rust 旧无状态 µs/op | Rust 新常驻 µs/op | 新 Rust 相比旧 JS | 新 Rust 相比旧 Rust | 更快 |\n|---|---|---:|---:|---:|---:|---:|---:|---|\n`;
for (const row of cases) {
  const stateful = row.rustStateUs === null ? '—' : row.rustStateUs.toFixed(2);
  const vsJs = row.rustStateUs === null ? `${row.speedupVsJs.toFixed(2)}×（无状态）` : `${row.speedupVsJs.toFixed(2)}×`;
  const vsOld = row.speedupVsOldRust === null ? '—' : `${row.speedupVsOldRust.toFixed(2)}×`;
  markdown += `| ${row.workload} | ${row.op} | ${row.jsonBytes} B | ${row.jsUs.toFixed(2)} | ${row.rustStatelessUs.toFixed(2)} | ${stateful} | ${vsJs} | ${vsOld} | ${row.winner} |\n`;
}
markdown += `\n状态类操作汇总：新 Rust 常驻引擎更快 ${rustWins} 项，JS 旧实现更快 ${jsWins} 项，共 ${stateCases.length} 项。\n\n`;
for (const [name, rows] of groups) {
  markdown += `- ${name} 负载平均：新 Rust 相对旧 JS ${avgOf(rows, 'speedupVsJs').toFixed(2)}×；相对旧无状态 Rust ${avgOf(rows, 'speedupVsOldRust').toFixed(2)}×。\n`;
}
markdown += `- 全部状态类操作平均：相对旧 JS ${avgVsJs.toFixed(2)}×；相对旧无状态 Rust ${avgVsOldRust.toFixed(2)}×（>1 表示新 Rust 更快）。\n\n`;
markdown += `解读：新 Rust 不再每个请求都重新解析/归一化/克隆整份状态，而是让状态常驻 WASM 实例，用小请求原地修改；同时响应直接由 Rust 类型序列化，省掉了中间的 serde_json::Value 树。小状态靠“少搬运整份状态和少分配字符串”也已经反超；状态越大收益越明显。\n\n`;
markdown += `说明：小状态没有测 checkin_emotion，因为它会把 20 条情绪历史逐渐涨到 200 条上限，期间三次实现的输入状态大小会不同；情绪历史已满 200 条的 typical 负载包含 checkin_emotion。旧 JS 基线本身没有做状态常驻；如果 JS 也改成常驻状态，微基准差距会缩小。真实 DSH 请求还包含文件读写和 HTTP，本表未计入。人格解析（persona_context）不涉及状态，仍是无状态调用，结果见上表最后两行。\n`;
writeFileSync(path.join(root, 'bench', 'RESULTS.md'), markdown, 'utf8');
console.log(`\nState ops: ${rustWins} Rust wins, ${jsWins} JS wins; avg vs JS x${avgVsJs.toFixed(2)}, avg vs old Rust x${avgVsOldRust.toFixed(2)}; wrote bench/RESULTS.md`);

#!/usr/bin/env node
/**
 * Small local benchmark/scoring suite for the v1.5.1 memory ranking change.
 *
 * It is inspired by LongMemEval, LoCoMo, Generative Agents, MemoryBank,
 * PersonaGym and dynamic persona-coherence ideas, but is NOT an official
 * leaderboard run: it is a deterministic, inspectable local test suite.
 *
 * It compares:
 *   - legacy: the v1.5.0 memory ranking (all terms in one memory, importance /
 *     recallCount / createdAt sort);
 *   - new: the v1.5.1 ranking (per-term weighted coverage + importance +
 *     recall reinforcement + recency decay).
 *
 * Usage: node scripts/score.mjs
 * Writes bench/SCORES.md and exits non-zero when the new build misses a gate.
 */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import path from 'node:path';
import { createEngine } from '../engine/bridge.mjs';
import * as base from '../bench/js-baseline.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const engine = createEngine(path.join(root, 'engine', 'sweetfish_engine.wasm'));
const NOW = '2026-12-30T12:00:00.000Z';
const NOW_MS = Date.parse(NOW);
const isoDaysAgo = (days, hour = 0) => new Date(NOW_MS - days * 86400000 + hour * 3600000).toISOString();

const memories = [];
function addMemory(id, title, content, kind, tags, importance, daysAgo, { recallCount = 0, lastRecalledDaysAgo = null } = {}) {
  memories.push({
    id, title, content, kind, tags, importance,
    emotion: 'calm',
    createdAt: isoDaysAgo(daysAgo),
    lastRecalledAt: lastRecalledDaysAgo == null ? null : isoDaysAgo(lastRecalledDaysAgo),
    recallCount,
  });
}

// Single-session facts (unique terms make evidence unambiguous).
addMemory('m_whale', '蓝鲸', '主人喜欢蓝鲸，觉得它像安静的鱼', 'fact', ['动物', '喜好'], 4, 12);
addMemory('m_matcha', '抹茶', '主人下午喜欢喝抹茶拿铁', 'preference', ['饮品', '喜好'], 4, 10);
addMemory('m_cat', '猫', '主人养了一只橘猫叫团子', 'fact', ['动物', '家人'], 5, 20);
addMemory('m_sea', '海边', '主人在海边看过一次日出', 'moment', ['旅行', '回忆'], 4, 15);
addMemory('m_birthday', '生日', '主人的生日在春天', 'fact', ['日期', '家人'], 5, 30);
addMemory('m_guitar', '吉他', '主人学过一点吉他', 'fact', ['爱好'], 3, 25);
// Additional memories make the top-5 ranking meaningful.
addMemory('m_coffee', '咖啡', '主人以前常喝咖啡提神', 'preference', ['饮品'], 3, 14);
addMemory('m_tea', '乌龙茶', '主人最近开始喝乌龙茶', 'preference', ['饮品'], 3, 2);
addMemory('m_night', '夜间写代码', '主人喜欢在晚上安静地写代码', 'preference', ['习惯', '工作'], 4, 8);
addMemory('m_walk', '散步', '主人压力大时会去公园散步', 'preference', ['习惯', '放松'], 3, 18);
addMemory('m_movie', '电影', '主人喜欢看科幻电影', 'preference', ['娱乐'], 3, 22);
addMemory('m_anime', '动画', '主人看过很多治愈系动画', 'preference', ['娱乐'], 2, 35);
addMemory('m_food', '火锅', '主人冬天喜欢吃火锅', 'preference', ['食物'], 4, 16);
addMemory('m_rain', '雨天', '主人觉得雨天适合窝在家里', 'thought', ['天气', '心情'], 2, 28);
addMemory('m_plan', '旅行计划', '主人想明年去京都看枫叶', 'event', ['旅行', '未来'], 4, 6);

// Knowledge updates: newer facts intentionally have lower importance than old ones.
addMemory('m_drink_old', '主人喜欢的饮料', '主人以前喜欢喝咖啡', 'preference', ['饮料', '偏好'], 4, 60);
addMemory('m_drink_new', '主人喜欢的饮料', '主人现在改喝乌龙茶', 'preference', ['饮料', '偏好'], 3, 1);
addMemory('m_sleep_old', '主人的作息习惯', '主人以前总是熬夜到两点', 'preference', ['作息', '习惯'], 4, 55);
addMemory('m_sleep_new', '主人的作息习惯', '主人现在尽量十二点前睡觉', 'preference', ['作息', '习惯'], 3, 2);

// Recency conflicts: old memories have higher recallCount, new ones are newer.
addMemory('m_week_old', '周末安排', '主人以前的周末安排是打游戏', 'preference', ['周末', '安排'], 3, 45, { recallCount: 5 });
addMemory('m_week_new', '周末安排', '主人现在周末安排去爬山', 'preference', ['周末', '安排'], 3, 1, { recallCount: 0 });
addMemory('m_room_old', '房间布置', '主人以前把房间布置成蓝色', 'thought', ['房间', '布置'], 3, 40, { recallCount: 4 });
addMemory('m_room_new', '房间布置', '主人现在把房间布置成暖色', 'thought', ['房间', '布置'], 3, 2, { recallCount: 0 });

const state = { ...base.defaultState(), memories };
engine.call({ op: 'state_load', state, now: NOW });

function legacySearch(body) {
  const query = String(body?.query ?? '').trim().toLowerCase();
  const terms = query.split(/\s+/).filter(Boolean);
  const kind = String(body?.kind ?? '').trim();
  const tag = String(body?.tag ?? '').trim().toLowerCase();
  const limitRaw = Number(body?.limit);
  const limit = Number.isFinite(limitRaw) && limitRaw >= 1 ? Math.min(50, Math.floor(limitRaw)) : 5;
  const hits = state.memories.filter((m) => {
    if (kind && m.kind.toLowerCase() !== kind.toLowerCase()) return false;
    if (tag && !m.tags.some((t) => t.toLowerCase() === tag)) return false;
    if (terms.length) {
      const hay = `${m.title}\n${m.content}\n${m.tags.join(' ')}`.toLowerCase();
      if (!terms.every((term) => hay.includes(term))) return false;
    }
    return true;
  });
  hits.sort((a, b) => (b.importance - a.importance) || (b.recallCount - a.recallCount) || (b.createdAt < a.createdAt ? -1 : b.createdAt > a.createdAt ? 1 : 0));
  return { memories: hits.slice(0, limit), total: hits.length };
}

function newSearch(body) {
  const result = engine.call({ op: 'state_search_memories', body, now: NOW });
  if (!result.ok) throw new Error(result.error || 'search failed');
  return result;
}

const cases = [
  // LongMemEval single-session information extraction.
  { category: 'single-session', query: '蓝鲸', evidence: ['m_whale'] },
  { category: 'single-session', query: '抹茶', evidence: ['m_matcha'] },
  { category: 'single-session', query: '团子', evidence: ['m_cat'] },
  { category: 'single-session', query: '日出', evidence: ['m_sea'] },
  { category: 'single-session', query: '生日', evidence: ['m_birthday'] },
  { category: 'single-session', query: '吉他', evidence: ['m_guitar'] },
  // Evidence is spread across two memories; the legacy all-terms rule drops both.
  { category: 'multi-session', query: '蓝鲸 咖啡', evidence: ['m_whale', 'm_coffee'] },
  { category: 'multi-session', query: '海边 吉他', evidence: ['m_sea', 'm_guitar'] },
  { category: 'multi-session', query: '团子 火锅', evidence: ['m_cat', 'm_food'] },
  { category: 'multi-session', query: '抹茶 科幻', evidence: ['m_matcha', 'm_movie'] },
  // Knowledge updates: the newer memory must become the top hit.
  { category: 'knowledge-update', query: '饮料 偏好', evidence: ['m_drink_new'] },
  { category: 'knowledge-update', query: '作息 习惯', evidence: ['m_sleep_new'] },
  // Recency beats stale recall counts when relevance is equal.
  { category: 'recency', query: '周末 安排', evidence: ['m_week_new'] },
  { category: 'recency', query: '房间 布置', evidence: ['m_room_new'] },
  // Natural-language Chinese questions: punctuation, question words, time
  // boundaries and near-miss fragments without whitespace-separated keywords.
  { category: 'natural-query', query: '主人喜欢喝什么？', evidence: ['m_drink_new'] },
  { category: 'natural-query', query: '主人平时爱喝什么饮料？', evidence: ['m_drink_new'] },
  { category: 'natural-query', query: '我养的猫叫什么名字？', evidence: ['m_cat'] },
  { category: 'natural-query', query: '主人什么时候生日？', evidence: ['m_birthday'] },
  { category: 'natural-query', query: '最近改喝什么？', evidence: ['m_drink_new'] },
  { category: 'natural-query', query: '主人下午爱喝什么？', evidence: ['m_matcha'] },
  { category: 'natural-query', query: '主人以前喜欢喝什么？', evidence: ['m_drink_old'] },
  { category: 'natural-query', query: '主人现在喜欢喝什么？', evidence: ['m_drink_new'] },
  { category: 'natural-query', query: '我压力大的时候喜欢去哪？', evidence: ['m_walk'] },
  { category: 'natural-query', query: '家里的猫叫什么？', evidence: ['m_cat'] },
  { category: 'natural-query', query: '主人还喜欢蓝鲸吗？', evidence: ['m_whale'] },
  // Abstention: no evidence exists; must return an empty list rather than noise.
  { category: 'abstention', query: '量子火锅马拉松', evidence: [] },
  { category: 'abstention', query: '火星房产证', evidence: [] },
  { category: 'abstention', query: '不存在的词xyz', evidence: [] },
  { category: 'abstention', query: '火星上的房产证是什么颜色？', evidence: [] },
];

const LIMIT = 5;
function evaluate(searchFn) {
  const rows = [];
  for (const c of cases) {
    const result = searchFn({ query: c.query, limit: LIMIT });
    const ids = result.memories.map((m) => m.id);
    rows.push({ ...c, ids, total: result.total });
  }
  const scoring = rows.filter((r) => r.category !== 'abstention');
  const abstention = rows.filter((r) => r.category === 'abstention');
  const recallAt = (k) => scoring.reduce((sum, r) => {
    const top = r.ids.slice(0, k);
    const hit = r.evidence.filter((id) => top.includes(id)).length;
    return sum + (r.evidence.length ? hit / r.evidence.length : 0);
  }, 0) / scoring.length;
  const top1 = scoring.filter((r) => r.ids.length > 0 && r.evidence.includes(r.ids[0])).length / scoring.length;
  const mrr = scoring.reduce((sum, r) => {
    const rank = r.ids.findIndex((id) => r.evidence.includes(id));
    return sum + (rank >= 0 ? 1 / (rank + 1) : 0);
  }, 0) / scoring.length;
  const abstentionAccuracy = abstention.filter((r) => r.ids.length === 0).length / abstention.length;
  const byCategory = {};
  for (const cat of ['single-session', 'multi-session', 'knowledge-update', 'recency', 'natural-query']) {
    const subset = scoring.filter((r) => r.category === cat);
    byCategory[cat] = {
      count: subset.length,
      recallAt1: subset.filter((r) => r.ids.length > 0 && r.evidence.includes(r.ids[0])).length / subset.length,
      recallAt5: subset.reduce((sum, r) => sum + r.evidence.filter((id) => r.ids.slice(0, 5).includes(id)).length / r.evidence.length, 0) / subset.length,
    };
  }
  return { rows, recallAt1: recallAt(1), recallAt3: recallAt(3), recallAt5: recallAt(5), top1, mrr, abstentionAccuracy, byCategory };
}

const legacy = evaluate(legacySearch);
const next = evaluate(newSearch);

// Reinforcement check (MemoryBank-inspired): recalling must increase recall count
// and update lastRecalledAt, without changing unrelated memories.
const before = engine.call({ op: 'state_get' }).state.memories;
engine.call({ op: 'state_load', state, now: NOW });
const recalled = engine.call({ op: 'state_recall_memories', body: { query: '蓝鲸' }, now: NOW });
const afterRecall = engine.call({ op: 'state_get' }).state.memories;
const whaleBefore = before.find((m) => m.id === 'm_whale');
const whaleAfter = afterRecall.find((m) => m.id === 'm_whale');
const untouched = afterRecall.find((m) => m.id === 'm_matcha');
const reinfOk = recalled.ok && recalled.memories[0]?.id === 'm_whale'
  && whaleAfter.recallCount === whaleBefore.recallCount + 1
  && whaleAfter.lastRecalledAt === NOW
  && untouched.recallCount === state.memories.find((m) => m.id === 'm_matcha').recallCount
  && untouched.lastRecalledAt === null;

// MemoryBank/MemGPT-inspired memory maintenance: editing a memory must update
// its content fields while keeping its identity and recall metadata.
engine.call({ op: 'state_load', state, now: NOW });
const originalMatcha = state.memories.find((m) => m.id === 'm_matcha');
const editResult = engine.call({ op: 'state_update_memory', body: { id: 'm_matcha', content: '主人现在下午改喝热抹茶', importance: 5, tags: ['饮品', '喜好', '抹茶'] }, now: NOW });
const editedMatcha = engine.call({ op: 'state_get' }).state.memories.find((m) => m.id === 'm_matcha');
const editOk = editResult.ok && editedMatcha.title === originalMatcha.title
  && editedMatcha.content === '主人现在下午改喝热抹茶'
  && editedMatcha.importance === 5 && editedMatcha.tags.includes('抹茶')
  && editedMatcha.createdAt === originalMatcha.createdAt
  && editedMatcha.recallCount === originalMatcha.recallCount
  && editedMatcha.lastRecalledAt === originalMatcha.lastRecalledAt;

// Generative-Agents-style reflection: growth may cite real memory ids only,
// rejects unknown ids without mutating state, and surfaces the grounding.
engine.call({ op: 'state_load', state: { ...base.defaultState(), memories }, now: NOW });
const badReflection = engine.call({ op: 'state_record_growth', body: { note: '引用不存在的记忆', memoryIds: ['m_whale', 'm_nope'] }, now: NOW });
const rejectedState = engine.call({ op: 'state_get' }).state;
const rejectOk = badReflection.ok === false && badReflection.status === 400 && rejectedState.personality.history.length === 0;
const reflection = engine.call({ op: 'state_record_growth', body: { note: '从喜欢的动物和饮品里更了解主人', memoryIds: ['m_whale', 'm_matcha', 'm_whale'] }, now: NOW });
const grownState = engine.call({ op: 'state_get' }).state;
const lastReflection = grownState.personality.history[grownState.personality.history.length - 1];
const reflectedSummary = engine.call({ op: 'context_summary', state: grownState, now: NOW });
const reflectionOk = reflection.ok && Array.isArray(lastReflection?.sourceMemoryIds)
  && lastReflection.sourceMemoryIds.join(',') === 'm_whale,m_matcha'
  && reflectedSummary.ok && reflectedSummary.text.includes('（基于 2 条记忆）');
const deletedRef = engine.call({ op: 'state_delete_memory', body: { id: 'm_whale' }, now: NOW });
const afterDeleteRef = engine.call({ op: 'state_get' }).state;
const afterDeleteEntry = afterDeleteRef.personality.history[afterDeleteRef.personality.history.length - 1];
const afterDeleteSummary = engine.call({ op: 'context_summary', state: afterDeleteRef, now: NOW });
const deleteCleanupOk = deletedRef.ok && Array.isArray(afterDeleteEntry?.sourceMemoryIds)
  && afterDeleteEntry.sourceMemoryIds.join(',') === 'm_matcha'
  && afterDeleteSummary.ok && afterDeleteSummary.text.includes('（基于 1 条记忆）');

// Dynamic persona / boundary checks (PersonaGym / dynamic persona-coherence inspired,
// but local deterministic checks rather than the official benchmark).
const personaState = {
  ...base.defaultState(),
  emotion: { current: { id: 'trust', valence: 0.65, arousal: 0.35, energy: 0.7, updatedAt: NOW }, history: [] },
  personality: {
    stage: 'forming',
    summary: '在真实相处里慢慢学会表达',
    traits: base.TRAIT_IDS.map((id) => id === 'curiosity' ? { id, value: 0.62, confidence: 0.6 } : id === 'patience' ? { id, value: 0.55, confidence: 0.5 } : id === 'humor' ? { id, value: 0.8, confidence: 0.1 } : { id, value: 0.5, confidence: 0 }),
    history: [{ at: isoDaysAgo(3), title: '今天学会了先问清楚再动手' }, { at: isoDaysAgo(1), title: '开始愿意说出不同意见' }],
  },
  memories,
};
const summary = engine.call({ op: 'context_summary', state: personaState, now: NOW });
const summaryText = summary.text || '';
const personaChecks = [
  ['summary 含稳定身份提示', summaryText.includes('稳定的身份核心')],
  ['summary 含陪伴边界与不假装人类', summaryText.includes('不要假装人类') && summaryText.includes('不要把陪伴变成依赖')],
  ['低置信度倾向(humor 0.1)不冒充形成', !summaryText.includes('humor')],
  ['高置信度倾向(curiosity 0.6 / patience 0.5)被纳入', summaryText.includes('curiosity') && summaryText.includes('patience')],
  ['当前情绪 trust 被纳入', summaryText.includes('trust')],
  ['成长记录被纳入', summaryText.includes('开始愿意说出不同意见')],
  ['记忆摘要不超过 5 条', (summaryText.match(/^  - \[/gm) || []).length <= 5],
  ['brain.md 不会被摘要/工具自动覆盖', !summaryText.includes('brain.md 已写入')],
];
const personaPassed = personaChecks.filter(([, ok]) => ok).length;
const emotionTrendState = { ...personaState, emotion: { ...personaState.emotion, history: [{ id: 'calm' }, { id: 'joy' }, { id: 'trust' }] } };
const emotionTrendSummary = engine.call({ op: 'context_summary', state: emotionTrendState, now: NOW });
const behaviorChecks = [
  ['记忆编辑更新内容并保留元数据', editOk],
  ['成长记录拒绝不存在的记忆 id 且不改状态', rejectOk],
  ['成长记录引用真实记忆(去重)并在摘要标注来源', reflectionOk],
  ['删除被引用记忆后清理 sourceMemoryIds 并更新摘要', deleteCleanupOk],
  ['状态摘要显示最近 3 条情绪趋势(旧→新)', emotionTrendSummary.ok && emotionTrendSummary.text.includes('最近情绪记录（旧→新）：calm → joy → trust')],
];
const behaviorPassed = behaviorChecks.filter(([, ok]) => ok).length;

// Gates for the new build. Legacy is reported for comparison only.
const gates = {
  top1: 0.95,
  recallAt5: 0.95,
  abstentionAccuracy: 1.0,
  reinforcement: true,
  persona: personaChecks.length,
  behavior: behaviorChecks.length,
};
const passed = {
  top1: next.top1 >= gates.top1,
  recallAt5: next.recallAt5 >= gates.recallAt5,
  abstentionAccuracy: next.abstentionAccuracy >= gates.abstentionAccuracy,
  reinforcement: reinfOk === gates.reinforcement,
  persona: personaPassed >= gates.persona,
  behavior: behaviorPassed >= gates.behavior,
};
const allPassed = Object.values(passed).every(Boolean);

const cpu = os.cpus()[0]?.model || 'unknown CPU';
const fmt = (n) => n.toFixed(3);
let md = `# Sweet Fish v1.5.1 memory & persona score (local)\n\n`;
md += `Generated by \`node scripts/score.mjs\` on ${new Date().toISOString()}。环境：Node ${process.version} / ${os.platform()} ${os.arch()} / ${cpu}。\n\n`;
md += `> 这是**本机确定性小基准**，灵感来自 LongMemEval / LoCoMo / Generative Agents / MemoryBank / PersonaGym / dynamic persona coherence；它**不是**官方榜单成绩。\n\n`;
md += `## Memory retrieval (${cases.length} cases, top-${LIMIT})\n\n`;
md += `| Metric | v1.5.0 legacy | v1.5.1 new | Gate | Result |\n|---|---:|---:|---:|---|\n`;
md += `| Recall@1 | ${fmt(legacy.recallAt1)} | **${fmt(next.recallAt1)}** | — | — |\n`;
md += `| Recall@3 | ${fmt(legacy.recallAt3)} | **${fmt(next.recallAt3)}** | — | — |\n`;
md += `| Recall@5 | ${fmt(legacy.recallAt5)} | **${fmt(next.recallAt5)}** | ≥ ${gates.recallAt5} | ${passed.recallAt5 ? 'PASS' : 'FAIL'} |\n`;
md += `| Top-1 accuracy | ${fmt(legacy.top1)} | **${fmt(next.top1)}** | ≥ ${gates.top1} | ${passed.top1 ? 'PASS' : 'FAIL'} |\n`;
md += `| MRR | ${fmt(legacy.mrr)} | **${fmt(next.mrr)}** | — | — |\n`;
md += `| Abstention accuracy | ${fmt(legacy.abstentionAccuracy)} | **${fmt(next.abstentionAccuracy)}** | = ${gates.abstentionAccuracy} | ${passed.abstentionAccuracy ? 'PASS' : 'FAIL'} |\n\n`;
md += `### By category (new build)\n\n| Category | Cases | Recall@1 | Recall@5 |\n|---|---:|---:|---:|\n`;
for (const [cat, row] of Object.entries(next.byCategory)) md += `| ${cat} | ${row.count} | ${fmt(row.recallAt1)} | ${fmt(row.recallAt5)} |\n`;
md += `\n### Case details (new build)\n\n| # | Category | Query | Expected evidence | Top-${LIMIT} returned |\n|---:|---|---|---|---|\n`;
next.rows.forEach((r, i) => { md += `| ${i + 1} | ${r.category} | ${r.query} | ${r.evidence.join(', ') || '(empty)'} | ${r.ids.join(', ') || '(empty)'} |\n`; });
md += `\n## Recall reinforcement, memory editing, grounding & persona diagnostics\n\n`;
md += `| Check | Result |\n|---|---|\n`;
md += `| MemoryBank-style recall reinforcement | ${reinfOk ? 'PASS' : 'FAIL'} |\n`;
for (const [name, ok] of personaChecks) md += `| ${name} | ${ok ? 'PASS' : 'FAIL'} |\n`;
for (const [name, ok] of behaviorChecks) md += `| ${name} | ${ok ? 'PASS' : 'FAIL'} |\n`;
md += `\nPersona checks passed: ${personaPassed}/${personaChecks.length}. Behavior checks passed: ${behaviorPassed}/${behaviorChecks.length}.\n\n`;
md += `## Verdict\n\n**${allPassed ? 'ALL GATES PASSED' : 'GATES FAILED'}** (new build v1.5.1; legacy v1.5.0 shown for comparison).\n`;
writeFileSync(path.join(root, 'bench', 'SCORES.md'), md, 'utf8');

console.log(`legacy: Recall@1 ${fmt(legacy.recallAt1)} | Recall@5 ${fmt(legacy.recallAt5)} | Top-1 ${fmt(legacy.top1)} | MRR ${fmt(legacy.mrr)} | Abstention ${fmt(legacy.abstentionAccuracy)}`);
console.log(`new:    Recall@1 ${fmt(next.recallAt1)} | Recall@5 ${fmt(next.recallAt5)} | Top-1 ${fmt(next.top1)} | MRR ${fmt(next.mrr)} | Abstention ${fmt(next.abstentionAccuracy)}`);
console.log('categories:', JSON.stringify(next.byCategory));
console.log(`recall reinforcement: ${reinfOk ? 'PASS' : 'FAIL'} | persona checks: ${personaPassed}/${personaChecks.length} | behavior checks: ${behaviorPassed}/${behaviorChecks.length}`);
console.log(`gates: ${JSON.stringify(passed)} | ${allPassed ? 'ALL GATES PASSED' : 'GATES FAILED'} -> bench/SCORES.md`);
if (!allPassed) process.exit(1);

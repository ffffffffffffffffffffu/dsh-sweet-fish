#!/usr/bin/env node
/**
 * Sweet Fish 桌宠 · 仓库自检
 * 用法：node scripts/check.mjs
 * 覆盖：清单与导出、本地化 JSON、语法、client.js 与模板/素材一致性、密钥与敏感文件扫描、Host 状态 API、人格注入与 Client 双入口冒烟。
 */
import { chmodSync, readFileSync, existsSync, statSync, readdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';
import { Readable } from 'node:stream';
import { createEngine } from '../engine/bridge.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const fails = [];
let passed = 0;
function check(name, cond, detail = '') {
  if (cond) {
    passed++;
    console.log(`  [PASS] ${name}`);
  } else {
    fails.push(`${name}${detail ? ' — ' + detail : ''}`);
    console.log(`  [FAIL] ${name}${detail ? ' — ' + detail : ''}`);
  }
}
const readText = (rel) => readFileSync(path.join(root, rel), 'utf8');

console.log('[1/6] 清单与导出');
let pkg = null;
try {
  pkg = JSON.parse(readText('package.json'));
  check('package.json 是合法 JSON', true);
} catch (e) {
  check('package.json 是合法 JSON', false, e.message);
}
if (pkg) {
  check('name 为 dsh-sweet-fish', pkg.name === 'dsh-sweet-fish');
  check('version 非空', typeof pkg.version === 'string' && pkg.version.length > 0);
  check('engines.dsh 已声明', typeof pkg.engines?.dsh === 'string' && pkg.engines.dsh.length > 0);
  check('private 为 true（防误发布 npm）', pkg.private === true);
  for (const [key, target] of Object.entries(pkg.exports ?? {})) {
    if (typeof target !== 'string') continue;
    if (target.includes('*')) {
      const dir = path.join(root, path.dirname(target));
      const files = existsSync(dir) ? readdirSync(dir) : [];
      check(`export ${key} 有匹配文件`, files.length > 0);
    } else {
      check(`export ${key} → ${target} 存在`, existsSync(path.join(root, target)));
    }
  }
  for (const entry of pkg.files ?? []) {
    check(`files: ${entry} 存在`, existsSync(path.join(root, entry)));
  }
  check('dsh.bundle.patch 指向存在的文件', typeof pkg.dsh?.bundle?.patch === 'string' && existsSync(path.join(root, pkg.dsh.bundle.patch)));
  check('客户端平台声明为 web', pkg.dsh?.client?.platform === 'web');
}

console.log('[2/6] 本地化资源与内置人格');
for (const lang of ['zh', 'en']) {
  try {
    const j = JSON.parse(readText(`locale/${lang}.json`));
    check(`locale/${lang}.json 可解析`, true);
    check(`locale/${lang}.json 含 meta.title 与 meta.description`, Boolean(j?.meta?.title && j?.meta?.description));
  } catch (e) {
    check(`locale/${lang}.json 可解析`, false, e.message);
  }
}

const persona = existsSync(path.join(root, 'persona/brain.md')) ? readText('persona/brain.md') : '';
check('persona/brain.md 存在且非空', persona.trim().length > 100);
check('内置人格称呼对方为「主人」', persona.includes('称呼对方「主人」'));
check('内置人格没有继承旧设定', !['大肥鱼', '赵颖', '陆婷', '壳、刺、沉'].some((word) => persona.includes(word)));
check('内置人格声明不编造记忆与经历', persona.includes('不编造记忆、感受和经历'));

console.log('[3/6] 脚本语法');
const LIB_FILES = ['lib/locations.mjs', 'lib/atomic-file.mjs', 'lib/state-store.mjs', 'lib/persona.mjs', 'lib/conversation.mjs', 'lib/meta.mjs', 'lib/tools.mjs', 'lib/http-api.mjs', 'lib/app.mjs'];
for (const rel of ['index.js', ...LIB_FILES, 'client.template.js', 'client.js', 'engine/bridge.mjs', 'scripts/build.mjs', 'scripts/build-engine.mjs', 'scripts/check.mjs', 'scripts/test-engine.mjs', 'scripts/bench.mjs', 'scripts/score.mjs', 'scripts/stress.mjs', 'bench/js-baseline.mjs']) {
  const r = spawnSync(process.execPath, ['--check', path.join(root, rel)], { encoding: 'utf8' });
  check(`${rel} 语法通过`, r.status === 0, (r.stderr || '').trim().split('\n').slice(0, 2).join(' '));
}

console.log('[3a/6] 依赖关系分层');
function staticImportsOf(text) {
  const specs = [];
  const re = /^\s*import\s+(?:[^;]*?\s+from\s+)?['"]([^'"]+)['"]/gm;
  let match;
  while ((match = re.exec(text))) specs.push(match[1]);
  return specs;
}
// Explicit lower-layer allowlist: a module may import only these relative
// modules (plus Node builtins where the layer is OS-facing). app.mjs is the
// single composition root; lower layers never import it or DSH.
const LAYER_ALLOWLIST = {
  'lib/locations.mjs': [],
  'lib/atomic-file.mjs': [],
  'lib/state-store.mjs': ['./atomic-file.mjs', './locations.mjs'],
  'lib/persona.mjs': ['./atomic-file.mjs', './locations.mjs'],
  'lib/conversation.mjs': [],
  'lib/meta.mjs': [],
  'lib/tools.mjs': [],
  'lib/http-api.mjs': [],
  'lib/app.mjs': ['./http-api.mjs', './conversation.mjs', './locations.mjs', './meta.mjs', './persona.mjs', './state-store.mjs', './tools.mjs', '../engine/bridge.mjs'],
};
const NODE_MODULES_ALLOWED = new Set(['lib/locations.mjs', 'lib/atomic-file.mjs', 'lib/app.mjs']);
for (const [file, allowed] of Object.entries(LAYER_ALLOWLIST)) {
  const specs = staticImportsOf(readText(file));
  const relative = specs.filter((spec) => spec.startsWith('.'));
  const unexpected = relative.filter((spec) => !allowed.includes(spec));
  check(`分层：${file} 仅依赖允许的下层`, unexpected.length === 0, unexpected.join(', '));
  const builtins = specs.filter((spec) => spec.startsWith('node:'));
  const badBuiltins = NODE_MODULES_ALLOWED.has(file) ? [] : builtins;
  check(`分层：${file} 不越层依赖 Node 内置模块`, badBuiltins.length === 0, badBuiltins.join(', '));
}
const appImports = staticImportsOf(readText('lib/app.mjs')).filter((spec) => spec.startsWith('.'));
check('分层：app.mjs 是唯一装配根，无下层反向导入它', LIB_FILES.filter((file) => file !== 'lib/app.mjs').every((file) => !staticImportsOf(readText(file)).some((spec) => spec.includes('app.mjs'))));
const indexImports = staticImportsOf(readText('index.js'));
check('分层：index.js 仅从 lib/app.mjs 导入且不直接碰 Node/WASM/存储', indexImports.length === 1 && indexImports[0] === './lib/app.mjs', indexImports.join(', '));
check('分层：lib 模块集合与 package.files 对齐', Boolean(pkg?.files?.includes('lib')) && LIB_FILES.every((file) => existsSync(path.join(root, file))));

console.log('[3b/6] Rust/WASM 规则引擎');
const wasmPath = path.join(root, 'engine', 'sweetfish_engine.wasm');
const wasmBytes = existsSync(wasmPath) ? readFileSync(wasmPath) : Buffer.alloc(0);
check('engine/sweetfish_engine.wasm 存在且为 WASM', wasmBytes.length > 1000 && wasmBytes[0] === 0x00 && wasmBytes[1] === 0x61 && wasmBytes[2] === 0x73 && wasmBytes[3] === 0x6d);
let wasmEngine = null;
try { wasmEngine = createEngine(wasmPath); check('WASM 规则引擎可加载', true); } catch (e) { check('WASM 规则引擎可加载', false, e.message); }
if (wasmEngine) {
  const info = wasmEngine.call({ op: 'engine_info' });
  check('WASM 引擎返回 engine_info', info.ok === true && info.engine?.name === 'sweetfish-engine' && info.engine?.runtime === 'wasm');
  check('WASM 引擎声明状态常驻接口', ['state_load', 'state_get', 'state_update_settings', 'state_checkin_emotion', 'state_create_memory', 'state_recall_memory', 'state_delete_memory', 'state_search_memories', 'state_recall_memories', 'state_update_memory', 'state_record_growth'].every((op) => info.engine?.operations?.includes(op)));
  const cargoVersion = (readText('engine/Cargo.toml').match(/^version\s*=\s*"([^"]+)"/m) || [])[1];
  let rulesetVersion;
  try { rulesetVersion = JSON.parse(readText('engine/rules/default.json')).version; } catch { rulesetVersion = undefined; }
  check('WASM 引擎版本与 Rust 源码/规则表一致', info.ok === true && typeof cargoVersion === 'string' && info.engine?.version === cargoVersion && info.engine?.ruleset === rulesetVersion);
  check('规则表 moods / memoryKinds / traits / settings 非空', Object.keys(wasmEngine.moods).length === 8 && wasmEngine.memoryKinds.length === 5 && wasmEngine.traits.length === 8 && wasmEngine.settings.length === 3);
  const norm = wasmEngine.call({ op: 'normalize_state', state: null, now: '2026-12-29T00:00:00.000Z' });
  check('WASM 引擎归一化默认状态', norm.ok === true && norm.state.settings.showMascot === true && norm.state.personality.traits.length === 8 && norm.state.emotion.current.id === 'calm');
}

console.log('[4/6] client.js 与模板、素材一致性');
const tmpl = readText('client.template.js');
const built = readText('client.js');
check('模板含 STANDEE 占位符', tmpl.includes('__STANDEE_DATA_URI__'));
check('模板含 AVATAR 占位符', tmpl.includes('__AVATAR_DATA_URI__'));
check('client.js 无未替换占位符', !/__(STANDEE|AVATAR)_DATA_URI__/.test(built));
const dataUri = (rel) => 'data:image/webp;base64,' + readFileSync(path.join(root, rel)).toString('base64');
const rebuilt = tmpl
  .replaceAll('__STANDEE_DATA_URI__', () => dataUri('assets/standee.webp'))
  .replaceAll('__AVATAR_DATA_URI__', () => dataUri('assets/avatar.webp'));
check('client.js 与 client.template.js + assets 重建结果一致', rebuilt === built, '改了模板或素材后请运行 node scripts/build.mjs');
check('client.js 内嵌 2 张 webp 图片', (built.match(/data:image\/webp;base64,/g) || []).length === 2);

console.log('[5/6] 密钥与敏感文件扫描');
const secretPatterns = [
  ['GitHub 经典令牌', /\bghp_[A-Za-z0-9]{20,}\b/],
  ['GitHub 细粒度令牌', /\bgithub_pat_[A-Za-z0-9_]{20,}\b/],
  ['GitHub 其他令牌', /\b(gho|ghu|ghs|ghr)_[A-Za-z0-9]{20,}\b/],
  ['OpenAI/DeepSeek 风格密钥', /\bsk-[A-Za-z0-9_-]{16,}\b/],
  ['AWS Access Key', /\bAKIA[0-9A-Z]{16}\b/],
  ['私钥 PEM', /-----BEGIN [A-Z ]*PRIVATE KEY-----/],
  ['Slack 令牌', /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/],
  ['Google API Key', /\bAIza[0-9A-Za-z_-]{35}\b/],
  ['硬编码 Bearer', /\bBearer\s+[A-Za-z0-9._~+/=-]{20,}/],
  ['硬编码凭据赋值', /\b(password|passwd|secret|api[_-]?key|access[_-]?token|auth[_-]?token)\s*[:=]\s*["'][^"'\s]{6,}["']/i],
];
const IGNORED_DIRS = new Set(['.git', 'node_modules']);
const forbiddenFiles = /^(\.env(\..*)?|.*\.(pem|key|p12|pfx|jks|keystore)|id_rsa|id_ed25519|\.npmrc|\.netrc)$/i;
const allFiles = [];
(function walk(dir, rel) {
  for (const name of readdirSync(dir)) {
    if (IGNORED_DIRS.has(name)) continue;
    const abs = path.join(dir, name);
    const r = rel ? rel + '/' + name : name;
    if (statSync(abs).isDirectory()) walk(abs, r);
    else allFiles.push(r);
  }
})(root, '');
check('无 .env/私钥/凭据类文件', !allFiles.some((f) => forbiddenFiles.test(path.basename(f))), allFiles.filter((f) => forbiddenFiles.test(path.basename(f))).join(', '));
let hits = 0;
for (const rel of allFiles) {
  if (/\.(webp|png|jpe?g|gif|ico|woff2?|wasm)$/i.test(rel)) continue;
  let text = readText(rel);
  if (rel === 'client.js') text = text.replace(/data:image\/[a-z+]+;base64,[A-Za-z0-9+/=]+/g, 'data:image/<embedded>');
  for (const [label, re] of secretPatterns) {
    const m = text.match(re);
    if (m) {
      hits++;
      check(`${rel} 无「${label}」`, false, `命中第 ${text.slice(0, m.index).split('\n').length} 行`);
    }
  }
}
check('全部文本文件密钥扫描干净', hits === 0, `发现 ${hits} 处可疑内容`);

console.log('[6/6] 插件冒烟（Host + Client）');
let loaded = null;
const sandbox = { window: { __ModuleLoader__: { load(m) { loaded = m; } } } };
vm.createContext(sandbox);
try {
  vm.runInContext(built, sandbox, { filename: 'client.js' });
  check('client.js 可执行并调用 load()', Boolean(loaded));
} catch (e) {
  check('client.js 可执行并调用 load()', false, e.message);
}
if (loaded) {
  check('模块 id 为 dsh-sweet-fish', loaded.id === 'dsh-sweet-fish');
  const React = {
    Fragment: Symbol('Fragment'),
    Component: class { constructor(props) { this.props = props; } },
    createElement: (type, props, ...children) => ({ type, props: Object.assign({}, props || {}, children.length ? { children: children.length === 1 ? children[0] : children } : {}), children }),
    useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
    useRef: (v) => ({ current: v }),
    useEffect: () => {},
    useCallback: (fn) => fn,
  };
  let mod = null;
  try {
    mod = loaded.factory((name) => {
      if (name === 'react') return React;
      throw new Error('unexpected require: ' + name);
    });
    check('factory 返回模块且仅依赖 react', Boolean(mod));
  } catch (e) {
    check('factory 返回模块且仅依赖 react', false, e.message);
  }
  if (mod) {
    check('模块声明注入 slots 与 locale', JSON.stringify(mod.inject) === JSON.stringify(['slots', 'locale']));
    const dicts = {};
    const slotInjects = [];
    const registrations = [];
    const disposers = [];
    const ctx = {
      effect(fn) { const dispose = fn(); if (typeof dispose === 'function') disposers.push(dispose); },
      locale: {
        register(ns, d) { dicts[ns] = d; return () => {}; },
        bind(ns) { return (k) => dicts[ns]?.zh?.[k] ?? k; },
      },
      slots: {
        inject(name, fn) { slotInjects.push(name); fn(); },
        register(opt, fn) { registrations.push({ opt, fn }); return () => {}; },
      },
    };
    try {
      mod.apply(ctx);
      check('apply 不抛错', true);
    } catch (e) {
      check('apply 不抛错', false, e.message);
    }
    check('注册 sweetfish 的 zh/en 字典', Boolean(dicts.sweetfish?.zh && dicts.sweetfish?.en));
    check('注入 shell.overlay、settings.section、main 与 sidebar.panellist', ['shell.overlay','settings.section','main','sidebar.panellist'].every((name) => slotInjects.includes(name)));
    const mascotReg = registrations.find((r) => r.opt?.id === 'sweetfish-mascot');
    const panelReg = registrations.find((r) => r.opt?.id === 'sweetfish');
    const mainReg = registrations.find((r) => r.opt?.name === 'main' && r.opt?.key === 'dsh-sweet-fish');
    const sideReg = registrations.find((r) => r.opt?.name === 'sidebar.panellist' && r.opt?.id === 'dsh-sweet-fish');
    check('注册 sweetfish-mascot（order 60）', mascotReg?.opt?.name === 'shell.overlay' && mascotReg?.opt?.order === 60);
    check('注册 Sweet Fish 设置页（order 48）', panelReg?.opt?.name === 'settings.section' && panelReg?.opt?.order === 48 && typeof panelReg?.opt?.label === 'function');
    check('注册 Sweet Fish 主面板（main key = dsh-sweet-fish）', Boolean(mainReg) && typeof mainReg.fn === 'function');
    check('注册 Sweet Fish 左侧栏入口（order 2）', sideReg?.opt?.order === 2 && typeof sideReg?.opt?.label === 'function' && typeof sideReg?.fn === 'function');
    const lines = ['line0', 'line1', 'line2', 'line3', 'line4', 'line5'];
    check('zh/en 各含 6 句台词', lines.every((k) => dicts.sweetfish?.zh?.[k] && dicts.sweetfish?.en?.[k]));
    const panelKeys = ['tab_settings', 'tab_personality', 'tab_emotion', 'tab_memory', 'trait_warmth', 'mood_calm', 'kind_fact', 'mem_save', 'memory_empty_title', 'memory_edit', 'memory_form_edit_title', 'mem_update', 'mem_updated', 'export_title', 'export_button', 'export_done', 'graph_page_prev', 'graph_page_next'];
    check('zh/en 面板文案键齐全', panelKeys.every((k) => dicts.sweetfish?.zh?.[k] && dicts.sweetfish?.en?.[k]));
    if (mascotReg) {
      try {
        const rootEl = mascotReg.fn();
        check('渲染入口返回 Mascot 元素', Boolean(rootEl) && typeof rootEl.type === 'function' && typeof rootEl.props?.t === 'function');
        const comp = rootEl.type(rootEl.props);
        check('Mascot 返回根 Fragment（style + 容器）', comp?.type === React.Fragment && comp.children?.length === 2);
        const container = comp?.children?.[1];
        const mainButton = container?.children?.[1]?.children?.[0];
        check('主按钮绑定点击说话', mainButton?.type === 'button' && typeof mainButton?.props?.onClick === 'function');
      } catch (e) {
        check('渲染入口返回元素树', false, e.message);
      }
    }
    if (panelReg) {
      try {
        const el = panelReg.fn({});
        check('设置页工厂返回 PanelBoundary 元素', Boolean(el) && typeof el.type === 'function' && typeof el.props?.children?.type === 'function');
        const dash = el.props.children;
        const tree = dash.type(dash.props);
        check('设置页初始渲染加载态', Boolean(tree) && tree.type === React.Fragment && tree.children?.length === 2 && tree.children[1]?.props?.className === 'sf-root');
      } catch (e) {
        check('设置页初始渲染加载态', false, e.message);
      }
    }
    if (mainReg) {
      try {
        const host = mainReg.fn({});
        check('左侧栏主面板返回页面容器', Boolean(host) && host.type === 'div' && host.props?.className === 'sf-page');
      } catch (e) { check('左侧栏主面板返回页面容器', false, e.message); }
    }
    if (sideReg) {
      try {
        const iconEl = sideReg.fn({ size: 16 });
        const icon = iconEl.type(iconEl.props);
        check('左侧栏入口图标可渲染', Boolean(icon) && icon.type === 'svg' && icon.props?.width === 16);
      } catch (e) { check('左侧栏入口图标可渲染', false, e.message); }
    }
    for (const d of disposers) {
      try { d(); } catch { /* ignore */ }
    }
  }
}

// ---- Host half: persona injection + local state API ----
let host = null;
try { host = await import(pathToFileURL(path.join(root, 'index.js')).href + '?check=' + Date.now()); check('Host 入口可导入', Boolean(host && typeof host.apply === 'function')); } catch (e) { check('Host 入口可导入', false, e.message); }
if (host) {
  check('Host 声明注入 systemPrompt、webServer 与 tools', Array.isArray(host.inject) && ['systemPrompt', 'webServer', 'tools'].every((name) => host.inject.includes(name)));
  let personaReg = null;
  let apiReg = null;
  const hostDisposers = [];
  const prevHome = process.env.DSH_HOME;
  const tempHome = mkdtempSync(path.join(root, '.check-dsh-'));
  process.env.DSH_HOME = tempHome;
  const toolDefs = [];
  const hostCtx = {
    effect(fn) { const dispose = fn(); if (typeof dispose === 'function') hostDisposers.push(dispose); },
    systemPrompt: { context(opts) { personaReg = opts; return () => {}; } },
    webServer: { register(route) { apiReg = route; return () => {}; } },
    tools: { register(def) { toolDefs.push(def); return () => {}; } },
  };
  try { host.apply(hostCtx); check('Host 注册 sweet-fish:persona（order 260）', personaReg?.name === 'sweet-fish:persona' && personaReg?.order === 260 && typeof personaReg?.text === 'function'); } catch (e) { check('Host 注册 sweet-fish:persona（order 260）', false, e.message); }
  check('Host 注册本地状态 API（/api/sweet-fish）', apiReg?.kind === 'prefix' && apiReg?.path === '/api/sweet-fish' && typeof apiReg?.handler === 'function');
  check('Host 注册 5 个 Agent 工具', ['sweet_fish_remember', 'sweet_fish_recall', 'sweet_fish_feel', 'sweet_fish_grow', 'sweet_fish_propose_brain'].every((name) => toolDefs.some((def) => def.name === name)));
  const missingHome = path.join(root, '.check-missing-dsh-home');
  const fallback = host.buildPersonaContext(missingHome);
  check('全局人格缺失时回退到包内种子', fallback.includes('## 人格设定（Sweet Fish）') && fallback.includes('# 初始的你'));
  check('注入人格称呼对方为「主人」', fallback.includes('称呼对方「主人」'));
  check('注入人格声明不编造记忆与经历', fallback.includes('不编造记忆、感受和经历'));
  const callRoute = (method, urlPath, body) => new Promise((resolve, reject) => {
    const chunks = [];
    let status = 200;
    const req = Readable.from(body === undefined ? [] : [JSON.stringify(body)]);
    req.method = method;
    req.url = '/api/sweet-fish' + urlPath;
    req.headers = body === undefined ? {} : { 'content-type': 'application/json' };
    const res = {
      writeHead(code, headers) { status = code; },
      end(chunk) {
        if (chunk) chunks.push(Buffer.isBuffer(chunk) ? chunk : Buffer.from(String(chunk)));
        try { resolve({ status, body: JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}') }); } catch (e) { reject(e); }
      },
    };
    Promise.resolve(apiReg.handler(req, res)).catch(reject);
  });
  try {
    if (apiReg && typeof apiReg.handler === 'function') {
      const initial = await callRoute('GET', '/state');
      check('API GET /state 返回初始状态', initial.status === 200 && initial.body.ok && initial.body.state.settings.showMascot === true && initial.body.state.memories.length === 0 && initial.body.state.personality.traits.every((x) => x.confidence === 0) && initial.body.meta.personaSource === 'living' && existsSync(path.join(tempHome, 'brain.md')));
      check('API GET /state 的 meta 标明规则引擎', initial.body.meta?.engine?.name === 'sweetfish-engine' && initial.body.meta?.engine?.runtime === 'wasm');
      const inj1 = typeof personaReg?.text === 'function' ? personaReg.text() : '';
      check('API 初始允许注入 Sweet Fish 人格', inj1.includes('## 人格设定（Sweet Fish）'));
      check('首次加载把种子复制为个人 brain.md', existsSync(path.join(tempHome, 'brain.md')) && readFileSync(path.join(tempHome, 'brain.md'), 'utf8').includes('# 初始的你'));
      const markerText = '# 初始的你\n\n这是主人自己的 brain.md，不能被覆盖。\n';
      writeFileSync(path.join(tempHome, 'brain.md'), markerText, 'utf8');
      const seededPath = host.ensurePersonalBrain(tempHome);
      check('已有个人 brain.md 不会被种子覆盖', seededPath === path.join(tempHome, 'brain.md') && readFileSync(seededPath, 'utf8') === markerText);
      writeFileSync(path.join(tempHome, 'brain.md'), readFileSync(path.join(root, 'persona', 'brain.md'), 'utf8'), 'utf8');
      const set1 = await callRoute('POST', '/settings', { reduceMotion: true, injectPersona: false, showMascot: false });
      check('API POST /settings 持久化设置', set1.status === 200 && set1.body.state.settings.reduceMotion === true && set1.body.state.settings.showMascot === false && set1.body.state.settings.injectPersona === false);
      const inj2 = typeof personaReg?.text === 'function' ? personaReg.text() : 'x';
      check('关闭注入后 Host 返回空人格文本', inj2 === '');
      const ci = await callRoute('POST', '/emotion/checkin', { mood: 'joy', energy: 0.8 });
      check('API POST /emotion/checkin 记录情绪', ci.status === 200 && ci.body.state.emotion.current.id === 'joy' && Math.abs(ci.body.state.emotion.current.energy - 0.8) < 1e-9 && ci.body.state.emotion.history.length === 1);
      const mem = await callRoute('POST', '/memories', { title: 'First memory', content: 'A check-in from the self test.', kind: 'event', tags: ['test', 'owner'], importance: 4, emotion: 'joy' });
      const memId = mem.body.createdId;
      check('API POST /memories 新建记忆', mem.status === 200 && typeof memId === 'string' && mem.body.state.memories.length === 1 && mem.body.state.memories[0].tags.length === 2);
      const rec = await callRoute('POST', '/memories/recall', { id: memId });
      check('API POST /memories/recall 记录被想起', rec.status === 200 && rec.body.state.memories[0].recallCount === 1);
      const edited = await callRoute('POST', '/memories/update', { id: memId, title: 'Edited memory', content: 'Updated by the self test.', tags: ['updated'], importance: 5, emotion: 'trust' });
      check('API POST /memories/update 编辑记忆并保持元数据', edited.status === 200
        && edited.body.state.memories[0].title === 'Edited memory'
        && edited.body.state.memories[0].content === 'Updated by the self test.'
        && edited.body.state.memories[0].importance === 5 && edited.body.state.memories[0].emotion === 'trust'
        && edited.body.state.memories[0].recallCount === 1
        && edited.body.state.memories[0].createdAt === rec.body.state.memories[0].createdAt);
      const editMissing = await callRoute('POST', '/memories/update', { id: 'missing-memory', content: 'x' });
      const editInvalid = await callRoute('POST', '/memories/update', { id: memId, kind: 'nope' });
      check('API POST /memories/update 未知 id 返回 404、非法字段返回 400', editMissing.status === 404 && editInvalid.status === 400);
      const exported = await callRoute('GET', '/export');
      check('API GET /export 只导出状态与版本信息', exported.status === 200 && exported.body.ok === true
        && typeof exported.body.exportedAt === 'string' && exported.body.version === pkg.version
        && exported.body.state.memories.length === 1 && exported.body.state.memories[0].title === 'Edited memory'
        && exported.body.meta === undefined && exported.body.personaText === undefined);
      const del = await callRoute('POST', '/memories/delete', { id: memId });
      check('API POST /memories/delete 删除记忆', del.status === 200 && del.body.state.memories.length === 0);
      const persisted = JSON.parse(readFileSync(path.join(tempHome, 'sweet-fish', 'state.json'), 'utf8'));
      check('状态已真实落盘到本地 JSON', persisted.settings.reduceMotion === true && Array.isArray(persisted.memories));
      persisted.settings.reduceMotion = false;
      writeFileSync(path.join(tempHome, 'sweet-fish', 'state.json'), `${JSON.stringify(persisted, null, 2)}\n`, 'utf8');
      const reloaded = await callRoute('GET', '/state');
      check('外部修改 state 文件后常驻引擎重新加载', reloaded.status === 200 && reloaded.body.state.settings.reduceMotion === false);
      const tool = (name) => toolDefs.find((def) => def.name === name);
      const runTool = async (name, args) => tool(name).execute(args, {});
      const remembered = await runTool('sweet_fish_remember', { title: '夜间写代码', content: '主人喜欢在晚上一起写代码', kind: 'preference', tags: ['主人', '写代码'], importance: 5, emotion: 'joy' });
      check('工具 sweet_fish_remember 保存记忆', remembered.text.includes('已记住') && remembered.text.includes('夜间写代码'));
      const recalled = await runTool('sweet_fish_recall', { query: '写代码', kind: 'preference' });
      const recalledState = await callRoute('GET', '/state');
      const nightMemory = recalledState.body.state.memories.find((m) => m.title === '夜间写代码');
      check('工具 sweet_fish_recall 能搜到记忆并记录被想起/相关度', recalled.text.includes('夜间写代码') && recalled.text.includes('主人喜欢在晚上一起写代码')
        && recalled.text.includes('已记录被想起') && recalled.text.includes('相关度')
        && nightMemory?.recallCount === 1 && typeof nightMemory?.lastRecalledAt === 'string');
      const felt = await runTool('sweet_fish_feel', { mood: 'trust', energy: 0.7 });
      check('工具 sweet_fish_feel 记录情绪', felt.text.includes('trust') && felt.text.includes('0.7'));
      const grown = await runTool('sweet_fish_grow', { note: '今天学会了在动手前先确认需求', traitId: 'patience', traitDelta: 0.1, confidenceDelta: 0.5 });
      check('工具 sweet_fish_grow 记录成长并调整倾向', grown.text.includes('forming') && grown.text.includes('patience') && grown.text.includes('60%'));
      const grounded = await runTool('sweet_fish_grow', { note: '写代码时更懂主人了', memoryIds: [nightMemory.id] });
      const groundedState = await callRoute('GET', '/state');
      const groundedEntry = groundedState.body.state.personality.history.at(-1);
      check('工具 sweet_fish_grow 可引用真实记忆 id 作为反思依据', grounded.text.includes('基于 1 条真实记忆')
        && Array.isArray(groundedEntry?.sourceMemoryIds) && groundedEntry.sourceMemoryIds.join(',') === nightMemory.id);
      const tempMem = await callRoute('POST', '/memories', { title: '临时引用', content: '用于测试删除后的来源清理' });
      await runTool('sweet_fish_grow', { note: '临时反思', memoryIds: [tempMem.body.createdId] });
      const delGrounded = await callRoute('POST', '/memories/delete', { id: tempMem.body.createdId });
      const afterDelGrounded = await callRoute('GET', '/state');
      const lastAfterDel = afterDelGrounded.body.state.personality.history.at(-1);
      check('API 删除记忆后清理成长记录的 sourceMemoryIds', delGrounded.status === 200
        && lastAfterDel?.title === '临时反思' && !('sourceMemoryIds' in (lastAfterDel || {}))
        && !afterDelGrounded.body.state.memories.some((m) => m.id === tempMem.body.createdId));
      const proposed = await runTool('sweet_fish_propose_brain', { text: '我发现自己更喜欢先问清楚再动手。', reason: '真实相处' });
      const brainFile = path.join(tempHome, 'brain.md');
      check('工具 sweet_fish_propose_brain 只生成待确认提案', proposed.text.includes('待主人确认') && !readFileSync(brainFile, 'utf8').includes('先问清楚再动手'));
      const proposalState = await callRoute('GET', '/state');
      check('API GET /state 的 meta 含规则 id 与待确认提案', Array.isArray(proposalState.body.meta?.rules?.moods) && proposalState.body.meta.rules.moods.includes('joy') && proposalState.body.meta?.brainProposal?.text?.includes('先问清楚') === true);
      await callRoute('POST', '/settings', { injectPersona: true });
      const contextText = typeof personaReg?.text === 'function' ? personaReg.text() : '';
      check('对话上下文包含人格、当前状态摘要与工具指引', contextText.includes('## 人格设定（Sweet Fish）') && contextText.includes('## Sweet Fish 当前状态') && contextText.includes('夜间写代码') && contextText.includes('trust') && contextText.includes('先确认需求') && contextText.includes('sweet_fish_remember') && contextText.includes('（基于 1 条记忆）'));
      const beforeBrain = readFileSync(brainFile, 'utf8');
      const approved = await callRoute('POST', '/brain/proposal/approve', {});
      const afterBrain = readFileSync(brainFile, 'utf8');
      check('批准提案后追加到个人 brain.md 并清空提案', approved.status === 200 && approved.body.brainSaved === true && afterBrain.startsWith(beforeBrain.trimEnd()) && afterBrain.includes('先问清楚再动手') && approved.body.meta?.brainProposal === null);
      await runTool('sweet_fish_propose_brain', { text: '这条建议应该被丢弃。' });
      const discarded = await callRoute('POST', '/brain/proposal/discard', {});
      check('丢弃提案不修改 brain.md 并清空提案', discarded.status === 200 && !readFileSync(brainFile, 'utf8').includes('这条建议应该被丢弃') && discarded.body.meta?.brainProposal === null);
      const externalSummary = host.buildConversationContext(tempHome);
      check('Host 对话上下文导出可直接构建摘要', externalSummary.includes('## Sweet Fish 当前状态') && externalSummary.includes('sweet_fish_grow'));
      // Persistence failure: make state.json read-only, attempt a mutation, then verify
      // the resident engine state and the file both still hold the old state.
      const statePath = path.join(tempHome, 'sweet-fish', 'state.json');
      const beforeFailText = readFileSync(statePath, 'utf8');
      const beforeFailState = JSON.parse(beforeFailText);
      // Windows enforces the read-only bit on the file; POSIX still allows
      // rename over a read-only file, so make the containing directory read-only
      // there (writeState creates its temp file in that directory).
      const readonlyTarget = process.platform === 'win32' ? statePath : path.dirname(statePath);
      const readonlyMode = process.platform === 'win32' ? 0o444 : 0o555;
      const restoreMode = process.platform === 'win32' ? 0o666 : 0o755;
      chmodSync(readonlyTarget, readonlyMode);
      let failedMutate;
      try {
        failedMutate = await callRoute('POST', '/memories', { title: '不应保存', content: '写盘失败时不应该留下未持久化的状态' });
      } finally {
        chmodSync(readonlyTarget, restoreMode);
      }
      const afterFail = await callRoute('GET', '/state');
      check('写盘失败返回错误且不污染文件与常驻状态', failedMutate.status === 500 && readFileSync(statePath, 'utf8') === beforeFailText && afterFail.status === 200 && afterFail.body.state.memories.length === beforeFailState.memories.length && !afterFail.body.state.memories.some((memory) => memory.title === '不应保存'));
      const healed = await callRoute('POST', '/memories', { title: '恢复测试', content: '写盘恢复后可以继续保存' });
      check('写盘恢复后可以继续保存', healed.status === 200 && healed.body.state.memories.some((memory) => memory.title === '恢复测试'));
      // Corrupt state: readRawState must keep a .corrupt-* copy before falling back.
      writeFileSync(statePath, '{ corrupted json', 'utf8');
      const corruptRead = await callRoute('GET', '/state');
      const corruptBackups = readdirSync(path.dirname(statePath)).filter((name) => name.startsWith('state.json.corrupt-'));
      check('损坏的状态文件先备份为 .corrupt-* 再回退默认状态', corruptRead.status === 200 && corruptRead.body.state.memories.length === 0 && corruptBackups.length >= 1 && readFileSync(path.join(path.dirname(statePath), corruptBackups.sort().at(-1)), 'utf8') === '{ corrupted json');
    }
  } catch (e) {
    check('本地状态 API 冒烟', false, e.message);
  } finally {
    for (const d of hostDisposers) { try { d(); } catch { /* ignore */ } }
    if (prevHome === undefined) delete process.env.DSH_HOME; else process.env.DSH_HOME = prevHome;
    rmSync(tempHome, { recursive: true, force: true });
  }
}

console.log('');
if (fails.length) {
  console.error(`检查失败：${passed} 项通过，${fails.length} 项失败`);
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log(`全部通过：${passed} 项检查`);

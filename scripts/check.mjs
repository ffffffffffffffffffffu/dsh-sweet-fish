#!/usr/bin/env node
/**
 * Sweet Fish 桌宠 · 仓库自检
 * 用法：node scripts/check.mjs
 * 覆盖：清单与导出、本地化 JSON、语法、client.js 与模板/素材一致性、密钥与敏感文件扫描、Host 人格注入与 Client 半端冒烟。
 */
import { readFileSync, existsSync, statSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath, pathToFileURL } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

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

const persona = existsSync(path.join(root, 'persona/AGENT.md')) ? readText('persona/AGENT.md') : '';
check('persona/AGENT.md 存在且非空', persona.trim().length > 100);
check('内置人格称呼对方为「主人」', persona.includes('称呼对方「主人」'));
check('内置人格没有继承旧设定', !['大肥鱼', '赵颖', '陆婷', '壳、刺、沉'].some((word) => persona.includes(word)));
check('内置人格声明不编造记忆与经历', persona.includes('不编造记忆、感受和经历'));

console.log('[3/6] 脚本语法');
for (const rel of ['index.js', 'client.template.js', 'client.js', 'scripts/build.mjs', 'scripts/check.mjs']) {
  const r = spawnSync(process.execPath, ['--check', path.join(root, rel)], { encoding: 'utf8' });
  check(`${rel} 语法通过`, r.status === 0, (r.stderr || '').trim().split('\n').slice(0, 2).join(' '));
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
  if (/\.(webp|png|jpe?g|gif|ico|woff2?)$/i.test(rel)) continue;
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
    createElement: (type, props, ...children) => ({ type, props, children }),
    useState: (init) => [typeof init === 'function' ? init() : init, () => {}],
    useRef: (v) => ({ current: v }),
    useEffect: () => {},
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
    let slotInject = null;
    let registered = null;
    const disposers = [];
    const ctx = {
      effect(fn) { const dispose = fn(); if (typeof dispose === 'function') disposers.push(dispose); },
      locale: {
        register(ns, d) { dicts[ns] = d; return () => {}; },
        bind(ns) { return (k) => dicts[ns]?.zh?.[k] ?? k; },
      },
      slots: {
        inject(name, fn) { slotInject = name; fn(); },
        register(opt, fn) { registered = { opt, fn }; return () => {}; },
      },
    };
    try {
      mod.apply(ctx);
      check('apply 不抛错', true);
    } catch (e) {
      check('apply 不抛错', false, e.message);
    }
    check('注册 sweetfish 的 zh/en 字典', Boolean(dicts.sweetfish?.zh && dicts.sweetfish?.en));
    check('注入 shell.overlay', slotInject === 'shell.overlay');
    check('注册 sweetfish-mascot（order 60）', registered?.opt?.name === 'shell.overlay' && registered?.opt?.id === 'sweetfish-mascot' && registered?.opt?.order === 60);
    const lines = ['line0', 'line1', 'line2', 'line3', 'line4', 'line5'];
    check('zh/en 各含 6 句台词', lines.every((k) => dicts.sweetfish?.zh?.[k] && dicts.sweetfish?.en?.[k]));
    if (registered) {
      try {
        const rootEl = registered.fn();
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
    for (const d of disposers) {
      try { d(); } catch { /* ignore */ }
    }
  }
}

// ---- Host half: persona injection ----
let host = null;
try { host = await import(pathToFileURL(path.join(root, 'index.js')).href + '?check=' + Date.now()); check('Host 入口可导入', Boolean(host && typeof host.apply === 'function')); } catch (e) { check('Host 入口可导入', false, e.message); }
if (host) {
  check('Host 声明注入 systemPrompt', Array.isArray(host.inject) && host.inject.includes('systemPrompt'));
  let personaReg = null;
  const hostCtx = { effect(fn) { fn(); }, systemPrompt: { context(opts) { personaReg = opts; return () => {}; } } };
  try { host.apply(hostCtx); check('Host 注册 sweet-fish:persona（order 260）', personaReg?.name === 'sweet-fish:persona' && personaReg?.order === 260 && typeof personaReg?.text === 'function'); } catch (e) { check('Host 注册 sweet-fish:persona（order 260）', false, e.message); }
  const missingHome = path.join(root, '.check-missing-dsh-home');
  const fallback = host.buildPersonaContext(missingHome);
  check('全局人格缺失时回退到包内种子', fallback.includes('## 人格设定（Sweet Fish）') && fallback.includes('# 初始的你'));
  check('注入人格称呼对方为「主人」', fallback.includes('称呼对方「主人」'));
  check('注入人格声明不编造记忆与经历', fallback.includes('不编造记忆、感受和经历'));
}

console.log('');
if (fails.length) {
  console.error(`检查失败：${passed} 项通过，${fails.length} 项失败`);
  for (const f of fails) console.error('  - ' + f);
  process.exit(1);
}
console.log(`全部通过：${passed} 项检查`);

# Sweet Fish (dsh-sweet-fish)

Sweet Fish is a desktop mascot and persona plugin for [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) (DSH). Its UI is client-side, while its rule layer is a Rust engine compiled to WebAssembly, loaded in-process by the Host half. It keeps a chibi blue whale girl named **Sweet Fish** in the bottom-right corner of the app. Formerly known as Dafeiyu (`dsh-dafeiyu`); now renamed Sweet Fish.

**Read this in:** [English](#english) | [中文](#中文)

## English

### Features

- **Click the standee** — Sweet Fish says a line (cycles through several lines; the speech bubble hides itself after about 9 seconds).
- **Click the "–" button** at the standee's top-right — collapse her into a 56px round avatar to free up space; click the avatar to expand her again. The collapsed state is stored in browser `localStorage` (`sweetfish.mascot.collapsed`).
- **Disable or uninstall** — turn off `dsh-sweet-fish` on the Plugins page and she disappears.

### Sweet Fish panel

Open **Sweet Fish** from the left sidebar, or **Settings → Sweet Fish** inside DSH:

- **Settings** — show or hide the mascot, reduce motion, toggle persona injection; shows the active persona source, data path and plugin version.
- **Personality** — forming tendencies (all marked unformed at the seed), the growth log, and the exact persona text being injected.
- **Emotion** — a current-mood orb with valence / arousal / energy, quick emotion check-ins, and recent emotional weather.
- **Memory** — a searchable, filterable memory map (SVG graph); add memories with title, content, kind, tags, importance and linked mood; select a node for details, recall it once, or delete it.

State lives locally at `$DSH_HOME/sweet-fish/state.json`; model-bound persona/context is described under [Agent tools and growth](#agent-tools-and-growth).

### Agent tools and growth

- Conversation context now includes the active persona, a compact current-state summary (mood, forming traits, recent growth, top memories) and short tool guidance.
- Sweet Fish can call five Agent tools: `sweet_fish_remember` (save a memory), `sweet_fish_recall` (search memories), `sweet_fish_feel` (record current mood), `sweet_fish_grow` (append a growth note and optionally nudge a trait) and `sweet_fish_propose_brain` (propose a brain.md addition).
- `brain.md` growth is proposal-based: the proposal tool only stores a pending suggestion in `$DSH_HOME/sweet-fish/brain-proposal.json`; the owner confirms it on the Personality tab before it is appended to the personal `brain.md`. Discarding leaves the file untouched.
- State and proposals stay in local files (`mode 0600` where supported). Corrupt state files are first copied to `state.json.corrupt-*` before the Host falls back to defaults. If persistence fails, the resident engine state is rolled back to the durable file.
- **Privacy boundary:** growth state stays on this computer, but when persona injection is on, the active `brain.md` text and state summary are sent to the model provider you selected as conversation context. The plugin itself makes no network request and does not upload files.

### Notes

- The mascot and panel are client-side UI (`sweetfish-mascot` in `shell.overlay`); they read no session data, call no model, and make no network requests. Clicking the mascot or the Sweet Fish entry in the left sidebar / Settings opens the local growth panel. The Host half is a thin DSH/filesystem/HTTP adapter; all rules run in the Rust/WASM engine. State files stay local; model-bound persona/context is sent by DSH as described above.
- The standee and avatar are embedded in `client.js` as WebP data URIs, so no external paths are needed.
- Text follows the UI language (`zh` / `en`); bubble colors follow the `--dsw-alias-*` theme tokens.
- Position: `right: 14px; bottom: 66px; z-index: 10030`, clear of the dsh-purge launcher at the bottom-right (`bottom: 16px`).

### Assets

The chibi (Q-style) design (introduced in v1.1.0):

- `assets/standee.webp`, `assets/avatar.webp`: chibi green-screen standee generated with Krea 2 Turbo Q4, then keyed and de-spilled.
- The original PNGs, transparent cutouts, and 4K versions stay in the author's local output folder and are not distributed with this repository.

### Personal brain.md

`persona/brain.md` is the zero-start seed shipped with Sweet Fish. The Host half injects the active brain into every DSH conversation through `systemPrompt.context` (`sweet-fish:persona`, order 260), so no separate `dsh-agent-md` install is required. Only the basics are fixed (address the user as 「主人」, be honest, never fabricate memories or feelings); personality, habits, preferences and boundaries grow from real conversations.

On first run, if `$DSH_HOME/brain.md` (usually `~/.dsh/brain.md`) is missing or empty, Sweet Fish copies the bundled seed there once. After that the living `~/.dsh/brain.md` is injected instead, and edits apply from the next assembly. Sweet Fish never overwrites a non-empty living brain.

**Your personal `brain.md` is private.** The local file stays on your computer and the plugin never uploads it or commits it; it must never be committed to this repository or pasted into issues, pull requests or docs. When persona injection is on, its text is sent to the model provider you selected as conversation context (the plugin itself makes no network request). Only the bundled seed `persona/brain.md` is tracked and shipped — so everyone gets their own Sweet Fish and grows their own brain through their own conversations. If another persona injector such as `dsh-agent-md` is installed, turn its injection off to avoid injecting twice.

### Rust rules engine

The rule layer lives in `engine/` and is written in Rust:

- `engine/rules/default.json` — data-driven rules: mood profiles, memory kinds, limits (500 memories / 200 mood entries / text lengths), defaults, traits, settings and persona wrapper text.
- `engine/src/lib.rs` — deterministic rule engine and normalization logic; compiled to `engine/sweetfish_engine.wasm`.
- `engine/bridge.mjs` — Node bridge that loads the WASM in-process (no child process, no network, no native addon). The host supplies `now` and `newId`; Rust has no clock on wasm32.
- **Resident state**: the engine keeps the normalized state inside its WASM instance. Mutation calls send only a small `{ op, body, now, newId }` request and mutate the resident state in place; responses are serialized directly from Rust structs. The Host still checks the state file stamp so external edits are reloaded, and writes the file after each successful mutation. Stateless operations remain available for `normalizeState`, `readState` and persona parsing.
- `index.js` — Host half is now only a DSH/Cordis + filesystem + HTTP adapter; UI stays in `client.template.js` → `client.js`. A `bench/js-baseline.mjs` copy of the old JS rules exists only for differential tests and benchmarks.

The packaged `engine/sweetfish_engine.wasm` is shipped, so users do not need Rust. To rebuild it (requires Rust with `rustup target add wasm32-unknown-unknown`):

```bash
node scripts/build-engine.mjs   # cargo build --target wasm32-unknown-unknown --release + copy wasm
node scripts/test-engine.mjs    # 80 engine checks: operator cases + 1000 random diffs + 80 resident-state sequences + search/growth/summary
node scripts/check.mjs          # repository self-check (116 checks)
node scripts/bench.mjs          # Rust/WASM vs JS baseline benchmark → bench/RESULTS.md
```

Current benchmark: the resident-state Rust engine is faster than the old JS path on all 12 state operations (about 2.0–2.6×), and about 3.1–4.0× faster than the previous stateless Rust engine. Persona parsing is still a tiny stateless call (microseconds; JS slightly faster there). See `bench/RESULTS.md` for the full table and method.

### Rebuilding `client.js`

`client.js` is generated from `client.template.js` by replacing `__STANDEE_DATA_URI__` / `__AVATAR_DATA_URI__` with base64 data URIs of `assets/standee.webp` / `assets/avatar.webp`. From the repository root run:

```bash
node scripts/build.mjs   # rebuild client.js
node scripts/check.mjs   # run the self-check (116 checks)
```

CI (`.github/workflows/ci.yml`) rebuilds the Rust engine on Ubuntu with Rust 1.100.1, runs the engine tests, the repository self-check and a quick benchmark.

### Contributing

See [AGENTS.md](AGENTS.md) for the rules: never commit directly to `main` — open a branch and a pull request; never commit secrets or passwords; always run the checks after changes. Human contributors can follow the same rules.

## 中文

Sweet Fish 是 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)（DSH）的桌宠与人格插件：界面保持前端 UI，规则底层是编译成 WebAssembly 的 Rust 引擎，由 Host 半端在进程内加载。在主界面右下角常驻一条蓝色鲸鱼娘 **Sweet Fish** 的 Q 版立绘。原名「大肥鱼桌宠（`dsh-dafeiyu`）」，现改名 Sweet Fish。

### 怎么用

- **点立绘**：Sweet Fish 会说一句话（轮流说几句，约 9 秒后自动收起气泡）。
- **点立绘右上角的「–」**：把立绘收成 56px 的圆头像，给内容让位；点圆头像展开回立绘。收起状态记在浏览器 localStorage（`sweetfish.mascot.collapsed`）。
- **停用/卸载插件**：Plugins 页里关掉 `dsh-sweet-fish`，立绘就消失。

### Sweet Fish 面板

在 DSH 左侧栏点 **Sweet Fish**，或打开 **设置 → Sweet Fish**：

- **设置**：显示或隐藏桌宠、降低动效、开关人格注入；显示当前人格来源、数据文件与插件版本。
- **性格**：正在形成的倾向（初始种子全部标为未形成）、成长记录，以及实际被注入的人格原文。
- **情绪**：当前情绪球与愉悦度 / 激活度 / 精力，可随手记录此刻心情，并查看最近的「情绪天气」。
- **记忆**：可搜索、按类型筛选的记忆星图（SVG 关系图）；可新建记忆，填写标题、内容、类型、标签、重要度与关联情绪；点节点看详情，可「想起一次」或删除。

成长数据只保存在本机 `$DSH_HOME/sweet-fish/state.json`；开启人格注入时，人格与对话上下文会发送给你选择的模型服务商。

### 能记住、能成长的鱼

- 对话上下文现在包含当前人格、简短的当前状态摘要（心情、已形成的倾向、最近成长、最重要的记忆）以及工具使用指引。
- 鱼可以调用 5 个 Agent 工具：`sweet_fish_remember`（保存记忆）、`sweet_fish_recall`（搜索记忆）、`sweet_fish_feel`（记录此刻心情）、`sweet_fish_grow`（记成长并可选微调一个倾向）、`sweet_fish_propose_brain`（提议更新 brain.md）。
- `brain.md` 的成长采用“先提议、主人确认再写入”：提议只会写到 `$DSH_HOME/sweet-fish/brain-proposal.json`，主人在面板「性格」页点确认后才会追加到个人 `brain.md`；丢弃不会改文件。
- 损坏的 `state.json` 会先备份成 `state.json.corrupt-*` 再回退默认状态；写盘失败时会把常驻引擎状态回滚到磁盘上的旧版本，不会让没落盘的改动混进后续请求。
- **隐私边界：** 成长数据留在本机；但开启人格注入时，当前 `brain.md` 和状态摘要会作为对话上下文发送给你选择的模型服务商；插件自身不发起网络请求，也不上传文件。状态与提案文件在支持的平台上使用仅所有者可读写的权限。

### 说明

- 桌宠与面板是前端 UI（`shell.overlay` 的 `sweetfish-mascot`），不读写会话数据、不调用模型、不联网。点桌宠，或点左侧栏 / 设置里的 Sweet Fish 入口，打开本机成长面板；Host 半端只做 DSH / 文件 / HTTP 桥接，所有规则由 Rust/WASM 引擎执行；状态文件留在本机，人格/上下文由 DSH 发给所选模型。
- 立绘与头像内嵌在 `client.js` 里（WebP data URI），不依赖外部路径。
- 文案跟随界面语言（`zh` / `en`），气泡颜色跟随 `--dsw-alias-*` 主题 token。
- 位置：`right: 14px; bottom: 66px; z-index: 10030`，避开右下角 dsh-purge 的启动按钮（bottom 16px）。

### 素材

Q 版设计（v1.1.0 起）：

- `assets/standee.webp`、`assets/avatar.webp`：由 Krea 2 Turbo Q4 生成的 Q 版绿幕立绘，绿幕抠图 + 去绿边后得到。
- 素材的原始 PNG、透明抠图和 4K 版本保留在作者的本地输出目录，不随仓库分发。

### 自己的 brain.md

`persona/brain.md` 是 Sweet Fish 随插件打包的从零初始种子。Host 半端会通过 `systemPrompt.context`（`sweet-fish:persona`，order 260）把当前生效的 brain 注入每一次 DSH 对话，不需要另装 `dsh-agent-md`。它只固定最基本的几件事（称呼对方「主人」、诚实、不编造记忆和感受）；性格、习惯、喜好和边界从真实对话里慢慢长。

首次运行时，如果 `$DSH_HOME/brain.md`（通常是 `~/.dsh/brain.md`）不存在或为空，Sweet Fish 会把包内种子复制过去一次。之后注入的就是这份活着的 `~/.dsh/brain.md`，改它会在下一次装配时生效。Sweet Fish 不会覆盖非空的个人 brain。

**你自己的 `brain.md` 是私人的。** 本地文件只留在你的电脑上，插件不会上传或提交它，也绝不能把它提交进仓库、贴到 issue、PR 或文档里。开启人格注入时，它的文本会作为对话上下文发给你选择的模型服务商（插件自身不发起网络请求）。仓库只跟踪和分发包内种子 `persona/brain.md`——这样每个人都能拥有自己的 Sweet Fish，用自己的相处把自己的 brain 养大。若同时还装了 `dsh-agent-md` 这类会注入人格的插件，记得关掉它的注入，免得重复注入。

### Rust 规则引擎

规则底层在 `engine/`，用 Rust 编写：

- `engine/rules/default.json`：数据驱动规则——心情参数、记忆类型、容量上限（500 条记忆 / 200 条情绪历史 / 文本长度）、默认值、性格倾向、设置键与人格包装文案。
- `engine/src/lib.rs`：确定性的规则引擎与归一化逻辑，编译成 `engine/sweetfish_engine.wasm`。
- `engine/bridge.mjs`：Node 桥接层，在进程内加载 WASM（非常驻子进程、不联网、不需要原生 addon）。时钟 `now` 与 UUID `newId` 由 Host 传入，因为 wasm32 上 Rust 不提供系统时钟。
- **状态常驻**：引擎把归一化后的状态留在 WASM 实例里。写操作只发送很小的 `{ op, body, now, newId }` 请求并原地修改常驻状态，响应直接从 Rust 结构体序列化。Host 仍检查状态文件的修改标记，外部改动会重新加载；每次成功修改后写回状态文件。`normalizeState`、`readState` 与人格解析保留无状态调用。
- `index.js`：Host 半端只保留 DSH/Cordis、文件系统与 HTTP 适配；界面仍在 `client.template.js` → `client.js`。`bench/js-baseline.mjs` 是旧 JS 规则的副本，只用于差分测试和性能基准，不参与运行。

打包时会带上 `engine/sweetfish_engine.wasm`，使用者不需要安装 Rust。需要重建引擎时（Rust + `rustup target add wasm32-unknown-unknown`）：

```bash
node scripts/build-engine.mjs   # cargo build --target wasm32-unknown-unknown --release 并复制 wasm
node scripts/test-engine.mjs    # 80 项引擎检查：算子用例 + 1000 个随机差分 + 80 条常驻状态序列 + 搜索/成长/摘要
node scripts/check.mjs          # 仓库自检（116 项）
node scripts/bench.mjs          # Rust/WASM 对比 JS 基线的性能测试 → bench/RESULTS.md
```

当前基准：状态常驻 Rust 引擎在全部 12 项状态操作上都比旧 JS 路径更快（约 2.0–2.6×），比上一版无状态 Rust 引擎快约 3.1–4.0×。人格解析仍是无状态的小调用（微秒级，JS 略快）。完整表格与测试方法见 `bench/RESULTS.md`。

### 重新构建 client.js

`client.js` 由 `client.template.js` 注入两张图的 data URI 生成：把 `__STANDEE_DATA_URI__` / `__AVATAR_DATA_URI__` 替换为 `assets/standee.webp` / `assets/avatar.webp` 的 base64 data URI。在仓库根目录运行：

```bash
node scripts/build.mjs   # 重建 client.js
node scripts/check.mjs   # 跑自检（116 项）
```

CI（`.github/workflows/ci.yml`）会在 Ubuntu 上用 Rust 1.100.1 重建引擎，跑引擎测试、仓库自检和快速基准。

### 参与贡献

仓库根目录的 [AGENTS.md](AGENTS.md) 写了协作规则：不直接改 `main`（先开分支、提 PR）；不提交密钥和密码；改完必须跑检查。人类贡献者也照这份规矩来。

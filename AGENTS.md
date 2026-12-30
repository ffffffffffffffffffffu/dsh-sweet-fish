# AGENTS.md — Sweet Fish Mascot (dsh-sweet-fish)

Working agreement for AI assistants and human contributors taking over this repository.

## What this project is

A plugin for DeepSeek Harness (DSH): a chibi blue whale girl named Sweet Fish stays in the bottom-right corner of the app, with a left-sidebar Sweet Fish entry and a panel (also reachable via Settings → Sweet Fish) showing settings, personality, emotion and a memory map. Clicking the standee cycles through a line of dialogue (the bubble hides itself after about 9 seconds); the "–" button at the top-right collapses her into a 56px round avatar, and clicking the avatar expands her again. The collapsed state lives in browser `localStorage` under `sweetfish.mascot.collapsed`.

- Registers `sweetfish-mascot` under `shell.overlay`, a `sweetfish` page under `settings.section`, a `dsh-sweet-fish` main panel, and a `dsh-sweet-fish` row under `sidebar.panellist`. The UI reads no session data, calls no model, and makes no network requests.
- The rule layer is a **Rust engine compiled to WebAssembly** (`engine/src/lib.rs`, `engine/rules/default.json` → `engine/sweetfish_engine.wasm`), loaded in-process by `engine/bridge.mjs`. It owns defaults, normalization, settings, mood check-ins, memory CRUD/limits and persona parsing/wrapping. The host supplies `now`/`newId` because wasm32 has no system clock or random source.
- **Resident state:** the normalized state lives inside the WASM engine between calls (`state_load`, `state_get`, `state_*` mutation ops). Runtime mutations send only `{ op, body, now, newId }`, mutate in place, and serialize straight from Rust structs; stateless ops remain for `normalizeState`, `readState` and persona parsing. The Host writes the state file after successful mutations and checks its nanosecond mtime + size stamp so external edits are reloaded through `state_load`. If persistence fails, the Host reloads the resident state from disk so unpersisted mutations cannot leak into the next request.
- **Closed loop:** conversation context = persona text + a compact state summary (`context_summary`: mood, confidence-gated traits, recent growth, ranked top memories, recent emotion trend, identity/companionship boundary guidance) + tool guidance. Five Agent tools are registered through `ctx.tools`: `sweet_fish_remember`, `sweet_fish_recall` (Rust `state_recall_memories`; natural-query preprocessing from rules: punctuation split, stopwords, time boundaries, generic-word handling, character-bigram fuzzy fallback, BM25-style IDF + field weights + importance + recall reinforcement + 30-day recency half-life; marks returned memories recalled), `sweet_fish_feel`, `sweet_fish_grow` (Rust `state_record_growth`, appends growth history, validates all optional `memoryIds` against real memories and keeps up to 20 unique sources, optionally nudges one trait) and `sweet_fish_propose_brain`. Host API also exposes `POST /memories/update` (Rust `state_update_memory`, edits content fields while preserving id/createdAt/recall metadata) and `GET /export` (state-only local JSON backup, no persona text or meta). Deleting a memory (`state_delete_memory`) also prunes its id from growth `sourceMemoryIds` (dropping the key when empty). Brain growth is proposal-only: proposals go to `$DSH_HOME/sweet-fish/brain-proposal.json`; the owner approves in the Personality tab before the text is appended to personal `brain.md` (approval endpoint `/brain/proposal/approve`); discard leaves `brain.md` untouched.
- **Layered Host:** the Host is split by one-way dependencies: `lib/locations.mjs` + `lib/atomic-file.mjs` (OS/filesystem primitives) → `lib/state-store.mjs` + `lib/persona.mjs` (persistence services with the engine injected) → `lib/conversation.mjs` + `lib/meta.mjs` + `lib/tools.mjs` (application services, effects injected) → `lib/http-api.mjs` (transport adapter) → `lib/app.mjs` (sole composition root). `index.js` is only the DSH wiring entry and imports nothing but `lib/app.mjs`; lower layers must never import upward or touch Node/WASM directly (enforced by `scripts/check.mjs`). All rendering (mascot + panel) lives in the browser half `client.template.js` → `client.js`. The UI gets mood/memory-kind IDs from `meta.rules` (engine rules); colors and translations remain UI-only.
- The supported DSH range is declared in `package.json` under `engines.dsh` (currently `^0.4.0-rc.1`).
- Every user gets their own Sweet Fish. The package ships only the zero-start seed `persona/brain.md`. On first run, if `$DSH_HOME/brain.md` (usually `~/.dsh/brain.md`) is missing or empty, the host half copies the bundled seed there once; from then on that living personal brain is injected through `systemPrompt.context` (`sweet-fish:persona`, order 260). Never overwrite a non-empty personal brain. Only the basics are fixed (call the user 「主人」, be honest, never fabricate memories or feelings); personality grows from real conversation. The bundled seed contains no old persona, backstory or memories.
- **A personal `brain.md` is private and must never be uploaded.** Never commit, push, upload, attach, or paste the contents of a user's `~/.dsh/brain.md` (or any personal copy) into the repository, issues, pull requests, docs, logs, screenshots, or chat output. Only the bundled seed `persona/brain.md` belongs in git. The root `.gitignore` ignores `brain.md` outside `persona/brain.md` as a safety net. When persona injection is on, DSH sends the active brain/state summary to the user's selected model provider as conversation context — document this boundary accurately, but the plugin itself must never make network requests or upload files.

## Layout

| Path | Purpose |
| --- | --- |
| `index.js` | Thin DSH/Cordis wiring entry: seeds the personal `brain.md`, injects persona + state-summary context, registers the five Agent tools, serves `/api/sweet-fish` via `lib/app.mjs` |
| `lib/` | Layered Host implementation: `locations`/`atomic-file` → `state-store`/`persona` → `conversation`/`meta`/`tools` → `http-api` → `app` composition root |
| `engine/src/lib.rs`, `engine/Cargo.toml`, `engine/rules/default.json` | Rust rule engine source and embedded rule table |
| `engine/sweetfish_engine.wasm`, `engine/bridge.mjs` | Built WASM artifact shipped with the plugin and the Node in-process bridge |
| `bench/js-baseline.mjs`, `scripts/test-engine.mjs`, `scripts/bench.mjs`, `bench/RESULTS.md` | Original-JS reference for differential/fuzz tests and performance benchmark; results report |
| `client.template.js` | Browser-half source template (mascot + left-sidebar entry + main panel + settings page) with two image placeholders |
| `client.js` | Build output: template plus embedded image data URIs; this is what the plugin loads |
| `assets/standee.webp`, `assets/avatar.webp` | Standee and avatar artwork |
| `persona/brain.md` | Bundled zero-start seed (Chinese), the only brain file that may be committed or shipped; copied once to a missing/empty `$DSH_HOME/brain.md` so every user grows their own |
| `.gitignore` | Keeps personal `brain.md` files out of git; only `persona/brain.md` is allowed |
| `locale/zh.json`, `locale/en.json` | Plugin-page title and description |
| `cordis.patch.yml` | Bundle patch: inserts the `sweetfish-mascot` entry |
| `icon.svg` | Plugin icon |
| `scripts/build.mjs` | Rebuilds `client.js` from the template and assets |
| `scripts/build-engine.mjs` | Rebuilds `engine/sweetfish_engine.wasm` from `engine/` (needs Rust + wasm32-unknown-unknown) |
| `scripts/check.mjs` | Repository self-check |
| `.github/workflows/ci.yml` | GitHub Actions: Rust 1.100.1 rebuild, engine tests, repository self-check, quick benchmark |

## Hard rules (on every change)

1. **Never commit directly to `main`.** Create a branch first: `git switch -c feat/<short-description>` (use `fix/` for fixes, `docs/` for docs). Commit on the branch and merge via Pull Request. Do not `git push` or commit directly to `main`.
2. **Never commit secrets, passwords, or credentials.** No tokens, passwords, cookies, private keys, `.env`, `.npmrc`, `.netrc`, or certificates; no local paths containing credentials. The mascot/panel are client-side UI and the Host adapter only reads/writes local files; neither needs credentials. If a request starts asking for secrets, stop and double-check that we are solving the right problem. Images live only as the WebP files in `assets/` or as embedded data URIs.
3. **Always run the checks after changes.** After any change (code, assets, copy, manifest), run:

   ```bash
   node scripts/check.mjs
   ```

   Only all `[PASS]` means done; fix any `[FAIL]` before committing. Use the same command as the pre-commit check.

## How to make changes

### Behavior or copy

- Edit `client.template.js`, **never edit `client.js` by hand**. After editing the template, run `node scripts/build.mjs` to regenerate `client.js`, and commit both files together.
- New copy must be added in both Chinese and English: the `zh` / `en` dictionaries in the template, and when relevant the `meta` fields in `locale/*.json`.
- Rule constants (moods, kinds, limits, defaults, persona wrapper copy) live in `engine/rules/default.json`, not duplicated in JS. `lib/app.mjs` passes the WASM engine's rule metadata into the layered services at startup.
- Keep the module id `dsh-sweet-fish`, the slot `shell.overlay`, the entry id `sweetfish-mascot`, and `order: 60` unchanged unless the task explicitly targets the public interface.
- Keep the mascot/panel client-side: no session reads, no model calls, no network requests. The template currently `require`s only `react`; do not add runtime dependencies. The Host engine is local only (WASM in-process, no network).
- Animations must respect `prefers-reduced-motion`; prefer `var(--dsw-alias-*)` theme tokens with fallback values for colors.

### Changing rules or the Rust engine

- Edit `engine/rules/default.json` for data/limits/defaults/persona copy, or `engine/src/lib.rs` for rule logic.
- Rebuild with `node scripts/build-engine.mjs` (needs Rust and `rustup target add wasm32-unknown-unknown`); commit the regenerated `engine/sweetfish_engine.wasm` together with the source and `engine/Cargo.lock`.
- Keep `bench/js-baseline.mjs` semantically equal to the old rule behavior when changing shared semantics, so `node scripts/test-engine.mjs` can catch parity bugs. If a deliberate behavior change is made, update the baseline/tests in the same change and explain it in the PR.
- Run `node scripts/test-engine.mjs` (103 engine checks: operator cases + 1000 deterministic differential fuzz cases + 80 resident-state random sequences + memory search/edit/delete/growth/summary rules + natural-language query cases), `node scripts/check.mjs` (154 checks, including module-layer import rules, WASM load/version, resident-state ops, host API, Agent tools, memory edit/export, brain proposal approval/discard, external state-file reload, write-failure rollback, corrupt-state backup and UI smoke), `node scripts/score.mjs` (29-case local memory score including 11 natural-language questions + 8 persona checks + 5 behavior checks → `bench/SCORES.md`; not an official leaderboard), and `node scripts/stress.mjs` (synthetic 100–10,000 memory scaling probe → `bench/STRESS.md`; N>500 is headroom only). Run `node scripts/bench.mjs` when changing engine internals and update `bench/RESULTS.md` if performance changed.
- Keep resident-state error handling non-mutating: `state_*` errors must leave the cached state unchanged and must not make the Host write a file. Also preserve stateless-op parity with `bench/js-baseline.mjs`.
- Never edit `engine/sweetfish_engine.wasm` by hand; rebuild it from `engine/`.

### Rebuilding `client.js`

`client.js` is `client.template.js` with the `__STANDEE_DATA_URI__` / `__AVATAR_DATA_URI__` placeholders replaced by base64 data URIs (`data:image/webp;base64,...`) of `assets/standee.webp` / `assets/avatar.webp`. Run:

```bash
node scripts/build.mjs
```

### What the self-check covers

`node scripts/check.mjs` checks: manifest and exported files, `locale/*.json`, script syntax, module-layer import allowlists (no lower→upper imports; `index.js` imports only `lib/app.mjs`), the Rust/WASM engine artifact and its `engine_info`/version/rules/default normalization/stateful ops, `client.js` matching a rebuild from template and assets, secret and sensitive-file scanning, Host persona+state-summary injection, five registered Agent tools (including recall reinforcement and grounded growth via `memoryIds`), the local state API (settings / emotion check-in / memory create, edit, recall, delete, state-only export, persistence, external state-file reload, engine meta, rule lists, brain proposal approve/discard), write-failure rollback, corrupt-state backup, and a browser-half smoke test (module load, dictionary and slot registration, mascot render, settings-section registration).

`node scripts/test-engine.mjs` runs the engine against `bench/js-baseline.mjs`: deterministic operator cases, 1000 seeded fuzz cases covering malformed states/limits/persona parsing/invalid inputs/memory operations, 80 resident-state random sequences (including checks that failed ops leave the cache unchanged), plus memory search/edit/delete/reinforcement/grounded-growth/state-summary rules and natural-language query cases (punctuation/question words, time semantics, generic-word suppression, fuzzy bigram fallback, natural abstention). `node scripts/score.mjs` writes the local 29-case memory score and persona/behavior diagnostics to `bench/SCORES.md` (legacy v1.5.0 vs current ranking; it is a local suite, not official LongMemEval/PersonaGym results). `node scripts/stress.mjs` measures synthetic 100–10,000 memory states and writes `bench/STRESS.md`. `node scripts/bench.mjs` writes the Rust/WASM vs JS latency comparison to `bench/RESULTS.md` (current result: the resident-state Rust engine is faster than the old JS path on all 12 state operations, about 2.0–2.6×, and about 3.1–4.0× faster than the previous stateless Rust engine; persona parsing remains a tiny stateless call where JS is slightly faster — see the report). CI (`.github/workflows/ci.yml`) rebuilds the engine with Rust 1.100.1 and runs all of these plus a quick benchmark on every PR and push to `main`.

### Manual verification (when practical before merge)

1. Load this repository (package `dsh-sweet-fish`) into a DSH Desktop or Web profile via a `link:` dependency.
2. Refresh the page: the chibi standee appears in the bottom-right corner without covering the dsh-purge launcher.
3. Click the standee: the speech bubble cycles through lines and hides itself after about 9 seconds.
4. Click the "–" button: she collapses into a 56px round avatar, stays collapsed after a refresh, and expands when the avatar is clicked.
5. Disable `dsh-sweet-fish` on the Plugins page: the standee disappears.
6. Switch the UI to English: bubble text and tooltips use the English copy.
7. Click **Sweet Fish** in the left sidebar (or open **Settings → Sweet Fish**): check the Settings / Personality / Emotion / Memory tabs. Toggle a setting, record a mood, add a memory with tags, select its graph node, recall it once, then delete it.
8. On a fresh profile with no personal brain, loading the plugin creates `$DSH_HOME/brain.md` from the bundled seed; an existing non-empty personal `brain.md` is left untouched.

## Commit messages

Keep them short and in English, describing what changed, e.g. `feat: add a click dialogue line`, `fix: collapsed state lost after refresh`.

## Do not

- Flip `private` in `package.json` to `false` or publish to npm (unless explicitly decided otherwise).
- Depend on absolute local paths at runtime; assets must ship with the repository.
- Hotlink images to third-party hosts; keep embedding them as data URIs.
- Overwrite a non-empty user's `$DSH_HOME/brain.md`; the seed is copied only when the personal file is missing or empty.
- Commit, upload, or publish any personal `brain.md`. Only the bundled seed `persona/brain.md` is tracked and distributed.
- Load another persona injector alongside Sweet Fish; it would inject the persona twice. Disable the other injector.
- Put inherited persona traits, backstory or invented memories into `persona/brain.md`; it is meant to start empty and grow from real conversation.

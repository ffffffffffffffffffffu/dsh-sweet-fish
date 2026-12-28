# AGENTS.md — Sweet Fish 桌宠（dsh-sweet-fish）

给接手这个仓库的 AI 助手和人类贡献者看的工作约定。

## 项目是什么

DeepSeek Harness（DSH）的一个纯前端装饰插件：在主界面右下角常驻蓝色鲸鱼娘「Sweet Fish」的 Q 版立绘。点立绘会轮换说一句台词（约 9 秒后自动收起气泡）；点右上角「–」收成 56px 圆头像，再点展开（状态存在浏览器 `localStorage` 的 `sweetfish.mascot.collapsed`）。

- 只注册 `shell.overlay` 下的 `sweetfish-mascot`，不读写会话数据，不调用模型，不联网。
- Host 半端 `index.js` 是空的 `apply()`，渲染全在浏览器半端 `client.js`。
- DSH 兼容范围由 `package.json` 的 `engines.dsh` 声明（当前 `^0.4.0-rc.1`）。

## 目录

| 路径 | 作用 |
|---|---|
| `index.js` | Host 半端入口（空实现） |
| `client.template.js` | 浏览器半端源码模板，含两个图片占位符 |
| `client.js` | 构建产物：模板 + 内嵌图片 data URI，插件实际加载它 |
| `assets/standee.webp`、`assets/avatar.webp` | 立绘与圆头像素材 |
| `locale/zh.json`、`locale/en.json` | 插件页的标题与描述 |
| `cordis.patch.yml` | bundle 声明：插入 `sweetfish-mascot` 条目 |
| `icon.svg` | 插件图标 |
| `scripts/build.mjs` | 从模板与素材重新生成 `client.js` |
| `scripts/check.mjs` | 仓库自检脚本 |

## 硬性规则（每次改动都要遵守）

1. **不直接改 `main`。** 先切分支：`git switch -c feat/<简短描述>`（修问题用 `fix/`，文档用 `docs/`）。改完在分支上提交，通过 Pull Request 合并到 `main`。不要对 `main` 直接 `git push` 或直接提交。
2. **不提交任何密钥、密码或凭据。** 不要提交令牌、密码、cookie、私钥、`.env`、`.npmrc`、`.netrc`、证书，也不要提交带凭据的本机路径。这个插件是纯前端装饰，任何情况下都不需要凭据；若需求开始要求配置密钥，先停下来确认是不是走错方向。图片只以 `assets/` 里的 WebP 或内嵌 data URI 形式存在。
3. **改完必须跑检查。** 每次改动（代码、素材、文案、清单）后运行：

   ```bash
   node scripts/check.mjs
   ```

   全部 `[PASS]` 才算完成；有 `[FAIL]` 先修再提交。提交前检查也用同一条命令。

## 怎么改

### 改行为或文案

- 源码在 `client.template.js`，**不要直接手改 `client.js`**。改完模板后运行 `node scripts/build.mjs` 重新生成 `client.js`，两个文件一起提交。
- 新文案须同时补中文和英文：模板里的 `zh` / `en` 字典，以及需要时 `locale/*.json` 的 `meta`。
- 保持模块 id `dsh-sweet-fish`、slot `shell.overlay`、条目 id `sweetfish-mascot` 和 `order: 60` 不变，除非任务明确就是要改对外接口。
- 只做纯前端装饰：不读会话、不调模型、不发网络请求。目前模板只 `require('react')`，不要引入新的运行时依赖。
- 动画要有 `prefers-reduced-motion` 兜底；颜色优先用 `var(--dsw-alias-*)` 主题变量并带兜底值。

### 重新构建 `client.js`

`client.js` = `client.template.js` 里的 `__STANDEE_DATA_URI__` / `__AVATAR_DATA_URI__` 两个占位符，分别替换成 `assets/standee.webp` / `assets/avatar.webp` 的 base64 data URI（`data:image/webp;base64,...`）。直接跑：

```bash
node scripts/build.mjs
```

### 自检覆盖什么

`node scripts/check.mjs` 依次检查：清单与导出文件、`locale/*.json`、脚本语法、`client.js` 与模板/素材重建一致、密钥与敏感文件扫描、客户端半端冒烟（加载模块、注册字典与 slot、渲染返回元素树）。

### 手工验证（合入前尽量做）

1. 在 DSH 桌面端或 Web 的 profile 里以 `link:` 方式加载本仓库（包名 `dsh-sweet-fish`）。
2. 刷新页面：右下角出现 Q 版立绘，不遮挡 dsh-purge 的启动按钮。
3. 点立绘：气泡轮换台词，约 9 秒后自动消失。
4. 点右上角「–」：收成 56px 圆头像；刷新后仍保持收起；点圆头像恢复立绘。
5. 在插件页停用 `dsh-sweet-fish`：立绘消失。
6. 切英文界面：气泡和提示用英文文案。

## 提交信息

用简短的中文或英文说明改了什么，例如：`feat: 增加点击台词`、`fix: 收起状态刷新后丢失`。

## 不要做的事

- 不要把 `package.json` 的 `private` 改成 `false` 或发布到 npm（除非另有明确决定）。
- 不要把本机绝对路径当作运行时依赖；素材必须随仓库走。
- 不要把图片外链到第三方图床；继续内嵌 data URI。

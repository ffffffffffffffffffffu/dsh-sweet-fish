# Sweet Fish 桌宠（dsh-sweet-fish）

DeepSeek Harness（DSH）的纯前端装饰插件：在主界面右下角常驻一条蓝色鲸鱼娘 **Sweet Fish** 的 Q 版立绘。原名「大肥鱼桌宠（dsh-dafeiyu）」，现改名 Sweet Fish。

## 怎么用

- **点立绘**：Sweet Fish 会说一句话（轮流说几句，约 9 秒后自动收起气泡）。
- **点立绘右上角的「–」**：把立绘收成 56px 的圆头像，给内容让位；点圆头像展开回立绘。收起状态记在浏览器 localStorage（`sweetfish.mascot.collapsed`）。
- **停用/卸载插件**：Plugins 页里关掉 `dsh-sweet-fish`，立绘就消失。

## 说明

- 纯前端装饰：只注册 `shell.overlay` 的 `sweetfish-mascot`，不读写会话数据，不调用模型，不联网。
- 立绘与头像内嵌在 `client.js` 里（WebP data URI），不依赖外部路径。
- 文案跟随界面语言（`zh` / `en`），气泡颜色跟随 `--dsw-alias-*` 主题 token。
- 位置：`right: 14px; bottom: 66px; z-index: 10030`，避开右下角 dsh-purge 的启动按钮（bottom 16px）。

## 素材

当前为 Q 版（v1.1.0）：

- `assets/standee.webp`、`assets/avatar.webp`：由 Krea 2 Turbo Q4 生成的 Q 版绿幕立绘，绿幕抠图 + 去绿边后得到。
- 素材的原始 PNG、透明抠图和 4K 版本保留在作者的本地输出目录，不随仓库分发。

## 重新构建 client.js

`client.js` 由 `client.template.js` 注入两张图的 data URI 生成：把 `__STANDEE_DATA_URI__` / `__AVATAR_DATA_URI__` 替换为 `assets/standee.webp` / `assets/avatar.webp` 的 base64 data URI。在仓库根目录运行 `node scripts/build.mjs` 即可重建；改完运行 `node scripts/check.mjs` 自检。

## 工作约定

仓库根目录的 [AGENTS.md](AGENTS.md) 写了协作规则：不直接改 `main`、不提交密钥和密码、改完必须跑检查。

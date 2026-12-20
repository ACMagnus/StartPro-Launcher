# SPL 迭代日志

## 2026-12-20 22:02（第一轮 · 整点任务）
- 基线：1.5.0（commit 18ae1fe）
- 改动：更新检查抗抖动
  - `core/updater.js` 的 `check` 增加重试（默认 3 轮，指数退避）与兜底：GitHub Pages 偶发 503、超时、坏 JSON 时不再一次失败就报错。
  - 默认清单新增 `https://raw.githubusercontent.com/ACMagnus/StartPro-Launcher/main/update.json` 回退源；自定义清单地址不会被注入默认回退源。
  - 新增 `scripts/updater-test.js`（`npm run test:updater`），11 项离线测试覆盖正常清单、版本比较、503 重试、持续 503、超时重试、主源失败切换备用源、缺版本号、坏 JSON、默认回退源配置。
  - 版本升至 1.5.1，同步更新器 UA、README（版本数量修正 925→936、自动更新说明）、`StartPro-Web.html`、下载站 `index.html`、`update.json`、`SHA256SUMS.txt`。
- 验证：
  - 全量 JS `node --check` 通过。
  - `node scripts/updater-test.js` 11/11 通过。
  - `node scripts/diagnostics-test.js` 通过（完整版本 100 分、缺库 80 分）。
  - `node scripts/ui-smoke.js` 22 步通过，无 JS 异常。
  - 线上 `update.json` 检查：1.5.0 客户端得到 1.5.1、`hasUpdate=true`、SHA-256 `59524863cfa5…`；raw 回退清单同为 1.5.1。
  - 发布包与源码包 `unzip -tq` 无错误；包内 `package.json` 为 1.5.1 且包含回退代码；gh-proxy 镜像 HEAD 200、长度 115001948。
- 发布：是。commit `3613747` 已推送；GitHub Release `v1.5.1`：https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.1 ；下载站已生效：https://acmagnus.github.io/StartPro-Launcher/ 。
  - `StartPro-Launcher-1.5.1.zip` SHA-256：59524863cfa5c5c0e15c0f0e10fb5c12d33ab2366ced06544d56b18bc7e78981
  - `StartPro-Launcher-1.5.1-source.zip` SHA-256：d38aac42349c4c8f3acdee72c2e4e4b41c36787dbed280abfa43105bbbf1ec75
- 遗留/边界：Windows 专属的替换文件自更新流程未在真实 Windows 上实机执行；云端到 GitHub Pages 仍偶发网络抖动，现在检查更新会自动重试并走 raw 回退，下载更新包已有重试与 gh-proxy 备用。

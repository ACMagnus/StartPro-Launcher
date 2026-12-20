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

## 2026-12-20 22:36（第二轮 · 半点任务）
- 基线：1.5.1（commit 2f26f9d）
- 改动：单连接下载 15 秒无数据看门狗
  - `core/net.js` 的 `downloadOnce` 新增 `idleTimeout`（默认 15 秒，可用 `SPL_DL_IDLE` 覆盖）：连接建立、等待响应头、流式接收与无流响应体读取任一阶段超过设定时间没有新字节，就主动中断当前请求，不再拖到 30 分钟总超时。
  - 每收到一块数据都会重置计时，慢速但持续传输的线路不会误杀；看门狗中断后按 `AbortError/连接超时` 进入 `downloadFile` 原有重试与备用源切换流程，并清理半成品与 .tmp。
  - 新增 `scripts/net-test.js`（`npm run test:net`），7 项离线测试覆盖正常下载/缓存、响应体中途卡死自动重试、等响应头卡死快速切备用源、慢速持续有数据不误杀、校验失败由备用源补上、总超时兜底。
  - 版本升至 1.5.2，同步更新器 UA、README（下载加速说明与回归测试命令）、`StartPro-Web.html`、下载站 `index.html`、`update.json`、`SHA256SUMS.txt`。
- 验证：
  - 全量 JS `node --check` 通过。
  - `node scripts/net-test.js` 7/7 通过。
  - `node scripts/updater-test.js` 11/11 通过。
  - `node scripts/diagnostics-test.js` 通过（完整版本 100 分、缺库版本 80 分）。
  - `node scripts/ui-smoke.js` 22 步通过，无 JS 异常。
  - 真实网络链路自检 `selftest.js 1.21.4` 通过：安装 1.21.4（客户端 27.0 MB、70 个依赖库）、Fabric 0.20.1 安装、Modrinth 搜索均成功，用时 26.2 秒。
  - 线上 `update.json` 检查：1.5.1 客户端得到 1.5.2、`hasUpdate=true`、SHA-256 `9a20c127a8ae…`；raw 回退清单同为 1.5.2；下载站首页已显示 1.5.2 与两个新校验值；gh-proxy 镜像 HEAD 200、长度 105194616。
  - 发布包与源码包 `unzip -tq` 无错误；包内 `package.json` 为 1.5.2 且包含 `DL_IDLE` 与新测试脚本。
- 发布：是。commit `f3a1ee7` 已推送；GitHub Release `v1.5.2`：https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.2 ；下载站已生效：https://acmagnus.github.io/StartPro-Launcher/ 。
  - `StartPro-Launcher-1.5.2.zip` SHA-256：9a20c127a8ae1f8fb818b393ca44777c3f31d90e7a49a4c6b06530cb532ef423
  - `StartPro-Launcher-1.5.2-source.zip` SHA-256：97b4935d46b4102a65f2622ca1cdcfb1502d860897562b6f01afd0a8716dd28c
- 遗留/边界：Windows 专属的替换文件自更新流程仍未在真实 Windows 上实机验证；单连接看门狗解决“连上后不吐数据”的卡死，分段下载路径原本已有单块 15 秒看门狗与 4 次重试，本轮未改动其重试次数。下一轮可继续排查分段回退到单连接时的总耗时，或补其他 PCL2 风格细节。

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

## 2026-12-20 23:05（第一轮 · 整点任务）
- 基线：1.5.2（commit bc40369）
- 改动：分段下载失败时立即叫停其余分块并快速回退单连接
  - 问题：分段下载中某个分块重试耗尽后，`Promise.allSettled` 仍会等其余工作线程把剩下所有分块下完，最后才丢弃临时文件回退单连接，白白浪费带宽与时间；服务端中途对某个 Range 返回 200 时，其余工作线程被中止后还会逐级退避重试一轮。
  - `core/net.js` 的 `downloadSegmented` 新增 `segmentFailed` 标志与 `abortWorkers()`：任一分块重试耗尽即置位、主动中止其余分块，`Promise.allSettled` 立即收束并清理临时文件回退 `downloadOnce`；其他工作线程在 catch 中看到 `segmentFailed / rangeUnsupported` 时不再退避重试，直接退出；取消任务时也主动通知其余分块退出，取消响应更快。
  - 新增 `scripts/net-test.js` 3 项离线测试（总计 10 项）：大文件分段正常路径、某个分块持续 500 时快速回退单连接成功（其余慢分块约 15 秒才发完，实测全程 < 4.5 秒）、分段中途某 Range 返回 200 时快速回退成功（< 3 秒）。
  - 版本升至 1.5.3，同步更新器 UA、README（下载加速说明与测试命令）、`StartPro-Web.html`、下载站 `index.html`、`update.json`、`SHA256SUMS.txt`、根 `README.md`。
- 验证：
  - 全量 JS `node --check` 通过。
  - `node scripts/net-test.js` 10/10 通过（总计 2.4 秒）。
  - `node scripts/updater-test.js` 11/11 通过。
  - `node scripts/diagnostics-test.js` 通过（完整版本 100 分、缺库版本 80 分）。
  - `node scripts/ui-smoke.js` 22 步通过，无 JS 异常。
  - 真实网络链路自检 `selftest.js 1.21.4` 通过：1.21.4 安装（客户端 27.0 MB、70 个依赖库）、Fabric 0.20.1 安装、Modrinth 搜索均成功，用时 14.5 秒；启动参数已带 `-Dminecraft.launcher.version=1.5.3`。
  - 线上 `update.json` 检查：1.5.2 客户端得到 1.5.3、`hasUpdate=true`；raw 回退清单同为 1.5.3；下载站首页已显示 1.5.3 与两个新校验值；gh-proxy 镜像直链返回 200、长度 105194898。
  - 完整包与源码包 `unzip -tq` 无错误；解包 app.asar 核对 `package.json` 为 1.5.3 且 `core/net.js` 含 `segmentFailed` 快速回退逻辑。
- 发布：是。commit `bc358b3` 已推送；GitHub Release `v1.5.3`：https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.3 ；下载站已生效：https://acmagnus.github.io/StartPro-Launcher/ 。
  - `StartPro-Launcher-1.5.3.zip` SHA-256：5f835c0427e2561b3241023b2f0868ac76bb1b76d020e109c1a29585a1f3f073
  - `StartPro-Launcher-1.5.3-source.zip` SHA-256：3238589022a362608670c33c4c19c83278e1ee51b1bd08a970f7f28c94a4ef94
- 遗留/边界：Windows 专属的替换文件自更新流程仍未在真实 Windows 上实机验证；单个分块连续无数据仍要经过 4 次尝试（每次最多 15 秒）才判定该分块失败并触发快速回退，全线路卡死时进入回退前的等待时间仍可继续压缩；回退单连接后会从 0 重新下载，不支持断点复用已完成的分段。`scripts/selftest.js` 的 fake-java 在 `/bin/sh` 下仍有 `Bad substitution` 提示，属于测试脚本自身问题，不影响真实安装/启动链路判定。

## 2026-12-20 23:34（第二轮 · 半点任务）
- 基线：1.5.3（commit 3be2afb）
- 改动：分段线路卡死时快速判定并回退单连接
  - 问题：虽然 1.5.3 已能在某个分块“重试耗尽”后立即叫停其余分块，但分块要各等满 4 轮（每轮 15 秒无数据看门狗 + 退避）才判定失败；整条线路或 CDN 卡死时，进入单连接回退前最坏要等约 60 秒。
  - `core/net.js` 的 `downloadSegmented` 新增 `stalledBlocks` 与每分块 `blockStalls`：同一分块连续两次 15 秒无数据，或已有两个不同分块出现 15 秒无数据，立即置 `segmentFailed` 并通过 `abortWorkers()` 叫停全部分块，清理临时文件后回退 `downloadOnce`。单个分块反复卡死约 30 秒开始回退（原先最坏约 60 秒），多个分块同时卡死约 15 秒即可回退；偶发卡顿一次后重试成功的分块会从 `stalledBlocks` 移除并清零计数，不误伤后续正常分段。
  - `worker` 循环同时检查 `segmentFailed`，避免触发回退后继续领取新分块。
  - `scripts/net-test.js` 设置 `SPL_BLOCK_IDLE=400`（可用环境变量覆盖）并新增第 10 项测试：所有分块只发 4KB 即卡死，两个分块无数据判定后立即回退单连接，全程 < 2.5 秒且校验一致；测试总项数 11 项。
  - 版本升至 1.5.4，同步更新器 UA、README（下载加速说明与测试命令）、`StartPro-Web.html`、下载站 `index.html`、`update.json`、`SHA256SUMS.txt`、根 `README.md`。
- 验证：
  - 全量 JS `node --check` 通过。
  - `node scripts/net-test.js` 11/11 通过（总耗时 2.9 秒）。
  - `node scripts/updater-test.js` 11/11 通过。
  - `node scripts/diagnostics-test.js` 通过（完整版本 100 分、缺库版本 80 分）。
  - `node scripts/ui-smoke.js` 22 步通过，无 JS 异常。
  - 真实网络链路自检 `selftest.js 1.21.4` 通过：1.21.4 安装（客户端 27.0 MB、70 个依赖库）、Fabric 0.20.1 安装、Modrinth 搜索均成功，用时 21.7 秒。
  - 线上 `update.json` 检查：前几次命中 1.5.3 缓存后刷新为 1.5.4；1.5.3 客户端实测得到 1.5.4、`hasUpdate=true`；raw 回退清单同为 1.5.4；下载站首页已显示 1.5.4 与两个新校验值；gh-proxy 镜像直链返回 200、长度 105195227。
  - 完整包与源码包 `unzip -tq` 无错误；解包 app.asar 核对 `package.json` 为 1.5.4 且 `core/net.js` 含 `stalledBlocks / segmentFailed` 卡死快速回退逻辑。
- 发布：是。功能 commit `cd707f3` 已推送（下载站文案澄清 commit `1dcee35`）；GitHub Release `v1.5.4`：https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.4 ；下载站已生效：https://acmagnus.github.io/StartPro-Launcher/ 。
  - `StartPro-Launcher-1.5.4.zip` SHA-256：104c53cd1e28845e5bb6385917c3cf981438fa1aab14cc2fec7117d7ba20c4e0
  - `StartPro-Launcher-1.5.4-source.zip` SHA-256：8c82c549d52a1737cdb158ba75f9daa05b45339c23806582558aaa456518739e
- 遗留/边界：Windows 专属的替换文件自更新流程仍未在真实 Windows 上实机验证；回退单连接后仍从 0 重新下载，未复用已完成的分段；`scripts/selftest.js` 的 fake-java 在 `/bin/sh` 下仍有 `Bad substitution` 提示，属于测试脚本自身问题，不影响真实安装/启动链路判定。

## 2026-12-21 00:05（整点任务 · 1.5.5 与 1.5.6 补丁）
- 基线：1.5.4（commit ee7aacc）
- 本轮开始：2026-12-21 00:05:12；按新约束持续迭代满 30 分钟后再收尾。

### 1.5.5：断点续传与分段前缀复用
- 改动：
  - 修复 `core/net.js` 分块请求把任何非 206 状态都当成 `RANGE_UNSUPPORTED` 的 Bug：只有 200 视为不支持 Range，500/503/429 等临时状态抛 `HTTP ${status}` 走单块重试。
  - `downloadSegmented` 新增 `blockDone`：分段失败回退单连接时只保留从文件头起连续完整写好的分块，`truncate(tmp, prefixBlocks * block)` 后让 `downloadOnce` 带 Range 续传，不再整包从 0 重下；无连续前缀时才删除 tmp。
  - `downloadFile` 保留未完成的 `.tmp` 供单连接续传（已知总大小且残片更小、或更新包等总大小未知的下载），取消任务时仍清理；检测到已有残片时禁用分段，避免 `w+` 清空已有进度。
  - `downloadOnce` 校验 `Content-Range` 起点，不一致抛 `续传起点不一致`；服务端忽略 Range 返回 200 时从头覆盖；断点失效返回 416 时丢弃残片从头重下。
  - `scripts/net-test.js` 新增 6 项离线断言（总计 17 项）：500 分块重试、分段前缀复用、续传复用、忽略 Range 覆盖、Content-Range 错起点、未知大小续传、416 恢复。
  - 修复 `scripts/selftest.js` 假 Java 在 `/bin/sh` 下 `${@: -1}` 报 `Bad substitution`，改 POSIX 遍历参数并断言假 Java 退出码为 0。
  - 删除 `main.js` 未暴露给 preload/界面的死 IPC `modrinth:installPack`；`renderer/js/app.js` 任务浮窗新增字节进度 MB/GB 格式化、平滑速度与预计剩余时间，Java / Star Moon / Modrinth / CurseForge 单文件下载均带 `unit:'bytes'` 字节进度。
  - 版本升至 1.5.5，更新 UA、README、`StartPro-Web.html`、下载站 `index.html`、`update.json`、`SHA256SUMS.txt`、根 `README.md`。
- 验证：
  - 全量 JS `node --check` 通过；`net-test.js` 17/17 连续多轮通过；`updater-test.js` 11/11；`diagnostics-test.js` 通过；`ui-smoke.js` 23 步通过。
  - `selftest.js` 1.21.4（10.3 s）、1.20.1（32.2 s）、1.16.5（11.3 s）真实网络自检全部通过，假 Java 退出码 0。
  - 真实 Forge 1.16.5 安装（BMCLAPI，86.1 s）成功生成 `1.16.5-Forge 36.2.42`，启动参数 mainClass=`cpw.mods.modlauncher.Launcher`、classpath 60、完整性检查 missing=0；Fabric 0.20.1 安装成功；Quilt 0.24.0 安装成功且启动参数 mainClass=`org.quiltmc.loader.impl.launch.knot.KnotClient`、完整性检查 missing=0。
  - 真实网络下载：gh-proxy 1.5.5 完整包 9.4 s / 10.65 MB/s、SHA-256 匹配；GitHub 直链分段下载 5.0 s / 20.06 MB/s、SHA-256 匹配；慢速本地服务器跨进程中断真实续传测试：首进程留下 360448 B `.tmp`，次进程请求 `Range: bytes=360448-` 后完成 1572864 B 且 SHA-256 匹配。
  - 离线模拟更新：`updater.stageUpdate` 下载解压 1.5.5 完整包成功（105197347 B，33 个请求，5.2 s）。
  - 线上检查：Pages 与 raw 清单均为 1.5.5；1.5.4 客户端 `updater.check` 得到 1.5.5；Release `v1.5.5` 三个附件齐全，镜像直链 200、长度 105197347。
- 发布：是。commit `e830e47`，Release `v1.5.5`：https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.5
  - `StartPro-Launcher-1.5.5.zip` SHA-256：8dbbe92a1c81bae3fc50c70cc5f88e69aae88e42ab87a1fbcc70c22d01f1bb62
  - `StartPro-Launcher-1.5.5-source.zip` SHA-256：5a4f9491fc7ef5647c7d3ddf9139580c0da6274b80ad0fce2b097d049f8197d6

### 1.5.6 补丁：网页版单文件图标缺失
- 问题：用 1.5.5 的 `StartPro-Web.html` 跑同一套 23 步界面冒烟时，出现 `ERR_FILE_NOT_FOUND`。排查发现 `renderer/index.html` 的 favicon 已改为 `assets/icon-web.png`，而 `scripts/build-web.js` 仍只匹配 `assets/icon.png`，导致单文件网页版没有内嵌图标、引用了一个不存在的相对路径。
- 改动：`scripts/build-web.js` 改为匹配任意 `<link rel="icon" href="assets/icon...">` 并内嵌 base64 的 `icon-web.png`；重新生成 `StartPro-Web.html`（594086 B，不再含 `href="assets/`）；版本升至 1.5.6 并同步 UA、README、下载站与清单；发行包根目录附带 `StartPro-Web.html`。
- 验证：
  - 全量 JS `node --check`、`net-test.js` 17/17、`updater-test.js` 11/11、`diagnostics-test.js`、`ui-smoke.js` 23 步桌面版、`selftest.js 1.21.4`（11.0 s）全部通过。
  - 单文件网页版 `StartPro-Web.html` 23 步界面冒烟通过、零 JS 异常；下载 Release 源码包解压后的网页版再次跑 23 步通过。
  - 其他离线回归：百宝箱清理扫描/按分类清理不影响存档与日志；配置备份不泄漏 token 且导入原型污染防护有效；服务器地址解析正常；整合包 `.mrpack` 导出含 mods/config/options 且识别 Fabric 依赖；`stageUpdate` 下载解压 1.5.6 完整包成功（5.5 s）。
  - 线上：Pages `update.json` 与首页显示 1.5.6（`LATEST RELEASE · 1.5.6`、两个新 SHA-256），raw 清单 1.5.6；1.5.5 客户端实测更新到 1.5.6；Release `v1.5.6` 三个附件齐全；gh-proxy 镜像下载 1.5.6 完整包 10.4 s / 9.65 MB/s、SHA-256 匹配；下载解压 `resources/app.asar` 核对 `package.json` 与 brandVer 均为 1.5.6。
- 发布：是。commit `ee56e34`，Release `v1.5.6`：https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.6
  - `StartPro-Launcher-1.5.6.zip` SHA-256：a4453f2f28d55e2bae96f2cfd35f02d8ba3445cc53c6178d1ce333709637d3b9
  - `StartPro-Launcher-1.5.6-source.zip` SHA-256：b7d97a857e221a4f84ef6c815b7be32a5cee0a1ac709415982d5889f836261ee
- 遗留/边界：
  - Windows 专属的文件替换自更新流程仍未在真实 Windows Electron 实机验证。
  - 分段失败回退当前只复用从文件头起连续的完整分块；进程被强杀时留下的分段 `.tmp` 是预分配大小，跨进程重新下载会被判为大小不符而删除重下（单连接 `.tmp` 已支持跨进程续传）。
  - `downloadFile` 的 catch 仍把普通 `AbortError`（如 30 分钟总超时）和用户取消一起清理 `.tmp`，可考虑下一轮只对 `TASK_CANCELLED` 清理，保留超时残片继续续传。

### 1.5.7：重复依赖库并发下载竞态修复
- 问题（本轮收尾前回归额外发现）：对 1.16.5 全新目录重复执行 `selftest.js` 时两次在依赖库下载阶段失败：`ENOENT: no such file or directory, rename '.../lwjgl-glfw-3.2.2.jar.tmp' -> '.../lwjgl-glfw-3.2.2.jar'`。拉取官方 1.16.5 元数据核对发现 `libraries` 中有 8 组完全重复的依赖条目（如 `org.lwjgl:lwjgl-glfw:3.2.2` 出现两次）；并发池同时下载同一目标路径时，两个下载任务共用 `dest.tmp`，先完成的 rename 后另一个 rename 时报 ENOENT，属于真实安装稳定性 Bug。
- 改动：
  - `core/net.js`：新增模块级 `inflightDownloads`，同一目标路径的并发 `downloadFile` 调用合并为一次任务并共享 Promise，结束后自动清理；原实现重命名为 `downloadFileImpl`。
  - `core/install.js`：新增 `uniqLibraries`，`installVersion` 与 `ensureLibraries` 在入口先对依赖列表去重，避免重复写盘和无效请求。
  - `scripts/net-test.js`：新路由 `/same-dest` 与第 18 项测试，断言同一目标两次并发下载只发出 1 次请求、两个调用方都拿到正确字节且文件校验一致。
  - 版本升至 1.5.7，同步 UA、README（测试 18 项）、`StartPro-Web.html`、下载站 `index.html`、`update.json`、`SHA256SUMS.txt`、根 `README.md`。
- 验证：
  - 全量 JS `node --check` 通过；`net-test.js` 18/18；`updater-test.js` 11/11；`diagnostics-test.js` 通过；`ui-smoke.js` 23 步通过。
  - 全新目录复跑 `selftest.js 1.16.5` 通过（41/41 依赖库、Fabric 0.20.1、耗时 74.6 s），不再出现 `.tmp` rename ENOENT；全新目录 `selftest.js 1.21.4` 通过（23.9 s）。
  - 线上下载镜像 1.5.7 源码包 SHA-256 匹配；1.5.6 客户端实测检查更新得到 1.5.7；发布源码包的 `StartPro-Web.html` 23 步界面冒烟通过、零 JS 异常。
- 发布：是。commit `6eeb6bb`，Release `v1.5.7`：https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.7
  - `StartPro-Launcher-1.5.7.zip` SHA-256：10e5d7a4c48a59f8c199bf9d609c050bd1f6d495b8a6aad860b3075d26b687f4
  - `StartPro-Launcher-1.5.7-source.zip` SHA-256：0fac213ce971561c019c25f10a85c4fadf96831e6c6d7f6671009890905578a2
- 本轮结束：2026-12-21 00:40（自 00:05:12 起实际迭代约 35 分钟，满足不少于 30 分钟约束）。遗留：Windows 文件替换自更新未实机验证；分段 `.tmp` 跨进程恢复仍只支持单连接；普通 `AbortError` 超时残片清理策略可在下一轮优化。

### 1.5.8：分段下载跨进程续传、超时参数透传、启动/检查一致性、日志解码与存档导入安全
- 改动：
  - `core/net.js`（下载稳定性/断点恢复）：
    - 分段下载每完成一个分块即把 `done` 位图与各块 SHA-256 写入 `.tmp.json` 元数据（串行原子写，避免并发回退）；进程被强杀/断电后，下一进程读取元数据并逐块校验哈希，只请求缺失/损坏的分块，校验通过的已完成分块直接复用；元数据与文件大小/块大小不匹配或哈希不符时自动丢弃并重下；成功、回退单连接或取消时清理 `.tmp.json`，普通失败保留元数据供后续恢复。
    - 修复 `downloadFile` 忽略调用方 `timeout` / `idleTimeout` 选项的问题（此前测试传入但这些参数未传到底层，实际依赖模块默认值）；现在单连接与分段下载均真实透传。
    - 仅在用户取消（`isCancelled()` / `TASK_CANCELLED`）时删除 `.tmp` 与 `.tmp.json`，普通超时/AbortError 保留可续传进度。
  - `core/launch.js`：
    - 启动前 `checkLaunchFiles` 对重复依赖库路径去重后再统计总数与缺失项；新增并导出 `javaFits(required, major)` 统一 Java 兼容规则（精确匹配，或 Java 17 版本兼容 Java 21）。
    - `launchGame` 的 stdout/stderr 改为 `StringDecoder('utf8')` + 完整行缓冲：跨 data 块拆开的 UTF-8 多字节字符不再乱码，一行被拆块或末尾无换行的日志不再截断/丢失，退出前统一 flush。
  - `core/java.js`、`core/diagnostics.js`：Java 选择与全面检查共用 `javaFits`，全面检查不再把「需要 Java 17、仅有 Java 21」误报为不匹配；全面检查依赖库同样先去重且缺失列表按路径去重，避免重复条目被算两次。
  - `core/repair.js`、`core/install.js`：导出 `uniqLibraries`；版本修复对依赖库先去重，并按目标路径去重缺失队列，修复统计不再重复计数或并发补同一个文件。
  - `core/saves.js`：新增 `validateZipEntries`，在解压外部存档 zip 前拒绝 `../` 路径穿越、绝对路径、Windows 盘符路径、NUL、超过 20 万条目与符号链接条目，防止恶意压缩包写出临时目录；重复导入同名世界仍自动改名不覆盖旧存档。
  - 新增测试：`scripts/launch-test.js`（11 项：依赖去重、修复统计、Java 兼容、启动参数、UTF-8 拆块与日志行拼接）、`scripts/saves-test.js`（6 项：正常导入、同名不覆盖、路径穿越/绝对路径/盘符/符号链接拒绝）；`scripts/net-test.js` 扩至 23 项（新增超时选项透传、普通 AbortError 保进度、子进程强杀后跨进程复用已完成分块、篡改已完成分块后哈希校验重下、元数据/临时文件清理）；`scripts/diagnostics-test.js` 新增重复依赖唯一计数与 Java 17 + Java 21 兼容断言；README 同步更新并重建 `StartPro-Web.html`；版本升至 1.5.8。
- 验证：
  - 全量 JS `node --check` 通过；`net-test.js` 23/23；`updater-test.js` 11/11；`diagnostics-test.js` 通过；`launch-test.js` 11/11；`saves-test.js` 6/6；桌面版 `ui-smoke.js` 23 步通过；单文件 `StartPro-Web.html` 23 步冒烟通过（零 JS 异常）。
  - 真实网络全新目录自检：1.21.4 9.4 s、1.16.5 10.7 s、1.20.1 10.4 s 全部通过；用线上镜像下载的 1.5.8 源码包复跑语法检查、`net-test` 23/23、`launch-test`、`saves-test` 6/6、1.21.4（8.5 s）与 1.16.5（9.5 s）自检均通过，源码包内无 node_modules/.git/临时文件。
  - 真实 Forge 1.16.5 36.2.34 全新安装 99.0 s 通过（bmclapi，check 59 个依赖库 missing=0，mainClass `cpw.mods.modlauncher.Launcher`）；随后实测删除一个 Forge 依赖库与 1.16.5 客户端 jar，`repairVersion` 5.6 s 内补回 client=1、libraries=1、checked.libraries=59、errors=0，再次检查通过；Quilt 1.21.4（loader 0.24.0）全新安装 35.8 s 通过（83 个依赖库 missing=0，mainClass `org.quiltmc.loader.impl.launch.knot.KnotClient`）；Modrinth Sodium（1.21.4-fabric）安装 2.0 s 成功、内容管理器识别 `id=sodium / title=Sodium`。
  - 真实 1.5.8 发行包 `downloadFile` 测速：gh-proxy 镜像 11.28 MB/s（8.91 s，32 次进度回调）、GitHub 直链 39.78 MB/s（2.53 s），SHA-256 均为 `ea1a2b90...`；预置一个有效分块元数据后从 GitHub 直链续传，首个进度即为已完成的 3,292,256 字节，2.33 s 完成剩余 31 块，最终 SHA-256 正确且 `.tmp`/`.tmp.json` 清理干净；块大小不匹配的元数据被拒绝并自动全量重下。
  - 线上核对：GitHub Pages `update.json` 更新到 1.5.8，首页显示 `LATEST RELEASE · 1.5.8`、当前版本 1.5.8、1.5.7 版本回顾；raw 清单一致；1.5.7 客户端实测检查更新到 1.5.8（文件名与 SHA-256 匹配），`stageUpdate` 成功下载校验并暂存解压出 `StartPro Launcher.exe`；镜像与官方直链下载完整包 SHA-256 与清单一致。
- 发布：是。功能/下载站 commit `cafa29f`，Release `v1.5.8`：https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.8
  - `StartPro-Launcher-1.5.8.zip`（105,352,183 B）SHA-256：ea1a2b90efdd361220925a1daced2434c7792e0de1130fc8615102bbbccda5df
  - `StartPro-Launcher-1.5.8-source.zip`（852,941 B）SHA-256：66f5a35359b55e69d01f899b701d366dc115b5d90a5838fb1ae5f73929d2cf76
- 未验证/遗留：NeoForge 1.21.4（21.4.161）真实安装器在云主机环境因 JDK 21 默认信任库 PKIX 失败，切换系统 CA 后 `maven.neoforged.net` 返回 503/下载超时（120 s 未完成），属上游/环境网络因素，本轮未完成 NeoForge 实机安装校验（Forge/NeoForge 代码本轮未改动）；Windows 文件替换自更新仍未在真实 Windows Electron 实机验证；分段 `.tmp` 跨进程续传验证覆盖同目标同内容文件，若下载中途源文件内容变化仍依赖最终 SHA-256 校验兜底后重下。
- 本轮结束：2026-12-21 01:38（自 01:08:23 起实际迭代约 30 分钟，满足不少于 30 分钟约束）。遗留：NeoForge 1.21.4 因上游/环境网络（JDK 信任库 PKIX、maven.neoforged.net 503）未完成实机安装校验；Windows 文件替换自更新未在真实 Windows Electron 实机验证；跨进程分段恢复依赖最终 SHA-256 兜底应对源文件内容变化。

### 1.5.9：配置防损坏、超长崩溃日志修复、安装/下载与直连稳定性增强
- 改动：
  - `core/config.js`（配置持久化/恢复）：配置写入改为「临时文件 + fsync + 原子替换」（POSIX 0600）；每次保存把上一份有效配置保留为 `config.json.bak`，首次保存则同步写入当前配置；主配置 JSON 损坏或根节点不是对象时自动从 `.bak` 恢复并写回主配置，损坏文件另存 `config.json.corrupt`，新增 `loadedFromBackup`/`loadError`/`recoveryNotice()`/`lastSaveError`/`lastBackupError`，`save()` 返回布尔结果且失败不遗留临时文件；默认配置改为深拷贝，修复 `gameFolders`/`versionSettings` 等数组对象跨 Config 实例共享并污染 `DEFAULTS` 的隐患；`Config.set()` 自动把新 `gameDir` 加入 `gameFolders`。
  - `core/configbackup.js`：导出备份/导入增加递归 `safeValue`，剔除 `__proto__`/`constructor`/`prototype` 并过滤非有限数字。
  - `core/net.js`：单连接下载增加 `Accept-Encoding: identity`，避免 CDN gzip 压缩传输导致 Content-Length、进度与断点偏移不一致；目标缓存校验通过时清理遗留 `.tmp`/`.tmp.json`；改名落盘前被强杀留下的完整 `.tmp`（无分段元数据）先按 `sha256`/`sha1`/已知 `size` 校验，通过直接改名复用（返回 `resumed:true`），完整但校验失败才丢弃重下。
  - `core/crash.js`：新增 `readRange`/`readHead`/`readTail`，超过 2MB 的 `logs/latest.log` 改读末尾 2MB 并丢弃截断首行半行，不再漏掉日志末尾异常堆栈与内存不足建议；crash-report 仍读头部 `Description`；排查建议同时扫描首尾关键片段。
  - `core/version.js`：新增并导出 `sanitizeVersionName`，替换 Windows 非法字符和控制字符、清理首尾点空格、限制 80 字符、避开 `CON/PRN/AUX/NUL/COM1..9/LPT1..9` 保留设备名；接入原版 `installVersion` 的 `targetName`、Fabric、Forge/NeoForge、Quilt、OptiFine、Modrinth/CurseForge 整合包名称，自动生成名称保持不变。
  - `core/forge.js`：Forge/NeoForge 安装器改用 `mkdtemp` 独立临时目录（`startpro-forge-`/`startpro-neoforge-`），`try/finally` 保证下载、运行、失败或超时后都清理，消除固定 `pcl2-*.jar` 并发/重试冲突和失败残留；安装器 stdout/stderr 改为 `StringDecoder('utf8')` + 行缓冲，跨块中文与拆行日志不再乱码。
  - `core/launch.js`：新增并导出 `parseServerAddress`、`serverLaunchArgs`，直连服务器支持 `host`、`host:port`、`[IPv6]:port`、`[IPv6]`、裸 IPv6，端口校验 1–65535，非法地址在 `buildLaunch` 明确报错；1.20+ 使用 `--quickPlayMultiplayer`（IPv6 自动加方括号），旧版使用 `--server/--port`。
  - `core/install.js`、`main.js`、`renderer/js/app.js`：基础版本安装返回 `assetFailures`/`assetTotal`，各安装 IPC 在 `task.done`/返回值加入 `warning`，部分资源下载失败时界面弹出警告并提示在版本菜单执行「修复」，不再只显示安装成功。
  - `core/updater.js`、`core/saves.js`、`core/java.js`：`stageUpdate` 解压更新包前调用 `validateZipEntries` 拦截 `../`、绝对路径、盘符、NUL、超量条目和符号链接；`extractCommand` 将 Windows PowerShell 解压改为环境变量 `SPL_ZIP`/`SPL_DEST` 传路径，不再把含单引号或 `$` 的路径拼进命令字符串；`archive` 使用 `path.basename(pkg.name)`。
  - 版本升至 1.5.9，同步 `package.json`/`package-lock.json`/UA/`renderer/index.html`/`renderer/js/pages/select.js`/README，重新生成 `StartPro-Web.html`（594,465 B）；`package.json` 增加 `test:launch/config/crash/installer/install/saves` 脚本与 README 测试说明（net 28 项、updater 14 项等）。
- 验证：
  - 全量 JS `node --check` 通过（源码、发布源码包解压副本均通过）；离线回归：`config-test.js` 18/18、`crash-test.js` 7/7、`launch-test.js` 26 项、`installer-test.js` 13/13、`install-test.js` 4/4、`net-test.js` 28/28、`updater-test.js` 14/14、`saves-test.js` 6/6、`diagnostics-test.js` 通过；其中 net/updater/config/installer/crash 连续 3 轮复跑全部通过；发布源码包解压副本复跑语法与上述离线套件全部通过。
  - 桌面 `scripts/ui-smoke.js` 23 步通过、零 JS 异常；单文件 `StartPro-Web.html` 23 步冒烟通过；提交后再次复跑桌面版与网页版 23 步均通过；从源码重建 `StartPro-Web.html` 与仓库/线上包内版本 SHA-256 完全一致（`43fe2f3d...`）。
  - 全新目录真实自检（跳过资源）：1.21.4 约 10 s、1.16.5 约 9 s、1.20.1 约 10 s 全部退出 0；`--full` 带资源文件完整安装：1.21.4 20.9 s、1.20.1 47.8 s、1.16.5 16.4 s 全部通过（classpath 无缺失、Fabric/Modrinth/假 Java 启动链路通过）。
  - 真实加载器安装：Forge 1.16.5 36.2.34 全新安装（BMCLAPI，Java 11）69.1 s 成功，19,791 行安装器日志无 U+FFFD 乱码，安装后 `/tmp/startpro-forge-*` 临时目录残留 0，启动 mainClass=`cpw.mods.modlauncher.Launcher`、classpath=60、`checkLaunchFiles.ok=true`、缺失依赖 0；Quilt 1.21.4（loader 0.24.0）使用含非法字符的自定义名称 `My:Quilt*?Pack. ` 真实安装 4.3 s，自动规范化为 `My_Quilt__Pack`，classpath=84、完整性检查通过。
  - 真实下载层：用 1.5.9 发布源码 `downloadFile` 经 gh-proxy 下载 1.5.9 完整包 8.81 s / 11.4 MB/s / 32 次进度回调，SHA-256 正确；预置错误完整 `.tmp` 能校验失败后重新下载，预置正确完整 `.tmp`（无 `.tmp.json`）直接改名复用并返回 `resumed:true`；curl 实测官方直链 105,358,004 B/3.86 s（约 27.3 MB/s）、镜像 8.32 s（约 12.7 MB/s）。
  - 发布包与线上：发布 asar 解包 29 个核心模块 `require` 无错误，与源码逐文件比对 54 个应用文件零差异；对 200 次配置连续保存压力测试无 JSON 损坏、无 `.tmp` 残留；4.48 MB 合成日志验证 `readTail` 可取到末尾 OOM 且不含旧头部；对发布 asar 做配置备份恢复/损坏文件另存/默认值隔离/命名清洗/服务器地址解析冒烟均通过（期间测试脚本误用 `Config.set` 键值入参和 `serverLaunchArgs` 版本号入参，均确认为测试写法问题，按真实 API 复测通过）。
  - 线上核对：GitHub Pages `update.json`、首页、`SHA256SUMS.txt` 与 raw 清单均为 1.5.9（首页 `LATEST RELEASE · 1.5.9`、当前 1.5.9、1.5.8 版本回顾，旧版下载链接 0 处残留，全部关键地址 HTTP 200）；1.5.8 客户端 `updater.check` 实测得到 1.5.9 且 `hasUpdate=true`，1.5.9 检查为 `false`；`stageUpdate` 真实下载暂存 1.5.9 成功（105,358,004 B，staging 内 `package.json` 版本 1.5.9、asar 与本地发布包 SHA-256 一致）；Release 三个附件齐全且 draft/prerelease 均为 false。
  - 发布后 10 轮线上轮询：9 轮首页 200，02:25:20 一次 GitHub Pages 首页 503（随后恢复，`update.json` 与 gh-proxy 镜像始终 200）；复查时首页仍偶发 503，属 GitHub Pages 侧抖动，更新器已有 raw 回退，不代表附件或清单缺失。
- 发布：是。功能/下载站 commit `2037f00`，Release `v1.5.9`：https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.9
  - `StartPro-Launcher-1.5.9.zip`（105,358,004 B）SHA-256：413aac8be684bef11356b3f155057980946879f32d599b58089b8b76b95a70d2
  - `StartPro-Launcher-1.5.9-source.zip`（872,588 B）SHA-256：d44712c29d9f6a5c63c0868a901118e12b315533799c26ce265e9898463ee1c4
- 遗留/下轮优先：
  - 发布后额外验证确认一个既有 Linux Bug：`core/java.js` 的 `extractCommand` 在非 Windows 仍用 `tar -xf` 解压 zip，云主机 GNU tar 1.34 报 `This does not look like a tar archive`，Linux 桌面版「自动安装 Java」会失败；Windows PowerShell 路径已改为环境变量传参（已验证含单引号/`$` 路径安全），macOS 的 bsdtar 支持 zip。建议下轮 1.5.10 优先改为 `unzip`/内置 `adm-zip` 解压并补跨平台回归（本轮因已发布 1.5.9，未混入该改动）。
  - NeoForge 1.21.4（21.4.161）实机安装仍受 JDK 21 默认信任库 PKIX 与 `maven.neoforged.net` 503/超时阻塞，本轮仅做 Forge/NeoForge 离线 mock 回归，未完成 NeoForge 实机安装验证。
  - Windows 文件替换自更新仍未在真实 Windows Electron 实机验证；分段 `.tmp` 跨进程恢复在源文件内容变化时仍依赖最终 SHA-256 校验兜底重下。
  - 小项：`core/config.js` 文件末尾缺少换行；主配置 `load()` 未像导入备份一样递归剔除 `__proto__` 等原型污染键（备份导入路径已剔除），下轮可顺手统一。
- 本轮结束：2026-12-21 02:32（自 02:01:33 起实际迭代约 30 分钟，满足不少于 30 分钟约束）。遗留：Linux 自动安装 Java 的 zip 解压沿用 `tar -xf` 在 GNU tar 下失败，下轮 1.5.10 优先修复；NeoForge 1.21.4 实机安装受上游 503/JDK 信任库阻塞；Windows 文件替换自更新未在真实 Windows Electron 实机验证；跨进程分段恢复依赖最终 SHA-256 应对源文件内容变化。

### 1.5.10：修复 Java 自动安装跨平台解压与 macOS 目录探测，主配置原型污染清洗
- 改动：
  - `core/java.js`（跨平台 Java 安装修复）：
    - `extractCommand` 非 Windows 分支由 `tar -xf` 改为 `unzip -q -o <zip> -d <target>`，参数数组传递路径，修复 Linux GNU tar 无法解压 zip 的已确认 Bug；新增 `extractZip` 导出，系统解压失败或缺少 `unzip` 时自动降级到内置 `adm-zip`，错误信息保留首条失败原因。
    - `findJavaExe` 查找深度上限由 3 提升到 6（防符号链接目录环），修复 macOS Temurin `jdk-*/Contents/Home/bin/java` 位于第 4 层被漏掉、导致已安装 Java 反复重新下载的兼容性问题；`bin/java` 为符号链接时也可识别。
    - `installJava` 在解压、查找或版本探测失败时清理半成品安装目录 `temurin-*`，但保留下载目录中已通过 SHA-256 校验的压缩包供重试；成功安装后仍删除安装包。
    - 导出 `findJavaExe` 与 `extractZip` 供回归测试使用；`untar` 同步捕获 stderr 以便定位解压错误。
  - `core/config.js`、`core/configbackup.js`（配置安全与持久化）：
    - 新增并导出 `sanitizeConfigValue`，递归剔除 `__proto__`/`constructor`/`prototype` 等危险键及非有限数字；主配置 `normalize/load` 与运行时 `Config.set` 均先清洗，补齐上轮遗留的主配置加载原型污染防护。
    - 备份导入复用 `sanitizeConfigValue` 并移除重复实现；备份导出同样经过清洗。
    - 主配置保存、备份保存及损坏后从 `.bak` 恢复写回的 JSON 均补末尾换行，并在恢复时写入清洗后的内容（修复 `core/config.js` 末尾缺换行小项）。
  - `scripts/java-test.js` 新增 11 项 Java 自动安装回归：Windows 环境变量传参、Linux/macOS `unzip` 参数、真实 zip 解压到含空格/单引号路径、macOS 深层目录与符号链接 java 查找、PATH 无 `unzip` 时 adm-zip 降级、本地模拟 Adoptium 完整安装/缓存复用/损坏包失败清理与下载包保留。
  - `scripts/installer-test.js` 更新非 Windows 解压命令断言为 `unzip`；`scripts/config-test.js` 扩充到 21 项，新增 JSON 末尾换行、主配置加载危险键清洗、运行时 `set` 危险键清洗断言。
  - 版本升至 **1.5.10**：`package.json`、`package-lock.json`、各 UA、`renderer/index.html`、`README.md`，重新生成 `StartPro-Web.html`（594,466 B）；`package.json` 增加 `test:java` 脚本，README 更新版本与测试说明。
- 验证：
  - 全量 JS `node --check` 通过（源码、发布源码包解压副本、线上源码包解压副本均通过）。
  - 离线回归：`config-test.js` 21/21、`crash-test.js` 7/7、`launch-test.js` 通过、`installer-test.js` 13/13、`install-test.js` 4/4、`net-test.js` 28/28、`updater-test.js` 14/14、`saves-test.js` 6/6、`java-test.js` 11/11、`diagnostics-test.js` 通过；发布后再次复跑全部离线套件通过；config/java/installer/updater/net 连续 3 轮复跑全部通过。
  - 界面：桌面 `scripts/ui-smoke.js` 23 步通过、单文件 `StartPro-Web.html` 23 步通过；提交发布后复跑两者均通过、零 JS 异常。
  - 真实 Java 自动安装：源码包 Adoptium Java 21（198 MB，21.0.13.1）8.5 s 完成并二次调用命中缓存；Java 8（99 MB，1.8.0_514）4.9 s 完成并命中缓存；发布 asar 内 `core/java` 安装 Java 17（185 MB，17.0.21.1）6.7 s 完成并命中缓存；覆盖 Java 8/17/21 三类实际运行时。
  - 真实自检：线上源码包全新目录 1.21.4 `--full` 22.1 s、1.16.5 `--full` 19.4 s、1.20.1 `--full` 64.5 s 全部退出 0（classpath 缺失 0，Fabric/Modrinth/启动链路通过）。
  - 真实加载器：Forge 1.16.5 36.2.34（BMCLAPI，Java 11）48.4 s 安装成功，18,793 行日志无 U+FFFD，临时目录残留 0；补装 1.16.5 基础客户端 10.7 s 后 `checkLaunchFiles` 通过，missingLibraries=0、totalLibraries=59、mainClass=`cpw.mods.modlauncher.Launcher`。Quilt 1.21.4（0.24.0）3.8 s 安装成功，自定义名称 `Quilt:Test*?Pack. ` 规范化为 `Quilt_Test__Pack`，mainClass=`org.quiltmc.loader.impl.launch.knot.KnotClient`，完整性通过。
  - 发布包与 asar：`app.asar` 85 项、解包后 29 个核心模块 `require` 无错误，与源码逐文件一致；完整包/源码包 `unzip -t` 无错误；包内 `StartPro-Web.html` 与源码哈希一致 `8bb44cc9…bcd43`，线上源码包重新执行 `build-web.js` 可复现相同哈希；asar 冒烟通过（配置 200 次连续保存有效/无 `.tmp`、原型污染清洗、损坏后 `.bak` 恢复、内置 adm-zip 在 PATH 无 `unzip` 时降级解压、macOS 深层路径查找）。
  - 下载与升级实测：gh-proxy 镜像下载 1.5.10 完整包 8.49 s / 11.79 MB/s / 31 次进度回调，SHA-256 正确；1.5.10 自身 `check` 并 `stageUpdate` 8.1 s 成功、asar 与本地一致；已发布 1.5.9 asar 内更新器检查到 1.5.10 并真实暂存成功（18.8 s，105,001,787 B）。
  - 线上核对：GitHub Pages 构建成功（commit `48dbf9a`）；访问 `update.json` 首次构建中随后返回 1.5.10，`raw` 清单与 `SHA256SUMS.txt` 与仓库一致；首页无头浏览器加载正常（标题、`LATEST RELEASE · 1.5.10`、当前版本 1.5.10、1.5.9 版本回顾、旧 1.5.9 下载链接与哈希残留 0）；更新检查 1.5.9→1.5.10 `hasUpdate=true`、1.5.8→1.5.10 true、1.5.10→1.5.10 false；Release `v1.5.10` 三个附件齐全、draft/prerelease 均 false，服务端资产 SHA-256 摘要与本地一致，关键链接均 200。
  - 发布后 16 轮线上轮询（03:20–03:25）：首页 12/16 次 200、`update.json` 12/16 次 200，偶发 503 随后恢复，raw 清单 16/16 次 200；更新器已有 raw 回退，可绕开 Pages 抖动；03:26–03:31 又追加 9 轮轮询全部返回 200。
- 发布：是。功能/下载站 commit `48dbf9a`，Release `v1.5.10`：https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.10
  - `StartPro-Launcher-1.5.10.zip`（105,001,787 B）SHA-256：08710b04072ed9dba4d45c15fde46b9288cdaaf57ebc2e7c339a92d48223d1e1
  - `StartPro-Launcher-1.5.10-source.zip`（874,225 B）SHA-256：739de5c26bed7065f9c8759eaec94248dc349b1dbe06d8a6ec48ae09a6ee1c39
- 遗留/下轮优先：
  - NeoForge 1.21.4（21.4.161）实机安装仍受 JDK 信任库 PKIX 与 `maven.neoforged.net` 503/超时阻塞，本轮仅回归 Forge/Quilt 真实安装，未完成 NeoForge 实机验证。
  - Windows 文件替换自更新未在真实 Windows Electron 实机验证；macOS 的 Temurin 目录与 unzip 路径为离线/模拟验证，未在真实 macOS 机器执行完整 GUI 自动安装。
  - 分段 `.tmp` 跨进程恢复在源文件内容变化时仍依赖最终 SHA-256 校验兜底重下。
  - GitHub Pages 首页/清单偶发 503（约 1/4 轮询），raw 清单与更新器回退稳定；属托管侧抖动。
- 本轮结束：2026-12-21 03:34（自 03:04:30 起实际迭代约 30 分钟，满足不少于 30 分钟约束）。遗留：NeoForge 1.21.4 实机安装受上游 503/JDK 信任库阻塞；Windows 文件替换自更新未在真实 Windows Electron 实机验证；macOS 自动安装仅离线/模拟验证；GitHub Pages 偶发 503 但 raw 回退正常。

### 1.5.11：微软正版登录请求体、旧版 auth_session 与版本管理稳定性修复
- 改动：
  - `core/accounts.js`（微软正版登录修复）：
    - 对现网 `https://user.auth.xboxlive.com/user/authenticate` 实测：旧请求体含无效顶层 `RpsTicket`/`RpsTicketType` 且缺少必填 `RelyingParty`/`TokenType`，对无效 token 返回 HTTP 400；规范请求体返回 HTTP 401 鉴权拒绝，确认旧实现缺少必填字段会直接失败。
    - `completeMicrosoft` 改为只发送 `Properties:{AuthMethod:'RPS',SiteName:'user.auth.xboxlive.com',RpsTicket:'d=<msAccessToken>'}` 以及 `RelyingParty:'http://auth.xboxlive.com'`、`TokenType:'JWT'`；补充 `xbl.Token`、`xsts.Token` 缺失时报错；导出 `postJson`/`completeMicrosoft` 供回归测试使用。
  - `core/launch.js`（旧版启动参数修复）：
    - 统一计算 `playerName`/`playerUuid`/`accessToken`；`auth_session` 由 `token:<accessToken>` 或 `-` 改为官方格式 `token:<accessToken>:<uuid>`，离线账号为 `token:0:<offlineUuid>`。
    - `scripts/launch-test.js` 新增离线/Microsoft/authlib 三类账号在旧版 `minecraftArguments` 下 `--session`、`--uuid`、`--accessToken`、`--userType` 的断言。
  - `core/launch.js`、`core/java.js`（Java 16 兼容与选择优先级）：
    - `javaFits` 扩展为 Java 16 可由 Java 17 或 21 运行、Java 17 可由 21 运行，不把 8/11 误判给 16。
    - 新增并导出 `pickBestJava(list, required)`：过滤兼容候选后按 major 升序选择最低兼容版本；`pickJavaFor` 对启动器自装 Java 与本机扫描列表均改用该函数，避免同时有 Java 17/21 时为 Java 16 需求误选 Java 21。实测 `pickJavaFor('1.17.1', ...)`（`javaVersion.majorVersion=16`）返回本机 Java 21；`scripts/java-test.js` 扩至 15 项。
  - `core/version.js`、`main.js`（重命名/删除/复制安全）：
    - 新增并导出 `validateVersionName`：拒绝空名、超过 80 字符、`\/:*?"<>|` 与控制字符、`.`/`..`、Windows 保留名（CON/NUL/COM1 等）、首尾点/空格及连续空格；`versions:copy`、`versions:rename` 统一接入。
    - 新增 `findDependentVersions(gameDir, parentId)` 与 `renameVersionOnDisk(gameDir, id, newName)`：重命名目录/json/jar 并更新版本自身 JSON 的 `id`，同时更新所有直接继承版本的 `inheritsFrom` 与 `.pcl2_install.json` 的 `parentId`；任一步失败逆序回滚已改目录名、文件名与内容。`main.js` 的 `versions:rename` 改用该函数并更新原配置；`versions:delete` 在存在衍生版本时阻止删除；`versions:copy` 使用统一校验并补齐 JSON 末尾换行。新增 `scripts/version-test.js` 39 项回归。
  - `core/servers.js`、`main.js`、`preload.js`、`renderer/js/api.js`、`renderer/js/pages/more.js`（服务器列表版本隔离）：
    - 新增并导出 `serversGameDir(gameDir, versionId, isolated)`：版本隔离开启且版本目录存在时返回 `versions/<id>`，否则回退全局游戏目录；`main.js` 新增 `servers:context`（含 `gameDir/baseGameDir/versionId/isolated/file/exists`），`servers:list/add/update/remove` 统一使用该目录；preload 增加 `servers.context`，网页 Mock 同步。
    - 更多页服务器列表副标题说明读写范围，空列表与非空列表均显示实际 `servers.dat` 路径及是否版本隔离。
    - `parseAddress` 加固：使用 `net.isIP` 严格校验 IPv6，拒绝空白、`@`、`/`、`\`、协议前缀与非法多冒号写法；端口必须为纯数字且 1–65535。新增 `scripts/servers-test.js` 23 项（隔离路径、目录不存在回退、NBT 读写、字段更新/删除、地址解析、MOTD 清洗、本地 TCP 模拟 Server List Ping、连接拒绝）。
  - `core/packexport.js`、`main.js`（整合包导出）：
    - `exportPack({gameDir,versionId,name,isolation=true})` 按 `versionGameDir(gameDir,versionId,isolation)` 读取实际内容目录，修复关闭版本隔离时只读版本目录导致导出的 mods/config 为空；`main.js` 的 `versions:exportPack` 传入 `effectiveLaunch(versionId).isolation`。
    - 新增并导出 `detectPackLoader`：综合 `.pcl2_install.json`（`source`/`loaderVersion`/`originalId`/`parentId`/`loader`）、版本名、`inheritsFrom` 与 `mainClass` 识别 Fabric/Forge/NeoForge/Quilt，依赖键采用 Modrinth 规范 `fabric-loader`、`quilt-loader`、`forge`、`neoforge`（修正旧代码 NeoForge 的 `neo-forge` 键）。
    - `copyDirToZip` 改用 `lstatSync` 跳过符号链接（含失效链接）；新增 `scripts/packexport-test.js` 14 项。
  - 版本与文档：版本升至 **1.5.11**（`package.json`、`package-lock.json`、`core/{accounts,curseforge,diagnostics,modrinth,net}.js` UA 版本、`main.js`、`renderer/index.html`、`README.md`）；重新生成 `StartPro-Web.html`（595,571 B，SHA-256 `5142c46b...570c6a`）；`package.json` 增加 `test:accounts/version/servers/packexport`；`scripts/ui-smoke.js` 增加第 10 步「服务器列表·版本隔离上下文」，验证 `.srv-row`、`当前读写：` 与`版本隔离`。
- 验证：
  - 语法检查通过：源码、发布源码包解压副本、完整包内 `app.asar` 解包副本及从 1.5.10 暂存升级得到的 asar 副本全部 JS `node --check` 通过。
  - 线上 Release 源码包（SHA-256 `37fb8b09...`）解压副本复跑全部 14 个离线套件全部通过：config 21/21、crash 7/7、launch 通过、installer 13/13、install 4/4、net 28/28、updater 14/14、saves 6/6、java 15/15、diagnostics 通过、accounts 18/18、version 39/39、servers 23/23、packexport 14/14。
  - 界面回归：发布前桌面版与单文件网页版 `ui-smoke.js` 24 步通过；发布后从 Release 完整包解出的 `StartPro-Web.html` 24 步通过（39 s），从 Release 源码包运行桌面版 24 步通过（38 s），均零 JS 异常，日志均包含「服务器列表·版本隔离上下文 ok」。
  - 真实网络全新目录完整自检（`--full`，最终线上源码包）：1.21.4 20.6 s 退出 0（Fabric 0.20.1、Modrinth 39 条、classpath 缺失 0、假 Java 启动退出 0）；1.16.5 16.8 s 退出 0（Java 要求 8、Modrinth 18 条、启动链路通过）；1.20.1 117.8 s 退出 0（Java 要求 17、Modrinth 57 条、启动链路通过）。
  - 发布包与升级链路：`app.asar` 1,493,795 B、85 项，SHA-256 `af4cbe63c9d2c2eb01adbaa0d810c38f4481d477dc17b8f894b3ebf9efc6ee4c`，与源码逐文件一致；29 个核心模块 `require` 通过；完整包与源码包 `unzip -t` 无错误，包内 `StartPro-Web.html` 与源码哈希一致。从 1.5.10 发布 asar 解出更新器实测：`check` 1.7 s 得到 1.5.11（`hasUpdate=true`），`stageUpdate` 总计 10.4 s 完成 105,005,061 B 下载、校验与暂存解压，staging 内 `package.json` 版本 1.5.11、asar SHA-256 与本地一致；因 asar 按打包配置不含 `scripts/`，对暂存 asar 改做内联行为冒烟：9 个核心模块 `require` 通过，`validateVersionName('CON')` 返回保留名错误、正常名称通过、`serversGameDir` 隔离/回退、`parseAddress` 接受合法并拒绝协议前缀、`detectPackLoader` 识别 Fabric 与 NeoForge 21.4.161 均通过。1.5.11 自检 `hasUpdate=false`，1.5.9→1.5.11 `hasUpdate=true`。
  - 下载实测：用 1.5.11 源码的 `core/net.downloadFile` 经 gh-proxy 镜像下载完整包 8.597 s / 11.65 MB/s（峰值 16.12 MB/s）/ 32 次进度回调，大小与 SHA-256 正确、无 `.tmp`/`.tmp.json` 残留、二次调用命中缓存；curl 经镜像下载 8.78 s / 11.96 MB/s，SHA-256 一致。
  - 线上核对：GitHub Pages 对 commit `bd8bfcf` 构建 `built`（04:23:12）；线上 `update.json`、`SHA256SUMS.txt` 与 raw 清单均与仓库一致；首页 HTTP 200（297,379 B），含 `LATEST RELEASE · 1.5.11`、`下载 1.5.11`、当前版本 1.5.11、完整包/源码包 SHA-256，1.5.10 下载链接与旧哈希残留 0；无头 Chromium 加载首页标题正常、无未捕获 JS 错误。Release `v1.5.11` 页面 HTTP 200，三个附件齐全、draft/prerelease 均为 false，GitHub 服务端资产 SHA-256 摘要与本地一致（完整包 `d88d393f...`、源码包 `37fb8b09...`、校验文件 `a87a155f...`），三条下载链接均返回 206。
  - 发布后 12 轮线上轮询（04:27–04:30）：首页 10/12 次 200（第 1、9 轮 503）、`update.json` 12/12、`SHA256SUMS.txt` 12/12、raw 清单 11/12（第 1 轮超时，其余 200）、Release 附件 12/12 次 206；GitHub Pages 偶发 503 与上轮一致，raw 回退稳定。
- 发布：是。功能/下载站 commit `bd8bfcf`（含源码、下载站、校验文件与 README），已推送 `origin/main`；Release `v1.5.11`：https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.11
  - `StartPro-Launcher-1.5.11.zip`（105,005,061 B）SHA-256：d88d393fd643757d83bc6f7916b2a8b7d34facb32861ac6000ba0f4a7a05dfa4
  - `StartPro-Launcher-1.5.11-source.zip`（891,770 B）SHA-256：37fb8b092b3ada32f3427585f3958e6bcbec6f76238a0aceb4a668c5e2becd4e
  - `StartPro-Launcher-1.5.11-SHA256SUMS.txt`（197 B）
- 遗留/下轮优先：
  - 本轮发布后代码复核发现一个与新增版本隔离服务器列表相关的刷新问题（未改动已发布的 1.5.11）：`renderer/js/pages/more.js` 把服务器数据缓存在 `pd.serversData`，`mountServers` 仅在 `!pd.serversData` 时调用 `loadServers`；`state.pageData` 跨页面保留，版本切换处未清理该缓存。因此切换版本后再次进入「更多 → 服务器列表」，仍会显示旧版本的列表内容与 `servers.dat` 路径，需手动点刷新；下轮 1.5.12 优先改为在挂载时比对 `servers:context` 的 `versionId`/`gameDir` 与缓存上下文，不一致自动重载（并避免 `PCL.render` 触发循环），同时补充对应界面回归测试。
  - NeoForge 1.21.4（21.4.161）实机安装仍受 JDK 21 默认信任库 PKIX 与 `maven.neoforged.net` 503/超时阻塞，本轮未完成 NeoForge 实机安装验证（相关代码未改动）。
  - Windows 文件替换自更新未在真实 Windows Electron 实机验证；macOS 自动安装仅离线/模拟验证，未在真实 macOS 机器跑完整 GUI；分段 `.tmp` 跨进程恢复在源文件内容变化时仍依赖最终 SHA-256 校验兜底重下。
  - GitHub Pages 首页偶发 503（本轮 2/12），`update.json` 与 raw 回退稳定；属托管侧抖动。
- 本轮结束：2026-12-21 04:39（自 04:08:25 起实际迭代约 30–31 分钟，满足不少于 30 分钟约束）。遗留：切换版本后服务器列表缓存未自动刷新（下轮 1.5.12 优先修复）；NeoForge 1.21.4 实机安装受上游 503/JDK 信任库阻塞；Windows 文件替换自更新未在真实 Windows Electron 实机验证；macOS 自动安装仅离线/模拟验证；GitHub Pages 偶发 503 但 raw 回退正常。

### 1.5.12：更多页缓存自动刷新、切换目录清理旧版本与版本 ZIP 安全导出
- 改动：
  - `renderer/js/app.js`、`renderer/js/pages/select.js`（页面缓存失效）：
    - 新增 `PCL.syncGameDataCaches(prev, next)`：游戏目录变化时清理 `serversData`、`savesData`、`shotsData`、`versionDetail`、`vSettings`、`content` 并推进异步代次；仅版本变化时清理 `serversData` 并推进服务器加载代次。`PCL.saveSettings` 与版本选择页文件夹切换的 `refreshData` 均调用该函数。
  - `renderer/js/pages/more.js`（服务器/存档/截图自动刷新与竞态保护）：
    - `mountServers` 在已有缓存时调用 `verifyServersContext` 向 `API.servers.context()` 核对版本、隔离目录、实际 `servers.dat` 路径；上下文不一致才重载，并用 `_srvCtxChecking` 与 `_srvGen` 防止循环渲染及旧请求覆盖新结果，覆盖版本管理、启动、重命名、文件夹菜单等其他入口的切换。
    - `loadSaves`/`loadShots` 记录加载时的 `gameDir` 并在挂载时比对，目录不一致自动重载；加入 `_savesGen`/`_shotsGen` 代次，目录切换后旧请求结果不会写回，缩略图缓存只在同一游戏目录复用。
  - `main.js`、`renderer/js/api.js`（切换游戏目录清理失效版本）：
    - `settings:set` 在 `gameDir` 变更且补丁未显式携带 `version` 时，把旧目录的当前版本选择清空（与 `useGameFolder` 行为一致），避免全面检查/启动设置读到悬空版本；网页 Mock 同步该行为。
  - `core/packexport.js`、`main.js`、`scripts/packexport-test.js`（单版本 ZIP 安全导出）：
    - 新增并导出 `exportVersionZip({gameDir,versionId,outFile})`，`versions:export` 改用该函数。递归使用 `lstatSync` 跳过符号链接/失效链接；保留版本 JSON、客户端 jar、Mod、配置与 options，排除 `saves`、`logs`、`natives`、`crash-reports`、`.spl-trash` 以及任意 `*.log` 文件，修复旧 `addLocalFolder` 只排除 natives/logs、会把版本隔离存档打进“不含存档”备份的问题。
    - `scripts/packexport-test.js` 增至 18 项，新增版本 JSON/jar/Mods/config/options 包含断言、存档/日志/natives/崩溃报告/回收站排除断言、符号链接跳过断言及不存在版本报错断言。
  - 版本与文档：升级 **1.5.12**（`package.json`、`package-lock.json`、UA 版本、`main.js`、`renderer/index.html`、`README.md`）；重建 `StartPro-Web.html`（599,656 B，SHA-256 `76569ab2...b763f`）；`scripts/ui-smoke.js` 扩至 26 步，新增“服务器列表·切换版本自动刷新”“更多页·切换游戏目录自动刷新”（含旧版本选择清理），网页 Mock 的服务器上下文与列表随版本/目录动态变化。
- 验证：
  - 语法检查通过：源码、发行源码包解压副本、发行完整包解包 asar、从 1.5.11 真实暂存升级得到的 asar、暂存 asar 复跑副本全部 `node --check` 通过。
  - 14 组离线回归全部通过：config 21、crash 7、launch、installer 13、install 4、net 28、updater 14、saves 6、java 15、diagnostics、accounts 18、version 39、servers 23、packexport 18；在源码解压副本与暂存升级 asar 副本上各复跑一轮全部通过。
  - 界面回归：`ui-smoke.js` 26 步在桌面源码、源码包桌面页、发布前网页版、发行目录网页版、线上完整包内 `StartPro-Web.html` 均通过（每轮零 JS 异常）；新增两步输出 ok（2217ms / 3232ms）。
  - 真实网络 `--full` 自检：1.21.4 18.7 s、1.20.1 62.7 s、1.16.5 15.4 s、1.18.2 26.4 s、1.7.10 25.7 s、1.12.2 40.9 s，全部退出 0；1.16.5/1.18.2/1.20.1/1.21.4 的 Fabric 与 Modrinth 均通过，classpath 缺失均为 0。1.7.10/1.12.2 的 Fabric 元数据请求超时（旧版本身不在 Fabric 支持范围），启动链路仍退出 0；1.7.10 客户端 jar 大小 5,256,245 B 且 SHA-1 与官方 JSON 一致，自检脚本仍按 >10MB 打印“✗ 异常”，已记录为下轮测试脚本修复项。
  - 版本导出实测：对 1.21.4 真实版本目录导出 24,370,772 B / 3 条目（JSON+jar，无 logs/natives/saves），Fabric 版本 1,918 B / 2 条目；源码包重新执行 `build-web.js` 可复现相同 `StartPro-Web.html` 哈希。
  - 发布包与升级：`app.asar` 1,373,281 B、61 条目（含目录），SHA-256 `42fafc823154d55e402bc9e6b7ddd8e6137650f483bc87468daa5f158408cd4d`，与源码逐文件一致；完整包 105,336,598 B、源码包 894,721 B，`unzip -t` 无错误；下载后的完整包解压再比对 asar 与网页哈希一致，暂存 asar 14 组离线回归全通过。用 1.5.11 发布 asar 内更新器实测：`check` 0.844 s 得到 1.5.12（`hasUpdate=true`），`stageUpdate` 总计 7.878 s 完成下载、校验、解压，staging 内 asar 哈希/版本 1.5.12 与本地一致；1.5.12 自检 `hasUpdate=false`，1.5.11/1.5.9/1.5.8→1.5.12 均为 true。
  - 下载实测：官方直连 4.04 s / 105,336,598 B / 26.06 MB/s；gh-proxy 经 `core/net.downloadFile` 8.732 s / 11.50 MB/s / 32 次进度回调，SHA-256 正确、无 `.tmp`/`.tmp.json` 残留；同目标二次调用 156 ms 命中本地校验缓存，不发起网络请求；gh-proxy 源码包 1.80 s 哈希一致。
  - 线上核对：Pages 对 `f7ff146` 构建 `built`；首页 299,227 B 含 `LATEST RELEASE · 1.5.12`、`下载 1.5.12`、当前版本卡片与两项 SHA-256，旧 1.5.11 下载链接与旧哈希残留 0；`update.json`、`SHA256SUMS.txt`、raw 清单与仓库一致；无头 Chromium 标题正常且无未捕获 JS 错误；Release 页面与三附件均 200/206，服务端 SHA-256 摘要与本地一致（完整包 `6465fc31…`、源码包 `2f1f2a41…`、校验文件 `c6bfe478…`）。
  - 发布后线上轮询（05:24–05:37 多条）：首页在 22 轮中 21 次 200、1 次 503 随后恢复；`update.json`、`SHA256SUMS.txt`、raw 清单均 200 且为 1.5.12；Release 附件范围请求均 206；Pages 偶发 503 与上轮一致，raw 回退稳定。
- 发布：是。功能/下载站 commit `f7ff146`，已推送 `origin/main`；Release `v1.5.12`：https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.12
  - `StartPro-Launcher-1.5.12.zip`（105,336,598 B）SHA-256：6465fc31aa9bce511a579cd4011688b1b0230d99b91525af4f0fa311b2963a89
  - `StartPro-Launcher-1.5.12-source.zip`（894,721 B）SHA-256：2f1f2a415d6e1cbab68a3c6d11173c69f9a375ec519ae27d9b54941417475a27
  - `StartPro-Launcher-1.5.12-SHA256SUMS.txt`（197 B）SHA-256：c6bfe4783f30cb9adc1860284890a22e142fa38d81206c8f85cc00bdbc13cd1e
- 遗留/下轮优先：
  - `scripts/selftest.js` 自检输出仍有两处误导：客户端 jar 用 `>10MB` 判断，1.7.10 的 5.26 MB 官方 jar 被标成“✗ 异常”；Java 选择用 `major===need || major>=need` 自行判断，1.7.10/1.16.5 需要 Java 8 时把 Java 21 显示为“找到匹配”，实际启动路径已正确使用 `pickJavaFor`/`javaFits`。下轮可改用共享 `pickBestJava` 并取消体积阈值或用 jar 校验结果。
  - 1.7.10/1.12.2 自检在 Fabric 步骤仍请求旧版本不受支持的 Fabric 接口并等待超时；下轮可让 `selftest` 对不支持版本跳过 Fabric 或缩短超时。
  - NeoForge 1.21.4 实机安装仍受 JDK 信任库 PKIX 与上游 503 阻塞；Windows 文件替换式自更新未在真实 Windows Electron 实机验证；macOS 自动安装仅离线/模拟验证；分段 `.tmp` 在源内容变化时依赖最终 SHA-256 兜底。
  - GitHub Pages 首页/清单偶发 503（本轮 1/22），raw 回退稳定；属托管侧抖动。
- 本轮结束：2026-12-21 05:37（自 05:06:49 起实际迭代约 30–31 分钟，满足不少于 30 分钟约束）。

### 1.5.13：内容文件夹管理修复、截断客户端 jar 修复与发行包依赖补全
- 改动：
  - `core/content.js`（带版本号/点号资源包与光影包文件夹管理）：
    - 修复资源包/光影包目录名以 `.版本号` 或 `.字母` 结尾（如 `Fresh Animations 1.9`、`BSL 8.3.6`）时被 `assertName` 误按不支持的文件扩展名拒绝，导致界面能看到条目但无法单独启用、禁用或删除的问题。
    - `assertName(kind, name, isDir)` 增加实际条目类型参数；`assertEntry` 先 `lstat` 判断条目类型，文件夹只校验 `allowDirs` 与路径安全，文件才校验扩展名；同时拒绝含 NUL 的名称、保留路径穿越/重名冲突/不存在条目等校验。`list` 去掉重复的 `statSync` 调用。
    - 新增 `scripts/content-test.js` 23 项：覆盖带版本号/点号资源包与光影包文件夹单文件/批量启停删除、资源包 zip 与 Mod jar 元数据读取、重复 modId 提示、重名冲突、非目录类型、非法名称与路径穿越拒绝。
  - `core/repair.js`、`core/launch.js`（客户端 jar 完整性修复与启动前校验）：
    - `clientJarTarget` 沿继承链回溯到声明 `downloads.client` 的版本，只有非空且大小与官方清单一致的 jar 才视为完整；缺失、0 字节或截断时返回该声明版本目录下的规范路径与官方清单，Fabric/Forge 继承版本会补全底座 jar；无官方清单的自建/整合包版本仅要求非空，不再用固定体积阈值误判。
    - `checkLaunchFiles` 将 0 字节客户端 jar 视为缺失（`missingClient=true`），启动前拦下并提示到「检查并修复」，不再放行必然失败的启动。
    - 新增 `scripts/repair-test.js` 16 项：用本机临时 HTTP 服务模拟下载，覆盖缺失、0 字节、截断、完整缓存不重复下载、继承版本底座 jar 修复、自建版本空/非空 jar 等场景。
  - `core/launch.js`、`main.js`、`scripts/launch-test.js`（JVM/游戏参数容错解析）：
    - 用状态机 `splitArgLine` 替换正则解析：支持单/双引号包裹空格、相邻引号拼接、反斜杠路径和仅转义引号本身；未闭合引号或仅引号不再抛出 `TypeError`/产生 `null.map`，也不会静默吞掉后续参数。导出 `splitArgLine` 并在 `effectiveLaunch` 中复用，`launch-test.js` 增加 4 项解析边界回归。
  - 发行包关键修复（`resources/app.asar`）：
    - 1.5.12 的发行 asar 只打了 61 个条目，遗漏生产依赖 `node_modules/adm-zip`；脱离开发环境后 `core/updater`、`core/curseforge`、`core/packexport` 等 `require` 直接 `MODULE_NOT_FOUND`，导致真实用户完整包的更新检查、CurseForge、版本修复、版本导出与整合包相关功能失败。核对 1.5.10/1.5.11 发行 asar 均为 85 条目且包含 adm-zip，确认是 1.5.12 打包回归。
    - 1.5.13 将 `adm-zip@0.5.16` 完整打入 `app.asar`（85 条目，1,501,855 B，SHA-256 `757a7b4a...6184354e`）；解包 asar 后在 `env -u NODE_PATH` 下 29 个核心模块全部可加载，16 组离线回归全部通过，并实测内容管理读取 Mod 元数据与嵌套依赖解析正常。
  - 自检脚本（`scripts/selftest.js`，解决 1.5.12 记录的遗留项）：
    - 客户端 jar 不再用 `>10MB` 阈值，改为与合并版本 JSON 的官方 `downloads.client.sha1` 比对（自建/整合包无清单时只要求非空），1.7.10 的 5.0MB 官方 jar 现在正确显示“SHA-1 与官方清单一致”。
    - Java 匹配改用 `pickBestJava` 共享兼容规则：1.16.5/1.7.10/1.12.2 正确显示“缺少兼容 Java 8（启动时会按设置自动安装）”，1.17+/1.18.2/1.20.1/1.21.4 显示兼容 Java 21，不再把 Java 21 错标为匹配 Java 8。
    - Fabric 步骤先调用 `fabric.listGameVersions()`，对不在官方支持列表的 1.7.10/1.12.2 直接跳过，不再请求不受支持的 profile 等超时；完整自检耗时由约 25.7 s / 40.9 s 降至 7.7 s / 8.6 s。
  - 界面回归与文档：`renderer/js/api.js` 网页 Mock 的资源包种子改为带目录标记的 `Fresh Animations 1.9`，`scripts/ui-smoke.js` 在「版本设置页」步骤内实际点击该文件夹的禁用/启用按钮并断言 `.disabled` 与恢复原名（仍为 26 步）；`package.json` 增加 `test:content`、`test:repair`；自检脚本与 README 功能表同步更新。
  - 版本与文档：升级 **1.5.13**（`package.json`、`package-lock.json`、`core/{accounts,curseforge,diagnostics,modrinth,net}.js` UA、`main.js`、`renderer/index.html`、`README.md`）；重建 `StartPro-Web.html`（599,710 B，SHA-256 `9e3cbcbe...f4520808f`）；`运行说明.txt` 同步为 1.5.13 压缩包名；下载站 `index.html`、`update.json`、`SHA256SUMS.txt`、`README.md` 同步为 1.5.13 并更新新版本日志卡与两项哈希（完整包 `1aded571...`、源码包 `5179c7b6...`）。
- 验证：
  - 语法检查通过：源码、线上 Release 源码包解压副本、发行完整包与线上暂存更新包解包后的 `app.asar` 副本全部 `node --check` 通过。
  - 16 组离线回归全部通过：config 21、crash 7、launch（新增 4 项参数解析）、installer 13、install 4、net 28、updater 14、saves 6、java 15、diagnostics、accounts 18、version 39、servers 23、packexport 18、content 23、repair 16；在源码解压副本、发行 asar 解包副本（不设置 `NODE_PATH`）与线上镜像下载的源码包解压副本上各复跑一轮全部通过。
  - 界面回归：`ui-smoke.js` 26 步在桌面源码（最终版本号下复跑）、发布前单文件网页版、线上更新包内的 `StartPro-Web.html` 均通过且零 JS 异常；合并后的「版本设置页」步骤耗时 4.2 s，包含带版本号资源包文件夹禁用/启用断言。
  - 真实网络 `--full` 自检（全新目录，6 个代表版本）：1.21.4 19.2 s、1.16.5 19.7 s、1.18.2 25.2 s、1.7.10 7.7 s、1.12.2 8.6 s、1.20.1 60.4 s，全部退出 0；六个版本客户端 jar 的 SHA-1 均与官方清单一致；Fabric 在 1.16.5/1.18.2/1.20.1/1.21.4 安装通过、classpath 正常，在 1.7.10/1.12.2 正确跳过；Modrinth 与启动链路均通过。
  - 真实修复实测：复制 1.7.10 已安装版本后将客户端 jar 截为 0 字节，`checkLaunchFiles` 返回 `ok=false, missingClient=true`；`repairVersion` 3.05 s 仅补全 client 1 项，jar 恢复为 5,256,245 B、SHA-1 `e80d9b3b...`，启动前检查恢复 `ok=true`。真实 1.21.4 与 1.21.4-Fabric 0.20.1 版本检查均为完整，执行修复 `totalFixed=0, errors=0`，无误报或重复下载。
  - 发布包与升级链路：完整包 `StartPro-Launcher-1.5.13.zip`（105,009,075 B，SHA-256 `1aded571...`）、源码包（903,145 B，SHA-256 `5179c7b6...`）、校验文件（197 B，SHA-256 `9076b201...`）均 `unzip -t` 无错误，顶层结构与 1.5.12 一致；解包 asar 与源码逐文件一致，`StartPro-Web.html` 与 `adm-zip@0.5.16` 均随包携带；从线上镜像下载的源码包解压执行 `build-web.js` 可复现相同网页哈希。
  - 真实更新器实测（解包 asar，`env -u NODE_PATH`）：1.5.13 自身 `check` 0.913 s 得 `hasUpdate=false`，把当前版本设为 1.5.12 时 0.189 s 得 `hasUpdate=true`；`stageUpdate` 7.802 s 下载/校验/解压 105,009,075 B（29 次进度），暂存 `resources/app.asar` 与本地 SHA-256 一致、网页哈希一致，暂存 asar 脱离 `NODE_PATH` 可解析 adm-zip 并自检 `hasUpdate=false`。1.5.11 发行 asar 脱离 `NODE_PATH` 实测 `check` 3.735 s 得 1.5.13、`stageUpdate` 4.760 s 成功暂存同哈希 asar。复现 1.5.12 发行 asar 脱离 `NODE_PATH` 加载更新器确为 `MODULE_NOT_FOUND: adm-zip`，加外部 `NODE_PATH` 后可识别 1.5.13——说明 1.5.12 完整包无法内置自动更新，用户需手动下载 1.5.13，1.5.13 起恢复完整功能。
  - 下载实测：gh-proxy 镜像经 `core/net.downloadFile` 下载完整包 8.749 s / 11.45 MB/s / 32 次进度回调，二次调用 167 ms 命中缓存，SHA-256 正确且无 `.tmp`/`.tmp.json` 残留；官方直链 2.477 s / 40.43 MB/s / 16 次进度回调，无残留；镜像下载线上源码包 2.243 s，哈希校验通过。
  - 线上核对：GitHub Pages 对 `7ab6112` 构建 `built`；线上首页 301,546 B（无头 Chromium dump 301,590 B），含 `LATEST RELEASE · 1.5.13`、`下载 1.5.13`、当前版本日志卡与两项新 SHA-256，旧 `v1.5.12` 下载链接和旧哈希残留均为 0；无头 Chromium 标题正常、无未捕获 JS 错误；线上 `update.json`、raw 清单、`SHA256SUMS.txt` 与仓库一致（`SHA256SUMS.txt` 曾遇到一次 Pages 代理超时文本，重试后逐字节一致）；Release `v1.5.13` 非 draft/非 prerelease，三个附件 `uploaded`，GitHub 服务端 digest 与本地 SHA-256 完全一致，范围请求均 206、完整请求均 200。
  - 发布后线上轮询（06:25–06:41，共 28 轮常规轮询）：首页 28/28 次 200；`update.json` 27/28 次 200（06:28:17 一次 503 后恢复）；`SHA256SUMS.txt` 26/28 次 200（06:31:54、06:40:41 各一次 503 后恢复；另 06:25 首次抓取遇到一次 Pages 代理超时文本，立即重试逐字节一致）；Release 附件范围请求 28/28 次 206；raw 清单 28/28 次 200。GitHub Pages 偶发 503 与历史一致，raw 回退稳定。
- 发布：是。功能/下载站 commit `7ab6112`（含源码、下载站、校验文件与 README），已推送 `origin/main`；Release `v1.5.13`：https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.13
  - `StartPro-Launcher-1.5.13.zip`（105,009,075 B）SHA-256：1aded571c01d5df4ef643836e2271dfd901dea01915d6557a4682ff4e5177cc1
  - `StartPro-Launcher-1.5.13-source.zip`（903,145 B）SHA-256：5179c7b638610b3a4dfb04ff5fe1eae8d2bf10418e1104a7f280ecd64b3973a0
  - `StartPro-Launcher-1.5.13-SHA256SUMS.txt`（197 B）SHA-256：9076b2014939b1d9275badc05af403a94d17cf47d4b027999f4fc5b7ef93b76a
- 遗留/下轮优先：
  - **1.5.12 完整包内置自动更新不可用**：因缺少 `adm-zip`，1.5.12 用户无法在启动器内检查/安装 1.5.13，需手动下载 1.5.13 完整包覆盖；1.5.13 已修复并实测可更新。后续发布打包必须继续把 `node_modules/adm-zip` 打入 `app.asar`（1.5.10/1.5.11 与 1.5.13 为 85 条目），建议下轮补入可重复的发行打包/解包依赖检查脚本，防止再次遗漏。
  - **启动并发与取消时序（代码复核发现，未改动已发布版本）**：`main.js` 的 `launch:start` 仅在入口检查 `runningGame`，但 `runningGame` 在账号校验、文件检查、Java 自动安装等多个 `await` 之后才赋值，IPC 被并发调用时多个启动流程可能同时通过检查并各起一个游戏进程；`launch:stop` 在自动安装 Java 期间只置全局 `launchCancel=true`，不会中止正在进行的下载，且下一次 `launch:start` 会立即把 `launchCancel` 复位为 false，导致被取消的旧流程可能继续启动。下轮优先改为每次启动独立代次/取消令牌并在整个流程期间维护 in-flight 状态，取消时同步中止对应下载任务，并补主进程流程回归测试。
  - 历史未完成验证项保持不变：NeoForge 1.21.4（21.4.161）实机安装受 JDK 21 默认信任库 PKIX 与 `maven.neoforged.net` 503/超时阻塞，仅离线 mock；Windows 文件替换式自更新未在真实 Windows Electron 实机验证；macOS 自动安装仅路径/命令模拟与离线测试；分段 `.tmp` 跨进程恢复在源文件内容变化时仍依赖最终 SHA-256 兜底重下。
  - GitHub Pages 偶发 503/代理超时（本轮 `update.json` 1 次、`SHA256SUMS.txt` 2 次 503 与首轮一次代理超时，均随后恢复；首页 28/28 次 200），Release 附件 206 与 raw 回退稳定；属托管侧抖动。
  - `core/launch.js` 的 `checkLaunchFiles` 对客户端 jar 仍有两次 `statSync`（无功能影响，可下次顺手合并）；继承版本若子版本目录存在独立且内容合法的 jar，`clientJarTarget` 以底座官方大小判定时可能额外下载一次底座 jar，但不覆盖子版本 jar，不影响启动。
- 本轮结束：2026-12-21 06:42（自 2026-12-21 06:11:19 起实际迭代约 30–31 分钟，满足不少于 30 分钟约束）。


### 1.5.14：启动并发互斥、可取消的自动安装与发行包完整性校验
- 改动：
  - `core/launch-session.js`（新增）、`main.js`（启动并发门闩与单次取消令牌）：
    - 新增 `LaunchGate` / `LaunchSession`：同一时间只允许一个启动流程处于准备阶段，游戏已运行时重复启动抛 `GAME_RUNNING`（“游戏已经在运行”），启动准备阶段并发调用抛 `LAUNCH_IN_PROGRESS`（“游戏正在启动中，请稍候”），不会同时拉起多个游戏进程，也不会替换或中断第一个流程。
    - 每次启动拥有独立 `AbortController` 与 `onCancel` 钩子；`cancel()` 幂等并触发注册的回调，`check()` 在已取消时抛带 `LAUNCH_CANCELLED` 码的“已取消启动”，旧流程的取消状态不会污染下一次启动。`markRunning` / `clearRunning` 校验 session 归属，旧流程退出或失败不会误清新启动/新游戏的运行状态；`finish()` 只释放当前 session 的门闩。
    - `main.js` 移除全局 `launchCancel`，`launch:start` 全程使用当前 session 的取消检查；`launch:stop` 取消当前准备中的 session，游戏进程已创建时再结束进程；`launch:status` 增加 `starting` 与 `versionId`（仍保留 `running`）。
    - `makeTask` 增加 `cancel()`：只中止该任务对应的 AbortController；自动安装 Java 期间 `launch:stop` 通过 `session.onCancel(() => task.cancel())` 同步取消任务，任务面板收到 `task:done cancelled:true`。启动流程中下载层抛出的 `TASK_CANCELLED`（包括全局任务取消）统一收敛为 `LAUNCH_CANCELLED` / “已取消启动”，被取消的旧流程不会继续启动游戏。
    - `isVersionBusy(id)` 统一判断启动准备中（`launchGate.active.versionId`）或运行中（`runningVersionId`），准备阶段同样禁止删除、重命名、修复该版本，避免与启动流程互相踩文件。
  - `core/net.js`（独立 AbortSignal 取消支持，保留原有全局任务取消）：
    - `isCancelled(signal)` / `throwIfCancelled(signal)` / `reqSignal(timeout, extraSignal)` 支持附加上下文信号；`fetchJson`、`fetchText`、`probeRemote`、`downloadSegmented`、`downloadOnce`、`downloadFileImpl` 均接收可选 `signal`，分段请求与单连接请求将该信号合并进 fetch 的 AbortSignal。
    - 取消时立即中止分段所有分块与单连接传输、不进入重试，清理 `.tmp`、`.tmp.json` 与目标残片；落盘改名前的取消检查避免“已经取消仍写出文件”。全局 `cancelControllers` 机制保持不变，`cancelAllActive()` / `task:cancel` 旧路径仍有效；独立信号取消不会让其他并发下载被误伤。
  - `core/java.js`、`core/authlib.js`（自动安装/外置登录组件下载可随启动取消）：
    - `javaPackage(major, { signal })` 与 `installJava(major, { signal })` 在请求 Adoptium、下载、解压后、探测前后检查取消，并将 `signal` 传入 `fetchJson` / `downloadFile`；下载取消时由下载层清理临时文件，解压阶段取消失败会清理半成品目录并保留下载包。
    - `latestMeta(mirror, { signal })` 与 `ensureInjector(rootDir, mirror, onProgress, { signal })` 透传取消信号，取消错误不再被备用源循环吞掉，并清理未完成文件；`main.js` 准备外置登录时传入 session 信号。
  - `scripts/verify-release.js`（新增，防 1.5.12 漏打运行时依赖回归）：
    - 读取发行目录 `resources/app.asar` 或 asar 文件：检查 `main.js`、`preload.js`、`package.json`、`renderer/index.html` 与全部 `core/*.js` 存在且与源码一致；检查 `package.json` 声明的每个生产依赖都实际打进 asar，且版本与 `package-lock.json` 一致；解包到临时目录后在 `env -u NODE_PATH` 的干净环境逐个 `require` 全部 core 模块并加载 `adm-zip`；源码版本一致时比对发行目录 `StartPro-Web.html` 与源码构建产物的 SHA-256。
    - 对历史 1.5.12 发行包运行可准确报出 `adm-zip 缺失` 与解包加载失败；对 1.5.14 发行目录 14/14 通过。
  - `core/launch.js`：合并 `checkLaunchFiles` 对客户端 jar 的两次 `statSync` 为一次（解决 1.5.13 遗留清理项）。
  - 测试与脚本：
    - 新增 `scripts/launch-session-test.js`（20 项）：并行启动拒绝、取消幂等与钩子、延迟注册取消钩子、旧取消不污染新启动、运行进程归属、运行中拒绝启动、过期 `finish` 不释放新门闩等。
    - 新增 `scripts/main-launch-test.js`（18 项，最小 Electron/Java/Launch 桩加载真实 `main.js`）：并发 `launch:start` 拒绝、准备阶段 `versions:delete/rename/repair` 拒绝、准备阶段取消返回“已取消启动”且不拉起进程、取消后立即重启成功、运行/退出状态清理、自动安装 Java 期间取消防抖信号并让任务面板标记已取消、取消后可立即重试、空闲停止安全。
    - `scripts/net-test.js` 从 28 项扩至 33 项：独立信号取消单连接、独立信号取消分段下载并清理临时文件/元数据且不重试、fetchJson 独立取消失败重试、原有全局任务取消与取消后恢复下载；`scripts/java-test.js` 从 15 项扩至 17 项：下载途中取消立即中止并清理临时文件、已提前取消的信号在请求前拒绝。
    - `package.json` 增加 `test:session`、`test:main`、`verify:release` 脚本；README 与 `运行说明.txt` 同步功能说明、目录结构、测试命令与 1.5.14 包名。
  - 版本与下载站：升级 **1.5.14**（`package.json`、`package-lock.json`、UA 版本、`main.js`、`renderer/index.html`、`README.md`、`运行说明.txt`）；重建 `StartPro-Web.html`（599,710 B，SHA-256 `0ca66f4b276121c357c2a8b76bf1b36ae22cb85ea50017cc7f562ee702ba93d4`）；下载站 `index.html`、`update.json`、`SHA256SUMS.txt`、`README.md` 同步 1.5.14，新增当前版本日志卡并把 1.5.13 标为「版本回顾」。
- 验证：
  - 语法检查通过：源码全部 JS（含 4 个新增脚本）、发行完整包解包产物、暂存升级包解包 asar 副本均 `node --check` 通过。
  - 18 组离线回归全部通过：config 21、crash 7、launch（含参数解析/日志/文件检查）、installer 13、install 4、net 33、updater 14、saves 6、java 17、diagnostics、accounts 18、version 39、servers 23、packexport 18、content 23、repair 16、launch-session 20、main-launch 18；在源码目录与发行 asar 解包副本（`env -u NODE_PATH`）各复跑一轮全部通过。
  - 界面回归：`ui-smoke.js` 26 步在桌面源码与发布前单文件 `StartPro-Web.html` 均通过且零 JS 异常。
  - 真实网络 `--full` 自检（发行 asar 解包副本，全新目录）：1.21.4 用时 62.3 s 退出 0；936 个版本清单、客户端 27.0 MB SHA-1 与官方一致、classpath 71 项缺失 0、Java 21 兼容、Fabric 0.20.1 安装、Modrinth 搜索与启动链路均通过；启动参数品牌版本为 1.5.14。
  - 真实 Java 自动安装取消实测（发行 asar 副本）：解析阶段取消在 663 ms 返回 `TASK_CANCELLED`；下载阶段（198 MB Temurin 安装包）在 1800 ms 触发取消后 86 ms（总 1886 ms）返回 `TASK_CANCELLED`，取消前进度为 32,768 / 207,869,899 字节，`java/downloads` 无残留文件。
  - 发行包与校验：`resources/app.asar` 1,513,413 B、86 条目（含 `core/launch-session.js` 与 `node_modules/adm-zip@0.5.18` 共 23 个依赖条目），SHA-256 `df2db59070861ad2aa6a4a8062bd47467425351a5add9024c49a740ffef4916f`；`verify-release.js` 对发行目录与暂存升级目录均 14/14 通过；完整包 105,012,878 B（SHA-256 `42a0a4bba9ac5b33c2737f95af26d05f3cb6bd0e0f029b6645596fb6fe563124`）、源码包 917,536 B（SHA-256 `8003f491aaef82135751c522dc5233853a90cf2583a4e67425f22932197aa97a`）、校验文件 197 B（SHA-256 `578623e8aba2eee653c939ce7eab32384cff8ead49f87c755b4d7d4b2c739c38`）均 `unzip -t` 无错误；完整包解压后 asar/网页哈希与发行目录一致；源码包含新增模块与测试，镜像下载源码包 SHA-256 一致且 `build-web.js` 可复现 `0ca66f4b...`。
  - 更新链路实测（1.5.13 发行 asar 解包后 `env -u NODE_PATH`，仅使用包内 adm-zip 0.5.16）：1.5.14 自身 `check` 1,211 ms 得 `hasUpdate=false`；以当前版本 1.5.13 检查 555 ms 得 `hasUpdate=true, version=1.5.14, sha256=42a0a4bb...`；`stageUpdate` 8,392 ms 完成下载/校验/解压（25 次进度回调，105,012,878 B），暂存 `resources/app.asar` 与 `StartPro-Web.html` 哈希均与本地一致；暂存 asar 解包后自检 `hasUpdate=false`（2,862 ms）且 `verify-release.js` 14/14 通过。
  - 线上核对：GitHub Pages 对 `b81c9cd` 构建 `built`；Release `v1.5.14` 非 draft/非 prerelease，三个附件均为 `uploaded`，GitHub 服务端 SHA-256 摘要与本地一致，范围请求返回 206；线上首页 303,545 B 含 `LATEST RELEASE · 1.5.14`、`下载 1.5.14`、新日志卡与两项新 SHA-256，旧 `v1.5.13` 下载链接与旧哈希残留均为 0；无头 Chromium 可正常渲染页面并读取标题与当前版本；线上 `update.json`、`SHA256SUMS.txt`、raw 清单与仓库逐字节一致。
  - 发布后线上巡检（07:27:45–07:40:57，共 28 轮）：首页 26/28 次 200（07:32:03 一次 503、07:37:50 一次请求超时）；`update.json` 22/28 次 200（4 次 503：07:29:22、07:34:13、07:34:38、07:35:26；2 次超时：07:37:16、07:37:50）；`SHA256SUMS.txt` 24/28 次 200（3 次 503：07:28:37、07:29:48、07:39:33；1 次超时：07:37:50）；Release 附件范围请求 26/28 次 206（2 次超时：07:35:53、07:36:35）；raw 清单 27/28 次 200（1 次超时：07:30:17）。07:37 前后出现一轮较集中的网络超时/503，随后均恢复；07:41:28 最终复核首页、`update.json`、`SHA256SUMS.txt`、raw 清单全部 200 且内容与仓库一致。属 GitHub Pages / Release CDN 偶发抖动，raw 回退仍最稳定。
- 发布：是。功能/下载站 commit `b81c9cd`（含源码、测试、校验脚本、下载站与 README），已推送 `origin/main`；Release `v1.5.14`：https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.14
  - `StartPro-Launcher-1.5.14.zip`（105,012,878 B）SHA-256：42a0a4bba9ac5b33c2737f95af26d05f3cb6bd0e0f029b6645596fb6fe563124
  - `StartPro-Launcher-1.5.14-source.zip`（917,536 B）SHA-256：8003f491aaef82135751c522dc5233853a90cf2583a4e67425f22932197aa97a
  - `StartPro-Launcher-1.5.14-SHA256SUMS.txt`（197 B）SHA-256：578623e8aba2eee653c939ce7eab32384cff8ead49f87c755b4d7d4b2c739c38
- 遗留/下轮优先：
  - 准备阶段取消的响应边界：`ensureAccountToken` 的微软 refresh token 网络请求暂未接入启动取消信号，若恰在续期请求期间取消，需要等该请求返回后流程才收尾；另外被取消的旧流程尚未收尾前立即再次点击启动仍会收到“正在启动中，请稍候”，可在 `LaunchGate.begin` 支持安全接管已取消 session 并给账号续期加 signal。
  - `downloadFile` 的同目标并发合并（`inflightDownloads`）会复用已有 Promise，后到调用方传入的独立 `signal` 目前不会中止已开始的下载；单启动流程内不影响，后续可增加按调用方等待/取消机制。
  - 继承版本若子版本目录存在独立且内容合法的 jar，`clientJarTarget` 仍可能额外下载一次底座 jar（不覆盖子版本 jar，不影响启动）；1.5.13 遗留的 `checkLaunchFiles` 重复 `statSync` 本轮已合并。
  - 历史未完成验证项保持不变：NeoForge 1.21.4（21.4.161）实机安装受 JDK 21 默认信任库 PKIX 与 `maven.neoforged.net` 503/超时阻塞，仅离线 mock；Windows 文件替换式自更新未在真实 Windows Electron 实机验证；macOS 自动安装仅路径/命令模拟与离线测试；分段 `.tmp` 跨进程恢复在源文件内容变化时仍依赖最终 SHA-256 兜底重下。
  - GitHub Pages / Release CDN 偶发 503 与超时（本轮 28 轮巡检中首页/清单/附件各有 1–6 次异常，07:37 前后集中出现后恢复），raw 回退稳定；属托管侧网络抖动。
- 本轮结束：2026-12-21 07:42（自 2026-12-21 07:10:08 起实际迭代约 31–32 分钟，满足不少于 30 分钟约束）。


### 1.5.15：启动取消安全接管、按调用方取消的共享下载与客户端 jar 统一解析
- 改动：
  - `core/launch-session.js`（取消后安全接管）：`LaunchGate.begin` 仍对 `running` 抛 `GAME_RUNNING`、对未取消的 `active` 抛 `LAUNCH_IN_PROGRESS`；当 `active` 已取消（`isCancelled()`）时允许新启动 session 直接接管门闩，旧流程仍受 `markRunning` / `clearRunning` / `finish` 的 session 归属校验约束，不能登记运行进程、清掉新运行状态或释放新门闩。
  - `core/accounts.js`、`main.js`（微软账号续期接入启动取消信号）：新增 `cancelledRequestError`、`throwIfAborted`、`requestSignal`（合并 20 秒超时与调用方 signal）、`fetchWithSignal`、`readJsonWithSignal`；`postJson`、`completeMicrosoft`、`refreshMicrosoft` 支持 `{ signal }`，取消统一抛 `TASK_CANCELLED`；`ensureAccountToken(acc, { signal })` 透传信号并在完成后检查取消；`launch:start` 调用时传入 `session.signal`，外层 catch 将 `TASK_CANCELLED` 或 `session.isCancelled()` 统一收敛为 `LAUNCH_CANCELLED` / 已取消启动。
  - `main.js`（旧任务取消控制器不再误伤新下载）：`makeTask.cancel` 在 `controller.abort()` 后立即 `net.removeCancelController(controller)`，避免旧启动流程的取消控制器残留，导致取消后立即重启的新下载被 `net.isCancelled()` 误判；`task.done` 仍按 `controller.signal.aborted` 与失败结果标记 `cancelled`。
  - `core/net.js`（同目标并发下载按调用方取消）：重写 `downloadFile` / `inflightDownloads`，新增 `attachDownloadSubscriber`，每个调用方独立订阅并保留自己的 `signal` 与 `onProgress`；单个调用方取消只拒绝自己，共享下载与其他调用方继续；只有最后一个调用方取消时才 `controller.abort()`，并等待 `entry.jobDone` 清理完成后再拒绝该调用方；`entry` 以 `running` / `cancelling` / `settled` 保留在 map 直到底层 `downloadFileImpl` 落定，新调用方遇到 `cancelling` 会等 `jobDone` 后递归重试，避免旧清理删除新 `.tmp`。
  - `core/java.js`（Java 安装可取消与同目录串行）：`runExtract` / `untar` 支持 signal，中止时 kill 子进程并抛 `TASK_CANCELLED`；`unzip(zipFile, target, opts)` 透传 signal 并在回退 adm-zip 前后检查取消；`installJava` 外壳增加 `installSlots` / `waitInstallSlot` / `acquireInstallSlot`，同一 root + Java 大版本目录串行，旧取消安装清理完成后再开始新安装；原实现改为 `installJavaUnlocked`；`probeJava` 等步骤前后保持取消检查。
  - `core/authlib.js`（取消清理竞态）：`ensureInjector` 的 catch 遇到 `TASK_CANCELLED` 直接抛出，不再额外 `fs.unlink(file)`，避免旧取消流程删除取消后立即重试的新启动刚下载好的同名 jar。
  - `core/clientjar.js`（新增）、`core/repair.js`、`core/launch.js`（客户端 jar 解析统一）：`inspectClientJar(versionId, gameDir)` 沿 `inheritsFrom` 链（最多 8 层）从子版本到继承版本查找客户端 jar；跳过 0 字节 jar；若存在官方 `downloads.client.size` 且候选 jar 大小不同，则用 `isZipFile` 检查尾部 EOCD（读取最多 65,557 字节尾部，要求 `0x06054b50` 且注释长度恰好到文件末尾）确认为有效 ZIP 才视为独立/修改版 jar，否则跳过并回退底座 jar；返回 `{ ok, path, existingPath, client }`。`repair.clientJarTarget` 返回 `{ ok, path, client }`；`launch.resolveClientJar` 返回 `info.existingPath || null`。修复子版本目录 0 字节或截断 jar 遮蔽完整底座 jar、导致启动与修复判断不一致的问题，独立有效子 jar 直接复用而不再额外下载底座。
  - 测试与脚本：
    - `scripts/launch-session-test.js` 20 → 24 项：覆盖取消旧流程未收尾时直接接管、接管后仍拒绝并发、旧流程不能登记运行进程或释放新门闩、新流程正常登记运行并释放门闩。
    - `scripts/main-launch-test.js` 18 → 23 项：取消后 `net.isCancelled()===false`、Java 取消后立即重启接管、旧流程收尾不清新状态、微软续期取消信号与旧流程未收尾时接管重启、续期取消后停止状态干净；加载真实 `main.js` 前包装 `accounts.refreshMicrosoft` 用于注入与记录 signal。
    - `scripts/accounts-test.js` 18 → 21 项：`refreshMicrosoft` 合并取消信号并立即中止、`completeMicrosoft` 中途取消停止后续步骤、预取消不发起请求；`scripts/net-test.js` 33 → 37 项：后到调用方取消不影响共享下载、首个调用方取消后其他调用方继续、全部取消后中止清理且立即重试成功、已取消调用方加入运行任务立即失败且不影响原任务；`scripts/java-test.js` 17 → 19 项：`extractZip` 预取消拒绝且不创建目录、取消旧安装后立即重装同版本等待清理并成功；`scripts/repair-test.js` 16 → 22 项：独立有效子 jar 直接复用、子版本 0 字节 jar 不遮蔽底座且修复补全底座、子版本截断 jar 跳过残片复用底座、不额外下载；`scripts/diagnostics-test.js` 改用合法最小 ZIP 与匹配清单大小。
    - 新增 `scripts/authlib-test.js`（4 项）：本地 HTTP + 替换全局 fetch 元数据，验证 injector 下载 / SHA-256 / 缓存、取消下载并立即重试同版本不被旧 unlink 误删且等待清理、`latestMeta` 预取消；`package.json` 增加 `test:authlib`。
    - README、`运行说明.txt` 同步 1.5.15 功能说明、目录结构、测试命令与版本号。
  - 版本与下载站：升级 **1.5.15**（`package.json`、`package-lock.json`、各 UA 版本、`main.js`、`renderer/index.html`、`README.md`、`运行说明.txt`）；重建 `StartPro-Web.html`（599,710 B，SHA-256 `2fde6557dec5140fa9665f7f03517e84ad49a0eb6f0aac00383f245877e47039`）；下载站 `index.html`、`update.json`、`SHA256SUMS.txt`、`README.md` 同步 1.5.15，新增当前版本日志卡与 1.5.14 版本回顾卡。
- 验证：
  - 语法检查通过：源码全部 JS `node --check` 通过；发行 asar 解包副本可加载全部 31 个 core 模块与 adm-zip；源码包解压后结构/版本/新增文件检查通过。
  - 19 组离线回归全部通过：config 21、crash 7、launch、installer 13、install 4、net 37、updater 14、saves 6、java 19、diagnostics、accounts 21、version 39、servers 23、packexport 18、content 23、repair 22、launch-session 24、main-launch 23、authlib 4；在源码目录与发行 asar 解包副本（`env -u NODE_PATH`）各完整复跑一轮全部通过；另对 launch-session / main-launch / net / java / repair / authlib / accounts 连续重复 3 轮全部通过。
  - 界面回归：`ui-smoke.js` 26 步在桌面源码与 `StartPro-Web.html` 均通过且无 JS 异常；线上页面无头 Chromium 标题为「StartPro Launcher · 官方下载站」，包含 `LATEST RELEASE · 1.5.15` 与 `下载 1.5.15`。
  - 发行包与校验：`resources/app.asar` 1,523,332 B、87 条目（含新增 `core/clientjar.js` 及 `node_modules/adm-zip@0.5.18` 共 23 个依赖条目），SHA-256 `82b25550cf9361c1114fd649260b461aaed3ec8c14ee81743675db40baafa6ff`；`verify-release.js` 14/14 通过；完整包与源码包 `unzip -t` 均无错误，完整包解压后 asar 与 `StartPro-Web.html` 哈希与发行目录一致；源码包不含 `node_modules`，含 `core/clientjar.js` 与 `scripts/authlib-test.js`，解压复跑 net / launch-session / main-launch / repair / authlib 均通过。
  - 真实网络 `--full` 自检（发行 asar 解包副本，`env -u NODE_PATH`，全新目录）：1.21.4 用时 32.6 s、1.20.1 用时 85.1 s，均退出 0；客户端 SHA-1 与官方清单一致、classpath 缺失 0、Java 兼容选择、Fabric 安装、Modrinth 搜索与启动链路全部通过，启动参数品牌版本为 1.5.15。
  - 更新链路实测（1.5.14 发行 asar 解包后 `env -u NODE_PATH`，仅用包内 adm-zip）：以 1.5.14 身份 `check` 首次 11,111 ms 发现新版本 1.5.15（遇 Pages 抖动重试），再次检查 601 ms 确认 `hasUpdate=true`、清单 SHA-256 与本地一致；`stageUpdate` 10,096 ms 完成下载/校验/解压（28 次进度回调，105,015,835 B），暂存 `resources/app.asar` SHA-256 `82b25550...` 与 `StartPro-Web.html` `2fde6557...` 均与发行目录一致。
  - 线上核对：Release `v1.5.15` 非 draft / 非 prerelease，三个附件均为 `uploaded`，GitHub 服务端 SHA-256 digest 与本地一致，tag 指向功能 commit `a763831`；GitHub Pages 对 `8e0fd1c` 构建 `built`；线上 `index.html`、`update.json`、`SHA256SUMS.txt` 与仓库逐字节一致，旧 `v1.5.14` 下载链接与哈希残留为 0；Release 附件范围请求返回 206。
  - 发布后线上巡检（08:17:51–08:33:02，共 20 轮）：首页 17/20 次 200（第 3 轮超时、第 8/9 轮 503）；`update.json` 17/20 次 200（第 3 轮超时、第 17 轮 503）；`SHA256SUMS.txt` 18/20 次 200（第 5 轮超时、第 18 轮 503）；raw 清单 20/20 次 200；Release 附件范围请求 20/20 次 206。08:33:52 最终复核首页、`update.json`、`SHA256SUMS.txt` 全部 200 且与仓库逐字节一致，raw 200、附件 206，Pages 构建 `built`。属 GitHub Pages 托管侧偶发抖动，raw 回退稳定。
- 发布：是。功能 commit `a763831`、下载站同步 commit `8e0fd1c` 均已推送 `origin/main`；Release `v1.5.15`：https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.15
  - `StartPro-Launcher-1.5.15.zip`（105,015,835 B）SHA-256：abd6faa85ba24be050539ef03a3857b87ad639c7928f3068755fc7ff3d86d33c
  - `StartPro-Launcher-1.5.15-source.zip`（927,936 B）SHA-256：c579022a0fbc2bc27b0477c3732413f259d329cd074cbfe52c05ff7a6bc6d2bf
  - `StartPro-Launcher-1.5.15-SHA256SUMS.txt`（197 B）SHA-256：d1ced092c5e913f052d67c6e245ca48fd26a5b5bbc0b5b8d9c85e6ca18dcbdaa
- 遗留/下轮优先：
  - **全局任务取消后的清理窗口（本轮代码复核确认，未改动已发布版本）**：`core/net.js` 的 `cancelAllActive()` 只 abort 各 controller，不立即从 `cancelControllers` 移除；旧任务收尾调用 `makeTask.done` 之前 `isCancelled()` 仍为 true，`reqSignal` 也会拼入已中止信号。实测：`addCancelController` → `cancelAllActive()` 后 `isCancelled()` 为 true，立即调用 `downloadFile` 直接以 `TASK_CANCELLED` 失败，`removeCancelController` 后才恢复 false。用户取消旧任务后立刻开始新下载/JSON 请求，在旧任务 done 前存在短暂误取消窗口；下轮可改为在 `cancelAllActive` 中安全移除已中止 controller（并确保进行中的请求凭已捕获 signal 仍能中止），补主进程/网络回归测试。
  - `core/clientjar.js` 的 `isZipFile` 目前只校验尾部 EOCD 签名与注释长度，理论上可被恰好以 `PK\x05\x06` + 合法尾长结尾的随机损坏文件误判；下轮可进一步核对中央目录偏移/条目数，并增加伪造尾用例。
  - 1.5.14 两项遗留已解决：微软续期已接入取消 signal、已取消旧流程可安全接管；同目标并发下载已支持按调用方取消；独立有效子版本 jar 直接复用，不再额外下载底座。
  - 历史未完成验证项保持不变：NeoForge 1.21.4（21.4.161）实机安装受 JDK 21 默认信任库 PKIX 与 `maven.neoforged.net` 503/超时阻塞，仅离线 mock；Windows 文件替换式自更新未在真实 Windows Electron 实机验证；macOS 自动安装仅路径/命令模拟与离线测试；分段 `.tmp` 跨进程恢复在源文件内容变化时仍依赖最终 SHA-256 兜底重下。
  - GitHub Pages 偶发 503/超时（本轮 20 轮巡检中首页 3 次、`update.json` 3 次、`SHA256SUMS.txt` 2 次异常，随后均恢复），raw 回退 20/20 稳定；属托管侧网络抖动。
- 本轮结束：2026-12-21 08:35（自 2026-12-21 08:00:26 起实际迭代约 34–35 分钟，满足不少于 30 分钟约束）。

### 1.5.16：取消作用域隔离与客户端 jar ZIP 结构校验
- 改动：
  - `core/net.js`（全局任务取消不再污染新任务）：引入基于 `AsyncLocalStorage` 的取消作用域，每次 IPC 调用和顶层网络调用拥有独立控制器集合；`cancelAllActive()` 在 abort 后立即把已中止控制器从全局 `cancelControllers` 移除，旧调用链仍通过自身作用域识别取消并清理，新调用链立即恢复正常；`makeTask.cancel` / `removeCancelController` 仍只影响全局集合，作用域保留已取消引用直到旧处理结束；`downloadFile` 在入口先判断当前作用域是否已取消，遇到同目标仍在运行但所属控制器已中止的旧共享下载时等待 `jobDone` 后以新作用域重试，避免加入注定失败的旧任务或撞上旧 `.tmp` 清理；`fetchJson`、`fetchText`、`downloadFile`、`pool`、`probeRemote`、`downloadSegmented`、`downloadOnce` 均经 `withCancelScope` 包装，兼容非 IPC 调用的快照语义。
  - `main.js`（IPC 调用隔离）：`registerIpc` 内统一通过 `handle(channel, fn)` 注册全部 130 个 IPC 处理器，每次调用用 `net.runInCancelScope` 建立独立作用域，异步链与定时器自动继承；取消旧任务后紧接着启动的新任务不会看到旧已中止控制器，旧任务收尾仍能识别取消。
  - `core/clientjar.js`（ZIP 结构校验加固）：`isZipFile` 除匹配尾部 EOCD 签名与注释长度外，新增 `validateZipStructure` 核对单卷磁盘号、条目数一致、中央目录紧邻 EOCD、中央目录大小/条目数边界、逐项中央目录签名与可变长度字段推进、首尾条目本地文件头签名与偏移边界；最多检查 16 个候选 EOCD，ZIP64 哨兵值保守判为无效并回退底座 jar；读取失败/越界/损坏均安全返回 false。
  - 测试更新：
    - `scripts/net-test.js` 37 → 40 项：`cancelAllActive` 立即移除控制器且旧下载仍被中止清理、紧接着新下载成功；同目标旧共享下载取消清理期间新任务等待后重下成功；旧取消作用域内后续 `fetchJson` 继续返回 `TASK_CANCELLED`，外部新作用域下载不受影响。
    - `scripts/main-launch-test.js` 23 → 25 项：真实 `main.js` 的 `java:download` 任务在 `task:cancel` 后全局清理立即完成，旧任务在自身作用域内以已取消结束，紧接着新开的 Java 任务立即执行并成功、两次 `task:done` 状态正确；`javaStub` 增加按作用域真实轮询 `net.isCancelled()` 的任务模式。
    - `scripts/repair-test.js` 22 → 27 项：新增多条目合规 ZIP/标准空 ZIP/伪造 EOCD 尾部校验，截断、损坏中央目录签名、错误条目数拒绝；子版本伪造尾部残片不冒充独立 jar、回退底座并在修复时补全；子版本结构合规多条目独立 jar 直接复用且不额外下载。
    - README、`运行说明.txt` 同步 1.5.16 版本号、功能表、测试数量与命令说明。
  - 版本与下载站：升级 **1.5.16**（`package.json`、`package-lock.json`、各 UA 版本、`main.js`、`renderer/index.html`、`README.md`、`运行说明.txt`）；重建 `StartPro-Web.html`（599,710 B，SHA-256 `6232dbab5dded5e7cfee9be0b58338d2a7b68fd92e4966999faac8e2ddd2ca56`）；下载站 `index.html`、`update.json`、`SHA256SUMS.txt` 同步 1.5.16，新增当前版本日志卡并将 1.5.15 改为版本回顾，旧 1.5.15 下载链接与哈希残留清零。
- 验证：
  - 语法检查通过：源码 main.js / preload.js / core / scripts / renderer 全部 JS `node --check` 通过。
  - 19 组离线回归全部通过：config 21、crash 7、launch、installer 13、install 4、net 40、updater 14、saves 6、java 19、diagnostics、accounts 21、version 39、servers 23、packexport 18、content 23、repair 27、launch-session 24、main-launch 25、authlib 4；源码目录与发行 asar 解包副本（`env -u NODE_PATH`）各完整复跑一轮全部通过；关键 7 组（net / main-launch / repair / authlib / java / launch-session / accounts）连续 3 轮全部通过，另 main-launch 追加 3 轮、net 追加 2 轮全部通过。
  - 界面回归：`ui-smoke.js` 26 步在桌面源码与 `StartPro-Web.html` 均通过且无 JS 异常（页面状态 select、versions 5、toasts 0）。
  - 发行包与校验：`resources/app.asar` 1,527,692 B、87 条目（31 个 core 模块 + `node_modules/adm-zip@0.5.18` 23 条目），SHA-256 `8fdd22162fd4840a84c551ffad613184edd8944625c5af75a38d5a773078ade9`；`verify-release.js` 14/14 通过（发行目录与完整包解压目录各一次）；完整包/源码包 `unzip -t` 无错误，完整包解压后的 asar 与 `StartPro-Web.html` 哈希与发行目录一致；源码包不含 `node_modules`，版本为 1.5.16，解压复跑 net / main-launch / repair / authlib / launch-session 均通过且 `build-web.js` 重建产物与仓库逐字节一致。
  - 真实网络 `--full` 自检（发行 asar 解包副本，`env -u NODE_PATH`，全新目录）：1.21.4 用时 22.8 s、1.20.1 用时 111.6 s，均退出 0；客户端 SHA-1 与官方清单一致、classpath 缺失 0、Java 兼容选择、Fabric 安装、Modrinth 搜索与启动链路全部通过，启动参数品牌版本 1.5.16。另用真实 1.21.4（28,335,587 B）与 1.20.1（23,028,853 B）官方客户端 jar 及 Fabric 合并版本验证 `inspectClientJar` / `isZipFile` 均通过。
  - 更新链路实测（1.5.15 发行 asar 解包后 `env -u NODE_PATH`）：以 1.5.15 身份 `check` 首次 11,050 ms 发现 1.5.16，再次检查 822 ms 确认 `hasUpdate=true`、清单 SHA-256 与发行包一致；`stageUpdate` 16,972 ms 完成下载/校验/解压（31 次进度回调，105,374,282 B），暂存 `resources/app.asar`、`StartPro-Web.html`、`README.md`、`运行说明.txt` 经 SHA-256 / `cmp` 核对与 1.5.16 发行目录及源码逐字节一致。
  - 线上核对：Release `v1.5.16` 非 draft / 非 prerelease（published_at `2026-12-21T01:11:23Z`），三个附件均 `uploaded`，GitHub 服务端 SHA-256 digest 与本地一致（完整包 `d08959...`、源码包 `a0934e...`、校验文件 `a4a10a...`），tag 指向功能 commit `6ed54053d282669ff4f7bdad175937f3774dd4eb`；Pages 对 `997d0bf` 构建 `built`；线上 `index.html`、`update.json`、`SHA256SUMS.txt` 与仓库逐字节一致，raw 清单一致，旧 v1.5.15 下载链接与哈希残留 0；无头 Chromium 抓取线上页标题「StartPro Launcher · 官方下载站」，含 `LATEST RELEASE · 1.5.16` 与当前版本日志卡；Release 源码包与校验文件下载后与本地逐字节一致，完整包由 1.5.15 更新链路按清单 SHA-256 校验通过，附件范围请求返回 206。
  - 发布后线上巡检：09:13:03–09:22:04 共 20 轮：首页 17/20 次 200（第 5/9/14 轮 503）；`update.json` 20/20 次 200；`SHA256SUMS.txt` 18/20 次 200（第 7/20 轮 503）；raw 清单 19/20 次 200（第 1 轮超时 000，其余恢复）；Release 附件范围请求 19/20 次 206（第 1 轮跟随重定向返回 302，其余均 206）。09:26:51 最终复核首页、`update.json`、`SHA256SUMS.txt`、raw 全部 200 且与仓库逐字节一致，附件范围请求 206，Pages 构建 `built`（`997d0bf`）；最终复核见本轮结束前记录。
- 发布：是。功能 commit `6ed5405`、下载站同步 commit `997d0bf` 均已推送 `origin/main`；Release `v1.5.16`：https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.16
  - `StartPro-Launcher-1.5.16.zip`（105,374,282 B）SHA-256：d08959e21e81c14da0d18e771193b31ce9d45b7287baa08289623e1cd12f0f15
  - `StartPro-Launcher-1.5.16-source.zip`（931,443 B）SHA-256：a0934e73426425c1cf2c61ce7488f2ef3531285b6823943e26466782bd7414d3
  - `StartPro-Launcher-1.5.16-SHA256SUMS.txt`（197 B）SHA-256：a4a10a4d7e482267f285dcc886ca81882b789088fc200e0f0eb062d5b35cd3af
- 遗留/下轮优先：
  - 1.5.15 两项遗留已解决：`cancelAllActive()` 立即移除已中止控制器并配合调用作用域保证旧流程继续取消；`isZipFile` 已升级为中央目录结构与首尾本地文件头校验，伪造 EOCD 尾部/损坏中央目录回归通过。
  - ZIP 校验边界：当前仅接受标准单卷 ZIP，ZIP64 哨兵、分卷、中央目录与 EOCD 之间带归档数字签名/额外记录的非常规 ZIP 会保守判无效并回退底座 jar；官方 1.21.4/1.20.1 客户端 jar 与多条目普通独立 jar 实测通过，后续如遇到特殊打包的独立修改 jar 再扩展 ZIP64/额外记录解析；当前只核验首尾本地文件头，理论上仍可构造极小概率同时满足中央目录与首尾签名的伪造文件，下轮低优先可扩展为全量本地文件头边界抽检。
  - 历史未完成验证项保持不变：NeoForge 1.21.4（21.4.161）实机安装受 JDK 21 默认信任库 PKIX 与 `maven.neoforged.net` 503/超时阻塞，仅离线 mock；Windows 文件替换式自更新未在真实 Windows Electron 实机验证；macOS 自动安装仅路径/命令模拟与离线测试；分段 `.tmp` 跨进程恢复在源文件内容变化时仍依赖最终 SHA-256 兜底重下。
  - GitHub Pages 偶发 503/超时，raw 回退稳定；属托管侧网络抖动。
- 本轮结束：2026-12-21 09:27（自 2026-12-21 08:56:45 起实际迭代约 30–31 分钟，满足不少于 30 分钟约束）。

### 1.5.17：启动前旧版 natives 自愈、更新包续传与服务器索引修复

- 改动：
  - `core/install.js` / `core/launch.js` / `core/diagnostics.js`（旧版 natives 启动兼容）：抽出共享的 `nativeArtifact(lib)` 统一按当前系统/架构选择 natives 分类器 jar，安装、修复、启动前检查、全面检查与启动准备共用同一判定；`launchGame` 在构建启动参数前调用 `prepareNatives(versionId, gameDir)`，当版本存在旧版 `natives` 分类器时自动从分类器 jar 解压缺失的本地库（`.dll` / `.so` / `.dylib` / `.jnilib`），并写入 `.spl-natives.json` 标记记录来源 jar 大小/修改时间与解压文件清单，来源未变且文件完整时二次启动直接复用、不重复解压；只有新临时目录解压成功后才清理旧本地库，避免解压失败破坏原本可用的 natives；准备结果或失败原因写入启动日志，便于排查。
  - `core/launch.js`（启动前检查）：`checkLaunchFiles` 除客户端 jar 与普通依赖库外，同步核对当前系统所需的 natives 分类器 jar，缺失时在启动前直接列入 `missingLibraries` 并提示修复，不再等到游戏启动后抛 `UnsatisfiedLinkError`。
  - `core/diagnostics.js`（全面检查）：依赖库检查同步纳入 natives 分类器 jar，重复条目按唯一文件路径去重，统计分母改为实际检查文件数。
  - `core/updater.js`（更新包下载加速与续传）：`check` 解析并保留清单中的更新包 `size`（缺省或非法回退 0）；`downloadUpdate` 把清单大小与 SHA-256 直接传给 `downloadFile`，已知大小时跳过 1 字节探测，完整 `.tmp` 在大小与 SHA-256 校验通过后直接复用，未完成残片从断点续传，损坏残片丢弃重下；下载层已完成 SHA-256 校验后不再二次整包哈希。
  - `core/servers.js`（服务器列表数据完整性）：新增 `readServersRaw` 读取 `servers.dat` 原始数组，`isValidServer` 过滤空/异常地址但保留原始索引；增删改均基于原始数组定位并原样保留中间异常条目，修复过滤异常条目后索引前移、界面修改/删除误改其他服务器的问题。
  - `core/clientjar.js`（ZIP 校验补全）：`readExact` 改为循环读取避免短读；`validateZipStructure` 从只核对首尾本地文件头扩展为逐项核对所有中央目录条目的本地文件头签名、固定头长度及文件名/扩展区边界。
  - 测试更新：
    - `scripts/launch-test.js` 新增 6 项（共 40 项）：启动前检查识别缺失的 natives 分类器 jar、补齐后通过；`prepareNatives` 首次解压、完整时标记缓存复用、本地库被删后自动恢复；真实 `launchGame` 启动旧版时自动补齐缺失 natives 并写日志。
    - `scripts/updater-test.js` 14 → 17 项：清单 `size` 解析与缺省回退；完整更新包 `.tmp` 校验后 0 次网络请求直接复用；同大小但 SHA-256 不符的残片丢弃并重新下载。
    - `scripts/repair-test.js` 27 → 28 项：三条目 ZIP 中间条目本地文件头签名损坏或文件名长度越界被拒绝。
    - `scripts/servers-test.js` 23 → 25 项：异常条目被过滤但保留原始索引；按原始索引删除只移除目标服务器并保留第一台与中间条目位置。
    - `scripts/diagnostics-test.js` 新增旧版 natives 分类器 jar 缺失识别断言。
    - README（源码与站点根）、`运行说明.txt` 同步 1.5.17 版本号、功能说明、测试数量与命令。
  - 版本与下载站：升级 **1.5.17**（`package.json`、`package-lock.json`、各 UA 版本、`main.js`、`renderer/index.html`、`README.md`、`运行说明.txt`）；重建 `StartPro-Web.html`（599,710 B，SHA-256 `9459e8b3c916081a81e3eee7ad691dc80c72bc37c0b3d08d47e79b6409f3ec8c`）；下载站 `index.html`、`update.json`（新增 `size` 字段）、`SHA256SUMS.txt` 同步 1.5.17，新增当前版本日志卡并将 1.5.16 改为版本回顾，旧 v1.5.16 下载链接与哈希残留清零。
- 验证：
  - 语法检查通过：源码 main.js / preload.js / core / scripts / renderer 全部 JS `node --check` 通过。
  - 19 组离线回归全部通过：config 21、crash 7、launch 40、installer 13、install 4、net 40、updater 17、saves 6、java 19、diagnostics、accounts 21、version 39、servers 25、packexport 18、content 23、repair 28、launch-session 24、main-launch 25、authlib 4；源码目录与发行 asar 解包副本（`env -u NODE_PATH`）各完整复跑一轮全部通过；源码包解压后复跑 net / main-launch / repair / authlib / launch-session / launch 全部通过。
  - 界面回归：`ui-smoke.js` 26 步在桌面源码与 `StartPro-Web.html` 均通过且无 JS 异常（页面状态 select、versions 5、toasts 0）。
  - 发行包与校验：`resources/app.asar` 1,533,952 B、87 条目（31 个 core 模块 + `node_modules/adm-zip@0.5.18` 23 条目），SHA-256 `e3dcbe14381ac1e654b1e55aba8f5fe88835ba69041d1d10d8271adab6bc6625`；`verify-release.js` 14/14 通过（发行目录与完整包解压目录各一次）；完整包/源码包 `unzip -t` 无错误，源码包不含 `node_modules`，版本为 1.5.17，`build-web.js` 重建产物与仓库逐字节一致。
  - 真实网络自检（发行 asar 解包副本，`env -u NODE_PATH`，全新目录）：1.21.4 `--full` 首次运行在 4041 个资源已下载完成后因 `com.nimbusds:lang-tag:1.7` `fetch failed` 中断（当时复核 BMCLAPI 跳转镜像超时、官方源 200，属网络瞬断），全新目录重跑通过，用时 63.6 s；1.20.1 `--full` 用时 56.2 s；1.7.10（跳过资源）用时 49.6 s，日志出现 `[StartPro] 已准备 6 个本地库（natives）`，客户端 jar SHA-1 与官方清单一致、classpath 缺失 0、Fabric / Modrinth / 启动链路均通过。
  - 更新链路实测：1.5.17 发行 asar 解包副本 `check` 首次 5,950 ms 发现 1.5.17（`size=105,377,638`、`hasUpdate=true`、清单 SHA-256 一致），再次检查 7,530 ms；`stageUpdate` 从再次检查算起约 5.9 s 完成下载/校验/解压，暂存 `resources/app.asar`、`StartPro-Web.html`、`README.md`、`运行说明.txt` 与 1.5.17 发行目录逐字节一致。另用 1.5.16 发行 asar 解包副本实测旧版更新链路：`check` 4,623 ms 识别 1.5.17（忽略新增 `size` 字段），`stageUpdate` 累计 9,213 ms 完成，暂存 asar 与 Web 均与 1.5.17 发行目录逐字节一致。
  - 线上核对：Release `v1.5.17` 非 draft / 非 prerelease（published_at `2026-12-21T02:08:56Z`），三个附件均 `uploaded`，GitHub 服务端 SHA-256 digest 与本地一致（完整包 `fa495a...`、源码包 `93cff2...`、校验文件 `ab40b0...`），tag 指向功能 commit `d15fde34fbb9e6e7d2b0be737548ac4f72800f87`；Pages 构建状态 `built`；线上 `index.html`、`update.json`、`SHA256SUMS.txt` 与仓库逐字节一致（校验文件首次偶发 503，重试后 200 一致），raw 清单一致，旧 v1.5.16 下载链接与哈希残留 0；无头 Chromium 抓取线上页标题「StartPro Launcher · 官方下载站」，含 `LATEST RELEASE · 1.5.17`、`下载 1.5.17`、当前版本 1.5.17 日志卡；Release 源码包与校验文件下载后与本地逐字节一致，完整包由新旧两代更新链路按清单校验通过，附件范围请求返回 206。
  - 发布后线上巡检：10:13:49–10:22:58 共 11 轮：首页 9/11 次 200（1 次 503、1 次超时 000）；`update.json` 7/11 次 200（1 次 503、3 次超时 000）；`SHA256SUMS.txt` 8/11 次 200（2 次 503、1 次超时 000）；raw 清单 10/11 次 200（1 次超时 000）；Release 附件范围请求 10/11 次 206（1 次超时 000）；10:24:38–10:25:33 带重试最终复核：首页（第 2 次）与 `SHA256SUMS.txt`（第 4 次，前 3 次 503）返回 200 且与仓库逐字节一致，`update.json`、raw 清单与附件范围请求均首次通过（200 / 206），Pages 构建 `built`，工作区干净且 `main` 与 `origin/main` 同步
- 发布：是。功能 commit `d15fde3`、下载站同步 commit `817b7cf` 均已推送 `origin/main`；Release `v1.5.17`：https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.17
  - `StartPro-Launcher-1.5.17.zip`（105,377,638 B）SHA-256：fa495aa3e36c2c71b256ad4d6cbf43ca44d48cddd30697b3fdd6ac813958719d
  - `StartPro-Launcher-1.5.17-source.zip`（941,689 B）SHA-256：93cff2247713d6abaeb39dc04d3a2ed38aafeb58cf35d379ca534791c07f79ad
  - `StartPro-Launcher-1.5.17-SHA256SUMS.txt`（197 B）SHA-256：ab40b0fc2acf85a22a0bf8da0ba995e72523dc192a08de210d666fa55f5b7626
- 遗留/下轮优先：
  - 1.5.16 两项遗留已解决：`isZipFile` 已扩展为逐项核对全部本地文件头签名与边界；官方客户端的标准 ZIP 校验保持通过。ZIP64、分卷、中央目录与 EOCD 之间带额外记录的特殊 ZIP 仍保守判无效并回退底座 jar，后续遇到特殊独立修改 jar 再扩展。
  - 新装旧版首次启动时 `prepareNatives` 会再解压一次并写入标记（安装阶段已解压但未写标记），二次启动起直接复用；1.7.10 实测日志确认了这一次补齐。下轮低优先可让安装流程共用标记写入逻辑，省掉首次启动的一次重复解压。
  - 更新清单新增的 `size` 需与实际附件保持一致；若未来清单写错大小，下载层会按大小不符报错，下轮可增加大小失配时自动重新探测的兜底。
  - 历史未完成验证项保持不变：NeoForge 1.21.4（21.4.161）实机安装受 JDK 21 默认信任库 PKIX 与 `maven.neoforged.net` 503/超时阻塞，仅离线 mock；Windows 文件替换式自更新未在真实 Windows Electron 实机验证；macOS 自动安装仅路径/命令模拟与离线测试；分段 `.tmp` 跨进程恢复在源文件内容变化时仍依赖最终 SHA-256 兜底重下。
  - GitHub Pages 偶发 503/超时（本轮巡检出现首页/校验文件/附件请求超时，随后恢复；新装 1.21.4 自检也遇到一次官方依赖库网络瞬断），raw 回退稳定；属托管/网络侧抖动。
- 本轮结束：2026-12-21 10:26（自 2026-12-21 09:54:10 起实际迭代约 31–32 分钟，满足不少于 30 分钟约束）。

### 1.5.18：共享 natives 准备与标记、架构规则修复、更新清单大小失配自动重探

- 改动：
  - 旧版 natives 统一准备与共享标记：把启动前准备的 natives 逻辑从 `core/launch.js` 抽到 `core/install.js`（新增 `collectNativeJars`、`nativesSignature`、`prepareNativesFromLibraries`、`prepareNatives`），安装、修复、启动前准备共用同一套解压与 `.spl-natives.json`（v1 格式保持兼容）标记逻辑。安装流程不再在每个依赖库 worker 里并发解压，而是在依赖库全部就绪后统一解压到临时目录、成功后再替换旧本地库并写标记；新装旧版首次启动直接命中标记，不再重复解压。修复流程不再只对刚下载的分类器 jar 逐个解压，而是统一调用共享准备逻辑：即使分类器 jar 完好，natives 目录缺失或本地库被误删也会补回，`fixed.natives` 只统计实际补回（原先缺失或大小不符）的文件数并计入 `totalFixed`，桌面端与网页端修复结果文案同步显示「本地库 N」。`prepareNativesFromLibraries` 额外返回 `restored` 供修复统计，启动日志与既有行为不变。
  - 依赖库规则架构精确匹配：`archName()` 现在返回 x86_64 / x86 / arm64 / arm32（及未知架构原名），新增 `archMatches()` 兼容 amd64/x64、i386/i686、aarch64、arm 等别名；修复 `rulesAllow()` 把 `os.arch: "x86"` 规则误套到 x64、以及 ARM 设备被误判为 x86 的问题。无 adm-zip 时的 `unzip` 降级命令补充 `*.jnilib`，与 adm-zip 路径和 `NATIVE_FILE_RE` 一致。
  - 更新清单大小失配兜底：`core/net.js` 在已知期望大小且 Range 探测到远端总长不一致时立即抛出 `size mismatch`，避免按错误大小空跑分段；`core/updater.js` 的 `downloadUpdate` 遇到大小/SHA-256 失配或 416 时自动去掉大小提示重新探测并重下一次，仍强制校验 SHA-256。清单 `size` 偏大或偏小均可恢复下载。
  - 测试与文档：`scripts/install-test.js` 4→7 项（架构规则、安装即解压并写标记、首次启动复用标记）；`scripts/launch-test.js` 40→41 项（共享标记与 `restored` 统计）；`scripts/net-test.js` 40→41 项（探测大小不一致立即失败且不落盘）；`scripts/repair-test.js` 28→31 项（分类器 jar 完好时补回本地库、误删后只补文件不重下 jar、jar 缺失时补下载并解压后复用共享标记；测试 ZIP helper 补全 CRC 以便 adm-zip 与系统 unzip 行为一致）；`scripts/updater-test.js` 17→19 项（清单 size 偏大/偏小自动重探完成暂存）。README（`source/README.md` 与仓库根 `README.md`）、`运行说明.txt` 同步 1.5.18 版本号、功能说明与测试数量。
- 验证：
  - 语法检查：`core`、`scripts`、`main.js`、`preload.js` 全部 `node --check` 通过。
  - 离线回归：19 组测试在源码目录与发行 asar 解包副本（`env -u NODE_PATH`）各完整通过一轮：diagnostics、updater 19、net 41、launch 41、config 21、crash 7、installer 13、install 7、saves 6、java 19、accounts 21、version 39、servers 25、packexport 18、content 23、repair 31、authlib 4、launch-session 24、main-launch 25。
  - 界面回归：`ui-smoke.js` 26 步在桌面源码与 `StartPro-Web.html` 均通过且无 JS 异常（页面状态 select、running=false、versions=5、toasts=0）。
  - 发行包与校验：`resources/app.asar` 1,537,737 B、87 条目（31 个 core 模块 + `node_modules/adm-zip@0.5.18` 23 条目），SHA-256 `afaedbcf287c79261c44a5b45e85a4d18ec38bc3e72170aa6b4d0990fce1441d`；`StartPro-Web.html` 599,778 B、SHA-256 `d12a2f72b68bb2d96fc648413792e15ef6ba5e4f0431109846ff29e393dee648`；`verify-release.js` 14/14 在发行目录与完整包解压副本各通过一次；完整包/源码包 `unzip -t` 无错误，源码包含 95 个文件、947,124 B、不含 `node_modules`，解压版本 1.5.18，`build-web.js` 重建产物与仓库逐字节一致；源码包解压后复跑 net / main-launch / repair / authlib / launch-session / launch 全部通过。
  - 真实网络自检（发行 asar 解包副本，`env -u NODE_PATH`，全新目录）：1.21.4 `--full` 20.7 s 通过；1.20.1 `--full` 126.8 s 通过；1.7.10（跳过资源）6.5 s 通过，natives 目录生成 6 个 `.so` 与 `.spl-natives.json`，启动日志无「已准备 N 个本地库（natives）」，确认安装阶段写入的标记在首次启动直接复用。客户端 jar SHA-1 与官方清单一致、classpath 缺失 0、Fabric / Modrinth / 启动链路均通过。
  - 更新链路实测：1.5.18 发行 asar 解包副本 `check` 2,342 ms 读到 1.5.18（`size=105,379,172`、清单 SHA-256 一致、`hasUpdate=false`），`stageUpdate` 8,348 ms（累计 10,690 ms），暂存 `resources/app.asar`、`StartPro-Web.html`、`README.md`、`运行说明.txt` 与发行目录逐字节一致。旧版 1.5.17 发行 asar 解包副本 `check` 2,768 ms 识别 1.5.18（`hasUpdate=true`），`stageUpdate` 5,935 ms（累计 8,703 ms），暂存四个文件与 1.5.18 发行目录逐字节一致。
  - 线上核对：Release `v1.5.18` 非 draft / 非 prerelease（published_at `2026-12-21T03:14:43Z`，本地 11:14:43），三个附件均 `uploaded`，GitHub 服务端 SHA-256 digest 与本地一致（完整包 `98594c...`、源码包 `23b972...`、校验文件 `ebeb54...`），tag 指向功能 commit `58afb904971d811ee94c71b108ab5c07002f57ca`；Pages 构建状态 `built`（commit `b7cadb1dfc4098f59f54b931c54165fd2107ceab`）；线上 `index.html`（308,820 B）、`update.json`（1,025 B）、`SHA256SUMS.txt`（197 B）与仓库逐字节一致（首次首页与校验文件偶发 503，重试后 200 一致），raw 清单一致，Release 源码包与校验文件下载后与本地逐字节一致，附件范围请求返回 206；无头 Chromium 抓取线上页标题「StartPro Launcher · 官方下载站」，含 `LATEST RELEASE · 1.5.18`、`下载 1.5.18`、当前版本 1.5.18 日志卡与 1.5.17 版本回顾卡。
  - 发布后线上巡检：11:17:46–11:30:29 共 12 轮：首页 10/12 次 200（1 次 超时 000、1 次 503）；`update.json` 11/12 次 200（1 次 503）；`SHA256SUMS.txt` 8/12 次 200（1 次 超时 000、3 次 503）；raw 清单 11/12 次 200（1 次 超时 000）；Release 附件范围请求 11/12 次 206（1 次 超时 000）；11:30:58–11:31:38 带重试最终复核：首页首次 503、重试后 200 且与仓库逐字节一致，`update.json`、`SHA256SUMS.txt`、raw 清单与 Release 附件范围请求均首次通过（200 / 206），Pages 构建 `built`（commit `b7cadb1`），工作区干净且 `main` 与 `origin/main` 同步
- 发布：是。功能 commit `58afb90`、下载站同步 commit `b7cadb1` 均已推送 `origin/main`；Release `v1.5.18`：https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.18
  - `StartPro-Launcher-1.5.18.zip`（105,379,172 B）SHA-256：98594c5c72b433718288587787f8af1b426103244628d8380ea8431118abde68
  - `StartPro-Launcher-1.5.18-source.zip`（947,124 B）SHA-256：23b97252628f3099cf084db8972bdcaecf113fac77ae35a30cf68d8e1d1e4e99
  - `StartPro-Launcher-1.5.18-SHA256SUMS.txt`（197 B）SHA-256：ebeb54ccdec9be9eed03e4f651e8255048571bd9d0d8ca75f70ad078eec2bb6e
- 遗留/下轮优先：
  - 1.5.17 两项遗留已解决：安装阶段已写入共享标记，1.7.10 实测首次启动不再重复解压；更新清单 `size` 写错时自动去大小重探并重下一次，SHA-256 仍强制校验。
  - ZIP64、分卷、中央目录与 EOCD 之间带额外记录的特殊 ZIP 仍保守判无效并回退底座 jar，后续遇到特殊独立修改 jar 再扩展。
  - 历史未完成验证项保持不变：NeoForge 1.21.4（21.4.161）实机安装受 JDK 21 默认信任库 PKIX 与 `maven.neoforged.net` 503/超时阻塞，仅离线 mock；Windows 文件替换式自更新未在真实 Windows Electron 实机验证；macOS 自动安装仅路径/命令模拟与离线测试；分段 `.tmp` 跨进程恢复在源文件内容变化时仍依赖最终 SHA-256 兜底重下。
  - GitHub Pages 偶发 503/超时（本轮发布后首轮巡检与首次核对均遇到首页/校验文件 503，重试后恢复），raw 回退稳定；属托管/网络侧抖动。
- 本轮结束：2026-12-21 11:32（自 2026-12-21 11:00:23 起实际迭代约 31–32 分钟，满足不少于 30 分钟约束）。

### 1.5.19：服务器列表索引、窗口模式与资源包下载修复

- 改动：
  - 服务器列表原始索引：`renderer/js/pages/more.js` 新增 `serverRawIndex()` / `serverByIndex()`，服务器行按钮的 `data-index` 与编辑/删除查找统一使用后端返回的 `servers.dat` 原始索引。修复 1.5.17 后端过滤空地址等异常条目后、界面仍用可见下标导致异常条目后的服务器点编辑打开“添加服务器”、保存提示不存在或删除误命中其他条目的问题；正常列表与带异常条目的列表均可编辑/删除目标服务器。
  - 全局游戏窗口模式：`main.js` 的 `effectiveLaunch` 现在真正区分全局 `windowMode`：默认大小固定 854×480，选择自定义才使用保存的 `gameWidth/gameHeight`；版本设置 `windowMode:'custom'` 可覆盖全局，`windowMode:'default'` 可覆盖全局自定义回到 854×480，留空则跟随全局。`renderer/js/pages/settings.js` 在默认模式下禁用宽高输入并补充说明，切换模式时等待 `saveSettings` 完成后再重绘，避免旧值回显。
  - 资源包/光影/数据包下载：`renderer/js/pages/download.js` 只对 `kind === 'mod'` 传递当前 Fabric/Forge 等加载器，`core/modrinth.js` 的 `installProject` 对非 Mod 类型强制忽略 loader 过滤，修复 Fabric 等版本下资源包下载因 Modrinth 版本列表按 `loaders` 过滤为空而失败的问题；Mod 下载仍严格按加载器筛选。新增 `scripts/modrinth-test.js` 覆盖资源包、数据包与 Mod 筛选行为。
  - 测试与文档：`scripts/main-launch-test.js` 25→29 项（全局默认/自定义窗口与版本覆盖）；`scripts/ui-smoke.js` 26→29 步（服务器列表异常条目原始索引编辑/删除、窗口模式输入禁用/启用、资源包不携带 Mod 加载器）；新增 `scripts/modrinth-test.js` 3 项。`package.json` 增加 `test:modrinth`，版本号所有位置升至 1.5.19，README（`source/README.md` 与仓库根 `README.md` 一致）、`运行说明.txt` 同步功能与测试说明，`StartPro-Web.html` 用 `node scripts/build-web.js` 重建。
- 验证：
  - 语法检查：`main.js`、`preload.js`、`core`、`renderer/js`、`scripts` 全部 `node --check` 通过；`git diff --check` 通过。
  - 离线回归：20 组测试在源码目录与发行 asar 解包副本（`env -u NODE_PATH`）各完整通过一轮：diagnostics、updater 19、net 41、launch（通过）、config 21、crash 7、installer 13、install 7、saves 6、java 19、accounts 21、version 39、servers 25、packexport 18、content 23、repair 31、authlib 4、launch-session 24、main-launch 29、modrinth 3。
  - 界面回归：`ui-smoke.js` 29 步在桌面源码、`StartPro-Web.html` 与发行 asar 解包副本均通过且无 JS 异常（页面状态 select、running=false、versions=5、toasts=0）。
  - 发行包与校验：`resources/app.asar` 1,539,786 B、87 条目（31 个 core 模块 + `node_modules/adm-zip@0.5.18` 23 条目），SHA-256 `962b08c695bde03d7e5e1c58c4418b0e5c13475d72ade63d512d0f400962c6e2`；`StartPro-Web.html` 600,857 B、SHA-256 `532887e579b31e4ceb98000fb96406e748b02320917ca418103ace929268a848`；README.md 32,510 B、SHA-256 `e32053234975878c6f702e8ead7ec2a42ebdcf31487d52faf51dd6a776c1d1fa`；运行说明.txt 4,908 B、SHA-256 `15fd36c169304dc1e141e1dab0a2ec44ee202acd89398effcd7ef1f859d351c5`。`verify-release.js` 14/14 在发行目录与完整包解压副本各通过一次；完整包默认压缩级别重打，105,380,643 B（较 1.5.18 仅增 1,471 B），完整包/源码包 `unzip -t` 无错误；源码包 952,469 B、96 个文件、不含 `node_modules`，解压后版本 1.5.19，复跑 net / main-launch / repair / authlib / launch-session / launch / modrinth / servers 全部通过。
  - 真实网络自检（发行 asar 解包副本，`env -u NODE_PATH`，全新目录）：1.21.4 `--full` 23.9 s 通过；客户端 jar 27.0 MB 且 SHA-1 与官方清单一致、依赖库 70/70、资源 4041/4041、classpath 71 项缺失 0、Java 21 选择、Fabric 0.20.1 安装、Modrinth 搜索（39 条，首条 Sodium）与启动链路全部通过。
  - 更新链路实测：1.5.19 发行 asar 解包副本 `check` 1,622 ms 读到 1.5.19（`size=105,380,643`、`hasUpdate=false`）；1.5.18 发行 asar 解包副本 `check` 735 ms 识别 1.5.19（`hasUpdate=true`），`stageUpdate` 5,720 ms（累计 6,455 ms），暂存 `resources/app.asar`、`StartPro-Web.html`、`README.md`、`运行说明.txt` 与 1.5.19 发行目录逐字节一致。
  - 线上核对：Release `v1.5.19` 非 draft / 非 prerelease（published_at `2026-12-21T04:19:38Z`，本地 12:19:38），tag 指向功能 commit `7b54c98ec59d12172d527bce5ea84a88e93a90d8`，三个附件均 `uploaded`，GitHub 服务端 SHA-256 digest 与本地一致（完整包 `166143...`、源码包 `b918de...`、校验文件 `272d41...`）；Pages 构建状态 `built`（commit `9d9adcd303bf97a3f75e37e0c0192c110c6703b0`）；线上 `update.json` 与 raw 清单均返回 1.5.19 / 105,380,643 / `166143...`，`SHA256SUMS.txt` 200，Release 附件范围请求返回 206；首次首页探测偶发 503，重试后恢复并与仓库逐字节一致。
  - 发布后线上巡检：12:23:32–12:34:49 共 14 轮：首页 11/14 次 200（3 次 503）；`update.json` 11/14 次 200（3 次 503）；`SHA256SUMS.txt` 13/14 次 200（1 次 503）；raw 清单 14/14 次 200；Release 附件范围请求 14/14 次 206；12:35:33–12:35:38 带重试最终复核：首页、`update.json`、`SHA256SUMS.txt`、raw 清单与 Release 附件范围请求均首次通过（200 / 206），前四项与仓库逐字节一致，Pages 构建 `built`（commit `9d9adcd`），工作区干净且 `main` 与 `origin/main` 同步
- 发布：是。功能 commit `7b54c98`、下载站同步 commit `9d9adcd` 已推送 `origin/main`，tag `v1.5.19` 指向 `7b54c98`；Release `v1.5.19`：https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.19
  - `StartPro-Launcher-1.5.19.zip`（105,380,643 B）SHA-256：16614356043ad1fd39e591bdb6eebddbef0faed4aec295bc23eaa5f0acf3cdbb
  - `StartPro-Launcher-1.5.19-source.zip`（952,469 B）SHA-256：b918de48775db646c8019bd484c2049a6a14810b9b8aec7693fd8b2065f23cad
  - `StartPro-Launcher-1.5.19-SHA256SUMS.txt`（197 B）SHA-256：272d4104c1f68346f6d98f9527d4ef2ff721885dfc05b3a3e3224539802bdde1
- 遗留/下轮优先：
  - ZIP64、分卷、中央目录与 EOCD 之间带额外记录的特殊 ZIP 仍保守判无效并回退底座 jar，后续遇到特殊独立修改 jar 再扩展。
  - 历史未完成验证项保持不变：NeoForge 1.21.4（21.4.161）实机安装受 JDK 21 默认信任库 PKIX 与 `maven.neoforged.net` 503/超时阻塞，仅离线 mock；Windows 文件替换式自更新未在真实 Windows Electron 实机验证；macOS 自动安装仅路径/命令模拟与离线测试；分段 `.tmp` 跨进程恢复在源文件内容变化时仍依赖最终 SHA-256 兜底重下。
  - GitHub Pages 偶发 503/超时（本轮发布后首次首页探测遇到 503，重试后恢复），raw 回退稳定；属托管/网络侧抖动。
- 本轮结束：2026-12-21 12:36（自 2026-12-21 12:04:45 起实际迭代约 31–32 分钟，满足不少于 30 分钟约束）。

### 1.5.20：CurseForge 兼容性、账号管理与隐私修复

- 改动：
  - CurseForge 搜索/安装兼容性：`core/curseforge.js` 的 `pickIndex` 改为只从匹配当前游戏版本的索引里选文件，指定加载器时不再退回其他加载器索引；`latestFile` 去掉“无兼容文件时退回任意旧文件”的降级逻辑，改为严格按文件类型、游戏版本与 Mod 加载器筛选，没有兼容文件时明确报错；`getFileSmart` 对显式 `fileId` 也调用 `assertFileCompatible`，避免搜索结果或手工传入的 fileId 把不兼容 Mod 装进当前版本。资源包等非 Mod 类型不使用加载器过滤，Mod 仍严格按加载器筛选。
  - CurseForge 搜索分页：`renderer/js/pages/download.js` 为 CurseForge Mod 搜索补齐「加载更多」；Modrinth 与 CurseForge 统一记录 `nextOffset` 并按服务端实际返回条数推进翻页游标，修复去重后 `hits.length` 不增长导致分页卡住的问题；首屏与热门加载也同步写入游标。
  - 主页账号管理：后端已有 `accounts:remove` 但界面没有入口；`renderer/js/pages/home.js` 在账号下拉框旁新增「管理」按钮，点击打开账号管理弹窗，展示账号类型与服务器并可删除账号；删除当前账号后会重新读取配置并自动切换到剩余第一个账号，列表为空时清空 `account`。`renderer/css/pages.css` 补充布局样式。
  - 外置账号诊断误报修复：`core/diagnostics.js` 全面检查原先读取不存在的 `acc.authlibServer`，但外置账号实际以 `server` 保存认证服务器地址，导致合法外置账号总被判警告；现改为读取 `server`（兼容旧 `authlibServer`）。
  - 隐私与配置备份：`main.js` 新增 `publicAccount()` / `publicAccounts()` / `publicSettings()`，`settings:get`、`settings:set`、`accounts:list`、`accounts:addOffline`、`accounts:authlib`、`accounts:msaPoll`、`accounts:remove` 只向渲染层返回 id、名称、类型与服务器等展示字段，不再返回 `accessToken`、`msRefreshToken`，令牌只保留在主进程配置；「当前配置」弹窗也随之不再显示令牌。`core/configbackup.js` 在导出与导入时剔除 `versionSettings` 里每个版本的 `javaPath` 本机路径，并跳过只剩该字段的空条目。
  - 测试与文档：新增 `scripts/curseforge-test.js`（内存 fetch 桩，不访问网络）8 项；`core` 语法与 UA 版本同步，`scripts/config-test.js` 21→23 项（版本级 `javaPath` 导出/导入剔除），`scripts/diagnostics-test.js` 增加合法与缺地址外置账号诊断断言，`scripts/main-launch-test.js` 29→30 项（设置/账号 IPC 不泄漏令牌），`scripts/ui-smoke.js` 29→31 步（账号管理删除并同步当前账号、CurseForge 加载更多分页）。`package.json` 增加 `test:curseforge`，所有位置版本号升至 1.5.20，README（`source/README.md` 与仓库根 `README.md` 一致）、`运行说明.txt` 同步更新，`StartPro-Web.html` 用 `node scripts/build-web.js` 重建。
- 验证：
  - 语法检查：`main.js`、`preload.js`、`core`、`renderer/js`、`scripts` 全部 `node --check` 通过；`git diff --check` 通过。
  - 离线回归：21 组测试在源码目录与 1.5.20 发行 asar 解包副本（`env -u NODE_PATH -u NODE_OPTIONS` 干净环境）各完整通过一轮：diagnostics（新增外置账号误报与缺地址断言通过）、updater 19、net 41、launch（通过）、config 23、crash 7、installer 13、install 7、saves 6、java 19、accounts 21、version 39、servers 25、packexport 18、content 23、modrinth 3、repair 31、authlib 4、launch-session 24、main-launch 30、curseforge 8。
  - 界面回归：`ui-smoke.js` 31 步在桌面源码、`StartPro-Web.html` 与发行 asar 解包副本均通过且无 JS 异常（页面状态 select、running=false、versions=5、toasts=0）；账号管理实测删除新增账号后列表移除、当前账号切到剩余账号且弹窗保持打开；CurseForge 分页实测第二页 2 条合并为 4 条、请求参数 `index=2, kind=mod, gameVersion=1.21.4, loader=fabric`，末尾不再显示加载更多。
  - 发行包与校验：`resources/app.asar` 1,548,124 B、87 条目（31 个 core 模块 + `node_modules/adm-zip@0.5.18` 23 条目），SHA-256 `1dec4ac536af4b432ad74cce8810e12b21d14eaedffaa49bcaff35759b490cb8`；`StartPro-Web.html` 606,470 B、SHA-256 `946e1a6ad32ec1bc862da4b1c706ccb46d7ffd7a2d8da28384d2965ce5cea71e`；README.md 33,883 B、SHA-256 `7d45e25ca56484ecd2abc33922e954504a04d30b8b8edb17c97ba2d9a09b488e`；运行说明.txt 4,908 B、SHA-256 `0db1d3fcb79dd0e181a503a047877c1a07d810965fa2f068b0a6af0819abaf91`。`verify-release.js` 14/14 在发行目录与完整包解压副本各通过一次；完整包/源码包 `unzip -t` 无错误；源码包 960,665 B、97 个文件、不含 `node_modules`，解压后版本 1.5.20，复跑 main-launch / curseforge / config / diagnostics / version / net 全部通过。
  - 真实网络自检（源码目录，全新目录 `/tmp/spl1520-selftest`）：1.21.4 `--full` 20.5 s 通过；客户端 jar 27.0 MB 且 SHA-1 与官方清单一致、依赖库 70/70、资源 4041/4041、classpath 71 项缺失 0、Java 21 选择、Fabric 0.20.1 安装、Modrinth 搜索（39 条，首条 Sodium）与启动链路全部通过。
  - 真实 CurseForge 验证：真实镜像搜索 sodium（1.21.4 Fabric）、jei（1.21.4 Forge）、sodium（1.20.1 Fabric）三组各 6 条结果，命中 `fileId` 均为 6/6；真实安装 Sodium 1.21.4 Fabric 文件 `sodium-fabric-0.6.13+mc1.21.4.jar`（1,306,799 B、928 个 ZIP 条目、2,775 ms）落到版本隔离目录成功。
  - 更新链路实测：1.5.20 源码 `check` 4,668 ms 读到 1.5.20（`size=105,384,184`、`hasUpdate=false`）；1.5.19 发行 asar 解包副本 `check` 698 ms 识别 1.5.20（`hasUpdate=true`），`stageUpdate` 5,780 ms（累计 6,478 ms），暂存 `resources/app.asar`、`StartPro-Web.html`、`README.md`、`运行说明.txt` 与 1.5.20 发行目录逐字节一致。
  - 线上核对：Release `v1.5.20` 非 draft / 非 prerelease（published_at `2026-12-21T05:17:31Z`，本地 13:17:31），tag 指向功能 commit `2b60c42f46bfb16dbfbfda9809b6338750edb84a`，三个附件均 `uploaded`，GitHub 服务端 SHA-256 digest 与本地一致（完整包 `f24e2f...`、源码包 `d35826...`、校验文件 `67ed25...`）；Pages 构建状态 `built`（commit `c29c12e6068cdc254cbfb7d9e0d75219da1ba152`）；线上 `update.json` 与 raw 清单均返回 1.5.20 / 105,384,184 / `f24e2f...`，`SHA256SUMS.txt`、首页与仓库逐字节一致，Release 附件范围请求返回 206 且 16 B。
  - 发布后线上巡检：13:19:14–13:33:15 共 14 轮：首页 11/14 次 200（3 次 503）；`update.json` 9/14 次 200（4 次 超时/连接异常、1 次 503）；`SHA256SUMS.txt` 12/14 次 200（2 次 超时/连接异常）；raw 清单 14/14 次 200；Release 附件范围请求 13/14 次 206（1 次 302 跳转后连接异常）；13:34:03–13:34:12 带重试最终复核：首页、`update.json`、`SHA256SUMS.txt`、raw 清单与 Release 附件范围请求均首次通过（200 / 206），前四项与仓库逐字节一致，Pages 构建 `built`（commit `c29c12e`），工作区干净且 `main` 与 `origin/main` 同步
- 发布：是。功能 commit `2b60c42`、下载站同步 commit `c29c12e` 已推送 `origin/main`，tag `v1.5.20` 指向 `2b60c42`；Release `v1.5.20`：https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.20
  - `StartPro-Launcher-1.5.20.zip`（105,384,184 B）SHA-256：f24e2f22377e1c02a74667f6b63e1ed3d48b2a610c498d7e82bc16f88c6358c3
  - `StartPro-Launcher-1.5.20-source.zip`（960,665 B）SHA-256：d35826f704ee28db661e55eaf79d6704052d4835b51991894bbc0db8b07d3614
  - `StartPro-Launcher-1.5.20-SHA256SUMS.txt`（197 B）SHA-256：67ed258186ac7268860eeb44c597e225652a16be1da390f5f750223561525207
- 遗留/下轮优先：
  - CurseForge 文件兼容性依赖 `latestFilesIndexes` 与 `gameVersions` 的加载器标签；个别旧项目若未标注 Fabric/Forge，会被严格筛选判为不兼容并提示，而不是冒险下载，后续可按真实反馈补充例外。
  - ZIP64、分卷、中央目录与 EOCD 之间带额外记录的特殊 ZIP 仍保守判无效并回退底座 jar，后续遇到特殊独立修改 jar 再扩展。
  - 历史未完成验证项保持不变：NeoForge 1.21.4（21.4.161）实机安装受 JDK 21 默认信任库 PKIX 与 `maven.neoforged.net` 503/超时阻塞，仅离线 mock；Windows 文件替换式自更新未在真实 Windows Electron 实机验证；macOS 自动安装仅路径/命令模拟与离线测试；分段 `.tmp` 跨进程恢复在源文件内容变化时仍依赖最终 SHA-256 兜底重下。
  - GitHub Pages 偶发 503/超时，raw 回退稳定；属托管/网络侧抖动。
- 本轮结束：2026-12-21 13:34（自 2026-12-21 13:02:23 起实际迭代约 32 分钟，满足不少于 30 分钟约束）。

### 1.5.21：修复设置保存字段丢失、放宽内存分配并让联机发现设置生效

- 改动：
  1. 设置运行时字段：`settings:get` 与 `settings:set` 统一走 `publicSettings()`，保存任意设置后仍返回 `defaultMemory`、`totalMem`、`mirrorHosts` 与 `userData`；修复桌面端保存设置后内存卡片显示“物理内存未知/0 GB”、自动内存回退 8192，以及「配置文件」一栏始终误显示“浏览器预览”的问题（`main.js`）。
  2. 内存分配：新增 `PCL.memSliderMax(totalMB, currentMB)`，全局与版本设置内存滑条上限按物理内存约 75% 动态放宽（按 256 MB 对齐，至少保留 8 GB），16 GB 物理内存可手动分到 12 GB、32 GB 可到 24 GB，已保存的较大自定义值不会被滑条截断；全局设置新增“自动分配”复选框可恢复自动模式，手动拖动时同步更新提示文案（`renderer/js/app.js`、`settings.js`、`versions.js`、`pages.css`）。
  3. 局域网发现：`core/config.js` 新增默认 `lanEnabled: true`、`lanPort: 4445`；`core/lanscan.js` 新增端口规范化与 `lanPorts()`，默认 4445 保留 4445/4446 双端口兼容，自定义端口只监听指定端口并返回实际 `ports`；`main.js` 的 `settings:set` 校验端口（非法值回退 4445）并在关闭发现或修改端口时释放旧监听 socket，`lan:start` 在关闭时明确拒绝并返回提示；设置页将开关、端口提示与禁用状态联动，修改端口会停止旧监听并提示重新扫描；联机页显示真实禁用/监听状态、动态监听端口与后端失败原因，关闭时清理旧房间和扫描状态（`main.js`、`core/config.js`、`core/lanscan.js`、`renderer/js/pages/settings.js`、`renderer/js/pages/multiplayer.js`）。
  4. 测试与文档：新增 `scripts/lan-test.js`（10 项，含自定义端口真实 UDP 收包）与 `test:lan`；`main-launch-test.js` 30→34 项（设置返回运行时字段、联机默认值/关闭拒绝/端口校验），`ui-smoke.js` 31→34 步（全局自动内存与动态上限、联机开关端口、版本自定义 16 GB 内存）；README 新增 `## v1.5.21 修复` 并同步测试清单与当前版本，根 README 与 `source/README.md` 一致，`运行说明.txt`、`StartPro-Web.html`（611,664 B）同步 1.5.21。
- 验证：
  - 语法检查：`node --check` 覆盖 `main.js/preload.js/core/*.js/renderer/js/*.js/renderer/js/pages/*.js/scripts/*.js` 全部通过；`host` 依赖 `/tmp/tools/node_modules` 重新准备 `adm-zip@0.5.18` 与 `asar`。
  - 离线回归：22 组全部通过（diagnostics、updater 19、net 41、launch、config 23、crash 7、installer 13、install 7、saves 6、java 19、accounts 21、version 39、servers 25、packexport 18、content 23、modrinth 3、repair 31、authlib 4、launch-session 24、main-launch 34、curseforge 8、lan 10）；源码目录与 1.5.21 发行 asar 解包副本干净环境（`env -u NODE_PATH -u NODE_OPTIONS`）各完整通过一次。
  - 界面冒烟：`ui-smoke.js` 34 步在桌面源码、`StartPro-Web.html`、asar 解包副本均通过，无 JS 异常。
  - 发行包：`verify-release.js` 14/14 在 1.5.21 发行目录与完整包解压副本均通过；完整包与源码包 `unzip -t` 正常；源码包解压复跑 lan 10/10、main-launch 34/34、config 23/23、curseforge 8/8 均通过，`package.json` 版本 1.5.21，无 `node_modules`。
  - 真实网络：1.21.4 `--full` 自检 86.9 s 通过（客户端 27.0 MB SHA-1 一致、依赖库 70/70、资源 4041/4041、classpath 71 项缺失 0、Java 21、Fabric 0.20.1、Modrinth 搜索 39 条首条 Sodium、启动链路通过）。
  - 更新链路：1.5.21 自检 `check` 1,289 ms `hasUpdate=false`；1.5.20 发行 asar 解包副本 `check` 11,125 ms 识别 1.5.21（size 105,390,512），`stageUpdate` 61,719 ms（累计约 72.8 s），暂存 asar/Web/README/运行说明与 1.5.21 发行目录逐字节一致。
  - 发布后巡检：14:29:55–14:32:18 共 6 轮，首页 5/6、`update.json` 5/6、`SHA256SUMS.txt` 5/6 返回 200（各 1 次 Pages 503），raw 清单 6/6 次 200，Release 附件范围请求 6/6 次 206；14:32:51 带重试最终复核五项均首次通过（200/200/200/200/206），首页、`update.json`、`SHA256SUMS.txt` 与 raw 清单均与仓库逐字节一致，Release 范围字节与本地 zip 头部一致，Pages 构建 `built`（commit `07092f6`）。
- 发布：是，已发布 v1.5.21（https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.21 ，非 draft/非 prerelease，published_at `2026-12-21T06:27:53Z`），tag `v1.5.21` 指向功能提交 `ee28191f647d85dad1ff93b29e5bd15c1ed7c1c0`，下载站同步提交 `07092f6`；三附件 `uploaded` 且服务端 digest 与本地一致：
  - `StartPro-Launcher-1.5.21.zip`：105,390,512 B，SHA-256 `47b5fc6215ad76841adddd05d1f03e1e2880a9fbed82a43ae806e95cb10fa2b4`。
  - `StartPro-Launcher-1.5.21-source.zip`：969,084 B，98 个文件、无 node_modules，SHA-256 `c13bd425faaf8d822a3aa1d875f60ee7112d95c1d6580f5518df1a47144254b6`。
  - `StartPro-Launcher-1.5.21-SHA256SUMS.txt`：197 B，SHA-256 `a5fd37edb50f499f52e589b04ae8fb4b5942348c3de75a4ff59420eebdeb11d9`。
  - asar 1,555,210 B、87 条目（31 个 core + adm-zip 23 条目），SHA-256 `1d89421ce3d7a119b275d7c77c052e79b9f4e2d76e87fbf7ca1039f61fbb6c83`；Web SHA-256 `d87f46ef6334268864993555d8bce9cf769001c7f8fec040de1715181c770cb0`。
- 遗留/下轮优先：`logLevel`（一般/详细 debug）仍是只保存无实际效果的装饰性设置，建议下轮实现持久化启动器日志并按级别过滤或移除；启动器窗口尺寸 `launcherWidth/launcherHeight` 仍只读取不持久化；CurseForge 个别未标注加载器的旧项目严格筛选会判不兼容；ZIP64/分卷/特殊 ZIP、NeoForge 实机安装、Windows 实机自更新、macOS 自动安装及分段 `.tmp` 跨进程恢复边界同前；GitHub Pages 仍偶发 503/超时，raw 回退稳定，1.5.20 更新链路因 Pages/Release 网络耗时较长。
- 本轮结束：2026-12-21 14:34（自 2026-12-21 14:03:53 起实际迭代约 30 分钟，满足不少于 30 分钟约束）。

### 1.5.22：让日志级别设置真正生效、新增启动器日志并持久化窗口尺寸

- 改动：
  1. 启动器本地日志：新增 `core/logger.js`，在 `<userData>/logs/launcher.log` 持久化日志，按 `logLevel`（info/debug）过滤，单文件约 1 MB 自动轮转并保留 3 份；令牌、API Key、密码、Cookie 与 Bearer 凭据自动脱敏，消息换行压平防止伪造日志行，目录不可写或写入异常时静默跳过，不影响主流程。`main.js` 启动时初始化日志，记录启动环境、窗口创建、设置保存键名（不记录值）、日志级别切换、启动游戏的请求/参数摘要（仅 debug）/进程退出/启动失败/取消、更新检查与下载安装、未捕获异常及渲染层警告/错误；debug 模式额外记录窗口尺寸保存、启动参数摘要与渲染层普通输出。`settings:set` 校验并规范化 `logLevel`，切换后立即对当前日志器生效；`settings:get/set` 增加 `logDir` 与 `logFile` 运行时展示字段；新增 `logs:openDir` IPC，设置 → 启动器新增“打开日志目录”按钮、日志级别提示与当前日志文件路径。
  2. 窗口尺寸持久化：新增 `core/window-state.js`，`main.js` 的 `createWindow()` 通过 `clampLauncherSize()` 按最小 880×560、最大 10000 与默认 1024×640 规范初始尺寸；监听主窗口 `resize` 防抖 500ms、`close` 立即冲刷，将普通窗口尺寸写入 `launcherWidth`/`launcherHeight`；最大化、全屏、最小化与已销毁窗口不保存，尺寸未变化不重复写入配置；`closed` 时释放监听和待执行定时器。
  3. 测试与文档：新增 `scripts/logger-test.js`（14 项：级别过滤、单行格式、轮转与保留份数、`tail`、令牌/API Key/密码/Bearer 脱敏、换行注入、循环引用、不可写目录不抛出）与 `scripts/window-state-test.js`（9 项：默认/最小/非法尺寸、resize 防抖、重复尺寸跳过、最大化/全屏/最小化忽略、关闭冲刷、释放取消与已销毁跳过），`package.json` 增加 `test:logger` 与 `test:window`；`main-launch-test.js` 34→43 项（日志文件创建与启动/游戏事件、debug 实时切换、API Key/账号令牌不落盘、非法级别回退、打开日志目录 IPC、主窗口 resize/最大化/最小尺寸/关闭冲刷）；`ui-smoke.js` 的“设置·启动器”步骤扩展为日志级别切换、提示更新、路径展示与打开日志目录按钮验证（仍为 34 步）。版本号与 UA 全部升至 1.5.22，README 新增 `## v1.5.22 修复`、回归命令与目录结构说明，根 README 与 `source/README.md` 同步；`运行说明.txt` 增加“启动器日志与窗口尺寸”章节；`node scripts/build-web.js` 重建 `StartPro-Web.html`（613,375 B）。
- 验证：
  - 语法检查：`node --check` 覆盖 `main.js`、`preload.js`、`core`、`renderer/js`、`renderer/js/pages` 与 `scripts` 共 77 个 JS 文件全部通过；`git diff --check` 通过。
  - 离线回归：24 组在源码目录与 1.5.22 发行 asar 解包副本干净环境（`env -u NODE_PATH -u NODE_OPTIONS`）各完整通过一次——diagnostics（通过）、updater 19、net 41、launch（通过）、config 23、crash 7、installer 13、install 7、saves 6、java 19、accounts 21、version 39、servers 25、packexport 18、content 23、modrinth 3、curseforge 8、repair 31、authlib 4、launch-session 24、main-launch 43、lan 10、logger 14、window-state 9。
  - 界面冒烟：`ui-smoke.js` 34 步在桌面源码、`StartPro-Web.html` 与发行 asar 解包副本均通过，无 JS 异常；新增“设置·启动器日志级别与目录”步骤通过。
  - 发行包：`resources/app.asar` 1,571,765 B、89 条目（33 个 core 模块 + `node_modules/adm-zip@0.5.18` 23 条目），SHA-256 `082eb814edeb09093a8f07ce5ad23850403a2f15380f7b2fedf4d89a1721c2ef`；`StartPro-Web.html` 613,375 B、SHA-256 `c4211c3a0cf355ffbea366fd86c2ab0428d4e687ee8067fb2c3a961b279838ea`；README 37,709 B、SHA-256 `3972832778bc1f74c90d440c5f3fcffc0d791517004a4317df3f54b34d27fe8d`；运行说明 5,676 B、SHA-256 `a712da2a2bf4c031f68faa99ce954f7529dd1f2a33dc6861b7deb3cd20914335`。`verify-release.js` 14/14 在发行目录与完整包解压副本均通过；完整包/源码包 `unzip -t` 无错误；源码包 94 个文件、无 `node_modules`，解压后复跑 logger 14/14、window-state 9/9、main-launch 43/43、config 23/23、lan 10/10、curseforge 8/8 均通过。
  - 真实网络自检（源码目录，全新目录 `/tmp/spl1522-selftest`）：1.21.4 `--full` 44.6 s 通过；客户端 27.0 MB 且 SHA-1 与官方清单一致、依赖库 70/70、资源 4041/4041、classpath 71 项缺失 0、Java 21、Fabric 0.20.1、Modrinth 搜索 39 条首条 Sodium、启动链路与启动器版本 UA 1.5.22 正常。
  - 更新链路实测：1.5.22 源码 `check` 684 ms，识别 1.5.22（size 105,395,347）且 `hasUpdate=false`；1.5.21 发行 asar 解包副本 `check` 15,696 ms 识别 1.5.22 且 `hasUpdate=true`，`stageUpdate` 38,577 ms（累计约 54.3 s），暂存根 `/tmp/spl1522-stage1521/staging-1.5.22` 的 `resources/app.asar`、`StartPro-Web.html`、`README.md`、`运行说明.txt` 与 1.5.22 发行目录逐字节一致。
  - 发布后核对：15:25:27–15:32:25 共 17 轮巡检：首页 13/17 次 200（3 次 503、1 次连接异常）、`update.json` 10/17 次 200（3 次 503、4 次连接异常/超时）、`SHA256SUMS.txt` 15/17 次 200（2 次 503）、raw 清单 17/17 次 200、Release 附件范围请求 17/17 次 206:32；15:32:56 带重试最终复核五项均首次通过：首页、`update.json`、`SHA256SUMS.txt`、raw 清单与 Release 范围请求均通过（200/200/200/200/206），前四项与仓库逐字节一致，Release 范围字节与本地 zip 头部一致，Pages 构建 `built`（commit `74a9034`）。
  - 下载站同步时额外修复：首页下载卡此前仍展示旧版完整包/源码 SHA-256（与清单、Release 不一致），本次已更新为 1.5.22 的实际 SHA-256，并核对线上页面与仓库逐字节一致。
- 发布：是，已发布 v1.5.22（https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.22 ，非 draft/非 prerelease，published_at `2026-12-21T07:23:03Z`），tag `v1.5.22` 指向功能提交 `c14d10535bf19ee10bea6edea4ee5636bc170298`，下载站同步提交 `74a9034`；三附件均 `uploaded` 且服务端 digest 与本地一致：
  - `StartPro-Launcher-1.5.22.zip`：105,395,347 B，SHA-256 `0c97078cdbb9602177aa235f2bc520816b922256ecea1702117ea77e9a0a3f15`。
  - `StartPro-Launcher-1.5.22-source.zip`：982,280 B，94 个文件、无 node_modules，SHA-256 `d06bdbe343f1ebf6e18c4c1b651c32512bebb904072af59149faed1aeea89969`。
  - `StartPro-Launcher-1.5.22-SHA256SUMS.txt`：197 B，SHA-256 `f90ff447cca5886f30151b4df66ea77e519dc5eefa7d11bf999abed4e32a6881`。
- 遗留/下轮优先：
  - 启动器日志目前只在设置页提供“打开日志目录”，尚未内置日志查看/复制/导出面板；下轮可考虑在“更多 → 百宝箱”增加只读日志查看与最近错误筛选，并让诊断/反馈能一键附带脱敏后的启动器日志。
  - 窗口尺寸仅保存宽高，未持久化窗口位置与多显示器场景；若用户把窗口移到副屏，下次启动仍按主屏居中的默认位置打开。
  - 其余历史边界保持不变：CurseForge 个别未标注加载器的旧项目严格筛选会判不兼容；ZIP64/分卷/特殊 ZIP、NeoForge 实机安装、Windows 实机自更新、macOS 自动安装及分段 `.tmp` 跨进程恢复边界同前；GitHub Pages 仍偶发 503/超时，raw 回退稳定，1.5.21→1.5.22 更新链路受 Pages/Release 网络影响耗时约 54 秒。
- 本轮结束：2026-12-21 15:33（自 2026-12-21 15:03:19 起实际迭代约 30 分钟，满足不少于 30 分钟约束）

### 1.5.23：百宝箱新增启动器日志查看、筛选、复制与脱敏导出

- 改动：
  1. 日志查看辅助模块：新增 `core/log-viewer.js`，提供 `FILTER_LABELS`（全部/问题（警告与错误）/仅错误）、`normalizeFilter`、`classifyLogLine`（同时识别 `[ERROR]`/`[WARN]` 标签与 `ERROR: `/`WARN: ` 前缀，DEBUG→debug，其余 info）、`normalizeQuery`（压平换行/制表符、trim、最多 200 字符）、`filterLogLines`（级别与不区分大小写关键词叠加筛选）、`summarizeLines`（total/error/warn/info/debug/issues）与 `buildLogReport`（导出文本含标题、启动器版本、运行平台、导出时间、当前日志级别、筛选条件/搜索词、导出日志行数、脱敏说明与空行，再附筛选后的日志；每行再次 `redactText` 并压平换行，查询词也脱敏压平）。
  2. 日志读取增强：`core/logger.js` 新增 `readLines`、`readRecent(maxLines=200, includeRotated=true)` 与 `listFiles()`；`readRecent` 按旧→新拼接 `.keep-1` 至 `.1` 历史再拼当前 `launcher.log`，最多读取 5000 行并返回尾部，`listFiles` 返回当前 `launcher.log` 置顶及历史文件的大小/时间，`tail(maxLines)` 改为复用 `readRecent(maxLines,false)`；目录不可写或读取失败时安全返回空结果。
  3. 主进程 IPC 与跨端支持：`main.js` 引入 Electron `clipboard` 与 `core/log-viewer`，在 `logs:openDir` 后新增 `logs:read`（规范化 maxLines 50–5000，默认 1000，返回日志行、统计、文件列表、日志目录/文件/级别，不重复写日志）、`logs:copy`（超过 2 MB 抛出“日志内容过大，请改用导出”，否则写剪贴板并返回字符数）、`logs:export`（规范化 level/query，读取最近 5000 行筛选；无结果不弹保存框，取消返回 canceled；默认文件名 `StartPro-启动器日志-YYYYMMDD-HHmm.log`，写入脱敏报告并记录 `logs` 审计日志）；`preload.js` 将 `logs` 扩展为 `{openDir, read, copy, export}`；浏览器模式 `api.js` 增加 8 行演示日志（含 INFO/DEBUG/WARN/ERROR 与脱敏字段）及对应 mock。
  4. 百宝箱日志查看器界面：`renderer/js/pages/more.js` 新增“启动器日志”入口（原“运行日志”描述改为“最近 N 行游戏输出”），打开 920 宽弹窗：三档级别筛选按钮、搜索框、刷新按钮、统计行（显示 X / Y 行、错误数、警告数、日志文件数、当前级别）、只读日志区域与文件路径说明；底部提供“打开日志目录”“复制当前结果”“导出筛选日志”“关闭”按钮，无可见行或读取失败时禁用复制/导出，加载后自动滚动到底部，复制/导出成功给 toast、取消不提示，错误统一经 `safeErr` 提示；`renderer/css/pages.css` 新增 `.ll-*` 样式与 ≤720px 适配。
  5. 测试与文档：新增 `scripts/log-viewer-test.js`（14 项：级别规范化/标签分类、别名识别、筛选叠加、空/非数组输入、统计、导出头部/筛选、二次脱敏 accessToken/Bearer/api_key/password、头部搜索词脱敏与不注入日志行）与 `npm run test:logviewer`；`scripts/logger-test.js` 14→18 项（不可写目录读取/文件列表安全返回空、跨轮转合并升序、尾部截断与关闭轮转、listFiles 顺序/大小/时间）；`scripts/main-launch-test.js` 43→47 项（日志读取与脱敏、复写剪贴板与 2 MB 拒绝、按 issues+关键词导出 2 行/报告头/二次脱敏/不导出非匹配行/写审计、无匹配不弹保存框与取消）；`scripts/ui-smoke.js` 34→35 步（百宝箱日志入口、8/8 加载、问题/仅错误筛选、无结果提示、关键词 java 命中 1/8、复制内容、按 issues 清空搜索导出参数与按钮恢复）。版本号与 UA 全部升至 1.5.23，README 新增 `## v1.5.23 修复`、目录结构/回归命令与日志查看能力说明，根 README 与 `source/README.md` 同步；`运行说明.txt` 补充百宝箱日志查看器、筛选、复制与导出说明；`node scripts/build-web.js` 重建 `StartPro-Web.html`（626,125 B）。
- 验证：
  - 语法检查：`node --check` 覆盖 `main.js`、`preload.js`、`core`、`renderer/js`、`renderer/js/pages` 与 `scripts` 共 79 个 JS 文件全部通过；`git diff --check` 通过；界面截图核对日志查看器排版正常。
  - 离线回归：25 组在源码目录与 1.5.23 发行 asar 解包副本干净环境（`env -u NODE_PATH -u NODE_OPTIONS`）各完整通过一次——diagnostics（通过）、updater 19、net 41、launch（通过）、config 23、crash 7、installer 13、install 7、saves 6、java 19、accounts 21、version 39、servers 25、packexport 18、content 23、modrinth 3、curseforge 8、repair 31、authlib 4、launch-session 24、main-launch 47、lan 10、logger 18、window-state 9、log-viewer 14。
  - 界面冒烟：`ui-smoke.js` 35 步在桌面源码、`StartPro-Web.html`、发行 asar 解包副本与源码包解压副本均通过，无 JS 异常；新增“百宝箱·启动器日志查看筛选复制导出”步骤通过。
  - 发行包：`resources/app.asar` 1,592,749 B、90 条目（34 个 core 模块 + `node_modules/adm-zip@0.5.18` 23 条目），SHA-256 `f52118da3b58148a8b86e96e99877ff792bc1f2b891ca32abc07757603166ea7`；`StartPro-Web.html` 626,125 B、SHA-256 `bcf50e82478eeda654a6a8d20c0c4df1b4f3cac4045b7db1967a77935248dbad`；README 40,680 B、SHA-256 `513556ea1eb9b308800198b07d0a50d199c28d8c59d226585c212af1845a8a0a`；运行说明 5,968 B、SHA-256 `5c4269a3a9f2a639b1a9422b9a04c7850a7aaa9570a610a05254a414fa24101a`。`verify-release.js` 14/14 在发行目录与完整包解压副本均通过；完整包/源码包 `unzip -t` 无错误；源码包 96 个普通文件（104 条目）、无 `node_modules`，解压后复跑 logger 18/18、log-viewer 14/14、window-state 9/9、main-launch 47/47、config 23/23、lan 10/10、curseforge 8/8、content 等均通过。
  - 真实网络自检（源码目录，全新目录 `/tmp/spl1523-selftest`）：1.21.4 `--full` 55.6 s 通过；版本清单 936 个（最新 26.4.1）、客户端 27.0 MB 且 SHA-1 与官方清单一致、依赖库 70/70、资源 4041/4041、classpath 71 项缺失 0、Java 要求 21 且检测到 Java 21/11、Fabric 0.20.1、Modrinth 搜索 39 条首条 Sodium、启动参数 UA 版本 1.5.23、启动链路全部通过。
  - 更新链路实测：本地 HTTP 清单模拟 1.5.22 发行 asar 解包副本 `check` 84 ms 识别 1.5.23（size 105,405,569、hasUpdate=true），`stageUpdate` 5,318 ms（累计约 5.5 s），暂存 `resources/app.asar`、`StartPro-Web.html`、`README.md`、`运行说明.txt` 与 1.5.23 发行目录逐字节一致；发布后用线上 `update.json` 与 GitHub Release 再测：`check` 1,172 ms、`stageUpdate` 17,031 ms（累计 18.4 s），同样逐字节一致。
  - 线上核对：Release `v1.5.23` 非 draft/非 prerelease（published_at `2026-12-21T07:56:58Z`，本地 15:56:58），tag 指向功能提交 `68d6bf78fae2a3a74d9db51adf060b55b7f50f6c`，三附件均为 `uploaded`（完整包 105,405,569 B、源码包 997,350 B、校验文件 197 B）；GitHub Release API 未返回 digest 字段，另行下载远端源码包与校验文件核对 SHA-256 与本地一致，完整包由线上更新暂存流程校验 SHA-256（`e49683...`）通过，Release 下载头 `content-length=105405569`；Pages 构建 `built`（commit `3b162914b29777cf7f9f805306afe7aad75dcfb9`），线上 `update.json`、`SHA256SUMS.txt`、`index.html` 均返回 200 且与仓库逐字节一致。
- 发布：是，已发布 v1.5.23（https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.23 ），功能提交 `68d6bf78fae2a3a74d9db51adf060b55b7f50f6c`、下载站同步提交 `3b162914b29777cf7f9f805306afe7aad75dcfb9` 已推送 `origin/main`；首次推送与 Release 上传各遇到一次 TLS 连接中断/握手超时，重试后成功：
  - `StartPro-Launcher-1.5.23.zip`（105,405,569 B）SHA-256：`e49683ad206a4485e8aba76632ee88e3f936929eb15fea804edb58e6162dc00e`。
  - `StartPro-Launcher-1.5.23-source.zip`（997,350 B、96 个普通文件、无 node_modules）SHA-256：`d975037001f2055e838ba5114826dce2b2dfc4a67ba3c10f74714bcea7f5c8c6`。
  - `StartPro-Launcher-1.5.23-SHA256SUMS.txt`（197 B）SHA-256：`dc4daa62d5c47c80a28c69622bffcf1ebf53fff18de651a7f6c703c2182e3715`。
- 遗留/下轮优先：
  - 上一轮优先遗留“启动器日志无内置查看/复制/导出面板”已解决；日志查看器目前合并展示最近日志并在底部列出日志文件，尚不支持按历史轮转文件单独切换查看，诊断/反馈入口也还未一键附带脱敏日志报告，可作为下轮候选。
  - 窗口尺寸仅保存宽高，未持久化窗口位置与多显示器场景；若用户把窗口移到副屏，下次启动仍按主屏居中的默认位置打开。
  - 其余历史边界保持不变：CurseForge 个别未标注加载器的旧项目严格筛选会判不兼容；ZIP64/分卷/特殊 ZIP、NeoForge 实机安装、Windows 实机自更新、macOS 自动安装及分段 `.tmp` 跨进程恢复边界同前；GitHub 推送/上传偶发 TLS 抖动、Pages 偶发 503/超时，raw 回退稳定。
- 本轮结束：2026-12-21 16:04（自 2026-12-21 15:34:09 起实际迭代约 30 分钟，满足不少于 30 分钟约束）。


### 1.5.24：持久化主窗口位置并支持多显示器与离屏安全恢复

- 改动：
  1. 窗口位置/尺寸状态模块：`core/window-state.js` 重写为“窗口位置与尺寸持久化”，新增 `toFiniteInt`、`normalizeWorkArea`、`intersectionArea`、`clampBoundsToWorkArea`、`centerOnWorkArea` 与导出函数 `restoreLauncherBounds(saved, displays, primaryId)`，返回 `{x,y,width,height,placement,displayId}`；`placement` 区分 `default`（无显示器信息，x/y 为 null）、`centered`（无保存坐标时主屏工作区居中）、`restored`（原样恢复）、`clamped`（跨屏/越界/过大被夹回目标显示器）与 `offscreen`（保存位置不与任何显示器相交时回退主屏居中）。按窗口矩形与各显示器 `workArea` 的最大重叠面积选择目标显示器，支持副屏及左侧/上方负坐标；窗口大于工作区时收缩到工作区（不低于最小 880×560），极小屏对齐工作区原点；非法/缺失坐标按未保存处理。
  2. 事件监听与保存策略：`attachWindowState` 监听 `resize`、`move`、`close`、`closed`，移动或缩放后防抖 500ms，仅将实际变化的 `launcherWidth`/`launcherHeight`/`launcherX`/`launcherY` 写入补丁；仅移动时只保存坐标，位置与尺寸均未变化不写入；`getNormalBounds()` 优先并兼容 `getBounds()/getSize()/getPosition()`；最大化、全屏、最小化与已销毁窗口不读取不保存；`close` 立即冲刷，`dispose` 移除全部监听并取消防抖定时器。
  3. 主进程接入：`main.js` 引入 Electron `screen`，新增 `resolveInitialBounds(c)` 读取 `screen.getAllDisplays()` 与 `screen.getPrimaryDisplay()` 计算初始边界，读取异常记录 debug 日志并按无显示器信息回退；`createWindow()` 仅在 x/y 为有限数值时向 `BrowserWindow` 传入 `x`/`y`，`attachWindowState` 保存回调改为记录“窗口位置与尺寸已保存”，启动日志补充 `x/y/placement/displayId`，启动配置 debug 摘要新增 `launcherPosition`；未把 `launcherX/launcherY` 写入 `DEFAULTS`，首次启动仍由窗口状态在主屏工作区居中后按需写入。
  4. 测试与文档：`scripts/window-state-test.js` 9→19 项（尺寸夹紧/默认值、无显示器、首次居中、保存位置恢复、副屏与负坐标恢复、跨屏最大重叠选择并夹回、左上越界夹紧、超大窗口收缩、显示器拔掉回退主屏居中、非法坐标回退、`move/resize` 防抖、仅移动只保存坐标、未变化不写入、最大化/全屏/最小化忽略、异常小尺寸、关闭立即冲刷、释放取消与销毁窗口跳过），`scripts/main-launch-test.js` 47→50 项（首次主屏居中创建、resize/move 防抖写入、仅移动保存、最大化忽略、异常小尺寸保留坐标、关闭立即冲刷、`activate` 重建窗口恢复保存位置、保存坐标离屏后回退主屏居中）；版本号与 UA/演示版本升到 1.5.24（`package.json`、`package-lock.json`、`core/{accounts,curseforge,diagnostics,modrinth,net}.js`、`main.js`、`renderer/index.html`、`renderer/js/api.js`、`scripts/{logger-test,log-viewer-test}.js`、`运行说明.txt`），两份 README 同步并新增 `## v1.5.24 修复`，`运行说明.txt` 窗口条目更新为位置与尺寸记忆/多显示器/越界回退/最小尺寸说明，重建 `StartPro-Web.html`。
- 验证：
  - 语法检查：`node --check` 覆盖 `main.js`、`preload.js`、`core`、`renderer/js`、`renderer/js/pages` 与 `scripts` 共 79 个 JS 文件全部通过；`git diff --check` 通过。
  - 离线回归：25 组在源码目录与 1.5.24 发行 asar 解包副本干净环境（`env -u NODE_PATH -u NODE_OPTIONS`）各完整通过一次——diagnostics（通过）、updater 19、net 41、launch（通过）、config 23、crash 7、installer 13、install 7、saves 6、java 19、accounts 21、version 39、servers 25、packexport 18、content 23、modrinth 3、curseforge 8、repair 31、authlib 4、launch-session 24、main-launch 50、lan 10、logger 18、window-state 19、log-viewer 14；日志见 `/tmp/spl1524-suite.log`、`/tmp/spl1524-asar-suite.log` 及 `/tmp/spl1524-test-*.log`。
  - 界面冒烟：`ui-smoke.js` 35 步在桌面源码、`StartPro-Web.html`、发行 asar 解包副本与源码包解压副本均通过，无 JS 异常。额外用真实 `Config` 临时目录做保存/重载验证：写入 `launcherWidth=1320/launcherHeight=760/launcherX=-1400/launcherY=120` 后重新实例化读回一致，并以主屏 id=1、副屏 id=7（`x=-1920`）工作区恢复为 `x=-1400,y=120,1320×760,placement=restored,displayId=7`。
  - 发行包：`resources/app.asar` 1,600,174 B、90 条目（34 个 core 模块 + `node_modules/adm-zip@0.5.18` 23 条目），SHA-256 `113eabc3e3e68290cf30dd74ff40776cdb15bce255054dfa541079ed4eba1004`；`StartPro-Web.html` 626,125 B、SHA-256 `01258f85eec434afcb300ab1bab3721338a05ccb593de5d4f7901576fb8cd3c2`；README 42,481 B、SHA-256 `31ac91a3075750d954e7478a2518d4eb875076813cb8ff2fd4e69dbcc9904ad0`；`运行说明.txt` 6,155 B、SHA-256 `493eb31082325ddaee378c86eb274ed23562047fc9301814aca0900d85c498d8`。`verify-release.js` 14/14 在发行目录与完整包解压副本均通过（`/tmp/spl1524-verify-release.log`、`/tmp/spl1524-verify-release-zip.log`）；完整包与源码包 `unzip -tq` 无错误；源码包 96 个普通文件（104 条目）、无 `node_modules`，解压后复跑 window-state 19/19、main-launch 50/50、logger 18/18、log-viewer 14/14、config 23/23、lan 10/10、curseforge 8/8、content 23 项均通过。
  - 真实网络自检（源码目录，全新目录 `/tmp/spl1524-selftest`）：1.21.4 `--full` 首次拉取 `content-type-2.3.jar` 时遇瞬时 `fetch failed`，同目录重试第 1 次即 54.6 s 通过；版本清单 936 个（最新 26.4.1）、客户端 27.0 MB 且 SHA-1 与官方清单一致、依赖库 70/70、资源 4041/4041、classpath 71 项缺失 0、Java 要求 21 且检测到 Java 21/11、Fabric 0.20.1、Modrinth 搜索 39 条首条 Sodium、启动参数 UA 版本 1.5.24、启动链路 OK（`/tmp/spl1524-selftest.log`）。
  - 更新链路实测：本地模拟 1.5.23 发行 asar 解包副本 `check` 74 ms 识别 1.5.24（size 105,407,320、SHA-256 `d828f537...`、hasUpdate=true），`stageUpdate` 4,834 ms，暂存 `resources/app.asar`、`StartPro-Web.html`、`README.md`、`运行说明.txt` 与 1.5.24 发行目录逐字节一致（`/tmp/spl1524-from1523-update.log`）。发布后用线上 `update.json` 与 GitHub Release 复测：`check` 3,634 ms，`stageUpdate` 9,238 ms（下载层强制 SHA-256 校验），暂存四个文件与发行目录逐字节一致（`/tmp/spl1524-online-update.log`）。
  - 线上核对：Pages 构建 4 轮轮询约 30 s 变为 `built commit=62b0271`；下载站 `index.html`、`update.json`、`SHA256SUMS.txt` 与仓库逐字节一致，raw 回退 `update.json` 一致；Release `v1.5.24` 非 draft/非 prerelease（published_at `2026-12-21T09:18:42Z`，本地 17:18:42），三附件均 `uploaded`（完整包 105,407,320 B、源码包 996,772 B、校验文件 197 B），服务端小附件下载与仓库 `SHA256SUMS.txt` 一致、源码包 HEAD `content-length` 996,772；另从 GitHub Release 下载源码包（前 3 次 120 s 超时第 4 次成功）核对 SHA-256 `f8f74467...`，包内版本 1.5.24、无 `node_modules`，线上包内 window-state 19/19 与 main-launch 50/50 通过，并复跑 35 步界面冒烟通过。
- 发布：是，已发布 v1.5.24（https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.24 ），功能提交 `2c08c6c894147688557f706bb8193c87230fc7e4`、tag `v1.5.24` 指向该提交，下载站同步提交 `62b0271b2224e4bddbad4cbc4e18a184876bb82a` 已推送 `origin/main`；三附件：
  - `StartPro-Launcher-1.5.24.zip`（105,407,320 B）SHA-256：`d828f537a63085a0dddef0a34c540864fa62cf026bb841648c4c7f4bcff5aa2b`。
  - `StartPro-Launcher-1.5.24-source.zip`（996,772 B、96 个普通文件、无 `node_modules`）SHA-256：`f8f74467a31530b5213b11ffa6e1ec68ffe9d42c8cb280084813649dd0db12c7`。
  - `StartPro-Launcher-1.5.24-SHA256SUMS.txt`（197 B）SHA-256：`4e35cb23089e3ea96a4f67cce08193d09413a57d94c01d2b581b05a85145f391`。
  - 下载站同步内容：`index.html` 的导航/首屏/流程说明/下载卡版本、完整包与源码包链接、文件名、日期说明、两项 SHA-256、当前日志卡全部改为 1.5.24，原 1.5.23 日志卡改为“版本回顾”；`update.json` 更新为 1.5.24 的版本、说明、下载地址、SHA-256、size 与 publishedAt `2026-12-21`；`SHA256SUMS.txt` 更新为 1.5.24 两项哈希。
- 遗留/下轮优先：
  - 上一轮优先遗留“窗口尺寸仅保存宽高、未持久化位置与多显示器场景”已解决（窗口位置/尺寸已持久化并支持多显示器/离屏恢复）。
  - 日志查看器仍只合并展示最近日志与列出文件，尚不支持按历史轮转文件单独切换查看，诊断/反馈入口也还未一键附带脱敏日志报告，继续作为下轮优先候选。
  - 多显示器恢复目前通过窗口状态单元测试、主进程模拟 `screen` 场景与真实 `Config` 临时目录验证；尚未在真实 Windows 多显示器/混合 DPI 硬件上做桌面实机验证；后续可在 Windows 实机补多屏拖动、拔插屏与分辨率变化验收。
  - 其余历史边界保持不变：CurseForge 个别未标注加载器的旧项目严格筛选会判不兼容；ZIP64/分卷/特殊 ZIP、NeoForge 实机安装、Windows 实机自更新、macOS 自动安装及分段 `.tmp` 跨进程恢复边界同前；本轮 GitHub 推送与 Release 创建成功（当前 gh CLI 不支持 `--latest`，去掉后创建成功），但 Release 源码包下载出现 3 次 120 s 超时后成功，GitHub 下载链路仍偶发抖动。
- 本轮结束：2026-12-21 17:32（自 2026-12-21 17:01:08 起实际迭代约 31 分钟，满足不少于 30 分钟约束）。
### 1.5.25：日志查看器支持按轮转文件单独切换与按文件导出

- 改动：
  1. 日志读取按文件隔离：`core/logger.js` 新增 `currentName` 与白名单解析 `resolveLogName(name)`（只允许当前 `launcher.log` 与已配置的 `launcher.1..keep-1.log` basename，拒绝路径、空值与未知名称），导出 `readFile(name, maxLines=5000)` 读取指定文件尾部行，未知/缺失/非法/越界输入安全返回空数组；既有 `readRecent/listFiles/tail` 行为保持不变。`core/log-viewer.js` 新增并导出 `normalizeLogFile(value, files)`（空值、`all`、未知名称、路径穿越或非当前列表内文件名一律回退 `'all'`，只接受列表内精确名称）与 `describeLogFile(file)`（全部日志或单文件范围描述，去除换行并截断到 120 字符），`buildLogReport` 头部在“导出日志行数”后新增“日志范围”行。
  2. 主进程日志 IPC：`main.js` 的 `logs:read` 在取得文件列表后按 `normalizeLogFile` 解析 `selectedFile`，`all` 读取全部日志尾部行、单文件调用 `readFile`，响应新增 `selectedFile` 与 `scopeLabel` 并保留原 `file` 完整路径；`logs:export` 同样按选中文件重新读取最近 5000 行并生成报告，空结果错误区分筛选无匹配、尚无启动器日志、所选日志文件为空或已被轮转清理，审计日志新增 `scope` 字段并返回 `selectedFile`。
  3. 渲染层与网页预览：`renderer/js/pages/more.js` 日志查看器工具栏新增 `#llFile` 文件下拉（全部日志 + 当前/历史文件名、当前/历史标签与大小），`onMount` 增加 `selectedFile` 状态与 `renderFileOptions`；切换文件立即重新读取并同步范围、行数、错误/警告统计、筛选/搜索、空内容提示与路径说明；选中文件已被轮转清理时回退到全部日志；导出调用附带当前 `file`，Toast 标注导出范围。`renderer/css/pages.css` 新增 `.ll-file` 下拉样式及 720px 以下移动端自适应。`renderer/js/api.js` 网页预览 Mock 新增历史轮转日志与 `launcher.log`/`launcher.1.log` 文件列表、按文件读取与导出，默认全部模式为历史+当前共 10 行，同步演示版本为 1.5.25。
  4. 测试与文档：`scripts/logger-test.js` 18→20 项（逐文件读取当前/.1/.2 文件、行号时间区间、尾部行数、未知/越界/路径穿越/空值安全返回）；`scripts/log-viewer-test.js` 14→17 项（文件白名单回退、范围描述去换行、单文件报告仅含所选行，导出头部行数断言 11→12）；`scripts/main-launch-test.js` 50→53 项（文件列表、全部与单文件读取统计、路径穿越回退、按文件导出与审计 scope）；`scripts/ui-smoke.js` 35→36 步（新增按轮转文件切换与导出步骤，校验 3 个下拉选项、历史/当前行数与标记、切换与导出参数）。版本号与 UA/演示版本升到 1.5.25（`package.json`、`package-lock.json`、`core/{accounts,curseforge,diagnostics,modrinth,net}.js`、`main.js`、`renderer/index.html`、`renderer/js/api.js`、`scripts/{logger-test,log-viewer-test}.js`、`运行说明.txt`），两份 README 同步并新增 `## v1.5.25 修复`，`运行说明.txt` 百宝箱日志条目更新为可在全部/当前/历史文件间切换并按当前文件导出，重建 `StartPro-Web.html`。
- 验证：
  - 语法检查：`node --check` 在源码目录、发行 asar 解包副本与源码包解压副本各覆盖 79 个 JS 文件全部通过；`git diff --check` 通过。
  - 离线回归：25 组在源码目录、1.5.25 发行 asar 解包副本干净环境（`env -u NODE_PATH -u NODE_OPTIONS`）与 1.5.25 源码包解压目录各完整通过一次——diagnostics（通过）、updater 19、net 41、launch（通过）、config 23、crash 7、installer 13、install 7、saves 6、java 19、accounts 21、version 39、servers 25、packexport 18、content 23、modrinth 3、curseforge 8、repair 31、authlib 4、launch-session 24、main-launch 53、lan 10、logger 20、window-state 19、log-viewer 17；日志见 `/tmp/spl1525-suite.log`、`/tmp/spl1525-asar-suite.log`、`/tmp/spl1525-src-suite.log` 及对应 `*-test-*.log`。另做边界核验：`keep=20` 写满 20 个文件后 `launcher.19.log` 可读、越界 `launcher.20.log` 为空，`../launcher.log` 与 `null` 返回空，`normalizeLogFile` 对路径穿越回退 `all`、合法文件名保留，`describeLogFile` 去除换行，单文件导出报告含“日志范围: 单文件 launcher.1.log”与版本行。
  - 界面冒烟：`ui-smoke.js` 36 步在桌面源码、`StartPro-Web.html`、发行 asar 解包副本与源码包解压副本均通过，无 JS 异常；日志查看器新增步骤验证默认全部日志 10/10、按 `launcher.1.log` 切换后 2/2 且显示历史标记、按 `launcher.log` 切换后 8/8、再切回历史文件导出时传入 `file='launcher.1.log'`、level=all、query 为空。
  - 发行包：`resources/app.asar` 1,606,417 B、90 条目，SHA-256 `5daba4f91398de8ef5721fdd947c5007682b3cb3772cbd46a50902423f66c525`；`StartPro-Web.html` 629,972 B、SHA-256 `56e8b384eebb8a72a68167e80f34889956ecd0dd970309208f965fe276707c5d`；README 44,412 B、SHA-256 `ed49ca3f5e9812a738a44d3c6b296a4c86cd79d490647edeae06957da82a95bf`；`运行说明.txt` 6,256 B、SHA-256 `9af041b18d0352ef1f3f9abbbe8c5806bd1f19e623118aaf96db19deea3f607d`。`verify-release.js` 14/14 在发行目录与完整包解压副本均通过（`/tmp/spl1525-verify-release.log`、`/tmp/spl1525-verify-release-zip.log`）；完整包与源码包 `unzip -tq` 无错误、SHA256SUMS 校验通过；源码包 96 个普通文件（104 条目）、无 `node_modules`，解压后全部 25 组离线回归与 36 步界面冒烟通过。
  - 真实网络自检（源码目录，全新目录 `/tmp/spl1525-selftest`）：1.21.4 `--full` 一次通过，用时 41.8 s；版本清单 936 个（最新 26.4.1）、客户端 27.0 MB 且 SHA-1 与官方清单一致、资源 4041/4041、classpath 71 项缺失 0、Java 要求 21 且检测到 Java 21/11、Fabric 0.20.1（合并后 classpath 79 项）、Modrinth 搜索 39 条首条 Sodium、启动参数 UA 版本 1.5.25、启动链路 OK（`/tmp/spl1525-selftest.log`）。
  - 更新链路实测：本地模拟用 1.5.24 发行 asar 解包副本 `check` 57 ms 识别 1.5.25（size 105,411,981、SHA-256 `71cd8239...`、hasUpdate=true），`stageUpdate` 4,885 ms，暂存 `resources/app.asar`、`StartPro-Web.html`、`README.md`、`运行说明.txt` 与 1.5.25 发行目录逐字节一致（`/tmp/spl1525-update-check.js` 输出）。发布后用线上默认 `update.json` 与 GitHub Release 复测：`check` 2,325 ms，`stageUpdate` 9,162 ms（下载层强制 size 与 SHA-256 校验），暂存四个文件与发行目录逐字节一致（`/tmp/spl1525-online-update.log`）。
  - 线上核对：Pages 轮询约 30 s 变为 `status=built commit=ccc8f63`；下载站 `index.html`（320,884 B）、`update.json`（1,050 B）、`SHA256SUMS.txt`（197 B）与仓库逐字节一致，raw 回退 `update.json` 一致；首页包含 1.5.25 导航/首屏/流程说明/下载卡版本、新下载链接与两项新哈希、1.5.25 当前日志卡及 1.5.24 版本回顾卡且无旧 v1.5.24 下载链接（拉取过程中遇 1 次 503、1 次 45 s 超时，均经重试后成功）。Release `v1.5.25` 非 draft/非 prerelease（published_at `2026-12-21T10:23:42Z`，本地 18:23:42），三附件均 `uploaded`（完整包 105,411,981 B、源码包 1,007,134 B、校验文件 197 B），且为 GitHub latest；从 Release 下载校验文件与源码包与本地逐字节一致，源码包 SHA-256 `44456d33...`。
- 发布：是，已发布 v1.5.25（https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.25 ），功能提交 `dc9b9ffd68b0b5b65d3ca939b6bf5723f4310f0b`、tag `v1.5.25` 指向该提交，下载站同步提交 `ccc8f638341f81f8e382f1f417e8b38bc4155eb6` 已推送 `origin/main`；三附件：
  - `StartPro-Launcher-1.5.25.zip`（105,411,981 B）SHA-256：`71cd82398bdca6e4a84af73bbd4bd0a8bd5c9171a66ff363c8b350f4f67cc9b0`。
  - `StartPro-Launcher-1.5.25-source.zip`（1,007,134 B、96 个普通文件、无 `node_modules`）SHA-256：`44456d33820f92113e80656e98a41a3cdb8d748a6947ccaec038334733dd85f7`。
  - `StartPro-Launcher-1.5.25-SHA256SUMS.txt`（197 B）SHA-256：`b650d4a20c22d3c9ce1a18277ce6402795ac86941168820031dc9eb25d011d3b`。
  - 下载站同步内容：`index.html` 的导航/首屏/流程说明/下载卡版本、完整包与源码包链接、文件名、日期说明、两项 SHA-256、当前日志卡全部改为 1.5.25，原 1.5.24 日志卡改为“版本回顾”；`update.json` 更新为 1.5.25 的版本、说明、下载地址、SHA-256、size（105411981）与 publishedAt `2026-12-21`；`SHA256SUMS.txt` 更新为 1.5.25 两项哈希。
- 遗留/下轮优先：
  - 上一轮首选遗留“日志查看器按历史轮转文件单独切换查看”已解决（并补齐按文件导出、白名单安全回退、范围标注与网页 Mock）。
  - 诊断/反馈入口一键附带脱敏日志报告仍未实现，继续作为下轮优先候选；后续也可评估在诊断报告中注明日志文件范围。
  - 真实 Windows 多显示器/混合 DPI 恢复与 Windows 实机自更新仍未实机验收；macOS 自动安装边界同前。
  - 其余历史边界保持不变：CurseForge 个别未标注加载器的旧项目严格筛选会判不兼容；ZIP64/分卷/特殊 ZIP、NeoForge 实机安装、分段 `.tmp` 跨进程恢复与源文件变化依赖最终 SHA 边界同前；本轮 GitHub Pages 拉取偶发 503/超时，重试后全部成功，网络/Pages 抖动仍需留意。
- 本轮结束：2026-12-21 18:33（自 2026-12-21 18:02:41 起实际迭代约 30 分钟（30 分 19 秒），满足不少于 30 分钟约束）。
### 1.5.26：诊断/反馈入口一键附带脱敏诊断与日志报告

- 改动：
  1. 诊断与反馈合并报告：新增纯函数模块 `core/diagnostics-report.js`，导出 `normalizeDiagnosticsResult`、`buildDiagnosticsReport`、`redactHomePaths` 与 `cleanLine`。对渲染层传入的检查结果做结构校验并按检查项重算通过/警告/失败/提示计数与评分（不信任传入 `score`/`counts`），空结构或仅含无效项视为无结果；报告头部包含启动器版本、运行平台、生成/诊断时间、游戏版本、重算评分、检查结论、日志范围与附带日志行数，正文按「结果/分组/标题/详情/建议操作」单行输出（清理换行、截断超长字段、排除未知修复动作），随后附带与日志查看器同格式的脱敏日志报告；缺少有效检查结果时拒绝生成，空日志仍输出 0 行报告。
  2. 报告脱敏加固：诊断详情与日志正文二次脱敏，`core/logger.js` 的 `redactText` 补充识别日志/异常直接夹带的 JSON 键值形式 `accessToken`、`refresh_token`、`apiKey`、`password`、`cookie` 等敏感字段；`redactHomePaths` 将本机用户目录（含正/反斜杠、JSON 反斜杠转义路径）替换为 `<用户目录>`，避免反馈 Issue 暴露系统用户名。
  3. 主进程与预加载：`main.js` 将原 `diagnostics:run` 逻辑抽为 `runFullDiagnostics(logs)`，新增 `buildDiagnosticsReportPayload` 与 `diagnostics:copyReport`、`diagnostics:exportReport` IPC；复制/导出默认附带最近 5000 行启动器日志（`all` 读取全部含轮转历史，单文件沿用 `normalizeLogFile` 白名单，未知名称/路径穿越回退 `all`），支持 `level`/`query` 筛选；复制超过 2 MB 拒绝并提示改用导出，取消保存不写文件；导出默认文件名为 `StartPro-诊断报告-YYYYMMDD-HHmm.txt`，复制/导出均写入带分数、行数、范围与版本的审计日志。`preload.js` 暴露 `diagnostics.copyReport` / `diagnostics.exportReport`。
  4. 全面检查与反馈页：`renderer/js/diagnostics.js` 在结果页新增“复制反馈信息”“导出报告…”按钮与脱敏说明，检查完成后可用；增加重查序号，旧检查结果晚到时不覆盖新结果，报告生成中禁用按钮，成功后 Toast 显示附带行数/导出路径，失败提示错误原因；`renderer/css/diagnostics.css` 增加说明样式与底部按钮窄屏换行。`renderer/js/pages/more.js` 在更多侧栏新增「反馈」页（与首次启动提示「更多 → 反馈」一致），提供复制反馈信息、导出反馈报告…、打开 GitHub Issues，以及运行全面检查/查看启动器日志快捷入口；反馈页复制/导出不传 `result`，由主进程自动重新运行全面检查并按当前设置收集日志；按钮生成中显示进度、取消导出恢复原说明、失败恢复说明并解锁、成功更新提示说明；`renderer/css/pages.css` 增加反馈页样式及 720px 以下按钮自适应。`renderer/js/api.js` 网页预览 Mock 同步提供 `diagnostics.copyReport`/`exportReport` 与合并报告文本，演示版本升到 1.5.26。
  5. 测试与文档：新增 `scripts/diagnostics-report-test.js`（9 项：结果规整与评分重算、空结构拒绝、缺结果抛错、报告头部/分组/单行详情、凭据与用户目录二次脱敏、Windows 转义路径、筛选与文件范围、空日志 0 行）；`scripts/logger-test.js` 20→21 项（JSON 键值敏感字段脱敏且普通字段保留）；`scripts/diagnostics-report-test.js` 同时覆盖 JSON 敏感键在合并日志中的脱敏；`scripts/main-launch-test.js` 53→57 项（`diagnostics:copyReport` 重算评分与脱敏写剪贴板、`diagnostics:exportReport` 按筛选导出/非法文件名回退/审计 scope、取消保存不写文件、无有效结果自动重新执行检查）；`scripts/ui-smoke.js` 36→38 步（新增全面检查弹窗复制/导出脱敏诊断报告步骤、反馈页一键复制/导出/自动检查参数/GitHub Issues 链接/日志与检查入口步骤）。版本号、UA 与演示版本升到 1.5.26（`package.json`、`package-lock.json`、`core/{accounts,curseforge,diagnostics,modrinth,net}.js`、`main.js`、`renderer/index.html`、`renderer/js/api.js`、`scripts/{logger-test,log-viewer-test}.js`、`运行说明.txt`），`package.json` 增加 `test:diagnostics-report`；两份 README 同步更新版本、能力表（全面检查补充一键导出、新增“问题反馈”行）、目录结构、回归命令与 `## v1.5.26 修复`；`运行说明.txt` 日志与反馈条目更新；重建 `StartPro-Web.html`。
- 验证：
  - 语法检查：`node --check` 在源码目录、发行 asar 解包副本与源码包解压副本各覆盖 81 个 JS 文件全部通过；`git diff --check` 通过。
  - 离线回归：26 组（原 25 组 + 新增 `diagnostics-report` 9 项）在源码目录、1.5.26 发行 asar 解包干净环境（`env -u NODE_PATH -u NODE_OPTIONS`）、源码包解压目录（`NODE_PATH=/tmp/tools/node_modules`）与完整包 asar 解包干净环境各完整通过一次——diagnostics（通过）、diagnostics-report 9、updater 19、net 41、launch（通过）、config 23、crash 7、installer 13、install 7、saves 6、java 19、accounts 21、version 39、servers 25、packexport 18、content 23、modrinth 3、curseforge 8、repair 31、authlib 4、launch-session 24、main-launch 57、lan 10、logger 21、window-state 19、log-viewer 17；日志见 `/tmp/spl1526-suite.log`、`/tmp/spl1526-asar-suite.log`、`/tmp/spl1526-src-suite.log` 及对应 `*-test-*.log`、`/tmp/spl1526-*-test.log`。
  - 界面冒烟：`ui-smoke.js` 38 步在源码目录、`StartPro-Web.html` 网页版、发行 asar 解包、源码包解压与完整包 asar 解包均通过、无 JS 异常；新增步骤验证全面检查完成后报告按钮启用、复制/导出都携带当前检查结果且同一对象、参数 `file=all/level=all/query=''`、成功后按钮恢复；反馈页侧栏入口、复制/导出不传 `result`（由主进程自动检查）、说明与按钮文案恢复、GitHub Issues 链接精确为仓库 Issues 地址、日志与全面检查快捷入口均打开正常。另做 390×780 窄屏布局检查通过（反馈页 3 个操作按钮与卡片无横向溢出，全面检查弹窗 4 个底部按钮在弹窗内换行且无溢出、无 JS 异常，`/tmp/spl1526-mobile-check.log`），以及反馈页报告生成失败路径检查通过（Toast 显示错误、说明恢复、按钮解锁且文案恢复，`/tmp/spl1526-error-path.log`）。
  - 真实诊断集成：以 1.21.4 自检目录 `/tmp/spl1526-selftest` 运行真实 `core/diagnostics.js`，结果规整为 18 项检查（通过 16、警告 1、提示 1，评分 92），生成合并报告含真实分组、日志与 `<用户目录>` 替换，日志中 `token` 与 JSON `apiKey` 原文不出现（`REAL_DIAG_REPORT_OK`）。
  - 发行包：`resources/app.asar` 1,630,002 B、91 条目（35 个 core 模块 + `node_modules/adm-zip@0.5.18` 23 条目），SHA-256 `7495c9b22d14cd164ddb29a2fa5725f3281573104b0499f6f630c89217e7afdb`；`StartPro-Web.html` 642,399 B、SHA-256 `43918b7c48a84e40b6b75e027d2d39c11fb60f872739a69bae8aa9291befae2b`；README 48,071 B、SHA-256 `456bd2d00f037c2f285fa484c5f43fedeb4e3a55ee921e52125ccce953485c32`；`运行说明.txt` 6,666 B、SHA-256 `b2e6654c844d5957ac434df702310b6f1a509f6b0123f7fa206e725cc147e8cb`。`verify-release.js` 14/14 在发行目录、完整包解压副本与从 GitHub Release 下载的完整包解压副本均通过（`/tmp/spl1526-verify-release.log`、`/tmp/spl1526-verify-release-full-unzip.log`、`/tmp/spl1526-verify-release-dl.log`）；`unzip -tq` 完整包与源码包无错误，`sha256sum -c` 两项通过；源码包 98 个普通文件（106 条目）、无 `node_modules`，解压后 26 组离线回归与 38 步界面冒烟通过。从 GitHub Release 下载的完整包 asar 解包后复跑 main-launch 57/57、diagnostics-report 9/9、logger 21/21 与 38 步界面冒烟通过；下载的源码包解压后复跑 main-launch 57/57、diagnostics-report 9/9 与 38 步界面冒烟通过。
  - 真实网络自检（源码目录，全新目录 `/tmp/spl1526-selftest`）：1.21.4 `--full` 一次通过，用时 29.3 s；版本清单 936 个（最新 26.4.1）、客户端 27.0 MB 且 SHA-1 与官方清单一致、资源 4041/4041、classpath 71 项缺失 0、Java 要求 21 且检测到 Java 21/11、Fabric 0.20.1（合并后 classpath 79 项）、Modrinth 搜索 39 条首条 Sodium、启动参数 UA 版本 1.5.26、启动链路 OK（`/tmp/spl1526-selftest.log`）。
  - 更新链路实测：本地模拟用 1.5.25 发行 asar 解包副本（`/tmp/spl1526-from1525-asar`）经本地 HTTP 清单检查 56 ms 识别 1.5.26（size 105,422,472、SHA-256 `919dfeac...`、hasUpdate=true），`stageUpdate` 4,682 ms，暂存四个文件与 1.5.26 发行目录逐字节一致（`/tmp/spl1526-local-update.log`）。发布后用线上默认 `update.json` 与 GitHub Release 复测：`check` 4,775 ms、`stageUpdate` 7,819 ms（下载层强制 size 与 SHA-256 校验），暂存 `resources/app.asar`、`StartPro-Web.html`、`README.md`、`运行说明.txt` 四个文件与发行目录逐字节一致（`/tmp/spl1526-online-update.log`）。
  - 线上核对：Pages 构建 `status=built commit=c8b2366`（约 32 秒后完成）；下载站 `index.html`（322,664 B）、`update.json`、`SHA256SUMS.txt` 与仓库逐字节一致，raw 回退 `index.html`、`update.json`、`SHA256SUMS.txt` 均一致；首页包含 1.5.26 导航/首屏/流程说明/下载卡版本、新下载链接与两项新哈希、1.5.26 当前日志卡及 1.5.25 版本回顾卡，无旧 v1.5.25 下载链接。Release `v1.5.26` 非 draft/非 prerelease（published_at `2026-12-21T11:21:51Z`，本地 19:21:51），为 GitHub latest，三附件均 `uploaded`（完整包 105,422,472 B、源码包 1,023,918 B、校验文件 197 B）；从 Release 下载三附件与本地逐字节一致。
- 发布：是，已发布 v1.5.26（https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.26 ），功能提交 `462d2e906ff18f624de558131268900f1377b5ee`、annotated tag `v1.5.26`（对象 `1ea47cbc4ad2abe8434bcd16049578b2fc55b938`）指向该提交；下载站同步提交 `c8b23662326757d8aafe4d223247a6b3391d2601` 已推送 `origin/main`；三附件：
  - `StartPro-Launcher-1.5.26.zip`（105,422,472 B）SHA-256：`919dfeac06bb566e6635c1b54f74b79a328f8eafd23a46591a4661aef8f10e03`。
  - `StartPro-Launcher-1.5.26-source.zip`（1,023,918 B、98 个普通文件、106 条目、无 `node_modules`）SHA-256：`dfe4b22da2717b6bd4674f050668f1ab9d6475001893363e7ea592b3c95b2d11`。
  - `StartPro-Launcher-1.5.26-SHA256SUMS.txt`（197 B）SHA-256：`a00ab47e8f184c3f37b35a82e6fdb881369f3f8b0246344ea7ff9381a7bee0a5`。
  - 下载站同步内容：`index.html` 的导航/首屏/流程说明/下载卡版本、完整包与源码包链接、文件名、日期说明、两项 SHA-256、当前日志卡全部改为 1.5.26，原 1.5.25 日志卡改为“版本回顾”；`update.json` 更新为 1.5.26 的版本、说明、下载地址、SHA-256、size（105422472）与 publishedAt `2026-12-21`；`SHA256SUMS.txt` 更新为 1.5.26 两项哈希。
- 遗留/下轮优先：
  - 上一轮首选遗留“诊断/反馈入口一键附带脱敏日志报告”已解决（并补齐更多页「反馈」入口、全面检查结果页一键复制/导出、自动重新检查、JSON 敏感键与用户目录脱敏、审计与网页预览 Mock）。
  - 反馈报告当前自动替换本机用户目录与凭据字段，但游戏目录在用户目录之外的自定义绝对路径（如其他盘符/挂载点）仍会原样保留，可在下轮评估增加“完全匿名路径”或可勾选的脱敏范围；反馈页暂不支持先预览再复制/导出，可考虑增加只读预览与行数/敏感项提示。
  - 真实 Windows 多显示器/混合 DPI 恢复与 Windows 实机自更新仍未实机验收；macOS 自动安装边界同前。
  - 其余历史边界保持不变：CurseForge 个别未标注加载器的旧项目严格筛选会判不兼容；ZIP64/分卷/特殊 ZIP、NeoForge 实机安装、分段 `.tmp` 跨进程恢复与源文件变化依赖最终 SHA 边界同前；本轮 GitHub 推送、Release 创建、附件下载与 Pages 构建均成功，Pages 首次拉取仍有短暂 CDN 缓存延迟，带 cache-busting 重试后一致。
- 本轮结束：2026-12-21 19:31（自 2026-12-21 19:00:35 起实际迭代约 30 分钟（30 分 16 秒），满足不少于 30 分钟约束）。
### 1.5.27：反馈报告只读预览与自定义本地路径脱敏

- 改动：
  1. 自定义本地路径脱敏：`core/diagnostics-report.js` 新增并导出 `redactLocalPaths(text, entries)`，内部 `pathVariants()` 生成普通路径、正反斜杠与 JSON 反斜杠转义形式（去掉尾斜杠后原始长度至少 4 才处理）；`redactHomePaths` 改为复用该函数；`buildDiagnosticsReport(opts)` 新增可选 `localPaths`，返回前把所有路径按最长优先替换为占位符（本机用户目录 → `<用户目录>`、游戏目录 → `<游戏目录>`、配置目录 → `<配置目录>`），报告「说明」同步提示用户目录、游戏目录与配置目录均已脱敏。`main.js` 的 `buildDiagnosticsReportPayload` 传入 `config.get('gameDir')` 与 `config.root`（误写 `paths.userData` 已在实际运行前修正）。
  2. 只读报告预览：`main.js` 新增 IPC `diagnostics:previewReport`，返回 `ok/text/chars/bytes/lines/score/selectedFile/scopeLabel/result`，只做检查与报告生成并写“预览诊断与日志报告”审计日志，不改剪贴板、不写文件；`preload.js` 暴露 `diagnostics.previewReport`。
  3. 渲染层预览弹窗：`renderer/js/diagnostics.js` 在全面检查结果页与底部按钮区新增 `#dgPreview` 和 `showPreview(payload, opts)` 只读叠加弹窗，显示完整脱敏报告（转义后写入 `<pre class="dg-preview-text">`）、评分、附带日志行数、字符数/字节数、日志范围与状态提示，提供“复制报告”“导出报告…”与关闭按钮；预览弹窗复制/导出复用 `API.diagnostics.copyReport/exportReport`，优先使用 `payload.result` 避免反馈预览后再次重查；取消导出保留预览并更新状态，失败显示原因并解锁按钮；`PCL.diagnostics` 导出 `previewReport` 与 `showPreview`。
  4. 反馈页预览与图标修复：`renderer/js/pages/more.js` 新增「预览报告…」按钮（`data-fb-act="preview"`），点击后经 `PCL.diagnostics.previewReport(opts)` 自动重新检查并打开预览（不传旧 `result`），说明更新为可先预览确认且用户/游戏/配置目录脱敏；四个反馈按钮文字包进 `<span class="fb-btn-text">`，finally 只更新文字节点，修复执行按钮动作后 SVG 图标被 `textContent=original` 清除的问题。`renderer/js/api.js` 网页预览 Mock 新增 `diagnostics.previewReport`；`renderer/css/diagnostics.css` 新增预览弹窗样式，`renderer/css/base.css` 的 `.modal-foot` 加 `flex-wrap: wrap` 以适配窄屏。
  5. 测试与文档：`scripts/diagnostics-report-test.js` 9→11 项（自定义游戏/配置目录在 Windows 路径、正反斜杠与 JSON 转义形式下脱敏、嵌套/重叠路径最长优先、短路径与空项跳过）；`scripts/main-launch-test.js` 57→59 项（预览 IPC 不写剪贴板、不写文件、返回完整字段、自动检查和审计；预览后复制/导出复用结果）；`scripts/ui-smoke.js` 38→40 步（全面检查结果页先预览再复制/导出；反馈页预览自动重新检查并展示报告、按钮图标保留）；版本号、UA 与演示版本升到 1.5.27（`package.json`、`package-lock.json`、`core/{accounts,curseforge,diagnostics,modrinth,net}.js`、`main.js`、`renderer/index.html`、`renderer/js/api.js`、`scripts/{diagnostics-report-test,log-viewer-test,logger-test,main-launch-test}.js`、`运行说明.txt`），两份 README 同步并新增 `## v1.5.27 修复`，重建 `StartPro-Web.html`。
- 验证：
  - 语法检查：`node --check` 在源码目录 81 个 JS、发行 asar 解包副本、源码包解压副本 81 个 JS 全部通过；从 GitHub Release 下载的完整包 asar 与源码包解压后共 147 个 JS 文件全部通过；`git diff --check` 通过。
  - 离线回归：26 组在源码目录、完整包 asar 解包干净环境、源码包解压目录与下载的 Release 完整包 asar 解包目录各完整通过一次——diagnostics（通过）、diagnostics-report 11、updater 19、net 41、launch（通过）、config 23、crash 7、installer 13、install 7、saves 6、java 19、accounts 21、version 39、servers 25、packexport 18、content 23、modrinth 3、curseforge 8、repair 31、authlib 4、launch-session 24、main-launch 59、lan 10、logger 21、window-state 19、log-viewer 17；日志见 `/tmp/spl1527-suite.log`、`/tmp/spl1527-asar-suite.log`、`/tmp/spl1527-src-suite.log`、`/tmp/spl1527-dl-*-test.log` 及对应逐测试日志。
  - 界面冒烟：`ui-smoke.js` 40 步在源码、`StartPro-Web.html` 网页版、完整包 asar 解包、源码包解压与下载的 Release asar 解包均通过、无 JS 异常；新增步骤验证全面检查与反馈页先预览后复制/导出、反馈页预览不传旧结果、预览后按钮文字与 SVG 图标均保留。390×780 窄屏检查通过（反馈页 4 个按钮与预览弹窗 3 个底部按钮均换行无横向溢出，全面检查 5 个按钮无溢出）；错误/取消路径检查通过（反馈预览抛错后状态恢复且图标保留、预览弹窗复制失败显示原因并解锁、导出取消保留预览并更新状态，日志 `/tmp/spl1527-mobile-check.log`、`/tmp/spl1527-error-path.log`）。
  - 真实诊断集成：以 1.21.4 自检目录运行真实 `core/diagnostics.js` 生成报告，结果 18 项、评分 100，自定义 `<游戏目录>` 与本机 `<用户目录>` 均被替换，报告版本 1.5.27（`/tmp/spl1527-real-diag-check.log`，`REAL_DIAG_1527_OK`）。
  - 发行包：`resources/app.asar` 1,641,685 B、91 条目、版本 1.5.27，SHA-256 `f7ab02838004484e64af85eec13a3233e136eb8c2c0c8263ce3ffe3667e6aa6b`；`StartPro-Web.html` 650,936 B，SHA-256 `f7cfc46d8b89c7c33c91cd167ab7c7f1e6a1bb3a37701d57100f1c53f6d676e8`；`README.md` 50,204 B，SHA-256 `e775e7c6d3b5bb0c7fa26c05f8737e0980802bcaaef4beebc3ca01475eb89eb1`；`运行说明.txt` 6,815 B，SHA-256 `dab8003275cde676088b31fd4de77a73955f0b3cd4ad9fbddc1fdbcac0bcd25a`。`verify-release.js` 14/14 在发行目录、完整包解压副本与从 GitHub Release 下载的完整包解压副本均通过；完整包与源码包 `unzip -tq` 无错误、`sha256sum -c` 两项通过；源码包 98 个普通文件（106 条目）、无 `node_modules`。
  - 真实网络自检（源码目录，全新目录 `/tmp/spl1527-selftest`）：1.21.4 `--full` 一次通过，用时 28.2 s；版本清单 936 个、客户端 27.0 MB 且 SHA-1 与官方清单一致、资源 4041/4041、classpath 71 项缺失 0、Java 要求 21 且检测到 Java 21/11、Fabric 0.20.1（合并后 classpath 79 项）、Modrinth 搜索 39 条首条 Sodium、启动参数 UA 版本 1.5.27、启动链路 OK（`/tmp/spl1527-selftest.log`）。
  - 更新链路实测：本地模拟用 1.5.26 发行 asar 解包副本（`/tmp/spl1527-from1526-asar`）经本地 HTTP 清单 `check` 69 ms 识别 1.5.27（size 105,427,300、SHA-256 `74fbfb24...`、hasUpdate=true），`stageUpdate` 4,444 ms；发布后用线上默认 `update.json` 复测 `check` 1,475 ms、`stageUpdate` 9,364 ms（下载层强制 size 与 SHA-256 校验）；两次暂存的 `resources/app.asar`、`StartPro-Web.html`、`README.md`、`运行说明.txt` 均与 1.5.27 发行目录逐字节一致（`/tmp/spl1527-local-update.log`、`/tmp/spl1527-online-update.log`）。
  - 线上核对：Pages 构建约 34 秒后变为 `status=built commit=47224cd`；下载站 `index.html`（324,600 B）、`update.json`（1,187 B）、`SHA256SUMS.txt`（197 B）与仓库逐字节一致，raw 回退三文件均一致；首页包含 1.5.27 导航/首屏/流程说明/下载卡版本、新下载链接（4 处）与两项新哈希、1.5.27 当前日志卡及 1.5.26 版本回顾卡，无旧 v1.5.26 下载链接、旧文件名与旧哈希。Release `v1.5.27` 非 draft/非 prerelease（published_at `2026-12-21T11:53:56Z`，本地 19:53:56），为 GitHub latest，三附件均 `uploaded`（完整包 105,427,300 B、源码包 1,030,784 B、校验文件 197 B），从 Release 下载三附件与本地逐字节一致；下载的完整包再跑 26 组离线回归与 40 步界面冒烟全部通过。
- 发布：是，已发布 v1.5.27（https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.27 ），功能提交 `385127679a659c73ea3be55f964560bfcaca5d3c`、tag `v1.5.27` 指向该提交；下载站同步提交 `47224cdc40935520267819955d1c48e3474277a3` 已推送 `origin/main`；三附件：
  - `StartPro-Launcher-1.5.27.zip`（105,427,300 B）SHA-256：`74fbfb244d3f6405df3f99aa4ae78b507166c25cf0c3da19a254f44f5c2aec24`。
  - `StartPro-Launcher-1.5.27-source.zip`（1,030,784 B、98 个普通文件、106 条目、无 `node_modules`）SHA-256：`c6f91305ef51509db1880de275a2be2f885c07ed89c2a6838035d429c3b1fe81`。
  - `StartPro-Launcher-1.5.27-SHA256SUMS.txt`（197 B）SHA-256：`42679a4bef839a658e9d30ea43471c0c970f3c85f2674e674e64730f8c71abfd`。
  - 下载站同步内容：`index.html` 将 4 处下载链接段切到 `v1.5.27`，更新导航/首屏/流程说明/下载卡版本、文件名、日期说明、两项 SHA-256，新增 1.5.27 当前日志卡并把 1.5.26 改为“版本回顾”；`update.json` 更新为 1.5.27 的说明、下载地址、SHA-256、size（105427300）与 publishedAt `2026-12-21`；`SHA256SUMS.txt` 更新为 1.5.27 两项哈希。
- 遗留/下轮优先：
  - 上一轮首选遗留“自定义游戏目录路径脱敏与反馈前预览”已解决（并补齐全面检查结果页预览、预览弹窗复制/导出与反馈按钮图标保留）。
  - 当前脱敏由主进程传入用户目录、游戏目录与配置目录，Java 安装目录、系统目录等其他任意绝对路径仍会原样保留；下轮可评估更彻底的“完全匿名路径”或可勾选脱敏范围。
  - 只读预览当前完整展示返回的报告文本（最多 5000 行日志），暂未额外截断或折叠日志，可评估超长报告默认折叠日志正文并保留复制/导出完整内容。
  - 真实 Windows 多显示器/混合 DPI 恢复与 Windows 实机自更新仍未实机验收；macOS 自动安装边界同前。
  - 其余历史边界保持不变：CurseForge 个别未标注加载器的旧项目严格筛选会判不兼容；ZIP64/分卷/特殊 ZIP、NeoForge 实机安装、分段 `.tmp` 跨进程恢复与源文件变化依赖最终 SHA 边界同前；本轮 GitHub 推送、Release 创建、附件下载与 Pages 构建均成功，Pages 首次拉取仍有短暂 CDN 缓存延迟，带 cache-busting 复核后一致。
- 本轮结束：2026-12-21 20:03（自 2026-12-21 19:33:14 起实际迭代 30 分 33 秒（1833 秒），满足不少于 30 分钟约束）。
### 1.5.28：修复重复 IPC 注册、预览快照一致与路径脱敏扩大

- 改动：
  1. 修复重复 IPC 注册（启动阻塞级）：`main.js` 在 1.5.27 中误把 `diagnostics:copyReport` 注册了两次（第 691 行与第 712 行），真实 Electron 的 `ipcMain.handle` 遇到重复通道会直接抛错并中断 `registerIpc()`，导致启动阶段异常；本先把 `scripts/main-launch-test.js` 的 `ipcMain.handle` 桩改为与 Electron 一致地重复注册抛错，复现失败 `Attempted to register a second handler for 'diagnostics:copyReport'`（`/tmp/spl1528-repro-dup.log`），随后删除重复注册块；全量扫描确认 137 个 `handle()` 通道全部唯一，无其它重复 IPC。
  2. 主进程测试加固：`main-launch-test.js` 记录全部注册通道，新增“全部 IPC 通道唯一注册”断言；保留复现用严格桩，防止此后任何重复注册再次被测试桩静默覆盖。
  3. 预览快照与复制/导出逐字节一致：`main.js` 新增 15 分钟有效、最多 5 份的 `diagPreviewCache`；`diagnostics:previewReport` 生成随机 `previewId` 并缓存本次报告与元数据，`diagnostics:copyReport` / `diagnostics:exportReport` 优先通过 `previewId` 解析缓存快照，过期或缺失才回退重新生成。`renderer/js/diagnostics.js` 预览弹窗把 `previewId` 带入复制/导出参数，并把说明改为“复制和导出会原样沿用本次预览快照”；`renderer/js/api.js` 网页预览 Mock 同步提供预览缓存与 `resolveMockDiagReport`。修复预览后因新增审计日志或传入结果变化导致实际复制/导出内容与预览不一致的问题。
  4. 路径脱敏范围扩大：`main.js` 新增 `collectReportLocalPaths()`，汇总当前游戏目录、`gameFolders` 中全部自定义目录、配置目录、全局 `javaPath`、当前版本通过 `effectiveLaunch` 得到的独立 Java 路径，以及 `detectJavaList` 自动探测到的 Java 路径，分别标记 `<游戏目录>` / `<配置目录>` / `<Java路径>`/`<用户目录>`；`core/diagnostics-report.js` 的 `redactLocalPaths` 对 Windows 盘符或含反斜杠的路径按大小写不敏感匹配（正则转义），POSIX 路径仍用精确替换保持大小写敏感；报告“说明”同步更新。
  5. 测试与文档：`scripts/diagnostics-report-test.js` 11→12 项（Windows 路径普通/正斜杠/JSON 转义大小写不一致均脱敏、POSIX 大小写敏感）；`scripts/main-launch-test.js` 59→62 项（IPC 通道唯一、预览后复制/导出原样复用快照、自定义游戏文件夹与全局/版本/探测 Java 路径脱敏）；`scripts/ui-smoke.js` 预览步骤校验复制/导出携带 `previewId`（40 步）。版本号、UA 与演示版本升到 1.5.28（`package.json`、`package-lock.json`、`core/{accounts,curseforge,diagnostics,modrinth,net}.js`、`main.js`、`renderer/index.html`、`renderer/js/api.js`、`scripts/{diagnostics-report-test,log-viewer-test,logger-test,main-launch-test}.js`、`运行说明.txt`），两份 README 同步并新增 `## v1.5.28 修复`，`运行说明.txt` 更新反馈脱敏与快照说明，重建 `StartPro-Web.html`。
- 验证：
  - 语法检查：`node --check` 在源码目录 81 个 JS、发行 asar 解包副本 81 个 JS（含复制的测试脚本）与源码包解压目录 81 个 JS 全部通过（共 243 个，0 失败）；`git diff --check` 通过。
  - 离线回归：26 组在源码目录、1.5.28 发行 asar 解包干净环境（`env -u NODE_PATH -u NODE_OPTIONS`）与源码包解压目录各完整通过一次——diagnostics（通过）、diagnostics-report 12、updater 19、net 41、launch（通过）、config 23、crash 7、installer 13、install 7、saves 6、java 19、accounts 21、version 39、servers 25、packexport 18、content 23、modrinth 3、curseforge 8、repair 31、authlib 4、launch-session 24、main-launch 62、lan 10、logger 21、window-state 19、log-viewer 17；日志见 `/tmp/spl1528-suite.log`、`/tmp/spl1528-asar-*-test.log`、`/tmp/spl1528-src-*-test.log` 及 `/tmp/spl1528-suite.log` 对应日志。
  - 界面冒烟：`ui-smoke.js` 40 步在源码目录、`StartPro-Web.html` 网页版、发行 asar 解包与源码包解压均通过、无 JS 异常；新增断言验证预览弹窗复制/导出参数携带 `previewId='pv-test-1'`，反馈页预览返回 `previewId='pv-feedback-1'` 且按钮图标与文案恢复（日志 `/tmp/spl1528-ui-source.log`、`/tmp/spl1528-ui-web.log`、`/tmp/spl1528-ui-full-asar.log`、`/tmp/spl1528-ui-src-unzip.log`）。
  - 真实诊断集成：以 1.21.4 自检目录运行真实 `core/diagnostics.js`，结果 18 项、评分 84、报告 1,687 字符，确认 `<游戏目录>`、`<Java路径>` 与 `<用户目录>` 均替换、真实路径与 Java 路径原文不出现，报告版本 1.5.28（`/tmp/spl1528-real-diag-check.log`，`REAL_DIAG_1528_OK`）。
  - 发行包：`resources/app.asar` 1,644,383 B、91 条目、版本 1.5.28，SHA-256 `e737aee607a6a9cbc04aae7be32e65dd9be8c5ea4b8ae2769013b7de38d0e561`；`StartPro-Web.html` 651,598 B，SHA-256 `e33b3eae5d5e671d6abae69637af63b962df69a5e6836e1d00debfe8c7c39035`；`README.md` 52,395 B，SHA-256 `9fece0c5e5afd1b8bd980bcecebbacd92987bd407f202d3c3a96553b3447e1aa`；`运行说明.txt` 7,021 B，SHA-256 `2b9f26d0a3952522023b38fd2299bce141679825db917c6f801a509506d6443d`。`verify-release.js` 14/14 在发行目录与完整包解压副本均通过（`/tmp/spl1528-verify-release.log`、`/tmp/spl1528-verify-release-full.log`）；完整包与源码包 `unzip -tq` 无错误、`sha256sum -c` 两项通过；源码包 98 个普通文件（106 条目）、无 `node_modules`。
  - 真实网络自检（源码目录，全新目录 `/tmp/spl1528-selftest`）：1.21.4 `--full` 一次通过，用时 68.2 s；版本清单 936 个（最新 26.4.1）、客户端 27.0 MB 且 SHA-1 与官方清单一致、资源 4041/4041、classpath 71 项缺失 0、Java 要求 21 且检测到 Java 21/11、Fabric 0.20.1（合并后 classpath 79 项）、Modrinth 搜索 39 条首条 Sodium、启动参数 UA 版本 1.5.28、启动链路 OK（`/tmp/spl1528-selftest.log`）。
  - 更新链路实测：本地模拟用 1.5.27 发行 asar 解包副本（`/tmp/spl1528-from1527-asar`）经本地 HTTP 清单 `check` 32 ms 识别 1.5.28（size 105,429,280、SHA-256 `b4495d6c...`、hasUpdate=true），`stageUpdate` 2,486 ms；发布后用线上默认 `update.json` 复测 `check` 2,083 ms、`stageUpdate` 3,988 ms（下载层强制 size 与 SHA-256 校验）；两次暂存的 `resources/app.asar`、`StartPro-Web.html`、`README.md`、`运行说明.txt` 均与 1.5.28 发行目录逐字节一致（`/tmp/spl1528-local-update.log`、`/tmp/spl1528-online-update.log`）。
  - 线上核对：Pages 构建约 28 秒后变为 `status=built commit=9db202e`；下载站 `index.html`（326,369 B）、`update.json`（1,175 B）、`SHA256SUMS.txt`（197 B）与仓库逐字节一致，raw 回退 `index.html`、`update.json`、`SHA256SUMS.txt` 均一致（拉取期间遇到若干 503 与 45 秒超时，均经重试后成功）；首页 4 处下载链接段切到 `v1.5.28`，包含 1.5.28 导航/首屏/流程说明/下载卡版本、新文件名与两项新哈希、1.5.28 当前日志卡及 1.5.27 版本回顾卡，无旧 v1.5.27 下载链接、旧文件名与旧哈希。Release `v1.5.28` 非 draft/非 prerelease（published_at `2026-12-21T13:26:35Z`，本地 21:26:35），为 GitHub latest，三附件均 `uploaded`（完整包 105,429,280 B、源码包 1,034,099 B、校验文件 197 B）；从 Release 下载三附件与本地逐字节一致。
- 发布：是，已发布 v1.5.28（https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.28 ），功能提交 `816321262cd3befb4994c02e169616cc0d0a48e5`、tag `v1.5.28` 指向该提交；下载站同步提交 `9db202e4e35deb9d84fe69a35cd50f9c95cecb92` 已推送 `origin/main`；三附件：
  - `StartPro-Launcher-1.5.28.zip`（105,429,280 B）SHA-256：`b4495d6c9ee5eaffd0e04e0c8f9bb177884948717f6c4e7cd20f1214863e0b19`。
  - `StartPro-Launcher-1.5.28-source.zip`（1,034,099 B、98 个普通文件、106 条目、无 `node_modules`）SHA-256：`f367c190db7b7fed8803c19af6b58b2b0f795b928adad1b9d6ca915fefcacd24`。
  - `StartPro-Launcher-1.5.28-SHA256SUMS.txt`（197 B）SHA-256：`8f3c293972aeffdab34b5fef05fe63feb2d87287b780545dd7d5d7f72645c84c`。
  - 下载站同步内容：`index.html` 将 4 处下载链接段切到 `v1.5.28`，更新导航/首屏/流程说明/下载卡版本、文件名、日期说明、两项 SHA-256，新增 1.5.28 当前日志卡并把 1.5.27 改为“版本回顾”；`update.json` 更新为 1.5.28 的说明、下载地址、SHA-256、size（105429280）与 publishedAt `2026-12-21`；`SHA256SUMS.txt` 更新为 1.5.28 两项哈希。
- 遗留/下轮优先：
  - 1.5.27 遗漏的重复 IPC 注册已修复并补上严格回归桩；它说明真实 Electron 的启动期约束此前未被桩覆盖，Linux 云主机无 Electron 运行时，Windows 实机启动、实机自更新与 macOS 自动安装仍需后续验收（下轮可评估在可用环境补一次真实 Electron 启动冒烟）。
  - 报告脱敏已覆盖用户/游戏/配置目录、全部游戏文件夹、全局/版本/探测到的 Java 路径，但堆栈或第三方日志中的其他任意绝对路径（如 Mod 目录之外的工具路径、系统路径、其他盘符目录）仍可能原样保留；下轮可评估更彻底的通用路径匿名化或可勾选的脱敏范围。
  - 只读预览目前完整展示返回的报告文本（最多 5000 行日志），尚未默认折叠超长日志；可评估超长报告折叠日志正文但复制/导出仍保留完整快照。
  - 其余历史边界保持不变：CurseForge 个别未标注加载器的旧项目严格筛选会判不兼容；ZIP64/分卷/特殊 ZIP、NeoForge 实机安装、分段 `.tmp` 跨进程恢复与源文件变化依赖最终 SHA 边界同前；本轮 GitHub 推送、Release 创建、附件下载与 Pages 构建均成功（个别网络/Pages 瞬时 503 与超时经重试恢复）。
- 本轮结束：2026-12-21 21:34（自 2026-12-21 21:04:26 起实际迭代 30 分 22 秒（1822 秒），满足不少于 30 分钟约束）。
### 1.5.29：报告通用路径匿名化与超长日志预览折叠

- 改动：
  1. 未知本地路径通用匿名化：`core/diagnostics-report.js` 新增并导出 `redactGenericPaths(text)`，在已知占位符（用户目录、游戏目录、配置目录、Java 路径）替换后，把残留的 Windows 盘符路径（正反斜杠、JSON 双反斜杠、引号内含空格与无引号带空格路径）、UNC 共享路径和 POSIX 绝对路径（首段 ASCII 开头、后续分段允许中文）统一替换为 `<本地路径>`。实现先临时保护 `http(s)://` URL（含查询串斜杠）并在末尾还原；保留尾随标点、相对路径、版本号、日期与普通除法斜杠；POSIX 负向回顾包含 `>`，避免已替换后的 `<用户目录>/.minecraft` 等占位符后缀被二次改写。`buildDiagnosticsReport(opts)` 默认调用 `redactGenericPaths`，新增可选 `opts.redactUnknownPaths === false` 可关闭通用匿名化；报告头部「说明」同步更新。
  2. 超长日志预览折叠：`renderer/js/diagnostics.js` 新增 `PREVIEW_FOLD_MIN_LINES = 200`、`PREVIEW_FOLD_SHOW_LINES = 80`、`LOG_SECTION_MARK` 与 `previewFoldInfo(payload)` 并挂到 `PCL.diagnostics.previewFoldInfo`。日志正文超过 200 行时，只读预览默认展示检查结果、日志头部与前 80 行，末尾注明“已折叠其余 N 行日志（共 M 行）…复制/导出仍使用完整快照”；弹窗新增 `.dg-preview-fold` 折叠条（`#dgPreviewFold`、`#dgFoldHint`、`#dgPvFold` 按钮，含 `aria-expanded` 与 `aria-controls="dgPreviewText"`），按钮在「展开全部日志（M 行）」与「收起日志正文（仅看摘要）」间切换，展开/收起后滚动回顶部。复制与导出始终沿用原 `previewId` 完整快照，与折叠状态无关；短报告和无日志段文本不显示折叠条。
  3. 样式与文案：`renderer/css/diagnostics.css` 新增折叠条样式（`flex-wrap`、提示文本自适应、按钮 26px 高）；全面检查预览说明与 `renderer/js/pages/more.js` 反馈页 `#fbNote` 同步说明未知绝对路径统一替换为 `<本地路径>`、长日志默认折叠且复制/导出保留完整快照。
  4. 测试与文档：`scripts/diagnostics-report-test.js` 12→15 项（新增通用路径匿名化、占位符后缀不被二次改写、合并报告未知路径脱敏与 `redactUnknownPaths:false` 可关闭）；`scripts/main-launch-test.js` 62→63 项（未登记任意绝对路径统一脱敏并保留镜像 URL）；`scripts/ui-smoke.js` 40→41 步（320 行日志默认含第 1/80 行、不含第 81/320 行、显示折叠 240 行；展开后含第 320 行；复制携带 `previewId='pv-fold-1'` 且状态显示已复制 320 行；收起恢复摘要）。版本号、UA 与演示版本升到 1.5.29（`package.json`、`package-lock.json`、`core/{accounts,curseforge,diagnostics,modrinth,net}.js`、`main.js`、`renderer/index.html`、`renderer/js/api.js`、`scripts/{diagnostics-report-test,log-viewer-test,logger-test,main-launch-test}.js`、`运行说明.txt`）；两份 README 保持逐字节一致（当前版本、能力表、目录结构、回归命令、命令示例路径及新增 `## v1.5.29 修复`）；重建 `StartPro-Web.html`（655,652 B）。
- 验证：
  - 语法检查：源码 81 个 JS 全部 `node --check` 通过；发行 asar 解包副本 97 个 JS（含依赖）通过；源码包解压副本 81 个 JS 通过；`git diff --check` 通过。
  - 离线回归：26 组在源码目录、1.5.29 发行 asar 解包干净环境（`env -u NODE_PATH -u NODE_OPTIONS`）与源码包解压目录各完整通过一次（全 PASS、fail=0；日志 `/tmp/spl1529-src-*-test.log`、`/tmp/spl1529-asar-*-test.log`、`/tmp/spl1529-srcunzip-*-test.log`）。收尾在源码目录再次全量复跑 26 组，补齐 `NODE_PATH=/tmp/tools/node_modules` 后全部通过（该环境源码目录无 `node_modules`，依赖 adm-zip 的 6 组需 NODE_PATH，属测试环境条件，不是产品缺陷；日志 `/tmp/spl1529-final2-*-test.log`、`/tmp/spl1529-final3-*-test.log`）。
  - 界面冒烟：41 步在源码、`StartPro-Web.html` 网页版、发行 asar 解包、源码包解压均通过且无 JS 异常（`/tmp/spl1529-ui-source.log`、`/tmp/spl1529-ui-web.log`、`/tmp/spl1529-ui-full-asar.log`、`/tmp/spl1529-ui-src-unzip.log`）；390×780 窄屏检查通过（真实 `Emulation.setDeviceMetricsOverride` width=390，弹窗 30..360、折叠条宽 294、无横向溢出、折叠生效，`/tmp/spl1529-mobile-check.log`、`MOBILE_CHECK_OK`）。
  - 真实网络自检（源码，全新目录 `/tmp/spl1529-selftest`）：1.21.4 `--full` 一次通过，用时 64.3 s；版本清单 936 个（最新 26.4.1）、客户端 27.0 MB 且 SHA-1 与官方清单一致、资源 4041/4041、classpath 71 项缺失 0、Java 要求 21 且检测到 Java 21/11、Fabric 0.20.1（合并后 classpath 79 项）、Modrinth 搜索 39 条首条 Sodium、启动参数 UA 1.5.29、启动链路 OK（`/tmp/spl1529-selftest.log`）。
  - 真实诊断集成：基于 `/tmp/spl1529-selftest` 运行真实 `core/diagnostics.js`，结果 18 项、评分 100、报告 1,745 字符；`<本地路径>`、`<游戏目录>` 替换，`/opt/private-tool`、`/var/private-home`、`/tmp/spl1529-selftest` 与 `os.homedir()` 原文均不出现，镜像 URL 保留（`/tmp/spl1529-real-diag-check.log`，`REAL_DIAG_1529_OK`）。
  - 发行包：`resources/app.asar` 1,651,157 B、91 条目、版本 1.5.29，SHA-256 `8177332a9fcce2f0b3898938d9fe8c88439d7054366a769c0a081989b42423bb`；`StartPro-Web.html` 655,652 B，SHA-256 `b08d6eb5eeca65de25bbb334330d1284dc46284bea2cd0e9dc24eb7e7a4ceccb`；`README.md` 54,713 B，SHA-256 `87a2ef9357e6def474e1b5b7a715d0557e5a597b8434cf05996bd71ff457402f`；`运行说明.txt` 7,246 B，SHA-256 `b88eb185c1c27d668b8f1c08763569b9b51baa723593dc19c338dde246caa391`。`verify-release.js` 14/14 在发行目录与完整包解压副本通过（`/tmp/spl1529-verify-release.log`、`/tmp/spl1529-verify-release-full.log`、`/tmp/spl1529-final-verify-release.log`）；完整包与源码包 `unzip -tq` 无错误、`sha256sum -c` 通过；完整包解压后 asar/web/README 与发行目录 `cmp` 一致；源码包 98 个普通文件（106 条目）、无 `node_modules`。
  - 更新链路：本地模拟用 1.5.28 发行 asar 解包副本（`/tmp/spl1529-from1528-asar`）经本地 HTTP 清单 `check` 40 ms 识别 1.5.29（size 105,434,156、SHA-256 `571ea9c1...`、hasUpdate=true），`stageUpdate` 3,242 ms，暂存四个文件与发行目录逐字节一致（`/tmp/spl1529-local-update.log`）；发布后用线上默认 `update.json` 复测 `check` 4,741 ms、`stageUpdate` 4,818 ms，暂存 `resources/app.asar`、`StartPro-Web.html`、`README.md`、`运行说明.txt` 与发行目录逐字节一致（`/tmp/spl1529-update-online.log`，`UPDATE_ONLINE_OK`）。
  - 线上核对：Pages 构建约 21 秒后为 `status=built commit=bc92884`；下载站 `index.html`（328,166 B）、`update.json`（852 B）、`SHA256SUMS.txt`（197 B）与仓库逐字节一致，raw 回退三文件一致（拉取期间遇到 503 与 45 秒超时，重试后成功）；首页 4 处下载链接切到 `v1.5.29`，含导航/首屏/流程说明/下载卡版本、新文件名、两项新 SHA-256、1.5.29 当前日志卡与 1.5.28 版本回顾卡，无旧 v1.5.28 下载链接、旧文件名与旧哈希；线上附件 HEAD 最终返回 200、`Content-Length: 105434156`，用线上 `SHA256SUMS.txt` 校验 Release 下载的两个包均为 OK。Release `v1.5.29` 非 draft/非 prerelease（published_at `2026-12-21T14:19:24Z`，本地 22:19:24），为 GitHub latest，三附件均 `uploaded`（完整包 105,434,156 B、源码包 1,040,474 B、校验文件 197 B），从 Release 下载三附件与本地逐字节一致且校验通过。
- 发布：是，已发布 v1.5.29（https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.29 ），功能提交 `4a40939923d09e21e52483b8aee292fc432a8e97`、tag `v1.5.29` 指向该提交；下载站同步提交 `bc928847de86e87849c2a4e751b4663bb332537a` 已推送 `origin/main`；三附件：
  - `StartPro-Launcher-1.5.29.zip`（105,434,156 B）SHA-256：`571ea9c1275e596e3d3c89a61a751cdc9b8fd861857297d7d985b25422701501`。
  - `StartPro-Launcher-1.5.29-source.zip`（1,040,474 B、98 个普通文件、106 条目、无 `node_modules`）SHA-256：`8cbe9cfd986a9e088f3cba7e641e80133180563bc935a747947d386fe6714f43`。
  - `StartPro-Launcher-1.5.29-SHA256SUMS.txt`（197 B）SHA-256：`d1f735e83fedbad6e2d19b82f5d530874af6fe15c4ed3c9a7d989a7033168c92`。
  - 下载站同步内容：`index.html` 将 4 处下载链接切到 `v1.5.29` 并更新导航/首屏/流程说明/下载卡版本、文件名、日期说明、两项 SHA-256，新增 1.5.29 当前日志卡并把 1.5.28 改为「版本回顾」；`update.json` 更新为 1.5.29 的说明、下载地址、SHA-256、size（105434156）与 publishedAt `2026-12-21`；`SHA256SUMS.txt` 更新为 1.5.29 两项哈希。
- 遗留/下轮优先：
  - 上一轮首选遗留“其他任意绝对路径仍可能原样保留”与“只读预览未折叠超长日志”已解决。
  - 通用路径匿名化当前 POSIX 规则要求首段 ASCII 开头，未知的中文首段绝对路径不在覆盖内；无引号 Windows 带空格路径的末尾独立分段（如 `C:\Program Files` 的 `Files`）也可能无法并入，下轮可继续完善。
  - 真实 Electron 运行时仍不可用（Linux 云主机），Windows 实机启动、实机自更新与 macOS 自动安装待实机验收。
  - 其余历史边界保持不变：CurseForge 个别未标注加载器的旧项目严格筛选会判不兼容；ZIP64/分卷/特殊 ZIP、NeoForge 实机安装、分段 `.tmp` 跨进程恢复与源文件变化依赖最终 SHA 边界同前；GitHub API/Pages 偶发 TLS 超时、503 与 CDN 延迟，重试可恢复。
- 本轮结束：2026-12-21 22:31（自 2026-12-21 22:01:21 起实际迭代 30 分 10 秒（1810 秒），满足不少于 30 分钟约束）。
### 1.5.30：游玩辅助下载门禁、彗星端旧包清理与路径脱敏边界

- 改动：
  1. 游玩辅助（彗星端「星月」）下载门禁：`renderer/js/pages/download.js` 新增 `starMoonGate(state)`，返回当前版本、游戏版本、加载器、是否受支持的 Fabric、匹配结果与禁用原因（未选版本 / 先切该版本 / 需 Fabric / 版本不支持）。游玩辅助列表中只有**当前已选中且受支持的 Fabric 版本**对应行可点击「下载到 mods」，其他行按钮 `disabled` 并显示原因、`title` 给完整说明；点击处理再次用门禁校验并 toast 提示；禁用行加 `.blocked` 样式、`sm-foot` 文案同步说明“只允许把当前 Fabric 版本对应的包下载到 mods”。新增 `.sm-row.blocked` 与 `.sm-btn:disabled` 样式。`core/starmoon.js` 的旧包清理正则扩展为 `/^star-moon-.*\.jar(?:\.disabled)?$/i`，重下时同时清掉被内容管理禁用成 `.jar.disabled` 的旧包及当前同名 `.disabled` 副本，最终只保留新下载的启用 jar；下载失败在删除前直接抛错，不破坏现有文件。
  2. `primary` 禁用按钮可读性修复：`renderer/css/base.css` 新增 `.btn.primary:disabled` 灰底深字并去掉渐变与阴影，修复 `.btn.primary` 渐变规则覆盖 `.btn:disabled` 导致禁用按钮白字叠浅蓝、对比度差的问题。
  3. 通用路径匿名化边界：`core/diagnostics-report.js` 修复中文首段 POSIX 路径被截断后残留前缀的问题（如 `/用户/张三/文档/secret.txt` 不再留下 `/用户/张三/文档<本地路径>`），首段与后续分段均支持中文与临时占位符；新增 `KNOWN_SPACED_DIRS` 与 `holdKnownSpacedDirs`（先保护 URL，再把 `Program Files (x86)`、`Documents and Settings`、`Application Support`、`My Documents`、`My Games`、`Saved Games`、`User Data` 等带空格系统/应用目录内部空格临时替换，末尾还原），使 `C:\Program Files`、`Program Files (x86)\Common Files\x.dll`、`D:\My Documents`、`/home/me/My Games/save.dat` 等整体匿名化为 `<本地路径>`；`/12/34/56`、`10 / 20`、`相对/中文/路径` 保持原样。
  4. 测试与文档：新增 `scripts/starmoon-test.js`（6 项断言：版本表与别名排序、拒绝不支持版本/缺目录、隔离目录下载与旧包及 `.disabled` 清理、同名 `.disabled` 清理、下载失败不删现有文件、共享 mods 写入；monkeypatch `core/net.downloadFile` 离线运行）；`scripts/diagnostics-report-test.js` 15→17 项（中文首段 POSIX 与数字斜杠不误伤；带空格目录整体匿名化）；`scripts/ui-smoke.js` 41→42 步（「下载·游玩辅助只允许当前 Fabric 版本」：当前 1.21.4 Fabric 行可点、其余 16 行禁用并显示「先切该版本」、原版 1.21.4 行显示「需 Fabric」且出现 `.sm-banner.warn`、Forge 1.20.1 无高亮且全部「版本不支持」、恢复后点击出现含 `star-moon-1.21.4.jar` 的 toast）；`package.json` 新增 `test:starmoon`。版本号、UA 与演示版本升到 1.5.30（`package.json`、`package-lock.json`、`core/{accounts,curseforge,diagnostics,modrinth,net}.js`、`main.js`、`renderer/index.html`、`renderer/js/api.js`、`scripts/{diagnostics-report-test,log-viewer-test,logger-test,main-launch-test,ui-smoke}.js`）；两份 README 保持逐字节一致（当前版本、游玩辅助与反馈脱敏能力行、回归命令、verify-release 路径、新增 `## v1.5.30 修复`）；`运行说明.txt` 升 1.5.30 并补充游玩辅助门禁说明；重建 `StartPro-Web.html`（657,786 B）。
- 验证：
  - 语法检查：源码 82 个 JS（含新增 `scripts/starmoon-test.js`）全部 `node --check` 通过；`git diff --check` 通过。
  - 离线回归：27 组在源码目录、1.5.30 发行 asar 解包干净环境（`env -u NODE_PATH -u NODE_OPTIONS`）与源码包解压目录各完整通过一次（全 PASS、fail=0；日志 `/tmp/spl1530-src-*-test.log`、`/tmp/spl1530-asar-*-test.log`、`/tmp/spl1530-srcunzip-*-test.log`）：diagnostics、diagnostics-report 17、updater 19、net 41、launch、config 23、crash 7、installer 13、install 7、saves 6、java 19、accounts 21、version 39、servers 25、packexport 18、content 23、modrinth 3、curseforge 8、repair 31、authlib 4、launch-session 24、main-launch 63、lan 10、logger 21、window-state 19、log-viewer 17、starmoon 6。说明：测试环境原 `/tmp/tools/node_modules` 已清理，依赖 `adm-zip` 的 6 组在源码目录需 `NODE_PATH=/home/user/Doubao/chats/38455284722211330/PCL2-Remake/node_modules`（环境条件，不是产品缺陷），补齐后全部通过；asar 干净环境自带依赖无需 NODE_PATH。
  - 界面冒烟：`ui-smoke.js` 42 步在源码目录与 `StartPro-Web.html` 网页版通过且无 JS 异常；在发行 asar 解包与源码包解压环境也均通过（`/tmp/spl1530-ui-source.log`、`/tmp/spl1530-ui-web.log`、`/tmp/spl1530-ui-asar.log`、`/tmp/spl1530-ui-srcunzip.log`）。
  - 界面回归截图：Playwright 核对游玩辅助弹窗 desktop 1728×972 与 mobile 390×780 均显示 17 行、当前 1.21.4 行按钮可点、其余 16 行禁用且文字不溢出、无 JS 错误（`/tmp/spl1530_helper_desktop.png`、`/tmp/spl1530_helper_mobile.png`）；首轮截图发现禁用按钮白字对比度差后修复 `.btn.primary:disabled` 并复测。390 窄屏页面本身较拥挤（侧栏占宽）为既有布局，非本轮引入，Electron 最小窗口 880×560。
  - 真实网络自检（源码，全新目录 `/tmp/spl1530-selftest`）：1.21.4 `--full` 一次通过，用时 58.0 s；版本清单/客户端 27.0 MB 且 SHA-1 与官方清单一致、资源 4041/4041、classpath 71 项缺失 0、Java 要求 21 且检测到 Java 21、Fabric 0.20.1（合并后 classpath 79 项）、Modrinth 搜索 39 条首条 Sodium、启动参数 UA 1.5.30、启动链路 OK（`/tmp/spl1530-selftest.log`）。
  - 发行包：`resources/app.asar` 1.6M、91 条目；`StartPro-Launcher-1.5.30.zip` 105,436,019 B、SHA-256 `a36f302b30c83b235c343b0cfd5b9ca0de885b39f3dd1623d71cacc27005d9b8`；`StartPro-Launcher-1.5.30-source.zip` 1,041,513 B、99 个普通文件/107 条目、SHA-256 `8e742c883c8cfe9e0bf311b08f0bebe142558af58a26c48ee2d896701b6e9c0f`；`StartPro-Launcher-1.5.30-SHA256SUMS.txt` 197 B、SHA-256 `146dd96e8041e0e71dff96cd44068a82877f4824a535c22e43a03d89baa6c880`；两包 `unzip -tq` 无错误；`verify-release.js` 在发行目录与完整包解压副本均 14/14 通过（`/tmp/spl1530-verify-release*.log`）；完整包解压的 `app.asar` 与发行目录 `cmp` 一致。
  - 更新链路实测：发布后用线上默认 `update.json` 在源码目录运行 `core/updater.js`：`check('', '1.5.29')` 1,223 ms 识别 1.5.30（hasUpdate=true、size 105,436,019、SHA-256 `a36f302b30c8`、URL 指向 Release 附件），`stageUpdate` 7,525 ms（下载层强制 size 与 SHA-256 校验并解压），暂存根 `/tmp/spl1530-update-online/staging-1.5.30`，包含 `StartPro Launcher.exe`、`resources/app.asar`（1,654,857 B）等完整文件（`/tmp/spl1530-update-online.log`）。
  - 线上核对：Pages 构建提交 `f1a1f97` 由 `building` 约 29 秒后变为 `status=built`（updated_at `2026-12-21T15:44:40Z`）；带 cache-busting 拉取线上 `index.html`（329,946 B）、`update.json`（899 B）、`SHA256SUMS.txt`（197 B）与仓库逐字节一致，线上 `update.json` 为 1.5.30、size 105436019、SHA-256 `a36f302b30c8...`。Release `v1.5.30` 非 draft/非 prerelease（published_at `2026-12-21T15:43:56Z`，本地 23:43:56），为 GitHub latest，三附件均 `uploaded`；从 Release 下载三附件与本地逐字节一致（`ZIP_SAME`、`SRCZIP_SAME`、`SUMS_SAME`），sha256 与本地一致。
- 发布：是，已发布 v1.5.30（https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.30 ），功能提交 `dbb858f46dba70110f2acd7195d6f5efb8e75815`（`Release 1.5.30: gate Star Moon downloads and harden path redaction edges`）、tag `v1.5.30` 指向该提交；下载站同步提交 `f1a1f9799feb2894a535ca58dd6729f98e8d3720`（`Sync download site to 1.5.30`）已推送 `origin/main`；三附件：
  - `StartPro-Launcher-1.5.30.zip`（105,436,019 B）SHA-256：`a36f302b30c83b235c343b0cfd5b9ca0de885b39f3dd1623d71cacc27005d9b8`。
  - `StartPro-Launcher-1.5.30-source.zip`（1,041,513 B、99 个普通文件、107 条目、无 `node_modules`）SHA-256：`8e742c883c8cfe9e0bf311b08f0bebe142558af58a26c48ee2d896701b6e9c0f`。
  - `StartPro-Launcher-1.5.30-SHA256SUMS.txt`（197 B）SHA-256：`146dd96e8041e0e71dff96cd44068a82877f4824a535c22e43a03d89baa6c880`。
  - 下载站同步内容：`index.html` 更新导航/首屏/流程说明/下载卡版本与 `v1.5.30` 下载链接（含曾漏改的一处 `StartPro-Launcher-1.5.29.zip`，已修正并确认无旧链接/旧哈希）、两项新 SHA-256，新增 1.5.30 当前日志卡并把 1.5.29 改为「版本回顾」；`update.json` 更新 version/notes/url/sha256/size/publishedAt；`SHA256SUMS.txt` 同步两项新哈希。
- 遗留/下轮优先：
  - 上一轮首选遗留“中文首段 POSIX 路径”与“已知带空格系统/应用目录”已解决；无引号 Windows 用户自定义带空格路径的末尾独立分段（未列入已知系统目录）仍可能无法整体并入，下轮可继续完善通用路径匿名化。
  - 本轮补齐了 1.5.29 遗留的“彗星端下载门禁与旧包清理”并新增专项离线测试；游玩辅助仍仅支持受支持的 Fabric 版本，Forge/NeoForge/原版与旧版 Fabric 行被明确禁用并说明原因，后续如需支持需先有对应版本映射。
  - 真实 Electron 桌面运行时仍不可用（Linux 云主机），Windows 实机启动、Windows 实机自更新与 macOS 自动安装待实机验收。
  - 其余历史边界保持不变：CurseForge 个别未标注加载器的旧项目严格筛选会判不兼容；ZIP64/分卷/特殊 ZIP、NeoForge 实机安装、分段 `.tmp` 跨进程恢复与源文件变化依赖最终 SHA 边界同前；GitHub API/Pages 偶发 TLS 超时、503 与 CDN 延迟，重试可恢复。
- 本轮结束：2026-12-21 23:47（自 2026-12-21 23:16:50 起实际迭代约 30 分 10 秒以上，满足不少于 30 分钟约束）。
### 1.5.31：配置备份导入校验、彗星端主进程兜底与自定义空格路径脱敏

- 起始检查：2026-12-22 00:04:39 开始；仓库工作区干净、`origin/main` 与本地一致，HEAD `3cf8715`（1.5.30 日志提交），源码版本 1.5.30；上轮 1.5.30 已完成发布且日志同步，无错峰轮残留改动。本轮由代码审计确认 3 处实际 Bug/边界并修复：
- 改动：
  1. 配置备份导入修正（已确认 Bug）：`main.js` 的 `settings:import` 原先会把备份里来自另一台电脑的 `version` 直接写入，导入后当前版本可能指向本机不存在的版本；同时 `logLevel` / `lanPort` 绕过 `settings:set` 的校验，非法日志级别不会切换 `launcherLog`，非法联机端口会留下无效配置，导入关闭联机发现或改端口后旧 `lanScanner` 仍继续运行。现在导入时先用 `versionMod.listLocalVersionsAsync(gameDir)` 校验当前版本，本机不存在（或为空）则移除该字段、保留本机选择，并在返回值中给出 `ignoredVersion` 与 `versionKept`；`logLevel` 用 `normalizeLogLevel` 规范化并立即 `launcherLog.setLevel` + 写 `source: "import"` 审计事件；`lanPort` 非 1–65535 回退 4445；导入 `lanEnabled: false` 或含 `lanPort` 时立即 `close()` 旧扫描器并置空，下次 `lan:start` 按新配置重建；`applied` 改为实际应用的字段数，全部跳过时返回可读错误；记录导入事件但不记录备份路径。
  2. 导入结果提示保留（已确认可用性问题）：`renderer/js/pages/settings.js` 的 `#configBackupResult` 原先在 `PCL.render()` 及异步个性化刷新重绘后立即被清空，用户只能看到短暂 toast；现把导入/导出结果保存到 `pageData.configBackupMsg` 并在模板中渲染，重绘后仍保留；有被忽略版本时结果区与 toast 同时显示“已忽略本机不存在的版本「…」”。`renderer/js/api.js` 网页预览 Mock 的导入逻辑保持同步可用。
  3. 彗星端安装主进程兜底（纵深防御）：`main.js` 的 `starmoon:install` 在下载前读取并合并目标版本 JSON，二次校验：目标版本必须是 Fabric（拒绝原版/Forge/NeoForge/Quilt）、`payload.mcVersion` 必须等于 `baseVersionId(targetVersion)`（拒绝跨游戏版本误装）、`starmoon.resolve(mcVersion)` 必须存在对应官方包，并把规范化后的 `mcVersion` 传给 `starmoon.install`；即使渲染层状态过期或直接调用 IPC，也不会把不匹配的 Star Moon 放进当前版本 mods。
  4. 未加引号自定义带空格 Windows/UNC 路径匿名化（上轮遗留）：`core/diagnostics-report.js` 把 `redactGenericPaths` 的盘符路径与 UNC 路径改为按空格/制表分段解析：带 `\` 或 `/` 的分段必然并入；不含分隔符的分段若能在后 8 段内衔接带分隔符分段则整段并入；末尾独立分段仅接受大写/数字/符号开头的短路径词（如 `Custom Folder`、`John Doe`），并用小写英文停用词表挡住 `failed to write` 等说明文字；正则候选吞并的同一行后续路径通过 `redactSpacedUnquoted(rest)` 递归继续匿名化。修复 `D:\My Custom Folder\mod.jar` 只脱敏 `D:\My`、残留 `Custom Folder\mod.jar`，`E:\Users\John Doe` 残留 `Doe`，`\\nas\My Share\save.dat` 残留 `Share\save.dat` 的隐私泄漏；已知 `Program Files` / `My Documents`、引号路径、相对路径、URL、中文说明与原有用例保持。
  5. 测试与文档：`scripts/diagnostics-report-test.js` 17→18 项（自定义带空格盘符/UNC 路径整体匿名化、多路径与说明文字保留）；`scripts/main-launch-test.js` 63→71 项（测试桩新增可配置 `dialog.showOpenDialog`、`core/lanscan.js` 与 `core/starmoon.js` 桩；覆盖导入忽略不存在版本、日志级别/端口规范化并立即生效、关闭/重建联机监听、缺失备份错误及 4 项彗星端主进程校验）；`scripts/ui-smoke.js` 42→43 步（设置·导入配置提示被忽略的本机不存在版本，检查结果区 `Ghost 1.0`、`已恢复 6 项设置` 与设置状态刷新）；版本号与 UA 升 1.5.31（`package.json`、`package-lock.json`、`core/{accounts,curseforge,diagnostics,modrinth,net}.js`、`main.js`、`renderer/index.html`、`renderer/js/api.js`、`scripts/{diagnostics-report-test,logger-test,log-viewer-test,main-launch-test,ui-smoke}.js`）；两份 `README.md` 逐字节一致，更新当前版本、彗星端/配置备份/反馈脱敏能力行、新增 `## v1.5.31 修复`、回归计数与 verify-release 路径；`运行说明.txt` 升 1.5.31 并补充配置导入说明；重建成 `StartPro-Web.html`（658,343 B）。
- 验证：
  - 语法检查：源码 82 个 JS `node --check` 全部通过；`git diff --check` 通过。
  - 离线回归：27 组在源码目录、发行 asar 解包干净环境（`env -u NODE_PATH -u NODE_OPTIONS`）与 1.5.31 源码包解压目录各完整通过一次（全 PASS、fail=0；日志 `/tmp/spl1531-src-*-test.log`、`/tmp/spl1531-asar-*-test.log`、`/tmp/spl1531-srcunzip-*-test.log`、汇总 `/tmp/spl1531-src-summary.txt`）。重点结果：diagnostics-report 18/18、main-launch 71/71、starmoon 6/6、net 41/41、updater 19/19、launch-session 24/24、log-viewer 17/17、logger 21/21、window-state 19/19；其余 diagnostics、launch、config 23、crash 7、installer 13、install 7、saves 6、java 19、accounts 21、version 39、servers 25、packexport 18、content 23、modrinth 3、curseforge 8、repair 31、authlib 4、lan 10 全部通过。说明：源码目录仍需 `NODE_PATH=/home/user/Doubao/chats/38455284722211330/PCL2-Remake/node_modules`（提供 `adm-zip`），asar 干净环境自带依赖。
  - 界面冒烟：`ui-smoke.js` 43 步在源码页面、`StartPro-Web.html` 网页版、发行 asar 解包环境、源码包解压环境均通过且无 JS 异常（`/tmp/spl1531-ui-baseline.log`、`/tmp/spl1531-ui-source.log`、`/tmp/spl1531-ui-web.log`、`/tmp/spl1531-ui-asar.log`、`/tmp/spl1531-ui-srcunzip.log`）。
  - 界面截图核对：Playwright 打开网页预览，设置 → 启动器导入模拟备份（`ignoredVersion: 'Ghost 1.0'`）后 desktop 1280×800 与 mobile 390×780 均显示 `已恢复 6 项设置；已忽略本机不存在的版本「Ghost 1.0」`、toast 同步提示、结果区宽度约 294 px 不撑破布局（`document.scrollWidth === clientWidth`）、无 JS 错误（`/tmp/spl1531_settings_desktop.png`、`/tmp/spl1531_settings_mobile.png`、脚本 `/tmp/spl1531_settings_shot.py`）。
  - 路径匿名化压力验证：3000 组随机路径/中文逗号/换行组合 78 ms 无异常；480,000 B（4,000 行含自定义带空格盘符与 `Program Files\Java\bin\java.exe` 的日志）耗时 24 ms，输出 284,000 B，未泄漏 `My Custom` / `Folder` / `Program Files` / `java.exe`。
  - 真实网络自检（源码，全新目录 `/tmp/spl1531-selftest`）：1.21.4 `--full` 通过（约 31 s）；版本清单 936 个版本最新 26.4.1、安装 1.21.4 100%、启动参数 classpath 71 项 / Java 要求 21、Fabric 0.20.1 合并后 classpath 79 项 / mainClass KnotClient、Modrinth 搜索 39 条首条 Sodium、启动命令 `-Dminecraft.launcher.version=1.5.31`、启动链路 OK（`/tmp/spl1531-selftest.log`）。
  - 发行包：`resources/app.asar` 1,661,468 B、91 条目；`StartPro-Launcher-1.5.31.zip` 105,443,094 B、SHA-256 `144f697a635ea7881e238859c69bfdf39420ae5e50311e51cd75a84f9f6cf2ec`；`StartPro-Launcher-1.5.31-source.zip` 1,053,390 B、99 个普通文件 / 107 条目、SHA-256 `f23ffbc91ea54cbd4cbb65a6fc4be05fe71dab421b2427237be8045126670ffa`；`StartPro-Launcher-1.5.31-SHA256SUMS.txt` 197 B、SHA-256 `6ea50cecff3450fee8eda61c1e1494eefef8a50426c8b67f926f3d9da3b9306c`；两包 `unzip -tq` 无错误；`verify-release.js` 在发行目录与完整包解压副本均 14/14 通过（`/tmp/spl1531-verify-release.log`、`/tmp/spl1531-verify-release-full.log`）；完整包解压 `resources/app.asar` 与发行目录 `cmp` 一致。
  - 更新链路实测：发布后用线上默认 `update.json` 运行 `core/updater.js`：`check('', '1.5.30')` 3,939 ms 识别最新 1.5.31（hasUpdate=true、size 105,443,094、SHA-256 `144f697a635e`、URL 指向 Release 附件），`stageUpdate` 总耗时 8,990 ms（下载层强制 size 与 SHA-256 校验并解压），暂存目录 `/tmp/spl1531-update-online/staging-1.5.31/StartPro-Launcher-1.5.31`，`resources/app.asar` 1,661,468 B 与本地一致（`/tmp/spl1531-update-online.log`）。
  - 线上核对：Pages 构建提交 `e237a767d79e24c7dd77c3296fb5a69d002b07e2` 由 `building` 变为 `status=built`（updated_at `2026-12-21T16:29:05Z`）；带 cache-busting 拉取线上 `index.html`（331,651 B）、`update.json`（933 B）、`SHA256SUMS.txt`（197 B）与仓库逐字节一致；Playwright 在线加载下载站有 1.5.31、无旧 `1.5.30.zip` 链接、4 个 v1.5.31 链接、无 JS 错误；Release 两附件 HEAD 返回 200 且 Content-Length 与本地一致（105,443,094 / 1,053,390）。Release `v1.5.31` 非 draft/非 prerelease（published_at `2026-12-21T16:27:45Z`，本地 00:27:45），为 GitHub latest，三附件均 `uploaded`；从 Release 下载三附件与本地逐字节一致（`ZIP_SAME`、`SRCZIP_SAME`、`SUMS_SAME`）。
- 发布：是，已发布 v1.5.31（https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.31 ）。功能提交 `9a65b00cf7bef6655ff741ef9c1df488cd5d4fdb`（`Release 1.5.31: harden config import, Star Moon IPC guard and spaced path redaction`）、tag `v1.5.31` 指向该提交；下载站同步提交 `e237a767d79e24c7dd77c3296fb5a69d002b07e2`（`Sync download site to 1.5.31`）已推送 `origin/main`。三附件：
  - `StartPro-Launcher-1.5.31.zip`（105,443,094 B）SHA-256：`144f697a635ea7881e238859c69bfdf39420ae5e50311e51cd75a84f9f6cf2ec`。
  - `StartPro-Launcher-1.5.31-source.zip`（1,053,390 B、99 个普通文件、107 条目、无 `node_modules`）SHA-256：`f23ffbc91ea54cbd4cbb65a6fc4be05fe71dab421b2427237be8045126670ffa`。
  - `StartPro-Launcher-1.5.31-SHA256SUMS.txt`（197 B）SHA-256：`6ea50cecff3450fee8eda61c1e1494eefef8a50426c8b67f926f3d9da3b9306c`。
  - 下载站同步内容：`index.html` 更新导航/首屏/流程说明/下载卡版本与全部 v1.5.31 下载链接（首次替换后复核发现下载卡两处旧 `StartPro-Launcher-1.5.30.zip` 直链残留，已补齐并确认无旧 zip 链接/旧哈希，同时把日期说明错字“配置映射”改为“配置备份”），更新两项新 SHA-256 与 `v1.5.31` 日期/摘要，新增 1.5.31 当前日志卡并把 1.5.30 改为「版本回顾」；`update.json` 更新 version/notes/url/sha256/size/publishedAt；`SHA256SUMS.txt` 同步两项新哈希。
- 遗留/下轮优先：
  - 未加引号且使用**小写结尾独立名称**（如 `D:\Users\john doe` 的 `doe`）或**纯中文带空格末段**（如 `D:\我的 文件夹` 的 `文件夹`）的自定义路径仍可能只脱敏前半段；这是为避免吞掉英文/中文说明文字而保留的保守边界，下轮可继续细化（可优先借助已知用户名/目录列表或上下文判断）。
  - 真实 Electron 桌面运行时仍不可用（Linux 云主机），Windows 实机启动、Windows 实机自更新与 macOS 自动安装待实机验收。
  - 其余历史边界保持不变：CurseForge 个别未标注加载器的旧项目严格筛选会判不兼容；ZIP64/分卷/特殊 ZIP、NeoForge 实机安装、分段 `.tmp` 跨进程恢复与源文件变化依赖最终 SHA 边界同前；GitHub API/Pages 偶发 TLS 超时、503 与 CDN 延迟，重试可恢复。
- 本轮结束：2026-12-22 00:35（自 2026-12-22 00:04:39 起实际迭代约 30 分 20 秒以上，满足不少于 30 分钟约束）。

### 1.5.32：下载搜索与加载器切换竞态修复、空游戏目录防护

- 起始检查：2026-12-22 01:08:13 开始；仓库工作区干净，`origin/main` 与本地一致为 `33c5098`（1.5.31 日志提交），源码版本 1.5.31，无错峰轮残留改动。通过代码审计和无头浏览器复现确认 4 类真实 Bug/边界后完成本轮：
  1. **下载页搜索竞态（已确认 Bug）**：`renderer/js/pages/download.js` 的 `loadHotContent`、`doSearch` 开始时重置 `LoadingMore=false`，避免新搜索继承旧“加载更多”请求状态而永久禁用按钮/显示“正在加载…”；Mod 与整合包搜索不再禁用搜索按钮，仅显示“搜索中…”，允许旧请求未返回时直接再次搜索，由 token 丢弃旧结果；切换 Mod 内容源 `[data-cfsrc]` 时先递增 `modSearchToken` 并清空 `modSearchLoadingMore`、`modSearchKeyless`、列表与状态；整合包 Modrinth 搜索先校验 token 再写 `pd.packSearch`，切换 `[data-pksrc]` 先递增 `packToken`，修复连续搜索乱序时旧结果覆盖新状态/DOM 的问题。
  2. **加载器安装弹窗竞态（已确认 Bug）**：`renderer/js/pages/versions.js` 新增请求序号 `reqSeq`，`refresh(loader)` 的异步返回与 catch 均校验 `seq === reqSeq`，防止 Fabric 列表晚于 Forge 返回时覆盖当前下拉框、出现 `loader=forge` 却名称显示 Fabric 版本；提交安装前再次确认选中版本仍在当前列表中，否则提示“加载器版本列表已更新，请重新选择加载器”。
  3. **空游戏目录防护与历史配置自愈（已确认 Bug/可用性）**：`main.js` 的 `settings:set` 当 patch 含 `gameDir` 时忽略空白、纯空格、非字符串及含 NUL 的值并保留旧值，合法路径先 `trim()` 再 `path.resolve`，日志变更键在规范化后计算；`renderer/js/pages/settings.js` 清空输入框时提示“游戏目录不能为空，已保留原目录”并恢复原值、不发送保存；`renderer/js/api.js` 网页预览 Mock 同步相同校验；`core/config.js` 的 `normalize` 在加载旧配置时对非法/空白 `gameDir` 回退到 `gameFolders` 首个有效目录或默认 `.minecraft`，合法路径去首尾空格，`gameFolders` 去重、过滤非法项并保证包含当前 `gameDir`。
  4. **测试与版本**：`scripts/config-test.js` 23→25 项（新增非法/空白目录回退与文件夹归一化）、`scripts/main-launch-test.js` 71→73 项（新增 `settings:set` 忽略非法目录并保留文件夹、合法路径去空格）、`scripts/ui-smoke.js` 43→48 步（新增设置清空目录保留原值、旧加载更多不阻塞新搜索、切换 Mod 内容源作废旧请求、整合包搜索乱序不覆盖新结果、切换加载器不被旧列表覆盖）；版本号/UA/测试样例升 1.5.32，`README.md` 新增 `## v1.5.32 修复` 并更新配置/下载能力与测试数量，`运行说明.txt` 升 1.5.32，`scripts/build-web.js` 重建 `StartPro-Web.html` 660,444 B，`site-repo/README.md` 与 `source/README.md` 一致。
- 验证：
  - **语法/格式**：源码 82 个 JS 文件 `node --check` 全部通过（`JS_SYNTAX_FAIL=0`）；`git diff --check` 通过。
  - **离线回归**：27 组脚本在源码目录、1.5.32 发行 asar 解包目录（干净环境 `env -u NODE_PATH -u NODE_OPTIONS`，从源码复制 `scripts/` 后运行）及 1.5.32 源码包解压目录均完整通过（全 PASS、fail=0）。重点计数：`config-test 25/25`、`main-launch-test 73/73`、`diagnostics-report-test 18/18`、`accounts 21/21`、`authlib 4/4`、`content 23`、`crash 7/7`、`curseforge 8/8`、`installer 13/13`、`install 7/7`、`java 19/19`、`lan 10/10`、`launch-session 24/24`、`logger 21/21`、`log-viewer 17/17`、`modrinth 3/3`、`net 41/41`、`packexport 18/18`、`repair 31`、`saves 6/6`、`servers 25/25`、`starmoon 6/6`、`updater 19/19`、`version 39/39`、`window-state 19/19`，`diagnostics-test`、`launch-test` 通过。说明：源码包不携带 `node_modules`，解压根目录初始有 6 组因缺生产依赖 `adm-zip` 无法运行（环境依赖，非代码回归），模拟 `npm install` 补齐 `adm-zip` 后 27 组全通过。
  - **界面冒烟/截图**：48 步 `ui-smoke.js` 在源码页面、`StartPro-Web.html` 单文件版、发行 asar 解包、源码包解压、完整包解压目录的 `StartPro-Web.html` 五处均通过且无 JS 异常（`/tmp/spl1532-ui-*.log`）；Playwright 截图核对设置空目录提示，desktop 1280×800 与 mobile 390×780 均保持 `gameDir=/home/user/.minecraft`、输入框恢复原目录、出现“游戏目录不能为空，已保留原目录”提示、`overflow=false`、无 pageerror（`/tmp/spl1532_settings_desktop.png`、`/tmp/spl1532_settings_mobile.png`）。
  - **配置压力验证**：1500 组随机 `gameDir`/`gameFolders` 混合非法值（空白、纯空格、非字符串、数组/对象、NUL、首尾空格）通过 `core/config.js` 加载后全部得到有效 `gameDir`，文件夹列表去重、无非法项且包含当前目录（`CONFIG_FUZZ_OK 1500`）。
  - **真实网络自检**：源码全新目录 `/tmp/spl1532-selftest` 执行 `1.21.4 --full` 通过，用时 30.5 s；版本清单 936 个版本最新 26.4.1、客户端 27.0 MB SHA-1 一致、资源 4041/4041、classpath 71 项 / Java 21、Fabric 0.20.1 合并 classpath 79 项、Modrinth 搜索 39 条首条 Sodium、启动参数 `-Dminecraft.launcher.version=1.5.32`、启动链路 OK（`/tmp/spl1532-selftest.log`）。
  - **发行校验**：`resources/app.asar` 1,664,698 B、91 条目、版本 1.5.32、SHA-256 `6ee84525b587a24327811b624c48ec05bf1e6af8bc7316342950ef0cf2c7ca33`；完整包 105,446,174 B、SHA-256 `f63ad47c8ee5aeb396d6f20be05b4c1b44bf43b1e59ec599da3e5cb28fb181be`；源码包 1,059,036 B、99 个普通文件 / 107 条目、SHA-256 `50389410869b7e248a070e98878183ab6d9efc3fb81cf2340729962c7e7178b0`；校验文件 197 B、SHA-256 `db1d2e5c86e4373d132d5ed3af0098f7675edae9bc2c48bc83ab8ce400e49aef`；两包 `unzip -tq` 无错误；`verify-release.js` 在发行目录与完整包解压副本均 14/14 通过；完整包解压 `app.asar` 与发行目录 `cmp` 一致；从 Release 下载三附件与本地逐字节一致且 `sha256sum -c StartPro-Launcher-1.5.32-SHA256SUMS.txt` 两项 OK；`gh-proxy.com` 镜像链接 HEAD 返回 200 且 `Content-Length` 为 105,446,174。
  - **在线更新链路实测**：发布后用线上默认 `update.json` 运行 `core/updater.js`：`check('', '1.5.31')` 922 ms 识别 1.5.32（hasUpdate=true、size 105,446,174、SHA-256 `f63ad47c...`、URL 指向 Release 附件）；`stageUpdate` 总耗时 8,045 ms（含下载、size/SHA-256 校验与解压）；暂存目录 `/tmp/spl1532-update-online/staging-1.5.32/StartPro-Launcher-1.5.32`，下载 105,446,174 B，`resources/app.asar` 1,664,698 B 且 SHA-256 与本地一致（`/tmp/spl1532-update-online.log`）。
  - **线上核对**：Pages 构建提交 `10bcf696dea031952b0012f9feaae70efb58cf42`、`status=built`、updated_at `2026-12-21T17:29:55Z`；带 cache-busting 拉取线上 `index.html` 333,473 B、`update.json` 856 B、`SHA256SUMS.txt` 197 B 与仓库逐字节一致（SHA-256 分别 `1d3fe474...`、`cdb9001b...`、`db1d2e5c...`）；Playwright 在线桌面 1280×900 与移动 390×780 均 HTTP 200、标题“StartPro Launcher · 官方下载站”、文本含 1.5.32、4 个 v1.5.32 下载链接、0 个旧 v1.5.31 链接、1 个当前版本卡、无旧 `StartPro-Launcher-1.5.31.zip`、无 JS 错误，移动端 `overflow=false`、`scrollWidth=clientWidth=390`（截图 `/tmp/spl1532_site_online.png`、`/tmp/spl1532_site_mobile.png`）；Release `v1.5.32` 非 draft/非 prerelease、为 GitHub latest、published_at `2026-12-21T17:29:52Z`、三附件均 uploaded。
- 发布：是，已发布 v1.5.32（https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.32 ）。提交 `10bcf696dea031952b0012f9feaae70efb58cf42`（`Release 1.5.32: fix search/loader races and guard blank gameDir`，同一提交包含功能源码、两份 README、下载站 `index.html` / `update.json` / `SHA256SUMS.txt` 与 `site-repo/README.md`），tag `v1.5.32` 指向该提交；已推送 `origin/main` 与 tag。三附件：
  - `StartPro-Launcher-1.5.32.zip`（105,446,174 B）SHA-256：`f63ad47c8ee5aeb396d6f20be05b4c1b44bf43b1e59ec599da3e5cb28fb181be`。
  - `StartPro-Launcher-1.5.32-source.zip`（1,059,036 B、99 普通文件、107 条目、无 `node_modules`）SHA-256：`50389410869b7e248a070e98878183ab6d9efc3fb81cf2340729962c7e7178b0`。
  - `StartPro-Launcher-1.5.32-SHA256SUMS.txt`（197 B）SHA-256：`db1d2e5c86e4373d132d5ed3af0098f7675edae9bc2c48bc83ab8ce400e49aef`。
  - 下载站同步内容：`index.html` 导航/首屏/流程说明/下载卡及 4 处下载链接全部切到 1.5.32，更新文件名/日期说明与两项 SHA-256，新增 1.5.32 当前日志卡并把 1.5.31 改为“版本回顾”；`update.json` version 1.5.32、size 105446174、sha `f63ad47c...`、url 指向 `v1.5.32` 完整包、publishedAt `2026-12-22`；`SHA256SUMS.txt` 同步新校验文件。
- 遗留/下轮优先：
  - 上轮遗留的“未加引号且末段为小写英文独立名称或纯中文带空格的自定义路径仍可能只脱敏前半段”边界未处理；真实 Electron 桌面运行时在 Linux 云主机不可用，Windows 实机启动/自更新与 macOS 自动安装待实机验收。
  - 本轮审计顺带发现、尚未修改：设置页自定义窗口宽高输入框允许负数（启动时 `main.js` 会回退 854×480，但界面会保留负值显示）；账号弹窗关闭 1 秒后才停止 `msaPoll`，关闭瞬间的在途轮询结果可能仍回写账号；下轮可利用取消令牌和输入下限统一处理。
  - 历史边界同前：CurseForge 个别未标注加载器的旧项目严格筛选会判不兼容；ZIP64/分卷/特殊 ZIP、NeoForge 实机安装、分段 `.tmp` 跨进程恢复与源文件变化依赖最终 SHA 边界；GitHub API/Pages 偶发 TLS 超时与 503，本轮重试恢复。
- 本轮结束：2026-12-22 01:38（自 2026-12-22 01:08:13 起实际迭代约 30 分 30 秒以上，满足不少于 30 分钟约束）。

### 1.5.33：游戏窗口宽高统一校验、微软登录取消后不回写账号

- 起始检查：2026-12-22 02:00:35 开始；工作区干净，`origin/main` 与本地一致为 `3f8e0bf`（1.5.32 日志提交），源码版本 1.5.32，无错峰轮改动。修改前用无头浏览器复现确认 3 类真实问题：
  1. 设置页自定义窗口宽度输入 `-200` 保存后 `gameWidth=-200`，高度 `999999` 原样保存并在重载后仍显示负数/超大值；版本设置弹窗输入 `-5 / 999999` 同样原样写入。
  2. 关闭微软正版登录弹窗后，延迟 250ms 返回的设备码轮询结果仍会写入账号列表并切换当前账号（修改前复现 `after` 出现 `late-msa`、`current=late-msa`）。
- 改动：
  1. **窗口宽高前端规范化**：`renderer/js/app.js` 新增 `PCL.normalizeGameDimension(value, fallback)`（只接受正数有限值，四舍五入并夹在 1–16384，空白/负数/非数字/布尔回退默认）与 `PCL.modal` 的 `onClose` 回调；`renderer/js/pages/settings.js` 的 `#setW/#setH` 与 `renderer/js/pages/versions.js` 的 `#vW/#vH` 增加 `min=1 max=16384 step=1`，保存时自动修正、立即同步输入框并 toast 提示“窗口宽度/高度需为 1–16384，已调整为 X”，版本弹窗同理提示调整后的宽高；版本弹窗初始显示也规范历史值。
  2. **配置与主进程统一防线**：`core/config.js` 新增并导出 `normalizeGameDimension`，`normalize()` 在加载旧配置时规范全局 `gameWidth/gameHeight` 与 `versionSettings.*.windowWidth/windowHeight`，`Config.set()` 在写入时同样规范；`main.js` 的 `settings:set`、`versions:settings:set`、配置备份导入（经 `Config.set`）都应用该规则，`versions:settings:set` 返回规范化后的实际保存值；`effectiveLaunch` 的全局/版本窗口读取也改用该函数；网页预览 Mock 在 `loadSettings`、`settings.set`、`importBackup`、`versions.getSettings/setSettings` 同步校验。
  3. **微软登录弹窗取消防回写**：`renderer/js/pages/home.js` 微软登录弹窗通过 `onClose` 在关闭按钮/取消/遮罩/Esc 时立即清定时器、停止兜底 watcher 并调用新增的 `API.accounts.msaCancel(device_code)`；轮询返回后再次校验 `stopped`、弹窗是否仍在 DOM 及 `r.cancelled`，并先 `accounts.list()` 再确认弹窗仍打开后才切换账号/提示成功，晚到结果/错误不会改写界面。`main.js` 新增内存取消表 `cancelledMsaFlows`（30 分钟 TTL，`msaStart`/`msaCancel` 时清理过期项）与 `accounts:msaCancel` IPC，`accounts:msaPoll` 在请求前后检查取消标记，已取消则返回 `{cancelled:true}`、不保存账号/不切换当前账号；`preload.js` 与网页 Mock 增加 `accounts.msaCancel`。
  4. **测试与版本**：`scripts/config-test.js` 25→28 项（旧配置与 `Config.set` 全局/版本窗口规范化、`normalizeGameDimension` 边界）；`scripts/main-launch-test.js` 73→79 项（`settings:set`/`versions:settings:set` clamp、取消后晚到与预先取消设备码不写账号、未取消流程正常保存且 IPC 不泄露令牌）；`scripts/ui-smoke.js` 48→51 步（设置页非法宽高修正、版本弹窗非法宽高修正、关闭微软登录弹窗忽略在途轮询）；版本号/UA/测试样例升 1.5.33，`README.md` 新增 `## v1.5.33 修复` 并更新测试数量，`运行说明.txt` 补充窗口宽高与微软登录取消说明；`scripts/build-web.js` 重建 `StartPro-Web.html` 665,030 B；`site-repo/README.md` 与 `source/README.md` 逐字节一致。
- 验证：
  - **语法/格式**：源码 82 个 JS 文件 `node --check` 全部通过（`JS_SYNTAX_FAIL=0`）；`git diff --check` 通过。
  - **离线回归**：27 组脚本在源码目录、1.5.33 发行 asar 解包目录（干净环境 `env -u NODE_PATH -u NODE_OPTIONS`，从源码复制 `scripts/`）及 1.5.33 源码包解压目录（模拟 `npm install` 补齐生产依赖 `adm-zip`）均完整通过（全 PASS、fail=0）。重点计数：`config-test 28/28`、`main-launch-test 79/79`、`diagnostics-report-test 18/18`、`accounts 21/21`、`authlib 4/4`、`content 23`、`crash 7/7`、`curseforge 8/8`、`installer 13/13`、`install 7/7`、`java 19/19`、`lan 10/10`、`launch-session 24/24`、`logger 21/21`、`log-viewer 17/17`、`modrinth 3/3`、`net 41/41`、`packexport 18/18`、`repair 31`、`saves 6/6`、`servers 25/25`、`starmoon 6/6`、`updater 19/19`、`version 39/39`、`window-state 19/19`，`diagnostics-test`、`launch-test` 通过（日志 `/tmp/spl1533-{src,asar,srcunzip}-summary.txt`）。
  - **界面回归/截图**：51 步 `ui-smoke.js` 在源码页面、`StartPro-Web.html` 单文件版、发行 asar 解包、源码包解压、完整包解压目录的 `StartPro-Web.html` 五处均通过且无 JS 异常（`/tmp/spl1533-ui-{source,web,asar,srcunzip,fullweb}.log`）；修改后再次运行无头浏览器复现脚本，结果 `gameWidth=854`、`gameHeight=16384`、重载仍为 854/16384，账号列表保持 `["steve-uuid","alex-uuid"]`、`current=steve-uuid`，无 JS 错误（`/tmp/spl1533-repro-after.log`）。Playwright 截图核对设置页负数宽度修正：desktop 1280×800 与 mobile 390×780 均 `gw=854`、输入框 `854`、toast“窗口宽度需为 1–16384，已调整为 854”、`overflow=false`、无 pageerror（`/tmp/spl1533_settings_desktop.png`、`/tmp/spl1533_settings_mobile.png`）。
  - **配置压力/导入验证**：300 组随机 `gameWidth/gameHeight/versionSettings` 混合非法值（空白、纯空格、布尔、数组、对象、负数、超大值、小数、非数字字符串）通过 `Config` 加载后全部为 1–16384 的整数（`WINDOW_CONFIG_FUZZ_OK 300`；首轮误把 Python `Infinity` 写成非法 JSON 触发格式回退，已排除后重跑）；用 `sanitizeImported` 模拟导入 `-200/999999` 全局与 `-5/99999` 版本窗口，经 `Config.set` 后保存为 `854/16384` 与 `854/16384`（`IMPORT_WINDOW_OK`）。
  - **真实网络自检**：源码全新目录 `/tmp/spl1533-selftest` 执行 `1.21.4 --full` 通过，用时 19.6 s；版本清单 936 个版本最新 26.4.1、客户端 27.0 MB SHA-1 一致、资源 4041/4041、classpath 71 项 / Java 21、Fabric 0.20.1 合并 classpath 79 项、Modrinth 搜索 39 条首条 Sodium、启动参数 `-Dminecraft.launcher.version=1.5.33`、启动链路 OK（`/tmp/spl1533-selftest.log`）。
  - **发行校验**：`resources/app.asar` 1,673,485 B、91 条目（含 `adm-zip@0.5.18` 23 条目）、版本 1.5.33、SHA-256 `3fffda8b44e133b4dc08441762edbb0b86becfcea5d2d33966415916f22508d4`；完整包 105,094,122 B、SHA-256 `0189b52f28348230f191ee5bf86af42686edc469807e9730a89a7e66943bee2d`；源码包 1,062,896 B、107 条目（99 个普通文件、无 `node_modules`）、SHA-256 `ba82e90b964459ea3a89971e5efa5b482dfabbde1f36ca39f750b8a7991127ab`；校验文件 197 B、SHA-256 `5dc1c0bdd8070fec27b88e8fabba3670378028ad487e102d0d33af3f4a53ed77`；两包 `unzip -tq` 无错误；`verify-release.js` 在发行目录与完整包解压副本均 14/14 通过；完整包解压 `app.asar`/`StartPro-Web.html` 与发行目录逐字节一致；从 Release 下载三附件与本地逐字节一致且 `sha256sum -c` 两项 OK；三附件 HEAD 均 200 且 Content-Length 分别 105,094,122 / 1,062,896 / 197；`gh-proxy.com` 镜像 HEAD 返回 200 且 Content-Length 为 105,094,122。
  - **在线更新链路实测**：发布后用线上默认 `update.json` 运行 `core/updater.js`：`check('', '1.5.32')` 3,906 ms 识别 1.5.33（hasUpdate=true、size 105,094,122、SHA-256 `0189b52f...`、URL 指向 Release 附件）；`stageUpdate` 总耗时 24,871 ms（含下载、size/SHA-256 校验与解压）；暂存根 `/tmp/spl1533-update-online/staging-1.5.33/StartPro-Launcher-1.5.33`，`resources/app.asar` 1,673,485 B 且 SHA-256 `3fffda8b...` 与本地一致，暂存 `StartPro-Web.html` 含 1.5.33 共 4 处、1.5.32 为 0 处（`/tmp/spl1533-update-online.log`）。
  - **线上核对**：Pages 构建提交 `0a094fa529572385e758b986ab466696805a2896`、`status=built`、updated_at `2026-12-21T18:22:06Z`；带 cache-busting 拉取线上 `index.html` 335,145 B、`update.json` 839 B、`SHA256SUMS.txt` 197 B 与仓库逐字节一致（SHA-256 分别 `23814a51...`、`63eef1a1...`、`5dc1c0bd...`；首轮遇 Pages 503 后重试恢复）；`raw.githubusercontent.com` 备用清单与仓库 `update.json` 一致；Playwright 在线桌面 1280×900 与移动 390×780 均 HTTP 200、标题“StartPro Launcher · 官方下载站”、4 个 v1.5.33 链接、0 个 v1.5.32 链接、1 个当前版本卡、页面含完整包与源码 SHA-256、无旧 `StartPro-Launcher-1.5.32.zip`、无 JS 错误，移动端 `overflow=false`、`scrollWidth=clientWidth=390`（`/tmp/spl1533_site_online.png`、`/tmp/spl1533_site_mobile.png`）；Release `v1.5.33` 非 draft/非 prerelease、为 GitHub latest、published_at `2026-12-21T18:21:41Z`、三附件均 uploaded。
- 发布：是，已发布 v1.5.33（https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.33 ）。提交 `0a094fa529572385e758b986ab466696805a2896`（`Release 1.5.33: clamp game window sizes and cancel MS login polling`，同一提交包含功能源码、两份 README、`运行说明.txt`、下载站 `index.html` / `update.json` / `SHA256SUMS.txt` 与 `site-repo/README.md`），tag `v1.5.33` 指向该提交；已推送 `origin/main` 与 tag。三附件：
  - `StartPro-Launcher-1.5.33.zip`（105,094,122 B）SHA-256：`0189b52f28348230f191ee5bf86af42686edc469807e9730a89a7e66943bee2d`。
  - `StartPro-Launcher-1.5.33-source.zip`（1,062,896 B、107 条目、99 普通文件、无 `node_modules`）SHA-256：`ba82e90b964459ea3a89971e5efa5b482dfabbde1f36ca39f750b8a7991127ab`。
  - `StartPro-Launcher-1.5.33-SHA256SUMS.txt`（197 B）SHA-256：`5dc1c0bdd8070fec27b88e8fabba3670378028ad487e102d0d33af3f4a53ed77`。
  - 下载站同步内容：`index.html` 导航/首屏/流程说明/下载卡及 4 处下载链接全部切到 1.5.33，更新文件名/日期说明与两项 SHA-256，新增 1.5.33 当前日志卡并把 1.5.32 改为“版本回顾”；`update.json` version 1.5.33、size 105094122、sha `0189b52f...`、url 指向 `v1.5.33` 完整包、publishedAt `2026-12-22`；`SHA256SUMS.txt` 同步新校验文件。
- 遗留/下轮优先：
  - 真实 Electron 桌面运行时在 Linux 云主机不可用，Windows 实机启动/自更新与 macOS 自动安装仍待实机验收。
  - 本轮审计顺带发现、尚未修改：版本设置弹窗 `#vMem` 最大内存输入框未加 `min/max`，负值会以 `memoryMode=auto` + 负 `maxMemory` 保存（启动时按自动内存生效但配置会残留负值）；设置页联机端口已有 clamp，下一步可统一给版本内存与剩余数字输入加规范化；`msaCancel` 取消表在轮询一直挂起时会保留条目至 30 分钟 TTL 或下次 `msaStart`/`msaCancel` 清理，属低风险内存边界。
  - 上轮遗留的“未加引号且末段为小写英文独立名称或纯中文带空格的自定义路径仍可能只脱敏前半段”及历史边界同前：CurseForge 未标注加载器旧项目、ZIP64/分卷/特殊 ZIP、NeoForge 实机安装、分段 `.tmp` 跨进程恢复；GitHub API/Pages 偶发 TLS 超时与 503，本轮已通过重试恢复。
- 本轮结束：2026-12-22 02:30（自 2026-12-22 02:00:35 起实际迭代约 30 分 25 秒以上，满足不少于 30 分钟约束）。

### 1.5.34：全局与版本内存上限统一校验、无效内存自动修正与启动参数防线

- 起始检查：2026-12-22 03:12:24 开始；仓库工作区干净，`origin/main` 与本地一致为 `c1239be`（1.5.33 日志提交），源码版本 1.5.33，无错峰轮改动。修改前用无头浏览器和代码审计确认真实问题：
  1. 版本设置弹窗 `#vMem` 输入 `-5` 保存后接口返回 `{memoryMode:'auto', maxMemory:-5}`，负值原样留在配置；配置导入或旧配置可给全局 `maxMemory` 写入 `-100`、`99999999` 等非法值，设置页按自动显示但 `effectiveLaunch` 仍把负数交给启动层，`core/launch.js` 的 `Math.max(512, Number(maxMemory) || defaultMemory())` 会把 `-100` 当作 512 MB 最小值分配，而不是自动内存。
  2. 版本设置若为 `memoryMode='custom'` 但 `maxMemory` 为 0/负数时，界面会显示“自定义”而实际未使用有效自定义值，配置与界面状态不一致。
- 改动：
  1. **配置层统一规范**：`core/config.js` 新增并导出 `normalizeMemoryLimit(value, fallback=0)` 与 `GAME_MEMORY_MIN=512`、`GAME_MEMORY_MAX=1048576`：只接受数字或数字字符串，空白/布尔/数组/对象/非有限值回退 `fallback`（默认 0=自动），四舍五入，`<=0` 归 0（自动），过小抬到 512，超出封顶 1 TB；`normalize()` 加载旧配置时规范全局 `maxMemory` 与 `versionSettings.*.maxMemory`，`Config.set()` 写入时同样规范；版本配置 `memoryMode='custom'` 且规范化后 `maxMemory=0` 时自动改为 `auto`，保证配置模式与内存值一致。
  2. **主进程防线与返回实际值**：`main.js` 的 `settings:set`、配置备份导入、`versions:settings:set` 对 `maxMemory` 应用同一规则，`versions:settings:set` 返回规范化后的 `versionConf(id)`；`effectiveLaunch` 读取全局/版本内存改用 `normalizeMemoryLimit`，版本自定义内存无效时不覆盖全局；`core/launch.js` 构建启动参数时也用 `normalizeMemoryLimit(maxMemory, 0) || defaultMemory()` 计算 `-Xmx`，形成主进程之外的启动层兜底。
  3. **版本弹窗与设置页**：`renderer/js/app.js` 增加 `PCL.MEMORY_MIN/MEMORY_MAX` 与 `PCL.normalizeMemoryLimit`；`renderer/js/pages/versions.js` 的 `#vMem` 增加 `min="0" max="1048576" step="1"` 与范围提示，初始显示规范化历史值，保存时自动修正并立即同步输入框，负值/过小/超大值/非数字 toast 提示“最大内存需为 0（自动）或 512–1048576 MB，已调整为 X”；版本详情页分配内存改用规范化后的自定义/全局值；`renderer/js/pages/settings.js` 设置页显示与滑条用规范化值；网页预览 Mock 在设置读取/保存、导入与版本设置同步校验 `maxMemory`。
  4. **测试与版本**：`scripts/config-test.js` 28→32 项（旧配置与 `Config.set` 全局/版本内存规范化、无效自定义模式修正、`normalizeMemoryLimit` 边界）；`scripts/main-launch-test.js` 79→86 项（`settings:set` 负数/过小/超大内存返回实际值、`versions:settings:set` 负数版本内存回自动且不覆盖全局、过小/超大内存实际传入启动选项）；`scripts/launch-test.js` 新增负数/过小/超大内存构建 `-Xmx` 断言；`scripts/ui-smoke.js` 51→52 步（版本弹窗非法最大内存自动修正与提示）；版本号/UA/测试样例升 1.5.34，`README.md` 新增 `## v1.5.34 修复` 并更新测试数量与 verify-release 路径，`运行说明.txt` 升 1.5.34 并补充内存输入规则；`scripts/build-web.js` 重建 `StartPro-Web.html` 667,068 B；`site-repo/README.md` 与 `source/README.md` 逐字节一致。
- 验证：
  - **语法/格式**：源码 82 个 JS 文件 `node --check` 全部通过（`JS_SYNTAX_CHECKED=82 FAIL=0`）；`git diff --check` 通过。
  - **离线回归**：27 组脚本在源码目录、1.5.34 发行 asar 解包目录（干净环境 `env -u NODE_PATH -u NODE_OPTIONS`，从源码复制 `scripts/`）及 1.5.34 源码包解压目录（模拟 `npm install` 补齐生产依赖 `adm-zip`）均完整通过（全 PASS、fail=0；`/tmp/spl1534-{src,asar,srcunzip}-summary.txt`）。重点计数：`config-test 32/32`、`main-launch-test 86/86`、`diagnostics-report-test 18/18`、`accounts 21/21`、`authlib 4/4`、`content 23`、`crash 7/7`、`curseforge 8/8`、`installer 13/13`、`install 7/7`、`java 19/19`、`lan 10/10`、`launch-session 24/24`、`launch-test` 通过（含新增内存参数断言）、`logger 21/21`、`log-viewer 17/17`、`modrinth 3/3`、`net 41/41`、`packexport 18/18`、`repair 31`、`saves 6/6`、`servers 25/25`、`starmoon 6/6`、`updater 19/19`、`version 39/39`、`window-state 19/19`、`diagnostics-test` 通过。
  - **界面回归/截图**：52 步 `ui-smoke.js` 在源码页面、`StartPro-Web.html` 单文件版、发行 asar 解包、源码包解压、完整包解压目录的 `StartPro-Web.html` 五处均通过且无 JS 异常（`/tmp/spl1534-ui-{source,web,asar,srcunzip,fullweb}.log`）；新增步骤核对 `#vMem` `min=0/max=1048576`，输入 `-5` 保存后自动/0 且提示“最大内存需为 0（自动）或 512–1048576 MB，已调整为 0”，输入 `100` 保存为自定义/512 且提示“已调整为 512”，输入 `99999999` 保存为自定义/1048576 且提示“已调整为 1048576”。Playwright 核对 desktop 1280×800 与 mobile 390×780：输入 `-5` 后 `saved={memoryMode:auto,maxMemory:0}`、toast 正确、`overflow=false`、无 pageerror（`/tmp/spl1534_mem_desktop.png`、`/tmp/spl1534_mem_mobile.png`、`/tmp/spl1534-shots.log`）。
  - **配置压力/边界验证**：300 组随机 `maxMemory/versionSettings` 混合非法值（null、布尔、空白、非数字、负数、小数、超大值、Infinity、数组/对象等）经 `Config` 加载后全部为 0 或 512–1048576 的整数，且无 `custom + 0` 残留模式（`MEMORY_FUZZ_OK 300`）；21 项 `normalizeMemoryLimit` 直接边界断言通过（`BOUNDARY_OK 21`）。
  - **真实网络自检**：源码全新目录 `/tmp/spl1534-selftest` 执行 `1.21.4 --full` 通过，用时 63.5 s；版本清单 936 个版本最新 26.4.1、客户端 27.0 MB SHA-1 一致、资源 4041/4041、classpath 71 项 / Java 21、Fabric 0.20.1 合并 classpath 79 项、Modrinth 搜索 39 条首条 Sodium、启动参数 `-Dminecraft.launcher.version=1.5.34`、启动链路 OK（`/tmp/spl1534-selftest.log`）；发行 asar 解包环境同等自检通过，用时 23.6 s（`/tmp/spl1534-selftest-asar.log`）。
  - **发行校验**：`resources/app.asar` 1,677,607 B、91 条目（含 `adm-zip@0.5.18` 23 条目）、版本 1.5.34、SHA-256 `7e69784a0ded282cc1602dbe1a055e605ef9bcf237d493dc6a2784b5c96076cd`；完整包 105,453,170 B、SHA-256 `2a09bd6b0af470c9484540bcef700780848b77d536aa6b6050b59a1f905260c1`；源码包 1,070,812 B、107 条目（99 个普通文件、无 `node_modules`）、SHA-256 `75b3289ea9cb5a8c9eba8da5fe5efb072ff751c001496d41503c6621f4b6265c`；校验文件 197 B、SHA-256 `e40baef4759749c314ec887fbe2cfdd120817e1e681ae7af0a6c01a56432f856`；两包 `unzip -tq` 无错误；`verify-release.js` 在发行目录与完整包解压副本均 14/14 通过（`/tmp/spl1534-verify-release.log`、`/tmp/spl1534-verify-release-full.log`）；完整包解压 `app.asar`/`StartPro-Web.html` 与发行目录 `cmp` 一致；从 Release 下载三附件与本地逐字节一致且 `sha256sum -c` 两项 OK；三附件 HEAD 均 200 且 Content-Length 分别 105,453,170 / 1,070,812 / 197；`gh-proxy.com` 镜像 HEAD 返回 200 且 Content-Length 为 105,453,170。
  - **在线更新链路实测**：发布后用线上默认 `update.json` 运行 `core/updater.js`：`check('', '1.5.33')` 2,155 ms 识别 1.5.34（hasUpdate=true、size 105,453,170、SHA-256 `2a09bd6b...`、URL 指向 Release 附件）；`stageUpdate` 总耗时 6,166 ms（含下载、size/SHA-256 校验与解压）；暂存根 `/tmp/spl1534-update-online/staging-1.5.34/StartPro-Launcher-1.5.34`，`resources/app.asar` 1,677,607 B 且 SHA-256 `7e69784a...` 与本地一致，暂存 `StartPro-Web.html` 含 1.5.34 共 4 处、1.5.33 为 0 处（`/tmp/spl1534-update-online.log`）；另在 asar 解包环境用线上清单验证 `1.5.34` 返回 `hasUpdate=false`，`1.5.33/1.5.0/1.4.9` 均返回 `hasUpdate=true`（998/190/663/194 ms）。
  - **线上核对**：Pages 构建提交 `ef153696ad68c6619a7b1812b2c87238a7ee01ca`、`status=built`、updated_at `2026-12-21T19:32:04Z`；带 cache-busting 拉取线上 `index.html` 336,888 B（SHA-256 `17cbe3c02c5a5b7bb27f95fa628c9cfd11c8de0fbf41c605614d00d89b5332bc`）、`update.json` 767 B（`31df09625bcdf51f848063b18d746b70db2a801d84420a83cdf31f3a99ea29d5`）、`SHA256SUMS.txt` 197 B（`e40baef4759749c314ec887fbe2cfdd120817e1e681ae7af0a6c01a56432f856`）与仓库逐字节一致；`raw.githubusercontent.com` 备用清单与仓库一致；Playwright 在线桌面 1280×900 与移动 390×780 均 HTTP 200、标题“StartPro Launcher · 官方下载站”、4 个 v1.5.34 链接、0 个 v1.5.33 链接、1 个当前版本卡、页面含完整包与源码 SHA-256、无旧 `StartPro-Launcher-1.5.33.zip`、无 JS 错误/失败请求，移动端 `overflow=false`、`scrollWidth=clientWidth=390`（`/tmp/spl1534_site_online.png`、`/tmp/spl1534_site_mobile.png`、`/tmp/spl1534-site-check.log`）；Release `v1.5.34` 非 draft/非 prerelease、为 GitHub latest、published_at `2026-12-21T19:32:09Z`（本地 03:32:09）、三附件均 uploaded 且 API digest 与本地一致。
- 发布：是，已发布 v1.5.34（https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.34 ）。功能与下载站同步在同一提交 `ef153696ad68c6619a7b1812b2c87238a7ee01ca`（`Release 1.5.34: normalize memory limits across config, IPC and launch`，包含源码、两份 README、`运行说明.txt`、下载站 `index.html` / `update.json` / `SHA256SUMS.txt` 与 `site-repo/README.md`），tag `v1.5.34` 指向该提交；已推送 `origin/main` 与 tag。三附件：
  - `StartPro-Launcher-1.5.34.zip`（105,453,170 B）SHA-256：`2a09bd6b0af470c9484540bcef700780848b77d536aa6b6050b59a1f905260c1`。
  - `StartPro-Launcher-1.5.34-source.zip`（1,070,812 B、107 条目、99 普通文件、无 `node_modules`）SHA-256：`75b3289ea9cb5a8c9eba8da5fe5efb072ff751c001496d41503c6621f4b6265c`。
  - `StartPro-Launcher-1.5.34-SHA256SUMS.txt`（197 B）SHA-256：`e40baef4759749c314ec887fbe2cfdd120817e1e681ae7af0a6c01a56432f856`。
  - 下载站同步内容：`index.html` 导航/首屏/流程说明/下载卡及 4 处下载链接全部切到 1.5.34，更新文件名/日期说明与两项 SHA-256，新增 1.5.34 当前日志卡并把 1.5.33 改为“版本回顾”；`update.json` version 1.5.34、size 105453170、sha `2a09bd6b...`、url 指向 `v1.5.34` 完整包、publishedAt `2026-12-22`；`SHA256SUMS.txt` 同步新校验文件。
- 遗留/下轮优先：
  - 真实 Electron 桌面运行时在 Linux 云主机不可用，Windows 实机启动/自更新与 macOS 自动安装仍待实机验收。
  - 本轮审计顺带发现、尚未修改：`windowOpacity` 未纳入配置规范化，通过 `saveSettings({windowOpacity:9999})` 或导入越界值时配置仍保留 9999；范围控件因 `max=100` 会显示 100%，实际窗口按 100% 生效，但设置值不洁净，下轮可统一规范 50–100（默认 100）。版本 `#vMem` 的 1 TB 上限为配置层硬上限，仍允许高于本机物理内存的自定义值（与原有滑条允许超出物理内存的持久化行为一致，JVM 会自行报错），如后续需要可按物理内存动态限制。
  - 历史边界同前：未加引号且末段为小写英文独立名称或纯中文带空格的自定义路径仍可能只脱敏前半段；CurseForge 未标注加载器旧项目、ZIP64/分卷/特殊 ZIP、NeoForge 实机安装、分段 `.tmp` 跨进程恢复；`msaCancel` 挂起条目保留至 30 分钟 TTL 或下次清理；GitHub API/Pages 偶发 TLS 超时与 503，本轮未遇到，重试机制保留。
- 本轮结束：2026-12-22 03:42（自 2026-12-22 03:12:24 起实际迭代约 30 分 20 秒以上，满足不少于 30 分钟约束）。

### 1.5.35：窗口不透明度统一校验、旧配置自动修复与个性化百分比显示

- 起始检查：2026-12-22 04:01:16 开始；仓库工作区干净，`origin/main` 与本地一致为 `12ec598`（1.5.34 日志提交），源码版本 1.5.34，无错峰轮改动。修改前用 Node 直接验证确认真实问题：旧配置 `config.json` 写入 `windowOpacity:-5`、`9999`、`"abc"` 后 `Config` 原样返回；`Config.set({windowOpacity:9999})` / `{windowOpacity:-5}` 同样原样落盘。主窗口启动把 `-5` 按 `max(0.5, ...)` 应用到 50% 半透明，而设置页滑条显示 50%/100% 且配置值不洁净。
- 改动：
  1. **配置层统一规范**：`core/config.js` 新增并导出 `normalizeWindowOpacity(value, fallback=100)` 与 `WINDOW_OPACITY_MIN=50`、`WINDOW_OPACITY_MAX=100`：只接受数字或数字字符串，空白/布尔/数组/对象/非有限值以及 0/负数回退 `fallback`（默认 100），四舍五入后夹在 50–100（1–49 抬到 50、超过 100 封顶 100）；`normalize()` 加载旧配置时规范 `windowOpacity`，`Config.set()` 写入时同样规范。
  2. **主进程与导入防线**：主窗口首次创建改为 `normalizeWindowOpacity(c.windowOpacity, 100) / 100` 调用 `setOpacity`，不再把 `-5` 变成 50% 或把字符串/超大值传入窗口层；`settings:set` 与配置备份导入对 `windowOpacity` 应用同一规则，并在应用时读取已持久化的规范化值调用 `setOpacity`，`settings:set`/导入返回实际保存值。
  3. **设置页个性化**：`renderer/js/pages/settings.js` 的 `#persOpacity` 增加 `step="1"`、`aria-label` 与右侧 `#persOpacityVal` 实时百分比（补齐既有 `.pers-opacity-val` 挂载逻辑）；初始显示使用 `PCL.normalizeWindowOpacity` 规范历史值，`input` 时实时更新百分比，`change` 时按同一规则修正、必要时 toast“不透明度需为 50–100%，已调整为 X%”并保存。`renderer/js/app.js` 增加 `PCL.WINDOW_OPACITY_MIN/MAX` 与 `PCL.normalizeWindowOpacity`；`renderer/js/api.js` 网页 Mock 在 `DEFAULT_SETTINGS`、`loadSettings`、`normalizeWindowFields`（`settings.set` 与 `importBackup`）同步校验；`renderer/css/pages.css` 新增 `.pers-opacity-val` 等宽数字样式。
  4. **测试与版本**：`scripts/config-test.js` 32→35 项（旧配置/`Config.set` 窗口不透明度规范化、`normalizeWindowOpacity` 边界）；`scripts/main-launch-test.js` 86→89 项（预置 `-5` 旧配置启动主窗口按 1.0 应用、`settings:set` 负数/超大/过小/字符串规范化并核对实际 `setOpacity` 0.89、配置导入 `9999` 规范为 100）；`scripts/ui-smoke.js` 52→53 步（滑条范围与实时百分比、20→50、9999→100、负数回退 100）；版本号/UA/测试样例升 1.5.35，`README.md` 新增 `## v1.5.35 修复` 并更新测试数量与 verify-release 路径，`运行说明.txt` 升 1.5.35 并补充不透明度规则；`scripts/build-web.js` 重建 `StartPro-Web.html` 669,072 B；`site-repo/README.md` 与 `source/README.md` 逐字节一致。
- 验证：
  - **语法/格式**：80 个 `core/renderer/js/scripts` JS 加 `main.js`、`preload.js` 共 82 个文件 `node --check` 全部通过（`JS_CHECKED=80+2 FAIL=0`）；`git diff --check` 通过。
  - **离线回归**：27 组脚本在源码目录、1.5.35 发行 asar 解包目录（干净环境 `env -u NODE_PATH -u NODE_OPTIONS`，从源码复制 `scripts/`）及 1.5.35 源码包解压目录（补齐生产依赖 `adm-zip`）均完整通过（全 PASS、fail=0；`/tmp/spl1535-{src,asar,srcunzip}-summary.txt`）。重点计数：`config-test 35/35`、`main-launch-test 89/89`、`diagnostics-report-test 18/18`、`accounts 21/21`、`authlib 4/4`、`content 23`、`crash 7/7`、`curseforge 8/8`、`installer 13/13`、`install 7/7`、`java 19/19`、`lan 10/10`、`launch-session 24/24`、`launch-test` 通过、`logger 21/21`、`log-viewer 17/17`、`modrinth 3/3`、`net 41/41`、`packexport 18/18`、`repair 31`、`saves 6/6`、`servers 25/25`、`starmoon 6/6`、`updater 19/19`、`version 39/39`、`window-state 19/19`、`diagnostics-test` 通过。
  - **界面回归/截图**：53 步 `ui-smoke.js` 共 6 种页面/包环境全部通过且无 JS 异常：源码页面、源码 `StartPro-Web.html`、发行 asar 解包页面、源码包解压页面、源码包解压 `StartPro-Web.html`、完整包解压目录的 `StartPro-Web.html`（`/tmp/spl1535-ui-{source,web,asar,srcunzip,srcweb,fullweb}.log`）；新增步骤核对 `#persOpacity` `min=50/max=100/step=1`、拖动 `60` 实时显示 `60%` 并保存 60、`20→50` 且重绘后滑条与数值显示 50%、`9999→100` 且显示 100%、`-5→100`。Playwright 核对 desktop 1280×800 与 mobile 390×780：预置非法本地配置 `9999` / `-5` 后页面保存值 100、滑条 100、数值 100%；再保存 20 后为 50/50/50%；`overflow=false`、无 pageerror（`/tmp/spl1535_opacity_desktop.png`、`/tmp/spl1535_opacity_mobile.png`、`/tmp/spl1535-shots.log`）。另在浏览器中验证 Mock `importBackup` 导入 `windowOpacity:9999` 后保存 100，`settings.set` 传 `"abc"` 后为 100，无 JS 错误（`/tmp/spl1535-mock-import.log`）。
  - **配置压力/边界验证**：300 组随机 `windowOpacity`（覆盖负数、0、1–49、49.4、50、72.6、99.5、100、100.4、9999、字符串、空白、布尔、数组/对象、NaN/Infinity）经 `Config` 加载与 `Config.set` 写入后全部为 50–100 的整数，落盘 JSON 同样洁净，且同测的 `gameWidth` / `maxMemory` 规范化未回归（`OPACITY_FUZZ_OK 300`）；16 项 `normalizeWindowOpacity` 直接边界断言通过（`BOUNDARY_OK 16`；`/tmp/spl1535-fuzz.log`）。
  - **真实网络自检**：源码全新目录 `/tmp/spl1535-selftest-src` 执行 `1.21.4 --full` 通过，用时 25.0 s；版本清单 936 个版本最新 26.4.1、客户端 27.0 MB SHA-1 一致、资源 4041/4041、Fabric 0.20.1 合并 classpath 79 项、Modrinth 搜索 39 条首条 Sodium、启动参数 `-Dminecraft.launcher.version=1.5.35`、启动链路 OK（`/tmp/spl1535-selftest-src.log`）；发行 asar 解包环境同等自检通过，用时 23.0 s（`/tmp/spl1535-selftest-asar.log`）。
  - **发行校验**：`resources/app.asar` 1,680,947 B、91 条目（含 `adm-zip@0.5.18` 23 条目）、版本 1.5.35、SHA-256 `3ed99fb621674a519f9f02f06ad1b3682bf46ce3f6f7b2b9eb51b684b2eefa4d`；完整包 105,454,784 B、SHA-256 `e6b10c9de27012c478c1706a5f9b864c9e94717c17fbcc20d0dc4950f6545418`；源码包 1,073,719 B、107 条目（99 普通文件、无 `node_modules`）、SHA-256 `e108175001755979e5b7cbc9718b57f4167439dd331e280ee0445641353b20c3`；校验文件 197 B、SHA-256 `ee99f78fa450ecfbf52ff7fb9fbca1beb8dc8dfc791d6e95e7c1804fcdf1b75c`；两包 `unzip -tq` 无错误；`verify-release.js` 在发行目录与完整包解压副本均 14/14 通过（`/tmp/spl1535-verify-release.log`、`/tmp/spl1535-verify-release-full.log`）；完整包解压 `app.asar`/`StartPro-Web.html` 与发行目录 `cmp` 一致；从 Release 下载三附件与本地逐字节一致且 `sha256sum -c` 两项 OK；三附件 HEAD 均 200 且 Content-Length 分别 105,454,784 / 1,073,719 / 197；`gh-proxy.com` 镜像 HEAD 200 且长度 105,454,784。
  - **在线更新链路实测**：发布后用线上默认 `update.json` 运行 `core/updater.js`：`check('', '1.5.34')` 915 ms 识别 1.5.35（hasUpdate=true、size 105,454,784、SHA-256 `e6b10c9d...`、URL 指向 Release 附件）；`stageUpdate` 总耗时 7,665 ms（含下载、size/SHA-256 校验与解压）；暂存根 `/tmp/spl1535-update-online/staging-1.5.35/StartPro-Launcher-1.5.35`，`resources/app.asar` 1,680,947 B 且 SHA-256 `3ed99fb6...` 与本地一致，暂存 `StartPro-Web.html` 含 1.5.35 共 4 处、1.5.34 为 0 处（`/tmp/spl1535-update-online.log`）；asar 解包环境用线上清单验证 `1.5.35 -> hasUpdate=false`，`1.5.34/1.5.0/1.4.9 -> hasUpdate=true`（1,362/195/721/1,631 ms）。
  - **线上核对**：Pages 构建提交 `83bef09564ae96930446f982f065a4a54dcfb2c4`、`status=built`、updated_at `2026-12-21T20:23:22Z`；首次带 cache-busting 拉取线上 `index.html` 遇一次 Pages 502“upstream connect error”后重试恢复；最终线上 `index.html` 338,612 B（SHA-256 `d2577db6af60584ebcc7f0f0a27c6e6b05859d82a6b862af9e8c82c8cfe8dd72`）、`update.json` 754 B（`0fb3592829e5c5667cdb996946998a1c7edd42532ecd202878fcb9fe5de49c21`）、`SHA256SUMS.txt` 197 B（`ee99f78f...`）与仓库逐字节一致；`raw.githubusercontent.com` 备用清单与仓库 `update.json` 一致；Playwright 线上桌面 1280×900 与移动 390×780 均 HTTP 200、标题“StartPro Launcher · 官方下载站”、4 个 v1.5.35 链接、0 个 v1.5.34 链接、1 个当前版本卡、页面含完整包与源码 SHA-256、无旧 `StartPro-Launcher-1.5.34.zip`、无 JS 错误/失败请求，移动端 `overflow=false`、`scrollWidth=clientWidth=390`（`/tmp/spl1535_site_desktop.png`、`/tmp/spl1535_site_mobile.png`、`/tmp/spl1535-site-check.log`）；Release `v1.5.35` 非 draft/非 prerelease、为 GitHub latest、published_at `2026-12-21T20:23:19Z`（本地 04:23:19）、三附件均 uploaded 且 API digest 与本地一致。
- 发布：是，已发布 v1.5.35（https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.35 ）。功能与下载站同步在同一提交 `83bef09564ae96930446f982f065a4a54dcfb2c4`（`Release 1.5.35: normalize window opacity across config, IPC and UI`，包含源码、两份 README、`运行说明.txt`、下载站 `index.html` / `update.json` / `SHA256SUMS.txt` 与 `site-repo/README.md`），tag `v1.5.35` 指向该提交；已推送 `origin/main` 与 tag。三附件：
  - `StartPro-Launcher-1.5.35.zip`（105,454,784 B）SHA-256：`e6b10c9de27012c478c1706a5f9b864c9e94717c17fbcc20d0dc4950f6545418`。
  - `StartPro-Launcher-1.5.35-source.zip`（1,073,719 B、107 条目、99 普通文件、无 `node_modules`）SHA-256：`e108175001755979e5b7cbc9718b57f4167439dd331e280ee0445641353b20c3`。
  - `StartPro-Launcher-1.5.35-SHA256SUMS.txt`（197 B）SHA-256：`ee99f78fa450ecfbf52ff7fb9fbca1beb8dc8dfc791d6e95e7c1804fcdf1b75c`。
  - 下载站同步内容：`index.html` 导航/首屏/流程说明/下载卡及 4 处下载链接全部切到 1.5.35，更新文件名/日期说明与两项 SHA-256，新增 1.5.35 当前日志卡并把 1.5.34 改为“版本回顾”；`update.json` version 1.5.35、size 105454784、sha `e6b10c9d...`、url 指向 `v1.5.35` 完整包、publishedAt `2026-12-22`；`SHA256SUMS.txt` 同步新校验文件。
- 遗留/下轮优先：
  - 真实 Electron 桌面运行时在 Linux 云主机不可用，Windows 实机启动/自更新与 macOS 自动安装仍待实机验收。
  - 本轮审计顺带查看：`core/ai.js` 的 AI 温度已在构建请求体时夹在 0–1，暂未发现新的高风险问题；设置页剩余少量下拉/布尔字段属受控选项，输入框宽高/内存/联机端口/日志级别均已有规范。跨电脑导入配置的深合并/字段白名单同前；`msaCancel` 挂起条目保留至 30 分钟 TTL 或下次清理。
  - 历史边界同前：未加引号且末段为小写英文独立名称或纯中文带空格的自定义路径仍可能只脱敏前半段；CurseForge 未标注加载器旧项目、ZIP64/分卷/特殊 ZIP、NeoForge 实机安装、分段 `.tmp` 跨进程恢复；GitHub API/Pages 偶发 TLS 超时与 502/503（本轮线上 index 首次拉取遇一次 upstream connect error，重试恢复），重试机制保留。
- 本轮结束：2026-12-22 04:31（自 2026-12-22 04:01:16 起实际迭代 30 分 11 秒，满足不少于 30 分钟约束）。

### 1.5.36：局域网房间真实地址、复制与过期清理，导入改端口同步复位

- 起始检查：2026-12-22 05:05:39 开始；仓库工作区干净，`origin/main` 与本地一致为 `2315f21`（1.5.35 日志提交），源码版本 1.5.35，无错峰轮改动。修改前用 Node 直接复现确认真实可用性问题：
  1. `core/lanscan.js` 收到 UDP 广播时只回调 `{motd, port, raw, key}`，丢弃 `rinfo.address`；联机页把所有房间地址固定渲染为 `127.0.0.1:${port}`，其他电脑开放的房间无法按显示地址连接。
  2. 房间「复制地址」按钮的 `data-copy` 实际是 `${s.motd}:${s.port}`（世界名:端口），并非可连接地址；复制逻辑依赖 `navigator.clipboard`，打包后的 `file://` Electron 页面可能不可用。
  3. 房间键值为「监听端口:原始广播文本」，同房间重复广播、双端口 4445/4446 或不同主机恰好同端口同世界名时去重错误；房间关闭后没有过期清理，会永久留在列表里。
  4. `parseAnnounce('[MOTD]坏广播[/MOTD][AD]not-a-port[/AD]')` 返回 `{port: NaN}`，界面会出现 `host:NaN`。
  5. `settings:import` 导入配置关闭局域网发现或修改监听端口时，主进程会关闭旧 socket，但设置页未清 `lanScanning`/`lanServers`，界面显示「监听中」而后端已停止。
- 改动：
  1. **局域网发现真实主机与稳定键值**：`core/lanscan.js` 的 `parseAnnounce` 强制 `[AD]` 端口为 1–65535 的整数，否则返回 `null`；新增并导出 `normalizeHost(rinfo)`（trim、去掉 IPv4 映射前缀 `::ffff:`、缺失回退 `127.0.0.1`）；message 回调改为 `(msg, rinfo)`，房间对象新增 `host`，键值改为 `${host}:${info.port}`，同一房间重复广播或双端口不重复建卡，不同主机同端口/同世界名互不覆盖。
  2. **联机页地址显示与复制修复**：`renderer/js/pages/multiplayer.js` 新增 `roomAddr(s)`（缺 host 显示「未知主机:端口」，IPv6 自动加方括号），卡片 `.addr` 与 `data-copy` 都改为真实 `host:port`；双击卡片同样复制该地址；开始/停止扫描同步调用 `PCL.startLanPrune()` / `PCL.stopLanPrune()`；`copy()` 改为 async，优先 `API.clipboard.writeText`，回退 `navigator.clipboard`，检查 `r.ok===false`，空值 toast「没有可复制的地址」，成功 toast「已复制：地址」。
  3. **房间过期清理与草稿保留**：`renderer/js/app.js` 新增 `LAN_ROOM_TTL=15000`、`LAN_PRUNE_INTERVAL=5000` 与清理计时器；`PCL.pruneLanServers(now, ttl)` 清理 `lastSeen` 超时条目（缺失/非有限值保留）并返回移除数；`PCL.startLanPrune()` / `stopLanPrune()` / `isLanPruneRunning()` 管理计时器，`saveSettings` 在 `lanEnabled===false` 时停止；新增 `rerenderLanKeepingDraft()` 在联机页重绘时保留 `#lanAddr` 草稿与焦点；`lan:server` 事件校验事件与端口、写入 `port:Number(...)` 与 `lastSeen:Date.now()`，按 key 原地更新（仅 MOTD 变化时重绘），新房间入列并重绘。
  4. **安全剪贴板 IPC**：`main.js` 新增 `clipboard:writeText`：仅接受字符串（否则抛「剪贴板内容必须是文本」）、超过 1 MB 字符抛「复制内容过大」、调用系统剪贴板并返回 `{ok:true,chars}`；`preload.js` 暴露 `window.pcl.clipboard.writeText`；`renderer/js/api.js` 网页预览 Mock 新增 `clipboard.writeText`（优先 `navigator.clipboard`，回退返回 `{ok:true,chars}`）。
  5. **配置导入联动复位**：`renderer/js/pages/settings.js` 导入前记录 `prevSettings`，重读设置后若 `lanEnabled` 或 `lanPort` 变化，立即 `stopLanPrune()`、`pageState.lanScanning=false`、`lanServers=[]`，避免「监听中」与后端 socket 状态不一致、需要点两次才能重新扫描。
  6. **测试与版本**：`scripts/lan-test.js` 10→13 项（非法端口忽略、广播来源主机规范化、真实来源 `host` 与稳定键值）；`scripts/main-launch-test.js` 89→90 项（`clipboard:writeText` 写入房间地址、拒绝非文本/超过 1 MB 且不覆盖已有剪贴板）；`scripts/ui-smoke.js` 53→55 步（真实主机显示、复制正确地址、过期清理与草稿/焦点保留、清理计时器随扫描启停、导入配置改端口同步复位）；全部源码版本文本升 1.5.36，`README.md` 新增 `## v1.5.36 修复` 并恢复历史 `## v1.5.35 修复` 标题，`运行说明.txt` 补充局域网房间说明；`scripts/build-web.js` 重建 `StartPro-Web.html` 673,675 B；`site-repo/README.md` 与 `source/README.md` 逐字节一致。
- 验证：
  - **语法/格式**：82 个 JS 文件 `node --check` 全部通过（`JS_CHECKED=82 FAIL=0`）；`git diff --check` 通过。
  - **离线回归**：27 组脚本在源码目录、1.5.36 发行 asar 解包目录（干净环境，从源码复制 `scripts/`）及 1.5.36 源码包解压目录（补齐生产依赖 `adm-zip`）均完整通过（`TOTAL=27 FAIL=0`；`/tmp/spl1536-{src,asar,srcunzip}-summary.txt`）。重点计数：`config-test 35/35`、`main-launch-test 90/90`、`diagnostics-report-test 18/18`、`accounts 21/21`、`authlib 4/4`、`content 23`、`crash 7/7`、`curseforge 8/8`、`installer 13/13`、`install 7/7`、`java 19/19`、`lan 13/13`、`launch-session 24/24`、`launch-test` 通过、`logger 21/21`、`log-viewer 17/17`、`modrinth 3/3`、`net 41/41`、`packexport 18/18`、`repair 31`、`saves 6/6`、`servers 25/25`、`starmoon 6/6`、`updater 19/19`、`version 39/39`、`window-state 19/19`、`diagnostics-test` 通过。
  - **界面回归**：55 步 `ui-smoke.js` 共 6 种页面/包环境全部通过且无 JS 异常：源码页面、源码 `StartPro-Web.html`、发行 asar 解包页面、源码包解压页面、源码包解压 `StartPro-Web.html`、完整包解压目录的 `StartPro-Web.html`（`/tmp/spl1536-ui-{source,web,asar,srcunzip,srcweb,fullweb}.log`）；新增步骤核对房间卡片显示真实主机、`data-copy` 为完整 `host:port`、过期房间清理与输入框草稿/焦点保留、导入配置改监听端口后监听状态与房间列表复位。
  - **真实网络自检**：源码全新目录 `/tmp/spl1536-selftest-src` 执行 `1.21.4 --full` 通过，用时 31.4 s；版本清单 936 个版本最新 26.4.1、客户端 27.0 MB SHA-1 与官方清单一致、资源 4041/4041、classpath 71 项 / Java 21、Fabric 0.20.1 合并 classpath 79 项、Modrinth 搜索 39 条首条 Sodium、启动参数 `-Dminecraft.launcher.version=1.5.36`、启动链路 OK（`/tmp/spl1536-selftest-src.log`）；发行 asar 解包环境同等自检通过，用时 36.7 s（`/tmp/spl1536-selftest-asar.log`）。
  - **发行校验**：`resources/app.asar` 1,686,931 B、91 条目（含 `adm-zip@0.5.18`）、版本 1.5.36、SHA-256 `468fc8ec3fb73d1a1ab6c0b3c4f74dbae1f42f598ee46925f8d109dccb01114d`；`StartPro-Web.html` 673,675 B、SHA-256 `abd7eda776374b29a3738cac7a54217be0b642c09c9681c7cb4f2342a890186e`；完整包 105,459,409 B、SHA-256 `d4c12ae26d559eb26636331e0d574594213b12aeac83fecc41dfa765150e63c4`；源码包 1,080,333 B、107 条目（99 文件 + 8 目录、无 `node_modules`）、SHA-256 `0a7b8a5e8aba05e8ea639b3744b3fc2361e2ac099e6326f2d70adb34aa5c7901`；校验文件 197 B、SHA-256 `f3975b022bfca31cb8021e30ea41f2d64a07bf6dcedf879eaf6884450ce18070`；两包 `unzip -tq` 无错误；`verify-release.js` 在发行目录与完整包解压副本均 14/14 通过（`/tmp/spl1536-verify-release.log`、`/tmp/spl1536-verify-release-full.log`）；完整包解压 `app.asar`/`StartPro-Web.html` 与发行目录 `cmp` 一致；从 Release 回下载三附件与本地逐字节一致且 `sha256sum -c` 两项 OK；三附件 HEAD 均 200 且 Content-Length 分别 105,459,409 / 1,080,333 / 197；`gh-proxy.com` 镜像 HEAD 200 且长度 105,459,409。
  - **在线更新链路实测**：发布后用线上默认 `update.json` 运行 `core/updater.js`：`check('', '1.5.35')` 识别 1.5.36（hasUpdate=true、size 105,459,409、SHA-256 `d4c12ae2...`、URL 指向 Release 附件）；`stageUpdate` 成功（含下载、size/SHA-256 校验与解压），暂存根 `/tmp/spl1536-online-update-stage/staging-1.5.36/StartPro-Launcher-1.5.36`，包含 `StartPro Launcher.exe` 与 `resources/app.asar`，输出 `ONLINE_UPDATE_CHAIN_OK`。
  - **线上核对**：Pages 部署运行 `50904195635` 成功，部署提交 `129bdafddfd28f3439d9533618c76c2f9c751fa8`；带 cache-busting 拉取线上 `index.html` 340,579 B（SHA-256 `6910b90bd93205befe30ec6f07cb62503e8bd491a2f7d211ea09eae2162be582`）、`update.json` 785 B（`e34b89e6a0edceaec16a58356880308a4ff8b1df487d6efe55036ea672304ec3`）、`SHA256SUMS.txt` 197 B（`f3975b02...`）与仓库逐字节一致；`raw.githubusercontent.com` 备用清单与仓库 `update.json` 一致；Playwright 线上桌面 1280×900 与移动 390×780 均通过：标题“StartPro Launcher · 官方下载站”、4 个 v1.5.36 链接、0 个 v1.5.35 链接、1 个当前版本卡（1.5.36）、页面含完整包与源码 SHA-256、无旧 `StartPro-Launcher-1.5.35.zip`、无 JS 错误/失败请求，移动端 `overflow=false`、`scrollWidth=clientWidth=390`（`/tmp/spl1536_site_desktop.png`、`/tmp/spl1536_site_mobile.png`）；Release `v1.5.36` 非 draft/非 prerelease、为 GitHub latest、published_at `2026-12-21T21:32:05Z`（本地 05:32:05）、三附件均 uploaded。
- 发布：是，已发布 v1.5.36（https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.36 ）。功能提交 `5671f64c761817b85965f7d6cf9659ec0909a674`（`Release 1.5.36: show real LAN room hosts and fix address copy/lifecycle`，包含源码、两份 README 与 `运行说明.txt`），tag `v1.5.36` 指向该提交；下载站同步提交 `129bdafddfd28f3439d9533618c76c2f9c751fa8`（`Sync download site to 1.5.36`，包含 `index.html`、`update.json`、`SHA256SUMS.txt` 与 `site-repo/README.md`）；两提交均已推送 `origin/main`。三附件：
  - `StartPro-Launcher-1.5.36.zip`（105,459,409 B）SHA-256：`d4c12ae26d559eb26636331e0d574594213b12aeac83fecc41dfa765150e63c4`。
  - `StartPro-Launcher-1.5.36-source.zip`（1,080,333 B、107 条目、无 `node_modules`）SHA-256：`0a7b8a5e8aba05e8ea639b3744b3fc2361e2ac099e6326f2d70adb34aa5c7901`。
  - `StartPro-Launcher-1.5.36-SHA256SUMS.txt`（197 B）SHA-256：`f3975b022bfca31cb8021e30ea41f2d64a07bf6dcedf879eaf6884450ce18070`。
  - 下载站同步内容：`index.html` 导航/首屏/流程说明/下载卡及 4 处下载链接全部切到 1.5.36，更新文件名/日期说明与两项 SHA-256，新增 1.5.36 当前日志卡并把 1.5.35 改为“版本回顾”；`update.json` version 1.5.36、size 105459409、sha `d4c12ae2...`、url 指向 `v1.5.36` 完整包、publishedAt `2026-12-22`；`SHA256SUMS.txt` 同步新校验文件。
- 遗留/下轮优先：
  - 真实 Electron 桌面运行时在 Linux 云主机不可用，Windows 实机局域网发现/系统剪贴板与 macOS 自动安装仍待实机验收；跨网段 UDP 广播、Windows 防火墙放行与多网卡主机的重复房间展示依赖实际网络环境。
  - 本轮审计顺带查看：房间清理按 `lastSeen` 15 秒 TTL 与 5 秒周期执行，后台标签页定时器被系统节流时清理会相应延后，恢复前台后下一次周期会补清；需要实时清理可后续改用事件驱动并在联机页不可见时暂停。`clipboard:writeText` 目前只限制 1 MB 文本，未支持图片等其他剪贴板格式。
  - 历史边界同前：未加引号且末段为小写英文独立名称或纯中文带空格的自定义路径仍可能只脱敏前半段；CurseForge 未标注加载器旧项目、ZIP64/分卷/特殊 ZIP、NeoForge 实机安装、分段 `.tmp` 跨进程恢复；`msaCancel` 挂起条目保留至 30 分钟 TTL；GitHub API/Pages 偶发 TLS 超时与 502/503（本轮 Release 查询首次 TLS 握手超时，重试恢复），重试机制保留。
- 本轮结束：2026-12-22 05:36（自 2026-12-22 05:05:39 起实际迭代约 30 分 30 秒以上，满足不少于 30 分钟约束）。

### 1.5.37：在线账号启动真实 UUID/XUID，版本隔离截图目录修复

- 起始检查：2026-12-22 06:08:55 开始；仓库工作区干净，`origin/main` 与本地一致为 `3036623`（1.5.36 日志提交），源码版本 1.5.36；上轮 1.5.36 已完整发布并同步日志，无错峰轮改动。修改前用 Node 直接复现确认真实启动参数问题：
  1. 本地账号实际保存字段是 `id`（微软 `completeMicrosoft` 返回 `id: dashUuid(profile.id)`、外置登录返回 `id: dashUuid(profile.id)`、离线账号返回 `id: offlineUuid(name)`），渲染层 `publicAccount` 也只向界面保留 `id/name/type`；但 `core/launch.js` 使用 `account.uuid || offlineUuid(playerName)`，真实保存形态的微软/外置账号启动时 `--uuid` 与旧版 `--session` 第三段都错用了按用户名计算的离线 UUID（实测传入 `id: 11111111-2222-3333-4444-555555555555` 的 msa 账号得到 `--uuid 36532b5e-c442-edbb-224c-c7e55d0f979a`，authlib 账号得到 `1d4da5a6-8ae6-d641-8f9c-2ea6b0cbd54e`，只有离线账号碰巧一致）。
  2. `core/accounts.js` 在 XSTS 成功后只提取 `uhs`，丢弃同响应里的 `DisplayClaims.xui[0].xid`，导致正版账号没有 `xuid`，启动参数 `--xuid` 永远为空。
  3. 代码审计确认 `main.js` 的 `screenshots:openDir` 固定打开 `path.join(saveGameDir(), 'screenshots')`，而默认版本隔离开启时游戏实际写入 `versions/<id>/screenshots`；玩家从百宝箱点「截图目录」会打开空的全局目录。
- 改动：
  1. **启动真实 UUID**：`core/launch.js` 新增 `normalizeUuid`（接受 8-4-4-4-12 带连字符或 32 位十六进制，大小写不敏感，规范为小写带连字符；其他返回空串）与 `accountUuid(account, playerName)`（优先合法 `account.uuid`，其次本地实际保存 UUID 的 `account.id`，都无有效值时回退 `offlineUuid(playerName)`）；`buildLaunch` 改用 `accountUuid`，并导出两个新函数。微软/外置账号的 `--uuid`、旧版 `--session` 第三段恢复为真实 UUID，离线账号仍与 `OfflinePlayer` 算法一致。
  2. **正版 XUID 采集**：`core/accounts.js` 的 `completeMicrosoft` 安全读取 `xsts.DisplayClaims.xui[0]`（校验数组），同时取 `uhs` 与 `xid`，将 `xuid` 写入返回账号；`refreshMicrosoft` 复用 `completeMicrosoft` 因而续期时同步刷新 `xuid`，启动参数 `--xuid ${auth_xuid}` 不再为空。
  3. **隔离截图目录**：`core/screenshots.js` 引入 `versionDir` 并新增 `screenshotsDir(gameDir, versionId, isolated)`：隔离且选中合法版本时返回 `versions/<id>/screenshots`，关闭隔离/未选版本/非法版本名回退全局 `screenshots`；`main.js` 的 `screenshots:openDir` 读取当前 `config.version` 与 `effectiveLaunch(versionId).isolation`，创建并打开实际目录，返回 `{ok:true, dir}`。
  4. **测试与版本**：`scripts/launch-test.js` 旧版占位夹具加入 `--xuid ${auth_xuid}`，新增「本地保存形态（仅 id）微软账号使用真实 UUID 与 XUID」「本地保存形态外置账号使用真实 UUID」「32 位大写 id 规范/非法 id 回退离线 UUID」断言；`scripts/accounts-test.js` XSTS 模拟响应加入 `xid` 并新增 XUID 采集断言（21→22 项）；`scripts/main-launch-test.js` 的 `shell.openPath` 记录打开路径，新增 2 项断言（隔离打开 `versions/1.0/screenshots` 并建目录、关闭隔离/未选版本回退全局 `screenshots`，90→92 项）；`scripts/ui-smoke.js` 保持 55 步。全部源码版本文本升 1.5.37（16 个源码/测试/文档文件与 `package-lock.json`），`README.md` 新增 `## v1.5.37 修复` 并更新当前版本、测试项数与发行校验路径，`运行说明.txt` 升 1.5.37，重建 `StartPro-Web.html`；`site-repo/README.md` 与 `source/README.md` 逐字节一致。
- 验证：
  - **语法/格式**：82 个 JS 文件 `node --check` 全部通过（`JS_CHECKED=82 FAIL=0`）；`git diff --check` 通过。
  - **离线回归**：27 组脚本在源码目录、1.5.37 发行 asar 解包目录（干净环境不设 `NODE_PATH`，仅从源码复制 `scripts/` 供运行测试）及 1.5.37 源码包解压目录（源码包不含 `node_modules`，通过 `NODE_PATH` 指向外部 `adm-zip`）均完整通过（`TOTAL=27 FAIL=0`；`/tmp/spl1537-{src,asar,srcunzip}-summary.txt`）。重点计数：`config-test 35/35`、`main-launch-test 92/92`、`diagnostics-report-test 18/18`、`accounts 22/22`、`authlib 4/4`、`content 23`、`crash 7/7`、`curseforge 8/8`、`installer 13/13`、`install 7/7`、`java 19/19`、`lan 13/13`、`launch-session 24/24`、`launch-test` 通过、`logger 21/21`、`log-viewer 17/17`、`modrinth 3/3`、`net 41/41`、`packexport 18/18`、`repair 31`、`saves 6/6`、`servers 25/25`、`starmoon 6/6`、`updater 19/19`、`version 39/39`、`window-state 19/19`、`diagnostics-test` 通过；`launch-test` 与 `accounts-test` 的新增 UUID/XUID 断言均通过。
  - **界面回归**：55 步 `ui-smoke.js` 在 7 种页面/包环境全部通过且无 JS 异常：源码页面、源码 `StartPro-Web.html`、发行 asar 解包页面、源码包解压页面、源码包解压 `StartPro-Web.html`、完整包解压 `StartPro-Web.html`、发行目录 `StartPro-Web.html`（`/tmp/spl1537-ui-{source,web,asar,srcunzip,srcweb,fullweb,releaseweb}.log`）。
  - **真实网络自检**：源码全新目录 `/tmp/spl1537-selftest-src` 执行 `1.21.4 --full` 通过，用时 23.2 s；版本清单 936 个版本最新 26.4.1、客户端 27.0 MB SHA-1 与官方清单一致、资源 4041/4041、classpath 71 项 / Java 21、Fabric 0.20.1 合并 classpath 79 项、Modrinth 搜索 39 条首条 Sodium、启动参数 `-Dminecraft.launcher.version=1.5.37`、启动链路 OK（`/tmp/spl1537-selftest-src.log`）；发行 asar 解包环境同等自检通过，用时 23.4 s（`/tmp/spl1537-selftest-asar.log`）。
  - **发行校验**：`resources/app.asar` 1,689,005 B、91 条目（含 `adm-zip@0.5.18`）、版本 1.5.37、SHA-256 `5d01ea7a9bef426f566a62c09b25ce1ab519af9c5700f669c30b09a8625f166b`；`StartPro-Web.html` 673,675 B、SHA-256 `bdb2e88dd0a725750cf2a839ca16fcfabd88f74d193a7da0c9ba75c024f2af24`；完整包 105,459,659 B、SHA-256 `b173349ddf635f726f6f256709010a019b768a92e08fe0197a08a0b0f9dbd36a`；源码包 1,076,843 B、107 条目（99 文件 + 8 目录、无 `node_modules`）、SHA-256 `2b7068c833328a3d649d60f7748f28fdcb0a8299eec7169dfdfebfd501818165`；校验文件 197 B、SHA-256 `da5920e4901dbb03ebc47b6325f77e48cd53f46fb7034c7df7941024f4929151`；两包 `unzip -tq` 无错误；`verify-release.js` 在发行目录与完整包解压副本均 14/14 通过（`/tmp/spl1537-verify-release.log`、`/tmp/spl1537-verify-release-full.log`）；完整包解压 `app.asar`/`StartPro-Web.html` 与发行目录 `cmp` 一致。从 Release 回下载三附件与本地逐字节一致且 `sha256sum -c` 两项 OK；直链与 `gh-proxy.com` 镜像 HEAD 均 200，Content-Length 105,459,659。
  - **在线更新链路实测**：发布后用线上默认 `update.json` 运行 `core/updater.js`：`check('', '1.5.36')` 识别 1.5.37（hasUpdate=true、size 105,459,659、SHA-256 `b173349d...`、URL 指向 Release 附件）；`stageUpdate` 下载、size/SHA-256 校验并解压成功，暂存根 `/tmp/spl1537-online-update-stage/staging-1.5.37/StartPro-Launcher-1.5.37`，包含非空 `StartPro Launcher.exe`、`resources/app.asar` 与和源码一致的 `StartPro-Web.html`，输出 `ONLINE_UPDATE_CHAIN_OK`。
  - **线上核对**：Pages 部署运行 `50915629012` 成功，部署提交 `961adeab7a97d52a4c98cd361c7de05cd63b97bd`，Pages latest build 状态 `built`、commit 同上；带 cache-busting 拉取线上 `index.html` 342,298 B（SHA-256 `60db640450b7fc2c39f8e53379a31baefdb95c47d16455601c53bc319ec1a6c2`）、`update.json` 674 B（`7665896a6041645b5e86801c891ab1a4c8227339e099bd6ac1e19dd17f270745`）、`SHA256SUMS.txt` 197 B（`da5920e4...`）与仓库逐字节一致；`raw.githubusercontent.com` 备用清单与仓库 `update.json` 一致；Playwright 线上桌面 1280×900 与移动 390×780 均通过：标题“StartPro Launcher · 官方下载站”、4 个 v1.5.37 链接、0 个 v1.5.36 链接、1 个当前版本卡（1.5.37）、页面含完整包与源码 SHA-256、无旧 `StartPro-Launcher-1.5.36.zip`、无 JS 错误/失败请求/4xx-5xx 响应，移动端 `overflow=false`、`scrollWidth=clientWidth=390`（`/tmp/spl1537_site_desktop.png`、`/tmp/spl1537_site_mobile.png`）；Release `v1.5.37` 非 draft/非 prerelease、为 GitHub latest、published_at `2026-12-21T22:33:24Z`（本地 06:33:24）、三附件均 uploaded 且大小与本地一致。
- 发布：是，已发布 v1.5.37（https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.37 ）。功能提交 `7bea92a258c44eb620c762f372b47ac9c98acf86`（`Release 1.5.37: use real UUID/XUID for online accounts and fix isolated screenshot dir`，包含源码、两份 README 与 `运行说明.txt`），tag `v1.5.37` 指向该提交；下载站同步提交 `961adeab7a97d52a4c98cd361c7de05cd63b97bd`（`Sync download site to 1.5.37`，包含 `index.html`、`update.json`、`SHA256SUMS.txt` 与 `site-repo/README.md`）；两提交均已推送 `origin/main`。三附件：
  - `StartPro-Launcher-1.5.37.zip`（105,459,659 B）SHA-256：`b173349ddf635f726f6f256709010a019b768a92e08fe0197a08a0b0f9dbd36a`。
  - `StartPro-Launcher-1.5.37-source.zip`（1,076,843 B、107 条目、无 `node_modules`）SHA-256：`2b7068c833328a3d649d60f7748f28fdcb0a8299eec7169dfdfebfd501818165`。
  - `StartPro-Launcher-1.5.37-SHA256SUMS.txt`（197 B）SHA-256：`da5920e4901dbb03ebc47b6325f77e48cd53f46fb7034c7df7941024f4929151`。
  - 下载站同步内容：`index.html` 导航/首屏/流程说明/下载卡及 4 处下载链接全部切到 1.5.37，更新文件名/日期说明与两项 SHA-256，新增 1.5.37 当前日志卡并把 1.5.36 改为“版本回顾”；`update.json` version 1.5.37、size 105459659、sha `b173349d...`、url 指向 `v1.5.37` 完整包、publishedAt `2026-12-22`；`SHA256SUMS.txt` 同步新校验文件。
- 遗留/下轮优先：
  - 真实 Electron 桌面运行时在 Linux 云主机不可用，Windows 实机微软正版/外置账号启动后的 UUID/XUID 上报、旧存档与版本隔离截图目录、系统剪贴板与 macOS 自动安装仍待实机验收。
  - 此前保存的微软账号需要下一次令牌续期或重新登录后才会补上 `xuid`；本地已有 `uuid` 或 32 位十六进制 `id` 会直接生效。截图目录按钮现在按当前选中版本打开，若玩家同时使用多个隔离版本，其他版本的截图仍在百宝箱列表中可直接打开位置；暂未提供“一次打开全部版本截图目录”的选择弹窗。
  - 历史边界同前：未加引号且末段为小写英文独立名称或纯中文带空格的自定义路径仍可能只脱敏前半段；CurseForge 未标注加载器旧项目、ZIP64/分卷/特殊 ZIP、NeoForge 实机安装、分段 `.tmp` 跨进程恢复；`msaCancel` 挂起条目保留至 30 分钟 TTL；GitHub API/Pages 偶发 TLS 超时与 502/503，重试机制保留。
- 本轮结束：2026-12-22 06:39（自 2026-12-22 06:08:55 起实际迭代不少于 30 分钟，满足约束）。

### 1.5.38：修复 CurseForge 文件过滤/整合包兼容性与 Modrinth 前置依赖兼容

- 起始检查：2026-12-22 07:06:41 开始；仓库工作区干净，`origin/main` 与本地一致为 `2361a33`（1.5.37 日志提交），源码版本 1.5.37；上轮 1.5.37 已完整发布并同步日志，无错峰轮改动。修改前用 Node 离线复现确认真实下载兼容性问题：
  1. `core/curseforge.js` 的 `kindMatchesFile` 对所有文件一律 `/server/i` 过滤。真实 CurseForge 镜像查询 ServerCore（项目 550579）得到 `latestFilesIndexes` 中 1.21.4 Fabric 文件 5960057，文件名 `servercore-fabric-1.5.8+1.21.4.jar`、`gameVersions: ["1.21.4","Fabric"]`、长度 1,053,171 B，但旧代码会在显式下载与自动选择时把它判为“不是当前下载类别支持的文件”；离线夹具同名风格 `servercore-1.2.0.jar` 旧代码复现直接报该错误，下载列表无文件。
  2. `installPackProject` 不接收当前 `gameVersion` / `loader`：整合包搜索没有兼容索引时 `fileId` 为空，卡片仍可点安装，后端直接取项目最新任意文件（可能是旧版 Forge 或服务端包）并静默安装；显式 `fileId` 也不校验版本与加载器。
  3. `installPack` 硬编码只读取 zip 内 `overrides/`，忽略 CurseForge 清单 `manifest.overrides` 自定义目录；覆盖文件检查只拦截 `<packId>.json/.jar`，未保护 `.pcl2_install.json`。
  4. `core/modrinth.js` 的 `installRequiredDependencies` 在必需前置找不到兼容版本时执行 `preferredVersion(await getVersions(dep.project_id, {}))` 退回任意最新版；显式 `version_id` 也不校验当前游戏版本/加载器。离线夹具复现：1.21.4 Fabric 主 Mod 的必需前置只有 1.20.1 Fabric 文件时，旧代码会把 `dep-lib-1.20.1.jar` 直接下载进 1.21.4 的 `mods/`，不报错（新增测试先失败后修复）。
- 改动：
  1. **CurseForge Mod 文件名误伤**：`core/curseforge.js` 新增 `usesLoader(kind)`（Mod/整合包需要校验加载器）；`kindMatchesFile` 把 `server` 过滤限定为非 Mod 文件，Mod 仍要求 `.jar`，保留对源码/开发/API 附属包的排除；`compatibilityError`、`assertFileCompatible`、`latestFile` 的加载器校验与文案统一使用 `usesLoader`。ServerCore 等正常 Mod 可搜索、显式下载和自动选文件。
  2. **CurseForge 整合包兼容筛选**：新增并导出 `pickPackFile({ projectId, fileId, key, gameVersion, loader })`：显式 `fileId` 先 `assertFileCompatible(...,'modpack')` 校验游戏版本和加载器；无 `fileId` 且有版本/加载器时走 `latestFile(...,'modpack')` 严格筛选并按加载器过滤；都未提供时从最近 50 个文件中按 `kindMatchesFile(...,'modpack')` 过滤并选最新，不再取任意旧文件。没有兼容文件时抛出“没有找到兼容 X / loader 的 CurseForge 文件”；`installPackProject` 改为调用该函数并把版本/加载器从安装参数中解构，不向下传递。
  3. **CurseForge 覆盖目录与保护**：新增并导出 `packOverridesPrefix(manifest)`，读取 `manifest.overrides`（默认 `overrides`），支持 `client-overrides/cfg` 等嵌套目录与反斜杠/首尾空白规范化，含 `.` / `..` 或空值回退 `overrides/`；`installPack` 用该前缀截取覆盖文件，并把 `.pcl2_install.json` 加入禁止覆盖名单。
  4. **下载页联动**：`renderer/js/pages/download.js` 调用 `API.curseforge.installPackProject` 时新增 `gameVersion: gameVersionOfCurrent(state)` 与 `loader: loaderOfCurrent(state)`；主进程既有 `...payload` 透传即可到达核心。
  5. **Modrinth 前置依赖兼容**：`core/modrinth.js` 新增并导出语义一致的 `versionFits(v, gameVersion, loader)`，`getVersions` 复用它；`installRequiredDependencies` 读取显式 `dep.version_id` 后也校验 `versionFits`，不兼容时置空并改找 `dep.project_id` 对应当前版本/加载器的 `getVersions` + `preferredVersion`；仍无兼容版本时抛出“前置 `<项目>` 没有兼容 X / loader 的版本”，不再静默下载任意版本。
  6. **测试与版本**：`scripts/curseforge-test.js` 8→16 项（搜索与自动安装文件名含 Server 的 Mod、整合包不兼容项目 fileId 为 null/兼容项目正常选文件、显式旧版/错误加载器拒绝、无兼容文件报错且不下载旧包、自动选择跳过服务端包只选兼容文件、`packOverridesPrefix` 自定义/越界/默认规则）；`scripts/modrinth-test.js` 3→6 项（必需前置无兼容版本明确失败且不下载、兼容前置优先选当前版本/加载器、显式不兼容 `version_id` 拒绝下载），新增测试在修复前均验证为失败；`scripts/ui-smoke.js` 55→56 步（CurseForge 整合包安装携带当前游戏版本/加载器，按钮失败后恢复）；全部源码版本/UA/测试样例/文档升至 1.5.38（17 个文件 + README），`README.md` 新增 `## v1.5.38 修复` 并更新当前版本、测试项数与 verify-release 路径，`运行说明.txt` 升 1.5.38；重建 `StartPro-Web.html` 673,781 B；`site-repo/README.md` 与 `source/README.md` 逐字节一致。
- 验证：
  - **语法/格式**：82 个 JS 文件 `node --check` 全部通过（`JS_SYNTAX_CHECKED=82 FAIL=0`）；`git diff --check` 通过。
  - **离线回归**：27 组脚本在源码目录（`NODE_PATH` 指向外部 `adm-zip`）、1.5.38 发行 asar 解包目录（`env -u NODE_PATH`，从源码复制 `scripts/`）及 1.5.38 源码包解压目录（`NODE_PATH` 指向外部 `adm-zip`）均完整通过（`TOTAL=27 FAIL=0`；`/tmp/spl1538-{src,asar,srcunzip}-summary.txt`）。重点计数：`config-test 35/35`、`main-launch-test 92/92`、`diagnostics-report-test 18/18`、`accounts 22/22`、`authlib 4/4`、`content 23`、`crash 7/7`、`curseforge-test 16/16`、`installer 13/13`、`install 7/7`、`java 19/19`、`lan 13/13`、`launch-session 24/24`、`launch-test` 通过、`logger 21/21`、`log-viewer 17/17`、`modrinth-test 6/6`、`net 41/41`、`packexport 18/18`、`repair 31`、`saves 6/6`、`servers 25/25`、`starmoon 6/6`、`updater 19/19`、`version 39/39`、`window-state 19/19`、`diagnostics-test` 通过。
  - **界面回归**：56 步 `ui-smoke.js` 在 7 种页面/包环境全部通过且无 JS 异常：源码页面、源码 `StartPro-Web.html`、发行 asar 解包页面、发行目录 `StartPro-Web.html`、源码包解压页面、源码包解压 `StartPro-Web.html`、完整包解压目录 `StartPro-Web.html`（`/tmp/spl1538-ui-{source,web,asar,releaseweb,srcunzip,srcweb,fullweb}.log`）；新增步骤模拟 CurseForge 整合包 9100（fileId 为空），核对点击安装时实际传入 `projectId=9100`、`fileId=""`、`gameVersion="1.21.4"`、`loader="fabric"`，失败后按钮恢复可点。
  - **真实 CurseForge 镜像抽查**：`core/curseforge.js` 通过镜像查询“Fabulously Optimized”1.21.4 Fabric 得到项目 396246 / 文件 8217421（`Fabulously.Optimized-8.2.0.zip`、`gameVersions: ["Fabric","1.21.4"]`）并校验通过；旧整合包项目 715572 在当前 1.21.4 Fabric 下 `pickPackFile` 明确报“没有找到兼容 1.21.4 / fabric 的 CurseForge 文件”，不再退回旧包；ServerCore 项目 550579 搜索得到 fileId 5960057（`/tmp/spl1538-real-cf.log`）。
  - **真实网络自检**：源码全新目录 `/tmp/spl1538-selftest-src` 执行 `1.21.4 --full` 通过，用时 21.2 s；版本清单 936 个版本最新 26.4.1、客户端 27.0 MB SHA-1 与官方清单一致、资源 4041/4041、classpath 71 项 / Java 21、Fabric 0.20.1 合并 classpath 79 项、Modrinth 搜索 39 条首条 Sodium、启动参数 `-Dminecraft.launcher.version=1.5.38`、启动链路 OK（`/tmp/spl1538-selftest-src.log`）；发行 asar 解包环境同等自检通过，用时 16.0 s（`/tmp/spl1538-selftest-asar.log`）。
  - **发行校验**：`resources/app.asar` 1,691,171 B、91 条目（含 `adm-zip@0.5.18` 23 条目）、版本 1.5.38、SHA-256 `44315fe518238f7d84b4f86f3ada38eb647cf8888c02fdc01cc845189be91cad`；`StartPro-Web.html` 673,781 B、SHA-256 `54076fd6b1def4b2e9b365b262c94c5a45ef026eb0c6d73b816ece6507c2f870`；完整包 105,462,580 B、SHA-256 `2d4b43bc493f81b201e4a8e72300e6c9feee8add1ae7e62739dc9657b4591c3f`；源码包 1,085,891 B、107 条目（99 文件 + 8 目录、无 `node_modules`）、SHA-256 `daa7dba6814d8ff917d2975b2b771c8db5eda6b5837c891231da778aeea42876`；校验文件 197 B、SHA-256 `78037f785339ecd1eb0a777ba25d365e076973d099a1004a08a74d6f37ad313a`；两包 `unzip -tq` 无错误；`verify-release.js` 在发行目录与完整包解压副本均 14/14 通过（`/tmp/spl1538-verify-release.log`、`/tmp/spl1538-verify-release-full.log`）；完整包解压 `app.asar`/`StartPro-Web.html` 与发行目录 `cmp` 一致；从 Release 回下载三附件与本地逐字节一致且 `sha256sum -c` 两项 OK；直链 HEAD 302→200，三附件最终 200 且 Content-Length 分别 105,462,580 / 1,085,891 / 197；`gh-proxy.com` 镜像 HEAD 200 且长度 105,462,580。
  - **在线更新链路实测**：发布后用线上默认 `update.json` 运行 `core/updater.js`：`check('', '1.5.37')` 识别 1.5.38（hasUpdate=true、size 105,462,580、SHA-256 `2d4b43bc493f...`、URL 指向 Release 附件）；`stageUpdate` 下载、size/SHA-256 校验并解压成功，暂存根 `/tmp/spl1538-update-stage/staging-1.5.38/StartPro-Launcher-1.5.38`，包含 `StartPro Launcher.exe`、`resources/app.asar`（1,691,171 B），阶段耗时 5.0 s、全流程 6 s（`/tmp/spl1538-online-update.log`）。
  - **线上核对**：Pages 部署运行 `50926995482` 成功（`success`），部署提交 `4a4fac259f49ea339a26659e75e708c90ba4cdc4`，Pages latest build 状态 `built`、commit 同上、updated_at `2026-12-21T23:38:53Z`；带 cache-busting 拉取线上 `index.html` 344,244 B（SHA-256 `c1778389...`）、`update.json` 730 B（SHA-256 `9b9f718c...`）、`SHA256SUMS.txt` 197 B（`78037f78...`）与仓库逐字节一致；`raw.githubusercontent.com` 备用清单与仓库 `update.json` 一致；Playwright 线上桌面 1440×1000 与移动 390×844 均通过：标题“StartPro Launcher · 官方下载站”、页面含“1.5.38 已发布”且无“1.5.37 已发布”、导航 CTA“下载 1.5.38”、`LATEST RELEASE · 1.5.38`、当前日志卡“1.5.38 当前版本”、主下载链接指向 `v1.5.38/StartPro-Launcher-1.5.38.zip`、页面完整包 SHA-256 与本地一致、无 JS 错误，移动端正常（`/tmp/spl1538_site_desktop.png`、`/tmp/spl1538_site_mobile.png`、`/tmp/spl1538-check-site.log`）；Release `v1.5.38` 非 draft/非 prerelease、为 GitHub latest（`tag_name=v1.5.38`）、published_at `2026-12-21T23:37:27Z`（本地 07:37:27）、三附件均 uploaded 且大小与本地一致。
- 发布：是，已发布 v1.5.38（https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.38 ）。功能提交 `6e5315acfd98edaebf58a90d261e05825e245be3`（`Release 1.5.38: fix CurseForge/Modrinth compatibility filtering and pack overrides`，包含源码、两份 README 与 `运行说明.txt`），附注标签 `v1.5.38`（tag 对象 `64e7b3ad7f947a9b8a7cf865bec5c09ac9a8c46b`）指向该提交；下载站同步提交 `4a4fac259f49ea339a26659e75e708c90ba4cdc4`（`Sync download site to 1.5.38`，包含 `index.html`、`update.json`、`SHA256SUMS.txt`；`site-repo/README.md` 已随功能提交与 `source/README.md` 同步）；两提交与标签均已推送 `origin/main` / origin。三附件：
  - `StartPro-Launcher-1.5.38.zip`（105,462,580 B）SHA-256：`2d4b43bc493f81b201e4a8e72300e6c9feee8add1ae7e62739dc9657b4591c3f`。
  - `StartPro-Launcher-1.5.38-source.zip`（1,085,891 B、107 条目、无 `node_modules`）SHA-256：`daa7dba6814d8ff917d2975b2b771c8db5eda6b5837c891231da778aeea42876`。
  - `StartPro-Launcher-1.5.38-SHA256SUMS.txt`（197 B）SHA-256：`78037f785339ecd1eb0a777ba25d365e076973d099a1004a08a74d6f37ad313a`。
  - 下载站同步内容：`index.html` 导航/首屏/流程说明/下载卡及 4 处下载链接全部切到 1.5.38，更新文件名/日期说明与两项 SHA-256，新增 1.5.38 当前日志卡并把 1.5.37 改为“版本回顾”；`update.json` version 1.5.38、size 105462580、sha `2d4b43bc...`、url 指向 `v1.5.38` 完整包、publishedAt `2026-12-22`；`SHA256SUMS.txt` 同步新校验文件。
- 遗留/下轮优先：
  - 真实 Electron 桌面运行时在 Linux 云主机不可用，Windows 实机 CurseForge/Modrinth 下载安装、文件选择与系统剪贴板/自动更新仍待实机验收；当前 CurseForge 真实镜像抽查只验证搜索与选包/兼容性，不代替下载执行完整性实测。
  - Modrinth 安装仍按“先下载主文件、再递归前置”的顺序：若前置兼容校验失败，已写入的主文件不会自动回滚；当前错误提示已明确，可下轮评估事务式暂存/失败清理。CurseForge 整合包在写入部分覆盖文件后失败也不会回滚已解压的覆盖文件，沿用既有行为。
  - CurseForge/Modrinth 对未在标签中明确标注当前加载器的旧项目仍按严格策略拒绝（本轮已修复“没有兼容文件却退回任意旧版本”的静默错误）；Quilt 仅匹配 `Quilt` 标签的 Mod 仍可能错过只标 Fabric 的兼容 Mod，需后续单独评估官方兼容策略。ZIP64/分卷/特殊 ZIP、NeoForge 实机安装、分段 `.tmp` 跨进程恢复、`msaCancel` 30 分钟 TTL 与 GitHub API/Pages 偶发 TLS 超时与 502/503 历史边界同前。
- 本轮结束：2026-12-22 07:41（自 2026-12-22 07:06:41 起实际迭代约 34 分钟，满足不少于 30 分钟约束）。

### 1.5.39：Modrinth 与 CurseForge Mod 安装事务式暂存与失败回滚

- 起始检查：2026-12-22 07:41:38 开始；仓库工作区干净，`origin/main` 与本地一致为 `fb313ea`（1.5.38 日志提交），源码版本 1.5.38；上轮 1.5.38 已完整发布并同步日志，无错峰轮改动。审计 `core/saves.js`、`core/install.js`、`core/lanscan.js` 等模块并确认本轮真实缺陷：
  1. `core/modrinth.js` 的 `installProject` 先直接下载主 Mod 覆盖写入 `mods/`，再递归安装必需前置；前置无兼容版本或下载失败时直接抛错，已写入的主 Mod 残留，且会覆盖/破坏安装前已存在的同名主文件；嵌套前置失败也会留下已下载的中间层，没有事务回滚。
  2. `core/curseforge.js` 的 `installProject` 同样先 `downloadCfFile` 直接落盘主文件，再 `installDependencies` 下载前置；前置下载失败时主文件和已下载前置残留、已有同名文件无法恢复，也没有对已校验一致的本地主文件做复用。
- 改动：
  1. **Modrinth 事务式安装**：`core/modrinth.js` 新增 `localFileMatches(dest, file)`（存在、文件大小和 SHA-1 校验一致才复用）与 `commitStaged(pairs)`（落位前将已有同名文件重命名为 `.spl-backup-*`，逐个 rename 暂存文件；任一步失败按逆序删除已落位文件并恢复原文件，成功后清理备份）；`installRequiredDependencies` 支持调用方注入 `ctx.download`；`installProject` 在目标目录创建 `.spl-install-*` 暂存目录，主文件和各级必需前置全部下载、校验通过后再统一 `commitStaged`，`finally` 清理暂存目录。前置缺失、下载失败、嵌套失败或落位失败都不会留下缺前置的主 Mod/半截前置，也不破坏安装前已有同名文件；主文件已存在且校验一致时不重复下载，其他 Mod 不受影响。
  2. **CurseForge 事务式安装**：`core/curseforge.js` 新增 `downloadCfFileTo(file, dest, onProgress)`（保留 `downloadCfFile` 包装供整合包等原调用复用）、`localFileMatches` 与 `commitStaged`；`installDependencies` 支持 `ctx.download`；`installProject` 改为 `.spl-install-*` 暂存后统一提交，失败回滚并清理，成功后整体替换并清理 `.spl-backup-*`；主文件大小/SHA-1 校验一致时复用本地文件。前置元数据查询失败仍沿用原有“记录日志后跳过”策略，本次只把下载/落位失败纳入回滚。
  3. **测试与版本**：`scripts/modrinth-test.js` 6→9 项（新增夹具 `needs-nested`/`nest-a`/`nest-missing`：无兼容前置回滚主文件、失败保留安装前同名主文件、嵌套前置失败一并回滚且不误删 `keep.jar`、成功整体替换旧主文件并清理暂存/备份、显式不兼容前置仍拒绝）；`scripts/curseforge-test.js` 16→20 项（前置下载失败不留下已下载主 Mod、失败保留已有同名主文件、成功整体替换并清理暂存/备份、校验一致主文件再次安装复用不重复下载）；全部源码版本号/UA/测试样例/文档升至 1.5.39（17 个文件 + 两份 README），`README.md` 新增 `## v1.5.39 修复` 并更新当前版本、CurseForge/Modrinth 项数与 verify-release 路径，`运行说明.txt` 升 1.5.39；重建 `StartPro-Web.html` 673,781 B；`site-repo/README.md` 与 `source/README.md` 逐字节一致。
- 验证：
  - **语法/格式**：82 个 JS 文件 `node --check` 全部通过；`git diff --check` 通过。
  - **离线回归**：27 组脚本在源码目录（`NODE_PATH` 指向外部 `adm-zip`）、1.5.39 发行 asar 解包目录（`env -u NODE_PATH`，从源码复制 `scripts/` 供运行测试）及 1.5.39 源码包解压目录（`NODE_PATH` 指向外部 `adm-zip`）均完整通过（`TOTAL=27 FAIL=0`；`/tmp/spl1539-{source,asar,srcunzip}-summary.txt`）。重点计数：`config-test 35/35`、`main-launch-test 92/92`、`diagnostics-report-test 18/18`、`accounts 22/22`、`authlib 4/4`、`content 23`、`crash 7/7`、`curseforge-test 20/20`、`installer 13/13`、`install 7/7`、`java 19/19`、`lan 13/13`、`launch-session 24/24`、`launch-test` 通过、`logger 21/21`、`log-viewer 17/17`、`modrinth-test 9/9`、`net 41/41`、`packexport 18/18`、`repair 31`、`saves 6/6`、`servers 25/25`、`starmoon 6/6`、`updater 19/19`、`version 39/39`、`window-state 19/19`、`diagnostics-test` 通过。
  - **界面回归**：56 步 `ui-smoke.js` 在 7 种页面/包环境全部通过且无 JS 异常：源码页面、源码 `StartPro-Web.html`、发行 asar 解包页面、发行目录 `StartPro-Web.html`、源码包解压页面、源码包解压 `StartPro-Web.html`、完整包解压目录 `StartPro-Web.html`（`/tmp/spl1539-ui-{source,sourceweb,asar,releaseweb,srcunzip,srcweb,fullweb}.log`）。
  - **真实网络自检**：源码与发行 asar 解包环境分别执行 `node scripts/selftest.js 1.21.4 --full` 全部通过（各用时 6.2 s / 5.7 s：版本清单、客户端 27.0 MB SHA-1、资源 4041/4041、classpath 71 项 / Java 21、Fabric 0.20.1 合并 classpath 79 项、Modrinth 搜索 39 条首条 Sodium、启动链路 OK；`/tmp/spl1539-selftest-{src,asar}.log`）。
  - **发行校验**：`resources/app.asar` 1,696,952 B、91 条目（含 `adm-zip@0.5.18` 23 条目）、版本 1.5.39、SHA-256 `4dd317cc1d0ff9807c53ba1eadcbf178b1897c0f69b7dc294603ce2b631ee99d`；`StartPro-Web.html` 673,781 B、SHA-256 `2ff0ddd4a5424cc5bcd29c252b6c68602fe69f9c7addc8db90f623d9348f671b`；完整包 105,464,282 B、SHA-256 `4d546a15686897d3f0a816c457f0b02eb14b7dbd66373536daeca60c0b6d8e11`；源码包 1,089,489 B、SHA-256 `6262334c020c4756cbf7c9ab9361cc4109b690109640f76d98b756e6c26b9b6b`；校验文件 197 B、SHA-256 `cb6a99cf6e9f5822515c48e38b33e758a44d2fbe3092d9f68e5fec398fc883e1`；两包 `unzip -tq` 无错误；`verify-release.js` 14/14 通过（`/tmp/spl1539-verify-release.log`）；从 Release 回下载源码包与校验文件均与本地逐字节一致；直链与 `gh-proxy.com` 镜像 HEAD 均 200，完整包 Content-Length 105,464,282。
  - **在线更新链路实测**：发布后用线上默认 `update.json` 运行 `core/updater.js`：`check('', '1.5.38')` 识别 1.5.39（size 105,464,282、SHA-256 `4d546a15...`）；`stageUpdate` 下载、SHA-256/size 校验并解压成功，暂存根 `/tmp/spl1539-online-update/staging-1.5.39/StartPro-Launcher-1.5.39` 含 `StartPro Launcher.exe` 与非空 `resources/app.asar`。期间 `update.json` 线上缓存第一次请求曾返回 503，重试后恢复正常。
  - **线上核对**：Pages latest build 状态 `built`、部署提交 `80ece16fa97512c43fb420ab1082aa26a5c6ad24`，workflow run `50931530774` 成功（功能提交触发的 Pages 构建被后续站点提交自动取消）；带 cache-busting 拉取线上 `index.html` 345,614 B（SHA-256 `177f3e6bd026b06dec07d309f178a472efd2d2a87763ece2d09eea9f44f5466f`）、`update.json` 719 B（SHA-256 `3d709e501a86184b506f52658cf05314fd81679b5d9c7c794b704ca2d9d4a263`）、`SHA256SUMS.txt` 197 B（`cb6a99cf...`）与仓库逐字节一致；Playwright 线上桌面 1440×1000 与移动 390×844 均通过：页面含 1.5.39、无“1.5.38 已发布”、主下载链接指向 `v1.5.39/StartPro-Launcher-1.5.39.zip`、页面含完整包 SHA-256、无 JS 错误（`/tmp/spl1539_site_desktop.png`、`/tmp/spl1539_site_mobile.png`）；Release `v1.5.39` 非 draft/非 prerelease、`published_at` `2026-12-22T00:05:21Z`（本地 08:05:21）、为 GitHub latest，三附件均 uploaded 且大小与本地一致。
- 发布：是，已发布 v1.5.39（https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.39 ）。功能提交 `597b2644fda1edc0a6d6cd91126429f9c44f7d48`（`Release 1.5.39: transactional Modrinth and CurseForge installs`），tag `v1.5.39` 指向该提交；下载站同步提交 `80ece16fa97512c43fb420ab1082aa26a5c6ad24`（`Sync download site to 1.5.39`，包含 `index.html`、`update.json`、`SHA256SUMS.txt`）；两提交均已推送 `origin/main`。三附件：
  - `StartPro-Launcher-1.5.39.zip`（105,464,282 B）SHA-256：`4d546a15686897d3f0a816c457f0b02eb14b7dbd66373536daeca60c0b6d8e11`。
  - `StartPro-Launcher-1.5.39-source.zip`（1,089,489 B）SHA-256：`6262334c020c4756cbf7c9ab9361cc4109b690109640f76d98b756e6c26b9b6b`。
  - `StartPro-Launcher-1.5.39-SHA256SUMS.txt`（197 B）SHA-256：`cb6a99cf6e9f5822515c48e38b33e758a44d2fbe3092d9f68e5fec398fc883e1`。
  - 下载站同步内容：`index.html` 导航/首屏/流程说明/下载卡与 4 处下载链接切到 1.5.39，更新文件名、文案与两项 SHA-256，新增 1.5.39 当前日志卡并把 1.5.38 改为“版本回顾”；`update.json` version 1.5.39、size 105464282、sha `4d546a15...`、url 指向 `v1.5.39` 完整包、publishedAt `2026-12-22`；`SHA256SUMS.txt` 同步新校验文件。
- 遗留/下轮优先：
  - 真实 Electron 桌面运行时在 Linux 云主机不可用，Windows 实机 Modrinth/CurseForge 下载安装与文件占用/重命名行为仍待实机验收；本轮对 Modrinth/CurseForge 单项目的失败回滚为离线夹具与核心函数级验证，未在 Windows 文件锁环境下实测。
  - CurseForge 整合包 `installPack` 在写入部分覆盖文件或后置步骤失败时仍不会回滚已解压内容；CurseForge `installDependencies` 在前置元数据查询失败时仍只记录日志并跳过，不会让已暂存主文件回滚；Modrinth/CurseForge 前置文件每次安装仍重新下载（主文件已支持校验复用），可下轮评估前置缓存复用。
  - 审计候选未改：`core/lanscan.js` 的 `socket.on('error', () => {})` 会吞掉 UDP 端口绑定/组播错误，界面可能误以为正在监听；ZIP64/分卷/特殊 ZIP、NeoForge 实机安装、分段 `.tmp` 跨进程恢复、`msaCancel` 30 分钟 TTL 及 GitHub API/Pages 偶发 TLS 超时/502/503 历史边界同前。
- 本轮结束：2026-12-22 08:12（自 2026-12-22 07:41:38 起实际迭代约 30 分 40 秒以上，满足不少于 30 分钟约束）。

### 1.5.40：联机监听错误可见与 Mod 前置校验修复

- 起始检查：2026-12-22 08:55:24 开始；仓库工作区干净，`origin/main` 与本地一致为 `3d2a400`（1.5.39 日志提交），源码版本 1.5.39，两份迭代日志逐字节一致，无错峰轮改动。确认三个真实问题：
  1. `core/lanscan.js` 中 `socket.on('error', () => {})` 静默吞掉 UDP 绑定错误，`addMembership` 异常也空捕获；`startLanScan` 立即返回成功，界面显示“监听中”却收不到房间。非 root 环境实测绑定端口 1 静默失败；`bind` 完成前调用 `close()` 还可能因关闭未绑定 socket 抛错而泄漏。
  2. `core/curseforge.js` 的 `installDependencies` 捕获前置元数据查询失败后只记录日志并 `continue`，会把缺少必需前置的 Mod 当成功安装，且 1.5.39 引入的事务暂存不会回滚。
  3. CurseForge 前置每次安装都重新下载；Modrinth 必需前置仅用 `fs.existsSync` 判断，本地存在但损坏/被替换的文件会被跳过而不修复。
- 改动：
  1. **局域网监听错误可见**：`core/lanscan.js` 的 `startLanScan(onServer, opts)` 新增 `createSocket`（测试桩）与 `onStatus` 回调，返回 `{ports, ready, status, close}`；`ready` 在全部端口完成绑定/失败判定后 resolve（至少一个成功）或 reject（全部失败/已取消），错误带 `LAN_BIND_FAILED` / `LAN_CLOSED` 标签及 `.status` 快照；快照含 `{ports,boundPorts,active,closed,errors,warnings,error}`。新增并导出 `formatListenError`，把 EACCES / EADDRINUSE / EADDRNOTAVAIL 转为可操作中文提示；组播加入失败作为告警而非静默假装成功；运行中 socket 出错更新状态并通过 `onStatus` 推送；`close()` 在 bind 回调前调用会取消启动，并在迟到回调到达后释放 socket。
  2. **主进程与界面联动**：`main.js` 新增 `logWarn` 与 `lanReadyResult(scanner)`；`lan:start` 等待 `ready`，成功返回 `{ok,ports,boundPorts,errors,warnings}`，全部失败返回 `{ok:false,error}` 并关闭、清空 `lanScanner`；`onStatus` 仅在当前 scanner 仍有效时发送 `lan:status`（`{ok,active,boundPorts,warning,error}`），运行中断时 `active:false`；`lan:stop` 安全关闭。`preload.js` 事件白名单加入 `lan:status`。`renderer/js/pages/multiplayer.js` 启动前清旧提示，失败展示“监听失败”与 `lanError`、成功展示 `errors+warnings`、停止时清理，新增 `.lan-notice` / `.lan-notice.error` 样式；`renderer/js/app.js` 初始化 `lanError/lanWarning` 并监听 `lan:status`，中断时复位监听状态、停清理计时器、清旧房间并弹错误；`renderer/js/pages/settings.js` 在改端口、关闭发现、导入配置时清理旧提示。
  3. **CurseForge 依赖安装**：`core/curseforge.js` 的 `installDependencies` 在必需前置元数据查询失败时抛出“获取前置失败：<modId:fileId>（原因）”，由 `installProject` 事务回滚主文件；`stageDownload` 先用 `localFileMatches` 校验，主文件与前置校验一致均跳过下载，损坏文件重新下载并覆盖。
  4. **Modrinth 前置校验**：`core/modrinth.js` 将必需前置判断由 `!fs.existsSync(dest)` 改为 `!(await localFileMatches(dest, file))`，一致复用、不一致重新下载修复。
  5. **测试与文档**：`scripts/lan-test.js` 13→20 项（可控 fake socket 覆盖 EACCES、默认双端口部分失败、组播失败、运行中出错推送、bind 前停止与迟到回调释放；真实监听测试等待 `ready`）；`scripts/main-launch-test.js` 92→95 项（LAN 桩增加 `ready`、`onStatus` 与失败/告警/状态桩，新增绑定失败释放实例、启动告警透传、运行中 `lan:status` 通知）；`scripts/curseforge-test.js` 20→22 项（元数据 404 夹具验证必需前置失败回滚主文件、前置校验一致复用与损坏重下修复）；`scripts/modrinth-test.js` 9→11 项（主文件/前置校验一致复用、损坏前置重下修复且主文件复用）；`scripts/ui-smoke.js` 56→57 步（联机监听失败/组播告警展示、重启清理旧错误、停止清理）；全部源码版本号/UA/测试样例/文档升至 1.5.40，`README.md` 新增 `## v1.5.40 修复` 并更新联机说明、测试计数与 verify-release 路径，`运行说明.txt` 升 1.5.40 并补局域网错误显示说明；重建 `StartPro-Web.html` 676,509 B；`site-repo/README.md` 与 `source/README.md` 逐字节一致。
- 验证：
  - **语法/格式**：82 个 JS 文件 `node --check` 全部通过（`SYNTAX_FAIL=0`）；`git diff --check` 通过。
  - **离线回归**：27 组脚本在源码目录（`NODE_PATH` 指向外部 `adm-zip`）、1.5.40 发行 asar 解包目录（`env -u NODE_PATH`，从源码复制 `scripts/`）及 1.5.40 源码包解压目录（`NODE_PATH` 指向外部 `adm-zip`）均完整通过（`TOTAL=27 FAIL=0`；`/tmp/spl1540-{source,asar,srcunzip}-summary.txt`）。重点计数：`lan-test 20/20`、`main-launch-test 95/95`、`curseforge-test 22/22`、`modrinth-test 11/11`、`accounts 22/22`、`authlib 4/4`、`config 35/35`、`content 23`、`crash 7/7`、`diagnostics-report 18/18`、`installer 13/13`、`install 7/7`、`java 19/19`、`launch-session 24/24`、`launch-test` 通过、`logger 21/21`、`log-viewer 17/17`、`net 41/41`、`packexport 18/18`、`repair 31`、`saves 6/6`、`servers 25/25`、`starmoon 6/6`、`updater 19/19`、`version 39/39`、`window-state 19/19`、`diagnostics-test` 通过。
  - **界面回归**：57 步 `ui-smoke.js` 在 7 种页面/包环境全部通过且无 JS 异常：源码页面、源码 `StartPro-Web.html`、发行 asar 解包页面、发行目录 `StartPro-Web.html`、源码包解压页面、源码包解压 `StartPro-Web.html`、完整包解压目录 `StartPro-Web.html`（`/tmp/spl1540-ui-{source,sourceweb,asar,releaseweb,srcunzip,srcweb,fullweb}.log`）。
  - **真实网络自检**：源码与发行 asar 解包环境分别执行 `node scripts/selftest.js 1.21.4 --full` 均通过：版本清单、客户端 27.0 MB SHA-1、资源 4041/4041、classpath 71 项 / Java 21、Fabric 0.20.1 合并 classpath 79 项、Modrinth 搜索 39 条首条 Sodium（源码首轮遇到一次瞬时 `fetch failed`，完整重跑 8.3 s 全部通过；asar 21.0 s）、启动参数 `-Dminecraft.launcher.version=1.5.40`、启动链路 OK（`/tmp/spl1540-selftest-{source,source-rerun,asar}.log`）。另用真实 `dgram` 在非 root 环境绑定端口 1，现返回 `READY_REJECTED: 无法监听 UDP 1：端口 1 需要管理员权限或已被系统保留，请改用 1024–65535 的端口`。
  - **发行校验**：`resources/app.asar` 1,707,681 B、91 条目（含 `adm-zip@0.5.18` 23 条目）、全部 35 个 core 模块、版本 1.5.40、SHA-256 `e5bfb8bf18bc61910aa69f961e184c62c33c5abd5a615eea648f323f95c0e8a9`；`StartPro-Web.html` 676,509 B、SHA-256 `99b7f0bc2b12689dc96ae0d7a6ae0bde468dfff071c47033c4e2f9cebce110c4`；完整包 105,468,723 B、SHA-256 `803a015c6b8294d71fe651f49fc8a1f502c4f27853bd8237e6d9714e4e8f8cb6`；源码包 1,097,661 B、107 条目（99 文件 + 8 目录、无 `node_modules`）、SHA-256 `9afa6d71dec279aefddc64f5c9d12ae10830b1b1391a6e5f1d80af59743f2757`；校验文件 197 B、SHA-256 `53facb53e6c65b1eb46fe551affaef7766b61cb0ac54958aa0240c644f1f5759`；两包 `unzip -tq` 无错误；`verify-release.js` 14/14 通过（`/tmp/spl1540-verify-release.log`）；完整包解压 `app.asar`/`StartPro-Web.html` 与发行目录一致。
  - **在线更新链路实测**：发布后用线上默认 `update.json` 运行 `core/updater.js`：`check('', '1.5.39')` 识别 1.5.40（hasUpdate=true、size 105,468,723、SHA-256 `803a015c...`、URL 指向 `v1.5.40` 完整包附件）；`stageUpdate` 用 10.6 s 完成下载、大小/SHA-256 校验与解压，暂存根 `/tmp/spl1540-online-update/staging-1.5.40/StartPro-Launcher-1.5.40` 含 `StartPro Launcher.exe`、`resources/app.asar` 1,707,681 B 与 `StartPro-Web.html` 676,509 B，输出 `ONLINE_UPDATE_CHAIN_OK`（`/tmp/spl1540-online-update.log`）。
  - **线上核对**：Pages latest build 状态 `built`、部署提交 `8f6f727913ed2050f46f1e8debcdf132e7a48238`、updated_at `2026-12-22T01:21:52Z`；带 cache-busting 拉取线上 `index.html` 含“StartPro Launcher · 1.5.40 已发布”“LATEST RELEASE · 1.5.40”“下载 1.5.40”及完整包 SHA-256，`update.json` 与 `SHA256SUMS.txt` 与仓库一致；三附件直链 HEAD 均 302→200，Content-Length 分别 105,468,723 / 1,097,661 / 197；桌面 1440×1100 与移动 390×844 在线页面截图已核对（`/tmp/spl1540-site-desktop.png`、`/tmp/spl1540-site-mobile.png`）；Release `v1.5.40` 非 draft/非 prerelease、为 GitHub latest、published_at `2026-12-22T01:20:43Z`（本地 09:20:43），三附件均 uploaded 且大小与本地一致。
- 发布：是，已发布 v1.5.40（https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.40 ）。功能提交 `213a0484efc545954077248cd4468f1308b093d5`（`Release 1.5.40: surface LAN failures and repair mod dependencies`，包含源码、测试、两份 README 与 `运行说明.txt`），tag `v1.5.40` 指向该提交；下载站同步提交 `8f6f727913ed2050f46f1e8debcdf132e7a48238`（`Sync download site to 1.5.40`，包含 `index.html`、`update.json`、`SHA256SUMS.txt`）；两提交与标签均已推送 `origin/main`。三附件：
  - `StartPro-Launcher-1.5.40.zip`（105,468,723 B）SHA-256：`803a015c6b8294d71fe651f49fc8a1f502c4f27853bd8237e6d9714e4e8f8cb6`。
  - `StartPro-Launcher-1.5.40-source.zip`（1,097,661 B、107 条目、无 `node_modules`）SHA-256：`9afa6d71dec279aefddc64f5c9d12ae10830b1b1391a6e5f1d80af59743f2757`。
  - `StartPro-Launcher-1.5.40-SHA256SUMS.txt`（197 B）SHA-256：`53facb53e6c65b1eb46fe551affaef7766b61cb0ac54958aa0240c644f1f5759`。
  - 下载站同步内容：`index.html` 导航/首屏/流程说明/下载卡与 4 处下载链接切到 1.5.40，更新文件名、文案与两项 SHA-256，新增 1.5.40 当前日志卡并把 1.5.39 改为“版本回顾”；`update.json` version 1.5.40、size 105468723、sha `803a015c...`、url 指向 `v1.5.40` 完整包、publishedAt `2026-12-22`；`SHA256SUMS.txt` 同步新校验文件。
- 遗留/下轮优先：
  - 真实 Electron 桌面运行时与真实多网卡局域网广播仍待 Windows/局域网多机实机验收；本轮用 fake socket 覆盖绑定/组播/中断状态，且仅在 Linux 非 root 环境实测端口 1 拒绝提示。
  - CurseForge 整合包基础加载器安装失败时可能留下已安装的加载器底座（整合包自身 vdir 已有 catch 清理）；Quilt 兼容策略、ZIP64/分卷/特殊 ZIP、NeoForge 实机安装、分段 `.tmp` 跨进程恢复、`msaCancel` 30 分钟 TTL 与 GitHub API/Pages 偶发 TLS 超时/502/503 历史边界同前。
- 本轮结束：2026-12-22 09:26（自 2026-12-22 08:55:24 起实际迭代约 30 分 36 秒，满足不少于 30 分钟约束）。

### 1.5.41：修复 Modrinth 整合包版本/加载器筛选与覆盖优先级

- 起始检查：2026-12-22 09:55:12 开始；仓库工作区干净，本地与 `origin/main` 均为 `849d00b`（1.5.40 日志提交），源码版本 1.5.40，两份迭代日志逐字节一致，无错峰轮改动；`git fetch` 首轮遇到一次 TLS 超时，本地记录与已知远端提交一致。上轮 1.5.40 已完整发布并同步日志。
- 确认的问题与复现：
  1. `core/modrinth.js` 的 `installPackProject` 直接对项目全部版本取 `preferredVersion(versions)`，不接收当前游戏版本/加载器；下载页 Modrinth 整合包热门和搜索也没有传 `gameVersion` / `loader`。离线复现中当前版本为 1.21.4 Fabric 时仍下载 1.20.1 Forge 的 `WrongPack.mrpack`；真实 Modrinth API 中 Fabulously Optimized 最新正式版为 26.3 系，旧逻辑不会为 1.21.4 Fabric 选出兼容的 8.2.0。
  2. `installModpack` 读取 `overrides/` 与 `client-overrides/` 后按 ZIP 条目顺序直接写入；同名文件若 `client-overrides` 先出现、`overrides` 后出现，基础覆盖会反向盖掉客户端专用覆盖。离线复现 `config/test.txt` 最终为 `base` 而不是 `client`。
  3. index 的 `files[].path` 没有像 overrides 一样保护版本元数据，整合包可把文件写到 `<整合包名>.json` / `<整合包名>.jar` / `.pcl2_install.json`；且 overrides 只在写入循环中逐个校验，可能导致部分文件已写入后才失败。
- 改动：
  1. **整合包兼容选择**：`core/modrinth.js` 新增并导出 `pickPackVersion(versions, { gameVersion, loader })`，有筛选条件时按 `versionFits` 过滤，优先正式版；没有兼容文件时抛出“没有找到兼容 X / loader 的 Modrinth 整合包文件”，不再退回任意最新版。`installPackProject` 接收 `gameVersion` / `loader` 并使用该函数。
  2. **下载页联动**：`renderer/js/pages/download.js` 的 Modrinth 整合包热门、关键词搜索与安装请求均携带当前 `gameVersionOfCurrent(state)` 与 `loaderOfCurrent(state)`，与 Mod/CurseForge 的筛选链路一致。
  3. **覆盖优先级**：新增 `selectOverrides(entries)`，分两轮先合并 `overrides/` 再合并 `client-overrides/`，同名路径始终由客户端专用覆盖获胜，且结果不受 ZIP 条目顺序影响；路径先做 `path.posix.normalize`，基础独有文件保留。
  4. **路径与元数据保护**：新增 `packTarget(base, rel, packVersionId)` 统一做 `safeJoin` 越界校验与 `<packVersionId>.json/.jar`、`.pcl2_install.json` 保护（大小写不敏感）；index 文件下载列表与覆盖文件都在写入前统一校验并生成目标路径，非法路径在并发下载前拦截，失败后由既有 `catch` 清理整包版本目录，不下载任何内容。
  5. **测试与文档**：`scripts/modrinth-test.js` 11→15 项（`pickPackVersion` 选择兼容正式版并跳过更新的不兼容版/alpha；无兼容整合包明确失败且不请求不兼容包；`client-overrides` 条目逆序仍优先且基础独有覆盖保留；index 不能覆盖版本 JSON/JAR/.pcl2_install.json、失败清理版本目录且不下载）；`scripts/ui-smoke.js` 57→58 步（Modrinth 整合包热门、搜索、安装参数均携带当前版本/加载器，安装失败按钮恢复）。源码版本号与 UA 升至 1.5.41（涉及 `core/accounts.js`、`core/curseforge.js`、`core/diagnostics.js`、`core/modrinth.js`、`core/net.js`、`main.js`、`package.json`、`package-lock.json`、`renderer/index.html`、`renderer/js/api.js` 及诊断/日志测试样例）；`source/README.md` 新增 `## v1.5.41 修复` 并更新整合包说明、测试计数与 verify-release 路径；`site-repo/README.md` 与 `source/README.md` 逐字节一致；`运行说明.txt` 升 1.5.41；重建 `StartPro-Web.html` 为 676,915 B。
- 验证（全部在发布前完成）：
  - **语法/格式**：82 个 JS 文件 `node --check` 全部通过（`JS_CHECKED=82 FAIL=0`）；`git diff --check` 通过。
  - **离线回归**：27 组离线回归在源码（`NODE_PATH` 指向外部 `adm-zip`）、发行 asar 解包（`env -u NODE_PATH`）与源码包解压（`NODE_PATH` 指向外部 `adm-zip`）三环境全部通过（均 `TOTAL=27 FAIL=0`）。重点计数：Modrinth 15/15、main-launch 95/95、CurseForge 22/22、lan 20/20、accounts 22/22、config 35/35、net 41/41、updater 19/19、window-state 19/19、logger 21/21、log-viewer 17/17、version 39/39、servers 25/25、repair 31、content 23、launch-session 24/24、java 19/19、diagnostics-report 18/18、installer 13/13、install 7/7、saves 6/6、starmoon 6/6、crash 7/7、authlib 4/4、packexport 18/18、launch 通过、diagnostics 通过。
  - **界面回归**：58 步 `ui-smoke.js` 在 7 种页面/包环境全部通过且无 JS 异常：源码 `renderer/index.html`、源码 `StartPro-Web.html`、发行 asar 解包页面、发行目录 `StartPro-Web.html`、源码包解压页面、源码包解压 `StartPro-Web.html`、完整包解压目录 `StartPro-Web.html`；每个环境输出 58 步均通过。
  - **真实 Modrinth 抽查**：真实 API 搜索 `project_type:modpack` + `versions:1.21.4` + `categories:fabric` 返回 1834 条，前三条为 Fabulously Optimized / Vanilla Perfected / OptiFabric；Fabulously Optimized 版本列表中实际最新为 `16.1.0-alpha.2`（26.4.1 Fabric），`pickPackVersion` 为 1.21.4 Fabric 选出 `37TmHvhB 8.2.0 1.21.4 fabric`；查询 1.7.10 Forge 返回“没有找到兼容 1.7.10 / forge 的 Modrinth 整合包文件”。
  - **真实网络自检**：源码与发行 asar 解包环境分别执行 `node scripts/selftest.js 1.21.4 --full` 均通过：客户端 27.0 MB SHA-1 一致、资源 4041/4041、classpath 71 项 / Java 21、Fabric 0.20.1 合并 classpath 79 项、Modrinth 搜索 39 条首条 Sodium、启动参数 `-Dminecraft.launcher.version=1.5.41`、启动链路 OK。源码首轮 66.9 s 出现 1/4041 资源瞬时失败（退出码 0），重跑 27.8 s 资源 4041/4041 通过；asar 环境 8.4 s 通过。
  - **发行校验**：`resources/app.asar` 1,710,092 B、91 条目（含 `adm-zip@0.5.18` 23 条目、全部 35 个 core 模块）、版本 1.5.41、SHA-256 `f259aa7ae661f6c83c5083dd71367968cb39e431eb5845549e9dbfe9a2df8bd9`；`StartPro-Web.html` 676,915 B、SHA-256 `b7c9bd79ce04a34094b362ad100337cbd9d4b45ffdb07c0035a0c91bcedd0c20`；`verify-release.js` 14/14 通过（发行目录 1.5.41 与完整包解压副本均通过）；两包 `unzip -tq` 无错误。
  - **在线更新链路实测**：发布后用线上默认 `update.json` 运行 `core/updater.js`：`check('', '1.5.40')` 识别 1.5.41（hasUpdate=true、size 105,469,870、SHA-256 `559ef67883aa...`、URL 指向 `v1.5.41` 完整包）；`stageUpdate` 用时 7.9 s 下载、校验并解压成功，暂存目录含 `StartPro Launcher.exe`、`resources/app.asar`（1,710,092 B）、`start.bat` 与 `StartPro-Web.html`（676,915 B），输出 `ONLINE_UPDATE_CHAIN_OK`。
  - **线上核对**：Pages latest build 状态 `built`、部署提交 `408765011c0484a4d2d06a3fcd7b323774ade872`、updated_at `2026-12-22T02:24:56Z`；带 cache-busting 拉取线上 `index.html` 含“StartPro Launcher · 1.5.41 已发布”“LATEST RELEASE · 1.5.41”“下载 1.5.41”和完整包 SHA-256；线上 `update.json` 返回 1.5.41（105,469,870 B / `559ef678...`）；线上 `SHA256SUMS.txt` 两项哈希与本地一致；三个 Release 附件直链 HEAD 均 302→200，Content-Length 分别 105,469,870 / 1,100,819 / 197。
- 发布：是，已发布 v1.5.41（https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.41 ）。功能提交 `e26d461e61fe869a8650685c56d7eb4d5a90c400`（`Release 1.5.41: filter Modrinth packs and fix override precedence`），tag `v1.5.41`（tag 对象 `fa342985f56a89a507d7775a4c7b10bb9abc9d15`）指向该提交；下载站同步提交 `408765011c0484a4d2d06a3fcd7b323774ade872`（`Sync download site to 1.5.41`）；日志提交随后推送，三者均在 `origin/main`。GitHub Release `v1.5.41` 非 draft、非 prerelease、为 GitHub latest，published_at `2026-12-22T02:23:47Z`（北京时间 10:23:47），三个附件均 uploaded 且大小/摘要与本地一致。
  - `StartPro-Launcher-1.5.41.zip`（105,469,870 B）SHA-256：`559ef67883aae910e1113e2093908063dce8727b502ea20a1d57164fc908f074`。
  - `StartPro-Launcher-1.5.41-source.zip`（1,100,819 B、107 条目、无 `node_modules`）SHA-256：`ea460b0cd2b4d2512a01a83c3a5ed573cbb3c6b5edeeb6425c33bf9f0606b7df`。
  - `StartPro-Launcher-1.5.41-SHA256SUMS.txt`（197 B）SHA-256：`1a65ff2f492028e37cdeca95472d10dbbb58a26349d5fbaffb28676b5f3064e5`。
  - 下载站同步内容：`index.html` 导航/首屏/流程说明/下载卡及 4 处下载链接全部切到 1.5.41，更新文件名/日期文案与两项 SHA-256，新增 1.5.41 当前日志卡并把 1.5.40 改为“版本回顾”；`update.json` 更新为 version `1.5.41`、size `105469870`、sha `559ef678...`、url 指向 `v1.5.41` 完整包、publishedAt `2026-12-22`；`SHA256SUMS.txt` 复制新校验文件。
- 遗留/下轮优先：
  - Windows 实机 Electron 行为与真实下载安装仍待验收；本轮真实网络验证只覆盖 Modrinth API 筛选/版本选择与 1.21.4 安装启动链路，未在桌面版 Electron 中实际点击安装整合包。
  - Modrinth/CurseForge 整合包安装失败时可能留下此前已安装的基础游戏/加载器底座（整合包自身 vdir 已在 `catch` 中清理）；Quilt 兼容策略、ZIP64/分卷/特殊 ZIP、NeoForge 实机安装、分段 `.tmp` 跨进程恢复、`msaCancel` 30 分钟 TTL 清理仍为后续候选。
  - 下载站移动端 390px 布局此前只是截图观察，未做布局修改（下载站网页不在迭代优化范围内）。
- 本轮结束：2026-12-22 10:27（自 2026-12-22 09:55:12 起实际迭代约 31 分 48 秒，满足不少于 30 分钟约束）。

### 1.5.42：整合包预检、CurseForge 覆盖路径保护与失败底座清理

- 起始检查：2026-12-22 11:05:01 开始；仓库工作区干净，`origin/main` 与本地一致为 `05652db`（1.5.41 日志提交），源码版本 1.5.41，两份迭代日志逐字节一致，无错峰轮改动。上轮 1.5.41 已完整发布并同步。
- 确认的问题与复现：
  1. **CurseForge 整合包覆盖路径可绕过版本元数据保护**：旧实现只用未规范化的 `rel === '<整合包名>.json'` 直接比较覆盖路径；原始 ZIP 条目 `overrides/sub/../Meta Pack.json` 经 `safeJoin` 规范化后落到版本目录根的 `Meta Pack.json`，覆盖了 `inheritsFrom`，安装仍返回成功。离线复现中安装成功但 `Meta Pack.json` 变成 `{"hacked":true}`，版本无法正常继承/启动；Windows 上大小写不同（如 `META PACK.JSON`）同样可绕过。
  2. **非法整合包先安装基础版本/加载器，再在写入阶段失败**：Modrinth `installModpack` 在检查 index 文件下载地址、目录冲突之前就调用 `installVersion`；离线夹具复现缺少下载地址的非法整合包已下载安装 1.21.4 基础版本后才报错。CurseForge `installPack` 同样在解析 Mod 元数据、预检覆盖路径之前就安装原版/加载器；同名整合包冲突也在底座安装后才检查。
  3. **整合包失败留下本轮新建的基础版本/加载器目录**：Modrinth/CurseForge 失败时只删除整合包自身 vdir，基础版本与加载器目录残留，版本列表出现未要求的半成品底座；Modrinth/CurseForge 打包整合包下载失败即可复现。
- 改动：
  1. **共享整合包路径工具**：新增 `core/packutil.js`，统一导出 `safeJoin`、`normalizePackPath`、`packTarget`、`snapshotVersionIds`、`cleanupNewVersionDirs`。`normalizePackPath` 先统一反斜杠、用 `path.posix.normalize` 折叠 `.`/`..`，拒绝空路径、越界、绝对路径；`packTarget` 再对 `<整合包名>.json`、`<整合包名>.jar`、`.pcl2_install.json` 做大小写不敏感保护。Modrinth 与 CurseForge 改用同一套实现，移除各自重复的 `safeJoin`/`packTarget`。
  2. **CurseForge 整合包加固**：`installPack` 覆盖条目先统一反斜杠再匹配 `manifest.overrides` 前缀，逐个经 `packTarget` 预检后保存目标路径；清单中全部 Mod 文件在安装底座前通过 `getFile` 预解析元数据（无效项目/文件提前失败）；同名整合包冲突、非法覆盖路径均在安装原版/加载器前拒绝；写入阶段只使用预检过的目标路径。
  3. **Modrinth 整合包预检**：`installModpack` 在安装基础版本/加载器前按各加载器自动命名规则推算父版本 id，提前完成同名整合包冲突检查、index `files[]` 路径/下载地址校验（经 `packTarget` 保护元数据）与 `overrides`/`client-overrides` 全部目标路径校验；非法整合包不再下载安装底座。
  4. **失败清理本轮新建版本**：两个平台在进入安装流程前用 `snapshotVersionIds(gameDir)` 记录已存在版本目录；失败时删除未完成整合包目录，并调用 `cleanupNewVersionDirs` 只清理本轮新出现的版本目录，安装前已存在的基础版本/加载器与共享 `libraries`/`assets` 缓存保留不动。
  5. **测试与文档**：`scripts/modrinth-test.js` 15→19 项（缺少下载地址的 index 在安装底座前失败且不请求版本清单/客户端、同名整合包冲突提前拒绝、下载失败清理本轮新建基础版本、下载失败保留预先存在基础版本并清理整合包目录）；`scripts/curseforge-test.js` 22→29 项（`../` 与大小写变体覆盖路径均不能改写元数据、非法覆盖路径提前失败不装底座、无效 Mod 元数据提前失败不装底座、同名冲突提前拒绝、下载失败清理新建底座、下载失败保留已有底座、正常整合包写入继承/Mod/规范化覆盖文件）；源码版本号与 UA 升至 1.5.42（涉及 `core/accounts.js`、`core/curseforge.js`、`core/diagnostics.js`、`core/modrinth.js`、`core/net.js`、`main.js`、`package.json`、`package-lock.json`、`renderer/index.html`、`renderer/js/api.js` 及诊断/日志测试样例）；`source/README.md` 新增 `## v1.5.42 修复`，更新整合包说明、测试计数与 verify-release 路径；`site-repo/README.md` 与 `source/README.md` 逐字节一致；`运行说明.txt` 升 1.5.42；重建 `StartPro-Web.html` 为 676,915 B（内容随版本号更新，SHA-256 变化）。
- 验证（全部在发布前完成）：
  - **语法/格式**：83 个 JS 文件 `node --check` 全部通过（`JS_CHECKED=83 FAIL=0`）；`git diff --check` 通过。
  - **离线回归**：27 组离线回归在源码（`NODE_PATH` 指向外部 `adm-zip`）、发行 asar 解包（`env -u NODE_PATH`）与源码包解压（`NODE_PATH` 指向外部 `adm-zip`）三环境全部通过（均 `TOTAL=27 FAIL=0`，`/tmp/spl1542-{source,asar,srcunzip}-summary.txt`）。重点计数：Modrinth 19/19、CurseForge 29/29、main-launch 95/95、lan 20/20、accounts 22/22、config 35/35、net 41/41、updater 19/19、window-state 19/19、logger 21/21、log-viewer 17/17、version 39/39、servers 25/25、repair 31、content 23、launch-session 24/24、java 19/19、diagnostics-report 18/18、installer 13/13、install 7/7、saves 6/6、starmoon 6/6、crash 7/7、authlib 4/4、packexport 18/18、launch 与 diagnostics 通过。
  - **界面回归**：58 步 `ui-smoke.js` 在 7 种页面/包环境全部通过且无 JS 异常：源码 `renderer/index.html`、源码 `StartPro-Web.html`、发行 asar 解包页面、发行目录 `StartPro-Web.html`、源码包解压页面、源码包解压 `StartPro-Web.html`、完整包解压目录 `StartPro-Web.html`（`/tmp/spl1542-ui-{source,sourceweb,asar,releaseweb,srcunzip,srcweb,fullweb}.log`）。
  - **真实网络自检**：源码与发行 asar 解包环境分别执行 `node scripts/selftest.js 1.21.4 --full` 均通过：客户端 27.0 MB SHA-1 一致、资源 4041/4041、classpath 71 项 / Java 21、Fabric 0.20.1 合并 classpath 79 项、Modrinth 搜索 39 条首条 Sodium、启动参数 `-Dminecraft.launcher.version=1.5.42`、启动链路 OK（源码 28.9 s、asar 17.5 s；`/tmp/spl1542-selftest-{source,asar}.log`）。
  - **发行校验**：`resources/app.asar` 1,714,690 B、92 条目（含 `adm-zip@0.5.18` 23 条目、全部 36 个 core 模块含新增 `packutil.js`）、版本 1.5.42、SHA-256 `de60c2997f609c0745d617d0b3f2fbf80a50283f08f6d8821c315f797db80b46`；`StartPro-Web.html` 676,915 B、SHA-256 `8a7b6a6c7d788f0ca7d418fe2a6dfc4c196852da953567b8f0bea54b31663a27`；完整包 105,472,411 B、SHA-256 `face7ddf1336bd81be965141dc6a4afda16667dc8725b36749b0042f6e8493b1`；源码包 1,106,725 B、108 条目（无 `node_modules`）、SHA-256 `0349a0fea5580619c626036856c7e8e3aad5268f2a9ec265b5a52eae7e0f0bb6`；校验文件 197 B、SHA-256 `1c523de76e1727fe70fc9bcef646adae75c45d47ca06a9f5c5f3e291072b7a85`；两包 `unzip -tq` 无错误；`verify-release.js` 14/14 通过（发行目录与完整包解压副本均通过：`/tmp/spl1542-verify-release.log`、`/tmp/spl1542-verify-release-full.log`）。
  - **在线更新链路实测**：发布后用线上默认 `update.json` 运行 `core/updater.js`：`check('', '1.5.41')` 识别 1.5.42（hasUpdate=true、size 105,472,411、SHA-256 `face7ddf...`、URL 指向 `v1.5.42` 完整包）；`stageUpdate` 用时 8.3 s 完成下载、SHA-256/size 校验并解压成功，暂存目录含 `StartPro Launcher.exe`、`resources/app.asar`（1,714,690 B）、`start.bat` 与 `StartPro-Web.html`（676,915 B），输出 `ONLINE_UPDATE_CHAIN_OK`（`/tmp/spl1542-online-update.log`）。
  - **线上核对**：Pages latest build 状态 `built`、部署提交 `480f6914af12026fb43d47390da0962300e04661`、updated_at `2026-12-22T03:31:17Z`；带 cache-busting 拉取线上 `index.html` 与 `SHA256SUMS.txt` 均与仓库逐字节一致；线上 `update.json` 返回 1.5.42（105,472,411 B / `face7ddf...`）；三个 Release 附件直链 HEAD 均 302→200，Content-Length 分别 105,472,411 / 1,106,725 / 197；Release `v1.5.42` 非 draft、非 prerelease、为 GitHub latest，published_at `2026-12-22T03:30:05Z`（北京时间 11:30:05），三附件均 uploaded 且大小与本地一致。
- 发布：是，已发布 v1.5.42（https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.42 ）。功能提交 `e4b40cc7382d14ab3d8c8616f6b6dbe1d2095fbb`（`Release 1.5.42: preflight and roll back pack installs`），tag `v1.5.42`（tag 对象 `26d9a5de5dc5516b2983f93e95efb7d3f5b9c001`）指向该提交；下载站同步提交 `480f6914af12026fb43d47390da0962300e04661`（`Sync download site to 1.5.42`）；日志提交随后推送，均在 `origin/main`（下载站同步包含 `index.html`、`update.json`、`SHA256SUMS.txt`）。
  - `StartPro-Launcher-1.5.42.zip`（105,472,411 B）SHA-256：`face7ddf1336bd81be965141dc6a4afda16667dc8725b36749b0042f6e8493b1`。
  - `StartPro-Launcher-1.5.42-source.zip`（1,106,725 B、108 条目、无 `node_modules`）SHA-256：`0349a0fea5580619c626036856c7e8e3aad5268f2a9ec265b5a52eae7e0f0bb6`。
  - `StartPro-Launcher-1.5.42-SHA256SUMS.txt`（197 B）SHA-256：`1c523de76e1727fe70fc9bcef646adae75c45d47ca06a9f5c5f3e291072b7a85`。
  - 下载站同步内容：`index.html` 导航/首屏/流程说明/下载卡及 4 处下载链接切到 1.5.42，更新文件名/日期文案与两项 SHA-256，新增 1.5.42 当前日志卡并把 1.5.41 改为“版本回顾”；`update.json` version 1.5.42、size 105472411、sha `face7ddf...`、url 指向 `v1.5.42` 完整包、publishedAt `2026-12-22`；`SHA256SUMS.txt` 同步新校验文件。
- 遗留/下轮优先：
  - Windows 实机 Electron 行为与真实点击下载安装整合包仍待验收；本轮整合包路径/预检/回滚为离线 ZIP 与 fetch 桩验证，未在 Windows 文件锁环境实测。
  - 整合包失败时共享 `libraries`/`assets` 缓存保留是有意设计（可复用且避免误删其他版本共用数据）；若未来需要一并回收新增共享缓存，应单独评估引用计数。
  - Quilt 兼容策略、ZIP64/分卷/特殊 ZIP、NeoForge 实机安装、分段 `.tmp` 跨进程恢复、`msaCancel` 30 分钟 TTL 清理仍为后续候选；下载站移动端布局不在本轮优化范围。
- 本轮结束：2026-12-22 11:35（自 2026-12-22 11:05:01 起实际迭代约 30 分 40 秒，满足不少于 30 分钟约束）。

### 1.5.43：加载器安装预检与失败回滚、Quilt 自定义名称识别

- 起始检查：2026-12-22 12:00:18 开始；仓库工作区干净，`HEAD=origin/main=7aca67b`（1.5.42 日志提交），源码版本 1.5.42，两份迭代日志逐字节一致，无错峰轮改动；上轮 1.5.42 已完整发布并同步。
- 确认的问题与复现（均先写离线桩复现脚本复现旧行为，再修复并复跑）：
  1. **加载器名称冲突在安装底座之后才报错**：Fabric / Quilt / Forge / NeoForge 四类加载器安装都先安装基础原版（Forge/NeoForge 还会先写 `launcher_profiles.json`）再校验自定义名称冲突；离线复现冲突报错时新基础版本已经写入 `versions`：Fabric/Quilt 旧输出 `calls:["1.21.4"]`、`baseInstalled:true`；Forge/NeoForge 旧输出 `baseInstalled:true`。自动命名已存在时应保持原有复用行为。
  2. **配置/下载/安装器失败后残留本轮新建底座**：Fabric/Quilt 在 profile 配置请求失败后基础版本已装好，失败后残留（旧复现 `baseRemained:true`、`baseInstalled:true`）；依赖库失败、Forge/NeoForge 安装器下载失败或 `--installClient` 失败也留下新基础版本，安装器失败时还残留安装器生成的半成品版本目录。
  3. **Quilt 自定义名称未被识别**：`detectLoader` 此前只对目录名/版本 id 匹配 `quilt` 关键词，而安装器写入的是 `type:'quilt'` 与 Quilt `mainClass`；自定义名称（如 `My Sky Pack` / `星空测试包`）安装成功后 `listLocalVersions` 的 `loader` 为空。
- 改动：
  1. **Fabric 安装预检与回滚**（`core/fabric.js`）：引入 `packutil` 的 `snapshotVersionIds` / `cleanupNewVersionDirs`；先检查 `installBase=false` 且原版缺失时立即报错，再计算自动名/规范化的自定义名、拒绝与原版同名、拒绝自定义名与已有版本冲突（自动名已存在标记复用）；仅非复用路径在安装原版前请求 Fabric profile 并校验 `mainClass`（进度“检查 Fabric 安装配置”）；安装原版前对版本目录做快照，依赖库/JSON/元数据写入失败时，若目标目录原本已有则只删除本轮写出的文件，并调用 `cleanupNewVersionDirs` 清理本轮新建的基础版本与加载器目录，保留已有版本与共享 `libraries`/缓存。
  2. **Quilt 安装预检与回滚**（`core/quilt.js`）：同 Fabric 引入快照清理与 `installBase=false` 原版预检；先做名称冲突/复用判断，再在安装原版前请求 Quilt profile 并校验 `mainClass`（进度“检查 Quilt 安装配置”），正常与异常路径清理逻辑与 Fabric 对齐；仍写入 `type:'quilt'` 版本 JSON 与 source `quilt` 元数据，失败时清理本轮新建的基础版本/加载器目录。
  3. **Forge / NeoForge 预检与半成品清理**（`core/forge.js`）：`installForge` 与 `installNeoForge` 都将自动名/目标名校验、拒绝原版同名、自定义名称冲突与自动名复用判断移到 `ensureBase`/`ensureLauncherProfiles`/下载之前（自动名已存在仍保留 `reused:true`，且按 `installBase` 需要先确保原版）；在底座安装前做版本目录快照，用 `try/catch` 包住底座安装、launcher_profiles 写入、安装器下载、`runInstaller`、生成目录探测与 `renameInstalled`，失败时调用 `cleanupNewVersionDirs` 清理本轮新建基础版本及安装器生成的半成品版本，保留安装前已有版本。
  4. **加载器类型识别**（`core/version.js`）：`detectLoader` 改为先检查显式 JSON `type` + `mainClass`（优先级 Quilt → Fabric → NeoForge → Forge → OptiFine），再回退到目录名 `id` + `json.id` 关键词（同优先级）；修复自定义名称 Quilt 识别，同时保持自定义名 Fabric/NeoForge/Forge 与原版不误判。
  5. **测试与文档**：新增 `scripts/loader-test.js`（26 项，离线桩覆写 `core/net.js` / `core/install.js` 并用 `Module._load` 拦截 `child_process` 提供假 `spawn`，不联网、不真跑 Java）：Fabric 8 项（自定义名冲突不请求配置/不装底座、配置失败无底座、缺 mainClass 拒绝、依赖失败清理新底座、依赖失败保留已有底座、正常安装 JSON/继承/元数据/loader、自动名复用不请求配置、`installBase=false` 缺原版提前报错）；Quilt 7 项 + 综合识别 1 项（冲突/配置失败/依赖失败回滚、保留已有底座、正常安装、自定义名通过 type 与无 type 时通过主类识别；综合识别覆盖自定义名 Fabric/NeoForge/Forge/原版互不误判）；Forge 6 项（自定义名冲突不写 launcher_profiles 不下载、下载失败清理新底座、保留已有底座、推荐路径正常安装重命名并带元数据、安装器退出码 1 清理新底座和半成品、自动名复用不重复下载）；NeoForge 4 项（自定义名冲突提前拒绝且不请求列表、下载失败清理新底座、保留已有底座、优先使用 BMAPI 列表 installerPath 正常安装并重命名/写元数据）。`package.json` 增加 `test:loader`；全部源码版本号/UA/测试样例/文档升至 1.5.43，更新两份 README（同步逐字节一致）、`运行说明.txt`，`README.md` 新增 `## v1.5.43 修复` 与功能/测试说明，`StartPro-Web.html` 重建为 676,915 B（SHA-256 随版本号更新）。
- 验证（全部在发布前完成）：
  - **语法/格式**：84 个 JS 文件 `node --check` 全部通过（`JS_CHECKED=84 FAIL=0`）；`git diff --check` 通过。
  - **离线回归**：28 组离线回归在源码（`NODE_PATH` 指向外部 `adm-zip`）、1.5.43 发行 asar 解包（`env -u NODE_PATH`，从源码复制 `scripts/`）与 1.5.43 源码包解压（`NODE_PATH` 指向外部 `adm-zip`）三环境全部通过（均 `TOTAL=28 FAIL=0`；`/tmp/spl1543-tests/*.log`、`/tmp/spl1543-tests-{asar,srcunzip}/*.log`）。重点计数：加载器 `loader-test 26/26`、Modrinth 19/19、CurseForge 29/29、main-launch 95/95、lan 20/20、accounts 22/22、config 35/35、net 41/41、updater 19/19、window-state 19/19、logger 21/21、log-viewer 17/17、version 39/39、servers 25/25、repair 31、content 23、launch-session 24/24、java 19/19、diagnostics-report 18/18、installer 13/13、install 7/7、saves 6/6、starmoon 6/6、crash 7/7、authlib 4/4、packexport 18/18、launch 与 diagnostics 通过。
  - **界面回归**：58 步 `ui-smoke.js` 在 7 种页面/包环境全部通过且无 JS 异常：源码 `renderer/index.html`、源码 `StartPro-Web.html`、发行 asar 解包页面、发行目录 `StartPro-Web.html`、源码包解压页面、源码包解压 `StartPro-Web.html`、完整包解压目录 `StartPro-Web.html`（`/tmp/spl1543-ui-smoke.log`、`/tmp/spl1543-ui-smoke-web.log`、`/tmp/spl1543-ui-{asar,releaseweb,srcunzip,srcweb,fullweb}.log`，各 58 步）。
  - **真实网络自检**：源码环境执行 `node scripts/selftest.js 1.21.4 --full` 通过（45.8 s）：版本清单 936 个版本最新 26.4.1、客户端 27.0 MB SHA-1 一致、资源 4041/4041、classpath 71 项 / Java 21、参数 `-Dminecraft.launcher.version=1.5.43`、Fabric 0.20.1 合并 classpath 79 项、Modrinth 搜索 39 条首条 Sodium、启动链路 OK（`/tmp/spl1543-selftest.log`）。另用真实 Quilt Meta 网络安装：读取 1.21.4 的 313 个加载器并选稳定版 `0.24.0`，在已有 1.21.4 原版的目录中以自定义名称 `星空测试包` 安装成功，`listLocalVersions` 返回 `{id:"星空测试包",loader:"Quilt"}`（`/tmp/spl1543-quilt-real.log`）。
  - **发行校验**：`resources/app.asar` 1,718,397 B、92 条目（含 `adm-zip@0.5.18` 23 条目、全部 36 个 core 模块）、版本 1.5.43、SHA-256 `67289db4c067c9e5b13fa37035137d15caadd62152a2a6f6ccd264ee954355d1`；`StartPro-Web.html` 676,915 B、SHA-256 `e12eb0848360ae7a5f12830690b31a8e91b8bd97a3b6f7ec3ec8d4b928b148ea`；完整包 105,474,051 B、SHA-256 `b2373f70c298cdf418dcaa6b8db19eddacfe378d0fa1e24097b7ef09f55a80a7`；源码包 1,113,709 B、109 条目（101 文件 + 8 目录、无 `node_modules`）、SHA-256 `926832d3f24187cae961b5e92fb07c46719114ed1e7dd66592fecded6777e61e`；校验文件 197 B、SHA-256 `cf79e41fb2ec1869cf6c8d246bba4cb9b0299b16947a89c1ed65cd2daf3d42fa`；两包 `unzip -tq` 无错误；`verify-release.js` 在发行目录与完整包解压副本均 14/14 通过（`/tmp/spl1543-verify-release.log` 及解压副本复核）。
  - **在线更新链路实测**：发布后用线上默认 `update.json` 运行 `core/updater.js`：`check('', '1.5.42')` 识别 1.5.43（hasUpdate=true、size 105,474,051、SHA-256 `b2373f70...`、URL 指向 `v1.5.43` 完整包）；`stageUpdate` 用时 6.4 s 完成下载、SHA-256/size 校验与解压成功，暂存根 `/tmp/spl1543-online-update/staging-1.5.43/StartPro-Launcher-1.5.43` 含 `StartPro Launcher.exe`、`resources/app.asar`（1,718,397 B）与 `StartPro-Web.html`（676,915 B），输出 `ONLINE_UPDATE_CHAIN_OK`（`/tmp/spl1543-online-update.log`）。
  - **线上核对**：Pages latest build 状态 `built`、部署提交 `a1012542cc689b5974948c83cfda9593eff6926e`、updated_at `2026-12-22T04:17:08Z`；带 cache-busting 拉取线上 `index.html` 352,281 B（SHA-256 `9d1ee4e76d4084c784a7b4b3b76f769f8992861b81e77c5597dcfd1aa9741c27`）、`update.json` 736 B（SHA-256 `f7f1103621f2ee42d891e66af6b74007216d482ebd23dba36d656e6bb9754b2e`）、`SHA256SUMS.txt` 197 B（`cf79e41f...`）与仓库逐字节一致；拉取过程中一次瞬时 503，重试复核三者均 HTTP 200。线上 `update.json` 返回 1.5.43（105,474,051 B / `b2373f70...`）；三个 Release 附件直链 HEAD 均 200，Content-Length 分别 105,474,051 / 1,113,709 / 197；从 Release 回下载三附件与本地逐字节一致且 `sha256sum -c` 两项 OK；Release `v1.5.43` 非 draft、非 prerelease，`published_at` `2026-12-22T04:16:24Z`（北京时间 12:16:24），为 GitHub latest，三附件均 uploaded 且大小与本地一致。
- 发布：是，已发布 v1.5.43（https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.43 ）。功能提交 `b14eb40cb3fd6af3bbb510bf58b4428f9603fd45`（`Release 1.5.43: preflight and roll back loader installs`，包含源码、测试、两份 README 与 `运行说明.txt`），附注标签 `v1.5.43`（tag 对象 `e469ec95ca91b808b6330117963fb69ca65e8108`）指向该提交；下载站同步提交 `a1012542cc689b5974948c83cfda9593eff6926e`（`Sync download site to 1.5.43`，包含 `index.html`、`update.json`、`SHA256SUMS.txt`）；两提交与标签均已推送 `origin/main`，日志提交随后推送。
  - `StartPro-Launcher-1.5.43.zip`（105,474,051 B）SHA-256：`b2373f70c298cdf418dcaa6b8db19eddacfe378d0fa1e24097b7ef09f55a80a7`。
  - `StartPro-Launcher-1.5.43-source.zip`（1,113,709 B、109 条目、无 `node_modules`）SHA-256：`926832d3f24187cae961b5e92fb07c46719114ed1e7dd66592fecded6777e61e`。
  - `StartPro-Launcher-1.5.43-SHA256SUMS.txt`（197 B）SHA-256：`cf79e41fb2ec1869cf6c8d246bba4cb9b0299b16947a89c1ed65cd2daf3d42fa`。
  - 下载站同步内容：`index.html` 导航/首屏/流程说明/下载卡及 4 处下载链接切到 1.5.43，更新文件名/日期文案与两项 SHA-256，新增 1.5.43 当前日志卡并把 1.5.42 改为“版本回顾”；`update.json` version 1.5.43、size 105474051、sha `b2373f70...`、url 指向 `v1.5.43` 完整包、publishedAt `2026-12-22`；`SHA256SUMS.txt` 同步新校验文件。
- 遗留/下轮优先：
  - Windows 实机 Electron 与真实点击安装加载器仍待验收；本轮加载器预检/回滚用离线桩验证，真实网络只验证了 Quilt 自定义名称安装与识别，未实际跑 Forge/NeoForge 安装器。
  - 加载器失败时保留安装前已有底座与共享 `libraries`/`assets` 缓存是有意设计；Quilt 仍无镜像回退；`detectLoader` 对 `type:'modpack'` 且父版本为自定义名称（父目录名不含加载器关键词）的整合包仍只能通过 `inheritsFrom` 字符串回退识别，若需完整继承链类型识别可下轮评估。
  - `renderer/js/pages/download.js` 的 `openInstallModal` 仍是无调用点的旧死代码，实际界面使用 `openLoaderWizard`（已具备版本切换名称联动与请求序号防竞态），本轮未改 UI 文件。
  - ZIP64/分卷/特殊 ZIP、NeoForge 实机安装、分段 `.tmp` 跨进程恢复、`msaCancel` 30 分钟 TTL 清理与 GitHub API/Pages 偶发 TLS 超时/502/503 历史边界同前；下载站移动端 390px 布局确认不在迭代优化范围。
- 本轮结束：2026-12-22 12:32（自 2026-12-22 12:00:18 起实际迭代约 32 分钟，满足不少于 30 分钟约束）。


### 1.5.44：整合包继承链加载器识别、导出加载器依赖与 Quilt 图标

- 起始检查：2026-12-22 13:00:25 开始；仓库工作区干净，`HEAD=origin/main=96ac3f5`（1.5.43 日志提交），源码版本 1.5.43，两份迭代日志均 388,387 B 且逐字节一致，无错峰轮改动；上轮 1.5.43 已完整发布并同步。
- 确认的问题与复现（均先写独立脚本复现旧行为，再修复并复跑）：
  1. **整合包继承自定义名称父版本时加载器为空、展示名导致误判**：旧 `listLocalVersions` / `listLocalVersionsAsync` 只用当前 JSON 与 `inheritsFrom` 字符串做关键词识别。离线复现中 `pack-custom-parent`（`type:'modpack'`，继承自定义名称 `type:'fabric'` 父版本）同步/异步 `loader` 均为 `""`；整合包展示名含 `Forge` 但实际继承 Fabric 父版本被误判为 `Forge`；展示名含 `Quilt` 但继承原版的整合包被误判为 `Quilt`。
  2. **导出 `.mrpack` 漏写自定义名称父加载器的依赖版本**：旧 `detectPackLoader` 只看当前版本 JSON 的 `mainClass` / `inheritsFrom` 字符串与当前安装元数据，且优先用整合包展示名匹配加载器。离线复现中继承自定义名称 Fabric 父版本的整合包导出仅有 `{"minecraft":"1.20.1"}`，缺少 `fabric-loader`；展示名含 Forge 的整合包也未能写出正确依赖。
  3. **Quilt 版本方块图标不一致**：`renderer/js/app.js` 的 `PCL.blockKind` 只处理 NeoForge / Forge / Fabric / OptiFine，Quilt 版本落回草方块，与 `PCL.verIconText` 的 `QT` 角标不一致。
- 改动：
  1. **沿继承链解析加载器**（`core/version.js`）：新增 `loaderFromExplicit` / `loaderFromName`、`resolveLoaderDetail` 与 `resolveLoader`；同步与异步版本扫描都沿 `inheritsFrom` 链收集版本 JSON（最多 9 层，记录已访问 ID 防环），先在各层级的 `type` / `mainClass` 中找显式加载器（优先级 Quilt → Fabric → NeoForge → Forge → OptiFine），全部层级都没有显式信号时才按目录名 / JSON id 关键词回退；`type:'modpack'` 的展示名不参与关键词推断；父版本 JSON 缺失时保留对 `inheritsFrom` 字符串的最后回退。
  2. **整合包导出读取继承链元数据与依赖库**（`core/packexport.js`）：`detectPackLoader` 新增可选 `gameDir` 参数，复用 `resolveLoaderDetail` 得到继承链，并读取各层 `.pcl2_install.json`；加载器类型优先取安装元数据 `source` 或继承链解析结果；版本号依次取匹配来源的 `loaderVersion`（先当前整合包，再父加载器）→ 继承链 `libraries` 坐标（`net.fabricmc:fabric-loader`、`org.quiltmc:quilt-loader`、`net.neoforged:neoforge`、`net.minecraftforge:forge`，Forge 去掉 MC 前缀）→ 非 modpack 名称 / `originalId` 关键词回退；`exportPack` 调用时传入 `gameDir`。
  3. **Quilt 专属方块**（`renderer/js/app.js`）：`BLOCK_PALETTES` 与 `blockIcon` 装饰新增 `quilt` 淡紫羊毛配色，`PCL.blockKind` 在 Fabric 之前识别 `quilt`；其余加载器与原版图标不变。
  4. **测试与文档**：`scripts/version-test.js` 39→47 项（8 项覆盖自定义名称 Fabric/Quilt 父版本同步/异步识别、整合包展示名不误判、父目录名回退、缺失父 JSON 字符串回退、循环继承安全、原版与自定义加载器本身识别不变）；`scripts/packexport-test.js` 18→22 项（自定义名称 Fabric/Quilt 父版本导出、父加载器缺少 `loaderVersion` 时从库坐标补齐、modpack 展示名不推断）；`scripts/ui-smoke.js` 58→59 步（Quilt 方块类型 `quilt`、QT 角标与专属配色）。全部当前版本号/UA/测试夹具/文档升到 1.5.44，两份 README 同步一致并新增 `## v1.5.44 修复`，`运行说明.txt` 更新，`StartPro-Web.html` 重建为 677,552 B。
- 验证（全部在发布前完成）：
  - **语法/格式**：84 个 JS 文件 `node --check` 全部通过（`JS_CHECKED=84 FAIL=0`）；`git diff --check` 通过。
  - **离线回归**：28 组离线回归在源码、1.5.44 发行 asar 解包（`env -u NODE_PATH`）、1.5.44 源码包解压（`NODE_PATH` 指向外部 `adm-zip`）三环境全部通过（均 `TOTAL=28 FAIL=0`；`/tmp/spl1544-tests/`、`/tmp/spl1544-tests-{asar,srcunzip}/`）。重点计数：`version-test 47/47`、`packexport-test 22/22`、`loader-test 26/26`、Modrinth 19/19、CurseForge 29/29、main-launch 95/95、lan 20/20、accounts 22/22、config 35/35、net 41/41、updater 19/19、window-state 19/19、logger 21/21、log-viewer 17/17、servers 25/25、repair 31、content 23、launch-session 24/24、java 19/19、diagnostics-report 18/18、installer 13/13、install 7/7、saves 6/6、starmoon 6/6、crash 7/7、authlib 4/4、launch 与 diagnostics 通过。
  - **界面回归**：59 步 `ui-smoke.js` 在源码 `renderer/index.html`、源码 `StartPro-Web.html`、发行 asar 解包页面、发行目录 `StartPro-Web.html`、源码包解压页面、源码包解压 `StartPro-Web.html`、完整包解压目录 `StartPro-Web.html` 七种环境全部通过且无 JS 异常（`/tmp/spl1544-ui-smoke.log`、`/tmp/spl1544-ui-{web,asar,releaseweb,srcunzip,srcweb,fullweb}.log`，各 59 步）。其中首次 asar 与源码包解压环境各出现一次外部 Modrinth API 503 的浏览器 console 网络日志（59 步均已完成），间隔后原样重跑两者均无错误通过。
  - **真实网络与真实安装链**：源码环境 `node scripts/selftest.js 1.21.4 --full` 通过（24.2 s，独立目录 `/tmp/spl1544-selftest`）：936 个版本最新 26.4.1、客户端 27.0 MB SHA-1 一致、资源 4041/4041、classpath 71 项 / Java 21、`-Dminecraft.launcher.version=1.5.44`、Fabric 0.20.1 合并 classpath 79 项、Modrinth 搜索 39 条首条 Sodium、启动链路 OK（`/tmp/spl1544-selftest.log`）。随后用真实安装的 Fabric 版本改名为 `我的Fabric底座`，创建继承它的整合包 `pack-自定义父版本` 与 `Forge 冒险整合包`：同步扫描均返回 `loader:"Fabric"`，导出 `.mrpack` 均写入 `{"minecraft":"1.21.4","fabric-loader":"0.20.1"}`（`/tmp/spl1544-real-chain.log`）。再走真实 Quilt Meta 安装 1.21.4 的稳定版 `0.24.0` 为 `星空测试包` 并改名为 `我的Quilt底座`，衍生整合包 `pack-继承Quilt` 的同步扫描返回 `loader:"Quilt"`，导出写入 `{"minecraft":"1.21.4","quilt-loader":"0.24.0"}`（`/tmp/spl1544-real-quilt.log`）。
  - **发行校验**：`resources/app.asar` 1,723,429 B、92 条目（含 `adm-zip@0.5.18` 23 条目、全部 36 个 core 模块）、版本 1.5.44、SHA-256 `104109efb4d8bd53ec57d06883382d32e4e27ace4a12d0b1eac4ea4a6cbc5f73`；`StartPro-Web.html` 677,552 B、SHA-256 `d5a6e9a5c3666e7d2a00df9dfbd3038b8ba579f01c980718dd621733fc420cc7`；完整包 105,476,229 B、SHA-256 `1078711112ef94a68a80262426fe58a0f71b081ecff2cb4c6b5f311e8774b5ac`；源码包 1,117,754 B、109 条目且无 `node_modules`、SHA-256 `da497aa6f848b66a71421fb9ceaeafee550cec9a042cfe39ea4d2c7ffbced7f7`；校验文件 197 B、SHA-256 `e86b638232c7f028d7e90aa01acbe75272ef43fa001769596809afa2a1eacf3e`；两包 `unzip -tq` 无错误；`verify-release.js` 在发行目录与完整包解压副本均 14/14 通过（`/tmp/spl1544-verify-release.log` 及解压副本复核）。
  - **在线更新链路实测**：发布后用线上默认 `update.json` 运行 `core/updater.js`：`check('', '1.5.43')` 识别 1.5.44（`hasUpdate:true`、`size:105476229`、`sha256:1078711112ef94a68a80262426fe58a0f71b081ecff2cb4c6b5f311e8774b5ac`、URL 指向 `v1.5.44` 完整包）；`stageUpdate` 用时 8.8 s 完成下载、SHA-256/size 校验与解压，暂存根 `/tmp/spl1544-online-update/staging-1.5.44/StartPro-Launcher-1.5.44` 含 `StartPro Launcher.exe`（188,856,832 B）、`resources/app.asar`（1,723,429 B）与 `StartPro-Web.html`（677,552 B），输出 `ONLINE_UPDATE_CHAIN_OK`（`/tmp/spl1544-online-update.log`）。
  - **线上核对**：Pages latest build 状态 `built`、部署提交 `b7fe58bf86f1318a74890221d173574bdfc56b50`、updated_at `2026-12-22T05:31:23Z`；带 cache-busting 轮询拉取线上 `index.html` 354,080 B（SHA-256 `baed3fb14c270adb8e66333d0c7a8d49194a7d4ef41ac0906ddf77f826820c9b`）、`update.json` 730 B（SHA-256 `a4737e5dc280c533bf80f56c7b9b2ee2c304f306ad225c3309efca69ec838ad4`）、`SHA256SUMS.txt` 197 B（`e86b6382...`），第 4 次重试后三者均 HTTP 200 且与仓库逐字节一致（期间遇到两次瞬时 503 与一次读取超时）。线上 `update.json` 返回 1.5.44（105,476,229 B / `10787111...`）；从 GitHub Release 回下载三附件与本地逐字节一致，`sha256sum -c` 两项 OK，三附件直链 HEAD 均 200 且 Content-Length 与本地一致；Release `v1.5.44` 非 draft、非 prerelease，`published_at` `2026-12-22T05:30:31Z`（北京时间 13:30:31），三附件状态均 uploaded。
- 发布：是，已发布 v1.5.44（https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.44 ）。功能提交 `e25c0d9fd8a5475efd75f3a9e97d9f7805ab7186`（`Release 1.5.44: resolve loader chain and include it in pack exports`，包含源码、测试与文档），附注标签 `v1.5.44`（tag 对象 `87176c5bf1fd46e33cbeb33797184d02b43e31e3`）指向该提交；下载站同步提交 `b7fe58bf86f1318a74890221d173574bdfc56b50`（`Sync download site to 1.5.44`，包含 `index.html`、`update.json`、`SHA256SUMS.txt`）；两提交与标签均已推送 `origin/main`，日志提交随后推送。
  - 下载站同步内容：`index.html` 导航/首屏/流程说明/下载卡及全部下载链接切到 1.5.44，文件名/日期文案改为“继承链加载器识别与 Quilt 图标”，两项 SHA-256 更新，新增 1.5.44 当前日志卡并把 1.5.43 改为“版本回顾”；`update.json` version 1.5.44、size 105476229、sha `10787111...`、url 指向 `v1.5.44` 完整包、publishedAt `2026-12-22`；`SHA256SUMS.txt` 同步新校验文件。
- 遗留/下轮优先：
  - Windows 实机 Electron 与真实点击安装加载器仍待验收；本轮真实网络验证了 Fabric 与 Quilt 的继承链安装/识别/导出，未实际运行 Forge/NeoForge 安装器。
  - Quilt 仍无可用镜像回退：本轮实测 BMCLAPI `https://bmclapi2.bangbang93.com/quilt-meta/v3/versions/loader/1.21.4` 返回 404（`COMMON_NO_SUCH_OBJECT` 未找到 quilt meta），官方 `meta.quiltmc.org` 可用，故未添加无效镜像。
  - `renderer/js/pages/download.js` 的 `openInstallModal` 仍是无调用点的旧死代码（实际使用 `openLoaderWizard`，已具备版本切换联动与防竞态），本轮未清理；下载站移动端 390px 布局不在优化范围。
  - ZIP64/分卷/特殊 ZIP、分段 `.tmp` 跨进程恢复既有实现继续由 `net-test` 覆盖，NeoForge/Forge 实机安装、诊断报告等其他历史候选同前；GitHub Pages/API 与外部 Modrinth API 偶发 TLS 超时/502/503 仍属网络环境波动。
- 本轮结束：2026-12-22 13:34（自 2026-12-22 13:00:25 起实际迭代约 34 分钟，满足不少于 30 分钟约束）。

### 1.5.45：清除背景后不再复活、版本隔离切换刷新目录缓存

- 起始检查：2026-12-22 14:03:08 开始；`git status` 干净，`HEAD=origin/main=95a0dbd`（1.5.44 日志提交），`git fetch origin main` 后 ahead/behind `0 0`；源码 `package.json` 1.5.44；两份迭代日志均 399,478 B 且 `cmp` 一致，末尾为 1.5.44 完整记录，无错峰改动。基线离线测试在外部 `NODE_PATH`（`adm-zip`）下全部通过。
- 确认的问题与复现（均先写测试复现旧行为，再修改并复跑）：
  1. **清除个性化背景后背景被旧文件“复活”**：旧 `personal:clearBackground` 只把 `backgroundImage` 清空，`personal:getBackground` 发现为空后无条件回退扫描配置目录下 `background/`，按文件名排序取最后一张，清空后立刻又把旧背景返回。修复前 `scripts/main-launch-test.js` 新增断言报 `FAIL AssertionError: 清除个性化背景后 getBackground 返回未设置，不再回退加载已清除的背景文件`（`/tmp/spl1545-repro-bg.log`）。同时确认该回退按文件名排序而非修改时间，`a-new.png` 比旧图 `z-old.png` 旧时也会选错。
  2. **切换版本隔离后内容/目录缓存残留**：版本详情保存 `isolation` 只更新 `vSettings`，不清理已加载的 `versionDetail` / `content` / `serversData`，也不刷新版本列表的 mods 数量；在全局设置页切换 `versionIsolation` 或导入配置改变隔离时同样残留。修复前 `ui-smoke.js` 新增步骤失败：`EVAL: Error: 切换版本隔离后内容列表仍显示旧目录`（`/tmp/spl1545-repro-ui2.log`），内容管理页仍显示旧目录文件，而启用/禁用等操作会落到新目录。
- 改动：
  1. **背景清除标记与本机回退**（`core/config.js`、`core/configbackup.js`、`main.js`、`renderer/js/pages/settings.js`）：新增 `backgroundCleared` 默认 `false` 并在加载旧配置时仅接受布尔 `true`；`personal:clearBackground` 清空路径并置位，`personal:pickBackground` 复位；`personal:getBackground` 只在未主动清除且无可用配置路径时才扫描背景目录，并新增 `latestBackgroundFile` 按 `mtimeMs` 取最新图片（只接受 png/jpg/jpeg/webp/gif/bmp 文件）；该本机界面状态不进入配置备份，界面层同步本地 `backgroundCleared` 状态。
  2. **版本隔离缓存失效**（`renderer/js/pages/versions.js`、`renderer/js/app.js`、`renderer/js/pages/settings.js`）：版本详情保存 `isolation` 后立即将 `versionDetail` / `content` 置空、服务器列表 `_srvGen` 递增并删除 `serversData`、重新拉取版本列表；`PCL.syncGameDataCaches` 检测全局 `versionIsolation` 变化并清理内容/详情/服务器缓存；`PCL.saveSettings` 与设置页配置导入在隔离变化时刷新版本列表并调用缓存同步。
  3. **测试与文档**：`scripts/config-test.js` 35→38 项（背景清除标记默认值、非布尔脏值规范化、重新加载保持 true、配置备份不携带 `backgroundCleared`/`backgroundImage`）；`scripts/main-launch-test.js` 95→97 项（清除后 `getBackground` 返回未设置、目录回退按修改时间取最新）；`scripts/ui-smoke.js` 59→61 步（版本详情切换隔离后重新读取内容并显示新目录文件、全局隔离切换后清理内容/详情/服务器缓存并刷新版本列表）。源码版本号、UA、测试夹具、`package.json`/`package-lock.json`、`renderer/index.html`、`renderer/js/api.js`、两份 README、`运行说明.txt` 升至 1.5.45；两份 README 逐字节一致并新增 `## v1.5.45 修复`；`node scripts/build-web.js` 重建 `StartPro-Web.html` 679,324 B（含 `backgroundCleared` 与新界面回归步骤，无 1.5.44 版本残留，保留 1.5.44 历史章节）。
- 验证（全部在发布前完成）：
  - **语法/格式**：84 个 JS 文件 `node --check` 全部通过（`JS_CHECKED=84 FAIL=0`）；`git diff --check` 通过。
  - **离线回归**：28 组离线回归在源码、1.5.45 发行 asar 解包（`env -u NODE_PATH`）、1.5.45 源码包解压（`NODE_PATH` 指向外部 `adm-zip`）三环境全部通过（均 `TOTAL=28 FAIL=0`；日志 `/tmp/spl1545-tests/`、`/tmp/spl1545-tests-asar/`、`/tmp/spl1545-tests-srcunzip/`）。重点计数：config-test 38、main-launch-test 97、version-test 47、packexport-test 22、loader-test 26、content-test、net-test 41、updater-test 19、accounts-test 22、launch-session-test 24、servers-test 25、saves-test 6、repair-test 31（原计数不变，除新增项外其余均通过）。
  - **界面回归**：61 步 `ui-smoke.js` 在 6 种页面/包环境全部通过且无 JS 异常：源码 `renderer/index.html`（`/tmp/spl1545-ui-src-index.log`）、源码 `StartPro-Web.html`（`/tmp/spl1545-ui-src-web.log`，首次因外部 Modrinth API 503 出现 2 条控制台资源错误、61 步均通过，稍后原样重跑 rc=0 无 JS 异常）、发行 asar 解包 `renderer/index.html`（`/tmp/spl1545-ui-asar-index.log`）、发行目录 `StartPro-Web.html`（`/tmp/spl1545-ui-release-web.log`）、源码包解压 `StartPro-Web.html`（`/tmp/spl1545-ui-srcunzip-web.log`）、完整包解压目录 `StartPro-Web.html`（`/tmp/spl1545-ui-full-web.log`）。开发过程中另有外部 Modrinth/网络 `ERR_CONNECTION_CLOSED`、503 抖动导致整轮仅剩 LOG 错误的记录，均确认 61 步通过后网络恢复原样重跑干净通过。
  - **真实网络自检**：源码环境执行 `PCL2_TEST_DIR=/tmp/spl1545-selftest node scripts/selftest.js 1.21.4 --full` 通过（29.9 s，`/tmp/spl1545-selftest.log`）：936 个版本最新 26.4.1、客户端 27.0 MB SHA-1 一致、资源 4041/4041、classpath 71 项 / Java 21、`-Dminecraft.launcher.version=1.5.45`、Fabric 0.20.1 classpath 79 项、Modrinth 搜索 39 条首条 Sodium、启动链路 OK。
  - **发行校验**：`resources/app.asar` 1,726,117 B、92 条目（含 `adm-zip@0.5.18`、全部 36 个 core 模块）、版本 1.5.45、SHA-256 `a4ebb7a5f07bde03840938c7e3472fac95d73561c2987e8e0a6919327e783315`；`StartPro-Web.html` 679,324 B、SHA-256 `fa86277cb25534cbd93fa001e4f6c7b2921a26bd3239ad1eb1a03df5aae98b80`；两 zip `unzip -tq` 均无错误；源码包 1,121,476 B、109 条目、0 个 `node_modules`；`verify-release.js` 在发行目录与完整包解压副本均 14/14 通过（`/tmp/spl1545-verify-release.log`、`/tmp/spl1545-verify-full.log`）。
  - **在线更新链路实测**：发布后用线上默认 `update.json` 运行 `core/updater.js`：`check('', '1.5.44')` 识别 1.5.45（`hasUpdate:true`、`size:105477833`、`sha256:d08325ef1223b438d643250c4c5b5ed91aace4364f845cecd8251528b04d6c5c`、URL 指向 `v1.5.45` 完整包）；`stageUpdate` 4.6 s 完成下载/SHA-256 校验/解压，暂存目录含 `StartPro Launcher.exe` 188,856,832 B、`resources/app.asar` 1,726,117 B、`StartPro-Web.html` 679,324 B，输出 `ONLINE_UPDATE_CHAIN_OK`（`/tmp/spl1545-online-update.log`）。
  - **线上核对**：Pages latest build API 状态 `built`、updated_at `2026-12-22T06:41:13Z`（API 报告 commit `5c3355a`）；带 cache-busting 轮询拉取线上 `index.html` 355,513 B（SHA-256 `c8ba4087ff9cb686902402e0d2a8d643277295bc47f8955d779db53773ce4585`）、`update.json` 730 B（SHA-256 `a8b9b4910e47b21d4e4a09a266bca97d69e7a8da3243e2f486f43a0fe311af79`，首次仍为 CDN 旧 1.5.44，再次轮询恢复）、`SHA256SUMS.txt` 197 B（SHA-256 `6add222207b93e4fa0f8d1f72c5ebf9ee31d934995005d3363bb20d563b6f4c1`），三文件均与仓库工作区逐字节一致。GitHub Release `v1.5.45` 非 draft/非 prerelease，published_at `2026-12-22T06:41:04Z`（北京时间 14:41:04），三附件 state `uploaded`；从 Release 回下载三附件与本地 `cmp` 全部一致，`sha256sum -c` 两项 OK，三直链 HEAD 200 且 Content-Length 为 105477833 / 1121476 / 197。
- 发布：是，已发布 v1.5.45（https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.45 ）。功能提交 `5c3355a1270de35ba207dd7b545b535921577f10`（`Release 1.5.45: fix background clear and isolation cache`，25 files changed, 193 insertions(+), 51 deletions(-)），附注标签 `v1.5.45`（tag 对象 `a27a5f7c94e254cfa20b183dff1bca014af81768`，指向 `5c3355a`）；下载站同步提交 `0b54a87d2b2eed253a827ec83e746f970cd5593a`（`Sync download site to 1.5.45`），两提交与标签均已推送 `origin/main` / origin tag；迭代日志提交见下。Release 链接：https://github.com/ACMagnus/StartPro-Launcher/releases/tag/v1.5.45 。
  - `StartPro-Launcher-1.5.45.zip`（105,477,833 B）SHA-256：`d08325ef1223b438d643250c4c5b5ed91aace4364f845cecd8251528b04d6c5c`。
  - `StartPro-Launcher-1.5.45-source.zip`（1,121,476 B、109 条目、无 `node_modules`）SHA-256：`e7d908eed657f04e465674c91a1ce8d72797134ed3825455096b9eecd041af56`。
  - `StartPro-Launcher-1.5.45-SHA256SUMS.txt`（197 B）SHA-256：`6add222207b93e4fa0f8d1f72c5ebf9ee31d934995005d3363bb20d563b6f4c1`。
  - 下载站同步内容：`index.html` 导航/首屏/流程说明/下载卡及全部下载链接切到 1.5.45，文案改为“背景清除与版本隔离缓存修复”，两项 SHA-256 更新，新增 1.5.45 当前日志卡并把 1.5.44 改为“版本回顾”；`update.json` version 1.5.45、size 105477833、sha256 与 URL 指向 v1.5.45；`SHA256SUMS.txt` 与 `StartPro-Launcher-1.5.45-SHA256SUMS.txt` 逐字节一致。
- 遗留/下轮优先：
  - Windows 实机 Electron 与真实点击安装加载器仍待验收；本轮两个修复分别用主进程 IPC 集成测试与浏览器界面回归验证，未在 Windows 实机点击验证。
  - 手动替换/修复背景目录文件后若此前点过“清除背景”，需重新选择一次背景（或清除标记）才恢复自动回退；这是为确保“清除后不复活”的预期行为。
  - `renderer/js/pages/download.js` 的 `openInstallModal` 仍是无调用点的旧死代码（实际使用 `openLoaderWizard`，已具备版本切换联动与防竞态），本轮未清理。
  - ZIP64/分卷/特殊 ZIP、分段 `.tmp` 跨进程恢复、`msaCancel` 30 分钟 TTL 清理、NeoForge/Forge 实机安装与 Windows 更新替换脚本实机验证同前；Quilt 仍无可用镜像回退（BMCLAPI 404）；GitHub Pages/Release 与外部 Modrinth API 偶发 TLS 超时/502/503 仍属网络环境波动。
- 本轮结束：2026-12-22 14:44（自 2026-12-22 14:03:08 起实际迭代约 41 分钟，满足不少于 30 分钟约束）。

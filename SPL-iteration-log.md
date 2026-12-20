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

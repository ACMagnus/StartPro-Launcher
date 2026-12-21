# StartPro Launcher（SPL）

StartPro Launcher（简称 SPL）是以 Plain Craft Launcher 2（PCL2）界面为蓝本的开源 Minecraft 启动器：**布局与配色按 PCL2 实机截图逐页对齐**，底层是真实的 Mojang 下载与启动流程，而不是只有外壳的演示页。

Electron + 原生 HTML/CSS/JS，无前端框架依赖，Windows / macOS / Linux 均可运行。当前版本：**1.5.24**。

作者：**竹下一刀魂**。

## 快速开始

**Windows 用户（不需要 Node.js）**：解压后双击 `start.bat` 即可使用，不安装 Node、不装 npm、不联网拉依赖。

源码开发才需要 Node：解压源码后双击 `start.bat`，首次通过 npmmirror 安装 Electron。终端用户请用完整应用包里的 `start.bat`，源码目录的 `start.bat` 仅开发用。

命令行方式：

```bash
npm install          # 安装 electron 与 adm-zip
npm start            # 启动启动器
npm run preview      # 只想看界面：浏览器打开 http://localhost:5173
npm run selftest     # 命令行跑真实下载链路自检（不启动界面）
```

首次运行会自动创建配置：`<Electron userData>/config.json`（Windows 为 `%APPDATA%/StartPro Launcher`，macOS 为 `~/Library/Application Support/StartPro Launcher`，Linux 为 `~/.config/StartPro Launcher`）。保存时会原子写入并自动保留 `config.json.bak`，主配置损坏时下次启动自动从备份恢复并提示。

## 已实现的能力

| 模块 | 状态 | 说明 |
| --- | --- | --- |
| 界面复刻 | ✅ | 无边框窗口、深蓝标题栏、居中五个导航页、浅蓝渐变背景、白色圆角卡片、左栏子导航；主页 / 下载 / 联机 / 设置 / 更多 / 版本管理全部可切换 |
| 版本方块图案 | ✅ | 所有版本名前绘制等距像素方块：草方块=正式版、命令方块=快照、石头=远古版、熔炉=Forge、白羊毛=Fabric、紫珀=NeoForge、钻石=OptiFine、工作台=整合包；纯内联 SVG，无外部图片 |
| 原版安装 | ✅ | 从 Mojang 版本清单拉取，下载客户端 jar、70+ 依赖库、资源文件与资源索引，全程 SHA-1 校验、16~32 并发、失败重试 |
| 版本覆盖 | ✅ | 清单里的**全部 936 个版本**：103 正式版 / 761 快照 / 26 远古 Beta / 35 远古 Alpha；旧版本自动建立 `assets/virtual/*` 与 `resources` 目录 |
| 版本选择器 | ✅ | 下载页弹窗内可搜索版本号、按正式版/快照/远古筛选，已安装版本会打标 |
| 版本选择页 | ✅ | 直接对照 PCL2 2.13.1.1：蓝色独立标题栏 + 返回箭头、左侧文件夹列表、右侧可安装 Mod / 收藏夹 / 常规版本 / 不常用版本 / 愚人节版本 / 整合包分组；卡片标题带数量，旧版自动折叠，按发布时间排序，支持选用、收藏、版本设置和删除 |
| 版本文件夹 | ✅ | 左侧文件夹列表支持新建 .minecraft、添加已有文件夹、切换和右键移出列表；移出只删记录不删文件，切换后自动刷新版本并重新选择可用版本；默认目录显示“官方启动器文件夹”，自定义目录显示父文件夹名 |
| 启动游戏 | ✅ | 按官方格式构建 JVM 参数与 classpath，处理 `inheritsFrom` 合并、参数规则（rules）、离线 UUID（与官方 MD5 算法一致），日志实时回传；旧版 natives 本地库在安装、修复与启动前共用同一套准备逻辑：统一解压到临时目录后替换并写入 `.spl-natives.json` 标记，新装版本首次启动直接命中标记不重复解压，natives 目录被清理、本地库被误删或版本从其他启动器迁移过来时自动补回，无需重装；依赖库规则按当前系统架构精确匹配（arm64 / x86_64 / x86），不再把 x86 规则误套到 x64 |
| Fabric 安装 | ✅ | 通过 meta.fabricmc.net 安装，自动装好原版底座，版本命名同 PCL2（`1.21.4-Fabric 0.16.10`）；选 Fabric 会按 PCL 默认行为一起安装 Fabric API |
| Mod / 数据包 / 资源包 / 光影 | ✅ | Modrinth + CurseForge 全量搜索（CurseForge 默认免 Key 镜像，PCL2 同款开箱即用）；自动落到当前版本的 `mods` / `datapacks` / `resourcepacks` / `shaderpacks`；自动递归安装必需前置 |
| 游玩辅助（彗星端） | ✅ | 下载侧栏新增「游玩辅助」，内置彗星端 Star Moon（Meteor Client）1.21 → 26.3 全正式版 17 个版本，对应 12 个「本体 + 汉化 + 依赖」单 jar 大杂烩包；只走 Star Moon 官方直链，下载时校验 SHA-256，直接放进当前版本的 `mods` 并替换旧的 Star Moon 包；页面会根据当前版本高亮匹配项并提示 Fabric 加载器要求 |
| 整合包 | ✅ | 支持 Modrinth `.mrpack` 与 CurseForge `.zip`：自动识别格式、安装基础版本与加载器、下载全部文件、写入 overrides；版本设置可导出 `.mrpack` |
| 版本管理 | ✅ | 扫描 `versions/`，版本隔离、复制、重命名、删除、打开目录、查看主类 / Java 要求 / Mod 列表；重命名会自动同步版本目录、JSON、jar、独立设置与最近使用记录；导出单版本 ZIP 时排除存档、日志、natives、崩溃报告与符号链接，避免泄露个人数据或打进运行产物 |
| 版本修复 | ✅ | 版本设置 → 概览 → 「检查并修复」：沿 `inheritsFrom` 回溯检查客户端 jar，0 字节、截断或与官方清单不符且不是有效 ZIP 的 jar 会重新补全（含 Fabric/Forge 底座 jar）；ZIP 校验会核对 EOCD、中央目录偏移/条目数/签名，并逐个核对全部本地文件头签名与边界，仅凭伪造 EOCD 尾部或损坏中央目录的残片会被拒绝；子版本目录已有独立且有效的客户端 jar 时直接复用，不再额外下载底座；启动、启动前检查、诊断与修复共用同一解析逻辑，损坏子 jar 不会遮蔽完整底座 jar；逐个检查依赖库与 natives、资源索引与资源对象、旧版 `virtual` / `resources` 映射，只补缺失或大小不符的文件；即使 natives 分类器 jar 完好，只要本地库缺失或被误删也会直接解压补回并写入共享标记，复用下一次启动；依赖库与补全目标先去重，重复条目不会重复统计或重复排队；支持进度条与修复结果统计（含本地库补回数量） |
| 启动前完整性校验 | ✅ | 点击启动前先快速核对客户端 jar、当前系统所需依赖库与旧版 natives 分类器 jar；缺失、0 字节或损坏（非有效 ZIP 且大小与官方不符）的客户端 jar 会直接提示并引导到「版本设置 → 概览 → 检查并修复」，避免启动后才崩溃；重复的官方依赖条目只统计一次 |
| 启动并发与取消 | ✅ | 同一时间只允许一个启动流程处于准备阶段，并发重复启动会被直接拒绝；取消令牌按次隔离，取消只作用于当前那次启动、不会污染下一次启动；每次 IPC 调用拥有独立取消作用域，全局取消旧任务时立即从活动集合移除已中止控制器，旧任务在自身作用域内继续收尾清理，紧接着开始的新任务不会被误取消或加入正在取消的旧共享下载；准备阶段取消会立即中止本次自动安装 Java / authlib-injector 的下载与账号续期请求，旧流程尚未收尾时也能直接重新启动并安全接管门闩，旧流程不会误清新启动的进程状态或释放新门闩；启动准备或运行期间禁止删除、重命名、修复该版本 |
| 全局启动参数 | ✅ | 设置 → 游戏可填写全局 JVM 参数与游戏参数；版本设置里留空时自动继承全局，填写后优先使用该版本自己的参数 |
| 配置与更新安全 | ✅ | 配置采用临时文件 + fsync + 原子替换写入，每次保存保留上一份 `config.json.bak`；主配置损坏时自动从备份恢复并在界面提示，损坏文件另存为 `config.json.corrupt`；更新包解压前拦截 `../`、绝对路径、盘符与符号链接条目 |
| 崩溃分析 | ✅ | `crash-reports` 读取头部 Description；超过 2MB 的 `logs/latest.log` 改为读取尾部，不再漏掉日志末尾的异常堆栈与内存不足建议 |
| 空间清理 | ✅ | 更多 → 百宝箱 → 空间清理：统计并清理游戏日志、崩溃报告、启动器回收站，可勾选项目，不触碰存档、Mod 与资源文件 |
| 配置备份 | ✅ | 设置 → 启动器 → 配置备份：将主题、游戏与下载偏好导出为 JSON 并支持一键恢复；自动排除账号令牌、API Key、Client ID 与本机路径 |
| 高级启动参数 | ✅ | 版本设置支持独立 Java、全屏/窗口、远程服务器直连、自定义窗口标题与品牌信息、JVM 参数与自定义游戏参数（支持单/双引号包裹空格与未闭合引号容错）；修复版本级标题/品牌信息保存后不生效的问题 |
| 下载源测速 | ✅ | 设置 → 启动器 → 下载：一键实测官方源与 BMCLAPI 延迟，自动切换到更快的源并同步选中状态 |
| 资源文件下载 | ✅ 容错 | 单个资源下载失败会自动换镜像重试，仍失败只记录不阻断（缺音效不影响启动） |
| 账号 | ✅ 部分 | 离线登录（官方 UUID 算法）、外置登录（authlib-injector 兼容认证服务器）；微软正版登录需自备 Azure Client ID，默认未内置 |
| 联机 | ✅ 部分 | 顶栏「联机」入口；监听 UDP 4445 组播广播，自动发现「对局域网开放」的房间，一键复制地址；在线大厅/穿透仍需服务端 |
| 设置 | ✅ | 游戏目录、Java、内存、窗口、下载源、版本隔离、主题色、透明度、标题栏、背景图片/音乐、SPL 图标、CurseForge 官方 Key（可选，默认免 Key）、更新清单；手动切换到另一个游戏目录时自动清除旧目录的失效版本选择 |
| 启动加载页 | ✅ | 贴近 PCL2 的启动状态：镐子图标、正在启动游戏、版本名、进度条、当前步骤 / 登录方式 / 启动进度、你知道吗、取消按钮；接收主进程真实 launch:phase 进度；游戏 stdout/stderr 按完整行缓冲并用 StringDecoder 正确解码 UTF-8，跨块拆开的中文日志与末尾无换行内容不丢失、不截断 |
| 崩溃分析 | ✅ | 读取 `crash-reports` / `logs/latest.log`，提取 Description、Suspected Mods、Caused by 并给出排查建议 |
| 百宝箱 | ✅ | 新增存档管理（备份为 zip、还原为新世界不覆盖原存档、导入 zip 前校验条目并拒绝 ../ 路径穿越 / 绝对路径 / 符号链接、重复导入自动改名不覆盖、移入回收站）、截图管理（本地生成缩略图、大图预览、打开位置、删除）与服务器列表（读写 `servers.dat`，Minecraft Server List Ping 测速、MOTD、版本、在线人数，支持 SRV 解析与增删改，异常条目被忽略时仍保留 `servers.dat` 原始索引，后续修改/删除不会误伤其他服务器）；切换版本或游戏目录后自动刷新服务器、存档与截图列表，不再残留旧目录数据；并新增空间清理（日志 / 崩溃报告 / 回收站）与启动器日志查看（在启动器内只读查看最近 1000 行 launcher.log 及轮转历史，可按全部 / 问题 / 仅错误筛选、关键词搜索、复制当前结果、导出脱敏日志文件或打开日志目录），同时保留崩溃分析、检查更新、全面检查、启动参数预览等入口 |
| 自动更新 | ✅ Windows | 启动 5 秒后自动检查官方 `update.json`，检查时自带 3 次重试，GitHub Pages 偶发 503/超时时自动回退到仓库 main 分支的 raw 清单；发现新版本可一键下载、SHA-256 校验（GitHub 直连失败自动走 gh-proxy 镜像重试），清单可携带更新包大小，下载时跳过大小探测并把大小与 SHA-256 交给下载层，完整 `.tmp` 校验后直接复用、未完成残片从断点续传；若清单 `size` 与实际包大小不一致会自动去掉大小提示重新探测并重下一次（仍强制校验 SHA-256），不会因清单字段写错而无法更新；退出旧进程后自动替换并重启。配置与存档在 `%APPDATA%`，不会被覆盖；也在「更多 → 检查更新」手动触发 |
| 全面检查 | ✅ | 一键检查运行环境、游戏目录读写、磁盘余量、版本 JSON/jar/依赖库/资源索引、Java 匹配（与启动选择规则一致：1.17–1.20.4 可用 Java 21）、内存、账号、Mojang/BMCLAPI/Modrinth 连通性、最近日志异常；重复依赖库按唯一项统计；分通过/警告/失败三级，并给出可点击修复动作 |
| SPL 小助手 | ✅ | 内置离线知识库 + 可配置在线 AI（DeepSeek / OpenAI / Ollama / 任意 OpenAI 兼容接口）。配置后结合版本、Java、镜像、设置和最近日志回答任意问题，回复流式逐字显示；可刷新模型、测试连接，失败保留已生成内容并回退本地知识库；Key 只存本机 |
| 热门推荐 | ✅ | 下载页的 Mod / 整合包 / 数据包 / 资源包 / 光影包进入即按下载量展示热门内容，不需要先输入关键词；搜索框仍可按关键词筛选。 |
| 搜索分页 | ✅ | Mod / 数据包 / 资源包 / 光影包搜索和热门列表支持「加载更多」，按 18 条一页继续加载并自动去重，不再只显示第一页。 |
| 下载加速 | ✅ | 2 MB 起自动分段并发（4 / 8 / 12 / 16 / 24 段随体积自适应，单段失败重试 3 次）；已知大小的小文件直接单连接，省掉每个文件一次探测往返；未知大小仍先用 1 字节 Range 探测再分段；gh-proxy 等反代域名自动退回单连接；原版安装的客户端 jar 与依赖库并行下载；单连接下载带 15 秒无数据看门狗，等响应头或传输中途卡死会立即断开并切换备用源/重试，不会挂满 30 分钟总超时；分段下载某个分块重试耗尽或服务端中途不支持 Range 时，立即叫停其余分块并回退单连接，不再白等整包分段下完；分段期间同一分块连续两次或两个不同分块出现 15 秒无数据时，不再等每个分块各重试 4 轮，立即回退单连接；分段回退时保留并复用从文件头起已完整写好的连续分块，单连接重试（含更新包这类总大小未知的下载）也保留 .tmp 并从断点带 Range 续传，同时校验 Content-Range 起点、服务端忽略 Range 时自动从头覆盖、断点失效返回 416 时自动丢弃残片重下；分块遇到 500/503/429 等临时状态码按单块重试，不再直接放弃全部分段；分段下载每完成一个分块就把进度与块 SHA-256 写入 `.tmp.json` 元数据，进程被强杀或断电后下一进程校验块哈希并复用已完成分块、只补下剩余部分（损坏块自动重下）；`downloadFile` 调用方指定的 `timeout` / `idleTimeout` 现在会真正透传到单连接与分段下载，普通超时/AbortError 不再误删可续传的 `.tmp`；同目标并发下载合并时每个调用方保留独立取消信号与进度回调，单个调用方取消不会中断其他调用方，全部取消才中止底层任务并等清理完成后再允许同目标重试。 |
| 启动加速 | ✅ | 主进程懒加载安装 / 启动 / Java 模块，减少冷启动解析耗时；顶栏导航悬停或按下时提前加载对应页面脚本；窗口样式与配置保存保持轻量，不阻塞首屏。 |
| 版本列表加速 | ✅ | 版本扫描改为异步并行读取 JSON、jar 与各版本 mods 数量，版本多时不再阻塞主进程；启动前文件检查只做存在性校验，几十毫秒内完成。 |
| 任务取消 | ✅ | 安装版本、安装加载器、下载整合包等任务的底部进度浮窗新增「取消」按钮：立即中断正在进行的单连接与多段并发下载、停止后续队列，并清理临时文件；已取消任务不会误报失败。字节级进度（Star Moon、Java、Modrinth / CurseForge 单文件）按 MB/GB 显示已完成 / 总量、实时下载速度与预计剩余时间，不再直接显示原始字节数 |
| 版本右键菜单 | ✅ | 版本选择页的版本卡片支持右键菜单：设为当前版本、打开版本文件夹、版本设置、复制版本、删除版本；与 PCL2 的操作习惯保持一致 |
| Java 自动查找 | ✅ | 启动时后台扫描，设置页可手动重扫：PATH、`JAVA_HOME` / `JDK_HOME` / `JRE_HOME`、Windows 注册表（JavaSoft / Adoptium / Microsoft / Zulu / Corretto / Semeru）、常见 JDK 目录、微软商店官方启动器 runtime，以及 PCL / HMCL / Prism / MultiMC / ATLauncher 等启动器自带 Java；自动选最高版本，结果为空时再走 Temurin 自动安装 |
| Java 自动安装 | ✅ | 按版本所需 Java（8 / 17 / 21 / 25）从 Adoptium 拉取 Temurin JDK 最新版，自动解压、校验、探测并设为默认；下载与解压阶段都支持任务/启动取消，同一安装目录的安装流程串行执行，取消后立即重试不会与旧清理互相破坏；下载页显示所需 Java 与「已就绪 / 自动安装」，启动时缺 Java 直接自动下载并继续，不弹确认框 |
| 内容管理 | ✅ | 版本设置 → 内容管理：Mod / 资源包 / 光影包分栏管理，启用/禁用、删除、全部启用/禁用、打开对应目录；读取 `fabric.mod.json` / `quilt.mod.json` / `mods.toml` / `mcmod.info` / `pack.mcmeta` 显示标题、版本与简介；同一 modId 重复安装会在顶部提醒；支持 `.disabled` 与资源包/光影包文件夹，名称带版本号或点号（如 `Fresh Animations 1.9`）也能单独启停与删除 |
| Mod 加载器 | ✅ | 版本设置 → Mod 管理里，原版可直接安装 Fabric / Forge / NeoForge / Quilt；安装为新的带加载器版本，原版保留，Fabric 自动带 Fabric API |
| Forge / NeoForge | ✅ | 优先从 BMCLAPI 镜像下载 installer（失败回退官方）并以 `--installClient` 运行，跑完把目录重命名为 PCL2 风格（`1.20.1-Forge 47.4.29`）；版本列表优先走 BMCLAPI，失败时自动回退官方 maven-metadata，并读取 promos 标记推荐版。需要本机 Java 与网络 |
| OptiFine / Quilt | ✅ | OptiFine 从 optifine.net 自动拿令牌下载官方安装器，headless 调用 `optifine.Installer` 完成补丁；Quilt 通过 meta.quiltmc.org 安装 |
| 皮肤 | ✅ | Steve / Alex / 随机像素头像；支持自定义 64×64、128×128 皮肤 PNG；微软账号自动读取 Mojang profile 皮肤 |

## 目录结构

```
StartPro/
├── main.js              Electron 主进程：无边框窗口 + 全部 IPC
├── preload.js           contextBridge 暴露 window.pcl（渲染层无 Node 权限）
├── core/
│   ├── config.js        配置与镜像源定义
│   ├── net.js           fetch / 并发池 / 重试 / SHA-1 校验
│   ├── version.js       本地版本扫描、inheritsFrom 合并
│   ├── install.js       原版安装（客户端 / 依赖库 / natives / assets）
│   ├── launch.js        启动参数构建、Java 探测、进程与日志
│   ├── launch-session.js 启动并发门闩与单次启动取消令牌
│   ├── logger.js        启动器本地日志：info/debug 过滤、轮转与敏感信息脱敏
│   ├── log-viewer.js   启动器日志级别识别、筛选、统计与脱敏导出文本
│   ├── window-state.js  主窗口位置/尺寸防抖保存、最小尺寸限制与多显示器安全恢复
│   ├── clientjar.js     客户端 jar 解析（启动 / 检查 / 修复 / 诊断共用）
│   └── assistant.js     小助手：离线知识库 + 在线 AI + 上下文动作
│   ├── java.js          Java 需求推断、Temurin 下载/解压/安装
│   ├── fabric.js        Fabric 安装
│   ├── modrinth.js      搜索、下载、.mrpack 整合包
│   ├── accounts.js      离线 / 外置登录
│   └── lanscan.js       局域网广播监听
├── renderer/
│   ├── index.html       壳：标题栏、导航、页面容器
│   ├── css/             base.css（控件与标题栏）+ pages.css（各页布局）
│   └── js/
│       ├── api.js       与 Electron 通信；浏览器下自动切到 Mock
│       ├── app.js       状态、路由、弹窗、Toast、任务浮窗
│       └── pages/       home / versions / download / multiplayer / settings / more
└── scripts/
    ├── selftest.js      真实下载链路自检
    ├── launch-test.js   启动链路离线回归（依赖去重 / Java 兼容 / 日志解码）
    ├── saves-test.js    存档导入回归（正常导入 / 同名不覆盖 / 拒绝路径穿越与符号链接）
    ├── config-test.js   配置原子写入、备份恢复与导入安全回归
    ├── crash-test.js    崩溃分析超长日志尾部读取回归
    ├── installer-test.js 加载器命名、临时目录清理与安装器日志回归
    ├── install-test.js  基础版本安装与资源失败警告回归
    ├── java-test.js     Java 自动安装、跨平台解压与深层目录探测回归
    ├── accounts-test.js 微软 Xbox/XSTS 登录请求体与账号流程回归
    ├── version-test.js  版本重命名引用同步、版本名校验与回滚回归
    ├── servers-test.js  服务器列表版本隔离、NBT 读写与本地 Ping 回归
    ├── packexport-test.js 整合包导出隔离目录与加载器依赖识别回归
    ├── launch-session-test.js 启动并发门闩与取消令牌回归
    ├── main-launch-test.js 主进程启动 IPC 集成回归（Electron/Java/Launch 桩）
    ├── modrinth-test.js 资源包/数据包不受 Mod 加载器误过滤离线回归
    ├── authlib-test.js    authlib-injector 下载校验与取消重试回归
    ├── logger-test.js    启动器日志级别、轮转、脱敏与不可写目录回归
    ├── log-viewer-test.js 日志级别识别、筛选、统计与脱敏导出回归
    ├── window-state-test.js 窗口位置/尺寸恢复、多显示器夹紧、防抖保存与窗口状态忽略回归
    ├── verify-release.js 发行包解包依赖与核心模块加载校验
    └── preview-server.js 纯浏览器预览
```

## 自检结果（真实网络）

```
版本清单 OK：900+ 个版本
安装 1.21.4：客户端 27.0 MB，依赖库 70/70，classpath 缺失 0
启动参数：mainClass=net.minecraft.client.main.Main，Java 要求=21
Fabric：安装 1.21.4-Fabric 0.16.10，合并后 classpath 70 项
Modrinth：搜索 sodium 返回 37 条结果
Java 自动安装：1.21.4 需要 Java 21 → Adoptium 下载 198 MB → 解压得到 temurin-21（21.0.13.1 LTS）
Java 自动安装：1.7.10 需要 Java 8 → 同样流程安装 jdk8u514（1.8.0_514）
真实启动：用自动装好的 Java 21 运行 1.21.4，在 xvfb 软件渲染下完成 LWJGL 初始化与资源图集加载
```

运行时需要 Java：1.20.5+ 用 Java 21，1.17–1.20.4 用 Java 17，更早版本用 Java 8。启动器会先探测本机 Java；若缺少所需版本，可在 设置 → 游戏 → Java 一键下载，或直接在启动时让启动器补装。

## 已知限制

- Java 自动安装需要访问 `api.adoptium.net` 与 GitHub Releases（Temurin 托管在 GitHub）；网络不通时会返回明确错误，可改用本机已装 JDK。
- `assets` 资源文件体积较大（数百 MB），安装过程默认按 96 并发下载，请留意磁盘占用与网络压力。
- 联机页只负责「发现」，进入游戏仍需在多人游戏里粘贴地址。
- 界面为静态复刻，没有 PCL2 的动画曲线与圆角窗口特效库。

## 声明

StartPro 是第三方独立实现，不是 PCL2 官方版本，与龙腾猫跃及 PCL2 官方无隶属关系。界面布局、分组规则与交互逻辑参考自 Plain Craft Launcher 2 的公开源码；PCL2 版权归龙腾猫跃所有，按《PCL 分发有限许可》发布，详见 [THIRD_PARTY_NOTICES.md](THIRD_PARTY_NOTICES.md) 与 [PCL2-PORTING.md](PCL2-PORTING.md)。Minecraft 是 Mojang Studios 的商标，本项目与 Mojang 无关联，请使用正版游戏。

## 鸣谢与第三方许可

- **龙腾猫跃（LTCat）／ Plain Craft Launcher 2**：版本选择页的页面结构、版本分组规则、文件夹菜单与交互细节参考自 PCL2 公开源码。项目：<https://github.com/Meloong-Git/PCL>；赞助：<https://meloong.com/afd/a/LTCat>。
- PCL2 以《PCL 分发有限许可》发布。本项目保留其署名与许可说明；如果后续直接复制 PCL 的大部分源码，必须按该许可的“重度使用”条款处理项目名称、关于页首位署名、源码公开与正版购买劝导等要求，不能只加一行鸣谢。
- Electron、Minecraft、Modrinth 与 Mojang Studios 的版权归各自权利人所有。

## 界面截图

`screenshots/` 目录下是实际运行截图：主页、下载、Mod 搜索、版本管理、设置、联机、更多、SPL 小助手、启动加载页，「全部版本选择器」（09/10 浏览器、11 Electron 内 925 个版本），以及 Java 自动安装（12 设置页列表与安装按钮、13 下载页所需 Java 已就绪），14 为自动装好 Java 21 后真实启动的 Minecraft 1.21.4 窗口。22 为按 PCL2 2.13.1.1 直接重做的「版本选择」整页（蓝色标题栏、文件夹列表、带数量的分组卡片），25 为文件夹右键菜单，26 为空文件夹的“无可用版本”状态，27 为「关于与鸣谢」中的 PCL2 署名与赞助链接，28–30 为最终 Windows 包内的版本选择、文件夹右键菜单与关于鸣谢页。24 为主页底部并排的「版本选择 / 版本设置」按钮。

主页、下载页与设置页按 PCL2 实机截图逐项对齐：主页为左侧全高白色面板（登录方式胶囊 / 64px 头像 / 用户名下拉 / 底部启动与版本按钮），下载页为「最新版本」卡片 + 正式版 / 预览版 / 远古版 / 愚人节版四条折叠栏，设置页为左侧「游戏 / 个性化 / 启动器 / 联机」白色侧栏与行式启动选项、内存滑条。

完整版本清单另见项目外层的 `Minecraft-全部版本清单.csv`（925 行，含类型与发布时间）。

## 打包安装包

```bash
npm i -D electron-builder
npm run dist          # 当前系统出安装包；--win / --mac / --linux 可指定目标
```

`package.json` 里已写好 `build` 配置（Windows NSIS、macOS dmg、Linux AppImage）。

## v1.5.24 修复

- 窗口位置持久化：主窗口移动或调整大小后防抖 500ms 保存 `launcherWidth`、`launcherHeight`、`launcherX`、`launcherY`，关闭窗口前立即冲刷；仅移动时只更新坐标，位置与尺寸均未变化时不重复写入配置；最大化、全屏、最小化期间不保存临时屏幕尺寸与位置，避免把最大化坐标写回普通窗口状态。首次启动无保存坐标时在主显示器工作区居中打开。
- 多显示器与离屏安全恢复：启动时根据 Electron `screen.getAllDisplays()` 的工作区恢复窗口——保存位置仍在某台显示器内时原样恢复；跨屏或部分越界时选择重叠面积最大的显示器并把窗口夹回其工作区；窗口大于当前显示器可用工作区时收缩到工作区尺寸（不低于最小 880×560）；原显示器被拔掉、分辨率变化导致坐标悬空或坐标非法时回退主显示器居中，避免启动后窗口“消失”在屏幕外。副屏与左侧/上方负坐标显示器均可正常恢复。
- 测试与文档：`window-state-test.js` 从 9 项扩展到 19 项（无显示器回退、首次居中、主/副/负坐标恢复、跨屏最大重叠选择、左上越界夹紧、超大窗口收缩、离屏回退、非法坐标回退、仅移动保存、重复位置跳过与关闭冲刷）；`main-launch-test.js` 47→50 项（主屏居中创建、位置/尺寸防抖保存、仅移动保存、最大化忽略、关闭冲刷、再次打开恢复位置，以及保存坐标失效时回退主屏居中）；README、根目录同步副本与 `运行说明.txt` 同步更新。

## v1.5.23 修复

- 内置启动器日志查看器：更多 → 百宝箱新增「启动器日志」入口，无需离开启动器即可只读查看最近 1000 行 `launcher.log` 及最多两份轮转历史（按时间升序拼接）；顶部显示当前显示行数 / 读取行数、错误与警告数量、日志文件数量与当前日志级别。支持「全部 / 问题（警告与错误）/ 仅错误」三档筛选、关键词搜索（不区分大小写，可与级别叠加）、重新读取、复制当前筛选结果到剪贴板、导出脱敏日志文件与打开日志目录；无匹配结果时复制/导出按钮自动禁用并给出提示。
- 日志导出与脱敏：新增 `logs:read`、`logs:copy`、`logs:export` IPC 与 `preload` 桥接；导出前按当前界面筛选条件重新读取最近 5000 行（含轮转历史），报告头部包含启动器版本、运行平台、导出时间、日志级别、筛选条件与行数，并对每行文本再次脱敏（令牌、Bearer、API Key、密码等不会出现在导出文件中），搜索条件中的换行会被压平。空结果不弹保存框；取消保存返回取消状态；导出成功写入一条审计日志；单次复制超过 2 MB 文本会被拒绝并提示改用导出。
- 日志读取辅助：新增 `core/log-viewer.js`（级别识别兼容 `[ERROR]`/`[WARN]` 标签与 `logger.error()` 写入的 `ERROR:`/`WARN:` 前缀，筛选、统计与导出文本生成均为纯函数）；`core/logger.js` 新增 `readRecent()`（跨轮转文件按时间升序读取尾部行数）与 `listFiles()`（当前日志置顶、含大小与修改时间），`tail()` 复用同一读取逻辑。
- 测试与文档：新增 `log-viewer-test.js`（14 项）；`logger-test.js` 14→18 项（跨轮转合并、尾部截断、文件列表、不可写目录安全返回）；`main-launch-test.js` 43→47 项（日志读取/统计/渲染层警告脱敏、剪贴板复制与超大文本拒绝、按筛选导出审计与空结果/取消分支）；`ui-smoke.js` 34→35 步（百宝箱启动器日志入口、全部/问题/仅错误筛选、搜索无结果与命中、复制、按级别导出与按钮恢复）。浏览器预览的 Mock 同步提供 `logs.read/copy/export` 与演示日志；README、根目录同步副本与 `运行说明.txt` 升到 1.5.23。

## v1.5.22 修复

- 启动器日志：设置 → 启动器的“日志级别”现在真正生效——`info` 记录启动、窗口创建、设置变更键名、启动游戏的请求/进程/退出/失败、更新检查与下载安装、未捕获异常及渲染层警告/错误；`debug` 额外记录启动参数摘要（账号类型、隔离、内存、窗口大小，不含令牌或完整命令）、窗口尺寸保存和渲染层普通输出。日志写入 `<userData>/logs/launcher.log`，单文件约 1 MB 自动轮转并保留 3 份；令牌、API Key、密码、Cookie 与 Bearer 凭据会自动脱敏，消息换行会被压平避免伪造日志行；目录不可写时静默跳过，不影响主流程。设置页新增“打开日志目录”按钮与日志路径提示。
- 窗口尺寸持久化：主窗口调整大小后防抖 500ms 保存 `launcherWidth`/`launcherHeight`，关闭窗口前立即冲刷；异常小尺寸限制为最小 880×560，最大化、全屏、最小化期间不写回屏幕尺寸，下次启动按上次保存的普通窗口尺寸恢复。
- 测试：新增 `logger-test.js`（14 项，覆盖级别过滤、轮转、脱敏、换行注入、不可写目录）与 `window-state-test.js`（9 项，覆盖防抖、最小尺寸、各窗口状态忽略、关闭冲刷与释放）；`main-launch-test.js` 34→43 项，验证主进程日志文件、设置日志级别实时切换、敏感值不落盘、打开日志目录 IPC 与主窗口 resize 持久化；`ui-smoke.js` 同步覆盖设置页日志级别切换、路径展示与打开日志目录按钮。

## v1.5.21 修复

- 设置保存字段：`settings:set` 现在和 `settings:get` 一样返回完整运行时信息（自动内存默认值、物理内存、下载源地址与配置目录），修复桌面端保存任意设置后内存卡片显示“物理内存未知/0 GB”、自动内存回退到 8192，以及“配置文件”一栏始终误显示“浏览器预览”的问题。
- 内存分配：全局与版本设置的内存滑条上限按物理内存动态放宽（约 75%，按 256 MB 对齐，至少保留 8 GB），16 GB 物理内存可手动分配到 12 GB、32 GB 可到 24 GB；全局内存新增“自动分配”复选框，可随时恢复自动模式。已保存的自定义值超过旧上限时不会被滑条截断。
- 局域网发现：设置 → 联机的“局域网发现”开关与“监听端口”现在真正控制联机页扫描；关闭后联机页按钮禁用、`lan:start` 明确拒绝，正在进行的监听会被停止并清理界面状态；默认端口 4445 继续兼容游戏广播的 4445/4446，自定义端口只监听指定端口，修改端口会停止旧监听并提示重新扫描；联机页显示真实的禁用/监听状态与启动失败原因。

## v1.5.20 修复

- CurseForge 兼容性：搜索结果只把匹配当前游戏版本与加载器的文件作为当前版本可下载文件；安装显式文件或自动挑最新文件时都会校验游戏版本、文件类型与加载器，没有兼容文件时明确报错，不再悄悄下载不兼容文件。
- CurseForge 搜索分页：Mod 搜索补齐「加载更多」，并统一按服务端实际返回条数推进分页游标，避免重复结果或空页让分页卡住。
- 账号管理：主页账号下拉框旁增加「管理」入口，可在弹窗内查看账号类型并删除账号，删除当前账号后自动同步到剩余账号；后端已有的 `accounts:remove` 现在有界面可用了。
- 外置账号诊断：全面检查改读外置账号实际的 `server` 字段（兼容旧 `authlibServer`），不再把合法外置账号误报为缺少验证服务器地址。
- 隐私与配置备份：账号 IPC 仅向渲染层返回 id/名称/类型/服务器等展示字段，访问令牌与 refresh token 只保留在主进程；版本配置导出/导入时同样剔除版本级 `javaPath` 本机路径。

## v1.5.19 修复

- 服务器列表：后端过滤空地址等异常条目后仍保留 `servers.dat` 原始索引，界面编辑/删除改用原始索引，修复异常条目后的服务器点击编辑打开“添加”或误删其他条目的问题。
- 游戏窗口大小：全局「默认大小 / 自定义」真正生效——默认大小固定 854×480，自定义才使用保存的宽高，版本设置可单独覆盖；默认模式下宽高输入禁用，切换模式会等待保存完成再重绘。
- 内容下载：资源包/光影包/数据包安装不再携带当前版本的 Fabric/Forge 等 Mod 加载器筛选，避免 Modrinth 版本列表被过滤为空；Mod 下载仍严格按加载器筛选。

## 回归测试

```bash
node scripts/selftest.js          # 核心：真实下载 + 参数构建 + 启动链路
node scripts/ui-smoke.js          # 界面：无头 Chromium 逐页点击，捕获 JS 异常
node scripts/diagnostics-test.js   # 全面检查：完整版本应通过，缺库版本应报失败
node scripts/updater-test.js       # 更新检查：重试、备用源、坏清单处理、更新包 .tmp 校验复用/损坏重下与清单 size 写错自动重探（19 项）
node scripts/net-test.js           # 下载看门狗、分段回退、断点续传与独立取消信号（41 项）：断流/卡死中断、备用源切换、校验、超时参数透传、分块失败/卡死快速回退、单连接与分段前缀续传、跨进程分段恢复与块哈希校验、identity 编码、完整 .tmp 复用、单连接/分段/fetchJson 独立取消、同目标合并下载按调用方取消与清理等待、全局取消立即移除控制器与旧作用域隔离回归
node scripts/launch-test.js        # 启动链路：重复依赖库去重、旧版 natives 分类器检查与安装/修复/启动共用标记及自动解压/修复/缓存、Java 16/17/21 兼容、auth_session 与直连参数、参数行引号解析、UTF-8 拆块与日志行拼接
node scripts/repair-test.js        # 版本修复：缺失/0 字节/截断客户端 jar 自动补全、继承版本回溯底座 jar、独立有效子 jar 复用、损坏子 jar 不遮蔽底座、自建版本不按体积阈值误判、ZIP 中央目录结构与全量本地文件头校验、natives 共享标记与本地库补回（31 项）
node scripts/launch-session-test.js # 启动并发门闩与取消令牌：并发启动拒绝、取消幂等、已取消旧流程可安全接管、旧取消不污染新启动、运行进程归属（24 项）
node scripts/main-launch-test.js    # 真实 main.js 启动 IPC 集成：并发拒绝、准备阶段取消、自动 Java 取消与立即接管、微软续期取消失效、任务全局取消后立即新开任务、运行状态清理、全局/版本窗口模式、设置返回运行时字段、联机发现开关与端口、账号 IPC 不返回令牌、启动器日志与主窗口位置/尺寸持久化（50 项，含日志查看读取/复制/导出 IPC、多显示器恢复与离屏回退）
node scripts/lan-test.js           # 局域网发现：默认/自定义监听端口、非法端口回退、MOTD 解析与颜色清洗、自定义端口实际 UDP 监听收包（10 项）
node scripts/logger-test.js         # 启动器日志：info/debug 过滤、1 MB 轮转保留 3 份、令牌/API Key/密码/Bearer 脱敏、换行压平、不可写目录不抛出（18 项）
node scripts/log-viewer-test.js     # 启动器日志查看辅助：级别识别、问题/仅错误筛选、关键词搜索、统计、导出头部与二次脱敏（14 项）
node scripts/window-state-test.js   # 主窗口位置/尺寸持久化：880×560 最小限制、多显示器恢复与夹紧、离屏回退、move/resize 防抖、最大化/全屏/最小化忽略、关闭立即冲刷与释放（19 项）
NODE_PATH=/tmp/tools/node_modules node scripts/verify-release.js ../StartPro-Launcher-1.5.24  # 发行包完整性：asar 核心文件、生产依赖（adm-zip）与干净环境模块加载校验
NODE_PATH=/tmp/tools/node_modules node scripts/content-test.js  # 内容管理：带版本号/点号的资源包与光影包文件夹启停删除、Mod 元数据与重复检测、重名与路径校验（23 项）
node scripts/modrinth-test.js      # Modrinth 安装：资源包/数据包忽略 Mod 加载器筛选、Mod 仍严格按加载器校验（3 项）
node scripts/curseforge-test.js    # CurseForge 安装：搜索索引与显式/自动文件选择的游戏版本、加载器严格校验，无兼容文件不下载（8 项）
node scripts/accounts-test.js      # 账号：Xbox Live/XSTS/Minecraft 请求体、设备码轮询、refresh 续期与取消信号、外置登录（21 项）
node scripts/authlib-test.js       # authlib-injector：SHA-256 校验、缓存复用、下载取消与立即重试不误删（4 项）
node scripts/version-test.js       # 版本目录：版本名校验、继承依赖查询、重命名同步 inheritsFrom/安装元数据与失败回滚（39 项）
node scripts/servers-test.js       # 服务器列表：版本隔离路径、servers.dat 读写、异常条目原始索引与增删改、地址校验、MOTD 与本地 Server List Ping（25 项）
NODE_PATH=/tmp/tools/node_modules node scripts/packexport-test.js  # 整合包与版本 ZIP 导出：隔离开关内容目录、加载器依赖识别、排除存档/日志/natives 与符号链接跳过（18 项）
NODE_PATH=/tmp/tools/node_modules node scripts/saves-test.js  # 存档导入：正常导入 / 同名自动改名 / 拒绝路径穿越、绝对路径与符号链接
node scripts/config-test.js        # 配置持久化：原子写入、备份自动恢复、损坏保留、默认值深拷贝、主配置/set/导入去原型污染键、版本级 javaPath 不进入备份（23 项）
node scripts/crash-test.js         # 崩溃分析：2MB+ latest.log 尾部异常、crash-report 头部 Description、全局日志回退
node scripts/installer-test.js     # 加载器：自定义版本名规范化、Forge 独立临时目录与失败清理、跨块 UTF-8 日志
NODE_PATH=/tmp/tools/node_modules node scripts/java-test.js  # Java 安装：选择优先级、Windows/Linux/macOS 解压命令、unzip 降级、macOS 深层目录探测、模拟完整安装与失败清理、下载/解压取消、同目录取消后立即重试（19 项）
NODE_PATH=/tmp/tools/node_modules node scripts/install-test.js  # 基础版本安装：自定义命名落盘、部分资源失败返回警告、安装即解压 natives 并写入共享标记、架构规则精确匹配（7 项）
NODE_PATH=/tmp/tools/node_modules node scripts/updater-test.js  # 更新检查、暂存解压安全与更新包续传复用、size 写错自动重探（19 项）
```

## 版本设置 / 更多页（PCL2 对齐）

- 版本设置页为独立全屏页面：164px 横排侧栏（概览/设置/Mod 管理/导出）、自绘标题栏、蓝色提示条、启动选项四行、内存三档单选与双进度条、服务器卡。
- 每版本设置持久化到 `versionSettings`，并覆盖隔离、内存、Java、窗口尺寸与服务器地址；支持自动连服。
- 更多页按 PCL2 帮助页重排：帮助/关于与鸣谢/百宝箱、搜索框、指南与常见问题折叠卡。
- 下载页最新版本卡显示发布时间，版本分组标题采用「正式版 (数量)」并带下拉箭头。


## v1.0.3 极致优化

- 外置登录：自动下载并校验 authlib-injector，启动时注入 `-javaagent`。
- 微软正版：设备码登录、Xbox/XSTS/Minecraft 资料交换、启动前 refresh token 自动续期。
- 安装/游戏日志：批量 IPC（安装每 200ms 或 60 行、游戏每 150ms 或 80 行），大幅降低 Forge 安装时 UI 卡顿。
- 启动选项：全屏启动、启动器最小化/关闭、进程优先级已真正生效。
- Mod 搜索：快照版本无结果时给出明确提示；搜索失败显示错误与重试。
- Forge 1.20.1 已用 Java 17 完整实装验证；authlib-injector 注入参数已实测生成。

# StartPro Launcher（SPL）

StartPro Launcher（简称 SPL）是以 Plain Craft Launcher 2（PCL2）界面为蓝本的开源 Minecraft 启动器：**布局与配色按 PCL2 实机截图逐页对齐**，底层是真实的 Mojang 下载与启动流程，而不是只有外壳的演示页。

Electron + 原生 HTML/CSS/JS，无前端框架依赖，Windows / macOS / Linux 均可运行。当前版本：**1.5.42**。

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
| 游玩辅助（彗星端） | ✅ | 下载侧栏新增「游玩辅助」，内置彗星端 Star Moon（Meteor Client）1.21 → 26.3 全正式版 17 个版本，对应 12 个「本体 + 汉化 + 依赖」单 jar 大杂烩包；只走 Star Moon 官方直链，下载时校验 SHA-256，直接放进当前版本的 `mods` 并替换旧的 Star Moon 包（含被内容管理禁用成 `.jar.disabled` 的旧包）；仅当前版本为对应 Fabric 版本时可点「下载到 mods」，其他版本行禁用并提示「先切该版本」，原版/Forge/NeoForge 提示「需 Fabric」或「版本不支持」，避免把不匹配的 jar 写进当前版本；主进程安装 IPC 也会二次校验当前版本确为 Fabric、游戏版本一致且存在对应官方包，并固定放进该版本隔离 mods |
| 整合包 | ✅ | 支持 Modrinth `.mrpack` 与 CurseForge `.zip`：自动识别格式、安装基础版本与加载器、下载全部文件、写入 overrides；Modrinth 热门/搜索与安装按当前游戏版本+加载器筛选，`client-overrides` 始终优先于同名 `overrides`，index 与覆盖文件都经路径规范化与大小写不敏感校验，不能改写版本元数据；两个平台的整合包都会在安装基础版本/加载器前完成名称冲突、覆盖路径与清单预检，失败时清理未完成版本及本轮新建的底座版本（保留已有版本与共享缓存）；版本设置可导出 `.mrpack` |
| 版本管理 | ✅ | 扫描 `versions/`，版本隔离、复制、重命名、删除、打开目录、查看主类 / Java 要求 / Mod 列表；重命名会自动同步版本目录、JSON、jar、独立设置与最近使用记录；导出单版本 ZIP 时排除存档、日志、natives、崩溃报告与符号链接，避免泄露个人数据或打进运行产物 |
| 版本修复 | ✅ | 版本设置 → 概览 → 「检查并修复」：沿 `inheritsFrom` 回溯检查客户端 jar，0 字节、截断或与官方清单不符且不是有效 ZIP 的 jar 会重新补全（含 Fabric/Forge 底座 jar）；ZIP 校验会核对 EOCD、中央目录偏移/条目数/签名，并逐个核对全部本地文件头签名与边界，仅凭伪造 EOCD 尾部或损坏中央目录的残片会被拒绝；子版本目录已有独立且有效的客户端 jar 时直接复用，不再额外下载底座；启动、启动前检查、诊断与修复共用同一解析逻辑，损坏子 jar 不会遮蔽完整底座 jar；逐个检查依赖库与 natives、资源索引与资源对象、旧版 `virtual` / `resources` 映射，只补缺失或大小不符的文件；即使 natives 分类器 jar 完好，只要本地库缺失或被误删也会直接解压补回并写入共享标记，复用下一次启动；依赖库与补全目标先去重，重复条目不会重复统计或重复排队；支持进度条与修复结果统计（含本地库补回数量） |
| 启动前完整性校验 | ✅ | 点击启动前先快速核对客户端 jar、当前系统所需依赖库与旧版 natives 分类器 jar；缺失、0 字节或损坏（非有效 ZIP 且大小与官方不符）的客户端 jar 会直接提示并引导到「版本设置 → 概览 → 检查并修复」，避免启动后才崩溃；重复的官方依赖条目只统计一次 |
| 启动并发与取消 | ✅ | 同一时间只允许一个启动流程处于准备阶段，并发重复启动会被直接拒绝；取消令牌按次隔离，取消只作用于当前那次启动、不会污染下一次启动；每次 IPC 调用拥有独立取消作用域，全局取消旧任务时立即从活动集合移除已中止控制器，旧任务在自身作用域内继续收尾清理，紧接着开始的新任务不会被误取消或加入正在取消的旧共享下载；准备阶段取消会立即中止本次自动安装 Java / authlib-injector 的下载与账号续期请求，旧流程尚未收尾时也能直接重新启动并安全接管门闩，旧流程不会误清新启动的进程状态或释放新门闩；启动准备或运行期间禁止删除、重命名、修复该版本 |
| 全局启动参数 | ✅ | 设置 → 游戏可填写全局 JVM 参数与游戏参数；版本设置里留空时自动继承全局，填写后优先使用该版本自己的参数 |
| 配置与更新安全 | ✅ | 配置采用临时文件 + fsync + 原子替换写入，每次保存保留上一份 `config.json.bak`；主配置损坏时自动从备份恢复并在界面提示，损坏文件另存为 `config.json.corrupt`；清空游戏文件夹不会写入空路径，旧配置遗留的空/非法 `gameDir` 启动时自动回退到文件夹列表首个有效目录或默认 `.minecraft`；搜索按钮在请求进行中仍可再次点击，旧请求不会覆盖新搜索；更新包解压前拦截 `../`、绝对路径、盘符与符号链接条目 |
| 崩溃分析 | ✅ | `crash-reports` 读取头部 Description；超过 2MB 的 `logs/latest.log` 改为读取尾部，不再漏掉日志末尾的异常堆栈与内存不足建议 |
| 空间清理 | ✅ | 更多 → 百宝箱 → 空间清理：统计并清理游戏日志、崩溃报告、启动器回收站，可勾选项目，不触碰存档、Mod 与资源文件 |
| 配置备份 | ✅ | 设置 → 启动器 → 配置备份：将主题、游戏与下载偏好导出为 JSON 并支持一键恢复；自动排除账号令牌、API Key、Client ID 与本机路径；导入时如果备份里的当前版本在本机不存在会忽略该字段并保留本机选择，日志级别与联机端口走同一套校验（非法值回退 info / 4445）并立即生效，导入改变联机开关或端口会关闭旧监听并按新配置重新绑定，导入结果与忽略的版本名会在设置页和 toast 中保留提示 |
| 高级启动参数 | ✅ | 版本设置支持独立 Java、全屏/窗口、远程服务器直连、自定义窗口标题与品牌信息、JVM 参数与自定义游戏参数（支持单/双引号包裹空格与未闭合引号容错）；修复版本级标题/品牌信息保存后不生效的问题 |
| 下载源测速 | ✅ | 设置 → 启动器 → 下载：一键实测官方源与 BMCLAPI 延迟，自动切换到更快的源并同步选中状态 |
| 资源文件下载 | ✅ 容错 | 单个资源下载失败会自动换镜像重试，仍失败只记录不阻断（缺音效不影响启动） |
| 账号 | ✅ 部分 | 离线登录（官方 UUID 算法）、外置登录（authlib-injector 兼容认证服务器）；微软正版登录需自备 Azure Client ID，默认未内置 |
| 联机 | ✅ 部分 | 顶栏「联机」入口；监听 UDP 4445 组播广播，自动发现「对局域网开放」的房间，一键复制地址；端口绑定失败、部分端口不可用、组播加入失败与运行中监听中断都会显示具体原因并复位状态；在线大厅/穿透仍需服务端 |
| 设置 | ✅ | 游戏目录、Java、内存、窗口、下载源、版本隔离、主题色、透明度、标题栏、背景图片/音乐、SPL 图标、CurseForge 官方 Key（可选，默认免 Key）、更新清单；手动切换到另一个游戏目录时自动清除旧目录的失效版本选择 |
| 启动加载页 | ✅ | 贴近 PCL2 的启动状态：镐子图标、正在启动游戏、版本名、进度条、当前步骤 / 登录方式 / 启动进度、你知道吗、取消按钮；接收主进程真实 launch:phase 进度；游戏 stdout/stderr 按完整行缓冲并用 StringDecoder 正确解码 UTF-8，跨块拆开的中文日志与末尾无换行内容不丢失、不截断 |
| 崩溃分析 | ✅ | 读取 `crash-reports` / `logs/latest.log`，提取 Description、Suspected Mods、Caused by 并给出排查建议 |
| 百宝箱 | ✅ | 新增存档管理（备份为 zip、还原为新世界不覆盖原存档、导入 zip 前校验条目并拒绝 ../ 路径穿越 / 绝对路径 / 符号链接、重复导入自动改名不覆盖、移入回收站）、截图管理（本地生成缩略图、大图预览、打开位置、删除）与服务器列表（读写 `servers.dat`，Minecraft Server List Ping 测速、MOTD、版本、在线人数，支持 SRV 解析与增删改，异常条目被忽略时仍保留 `servers.dat` 原始索引，后续修改/删除不会误伤其他服务器）；切换版本或游戏目录后自动刷新服务器、存档与截图列表，不再残留旧目录数据；并新增空间清理（日志 / 崩溃报告 / 回收站）与启动器日志查看（在启动器内只读查看最近 1000 行日志，可在全部日志（含轮转历史）、当前 launcher.log 与历史轮转文件之间切换，按全部 / 问题 / 仅错误筛选、关键词搜索、复制当前结果、按当前文件导出脱敏日志文件或打开日志目录），同时保留崩溃分析、检查更新、全面检查、启动参数预览等入口 |
| 自动更新 | ✅ Windows | 启动 5 秒后自动检查官方 `update.json`，检查时自带 3 次重试，GitHub Pages 偶发 503/超时时自动回退到仓库 main 分支的 raw 清单；发现新版本可一键下载、SHA-256 校验（GitHub 直连失败自动走 gh-proxy 镜像重试），清单可携带更新包大小，下载时跳过大小探测并把大小与 SHA-256 交给下载层，完整 `.tmp` 校验后直接复用、未完成残片从断点续传；若清单 `size` 与实际包大小不一致会自动去掉大小提示重新探测并重下一次（仍强制校验 SHA-256），不会因清单字段写错而无法更新；退出旧进程后自动替换并重启。配置与存档在 `%APPDATA%`，不会被覆盖；也在「更多 → 检查更新」手动触发 |
| 全面检查 | ✅ | 一键检查运行环境、游戏目录读写、磁盘余量、版本 JSON/jar/依赖库/资源索引、Java 匹配（与启动选择规则一致：1.17–1.20.4 可用 Java 21）、内存、账号、Mojang/BMCLAPI/Modrinth 连通性、最近日志异常；重复依赖库按唯一项统计；分通过/警告/失败三级，并给出可点击修复动作；结果页支持先「预览报告…」确认内容，再一键「复制反馈信息」或「导出报告…」，自动附带最近 5000 行脱敏启动器日志（含轮转历史）、按检查项重算评分并标注日志范围；预览长日志时默认折叠正文，可展开核对，复制/导出仍使用完整快照 |
| 问题反馈 | ✅ | 更多 → 反馈：可先预览只读报告确认内容，再一键复制或导出诊断与日志报告，或打开 GitHub Issues；报告对令牌、API Key、密码、Cookie、Bearer 与 JSON 敏感键二次脱敏，并把本机用户目录、游戏目录（含自定义文件夹列表）、配置目录与 Java 路径（含自定义盘符/挂载点、JSON 转义与 Windows 大小写不一致路径）替换为占位符，其他未识别的 POSIX（含中文首段目录）/Windows（含 `Program Files`、`My Documents` 以及未加引号的自定义带空格目录）/UNC 共享路径（含带空格共享名）统一替换为 `<本地路径>`（保留镜像 URL、数字斜杠、相对路径与路径后的说明文字）；预览后复制/导出沿用同一份报告快照，超过 200 行日志的预览默认折叠为前 80 行并可展开/收起 |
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
│   ├── logger.js        启动器本地日志：info/debug 过滤、轮转、按文件读取与敏感信息脱敏
│   ├── log-viewer.js   启动器日志级别识别、筛选、统计、文件范围与脱敏导出文本
│   ├── diagnostics.js   全面检查：运行环境、文件完整性、Java、网络、账号与日志异常
│   ├── diagnostics-report.js 诊断与反馈报告：重算评分、合并检查结果与脱敏日志、按最长路径优先替换用户目录/游戏目录/配置目录/Java 路径，并把其余未知绝对路径统一替换为 <本地路径>
│   ├── window-state.js  主窗口位置/尺寸防抖保存、最小尺寸限制与多显示器安全恢复
│   ├── clientjar.js     客户端 jar 解析（启动 / 检查 / 修复 / 诊断共用）
│   ├── packutil.js      整合包路径安全校验、版本元数据保护与失败清理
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
    ├── main-launch-test.js 主进程启动 IPC 集成回归（Electron/Java/Launch/LAN/Star Moon 桩，含配置导入与彗星端主进程兜底校验）
    ├── modrinth-test.js 资源包/数据包不受 Mod 加载器误过滤离线回归
    ├── authlib-test.js    authlib-injector 下载校验与取消重试回归
    ├── logger-test.js    启动器日志级别、轮转、脱敏与不可写目录回归
    ├── log-viewer-test.js 日志级别识别、筛选、统计与脱敏导出回归
    ├── diagnostics-report-test.js 诊断与反馈报告合并、评分重算、日志脱敏、已知路径替换、Windows 大小写不敏感、未知绝对路径与未加引号自定义带空格 Windows/UNC 路径通用匿名化回归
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

## v1.5.42 修复

- CurseForge 整合包覆盖路径绕过修复：`core/packutil.js` 统一先做反斜杠转换与 `path.posix.normalize`，再按大小写不敏感方式保护 `<整合包名>.json`、`<整合包名>.jar`、`.pcl2_install.json`。此前原始 ZIP 里的 `overrides/sub/../<整合包名>.json` 可绕过直接字符串比较，安装仍显示成功但版本 JSON 被配置覆盖、`inheritsFrom` 丢失导致无法启动；大小写变体在 Windows 上同样会绕过，现已一并拦截。
- 整合包安装前预检：Modrinth 与 CurseForge 都在安装基础版本/加载器之前完成同名整合包冲突检查、index 文件路径/下载地址校验、overrides/覆盖路径校验；CurseForge 还会提前解析清单中全部 Mod 的文件元数据。不合法整合包不再先下载安装原版与加载器后才报错，也不会留下无意义的底座安装。
- 失败清理本轮新建版本目录：两个平台安装失败时除清理未完成的整合包版本外，还会删除本轮新建的基础版本/加载器版本目录；安装前已经存在的版本与共享 `libraries` / `assets` 缓存保持不变，避免失败后版本列表残留半成品底座。
- 回归：`scripts/modrinth-test.js` 15→19 项（非法 index 在安装基础版本前失败且不请求清单/客户端、同名整合包冲突提前拒绝、下载失败清理本轮新建基础版本、下载失败保留预先存在的基础版本）；`scripts/curseforge-test.js` 22→29 项（`../` 与大小写变体覆盖路径都不能改写元数据、非法覆盖路径与无效 Mod 元数据提前失败不装底座、同名冲突提前拒绝、下载失败清理新建底座并保留已有底座、正常整合包写入继承/Mod/规范化覆盖文件）。其余测试计数不变（27 组离线回归、58 步界面冒烟、95 项主进程集成）。

## v1.5.41 修复

- Modrinth 整合包按当前版本/加载器筛选：`core/modrinth.js` 新增并导出 `pickPackVersion`，安装整合包时按当前 Minecraft 版本与加载器过滤版本列表，优先正式版；没有兼容文件时明确报“没有找到兼容 X / loader 的 Modrinth 整合包文件”，不再默认下载项目最新但版本/加载器不匹配的整合包（此前在 1.21.4 Fabric 环境下会选中并下载最新 1.20.1 Forge 整合包）。
- 下载页 Modrinth 整合包搜索/热门/安装联动：热门列表、关键词搜索与安装请求都携带当前 `gameVersion` 与 `loader`（整合包加载器过滤与 CurseForge 同源一致），避免先展示一堆不兼容整合包再安装失败。
- `client-overrides` 覆盖优先级修正：整合包内 `overrides/` 先作为基础层写入，`client-overrides/` 再覆盖同名文件，结果不再依赖 ZIP 条目顺序；基础独有配置继续保留。
- 覆盖路径与元数据保护：Modrinth index 的 `files[].path` 与 `overrides`/`client-overrides` 都经过统一的目录越界与元数据保护校验，禁止改写 `<整合包名>.json`、`<整合包名>.jar`、`.pcl2_install.json`；非法路径在并发下载前统一拦截，失败后清理整包版本目录，不留下半成品。
- 回归：`scripts/modrinth-test.js` 11→15 项（兼容正式版选择跳过不兼容/alpha、无兼容整合包拒绝下载、`client-overrides` 条目逆序仍优先、index 保护版本 JSON/JAR/安装元数据且不下载）；`scripts/ui-smoke.js` 57→58 步（Modrinth 整合包热门、搜索与安装均携带当前版本/加载器）。其余测试计数不变（27 组离线回归）。

## v1.5.40 修复

- 局域网发现启动失败不再被静默吞掉：`core/lanscan.js` 的 `startLanScan` 返回可等待的 `ready` 与实时 `status`，明确区分端口绑定失败（权限不足、端口占用、地址不可用）、部分端口失败、组播加入失败和运行中 socket 错误；全部端口失败时 `lan:start` 返回可读中文原因并释放失败监听，至少一个端口成功时保留可用端口并透传告警；`bind` 完成前停止监听也会在回调到达后释放 socket，避免监听泄漏。
- 联机界面新增监听失败与网络告警反馈：联机页显示“监听失败”状态、具体错误/组播告警和“已开始监听，但存在网络提示”提示；`preload.js` 新增 `lan:status` 事件，运行中监听意外中断会立即复位扫描状态、停止过期清理并提示重试；修改端口、关闭发现或导入配置时同步清理旧错误与告警。
- CurseForge 必需前置元数据查询失败改为明确失败并回滚：`installDependencies` 不再记录日志后跳过无法解析的必需前置，避免把缺前置的 Mod 当成功安装；已暂存主文件与已下载前置随事务一起清理，安装前已有同名文件保持不变。
- 前置文件校验复用与损坏修复：CurseForge 主文件/前置与 Modrinth 前置统一按大小/SHA-1 校验后复用，校验一致时不重复下载；本地文件损坏或被替换时会重新下载并整体替换，不再仅凭“文件存在”误判前置已安装。
- 回归：`scripts/lan-test.js` 13→20 项（绑定权限不足、默认双端口部分失败、组播加入失败告警、运行中出错推送、提前停止取消与延迟回调释放 socket、真实监听就绪状态）；`scripts/main-launch-test.js` 92→95 项（绑定失败释放实例、启动告警透传、运行中 `lan:status` 通知）；`scripts/curseforge-test.js` 20→22 项（主文件与前置复用不重复下载、损坏前置重下修复、前置元数据缺失回滚主文件）；`scripts/modrinth-test.js` 9→11 项（主文件与前置复用、损坏前置重下修复且主文件继续复用）；`scripts/ui-smoke.js` 56→57 步（监听失败原因与状态展示、组播告警展示、重新启动清理旧错误、停止监听清理告警）。其余测试计数不变（27 组离线回归）。

## v1.5.39 修复

- Modrinth 与 CurseForge 单个 Mod 安装统一改为事务式暂存：`core/modrinth.js` 与 `core/curseforge.js` 先把主文件和各级必需前置下载、校验到目标目录下的 `.spl-install-*` 临时目录，全部成功后再统一落位；主文件已存在且大小/SHA-1 校验一致时直接复用，不重复下载。
- 失败不残留残缺安装：前置没有兼容版本、前置下载失败或嵌套前置失败时，清理暂存目录，不留下缺前置的主 Mod 或半截前置；安装前已存在的同名文件保持原内容，成功后整体替换并清理 `.spl-backup-*` 备份与暂存目录，不误删其他 Mod。
- 回归：`scripts/modrinth-test.js` 6→9 项（前置失败回滚刚下载的主文件、保留安装前已有同名文件、嵌套前置失败一并回滚且不误删其他 Mod、成功替换旧主文件并清理暂存/备份、显式不兼容前置仍拒绝）；`scripts/curseforge-test.js` 16→20 项（前置下载失败回滚主文件、保留已有同名主文件、成功整体替换并清理暂存、校验一致的主文件复用不重复下载）；其余测试计数不变（界面冒烟 56 步、27 组离线回归、主进程集成 92 项）。

## v1.5.38 修复

- CurseForge Mod 文件名误伤：`core/curseforge.js` 的 `kindMatchesFile` 此前对所有文件一律用 `/server/i` 过滤，导致 `servercore-fabric-1.5.8+1.21.4.jar` 这类文件名含 Server 的 Mod 在搜索/显式下载/自动选择时被判定为“不是当前下载类别支持的文件”。现在 `server` 过滤只作用于整合包等非 Mod 文件，真实 ServerCore 与离线回归用例都能正常选择并下载。
- CurseForge 整合包兼容性：新增 `pickPackFile`，整合包安装接收当前 `gameVersion`/`loader`；显式 `fileId` 同样校验游戏版本与加载器，无 `fileId` 时不再无脑取最新任意文件，而是按版本+加载器筛选并跳过服务端专用包，没有兼容文件时明确报错。下载页安装 CurseForge 整合包时同步传入当前版本与加载器。
- CurseForge 覆盖目录：`installPack` 读取 `manifest.json` 的 `overrides` 字段（默认 `overrides`），支持自定义覆盖目录（如 `client-overrides/cfg`），拒绝 `..` 等越界目录，并保护 `.pcl2_install.json` 不被整包覆盖。
- Modrinth 前置依赖兼容性：`core/modrinth.js` 新增 `versionFits`；递归安装必需前置时，显式 `version_id` 也会校验当前游戏版本/加载器，不兼容时改找同项目的兼容版本；没有兼容版本时明确失败，不再静默下载任意最新版本（此前可能把不同 MC 版本或其它加载器的前置装进 mods）。
- 测试与文档：`scripts/curseforge-test.js` 8→16 项（Server 文件名 Mod、整合包搜索与显式/自动兼容筛选、服务端包跳过、自定义覆盖目录）；`scripts/modrinth-test.js` 3→6 项（缺失兼容前置/显式不兼容版本拒绝下载、兼容前置选择）；`scripts/ui-smoke.js` 55→56 步（CurseForge 整合包安装携带版本与加载器）；两份 README、`运行说明.txt` 与源码版本号/UA 升到 1.5.38，重建 `StartPro-Web.html`。

## v1.5.37 修复

- 在线账号启动 UUID：`core/launch.js` 新增 `normalizeUuid` 与 `accountUuid`，从本地实际保存 UUID 的 `account.id` 读取（兼容旧 `uuid` 字段与 32 位十六进制写法，非法值回退离线算法）。此前只读取 `account.uuid`，而微软登录、外置登录与离线登录保存的账号都使用 `id`，导致正版/外置账号启动时 `--uuid` 与旧版 `--session` 第三段错用按用户名计算的离线 UUID；现在微软与外置账号都会使用真实 UUID，离线账号仍与 `OfflinePlayer` 算法一致。
- 正版 XUID：`core/accounts.js` 在 XSTS 验证成功后保留 `DisplayClaims.xui[0].xid` 为账号的 `xuid`，续期时随完整登录链路刷新，启动参数 `--xuid ${auth_xuid}` 不再为空。
- 版本隔离截图目录：`core/screenshots.js` 新增 `screenshotsDir`，`screenshots:openDir` 在版本隔离开启且已选版本时打开游戏实际写入的 `versions/<id>/screenshots` 并自动建目录；关闭隔离或未选版本时才回退全局 `screenshots`，不再从百宝箱点「截图目录」却打开空的全局目录。
- 测试与文档：`scripts/launch-test.js` 补充本地保存形态的微软/外置账号 UUID、XUID、32 位 id 规范与非法 id 回退断言；`scripts/accounts-test.js` 21→22 项（XSTS XUID 采集）；`scripts/main-launch-test.js` 90→92 项（版本隔离打开当前版本截图目录、关闭隔离/未选版本回退全局）；两份 README、`运行说明.txt` 与源码版本号升到 1.5.37，重建 `StartPro-Web.html`。

## v1.5.36 修复

- 局域网房间真实地址与复制：`core/lanscan.js` 读取 UDP 广播的来源地址 `rinfo.address`（去掉 IPv4 映射前缀 `::ffff:`）并写入房间的 `host`，联机页不再把所有房间固定显示为 `127.0.0.1`；房间键值改为「主机 + 房间端口」，同一房间重复广播或同时发到 4445/4446 时不会重复建卡，不同主机恰好同端口/同世界名时也不会互相覆盖。非法 `[AD]` 端口（非数字/0/负数/小数/超范围）直接忽略，不再生成 `host:NaN`。
- 复制地址与房间生命周期：联机页「复制地址」改为复制真实的 `host:port`（此前误复制成「世界名:端口」），双击房间卡片同样复制该地址；新增 `clipboard:writeText` IPC、preload 桥接与网页预览 Mock，桌面端不再依赖 `file://` 下可能不可用的 `navigator.clipboard`，并限制非文本与超过 1 MB 的内容。房间超过 15 秒未再次广播会自动清理（每 5 秒检查一次，停止监听/关闭发现/导入修改端口时立即停止计时器并复位状态），重绘时保留手动连接输入框草稿与焦点；同一房间 MOTD 变化时原地更新而不是新增卡片。
- 配置导入联动：导入备份关闭局域网发现或修改监听端口后，设置页同步清除「监听中」状态与旧房间并停止过期清理计时器，不再出现界面显示监听中但后端 socket 已关闭、需要点两次才能重新扫描的问题。
- 测试与文档：`scripts/lan-test.js` 10→13 项（非法房间端口忽略、广播来源主机规范化、真实来源 `host` 与稳定键值）；`scripts/main-launch-test.js` 89→90 项（`clipboard:writeText` 写入房间地址并拒绝非文本/超大内容且不覆盖已有剪贴板）；`scripts/ui-smoke.js` 53→55 步（真实主机显示、复制正确地址、过期清理与草稿/焦点保留、清理计时器随扫描启停、导入配置改端口同步复位）；两份 README 与 `运行说明.txt` 升到 1.5.36，重建 `StartPro-Web.html`。

## v1.5.35 修复

- 窗口不透明度统一校验：`core/config.js` 新增 `normalizeWindowOpacity` 与 `WINDOW_OPACITY_MIN/MAX`（50–100 的整数；空白、非数字、布尔、非有限值与 0/负数回退默认 100；1–49 抬到 50；超过 100 封顶 100），加载旧配置与 `Config.set` 时规范全局 `windowOpacity`，不再把 `-5`、`9999`、`"abc"` 原样留在配置中。
- 主进程与导入防线：主窗口首次创建、`settings:set` 与配置备份导入统一用规范化后的值调用 `setOpacity`；`settings:set`/导入返回规范化后的实际设置，不再向窗口层传递负数、字符串或超过 100% 的小数。网页预览 Mock 在读取本地设置、保存与导入备份时同步校验。
- 设置页个性化：不透明度滑条增加 `step="1"` 与百分比数值显示，拖动时实时更新，保存时按同一规则修正；历史非法配置在设置页显示为规范化后的值。新增 `.pers-opacity-val` 样式。
- 测试与文档：`scripts/config-test.js` 32→35 项（旧配置与 `Config.set` 窗口不透明度规范化、`normalizeWindowOpacity` 边界）；`scripts/main-launch-test.js` 86→89 项（非法旧配置启动时按 100% 应用、`settings:set` 负数/过小/超大/字符串规范化并验证实际窗口 `setOpacity` 值、导入备份越界值规范化）；`scripts/ui-smoke.js` 52→53 步（不透明度滑条范围、实时百分比、20→50、9999→100 与负数回退 100）；两份 README 与 `运行说明.txt` 升到 1.5.35，重建 `StartPro-Web.html`。

## v1.5.34 修复

- 内存上限统一校验：`core/config.js` 新增 `normalizeMemoryLimit`（0 表示自动；非零值规范为 512–1048576 MB 的整数；负数、空白、非数字回退自动；过小抬到 512；超大封顶 1 TB）并在加载旧配置、`Config.set` 时规范化全局 `maxMemory` 与 `versionSettings.*.maxMemory`；版本设置若为 `memoryMode=custom` 但内存已被规范为 0 时自动改为 `auto`，避免界面显示“自定义”却按全局/自动内存启动。
- IPC 与启动防线：`main.js` 的 `settings:set`、配置备份导入、`versions:settings:set` 使用同一内存规则并返回实际保存值，`effectiveLaunch` 读取全局/版本内存时再次规范化；`core/launch.js` 的 `-Xmx` 构建也加入同一防线，修复负数全局内存此前会被当作 512 MB 最小值分配、而非自动内存的问题；网页预览 Mock 在读取、保存、导入与版本设置时同步校验。
- 版本弹窗与设置页：版本设置弹窗 `#vMem` 增加 `0–1048576` 范围提示与保存时自动修正，输入负数/过小/超大值时立即同步输入框并 toast 提示“最大内存需为 0（自动）或 512–1048576 MB，已调整为 X”；设置页与版本详情页显示和滑条也改用规范化后的内存值。
- 测试与文档：`scripts/config-test.js` 28→32 项（旧配置与 `Config.set` 全局/版本内存规范化、无效自定义模式修正、`normalizeMemoryLimit` 边界）；`scripts/main-launch-test.js` 79→86 项（`settings:set` / `versions:settings:set` 内存规范化并验证实际传入启动选项）；`scripts/ui-smoke.js` 51→52 步（版本弹窗非法最大内存自动修正与提示）；`scripts/launch-test.js` 新增负数/过小/超大内存启动参数断言；两份 README 与 `运行说明.txt` 升到 1.5.34，重建 `StartPro-Web.html`。

## v1.5.33 修复

- 游戏窗口宽高输入规范化：设置页「游戏窗口」与版本设置弹窗的宽高输入框均限制为 1–16384 的正整数；负数、0、空白或非数字输入会回退对应默认值（宽 854 / 高 480），小数四舍五入，超大值封顶 16384，输入框立即同步实际保存值并提示调整结果，不再出现保存负数或 `999999` 且重绘后仍原样显示的问题。
- 配置与 IPC 统一防线：`core/config.js` 新增 `normalizeGameDimension` 并在加载旧配置、`Config.set` 写入时规范化全局 `gameWidth/gameHeight` 与 `versionSettings.*.windowWidth/windowHeight`；主进程 `settings:set`、配置备份导入与 `versions:settings:set` 使用同一规则校验并返回实际保存值；网页预览 Mock 同步在读取、保存、导入与版本设置时应用；旧配置里的负数/超大窗口尺寸会在启动时自动修正。
- 微软登录弹窗取消防回写：`PCL.modal` 新增 `onClose` 回调，关闭按钮、取消按钮、遮罩与 Esc 都会立即触发清理；微软正版登录弹窗关闭时立刻停止轮询并调用新增的 `accounts:msaCancel` 通知主进程撤销在途设备码流程；`accounts:msaPoll` 在请求前后检查取消标记，取消后返回 `{cancelled:true}` 且不保存账号、不切换当前账号；渲染层轮询返回后再校验弹窗是否仍打开，晚到结果不会写入账号列表或弹出“已登录”提示。
- 测试与文档：`scripts/config-test.js` 25→28 项（旧配置/`Config.set` 全局与版本窗口宽高规范化、`normalizeGameDimension` 边界）；`scripts/main-launch-test.js` 73→79 项（`settings:set` / `versions:settings:set` 窗口 clamp、取消后在途/预先设备码不写账号、未取消流程正常保存）；`scripts/ui-smoke.js` 48→51 步（设置页与版本弹窗非法宽高修正、关闭微软登录弹窗忽略在途轮询）；两份 README 与 `运行说明.txt` 升到 1.5.33，重建 `StartPro-Web.html`。

## v1.5.32 修复

- 下载搜索请求竞态：`renderer/js/pages/download.js` 修复「加载更多」返回前发起新搜索时分页标记未清理、新结果的「加载更多」按钮一直停在“正在加载…”的问题；旧请求晚到不会再覆盖较新的 Mod 或整合包结果；切换 Modrinth / CurseForge 内容源时立即递增请求 token 并清空分页状态，避免旧源结果在切换间隙回写或闪现；搜索进行中不再禁用搜索按钮，可直接修改关键词再次搜索并由 token 让旧请求自动失效。
- 整合包搜索乱序：Modrinth 整合包搜索改为先校验 token 再写入 `packSearch`，较早发出的请求晚返回也不会覆盖较新搜索，重绘时不再显示过期整合包列表。
- 版本设置安装加载器弹窗：`renderer/js/pages/versions.js` 为加载器版本列表增加请求序号，快速切换 Fabric / Forge / NeoForge / Quilt 时旧列表晚到会被丢弃，不再出现下拉框显示 Forge、选中值却是 Fabric 版本并拿错版本号安装的问题；提交安装前再次校验所选版本属于当前加载器列表。
- 游戏目录空值防护：设置页清空「游戏文件夹」不再保存空路径，而是提示“游戏目录不能为空，已保留原目录”并恢复输入框；主进程 `settings:set` 忽略空白、非字符串或含 NUL 的 `gameDir`，保留原目录与文件夹列表，合法路径先去首尾空白；网页预览 Mock 同步同样校验；`core/config.js` 在加载旧配置时自动修复历史遗留的空/非法 `gameDir`（优先沿用文件夹列表中首个有效目录，否则回退默认 `.minecraft`）并清理无效文件夹条目，避免升级后仍停在“版本全丢了”的状态。
- 测试与文档：`scripts/config-test.js` 23→25 项（空白/非法 `gameDir` 自动修复与默认回退）；`scripts/main-launch-test.js` 71→73 项（空白/非字符串/含 NUL 目录忽略并保留文件夹列表、合法目录去空白）；`scripts/ui-smoke.js` 43→48 步（清空游戏目录保留原目录、旧「加载更多」不阻塞新搜索、切换 Mod 内容源作废旧请求、整合包搜索乱序不覆盖新结果、切换加载器不被旧列表覆盖）；两份 README 与 `运行说明.txt` 升到 1.5.32，重建 `StartPro-Web.html`。

## v1.5.31 修复

- 配置备份导入修正：`main.js` 的 `settings:import` 不再把备份中来自另一台电脑、在本机不存在的 `version` 直接写入配置，而是忽略该字段并保留本机当前版本，避免导入后当前版本悬空；导入的 `logLevel` 和 `lanPort` 现在与 `settings:set` 使用同一套校验（非法日志级别回退 `info`、非法端口回退 `4445`），日志级别立即切换到 `launcherLog` 并记录 `source: "import"` 审计事件；导入关闭联机发现或改变端口时立即 `close()` 旧扫描器，下次 `lan:start` 按新配置建立监听；返回值补充 `ignoredVersion` 与 `versionKept`。
- 导入结果提示保留：`renderer/js/pages/settings.js` 将导入/导出结果保存在 `pageData.configBackupMsg` 并在重绘模板中渲染，修复设置页重绘及异步个性化刷新后 `#configBackupResult` 被清空的问题；存在被忽略版本时 toast 与结果区提示“已忽略本机不存在的版本「…」”。网页预览 Mock 同步支持导入返回 `ignoredVersion`。
- 彗星端安装主进程兜底：`main.js` 的 `starmoon:install` 在下载前再次读取并合并版本 JSON，校验目标版本确为 Fabric 加载器（拒绝原版/Forge/NeoForge/Quilt）、`mcVersion` 等于该版本继承链的基础游戏版本（拒绝跨版本误装）、且 `starmoon.resolve(mcVersion)` 存在对应官方包；即使渲染层状态过期或被绕过，也不会把错误版本的 Star Moon 写进当前版本 mods。
- 自定义带空格 Windows/UNC 路径匿名化：`core/diagnostics-report.js` 对未加引号的盘符路径与 UNC 共享路径改为按空格分段解析，带分隔符的分段、能衔接后续路径的目录分段以及首字母/数字开头的末尾独立名称（如 `D:\\My Custom Folder\\mod.jar`、`E:\\Users\\John Doe`、`\\nas\\My Share\\save.dat`）整体替换为 `<本地路径>`，同时保留后续中文说明、小写英文说明（如 `failed to write`）以及同一行后面的其他路径（递归处理候选吞并部分）；此前的 `C:\\Program Files`、`D:\\My Documents` 等已知目录与引号路径行为不变。
- 测试与文档：`scripts/diagnostics-report-test.js` 17→18 项（自定义带空格 Windows/UNC 路径整体匿名化、多个路径与英文说明保留）；`scripts/main-launch-test.js` 63→71 项（配置导入忽略不存在版本、非法端口/日志级别规范化并立即生效、关闭/重建联机监听、缺失备份错误，以及彗星端主进程拒绝非 Fabric/版本不匹配/无官方包并放行匹配版本）；`scripts/ui-smoke.js` 42→43 步（导入配置在设置页保留忽略版本提示并刷新设置状态）；主进程测试桩新增可配置 `dialog.showOpenDialog` 与 `lanscan` / `starmoon` 桩；README、根目录同步副本与 `运行说明.txt` 升到 1.5.31，重建 `StartPro-Web.html`。

## v1.5.30 修复

- 游玩辅助下载门禁：`renderer/js/pages/download.js` 新增 `starMoonGate`，仅当当前版本是受支持的 Fabric 版本时，才允许对应版本行点击「下载到 mods」；其余行按钮禁用并分别标注「未选版本 / 先切该版本 / 需 Fabric / 版本不支持」，悬停显示完整原因，点击处理函数内再次校验防止绕过。修复此前在 1.21.11 Fabric 版本里仍能点击 1.21.4 行、把错误版本彗星端装进当前 mods 的问题；同时修复 `primary` 按钮禁用时仍被后面的 `.btn.primary` 渐变覆盖、白字叠浅蓝对比度不足的问题（`base.css` 新增 `.btn.primary:disabled` 灰底深字规则）；禁用行降低文字透明度，页脚说明与当前版本横幅保持同步。
- 彗星端旧包清理：`core/starmoon.js` 替换旧包时同时匹配 `.jar` 与 `.jar.disabled`，重新下载会清掉被内容管理禁用的旧 Star Moon 包以及当前版本同名的 `.disabled` 副本，最终只保留新下载的启用 jar；下载失败直接抛错，不会提前删除任何现有文件。
- 通用路径匿名化边界：`core/diagnostics-report.js` 修复中文首段 POSIX 路径因首段正则只认 ASCII 而在最后一个 ASCII 段被截断替换、残留 `/用户/张三/文档` 前缀的问题；首段与后续段均支持中文且首段需含字母/中文/下划线，`/12/34/56` 这类数字斜杠与 `相对/中文/路径` 保持原样；未加引号的 `C:\Program Files`、`C:\Program Files (x86)`、`D:\My Documents`、`/home/me/My Games/save.dat` 等带空格系统/用户目录先整体暂存内部空格再按单段替换，避免末尾 `Files` / `Documents` / `Games` 泄漏。
- 测试与文档：新增 `scripts/starmoon-test.js` 6 项（版本表/别名解析、错误输入、隔离目录下载与旧包/禁用包清理、同名 `.disabled` 清理、下载失败保护、非隔离共享 mods）；`scripts/diagnostics-report-test.js` 15→17 项（中文首段 POSIX 与数字斜杠、带空格目录整体匿名化）；`scripts/ui-smoke.js` 41→42 步（游玩辅助 Fabric 当前行可点、其他 16 行禁用并显示「先切该版本」、原版行「需 Fabric」、不支持版本全部禁用、恢复后点击下载出现 `star-moon-1.21.4.jar` 提示）；`package.json` 增加 `test:starmoon`；README、根目录同步副本、`运行说明.txt` 升到 1.5.30，重建 `StartPro-Web.html`。

## v1.5.29 修复

- 未知本地路径通用匿名化：`core/diagnostics-report.js` 新增并导出 `redactGenericPaths`，在用户目录/游戏目录/配置目录/Java 路径等已知占位符替换之后，把残留的 Windows 盘符路径（含正/反斜杠、JSON 双反斜杠、引号内与无引号含空格路径）、UNC 共享路径与 POSIX 绝对路径（支持中文子目录）统一替换为 `<本地路径>`；处理前临时保护 `http(s)` 镜像/接口 URL，最后还原，避免查询串里的斜杠被误改，同时保留相对路径、版本号、日期与普通除法斜杠；设置 `redactUnknownPaths: false` 可关闭通用匿名化，已知占位符不会被二次改写。
- 超长日志预览折叠：报告预览弹窗在附带日志超过 200 行时默认只展示检查结果、日志头部与前 80 行，并明确标注已折叠行数；提供「展开全部日志（N 行）/ 收起日志正文（仅看摘要）」切换与 `aria-expanded` 状态，复制与导出始终沿用原 `previewId` 完整快照，不受折叠状态影响；短报告（≤200 行）与不包含日志段的预览保持原文展示。
- 界面说明与测试：全面检查弹窗与更多 → 反馈页同步说明未知绝对路径统一替换为 `<本地路径>` 及长日志折叠行为；`diagnostics-report-test.js` 12→15 项（未知 POSIX/Windows/UNC 路径匿名化、URL/相对路径/版本/日期/除法保留、占位符不重复替换、合并报告路径覆盖与关闭开关）；`main-launch-test.js` 62→63 项（主进程预览报告中的未知绝对路径脱敏与镜像 URL 保留）；`ui-smoke.js` 40→41 步（320 行日志预览默认折叠、展开显示完整正文、复制携带同一 `previewId`、收起恢复摘要）；README、根目录同步副本与 `运行说明.txt` 升到 1.5.29，`StartPro-Web.html` 重建。

## v1.5.28 修复

- 修复重复 IPC 注册导致启动失败：`main.js` 曾两次注册 `diagnostics:copyReport`，真实 Electron 的 `ipcMain.handle` 遇到重复通道会直接抛错并令主进程启动阶段异常；现已移除重复注册，并在 `main-launch-test.js` 的 `ipcMain` 桩中加入与 Electron 一致的重复注册抛错及 IPC 通道唯一性断言，避免同类问题再次漏过测试。
- 预览快照与复制/导出一致：`diagnostics:previewReport` 新增 `previewId` 并缓存报告快照（最多 5 份、15 分钟有效）；预览弹窗中的复制与导出携带该 `previewId`，主进程优先复用同一份报告文本，确保用户确认过的内容与实际写入剪贴板或文件的内容完全一致，不受预览后新增日志或传入检查结果变化影响；快照过期或缺失时回退为重新生成；网页预览 Mock 同步支持。
- 路径脱敏范围扩大：报告除用户目录、当前游戏目录与配置目录外，还会把游戏文件夹列表中的其他自定义目录、设置中全局/当前版本配置的 Java 路径与自动探测到的 Java 路径替换为 `<游戏目录>` / `<Java路径>` 占位符；Windows 盘符与反斜杠路径改为大小写不敏感匹配，修复日志与配置中盘符或目录名大小写不一致时绕过脱敏的问题，POSIX 路径仍保持大小写敏感。
- 测试与文档：`diagnostics-report-test.js` 11→12 项（Windows 路径普通/正斜杠/JSON 转义大小写不一致均脱敏，POSIX 大小写保持敏感）；`main-launch-test.js` 59→62 项（IPC 通道唯一注册、预览后复制/导出原样复用快照、自定义游戏文件夹与全局/版本/探测到的 Java 路径脱敏）；`ui-smoke.js` 40 步同步校验预览复制/导出携带 `previewId`；README、根目录同步副本与 `运行说明.txt` 升到 1.5.28，`StartPro-Web.html` 重建。

## v1.5.27 修复

- 报告先预览再发送：全面检查结果页与更多 → 反馈均新增「预览报告…」，通过新增 `diagnostics:previewReport` IPC 生成与复制/导出一致的完整报告，在只读弹窗中显示评分、附带日志行数、字符数、日志范围与全文；确认内容后可直接在预览窗口内复制到剪贴板或导出文件，取消导出保留预览，操作失败会显示原因并恢复按钮；预览本身不改剪贴板、不写文件，只记录审计日志，且反馈页预览仍会自动重新运行全面检查。
- 自定义路径隐私加固：`core/diagnostics-report.js` 新增 `redactLocalPaths`，按最长路径优先把已知本地目录（主进程传入游戏目录 `<游戏目录>` 与配置目录 `<配置目录>`，以及用户目录 `<用户目录>`）的普通路径、正/反斜杠与 JSON 转义形式替换为占位符，修复游戏目录位于用户目录之外（其他盘符/挂载点）时绝对路径原样出现在反馈报告中的隐私缺口；游戏目录位于用户目录内时优先显示更具体的占位符。
- 界面与测试：全面检查弹窗新增预览按钮并纳入忙碌状态同步，预览弹窗采用等宽只读滚动区，窄屏下模态框底部按钮自动换行；反馈页按钮改为仅更新文字节点，修复执行复制/导出/预览后图标被纯文本替换丢失的问题；`renderer/js/api.js` 网页预览 Mock 同步提供 `previewReport`；`diagnostics-report-test.js` 9→11 项（外部盘符/挂载点最长路径优先、JSON 转义、嵌套目录占位、合并报告替换），`main-launch-test.js` 57→59 项（预览不改剪贴板与审计、无有效结果自动重查、配置/游戏/用户目录占位），`ui-smoke.js` 38→40 步（全面检查与反馈页先预览再复制/导出、反馈预览自动检查）；README、根目录同步副本与 `运行说明.txt` 升到 1.5.27，`StartPro-Web.html` 重建。

## v1.5.26 修复

- 问题反馈入口补齐：更多页新增「反馈」侧栏页（与首次启动提示「更多 → 反馈」一致），提供「复制反馈信息」「导出反馈报告…」「打开 GitHub Issues」三个按钮，另有全面检查与启动器日志快捷入口；反馈页复制/导出时由主进程自动重新运行全面检查，确保报告反映当前真实环境。
- 全面检查一键附带日志：全面检查弹窗底部新增「复制反馈信息」「导出报告…」按钮，检查完成后可用，复用当前显示的检查结果生成「诊断与日志报告」，自动附带最近 5000 行脱敏启动器日志（含轮转历史与日志范围），内容包含启动器版本、平台、诊断时间、游戏版本、重算后的评分/结论、分组检查明细与建议操作；无有效结果时主进程自动重新检查，尚无日志时仍可生成 0 行日志的报告。增加重查序号与生成中按钮禁用，避免连续点击导致旧检查结果覆盖新结果。
- 报告脱敏加固：新增纯函数模块 `core/diagnostics-report.js`，对检查结果结构校验并按检查项重算评分与统计（不信任传入分数），对诊断详情与日志逐行二次脱敏，将本机用户目录（含 Windows JSON 反斜杠转义路径）替换为 `<用户目录>`；`core/logger.js` 的 `redactText` 补充识别 JSON 键值形式的 `accessToken`/`apiKey`/`password` 等敏感字段，日志与报告均不会残留原文。
- 主进程与网页预览：新增 `diagnostics:copyReport` / `diagnostics:exportReport` IPC 与 `preload` 桥接，支持日志范围白名单回退、取消保存、2 MB 剪贴板限制与复制/导出审计日志；`renderer/js/api.js` 网页预览 Mock 同步提供一键复制/导出演示报告；`renderer/css/diagnostics.css` 与 `pages.css` 补充报告说明和反馈页样式及窄屏自适应。
- 测试与文档：新增 `diagnostics-report-test.js`（9 项，覆盖检查结果规整/评分重算、报告结构、筛选与脱敏、JSON 敏感键、用户目录替换、空日志）；`logger-test.js` 20→21 项（JSON 敏感键脱敏）；`main-launch-test.js` 53→57 项（报告复制、筛选导出与审计范围、取消、无结果自动重查）；`ui-smoke.js` 36→38 步（全面检查弹窗复制/导出、反馈页一键复制/导出/External 链接/日志与检查入口）；README、根目录同步副本与 `运行说明.txt` 升到 1.5.26，`StartPro-Web.html` 重建。

## v1.5.25 修复

- 日志查看器按文件切换：更多 → 百宝箱 → 启动器日志工具栏新增日志文件下拉框，可在「全部日志（含轮转历史）」、当前 `launcher.log` 与最多两份历史轮转文件（`launcher.1.log`、`launcher.2.log`，带当前/历史标记与文件大小）之间切换；读取、级别筛选、关键词搜索、统计与空结果提示都只针对所选文件，切换后保持当前筛选条件，刷新后若原文件已被轮转清理会自动回到全部日志。
- 日志按文件导出与安全校验：`logs:read` 与 `logs:export` 支持 `file` 参数，只接受 `listFiles()` 列出的文件名，路径穿越、未知名称与非法值统一回退全部日志；`core/logger.js` 新增白名单校验的 `readFile()`，可单独读取当前日志或某份轮转文件尾部；导出报告头部新增「日志范围」字段（全部日志（含轮转历史）或单文件 xxx），筛选与脱敏逻辑不变；导出审计日志记录本次范围；浏览器预览 Mock 同步提供两份演示日志文件与按文件导出。
- 测试与文档：`logger-test.js` 18→20 项（按文件名读取当前/轮转文件、仅取尾部行数、拒绝路径穿越与未知/越界文件名）；`log-viewer-test.js` 14→17 项（文件选择白名单、范围描述与单文件报告）；`main-launch-test.js` 50→53 项（`logs:read` 按文件读取、非法回退、`logs:export` 单文件报告范围与审计）；`ui-smoke.js` 35→36 步（日志文件选项、切换当前/历史文件、统计与单文件导出参数）；README、根目录同步副本与 `运行说明.txt` 升到 1.5.25，`StartPro-Web.html` 重建。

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
node scripts/ui-smoke.js          # 界面：无头 Chromium 逐页点击（58 步，含非法窗口宽高/最大内存/窗口不透明度修正、局域网真实主机/复制/过期清理/监听失败与组播告警、微软登录取消、搜索竞态、加载器切换与 CurseForge/Modrinth 整合包安装参数回归），捕获 JS 异常
node scripts/diagnostics-test.js   # 全面检查：完整版本应通过，缺库版本应报失败
node scripts/diagnostics-report-test.js # 诊断与反馈报告：结果规整与评分重算、合并报告结构、日志筛选与二次脱敏、用户/游戏/配置/Java 路径替换、Windows 大小写不敏感、未知 POSIX（中文首段）/Windows（带空格目录与自定义空格目录）/UNC 路径匿名化（18 项）
node scripts/updater-test.js       # 更新检查：重试、备用源、坏清单处理、更新包 .tmp 校验复用/损坏重下与清单 size 写错自动重探（19 项）
node scripts/net-test.js           # 下载看门狗、分段回退、断点续传与独立取消信号（41 项）：断流/卡死中断、备用源切换、校验、超时参数透传、分块失败/卡死快速回退、单连接与分段前缀续传、跨进程分段恢复与块哈希校验、identity 编码、完整 .tmp 复用、单连接/分段/fetchJson 独立取消、同目标合并下载按调用方取消与清理等待、全局取消立即移除控制器与旧作用域隔离回归
node scripts/launch-test.js        # 启动链路：重复依赖库去重、旧版 natives 分类器检查与安装/修复/启动共用标记及自动解压/修复/缓存、Java 16/17/21 兼容、本地账号 id 的真实 UUID 与 XUID、auth_session 与直连参数、参数行引号解析、UTF-8 拆块与日志行拼接
node scripts/repair-test.js        # 版本修复：缺失/0 字节/截断客户端 jar 自动补全、继承版本回溯底座 jar、独立有效子 jar 复用、损坏子 jar 不遮蔽底座、自建版本不按体积阈值误判、ZIP 中央目录结构与全量本地文件头校验、natives 共享标记与本地库补回（31 项）
node scripts/launch-session-test.js # 启动并发门闩与取消令牌：并发启动拒绝、取消幂等、已取消旧流程可安全接管、旧取消不污染新启动、运行进程归属（24 项）
node scripts/main-launch-test.js    # 真实 main.js 启动 IPC 集成：并发拒绝、准备阶段取消、自动 Java 取消与立即接管、微软续期取消失效、任务全局取消后立即新开任务、运行状态清理、全局/版本窗口模式与窗口尺寸/内存上限/窗口不透明度规范化、设置返回运行时字段、联机发现开关与端口、监听失败/告警/中断事件、剪贴板写入 IPC、配置备份导入校验与生效、彗星端安装兜底校验、账号 IPC 不返回令牌、微软登录取消后晚到轮询不写账号、启动器日志、诊断报告、隔离截图目录与主窗口位置/尺寸持久化（95 项，含 IPC 通道唯一注册、日志查看按文件读取/非法回退/单文件导出与审计、诊断报告复制/预览/导出/取消/自动重查、预览快照一致、自定义游戏文件夹/Java/未知绝对路径脱敏、空白/非法游戏目录防护、版本隔离截图目录与全局回退、多显示器恢复与离屏回退）
node scripts/lan-test.js           # 局域网发现：默认/自定义监听端口、非法端口回退、MOTD 解析与颜色清洗、真实来源主机与稳定房间键、绑定失败/组播告警/运行中中断/提前停止处理与真实 UDP 收包（20 项）
node scripts/logger-test.js         # 启动器日志：info/debug 过滤、1 MB 轮转保留 3 份、令牌/API Key/密码/Bearer/JSON 敏感键脱敏、换行压平、不可写目录不抛出、按白名单文件名单独读取轮转文件（21 项）
node scripts/log-viewer-test.js     # 启动器日志查看辅助：级别识别、问题/仅错误筛选、关键词搜索、统计、日志文件选择与范围、导出头部与二次脱敏（17 项）
node scripts/window-state-test.js   # 主窗口位置/尺寸持久化：880×560 最小限制、多显示器恢复与夹紧、离屏回退、move/resize 防抖、最大化/全屏/最小化忽略、关闭立即冲刷与释放（19 项）
NODE_PATH=/tmp/tools/node_modules node scripts/verify-release.js ../StartPro-Launcher-1.5.42  # 发行包完整性：asar 核心文件、生产依赖（adm-zip）与干净环境模块加载校验
node scripts/starmoon-test.js      # 游玩辅助·彗星端：版本表与别名解析、下载落盘隔离/共享目录、旧包与禁用包替换、下载失败保护（6 项）
NODE_PATH=/tmp/tools/node_modules node scripts/content-test.js  # 内容管理：带版本号/点号的资源包与光影包文件夹启停删除、Mod 元数据与重复检测、重名与路径校验（23 项）
node scripts/modrinth-test.js      # Modrinth 安装：资源包/数据包加载器筛选、前置兼容校验、事务式失败回滚、主/前置校验复用、整合包版本/加载器筛选、client-overrides 优先级、版本元数据保护、安装前预检与失败清理新建底座（19 项）
node scripts/curseforge-test.js    # CurseForge 安装：Search/Server 文件名、版本与加载器严格校验、覆盖目录、事务式失败回滚、前置元数据失败回滚、主/前置校验复用、整合包覆盖路径保护与安装前预检/失败清理（29 项）
node scripts/accounts-test.js      # 账号：Xbox Live/XSTS/Minecraft 请求体、XUID 采集、设备码轮询、refresh 续期与取消信号、外置登录（22 项）
node scripts/authlib-test.js       # authlib-injector：SHA-256 校验、缓存复用、下载取消与立即重试不误删（4 项）
node scripts/version-test.js       # 版本目录：版本名校验、继承依赖查询、重命名同步 inheritsFrom/安装元数据与失败回滚（39 项）
node scripts/servers-test.js       # 服务器列表：版本隔离路径、servers.dat 读写、异常条目原始索引与增删改、地址校验、MOTD 与本地 Server List Ping（25 项）
NODE_PATH=/tmp/tools/node_modules node scripts/packexport-test.js  # 整合包与版本 ZIP 导出：隔离开关内容目录、加载器依赖识别、排除存档/日志/natives 与符号链接跳过（18 项）
NODE_PATH=/tmp/tools/node_modules node scripts/saves-test.js  # 存档导入：正常导入 / 同名自动改名 / 拒绝路径穿越、绝对路径与符号链接
node scripts/config-test.js        # 配置持久化：原子写入、备份自动恢复、损坏保留、默认值深拷贝、主配置/set/导入去原型污染键、版本级 javaPath 不进入备份、历史空 gameDir 自动修复、全局/版本游戏窗口宽高、内存上限与窗口不透明度规范化（35 项）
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

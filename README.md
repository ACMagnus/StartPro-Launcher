# StartPro Launcher（SPL）

StartPro Launcher（简称 SPL）是以 Plain Craft Launcher 2（PCL2）界面为蓝本的开源 Minecraft 启动器：**布局与配色按 PCL2 实机截图逐页对齐**，底层是真实的 Mojang 下载与启动流程，而不是只有外壳的演示页。

Electron + 原生 HTML/CSS/JS，无前端框架依赖，Windows / macOS / Linux 均可运行。当前版本：**1.5.92**。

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
| 版本方块图案 | ✅ | 所有版本名前绘制等距像素方块：草方块=正式版、命令方块=快照、石头=远古版、熔炉=Forge、白羊毛=Fabric、淡紫羊毛=Quilt、紫珀=NeoForge、钻石=OptiFine、工作台=整合包；纯内联 SVG，无外部图片 |
| 原版安装 | ✅ | 从 Mojang 版本清单拉取，下载客户端 jar、70+ 依赖库、资源文件与资源索引，全程 SHA-1 校验、16~32 并发、失败重试 |
| 版本覆盖 | ✅ | 清单里的**全部 936 个版本**：103 正式版 / 761 快照 / 26 远古 Beta / 35 远古 Alpha；旧版本自动建立 `assets/virtual/*` 与 `resources` 目录 |
| 版本选择器 | ✅ | 下载页弹窗内可搜索版本号、按正式版/快照/远古筛选，已安装版本会打标 |
| 版本选择页 | ✅ | 直接对照 PCL2 2.13.1.1：蓝色独立标题栏 + 返回箭头、左侧文件夹列表、右侧可安装 Mod / 收藏夹 / 常规版本 / 不常用版本 / 愚人节版本 / 整合包分组；卡片标题带数量，旧版自动折叠，按发布时间排序，支持选用、收藏、版本设置和删除；版本设置中的直连服务器地址在保存时校验端口与 IPv6/方括号格式，非法地址不会落盘 |
| 版本文件夹 | ✅ | 左侧文件夹列表支持新建 .minecraft、添加已有文件夹、切换和右键移出列表；移出只删记录不删文件，切换后自动刷新版本并重新选择可用版本；默认目录显示“官方启动器文件夹”，自定义目录显示父文件夹名 |
| 启动游戏 | ✅ | 按官方格式构建 JVM 参数与 classpath，处理 `inheritsFrom` 合并、参数规则（rules）、离线 UUID（与官方 MD5 算法一致），日志实时回传；旧版 natives 本地库在安装、修复与启动前共用同一套准备逻辑：统一解压到临时目录后替换并写入 `.spl-natives.json` 标记，新装版本首次启动直接命中标记不重复解压，natives 目录被清理、本地库被误删或版本从其他启动器迁移过来时自动补回，无需重装；依赖库规则按当前系统架构精确匹配（arm64 / x86_64 / x86），不再把 x86 规则误套到 x64 |
| Fabric 安装 | ✅ | 通过 meta.fabricmc.net 安装，自动装好原版底座，版本命名同 PCL2（`1.21.4-Fabric 0.16.10`）；选 Fabric 会按 PCL 默认行为一起安装 Fabric API；安装前先校验名称冲突与 Fabric profile 配置，失败会清理本轮新建的基础版本与未完成的加载器目录（保留已有版本与共享缓存） |
| Mod / 数据包 / 资源包 / 光影 | ✅ | Modrinth + CurseForge 全量搜索（CurseForge 默认免 Key 镜像，PCL2 同款开箱即用）；自动落到当前版本的 `mods` / `datapacks` / `resourcepacks` / `shaderpacks`；自动递归安装必需前置 |
| 游玩辅助（彗星端） | ✅ | 下载侧栏新增「游玩辅助」，内置彗星端 Star Moon（Meteor Client）1.21 → 26.3 全正式版 17 个版本，对应 12 个「本体 + 汉化 + 依赖」单 jar 大杂烩包；只走 Star Moon 官方直链，下载时校验 SHA-256，直接放进当前版本的 `mods` 并替换旧的 Star Moon 包（含被内容管理禁用成 `.jar.disabled` 的旧包）；仅当前版本为对应 Fabric 版本时可点「下载到 mods」，其他版本行禁用并提示「先切该版本」，原版/Forge/NeoForge 提示「需 Fabric」或「版本不支持」，避免把不匹配的 jar 写进当前版本；主进程安装 IPC 也会二次校验当前版本确为 Fabric、游戏版本一致且存在对应官方包，并固定放进该版本隔离 mods |
| 整合包 | ✅ | 支持 Modrinth `.mrpack` 与 CurseForge `.zip`：自动识别格式、安装基础版本与加载器、下载全部文件、写入 overrides；Modrinth 热门/搜索与安装按当前游戏版本+加载器筛选，`client-overrides` 始终优先于同名 `overrides`，index 与覆盖文件都经路径规范化与大小写不敏感校验，不能改写版本元数据；两个平台的整合包都会在安装基础版本/加载器前完成名称冲突、覆盖路径与清单预检，失败时清理未完成版本及本轮新建的底座版本（保留已有版本与共享缓存）；整合包内的 Forge/NeoForge 安装器按基础游戏版本解析兼容 Java（1.12.2 等旧版缺 Java 8 时自动补装），不再统一使用系统最高版本 Java；版本设置可导出 `.mrpack`，导出时沿继承链读取父加载器的元数据/依赖库坐标，自定义名称的加载器版本也能写入正确依赖 |
| 版本管理 | ✅ | 扫描 `versions/`，版本隔离、复制（启动/运行中拦截，软链接版本复制为独立真实目录，先在隐藏暂存目录完成复制与改写后原子提交，避免强杀留下半成品占用名称，残留暂存目录由启动/列表刷新自动回收，失败自动回滚）、重命名、删除、打开目录、查看主类 / Java 要求 / Mod 列表；加载器类型沿 `inheritsFrom` 链优先依据版本 JSON 的 `type` / `mainClass` 判定，再回退目录名关键词，自定义名称的 Fabric / Quilt / Forge / NeoForge 及其衍生整合包都能正确显示，整合包展示名不会造成误判；重命名会在改名前校验源目录/版本 JSON 与目标路径（含失效软链接），同步更新版本目录、JSON、jar、独立设置与最近使用记录，配置保存失败时连同子版本 `inheritsFrom` / `.pcl2_install.json` 的 `parentId` 一起回滚；导出单版本 ZIP 时排除存档、日志、natives、崩溃报告与符号链接，避免泄露个人数据或打进运行产物 |
| 版本修复 | ✅ | 版本设置 → 概览 → 「检查并修复」：沿 `inheritsFrom` 回溯检查客户端 jar，0 字节、截断或与官方清单不符且不是有效 ZIP 的 jar 会重新补全（含 Fabric/Forge 底座 jar）；ZIP 校验会核对 EOCD、中央目录偏移/条目数/签名，并逐个核对全部本地文件头签名与边界，仅凭伪造 EOCD 尾部或损坏中央目录的残片会被拒绝；子版本目录已有独立且有效的客户端 jar 时直接复用，不再额外下载底座；启动、启动前检查、诊断与修复共用同一解析逻辑，损坏子 jar 不会遮蔽完整底座 jar；逐个检查依赖库与 natives、资源索引与资源对象、旧版 `virtual` / `resources` 映射，只补缺失或大小不符的文件；即使 natives 分类器 jar 完好，只要本地库缺失或被误删也会直接解压补回并写入共享标记，复用下一次启动；依赖库与补全目标先去重，重复条目不会重复统计或重复排队；支持进度条与修复结果统计（含本地库补回数量） |
| 启动前完整性校验 | ✅ | 点击启动前先快速核对客户端 jar、当前系统所需依赖库与旧版 natives 分类器 jar；缺失、0 字节或损坏（非有效 ZIP 且大小与官方不符）的客户端 jar 会直接提示并引导到「版本设置 → 概览 → 检查并修复」，避免启动后才崩溃；重复的官方依赖条目只统计一次 |
| 启动并发与取消 | ✅ | 同一时间只允许一个启动流程处于准备阶段，并发重复启动会被直接拒绝；取消令牌按次隔离，取消只作用于当前那次启动、不会污染下一次启动；每次 IPC 调用拥有独立取消作用域，全局取消旧任务时立即从活动集合移除已中止控制器，旧任务在自身作用域内继续收尾清理，紧接着开始的新任务不会被误取消或加入正在取消的旧共享下载；准备阶段取消会立即中止本次自动安装 Java / authlib-injector 的下载与账号续期请求，旧流程尚未收尾时也能直接重新启动并安全接管门闩，旧流程不会误清新启动的进程状态或释放新门闩；启动准备或运行期间禁止删除、重命名、修复该版本 |
| 全局启动参数 | ✅ | 设置 → 游戏可填写全局 JVM 参数与游戏参数；版本设置里留空时自动继承全局，填写后优先使用该版本自己的参数 |
| 配置与更新安全 | ✅ | 配置采用临时文件 + fsync + 原子替换写入，每次保存保留上一份 `config.json.bak`；主配置损坏时自动从备份恢复并在界面提示，损坏文件另存为 `config.json.corrupt`；清空游戏文件夹不会写入空路径，旧配置遗留的空/非法 `gameDir` 启动时自动回退到文件夹列表首个有效目录或默认 `.minecraft`；搜索按钮在请求进行中仍可再次点击，旧请求不会覆盖新搜索；更新包解压前拦截 `../`、绝对路径、盘符与符号链接条目；旧配置/手工编辑留下的非法主题色与枚举值在加载和保存时自动回退默认值（主题色统一为小写 `#rrggbb`），版本设置逐项剔除非法枚举与直连地址并忽略非对象条目；外部链接只允许 http/https/mailto，拒绝 file://、javascript: 等危险协议，系统打开失败会提示具体操作与原因 |
| 崩溃分析 | ✅ | `crash-reports` 读取头部 Description；超过 2MB 的 `logs/latest.log` 改为读取尾部，不再漏掉日志末尾的异常堆栈与内存不足建议；「打开崩溃目录」仅允许当前游戏目录及当前隔离版本下的 crash-reports/logs，沿用本次崩溃分析的版本并解析符号链接真实路径（拒绝指向游戏目录外的链接），返回实际打开路径 |
| 空间清理 | ✅ | 更多 → 百宝箱 → 空间清理：统计并清理游戏日志、崩溃报告、启动器回收站，可勾选项目，不触碰存档、Mod 与资源文件 |
| 配置备份 | ✅ | 设置 → 启动器 → 配置备份：将主题、游戏与下载偏好导出为 JSON 并支持一键恢复；自动排除账号令牌、API Key、Client ID 与本机路径；导入时如果备份里的当前版本在本机不存在会忽略该字段并保留本机选择，日志级别与联机端口走同一套校验（非法值回退 info / 4445）并立即生效，导入改变联机开关或端口会关闭旧监听并按新配置重新绑定，导入结果、忽略的版本名与跳过的无效字段数会在设置页和 toast 中保留提示 |
| 高级启动参数 | ✅ | 版本设置支持独立 Java、全屏/窗口、远程服务器直连、自定义窗口标题与品牌信息、JVM 参数与自定义游戏参数（支持单/双引号包裹空格与未闭合引号容错）；修复版本级标题/品牌信息保存后不生效的问题 |
| 下载源测速 | ✅ | 设置 → 启动器 → 下载：一键实测官方源与 BMCLAPI 延迟，自动切换到更快的源并同步选中状态；版本清单回退到备用源后，后续安装与全面检查自动沿用实际可用的源，全面检查会按当前源给出切换官方源或 BMCLAPI 的正确建议 |
| 资源文件下载 | ✅ 容错 | 单个资源下载失败会自动换镜像重试，仍失败只记录不阻断（缺音效不影响启动） |
| 账号 | ✅ 部分 | 离线登录（官方 UUID 算法）、外置登录（authlib-injector 兼容认证服务器）；微软正版登录需自备 Azure Client ID，默认未内置 |
| 联机 | ✅ 部分 | 顶栏「联机」入口；监听 UDP 4445 组播广播，自动发现「对局域网开放」的房间，一键复制地址；端口绑定失败、部分端口不可用、组播加入失败与运行中监听中断都会显示具体原因并复位状态；在线大厅/穿透仍需服务端 |
| 设置 | ✅ | 游戏目录、Java、内存、窗口、下载源、版本隔离、主题色、透明度、标题栏、背景图片/音乐、SPL 图标、CurseForge 官方 Key（可选，默认免 Key）、更新清单；手动切换到另一个游戏目录时自动清除旧目录的失效版本选择 |
| 启动加载页 | ✅ | 贴近 PCL2 的启动状态：镐子图标、正在启动游戏、版本名、进度条、当前步骤 / 登录方式 / 启动进度、你知道吗、取消按钮；接收主进程真实 launch:phase 进度；游戏 stdout/stderr 按完整行缓冲并用 StringDecoder 正确解码 UTF-8，跨块拆开的中文日志与末尾无换行内容不丢失、不截断 |
| 崩溃分析 | ✅ | 读取 `crash-reports` / `logs/latest.log`，提取 Description、Suspected Mods、Caused by 并给出排查建议 |
| 百宝箱 | ✅ | 新增存档管理（备份为 zip、还原为新世界不覆盖原存档、导入 zip 前校验条目并拒绝 ../ 路径穿越 / 绝对路径 / 符号链接、重复导入自动改名不覆盖、移入回收站）、截图管理（本地生成缩略图、大图预览、打开位置、删除）与服务器列表（读写 `servers.dat`，Minecraft Server List Ping 测速、MOTD、版本、在线人数，支持 SRV 解析与增删改，异常条目被忽略时仍保留 `servers.dat` 原始索引，后续修改/删除不会误伤其他服务器；读写 `servers.dat` 前校验真实路径边界，拒绝指向游戏目录之外、悬空或非普通文件的条目，并用全新临时文件原子保存；顶层 `saves` / `screenshots` 目录是文件、失效软链接或指向文件时直接给出明确错误而不是显示空列表；导入存档与打开截图目录前同样校验对应根目录；备份目录 `backups` / `backups/saves` 异常时备份列表、新建备份、打开目录与解析备份都给出明确错误而不是空列表或底层异常；删除存档/截图时同步清理普通根与版本隔离根下指向同一真实目标的残留别名）；切换版本或游戏目录后自动刷新服务器、存档与截图列表，不再残留旧目录数据；并新增空间清理（日志 / 崩溃报告 / 回收站）与启动器日志查看（在启动器内只读查看最近 1000 行日志，可在全部日志（含轮转历史）、当前 launcher.log 与历史轮转文件之间切换，按全部 / 问题 / 仅错误筛选、关键词搜索、复制当前结果、按当前文件导出脱敏日志文件或打开日志目录），同时保留崩溃分析、检查更新、全面检查、启动参数预览等入口 |
| 自动更新 | ✅ Windows | 启动 5 秒后自动检查官方 `update.json`，检查时自带 3 次重试，GitHub Pages 偶发 503/超时时自动回退到仓库 main 分支的 raw 清单；发现新版本可一键下载、SHA-256 校验（GitHub 直连失败自动走 gh-proxy 镜像重试），清单可携带更新包大小，下载时跳过大小探测并把大小与 SHA-256 交给下载层，完整 `.tmp` 校验后直接复用、未完成残片从断点续传；若清单 `size` 与实际包大小不一致会自动去掉大小提示重新探测并重下一次（仍强制校验 SHA-256），不会因清单字段写错而无法更新；退出旧进程后自动替换并重启。配置与存档在 `%APPDATA%`，不会被覆盖；也在「更多 → 检查更新」手动触发 |
| 全面检查 | ✅ | 一键检查运行环境、游戏目录读写、磁盘余量、版本 JSON/jar/依赖库/资源索引、Java 匹配（与启动选择规则一致：1.17–1.20.4 可用 Java 21/25，1.20.5+ 可由 Java 25 等更高版本运行）、内存、账号、Mojang/BMCLAPI/Modrinth 连通性、最近日志异常；重复依赖库按唯一项统计；分通过/警告/失败三级，并给出可点击修复动作；结果页支持先「预览报告…」确认内容，再一键「复制反馈信息」或「导出报告…」，自动附带最近 5000 行脱敏启动器日志（含轮转历史）、按检查项重算评分并标注日志范围；预览长日志时默认折叠正文，可展开核对，复制/导出仍使用完整快照 |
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
| Forge / NeoForge | ✅ | 优先从 BMCLAPI 镜像下载 installer（失败回退官方）并以 `--installClient` 运行，跑完把目录重命名为 PCL2 风格（`1.20.1-Forge 47.4.29`）；版本列表优先走 BMCLAPI，失败时自动回退官方 maven-metadata，并读取 promos 标记推荐版；安装前先做名称冲突预检，底座安装或安装器失败时清理本轮新建的基础版本及安装器生成的半成品目录（保留已有版本）；安装器按基础游戏版本解析兼容 Java（1.12.2 用 Java 8，1.17+ 用 Java 17，1.20.5+ 用 Java 21/25），缺 Java 时自动补装对应大版本。需要本机 Java 与网络 |
| OptiFine / Quilt | ✅ | OptiFine 从 optifine.net 自动拿令牌下载官方安装器，headless 调用 `optifine.Installer` 完成补丁；沿用设置中手动指定且版本匹配的 Java（旧版可用 Java 8），缺少兼容 Java 时自动下载，并把实际 Java 主版本传给安装器决定 `--add-exports` 参数；安装前拒绝与原版同名/目标重名，安装后校验版本 JSON 再落位，失败会清理本轮新建的版本目录；Quilt 通过 meta.quiltmc.org 安装，安装前预检名称冲突与 profile 配置，失败会清理本轮新建的基础版本与加载器目录；自定义名称的 Quilt 版本也能在版本列表正确识别 |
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
│   ├── server-address.js 直连服务器地址解析（启动参数与配置校验共用）
│   ├── launch-session.js 启动并发门闩与单次启动取消令牌
│   ├── logger.js        启动器本地日志：info/debug 过滤、轮转、按文件读取与敏感信息脱敏
│   ├── log-viewer.js   启动器日志级别识别、筛选、统计、文件范围与脱敏导出文本
│   ├── diagnostics.js   全面检查：运行环境、文件完整性、Java、网络、账号与日志异常
│   ├── diagnostics-report.js 诊断与反馈报告：重算评分、合并检查结果与脱敏日志、按最长路径优先替换用户目录/游戏目录/配置目录/Java 路径，并把其余未知绝对路径统一替换为 <本地路径>
│   ├── window-state.js  主窗口位置/尺寸防抖保存、最小尺寸限制与多显示器安全恢复
│   ├── trash.js        本地回收站：系统回收站不可用时安全移动到游戏目录内 .spl-trash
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
    ├── saves-test.js    存档导入回归（正常导入 / 同名不覆盖 / 拒绝路径穿越与符号链接 / 过滤内部临时目录中的幽灵存档 / 保留手工点前缀版本存档）
    ├── screenshots-test.js 截图路径边界回归（正常读取 / 拒绝软链接逃逸 / 允许整目录迁移 / 过滤内部临时目录中的幽灵截图 / 保留手工点前缀版本截图）
    ├── cleaner-test.js  空间清理安全回归（软链接重定向跳过 / 版本目录软链清理 / 整目录迁移 / 仅忽略严格内部临时目录）
    ├── trash-test.js    本地回收站边界回归（正常退回 / 同名不覆盖 / 拒绝外部或内部重定向）
    ├── config-test.js   配置原子写入、备份恢复、写入失败回滚/严格模式与导入安全回归
    ├── crash-test.js    崩溃分析超长日志尾部读取、真实路径边界与崩溃目录白名单回归
    ├── installer-test.js 加载器命名、临时目录清理与安装器日志回归
    ├── loader-test.js   Fabric / Quilt / Forge / NeoForge 安装预检、失败回滚与自定义名称识别回归
    ├── optifine-test.js OptiFine 安装 JSON 校验、已有版本保护与失败回滚回归
    ├── install-test.js  基础版本安装与资源失败警告回归
    ├── java-test.js     Java 自动安装、跨平台解压与深层目录探测回归
    ├── accounts-test.js 微软 Xbox/XSTS 登录请求体与账号流程回归
    ├── version-test.js  版本重命名引用同步、版本名校验、回滚、损坏版本 JSON 跳过、继承链加载器识别、版本复制事务、严格内部临时目录识别与临时目录清理回归
    ├── servers-test.js  服务器列表版本隔离、NBT modified UTF-8 读写与本地 Ping 回归
    ├── packexport-test.js 整合包导出隔离目录与继承链加载器依赖识别回归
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

## v1.5.92 修复

- 修复多个入口快速连点会叠加相同弹窗的问题：`renderer/js/app.js` 的 `PCL.modal` 新增可选 `key` 去重参数，同一 `key` 的弹窗仍在栈中时复用现有实例并短暂缩放提示，不再重复创建节点；关闭后恢复正常重新打开，不传 `key` 的弹窗保持原有多层能力。已应用于版本设置、重命名版本、安装 Mod 加载器、版本选择器、Java 管理以及添加/编辑服务器弹窗。
- 修复版本设置与重命名保存期间可重复提交的问题：`renderer/js/pages/versions.js` 的版本设置保存按钮与重命名提交（保存按钮和输入框回车）新增保存互斥、按钮禁用与「保存中… / 重命名中…」文案，保存中重复点击或按回车只提交一次；保存失败时恢复按钮并保留重试能力，不再并发写入同一版本配置。
- 回归：`scripts/ui-smoke.js` 128→132 步，新增「弹窗·同一 key 的重复打开只保留一层」「版本页·重复点击版本设置不叠加且保存期间不重复提交」「版本页·重复点击重命名不叠加且保存期间回车不重复提交」「服务器·重复点击添加与编辑服务器不叠加弹窗」；源码 132 步界面冒烟通过，并完成全量离线回归、多环境界面冒烟、发行包完整性校验与在线更新链路检查。

## v1.5.91 修复

- 修复百宝箱存档/截图在已有加载进行时丢弃新刷新请求的问题：`renderer/js/pages/more.js` 的 `loadSaves` / `loadShots` 此前遇到 `_savesLoading` / `_shotsLoading` 为真会直接 `return`。当备份、删除、导入、还原或截图手动/静默刷新尚未返回时又触发删除等操作，收尾的静默刷新会被吞掉，较早发起、仍包含已删除条目的旧结果返回后会把已删除的存档或截图重新显示出来；手动刷新撞上在途静默请求时也会被直接忽略。现在加载期间的新请求会按「静默优先合并、非静默升级为可见加载」合并为当前加载结束后的一次补刷新，并让调用方等待补刷新完成，旧的过期结果不会再成为最终画面。
- 修复账号管理与添加账号弹窗重复触发叠加多层的问题：`renderer/js/pages/home.js` 为 `manageAccountsModal()` 与 `addAccountModal()` 增加打开状态互斥（关闭/取消/Esc/遮罩时复位），连续点击入口或键盘回车重复触发时只保留一层弹窗，关闭后仍可正常重新打开。
- 修复设置页文件/目录选择按钮在选择器返回前可被重复触发的问题：`renderer/js/pages/settings.js` 新增 `bindOnceClick` 统一防重入，覆盖皮肤 PNG、自定义皮肤模型、背景图片、启动器图标、背景音乐与游戏目录选择；异步选择期间按钮禁用且忽略后续点击，取消或失败后恢复可用，成功重绘后由新按钮接管。
- 回归：`scripts/ui-smoke.js` 124→128 步，新增「百宝箱·存档静默刷新期间删除不丢补刷新」「百宝箱·截图静默刷新期间删除不丢补刷新」「主页·重复触发账号管理与添加账号入口不叠加弹窗」「设置页·文件与目录选择期间重复点击只触发一次」；4 个新用例在 1.5.90 发行包旧代码上均复现失败（`spl1591-old2-ui.log`：存档/截图补刷新被丢弃 `calls=1`、重复点击叠加 2 层弹窗、选择背景重复触发 2 次请求），修复后源码 128 步界面冒烟通过。
- 本版本同时完成全量离线回归、源码/完整发行包/网页版界面冒烟、发行包完整性校验与在线更新链路检查。

## v1.5.90 修复

- 修复多层弹窗叠加时按 Esc 会连带关闭全部弹窗的问题：`renderer/js/app.js` 的 `PCL.modal` 此前为每个弹窗单独监听 `document` 的 `keydown`，在账号管理上再打开删除确认等嵌套弹窗时，按一次 Esc 会同时触发所有弹窗的关闭逻辑，确认框和下层账号管理/更新预览等一起消失。现在改为集中维护弹窗栈，Esc 只关闭当前最上层弹窗，再次按 Esc 才关闭下一层；关闭按钮、遮罩点击与弹窗内确认/取消仍按原逻辑关闭对应层，外部移除节点后会自动清理残留栈项。
- 回归：`scripts/ui-smoke.js` 123→124 步，新增「弹窗·按 Esc 只关闭最上层弹窗」，在账号管理窗口上打开删除确认后按 Esc，断言只关闭确认层且账号管理弹窗仍在、再次按 Esc 才关闭账号管理；新增用例在 1.5.89 旧代码上复现失败（`spl1590-old-ui.log`：按一次 Esc 关闭了 2 层弹窗，应只关闭确认层），修复后源码界面冒烟 124 步全部通过。
- 本版本同时完成全量离线回归、源码/完整发行包/网页版界面冒烟、发行包完整性校验与在线更新链路检查。

## v1.5.89 修复

- 修复主页「添加账号」弹窗关闭后在途/晚到请求的副作用：`renderer/js/pages/home.js` 的 `addAccountModal()` 此前没有把弹窗关闭状态传入异步回调，提交期间点击取消、关闭按钮、遮罩或按 Esc 后，旧请求返回成功仍会弹出成功提示并调用 `PCL.render()` 重绘当前页面（可能打断用户已切换到的页面）。现在关闭弹窗会记录 `closed` 标记：外置登录立即通过新增的 `accounts:authlibCancel` IPC 中止在途认证，主进程 `accounts:authlib` 使用 `AbortController` 取消 `core/accounts.js` 的外置登录 `fetch` 且不写回账号；离线添加等已由主进程完成的晚到成功只静默同步 `PCL.state.accounts` 与当前账号，不再提示或重绘；晚到失败在已关闭弹窗后静默丢弃。
- 修复添加账号失败提示残留 Electron IPC 前缀：离线/外置登录 `catch` 统一使用 `PCL.errorText(e)` 清理 `Error invoking remote method '…': Error:` 前缀并显示具体原因（此前仅外置登录前缀被替换，离线用户名不合法等主进程错误会直接显示原始前缀）。
- 回归：`scripts/accounts-test.js` 22→24 项（外置登录在途取消返回 `TASK_CANCELLED`、预取消不发起请求）；`scripts/main-launch-test.js` 185→188 项（取消外置登录后中止在途请求且不写账号/预取消不认证/未取消仍正常保存且不泄露令牌）；`scripts/ui-smoke.js` 120→123 步，新增「主页·关闭外置登录弹窗时取消在途认证且忽略晚到结果」「主页·关闭离线登录弹窗后晚到成功仅静默同步且不提示不重绘」「主页·添加账号失败提示清理 IPC 前缀」，新增用例在 1.5.88 旧代码上复现失败（`spl1589-old-ui.log`：外置登录未携带取消标识、关闭后仍提示添加成功、失败提示残留 IPC 前缀），修复后在源码与各发行环境通过。
- 本版本同时完成全量离线回归、源码/完整发行包/网页版界面冒烟、发行包完整性校验与在线更新链路检查。

## v1.5.88 修复

- 修复主页「添加账号」弹窗提交期间可被重复触发的问题：`renderer/js/pages/home.js` 的离线登录 / 外置登录「添加」按钮此前没有提交互斥状态，第一次请求尚未返回时再次点击会重复调用 `accounts.addOffline` 或 `accounts.authlib`，外置登录会向认证服务器并发发起多次认证，离线登录也会重复刷新状态并弹出多次成功提示。现在首次点击后立即进入提交状态，按钮禁用并显示「添加中…」，同时禁用「离线登录 / 外置登录」标签阻止提交中切换方式；重复点击/触发会被忽略，成功后关闭弹窗并刷新，失败（含认证信息未填完整）恢复按钮与标签并保留具体错误提示。
- 回归：`scripts/ui-smoke.js` 119→120 步，新增「主页·添加账号提交中禁止重复点击且失败恢复」，覆盖连续点击仅调用一次接口、提交中按钮禁用与文案、登录方式标签禁用且无法切换、成功后关闭弹窗并提示、失败后按钮与标签恢复并提示原因；新增用例在 1.5.87 旧代码上复现失败（`spl1588-old-ui.log`：重复点击触发了 3 次请求），修复后在源码与发行包环境均通过。
- 本版本同时完成全量离线回归、源码/完整发行包/网页版界面冒烟、发行包完整性校验与在线更新链路检查。

## v1.5.87 修复

- 修复下载页「安装本地整合包」在选择文件或安装期间可被重复触发的问题：`renderer/js/pages/download.js` 的本地整合包按钮此前没有互斥状态，第一次安装仍在下载/解压时再次点击会重新弹出文件选择并并发执行第二次安装（同一整合包并发写版本目录可能互相覆盖或重复创建版本）。现在选择与安装期间按钮禁用并显示「选择整合包… / 安装中…」，页面数据记录互斥标记，切去其他页再返回仍保持禁用；失败、取消或安装成功后都会恢复按钮，且先清除互斥标记再刷新界面，避免新渲染的按钮残留禁用。
- 回归：`scripts/ui-smoke.js` 118→119 步，新增「下载·本地整合包选择或安装中禁止重复触发且结束恢复按钮」，覆盖选择阶段连续点击、安装阶段再次点击、失败提示与按钮恢复、取消选择恢复，以及安装成功后重渲染按钮可用；新增用例在 1.5.86 旧代码上复现失败（`spl1587-old-ui.log`：`选择整合包期间重复点击触发了 3 次选择对话框`），修复后在源码与发行包环境均通过（`spl1587-new-ui-src.log` 等）。
- 本版本同时完成全量离线回归、源码/完整发行包/网页版界面冒烟、发行包完整性校验与在线更新链路检查。

## v1.5.86 修复

- 修复设置页配置导出/导入失败时没有提示且抛出 `ReferenceError`：`renderer/js/pages/settings.js` 的两个 `catch` 分支调用了仅存在于更多页局部作用域的 `safeErr`，导致导出备份或导入配置失败时控制台报 `Uncaught (in promise) ReferenceError: safeErr is not defined`，界面不显示任何错误提示。现在统一改用 `PCL.reportActionError('导出配置' / '导入配置', e)`，提示「导出配置失败：…」「导入配置失败：…」并清理主进程远程调用前缀，不暴露底层错误。
- 回归：`scripts/ui-smoke.js` 117→118 步，新增「设置·配置导出/导入失败提示具体原因且不抛未定义函数」，模拟主进程返回无写入权限与 JSON 格式错误，断言两种失败均出现具体原因且无 JS 异常。新增用例在 1.5.85 旧代码上复现失败（`spl1586-old-ui.log`：`Uncaught (in promise) ReferenceError: safeErr is not defined` 且未提示原因），修复后通过（`spl1586-new-ui-src.log`）。

## v1.5.85 修复

- 修复手工创建的点前缀版本被误当成内部临时目录：`core/cleaner.js`、`core/saves.js`、`core/screenshots.js` 之前用 `name.startsWith('.spl-')` 一刀切跳过 `versions/` 下所有点前缀目录。用户手动放置的正常版本（如 `.spl-my-version`）虽然能出现在版本列表里，但其版本隔离的存档、截图不会显示，空间清理也不会统计其日志/崩溃/回收站；命名接近但格式不符的目录（如 `.spl-deleting-not-generated`）同样受影响。现在 `core/version.js` 新增并导出 `isInternalVersionTempName()`，只匹配本启动器严格生成的 `.spl-deleting-<pid>-<时间戳>-<随机串>`、`.spl-copying-<pid>-<时间戳>-<随机串>`、`.spl-recover-<pid>-<时间戳>-<随机串>` 三种内部事务目录名；存档扫描、截图扫描与路径校验、空间清理统一改用该函数，内部临时目录仍不会以幽灵存档/截图或可清理版本出现，手工点前缀版本恢复显示、打开、清理与备份。
- 回归：`scripts/version-test.js` 68→71 项（导出识别函数；严格匹配删除/复制/回滚三类内部目录名；普通点前缀版本、大小写/后缀不符与非字符串输入不被误判）；`scripts/saves-test.js` 34→35 项（手工点前缀版本与格式不符名称的隔离存档正常列出，内部复制暂存目录仍被过滤）；`scripts/screenshots-test.js` 21→23 项（手工点前缀版本与格式不符名称的隔离截图正常列出并可校验读取，内部回滚保留目录仍被过滤且路径校验拒绝）；`scripts/cleaner-test.js` 14→16 项（仅跳过严格格式内部临时目录，普通点前缀版本与格式不符名称仍纳入统计与清理，内部临时目录日志保持不变）。新增用例在 1.5.84 旧代码上复现失败（`spl1585-old-version.log`、`spl1585-old-saves.log`、`spl1585-old-screenshots.log`、`spl1585-old-cleaner.log`），修复后全部通过；离线回归仍为 32 组，界面冒烟保持 117 步。

## v1.5.84 修复

- 版本复制改为事务式提交：`versions:copy` 之前先用 `mkdir` 创建目标版本目录，再逐个复制文件并改写 JSON/jar；大版本复制到一半被强杀、断电或系统崩溃时，目标目录会残留缺文件的半成品版本，占用名称且在列表中显示为损坏副本。现在复制先在 `versions/.spl-copying-<pid>-<时间戳>-<随机串>` 隐藏暂存目录中完成全部文件复制、JSON/jar 改名与 `id` 改写，提交前复查目标不存在后，再把整个暂存目录原子改名为目标版本；任何异常/配置保存失败都会回滚本次暂存或目标目录，源版本不受影响。
- 复制中途并发同名版本保护：预检时目标不存在、复制期间被其它操作并发创建同名目录或失效软链接时，提交前复查会直接返回“同名版本已存在”，不覆盖也不删除已有目录内容；正在复制中的暂存目录登记为活动事务，不会被同一进程内版本列表触发的后台清理误删。
- 复制残留自动回收：启动清理与版本列表后台清理（`cleanupStaleDeleteDirs`）现在同时识别 `.spl-copying-*` 暂存目录，仅回收严格 SPL 命名格式、真实目录（非软链接）、带有本次复制写入的 `.spl-copying` 标记（或刚创建就被强杀的空目录）、对应进程已退出的残留；活动/其它存活实例/无标记目录/待恢复 `.spl-keep` 目录均保留，不跟随目录内软链接删除外部内容。
- 回归：`scripts/version-test.js` 63→68 项（暂存目录复制与目标提交前不存在、成功后清理标记与独立设置回调、中途写盘失败回滚、提交前并发目标拒绝覆盖、复制残留清理保留活动/存活/无标记/待恢复/软链接目录）；`scripts/main-launch-test.js` 182→185 项（IPC 复制在隐藏暂存目录完成且提交前目标不存在、复制进行中刷新版本列表不会误删暂存目录、`versions:list` 后台回收已退出进程的复制残留且不显示为版本）。新增用例在 1.5.83 旧代码上复现失败：`spl1584-copy-crash-old.log` / `spl1584-copy-crash-new.log` 强杀探针显示旧代码在 `copy-dst` 留下 `partial.jar` 半成品，修复后 `copy-dst` 不存在，仅留下隐藏暂存目录并由下一进程清理回收（`spl1584-copy-recover.log`）；离线回归仍为 32 组，界面冒烟保持 117 步。

## v1.5.83 修复

- 整合包 Forge/NeoForge 安装器按基础游戏版本选择兼容 Java：`modrinth:installPackProject`、`curseforge:installPack`/`installPackProject`、`install:pack` 之前统一调用 `pickJava()` 取“系统/设置里最高版本的 Java”并直接传给安装器。系统只装了 Java 25 时，1.12.2/1.16.5 整合包的 Forge 安装器会被错误的 Java 25 启动而失败；即使机器上装有 Java 8 也可能不选它，缺 Java 8 时也不会自动补装。现在核心整合包安装接收 `resolveJava(mcVersion)` 回调，主进程统一复用 `ensureJavaForVersion()` 按基础游戏版本解析兼容 Java（Java 16+ 需求可由高版本运行，Java 8/11 精确匹配），缺 Java 时直接安装对应 Temurin 大版本，设置中的手动 Java 仅在该版本匹配时采用。
- CurseForge 整合包先就绪基础版本再解析 Java：之前 CurseForge 整合包在基础版本尚未安装时就要判断 Java 需求，只能依赖发布日期或再次请求官方清单猜测，镜像/离线场景可能误用 Java 8。现在与 Modrinth 一致，先安装基础版本（保留原有预检与失败清理），读取本地版本 JSON 后再确定兼容 Java，并以 `installBase:false` 交给已就绪的底座继续安装加载器。
- OptiFine 安装器沿用手动 Java 并支持缺 Java 自动安装：`optifine:install` 之前给 `pickJavaFor()` 传空字符串，设置里手动指定的 Java 被忽略；没有可用 Java 时又回退到命令 `java` 并把主版本固定按 8 处理，导致旧版 OptiFine 在只有高版本 Java 的机器上启动失败。现在统一用 `resolveJavaForVersion()`：优先设置中匹配的手动 Java、启动器/系统已装 Java，缺失时按版本要求自动安装 Temurin；把实际路径与 Java 主版本传给安装器（Java 9+ 才添加 `--add-exports`）。
- 回归：`scripts/modrinth-test.js` 19→20 项、`scripts/curseforge-test.js` 29→30 项（新增 Forge 整合包必须把按基础版本解析出的 Java 传给安装器，而不是固定 `javaPath`）；`scripts/main-launch-test.js` 178→182 项（整合包 IPC 传入 `resolveJava` 且不再传固定 `javaPath`、缺 Java 时通过回调自动安装；OptiFine 沿用手动 Java 并传主版本、缺 Java 时自动安装）；`scripts/java-test.js` 22→23 项（手动 Java 8 满足旧版本需求）。新增 Forge 整合包与 OptiFine 用例在 1.5.82 旧代码上复现失败（`spl1583-old-pack-probe.log` 显示旧核心把 `/fake/java25` 传给 Forge 安装器、`spl1583-old-modrinth.log`、`spl1583-old-curseforge.log`、`spl1583-old-main.log`、`spl1583-old-optifine.log`），修复后全部通过（`spl1583-fixed-pack-probe.log` 显示 `ASKED=1.20.1`、`FORGE_JAVA=/fake/java17`）；离线回归仍为 32 组，界面冒烟保持 117 步。

## v1.5.82 修复

- Java 25 等高版本 JVM 兼容与手动 Java 路径被忽略：`core/launch.js` 的 `javaFits()` 之前只接受 `16/17/21` 的固定组合，用户系统只装有 Java 25（LTS）或手动在设置里指定 Java 25 时会被判定为“不匹配”，`pickJavaFor()` 忽略手动路径并继续探测/自动下载 Temurin 21；即使机器只有 Java 25 也会报缺少 Java 21。现在 Java 16 及以上的版本需求可由任意更高版本 JVM 运行（1.17 的 Java 16 可由 17/21/25 运行，Java 17/21 可由 25 运行），Java 8/11 等旧需求仍保持精确匹配，避免把高版本 Java 误用于旧版本；自动选择仍按版本号升序优先最低兼容版本（有 Java 21 时不会误选 Java 25），全面检查的 Java 匹配项复用同一规则同步通过。
- 回归：`scripts/launch-test.js` 新增 Java 16+ 兼容 Java 25 断言（含 Java 8/11 不误判、Java 25 不向下兼容 Java 21）；`scripts/java-test.js` 19→22 项（只有 Java 25 时可选择 Java 25、同时有 21/25 时优先 21、设置里手动指定的 Java 25 对 Java 21 版本直接采用而不再改选低版本或触发下载）。新增用例在 1.5.81 旧代码上复现失败（`spl1582-old-launch.log`、`spl1582-old-java.log`；旧代码探针 `spl1582-old-repro.log` 显示 `JAVA_FITS_21_25=0`、`PICK_BEST_ONLY25=null`、手动 Java 25 被忽略而选了系统 Java 21），修复后全部通过，离线回归仍为 32 组。

## v1.5.81 修复

- NBT 字符串改用 Java modified UTF-8，修复 emoji 服务器名/世界名导致 `servers.dat` 无法被游戏读取的问题：`core/nbt.js` 之前把字符串按标准 UTF-8 写入 16 位长度前缀，emoji 等增补字符只写 4 字节；Minecraft 的 `DataInput.readUTF` 按 modified UTF-8 解析会抛 `UTFDataFormatException`（旧 1.5.80 写出的 emoji 名称在真实 Java `DataInputStream.readUTF` 中报 `malformed input around byte 0`），整个 `servers.dat` 因此可能加载失败。现在写入按 UTF-16 码元编码（U+0000 → `C0 80`、emoji 占 6 字节，`𠀀` 等扩展区汉字同样兼容），读取能正确解析 Minecraft/Java 写入的 modified UTF-8；同时兼容读取旧版启动器写入的标准 4 字节 UTF-8 名称，旧文件不再乱码，重新保存后自动修正为游戏可读格式。存档 `level.dat` 的 emoji 世界名也一并修复。
- 无校验值的同尺寸残留 `.tmp` 不再被当作已完成下载：`core/net.js` 的 `downloadFile` 在改名落盘前会尝试复用上次中断留下的完整 `.tmp`，但旧逻辑在调用方没有提供 SHA-1/SHA-256 时仅凭 `size` 相等（`reusable = !!size`）就直接改名；分段下载预分配后异常中断可能留下满尺寸空洞文件，或被其他内容占用的同尺寸残片，会被当成下载成功，导致 Mod/资源包/更新包静默损坏。现在只有 SHA-256/SHA-1 校验通过才复用 `.tmp`，没有校验值一律丢弃并重新下载，有校验值的完整残片仍可秒级复用。
- 回归：`scripts/servers-test.js` 31→35 项（emoji 与扩展区汉字按 modified UTF-8 写入而非标准 UTF-8、写入读回无损、读取 Minecraft/Java 写入的 modified UTF-8 不乱码、兼容读取旧版标准 UTF-8 残片）；`scripts/saves-test.js` 33→34 项（`level.dat` 中 modified UTF-8 的 emoji 世界名正常显示）；`scripts/net-test.js` 41→42 项（无校验值的同尺寸残留 `.tmp` 被丢弃并重新下载，有校验值的复用与校验失败重下保持通过）。新增用例在 1.5.80 旧代码上复现失败（`spl1581-old-servers.log`、`spl1581-old-saves.log`、`spl1581-old-net.log`；旧代码探针 `spl1581-old-repro.log` 显示 emoji 被解码成替换字符、写入为标准 UTF-8、损坏 `.tmp` 被直接复用且未发请求），真实 Java `DataInputStream.readUTF` 对照见 `spl1581-java-read.log`；修复后全部通过，离线回归仍为 32 组。

## v1.5.80 修复

- 下载源回退后安装与体检沿用实际源：默认 BMCLAPI 的版本清单失败并回退官方源成功后，`installMirror()` 之前仍固定返回 `bmclapi`，后续安装客户端、依赖库与资源会让每个请求先撞一次不可用的镜像（严重拖慢安装甚至失败）。现在后续下载与全面检查统一沿用清单实际返回成功的源；用户在设置里切换镜像时仍会清空清单缓存与镜像记录，不会停留在旧源。
- 全面检查按当前不可用的源给出正确建议：BMCLAPI 不可用而官方源可用时，之前仍显示“切换 BMCLAPI”，点了等于原地不动。现在根据当前实际下载源，只建议切换到可用的另一边（`切换官方源` / `切换 BMCLAPI`），修复动作携带目标源；两个源都失败时仍引导去网络设置；当前源可用时不误报。
- 一键修复按钮按建议方向切换：全面检查弹窗的“切换…”按钮之前硬编码写入 `mirror: 'bmclapi'`，即使建议官方源也会切回 BMCLAPI 并重复失败。现在按修复动作里的目标源切换官方源或 BMCLAPI，同步更新本地状态与提示并重新检查。
- 回归：`scripts/diagnostics-test.js` 新增 4 个网络镜像场景（BMCLAPI 失败建议官方源、官方源失败建议 BMCLAPI、双源失败转设置、当前源可用不误报）；`scripts/main-launch-test.js` 176→178 项（清单回退官方源/BMCLAPI 后安装镜像与体检沿用实际源、回退前后建议方向正确）；`scripts/ui-smoke.js` 116→117 步（BMCLAPI 不可用时切到官方源、官方源不可用时切回 BMCLAPI，状态与提示同步）。新增用例在 1.5.79 旧代码上复现失败（`spl1580-old-diagnostics.log`、`spl1580-old-main.log`、`spl1580-old-ui.log`），修复后全部通过；离线回归仍为 32 组。

## v1.5.79 修复

- 截图列表过滤幽灵隔离截图：版本删除临时目录与回滚保留目录（`versions/.spl-deleting-*`、`versions/.spl-recover-*`）中的 `screenshots` 之前会被扫描为版本隔离截图，显示在百宝箱截图列表里且能通过路径校验打开或删除。现在 `core/screenshots.js` 的 `shotRoots()` 与存档扫描一致，跳过 `versions` 下以 `.spl-` 开头的内部临时目录；`listScreenshots()` 不再显示其中的幽灵截图，`resolveShotFile()` 也会拒绝读取这些路径，正常版本隔离截图不受影响。
- 空间清理忽略临时/恢复版本目录：`core/cleaner.js` 的 `rootDirs()` 之前会把 `versions/.spl-deleting-*` 与 `.spl-recover-*` 当成普通版本统计并清理其中的日志、崩溃报告与 `.spl-trash`，可能触碰删除事务进行中或待人工恢复的目录。现在遍历 `versions` 时跳过 `.spl-*` 目录，不统计、不清理，也不产生异常版本提示。
- 版本复制目标排他创建：`versions:copy` 原先在 `lstat` 预检目标不存在后直接复制，并提前把 `touchedDst` 置为 true；若目标目录在预检后、复制前被并发创建且复制失败，回滚会误删那个已有同名版本目录。现在先以 `mkdir(dst)` 排他创建目标目录，只有创建成功后才标记 `touchedDst`；目标已存在（含并发出现）直接返回“同名版本已存在”且不触碰已有目录，正常复制继续以 `force:false` 写入刚创建的空目录，任何后续失败仍只清理本次创建的副本。
- 回归：`scripts/screenshots-test.js` 19→21 项（隐藏删除/恢复目录中的截图不进入列表，路径校验拒绝读取）、`scripts/cleaner-test.js` 12→14 项（隐藏目录中的日志/崩溃/回收站不统计，清理后保持不变）、`scripts/main-launch-test.js` 174→176 项（目标在预检后并发出现时拒绝覆盖且保留已有目录内容；IPC 截图列表过滤版本删除临时目录中的幽灵截图）。新增用例在 1.5.78 旧代码上复现失败（`spl1579-old-screenshots.log`、`spl1579-old-cleaner.log`、`spl1579-old-main.log`；旧探针 `spl1579-old-repro.log` 显示隐藏目录截图被列出并可校验读取、清理器统计并删除隐藏目录日志），修复后全部通过；离线回归仍为 32 组。

## v1.5.78 修复

- 版本删除残留临时目录自动回收：删除版本时先把目录改名为 `versions/.spl-deleting-<pid>-<时间戳>-<随机串>`，若清理阶段遇到文件占用、权限不足或进程异常退出，残留隐藏目录会一直占用磁盘。现在新增 `cleanupStaleDeleteDirs()`，只清理符合 SPL 生成格式、真实目录（非软链接）、内部含版本 JSON 且对应进程已退出/不在本次删除集合的残留目录；启动后在后台清理，版本列表刷新时也会重试，失败项只记录日志不阻塞界面。清理过程不跟随目录内软链接，删除失败保留原目录供下次重试。
- 不再误删正在进行或其它实例的删除：主进程从 rename 前到删除事务结束将临时目录登记为活动状态，同一游戏目录的清理任务复用同一次执行；运行中进程（含另一启动器实例）拥有的临时目录会跳过，避免并发删除与清理互相干扰。
- 回滚失败目录保留：配置保存失败且目录改名回滚也失败时，临时目录改名为 `.spl-recover-*` 并写入 `.spl-keep` 标记，错误提示指向该目录；自动清理识别并跳过该标记，确保待人工恢复的版本文件不会被回收。
- 存档列表过滤幽灵隔离存档：版本删除临时目录中的 `saves` 之前会被扫描为版本隔离存档并出现在百宝箱列表；`core/saves.js` 现在跳过 `versions` 下以 `.spl-` 开头的内部临时目录，删除事务进行中或残留清理失败期间都不会显示幽灵存档。
- 回归：`scripts/version-test.js` 58→63 项（只清理已退出进程的真实残留，保留活动事务/存活进程/异常命名/无版本 JSON 目录/软链接条目，不跟随目录内软链接删除外部内容，删除失败返回失败项并可下次重试，游戏目录不存在安全返回）；`scripts/saves-test.js` 32→33 项（删除临时目录中的存档不进入列表，正常隔离存档保留）；`scripts/main-launch-test.js` 171→174 项（`versions:list` 后台清理残留且不显示幽灵存档；删除提交期间并发刷新版本列表不会误删活动临时目录且存档列表不出现幽灵存档；配置保存失败且目录回滚也失败时保留为 `.spl-recover-*` + `.spl-keep` 且后续清理不删除）。新增用例在 1.5.77 旧代码上复现失败（`spl1578-old-version.log`、`spl1578-old-saves.log`、`spl1578-old-main.log`），修复后全部通过；离线回归仍为 32 组。

## v1.5.77 修复

- OptiFine 安装不再覆盖已有版本或留下半成品：目标版本目录已存在（含默认安装名与悬空软链接）时直接提示“版本「…」已存在，请先删除或换一个名称”，保留原版本文件；显式名称与原版相同在下载安装器前即拒绝。
- OptiFine 安装器生成的版本 JSON 先校验后落位：缺少 JSON、语法损坏或根节点不是对象时返回明确中文错误（“安装器生成的版本 JSON 解析失败（<id>.json）：…” / “…格式不正确（<id>.json 根节点必须是对象）”），不会把坏版本或依赖库写入游戏目录；复制/写入中途失败会清理本轮新建的目标版本目录。
- Forge / NeoForge 安装器 JSON 损坏明确报错：`core/forge.js` 重命名安装器生成版本时先校验 JSON 根节点为普通对象，不再抛出原始 `SyntaxError` / `TypeError`，由既有回滚逻辑清理本轮新建底座与半成品目录。
- 回归：新增 `scripts/optifine-test.js`（10 项，离线桩覆盖正常安装、自定义名称+自动底座、已有版本不覆盖、JSON 语法损坏/根节点 null/缺失、与原版同名提前拒绝、安装器退出码非 0、下载失败、落位失败回滚），`package.json` 增加 `test:optifine`；`scripts/loader-test.js` 26→28 项（Forge 语法损坏与 NeoForge 根节点 null 明确报错并清理半成品）。新增用例在 1.5.76 旧代码上复现失败（`spl1577-old-optifine-collect.log` 6 项失败、`spl1577-old-loader.log` 失败），修复后全部通过；离线回归 32 组。

## v1.5.76 修复

- 损坏版本 JSON 不再拖垮版本列表：`versions/<id>/<id>.json` 根节点为 `null`、数组、字符串、数字、布尔值或语法损坏时，`listLocalVersions` / `listLocalVersionsAsync` 跳过该坏版本并保留其它有效版本，主进程 `versions:list` 不再因单个损坏版本整体拒绝或让界面版本列表加载失败；`findDependentVersions` 同样跳过非对象条目。
- 版本读取与继承合并明确报错：`readVersionJson` 统一校验根节点必须为普通对象，格式不符抛“版本 JSON 格式不正确（<id>.json 根节点必须是对象）”，语法损坏抛“版本 JSON 解析失败（<id>.json）：…”，`mergeVersionJson`、`versions:detail` 等调用方不再在后续读取 `type` / `inheritsFrom` 时抛出 `TypeError`。
- 回归：`scripts/version-test.js` 53→58 项（同步/异步列表跳过 null、数组、标量、语法损坏版本且不影响合法版本与继承子版本；`readVersionJson` / `mergeVersionJson` 返回明确中文错误；依赖查询安全）；`scripts/main-launch-test.js` 169→171 项（IPC `versions:list` 跳过根节点为 null 的版本并保留其它版本，`versions:detail` 返回明确格式错误）。新增用例在 1.5.75 旧代码上复现失败（`spl1576-old-version.log`），修复后全部通过。

## v1.5.75 修复

- 旧配置脏值自动修复：`Config.normalize` 与 `Config.set` 新增统一的白名单规范化——非法的 `mirror`、`windowMode`、`skinModel`、`titleBar`、`launcherVisibility`、`processPriority`、`aiProvider` 在加载与保存时回退默认值；主题色仅接受 `#RRGGBB`（去首尾空白并统一为小写，非法值回退默认蓝），修复大写/带空白主题色导致设置页无选中项、非法值写入 `--accent` 使整页主色失效的问题。
- 版本级设置加载与保存清洗：`normalizeVersionSettingsMap` 逐项校验 `isolation`、`memoryMode`、`windowMode`、`optimizeMem`、`loginMode`、`fullscreen` 的允许取值，并用共享的 `core/server-address.js` 校验 `serverAddress`（去除空白、拒绝非法地址）；非法字段只删除该项，同一条目其它合法字段保留，非对象条目或清洗后为空的条目整条移除；`versions:settings:set` 对非法版本枚举直接拒绝并保持已有设置，不再等到启动时才失败。
- 校验规则单一来源：`ENUM_SETTINGS`、`VERSION_ENUM_SETTINGS`、`THEME_COLOR_RE` 集中定义在 `core/config.js`，备份导入、配置加载/保存与主进程 IPC 共用；`parseServerAddress` 抽到 `core/server-address.js`，`core/launch.js` 继续导出兼容原调用。
- 前端主题色兜底：`PCL.normalizeThemeColor` 在 `boot.js`、`applyPersonal` 与设置页选中态统一兜底，避免网页预览/旧缓存里的非法值破坏主题变量。
- 回归：`scripts/config-test.js` 45→50 项（旧配置/`Config.set` 全局枚举回退与主题色小写归一、版本设置非法枚举/直连地址/非对象条目清洗并保留合法字段、`normalizeThemeColor` 边界）；`scripts/main-launch-test.js` 167→169 项（`settings:set` 运行时规范化并落盘一致、`versions:settings:set` 拒绝非法版本枚举并保持已有设置）；`scripts/ui-smoke.js` 115→116 步（非法主题色回退默认蓝且辅助变量同步回退、带空白/大写合法主题色归一）。新增用例在 1.5.74 旧代码上复现失败（`spl1575-old-config.log`、`spl1575-old-main.log`、`spl1575-ui-web-old.log`），修复后全部通过。

## v1.5.74 修复

- 配置备份导入校验加固：`settings:import` 原先只规范化日志级别、内存、联机端口、窗口尺寸与不透明度，`versionSettings` 基本原样落盘，非法直连服务器地址可绕过 1.5.72 的 `settings:set` 校验，导入成功却在启动时才失败；非法枚举/主题色字符串也会被接受并破坏设置页选项或强调色。现在 `core/configbackup.js` 拒绝不合法的 `mirror`、`windowMode`、`skinModel`、`titleBar`、`launcherVisibility`、`processPriority`、`aiProvider` 与 `themeColor`（需 `#RRGGBB`），保留合法字段并计入跳过数量。
- 版本级设置逐项清洗：主进程对备份中的 `versionSettings` 逐项校验 `isolation`、`memoryMode`、`windowMode`、`optimizeMem`、`loginMode`、`fullscreen` 与 `serverAddress`；非法字段只剔除该项，同一条目的其它合法设置保留，合法直连地址去除首尾空白，非法地址直接丢弃；若整个 `versionSettings` 的所有条目都只剩无效字段，则整体跳过，避免把本机已有的版本设置清空。
- 导入结果可观测：返回并记录 `invalidFields` 与 `versionSettingsIgnored`，设置页在恢复结果与 toast 中追加“已跳过 N 项无效设置”，用户不会再看到“恢复成功”却不知道有字段被忽略。
- 回归：`scripts/config-test.js` 43→45 项（非法主题色与全部枚举字符串被拒绝，合法值正常导入）；`scripts/main-launch-test.js` 164→167 项（版本设置非法直连地址/枚举逐项过滤并保留其它字段、合法 IPv6 去空白、非法全局主题色/枚举不被导入、版本设置全无效时不清空本机设置）；`scripts/ui-smoke.js` 114→115 步（导入结果与 toast 均提示跳过无效字段）。新增用例在 1.5.73 旧代码上复现失败（`spl1574-old-config.log`、`spl1574-old-main.log`），修复后全部通过。

## v1.5.73 修复

- 删除版本事务化：`versions:delete` 原先先递归删除版本目录再保存主配置；若配置目录不可写或保存失败，界面提示“删除失败”，但版本文件已被彻底删除且配置仍引用该版本，属于不可逆的数据丢失。现在先构建当前版本、收藏、最近列表与版本设置的清理补丁，再把版本目录改名到同盘隐藏临时位置（`.spl-deleting-…`），主配置保存成功后才真正递归清理；配置保存失败会把目录原名改回并保留全部引用，目录移出失败则直接报错且不动磁盘。
- 残留清理明确警告：若配置已提交但临时目录清理失败（如文件被占用），后端返回 `{ ok: true, warning }` 并写入启动器错误日志；版本管理页与版本选择页都会把该警告展示在错误样式提示中，文案为“已删除 <版本>，但临时目录清理失败：…”，不再把已完成的删除误报为失败，也不会静默吞掉残留目录。
- 回归：`scripts/main-launch-test.js` 161→164 项（配置保存失败回滚目录/JSON/jar 并保留当前版本、收藏、最近列表与版本设置；正常删除清理目录与全部引用；临时目录清理失败返回警告且配置已清理）；`scripts/ui-smoke.js` 112→114 步（版本管理与版本选择页分别验证删除成功但清理失败的警告提示与远程错误前缀清理）。新增用例在 1.5.72 旧代码上复现失败（`spl1573-old-main.log` 配置失败后版本目录已被移除；`spl1573-ui-web-old.log` 两个界面用例仅提示“已删除”、遗漏清理警告），修复后全部通过。

## v1.5.72 修复

- 版本重命名事务化与路径边界：`versions:rename` 原先先用 `fs.existsSync` 判断目标，失效软链接会被当成不存在，源目录是普通文件或缺少/损坏版本 JSON 时也会进入改名流程；更关键的是，磁盘目录、JSON/jar 与子版本引用已经改名后，若随后保存主配置失败，界面报“重命名失败”但磁盘实际已经改名，主配置仍指向旧名称。现在 `core/version.js` 在改名前校验源路径是有效目录、版本 JSON 是普通文件且可解析、目标位置（含失效软链接）不存在；把目录改名、JSON/jar 改名、JSON `id` 写回、子版本 `inheritsFrom` 与 `.pcl2_install.json` 的 `parentId` 更新包进同一事务，主进程通过 `beforeCommit` 提交主配置；任一磁盘步骤或配置保存失败都会按逆序回滚，避免界面报失败而目录/引用只改了一半。
- 直连服务器地址校验与保存拦截：`core/launch.js` 的 `parseServerAddress` 原先对方括号 IPv6 和多个冒号的裸 IPv6 完全不做合法性校验，`foo:bar:baz`、`[not-ipv6]:25565`、`foo]:25565` 等地址会一直通过到启动参数，直到游戏连接失败。现在要求方括号内容与多冒号主机必须是合法 IPv6（`net.isIP(...) === 6`），并拒绝未包方括号主机中的方括号字符；`versions:settings:set` 在保存 `serverAddress` 时复用同一解析器并去除首尾空白，非法地址立即报“直连服务器地址格式不正确”，合法 IPv6 地址正常落盘，不再等到启动才失败。
- 回归：`scripts/version-test.js` 47→53 项（源路径为文件/缺少 JSON/JSON 损坏/目标失效软链接均拒绝，提交回调收到信息且抛错时目录、JSON/jar 与子版本引用完整回滚）；`scripts/launch-test.js` 新增 6 个畸形 IPv6/方括号地址拒绝用例；`scripts/main-launch-test.js` 155→161 项（重命名配置保存失败回滚且配置保持旧值、正常重命名同步当前版本/收藏/最近列表/版本设置/子版本引用、目标失效软链接拒绝、非法直连地址保存拒绝且不落盘、合法 IPv6 去空白保存）；`scripts/ui-smoke.js` 111→112 步（重命名配置保存失败保留弹窗、清理远程错误前缀、恢复按钮且不误报成功）。新增主进程/启动用例在 1.5.71 旧代码上复现失败（`spl1572-old-main.log` 旧代码实际完成改名后读旧目录 ENOENT、`spl1572-old-launch.log` 6 个畸形地址被接受、`spl1572-old-version.log` 普通文件源未拦截），修复后全部通过。 界面冒烟过滤无头浏览器访问外部演示接口时的临时 502/503/504、连接中断与 Modrinth CORS 资源日志（网页预览会自动回退内置示例数据），本地资源错误、控制台错误与全部 JS 异常仍照常判失败。

## v1.5.71 修复

- 复制版本事务与运行中拦截：`versions:copy` 原先未检查该版本是否正在启动/运行，且整个版本目录是软链接时，`fs.cp` 会把副本也建成软链接，随后重命名 JSON/jar 与改 `id` 实际写回共享真实目录并改坏原版本；复制中途遇到损坏 JSON、配置写入失败或目标路径是失效软链接时还会留下半成品或误判。现在复制前拦截启动准备/运行中的版本，要求源路径是真实目录且版本 JSON 是普通文件，复制 `realpath` 指向的真实内容到独立新目录，目标已存在（含悬空软链接）直接拒绝；JSON 解析、同步 `id`、复制版本独立设置或保存配置任一失败都会回滚删除本轮副本，不触碰原版本。
- 复制后刷新列表失败不再误报：版本管理页与版本选择页复制成功后，若版本列表刷新失败，原先整段 `try/catch` 会把已完成的复制报成“复制失败”，用户重试还会撞上同名版本已存在。现在复制调用与刷新列表分开处理：复制失败提示具体原因；复制成功但刷新失败时提示“已复制为 <名称>，但刷新版本列表失败：<原因>”，并清理 Electron 远程错误前缀。
- 回归：`scripts/main-launch-test.js` 146→155 项（启动准备/运行中拒绝复制且不生成目录、正常复制重命名 JSON/jar 与版本独立设置、软链接版本复制成真实独立目录且原版本完整、源路径是文件/缺少 JSON/JSON 损坏/配置保存失败回滚、目标失效软链接拒绝）；`scripts/ui-smoke.js` 109→111 步（版本管理页与版本选择页复制成功后刷新列表失败分别提示并避免误报）。新增用例在 1.5.70 旧代码上复现失败（`spl1571-old-main.log` 8 项新增断言失败、`spl1571-old-ui.log` 旧界面在新增复制收尾用例失败），修复后通过。

## v1.5.70 修复

- 备份目录异常明确提示：`core/saves.js` 新增 `assertBackupRoots()` / `ensureBackupDir()`，在列出备份、新建备份、打开备份目录和解析备份文件前校验 `backups` 与 `backups/saves`；任一为普通文件、失效软链接或软链接指向文件时给出“备份目录 backups/... 不是文件夹/失效的软链接…”错误，不再把异常备份目录当成“还没有备份”空列表，也不再抛出底层 `EEXIST` / `ENOENT` / `ENOTDIR`。整个 `backups` 目录软链到其他磁盘仍可正常备份并列出。
- 导入存档与打开截图目录前校验根目录：`importZip()` 在创建目录、解压前检查顶层 `saves` 与 `backups`，`core/screenshots.js` 新增 `ensureShotDir()`，主进程 `screenshots:openDir` 改用统一校验。顶层 `saves` 是普通文件或失效软链接时导入给出与列表一致的明确提示，而不是 `EEXIST`；顶层 `screenshots`（含版本隔离下的 `versions/<id>/screenshots`）被文件或失效软链接占用时打开目录明确报错且不调用系统打开。`assertDirectoryRoot()` 遇到上级路径不是文件夹（例如游戏目录本身是普通文件）也给出明确提示，不再静默按空目录处理。
- 回归：`scripts/saves-test.js` 25→32 项、`scripts/screenshots-test.js` 14→19 项、`scripts/main-launch-test.js` 142→146 项、`scripts/ui-smoke.js` 108→109 步（新增备份目录异常错误卡片断言）。新增用例在 1.5.69 基线副本上复现失败（`spl1570-old-saves-test.log`、`spl1570-old-shots-test.log`、`spl1570-old-main-launch.log`）；旧代码探针 `spl1570-old-probe.log` 显示备份目录异常时列表返回 `[]`、新建备份抛 `EEXIST`/`ENOTDIR`/`ENOENT`、导入抛底层错误，修复后 `spl1570-new-probe.log` 全部返回明确中文原因。

## v1.5.69 修复

- 多别名残留清理：同一真实存档/截图同时被多个根目录（例如全局 `saves` 与 `versions/<id>/saves`）下的软链接别名指向时，原先删除列表展示的条目后其余别名会悬空留在磁盘上并被列表隐藏。现在 `core/trash.js` 新增 `findSymlinkAliases()`（对比真实路径、去重、只匹配仍存在的软链接），主进程删除存档/截图/备份前先收集同目标别名，真实目标移入系统回收站或 `.spl-trash` 成功后再一并移除；清理失败会保留 `aliasRemoved:false` 与明确原因提示，不会吞掉已完成的回收站操作。`scripts/trash-test.js` 16→18 项、`scripts/main-launch-test.js` 139→142 项。
- 顶层目录异常提示：`core/path-safety.js` 新增 `assertDirectoryRoot()`，存档 `listSaves()` 与截图 `listScreenshots()` 在顶层 `saves` / `screenshots` 是普通文件、失效软链接或软链接指向文件时直接抛出明确中文错误，界面显示“读取失败”卡片而不是“还没有存档/截图”空列表；整个 `saves` / `screenshots` 目录软链到其他磁盘仍正常可用。`scripts/saves-test.js` 21→25 项、`scripts/screenshots-test.js` 11→14 项。
- 回归：新增用例在 1.5.68 基线副本上复现失败（`spl1569-old-saves-test.log`、`spl1569-old-shots-test.log`、`spl1569-old-main-launch.log`；旧代码探针 `spl1569-old-probe.log` 显示异常根目录返回 `[]`、删除真实目标后版本根下悬空别名仍在），修复后全部通过；`scripts/ui-smoke.js` 107→108 步（新增存档/截图根目录异常错误卡片断言）。

## v1.5.68 修复

- 服务器列表 `servers.dat` 读写边界与异常提示：`core/servers.js` 新增 `inspectServersDat()` 解析真实路径并校验边界，允许整个游戏目录（或版本隔离目录）是软链接、允许 `servers.dat` 指向游戏目录内部的共享文件（保存后仍保留该软链接），但拒绝指向游戏目录之外的 `servers.dat` 软链接；`servers.dat` 是文件夹、悬空软链接、非普通文件或游戏目录不是文件夹时，列表不再静默显示“服务器列表是空的”，而是给出明确原因；权限等其他读取失败也会报“读取 servers.dat 失败”而不是当作空列表。
- 原子保存不再沿用固定 `.tmp` 文件名：原先 `saveServers()` 写入 `servers.dat.tmp` 后重命名，若该路径恰好是用户或外部程序放置的软链接，会把 NBT 数据写到链接指向的游戏目录外文件（基线复现：外部哨兵文件被覆盖为 gzip NBT）。现在每次保存都在目标所在目录以排他方式新建 `.servers-<pid>-<时间>-<随机>.tmp`，写入并 `fsync` 后原子替换目标，失败时清理临时文件并保留清晰错误；预设的 `servers.dat.tmp` 不再被触碰。
- 回归：`scripts/servers-test.js` 25→31 项（外部 `servers.dat` 软链接拒绝读写且外部文件不变、目录内共享软链接可读写并保留、预设 `servers.dat.tmp` 软链接不被覆盖且无临时文件残留、`servers.dat` 为文件夹/悬空软链接/游戏目录不是文件夹时明确报错）。新增用例在 1.5.67 旧代码上复现失败（`spl1568-old-servers-test.log`；旧代码探针 `spl1568-old-probe.log` 显示外部哨兵被覆盖、外部软链接内容被列出、文件夹被当作空列表），修复后 31/31 通过；`scripts/main-launch-test.js` 139 项与 `scripts/ui-smoke.js` 107 步保持不变。

## v1.5.67 修复

- 删除软链接别名存档/截图时同时处理真实目标与别名：1.5.66 起列表会展示仍位于存档根或截图根内的软链接别名，但此前删除只移动别名软链接本身，若别名指向嵌套的真实存档/截图，真实数据仍留在磁盘（界面提示“已移到回收站”后刷新又可能出现在真实条目或悄悄残留）。现在 `core/trash.js` 新增 `resolveTrashEntry()` / `removeSymlinkAlias()`，主进程 `trashOrLocal()` 在删除前确认条目是否为软链接别名，是则移动其真实目标到系统回收站或本地 `.spl-trash`，成功后再移除别名本身；别名移除失败时返回 `aliasRemoved:false` 与原因并由界面提示，不会吞掉已完成的回收站操作；若别名路径在操作期间被换成真实目录则拒绝清理该路径。
- 列表与界面明确标注别名：`listSaves()` / `listScreenshots()` 返回 `isAlias` 标记；存档与截图删除确认弹窗在条目为别名时说明“会移动别名指向的真实存档/图片并移除别名”，成功后提示已移除软链接别名。
- 本地回收站跨磁盘回退：当存档根或版本目录通过软链接放到其他磁盘、系统回收站又不可用时，原来 `moveToLocalTrash()` 直接 `rename()` 会因跨设备 EXDEV 失败。现在检测 `EXDEV` 后先递归复制到 `.spl-trash`，完整复制成功再删除源；复制失败会清理半成品并保留源文件，删除源失败会给出明确提示且不丢失回收站中的完整副本。
- 回归：`scripts/trash-test.js` 10→16 项（别名解析返回真实目标、普通目录不标记、悬空别名报错、只移除别名保留真实目录、拒绝清理被替换成真实目录的路径、跨磁盘复制后删除）；`scripts/saves-test.js` 20→21 项（只以软链接别名暴露的嵌套存档标记 `isAlias` 并可校验）；`scripts/screenshots-test.js` 11 项（别名/真实截图 `isAlias` 标记校验）；`scripts/main-launch-test.js` 136→139 项（IPC 删除别名存档/截图移动真实目标并移除别名、系统回收站不可用时真实目标完整进入 `.spl-trash` 且别名移除）；`scripts/ui-smoke.js` 106→107 步（别名存档删除确认说明真实目标并提示已移除别名）。新增用例在 1.5.66 旧代码上复现失败（`spl1567-old-main-launch-test.log` 等，旧代码删除别名后真实目录仍存在、跨磁盘退回报 EXDEV），修复后全部通过。

## v1.5.66 修复

- 存档与截图列表按真实路径去重：当多个版本目录软链到同一个真实目录、或同一个存档/截图根内同时存在真实条目与根内软链接别名时，原先 `listSaves()` / `listScreenshots()` 按词法路径去重，会把同一个世界或同一张截图重复列出（版本号归属还可能落到软链接版本上）。现在版本根排序优先真实版本目录、条目扫描优先真实条目，并按 `realpath` 去重，列表中的 `key` 也基于真实路径生成；多个版本共享同一磁盘目录时只展示一次并归属真实版本目录，同一根内的软链接别名不会覆盖真实条目，外部软链接与悬空软链接继续隐藏。
- 截图根内仅以软链接暴露的图片可见：`resolveShotFile()` 原本允许位于游戏截图根内的图片软链接，但 `listScreenshots()` 只看 `dirent.isFile()` 导致这类截图看不到。现在与路径校验保持一致，根内软链接指向真实图片时也会出现在截图列表并正常生成缩略图，删除与定位仍按该别名路径进行；`listSaves()` 同样支持仍位于存档根内的目录软链接，外部重定向仍拒绝。
- 空间清理提示失效的版本目录软链接：`core/cleaner.js` 的 `rootDirs()` 原先静默跳过悬空或指向普通文件的 `versions/<id>` 软链接，界面没有任何提示。现在扫描与清理都会在 `skipped` 中返回「版本目录 versions/<id>（版本目录软链接已失效或目标不存在 / 指向的不是文件夹，已跳过清理）」，复用空间清理弹窗既有的异常目录提示与清理后 toast，正常日志、崩溃与回收站清理不受影响；多个版本指向同一真实目录时继续按真实路径去重且不误报。
- 回归：`scripts/saves-test.js` 18→20 项（存档根内软链接别名与真实世界去重、外部软链接世界仍不收录、多个版本目录指向同一真实存档去重并归属真实版本）；`scripts/screenshots-test.js` 8→11 项（根内图片别名去重、仅以软链接别名暴露的图片出现在列表、多个版本目录指向同一截图目录去重并归属真实版本）；`scripts/cleaner-test.js` 10→12 项（失效与指向普通文件的版本软链接均提示原因、正常版本日志照常统计与清理）。新增用例在 1.5.65 旧代码上复现失败（`spl1566-old-saves.log`、`spl1566-old-shots.log`、`spl1566-old-cleaner.log`），修复后全部通过；`scripts/main-launch-test.js` 136 项与 `scripts/ui-smoke.js` 106 步保持不变。

## v1.5.65 修复

- 本地回收站目录边界：系统回收站不可用退回 `.spl-trash` 时，原先主进程 `trashOrLocal()` 直接 `mkdir({ recursive: true })` 并按词法路径 `rename`，如果 `.spl-trash` 是指向游戏目录外（或 `saves`、其他重要目录）的符号链接/重定向，删除存档、备份或截图会把文件移动到游戏目录外。新增 `core/trash.js` 统一处理本地回收站：要求 `.spl-trash` 必须是游戏目录内真正的直接子目录（允许整个游戏目录本身是软链接），符号链接、悬空软链接、普通文件或解析后不在游戏目录内的重定向一律拒绝并提示「本地回收站目录 .spl-trash 被重定向到游戏目录外或不是普通文件夹，已取消移动。请检查或删除该目录后重试」，源文件保持原位；归档文件名带时间戳与随机串避免同毫秒覆盖，主进程 `saves:delete`、`saves:backupDelete`、`screenshots:delete` 共用此逻辑。
- 空间清理兼容版本目录软链接：`core/cleaner.js` 的 `rootDirs()` 原先只认 `dirent.isDirectory()`，整个 `versions/<id>` 目录被用户软链接到其他磁盘时其日志、崩溃与本地回收站不会被统计或清理。现在会把指向真实目录的版本软链接纳入清理范围，并按真实路径去重（版本软链接指回游戏根目录或多个版本指向同一目录时不会重复统计/清理）；分类目录本身被重定向到外部或 `saves` 等目录时仍按上一版规则跳过并提示。
- 回归：新增 `scripts/trash-test.js` 10 项（正常移动与幂等、同毫秒同名不覆盖、`.spl-trash` 指向游戏目录外/游戏内 `saves`/普通文件/悬空软链接分别拒绝且源文件与外部目录不变、整个游戏目录软链仍可移动、目标不存在或未设置游戏目录报错、单文件备份移动）并通过 `npm run test:trash` 接入；`scripts/cleaner-test.js` 8→10 项（版本目录软链指向其他磁盘仍统计与清理、指回游戏根目录去重、保留版本目录内其他文件）；`scripts/main-launch-test.js` 134→136 项（IPC 层面 `saves:delete` 在 `.spl-trash` 指向外部时拒绝并保持存档/外部不变，正常时退回移动成功且归档路径位于 `.spl-trash` 内）。新增回收站主进程断言在 1.5.64 旧代码上失败（`spl1565-old-trash-ipc.log`），新增版本软链清理断言在旧代码上失败（`spl1565-old-cleaner.log`），修复后全部通过；`scripts/ui-smoke.js` 106 步保持不变，仍覆盖删除失败错误 toast 与空间清理提示。

## v1.5.64 修复

- 空间清理不再跟随被重定向的目录删除外部文件：`core/cleaner.js` 清理 `logs`、`crash-reports`、`.spl-trash` 前解析游戏目录/版本目录与候选分类目录的真实路径，要求分类目录必须是所属根目录下真正的直接子目录（Windows 比较忽略大小写）；若 `logs` 等目录被软链接/junction 指向游戏目录之外、游戏目录内其他目录（如 `saves`）或通过 `..` 重定向，扫描与清理都会跳过并返回 `skipped` 原因，不再统计或删除其中的文件。分类目录内部的文件/目录软链接仍被明确忽略，整个游戏目录本身通过软链接放到其他磁盘时正常清理；空间清理弹窗会显示「已跳过 N 个异常清理目录」及原因，清理后同步 toast 提醒。
- 回归：新增 `scripts/cleaner-test.js` 8 项（正常统计/按分类清理、跳过外部/存档目录/回收站软链接且不删除外部与存档文件、忽略分类目录内部软链接、整个游戏目录软链仍正常清理）并通过 `npm run test:cleaner` 接入；`scripts/ui-smoke.js` 105→106 步，新增「百宝箱·空间清理跳过被重定向的目录并提示」校验弹窗与清理结果提示。旧代码复现日志 `spl1564-old-cleaner.log` 显示扫描/清理跟随 `logs -> 外部目录` 删除了外部文件（`SCAN_FILES 1 CLEAN_REMOVED 1 VICTIM_EXISTS false`），修复后全部通过。

## v1.5.63 修复

- 存档内部文件软链接边界：`core/saves.js` 的 `readWorldMeta()` 在读取 `level.dat` 与 `icon.png` 前解析真实路径，只接受仍位于当前存档目录内的文件；`level.dat` 指向目录外时按无效世界跳过，`icon.png` 指向目录外时忽略缩略图并保留默认图标，外部文件内容不会进入存档列表。`backupSave()` 在压缩前递归扫描存档目录树，发现指向存档目录外、无法解析或指向存档根自身的符号链接，以及任何符号链接目录时拒绝备份并返回明确错误（如「存档内包含指向存档目录外的符号链接，无法备份」），不会产生半成品 zip；指向同目录普通文件的软链接仍可使用，正常世界备份不受影响。
- 回归：`scripts/saves-test.js` 11→18 项（同目录图标软链接正常展示、外部图标不读取、`level.dat` 指向外部时不收录、正常备份仍成功、外部文件/目录软链接阻止备份且不产生新 zip、内部文件软链接不阻断备份）；`scripts/main-launch-test.js` 132→134 项（IPC 存档列表不读取外部图标、IPC 备份拒绝外部文件软链接且不生成新备份）；`scripts/ui-smoke.js` 104→105 步，新增「百宝箱·存档备份被软链接边界拒绝时提示原因并恢复按钮」。新增存档与主进程用例在 1.5.62 旧代码上复现失败（旧代码把外部图标读进缩略图且备份未拦截），修复后全部通过。

## v1.5.62 修复

- 崩溃分析路径边界与容错：`core/crash.js` 在收集 `crash-reports` 与 `logs` 候选时解析目录及每个候选文件的真实路径，目录或文件通过符号链接/junction 指向当前游戏目录之外时直接忽略，不再读取外部日志，也不再出现「分析到了外部日志、点打开崩溃目录却被拒绝」的不一致；整个游戏目录本身被软链到其他磁盘、或链接指向游戏目录内部时保持可用。同名 `crash-reports` / `logs` 是普通文件时不再抛出 `ENOTDIR` 中断分析，而是按没有可用目录处理；读取日志时使用已校验的真实文件路径。没有可分析日志且存在被忽略的链接时，失败提示追加「（已忽略指向游戏目录外的链接）」，让用户知道为什么没找到日志。
- 回归：`scripts/crash-test.js` 9→14 项（普通文件占位容错、拒绝外部软链接日志目录与崩溃报告并提示、允许游戏目录内软链接崩溃目录、整个游戏目录为符号链接时仍可分析）；`scripts/main-launch-test.js` 131→132 项（IPC 层面 `crash:analyze` 忽略外部软链接日志并允许分析游戏目录内软链接的崩溃报告）；`scripts/ui-smoke.js` 103→104 步，新增「百宝箱·崩溃分析忽略外部链接时提示原因」验证弹窗展示原因且不提供打开目录按钮。新增崩溃与主进程断言在 1.5.61 旧代码上复现失败（旧代码读取外部软链接日志，且 `crash-reports` 为普通文件时直接抛 `ENOTDIR`）；修复后全部通过。

## v1.5.61 修复

- 存档、备份与截图路径边界加固：`core/saves.js`、`core/screenshots.js` 不再只做字符串前缀校验，统一通过 `core/path-safety.js` 解析符号链接后的真实路径。`saves/`、`backups/saves/` 或 `screenshots/` 内的某个条目若通过软链接指向根目录之外，会被拒绝（打开/删除/备份/定位/读取缩略图与导入备份），`listBackups` 也不再展示越界软链接压缩包。仍允许用户把整个 `saves`、`screenshots`、`versions/<id>` 或 `backups/saves` 目录软链到其他磁盘，根目录内互相指向的软链接也继续可用，避免误伤合理的存档迁移方式。
- 回归：`scripts/saves-test.js` 6→11 项（拒绝外部软链接世界、拒绝指向存档根本身的软链接、允许根内软链接、允许整 `saves` 目录软链、拒绝并在列表隐藏越界软链接备份）；新增 `scripts/screenshots-test.js` 8 项（全局/隔离截图读取、拒绝外部文件与软链接文件/目录、允许根内软链接、允许整 `screenshots` 与版本目录软链）；`package.json` 新增 `test:screenshots`。新增用例在 1.5.60 旧代码上分别报 `Missing expected rejection` 复现，修复后通过。

## v1.5.60 修复

- 配置未选版本时「打开崩溃目录」不再拒绝隔离目录：崩溃分析会按界面当前版本（配置 `version` 为空时回退为版本列表第一项）读取隔离目录的 `crash-reports` / `logs`，但 `crash:openDir` 仍只按配置里的空版本校验全局目录，导致分析出隔离版本日志后点击「打开崩溃目录」提示「崩溃目录不在当前游戏目录内」。现在 `crash:openDir` 接收渲染层传入的分析版本并沿用同一版本隔离规则生成白名单，旧调用未传版本时仍回退当前配置版本；`preload.js` 与更多页同步透传，弹窗内按钮沿用本次分析时的版本，避免期间切换配置版本后打开错误目录。
- 崩溃目录符号链接边界校验：`core/crash.js` 新增并导出 `resolveCrashOpenDir`，在路径白名单匹配后再次解析目标真实路径，拒绝符号链接/junction 指向当前游戏目录之外的崩溃目录（返回「崩溃目录不在当前游戏目录内」且不调用系统打开）；指向游戏目录内的链接仍可正常打开，目标不存在或不是文件夹时保留原有明确提示。Windows 下真实路径比较同样忽略大小写。
- 回归：`scripts/main-launch-test.js` 128→131 项，新增「配置未选版本时按崩溃分析版本打开隔离目录」「未传版本仍按配置白名单拒绝隔离目录」「符号链接指向游戏目录外拒绝、指向目录内允许」；`scripts/ui-smoke.js` 103 步中的「百宝箱·崩溃目录打开失败提示具体操作」同步校验分析版本与打开目录版本一致。新增主进程测试在 1.5.59 旧代码上首个新增断言失败（`崩溃目录不在当前游戏目录内`）；同一套界面测试在旧代码上复现 `打开崩溃目录未沿用本次分析的版本: {"openArgs":["/tmp/.minecraft/crash-reports"],"expectedVer":"1.21.4-Fabric 0.16.10"}`；修复后全部通过。

## v1.5.59 修复

- 外部链接打开更安全、失败有具体提示：主进程新增统一校验，`open:external` 与窗口新开链接只允许 `http/https/mailto`，拒绝 `file://`、`javascript:`、非法或空地址，并等待 `shell.openExternal` 返回结果；系统无可用浏览器或拒绝打开时返回「系统无法打开该链接：…」，不再静默或落到笼统「操作失败」。渲染层新增 `PCL.openExternal`，下载页 Star Moon 官网、微软设备码登录页、帮助/关于/相关链接、反馈页 GitHub Issues、设置页 CurseForge 控制台统一提示「打开反馈页失败：…」「打开链接失败：…」等具体操作并清理 Electron 前缀；网页预览接口同步按同样协议白名单校验。
- 崩溃目录打开范围收紧：`core/crash.js` 新增并导出 `crashDirs`，按当前游戏目录与版本隔离设置列出允许的 `crash-reports`/`logs` 目录，开启隔离时优先列出版本目录并去重；`crash:openDir` 只允许打开白名单内目录，目录缺失/不是文件夹/超出当前游戏目录分别提示「崩溃目录不存在或已被移动」「崩溃目录不是文件夹」「崩溃目录不在当前游戏目录内」，成功返回实际打开的 `dir`。
- 回归：`scripts/crash-test.js` 7→9 项，新增 `crashDirs` 版本目录优先与关闭隔离/无版本去重；`scripts/main-launch-test.js` 123→128 项，新增 http/https/mailto 打开成功、危险协议/非法/空链接拒绝且不调用系统、系统打开失败可读错误、崩溃目录缺失/非文件夹/越界拒绝与全局/隔离版本目录成功返回路径；`scripts/ui-smoke.js` 102→103 步，新增「更多·外部链接打开失败提示具体操作」。新增主进程测试在 1.5.58 旧代码首个新增断言失败，旧界面测试复现「打开反馈链接失败未提示具体操作: 操作失败：只支持打开 http、https 或 mailto 链接」；修复后全部通过。

## v1.5.58 修复

- 存档、截图与崩溃目录打开失败不再静默或只报笼统错误：主进程统一校验目标存在且确实是文件夹，并等待 `shell.openPath` 的返回结果后再报告成功；`versions:open` 对“路径存在但是文件”分别提示「版本目录不是文件夹」「游戏目录不是文件夹」，`saves:backupOpenDir`、`screenshots:openDir` 不再忽略系统打开失败，`crash:openDir` 会区分目录缺失、目标不是文件夹与系统打开失败；渲染层存档打开、备份目录、备份位置、截图目录、截图文件位置（含预览弹窗）和崩溃目录入口统一走 `PCL.openDir`，提示具体操作并清理 Electron 前缀。
- 回归：`scripts/main-launch-test.js` 118→123 项，新增版本/游戏路径为文件时拒绝打开、截图目录与备份目录打开失败回传、备份目录成功返回实际目录、崩溃目录缺失/非文件夹/合法目录等待打开；`scripts/ui-smoke.js` 100→102 步，新增「百宝箱·存档与截图打开失败提示具体操作」与「百宝箱·崩溃目录打开失败提示具体操作」。新增测试在 1.5.57 旧代码上复现「未提示 打开存档失败：存档目录已被移动，实际: 存档目录已被移动」与「打开崩溃目录失败未提示具体操作: 操作失败：崩溃目录不存在或已被移动」，旧主进程测试也在截图目录打开失败被静默成功处失败；修复后全部通过。

## v1.5.57 修复

- 版本内容管理不再吞错或误报：版本页的 Mod / 资源包 / 光影包单条启用/禁用、删除、全部启用/全部禁用失败时会清理 Electron 前缀并提示具体操作与原因（例如「启用「Mod」失败：磁盘只读」「全部禁用「Mod」失败：目录只读」）；切换成功直接应用接口返回的新列表，删除成功但列表刷新失败时先从界面缓存移除条目并单独提示，不再误报「状态切换失败」或「删除Mod失败」；批量操作增加按钮禁用与进行中文案，部分失败时返回并展示失败数量、首个原因与文件名，`core/content.js` 的 `toggleAll` 不再静默忽略目标重名冲突或重命名异常。
- 打开目录失败明确可见：主进程 `versions:open` 改为等待 `shell.openPath`，目录不存在或系统打开失败会返回明确错误；渲染器新增 `PCL.openDir` 统一包装，版本内容目录、版本目录/文件夹、游戏目录、更新目录、下载页与百宝箱、版本选择页、助手与诊断修复的打开入口均提示「打开××失败：原因」。切换游戏文件夹时打开目录已从切换流程中隔离，打开失败不会误报「切换文件夹失败」。
- 回归：`scripts/content-test.js` 23→24 项，新增批量启用遇到目标名称冲突时跳过并记录失败项；`scripts/main-launch-test.js` 115→118 项，新增加载目录等待/失败/版本目录不存在 3 项；`scripts/ui-smoke.js` 98→100 步，新增内容管理切换删除与批量启停失败提示和刷新失败隔离、版本页打开目录失败提示具体操作。三项新测试在 1.5.56 旧代码均复现失败，修复后全部通过。

## v1.5.56 修复

- 个性化操作失败不再只显示笼统的“操作失败”：设置页选择/清除背景、打开背景文件夹、刷新背景、选择/恢复启动器图标、选择/清除背景音乐、选择皮肤（含自定义皮肤单选）以及清除音乐均单独捕获 IPC 失败，清理 Electron 错误前缀并提示具体操作，例如「选择背景失败：磁盘只读」「打开背景文件夹失败：原因」；失败时不改写本地设置、不误弹成功提示，主操作已成功但刷新背景预览失败时单独给出警告。
- 个性化文件替换与配置保存保持一致：`pickPersonalFile` 覆盖背景/音乐/皮肤/图标等固定目标文件前先备份旧文件，配置严格保存成功后才保留新文件；配置写盘失败会恢复旧文件（首次选择则删除刚复制的新文件）、清理备份临时文件并回滚窗口图标，避免出现“配置仍是旧路径，但磁盘上的旧背景/图标已被新文件覆盖”或留下孤儿文件。配置恢复可写后可正常重新选择。
- 回归：`scripts/main-launch-test.js` 109→115 项，新增背景替换失败恢复旧内容、图标替换失败恢复旧文件且不应用新图标、首次选择音乐/皮肤失败清理新文件且不写模型、恢复可写后正常保存；`scripts/ui-smoke.js` 96→98 步，新增 8 类个性化接口失败分别提示具体操作且本地/落盘状态不变，以及背景选择/清除与音乐选择成功后更新状态和预览。同一套 98 步界面测试在 1.5.55 旧代码上复现「未提示 选择背景 失败原因：操作失败：磁盘只读」，新代码全部通过。

## v1.5.55 修复

- 版本列表刷新与首屏初始化失败不再清空当前版本：版本选择页刷新分别判断文件夹、版本列表与设置读取失败，版本读取失败时保留原有列表与当前版本并跳过自动补选/清空，文件夹与设置读取失败也会独立提示；首屏初始化区分设置/版本读取错误并新增 `PCL.reconcileInitialVersion`，自动补选默认版本或清空失效版本保存失败时保留旧本地状态并提示「保存默认版本失败：…，本次将临时使用 X」/「清空失效版本记录失败：…」。
- 选用、收藏、删除与版本设置收尾不再误报或吞错：版本选择页与版本管理页选用/收藏失败会清理 IPC 前缀提示「选用版本失败：原因」并留在本页；删除成功但刷新列表或切换默认版本失败时显示「已删除 X，但…」并保留降级列表，不再整体报「删除失败」；版本设置弹窗保存成功但列表刷新失败时提示「版本设置已保存…刷新版本列表失败：…」并关闭弹窗，不再误报保存失败诱导重复提交；切换文件夹失败也会清理错误前缀。
- 设置页保存失败统一回滚：全局版本隔离、窗口模式、内存自动/滑条、Java 下拉与安装、皮肤、个性化主题/标题栏/透明度/复选框/背景音乐、联机端口、下载源单选与测速、日志级别、AI 配置与通用开关统一走 `saveSettingsSafely`，失败时提示清理后的原因并重绘回滚，不再保留未保存的控件值或提示成功；切换游戏目录时主保存成功后若文件夹/版本列表刷新或自动选择版本失败，仅提示「游戏目录已更新，但…」并保留新目录，不再误报「切换游戏目录失败」把输入改回旧目录。
- 回归：`scripts/ui-smoke.js` 88→96 步，新增首屏读取/版本校正失败提示、设置页下拉/开关/内存回滚、个性化/联机端口回滚、游戏目录已保存但版本刷新失败、版本选择刷新失败保留状态、选用失败停留本页、删除当前版本后切换失败仍提示已删除、版本设置弹窗保存后列表刷新失败不误报；同一套测试在 1.5.54 旧代码复现 10 个 JS 错误，在 1.5.55 新代码 96 步全部通过且无 JS 异常。其余测试计数不变。

## v1.5.54 修复

- 任务浮窗按任务隔离状态：`renderer/js/app.js` 以 `taskId` 维护每个任务的最新进度、速度与取消状态。点击取消后进入“取消中…”的按钮不再被后续进度事件重置为可点击；多个任务并存时只有新启动的任务抢占浮窗显示，旧任务的后台进度不会覆盖当前任务，当前任务结束时若仍有后台任务会自动切回其最新进度；修复任务完成后的延迟隐藏会误关刚启动的新任务浮窗；任务完成刷新版本列表失败会独立提示原因。
- 整合包安装后保存版本隔离失败不再误报安装失败：`markPackIsolated()` 先深拷贝 `versionSettings` 再严格保存，避免直接修改 `config.get()` 返回对象导致保存失败回滚后仍残留未落盘的隔离标记；保存失败只返回“版本隔离设置保存失败（…），请到版本设置中手动开启版本隔离…”警告，Modrinth / CurseForge / 本地整合包安装入口仍返回 `ok: true` 与 `warning` / `isolationWarning`，下载页安装完成提示会显示「整合包已安装：ID，但版本隔离设置保存失败…」，不再让用户误以为安装失败而重复安装。
- 主页切换账号保存失败回滚：账号下拉框切换时先禁用控件，`accounts:select` 失败后恢复原账号选择与缓存值，清理 IPC 错误前缀并提示「切换账号失败：原因」，不再出现下拉框显示新账号但实际配置仍是旧账号的假切换。
- 回归：`scripts/main-launch-test.js` 105→109 项（正常安装保存隔离并合并资源警告、配置写入失败时隔离保存失败仍返回安装成功与警告且回滚隔离标记、任务完成事件携带警告、恢复可写后正常保存）；`scripts/ui-smoke.js` 84→88 步（取消中按钮不被后续进度重置、旧任务延迟隐藏与并发进度不覆盖当前任务、主页切换账号失败回滚、整合包安装成功但隔离保存失败的警告提示）。其余测试计数不变。

## v1.5.53 修复

- 配置保存失败不再“假保存”：`core/config.js` 的 `Config.set()` 在磁盘写入失败时回滚内存中的旧配置；新增 `strict` 选项，主进程所有 IPC 写入统一走 `saveConfigPatch()`，磁盘/配置目录不可写时向渲染层抛出清理后的失败原因，`settings:get` 等读到与磁盘一致的状态，不再把未落盘的修改当成成功。窗口状态、启动后版本记录与启动目录迁移等后台非 IPC 路径保留宽松写入，避免影响启动流程。
- 设置页保存失败统一提示并回滚：`PCL.saveSettings` 捕获设置 IPC 失败后保留旧设置并抛出去除 IPC 前缀的错误；设置页的游戏标题、自定义信息、启动选项、全局 JVM/游戏参数、更新清单与 API Key/Client ID 等输入监听统一经 `saveSettingsSafely` 提示「保存设置失败：原因」并重绘回滚控件，且成功提示只在真正保存后出现；窗口尺寸保存失败补上错误提示；版本选择页自动切换版本失败时保留旧版本并重新同步缓存；全局 `unhandledrejection` 兜底其余遗漏的异步失败。
- 重命名/安装成功后的收尾失败不再误报：版本重命名、加载器安装、本地整合包安装与线上整合包安装把“已成功写入磁盘”和“保存当前版本/刷新版本列表”拆开处理；收尾失败分别提示「刷新版本列表失败：原因」「设为当前版本失败：原因」等，同时照常提示已重命名/已安装，不再把成功操作报成失败、恢复已失效按钮或诱导重复安装。
- 回归：`scripts/config-test.js` 40→43 项（普通保存失败回滚、严格模式抛错且不落盘、恢复可写后正常保存）；`scripts/main-launch-test.js` 103→105 项（配置写入失败时 settings:set 抛错且不回写内存、恢复后正常落盘）；`scripts/ui-smoke.js` 80→84 步（设置页保存失败提示原因并回滚输入与缓存、版本重命名/整合包安装/加载器安装成功后收尾失败不误报）。其余测试计数不变。

## v1.5.52 修复

- 版本设置保存失败时不再“假保存”：版本详情页修改 JVM 参数、标题、隔离、内存模式等设置时，原先保存 IPC 抛异常会成为未处理异常，界面仍显示修改后的值，用户误以为已生效。现在统一捕获失败、清理 IPC 错误前缀并提示「保存版本设置失败：原因」，随后按上次成功保存的设置重绘回滚控件与缓存，恢复后可正常再次保存。
- 确认/输入弹窗的异步回调统一兜底：`PCL.confirm` 与 `PCL.prompt` 关闭弹窗后会执行删除、停止游戏等异步回调，原先回调抛错时既没有界面提示又会产生未处理异常。现在统一捕获并提示「<标题>失败：原因」，清理 `Error invoking remote method …: Error:` 前缀，避免静默失败。
- 安装向导不再把安装后的收尾失败误报为安装失败：自动安装成功但保存当前版本或刷新版本列表失败时，原先向导会留在界面并把按钮恢复成“开始安装”，甚至让用户误以为安装失败而重复安装。现在安装本身成功后立即关闭向导，设置保存失败提示「已安装 X，但设为当前版本失败：原因」，刷新列表失败另行提示，成功提示「已安装 X」照常显示；只有安装本身失败才恢复按钮并在向导内显示原因。
- 回归：`scripts/ui-smoke.js` 77→80 步，新增「版本设置页·保存失败提示原因并回滚界面」「公共弹窗·确认与输入回调异常统一提示且不产生未处理异常」「下载向导·安装失败恢复按钮且安装后收尾失败不误报」；其余测试计数不变。

## v1.5.51 修复

- 修复更新窗口按钮在下载成功或异常后一直卡住：点击「仅下载」成功后按钮原先停在禁用的“下载中…”状态，用户看不到是否完成；下载返回失败、或「立即更新并重启」IPC 抛异常时也没有统一兜底，按钮可能保持禁用或产生未处理异常。现在成功后显示禁用的“已下载”，下载/安装失败或抛出异常都会恢复按钮文字与可点击状态，并清理 IPC 错误前缀后提示具体原因。
- 修复背景音乐异步加载竞态：快速关闭背景音乐或连续切换曲目时，`PCL.applyMusic` 读取音乐数据的请求可能晚到，旧逻辑会用旧结果覆盖新曲目，甚至在用户已经关闭音乐后仍开始播放。现在为音乐加载增加调用序号，并在等待音乐数据返回后重新核对当前 `playMusic` 与曲目路径，只让最新一次调用生效。
- 回归：`scripts/ui-smoke.js` 75→77 步，新增「背景音乐异步加载期间关闭或切换不会误播旧曲」与「更新弹窗·仅下载成功/失败与安装异常后按钮状态恢复」。其余测试计数不变。

## v1.5.50 修复

- 背景音乐开关、选曲与清除即时生效：`PCL.saveSettings` 原先只在改动主题、背景、皮肤等键时重新应用个性化，`playMusic` 不在触发列表里；设置页勾选/取消「播放背景音乐」、选择新音乐或清除音乐后，配置虽已保存，但当前曲目不会立即播放/切换/暂停，必须等到其他个性化设置刷新或重启。现在把 `playMusic` 纳入个性化刷新键，开关与选曲/清除都会立刻加载、切换或暂停当前曲目。
- 自动检查更新不再因不在首页而丢失提示：原先自动检查发现新版本时如果用户不在主页，只弹出一条指向「更多 → 关于」的提示（该页没有更新入口），随后本次启动就标记为已检查，用户很容易错过更新。现在自动检查无论停留在哪个页面，发现新版本都会正常弹出更新窗口；如果检查期间用户启动游戏或打开其他弹窗，则保持未检查状态并在 5 秒后重试，不会永久跳过。
- 文档：修正 README 中界面冒烟步数说明（68→75 步），补充本轮 2 条回归说明；`scripts/ui-smoke.js` 73→75 步，新增背景音乐开关即时加载/暂停，以及非主页自动更新弹窗与启动中延后重试回归。其余测试计数不变。

## v1.5.49 修复

- 版本自动切换统一走设置保存入口并清理旧缓存：版本选择页刷新版本列表后，如果当前版本已被删除/失效，原先直接改写本地 `settings.version` 并调用 `API.settings.set`，没有经过 `PCL.saveSettings` 的变化检测，服务器列表等旧版本缓存会残留；现在自动补选第一个可用版本或清空选择时统一走 `PCL.saveSettings`，缓存世代立即失效并清理旧数据，保存失败时回退本地状态并提示错误。
- 删除/重命名当前版本后同步设置与缓存：版本选择页与版本管理页删除当前版本时，原先先把本地版本号改成下一个版本再调用 `PCL.saveSettings`，旧设置快照被提前污染，导致版本变化检测失效；现在传入新版本号交给统一保存入口更新状态与缓存。版本详情重命名当前版本后也从直接改写本地版本号改为调用 `PCL.saveSettings`，服务器列表缓存随版本变化一起失效。
- 清理下载页废弃安装弹窗：移除无调用点的旧 `openInstallModal` 及其专属 `loadForge` / `loadNeo` 辅助函数（实际安装流程使用 `openLoaderWizard`），减少约 180 行遗留代码和后续误维护风险。
- 回归：`scripts/ui-smoke.js` 68→73 步（刷新后当前版本失效自动补选并清理服务器缓存；刷新后无可用版本自动清空并清理缓存；版本选择页与版本管理页删除当前版本后自动补选并清理缓存；版本详情重命名当前版本后同步设置、进入新版本详情并清理缓存）。其余测试计数不变。

## v1.5.48 修复

- 更改游戏目录后自动选中可用版本：设置页手动输入游戏目录或点击「选择」切换目录后，主进程会清空旧目录的版本选择；原先前端只重新读取版本列表，`settings.version` 仍为空，导致主页虽然显示着版本但「版本设置」按钮点击无反应、下载页显示未选择版本。现在通过 `applyGameDirChange` 重新加载设置、文件夹与版本列表，并在新目录存在版本且当前选择无效时自动选中最新的第一个版本并保存，同时同步清理旧版本/旧目录缓存；切换失败会提示错误并恢复输入框，选择目录期间禁用按钮避免重复触发。
- 网页预览配置备份与桌面版一致：`renderer/js/api.js` 的 Mock 导入/导出备份改用与 `core/configbackup.js` 一致的排除集合，补充排除 `launcherIcon` 与 `backgroundCleared`，不再把自定义图标路径和背景清除标志写入浏览器预览的配置备份。
- 回归：`scripts/ui-smoke.js` 65→68 步（手动输入游戏目录后自动选中版本并可从主页进入版本设置；点击选择游戏目录按钮同样自动选中版本并显示新路径；网页预览导出/导入配置备份不包含本机路径与背景清除标志）。其余测试计数不变。

## v1.5.47 修复

- 自定义启动器图标可设置、重启保留与恢复默认：补齐设置 → 个性化里的「启动器图标」入口（选择图标 / 恢复默认图标，显示当前路径），支持 PNG / JPG / ICO 等图片；主进程选择时先校验图片可被 Electron 解码，无效图片不会覆盖配置，有效图标立即设置到当前窗口，`createWindow` 启动与新开窗口时自动沿用，损坏/丢失的文件安全回退内置图标，`personal:clearIcon` 恢复默认图标；`launcherIcon` 加入配置默认值、旧目录迁移与配置备份排除。
- 截图缩略图失败后不再重复请求：修复失败标记 `''` 被当作「未请求」导致每次重渲染都重新生成失败缩略图的问题；现在用 `null` 表示进行中、`''` 表示失败，并过滤并发重复请求，重渲染不再自动重试，点击「刷新」时才清除失败标记重新尝试。
- 修正 `README` 中 `verify-release` 示例路径：从 `source/` 目录执行时改为 `../../StartPro-Launcher-1.5.47`。
- 回归：`scripts/config-test.js` 38→40 项（默认值与备份排除）；`scripts/main-launch-test.js` 97→103 项（默认图标、选择校验与立即应用、无效图片拒绝、重启沿用、恢复默认与新窗口回退）；`scripts/ui-smoke.js` 63→65 步（图标入口选择/恢复，截图失败缩略图重渲染不重复请求且刷新可重试）。其余测试计数不变。

## v1.5.46 修复

- 设置页切换全局版本隔离立即清理缓存：修复「设置 → 游戏 → 版本隔离」下拉框在等待保存完成前原地改写本地设置，导致旧设置快照被污染、隔离变化检测失效的问题；现在改为等待保存并同步开关，`PCL.saveSettings` 也改为先复制旧设置快照。切换后内容列表、版本详情、版本设置与服务器列表缓存立即失效，版本列表随之刷新，不再继续读写旧目录。
- 选择自定义皮肤即时生效：修复在「设置 → 游戏」点击「选择皮肤 PNG」或「自定义」单选并选好文件后，只重绘界面却未把主进程已保存的 `skinModel=custom` / `skinFile` 同步回本地状态的问题；现在会立即更新本地状态、重新加载皮肤预览并高亮自定义，主页头像同步更新，无需重启启动器。
- 回归：`scripts/ui-smoke.js` 61→63 步（设置页版本隔离下拉框切换后清理缓存并刷新列表；选择皮肤按钮与自定义单选两条路径均同步本地状态、高亮自定义并重新加载预览）。其余测试计数不变。

## v1.5.45 修复

- 清除背景后不再自动复活：`main.js` 新增 `backgroundCleared` 本机标记，点击「清除背景」时清空路径并置位，选择新背景时复位；`personal:getBackground` 只在未主动清除且配置路径不可用时才回退扫描背景目录，并按文件修改时间取最新图片（不再按文件名排序）。`core/config.js` 为旧配置补默认值 `false` 并规范化脏数据，`core/configbackup.js` 不把该本机界面状态写入备份；界面层同步标记状态，清除后标题栏/窗口背景立即消失。
- 版本隔离切换后刷新目录相关缓存：版本详情里修改「版本隔离」时会立即丢弃该版本的详情与内容列表缓存、失效服务器列表缓存并重新读取版本列表，内容管理页不再继续展示旧目录的 Mod/资源包/光影包；设置页切换全局「版本隔离」或导入配置引起隔离变化时，同样清理内容/版本详情/服务器缓存并刷新版本列表（同时让 `PCL.syncGameDataCaches` 识别隔离变化），避免在旧目录缓存上执行启用/禁用等操作。
- 回归：`scripts/config-test.js` 35→38 项（背景清除标记默认值、脏值规范化与备份排除）；`scripts/main-launch-test.js` 95→97 项（清除后 `getBackground` 返回未设置、目录回退按修改时间取最新）；`scripts/ui-smoke.js` 59→61 步（版本详情切换隔离后重新读取内容列表并显示新目录内容、全局切换隔离后清理内容/详情/服务器缓存并刷新版本列表）。其余测试计数不变。

## v1.5.44 修复

- 继承链加载器识别：`core/version.js` 新增 `resolveLoader` / `resolveLoaderDetail`，同步与异步版本扫描都沿 `inheritsFrom` 链解析加载器，并优先采信各层级版本 JSON 的 `type` / `mainClass`，其次才回退目录名/JSON id 关键词；整合包继承自定义名称的 Fabric / Quilt / Forge / NeoForge 父版本时不再显示为空，名称含其他加载器关键词的整合包（如「Forge 冒险整合包」）也不会被误判。整包展示名不再参与加载器推断；继承链成环、层级过深或父版本 JSON 缺失（保留对 `inheritsFrom` 字符串的最后回退）均安全处理。
- 整合包导出加载器依赖：`core/packexport.js` 的 `detectPackLoader` 接收 `gameDir`，会读取整条继承链的安装元数据与 `libraries` 坐标；为自定义名称父版本导出 `.mrpack` 时现在能正确写入 `fabric-loader` / `quilt-loader` / `neoforge` / `forge` 依赖版本（优先父加载器 `loaderVersion`，缺失时从 `net.fabricmc:fabric-loader` 等库坐标补齐），不再漏写加载器依赖或用整合包展示名误判加载器。
- Quilt 版本图标：`renderer/js/app.js` 的版本方块新增 Quilt 专属淡紫羊毛配色（`blockKind` 返回 `quilt`），Quilt 版本在版本选择、版本管理与详情页显示专属方块，不再落回草方块；其他加载器与原版图标保持不变。
- 回归：`scripts/version-test.js` 39→47 项（8 项继承链加载器识别，含同步/异步一致、自定义名称父版本、展示名不误判、父目录名与缺失父 JSON 回退、循环继承安全）；`scripts/packexport-test.js` 18→22 项（自定义名称 Fabric/Quilt 父版本导出依赖、从父加载器库坐标补齐版本、modpack 展示名不推断）；`scripts/ui-smoke.js` 58→59 步（Quilt 方块类型、QT 角标与专属配色）。其余测试计数不变。

## v1.5.43 修复

- 加载器安装先预检、再装底座：Fabric / Quilt / Forge / NeoForge 都在安装基础原版或下载安装器之前完成版本名生成/规范化、与原版同名拒绝、同名版本冲突检查；自定义名称冲突时不再先把新原版写入 `versions`。自动命名版本已存在时仍按原有行为复用，不重复安装/下载。
- 安装失败回滚本轮新建版本：Fabric / Quilt 在 profile 配置请求失败、依赖库安装失败等错误下清理本轮新建的基础版本与未完成的加载器目录；Forge / NeoForge 在底座安装、安装器下载或 `--installClient` 运行失败时清理本轮新建的基础版本与安装器生成的半成品版本。安装前已存在的版本、复用的加载器/底座与共享 `libraries` / `assets` 缓存保持不变。
- Quilt 自定义名称识别：`core/version.js` 的 `detectLoader` 改为优先依据版本 JSON 的 `type` 与主类识别加载器，再回退目录名/版本 id 关键词；自定义名称的 Quilt 版本（目录名任意合法名称）现在会在版本列表正确显示 Quilt，同时保持自定义名 Fabric / Forge / NeoForge 与名称不含关键词的原版不误判。
- 回归：新增 `scripts/loader-test.js`（26 项，离线桩覆盖四类加载器的名称冲突预检、配置/下载/安装器失败清理、已有底座保护、正常安装、自动名复用与自定义名称识别），`package.json` 增加 `test:loader`；全量离线回归 28 组、界面冒烟 58 步与主进程 95 项通过。其余测试计数不变。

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
node scripts/ui-smoke.js          # 界面：无头 Chromium 逐页点击（123 步，含全面检查按当前下载源方向一键切换、非法主题色回退默认蓝与主题色归一、非法窗口宽高/最大内存/窗口不透明度修正、局域网真实主机/复制/过期清理/监听失败与组播告警、微软登录取消、搜索竞态、加载器切换与 CurseForge/Modrinth 整合包安装参数回归、Quilt 方块图标回归、自定义启动器图标即时应用/恢复、截图缩略图失败不重复请求与手刷重试、更改游戏目录（手动输入/选择按钮）后自动选中可用版本并可从主页进入版本设置、网页预览配置备份排除本机路径与背景清除状态、设置页配置导出/导入失败提示具体原因且不抛未定义函数、本地整合包选择/安装期间禁止重复点击并恢复按钮、添加账号提交中禁止重复点击并失败恢复、关闭添加账号弹窗取消在途外置认证并忽略晚到结果、关闭离线登录弹窗晚到成功仅静默同步不提示不重绘、添加账号失败提示清理 IPC 前缀、版本切换/删除/重命名缓存清理、背景音乐开关即时加载/暂停与自动更新非主页弹窗/启动中延后、背景音乐异步加载竞态、更新弹窗按钮成功/失败/异常恢复、版本设置保存失败回滚、确认/输入弹窗回调异常兜底、安装向导收尾失败隔离、配置保存失败回滚与设置页保存失败提示、版本重命名/整合包安装/加载器安装成功后收尾失败隔离、任务浮窗取消中状态与并发/延迟隐藏、主页切换账号失败回滚、整合包隔离保存失败警告、首屏设置/版本读取失败不清空选择、设置页下拉/开关/内存/个性化/联机端口保存失败回滚、游戏目录已保存但版本刷新失败、版本选择刷新失败保留状态、选用失败提示原因、删除后收尾失败仍提示已删除、版本管理/版本选择复制后刷新列表失败不误报、版本管理/版本选择删除成功但临时目录清理失败弹警告、配置导入跳过非法主题色/枚举/版本设置并提示、版本重命名配置保存失败保留弹窗并显示原因、版本设置弹窗列表刷新失败不误报、个性化接口失败提示具体操作且不改状态（背景选择/清除/打开文件夹、图标选择/恢复默认、音乐选择/清除、皮肤选择）、背景选择/清除与音乐选择成功后更新状态和预览、版本内容管理切换/删除/批量启停失败提示与刷新失败隔离、版本页打开目录失败提示具体操作、更多页外部链接打开失败提示具体操作、崩溃目录打开沿用本次分析版本、崩溃分析忽略外部链接时提示原因、存档备份被软链接边界拒绝时提示原因并恢复按钮、删除软链接别名存档确认说明真实目标并提示已移除别名、存档与截图根目录异常时显示具体错误而不是空列表、备份目录异常时显示具体错误而不是空备份列表、空间清理跳过被重定向的目录并提示），捕获 JS 异常
node scripts/diagnostics-test.js   # 全面检查：完整版本应通过，缺库版本应报失败；网络检查按当前下载源建议切换到可用的另一边
node scripts/diagnostics-report-test.js # 诊断与反馈报告：结果规整与评分重算、合并报告结构、日志筛选与二次脱敏、用户/游戏/配置/Java 路径替换、Windows 大小写不敏感、未知 POSIX（中文首段）/Windows（带空格目录与自定义空格目录）/UNC 路径匿名化（18 项）
node scripts/updater-test.js       # 更新检查：重试、备用源、坏清单处理、更新包 .tmp 校验复用/损坏重下与清单 size 写错自动重探（19 项）
node scripts/net-test.js           # 下载看门狗、分段回退、断点续传与独立取消信号（42 项）：断流/卡死中断、备用源切换、校验、超时参数透传、分块失败/卡死快速回退、单连接与分段前缀续传、跨进程分段恢复与块哈希校验、identity 编码、完整 .tmp 校验复用与无校验同尺寸残片重下、单连接/分段/fetchJson 独立取消、同目标合并下载按调用方取消与清理等待、全局取消立即移除控制器与旧作用域隔离回归
node scripts/launch-test.js        # 启动链路：重复依赖库去重、旧版 natives 分类器检查与安装/修复/启动共用标记及自动解压/修复/缓存、Java 16/17/21/25 兼容、本地账号 id 的真实 UUID 与 XUID、auth_session 与直连参数、参数行引号解析、UTF-8 拆块与日志行拼接
node scripts/repair-test.js        # 版本修复：缺失/0 字节/截断客户端 jar 自动补全、继承版本回溯底座 jar、独立有效子 jar 复用、损坏子 jar 不遮蔽底座、自建版本不按体积阈值误判、ZIP 中央目录结构与全量本地文件头校验、natives 共享标记与本地库补回（31 项）
node scripts/launch-session-test.js # 启动并发门闩与取消令牌：并发启动拒绝、取消幂等、已取消旧流程可安全接管、旧取消不污染新启动、运行进程归属（24 项）
node scripts/main-launch-test.js    # 真实 main.js 启动 IPC 集成：并发拒绝、准备阶段取消、自动 Java 取消与立即接管、微软续期取消失效、任务全局取消后立即新开任务、运行状态清理、全局/版本窗口模式与窗口尺寸/内存上限/窗口不透明度规范化、设置返回运行时字段、联机发现开关与端口、监听失败/告警/中断事件、剪贴板写入 IPC、配置备份导入校验与生效、彗星端安装兜底校验、账号 IPC 不返回令牌、微软登录取消后晚到轮询不写账号、外置登录关闭弹窗中止在途请求且不写账号/预取消不认证、启动器日志、诊断报告、隔离截图目录、主窗口位置/尺寸持久化、自定义启动器图标与配置写入失败严格回滚、整合包安装后版本隔离保存失败警告与回滚、版本内容批量启停记录失败项、打开版本/游戏/崩溃目录校验目标文件夹并等待返回明确错误、截图/备份目录打开失败回传、外部链接协议校验与系统打开失败提示、崩溃目录限定当前游戏目录并返回实际路径、按崩溃分析版本打开隔离目录与符号链接越界拒绝、崩溃分析忽略外部链接日志并允许目录内软链接、存档元数据与备份内部软链接边界、本地回收站 .spl-trash 重定向拒绝与正常退回、别名存档/截图删除移动真实目标并清理别名、备份槽异常时列表/新建备份/打开目录明确报错、顶层 saves 导入报错、游戏目录为文件时明确报错、复制版本运行中拦截/软链接独立复制/失败回滚、版本重命名配置提交失败回滚与失效目标拒绝、非法直连服务器地址保存拒绝、删除版本配置保存失败回滚与残留临时目录警告、配置导入非法版本直连地址/枚举字段过滤与全无效版本设置跳过、运行时保存非法主题色/全局枚举/版本设置规范化与非法版本枚举拒绝、损坏版本 JSON 跳过与详情错误提示、版本复制目标并发创建保护与截图列表过滤隐藏临时目录、下载源回退后安装镜像沿用实际源与全面检查建议方向、整合包安装按基础版本解析 Java/缺 Java 自动安装、OptiFine 沿用手动 Java 与缺 Java 自动安装并传入主版本、版本复制在隐藏暂存目录完成且提交前目标不存在、复制进行中刷新列表不误删暂存目录、复制残留自动回收（188 项，含 IPC 通道唯一注册、日志查看按文件读取/非法回退/单文件导出与审计、诊断报告复制/预览/导出/取消/自动重查、预览快照一致、自定义游戏文件夹/Java/未知绝对路径脱敏、空白/非法游戏目录防护、版本隔离截图目录与全局回退、多显示器恢复与离屏回退、图标选择校验/无效图片回退/重启恢复/恢复默认）
node scripts/lan-test.js           # 局域网发现：默认/自定义监听端口、非法端口回退、MOTD 解析与颜色清洗、真实来源主机与稳定房间键、绑定失败/组播告警/运行中中断/提前停止处理与真实 UDP 收包（20 项）
node scripts/logger-test.js         # 启动器日志：info/debug 过滤、1 MB 轮转保留 3 份、令牌/API Key/密码/Bearer/JSON 敏感键脱敏、换行压平、不可写目录不抛出、按白名单文件名单独读取轮转文件（21 项）
node scripts/log-viewer-test.js     # 启动器日志查看辅助：级别识别、问题/仅错误筛选、关键词搜索、统计、日志文件选择与范围、导出头部与二次脱敏（17 项）
node scripts/window-state-test.js   # 主窗口位置/尺寸持久化：880×560 最小限制、多显示器恢复与夹紧、离屏回退、move/resize 防抖、最大化/全屏/最小化忽略、关闭立即冲刷与释放（19 项）
NODE_PATH=/tmp/tools/node_modules node scripts/verify-release.js ../../StartPro-Launcher-1.5.92  # 发行包完整性：asar 核心文件、生产依赖（adm-zip）与干净环境模块加载校验
node scripts/starmoon-test.js      # 游玩辅助·彗星端：版本表与别名解析、下载落盘隔离/共享目录、旧包与禁用包替换、下载失败保护（6 项）
NODE_PATH=/tmp/tools/node_modules node scripts/content-test.js  # 内容管理：带版本号/点号的资源包与光影包文件夹启停删除、Mod 元数据与重复检测、重名与路径校验、批量启停冲突失败记录（24 项）
node scripts/modrinth-test.js      # Modrinth 安装：资源包/数据包加载器筛选、前置兼容校验、事务式失败回滚、主/前置校验复用、整合包版本/加载器筛选、Forge 整合包按基础版本解析 Java、client-overrides 优先级、版本元数据保护、安装前预检与失败清理新建底座（20 项）
node scripts/curseforge-test.js    # CurseForge 安装：Search/Server 文件名、版本与加载器严格校验、覆盖目录、事务式失败回滚、前置元数据失败回滚、主/前置校验复用、Forge 整合包按基础版本解析 Java、整合包覆盖路径保护与安装前预检/失败清理（30 项）
node scripts/accounts-test.js      # 账号：Xbox Live/XSTS/Minecraft 请求体、XUID 采集、设备码轮询、refresh 续期与取消信号、外置登录及其取消信号（24 项）
node scripts/authlib-test.js       # authlib-injector：SHA-256 校验、缓存复用、下载取消与立即重试不误删（4 项）
node scripts/version-test.js       # 版本目录：版本名校验、继承依赖查询、重命名同步 inheritsFrom/安装元数据与失败回滚、损坏版本 JSON 跳过与错误提示、继承链加载器识别、版本复制事务与失败回滚、严格内部临时目录识别与临时目录清理（71 项）
node scripts/servers-test.js       # 服务器列表：版本隔离路径、servers.dat 读写与真实路径边界、异常文件类型提示、临时文件安全、异常条目原始索引与增删改、NBT modified UTF-8 emoji/扩展区汉字读写与旧标准 UTF-8 兼容、地址校验、MOTD 与本地 Server List Ping（35 项）
NODE_PATH=/tmp/tools/node_modules node scripts/packexport-test.js  # 整合包与版本 ZIP 导出：隔离开关内容目录、继承链加载器依赖识别、排除存档/日志/natives 与符号链接跳过（22 项）
NODE_PATH=/tmp/tools/node_modules node scripts/saves-test.js  # 存档导入与路径边界：正常导入 / 同名自动改名 / 拒绝路径穿越、绝对路径与符号链接 / 拒绝外部软链接世界并允许整目录迁移 / 存档图标与元数据真实路径边界 / 拒绝备份含外部软链接的存档 / 根内别名与多版本共享目录按真实路径去重、嵌套别名 isAlias 标记、顶层 saves 异常类型报错与整目录迁移、导入前根校验、backups/backups/saves 异常与整目录迁移、过滤内部临时目录幽灵存档、手工点前缀版本存档正常显示、Minecraft modified UTF-8 emoji 世界名正常显示（35 项）
node scripts/screenshots-test.js   # 截图路径边界：正常读取 / 拒绝外部软链接文件与目录 / 允许根内软链接与整目录迁移 / 别名去重、isAlias 标记与多版本共享目录、顶层 screenshots 异常类型报错、打开截图目录校验与创建、严格内部临时目录幽灵截图过滤与路径拒绝、手工点前缀版本截图正常显示与路径放行（23 项）
node scripts/cleaner-test.js       # 空间清理安全：正常统计与按分类清理 / 跳过指向外部或存档目录的软链接分类目录 / 忽略目录内软链接 / 版本目录软链清理并去重 / 失效版本软链提示 / 整游戏目录软链兼容 / 仅忽略严格内部删除/复制/回滚临时目录、手工点前缀普通版本正常统计与清理（16 项）
node scripts/trash-test.js         # 本地回收站边界：正常退回移动 / 同名不覆盖 / 拒绝 .spl-trash 指向外部、saves、普通文件或悬空软链接 / 整游戏目录软链兼容 / 别名解析与只移除别名 / 同目标多别名的跨根查找与去重 / 跨磁盘复制后删除（18 项）
node scripts/config-test.js        # 配置持久化：原子写入、备份自动恢复、损坏保留、默认值深拷贝、主配置/set/导入去原型污染键、版本级 javaPath 不进入备份、历史空 gameDir 自动修复、全局/版本游戏窗口宽高、内存上限与窗口不透明度规范化、全局枚举/主题色与版本设置枚举/直连地址加载与保存规范化、启动器图标默认值与备份排除（50 项）
node scripts/crash-test.js         # 崩溃分析：2MB+ latest.log 尾部异常、crash-report 头部 Description、全局日志回退、真实路径边界与软链接容错（14 项）
node scripts/installer-test.js     # 加载器：自定义版本名规范化、Forge 独立临时目录与失败清理、跨块 UTF-8 日志
NODE_PATH=/tmp/tools/node_modules node scripts/loader-test.js # 加载器安装事务：Fabric / Quilt / Forge / NeoForge 名称冲突预检、配置/下载/安装器失败清理、已有底座保护、自动名复用、自定义名称识别与损坏安装器 JSON 报错（28 项）
NODE_PATH=/tmp/tools/node_modules node scripts/optifine-test.js # OptiFine 安装：正常/自定义名称安装、已有版本不覆盖、JSON 损坏与缺失校验、与原版同名提前拒绝、安装器/下载失败及落位失败回滚（10 项）
NODE_PATH=/tmp/tools/node_modules node scripts/java-test.js  # Java 安装：选择优先级（含只有 Java 25 时的兼容回退与多版本优先最低兼容）、手动 Java 25/Java 8 直接采用、Windows/Linux/macOS 解压命令、unzip 降级、macOS 深层目录探测、模拟完整安装与失败清理、下载/解压取消、同目录取消后立即重试（23 项）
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

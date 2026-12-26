# StartPro 轻量引导器（Bootstrap）

面向 Windows 10/11 x64 的小体积入口 EXE：用户只需下载约 5.7 MB 的 `StartPro-Bootstrap-0.2.11.exe`（单 EXE），首次运行自动从豆包 CDN 拉取完整运行时，校验 SHA-256 后解压到本地缓存，自动创建桌面快捷方式并启动；之后直接启动缓存，不再重复下载。

> 说明：轻量引导器只是把“下载 + 解压 + 启动”自动化。SPL 目前仍基于 Electron，首次运行仍需下载约 100 MB 运行时；真正把应用本体降到几 MB 需要更换运行时（如 Tauri/WebView2 或 .NET 重写）。

## 工作流程

1. 并行读取线上版本清单 `https://acmagnus.github.io/StartPro-Launcher/update.json` 与备用 raw 清单 `https://raw.githubusercontent.com/ACMagnus/StartPro-Launcher/main/update.json`（版本、大小、SHA-256、下载地址）：两个来源都成功时选择版本号较新的清单，第一个来源成功后最多等待 1.5 秒宽限即采用已成功结果；若上次缓存清单比线上返回的更新则保留较新缓存；全部失败时回退到上次成功缓存的清单 `last-manifest.json`，再失败回退到编译期内置版本。
2. 目标版本未缓存时：加下载锁（锁文件记录进程 PID；若上次异常退出/被强杀导致持锁进程已不存在，启动时立即回收失效锁，不白等 15 分钟）→ 探测服务器是否支持 Range → 默认 8 个并发分片下载（上限 16）；单个分片失败最多重试 3 次并只补下缺失的 Range 区间，已完成分片与半截分片保留在 `payload-<哈希>-<大小>-<分片数>.parts/`，进程中断后下次运行继续复用；服务器返回 416 或忽略 Range 时清理该残片从 0 重下；分片仍失败才回退单连接并继续回退到 GitHub Release 直链 → 按顺序合并分片并校验文件大小与 SHA-256（成功或校验失败后清理当前载荷全部分片）→ 解压并剥离顶层 `StartPro-Launcher-<版本>/` 目录（防路径穿越）→ 写入 `.startpro-ready` 标记 → 原子重命名到 `app-<版本>`。
3. 准备完成（含直接命中缓存）后自动清理缓存目录：删除版本号低于当前目标的旧 `app-<旧版本>`、超过 1 小时的残留 `.tmp-*` 解压目录与超过 2 小时的残留 `payload-*` 压缩包/分片/断点目录（被占用时只提示不失败）。
4. 启动前（仅默认缓存目录）把引导器自身复制到缓存根目录 `StartProBootstrap.exe` 作为稳定入口，并在桌面创建/修复 `StartPro Launcher.lnk`：优先用 `%SystemRoot%\System32\WindowsPowerShell\v1.0\powershell.exe` 绝对路径执行脚本（缺失时回退 `Sysnative` 与 PATH，不依赖精简 PATH），脚本以 UTF-8 BOM 写入以兼容中文用户名/缓存路径，目标指向稳定入口、图标取应用 EXE、工作目录为缓存根目录；结果记录在 `shortcut.txt`（目标、`.lnk`、当前版本图标三行），快捷方式目标与图标仍对应当前版本时跳过 PowerShell；应用升级到新 `app-<版本>` 目录或图标文件缺失时自动重建，旧名称 `Pro Start.lnk`/`StartPro.lnk` 自动清理。
5. 已缓存时直接启动 `StartPro Launcher.exe`，并把命令行参数透传给应用。
6. 缓存目录：Windows 默认优先使用 `D:\StartPro Bootstrap`（先探测目录可写），D 盘不存在或不可写时回退 `%LOCALAPPDATA%\StartPro Bootstrap`（非 Windows 为 `os.UserCacheDir()/StartPro Bootstrap`）；可用 `-dir` 或环境变量 `SPL_BOOTSTRAP_HOME` 覆盖，自定义目录不创建桌面快捷方式以免丢失 `-dir` 参数。

## 命令行参数

| 参数 | 作用 |
| --- | --- |
| （无参数） | 准备运行时并启动 StartPro Launcher |
| `-prepare` | 只下载、校验、解压并准备缓存，不启动（跨平台可用） |
| `-check` | 检查目标版本缓存是否就绪，输出 `READY <目录>` 或 `NOT_READY <目录>`（未就绪退出码 2） |
| `-dir <目录>` | 指定缓存目录（默认 Windows 优先 `D:\StartPro Bootstrap`，否则 `%LOCALAPPDATA%\StartPro Bootstrap`） |
| `-parallel <N>` | 分片下载并发连接数（默认 8，范围 1–16；`1` 为关闭分片、单连接下载） |
| `-version` | 显示引导器版本与内置回退版本 |

## 构建与测试

```bash
go test ./...          # 单元测试：缓存复用、CDN 失败回退、分段下载/分片重试/断点续传、校验失败清理、路径穿越、旧缓存清理、清单解析/离线缓存、可写目录探测、PowerShell 绝对路径解析、快捷方式脚本与含图标路径的 marker 校验、升级后图标失效重建
go vet ./...
./build.sh             # 交叉编译 Windows x64 单 EXE 到 dist/StartPro-Bootstrap.exe
```

仅依赖 Go 标准库（Go 1.23+），无需 Node.js、7-Zip 或 MinGW。Windows 下为控制台程序，启动时会把控制台代码页切到 UTF-8 以正常显示中文进度。

## 发布联动

- 每次 SPL 发版后，`update.json` 更新为最新版本，引导器无需重新分发即可自动拉取新版本，缓存目录按版本隔离（`app-<版本>`）；升级成功后自动删除旧版本缓存。
- 若豆包 CDN 短链过期，引导器会回退到 GitHub Release 直链；同步更新 `update.json` 后恢复 CDN 优先。
- 修改发布目标时需同步更新 `main.go` 中的 `launcherVersion` / `payloadSize` / `payloadSHA256` / `payloadTopDir` / `payloadURLs`，并重新构建 EXE。
- 当前 0.2.11 内置回退为 `1.5.114`（完整包 105,593,314 B，SHA-256 `05f5af87af386f8a254621bf115dea8f8c1cf2fbccdf5aec73b63e90fc7e3556`，CDN `https://aka.doubaocdn.com/s/MvrIeSZ65z`）。

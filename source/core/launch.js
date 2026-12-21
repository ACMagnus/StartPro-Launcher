'use strict';
/**
 * 启动参数构建与游戏进程管理
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn, execFile } = require('child_process');
const { StringDecoder } = require('string_decoder');
const { mergeVersionJson, versionGameDir, versionDir } = require('./version');
const { rulesAllow, libraryArtifact, nativeArtifact, osName, extractNatives } = require('./install');
const { inspectClientJar } = require('./clientjar');
const LAUNCHER_VERSION = require('../package.json').version;

/** 离线账号 UUID：与官方一致（MD5("OfflinePlayer:"+name) 带连字符） */
function offlineUuid(name) {
  const hex = crypto.createHash('md5').update(`OfflinePlayer:${name}`, 'utf8').digest('hex');
  return `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
}

/**
 * Java 版本兼容规则：
 * - 精确匹配；
 * - 1.17 版本 JSON 要求 Java 16，可由 Java 17/21 运行（与 PCL 的 1.17–1.20.4 使用 Java 17 一致）；
 * - Java 17 版本可由 Java 21 运行（1.17–1.20.4 通用）。
 */
function javaFits(required, major) {
  const need = Number(required);
  const have = Number(major);
  if (have === need) return true;
  if (need === 16 && (have === 17 || have === 21)) return true;
  if (need === 17 && have === 21) return true;
  return false;
}

/** 选择默认最大内存：物理内存 1/4，限制在 512~8192 */
function defaultMemory() {
  const gb = Math.floor(os.totalmem() / 1024 / 1024 / 1024);
  const quarter = Math.floor(gb / 4);
  return Math.max(512, Math.min(8192, (quarter || 1) * 1024));
}

/** 解析设置里填写的 JVM / 游戏参数行：支持双引号与单引号包裹空格，孤立引号不会抛异常或吞掉后续内容 */
function splitArgLine(value) {
  const s = String(value == null ? '' : value).trim();
  if (!s) return [];
  const out = [];
  let cur = '';
  let quote = '';
  let has = false;
  for (let i = 0; i < s.length; i++) {
    const ch = s[i];
    if (quote) {
      if (ch === quote) { quote = ''; continue; }
      if (ch === '\\' && s[i + 1] === quote) { cur += s[++i]; has = true; continue; }
      cur += ch;
      has = true;
      continue;
    }
    if (ch === '"' || ch === "'") { quote = ch; has = true; continue; }
    if (/\s/.test(ch)) {
      if (cur || has) { out.push(cur); cur = ''; has = false; }
      continue;
    }
    cur += ch;
    has = true;
  }
  if (cur || has) out.push(cur);
  return out;
}

function fillPlaceholders(str, vars) {
  return str.replace(/\$\{([^}]+)\}/g, (m, key) => (vars[key] !== undefined ? String(vars[key]) : ''));
}

/** 处理 arguments 数组里的 rules 对象 */
function collectArgs(list, features, vars) {
  const out = [];
  for (const item of list || []) {
    if (typeof item === 'string') {
      out.push(fillPlaceholders(item, vars));
      continue;
    }
    if (item && typeof item === 'object' && item.value) {
      if (!item.rules || rulesAllow({ rules: item.rules }, features)) {
        const vals = Array.isArray(item.value) ? item.value : [item.value];
        for (const v of vals) out.push(fillPlaceholders(v, vars));
      }
    }
  }
  return out;
}

/**
 * 解析直连服务器地址：支持 host、host:port、[IPv6]:port、[IPv6] 以及裸 IPv6。
 * 非法地址明确报错，不再像旧逻辑那样静默忽略 --server/--quickPlayMultiplayer 参数。
 */
function parseServerAddress(raw) {
  const text = String(raw || '').trim();
  if (!text) return null;
  let host = '';
  let port = 25565;
  const bad = () => new Error('直连服务器地址格式不正确，请填写如 play.example.com、play.example.com:25565 或 [::1]:25565');
  if (text.startsWith('[')) {
    const m = /^\[([^\]]+)\](?::(\d+))?$/.exec(text);
    if (!m) throw bad();
    host = m[1].trim();
    if (m[2] !== undefined) port = Number(m[2]);
  } else {
    const colons = (text.match(/:/g) || []).length;
    if (colons === 0) {
      host = text;
    } else if (colons === 1) {
      const i = text.lastIndexOf(':');
      host = text.slice(0, i).trim();
      const ps = text.slice(i + 1);
      if (!/^\d+$/.test(ps)) throw bad();
      port = Number(ps);
    } else {
      // 未加方括号的 IPv6 字面量：默认端口；显式端口请写成 [::1]:25565
      host = text;
    }
  }
  if (!host || /[\s/@\\]/.test(host)) throw bad();
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw bad();
  const ipv6 = host.includes(':');
  return { host, port, address: ipv6 ? `[${host}]:${port}` : `${host}:${port}` };
}

/** 按游戏版本生成直连服务器参数：1.20+ 使用 quickPlayMultiplayer（IPv6 需要方括号），旧版本用 --server/--port */
function serverLaunchArgs(raw, releaseTime) {
  const addr = parseServerAddress(raw);
  if (!addr) return [];
  const modern = String(releaseTime || '') >= '2023-06-01';
  if (modern) return ['--quickPlayMultiplayer', addr.address];
  return ['--server', addr.host, '--port', String(addr.port)];
}

/**
 * 生成启动命令
 * @param {object} opts { versionId, gameDir, isolation, account, javaPath, maxMemory, extraJvmArgs, windowWidth/Height, fullscreen }
 */
function buildLaunch(opts) {
  const {
    versionId,
    gameDir,
    isolation = true,
    account = { name: 'Player', type: 'offline' },
    javaPath,
    maxMemory,
    extraJvmArgs = [],
    extraGameArgs = [],
    authlibJar = '',
    windowWidth,
    windowHeight,
    fullscreen = false,
    serverAddress = '',
  } = opts;

  const version = mergeVersionJson(versionId, gameDir);
  const vdir = versionDir(gameDir, versionId);
  const natives = path.join(vdir, 'natives');
  fs.mkdirSync(natives, { recursive: true });

  // 组装 classpath
  const cp = [];
  for (const lib of version.libraries || []) {
    if (!rulesAllow(lib)) continue;
    const art = libraryArtifact(lib);
    if (!art || !art.path) continue;
    const abs = path.join(gameDir, 'libraries', art.path);
    if (fs.existsSync(abs)) cp.push(abs);
  }
  // 客户端 jar：衍生版本（Fabric/Forge/整合包）没有独立 jar 时沿 inheritsFrom 链回溯
  const clientJar = resolveClientJar(versionId, gameDir);
  if (clientJar) cp.push(clientJar);

  const runDir = versionGameDir(gameDir, versionId, isolation);
  fs.mkdirSync(runDir, { recursive: true });

  const assetIndexId = version.assetIndex ? version.assetIndex.id : version.assets || 'legacy';
  const playerName = account.name || 'Player';
  const playerUuid = account.uuid || offlineUuid(playerName);
  const accessToken = account.accessToken || '0';
  const vars = {
    auth_player_name: playerName,
    version_name: versionId,
    game_directory: runDir,
    assets_root: path.join(gameDir, 'assets'),
    game_assets: path.join(gameDir, 'assets', 'virtual', assetIndexId),
    assets_index_name: assetIndexId,
    auth_uuid: playerUuid,
    auth_access_token: accessToken,
    // 官方格式为 token:<accessToken>:<uuid>；旧版 --session 与部分认证组件会校验第三段 UUID
    auth_session: `token:${accessToken}:${playerUuid}`,
    user_type: account.type === 'msa' ? 'msa' : account.type === 'authlib' ? 'mojang' : 'legacy',
    version_type: version.type || 'release',
    user_properties: account.properties ? JSON.stringify(account.properties) : '{}',
    natives_directory: natives,
    launcher_name: 'StartPro Launcher',
    launcher_version: LAUNCHER_VERSION,
    classpath: cp.join(path.delimiter),
    classpath_separator: path.delimiter,
    library_directory: path.join(gameDir, 'libraries'),
    resolution_width: String(windowWidth || 854),
    resolution_height: String(windowHeight || 480),
    clientid: '',
    auth_xuid: account.xuid || '',
  };

  const features = { is_demo_user: false, has_custom_resolution: true, has_quick_plays_support: false };
  const jvmArgs = [];
  jvmArgs.push(`-Djava.library.path=${natives}`);
  jvmArgs.push(`-Dminecraft.launcher.brand=${opts.launcherBrand || 'StartPro'}`);
  jvmArgs.push(`-Dminecraft.launcher.version=${LAUNCHER_VERSION}`);
  if (opts.gameTitle) jvmArgs.push(`-Dminecraft.window.title=${opts.gameTitle}`);
  jvmArgs.push('-Dfile.encoding=UTF-8');
  if (version.arguments) {
    const cleaned = collectArgs(version.arguments.jvm || [], features, vars).filter(
      (a) => !a.startsWith('-cp') && !a.startsWith('-classpath') && a !== vars.classpath
    );
    // -cp / -classpath 由我们统一追加，跳过其后的 classpath 值
    for (const a of cleaned) if (a !== vars.classpath && a !== '-cp') jvmArgs.push(a);
  }
  const mem = Math.max(512, Number(maxMemory) || defaultMemory());
  jvmArgs.push(`-Xmn${Math.max(256, Math.floor(mem / 8))}M`, `-Xmx${mem}M`);
  if (opts.optimizeMem) {
    // PCL 的“优化内存”常用 G1 参数：低停顿、并行处理引用、控制新生代占比
    jvmArgs.push(
      '-XX:+UseG1GC',
      '-XX:+ParallelRefProcEnabled',
      '-XX:MaxGCPauseMillis=200',
      '-XX:+UnlockExperimentalVMOptions',
      '-XX:+DisableExplicitGC',
      '-XX:G1NewSizePercent=30',
      '-XX:G1MaxNewSizePercent=40',
      '-XX:G1HeapRegionSize=8M',
      '-XX:G1ReservePercent=20',
      '-XX:G1HeapWastePercent=5',
      '-XX:G1MixedGCCountTarget=4',
      '-XX:InitiatingHeapOccupancyPercent=15',
      '-XX:G1MixedGCLiveThresholdPercent=90',
      '-XX:G1RSetUpdatingPauseTimePercent=5',
      '-XX:SurvivorRatio=32',
      '-XX:+PerfDisableSharedMem',
      '-XX:MaxTenuringThreshold=1'
    );
  }
  // 外置登录必须把 authlib-injector 作为 javaagent 注入，且要带认证服务器地址
  if (account.type === 'authlib' && account.server) {
    if (!authlibJar) throw new Error('外置登录缺少 authlib-injector，请重新登录或检查网络');
    jvmArgs.push(`-javaagent:${authlibJar}=${account.server}`);
  }
  jvmArgs.push(...extraJvmArgs.filter(Boolean));
  jvmArgs.push('-cp', vars.classpath);

  const gameArgs = [];
  if (version.arguments && version.arguments.game) {
    gameArgs.push(...collectArgs(version.arguments.game, features, vars));
  } else if (version.minecraftArguments) {
    gameArgs.push(...version.minecraftArguments.split(/\s+/).filter(Boolean).map((a) => fillPlaceholders(a, vars)));
  }
  // 版本级自定义游戏参数（PCL 的「游戏参数」）：原样追加到游戏参数里
  if (Array.isArray(extraGameArgs)) gameArgs.push(...extraGameArgs.filter(Boolean));

  if (fullscreen) gameArgs.push('--fullscreen');
  // 窗口标题：Minecraft 会读取 -Dminecraft.launcher... 但不支持自定义标题，保留参数入口避免静默忽略
  if (serverAddress) gameArgs.push(...serverLaunchArgs(serverAddress, version.releaseTime));

  const java = javaPath || 'java';
  const cmd = [java, ...jvmArgs, version.mainClass, ...gameArgs];
  return {
    command: java,
    args: [...jvmArgs, version.mainClass, ...gameArgs],
    full: cmd.join(' '),
    cwd: runDir,
    mainClass: version.mainClass,
    requiresJava: version.javaVersion ? version.javaVersion.majorVersion : null,
    memory: mem,
    natives,
    classpath: cp,
  };
}

/** 探测 Java 可执行文件版本信息（成功结果按路径 + 修改时间缓存，重复启动不再起子进程） */
const probeCache = new Map();
const PROBE_TTL = 5 * 60 * 1000;

async function probeJava(javaPath) {
  if (!javaPath) return null;
  let sig = '';
  try {
    const st = await fsp.stat(javaPath);
    sig = `${st.mtimeMs}:${st.size}`;
  } catch {
    return null;
  }
  const hit = probeCache.get(javaPath);
  if (hit && hit.sig === sig && Date.now() - hit.at < PROBE_TTL) return { ...hit.info };
  const info = await probeJavaUncached(javaPath);
  if (info) {
    if (probeCache.size > 300) probeCache.clear();
    probeCache.set(javaPath, { sig, at: Date.now(), info });
  }
  return info;
}

function probeJavaUncached(javaPath) {
  return new Promise((resolve) => {
    execFile(javaPath, ['-version'], { timeout: 8000 }, (err, stdout, stderr) => {
      const text = `${stdout || ''}${stderr || ''}`;
      const m = text.match(/version "([^"]+)"/) || text.match(/(\d+\.\d+[^\s,]*) \(/);
      if (!m) return resolve(null);
      const version = m[1];
      const major = /^1\.(\d+)/.test(version) ? Number(version.split('.')[1]) : Number(version.split('.')[0]);
      resolve({ path: javaPath, version, major, output: text.trim().split('\n')[0] });
    });
  });
}

/** 自动寻找可用 Java：环境变量 → PATH → 注册表 → 常见 JDK 目录 → 常见启动器自带 Java */
function existsFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

function existsDir(p) {
  try {
    return fs.statSync(p).isDirectory();
  } catch {
    return false;
  }
}

function javaHomes(home) {
  const exe = osName() === 'windows' ? 'java.exe' : 'java';
  const raw = String(home || '').trim().replace(/^"|"$/g, '');
  if (!raw) return [];
  const out = [];
  // 直接给了 java.exe / bin 目录 / JDK 根目录 / macOS 的 Contents/Home 都兼容
  if (/^java(\.exe)?$/i.test(path.basename(raw))) out.push(raw);
  if (path.basename(raw).toLowerCase() === 'bin') out.push(path.join(raw, exe));
  out.push(path.join(raw, 'bin', exe));
  out.push(path.join(raw, 'jre', 'bin', exe));
  out.push(path.join(raw, 'Contents', 'Home', 'bin', exe));
  out.push(path.join(raw, 'Home', 'bin', exe));
  return out;
}

function looksLikeJavaDir(name) {
  return /java|jdk|jre|jvm|runtime|temurin|adoptium|corretto|zulu|semeru|graal|openjdk|liberica|sapmachine|dragonwell/i.test(String(name || ''));
}

const JAVA_SKIP_DIRS = new Set([
  'bin', 'lib', 'conf', 'legal', 'include', 'modules', 'jmods', 'man', 'demo', 'sample',
  'cache', 'caches', 'logs', 'downloads', 'node_modules', 'resources', 'locales',
]);

/** 在指定根目录下按 JDK 目录结构扫描，限制深度和目录数量，避免扫全盘 */
async function existsDirAsync(p) {
  try {
    return (await fsp.stat(p)).isDirectory();
  } catch {
    return false;
  }
}

async function existsFileAsync(p) {
  try {
    return (await fsp.stat(p)).isFile();
  } catch {
    return false;
  }
}

async function mapLimit(items, limit, fn) {
  let idx = 0;
  const run = async () => {
    while (idx < items.length) await fn(items[idx++]);
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length || 1) }, run));
}

/** 异步扫描 JDK 目录：不再用 readdirSync/statSync 阻塞主进程事件循环 */
async function scanJavaRoot(root, maxDepth, source, found, stats) {
  if (!root || stats.dirs >= 2400) return;
  const dir = path.resolve(root);
  if (!(await existsDirAsync(dir))) return;
  stats.dirs += 1;
  for (const p of javaHomes(dir)) {
    if (!found.has(p) && (await existsFileAsync(p))) found.set(p, source);
  }
  if (maxDepth <= 0) return;
  let entries;
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return;
  }
  const children = [];
  for (const ent of entries) {
    if (!ent.isDirectory()) continue;
    const name = ent.name;
    if (JAVA_SKIP_DIRS.has(name.toLowerCase())) continue;
    children.push(path.join(dir, name));
  }
  await mapLimit(children, 6, (child) => scanJavaRoot(child, maxDepth - 1, source, found, stats));
}

function registryQuery(key) {
  return new Promise((resolve) => {
    if (osName() !== 'windows') return resolve('');
    execFile('reg.exe', ['query', key, '/s'], { timeout: 7000, windowsHide: true }, (err, stdout) => {
      resolve(err ? '' : String(stdout || ''));
    });
  });
}

/** 从 JavaSoft / Adoptium / Microsoft / Zulu 等注册表项里读 JavaHome / Path */
async function registryJavaHomes() {
  if (osName() !== 'windows') return [];
  const keys = [
    'HKLM\\SOFTWARE\\JavaSoft',
    'HKLM\\SOFTWARE\\WOW6432Node\\JavaSoft',
    'HKCU\\SOFTWARE\\JavaSoft',
    'HKLM\\SOFTWARE\\Eclipse Adoptium',
    'HKLM\\SOFTWARE\\WOW6432Node\\Eclipse Adoptium',
    'HKLM\\SOFTWARE\\Microsoft\\JDK',
    'HKLM\\SOFTWARE\\Azul Systems\\Zulu',
    'HKLM\\SOFTWARE\\Amazon Corretto',
    'HKLM\\SOFTWARE\\BellSoft',
    'HKLM\\SOFTWARE\\IBM\\Semeru',
  ];
  const outputs = await Promise.all(keys.map(registryQuery));
  const homes = [];
  const re = /\s(JavaHome|Path|InstallationPath|Installation Directory)\s+REG_[A-Z_]+\s+(.+)$/i;
  for (const text of outputs) {
    for (const line of text.split(/\r?\n/)) {
      const m = re.exec(line);
      if (!m) continue;
      const value = m[2].trim().replace(/^"|"$/g, '');
      if (value && !homes.includes(value)) homes.push(value);
    }
  }
  return homes;
}

function probeCandidates(candidates) {
  const results = [];
  const seen = new Set();
  const queue = candidates.slice(0, 90);
  const worker = async () => {
    while (queue.length) {
      const [p, source] = queue.shift();
      let real = p;
      try {
        real = fs.realpathSync(p);
      } catch {
        /* 保留原路径 */
      }
      if (seen.has(real)) continue;
      seen.add(real);
      const info = await probeJava(real);
      if (info) results.push({ ...info, source: source || '' });
    }
  };
  return Promise.all(Array.from({ length: Math.min(6, queue.length) }, worker)).then(() => results);
}

/* 检测结果缓存：启动游戏、打开设置、安装加载器都会问同一份 Java 列表，
   5 分钟内直接复用，避免每次都扫目录 + 逐个执行 java -version。 */
const JAVA_CACHE_TTL = 5 * 60 * 1000;
let javaCache = null;
let javaPending = null;
const cloneJava = (list) => list.map((j) => ({ ...j }));

function invalidateJavaCache() {
  javaCache = null;
  javaPending = null;
  probeCache.clear();
}

async function detectJavaList(extraPaths = []) {
  const key = JSON.stringify(Array.isArray(extraPaths) ? extraPaths.filter(Boolean).slice().sort() : []);
  if (javaCache && javaCache.key === key && Date.now() - javaCache.at < JAVA_CACHE_TTL) {
    return cloneJava(javaCache.list);
  }
  if (javaPending && javaPending.key === key) return cloneJava(await javaPending.promise);
  let promise;
  promise = detectJavaListUncached(extraPaths)
    .then((list) => {
      javaCache = { key, at: Date.now(), list };
      return list;
    })
    .finally(() => {
      if (javaPending && javaPending.promise === promise) javaPending = null;
    });
  javaPending = { key, promise };
  return cloneJava(await promise);
}

async function detectJavaListUncached(extraPaths = []) {
  const found = new Map();
  const stats = { dirs: 0 };
  const exe = osName() === 'windows' ? 'java.exe' : 'java';

  // 设置里手动指定的路径优先
  for (const p of extraPaths) {
    if (!p) continue;
    for (const q of javaHomes(p)) if (existsFile(q)) found.set(q, '设置中指定');
    if (existsFile(p)) found.set(p, '设置中指定');
  }

  // JAVA_HOME / JDK_HOME / JRE_HOME
  for (const key of ['JAVA_HOME', 'JDK_HOME', 'JRE_HOME', 'GRAALVM_HOME']) {
    const home = process.env[key];
    if (!home) continue;
    for (const q of javaHomes(home)) if (existsFile(q)) found.set(q, key);
  }

  // PATH 里的 java（以及常见的 bin 目录）
  for (const dir of String(process.env.PATH || '').split(path.delimiter)) {
    if (!dir) continue;
    const p = path.join(dir, exe);
    if (existsFile(p)) found.set(p, 'PATH');
  }

  const home = os.homedir();
  const win = osName() === 'windows';
  const mac = process.platform === 'darwin';
  const roots = [];
  const addRoot = (p, source, depth = 2) => {
    if (p && existsDir(p)) roots.push([p, source, depth]);
  };

  if (win) {
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const local = process.env.LOCALAPPDATA || path.join(home, 'AppData', 'Local');
    const appData = process.env.APPDATA || path.join(home, 'AppData', 'Roaming');
    for (const base of [pf, pf86]) {
      for (const vendor of ['Java', 'Eclipse Adoptium', 'Eclipse Foundation', 'Microsoft', 'Zulu', 'BellSoft', 'Amazon Corretto', 'Semeru', 'IBM\\Semeru', 'GraalVM', 'OpenJDK', 'RedHat', 'SapMachine']) {
        addRoot(path.join(base, vendor), 'Program Files', 2);
      }
    }
    addRoot(path.join(local, 'Programs', 'Eclipse Adoptium'), '用户安装', 2);
    addRoot(path.join(local, 'Programs', 'Microsoft'), '用户安装', 2);
    addRoot(path.join(local, 'Programs', 'Zulu'), '用户安装', 2);
    addRoot(path.join(home, '.jdks'), '用户 JDK', 1);
    addRoot(path.join(home, '.gradle', 'jdks'), 'Gradle 下载', 1);
    addRoot(path.join(appData, 'StartPro Launcher', 'runtime'), '启动器自带', 2);
    addRoot(path.join(local, 'Programs', 'StartPro Launcher', 'runtime'), '启动器自带', 2);
    addRoot(path.join(appData, '.minecraft', 'runtime'), '官方启动器', 2);
    addRoot(path.join(local, 'minecraft', 'runtime'), '官方启动器', 2);
    addRoot(path.join(appData, 'PCL', 'Java'), 'PCL 自带', 2);
    addRoot(path.join(appData, 'PCL2', 'Java'), 'PCL 自带', 2);
    addRoot(path.join(appData, 'HMCL', 'java'), 'HMCL 自带', 2);
    addRoot(path.join(appData, 'PrismLauncher', 'java'), 'Prism 自带', 2);
    addRoot(path.join(appData, 'MultiMC', 'java'), 'MultiMC 自带', 2);
    addRoot(path.join(appData, 'ATLauncher', 'runtime'), 'ATLauncher 自带', 2);
    addRoot(path.join(appData, 'gdlauncher', 'runtime'), 'GDLauncher 自带', 2);
    addRoot(path.join(home, '.lunarclient', 'jre'), 'Lunar 自带', 2);
    // 微软商店版官方启动器的 runtime
    const packages = path.join(local, 'Packages');
    if (existsDir(packages)) {
      try {
        for (const name of fs.readdirSync(packages)) {
          if (/Microsoft\.4297127D64EC6/i.test(name)) {
            addRoot(path.join(packages, name, 'LocalCache', 'Local', 'runtime'), '官方商店版', 2);
          }
        }
      } catch {
        /* ignore */
      }
    }
  } else if (mac) {
    for (const p of [
      '/Library/Java/JavaVirtualMachines',
      '/System/Library/Java/JavaVirtualMachines',
      path.join(home, 'Library/Java/JavaVirtualMachines'),
      '/Library/Internet Plug-Ins/JavaAppletPlugin.plugin/Contents/Home',
    ]) addRoot(p, '系统 Java', 2);
    for (const base of ['/opt/homebrew/opt', '/usr/local/opt']) {
      if (!existsDir(base)) continue;
      try {
        for (const name of fs.readdirSync(base)) {
          if (looksLikeJavaDir(name)) addRoot(path.join(base, name), 'Homebrew', 1);
        }
      } catch {
        /* ignore */
      }
    }
    addRoot('/Applications', '应用程序', 1); // 只扫一层，避免扫整个应用目录
    addRoot(path.join(home, '.sdkman/candidates/java'), 'SDKMAN', 1);
    addRoot(path.join(home, '.jdks'), '用户 JDK', 1);
    addRoot(path.join(home, 'Library/Application Support/PrismLauncher/java'), 'Prism 自带', 2);
    addRoot(path.join(home, 'Library/Application Support/ModrinthApp'), 'Modrinth 自带', 2);
  } else {
    for (const p of [
      '/usr/lib/jvm',
      '/usr/java',
      '/usr/local/lib/jvm',
      '/usr/local/java',
      '/opt/java',
      '/opt/jdk',
      '/opt/openjdk',
      path.join(home, '.jdks'),
      path.join(home, '.sdkman/candidates/java'),
      path.join(home, '.gradle/jdks'),
      path.join(home, '.local/share/PrismLauncher/java'),
      path.join(home, '.local/share/multimc/java'),
      path.join(home, '.local/share/ATLauncher/runtime'),
    ]) addRoot(p, '系统 / 启动器 Java', 2);
    // 一些 Snap 包会把 JDK 放在应用自己的 runtime 下，只扫一层
    addRoot('/snap', 'Snap', 1);
  }

  await mapLimit(roots, 4, ([root, source, depth]) => scanJavaRoot(root, depth, source, found, stats));

  // PATH 里可能还有 java 的软链（Windows 上是 where.exe 返回的多个位置）
  if (win) {
    await new Promise((resolve) => {
      execFile('where.exe', ['java'], { timeout: 4000, windowsHide: true }, (err, stdout) => {
        if (!err && stdout) {
          for (const line of stdout.split(/\r?\n/)) {
            const p = line.trim();
            if (p && existsFile(p)) found.set(p, 'PATH');
          }
        }
        resolve();
      });
    });
  }

  // 注册表可能指向非标准安装目录
  for (const homePath of await registryJavaHomes()) {
    for (const p of javaHomes(homePath)) if (existsFile(p)) found.set(p, '注册表');
  }

  // 兜底：JDK 根目录本身（有些安装器会在 bin 里放 java.exe）
  for (const [p, source] of found) {
    if (!existsFile(p)) found.delete(p);
  }
  if (!found.size) {
    // 没有任何显式路径时，至少尝试 PATH 里的命令名，交给 probeJava 判定
    const p = exe;
    found.set(p, 'PATH');
  }

  const results = await probeCandidates([...found.entries()]);
  return results.sort((a, b) => b.major - a.major || String(b.version).localeCompare(String(a.version), undefined, { numeric: true }));
}

const NATIVES_MARKER = '.spl-natives.json';
const NATIVE_FILE_RE = /\.(dll|so|dylib|jnilib)$/i;

/**
 * 启动前准备老版本 natives：有些版本是从别的启动器迁移/复制而来，或 natives 目录被清理，
 * 依赖库 jar 都在但缺少解压后的本地库，直接启动会报 UnsatisfiedLinkError。
 * 仅在 natives 缺失/来源 jar 变化时解压，并用标记文件避免每次启动重复写盘。
 */
function prepareNatives(versionId, gameDir) {
  const version = mergeVersionJson(versionId, gameDir);
  const vdir = versionDir(gameDir, versionId);
  const natives = path.join(vdir, 'natives');
  fs.mkdirSync(natives, { recursive: true });
  const jars = [];
  const seen = new Set();
  for (const lib of version.libraries || []) {
    if (!rulesAllow(lib)) continue;
    const art = nativeArtifact(lib);
    if (!art || !art.path) continue;
    const abs = path.join(gameDir, 'libraries', art.path);
    if (seen.has(abs)) continue;
    seen.add(abs);
    let st;
    try { st = fs.statSync(abs); } catch { continue; }
    if (!st.isFile() || st.size <= 0) continue;
    jars.push({ abs, rel: art.path, size: st.size, mtime: Math.round(st.mtimeMs) });
  }
  if (!jars.length) return { ok: true, prepared: false, extracted: false, cached: false, files: 0, jars: 0 };
  const sig = crypto
    .createHash('sha1')
    .update(jars.map((j) => `${j.rel}:${j.size}:${j.mtime}`).join('|'))
    .digest('hex');
  const markerFile = path.join(natives, NATIVES_MARKER);
  try {
    const marker = JSON.parse(fs.readFileSync(markerFile, 'utf8'));
    if (marker && marker.v === 1 && marker.sig === sig && Array.isArray(marker.files) && marker.files.length) {
      const allThere = marker.files.every((f) => {
        const name = typeof f === 'string' ? f : f && f.name;
        if (!name || /[\\/]/.test(name)) return false;
        try {
          const st = fs.statSync(path.join(natives, name));
          return st.isFile() && st.size > 0 && (!f || typeof f === 'string' || !f.size || st.size === f.size);
        } catch {
          return false;
        }
      });
      if (allThere) {
        return { ok: true, prepared: true, extracted: false, cached: true, files: marker.files.length, jars: jars.length };
      }
    }
  } catch {}
  const tmp = fs.mkdtempSync(path.join(vdir, '.natives-'));
  try {
    for (const jar of jars) extractNatives(jar.abs, tmp);
    const files = fs
      .readdirSync(tmp, { withFileTypes: true })
      .filter((e) => e.isFile() && NATIVE_FILE_RE.test(e.name))
      .map((e) => ({ name: e.name, size: fs.statSync(path.join(tmp, e.name)).size }))
      .filter((f) => f.size > 0);
    if (!files.length) {
      return { ok: false, prepared: false, extracted: false, cached: false, files: 0, jars: jars.length, error: '未能从 natives 压缩包解压出本地库' };
    }
    // 只有新目录解压成功后才清理旧本地库，避免解压失败反而破坏原本可用的 natives
    for (const name of fs.readdirSync(natives)) {
      if (!NATIVE_FILE_RE.test(name)) continue;
      try { fs.unlinkSync(path.join(natives, name)); } catch {}
    }
    for (const f of files) fs.copyFileSync(path.join(tmp, f.name), path.join(natives, f.name));
    const markerTmp = `${markerFile}.${process.pid}.tmp`;
    fs.writeFileSync(
      markerTmp,
      JSON.stringify({
        v: 1,
        sig,
        jars: jars.map((j) => ({ path: j.rel, size: j.size, mtime: j.mtime })),
        files,
      }, null, 2),
      'utf8'
    );
    fs.renameSync(markerTmp, markerFile);
    return { ok: true, prepared: true, extracted: true, cached: false, files: files.length, jars: jars.length };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** 启动游戏，返回 { proc, logFile, done(promise) } */
function launchGame(opts, hooks = {}) {
  let nativesNote = '';
  try {
    const prep = prepareNatives(opts.versionId, opts.gameDir);
    if (prep.extracted) nativesNote = `[StartPro] 已准备 ${prep.files} 个本地库（natives）`;
    else if (!prep.ok) nativesNote = `[StartPro] 本地库（natives）准备失败：${prep.error || '未知原因'}`;
  } catch (e) {
    nativesNote = `[StartPro] 本地库（natives）准备失败：${(e && e.message) || e}`;
  }
  const built = buildLaunch(opts);
  const logsDir = path.join(versionDir(opts.gameDir, opts.versionId), 'logs');
  fs.mkdirSync(logsDir, { recursive: true });
  const logFile = path.join(logsDir, `pcl2-${new Date().toISOString().replace(/[:.]/g, '-')}.log`);
  const logStream = fs.createWriteStream(logFile, { flags: 'a' });

  const proc = spawn(built.command, built.args, {
    cwd: built.cwd,
    stdio: ['ignore', 'pipe', 'pipe'],
    detached: false,
  });

  const onLine = (line) => {
    logStream.write(line + '\n');
    if (hooks.onLog) hooks.onLog(line);
  };
  // 按完整行解码输出：UTF-8 多字节字符和一行日志可能被拆到多个 data 块里，
  // 用 StringDecoder + 行缓冲拼接后再生效，避免中文乱码、日志行被截断或丢失末尾无换行的内容。
  if (nativesNote) onLine(nativesNote);
  const attachLineReader = (stream) => {
    const decoder = new StringDecoder('utf8');
    let pending = '';
    stream.on('data', (chunk) => {
      pending += decoder.write(chunk);
      const lines = pending.split(/\r?\n/);
      pending = lines.pop() || '';
      for (const line of lines) if (line) onLine(line);
    });
    return () => {
      pending += decoder.end();
      if (pending) {
        onLine(pending);
        pending = '';
      }
    };
  };
  const flushStdout = attachLineReader(proc.stdout);
  const flushStderr = attachLineReader(proc.stderr);
  let exited = false;
  const finish = (code, err) => {
    if (exited) return;
    exited = true;
    flushStdout();
    flushStderr();
    if (err) onLine(`[StartPro] 启动失败：${err.message}`);
    else onLine(`[StartPro] 游戏进程退出，代码 ${code}`);
    logStream.end();
    if (hooks.onExit) hooks.onExit(code, err);
  };
  proc.on('close', (code) => finish(code));
  proc.on('error', (e) => finish(-1, e));

  return { proc, logFile, built };
}

/** 沿 inheritsFrom 链寻找真实存在的客户端 jar */
function resolveClientJar(versionId, gameDir) {
  const info = inspectClientJar(versionId, gameDir);
  return info.existingPath || null;
}

/**
 * 启动前关键文件检查：客户端 jar 与当前系统需要的依赖库是否存在。
 * 只做快速存在性校验，不计算哈希，几十毫秒内完成。
 */
function checkLaunchFiles(versionId, gameDir) {
  let version;
  try {
    version = mergeVersionJson(versionId, gameDir);
  } catch (e) {
    return { ok: false, error: `版本 JSON 无法读取：${(e && e.message) || e}`, missingClient: true, missingLibraries: [], totalLibraries: 0 };
  }
  const missing = [];
  let total = 0;
  const seen = new Set();
  for (const lib of version.libraries || []) {
    if (!rulesAllow(lib)) continue;
    const art = libraryArtifact(lib);
    if (!art || !art.path) continue;
    const abs = path.join(gameDir, 'libraries', art.path);
    if (seen.has(abs)) continue;
    seen.add(abs);
    total++;
    if (!fs.existsSync(abs)) missing.push(art.path);
  }
  for (const lib of version.libraries || []) {
    if (!rulesAllow(lib)) continue;
    const nativeArt = nativeArtifact(lib);
    if (!nativeArt || !nativeArt.path) continue;
    const abs = path.join(gameDir, 'libraries', nativeArt.path);
    if (seen.has(abs)) continue;
    seen.add(abs);
    total++;
    if (!fs.existsSync(abs)) missing.push(nativeArt.path);
  }
  const clientJar = resolveClientJar(versionId, gameDir);
  let clientJarOk = false;
  if (clientJar) {
    try {
      const st = fs.statSync(clientJar);
      clientJarOk = st.isFile() && st.size > 0;
    } catch {
      clientJarOk = false;
    }
  }
  const missingClient = !clientJarOk;
  return {
    ok: !missingClient && missing.length === 0,
    versionId,
    missingClient,
    missingLibraries: missing,
    totalLibraries: total,
  };
}

module.exports = { buildLaunch, launchGame, prepareNatives, detectJavaList, invalidateJavaCache, probeJava, offlineUuid, defaultMemory, resolveClientJar, checkLaunchFiles, javaFits, parseServerAddress, serverLaunchArgs, splitArgLine };

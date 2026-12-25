'use strict';
/**
 * 配置与路径管理
 * - 在 Electron 中：数据目录 = <userData>
 * - 在纯 Node（自检脚本）中：数据目录 = ~/.pcl2
 *
 * 配置写入采用「临时文件 + fsync + 原子替换」，并在每次保存时保留上一份有效配置作为
 * config.json.bak；主配置损坏（断电/磁盘异常/手工编辑出错）时自动从备份恢复并保留损坏文件，
 * 不再静默落回默认配置导致账号与设置全部丢失。
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const { parseServerAddress } = require('./server-address');

const DEFAULTS = {
  // 启动器设置（对应 PCL2 「设置」页）
  gameDir: path.join(os.homedir(), '.minecraft'),
  gameFolders: [], // 版本选择页左侧的 .minecraft 文件夹列表（第一项通常为 gameDir）
  starredVersions: [], // 版本选择页收藏的版本 ID（对应 PCL2 的“收藏夹”卡片）
  javaPath: '',
  autoInstallJava: true, // 启动时缺少所需 Java 可自动下载
  optimizeMem: true, // 全局默认启用 G1GC 内存优化参数（版本设置可单独覆盖）
  jvmArgs: '', // 全局附加 JVM 参数（版本设置里填写后优先使用版本自己的）
  gameArgs: '', // 全局附加游戏参数
  gameTitle: '',
  customInfo: 'StartPro',
  launcherVisibility: 'keep',
  processPriority: 'normal',
  lanEnabled: true, // 局域网房间自动发现开关（联机页「开始扫描」）
  lanPort: 4445, // 默认监听 4445/4446；改为其他端口后只监听自定义端口
  windowMode: 'default',
  skinModel: 'random',
  versionSettings: {},
  maxMemory: 0, // 0 = 自动（物理内存的 1/4，上限 8192）
  launcherWidth: 1024,
  launcherHeight: 640,
  gameWidth: 854,
  gameHeight: 480,
  fullscreen: false,
  versionIsolation: true, // 版本隔离
  version: '', // 当前选择的版本
  account: '', // 当前账号 UUID
  mirror: 'bmclapi', // official | bmclapi（国内默认走 BMCLAPI）
  language: 'zh_cn',
  themeColor: '#1e6fd9',
  colorBackground: false,
  backgroundImage: '',
  backgroundCleared: false, // 用户主动清除过背景，禁止再从背景目录自动回退加载
  backgroundMusic: '',
  playMusic: false,
  windowOpacity: 100,
  titleBar: 'default',
  showPclIcon: true,
  skinFile: '',
  launcherIcon: '', // 自定义启动器图标文件路径（本机路径，不进入配置备份）
  autoSelectVersion: true,
  closeLauncherAfterGameStart: false,
  logLevel: 'info',
  msClientId: '',
  curseForgeApiKey: '',
  updateManifestUrl: 'https://acmagnus.github.io/StartPro-Launcher/update.json', // 启动器更新清单 JSON 地址
  autoCheckUpdates: true, // 启动时自动检查启动器更新
  aiEnabled: true, // 配置了接口与模型后启用在线 AI
  aiProvider: 'custom', // custom / deepseek / openai / ollama
  aiBaseUrl: '',
  aiApiKey: '',
  aiModel: '',
  aiTemperature: 0.35,
};

const GAME_WINDOW_SIZE_MAX = 16384;
const GAME_MEMORY_MIN = 512;
// 界面控件与启动逻辑实际支持的枚举取值；配置加载/保存与备份导入共用同一套白名单
const ENUM_SETTINGS = {
  mirror: ['official', 'bmclapi'],
  windowMode: ['default', 'custom'],
  skinModel: ['random', 'steve', 'alex', 'msa', 'custom'],
  titleBar: ['none', 'default', 'text', 'image'],
  launcherVisibility: ['keep', 'minimize', 'close'],
  processPriority: ['low', 'normal', 'high'],
  aiProvider: ['custom', 'deepseek', 'openai', 'ollama'],
};
const VERSION_ENUM_SETTINGS = {
  isolation: ['on', 'off'],
  memoryMode: ['', 'global', 'auto', 'custom'],
  windowMode: ['', 'default', 'custom'],
  optimizeMem: ['', 'on', 'off'],
  loginMode: ['', 'online', 'offline'],
  fullscreen: ['', 'on', 'off'],
  autoBackupSaves: ['', 'on', 'off'],
};
const THEME_COLOR_RE = /^#[0-9a-f]{6}$/i;
const DEFAULT_THEME_COLOR = DEFAULTS.themeColor;
const GAME_MEMORY_MAX = 1048576; // 1 TB，防止导入/旧配置残留负数或天文数字导致启动 JVM 参数异常
const WINDOW_OPACITY_MIN = 50;
const WINDOW_OPACITY_MAX = 100;

/** 游戏窗口宽高只接受正数的有限整数并限制在 1–16384；空值/负数/非法值回退默认。 */
function normalizeGameDimension(value, fallback) {
  if (typeof value !== 'number' && typeof value !== 'string') return fallback;
  if (typeof value === 'string' && !value.trim()) return fallback;
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.max(1, Math.min(GAME_WINDOW_SIZE_MAX, n));
}

/** 内存上限（MB）：0 表示自动；非零值规范为 512–1048576 的整数，负数/空白/非法值回退 fallback（默认 0=自动）。 */
function normalizeMemoryLimit(value, fallback = 0) {
  if (typeof value !== 'number' && typeof value !== 'string') return fallback;
  if (typeof value === 'string' && !value.trim()) return fallback;
  const n = Math.round(Number(value));
  if (!Number.isFinite(n)) return fallback;
  if (n <= 0) return 0;
  return Math.max(GAME_MEMORY_MIN, Math.min(GAME_MEMORY_MAX, n));
}

/** 窗口不透明度（%）：只接受正数有限数字或数字字符串，四舍五入并限制在 50–100；空白/非正数/非法值回退 fallback（默认 100）。 */
function normalizeWindowOpacity(value, fallback = 100) {
  if (typeof value !== 'number' && typeof value !== 'string') return fallback;
  if (typeof value === 'string' && !value.trim()) return fallback;
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.max(WINDOW_OPACITY_MIN, Math.min(WINDOW_OPACITY_MAX, n));
}

/** 主题色：#RRGGBB（大小写均可），去除首尾空白后统一为小写；空值/非法值回退默认主题蓝。 */
function normalizeThemeColor(value, fallback = DEFAULT_THEME_COLOR) {
  const text = typeof value === 'string' ? value.trim() : '';
  return THEME_COLOR_RE.test(text) ? text.toLowerCase() : fallback;
}

/** 全局枚举与主题色：旧配置/手工编辑/外部 IPC 留下的非法值在加载与保存时统一回退默认值。 */
function normalizeGlobalSettings(data) {
  for (const [key, allowed] of Object.entries(ENUM_SETTINGS)) {
    if (!allowed.includes(data[key])) data[key] = DEFAULTS[key];
  }
  data.themeColor = normalizeThemeColor(data.themeColor);
  return data;
}

/** 版本级设置：数值与枚举共用白名单校验；非法项只剔除该字段，非对象条目整条忽略。 */
function normalizeVersionSettingsMap(map) {
  if (!isPlainConfigObject(map)) return {};
  const out = {};
  for (const id of Object.keys(map)) {
    const cfg = map[id];
    if (!isPlainConfigObject(cfg)) continue;
    const copy = { ...cfg };
    for (const [key, allowed] of Object.entries(VERSION_ENUM_SETTINGS)) {
      if (!Object.prototype.hasOwnProperty.call(copy, key)) continue;
      if (typeof copy[key] !== 'string' || !allowed.includes(copy[key])) delete copy[key];
    }
    if (Object.prototype.hasOwnProperty.call(copy, 'serverAddress')) {
      if (typeof copy.serverAddress !== 'string') {
        delete copy.serverAddress;
      } else {
        const raw = copy.serverAddress.trim();
        if (!raw) {
          delete copy.serverAddress;
        } else {
          try {
            parseServerAddress(raw);
            copy.serverAddress = raw;
          } catch {
            delete copy.serverAddress;
          }
        }
      }
    }
    if (Object.prototype.hasOwnProperty.call(copy, 'windowWidth')) {
      copy.windowWidth = normalizeGameDimension(copy.windowWidth, DEFAULTS.gameWidth);
    }
    if (Object.prototype.hasOwnProperty.call(copy, 'windowHeight')) {
      copy.windowHeight = normalizeGameDimension(copy.windowHeight, DEFAULTS.gameHeight);
    }
    if (Object.prototype.hasOwnProperty.call(copy, 'maxMemory')) {
      copy.maxMemory = normalizeMemoryLimit(copy.maxMemory, 0);
      // 自定义模式却没有有效内存（0/负数/非法旧值）时回到自动，避免界面显示“自定义”却按全局内存启动
      if (copy.memoryMode === 'custom' && !(copy.maxMemory > 0)) copy.memoryMode = 'auto';
    }
    if (Object.keys(copy).length) out[id] = copy;
  }
  return out;
}

const MIRROR_HOSTS = {
  official: {
    versionManifest: 'https://launchermeta.mojang.com/mc/game/version_manifest_v2.json',
    assetBase: 'https://resources.download.minecraft.net',
  },
  bmclapi: {
    versionManifest: 'https://bmclapi2.bangbang93.com/mc/game/version_manifest_v2.json',
    assetBase: 'https://bmclapi2.bangbang93.com/assets',
  },
};

function freshDefaults() {
  // 深拷贝默认值：数组/对象不能与 DEFAULTS 共用引用，否则配置修改会污染后续新建的 Config 实例
  return JSON.parse(JSON.stringify(DEFAULTS));
}

function isPlainConfigObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** 递归清洗配置值：剔除原型污染键与非有限数字，避免 JSON/外部 IPC 数据污染内存对象 */
function sanitizeConfigValue(v, depth = 0) {
  if (depth > 20) return undefined;
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (Array.isArray(v)) {
    return v.map((x) => sanitizeConfigValue(x, depth + 1)).filter((x) => x !== undefined);
  }
  if (isPlainConfigObject(v)) {
    const out = {};
    for (const k of Object.keys(v)) {
      if (DANGEROUS_KEYS.has(k)) continue;
      const sv = sanitizeConfigValue(v[k], depth + 1);
      if (sv !== undefined) out[k] = sv;
    }
    return out;
  }
  return undefined;
}

class Config {
  constructor(rootDir) {
    this.root = rootDir || process.env.PCL2_ROOT || path.join(os.homedir(), '.pcl2');
    this.file = path.join(this.root, 'config.json');
    this.backupFile = this.file + '.bak';
    this.corruptFile = this.file + '.corrupt';
    this.isNew = !fs.existsSync(this.file) && !fs.existsSync(this.backupFile);
    this.data = this.normalize({});
    this.loadedFromBackup = false; // 主配置损坏但已从 .bak 恢复
    this.loadError = ''; // 主配置读取/解析失败且没有可恢复备份时的说明
    this.lastGoodRaw = '';
    this.lastSaveError = '';
    this.lastBackupError = '';
    this.tmpSeq = 0;
    this.load();
  }

  normalize(parsed) {
    const clean = sanitizeConfigValue(parsed);
    const out = { ...freshDefaults(), ...(isPlainConfigObject(clean) ? clean : {}) };
    if (['PCL2', 'Pro Start', 'PS', 'PCL2 启动器'].includes(out.customInfo)) out.customInfo = 'StartPro';
    if (!Array.isArray(out.accounts)) out.accounts = [];
    if (!Array.isArray(out.versionList)) out.versionList = [];
    if (!Array.isArray(out.gameFolders)) out.gameFolders = [];
    if (!Array.isArray(out.starredVersions)) out.starredVersions = [];
    out.backgroundCleared = out.backgroundCleared === true;
    if (!isPlainConfigObject(out.versionSettings)) out.versionSettings = {};
    out.versionSettings = normalizeVersionSettingsMap(out.versionSettings);
    out.gameWidth = normalizeGameDimension(out.gameWidth, DEFAULTS.gameWidth);
    out.gameHeight = normalizeGameDimension(out.gameHeight, DEFAULTS.gameHeight);
    out.maxMemory = normalizeMemoryLimit(out.maxMemory, DEFAULTS.maxMemory);
    out.windowOpacity = normalizeWindowOpacity(out.windowOpacity, DEFAULTS.windowOpacity);
    normalizeGlobalSettings(out);
    const validDir = (v) => typeof v === 'string' && !!v.trim() && !v.includes('\0');
    // 修复历史版本可能写入的空/非法 gameDir（清空设置页输入框遗留）：优先沿用文件夹列表中的首个有效目录，
    // 否则回退默认 .minecraft，避免启动后版本列表为空、存档与下载落到相对路径。
    if (!validDir(out.gameDir)) {
      const firstValid = out.gameFolders.find(validDir);
      out.gameDir = firstValid ? firstValid.trim() : DEFAULTS.gameDir;
    } else {
      out.gameDir = out.gameDir.trim();
    }
    out.gameFolders = [...new Set(out.gameFolders.filter(validDir).map((v) => v.trim()))];
    if (!out.gameFolders.includes(out.gameDir)) {
      out.gameFolders.unshift(out.gameDir);
    }
    return out;
  }

  writeAtomic(file, body) {
    const tmp = `${file}.${process.pid}.${++this.tmpSeq}.tmp`;
    let fd = null;
    try {
      fd = fs.openSync(tmp, 'w', 0o600);
      fs.writeFileSync(fd, body, 'utf8');
      fs.fsyncSync(fd);
      fs.closeSync(fd);
      fd = null;
      fs.renameSync(tmp, file);
      // 尽量把目录项也落盘；Windows 不支持打开目录 fsync，失败忽略
      try {
        const dfd = fs.openSync(path.dirname(file), 'r');
        try { fs.fsyncSync(dfd); } catch {}
        fs.closeSync(dfd);
      } catch {}
    } catch (e) {
      if (fd !== null) {
        try { fs.closeSync(fd); } catch {}
      }
      try { fs.unlinkSync(tmp); } catch {}
      throw e;
    }
  }

  preserveCorrupt(raw) {
    try {
      fs.mkdirSync(this.root, { recursive: true });
      this.writeAtomic(this.corruptFile, raw);
      return true;
    } catch {
      return false;
    }
  }

  load() {
    let mainRaw = null;
    let mainReadErr = null;
    try {
      mainRaw = fs.readFileSync(this.file, 'utf8');
    } catch (e) {
      if (e.code !== 'ENOENT') mainReadErr = e;
    }
    if (mainRaw !== null) {
      try {
        const parsed = JSON.parse(mainRaw);
        if (!isPlainConfigObject(parsed)) throw new Error('配置根节点不是对象');
        this.data = this.normalize(parsed);
        this.lastGoodRaw = mainRaw;
        this.loadedFromBackup = false;
        this.loadError = '';
        return this.data;
      } catch (e) {
        this.loadError = `配置解析失败：${e.message || e}`;
        this.preserveCorrupt(mainRaw);
      }
    } else if (mainReadErr) {
      this.loadError = `配置读取失败：${mainReadErr.message || mainReadErr}`;
    }

    let backupRaw = null;
    try {
      backupRaw = fs.readFileSync(this.backupFile, 'utf8');
      const parsed = JSON.parse(backupRaw);
      if (!isPlainConfigObject(parsed)) throw new Error('备份配置根节点不是对象');
      this.data = this.normalize(parsed);
      this.loadedFromBackup = true;
      const restoredBody = JSON.stringify(this.data, null, 2) + '\n';
      this.lastGoodRaw = restoredBody;
      // 立即把清洗后的备份恢复回主配置，避免下次启动再次走恢复流程
      try {
        this.writeAtomic(this.file, restoredBody);
        this.loadError = '';
      } catch (e) {
        // 主配置暂时写不回去也不影响本次运行，保留提示；下次保存会再次尝试原子写入
        this.lastSaveError = String(e.message || e);
      }
      return this.data;
    } catch (e) {
      if (mainReadErr && !this.loadError) this.loadError = `配置读取失败：${mainReadErr.message || mainReadErr}`;
      // 主配置损坏且备份也损坏/不存在：使用默认配置，但保留 loadError 供界面提示
    }
    this.data = this.normalize({});
    return this.data;
  }

  save() {
    this.lastSaveError = '';
    this.lastBackupError = '';
    try {
      fs.mkdirSync(this.root, { recursive: true });
      const body = JSON.stringify(this.data, null, 2) + '\n';
      const previousGood = this.lastGoodRaw;
      this.writeAtomic(this.file, body);
      // 备份始终保存上一份有效配置；首次保存则同步写入当前配置，保证任何时候都有可恢复副本
      const backupBody = previousGood || body;
      try {
        this.writeAtomic(this.backupFile, backupBody);
      } catch (e) {
        this.lastBackupError = String(e.message || e);
      }
      this.lastGoodRaw = body;
      return true;
    } catch (e) {
      this.lastSaveError = String(e.message || e);
      return false;
    }
  }

  /** 启动时供界面展示的配置恢复/损坏提示；正常为空字符串 */
  recoveryNotice() {
    if (this.loadedFromBackup) {
      return '配置文件曾损坏，已自动从上次备份恢复（损坏文件另存为 config.json.corrupt）。';
    }
    if (this.loadError) {
      return `配置文件无法读取（${this.loadError}），本次已使用默认设置，原文件已另存为 config.json.corrupt。`;
    }
    return '';
  }

  get(key) {
    return key ? this.data[key] : this.data;
  }

  set(patch, options = {}) {
    const clean = sanitizeConfigValue(patch);
    if (isPlainConfigObject(clean)) {
      if (Object.prototype.hasOwnProperty.call(clean, 'gameWidth')) {
        clean.gameWidth = normalizeGameDimension(clean.gameWidth, DEFAULTS.gameWidth);
      }
      if (Object.prototype.hasOwnProperty.call(clean, 'gameHeight')) {
        clean.gameHeight = normalizeGameDimension(clean.gameHeight, DEFAULTS.gameHeight);
      }
      if (Object.prototype.hasOwnProperty.call(clean, 'maxMemory')) {
        clean.maxMemory = normalizeMemoryLimit(clean.maxMemory, DEFAULTS.maxMemory);
      }
      if (Object.prototype.hasOwnProperty.call(clean, 'windowOpacity')) {
        clean.windowOpacity = normalizeWindowOpacity(clean.windowOpacity, DEFAULTS.windowOpacity);
      }
      if (Object.prototype.hasOwnProperty.call(clean, 'versionSettings')) {
        clean.versionSettings = normalizeVersionSettingsMap(clean.versionSettings);
      }
      // 先保留上一份内存配置：磁盘写入失败时回滚，避免 IPC 返回未落盘的“假成功”状态
      const previous = JSON.parse(JSON.stringify(this.data));
      Object.assign(this.data, clean);
      normalizeGlobalSettings(this.data);
      // 保持「当前游戏目录一定在文件夹列表中」的不变量，避免切换目录后左侧列表缺少当前目录
      if (this.data.gameDir && Array.isArray(this.data.gameFolders) && !this.data.gameFolders.includes(this.data.gameDir)) {
        this.data.gameFolders.unshift(this.data.gameDir);
      }
      const saved = this.save();
      if (!saved) {
        this.data = previous;
        if (options && options.strict) {
          throw new Error(`保存配置失败：${this.lastSaveError || '未知错误'}`);
        }
      }
    }
    return this.data;
  }

  mirrorHosts(name) {
    return MIRROR_HOSTS[name] || MIRROR_HOSTS.official;
  }

  get gameDir() {
    return this.data.gameDir;
  }
}

module.exports = { Config, DEFAULTS, MIRROR_HOSTS, ENUM_SETTINGS, VERSION_ENUM_SETTINGS, THEME_COLOR_RE, normalizeThemeColor, sanitizeConfigValue, normalizeGameDimension, normalizeMemoryLimit, normalizeWindowOpacity, GAME_MEMORY_MIN, GAME_MEMORY_MAX, WINDOW_OPACITY_MIN, WINDOW_OPACITY_MAX };

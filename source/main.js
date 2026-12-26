'use strict';
/**
 * StartPro Launcher (SPL) —— Electron 主进程
 * 无边框窗口 + 全部业务 IPC
 */
const { app, BrowserWindow, ipcMain, shell, dialog, nativeImage, clipboard, screen } = require('electron');
const path = require('path');
const os = require('os');
const fs = require('fs');
const { execFile } = require('child_process');
const { resolveSystemExe } = require('./core/win');
const fsp = fs.promises;

app.setName('StartPro Launcher');

/* 首屏只加载启动必需的模块；其余按首次使用懒加载，减少主进程冷启动解析耗时。
   懒加载代理在第一次读取属性时才 require，模块内部仍可正常拿到自己的导出对象。 */
function lazyModule(id) {
  let mod = null;
  return new Proxy(
    {},
    {
      get(_, prop) {
        if (!mod) mod = require(id);
        const v = mod[prop];
        return typeof v === 'function' ? v.bind(mod) : v;
      },
    }
  );
}
let _AdmZip = null;
function getAdmZip() {
  if (!_AdmZip) _AdmZip = require('adm-zip');
  return _AdmZip;
}

const { Config, MIRROR_HOSTS, VERSION_ENUM_SETTINGS, normalizeGameDimension, normalizeMemoryLimit, normalizeWindowOpacity } = require('./core/config');
const { createLogger, normalizeLogLevel, redactText } = require('./core/logger');
const { normalizeFilter, filterLogLines, summarizeLines, normalizeLogFile, describeLogFile, buildLogReport } = require('./core/log-viewer');
const { normalizeDiagnosticsResult, buildDiagnosticsReport } = require('./core/diagnostics-report');
const { attachWindowState, restoreLauncherBounds } = require('./core/window-state');
const { LaunchGate } = require('./core/launch-session');
const net = require('./core/net');
const { fetchJson } = net;
const versionMod = require('./core/version');
const installMod = lazyModule('./core/install');
const launchMod = lazyModule('./core/launch');
const configBackup = lazyModule('./core/configbackup');
const cleanerMod = lazyModule('./core/cleaner');
const trashMod = lazyModule('./core/trash');
const java = lazyModule('./core/java');
const fabric = lazyModule('./core/fabric');
const forge = lazyModule('./core/forge');
const modrinth = lazyModule('./core/modrinth');
const starmoon = lazyModule('./core/starmoon');
const curseforge = lazyModule('./core/curseforge');
const optifine = lazyModule('./core/optifine');
const quilt = lazyModule('./core/quilt');
const updater = lazyModule('./core/updater');
const ai = lazyModule('./core/ai');
const packexport = lazyModule('./core/packexport');
const accounts = lazyModule('./core/accounts');
const authlib = lazyModule('./core/authlib');
const lanscan = lazyModule('./core/lanscan');
const diagnostics = lazyModule('./core/diagnostics');
const crash = lazyModule('./core/crash');
const content = lazyModule('./core/content');
const saves = lazyModule('./core/saves');
const screenshotsCore = lazyModule('./core/screenshots');
const serversMod = lazyModule('./core/servers');

let win = null;
let config = null;
let launcherLog = null;
let runningGame = null;
let runningVersionId = null;
// 用户主动点「结束游戏」后记录进程号，退出事件必须标记为 stopped，渲染层才不会把主动结束误判成崩溃
let stopRequestedPid = null;
const launchGate = new LaunchGate();
// 正在进行的版本删除临时目录名：版本列表清理残留时不能误删同一进程里正在提交的删除
const activeVersionDeletes = new Set();
const versionCleanupRuns = new Map();
// 已取消的微软设备码流程：内存中记录一段时间，避免关闭登录弹窗后才返回的轮询结果把账号写回配置
const cancelledMsaFlows = new Map();
const MSA_CANCEL_TTL = 30 * 60 * 1000;
function pruneCancelledMsaFlows() {
  const now = Date.now();
  for (const [code, at] of cancelledMsaFlows) {
    if (now - at > MSA_CANCEL_TTL) cancelledMsaFlows.delete(code);
  }
}
// 正在进行/已取消的外置登录请求：关闭添加账号弹窗后中止网络请求，并阻止晚到结果写回账号
const activeAuthlibRequests = new Map();
const cancelledAuthlibRequests = new Map();
const AUTHLIB_CANCEL_TTL = 30 * 60 * 1000;
function pruneCancelledAuthlibRequests() {
  const now = Date.now();
  for (const [id, at] of cancelledAuthlibRequests) {
    if (now - at > AUTHLIB_CANCEL_TTL) cancelledAuthlibRequests.delete(id);
  }
}
let lanScanner = null;
let taskSeq = 0;
let manifestCache = null;
let manifestMirror = null;
const APP_VERSION = require('./package.json').version;

function logEvent(level, scope, message, meta) {
  try {
    if (launcherLog && typeof launcherLog[level] === 'function') launcherLog[level](scope, message, meta);
  } catch {}
}
const logInfo = (scope, message, meta) => logEvent('info', scope, message, meta);
const logWarn = (scope, message, meta) => logEvent('warn', scope, message, meta);
const logDebug = (scope, message, meta) => logEvent('debug', scope, message, meta);

/** 清理上次异常退出留下的版本临时目录（.spl-deleting-* / .spl-copying-*），返回并记录结果；同一游戏目录并发调用复用同一次清理 */
function sweepStaleVersionDeletes(gameDir) {
  const key = path.resolve(String(gameDir || ''));
  let run = versionCleanupRuns.get(key);
  if (!run) {
    run = versionMod.cleanupStaleDeleteDirs(gameDir, { active: activeVersionDeletes })
      .then((r) => {
        if (r.removed.length || r.failed.length) {
          logEvent(r.failed.length ? 'warn' : 'info', 'version', '清理版本临时目录', {
            gameDir: key, removed: r.removed, failed: r.failed,
          });
        }
        return r;
      })
      .catch((err) => {
        logWarn('version', '清理版本临时目录失败', { gameDir: key, error: String((err && err.message) || err) });
        return { removed: [], failed: [] };
      })
      .finally(() => { versionCleanupRuns.delete(key); });
    versionCleanupRuns.set(key, run);
  }
  return run;
}

const EXTERNAL_PROTOCOLS = new Set(['http:', 'https:', 'mailto:']);
/** 校验交给系统打开的外部链接，阻止 file://、javascript: 等危险协议 */
function normalizeExternalUrl(url) {
  if (typeof url !== 'string' || !url.trim() || url.length > 4096 || /[\u0000-\u001f\u007f]/.test(url)) {
    throw new Error('链接地址无效');
  }
  let parsed;
  try {
    parsed = new URL(url.trim());
  } catch {
    throw new Error('链接地址无效');
  }
  if (!EXTERNAL_PROTOCOLS.has(parsed.protocol)) {
    throw new Error('只支持打开 http、https 或 mailto 链接');
  }
  return parsed.href;
}
/** 等待系统打开外部链接并返回统一结果，失败时给出可读原因而不是静默忽略 */
async function openExternalChecked(url) {
  const target = normalizeExternalUrl(url);
  try {
    await shell.openExternal(target);
  } catch (e) {
    const reason = String((e && e.message) || e || '').trim().slice(0, 200);
    throw new Error(`系统无法打开该链接${reason ? `：${reason}` : ''}`);
  }
  logInfo('external', '外部链接已交给系统打开', { protocol: new URL(target).protocol });
  return { ok: true, url: target };
}

// 两个启动器实例同时写 config.json 会互相覆盖，必须只允许一个
const gotSingleInstanceLock = app.requestSingleInstanceLock();
if (!gotSingleInstanceLock) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (!win) return;
    if (win.isMinimized()) win.restore();
    win.show();
    win.focus();
  });
}

function versionConf(id) {
  const map = config.get('versionSettings') || {};
  return (id && map[id]) || {};
}

/** 版本正在启动准备或已经运行中时，禁止删除/重命名/修复，避免与启动流程互相踩文件 */
function isVersionBusy(id) {
  return runningVersionId === id || !!(launchGate.active && launchGate.active.versionId === id);
}

function versionModsDir(id) {
  const gameDir = config.get('gameDir');
  return path.join(versionMod.versionGameDir(gameDir, id, effectiveLaunch(id).isolation), 'mods');
}

function listModFiles(id) {
  const dir = versionModsDir(id);
  return content.listNames(path.dirname(dir), 'mods');
}

function assertModName(name) {
  if (typeof name !== 'string' || !name || /[\\/]/.test(name) || name === '.' || name === '..') {
    throw new Error('非法的 Mod 文件名');
  }
  if (!/\.(jar|zip)(\.disabled)?$/i.test(name)) throw new Error('不是可管理的 Mod 文件');
  return name;
}

const DEFAULT_LAUNCHER_ICON = path.join(__dirname, 'renderer', 'assets', 'icon.png');
const PERSONAL_MIME = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.ico': 'image/x-icon',
  '.mp3': 'audio/mpeg',
  '.ogg': 'audio/ogg',
  '.wav': 'audio/wav',
  '.m4a': 'audio/mp4',
};

async function personalDataUrl(file) {
  const ext = path.extname(file).toLowerCase();
  const mime = PERSONAL_MIME[ext] || 'application/octet-stream';
  const data = await fsp.readFile(file);
  return `data:${mime};base64,${data.toString('base64')}`;
}

/** 读取并验证图标图片；不存在、损坏或当前 Electron 无法解码时返回 null，由调用方安全回退默认图标 */
function loadLauncherIconImage(file) {
  if (!file || typeof file !== 'string') return null;
  try {
    const img = nativeImage && typeof nativeImage.createFromPath === 'function' ? nativeImage.createFromPath(file) : null;
    if (!img) return null;
    if (typeof img.isEmpty === 'function' && img.isEmpty()) return null;
    return img;
  } catch {
    return null;
  }
}

function configuredLauncherIconImage() {
  const file = config && config.get('launcherIcon');
  if (!file || typeof file !== 'string' || !fs.existsSync(file)) return null;
  return loadLauncherIconImage(file);
}

function applyLauncherIconToWindow(image) {
  if (!image) return false;
  let applied = false;
  if (win && !win.isDestroyed()) {
    try {
      win.setIcon(image);
      applied = true;
    } catch {}
  }
  if (process.platform === 'darwin' && app.dock && typeof app.dock.setIcon === 'function') {
    try {
      app.dock.setIcon(image);
      applied = true;
    } catch {}
  }
  return applied;
}

/** 背景目录自动回退：只选图片文件，并按修改时间取最新，而不是按文件名排序 */
function latestBackgroundFile(dir) {
  let names = [];
  try {
    names = fs.readdirSync(dir);
  } catch {
    return '';
  }
  let latest = '';
  let latestAt = -Infinity;
  for (const name of names) {
    if (!/\.(png|jpe?g|webp|gif|bmp)$/i.test(name)) continue;
    const file = path.join(dir, name);
    try {
      const st = fs.statSync(file);
      if (st.isFile() && st.mtimeMs > latestAt) {
        latest = file;
        latestAt = st.mtimeMs;
      }
    } catch {}
  }
  return latest;
}

async function pickPersonalFile(kind, filters, subdir, filename, validateFile, commitPatch) {
  const r = await dialog.showOpenDialog(win, { properties: ['openFile'], filters });
  if (r.canceled || !r.filePaths[0]) return null;
  const src = r.filePaths[0];
  if (typeof validateFile === 'function') {
    const reason = validateFile(src);
    if (reason) return { error: reason };
  }
  const ext = path.extname(src).toLowerCase() || '.bin';
  const dir = path.join(config.root, subdir);
  await fsp.mkdir(dir, { recursive: true });
  const dest = path.join(dir, `${filename}${ext}`);
  // 固定目标文件可能已经有旧内容：先备份再覆盖。配置严格保存失败时恢复旧文件，
  // 避免出现“界面提示保存失败、配置仍是旧路径，但磁盘上的旧图片/皮肤/音乐已被覆盖”。
  const backup = `${dest}.spl-backup-${process.pid}-${Date.now()}`;
  let existed = false;
  let backedUp = false;
  let wroteDest = false;
  try {
    const st = await fsp.stat(dest).catch(() => null);
    existed = !!(st && st.isFile());
    if (existed) {
      await fsp.copyFile(dest, backup);
      backedUp = true;
    }
    wroteDest = true;
    await fsp.copyFile(src, dest);
    const picked = { path: dest, dataUrl: await personalDataUrl(dest), name: path.basename(src) };
    if (typeof commitPatch === 'function') commitPatch(picked);
    if (backedUp) await fsp.rm(backup, { force: true }).catch(() => {});
    return picked;
  } catch (err) {
    let restoreError = null;
    if (wroteDest) {
      try {
        if (backedUp) await fsp.copyFile(backup, dest);
        else if (!existed) await fsp.rm(dest, { force: true });
        else throw new Error('旧文件备份缺失');
      } catch (e) {
        restoreError = e;
      }
    }
    await fsp.rm(backup, { force: true }).catch(() => {});
    if (restoreError) {
      const detail = String((err && err.message) || err);
      throw new Error(`${detail}；旧个性化文件恢复失败：${String(restoreError.message || restoreError)}`);
    }
    throw err;
  }
}

function effectiveLaunch(id) {
  const vc = versionConf(id);
  let isolation = config.get('versionIsolation');
  if (vc.isolation === 'on') isolation = true;
  else if (vc.isolation === 'off') isolation = false;
  let maxMemory = normalizeMemoryLimit(config.get('maxMemory'), 0);
  if (vc.memoryMode === 'auto') maxMemory = 0;
  else if (vc.memoryMode === 'custom') {
    const vm = normalizeMemoryLimit(vc.maxMemory, 0);
    if (vm > 0) maxMemory = vm;
  }
  // 全局窗口模式必须真正生效：默认大小固定 854×480，只有选择“自定义”才使用保存的宽高。
  // 版本设置可单独覆盖：custom 用版本宽高；显式 default 覆盖全局自定义回到 854×480；留空跟随全局。
  const globalCustomWindow = config.get('windowMode') === 'custom';
  const globalWidth = globalCustomWindow ? normalizeGameDimension(config.get('gameWidth'), 854) : 854;
  const globalHeight = globalCustomWindow ? normalizeGameDimension(config.get('gameHeight'), 480) : 480;
  let windowWidth = globalWidth;
  let windowHeight = globalHeight;
  if (vc.windowMode === 'custom') {
    if (Object.prototype.hasOwnProperty.call(vc, 'windowWidth')) windowWidth = normalizeGameDimension(vc.windowWidth, globalWidth);
    if (Object.prototype.hasOwnProperty.call(vc, 'windowHeight')) windowHeight = normalizeGameDimension(vc.windowHeight, globalHeight);
  } else if (vc.windowMode === 'default') {
    windowWidth = 854;
    windowHeight = 480;
  }
  const javaPath = vc.javaPath || config.get('javaPath');
  const serverAddress = vc.serverAddress || '';
  const fullscreen = vc.fullscreen === 'on' ? true : vc.fullscreen === 'off' ? false : !!config.get('fullscreen');
  const extraJvmArgs = launchMod.splitArgLine(String(vc.jvmArgs || '').trim() ? vc.jvmArgs : config.get('jvmArgs'));
  const extraGameArgs = launchMod.splitArgLine(String(vc.gameArgs || '').trim() ? vc.gameArgs : config.get('gameArgs'));
  const optimizeMem = vc.optimizeMem === 'off' ? false : vc.optimizeMem === 'on' ? true : config.get('optimizeMem') !== false;
  const loginMode = vc.loginMode || '';
  const gameTitle = vc.gameTitle || config.get('gameTitle') || '';
  const launcherBrand = vc.customInfo || config.get('customInfo') || 'StartPro';
  const autoBackupSaves = vc.autoBackupSaves === 'on';
  return { vc, isolation, maxMemory, windowWidth, windowHeight, javaPath, serverAddress, extraJvmArgs, extraGameArgs, fullscreen, optimizeMem, loginMode, gameTitle, launcherBrand, autoBackupSaves };
}

function resolveInitialBounds(c) {
  const saved = {
    launcherWidth: c.launcherWidth,
    launcherHeight: c.launcherHeight,
    launcherX: c.launcherX,
    launcherY: c.launcherY,
  };
  try {
    if (screen && typeof screen.getAllDisplays === 'function') {
      const displays = screen.getAllDisplays();
      const primary = typeof screen.getPrimaryDisplay === 'function' ? screen.getPrimaryDisplay() : null;
      return restoreLauncherBounds(saved, displays, primary ? primary.id : undefined);
    }
  } catch (err) {
    logDebug('window', '读取显示器信息失败，按默认位置创建窗口', { error: String(err && err.message ? err.message : err) });
  }
  return restoreLauncherBounds(saved, []);
}

function createWindow() {
  const c = config.get();
  const initialBounds = resolveInitialBounds(c);
  const customIcon = configuredLauncherIconImage();
  const windowOpts = {
    width: initialBounds.width,
    height: initialBounds.height,
    minWidth: 880,
    minHeight: 560,
    frame: false,
    show: false,
    backgroundColor: '#eaf2fb',
    title: 'StartPro Launcher',
    icon: customIcon || DEFAULT_LAUNCHER_ICON,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: false,
      spellcheck: false,
    },
  };
  if (Number.isFinite(initialBounds.x) && Number.isFinite(initialBounds.y)) {
    windowOpts.x = initialBounds.x;
    windowOpts.y = initialBounds.y;
  }
  win = new BrowserWindow(windowOpts);
  if (customIcon && process.platform === 'darwin' && app.dock && typeof app.dock.setIcon === 'function') {
    try { app.dock.setIcon(customIcon); } catch {}
  }
  attachWindowState(win, {
    getConfig: () => config.get(),
    save: (patch) => config.set(patch),
    delay: 500,
    onSave: (bounds) => logDebug('window', '窗口位置与尺寸已保存', bounds),
  });
  logInfo('window', '创建主窗口', {
    width: initialBounds.width,
    height: initialBounds.height,
    x: initialBounds.x,
    y: initialBounds.y,
    placement: initialBounds.placement,
    displayId: initialBounds.displayId,
  });
  try {
    win.setOpacity(normalizeWindowOpacity(c.windowOpacity, 100) / 100);
  } catch {}
  const pageArg = (process.argv.find((a) => a.startsWith('--page=')) || '').slice(7);
  win.loadFile(path.join(__dirname, 'renderer', 'index.html'), pageArg ? { hash: pageArg } : undefined);

  // 调试/验收用：设置 PCL2_CAPTURE=/path/xx.png 时截图后自动退出（仅开发时使用）
  if (process.env.PCL2_CAPTURE) {
    win.webContents.once('did-finish-load', () => {
      setTimeout(async () => {
        try {
          const img = await win.capturePage();
          fs.writeFileSync(process.env.PCL2_CAPTURE, img.toPNG());
          console.log('[capture] saved to', process.env.PCL2_CAPTURE);
        } catch (e) {
          console.error('[capture] failed', e);
        }
        app.quit();
      }, Number(process.env.PCL2_CAPTURE_DELAY || 2600));
    });
  }
  win.once('ready-to-show', () => {
    win.show();
    // 创建/修复桌面快捷方式不参与首屏关键路径，等窗口出现后再做
    setTimeout(() => ensureDesktopShortcut(), 1200);
  });
  win.on('maximize', () => win.webContents.send('win:state', { maximized: true }));
  win.on('unmaximize', () => win.webContents.send('win:state', { maximized: false }));
  win.webContents.on('console-message', (event, level, message) => {
    const text = String(message == null ? '' : message);
    if (level >= 2) {
      console.error('[renderer]', text);
      logEvent(level >= 3 ? 'error' : 'warn', 'renderer', text);
    } else {
      logDebug('renderer', text);
    }
  });
  win.on('closed', () => {
    win = null;
  });
  win.webContents.setWindowOpenHandler(({ url }) => {
    openExternalChecked(url).catch((e) => logWarn('external', '新窗口外部链接打开失败', { error: String((e && e.message) || e) }));
    return { action: 'deny' };
  });
}

function send(channel, payload) {
  if (win && !win.isDestroyed()) win.webContents.send(channel, payload);
}

/** 统一的任务进度推送 */
function makeTask(kind, title) {
  const taskId = `${kind}-${++taskSeq}`;
  const controller = new AbortController();
  net.addCancelController(controller);
  let taskFinished = false;
  let lastEmit = 0;
  let logBuf = [];
  let logTimer = null;
  const flushLog = () => {
    if (logTimer) {
      clearTimeout(logTimer);
      logTimer = null;
    }
    if (!logBuf.length) return;
    const lines = logBuf;
    logBuf = [];
    send('task:log', { taskId, lines });
  };
  const onProgress = (p) => {
    const now = Date.now();
    const finished = p.phase === 'finish';
    if (finished || now - lastEmit > 120) {
      lastEmit = now;
      send('task:progress', { taskId, kind, title, ...p });
    }
  };
  // Forge 安装器一秒钟能刷几百行；逐行 IPC 会把渲染进程拖死，这里按 200ms / 60 行批量发送
  const log = (line) => {
    if (!line) return;
    logBuf.push(String(line));
    if (logBuf.length >= 60) flushLog();
    else if (!logTimer) logTimer = setTimeout(flushLog, 200);
  };
  return {
    taskId,
    onProgress,
    log,
    /** 只取消当前任务对应的 AbortController，用于启动取消时立刻中断自动安装 Java 的下载 */
    cancel: () => {
      if (taskFinished) return false;
      const was = controller.signal.aborted;
      try {
        controller.abort();
      } catch {}
      // 从全局取消集合立即移除：旧启动取消后可能马上重试，已中止的旧控制器残留会误伤新下载
      net.removeCancelController(controller);
      return !was;
    },
    done: (extra = {}) => {
      if (!taskFinished) {
        taskFinished = true;
        net.removeCancelController(controller);
      }
      flushLog();
      const cancelled = controller.signal.aborted && extra.success === false;
      send('task:done', { taskId, kind, title, ...(cancelled ? { cancelled: true } : {}), ...extra });
    },
  };
}

function gameFolderName(p) {
  const abs = String(p || '').replace(/[\\/]+$/, '');
  const base = path.basename(abs);
  if (base !== '.minecraft') return base || abs;
  const parentDir = path.dirname(abs);
  // PCL2：默认 .minecraft 显示为“官方启动器文件夹”，自定义目录显示父文件夹名
  if (/AppData[\\/]Roaming$/i.test(parentDir) || path.resolve(parentDir) === path.resolve(os.homedir())) {
    return '官方启动器文件夹';
  }
  return path.basename(parentDir) || '.minecraft';
}

function listGameFolders() {
  const active = config.get('gameDir');
  const folders = config.get('gameFolders') || [];
  if (active && !folders.includes(active)) folders.unshift(active);
  return folders.map((p) => ({
    path: p,
    name: gameFolderName(p),
    active: p === active,
    exists: fs.existsSync(p),
  }));
}

/** IPC 写入配置时要求真实落盘：失败会抛错给渲染层，而不是把内存中的未保存值当成成功 */
function saveConfigPatch(patch) {
  return config.set(patch, { strict: true });
}

function saveGameFolders(paths) {
  const list = [...new Set((paths || []).filter(Boolean))];
  saveConfigPatch({ gameFolders: list });
  return list;
}

/** 账号对象包含登录令牌，只向渲染层返回展示所需字段，避免令牌出现在设置、当前配置弹窗或页面状态里 */
function publicAccount(a) {
  if (!a || typeof a !== 'object') return null;
  const out = { id: a.id, name: a.name, type: a.type };
  const server = a.server || a.authlibServer || '';
  if (server) out.server = server;
  return out;
}

function publicAccounts() {
  return (config.get('accounts') || []).map(publicAccount).filter(Boolean);
}

function publicSettings() {
  const data = config.get();
  // 这些是只存在于运行时/系统环境的展示字段，不写入 config.json；
  // settings:get 与 settings:set 必须返回同一套结构，否则保存任意设置后界面会丢掉内存/配置目录等信息。
  let userData = config.root;
  try {
    if (app.getPath) userData = app.getPath('userData') || config.root;
  } catch {}
  return {
    ...data,
    accounts: publicAccounts(),
    defaultMemory: launchMod.defaultMemory(),
    totalMem: Math.round(os.totalmem() / 1024 / 1024),
    mirrorHosts: MIRROR_HOSTS,
    logDir: launcherLog ? launcherLog.dir : path.join(config.root, 'logs'),
    logFile: launcherLog ? launcherLog.file : path.join(config.root, 'logs', 'launcher.log'),
    userData,
  };
}

/** 选择文件夹时，如果选中的是包含 .minecraft 的父目录，自动落到 .minecraft */
function normalizeSelectedFolder(p) {
  const abs = path.resolve(String(p || ''));
  if (!abs) return '';
  if (path.basename(abs) !== '.minecraft' && fs.existsSync(path.join(abs, '.minecraft'))) {
    return path.join(abs, '.minecraft');
  }
  return abs;
}

function useGameFolder(p, resetVersion = true) {
  const abs = path.resolve(String(p || ''));
  const folders = config.get('gameFolders') || [];
  if (!folders.includes(abs)) folders.push(abs);
  const patch = { gameDir: abs, gameFolders: [...new Set(folders)] };
  if (resetVersion) patch.version = '';
  saveConfigPatch(patch);
  return abs;
}

function registerIpc() {
  // 每次 IPC 调用建立独立取消作用域：取消旧任务后立即开始的新任务不会受旧已中止控制器影响，
  // 旧任务自身的异步收尾仍能在其作用域内识别取消并完成清理。
  const handle = (channel, fn) => ipcMain.handle(channel, (event, ...args) => net.runInCancelScope(() => fn(event, ...args)));
  // 打开系统目录的统一校验：先确认目标存在且确实是文件夹，再等待 shell.openPath 返回结果，
  // 避免路径被文件占用或系统打开失败时被当成“打开成功”。
  const openDirectoryChecked = async (dir, opts = {}) => {
    const st = await fsp.stat(dir).catch(() => null);
    if (!st) throw new Error(opts.missing || '目录不存在');
    if (!st.isDirectory()) throw new Error(opts.notDirectory || '目标路径不是文件夹');
    const err = await shell.openPath(dir);
    if (err) throw new Error(err);
    return dir;
  };
  // —— 窗口控制 ——
  handle('win:minimize', () => win && win.minimize());
  handle('win:toggleMaximize', () => {
    if (!win) return false;
    if (win.isMaximized()) win.unmaximize();
    else win.maximize();
    return win.isMaximized();
  });
  handle('win:close', () => win && win.close());
  handle('win:isMaximized', () => (win ? win.isMaximized() : false));

  // —— 设置 ——
  handle('settings:get', () => publicSettings());
  handle('settings:set', (e, patch) => {
    if (!patch || typeof patch !== 'object' || Array.isArray(patch)) patch = {};
    if (Object.prototype.hasOwnProperty.call(patch, 'logLevel')) {
      patch = { ...patch, logLevel: normalizeLogLevel(patch.logLevel) };
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'gameDir')) {
      const rawDir = patch.gameDir;
      // 空字符串/纯空白/非字符串/含 NUL 的目录不能写入配置：此前清空输入框会把 gameDir 写成空串，
      // 之后版本扫描、文件夹列表和启动都落到相对路径或空目录，启动器看起来像“版本全丢了”。
      if (typeof rawDir !== 'string' || !rawDir.trim() || rawDir.includes('\0')) {
        patch = { ...patch };
        delete patch.gameDir;
      } else {
        const prevDir = path.resolve(String(config.get('gameDir') || ''));
        const abs = path.resolve(rawDir.trim());
        const folders = Array.isArray(patch.gameFolders) ? patch.gameFolders : config.get('gameFolders') || [];
        patch = { ...patch, gameDir: abs, gameFolders: [...new Set([abs, ...folders])] };
        // 手动换到另一个游戏目录时，旧版本的名称在新目录通常无效；未显式指定版本就清空，避免诊断/启动读到悬空版本
        if (abs !== prevDir && !Object.prototype.hasOwnProperty.call(patch, 'version')) patch.version = '';
      }
    }
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'maxMemory')) {
      patch = { ...patch, maxMemory: normalizeMemoryLimit(patch.maxMemory, 0) };
    }
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'lanPort')) {
      const n = Math.round(Number(patch.lanPort));
      patch = { ...patch, lanPort: Number.isInteger(n) && n >= 1 && n <= 65535 ? n : 4445 };
    }
    for (const [key, fallback] of [['gameWidth', 854], ['gameHeight', 480]]) {
      if (patch && Object.prototype.hasOwnProperty.call(patch, key)) {
        patch = { ...patch, [key]: normalizeGameDimension(patch[key], fallback) };
      }
    }
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'windowOpacity')) {
      patch = { ...patch, windowOpacity: normalizeWindowOpacity(patch.windowOpacity, 100) };
    }
    const changedKeys = Object.keys(patch);
    saveConfigPatch(patch);
    if (changedKeys.includes('logLevel') && launcherLog) {
      launcherLog.setLevel(config.get('logLevel'));
      logInfo('settings', '日志级别已切换', { level: launcherLog.level, file: launcherLog.file });
    }
    if (changedKeys.length) {
      logInfo('settings', '保存设置', { keys: changedKeys, logLevel: config.get('logLevel') });
    }
    if (patch && (patch.lanEnabled === false || Object.prototype.hasOwnProperty.call(patch, 'lanPort')) && lanScanner) {
      // 关闭发现或修改监听端口后，旧的监听 socket 必须立即释放；下次「开始扫描」按新配置重新绑定
      try { lanScanner.close(); } catch {}
      lanScanner = null;
    }
    if (patch && Object.prototype.hasOwnProperty.call(patch, 'windowOpacity') && win && !win.isDestroyed()) {
      try {
        win.setOpacity(normalizeWindowOpacity(config.get('windowOpacity'), 100) / 100);
      } catch {}
    }
    // 切换下载源后必须让旧清单缓存失效，否则安装仍会走上一个源
    if (patch && patch.mirror) {
      manifestCache = null;
      manifestMirror = null;
    }
    return publicSettings();
  });

  handle('logs:openDir', async () => {
    const dir = launcherLog ? launcherLog.dir : path.join(config.root, 'logs');
    await fsp.mkdir(dir, { recursive: true });
    logInfo('logs', '打开启动器日志目录', { dir });
    await openDirectoryChecked(dir, { missing: '日志目录不存在' });
    return { ok: true, dir };
  });
  handle('logs:read', (e, opts = {}) => {
    const o = opts && typeof opts === 'object' ? opts : {};
    const maxLines = Math.max(50, Math.min(5000, Math.round(Number(o.maxLines) || 1000)));
    const files = launcherLog ? launcherLog.listFiles() : [];
    const selectedFile = normalizeLogFile(o.file, files);
    const lines = launcherLog
      ? (selectedFile === 'all' ? launcherLog.readRecent(maxLines, true) : launcherLog.readFile(selectedFile, maxLines))
      : [];
    return {
      ok: true,
      lines,
      summary: summarizeLines(lines),
      files,
      selectedFile,
      scopeLabel: describeLogFile(selectedFile),
      maxLines,
      dir: launcherLog ? launcherLog.dir : path.join(config.root, 'logs'),
      file: launcherLog ? launcherLog.file : path.join(config.root, 'logs', 'launcher.log'),
      logLevel: launcherLog ? launcherLog.level : normalizeLogLevel(config.get('logLevel')),
      generatedAt: new Date().toISOString(),
    };
  });
  handle('logs:copy', (e, text) => {
    const data = String(text == null ? '' : text);
    if (data.length > 2 * 1024 * 1024) throw new Error('日志内容过大，请改用导出');
    clipboard.writeText(data);
    return { ok: true, chars: data.length };
  });
  handle('clipboard:writeText', (e, text) => {
    if (typeof text !== 'string') throw new Error('剪贴板内容必须是文本');
    if (text.length > 1024 * 1024) throw new Error('复制内容过大');
    clipboard.writeText(text);
    return { ok: true, chars: text.length };
  });
  handle('logs:export', async (e, opts = {}) => {
    const o = opts && typeof opts === 'object' ? opts : {};
    const level = normalizeFilter(o.level);
    const query = typeof o.query === 'string' ? o.query.slice(0, 200) : '';
    const files = launcherLog ? launcherLog.listFiles() : [];
    const selectedFile = normalizeLogFile(o.file, files);
    const lines = launcherLog
      ? (selectedFile === 'all' ? launcherLog.readRecent(5000, true) : launcherLog.readFile(selectedFile, 5000))
      : [];
    const filtered = filterLogLines(lines, { level, query });
    if (!filtered.length) {
      return {
        ok: false,
        empty: true,
        error: lines.length ? '当前筛选条件下没有可导出的日志' : (selectedFile === 'all' ? '还没有启动器日志' : `所选日志文件 ${selectedFile} 为空或已被轮转清理`),
      };
    }
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
    const r = await dialog.showSaveDialog(win, {
      title: '导出启动器日志',
      defaultPath: `StartPro-启动器日志-${stamp}.log`,
      filters: [{ name: '日志文件', extensions: ['log', 'txt'] }],
    });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    const report = buildLogReport({
      appVersion: app.getVersion ? app.getVersion() : APP_VERSION,
      platform: `${process.platform} ${process.arch} · Electron ${process.versions.electron || ''}`.trim(),
      generatedAt: now.toISOString(),
      logLevel: launcherLog ? launcherLog.level : normalizeLogLevel(config.get('logLevel')),
      level,
      query,
      file: selectedFile,
      lines,
    });
    await fsp.writeFile(r.filePath, report, 'utf8');
    logInfo('logs', '导出启动器日志', { file: r.filePath, lines: filtered.length, level, hasQuery: !!query.trim(), scope: selectedFile });
    return { ok: true, path: r.filePath, lines: filtered.length, bytes: Buffer.byteLength(report, 'utf8'), selectedFile };
  });

  handle('task:cancel', () => ({ ok: true, cancelled: net.cancelAllActive() }));
  handle('settings:export', async () => {
    const r = await dialog.showSaveDialog(win, {
      title: '导出启动器配置',
      defaultPath: `StartPro-配置备份-${new Date().toISOString().slice(0, 10)}.json`,
      filters: [{ name: 'JSON 配置', extensions: ['json'] }],
    });
    if (r.canceled || !r.filePath) return { ok: false, cancelled: true };
    const payload = configBackup.buildBackup(config.get());
    await fsp.writeFile(r.filePath, JSON.stringify(payload, null, 2), 'utf8');
    return { ok: true, path: r.filePath, keys: Object.keys(payload.data).length };
  });
  handle('settings:import', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: '导入启动器配置',
      properties: ['openFile'],
      filters: [{ name: 'JSON 配置', extensions: ['json'] }],
    });
    if (r.canceled || !r.filePaths || !r.filePaths[0]) return { ok: false, cancelled: true };
    let raw;
    try {
      raw = JSON.parse(await fsp.readFile(r.filePaths[0], 'utf8'));
    } catch (e) {
      return { ok: false, error: `配置文件不是有效的 JSON：${(e && e.message) || e}` };
    }
    let parsed;
    try {
      parsed = configBackup.sanitizeImported(raw);
    } catch (e) {
      return { ok: false, error: (e && e.message) || '配置文件格式不正确' };
    }
    if (!parsed.applied) return { ok: false, error: '备份里没有可用的启动器配置' };
    let patch = parsed.patch;
    let invalidFields = parsed.skipped || 0;
    let versionSettingsIgnored = 0;
    let skipped = parsed.skipped || 0;
    let ignoredVersion = '';
    // 备份可能来自另一台电脑：记录里的当前版本在本机不存在时保留本机当前选择，避免导入后启动悬空版本
    if (Object.prototype.hasOwnProperty.call(patch, 'version')) {
      const wanted = String(patch.version || '').trim();
      const localVersions = await versionMod.listLocalVersionsAsync(config.get('gameDir')).catch(() => []);
      if (!wanted || !localVersions.some((v) => v.id === wanted)) {
        ignoredVersion = wanted;
        skipped++;
        const { version: _ignored, ...rest } = patch;
        patch = rest;
      }
    }
    // 与 settings:set 保持同一套校验，避免绕过界面直接导入非法值
    if (Object.prototype.hasOwnProperty.call(patch, 'logLevel')) {
      patch = { ...patch, logLevel: normalizeLogLevel(patch.logLevel) };
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'maxMemory')) {
      patch = { ...patch, maxMemory: normalizeMemoryLimit(patch.maxMemory, 0) };
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'lanPort')) {
      const n = Math.round(Number(patch.lanPort));
      patch = { ...patch, lanPort: Number.isInteger(n) && n >= 1 && n <= 65535 ? n : 4445 };
    }
    for (const [key, fallback] of [['gameWidth', 854], ['gameHeight', 480]]) {
      if (Object.prototype.hasOwnProperty.call(patch, key)) {
        patch = { ...patch, [key]: normalizeGameDimension(patch[key], fallback) };
      }
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'windowOpacity')) {
      patch = { ...patch, windowOpacity: normalizeWindowOpacity(patch.windowOpacity, 100) };
    }
    // versionSettings 中的直连地址与枚举值同样来自外部备份：逐项校验，非法项只剔除该字段，保留同一条目的其它合法设置
    const versionEnumAllowed = VERSION_ENUM_SETTINGS;
    if (Object.prototype.hasOwnProperty.call(patch, 'versionSettings') && patch.versionSettings && typeof patch.versionSettings === 'object' && !Array.isArray(patch.versionSettings)) {
      const originalMap = patch.versionSettings;
      const hadEntries = Object.keys(originalMap).length > 0;
      const cleanedMap = {};
      for (const [versionId, rawCfg] of Object.entries(originalMap)) {
        if (!rawCfg || typeof rawCfg !== 'object' || Array.isArray(rawCfg)) {
          versionSettingsIgnored++;
          continue;
        }
        const cfg = { ...rawCfg };
        for (const [key, allowed] of Object.entries(versionEnumAllowed)) {
          if (!Object.prototype.hasOwnProperty.call(cfg, key)) continue;
          if (typeof cfg[key] !== 'string' || !allowed.includes(cfg[key])) {
            delete cfg[key];
            versionSettingsIgnored++;
          }
        }
        if (Object.prototype.hasOwnProperty.call(cfg, 'serverAddress')) {
          const value = cfg.serverAddress;
          if (typeof value !== 'string') {
            delete cfg.serverAddress;
            versionSettingsIgnored++;
          } else {
            const addr = value.trim();
            if (!addr) {
              delete cfg.serverAddress;
            } else {
              try {
                launchMod.parseServerAddress(addr);
                cfg.serverAddress = addr;
              } catch {
                delete cfg.serverAddress;
                versionSettingsIgnored++;
              }
            }
          }
        }
        if (Object.keys(cfg).length) cleanedMap[versionId] = cfg;
      }
      if (hadEntries && !Object.keys(cleanedMap).length) {
        const { versionSettings: _ignoredSettings, ...rest } = patch;
        patch = rest;
      } else {
        patch = { ...patch, versionSettings: cleanedMap };
      }
      invalidFields += versionSettingsIgnored;
      skipped += versionSettingsIgnored;
    }
    const applied = Object.keys(patch).length;
    if (!applied) {
      return { ok: false, error: '备份里的设置都已跳过，没有可导入的内容', skipped, ignoredVersion, invalidFields, versionSettingsIgnored };
    }
    saveConfigPatch(patch);
    if (Object.prototype.hasOwnProperty.call(patch, 'logLevel') && launcherLog) {
      launcherLog.setLevel(config.get('logLevel'));
      logInfo('settings', '日志级别已切换', { level: launcherLog.level, file: launcherLog.file, source: 'import' });
    }
    if (Object.prototype.hasOwnProperty.call(patch, 'windowOpacity') && win && !win.isDestroyed()) {
      try {
        win.setOpacity(normalizeWindowOpacity(config.get('windowOpacity'), 100) / 100);
      } catch {}
    }
    if (patch.mirror) {
      manifestCache = null;
      manifestMirror = null;
    }
    if (lanScanner && (patch.lanEnabled === false || Object.prototype.hasOwnProperty.call(patch, 'lanPort'))) {
      // 导入关闭联机发现或改变端口后立即释放旧监听，下次开始扫描使用新配置
      try { lanScanner.close(); } catch {}
      lanScanner = null;
    }
    logInfo('settings', '导入启动器配置备份', { applied, skipped, invalidFields, versionSettingsIgnored, ignoredVersion: ignoredVersion || undefined });
    return {
      ok: true,
      applied,
      skipped,
      invalidFields,
      versionSettingsIgnored,
      ignoredVersion,
      versionKept: String(config.get('version') || ''),
      path: r.filePaths[0],
    };
  });

  handle('cleaner:scan', () => cleanerMod.scan(config.get('gameDir')));
  handle('cleaner:clean', (e, keys) => cleanerMod.clean(config.get('gameDir'), keys));

  const runFullDiagnostics = async (logs) => {
    const gameDir = config.get('gameDir');
    const versionId = config.get('version');
    const eff = effectiveLaunch(versionId);
    const totalMem = Math.round(os.totalmem() / 1024 / 1024);
    return diagnostics.runDiagnostics({
      gameDir,
      versionId,
      javaPath: eff.javaPath,
      maxMemory: eff.maxMemory || launchMod.defaultMemory(),
      totalMem,
      freeMem: Math.round(os.freemem() / 1024 / 1024),
      mirror: installMirror(),
      accounts: config.get('accounts') || [],
      selectedAccount: config.get('account') || '',
      logs: Array.isArray(logs) ? logs : [],
      runtime: { electron: process.versions.electron, platform: process.platform, arch: process.arch },
      appVersion: app.getVersion ? app.getVersion() : APP_VERSION,
    });
  };

  /** 收集报告中需要匿名化的已知本地路径：游戏目录（含文件夹列表）、配置目录、配置/探测到的 Java 路径 */
  const collectReportLocalPaths = async () => {
    const entries = [];
    const seen = new Set();
    const add = (rawPath, label) => {
      if (typeof rawPath !== 'string') return;
      const p = rawPath.trim();
      if (!p) return;
      const key = `${label}\u0000${p}`;
      if (seen.has(key)) return;
      seen.add(key);
      entries.push({ path: p, label });
    };
    add(config.get('gameDir'), '<游戏目录>');
    const folders = config.get('gameFolders');
    if (Array.isArray(folders)) for (const folder of folders) add(folder, '<游戏目录>');
    add(config.root, '<配置目录>');
    const configuredJava = config.get('javaPath');
    add(configuredJava, '<Java路径>');
    let versionJava = '';
    try { versionJava = effectiveLaunch(config.get('version') || '').javaPath || ''; } catch {}
    add(versionJava, '<Java路径>');
    try {
      const extraJava = [...new Set([configuredJava, versionJava].filter(Boolean))];
      const list = await launchMod.detectJavaList(extraJava);
      if (Array.isArray(list)) for (const j of list) add(j && j.path, '<Java路径>');
    } catch {}
    return entries;
  };

  /** 诊断与日志合并报告：优先使用界面当前的检查结果，没有结果时重新执行全面检查 */
  const buildDiagnosticsReportPayload = async (opts = {}) => {
    const o = opts && typeof opts === 'object' ? opts : {};
    let result = normalizeDiagnosticsResult(o.result);
    if (!result) {
      result = normalizeDiagnosticsResult(await runFullDiagnostics(o.logs));
      if (!result) throw new Error('全面检查没有返回有效结果，无法生成报告');
    }
    const level = normalizeFilter(o.level);
    const query = typeof o.query === 'string' ? o.query.slice(0, 200) : '';
    const files = launcherLog ? launcherLog.listFiles() : [];
    const selectedFile = normalizeLogFile(o.file, files);
    const logs = launcherLog
      ? (selectedFile === 'all' ? launcherLog.readRecent(5000, true) : launcherLog.readFile(selectedFile, 5000))
      : [];
    const includedLines = filterLogLines(logs, { level, query }).length;
    const text = buildDiagnosticsReport({
      result,
      logs,
      file: selectedFile,
      level,
      query,
      appVersion: app.getVersion ? app.getVersion() : APP_VERSION,
      platform: `${process.platform} ${process.arch} · Electron ${process.versions.electron || ''}`.trim(),
      generatedAt: new Date().toISOString(),
      logLevel: launcherLog ? launcherLog.level : normalizeLogLevel(config.get('logLevel')),
      homeDir: os.homedir ? os.homedir() : '',
      localPaths: await collectReportLocalPaths(),
    });
    return { text, result, level, query, logs, selectedFile, includedLines };
  };

  // 预览快照：复制/导出时优先复用同一份报告文本，确保用户确认过的内容与实际复制/导出一致
  const diagPreviewCache = new Map();
  const DIAG_PREVIEW_TTL = 15 * 60 * 1000;
  const DIAG_PREVIEW_MAX = 5;
  const newPreviewId = () => `pv-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
  const cachedPreviewPayload = (opts) => {
    const id = opts && typeof opts.previewId === 'string' ? opts.previewId : '';
    if (!id) return null;
    const hit = diagPreviewCache.get(id);
    if (!hit) return null;
    diagPreviewCache.delete(id);
    if (Date.now() - hit.at > DIAG_PREVIEW_TTL) return null;
    hit.at = Date.now();
    diagPreviewCache.set(id, hit);
    return hit.payload;
  };
  const resolveDiagnosticsReportPayload = async (opts = {}) => cachedPreviewPayload(opts) || buildDiagnosticsReportPayload(opts);

  handle('diagnostics:run', async (e, logs) => runFullDiagnostics(logs));
  handle('diagnostics:copyReport', async (e, opts = {}) => {
    const payload = await resolveDiagnosticsReportPayload(opts);
    const bytes = Buffer.byteLength(payload.text, 'utf8');
    if (bytes > 2 * 1024 * 1024) throw new Error('诊断报告过大，请改用导出');
    clipboard.writeText(payload.text);
    logInfo('diagnostics', '复制诊断与日志报告', {
      score: payload.result.score,
      lines: payload.includedLines,
      scope: payload.selectedFile,
      version: payload.result.version,
    });
    return {
      ok: true,
      chars: payload.text.length,
      bytes,
      lines: payload.includedLines,
      score: payload.result.score,
      selectedFile: payload.selectedFile,
      scopeLabel: describeLogFile(payload.selectedFile),
    };
  });
  handle('diagnostics:previewReport', async (e, opts = {}) => {
    const payload = await buildDiagnosticsReportPayload(opts);
    const bytes = Buffer.byteLength(payload.text, 'utf8');
    const previewId = newPreviewId();
    diagPreviewCache.set(previewId, { at: Date.now(), payload });
    while (diagPreviewCache.size > DIAG_PREVIEW_MAX) {
      const oldest = diagPreviewCache.keys().next().value;
      if (!oldest) break;
      diagPreviewCache.delete(oldest);
    }
    logInfo('diagnostics', '预览诊断与日志报告', {
      score: payload.result.score,
      lines: payload.includedLines,
      scope: payload.selectedFile,
      version: payload.result.version,
    });
    return {
      ok: true,
      previewId,
      text: payload.text,
      chars: payload.text.length,
      bytes,
      lines: payload.includedLines,
      score: payload.result.score,
      selectedFile: payload.selectedFile,
      scopeLabel: describeLogFile(payload.selectedFile),
      result: payload.result,
    };
  });
  handle('diagnostics:exportReport', async (e, opts = {}) => {
    const payload = await resolveDiagnosticsReportPayload(opts);
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const stamp = `${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}-${pad(now.getHours())}${pad(now.getMinutes())}`;
    const r = await dialog.showSaveDialog(win, {
      title: '导出诊断与日志报告',
      defaultPath: `StartPro-诊断报告-${stamp}.txt`,
      filters: [{ name: '文本报告', extensions: ['txt', 'log'] }],
    });
    if (r.canceled || !r.filePath) return { ok: false, canceled: true };
    await fsp.writeFile(r.filePath, payload.text, 'utf8');
    logInfo('diagnostics', '导出诊断与日志报告', {
      file: r.filePath,
      score: payload.result.score,
      lines: payload.includedLines,
      scope: payload.selectedFile,
      version: payload.result.version,
    });
    return {
      ok: true,
      path: r.filePath,
      chars: payload.text.length,
      bytes: Buffer.byteLength(payload.text, 'utf8'),
      lines: payload.includedLines,
      score: payload.result.score,
      selectedFile: payload.selectedFile,
      scopeLabel: describeLogFile(payload.selectedFile),
    };
  });

  // —— 版本 ——
  handle('versions:list', async () => {
    const gameDir = config.get('gameDir');
    // 后台重试清理残留删除目录，不阻塞版本列表返回（与启动清理共用同一次任务）
    sweepStaleVersionDeletes(gameDir);
    const locals = await versionMod.listLocalVersionsAsync(gameDir);
    const recent = new Map((config.get('versionList') || []).map((v) => [v.id, v.at]));
    const byId = new Map(locals.map((v) => [v.id, v]));
    const baseOf = (v) => {
      let cur = v;
      for (let i = 0; i < 8 && cur && cur.inheritsFrom && byId.has(cur.inheritsFrom); i++) cur = byId.get(cur.inheritsFrom);
      return cur && cur.inheritsFrom ? versionMod.baseVersionId(v.id, gameDir) : cur ? cur.id : v.id;
    };
    const rows = await Promise.all(
      locals.map(async (v) => {
        let mods = 0;
        try {
          const runDir = versionMod.versionGameDir(gameDir, v.id, effectiveLaunch(v.id).isolation);
          const names = await fsp.readdir(path.join(runDir, 'mods'));
          mods = names.filter((f) => /\.jar(\.disabled)?$/i.test(f)).length;
        } catch {}
        const at = Number(recent.get(v.id));
        const used = recent.has(v.id) && Number.isFinite(at) && at > 0 && at <= 8.64e15 ? new Date(at).toISOString() : v.lastUsed;
        return { ...v, mods, lastUsed: used, gameVersion: baseOf(v), dir: versionMod.versionDir(gameDir, v.id) };
      })
    );
    return rows.sort((a, b) => new Date(b.lastUsed) - new Date(a.lastUsed));
  });
  handle('versions:delete', async (e, id) => {
    if (isVersionBusy(id)) throw new Error('该版本正在启动或运行中，请先结束游戏');
    const gameDir = config.get('gameDir');
    const dir = versionMod.versionDir(gameDir, id);
    if (!fs.existsSync(dir)) return { ok: false, error: '版本不存在' };
    const dependents = await versionMod.findDependentVersions(gameDir, id);
    if (dependents.length) {
      throw new Error(`无法删除：版本「${dependents.join('」「')}」继承自它，请先删除这些衍生版本`);
    }
    // 先把配置补丁准备好；目录先改名到同盘临时位置，配置保存成功后才真正删除，
    // 保存失败可原样改回，避免出现“界面提示删除失败但版本文件已被删掉”的不可逆结果。
    const vs = { ...(config.get('versionSettings') || {}) };
    delete vs[id];
    const vl = (config.get('versionList') || []).filter((v) => v.id !== id);
    const starred = (config.get('starredVersions') || []).filter((v) => v !== id);
    const patch = { versionSettings: vs, versionList: vl, starredVersions: starred };
    if (config.get('version') === id) patch.version = '';
    const stagingName = `.spl-deleting-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const staging = path.join(versionMod.versionsDir(gameDir), stagingName);
    // 从 rename 前到本次删除事务结束都标记为活动，版本列表的残留清理会跳过它
    activeVersionDeletes.add(stagingName);
    try {
      try {
        await fsp.rename(dir, staging);
      } catch (err) {
        throw new Error('删除版本失败：无法移出版本目录：' + String((err && err.message) || err));
      }
      try {
        saveConfigPatch(patch);
      } catch (err) {
        try {
          await fsp.rename(staging, dir);
        } catch (rollbackErr) {
          // 回滚失败的目录可能仍有用户的版本文件：改名为 .spl-recover-* 并写入保留标记，
          // 防止后续自动清理把它当成普通删除残留删掉，错误提示指向实际保留的位置。
          let leftoverName = stagingName;
          const recoverName = `.spl-recover-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
          const recoverPath = path.join(versionMod.versionsDir(gameDir), recoverName);
          try {
            await fsp.rename(staging, recoverPath);
            leftoverName = recoverName;
          } catch {}
          const leftoverPath = path.join(versionMod.versionsDir(gameDir), leftoverName);
          try {
            await fsp.writeFile(path.join(leftoverPath, '.spl-keep'), 'rollback-failed', { flag: 'wx' });
          } catch {}
          throw new Error(
            `${String((err && err.message) || err)}；版本目录回滚失败，请手动检查 ${leftoverName}：${String((rollbackErr && rollbackErr.message) || rollbackErr)}`
          );
        }
        throw err;
      }
      try {
        await fsp.rm(staging, { recursive: true, force: true });
      } catch (err) {
        const detail = String((err && err.message) || err);
        logEvent('error', 'version', '删除版本后清理临时目录失败', { id, staging: stagingName, error: detail });
        return { ok: true, warning: `临时目录清理失败：${detail}` };
      }
      return { ok: true };
    } finally {
      activeVersionDeletes.delete(stagingName);
    }
  });
  handle('versions:open', async (e, id) => {
    const gameDir = config.get('gameDir');
    const dir = id ? versionMod.versionDir(gameDir, id) : gameDir;
    return openDirectoryChecked(dir, {
      missing: id ? '版本目录不存在' : '游戏目录不存在',
      notDirectory: id ? '版本目录不是文件夹' : '游戏目录不是文件夹',
    });
  });
  handle('versions:copy', async (e, id, newName) => {
    if (isVersionBusy(id)) throw new Error('该版本正在启动或运行中，请先结束游戏');
    const gameDir = config.get('gameDir');
    const name = String(newName || '').trim();
    // 复制流程在隐藏暂存目录完成后再原子改名为目标版本；配置保存作为提交步骤，失败会回滚副本目录
    const r = await versionMod.copyVersionOnDisk(gameDir, id, name, {
      beforeCommit: () => {
        // 复制原版本的独立设置（尤其是版本隔离），否则副本行为会与原版不一致
        const vs = config.get('versionSettings') || {};
        if (vs[id]) saveConfigPatch({ versionSettings: { ...vs, [name]: { ...vs[id] } } });
      },
    });
    return { ok: true, id: r.id };
  });
  handle('versions:rename', async (e, id, newName) => {
    if (isVersionBusy(id)) throw new Error('该版本正在启动或运行中，请先结束游戏');
    const gameDir = config.get('gameDir');
    const name = String(newName || '').trim();
    const vs = { ...(config.get('versionSettings') || {}) };
    if (vs[id]) { vs[name] = { ...vs[id] }; delete vs[id]; }
    const vl = (config.get('versionList') || []).map((v) => (v.id === id ? { ...v, id: name } : v));
    const starred = (config.get('starredVersions') || []).map((v) => (v === id ? name : v));
    const patch = { versionSettings: vs, versionList: vl, starredVersions: starred };
    if (config.get('version') === id) patch.version = name;
    // 配置保存作为磁盘改名之后的提交步骤：保存失败会回滚版本目录、JSON/jar 与子版本引用，避免两边状态不一致
    const r = await versionMod.renameVersionOnDisk(gameDir, id, name, {
      beforeCommit: () => saveConfigPatch(patch),
    });
    return { ok: true, id: name, oldId: id, updatedDependents: r.updatedDependents || [] };
  });

  handle('versions:repair', async (e, id) => {
    const versionId = id || config.get('version');
    if (!versionId) return { ok: false, error: '请先选择一个版本' };
    if (isVersionBusy(versionId)) return { ok: false, error: '该版本正在启动或运行中，请先结束游戏再修复' };
    const task = makeTask('repair', `检查并修复 ${versionId}`);
    try {
      const repair = require('./core/repair');
      const r = await repair.repairVersion(versionId, {
        gameDir: config.get('gameDir'),
        mirror: installMirror(),
        onProgress: task.onProgress,
      });
      const msg = r.totalFixed
        ? `已补全客户端 ${r.fixed.client}、依赖库 ${r.fixed.libraries}${r.fixed.natives ? `、本地库 ${r.fixed.natives}` : ''}、资源 ${r.fixed.assets}、旧版映射 ${r.fixed.virtual}`
        : '文件完整，无需修复';
      task.done({ success: true, detail: msg });
      return { ...r, message: msg };
    } catch (err) {
      const msg = String((err && err.message) || err);
      task.done({ success: false, error: msg });
      return { ok: false, error: msg };
    }
  });

  handle('versions:export', async (e, id) => {
    const gameDir = config.get('gameDir');
    const src = versionMod.versionDir(gameDir, id);
    if (!fs.existsSync(src)) return { ok: false, error: '版本不存在' };
    const picked = await dialog.showSaveDialog(win, {
      title: '导出整包备份',
      defaultPath: path.join(app.getPath('downloads'), `${id}.zip`),
      filters: [{ name: 'ZIP 压缩包', extensions: ['zip'] }],
    });
    if (picked.canceled || !picked.filePath) return { ok: false, canceled: true };
    const packExport = require('./core/packexport');
    return packExport.exportVersionZip({ gameDir, versionId: id, outFile: picked.filePath });
  });

  handle('versions:settings:get', (e, id) => versionConf(id));

  handle('versions:settings:set', (e, id, patch) => {
    const clean = patch && typeof patch === 'object' && !Array.isArray(patch) ? { ...patch } : {};
    for (const [key, allowed] of Object.entries(VERSION_ENUM_SETTINGS)) {
      if (!Object.prototype.hasOwnProperty.call(clean, key)) continue;
      if (typeof clean[key] !== 'string' || !allowed.includes(clean[key])) {
        throw new Error(`版本设置 ${key} 取值无效`);
      }
    }
    if (Object.prototype.hasOwnProperty.call(clean, 'serverAddress')) {
      const raw = typeof clean.serverAddress === 'string' ? clean.serverAddress.trim() : '';
      // 与启动时的地址解析保持一致：非法地址在保存版本设置时就明确拒绝，不再等到启动游戏才失败
      if (raw) launchMod.parseServerAddress(raw);
      clean.serverAddress = raw;
    }
    if (Object.prototype.hasOwnProperty.call(clean, 'windowWidth')) {
      clean.windowWidth = normalizeGameDimension(clean.windowWidth, 854);
    }
    if (Object.prototype.hasOwnProperty.call(clean, 'windowHeight')) {
      clean.windowHeight = normalizeGameDimension(clean.windowHeight, 480);
    }
    if (Object.prototype.hasOwnProperty.call(clean, 'maxMemory')) {
      clean.maxMemory = normalizeMemoryLimit(clean.maxMemory, 0);
    }
    const map = { ...(config.get('versionSettings') || {}) };
    map[id] = { ...(map[id] || {}), ...clean };
    saveConfigPatch({ versionSettings: map });
    return versionConf(id);
  });

  handle('versions:detail', (e, id) => {
    const gameDir = config.get('gameDir');
    const raw = versionMod.readVersionJson(id, gameDir);
    let merged = raw;
    try {
      merged = versionMod.mergeVersionJson(id, gameDir);
    } catch {}
    const mods = listModFiles(id);
    return {
      id,
      raw,
      mainClass: merged.mainClass,
      javaVersion: merged.javaVersion || null,
      assets: merged.assets,
      mods,
      dir: versionMod.versionDir(gameDir, id),
   };
  });

  handle('personal:openDir', async (e, sub) => {
    const dir = path.join(config.root, sub === 'music' ? 'music' : sub === 'skin' ? 'skin' : 'background');
    await fsp.mkdir(dir, { recursive: true });
    await openDirectoryChecked(dir, { missing: '个性化素材目录不存在' });
    return { ok: true };
  });
  handle('personal:pickBackground', async () => {
    const picked = await pickPersonalFile(
      'background',
      [{ name: '图片', extensions: ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp'] }],
      'background',
      'background',
      null,
      (p) => saveConfigPatch({ backgroundImage: p.path, backgroundCleared: false })
    );
    if (!picked) return { ok: false, cancelled: true };
    return { ok: true, ...picked };
  });
  handle('personal:getBackground', async () => {
    let file = config.get('backgroundImage');
    if (!file || !fs.existsSync(file)) {
      // 用户点过「清除背景」后，即使背景目录里还留有旧图片也不能自动复活；
      // 首次使用/配置丢失时才允许从背景目录回退，并取修改时间最新的一张。
      file = config.get('backgroundCleared') === true ? '' : latestBackgroundFile(path.join(config.root, 'background'));
    }
    if (!file || !fs.existsSync(file)) return { ok: false };
    try {
      return { ok: true, path: file, dataUrl: await personalDataUrl(file), name: path.basename(file) };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });
  handle('personal:clearBackground', () => {
    saveConfigPatch({ backgroundImage: '', backgroundCleared: true });
    return { ok: true };
  });
  handle('personal:pickMusic', async () => {
    const picked = await pickPersonalFile(
      'music',
      [{ name: '音频', extensions: ['mp3', 'ogg', 'wav', 'm4a'] }],
      'music',
      'background',
      null,
      (p) => saveConfigPatch({ backgroundMusic: p.path })
    );
    if (!picked) return { ok: false, cancelled: true };
    return { ok: true, ...picked };
  });
  handle('personal:getMusic', async () => {
    const file = config.get('backgroundMusic');
    if (!file || !fs.existsSync(file)) return { ok: false };
    try {
      return { ok: true, path: file, dataUrl: await personalDataUrl(file), name: path.basename(file) };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });
  handle('personal:clearMusic', () => {
    saveConfigPatch({ backgroundMusic: '' });
    return { ok: true };
  });
  handle('personal:pickSkin', async () => {
    const picked = await pickPersonalFile(
      'skin',
      [{ name: 'Minecraft 皮肤', extensions: ['png'] }],
      'skin',
      'skin',
      null,
      (p) => saveConfigPatch({ skinFile: p.path, skinModel: 'custom' })
    );
    if (!picked) return { ok: false, cancelled: true };
    return { ok: true, ...picked };
  });
  handle('personal:getSkin', async () => {
    const model = config.get('skinModel') || 'random';
    if (model === 'msa') {
      const acc = (config.get('accounts') || []).find((a) => a.id === config.get('account')) || (config.get('accounts') || [])[0];
      if (acc && acc.type === 'msa') {
        const skins = acc.skins || [];
        const skin = skins.find((x) => x.state === 'ACTIVE') || skins[0];
        if (skin && skin.url) return { ok: true, url: skin.url, model: skin.variant || 'classic', name: acc.name };
        return { ok: false, pending: true, name: acc.name };
      }
    }
    const file = config.get('skinFile');
    if (!file || !fs.existsSync(file)) return { ok: false };
    try {
      return { ok: true, path: file, dataUrl: await personalDataUrl(file), name: path.basename(file) };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });
  // 正版皮肤不在启动关键路径上请求：先返回缓存，后台再刷新
  handle('personal:refreshSkin', async () => {
    const acc = (config.get('accounts') || []).find((a) => a.id === config.get('account')) || (config.get('accounts') || [])[0];
    if (!acc || acc.type !== 'msa' || !acc.accessToken) return { ok: false };
    try {
      const res = await fetch('https://api.minecraftservices.com/minecraft/profile', {
        headers: { Authorization: `Bearer ${acc.accessToken}`, 'User-Agent': 'StartPro/1.5.111' },
        signal: AbortSignal.timeout(15000),
      });
      if (!res.ok) return { ok: false };
      const profile = await res.json();
      const skins = profile.skins || [];
      const list = config.get('accounts') || [];
      const hit = list.find((a) => a.id === acc.id);
      if (hit) {
        hit.skins = skins;
        config.save();
      }
      const skin = skins.find((x) => x.state === 'ACTIVE') || skins[0];
      if (skin && skin.url) return { ok: true, url: skin.url, model: skin.variant || 'classic', name: acc.name };
    } catch {}
    return { ok: false };
  });
  handle('personal:pickIcon', async () => {
    const picked = await pickPersonalFile(
      'icon',
      [{ name: '图标图片', extensions: ['png', 'jpg', 'jpeg', 'ico', 'webp'] }],
      'icon',
      'icon',
      (src) => (loadLauncherIconImage(src) ? '' : '选择的图片无法作为启动器图标，请换一张有效的 PNG / JPG / ICO 图片'),
      (p) => saveConfigPatch({ launcherIcon: p.path })
    );
    if (!picked) return { ok: false, cancelled: true };
    if (picked.error) return { ok: false, error: picked.error };
    applyLauncherIconToWindow(loadLauncherIconImage(picked.path));
    return { ok: true, ...picked };
  });
  handle('personal:clearIcon', () => {
    saveConfigPatch({ launcherIcon: '' });
    const defaultImage = loadLauncherIconImage(DEFAULT_LAUNCHER_ICON);
    if (defaultImage) applyLauncherIconToWindow(defaultImage);
    else if (win && !win.isDestroyed()) {
      try { win.setIcon(DEFAULT_LAUNCHER_ICON); } catch {}
    }
    return { ok: true };
  });

  handle('crash:analyze', (e, id, opts) => {
    try {
      const versionId = id || config.get('version');
      const eff = effectiveLaunch(versionId);
      const o = opts && typeof opts === 'object' && !Array.isArray(opts) ? opts : {};
      const since = Number.isFinite(Number(o.since)) && Number(o.since) > 0 ? Number(o.since) : 0;
      return crash.analyze({ gameDir: config.get('gameDir'), versionId, isolation: eff.isolation, since });
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });

  handle('crash:openDir', async (e, dir, versionId) => {
    if (!dir || typeof dir !== 'string') throw new Error('崩溃目录不存在');
    if (versionId !== undefined && versionId !== null && typeof versionId !== 'string') {
      throw new Error('版本标识无效');
    }
    const gameDir = config.get('gameDir');
    // 界面分析崩溃时会传入当前选中的版本（配置未选版本时可能是版本列表首项），
    // 打开目录必须沿用同一版本白名单；旧调用未传版本时退回当前配置版本以保持兼容。
    const id = typeof versionId === 'string' ? versionId : (config.get('version') || '');
    let isolation = false;
    try {
      isolation = effectiveLaunch(id).isolation === true;
    } catch {}
    const resolved = await crash.resolveCrashOpenDir({ gameDir, versionId: id, isolation, dir });
    if (!resolved.ok) throw new Error(resolved.error);
    await openDirectoryChecked(resolved.dir, {
      missing: '崩溃目录不存在或已被移动',
      notDirectory: '崩溃目录不是文件夹',
    });
    return { ok: true, dir: resolved.dir };
  });

  // 内容管理：Mod / 资源包 / 光影包
  const contentGameDir = (id) => versionMod.versionGameDir(config.get('gameDir'), id, effectiveLaunch(id).isolation);

  handle('content:list', (e, { id, kind }) => content.list(contentGameDir(id), kind || 'mods'));
  handle('content:toggle', (e, { id, kind, name, enabled }) => content.toggle(contentGameDir(id), kind || 'mods', name, enabled));
  handle('content:remove', (e, { id, kind, name }) => content.remove(contentGameDir(id), kind || 'mods', name));
  handle('content:toggleAll', (e, { id, kind, enabled }) => content.toggleAll(contentGameDir(id), kind || 'mods', enabled));
  handle('content:open', async (e, { id, kind }) => {
    const dir = content.contentDir(contentGameDir(id), kind || 'mods');
    await fsp.mkdir(dir, { recursive: true });
    await openDirectoryChecked(dir, { missing: '内容目录不存在' });
    return { ok: true, dir };
  });

  // 旧接口保留（版本设置弹窗仍用 mods:*）
  handle('mods:list', (e, id) => content.listNames(contentGameDir(id), 'mods'));

  handle('mods:toggle', (e, { id, name, enabled }) => {
    content.toggle(contentGameDir(id), 'mods', name, enabled);
    return content.listNames(contentGameDir(id), 'mods');
  });

  handle('mods:remove', (e, { id, name }) => {
    content.remove(contentGameDir(id), 'mods', name);
    return content.listNames(contentGameDir(id), 'mods');
  });

  handle('mods:toggleAll', (e, { id, enabled }) => {
    content.toggleAll(contentGameDir(id), 'mods', enabled);
    return content.listNames(contentGameDir(id), 'mods');
  });

  handle('mods:open', async (e, id) => {
    const dir = content.contentDir(contentGameDir(id), 'mods');
    await fsp.mkdir(dir, { recursive: true });
    await openDirectoryChecked(dir, { missing: 'Mod目录不存在' });
    return { ok: true, dir };
  });

  // —— 版本清单 / 安装 ——
  async function getVersionManifest() {
    const now = Date.now();
    if (manifestCache && now - manifestCache.at < 5 * 60 * 1000) return manifestCache.data;
    const official = MIRROR_HOSTS.official.versionManifest;
    const bmcl = MIRROR_HOSTS.bmclapi.versionManifest;
    const preferred = config.mirrorHosts(config.get('mirror')).versionManifest || official;
    // 必须始终保留“另一个源”作为回退；默认源是 BMCLAPI 时不能只试 BMCLAPI
    const fallback = preferred === official ? bmcl : official;
    const urls = [preferred, fallback].filter((u, i, arr) => u && arr.indexOf(u) === i);
    const errors = [];
    for (const url of urls) {
      try {
        const data = await fetchJson(url, { timeout: 20000, retries: 2 });
        if (!data || !Array.isArray(data.versions)) throw new Error('版本清单格式异常');
        manifestMirror = url === MIRROR_HOSTS.bmclapi.versionManifest ? 'bmclapi' : 'official';
        manifestCache = { at: now, data };
        return data;
      } catch (err) {
        errors.push(`${url.includes('bangbang93') ? 'BMCLAPI' : '官方源'}：${err.message || err}`);
      }
    }
    // 网络暂时不可用时，允许 24 小时内的旧清单兜底，避免整页空白
    if (manifestCache && now - manifestCache.at < 24 * 60 * 60 * 1000) return manifestCache.data;
    throw new Error(`获取版本列表失败：${errors.join('；')}`);
  }
  // 清单实际由哪个源返回，后续下载就沿用哪个源：
  // 例如默认 BMCLAPI 清单失败而回退官方源成功后，不能继续让每个依赖/资源都先撞一次不可用的 BMCLAPI。
  // 用户在设置里切换下载源时会同时清空 manifestMirror，因此不会停留在旧源。
  function installMirror() {
    const configured = config.get('mirror') === 'bmclapi' ? 'bmclapi' : 'official';
    return manifestMirror || configured;
  }

  handle('mirror:test', async () => {
    const { MIRROR_HOSTS } = require('./core/config');
    const targets = [
      { id: 'bmclapi', name: 'BMCLAPI 镜像', url: MIRROR_HOSTS.bmclapi.versionManifest },
      { id: 'official', name: '官方源（Mojang）', url: MIRROR_HOSTS.official.versionManifest },
    ];
    const results = await Promise.all(
      targets.map(async (t) => {
        const started = Date.now();
        try {
          const res = await fetch(`${t.url}${t.url.includes('?') ? '&' : '?'}_=${Date.now()}`, {
            headers: { 'User-Agent': `StartPro/${app.getVersion()} (Electron)` },
            signal: AbortSignal.timeout(8000),
          });
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          await res.arrayBuffer();
          return { ...t, ok: true, ms: Date.now() - started };
        } catch (err) {
          return { ...t, ok: false, ms: null, error: String((err && err.message) || err) };
        }
      })
    );
    const ok = results.filter((r) => r.ok).sort((a, b) => a.ms - b.ms);
    return { results, fastest: ok[0] ? ok[0].id : '' };
  });

  handle('manifest:get', async () => {
    const data = await getVersionManifest();
    return { latest: data.latest, versions: data.versions };
  });

  handle('install:version', async (e, payload) => {
    const id = typeof payload === 'string' ? payload : payload && payload.version;
    const targetName = (payload && payload.name) || '';
    const task = makeTask('install', `安装 ${targetName || id}`);
    const gameDir = config.get('gameDir');
    try {
      const r = await installMod.installVersion(id, {
        gameDir,
        mirror: installMirror(),
        manifest: await getVersionManifest(),
        targetName,
        onProgress: task.onProgress,
      });
      const warning = r.assetFailures ? `${r.assetFailures}/${r.assetTotal || r.assetFailures} 个资源文件未下载成功，可在版本菜单执行「修复」补全` : '';
      task.done({ success: true, id: r.id, ...(warning ? { warning } : {}) });
      return { ok: true, id: r.id, ...(r.assetFailures ? { assetFailures: r.assetFailures, warning } : {}) };
    } catch (err) {
      task.done({ success: false, error: String(err.message || err) });
      return { ok: false, error: String(err.message || err) };
    }
  });

  handle('fabric:games', async () => fabric.listGameVersions());
  handle('forge:versions', async (e, mcVersion) => {
    try {
      return await forge.listForgeVersions(mcVersion);
    } catch (err) {
      return { error: String(err.message || err) };
    }
  });
  handle('neoforge:versions', async (e, mcVersion) => {
    try {
      return await forge.listNeoForgeVersions(mcVersion);
    } catch (err) {
      return { error: String(err.message || err) };
    }
  });
  handle('install:forge', async (e, { mcVersion, forgeVersion, neoVersion, kind, name = '' }) => {
    const isNeo = kind === 'neoforge';
    const task = makeTask('forge', `安装 ${isNeo ? 'NeoForge' : 'Forge'} ${isNeo ? neoVersion : forgeVersion}`);
    try {
      // 缺 Java 时直接下载；Forge / NeoForge 安装器必须能运行
      const java = await ensureJavaForVersion(mcVersion, task);
      // 基础版本已安装时不需要版本清单；有缓存就顺带传给 ensureBase，避免重复请求
      const manifest = manifestCache ? manifestCache.data : undefined;
      const r = isNeo
        ? await forge.installNeoForge({
            mcVersion,
            neoVersion,
            gameDir: config.get('gameDir'),
            mirror: installMirror(),
            manifest,
            javaPath: java,
            name,
            onProgress: task.onProgress,
            onLog: task.log,
          })
        : await forge.installForge({
            mcVersion,
            forgeVersion,
            gameDir: config.get('gameDir'),
            mirror: installMirror(),
            manifest,
            javaPath: java,
            name,
            onProgress: task.onProgress,
            onLog: task.log,
          });
      const warning = r.assetFailures ? `${r.assetFailures}/${r.assetTotal || r.assetFailures} 个资源文件未下载成功，可在版本菜单执行「修复」补全` : '';
      task.done({ success: true, id: r.id, ...(warning ? { warning } : {}) });
      return { ok: true, id: r.id, ...(r.assetFailures ? { assetFailures: r.assetFailures, warning } : {}) };
    } catch (err) {
      task.done({ success: false, error: String(err.message || err) });
      return { ok: false, error: String(err.message || err) };
    }
  });
  handle('fabric:loaders', async () => fabric.listLoaders());
  handle('install:fabric', async (e, { gameVersion, loaderVersion, installBase, name = '', withFabricApi = true }) => {
    const task = makeTask('fabric', `安装 Fabric ${loaderVersion}`);
    try {
      const r = await fabric.installFabric({
        gameVersion,
        loaderVersion,
        installBase: installBase !== false,
        name,
        gameDir: config.get('gameDir'),
        mirror: installMirror(),
        manifest: manifestCache ? manifestCache.data : undefined,
        onProgress: task.onProgress,
      });
      task.done({ success: true, id: r.id });

      // PCL 选择 Fabric 时会一并装上 Fabric API；失败只提示，不影响 Loader 安装
      let fabricApi = '';
      let fabricApiError = '';
      if (withFabricApi !== false) {
        const apiTask = makeTask('mod', '安装 Fabric API');
        try {
          const rr = await modrinth.installProject({
            idOrSlug: 'fabric-api',
            title: 'Fabric API',
            gameDir: config.get('gameDir'),
            versionId: r.id,
            gameVersion,
            loader: 'fabric',
            isolation: effectiveLaunch(r.id).isolation,
            onProgress: apiTask.onProgress,
          });
          fabricApi = rr.file;
          apiTask.done({ success: true, file: rr.file });
        } catch (err) {
          fabricApiError = String(err.message || err);
          apiTask.done({ success: false, error: fabricApiError });
        }
      }
      return { ok: true, id: r.id, fabricApi, fabricApiError };
    } catch (err) {
      task.done({ success: false, error: String(err.message || err) });
      return { ok: false, error: String(err.message || err) };
    }
  });

  // —— 给已有原版安装 Mod 加载器（PCL 风格：生成新的带加载器版本，不改原版） ——
  handle('versions:installLoader', async (e, { gameVersion, loader, loaderVersion, name = '' }) => {
    if (!gameVersion) throw new Error('缺少基础游戏版本');
    if (!loader) throw new Error('请选择 Mod 加载器');
    if (!loaderVersion) throw new Error('请选择加载器版本');
    const label = loader === 'neo' ? 'NeoForge' : loader === 'quilt' ? 'Quilt' : loader === 'forge' ? 'Forge' : 'Fabric';
    const task = makeTask('loader', `安装 ${label} ${loaderVersion}`);
    const gameDir = config.get('gameDir');
    try {
      let r;
      let fabricApi = '';
      let fabricApiError = '';
      if (loader === 'fabric') {
        r = await fabric.installFabric({
          gameVersion,
          loaderVersion,
          gameDir,
          installBase: true,
          name,
          mirror: installMirror(),
          manifest: manifestCache ? manifestCache.data : undefined,
          onProgress: task.onProgress,
        });
        const apiTask = makeTask('mod', '安装 Fabric API');
        try {
          const rr = await modrinth.installProject({
            idOrSlug: 'fabric-api',
            title: 'Fabric API',
            gameDir,
            versionId: r.id,
            gameVersion,
            loader: 'fabric',
            isolation: effectiveLaunch(r.id).isolation,
            onProgress: apiTask.onProgress,
          });
          fabricApi = rr.file;
          apiTask.done({ success: true, file: rr.file });
        } catch (err) {
          fabricApiError = String(err.message || err);
          apiTask.done({ success: false, error: fabricApiError });
        }
      } else if (loader === 'quilt') {
        r = await quilt.installQuilt({
          gameVersion,
          loaderVersion,
          gameDir,
          installBase: true,
          name,
          mirror: installMirror(),
          manifest: manifestCache ? manifestCache.data : undefined,
          onProgress: task.onProgress,
        });
      } else if (loader === 'forge' || loader === 'neo') {
        const javaPath = await ensureJavaForVersion(gameVersion, task);
        const common = {
          mcVersion: gameVersion,
          gameDir,
          name,
          javaPath,
          mirror: installMirror(),
          manifest: manifestCache ? manifestCache.data : undefined,
          installBase: true,
          onProgress: task.onProgress,
          onLog: task.log,
        };
        r = loader === 'neo'
          ? await forge.installNeoForge({ ...common, neoVersion: loaderVersion })
          : await forge.installForge({ ...common, forgeVersion: loaderVersion });
      } else {
        throw new Error(`不支持的加载器：${loader}`);
      }
      task.done({ success: true, id: r.id });
      return { ok: true, id: r.id, fabricApi, fabricApiError };
    } catch (err) {
      task.done({ success: false, error: String(err.message || err) });
      return { ok: false, error: String(err.message || err) };
    }
  });

  // —— Java ——
  handle('java:detect', async () => {
    const extra = [config.get('javaPath')].filter(Boolean);
    const local = await java.installedJava(config.root);
    const managed = new Set(
      local.map((j) => {
        try {
          return fs.realpathSync(j.path);
        } catch {
          return j.path;
        }
      })
    );
    const list = await launchMod.detectJavaList(extra.concat(local.map((j) => j.path)));
    const merged = new Map(list.map((j) => [j.path, j]));
    for (const j of local) if (!merged.has(j.path)) merged.set(j.path, j);
    return [...merged.values()]
      .map((j) => ({ ...j, managed: managed.has(j.path) }))
      .sort((a, b) => b.major - a.major);
  });
  handle('java:catalog', () => java.javaCatalog());
  handle('java:required', async (e, versionId) => {
    try {
      return await java.requiredJava(versionId, config.get('gameDir'));
    } catch (err) {
      return { major: 17, source: 'fallback', error: String(err.message || err) };
    }
  });
  handle('java:download', async (e, major) => {
    const task = makeTask('java', `安装 Java ${major}`);
    let lastBytes = 0;
    let lastAt = Date.now();
    try {
      const r = await java.installJava(major, {
        rootDir: config.root,
        onLog: task.log,
        onProgress: (got, total) => {
          const now = Date.now();
          if (got === total || now - lastAt > 500) {
            const speed = got > lastBytes ? (got - lastBytes) / ((now - lastAt) / 1000) : 0;
            lastBytes = got;
            lastAt = now;
            task.onProgress({
              phase: 'download',
              title: `下载 Java ${major}`,
              detail: `${(got / 1048576).toFixed(0)} / ${(total / 1048576).toFixed(0)} MB${
                speed ? ` · ${(speed / 1048576).toFixed(1)} MB/s` : ''
              }`,
              current: got,
              total: total || got,
              unit: 'bytes',
            });
          }
        },
      });
      task.done({ success: true, major, path: r.path, cached: r.cached });
      return { ok: true, path: r.path, major: r.major, version: r.version, cached: r.cached };
    } catch (err) {
      task.done({ success: false, error: String(err.message || err) });
      return { ok: false, error: String(err.message || err) };
    }
  });
  handle('java:probe', async (e, p) => launchMod.probeJava(p));
  handle('java:browse', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openFile'] });
    return r.canceled ? '' : r.filePaths[0];
  });

  // —— 目录 ——
  handle('dir:choose', async () => {
    const r = await dialog.showOpenDialog(win, { properties: ['openDirectory'] });
    return r.canceled ? '' : r.filePaths[0];
  });

  // —— 版本文件夹列表（PCL2 风格的多 .minecraft 管理） ——
  handle('folders:list', () => listGameFolders());

  handle('folders:add', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: '添加已有 .minecraft 文件夹',
      buttonLabel: '添加',
      properties: ['openDirectory'],
    });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    const p = normalizeSelectedFolder(r.filePaths[0]);
    if (!fs.existsSync(p) || !fs.statSync(p).isDirectory()) {
      return { ok: false, error: '文件夹不存在' };
    }
    useGameFolder(p, true);
    return { ok: true, path: p, folders: listGameFolders() };
  });

  handle('folders:create', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: '选择新 .minecraft 文件夹的父目录',
      buttonLabel: '在这里创建',
      properties: ['openDirectory', 'createDirectory'],
    });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    const p = path.join(r.filePaths[0], '.minecraft');
    try {
      fs.mkdirSync(p, { recursive: true });
    } catch (e) {
      return { ok: false, error: String(e.message || e) };
    }
    useGameFolder(p, true);
    return { ok: true, path: p, folders: listGameFolders() };
  });

  handle('folders:switch', async (e, p) => {
    const abs = path.resolve(String(p || ''));
    const folders = config.get('gameFolders') || [];
    if (!folders.includes(abs)) throw new Error('该文件夹不在列表中');
    if (!fs.existsSync(abs)) throw new Error('文件夹不存在或已被移动');
    useGameFolder(abs, true);
    return { ok: true, path: abs, folders: listGameFolders() };
  });

  handle('folders:remove', async (e, p) => {
    const abs = path.resolve(String(p || ''));
    const folders = config.get('gameFolders') || [];
    if (folders.length <= 1) throw new Error('至少要保留一个游戏文件夹');
    const next = folders.filter((x) => x !== abs);
    const active = config.get('gameDir');
    const switched = active === abs;
    if (switched) {
      saveConfigPatch({ gameFolders: next, gameDir: next[0], version: '' });
    } else {
      saveGameFolders(next);
    }
    return { ok: true, switched, active: config.get('gameDir'), folders: listGameFolders() };
  });

  // —— 启动游戏 ——
  handle('launch:preview', async (e, id) => {
    try {
      const versionId = id || config.get('version');
      const eff = effectiveLaunch(versionId);
      let acc = currentAccount();
      acc = await ensureAccountToken(acc);
      let authlibJar = '';
      if (acc && acc.type === 'authlib') authlibJar = await authlib.ensureInjector(config.root, installMirror());
      const built = launchMod.buildLaunch({
        versionId,
        gameDir: config.get('gameDir'),
        isolation: eff.isolation,
        account: acc,
        authlibJar,
        javaPath: eff.javaPath,
        maxMemory: eff.maxMemory,
        windowWidth: eff.windowWidth,
        windowHeight: eff.windowHeight,
        fullscreen: eff.fullscreen,
        serverAddress: eff.serverAddress,
        extraJvmArgs: eff.extraJvmArgs,
        extraGameArgs: eff.extraGameArgs,
        optimizeMem: eff.optimizeMem,
        launcherBrand: eff.launcherBrand,
        gameTitle: eff.gameTitle,
      });
      return { ok: true, command: built.full, memory: built.memory, requiresJava: built.requiresJava };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });

  handle('launch:start', async (e, id) => {
    const versionId = id || config.get('version');
    if (!versionId) throw new Error('还没有选择版本');
    logInfo('launch', '请求启动游戏', { versionId });
    const session = launchGate.begin(versionId);
    let started = false;
    let spawnedProc = null;
    try {
      let acc = currentAccount();
      if (!acc) throw new Error('请先添加账号');
      const launchPhase = (phase, detail, progress) => send('launch:phase', { versionId, phase, detail, progress });
      const checkCancel = () => session.check();
      launchPhase('检查账号', '正在验证登录状态', 8);
      acc = await ensureAccountToken(acc, { signal: session.signal });
      checkCancel();
      const eff = effectiveLaunch(versionId);
      logDebug('launch', '启动参数摘要', {
        versionId,
        accountType: acc.type,
        isolation: eff.isolation,
        memory: eff.maxMemory || 'auto',
        window: `${eff.windowWidth}x${eff.windowHeight}`,
        fullscreen: eff.fullscreen,
        javaConfigured: !!eff.javaPath,
      });
      if (eff.loginMode === 'online' && !['msa', 'authlib'].includes(acc.type)) {
        throw new Error('该版本设置为仅正版登录，请先添加微软或外置账号');
      }
      if (eff.loginMode === 'offline' && acc.type !== 'offline') {
        throw new Error('该版本设置为仅离线登录，请先切换离线账号');
      }
      launchPhase('检查文件', '正在校验客户端与依赖库', 14);
      const fileCheck = launchMod.checkLaunchFiles(versionId, config.get('gameDir'));
      if (!fileCheck.ok) {
        if (fileCheck.error) throw new Error(fileCheck.error);
        const parts = [];
        if (fileCheck.missingClient) parts.push('客户端 jar');
        if (fileCheck.missingLibraries.length) parts.push(`${fileCheck.missingLibraries.length} 个依赖库`);
        throw new Error(`版本文件不完整：缺少${parts.join('、')}。请到 版本设置 → 概览 → 检查并修复 补全后再启动`);
      }
      checkCancel();
      let authlibJar = '';
      if (acc.type === 'authlib') {
        launchPhase('准备外置登录', '正在准备 authlib-injector', 16);
        authlibJar = await authlib.ensureInjector(config.root, installMirror(), () => {}, { signal: session.signal });
        checkCancel();
      }
      launchPhase('检查 Java', '正在探测本机 Java', 30);
      const pick = await java.pickJavaFor(versionId, config.get('gameDir'), eff.javaPath, config.root);
      checkCancel();
      let javaPath = pick.java ? pick.java.path : '';
      if (!javaPath) {
        const major = pick.required.major;
        if (config.get('autoInstallJava') === false) {
          throw new Error(`缺少 Java ${major}，请先在 设置 → 游戏 → Java 中安装`);
        }
        // PCL 行为：点启动后缺少 Java 直接下载，不弹确认框
        send('launch:phase', {
          versionId,
          phase: '安装 Java',
          detail: `缺少 Java ${major}，正在自动下载 Temurin JDK`,
          progress: 40,
        });
        checkCancel();
        launchPhase('安装 Java', `正在下载 Temurin JDK ${major}`, 40);
        const task = makeTask('java', `安装 Java ${major}`);
        const untrack = session.onCancel(() => task.cancel());
        let javaPct = 40;
        try {
          const installed = await java.installJava(major, {
            rootDir: config.root,
            signal: session.signal,
            onLog: task.log,
            onProgress: (got, total) => {
              task.onProgress({
                phase: 'download',
                title: `下载 Java ${major}`,
                detail: `${(got / 1048576).toFixed(0)} / ${(total / 1048576).toFixed(0)} MB`,
                current: got,
                total: total || got,
                unit: 'bytes',
              });
              const pct = total ? 40 + Math.min(15, Math.round((got / total) * 15)) : 46;
              if (pct !== javaPct) {
                javaPct = pct;
                launchPhase('安装 Java', `正在下载 Temurin JDK ${major}`, pct);
              }
            },
          });
          checkCancel();
          task.done({ success: true, major, path: installed.path, cached: installed.cached });
          javaPath = installed.path;
          launchPhase('整理版本文件', 'Java 已就绪，正在检查游戏文件', 55);
        } catch (err) {
          const cancelled = !!(err && err.code === 'TASK_CANCELLED') || session.isCancelled();
          if (cancelled) {
            // 全局任务取消或本次启动取消都统一收敛为 LAUNCH_CANCELLED，避免旧流程继续启动
            session.cancel();
            task.done({ success: false, error: session.reason });
            checkCancel();
          }
          task.done({ success: false, error: String((err && err.message) || err) });
          throw err;
        } finally {
          untrack();
        }
      }
      checkCancel();
      if (javaPath && !(pick.java && pick.java.path === javaPath)) launchPhase('整理版本文件', '正在检查客户端与依赖库', 55);
      if (eff.autoBackupSaves) {
        launchPhase('备份存档', '正在自动备份本次启动的存档', 58);
        const autoBackup = await saves.autoBackupBeforeLaunch({
          gameDir: config.get('gameDir'),
          versionId,
          isolation: eff.isolation,
          keep: 3,
        });
        checkCancel();
        if (autoBackup && autoBackup.backedUp && autoBackup.backedUp.length) {
          logInfo('launch', '启动前自动备份存档', {
            versionId,
            scope: autoBackup.scope,
            backedUp: autoBackup.backedUp.length,
            skipped: autoBackup.skipped,
            removed: autoBackup.removed.length,
          });
          send('launch:log', {
            versionId,
            lines: [`[自动备份] 已备份 ${autoBackup.backedUp.length} 个存档：${autoBackup.backedUp.map((x) => x.name).join('、')}`],
          });
        }
      }
      let logBuf = [];
      let logTimer = null;
      const flushGameLog = () => {
        if (logTimer) {
          clearTimeout(logTimer);
          logTimer = null;
        }
        if (!logBuf.length) return;
        const lines = logBuf;
        logBuf = [];
        send('launch:log', { versionId, lines });
      };
      const pushGameLog = (line) => {
        if (!line) return;
        logBuf.push(String(line));
        if (logBuf.length >= 80) flushGameLog();
        else if (!logTimer) logTimer = setTimeout(flushGameLog, 150);
      };
      checkCancel();
      launchPhase('构建启动参数', '正在生成 JVM 参数与 classpath', 70);
      const startedAt = Date.now();
      const result = launchMod.launchGame(
        {
          versionId,
          gameDir: config.get('gameDir'),
          isolation: eff.isolation,
          account: acc,
          authlibJar,
          javaPath,
          maxMemory: eff.maxMemory,
          windowWidth: eff.windowWidth,
          windowHeight: eff.windowHeight,
          fullscreen: eff.fullscreen,
          extraJvmArgs: eff.extraJvmArgs,
          extraGameArgs: eff.extraGameArgs,
          serverAddress: eff.serverAddress,
          optimizeMem: eff.optimizeMem,
          launcherBrand: eff.launcherBrand,
          gameTitle: eff.gameTitle,
        },
        {
          onLog: pushGameLog,
          onExit: (code, err, signal) => {
            flushGameLog();
            const exitCode = Number.isInteger(code) ? code : -1;
            if (spawnedProc) {
              launchGate.clearRunning(session);
              if (runningGame === spawnedProc) {
                runningGame = null;
                runningVersionId = null;
              }
              logInfo('launch', '游戏进程已退出', { versionId, pid: spawnedProc.pid, code: exitCode, signal: signal || '' });
            }
            send('launch:exit', {
              versionId,
              code: exitCode,
              signal: signal || '',
              startedAt,
              stopped: stopRequestedPid === spawnedProc.pid,
            });
            if (stopRequestedPid === spawnedProc.pid) stopRequestedPid = null;
          },
        }
      );
      spawnedProc = result.proc;
      if (!launchGate.markRunning(session, result.proc)) {
        try { result.proc.kill(); } catch {}
        checkCancel();
        throw new Error('启动状态已变化，请重试');
      }
      runningGame = result.proc;
      runningVersionId = versionId;
      stopRequestedPid = null;
      started = true;
      logInfo('launch', '游戏进程已启动', { versionId, pid: result.proc.pid, logFile: result.logFile });
      launchPhase('启动游戏进程', '正在等待游戏窗口', 92);
      config.set({ version: versionId, account: acc.id, versionList: touchVersion(versionId) });
      const priority = config.get('processPriority');
      if (priority === 'high' || priority === 'low') {
        try {
          os.setPriority(result.proc.pid, priority === 'high' ? os.constants.priority.PRIORITY_HIGH : os.constants.priority.PRIORITY_LOW);
        } catch {}
      }
      const visibility = config.get('launcherVisibility');
      if (visibility === 'minimize' && win) setTimeout(() => { try { win.minimize(); } catch {} }, 800);
      else if (visibility === 'close' && win) setTimeout(() => { try { win.close(); } catch {} }, 1200);
      return { ok: true, pid: result.proc.pid, logFile: result.logFile, command: result.built.full };
    } catch (err) {
      // 启动前失败由 IPC reject 回到渲染层处理；只清理本次流程自己的状态，避免误伤已启动的游戏
      let outErr = err;
      if (err && (err.code === 'TASK_CANCELLED' || session.isCancelled())) {
        // 下载层取消、账号续期取消或本次启动取消统一转成启动取消文案，渲染层据此显示“已取消启动”
        session.cancel();
        outErr = new Error(session.reason);
        outErr.code = 'LAUNCH_CANCELLED';
      }
      if (!started && (!launchGate.running || launchGate.running.session === session)) {
        runningGame = null;
        runningVersionId = null;
      }
      if (outErr && outErr.code === 'LAUNCH_CANCELLED') {
        logInfo('launch', '启动已取消', { versionId, reason: outErr.message });
      } else {
        logEvent('error', 'launch', '启动失败', { versionId, error: String((outErr && outErr.message) || outErr) });
      }
      throw outErr;
    } finally {
      session.finish();
    }
  });

  handle('launch:stop', () => {
    const session = launchGate.active;
    if (session) session.cancel('已取消启动');
    if (!runningGame) return { ok: true, cancelled: true };
    logInfo('launch', '请求停止游戏', { versionId: runningVersionId, pid: runningGame.pid });
    stopRequestedPid = runningGame.pid;
    try {
      runningGame.kill();
    } catch {}
    return { ok: true };
  });
  handle('launch:status', () => ({
    running: !!runningGame,
    starting: !!launchGate.active,
    versionId: runningVersionId || (launchGate.active && launchGate.active.versionId) || null,
  }));

  // —— 账号 ——
  handle('accounts:list', () => publicAccounts());
  handle('accounts:addOffline', (e, name) => {
    const acc = accounts.addOffline(name);
    const list = config.get('accounts').filter((a) => a.id !== acc.id);
    list.push(acc);
    saveConfigPatch({ accounts: list, account: acc.id });
    return publicAccount(acc);
  });
  handle('accounts:authlib', async (e, payload) => {
    const requestId = String((payload && payload.requestId) || '').trim();
    pruneCancelledAuthlibRequests();
    if (requestId && cancelledAuthlibRequests.has(requestId)) {
      cancelledAuthlibRequests.delete(requestId);
      return { cancelled: true };
    }
    const controller = requestId ? new AbortController() : null;
    if (requestId) activeAuthlibRequests.set(requestId, controller);
    try {
      const acc = await accounts.loginAuthlib(payload, controller ? { signal: controller.signal } : undefined);
      if (requestId && (controller.signal.aborted || cancelledAuthlibRequests.has(requestId))) {
        cancelledAuthlibRequests.delete(requestId);
        return { cancelled: true };
      }
      if (requestId) cancelledAuthlibRequests.delete(requestId);
      const list = config.get('accounts').filter((a) => a.id !== acc.id);
      list.push(acc);
      saveConfigPatch({ accounts: list, account: acc.id });
      return publicAccount(acc);
    } catch (err) {
      if (requestId && (controller.signal.aborted || cancelledAuthlibRequests.has(requestId))) {
        cancelledAuthlibRequests.delete(requestId);
        return { cancelled: true };
      }
      throw err;
    } finally {
      if (requestId) activeAuthlibRequests.delete(requestId);
    }
  });
  handle('accounts:authlibCancel', (e, requestId) => {
    const id = String(requestId || '').trim();
    if (!id) return { ok: false };
    pruneCancelledAuthlibRequests();
    cancelledAuthlibRequests.set(id, Date.now());
    const controller = activeAuthlibRequests.get(id);
    if (controller) {
      try { controller.abort(); } catch {}
    }
    return { ok: true };
  });
  handle('accounts:remove', (e, id) => {
    const current = config.get('account');
    const list = config.get('accounts').filter((a) => a.id !== id);
    const still = list.some((a) => a.id === current) ? current : list[0] ? list[0].id : '';
    saveConfigPatch({ accounts: list, account: still });
    return publicAccounts();
  });
  handle('accounts:msaStart', async () => {
    pruneCancelledMsaFlows();
    return accounts.startMicrosoft(config.get('msClientId'));
  });
  handle('accounts:msaCancel', (e, deviceCode) => {
    const code = String(deviceCode || '').trim();
    if (!code) return { ok: false };
    pruneCancelledMsaFlows();
    cancelledMsaFlows.set(code, Date.now());
    return { ok: true };
  });
  handle('accounts:msaPoll', async (e, deviceCode) => {
    const code = String(deviceCode || '').trim();
    if (code && cancelledMsaFlows.has(code)) {
      cancelledMsaFlows.delete(code);
      return { cancelled: true };
    }
    const acc = await accounts.pollMicrosoft(config.get('msClientId'), deviceCode);
    if (acc.pending) {
      if (code && cancelledMsaFlows.has(code)) {
        cancelledMsaFlows.delete(code);
        return { cancelled: true };
      }
      return acc;
    }
    if (code && cancelledMsaFlows.has(code)) {
      cancelledMsaFlows.delete(code);
      return { cancelled: true };
    }
    if (code) cancelledMsaFlows.delete(code);
    const list = config.get('accounts').filter((a) => a.id !== acc.id);
    list.push(acc);
    saveConfigPatch({ accounts: list, account: acc.id });
    return publicAccount(acc);
  });
  handle('accounts:select', (e, id) => {
    saveConfigPatch({ account: id });
    return id;
  });

  // —— Modrinth ——
  handle('modrinth:search', async (e, opts) => modrinth.search(opts));
  handle('modrinth:versions', async (e, id, opts) => modrinth.getVersions(id, opts));
  handle('modrinth:install', async (e, payload) => {
    const task = makeTask('mod', `下载 ${payload.title || 'Mod'}`);
    try {
      const targetVersion = payload.versionId || config.get('version');
      const r = await modrinth.installProject({
        ...payload,
        gameDir: config.get('gameDir'),
        mirror: installMirror(),
        versionId: targetVersion,
        isolation: effectiveLaunch(targetVersion).isolation,
        onProgress: task.onProgress,
      });
      task.done({ success: true, file: r.file });
      return { ok: true, file: r.file, dependencies: r.dependencies || [] };
    } catch (err) {
      task.done({ success: false, error: String(err.message || err) });
      return { ok: false, error: String(err.message || err) };
    }
  });
  // —— 游玩辅助 · 彗星端 Star Moon（只用官方直链） ——
  handle('starmoon:list', async () => starmoon.list());
  handle('starmoon:install', async (e, payload = {}) => {
    const targetVersion = payload.versionId || config.get('version');
    const task = makeTask('mod', `下载彗星端 Star Moon ${payload.mcVersion || ''}`.trim());
    try {
      if (!targetVersion) throw new Error('请先选择一个游戏版本，再下载彗星端');
      const gameDir = config.get('gameDir');
      // 主进程兜底校验：即使渲染层状态过期或被绕过，也只允许把当前 Fabric 版本对应的官方包放进它的 mods
      let merged;
      try {
        merged = versionMod.mergeVersionJson(targetVersion, gameDir);
      } catch (err) {
        throw new Error(`无法读取版本「${targetVersion}」：${(err && err.message) || err}`);
      }
      const loader = versionMod.detectLoader(merged, targetVersion) || (merged.inheritsFrom ? versionMod.detectLoader(null, merged.inheritsFrom) : '');
      if (!/fabric/i.test(loader || '')) {
        throw new Error(`当前版本「${targetVersion}」不是 Fabric 版本，彗星端需要 Fabric 加载器`);
      }
      const mcVersion = String(payload.mcVersion || '').trim();
      const baseGame = versionMod.baseVersionId(targetVersion, gameDir);
      if (!mcVersion || mcVersion !== baseGame) {
        throw new Error(`彗星端版本不匹配：当前版本是 Minecraft ${baseGame}，不能下载 Minecraft ${mcVersion || '（未指定）'} 的包`);
      }
      if (!starmoon.resolve(mcVersion)) {
        throw new Error(`没有找到 Minecraft ${mcVersion} 对应的彗星端`);
      }
      const r = await starmoon.install({
        mcVersion,
        gameDir,
        versionId: targetVersion,
        isolation: effectiveLaunch(targetVersion).isolation,
        onProgress: task.onProgress,
      });
      task.done({ success: true, file: r.fileName });
      return { ...r, versionId: targetVersion };
    } catch (err) {
      const msg = String((err && err.message) || err);
      task.done({ success: false, error: msg });
      return { ok: false, error: msg };
    }
  });
  handle('modrinth:installPackProject', async (e, payload) => {
    const task = makeTask('modpack', `安装整合包 ${payload.title || ''}`.trim());
    try {
      const resolveJava = (mcVersion) => ensureJavaForVersion(mcVersion, task);
      const r = await modrinth.installPackProject({
        ...payload,
        gameDir: config.get('gameDir'),
        mirror: config.get('mirror'),
        resolveJava,
        manifest: manifestCache ? manifestCache.data : undefined,
        onProgress: task.onProgress,
        onLog: task.log,
      });
      const isolationWarning = markPackIsolated(r.id);
      const warning = packInstallWarning(r, isolationWarning);
      task.done({ success: true, id: r.id, ...(warning ? { warning } : {}) });
      return {
        ok: true,
        id: r.id,
        ...(r.assetFailures ? { assetFailures: r.assetFailures } : {}),
        ...(isolationWarning ? { isolationWarning } : {}),
        ...(warning ? { warning } : {}),
      };
    } catch (err) {
      task.done({ success: false, error: String(err.message || err) });
      return { ok: false, error: String(err.message || err) };
    }
  });
  handle('versions:exportPack', async (e, id, name) => {
    try {
      const versionId = id || config.get('version');
      return packexport.exportPack({
        gameDir: config.get('gameDir'),
        versionId,
        name,
        isolation: effectiveLaunch(versionId).isolation,
      });
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });

  handle('update:check', async () => {
    try {
      const info = await updater.check(config.get('updateManifestUrl') || updater.DEFAULT_MANIFEST_URL, app.getVersion());
      logInfo('update', '检查启动器更新', { current: info.current, latest: info.version, hasUpdate: info.hasUpdate });
      return { ok: true, ...info };
    } catch (err) {
      logEvent('error', 'update', '检查启动器更新失败', { error: String(err.message || err) });
      return { ok: false, error: String(err.message || err) };
    }
  });
  handle('update:download', async (e, info) => {
    const task = makeTask('update', `下载启动器 ${info && info.version ? info.version : ''}`.trim());
    try {
      const dir = path.join(config.root, 'updates');
      const r = await updater.downloadUpdate(info, dir, (current, total) =>
        task.onProgress({ current, total, detail: '正在下载启动器更新包' })
      );
      logInfo('update', '启动器更新包下载完成', { version: info && info.version, size: r.size });
      task.done({ success: true });
      return { ok: true, file: r.file, size: r.size };
    } catch (err) {
      logEvent('error', 'update', '下载启动器更新包失败', { version: info && info.version, error: String(err.message || err) });
      task.done({ success: false, error: String(err.message || err) });
      return { ok: false, error: String(err.message || err) };
    }
  });
  handle('update:install', async (e, info) => {
    const task = makeTask('update', `安装启动器 ${info && info.version ? info.version : ''}`.trim());
    try {
      const r = await updater.installUpdate(info, {
        downloadDir: path.join(config.root, 'updates'),
        appDir: path.dirname(process.execPath),
        exePath: process.execPath,
        parentPid: process.pid,
        isPackaged: app.isPackaged,
        onProgress: (current, total) =>
          task.onProgress({ current, total, detail: '正在下载并准备更新包' }),
      });
      logInfo('update', '启动器更新已准备安装', { version: info && info.version });
      task.done({ success: true });
      // 先让 IPC 应答回到界面，再退出让 PowerShell 替换文件
      setTimeout(() => app.quit(), 900);
      return { ok: true, ...r };
    } catch (err) {
      logEvent('error', 'update', '安装启动器更新失败', { version: info && info.version, error: String(err.message || err) });
      task.done({ success: false, error: String(err.message || err) });
      return { ok: false, error: String(err.message || err) };
    }
  });
  handle('update:openDir', async () => {
    const dir = path.join(config.root, 'updates');
    await fsp.mkdir(dir, { recursive: true });
    await openDirectoryChecked(dir, { missing: '更新目录不存在' });
    return { ok: true };
  });

  handle('ai:chat', async (e, payload) => {
    try {
      if (config.get('aiEnabled') === false) throw new Error('在线 AI 已在设置中关闭');
      const r = await ai.chat({
        baseUrl: config.get('aiBaseUrl'),
        apiKey: config.get('aiApiKey'),
        model: config.get('aiModel'),
        messages: payload && payload.messages,
        context: payload && payload.context,
        temperature: config.get('aiTemperature'),
      });
      return { ok: true, ...r };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });
  handle('ai:chatStream', async (event, payload) => {
    const id = String((payload && payload.id) || `${Date.now()}-${Math.random().toString(36).slice(2)}`);
    const send = (data) => {
      try {
        if (!event.sender.isDestroyed()) event.sender.send('ai:stream', { id, ...data });
      } catch {}
    };
    try {
      if (config.get('aiEnabled') === false) throw new Error('在线 AI 已在设置中关闭');
      const r = await ai.chatStream({
        baseUrl: config.get('aiBaseUrl'),
        apiKey: config.get('aiApiKey'),
        model: config.get('aiModel'),
        messages: payload && payload.messages,
        context: payload && payload.context,
        temperature: config.get('aiTemperature'),
        onDelta: (delta) => send({ delta }),
      });
      send({ done: true, ok: true, text: r.text, model: r.model });
      return { ok: true, done: true, ...r };
    } catch (err) {
      const error = String(err.message || err);
      send({ done: true, ok: false, error });
      return { ok: false, done: true, error };
    }
  });
  handle('ai:models', async () => {
    try {
      const models = await ai.listModels({
        baseUrl: config.get('aiBaseUrl'),
        apiKey: config.get('aiApiKey'),
      });
      return { ok: true, models };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });
  handle('ai:test', async () => {
    try {
      const r = await ai.test({
        baseUrl: config.get('aiBaseUrl'),
        apiKey: config.get('aiApiKey'),
        model: config.get('aiModel'),
      });
      return { ok: true, ...r };
    } catch (err) {
      return { ok: false, error: String(err.message || err) };
    }
  });

  handle('optifine:list', async (e, mcVersion) => {
    try {
      return { ok: true, versions: await optifine.listVersions(mcVersion || '') };
    } catch (err) {
      return { ok: false, error: String(err.message || err), versions: [] };
    }
  });
  handle('optifine:install', async (e, payload) => {
    const task = makeTask('game', `安装 OptiFine ${payload.edition || ''}`.trim());
    try {
      const runtime = await resolveJavaForVersion(payload.mcVersion, task);
      const r = await optifine.installOptiFine({
        ...payload,
        gameDir: config.get('gameDir'),
        mirror: config.get('mirror'),
        manifest: manifestCache ? manifestCache.data : undefined,
        javaPath: runtime.path,
        javaMajor: runtime.major,
        onProgress: task.onProgress,
        onLog: task.log,
      });
      const warning = r.assetFailures ? `${r.assetFailures}/${r.assetTotal || r.assetFailures} 个资源文件未下载成功，可在版本菜单执行「修复」补全` : '';
      task.done({ success: true, id: r.id, ...(warning ? { warning } : {}) });
      return { ok: true, id: r.id, ...(r.assetFailures ? { assetFailures: r.assetFailures, warning } : {}) };
    } catch (err) {
      task.done({ success: false, error: String(err.message || err) });
      return { ok: false, error: String(err.message || err) };
    }
  });
  handle('quilt:list', async (e, gameVersion) => {
    try {
      return { ok: true, versions: await quilt.listLoaders(gameVersion) };
    } catch (err) {
      return { ok: false, error: String(err.message || err), versions: [] };
    }
  });
  handle('quilt:install', async (e, payload) => {
    const task = makeTask('game', `安装 Quilt ${payload.loaderVersion || ''}`.trim());
    try {
      const r = await quilt.installQuilt({
        ...payload,
        gameDir: config.get('gameDir'),
        mirror: config.get('mirror'),
        manifest: manifestCache ? manifestCache.data : undefined,
        onProgress: task.onProgress,
      });
      const warning = r.assetFailures ? `${r.assetFailures}/${r.assetTotal || r.assetFailures} 个资源文件未下载成功，可在版本菜单执行「修复」补全` : '';
      task.done({ success: true, id: r.id, ...(warning ? { warning } : {}) });
      return { ok: true, id: r.id, ...(r.assetFailures ? { assetFailures: r.assetFailures, warning } : {}) };
    } catch (err) {
      task.done({ success: false, error: String(err.message || err) });
      return { ok: false, error: String(err.message || err) };
    }
  });

  handle('curseforge:search', async (e, opts) => {
    try {
      return await curseforge.search({ ...(opts || {}), key: config.get('curseForgeApiKey') });
    } catch (err) {
      return { ok: false, error: String(err.message || err), hits: [] };
    }
  });
  handle('curseforge:install', async (e, payload) => {
    const task = makeTask('mod', `下载 ${payload.title || 'CurseForge Mod'}`);
    try {
      const targetVersion = payload.versionId || config.get('version');
      const r = await curseforge.installProject({
        ...payload,
        key: config.get('curseForgeApiKey'),
        gameDir: config.get('gameDir'),
        versionId: targetVersion,
        isolation: effectiveLaunch(targetVersion).isolation,
        onProgress: task.onProgress,
        onLog: task.log,
      });
      task.done({ success: true, file: r.file });
      return { ok: true, file: r.file, dependencies: r.dependencies || [] };
    } catch (err) {
      task.done({ success: false, error: String(err.message || err) });
      return { ok: false, error: String(err.message || err) };
    }
  });
  handle('curseforge:installPack', async (e, filePath) => {
    const task = makeTask('modpack', '安装 CurseForge 整合包');
    try {
      const resolveJava = (mcVersion) => ensureJavaForVersion(mcVersion, task);
      const r = await curseforge.installPack({
        key: config.get('curseForgeApiKey'),
        filePath,
        gameDir: config.get('gameDir'),
        mirror: config.get('mirror'),
        resolveJava,
        manifest: manifestCache ? manifestCache.data : undefined,
        onProgress: task.onProgress,
        onLog: task.log,
      });
      const isolationWarning = markPackIsolated(r.id);
      const warning = packInstallWarning(r, isolationWarning);
      task.done({ success: true, id: r.id, ...(warning ? { warning } : {}) });
      return {
        ok: true,
        id: r.id,
        ...(r.assetFailures ? { assetFailures: r.assetFailures } : {}),
        ...(isolationWarning ? { isolationWarning } : {}),
        ...(warning ? { warning } : {}),
      };
    } catch (err) {
      task.done({ success: false, error: String(err.message || err) });
      return { ok: false, error: String(err.message || err) };
    }
  });
  handle('curseforge:installPackProject', async (e, payload) => {
    const task = makeTask('modpack', `安装 CurseForge 整合包 ${payload.title || ''}`.trim());
    try {
      const resolveJava = (mcVersion) => ensureJavaForVersion(mcVersion, task);
      const r = await curseforge.installPackProject({
        ...payload,
        key: config.get('curseForgeApiKey'),
        gameDir: config.get('gameDir'),
        mirror: config.get('mirror'),
        resolveJava,
        manifest: manifestCache ? manifestCache.data : undefined,
        onProgress: task.onProgress,
        onLog: task.log,
      });
      const isolationWarning = markPackIsolated(r.id);
      const warning = packInstallWarning(r, isolationWarning);
      task.done({ success: true, id: r.id, ...(warning ? { warning } : {}) });
      return {
        ok: true,
        id: r.id,
        ...(r.assetFailures ? { assetFailures: r.assetFailures } : {}),
        ...(isolationWarning ? { isolationWarning } : {}),
        ...(warning ? { warning } : {}),
      };
    } catch (err) {
      task.done({ success: false, error: String(err.message || err) });
      return { ok: false, error: String(err.message || err) };
    }
  });

  handle('install:pack', async (e, filePath) => {
    const task = makeTask('modpack', '安装整合包');
    try {
      const AdmZip = getAdmZip();
      const zip = new AdmZip(filePath);
      const isCurse = !!zip.getEntry('manifest.json');
      const resolveJava = (mcVersion) => ensureJavaForVersion(mcVersion, task);
      const common = {
        filePath,
        gameDir: config.get('gameDir'),
        mirror: config.get('mirror'),
        resolveJava,
        manifest: manifestCache ? manifestCache.data : undefined,
        onProgress: task.onProgress,
        onLog: task.log,
      };
      const r = isCurse
        ? await curseforge.installPack({ ...common, key: config.get('curseForgeApiKey') })
        : await modrinth.installModpack(common);
      const isolationWarning = markPackIsolated(r.id);
      const warning = packInstallWarning(r, isolationWarning);
      task.done({ success: true, id: r.id, ...(warning ? { warning } : {}) });
      return {
        ok: true,
        id: r.id,
        source: isCurse ? 'curseforge' : 'modrinth',
        ...(r.assetFailures ? { assetFailures: r.assetFailures } : {}),
        ...(isolationWarning ? { isolationWarning } : {}),
        ...(warning ? { warning } : {}),
      };
    } catch (err) {
      task.done({ success: false, error: String(err.message || err) });
      return { ok: false, error: String(err.message || err) };
    }
  });

  handle('pack:choose', async () => {
    const r = await dialog.showOpenDialog(win, {
      properties: ['openFile'],
      filters: [{ name: '整合包', extensions: ['mrpack', 'zip'] }],
    });
    return r.canceled ? '' : r.filePaths[0];
  });

  // —— 联机 ——
  async function lanReadyResult(scanner) {
    const raw = scanner && scanner.ready ? await scanner.ready : null;
    const ports = (raw && raw.ports) || (scanner && scanner.ports) || [];
    const boundPorts = (raw && raw.boundPorts) || ports;
    return {
      ok: true,
      ports,
      boundPorts,
      errors: (raw && raw.errors) || [],
      warnings: (raw && raw.warnings) || [],
    };
  }
  handle('lan:start', async () => {
    if (config.get('lanEnabled') === false) {
      return { ok: false, error: '局域网发现在设置中被关闭，可在 设置 → 联机 中重新开启' };
    }
    if (lanScanner) {
      const sc = lanScanner;
      try {
        return await lanReadyResult(sc);
      } catch (e) {
        if (lanScanner === sc) {
          lanScanner = null;
          try { sc.close(); } catch {}
        }
        return { ok: false, error: String((e && e.message) || e || '无法开始监听局域网广播') };
      }
    }
    let sc = null;
    sc = lanscan.startLanScan((server) => send('lan:server', server), {
      port: config.get('lanPort'),
      onStatus: (status) => {
        // 只转发当前仍有效的监听实例，避免用户已停止/重启后旧 socket 的晚到事件覆盖新状态
        if (!sc || lanScanner !== sc) return;
        const notes = ((status && status.errors) || []).concat((status && status.warnings) || []);
        const active = !!(status && status.active);
        logWarn('lan', active ? '局域网监听状态变化' : '局域网监听意外中断', {
          active,
          boundPorts: (status && status.boundPorts) || [],
          detail: notes.join('；') || undefined,
        });
        send('lan:status', {
          ok: active,
          active,
          boundPorts: (status && status.boundPorts) || [],
          warning: notes.join('；'),
          error: active ? '' : (status && status.error) || notes.join('；') || '局域网监听意外中断',
        });
      },
    });
    lanScanner = sc;
    try {
      const res = await lanReadyResult(sc);
      if (res.errors.length || res.warnings.length) {
        logWarn('lan', '局域网监听已就绪但存在异常', {
          boundPorts: res.boundPorts,
          detail: res.errors.concat(res.warnings).join('；'),
        });
      }
      return res;
    } catch (e) {
      if (lanScanner === sc) lanScanner = null;
      try { sc.close(); } catch {}
      const error = String((e && e.message) || e || '无法开始监听局域网广播');
      logWarn('lan', '局域网监听启动失败', { ports: sc.ports || [], error });
      return { ok: false, error };
    }
  });
  handle('lan:stop', () => {
    if (lanScanner) {
      try { lanScanner.close(); } catch {}
      lanScanner = null;
    }
    return { ok: true };
  });

  // —— 其他 ——
  handle('open:external', (e, url) => openExternalChecked(url));
  handle('app:info', () => ({
    version: app.getVersion(),
    platform: process.platform,
    electron: process.versions.electron,
    node: process.versions.node,
    chrome: process.versions.chrome,
    home: app.getPath('home'),
    userData: app.getPath('userData'),
    totalMem: Math.round(require('os').totalmem() / 1024 / 1024),
    freeMem: Math.round(require('os').freemem() / 1024 / 1024),
    configNotice: config && config.recoveryNotice ? config.recoveryNotice() : '',
  }));
  handle('news:get', () => NEWS);

  // —— 存档管理（百宝箱）——
  const saveGameDir = () => config.get('gameDir');
  // 优先移入系统回收站；部分 Linux 挂载点 / 容器磁盘不支持，则退回游戏目录下的本地回收站
  const trashOrLocal = async (target, aliasRoots = []) => {
    // 条目是软链接别名时，移动别名指向的真实存档/截图并清理别名本身，
    // 同时清理同一存档/截图根下其他仍指向该真实目标的别名，避免留下悬空软链接。
    const entry = await trashMod.resolveTrashEntry(target);
    let peers = [];
    try {
      peers = await trashMod.findSymlinkAliases(aliasRoots, entry.source);
    } catch {}
    const aliases = [];
    const seenAliases = new Set();
    for (const p of [entry.alias, ...peers]) {
      if (!p) continue;
      const key = process.platform === 'win32' ? path.resolve(p).toLowerCase() : path.resolve(p);
      if (seenAliases.has(key)) continue;
      seenAliases.add(key);
      aliases.push(p);
    }
    let result;
    try {
      await shell.trashItem(entry.source);
      result = { ok: true, trashed: true };
    } catch (e) {
      const moved = await trashMod.moveToLocalTrash(saveGameDir(), entry.source);
      result = { ok: true, trashed: false, trashPath: moved.trashPath };
    }
    if (aliases.length) {
      const aliasErrors = [];
      const removed = [];
      for (const alias of aliases) {
        try {
          await trashMod.removeSymlinkAlias(alias);
          removed.push(alias);
        } catch (e) {
          aliasErrors.push(String((e && e.message) || e));
        }
      }
      result.isAlias = entry.isAlias;
      result.aliasesRemoved = removed.length;
      if (aliasErrors.length) {
        result.aliasRemoved = false;
        result.aliasError = aliasErrors[0] + (aliasErrors.length > 1 ? `（另有 ${aliasErrors.length - 1} 个别名清理失败）` : '');
      } else {
        result.aliasRemoved = true;
      }
    }
    return result;
  };
  handle('saves:list', async () => saves.listSaves(saveGameDir()));
  handle('saves:backups', async () => saves.listBackups(saveGameDir()));
  handle('saves:backup', async (e, dir) => saves.backupSave(saveGameDir(), dir));
  handle('saves:restore', async (e, file) => saves.importBackup(saveGameDir(), file));
  handle('saves:import', async () => {
    const r = await dialog.showOpenDialog(win, {
      title: '导入存档压缩包',
      properties: ['openFile'],
      filters: [{ name: '存档压缩包 (*.zip)', extensions: ['zip'] }],
    });
    if (r.canceled || !r.filePaths[0]) return { ok: false, canceled: true };
    return saves.importZip(saveGameDir(), r.filePaths[0]);
  });
  handle('saves:open', async (e, dir) => {
    const d = await saves.resolveSaveDir(saveGameDir(), dir);
    const err = await shell.openPath(d);
    return { ok: !err, error: err || '' };
  });
  handle('saves:delete', async (e, dir) => {
    const base = saveGameDir();
    const d = await saves.resolveSaveDir(base, dir);
    const aliasRoots = (await saves.saveRoots(base)).map((r) => r.dir);
    return trashOrLocal(d, aliasRoots);
  });
  handle('saves:backupOpenDir', async () => {
    const dir = await saves.ensureBackupDir(saveGameDir());
    await openDirectoryChecked(dir, { missing: '备份目录不存在' });
    return { ok: true, dir };
  });
  handle('saves:backupOpen', async (e, file) => {
    const f = await saves.resolveBackupFile(saveGameDir(), file);
    shell.showItemInFolder(f);
    return { ok: true };
  });
  handle('saves:backupDelete', async (e, file) => {
    const base = saveGameDir();
    const f = await saves.resolveBackupFile(base, file);
    const backupDir = await saves.listBackupDir(base);
    return trashOrLocal(f, [backupDir]);
  });

  // —— 截图管理（缩略图 / 大图预览用 Electron nativeImage 生成，返回 JPEG data URL）——
  const shotDataUrl = async (file, maxWidth, quality) => {
    const f = await screenshotsCore.resolveShotFile(saveGameDir(), file);
    const img = nativeImage.createFromPath(f);
    if (!img || img.isEmpty()) throw new Error('无法读取这张图片（文件可能已损坏）');
    const size = img.getSize();
    const out = size.width > maxWidth ? img.resize({ width: maxWidth, quality: 'good' }) : img;
    return { ok: true, dataUrl: 'data:image/jpeg;base64,' + out.toJPEG(quality).toString('base64') };
  };
  handle('screenshots:list', async () => screenshotsCore.listScreenshots(saveGameDir()));
  handle('screenshots:thumb', async (e, file) => shotDataUrl(file, 360, 80));
  handle('screenshots:view', async (e, file) => shotDataUrl(file, 1280, 86));
  handle('screenshots:delete', async (e, file) => {
    const base = saveGameDir();
    const f = await screenshotsCore.resolveShotFile(base, file);
    const aliasRoots = (await screenshotsCore.shotRoots(base)).map((r) => r.dir);
    return trashOrLocal(f, aliasRoots);
  });
  handle('screenshots:open', async (e, file) => {
    const f = await screenshotsCore.resolveShotFile(saveGameDir(), file);
    shell.showItemInFolder(f);
    return { ok: true };
  });
  handle('screenshots:openDir', async () => {
    const base = saveGameDir();
    const versionId = config.get('version') || '';
    let isolated = false;
    if (versionId) {
      try {
        isolated = effectiveLaunch(versionId).isolation === true;
      } catch {
        isolated = false;
      }
    }
    const dir = await screenshotsCore.ensureShotDir(base, versionId, isolated);
    await openDirectoryChecked(dir, { missing: '截图目录不存在' });
    return { ok: true, dir };
  });

  // —— 服务器列表 ——
  // 版本隔离开启时，游戏实际读写 versions/<id>/servers.dat，而不是全局 .minecraft/servers.dat
  const serversGameDir = () => {
    const base = config.get('gameDir');
    const versionId = config.get('version');
    if (!versionId) return base;
    try {
      return serversMod.serversGameDir(base, versionId, effectiveLaunch(versionId).isolation);
    } catch {
      return base;
    }
  };
  const serversContext = () => {
    const base = config.get('gameDir');
    const versionId = config.get('version') || '';
    const dir = serversGameDir();
    const file = serversMod.serversDatPath(dir);
    return {
      gameDir: dir,
      baseGameDir: base,
      versionId,
      isolated: path.resolve(dir) !== path.resolve(base),
      file,
      exists: fs.existsSync(file),
    };
  };
  handle('servers:context', () => serversContext());
  handle('servers:list', async () => serversMod.listServers(serversGameDir()));
  handle('servers:add', async (e, payload) => serversMod.addServer(serversGameDir(), payload || {}));
  handle('servers:update', async (e, { index, patch } = {}) => serversMod.updateServer(serversGameDir(), index, patch || {}));
  handle('servers:remove', async (e, index) => serversMod.removeServer(serversGameDir(), index));
  handle('servers:ping', async (e, address) => serversMod.pingServer(address));
}

/** 给版本安装器准备兼容 Java：优先手动配置/已安装/本机，缺 Java 时按版本要求自动下载 */
async function resolveJavaForVersion(versionId, task = null, settingsJava = config.get('javaPath')) {
  const pick = await java.pickJavaFor(versionId, config.get('gameDir'), settingsJava, config.root);
  if (pick.java) {
    return {
      path: pick.java.path,
      major: Number(pick.java.major) || Number(pick.required.major) || 0,
      java: pick.java,
      required: pick.required,
      installed: false,
    };
  }
  if (config.get('autoInstallJava') === false) {
    throw new Error(`缺少 Java ${pick.required.major}，请先在 设置 → 游戏 → Java 中安装`);
  }
  const major = pick.required.major;
  if (task) task.log(`未找到 Java ${major}，自动下载 Temurin JDK`);
  const installed = await java.installJava(major, {
    rootDir: config.root,
    onLog: task ? task.log : () => {},
    onProgress: (got, total) => {
      if (!task) return;
      task.onProgress({
        phase: 'java',
        title: `下载 Java ${major}`,
        detail: `${(got / 1048576).toFixed(0)} / ${(total / 1048576).toFixed(0)} MB`,
        current: got,
        total: total || got,
      });
    },
  });
  return {
    path: installed.path,
    major: Number(installed.major) || Number(major) || 0,
    java: installed,
    required: pick.required,
    installed: true,
  };
}

/** 给加载器安装器准备 Java 路径；没有就按版本要求直接下载，不再弹确认框 */
async function ensureJavaForVersion(versionId, task = null) {
  const r = await resolveJavaForVersion(versionId, task);
  return r.path;
}

/** 整合包强制版本隔离，否则下载到版本目录的 Mod 不会被加载。
 *  整合包本体此时已经解压完成，保存隔离设置失败只返回可展示的警告，不再让安装整体报失败。 */
function markPackIsolated(id) {
  // 必须先深拷贝：直接改 config.get 返回的对象会提前污染内存配置，导致 Config.set 失败回滚也保留未落盘的隔离标记
  const map = JSON.parse(JSON.stringify(config.get('versionSettings') || {}));
  map[id] = { ...(map[id] || {}), isolation: 'on' };
  try {
    saveConfigPatch({ versionSettings: map });
    return '';
  } catch (e) {
    const reason = String((e && e.message) || e || '未知错误');
    logEvent('warn', 'install', '整合包版本隔离设置保存失败', { id, error: reason });
    return `版本隔离设置保存失败（${reason}），请到版本设置中手动开启版本隔离，否则 Mod 可能不会加载`;
  }
}

/** 整合包安装成功后的非致命提示：隔离设置保存失败优先说明，其次列出资源文件下载失败数量 */
function packInstallWarning(r, isolationWarning) {
  const parts = [];
  if (isolationWarning) parts.push(isolationWarning);
  if (r && r.assetFailures) {
    parts.push(`${r.assetFailures}/${r.assetTotal || r.assetFailures} 个资源文件未下载成功，可在版本菜单执行「修复」补全`);
  }
  return parts.join('；');
}

async function ensureAccountToken(acc, opts = {}) {
  const { signal = null } = opts || {};
  if (!acc || acc.type !== 'msa') return acc;
  const expiresAt = Number(acc.expiresAt || 0);
  if (expiresAt && Date.now() < expiresAt - 5 * 60 * 1000) return acc;
  if (!acc.msRefreshToken) {
    if (!expiresAt || Date.now() >= expiresAt) throw new Error('微软登录已过期，请重新登录正版账号');
    return acc;
  }
  const fresh = await accounts.refreshMicrosoft(config.get('msClientId'), acc.msRefreshToken, { signal });
  if (signal && signal.aborted) {
    const err = new Error('已取消');
    err.name = 'AbortError';
    err.code = 'TASK_CANCELLED';
    throw err;
  }
  const list = (config.get('accounts') || []).map((a) => (a.id === acc.id ? fresh : a));
  config.set({ accounts: list, account: fresh.id });
  return fresh;
}

function currentAccount() {
  const list = config.get('accounts') || [];
  return list.find((a) => a.id === config.get('account')) || list[0] || null;
}

function touchVersion(id) {
  const list = (config.get('versionList') || []).filter((v) => v.id !== id);
  list.unshift({ id, at: Date.now() });
  return list.slice(0, 20);
}

const NEWS = [
  {
    id: 'n1',
    title: '内测提示',
    tag: '公告',
    date: '2026-11-21',
    body: '由于 StartPro 还在内测中，不少功能还没做完，所以请暂时不要发给其他人或者用于制作整合包哦！如果有什么建议，或者发现了 Bug，可以在「更多 → 反馈」中提交，也可以直接关闭右上角提示。',
  },
  {
    id: 'n2',
    title: '下载源可在设置中切换',
    tag: '提示',
    date: '2026-11-21',
    body: '若官方源速度较慢，可在 设置 → 启动器 → 下载源 切换为 BMCLAPI 镜像，依赖库与资源文件都会自动走镜像。',
  },
  {
    id: 'n3',
    title: '联机页支持局域网自动发现',
    tag: '功能',
    date: '2026-11-21',
    body: '在游戏中对局域网开放后，本启动器的「联机」页会自动监听到房间广播，双击即可复制地址进入。',
  },
];

process.on('uncaughtException', (err) => {
  console.error('[StartPro] uncaughtException', err);
  logEvent('error', 'app', 'uncaughtException', { error: redactText((err && err.stack) || String(err)) });
});

function migrateLegacyData() {
  try {
    const target = app.getPath('userData');
    const appData = app.getPath('appData');
    const newConf = path.join(target, 'config.json');
    if (fs.existsSync(newConf)) return;
    const roots = ['Pro Start', 'pro-start', 'StartPro', 'pcl2-remake'];
    for (const name of roots) {
      const legacy = path.join(appData, name);
      if (legacy === target) continue;
      const oldConf = path.join(legacy, 'config.json');
      if (!fs.existsSync(oldConf)) continue;
      fs.mkdirSync(target, { recursive: true });
      const parsed = JSON.parse(fs.readFileSync(oldConf, 'utf8'));
      for (const k of ['backgroundImage', 'backgroundMusic', 'skinFile', 'launcherIcon']) {
        if (typeof parsed[k] === 'string' && parsed[k].startsWith(legacy + path.sep)) {
          parsed[k] = path.join(target, parsed[k].slice(legacy.length + 1));
        }
      }
      if (parsed.customInfo === 'Pro Start' || parsed.customInfo === 'PS') parsed.customInfo = 'StartPro';
      fs.writeFileSync(newConf, JSON.stringify(parsed, null, 2), 'utf8');
      for (const sub of ['background', 'music', 'skin', 'icon']) {
        const src = path.join(legacy, sub);
        const dst = path.join(target, sub);
        if (fs.existsSync(src) && !fs.existsSync(dst)) {
          fs.cpSync(src, dst, { recursive: true });
        }
      }
      break;
    }
  } catch (e) {
    console.error('[StartPro] 迁移旧配置失败', e);
  }
}

function ensureDesktopShortcut() {
  if (process.platform !== 'win32') return;
  try {
    const desktop = app.getPath('desktop');
    // 快捷方式已存在且没有旧品牌残留时直接跳过：不再每次启动都拉起一次 PowerShell
    const lnkPath = path.join(desktop, 'StartPro Launcher.lnk');
    const legacyLeft = ['Pro Start.lnk', 'StartPro.lnk'].some((n) => fs.existsSync(path.join(desktop, n)));
    if (!legacyLeft && fs.existsSync(lnkPath)) return;
    const target = app.isPackaged ? process.execPath : path.join(__dirname, 'start.bat');
    const icon = app.isPackaged ? process.execPath : path.join(__dirname, 'renderer', 'assets', 'icon.ico');
    const work = app.isPackaged ? path.dirname(process.execPath) : __dirname;
    const q = (v) => "'" + String(v).replace(/'/g, "''") + "'";
    const script = `$ErrorActionPreference = 'SilentlyContinue'
$desktop = ${q(desktop)}
$target = ${q(target)}
$icon = ${q(icon)}
$work = ${q(work)}
foreach ($name in @('Pro Start.lnk', 'StartPro.lnk')) {
  $old = Join-Path $desktop $name
  if (Test-Path -LiteralPath $old) { Remove-Item -LiteralPath $old -Force }
}
$path = Join-Path $desktop 'StartPro Launcher.lnk'
$shell = New-Object -ComObject WScript.Shell
$lnk = $shell.CreateShortcut($path)
$lnk.TargetPath = $target
$lnk.WorkingDirectory = $work
$lnk.Description = 'StartPro Launcher (SPL) - Minecraft Launcher'
$lnk.IconLocation = "$icon,0"
$lnk.WindowStyle = 1
$lnk.Save()
`;
    const scriptPath = path.join(app.getPath('userData'), 'create-shortcut.ps1');
    fs.writeFileSync(scriptPath, script, 'utf8');
    execFile(resolveSystemExe('powershell'), ['-NoProfile', '-ExecutionPolicy', 'Bypass', '-File', scriptPath], { windowsHide: true }, () => {});
  } catch (e) {
    console.error('[StartPro] 创建桌面快捷方式失败', e);
  }
}

app.whenReady().then(() => {
  migrateLegacyData();
  config = new Config(app.getPath('userData'));
  launcherLog = createLogger({
    dir: path.join(config.root, 'logs'),
    level: config.get('logLevel'),
    maxBytes: 1024 * 1024,
    keep: 3,
  });
  logInfo('app', '启动器已启动', {
    version: app.getVersion ? app.getVersion() : APP_VERSION,
    platform: process.platform,
    arch: process.arch,
    electron: process.versions.electron || '',
    node: process.versions.node || '',
    userData: config.root,
    logLevel: launcherLog.level,
  });
  logDebug('app', '启动配置摘要', {
    gameDir: config.get('gameDir'),
    version: config.get('version') || '',
    mirror: config.get('mirror'),
    versionIsolation: config.get('versionIsolation'),
    maxMemory: config.get('maxMemory'),
    launcherSize: `${config.get('launcherWidth')}x${config.get('launcherHeight')}`,
    launcherPosition: config.get('launcherX') !== undefined && config.get('launcherY') !== undefined
      ? `${config.get('launcherX')},${config.get('launcherY')}` : '',
  });
  // 首次启动不接管已有的 .minecraft，使用独立的空游戏目录，
  // 避免新安装的启动器一打开就显示一堆历史版本。
  // 对从旧版本升级、但还没有选择过版本的配置，也做一次同样的迁移；
  // 已经选过版本的配置保持原游戏目录，避免影响现有存档。
  const defaultDir = path.join(os.homedir(), '.minecraft');
  const needsFreshDir = config.isNew || (!config.get('freshGameDirMigrated') && !config.get('version'));
  if (needsFreshDir && path.resolve(config.get('gameDir')) === path.resolve(defaultDir)) {
    const freshDir = path.join(app.getPath('userData'), 'game');
    fs.mkdirSync(freshDir, { recursive: true });
    config.set({ gameDir: freshDir, freshGameDirMigrated: true });
  } else if (config.get('freshGameDirMigrated') === undefined) {
    config.set({ freshGameDirMigrated: true });
  }
  registerIpc();
  createWindow();
  // 后台清理上次崩溃或清理失败留下的版本删除临时目录，不阻塞窗口显示；版本列表刷新时也会重试
  sweepStaleVersionDeletes(config.get('gameDir'));
  app.on('activate', () => {
    if (BrowserWindow.getAllWindows().length === 0) createWindow();
  });
});

app.on('before-quit', () => {
  logInfo('app', '启动器即将退出', { version: app.getVersion ? app.getVersion() : APP_VERSION });
});

app.on('window-all-closed', () => {
  if (lanScanner) lanScanner.close();
  if (process.platform !== 'darwin') app.quit();
});

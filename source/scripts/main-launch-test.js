'use strict';
/**
 * 主进程启动 IPC 集成回归（用最小 Electron/Java/Launch 桩加载真实 main.js）：
 * - 准备阶段并发 launch:start 被拒绝，第一个流程继续进行且可被取消
 * - 取消准备中的启动会让本次流程以“已取消启动”结束并释放门闩，下一次启动不受影响
 * - 自动安装 Java 期间取消启动：中止下载信号、任务面板标记已取消、启动被拒绝
 * - 运行进程归属与退出后的状态清理；启动/运行期间禁止删除、重命名、修复该版本
 * 运行：NODE_PATH=/tmp/tools/node_modules node scripts/main-launch-test.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const Module = require('module');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spl-main-launch-'));
const paths = {
  userData: path.join(tmp, 'userData'),
  appData: path.join(tmp, 'appData'),
  downloads: path.join(tmp, 'downloads'),
  desktop: path.join(tmp, 'desktop'),
  temp: path.join(tmp, 'temp'),
};
for (const p of Object.values(paths)) fs.mkdirSync(p, { recursive: true });
const gameDir = path.join(tmp, 'game');
fs.mkdirSync(gameDir, { recursive: true });
fs.mkdirSync(path.join(gameDir, 'versions', '1.0'), { recursive: true });
fs.writeFileSync(path.join(gameDir, 'versions', '1.0', '1.0.json'),
  JSON.stringify({ id: '1.0', type: 'release', mainClass: 'net.minecraft.client.main.Main' }), 'utf8');

const handlers = {};
const registeredChannels = [];
const sent = [];
const scenario = {
  pickMode: 'instant',
  pickResolve: null,
  installCalled: 0,
  installSignal: null,
  gameProcs: [],
  nextPid: 5000,
  refreshStub: false,
  refreshMode: 'hang',
  refreshCalled: 0,
  refreshSignals: [],
  javaTaskMode: false,
  javaTaskCalls: 0,
  detectedJavaPaths: [],
  openDialogPath: '',
  lanInstances: [],
  lanFailNext: null,
  lanWarnings: [],
  lanStatusHandler: null,
  starmoonCalls: [],
  modrinthPackCalls: [],
  modrinthPackResult: { id: 'PackStub' },
  modrinthPackResolvedJava: '',
  modrinthPackResolveArg: '',
  optifineCalls: [],
  pickJavaCalls: [],
  opacityCalls: [],
  iconCalls: [],
  emptyIcons: [],
  windows: [],
  displays: [{ id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1080 } }],
  appListeners: {},
  openedPaths: [],
  openPathError: '',
  openedExternal: [],
  openExternalError: '',
  trashFail: false,
  trashCalls: [],
};

class FakeWebContents {
  constructor() {
    this.listeners = {};
  }
  send(channel, payload) {
    sent.push({ channel, payload });
  }
  on(channel, fn) {
    (this.listeners[channel] || (this.listeners[channel] = [])).push(fn);
  }
  once() {}
  setWindowOpenHandler() {}
}
class FakeWindow {
  constructor(opts = {}) {
    this.opts = opts;
    this.webContents = new FakeWebContents();
    this.listeners = {};
    this.x = Number.isFinite(opts.x) ? opts.x : 0;
    this.y = Number.isFinite(opts.y) ? opts.y : 0;
    this.size = [opts.width || 1024, opts.height || 640];
    this.maximized = false;
    this.fullscreen = false;
    this.minimized = false;
    this.destroyed = false;
    scenario.windows.push(this);
  }
  loadFile() {}
  setOpacity(v) {
    this.opacity = v;
    scenario.opacityCalls.push(v);
  }
  setIcon(img) {
    this.icon = img;
    scenario.iconCalls.push(img);
  }
  once() {}
  on(evt, fn) {
    (this.listeners[evt] || (this.listeners[evt] = [])).push(fn);
  }
  removeListener(evt, fn) {
    if (this.listeners[evt]) this.listeners[evt] = this.listeners[evt].filter((x) => x !== fn);
  }
  emit(evt, ...args) {
    for (const fn of [...(this.listeners[evt] || [])]) fn(...args);
  }
  getNormalBounds() {
    return { x: this.x, y: this.y, width: this.size[0], height: this.size[1] };
  }
  getBounds() {
    return this.getNormalBounds();
  }
  getPosition() {
    return [this.x, this.y];
  }
  getSize() {
    return [...this.size];
  }
  isDestroyed() {
    return this.destroyed;
  }
  show() {}
  focus() {}
  restore() {}
  isMinimized() {
    return this.minimized;
  }
  isFullScreen() {
    return this.fullscreen;
  }
  minimize() {}
  close() {}
  isMaximized() {
    return this.maximized;
  }
  maximize() {}
  unmaximize() {}
  setBackgroundColor() {}
  static getAllWindows() {
    return [];
  }
}
const app = {
  setName() {},
  requestSingleInstanceLock: () => true,
  on(evt, fn) {
    (scenario.appListeners[evt] || (scenario.appListeners[evt] = [])).push(fn);
  },
  once() {},
  whenReady: () => Promise.resolve(),
  getPath: (name) => paths[name] || tmp,
  quit() {},
  isPackaged: false,
};
const electronStub = {
  app,
  BrowserWindow: FakeWindow,
  ipcMain: {
    handle: (channel, fn) => {
      // 与真实 Electron 一致：同一通道重复调用 ipcMain.handle 会直接抛错，导致启动阶段失败
      if (Object.prototype.hasOwnProperty.call(handlers, channel)) {
        throw new Error(`Attempted to register a second handler for '${channel}'`);
      }
      registeredChannels.push(channel);
      handlers[channel] = fn;
    },
    on() {},
  },
  shell: {
    openExternal: async (url) => {
      scenario.openedExternal.push(url);
      if (scenario.openExternalError) throw new Error(scenario.openExternalError);
    },
    openPath: async (p) => { scenario.openedPaths.push(p); return scenario.openPathError || ''; },
    trashItem: async (p) => {
      scenario.trashCalls.push(p);
      if (scenario.trashFail) throw new Error('系统回收站不可用');
      // 模拟真实系统回收站：成功时把目标移出原位置
      fs.rmSync(p, { recursive: true, force: true });
    },
  },
  dialog: {
    showSaveDialog: async () => (scenario.saveDialogPath ? { canceled: false, filePath: scenario.saveDialogPath } : { canceled: true }),
    showOpenDialog: async () => (scenario.openDialogPath ? { canceled: false, filePaths: [scenario.openDialogPath] } : { canceled: true, filePaths: [] }),
  },
  nativeImage: {
    createFromPath: (file) => ({
      filePath: file,
      isEmpty: () => (scenario.emptyIcons || []).includes(file),
    }),
  },
  clipboard: { writeText: (text) => { scenario.clipboardText = text; } },
  screen: {
    getAllDisplays: () => scenario.displays,
    getPrimaryDisplay: () => scenario.displays[0] || null,
  },
};

const launchStub = {
  splitArgLine: (v) => String(v || '').split(/\s+/).filter(Boolean),
  defaultMemory: () => 2048,
  checkLaunchFiles: () => ({ ok: true, missingClient: false, missingLibraries: [], totalLibraries: 0 }),
  launchGame(opts, hooks) {
    const proc = {
      pid: scenario.nextPid++,
      killed: false,
      kill() {
        if (this.killed) return;
        this.killed = true;
        setImmediate(() => hooks.onExit && hooks.onExit(0));
      },
    };
    scenario.gameProcs.push({ proc, opts, hooks });
    return { proc, logFile: path.join(tmp, 'fake.log'), built: { full: 'java -cp fake Main' } };
  },
  invalidateJavaCache() {},
  probeJava: async () => null,
  detectJavaList: async () => scenario.detectedJavaPaths.map((p) => ({ path: p, major: 21 })),
  javaFits: () => false,
  offlineUuid: () => '00000000-0000-0000-0000-000000000000',
  parseServerAddress: require('../core/launch').parseServerAddress,
};
const javaStub = {
  pickJavaFor: async (versionId, gameDir, settingsJava, rootDir) => {
    scenario.pickJavaCalls.push({ versionId, gameDir, settingsJava, rootDir });
    if (scenario.pickMode === 'defer') {
      await new Promise((resolve, reject) => {
        scenario.pickResolve = resolve;
        scenario.pickReject = reject;
      });
      return { java: null, required: { major: 21 } };
    }
    if (scenario.pickMode === 'needJava') return { java: null, required: { major: 21 } };
    return { java: { path: '/fake/java', major: 21 }, required: { major: 21 } };
  },
  installJava: async (major, opts) => {
    scenario.installCalled++;
    scenario.installSignal = opts.signal;
    if (scenario.javaTaskMode) {
      scenario.javaTaskCalls++;
      return await new Promise((resolve, reject) => {
        const started = Date.now();
        const timer = setInterval(() => {
          if (net.isCancelled()) {
            clearInterval(timer);
            const err = new Error('已取消');
            err.name = 'AbortError';
            err.code = 'TASK_CANCELLED';
            reject(err);
          } else if (Date.now() - started >= 180) {
            clearInterval(timer);
            resolve({ path: `/fake/java-${major}`, major, version: `fake-${major}`, cached: false });
          }
        }, 10);
      });
    }
    return await new Promise((resolve, reject) => {
      const onAbort = () => {
        const err = new Error('已取消');
        err.name = 'AbortError';
        err.code = 'TASK_CANCELLED';
        setTimeout(() => reject(err), 20);
      };
      if (opts.signal && opts.signal.aborted) return onAbort();
      if (opts.signal) opts.signal.addEventListener('abort', onAbort, { once: true });
      scenario.installResolve = resolve;
    });
  },
  javaCatalog: async () => [],
  requiredJava: async () => ({ major: 21 }),
};
const origLoad = Module._load;
const mainFile = path.resolve(__dirname, '..', 'main.js');
const lanscanStub = {
  startLanScan(onServer, opts = {}) {
    const port = opts && typeof opts === 'object' ? opts.port : opts;
    const fail = scenario.lanFailNext;
    scenario.lanFailNext = null;
    const ready = fail
      ? Promise.reject(Object.assign(new Error(fail.message || 'bind failed'), { code: fail.code || 'LAN_BIND_FAILED' }))
      : Promise.resolve({ ports: [port], boundPorts: [port], errors: [], warnings: scenario.lanWarnings || [], active: true, closed: false });
    const inst = {
      ports: [port],
      ready,
      closed: false,
      close() { this.closed = true; },
    };
    if (opts && typeof opts === 'object' && typeof opts.onStatus === 'function') scenario.lanStatusHandler = opts.onStatus;
    scenario.lanInstances.push(inst);
    return inst;
  },
};
const starmoonStub = {
  list: () => [],
  resolve: (mcVersion) => {
    const supported = new Set(['1.21.4', '1.20.1']);
    return supported.has(String(mcVersion || '')) ? { mc: String(mcVersion), pkg: String(mcVersion), build: `${mcVersion}-stub` } : null;
  },
  install: async (opts = {}) => {
    scenario.starmoonCalls.push({ ...opts });
    return {
      ok: true,
      fileName: `star-moon-${opts.mcVersion}.jar`,
      file: path.join(opts.gameDir || '', 'mods', `star-moon-${opts.mcVersion}.jar`),
      mcVersion: String(opts.mcVersion), pkg: String(opts.mcVersion), build: `${opts.mcVersion}-stub`,
      size: 4320227, cached: false, removed: [], url: 'https://example.invalid/star-moon.jar',
    };
  },
};
const modrinthStub = {
  installPackProject: async (opts = {}) => {
    scenario.modrinthPackCalls.push({ ...opts });
    scenario.modrinthPackResolvedJava = '';
    scenario.modrinthPackResolveArg = '';
    if (typeof opts.resolveJava === 'function') {
      scenario.modrinthPackResolveArg = '1.20.1';
      scenario.modrinthPackResolvedJava = await opts.resolveJava('1.20.1');
    }
    return { ok: true, ...(scenario.modrinthPackResult || {}) };
  },
};
const optifineStub = {
  listVersions: async () => [],
  installOptiFine: async (opts = {}) => {
    scenario.optifineCalls.push({ ...opts });
    return { id: opts.name || `${opts.mcVersion}-OptiFine` };
  },
};
const stubFiles = {
  [path.resolve(__dirname, '../core/launch.js')]: launchStub,
  [path.resolve(__dirname, '../core/java.js')]: javaStub,
  [path.resolve(__dirname, '../core/lanscan.js')]: lanscanStub,
  [path.resolve(__dirname, '../core/starmoon.js')]: starmoonStub,
  [path.resolve(__dirname, '../core/modrinth.js')]: modrinthStub,
  [path.resolve(__dirname, '../core/optifine.js')]: optifineStub,
};
Module._load = function (request, parent, isMain) {
  if (request === 'electron') return electronStub;
  if (parent && parent.filename === mainFile && request.startsWith('./core/')) {
    const resolved = path.resolve(path.dirname(mainFile), request.endsWith('.js') ? request : request + '.js');
    if (Object.prototype.hasOwnProperty.call(stubFiles, resolved)) return stubFiles[resolved];
  }
  return origLoad.apply(this, arguments);
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const accountsMod = require('../core/accounts');
const net = require('../core/net');
const realRefreshMicrosoft = accountsMod.refreshMicrosoft;
accountsMod.refreshMicrosoft = async (clientId, refreshToken, opts = {}) => {
  if (!scenario.refreshStub) return realRefreshMicrosoft(clientId, refreshToken, opts);
  scenario.refreshCalled++;
  scenario.refreshSignal = opts && opts.signal ? opts.signal : null;
  scenario.refreshSignals.push(scenario.refreshSignal);
  if (scenario.refreshMode === 'hang') {
    return await new Promise((resolve, reject) => {
      const sig = scenario.refreshSignal;
      const fail = () => setTimeout(() => {
        const err = new Error('已取消');
        err.name = 'AbortError';
        err.code = 'TASK_CANCELLED';
        reject(err);
      }, 45);
      if (sig && sig.aborted) return fail();
      if (sig) sig.addEventListener('abort', fail, { once: true });
    });
  }
  await sleep(20);
  return {
    id: 'msa-1',
    name: 'Steve',
    type: 'msa',
    accessToken: 'fresh-token',
    msRefreshToken: 'refresh-2',
    expiresAt: Date.now() + 3600 * 1000,
  };
};
let pass = 0;
const ok = (name, cond) => {
  assert(cond, name);
  pass++;
  console.log('PASS', name);
};
const call = (channel, ...args) => handlers[channel]({}, ...args);
const settle = async (promise) => {
  try {
    return { value: await promise };
  } catch (error) {
    return { error };
  }
};

async function main() {
  // 预置非法旧配置：启动创建主窗口时应按规范化后的默认 100% 设置不透明度（旧实现会把 -5 当成 50%）
  fs.writeFileSync(path.join(paths.userData, 'config.json'), JSON.stringify({ windowOpacity: -5 }), 'utf8');
  require(mainFile);
  const waitStart = Date.now() + 3000;
  while (!handlers['launch:start'] && Date.now() < waitStart) await sleep(20);
  assert(handlers['launch:start'] && handlers['launch:stop'], 'main.js 未注册启动相关 IPC');
  const mainWinForOpacity = scenario.windows[0];
  ok('主窗口启动时对旧配置中的非法窗口不透明度按 100% 应用，不会变成半透明',
    !!mainWinForOpacity && mainWinForOpacity.opacity === 1 && scenario.opacityCalls[0] === 1);

  const acc = await call('accounts:addOffline', 'Tester');
  const initSetRes = await call('settings:set', {
    gameDir,
    version: '1.0',
    account: acc.id,
    autoInstallJava: true,
    javaPath: '',
    launcherVisibility: 'keep',
  });
  const initGetRes = await call('settings:get');
  ok('主进程 IPC 与测试配置已就绪', initGetRes.version === '1.0');
  ok(
    '全部 IPC 通道唯一注册（与真实 Electron 重复注册即抛错的行为一致）',
    registeredChannels.length > 100 && registeredChannels.length === new Set(registeredChannels).size
  );
  ok(
    'settings:set 与 settings:get 返回一致的运行时字段（内存、下载源、配置目录）',
    initSetRes.version === '1.0'
      && initSetRes.defaultMemory === initGetRes.defaultMemory && Number(initSetRes.defaultMemory) > 0
      && initSetRes.totalMem === initGetRes.totalMem && initSetRes.totalMem > 0
      && !!initSetRes.mirrorHosts && initSetRes.mirrorHosts.official && initSetRes.mirrorHosts.bmclapi
      && initSetRes.userData === paths.userData && initGetRes.userData === paths.userData
  );
  const dirFoldersBefore = JSON.stringify(initGetRes.gameFolders);
  const blankDirRes = await call('settings:set', { gameDir: '   ' });
  const badDirs = [
    await call('settings:set', { gameDir: 123 }),
    await call('settings:set', { gameDir: gameDir + '\0bad' }),
  ];
  ok(
    'settings:set 忽略空白/非字符串/含 NUL 的游戏目录，不写入空路径也不丢失文件夹列表',
    blankDirRes.gameDir === gameDir && JSON.stringify(blankDirRes.gameFolders) === dirFoldersBefore
      && badDirs.every((r) => r.gameDir === gameDir && JSON.stringify(r.gameFolders) === dirFoldersBefore)
  );
  const trimmedDirRes = await call('settings:set', { gameDir: '  ' + gameDir + '  ' });
  ok(
    'settings:set 对合法游戏目录去除首尾空白并保持当前版本',
    trimmedDirRes.gameDir === gameDir && trimmedDirRes.version === '1.0'
      && Array.isArray(trimmedDirRes.gameFolders) && trimmedDirRes.gameFolders.filter((x) => x === gameDir).length === 1
  );

  // 配置落盘失败：settings:set 必须抛错而不是返回未落盘的新值，内存与 IPC 仍需保持上一份有效配置
  const cfgFile = path.join(paths.userData, 'config.json');
  await call('settings:set', { customInfo: 'SaveProbe', maxMemory: 2048 });
  const keepCfg = cfgFile + '.keep';
  fs.renameSync(cfgFile, keepCfg);
  fs.mkdirSync(cfgFile);
  const failedSet = await settle(Promise.resolve().then(() => call('settings:set', { customInfo: 'ShouldNotSave', maxMemory: 1024 })));
  const afterFailedSet = await call('settings:get');
  ok('settings:set 磁盘写入失败时抛错并回滚内存配置，不返回假保存结果',
    !!failedSet.error && /保存配置失败/.test(failedSet.error.message || '')
      && afterFailedSet.customInfo === 'SaveProbe' && afterFailedSet.maxMemory === 2048);
  fs.rmdirSync(cfgFile);
  fs.renameSync(keepCfg, cfgFile);
  const recoveredSet = await call('settings:set', { customInfo: 'AfterRecovery' });
  const persistedRecovery = JSON.parse(fs.readFileSync(cfgFile, 'utf8'));
  ok('配置文件恢复可写后 settings:set 正常保存并落盘',
    recoveredSet.customInfo === 'AfterRecovery' && persistedRecovery.customInfo === 'AfterRecovery');

  // 1. 准备阶段并发启动被拒绝，且启动中的版本不能被删除/重命名/修复
  scenario.pickMode = 'defer';
  const startA = call('launch:start', '1.0');
  const dup = await settle(call('launch:start', '1.0'));
  ok(
    '准备阶段并发调用 launch:start 被拒绝且不会另起流程',
    !!dup.error && /正在启动中/.test(dup.error.message) && scenario.gameProcs.length === 0
  );
  const statusStarting = await call('launch:status');
  ok('启动准备阶段 status 反映 starting 状态', statusStarting.starting === true && statusStarting.running === false && statusStarting.versionId === '1.0');
  const delBusy = await settle(call('versions:delete', '1.0'));
  const renBusy = await settle(call('versions:rename', '1.0', '1.0-copy'));
  const repBusy = await call('versions:repair', '1.0');
  ok(
    '启动准备阶段禁止删除、重命名与修复该版本',
    !!delBusy.error && /正在启动或运行中/.test(delBusy.error.message)
      && !!renBusy.error && /正在启动或运行中/.test(renBusy.error.message)
      && repBusy && repBusy.ok === false && /正在启动或运行中/.test(repBusy.error)
  );
  const copyBusyStart = await settle(call('versions:copy', '1.0', '1.0-copy-busy-start'));
  ok('启动准备阶段禁止复制该版本且不会生成副本目录',
    !!copyBusyStart.error && /正在启动或运行中/.test(copyBusyStart.error.message)
      && !fs.existsSync(path.join(gameDir, 'versions', '1.0-copy-busy-start')));

  // 2. 取消准备中的启动：第一个流程以“已取消启动”结束并释放门闩
  const stopA = await call('launch:stop');
  ok('取消准备中的启动返回 cancelled=true', stopA && stopA.ok && stopA.cancelled === true);
  scenario.pickResolve({ java: { path: '/fake/java' }, required: { major: 21 } });
  const resA = await settle(startA);
  ok(
    '被取消的启动返回“已取消启动”，不会继续拉起游戏进程',
    !!resA.error && /已取消启动/.test(resA.error.message) && resA.error.code === 'LAUNCH_CANCELLED' && scenario.gameProcs.length === 0
  );
  const statusAfterCancel = await call('launch:status');
  ok('取消后门闩释放且无残留运行状态', statusAfterCancel.starting === false && statusAfterCancel.running === false);

  // 3. 取消后重新启动成功；运行期间再次启动被拒绝，停止后状态清理干净
  scenario.pickMode = 'instant';
  const okB = await call('launch:start', '1.0');
  const procB = scenario.gameProcs[scenario.gameProcs.length - 1].proc;
  const statusRunning = await call('launch:status');
  ok(
    '上一次取消不会污染下一次启动（新流程成功并登记运行进程）',
    okB.ok && okB.pid === procB.pid && statusRunning.running === true && statusRunning.starting === false && statusRunning.versionId === '1.0'
  );
  const dupRunning = await settle(call('launch:start', '1.0'));
  ok('游戏运行时再次启动被拒绝', !!dupRunning.error && /已经在运行/.test(dupRunning.error.message));
  const delRunning = await settle(call('versions:delete', '1.0'));
  ok('游戏运行时禁止删除该版本', !!delRunning.error && /正在启动或运行中/.test(delRunning.error.message));
  const copyBusyRunning = await settle(call('versions:copy', '1.0', '1.0-copy-busy-run'));
  ok('游戏运行时禁止复制该版本且不会生成副本目录',
    !!copyBusyRunning.error && /正在启动或运行中/.test(copyBusyRunning.error.message)
      && !fs.existsSync(path.join(gameDir, 'versions', '1.0-copy-busy-run')));

  await call('launch:stop');
  ok('结束游戏会杀死进程', procB.killed === true);
  await sleep(30);
  const statusStopped = await call('launch:status');
  ok('进程退出后 running 状态清空并发出 launch:exit', statusStopped.running === false && sent.some((x) => x.channel === 'launch:exit' && x.payload.code === 0));
  const stopExit = sent.filter((x) => x.channel === 'launch:exit' && x.payload.versionId === '1.0').slice(-1)[0];
  ok('主动结束游戏时 launch:exit 标记 stopped=true 并携带本次启动时间',
    !!stopExit && stopExit.payload.stopped === true && Number.isFinite(stopExit.payload.startedAt) && stopExit.payload.startedAt > 0);

  // 3.1 异常退出：launch:exit 必须标记 stopped=false，供渲染层自动触发崩溃分析
  const okAbnormal = await call('launch:start', '1.0');
  const abnormalEntry = scenario.gameProcs[scenario.gameProcs.length - 1];
  ok('可启动用于模拟异常退出的游戏进程', okAbnormal.ok && !!abnormalEntry && !!abnormalEntry.hooks.onExit);
  await sleep(15);
  abnormalEntry.hooks.onExit(2);
  await sleep(30);
  const abnormalExit = sent.filter((x) => x.channel === 'launch:exit' && x.payload.code === 2).slice(-1)[0];
  const statusAfterAbnormal = await call('launch:status');
  ok('异常退出发出 code=2、stopped=false 且携带启动时间，并清理运行状态',
    !!abnormalExit && abnormalExit.payload.stopped === false && Number.isFinite(abnormalExit.payload.startedAt)
      && abnormalExit.payload.startedAt > 0 && statusAfterAbnormal.running === false
      && abnormalExit.payload.signal === '');

  // 3.1.1 信号终止：close code 为 null 时统一为 -1 并保留 SIGKILL/SIGTERM，供渲染层识别异常退出
  const okSignal = await call('launch:start', '1.0');
  const signalEntry = scenario.gameProcs[scenario.gameProcs.length - 1];
  await sleep(15);
  signalEntry.hooks.onExit(null, null, 'SIGKILL');
  await sleep(30);
  const signalExit = sent.filter((x) => x.channel === 'launch:exit' && x.payload.signal === 'SIGKILL').slice(-1)[0];
  const statusAfterSignal = await call('launch:status');
  ok('null 退出码被归一化为 -1 且 launch:exit 携带信号名',
    okSignal.ok && !!signalExit && signalExit.payload.code === -1 && signalExit.payload.signal === 'SIGKILL'
      && signalExit.payload.stopped === false && statusAfterSignal.running === false);

  // 3.2 主动结束标记只对当次进程生效，不污染下一次异常退出
  const okNext = await call('launch:start', '1.0');
  const nextEntry = scenario.gameProcs[scenario.gameProcs.length - 1];
  await sleep(15);
  nextEntry.hooks.onExit(7);
  await sleep(30);
  const nextExit = sent.filter((x) => x.channel === 'launch:exit' && x.payload.code === 7).slice(-1)[0];
  ok('上一次主动结束不会让下一次异常退出被误标为 stopped',
    okNext.ok && !!nextExit && nextExit.payload.stopped === false && nextExit.payload.startedAt >= abnormalExit.payload.startedAt);

  // 3.3 启动前自动备份存档：开启后启动前先生成备份，未变化跳过，关闭后不再备份
  const abWorld = path.join(gameDir, 'versions', '1.0', 'saves', '自动备份世界');
  fs.mkdirSync(abWorld, { recursive: true });
  fs.writeFileSync(path.join(abWorld, 'level.dat'), 'auto-backup-level-v1');
  const badAbEnum = await settle(Promise.resolve().then(() => call('versions:settings:set', '1.0', { autoBackupSaves: 'bogus' })));
  ok('版本设置拒绝非法的自动备份开关取值', !!badAbEnum.error && /autoBackupSaves/.test(badAbEnum.error.message || ''));
  const abSetOn = await call('versions:settings:set', '1.0', { autoBackupSaves: 'on' });
  const abBefore = await call('saves:backups');
  const abLaunch1 = await call('launch:start', '1.0');
  const abAfter1 = await call('saves:backups');
  const abPhase = sent.filter((x) => x.channel === 'launch:phase' && /备份存档/.test(String(x.payload.phase || '')));
  const abLog = sent.filter((x) => x.channel === 'launch:log' && x.payload.versionId === '1.0'
    && (x.payload.lines || []).some((l) => String(l).includes('[自动备份]')));
  ok('开启自动备份后启动前先备份隔离存档并回传进度与日志',
    abSetOn.autoBackupSaves === 'on' && abLaunch1.ok && abAfter1.length === abBefore.length + 1 && abPhase.length >= 1 && abLog.length >= 1);
  await call('launch:stop');
  await sleep(40);
  const abLaunch2 = await call('launch:start', '1.0');
  const abAfter2 = await call('saves:backups');
  ok('自动备份后世界未变化时再次启动不会重复生成备份',
    abLaunch2.ok && abAfter2.length === abAfter1.length);
  await call('launch:stop');
  await sleep(40);
  const abSetOff = await call('versions:settings:set', '1.0', { autoBackupSaves: 'off' });
  const abLaunch3 = await call('launch:start', '1.0');
  const abAfter3 = await call('saves:backups');
  ok('关闭自动备份后启动不再新增存档备份',
    abSetOff.autoBackupSaves === 'off' && abLaunch3.ok && abAfter3.length === abAfter2.length);
  await call('launch:stop');
  await sleep(40);
  const abBackupRoot = path.join(gameDir, 'backups');
  const abBackupKeep = abBackupRoot + '.keep-autobackup-test';
  const abProcsBeforeFail = scenario.gameProcs.length;
  fs.renameSync(abBackupRoot, abBackupKeep);
  fs.writeFileSync(abBackupRoot, 'not-a-directory');
  let abFail;
  try {
    await call('versions:settings:set', '1.0', { autoBackupSaves: 'on' });
    abFail = await settle(Promise.resolve().then(() => call('launch:start', '1.0')));
  } finally {
    fs.rmSync(abBackupRoot, { force: true });
    fs.renameSync(abBackupKeep, abBackupRoot);
    await call('versions:settings:set', '1.0', { autoBackupSaves: 'off' });
  }
  const abStatusAfterFail = await call('launch:status');
  ok('自动备份目录异常时中止启动并提示具体原因，不会拉起游戏进程',
    !!abFail.error && /启动前自动备份存档失败/.test(abFail.error.message || '')
      && /备份目录 backups 不是文件夹/.test(abFail.error.message || '')
      && scenario.gameProcs.length === abProcsBeforeFail
      && abStatusAfterFail.starting === false && abStatusAfterFail.running === false);

  // 4. 自动安装 Java 期间取消：中止信号、任务已取消、立即接管重启且旧流程收尾不干扰新运行
  scenario.pickMode = 'needJava';
  const beforeCancelledTasks = sent.filter((x) => x.channel === 'task:done' && x.payload.cancelled).length;
  const procsBeforeC = scenario.gameProcs.length;
  const startC = call('launch:start', '1.0');
  const waitInstall = Date.now() + 1500;
  while (!scenario.installCalled && Date.now() < waitInstall) await sleep(10);
  ok('缺少 Java 时启动流程进入自动安装并传入取消信号', scenario.installCalled >= 1 && !!scenario.installSignal && !scenario.installSignal.aborted);
  const stopC = await call('launch:stop');
  ok('取消启动后旧的全局任务取消控制器立即移除，不会误伤紧接着的新下载', net.isCancelled() === false);
  scenario.pickMode = 'instant';
  const okC2 = await call('launch:start', '1.0');
  const resC = await settle(startC);
  const statusAfterJavaCancel = await call('launch:status');
  const cancelledTaskDone = sent.filter((x) => x.channel === 'task:done' && x.payload.cancelled);
  ok(
    '安装 Java 期间取消会立即中止下载信号并以“已取消启动”收尾',
    stopC.cancelled === true && scenario.installSignal.aborted && !!resC.error && /已取消启动/.test(resC.error.message)
      && resC.error.code === 'LAUNCH_CANCELLED' && scenario.gameProcs.length === procsBeforeC + 1
  );
  ok(
    '被取消的 Java 安装任务在任务面板中标记为已取消',
    cancelledTaskDone.length === beforeCancelledTasks + 1 && cancelledTaskDone.some((x) => /安装 Java/.test(x.payload.title))
  );
  ok(
    '旧流程尚未收尾时已可接管门闩并启动新流程，旧流程收尾不会清理新运行状态',
    okC2.ok && statusAfterJavaCancel.starting === false && statusAfterJavaCancel.running === true
      && statusAfterJavaCancel.versionId === '1.0' && scenario.gameProcs[scenario.gameProcs.length - 1].proc.pid === okC2.pid
  );
  const procC2 = scenario.gameProcs[scenario.gameProcs.length - 1].proc;
  await call('launch:stop');
  await sleep(30);
  const statusAfterC2 = await call('launch:status');
  ok('接管启动的新游戏可正常停止并清空运行状态', procC2.killed === true && statusAfterC2.running === false && statusAfterC2.starting === false);

  scenario.pickMode = 'instant';
  const okD = await call('launch:start', '1.0');
  ok('Java 安装取消并接管重启后可再次正常启动', okD.ok && scenario.gameProcs.length === procsBeforeC + 2);
  await call('launch:stop');
  await sleep(30);

  // 4.1 复制版本：校验忙碌状态、目录/JSON 边界、软链接源与失败回滚
  const copyRoot = path.join(gameDir, 'versions');
  const copySrcName = 'copy-src';
  const copyDstName = 'copy-dst';
  const copySrcDir = path.join(copyRoot, copySrcName);
  const copyDstDir = path.join(copyRoot, copyDstName);
  fs.mkdirSync(path.join(copySrcDir, 'mods'), { recursive: true });
  fs.writeFileSync(path.join(copySrcDir, `${copySrcName}.json`),
    JSON.stringify({ id: copySrcName, type: 'release', mainClass: 'net.minecraft.client.main.Main' }), 'utf8');
  fs.writeFileSync(path.join(copySrcDir, `${copySrcName}.jar`), 'copy-jar-content', 'utf8');
  fs.writeFileSync(path.join(copySrcDir, 'mods', 'demo.jar'), 'copy-mod-content', 'utf8');
  await call('versions:settings:set', copySrcName, { windowMode: 'custom', windowWidth: 1000, windowHeight: 600, jvmArgs: '-Dcopy.test=1' });
  let copyStagingSeen = null;
  const origCopyCp = fs.promises.cp;
  fs.promises.cp = async function copyStagingProbe(src, dest, opts) {
    if (!copyStagingSeen && path.dirname(String(dest)) === copyRoot) {
      copyStagingSeen = {
        base: path.basename(String(dest)),
        targetExists: fs.existsSync(copyDstDir),
        markerExists: fs.existsSync(path.join(String(dest), '.spl-copying')),
      };
    }
    return origCopyCp.call(this, src, dest, opts);
  };
  let copyOkRes;
  try {
    copyOkRes = await settle(call('versions:copy', copySrcName, copyDstName));
  } finally {
    fs.promises.cp = origCopyCp;
  }
  let copiedJson = null;
  try { copiedJson = JSON.parse(fs.readFileSync(path.join(copyDstDir, `${copyDstName}.json`), 'utf8')); } catch {}
  const copiedSettings = await call('versions:settings:get', copyDstName);
  ok('复制版本会重命名 JSON/jar、复制内容与版本独立设置',
    !!copyOkRes.value && copyOkRes.value.ok === true && copyOkRes.value.id === copyDstName
      && !!copiedJson && copiedJson.id === copyDstName
      && fs.existsSync(path.join(copyDstDir, `${copyDstName}.jar`))
      && !fs.existsSync(path.join(copyDstDir, `${copySrcName}.json`))
      && fs.readFileSync(path.join(copyDstDir, 'mods', 'demo.jar'), 'utf8') === 'copy-mod-content'
      && fs.existsSync(path.join(copySrcDir, `${copySrcName}.json`))
      && copiedSettings.windowMode === 'custom' && copiedSettings.windowWidth === 1000
      && copiedSettings.jvmArgs === '-Dcopy.test=1');
  ok('复制版本在隐藏暂存目录中完成，提交前目标目录不存在且暂存标记随成功提交清理',
    !!copyStagingSeen && /^\.spl-copying-\d+-\d+-[a-z0-9]{1,12}$/.test(copyStagingSeen.base)
      && copyStagingSeen.targetExists === false && copyStagingSeen.markerExists === true
      && !fs.existsSync(path.join(copyDstDir, '.spl-copying'))
      && fs.readdirSync(copyRoot).filter((n) => n.startsWith('.spl-copying-')).length === 0);

  // 正在复制中的暂存目录不能被 versions:list 触发的后台残留清理误删
  const slowCopySrcName = 'copy-slow-src';
  const slowCopySrcDir = path.join(copyRoot, slowCopySrcName);
  fs.mkdirSync(slowCopySrcDir, { recursive: true });
  fs.writeFileSync(path.join(slowCopySrcDir, `${slowCopySrcName}.json`),
    JSON.stringify({ id: slowCopySrcName, type: 'release', mainClass: 'net.minecraft.client.main.Main' }), 'utf8');
  fs.writeFileSync(path.join(slowCopySrcDir, `${slowCopySrcName}.jar`), 'slow-copy-jar', 'utf8');
  let slowCopyStagingPath = '';
  let signalSlowCopy = null;
  let releaseSlowCopy = null;
  const slowCopyStarted = new Promise((r) => { signalSlowCopy = r; });
  const slowCopyGate = new Promise((r) => { releaseSlowCopy = r; });
  fs.promises.cp = async function slowCopyProbe(src, dest, opts) {
    if (!slowCopyStagingPath && path.dirname(String(dest)) === copyRoot && path.basename(String(dest)).startsWith('.spl-copying-')) {
      slowCopyStagingPath = String(dest);
      signalSlowCopy();
      await slowCopyGate;
    }
    return origCopyCp.call(this, src, dest, opts);
  };
  let slowCopyRes = null;
  try {
    const slowCopyPromise = settle(call('versions:copy', slowCopySrcName, 'copy-slow-dst'));
    await slowCopyStarted;
    await call('versions:list');
    await sleep(150);
    const stagingPreserved = !!slowCopyStagingPath && fs.existsSync(slowCopyStagingPath);
    releaseSlowCopy();
    slowCopyRes = await slowCopyPromise;
    ok('复制进行中的隐藏暂存目录不会被版本列表触发的残留清理误删，提交后可正常完成',
      stagingPreserved && !!slowCopyRes.value && slowCopyRes.value.ok === true
        && fs.existsSync(path.join(copyRoot, 'copy-slow-dst', 'copy-slow-dst.json'))
        && !fs.existsSync(slowCopyStagingPath));
  } finally {
    if (releaseSlowCopy) releaseSlowCopy();
    fs.promises.cp = origCopyCp;
  }
  await call('versions:delete', 'copy-slow-dst');
  await call('versions:delete', slowCopySrcName);

  const linkedTarget = path.join(tmp, 'copy-linked-target');
  const linkedName = 'copy-linked';
  const linkedDstName = 'copy-linked-dst';
  const linkedPath = path.join(copyRoot, linkedName);
  const linkedDstPath = path.join(copyRoot, linkedDstName);
  fs.mkdirSync(linkedTarget, { recursive: true });
  fs.writeFileSync(path.join(linkedTarget, `${linkedName}.json`),
    JSON.stringify({ id: linkedName, type: 'release', mainClass: 'net.minecraft.client.main.Main' }), 'utf8');
  fs.writeFileSync(path.join(linkedTarget, `${linkedName}.jar`), 'linked-jar-content', 'utf8');
  fs.writeFileSync(path.join(linkedTarget, 'marker.txt'), 'linked-marker', 'utf8');
  let linkedReady = false;
  try {
    fs.symlinkSync(linkedTarget, linkedPath, process.platform === 'win32' ? 'junction' : 'dir');
    linkedReady = true;
  } catch {}
  if (linkedReady) {
    const linkedCopyRes = await settle(call('versions:copy', linkedName, linkedDstName));
    const linkedDstIsRealDir = fs.existsSync(linkedDstPath)
      && fs.lstatSync(linkedDstPath).isDirectory() && !fs.lstatSync(linkedDstPath).isSymbolicLink();
    const originalJsonPath = path.join(linkedTarget, `${linkedName}.json`);
    const originalJson = fs.existsSync(originalJsonPath)
      ? JSON.parse(fs.readFileSync(originalJsonPath, 'utf8')) : null;
    const linkedCopiedJson = fs.existsSync(path.join(linkedDstPath, `${linkedDstName}.json`))
      ? JSON.parse(fs.readFileSync(path.join(linkedDstPath, `${linkedDstName}.json`), 'utf8')) : null;
    ok('复制软链接版本时创建独立真实目录，不改坏原版本也不共享副本文件',
      !!linkedCopyRes.value && linkedCopyRes.value.ok === true && linkedDstIsRealDir
        && originalJson && originalJson.id === linkedName
        && !fs.existsSync(path.join(linkedTarget, `${linkedDstName}.json`))
        && linkedCopiedJson && linkedCopiedJson.id === linkedDstName
        && fs.readFileSync(path.join(linkedDstPath, `${linkedDstName}.jar`), 'utf8') === 'linked-jar-content'
        && fs.readFileSync(path.join(linkedDstPath, 'marker.txt'), 'utf8') === 'linked-marker');
    await call('versions:delete', linkedDstName);
    try { fs.unlinkSync(linkedPath); } catch {}
  } else {
    console.log('SKIP 当前平台无法创建目录符号链接，跳过软链接版本复制断言');
  }

  const fileVersionPath = path.join(copyRoot, 'copy-file-source');
  fs.writeFileSync(fileVersionPath, 'not a directory', 'utf8');
  const copyFileRes = await settle(call('versions:copy', 'copy-file-source', 'copy-file-dst'));
  ok('复制版本源路径是普通文件时拒绝且不创建副本',
    !!copyFileRes.error && /不是文件夹，无法复制/.test(copyFileRes.error.message)
      && !fs.existsSync(path.join(copyRoot, 'copy-file-dst')));
  fs.rmSync(fileVersionPath, { force: true });

  const noJsonDir = path.join(copyRoot, 'copy-no-json');
  fs.mkdirSync(noJsonDir, { recursive: true });
  fs.writeFileSync(path.join(noJsonDir, 'marker.txt'), 'no-json-marker', 'utf8');
  const copyNoJsonRes = await settle(call('versions:copy', 'copy-no-json', 'copy-no-json-dst'));
  ok('复制缺少版本 JSON 的目录时拒绝且不创建副本',
    !!copyNoJsonRes.error && /缺少版本 JSON，无法复制/.test(copyNoJsonRes.error.message)
      && !fs.existsSync(path.join(copyRoot, 'copy-no-json-dst')));

  const badJsonDir = path.join(copyRoot, 'copy-bad-json');
  fs.mkdirSync(badJsonDir, { recursive: true });
  fs.writeFileSync(path.join(badJsonDir, 'copy-bad-json.json'), '{broken', 'utf8');
  fs.writeFileSync(path.join(badJsonDir, 'marker.txt'), 'bad-json-marker', 'utf8');
  const copyBadJsonRes = await settle(call('versions:copy', 'copy-bad-json', 'copy-bad-json-dst'));
  ok('复制版本 JSON 损坏时报错并回滚已复制的副本目录',
    !!copyBadJsonRes.error && /版本 JSON 解析失败，无法复制/.test(copyBadJsonRes.error.message)
      && !fs.existsSync(path.join(copyRoot, 'copy-bad-json-dst'))
      && fs.existsSync(path.join(badJsonDir, 'marker.txt')));

  const metaRootDir = path.join(copyRoot, '我的原版');
  fs.mkdirSync(metaRootDir, { recursive: true });
  fs.writeFileSync(path.join(metaRootDir, '我的原版.json'),
    JSON.stringify({ id: '我的原版', type: 'release', mainClass: 'net.minecraft.client.main.Main' }), 'utf8');
  fs.writeFileSync(path.join(metaRootDir, '.pcl2_install.json'),
    JSON.stringify({ source: 'mojang', gameVersion: '1.21.4' }), 'utf8');

  const nullRootDir = path.join(copyRoot, 'copy-null-root');
  fs.mkdirSync(nullRootDir, { recursive: true });
  fs.writeFileSync(path.join(nullRootDir, 'copy-null-root.json'), 'null', 'utf8');
  const nullRootList = await settle(call('versions:list'));
  ok('版本列表遇到根节点为 null 的版本 JSON 时跳过坏版本并保留其它版本',
    !nullRootList.error && Array.isArray(nullRootList.value)
      && !nullRootList.value.some((v) => v.id === 'copy-null-root' || v.id === 'copy-bad-json')
      && nullRootList.value.some((v) => v.id === '1.0'));
  const renamedRow = Array.isArray(nullRootList.value) ? nullRootList.value.find((v) => v.id === '我的原版') : null;
  ok('版本列表从安装元数据恢复重命名/复制原版的真实游戏版本',
    !!renamedRow && renamedRow.gameVersion === '1.21.4');
  let nullRootDetailError = '';
  try { await call('versions:detail', 'copy-null-root'); } catch (e) { nullRootDetailError = e.message; }
  ok('版本详情接口遇到根节点为 null 的版本 JSON 返回明确格式错误',
    /版本 JSON 格式不正确/.test(nullRootDetailError));

  const copyCfgKeep = cfgFile + '.copy-keep';
  fs.renameSync(cfgFile, copyCfgKeep);
  fs.mkdirSync(cfgFile);
  let copyCfgFailRes;
  try {
    copyCfgFailRes = await settle(call('versions:copy', copySrcName, 'copy-cfg-fail-dst'));
  } finally {
    fs.rmdirSync(cfgFile);
    fs.renameSync(copyCfgKeep, cfgFile);
  }
  ok('复制版本后保存配置失败会回滚已生成的副本目录',
    !!copyCfgFailRes.error && /保存配置失败/.test(copyCfgFailRes.error.message || '')
      && !fs.existsSync(path.join(copyRoot, 'copy-cfg-fail-dst'))
      && fs.existsSync(path.join(copySrcDir, `${copySrcName}.json`)));

  // 目标目录在 lstat 预检之后、真正写入之前被并发创建：不能覆盖或回滚删除已有目录
  const raceDstName = 'copy-race-dst';
  const raceDstDir = path.join(copyRoot, raceDstName);
  const origLstat = fs.promises.lstat;
  let raceInjected = false;
  let copyRaceRes = null;
  try {
    fs.promises.lstat = async function (p, ...args) {
      try {
        return await origLstat.call(this, p, ...args);
      } catch (e) {
        if (!raceInjected && path.resolve(String(p)) === path.resolve(raceDstDir)) {
          raceInjected = true;
          fs.mkdirSync(raceDstDir, { recursive: true });
          fs.writeFileSync(path.join(raceDstDir, 'competitor.txt'), 'KEEP', 'utf8');
          fs.writeFileSync(path.join(raceDstDir, 'mods'), 'BLOCK', 'utf8');
        }
        throw e;
      }
    };
    copyRaceRes = await settle(call('versions:copy', copySrcName, raceDstName));
  } finally {
    fs.promises.lstat = origLstat;
  }
  const raceCompetitor = fs.existsSync(path.join(raceDstDir, 'competitor.txt'))
    ? fs.readFileSync(path.join(raceDstDir, 'competitor.txt'), 'utf8') : '';
  const raceBlock = fs.existsSync(path.join(raceDstDir, 'mods'))
    ? fs.readFileSync(path.join(raceDstDir, 'mods'), 'utf8') : '';
  ok('复制版本目标在预检后并发出现时拒绝覆盖且不删除已有目录内容',
    !!copyRaceRes.error && /同名版本已存在/.test(copyRaceRes.error.message || '')
      && raceCompetitor === 'KEEP' && raceBlock === 'BLOCK');
  fs.rmSync(raceDstDir, { recursive: true, force: true });

  const danglingName = 'copy-dangling-dst';
  const danglingPath = path.join(copyRoot, danglingName);
  let danglingReady = false;
  try {
    fs.symlinkSync(path.join(tmp, 'copy-missing-target'), danglingPath, process.platform === 'win32' ? 'junction' : 'dir');
    danglingReady = true;
  } catch {}
  if (danglingReady) {
    const copyDanglingRes = await settle(call('versions:copy', copySrcName, danglingName));
    ok('目标版本路径是失效软链接时按同名版本已存在拒绝且不改动该链接',
      !!copyDanglingRes.error && /同名版本已存在/.test(copyDanglingRes.error.message)
        && fs.lstatSync(danglingPath).isSymbolicLink());
    try { fs.unlinkSync(danglingPath); } catch {}
  } else {
    console.log('SKIP 当前平台无法创建目录符号链接，跳过失效目标软链接复制断言');
  }

  await call('versions:delete', copyDstName);
  await call('versions:delete', copySrcName);
  fs.rmSync(noJsonDir, { recursive: true, force: true });
  fs.rmSync(badJsonDir, { recursive: true, force: true });

  // 4.2 版本重命名：配置提交失败回滚磁盘，目标失效软链接拦截，成功后同步配置与继承引用
  const renameRoot = path.join(copyRoot);
  const renameSrcName = 'rename-src';
  const renameChildName = 'rename-child';
  const renameSrcDir = path.join(renameRoot, renameSrcName);
  const renameChildDir = path.join(renameRoot, renameChildName);
  fs.mkdirSync(renameSrcDir, { recursive: true });
  fs.writeFileSync(path.join(renameSrcDir, `${renameSrcName}.json`),
    JSON.stringify({ id: renameSrcName, type: 'release', mainClass: 'net.minecraft.client.main.Main' }), 'utf8');
  fs.writeFileSync(path.join(renameSrcDir, `${renameSrcName}.jar`), 'rename-jar-content', 'utf8');
  fs.mkdirSync(renameChildDir, { recursive: true });
  fs.writeFileSync(path.join(renameChildDir, `${renameChildName}.json`),
    JSON.stringify({ id: renameChildName, type: 'fabric', inheritsFrom: renameSrcName, mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient' }), 'utf8');
  fs.writeFileSync(path.join(renameChildDir, '.pcl2_install.json'),
    JSON.stringify({ source: 'fabric', parentId: renameSrcName, loaderVersion: '0.16.10' }, null, 2) + '\n', 'utf8');
  await call('settings:set', {
    version: renameSrcName,
    starredVersions: [renameSrcName],
    versionList: [{ id: renameSrcName, at: Date.now() }],
  });
  await call('versions:settings:set', renameSrcName, { windowMode: 'custom', windowWidth: 1111, windowHeight: 777 });

  const renameCfgKeep = cfgFile + '.rename-keep';
  fs.renameSync(cfgFile, renameCfgKeep);
  fs.mkdirSync(cfgFile);
  let renameCfgFailRes;
  try {
    renameCfgFailRes = await settle(call('versions:rename', renameSrcName, 'rename-new'));
  } finally {
    fs.rmdirSync(cfgFile);
    fs.renameSync(renameCfgKeep, cfgFile);
  }
  const renameChildJsonAfterFail = JSON.parse(fs.readFileSync(path.join(renameChildDir, `${renameChildName}.json`), 'utf8'));
  const renameChildMetaAfterFail = JSON.parse(fs.readFileSync(path.join(renameChildDir, '.pcl2_install.json'), 'utf8'));
  const renameSrcJsonAfterFail = JSON.parse(fs.readFileSync(path.join(renameSrcDir, `${renameSrcName}.json`), 'utf8'));
  const renameCfgAfterFail = await call('settings:get');
  const renameSettingsAfterFail = await call('versions:settings:get', renameSrcName);
  const renameNewSettingsAfterFail = await call('versions:settings:get', 'rename-new');
  ok('版本重命名后保存配置失败会回滚目录、JSON/jar 与子版本引用',
    !!renameCfgFailRes.error && /保存配置失败/.test(renameCfgFailRes.error.message || '')
      && fs.existsSync(renameSrcDir) && !fs.existsSync(path.join(renameRoot, 'rename-new'))
      && fs.existsSync(path.join(renameSrcDir, `${renameSrcName}.jar`))
      && renameSrcJsonAfterFail.id === renameSrcName
      && renameChildJsonAfterFail.inheritsFrom === renameSrcName
      && renameChildMetaAfterFail.parentId === renameSrcName);
  ok('版本重命名配置保存失败后当前版本、收藏、最近列表与版本设置保持旧值',
    renameCfgAfterFail.version === renameSrcName
      && renameCfgAfterFail.starredVersions.includes(renameSrcName) && !renameCfgAfterFail.starredVersions.includes('rename-new')
      && renameCfgAfterFail.versionList.some((v) => v.id === renameSrcName) && !renameCfgAfterFail.versionList.some((v) => v.id === 'rename-new')
      && renameSettingsAfterFail.windowWidth === 1111 && renameNewSettingsAfterFail.windowWidth === undefined);

  const renameOkRes = await settle(call('versions:rename', renameSrcName, 'rename-ok'));
  const renameOkDir = path.join(renameRoot, 'rename-ok');
  const renameCfgOk = await call('settings:get');
  const renameSettingsOk = await call('versions:settings:get', 'rename-ok');
  const renameSettingsOld = await call('versions:settings:get', renameSrcName);
  const renameChildJsonOk = JSON.parse(fs.readFileSync(path.join(renameChildDir, `${renameChildName}.json`), 'utf8'));
  const renameChildMetaOk = JSON.parse(fs.readFileSync(path.join(renameChildDir, '.pcl2_install.json'), 'utf8'));
  ok('版本重命名成功会同步配置中的当前版本、收藏、最近列表、版本设置与子版本引用',
    !!renameOkRes.value && renameOkRes.value.ok === true && renameOkRes.value.id === 'rename-ok'
      && renameOkRes.value.updatedDependents.includes(renameChildName)
      && fs.existsSync(path.join(renameOkDir, 'rename-ok.json')) && fs.existsSync(path.join(renameOkDir, 'rename-ok.jar'))
      && !fs.existsSync(renameSrcDir)
      && renameCfgOk.version === 'rename-ok'
      && renameCfgOk.starredVersions.includes('rename-ok') && !renameCfgOk.starredVersions.includes(renameSrcName)
      && renameCfgOk.versionList.some((v) => v.id === 'rename-ok') && !renameCfgOk.versionList.some((v) => v.id === renameSrcName)
      && renameSettingsOk.windowWidth === 1111 && renameSettingsOld.windowWidth === undefined
      && renameChildJsonOk.inheritsFrom === 'rename-ok' && renameChildMetaOk.parentId === 'rename-ok');

  const renameDangleSrcName = 'rename-dangle-src';
  const renameDangleDstName = 'rename-dangle-dst';
  const renameDangleSrcDir = path.join(renameRoot, renameDangleSrcName);
  const renameDangleDstPath = path.join(renameRoot, renameDangleDstName);
  fs.mkdirSync(renameDangleSrcDir, { recursive: true });
  fs.writeFileSync(path.join(renameDangleSrcDir, `${renameDangleSrcName}.json`),
    JSON.stringify({ id: renameDangleSrcName, type: 'release', mainClass: 'net.minecraft.client.main.Main' }), 'utf8');
  let renameDangleReady = false;
  try {
    fs.symlinkSync(path.join(tmp, 'rename-missing-target'), renameDangleDstPath, process.platform === 'win32' ? 'junction' : 'dir');
    renameDangleReady = true;
  } catch {}
  if (renameDangleReady) {
    const renameDangleRes = await settle(call('versions:rename', renameDangleSrcName, renameDangleDstName));
    ok('版本重命名目标为失效软链接时按同名版本已存在拒绝且不改动原版本',
      !!renameDangleRes.error && /同名版本已存在/.test(renameDangleRes.error.message || '')
        && fs.lstatSync(renameDangleDstPath).isSymbolicLink()
        && fs.existsSync(path.join(renameDangleSrcDir, `${renameDangleSrcName}.json`)));
    try { fs.unlinkSync(renameDangleDstPath); } catch {}
  } else {
    console.log('SKIP 当前平台无法创建目录符号链接，跳过失效目标软链接重命名断言');
  }
  await call('settings:set', { version: '1.0', starredVersions: [], versionList: [] });
  await call('versions:delete', renameChildName);
  await call('versions:delete', 'rename-ok');
  await call('versions:delete', renameDangleSrcName);

  // 4.2.1 删除版本：配置保存失败必须回滚目录，成功后清理引用；残留临时目录要明确警告
  const deleteName = 'delete-tx';
  const deleteDir = path.join(copyRoot, deleteName);
  fs.mkdirSync(deleteDir, { recursive: true });
  fs.writeFileSync(path.join(deleteDir, `${deleteName}.json`),
    JSON.stringify({ id: deleteName, type: 'release', mainClass: 'net.minecraft.client.main.Main' }), 'utf8');
  fs.writeFileSync(path.join(deleteDir, `${deleteName}.jar`), 'delete-jar-content', 'utf8');
  await call('settings:set', {
    version: deleteName,
    starredVersions: [deleteName],
    versionList: [{ id: deleteName, at: Date.now() }],
  });
  await call('versions:settings:set', deleteName, { windowMode: 'custom', windowWidth: 1010, windowHeight: 610 });
  const deleteCfgKeep = cfgFile + '.delete-keep';
  fs.renameSync(cfgFile, deleteCfgKeep);
  fs.mkdirSync(cfgFile);
  let deleteCfgFailRes;
  try {
    deleteCfgFailRes = await settle(call('versions:delete', deleteName));
  } finally {
    fs.rmdirSync(cfgFile);
    fs.renameSync(deleteCfgKeep, cfgFile);
  }
  const deleteCfgAfterFail = await call('settings:get');
  const deleteSettingsAfterFail = await call('versions:settings:get', deleteName);
  const deleteStagingAfterFail = fs.readdirSync(copyRoot).filter((n) => n.startsWith('.spl-deleting-'));
  ok('删除版本时保存配置失败会回滚目录并保留全部配置引用',
    !!deleteCfgFailRes.error && /保存配置失败/.test(deleteCfgFailRes.error.message || '')
      && fs.existsSync(path.join(deleteDir, `${deleteName}.json`))
      && fs.readFileSync(path.join(deleteDir, `${deleteName}.jar`), 'utf8') === 'delete-jar-content'
      && deleteCfgAfterFail.version === deleteName
      && deleteCfgAfterFail.starredVersions.includes(deleteName)
      && deleteCfgAfterFail.versionList.some((v) => v.id === deleteName)
      && deleteSettingsAfterFail.windowWidth === 1010
      && deleteStagingAfterFail.length === 0);

  // 4.2.1b 回滚失败：把目录改名为 .spl-recover-* 并写保留标记，避免后续自动清理删掉待人工恢复的版本
  const rollbackFailName = 'delete-rollback-fail';
  const rollbackFailDir = path.join(copyRoot, rollbackFailName);
  fs.mkdirSync(rollbackFailDir, { recursive: true });
  fs.writeFileSync(path.join(rollbackFailDir, `${rollbackFailName}.json`),
    JSON.stringify({ id: rollbackFailName, type: 'release', mainClass: 'net.minecraft.client.main.Main' }), 'utf8');
  fs.writeFileSync(path.join(rollbackFailDir, 'keep-save.dat'), 'recover-me', 'utf8');
  const rollbackCfgKeep = cfgFile + '.rollback-keep';
  fs.renameSync(cfgFile, rollbackCfgKeep);
  fs.mkdirSync(cfgFile);
  const origRenameRollback = fs.promises.rename;
  let rollbackRenameInjected = false;
  fs.promises.rename = async function patchedRollbackRename(from, to) {
    if (!rollbackRenameInjected && String(from).includes('.spl-deleting-') && String(to) === rollbackFailDir) {
      rollbackRenameInjected = true;
      const err = new Error('mock EBUSY');
      err.code = 'EBUSY';
      throw err;
    }
    return origRenameRollback.call(this, from, to);
  };
  let rollbackFailRes;
  try {
    rollbackFailRes = await settle(call('versions:delete', rollbackFailName));
  } finally {
    fs.promises.rename = origRenameRollback;
    fs.rmdirSync(cfgFile);
    fs.renameSync(rollbackCfgKeep, cfgFile);
  }
  const recoverDirs = fs.readdirSync(copyRoot).filter((n) => n.startsWith('.spl-recover-'));
  const recoverDir = recoverDirs.length === 1 ? path.join(copyRoot, recoverDirs[0]) : '';
  await call('versions:list');
  await sleep(80);
  ok('删除版本回滚失败时保留目录为 .spl-recover-* 并写 .spl-keep 标记，后续版本列表清理不会删除它',
    !!rollbackFailRes.error && /回滚失败/.test(rollbackFailRes.error.message || '')
      && /请手动检查 \.spl-recover-/.test(rollbackFailRes.error.message || '')
      && !fs.existsSync(rollbackFailDir) && recoverDirs.length === 1
      && fs.existsSync(path.join(recoverDir, 'keep-save.dat'))
      && fs.existsSync(path.join(recoverDir, 'delete-rollback-fail.json'))
      && fs.readFileSync(path.join(recoverDir, '.spl-keep'), 'utf8') === 'rollback-failed');
  if (recoverDir) fs.rmSync(recoverDir, { recursive: true, force: true });

  const deleteOkRes = await settle(call('versions:delete', deleteName));
  const deleteCfgAfterOk = await call('settings:get');
  const deleteSettingsAfterOk = await call('versions:settings:get', deleteName);
  const deleteStagingAfterOk = fs.readdirSync(copyRoot).filter((n) => n.startsWith('.spl-deleting-'));
  ok('删除版本成功后移除目录并清理当前版本、收藏、最近列表与版本设置',
    !!deleteOkRes.value && deleteOkRes.value.ok === true && !deleteOkRes.value.warning
      && !fs.existsSync(deleteDir)
      && deleteCfgAfterOk.version === ''
      && !deleteCfgAfterOk.starredVersions.includes(deleteName)
      && !deleteCfgAfterOk.versionList.some((v) => v.id === deleteName)
      && deleteSettingsAfterOk.windowWidth === undefined
      && deleteStagingAfterOk.length === 0);

  const deleteWarnName = 'delete-warn';
  const deleteWarnDir = path.join(copyRoot, deleteWarnName);
  fs.mkdirSync(deleteWarnDir, { recursive: true });
  fs.writeFileSync(path.join(deleteWarnDir, `${deleteWarnName}.json`),
    JSON.stringify({ id: deleteWarnName, type: 'release', mainClass: 'net.minecraft.client.main.Main' }), 'utf8');
  await call('settings:set', {
    version: deleteWarnName,
    starredVersions: [deleteWarnName],
    versionList: [{ id: deleteWarnName, at: Date.now() }],
  });
  const origFspRm = fs.promises.rm;
  let rmFailInjected = false;
  fs.promises.rm = async function patchedRm(target, opts) {
    if (!rmFailInjected && String(target).includes('.spl-deleting-')) {
      rmFailInjected = true;
      const err = new Error('mock EBUSY');
      err.code = 'EBUSY';
      throw err;
    }
    return origFspRm.call(this, target, opts);
  };
  let deleteWarnRes;
  try {
    deleteWarnRes = await settle(call('versions:delete', deleteWarnName));
  } finally {
    fs.promises.rm = origFspRm;
  }
  const deleteWarnCfg = await call('settings:get');
  const deleteWarnStaging = fs.readdirSync(copyRoot).filter((n) => n.startsWith('.spl-deleting-'));
  ok('删除版本成功但临时目录清理失败时返回警告且配置已清理',
    !!deleteWarnRes.value && deleteWarnRes.value.ok === true
      && /临时目录清理失败/.test(deleteWarnRes.value.warning || '')
      && !fs.existsSync(deleteWarnDir) && deleteWarnStaging.length === 1
      && deleteWarnCfg.version === ''
      && !deleteWarnCfg.starredVersions.includes(deleteWarnName)
      && !deleteWarnCfg.versionList.some((v) => v.id === deleteWarnName));
  for (const name of deleteWarnStaging) {
    try { fs.rmSync(path.join(copyRoot, name), { recursive: true, force: true }); } catch {}
  }

  // 4.2.2 版本删除残留临时目录：列表刷新/启动清理会回收已退出进程的目录，但不误删正在提交的删除，也不显示其中的幽灵存档
  const staleSweepName = `.spl-deleting-999999999-${Date.now()}-sweep123`;
  const staleSweepDir = path.join(copyRoot, staleSweepName);
  fs.mkdirSync(path.join(staleSweepDir, 'saves', '幽灵世界'), { recursive: true });
  fs.writeFileSync(path.join(staleSweepDir, 'ghost.json'),
    JSON.stringify({ id: 'ghost', type: 'release', mainClass: 'net.minecraft.client.main.Main' }), 'utf8');
  fs.writeFileSync(path.join(staleSweepDir, 'saves', '幽灵世界', 'level.dat'), 'ghost', 'utf8');
  const listWithSweep = await call('versions:list');
  const savesWithSweep = await call('saves:list');
  const sweepDeadline = Date.now() + 3000;
  while (fs.existsSync(staleSweepDir) && Date.now() < sweepDeadline) await sleep(20);
  ok('versions:list 后台自动清理已退出进程的删除临时目录且存档列表不出现幽灵存档',
    !fs.existsSync(staleSweepDir) && listWithSweep.some((v) => v.id === '1.0')
      && !savesWithSweep.some((s) => s.folder === '幽灵世界' || String(s.versionId).startsWith('.spl-deleting-')));

  // 4.2.2b 版本复制残留暂存目录：强制退出后遗留的 .spl-copying-* 由列表刷新自动回收，不显示为版本
  const staleCopySweepName = `.spl-copying-999999999-${Date.now()}-sweep123`;
  const staleCopySweepDir = path.join(copyRoot, staleCopySweepName);
  fs.mkdirSync(path.join(staleCopySweepDir, 'mods'), { recursive: true });
  fs.writeFileSync(path.join(staleCopySweepDir, '.spl-copying'), 'spl-copy-v1\n', 'utf8');
  fs.writeFileSync(path.join(staleCopySweepDir, 'mods', 'half.jar'), 'half', 'utf8');
  const listWithCopySweep = await call('versions:list');
  const copySweepDeadline = Date.now() + 3000;
  while (fs.existsSync(staleCopySweepDir) && Date.now() < copySweepDeadline) await sleep(20);
  ok('versions:list 后台自动清理已退出进程的复制暂存目录且不将其显示为版本',
    !fs.existsSync(staleCopySweepDir) && listWithCopySweep.some((v) => v.id === '1.0')
      && !listWithCopySweep.some((v) => String(v.id).startsWith('.spl-copying-')));

  const activeDeleteName = 'delete-active-guard';
  const activeDeleteDir = path.join(copyRoot, activeDeleteName);
  fs.mkdirSync(path.join(activeDeleteDir, 'saves', '运行中世界'), { recursive: true });
  fs.writeFileSync(path.join(activeDeleteDir, `${activeDeleteName}.json`),
    JSON.stringify({ id: activeDeleteName, type: 'release', mainClass: 'net.minecraft.client.main.Main' }), 'utf8');
  fs.writeFileSync(path.join(activeDeleteDir, 'saves', '运行中世界', 'level.dat'), 'active', 'utf8');
  await call('settings:set', { version: activeDeleteName });
  const origRmActive = fs.promises.rm;
  let activeStagingPath = '';
  let releaseActiveRm = null;
  let activeRmStartedResolve = null;
  const activeRmStarted = new Promise((resolve) => { activeRmStartedResolve = resolve; });
  fs.promises.rm = async function patchedActiveRm(target, opts) {
    if (!activeStagingPath && String(target).includes('.spl-deleting-')) {
      activeStagingPath = String(target);
      activeRmStartedResolve();
      await new Promise((resolve) => { releaseActiveRm = resolve; });
    }
    return origRmActive.call(this, target, opts);
  };
  let activeDeleteRes;
  let activeListDuring = [];
  let activeSavesDuring = [];
  let activeStagingAliveDuring = false;
  try {
    const deleting = settle(call('versions:delete', activeDeleteName));
    await Promise.race([activeRmStarted, sleep(1500)]);
    activeListDuring = await call('versions:list');
    activeSavesDuring = await call('saves:list');
    activeStagingAliveDuring = !!activeStagingPath && fs.existsSync(activeStagingPath);
    if (releaseActiveRm) releaseActiveRm();
    activeDeleteRes = await deleting;
  } finally {
    fs.promises.rm = origRmActive;
    if (releaseActiveRm) releaseActiveRm();
  }
  ok('版本列表清理残留时不会误删正在提交的版本删除目录，删除期间存档列表也不显示其中的幽灵存档',
    !!activeStagingPath && activeStagingAliveDuring
      && !!activeDeleteRes && !!activeDeleteRes.value && activeDeleteRes.value.ok === true
      && !fs.existsSync(activeStagingPath)
      && activeListDuring.some((v) => v.id === '1.0')
      && !activeSavesDuring.some((s) => s.folder === '运行中世界' || String(s.versionId).startsWith('.spl-deleting-')));
  await call('settings:set', { version: '1.0' });

  // 4.3 版本设置里的直连服务器地址：保存时校验 IPv6/端口，非法地址不落盘
  const badServerRes = await settle(Promise.resolve().then(() => call('versions:settings:set', '1.0', { serverAddress: 'foo:bar:baz' })));
  const afterBadServer = await call('versions:settings:get', '1.0');
  ok('versions:settings:set 拒绝非法直连服务器地址并保持旧设置',
    !!badServerRes.error && /直连服务器地址格式不正确/.test(badServerRes.error.message || '')
      && !afterBadServer.serverAddress);
  const goodServerRes = await call('versions:settings:set', '1.0', { serverAddress: '  [2001:db8::1]:25566  ' });
  const afterGoodServer = await call('versions:settings:get', '1.0');
  ok('versions:settings:set 去除首尾空白并保存合法的 IPv6 直连地址',
    goodServerRes.serverAddress === '[2001:db8::1]:25566' && afterGoodServer.serverAddress === '[2001:db8::1]:25566');
  await call('versions:settings:set', '1.0', { serverAddress: '' });

  // 4.5 微软账号续期请求接入启动取消信号：取消后无需等待旧流程收尾即可重启
  await call('settings:set', {
    accounts: [{ id: 'msa-1', name: 'Steve', type: 'msa', accessToken: 'expired-token', msRefreshToken: 'refresh-1', expiresAt: 0 }],
    account: 'msa-1',
    msClientId: 'test-client-id',
  });
  scenario.refreshStub = true;
  scenario.refreshMode = 'hang';
  scenario.refreshCalled = 0;
  scenario.refreshSignals = [];
  const startR = call('launch:start', '1.0');
  const waitRefresh = Date.now() + 1500;
  while (scenario.refreshCalled === 0 && Date.now() < waitRefresh) await sleep(10);
  ok('微软账号过期续期收到本次启动的取消信号', scenario.refreshCalled === 1 && !!scenario.refreshSignals[0] && !scenario.refreshSignals[0].aborted);
  const stopR = await call('launch:stop');
  const oldRefreshAborted = scenario.refreshSignals[0].aborted;
  scenario.refreshMode = 'instant';
  const startR2 = call('launch:start', '1.0');
  const resR2 = await settle(startR2);
  const resR = await settle(startR);
  const statusAfterR = await call('launch:status');
  ok(
    '续期期间取消立即中止请求，旧流程未收尾时新启动直接接管成功',
    stopR.cancelled === true && oldRefreshAborted === true && !!resR.error && resR.error.code === 'LAUNCH_CANCELLED'
      && !!resR2.value && resR2.value.ok === true && statusAfterR.running === true && statusAfterR.starting === false
      && statusAfterR.versionId === '1.0' && scenario.refreshCalled === 2 && scenario.refreshSignals[1] !== scenario.refreshSignals[0]
      && !scenario.refreshSignals[1].aborted
  );
  await call('launch:stop');
  await sleep(30);
  const statusAfterRStop = await call('launch:status');
  ok('续期取消接管后的新游戏停止后状态干净', statusAfterRStop.running === false && statusAfterRStop.starting === false);
  scenario.refreshStub = false;

  // 4.6 全局窗口模式与版本窗口覆盖：默认大小必须回到 854×480，自定义/版本覆盖才使用保存宽高
  scenario.pickMode = 'instant';
  await call('settings:set', { windowMode: 'default', gameWidth: 1280, gameHeight: 720 });
  await call('versions:settings:set', '1.0', { windowMode: '', windowWidth: 0, windowHeight: 0 });
  const okW1 = await call('launch:start', '1.0');
  const optsW1 = scenario.gameProcs[scenario.gameProcs.length - 1].opts;
  ok('全局窗口模式为默认大小时忽略已保存宽高，按 854×480 启动', okW1.ok && optsW1.windowWidth === 854 && optsW1.windowHeight === 480);
  await call('launch:stop');
  await sleep(30);
  await call('settings:set', { windowMode: 'custom' });
  const okW2 = await call('launch:start', '1.0');
  const optsW2 = scenario.gameProcs[scenario.gameProcs.length - 1].opts;
  ok('全局窗口模式为自定义时使用保存的宽高', okW2.ok && optsW2.windowWidth === 1280 && optsW2.windowHeight === 720);
  await call('launch:stop');
  await sleep(30);
  await call('versions:settings:set', '1.0', { windowMode: 'custom', windowWidth: 1024, windowHeight: 600 });
  const okW3 = await call('launch:start', '1.0');
  const optsW3 = scenario.gameProcs[scenario.gameProcs.length - 1].opts;
  ok('版本自定义窗口大小覆盖全局自定义设置', okW3.ok && optsW3.windowWidth === 1024 && optsW3.windowHeight === 600);
  await call('launch:stop');
  await sleep(30);
  await call('versions:settings:set', '1.0', { windowMode: 'default', windowWidth: 1024, windowHeight: 600 });
  const okW4 = await call('launch:start', '1.0');
  const optsW4 = scenario.gameProcs[scenario.gameProcs.length - 1].opts;
  ok('版本显式默认窗口覆盖全局自定义大小并回到 854×480', okW4.ok && optsW4.windowWidth === 854 && optsW4.windowHeight === 480);
  await call('launch:stop');
  await sleep(30);
  await call('versions:settings:set', '1.0', { windowMode: '', windowWidth: 0, windowHeight: 0 });
  await call('settings:set', { windowMode: 'default', gameWidth: 854, gameHeight: 480 });

  // 4.7 窗口尺寸 IPC 防线：负数/空白/超大值不会进入配置，版本设置返回规范化后的实际保存值
  const clampGlobal = await call('settings:set', { gameWidth: -200, gameHeight: 999999 });
  ok('settings:set 将负数/超大游戏窗口宽高规范为 1–16384 整数或默认值',
    clampGlobal.gameWidth === 854 && clampGlobal.gameHeight === 16384);
  const clampGlobal2 = await call('settings:set', { gameWidth: ' 800.6 ', gameHeight: '' });
  ok('settings:set 对字符串宽高去空格并四舍五入，空白高度回退 480',
    clampGlobal2.gameWidth === 801 && clampGlobal2.gameHeight === 480);
  const clampVersion = await call('versions:settings:set', '1.0', { windowMode: 'custom', windowWidth: -5, windowHeight: 999999 });
  const clampVersionSaved = await call('versions:settings:get', '1.0');
  ok('versions:settings:set 规范化版本窗口宽高、持久化并返回实际保存值',
    clampVersion.windowWidth === 854 && clampVersion.windowHeight === 16384
      && clampVersionSaved.windowWidth === 854 && clampVersionSaved.windowHeight === 16384);
  await call('versions:settings:set', '1.0', { windowMode: '', windowWidth: 0, windowHeight: 0 });
  await call('settings:set', { gameWidth: 854, gameHeight: 480 });

  // 4.8 内存上限 IPC 防线：负数归自动、过小抬到 512、超大封顶 1 TB，并真正传入启动选项
  const memNeg = await call('settings:set', { maxMemory: -100 });
  ok('settings:set 将负数全局内存规范为 0（自动）', memNeg.maxMemory === 0);
  const okM1 = await call('launch:start', '1.0');
  const optsM1 = scenario.gameProcs[scenario.gameProcs.length - 1].opts;
  ok('全局负内存被修正后按自动内存启动，不会以负数/512MB 进入启动参数', okM1.ok === true && optsM1.maxMemory === 0);
  await call('launch:stop');
  await sleep(30);
  const memSmall = await call('settings:set', { maxMemory: ' 100 ' });
  const memHuge = await call('settings:set', { maxMemory: 99999999 });
  ok('settings:set 将过小内存抬到 512、超大内存封顶 1048576', memSmall.maxMemory === 512 && memHuge.maxMemory === 1048576);
  const memVerNeg = await call('versions:settings:set', '1.0', { memoryMode: 'custom', maxMemory: -5 });
  ok('versions:settings:set 将负数版本内存规范为自动并返回实际保存值',
    memVerNeg.maxMemory === 0 && memVerNeg.memoryMode === 'auto');
  const okM2 = await call('launch:start', '1.0');
  const optsM2 = scenario.gameProcs[scenario.gameProcs.length - 1].opts;
  ok('版本非法负内存回退自动模式后按自动内存启动，不再使用全局超大数据', okM2.ok === true && optsM2.maxMemory === 0);
  await call('launch:stop');
  await sleep(30);
  const memVerSmall = await call('versions:settings:set', '1.0', { memoryMode: 'custom', maxMemory: 100 });
  const okM3 = await call('launch:start', '1.0');
  const optsM3 = scenario.gameProcs[scenario.gameProcs.length - 1].opts;
  ok('版本内存过小抬到 512 并传入启动参数', memVerSmall.maxMemory === 512 && memVerSmall.memoryMode === 'custom' && okM3.ok === true && optsM3.maxMemory === 512);
  await call('launch:stop');
  await sleep(30);
  await call('versions:settings:set', '1.0', { memoryMode: 'custom', maxMemory: 99999999 });
  const okM4 = await call('launch:start', '1.0');
  const optsM4 = scenario.gameProcs[scenario.gameProcs.length - 1].opts;
  ok('版本超大内存封顶 1048576 并传入启动参数', okM4.ok === true && optsM4.maxMemory === 1048576);
  await call('launch:stop');
  await sleep(30);
  await call('versions:settings:set', '1.0', { memoryMode: '', maxMemory: 0 });
  await call('settings:set', { maxMemory: 0 });

  // 4.9 窗口不透明度 IPC 防线：负数归默认 100、低于 50 抬到 50、超大封顶 100，并同步应用到窗口
  const opNegRes = await call('settings:set', { windowOpacity: -5 });
  const opHugeRes = await call('settings:set', { windowOpacity: 9999 });
  const opSmallRes = await call('settings:set', { windowOpacity: 20 });
  const opStrRes = await call('settings:set', { windowOpacity: ' 88.6 ' });
  ok('settings:set 将窗口不透明度规范为 50–100 整数：负数回退 100、超大封顶 100、过小抬到 50、字符串四舍五入',
    opNegRes.windowOpacity === 100 && opHugeRes.windowOpacity === 100
      && opSmallRes.windowOpacity === 50 && opStrRes.windowOpacity === 89);
  const opacityWin = scenario.windows[0];
  ok('settings:set 将规范化后的窗口不透明度实际应用到主窗口（89%），不向窗口层传入非法小数',
    Math.abs(opacityWin.opacity - 0.89) < 1e-9 && Math.abs(scenario.opacityCalls[scenario.opacityCalls.length - 1] - 0.89) < 1e-9);
  await call('settings:set', { windowOpacity: 100 });

  // 5. 空闲状态停止返回 cancelled=true 且不报错
  const stopIdle = await call('launch:stop');
  ok('空闲状态停止返回 cancelled=true 且状态保持干净', stopIdle.ok && stopIdle.cancelled === true && (await call('launch:status')).running === false);

  // 6. 全局取消任务后立即新开任务：旧任务在自身作用域内继续收尾取消，新任务不被旧控制器误伤
  scenario.javaTaskMode = true;
  scenario.javaTaskCalls = 0;
  const doneBeforeJavaTask = sent.filter((x) => x.channel === 'task:done').length;
  const oldJavaTask = call('java:download', 21);
  const cancelJavaTask = await call('task:cancel');
  ok('task:cancel 立即移除已中止控制器且全局状态恢复干净', cancelJavaTask.ok === true && cancelJavaTask.cancelled === true && net.isCancelled() === false);
  const newJavaTask = call('java:download', 21);
  const oldJavaResult = await oldJavaTask;
  const newJavaResult = await newJavaTask;
  const doneAfterJavaTask = sent.filter((x) => x.channel === 'task:done').slice(doneBeforeJavaTask);
  ok(
    '全局取消后的旧 Java 任务仍被取消，紧接着的新 Java 任务立即开始并成功',
    oldJavaResult.ok === false && /已取消/.test(oldJavaResult.error) && newJavaResult.ok === true
      && newJavaResult.major === 21 && newJavaResult.path === '/fake/java-21' && scenario.javaTaskCalls === 2
      && doneAfterJavaTask.length === 2
      && doneAfterJavaTask.some((x) => x.payload.cancelled === true && /安装 Java 21/.test(x.payload.title))
      && doneAfterJavaTask.some((x) => x.payload.success === true && /安装 Java 21/.test(x.payload.title))
      && net.isCancelled() === false
  );
  scenario.javaTaskMode = false;

  // 7. 账号令牌不能通过设置/账号 IPC 暴露给渲染层，但主进程内部仍保留完整账号数据
  const rawSecretAcc = {
    id: 'privacy-msa', name: 'Privacy', type: 'msa',
    accessToken: 'SECRET_ACCESS_TOKEN', msRefreshToken: 'SECRET_REFRESH_TOKEN',
    expiresAt: Date.now() + 3600 * 1000, skins: [{ url: 'https://example.invalid/skin.png' }],
  };
  const setAccountRes = await call('settings:set', { accounts: [rawSecretAcc], account: 'privacy-msa' });
  const getAccountRes = await call('settings:get');
  const listAccountRes = await call('accounts:list');
  const addAccountRes = await call('accounts:addOffline', 'PrivacyOffline');
  const listAfterAdd = await call('accounts:list');
  const removeAccountRes = await call('accounts:remove', 'privacy-msa');
  const leak = (o) => /SECRET_ACCESS_TOKEN|SECRET_REFRESH_TOKEN|accessToken|msRefreshToken/.test(JSON.stringify(o));
  ok(
    '设置与账号 IPC 不返回访问令牌，仅向渲染层提供展示字段',
    !leak(setAccountRes) && !leak(getAccountRes) && !leak(listAccountRes) && !leak(addAccountRes) && !leak(listAfterAdd) && !leak(removeAccountRes)
      && getAccountRes.accounts.some((a) => a.id === 'privacy-msa' && a.name === 'Privacy' && a.type === 'msa')
      && addAccountRes.name === 'PrivacyOffline' && listAfterAdd.some((a) => a.id === addAccountRes.id)
      && !removeAccountRes.some((a) => a.id === 'privacy-msa')
  );

  // 7.1 微软设备码登录取消：关闭弹窗后晚到的轮询结果不得写回账号；未取消的流程仍正常保存
  const origPollMicrosoft = accountsMod.pollMicrosoft;
  try {
    let releaseMsa = null;
    accountsMod.pollMicrosoft = () => new Promise((resolve) => { releaseMsa = resolve; });
    const pendingPoll = call('accounts:msaPoll', 'dev-cancel-1');
    const waitRelease = Date.now() + 1000;
    while (!releaseMsa && Date.now() < waitRelease) await sleep(5);
    const cancelRes = await call('accounts:msaCancel', 'dev-cancel-1');
    if (releaseMsa) releaseMsa({ id: 'msa-cancelled-1', name: 'Cancelled', type: 'msa', accessToken: 'SECRET_CANCEL', msRefreshToken: 'SECRET_REFRESH', expiresAt: Date.now() + 3600000 });
    const cancelPollRes = await pendingPoll;
    const listAfterCancel = await call('accounts:list');
    const settingsAfterCancel = await call('settings:get');
    ok('取消微软登录后在途轮询成功结果不会写入账号或切换当前账号',
      cancelRes.ok === true && !!cancelPollRes && cancelPollRes.cancelled === true
        && !listAfterCancel.some((a) => a.id === 'msa-cancelled-1') && settingsAfterCancel.account !== 'msa-cancelled-1');

    let preCancelPollCalls = 0;
    accountsMod.pollMicrosoft = async () => { preCancelPollCalls++; return { id: 'msa-should-skip', name: 'Skip', type: 'msa' }; };
    const preCancel = await call('accounts:msaCancel', 'dev-cancel-before');
    const preCancelPoll = await call('accounts:msaPoll', 'dev-cancel-before');
    ok('已取消的设备码再次轮询直接返回 cancelled 且不发起网络请求',
      preCancel.ok === true && preCancelPoll && preCancelPoll.cancelled === true && preCancelPollCalls === 0);

    accountsMod.pollMicrosoft = async () => ({
      id: 'msa-ok-1', name: 'GoodUser', type: 'msa',
      accessToken: 'SECRET_OK_TOKEN', msRefreshToken: 'SECRET_OK_REFRESH', expiresAt: Date.now() + 3600000,
    });
    const okPoll = await call('accounts:msaPoll', 'dev-ok-1');
    const listAfterOk = await call('accounts:list');
    ok('未取消的微软轮询仍正常保存账号并只向渲染层返回公开字段',
      okPoll && okPoll.id === 'msa-ok-1' && okPoll.name === 'GoodUser'
        && listAfterOk.some((a) => a.id === 'msa-ok-1')
        && !/SECRET_OK_TOKEN|SECRET_OK_REFRESH|accessToken|msRefreshToken/.test(JSON.stringify(okPoll)));
    await call('accounts:remove', 'msa-ok-1');
  } finally {
    accountsMod.pollMicrosoft = origPollMicrosoft;
  }

  // 7.2 外置登录取消：关闭弹窗后中止在途请求且不写回账号；预取消不发起认证；未取消仍正常保存
  const origLoginAuthlib = accountsMod.loginAuthlib;
  try {
    let releaseAuthlib = null;
    let authlibSignal = null;
    accountsMod.loginAuthlib = (payload, opts = {}) => {
      authlibSignal = (opts && opts.signal) || null;
      return new Promise((resolve, reject) => {
        releaseAuthlib = resolve;
        if (authlibSignal) authlibSignal.addEventListener('abort', () => {
          const err = new Error('已取消');
          err.name = 'AbortError';
          err.code = 'TASK_CANCELLED';
          reject(err);
        }, { once: true });
      });
    };
    const pendingAuthlib = call('accounts:authlib', {
      server: 'https://example.invalid/api/yggdrasil', username: 'u', password: 'p', requestId: 'auth-cancel-1',
    });
    const waitAuthlib = Date.now() + 1000;
    while (!releaseAuthlib && Date.now() < waitAuthlib) await sleep(5);
    const authCancelRes = await call('accounts:authlibCancel', 'auth-cancel-1');
    if (!authlibSignal && releaseAuthlib) releaseAuthlib({ id: 'auth-cancelled-1', name: 'Cancelled', type: 'authlib', accessToken: 'SECRET_CANCEL' });
    const authCanceled = await pendingAuthlib;
    const listAfterAuthCancel = await call('accounts:list');
    const settingsAfterAuthCancel = await call('settings:get');
    ok('取消外置登录后中止在途请求且不写入账号或切换当前账号',
      authCancelRes.ok === true && !!authlibSignal && authlibSignal.aborted === true
        && !!authCanceled && authCanceled.cancelled === true
        && !listAfterAuthCancel.some((a) => a.id === 'auth-cancelled-1')
        && settingsAfterAuthCancel.account !== 'auth-cancelled-1');

    let preAuthCalls = 0;
    accountsMod.loginAuthlib = async () => { preAuthCalls++; return { id: 'auth-should-skip', name: 'Skip', type: 'authlib' }; };
    const preAuthCancel = await call('accounts:authlibCancel', 'auth-cancel-before');
    const preAuthRes = await call('accounts:authlib', {
      server: 'https://example.invalid/api/yggdrasil', username: 'u', password: 'p', requestId: 'auth-cancel-before',
    });
    ok('已取消的外置登录请求直接返回 cancelled 且不发起认证',
      preAuthCancel.ok === true && !!preAuthRes && preAuthRes.cancelled === true && preAuthCalls === 0);

    accountsMod.loginAuthlib = async (payload, opts = {}) => ({
      id: 'auth-ok-1', name: 'AuthGood', type: 'authlib', server: payload.server,
      accessToken: 'SECRET_AUTH_ACCESS', createdAt: new Date().toISOString(),
    });
    const okAuthRes = await call('accounts:authlib', {
      server: 'https://example.invalid/api/yggdrasil', username: 'good', password: 'p', requestId: 'auth-ok-1',
    });
    const listAfterAuthOk = await call('accounts:list');
    ok('未取消的外置登录仍正常保存账号并只向渲染层返回公开字段',
      okAuthRes && okAuthRes.id === 'auth-ok-1' && okAuthRes.name === 'AuthGood'
        && listAfterAuthOk.some((a) => a.id === 'auth-ok-1')
        && !/SECRET_AUTH_ACCESS|accessToken/.test(JSON.stringify(okAuthRes)));
    await call('accounts:remove', 'auth-ok-1');
  } finally {
    accountsMod.loginAuthlib = origLoginAuthlib;
  }

  // 8. 局域网发现开关与端口设置真正驱动后端：默认开启 4445，关闭后禁止启动监听，端口校验并保存
  const lanDefaults = await call('settings:get');
  ok('联机发现默认开启且监听端口为 4445', lanDefaults.lanEnabled === true && lanDefaults.lanPort === 4445);
  const lanOffSet = await call('settings:set', { lanEnabled: false });
  const lanDenied = await call('lan:start');
  ok(
    '关闭局域网发现后 lan:start 明确拒绝且不会开始监听',
    lanOffSet.lanEnabled === false && lanDenied && lanDenied.ok === false && /关闭/.test(lanDenied.error)
  );
  const lanFixed = await call('settings:set', { lanEnabled: true, lanPort: 70000 });
  const lanCustom = await call('settings:set', { lanPort: 25590 });
  ok(
    '联机端口非法值回退 4445，合法自定义端口可保存',
    lanFixed.lanPort === 4445 && lanCustom.lanPort === 25590 && lanCustom.lanEnabled === true
  );

  // 9. 启动器日志真正按 logLevel 落盘，打开日志目录 IPC 可用，敏感信息不进入日志
  const logDir = path.join(paths.userData, 'logs');
  const logFile = path.join(logDir, 'launcher.log');
  const logSettings = await call('settings:get');
  const startupLog = fs.existsSync(logFile) ? fs.readFileSync(logFile, 'utf8') : '';
  ok(
    'settings:get 返回日志目录，启动时创建 launcher.log 并记录启动与游戏事件',
    logSettings.logDir === logDir && logSettings.logFile === logFile && startupLog.includes('[app] 启动器已启动')
      && startupLog.includes('[launch] 游戏进程已启动') && startupLog.includes('[launch] 请求停止游戏')
      && startupLog.includes('[window] 创建主窗口')
  );
  const debugOn = await call('settings:set', { logLevel: 'debug' });
  const debugLog = fs.readFileSync(logFile, 'utf8');
  ok(
    '日志级别保存为 debug 后立即切换并记录切换事件',
    debugOn.logLevel === 'debug' && debugLog.includes('[settings] 日志级别已切换') && debugLog.includes('"level":"debug"')
  );
  const secretSet = await call('settings:set', {
    aiApiKey: 'SECRET_MAIN_API_KEY_1522',
    accounts: [{ id: 'log-secret', name: 'LogSecret', type: 'msa', accessToken: 'SECRET_MAIN_ACCESS_1522', msRefreshToken: 'SECRET_MAIN_REFRESH_1522' }],
  });
  const secretLog = fs.readFileSync(logFile, 'utf8');
  ok(
    '保存设置时只记录变更键名，API Key 与账号令牌不写入日志',
    secretSet.logLevel === 'debug'
      && secretLog.includes('"keys":["aiApiKey","accounts"]')
      && !/SECRET_MAIN_API_KEY_1522|SECRET_MAIN_ACCESS_1522|SECRET_MAIN_REFRESH_1522/.test(secretLog)
  );
  const badLevel = await call('settings:set', { logLevel: 'verbose' });
  const openLogs = await call('logs:openDir');
  ok(
    '非法日志级别回退 info，logs:openDir 返回实际目录并记录',
    badLevel.logLevel === 'info' && openLogs && openLogs.ok === true && openLogs.dir === logDir
      && fs.readFileSync(logFile, 'utf8').includes('[logs] 打开启动器日志目录')
  );

  // 9b. 内置日志查看器 IPC：读取最近日志与统计、复制到剪贴板、按筛选条件导出脱敏报告
  fs.writeFileSync(path.join(logDir, 'launcher.1.log'), '2026-12-21T07:00:00.000Z [INFO] [app] 历史轮转一\n2026-12-21T07:00:01.000Z [WARN] [net] 历史轮转告警\n', 'utf8');
  fs.writeFileSync(path.join(logDir, 'launcher.2.log'), '2026-12-21T06:00:00.000Z [INFO] [app] 最旧轮转\n', 'utf8');
  const logWinContents = scenario.windows[0].webContents;
  for (const fn of logWinContents.listeners['console-message'] || []) fn({}, 2, '渲染层警告 WARN 1523');
  for (const fn of logWinContents.listeners['console-message'] || []) fn({}, 3, '渲染层异常 ERROR token=SECRET_RENDERER_1523');
  const logRead = await call('logs:read', { maxLines: 500 });
  const logReadText = (logRead.lines || []).join('\n');
  ok(
    'logs:read 返回最近日志、统计与文件列表，渲染层警告/错误脱敏记录',
    logRead && logRead.ok === true && Array.isArray(logRead.lines) && logRead.maxLines === 500
      && logReadText.includes('[app] 启动器已启动') && logReadText.includes('WARN: 渲染层警告 WARN 1523')
      && logReadText.includes('ERROR: 渲染层异常 ERROR token=***') && !logReadText.includes('SECRET_RENDERER_1523')
      && logReadText.includes('历史轮转告警') && logReadText.includes('最旧轮转')
      && logRead.summary && logRead.summary.error >= 1 && logRead.summary.warn >= 2 && logRead.summary.issues === logRead.summary.error + logRead.summary.warn
      && Array.isArray(logRead.files) && logRead.files.length === 3 && logRead.files[0].name === 'launcher.log' && logRead.files[0].current === true
      && logRead.files.map((f) => f.name).join(',') === 'launcher.log,launcher.1.log,launcher.2.log'
      && logRead.selectedFile === 'all' && logRead.scopeLabel === '全部日志（含轮转历史）'
      && logRead.dir === logDir && logRead.file === logFile && logRead.logLevel === 'info'
  );
  const logReadRotated = await call('logs:read', { maxLines: 500, file: 'launcher.1.log' });
  const rotatedLogText = (logReadRotated.lines || []).join('\n');
  ok(
    'logs:read 可按所选轮转文件单独读取并只统计该文件',
    logReadRotated && logReadRotated.ok === true && logReadRotated.selectedFile === 'launcher.1.log'
      && logReadRotated.scopeLabel === '单文件 launcher.1.log'
      && rotatedLogText.includes('历史轮转一') && rotatedLogText.includes('历史轮转告警')
      && !rotatedLogText.includes('最旧轮转') && !rotatedLogText.includes('[app] 启动器已启动')
      && logReadRotated.summary && logReadRotated.summary.total === 2 && logReadRotated.summary.warn === 1 && logReadRotated.summary.error === 0
      && logReadRotated.files.length === 3
  );
  const logReadFallback = await call('logs:read', { maxLines: 500, file: '../config.json' });
  const fallbackLogText = (logReadFallback.lines || []).join('\n');
  ok(
    'logs:read 对未知文件名与路径穿越回退全部日志',
    logReadFallback && logReadFallback.ok === true && logReadFallback.selectedFile === 'all'
      && logReadFallback.scopeLabel === '全部日志（含轮转历史）'
      && fallbackLogText.includes('[app] 启动器已启动') && fallbackLogText.includes('历史轮转告警') && fallbackLogText.includes('最旧轮转')
  );
  const copyLogRes = await call('logs:copy', 'line-a\nline-b');
  const tooBigCopy = await settle(Promise.resolve().then(() => call('logs:copy', 'x'.repeat(2 * 1024 * 1024 + 1))));
  ok(
    'logs:copy 将当前筛选结果写入剪贴板并拒绝超大文本',
    copyLogRes && copyLogRes.ok === true && copyLogRes.chars === 13 && scenario.clipboardText === 'line-a\nline-b'
      && tooBigCopy && tooBigCopy.error && /过大/.test(tooBigCopy.error.message)
  );
  scenario.clipboardText = '';
  const copyTextRes = await call('clipboard:writeText', '192.168.1.20:25566');
  const copyTextMasked = await settle(Promise.resolve().then(() => call('clipboard:writeText', 'z'.repeat(1024 * 1024 + 1))));
  const copyTextBad = await settle(Promise.resolve().then(() => call('clipboard:writeText', 12345)));
  const copyTextHuge = await settle(Promise.resolve().then(() => call('clipboard:writeText', 'y'.repeat(1024 * 1024 + 1))));
  ok(
    'clipboard:writeText 写入房间地址等文本并拒绝遮挡、非文本与超大内容',
    copyTextRes && copyTextRes.ok === true && copyTextRes.chars === 18 && scenario.clipboardText === '192.168.1.20:25566'
      && copyTextMasked && copyTextMasked.error && /过大/.test(copyTextMasked.error.message)
      && scenario.clipboardText === '192.168.1.20:25566'
      && copyTextBad && copyTextBad.error && /文本/.test(copyTextBad.error.message)
      && copyTextHuge && copyTextHuge.error && /过大/.test(copyTextHuge.error.message)
  );
  scenario.saveDialogPath = path.join(tmp, 'launcher-export.log');
  const exportIssues = await call('logs:export', { level: 'issues', query: '渲染层' });
  const exportedText = fs.existsSync(scenario.saveDialogPath) ? fs.readFileSync(scenario.saveDialogPath, 'utf8') : '';
  ok(
    'logs:export 按筛选条件导出脱敏报告并记录导出审计日志',
    exportIssues && exportIssues.ok === true && exportIssues.lines === 2 && exportIssues.path === scenario.saveDialogPath
      && exportedText.includes('StartPro Launcher 启动器日志导出') && exportedText.includes('问题（警告与错误）') && exportedText.includes('搜索「渲染层」')
      && exportedText.includes('导出日志行数: 2') && exportedText.includes('日志范围: 全部日志（含轮转历史）')
      && exportedText.includes('WARN: 渲染层警告 WARN 1523') && exportedText.includes('ERROR: 渲染层异常 ERROR token=***')
      && !exportedText.includes('SECRET_RENDERER_1523') && !exportedText.includes('[app] 启动器已启动')
      && exportIssues.selectedFile === 'all'
      && fs.readFileSync(logFile, 'utf8').includes('[logs] 导出启动器日志') && fs.readFileSync(logFile, 'utf8').includes('"scope":"all"')
  );
  scenario.saveDialogPath = path.join(tmp, 'launcher-export-empty.log');
  const exportEmpty = await call('logs:export', { level: 'errors', query: 'nothing-match-xyz' });
  delete scenario.saveDialogPath;
  const exportCanceled = await call('logs:export', { level: 'all' });
  ok(
    '没有匹配日志时不弹出保存框，取消导出返回 canceled',
    exportEmpty && exportEmpty.ok === false && exportEmpty.empty === true && !fs.existsSync(path.join(tmp, 'launcher-export-empty.log'))
      && exportCanceled && exportCanceled.ok === false && exportCanceled.canceled === true
  );
  scenario.saveDialogPath = path.join(tmp, 'launcher-export-rotated.log');
  const exportRotated = await call('logs:export', { level: 'issues', query: '', file: 'launcher.1.log' });
  const rotatedExportText = fs.existsSync(scenario.saveDialogPath) ? fs.readFileSync(scenario.saveDialogPath, 'utf8') : '';
  ok(
    'logs:export 可按所选轮转文件导出并在报告与审计中记录范围',
    exportRotated && exportRotated.ok === true && exportRotated.lines === 1 && exportRotated.selectedFile === 'launcher.1.log'
      && rotatedExportText.includes('日志范围: 单文件 launcher.1.log') && rotatedExportText.includes('历史轮转告警')
      && !rotatedExportText.includes('历史轮转一') && !rotatedExportText.includes('渲染层警告') && !rotatedExportText.includes('[app] 启动器已启动')
      && fs.readFileSync(logFile, 'utf8').includes('"scope":"launcher.1.log"')
  );
  delete scenario.saveDialogPath;

  // 9c. 诊断与反馈报告 IPC：一键复制/导出时附带脱敏启动器日志、重算评分、目录脱敏与无结果自动重查
  const fakeDiagResult = {
    score: 77,
    counts: { pass: 99, warn: 0, fail: 0, info: 0 },
    generatedAt: '2026-12-21T08:00:00.000Z',
    version: '1.21.4',
    checks: [
      {
        group: 'runtime', id: 'runtime', title: '运行环境', status: 'pass',
        detail: `StartPro 1.5.116 · 配置目录 ${paths.userData} · 游戏目录 ${gameDir} · 用户目录 ${os.homedir()}/spl-diag · accessToken=SECRET_DIAG_COPY_1526`,
      },
      {
        group: 'java', id: 'match', title: 'Java 版本匹配', status: 'warn', detail: '当前版本需要 Java 21',
        fix: { label: '去安装 Java 21', act: 'settings', tab: 'game' },
      },
    ],
  };
  scenario.clipboardText = '';
  const diagCopy = await call('diagnostics:copyReport', { result: fakeDiagResult, file: 'all', level: 'all', query: '' });
  const diagClip = scenario.clipboardText || '';
  ok(
    'diagnostics:copyReport 重算评分并把脱敏诊断与全部启动器日志写入剪贴板',
    diagCopy && diagCopy.ok === true && diagCopy.score === 92 && diagCopy.lines >= 3 && diagCopy.selectedFile === 'all'
      && diagCopy.scopeLabel === '全部日志（含轮转历史）' && diagCopy.bytes === Buffer.byteLength(diagClip, 'utf8')
      && diagClip.startsWith('StartPro Launcher 诊断与日志报告\n') && diagClip.includes('启动器版本: 1.5.116')
      && diagClip.includes('综合评分: 92 / 100（通过 1 · 警告 1 · 失败 0 · 提示 0）')
      && diagClip.includes('检查结论: 发现 1 个建议优化项')
      && diagClip.includes('日志范围: 全部日志（含轮转历史）') && diagClip.includes('附带日志行数: ')
      && diagClip.includes('[通过] 运行环境') && diagClip.includes('建议操作: 去安装 Java 21')
      && diagClip.includes('历史轮转告警') && diagClip.includes('最旧轮转') && diagClip.includes('[app] 启动器已启动')
      && diagClip.includes('accessToken=***') && !diagClip.includes('SECRET_DIAG_COPY_1526')
      && diagClip.includes('<用户目录>/spl-diag') && !diagClip.includes(`${os.homedir()}/spl-diag`)
      && diagClip.includes('<游戏目录>') && !diagClip.includes(`游戏目录 ${gameDir}`)
      && diagClip.includes('配置目录 <配置目录>') && !diagClip.includes(`配置目录 ${paths.userData}`)
      && fs.readFileSync(logFile, 'utf8').includes('[diagnostics] 复制诊断与日志报告')
  );
  scenario.clipboardText = 'UNCHANGED_BY_PREVIEW';
  const diagPreview = await call('diagnostics:previewReport', {
    result: fakeDiagResult, file: 'all', level: 'all', query: '', logs: [],
  });
  ok(
    'diagnostics:previewReport 生成只读预览文本与规整结果，不修改剪贴板并写审计日志',
    diagPreview && diagPreview.ok === true && typeof diagPreview.text === 'string'
      && diagPreview.text.startsWith('StartPro Launcher 诊断与日志报告\n')
      && diagPreview.text.includes('综合评分: 92 / 100（通过 1 · 警告 1 · 失败 0 · 提示 0）')
      && diagPreview.text.includes('历史轮转告警') && diagPreview.text.includes('<游戏目录>')
      && diagPreview.text.includes('配置目录 <配置目录>') && diagPreview.text.includes('<用户目录>/spl-diag')
      && !diagPreview.text.includes('SECRET_DIAG_COPY_1526') && !diagPreview.text.includes(`${gameDir}`)
      && diagPreview.chars === diagPreview.text.length && diagPreview.bytes === Buffer.byteLength(diagPreview.text, 'utf8')
      && diagPreview.score === 92 && diagPreview.lines >= 3 && diagPreview.selectedFile === 'all'
      && diagPreview.scopeLabel === '全部日志（含轮转历史）'
      && diagPreview.result && diagPreview.result.score === 92 && diagPreview.result.checks.length === 2
      && scenario.clipboardText === 'UNCHANGED_BY_PREVIEW'
      && fs.readFileSync(logFile, 'utf8').includes('[diagnostics] 预览诊断与日志报告')
  );
  scenario.clipboardText = '';
  const snapshotCopy = await call('diagnostics:copyReport', {
    result: { checks: [] }, previewId: diagPreview.previewId, file: 'all', level: 'all', query: '',
  });
  const snapshotClip = scenario.clipboardText || '';
  scenario.saveDialogPath = path.join(tmp, 'diag-preview-snapshot-export.txt');
  const snapshotExport = await call('diagnostics:exportReport', {
    result: { checks: [] }, previewId: diagPreview.previewId, file: 'all', level: 'all', query: '',
  });
  const snapshotExportText = fs.existsSync(scenario.saveDialogPath) ? fs.readFileSync(scenario.saveDialogPath, 'utf8') : '';
  delete scenario.saveDialogPath;
  fs.unlinkSync(path.join(tmp, 'diag-preview-snapshot-export.txt'));
  ok(
    '预览后的复制与导出原样复用预览快照，不受预览后新增日志或传入结果变化影响',
    !!diagPreview.previewId && snapshotCopy && snapshotCopy.ok === true
      && snapshotClip === diagPreview.text && snapshotCopy.chars === diagPreview.chars && snapshotCopy.lines === diagPreview.lines
      && snapshotExport && snapshotExport.ok === true && snapshotExportText === diagPreview.text
      && !snapshotClip.includes('预览诊断与日志报告 |') && snapshotClip.includes('综合评分: 92 / 100')
  );
  scenario.saveDialogPath = path.join(tmp, 'diag-report-export.txt');
  const diagExport = await call('diagnostics:exportReport', {
    result: fakeDiagResult, file: '../config.json', level: 'issues', query: '历史轮转',
  });
  const diagExportText = fs.existsSync(scenario.saveDialogPath) ? fs.readFileSync(scenario.saveDialogPath, 'utf8') : '';
  ok(
    'diagnostics:exportReport 按筛选导出诊断报告，未知文件名回退全部日志并记录审计范围',
    diagExport && diagExport.ok === true && diagExport.path === scenario.saveDialogPath && diagExport.score === 92
      && diagExport.lines === 1 && diagExport.selectedFile === 'all' && diagExport.scopeLabel === '全部日志（含轮转历史）'
      && diagExportText.includes('日志范围: 全部日志（含轮转历史）') && diagExportText.includes('附带日志行数: 1')
      && diagExportText.includes('筛选条件: 问题（警告与错误） / 搜索「历史轮转」')
      && diagExportText.includes('历史轮转告警') && !diagExportText.includes('历史轮转一')
      && !diagExportText.includes('[app] 启动器已启动') && !diagExportText.includes('SECRET_RENDERER_1523')
      && fs.readFileSync(logFile, 'utf8').includes('[diagnostics] 导出诊断与日志报告')
      && fs.readFileSync(logFile, 'utf8').includes('"scope":"all"')
  );
  delete scenario.saveDialogPath;
  fs.unlinkSync(path.join(tmp, 'diag-report-export.txt'));
  const diagExportCanceled = await call('diagnostics:exportReport', { result: fakeDiagResult, level: 'all' });
  ok(
    'diagnostics:exportReport 取消保存返回 canceled 且不写文件',
    diagExportCanceled && diagExportCanceled.ok === false && diagExportCanceled.canceled === true
      && !fs.existsSync(path.join(tmp, 'diag-report-export.txt'))
  );
  const origFetch = global.fetch;
  let diagPingCalls = 0;
  global.fetch = async () => {
    diagPingCalls++;
    return { ok: true, status: 200, body: { cancel: async () => {} } };
  };
  try {
    const diagAuto = await call('diagnostics:copyReport', {
      result: { checks: [] }, file: 'all', level: 'all', query: '', logs: ['OutOfMemoryError: Java heap space'],
    });
    const diagAutoText = scenario.clipboardText || '';
    ok(
      'diagnostics:copyReport 在缺少有效检查结果时自动重新执行全面检查并附带日志',
      diagAuto && diagAuto.ok === true && diagPingCalls === 3 && diagAuto.selectedFile === 'all'
        && diagAutoText.includes('StartPro Launcher 诊断与日志报告') && diagAutoText.includes('---- 全面检查结果 ----')
        && diagAutoText.includes('[失败] 最近日志') && diagAutoText.includes('OutOfMemoryError: Java heap space')
        && diagAutoText.includes('日志范围: 全部日志（含轮转历史）') && diagAutoText.includes('---- 启动器日志（已脱敏） ----')
        && /综合评分: \d+ \/ 100/.test(diagAutoText)
    );
    scenario.clipboardText = 'AUTO_PREVIEW_UNCHANGED';
    const pingsBeforePreview = diagPingCalls;
    const diagPreviewAuto = await call('diagnostics:previewReport', {
      result: { checks: [] }, file: 'all', level: 'all', query: '', logs: ['OutOfMemoryError: Java heap space'],
    });
    ok(
      'diagnostics:previewReport 在缺少有效检查结果时自动重新执行全面检查，返回只读预览且不改剪贴板',
      diagPreviewAuto && diagPreviewAuto.ok === true && diagPingCalls === pingsBeforePreview + 3
        && diagPreviewAuto.result && diagPreviewAuto.result.score === diagPreviewAuto.score
        && diagPreviewAuto.result.checks.length > 0 && diagPreviewAuto.text.includes('[失败] 最近日志')
        && diagPreviewAuto.text.includes('OutOfMemoryError: Java heap space')
        && diagPreviewAuto.text.includes('日志范围: 全部日志（含轮转历史）')
        && diagPreviewAuto.chars === diagPreviewAuto.text.length && diagPreviewAuto.lines >= 1
        && scenario.clipboardText === 'AUTO_PREVIEW_UNCHANGED'
    );
  } finally {
    global.fetch = origFetch;
  }

  // 9c-bis. 下载源回退：清单实际走备用源成功后，后续安装镜像与体检必须沿用该源；诊断修复按钮方向随当前源变化
  {
    const origFetchMirror = global.fetch;
    const manifestPayload = { versions: [{ id: '1.21.4', type: 'release', url: 'https://piston-meta.mojang.com/v1/packages/fake/1.21.4.json' }] };
    const jsonFetch = (obj) => ({ ok: true, status: 200, json: async () => obj, text: async () => JSON.stringify(obj), body: { cancel: async () => {} } });
    const stub = (officialDown, bmclDown) => async (url) => {
      const u = String(url);
      if (u.includes('launchermeta.mojang.com/mc/game/version_manifest_v2.json')) {
        if (officialDown) throw new Error('official manifest down');
        return jsonFetch(manifestPayload);
      }
      if (u.includes('bmclapi2.bangbang93.com/mc/game/version_manifest_v2.json')) {
        if (bmclDown) throw new Error('bmcl manifest down');
        return jsonFetch(manifestPayload);
      }
      if (u.includes('api.modrinth.com')) return { ok: true, status: 200, body: { cancel: async () => {} } };
      throw new Error('unexpected fetch ' + u);
    };
    const autoDiag = async () => {
      const r = await call('diagnostics:run', []);
      const checks = (r && r.checks) || [];
      return { manifest: checks.find((c) => c.id === 'manifest'), mirror: checks.find((c) => c.id === 'mirror') };
    };
    try {
      await call('settings:set', { mirror: 'bmclapi' });
      global.fetch = stub(false, true);
      const d0 = await autoDiag();
      const mf1 = await call('manifest:get');
      const d1 = await autoDiag();
      ok(
        'BMCLAPI 清单失败回退官方源后，后续下载镜像与体检沿用官方源，并在回退前建议切换官方源',
        d0.manifest && d0.manifest.status === 'warn' && d0.manifest.fix && d0.manifest.fix.label === '切换官方源' && d0.manifest.fix.mirror === 'official'
          && mf1 && Array.isArray(mf1.versions) && mf1.versions.length === 1
          && d1.manifest && d1.manifest.status === 'pass'
          && d1.mirror && d1.mirror.detail.includes('官方源') && !d1.mirror.detail.includes('BMCLAPI')
      );

      await call('settings:set', { mirror: 'official' });
      global.fetch = stub(true, false);
      const d2 = await autoDiag();
      const mf2 = await call('manifest:get');
      const d3 = await autoDiag();
      ok(
        '官方源清单失败回退 BMCLAPI 后，后续下载镜像与体检沿用 BMCLAPI，且当前源不可用时建议切回 BMCLAPI',
        d2.manifest && d2.manifest.status === 'warn' && d2.manifest.fix && d2.manifest.fix.label === '切换 BMCLAPI' && d2.manifest.fix.mirror === 'bmclapi'
          && mf2 && Array.isArray(mf2.versions) && mf2.versions.length === 1
          && d3.manifest && d3.manifest.status === 'pass'
          && d3.mirror && d3.mirror.detail.includes('BMCLAPI') && !d3.mirror.detail.includes('官方源')
      );
    } finally {
      global.fetch = origFetchMirror;
      try { call('settings:set', { mirror: 'bmclapi' }); } catch {}
    }
  }

  // 9d. 报告脱敏覆盖自定义游戏文件夹列表、配置的 Java 路径与自动探测到的 Java 路径
  const settingsBeforeRedaction = await call('settings:get');
  const versionSettingsBefore = await call('versions:settings:get', '1.0');
  const extraGameFolder = path.join(tmp, 'extra-game-folder');
  const configuredJavaPath = path.join(tmp, 'custom-java', 'bin', 'java.exe');
  const versionJavaPath = path.join(tmp, 'version-java', 'jre', 'bin', 'java.exe');
  const detectedJavaPath = path.join(tmp, 'detected-java', 'jdk-21', 'bin', 'java.exe');
  scenario.detectedJavaPaths = [detectedJavaPath];
  await call('versions:settings:set', '1.0', { javaPath: versionJavaPath });
  await call('settings:set', { javaPath: configuredJavaPath, gameFolders: [gameDir, extraGameFolder] });
  const pathRedactionResult = {
    generatedAt: '2026-12-21T08:00:00.000Z',
    version: '1.21.4',
    checks: [
      {
        group: 'files', id: 'gameDir', title: '游戏目录', status: 'pass',
        detail: `主目录 ${gameDir} · 附加目录 ${extraGameFolder}/saves`,
      },
      {
        group: 'java', id: 'match', title: 'Java 版本匹配', status: 'pass',
        detail: `配置 ${configuredJavaPath} · 版本 ${versionJavaPath} · 探测 ${detectedJavaPath}（Java 21）`,
      },
    ],
  };
  const pathRedactionPreview = await call('diagnostics:previewReport', {
    result: pathRedactionResult, file: 'all', level: 'all', query: '',
  });
  const pathRedactionText = (pathRedactionPreview && pathRedactionPreview.text) || '';
  ok(
    '报告脱敏覆盖全部自定义游戏文件夹、配置/版本/自动探测的 Java 路径',
    pathRedactionPreview && pathRedactionPreview.ok === true
      && pathRedactionText.includes('主目录 <游戏目录>') && pathRedactionText.includes('附加目录 <游戏目录>/saves')
      && pathRedactionText.includes('配置 <Java路径> · 版本 <Java路径> · 探测 <Java路径>')
      && !pathRedactionText.includes('extra-game-folder') && !pathRedactionText.includes('custom-java')
      && !pathRedactionText.includes('version-java') && !pathRedactionText.includes('detected-java') && !pathRedactionText.includes('jdk-21')
  );
  const genericPathResult = {
    generatedAt: '2026-12-21T08:00:00.000Z',
    version: '1.21.4',
    checks: [{
      group: 'runtime', id: 'genericPaths', title: '外部工具与镜像', status: 'pass',
      detail: '工具 /opt/spl-unknown-tool/bin/runner.sh · 缓存 D:\\OtherVendor\\cache\\secret.dat · 镜像 https://bmclapi2.bangbang93.com/maven/a.jar',
    }],
  };
  const genericPathPreview = await call('diagnostics:previewReport', {
    result: genericPathResult, file: 'all', level: 'all', query: '',
  });
  const genericPathText = (genericPathPreview && genericPathPreview.text) || '';
  ok(
    '报告把未预先登记的任意绝对路径统一脱敏为 <本地路径>，并保留镜像 URL',
    genericPathPreview && genericPathPreview.ok === true
      && genericPathText.includes('工具 <本地路径>') && genericPathText.includes('缓存 <本地路径>')
      && genericPathText.includes('镜像 https://bmclapi2.bangbang93.com/maven/a.jar')
      && genericPathText.includes('其他未识别的绝对路径统一替换为 <本地路径>')
      && !genericPathText.includes('spl-unknown-tool') && !genericPathText.includes('runner.sh')
      && !genericPathText.includes('OtherVendor') && !genericPathText.includes('secret.dat')
  );
  scenario.detectedJavaPaths = [];
  await call('versions:settings:set', '1.0', { javaPath: versionSettingsBefore.javaPath || '' });
  await call('settings:set', {
    javaPath: settingsBeforeRedaction.javaPath || '',
    gameFolders: Array.isArray(settingsBeforeRedaction.gameFolders) && settingsBeforeRedaction.gameFolders.length
      ? settingsBeforeRedaction.gameFolders
      : [gameDir],
  });

  // 9e. 配置备份导入：无效日志级别/端口规范化并立即生效、跨机不存在的当前版本保留本机选择、重新绑定联机监听
  const versionsRoot = path.join(gameDir, 'versions');
  const ensureVersionFixture = (id, json) => {
    const dir = path.join(versionsRoot, id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(json), 'utf8');
  };
  ensureVersionFixture('1.21.4', { id: '1.21.4', type: 'release', mainClass: 'net.minecraft.client.main.Main' });
  ensureVersionFixture('1.21.4-Fabric', { id: '1.21.4-Fabric', type: 'fabric', inheritsFrom: '1.21.4', mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient' });
  ensureVersionFixture('1.20.1', { id: '1.20.1', type: 'release', mainClass: 'net.minecraft.client.main.Main' });
  ensureVersionFixture('1.20.1-Fabric', { id: '1.20.1-Fabric', type: 'fabric', inheritsFrom: '1.20.1', mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient' });
  await call('settings:set', { version: '1.21.4', logLevel: 'info', lanEnabled: true, lanPort: 25591, mirror: 'bmclapi' });
  const lanFirst = await call('lan:start');
  const importA = path.join(tmp, 'backup-a.json');
  fs.writeFileSync(importA, JSON.stringify({
    app: 'StartPro Launcher', kind: 'config-backup', version: 1,
    data: {
      version: 'Not-Installed-999', logLevel: 'debug', lanEnabled: false, lanPort: 70000,
      mirror: 'official', windowOpacity: 9999, starredVersions: ['1.21.4', 'ghost'],
    },
  }), 'utf8');
  scenario.openDialogPath = importA;
  const importResA = await call('settings:import');
  const afterImportA = await call('settings:get');
  const importLogA = fs.readFileSync(logFile, 'utf8');
  const importedLogState = await call('logs:read', { maxLines: 200 });
  ok(
    '配置导入忽略本机不存在的当前版本，规范化日志级别、联机端口与窗口不透明度并立即生效',
    lanFirst.ok === true && scenario.lanInstances.length === 1
      && importResA.ok === true && importResA.applied === 6 && importResA.skipped === 1
      && importResA.ignoredVersion === 'Not-Installed-999' && importResA.versionKept === '1.21.4'
      && afterImportA.version === '1.21.4' && afterImportA.logLevel === 'debug'
      && afterImportA.lanEnabled === false && afterImportA.lanPort === 4445
      && afterImportA.mirror === 'official' && afterImportA.windowOpacity === 100
      && afterImportA.starredVersions.join(',') === '1.21.4,ghost'
      && importedLogState.logLevel === 'debug'
      && importLogA.includes('"source":"import"')
      && importLogA.includes('"applied":6') && importLogA.includes('"ignoredVersion":"Not-Installed-999"')
      && scenario.lanInstances[0].closed === true
  );
  const lanAfterImport = await call('lan:start');
  ok(
    '配置导入关闭联机发现后 lan:start 被拒绝，不会沿用旧监听',
    lanAfterImport.ok === false && /关闭/.test(lanAfterImport.error || '') && scenario.lanInstances.length === 1
  );
  const importB = path.join(tmp, 'backup-b.json');
  fs.writeFileSync(importB, JSON.stringify({
    data: { version: '1.21.4', logLevel: 'verbose', lanEnabled: true, lanPort: 26000 },
  }), 'utf8');
  scenario.openDialogPath = importB;
  const importResB = await call('settings:import');
  const afterImportB = await call('settings:get');
  const lanRestart = await call('lan:start');
  ok(
    '配置导入合法版本生效、非法日志级别回退 info，并按新端口重新建立联机监听',
    importResB.ok === true && importResB.applied === 4 && importResB.ignoredVersion === ''
      && afterImportB.version === '1.21.4' && afterImportB.logLevel === 'info'
      && afterImportB.lanEnabled === true && afterImportB.lanPort === 26000
      && lanRestart.ok === true && scenario.lanInstances.length === 2
      && scenario.lanInstances[1].ports[0] === 26000
      && fs.readFileSync(logFile, 'utf8').includes('"level":"info"')
  );
  await call('lan:stop');
  const lanBaseCount = scenario.lanInstances.length;
  scenario.lanFailNext = { message: '无法监听 UDP 26000：端口 26000 已被其他程序占用', code: 'EADDRINUSE' };
  const lanBindFail = await call('lan:start');
  ok(
    'UDP 绑定失败时 lan:start 返回可读错误并释放失败实例',
    lanBindFail.ok === false && /端口 26000 已被其他程序占用/.test(lanBindFail.error || '')
      && scenario.lanInstances.length === lanBaseCount + 1 && scenario.lanInstances[lanBaseCount].closed === true
  );
  scenario.lanWarnings = ['UDP 26000 已绑定，但无法加入组播 224.0.2.60（ENODEV），可能无法自动发现局域网房间'];
  const lanWarned = await call('lan:start');
  ok(
    '监听就绪时透传组播告警，未因告警误判为启动失败',
    lanWarned.ok === true && lanWarned.boundPorts && lanWarned.boundPorts[0] === 26000
      && Array.isArray(lanWarned.warnings) && lanWarned.warnings.some((x) => /无法加入组播/.test(x))
      && scenario.lanInstances.length === lanBaseCount + 2
  );
  scenario.lanStatusHandler({
    ports: [26000], boundPorts: [], active: false, closed: false, warnings: [],
    errors: ['无法监听 UDP 26000：网络接口已断开'], error: '无法监听 UDP 26000：网络接口已断开',
  });
  const lanStatusEvent = sent.filter((x) => x.channel === 'lan:status').pop();
  ok(
    '运行中监听中断通过 lan:status 通知渲染层复位状态',
    !!lanStatusEvent && lanStatusEvent.payload && lanStatusEvent.payload.ok === false
      && lanStatusEvent.payload.active === false && /网络接口已断开/.test(lanStatusEvent.payload.error || '')
  );
  scenario.lanWarnings = [];
  await call('lan:stop');
  scenario.openDialogPath = path.join(tmp, 'no-such-backup.json');
  const importMissing = await call('settings:import');
  ok('配置导入读取不存在的备份文件时返回可读错误而不改设置',
    importMissing.ok === false && /JSON|读取|配置/.test(importMissing.error || ''));
  delete scenario.openDialogPath;

  // 9e-ter. 配置导入：版本级直连地址与枚举值必须逐项校验，非法字段不能原样落盘或清空本机版本设置
  const badSettingsBackup = path.join(tmp, 'backup-bad-version-settings.json');
  fs.writeFileSync(badSettingsBackup, JSON.stringify({
    data: {
      versionSettings: {
        '1.21.4-Fabric': {
          serverAddress: 'foo:bar:baz',
          isolation: 'on',
          memoryMode: 'weird-memory-mode',
          maxMemory: 2048,
          jvmArgs: '-XX:+UseG1GC',
          customInfo: 'KeepMe',
        },
        '1.20.1': {
          serverAddress: '  [2001:db8::1]:25565  ',
          isolation: 'off',
          loginMode: 'online',
          optimizeMem: 'off',
          fullscreen: 'on',
        },
      },
    },
  }));
  scenario.openDialogPath = badSettingsBackup;
  const importBadSettings = await call('settings:import');
  const badSettingsFabric = await call('versions:settings:get', '1.21.4-Fabric');
  const badSettingsForge = await call('versions:settings:get', '1.20.1');
  ok(
    '配置导入逐项剔除非法版本直连地址与枚举值，并保留同一条目其它合法设置',
    importBadSettings.ok === true && importBadSettings.applied === 1
      && importBadSettings.invalidFields === 2 && importBadSettings.versionSettingsIgnored === 2
      && importBadSettings.skipped === 2
      && !('serverAddress' in badSettingsFabric) && !('memoryMode' in badSettingsFabric)
      && badSettingsFabric.isolation === 'on' && badSettingsFabric.maxMemory === 2048
      && badSettingsFabric.jvmArgs === '-XX:+UseG1GC' && badSettingsFabric.customInfo === 'KeepMe'
      && badSettingsForge.serverAddress === '[2001:db8::1]:25565' && badSettingsForge.isolation === 'off'
      && badSettingsForge.loginMode === 'online' && badSettingsForge.optimizeMem === 'off'
      && badSettingsForge.fullscreen === 'on'
  );
  const badGlobalBefore = await call('settings:get');
  const badGlobalBackup = path.join(tmp, 'backup-bad-global-settings.json');
  fs.writeFileSync(badGlobalBackup, JSON.stringify({
    data: {
      customInfo: 'ValidatedBackup',
      themeColor: 'not-a-color',
      mirror: 'weird-mirror',
      windowMode: 'weird-window',
      skinModel: 'weird-skin',
      titleBar: 'weird-title',
      launcherVisibility: 'weird-visibility',
      processPriority: 'weird-priority',
      aiProvider: 'weird-ai',
    },
  }));
  scenario.openDialogPath = badGlobalBackup;
  const importBadGlobal = await call('settings:import');
  const badGlobalAfter = await call('settings:get');
  ok(
    '配置导入拒绝非法主题色/枚举字段并保留其他合法设置',
    importBadGlobal.ok === true && importBadGlobal.applied === 1
      && importBadGlobal.invalidFields === 8 && importBadGlobal.skipped === 8
      && badGlobalAfter.customInfo === 'ValidatedBackup'
      && badGlobalAfter.themeColor === badGlobalBefore.themeColor
      && badGlobalAfter.mirror === badGlobalBefore.mirror
      && badGlobalAfter.windowMode === badGlobalBefore.windowMode
      && badGlobalAfter.skinModel === badGlobalBefore.skinModel
      && badGlobalAfter.titleBar === badGlobalBefore.titleBar
      && badGlobalAfter.launcherVisibility === badGlobalBefore.launcherVisibility
      && badGlobalAfter.processPriority === badGlobalBefore.processPriority
      && badGlobalAfter.aiProvider === badGlobalBefore.aiProvider
  );
  await call('settings:set', { customInfo: badGlobalBefore.customInfo || '' });
  await call('versions:settings:set', 'ImportWipeCheck', { serverAddress: 'play.example.com:25565', isolation: 'on' });
  const wipedVersionBackup = path.join(tmp, 'backup-all-invalid-version-settings.json');
  fs.writeFileSync(wipedVersionBackup, JSON.stringify({
    data: {
      versionSettings: {
        ImportWipeCheck: { serverAddress: 'bad:bad:bad', isolation: 'weird' },
      },
    },
  }));
  scenario.openDialogPath = wipedVersionBackup;
  const importAllBadVersion = await call('settings:import');
  const wipeCheckAfter = await call('versions:settings:get', 'ImportWipeCheck');
  ok(
    '配置导入的版本设置全部无效时整体跳过，不清空本机已有版本设置',
    importAllBadVersion.ok === false && /都已跳过/.test(importAllBadVersion.error || '')
      && importAllBadVersion.invalidFields === 2 && importAllBadVersion.versionSettingsIgnored === 2
      && importAllBadVersion.skipped === 2
      && wipeCheckAfter.serverAddress === 'play.example.com:25565' && wipeCheckAfter.isolation === 'on'
  );
  delete scenario.openDialogPath;

  // 9e-bis. 个性化背景：清除后不能被背景目录回退扫描复活；目录回退按修改时间取最新文件
  const bgSrc = path.join(tmp, 'picked-bg.png');
  fs.writeFileSync(bgSrc, Buffer.from('spl-background-test-image'));
  scenario.openDialogPath = bgSrc;
  const pickedBg = await call('personal:pickBackground');
  const bgBeforeClear = await call('personal:getBackground');
  const clearedBg = await call('personal:clearBackground');
  const bgAfterClear = await call('personal:getBackground');
  delete scenario.openDialogPath;
  ok(
    '清除个性化背景后 getBackground 返回未设置，不再回退加载已清除的背景文件',
    pickedBg.ok === true && bgBeforeClear.ok === true
      && clearedBg.ok === true && bgAfterClear.ok === false
      && !bgAfterClear.dataUrl && !bgAfterClear.path
  );
  const bgDir = path.join(paths.userData, 'background');
  fs.rmSync(bgDir, { recursive: true, force: true });
  fs.mkdirSync(bgDir, { recursive: true });
  const oldAutoBg = path.join(bgDir, 'z-old.png');
  const newAutoBg = path.join(bgDir, 'a-new.png');
  fs.writeFileSync(oldAutoBg, Buffer.from('old-background'));
  fs.writeFileSync(newAutoBg, Buffer.from('new-background'));
  fs.utimesSync(oldAutoBg, new Date(2026, 0, 1), new Date(2026, 0, 1));
  fs.utimesSync(newAutoBg, new Date(2026, 0, 2), new Date(2026, 0, 2));
  await call('settings:set', { backgroundImage: '', backgroundCleared: false });
  const autoBg = await call('personal:getBackground');
  ok(
    '未清除状态下背景目录回退按修改时间选择最新图片，而不是按文件名排序',
    autoBg.ok === true && autoBg.path === newAutoBg
  );
  fs.rmSync(bgDir, { recursive: true, force: true });

  // 9f. 彗星端安装主进程兜底：只接受当前 Fabric 版本对应的受支持游戏版本，不能绕过渲染层门禁
  const smVanilla = await call('starmoon:install', { mcVersion: '1.21.4', versionId: '1.21.4' });
  ok(
    '彗星端安装拒绝原版/非 Fabric 版本且不触发下载',
    smVanilla.ok === false && /不是 Fabric/.test(smVanilla.error || '') && scenario.starmoonCalls.length === 0
  );
  const smMismatch = await call('starmoon:install', { mcVersion: '1.20.1', versionId: '1.21.4-Fabric' });
  ok(
    '彗星端安装拒绝游戏版本与当前 Fabric 版本不匹配的包',
    smMismatch.ok === false && /不匹配/.test(smMismatch.error || '') && /1\.21\.4/.test(smMismatch.error || '') && scenario.starmoonCalls.length === 0
  );
  ensureVersionFixture('1.19.2', { id: '1.19.2', type: 'release', mainClass: 'net.minecraft.client.main.Main' });
  ensureVersionFixture('1.19.2-Fabric', { id: '1.19.2-Fabric', type: 'fabric', inheritsFrom: '1.19.2', mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient' });
  const smUnsupported = await call('starmoon:install', { mcVersion: '1.19.2', versionId: '1.19.2-Fabric' });
  ok(
    '彗星端安装拒绝没有对应官方包的 Minecraft 版本',
    smUnsupported.ok === false && /没有找到/.test(smUnsupported.error || '') && /1\.19\.2/.test(smUnsupported.error || '') && scenario.starmoonCalls.length === 0
  );
  const smOk = await call('starmoon:install', { mcVersion: '1.21.4', versionId: '1.21.4-Fabric' });
  const smCall = scenario.starmoonCalls[0] || {};
  ok(
    '彗星端安装对匹配的当前 Fabric 版本放行并把包放进该版本 mods',
    smOk.ok === true && smOk.fileName === 'star-moon-1.21.4.jar' && smOk.versionId === '1.21.4-Fabric'
      && scenario.starmoonCalls.length === 1 && smCall.mcVersion === '1.21.4'
      && smCall.versionId === '1.21.4-Fabric' && smCall.gameDir === gameDir && smCall.isolation === true
  );

  // 9.9 截图目录：版本隔离开启且选中版本时，打开游戏真实写入的 versions/<id>/screenshots
  scenario.openedPaths = [];
  await call('settings:set', { version: '1.0', versionIsolation: true });
  const openIsoShots = await call('screenshots:openDir');
  const isoShotsDir = path.join(gameDir, 'versions', '1.0', 'screenshots');
  ok(
    '版本隔离开启时「截图目录」打开当前版本的 screenshots 并创建目录',
    openIsoShots.ok === true && openIsoShots.dir === isoShotsDir
      && fs.existsSync(isoShotsDir) && fs.statSync(isoShotsDir).isDirectory()
      && scenario.openedPaths[scenario.openedPaths.length - 1] === isoShotsDir
  );
  await call('settings:set', { versionIsolation: false });
  const openGlobalShots = await call('screenshots:openDir');
  await call('settings:set', { version: '', versionIsolation: true });
  const openNoVersionShots = await call('screenshots:openDir');
  const globalShotsDir = path.join(gameDir, 'screenshots');
  ok(
    '关闭版本隔离或未选择版本时「截图目录」回退到全局 screenshots',
    openGlobalShots.ok === true && openGlobalShots.dir === globalShotsDir
      && openNoVersionShots.ok === true && openNoVersionShots.dir === globalShotsDir
      && scenario.openedPaths.slice(-2).every((p) => p === globalShotsDir)
  );
  scenario.openPathError = '系统拒绝打开截图目录';
  const failedShotsDir = await settle(call('screenshots:openDir'));
  scenario.openPathError = '';
  ok(
    '截图目录打开失败会返回明确错误而不是静默成功',
    !!(failedShotsDir.error && /系统拒绝打开截图目录/.test(failedShotsDir.error.message || ''))
  );
  const ghostShotDir = path.join(gameDir, 'versions', '.spl-deleting-999999-1700000000000-abc123', 'screenshots');
  fs.mkdirSync(ghostShotDir, { recursive: true });
  fs.writeFileSync(path.join(ghostShotDir, 'GhostShot.png'), 'png', 'utf8');
  fs.writeFileSync(path.join(isoShotsDir, 'RealIsoShot.png'), 'png', 'utf8');
  const ghostShotList = await call('screenshots:list');
  ok('主进程截图列表过滤版本删除临时目录中的幽灵截图并保留当前版本截图',
    ghostShotList.some((x) => x.name === 'RealIsoShot.png' && x.versionId === '1.0')
      && !ghostShotList.some((x) => x.name === 'GhostShot.png'));

  const backupDir = path.join(gameDir, 'backups', 'saves');
  scenario.openPathError = '系统拒绝打开备份目录';
  const failedBackupDir = await settle(call('saves:backupOpenDir'));
  scenario.openPathError = '';
  scenario.openedPaths.length = 0;
  const openBackupDir = await call('saves:backupOpenDir');
  ok(
    '备份目录打开失败会返回明确错误，成功时返回实际目录并等待系统打开',
    !!(failedBackupDir.error && /系统拒绝打开备份目录/.test(failedBackupDir.error.message || ''))
      && openBackupDir && openBackupDir.ok === true && openBackupDir.dir === backupDir
      && fs.existsSync(backupDir) && fs.statSync(backupDir).isDirectory()
      && scenario.openedPaths.includes(backupDir)
  );

  // 9.905 备份目录、截图目录与存档根异常时 IPC 给出明确中文错误，不再抛出底层 EEXIST/ENOENT
  const altShotFileGame = path.join(tmp, 'alt-shot-file-game');
  fs.mkdirSync(altShotFileGame, { recursive: true });
  fs.writeFileSync(path.join(altShotFileGame, 'screenshots'), 'keep-shot-file');
  await call('settings:set', { gameDir: altShotFileGame, version: '', versionIsolation: false });
  scenario.openedPaths.length = 0;
  const badShotOpenIpc = await settle(call('screenshots:openDir'));
  ok('顶层 screenshots 是普通文件时截图目录 IPC 明确报错且不调用系统打开',
    !!(badShotOpenIpc.error && /截图目录 screenshots 不是文件夹/.test(badShotOpenIpc.error.message || ''))
      && scenario.openedPaths.length === 0
      && fs.readFileSync(path.join(altShotFileGame, 'screenshots'), 'utf8') === 'keep-shot-file');

  const altBackupSlotGame = path.join(tmp, 'alt-backup-slot-game');
  const altBackupWorld = path.join(altBackupSlotGame, 'saves', '备份槽异常世界');
  fs.mkdirSync(altBackupWorld, { recursive: true });
  fs.writeFileSync(path.join(altBackupWorld, 'level.dat'), 'alt-level');
  fs.mkdirSync(path.join(altBackupSlotGame, 'backups'), { recursive: true });
  fs.writeFileSync(path.join(altBackupSlotGame, 'backups', 'saves'), 'keep-backup-slot-file');
  await call('settings:set', { gameDir: altBackupSlotGame, version: '', versionIsolation: false });
  const badBkListIpc = await settle(call('saves:backups'));
  const badBkSaveIpc = await settle(call('saves:backup', altBackupWorld));
  scenario.openedPaths.length = 0;
  const badBkOpenIpc = await settle(call('saves:backupOpenDir'));
  ok('backups/saves 是普通文件时备份列表、新建备份和打开备份目录都明确报错且文件不变',
    !!(badBkListIpc.error && /备份目录 backups\/saves 不是文件夹/.test(badBkListIpc.error.message || ''))
      && !!(badBkSaveIpc.error && /备份目录 backups\/saves 不是文件夹/.test(badBkSaveIpc.error.message || ''))
      && !!(badBkOpenIpc.error && /备份目录 backups\/saves 不是文件夹/.test(badBkOpenIpc.error.message || ''))
      && scenario.openedPaths.length === 0
      && fs.readFileSync(path.join(altBackupSlotGame, 'backups', 'saves'), 'utf8') === 'keep-backup-slot-file');

  const altSavesFileGame = path.join(tmp, 'alt-saves-file-game');
  fs.mkdirSync(altSavesFileGame, { recursive: true });
  fs.writeFileSync(path.join(altSavesFileGame, 'saves'), 'keep-saves-file');
  const dummyImportZip = path.join(tmp, 'dummy-import.zip');
  fs.writeFileSync(dummyImportZip, 'PK');
  await call('settings:set', { gameDir: altSavesFileGame, version: '', versionIsolation: false });
  scenario.openDialogPath = dummyImportZip;
  const badImportIpc = await settle(call('saves:import'));
  delete scenario.openDialogPath;
  ok('顶层 saves 是普通文件时导入存档 IPC 明确报错且原文件保持不变',
    !!(badImportIpc.error && /存档目录 saves 不是文件夹/.test(badImportIpc.error.message || ''))
      && fs.readFileSync(path.join(altSavesFileGame, 'saves'), 'utf8') === 'keep-saves-file'
      && !fs.existsSync(path.join(altSavesFileGame, 'backups')));

  const altGameFile = path.join(tmp, 'alt-game-is-file');
  fs.writeFileSync(altGameFile, 'not-a-directory');
  await call('settings:set', { gameDir: altGameFile, version: '', versionIsolation: false });
  const badGameSavesIpc = await settle(call('saves:list'));
  const badGameShotsIpc = await settle(call('screenshots:list'));
  ok('游戏目录本身是普通文件时存档与截图列表明确报上级路径不是文件夹',
    !!(badGameSavesIpc.error && /无法检查存档目录 saves：上级路径不是文件夹/.test(badGameSavesIpc.error.message || ''))
      && !!(badGameShotsIpc.error && /无法检查截图目录 screenshots：上级路径不是文件夹/.test(badGameShotsIpc.error.message || '')));

  scenario.openedPaths.length = 0;
  await call('settings:set', { gameDir, version: '1.0', versionIsolation: true });

  // 9.91 存档内部软链接：IPC 列表不读取外部图标，备份拒绝打包指向存档目录外的文件
  const ipcMetaWorld = path.join(gameDir, 'saves', 'IPC边界世界');
  fs.mkdirSync(ipcMetaWorld, { recursive: true });
  fs.writeFileSync(path.join(ipcMetaWorld, 'level.dat'), 'ipc-level');
  const ipcSecretIcon = path.join(tmp, 'ipc-secret-icon.png');
  fs.writeFileSync(ipcSecretIcon, 'IPC_TOP_SECRET_ICON');
  fs.symlinkSync(ipcSecretIcon, path.join(ipcMetaWorld, 'icon.png'), 'file');
  const ipcSaveList = await call('saves:list');
  const ipcWorldEntry = ipcSaveList.find((s) => s.folder === 'IPC边界世界');
  ok(
    '存档列表 IPC 不读取指向存档目录外的图标文件',
    !!ipcWorldEntry && ipcWorldEntry.icon === null
      && !JSON.stringify(ipcWorldEntry).includes(Buffer.from('IPC_TOP_SECRET_ICON').toString('base64'))
  );
  const ipcSecretFile = path.join(tmp, 'ipc-secret.txt');
  fs.writeFileSync(ipcSecretFile, 'IPC_TOP_SECRET_BACKUP');
  fs.symlinkSync(ipcSecretFile, path.join(ipcMetaWorld, '外链.txt'), 'file');
  const ipcBackupBefore = await call('saves:backups');
  const ipcBackupFailed = await settle(call('saves:backup', ipcMetaWorld));
  const ipcBackupAfter = await call('saves:backups');
  ok(
    '存档备份 IPC 拒绝包含外部文件软链接的世界且不生成新备份',
    !!(ipcBackupFailed.error && /指向存档目录外/.test(ipcBackupFailed.error.message || ''))
      && ipcBackupAfter.length === ipcBackupBefore.length
      && !ipcBackupAfter.some((b) => b.name.startsWith('IPC边界世界-'))
  );
  await call('settings:set', { version: '1.0', versionIsolation: true });

  // 9.92 本地回收站边界：.spl-trash 被重定向时必须拒绝移动，源目录保持原位且外部不落文件
  const outsideTrashDir = path.join(tmp, '外部回收站目录');
  fs.mkdirSync(outsideTrashDir, { recursive: true });
  const trashProbeWorld = path.join(gameDir, 'saves', '回收站边界世界');
  fs.mkdirSync(trashProbeWorld, { recursive: true });
  fs.writeFileSync(path.join(trashProbeWorld, 'level.dat'), 'trash-boundary');
  const trashLinkPath = path.join(gameDir, '.spl-trash');
  fs.rmSync(trashLinkPath, { recursive: true, force: true });
  fs.symlinkSync(outsideTrashDir, trashLinkPath, process.platform === 'win32' ? 'junction' : 'dir');
  scenario.trashFail = true;
  scenario.trashCalls.length = 0;
  const blockedTrash = await settle(call('saves:delete', trashProbeWorld));
  const blockedTrashMessage = blockedTrash.error ? String(blockedTrash.error.message || blockedTrash.error) : '';
  ok(
    '本地回收站 .spl-trash 指向游戏目录外时拒绝删除存档，存档保持原位且外部目录不写入文件',
    !!blockedTrash.error && /回收站/.test(blockedTrashMessage) && /(重定向|游戏目录外)/.test(blockedTrashMessage)
      && scenario.trashCalls.length === 1 && fs.existsSync(trashProbeWorld)
      && fs.readdirSync(outsideTrashDir).length === 0
  );
  if (process.platform === 'win32') {
    try { fs.rmdirSync(trashLinkPath); } catch {}
  } else {
    fs.unlinkSync(trashLinkPath);
  }
  const localMoved = await call('saves:delete', trashProbeWorld);
  const localMovedPath = localMoved && localMoved.trashPath ? path.resolve(localMoved.trashPath) : '';
  const localTrashRoot = path.join(gameDir, '.spl-trash');
  ok(
    '本地回收站目录正常时退回移动成功并保留源名称，返回的归档路径位于 .spl-trash 内',
    localMoved && localMoved.ok === true && localMoved.trashed === false
      && !fs.existsSync(trashProbeWorld) && !!localMovedPath
      && path.dirname(localMovedPath) === path.resolve(localTrashRoot)
      && /回收站边界世界$/.test(path.basename(localMovedPath)) && fs.existsSync(localMovedPath)
  );
  scenario.trashFail = false;
  fs.rmSync(localTrashRoot, { recursive: true, force: true });
  fs.rmSync(outsideTrashDir, { recursive: true, force: true });

  // 9.93 软链接别名删除：删除别名时必须移动真实目标并清理别名，避免“删完还在”或真实数据残留
  let saveAliasChecked = false;
  try {
    const aliasGroup = path.join(gameDir, 'saves', '别名分组');
    const aliasTarget = path.join(aliasGroup, '真实世界');
    fs.mkdirSync(aliasTarget, { recursive: true });
    fs.writeFileSync(path.join(aliasTarget, 'level.dat'), 'ALIAS_WORLD');
    const saveAliasPath = path.join(gameDir, 'saves', '别名世界');
    fs.symlinkSync(aliasTarget, saveAliasPath, process.platform === 'win32' ? 'junction' : 'dir');
    const aliasListBefore = await call('saves:list');
    const aliasRow = aliasListBefore.find((x) => x.folder === '别名世界');
    scenario.trashCalls.length = 0;
    const aliasDelete = await call('saves:delete', saveAliasPath);
    ok(
      '删除软链接别名存档时移动其真实目标并移除别名，返回 isAlias/aliasRemoved 状态',
      !!aliasRow && aliasRow.isAlias === true
        && aliasDelete && aliasDelete.ok === true && aliasDelete.trashed === true
        && aliasDelete.isAlias === true && aliasDelete.aliasRemoved === true
        && scenario.trashCalls.length === 1 && path.resolve(scenario.trashCalls[0]) === path.resolve(fs.realpathSync(aliasGroup) + path.sep + '真实世界')
        && !fs.existsSync(aliasTarget) && !fs.existsSync(saveAliasPath)
    );

    scenario.trashFail = true;
    const fallbackTarget = path.join(gameDir, 'saves', '分组二', '本地回收真实世界');
    fs.mkdirSync(fallbackTarget, { recursive: true });
    fs.writeFileSync(path.join(fallbackTarget, 'level.dat'), 'LOCAL_ALIAS');
    const fallbackAlias = path.join(gameDir, 'saves', '本地回收别名');
    fs.symlinkSync(fallbackTarget, fallbackAlias, process.platform === 'win32' ? 'junction' : 'dir');
    const fallbackDelete = await call('saves:delete', fallbackAlias);
    const fallbackTrash = fallbackDelete && fallbackDelete.trashPath ? path.resolve(fallbackDelete.trashPath) : '';
    ok(
      '系统回收站不可用时删除别名存档，真实目标完整移入 .spl-trash 且别名被移除',
      fallbackDelete && fallbackDelete.ok === true && fallbackDelete.trashed === false
        && fallbackDelete.isAlias === true && fallbackDelete.aliasRemoved === true
        && !!fallbackTrash && fs.existsSync(path.join(fallbackTrash, 'level.dat'))
        && fs.readFileSync(path.join(fallbackTrash, 'level.dat'), 'utf8') === 'LOCAL_ALIAS'
        && !fs.existsSync(fallbackTarget) && !fs.existsSync(fallbackAlias)
    );
    scenario.trashFail = false;

    const shotNested = path.join(gameDir, 'screenshots', '相册分组');
    fs.mkdirSync(shotNested, { recursive: true });
    const shotTarget = path.join(shotNested, 'Nested.png');
    fs.writeFileSync(shotTarget, 'PNGDATA');
    const shotAliasPath = path.join(gameDir, 'screenshots', 'ShotAlias.png');
    fs.symlinkSync(shotTarget, shotAliasPath, 'file');
    const shotAliasList = await call('screenshots:list');
    const shotRow = shotAliasList.find((x) => x.name === 'ShotAlias.png');
    scenario.trashCalls.length = 0;
    const shotAliasDelete = await call('screenshots:delete', shotAliasPath);
    ok(
      '删除软链接别名截图时移动其真实图片并移除别名，返回 isAlias/aliasRemoved 状态',
      !!shotRow && shotRow.isAlias === true
        && shotAliasDelete && shotAliasDelete.ok === true && shotAliasDelete.trashed === true
        && shotAliasDelete.isAlias === true && shotAliasDelete.aliasRemoved === true
        && scenario.trashCalls.length === 1 && path.resolve(scenario.trashCalls[0]) === path.resolve(shotTarget)
        && !fs.existsSync(shotTarget) && !fs.existsSync(shotAliasPath)
    );

    const linkEntryExists = (p) => { try { fs.lstatSync(p); return true; } catch { return false; } };
    const dirLinkType = process.platform === 'win32' ? 'junction' : 'dir';
    const multiGroup = path.join(gameDir, 'saves', '多别名分组');
    const multiTarget = path.join(multiGroup, '共享真实世界');
    fs.mkdirSync(multiTarget, { recursive: true });
    fs.writeFileSync(path.join(multiTarget, 'level.dat'), 'MULTI_ALIAS');
    const multiAliasA = path.join(gameDir, 'saves', '多别名甲');
    const multiAliasB = path.join(gameDir, 'versions', '1.0', 'saves', '多别名乙');
    fs.mkdirSync(path.dirname(multiAliasB), { recursive: true });
    fs.symlinkSync(multiTarget, multiAliasA, dirLinkType);
    fs.symlinkSync(multiTarget, multiAliasB, dirLinkType);
    const multiList = await call('saves:list');
    const multiRow = multiList.find((x) => x.folder === '多别名甲');
    scenario.trashCalls.length = 0;
    const multiDelete = await call('saves:delete', multiAliasA);
    ok(
      '删除一个存档别名时同步清理普通根与版本隔离根下指向同一真实世界的其余别名',
      !!multiRow && multiRow.isAlias === true
        && multiDelete && multiDelete.ok === true && multiDelete.isAlias === true
        && multiDelete.aliasRemoved === true && multiDelete.aliasesRemoved === 2
        && scenario.trashCalls.length === 1 && path.resolve(scenario.trashCalls[0]) === path.resolve(fs.realpathSync(multiGroup) + path.sep + '共享真实世界')
        && !fs.existsSync(multiTarget) && !linkEntryExists(multiAliasA) && !linkEntryExists(multiAliasB)
    );

    const realCleanTarget = path.join(gameDir, 'saves', '多别名真实世界');
    fs.mkdirSync(realCleanTarget, { recursive: true });
    fs.writeFileSync(path.join(realCleanTarget, 'level.dat'), 'REAL_CLEAN');
    const realCleanAlias = path.join(gameDir, 'versions', '1.0', 'saves', '多别名真实别名');
    fs.mkdirSync(path.dirname(realCleanAlias), { recursive: true });
    fs.symlinkSync(realCleanTarget, realCleanAlias, dirLinkType);
    const realCleanList = await call('saves:list');
    const realCleanRow = realCleanList.find((x) => x.folder === '多别名真实世界');
    scenario.trashCalls.length = 0;
    const realCleanDelete = await call('saves:delete', realCleanTarget);
    ok(
      '删除真实存档时一并清理版本隔离根下指向它的残留别名',
      !!realCleanRow && realCleanRow.isAlias === false
        && realCleanDelete && realCleanDelete.ok === true && realCleanDelete.isAlias === false
        && realCleanDelete.aliasRemoved === true && realCleanDelete.aliasesRemoved === 1
        && scenario.trashCalls.length === 1 && path.resolve(scenario.trashCalls[0]) === path.resolve(realCleanTarget)
        && !fs.existsSync(realCleanTarget) && !linkEntryExists(realCleanAlias)
    );

    const realShotPath = path.join(gameDir, 'screenshots', '多别名真实截图.png');
    fs.writeFileSync(realShotPath, 'PNG_MULTI');
    const realShotAlias = path.join(gameDir, 'versions', '1.0', 'screenshots', '多别名截图别名.png');
    fs.mkdirSync(path.dirname(realShotAlias), { recursive: true });
    fs.symlinkSync(realShotPath, realShotAlias, 'file');
    const realShotList = await call('screenshots:list');
    const realShotRow = realShotList.find((x) => x.name === '多别名真实截图.png');
    scenario.trashCalls.length = 0;
    const realShotDelete = await call('screenshots:delete', realShotPath);
    ok(
      '删除真实截图时一并清理版本隔离根下指向它的残留别名',
      !!realShotRow && realShotRow.isAlias === false
        && realShotDelete && realShotDelete.ok === true && realShotDelete.isAlias === false
        && realShotDelete.aliasRemoved === true && realShotDelete.aliasesRemoved === 1
        && scenario.trashCalls.length === 1 && path.resolve(scenario.trashCalls[0]) === path.resolve(realShotPath)
        && !fs.existsSync(realShotPath) && !linkEntryExists(realShotAlias)
    );
    saveAliasChecked = true;
  } catch (e) {
    if (e && (e.code === 'EPERM' || e.code === 'EACCES')) {
      console.log('SKIP 当前平台无法创建符号链接，跳过别名删除断言');
    } else {
      throw e;
    }
  }
  if (!saveAliasChecked) console.log('SKIP 软链接别名删除用例未执行');
  fs.rmSync(path.join(gameDir, '.spl-trash'), { recursive: true, force: true });
  fs.rmSync(path.join(gameDir, 'screenshots'), { recursive: true, force: true });
  scenario.trashFail = false;

  // 10. 主窗口位置与尺寸持久化：主屏居中、防抖保存、最小尺寸、最大化忽略、关闭冲刷、恢复与离屏回退
  const mainWin = scenario.windows[0];
  const initialSettings = await call('settings:get');
  ok(
    '主窗口首次启动按默认尺寸 1024×640 在主屏居中创建，未提前写入坐标配置',
    !!mainWin && initialSettings.launcherWidth === 1024 && initialSettings.launcherHeight === 640
      && mainWin.opts.width === 1024 && mainWin.opts.height === 640
      && mainWin.opts.x === 448 && mainWin.opts.y === 220
      && initialSettings.launcherX === undefined && initialSettings.launcherY === undefined
  );
  mainWin.x = 120;
  mainWin.y = 80;
  mainWin.size = [1280, 720];
  mainWin.emit('resize');
  mainWin.emit('move');
  await sleep(700);
  const savedBounds1 = await call('settings:get');
  ok(
    '主窗口 resize/move 防抖结束后写入位置与尺寸',
    savedBounds1.launcherWidth === 1280 && savedBounds1.launcherHeight === 720
      && savedBounds1.launcherX === 120 && savedBounds1.launcherY === 80
  );
  mainWin.x = 200;
  mainWin.y = 140;
  mainWin.emit('move');
  await sleep(700);
  const savedBounds2 = await call('settings:get');
  ok(
    '仅移动窗口时保存新坐标且保持宽高不变',
    savedBounds2.launcherX === 200 && savedBounds2.launcherY === 140
      && savedBounds2.launcherWidth === 1280 && savedBounds2.launcherHeight === 720
  );
  mainWin.maximized = true;
  mainWin.x = 0;
  mainWin.y = 0;
  mainWin.size = [1920, 1080];
  mainWin.emit('resize');
  mainWin.emit('move');
  await sleep(700);
  mainWin.maximized = false;
  const savedBounds3 = await call('settings:get');
  ok(
    '最大化期间不把屏幕尺寸或临时坐标写回配置',
    savedBounds3.launcherWidth === 1280 && savedBounds3.launcherHeight === 720
      && savedBounds3.launcherX === 200 && savedBounds3.launcherY === 140
  );
  mainWin.x = 50;
  mainWin.y = 40;
  mainWin.size = [300, 200];
  mainWin.emit('resize');
  await sleep(700);
  const savedBounds4 = await call('settings:get');
  ok(
    '异常小尺寸保存前被限制为最小 880×560，同时保留坐标',
    savedBounds4.launcherWidth === 880 && savedBounds4.launcherHeight === 560
      && savedBounds4.launcherX === 50 && savedBounds4.launcherY === 40
  );
  mainWin.x = 300;
  mainWin.y = 200;
  mainWin.size = [1320, 760];
  mainWin.emit('close');
  const savedBounds5 = await call('settings:get');
  ok(
    '关闭窗口时立即冲刷最新位置与尺寸，不等待防抖',
    savedBounds5.launcherWidth === 1320 && savedBounds5.launcherHeight === 760
      && savedBounds5.launcherX === 300 && savedBounds5.launcherY === 200
  );
  for (const fn of scenario.appListeners.activate || []) fn();
  const restoredWin = scenario.windows[scenario.windows.length - 1];
  ok(
    '重新打开窗口时恢复上次保存的位置与尺寸',
    restoredWin !== mainWin && restoredWin.opts.width === 1320 && restoredWin.opts.height === 760
      && restoredWin.opts.x === 300 && restoredWin.opts.y === 200
  );
  await call('settings:set', { launcherX: 5000, launcherY: 3000 });
  for (const fn of scenario.appListeners.activate || []) fn();
  const offscreenWin = scenario.windows[scenario.windows.length - 1];
  ok(
    '保存位置已不在任何显示器时重新打开回退主屏居中（1920×1080 工作区中 1320×760 窗口居中为 300,160）',
    offscreenWin !== restoredWin && offscreenWin.opts.width === 1320 && offscreenWin.opts.height === 760
      && offscreenWin.opts.x === 300 && offscreenWin.opts.y === 160
  );

  // 11. 自定义启动器图标：默认回退、选择校验、立即应用、重启恢复与恢复默认
  const defaultIconFile = path.join(path.resolve(__dirname, '..'), 'renderer', 'assets', 'icon.png');
  ok('首次启动默认使用内置 SPL 图标', mainWin.opts.icon === defaultIconFile);
  const iconSrc = path.join(tmp, 'picked-launcher-icon.png');
  fs.writeFileSync(iconSrc, Buffer.from('fake-icon'));
  scenario.openDialogPath = iconSrc;
  const iconBefore = scenario.iconCalls.length;
  const pickedIcon = await call('personal:pickIcon');
  const savedIconPath = path.join(paths.userData, 'icon', 'icon.png');
  const iconAfterPick = await call('settings:get');
  ok('选择启动器图标后保存路径并立即应用到当前窗口',
    pickedIcon.ok === true && iconAfterPick.launcherIcon === savedIconPath
      && scenario.iconCalls.length === iconBefore + 1
      && scenario.iconCalls[scenario.iconCalls.length - 1].filePath === savedIconPath);
  const badIconSrc = path.join(tmp, 'bad-icon.png');
  fs.writeFileSync(badIconSrc, Buffer.from('not-an-image'));
  scenario.emptyIcons = [badIconSrc];
  scenario.openDialogPath = badIconSrc;
  const iconBeforeBad = scenario.iconCalls.length;
  const badIcon = await call('personal:pickIcon');
  const iconAfterBad = await call('settings:get');
  ok('无效图片不会覆盖图标设置或应用到窗口',
    badIcon.ok === false && /图标|图片/.test(badIcon.error || '')
      && iconAfterBad.launcherIcon === savedIconPath
      && scenario.iconCalls.length === iconBeforeBad);
  delete scenario.openDialogPath;
  scenario.emptyIcons = [];
  for (const fn of scenario.appListeners.activate || []) fn();
  const customIconWin = scenario.windows[scenario.windows.length - 1];
  ok('重新创建窗口时沿用已保存的自定义图标',
    !!customIconWin && customIconWin.opts.icon && customIconWin.opts.icon.filePath === savedIconPath);
  const clearedIcon = await call('personal:clearIcon');
  const iconAfterClear = await call('settings:get');
  const lastIconCall = scenario.iconCalls[scenario.iconCalls.length - 1];
  ok('恢复默认图标会清空配置并把内置图标重新应用到当前窗口',
    clearedIcon.ok === true && iconAfterClear.launcherIcon === ''
      && !!lastIconCall && lastIconCall.filePath === defaultIconFile);
  for (const fn of scenario.appListeners.activate || []) fn();
  const defaultIconWin = scenario.windows[scenario.windows.length - 1];
  ok('清除自定义图标后新窗口回退内置图标',
    !!defaultIconWin && defaultIconWin.opts.icon === defaultIconFile);

  // 11b. 个性化文件替换与配置保存的一致性：配置写盘失败时不能让磁盘文件先被覆盖或留下孤儿文件
  const personalCfgFile = path.join(paths.userData, 'config.json');
  const personalCfgMoved = personalCfgFile + '.personal-probe';
  const backupResidue = (dir) => {
    try { return fs.readdirSync(dir).filter((n) => n.includes('.spl-backup-')); } catch { return []; }
  };
  const withBrokenConfig = async (fn) => {
    fs.renameSync(personalCfgFile, personalCfgMoved);
    fs.mkdirSync(personalCfgFile);
    try {
      const res = await settle(Promise.resolve().then(fn));
      const settingsAfter = await call('settings:get');
      return { res, settingsAfter };
    } finally {
      fs.rmdirSync(personalCfgFile);
      fs.renameSync(personalCfgMoved, personalCfgFile);
    }
  };

  const oldBgSrc = path.join(tmp, 'bg-old.png');
  fs.writeFileSync(oldBgSrc, Buffer.from('OLD-BG-CONTENT'));
  scenario.openDialogPath = oldBgSrc;
  const pickedBgOld = await call('personal:pickBackground');
  const bgSavedPath = path.join(paths.userData, 'background', 'background.png');
  const newBgSrc = path.join(tmp, 'bg-new.png');
  fs.writeFileSync(newBgSrc, Buffer.from('NEW-BG-CONTENT'));
  scenario.openDialogPath = newBgSrc;
  const failedBg = await withBrokenConfig(() => call('personal:pickBackground'));
  ok('背景替换时配置保存失败会回滚旧图片与设置，不覆盖已有背景文件',
    pickedBgOld.ok === true && pickedBgOld.path === bgSavedPath
      && !!failedBg.res.error && /保存配置失败/.test(failedBg.res.error.message || '')
      && failedBg.settingsAfter.backgroundImage === bgSavedPath
      && fs.readFileSync(bgSavedPath).toString() === 'OLD-BG-CONTENT'
      && backupResidue(path.dirname(bgSavedPath)).length === 0);

  const newIconSrc = path.join(tmp, 'icon-new.png');
  fs.writeFileSync(newIconSrc, Buffer.from('NEW-ICON-CONTENT'));
  const iconFileInUse = path.join(paths.userData, 'icon', 'icon.png');
  const iconCallsBeforeFail = scenario.iconCalls.length;
  scenario.openDialogPath = newIconSrc;
  const failedIcon = await withBrokenConfig(() => call('personal:pickIcon'));
  ok('更换图标时配置保存失败会恢复旧图标文件且不应用新图标',
    !!failedIcon.res.error && /保存配置失败/.test(failedIcon.res.error.message || '')
      && failedIcon.settingsAfter.launcherIcon === ''
      && fs.readFileSync(iconFileInUse).toString() === 'fake-icon'
      && scenario.iconCalls.length === iconCallsBeforeFail
      && backupResidue(path.dirname(iconFileInUse)).length === 0);

  const musicDir = path.join(paths.userData, 'music');
  fs.rmSync(musicDir, { recursive: true, force: true });
  const musicSrc = path.join(tmp, 'music-new.ogg');
  fs.writeFileSync(musicSrc, Buffer.from('NEW-MUSIC-CONTENT'));
  scenario.openDialogPath = musicSrc;
  const failedMusic = await withBrokenConfig(() => call('personal:pickMusic'));
  const musicDest = path.join(musicDir, 'background.ogg');
  ok('首次选择音乐时配置保存失败会清理已复制的新文件，不留孤儿文件',
    !!failedMusic.res.error && /保存配置失败/.test(failedMusic.res.error.message || '')
      && failedMusic.settingsAfter.backgroundMusic === ''
      && !fs.existsSync(musicDest)
      && backupResidue(musicDir).length === 0);
  scenario.openDialogPath = musicSrc;
  const pickedMusic = await call('personal:pickMusic');
  const musicSettings = await call('settings:get');
  ok('配置恢复可写后可正常选择音乐并保存路径',
    pickedMusic.ok === true && pickedMusic.path === musicDest
      && musicSettings.backgroundMusic === musicDest
      && fs.readFileSync(musicDest).toString() === 'NEW-MUSIC-CONTENT'
      && backupResidue(musicDir).length === 0);

  const skinDir = path.join(paths.userData, 'skin');
  fs.rmSync(skinDir, { recursive: true, force: true });
  const skinSrc = path.join(tmp, 'skin-new.png');
  fs.writeFileSync(skinSrc, Buffer.from('SKIN-PIXELS'));
  const skinBefore = await call('settings:get');
  scenario.openDialogPath = skinSrc;
  const failedSkin = await withBrokenConfig(() => call('personal:pickSkin'));
  const skinDest = path.join(skinDir, 'skin.png');
  ok('首次选择皮肤时配置保存失败会清理新文件且不写入 custom 模型',
    !!failedSkin.res.error && /保存配置失败/.test(failedSkin.res.error.message || '')
      && failedSkin.settingsAfter.skinFile === (skinBefore.skinFile || '')
      && failedSkin.settingsAfter.skinModel === (skinBefore.skinModel || 'random')
      && !fs.existsSync(skinDest)
      && backupResidue(skinDir).length === 0);
  scenario.openDialogPath = skinSrc;
  const pickedSkin = await call('personal:pickSkin');
  const skinSettings = await call('settings:get');
  ok('配置恢复可写后可正常选择皮肤并切换为自定义模型',
    pickedSkin.ok === true && pickedSkin.path === skinDest
      && skinSettings.skinFile === skinDest && skinSettings.skinModel === 'custom'
      && backupResidue(skinDir).length === 0);
  delete scenario.openDialogPath;

  // 整合包安装完成后强制版本隔离：保存设置失败只警告，不应把已经解压完成的安装整体报成失败
  scenario.modrinthPackResult = { id: 'PackIsoOk', assetFailures: 1, assetTotal: 4 };
  const packOk = await call('modrinth:installPackProject', { idOrSlug: 'pack-ok', title: '正常整合包' });
  const packOkSettings = await call('settings:get');
  ok('整合包安装成功时保存版本隔离并同时返回资源警告',
    packOk.ok === true && packOk.id === 'PackIsoOk'
      && !packOk.isolationWarning
      && /1\/4 个资源文件未下载成功/.test(packOk.warning || '')
      && packOkSettings.versionSettings && packOkSettings.versionSettings.PackIsoOk
      && packOkSettings.versionSettings.PackIsoOk.isolation === 'on');
  ok('整合包 IPC 不再固定传最高版本 Java，而是按基础游戏版本解析兼容 Java',
    scenario.modrinthPackResolveArg === '1.20.1'
      && scenario.modrinthPackResolvedJava === '/fake/java'
      && typeof scenario.modrinthPackCalls[0].resolveJava === 'function'
      && !('javaPath' in scenario.modrinthPackCalls[0]));

  const packCfgFile = path.join(paths.userData, 'config.json');
  const packCfgMoved = packCfgFile + '.iso-probe';
  fs.renameSync(packCfgFile, packCfgMoved);
  fs.mkdirSync(packCfgFile);
  let packWarn;
  let packWarnSettings;
  try {
    scenario.modrinthPackResult = { id: 'PackIsoBroken' };
    packWarn = await call('modrinth:installPackProject', { idOrSlug: 'pack-broken', title: '隔离失败整合包' });
    packWarnSettings = await call('settings:get');
  } finally {
    fs.rmdirSync(packCfgFile);
    fs.renameSync(packCfgMoved, packCfgFile);
  }
  ok('版本隔离保存失败时不把已完成的整合包安装报为失败，而是返回警告并回滚隔离设置',
    packWarn.ok === true && packWarn.id === 'PackIsoBroken'
      && /版本隔离设置保存失败/.test(packWarn.isolationWarning || '')
      && /版本隔离/.test(packWarn.warning || '')
      && !(packWarnSettings.versionSettings && packWarnSettings.versionSettings.PackIsoBroken));
  const isoDone = [...sent].reverse().find((x) => x.channel === 'task:done' && x.payload && x.payload.id === 'PackIsoBroken');
  ok('隔离保存失败时任务完成事件仍报告成功并携带版本隔离警告',
    !!isoDone && isoDone.payload.success === true && /版本隔离设置保存失败/.test(isoDone.payload.warning || ''));
  scenario.modrinthPackResult = { id: 'PackIsoRestored' };
  const packRestored = await call('modrinth:installPackProject', { idOrSlug: 'pack-restored', title: '恢复后整合包' });
  const packRestoredSettings = await call('settings:get');
  ok('配置目录恢复可写后可正常安装整合包并保存版本隔离',
    packRestored.ok === true && !packRestored.warning
      && packRestoredSettings.versionSettings && packRestoredSettings.versionSettings.PackIsoRestored
      && packRestoredSettings.versionSettings.PackIsoRestored.isolation === 'on');
  const installBeforePackJava = scenario.installCalled;
  scenario.pickMode = 'needJava';
  scenario.javaTaskMode = true;
  scenario.modrinthPackResult = { id: 'PackAutoJava' };
  let packAutoJava;
  try {
    packAutoJava = await call('modrinth:installPackProject', { idOrSlug: 'pack-java', title: '缺少 Java 的整合包' });
  } finally {
    scenario.pickMode = 'instant';
    scenario.javaTaskMode = false;
  }
  ok('整合包安装缺少兼容 Java 时通过回调自动下载所需版本并继续',
    packAutoJava.ok === true
      && scenario.installCalled > installBeforePackJava
      && scenario.modrinthPackResolvedJava === '/fake/java-21');

  // OptiFine 安装器沿用设置里的手动 Java（之前硬编码空字符串而忽略），缺少兼容 Java 时自动安装并把路径/主版本交给安装器
  const optiCfgBefore = (await call('settings:get')).javaPath || '';
  await call('settings:set', { javaPath: '/fake/manual-java8' });
  scenario.optifineCalls.length = 0;
  const optiRes = await call('optifine:install', { mcVersion: '1.21.4', edition: 'HD U I7', name: 'OF' });
  const optiCall = scenario.optifineCalls[scenario.optifineCalls.length - 1];
  const optiPick = scenario.pickJavaCalls[scenario.pickJavaCalls.length - 1];
  ok('OptiFine 安装沿用设置中的手动 Java 并传入正确的 Java 主版本',
    optiRes.ok === true && !!optiPick && optiPick.settingsJava === '/fake/manual-java8'
      && !!optiCall && optiCall.javaPath === '/fake/java' && optiCall.javaMajor === 21);
  await call('settings:set', { javaPath: '' });
  const installsBeforeOpti = scenario.installCalled;
  scenario.pickMode = 'needJava';
  scenario.javaTaskMode = true;
  let optiAuto;
  try {
    optiAuto = await call('optifine:install', { mcVersion: '1.21.4', edition: 'HD U I7', name: 'OF-Auto' });
  } finally {
    scenario.pickMode = 'instant';
    scenario.javaTaskMode = false;
  }
  const optiAutoCall = scenario.optifineCalls[scenario.optifineCalls.length - 1];
  ok('OptiFine 安装缺少兼容 Java 时自动下载并将路径与主版本传给安装器',
    optiAuto.ok === true && scenario.installCalled > installsBeforeOpti
      && !!optiAutoCall && optiAutoCall.javaPath === '/fake/java-21' && optiAutoCall.javaMajor === 21);
  await call('settings:set', { javaPath: optiCfgBefore });

  // 版本/游戏目录打开：等待 shell.openPath 并把失败或目录不存在明确返回给界面
  scenario.openedPaths.length = 0;
  scenario.openPathError = '';
  const openedGameDir = await call('versions:open', '');
  ok('打开游戏目录会等待 shell.openPath 并返回实际目录',
    openedGameDir === gameDir && scenario.openedPaths.includes(gameDir));
  scenario.openPathError = '没有权限打开文件夹';
  const failedOpenDir = await settle(call('versions:open', ''));
  ok('打开目录失败时返回明确错误而不是静默成功',
    !!(failedOpenDir.error && /没有权限打开文件夹/.test(failedOpenDir.error.message || '')));
  scenario.openPathError = '';
  const missingOpenDir = await settle(call('versions:open', '不存在-打开测试'));
  ok('版本目录不存在时拒绝打开并说明目录不存在',
    !!(missingOpenDir.error && /版本目录不存在/.test(missingOpenDir.error.message || '')));
  const versionPathFile = path.join(gameDir, 'versions', '路径是文件');
  fs.mkdirSync(path.dirname(versionPathFile), { recursive: true });
  fs.writeFileSync(versionPathFile, 'not a directory');
  scenario.openedPaths.length = 0;
  const versionNotDir = await settle(call('versions:open', '路径是文件'));
  ok('版本路径存在但不是文件夹时拒绝打开并说明原因',
    !!(versionNotDir.error && /版本目录不是文件夹/.test(versionNotDir.error.message || ''))
      && scenario.openedPaths.length === 0);
  const gameDirBeforeBadOpen = (await call('settings:get')).gameDir;
  const gamePathFile = path.join(tmp, '游戏路径是文件');
  fs.writeFileSync(gamePathFile, 'not a directory');
  await call('settings:set', { gameDir: gamePathFile });
  scenario.openedPaths.length = 0;
  const gameNotDir = await settle(call('versions:open', ''));
  const restoredGameSettings = await call('settings:set', { gameDir: gameDirBeforeBadOpen });
  ok('游戏路径存在但不是文件夹时拒绝打开并说明原因',
    !!(gameNotDir.error && /游戏目录不是文件夹/.test(gameNotDir.error.message || ''))
      && scenario.openedPaths.length === 0 && restoredGameSettings.gameDir === gameDirBeforeBadOpen);

  // 外部链接：只允许 http/https/mailto，校验并等待系统打开；失败返回明确原因
  scenario.openedExternal.length = 0;
  scenario.openExternalError = '';
  const openedHttps = await call('open:external', '  https://example.com/path?q=1  ');
  const openedMailto = await call('open:external', 'mailto:test@example.com');
  ok('打开 http/https/mailto 外部链接会校验并等待系统打开成功',
    openedHttps && openedHttps.ok === true && openedHttps.url === 'https://example.com/path?q=1'
      && openedMailto && openedMailto.ok === true && openedMailto.url === 'mailto:test@example.com'
      && scenario.openedExternal.length === 2 && scenario.openedExternal[0] === 'https://example.com/path?q=1');
  scenario.openedExternal.length = 0;
  const badFileUrl = await settle(call('open:external', 'file:///etc/passwd'));
  const badJsUrl = await settle(call('open:external', 'javascript:alert(1)'));
  const badTextUrl = await settle(call('open:external', 'not a url'));
  const emptyUrl = await settle(call('open:external', '   '));
  ok('危险协议、非法或空链接会被拒绝且不会交给系统打开',
    !!(badFileUrl.error && /只支持打开 http、https 或 mailto 链接/.test(badFileUrl.error.message || ''))
      && !!(badJsUrl.error && /只支持打开 http、https 或 mailto 链接/.test(badJsUrl.error.message || ''))
      && !!(badTextUrl.error && /链接地址无效/.test(badTextUrl.error.message || ''))
      && !!(emptyUrl.error && /链接地址无效/.test(emptyUrl.error.message || ''))
      && scenario.openedExternal.length === 0);
  scenario.openExternalError = '模拟系统没有可用浏览器';
  const failedExternal = await settle(call('open:external', 'https://example.com'));
  ok('系统无法打开外部链接时返回可读错误而不是静默成功',
    !!(failedExternal.error && /系统无法打开该链接：模拟系统没有可用浏览器/.test(failedExternal.error.message || '')));
  scenario.openExternalError = '';

  // 崩溃目录：只允许当前游戏目录下的 crash-reports/logs，且继续校验存在与类型
  const prevCrashSettings = await call('settings:get');
  await call('settings:set', { version: '1.0', versionIsolation: false });
  const globalCrashReports = path.join(gameDir, 'crash-reports');
  const globalLogsDir = path.join(gameDir, 'logs');
  fs.rmSync(globalCrashReports, { recursive: true, force: true });
  fs.rmSync(globalLogsDir, { recursive: true, force: true });
  const crashMissingDir = globalCrashReports;
  const crashPathFile = globalLogsDir;
  const crashDir = path.join(tmp, '崩溃目录');
  fs.mkdirSync(crashDir, { recursive: true });
  const missingCrash = await settle(call('crash:openDir', crashMissingDir));
  fs.mkdirSync(path.dirname(crashPathFile), { recursive: true });
  fs.writeFileSync(crashPathFile, 'not a directory');
  const fileCrash = await settle(call('crash:openDir', crashPathFile));
  fs.rmSync(crashPathFile, { force: true });
  scenario.openedPaths.length = 0;
  const outsideCrash = await settle(call('crash:openDir', crashDir));
  ok('崩溃目录缺失、不是文件夹或超出当前游戏目录时明确拒绝，不调用系统打开',
    !!(missingCrash.error && /崩溃目录不存在或已被移动/.test(missingCrash.error.message || ''))
      && !!(fileCrash.error && /崩溃目录不是文件夹/.test(fileCrash.error.message || ''))
      && !!(outsideCrash.error && /崩溃目录不在当前游戏目录内/.test(outsideCrash.error.message || ''))
      && scenario.openedPaths.length === 0);
  fs.mkdirSync(globalCrashReports, { recursive: true });
  const openedGlobalCrash = await call('crash:openDir', globalCrashReports);
  ok('当前游戏目录下的崩溃目录会等待系统打开并返回实际路径',
    openedGlobalCrash && openedGlobalCrash.ok === true && openedGlobalCrash.dir === globalCrashReports
      && scenario.openedPaths.includes(globalCrashReports));
  const isolatedVersion = '崩溃隔离测试';
  const isolatedCrashReports = path.join(gameDir, 'versions', isolatedVersion, 'crash-reports');
  fs.mkdirSync(isolatedCrashReports, { recursive: true });
  await call('settings:set', { version: isolatedVersion, versionIsolation: true });
  const openedIsolatedCrash = await call('crash:openDir', isolatedCrashReports);
  ok('版本隔离开启时允许打开当前版本的崩溃目录并返回实际路径',
    openedIsolatedCrash && openedIsolatedCrash.ok === true && openedIsolatedCrash.dir === isolatedCrashReports
      && scenario.openedPaths.includes(isolatedCrashReports));

  // 崩溃分析会按界面当前版本（配置未选版本时回退为版本列表第一项）读取隔离目录，
  // 打开时也必须沿用本次分析的版本，不能退回空版本只认全局目录。
  const analyzedVersion = '隔离分析版本';
  const analyzedCrashDir = path.join(gameDir, 'versions', analyzedVersion, 'crash-reports');
  const analyzedCrashFile = path.join(analyzedCrashDir, 'crash-2026-12-23_06.00.00-client.txt');
  fs.mkdirSync(analyzedCrashDir, { recursive: true });
  fs.writeFileSync(analyzedCrashFile,
    `---- Minecraft Crash Report ----\n// 隔离目录分析测试\nTime: 2026-12-23 06:00:00\nDescription: Isolated crash report\nCaused by: java.lang.RuntimeException: test\n${'x'.repeat(240)}`,
    'utf8');
  await call('settings:set', { version: '', versionIsolation: true });
  const analyzed = await call('crash:analyze', analyzedVersion);
  scenario.openedPaths.length = 0;
  const openedByVersion = await call('crash:openDir', analyzed.dir, analyzedVersion);
  const rejectedNoVersion = await settle(call('crash:openDir', analyzed.dir));
  ok('配置未选版本时，崩溃分析可凭本次分析版本打开其隔离崩溃目录',
    analyzed && analyzed.ok === true && analyzed.file === analyzedCrashFile && analyzed.dir === analyzedCrashDir
      && openedByVersion && openedByVersion.ok === true && openedByVersion.dir === analyzedCrashDir
      && scenario.openedPaths.includes(analyzedCrashDir));
  ok('未传分析版本时仍按当前配置的版本白名单拒绝隔离目录，避免打开错误版本的崩溃目录',
    !!(rejectedNoVersion.error && /崩溃目录不在当前游戏目录内/.test(rejectedNoVersion.error.message || ''))
      && scenario.openedPaths.length === 1);
  const analyzedMtime = fs.statSync(analyzedCrashFile).mtimeMs;
  const staleAnalyze = await call('crash:analyze', analyzedVersion, { since: analyzedMtime + 10000 });
  const freshAnalyze = await call('crash:analyze', analyzedVersion, { since: analyzedMtime - 1000 });
  const badOptsAnalyze = await call('crash:analyze', analyzedVersion, 'not-an-object');
  ok('crash:analyze 透传 since：晚于全部日志返回 stale，启动早于日志则正常分析',
    staleAnalyze && staleAnalyze.ok === false && staleAnalyze.stale === true
      && freshAnalyze && freshAnalyze.ok === true && freshAnalyze.file === analyzedCrashFile);
  ok('crash:analyze 忽略非对象选项，手动分析保持原有读取行为',
    badOptsAnalyze && badOptsAnalyze.ok === true && badOptsAnalyze.file === analyzedCrashFile && !badOptsAnalyze.stale);

  // 符号链接：路径字符串在黑名单内但真实目标跑出当前游戏目录时必须拒绝，指向游戏目录内则继续允许
  fs.rmSync(globalCrashReports, { recursive: true, force: true });
  const linkOutsideTarget = path.join(tmp, '外部崩溃链接目标');
  fs.mkdirSync(linkOutsideTarget, { recursive: true });
  const linkInsideTarget = path.join(gameDir, '实际崩溃目录');
  fs.mkdirSync(linkInsideTarget, { recursive: true });
  fs.writeFileSync(path.join(linkOutsideTarget, 'crash-2026-12-23_07.00.00-client.txt'),
    `---- Minecraft Crash Report ----\nDescription: OUTSIDE_SECRET_SHOULD_NOT_BE_ANALYZED\n${'o'.repeat(260)}`, 'utf8');
  fs.writeFileSync(path.join(linkInsideTarget, 'crash-2026-12-23_08.00.00-client.txt'),
    `---- Minecraft Crash Report ----\nDescription: Inside linked crash report via IPC\nSuspected Mods: Demo\n${'n'.repeat(260)}`, 'utf8');
  let symlinkReady = false;
  try {
    fs.symlinkSync(linkOutsideTarget, globalCrashReports, process.platform === 'win32' ? 'junction' : 'dir');
    symlinkReady = true;
  } catch {}
  let symlinkChecked = false;
  if (symlinkReady) {
    await call('settings:set', { version: '1.0', versionIsolation: false });
    scenario.openedPaths.length = 0;
    const outsideLink = await settle(call('crash:openDir', globalCrashReports));
    const outsideRejected = !!(outsideLink.error && /崩溃目录不在当前游戏目录内/.test(outsideLink.error.message || ''))
      && scenario.openedPaths.length === 0;
    const outsideAnalyze = await settle(call('crash:analyze', '1.0'));
    const outsideAnalyzeErr = outsideAnalyze.error
      ? String(outsideAnalyze.error.message || outsideAnalyze.error)
      : String((outsideAnalyze.value && outsideAnalyze.value.error) || '');
    const outsideAnalyzeRejected = !!(outsideAnalyze.value && outsideAnalyze.value.ok === false
      && /没有找到/.test(outsideAnalyzeErr) && /忽略/.test(outsideAnalyzeErr) && /链接/.test(outsideAnalyzeErr));
    fs.rmSync(globalCrashReports, { recursive: true, force: true });
    let insideLinkError = '';
    try {
      fs.symlinkSync(linkInsideTarget, globalCrashReports, process.platform === 'win32' ? 'junction' : 'dir');
    } catch (err) {
      insideLinkError = String((err && err.message) || err);
    }
    let insideLink = null;
    let insideAnalyze = null;
    if (!insideLinkError) {
      scenario.openedPaths.length = 0;
      insideLink = await call('crash:openDir', globalCrashReports);
      insideAnalyze = await call('crash:analyze', '1.0');
    }
    const insideAllowed = !insideLinkError && insideLink && insideLink.ok === true
      && insideLink.dir === globalCrashReports && scenario.openedPaths.includes(globalCrashReports);
    const insideAnalyzed = !insideLinkError && insideAnalyze && insideAnalyze.ok === true
      && insideAnalyze.file === path.join(globalCrashReports, 'crash-2026-12-23_08.00.00-client.txt')
      && /Inside linked crash report via IPC/.test(insideAnalyze.summary || '');
    symlinkChecked = true;
    ok('崩溃目录符号链接指向游戏目录外时拒绝打开，指向游戏目录内时仍可打开',
      outsideRejected && insideAllowed);
    ok('崩溃分析忽略指向游戏目录外的软链接日志，并允许分析游戏目录内软链接的崩溃报告',
      outsideAnalyzeRejected && insideAnalyzed);
    fs.rmSync(globalCrashReports, { recursive: true, force: true });
    fs.mkdirSync(globalCrashReports, { recursive: true });
  } else {
    console.log('SKIP 当前平台无法创建目录符号链接，跳过崩溃目录符号链接边界断言');
  }
  await call('settings:set', {
    version: prevCrashSettings.version || '',
    versionIsolation: !!prevCrashSettings.versionIsolation,
    gameDir: prevCrashSettings.gameDir || gameDir,
  });

  // 12.x 运行时 IPC 保存同样清洗非法主题色/全局枚举/版本设置，非法版本枚举直接拒绝且不破坏已有设置
  const beforeRuntimeEnums = await call('settings:get');
  const runtimeEnumSet = await call('settings:set', {
    themeColor: '#D6A12B',
    mirror: 'broken-mirror', windowMode: 'broken', skinModel: 'broken', titleBar: 'broken',
    launcherVisibility: 'broken', processPriority: 'broken', aiProvider: 'broken',
    versionSettings: {
      EnumCheck: { isolation: 'on', memoryMode: 'custom', maxMemory: 2048, windowMode: 'custom', optimizeMem: 'bad', loginMode: 'bad', fullscreen: 'bad', serverAddress: 'bad:bad:bad' },
      BadVersionCfg: 'not-an-object',
    },
  });
  const diskRuntimeEnums = JSON.parse(fs.readFileSync(path.join(paths.userData, 'config.json'), 'utf8'));
  const enumCheckCfg = (runtimeEnumSet.versionSettings || {}).EnumCheck || {};
  ok(
    'settings:set 规范化非法主题色/全局枚举，并逐项清洗版本设置后一致落盘',
    runtimeEnumSet.themeColor === '#d6a12b'
      && runtimeEnumSet.mirror === 'bmclapi' && runtimeEnumSet.windowMode === 'default'
      && runtimeEnumSet.skinModel === 'random' && runtimeEnumSet.titleBar === 'default'
      && runtimeEnumSet.launcherVisibility === 'keep' && runtimeEnumSet.processPriority === 'normal'
      && runtimeEnumSet.aiProvider === 'custom'
      && enumCheckCfg.isolation === 'on' && enumCheckCfg.memoryMode === 'custom' && enumCheckCfg.maxMemory === 2048
      && enumCheckCfg.windowMode === 'custom' && !('optimizeMem' in enumCheckCfg) && !('loginMode' in enumCheckCfg)
      && !('fullscreen' in enumCheckCfg) && !('serverAddress' in enumCheckCfg)
      && !('BadVersionCfg' in (runtimeEnumSet.versionSettings || {}))
      && diskRuntimeEnums.themeColor === '#d6a12b' && diskRuntimeEnums.mirror === 'bmclapi'
      && diskRuntimeEnums.versionSettings.EnumCheck.windowMode === 'custom'
      && !('BadVersionCfg' in diskRuntimeEnums.versionSettings)
  );
  const badEnumVersion = await settle(Promise.resolve().then(() => call('versions:settings:set', 'EnumCheck', { isolation: 'weird', loginMode: 'weird' })));
  const badEnumVersionAfter = await call('versions:settings:get', 'EnumCheck');
  ok(
    'versions:settings:set 拒绝非法版本枚举值且保持已有合法设置不变',
    !!badEnumVersion.error && /版本设置 isolation 取值无效/.test(badEnumVersion.error.message || '')
      && badEnumVersionAfter.isolation === 'on' && badEnumVersionAfter.windowMode === 'custom'
      && badEnumVersionAfter.memoryMode === 'custom' && badEnumVersionAfter.maxMemory === 2048
  );
  try {
    await call('settings:set', {
      themeColor: beforeRuntimeEnums.themeColor || '#1e6fd9',
      mirror: beforeRuntimeEnums.mirror || 'bmclapi',
      versionSettings: beforeRuntimeEnums.versionSettings || {},
    });
  } catch {}

  console.log(`\n主进程启动 IPC 集成回归：${pass}/${pass} 通过`);
}

main()
  .then(() => {
    accountsMod.refreshMicrosoft = realRefreshMicrosoft;
    Module._load = origLoad;
    fs.rmSync(tmp, { recursive: true, force: true });
    process.exit(0);
  })
  .catch((e) => {
    console.error('FAIL', e && e.stack ? e.stack : e);
    accountsMod.refreshMicrosoft = realRefreshMicrosoft;
    Module._load = origLoad;
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
    process.exit(1);
  });

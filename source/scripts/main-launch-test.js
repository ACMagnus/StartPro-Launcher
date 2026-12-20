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

const handlers = {};
const sent = [];
const scenario = {
  pickMode: 'instant',
  pickResolve: null,
  installCalled: 0,
  installSignal: null,
  gameProcs: [],
  nextPid: 5000,
};

class FakeWebContents {
  send(channel, payload) {
    sent.push({ channel, payload });
  }
  on() {}
  once() {}
  setWindowOpenHandler() {}
}
class FakeWindow {
  constructor() {
    this.webContents = new FakeWebContents();
  }
  loadFile() {}
  setOpacity() {}
  once() {}
  on() {}
  isDestroyed() {
    return false;
  }
  show() {}
  focus() {}
  restore() {}
  isMinimized() {
    return false;
  }
  minimize() {}
  close() {}
  isMaximized() {
    return false;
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
  on() {},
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
      handlers[channel] = fn;
    },
    on() {},
  },
  shell: { openExternal() {} },
  dialog: { showSaveDialog: async () => ({ canceled: true }), showOpenDialog: async () => ({ canceled: true, filePaths: [] }) },
  nativeImage: {},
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
  detectJavaList: async () => [],
  javaFits: () => false,
  offlineUuid: () => '00000000-0000-0000-0000-000000000000',
};
const javaStub = {
  pickJavaFor: async () => {
    if (scenario.pickMode === 'defer') {
      await new Promise((resolve, reject) => {
        scenario.pickResolve = resolve;
        scenario.pickReject = reject;
      });
      return { java: null, required: { major: 21 } };
    }
    if (scenario.pickMode === 'needJava') return { java: null, required: { major: 21 } };
    return { java: { path: '/fake/java' }, required: { major: 21 } };
  },
  installJava: async (major, opts) => {
    scenario.installCalled++;
    scenario.installSignal = opts.signal;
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
const stubFiles = {
  [path.resolve(__dirname, '../core/launch.js')]: launchStub,
  [path.resolve(__dirname, '../core/java.js')]: javaStub,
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
  require(mainFile);
  const waitStart = Date.now() + 3000;
  while (!handlers['launch:start'] && Date.now() < waitStart) await sleep(20);
  assert(handlers['launch:start'] && handlers['launch:stop'], 'main.js 未注册启动相关 IPC');

  const acc = await call('accounts:addOffline', 'Tester');
  await call('settings:set', {
    gameDir,
    version: '1.0',
    account: acc.id,
    autoInstallJava: true,
    javaPath: '',
    launcherVisibility: 'keep',
  });
  ok('主进程 IPC 与测试配置已就绪', (await call('settings:get')).version === '1.0');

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

  await call('launch:stop');
  ok('结束游戏会杀死进程', procB.killed === true);
  await sleep(30);
  const statusStopped = await call('launch:status');
  ok('进程退出后 running 状态清空并发出 launch:exit', statusStopped.running === false && sent.some((x) => x.channel === 'launch:exit' && x.payload.code === 0));

  // 4. 自动安装 Java 期间取消：中止信号、任务已取消、启动失败、可立即重试
  scenario.pickMode = 'needJava';
  const beforeCancelledTasks = sent.filter((x) => x.channel === 'task:done' && x.payload.cancelled).length;
  const startC = call('launch:start', '1.0');
  const waitInstall = Date.now() + 1500;
  while (!scenario.installCalled && Date.now() < waitInstall) await sleep(10);
  ok('缺少 Java 时启动流程进入自动安装并传入取消信号', scenario.installCalled >= 1 && !!scenario.installSignal && !scenario.installSignal.aborted);
  const stopC = await call('launch:stop');
  const resC = await settle(startC);
  const cancelledTaskDone = sent.filter((x) => x.channel === 'task:done' && x.payload.cancelled);
  ok(
    '安装 Java 期间取消会立即中止下载信号并以“已取消启动”收尾',
    stopC.cancelled === true && scenario.installSignal.aborted && !!resC.error && /已取消启动/.test(resC.error.message)
      && resC.error.code === 'LAUNCH_CANCELLED' && scenario.gameProcs.length === 1
  );
  ok(
    '被取消的 Java 安装任务在任务面板中标记为已取消',
    cancelledTaskDone.length === beforeCancelledTasks + 1 && cancelledTaskDone.some((x) => /安装 Java/.test(x.payload.title))
  );
  const statusAfterJavaCancel = await call('launch:status');
  ok('Java 安装取消后门闩与运行状态均为空', statusAfterJavaCancel.starting === false && statusAfterJavaCancel.running === false);

  scenario.pickMode = 'instant';
  const okD = await call('launch:start', '1.0');
  ok('Java 安装取消后可立即重新启动', okD.ok && scenario.gameProcs.length === 2);
  await call('launch:stop');
  await sleep(30);

  // 5. 空闲状态停止返回 cancelled=true 且不报错
  const stopIdle = await call('launch:stop');
  ok('空闲状态停止返回 cancelled=true 且状态保持干净', stopIdle.ok && stopIdle.cancelled === true && (await call('launch:status')).running === false);

  console.log(`\n主进程启动 IPC 集成回归：${pass}/${pass} 通过`);
}

main()
  .then(() => {
    Module._load = origLoad;
    fs.rmSync(tmp, { recursive: true, force: true });
    process.exit(0);
  })
  .catch((e) => {
    console.error('FAIL', e && e.stack ? e.stack : e);
    Module._load = origLoad;
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
    process.exit(1);
  });

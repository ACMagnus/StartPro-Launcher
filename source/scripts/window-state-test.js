'use strict';
/**
 * 启动器窗口尺寸持久化回归：防抖、最小尺寸、最大化/全屏/最小化忽略、关闭冲刷与释放。
 * 运行：node scripts/window-state-test.js
 */
const assert = require('assert');
const { EventEmitter } = require('events');
const { clampLauncherSize, attachWindowState, MIN_WIDTH, MIN_HEIGHT } = require('../core/window-state');

let pass = 0;
const ok = (name, cond) => {
  assert(cond, name);
  pass++;
  console.log('PASS', name);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

class FakeWin extends EventEmitter {
  constructor(width, height) {
    super();
    this.width = width;
    this.height = height;
    this.maximized = false;
    this.fullscreen = false;
    this.minimized = false;
    this.destroyed = false;
  }
  isDestroyed() { return this.destroyed; }
  isMaximized() { return this.maximized; }
  isFullScreen() { return this.fullscreen; }
  isMinimized() { return this.minimized; }
  getNormalBounds() { return { width: this.width, height: this.height }; }
  getSize() { return [this.width, this.height]; }
}

(async () => {
  try {
    ok(
      '窗口尺寸默认 1024×640，低于最小尺寸被抬高，非法值回退默认',
      JSON.stringify(clampLauncherSize(undefined, undefined)) === JSON.stringify({ width: 1024, height: 640 })
        && JSON.stringify(clampLauncherSize(300, 200)) === JSON.stringify({ width: MIN_WIDTH, height: MIN_HEIGHT })
        && JSON.stringify(clampLauncherSize('abc', null)) === JSON.stringify({ width: 1024, height: 640 })
        && JSON.stringify(clampLauncherSize(99999, 5000)) === JSON.stringify({ width: 10000, height: 5000 })
    );

    let cfg = { launcherWidth: 1024, launcherHeight: 640 };
    const saved = [];
    const win = new FakeWin(1024, 640);
    const saver = attachWindowState(win, {
      delay: 40,
      getConfig: () => cfg,
      save: (patch) => { cfg = { ...cfg, ...patch }; saved.push(patch); },
    });
    win.width = 1280;
    win.height = 720;
    win.emit('resize');
    win.width = 1100;
    win.height = 650;
    win.emit('resize');
    await sleep(15);
    ok('防抖期间不写入中间尺寸', saved.length === 0 && cfg.launcherWidth === 1024);
    await sleep(60);
    ok('防抖结束后只保存最终尺寸', saved.length === 1 && cfg.launcherWidth === 1100 && cfg.launcherHeight === 650);

    win.width = 1100;
    win.height = 650;
    win.emit('resize');
    await sleep(60);
    ok('尺寸未变化时不重复写入配置', saved.length === 1);

    win.maximized = true;
    win.width = 2560;
    win.height = 1440;
    win.emit('resize');
    await sleep(60);
    win.maximized = false;
    win.fullscreen = true;
    win.width = 1920;
    win.height = 1080;
    win.emit('resize');
    await sleep(60);
    win.fullscreen = false;
    win.minimized = true;
    win.width = 1000;
    win.height = 600;
    win.emit('resize');
    await sleep(60);
    ok('最大化、全屏、最小化期间不覆盖普通窗口尺寸', saved.length === 1 && cfg.launcherWidth === 1100 && cfg.launcherHeight === 650);
    win.minimized = false;

    win.width = 400;
    win.height = 300;
    win.emit('resize');
    await sleep(60);
    ok('异常小尺寸保存前被抬到最小 880×560', cfg.launcherWidth === 880 && cfg.launcherHeight === 560 && saved.length === 2);

    win.width = 1320;
    win.height = 760;
    win.emit('close');
    ok('关闭窗口时立即冲刷待保存尺寸，不等防抖', cfg.launcherWidth === 1320 && cfg.launcherHeight === 760 && saved.length === 3);

    win.width = 1400;
    win.height = 800;
    win.emit('resize');
    saver.dispose();
    await sleep(60);
    ok('释放后取消尚未触发的防抖保存', saved.length === 3 && cfg.launcherWidth === 1320);

    const dead = new FakeWin(1400, 800);
    dead.destroyed = true;
    const deadSaves = [];
    const deadSaver = attachWindowState(dead, { delay: 20, getConfig: () => cfg, save: (p) => deadSaves.push(p) });
    dead.emit('close');
    ok('窗口已销毁时不再读取或保存尺寸', deadSaver.capture() === null && deadSaves.length === 0);

    console.log(`\n窗口尺寸持久化回归：${pass}/${pass} 通过`);
  } catch (e) {
    console.error('FAIL', e && e.stack ? e.stack : e);
    process.exit(1);
  }
})();
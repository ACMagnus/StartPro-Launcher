'use strict';
/**
 * 启动器窗口位置/尺寸持久化回归：
 * - 恢复时主屏居中、有效位置恢复、多显示器最大重叠选择、越界夹紧、超大收缩、显示器拔掉回退主屏
 * - 运行时 resize/move 防抖保存、最小尺寸、最大化/全屏/最小化忽略、关闭冲刷与释放。
 * 运行：node scripts/window-state-test.js
 */
const assert = require('assert');
const { EventEmitter } = require('events');
const {
  clampLauncherSize,
  restoreLauncherBounds,
  attachWindowState,
  MIN_WIDTH,
  MIN_HEIGHT,
} = require('../core/window-state');

let pass = 0;
const ok = (name, cond) => {
  assert(cond, name);
  pass++;
  console.log('PASS', name);
};
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

const primary = { id: 1, workArea: { x: 0, y: 0, width: 1920, height: 1080 } };
const right = { id: 2, workArea: { x: 1920, y: 0, width: 1920, height: 1080 } };
const left = { id: 3, workArea: { x: -1280, y: 0, width: 1280, height: 1024 } };
const displays = [primary, right, left];

class FakeWin extends EventEmitter {
  constructor(x, y, width, height) {
    super();
    this.x = x;
    this.y = y;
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
  getNormalBounds() { return { x: this.x, y: this.y, width: this.width, height: this.height }; }
  getBounds() { return this.getNormalBounds(); }
  getPosition() { return [this.x, this.y]; }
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

    const noDisplays = restoreLauncherBounds({ launcherWidth: 1024, launcherHeight: 640, launcherX: 10, launcherY: 20 }, [], 1);
    ok(
      '无显示器信息时不强塞坐标，保留夹紧后的尺寸',
      noDisplays.x === null && noDisplays.y === null && noDisplays.width === 1024 && noDisplays.height === 640
        && noDisplays.placement === 'default'
    );

    const first = restoreLauncherBounds({ launcherWidth: 1280, launcherHeight: 720 }, displays, 1);
    ok(
      '首次启动无保存位置时在主显示器工作区居中，并沿用保存尺寸',
      first.x === 320 && first.y === 180 && first.width === 1280 && first.height === 720
        && first.placement === 'centered' && first.displayId === 1
    );

    const restored = restoreLauncherBounds({ launcherWidth: 1024, launcherHeight: 640, launcherX: 200, launcherY: 120 }, displays, 1);
    ok(
      '保存位置仍在显示器内时原样恢复，不误判为越界',
      restored.x === 200 && restored.y === 120 && restored.placement === 'restored' && restored.displayId === 1
    );

    const secondary = restoreLauncherBounds({ launcherWidth: 1024, launcherHeight: 640, launcherX: 2100, launcherY: 100 }, displays, 1);
    const negative = restoreLauncherBounds({ launcherWidth: 1024, launcherHeight: 640, launcherX: -1200, launcherY: 40 }, displays, 1);
    ok(
      '支持副屏与左侧负坐标显示器恢复',
      secondary.x === 2100 && secondary.y === 100 && secondary.displayId === 2 && secondary.placement === 'restored'
        && negative.x === -1200 && negative.y === 40 && negative.displayId === 3 && negative.placement === 'restored'
    );

    const straddle = restoreLauncherBounds({ launcherWidth: 1024, launcherHeight: 640, launcherX: 1800, launcherY: 50 }, displays, 1);
    ok(
      '跨显示器窗口选择重叠面积更大的显示器并夹回其工作区',
      straddle.displayId === 2 && straddle.x === 1920 && straddle.y === 50 && straddle.width === 1024
        && straddle.height === 640 && straddle.placement === 'clamped'
    );

    const topLeft = restoreLauncherBounds({ launcherWidth: 1024, launcherHeight: 640, launcherX: 100, launcherY: -80 }, displays, 1);
    ok(
      '部分超出工作区左上边缘时夹回可见范围',
      topLeft.x === 100 && topLeft.y === 0 && topLeft.width === 1024 && topLeft.height === 640 && topLeft.placement === 'clamped'
    );

    const oversized = restoreLauncherBounds({ launcherWidth: 2600, launcherHeight: 1500, launcherX: 100, launcherY: 100 }, displays, 1);
    ok(
      '窗口大于当前显示器工作区时收缩到工作区尺寸并对齐原点',
      oversized.x === 0 && oversized.y === 0 && oversized.width === 1920 && oversized.height === 1080 && oversized.placement === 'clamped'
    );

    const disconnected = restoreLauncherBounds({ launcherWidth: 1024, launcherHeight: 640, launcherX: 5000, launcherY: 3000 }, displays, 1);
    ok(
      '原位置所在显示器被拔掉后回退主显示器居中，避免窗口消失',
      disconnected.x === 448 && disconnected.y === 220 && disconnected.width === 1024 && disconnected.height === 640
        && disconnected.placement === 'offscreen' && disconnected.displayId === 1
    );

    const invalid = restoreLauncherBounds({ launcherWidth: 1024, launcherHeight: 640, launcherX: 'bad', launcherY: null }, displays, 1);
    ok(
      '非法坐标按无位置处理，回退主显示器居中',
      invalid.x === 448 && invalid.y === 220 && invalid.placement === 'centered' && invalid.displayId === 1
    );

    let cfg = { launcherWidth: 1024, launcherHeight: 640 };
    const saved = [];
    const win = new FakeWin(100, 80, 1024, 640);
    const saver = attachWindowState(win, {
      delay: 40,
      getConfig: () => cfg,
      save: (patch) => { cfg = { ...cfg, ...patch }; saved.push(patch); },
    });
    win.x = 300;
    win.y = 160;
    win.width = 1280;
    win.height = 720;
    win.emit('resize');
    win.x = 320;
    win.y = 180;
    win.width = 1100;
    win.height = 650;
    win.emit('move');
    await sleep(15);
    ok('防抖期间不写入中间位置与尺寸', saved.length === 0 && cfg.launcherWidth === 1024 && cfg.launcherX === undefined);
    await sleep(60);
    ok(
      '防抖结束后只保存最终位置与尺寸',
      saved.length === 1 && cfg.launcherWidth === 1100 && cfg.launcherHeight === 650 && cfg.launcherX === 320 && cfg.launcherY === 180
        && JSON.stringify(saved[0]) === JSON.stringify({ launcherWidth: 1100, launcherHeight: 650, launcherX: 320, launcherY: 180 })
    );

    win.x = 420;
    win.y = 240;
    win.emit('move');
    await sleep(60);
    ok(
      '仅移动窗口时只保存新坐标，不重复写宽高',
      saved.length === 2 && cfg.launcherX === 420 && cfg.launcherY === 240
        && JSON.stringify(saved[1]) === JSON.stringify({ launcherX: 420, launcherY: 240 })
    );

    win.emit('move');
    win.emit('resize');
    await sleep(60);
    ok('位置与尺寸均未变化时不重复写入配置', saved.length === 2);

    win.maximized = true;
    win.x = 0;
    win.y = 0;
    win.width = 2560;
    win.height = 1440;
    win.emit('resize');
    win.emit('move');
    await sleep(60);
    win.maximized = false;
    win.fullscreen = true;
    win.x = 50;
    win.y = 50;
    win.width = 1920;
    win.height = 1080;
    win.emit('resize');
    await sleep(60);
    win.fullscreen = false;
    win.minimized = true;
    win.x = 60;
    win.y = 60;
    win.width = 1000;
    win.height = 600;
    win.emit('move');
    await sleep(60);
    ok(
      '最大化、全屏、最小化期间不覆盖普通窗口位置与尺寸',
      saved.length === 2 && cfg.launcherWidth === 1100 && cfg.launcherHeight === 650 && cfg.launcherX === 420 && cfg.launcherY === 240
    );
    win.minimized = false;

    win.x = 30;
    win.y = 20;
    win.width = 400;
    win.height = 300;
    win.emit('resize');
    await sleep(60);
    ok(
      '异常小尺寸保存前被抬到最小 880×560，同时记录坐标',
      cfg.launcherWidth === 880 && cfg.launcherHeight === 560 && cfg.launcherX === 30 && cfg.launcherY === 20 && saved.length === 3
    );

    win.x = 700;
    win.y = 450;
    win.width = 1320;
    win.height = 760;
    win.emit('close');
    ok(
      '关闭窗口时立即冲刷待保存位置与尺寸，不等防抖',
      cfg.launcherWidth === 1320 && cfg.launcherHeight === 760 && cfg.launcherX === 700 && cfg.launcherY === 450 && saved.length === 4
    );

    win.x = 800;
    win.y = 500;
    win.width = 1400;
    win.height = 800;
    win.emit('move');
    saver.dispose();
    await sleep(60);
    ok('释放后取消尚未触发的防抖保存', saved.length === 4 && cfg.launcherWidth === 1320 && cfg.launcherX === 700);

    const dead = new FakeWin(0, 0, 1400, 800);
    dead.destroyed = true;
    const deadSaves = [];
    const deadSaver = attachWindowState(dead, { delay: 20, getConfig: () => cfg, save: (p) => deadSaves.push(p) });
    dead.emit('close');
    ok('窗口已销毁时不再读取或保存位置尺寸', deadSaver.capture() === null && deadSaves.length === 0);

    console.log(`\n窗口位置与尺寸持久化回归：${pass}/${pass} 通过`);
  } catch (e) {
    console.error('FAIL', e && e.stack ? e.stack : e);
    process.exit(1);
  }
})();
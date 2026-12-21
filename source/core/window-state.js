'use strict';
/**
 * 启动器窗口尺寸持久化
 * - 窗口 resize 后防抖保存 launcherWidth / launcherHeight，关闭前立即冲刷
 * - 最小尺寸与 BrowserWindow 的 minWidth/minHeight 保持一致；异常值回退默认 1024×640
 * - 最大化 / 全屏 / 最小化期间不保存，避免把屏幕尺寸写回配置
 */

const MIN_WIDTH = 880;
const MIN_HEIGHT = 560;
const MAX_SIZE = 10000;
const DEFAULT_WIDTH = 1024;
const DEFAULT_HEIGHT = 640;

function clampDimension(value, min, fallback) {
  const n = Math.round(Number(value));
  if (!Number.isFinite(n) || n <= 0) return fallback;
  return Math.max(min, Math.min(MAX_SIZE, n));
}

function clampLauncherSize(width, height) {
  return {
    width: clampDimension(width, MIN_WIDTH, DEFAULT_WIDTH),
    height: clampDimension(height, MIN_HEIGHT, DEFAULT_HEIGHT),
  };
}

function attachWindowState(win, opts = {}) {
  const delay = Math.max(0, Number(opts.delay) || 500);
  const getConfig = typeof opts.getConfig === 'function' ? opts.getConfig : () => ({});
  const save = typeof opts.save === 'function' ? opts.save : () => {};
  let timer = null;

  const readSize = () => {
    try {
      if (!win || (typeof win.isDestroyed === 'function' && win.isDestroyed())) return null;
      if ((typeof win.isMaximized === 'function' && win.isMaximized())
        || (typeof win.isFullScreen === 'function' && win.isFullScreen())
        || (typeof win.isMinimized === 'function' && win.isMinimized())) return null;
      let raw = null;
      if (typeof win.getNormalBounds === 'function') {
        const b = win.getNormalBounds();
        if (b) raw = [b.width, b.height];
      } else if (typeof win.getSize === 'function') {
        raw = win.getSize();
      }
      if (!Array.isArray(raw)) return null;
      return clampLauncherSize(raw[0], raw[1]);
    } catch {
      return null;
    }
  };

  const capture = () => {
    const size = readSize();
    if (!size) return null;
    try {
      const c = getConfig() || {};
      const prev = clampLauncherSize(c.launcherWidth, c.launcherHeight);
      if (prev.width === size.width && prev.height === size.height) return size;
      save({ launcherWidth: size.width, launcherHeight: size.height });
      if (typeof opts.onSave === 'function') {
        try { opts.onSave(size); } catch {}
      }
    } catch {
      return null;
    }
    return size;
  };

  const flush = () => {
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    return capture();
  };

  const schedule = () => {
    if (timer) clearTimeout(timer);
    timer = setTimeout(() => {
      timer = null;
      capture();
    }, delay);
  };

  const onResize = () => schedule();
  const onClose = () => flush();
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    if (timer) {
      clearTimeout(timer);
      timer = null;
    }
    if (win && typeof win.removeListener === 'function') {
      win.removeListener('resize', onResize);
      win.removeListener('close', onClose);
      win.removeListener('closed', dispose);
    }
  };

  if (win && typeof win.on === 'function') {
    win.on('resize', onResize);
    win.on('close', onClose);
    win.on('closed', dispose);
  }

  return { schedule, flush, dispose, capture };
}

module.exports = { clampLauncherSize, attachWindowState, MIN_WIDTH, MIN_HEIGHT, DEFAULT_WIDTH, DEFAULT_HEIGHT };
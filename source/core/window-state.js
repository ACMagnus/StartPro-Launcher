'use strict';
/**
 * 启动器窗口位置与尺寸持久化
 * - 窗口 resize / move 后防抖保存 launcherWidth / launcherHeight / launcherX / launcherY，关闭前立即冲刷
 * - 启动时把保存的普通窗口边界恢复到仍存在的显示器：优先选择重叠面积最大的显示器，
 *   并把窗口夹回该显示器的可用工作区；显示器被拔掉或坐标非法时回退主屏居中
 * - 最小尺寸与 BrowserWindow 的 minWidth/minHeight 保持一致；异常值回退默认 1024×640
 * - 最大化 / 全屏 / 最小化期间不保存，避免把屏幕尺寸或临时位置写回配置
 */

const MIN_WIDTH = 880;
const MIN_HEIGHT = 560;
const MAX_SIZE = 10000;
const DEFAULT_WIDTH = 1024;
const DEFAULT_HEIGHT = 640;

function toFiniteInt(value) {
  if (value === null || value === undefined || value === '') return null;
  const n = Number(value);
  return Number.isFinite(n) ? Math.round(n) : null;
}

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

function normalizeWorkArea(display) {
  if (!display || typeof display !== 'object') return null;
  const area = display.workArea || display.bounds;
  if (!area || typeof area !== 'object') return null;
  const x = toFiniteInt(area.x);
  const y = toFiniteInt(area.y);
  const width = toFiniteInt(area.width);
  const height = toFiniteInt(area.height);
  if (x === null || y === null || width === null || height === null || width <= 0 || height <= 0) return null;
  return { id: display.id === undefined ? null : display.id, x, y, width, height };
}

function intersectionArea(a, b) {
  const w = Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x);
  const h = Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y);
  return w > 0 && h > 0 ? w * h : 0;
}

/** 把窗口边界夹进显示器工作区；窗口比工作区还大时收缩到工作区大小（不低于最小窗口宽度/高度）。 */
function clampBoundsToWorkArea(bounds, workArea) {
  const maxWidth = Math.max(MIN_WIDTH, workArea.width);
  const maxHeight = Math.max(MIN_HEIGHT, workArea.height);
  const width = Math.min(clampDimension(bounds.width, MIN_WIDTH, DEFAULT_WIDTH), maxWidth);
  const height = Math.min(clampDimension(bounds.height, MIN_HEIGHT, DEFAULT_HEIGHT), maxHeight);
  const maxX = workArea.x + workArea.width - width;
  const maxY = workArea.y + workArea.height - height;
  const x = maxX < workArea.x ? workArea.x : Math.min(Math.max(toFiniteInt(bounds.x) || 0, workArea.x), maxX);
  const y = maxY < workArea.y ? workArea.y : Math.min(Math.max(toFiniteInt(bounds.y) || 0, workArea.y), maxY);
  return { x, y, width, height };
}

function centerOnWorkArea(size, workArea) {
  const x = workArea.x + Math.floor((workArea.width - size.width) / 2);
  const y = workArea.y + Math.floor((workArea.height - size.height) / 2);
  return clampBoundsToWorkArea({ x, y, width: size.width, height: size.height }, workArea);
}

/**
 * 计算启动窗口应使用的边界。
 * @param {object} saved 可含 { width,height,x,y } 或 { launcherWidth,launcherHeight,launcherX,launcherY }
 * @param {Array} displays Electron Display 数组（读取 workArea）
 * @param {*} primaryId 主显示器 id
 * @returns {{x:number|null,y:number|null,width:number,height:number,placement:string,displayId:*}}
 *   placement: default（无显示器信息）/ centered（无保存位置）/ restored / clamped / offscreen（原位置已不在任何显示器）
 */
function restoreLauncherBounds(saved, displays, primaryId) {
  const src = saved && typeof saved === 'object' ? saved : {};
  const rawWidth = src.width !== undefined && src.width !== null ? src.width : src.launcherWidth;
  const rawHeight = src.height !== undefined && src.height !== null ? src.height : src.launcherHeight;
  const size = clampLauncherSize(rawWidth, rawHeight);
  const savedX = toFiniteInt(src.x !== undefined && src.x !== null ? src.x : src.launcherX);
  const savedY = toFiniteInt(src.y !== undefined && src.y !== null ? src.y : src.launcherY);

  const areas = (Array.isArray(displays) ? displays : []).map(normalizeWorkArea).filter(Boolean);
  if (!areas.length) {
    return { x: null, y: null, ...size, placement: 'default', displayId: null };
  }
  const primary = areas.find((area) => area.id === primaryId) || areas[0];

  if (savedX === null || savedY === null) {
    const centered = centerOnWorkArea(size, primary);
    return { ...centered, placement: 'centered', displayId: primary.id };
  }

  const rect = { x: savedX, y: savedY, width: size.width, height: size.height };
  let target = null;
  let bestOverlap = 0;
  for (const area of areas) {
    const overlap = intersectionArea(rect, area);
    if (overlap > bestOverlap) {
      bestOverlap = overlap;
      target = area;
    }
  }

  if (!target) {
    const centered = centerOnWorkArea(size, primary);
    return { ...centered, placement: 'offscreen', displayId: primary.id };
  }

  const clamped = clampBoundsToWorkArea(rect, target);
  const unchanged = clamped.x === savedX
    && clamped.y === savedY
    && clamped.width === size.width
    && clamped.height === size.height;
  return { ...clamped, placement: unchanged ? 'restored' : 'clamped', displayId: target.id };
}

function attachWindowState(win, opts = {}) {
  const delay = Math.max(0, Number(opts.delay) || 500);
  const getConfig = typeof opts.getConfig === 'function' ? opts.getConfig : () => ({});
  const save = typeof opts.save === 'function' ? opts.save : () => {};
  let timer = null;

  const readBounds = () => {
    try {
      if (!win || (typeof win.isDestroyed === 'function' && win.isDestroyed())) return null;
      if ((typeof win.isMaximized === 'function' && win.isMaximized())
        || (typeof win.isFullScreen === 'function' && win.isFullScreen())
        || (typeof win.isMinimized === 'function' && win.isMinimized())) return null;
      let raw = null;
      if (typeof win.getNormalBounds === 'function') {
        raw = win.getNormalBounds();
      } else if (typeof win.getBounds === 'function') {
        raw = win.getBounds();
      }
      let width;
      let height;
      let x = null;
      let y = null;
      if (Array.isArray(raw)) {
        [width, height] = raw;
      } else if (raw && typeof raw === 'object') {
        width = raw.width === undefined ? null : raw.width;
        height = raw.height === undefined ? null : raw.height;
        x = toFiniteInt(raw.x);
        y = toFiniteInt(raw.y);
      }
      if (width === undefined || height === undefined) {
        if (typeof win.getSize === 'function') {
          const size = win.getSize();
          if (Array.isArray(size)) [width, height] = size;
        }
      }
      if (x === null || y === null) {
        if (typeof win.getPosition === 'function') {
          const pos = win.getPosition();
          if (Array.isArray(pos)) {
            x = toFiniteInt(pos[0]);
            y = toFiniteInt(pos[1]);
          }
        }
      }
      if (width === undefined || height === undefined || width === null || height === null) return null;
      const size = clampLauncherSize(width, height);
      return { x, y, width: size.width, height: size.height };
    } catch {
      return null;
    }
  };

  const capture = () => {
    const bounds = readBounds();
    if (!bounds) return null;
    try {
      const c = getConfig() || {};
      const prevSize = clampLauncherSize(c.launcherWidth, c.launcherHeight);
      const prevX = toFiniteInt(c.launcherX);
      const prevY = toFiniteInt(c.launcherY);
      const patch = {};
      if (prevSize.width !== bounds.width) patch.launcherWidth = bounds.width;
      if (prevSize.height !== bounds.height) patch.launcherHeight = bounds.height;
      if (bounds.x !== null && bounds.y !== null && (prevX !== bounds.x || prevY !== bounds.y)) {
        patch.launcherX = bounds.x;
        patch.launcherY = bounds.y;
      }
      if (!Object.keys(patch).length) return bounds;
      save(patch);
      if (typeof opts.onSave === 'function') {
        try { opts.onSave(bounds); } catch {}
      }
    } catch {
      return null;
    }
    return bounds;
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
  const onMove = () => schedule();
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
      win.removeListener('move', onMove);
      win.removeListener('close', onClose);
      win.removeListener('closed', dispose);
    }
  };

  if (win && typeof win.on === 'function') {
    win.on('resize', onResize);
    win.on('move', onMove);
    win.on('close', onClose);
    win.on('closed', dispose);
  }

  return { schedule, flush, dispose, capture };
}

module.exports = {
  clampLauncherSize,
  restoreLauncherBounds,
  attachWindowState,
  MIN_WIDTH,
  MIN_HEIGHT,
  MAX_SIZE,
  DEFAULT_WIDTH,
  DEFAULT_HEIGHT,
};
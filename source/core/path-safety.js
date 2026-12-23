'use strict';
/**
 * 路径边界辅助：同时检查字面路径与解析符号链接后的真实路径。
 * 允许用户把整个 saves / screenshots 目录（或整个版本目录）软链到其他磁盘，
 * 但拒绝目录内某个条目通过符号链接跳到根目录之外。
 */
const fsp = require('fs').promises;
const path = require('path');

function inside(root, target) {
  const r = path.resolve(root);
  const t = path.resolve(target);
  return t === r || t.startsWith(r + path.sep);
}

async function realpathOrNull(p) {
  try {
    return await fsp.realpath(p);
  } catch {
    return null;
  }
}

/** 目标真实路径是否位于任一已存在根目录的真实路径内 */
async function realInsideAnyRoot(roots, target) {
  const realTarget = await realpathOrNull(target);
  if (!realTarget) return false;
  for (const root of roots) {
    const realRoot = await realpathOrNull(root);
    if (realRoot && inside(realRoot, realTarget)) return true;
  }
  return false;
}

module.exports = { inside, realpathOrNull, realInsideAnyRoot };

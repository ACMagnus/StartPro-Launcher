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

/**
 * 检查存档/截图等顶层目录的根路径。不存在视为正常空目录；
 * 普通文件夹或指向文件夹的软链接（允许整体迁移到其他磁盘）正常通过；
 * 文件、失效软链接或指向文件的软链接给出明确中文错误，避免静默显示空列表。
 */
async function assertDirectoryRoot(dir, label) {
  let st;
  try {
    st = await fsp.lstat(dir);
  } catch (e) {
    const name = String(label || '').trim();
    if (e && e.code === 'ENOENT') return { exists: false, isLink: false };
    // ENOTDIR 表示上级路径被普通文件占用（例如游戏目录本身是文件），不能当作空目录继续
    if (e && e.code === 'ENOTDIR') throw new Error(`无法检查${name}：上级路径不是文件夹`);
    throw new Error(`无法检查${name}：${(e && e.message) || e}`);
  }
  if (st.isSymbolicLink()) {
    let target;
    try {
      target = await fsp.stat(dir);
    } catch (e) {
      if (e && e.code === 'ENOENT') throw new Error(`${label}是失效的软链接，请修复或删除后重试`);
      throw new Error(`无法读取${label}：${(e && e.message) || e}`);
    }
    if (!target.isDirectory()) throw new Error(`${label}指向的不是文件夹，请检查软链接目标`);
    return { exists: true, isLink: true };
  }
  if (!st.isDirectory()) throw new Error(`${label}不是文件夹，请先备份并移走该路径后重试`);
  return { exists: true, isLink: false };
}

module.exports = { inside, realpathOrNull, realInsideAnyRoot, assertDirectoryRoot };

'use strict';
/**
 * 本地回收站：系统回收站不可用时，把存档/备份/截图移动到游戏目录下的 .spl-trash。
 * .spl-trash 必须是游戏目录内真正的直接子目录；被符号链接或重定向时拒绝写入，
 * 避免删除操作把文件移动到游戏目录外或其他重要目录。
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { realpathOrNull } = require('./path-safety');

function samePath(a, b) {
  const ra = path.resolve(String(a || ''));
  const rb = path.resolve(String(b || ''));
  return process.platform === 'win32' ? ra.toLowerCase() === rb.toLowerCase() : ra === rb;
}

const TRASH_DIR_NAME = '.spl-trash';
const REDIRECT_ERROR = '本地回收站目录 .spl-trash 被重定向到游戏目录外或不是普通文件夹，已取消移动。请检查或删除该目录后重试';

function sameName(a, b) {
  return process.platform === 'win32' ? a.toLowerCase() === b.toLowerCase() : a === b;
}

function safeLocalTrashError() {
  return new Error(REDIRECT_ERROR);
}

async function ensureSafeLocalTrashDir(gameDir) {
  const raw = String(gameDir == null ? '' : gameDir).trim();
  if (!raw) throw new Error('还没有设置游戏目录，无法移动到本地回收站');
  const base = path.resolve(raw);
  let baseStat;
  try {
    baseStat = await fsp.stat(base);
  } catch {
    throw new Error('游戏目录不存在，无法移动到本地回收站');
  }
  if (!baseStat.isDirectory()) throw new Error('游戏目录不是文件夹，无法移动到本地回收站');
  const realBase = await realpathOrNull(base);
  if (!realBase) throw new Error('游戏目录无法解析，无法移动到本地回收站');

  const trashRoot = path.join(base, TRASH_DIR_NAME);
  let st = await fsp.lstat(trashRoot).catch(() => null);
  if (!st) {
    try {
      await fsp.mkdir(trashRoot);
    } catch (e) {
      if (!e || e.code !== 'EEXIST') throw new Error('无法创建本地回收站目录：' + ((e && e.message) || e));
    }
    st = await fsp.lstat(trashRoot).catch(() => null);
  }
  if (!st) throw new Error('无法创建本地回收站目录');
  if (st.isSymbolicLink() || !st.isDirectory()) throw safeLocalTrashError();

  const realTrash = await realpathOrNull(trashRoot);
  if (!realTrash) throw safeLocalTrashError();
  const rel = path.relative(realBase, realTrash);
  if (!rel || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel) || !sameName(rel, TRASH_DIR_NAME)) {
    throw safeLocalTrashError();
  }
  return trashRoot;
}

async function uniqueDest(trashRoot, baseName) {
  for (let i = 0; i < 20; i++) {
    const token = crypto.randomBytes(4).toString('hex');
    const dest = path.join(trashRoot, `${Date.now()}-${token}-${baseName}`);
    try {
      await fsp.lstat(dest);
    } catch {
      return dest;
    }
  }
  throw new Error('无法在本地回收站中生成不重复的目标文件名');
}

async function moveToLocalTrash(gameDir, target) {
  const rawTarget = String(target == null ? '' : target).trim();
  if (!rawTarget) throw new Error('缺少要移动的文件或目录');
  const absTarget = path.resolve(rawTarget);
  let targetStat;
  try {
    targetStat = await fsp.lstat(absTarget);
  } catch {
    throw new Error('要移动的文件或目录不存在或已被移走');
  }
  if (!targetStat) throw new Error('要移动的文件或目录不存在或已被移走');
  const trashRoot = await ensureSafeLocalTrashDir(gameDir);
  const baseName = path.basename(absTarget) || 'item';
  const dest = await uniqueDest(trashRoot, baseName);
  try {
    await fsp.rename(absTarget, dest);
  } catch (e) {
    if (!e || e.code !== 'EXDEV') throw e;
    // 存档根或版本目录被软链到其他磁盘时，rename 会跨设备失败（EXDEV）：
    // 先完整复制到本地回收站，再删除源，复制失败时清理半成品并保留源文件。
    try {
      await fsp.cp(absTarget, dest, { recursive: true, force: false, errorOnExist: true });
    } catch (copyErr) {
      await fsp.rm(dest, { recursive: true, force: true }).catch(() => {});
      throw new Error('跨磁盘移动到本地回收站失败：' + ((copyErr && copyErr.message) || copyErr));
    }
    try {
      await fsp.rm(absTarget, { recursive: true, force: false });
    } catch (rmErr) {
      throw new Error('已复制到本地回收站，但移除原文件失败：' + ((rmErr && rmErr.message) || rmErr));
    }
  }
  return { ok: true, trashPath: dest };
}

/**
 * 解析待删除条目：普通文件/目录原样返回；软链接别名返回其真实目标与别名路径。
 * 调用方必须先用 resolveSaveDir / resolveShotFile / resolveBackupFile 校验边界，
 * 这里只负责把“删除别名却留下真实存档/截图”改为同时处理真实目标与别名。
 */
async function resolveTrashEntry(target) {
  const raw = String(target == null ? '' : target).trim();
  if (!raw) throw new Error('缺少要移动的文件或目录');
  const abs = path.resolve(raw);
  let st;
  try {
    st = await fsp.lstat(abs);
  } catch {
    throw new Error('要移动的文件或目录不存在或已被移走');
  }
  if (!st || !st.isSymbolicLink()) return { source: abs, alias: '', isAlias: false };
  let real = null;
  try {
    real = await fsp.realpath(abs);
  } catch {}
  if (!real) throw new Error('软链接别名已失效或目标不存在，无法删除');
  return { source: real, alias: abs, isAlias: true };
}


/**
 * 找出同一存档/截图根（含版本隔离根）下所有仍指向 realTarget 的软链接别名。
 * 需在真实目标被移动/删除之前调用；移动后这些别名会悬空并被列表隐藏，必须一并清理。
 */
async function findSymlinkAliases(roots, realTarget) {
  const target = await realpathOrNull(realTarget);
  if (!target) return [];
  const out = [];
  const seen = new Set();
  for (const root of roots || []) {
    const dir = String(root || '');
    if (!dir) continue;
    let entries;
    try {
      entries = await fsp.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (!ent.isSymbolicLink()) continue;
      const link = path.join(dir, ent.name);
      const key = process.platform === 'win32' ? path.resolve(link).toLowerCase() : path.resolve(link);
      if (seen.has(key)) continue;
      const real = await realpathOrNull(link);
      if (!real || !samePath(real, target)) continue;
      seen.add(key);
      out.push(link);
    }
  }
  return out;
}

/** 仅移除指向已被移走目标的软链接别名；若别名路径已被换成真实文件/目录则拒绝误删 */
async function removeSymlinkAlias(linkPath) {
  const raw = String(linkPath == null ? '' : linkPath).trim();
  if (!raw) return true;
  const abs = path.resolve(raw);
  const st = await fsp.lstat(abs).catch(() => null);
  if (!st) return true;
  if (!st.isSymbolicLink()) throw new Error('别名路径已不是软链接，已跳过清理');
  try {
    await fsp.unlink(abs);
    return true;
  } catch (e) {
    if (process.platform === 'win32') {
      try {
        // Windows 目录 junction 需用 rmdir 移除
        await fsp.rmdir(abs);
        return true;
      } catch {}
    }
    throw e;
  }
}

module.exports = {
  TRASH_DIR_NAME,
  REDIRECT_ERROR,
  ensureSafeLocalTrashDir,
  moveToLocalTrash,
  resolveTrashEntry,
  removeSymlinkAlias,
  findSymlinkAliases,
  samePath,
};
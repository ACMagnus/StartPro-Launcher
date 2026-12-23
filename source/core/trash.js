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
  await fsp.rename(absTarget, dest);
  return { ok: true, trashPath: dest };
}

module.exports = { TRASH_DIR_NAME, REDIRECT_ERROR, ensureSafeLocalTrashDir, moveToLocalTrash };
'use strict';
/**
 * 截图管理：扫描游戏目录与各版本隔离目录下的 screenshots。
 * 缩略图由主进程用 Electron nativeImage 生成，这里只做文件扫描与路径校验。
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { versionsDir, versionDir } = require('./version');
const { inside, realpathOrNull } = require('./path-safety');

const SHOT_RE = /\.(png|jpe?g|webp|bmp)$/i;

async function shotRoots(gameDir) {
  const roots = [{ dir: path.join(gameDir, 'screenshots'), scope: 'global', versionId: '' }];
  const vdir = versionsDir(gameDir);
  let names = [];
  try {
    names = await fsp.readdir(vdir);
  } catch {
    return roots;
  }
  for (const name of names.sort((a, b) => a.localeCompare(b, 'zh-CN'))) {
    const sd = path.join(vdir, name, 'screenshots');
    try {
      if ((await fsp.stat(sd)).isDirectory()) roots.push({ dir: sd, scope: 'version', versionId: name });
    } catch {}
  }
  return roots;
}

/**
 * 游戏实际写入截图的目录：版本隔离开启时在 versions/<id>/screenshots，
 * 关闭隔离或未选择版本时才是全局 screenshots。
 */
function screenshotsDir(gameDir, versionId = '', isolated = false) {
  if (!gameDir) throw new Error('还没有设置游戏目录');
  const base = path.resolve(String(gameDir));
  const globalDir = path.join(base, 'screenshots');
  if (!versionId || !isolated) return globalDir;
  try {
    return path.join(versionDir(base, String(versionId)), 'screenshots');
  } catch {
    return globalDir;
  }
}

async function listScreenshots(gameDir) {
  if (!gameDir) return [];
  const roots = await shotRoots(gameDir);
  const seen = new Set();
  const out = [];
  for (const root of roots) {
    let entries;
    try {
      entries = await fsp.readdir(root.dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      if (!ent.isFile() || !SHOT_RE.test(ent.name)) continue;
      const file = path.join(root.dir, ent.name);
      const real = path.resolve(file);
      if (seen.has(real)) continue;
      seen.add(real);
      let st;
      try {
        st = await fsp.stat(file);
      } catch {
        continue;
      }
      out.push({
        key: crypto.createHash('sha1').update(real).digest('hex').slice(0, 16),
        file,
        name: ent.name,
        dir: root.dir,
        scope: root.scope,
        versionId: root.versionId,
        size: st.size,
        mtime: st.mtimeMs,
      });
    }
  }
  return out.sort((a, b) => b.mtime - a.mtime);
}

async function resolveShotFile(gameDir, file) {
  if (!gameDir || !file) throw new Error('缺少截图路径');
  const abs = path.resolve(String(file));
  if (!SHOT_RE.test(abs)) throw new Error('不是支持的图片文件');
  const roots = await shotRoots(gameDir);
  const rootDirs = roots.map((r) => path.resolve(r.dir));
  if (!rootDirs.some((r) => inside(r, abs))) throw new Error('截图不在当前游戏目录内');
  const st = await fsp.stat(abs).catch(() => null);
  if (!st || !st.isFile()) throw new Error('截图不存在或已被移动');
  // 挡住 screenshots 内的软链接文件指向游戏目录外；根目录/版本目录本身被软链仍然允许
  const real = await realpathOrNull(abs);
  const realRoots = await Promise.all(rootDirs.map(realpathOrNull));
  if (!real || !realRoots.some((r) => r && inside(r, real))) throw new Error('截图不在当前游戏目录内');
  return abs;
}

module.exports = { screenshotsDir, listScreenshots, resolveShotFile, shotRoots, SHOT_RE };
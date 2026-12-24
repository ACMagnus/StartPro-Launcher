'use strict';
/**
 * 截图管理：扫描游戏目录与各版本隔离目录下的 screenshots。
 * 缩略图由主进程用 Electron nativeImage 生成，这里只做文件扫描与路径校验。
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const crypto = require('crypto');
const { versionsDir, versionDir, isInternalVersionTempName } = require('./version');
const { inside, realpathOrNull, assertDirectoryRoot } = require('./path-safety');

const SHOT_RE = /\.(png|jpe?g|webp|bmp)$/i;

async function shotRoots(gameDir) {
  const globalShots = path.join(gameDir, 'screenshots');
  // screenshots 根是文件、失效软链接或指向文件的软链接时直接报错，避免界面误显示“没有截图”
  await assertDirectoryRoot(globalShots, '截图目录 screenshots ');
  const roots = [{ dir: globalShots, scope: 'global', versionId: '' }];
  const vdir = versionsDir(gameDir);
  let entries = [];
  try {
    entries = await fsp.readdir(vdir, { withFileTypes: true });
  } catch {
    return roots;
  }
  // 真实版本目录排在软链接版本目录之前，多个版本指向同一磁盘目录时优先归属真实版本；
  // 版本删除/复制/回滚事务临时目录不是有效版本，不能把其中的截图当成幽灵隔离截图列出来；
  // 只过滤严格内部命名，手工创建的点前缀版本（如 .spl-my-version）仍应展示其截图
  const ordered = entries
    .filter((ent) => (ent.isDirectory() || ent.isSymbolicLink()) && !isInternalVersionTempName(ent.name))
    .sort((a, b) => (Number(a.isSymbolicLink()) - Number(b.isSymbolicLink())) || a.name.localeCompare(b.name, 'zh-CN'));
  for (const ent of ordered) {
    const sd = path.join(vdir, ent.name, 'screenshots');
    try {
      if ((await fsp.stat(sd)).isDirectory()) roots.push({ dir: sd, scope: 'version', versionId: ent.name });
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
  const rootPairs = (await Promise.all(roots.map(async (root) => ({ root, realRoot: await realpathOrNull(root.dir) }))))
    .filter((x) => x.realRoot);
  const realRoots = rootPairs.map((x) => x.realRoot);
  const seen = new Set();
  const out = [];
  for (const { root, realRoot } of rootPairs) {
    let entries;
    try {
      entries = await fsp.readdir(root.dir, { withFileTypes: true });
    } catch {
      continue;
    }
    // 普通图片排在软链接图片之前，同目录既能直连又存在别名时展示真实文件而不是别名
    const ordered = [...entries].sort((a, b) => Number(a.isSymbolicLink()) - Number(b.isSymbolicLink()));
    for (const ent of ordered) {
      const isLink = ent.isSymbolicLink();
      if ((!ent.isFile() && !isLink) || !SHOT_RE.test(ent.name)) continue;
      const file = path.join(root.dir, ent.name);
      // 普通截图的真实路径可直接由已解析的根拼出，列表几百上千张时少一轮 realpath 系统调用
      const real = isLink ? await realpathOrNull(file) : path.join(realRoot, ent.name);
      if (!real) continue;
      if (isLink) {
        // 与 resolveShotFile 一致：允许仍位于游戏截图根内的图片软链接，隐藏指向外部或悬空的别名
        const lst = await fsp.stat(real).catch(() => null);
        if (!lst || !lst.isFile()) continue;
        if (!realRoots.some((r) => inside(r, real))) continue;
      }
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
        isAlias: isLink,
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

/** 校验并创建截图目录；目录被普通文件/失效软链接占用时给出明确中文错误 */
async function ensureShotDir(gameDir, versionId = '', isolated = false) {
  const dir = screenshotsDir(gameDir, versionId, isolated);
  await assertDirectoryRoot(dir, '截图目录 screenshots ');
  await fsp.mkdir(dir, { recursive: true });
  return dir;
}

module.exports = { screenshotsDir, ensureShotDir, listScreenshots, resolveShotFile, shotRoots, SHOT_RE };
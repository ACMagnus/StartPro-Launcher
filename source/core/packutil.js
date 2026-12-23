'use strict';
/**
 * 整合包安装公共工具：ZIP 路径安全校验、版本元数据保护与失败回滚辅助。
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

/** 防止整合包里的 ../ 或绝对路径写出版本目录 */
function safeJoin(root, rel) {
  const base = path.resolve(root);
  const dest = path.resolve(root, rel);
  if (dest !== base && !dest.startsWith(base + path.sep)) throw new Error(`整合包包含非法路径：${rel}`);
  return dest;
}

/** 统一反斜杠、折叠 . 与 ..；任何越界或空路径都直接拒绝 */
function normalizePackPath(rel) {
  const raw = String(rel == null ? '' : rel).replace(/\\/g, '/');
  if (!raw.trim()) throw new Error('整合包包含非法路径：(空)');
  const normalized = path.posix.normalize(raw);
  if (normalized === '.' || normalized === '..' || normalized.startsWith('../') || path.posix.isAbsolute(normalized)) {
    throw new Error(`整合包包含非法路径：${rel}`);
  }
  return normalized;
}

/**
 * 版本元数据（json/jar/.pcl2_install.json）不允许被 index 文件或覆盖文件改写。
 * 先规范化路径，再按大小写不敏感方式比较，避免 Windows 上大小写不同绕过保护。
 */
function packTarget(base, rel, packVersionId) {
  const normalized = normalizePackPath(rel);
  const dest = safeJoin(base, normalized);
  const root = path.resolve(base);
  const guarded = new Set(
    [path.join(root, `${packVersionId}.json`), path.join(root, `${packVersionId}.jar`), path.join(root, '.pcl2_install.json')]
      .map((p) => path.resolve(p).toLowerCase())
  );
  if (guarded.has(dest.toLowerCase())) throw new Error(`整合包包含非法覆盖路径：${rel}`);
  return dest;
}

/** 整合包 Forge/NeoForge 安装器按基础游戏版本解析兼容 Java；旧调用方未传回调时沿用 javaPath */
async function resolvePackJava({ javaPath = 'java', resolveJava = null } = {}, mcVersion) {
  if (typeof resolveJava === 'function') {
    const resolved = await resolveJava(mcVersion);
    if (resolved) return resolved;
  }
  return javaPath;
}

/** 记录安装前已存在的版本目录名，用于失败时只清理本轮新建的版本 */
function snapshotVersionIds(gameDir) {
  try {
    return new Set(fs.readdirSync(path.join(gameDir, 'versions')));
  } catch {
    return new Set();
  }
}

/** 整合包失败后清理本轮安装的基础版本/加载器目录（共享的 libraries/assets 缓存保留） */
async function cleanupNewVersionDirs(gameDir, before) {
  const root = path.join(gameDir, 'versions');
  let names = [];
  try {
    names = await fsp.readdir(root);
  } catch {
    return [];
  }
  const removed = [];
  for (const name of names) {
    if (before.has(name)) continue;
    try {
      await fsp.rm(path.join(root, name), { recursive: true, force: true });
      removed.push(name);
    } catch {}
  }
  return removed;
}

module.exports = { safeJoin, normalizePackPath, packTarget, resolvePackJava, snapshotVersionIds, cleanupNewVersionDirs };
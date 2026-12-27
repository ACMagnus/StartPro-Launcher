'use strict';
/**
 * 空间清理：只清理可安全重建的目录（日志、崩溃报告、启动器回收站），不碰存档、Mod、资源文件。
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { realpathOrNull } = require('./path-safety');
const { isInternalVersionTempName } = require('./version');

const CATEGORIES = [
  {
    key: 'logs',
    label: '游戏日志',
    desc: 'logs 目录内的日志文件，下次启动游戏会自动重新生成',
    subdirs: ['logs'],
  },
  {
    key: 'crash',
    label: '崩溃报告',
    desc: 'crash-reports 目录内的历史崩溃文本',
    subdirs: ['crash-reports'],
  },
  {
    key: 'trash',
    label: '启动器回收站',
    desc: '「删除存档」时移入的本地回收站内容，清理后无法恢复',
    subdirs: ['.spl-trash'],
  },
];

async function safeCategoryDir(root, sub) {
  const realRoot = await realpathOrNull(root);
  if (!realRoot) return { dir: null, reason: '' };
  const dir = path.join(root, sub);
  const realDir = await realpathOrNull(dir);
  if (!realDir) return { dir: null, reason: '' };
  let st = null;
  try {
    st = await fsp.stat(realDir);
  } catch {}
  if (!st || !st.isDirectory()) return { dir: null, reason: '' };
  // 只允许真正的直接子目录：logs -> 外部目录或 ../saves 等重定向一律跳过，
  // 避免清理时顺着软链接删掉游戏目录外或其他重要目录里的文件。
  const rel = path.relative(realRoot, realDir);
  const expected = process.platform === 'win32' ? sub.toLowerCase() : sub;
  const actual = process.platform === 'win32' ? rel.toLowerCase() : rel;
  if (rel === '' || rel === '..' || rel.startsWith('..' + path.sep) || path.isAbsolute(rel) || actual !== expected) {
    return { dir: null, reason: '目录指向游戏目录外或被重定向，已跳过清理' };
  }
  return { dir, reason: '' };
}

async function walkFiles(dir) {
  const out = [];
  async function walk(cur) {
    let entries;
    try {
      entries = await fsp.readdir(cur, { withFileTypes: true });
    } catch {
      return;
    }
    for (const e of entries) {
      if (e.isSymbolicLink()) continue;
      const full = path.join(cur, e.name);
      if (e.isDirectory()) {
        await walk(full);
      } else if (e.isFile()) {
        try {
          const st = await fsp.stat(full);
          out.push({ path: full, size: st.size });
        } catch {}
      }
    }
  }
  await walk(dir);
  return out;
}

async function rootDirs(gameDir) {
  const dirs = [];
  const issues = [];
  const seen = new Set();
  const addRoot = async (root, issueLabel = '') => {
    const real = await realpathOrNull(root);
    if (!real) {
      if (issueLabel) issues.push({ key: 'version', label: issueLabel, reason: '版本目录软链接已失效或目标不存在，已跳过清理' });
      return;
    }
    let st = null;
    try {
      st = await fsp.stat(real);
    } catch {}
    if (!st || !st.isDirectory()) {
      if (issueLabel) issues.push({ key: 'version', label: issueLabel, reason: '版本目录软链接指向的不是文件夹，已跳过清理' });
      return;
    }
    const key = process.platform === 'win32' ? real.toLowerCase() : real;
    if (seen.has(key)) return;
    seen.add(key);
    dirs.push(root);
  };
  const base = path.resolve(gameDir);
  await addRoot(base);
  const versionsRoot = path.join(base, 'versions');
  try {
    const vs = await fsp.readdir(versionsRoot, { withFileTypes: true });
    for (const v of vs) {
      // 仅跳过本启动器严格命名的版本事务临时目录（.spl-deleting/copying/recover-<pid>-<ts>-<rand>），
      // 手工创建的普通点前缀版本仍应正常统计和清理其日志/崩溃/回收站
      if (isInternalVersionTempName(v.name)) continue;
      // 整个版本目录被用户软链到其他磁盘时仍纳入清理范围（path-safety 同样允许）；
      // 按真实路径去重，避免版本软链接指回游戏根目录或同一目标时重复统计与清理。
      if (v.isSymbolicLink()) await addRoot(path.join(versionsRoot, v.name), `版本目录 versions/${v.name}`);
      else if (v.isDirectory()) await addRoot(path.join(versionsRoot, v.name));
    }
  } catch {}
  return { dirs, issues };
}

async function scan(gameDir) {
  if (!gameDir) throw new Error('还没有设置游戏目录');
  const { dirs: roots, issues } = await rootDirs(gameDir);
  const categories = [];
  const skipped = [];
  const skippedSeen = new Set();
  for (const issue of issues) {
    const sig = `${issue.key}|${issue.label}|${issue.reason}`;
    if (skippedSeen.has(sig)) continue;
    skippedSeen.add(sig);
    skipped.push(issue);
  }
  let totalBytes = 0;
  let totalFiles = 0;
  for (const cat of CATEGORIES) {
    let bytes = 0;
    let files = 0;
    for (const root of roots) {
      for (const sub of cat.subdirs) {
        const safe = await safeCategoryDir(root, sub);
        if (safe.reason) {
          const sig = `${cat.key}|${root}|${sub}`;
          if (!skippedSeen.has(sig)) {
            skippedSeen.add(sig);
            skipped.push({ key: cat.key, label: cat.label, reason: safe.reason });
          }
          continue;
        }
        if (!safe.dir) continue;
        const list = await walkFiles(safe.dir);
        for (const f of list) {
          bytes += f.size;
          files++;
        }
      }
    }
    totalBytes += bytes;
    totalFiles += files;
    categories.push({ key: cat.key, label: cat.label, desc: cat.desc, files, bytes });
  }
  return { ok: true, gameDir, totalBytes, totalFiles, categories, skipped };
}

async function clean(gameDir, keys) {
  if (!gameDir) throw new Error('还没有设置游戏目录');
  // 未传分类（undefined）时保持清理全部；显式传入空数组表示用户没有勾选任何分类，应清理 0 项
  const wanted = new Set(Array.isArray(keys) ? keys : CATEGORIES.map((c) => c.key));
  const { dirs: roots, issues } = await rootDirs(gameDir);
  let freedBytes = 0;
  let removedFiles = 0;
  const errors = [];
  const skipped = [];
  const skippedSeen = new Set();
  if (wanted.size > 0) {
    for (const issue of issues) {
      const sig = `${issue.key}|${issue.label}|${issue.reason}`;
      if (skippedSeen.has(sig)) continue;
      skippedSeen.add(sig);
      skipped.push(issue);
    }
  }
  for (const cat of CATEGORIES) {
    if (!wanted.has(cat.key)) continue;
    for (const root of roots) {
      for (const sub of cat.subdirs) {
        const safe = await safeCategoryDir(root, sub);
        if (safe.reason) {
          const sig = `${cat.key}|${root}|${sub}`;
          if (!skippedSeen.has(sig)) {
            skippedSeen.add(sig);
            skipped.push({ key: cat.key, label: cat.label, reason: safe.reason });
          }
          continue;
        }
        if (!safe.dir) continue;
        const list = await walkFiles(safe.dir);
        for (const f of list) {
          try {
            await fsp.unlink(f.path);
            freedBytes += f.size;
            removedFiles++;
          } catch (e) {
            errors.push(`${path.basename(f.path)}: ${String((e && e.message) || e)}`);
          }
        }
      }
    }
  }
  return { ok: true, freedBytes, removedFiles, errors, skipped };
}

module.exports = { CATEGORIES, scan, clean };

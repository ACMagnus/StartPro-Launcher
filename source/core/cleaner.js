'use strict';
/**
 * 空间清理：只清理可安全重建的目录（日志、崩溃报告、启动器回收站），不碰存档、Mod、资源文件。
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');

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
  const dirs = [path.resolve(gameDir)];
  const versionsRoot = path.join(gameDir, 'versions');
  try {
    const vs = await fsp.readdir(versionsRoot, { withFileTypes: true });
    for (const v of vs) {
      if (v.isDirectory()) dirs.push(path.join(versionsRoot, v.name));
    }
  } catch {}
  return dirs;
}

async function scan(gameDir) {
  if (!gameDir) throw new Error('还没有设置游戏目录');
  const roots = await rootDirs(gameDir);
  const categories = [];
  let totalBytes = 0;
  let totalFiles = 0;
  for (const cat of CATEGORIES) {
    let bytes = 0;
    let files = 0;
    for (const root of roots) {
      for (const sub of cat.subdirs) {
        const dir = path.join(root, sub);
        const list = await walkFiles(dir);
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
  return { ok: true, gameDir, totalBytes, totalFiles, categories };
}

async function clean(gameDir, keys) {
  if (!gameDir) throw new Error('还没有设置游戏目录');
  const wanted = new Set(Array.isArray(keys) && keys.length ? keys : CATEGORIES.map((c) => c.key));
  const roots = await rootDirs(gameDir);
  let freedBytes = 0;
  let removedFiles = 0;
  const errors = [];
  for (const cat of CATEGORIES) {
    if (!wanted.has(cat.key)) continue;
    for (const root of roots) {
      for (const sub of cat.subdirs) {
        const dir = path.resolve(root, sub);
        // 安全检查：必须位于游戏目录之下
        if (!dir.startsWith(path.resolve(gameDir) + path.sep)) continue;
        const list = await walkFiles(dir);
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
  return { ok: true, freedBytes, removedFiles, errors };
}

module.exports = { CATEGORIES, scan, clean };

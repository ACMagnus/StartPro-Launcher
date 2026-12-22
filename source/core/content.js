'use strict';
/**
 * 版本内容管理（Mod / 资源包 / 光影包）
 * 纯 Node 实现，不依赖 Electron，便于单测。
 *
 * 目录约定（与游戏一致）：
 *   mods/           .jar / .zip；禁用时改名 .disabled
 *   resourcepacks/  .zip 或文件夹；禁用时改名 .disabled
 *   shaderpacks/    .zip 或文件夹；禁用时改名 .disabled
 *
 * 读取 jar / zip 内的元数据，把「文件名」变成「可读的标题 + 版本 + 简介」，
 * 并检测同一内容的重复安装（同一 modId / 同名资源包）。
 */
const fs = require('fs');
const path = require('path');

let AdmZip = null;
try {
  AdmZip = require('adm-zip');
} catch {}

const KINDS = {
  mods: {
    dir: 'mods',
    label: 'Mod',
    exts: /\.(jar|zip)(\.disabled)?$/i,
    allowDirs: false,
  },
  resourcepacks: {
    dir: 'resourcepacks',
    label: '资源包',
    exts: /\.zip(\.disabled)?$/i,
    allowDirs: true,
  },
  shaderpacks: {
    dir: 'shaderpacks',
    label: '光影包',
    exts: /\.zip(\.disabled)?$/i,
    allowDirs: true,
  },
};

function infoOf(kind) {
  const info = KINDS[kind];
  if (!info) throw new Error('不支持的内容类型：' + kind);
  return info;
}

function ensureKind(kind) {
  return infoOf(kind);
}

function contentDir(gameDir, kind) {
  if (!gameDir) throw new Error('游戏目录为空');
  return path.join(gameDir, ensureKind(kind).dir);
}

function isDisabledName(name) {
  return /\.disabled$/i.test(String(name || ''));
}

function stripDisabled(name) {
  return String(name || '').replace(/\.disabled$/i, '');
}

function assertName(kind, name, isDir = false) {
  const info = ensureKind(kind);
  if (typeof name !== 'string' || !name || name.includes('\0') || /[\\/]/.test(name) || name === '.' || name === '..') {
    throw new Error('非法的文件名');
  }
  if (isDir) {
    if (!info.allowDirs) throw new Error('不是可管理的' + info.label + '文件');
    return name;
  }
  // 资源包/光影包允许文件夹，名称可能自带版本号（如 Fresh Animations 1.9）或点号；
  // 文件扩展名在 assertEntry 里结合实际条目类型校验，不能只凭名称尾缀把文件夹挡掉。
  if (!info.allowDirs && !info.exts.test(name)) {
    throw new Error('不是可管理的' + info.label + '文件');
  }
  return name;
}

/** 实际条目必须是合法文件，或（资源包/光影包）文件夹 */
function assertEntry(dir, kind, name) {
  let safe = assertName(kind, name);
  const target = path.join(dir, safe);
  let st;
  try {
    st = fs.lstatSync(target);
  } catch {
    throw new Error(infoOf(kind).label + '不存在');
  }
  const info = infoOf(kind);
  if (st.isDirectory()) {
    if (!info.allowDirs) throw new Error('不是可管理的' + info.label + '文件');
    safe = assertName(kind, name, true);
  } else if (!info.exts.test(safe)) {
    throw new Error('不是可管理的' + info.label + '文件');
  }
  return safe;
}

function existsPayload(dir, name) {
  try {
    fs.lstatSync(path.join(dir, name));
    return true;
  } catch {
    return false;
  }
}

function scanNames(dir, kind) {
  const info = ensureKind(kind);
  if (!fs.existsSync(dir)) return [];
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  const out = [];
  for (const ent of entries) {
    const name = ent.name;
    if (name.startsWith('.')) continue;
    if (ent.isDirectory()) {
      if (!info.allowDirs) continue;
      out.push(name);
    } else if (ent.isFile()) {
      if (!info.exts.test(name)) continue;
      out.push(name);
    }
  }
  return out;
}

/** 只返回文件名列表（兼容旧的 mods:list） */
function listNames(gameDir, kind = 'mods') {
  return scanNames(contentDir(gameDir, kind), kind).sort((a, b) => a.localeCompare(b, 'zh-CN'));
}

function cleanText(v) {
  if (v == null) return '';
  if (typeof v === 'object') {
    if (typeof v.text === 'string') return v.text.trim();
    if (Array.isArray(v)) return v.map(cleanText).filter(Boolean).join(' ').trim();
    if (typeof v.translate === 'string') return v.translate.trim();
    return '';
  }
  return String(v).replace(/\s+/g, ' ').trim();
}

function clip(s, max = 140) {
  const str = cleanText(s);
  return str.length > max ? str.slice(0, max - 1) + '…' : str;
}

/* ------------------------- 元数据读取 ------------------------- */

function readEntryText(zip, names) {
  for (const n of names) {
    try {
      const entry = zip.getEntry(n);
      if (entry) return entry.getData().toString('utf8');
    } catch {}
  }
  return '';
}

function jsonOrNull(text) {
  if (!text) return null;
  try {
    return JSON.parse(text);
  } catch {
    return null;
  }
}

function parseTomlString(text, key) {
  if (!text) return '';
  const m = new RegExp('^\\s*' + key + '\\s*=\\s*"([^"]*)"', 'm').exec(text);
  if (m) return m[1];
  const m2 = new RegExp("^\\s*" + key + "\\s*=\\s*'([^']*)'", 'm').exec(text);
  if (m2) return m2[1];
  const m3 = new RegExp('^\\s*' + key + '\\s*=\\s*([^\\s#]+)', 'm').exec(text);
  return m3 ? m3[1] : '';
}

function readModMetaFromZip(zip) {
  // Fabric
  const fabric = jsonOrNull(readEntryText(zip, ['fabric.mod.json']));
  if (fabric) {
    return {
      id: cleanText(fabric.id),
      title: cleanText(fabric.name) || cleanText(fabric.id),
      version: cleanText(fabric.version),
      desc: clip(fabric.description),
    };
  }
  // Quilt
  const quilt = jsonOrNull(readEntryText(zip, ['quilt.mod.json']));
  if (quilt && quilt.quilt_loader) {
    const ql = quilt.quilt_loader;
    const md = (ql.metadata && typeof ql.metadata === 'object' ? ql.metadata : {}) || {};
    return {
      id: cleanText(ql.id),
      title: cleanText(md.name) || cleanText(ql.id),
      version: cleanText(ql.version),
      desc: clip(md.description),
    };
  }
  // Forge / NeoForge
  const toml = readEntryText(zip, ['META-INF/mods.toml', 'META-INF/neoforge.mods.toml']);
  if (toml) {
    return {
      id: parseTomlString(toml, 'modId'),
      title: parseTomlString(toml, 'displayName') || parseTomlString(toml, 'modId'),
      version: parseTomlString(toml, 'version'),
      desc: clip(parseTomlString(toml, 'description')),
    };
  }
  // 旧版 Forge
  const mcmod = jsonOrNull(readEntryText(zip, ['mcmod.info']));
  if (mcmod) {
    const arr = Array.isArray(mcmod) ? mcmod : Array.isArray(mcmod.modList) ? mcmod.modList : [];
    const first = arr[0];
    if (first && typeof first === 'object') {
      return {
        id: cleanText(first.modid),
        title: cleanText(first.name) || cleanText(first.modid),
        version: cleanText(first.version),
        desc: clip(first.description),
      };
    }
  }
  return null;
}

function readPackMetaFromZip(zip) {
  const meta = jsonOrNull(readEntryText(zip, ['pack.mcmeta']));
  if (!meta || !meta.pack) return null;
  const pack = meta.pack;
  let ver = '';
  if (pack.pack_format != null) ver = '格式 ' + pack.pack_format;
  return { desc: clip(pack.description), version: ver, id: '' };
}

function readMeta(kind, fullPath, isDir, name) {
  const base = stripDisabled(name).replace(/\.(jar|zip)$/i, '');
  const fallback = { id: '', title: base, version: '', desc: '' };
  try {
    if (isDir) {
      const packFile = path.join(fullPath, 'pack.mcmeta');
      if (fs.existsSync(packFile)) {
        const meta = jsonOrNull(fs.readFileSync(packFile, 'utf8'));
        const pack = meta && meta.pack;
        if (pack) {
          return {
            ...fallback,
            title: cleanText(pack.title) || base,
            version: pack.pack_format != null ? '格式 ' + pack.pack_format : '',
            desc: clip(pack.description),
          };
        }
      }
      return fallback;
    }
    if (!AdmZip) return fallback;
    const zip = new AdmZip(fullPath);
    if (kind === 'mods') {
      const m = readModMetaFromZip(zip);
      if (m) {
        return {
          id: m.id,
          title: m.title || base,
          version: m.version || '',
          desc: m.desc || '',
        };
      }
    } else {
      const p = readPackMetaFromZip(zip);
      if (p) return { ...fallback, ...p, title: base };
    }
  } catch {}
  return fallback;
}

/* ------------------------- 列表 ------------------------- */

function duplicateGroups(items) {
  const groups = new Map();
  for (const it of items) {
    const key = String(it.id || it.title || it.base || '')
      .trim()
      .toLowerCase();
    if (!key) continue;
    if (!groups.has(key)) groups.set(key, []);
    groups.get(key).push(it);
  }
  const out = [];
  for (const [key, list] of groups) {
    // 同一个 jar 的启用/禁用副本不重复计；不同基础文件名才算重复安装
    const bases = new Set(list.map((x) => x.base.toLowerCase()));
    if (bases.size > 1) {
      out.push({ key, label: list[0].title || list[0].base, names: list.map((x) => x.name) });
    }
  }
  return out;
}

function list(gameDir, kind = 'mods') {
  const info = ensureKind(kind);
  const dir = contentDir(gameDir, kind);
  const names = scanNames(dir, kind);
  const items = [];
  for (const name of names) {
    let stat = null;
    let isDir = false;
    try {
      const full = path.join(dir, name);
      stat = fs.statSync(full);
      isDir = stat.isDirectory();
    } catch {
      continue;
    }
    const meta = readMeta(kind, path.join(dir, name), isDir, name);
    items.push({
      name,
      base: stripDisabled(name),
      enabled: !isDisabledName(name),
      isDir,
      size: stat ? stat.size : 0,
      mtime: stat ? stat.mtimeMs : 0,
      id: meta.id || '',
      title: meta.title || stripDisabled(name).replace(/\.(jar|zip)$/i, ''),
      version: meta.version || '',
      desc: meta.desc || '',
    });
  }
  items.sort((a, b) => Number(b.enabled) - Number(a.enabled) || a.name.localeCompare(b.name, 'zh-CN'));
  return { kind, dir, items, duplicates: duplicateGroups(items) };
}

/* ------------------------- 变更 ------------------------- */

function toggle(gameDir, kind = 'mods', name, enabled) {
  const dir = contentDir(gameDir, kind);
  const safe = assertEntry(dir, kind, name);
  const src = path.join(dir, safe);
  const disabled = isDisabledName(safe);
  if (!!enabled === !disabled) return list(gameDir, kind);
  const base = stripDisabled(safe);
  const destName = enabled ? base : base + '.disabled';
  const dest = path.join(dir, destName);
  if (existsPayload(dir, destName)) throw new Error('目标文件已存在：' + destName);
  fs.renameSync(src, dest);
  return list(gameDir, kind);
}

function remove(gameDir, kind = 'mods', name) {
  const dir = contentDir(gameDir, kind);
  const safe = assertEntry(dir, kind, name);
  const target = path.join(dir, safe);
  const st = fs.lstatSync(target);
  if (st.isDirectory()) fs.rmSync(target, { recursive: true, force: true });
  else fs.unlinkSync(target);
  return { ok: true };
}

function toggleAll(gameDir, kind = 'mods', enabled) {
  const dir = contentDir(gameDir, kind);
  if (!fs.existsSync(dir)) return { ...list(gameDir, kind), failed: [] };
  const failed = [];
  for (const name of scanNames(dir, kind)) {
    const disabled = isDisabledName(name);
    if (!!enabled === !disabled) continue;
    const base = stripDisabled(name);
    const destName = enabled ? base : base + '.disabled';
    if (existsPayload(dir, destName)) {
      failed.push({ name, error: '目标文件已存在' });
      continue;
    }
    try {
      fs.renameSync(path.join(dir, name), path.join(dir, destName));
    } catch (e) {
      failed.push({ name, error: String((e && e.message) || e || '重命名失败') });
    }
  }
  return { ...list(gameDir, kind), failed };
}

/** 扫描整个游戏目录（非隔离版本用）的内容概览，供概览卡片显示 */
function summary(gameDir) {
  const out = {};
  for (const kind of Object.keys(KINDS)) {
    try {
      const r = list(gameDir, kind);
      out[kind] = { total: r.items.length, enabled: r.items.filter((x) => x.enabled).length, duplicates: r.duplicates.length };
    } catch {
      out[kind] = { total: 0, enabled: 0, duplicates: 0 };
    }
  }
  return out;
}

module.exports = {
  KINDS,
  list,
  listNames,
  toggle,
  toggleAll,
  remove,
  summary,
  contentDir,
  assertName,
  duplicateGroups,
};
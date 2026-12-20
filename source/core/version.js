'use strict';
/**
 * 本地版本扫描 / inheritsFrom 合并（用于 Fabric、Forge、OptiFine 等衍生版本）
 */
const fs = require('fs');
const path = require('path');
const fsp = fs.promises;

function versionsDir(gameDir) {
  return path.join(gameDir, 'versions');
}

function versionDir(gameDir, id) {
  // 版本名来自 UI / 配置，必须挡住路径穿越，避免删除或写入 versions 目录之外
  if (typeof id !== 'string' || !id.trim() || id === '.' || id === '..' || /[\\/]/.test(id)) {
    throw new Error(`非法的版本名：${id || '(空)'}`);
  }
  return path.join(versionsDir(gameDir), id);
}

/**
 * 将用户自定义的版本名规范为跨平台安全的文件夹/文件名：
 * 去掉 Windows 非法字符、控制字符、首尾点与空格、过长名称，并避开 Windows 保留设备名。
 * 自动生成的版本名（1.21.4-Fabric 0.16.10 等）不会被改动；结果为空时返回 fallback。
 */
function sanitizeVersionName(input, fallback = '') {
  let name = String(input == null ? '' : input)
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^\.+/, '')
    .replace(/[. ]+$/g, '')
    .slice(0, 80)
    .replace(/[. ]+$/g, '');
  if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(name)) name = `_${name}`;
  if (!name || name === '.' || name === '..') return fallback;
  return name;
}

function listLocalVersions(gameDir) {
  const dir = versionsDir(gameDir);
  if (!fs.existsSync(dir)) return [];
  const out = [];
  for (const name of fs.readdirSync(dir)) {
    const vd = path.join(dir, name);
    let st;
    try {
      st = fs.statSync(vd);
    } catch {
      continue;
    }
    if (!st.isDirectory()) continue;
    const jsonPath = path.join(vd, `${name}.json`);
    if (!fs.existsSync(jsonPath)) continue;
    let json = null;
    try {
      json = JSON.parse(fs.readFileSync(jsonPath, 'utf8'));
    } catch {
      continue;
    }
    const jarPath = path.join(vd, `${name}.jar`);
    const jarExists = fs.existsSync(jarPath);
    let size = 0;
    let mtime = st.mtime;
    try {
      if (jarExists) {
        const js = fs.statSync(jarPath);
        size = js.size;
        mtime = js.mtime;
      }
    } catch {}
    out.push({
      id: name,
      type: json.type || (json.inheritsFrom ? 'modified' : 'release'),
      inheritsFrom: json.inheritsFrom || '',
      releaseTime: json.releaseTime || mtime.toISOString(),
      lastUsed: mtime.toISOString(),
      jar: jarExists,
      size,
      loader: detectLoader(json, name) || (json.inheritsFrom ? detectLoader(null, json.inheritsFrom) : ''),
    });
  }
  return out.sort((a, b) => new Date(b.lastUsed) - new Date(a.lastUsed));
}

/** 异步并行版：启动和刷新版本列表时不再阻塞主进程，版本很多时更明显 */
async function listLocalVersionsAsync(gameDir) {
  const dir = versionsDir(gameDir);
  let names;
  try {
    names = await fsp.readdir(dir);
  } catch {
    return [];
  }
  const items = await Promise.all(
    names.map(async (name) => {
      const vd = path.join(dir, name);
      let st;
      try {
        st = await fsp.stat(vd);
      } catch {
        return null;
      }
      if (!st.isDirectory()) return null;
      const jsonPath = path.join(vd, `${name}.json`);
      let json;
      try {
        json = JSON.parse(await fsp.readFile(jsonPath, 'utf8'));
      } catch {
        return null;
      }
      const jarPath = path.join(vd, `${name}.jar`);
      let jarExists = false;
      let size = 0;
      let mtime = st.mtime;
      try {
        const js = await fsp.stat(jarPath);
        jarExists = true;
        size = js.size;
        mtime = js.mtime;
      } catch {}
      return {
        id: name,
        type: json.type || (json.inheritsFrom ? 'modified' : 'release'),
        inheritsFrom: json.inheritsFrom || '',
        releaseTime: json.releaseTime || mtime.toISOString(),
        lastUsed: mtime.toISOString(),
        jar: jarExists,
        size,
        loader: detectLoader(json, name) || (json.inheritsFrom ? detectLoader(null, json.inheritsFrom) : ''),
      };
    })
  );
  return items.filter(Boolean).sort((a, b) => new Date(b.lastUsed) - new Date(a.lastUsed));
}

function detectLoader(json, id) {
  const name = id.toLowerCase();
  const lower = JSON.stringify((json && json.mainClass) || '') + JSON.stringify((json && json.id) || '');
  if (/fabric/i.test(name) || /fabric/i.test(lower)) return 'Fabric';
  if (/quilt/i.test(name)) return 'Quilt';
  if (/neoforge/i.test(name)) return 'NeoForge';
  if (/forge/i.test(name) || /forge/i.test(lower)) return 'Forge';
  if (/optifine|opti/i.test(name)) return 'OptiFine';
  return '';
}

/** 沿 inheritsFrom 追到真正的 Minecraft 原版版本（整合包 / 加载器 / 自定义名称都能正确归位） */
function baseVersionId(id, gameDir, depth = 0) {
  if (!id || depth > 8) return id;
  try {
    const json = readVersionJson(id, gameDir);
    if (!json.inheritsFrom) return id;
    return baseVersionId(json.inheritsFrom, gameDir, depth + 1);
  } catch {
    return id;
  }
}

function readVersionJson(id, gameDir) {
  const p = path.join(versionDir(gameDir, id), `${id}.json`);
  if (!fs.existsSync(p)) throw new Error(`未找到版本 ${id}`);
  return JSON.parse(fs.readFileSync(p, 'utf8'));
}

/** 递归合并 inheritsFrom，返回可供启动的完整版本对象 */
function mergeVersionJson(id, gameDir, depth = 0) {
  if (depth > 4) throw new Error('inheritsFrom 层级过深');
  const child = readVersionJson(id, gameDir);
  let merged = { ...child };
  if (child.inheritsFrom) {
    const parent = mergeVersionJson(child.inheritsFrom, gameDir, depth + 1);
    merged = {
      ...parent,
      ...child,
      id: child.id || id,
      inheritsFrom: child.inheritsFrom,
      libraries: mergeLibraries(parent.libraries || [], child.libraries || []),
      arguments: mergeArguments(parent.arguments, child.arguments),
      mainClass: child.mainClass || parent.mainClass,
      assets: child.assets || parent.assets,
      assetIndex: child.assetIndex || parent.assetIndex,
      downloads: { ...(parent.downloads || {}), ...(child.downloads || {}) },
      javaVersion: child.javaVersion || parent.javaVersion,
      minecraftArguments: child.minecraftArguments || parent.minecraftArguments,
    };
  }
  return merged;
}

function libKey(lib) {
  return `${lib.name}`;
}

function mergeLibraries(parentLibs, childLibs) {
  const map = new Map();
  for (const l of parentLibs) map.set(libKey(l), l);
  for (const l of childLibs) map.set(libKey(l), l); // 子版本覆盖同名库
  return Array.from(map.values());
}

function mergeArguments(parentArgs, childArgs) {
  if (!parentArgs && !childArgs) return undefined;
  const norm = (a) => (Array.isArray(a) ? { game: a, jvm: [] } : a || { game: [], jvm: [] });
  const p = norm(parentArgs);
  const c = norm(childArgs);
  return {
    game: [...(p.game || []), ...(c.game || [])],
    jvm: [...(p.jvm || []), ...(c.jvm || [])],
  };
}

/** 版本根目录（版本隔离时会话目录，非隔离时游戏根目录） */
function versionGameDir(gameDir, id, isolated) {
  return isolated ? versionDir(gameDir, id) : gameDir;
}

module.exports = {
  versionsDir,
  versionDir,
  sanitizeVersionName,
  listLocalVersions,
  listLocalVersionsAsync,
  readVersionJson,
  mergeVersionJson,
  versionGameDir,
  detectLoader,
  baseVersionId,
};

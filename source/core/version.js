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

/** 版本 JSON 根节点必须是普通对象；损坏/手改写入的 null、数组或标量不能拖垮整个版本列表 */
function isVersionJsonObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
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
      if (!isVersionJsonObject(json)) continue;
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
      loader: resolveLoader(json, name, gameDir),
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
        if (!isVersionJsonObject(json)) return null;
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
        loader: resolveLoader(json, name, gameDir),
      };
    })
  );
  return items.filter(Boolean).sort((a, b) => new Date(b.lastUsed) - new Date(a.lastUsed));
}

function loaderFromExplicit(json) {
  const explicit = `${(json && json.type) || ''} ${(json && json.mainClass) || ''}`.toLowerCase();
  if (/quilt/i.test(explicit)) return 'Quilt';
  if (/fabric/i.test(explicit)) return 'Fabric';
  if (/neoforge/i.test(explicit)) return 'NeoForge';
  if (/forge/i.test(explicit)) return 'Forge';
  if (/optifine/i.test(explicit)) return 'OptiFine';
  return '';
}

function loaderFromName(id, json) {
  // 整合包名称是用户/作者自定义的展示名（如「Forge 冒险整合包」），不能拿来推断实际加载器
  if (json && String(json.type || '').toLowerCase() === 'modpack') return '';
  const label = `${id || ''} ${(json && json.id) || ''}`.toLowerCase();
  if (/quilt/i.test(label)) return 'Quilt';
  if (/fabric/i.test(label)) return 'Fabric';
  if (/neoforge/i.test(label)) return 'NeoForge';
  if (/forge/i.test(label)) return 'Forge';
  if (/optifine|opti/i.test(label)) return 'OptiFine';
  return '';
}

function detectLoader(json, id) {
  // 优先读取版本 JSON 的类型与主类，其次再看目录名/JSON id；
  // 这样自定义命名的 Fabric/Quilt/NeoForge 版本也能被正确识别。
  return loaderFromExplicit(json) || loaderFromName(id, json);
}

/**
 * 沿 inheritsFrom 链解析实际加载器：
 * 1. 先在所有层级里找显式 type / mainClass（比名称可靠，且能穿过自定义名称的父版本与整合包）；
 * 2. 再按目录名/JSON id 关键词回退（跳过 modpack 展示名，避免整合包名字造成误判）；
 * 3. 父版本 JSON 缺失时保留对 inheritsFrom 字符串的最后回退。
 */
function resolveLoaderDetail(json, id, gameDir) {
  const nodes = [];
  const seen = new Set();
  if (id) seen.add(id);
  let curJson = json;
  let curId = id;
  for (let depth = 0; depth < 9 && curJson; depth++) {
    nodes.push({ json: curJson, id: curId });
    const parent = curJson.inheritsFrom;
    if (!parent || typeof parent !== 'string' || !parent.trim() || seen.has(parent)) break;
    seen.add(parent);
    try {
      curJson = readVersionJson(parent, gameDir);
      curId = parent;
    } catch {
      break;
    }
  }
  for (const n of nodes) {
    const hit = loaderFromExplicit(n.json);
    if (hit) return { loader: hit, source: 'explicit', nodeId: n.id, json: n.json, nodes };
  }
  for (const n of nodes) {
    const hit = loaderFromName(n.id, n.json);
    if (hit) return { loader: hit, source: 'name', nodeId: n.id, json: n.json, nodes };
  }
  if (json && typeof json.inheritsFrom === 'string') {
    const hit = loaderFromName(json.inheritsFrom, null);
    if (hit) return { loader: hit, source: 'inheritsFrom', nodeId: json.inheritsFrom, json: null, nodes };
  }
  return { loader: '', source: '', nodeId: '', json: null, nodes };
}

function resolveLoader(json, id, gameDir) {
  return resolveLoaderDetail(json, id, gameDir).loader;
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
  let json;
  try {
    json = JSON.parse(fs.readFileSync(p, 'utf8'));
  } catch (e) {
    throw new Error(`版本 JSON 解析失败（${id}.json）：${(e && e.message) || e}`);
  }
  if (!isVersionJsonObject(json)) throw new Error(`版本 JSON 格式不正确（${id}.json 根节点必须是对象）`);
  return json;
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

/** 校验用户输入的版本名（重命名 / 复制）：返回可读错误文本，合法时返回空字符串 */
function validateVersionName(input) {
  const raw = String(input == null ? '' : input).trim();
  if (!raw) return '请输入版本名称';
  if (raw.length > 80) return '版本名称太长（最多 80 个字符）';
  if (/[\\/:*?"<>|\x00-\x1f]/.test(raw)) return '版本名称不能包含 \\ / : * ? " < > | 或控制字符';
  if (raw === '.' || raw === '..' || /^\.+$/.test(raw)) return '版本名称不能是 . 或 ..';
  if (sanitizeVersionName(raw, '') !== raw) {
    if (/^(con|prn|aux|nul|com[1-9]|lpt[1-9])(\..*)?$/i.test(raw)) return '版本名称不能使用 Windows 保留名称（如 CON、NUL）';
    if (/^\./.test(raw) || /[. ]$/.test(raw)) return '版本名称不能以点或空格开头/结尾';
    return '版本名称格式不规范（请避免连续空格等特殊写法）';
  }
  return '';
}

/** 找出直接继承自 parentId 的版本（重命名时需要同步更新，删除时需要阻止） */
async function findDependentVersions(gameDir, parentId) {
  if (!parentId) return [];
  let names = [];
  try {
    names = await fsp.readdir(versionsDir(gameDir));
  } catch {
    return [];
  }
  const out = [];
  for (const name of names) {
    if (!name || name === parentId) continue;
    try {
      const jp = path.join(versionDir(gameDir, name), `${name}.json`);
      const json = JSON.parse(await fsp.readFile(jp, 'utf8'));
      if (isVersionJsonObject(json) && json.inheritsFrom === parentId) out.push(name);
    } catch {}
  }
  return out.sort((a, b) => a.localeCompare(b, 'zh-CN'));
}

/**
 * 重命名版本目录并同步更新所有直接继承它的版本 JSON / 安装元数据；
 * 任一步失败自动回滚（目录名、json/jar 文件名、已改写的引用内容）。
 */
async function renameVersionOnDisk(gameDir, id, newName, opts = {}) {
  const name = String(newName == null ? '' : newName).trim();
  const invalid = validateVersionName(name);
  if (invalid) throw new Error(invalid);
  if (name === id) throw new Error('新名称和原版本相同');
  const src = versionDir(gameDir, id);
  const dst = versionDir(gameDir, name);
  const errMsg = (e) => String((e && e.message) || e || '未知错误');
  let srcEntry = null;
  try {
    srcEntry = await fsp.lstat(src);
  } catch (e) {
    if (!e || e.code !== 'ENOENT') throw new Error('无法访问版本目录：' + errMsg(e));
  }
  if (!srcEntry) throw new Error('版本不存在');
  let srcStat = null;
  try {
    srcStat = await fsp.stat(src);
  } catch (e) {
    if (srcEntry.isSymbolicLink()) throw new Error('版本目录是失效的软链接，无法重命名');
    throw new Error('无法访问版本目录：' + errMsg(e));
  }
  if (!srcStat.isDirectory()) throw new Error('版本目录不是文件夹，无法重命名');

  // 目标位置用 lstat：普通目录、文件以及失效/有效软链接都算已存在，避免把同名链接覆盖或误报底层错误
  let dstEntry = null;
  try {
    dstEntry = await fsp.lstat(dst);
  } catch (e) {
    if (!e || e.code !== 'ENOENT') throw new Error('无法检查目标版本目录：' + errMsg(e));
  }
  if (dstEntry) throw new Error('同名版本已存在');

  const oldJsonFile = path.join(src, `${id}.json`);
  let oldJsonEntry = null;
  try {
    oldJsonEntry = await fsp.lstat(oldJsonFile);
  } catch (e) {
    if (!e || e.code !== 'ENOENT') throw new Error('无法读取版本 JSON：' + errMsg(e));
  }
  if (!oldJsonEntry) throw new Error('版本缺少版本 JSON，无法重命名');
  if (!oldJsonEntry.isFile()) throw new Error('版本 JSON 不是普通文件，无法重命名');
  let oldJsonRaw = '';
  try {
    oldJsonRaw = await fsp.readFile(oldJsonFile, 'utf8');
  } catch (e) {
    throw new Error('无法读取版本 JSON：' + errMsg(e));
  }
  let oldJson = null;
  try {
    oldJson = JSON.parse(oldJsonRaw);
  } catch (e) {
    throw new Error(`版本 JSON 解析失败，无法重命名：${errMsg(e)}`);
  }
  if (!oldJson || typeof oldJson !== 'object' || Array.isArray(oldJson)) throw new Error('版本 JSON 格式不正确，无法重命名');

  const dependents = await findDependentVersions(gameDir, id);
  const depSnapshots = [];
  for (const depId of dependents) {
    const dir = versionDir(gameDir, depId);
    const mainFile = path.join(dir, `${depId}.json`);
    const mainRaw = await fsp.readFile(mainFile, 'utf8');
    const installFile = path.join(dir, '.pcl2_install.json');
    let installRaw = null;
    try { installRaw = await fsp.readFile(installFile, 'utf8'); } catch {}
    depSnapshots.push({ depId, mainFile, mainRaw, installFile, installRaw });
  }

  const rollbacks = [];
  try {
    await fsp.rename(src, dst);
    rollbacks.push(async () => { try { await fsp.rename(dst, src); } catch {} });

    for (const ext of ['json', 'jar']) {
      const from = path.join(dst, `${id}.${ext}`);
      const to = path.join(dst, `${name}.${ext}`);
      if (fs.existsSync(from)) {
        await fsp.rename(from, to);
        rollbacks.push(async () => { try { await fsp.rename(to, from); } catch {} });
      }
    }
    const newJsonFile = path.join(dst, `${name}.json`);
    const nextJson = { ...oldJson, id: name };
    await fsp.writeFile(newJsonFile, JSON.stringify(nextJson, null, 4) + '\n', 'utf8');
    rollbacks.push(async () => { try { await fsp.writeFile(newJsonFile, oldJsonRaw, 'utf8'); } catch {} });
    for (const snap of depSnapshots) {
      const j = JSON.parse(snap.mainRaw);
      j.inheritsFrom = name;
      await fsp.writeFile(snap.mainFile, JSON.stringify(j, null, 4) + '\n', 'utf8');
      rollbacks.push(async () => { try { await fsp.writeFile(snap.mainFile, snap.mainRaw, 'utf8'); } catch {} });
      if (snap.installRaw != null) {
        try {
          const meta = JSON.parse(snap.installRaw);
          if (meta && meta.parentId === id) {
            meta.parentId = name;
            await fsp.writeFile(snap.installFile, JSON.stringify(meta, null, 2) + '\n', 'utf8');
            rollbacks.push(async () => { try { await fsp.writeFile(snap.installFile, snap.installRaw, 'utf8'); } catch {} });
          }
        } catch {}
      }
    }
    // 调用方可在磁盘操作全部完成后提交关联状态（如主进程保存配置）；
    // 提交失败时和磁盘中途失败一样回滚目录、文件名与继承引用，避免磁盘已改名而配置仍指向旧名称。
    if (typeof opts.beforeCommit === 'function') {
      await opts.beforeCommit({ id: name, oldId: id, updatedDependents: dependents });
    }
  } catch (err) {
    for (let i = rollbacks.length - 1; i >= 0; i--) await rollbacks[i]();
    throw err;
  }
  return { id: name, oldId: id, updatedDependents: dependents };
}

/** 版本删除临时目录：与 main.js 中 versions:delete 的命名格式保持一致 */
const STALE_DELETE_DIR_RE = /^\.spl-deleting-(\d+)-(\d+)-([a-z0-9]{1,12})$/;
const STALE_DELETE_MIN_TS = 1577836800000; // 2020-01-01，用于排除明显不是本启动器生成的目录名

function isPidAlive(pid) {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (e) {
    return !!(e && e.code === 'EPERM'); // 无权限发信号说明进程仍存在
  }
}

/**
 * 清理版本删除流程留下的隐藏临时目录（.spl-deleting-<pid>-<timestamp>-<random>）。
 * 仅在确认是 SPL 生成格式、真实目录（非软链接）、内部含版本 JSON，且对应进程已退出/不在当前删除集合时删除，
 * 避免误删用户目录或正在进行的删除事务。失败项返回给调用方记录日志，不抛出中断版本列表。
 */
async function cleanupStaleDeleteDirs(gameDir, opts = {}) {
  const result = { removed: [], failed: [] };
  if (!gameDir || typeof gameDir !== 'string') return result;
  const dir = versionsDir(gameDir);
  let entries;
  try {
    entries = await fsp.readdir(dir, { withFileTypes: true });
  } catch {
    return result;
  }
  const active = opts.active instanceof Set ? opts.active : null;
  const now = Date.now();
  for (const ent of entries) {
    const m = STALE_DELETE_DIR_RE.exec(ent.name);
    if (!m) continue;
    const pid = Number(m[1]);
    const ts = Number(m[2]);
    if (!Number.isSafeInteger(pid) || !Number.isFinite(ts) || ts < STALE_DELETE_MIN_TS || ts > now + 86400000) continue;
    if (active && active.has(ent.name)) continue;
    // 当前进程里不在 active 集合的临时目录属于此前残留（当前新删除会在 rename 前加入 active）；
    // 其它进程仍在运行则跳过，避免误删另一个启动器实例正在进行的删除。
    if (pid !== process.pid && isPidAlive(pid)) continue;
    const target = path.join(dir, ent.name);
    let st;
    try {
      st = await fsp.lstat(target);
    } catch {
      continue;
    }
    if (st.isSymbolicLink() || !st.isDirectory()) continue;
    let names;
    try {
      names = await fsp.readdir(target, { withFileTypes: true });
    } catch (e) {
      result.failed.push({ name: ent.name, error: String((e && e.message) || e) });
      continue;
    }
    // 回滚失败待人工恢复的目录带 .spl-keep 标记，任何情况下都不自动删除
    if (names.some((n) => n.isFile() && n.name === '.spl-keep')) continue;
    // 要求含有至少一个版本 JSON（忽略常见系统文件），降低误删碰巧同名前缀目录的风险
    const hasVersionJson = names.some((n) => n.isFile() && /\.json$/i.test(n.name) && !/^(desktop\.ini|thumbs\.db\.json)$/i.test(n.name));
    if (!hasVersionJson) continue;
    try {
      await fsp.rm(target, { recursive: true, force: true });
      result.removed.push(ent.name);
    } catch (e) {
      result.failed.push({ name: ent.name, error: String((e && e.message) || e) });
    }
  }
  return result;
}

/** 版本根目录（版本隔离时会话目录，非隔离时游戏根目录） */
function versionGameDir(gameDir, id, isolated) {
  return isolated ? versionDir(gameDir, id) : gameDir;
}

module.exports = {
  versionsDir,
  versionDir,
  cleanupStaleDeleteDirs,
  sanitizeVersionName,
  validateVersionName,
  findDependentVersions,
  renameVersionOnDisk,
  listLocalVersions,
  listLocalVersionsAsync,
  readVersionJson,
  mergeVersionJson,
  versionGameDir,
  detectLoader,
  resolveLoader,
  resolveLoaderDetail,
  baseVersionId,
};

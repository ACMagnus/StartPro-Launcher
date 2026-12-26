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

function readInstallMeta(dir) {
  try {
    const meta = JSON.parse(fs.readFileSync(path.join(dir, '.pcl2_install.json'), 'utf8'));
    return meta && typeof meta === 'object' && !Array.isArray(meta) ? meta : null;
  } catch {
    return null;
  }
}

/**
 * 记录版本实际对应的 Minecraft 原版版本号：重命名/复制原版后文件夹名不再是 1.21.4，
 * 若不保存到安装元数据，后续安装加载器、搜索 Mod/整合包都会拿自定义名称去查询而失败。
 * 只接受普通版本名，非法值直接忽略，避免外部文件写入路径字符或空串。
 */
function installMetaGameVersion(dir, id) {
  const meta = readInstallMeta(dir);
  const gv = meta && typeof meta.gameVersion === 'string' ? meta.gameVersion.trim() : '';
  if (!gv || gv === id || validateVersionName(gv)) return '';
  return gv;
}

/** 沿 inheritsFrom 追到真正的 Minecraft 原版版本（整合包 / 加载器 / 自定义名称都能正确归位） */
function baseVersionId(id, gameDir, depth = 0) {
  if (!id || depth > 8) return id;
  let json;
  try {
    json = readVersionJson(id, gameDir);
  } catch {
    return id;
  }
  if (json.inheritsFrom) return baseVersionId(json.inheritsFrom, gameDir, depth + 1);
  return installMetaGameVersion(versionDir(gameDir, id), id) || id;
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

  const originalBase = baseVersionId(id, gameDir);
  let ownMetaRaw = null;
  try { ownMetaRaw = await fsp.readFile(path.join(src, '.pcl2_install.json'), 'utf8'); } catch {}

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
    const ownMetaFile = path.join(dst, '.pcl2_install.json');
    let nextOwnMetaRaw = null;
    if (ownMetaRaw === null) {
      nextOwnMetaRaw = JSON.stringify({ gameVersion: originalBase }, null, 2) + '\n';
    } else {
      try {
        const ownMeta = JSON.parse(ownMetaRaw);
        if (ownMeta && typeof ownMeta === 'object' && !Array.isArray(ownMeta)) {
          nextOwnMetaRaw = JSON.stringify({ ...ownMeta, gameVersion: originalBase }, null, 2) + '\n';
        }
      } catch {}
    }
    if (nextOwnMetaRaw !== null) {
      rollbacks.push(async () => {
        if (ownMetaRaw === null) {
          try { await fsp.unlink(ownMetaFile); } catch {}
        } else {
          try { await fsp.writeFile(ownMetaFile, ownMetaRaw, 'utf8'); } catch {}
        }
      });
      await fsp.writeFile(ownMetaFile, nextOwnMetaRaw, 'utf8');
    }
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

/** 内部版本事务临时目录（删除/复制暂存/回滚保留）的严格命名格式；手工创建的普通点前缀版本不应被误当成内部目录 */
const INTERNAL_VERSION_TEMP_RE = /^\.spl-(?:deleting|copying|recover)-\d+-\d+-[a-z0-9]{1,12}$/;

function isInternalVersionTempName(name) {
  return typeof name === 'string' && INTERNAL_VERSION_TEMP_RE.test(name);
}

/** 版本复制暂存目录：在隐藏目录里完成全部复制与改写后再原子改名为目标版本，避免中断留下半成品目标目录 */
const STALE_COPY_DIR_RE = /^\.spl-copying-(\d+)-(\d+)-([a-z0-9]{1,12})$/;
const COPY_STAGING_MARKER = '.spl-copying';
const activeCopyDirs = new Set();

async function copyVersionOnDisk(gameDir, id, newName, opts = {}) {
  const name = String(newName == null ? '' : newName).trim();
  const invalid = validateVersionName(name);
  if (invalid) throw new Error(invalid);
  if (name === id) throw new Error('新版本名称不能和原版本相同');
  const errMsg = (e) => String((e && e.message) || e || '未知错误');
  const src = versionDir(gameDir, id);
  const dst = versionDir(gameDir, name);
  const srcStat = await fsp.stat(src).catch(() => null);
  if (!srcStat) throw new Error('版本不存在');
  if (!srcStat.isDirectory()) throw new Error('版本目录不是文件夹，无法复制');
  const srcJson = path.join(src, `${id}.json`);
  const srcJsonEntry = await fsp.lstat(srcJson).catch(() => null);
  if (!srcJsonEntry) throw new Error('版本缺少版本 JSON，无法复制');
  if (!srcJsonEntry.isFile()) throw new Error('版本 JSON 不是普通文件，无法复制');
  const dstEntry = await fsp.lstat(dst).catch(() => null);
  if (dstEntry) throw new Error('同名版本已存在');
  const originalBase = baseVersionId(id, gameDir);
  // 版本目录本身可能是软链接：必须复制真实目录内容，否则会复制出指向原版本的链接并改坏原版本
  const srcReal = await fsp.realpath(src);
  const root = versionsDir(gameDir);
  let stagingName = '';
  let staging = '';
  for (let attempt = 0; attempt < 5; attempt++) {
    const cand = `.spl-copying-${process.pid}-${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
    const dir = path.join(root, cand);
    try {
      await fsp.mkdir(dir);
      stagingName = cand;
      staging = dir;
      break;
    } catch (err) {
      if (err && err.code === 'EEXIST') continue;
      throw new Error('无法创建版本临时目录：' + errMsg(err));
    }
  }
  if (!staging) throw new Error('无法创建版本临时目录');
  activeCopyDirs.add(stagingName);
  let committed = false;
  try {
    // 标记本次复制生成的暂存目录：强杀/断电后下一进程凭标记与严格命名格式安全回收，不误删普通目录
    await fsp.writeFile(path.join(staging, COPY_STAGING_MARKER), `spl-copy-v1\npid=${process.pid}\n`, 'utf8');
    // 目标目录在预检后并发出现时绝不覆盖它；全部内容先写进本次独占创建的隐藏暂存目录
    await fsp.cp(srcReal, staging, { recursive: true, force: false });
    // 在暂存目录内先完成 json/jar 改名与 id 改写，目标版本目录在提交前始终不存在
    for (const ext of ['json', 'jar']) {
      const from = path.join(staging, `${id}.${ext}`);
      const to = path.join(staging, `${name}.${ext}`);
      if (fs.existsSync(from)) await fsp.rename(from, to);
    }
    const jsonPath = path.join(staging, `${name}.json`);
    let j;
    try {
      j = JSON.parse(await fsp.readFile(jsonPath, 'utf8'));
    } catch (err) {
      throw new Error(`版本 JSON 解析失败，无法复制：${errMsg(err)}`);
    }
    if (!j || typeof j !== 'object' || Array.isArray(j)) throw new Error('版本 JSON 格式不正确，无法复制');
    j.id = name;
    await fsp.writeFile(jsonPath, JSON.stringify(j, null, 4) + '\n', 'utf8');
    // 原版/自定义名称版本被复制后，同样保存其真实 Minecraft 版本，避免副本丢失版本归属
    const stagedMetaPath = path.join(staging, '.pcl2_install.json');
    let stagedMetaRaw = null;
    try { stagedMetaRaw = await fsp.readFile(stagedMetaPath, 'utf8'); } catch {}
    if (stagedMetaRaw === null) {
      await fsp.writeFile(stagedMetaPath, JSON.stringify({ gameVersion: originalBase }, null, 2) + '\n', 'utf8');
    } else {
      try {
        const stagedMeta = JSON.parse(stagedMetaRaw);
        if (stagedMeta && typeof stagedMeta === 'object' && !Array.isArray(stagedMeta)) {
          await fsp.writeFile(stagedMetaPath, JSON.stringify({ ...stagedMeta, gameVersion: originalBase }, null, 2) + '\n', 'utf8');
        }
      } catch {}
    }
    // 提交前再次检查目标，挡住预检之后并发出现的同名版本或失效软链接
    const dstNow = await fsp.lstat(dst).catch(() => null);
    if (dstNow) throw new Error('同名版本已存在');
    try {
      await fsp.rename(staging, dst);
    } catch (err) {
      const exists = await fsp.lstat(dst).catch(() => null);
      if (exists) throw new Error('同名版本已存在');
      throw new Error('无法创建版本目录：' + errMsg(err));
    }
    committed = true;
    await fsp.unlink(path.join(dst, COPY_STAGING_MARKER)).catch(() => {});
    // 调用方在副本目录完整落盘后提交关联配置；提交失败会删除副本，磁盘与配置保持一致
    if (typeof opts.beforeCommit === 'function') {
      await opts.beforeCommit({ id: name, oldId: id });
    }
    return { ok: true, id: name };
  } catch (err) {
    const target = committed ? dst : staging;
    try {
      const st = await fsp.lstat(target);
      if (!st.isSymbolicLink() && st.isDirectory()) await fsp.rm(target, { recursive: true, force: true });
    } catch {}
    throw err;
  } finally {
    activeCopyDirs.delete(stagingName);
  }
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
 * 清理版本删除/复制流程留下的隐藏临时目录（.spl-deleting-* 与 .spl-copying-*）。
 * 仅在确认是 SPL 生成格式、真实目录（非软链接）、对应进程已退出/不在当前活动集合时删除；
 * 删除目录内部需有版本 JSON，复制暂存目录内部需有本次复制写入的 .spl-copying 标记，
 * 避免误删用户目录或正在进行的版本事务。失败项返回给调用方记录日志，不抛出中断版本列表。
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
    const deleteMatch = STALE_DELETE_DIR_RE.exec(ent.name);
    const copyMatch = deleteMatch ? null : STALE_COPY_DIR_RE.exec(ent.name);
    const m = deleteMatch || copyMatch;
    if (!m) continue;
    const pid = Number(m[1]);
    const ts = Number(m[2]);
    if (!Number.isSafeInteger(pid) || !Number.isFinite(ts) || ts < STALE_DELETE_MIN_TS || ts > now + 86400000) continue;
    if (active && active.has(ent.name)) continue;
    if (copyMatch && activeCopyDirs.has(ent.name)) continue;
    // 当前进程里不在 active 集合的临时目录属于此前残留（当前新删除/复制会在开始时加入 active）；
    // 其它进程仍在运行则跳过，避免误删另一个启动器实例正在进行的版本事务。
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
    if (copyMatch) {
      // 复制暂存目录必须带有启动时写入的标记；刚 mkdir 就被强杀的极小空目录也允许回收
      const hasMarker = names.some((n) => n.isFile() && n.name === COPY_STAGING_MARKER);
      if (!hasMarker && names.length > 0) continue;
    } else {
      // 要求含有至少一个版本 JSON（忽略常见系统文件），降低误删碰巧同名前缀目录的风险
      const hasVersionJson = names.some((n) => n.isFile() && /\.json$/i.test(n.name) && !/^(desktop\.ini|thumbs\.db\.json)$/i.test(n.name));
      if (!hasVersionJson) continue;
    }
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
  isInternalVersionTempName,
  sanitizeVersionName,
  validateVersionName,
  findDependentVersions,
  renameVersionOnDisk,
  copyVersionOnDisk,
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

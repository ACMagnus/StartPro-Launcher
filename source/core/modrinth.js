'use strict';
/**
 * Modrinth 开放 API：搜索 Mod / 整合包，下载文件，安装 .mrpack 整合包
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { fetchJson, downloadFile, pool } = require('./net');
const { installVersion } = require('./install');
const { installQuilt } = require('./quilt');
const { versionDir, listLocalVersions, versionGameDir, sanitizeVersionName } = require('./version');
const { installFabric } = require('./fabric');
const { installForge, installNeoForge } = require('./forge');
const { safeJoin, packTarget, resolvePackJava, snapshotVersionIds, cleanupNewVersionDirs } = require('./packutil');

const API = 'https://api.modrinth.com/v2';
const UA = 'StartPro/1.5.102';

async function api(pathname) {
  const res = await fetch(`${API}${pathname}`, {
    headers: { 'User-Agent': UA },
    signal: AbortSignal.timeout(20000),
  });
  if (!res.ok) throw new Error(`Modrinth HTTP ${res.status}`);
  return res.json();
}

/**
 * 合并 overrides 与 client-overrides：与压缩包内的条目顺序无关，客户端专用覆盖始终优先。
 * 返回路径到条目的映射列表，由调用方在写入前统一做越界/元数据保护校验。
 */
function selectOverrides(entries) {
  const merged = new Map();
  for (const prefix of ['overrides/', 'client-overrides/']) {
    for (const e of entries || []) {
      if (!e || e.isDirectory) continue;
      const name = String(e.entryName || '').replace(/\\/g, '/');
      if (!name.startsWith(prefix)) continue;
      const rel = path.posix.normalize(name.slice(prefix.length));
      if (!rel || rel === '.') continue;
      merged.set(rel, e);
    }
  }
  return Array.from(merged, ([rel, entry]) => ({ rel, entry }));
}

/** 按当前游戏版本/加载器选出整合包文件；有筛选条件时绝不悄悄退回不兼容版本 */
function pickPackVersion(versions, { gameVersion = '', loader = '' } = {}) {
  const list = Array.isArray(versions) ? versions : [];
  const filtered = gameVersion || loader ? list.filter((v) => versionFits(v, gameVersion, loader)) : list;
  if (!filtered.length) {
    const target = [gameVersion, loader].filter(Boolean).join(' / ') || '当前游戏版本';
    throw new Error(`没有找到兼容 ${target} 的 Modrinth 整合包文件`);
  }
  return preferredVersion(filtered);
}

function newestFirst(list) {
  return list.slice().sort((a, b) => {
    const ta = Date.parse(a.date_published || a.date_modified || 0) || 0;
    const tb = Date.parse(b.date_published || b.date_modified || 0) || 0;
    return tb - ta;
  });
}

/**
 * 搜索项目
 * @param {object} opts { query, type: 'mod'|'modpack'|'resourcepack'|'shader', gameVersion, loader, limit, offset, sort }
 */
async function search({ query = '', type = 'mod', gameVersion = '', loader = '', limit = 12, offset = 0, sort = 'relevance' } = {}) {
  const facets = [[`project_type:${type}`]];
  if (gameVersion) facets.push([`versions:${gameVersion}`]);
  if (loader) facets.push([`categories:${loader}`]);
  const params = new URLSearchParams({
    query,
    limit: String(limit),
    offset: String(offset),
    index: sort,
    facets: JSON.stringify(facets),
  });
  const data = await api(`/search?${params}`);
  return {
    total: data.total_hits,
    hits: (data.hits || []).map((h) => ({
      id: h.project_id,
      slug: h.slug,
      title: h.title,
      description: h.description,
      author: h.author,
      downloads: h.downloads,
      follows: h.follows,
      icon: h.icon_url,
      categories: h.categories,
      versions: h.versions,
      type: h.project_type,
      updated: h.date_modified,
    })),
  };
}

async function getProject(idOrSlug) {
  return api(`/project/${idOrSlug}`);
}

/**
 * 取项目的文件版本
 */
function versionFits(v, gameVersion = '', loader = '') {
  if (!v) return false;
  if (gameVersion && !(v.game_versions || []).includes(gameVersion)) return false;
  if (loader && !(v.loaders || []).map((l) => String(l).toLowerCase()).includes(String(loader).toLowerCase())) return false;
  return true;
}

async function getVersions(idOrSlug, { gameVersion = '', loader = '' } = {}) {
  const list = await api(`/project/${idOrSlug}/version`);
  return newestFirst((list || []).filter((v) => versionFits(v, gameVersion, loader)));
}

function pickPrimaryFile(version) {
  if (!version || !version.files) return null;
  return version.files.find((f) => f.primary) || version.files[0];
}

/** 优先正式版，避免默认选中 beta/alpha */
function preferredVersion(list) {
  return list.find((v) => v.version_type === 'release') || list[0];
}

async function localFileMatches(dest, file) {
  try {
    const st = await fsp.stat(dest);
    if (!st.isFile()) return false;
    const size = Number(file.size) || 0;
    if (size && st.size !== size) return false;
    const sha1 = file.hashes && file.hashes.sha1;
    if (sha1) {
      const digest = await new Promise((resolve, reject) => {
        const hash = crypto.createHash('sha1');
        const rs = fs.createReadStream(dest);
        rs.on('error', reject);
        rs.on('data', (chunk) => hash.update(chunk));
        rs.on('end', () => resolve(hash.digest('hex')));
      });
      return digest === String(sha1).toLowerCase();
    }
    return !!size;
  } catch {
    return false;
  }
}

/** 全部文件下载并校验完成后再统一落位；任一步失败时恢复原有同名文件，不留下残缺安装 */
async function commitStaged(pairs) {
  const committed = [];
  try {
    for (const pair of pairs) {
      await fsp.mkdir(path.dirname(pair.dest), { recursive: true });
      let backup = null;
      if (fs.existsSync(pair.dest)) {
        backup = path.join(path.dirname(pair.dest), `.spl-backup-${process.pid}-${Date.now()}-${committed.length}`);
        await fsp.rename(pair.dest, backup);
      }
      try {
        await fsp.rename(pair.tmp, pair.dest);
      } catch (e) {
        if (backup) await fsp.rename(backup, pair.dest).catch(() => {});
        throw e;
      }
      committed.push({ dest: pair.dest, backup });
    }
    for (const c of committed) {
      if (c.backup) await fsp.rm(c.backup, { force: true }).catch(() => {});
    }
  } catch (e) {
    for (const c of committed.slice().reverse()) {
      try { await fsp.rm(c.dest, { force: true }); } catch {}
      if (c.backup) {
        try { await fsp.rename(c.backup, c.dest); } catch {}
      }
    }
    throw e;
  }
}

/** 递归安装 Mod 的必需前置（Modrinth dependencies.required） */
async function installRequiredDependencies(version, ctx) {
  if (!version || ctx.depth >= 4) return [];
  const required = (version.dependencies || []).filter((d) => d.dependency_type === 'required');
  const installed = [];
  for (const dep of required) {
    const key = dep.version_id || dep.project_id;
    if (!key || ctx.visited.has(key)) continue;
    ctx.visited.add(key);
    try {
      let depVersion = null;
      if (dep.version_id) {
        depVersion = await api(`/version/${dep.version_id}`);
        // 显式前置版本也必须匹配当前游戏版本/加载器，否则尝试同项目的兼容版本
        if (!versionFits(depVersion, ctx.gameVersion, ctx.loader)) depVersion = null;
      }
      if (!depVersion && dep.project_id) {
        const compatible = await getVersions(dep.project_id, { gameVersion: ctx.gameVersion, loader: ctx.loader });
        depVersion = preferredVersion(compatible);
      }
      if (!depVersion) {
        const label = dep.project_id || dep.version_id || '未知项目';
        throw new Error(`前置 ${label} 没有兼容 ${ctx.gameVersion || '当前版本'}${ctx.loader ? ' / ' + ctx.loader : ''} 的版本`);
      }
      const file = pickPrimaryFile(depVersion);
      if (!file) continue;
      const dest = safeJoin(ctx.dir, file.filename || 'dependency.jar');
      // 同主文件一致：按大小/SHA-1 校验复用，已存在但损坏的前置会被重新下载修复。
      if (!(await localFileMatches(dest, file))) {
        ctx.onProgress({
          phase: 'dependency',
          title: '安装 Mod 前置',
          detail: `${depVersion.name || depVersion.version_number || '前置'} · ${file.filename}`,
          current: 0,
          total: 1,
        });
        const download = typeof ctx.download === 'function' ? ctx.download : downloadFile;
        await download(file.url, dest, {
          sha1: (file.hashes && file.hashes.sha1) || null,
          size: file.size,
          onProgress: (current, total) => ctx.onProgress({
            phase: 'dependency',
            title: '安装 Mod 前置',
            detail: `${depVersion.name || depVersion.version_number || '前置'} · ${file.filename}`,
            current: Number(current) || 0,
            total: Number(total) || file.size || 0,
            unit: 'bytes',
          }),
        });
      }
      installed.push({
        project_id: dep.project_id || depVersion.project_id || '',
        version_id: depVersion.id,
        name: depVersion.name || depVersion.version_number || file.filename,
        file: file.filename,
      });
      installed.push(...(await installRequiredDependencies(depVersion, { ...ctx, depth: ctx.depth + 1 })));
    } catch (e) {
      throw new Error(`安装前置失败：${e.message || e}`);
    }
  }
  return installed;
}

/**
 * 安装单个项目（Mod / 数据包 / 资源包 / 光影）
 */
async function installProject(opts) {
  const { idOrSlug, gameDir, versionId, gameVersion, loader, kind = 'mod', isolation = true, onProgress = () => {}, visited = new Set() } = opts;
  if (kind === 'modpack') throw new Error('整合包请使用 installPackProject');
  // 资源包/光影/数据包的 loaders 不是 Fabric/Forge 这类 Mod 加载器，传入了也不能用它过滤
  const filterLoader = kind === 'mod' ? loader : '';
  let versions = await getVersions(idOrSlug, { gameVersion, loader: filterLoader });
  // 指定了游戏版本或加载器时，不能悄悄装一个不兼容的文件
  if (!versions.length && (gameVersion || filterLoader)) {
    throw new Error(`没有找到兼容 ${gameVersion || '当前版本'}${filterLoader ? ' / ' + filterLoader : ''} 的文件`);
  }
  if (!versions.length) versions = await getVersions(idOrSlug, {});
  if (!versions.length) throw new Error('该项目没有可用文件');
  const chosen = preferredVersion(versions);
  const file = pickPrimaryFile(chosen);
  if (!file) throw new Error('找不到下载文件');

  // 资源包 / 光影 / 数据包同样跟随版本隔离目录，否则开启隔离后游戏读不到
  const runDir = versionId ? versionGameDir(gameDir, versionId, isolation) : gameDir;
  let dir;
  if (kind === 'resourcepack') dir = path.join(runDir, 'resourcepacks');
  else if (kind === 'shader') dir = path.join(runDir, 'shaderpacks');
  else if (kind === 'datapack') dir = path.join(runDir, 'datapacks');
  else dir = path.join(runDir, 'mods');

  onProgress({ phase: 'download', title: '下载文件', detail: file.filename, current: 0, total: 1 });
  const dest = safeJoin(dir, file.filename || 'download.bin');
  await fsp.mkdir(dir, { recursive: true });
  const stageDir = await fsp.mkdtemp(path.join(dir, '.spl-install-'));
  const pending = [];
  let seq = 0;
  const stageFile = async (url, target, dlOpts) => {
    const tmp = path.join(stageDir, `file-${seq++}`);
    await downloadFile(url, tmp, dlOpts);
    pending.push({ tmp, dest: target });
  };
  try {
    // 主文件已存在且内容校验一致时直接复用，避免重复下载；前置关系仍会重新校验
    if (!(await localFileMatches(dest, file))) {
      await stageFile(file.url, dest, {
        sha1: (file.hashes && file.hashes.sha1) || null,
        size: file.size,
        onProgress: (current, total) => onProgress({
          phase: 'download',
          title: '下载文件',
          detail: file.filename,
          current: Number(current) || 0,
          total: Number(total) || file.size || 0,
          unit: 'bytes',
        }),
      });
    }
    onProgress({ phase: 'download', title: '下载完成', detail: file.filename, current: 1, total: 1 });
    let dependencies = [];
    if (kind === 'mod') {
      visited.add(chosen.id);
      if (chosen.project_id) visited.add(chosen.project_id);
      dependencies = await installRequiredDependencies(chosen, {
        dir,
        gameVersion,
        loader,
        onProgress,
        visited,
        depth: 0,
        download: stageFile,
      });
    }
    await commitStaged(pending);
    return { file: dest, version: chosen.version_number, dependencies };
  } finally {
    await fsp.rm(stageDir, { recursive: true, force: true }).catch(() => {});
  }
}

/** 读取 zip 内文件（优先 adm-zip，退回系统 unzip） */
function readZipEntries(zipPath) {
  const AdmZip = tryRequire('adm-zip');
  if (AdmZip) {
    const zip = new AdmZip(zipPath);
    return zip.getEntries().filter((e) => !e.isDirectory).map((e) => ({ name: e.entryName, data: e.getData() }));
  }
  throw new Error('安装整合包需要 adm-zip 依赖，请先执行 npm install');
}

function tryRequire(n) {
  try {
    return require(n);
  } catch {
    return null;
  }
}

/**
 * 安装 Modrinth 整合包 (.mrpack)
 */
async function installModpack(opts) {
  const {
    filePath,
    gameDir,
    onProgress = () => {},
    onLog = () => {},
    mirror = 'official',
    javaPath = 'java',
    resolveJava = null,
    manifest,
  } = opts;
  const AdmZip = tryRequire('adm-zip');
  if (!AdmZip) throw new Error('缺少 adm-zip 依赖（npm install）');

  let zip;
  let index;
  try {
    zip = new AdmZip(filePath);
    const idxEntry = zip.getEntry('modrinth.index.json');
    if (!idxEntry) throw new Error('不是有效的 .mrpack 整合包');
    index = JSON.parse(idxEntry.getData().toString('utf8'));
  } catch (e) {
    throw new Error(`读取整合包失败：${e.message || e}`);
  }

  const suggestedName = index.name || path.basename(filePath, path.extname(filePath));
  const name = sanitizeVersionName(suggestedName, 'Modrinth Pack') || 'Modrinth Pack';
  const deps = index.dependencies || {};
  const baseVersion = deps.minecraft;
  if (!baseVersion) throw new Error('整合包没有声明 Minecraft 版本');
  const fabricLoader = deps['fabric-loader'];
  const forgeVersion = deps.forge;
  const neoForgeVersion = deps.neoforge || deps['neo-forge'];
  const quiltLoader = deps['quilt-loader'];

  // 与各加载器自动命名规则保持一致，用于在安装基础版本前完成整合包名称冲突与路径预检
  const expectedParentId = fabricLoader
    ? `${baseVersion}-Fabric ${fabricLoader}`
    : forgeVersion
      ? `${baseVersion}-Forge ${forgeVersion}`
      : neoForgeVersion
        ? `${baseVersion}-NeoForge ${neoForgeVersion}`
        : quiltLoader
          ? `${baseVersion}-Quilt ${quiltLoader}`
          : baseVersion;

  let packVersionId = name;
  if (!packVersionId || packVersionId === '.' || packVersionId === '..') packVersionId = 'Modrinth Pack';
  if (packVersionId === baseVersion || packVersionId === expectedParentId) packVersionId = `${packVersionId} (整合包)`;
  const vdir = versionDir(gameDir, packVersionId);
  if (fs.existsSync(vdir)) throw new Error(`整合包版本已存在：${packVersionId}，请先改名或删除旧版本`);

  // 路径、下载地址与元数据保护全部在安装基础版本/加载器之前完成预检：
  // 非法整合包不会先下载几十 MB 的原版与加载器，再在写入阶段才失败。
  const files = (index.files || []).filter((f) => !(f.env && f.env.client === 'unsupported'));
  const preparedFiles = files.map((f) => {
    if (!f.path) throw new Error('整合包文件缺少路径');
    const url = f.downloads && f.downloads[0];
    if (!url) throw new Error(`整合包文件没有下载地址：${f.path}`);
    return { ...f, url, dest: packTarget(vdir, f.path, packVersionId) };
  });

  // 覆盖文件（配置、默认资源包等）：overrides 为基础层，client-overrides 覆盖同名文件
  const overrides = selectOverrides(zip.getEntries()).map(({ rel, entry }) => ({
    entry,
    dest: packTarget(vdir, rel, packVersionId),
  }));

  const versionsBefore = snapshotVersionIds(gameDir);
  try {
    onProgress({ phase: 'base', title: '准备基础版本', detail: baseVersion, current: 0, total: 1 });
    const installed = listLocalVersions(gameDir).map((v) => v.id);
    if (!installed.includes(baseVersion)) {
      await installVersion(baseVersion, { gameDir, mirror, manifest, onProgress });
    }

    // 先安装加载器，再让整合包版本继承它，否则 Forge/NeoForge 的 Mod 不会被加载
    let parentId = baseVersion;
    let loaderName = '';
    if (fabricLoader) {
      const r = await installFabric({
        gameVersion: baseVersion,
        loaderVersion: fabricLoader,
        gameDir,
        mirror,
        installBase: false,
        onProgress,
      });
      parentId = r.id;
      loaderName = `Fabric ${fabricLoader}`;
    } else if (forgeVersion) {
      const installerJava = await resolvePackJava({ javaPath, resolveJava }, baseVersion);
      const r = await installForge({
        mcVersion: baseVersion,
        forgeVersion,
        gameDir,
        mirror,
        manifest,
        javaPath: installerJava,
        installBase: false,
        onProgress,
        onLog,
      });
      parentId = r.id;
      loaderName = `Forge ${forgeVersion}`;
    } else if (neoForgeVersion) {
      const installerJava = await resolvePackJava({ javaPath, resolveJava }, baseVersion);
      const r = await installNeoForge({
        mcVersion: baseVersion,
        neoVersion: neoForgeVersion,
        gameDir,
        mirror,
        manifest,
        javaPath: installerJava,
        installBase: false,
        onProgress,
        onLog,
      });
      parentId = r.id;
      loaderName = `NeoForge ${neoForgeVersion}`;
    } else if (quiltLoader) {
      const r = await installQuilt({
        gameVersion: baseVersion,
        loaderVersion: quiltLoader,
        gameDir,
        mirror,
        manifest,
        installBase: false,
        onProgress,
      });
      parentId = r.id;
      loaderName = `Quilt ${quiltLoader}`;
    }

    const parentJsonPath = path.join(versionDir(gameDir, parentId), `${parentId}.json`);
    if (!fs.existsSync(parentJsonPath)) throw new Error(`加载器版本信息缺失：${parentId}`);
    // 只写差异字段：完整复制父 JSON 会让 mergeVersionJson 把 arguments / libraries 再拼一遍
    const packJson = {
      id: packVersionId,
      inheritsFrom: parentId,
      type: 'modpack',
    };
    await fsp.mkdir(vdir, { recursive: true });
    await fsp.writeFile(path.join(vdir, `${packVersionId}.json`), JSON.stringify(packJson, null, 4), 'utf8');

    // 复制客户端 jar，供版本列表与离线检查使用；启动时也会沿 inheritsFrom 回溯
    const jarCandidates = [
      path.join(versionDir(gameDir, parentId), `${parentId}.jar`),
      path.join(versionDir(gameDir, baseVersion), `${baseVersion}.jar`),
    ];
    for (const jar of jarCandidates) {
      if (fs.existsSync(jar)) {
        await fsp.copyFile(jar, path.join(vdir, `${packVersionId}.jar`));
        break;
      }
    }

    // 下载 files 列表：已预检目标路径，并发下载仍按 SHA-1 校验
    onProgress({ phase: 'mods', title: '下载整合包内容', detail: `0/${preparedFiles.length}`, current: 0, total: preparedFiles.length });
    await pool(
      preparedFiles,
      12,
      async (f) => {
        await downloadFile(f.url, f.dest, { sha1: (f.hashes && f.hashes.sha1) || null });
      },
      (done, total) =>
        onProgress({ phase: 'mods', title: '下载整合包内容', detail: `${done}/${total}`, current: done, total })
    );

    onProgress({ phase: 'overrides', title: '写入整合包配置', detail: `${overrides.length} 个文件`, current: 0, total: overrides.length });
    for (const e of overrides) {
      await fsp.mkdir(path.dirname(e.dest), { recursive: true });
      await fsp.writeFile(e.dest, e.entry.getData());
    }

    await fsp.writeFile(
      path.join(vdir, '.pcl2_install.json'),
      JSON.stringify(
        { installedAt: new Date().toISOString(), source: 'modrinth-pack', baseVersion, parentId, loader: loaderName },
        null,
        2
      )
    );

    onProgress({ phase: 'finish', title: '整合包安装完成', detail: name, current: 1, total: 1 });
    return { id: packVersionId, name, baseVersion, fabricLoader: fabricLoader || '', forge: forgeVersion || '', neoForge: neoForgeVersion || '', parentId };
  } catch (e) {
    // 删除未完成的整合包版本，并清理本轮新建的基础版本/加载器目录；预先存在的版本与共享缓存不动
    await fsp.rm(vdir, { recursive: true, force: true }).catch(() => {});
    await cleanupNewVersionDirs(gameDir, versionsBefore);
    throw e;
  }
}

/** 从 Modrinth 项目直接安装一个整合包；按当前游戏版本/加载器选择兼容文件 */
async function installPackProject(opts) {
  const {
    idOrSlug,
    gameDir,
    mirror = 'official',
    javaPath = 'java',
    resolveJava = null,
    manifest,
    gameVersion = '',
    loader = '',
    onProgress = () => {},
    onLog = () => {},
  } = opts;
  const versions = await getVersions(idOrSlug, {});
  if (!versions.length) throw new Error('该项目没有可用整合包文件');
  const chosen = pickPackVersion(versions, { gameVersion, loader });
  const file = pickPrimaryFile(chosen);
  if (!file || !file.url) throw new Error('找不到整合包下载文件');
  if (!/\.(mrpack|zip)$/i.test(file.filename || '')) throw new Error('该项目的主文件不是 .mrpack 整合包');

  const tmpDir = await fsp.mkdtemp(path.join(os.tmpdir(), 'startpro-pack-'));
  const tmpFile = path.join(tmpDir, file.filename.replace(/[\\/]/g, '_'));
  try {
    await downloadFile(file.url, tmpFile, {
      sha1: (file.hashes && file.hashes.sha1) || null,
      size: file.size || 0,
    });
    return await installModpack({
      filePath: tmpFile,
      gameDir,
      mirror,
      javaPath,
      resolveJava,
      manifest,
      onProgress,
      onLog,
    });
  } finally {
    await fsp.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

module.exports = { search, getProject, getVersions, installProject, installModpack, installPackProject, pickPrimaryFile, pickPackVersion };

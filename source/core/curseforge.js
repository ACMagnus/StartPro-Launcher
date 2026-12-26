'use strict';
/**
 * CurseForge 支持：和 PCL2 一样开箱即用，不需要用户填 API Key。
 * 默认走 PCL 同款 CurseForge 免 Key 镜像（mod.mcimirror.top），
 * 标准 API 调用、搜索、前置依赖、整合包文件列表全部可用；
 * 设置里填了自己的官方 Key 时优先走 CurseForge 官方 API，失败自动回退镜像。
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const AdmZip = require('adm-zip');
const { downloadFile, pool } = require('./net');
const { installVersion } = require('./install');
const { installFabric } = require('./fabric');
const { installForge, installNeoForge } = require('./forge');
const { installQuilt } = require('./quilt');
const { versionDir, listLocalVersions, sanitizeVersionName } = require('./version');
const { safeJoin, packTarget, resolvePackJava, snapshotVersionIds, cleanupNewVersionDirs } = require('./packutil');

const OFFICIAL_API = 'https://api.curseforge.com/v1';
const MIRROR_API = 'https://mod.mcimirror.top/curseforge/v1';
const GAME_ID = 432;
const CLASS_ID = { mod: 6, modpack: 4471, resourcepack: 12 };
const LOADER_ID = { forge: 1, fabric: 4, quilt: 5, neoforge: 6 };
const UA = 'StartPro/1.5.109';
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

function normalizeKey(key) {
  return key && String(key).trim() ? String(key).trim() : '';
}

async function cfRequest(base, apiPath, key, params, timeout) {
  const url = new URL(base + apiPath);
  for (const [k, v] of Object.entries(params || {})) if (v != null && v !== '') url.searchParams.set(k, String(v));
  const headers = { Accept: 'application/json', 'User-Agent': UA };
  if (key) headers['x-api-key'] = key;
  const res = await fetch(url, { headers, signal: AbortSignal.timeout(timeout) });
  const text = await res.text();
  if (!res.ok) {
    const err = new Error(`HTTP ${res.status}`);
    err.status = res.status;
    throw err;
  }
  try {
    return JSON.parse(text);
  } catch (e) {
    throw new Error(`返回数据解析失败：${e.message}`);
  }
}

/**
 * 统一 API 请求：有自备 Key 时先走官方，否则/失败时走免 Key 镜像。
 * 镜像是公益反向代理，偶发 502/503，做几次退避重试，和 PCL 的重试加载器一致。
 */
async function cfJson(apiPath, key, params = {}) {
  const k = normalizeKey(key);
  const bases = k ? [OFFICIAL_API, MIRROR_API] : [MIRROR_API];
  let lastErr;
  for (const base of bases) {
    const attempts = base === MIRROR_API ? 5 : 2;
    for (let i = 0; i < attempts; i++) {
      try {
        return await cfRequest(base, apiPath, base === OFFICIAL_API ? k : '', params, base === MIRROR_API ? 15000 : 25000);
      } catch (e) {
        lastErr = e;
        // 参数错误/不存在/官方 Key 无效，没必要在原地重试：换下一个源
        if (e.status === 400 || e.status === 401 || e.status === 403 || e.status === 404) break;
        if (i < attempts - 1) await sleep(350 * (i + 1));
      }
    }
  }
  if (lastErr && lastErr.status === 404) throw new Error('CurseForge 项目或文件不存在');
  if (lastErr && lastErr.status === 403) throw new Error('CurseForge 官方 Key 无效，且免 Key 镜像暂时不可用，请稍后再试');
  throw new Error(`CurseForge 服务暂时不可用，请稍后再试（${lastErr && lastErr.message ? lastErr.message : lastErr}）`);
}

function loaderTypeOf(idx) {
  if (!idx) return null;
  if (idx.modLoaderType != null) return idx.modLoaderType;
  if (idx.modLoader != null) return idx.modLoader;
  return null;
}

function pickIndex(mod, gameVersion, loader) {
  const list = Array.isArray(mod.latestFilesIndexes) ? mod.latestFilesIndexes.slice() : [];
  if (!list.length) return null;
  // 指定了游戏版本或加载器时不能退回列表里的任意文件，否则会把不兼容的 Mod 当成当前版本的可下载文件。
  let candidates = gameVersion ? list.filter((x) => x.gameVersion === gameVersion) : list;
  if (!candidates.length) return null;
  const loaderId = LOADER_ID[loader] || null;
  if (loaderId) {
    const matched = candidates.filter((x) => loaderTypeOf(x) === loaderId);
    if (matched.length) candidates = matched;
    else if (candidates.some((x) => loaderTypeOf(x) != null && loaderTypeOf(x) !== 0)) return null;
  }
  const score = (x) => {
    let n = 0;
    if (gameVersion && x.gameVersion === gameVersion) n += 10;
    if (loaderId && loaderTypeOf(x) === loaderId) n += 5;
    return n;
  };
  return candidates.sort((a, b) => score(b) - score(a))[0] || null;
}

function mapHit(mod, gameVersion, loader) {
  const idx = pickIndex(mod, gameVersion, loader);
  return {
    id: String(mod.id),
    slug: mod.slug || String(mod.id),
    fileId: idx ? idx.fileId : null,
    title: mod.name || '未命名项目',
    description: mod.summary || '',
    author: (mod.authors || []).map((a) => a.name).filter(Boolean).join(', '),
    downloads: mod.downloadCount || 0,
    icon: (mod.logo && (mod.logo.thumbnailUrl || mod.logo.url)) || '',
    categories: (mod.categories || []).map((c) => c.name),
    type: loaderTypeOf(idx) === 4 ? 'fabric' : 'mod',
  };
}

/** 支持直接粘贴 CurseForge 项目链接，自动提取 slug */
function normalizeQuery(query) {
  const raw = String(query || '').trim();
  if (!raw) return '';
  if (!/^https?:\/\//i.test(raw)) return raw;
  try {
    const u = new URL(raw);
    const m = u.pathname.match(/\/(?:mc-mods|modpacks|texture-packs|shaders)\/([^/]+)/i);
    if (m) return decodeURIComponent(m[1]);
  } catch {}
  return raw;
}

async function search(opts) {
  const { key, query = '', kind = 'mod', gameVersion = '', loader = '', pageSize = 18, index = 0 } = opts || {};
  const params = {
    gameId: GAME_ID,
    classId: CLASS_ID[kind] || CLASS_ID.mod,
    searchFilter: normalizeQuery(query),
    sortField: 2,
    sortOrder: 'desc',
    pageSize,
    index,
  };
  if (gameVersion) params.gameVersion = gameVersion;
  if (kind === 'mod' && LOADER_ID[loader]) params.modLoaderType = LOADER_ID[loader];
  const data = await cfJson('/mods/search', key, params);
  return {
    total: (data.pagination && data.pagination.totalCount) || (data.data || []).length,
    hits: (data.data || []).map((m) => mapHit(m, gameVersion, loader)),
  };
}

async function getFile(projectId, fileId, key) {
  const data = await cfJson(`/mods/${encodeURIComponent(projectId)}/files/${encodeURIComponent(fileId)}`, key);
  if (!data || !data.data) throw new Error('CurseForge 文件不存在或没有权限');
  return data.data;
}

function fileUrl(file) {
  if (file.downloadUrl) return file.downloadUrl;
  const id = Number(file.id);
  if (!Number.isFinite(id) || id < 1000) throw new Error('该文件没有开放下载地址，作者可能禁止第三方下载');
  const folder = Math.floor(id / 1000);
  const sub = id % 1000;
  return `https://mediafilez.forgecdn.net/files/${folder}/${sub}/${encodeURIComponent(file.fileName || 'file.jar')}`;
}

function mirrorFileUrl(url) {
  try {
    const u = new URL(url);
    if (/^(edge|mediafilez|media)\.forgecdn\.net$/i.test(u.hostname)) {
      u.hostname = 'mod.mcimirror.top';
      return u.toString();
    }
  } catch {}
  return '';
}

function sha1Of(file) {
  const h = (file.hashes || []).find((x) => x.algo === 1);
  return h ? h.value : null;
}

function usesLoader(kind) {
  return kind === 'mod' || kind === 'modpack';
}

function kindMatchesFile(f, kind = 'mod') {
  const name = String(f.fileName || '');
  if (kind === 'mod' && !/\.jar$/i.test(name)) return false;
  if (kind !== 'mod' && !/\.zip$/i.test(name)) return false;
  // 开发/源码/API 附属包和整合包的服务端专用包不是当前类别的可安装文件。
  // “server” 只过滤整合包等非 Mod 文件：大量正常 Mod 文件名也含 Server（如 ServerCore），
  // 之前一刀切会导致这些 Mod 明明兼容却被判定为“没有兼容文件”。
  if (/sources|javadoc|dev|api\.jar$/i.test(name)) return false;
  if (kind !== 'mod' && /server/i.test(name)) return false;
  return true;
}

function loaderMatchesFile(f, loader) {
  if (!loader) return true;
  const want = String(loader).toLowerCase();
  const tokens = { forge: ['forge'], neoforge: ['neoforge'], fabric: ['fabric'], quilt: ['quilt'] }[want] || [want];
  const tags = (f.gameVersions || []).map((v) => String(v).toLowerCase());
  return tags.some((v) => tokens.includes(v));
}

async function listModFiles(projectId, key, pageSize = 50) {
  const data = await cfJson(`/mods/${encodeURIComponent(projectId)}/files`, key, { pageSize });
  return Array.isArray(data && data.data) ? data.data : [];
}

function compatibilityError(gameVersion, loader, kind) {
  return `没有找到兼容 ${gameVersion || '当前版本'}${usesLoader(kind) && loader ? ' / ' + loader : ''} 的 CurseForge 文件`;
}

/** 校验文件是否与当前下载类别 / 游戏版本 / Mod 加载器兼容，避免回退到任意旧文件 */
function assertFileCompatible(file, gameVersion = '', loader = '', kind = 'mod') {
  const name = (file && (file.fileName || file.id)) || '未知文件';
  if (!file || !kindMatchesFile(file, kind)) throw new Error(`CurseForge 文件 ${name} 不是当前下载类别支持的文件`);
  if (gameVersion && !(file.gameVersions || []).includes(gameVersion)) {
    throw new Error(`CurseForge 文件 ${name} 不支持 Minecraft ${gameVersion}`);
  }
  if (usesLoader(kind) && loader && !loaderMatchesFile(file, loader)) {
    throw new Error(`CurseForge 文件 ${name} 不兼容 ${loader} 加载器`);
  }
}

async function latestFile(projectId, key, gameVersion = '', loader = '', kind = 'mod') {
  const useLoader = usesLoader(kind) ? loader : '';
  const params = { pageSize: 50 };
  if (gameVersion) params.gameVersion = gameVersion;
  if (useLoader && LOADER_ID[useLoader]) params.modLoaderType = LOADER_ID[useLoader];
  let files = [];
  try {
    const data = await cfJson(`/mods/${encodeURIComponent(projectId)}/files`, key, params);
    files = Array.isArray(data && data.data) ? data.data : [];
  } catch (e) {
    // 带筛选的查询偶发失败时退回最近 50 个文件本地筛选
    if (!gameVersion && !(useLoader && LOADER_ID[useLoader])) throw e;
  }
  if (!files.length) files = await listModFiles(projectId, key, 50);
  const usable = files.filter((f) => kindMatchesFile(f, kind));
  const byDate = (arr) => arr.slice().sort((a, b) => Number(b.fileDate || b.id || 0) - Number(a.fileDate || a.id || 0));
  const list = usable.filter(
    (f) =>
      (!gameVersion || (f.gameVersions || []).includes(gameVersion)) &&
      (!useLoader || loaderMatchesFile(f, useLoader))
  );
  const chosen = byDate(list)[0];
  if (!chosen) throw new Error(compatibilityError(gameVersion, loader, kind));
  return chosen;
}

async function getFileSmart(projectId, fileId, key, gameVersion = '', loader = '', kind = 'mod') {
  if (fileId) {
    const file = await getFile(projectId, fileId, key);
    assertFileCompatible(file, gameVersion, loader, kind);
    return file;
  }
  return latestFile(projectId, key, gameVersion, loader, kind);
}

async function downloadCfFileTo(file, dest, onProgress = null) {
  await fs.promises.mkdir(path.dirname(dest), { recursive: true });
  const primary = fileUrl(file);
  const candidates = [primary];
  const mirrored = mirrorFileUrl(primary);
  if (mirrored && mirrored !== primary) candidates.push(mirrored);
  let lastErr;
  for (const url of candidates) {
    try {
      await downloadFile(url, dest, {
        sha1: sha1Of(file),
        size: file.fileLength || 0,
        onProgress: onProgress
          ? (current, total) => onProgress({
              phase: 'download',
              title: '下载 CurseForge 文件',
              detail: file.fileName || `curseforge-${file.id}.jar`,
              current: Number(current) || 0,
              total: Number(total) || file.fileLength || 0,
              unit: 'bytes',
            })
          : null,
      });
      return dest;
    } catch (e) {
      lastErr = e;
      await fs.promises.unlink(dest).catch(() => {});
    }
  }
  throw lastErr || new Error(`下载失败: ${path.basename(dest)}`);
}

async function downloadCfFile(file, destDir, onProgress = null) {
  const dest = safeJoin(destDir, path.basename(file.fileName || `curseforge-${file.id}.jar`));
  await downloadCfFileTo(file, dest, onProgress);
  return dest;
}

async function localFileMatches(dest, file) {
  try {
    const st = await fs.promises.stat(dest);
    if (!st.isFile()) return false;
    const size = Number(file.fileLength) || 0;
    if (size && st.size !== size) return false;
    const sha1 = sha1Of(file);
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
      await fs.promises.mkdir(path.dirname(pair.dest), { recursive: true });
      let backup = null;
      if (fs.existsSync(pair.dest)) {
        backup = path.join(path.dirname(pair.dest), `.spl-backup-${process.pid}-${Date.now()}-${committed.length}`);
        await fs.promises.rename(pair.dest, backup);
      }
      try {
        await fs.promises.rename(pair.tmp, pair.dest);
      } catch (e) {
        if (backup) await fs.promises.rename(backup, pair.dest).catch(() => {});
        throw e;
      }
      committed.push({ dest: pair.dest, backup });
    }
    for (const c of committed) {
      if (c.backup) await fs.promises.rm(c.backup, { force: true }).catch(() => {});
    }
  } catch (e) {
    for (const c of committed.slice().reverse()) {
      try { await fs.promises.rm(c.dest, { force: true }); } catch {}
      if (c.backup) {
        try { await fs.promises.rename(c.backup, c.dest); } catch {}
      }
    }
    throw e;
  }
}

async function installDependencies(file, destDir, key, ctx, depth = 0, visited = new Set(), gameVersion = '', loader = '') {
  if (depth >= 4) return [];
  const deps = (file.dependencies || []).filter((d) => d.relationType === 3);
  const out = [];
  for (const d of deps) {
    const tag = `${d.modId}:${d.fileId || 'latest'}`;
    if (visited.has(tag)) continue;
    visited.add(tag);
    let dep;
    try {
      dep = d.fileId ? await getFile(d.modId, d.fileId, key) : await latestFile(d.modId, key, gameVersion, loader, 'mod');
    } catch (e) {
      // 必需前置无法解析时不能静默跳过：否则会把缺前置的 Mod 当成功安装，游戏启动后才报错。
      // 抛错交由 installProject 回滚本次暂存的主文件与已下载前置，保留安装前原有文件。
      ctx.onLog(`[CurseForge] 获取前置 ${tag} 失败：${e.message}`);
      throw new Error(`获取前置失败：${tag}（${e.message}）`);
    }
    try {
      if (typeof ctx.download === 'function') await ctx.download(dep);
      else await downloadCfFile(dep, destDir);
      out.push(dep.fileName || `curseforge-${dep.id}.jar`);
      out.push(...(await installDependencies(dep, destDir, key, ctx, depth + 1, visited, gameVersion, loader)));
    } catch (e) {
      throw new Error(`安装前置失败：${dep.fileName || tag}（${e.message}）`);
    }
  }
  return out;
}

async function installProject(opts) {
  const { key, projectId, fileId, kind = 'mod', gameDir, versionId, isolation = true, gameVersion = '', loader = '', title = '', onProgress = () => {}, onLog = () => {} } = opts;
  if (!projectId) throw new Error('缺少 CurseForge 项目 ID');
  const file = await getFileSmart(projectId, fileId, key, gameVersion, loader, kind);

  const base = versionId && isolation ? versionDir(gameDir, versionId) : gameDir;
  const folder = kind === 'resourcepack' ? 'resourcepacks' : kind === 'shader' ? 'shaderpacks' : kind === 'datapack' ? 'datapacks' : 'mods';
  const destDir = path.join(base, folder);
  await fs.promises.mkdir(destDir, { recursive: true });

  const mainDest = safeJoin(destDir, path.basename(file.fileName || `curseforge-${file.id}.jar`));
  const stageDir = await fs.promises.mkdtemp(path.join(destDir, '.spl-install-'));
  const pending = [];
  let seq = 0;
  const stageDownload = async (f, progress = null) => {
    const target = safeJoin(destDir, path.basename(f.fileName || `curseforge-${f.id}.jar`));
    // 主文件与前置都按大小/SHA-1 复用；已存在但内容损坏/被替换的文件会重新下载并覆盖。
    if (await localFileMatches(target, f)) return false;
    const tmp = path.join(stageDir, `file-${seq++}`);
    await downloadCfFileTo(f, tmp, progress);
    pending.push({ tmp, dest: target });
    return true;
  };
  try {
    onProgress({ phase: 'download', title: '下载 CurseForge 文件', detail: file.fileName || title, current: 0, total: 1 });
    // 主文件已存在且大小/SHA-1 校验一致时复用，避免重复下载；前置关系仍会重新校验
    if (!(await localFileMatches(mainDest, file))) await stageDownload(file, onProgress);
    onProgress({ phase: 'download', title: '下载 CurseForge 文件', detail: file.fileName || title, current: 1, total: 1 });

    const deps = kind === 'mod'
      ? await installDependencies(file, destDir, key, { onLog, download: (dep) => stageDownload(dep) }, 0, new Set(), gameVersion, loader)
      : [];
    await commitStaged(pending);
    return { file: file.fileName, dependencies: deps, id: projectId, fileId };
  } finally {
    await fs.promises.rm(stageDir, { recursive: true, force: true }).catch(() => {});
  }
}

function loaderSpec(manifest) {
  const list = (manifest.minecraft && manifest.minecraft.modLoaders) || [];
  const primary = list.find((x) => x.primary) || list[0];
  if (!primary) return null;
  const raw = String(primary.id || '');
  const type = raw.split('-')[0].toLowerCase();
  const version = raw.slice(type.length + 1);
  return { type, version, raw };
}

/** CurseForge 清单可用 manifest.overrides 自定义覆盖目录，默认 overrides；拒绝绝对路径和 .. */
function packOverridesPrefix(manifest) {
  const input = String((manifest && manifest.overrides) || 'overrides').replace(/\\/g, '/').trim();
  const raw = input.replace(/^\/+|\/+$/g, '');
  const parts = raw.split('/').filter(Boolean);
  if (!parts.length || parts.some((p) => p === '.' || p === '..')) return 'overrides/';
  return `${parts.join('/')}/`;
}

async function installPack(opts) {
  const {
    key,
    filePath,
    name,
    gameDir,
    mirror = 'official',
    javaPath = 'java',
    resolveJava = null,
    manifest,
    onProgress = () => {},
    onLog = () => {},
  } = opts;
  if (!filePath || !fs.existsSync(filePath)) throw new Error('整合包文件不存在');
  const zip = new AdmZip(filePath);
  const entry = zip.getEntry('manifest.json');
  if (!entry) throw new Error('不是 CurseForge 整合包：缺少 manifest.json');
  const packManifest = JSON.parse(entry.getData().toString('utf8'));
  const gameVersion = packManifest.minecraft && packManifest.minecraft.version;
  if (!gameVersion) throw new Error('整合包没有声明 Minecraft 版本');
  const loader = loaderSpec(packManifest);

  const packName = String(name || packManifest.name || 'CurseForge 整合包').trim() || 'CurseForge 整合包';
  let packId = sanitizeVersionName(packName, 'CurseForge Pack') || 'CurseForge Pack';
  if (!packId) packId = 'CurseForge 整合包';
  // 与各加载器自动命名规则一致，用于在安装基础版本前完成整合包名称冲突与路径预检
  let loaderLabel = '';
  if (loader) {
    if (loader.type === 'fabric') loaderLabel = 'Fabric';
    else if (loader.type === 'forge') loaderLabel = 'Forge';
    else if (loader.type === 'neoforge' || loader.type === 'neo') loaderLabel = 'NeoForge';
    else if (loader.type === 'quilt') loaderLabel = 'Quilt';
  }
  const expectedParentId = loaderLabel ? `${gameVersion}-${loaderLabel} ${loader.version}` : gameVersion;
  if (packId === gameVersion || packId === expectedParentId) packId = `${packId} (整合包)`;
  const vdir = versionDir(gameDir, packId);
  if (fs.existsSync(vdir)) throw new Error(`整合包版本已存在：${packId}，请先改名或删除旧版本`);

  // 覆盖路径（含反斜杠、.. 与大小写变体）在安装基础版本/加载器之前统一预检并通过 packTarget 保护元数据
  const overridePrefix = packOverridesPrefix(packManifest);
  const overrides = [];
  for (const e of zip.getEntries()) {
    if (!e || e.isDirectory) continue;
    const entryName = String(e.entryName || '').replace(/\\/g, '/');
    if (!entryName.startsWith(overridePrefix)) continue;
    const rel = entryName.slice(overridePrefix.length);
    if (!rel) continue;
    overrides.push({ entry: e, dest: packTarget(vdir, rel, packId) });
  }

  // 先解析清单里的所有 Mod 文件元数据：无效项目/文件在安装原版与加载器之前失败，且不会开始写版本目录
  const files = (packManifest.files || []).filter((f) => f.required !== false);
  const resolvedFiles = new Array(files.length);
  await pool(
    files,
    8,
    async (f, i) => {
      resolvedFiles[i] = await getFile(f.projectID, f.fileID, key);
    }
  );

  const versionsBefore = snapshotVersionIds(gameDir);
  try {
    // 先确保基础版本就绪，再按本地版本元数据选择兼容 Java；避免基础版本尚未安装时只能按发布日期/网络清单猜测 Java 需求
    const installedIds = listLocalVersions(gameDir).map((v) => v.id);
    if (!installedIds.includes(gameVersion)) {
      onProgress({ phase: 'base', title: '安装原版', detail: gameVersion, current: 0, total: 1 });
      await installVersion(gameVersion, { gameDir, mirror, manifest, onProgress });
    }
    let parentId = gameVersion;
    const needsInstaller = !!(loader && (loader.type === 'forge' || loader.type === 'neoforge' || loader.type === 'neo'));
    const installerJava = needsInstaller ? await resolvePackJava({ javaPath, resolveJava }, gameVersion) : javaPath;
    if (loader && loader.type === 'fabric') {
      const r = await installFabric({ gameVersion, loaderVersion: loader.version, gameDir, mirror, manifest, installBase: false, onProgress });
      parentId = r.id;
    } else if (loader && loader.type === 'forge') {
      const r = await installForge({ mcVersion: gameVersion, forgeVersion: loader.version, gameDir, mirror, javaPath: installerJava, manifest, installBase: false, onProgress, onLog });
      parentId = r.id;
    } else if (loader && (loader.type === 'neoforge' || loader.type === 'neo')) {
      const r = await installNeoForge({ mcVersion: gameVersion, neoVersion: loader.version, gameDir, mirror, javaPath: installerJava, manifest, installBase: false, onProgress, onLog });
      parentId = r.id;
    } else if (loader && loader.type === 'quilt') {
      const r = await installQuilt({ gameVersion, loaderVersion: loader.version, gameDir, mirror, manifest, installBase: false, onProgress });
      parentId = r.id;
    }

    if (fs.existsSync(vdir)) throw new Error(`整合包版本已存在：${packId}，请先改名或删除旧版本`);
    await fs.promises.mkdir(vdir, { recursive: true });
    const parentJson = path.join(versionDir(gameDir, parentId), `${parentId}.json`);
    if (!fs.existsSync(parentJson)) throw new Error(`加载器版本信息缺失：${parentId}`);
    await fs.promises.writeFile(
      path.join(vdir, `${packId}.json`),
      JSON.stringify({ id: packId, inheritsFrom: parentId, type: 'modpack' }, null, 4),
      'utf8'
    );
    for (const jar of [path.join(versionDir(gameDir, parentId), `${parentId}.jar`), path.join(versionDir(gameDir, gameVersion), `${gameVersion}.jar`)]) {
      if (fs.existsSync(jar)) {
        await fs.promises.copyFile(jar, path.join(vdir, `${packId}.jar`));
        break;
      }
    }

    onProgress({ phase: 'mods', title: '下载整合包内容', detail: `0/${resolvedFiles.length}`, current: 0, total: resolvedFiles.length });
    await pool(
      resolvedFiles,
      8,
      async (file) => {
        await downloadCfFile(file, path.join(vdir, 'mods'));
      },
      (done, total) => onProgress({ phase: 'mods', title: '下载整合包内容', detail: `${done}/${total}`, current: done, total })
    );

    onProgress({ phase: 'overrides', title: '写入整合包配置', detail: `${overrides.length} 个文件`, current: 0, total: overrides.length });
    for (const e of overrides) {
      await fs.promises.mkdir(path.dirname(e.dest), { recursive: true });
      await fs.promises.writeFile(e.dest, e.entry.getData());
    }

    await fs.promises.writeFile(
      path.join(vdir, '.pcl2_install.json'),
      JSON.stringify({ installedAt: new Date().toISOString(), source: 'curseforge-pack', baseVersion: gameVersion, parentId, loader: loader ? loader.raw : '' }, null, 2)
    );
    onProgress({ phase: 'finish', title: '整合包安装完成', detail: packId, current: 1, total: 1 });
    return { id: packId, name: packName, baseVersion: gameVersion, parentId };
  } catch (e) {
    // 删除未完成的整合包版本，并清理本轮新建的基础版本/加载器目录；预先存在的版本与共享缓存不动
    await fs.promises.rm(vdir, { recursive: true, force: true }).catch(() => {});
    await cleanupNewVersionDirs(gameDir, versionsBefore);
    throw e;
  }
}

/** 选出当前游戏版本/加载器可用的 CurseForge 整合包文件，不允许静默退回任意旧文件 */
async function pickPackFile({ projectId, fileId, key, gameVersion = '', loader = '' } = {}) {
  if (!projectId) throw new Error('缺少 CurseForge 整合包项目 ID');
  if (fileId) {
    const file = await getFile(projectId, fileId, key);
    assertFileCompatible(file, gameVersion, loader, 'modpack');
    return file;
  }
  if (gameVersion || loader) return latestFile(projectId, key, gameVersion, loader, 'modpack');
  const files = await listModFiles(projectId, key, 50);
  const usable = files.filter((f) => kindMatchesFile(f, 'modpack'));
  const file = usable.sort((a, b) => Number(b.fileDate || b.id || 0) - Number(a.fileDate || a.id || 0))[0];
  if (!file) throw new Error('该项目没有可下载的整合包文件');
  return file;
}

async function installPackProject(opts) {
  const { key, projectId, fileId, gameVersion = '', loader = '', ...rest } = opts;
  const file = await pickPackFile({ projectId, fileId, key, gameVersion, loader });
  const tmpDir = await fs.promises.mkdtemp(path.join(os.tmpdir(), 'startpro-cf-pack-'));
  const tmpFile = path.join(tmpDir, (file.fileName || 'pack.zip').replace(/[\\/]/g, '_'));
  try {
    const primary = fileUrl(file);
    const candidates = [primary];
    const mirrored = mirrorFileUrl(primary);
    if (mirrored && mirrored !== primary) candidates.push(mirrored);
    let lastErr;
    for (const url of candidates) {
      try {
        await downloadFile(url, tmpFile, { sha1: sha1Of(file), size: file.fileLength || 0 });
        lastErr = null;
        break;
      } catch (e) {
        lastErr = e;
        await fs.promises.rm(tmpFile, { force: true }).catch(() => {});
      }
    }
    if (lastErr) throw lastErr;
    return await installPack({ key, filePath: tmpFile, ...rest });
  } finally {
    await fs.promises.rm(tmpDir, { recursive: true, force: true }).catch(() => {});
  }
}

module.exports = { search, getFile, installProject, installPack, installPackProject, pickPackFile, packOverridesPrefix, fileUrl };
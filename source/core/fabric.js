'use strict';
/**
 * Fabric 安装（meta.fabricmc.net 官方接口）
 * 安装后的版本命名与 PCL2 一致，例如 "1.21.4-Fabric 0.16.10"
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { fetchJson } = require('./net');
const { installVersion, ensureLibraries } = require('./install');
const { listLocalVersions, versionDir, sanitizeVersionName } = require('./version');
const { snapshotVersionIds, cleanupNewVersionDirs } = require('./packutil');

const FABRIC_META = 'https://meta.fabricmc.net/v2';
const FABRIC_MIRROR = 'https://bmclapi2.bangbang93.com/fabric-meta/v2';

async function fabricJson(pathname) {
  let lastErr;
  for (const base of [FABRIC_META, FABRIC_MIRROR]) {
    try {
      return await fetchJson(`${base}${pathname}`, { timeout: 15000, retries: 2 });
    } catch (e) {
      lastErr = e;
    }
  }
  throw new Error(`Fabric 接口不可用：${lastErr && lastErr.message ? lastErr.message : lastErr}`);
}

async function listGameVersions() {
  const list = await fabricJson('/versions/game');
  return list.map((v) => ({ id: v.version, stable: v.stable }));
}

async function listLoaders() {
  const list = await fabricJson('/versions/loader');
  return list.map((v) => ({ version: v.version, stable: v.stable, build: v.build }));
}

async function installFabric(opts) {
  const { gameVersion, loaderVersion, gameDir, mirror = 'official', manifest, installBase = true, name = '', onProgress = () => {} } = opts;
  if (!gameVersion) throw new Error('缺少游戏版本');
  if (!loaderVersion) throw new Error('缺少 Fabric Loader 版本');

  const installed = listLocalVersions(gameDir).map((v) => v.id);
  const baseInstalled = installed.includes(gameVersion);
  if (!baseInstalled && installBase === false) {
    throw new Error(`需要先安装原版 ${gameVersion}`);
  }

  // 所有预检都放在安装原版之前：名称冲突、配置缺失都不应先把基础版本下载下来
  const autoName = `${gameVersion}-Fabric ${loaderVersion}`;
  const versionName = sanitizeVersionName(name, autoName) || autoName;
  if (versionName === gameVersion) throw new Error('安装后名称不能与原版版本相同');
  const vdir = versionDir(gameDir, versionName);
  const jsonPath = path.join(vdir, `${versionName}.json`);
  const metaPath = path.join(vdir, '.pcl2_install.json');
  let existing = false;
  if (fs.existsSync(vdir)) {
    try {
      const oldJson = JSON.parse(await fsp.readFile(jsonPath, 'utf8'));
      existing = !!oldJson && typeof oldJson === 'object' && !Array.isArray(oldJson);
    } catch {}
    if (!existing) throw new Error(`版本「${versionName}」已存在但不完整（缺少有效版本 JSON），请先删除或换一个名称`);
  }
  if (existing && versionName !== autoName) throw new Error(`版本「${versionName}」已存在，请先删除或换一个名称`);

  let profile = null;
  if (!existing) {
    onProgress({ phase: 'fabric', title: '检查 Fabric 安装配置', detail: loaderVersion, current: 0, total: 2 });
    profile = await fabricJson(`/versions/loader/${encodeURIComponent(gameVersion)}/${encodeURIComponent(loaderVersion)}/profile/json`);
    if (!profile || typeof profile !== 'object' || !profile.mainClass) throw new Error('Fabric 安装配置不完整：缺少 mainClass');
  }

  const before = snapshotVersionIds(gameDir);
  let wroteJson = false;
  let wroteMeta = false;
  try {
    if (installBase && !baseInstalled) {
      onProgress({ phase: 'base', title: '安装原版', detail: gameVersion, current: 0, total: 1 });
      await installVersion(gameVersion, { gameDir, mirror, manifest, onProgress });
    }
    if (existing) return { id: versionName, reused: true };

    onProgress({ phase: 'fabric', title: '下载 Fabric 依赖库', detail: `0/${(profile.libraries || []).length}`, current: 0, total: 2 });
    await ensureLibraries(profile.libraries, {
      gameDir,
      mirror,
      onProgress: (done, total) => onProgress({ phase: 'fabric', title: '下载 Fabric 依赖库', detail: `${done}/${total}`, current: 0, total: 2 }),
    });

    await fsp.mkdir(vdir, { recursive: true });
    const json = { ...profile, id: versionName, inheritsFrom: gameVersion, type: 'fabric' };
    await fsp.writeFile(jsonPath, JSON.stringify(json, null, 4), 'utf8');
    wroteJson = true;
    await fsp.writeFile(
      metaPath,
      JSON.stringify({ installedAt: new Date().toISOString(), source: 'fabric', gameVersion, loaderVersion }, null, 2)
    );
    wroteMeta = true;
    onProgress({ phase: 'fabric', title: 'Fabric 安装完成', detail: versionName, current: 2, total: 2 });
    return { id: versionName };
  } catch (err) {
    // 失败时清掉本轮新建的基础版本/加载器目录；预先存在的底座与共享依赖库保留
    if (before.has(versionName)) {
      if (wroteJson) await fsp.unlink(jsonPath).catch(() => {});
      if (wroteMeta) await fsp.unlink(metaPath).catch(() => {});
    }
    await cleanupNewVersionDirs(gameDir, before);
    throw err;
  }
}

module.exports = { listGameVersions, listLoaders, installFabric, FABRIC_META, FABRIC_MIRROR };

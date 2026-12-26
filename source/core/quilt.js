'use strict';
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { fetchJson } = require('./net');
const { installVersion, ensureLibraries } = require('./install');
const { versionDir, listLocalVersions, sanitizeVersionName } = require('./version');
const { snapshotVersionIds, cleanupNewVersionDirs } = require('./packutil');

const QUILT_META = 'https://meta.quiltmc.org/v3';

async function listLoaders(gameVersion) {
  const data = await fetchJson(`${QUILT_META}/versions/loader/${encodeURIComponent(gameVersion)}`, { timeout: 20000 });
  return (data || []).map((x) => x.loader).filter(Boolean).map((x) => ({ version: x.version, stable: !/beta|alpha|rc|pre/i.test(x.version) }));
}

async function installQuilt(opts) {
  const { gameVersion, loaderVersion, gameDir, mirror = 'official', manifest, installBase = true, name = '', onProgress = () => {} } = opts;
  if (!gameVersion || !loaderVersion) throw new Error('缺少 Quilt 版本信息');
  const installed = listLocalVersions(gameDir).map((v) => v.id);
  const baseInstalled = installed.includes(gameVersion);
  if (!baseInstalled && installBase === false) {
    throw new Error(`需要先安装原版 ${gameVersion}`);
  }

  // 先完成名称冲突与配置预检，再安装原版/加载器，避免失败后留下半成品底座
  const autoName = `${gameVersion}-Quilt ${loaderVersion}`;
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
    onProgress({ phase: 'quilt', title: '检查 Quilt 安装配置', detail: loaderVersion, current: 0, total: 2 });
    profile = await fetchJson(`${QUILT_META}/versions/loader/${encodeURIComponent(gameVersion)}/${encodeURIComponent(loaderVersion)}/profile/json`);
    if (!profile || typeof profile !== 'object' || !profile.mainClass) throw new Error('Quilt 安装配置不完整：缺少 mainClass');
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

    onProgress({ phase: 'quilt', title: '下载 Quilt 依赖库', detail: `0/${(profile.libraries || []).length}`, current: 0, total: 2 });
    await ensureLibraries(profile.libraries, {
      gameDir,
      mirror,
      onProgress: (done, total) => onProgress({ phase: 'quilt', title: '下载 Quilt 依赖库', detail: `${done}/${total}`, current: 0, total: 2 }),
    });
    await fsp.mkdir(vdir, { recursive: true });
    await fsp.writeFile(
      jsonPath,
      JSON.stringify({ ...profile, id: versionName, inheritsFrom: gameVersion, type: 'quilt' }, null, 4),
      'utf8'
    );
    wroteJson = true;
    await fsp.writeFile(
      metaPath,
      JSON.stringify({ installedAt: new Date().toISOString(), source: 'quilt', gameVersion, loaderVersion }, null, 2)
    );
    wroteMeta = true;
    onProgress({ phase: 'quilt', title: 'Quilt 安装完成', detail: versionName, current: 2, total: 2 });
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

module.exports = { listLoaders, installQuilt };

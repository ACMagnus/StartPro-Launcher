'use strict';
/**
 * 把当前版本导出成可再导入的整合包：
 * 采用 Modrinth .mrpack 结构，Mod/资源包/光影/配置全部放入 overrides，
 * files 留空，避免伪造远端下载地址。
 */
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const { versionDir, versionGameDir, readVersionJson, baseVersionId, resolveLoaderDetail } = require('./version');

const COPY_DIRS = ['mods', 'resourcepacks', 'shaderpacks', 'config', 'defaultconfigs', 'datapacks'];
const COPY_FILES = ['options.txt', 'optionsof.txt'];
// 版本 ZIP 导出不包含存档、日志、运行期 natives 与启动器回收站，避免泄露个人数据/重复打包运行产物
const VERSION_EXPORT_SKIP_DIRS = new Set(['saves', 'logs', 'natives', '.spl-trash', 'crash-reports']);

function addVersionDirToZip(zip, srcDir, prefix, relRoot = '', topLevel = '') {
  for (const name of fs.readdirSync(srcDir)) {
    const rel = relRoot ? `${relRoot}/${name}` : name;
    const top = topLevel || name;
    if (VERSION_EXPORT_SKIP_DIRS.has(top)) continue;
    if (/\.log$/i.test(name)) continue;
    const src = path.join(srcDir, name);
    let st;
    try { st = fs.lstatSync(src); } catch { continue; }
    if (st.isSymbolicLink()) continue; // 跳过符号链接，防止递归环或把版本目录外文件打进压缩包
    if (st.isDirectory()) addVersionDirToZip(zip, src, prefix, rel, top);
    else if (st.isFile()) zip.addFile(`${prefix}/${rel}`.replace(/\\/g, '/'), fs.readFileSync(src));
  }
}

/** 导出单个版本的 ZIP 备份（保留 versions/<id>/ 目录结构，供手动恢复或迁移） */
function exportVersionZip({ gameDir, versionId, outFile }) {
  if (!outFile) throw new Error('缺少导出路径');
  const vdir = versionDir(gameDir, versionId);
  if (!fs.existsSync(vdir)) throw new Error('版本不存在');
  const zip = new AdmZip();
  addVersionDirToZip(zip, vdir, versionId);
  fs.mkdirSync(path.dirname(outFile), { recursive: true });
  zip.writeZip(outFile);
  return { ok: true, path: outFile, bytes: fs.statSync(outFile).size };
}

function copyDirToZip(zip, srcDir, prefix) {
  if (!fs.existsSync(srcDir)) return;
  for (const name of fs.readdirSync(srcDir)) {
    const src = path.join(srcDir, name);
    let st;
    try { st = fs.lstatSync(src); } catch { continue; }
    if (st.isSymbolicLink()) continue; // 跳过符号链接，避免递归环、失效链接与把外部文件打进整合包
    if (st.isDirectory()) {
      copyDirToZip(zip, src, path.join(prefix, name));
    } else if (st.isFile()) {
      zip.addFile(path.join(prefix, name).replace(/\\/g, '/'), fs.readFileSync(src));
    }
  }
}

function readInstallMeta(gameDir, id) {
  try {
    return JSON.parse(fs.readFileSync(path.join(versionDir(gameDir, id), '.pcl2_install.json'), 'utf8')) || {};
  } catch {
    return {};
  }
}

/** 从加载器依赖库坐标读取版本，例如 net.fabricmc:fabric-loader:0.16.10 */
function loaderVersionFromLibraries(kind, libraries) {
  if (!Array.isArray(libraries)) return '';
  for (const lib of libraries) {
    const name = String((lib && lib.name) || '');
    let m = null;
    if (kind === 'fabric') m = /^net\.fabricmc:fabric-loader:([^:]+)$/i.exec(name);
    else if (kind === 'quilt') m = /^org\.quiltmc:quilt-loader:([^:]+)$/i.exec(name);
    else if (kind === 'neoforge') m = /^net\.neoforged:neoforge:([^:]+)$/i.exec(name);
    else if (kind === 'forge') m = /^net\.minecraftforge:forge:([^:]+)$/i.exec(name);
    if (m) return kind === 'forge' ? m[1].replace(/^\d+(?:\.\d+)*-(?=\d)/, '') : m[1];
  }
  return '';
}

/** 根据继承链、安装器元数据与主类推断 .mrpack 需要的加载器及版本（自定义名称父版本也能识别） */
function detectPackLoader({ versionId, raw, meta, base, gameDir }) {
  const safeRaw = raw || {};
  const chain = resolveLoaderDetail(safeRaw, versionId, gameDir);
  const nodes = chain.nodes.length ? chain.nodes : [{ id: versionId, json: safeRaw }];
  const items = nodes.map((n, i) => ({
    id: n.id,
    json: n.json || {},
    meta: i === 0 ? (meta || {}) : (gameDir ? readInstallMeta(gameDir, n.id) : {}),
  }));
  const kinds = ['neoforge', 'fabric', 'quilt', 'forge'];
  const src = String((meta && meta.source) || '').toLowerCase();
  const typeOf = (it) => String((it.json && it.json.type) || '').toLowerCase();
  let kind = kinds.includes(src) ? src : '';
  if (!kind) {
    const resolved = String(chain.loader || '').toLowerCase();
    if (kinds.includes(resolved)) kind = resolved;
  }
  if (!kind) {
    // 兼容只传片段、不读版本目录的调用方：只信安装元数据/父版本，不用 modpack 展示名判断
    const candidates = [meta && meta.originalId, meta && meta.loader, meta && meta.parentId, safeRaw.inheritsFrom].filter(Boolean).map(String);
    for (const c of candidates) {
      const hit = kinds.find((k) => new RegExp(k, 'i').test(c));
      if (hit) { kind = hit; break; }
    }
  }
  if (!kind && typeOf(items[0]) !== 'modpack') {
    kind = kinds.find((k) => new RegExp(k, 'i').test(String(versionId || ''))) || '';
  }
  if (!kind) return null;

  let ver = '';
  // 1. 安装元数据里对应加载器的 loaderVersion（整合包自身的元数据没有时，继续看父加载器）
  for (const it of items) {
    const m = it.meta || {};
    if (String(m.source || '').toLowerCase() === kind && m.loaderVersion) {
      ver = String(m.loaderVersion).trim();
      if (ver) break;
    }
  }
  // 2. 继承链上加载器 JSON 的 libraries 坐标（改名后依然可靠）
  if (!ver) {
    for (const it of items) {
      ver = loaderVersionFromLibraries(kind, it.json && it.json.libraries);
      if (ver) break;
    }
  }
  // 3. 名称 / originalId 关键词回退；跳过 modpack 展示名，避免整合包名字里的数字被当成加载器版本
  if (!ver) {
    const patterns = {
      fabric: /(?:fabric)[- _]*v?(\d+(?:\.\d+)+(?:[-\w.]*)?)/i,
      quilt: /(?:quilt)[- _]*v?(\d+(?:\.\d+)+(?:[-\w.]*)?)/i,
      neoforge: /(?:neo[- _]?forge)[- _]*v?(\d+(?:\.\d+)+(?:[-\w.]*)?)/i,
      forge: /(?:forge)[- _]*v?(\d+(?:\.\d+)+(?:[-\w.]*)?)/i,
    };
    const labels = [];
    for (const it of items) {
      if (typeOf(it) === 'modpack') continue;
      labels.push(it.id, it.json.id, it.json.inheritsFrom, it.meta && it.meta.originalId, it.meta && it.meta.parentId);
    }
    if (meta && meta.originalId) labels.push(meta.originalId);
    if (typeOf(items[0]) !== 'modpack') labels.push(versionId);
    if (safeRaw.inheritsFrom) labels.push(safeRaw.inheritsFrom);
    for (const label of labels.filter(Boolean).map(String)) {
      const m = label.match(patterns[kind]);
      if (m && m[1]) { ver = m[1]; break; }
    }
  }
  const key = { fabric: 'fabric-loader', quilt: 'quilt-loader', neoforge: 'neoforge', forge: 'forge' }[kind];
  return { key, version: ver };
}

function exportPack({ gameDir, versionId, name, isolation = true }) {
  const vdir = versionDir(gameDir, versionId);
  if (!fs.existsSync(vdir)) throw new Error('版本目录不存在');
  let raw = {};
  try { raw = readVersionJson(versionId, gameDir) || {}; } catch {}
  let meta = {};
  try { meta = JSON.parse(fs.readFileSync(path.join(vdir, '.pcl2_install.json'), 'utf8')) || {}; } catch {}
  const base = baseVersionId(versionId, gameDir) || raw.inheritsFrom || versionId;
  const packName = String(name || versionId).trim() || versionId;
  // 版本隔离开启时内容在 versions/<id>，关闭时在全局游戏目录；必须按实际运行目录导出
  const runDir = versionGameDir(gameDir, versionId, isolation !== false);

  const zip = new AdmZip();
  const index = {
    formatVersion: 1,
    game: 'minecraft',
    versionId: packName,
    name: packName,
    summary: `由 StartPro 导出的整合包（原版本 ${versionId}）`,
    files: [],
    dependencies: { minecraft: base },
  };
  const loader = detectPackLoader({ versionId, raw, meta, base, gameDir });
  if (loader && loader.version) index.dependencies[loader.key] = loader.version;
  zip.addFile('modrinth.index.json', Buffer.from(JSON.stringify(index, null, 2), 'utf8'));

  for (const dir of COPY_DIRS) copyDirToZip(zip, path.join(runDir, dir), path.join('overrides', dir));
  for (const file of COPY_FILES) {
    const src = path.join(runDir, file);
    let st = null;
    try { st = fs.lstatSync(src); } catch {}
    if (st && st.isFile() && !st.isSymbolicLink()) zip.addFile(`overrides/${file}`, fs.readFileSync(src));
  }

  const outDir = path.join(gameDir, 'exports');
  fs.mkdirSync(outDir, { recursive: true });
  const safeName = packName.replace(/[\\/:*?"<>|]/g, '_').replace(/^\.+/, '').replace(/\.\./g, '_') || 'pack';
  const out = path.join(outDir, `${safeName}.mrpack`);
  zip.writeZip(out);
  return { ok: true, path: out, name: packName, base, isolation: isolation !== false, dependencies: { ...index.dependencies } };
}

module.exports = { exportPack, exportVersionZip, detectPackLoader };

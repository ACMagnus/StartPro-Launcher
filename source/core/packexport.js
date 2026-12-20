'use strict';
/**
 * 把当前版本导出成可再导入的整合包：
 * 采用 Modrinth .mrpack 结构，Mod/资源包/光影/配置全部放入 overrides，
 * files 留空，避免伪造远端下载地址。
 */
const fs = require('fs');
const path = require('path');
const AdmZip = require('adm-zip');
const { versionDir, versionGameDir, readVersionJson, baseVersionId } = require('./version');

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

/** 根据版本名、inheritsFrom、安装器元数据与主类推断 .mrpack 需要的加载器及版本 */
function detectPackLoader({ versionId, raw, meta, base }) {
  const originalId = String(meta.originalId || '');
  const candidates = [versionId, raw && raw.inheritsFrom, originalId, meta.parentId, meta.loader].filter(Boolean).map(String);
  const src = String(meta.source || '').toLowerCase();
  const mainClass = String((raw && raw.mainClass) || '');
  const kinds = ['neoforge', 'fabric', 'quilt', 'forge'];
  let kind = '';
  if (kinds.includes(src)) kind = src;
  if (!kind) {
    for (const c of candidates) {
      const hit = kinds.find((k) => new RegExp(k, 'i').test(c));
      if (hit) { kind = hit; break; }
    }
  }
  if (!kind) {
    if (/quilt/i.test(mainClass)) kind = 'quilt';
    else if (/fabric/i.test(mainClass)) kind = 'fabric';
    else if (/neoforge/i.test(mainClass)) kind = 'neoforge';
    else if (/forge|modlauncher|bootstraplauncher/i.test(mainClass)) kind = 'forge';
  }
  if (!kind) return null;
  let ver = '';
  if (src === kind && meta.loaderVersion) ver = String(meta.loaderVersion).trim();
  const patterns = {
    fabric: /(?:fabric)[- _]*v?(\d+(?:\.\d+)+(?:[-\w.]*)?)/i,
    quilt: /(?:quilt)[- _]*v?(\d+(?:\.\d+)+(?:[-\w.]*)?)/i,
    neoforge: /(?:neo[- _]?forge)[- _]*v?(\d+(?:\.\d+)+(?:[-\w.]*)?)/i,
    forge: /(?:forge)[- _]*v?(\d+(?:\.\d+)+(?:[-\w.]*)?)/i,
  };
  if (!ver) {
    for (const c of [originalId, meta.parentId, versionId, raw && raw.inheritsFrom].filter(Boolean).map(String)) {
      const m = c.match(patterns[kind]);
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
  const loader = detectPackLoader({ versionId, raw, meta, base });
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

'use strict';
/**
 * 整合包导出回归：版本隔离开关下的内容目录、加载器/版本元数据识别、符号链接跳过。
 * 运行：NODE_PATH=/tmp/tools/node_modules node scripts/packexport-test.js
 */
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const assert = require('assert');
const AdmZip = require('adm-zip');
const { exportPack, exportVersionZip, detectPackLoader } = require('../core/packexport');

let passed = 0;
function ok(name, cond) {
  assert(cond, name);
  passed++;
  console.log('PASS', name);
}

function writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(obj, null, 2) + '\n', 'utf8');
}

function makeVersion(gameDir, id, json, meta) {
  const dir = path.join(gameDir, 'versions', id);
  writeJson(path.join(dir, `${id}.json`), { id, ...json });
  if (meta) writeJson(path.join(dir, '.pcl2_install.json'), meta);
  return dir;
}

function readPack(file) {
  const zip = new AdmZip(file);
  const names = zip.getEntries().map((e) => e.entryName).sort();
  const indexEntry = zip.getEntry('modrinth.index.json');
  assert(indexEntry, '缺少 modrinth.index.json');
  return { names, index: JSON.parse(indexEntry.getData().toString('utf8')) };
}

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spl-packexport-test-'));
  const gameDir = path.join(root, 'game');
  try {
    // 1. 版本隔离开启：只导出 versions/<id> 下内容，并按元数据写入 Fabric 依赖
    const fabricDir = makeVersion(gameDir, 'MyFabric', {
      type: 'fabric', inheritsFrom: '1.20.1', mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient',
    }, { source: 'fabric', gameVersion: '1.20.1', loaderVersion: '0.16.10' });
    fs.mkdirSync(path.join(fabricDir, 'mods'), { recursive: true });
    fs.mkdirSync(path.join(fabricDir, 'config'), { recursive: true });
    fs.writeFileSync(path.join(fabricDir, 'mods', 'a.jar'), 'local-mod');
    fs.writeFileSync(path.join(fabricDir, 'config', 'x.toml'), 'local-config');
    fs.writeFileSync(path.join(fabricDir, 'options.txt'), 'lang:zh_cn');
    fs.mkdirSync(path.join(gameDir, 'mods'), { recursive: true });
    fs.mkdirSync(path.join(gameDir, 'config'), { recursive: true });
    fs.writeFileSync(path.join(gameDir, 'mods', 'global.jar'), 'global-mod');
    fs.writeFileSync(path.join(gameDir, 'config', 'global.toml'), 'global-config');

    const r1 = exportPack({ gameDir, versionId: 'MyFabric', name: 'Pack One', isolation: true });
    const p1 = readPack(r1.path);
    ok('隔离目录导出包含版本目录内的 mod/config/options',
      p1.names.includes('overrides/mods/a.jar') && p1.names.includes('overrides/config/x.toml') && p1.names.includes('overrides/options.txt'));
    ok('隔离目录导出不包含全局目录中的 mod 与 config',
      !p1.names.includes('overrides/mods/global.jar') && !p1.names.includes('overrides/config/global.toml'));
    ok('默认隔离模式下 dependencies 正确写入 minecraft + fabric-loader',
      p1.index.dependencies.minecraft === '1.20.1' && p1.index.dependencies['fabric-loader'] === '0.16.10'
        && p1.index.formatVersion === 1 && p1.index.game === 'minecraft');
    ok('返回值报告隔离状态与依赖表', r1.isolation === true && r1.dependencies['fabric-loader'] === '0.16.10');

    // 2. 版本隔离关闭：内容在全局游戏目录，必须导出全局 mod/config（修复旧版只读版本目录导致空包）
    const r2 = exportPack({ gameDir, versionId: 'MyFabric', name: 'Pack Two', isolation: false });
    const p2 = readPack(r2.path);
    ok('关闭隔离时导出全局目录的 mod/config/options 文件',
      p2.names.includes('overrides/mods/global.jar') && p2.names.includes('overrides/config/global.toml'));
    ok('关闭隔离时不把版本目录里的残留文件当实际内容导出',
      !p2.names.includes('overrides/mods/a.jar') && !p2.names.includes('overrides/config/x.toml'));
    ok('关闭隔离时返回状态正确且依赖仍从版本元数据读取',
      r2.isolation === false && p2.index.dependencies['fabric-loader'] === '0.16.10');

    // 3. 自定义名称 Forge 版本：从 originalId / 主类识别加载器版本
    makeVersion(gameDir, '1.16.5', { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
    const forgeDir = makeVersion(gameDir, 'My Forge', {
      type: 'forge', inheritsFrom: '1.16.5', mainClass: 'cpw.mods.bootstraplauncher.BootstrapLauncher',
    }, { source: 'forge', originalId: '1.16.5-forge-36.2.34' });
    fs.mkdirSync(path.join(forgeDir, 'mods'), { recursive: true });
    fs.writeFileSync(path.join(forgeDir, 'mods', 'forge-mod.jar'), 'forge');
    const r3 = exportPack({ gameDir, versionId: 'My Forge', name: 'Forge Pack', isolation: true });
    const p3 = readPack(r3.path);
    ok('自定义名称 Forge 版本从安装元数据识别 forge 36.2.34',
      p3.index.dependencies.minecraft === '1.16.5' && p3.index.dependencies.forge === '36.2.34' && !p3.index.dependencies.neoforge);
    ok('Forge 版本内容导出正常', p3.names.includes('overrides/mods/forge-mod.jar'));

    // 4. 加载器识别：NeoForge 使用规范键 neoforge，Quilt 使用 quilt-loader
    const neo = detectPackLoader({ versionId: '自定义 Neo', raw: { mainClass: 'cpw.mods.bootstraplauncher.BootstrapLauncher' }, meta: { source: 'neoforge', originalId: '1.20.4-neoforge-20.4.237' } });
    ok('NeoForge 识别为规范依赖键 neoforge 并提取版本', neo && neo.key === 'neoforge' && neo.version === '20.4.237');
    const quilt = detectPackLoader({ versionId: 'MyQuilt', raw: { inheritsFrom: '1.20.1', mainClass: 'org.quiltmc.loader.impl.launch.knot.KnotClient' }, meta: { source: 'quilt', loaderVersion: '0.24.0' } });
    ok('Quilt 识别为 quilt-loader 并优先使用 loaderVersion', quilt && quilt.key === 'quilt-loader' && quilt.version === '0.24.0');
    const none = detectPackLoader({ versionId: '1.20.1', raw: { mainClass: 'net.minecraft.client.main.Main' }, meta: { source: 'mojang' } });
    ok('原版版本不写入加载器依赖', none === null);

    // 4b. 自定义名称父版本与整合包展示名：沿继承链识别加载器，并兼容父版本改名后元数据/依赖库
    const g2 = path.join(root, 'game-export-chain');
    makeVersion(g2, '1.20.1', { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
    makeVersion(g2, '我的主加载器', {
      type: 'fabric', inheritsFrom: '1.20.1', mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient',
    }, { source: 'fabric', loaderVersion: '0.16.10', parentId: '1.20.1' });
    makeVersion(g2, '我的 Quilt 主版本', {
      type: 'quilt', inheritsFrom: '1.20.1', mainClass: 'org.quiltmc.loader.impl.launch.knot.KnotClient',
    }, { source: 'quilt', loaderVersion: '0.24.0', parentId: '1.20.1' });
    makeVersion(g2, '我的库坐标加载器', {
      type: 'fabric', inheritsFrom: '1.20.1', mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient',
      libraries: [{ name: 'net.fabricmc:fabric-loader:0.16.11' }],
    });
    makeVersion(g2, 'pack-custom-parent', { type: 'modpack', inheritsFrom: '我的主加载器' }, { source: 'modrinth-pack', parentId: '我的主加载器' });
    makeVersion(g2, 'pack-custom-quilt', { type: 'modpack', inheritsFrom: '我的 Quilt 主版本' }, { source: 'modrinth-pack', parentId: '我的 Quilt 主版本' });
    makeVersion(g2, 'pack-library-version', { type: 'modpack', inheritsFrom: '我的库坐标加载器' }, { source: 'modrinth-pack', parentId: '我的库坐标加载器' });
    makeVersion(g2, 'Fabric 风格名字的 Quilt 包', { type: 'modpack', inheritsFrom: '我的 Quilt 主版本' }, { source: 'modrinth-pack', parentId: '我的 Quilt 主版本' });
    const rCustom = exportPack({ gameDir: g2, versionId: 'pack-custom-parent', name: 'Custom Parent Pack', isolation: true });
    const pCustom = readPack(rCustom.path);
    ok('自定义名称 Fabric 父版本的整合包导出写入父加载器依赖与版本',
      pCustom.index.dependencies['fabric-loader'] === '0.16.10' && !pCustom.index.dependencies.forge && !pCustom.index.dependencies.quilt);
    const rQuiltNamed = exportPack({ gameDir: g2, versionId: 'Fabric 风格名字的 Quilt 包', name: 'Misnamed Quilt Pack', isolation: true });
    const pQuiltNamed = readPack(rQuiltNamed.path);
    ok('整合包展示名含 Fabric 但父版本为 Quilt 时按继承链识别 quilt-loader',
      pQuiltNamed.index.dependencies['quilt-loader'] === '0.24.0' && !pQuiltNamed.index.dependencies['fabric-loader']);
    const rLibVer = exportPack({ gameDir: g2, versionId: 'pack-library-version', name: 'Library Version Pack', isolation: true });
    const pLibVer = readPack(rLibVer.path);
    ok('父加载器缺少 loaderVersion 元数据时从依赖库坐标补齐 fabric-loader 版本',
      pLibVer.index.dependencies['fabric-loader'] === '0.16.11');
    ok('仅凭 modpack 展示名不推断加载器或加载器版本',
      detectPackLoader({ versionId: 'Forge 1.20.1 冒险整合包', raw: { type: 'modpack', inheritsFrom: '1.20.1' }, meta: { source: 'modrinth-pack' }, gameDir: g2 }) === null);

    // 5. 符号链接与失效链接不应导致导出失败或泄露外部文件
    const secret = path.join(root, 'secret.txt');
    fs.writeFileSync(secret, 'top-secret');
    let symlinkSupported = true;
    try {
      fs.symlinkSync(secret, path.join(fabricDir, 'mods', 'link.jar'));
      fs.symlinkSync(path.join(root, 'missing-target'), path.join(fabricDir, 'mods', 'broken.jar'));
    } catch { symlinkSupported = false; }
    if (symlinkSupported) {
      const r5 = exportPack({ gameDir, versionId: 'MyFabric', name: 'Pack Links', isolation: true });
      const p5 = readPack(r5.path);
      ok('导出跳过符号链接与失效链接且不包含外部文件',
        p5.names.includes('overrides/mods/a.jar')
          && !p5.names.includes('overrides/mods/link.jar') && !p5.names.includes('overrides/mods/broken.jar'));
    } else {
      console.log('SKIP 当前环境不支持符号链接，跳过链接跳过测试');
    }

    // 6. 版本 ZIP 导出：包含版本 JSON/jar/mods/config，排除存档、日志、natives 与符号链接
    const zipDir = makeVersion(gameDir, 'ZipExport', { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
    fs.writeFileSync(path.join(zipDir, 'ZipExport.jar'), 'client-jar');
    for (const [sub, file, body] of [
      ['mods', 'm.jar', 'mod-body'],
      ['config', 'c.toml', 'cfg-body'],
      ['saves', 'world/level.dat', 'private-world'],
      ['logs', 'latest.log', 'private-log'],
      ['natives', 'lib.so', 'native-lib'],
      ['crash-reports', 'crash.txt', 'crash'],
      ['.spl-trash', 'old.dat', 'trash'],
    ]) {
      fs.mkdirSync(path.join(zipDir, sub, path.dirname(file)), { recursive: true });
      fs.writeFileSync(path.join(zipDir, sub, file), body);
    }
    fs.writeFileSync(path.join(zipDir, 'debug.log'), 'top-log');
    fs.writeFileSync(path.join(zipDir, 'options.txt'), 'lang:zh_cn');
    if (symlinkSupported) {
      try { fs.symlinkSync(secret, path.join(zipDir, 'outside.txt')); } catch {}
    }
    const zipOut = path.join(root, 'out', 'version-export.zip');
    const rv = exportVersionZip({ gameDir, versionId: 'ZipExport', outFile: zipOut });
    const zv = new AdmZip(zipOut);
    const zn = zv.getEntries().map((e) => e.entryName).sort();
    ok('版本 ZIP 导出保留版本目录结构并包含 JSON/jar/Mod/配置/options',
      rv.ok && rv.path === zipOut && rv.bytes > 0
        && zn.includes('ZipExport/ZipExport.json') && zn.includes('ZipExport/ZipExport.jar')
        && zn.includes('ZipExport/mods/m.jar') && zn.includes('ZipExport/config/c.toml')
        && zn.includes('ZipExport/options.txt'));
    ok('版本 ZIP 导出不包含存档、日志、natives、崩溃报告与回收站',
      !zn.some((n) => /(^|\/)(saves|logs|natives|crash-reports|\.spl-trash)(\/|$)/.test(n))
        && !zn.includes('ZipExport/debug.log') && !zn.includes('ZipExport/logs/latest.log'));
    ok('版本 ZIP 导出跳过符号链接，不泄露版本目录外文件',
      !zn.some((n) => /outside\.txt$/.test(n)));

    // 7. 不存在的版本明确报错
    let missingErr = '';
    try { exportPack({ gameDir, versionId: 'NoSuchVersion', name: 'x' }); } catch (e) { missingErr = e.message; }
    ok('导出不存在的版本返回明确错误', /版本目录不存在/.test(missingErr));
    let missingZipErr = '';
    try { exportVersionZip({ gameDir, versionId: 'NoSuchVersion', outFile: path.join(root, 'x.zip') }); } catch (e) { missingZipErr = e.message; }
    ok('版本 ZIP 导出不存在的版本返回明确错误', /版本不存在/.test(missingZipErr));

    console.log(`\n整合包导出回归：${passed}/${passed} 通过`);
  } finally {
    await fsp.rm(root, { recursive: true, force: true }).catch(() => {});
  }
})().catch((e) => {
  console.error(e && e.stack ? e.stack : e);
  process.exit(1);
});
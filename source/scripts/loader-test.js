'use strict';
/**
 * 加载器安装离线回归：Fabric / Quilt / Forge / NeoForge 的冲突预检、失败回滚、正常安装与 Quilt 自定义名称识别。
 * 全程用内存/本地模块桩，不访问网络，也不启动真实 Java 安装器。
 * 运行：node scripts/loader-test.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const Module = require('module');
const realChildProcess = require('child_process');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');

const root = path.resolve(__dirname, '..');
const netPath = require.resolve(path.join(root, 'core', 'net.js'));
const installPath = require.resolve(path.join(root, 'core', 'install.js'));
const fabricPath = require.resolve(path.join(root, 'core', 'fabric.js'));
const quiltPath = require.resolve(path.join(root, 'core', 'quilt.js'));
const forgePath = require.resolve(path.join(root, 'core', 'forge.js'));
const version = require(path.join(root, 'core', 'version.js'));

const savedNet = require.cache[netPath];
const savedInstall = require.cache[installPath];

let passed = 0;
function ok(name, cond) {
  assert(cond, name);
  passed++;
  console.log('PASS', name);
}
function restoreCache(key, saved) {
  if (saved) require.cache[key] = saved;
  else delete require.cache[key];
}
function makeFakeSpawn(onRun) {
  return function fakeSpawn(cmd, args, opts) {
    const proc = new EventEmitter();
    proc.stdout = new PassThrough();
    proc.stderr = new PassThrough();
    proc.kill = () => {};
    setTimeout(() => {
      let code = 0;
      try {
        const r = onRun({ cmd, args, opts, proc });
        if (typeof r === 'number') code = r;
      } catch (e) {
        proc.emit('error', e);
        return;
      }
      proc.stdout.end();
      proc.stderr.end();
      setImmediate(() => proc.emit('close', code));
    }, 5);
    return proc;
  };
}
/** 重新加载三个加载器模块，并注入本次场景的 net / install / spawn 桩 */
function loadLoaders(stubs = {}) {
  require.cache[netPath] = {
    id: netPath,
    filename: netPath,
    loaded: true,
    exports: {
      fetchJson: stubs.fetchJson || (async () => []),
      fetchText: stubs.fetchText || (async () => ''),
      downloadFile: stubs.downloadFile || (async () => { throw new Error('mock download failed'); }),
    },
  };
  require.cache[installPath] = {
    id: installPath,
    filename: installPath,
    loaded: true,
    exports: {
      installVersion: stubs.installVersion || (async (id, ctx) => {
        writeVersion(ctx.gameDir, id, { type: 'release', mainClass: 'net.minecraft.client.main.Main', libraries: [] });
      }),
      ensureLibraries: stubs.ensureLibraries || (async () => {}),
    },
  };
  const origLoad = Module._load;
  if (stubs.spawn) {
    Module._load = function patchedLoad(request, parent, isMain) {
      if (request === 'child_process') return { ...realChildProcess, spawn: stubs.spawn };
      return origLoad.apply(this, arguments);
    };
  }
  for (const p of [fabricPath, quiltPath, forgePath]) delete require.cache[p];
  let mods;
  try {
    mods = {
      fabric: require(fabricPath),
      quilt: require(quiltPath),
      forge: require(forgePath),
    };
  } finally {
    Module._load = origLoad;
    restoreCache(netPath, savedNet);
    restoreCache(installPath, savedInstall);
  }
  return mods;
}
function makeDir(tag) {
  return path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'spl-loader-test-')), tag);
}
function writeVersion(gameDir, id, json, jar = '') {
  const dir = version.versionDir(gameDir, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ id, ...json }, null, 4), 'utf8');
  if (jar) fs.writeFileSync(path.join(dir, `${id}.jar`), jar);
  return dir;
}
function versionNames(gameDir) {
  const dir = path.join(gameDir, 'versions');
  return fs.existsSync(dir) ? fs.readdirSync(dir).sort() : [];
}
function isBaseInstalled(gameDir, id) {
  return fs.existsSync(path.join(gameDir, 'versions', id, `${id}.json`));
}
const fabricProfile = {
  id: 'fabric-loader-0.16.10-1.21.4',
  mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient',
  libraries: [{ name: 'net.fabricmc:fabric-loader:0.16.10' }],
};
const quiltProfile = {
  id: 'quilt-loader-0.30.0-1.21.4',
  mainClass: 'org.quiltmc.loader.impl.launch.knot.KnotClient',
  libraries: [{ name: 'org.quiltmc:quilt-loader:0.30.0' }],
};

(async () => {
  const dirs = [];
  const tmp = (tag) => {
    const d = makeDir(tag);
    dirs.push(path.dirname(d));
    return d;
  };
  try {
    // ================= Fabric =================
    {
      const g = tmp('fabric-conflict');
      writeVersion(g, 'Existing', { type: 'release', mainClass: 'x' });
      let installCalls = 0;
      let fetchCalls = 0;
      const m = loadLoaders({
        installVersion: async () => { installCalls++; },
        fetchJson: async () => { fetchCalls++; return fabricProfile; },
      });
      let err = '';
      try {
        await m.fabric.installFabric({ gameVersion: '1.21.4', loaderVersion: '0.16.10', gameDir: g, name: 'Existing' });
      } catch (e) { err = e.message; }
      ok('Fabric 自定义名称冲突在安装原版和请求配置前拒绝',
        /已存在/.test(err) && installCalls === 0 && fetchCalls === 0 && !isBaseInstalled(g, '1.21.4'));
    }
    {
      const g = tmp('fabric-profile-fail');
      let installCalls = 0;
      const m = loadLoaders({
        installVersion: async () => { installCalls++; },
        fetchJson: async () => { throw new Error('mock profile network down'); },
      });
      let err = '';
      try {
        await m.fabric.installFabric({ gameVersion: '1.21.4', loaderVersion: '0.16.10', gameDir: g });
      } catch (e) { err = e.message; }
      ok('Fabric 配置获取失败时不安装基础版本、不留下版本目录',
        /接口不可用/.test(err) && installCalls === 0 && !isBaseInstalled(g, '1.21.4') && versionNames(g).length === 0);
    }
    {
      const g = tmp('fabric-profile-invalid');
      let installCalls = 0;
      const m = loadLoaders({
        installVersion: async () => { installCalls++; },
        fetchJson: async () => ({ libraries: [] }),
      });
      let err = '';
      try {
        await m.fabric.installFabric({ gameVersion: '1.21.4', loaderVersion: '0.16.10', gameDir: g });
      } catch (e) { err = e.message; }
      ok('Fabric 配置缺少 mainClass 时提前拒绝且不安装底座',
        /mainClass/.test(err) && installCalls === 0 && !isBaseInstalled(g, '1.21.4'));
    }
    {
      const g = tmp('fabric-libs-fail');
      let installCalls = 0;
      const m = loadLoaders({
        installVersion: async (id, ctx) => {
          installCalls++;
          writeVersion(ctx.gameDir, id, { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
        },
        fetchJson: async () => fabricProfile,
        ensureLibraries: async () => { throw new Error('mock fabric library download failed'); },
      });
      let err = '';
      try {
        await m.fabric.installFabric({ gameVersion: '1.21.4', loaderVersion: '0.16.10', gameDir: g });
      } catch (e) { err = e.message; }
      ok('Fabric 依赖下载失败时回滚本轮新建的基础版本',
        /mock fabric library/.test(err) && installCalls === 1 && !isBaseInstalled(g, '1.21.4') && versionNames(g).length === 0);
    }
    {
      const g = tmp('fabric-libs-keep-base');
      writeVersion(g, '1.21.4', { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
      let installCalls = 0;
      const m = loadLoaders({
        installVersion: async () => { installCalls++; },
        fetchJson: async () => fabricProfile,
        ensureLibraries: async () => { throw new Error('mock fabric library download failed'); },
      });
      let err = '';
      try {
        await m.fabric.installFabric({ gameVersion: '1.21.4', loaderVersion: '0.16.10', gameDir: g });
      } catch (e) { err = e.message; }
      ok('Fabric 依赖下载失败时保留安装前已有的基础版本，不留下加载器目录',
        /mock fabric library/.test(err) && installCalls === 0 && isBaseInstalled(g, '1.21.4')
          && JSON.stringify(versionNames(g)) === JSON.stringify(['1.21.4']));
    }
    {
      const g = tmp('fabric-ok');
      let installCalls = 0;
      let libsArg = null;
      const m = loadLoaders({
        installVersion: async (id, ctx) => {
          installCalls++;
          writeVersion(ctx.gameDir, id, { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
        },
        fetchJson: async () => fabricProfile,
        ensureLibraries: async (libs) => { libsArg = libs; },
      });
      const r = await m.fabric.installFabric({ gameVersion: '1.21.4', loaderVersion: '0.16.10', gameDir: g });
      const id = '1.21.4-Fabric 0.16.10';
      const dir = version.versionDir(g, id);
      const j = JSON.parse(fs.readFileSync(path.join(dir, `${id}.json`), 'utf8'));
      const meta = JSON.parse(fs.readFileSync(path.join(dir, '.pcl2_install.json'), 'utf8'));
      const list = version.listLocalVersions(g);
      ok('Fabric 正常安装生成 PCL2 风格版本、继承字段、安装元数据与库下载',
        r.id === id && installCalls === 1 && Array.isArray(libsArg) && libsArg.length === 1
          && j.id === id && j.inheritsFrom === '1.21.4' && j.type === 'fabric'
          && j.mainClass === fabricProfile.mainClass && meta.source === 'fabric'
          && list.find((v) => v.id === id).loader === 'Fabric');
    }
    {
      const g = tmp('fabric-reuse');
      writeVersion(g, '1.21.4', { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
      writeVersion(g, '1.21.4-Fabric 0.16.10', { type: 'fabric', inheritsFrom: '1.21.4', mainClass: fabricProfile.mainClass });
      let fetchCalls = 0;
      let libsCalls = 0;
      let installCalls = 0;
      const m = loadLoaders({
        installVersion: async () => { installCalls++; },
        fetchJson: async () => { fetchCalls++; return fabricProfile; },
        ensureLibraries: async () => { libsCalls++; },
      });
      const r = await m.fabric.installFabric({ gameVersion: '1.21.4', loaderVersion: '0.16.10', gameDir: g });
      ok('Fabric 自动命名版本已存在时直接复用，不重复请求配置或安装依赖',
        r.id === '1.21.4-Fabric 0.16.10' && r.reused === true && fetchCalls === 0 && libsCalls === 0 && installCalls === 0);
    }
    {
      const g = tmp('fabric-incomplete');
      writeVersion(g, '1.21.4', { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
      const badDir = version.versionDir(g, '1.21.4-Fabric 0.16.10');
      fs.mkdirSync(badDir, { recursive: true });
      fs.writeFileSync(path.join(badDir, 'user-keep.txt'), 'KEEP', 'utf8');
      let fetchCalls = 0;
      let installCalls = 0;
      const m = loadLoaders({ fetchJson: async () => { fetchCalls++; return fabricProfile; }, installVersion: async () => { installCalls++; } });
      let err = '';
      try {
        await m.fabric.installFabric({ gameVersion: '1.21.4', loaderVersion: '0.16.10', gameDir: g });
      } catch (e) { err = e.message; }
      ok('Fabric 自动命名目录残缺时不误判为已安装复用，明确报错并保留原目录',
        /已存在但不完整/.test(err) && fetchCalls === 0 && installCalls === 0
          && fs.readFileSync(path.join(badDir, 'user-keep.txt'), 'utf8') === 'KEEP');
    }
    {
      const g = tmp('fabric-broken-json');
      writeVersion(g, '1.21.4', { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
      const badDir = version.versionDir(g, '1.21.4-Fabric 0.16.10');
      fs.mkdirSync(badDir, { recursive: true });
      fs.writeFileSync(path.join(badDir, '1.21.4-Fabric 0.16.10.json'), '{broken', 'utf8');
      let fetchCalls = 0;
      const m = loadLoaders({ fetchJson: async () => { fetchCalls++; return fabricProfile; } });
      let err = '';
      try {
        await m.fabric.installFabric({ gameVersion: '1.21.4', loaderVersion: '0.16.10', gameDir: g });
      } catch (e) { err = e.message; }
      ok('Fabric 已有版本 JSON 损坏时不再当成完整版本直接复用',
        /已存在但不完整/.test(err) && fetchCalls === 0
          && fs.readFileSync(path.join(badDir, '1.21.4-Fabric 0.16.10.json'), 'utf8') === '{broken');
    }
    {
      const g = tmp('fabric-custom-dir');
      writeVersion(g, '1.21.4', { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
      const badDir = version.versionDir(g, '我的 Fabric');
      fs.mkdirSync(badDir, { recursive: true });
      fs.writeFileSync(path.join(badDir, 'notes.txt'), 'USER', 'utf8');
      let fetchCalls = 0;
      const m = loadLoaders({ fetchJson: async () => { fetchCalls++; return fabricProfile; } });
      let err = '';
      try {
        await m.fabric.installFabric({ gameVersion: '1.21.4', loaderVersion: '0.16.10', gameDir: g, name: '我的 Fabric' });
      } catch (e) { err = e.message; }
      ok('Fabric 自定义名称对应目录已存在但无版本 JSON 时拒绝写入，保护已有文件',
        /已存在但不完整/.test(err) && fetchCalls === 0
          && fs.readFileSync(path.join(badDir, 'notes.txt'), 'utf8') === 'USER'
          && !fs.existsSync(path.join(badDir, '我的 Fabric.json')));
    }
    {
      const g = tmp('fabric-no-base');
      let fetchCalls = 0;
      const m = loadLoaders({ fetchJson: async () => { fetchCalls++; return fabricProfile; } });
      let err = '';
      try {
        await m.fabric.installFabric({ gameVersion: '1.21.4', loaderVersion: '0.16.10', gameDir: g, installBase: false });
      } catch (e) { err = e.message; }
      ok('Fabric installBase=false 且原版缺失时在请求配置前报错',
        /需要先安装原版/.test(err) && fetchCalls === 0 && versionNames(g).length === 0);
    }

    // ================= Quilt =================
    {
      const g = tmp('quilt-conflict');
      writeVersion(g, 'Existing', { type: 'release', mainClass: 'x' });
      let installCalls = 0;
      let fetchCalls = 0;
      const m = loadLoaders({
        installVersion: async () => { installCalls++; },
        fetchJson: async () => { fetchCalls++; return quiltProfile; },
      });
      let err = '';
      try {
        await m.quilt.installQuilt({ gameVersion: '1.21.4', loaderVersion: '0.30.0', gameDir: g, name: 'Existing' });
      } catch (e) { err = e.message; }
      ok('Quilt 自定义名称冲突在安装原版和请求配置前拒绝',
        /已存在/.test(err) && installCalls === 0 && fetchCalls === 0 && !isBaseInstalled(g, '1.21.4'));
    }
    {
      const g = tmp('quilt-profile-fail');
      let installCalls = 0;
      const m = loadLoaders({
        installVersion: async () => { installCalls++; },
        fetchJson: async () => { throw new Error('mock quilt profile 503'); },
      });
      let err = '';
      try {
        await m.quilt.installQuilt({ gameVersion: '1.21.4', loaderVersion: '0.30.0', gameDir: g });
      } catch (e) { err = e.message; }
      ok('Quilt 配置获取失败时不安装基础版本、不留下版本目录',
        /mock quilt profile 503/.test(err) && installCalls === 0 && !isBaseInstalled(g, '1.21.4') && versionNames(g).length === 0);
    }
    {
      const g = tmp('quilt-libs-fail');
      let installCalls = 0;
      const m = loadLoaders({
        installVersion: async (id, ctx) => {
          installCalls++;
          writeVersion(ctx.gameDir, id, { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
        },
        fetchJson: async () => quiltProfile,
        ensureLibraries: async () => { throw new Error('mock quilt library download failed'); },
      });
      let err = '';
      try {
        await m.quilt.installQuilt({ gameVersion: '1.21.4', loaderVersion: '0.30.0', gameDir: g });
      } catch (e) { err = e.message; }
      ok('Quilt 依赖下载失败时回滚本轮新建的基础版本',
        /mock quilt library/.test(err) && installCalls === 1 && !isBaseInstalled(g, '1.21.4') && versionNames(g).length === 0);
    }
    {
      const g = tmp('quilt-libs-keep-base');
      writeVersion(g, '1.21.4', { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
      let installCalls = 0;
      const m = loadLoaders({
        installVersion: async () => { installCalls++; },
        fetchJson: async () => quiltProfile,
        ensureLibraries: async () => { throw new Error('mock quilt library download failed'); },
      });
      let err = '';
      try {
        await m.quilt.installQuilt({ gameVersion: '1.21.4', loaderVersion: '0.30.0', gameDir: g });
      } catch (e) { err = e.message; }
      ok('Quilt 依赖下载失败时保留安装前已有基础版本，不留下加载器目录',
        /mock quilt library/.test(err) && installCalls === 0 && isBaseInstalled(g, '1.21.4')
          && JSON.stringify(versionNames(g)) === JSON.stringify(['1.21.4']));
    }
    {
      const g = tmp('quilt-ok');
      const m = loadLoaders({
        fetchJson: async () => quiltProfile,
        ensureLibraries: async () => {},
      });
      const r = await m.quilt.installQuilt({ gameVersion: '1.21.4', loaderVersion: '0.30.0', gameDir: g });
      const id = '1.21.4-Quilt 0.30.0';
      const dir = version.versionDir(g, id);
      const j = JSON.parse(fs.readFileSync(path.join(dir, `${id}.json`), 'utf8'));
      const meta = JSON.parse(fs.readFileSync(path.join(dir, '.pcl2_install.json'), 'utf8'));
      const list = version.listLocalVersions(g);
      ok('Quilt 正常安装生成版本 JSON、安装元数据并识别为 Quilt',
        r.id === id && j.id === id && j.inheritsFrom === '1.21.4' && j.type === 'quilt'
          && j.mainClass === quiltProfile.mainClass && meta.source === 'quilt'
          && list.find((v) => v.id === id).loader === 'Quilt');
    }
    {
      const g = tmp('quilt-detect-custom');
      writeVersion(g, 'My Sky Pack', { type: 'quilt', inheritsFrom: '1.21.4', mainClass: quiltProfile.mainClass });
      const v = version.listLocalVersions(g).find((x) => x.id === 'My Sky Pack');
      ok('自定义名称的 Quilt 版本通过类型/主类识别为 Quilt', v && v.loader === 'Quilt');
    }
    {
      const g = tmp('quilt-detect-main');
      writeVersion(g, '天境整合包', { type: 'modified', inheritsFrom: '1.21.4', mainClass: quiltProfile.mainClass });
      const v = version.listLocalVersions(g).find((x) => x.id === '天境整合包');
      ok('缺少显式 type 时自定义名称 Quilt 版本仍通过主类识别', v && v.loader === 'Quilt');
    }
    {
      const g = tmp('loader-detect-general');
      writeVersion(g, 'Pack A', { type: 'modified', inheritsFrom: '1.21.4', mainClass: fabricProfile.mainClass });
      writeVersion(g, 'Pack B', { type: 'neoforge', mainClass: 'cpw.mods.bootstraplauncher.BootstrapLauncher' });
      writeVersion(g, 'Pack C', { type: 'forge', mainClass: 'net.minecraft.launchwrapper.Launch' });
      writeVersion(g, 'Pack D', { type: 'modified', mainClass: 'net.minecraft.client.main.Main' });
      const byId = Object.fromEntries(version.listLocalVersions(g).map((x) => [x.id, x.loader]));
      ok('自定义名称 Fabric/NeoForge/Forge 与普通原版识别互不误判',
        byId['Pack A'] === 'Fabric' && byId['Pack B'] === 'NeoForge' && byId['Pack C'] === 'Forge' && byId['Pack D'] === '');
    }

    {
      const g = tmp('quilt-incomplete');
      writeVersion(g, '1.21.4', { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
      const badDir = version.versionDir(g, '1.21.4-Quilt 0.30.0');
      fs.mkdirSync(badDir, { recursive: true });
      fs.writeFileSync(path.join(badDir, '1.21.4-Quilt 0.30.0.json'), 'null', 'utf8');
      let fetchCalls = 0;
      const m = loadLoaders({ fetchJson: async () => { fetchCalls++; return quiltProfile; } });
      let err = '';
      try {
        await m.quilt.installQuilt({ gameVersion: '1.21.4', loaderVersion: '0.30.0', gameDir: g });
      } catch (e) { err = e.message; }
      ok('Quilt 自动命名版本 JSON 根节点无效时拒绝复用并保留原文件',
        /已存在但不完整/.test(err) && fetchCalls === 0
          && fs.readFileSync(path.join(badDir, '1.21.4-Quilt 0.30.0.json'), 'utf8') === 'null');
    }

    // ================= Forge =================
    {
      const g = tmp('forge-conflict');
      writeVersion(g, 'Existing', { type: 'release', mainClass: 'x' });
      let installCalls = 0;
      let downloadCalls = 0;
      const m = loadLoaders({
        installVersion: async () => { installCalls++; },
        downloadFile: async () => { downloadCalls++; },
      });
      let err = '';
      try {
        await m.forge.installForge({ mcVersion: '1.20.1', forgeVersion: '47.4.29', gameDir: g, name: 'Existing', javaPath: 'java' });
      } catch (e) { err = e.message; }
      ok('Forge 自定义名称冲突在安装原版和下载安装器前拒绝',
        /已存在/.test(err) && installCalls === 0 && downloadCalls === 0
          && !isBaseInstalled(g, '1.20.1') && !fs.existsSync(path.join(g, 'launcher_profiles.json')));
    }
    {
      const g = tmp('forge-download-fail');
      let installCalls = 0;
      let downloadCalls = 0;
      const m = loadLoaders({
        installVersion: async (id, ctx) => {
          installCalls++;
          writeVersion(ctx.gameDir, id, { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
        },
        downloadFile: async () => { downloadCalls++; throw new Error('mock forge installer download failed'); },
      });
      let err = '';
      try {
        await m.forge.installForge({ mcVersion: '1.20.1', forgeVersion: '47.4.29', gameDir: g, javaPath: 'java' });
      } catch (e) { err = e.message; }
      ok('Forge 安装器下载失败时回滚本轮新建的基础版本',
        /mock forge installer download failed/.test(err) && installCalls === 1 && downloadCalls === 2
          && !isBaseInstalled(g, '1.20.1') && versionNames(g).length === 0);
    }
    {
      const g = tmp('forge-keep-base');
      writeVersion(g, '1.20.1', { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
      let installCalls = 0;
      const m = loadLoaders({
        installVersion: async () => { installCalls++; },
        downloadFile: async () => { throw new Error('mock forge installer download failed'); },
      });
      let err = '';
      try {
        await m.forge.installForge({ mcVersion: '1.20.1', forgeVersion: '47.4.29', gameDir: g, javaPath: 'java' });
      } catch (e) { err = e.message; }
      ok('Forge 下载失败时保留已有基础版本且不留下加载器目录',
        /mock forge installer download failed/.test(err) && installCalls === 0 && isBaseInstalled(g, '1.20.1')
          && JSON.stringify(versionNames(g)) === JSON.stringify(['1.20.1']));
    }
    {
      const g = tmp('forge-ok');
      const genId = '1.20.1-forge-47.4.29';
      let downloadCalls = 0;
      const m = loadLoaders({
        installVersion: async (id, ctx) => writeVersion(ctx.gameDir, id, { type: 'release', mainClass: 'net.minecraft.client.main.Main' }),
        downloadFile: async (url, dest) => {
          downloadCalls++;
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.writeFileSync(dest, 'fake-forge-installer');
          return { bytes: 20 };
        },
        spawn: makeFakeSpawn(({ args, proc }) => {
          const gameDir = args[3];
          const dir = writeVersion(gameDir, genId, { type: 'release', mainClass: 'net.minecraft.launchwrapper.Launch', libraries: [] }, 'jar');
          proc.stdout.write('Installed ' + genId + '\n');
          fs.writeFileSync(path.join(dir, 'generated-by-installer.txt'), 'ok');
          return 0;
        }),
      });
      const r = await m.forge.installForge({ mcVersion: '1.20.1', forgeVersion: '47.4.29', gameDir: g, javaPath: 'java' });
      const targetId = '1.20.1-Forge 47.4.29';
      const dir = version.versionDir(g, targetId);
      const j = JSON.parse(fs.readFileSync(path.join(dir, `${targetId}.json`), 'utf8'));
      const meta = JSON.parse(fs.readFileSync(path.join(dir, '.pcl2_install.json'), 'utf8'));
      ok('Forge 正常安装重命名为 PCL2 风格版本并写入安装元数据',
        r.id === targetId && downloadCalls === 1 && j.id === targetId && j.type === 'forge'
          && meta.source === 'forge' && meta.originalId === genId
          && fs.existsSync(path.join(dir, 'generated-by-installer.txt'))
          && !fs.existsSync(path.join(g, 'versions', genId)));
    }
    {
      const g = tmp('forge-bad-json');
      const genId = '1.20.1-forge-47.4.29';
      const m = loadLoaders({
        installVersion: async (id, ctx) => writeVersion(ctx.gameDir, id, { type: 'release', mainClass: 'net.minecraft.client.main.Main' }),
        downloadFile: async (url, dest) => {
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.writeFileSync(dest, 'fake-forge-installer');
          return { bytes: 20 };
        },
        spawn: makeFakeSpawn(({ args, proc }) => {
          const dir = writeVersion(args[3], genId, { type: 'release', mainClass: 'x' }, 'jar');
          fs.writeFileSync(path.join(dir, `${genId}.json`), '{broken json', 'utf8');
          proc.stdout.write('Installed ' + genId + '\n');
          return 0;
        }),
      });
      let err = '';
      try {
        await m.forge.installForge({ mcVersion: '1.20.1', forgeVersion: '47.4.29', gameDir: g, javaPath: 'java' });
      } catch (e) { err = e.message; }
      ok('Forge 安装器生成的版本 JSON 语法损坏时给出明确错误并清理半成品',
        /安装器生成的版本 JSON 解析失败（1\.20\.1-Forge 47\.4\.29\.json）/.test(err) && versionNames(g).length === 0);
    }
    {
      const g = tmp('forge-installer-fail');
      const genId = '1.20.1-forge-47.4.29';
      let installCalls = 0;
      const m = loadLoaders({
        installVersion: async (id, ctx) => {
          installCalls++;
          writeVersion(ctx.gameDir, id, { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
        },
        downloadFile: async (url, dest) => {
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.writeFileSync(dest, 'fake-forge-installer');
          return { bytes: 20 };
        },
        spawn: makeFakeSpawn(({ args, proc }) => {
          writeVersion(args[3], genId, { type: 'release', mainClass: 'x' }, 'jar');
          proc.stderr.write('mock installer failed\n');
          return 1;
        }),
      });
      let err = '';
      try {
        await m.forge.installForge({ mcVersion: '1.20.1', forgeVersion: '47.4.29', gameDir: g, javaPath: 'java' });
      } catch (e) { err = e.message; }
      ok('Forge 安装器失败时清理新底座与安装器生成的半成品目录',
        /退出码 1/.test(err) && installCalls === 1 && versionNames(g).length === 0);
    }
    {
      const g = tmp('forge-reuse');
      writeVersion(g, '1.20.1', { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
      writeVersion(g, '1.20.1-Forge 47.4.29', { type: 'forge', inheritsFrom: '1.20.1', mainClass: 'x' });
      let downloadCalls = 0;
      let installCalls = 0;
      const m = loadLoaders({
        installVersion: async () => { installCalls++; },
        downloadFile: async () => { downloadCalls++; },
      });
      const r = await m.forge.installForge({ mcVersion: '1.20.1', forgeVersion: '47.4.29', gameDir: g, javaPath: 'java' });
      ok('Forge 自动命名版本已存在时复用，不重复下载安装器',
        r.id === '1.20.1-Forge 47.4.29' && r.reused === true && downloadCalls === 0 && installCalls === 0);
    }

    {
      const g = tmp('forge-incomplete');
      writeVersion(g, '1.20.1', { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
      const badDir = version.versionDir(g, '1.20.1-Forge 47.4.29');
      fs.mkdirSync(badDir, { recursive: true });
      fs.writeFileSync(path.join(badDir, 'partial.txt'), 'PARTIAL', 'utf8');
      let downloadCalls = 0;
      let installCalls = 0;
      const m = loadLoaders({ downloadFile: async () => { downloadCalls++; }, installVersion: async () => { installCalls++; } });
      let err = '';
      try {
        await m.forge.installForge({ mcVersion: '1.20.1', forgeVersion: '47.4.29', gameDir: g, javaPath: 'java' });
      } catch (e) { err = e.message; }
      ok('Forge 自动命名目录残缺时不误判为已安装复用，不下载安装器并保留原目录',
        /已存在但不完整/.test(err) && downloadCalls === 0 && installCalls === 0
          && fs.readFileSync(path.join(badDir, 'partial.txt'), 'utf8') === 'PARTIAL');
    }
    {
      const g = tmp('forge-broken-target-json');
      writeVersion(g, '1.20.1', { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
      const badDir = version.versionDir(g, '1.20.1-Forge 47.4.29');
      fs.mkdirSync(badDir, { recursive: true });
      fs.writeFileSync(path.join(badDir, '1.20.1-Forge 47.4.29.json'), '{broken', 'utf8');
      let downloadCalls = 0;
      const m = loadLoaders({ downloadFile: async () => { downloadCalls++; } });
      let err = '';
      try {
        await m.forge.installForge({ mcVersion: '1.20.1', forgeVersion: '47.4.29', gameDir: g, javaPath: 'java' });
      } catch (e) { err = e.message; }
      ok('Forge 已有目标版本 JSON 损坏时拒绝复用并保留文件',
        /已存在但不完整/.test(err) && downloadCalls === 0
          && fs.readFileSync(path.join(badDir, '1.20.1-Forge 47.4.29.json'), 'utf8') === '{broken');
    }

    {
      const g = tmp('forge-no-output-keep-existing');
      writeVersion(g, '1.20.1', { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
      const oldId = '1.20.1-forge-47.4.29';
      const oldDir = writeVersion(g, oldId, { type: 'forge', inheritsFrom: '1.20.1', mainClass: 'x' }, 'jar');
      fs.writeFileSync(path.join(oldDir, 'old-forge-marker.txt'), 'OLD', 'utf8');
      const m = loadLoaders({
        downloadFile: async (url, dest) => {
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.writeFileSync(dest, 'fake-forge-installer');
          return { bytes: 20 };
        },
        spawn: makeFakeSpawn(({ proc }) => { proc.stdout.write('Installed nothing new\n'); return 0; }),
      });
      let err = '';
      try {
        await m.forge.installForge({ mcVersion: '1.20.1', forgeVersion: '47.4.29', gameDir: g, javaPath: 'java' });
      } catch (e) { err = e.message; }
      ok('Forge 安装器退出成功但未生成新目录时不会认领已有 Forge 目录',
        /没有生成本轮新的 Forge 版本目录/.test(err)
          && fs.readFileSync(path.join(oldDir, 'old-forge-marker.txt'), 'utf8') === 'OLD'
          && !fs.existsSync(version.versionDir(g, '1.20.1-Forge 47.4.29'))
          && isBaseInstalled(g, '1.20.1'));
    }
    {
      const g = tmp('forge-fallback-new-only');
      writeVersion(g, '1.20.1', { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
      const oldId = '1.20.1-forge-47.4.29';
      const oldDir = writeVersion(g, oldId, { type: 'forge', inheritsFrom: '1.20.1', mainClass: 'x' }, 'jar');
      fs.writeFileSync(path.join(oldDir, 'old-forge-marker.txt'), 'OLD', 'utf8');
      const newId = '1.20.1-forge-47.4.29-new';
      const m = loadLoaders({
        downloadFile: async (url, dest) => {
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.writeFileSync(dest, 'fake-forge-installer');
          return { bytes: 20 };
        },
        spawn: makeFakeSpawn(({ args, proc }) => {
          const dir = writeVersion(args[3], newId, { type: 'forge', inheritsFrom: '1.20.1', mainClass: 'net.minecraft.launchwrapper.Launch' }, 'jar');
          fs.writeFileSync(path.join(dir, 'new-forge-marker.txt'), 'NEW', 'utf8');
          proc.stdout.write('Installed ' + newId + '\n');
          return 0;
        }),
      });
      const r = await m.forge.installForge({ mcVersion: '1.20.1', forgeVersion: '47.4.29', gameDir: g, javaPath: 'java' });
      const targetId = '1.20.1-Forge 47.4.29';
      const targetDir = version.versionDir(g, targetId);
      ok('Forge 兜底探测只重命名本轮新生成的目录，不碰已有 Forge 目录',
        r.id === targetId && fs.existsSync(path.join(targetDir, 'new-forge-marker.txt'))
          && !fs.existsSync(path.join(targetDir, 'old-forge-marker.txt'))
          && fs.readFileSync(path.join(oldDir, 'old-forge-marker.txt'), 'utf8') === 'OLD'
          && !fs.existsSync(version.versionDir(g, newId)));
    }

    // ================= NeoForge =================
    {
      const g = tmp('neo-conflict');
      writeVersion(g, 'Existing', { type: 'release', mainClass: 'x' });
      let installCalls = 0;
      let fetchCalls = 0;
      let downloadCalls = 0;
      const m = loadLoaders({
        installVersion: async () => { installCalls++; },
        fetchJson: async () => { fetchCalls++; return []; },
        downloadFile: async () => { downloadCalls++; },
      });
      let err = '';
      try {
        await m.forge.installNeoForge({ mcVersion: '1.21.1', neoVersion: '21.1.209', gameDir: g, name: 'Existing', javaPath: 'java' });
      } catch (e) { err = e.message; }
      ok('NeoForge 自定义名称冲突在安装原版、列表与下载前拒绝',
        /已存在/.test(err) && installCalls === 0 && fetchCalls === 0 && downloadCalls === 0 && !isBaseInstalled(g, '1.21.1'));
    }
    {
      const g = tmp('neo-download-fail');
      let installCalls = 0;
      const m = loadLoaders({
        installVersion: async (id, ctx) => {
          installCalls++;
          writeVersion(ctx.gameDir, id, { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
        },
        fetchJson: async () => { throw new Error('mock neoforge mirror down'); },
        fetchText: async () => { throw new Error('mock neoforge official down'); },
        downloadFile: async () => { throw new Error('mock neoforge installer download failed'); },
      });
      let err = '';
      try {
        await m.forge.installNeoForge({ mcVersion: '1.21.1', neoVersion: '21.1.209', gameDir: g, javaPath: 'java' });
      } catch (e) { err = e.message; }
      ok('NeoForge 安装器下载失败时回滚本轮新建的基础版本',
        /mock neoforge installer download failed/.test(err) && installCalls === 1
          && !isBaseInstalled(g, '1.21.1') && versionNames(g).length === 0);
    }
    {
      const g = tmp('neo-keep-base');
      writeVersion(g, '1.21.1', { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
      let installCalls = 0;
      const m = loadLoaders({
        installVersion: async () => { installCalls++; },
        fetchJson: async () => { throw new Error('mock neoforge mirror down'); },
        fetchText: async () => { throw new Error('mock neoforge official down'); },
        downloadFile: async () => { throw new Error('mock neoforge installer download failed'); },
      });
      let err = '';
      try {
        await m.forge.installNeoForge({ mcVersion: '1.21.1', neoVersion: '21.1.209', gameDir: g, javaPath: 'java' });
      } catch (e) { err = e.message; }
      ok('NeoForge 下载失败时保留已有基础版本且不留下加载器目录',
        /mock neoforge installer download failed/.test(err) && installCalls === 0 && isBaseInstalled(g, '1.21.1')
          && JSON.stringify(versionNames(g)) === JSON.stringify(['1.21.1']));
    }
    {
      const g = tmp('neo-ok');
      const genId = 'neoforge-21.1.209';
      let downloadUrl = '';
      const m = loadLoaders({
        installVersion: async (id, ctx) => writeVersion(ctx.gameDir, id, { type: 'release', mainClass: 'net.minecraft.client.main.Main' }),
        fetchJson: async () => [{ version: '21.1.209', installerPath: '/maven/minecraftforge/forge/whatever.jar' }],
        downloadFile: async (url, dest) => {
          downloadUrl = url;
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.writeFileSync(dest, 'fake-neoforge-installer');
          return { bytes: 22 };
        },
        spawn: makeFakeSpawn(({ args, proc }) => {
          writeVersion(args[3], genId, { type: 'release', mainClass: 'cpw.mods.bootstraplauncher.BootstrapLauncher' }, 'jar');
          proc.stdout.write('Installed ' + genId + '\n');
          return 0;
        }),
      });
      const r = await m.forge.installNeoForge({ mcVersion: '1.21.1', neoVersion: '21.1.209', gameDir: g, javaPath: 'java' });
      const targetId = '1.21.1-NeoForge 21.1.209';
      const dir = version.versionDir(g, targetId);
      const j = JSON.parse(fs.readFileSync(path.join(dir, `${targetId}.json`), 'utf8'));
      const meta = JSON.parse(fs.readFileSync(path.join(dir, '.pcl2_install.json'), 'utf8'));
      ok('NeoForge 正常安装优先使用列表安装器地址并重命名为 PCL2 风格版本',
        r.id === targetId && /bmclapi2\.bangbang93\.com\/maven\//.test(downloadUrl)
          && j.id === targetId && j.type === 'neoforge' && meta.source === 'neoforge'
          && !fs.existsSync(path.join(g, 'versions', genId)));
    }

    {
      const g = tmp('neo-bad-json');
      const genId = 'neoforge-21.1.209';
      const m = loadLoaders({
        installVersion: async (id, ctx) => writeVersion(ctx.gameDir, id, { type: 'release', mainClass: 'net.minecraft.client.main.Main' }),
        fetchJson: async () => [{ version: '21.1.209', installerPath: '/maven/minecraftforge/forge/whatever.jar' }],
        downloadFile: async (url, dest) => {
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.writeFileSync(dest, 'fake-neoforge-installer');
          return { bytes: 22 };
        },
        spawn: makeFakeSpawn(({ args, proc }) => {
          const dir = writeVersion(args[3], genId, { type: 'release', mainClass: 'x' }, 'jar');
          fs.writeFileSync(path.join(dir, `${genId}.json`), 'null', 'utf8');
          proc.stdout.write('Installed ' + genId + '\n');
          return 0;
        }),
      });
      let err = '';
      try {
        await m.forge.installNeoForge({ mcVersion: '1.21.1', neoVersion: '21.1.209', gameDir: g, javaPath: 'java' });
      } catch (e) { err = e.message; }
      ok('NeoForge 安装器生成的版本 JSON 根节点非对象时给出明确错误并清理半成品',
        /安装器生成的版本 JSON 格式不正确（1\.21\.1-NeoForge 21\.1\.209\.json 根节点必须是对象）/.test(err) && versionNames(g).length === 0);
    }

    {
      const g = tmp('neo-incomplete');
      writeVersion(g, '1.21.1', { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
      const badDir = version.versionDir(g, '1.21.1-NeoForge 21.1.209');
      fs.mkdirSync(badDir, { recursive: true });
      fs.writeFileSync(path.join(badDir, 'partial.txt'), 'PARTIAL', 'utf8');
      let fetchCalls = 0;
      let downloadCalls = 0;
      const m = loadLoaders({ fetchJson: async () => { fetchCalls++; return []; }, downloadFile: async () => { downloadCalls++; } });
      let err = '';
      try {
        await m.forge.installNeoForge({ mcVersion: '1.21.1', neoVersion: '21.1.209', gameDir: g, javaPath: 'java' });
      } catch (e) { err = e.message; }
      ok('NeoForge 自动命名目录残缺时不误判为已安装复用，不请求列表也不下载安装器',
        /已存在但不完整/.test(err) && fetchCalls === 0 && downloadCalls === 0
          && fs.readFileSync(path.join(badDir, 'partial.txt'), 'utf8') === 'PARTIAL');
    }

    {
      const g = tmp('neo-no-output-keep-existing-forge');
      writeVersion(g, '1.20.1', { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
      const oldId = '1.20.1-forge-47.1.105';
      const oldDir = writeVersion(g, oldId, { type: 'forge', inheritsFrom: '1.20.1', mainClass: 'x' }, 'jar');
      fs.writeFileSync(path.join(oldDir, 'old-forge-marker.txt'), 'OLD', 'utf8');
      const m = loadLoaders({
        fetchJson: async () => { throw new Error('mirror down'); },
        fetchText: async () => { throw new Error('official down'); },
        downloadFile: async (url, dest) => {
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.writeFileSync(dest, 'fake-neoforge-installer');
          return { bytes: 22 };
        },
        spawn: makeFakeSpawn(({ proc }) => { proc.stdout.write('Installed nothing new\n'); return 0; }),
      });
      let err = '';
      try {
        await m.forge.installNeoForge({ mcVersion: '1.20.1', neoVersion: '47.1.105', gameDir: g, javaPath: 'java' });
      } catch (e) { err = e.message; }
      ok('NeoForge 安装器退出成功但未生成新目录时不会把已有 Forge 目录改名为 NeoForge',
        /没有生成本轮新的 NeoForge 版本目录/.test(err)
          && fs.readFileSync(path.join(oldDir, 'old-forge-marker.txt'), 'utf8') === 'OLD'
          && !fs.existsSync(version.versionDir(g, '1.20.1-NeoForge 47.1.105'))
          && isBaseInstalled(g, '1.20.1'));
    }
    {
      const g = tmp('neo-fallback-new-only');
      writeVersion(g, '1.20.1', { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
      const oldId = '1.20.1-forge-47.1.105';
      const oldDir = writeVersion(g, oldId, { type: 'forge', inheritsFrom: '1.20.1', mainClass: 'x' }, 'jar');
      fs.writeFileSync(path.join(oldDir, 'old-forge-marker.txt'), 'OLD', 'utf8');
      const newId = '1.20.1-forge-47.1.105-new';
      const m = loadLoaders({
        fetchJson: async () => { throw new Error('mirror down'); },
        fetchText: async () => { throw new Error('official down'); },
        downloadFile: async (url, dest) => {
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.writeFileSync(dest, 'fake-neoforge-installer');
          return { bytes: 22 };
        },
        spawn: makeFakeSpawn(({ args, proc }) => {
          const dir = writeVersion(args[3], newId, { type: 'forge', inheritsFrom: '1.20.1', mainClass: 'x' }, 'jar');
          fs.writeFileSync(path.join(dir, 'new-neo-marker.txt'), 'NEW', 'utf8');
          proc.stdout.write('Installed ' + newId + '\n');
          return 0;
        }),
      });
      const r = await m.forge.installNeoForge({ mcVersion: '1.20.1', neoVersion: '47.1.105', gameDir: g, javaPath: 'java' });
      const targetId = '1.20.1-NeoForge 47.1.105';
      const targetDir = version.versionDir(g, targetId);
      ok('NeoForge 1.20.1 兜底探测只重命名本轮新生成的 Forge 命名目录，保留用户原有 Forge 版本',
        r.id === targetId && fs.existsSync(path.join(targetDir, 'new-neo-marker.txt'))
          && !fs.existsSync(path.join(targetDir, 'old-forge-marker.txt'))
          && fs.readFileSync(path.join(oldDir, 'old-forge-marker.txt'), 'utf8') === 'OLD'
          && !fs.existsSync(version.versionDir(g, newId)));
    }

    // ================= NeoForge 26.x 版本列表 =================
    {
      const mirrorData = [
        { version: '26.1.0.1-beta', installerPath: '/maven/net/neoforged/neoforge/26.1.0.1-beta/neoforge-26.1.0.1-beta-installer.jar' },
        { version: '26.1.0.19-beta', installerPath: '/maven/net/neoforged/neoforge/26.1.0.19-beta/neoforge-26.1.0.19-beta-installer.jar' },
        { version: '26.1.0.19-beta', installerPath: '/maven/duplicate-should-be-ignored.jar' },
        { version: '26.1.0.20-beta', installerPath: 'https://evil.example/x.jar' },
        { version: '26.1.0.21-beta', installerPath: '/not-maven/x.jar' },
        { version: '26.1.0.22', installerPath: '/maven/net/neoforged/neoforge/26.1.0.22/neoforge-26.1.0.22-installer.jar' },
      ];
      let requestUrl = '';
      const m = loadLoaders({
        fetchJson: async (url) => { requestUrl = String(url); return mirrorData; },
      });
      const list = await m.forge.listNeoForgeVersions('26.1');
      ok('NeoForge 镜像列表保留 26.x 的 -beta 预发布版本、按版本倒序并过滤非镜像安装器路径',
        /\/neoforge\/list\/26\.1$/.test(requestUrl)
          && JSON.stringify(list.map((x) => x.version)) === JSON.stringify(['26.1.0.22', '26.1.0.19-beta', '26.1.0.1-beta'])
          && list[1].installerPath === '/maven/net/neoforged/neoforge/26.1.0.19-beta/neoforge-26.1.0.19-beta-installer.jar');
    }
    {
      const xml = '<?xml version="1.0"?><metadata><versioning><versions>'
        + '<version>21.1.268</version><version>21.11.48</version>'
        + '<version>26.1.0.1-beta</version><version>26.1.0.19-beta</version>'
        + '<version>26.1.2.130</version><version>26.1.2.9</version><version>26.1.2.9-beta</version><version>26.1.2.0-beta</version>'
        + '<version>26.4.1.5-beta</version>'
        + '</versions></versioning></metadata>';
      const m = loadLoaders({
        fetchJson: async () => { throw new Error('mock mirror down'); },
        fetchText: async () => xml,
      });
      const list261 = await m.forge.listNeoForgeVersions('26.1');
      const list2612 = await m.forge.listNeoForgeVersions('26.1.2');
      let snapErr = '';
      try { await m.forge.listNeoForgeVersions('26.1-snapshot-1'); } catch (e) { snapErr = e.message; }
      ok('NeoForge 官方兜底按 MC 版本精确匹配 26.1 / 26.1.2 且正式版排在 -beta 前',
        JSON.stringify(list261.map((x) => x.version)) === JSON.stringify(['26.1.0.19-beta', '26.1.0.1-beta'])
          && JSON.stringify(list2612.map((x) => x.version)) === JSON.stringify(['26.1.2.130', '26.1.2.9', '26.1.2.9-beta', '26.1.2.0-beta']));
      ok('NeoForge 官方兜底遇到快照等无法映射的 MC 版本时明确报错，不再返回全部版本',
        /无法匹配游戏版本 26\.1-snapshot-1/.test(snapErr) && !list261.some((x) => x.version.includes('26.4')));
    }
    {
      const g = tmp('neo-beta-ok');
      const genId = 'neoforge-26.1.0.19-beta';
      const targetId = '26.1-NeoForge 26.1.0.19-beta';
      let downloadUrl = '';
      const m = loadLoaders({
        installVersion: async (id, ctx) => writeVersion(ctx.gameDir, id, { type: 'release', mainClass: 'net.minecraft.client.main.Main' }),
        fetchJson: async () => [{ version: '26.1.0.19-beta', installerPath: '/maven/net/neoforged/neoforge/26.1.0.19-beta/neoforge-26.1.0.19-beta-installer.jar' }],
        downloadFile: async (url, dest) => {
          downloadUrl = url;
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.writeFileSync(dest, 'fake-neoforge-beta-installer');
          return { bytes: 27 };
        },
        spawn: makeFakeSpawn(({ args, proc }) => {
          writeVersion(args[3], genId, { type: 'release', mainClass: 'cpw.mods.bootstraplauncher.BootstrapLauncher' }, 'jar');
          proc.stdout.write('Installed ' + genId + '\n');
          return 0;
        }),
      });
      const r = await m.forge.installNeoForge({ mcVersion: '26.1', neoVersion: '26.1.0.19-beta', gameDir: g, javaPath: 'java' });
      const dir = version.versionDir(g, targetId);
      const j = JSON.parse(fs.readFileSync(path.join(dir, `${targetId}.json`), 'utf8'));
      ok('NeoForge 26.1 -beta 使用镜像安装器直链并重命名为 PCL2 风格版本',
        r.id === targetId && /^https:\/\/bmclapi2\.bangbang93\.com\/maven\/net\/neoforged\/neoforge\/26\.1\.0\.19-beta\/neoforge-26\.1\.0\.19-beta-installer\.jar$/.test(downloadUrl)
          && j.id === targetId && j.type === 'neoforge'
          && !fs.existsSync(path.join(g, 'versions', genId)));
    }

    console.log(`\n加载器安装事务回归：${passed}/${passed} 通过`);
  } finally {
    for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error('FAIL', e && e.stack ? e.stack : e);
  process.exit(1);
});
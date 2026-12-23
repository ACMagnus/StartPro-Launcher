'use strict';
/**
 * CurseForge 离线回归（内存 fetch 桩，不访问网络）：
 * - 搜索索引不会把其他游戏版本/加载器的文件当成当前版本可选文件；
 * - 安装显式 fileId 或自动挑选最新文件时都会校验游戏版本与加载器；
 * - 没有兼容文件时明确报错，不悄悄下载不兼容文件；
 * - 兼容文件仍可正常下载到版本隔离目录。
 * 运行：node scripts/curseforge-test.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const assert = require('assert');
const AdmZip = require('adm-zip');

const modPayload = Buffer.from('offline-curseforge-fabric-mod');
const modSha1 = crypto.createHash('sha1').update(modPayload).digest('hex');
const serverPayload = Buffer.from('offline-curseforge-server-named-mod');
const serverSha1 = crypto.createHash('sha1').update(serverPayload).digest('hex');
const rollbackPayload = Buffer.from('offline-curseforge-rollback-main');
const rollbackSha1 = crypto.createHash('sha1').update(rollbackPayload).digest('hex');
const oldPayload = Buffer.from('existing-mod-before-failed-install');
const goodMainPayload = Buffer.from('offline-curseforge-good-main');
const goodMainSha1 = crypto.createHash('sha1').update(goodMainPayload).digest('hex');
const goodDepPayload = Buffer.from('offline-curseforge-good-dep');
const goodDepSha1 = crypto.createHash('sha1').update(goodDepPayload).digest('hex');
const metaFailPayload = Buffer.from('offline-curseforge-meta-fail-main');
const metaFailSha1 = crypto.createHash('sha1').update(metaFailPayload).digest('hex');
const clientPayload = Buffer.from('offline-cf-client-jar');
const clientSha1 = crypto.createHash('sha1').update(clientPayload).digest('hex');
const packModPayload = Buffer.from('offline-cf-pack-mod');
const packModSha1 = crypto.createHash('sha1').update(packModPayload).digest('hex');
const fakeManifest = { versions: [{ id: '1.21.4', url: 'https://meta.example/1.21.4.json' }] };
let baseMetaHits = 0;
let baseJarHits = 0;

const mods = {
  9001: {
    id: 9001, name: '只有 1.21.4 Forge 索引', slug: 'only-new-forge',
    latestFilesIndexes: [{ gameVersion: '1.21.4', modLoader: 1, fileId: 101 }],
  },
  9002: {
    id: 9002, name: '多加载器索引', slug: 'multi-loader',
    latestFilesIndexes: [
      { gameVersion: '1.21.4', modLoader: 1, fileId: 201 },
      { gameVersion: '1.21.4', modLoader: 4, fileId: 202 },
    ],
  },
  9003: { id: 9003, name: '显式旧文件', slug: 'explicit-old', latestFilesIndexes: [] },
  9004: { id: 9004, name: '无兼容文件', slug: 'none-compatible', latestFilesIndexes: [] },
  9005: { id: 9005, name: '可兼容文件', slug: 'compatible', latestFilesIndexes: [] },
  9006: {
    id: 9006, name: '文件名含 Server 的 Mod', slug: 'servercore',
    latestFilesIndexes: [{ gameVersion: '1.21.4', modLoader: 4, fileId: 601 }],
  },
  9100: {
    id: 9100, name: '只有旧版 Forge 的整合包', slug: 'old-forge-pack',
    latestFilesIndexes: [{ gameVersion: '1.20.1', modLoader: 1, fileId: 701 }],
  },
  9101: {
    id: 9101, name: '兼容 Fabric 的整合包', slug: 'compatible-pack',
    latestFilesIndexes: [{ gameVersion: '1.21.4', modLoader: 4, fileId: 801 }],
  },
  9102: {
    id: 9102, name: '多版本加服务端包的整合包', slug: 'mixed-pack',
    latestFilesIndexes: [{ gameVersion: '1.21.4', modLoader: 4, fileId: 802 }],
  },
  9200: { id: 9200, name: '前置下载会失败的项目', slug: 'rollback-parent', latestFilesIndexes: [] },
  9201: { id: 9201, name: '前置项目', slug: 'rollback-deps', latestFilesIndexes: [] },
  9202: { id: 9202, name: '前置下载成功的项目', slug: 'good-parent', latestFilesIndexes: [] },
  9203: { id: 9203, name: '前置元数据缺失的项目', slug: 'meta-fail-parent', latestFilesIndexes: [] },
};
const files = {
  '9003:301': { id: 301, modId: 9003, fileName: 'old-forge.jar', fileDate: '2026-01-01T00:00:00Z', fileLength: 12, gameVersions: ['1.21.4', 'Forge'], hashes: [], downloadUrl: 'https://cdn.example/old-forge.jar' },
  '9003:302': { id: 302, modId: 9003, fileName: 'forge-only.jar', fileDate: '2026-01-01T00:00:00Z', fileLength: 12, gameVersions: ['1.21.4', 'Forge'], hashes: [], downloadUrl: 'https://cdn.example/forge-only.jar' },
  '9004:401': { id: 401, modId: 9004, fileName: 'forged-only.jar', fileDate: '2026-02-01T00:00:00Z', fileLength: 12, gameVersions: ['1.21.4', 'Forge'], hashes: [], downloadUrl: 'https://cdn.example/forged-only.jar' },
  '9005:501': {
    id: 501, modId: 9005, fileName: 'compat-forge.jar', fileDate: '2026-01-01T00:00:00Z', fileLength: modPayload.length,
    gameVersions: ['1.21.4', 'Forge'], hashes: [{ algo: 1, value: '0'.repeat(40) }], downloadUrl: 'https://cdn.example/compat-forge.jar',
  },
  '9005:502': {
    id: 502, modId: 9005, fileName: 'compat-fabric.jar', fileDate: '2026-02-01T00:00:00Z', fileLength: modPayload.length,
    gameVersions: ['1.21.4', 'Fabric'], hashes: [{ algo: 1, value: modSha1 }], downloadUrl: 'https://cdn.example/compat-fabric.jar',
  },
  '9005:503': {
    id: 503, modId: 9005, fileName: 'newer-1.20.1-fabric.jar', fileDate: '2026-03-01T00:00:00Z', fileLength: modPayload.length,
    gameVersions: ['1.20.1', 'Fabric'], hashes: [{ algo: 1, value: modSha1 }], downloadUrl: 'https://cdn.example/newer-1.20.1-fabric.jar',
  },
  '9006:601': {
    id: 601, modId: 9006, fileName: 'servercore-1.2.0.jar', fileDate: '2026-04-01T00:00:00Z', fileLength: serverPayload.length,
    gameVersions: ['1.21.4', 'Fabric'], hashes: [{ algo: 1, value: serverSha1 }], downloadUrl: 'https://cdn.example/servercore-1.2.0.jar',
  },
  '9100:701': {
    id: 701, modId: 9100, fileName: 'old-forge-pack-1.0.zip', fileDate: '2026-05-01T00:00:00Z', fileLength: 12,
    gameVersions: ['1.20.1', 'Forge'], hashes: [], downloadUrl: 'https://cdn.example/old-forge-pack-1.0.zip',
  },
  '9101:801': {
    id: 801, modId: 9101, fileName: 'compatible-pack-1.0.zip', fileDate: '2026-04-01T00:00:00Z', fileLength: 12,
    gameVersions: ['1.21.4', 'Fabric'], hashes: [], downloadUrl: 'https://cdn.example/compatible-pack-1.0.zip',
  },
  '9102:802': {
    id: 802, modId: 9102, fileName: 'mixed-pack-1.0-fabric.zip', fileDate: '2026-03-01T00:00:00Z', fileLength: 12,
    gameVersions: ['1.21.4', 'Fabric'], hashes: [], downloadUrl: 'https://cdn.example/mixed-pack-1.0-fabric.zip',
  },
  '9102:803': {
    id: 803, modId: 9102, fileName: 'mixed-pack-1.1-forge.zip', fileDate: '2026-05-01T00:00:00Z', fileLength: 12,
    gameVersions: ['1.20.1', 'Forge'], hashes: [], downloadUrl: 'https://cdn.example/mixed-pack-1.1-forge.zip',
  },
  '9102:804': {
    id: 804, modId: 9102, fileName: 'mixed-pack-1.1-server.zip', fileDate: '2026-06-01T00:00:00Z', fileLength: 12,
    gameVersions: ['1.21.4', 'Fabric'], hashes: [], downloadUrl: 'https://cdn.example/mixed-pack-1.1-server.zip',
  },
  '9200:1001': {
    id: 1001, modId: 9200, fileName: 'needs-dep.jar', fileDate: '2026-06-01T00:00:00Z', fileLength: rollbackPayload.length,
    gameVersions: ['1.21.4', 'Fabric'], hashes: [{ algo: 1, value: rollbackSha1 }], downloadUrl: 'https://cdn.example/needs-dep.jar',
    dependencies: [{ modId: 9201, fileId: 1002, relationType: 3 }],
  },
  '9201:1002': {
    id: 1002, modId: 9201, fileName: 'broken-dep.jar', fileDate: '2026-06-01T00:00:00Z', fileLength: 15,
    gameVersions: ['1.21.4', 'Fabric'], hashes: [{ algo: 1, value: 'f'.repeat(40) }], downloadUrl: 'https://cdn.example/broken-dep.jar',
  },
  '9202:1003': {
    id: 1003, modId: 9202, fileName: 'good-main.jar', fileDate: '2026-06-01T00:00:00Z', fileLength: goodMainPayload.length,
    gameVersions: ['1.21.4', 'Fabric'], hashes: [{ algo: 1, value: goodMainSha1 }], downloadUrl: 'https://cdn.example/good-main.jar',
    dependencies: [{ modId: 9201, fileId: 1004, relationType: 3 }],
  },
  '9201:1004': {
    id: 1004, modId: 9201, fileName: 'good-dep.jar', fileDate: '2026-06-01T00:00:00Z', fileLength: goodDepPayload.length,
    gameVersions: ['1.21.4', 'Fabric'], hashes: [{ algo: 1, value: goodDepSha1 }], downloadUrl: 'https://cdn.example/good-dep.jar',
  },
  '9203:1005': {
    id: 1005, modId: 9203, fileName: 'meta-fail-main.jar', fileDate: '2026-06-01T00:00:00Z', fileLength: metaFailPayload.length,
    gameVersions: ['1.21.4', 'Fabric'], hashes: [{ algo: 1, value: metaFailSha1 }], downloadUrl: 'https://cdn.example/meta-fail-main.jar',
    dependencies: [{ modId: 9299, fileId: 9999, relationType: 3 }],
  },
  '9300:2001': {
    id: 2001, modId: 9300, fileName: 'broken-pack-mod.jar', fileDate: '2026-06-01T00:00:00Z', fileLength: 7,
    gameVersions: ['1.21.4'], hashes: [{ algo: 1, value: 'a'.repeat(40) }], downloadUrl: 'https://cdn.example/broken-pack-mod.jar',
  },
  '9301:2002': {
    id: 2002, modId: 9301, fileName: 'pack-mod.jar', fileDate: '2026-06-01T00:00:00Z', fileLength: packModPayload.length,
    gameVersions: ['1.21.4'], hashes: [{ algo: 1, value: packModSha1 }], downloadUrl: 'https://cdn.example/pack-mod.jar',
  },
};
const downloads = [];
function jsonResponse(obj) {
  return new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } });
}
global.fetch = async (url) => {
  const u = new URL(String(url));
  if (u.hostname === 'meta.example' && u.pathname === '/1.21.4.json') {
    baseMetaHits++;
    return jsonResponse({
      id: '1.21.4', type: 'release', mainClass: 'Main',
      downloads: { client: { url: 'https://cdn.example/client.jar', sha1: clientSha1, size: clientPayload.length } },
      libraries: [],
    });
  }
  if (u.hostname === 'mod.mcimirror.top') {
    if (u.pathname === '/curseforge/v1/mods/search') {
      const list = Object.values(mods);
      return jsonResponse({ data: list, pagination: { totalCount: list.length } });
    }
    let m = /^\/curseforge\/v1\/mods\/(\d+)\/files\/(\d+)$/.exec(u.pathname);
    if (m) {
      const f = files[`${m[1]}:${m[2]}`];
      if (!f) return new Response('{}', { status: 404 });
      return jsonResponse({ data: f });
    }
    m = /^\/curseforge\/v1\/mods\/(\d+)\/files$/.exec(u.pathname);
    if (m) {
      const pid = Number(m[1]);
      return jsonResponse({ data: Object.values(files).filter((f) => f.modId === pid) });
    }
    return new Response('{}', { status: 404 });
  }
  if (u.hostname === 'cdn.example') {
    downloads.push(u.pathname);
    if (u.pathname === '/client.jar') {
      baseJarHits++;
      return new Response(clientPayload, { status: 200, headers: { 'Content-Length': String(clientPayload.length) } });
    }
    if (u.pathname === '/pack-mod.jar') {
      return new Response(packModPayload, { status: 200, headers: { 'Content-Length': String(packModPayload.length) } });
    }
    if (u.pathname === '/broken-pack-mod.jar') return new Response('missing', { status: 404 });
    if (u.pathname === '/compat-fabric.jar') {
      return new Response(modPayload, { status: 200, headers: { 'Content-Length': String(modPayload.length) } });
    }
    if (u.pathname === '/servercore-1.2.0.jar') {
      return new Response(serverPayload, { status: 200, headers: { 'Content-Length': String(serverPayload.length) } });
    }
    if (u.pathname === '/needs-dep.jar') {
      return new Response(rollbackPayload, { status: 200, headers: { 'Content-Length': String(rollbackPayload.length) } });
    }
    if (u.pathname === '/broken-dep.jar') return new Response('missing', { status: 404 });
    if (u.pathname === '/good-main.jar') {
      return new Response(goodMainPayload, { status: 200, headers: { 'Content-Length': String(goodMainPayload.length) } });
    }
    if (u.pathname === '/good-dep.jar') {
      return new Response(goodDepPayload, { status: 200, headers: { 'Content-Length': String(goodDepPayload.length) } });
    }
    if (u.pathname === '/meta-fail-main.jar') {
      return new Response(metaFailPayload, { status: 200, headers: { 'Content-Length': String(metaFailPayload.length) } });
    }
    return new Response('x', { status: 200, headers: { 'Content-Length': '1' } });
  }
  throw new Error(`unexpected fetch: ${u}`);
};

function writeCfPack(file, manifest, entries = [], patches = []) {
  const z = new AdmZip();
  z.addFile('manifest.json', Buffer.from(JSON.stringify(manifest)));
  for (const [name, data] of entries) z.addFile(name, Buffer.from(data));
  const buf = z.toBuffer();
  for (const [from, to] of patches) {
    const a = Buffer.from(from);
    const b = Buffer.from(to);
    assert.strictEqual(a.length, b.length, `zip name patch length: ${from}`);
    let idx = 0;
    let count = 0;
    while ((idx = buf.indexOf(a, idx)) !== -1) {
      b.copy(buf, idx);
      idx += a.length;
      count++;
    }
    assert(count > 0, `zip entry name not found: ${from}`);
  }
  fs.writeFileSync(file, buf);
}

function seedBase(gameDir, version = '1.21.4') {
  const base = path.join(gameDir, 'versions', version);
  fs.mkdirSync(base, { recursive: true });
  fs.writeFileSync(path.join(base, `${version}.json`), JSON.stringify({ id: version, type: 'release' }));
  fs.writeFileSync(path.join(base, `${version}.jar`), 'seed-base-jar');
  return base;
}

const forgeCore = require('../core/forge');
const forgeInstallCalls = [];
forgeCore.installForge = async (opts = {}) => {
  forgeInstallCalls.push({ ...opts });
  const id = `${opts.mcVersion}-Forge ${opts.forgeVersion}`;
  const dir = path.join(opts.gameDir, 'versions', id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ id, type: 'release', mainClass: 'Main' }));
  fs.writeFileSync(path.join(dir, `${id}.jar`), 'fake-forge');
  return { id };
};
const curseforge = require('../core/curseforge');

let passed = 0;
function ok(name, cond) {
  assert(cond, name);
  passed++;
  console.log('PASS', name);
}

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spl-curseforge-test-'));
  const gameDir = path.join(root, 'game');
  try {
    const r1 = await curseforge.search({ query: '', kind: 'mod', gameVersion: '1.20.1', loader: 'fabric' });
    const h1 = r1.hits.find((h) => h.id === '9001');
    ok('搜索索引不退回其他游戏版本的文件', h1 && h1.fileId === null);

    const r2 = await curseforge.search({ query: '', kind: 'mod', gameVersion: '1.21.4', loader: 'fabric' });
    ok('同一版本多加载器时优先选择匹配加载器', r2.hits.find((h) => h.id === '9002').fileId === 202 && r2.hits.find((h) => h.id === '9003') !== undefined);
    const rForge = await curseforge.search({ query: '', kind: 'mod', gameVersion: '1.21.4', loader: 'forge' });
    ok('Forge 版本选择 Forge 索引文件', rForge.hits.find((h) => h.id === '9002').fileId === 201);
    const rQuilt = await curseforge.search({ query: '', kind: 'mod', gameVersion: '1.21.4', loader: 'quilt' });
    ok('没有 Quilt 索引时不会误选 Forge/Fabric 文件', rQuilt.hits.find((h) => h.id === '9002').fileId === null);

    let err = '';
    try {
      await curseforge.installProject({ projectId: '9003', fileId: 301, kind: 'mod', gameDir, versionId: '1.20.1-Fabric', isolation: true, gameVersion: '1.20.1', loader: 'fabric' });
    } catch (e) { err = String(e.message || e); }
    ok('显式 fileId 不支持当前游戏版本时拒绝下载', /不支持 Minecraft 1\.20\.1/.test(err) && !downloads.includes('/old-forge.jar'));

    err = '';
    try {
      await curseforge.installProject({ projectId: '9003', fileId: 302, kind: 'mod', gameDir, versionId: '1.21.4-Fabric', isolation: true, gameVersion: '1.21.4', loader: 'fabric' });
    } catch (e) { err = String(e.message || e); }
    ok('显式 fileId 不兼容加载器时拒绝下载', /不兼容 fabric 加载器/.test(err) && !downloads.includes('/forge-only.jar'));

    err = '';
    try {
      await curseforge.installProject({ projectId: '9004', kind: 'mod', gameDir, versionId: '1.21.4-Fabric', isolation: true, gameVersion: '1.21.4', loader: 'fabric' });
    } catch (e) { err = String(e.message || e); }
    ok('自动挑文件无兼容版本时明确报错且不下载', /没有找到兼容 1\.21\.4 \/ fabric 的 CurseForge 文件/.test(err) && !downloads.includes('/forged-only.jar'));

    const r = await curseforge.installProject({
      projectId: '9005', kind: 'mod', gameDir, versionId: '1.21.4-Fabric', isolation: true, gameVersion: '1.21.4', loader: 'fabric',
    });
    const dest = path.join(gameDir, 'versions', '1.21.4-Fabric', 'mods', 'compat-fabric.jar');
    ok('自动挑文件只选当前版本+加载器的最新兼容文件并落到隔离目录', r.file === 'compat-fabric.jar' && fs.existsSync(dest) && fs.readFileSync(dest).equals(modPayload) && !downloads.includes('/newer-1.20.1-fabric.jar') && !downloads.includes('/compat-forge.jar'));

    const rServer = await curseforge.search({ query: '', kind: 'mod', gameVersion: '1.21.4', loader: 'fabric' });
    ok('搜索索引可正常预览文件名含 server 的 Mod 文件', rServer.hits.find((h) => h.id === '9006').fileId === 601);

    const rNamed = await curseforge.installProject({
      projectId: '9006', kind: 'mod', gameDir, versionId: '1.21.4-Fabric', isolation: true, gameVersion: '1.21.4', loader: 'fabric',
    });
    const namedDest = path.join(gameDir, 'versions', '1.21.4-Fabric', 'mods', 'servercore-1.2.0.jar');
    ok('文件名含 Server 的兼容 Mod 仍可自动挑选并下载', rNamed.file === 'servercore-1.2.0.jar' && fs.existsSync(namedDest) && fs.readFileSync(namedDest).equals(serverPayload));

    const packs = await curseforge.search({ query: '', kind: 'modpack', gameVersion: '1.21.4', loader: 'fabric' });
    ok('整合包搜索不会给不兼容项目伪造兼容文件，并会选出兼容 Fabric 项目', packs.hits.find((h) => h.id === '9100').fileId === null && packs.hits.find((h) => h.id === '9101').fileId === 801);

    err = '';
    try {
      await curseforge.installPackProject({ projectId: '9100', fileId: 701, gameDir, gameVersion: '1.21.4', loader: 'fabric' });
    } catch (e) { err = String(e.message || e); }
    ok('整合包显式旧文件不支持当前游戏版本时拒绝下载', /不支持 Minecraft 1\.21\.4/.test(err) && !downloads.includes('/old-forge-pack-1.0.zip'));

    err = '';
    try {
      await curseforge.pickPackFile({ projectId: '9101', fileId: 801, gameVersion: '1.21.4', loader: 'forge' });
    } catch (e) { err = String(e.message || e); }
    ok('整合包显式文件不兼容当前加载器时拒绝下载', /不兼容 forge 加载器/.test(err));

    err = '';
    try {
      await curseforge.pickPackFile({ projectId: '9100', gameVersion: '1.21.4', loader: 'fabric' });
    } catch (e) { err = String(e.message || e); }
    ok('整合包没有当前版本兼容文件时明确报错且不退回旧文件', /没有找到兼容 1\.21\.4 \/ fabric 的 CurseForge 文件/.test(err) && !downloads.includes('/old-forge-pack-1.0.zip'));

    const picked = await curseforge.pickPackFile({ projectId: '9102', gameVersion: '1.21.4', loader: 'fabric' });
    ok('整合包自动选文件只取当前版本+加载器，并跳过更新的服务端包', picked.id === 802 && picked.fileName === 'mixed-pack-1.0-fabric.zip');

    ok('整合包覆盖目录支持 manifest.overrides 自定义并拦截越界路径', curseforge.packOverridesPrefix({ overrides: 'overrides' }) === 'overrides/' && curseforge.packOverridesPrefix({ overrides: ' client-overrides\\cfg ' }) === 'client-overrides/cfg/' && curseforge.packOverridesPrefix({ overrides: '../outside' }) === 'overrides/' && curseforge.packOverridesPrefix({}) === 'overrides/');

    const leftovers = (dir) => fs.readdirSync(dir).filter((n) => n.startsWith('.spl-'));
    err = '';
    const failMods = path.join(gameDir, 'versions', '1.21.4-Fail', 'mods');
    try {
      await curseforge.installProject({ projectId: '9200', fileId: 1001, kind: 'mod', gameDir, versionId: '1.21.4-Fail', isolation: true, gameVersion: '1.21.4', loader: 'fabric' });
    } catch (e) { err = String(e.message || e); }
    ok('前置下载失败时明确报错且不留下已下载主 Mod', /安装前置失败/.test(err) && downloads.includes('/needs-dep.jar') && !fs.existsSync(path.join(failMods, 'needs-dep.jar')) && !fs.existsSync(path.join(failMods, 'broken-dep.jar')) && leftovers(failMods).length === 0);

    const oldMods = path.join(gameDir, 'versions', '1.21.4-Old', 'mods');
    fs.mkdirSync(oldMods, { recursive: true });
    fs.writeFileSync(path.join(oldMods, 'needs-dep.jar'), oldPayload);
    err = '';
    try {
      await curseforge.installProject({ projectId: '9200', fileId: 1001, kind: 'mod', gameDir, versionId: '1.21.4-Old', isolation: true, gameVersion: '1.21.4', loader: 'fabric' });
    } catch (e) { err = String(e.message || e); }
    ok('前置失败时回滚本次下载并保留安装前已有的同名主文件', /安装前置失败/.test(err) && fs.readFileSync(path.join(oldMods, 'needs-dep.jar')).equals(oldPayload) && !fs.existsSync(path.join(oldMods, 'broken-dep.jar')) && leftovers(oldMods).length === 0);

    const goodMods = path.join(gameDir, 'versions', '1.21.4-Good', 'mods');
    fs.mkdirSync(goodMods, { recursive: true });
    fs.writeFileSync(path.join(goodMods, 'good-main.jar'), oldPayload);
    const goodRes = await curseforge.installProject({ projectId: '9202', fileId: 1003, kind: 'mod', gameDir, versionId: '1.21.4-Good', isolation: true, gameVersion: '1.21.4', loader: 'fabric' });
    ok('主文件与前置均成功后整体替换旧主文件并清理暂存/备份', goodRes.file === 'good-main.jar' && fs.readFileSync(path.join(goodMods, 'good-main.jar')).equals(goodMainPayload) && fs.readFileSync(path.join(goodMods, 'good-dep.jar')).equals(goodDepPayload) && leftovers(goodMods).length === 0);

    const mainDownloadsBefore = downloads.filter((p) => p === '/good-main.jar').length;
    const depDownloadsBefore = downloads.filter((p) => p === '/good-dep.jar').length;
    await curseforge.installProject({ projectId: '9202', fileId: 1003, kind: 'mod', gameDir, versionId: '1.21.4-Good', isolation: true, gameVersion: '1.21.4', loader: 'fabric' });
    const mainDownloadsAfter = downloads.filter((p) => p === '/good-main.jar').length;
    const depDownloadsAfter = downloads.filter((p) => p === '/good-dep.jar').length;
    ok('已安装且校验一致的主 Mod 与前置再次安装时均复用本地文件，不重复下载', mainDownloadsAfter === mainDownloadsBefore && depDownloadsAfter === depDownloadsBefore && fs.readFileSync(path.join(goodMods, 'good-main.jar')).equals(goodMainPayload) && fs.readFileSync(path.join(goodMods, 'good-dep.jar')).equals(goodDepPayload));

    const goodDepDest = path.join(goodMods, 'good-dep.jar');
    fs.writeFileSync(goodDepDest, 'corrupted-dep');
    await curseforge.installProject({ projectId: '9202', fileId: 1003, kind: 'mod', gameDir, versionId: '1.21.4-Good', isolation: true, gameVersion: '1.21.4', loader: 'fabric' });
    ok('本地前置文件校验不一致时重新下载修复，主文件仍按校验复用',
      downloads.filter((p) => p === '/good-main.jar').length === mainDownloadsAfter
        && downloads.filter((p) => p === '/good-dep.jar').length === depDownloadsAfter + 1
        && fs.readFileSync(goodDepDest).equals(goodDepPayload) && leftovers(goodMods).length === 0);

    const metaFailMods = path.join(gameDir, 'versions', '1.21.4-MetaFail', 'mods');
    err = '';
    try {
      await curseforge.installProject({ projectId: '9203', fileId: 1005, kind: 'mod', gameDir, versionId: '1.21.4-MetaFail', isolation: true, gameVersion: '1.21.4', loader: 'fabric' });
    } catch (e) { err = String(e.message || e); }
    ok('必需前置元数据查询失败时明确报错并回滚主文件，不把缺前置的安装当成功',
      /获取前置失败：9299:9999/.test(err) && !fs.existsSync(path.join(metaFailMods, 'meta-fail-main.jar')) && leftovers(metaFailMods).length === 0);

    // 整合包预检、覆盖路径保护与失败回滚
    const metaManifest = { name: 'Meta Pack', minecraft: { version: '1.21.4' }, files: [], overrides: 'overrides' };
    const metaGame = path.join(root, 'pack-meta-game');
    const metaBase = seedBase(metaGame);
    const attackResults = [];
    for (let i = 0; i < 2; i++) {
      const placeholder = i === 0 ? 'overrides/aa/xx/Meta Pack.json' : 'overrides/aa/xx/META PACK.JSON';
      const attack = i === 0 ? 'overrides/aa/../Meta Pack.json' : 'overrides/aa/../META PACK.JSON';
      const packPath = path.join(root, `meta-attack-${i}.zip`);
      writeCfPack(packPath, metaManifest, [[placeholder, '{"hacked":true}']], [[placeholder, attack]]);
      let packErr = '';
      try {
        await curseforge.installPack({ key: 'k', filePath: packPath, name: 'Meta Pack', gameDir: metaGame, manifest: fakeManifest });
      } catch (e) { packErr = String(e.message || e); }
      const vdir = path.join(metaGame, 'versions', 'Meta Pack');
      attackResults.push({ packErr, exists: fs.existsSync(vdir) });
    }
    ok('CurseForge 覆盖路径经规范化或大小写变体都不能改写版本元数据，失败后清理整合包目录',
      attackResults.every((x) => /非法覆盖路径/.test(x.packErr) && !x.exists)
        && fs.readFileSync(path.join(metaBase, '1.21.4.json'), 'utf8').includes('release'));

    const preflightGame = path.join(root, 'pack-preflight-game');
    const preflightPack = path.join(root, 'preflight-attack.zip');
    writeCfPack(preflightPack, { ...metaManifest, name: 'Preflight Pack' }, [['overrides/aa/xx/Preflight Pack.json', 'bad']], [['overrides/aa/xx/Preflight Pack.json', 'overrides/aa/../Preflight Pack.json']]);
    const metaHitsBeforePreflight = baseMetaHits;
    let preflightErr = '';
    try {
      await curseforge.installPack({ key: 'k', filePath: preflightPack, name: 'Preflight Pack', gameDir: preflightGame, manifest: fakeManifest });
    } catch (e) { preflightErr = String(e.message || e); }
    ok('CurseForge 非法覆盖路径在安装基础版本前拦截，不请求版本清单也不创建任何版本目录',
      /非法覆盖路径/.test(preflightErr)
        && baseMetaHits === metaHitsBeforePreflight
        && !fs.existsSync(path.join(preflightGame, 'versions', '1.21.4'))
        && !fs.existsSync(path.join(preflightGame, 'versions', 'Preflight Pack')));

    const badMetaGame = path.join(root, 'pack-badmeta-game');
    const badMetaPack = path.join(root, 'badmeta-pack.zip');
    writeCfPack(badMetaPack, { name: 'Missing Mod Pack', minecraft: { version: '1.21.4' }, files: [{ projectID: 9399, fileID: 9998 }], overrides: 'overrides' });
    const metaHitsBeforeBadMeta = baseMetaHits;
    let badMetaErr = '';
    try {
      await curseforge.installPack({ key: 'k', filePath: badMetaPack, name: 'Missing Mod Pack', gameDir: badMetaGame, manifest: fakeManifest });
    } catch (e) { badMetaErr = String(e.message || e); }
    ok('整合包清单中的 Mod 元数据无效时在安装基础版本前失败，不下载底座',
      /404|不存在|请求失败/.test(badMetaErr)
        && baseMetaHits === metaHitsBeforeBadMeta
        && !fs.existsSync(path.join(badMetaGame, 'versions', '1.21.4'))
        && !fs.existsSync(path.join(badMetaGame, 'versions', 'Missing Mod Pack')));

    const conflictGame = path.join(root, 'pack-conflict-game');
    const conflictDir = path.join(conflictGame, 'versions', 'Conflict Pack');
    fs.mkdirSync(conflictDir, { recursive: true });
    fs.writeFileSync(path.join(conflictDir, 'Conflict Pack.json'), '{"id":"Conflict Pack"}');
    const conflictPack = path.join(root, 'conflict-pack.zip');
    writeCfPack(conflictPack, { name: 'Conflict Pack', minecraft: { version: '1.21.4' }, files: [], overrides: 'overrides' });
    const metaHitsBeforeConflict = baseMetaHits;
    let conflictErr = '';
    try {
      await curseforge.installPack({ key: 'k', filePath: conflictPack, name: 'Conflict Pack', gameDir: conflictGame, manifest: fakeManifest });
    } catch (e) { conflictErr = String(e.message || e); }
    ok('CurseForge 同名整合包已存在时在安装基础版本前拒绝，不改动已有版本也不下载底座',
      /整合包版本已存在/.test(conflictErr)
        && baseMetaHits === metaHitsBeforeConflict
        && !fs.existsSync(path.join(conflictGame, 'versions', '1.21.4'))
        && fs.readFileSync(path.join(conflictDir, 'Conflict Pack.json'), 'utf8') === '{"id":"Conflict Pack"}');

    const cleanupGame = path.join(root, 'pack-cleanup-game');
    const cleanupPack = path.join(root, 'cleanup-pack.zip');
    writeCfPack(cleanupPack, { name: 'Rollback Pack', minecraft: { version: '1.21.4' }, files: [{ projectID: 9300, fileID: 2001 }], overrides: 'overrides' });
    const metaHitsBeforeCleanup = baseMetaHits;
    let cleanupErr = '';
    try {
      await curseforge.installPack({ key: 'k', filePath: cleanupPack, name: 'Rollback Pack', gameDir: cleanupGame, manifest: fakeManifest });
    } catch (e) { cleanupErr = String(e.message || e); }
    ok('CurseForge 整合包 Mod 下载失败时清理本轮新建的基础版本与整合包目录，不留下半成品',
      /404|下载失败|请求失败/.test(cleanupErr)
        && baseMetaHits > metaHitsBeforeCleanup
        && !fs.existsSync(path.join(cleanupGame, 'versions', '1.21.4'))
        && !fs.existsSync(path.join(cleanupGame, 'versions', 'Rollback Pack')));

    const keepGame = path.join(root, 'pack-keep-game');
    const keepBase = seedBase(keepGame);
    let keepErr = '';
    try {
      await curseforge.installPack({ key: 'k', filePath: cleanupPack, name: 'Rollback Keep Base', gameDir: keepGame, manifest: fakeManifest });
    } catch (e) { keepErr = String(e.message || e); }
    ok('CurseForge 整合包下载失败时保留安装前已存在的基础版本，仅清理未完成的整合包目录',
      /404|下载失败|请求失败/.test(keepErr)
        && fs.existsSync(path.join(keepBase, '1.21.4.json'))
        && fs.existsSync(path.join(keepBase, '1.21.4.jar'))
        && !fs.existsSync(path.join(keepGame, 'versions', 'Rollback Keep Base')));

    const forgePackGame = path.join(root, 'pack-forge-java-game');
    seedBase(forgePackGame, '1.20.1');
    const forgePack = path.join(root, 'forge-java-pack.zip');
    writeCfPack(forgePack, {
      name: 'Legacy Forge Java Pack', minecraft: { version: '1.20.1', modLoaders: [{ id: 'forge-47.2.0', primary: true }] },
      files: [], overrides: 'overrides',
    });
    let forgeAsked = '';
    const forgeCallsBefore = forgeInstallCalls.length;
    const forgeRes = await curseforge.installPack({
      key: 'k', filePath: forgePack, gameDir: forgePackGame, manifest: fakeManifest,
      javaPath: '/fake/java25',
      resolveJava: async (mcVersion) => { forgeAsked = mcVersion; return '/fake/java17'; },
    });
    const forgeCall = forgeInstallCalls[forgeCallsBefore];
    ok('CurseForge Forge 整合包按基础游戏版本解析兼容 Java 并传给安装器，不使用固定的最高版本 Java',
      forgeAsked === '1.20.1' && !!forgeCall && forgeCall.javaPath === '/fake/java17'
        && forgeRes.parentId === '1.20.1-Forge 47.2.0'
        && fs.existsSync(path.join(forgePackGame, 'versions', 'Legacy Forge Java Pack', 'Legacy Forge Java Pack.json')));

    const goodPackGame = path.join(root, 'pack-good-game');
    const goodPackBase = seedBase(goodPackGame);
    const goodPack = path.join(root, 'good-pack.zip');
    writeCfPack(goodPack, {
      name: 'Good Pack', minecraft: { version: '1.21.4' },
      files: [{ projectID: 9301, fileID: 2002 }], overrides: 'overrides',
    }, [['overrides/config/a.txt', 'config-a'], ['overrides/config/sub/../b.txt', 'config-b']]);
    const packRes = await curseforge.installPack({ key: 'k', filePath: goodPack, name: 'Good Pack', gameDir: goodPackGame, manifest: fakeManifest });
    const goodDir = path.join(goodPackGame, 'versions', 'Good Pack');
    const goodJson = JSON.parse(fs.readFileSync(path.join(goodDir, 'Good Pack.json'), 'utf8'));
    const goodMeta = JSON.parse(fs.readFileSync(path.join(goodDir, '.pcl2_install.json'), 'utf8'));
    ok('CurseForge 整合包正常安装写入版本继承、Mod 与规范化覆盖文件',
      packRes.id === 'Good Pack'
        && goodJson.inheritsFrom === '1.21.4'
        && goodMeta.source === 'curseforge-pack'
        && fs.existsSync(path.join(goodPackBase, '1.21.4.json'))
        && fs.readFileSync(path.join(goodDir, 'mods', 'pack-mod.jar')).equals(packModPayload)
        && fs.readFileSync(path.join(goodDir, 'config', 'a.txt'), 'utf8') === 'config-a'
        && fs.readFileSync(path.join(goodDir, 'config', 'b.txt'), 'utf8') === 'config-b');

    console.log(`\nCurseForge 离线回归：${passed}/${passed} 通过`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e && e.stack ? e.stack : e);
  process.exit(1);
});

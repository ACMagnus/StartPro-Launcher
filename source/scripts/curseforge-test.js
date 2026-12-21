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

const modPayload = Buffer.from('offline-curseforge-fabric-mod');
const modSha1 = crypto.createHash('sha1').update(modPayload).digest('hex');
const serverPayload = Buffer.from('offline-curseforge-server-named-mod');
const serverSha1 = crypto.createHash('sha1').update(serverPayload).digest('hex');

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
};
const downloads = [];
function jsonResponse(obj) {
  return new Response(JSON.stringify(obj), { status: 200, headers: { 'Content-Type': 'application/json' } });
}
global.fetch = async (url) => {
  const u = new URL(String(url));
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
    if (u.pathname === '/compat-fabric.jar') {
      return new Response(modPayload, { status: 200, headers: { 'Content-Length': String(modPayload.length) } });
    }
    if (u.pathname === '/servercore-1.2.0.jar') {
      return new Response(serverPayload, { status: 200, headers: { 'Content-Length': String(serverPayload.length) } });
    }
    return new Response('x', { status: 200, headers: { 'Content-Length': '1' } });
  }
  throw new Error(`unexpected fetch: ${u}`);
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

    console.log(`\nCurseForge 离线回归：${passed}/${passed} 通过`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e && e.stack ? e.stack : e);
  process.exit(1);
});

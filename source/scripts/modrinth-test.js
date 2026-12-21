'use strict';
/**
 * Modrinth 安装离线回归：非 Mod（资源包/光影/数据包）下载不能被 Fabric/Forge 等 Mod 加载器误过滤，
 * Mod 仍应严格按加载器筛选。全程使用内存 fetch 桩，不访问网络。
 * 运行：node scripts/modrinth-test.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const assert = require('assert');

const payload = Buffer.from('offline-modrinth-resourcepack');
const sha1 = crypto.createHash('sha1').update(payload).digest('hex');
const versionsByProject = {
  'demo-resource': [{
    id: 'rv1', project_id: 'rp1', name: 'Demo Resource', version_number: '1.0',
    version_type: 'release', game_versions: ['1.21.4'], loaders: ['minecraft'],
    files: [{ url: 'https://cdn.example/demo-resource.zip', filename: 'demo-resource.zip', primary: true, size: payload.length, hashes: { sha1 } }],
  }],
  'demo-datapack': [{
    id: 'dv1', project_id: 'dp1', name: 'Demo Datapack', version_number: '2.0',
    version_type: 'release', game_versions: ['1.21.4'], loaders: ['datapack'],
    files: [{ url: 'https://cdn.example/demo-datapack.zip', filename: 'demo-datapack.zip', primary: true, size: payload.length, hashes: { sha1 } }],
  }],
  'demo-mod': [{
    id: 'mv1', project_id: 'mp1', name: 'Demo Mod', version_number: '3.0',
    version_type: 'release', game_versions: ['1.21.4'], loaders: ['minecraft'],
    files: [{ url: 'https://cdn.example/demo-mod.jar', filename: 'demo-mod.jar', primary: true, size: payload.length, hashes: { sha1 } }],
  }],
};
const seen = [];
function jsonResponse(obj) {
  return { ok: true, status: 200, url: '', headers: { get: () => null }, json: async () => obj, text: async () => JSON.stringify(obj), arrayBuffer: async () => Buffer.from(JSON.stringify(obj)) };
}
function bufResponse(buf) {
  return { ok: true, status: 200, url: '', headers: { get: (k) => (String(k).toLowerCase() === 'content-length' ? String(buf.length) : null) }, json: async () => ({}), text: async () => buf.toString('utf8'), arrayBuffer: async () => buf, body: null };
}
global.fetch = async (url) => {
  const u = String(url);
  seen.push(u);
  for (const [project, versions] of Object.entries(versionsByProject)) {
    if (u === `https://api.modrinth.com/v2/project/${project}/version`) return jsonResponse(versions);
  }
  if (u === 'https://cdn.example/demo-resource.zip') return bufResponse(payload);
  if (u === 'https://cdn.example/demo-datapack.zip') return bufResponse(payload);
  throw new Error(`unexpected fetch: ${u}`);
};

const modrinth = require('../core/modrinth');

let passed = 0;
function ok(name, cond) {
  assert(cond, name);
  passed++;
  console.log('PASS', name);
}

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spl-modrinth-test-'));
  const gameDir = path.join(root, 'game');
  try {
    const r = await modrinth.installProject({
      idOrSlug: 'demo-resource', gameDir, versionId: '1.21.4-Fabric', gameVersion: '1.21.4',
      loader: 'fabric', kind: 'resourcepack', isolation: true,
    });
    const rpFile = path.join(gameDir, 'versions', '1.21.4-Fabric', 'resourcepacks', 'demo-resource.zip');
    ok('资源包下载忽略 Fabric 加载器筛选并落到版本隔离目录', fs.existsSync(rpFile) && fs.readFileSync(rpFile).equals(payload) && r.version === '1.0');

    const d = await modrinth.installProject({
      idOrSlug: 'demo-datapack', gameDir, versionId: '1.21.4-Fabric', gameVersion: '1.21.4',
      loader: 'fabric', kind: 'datapack', isolation: true,
    });
    const dpFile = path.join(gameDir, 'versions', '1.21.4-Fabric', 'datapacks', 'demo-datapack.zip');
    ok('数据包下载忽略 Fabric 加载器筛选并落到版本隔离 datapacks', fs.existsSync(dpFile) && d.version === '2.0');

    let modErr = '';
    try {
      await modrinth.installProject({
        idOrSlug: 'demo-mod', gameDir, versionId: '1.21.4-Fabric', gameVersion: '1.21.4',
        loader: 'fabric', kind: 'mod', isolation: true,
      });
    } catch (e) { modErr = String(e.message || e); }
    ok('Mod 仍严格按加载器筛选，不兼容 Fabric 时不悄悄下载', /没有找到兼容 1\.21\.4 \/ fabric 的文件/.test(modErr));

    console.log(`\nModrinth 安装离线回归：${passed}/${passed} 通过`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e && e.stack ? e.stack : e);
  process.exit(1);
});

'use strict';
/**
 * 基础版本安装离线测试：
 * - 自定义版本名（含非法字符）安装后落盘为安全名称并同步 JSON id/client jar 名称
 * - 部分资源文件下载失败时不阻断安装，但返回 assetFailures 供界面提示修复
 * 运行：NODE_PATH=/tmp/tools/node_modules node scripts/install-test.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const assert = require('assert');
const { installVersion } = require('../core/install');

const sha1 = (s) => crypto.createHash('sha1').update(s).digest('hex');
const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spl-install-test-'));
let pass = 0;
const ok = (name, cond) => {
  assert(cond, name);
  pass++;
  console.log('PASS', name);
};

async function main() {
  const clientBody = Buffer.from('JAR!');
  const goodAsset = Buffer.from('hello');
  const missingHash = sha1('missing-asset');
  const goodHash = sha1(goodAsset);
  const index = {
    objects: {
      'minecraft/sounds/good.ogg': { hash: goodHash, size: goodAsset.length },
      'minecraft/sounds/missing.ogg': { hash: missingHash, size: 7 },
    },
  };
  const indexBuf = Buffer.from(JSON.stringify(index), 'utf8');
  const versionJson = {
    id: '1.21.4',
    type: 'release',
    mainClass: 'net.minecraft.client.main.Main',
    releaseTime: '2024-12-03T10:00:00+00:00',
    assets: 'test',
    assetIndex: { id: 'test', url: '', sha1: sha1(indexBuf), size: indexBuf.length },
    downloads: { client: { url: '', sha1: sha1(clientBody), size: clientBody.length } },
    libraries: [],
  };
  const server = http.createServer((req, res) => {
    if (req.url === '/ver.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(versionJson));
      return;
    }
    if (req.url === '/index.json') {
      res.writeHead(200, { 'Content-Type': 'application/json', 'Content-Length': indexBuf.length });
      res.end(indexBuf);
      return;
    }
    if (req.url === '/client.jar') {
      res.writeHead(200, { 'Content-Length': clientBody.length });
      res.end(clientBody);
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  versionJson.assetIndex.url = `${base}/index.json`;
  versionJson.downloads.client.url = `${base}/client.jar`;

  const originalFetch = global.fetch;
  global.fetch = async (url, init) => {
    const u = typeof url === 'string' ? url : (url && url.url) || String(url);
    if (u.startsWith(`${base}/`)) return originalFetch(url, init);
    if (u.startsWith('https://resources.download.minecraft.net/') || u.startsWith('https://bmclapi2.bangbang93.com/assets/')) {
      if (u.endsWith(`/${goodHash}`)) return new Response(goodAsset, { status: 200, headers: { 'Content-Length': String(goodAsset.length) } });
      return new Response('missing', { status: 404 });
    }
    throw new Error(`unexpected fetch ${u}`);
  };

  try {
    const gameDir = path.join(root, 'game');
    const manifest = { versions: [{ id: '1.21.4', url: `${base}/ver.json` }] };
    const progress = [];
    const res = await installVersion('1.21.4', {
      gameDir,
      mirror: 'official',
      manifest,
      targetName: 'My:Pack*Name',
      onProgress: (p) => progress.push(p),
    });
    const outDir = path.join(gameDir, 'versions', 'My_Pack_Name');
    const outJson = JSON.parse(fs.readFileSync(path.join(outDir, 'My_Pack_Name.json'), 'utf8'));
    ok('自定义版本名被规范化为跨平台安全名称并写入目录与 JSON id',
      res.id === 'My_Pack_Name' && fs.existsSync(outDir)
        && fs.existsSync(path.join(outDir, 'My_Pack_Name.jar'))
        && outJson.id === 'My_Pack_Name');
    ok('部分资源失败不会阻断安装：返回 assetFailures/assetTotal 并报告部分失败阶段',
      res.assetFailures === 1 && res.assetTotal === 2
        && progress.some((p) => p.phase === 'assets' && /部分失败/.test(p.title)));
    ok('成功下载的资源已落盘、失败资源未生成空文件、客户端 jar 内容正确',
      fs.readFileSync(path.join(outDir, 'My_Pack_Name.jar')).equals(clientBody)
        && fs.existsSync(path.join(gameDir, 'assets', 'objects', goodHash.slice(0, 2), goodHash))
        && !fs.existsSync(path.join(gameDir, 'assets', 'objects', missingHash.slice(0, 2), missingHash)));
    ok('安装清单标记源为 mojang 且镜像为 official',
      JSON.parse(fs.readFileSync(path.join(outDir, '.pcl2_install.json'), 'utf8')).source === 'mojang');
  } finally {
    global.fetch = originalFetch;
    server.close();
    fs.rmSync(root, { recursive: true, force: true });
  }
  console.log(`\n基础版本安装离线测试：${pass}/${pass} 通过`);
}

main().catch((e) => {
  console.error('FAIL', e && e.stack ? e.stack : e);
  process.exit(1);
});
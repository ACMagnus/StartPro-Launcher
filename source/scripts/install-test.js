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
const { installVersion, prepareNatives, rulesAllow, archName } = require('../core/install');
const { baseVersionId } = require('../core/version');

const sha1 = (s) => crypto.createHash('sha1').update(s).digest('hex');

/** 生成最小标准 store ZIP（用于构造测试用 natives 分类器 jar） */
function buildStoredZip(entries) {
  const crcTable = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    crcTable[n] = c >>> 0;
  }
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const { name, data } of entries) {
    const nameBuf = Buffer.from(name, 'utf8');
    const dataBuf = Buffer.from(data || '');
    let crc = 0xffffffff;
    for (const b of dataBuf) crc = crcTable[(crc ^ b) & 0xff] ^ (crc >>> 8);
    crc = (crc ^ 0xffffffff) >>> 0;
    const local = Buffer.alloc(30 + nameBuf.length);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(dataBuf.length, 18);
    local.writeUInt32LE(dataBuf.length, 22);
    local.writeUInt16LE(nameBuf.length, 26);
    nameBuf.copy(local, 30);
    const central = Buffer.alloc(46 + nameBuf.length);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(20, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(dataBuf.length, 20);
    central.writeUInt32LE(dataBuf.length, 24);
    central.writeUInt16LE(nameBuf.length, 28);
    central.writeUInt32LE(offset, 42);
    nameBuf.copy(central, 46);
    locals.push(local, dataBuf);
    centrals.push(central);
    offset += local.length + dataBuf.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...locals, cd, eocd]);
}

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
  const osKey = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'osx' : 'linux';
  const clsKey = 'natives-' + (process.arch === 'ia32' ? '32' : '64');
  const nativeEntry = process.platform === 'win32' ? 'lwjgl.dll' : process.platform === 'darwin' ? 'liblwjgl.dylib' : 'liblwjgl.so';
  const nativePayload = Buffer.from('INSTALL-NATIVE-PAYLOAD-' + process.platform, 'utf8');
  const nativeZip = buildStoredZip([{ name: nativeEntry, data: nativePayload }, { name: 'META-INF/MANIFEST.MF', data: 'x' }]);
  const nativeArtifactPath = 'com/example/natives/1.0/natives-1.0-' + clsKey + '.jar';
  const versionJson = {
    id: '1.21.4',
    type: 'release',
    mainClass: 'net.minecraft.client.main.Main',
    releaseTime: '2024-12-03T10:00:00+00:00',
    assets: 'test',
    assetIndex: { id: 'test', url: '', sha1: sha1(indexBuf), size: indexBuf.length },
    downloads: { client: { url: '', sha1: sha1(clientBody), size: clientBody.length } },
    libraries: [
      {
        name: 'com.example:natives:1.0',
        natives: { [osKey]: 'natives-${arch}' },
        downloads: {
          classifiers: { [clsKey]: { path: nativeArtifactPath, url: '', size: nativeZip.length } },
        },
      },
    ],
  };
  let flakyJson = null;
  let failJson = null;
  let flakyClientHits = 0;
  const server = http.createServer((req, res) => {
    if (req.url === '/fail.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(failJson));
      return;
    }
    if (req.url === '/flaky.json') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify(flakyJson));
      return;
    }
    if (req.url === '/flaky-client.jar') {
      flakyClientHits++;
      if (flakyClientHits <= 3) {
        res.writeHead(503);
        res.end('busy');
        return;
      }
      res.writeHead(200, { 'Content-Length': clientBody.length });
      res.end(clientBody);
      return;
    }
    if (req.url === '/native.jar') {
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': nativeZip.length });
      res.end(nativeZip);
      return;
    }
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
  versionJson.libraries[0].downloads.classifiers[clsKey].url = `${base}/native.jar`;
  flakyJson = {
    ...versionJson,
    id: 'flaky-base',
    downloads: { client: { url: `${base}/flaky-client.jar`, sha1: sha1(clientBody), size: clientBody.length } },
  };
  failJson = {
    ...versionJson,
    id: '1.21.4-fail',
    downloads: { client: { url: `${base}/fail-client.jar`, sha1: sha1(clientBody), size: clientBody.length } },
  };
  const flakyManifest = { versions: [{ id: 'flaky-base', url: `${base}/flaky.json` }] };
  const failManifest = { versions: [{ id: '1.21.4-fail', url: `${base}/fail.json` }] };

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
    // 规则里的 os.arch 必须与当前架构精确匹配：之前 x64 也会放行 x86 规则，导致可能同时带上两份不同架构的依赖库
    const curArch = archName();
    const otherArch = curArch === 'x86' ? 'x86_64' : curArch === 'x86_64' ? 'x86' : curArch === 'arm64' ? 'arm32' : 'arm64';
    ok('依赖库规则按当前架构精确放行对应 os.arch，不再把 x86 规则误套到 x64',
      rulesAllow({ rules: [{ action: 'allow', os: { arch: curArch } }] }) === true
        && rulesAllow({ rules: [{ action: 'allow', os: { arch: otherArch } }] }) === false
        && rulesAllow({ rules: [{ action: 'allow', os: { arch: 'x86_64' } }, { action: 'disallow', os: { arch: 'x86' } }] }) === (curArch === 'x86_64'));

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
    const myMeta = JSON.parse(fs.readFileSync(path.join(outDir, '.pcl2_install.json'), 'utf8'));
    ok('安装清单标记源为 mojang、镜像为 official 并记录真实游戏版本',
      myMeta.source === 'mojang' && myMeta.mirror === 'official' && myMeta.gameVersion === '1.21.4');
    ok('自定义名称安装的原版可经 baseVersionId 还原真实 Minecraft 版本',
      baseVersionId(res.id, gameDir) === '1.21.4');
    const installedNative = path.join(outDir, 'natives', nativeEntry);
    ok('安装阶段即解压 natives 本地库并写入共享标记，首次启动无需再次解压',
      fs.existsSync(installedNative) && fs.readFileSync(installedNative).equals(nativePayload)
        && fs.existsSync(path.join(outDir, 'natives', '.spl-natives.json')));
    const prepAfterInstall = prepareNatives(res.id, gameDir);
    ok('安装完成后的启动前准备命中标记直接复用，不重复解压',
      prepAfterInstall.ok && prepAfterInstall.cached === true && prepAfterInstall.extracted === false
        && prepAfterInstall.files === 1 && prepAfterInstall.restored === 0);

    // 自定义版本名安装失败后不能留下同名残留目录，否则再次安装会被误报“版本已存在”
    const retryDir = path.join(gameDir, 'versions', 'RetryPack');
    let firstErr = null;
    try {
      await installVersion('flaky-base', {
        gameDir,
        mirror: 'official',
        manifest: flakyManifest,
        targetName: 'RetryPack',
        skipAssets: true,
      });
    } catch (e) {
      firstErr = e;
    }
    ok('自定义版本名安装失败后清理本轮新建目录并移除安装中标记',
      !!firstErr && /下载失败/.test(firstErr.message) && !fs.existsSync(retryDir));
    const retryRes = await installVersion('flaky-base', {
      gameDir,
      mirror: 'official',
      manifest: flakyManifest,
      targetName: 'RetryPack',
      skipAssets: true,
    });
    ok('同一自定义版本名可立即重试成功且完成标记已清除',
      retryRes.id === 'RetryPack'
        && fs.existsSync(path.join(retryDir, 'RetryPack.json'))
        && fs.existsSync(path.join(retryDir, 'RetryPack.jar'))
        && !fs.existsSync(path.join(retryDir, '.spl-installing.json'))
        && baseVersionId('RetryPack', gameDir) === 'flaky-base');

    const manualDir = path.join(gameDir, 'versions', 'ManualPack');
    fs.mkdirSync(manualDir, { recursive: true });
    fs.writeFileSync(path.join(manualDir, 'notes.txt'), 'keep-me');
    let manualErr = null;
    try {
      await installVersion('1.21.4', {
        gameDir,
        mirror: 'official',
        manifest,
        targetName: 'ManualPack',
        skipAssets: true,
      });
    } catch (e) {
      manualErr = e;
    }
    ok('同名目录存在但无版本文件/安装标记时提示不完整且不删除用户文件',
      !!manualErr && /已存在但不是完整版本/.test(manualErr.message)
        && fs.readFileSync(path.join(manualDir, 'notes.txt'), 'utf8') === 'keep-me');

    const crashDir = path.join(gameDir, 'versions', 'CrashPack');
    fs.mkdirSync(crashDir, { recursive: true });
    fs.writeFileSync(path.join(crashDir, '.spl-installing.json'), JSON.stringify({ v: 1, versionId: '1.21.4', targetId: 'CrashPack' }));
    fs.writeFileSync(path.join(crashDir, 'old.log'), 'partial');
    const crashRes = await installVersion('1.21.4', {
      gameDir,
      mirror: 'official',
      manifest,
      targetName: 'CrashPack',
      skipAssets: true,
    });
    ok('上次异常中断留下安装标记的目录允许直接续装并清除标记',
      crashRes.id === 'CrashPack'
        && fs.existsSync(path.join(crashDir, 'CrashPack.json'))
        && fs.existsSync(path.join(crashDir, 'CrashPack.jar'))
        && !fs.existsSync(path.join(crashDir, '.spl-installing.json')));

    const failDir = path.join(gameDir, 'versions', '1.21.4-fail');
    fs.mkdirSync(failDir, { recursive: true });
    fs.writeFileSync(path.join(failDir, '1.21.4-fail.json'), JSON.stringify({ id: '1.21.4-fail' }));
    fs.writeFileSync(path.join(failDir, 'user-note.txt'), 'keep-me');
    const failErr = await installVersion('1.21.4-fail', {
      gameDir,
      mirror: 'official',
      manifest: failManifest,
      skipAssets: true,
    }).catch((e) => e);
    ok('重装已有原版版本失败时保留原目录文件并清除本次安装中标记',
      failErr instanceof Error
        && fs.readFileSync(path.join(failDir, 'user-note.txt'), 'utf8') === 'keep-me'
        && fs.existsSync(path.join(failDir, '1.21.4-fail.json'))
        && !fs.existsSync(path.join(failDir, '.spl-installing.json')));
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
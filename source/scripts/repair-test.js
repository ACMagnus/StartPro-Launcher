'use strict';
/**
 * 版本修复回归：客户端 jar 缺失、0 字节或大小不符时必须重新补全；沿 inheritsFrom 修正底座 jar；
 * 无官方清单的自建版本不被体积阈值误判。使用本机临时 HTTP 服务模拟下载源。
 * 运行：node scripts/repair-test.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const assert = require('assert');
const { repairVersion, clientJarTarget } = require('../core/repair');
const { checkLaunchFiles } = require('../core/launch');

const payload = Buffer.from('REAL-CLIENT-JAR-PAYLOAD-0123456789', 'utf8');
const payloadSha1 = crypto.createHash('sha1').update(payload).digest('hex');

let passed = 0;
function ok(name, cond) {
  assert(cond, name);
  passed++;
  console.log('PASS', name);
}

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spl-repair-test-'));
  let requests = 0;
  const server = http.createServer((req, res) => {
    if (req.url === '/client.jar') {
      requests++;
      res.writeHead(200, { 'Content-Length': String(payload.length) });
      res.end(payload);
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const writeJson = (gameDir, id, obj) => {
    const dir = path.join(gameDir, 'versions', id);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify(obj, null, 2));
    return dir;
  };
  const clientMeta = () => ({ url: `${base}/client.jar`, sha1: payloadSha1, size: payload.length });

  try {
    // 1. 客户端 jar 完全缺失
    const game1 = path.join(root, 'game1');
    const v1 = writeJson(game1, '1.19.2', {
      id: '1.19.2', type: 'release', mainClass: 'net.minecraft.client.main.Main', libraries: [], downloads: { client: clientMeta() },
    });
    const t1 = clientJarTarget('1.19.2', game1);
    ok('客户端 jar 缺失时指向底座目录并携带官方清单',
      !t1.ok && t1.path === path.join(v1, '1.19.2.jar') && t1.client && t1.client.sha1 === payloadSha1);
    const c1 = checkLaunchFiles('1.19.2', game1);
    ok('启动前完整性检查标记缺失客户端 jar', !c1.ok && c1.missingClient === true && c1.missingLibraries.length === 0);
    const r1 = await repairVersion('1.19.2', { gameDir: game1, mirror: 'official' });
    ok('修复流程补全缺失的客户端 jar 并计数',
      r1.fixed.client === 1 && r1.totalFixed === 1 && r1.errors.length === 0 && requests === 1
      && fs.readFileSync(path.join(v1, '1.19.2.jar')).equals(payload));
    const c1After = checkLaunchFiles('1.19.2', game1);
    ok('补全后启动前完整性检查通过', c1After.ok && c1After.missingClient === false);
    const r1Again = await repairVersion('1.19.2', { gameDir: game1, mirror: 'official' });
    ok('完整 jar 再次检查不重复下载', r1Again.fixed.client === 0 && r1Again.totalFixed === 0 && requests === 1);

    // 2. 0 字节与截断 jar 都不能被当作完整
    fs.writeFileSync(path.join(v1, '1.19.2.jar'), '');
    const cEmpty = checkLaunchFiles('1.19.2', game1);
    ok('0 字节客户端 jar 被启动前检查拦下', !cEmpty.ok && cEmpty.missingClient === true);
    const tEmpty = clientJarTarget('1.19.2', game1);
    ok('0 字节客户端 jar 不再被判断为完整', !tEmpty.ok && tEmpty.path === path.join(v1, '1.19.2.jar'));
    const rEmpty = await repairVersion('1.19.2', { gameDir: game1, mirror: 'official' });
    ok('0 字节客户端 jar 被重新下载修复',
      rEmpty.fixed.client === 1 && requests === 2 && fs.readFileSync(path.join(v1, '1.19.2.jar')).equals(payload));

    fs.writeFileSync(path.join(v1, '1.19.2.jar'), payload.subarray(0, 7));
    const cTrunc = checkLaunchFiles('1.19.2', game1);
    ok('启动前检查仍允许非空 jar（大小不符交给修复流程）', cTrunc.ok === true);
    const tTrunc = clientJarTarget('1.19.2', game1);
    ok('截断客户端 jar 的大小与官方清单不符会被识别', !tTrunc.ok && tTrunc.client && tTrunc.client.size === payload.length);
    const rTrunc = await repairVersion('1.19.2', { gameDir: game1, mirror: 'official' });
    ok('截断客户端 jar 被重新下载并恢复完整内容',
      rTrunc.fixed.client === 1 && requests === 3 && fs.readFileSync(path.join(v1, '1.19.2.jar')).equals(payload));

    // 3. 继承版本（Fabric/Forge）自身没有 jar，底座 jar 截断时修复底座
    const game2 = path.join(root, 'game2');
    const baseDir = writeJson(game2, '1.19.2', {
      id: '1.19.2', type: 'release', mainClass: 'net.minecraft.client.main.Main', libraries: [], downloads: { client: clientMeta() },
    });
    fs.writeFileSync(path.join(baseDir, '1.19.2.jar'), 'bad');
    const childId = '1.19.2-Fabric 0.15.0';
    writeJson(game2, childId, { id: childId, inheritsFrom: '1.19.2', type: 'fabric', mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient', libraries: [] });
    const tChild = clientJarTarget(childId, game2);
    ok('继承版本会回溯到底座客户端 jar 并识别截断',
      !tChild.ok && tChild.path === path.join(baseDir, '1.19.2.jar') && tChild.client && tChild.client.size === payload.length);
    const rChild = await repairVersion(childId, { gameDir: game2, mirror: 'official' });
    ok('修复继承版本时补全的是底座 jar 且子版本启动前检查随后通过',
      rChild.fixed.client === 1 && requests === 4 && fs.readFileSync(path.join(baseDir, '1.19.2.jar')).equals(payload)
      && checkLaunchFiles(childId, game2).ok === true);

    // 4. 无官方清单的自建版本：非空 jar 视为完整，空 jar 不被下载流程误判为可下载
    const game3 = path.join(root, 'game3');
    const customDir = writeJson(game3, 'MyPack', {
      id: 'MyPack', type: 'release', mainClass: 'net.minecraft.client.main.Main', libraries: [],
    });
    fs.writeFileSync(path.join(customDir, 'MyPack.jar'), 'tiny');
    const tCustomGood = clientJarTarget('MyPack', game3);
    ok('无官方清单的自建版本不按固定体积阈值误判小 jar', tCustomGood.ok && tCustomGood.path === path.join(customDir, 'MyPack.jar'));
    fs.writeFileSync(path.join(customDir, 'MyPack.jar'), '');
    const tCustomEmpty = clientJarTarget('MyPack', game3);
    ok('无官方清单的空 jar 被标记为未完成且不尝试下载', !tCustomEmpty.ok && !tCustomEmpty.client);
    const rCustom = await repairVersion('MyPack', { gameDir: game3, mirror: 'official' });
    ok('无官方清单的空 jar 修复不报错也不发起无效请求', rCustom.fixed.client === 0 && requests === 4);

    console.log(`\n全部通过：${passed} 项`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error('FAIL', e && e.stack ? e.stack : e);
  process.exit(1);
});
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
const { checkLaunchFiles, resolveClientJar } = require('../core/launch');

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
    ok('截断的客户端 jar 被启动前检查直接拦下', cTrunc.ok === false && cTrunc.missingClient === true);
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

    // 5. 继承版本已有独立且有效的客户端 jar（与底座官方大小不同）：直接复用，不再额外下载底座
    const game4 = path.join(root, 'game4');
    writeJson(game4, '1.19.2', {
      id: '1.19.2', type: 'release', mainClass: 'net.minecraft.client.main.Main', libraries: [], downloads: { client: clientMeta() },
    });
    const child4 = '1.19.2-Fabric 0.15.0';
    const childDir4 = writeJson(game4, child4, { id: child4, inheritsFrom: '1.19.2', type: 'fabric', mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient', libraries: [] });
    const childJar4 = path.join(childDir4, `${child4}.jar`);
    const validZip = Buffer.alloc(22);
    validZip.writeUInt32LE(0x06054b50, 0); // 最小合法空 ZIP 的 EOCD，用来模拟独立修改版客户端 jar
    fs.writeFileSync(childJar4, validZip);
    const tChild4 = clientJarTarget(child4, game4);
    ok('继承版本独立且有效的客户端 jar 被直接复用，不因与底座大小不同而额外下载底座',
      tChild4.ok && tChild4.path === childJar4 && tChild4.client && tChild4.client.size === payload.length
        && resolveClientJar(child4, game4) === childJar4);
    const rChild4 = await repairVersion(child4, { gameDir: game4, mirror: 'official' });
    ok('继承版本独立有效客户端 jar 不触发底座 jar 下载',
      rChild4.fixed.client === 0 && rChild4.totalFixed === 0 && requests === 4
        && !fs.existsSync(path.join(game4, 'versions', '1.19.2', '1.19.2.jar')) && checkLaunchFiles(child4, game4).ok === true);

    // 6. 继承版本子目录遗留 0 字节 jar：启动回退到底座，修复补全底座而不是误判已完整
    const game5 = path.join(root, 'game5');
    const baseDir5 = writeJson(game5, '1.19.2', {
      id: '1.19.2', type: 'release', mainClass: 'net.minecraft.client.main.Main', libraries: [], downloads: { client: clientMeta() },
    });
    const child5 = '1.19.2-Fabric 0.15.0';
    const childDir5 = writeJson(game5, child5, { id: child5, inheritsFrom: '1.19.2', type: 'fabric', mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient', libraries: [] });
    const childJar5 = path.join(childDir5, `${child5}.jar`);
    fs.writeFileSync(childJar5, '');
    const baseJar5 = path.join(baseDir5, '1.19.2.jar');
    const cChild5Before = checkLaunchFiles(child5, game5);
    const tChild5 = clientJarTarget(child5, game5);
    ok('子版本 0 字节 jar 不遮蔽底座：启动前检查判缺失且修复目标指向底座 jar',
      cChild5Before.ok === false && cChild5Before.missingClient === true && resolveClientJar(child5, game5) === null
        && !tChild5.ok && tChild5.path === baseJar5 && tChild5.client && tChild5.client.size === payload.length);
    const rChild5 = await repairVersion(child5, { gameDir: game5, mirror: 'official' });
    const cChild5After = checkLaunchFiles(child5, game5);
    ok('子版本 0 字节 jar 存在时修复补全底座 jar，随后启动检查通过并使用底座 jar',
      rChild5.fixed.client === 1 && requests === 5 && fs.readFileSync(baseJar5).equals(payload)
        && fs.statSync(childJar5).size === 0 && cChild5After.ok === true && resolveClientJar(child5, game5) === baseJar5);

    // 7. 子版本残留截断的非空 jar、底座完整：启动直接使用底座，不再误判为缺少客户端
    const game6 = path.join(root, 'game6');
    const baseDir6 = writeJson(game6, '1.19.2', {
      id: '1.19.2', type: 'release', mainClass: 'net.minecraft.client.main.Main', libraries: [], downloads: { client: clientMeta() },
    });
    const baseJar6 = path.join(baseDir6, '1.19.2.jar');
    fs.writeFileSync(baseJar6, payload);
    const child6 = '1.19.2-Fabric 0.15.0';
    const childDir6 = writeJson(game6, child6, { id: child6, inheritsFrom: '1.19.2', type: 'fabric', mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient', libraries: [] });
    fs.writeFileSync(path.join(childDir6, `${child6}.jar`), 'bad');
    const tChild6 = clientJarTarget(child6, game6);
    ok('子版本残留截断 jar 时跳过残片并复用完整底座 jar',
      resolveClientJar(child6, game6) === baseJar6 && checkLaunchFiles(child6, game6).ok === true
        && tChild6.ok && tChild6.path === baseJar6);
    const rChild6 = await repairVersion(child6, { gameDir: game6, mirror: 'official' });
    ok('跳过损坏子 jar 使用完整底座时不产生额外下载', rChild6.fixed.client === 0 && requests === 5);

    console.log(`\n全部通过：${passed} 项`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error('FAIL', e && e.stack ? e.stack : e);
  process.exit(1);
});
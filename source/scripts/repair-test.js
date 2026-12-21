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
const { checkLaunchFiles, resolveClientJar, prepareNatives } = require('../core/launch');
const { isZipFile } = require('../core/clientjar');

const payload = Buffer.from('REAL-CLIENT-JAR-PAYLOAD-0123456789', 'utf8');
const payloadSha1 = crypto.createHash('sha1').update(payload).digest('hex');

/** 生成一个结构合规的最小标准 ZIP（含正确 CRC，供 ZIP 校验与 adm-zip 解压测试使用） */
function buildZip(entries) {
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
    local.writeUInt16LE(0, 8);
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

let passed = 0;
function ok(name, cond) {
  assert(cond, name);
  passed++;
  console.log('PASS', name);
}

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spl-repair-test-'));
  let requests = 0;
  let nativeRequests = 0;
  const osKey = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'osx' : 'linux';
  const clsKey = 'natives-' + (process.arch === 'ia32' ? '32' : '64');
  const nativeEntry = process.platform === 'win32' ? 'lwjgl.dll' : process.platform === 'darwin' ? 'liblwjgl.dylib' : 'liblwjgl.so';
  const nativePayload = Buffer.from('REPAIR-NATIVE-PAYLOAD-' + process.platform, 'utf8');
  const nativeZip = buildZip([{ name: nativeEntry, data: nativePayload }, { name: 'META-INF/MANIFEST.MF', data: 'x' }]);
  const nativeArtifactPath = 'com/example/natives/1.0/natives-1.0-' + clsKey + '.jar';
  const server = http.createServer((req, res) => {
    if (req.url === '/client.jar') {
      requests++;
      res.writeHead(200, { 'Content-Length': String(payload.length) });
      res.end(payload);
      return;
    }
    if (req.url === '/native.jar') {
      nativeRequests++;
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': String(nativeZip.length) });
      res.end(nativeZip);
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

    // 8. ZIP 校验加固：合规多条目 ZIP 与空 ZIP 通过，伪造 EOCD 尾部/随机损坏数据被拒绝
    const zipDir = path.join(root, 'zip-check');
    fs.mkdirSync(zipDir, { recursive: true });
    const goodZip = buildZip([
      { name: 'META-INF/MANIFEST.MF', data: 'Manifest-Version: 1.0\r\n\r\n' },
      { name: 'net/minecraft/client/main/Main.class', data: Buffer.from([0xca, 0xfe, 0xba, 0xbe, 1, 2, 3]) },
    ]);
    const goodZipFile = path.join(zipDir, 'good.zip');
    fs.writeFileSync(goodZipFile, goodZip);
    const emptyZip = Buffer.alloc(22);
    emptyZip.writeUInt32LE(0x06054b50, 0);
    const emptyZipFile = path.join(zipDir, 'empty.zip');
    fs.writeFileSync(emptyZipFile, emptyZip);
    const fakeTail = Buffer.concat([Buffer.alloc(128, 0x41), emptyZip]);
    const fakeTailFile = path.join(zipDir, 'fake-tail.zip');
    fs.writeFileSync(fakeTailFile, fakeTail);
    ok(
      '结构合规的多条目 ZIP 与标准空 ZIP 通过校验，伪造 EOCD 尾部被拒绝',
      isZipFile(goodZipFile, goodZip.length) && isZipFile(emptyZipFile, 22)
        && !isZipFile(fakeTailFile, fakeTail.length)
    );

    // 9. 截断 ZIP、损坏中央目录签名、EOCD 条目数不匹配均被拒绝
    const truncatedFile = path.join(zipDir, 'truncated.zip');
    fs.writeFileSync(truncatedFile, goodZip.subarray(0, goodZip.length - 7));
    const eocdPos = goodZip.length - 22;
    const cdOffset = goodZip.readUInt32LE(eocdPos + 16);
    const badCdSig = Buffer.from(goodZip);
    badCdSig[cdOffset] = 0;
    const badCdSigFile = path.join(zipDir, 'bad-cd-sig.zip');
    fs.writeFileSync(badCdSigFile, badCdSig);
    const badCount = Buffer.from(goodZip);
    badCount.writeUInt16LE(3, eocdPos + 8);
    badCount.writeUInt16LE(3, eocdPos + 10);
    const badCountFile = path.join(zipDir, 'bad-count.zip');
    fs.writeFileSync(badCountFile, badCount);
    ok(
      '截断 ZIP、损坏中央目录签名与错误条目数均被拒绝',
      !isZipFile(truncatedFile, fs.statSync(truncatedFile).size) && !isZipFile(badCdSigFile, badCdSig.length)
        && !isZipFile(badCountFile, badCount.length)
    );

    // 9.5 三条目 ZIP 中间条目的本地文件头损坏也必须被拒绝（不能只核对首尾条目）
    const threeZip = buildZip([
      { name: 'a.txt', data: 'alpha' },
      { name: 'b.txt', data: 'bravo' },
      { name: 'c.txt', data: 'charlie' },
    ]);
    const threeGoodFile = path.join(zipDir, 'three-good.zip');
    fs.writeFileSync(threeGoodFile, threeZip);
    const threeEocdPos = threeZip.length - 22;
    const threeCdOffset = threeZip.readUInt32LE(threeEocdPos + 16);
    let threeCdPos = threeCdOffset;
    const threeLocals = [];
    for (let i = 0; i < 3; i++) {
      threeLocals.push(threeZip.readUInt32LE(threeCdPos + 42));
      threeCdPos += 46 + threeZip.readUInt16LE(threeCdPos + 28) + threeZip.readUInt16LE(threeCdPos + 30) + threeZip.readUInt16LE(threeCdPos + 32);
    }
    const badMiddleLocal = Buffer.from(threeZip);
    badMiddleLocal.writeUInt32LE(0, threeLocals[1]);
    const badMiddleLocalFile = path.join(zipDir, 'bad-middle-local.zip');
    fs.writeFileSync(badMiddleLocalFile, badMiddleLocal);
    const badLocalBounds = Buffer.from(threeZip);
    badLocalBounds.writeUInt16LE(0xffff, threeLocals[1] + 26);
    const badLocalBoundsFile = path.join(zipDir, 'bad-local-bounds.zip');
    fs.writeFileSync(badLocalBoundsFile, badLocalBounds);
    ok(
      '三条目 ZIP 通过校验；中间条目本地文件头签名损坏或文件名长度越界会被拒绝',
      isZipFile(threeGoodFile, threeZip.length)
        && !isZipFile(badMiddleLocalFile, badMiddleLocal.length)
        && !isZipFile(badLocalBoundsFile, badLocalBounds.length)
    );

    // 10. 子版本伪造 EOCD 尾部的残片不能冒充独立 jar：回退底座并在修复时补全底座
    const game7 = path.join(root, 'game7');
    const baseDir7 = writeJson(game7, '1.19.2', {
      id: '1.19.2', type: 'release', mainClass: 'net.minecraft.client.main.Main', libraries: [], downloads: { client: clientMeta() },
    });
    const baseJar7 = path.join(baseDir7, '1.19.2.jar');
    const child7 = '1.19.2-Fabric 0.15.0';
    const childDir7 = writeJson(game7, child7, { id: child7, inheritsFrom: '1.19.2', type: 'fabric', mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient', libraries: [] });
    const childJar7 = path.join(childDir7, `${child7}.jar`);
    fs.writeFileSync(childJar7, fakeTail);
    const cChild7Before = checkLaunchFiles(child7, game7);
    const tChild7 = clientJarTarget(child7, game7);
    ok(
      '子版本伪造 EOCD 尾部残片不被当作有效独立 jar，仍指向待补全的底座 jar',
      cChild7Before.ok === false && cChild7Before.missingClient === true && resolveClientJar(child7, game7) === null
        && !tChild7.ok && tChild7.path === baseJar7
    );
    const rChild7 = await repairVersion(child7, { gameDir: game7, mirror: 'official' });
    ok(
      '伪造尾部残片存在时修复补全底座 jar，启动检查随后通过与底座复用',
      rChild7.fixed.client === 1 && requests === 6 && fs.readFileSync(baseJar7).equals(payload)
        && checkLaunchFiles(child7, game7).ok === true && resolveClientJar(child7, game7) === baseJar7
        && fs.readFileSync(childJar7).equals(fakeTail)
    );

    // 11. 子版本真实多条目独立 jar（大小与底座不同）仍被正确复用，不误触发底座下载
    const game8 = path.join(root, 'game8');
    writeJson(game8, '1.19.2', {
      id: '1.19.2', type: 'release', mainClass: 'net.minecraft.client.main.Main', libraries: [], downloads: { client: clientMeta() },
    });
    const child8 = '1.19.2-Fabric 0.15.0';
    const childDir8 = writeJson(game8, child8, { id: child8, inheritsFrom: '1.19.2', type: 'fabric', mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient', libraries: [] });
    const childJar8 = path.join(childDir8, `${child8}.jar`);
    fs.writeFileSync(childJar8, goodZip);
    const tChild8 = clientJarTarget(child8, game8);
    const rChild8 = await repairVersion(child8, { gameDir: game8, mirror: 'official' });
    ok(
      '子版本结构合规的多条目独立 jar 被直接复用且不触发额外下载',
      tChild8.ok && tChild8.path === childJar8 && resolveClientJar(child8, game8) === childJar8
        && checkLaunchFiles(child8, game8).ok === true && rChild8.fixed.client === 0 && requests === 6
        && !fs.existsSync(path.join(game8, 'versions', '1.19.2', '1.19.2.jar'))
    );

    // 12. 修复流程与安装/启动共用 natives 准备与标记：分类器 jar 未丢失但 natives 目录缺失也能补回；
    //     分类器 jar 缺失时补下载后统一解压，随后启动准备直接命中标记不重复解压
    const nativeVersionJson = (baseUrl) => ({
      id: '1.8.9',
      type: 'release',
      mainClass: 'net.minecraft.client.main.Main',
      assets: 'legacy',
      assetIndex: { id: 'legacy' },
      libraries: [
        {
          name: 'com.example:natives:1.0',
          natives: { [osKey]: 'natives-${arch}' },
          downloads: { classifiers: { [clsKey]: { path: nativeArtifactPath, url: `${baseUrl}/native.jar`, size: nativeZip.length } } },
        },
      ],
      downloads: { client: clientMeta() },
    });
    const game9 = path.join(root, 'game9');
    const dir9 = writeJson(game9, '1.8.9', nativeVersionJson(base));
    fs.writeFileSync(path.join(dir9, '1.8.9.jar'), payload);
    const libFile9 = path.join(game9, 'libraries', nativeArtifactPath);
    fs.mkdirSync(path.dirname(libFile9), { recursive: true });
    fs.writeFileSync(libFile9, nativeZip);
    const rNativePresent = await repairVersion('1.8.9', { gameDir: game9, mirror: 'official' });
    const nativeFile9 = path.join(dir9, 'natives', nativeEntry);
    ok('分类器 jar 完好但 natives 本地库缺失时，修复流程直接解压补回并写入共享标记',
      rNativePresent.fixed.libraries === 0 && rNativePresent.fixed.natives === 1 && rNativePresent.totalFixed === 1
        && rNativePresent.errors.length === 0 && fs.readFileSync(nativeFile9).equals(nativePayload)
        && fs.existsSync(path.join(dir9, 'natives', '.spl-natives.json')) && nativeRequests === 0
        && prepareNatives('1.8.9', game9).cached === true);
    fs.unlinkSync(nativeFile9);
    const rNativeRestore = await repairVersion('1.8.9', { gameDir: game9, mirror: 'official' });
    ok('natives 本地库被误删后只补回缺失文件，不重复下载分类器 jar',
      rNativeRestore.fixed.libraries === 0 && rNativeRestore.fixed.natives === 1 && rNativeRestore.totalFixed === 1
        && fs.readFileSync(nativeFile9).equals(nativePayload) && nativeRequests === 0
        && prepareNatives('1.8.9', game9).cached === true);

    const game10 = path.join(root, 'game10');
    const dir10 = writeJson(game10, '1.8.9', nativeVersionJson(base));
    fs.writeFileSync(path.join(dir10, '1.8.9.jar'), payload);
    const rNativeDownload = await repairVersion('1.8.9', { gameDir: game10, mirror: 'official' });
    const nativeFile10 = path.join(dir10, 'natives', nativeEntry);
    ok('分类器 jar 缺失时修复流程补下载并解压 natives，随后启动前准备命中共享标记',
      rNativeDownload.fixed.libraries === 1 && rNativeDownload.fixed.natives === 1 && rNativeDownload.totalFixed === 2
        && rNativeDownload.errors.length === 0 && nativeRequests === 1
        && fs.existsSync(path.join(game10, 'libraries', nativeArtifactPath))
        && fs.readFileSync(nativeFile10).equals(nativePayload)
        && prepareNatives('1.8.9', game10).cached === true && prepareNatives('1.8.9', game10).extracted === false);

    console.log(`\n全部通过：${passed} 项`);
  } finally {
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(root, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error('FAIL', e && e.stack ? e.stack : e);
  process.exit(1);
});
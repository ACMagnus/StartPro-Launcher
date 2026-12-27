'use strict';
/**
 * 启动链路离线回归：依赖库去重统计、Java 兼容规则、UTF-8 多字节日志与无换行尾行拼接。
 * 运行：node scripts/launch-test.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { buildLaunch, launchGame, prepareNatives, checkLaunchFiles, javaFits, serverLaunchArgs, parseServerAddress, offlineUuid, splitArgLine, defaultMemory, registryQuery } = require('../core/launch');
const { resolveSystemExe } = require('../core/win');
const { repairVersion } = require('../core/repair');

/** 生成最小标准 ZIP（单个 store 条目），避免测试依赖 adm-zip 是否安装 */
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

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spl-launch-test-'));
const gameDir = path.join(root, 'game');
const vdir = path.join(gameDir, 'versions', '1.17.1');
fs.mkdirSync(path.join(gameDir, 'libraries', 'com', 'example', 'a', '1.0'), { recursive: true });
fs.mkdirSync(vdir, { recursive: true });

const libA = {
  name: 'com.example:a:1.0',
  downloads: { artifact: { path: 'com/example/a/1.0/a-1.0.jar', url: 'https://example.invalid/a.jar', size: 3 } },
};
const libB = {
  name: 'com.example:b:1.0',
  downloads: { artifact: { path: 'com/example/b/1.0/b-1.0.jar', url: 'https://example.invalid/b.jar', size: 3 } },
};
fs.writeFileSync(path.join(vdir, '1.17.1.json'), JSON.stringify({
  id: '1.17.1',
  type: 'release',
  mainClass: 'net.minecraft.client.main.Main',
  releaseTime: '2021-07-06T12:00:00+00:00',
  assetIndex: { id: 'test' },
  assets: 'test',
  libraries: [libA, libA, libB],
  downloads: { client: { size: 3 } },
}, null, 2));
fs.writeFileSync(path.join(vdir, '1.17.1.jar'), 'jar');
fs.writeFileSync(path.join(gameDir, 'libraries', 'com', 'example', 'a', '1.0', 'a-1.0.jar'), 'aaa');

(async () => {
  let failed = 0;
  const check = (name, cond) => {
    if (!cond) {
      console.error('FAIL', name);
      failed++;
    } else {
      console.log('PASS', name);
    }
  };

  // 1. 重复依赖库只统计一次、缺失列表不重复
  const r1 = checkLaunchFiles('1.17.1', gameDir);
  check('重复依赖库去重统计：总数 2 且只列出 1 个缺失库',
    r1.totalLibraries === 2 && !r1.ok && r1.missingClient === false && r1.missingLibraries.length === 1
    && r1.missingLibraries[0] === 'com/example/b/1.0/b-1.0.jar');
  fs.mkdirSync(path.join(gameDir, 'libraries', 'com', 'example', 'b', '1.0'), { recursive: true });
  fs.writeFileSync(path.join(gameDir, 'libraries', 'com', 'example', 'b', '1.0', 'b-1.0.jar'), 'bbb');
  const r2 = checkLaunchFiles('1.17.1', gameDir);
  check('补齐缺失依赖库后启动前检查通过', r2.ok && r2.missingLibraries.length === 0 && r2.totalLibraries === 2);
  const repaired = await repairVersion('1.17.1', { gameDir, mirror: 'official' });
  check('版本修复同样按去重后的依赖库统计（不再把重复条目算两次）',
    repaired.checked.libraries === 2 && repaired.totalFixed === 0 && repaired.errors.length === 0);

  // 1.5 设置里的自定义 JVM / 游戏参数解析：引号、空值、Windows 路径与孤立引号都不能崩溃
  check('参数行按空白切分并保留双引号内的空格',
    JSON.stringify(splitArgLine('-XX:+UseG1GC -Dfoo="hello world" --width 1280')) === JSON.stringify(['-XX:+UseG1GC', '-Dfoo=hello world', '--width', '1280']));
  check('参数行支持单引号与相邻引号拼接',
    JSON.stringify(splitArgLine("-Ddir='C:\\My Games\\mc' -Dbar=\"a\"\"b\"")) === JSON.stringify(['-Ddir=C:\\My Games\\mc', '-Dbar=ab']));
  check('空参数、仅引号与未闭合引号不会抛 TypeError',
    JSON.stringify(splitArgLine('')) === '[]' && JSON.stringify(splitArgLine('"')) === '[""]'
      && JSON.stringify(splitArgLine('-Dfoo="unfinished rest')) === JSON.stringify(['-Dfoo=unfinished rest']));
  check('反斜杠路径只转义引号本身，不破坏普通反斜杠',
    JSON.stringify(splitArgLine('-Dpath=C:\\Users\\Steve\\.mc -Dq="a\\"b"')) === JSON.stringify(['-Dpath=C:\\Users\\Steve\\.mc', '-Dq=a"b']));

  // 2. Java 兼容规则：1.17–1.20.4 需要的 Java 17 可由 Java 21 运行；1.17 的 Java 16 需求可由 Java 17/21 运行
  check('Java 17 兼容 Java 21，但不把 Java 11/17 误判给其他需求',
    javaFits(17, 17) && javaFits(17, 21) && !javaFits(17, 11) && !javaFits(21, 17) && javaFits(8, 8) && !javaFits(8, 21));
  check('Java 16 需求（Minecraft 1.17）可由 Java 17/21 运行，但不接受 Java 8/11',
    javaFits(16, 16) && javaFits(16, 17) && javaFits(16, 21) && !javaFits(16, 8) && !javaFits(16, 11) && !javaFits(8, 16));
  check('Java 16+ 需求兼容 Java 25 等更高版本，但不把 Java 8/11 误判为可运行，也不向下兼容',
    javaFits(16, 25) && javaFits(17, 25) && javaFits(21, 25) && javaFits(21, 22)
      && !javaFits(8, 25) && !javaFits(11, 25) && !javaFits(25, 21) && !javaFits(21, 17));

  // 2.6 旧版启动占位符：auth_session 必须为 token:<accessToken>:<uuid>，离线账号使用 token:0:<uuid>
  const legacyDir = path.join(gameDir, 'versions', '1.7.10');
  fs.mkdirSync(legacyDir, { recursive: true });
  fs.writeFileSync(path.join(legacyDir, '1.7.10.json'), JSON.stringify({
    id: '1.7.10',
    type: 'release',
    mainClass: 'net.minecraft.client.main.Main',
    releaseTime: '2014-05-14T17:00:00+00:00',
    assetIndex: { id: 'legacy' },
    assets: 'legacy',
    libraries: [],
    minecraftArguments: '--username ${auth_player_name} --uuid ${auth_uuid} --accessToken ${auth_access_token} --session ${auth_session} --userType ${user_type} --xuid ${auth_xuid}',
    downloads: { client: { size: 3 } },
  }, null, 2));
  fs.writeFileSync(path.join(legacyDir, '1.7.10.jar'), 'jar');
  const argAfter = (args, key) => { const i = args.indexOf(key); return i >= 0 ? args[i + 1] : undefined; };
  const legacyOffline = buildLaunch({ versionId: '1.7.10', gameDir, isolation: true, account: { name: 'Steve', type: 'offline' }, javaPath: '/fake/java', maxMemory: 1024 });
  check('离线旧版启动使用 token:0:<offlineUuid> 格式的 auth_session',
    argAfter(legacyOffline.args, '--session') === `token:0:${offlineUuid('Steve')}`
      && argAfter(legacyOffline.args, '--uuid') === offlineUuid('Steve')
      && argAfter(legacyOffline.args, '--userType') === 'legacy');
  const msaUuid = '11111111-2222-3333-4444-555555555555';
  const legacyMsa = buildLaunch({ versionId: '1.7.10', gameDir, isolation: true, account: { name: 'Alex', type: 'msa', uuid: msaUuid, accessToken: 'msa-token' }, javaPath: '/fake/java', maxMemory: 1024 });
  check('微软账号旧版启动 auth_session 包含 accessToken 与第三段 UUID',
    argAfter(legacyMsa.args, '--session') === `token:msa-token:${msaUuid}`
      && argAfter(legacyMsa.args, '--accessToken') === 'msa-token'
      && argAfter(legacyMsa.args, '--userType') === 'msa');
  const legacyAuthlib = buildLaunch({ versionId: '1.7.10', gameDir, isolation: true, account: { name: 'Ext', type: 'authlib', uuid: msaUuid, accessToken: 'ygg-token' }, javaPath: '/fake/java', maxMemory: 1024 });
  check('外置登录旧版启动 auth_session 与 userType 正确',
    argAfter(legacyAuthlib.args, '--session') === `token:ygg-token:${msaUuid}` && argAfter(legacyAuthlib.args, '--userType') === 'mojang');
  const storedMsa = buildLaunch({ versionId: '1.7.10', gameDir, isolation: true, account: { id: msaUuid, name: 'Alex', type: 'msa', accessToken: 'msa-token', xuid: '2535412345678901' }, javaPath: '/fake/java', maxMemory: 1024 });
  check('本地保存的微软账号（仅 id 无 uuid）启动时使用真实 UUID 与 XUID',
    argAfter(storedMsa.args, '--session') === `token:msa-token:${msaUuid}`
      && argAfter(storedMsa.args, '--uuid') === msaUuid && argAfter(storedMsa.args, '--xuid') === '2535412345678901'
      && argAfter(storedMsa.args, '--userType') === 'msa');
  const storedAuthlib = buildLaunch({ versionId: '1.7.10', gameDir, isolation: true, account: { id: msaUuid, name: 'Ext', type: 'authlib', accessToken: 'ygg-token' }, javaPath: '/fake/java', maxMemory: 1024 });
  check('本地保存的外置账号（仅 id 无 uuid）启动时也使用真实 UUID',
    argAfter(storedAuthlib.args, '--session') === `token:ygg-token:${msaUuid}` && argAfter(storedAuthlib.args, '--uuid') === msaUuid);
  const compactMsa = buildLaunch({ versionId: '1.7.10', gameDir, isolation: true, account: { id: msaUuid.replace(/-/g, '').toUpperCase(), name: 'Alex', type: 'msa' }, javaPath: '/fake/java', maxMemory: 1024 });
  const badIdMsa = buildLaunch({ versionId: '1.7.10', gameDir, isolation: true, account: { id: 'not-a-uuid', name: 'Alex', type: 'msa' }, javaPath: '/fake/java', maxMemory: 1024 });
  check('32 位十六进制账号 id 规范为带连字符小写 UUID，非法 id 回退离线 UUID',
    argAfter(compactMsa.args, '--uuid') === msaUuid && argAfter(badIdMsa.args, '--uuid') === offlineUuid('Alex'));

  // 3. 启动参数与日志流：UTF-8 多字节被拆块、行被拆块、末尾无换行行都必须正确保留
  const built = buildLaunch({
    versionId: '1.17.1', gameDir, isolation: true,
    account: { name: 'Steve', type: 'offline' }, javaPath: '/fake/java', maxMemory: 1024,
  });
  check('启动参数包含主类与 -Xmx1024M', built.mainClass === 'net.minecraft.client.main.Main' && built.args.includes('-Xmx1024M'));
  const memBad = buildLaunch({ versionId: '1.17.1', gameDir, isolation: true, account: { name: 'Steve', type: 'offline' }, javaPath: '/fake/java', maxMemory: -100 });
  const memSmall = buildLaunch({ versionId: '1.17.1', gameDir, isolation: true, account: { name: 'Steve', type: 'offline' }, javaPath: '/fake/java', maxMemory: 100 });
  const memHuge = buildLaunch({ versionId: '1.17.1', gameDir, isolation: true, account: { name: 'Steve', type: 'offline' }, javaPath: '/fake/java', maxMemory: 99999999 });
  check('buildLaunch 对负数/过小/超大内存分别回退自动内存、抬到 512M、封顶 1048576M',
    !memBad.args.some((a) => /^-Xmx(-|0)/.test(a)) && memBad.args.includes(`-Xmx${defaultMemory()}M`)
      && memSmall.args.includes('-Xmx512M') && memHuge.args.includes('-Xmx1048576M'));

  // 2.5 直连服务器参数：旧版 --server/--port，新版 quickPlayMultiplayer；IPv6 规范加方括号；非法地址报错
  check('旧版直连服务器生成 --server/--port',
    JSON.stringify(serverLaunchArgs('play.example.com:25570', '2021-07-06T12:00:00+00:00')) === JSON.stringify(['--server', 'play.example.com', '--port', '25570']));
  check('新版直连服务器生成 quickPlayMultiplayer（默认端口 25565）',
    JSON.stringify(serverLaunchArgs('play.example.com', '2024-06-13T00:00:00+00:00')) === JSON.stringify(['--quickPlayMultiplayer', 'play.example.com:25565']));
  check('IPv6 带端口在 quickPlay 中使用方括号，在旧版参数中使用裸主机',
    JSON.stringify(serverLaunchArgs('[2001:db8::1]:25566', '2024-06-13T00:00:00+00:00')) === JSON.stringify(['--quickPlayMultiplayer', '[2001:db8::1]:25566'])
      && JSON.stringify(serverLaunchArgs('[2001:db8::1]', '2021-01-01T00:00:00+00:00')) === JSON.stringify(['--server', '2001:db8::1', '--port', '25565'])
      && JSON.stringify(serverLaunchArgs('2001:db8::1', '2024-06-13T00:00:00+00:00')) === JSON.stringify(['--quickPlayMultiplayer', '[2001:db8::1]:25565']));
  check('空服务器地址不生成参数', serverLaunchArgs('', '2024-01-01').length === 0 && serverLaunchArgs('   ', '2024-01-01').length === 0);
  for (const badAddr of ['host:70000', 'host:0', 'host:99999999999999999999999', 'host:abc', '[::1', '[::1]:99999', 'bad host', 'http://host', 'host/evil', ':25565', 'foo:bar:baz', '[not-ipv6]:25565', '[1:2]:25565', 'foo]:25565', 'foo[:25565', '2001:db8:::1', 'host]:25565', 'a'.repeat(254)]) {
    let threw = false;
    try { parseServerAddress(badAddr); } catch { threw = true; }
    check(`非法服务器地址被拒绝：${badAddr}`, threw);
  }
  const modernDir = path.join(gameDir, 'versions', '1.24.0');
  fs.mkdirSync(modernDir, { recursive: true });
  fs.writeFileSync(path.join(modernDir, '1.24.0.json'), fs.readFileSync(path.join(vdir, '1.17.1.json'), 'utf8')
    .replaceAll('1.17.1', '1.24.0').replace('2021-07-06T12:00:00+00:00', '2024-06-13T00:00:00+00:00'), 'utf8');
  fs.writeFileSync(path.join(modernDir, '1.24.0.jar'), 'jar');
  const oldBuilt = buildLaunch({ versionId: '1.17.1', gameDir, isolation: true, account: { name: 'Steve', type: 'offline' }, javaPath: '/fake/java', maxMemory: 1024, serverAddress: 'play.example.com:25570' });
  const newBuilt = buildLaunch({ versionId: '1.24.0', gameDir, isolation: true, account: { name: 'Steve', type: 'offline' }, javaPath: '/fake/java', maxMemory: 1024, serverAddress: '[2001:db8::1]:25566' });
  check('buildLaunch 按版本接入旧版与新版直连服务器参数',
    oldBuilt.args.join(' ').includes('--server play.example.com --port 25570')
      && newBuilt.args.join(' ').includes('--quickPlayMultiplayer [2001:db8::1]:25566'));
  let badLaunchThrew = false;
  try { buildLaunch({ versionId: '1.24.0', gameDir, isolation: true, account: { name: 'Steve', type: 'offline' }, javaPath: '/fake/java', maxMemory: 1024, serverAddress: 'host:70000' }); } catch { badLaunchThrew = true; }
  check('buildLaunch 遇到非法直连地址明确报错而不是静默忽略', badLaunchThrew);

  // 2.7 旧版 natives：启动前检查覆盖分类器 jar；启动时自动解压/修复缺失的 natives 且二次启动复用标记
  const legacyNativeDir = path.join(gameDir, 'versions', '1.8.9');
  fs.mkdirSync(legacyNativeDir, { recursive: true });
  const osKey = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'osx' : 'linux';
  const nativeKey = 'natives-${arch}';
  const clsKey = 'natives-' + (process.arch === 'ia32' ? '32' : '64');
  const nativeEntry = process.platform === 'win32' ? 'lwjgl.dll' : process.platform === 'darwin' ? 'liblwjgl.dylib' : 'liblwjgl.so';
  const nativePayload = Buffer.from('NATIVE-LIB-PAYLOAD-' + process.platform, 'utf8');
  const nativeZip = buildStoredZip([{ name: nativeEntry, data: nativePayload }, { name: 'META-INF/MANIFEST.MF', data: 'x' }]);
  const nativeArtifactPath = 'com/example/natives/1.0/natives-1.0-' + clsKey + '.jar';
  const nativeArtifactUrl = 'https://example.invalid/' + nativeArtifactPath;
  fs.mkdirSync(path.join(gameDir, 'libraries', 'com', 'example', 'natives', '1.0'), { recursive: true });
  fs.writeFileSync(path.join(gameDir, 'libraries', 'com', 'example', 'natives', '1.0', 'natives-1.0.jar'), 'artifact');
  fs.writeFileSync(path.join(legacyNativeDir, '1.8.9.json'), JSON.stringify({
    id: '1.8.9',
    type: 'release',
    mainClass: 'net.minecraft.client.main.Main',
    releaseTime: '2015-12-09T12:00:00+00:00',
    assetIndex: { id: 'legacy' },
    assets: 'legacy',
    libraries: [
      libA,
      {
        name: 'com.example:natives:1.0',
        natives: { [osKey]: nativeKey },
        downloads: {
          artifact: { path: 'com/example/natives/1.0/natives-1.0.jar', url: 'https://example.invalid/natives-1.0.jar', size: 8 },
          classifiers: { [clsKey]: { path: nativeArtifactPath, url: nativeArtifactUrl, size: nativeZip.length } },
        },
      },
    ],
    minecraftArguments: '--username ${auth_player_name} --version ${version_name}',
    downloads: { client: { size: 3 } },
  }, null, 2));
  fs.writeFileSync(path.join(legacyNativeDir, '1.8.9.jar'), 'jar');
  const nativeCheckMissing = checkLaunchFiles('1.8.9', gameDir);
  check('启动前检查能发现缺失的 natives 分类器 jar',
    nativeCheckMissing.ok === false && nativeCheckMissing.missingLibraries.includes(nativeArtifactPath)
      && nativeCheckMissing.totalLibraries === 3);
  fs.writeFileSync(path.join(gameDir, 'libraries', nativeArtifactPath), nativeZip);
  const nativeCheckReady = checkLaunchFiles('1.8.9', gameDir);
  check('补齐 natives 分类器 jar 后启动前检查通过', nativeCheckReady.ok === true);
  const nativeDir = path.join(legacyNativeDir, 'natives');
  const nativeFile = path.join(nativeDir, nativeEntry);
  const prep1 = prepareNatives('1.8.9', gameDir);
  check('启动前准备阶段自动解压旧版 natives 本地库',
    prep1.ok && prep1.extracted === true && prep1.files === 1 && fs.existsSync(nativeFile)
      && fs.readFileSync(nativeFile).equals(nativePayload));
  const markerAfterPrep1 = JSON.parse(fs.readFileSync(path.join(nativeDir, '.spl-natives.json'), 'utf8'));
  check('首次解压写入共享标记并统计实际补回的本地库数量',
    prep1.restored === 1 && markerAfterPrep1.v === 1 && markerAfterPrep1.files.length === 1
      && markerAfterPrep1.files[0].name === nativeEntry);
  const prep2 = prepareNatives('1.8.9', gameDir);
  check('natives 完整时二次准备直接复用标记，不重复解压',
    prep2.ok && prep2.cached === true && prep2.extracted === false && prep2.restored === 0 && fs.existsSync(nativeFile));
  fs.unlinkSync(nativeFile);
  const prep3 = prepareNatives('1.8.9', gameDir);
  check('natives 文件被误删后再次准备会从分类器 jar 自动恢复',
    prep3.ok && prep3.extracted === true && prep3.restored === 1 && fs.existsSync(nativeFile) && fs.readFileSync(nativeFile).equals(nativePayload));

  const fakeJava = path.join(root, 'fake-java.sh');
  const nodeCode = 'const out=process.stdout;out.write(Buffer.from("e4b8","hex"));setTimeout(()=>{out.write(Buffer.from("ad0a41","hex"));setTimeout(()=>{out.write("B\\n");process.stderr.write("错误\\n");},30);},30);';
  fs.writeFileSync(fakeJava, `#!/bin/sh\n"${process.execPath}" -e '${nodeCode}'\n`);
  fs.chmodSync(fakeJava, 0o755);

  const lines = [];
  let exitCode = null;
  const result = launchGame({
    versionId: '1.17.1', gameDir, isolation: true,
    account: { name: 'Steve', type: 'offline' }, javaPath: fakeJava, maxMemory: 1024,
  }, {
    onLog: (line) => lines.push(line),
    onExit: (code) => { exitCode = code; },
  });
  await new Promise((resolve) => result.proc.once('close', () => setTimeout(resolve, 120)));
  check('进程正常退出', exitCode === 0);
  check('跨块拆分的 UTF-8 中文字符完整拼接为“中”', lines.includes('中'));
  check('被拆开的两行日志正确拼接（A + B → AB，不拆成两行）', lines.includes('AB') && !lines.includes('A') && !lines.includes('B'));
  check('stderr 中文日志完整输出', lines.includes('错误'));
  check('退出提示写入日志回调', lines.some((l) => l.includes('游戏进程退出，代码 0')));
  const logText = fs.readFileSync(result.logFile, 'utf8');
  check('日志文件包含完整中文与退出提示', logText.includes('中\nAB\n错误\n') && logText.includes('游戏进程退出，代码 0'));

  // 进程被信号终止时 close 的 code 为 null：必须归一化为 -1 并保留 signal，避免被当成正常退出
  if (process.platform !== 'win32') {
    const sleepJava = path.join(root, 'sleep-java.sh');
    fs.writeFileSync(sleepJava, `#!/bin/sh\nexec "${process.execPath}" -e 'setInterval(()=>{},1000)'\n`);
    fs.chmodSync(sleepJava, 0o755);
    let signalCode = null, signalName = '';
    const signalLines = [];
    const signalRun = launchGame({
      versionId: '1.17.1', gameDir, isolation: true,
      account: { name: 'Steve', type: 'offline' }, javaPath: sleepJava, maxMemory: 1024,
    }, {
      onLog: (line) => signalLines.push(line),
      onExit: (code, err, signal) => { signalCode = code; signalName = signal || ''; },
    });
    await new Promise((resolve) => setTimeout(resolve, 160));
    const signalClosed = new Promise((resolve) => signalRun.proc.once('close', resolve));
    signalRun.proc.kill('SIGTERM');
    await signalClosed;
    const signalDeadline = Date.now() + 3000;
    while (signalCode === null && Date.now() < signalDeadline) await new Promise((r) => setTimeout(r, 30));
    check('被信号终止时退出码归一化为 -1 且回传信号名',
      signalCode === -1 && signalName === 'SIGTERM'
        && signalLines.some((l) => l.includes('游戏进程被信号 SIGTERM 终止')));
  }

  // 启动流程本身也负责补齐缺失的原生库，并在日志里留下可排查提示
  fs.unlinkSync(nativeFile);
  const nativeLines = [];
  let nativeExit = null;
  const nativeRun = launchGame({
    versionId: '1.8.9', gameDir, isolation: true,
    account: { name: 'Steve', type: 'offline' }, javaPath: fakeJava, maxMemory: 1024,
  }, {
    onLog: (line) => nativeLines.push(line),
    onExit: (code) => { nativeExit = code; },
  });
  await new Promise((resolve) => nativeRun.proc.once('close', () => setTimeout(resolve, 80)));
  check('启动旧版时自动补齐缺失 natives 并写入日志，进程正常退出',
    nativeExit === 0 && fs.existsSync(nativeFile) && fs.readFileSync(nativeFile).equals(nativePayload)
      && nativeLines.some((l) => l.includes('已准备 1 个本地库（natives）')));

  // Windows 注册表/where Java 探测也走 %SystemRoot% 绝对路径，精简 PATH 下仍可用
  let regCall = null;
  const regOut = await registryQuery('HKLM\\SOFTWARE\\JavaSoft', {
    platform: 'windows',
    env: { SystemRoot: 'D:\\Win' },
    existsSync: (p) => p === 'D:\\Win\\System32\\reg.exe',
    execFile: (exe, args, opts, cb) => {
      regCall = { exe, args, opts };
      cb(null, 'JavaHome    REG_SZ    D:\\Java\\jdk17');
    },
  });
  check('注册表 Java 探测使用 SystemRoot 下的绝对路径 reg.exe，不依赖 PATH',
    !!regCall && regCall.exe === 'D:\\Win\\System32\\reg.exe'
      && regCall.args[0] === 'query' && regCall.args[1] === 'HKLM\\SOFTWARE\\JavaSoft' && regCall.args[2] === '/s'
      && regOut.includes('JavaHome'));
  const regErrCall = [];
  const regErrOut = await registryQuery('HKLM\\SOFTWARE\\JavaSoft', {
    platform: 'windows',
    env: { SystemRoot: 'D:\\Win' },
    existsSync: () => false,
    execFile: (exe, args, opts, cb) => {
      regErrCall.push(exe);
      cb(new Error('missing'));
    },
  });
  check('reg.exe 未能按绝对路径定位时回退命令名，查询失败返回空串不抛错',
    regErrCall.length === 1 && regErrCall[0] === 'reg' && regErrOut === '');
  check('where 绝对路径解析与 reg 一致使用 SystemRoot 候选',
    resolveSystemExe('where', { env: { SystemRoot: 'E:\\NT' }, existsSync: (p) => p === 'E:\\NT\\Sysnative\\where.exe' }) === 'E:\\NT\\Sysnative\\where.exe'
      && resolveSystemExe('where', { env: { SystemRoot: 'E:\\NT' }, existsSync: (p) => p === 'E:\\NT\\System32\\where.exe' }) === 'E:\\NT\\System32\\where.exe');

  fs.rmSync(root, { recursive: true, force: true });
  if (failed) {
    console.error(`启动链路测试失败 ${failed} 项`);
    process.exit(1);
  }
  console.log('启动链路离线回归测试通过');
})().catch((e) => {
  console.error(e && e.stack ? e.stack : e);
  try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
  process.exit(1);
});
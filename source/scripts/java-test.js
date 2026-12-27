'use strict';
/**
 * Java 自动安装回归：
 * - Windows 通过环境变量传路径，Linux/macOS 使用 unzip 参数数组（不再用不支持 zip 的 GNU tar）
 * - 真实 zip 解压（含空格/单引号路径）与系统 unzip 缺失时的 adm-zip 降级
 * - macOS Temurin 的 Contents/Home/bin/java 深层结构可被 findJavaExe 找到
 * - 本地模拟 Adoptium 下载 + 解压 + 探测 + 缓存 + 失败清理半成品目录（非 Windows）
 * 运行：NODE_PATH=/tmp/tools/node_modules node scripts/java-test.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const { execFileSync } = require('child_process');
const assert = require('assert');
const AdmZip = require('adm-zip');
const java = require('../core/java');
const { pickBestJava } = java;

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spl-java-test-'));
let pass = 0;
const ok = (name, cond) => {
  assert(cond, name);
  pass++;
  console.log('PASS', name);
};
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');

/** 生成 store 方式的最小 zip，允许构造 adm-zip 会自动清洗的路径穿越/符号链接条目 */
function makeRawZip(file, entries) {
  const table = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  const crc32 = (buf) => {
    let c = 0xffffffff;
    for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8);
    return (c ^ 0xffffffff) >>> 0;
  };
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const it of entries) {
    const name = Buffer.from(it.name, 'utf8');
    const data = Buffer.from(it.data || '');
    const crc = crc32(data);
    const mode = it.mode || 0o100644;
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    locals.push(local, name, data);
    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x031e, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt32LE((mode << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += local.length + name.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  fs.writeFileSync(file, Buffer.concat([...locals, cd, eocd]));
}

async function main() {
  // 0. Java 选择优先级：精确匹配优先，其次最低兼容版本
  const candidates = [{ major: 21 }, { major: 17 }, { major: 11 }];
  ok('Java 17 需求优先精确选择 Java 17 而不是 Java 21', pickBestJava(candidates, 17).major === 17);
  ok('Java 16 需求在缺少 Java 16 时选择 Java 17 而不是 Java 21', pickBestJava(candidates, 16).major === 17);
  ok('Java 8 需求不会误选 Java 11/17/21', pickBestJava(candidates, 8) === null);
  ok('Java 21 需求在候选只有 Java 17 时返回 null', pickBestJava([{ major: 17 }, { major: 11 }], 21) === null);
  const only25For21 = pickBestJava([{ major: 25 }], 21);
  const only25For17 = pickBestJava([{ major: 25 }], 17);
  ok('只有 Java 25 时，Java 21/17 需求可选择更高兼容版本 Java 25',
    !!only25For21 && only25For21.major === 25 && !!only25For17 && only25For17.major === 25 && pickBestJava([{ major: 25 }], 8) === null);
  ok('同时存在 Java 21 与 Java 25 时仍优先最低兼容版本 Java 21，不误选 Java 25',
    pickBestJava([{ major: 25 }, { major: 21 }], 21).major === 21);

  // 0.05 26.x 新版本号需要 Java 25：无 javaVersion 字段的版本 JSON 与未安装版本都要准确推断
  const emptyGame = path.join(root, 'java-req-empty');
  fs.mkdirSync(emptyGame, { recursive: true });
  const req26 = await java.requiredJava('26.4.1', emptyGame);
  const reqSnap = await java.requiredJava('26w14a', emptyGame);
  ok('未安装的 26.4.1 直接按版本号推断 Java 25（不再误判 Java 21）', req26.major === 25 && req26.source === 'version-id');
  ok('26w14a 新格式快照同样推断 Java 25', reqSnap.major === 25 && reqSnap.source === 'version-id');
  const reqLocal = async (id, releaseTime) => {
    const g = path.join(root, 'java-req-' + id.replace(/[^0-9a-z]/gi, '_'));
    const d = path.join(g, 'versions', id);
    fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(d, id + '.json'), JSON.stringify({ id, type: 'release', releaseTime, libraries: [], arguments: { game: [], jvm: [] } }));
    fs.writeFileSync(path.join(d, id + '.jar'), 'x');
    return java.requiredJava(id, g);
  };
  const local26 = await reqLocal('26.4.1', '2026-12-17T14:36:40+00:00');
  const local121 = await reqLocal('1.21.11', '2025-12-09T12:23:30+00:00');
  const local1204 = await reqLocal('1.20.4', '2023-12-07T12:56:20+00:00');
  ok('本地 26.4.1 JSON 缺少 javaVersion 时按发布日期推断 Java 25', local26.major === 25 && local26.source === 'release-time');
  ok('1.21.11 仍推断 Java 21，1.20.4 仍推断 Java 17', local121.major === 21 && local1204.major === 17);
  ok('Java 25 发布日期边界为 2025-12-16（26.1-snapshot-1），前一天仍为 Java 21',
    java.inferJavaMajorFromRelease('2025-12-16T00:00:00Z') === 25
      && java.inferJavaMajorFromRelease('2025-12-15T23:59:59Z') === 21);
  ok('旧版本推断保持正确：1.20.5→21、1.17→17、1.16.5→8',
    java.inferJavaMajorFromVersionId('1.20.5') === 21
      && java.inferJavaMajorFromVersionId('1.17') === 17
      && java.inferJavaMajorFromVersionId('1.16.5') === 8);

  // 0.1 镜像目录解析：识别当前平台最新 JDK 压缩包，排除 msi/debugimage/sources 并选最高版本
  const mirrorHtml = [
    '<a href="OpenJDK21U-jdk_x64_windows_hotspot_21.0.13.1_2.msi">OpenJDK21U-jdk_x64_windows_hotspot_21.0.13.1_2.msi</a>',
    '<a href="OpenJDK21U-jdk_x64_windows_hotspot_21.0.13.1_2.zip">OpenJDK21U-jdk_x64_windows_hotspot_21.0.13.1_2.zip</a>',
    '<a href="OpenJDK21U-jdk_x64_windows_hotspot_21.0.13.1_2_debugimage.zip">OpenJDK21U-jdk_x64_windows_hotspot_21.0.13.1_2_debugimage.zip</a>',
    '<a href="OpenJDK21U-jdk_x64_windows_hotspot_21.0.13.1_2_sources.zip">OpenJDK21U-jdk_x64_windows_hotspot_21.0.13.1_2_sources.zip</a>',
    '<a href="OpenJDK21U-jdk_x64_windows_hotspot_21.0.9_10.zip">OpenJDK21U-jdk_x64_windows_hotspot_21.0.9_10.zip</a>',
  ].join('\n');
  const parsedMirror = java.parseMirrorListing(mirrorHtml, 21, { os: 'windows', arch: 'x64', ext: 'zip' },
    'https://mirrors.nju.edu.cn/adoptium/21/jdk/x64/windows/');
  ok('镜像目录解析选择最新 x64 Windows JDK zip（跳过 msi/debugimage/sources）',
    !!parsedMirror && parsedMirror.name === 'OpenJDK21U-jdk_x64_windows_hotspot_21.0.13.1_2.zip'
      && parsedMirror.url === 'https://mirrors.nju.edu.cn/adoptium/21/jdk/x64/windows/OpenJDK21U-jdk_x64_windows_hotspot_21.0.13.1_2.zip');
  ok('镜像目录解析按当前平台筛选 Linux x64 tar.gz',
    (() => {
      const r = java.parseMirrorListing(
        '<a href="OpenJDK21U-jdk_x64_windows_hotspot_21.0.9_10.zip">OpenJDK21U-jdk_x64_windows_hotspot_21.0.9_10.zip</a>'
        + '<a href="OpenJDK21U-jdk_x64_linux_hotspot_21.0.13.1_2.tar.gz">OpenJDK21U-jdk_x64_linux_hotspot_21.0.13.1_2.tar.gz</a>',
        21, { os: 'linux', arch: 'x64', ext: 'tar.gz' }, 'https://mirrors.nju.edu.cn/adoptium/21/jdk/x64/linux/');
      return !!r && r.name === 'OpenJDK21U-jdk_x64_linux_hotspot_21.0.13.1_2.tar.gz';
    })());
  ok('镜像校验地址能按 Adoptium Release 命名规则推导（Java 21 与 Java 8）',
    java.mirrorChecksumUrl(21, 'OpenJDK21U-jdk_x64_windows_hotspot_21.0.13.1_2.zip')
      === 'https://github.com/adoptium/temurin21-binaries/releases/download/jdk-21.0.13.1%2B2/OpenJDK21U-jdk_x64_windows_hotspot_21.0.13.1_2.zip.sha256.txt'
      && java.mirrorChecksumUrl(8, 'OpenJDK8U-jdk_x64_windows_hotspot_8u514b01.zip')
      === 'https://github.com/adoptium/temurin8-binaries/releases/download/jdk8u514-b01/OpenJDK8U-jdk_x64_windows_hotspot_8u514b01.zip.sha256.txt');

  // 1. 解压命令：Windows 环境变量，Linux/macOS 参数数组 unzip
  const trickyZip = "C:\\Users\\O'Brien\\$tmp\\jdk.zip";
  const trickyOut = "C:\\Users\\O'Brien\\$tmp\\out";
  const winCmd = java.extractCommand(trickyZip, trickyOut, 'win32');
  ok('Windows 解压命令继续通过环境变量传递路径',
    winCmd.cmd === 'powershell' && !winCmd.args.join(' ').includes(trickyZip)
      && winCmd.env.SPL_ZIP === trickyZip && winCmd.env.SPL_DEST === trickyOut);
  for (const platform of ['linux', 'darwin']) {
    const c = java.extractCommand("/tmp/a b'c.zip", "/tmp/out dir", platform);
    ok(`${platform} zip 解压命令为 unzip 且路径作为独立参数传递`,
      c.cmd === 'unzip' && c.args.includes("/tmp/a b'c.zip") && c.args.includes('/tmp/out dir')
        && c.args.includes('-q') && c.args.includes('-o') && c.args.includes('-d'));
  }

  // 2. 构造带深层 macOS 目录的 zip，真实解压并查找
  const script = '#!/bin/sh\necho \'openjdk version "21.0.5" 2024-10-15 LTS\' >&2\n';
  const nested = 'jdk-21.0.5+11/Contents/Home/bin/java';
  const zipBuf = (() => {
    const z = new AdmZip();
    z.addFile(nested, Buffer.from(script));
    z.addFile('jdk-21.0.5+11/Contents/Home/release', Buffer.from('JAVA_VERSION="21.0.5"\n'));
    return z.toBuffer();
  })();
  const tarSrc = path.join(root, 'tar-src');
  const tarNested = 'jdk-21.0.5+11/bin/java';
  fs.mkdirSync(path.join(tarSrc, 'jdk-21.0.5+11', 'bin'), { recursive: true });
  fs.writeFileSync(path.join(tarSrc, tarNested), script);
  fs.chmodSync(path.join(tarSrc, tarNested), 0o755);
  fs.writeFileSync(path.join(tarSrc, 'jdk-21.0.5+11', 'release'), 'JAVA_VERSION="21.0.5"\n');
  const tgzPath = path.join(root, 'OpenJDK21U-jdk_x64_linux_hotspot_21.0.5_11.tar.gz');
  execFileSync('tar', ['-czf', tgzPath, '-C', tarSrc, 'jdk-21.0.5+11']);
  const tgzBuf = fs.readFileSync(tgzPath);

  const trickyDir = path.join(root, "space and O'Brien");
  const zipPath = path.join(trickyDir, 'OpenJDK 21.zip');
  fs.mkdirSync(trickyDir, { recursive: true });
  fs.writeFileSync(zipPath, zipBuf);
  const outDir = path.join(trickyDir, 'out dir');
  fs.mkdirSync(outDir, { recursive: true });
  await java.extractZip(zipPath, outDir);
  const extractedJava = path.join(outDir, 'jdk-21.0.5+11', 'Contents', 'Home', 'bin', 'java');
  ok('真实 zip 解压到含空格/单引号目录并保留文件内容',
    fs.existsSync(extractedJava) && fs.readFileSync(extractedJava, 'utf8') === script);

  // 3. findJavaExe 深层查找（macOS 布局）、符号链接文件
  const macRoot = path.join(root, 'mac-layout', 'temurin-21');
  const macJava = path.join(macRoot, 'jdk-21.0.5+11', 'Contents', 'Home', 'bin', 'java');
  fs.mkdirSync(path.dirname(macJava), { recursive: true });
  fs.writeFileSync(macJava, script);
  ok('findJavaExe 能找到 macOS Temurin 的 Contents/Home/bin/java', java.findJavaExe(macRoot) === macJava);
  const linkRoot = path.join(root, 'link-layout');
  const targetJava = path.join(linkRoot, 'jdk', 'lib', 'real-java');
  const linkBin = path.join(linkRoot, 'jdk', 'bin');
  fs.mkdirSync(path.dirname(targetJava), { recursive: true });
  fs.mkdirSync(linkBin, { recursive: true });
  fs.writeFileSync(targetJava, script);
  fs.symlinkSync(path.relative(linkBin, targetJava), path.join(linkBin, 'java'));
  ok('findJavaExe 支持 bin/java 为符号链接', java.findJavaExe(linkRoot) === path.join(linkBin, 'java'));

  // 3.5 解压也接入取消信号：预取消的信号在任何解压动作前直接拒绝
  const acZip = new AbortController();
  acZip.abort();
  const zipCancelOut = path.join(root, 'extract-cancelled');
  let zipCancelErr = null;
  try {
    await java.extractZip(zipPath, zipCancelOut, { signal: acZip.signal });
  } catch (e) {
    zipCancelErr = e;
  }
  ok('extractZip 收到预取消信号直接拒绝且不创建解压目录',
    !!zipCancelErr && zipCancelErr.code === 'TASK_CANCELLED' && !fs.existsSync(zipCancelOut));

  // 3.55 Java 安装包解压前必须校验 zip 条目：路径穿越/绝对路径/符号链接一律拒绝且不写出目标目录
  const evilZip = path.join(root, 'evil-java.zip');
  makeRawZip(evilZip, [
    { name: '../escaped-java.txt', data: Buffer.from('pwned') },
    { name: 'jdk/bin/java', data: Buffer.from(script) },
  ]);
  const evilOut = path.join(root, 'evil-java-out');
  let evilErr = null;
  try { await java.extractZip(evilZip, evilOut); } catch (e) { evilErr = e; }
  ok('Java 安装包路径穿越条目在解压前被拒绝且不写出目标目录',
    !!evilErr && /非法路径/.test(evilErr.message)
      && !fs.existsSync(path.join(root, 'escaped-java.txt')) && !fs.existsSync(evilOut));

  const absZip = path.join(root, 'abs-java.zip');
  makeRawZip(absZip, [{ name: '/tmp/spl-java-abs-evil.txt', data: Buffer.from('x') }]);
  let absErr = null;
  try { await java.extractZip(absZip, path.join(root, 'abs-java-out')); } catch (e) { absErr = e; }
  ok('Java 安装包绝对路径条目被拒绝', !!absErr && /非法路径/.test(absErr.message)
    && !fs.existsSync('/tmp/spl-java-abs-evil.txt'));

  const linkZip = path.join(root, 'link-java.zip');
  makeRawZip(linkZip, [{ name: 'jdk/bin/java', data: Buffer.from('/etc/passwd'), mode: 0o120777 }]);
  let linkErr = null;
  try { await java.extractZip(linkZip, path.join(root, 'link-java-out')); } catch (e) { linkErr = e; }
  ok('Java 安装包符号链接条目被拒绝', !!linkErr && /符号链接/.test(linkErr.message));

  if (process.platform !== 'win32') {
    // 3.6 设置里手动指定的 Java 25 应满足 Java 21 版本需求，不能被忽略后改选低版本或触发自动下载
    const j25Root = path.join(root, 'java25-manual');
    const j25Game = path.join(j25Root, 'game');
    const j25Ver = path.join(j25Game, 'versions', '1.21.4');
    fs.mkdirSync(j25Ver, { recursive: true });
    fs.writeFileSync(path.join(j25Ver, '1.21.4.json'), JSON.stringify({
      id: '1.21.4', type: 'release', mainClass: 'net.minecraft.client.main.Main',
      javaVersion: { majorVersion: 21, component: 'jre-legacy' }, libraries: [], arguments: { game: [], jvm: [] },
    }));
    const j25 = path.join(j25Root, 'bin', 'java25');
    fs.mkdirSync(path.dirname(j25), { recursive: true });
    fs.writeFileSync(j25, '#!/bin/sh\necho \'openjdk version "25.0.1" 2025-10-21 LTS\' >&2\n');
    fs.chmodSync(j25, 0o755);
    const pick25 = await java.pickJavaFor('1.21.4', j25Game, j25, path.join(j25Root, 'app'));
    ok('手动指定的 Java 25 满足 Java 21 版本需求并被直接采用，不再被忽略改选 Java 21/触发下载',
      !!pick25.java && pick25.java.path === j25 && pick25.java.major === 25);

    // 3.7 旧版本（Java 8 需求）同样优先采用设置里手动指定且版本匹配的 Java 8
    const j8Root = path.join(root, 'java8-manual');
    const j8Game = path.join(j8Root, 'game');
    const j8Ver = path.join(j8Game, 'versions', '1.7.10');
    fs.mkdirSync(j8Ver, { recursive: true });
    fs.writeFileSync(path.join(j8Ver, '1.7.10.json'), JSON.stringify({
      id: '1.7.10', type: 'release', mainClass: 'net.minecraft.client.main.Main',
      javaVersion: { majorVersion: 8, component: 'jre-legacy' }, libraries: [], arguments: { game: [], jvm: [] },
    }));
    const j8 = path.join(j8Root, 'bin', 'java8');
    fs.mkdirSync(path.dirname(j8), { recursive: true });
    fs.writeFileSync(j8, '#!/bin/sh\necho \'java version "1.8.0_431"\' >&2\n');
    fs.chmodSync(j8, 0o755);
    const pick8 = await java.pickJavaFor('1.7.10', j8Game, j8, path.join(j8Root, 'app'));
    ok('手动指定的 Java 8 满足旧版本 Java 8 需求并被直接采用',
      !!pick8.java && pick8.java.path === j8 && pick8.java.major === 8);

    // 4. 系统 PATH 中没有 unzip 时自动降级到 adm-zip
    const outFallback = path.join(root, 'fallback-out');
    fs.mkdirSync(outFallback, { recursive: true });
    const oldPath = process.env.PATH;
    try {
      process.env.PATH = path.join(root, 'empty-path');
      fs.mkdirSync(process.env.PATH, { recursive: true });
      await java.extractZip(zipPath, outFallback);
    } finally {
      process.env.PATH = oldPath;
    }
    ok('缺少 unzip 时自动降级 adm-zip 仍能完成解压',
      fs.existsSync(path.join(outFallback, 'jdk-21.0.5+11', 'Contents', 'Home', 'bin', 'java')));

    // 5. 本地模拟 Adoptium / 南京大学镜像 / GitHub 校验文件：完整走 installJava 下载→解压→探测→缓存；失败时清理半成品
    const mirrorHost = 'https://mirrors.nju.edu.cn/adoptium/';
    const officialHost = 'https://api.adoptium.net/v3/';
    const githubChecksumPrefix = 'https://github.com/adoptium/';
    const server = http.createServer((req, res) => {
      server.hits = server.hits || {};
      server.hits[req.url] = (server.hits[req.url] || 0) + 1;
      let body = null;
      let type = 'application/zip';
      if (req.url === '/jdk.zip' || req.url === '/jdk.tar.gz' || req.url === '/official.tar.gz' || req.url === '/mirror.tar.gz' || req.url === '/mirror-fast.tar.gz') {
        body = /tar\.gz$/.test(req.url) ? tgzBuf : zipBuf;
        if (req.url === '/mirror.tar.gz' && server.mirrorCorrupt) {
          // 模拟代理/磁盘损坏：字节数不变但内容损坏，可用于复现“同大小坏包被缓存复用”
          body = Buffer.from(tgzBuf);
          body.fill(0, 0, 64);
        }
        if (/tar\.gz$/.test(req.url)) type = 'application/gzip';
      } else if (req.url === '/bad.zip') {
        body = Buffer.from('not a real zip');
      } else if (req.url === '/slow.zip') {
        // 模拟下载到一半被启动取消：只发 100 字节并保持连接
        res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': zipBuf.length });
        res.write(zipBuf.subarray(0, 100));
        return;
      } else if (req.url === '/broken.tar.gz' || req.url === '/broken.zip') {
        res.writeHead(500, { 'Content-Type': 'text/plain' });
        res.end('upstream broken');
        return;
      }
      if (body && req.headers.range === 'bytes=0-0') {
        res.writeHead(206, {
          'Content-Type': type,
          'Content-Range': `bytes 0-0/${body.length}`,
          'Content-Length': 1,
          'Accept-Ranges': 'bytes',
        });
        res.end(body.subarray(0, 1));
        return;
      }
      if (body) {
        res.writeHead(200, { 'Content-Type': type, 'Content-Length': body.length });
        res.end(body);
        return;
      }
      res.writeHead(404); res.end('not found');
    });
    server.card = 'good';
    server.officialFail = false;
    server.officialTar = false;
    server.officialBroken = false;
    server.mirrorMode = 'fail';
    server.mirrorFailCount = 0;
    server.mirrorChecksumFail = false;
    server.mirrorCorrupt = false;
    server.mirrorName = 'OpenJDK21U-jdk_x64_linux_hotspot_21.0.5_11.tar.gz';
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const originalFetch = global.fetch;
    let apiCalls = 0;
    let mirrorCalls = 0;
    let checksumCalls = 0;
    global.fetch = async (url, init) => {
      const u = typeof url === 'string' ? url : (url && url.url) || String(url);
      if (u.startsWith(officialHost)) {
        apiCalls++;
        if (server.officialFail) throw new TypeError('fetch failed');
        const slow = server.card === 'slow';
        const good = server.card === 'good';
        const body = good ? zipBuf : Buffer.from('not a real zip');
        if (server.officialTar) {
          const name = server.officialBroken
            ? 'OpenJDK21U-jdk_x64_linux_hotspot_21.0.5_11_broken.tar.gz'
            : server.mirrorName;
          const pkg = { name, link: `${base}/${server.officialBroken ? 'broken.tar.gz' : 'official.tar.gz'}`, size: tgzBuf.length, checksum: sha256(tgzBuf) };
          return new Response(JSON.stringify([{ release_name: 'jdk-21.0.5+11', version: { semver: '21.0.5+11' }, binary: { package: pkg } }]), {
            status: 200, headers: { 'Content-Type': 'application/json' },
          });
        }
        const pkg = slow
          ? { name: 'OpenJDK21U-jdk_x64_linux_hotspot_21.0.5_11.zip', link: `${base}/slow.zip`, size: zipBuf.length, checksum: sha256(zipBuf) }
          : {
              name: good ? 'OpenJDK21U-jdk_x64_linux_hotspot_21.0.5_11.zip' : 'OpenJDK21U-jdk_x64_linux_hotspot_21.0.5_11_bad.zip',
              link: `${base}/${good ? 'jdk' : 'bad'}.zip`,
              size: body.length,
              checksum: sha256(body),
            };
        return new Response(JSON.stringify([{ release_name: 'jdk-21.0.5+11', version: { semver: '21.0.5+11' }, binary: { package: pkg } }]), {
          status: 200, headers: { 'Content-Type': 'application/json' },
        });
      }
      if (u.startsWith(mirrorHost)) {
        mirrorCalls++;
        if (server.mirrorFailCount > 0) {
          server.mirrorFailCount--;
          return new Response('mirror down', { status: 503 });
        }
        if (server.mirrorMode === 'fail') return new Response('mirror down', { status: 503 });
        if (!u.endsWith('/')) return new Response('not found', { status: 404 });
        const html = [
          '<tr><td><a href="OpenJDK21U-jdk_x64_linux_hotspot_21.0.4_1.tar.gz">OpenJDK21U-jdk_x64_linux_hotspot_21.0.4_1.tar.gz</a></td></tr>',
          `<tr><td><a href="${base}/mirror.tar.gz">${server.mirrorName}</a></td></tr>`,
          '<tr><td><a href="OpenJDK21U-jdk_x64_linux_hotspot_21.0.13.1_2_debugimage.tar.gz">OpenJDK21U-jdk_x64_linux_hotspot_21.0.13.1_2_debugimage.tar.gz</a></td></tr>',
        ].join('\n');
        return new Response(html, { status: 200, headers: { 'Content-Type': 'text/html' } });
      }
      if (u.startsWith(githubChecksumPrefix)) {
        checksumCalls++;
        if (server.mirrorChecksumFail) return new Response('not found', { status: 404 });
        return new Response(`${sha256(tgzBuf)}  ${server.mirrorName}\n`, { status: 200 });
      }
      return originalFetch(url, init);
    };
    try {
      const rootGood = path.join(root, 'install-good');
      const r1 = await java.installJava(21, { rootDir: rootGood });
      ok('installJava 模拟安装成功并识别嵌套 java 版本',
        r1.major === 21 && r1.cached === false && path.resolve(r1.path).startsWith(path.resolve(rootGood))
          && fs.existsSync(r1.path) && /jdk-21\.0\.5/.test(r1.path));
      const archiveDir = path.join(rootGood, 'java', 'downloads');
      ok('安装成功后清理下载的 Java 压缩包', fs.existsSync(archiveDir) && fs.readdirSync(archiveDir).length === 0);
      const beforeCachedCalls = apiCalls;
      const r2 = await java.installJava(21, { rootDir: rootGood });
      ok('再次安装直接复用已安装 Java（cached=true，不再请求下载接口）', r2.cached === true && apiCalls === beforeCachedCalls);

      server.card = 'bad';
      const rootBad = path.join(root, 'install-bad');
      let err = null;
      try {
        await java.installJava(21, { rootDir: rootBad });
      } catch (e) {
        err = e;
      }
      const badDir = path.join(rootBad, 'java', 'temurin-21');
      const badArchive = path.join(rootBad, 'java', 'downloads', 'OpenJDK21U-jdk_x64_linux_hotspot_21.0.5_11_bad.zip');
      ok('损坏压缩包解压失败时抛出可读错误并清理半成品目录，同时保留下载包供重试',
        !!err && /解压失败/.test(err.message) && !fs.existsSync(badDir) && fs.existsSync(badArchive));

      // 6. 下载途中收到启动取消信号：立即中止下载、清理临时文件且不进入解压
      server.card = 'slow';
      const rootSlow = path.join(root, 'install-cancel');
      const ac = new AbortController();
      const tCancel = Date.now();
      const pending = java.installJava(21, { rootDir: rootSlow, signal: ac.signal }).catch((e) => e);
      setTimeout(() => ac.abort(), 150);
      const cancelErr = await pending;
      const cancelDt = Date.now() - tCancel;
      const slowDir = path.join(rootSlow, 'java', 'temurin-21');
      const slowDownloads = path.join(rootSlow, 'java', 'downloads');
      const leftover = fs.existsSync(slowDownloads) ? fs.readdirSync(slowDownloads) : [];
      ok('installJava 下载中收到取消信号立即中止并清理临时文件',
        !!cancelErr && cancelErr.code === 'TASK_CANCELLED' && cancelDt < 1500 && !fs.existsSync(slowDir) && leftover.length === 0);

      // 7. 已提前取消的信号在发起网络请求前就拒绝
      const acPre = new AbortController();
      acPre.abort();
      const beforeCalls = apiCalls;
      let preErr = null;
      try {
        await java.installJava(21, { rootDir: path.join(root, 'install-pre-cancel'), signal: acPre.signal });
      } catch (e) {
        preErr = e;
      }
      ok('已取消的信号在请求 Adoptium 前即返回 TASK_CANCELLED', !!preErr && preErr.code === 'TASK_CANCELLED' && apiCalls === beforeCalls);

      // 8. 取消旧安装后不等旧流程收尾立即重新安装同一 Java：按安装目录串行，新安装不被旧清理破坏
      server.card = 'slow';
      server.hits = {};
      const rootRace = path.join(root, 'install-race');
      const acRace = new AbortController();
      const firstRace = java.installJava(21, { rootDir: rootRace, signal: acRace.signal }).catch((e) => e);
      const waitRaceStart = Date.now() + 2000;
      while ((server.hits['/slow.zip'] || 0) < 1 && Date.now() < waitRaceStart) await new Promise((r) => setTimeout(r, 20));
      acRace.abort();
      server.card = 'good';
      const secondRace = java.installJava(21, { rootDir: rootRace });
      const [firstRaceErr, secondRaceRes] = await Promise.all([firstRace, secondRace]);
      const raceArchiveDir = path.join(rootRace, 'java', 'downloads');
      const raceLeftover = fs.existsSync(raceArchiveDir) ? fs.readdirSync(raceArchiveDir) : [];
      ok('取消旧 Java 安装后立即重试同版本会等待旧清理完成并成功安装',
        !!firstRaceErr && firstRaceErr.code === 'TASK_CANCELLED'
          && !!secondRaceRes && secondRaceRes.major === 21 && secondRaceRes.cached === false
          && fs.existsSync(secondRaceRes.path) && raceLeftover.length === 0);
      // 9. Adoptium 官方 API 不可达（fetch failed）：自动切南京大学镜像完成元数据、校验与安装
      server.officialFail = true;
      server.mirrorMode = 'ok';
      server.mirrorFailCount = 0;
      const mirrorLogs = [];
      const rootMirrorMeta = path.join(root, 'install-mirror-meta');
      const rMirrorMeta = await java.installJava(21, { rootDir: rootMirrorMeta, onLog: (m) => mirrorLogs.push(m) });
      ok('Adoptium 元数据 fetch failed 时自动切南京大学镜像完成 Java 21 安装并校验 SHA-256',
        rMirrorMeta.major === 21 && rMirrorMeta.cached === false && fs.existsSync(rMirrorMeta.path)
          && mirrorLogs.some((m) => /Adoptium 官方源不可用/.test(m))
          && mirrorLogs.some((m) => /南京大学开源镜像站/.test(m))
          && mirrorLogs.some((m) => /下载 OpenJDK21U-jdk_x64_linux_hotspot_21\.0\.5_11\.tar\.gz/.test(m)));
      ok('镜像回退安装完成后清理下载目录安装包',
        fs.existsSync(path.join(rootMirrorMeta, 'java', 'downloads'))
          && fs.readdirSync(path.join(rootMirrorMeta, 'java', 'downloads')).length === 0);

      // 10. 官方元数据可用且镜像有同名同大小包：优先从镜像下载，并继续用官方 SHA-256 校验
      server.officialFail = false;
      server.officialTar = true;
      server.officialBroken = false;
      server.mirrorMode = 'ok';
      server.hits = {};
      const preferLogs = [];
      const rootPrefer = path.join(root, 'install-prefer-mirror');
      const rPrefer = await java.installJava(21, { rootDir: rootPrefer, onLog: (m) => preferLogs.push(m) });
      ok('官方元数据可用时优先从南京大学镜像下载同名包并用官方 SHA-256 校验',
        rPrefer.major === 21 && rPrefer.cached === false
          && (server.hits['/mirror.tar.gz'] || 0) >= 1 && !(server.hits['/official.tar.gz'] || 0)
          && preferLogs.some((m) => /南京大学开源镜像站（官方校验）/.test(m)));

      // 11. 官方下载失败（HTTP 500）且此前镜像探测超时：安装阶段再次解析镜像并回退下载成功
      server.officialFail = false;
      server.officialTar = true;
      server.officialBroken = true;
      server.mirrorMode = 'ok';
      server.mirrorFailCount = 1; // 第一次（官方元数据后的镜像探测）失败，下载失败后的回退成功
      server.mirrorName = 'OpenJDK21U-jdk_x64_linux_hotspot_21.0.5_11.tar.gz';
      server.hits = {};
      const fallbackLogs = [];
      const rootDlFallback = path.join(root, 'install-download-fallback');
      const rDlFallback = await java.installJava(21, { rootDir: rootDlFallback, onLog: (m) => fallbackLogs.push(m) });
      ok('官方安装包下载失败后自动回退南京大学镜像完成下载与安装',
        rDlFallback.major === 21 && rDlFallback.cached === false
          && (server.hits['/mirror.tar.gz'] || 0) >= 1
          && fallbackLogs.some((m) => /Adoptium 官方下载失败/.test(m) && /南京大学开源镜像站/.test(m)));

      // 12. 官方源与镜像均不可用：报错明确列出两个来源，不再只显示含糊的 fetch failed
      server.officialFail = true;
      server.officialTar = false;
      server.mirrorMode = 'fail';
      server.hits = {};
      let bothErr = null;
      try {
        await java.installJava(21, { rootDir: path.join(root, 'install-both-fail') });
      } catch (e) {
        bothErr = e;
      }
      ok('官方源与镜像均不可用时错误提示包含两个来源与原因',
        !!bothErr && /下载源均不可用/.test(bothErr.message) && /Adoptium 官方源/.test(bothErr.message)
          && /南京大学开源镜像站/.test(bothErr.message) && bothErr.code !== 'TASK_CANCELLED');
      // 13. 镜像无校验文件时同大小坏包不得被缓存复用：解压失败清理坏包，重试重新下载后成功
      server.officialFail = true;
      server.officialTar = false;
      server.mirrorMode = 'ok';
      server.mirrorFailCount = 0;
      server.mirrorChecksumFail = true;
      server.mirrorCorrupt = true;
      server.hits = {};
      const rootNoSum = path.join(root, 'install-mirror-nosum');
      let noSumErr = null;
      try {
        await java.installJava(21, { rootDir: rootNoSum });
      } catch (e) {
        noSumErr = e;
      }
      const noSumArchive = path.join(rootNoSum, 'java', 'downloads', server.mirrorName);
      const noSumDir = path.join(rootNoSum, 'java', 'temurin-21');
      ok('镜像无校验文件且安装包损坏时清理未校验坏包，避免同大小坏包被永久复用',
        !!noSumErr && /解压失败/.test(noSumErr.message) && !fs.existsSync(noSumDir) && !fs.existsSync(noSumArchive));
      server.mirrorCorrupt = false;
      server.hits = {};
      const rNoSumRetry = await java.installJava(21, { rootDir: rootNoSum });
      ok('镜像无校验文件时损坏包重试会重新下载并完成安装',
        rNoSumRetry.major === 21 && rNoSumRetry.cached === false && fs.existsSync(rNoSumRetry.path)
          && (server.hits['/mirror.tar.gz'] || 0) >= 1);
      server.mirrorChecksumFail = false;
      server.officialFail = false;
      server.mirrorMode = 'fail';
      server.mirrorFailCount = 0;
    } finally {
      global.fetch = originalFetch;
      await new Promise((r) => server.close(r));
    }
  }

  console.log(`\nJava 自动安装回归：${pass}/${pass} 通过`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => fs.rmSync(root, { recursive: true, force: true }));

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

    // 5. 本地模拟 Adoptium：完整走 installJava 下载→解压→探测→缓存；失败时清理半成品
    const server = http.createServer((req, res) => {
      server.hits = server.hits || {};
      server.hits[req.url] = (server.hits[req.url] || 0) + 1;
      const body = server.card === 'bad' ? Buffer.from('not a real zip') : zipBuf;
      if (req.url === '/jdk.zip' || req.url === '/bad.zip') {
        res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': body.length });
        res.end(body);
        return;
      }
      if (req.url === '/slow.zip') {
        // 模拟下载到一半被启动取消：只发 100 字节并保持连接
        res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': zipBuf.length });
        res.write(zipBuf.subarray(0, 100));
        return;
      }
      res.writeHead(404); res.end('not found');
    });
    server.card = 'good';
    await new Promise((r) => server.listen(0, '127.0.0.1', r));
    const base = `http://127.0.0.1:${server.address().port}`;
    const originalFetch = global.fetch;
    let apiCalls = 0;
    global.fetch = async (url, init) => {
      const u = typeof url === 'string' ? url : (url && url.url) || String(url);
      if (u.startsWith('https://api.adoptium.net/v3/')) {
        apiCalls++;
        const slow = server.card === 'slow';
        const good = server.card === 'good';
        const body = good ? zipBuf : Buffer.from('not a real zip');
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
    } finally {
      global.fetch = originalFetch;
      await new Promise((r) => server.close(r));
    }
  }

  console.log(`\nJava 自动安装回归：${pass}/${pass} 通过`);
}

main().catch((e) => { console.error(e); process.exit(1); }).finally(() => fs.rmSync(root, { recursive: true, force: true }));

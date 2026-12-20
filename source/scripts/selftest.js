'use strict';
/**
 * 自检脚本：不启动界面，直接跑真实下载链路，验证核心可用
 * 用法： node scripts/selftest.js [版本号] [--full]
 *   --full 会连同资源文件(assets)一起下载（体积较大）
 */
const fs = require('fs');
const os = require('os');
const path = require('path');

const { Config, MIRROR_HOSTS } = require('../core/config');
const net = require('../core/net');
const versions = require('../core/version');
const { installVersion } = require('../core/install');
const launch = require('../core/launch');
const fabric = require('../core/fabric');
const modrinth = require('../core/modrinth');
const { pickBestJava } = require('../core/java');
const { mergeVersionJson } = require('../core/version');

const args = process.argv.slice(2);
const versionId = args.find((a) => !a.startsWith('--')) || '1.21.4';
const full = args.includes('--full');
const gameDir = process.env.PCL2_TEST_DIR || path.join(os.tmpdir(), 'pcl2-selftest');

const log = (...a) => console.log(...a);

(async () => {
  const t0 = Date.now();
  log('========================================');
  log('StartPro 核心自检');
  log('游戏目录:', gameDir);
  log('目标版本:', versionId, full ? '(含资源文件)' : '(跳过资源文件，仅测客户端/依赖库)');
  log('========================================');

  // 1. 版本清单
  const manifest = await net.fetchJson(MIRROR_HOSTS.official.versionManifest);
  log(`[1/6] 版本清单 OK：${manifest.versions.length} 个版本，最新 ${manifest.latest.release}`);

  // 2. 安装
  let lastPct = -1;
  let lastPhase = '';
  const onProgress = (p) => {
    const pct = p.total ? Math.round((p.current / p.total) * 100) : 0;
    if (p.phase !== lastPhase || pct - lastPct >= 20 || pct === 100) {
      log(`      · ${p.title} ${p.detail} ${p.total ? `(${pct}%)` : ''}`);
      lastPct = pct;
      lastPhase = p.phase;
    }
  };
  await installVersion(versionId, {
    gameDir,
    mirror: 'official',
    manifest,
    skipAssets: !full,
    onProgress,
  });
  log(`[2/6] 安装完成：${versionId}`);

  // 3. 本地扫描
  const local = versions.listLocalVersions(gameDir);
  log(`[3/6] 本地版本扫描：${local.map((v) => `${v.id}(${v.loader || '原版'}, ${(v.size / 1048576).toFixed(1)}MB)`).join(', ') || '空'}`);

  const jar = launch.resolveClientJar(versionId, gameDir) || path.join(versions.versionDir(gameDir, versionId), `${versionId}.jar`);
  let jarSize = 0;
  let jarCheck = '文件不存在';
  let jarOk = false;
  if (fs.existsSync(jar)) {
    jarSize = fs.statSync(jar).size;
    const expectedSha1 = ((mergeVersionJson(versionId, gameDir).downloads || {}).client || {}).sha1 || '';
    if (expectedSha1) {
      const actualSha1 = await net.sha1File(jar);
      jarOk = actualSha1 === expectedSha1;
      jarCheck = jarOk ? `SHA-1 与官方清单一致` : `SHA-1 不一致（清单 ${expectedSha1.slice(0, 12)}…，实际 ${actualSha1.slice(0, 12)}…）`;
    } else {
      // 自建/整合包版本没有官方下载清单时，只要求非空可读，不再用固定体积阈值误判旧版本小 jar
      jarOk = jarSize > 0;
      jarCheck = jarOk ? '非空（无官方 SHA-1 可比对）' : '空文件';
    }
  }
  log(`      客户端 jar：${(jarSize / 1048576).toFixed(1)} MB ${jarOk ? '✓ ' + jarCheck : '✗ ' + jarCheck}`);

  // 4. 启动参数
  const acc = { name: 'Steve', type: 'offline' };
  const built = launch.buildLaunch({
    versionId,
    gameDir,
    isolation: true,
    account: acc,
    maxMemory: 2048,
  });
  log(`[4/6] 启动参数构建 OK：mainClass=${built.mainClass}，classpath=${built.classpath.length} 项，Java 要求=${built.requiresJava || '未标注'}`);
  log(`      内存=${built.memory}MB，natives=${built.natives}`);
  const missingCp = built.classpath.filter((p) => !fs.existsSync(p));
  log(`      classpath 缺失文件：${missingCp.length} 个${missingCp.length ? ' → ' + missingCp.slice(0, 3).map((p) => path.basename(p)).join(', ') : ''}`);
  log(`      命令行片段：${built.full.slice(0, 180)}…`);

  // 5. Java
  const javas = await launch.detectJavaList([]);
  log(`[5/6] 检测到 Java ${javas.length} 个：${javas.map((j) => j.major).join(', ')}`);
  const need = built.requiresJava;
  const fit = need ? pickBestJava(javas, need) : null;
  log(`      ${need ? (fit ? `找到兼容 Java ${fit.major}：${fit.path}` : `缺少兼容 Java ${need}（启动时会按设置自动安装）`) : '版本未标注 Java 要求'}`);

  // 6. Fabric（基于已安装的原版；旧版本不在 Fabric 支持列表时直接跳过，避免请求不受支持的 profile 长时间超时）
  try {
    const supported = await fabric.listGameVersions();
    if (!supported.some((v) => v.id === versionId)) {
      log(`[6/6] 跳过 Fabric：${versionId} 不在 Fabric 官方支持版本列表中（1.14 以下旧版本本身不支持）`);
    } else {
      const loaders = await fabric.listLoaders();
      const loader = loaders[0].version;
      const r = await fabric.installFabric({
        gameVersion: versionId,
        loaderVersion: loader,
        gameDir,
        installBase: false,
        onProgress: () => {},
      });
      const fabBuilt = launch.buildLaunch({ versionId: r.id, gameDir, isolation: true, account: acc });
      log(`[6/6] Fabric 安装 OK：${r.id}，合并后 mainClass=${fabBuilt.mainClass}，classpath=${fabBuilt.classpath.length} 项`);
    }
  } catch (e) {
    log(`[6/6] Fabric 安装失败：${e.message}`);
  }

  // 附加：Modrinth
  try {
    const r = await modrinth.search({ query: 'sodium', type: 'mod', gameVersion: versionId, limit: 3 });
    log(`[附加] Modrinth 搜索 OK：${r.total} 条结果，首条 ${r.hits[0] && r.hits[0].title}`);
  } catch (e) {
    log(`[附加] Modrinth 搜索失败：${e.message}`);
  }

  // 7. 用假 java 验证启动链路（参数拼装、进程创建、日志回传）
  try {
    const fakeJava = path.join(os.tmpdir(), 'pcl2-fake-java.sh');
    fs.writeFileSync(
      fakeJava,
      '#!/bin/sh\n' +
      'last=""\n' +
      'for a in "$@"; do last="$a"; done\n' +
      'echo "[FAKE-JAVA] args=$# first=$1 last=$last"\n' +
      'echo "[FAKE-JAVA] mainClass=$last"\n' +
      'exit 0\n',
      { mode: 0o755 }
    );
    const r = launch.launchGame(
      { versionId, gameDir, isolation: true, account: acc, javaPath: fakeJava, maxMemory: 1024 },
      { onLog: (line) => log('      launch> ' + line) }
    );
    const fakeCode = await new Promise((resolve) => r.proc.on('close', resolve));
    if (fakeCode !== 0) throw new Error(`假 Java 进程退出码 ${fakeCode}`);
    log(`[7/7] 启动链路 OK：日志已写入 ${r.logFile}`);
  } catch (e) {
    log(`[7/7] 启动链路失败：${e.message}`);
  }

  log('========================================');
  log(`自检结束，用时 ${((Date.now() - t0) / 1000).toFixed(1)} s`);
})().catch((e) => {
  console.error('自检失败：', e);
  process.exit(1);
});

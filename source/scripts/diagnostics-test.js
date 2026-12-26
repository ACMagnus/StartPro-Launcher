'use strict';
/**
 * 全面检查引擎测试：构造完整版本 / 缺库版本，验证通过项和失败项都能正确识别。
 *   node scripts/diagnostics-test.js
 */
const fs = require('fs');
const path = require('path');
const os = require('os');
const { runDiagnostics, requiredJava } = require('../core/diagnostics');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ps-diag-'));
const gameDir = path.join(root, 'game');
const verDir = path.join(gameDir, 'versions', '1.21.4');
fs.mkdirSync(verDir, { recursive: true });
fs.mkdirSync(path.join(gameDir, 'assets', 'indexes'), { recursive: true });
fs.mkdirSync(path.join(gameDir, 'assets', 'objects'), { recursive: true });
fs.writeFileSync(path.join(gameDir, 'assets', 'indexes', 'test.json'), '{}');

const validJar = Buffer.alloc(22);
validJar.writeUInt32LE(0x06054b50, 0); // 合法 ZIP 的 EOCD，供客户端 jar 有效性校验识别
const baseJson = {
  id: '1.21.4', type: 'release', mainClass: 'net.minecraft.client.main.Main',
  assetIndex: { id: 'test' }, assets: 'test', javaVersion: { majorVersion: 21 },
  libraries: [], downloads: { client: { size: validJar.length } },
};
fs.writeFileSync(path.join(verDir, '1.21.4.json'), JSON.stringify(baseJson));
fs.writeFileSync(path.join(verDir, '1.21.4.jar'), validJar);

const java = path.join(root, 'java21');
fs.writeFileSync(java, '#!/bin/sh\necho \'openjdk version "21.0.1" 2023-10-17\' >&2\n');
fs.chmodSync(java, 0o755);

// 缺一个依赖库的版本
const badDir = path.join(gameDir, 'versions', '2.0');
fs.mkdirSync(badDir, { recursive: true });
const missingLib = { name: 'com.example:missing:1.0', downloads: { artifact: { path: 'com/example/missing/1.0/missing-1.0.jar', url: 'https://example.invalid/x.jar', size: 1 } } };
fs.writeFileSync(path.join(badDir, '2.0.json'), JSON.stringify({
  id: '2.0', type: 'release', mainClass: 'x', assetIndex: { id: 'test' }, assets: 'test',
  javaVersion: { majorVersion: 21 }, downloads: { client: {} },
  // 官方版本 JSON 可能存在完全重复的依赖库条目，检查结果必须按唯一库统计
  libraries: [missingLib, missingLib],
}));
fs.writeFileSync(path.join(badDir, '2.0.jar'), 'jar');

// 主依赖存在但旧版 natives 分类器 jar 缺失
const nativeMissingDir = path.join(gameDir, 'versions', '1.8.9-diag');
fs.mkdirSync(nativeMissingDir, { recursive: true });
const osKey = process.platform === 'win32' ? 'windows' : process.platform === 'darwin' ? 'osx' : 'linux';
const clsKey = 'natives-' + (process.arch === 'ia32' ? '32' : '64');
const nativeArtifactPath = 'com/example/natives/1.0/natives-1.0-' + clsKey + '.jar';
fs.mkdirSync(path.join(gameDir, 'libraries', 'com', 'example', 'natives', '1.0'), { recursive: true });
fs.writeFileSync(path.join(gameDir, 'libraries', 'com', 'example', 'natives', '1.0', 'natives-1.0.jar'), 'artifact');
fs.writeFileSync(path.join(nativeMissingDir, '1.8.9-diag.json'), JSON.stringify({
  id: '1.8.9-diag', type: 'release', mainClass: 'net.minecraft.client.main.Main',
  assetIndex: { id: 'test' }, assets: 'test', javaVersion: { majorVersion: 8 },
  downloads: { client: { size: validJar.length } },
  libraries: [{
    name: 'com.example:natives:1.0',
    natives: { [osKey]: 'natives-${arch}' },
    downloads: {
      artifact: { path: 'com/example/natives/1.0/natives-1.0.jar', url: 'https://example.invalid/a.jar', size: 8 },
      classifiers: { [clsKey]: { path: nativeArtifactPath, url: 'https://example.invalid/b.jar', size: 128 } },
    },
  }],
}));
fs.writeFileSync(path.join(nativeMissingDir, '1.8.9-diag.jar'), validJar);

(async () => {
  const common = {
    gameDir, javaPath: java, maxMemory: 2048, totalMem: 16384, freeMem: 9000,
    mirror: 'bmclapi', accounts: [{ id: 'u', name: 'Steve', type: 'offline' }],
    selectedAccount: 'u', logs: [], skipNetwork: true, appVersion: '1.0.5',
    runtime: { electron: '33.4.11', platform: 'linux', arch: 'x64' },
  };
  const good = await runDiagnostics({ ...common, versionId: '1.21.4' });
  const bad = await runDiagnostics({ ...common, versionId: '2.0' });

  const goodFail = good.checks.filter((c) => c.status === 'fail');
  const badFail = bad.checks.filter((c) => c.status === 'fail');
  console.log('完整版本：', good.ok, good.score, good.counts, goodFail.map((c) => c.id));
  console.log('缺库版本：', bad.ok, bad.score, bad.counts, badFail.map((c) => c.id));

  // Java 17 版本 + 仅提供 Java 21：启动链路允许 Java 21 运行，诊断也必须判定匹配，不能误报失败
  const oldDir = path.join(gameDir, 'versions', '1.17.1');
  fs.mkdirSync(oldDir, { recursive: true });
  fs.writeFileSync(path.join(oldDir, '1.17.1.json'), JSON.stringify({
    id: '1.17.1', type: 'release', mainClass: 'net.minecraft.client.main.Main',
    assetIndex: { id: 'test' }, assets: 'test', javaVersion: { majorVersion: 17 },
    libraries: [], downloads: { client: { size: validJar.length } },
  }));
  fs.writeFileSync(path.join(oldDir, '1.17.1.jar'), validJar);
  const nativeDiag = await runDiagnostics({ ...common, versionId: '1.8.9-diag', javaPath: java });
  const nativeDiagLib = nativeDiag.checks.find((c) => c.id === 'libraries');
  const legacy = await runDiagnostics({ ...common, versionId: '1.17.1' });
  const legacyJava = legacy.checks.find((c) => c.id === 'match');
  console.log('Java 17 版本 + Java 21 环境：', legacy.ok, legacy.score, legacyJava && legacyJava.status, legacyJava && legacyJava.detail);

  // 外置登录账号用 server 保存认证服务器，全面检查不能误报缺少服务器地址
  const authGood = await runDiagnostics({
    ...common, versionId: '1.21.4',
    accounts: [{ id: 'ext', name: 'ExtUser', type: 'authlib', server: 'https://example.org/api/yggdrasil' }], selectedAccount: 'ext',
  });
  const authBad = await runDiagnostics({
    ...common, versionId: '1.21.4',
    accounts: [{ id: 'ext2', name: 'ExtUser2', type: 'authlib' }], selectedAccount: 'ext2',
  });
  const authGoodWarn = authGood.checks.some((c) => c.id === 'authlib');
  const authBadWarn = (authBad.checks.find((c) => c.id === 'authlib') || {}).status === 'warn';
  console.log('外置账号诊断：', authGoodWarn ? '误报' : '正常', authBadWarn ? '缺地址告警正常' : '缺地址漏报');

  // 网络检查：按当前实际使用的下载源给出正确方向的切换建议，不能无论哪边挂了都只建议切 BMCLAPI
  const netCase = async (mirror, failKinds) => {
    const origFetch = global.fetch;
    global.fetch = async (url) => {
      const u = String(url);
      const kind = u.includes('launchermeta.mojang.com') ? 'official' : u.includes('bmclapi2.bangbang93.com') ? 'bmcl' : u.includes('api.modrinth.com') ? 'modrinth' : 'other';
      if (failKinds.includes(kind)) throw new Error(kind + ' down');
      return { ok: true, status: 200, body: { cancel: async () => {} } };
    };
    try {
      return await runDiagnostics({ ...common, skipNetwork: false, mirror, versionId: '1.21.4' });
    } finally {
      global.fetch = origFetch;
    }
  };
  const netBmclDown = await netCase('bmclapi', ['bmcl']);
  const netBmclCheck = netBmclDown.checks.find((c) => c.id === 'manifest');
  const netOfficialDown = await netCase('official', ['official']);
  const netOfficialCheck = netOfficialDown.checks.find((c) => c.id === 'manifest');
  const netBothDown = await netCase('bmclapi', ['official', 'bmcl']);
  const netBothCheck = netBothDown.checks.find((c) => c.id === 'manifest');
  const netChosenOk = await netCase('bmclapi', ['official']);
  const netChosenCheck = netChosenOk.checks.find((c) => c.id === 'manifest');
  console.log('网络镜像诊断：', netBmclCheck && netBmclCheck.fix && netBmclCheck.fix.label,
    netOfficialCheck && netOfficialCheck.fix && netOfficialCheck.fix.label, netBothCheck && netBothCheck.fix && netBothCheck.fix.label);

  let failed = 0;
  if (!good.ok) { console.error('完整版本不应失败'); failed++; }
  if (goodFail.length) { console.error('完整版本存在失败项'); failed++; }
  if (!badFail.some((c) => c.id === 'libraries')) { console.error('未识别缺失依赖库'); failed++; }
  else if (!/缺少 1\/1 个依赖库/.test((badFail.find((c) => c.id === 'libraries') || {}).detail || '')) {
    console.error('重复依赖库被重复计数：', (badFail.find((c) => c.id === 'libraries') || {}).detail);
    failed++;
  }
  if (bad.ok) { console.error('缺库版本不应通过'); failed++; }
  if (!legacyJava || legacyJava.status !== 'pass') { console.error('Java 17 版本使用 Java 21 时不应误报 Java 不匹配'); failed++; }
  const javaReqCases = [['26.4.1', 25], ['26.3', 25], ['26w14a', 25], ['1.21.11', 21], ['1.20.5', 21], ['1.20.4', 17], ['1.17.1', 17], ['1.16.5', 8]];
  const javaReqBad = javaReqCases.filter(([id, want]) => requiredJava(id) !== want);
  if (javaReqBad.length) { console.error('Java 需求回退推断错误：', javaReqBad.map(([id, want]) => id + ' 应为 ' + want + ' 实为 ' + requiredJava(id))); failed++; }
  if (!nativeDiagLib || nativeDiagLib.status !== 'fail' || !nativeDiagLib.detail.includes(path.basename(nativeArtifactPath))) {
    console.error('未识别缺失的 natives 分类器 jar：', nativeDiagLib && nativeDiagLib.detail);
    failed++;
  }
  if (authGoodWarn) { console.error('合法的外置账号被误报缺少验证服务器地址'); failed++; }
  if (!authBadWarn) { console.error('缺少验证服务器地址的外置账号未被警告'); failed++; }
  if (!netBmclCheck || netBmclCheck.status !== 'warn' || !netBmclCheck.fix || netBmclCheck.fix.label !== '切换官方源' || netBmclCheck.fix.mirror !== 'official') {
    console.error('BMCLAPI 不可用而官方源可用时，未建议切换官方源：', netBmclCheck);
    failed++;
  }
  if (!netOfficialCheck || netOfficialCheck.status !== 'warn' || !netOfficialCheck.fix || netOfficialCheck.fix.label !== '切换 BMCLAPI' || netOfficialCheck.fix.mirror !== 'bmclapi') {
    console.error('官方源不可用而 BMCLAPI 可用时，未建议切换 BMCLAPI：', netOfficialCheck);
    failed++;
  }
  if (!netBothCheck || netBothCheck.status !== 'fail' || !netBothCheck.fix || netBothCheck.fix.act !== 'settings' || netBothCheck.fix.mirror) {
    console.error('两个源均失败时提示异常：', netBothCheck);
    failed++;
  }
  if (!netChosenCheck || netChosenCheck.status !== 'pass' || netChosenCheck.fix) {
    console.error('当前源可用时不应误报或出现修复按钮：', netChosenCheck);
    failed++;
  }
  fs.rmSync(root, { recursive: true, force: true });
  if (failed) process.exit(1);
  console.log('全面检查引擎测试通过');
})().catch((e) => { console.error(e); fs.rmSync(root, { recursive: true, force: true }); process.exit(1); });

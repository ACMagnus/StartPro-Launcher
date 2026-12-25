'use strict';
/**
 * 崩溃分析离线测试：latest.log 超 2MB 时读取尾部异常堆栈、crash-report 读取顶部 Description。
 * 运行：node scripts/crash-test.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { analyze, collectCandidates, crashDirs, readHead, readTail } = require('../core/crash');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spl-crash-test-'));
let pass = 0;
const ok = (name, cond) => {
  assert(cond, name);
  pass++;
  console.log('PASS', name);
};

function writeAt(file, text, mtimeSec) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, text, 'utf8');
  if (mtimeSec) fs.utimesSync(file, new Date(mtimeSec * 1000), new Date(mtimeSec * 1000));
}

try {
  // 1. readTail 截断位置落在行中间时丢掉半行，不把乱码当成正文
  const sample = path.join(root, 'tail-sample.txt');
  fs.writeFileSync(sample, 'AAAA\nBBBB\nCCCC\n', 'utf8');
  ok('readTail 按字节截断后丢弃不完整的首行', readTail(sample, 9) === 'CCCC\n' && readTail(sample, 100) === 'AAAA\nBBBB\nCCCC\n');
  ok('readHead 正确读取文件开头', readHead(sample, 5) === 'AAAA\n');

  // 2. 日志超过 2MB 且异常在最后：必须读取尾部才能提取原因与内存建议
  const gameDir = path.join(root, 'game');
  const vdir = path.join(gameDir, 'versions', '1.17.1');
  const logFile = path.join(vdir, 'logs', 'latest.log');
  const fillerLine = `${'[12:00:00] [main/INFO]: '.padEnd(80, 'x')} no error here\n`;
  const count = Math.ceil((2.3 * 1024 * 1024) / Buffer.byteLength(fillerLine));
  const logText = fillerLine.repeat(count) + '[12:34:56] [Client thread/FATAL]: java.lang.OutOfMemoryError: Java heap space\n\tat net.minecraft.client.Minecraft.run(Minecraft.java:1)\n';
  writeAt(logFile, logText, 2000);
  ok('测试日志大小超过 2MB', fs.statSync(logFile).size > 2 * 1024 * 1024);
  const logRes = analyze({ gameDir, versionId: '1.17.1', isolation: true });
  ok('超长 latest.log 命中尾部 OutOfMemoryError 并给出内存建议',
    logRes.ok && logRes.kind === 'log' && /OutOfMemoryError/.test(logRes.summary)
      && logRes.tips.some((t) => /内存不足/.test(t)));

  // 3. crash-report 的 Description 在文件开头：保持读取头部
  const crashFile = path.join(vdir, 'crash-reports', 'crash-2026-12-21_02.00.00-client.txt');
  const crashText = `---- Minecraft Crash Report ----\n// Oops\n\nTime: 2026-12-21\nDescription: Rendering overlay crash\n\nSuspected Mods: Sodium, Iris\nCaused by: java.lang.NullPointerException: test\n` + 'x'.repeat(300);
  writeAt(crashFile, crashText, 2100);
  const crashRes = analyze({ gameDir, versionId: '1.17.1', isolation: true });
  ok('crash-reports 文件优先读取 Description 与 Suspected Mods',
    crashRes.ok && crashRes.kind === 'crash' && crashRes.summary === 'Description: Rendering overlay crash'
      && /Sodium, Iris/.test(crashRes.suspected));

  // 4. 版本隔离目录不存在时回退到游戏根目录 logs
  const rootGame = path.join(root, 'global-game');
  const rootLog = path.join(rootGame, 'logs', 'latest.log');
  writeAt(rootLog, '[' + 'y'.repeat(220) + '] java.lang.RuntimeException: Failed to load mod examplemod requires fabric-api\n', 2200);
  const fallbackRes = analyze({ gameDir: rootGame, versionId: 'not-installed', isolation: true });
  ok('隔离版本无日志时回退到全局 logs/latest.log',
    fallbackRes.ok && fallbackRes.file === rootLog && fallbackRes.kind === 'log' && /Failed to load mod/.test(fallbackRes.summary));

  // 5. 日志太短（<200B）不参与分析，给出明确提示
  const emptyGame = path.join(root, 'empty-game');
  writeAt(path.join(emptyGame, 'logs', 'latest.log'), 'short\n', 2300);
  const none = analyze({ gameDir: emptyGame, versionId: '', isolation: true });
  ok('过短日志被忽略并返回可读提示', none.ok === false && /没有找到/.test(none.error) && collectCandidates(emptyGame, '', true).length === 0);

  // 6. 崩溃目录白名单：版本隔离目录优先，关闭隔离/无版本时只保留全局并去重
  const isoDirs = crashDirs(gameDir, '1.17.1', true);
  ok('crashDirs 按版本目录优先列出崩溃与日志目录',
    isoDirs.length === 4
      && isoDirs[0] === path.join(vdir, 'crash-reports') && isoDirs[1] === path.join(vdir, 'logs')
      && isoDirs[2] === path.join(gameDir, 'crash-reports') && isoDirs[3] === path.join(gameDir, 'logs'));
  ok('crashDirs 关闭隔离或无版本时不重复列出全局目录',
    crashDirs(gameDir, '1.17.1', false).length === 2
      && crashDirs(gameDir, '', true).length === 2
      && crashDirs(gameDir, '1.17.1', false)[0] === path.join(gameDir, 'crash-reports')
      && crashDirs('', '1.17.1', true).length === 0);

  // 7. 符号链接边界：目录/文件指向游戏目录外时不参与崩溃分析，指向游戏目录内或整个游戏目录被软链时保持可用
  let symlinkReady = false;
  const externalLogsTarget = path.join(root, 'external-logs-target');
  writeAt(path.join(externalLogsTarget, 'latest.log'),
    '[12:00:00] [main/FATAL]: java.lang.OutOfMemoryError: external secret log\n' + 'z'.repeat(260), 4000);
  const externalLinkGame = path.join(root, 'external-link-game');
  fs.mkdirSync(externalLinkGame, { recursive: true });
  const externalLogsLink = path.join(externalLinkGame, 'logs');
  try {
    fs.symlinkSync(externalLogsTarget, externalLogsLink, process.platform === 'win32' ? 'junction' : 'dir');
    symlinkReady = true;
  } catch {}
  if (symlinkReady) {
    const externalDirCandidates = collectCandidates(externalLinkGame, '', true);
    const externalDirRes = analyze({ gameDir: externalLinkGame, versionId: '', isolation: true });
    ok('指向游戏目录外部的 logs 符号链接目录不参与崩溃分析并提示已忽略链接',
      externalDirCandidates.length === 0 && externalDirRes.ok === false
        && /没有找到/.test(externalDirRes.error) && /忽略/.test(externalDirRes.error) && /链接/.test(externalDirRes.error));
  } else {
    console.log('SKIP 当前平台无法创建目录符号链接，跳过外部崩溃目录边界断言');
  }

  if (symlinkReady) {
    const mixedGame = path.join(root, 'mixed-link-game');
    writeAt(path.join(mixedGame, 'logs', 'latest.log'),
      '[12:00:00] [main/ERROR]: java.lang.IllegalStateException: internal only failure\n' + 'q'.repeat(260), 4100);
    const externalReport = path.join(root, 'external-report.txt');
    writeAt(externalReport,
      '---- Minecraft Crash Report ----\nDescription: EXTERNAL_SECRET_SHOULD_NOT_LEAK\n' + 'e'.repeat(300), 9000);
    fs.mkdirSync(path.join(mixedGame, 'crash-reports'), { recursive: true });
    try {
      fs.symlinkSync(externalReport, path.join(mixedGame, 'crash-reports', 'crash-2999-01-01_00.00.00-client.txt'));
    } catch {}
    const mixedCandidates = collectCandidates(mixedGame, '', true);
    const mixedRes = analyze({ gameDir: mixedGame, versionId: '', isolation: true });
    ok('指向游戏目录外部的崩溃报告文件被忽略，仍分析目录内的真实日志',
      mixedCandidates.length === 1 && mixedRes.ok === true
        && mixedRes.file === path.join(mixedGame, 'logs', 'latest.log')
        && /internal only failure/.test(mixedRes.summary) && !/EXTERNAL_SECRET_SHOULD_NOT_LEAK/.test(mixedRes.excerpt));
  }

  if (symlinkReady) {
    const insideLinkGame = path.join(root, 'inside-link-game');
    const insideReportDir = path.join(insideLinkGame, 'actual-crash-reports');
    writeAt(path.join(insideReportDir, 'crash-2026-12-23_08.00.00-client.txt'),
      '---- Minecraft Crash Report ----\nDescription: Inside linked crash report\nSuspected Mods: Demo\nCaused by: java.lang.RuntimeException: inside\n' + 'i'.repeat(260), 4200);
    try {
      fs.symlinkSync(insideReportDir, path.join(insideLinkGame, 'crash-reports'), process.platform === 'win32' ? 'junction' : 'dir');
      const insideRes = analyze({ gameDir: insideLinkGame, versionId: '', isolation: true });
      ok('指向游戏目录内部的 crash-reports 符号链接仍可正常分析',
        insideRes.ok === true && insideRes.file === path.join(insideLinkGame, 'crash-reports', 'crash-2026-12-23_08.00.00-client.txt')
          && /Inside linked crash report/.test(insideRes.summary));
    } catch {
      console.log('SKIP 当前平台无法创建根内目录符号链接，跳过允许根内崩溃链接断言');
    }
  }

  if (symlinkReady) {
    const realLinkedGame = path.join(root, 'real-linked-game');
    writeAt(path.join(realLinkedGame, 'logs', 'latest.log'),
      '[12:00:00] [main/FATAL]: java.lang.IllegalArgumentException: symlinked game dir works\n' + 'g'.repeat(260), 4300);
    const linkedGameEntry = path.join(root, 'linked-game-entry');
    try {
      fs.symlinkSync(realLinkedGame, linkedGameEntry, process.platform === 'win32' ? 'junction' : 'dir');
      const linkedGameRes = analyze({ gameDir: linkedGameEntry, versionId: '', isolation: true });
      ok('整个游戏目录本身是符号链接时仍可分析其中的日志',
        linkedGameRes.ok === true && linkedGameRes.file === path.join(linkedGameEntry, 'logs', 'latest.log')
          && /symlinked game dir works/.test(linkedGameRes.summary));
    } catch {
      console.log('SKIP 当前平台无法创建游戏目录符号链接，跳过整目录软链断言');
    }
  }

  // 8. crash-reports 位置是普通文件时不应抛异常，而是视为没有可用崩溃目录
  const fileCrashGame = path.join(root, 'file-crash-game');
  writeAt(path.join(fileCrashGame, 'crash-reports'), 'not a directory', 2400);
  const fileCrashRes = analyze({ gameDir: fileCrashGame, versionId: '', isolation: true });
  ok('crash-reports 是普通文件时忽略并返回可读提示而不抛异常',
    fileCrashRes.ok === false && /没有找到/.test(fileCrashRes.error)
      && collectCandidates(fileCrashGame, '', true).length === 0);

  // 9. since（自动崩溃分析）：只接受本次启动后新写入的日志，旧报告不能误报成本次崩溃原因
  const sinceGame = path.join(root, 'since-game');
  const sinceCrashDir = path.join(sinceGame, 'versions', '1.20.1', 'crash-reports');
  writeAt(path.join(sinceCrashDir, 'crash-old.txt'),
    '---- Minecraft Crash Report ----\nDescription: OLD_CRASH_SHOULD_NOT_SHOW\n' + 'a'.repeat(280), 3000);
  const sinceOld = analyze({ gameDir: sinceGame, versionId: '1.20.1', isolation: true, since: 4000 * 1000 });
  ok('since 晚于全部日志时返回 stale 且不把旧崩溃当成本次原因',
    sinceOld.ok === false && sinceOld.stale === true
      && typeof sinceOld.latestMtime === 'number' && !('summary' in sinceOld));
  const freshLog = path.join(sinceGame, 'versions', '1.20.1', 'logs', 'latest.log');
  writeAt(freshLog,
    '[12:00:00] [main/FATAL]: java.lang.OutOfMemoryError: fresh crash after launch\n' + 'b'.repeat(280), 5000);
  const sinceFresh = analyze({ gameDir: sinceGame, versionId: '1.20.1', isolation: true, since: 4000 * 1000 });
  ok('since 存在更新的本次日志时优先分析新日志而非旧报告',
    sinceFresh.ok === true && sinceFresh.file === freshLog && sinceFresh.kind === 'log'
      && /fresh crash after launch/.test(sinceFresh.summary));
  const sinceNone = analyze({ gameDir: sinceGame, versionId: '1.20.1', isolation: true, since: 6000 * 1000 });
  ok('since 晚于新日志时同样返回 stale，不退回旧文件',
    sinceNone.ok === false && sinceNone.stale === true && sinceNone.latestMtime === 5000 * 1000);
  const sinceIgnored = analyze({ gameDir: sinceGame, versionId: '1.20.1', isolation: true, since: 'bad' });
  ok('非法 since 不会误触发 stale，手动分析保持原行为',
    sinceIgnored.ok === true && sinceIgnored.file === freshLog && !sinceIgnored.stale);
  const manualOldOnly = analyze({ gameDir: path.join(root, 'game'), versionId: '1.17.1', isolation: true });
  ok('不传 since 的手动分析仍可读取已有崩溃报告',
    manualOldOnly.ok === true && manualOldOnly.kind === 'crash' && /Rendering overlay crash/.test(manualOldOnly.summary));

  console.log(`\n崩溃分析测试：${pass}/${pass} 通过`);
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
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

  console.log(`\n崩溃分析测试：${pass}/${pass} 通过`);
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
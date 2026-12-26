'use strict';
/**
 * 启动器本地日志回归：级别过滤、轮转保留、敏感字段脱敏、单行格式、异常目录不抛出。
 * 运行：node scripts/logger-test.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { createLogger, normalizeLogLevel, redactText, sanitizeMeta } = require('../core/logger');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spl-logger-'));
let pass = 0;
const ok = (name, cond) => {
  assert(cond, name);
  pass++;
  console.log('PASS', name);
};

try {
  ok('非法日志级别统一回退 info，debug 保持不变', normalizeLogLevel('verbose') === 'info' && normalizeLogLevel('') === 'info' && normalizeLogLevel('debug') === 'debug');

  const dir = path.join(root, 'logs');
  const fixedTime = new Date('2026-12-21T07:30:00.000Z');
  const logger = createLogger({ dir, level: 'info', now: () => fixedTime, maxBytes: 1024 * 1024 });
  ok('日志目录不存在时自动创建', !fs.existsSync(dir) && logger.info('app', '启动器已启动', { version: '1.5.111' }) === true && fs.existsSync(logger.file));
  ok('默认 info 级别写入 info，debug 被过滤', logger.debug('window', '不应出现') === false && logger.info('settings', '保存设置', { keys: ['mirror'] }) === true);
  const first = fs.readFileSync(logger.file, 'utf8');
  const firstLines = first.trim().split('\n');
  ok(
    '日志为带时间戳的单行格式并包含元数据',
    firstLines.includes('2026-12-21T07:30:00.000Z [INFO] [settings] 保存设置 | {"keys":["mirror"]}')
      && firstLines.some((line) => /^2026-12-21T07:30:00\.000Z \[INFO\] \[app\] 启动器已启动 \|/.test(line))
      && !first.includes('不应出现')
  );

  logger.setLevel('debug');
  ok('切换到 debug 后记录调试信息', logger.debug('launch', '启动参数摘要', { memory: 'auto' }) === true && fs.readFileSync(logger.file, 'utf8').includes('[DEBUG] [launch] 启动参数摘要'));
  logger.setLevel('info');
  ok('切回 info 后再次过滤 debug', logger.debug('launch', '再次隐藏') === false && !fs.readFileSync(logger.file, 'utf8').includes('再次隐藏'));

  const secretMeta = {
    accessToken: 'SECRET_ACCESS_TOKEN',
    msRefreshToken: 'SECRET_REFRESH_TOKEN',
    aiApiKey: 'sk-SECRET_API_KEY',
    nested: { password: 'SECRET_PASSWORD', safe: 'visible', headers: { Authorization: 'Bearer SECRET_BEARER' } },
  };
  logger.info('settings', '登录信息\naccessToken=SECRET_INLINE_TOKEN Bearer SECRET_BEARER_2', secretMeta);
  logger.error('app', '异常', new Error('refresh failed token=SECRET_ERR_TOKEN'));
  const secretText = fs.readFileSync(logger.file, 'utf8');
  ok(
    '元数据与文本中的访问令牌、API Key、密码、Bearer 凭据均被脱敏',
    !/SECRET_ACCESS_TOKEN|SECRET_REFRESH_TOKEN|SECRET_API_KEY|SECRET_PASSWORD|SECRET_BEARER|SECRET_INLINE_TOKEN|SECRET_ERR_TOKEN/.test(secretText)
      && secretText.includes('"aiApiKey":"***"')
      && secretText.includes('"safe":"visible"')
      && secretText.includes('Bearer ***')
      && secretText.includes('ERROR: 异常')
  );
  ok(
    '消息中的换行被压平，不能伪造额外日志行',
    secretText.split('\n').filter((l) => /SECRET_|accessToken=/.test(l)).length <= 1
      && secretText.includes('登录信息 accessToken=*** Bearer ***')
  );
  ok(
    '脱敏工具可独立处理字符串与循环引用',
    redactText('api_key=abc123&x=1').includes('api_key=***')
      && sanitizeMeta((() => { const x = { token: 'abc' }; x.self = x; return x; })()).self === '[循环引用]'
  );
  const jsonSecret = '{"apiKey":"SECRET_JSON_KEY","nested":{"accessToken":"SECRET_JSON_TOKEN"},"refresh_token":"SECRET_JSON_REFRESH","safe":"visible"}';
  const jsonRedacted = redactText(jsonSecret);
  ok(
    'JSON 键值形式的 API Key、访问令牌与刷新令牌同样脱敏，普通字段保持不变',
    !/SECRET_JSON_KEY|SECRET_JSON_TOKEN|SECRET_JSON_REFRESH/.test(jsonRedacted)
      && jsonRedacted.includes('"apiKey":"***"') && jsonRedacted.includes('"accessToken":"***"')
      && jsonRedacted.includes('"refresh_token":"***"') && jsonRedacted.includes('"safe":"visible"')
  );

  // 轮转：maxBytes 最小 512，keep=3 表示 launcher.log + .1 + .2
  const rotDir = path.join(root, 'rotate');
  const rot = createLogger({ dir: rotDir, level: 'info', maxBytes: 512, keep: 3, now: () => fixedTime });
  for (let i = 0; i < 30; i++) rot.info('rotate', `line-${String(i).padStart(2, '0')} ${'x'.repeat(40)}`);
  const base = path.join(rotDir, 'launcher.log');
  const b1 = path.join(rotDir, 'launcher.1.log');
  const b2 = path.join(rotDir, 'launcher.2.log');
  const b3 = path.join(rotDir, 'launcher.3.log');
  ok('超过单文件上限后轮转并仅保留 keep 份', fs.existsSync(base) && fs.existsSync(b1) && fs.existsSync(b2) && !fs.existsSync(b3));
  ok('当前日志保留最新记录，最旧轮转文件被清理', fs.readFileSync(base, 'utf8').includes('line-29') && !fs.readFileSync(b2, 'utf8').includes('line-00'));
  ok('单份日志大小不超过上限（单行超限除外）', fs.statSync(base).size <= 512 && fs.statSync(b1).size <= 512 && fs.statSync(b2).size <= 512);
  ok('tail 返回最近 N 行', rot.tail(3).length === 3 && rot.tail(3)[2].includes('line-29') && rot.tail(3)[0].includes('line-27'));

  const blocked = path.join(root, 'not-a-dir');
  fs.writeFileSync(blocked, 'x');
  const broken = createLogger({ dir: path.join(blocked, 'logs'), level: 'info' });
  ok('日志目录不可写时写入返回 false 且不抛出异常', broken.info('app', '无法写入') === false && broken.debug('app', 'debug') === false && broken.tail(5).length === 0);
  ok('不可写目录读取最近日志与文件列表安全返回空', broken.readRecent(50, true).length === 0 && broken.listFiles().length === 0);

  // 日志查看器需要把轮转历史按时间顺序拼接；当前文件排在最前用于展示文件大小
  const currentLines = rot.tail(100);
  const combined = rot.readRecent(100, true);
  const seqs = combined.map((line) => Number((line.match(/line-(\d+)/) || [])[1])).filter(Number.isFinite);
  ok(
    'readRecent 合并轮转历史与当前日志并按时间升序',
    combined.length > currentLines.length && combined[combined.length - 1].includes('line-29')
      && combined[0].includes('line-') && seqs.length === combined.length && seqs.every((v, i) => i === 0 || v > seqs[i - 1])
  );
  ok(
    'readRecent 只取尾部行数，可关闭轮转历史',
    rot.readRecent(3, true).length === 3 && rot.readRecent(3, true)[2].includes('line-29') && rot.readRecent(3, true)[0].includes('line-27')
      && rot.readRecent(3, false).join('\n') === rot.tail(3).join('\n') && rot.readRecent(1, true).length === 1
  );
  const listed = rot.listFiles();
  ok(
    'listFiles 返回当前日志与历史轮转文件、当前日志置顶',
    listed.length === 3 && listed[0].current === true && listed[0].name === 'launcher.log' && listed.map((f) => f.name).join(',') === 'launcher.log,launcher.1.log,launcher.2.log'
      && listed.every((f) => f.current === (f.name === 'launcher.log') && f.bytes > 0 && f.bytes <= 512 && !isNaN(new Date(f.mtime)) && f.mtime.endsWith('Z'))
  );
  const lineNo = (line) => Number((line.match(/line-(\d+)/) || [])[1]);
  const curLines = rot.readFile('launcher.log', 100);
  const old1Lines = rot.readFile('launcher.1.log', 100);
  const old2Lines = rot.readFile('launcher.2.log', 100);
  const curNos = curLines.map(lineNo).filter(Number.isFinite);
  const old1Nos = old1Lines.map(lineNo).filter(Number.isFinite);
  const old2Nos = old2Lines.map(lineNo).filter(Number.isFinite);
  ok(
    'readFile 可按文件名单独读取当前日志与历史轮转文件',
    curLines.length > 0 && old1Lines.length > 0 && old2Lines.length > 0
      && curNos[curNos.length - 1] === 29 && Math.min(...curNos) > Math.max(...old1Nos) && Math.min(...old1Nos) > Math.max(...old2Nos)
      && curLines.join('\n') === rot.tail(100).join('\n')
  );
  ok(
    'readFile 仅返回所请求文件的尾部行数，未知名称与路径穿越安全返回空',
    rot.readFile('launcher.log', 2).length === 2 && rot.readFile('launcher.log', 2).join('\n') === rot.tail(2).join('\n')
      && rot.readFile('launcher.1.log', 1).length === 1
      && rot.readFile('../launcher.log', 50).length === 0 && rot.readFile('launcher.9.log', 50).length === 0
      && rot.readFile('launcher.3.log', 50).length === 0 && rot.readFile('', 50).length === 0 && rot.readFile(null, 50).length === 0
  );

  console.log(`\n启动器日志回归：${pass}/${pass} 通过`);
  fs.rmSync(root, { recursive: true, force: true });
} catch (e) {
  console.error('FAIL', e && e.stack ? e.stack : e);
  try { fs.rmSync(root, { recursive: true, force: true }); } catch {}
  process.exit(1);
}
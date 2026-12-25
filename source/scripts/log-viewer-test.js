'use strict';
/**
 * 启动器日志查看/导出辅助回归：级别识别、筛选、统计、导出头部、敏感字段脱敏与换行压平。
 * 运行：node scripts/log-viewer-test.js
 */
const assert = require('assert');
const {
  FILTER_LABELS,
  normalizeFilter,
  classifyLogLine,
  normalizeQuery,
  filterLogLines,
  summarizeLines,
  normalizeLogFile,
  describeLogFile,
  buildLogReport,
} = require('../core/log-viewer');

let pass = 0;
const ok = (name, cond) => {
  assert(cond, name);
  pass++;
  console.log('PASS', name);
};

const SAMPLE = [
  '2026-12-21T07:30:00.000Z [INFO] [app] 启动器已启动 | {"version":"1.5.101"}',
  '2026-12-21T07:30:01.000Z [DEBUG] [renderer] 普通调试输出',
  '2026-12-21T07:30:02.000Z [INFO] [renderer] WARN: 截图缩略图读取失败',
  '2026-12-21T07:30:03.000Z [WARN] [net] 镜像请求较慢',
  '2026-12-21T07:30:04.000Z [INFO] [launch] ERROR: 启动失败 | {"versionId":"1.21.4"}',
  '2026-12-21T07:30:05.000Z [ERROR] [update] 更新检查异常',
];

ok('筛选级别规范化：issues/error 等别名统一，非法值回退 all', normalizeFilter('issues') === 'issues' && normalizeFilter('warn') === 'issues' && normalizeFilter('ERROR') === 'errors' && normalizeFilter('errors') === 'errors' && normalizeFilter('whatever') === 'all' && normalizeFilter(null) === 'all');
ok('筛选标签覆盖全部、问题与仅错误', FILTER_LABELS.all === '全部' && FILTER_LABELS.issues.includes('警告') && FILTER_LABELS.errors === '仅错误');

ok(
  '日志级别识别兼容标签格式与 logger.error/warn 写入的 ERROR:/WARN: 前缀',
  classifyLogLine(SAMPLE[0]) === 'info'
    && classifyLogLine(SAMPLE[1]) === 'debug'
    && classifyLogLine(SAMPLE[2]) === 'warn'
    && classifyLogLine(SAMPLE[3]) === 'warn'
    && classifyLogLine(SAMPLE[4]) === 'error'
    && classifyLogLine(SAMPLE[5]) === 'error'
    && classifyLogLine('plain text') === 'info'
    && classifyLogLine('error: lower before colon is not mark') === 'info'
);
ok('不会把普通词语 error-prone 误判为错误日志', classifyLogLine('2026-12-21 [INFO] [app] error-prone config') === 'info');

ok('全部筛选保留原始顺序与所有行', filterLogLines(SAMPLE, { level: 'all' }).length === 6 && filterLogLines(SAMPLE, { level: 'all' })[0] === SAMPLE[0]);
ok('问题筛选只保留 WARN/ERROR 行', filterLogLines(SAMPLE, { level: 'issues' }).length === 4 && filterLogLines(SAMPLE, { level: 'issues' }).every((l) => /WARN|ERROR/.test(l)));
ok('仅错误筛选只保留 ERROR 行', filterLogLines(SAMPLE, { level: 'errors' }).length === 2 && filterLogLines(SAMPLE, { level: 'errors' }).every((l) => /ERROR/.test(l)));
ok('关键词搜索不区分大小写并与级别筛选叠加', filterLogLines(SAMPLE, { level: 'issues', query: 'renderer' }).length === 1 && filterLogLines(SAMPLE, { level: 'errors', query: 'update' }).length === 1 && filterLogLines(SAMPLE, { level: 'all', query: '1.21.4' }).length === 1);
ok('非数组输入与空白关键词安全处理', filterLogLines(null, { level: 'all', query: '  ' }).length === 0 && filterLogLines(SAMPLE, { query: '' }).length === 6 && normalizeQuery('  abc\n\tdef  ') === 'abc def' && normalizeQuery('x'.repeat(300)).length === 200);

const summary = summarizeLines(SAMPLE);
ok('日志统计正确区分错误、警告、调试与普通信息', summary.total === 6 && summary.error === 2 && summary.warn === 2 && summary.info === 1 && summary.debug === 1 && summary.issues === 4 && summarizeLines(null).total === 0);

const report = buildLogReport({
  appVersion: '1.5.101',
  platform: 'linux x64 · Electron 30.0.0',
  generatedAt: '2026-12-21T07:35:00.000Z',
  logLevel: 'debug',
  level: 'issues',
  query: '[renderer]\nWARN',
  lines: SAMPLE,
});
ok('导出文本包含版本、平台、导出时间、日志级别、筛选条件与日志范围', report.startsWith('StartPro Launcher 启动器日志导出\n') && report.includes('启动器版本: 1.5.101') && report.includes('运行平台: linux x64') && report.includes('当前日志级别: debug') && report.includes('问题（警告与错误）') && report.includes('搜索「[renderer] WARN」') && report.includes('导出日志行数: 1') && report.includes('日志范围: 全部日志（含轮转历史）'));
ok('导出文本仅包含筛选结果', report.includes('WARN: 截图缩略图读取失败') && !report.includes('普通调试输出') && !report.includes('启动器已启动') && !report.includes('[ERROR] [update]'));

const dirty = [
  '2026-12-21T07:30:00.000Z [INFO] [auth] login accessToken=SECRET_ACCESS Bearer SECRET_BEARER',
  '2026-12-21T07:30:01.000Z [INFO] [ai] ERROR: failed api_key=SECRET_KEY password=SECRET_PASS',
];
const redacted = buildLogReport({ appVersion: '1.5.101', platform: 'linux', generatedAt: '2026-12-21T07:35:00.000Z', logLevel: 'info', level: 'all', query: '2026-12-21', lines: dirty });
const redactedBody = redacted.split('\n').slice(10).join('\n');
ok('导出时再次脱敏令牌、Bearer、API Key 与密码', !/SECRET_ACCESS|SECRET_BEARER|SECRET_KEY|SECRET_PASS/.test(redactedBody) && redactedBody.includes('accessToken=***') && redactedBody.includes('Bearer ***') && redactedBody.includes('api_key=***') && redactedBody.includes('password=***') && redacted.includes('导出日志行数: 2'));
const headerQueryReport = buildLogReport({ appVersion: '1.5.101', platform: 'linux', generatedAt: '2026-12-21T07:35:00.000Z', logLevel: 'info', level: 'all', query: 'token=SECRET_ACCESS', lines: dirty });
ok('导出头部中的搜索词同样脱敏且不会注入额外行', headerQueryReport.split('\n')[5].startsWith('筛选条件: 全部 / 搜索「') && !headerQueryReport.split('\n')[5].includes('SECRET_ACCESS') && headerQueryReport.split('\n')[5].includes('token=***') && headerQueryReport.split('\n').length === 12 && headerQueryReport.includes('导出日志行数: 1') && headerQueryReport.includes('日志范围: 全部日志（含轮转历史）'));

const FILES = [
  { name: 'launcher.log', bytes: 100, current: true },
  { name: 'launcher.1.log', bytes: 80, current: false },
];
ok('日志文件选择只接受已列出的文件名，全部/空值/未知名称与路径穿越回退 all',
  normalizeLogFile('all', FILES) === 'all' && normalizeLogFile('', FILES) === 'all' && normalizeLogFile(null, FILES) === 'all'
    && normalizeLogFile('launcher.log', FILES) === 'launcher.log' && normalizeLogFile('launcher.1.log', FILES) === 'launcher.1.log'
    && normalizeLogFile('../launcher.log', FILES) === 'all' && normalizeLogFile('launcher.9.log', FILES) === 'all'
    && normalizeLogFile('launcher.1.log', null) === 'all' && normalizeLogFile('launcher.1.log', []) === 'all');
ok('日志范围描述区分全部日志与单文件并压平换行',
  describeLogFile('all').includes('全部日志') && describeLogFile('').includes('全部日志') && describeLogFile(null).includes('全部日志')
    && describeLogFile('launcher.1.log') === '单文件 launcher.1.log' && !describeLogFile('x\n伪造范围').includes('\n'));
const singleReport = buildLogReport({
  appVersion: '1.5.101', platform: 'linux x64 · Electron 30.0.0', generatedAt: '2026-12-21T07:35:00.000Z',
  logLevel: 'info', level: 'all', query: '', file: 'launcher.1.log', lines: SAMPLE.slice(0, 2),
});
ok('按单文件导出时报告标注日志范围且仅包含所选文件行',
  singleReport.includes('日志范围: 单文件 launcher.1.log') && singleReport.includes('导出日志行数: 2')
    && singleReport.includes(SAMPLE[0]) && singleReport.includes(SAMPLE[1]) && !singleReport.includes('启动失败') && !singleReport.includes('更新检查异常'));

console.log(`\n启动器日志查看辅助回归：${pass}/${pass} 通过`);
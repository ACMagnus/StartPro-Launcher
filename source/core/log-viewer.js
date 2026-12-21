'use strict';
/**
 * 启动器日志查看辅助：级别识别、筛选、统计与导出文本生成。
 * 纯函数实现，不读写磁盘，便于在渲染层同构使用与离线回归测试。
 */
const { redactText } = require('./logger');

const FILTER_LABELS = {
  all: '全部',
  issues: '问题（警告与错误）',
  errors: '仅错误',
};

function normalizeFilter(value) {
  const v = String(value == null ? '' : value).toLowerCase();
  if (v === 'issues' || v === 'warn' || v === 'warnings') return 'issues';
  if (v === 'errors' || v === 'error') return 'errors';
  return 'all';
}

/** 识别单行日志的级别；兼容 [ERROR] 标签与 logger.error() 写入的 "ERROR: " 前缀 */
function classifyLogLine(line) {
  const s = String(line == null ? '' : line);
  if (/\[ERROR\]/i.test(s) || /(?:^|\s)ERROR:\s/.test(s)) return 'error';
  if (/\[WARN(?:ING)?\]/i.test(s) || /(?:^|\s)WARN(?:ING)?:\s/.test(s)) return 'warn';
  if (/\[DEBUG\]/i.test(s)) return 'debug';
  return 'info';
}

function normalizeQuery(value) {
  return String(value == null ? '' : value).replace(/[\r\n\t]+/g, ' ').trim().slice(0, 200);
}

/** 日志文件选择：只接受已列出的文件名；空值、all、未知名称或路径一律回退为全部日志 */
function normalizeLogFile(value, files) {
  const v = String(value == null ? '' : value);
  if (!v || v === 'all') return 'all';
  const list = Array.isArray(files) ? files : [];
  return list.some((f) => f && String(f.name) === v) ? v : 'all';
}

function describeLogFile(file) {
  const v = String(file == null ? '' : file).replace(/[\r\n]+/g, ' ').trim().slice(0, 120);
  return !v || v === 'all' ? '全部日志（含轮转历史）' : `单文件 ${v}`;
}

function filterLogLines(lines, opts = {}) {
  const list = Array.isArray(lines) ? lines : [];
  const level = normalizeFilter(opts.level);
  const query = normalizeQuery(opts.query).toLowerCase();
  return list.filter((line) => {
    const text = String(line == null ? '' : line);
    if (level !== 'all') {
      const cls = classifyLogLine(text);
      if (level === 'issues' && cls !== 'error' && cls !== 'warn') return false;
      if (level === 'errors' && cls !== 'error') return false;
    }
    if (query && !text.toLowerCase().includes(query)) return false;
    return true;
  });
}

function summarizeLines(lines) {
  const out = { total: 0, error: 0, warn: 0, info: 0, debug: 0 };
  for (const line of Array.isArray(lines) ? lines : []) {
    out.total++;
    out[classifyLogLine(line)]++;
  }
  out.issues = out.error + out.warn;
  return out;
}

function formatLocalTime(date) {
  const d = date instanceof Date ? date : new Date(date || Date.now());
  if (isNaN(d)) return String(date || '');
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/**
 * 生成可安全保存/分享的日志导出文本。
 * 每行再次做凭据脱敏，筛选关键词中的换行被压平，避免破坏导出头部。
 */
function buildLogReport(opts = {}) {
  const level = normalizeFilter(opts.level);
  const query = normalizeQuery(opts.query);
  const lines = filterLogLines(opts.lines, { level, query }).map((line) =>
    redactText(line).replace(/[\r\n\t]+/g, ' ').trim()
  );
  const when = opts.generatedAt ? new Date(opts.generatedAt) : new Date();
  const describe = FILTER_LABELS[level] + (query ? ` / 搜索「${redactText(query)}」` : '');
  const header = [
    'StartPro Launcher 启动器日志导出',
    `启动器版本: ${String(opts.appVersion || '未知').replace(/[\r\n]+/g, ' ')}`,
    `运行平台: ${String(opts.platform || '未知').replace(/[\r\n]+/g, ' ')}`,
    `导出时间: ${formatLocalTime(when)}`,
    `当前日志级别: ${String(opts.logLevel || 'info').replace(/[\r\n]+/g, ' ')}`,
    `筛选条件: ${describe}`,
    `导出日志行数: ${lines.length}`,
    `日志范围: ${describeLogFile(opts.file)}`,
    '说明: 令牌、API Key、密码、Cookie 等敏感字段已在写入与导出时脱敏；本文件仅保存在本机。',
    '',
    '',
  ];
  return header.join('\n') + lines.join('\n') + (lines.length ? '\n' : '');
}

module.exports = {
  FILTER_LABELS,
  normalizeFilter,
  classifyLogLine,
  normalizeQuery,
  filterLogLines,
  summarizeLines,
  normalizeLogFile,
  describeLogFile,
  buildLogReport,
};
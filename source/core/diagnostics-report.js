'use strict';
/**
 * 诊断与反馈报告：把全面检查结果与脱敏启动器日志合并成一份可直接附在 Issue 中的文本。
 * 纯函数实现，不读写磁盘；日志过滤/二次脱敏复用 log-viewer，凭据脱敏复用 logger。
 */
const { redactText } = require('./logger');
const { buildLogReport, filterLogLines, normalizeFilter, normalizeQuery, describeLogFile } = require('./log-viewer');

const GROUP_NAMES = {
  runtime: '运行环境',
  files: '文件与磁盘',
  version: '版本完整性',
  java: 'Java',
  settings: '启动设置',
  account: '账号',
  network: '网络与镜像',
  log: '运行日志',
  app: '启动器',
};

const STATUS_LABELS = {
  pass: '通过',
  warn: '警告',
  fail: '失败',
  info: '提示',
};

function cleanLine(value, max = 500) {
  const text = redactText(value == null ? '' : String(value)).replace(/[\r\n\t]+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

function formatLocalTime(date) {
  const d = date instanceof Date ? date : new Date(date || Date.now());
  if (isNaN(d)) return '';
  const pad = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}:${pad(d.getSeconds())}`;
}

/** 校验并规整渲染层传来的检查结果；结构无效或没有任何检查项时返回 null，交由主进程重新执行检查 */
function normalizeDiagnosticsResult(raw) {
  if (!raw || typeof raw !== 'object' || !Array.isArray(raw.checks)) return null;
  const checks = [];
  for (const item of raw.checks.slice(0, 200)) {
    if (!item || typeof item !== 'object') continue;
    if (!item.title && !item.detail && !item.id) continue;
    const status = Object.prototype.hasOwnProperty.call(STATUS_LABELS, item.status) ? item.status : 'info';
    const fix = item.fix && typeof item.fix === 'object' && item.fix.label
      ? { label: cleanLine(item.fix.label, 60) }
      : null;
    checks.push({
      group: cleanLine(item.group || 'other', 40) || 'other',
      id: cleanLine(item.id || '', 80),
      title: cleanLine(item.title || '未命名检查', 120),
      status,
      detail: cleanLine(item.detail || '', 1200),
      fix,
    });
  }
  if (!checks.length) return null;
  const counts = { pass: 0, warn: 0, fail: 0, info: 0 };
  for (const c of checks) counts[c.status]++;
  const score = Math.max(0, Math.min(100, 100 - counts.fail * 20 - counts.warn * 8));
  const when = raw.generatedAt ? new Date(raw.generatedAt) : null;
  const generatedAt = when && !isNaN(when) ? when.toISOString() : new Date().toISOString();
  return {
    ok: counts.fail === 0,
    score,
    counts,
    checks,
    generatedAt,
    version: cleanLine(raw.version || '', 120),
  };
}

function conclusionOf(counts) {
  if (counts.fail) return `发现 ${counts.fail} 个必须处理的问题`;
  if (counts.warn) return `发现 ${counts.warn} 个建议优化项`;
  return '全部通过，可以放心启动';
}

/** 把本机用户目录替换为占位符，避免分享报告时暴露系统用户名；同时兼容 JSON 中的反斜杠转义 */
function redactHomePaths(text, homeDir) {
  const raw = String(homeDir == null ? '' : homeDir).replace(/[\\/]+$/, '');
  if (raw.length < 4) return text;
  const variants = new Set([
    raw,
    raw.replace(/\\/g, '/'),
    raw.replace(/\\/g, '\\\\'),
    raw.replace(/\//g, '\\'),
    raw.replace(/\//g, '\\\\'),
  ]);
  let out = text;
  for (const v of [...variants].filter((x) => x.length >= 4).sort((a, b) => b.length - a.length)) {
    out = out.split(v).join('<用户目录>');
  }
  return out;
}

/**
 * 生成“诊断与日志”合并报告。
 * opts: result（全面检查结果，必填）、logs（已读取的日志行）、file（范围）、level/query（日志筛选）、
 * appVersion、platform、generatedAt、logLevel、homeDir（可选，用于替换本机用户目录）。
 */
function buildDiagnosticsReport(opts = {}) {
  const result = normalizeDiagnosticsResult(opts.result);
  if (!result) throw new Error('缺少有效的全面检查结果');
  const when = opts.generatedAt ? new Date(opts.generatedAt) : new Date();
  const level = normalizeFilter(opts.level);
  const query = normalizeQuery(opts.query);
  const logs = Array.isArray(opts.logs) ? opts.logs : [];
  const included = filterLogLines(logs, { level, query }).length;
  const counts = result.counts;
  const header = [
    'StartPro Launcher 诊断与日志报告',
    `启动器版本: ${cleanLine(opts.appVersion || '未知', 80)}`,
    `运行平台: ${cleanLine(opts.platform || '未知', 160)}`,
    `生成时间: ${formatLocalTime(when)}`,
    `诊断时间: ${formatLocalTime(result.generatedAt)}`,
    `游戏版本: ${result.version || '（未选择）'}`,
    `综合评分: ${result.score} / 100（通过 ${counts.pass} · 警告 ${counts.warn} · 失败 ${counts.fail} · 提示 ${counts.info}）`,
    `检查结论: ${conclusionOf(counts)}`,
    `日志范围: ${cleanLine(describeLogFile(opts.file), 160)}`,
    `附带日志行数: ${included}`,
    '说明: 本报告包含全面检查结果与脱敏后的启动器日志，可直接附在 GitHub Issue 中反馈问题；令牌、API Key、密码、Cookie 与 Bearer 凭据已脱敏，本机用户目录会替换为 <用户目录>，提交前请再确认不含其他个人敏感信息。',
    '',
    '',
    '---- 全面检查结果 ----',
  ];
  const body = [];
  let lastGroup = null;
  for (const check of result.checks) {
    if (check.group !== lastGroup) {
      if (lastGroup !== null) body.push('');
      body.push(`[${GROUP_NAMES[check.group] || check.group}]`);
      lastGroup = check.group;
    }
    body.push(`[${STATUS_LABELS[check.status] || '提示'}] ${check.title}`);
    if (check.detail) body.push(`  详情: ${check.detail}`);
    if (check.fix && check.fix.label) body.push(`  建议操作: ${check.fix.label}`);
  }
  const logReport = buildLogReport({
    appVersion: opts.appVersion,
    platform: opts.platform,
    generatedAt: when,
    logLevel: opts.logLevel,
    level,
    query,
    file: opts.file,
    lines: logs,
  });
  const text = `${header.join('\n')}\n${body.join('\n')}\n\n---- 启动器日志（已脱敏） ----\n${logReport}`;
  return redactHomePaths(text, opts.homeDir);
}

module.exports = {
  GROUP_NAMES,
  STATUS_LABELS,
  cleanLine,
  normalizeDiagnosticsResult,
  redactHomePaths,
  buildDiagnosticsReport,
};
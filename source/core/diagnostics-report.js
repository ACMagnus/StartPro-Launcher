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

function pathVariants(homeDir) {
  const raw = String(homeDir == null ? '' : homeDir).trim().replace(/[\\/]+$/, '');
  if (raw.length < 4) return [];
  const variants = new Set([
    raw,
    raw.replace(/\\/g, '/'),
    raw.replace(/\\/g, '\\\\'),
    raw.replace(/\//g, '\\'),
    raw.replace(/\//g, '\\\\'),
  ]);
  return [...variants].filter((x) => x.length >= 4);
}

/**
 * 把本机已知目录替换为占位符，避免分享报告时暴露系统用户名或自定义盘符/挂载点路径。
 * entries: [{ path, label }]；先匹配最长路径，因此游戏目录位于用户目录内时优先替换为更具体的占位符。
 * 同时兼容普通路径、正/反斜杠与 JSON 二次转义形式。
 */
function redactLocalPaths(text, entries) {
  const list = Array.isArray(entries) ? entries : [];
  const mapping = new Map();
  for (const item of list) {
    const rawPath = typeof item === 'string' ? item : (item && item.path);
    const label = typeof item === 'object' && item && item.label ? String(item.label) : '<本地路径>';
    const variants = pathVariants(rawPath);
    if (!variants.length || !label) continue;
    for (const v of variants) {
      if (!mapping.has(v)) mapping.set(v, label);
    }
  }
  let out = String(text == null ? '' : text);
  const escapeRegExp = (s) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  for (const v of [...mapping.keys()].sort((a, b) => b.length - a.length)) {
    const label = mapping.get(v);
    // Windows 盘符/反斜杠路径不区分大小写，日志里的盘符或目录名大小写可能与配置不一致
    if (/^[A-Za-z]:/.test(v) || v.includes('\\')) {
      out = out.replace(new RegExp(escapeRegExp(v), 'gi'), () => label);
    } else {
      out = out.split(v).join(label);
    }
  }
  return out;
}

/** 把本机用户目录替换为占位符，避免分享报告时暴露系统用户名；同时兼容 JSON 中的反斜杠转义 */
function redactHomePaths(text, homeDir) {
  return redactLocalPaths(text, homeDir ? [{ path: homeDir, label: '<用户目录>' }] : []);
}

/**
 * 通用绝对路径匿名化：在已知目录替换之后，把残留的 Windows 盘符/UNC 路径与 POSIX 绝对路径统一替换为 <本地路径>。
 * 保留 http(s) URL、相对路径、版本号/日期与普通斜杠文字，避免把日志中的镜像地址或说明误判为本地路径。
 */
const GENERIC_SPACE_HOLD = '\u0001';
// 常见带空格的系统/用户目录名：把内部空格暂存为占位符，避免未加引号的路径在空格处被截断
const KNOWN_SPACED_DIRS = [
  'Temporary Internet Files', 'Documents and Settings', 'Program Files (x86)', 'Application Support',
  'Application Data', 'Local Settings', 'Internet Explorer', 'Windows Media Player', 'Microsoft Office',
  'Windows Defender', 'Common Files', 'Program Files', 'My Documents', 'My Games', 'My Music',
  'My Pictures', 'My Videos', 'Saved Games', 'Start Menu', 'Recent Items', 'User Data',
];

function escapeRegExp(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function holdKnownSpacedDirs(text) {
  let out = text;
  for (const name of [...KNOWN_SPACED_DIRS].sort((a, b) => b.length - a.length)) {
    const re = new RegExp(escapeRegExp(name).replace(/ /g, '[ \\t]+'), 'gi');
    out = out.replace(re, (m) => m.replace(/[ \t]+/g, GENERIC_SPACE_HOLD));
  }
  return out;
}

// 未加引号、含自定义空格目录名的 Windows/UNC 路径：按空格分段后，只把明确属于路径的后续分段并入，
// 避免把后面的中文/英文说明文字一起吞掉。带分隔符的分段必然属于路径；无分隔符的目录名仅在能衔接后续
// 分隔符分段，或本身是首字母/数字开头的短名称（如 John Doe、My Custom Folder）时才并入。
const PATH_WORD_RE = /^[A-Za-z0-9._@+~()$'-]+$/;
const PATH_LOWER_STOP_WORDS = new Set([
  'the', 'and', 'for', 'from', 'with', 'into', 'not', 'this', 'that', 'is', 'was', 'were', 'are', 'be',
  'to', 'of', 'in', 'on', 'at', 'by', 'or', 'if', 'then', 'else', 'when', 'while', 'has', 'have', 'had',
  'failed', 'fail', 'error', 'errors', 'warn', 'warning', 'info', 'debug', 'true', 'false', 'null',
  'open', 'closed', 'read', 'write', 'start', 'stop', 'exit', 'code', 'missing', 'exists', 'found',
  'file', 'files', 'path', 'paths', 'version', 'directory', 'folder', 'cannot', 'can', 'will',
]);

function isPathWord(tok) {
  return PATH_WORD_RE.test(tok) && !PATH_LOWER_STOP_WORDS.has(tok);
}

/** 取按空格分段的路径前缀；无法确认属于路径的尾部文字原样保留 */
function trimSpacedPathTail(parts) {
  let end = 1;
  let i = 1;
  while (i < parts.length) {
    const tok = parts[i];
    if (/[\\/]/.test(tok)) {
      i++;
      end = i;
      continue;
    }
    if (!isPathWord(tok)) break;
    // 向后最多看 8 个分段：若中间都是合法路径词且后面出现带分隔符的分段，则整段并入
    let j = i;
    let sep = -1;
    while (j < parts.length && j < i + 8) {
      if (/[\\/]/.test(parts[j])) { sep = j; break; }
      if (!isPathWord(parts[j])) break;
      j++;
    }
    if (sep >= 0) {
      i = sep + 1;
      end = i;
      continue;
    }
    // 末尾独立分段（例如 D:\\Users\\John Doe）：仅接受大写/数字/符号开头的短路径词，挡住小写英文说明
    if (/^[A-Z0-9_.$@+~-]/.test(tok) && tok.length <= 64) {
      i++;
      end = i;
      continue;
    }
    break;
  }
  return { used: parts.slice(0, end).join(' '), rest: parts.slice(end).join(' ') };
}

function redactGenericPaths(text) {
  let out = String(text == null ? '' : text);
  const urls = [];
  // 先临时保护 http(s) URL（含查询串里的斜杠），最后还原，确保镜像地址与接口地址不被改写
  out = out.replace(/https?:\/\/[^\s"'<>，。；、）】]+/g, (m) => {
    const tm = m.match(/[.,;:!?]+$/);
    const tail = tm ? tm[0] : '';
    const core = tail ? m.slice(0, -tail.length) : m;
    const token = `\u0000SPLURL${urls.length}\u0000`;
    urls.push(core);
    return token + tail;
  });
  out = holdKnownSpacedDirs(out);
  const keepTail = (m) => {
    const tm = m.match(/[.,;:!?]+$/);
    const tail = tm ? tm[0] : '';
    const core = tail ? m.slice(0, -tail.length) : m;
    return core.length >= 4 ? '<本地路径>' + tail : m;
  };
  // 引号内的绝对路径允许包含空格（如 "C:\\Program Files\\Java" 或 "/home/me/My Games"）
  out = out.replace(/(["'])((?:[A-Za-z]:[\\/]|\\\\|\/(?!\/))[^"'\r\n]+)\1/g, (m, q, p) => {
    const replaced = keepTail(p);
    return replaced === p ? m : q + replaced + q;
  });
  const WIN_PATH_RE = /(?<![A-Za-z0-9])[A-Za-z]:(?:\\{1,2}|\/)[^\s"'<>|?*，。；、（）【】\r\n\u0000]+(?:[ \t]+[^\s"'<>|?*，。；、（）【】\r\n\u0000]+)*/g;
  const UNC_PATH_RE = /(?<![A-Za-z0-9\\])\\\\[A-Za-z0-9._$-]+(?:\\{1,2}[^\s"'<>|?*，。；、（）【】\r\n\u0000]+)+(?:[ \t]+[^\s"'<>|?*，。；、（）【】\r\n\u0000]+)*/g;
  // 正则会把同一行后面的另一个路径也吞进候选；rest 中可能还有待处理的路径，需要递归还原
  const redactSpacedUnquoted = (s) => s.replace(WIN_PATH_RE, spacedTail).replace(UNC_PATH_RE, spacedTail);
  const spacedTail = (m) => {
    const tm = m.match(/[.,;:!?]+$/);
    const tail = tm ? tm[0] : '';
    const body = tail ? m.slice(0, -tail.length) : m;
    const parts = body.split(/[ \t]+/).filter(Boolean);
    if (!parts.length) return m;
    const { used, rest } = trimSpacedPathTail(parts);
    const replaced = keepTail(used);
    if (replaced === used) return m;
    return replaced + (rest ? ' ' + redactSpacedUnquoted(rest) : '') + tail;
  };
  // Windows 盘符路径：兼容正/反斜杠、JSON 双反斜杠，以及未加引号但用空格分段的路径（如 C:\\Program Files\\Java\\bin）
  // UNC 共享路径（\\server\share\...）
  out = redactSpacedUnquoted(out);
  // POSIX 绝对路径：各段均允许中文，且首段需包含字母/中文/下划线，避免把 "版本 /12/34/56" 这类数字斜杠误判为路径；
  // 前置字符排除中英文路径字符、冒号与尖括号，避免截断已完成替换的占位符或相对路径。
  out = out.replace(/(?<![A-Za-z0-9_:\/<>])(?<![\u3400-\u4dbf\u4e00-\u9fff])\/(?=[^\s\/"'<>|?*，。；、（）【】\r\n]*[A-Za-z_\u3400-\u4dbf\u4e00-\u9fff])[A-Za-z0-9._@+%~\-\u3400-\u4dbf\u4e00-\u9fff\u0001]+(?:\/[A-Za-z0-9._@+%~\-\u3400-\u4dbf\u4e00-\u9fff\u0001]+)*\/?/g, keepTail);
  out = out.replace(/\u0001/g, ' ');
  out = out.replace(/\u0000SPLURL(\d+)\u0000/g, (m, i) => (Object.prototype.hasOwnProperty.call(urls, Number(i)) ? urls[Number(i)] : m));
  return out;
}

/**
 * 生成“诊断与日志”合并报告。
 * opts: result（全面检查结果，必填）、logs（已读取的日志行）、file（范围）、level/query（日志筛选）、
 * appVersion、platform、generatedAt、logLevel、homeDir（可选，用于替换本机用户目录）、
 * localPaths（可选，额外目录及占位符，例如游戏目录/配置目录/Java 路径）、
 * redactUnknownPaths（默认 true，是否把其余任意绝对路径统一替换为 <本地路径>）。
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
    '说明: 本报告包含全面检查结果与脱敏后的启动器日志，可直接附在 GitHub Issue 中反馈问题；令牌、API Key、密码、Cookie 与 Bearer 凭据已脱敏，本机用户目录、游戏目录（含自定义文件夹列表）、配置目录与 Java 路径会替换为 <用户目录> / <游戏目录> / <配置目录> / <Java路径> 等占位符，其他未识别的绝对路径统一替换为 <本地路径>，提交前请再确认不含其他个人敏感信息。',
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
  const localPaths = Array.isArray(opts.localPaths) ? opts.localPaths : [];
  const knownRedacted = redactLocalPaths(text, [
    ...(opts.homeDir ? [{ path: opts.homeDir, label: '<用户目录>' }] : []),
    ...localPaths,
  ]);
  return opts.redactUnknownPaths === false ? knownRedacted : redactGenericPaths(knownRedacted);
}

module.exports = {
  GROUP_NAMES,
  STATUS_LABELS,
  cleanLine,
  normalizeDiagnosticsResult,
  redactHomePaths,
  redactLocalPaths,
  redactGenericPaths,
  buildDiagnosticsReport,
};
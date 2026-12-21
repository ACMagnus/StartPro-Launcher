'use strict';
/**
 * 启动器本地日志
 * - 写入 <userData>/logs/launcher.log，按 logLevel（info / debug）过滤
 * - 单文件超过 maxBytes 自动轮转，最多保留 keep 个文件（当前日志 + keep-1 份历史）
 * - 日志写入失败绝不能影响启动器主流程；令牌、API Key、密码等敏感字段自动脱敏
 */
const fs = require('fs');
const path = require('path');

const LEVEL_WEIGHT = { info: 1, debug: 2 };

function normalizeLogLevel(value) {
  return value === 'debug' ? 'debug' : 'info';
}

function isSecretKey(key) {
  return /(token|secret|password|passwd|api[-_]?key|authorization|cookie|credential)/i.test(String(key || ''));
}

/** 清理字符串中的常见凭据写法，避免异常信息/渲染层日志把令牌原样落盘 */
function redactText(value) {
  let text = value == null ? '' : String(value);
  text = text.replace(/(Bearer\s+)[A-Za-z0-9._~+/=-]+/gi, '$1***');
  // 日志/异常中可能直接夹带未解析的 JSON 对象（如 {"apiKey":"..."}）：键名带引号时同样脱敏
  text = text.replace(
    /("(?:access[_-]?token|refresh[_-]?token|msRefreshToken|client[_-]?secret|api[_-]?key|authorization|password|passwd|secret|token|cookie|credential)"\s*:\s*")(?:[^"\\]|\\.)*(")/gi,
    '$1***$2'
  );
  text = text.replace(
    /((?:access[_-]?token|refresh[_-]?token|msRefreshToken|client[_-]?secret|api[_-]?key|authorization|password|passwd|secret|token|cookie|credential)\s*[:=]\s*["']?)[^\s"',;}]+/gi,
    '$1***'
  );
  return text;
}

function truncateText(value, max) {
  const text = redactText(value).replace(/[\r\n\t]+/g, ' ').trim();
  return text.length > max ? `${text.slice(0, max)}…` : text;
}

/** 生成可安全写日志的元数据副本：敏感键直接替换，不把原始值写入文件 */
function sanitizeMeta(value, depth = 0, seen = new WeakSet()) {
  if (value === null || value === undefined) return value;
  if (typeof value === 'string') return truncateText(value, 1000);
  if (typeof value === 'number' || typeof value === 'boolean') return value;
  if (typeof value === 'bigint') return String(value);
  if (value instanceof Error) return { name: value.name, message: truncateText(value.message, 500), stack: truncateText(value.stack || '', 2000) };
  if (typeof value !== 'object') return truncateText(value, 500);
  if (depth >= 4) return '[深度截断]';
  if (seen.has(value)) return '[循环引用]';
  seen.add(value);
  if (Array.isArray(value)) {
    const arr = value.slice(0, 50).map((item) => sanitizeMeta(item, depth + 1, seen));
    if (value.length > 50) arr.push(`…共 ${value.length} 项`);
    return arr;
  }
  const out = {};
  for (const key of Object.keys(value).slice(0, 80)) {
    if (isSecretKey(key)) out[key] = '***';
    else out[key] = sanitizeMeta(value[key], depth + 1, seen);
  }
  return out;
}

function createLogger(opts = {}) {
  const dir = path.resolve(String(opts.dir || path.join(process.cwd(), 'logs')));
  const fileName = String(opts.fileName || 'launcher.log');
  const file = path.join(dir, fileName);
  const maxBytes = Math.max(512, Number(opts.maxBytes) || 1024 * 1024);
  const keep = Math.max(1, Math.min(20, Math.round(Number(opts.keep) || 3)));
  const now = typeof opts.now === 'function' ? opts.now : () => new Date();
  let level = normalizeLogLevel(opts.level);

  const backupPath = (index) => {
    const ext = path.extname(fileName);
    const stem = ext ? fileName.slice(0, -ext.length) : fileName;
    return path.join(dir, `${stem}.${index}${ext}`);
  };
  const safeUnlink = (p) => {
    try { fs.unlinkSync(p); } catch {}
  };
  const rotateIfNeeded = (incomingBytes) => {
    let size = 0;
    try {
      const st = fs.statSync(file);
      if (!st.isFile()) return;
      size = st.size;
    } catch {
      return;
    }
    if (size + incomingBytes <= maxBytes) return;
    if (keep <= 1) {
      safeUnlink(file);
      return;
    }
    // 删除最旧一份，再把历史依次后移，当前日志改名为 .1
    safeUnlink(backupPath(keep - 1));
    for (let i = keep - 2; i >= 1; i--) {
      const from = backupPath(i);
      const to = backupPath(i + 1);
      try {
        if (fs.existsSync(from)) {
          safeUnlink(to);
          fs.renameSync(from, to);
        }
      } catch {}
    }
    try {
      safeUnlink(backupPath(1));
      fs.renameSync(file, backupPath(1));
    } catch {}
  };
  const write = (lvl, scope, message, meta) => {
    if ((LEVEL_WEIGHT[lvl] || LEVEL_WEIGHT.info) > LEVEL_WEIGHT[level]) return false;
    try {
      const at = now();
      const iso = at instanceof Date ? at.toISOString() : String(at);
      let line = `${iso} [${String(lvl).toUpperCase()}] [${truncateText(scope || 'app', 60)}] ${truncateText(message || '', 2000)}`;
      if (meta !== undefined) {
        try {
          const compact = JSON.stringify(sanitizeMeta(meta));
          if (compact) line += ` | ${compact}`;
        } catch {}
      }
      line += '\n';
      fs.mkdirSync(dir, { recursive: true });
      rotateIfNeeded(Buffer.byteLength(line));
      fs.appendFileSync(file, line, 'utf8');
      return true;
    } catch {
      // 磁盘只读、目录冲突或空间不足时静默跳过，日志不能影响主流程
      return false;
    }
  };

  const readLines = (target) => {
    try {
      return fs.readFileSync(target, 'utf8').split(/\r?\n/).filter(Boolean);
    } catch {
      return [];
    }
  };
  const currentName = path.basename(file);
  // 只接受当前日志与已配置的历史轮转文件名，拒绝任何路径或未知名称
  const resolveLogName = (name) => {
    const wanted = String(name == null ? '' : name);
    if (!wanted) return null;
    if (wanted === currentName) return currentName;
    for (let i = 1; i < keep; i++) {
      const base = path.basename(backupPath(i));
      if (wanted === base) return wanted;
    }
    return null;
  };
  /** 读取指定日志文件（launcher.log 或 launcher.N.log）的尾部行；未知/缺失文件安全返回空数组 */
  const readFile = (name, maxLines = 5000) => {
    const target = resolveLogName(name);
    if (!target) return [];
    const limit = Math.max(1, Math.min(5000, Math.round(Number(maxLines) || 5000)));
    const targetPath = target === currentName ? file : path.join(dir, target);
    return readLines(targetPath).slice(-limit);
  };
  const readRecent = (maxLines = 200, includeRotated = true) => {
    const limit = Math.max(1, Math.min(5000, Math.round(Number(maxLines) || 200)));
    const lines = [];
    // 按时间从旧到新拼接历史轮转文件，再拼当前日志；最多只保留请求的尾部行数
    if (includeRotated) {
      for (let i = keep - 1; i >= 1; i--) lines.push(...readLines(backupPath(i)));
    }
    lines.push(...readLines(file));
    return lines.slice(-limit);
  };
  const listFiles = () => {
    const out = [];
    const add = (target, current) => {
      try {
        const st = fs.statSync(target);
        if (!st.isFile()) return;
        out.push({ name: path.basename(target), bytes: st.size, mtime: st.mtime.toISOString(), current });
      } catch {}
    };
    add(file, true);
    for (let i = 1; i < keep; i++) add(backupPath(i), false);
    return out;
  };

  return {
    get dir() { return dir; },
    get file() { return file; },
    get level() { return level; },
    setLevel(next) {
      level = normalizeLogLevel(next);
      return level;
    },
    info(scope, message, meta) { return write('info', scope, message, meta); },
    debug(scope, message, meta) { return write('debug', scope, message, meta); },
    warn(scope, message, meta) { return write('info', scope, `WARN: ${message}`, meta); },
    error(scope, message, meta) { return write('info', scope, `ERROR: ${message}`, meta); },
    tail(maxLines = 200) {
      return readRecent(maxLines, false);
    },
    /** 读取最近日志行（含轮转历史，按时间升序），供内置日志查看器与导出使用 */
    readRecent,
    /** 按文件名单独读取当前日志或某份历史轮转日志（白名单校验，未知名称返回空数组） */
    readFile,
    /** 列出当前日志与历史轮转文件的大小/修改时间（当前日志排在最前） */
    listFiles,
  };
}

module.exports = { createLogger, normalizeLogLevel, redactText, sanitizeMeta, isSecretKey };
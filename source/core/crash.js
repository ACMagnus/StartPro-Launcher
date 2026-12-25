'use strict';
/**
 * 本地崩溃分析：扫描 crash-reports / logs/latest.log，提取 Description、
 * Suspected Mods、Caused by 等关键行，并给出可执行的排查建议。
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { versionGameDir } = require('./version');

function readRange(file, start, length) {
  const fd = fs.openSync(file, 'r');
  try {
    const buf = Buffer.alloc(length);
    let off = 0;
    while (off < length) {
      const n = fs.readSync(fd, buf, off, length - off, start + off);
      if (!n) break;
      off += n;
    }
    return buf.subarray(0, off).toString('utf8');
  } finally {
    fs.closeSync(fd);
  }
}

function readHead(file, limit = 2 * 1024 * 1024) {
  const st = fs.statSync(file);
  return readRange(file, 0, Math.min(st.size, limit));
}

/**
 * 读取日志尾部：latest.log 的异常堆栈总在最后，Mod 多的整合包日志很容易超过 2MB，
 * 只读开头会永远抓不到真正的崩溃原因。跨过截断产生的半行，避免首行乱码干扰判断。
 */
function readTail(file, limit = 2 * 1024 * 1024) {
  const st = fs.statSync(file);
  const start = Math.max(0, st.size - limit);
  let text = readRange(file, start, st.size - start);
  if (start > 0) {
    const nl = text.indexOf('\n');
    if (nl >= 0) text = text.slice(nl + 1);
  }
  return text;
}

/** 当前版本可能使用的崩溃报告/日志目录：版本隔离目录（如启用）优先，其次游戏根目录 */
function crashDirs(gameDir, versionId, isolation = true) {
  if (!gameDir) return [];
  const bases = [];
  if (versionId) {
    try {
      bases.push(versionGameDir(gameDir, versionId, isolation));
    } catch {}
  }
  bases.push(gameDir);
  const seen = new Set();
  const out = [];
  for (const base of bases) {
    if (!base) continue;
    for (const sub of ['crash-reports', 'logs']) {
      const dir = path.resolve(base, sub);
      if (seen.has(dir)) continue;
      seen.add(dir);
      out.push(dir);
    }
  }
  return out;
}

function comparePath(p) {
  return process.platform === 'win32' ? String(p).toLowerCase() : String(p);
}

/** target 是否就是 base 或位于 base 目录内部（按当前平台大小写规则比较） */
function isInsideOrSame(base, target) {
  const rel = path.relative(comparePath(base), comparePath(target));
  return rel === '' || (rel !== '..' && !rel.startsWith(`..${path.sep}`) && !path.isAbsolute(rel));
}

/**
 * 校验崩溃目录打开请求：先按当前游戏目录/版本的白名单匹配路径，
 * 再解析符号链接真实路径，拒绝指向游戏目录之外的链接；
 * 目录不存在或不是文件夹时保留 ok，由调用方继续给出“不存在/不是文件夹”的明确提示。
 */
async function resolveCrashOpenDir({ gameDir, versionId = '', isolation = true, dir } = {}) {
  if (!dir || typeof dir !== 'string') return { ok: false, error: '崩溃目录不存在' };
  const target = path.resolve(dir);
  const allowed = crashDirs(gameDir, versionId, isolation);
  if (!allowed.some((d) => comparePath(path.resolve(d)) === comparePath(target))) {
    return { ok: false, error: '崩溃目录不在当前游戏目录内' };
  }
  let realTarget;
  try {
    realTarget = await fsp.realpath(target);
  } catch {
    return { ok: true, dir: target, real: '' };
  }
  const st = await fsp.stat(realTarget).catch(() => null);
  if (!st || !st.isDirectory()) return { ok: true, dir: target, real: realTarget };
  let realGame;
  try {
    realGame = await fsp.realpath(path.resolve(gameDir));
  } catch {
    realGame = path.resolve(gameDir);
  }
  if (!isInsideOrSame(realGame, realTarget)) {
    return { ok: false, error: '崩溃目录不在当前游戏目录内' };
  }
  return { ok: true, dir: target, real: realTarget };
}

function realpathOrNull(p) {
  try {
    return fs.realpathSync(p);
  } catch {
    return null;
  }
}

/**
 * 扫描候选崩溃报告/日志：目录与文件都必须解析真实路径后仍留在游戏目录（文件留在其真实日志目录）内。
 * 与 crash:openDir 使用同一游戏目录边界，避免分析读取外部软链接日志后“打开崩溃目录”却被拒绝；
 * 整个游戏目录本身被软链到其他磁盘、或链接指向游戏目录内部时保持可用。
 */
function scanCandidates(gameDir, versionId, isolation) {
  const out = [];
  let blocked = 0;
  if (!gameDir) return { candidates: out, blocked };
  const realGame = realpathOrNull(gameDir) || path.resolve(gameDir);
  const seen = new Set();
  for (const dir of crashDirs(gameDir, versionId, isolation)) {
    if (!fs.existsSync(dir)) continue;
    const realDir = realpathOrNull(dir);
    if (!realDir) continue;
    let dirStat;
    try {
      dirStat = fs.statSync(realDir);
    } catch {
      continue;
    }
    // 同名的 crash-reports/logs 是普通文件时直接忽略，不能让 readdirSync 抛异常打断整次分析
    if (!dirStat.isDirectory()) continue;
    if (!isInsideOrSame(realGame, realDir)) {
      blocked++;
      continue;
    }
    let names;
    try {
      names = fs.readdirSync(realDir);
    } catch {
      continue;
    }
    const sub = path.basename(dir);
    for (const name of names) {
      if (!/\.(txt|log)$/i.test(name)) continue;
      if (sub === 'logs' && !/^latest\.log$/i.test(name) && !/crash/i.test(name)) continue;
      const file = path.join(dir, name);
      const realFile = realpathOrNull(file);
      if (!realFile) continue;
      if (!isInsideOrSame(realDir, realFile)) {
        blocked++;
        continue;
      }
      try {
        const st = fs.statSync(realFile);
        if (!st.isFile() || st.size < 200) continue;
        const key = comparePath(realFile);
        if (seen.has(key)) continue;
        seen.add(key);
        out.push({ file, realFile, name, dir, mtime: st.mtimeMs, size: st.size, kind: sub === 'logs' ? 'log' : 'crash' });
      } catch {}
    }
  }
  return { candidates: out.sort((a, b) => b.mtime - a.mtime), blocked };
}

function collectCandidates(gameDir, versionId, isolation) {
  return scanCandidates(gameDir, versionId, isolation).candidates;
}

function findLine(lines, regex) {
  for (const line of lines) if (regex.test(line)) return line.trim();
  return '';
}

function analyze({ gameDir, versionId, isolation = true, since = 0 } = {}) {
  const { candidates, blocked } = scanCandidates(gameDir, versionId, isolation);
  if (!candidates.length) {
    const ignored = blocked > 0 ? '（已忽略指向游戏目录外的链接）' : '';
    return { ok: false, error: `没有找到 crash-reports 或 logs/latest.log${ignored}。先启动一次游戏，崩溃后再来分析。` };
  }
  // 自动崩溃分析只接受本次启动后新写入的报告/日志；只有旧文件时不能把上次的崩溃误报成本次原因
  const cutoff = Number.isFinite(Number(since)) && Number(since) > 0 ? Number(since) : 0;
  const fresh = cutoff ? candidates.filter((c) => c.mtime >= cutoff) : candidates;
  if (!fresh.length) {
    return {
      ok: false,
      stale: true,
      latestMtime: candidates[0].mtime,
      error: '本次启动后没有生成新的崩溃报告或日志（只找到更早的记录）。',
    };
  }
  const latest = fresh[0];
  let raw = '';
  try {
    // crash-reports 的 Description 位于文件开头；latest.log 的异常堆栈位于文件末尾
    const readPath = latest.realFile || latest.file;
    raw = latest.kind === 'log' ? readTail(readPath) : readHead(readPath);
  } catch (e) {
    return { ok: false, error: `读取日志失败：${e.message || e}` };
  }
  const lines = raw.split(/\r?\n/).map((l) => l.trimEnd());
  const summary =
    findLine(lines, /^Description:\s*/i) ||
    findLine(lines, /^Failure message:\s*/i) ||
    findLine(lines, /^Crash report:\s*/i) ||
    findLine(lines, /Exception in thread|java\.lang\.[A-Za-z]+Exception|OutOfMemoryError/i) ||
    '未能从日志中提取明确原因';
  const suspected = findLine(lines, /^Suspected Mods:\s*/i);
  const causes = lines
    .filter((l) => /Caused by:|OutOfMemoryError|NoClassDefFoundError|ClassNotFoundException|AccessDeniedException|OpenGL|LWJGL|GLFW|Mixin|Mod .* (failed|requires)|Fabric|Forge|NeoForge/i.test(l))
    .slice(0, 24);
  const excerpt = lines.filter((l) => l.trim()).slice(0, 80).join('\n');

  const tips = [];
  const hay = raw.length > 400000 ? `${raw.slice(0, 200000)}\n${raw.slice(-200000)}` : raw;
  if (/OutOfMemoryError|Java heap space|GC overhead/i.test(hay)) tips.push('内存不足：在设置里提高最大内存，或减少 Mod / 降低渲染距离。');
  if (/NoClassDefFoundError|ClassNotFoundException|UnsupportedClassVersionError/i.test(hay)) tips.push('缺库或 Java 版本不匹配：先运行「全面检查」，再确认该版本要求的 Java。');
  if (/AccessDeniedException|Permission denied|另一个程序正在使用/i.test(hay)) tips.push('文件被占用或权限不足：关闭游戏/杀毒软件后重试，或把游戏目录放到非系统盘。');
  if (/OpenGL|LWJGL|GLFW|graphics|显卡/i.test(hay)) tips.push('图形/驱动问题：更新显卡驱动，或尝试关闭光影/降低画质。');
  if (/Mixin|mod|fabric|forge|neoforge/i.test(hay)) tips.push('Mod 或加载器冲突：先禁用最近安装的 Mod，再用二分法排查；缺少前置时到「下载 → Mod」补装。');
  if (!tips.length) tips.push('先把 crash-reports 里的完整报告发出来，或点「打开崩溃目录」查看堆栈顶部。');

  return {
    ok: true,
    file: latest.file,
    name: latest.name,
    dir: latest.dir,
    kind: latest.kind,
    mtime: latest.mtime,
    size: latest.size,
    summary,
    suspected,
    causes,
    excerpt,
    tips,
  };
}

module.exports = { analyze, collectCandidates, crashDirs, resolveCrashOpenDir, readHead, readTail };

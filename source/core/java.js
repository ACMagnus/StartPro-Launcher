'use strict';
/**
 * Java 运行时管理：需求推断、自动下载（Adoptium Temurin）、解压与探测
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');
const { fetchJson, downloadFile, throwIfCancelled, cancelError, isCancelled } = require('./net');
const { probeJava, detectJavaList, invalidateJavaCache, javaFits } = require('./launch');

const API_BASE = 'https://api.adoptium.net/v3';

/** 当前平台对应的 Adoptium 参数 */
function platformSpec() {
  const p = process.platform;
  const osName = p === 'win32' ? 'windows' : p === 'darwin' ? 'mac' : 'linux';
  const arch = process.arch === 'arm64' ? 'aarch64' : process.arch === 'ia32' ? 'x32' : 'x64';
  return { os: osName, arch, ext: osName === 'windows' ? 'zip' : 'tar.gz' };
}

/** 可下载的 Java 版本（Adoptium 提供的 LTS） */
async function javaCatalog() {
  const info = await fetchJson(`${API_BASE}/info/available_releases`);
  const lts = (info.available_lts_releases || []).slice().sort((a, b) => a - b);
  return lts.map((major) => ({
    major,
    recommended: major === 21,
    label: `Java ${major}${major === 8 ? '（1.16.5 及更早）' : major === 17 ? '（1.17–1.20.4）' : major === 21 ? '（1.20.5+）' : ''}`,
  }));
}

/** 查询某个 Java 大版本的最新 Temurin 包 */
async function javaPackage(major, opts = {}) {
  const { signal = null } = opts;
  throwIfCancelled(signal);
  const { os, arch } = platformSpec();
  const url = `${API_BASE}/assets/latest/${major}/hotspot?architecture=${arch}&image_type=jdk&os=${os}&vendor=eclipse`;
  const list = await fetchJson(url, { signal });
  if (!Array.isArray(list) || !list.length) throw new Error(`Adoptium 没有适用于本平台的 Java ${major}`);
  const pkg = list[0].binary.package;
  return {
    major,
    version: list[0].version && list[0].version.semver,
    releaseName: list[0].release_name,
    name: pkg.name,
    link: pkg.link,
    size: pkg.size,
    checksum: pkg.checksum,
    os,
    arch,
  };
}

function javaRoot(rootDir) {
  return path.join(rootDir || path.join(os.homedir(), '.pcl2'), 'java');
}

function findJavaExe(dir, depth = 0, maxDepth = 6, visited = new Set()) {
  // macOS Temurin 压缩包为 jdk-*/Contents/Home/bin/java（从安装根目录数第 4 层），
  // 旧上限 3 会漏掉已安装的 Java，导致每次启动都重复下载；这里留足层级并防符号链接环。
  if (depth > maxDepth) return null;
  let real = dir;
  try {
    real = fs.realpathSync(dir);
  } catch {
    return null;
  }
  if (visited.has(real)) return null;
  visited.add(real);
  let entries = [];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return null;
  }
  const exe = process.platform === 'win32' ? 'java.exe' : 'java';
  for (const e of entries) {
    if (e.name === exe && path.basename(dir) === 'bin' && (e.isFile() || e.isSymbolicLink())) {
      const full = path.join(dir, e.name);
      try {
        if (fs.statSync(full).isFile()) return full;
      } catch {
        /* 损坏的符号链接，忽略 */
      }
    }
  }
  for (const e of entries) {
    if (e.isDirectory()) {
      const r = findJavaExe(path.join(dir, e.name), depth + 1, maxDepth, visited);
      if (r) return r;
    }
  }
  return null;
}

/** 已由启动器下载安装的 Java */
async function installedJava(rootDir) {
  const root = javaRoot(rootDir);
  if (!fs.existsSync(root)) return [];
  const out = [];
  for (const dir of fs.readdirSync(root)) {
    if (dir === 'downloads') continue;
    const exe = findJavaExe(path.join(root, dir));
    if (!exe) continue;
    const info = await probeJava(exe).catch(() => null);
    if (info) out.push({ ...info, managed: true, source: '启动器安装', dir: path.join(root, dir) });
  }
  return out;
}

/** 生成解压命令；Windows 通过环境变量传路径，避免用户名/目录里的单引号或 $ 被 PowerShell 当成语法 */
function extractCommand(zipFile, target, platform = process.platform) {
  if (platform === 'win32') {
    return {
      cmd: 'powershell',
      args: ['-NoProfile', '-NonInteractive', '-Command', 'Expand-Archive -LiteralPath $env:SPL_ZIP -DestinationPath $env:SPL_DEST -Force'],
      env: { ...process.env, SPL_ZIP: zipFile, SPL_DEST: target },
    };
  }
  // Linux/macOS 的 GNU tar 不支持解压 zip（GNU tar 1.34 会报 This does not look like a tar archive），
  // 统一使用系统自带 unzip，并通过参数数组安全传递含空格/引号的路径。
  return { cmd: 'unzip', args: ['-q', '-o', zipFile, '-d', target], env: process.env };
}

function runExtract({ cmd, args, env }, signal, label = '解压失败') {
  return new Promise((resolve, reject) => {
    if (isCancelled(signal)) return reject(cancelError());
    let settled = false;
    let stderr = '';
    let aborted = false;
    const p = spawn(cmd, args, { stdio: ['ignore', 'ignore', 'pipe'], env });
    const cleanup = () => {
      if (signal) signal.removeEventListener('abort', onAbort);
    };
    const finish = (err) => {
      if (settled) return;
      settled = true;
      cleanup();
      if (err) reject(err);
      else resolve();
    };
    const onAbort = () => {
      aborted = true;
      try { p.kill('SIGKILL'); } catch {}
      finish(cancelError());
    };
    if (signal) signal.addEventListener('abort', onAbort, { once: true });
    if (p.stderr) {
      p.stderr.on('data', (buf) => {
        if (stderr.length < 2000) stderr += buf.toString('utf8');
      });
    }
    p.on('close', (code) => {
      if (aborted || isCancelled(signal)) return finish(cancelError());
      if (code === 0) return finish();
      const detail = stderr.trim().split(/\r?\n/).pop() || '';
      finish(new Error(`${label}，代码 ${code}${detail ? `：${detail.slice(0, 200)}` : ''}`));
    });
    p.on('error', (err) => {
      if (aborted || isCancelled(signal)) return finish(cancelError());
      finish(err);
    });
  });
}

/** 解压 zip：优先系统工具，失败或系统缺少 unzip 时退回内置 adm-zip，避免自动安装 Java 卡在解压 */
async function unzip(zipFile, target, opts = {}) {
  const { signal = null } = opts || {};
  throwIfCancelled(signal);
  let firstErr = null;
  try {
    await runExtract(extractCommand(zipFile, target), signal);
    return;
  } catch (e) {
    if (isCancelled(signal)) throw cancelError();
    firstErr = e;
  }
  throwIfCancelled(signal);
  try {
    const AdmZip = require('adm-zip');
    new AdmZip(zipFile).extractAllTo(target, true);
    throwIfCancelled(signal);
  } catch (e) {
    if (isCancelled(signal)) throw cancelError();
    throw new Error(`解压失败：${firstErr.message || firstErr}；备用解压也失败：${e.message || e}`);
  }
}

function untar(file, target, signal = null) {
  return runExtract({ cmd: 'tar', args: ['-xzf', file, '-C', target], env: process.env }, signal);
}

const installSlots = new Map();

function waitInstallSlot(prev, signal) {
  if (!signal) return prev.then(() => {}, () => {});
  throwIfCancelled(signal);
  return new Promise((resolve, reject) => {
    let settled = false;
    const cleanup = () => {
      if (signal) signal.removeEventListener('abort', onAbort);
    };
    const finish = () => {
      if (settled) return;
      settled = true;
      cleanup();
      resolve();
    };
    const onAbort = () => {
      if (settled) return;
      settled = true;
      cleanup();
      reject(cancelError());
    };
    signal.addEventListener('abort', onAbort, { once: true });
    prev.then(finish, finish);
  });
}

/** 同一安装目录的安装流程串行执行：取消后的旧安装清理完毕，紧接着的新安装才开始写文件 */
async function acquireInstallSlot(key, signal) {
  while (true) {
    const prev = installSlots.get(key);
    if (!prev) {
      let release;
      const gate = new Promise((resolve) => { release = resolve; });
      installSlots.set(key, gate);
      return () => {
        if (installSlots.get(key) === gate) installSlots.delete(key);
        release();
      };
    }
    await waitInstallSlot(prev, signal);
  }
}

/**
 * 下载并安装一个 Java 大版本
 * @returns {path, major, version, dir, cached}
 */
async function installJava(major, opts = {}) {
  const { signal = null } = opts || {};
  throwIfCancelled(signal);
  const root = javaRoot(opts.rootDir);
  const key = path.resolve(path.join(root, `temurin-${major}`));
  const release = await acquireInstallSlot(key, signal);
  try {
    return await installJavaUnlocked(major, { ...opts, signal });
  } finally {
    release();
  }
}

async function installJavaUnlocked(major, opts = {}) {
  const { rootDir, onProgress, onLog, signal = null } = opts;
  throwIfCancelled(signal);
  const root = javaRoot(rootDir);
  const dir = path.join(root, `temurin-${major}`);
  const log = onLog || (() => {});

  const existing = findJavaExe(dir);
  if (existing) {
    const info = await probeJava(existing);
    if (info && info.major === Number(major)) return { ...info, dir, cached: true };
  }

  log(`解析 Java ${major} 下载地址…`);
  const pkg = await javaPackage(major, { signal });
  throwIfCancelled(signal);
  log(`下载 ${pkg.name}（${(pkg.size / 1024 / 1024).toFixed(0)} MB）`);
  const archive = path.join(root, 'downloads', path.basename(pkg.name));
  // 走统一下载层：大文件自动分段并发 + sha256 校验，比单连接流式快数倍
  await downloadFile(pkg.link, archive, {
    sha256: pkg.checksum || null,
    size: pkg.size || 0,
    retries: 3,
    onProgress,
    signal,
  });
  throwIfCancelled(signal);

  log('解压到 ' + dir);
  let info = null;
  try {
    await fsp.rm(dir, { recursive: true, force: true });
    await fsp.mkdir(dir, { recursive: true });
    if (/\.zip$/i.test(pkg.name)) await unzip(archive, dir, { signal });
    else await untar(archive, dir, signal);
    throwIfCancelled(signal);

    const exe = findJavaExe(dir);
    if (!exe) throw new Error('解压完成但未找到 java 可执行文件');
    if (process.platform !== 'win32') await fsp.chmod(exe, 0o755).catch(() => {});
    info = await probeJava(exe);
    throwIfCancelled(signal);
    if (!info) throw new Error('安装的 Java 无法运行');
  } catch (e) {
    // 解压/探测失败时清掉半成品目录，但保留下载包：内容已通过 SHA-256 校验，下次重试可直接复用
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
    throw e;
  }
  await fsp.unlink(archive).catch(() => {}); // 安装成功后不再保留安装包
  invalidateJavaCache();
  log(`安装完成：${info.output}`);
  return { ...info, dir, cached: false };
}

/** 根据版本 JSON 判断所需 Java 大版本 */
async function requiredJava(versionId, gameDir) {
  const { mergeVersionJson } = require('./version');
  let json = null;
  try {
    json = mergeVersionJson(versionId, gameDir);
  } catch {
    json = null;
  }
  if (json && json.javaVersion && json.javaVersion.majorVersion) {
    return { major: json.javaVersion.majorVersion, source: 'version-json', component: json.javaVersion.component || '' };
  }
  // 回退：按发布日期推断
  let releaseTime = json && json.releaseTime;
  if (!releaseTime) {
    try {
      const manifest = await fetchJson('https://launchermeta.mojang.com/mc/game/version_manifest_v2.json');
      const v = (manifest.versions || []).find((x) => x.id === versionId);
      releaseTime = v && v.releaseTime;
    } catch {
      /* ignore */
    }
  }
  let major = 8;
  if (releaseTime) {
    const t = new Date(releaseTime).getTime();
    if (t >= Date.UTC(2024, 3, 23)) major = 21; // 1.20.5
    else if (t >= Date.UTC(2021, 5, 8)) major = 17; // 1.17
  }
  return { major, source: 'release-time' };
}

/** 从候选列表中挑选最合适的 Java：精确匹配优先，其次选择版本号最低的兼容 Java（避免 1.17 误用 Java 21） */
function pickBestJava(list, required) {
  const fits = (list || []).filter((j) => j && javaFits(required, j.major));
  if (!fits.length) return null;
  fits.sort((a, b) => Number(a.major) - Number(b.major));
  return fits[0];
}

/** 挑选满足要求的 Java：优先精确匹配，其次更高版本 */
async function pickJavaFor(versionId, gameDir, settingsJava, rootDir) {
  const req = await requiredJava(versionId, gameDir);
  const fits = (major) => javaFits(req.major, major);
  // 快路径：设置里手动指定的 Java 已满足要求，直接使用，不再扫描整机
  if (settingsJava) {
    const info = await probeJava(settingsJava).catch(() => null);
    if (info && fits(info.major)) return { required: req, java: info, list: [info] };
  }
  // 其次看启动器自己装过的 Java，通常只有一个，探测很快
  const managed = await installedJava(rootDir);
  let fit = pickBestJava(managed, req.major);
  if (fit) return { required: req, java: fit, list: managed };
  // 最后才扫描本机（带 5 分钟内存缓存 + 异步扫描，不卡主进程）
  const list = await detectJavaList(settingsJava ? [settingsJava] : []);
  fit = pickBestJava(list, req.major);
  return { required: req, java: fit, list };
}

module.exports = { platformSpec, javaCatalog, javaPackage, installJava, installedJava, requiredJava, pickJavaFor, pickBestJava, javaRoot, findJavaExe, extractCommand, extractZip: unzip };

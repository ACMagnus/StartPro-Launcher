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
const { fetchJson, fetchText, downloadFile, probeRemote, throwIfCancelled, cancelError, isCancelled } = require('./net');
const { probeJava, detectJavaList, invalidateJavaCache, javaFits } = require('./launch');
const { resolveSystemExe } = require('./win');
const { validateZipEntries } = require('./zip-safety');

const API_BASE = 'https://api.adoptium.net/v3';
// 国内网络访问 Adoptium 官方 API/GitHub Release 常出现 fetch failed 或低速，
// 元数据与安装包下载均提供南京大学开源镜像站回退（镜像文件与官方同名同版本，仍使用官方 SHA-256 校验）。
const MIRROR_BASE = 'https://mirrors.nju.edu.cn/adoptium';
const MIRROR_LABEL = '南京大学开源镜像站';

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

/** 解析镜像站目录页，找出适用于当前平台的最新 JDK 压缩包（排除 msi/debugimage/sources 等） */
function parseMirrorListing(html, major, spec = platformSpec(), baseUrl = `${MIRROR_BASE}/`) {
  const { os, arch, ext } = spec;
  const prefix = `OpenJDK${major}U-jdk_${arch}_${os}_hotspot_`;
  const suffix = `.${ext}`;
  const best = { name: '', url: '', nums: [] };
  const re = /<a\s+[^>]*href="([^"]+)"[^>]*>([^<]+)<\/a>/gi;
  let m;
  while ((m = re.exec(String(html || '')))) {
    const name = (m[2] || '').trim();
    if (!name.startsWith(prefix) || !name.endsWith(suffix)) continue;
    const tail = name.slice(prefix.length, name.length - suffix.length);
    if (!/^(?:\d+u[0-9a-z]+|\d+(?:\.\d+)+)(?:_\d+)?$/i.test(tail)) continue;
    let url;
    try {
      url = new URL(m[1], baseUrl).toString();
    } catch {
      continue;
    }
    if (!/^https?:\/\//i.test(url)) continue;
    const nums = (tail.match(/\d+/g) || []).map(Number);
    const cmp = () => {
      for (let i = 0; i < Math.max(nums.length, best.nums.length); i++) {
        const d = (nums[i] || 0) - (best.nums[i] || 0);
        if (d) return d;
      }
      return 0;
    };
    if (!best.name || cmp() > 0) {
      best.name = name;
      best.url = url;
      best.nums = nums;
    }
  }
  return best.name ? { name: best.name, url: best.url } : null;
}

/** 根据镜像文件名推导 Adoptium 官方 GitHub Release 的 sha256 校验文件地址（取不到时返回空串） */
function mirrorChecksumUrl(major, name) {
  const m = /^OpenJDK\d+U-jdk_\w+_hotspot_(.+)\.(?:zip|tar\.gz)$/i.exec(name);
  if (!m) return '';
  const ver = m[1];
  let tag = '';
  const m8 = /^(\d+u\d+)(b\d+)$/i.exec(ver);
  if (m8) tag = `jdk${m8[1]}-${m8[2].toLowerCase()}`;
  else {
    const m2 = /^(.+)_(\d+)$/.exec(ver);
    if (!m2) return '';
    tag = `jdk-${m2[1]}%2B${m2[2]}`;
  }
  return `https://github.com/adoptium/temurin${major}-binaries/releases/download/${tag}/${encodeURIComponent(name)}.sha256.txt`;
}

async function mirrorChecksum(major, name, { signal = null } = {}) {
  const url = mirrorChecksumUrl(major, name);
  if (!url) return '';
  try {
    const text = await fetchText(url, { timeout: 6000, retries: 1, signal });
    const m = /\b([a-f0-9]{64})\b/i.exec(text);
    return m ? m[1].toLowerCase() : '';
  } catch (e) {
    if (isCancelled(signal)) throw cancelError();
    return '';
  }
}

/** 从南京大学镜像站查询某个 Java 大版本的最新 Temurin 包 */
async function mirrorJavaPackage(major, opts = {}) {
  const { signal = null, needChecksum = true, timeout = 8000, retries = 2, probeTimeout = 12000 } = opts;
  throwIfCancelled(signal);
  const spec = platformSpec();
  const { os, arch } = spec;
  const dirUrl = `${MIRROR_BASE}/${major}/jdk/${arch}/${os}/`;
  let html;
  try {
    html = await fetchText(dirUrl, { timeout, retries, signal });
  } catch (e) {
    if (isCancelled(signal)) throw cancelError();
    throw new Error(`镜像目录请求失败：${(e && e.message) || e}`);
  }
  const found = parseMirrorListing(html, major, spec, dirUrl);
  if (!found) throw new Error(`镜像中没有适用于本平台的 Java ${major} 安装包`);
  const probe = await probeRemote(found.url, { timeout: probeTimeout, signal });
  throwIfCancelled(signal);
  const checksum = needChecksum ? await mirrorChecksum(major, found.name, { signal }) : '';
  throwIfCancelled(signal);
  const tail = found.name.replace(/\.(zip|tar\.gz)$/i, '').split('hotspot_').pop() || '';
  return {
    major,
    version: tail,
    releaseName: found.name,
    name: found.name,
    link: found.url,
    size: probe.ok ? probe.total : 0,
    checksum: checksum || null,
    os,
    arch,
    source: 'mirror',
  };
}

/** 查询某个 Java 大版本的最新 Temurin 包：优先 Adoptium 官方 API，失败后自动切换国内镜像 */
async function javaPackage(major, opts = {}) {
  const { signal = null, onLog = null } = opts;
  throwIfCancelled(signal);
  const { os, arch } = platformSpec();
  const url = `${API_BASE}/assets/latest/${major}/hotspot?architecture=${arch}&image_type=jdk&os=${os}&vendor=eclipse`;
  let officialErr = null;
  try {
    // 国内经常直接 fetch failed；缩短重试避免启动在官方接口上卡太久，失败立即走镜像
    const list = await fetchJson(url, { timeout: 8000, retries: 2, signal });
    if (!Array.isArray(list) || !list.length) throw new Error(`Adoptium 没有适用于本平台的 Java ${major}`);
    const pkg = list[0].binary.package;
    throwIfCancelled(signal);
    const p = {
      major,
      version: list[0].version && list[0].version.semver,
      releaseName: list[0].release_name,
      name: pkg.name,
      link: pkg.link,
      size: pkg.size,
      checksum: pkg.checksum,
      os,
      arch,
      source: 'adoptium',
    };
    // 官方元数据可用时，顺便探测国内镜像是否有同名同大小的包；有则优先从镜像下载，仍用官方 SHA-256 校验
    try {
      const mirror = await mirrorJavaPackage(major, { signal, needChecksum: false, timeout: 4000, retries: 1, probeTimeout: 4000 });
      if (mirror.name === p.name && (!p.size || !mirror.size || mirror.size === p.size)) {
        p.mirrorLink = mirror.link;
      }
    } catch (e) {
      if (isCancelled(signal)) throw cancelError();
      /* 镜像探测失败不影响官方源 */
    }
    return p;
  } catch (e) {
    if (isCancelled(signal) || (e && e.code === 'TASK_CANCELLED')) throw cancelError();
    officialErr = e;
  }
  throwIfCancelled(signal);
  const log = typeof onLog === 'function' ? onLog : () => {};
  log(`Adoptium 官方源不可用（${(officialErr && officialErr.message) || officialErr}），切换${MIRROR_LABEL}…`);
  try {
    return await mirrorJavaPackage(major, { signal });
  } catch (e) {
    if (isCancelled(signal) || (e && e.code === 'TASK_CANCELLED')) throw cancelError();
    throw new Error(
      `Java ${major} 下载源均不可用：Adoptium 官方源（${(officialErr && officialErr.message) || officialErr}）；${MIRROR_LABEL}（${(e && e.message) || e}）`
    );
  }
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
      cmd: resolveSystemExe('powershell'),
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
  // 无论走系统 unzip 还是 adm-zip 降级，都必须在写出任何文件前校验条目，挡住路径穿越与符号链接
  try {
    validateZipEntries(zipFile, target);
  } catch (e) {
    if (isCancelled(signal)) throw cancelError();
    throw new Error(`解压失败：${(e && e.message) || e}`);
  }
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
  let pkg = await javaPackage(major, { signal, onLog: log });
  throwIfCancelled(signal);
  let archive = path.join(root, 'downloads', path.basename(pkg.name));
  const links = [];
  if (pkg.source === 'mirror') links.push(pkg.link);
  else {
    if (pkg.mirrorLink && pkg.mirrorLink !== pkg.link) links.push(pkg.mirrorLink);
    links.push(pkg.link);
  }
  const viaMirror = pkg.source === 'mirror' || (pkg.mirrorLink && links[0] === pkg.mirrorLink);
  const sizeText = pkg.size ? `（${(pkg.size / 1024 / 1024).toFixed(0)} MB）` : '';
  log(`下载 ${pkg.name}${sizeText}${viaMirror ? ` · ${MIRROR_LABEL}${pkg.source === 'adoptium' ? '（官方校验）' : ''}` : ''}`);
  if (pkg.source === 'mirror' && !pkg.checksum) log('镜像未提供校验文件，将在下载后校验压缩包完整性与 Java 可执行文件');
  // 走统一下载层：大文件自动分段并发 + sha256 校验，比单连接流式快数倍
  const fetchPkg = async (p, l) =>
    downloadFile(l[0], archive, {
      sha256: p.checksum || null,
      size: p.size || 0,
      retries: 3,
      fallbackUrls: l.slice(1),
      onProgress,
      signal,
    });
  let downloadErr = null;
  try {
    await fetchPkg(pkg, links);
  } catch (e) {
    if (isCancelled(signal) || (e && e.code === 'TASK_CANCELLED')) throw cancelError();
    downloadErr = e;
  }
  if (downloadErr && pkg.source === 'adoptium' && !(pkg.mirrorLink && pkg.mirrorLink !== pkg.link)) {
    // 官方元数据可用但下载失败/超时：单独再试一次镜像（此前探测镜像可能只是临时超时）
    log(`Adoptium 官方下载失败（${downloadErr.message}），尝试切换${MIRROR_LABEL}…`);
    let mirrorPkg = null;
    try {
      mirrorPkg = await mirrorJavaPackage(major, { signal, timeout: 8000, retries: 2 });
    } catch (e) {
      if (isCancelled(signal) || (e && e.code === 'TASK_CANCELLED')) throw cancelError();
      throw new Error(`Java ${major} 下载失败：Adoptium 官方源（${downloadErr.message}）；${MIRROR_LABEL}（${e.message}）`);
    }
    throwIfCancelled(signal);
    const same = mirrorPkg.name === pkg.name;
    if (same) {
      mirrorPkg.checksum = pkg.checksum || mirrorPkg.checksum;
      mirrorPkg.size = pkg.size || mirrorPkg.size;
    } else {
      // 镜像版本与官方元数据不同：换用镜像文件名，避免复用旧包的半成品 .tmp
      const nextArchive = path.join(root, 'downloads', path.basename(mirrorPkg.name));
      for (const f of [archive, archive + '.tmp', archive + '.tmp.json']) await fsp.unlink(f).catch(() => {});
      archive = nextArchive;
    }
    const mirrorSizeText = mirrorPkg.size ? `（${(mirrorPkg.size / 1024 / 1024).toFixed(0)} MB）` : '';
    log(`下载 ${mirrorPkg.name}${mirrorSizeText} · ${MIRROR_LABEL}${same && pkg.checksum ? '（官方校验）' : ''}`);
    if (!mirrorPkg.checksum) log('镜像未提供校验文件，将在下载后校验压缩包完整性与 Java 可执行文件');
    try {
      await downloadFile(mirrorPkg.link, archive, {
        sha256: mirrorPkg.checksum || null,
        size: mirrorPkg.size || 0,
        retries: 3,
        onProgress,
        signal,
      });
    } catch (e) {
      if (isCancelled(signal) || (e && e.code === 'TASK_CANCELLED')) throw cancelError();
      throw new Error(`Java ${major} 下载失败：Adoptium 官方源（${downloadErr.message}）；${MIRROR_LABEL}（${e.message}）`);
    }
    pkg = mirrorPkg;
  } else if (downloadErr) {
    const extra = pkg.source === 'mirror'
      ? `${MIRROR_LABEL}（${downloadErr.message}）`
      : `Adoptium 官方源与${MIRROR_LABEL}（${downloadErr.message}）`;
    throw new Error(`Java ${major} 安装包下载失败：${extra}`);
  }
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
    // 解压/探测失败时清掉半成品目录：有 SHA-256 校验的下载包可复用；未校验的包可能已损坏，
    // 且同大小坏包会被下载层误判为缓存命中，必须删除以便下次重试重新下载
    await fsp.rm(dir, { recursive: true, force: true }).catch(() => {});
    if (!pkg.checksum) await fsp.unlink(archive).catch(() => {});
    throw e;
  }
  await fsp.unlink(archive).catch(() => {}); // 安装成功后不再保留安装包
  invalidateJavaCache();
  log(`安装完成：${info.output}`);
  return { ...info, dir, cached: false };
}

/** 按 Minecraft 新版本号/快照名推断 Java 大版本（26.1-snapshot-1 起改为 Java 25） */
function inferJavaMajorFromVersionId(versionId) {
  const s = String(versionId || '').trim();
  if (/^2[6-9](?:\.|w)/i.test(s)) return 25;
  if (/^25w/i.test(s)) return 21;
  const m = /^1\.(\d+)(?:\.(\d+))?/.exec(s);
  if (!m) return 0;
  const minor = Number(m[1]);
  const patch = Number(m[2] || 0);
  if (minor >= 21) return 21; // 1.21.x
  if (minor === 20) return patch >= 5 ? 21 : 17; // 1.20.5+
  if (minor >= 17) return 17;
  return 8;
}

/** 按发布日期推断 Java 大版本：26.1-snapshot-1（2025-12-16）起需要 Java 25 */
function inferJavaMajorFromRelease(releaseTime) {
  const t = new Date(releaseTime).getTime();
  if (!Number.isFinite(t)) return 0;
  if (t >= Date.UTC(2025, 11, 16)) return 25; // 26.1-snapshot-1 / 26.x
  if (t >= Date.UTC(2024, 3, 23)) return 21; // 1.20.5
  if (t >= Date.UTC(2021, 5, 8)) return 17; // 1.17
  return 8;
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
  // 回退：先按版本号/快照名推断（无需联网，26.x 与 1.20/1.17 等都能准确命中）
  let releaseTime = json && json.releaseTime;
  const byId = inferJavaMajorFromVersionId(versionId);
  if (!releaseTime && !byId) {
    try {
      const manifest = await fetchJson('https://launchermeta.mojang.com/mc/game/version_manifest_v2.json');
      const v = (manifest.versions || []).find((x) => x.id === versionId);
      releaseTime = v && v.releaseTime;
    } catch {
      /* ignore */
    }
  }
  if (releaseTime) {
    const byRelease = inferJavaMajorFromRelease(releaseTime);
    if (byRelease) return { major: byRelease, source: 'release-time' };
  }
  if (byId) return { major: byId, source: 'version-id' };
  return { major: 8, source: 'fallback' };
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

module.exports = { platformSpec, javaCatalog, javaPackage, mirrorJavaPackage, parseMirrorListing, mirrorChecksumUrl, installJava, installedJava, requiredJava, inferJavaMajorFromVersionId, inferJavaMajorFromRelease, pickJavaFor, pickBestJava, javaRoot, findJavaExe, extractCommand, extractZip: unzip };

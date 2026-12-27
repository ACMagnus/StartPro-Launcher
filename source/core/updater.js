'use strict';
/**
 * 启动器更新：读取远端 JSON 清单，下载完整包、校验 SHA-256，
 * 在 Windows 上退出旧进程后自动替换文件并重新启动。
 *
 * 清单格式：
 * { "version": "1.2.3", "notes": "...", "url": "https://...zip", "sha256": "..." }
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { spawn } = require('child_process');
const AdmZip = require('adm-zip');
const { downloadFile } = require('./net');
const { validateZipEntries } = require('./saves');
const { resolveSystemExe } = require('./win');

const DEFAULT_MANIFEST_URL = 'https://acmagnus.github.io/StartPro-Launcher/update.json';
// GitHub Pages 偶发 503/超时时，直接回退到仓库 main 分支里的同一份清单
const DEFAULT_MANIFEST_FALLBACKS = ['https://raw.githubusercontent.com/ACMagnus/StartPro-Launcher/main/update.json'];
const fsp = fs.promises;

function parseVersionParts(value) {
  const text = String(value == null ? '' : value).trim().replace(/^v/i, '');
  const noBuild = text.split('+')[0];
  const dash = noBuild.indexOf('-');
  const core = dash >= 0 ? noBuild.slice(0, dash) : noBuild;
  const pre = dash >= 0 ? noBuild.slice(dash + 1) : '';
  return {
    core: core.split('.').map((x) => {
      const n = Number(x);
      return Number.isFinite(n) ? n : 0;
    }),
    pre: pre ? pre.split('.').filter((x) => x !== '') : [],
  };
}

/**
 * 版本比较遵循语义化版本优先级：
 * - 先比较数字主版本段，缺少的段按 0 处理；
 * - 主版本相同时，正式版高于任何预发布版（如 1.5.119 > 1.5.119-beta.1）；
 * - 预发布标识按段比较：纯数字按数值、数字标识低于文字标识、文字按字典序；
 * - 构建元数据（+build）不参与比较，1.5.119+build.5 与 1.5.119 等价。
 */
function compareVersion(a, b) {
  const va = parseVersionParts(a);
  const vb = parseVersionParts(b);
  for (let i = 0; i < Math.max(va.core.length, vb.core.length); i++) {
    const x = va.core[i] || 0;
    const y = vb.core[i] || 0;
    if (x > y) return 1;
    if (x < y) return -1;
  }
  if (!va.pre.length || !vb.pre.length) {
    if (va.pre.length === vb.pre.length) return 0;
    return va.pre.length ? -1 : 1;
  }
  for (let i = 0; i < Math.max(va.pre.length, vb.pre.length); i++) {
    const x = va.pre[i];
    const y = vb.pre[i];
    if (x === undefined) return -1;
    if (y === undefined) return 1;
    const xn = /^\d+$/.test(x);
    const yn = /^\d+$/.test(y);
    if (xn && yn) {
      const dx = Number(x);
      const dy = Number(y);
      if (dx > dy) return 1;
      if (dx < dy) return -1;
    } else if (xn !== yn) {
      return xn ? -1 : 1;
    } else if (x > y) {
      return 1;
    } else if (x < y) {
      return -1;
    }
  }
  return 0;
}

async function sha256File(file) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const rs = fs.createReadStream(file);
    rs.on('error', reject);
    rs.on('data', (chunk) => hash.update(chunk));
    rs.on('end', () => resolve(hash.digest('hex')));
  });
}

function manifestCandidates(target, fallbackUrls = []) {
  const list = [target, ...(fallbackUrls || [])];
  if (target === DEFAULT_MANIFEST_URL) list.push(...DEFAULT_MANIFEST_FALLBACKS);
  return list.filter((u, i, a) => u && a.indexOf(u) === i);
}

async function fetchManifestOnce(url, headers, timeout) {
  try {
    const res = await fetch(url, { headers, signal: AbortSignal.timeout(timeout) });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const body = await res.json();
    if (!body || !body.version) throw new Error('更新清单格式不正确');
    return { ok: true, body };
  } catch (e) {
    return { ok: false, error: e };
  }
}

async function check(url, currentVersion, opts = {}) {
  const target = String(url || '').trim() || DEFAULT_MANIFEST_URL;
  const { retries = 3, timeout = 15000, fallbackUrls = [], retryDelay = 500 } = opts || {};
  const graceMs = Number.isFinite(Number(opts.graceMs)) && Number(opts.graceMs) >= 0 ? Number(opts.graceMs) : Math.min(1500, timeout);
  const candidates = manifestCandidates(target, fallbackUrls);
  const headers = { 'User-Agent': `StartPro/${String(currentVersion || '').replace(/[^\w.-]/g, '')}`, Accept: 'application/json' };
  let data = null;
  let lastErr = null;
  for (let round = 0; round < Math.max(1, retries) && !data; round++) {
    // 所有候选清单并行请求：GitHub Pages 503/卡住时不会被它拖住，
    // 两个来源都成功时选择版本较新的清单，避免 Pages 旧缓存把启动器留在旧版本。
    const roundData = await new Promise((resolve) => {
      let best = null;
      let lastRoundErr = null;
      let done = 0;
      let settled = false;
      let graceTimer = null;
      const finish = () => {
        if (settled) return;
        settled = true;
        if (graceTimer) clearTimeout(graceTimer);
        resolve({ data: best, error: lastRoundErr });
      };
      candidates.forEach((cur) => {
        fetchManifestOnce(cur, headers, timeout).then((r) => {
          done++;
          if (settled) return;
          if (r.ok) {
            if (!best || compareVersion(r.body.version, best.version) > 0) best = r.body;
            if (!graceTimer) graceTimer = setTimeout(finish, graceMs);
          } else {
            lastRoundErr = r.error;
          }
          if (done >= candidates.length) finish();
        });
      });
    });
    data = roundData.data;
    if (!data && roundData.error) lastErr = roundData.error;
    if (!data && round < Math.max(1, retries) - 1 && retryDelay > 0) {
      await new Promise((r) => setTimeout(r, retryDelay * (round + 1)));
    }
  }
  if (!data) throw new Error(`更新清单请求失败：${lastErr && lastErr.message ? lastErr.message : lastErr || '未知错误'}`);
  const manifestSize = Number(data.size);
  return {
    current: currentVersion,
    version: String(data.version),
    notes: String(data.notes || data.changelog || ''),
    url: String(data.url || ''),
    sha256: String(data.sha256 || ''),
    size: Number.isFinite(manifestSize) && manifestSize > 0 ? manifestSize : 0,
    hasUpdate: compareVersion(data.version, currentVersion) > 0,
    checkedAt: new Date().toISOString(),
  };
}

async function downloadUpdate(info, destDir, onProgress = null) {
  if (!info || !info.url) throw new Error('更新清单没有下载地址');
  await fsp.mkdir(destDir, { recursive: true });
  const file = path.join(destDir, `StartPro-${String(info.version).replace(/[^\w.-]/g, '_')}.zip`);
  const wantSha = String(info.sha256 || '').trim().toLowerCase();
  // 「仅下载」后再点「立即更新并重启」会再次进入这里：已有完整更新包且 SHA-256 与清单一致时直接复用，
  // 避免把同一个 100 MB 更新包重复下载一遍；没有哈希或校验不符的旧文件仍会丢弃重下。
  if (/^[0-9a-f]{64}$/.test(wantSha)) {
    try {
      const st = await fsp.stat(file);
      if (st.isFile() && st.size > 0 && (await sha256File(file)).toLowerCase() === wantSha) {
        return { file, size: st.size, cached: true };
      }
    } catch {}
  }
  const candidates = [info.url];
  // GitHub Release 直连在国内经常只有几十 KB/s，失败时自动走镜像重试（仍做 SHA-256 校验）
  if (/^https:\/\/github\.com\//i.test(info.url)) candidates.push('https://gh-proxy.com/' + info.url);
  const expectedSize = Number(info.size) > 0 ? Number(info.size) : 0;
  const isSizeMismatch = (e) => {
    const msg = String((e && e.message) || e || '');
    return /size mismatch|SEGMENT_TOTAL_SIZE_MISMATCH|sha256 mismatch|HTTP 416|Range Not Satisfiable/i.test(msg);
  };
  // 把清单大小与 SHA-256 直接交给下载层：已知大小时跳过 1 字节探测，
  // 完整残留 .tmp 可在校验后直接复用，未完成的残片也能从断点续传而不是整包重下。
  const tryDownload = async (sizeHint) => {
    let lastErr = null;
    for (const url of candidates) {
      await fsp.rm(file, { force: true }).catch(() => {});
      try {
        await downloadFile(url, file, {
          retries: 2,
          onProgress,
          sha256: info.sha256 || null,
          size: sizeHint,
        });
        return { ok: true, error: null };
      } catch (e) {
        lastErr = e;
        await fsp.rm(file, { force: true }).catch(() => {});
      }
    }
    return { ok: false, error: lastErr };
  };
  let attempt = await tryDownload(expectedSize);
  // 清单 size 写错时（过小/过大都会导致大小校验、SHA-256 或 Range 失败），
  // 去掉大小提示重新探测远端总长再下一次；SHA-256 仍然强制校验，不会降低完整性要求。
  if (!attempt.ok && expectedSize > 0 && isSizeMismatch(attempt.error)) {
    attempt = await tryDownload(0);
  }
  if (!attempt.ok) throw attempt.error || new Error('更新包下载失败');
  return { file, size: (await fsp.stat(file)).size, cached: false };
}

async function findPackageRoot(staging) {
  const candidates = [staging];
  const entries = await fsp.readdir(staging, { withFileTypes: true }).catch(() => []);
  for (const ent of entries) {
    if (ent.isDirectory() && ent.name !== '__MACOSX') candidates.push(path.join(staging, ent.name));
  }
  for (const dir of candidates) {
    const exe = path.join(dir, 'StartPro Launcher.exe');
    const asar = path.join(dir, 'resources', 'app.asar');
    const bat = path.join(dir, 'start.bat');
    if (await fsp.stat(exe).then((s) => s.isFile()).catch(() => false)
      && await fsp.stat(asar).then((s) => s.isFile()).catch(() => false)
      && await fsp.stat(bat).then((s) => s.isFile()).catch(() => false)) {
      return dir;
    }
  }
  throw new Error('更新包结构不完整：缺少 StartPro Launcher.exe、resources/app.asar 或 start.bat');
}

async function stageUpdate(info, destDir, onProgress = null) {
  if (!info || !info.sha256) throw new Error('更新清单缺少 SHA-256，已拒绝自动安装');
  const downloaded = await downloadUpdate(info, destDir, onProgress);
  const safeVersion = String(info.version).replace(/[^\w.-]/g, '_');
  const staging = path.join(destDir, `staging-${safeVersion}`);
  await fsp.rm(staging, { recursive: true, force: true }).catch(() => {});
  try {
    // 即使更新包带 SHA-256 校验，也在解压前拦住 ../、绝对路径、盘符与符号链接条目，
    // 防止自定义更新源或打包失误把文件写到 staging 之外
    validateZipEntries(downloaded.file, staging);
    const zip = new AdmZip(downloaded.file);
    await new Promise((resolve, reject) => {
      zip.extractAllToAsync(staging, true, true, (err) => (err ? reject(err) : resolve()));
    }).catch((err) => {
      throw new Error(`更新包解压失败：${err.message || err}`);
    });
  } catch (err) {
    await fsp.rm(staging, { recursive: true, force: true }).catch(() => {});
    throw err.message && err.message.startsWith('更新包') ? err : new Error(String(err.message || err));
  }
  const root = await findPackageRoot(staging);
  return { root, file: downloaded.file, size: downloaded.size, staging };
}

function psQuote(s) {
  return "'" + String(s).replace(/'/g, "''") + "'";
}

// 生成更新替换脚本；robocopy 优先使用 %SystemRoot%\System32 下的绝对路径，
// 避免在精简 PATH 的环境里因找不到 robocopy/powershell 导致自动更新失败。
function applyScript(robocopyPath) {
  const rc = psQuote(robocopyPath || resolveSystemExe('robocopy'));
  return String.raw`param(
  [Parameter(Mandatory=$true)][int]$ParentPid,
  [Parameter(Mandatory=$true)][string]$Source,
  [Parameter(Mandatory=$true)][string]$Dest,
  [Parameter(Mandatory=$true)][string]$ExeName,
  [Parameter(Mandatory=$true)][string]$ZipPath
)
$ErrorActionPreference = 'Stop'
$log = Join-Path (Split-Path -Parent $PSCommandPath) 'apply.log'
function Write-Log([string]$Message) {
  Add-Content -LiteralPath $log -Value ('[{0}] {1}' -f (Get-Date).ToString('s'), $Message) -Encoding UTF8
}
Write-Log "waiting for launcher pid $ParentPid"
try { Wait-Process -Id $ParentPid -Timeout 60 -ErrorAction Stop } catch { }
Start-Sleep -Milliseconds 1500
$target = Join-Path $Dest $ExeName
if (-not (Test-Path -LiteralPath $target)) {
  Write-Log 'launcher exe missing before update'
  exit 2
}
# 等待旧进程和 Electron 子进程释放 exe 文件锁
for ($i = 0; $i -lt 20; $i++) {
  try {
    $stream = [System.IO.File]::Open($target, [System.IO.FileMode]::Open, [System.IO.FileAccess]::ReadWrite, [System.IO.FileShare]::None)
    $stream.Close()
    break
  } catch {
    Start-Sleep -Milliseconds 500
  }
}
Write-Log "copying update from $Source to $Dest"
& ${rc} $Source $Dest /E /R:2 /W:2 /NFL /NDL /NJH /NJS /NP /LOG+:$log | Out-Null
$code = $LASTEXITCODE
Write-Log "robocopy exit $code"
if ($code -ge 8) {
  Write-Log 'update copy failed'
  if (Test-Path -LiteralPath $target) { Start-Process -FilePath $target -WorkingDirectory $Dest }
  exit $code
}
if (-not (Test-Path -LiteralPath $target)) {
  Write-Log 'updated launcher exe missing'
  exit 2
}
Remove-Item -LiteralPath $Source -Recurse -Force -ErrorAction SilentlyContinue
Remove-Item -LiteralPath $ZipPath -Force -ErrorAction SilentlyContinue
Write-Log 'restarting launcher'
Start-Process -FilePath $target -WorkingDirectory $Dest
exit 0
`;
}

async function installUpdate(info, opts = {}) {
  const { downloadDir, appDir, exePath, parentPid, isPackaged, onProgress } = opts;
  if (!isPackaged) throw new Error('自动安装只支持打包后的 Windows 完整包；开发模式请手动更新');
  if (process.platform !== 'win32') throw new Error('自动安装目前只支持 Windows 完整包');
  if (!downloadDir || !appDir || !exePath || !Number.isFinite(Number(parentPid))) throw new Error('自动更新参数不完整');
  await fsp.access(appDir, fs.constants.W_OK).catch(() => {
    throw new Error('启动器目录不可写，请把程序放到有写入权限的目录后再更新');
  });
  const staged = await stageUpdate(info, downloadDir, onProgress);
  const script = path.join(downloadDir, 'apply-update.ps1');
  await fsp.writeFile(script, applyScript(resolveSystemExe('robocopy')), 'utf8');
  const args = [
    '-NoProfile',
    '-ExecutionPolicy', 'Bypass',
    '-File', script,
    '-ParentPid', String(parentPid),
    '-Source', staged.root,
    '-Dest', appDir,
    '-ExeName', path.basename(exePath),
    '-ZipPath', staged.file,
  ];
  const child = spawn(resolveSystemExe('powershell'), args, {
    cwd: downloadDir,
    detached: true,
    stdio: 'ignore',
    windowsHide: true,
  });
  child.unref();
  return { restarting: true, file: staged.file, staging: staged.root };
}

module.exports = {
  DEFAULT_MANIFEST_URL,
  DEFAULT_MANIFEST_FALLBACKS,
  check,
  downloadUpdate,
  stageUpdate,
  installUpdate,
  applyScript,
  compareVersion,
  sha256File,
};

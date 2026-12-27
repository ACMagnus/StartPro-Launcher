'use strict';
/**
 * 存档管理（PCL 百宝箱同款思路）：
 * 扫描全局与版本隔离目录下的所有单人存档，读取 level.dat 显示世界名/游戏模式，
 * 支持 zip 备份、从备份或外部 zip 导入、删除（交给回收站）。
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const zlib = require('zlib');
const crypto = require('crypto');
const { execFile } = require('child_process');
const { readNbt } = require('./nbt');
const { versionsDir, versionDir, isInternalVersionTempName } = require('./version');
const { inside, realpathOrNull, assertDirectoryRoot } = require('./path-safety');
const { resolveSystemExe } = require('./win');

const GAME_TYPES = ['生存模式', '创造模式', '冒险模式', '旁观模式'];

function safeName(s, fallback = '世界') {
  const v = String(s || '')
    .replace(/[\\/:*?"<>|\x00-\x1f]/g, '_')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 48);
  return v || fallback;
}

function stamp(d = new Date()) {
  const p = (n) => String(n).padStart(2, '0');
  return `${d.getFullYear()}${p(d.getMonth() + 1)}${p(d.getDate())}-${p(d.getHours())}${p(d.getMinutes())}${p(d.getSeconds())}`;
}

/** 当前游戏目录中所有可能出现存档的位置：全局 saves + 每个版本的隔离 saves */
async function saveRoots(gameDir) {
  const globalSaves = path.join(gameDir, 'saves');
  // saves 根是文件、失效软链接或指向文件的软链接时直接报错，避免界面误显示“没有存档”
  await assertDirectoryRoot(globalSaves, '存档目录 saves ');
  const roots = [{ dir: globalSaves, scope: 'global', versionId: '' }];
  const vdir = versionsDir(gameDir);
  let entries = [];
  try {
    entries = await fsp.readdir(vdir, { withFileTypes: true });
  } catch {
    return roots;
  }
  // 真实版本目录排在软链接版本目录之前，多个版本指向同一磁盘目录时优先归属真实版本
  // 版本删除/复制/回滚事务临时目录不是有效版本，不能把其中的 saves 当成幽灵隔离存档列出来；
  // 只过滤严格内部命名，手工创建的点前缀版本（如 .spl-my-version）仍应展示其存档
  const ordered = entries
    .filter((ent) => (ent.isDirectory() || ent.isSymbolicLink()) && !isInternalVersionTempName(ent.name))
    .sort((a, b) => (Number(a.isSymbolicLink()) - Number(b.isSymbolicLink())) || a.name.localeCompare(b.name, 'zh-CN'));
  for (const ent of ordered) {
    const sd = path.join(vdir, ent.name, 'saves');
    try {
      if ((await fsp.stat(sd)).isDirectory()) roots.push({ dir: sd, scope: 'version', versionId: ent.name });
    } catch {}
  }
  return roots;
}

async function listBackupDir(gameDir) {
  return path.join(gameDir, 'backups', 'saves');
}

const BACKUP_ROOT_LABEL = '备份目录 backups ';
const BACKUP_SLOT_LABEL = '备份目录 backups/saves ';

/** 备份根目录（backups）和存档备份槽（backups/saves）都必须是文件夹或指向文件夹的软链接 */
async function assertBackupRoots(gameDir) {
  const backups = path.join(gameDir, 'backups');
  const dir = path.join(backups, 'saves');
  await assertDirectoryRoot(backups, BACKUP_ROOT_LABEL);
  await assertDirectoryRoot(dir, BACKUP_SLOT_LABEL);
  return { backups, dir };
}

/** 创建并返回已校验的存档备份目录；路径被文件/失效软链接占用时给出明确中文错误 */
async function ensureBackupDir(gameDir) {
  if (!gameDir) throw new Error('还没有设置游戏目录');
  const { backups, dir } = await assertBackupRoots(gameDir);
  await fsp.mkdir(backups, { recursive: true });
  await fsp.mkdir(dir, { recursive: true });
  return dir;
}

async function dirSize(dir) {
  let total = 0;
  let stack = [dir];
  let guard = 0;
  while (stack.length && guard < 20000) {
    const cur = stack.pop();
    let entries;
    try {
      entries = await fsp.readdir(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      guard++;
      const p = path.join(cur, ent.name);
      try {
        if (ent.isDirectory()) stack.push(p);
        else if (ent.isFile()) total += (await fsp.stat(p)).size;
      } catch {}
    }
  }
  return total;
}

function isRealChild(rootReal, real) {
  return !!real && real !== rootReal && inside(rootReal, real);
}

async function readWorldMeta(dir) {
  const realDir = await realpathOrNull(dir);
  if (!realDir) return null;
  const levelPath = path.join(dir, 'level.dat');
  // 只读取仍位于当前存档目录内的 level.dat；文件软链接指向外部时视为无效世界
  const levelReal = await realpathOrNull(levelPath);
  if (!isRealChild(realDir, levelReal)) return null;
  let raw;
  try {
    raw = await fsp.readFile(levelReal);
  } catch {
    return null;
  }
  let data = null;
  try {
    const nbt = readNbt(zlib.gunzipSync(raw));
    data = nbt.data && nbt.data.Data ? nbt.data.Data : nbt.data;
  } catch {
    // level.dat 损坏的存档仍然列出来，让用户可以备份或清理
    data = {};
  }
  const name = typeof data.LevelName === 'string' && data.LevelName.trim() ? data.LevelName.trim() : path.basename(dir);
  const lastPlayed = Number(data.LastPlayed) || 0;
  const gameType = Number.isInteger(data.GameType) ? data.GameType : -1;
  const versionName = (data.Version && data.Version.Name) || '';
  let icon = null;
  try {
    const iconPath = path.join(dir, 'icon.png');
    const iconReal = await realpathOrNull(iconPath);
    if (isRealChild(realDir, iconReal)) {
      const st = await fsp.stat(iconReal);
      if (st.isFile() && st.size > 0 && st.size <= 512 * 1024) {
        icon = `data:image/png;base64,${(await fsp.readFile(iconReal)).toString('base64')}`;
      }
    }
  } catch {}
  return { name, lastPlayed, gameType, gameTypeLabel: GAME_TYPES[gameType] || '未知模式', versionName, icon };
}

/** 列出所有存档；同一路径只出现一次 */
async function listSaves(gameDir) {
  if (!gameDir) return [];
  const roots = await saveRoots(gameDir);
  const rootPairs = (await Promise.all(roots.map(async (root) => ({ root, realRoot: await realpathOrNull(root.dir) }))))
    .filter((x) => x.realRoot);
  const realRoots = rootPairs.map((x) => x.realRoot);
  const seen = new Set();
  const out = [];
  for (const { root, realRoot } of rootPairs) {
    let entries;
    try {
      entries = await fsp.readdir(root.dir, { withFileTypes: true });
    } catch {
      continue;
    }
    // 普通目录排在软链接目录之前，同目录既能直连又存在别名时展示真实目录而不是别名
    const ordered = [...entries].sort((a, b) => Number(a.isSymbolicLink()) - Number(b.isSymbolicLink()));
    for (const ent of ordered) {
      const isLink = ent.isSymbolicLink();
      if (!ent.isDirectory() && !isLink) continue;
      const dir = path.join(root.dir, ent.name);
      // 普通条目的真实路径可直接由已解析的根拼出，省去每个存档一次 realpath 系统调用
      const real = isLink ? await realpathOrNull(dir) : path.join(realRoot, ent.name);
      if (!real) continue;
      if (isLink) {
        // 与 resolveSaveDir 一致：允许仍位于任一存档根内的目录软链接，隐藏指向外部或存档根本身的别名
        const lst = await fsp.stat(real).catch(() => null);
        if (!lst || !lst.isDirectory()) continue;
        if (!realRoots.some((r) => real !== r && inside(r, real))) continue;
      }
      if (seen.has(real)) continue;
      seen.add(real);
      const meta = await readWorldMeta(dir);
      if (!meta) continue;
      let st;
      try {
        st = await fsp.stat(dir);
      } catch {
        continue;
      }
      const size = await dirSize(dir);
      out.push({
        key: crypto.createHash('sha1').update(real).digest('hex').slice(0, 16),
        dir,
        folder: ent.name,
        isAlias: isLink,
        scope: root.scope,
        versionId: root.versionId,
        name: meta.name,
        gameType: meta.gameType,
        gameTypeLabel: meta.gameTypeLabel,
        versionName: meta.versionName,
        icon: meta.icon,
        size,
        lastPlayed: meta.lastPlayed || st.mtimeMs,
        mtime: st.mtimeMs,
      });
    }
  }
  return out.sort((a, b) => b.lastPlayed - a.lastPlayed);
}

/** 校验并返回合法存档目录，挡住来自渲染层的任意路径 */
async function resolveSaveDir(gameDir, dir) {
  if (!gameDir || !dir) throw new Error('缺少存档路径');
  const abs = path.resolve(dir);
  const roots = (await saveRoots(gameDir)).map((r) => path.resolve(r.dir));
  if (!roots.some((r) => inside(r, abs) && abs !== r)) throw new Error('存档路径不在当前游戏目录内');
  const st = await fsp.stat(abs).catch(() => null);
  if (!st || !st.isDirectory()) throw new Error('存档不存在或已被移动');
  // 挡住 saves 内的软链接条目跳出存档根目录；根目录本身被软链到其他磁盘仍然允许
  const real = await realpathOrNull(abs);
  const realRoots = await Promise.all(roots.map(realpathOrNull));
  if (!real || !realRoots.some((r) => r && real !== r && inside(r, real))) throw new Error('存档路径不在当前游戏目录内');
  return abs;
}

async function resolveBackupFile(gameDir, file) {
  if (!gameDir) throw new Error('还没有设置游戏目录');
  const { dir } = await assertBackupRoots(gameDir);
  const abs = path.resolve(String(file || ''));
  if (!inside(dir, abs) || !/\.zip$/i.test(abs)) throw new Error('备份文件不在备份目录内');
  const st = await fsp.stat(abs).catch(() => null);
  if (!st || !st.isFile()) throw new Error('备份不存在或已被移动');
  const real = await realpathOrNull(abs);
  const realDir = await realpathOrNull(dir);
  if (!real || !realDir || real === realDir || !inside(realDir, real)) throw new Error('备份文件不在备份目录内');
  return abs;
}

function run(cmd, args, opts = {}) {
  return new Promise((resolve, reject) => {
    execFile(cmd, args, { windowsHide: true, maxBuffer: 4 * 1024 * 1024, ...opts }, (err, stdout, stderr) => {
      if (err) reject(new Error(String(stderr || err.message || err).trim().slice(0, 300)));
      else resolve(stdout);
    });
  });
}

function psQuote(s) {
  return "'" + String(s).replace(/'/g, "''") + "'";
}

/** 压缩整个目录；优先用系统自带 zip / PowerShell（流式、低内存），不可用时退回 adm-zip */
async function zipDir(srcDir, destZip) {
  await fsp.mkdir(path.dirname(destZip), { recursive: true });
  try {
    if (process.platform === 'win32') {
      await run(resolveSystemExe('powershell'), [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Compress-Archive -Path ${psQuote(path.join(srcDir, '*'))} -DestinationPath ${psQuote(destZip)} -Force`,
      ]);
    } else {
      await run('zip', ['-q', '-r', '-1', destZip, '.'], { cwd: srcDir });
    }
    if ((await fsp.stat(destZip)).size > 0) return;
  } catch {}
  const AdmZip = require('adm-zip');
  const zip = new AdmZip();
  zip.addLocalFolder(srcDir);
  zip.writeZip(destZip);
}

/** 解压前校验 zip 条目：拒绝 ../、绝对路径、盘符路径、NUL 与符号链接，防止外部存档包写出目标目录 */
function validateZipEntries(zipFile, targetDir) {
  let AdmZip = null;
  try {
    AdmZip = require('adm-zip');
  } catch {
    // 不能在校验组件缺失时静默跳过：那会让路径穿越/绝对路径条目直接进入解压流程。
    throw new Error('缺少压缩包安全校验组件，无法安全导入存档，请重新安装或修复应用');
  }
  const entries = new AdmZip(zipFile).getEntries();
  if (entries.length > 200000) throw new Error('压缩包文件数量异常，已拒绝导入');
  const root = path.resolve(targetDir);
  const prefix = root + path.sep;
  for (const e of entries) {
    const raw = String(e.entryName || '').replace(/\\/g, '/');
    if (!raw) continue;
    if (raw.includes('\0') || raw.startsWith('/') || /^[a-zA-Z]:/.test(raw)) {
      throw new Error(`压缩包包含非法路径：${raw}`);
    }
    if (raw.split('/').some((p) => p === '..')) throw new Error(`压缩包包含非法路径：${raw}`);
    const dest = path.resolve(root, raw);
    if (dest !== root && !dest.startsWith(prefix)) throw new Error(`压缩包包含非法路径：${raw}`);
    const attr = Number((e.header && e.header.attr) || 0);
    const mode = (attr >>> 16) & 0o170000;
    if (mode === 0o120000) throw new Error(`压缩包包含符号链接：${raw}`);
  }
}

async function extractZip(zipFile, targetDir) {
  await fsp.mkdir(targetDir, { recursive: true });
  validateZipEntries(zipFile, targetDir);
  try {
    if (process.platform === 'win32') {
      await run(resolveSystemExe('powershell'), [
        '-NoProfile',
        '-NonInteractive',
        '-Command',
        `Expand-Archive -LiteralPath ${psQuote(zipFile)} -DestinationPath ${psQuote(targetDir)} -Force`,
      ]);
    } else {
      await run('unzip', ['-q', '-o', zipFile, '-d', targetDir]);
    }
    return;
  } catch {}
  const AdmZip = require('adm-zip');
  new AdmZip(zipFile).extractAllTo(targetDir, true);
}

async function findLevelDir(dir, depth = 2) {
  const entries = await fsp.readdir(dir, { withFileTypes: true }).catch(() => []);
  if (entries.some((e) => e.isFile() && e.name === 'level.dat')) return dir;
  if (depth <= 0) return null;
  const dirs = entries
    .filter((e) => e.isDirectory() && !e.name.startsWith('__MACOSX'))
    .map((e) => path.join(dir, e.name));
  for (const d of dirs) {
    const r = await findLevelDir(d, depth - 1);
    if (r) return r;
  }
  return null;
}

async function uniqueDir(parent, base) {
  let name = safeName(base, '存档');
  let target = path.join(parent, name);
  for (let i = 2; i < 1000; i++) {
    try {
      await fsp.access(target);
      name = `${safeName(base, '存档')}-${i}`;
      target = path.join(parent, name);
    } catch {
      return { name, target };
    }
  }
  const name2 = `${safeName(base, '存档')}-${Date.now()}`;
  return { name: name2, target: path.join(parent, name2) };
}

/**
 * 备份前扫描存档目录树：不允许通过符号链接读取或打包存档目录外的内容，
 * 也不跟随目录软链接，避免 zip 递归进入外部目录或形成环。
 */
async function assertBackupTreeSafe(dir) {
  const realRoot = await realpathOrNull(dir);
  if (!realRoot) throw new Error('存档不存在或已被移动');
  let stack = [dir];
  let guard = 0;
  while (stack.length) {
    const cur = stack.pop();
    let entries;
    try {
      entries = await fsp.readdir(cur, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const ent of entries) {
      guard++;
      if (guard > 200000) throw new Error('存档目录文件数量异常，无法备份');
      const p = path.join(cur, ent.name);
      if (ent.isSymbolicLink()) {
        const real = await realpathOrNull(p);
        if (!isRealChild(realRoot, real)) throw new Error('存档内包含指向存档目录外的符号链接，无法备份');
        let st = null;
        try {
          st = await fsp.stat(real);
        } catch {}
        if (!st || st.isDirectory()) throw new Error('存档内包含无法安全跟随的符号链接，无法备份');
      } else if (ent.isDirectory()) {
        stack.push(p);
      }
    }
  }
}

/** 把指定存档备份为 zip（不修改原存档） */
async function backupSave(gameDir, dir) {
  const src = await resolveSaveDir(gameDir, dir);
  await assertBackupTreeSafe(src);
  const meta = (await readWorldMeta(src)) || { name: path.basename(src) };
  const backups = await ensureBackupDir(gameDir);
  const base = safeName(meta.name || path.basename(src));
  let dest = path.join(backups, `${base}-${stamp()}.zip`);
  for (let i = 2; i < 100 && fs.existsSync(dest); i++) dest = path.join(backups, `${base}-${stamp()}-${i}.zip`);
  await zipDir(src, dest);
  const st = await fsp.stat(dest);
  return { ok: true, file: dest, name: path.basename(dest), size: st.size, createdAt: st.mtimeMs };
}

async function listBackups(gameDir) {
  if (!gameDir) return [];
  // 备份根目录或备份槽被文件/失效软链接占用时明确报错，不再静默显示“还没有备份”
  const { dir } = await assertBackupRoots(gameDir);
  let names = [];
  try {
    names = await fsp.readdir(dir);
  } catch {
    return [];
  }
  const out = [];
  const realDir = await realpathOrNull(dir);
  if (!realDir) return [];
  for (const name of names) {
    if (!/\.zip$/i.test(name)) continue;
    const file = path.join(dir, name);
    try {
      const st = await fsp.stat(file);
      if (!st.isFile()) continue;
      const real = await realpathOrNull(file);
      if (!real || real === realDir || !inside(realDir, real)) continue;
      out.push({ file, name, size: st.size, createdAt: st.mtimeMs });
    } catch {}
  }
  return out.sort((a, b) => b.createdAt - a.createdAt).slice(0, 100);
}

/** 从 zip（备份或外部整合包里的单存档）导入为新存档，不覆盖现有世界 */
async function importZip(gameDir, zipFile, opts = {}) {
  if (!gameDir) throw new Error('未设置游戏目录');
  const absZip = path.resolve(String(zipFile || ''));
  if (!/\.zip$/i.test(absZip)) throw new Error('只支持导入 .zip 格式的存档压缩包');
  const st = await fsp.stat(absZip).catch(() => null);
  if (!st || !st.isFile()) throw new Error('找不到压缩包文件');
  const savesDir = path.join(gameDir, 'saves');
  // 与列表/备份入口保持同一套校验：saves 被文件或失效软链接占用时直接说明原因，
  // 不再在 mkdir 时抛出 EEXIST/ENOENT 这类底层错误。
  await assertDirectoryRoot(savesDir, '存档目录 saves ');
  const backupsRoot = path.join(gameDir, 'backups');
  await assertDirectoryRoot(backupsRoot, BACKUP_ROOT_LABEL);
  const tmp = path.join(backupsRoot, `.import-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`);
  await fsp.mkdir(savesDir, { recursive: true });
  await fsp.mkdir(tmp, { recursive: true });
  try {
    await extractZip(absZip, tmp);
    const worldDir = await findLevelDir(tmp, 2);
    if (!worldDir) throw new Error('压缩包里没有找到 level.dat，不是有效的 Minecraft 存档');
    const meta = (await readWorldMeta(worldDir)) || {};
    const baseName = opts.folderName || meta.name || path.basename(absZip, path.extname(absZip));
    const { name, target } = await uniqueDir(savesDir, baseName);
    await fsp.rename(worldDir, target).catch(async () => {
      await fsp.cp(worldDir, target, { recursive: true });
    });
    return { ok: true, dir: target, name, worldName: meta.name || name };
  } finally {
    await fsp.rm(tmp, { recursive: true, force: true }).catch(() => {});
  }
}

async function importBackup(gameDir, backupFile) {
  const abs = await resolveBackupFile(gameDir, backupFile);
  const folderName = path.basename(abs, path.extname(abs)).replace(/-\d{8}-\d{6}(-\d+)?$/, '') || '恢复的存档';
  return importZip(gameDir, abs, { folderName });
}

const AUTO_BACKUP_STATE_VERSION = 1;
const AUTO_BACKUP_KEEP = 3;

function autoBackupStatePath(gameDir) {
  return path.join(gameDir, 'backups', '.auto-backup.json');
}

/** 读取自动备份记录；文件缺失、损坏或结构异常时当作首次备份，不影响正常启动 */
async function readAutoBackupState(gameDir) {
  try {
    const raw = JSON.parse(await fsp.readFile(autoBackupStatePath(gameDir), 'utf8'));
    if (raw && raw.v === AUTO_BACKUP_STATE_VERSION && raw.scopes && typeof raw.scopes === 'object' && !Array.isArray(raw.scopes)) return raw;
  } catch {}
  return { v: AUTO_BACKUP_STATE_VERSION, scopes: {} };
}

async function writeAutoBackupState(gameDir, state) {
  const file = autoBackupStatePath(gameDir);
  const temp = `${file}.${process.pid}.${Date.now()}.tmp`;
  try {
    await fsp.mkdir(path.dirname(file), { recursive: true });
    await fsp.writeFile(temp, JSON.stringify(state), 'utf8');
    await fsp.rename(temp, file);
  } catch (e) {
    await fsp.unlink(temp).catch(() => {});
    throw e;
  }
}

/** 世界是否变化以「最近游玩时间 + 大小 + 目录修改时间」共同判断，任一变化都会触发下一次备份 */
function autoBackupSignature(save) {
  return [
    Math.round(Number(save.lastPlayed) || 0),
    Math.round(Number(save.size) || 0),
    Math.round(Number(save.mtime) || 0),
  ].join(':');
}

/**
 * 启动前自动备份存档：
 * - 版本隔离开启时只备份 versions/<版本>/saves 下的世界，关闭时只备份根 saves；
 * - 只备份自上次自动备份后有变化的世界，未变化直接跳过；
 * - 每个世界保留最近 keep 份由本功能生成的自动备份，更旧的自动备份自动删除，手动备份不受影响；
 * - 备份或记录写入失败会抛出带存档名称的中文错误，由启动流程中止并提示用户，避免无保护地进游戏。
 */
async function autoBackupBeforeLaunch({ gameDir, versionId = '', isolation = true, keep = AUTO_BACKUP_KEEP } = {}) {
  if (!gameDir) throw new Error('还没有设置游戏目录');
  if (isolation && !String(versionId || '').trim()) throw new Error('缺少版本信息，无法自动备份隔离存档');
  let backupsDir;
  try {
    backupsDir = await ensureBackupDir(gameDir);
  } catch (e) {
    throw new Error(`启动前自动备份存档失败：${(e && e.message) || e}`);
  }
  const state = await readAutoBackupState(gameDir);
  const scopeKey = isolation ? `version:${versionId}` : 'global';
  const scope =
    state.scopes[scopeKey] && typeof state.scopes[scopeKey] === 'object' && !Array.isArray(state.scopes[scopeKey])
      ? state.scopes[scopeKey]
      : (state.scopes[scopeKey] = {});
  const allSaves = await listSaves(gameDir);
  let targets;
  if (isolation) {
    // 版本目录或其 saves 可能是软链接（别名版本、共享存档目录）：listSaves 会把同一个真实世界
    // 归属到先扫描到的真实版本上，不能只按 versionId 名称匹配，否则当前版本的真实世界会被漏备份。
    // 统一按当前版本目录解析后的真实 saves 根目录判断世界归属。
    let versionRoot = null;
    try {
      versionRoot = await realpathOrNull(versionDir(gameDir, String(versionId)));
    } catch (e) {
      throw new Error(`启动前自动备份存档失败：${(e && e.message) || e}`);
    }
    const versionSavesReal = versionRoot ? await realpathOrNull(path.join(versionRoot, 'saves')) : null;
    targets = [];
    if (versionSavesReal) {
      for (const s of allSaves) {
        // 不能限定 s.scope === 'version'：版本的 saves 可能是软链接指向全局 saves（或先扫描到的
        // 共享根），listSaves 会把世界归属为先扫描到的根（scope 可能为 global），只看真实路径才不漏备份。
        const worldReal = await realpathOrNull(s.dir);
        if (worldReal && inside(versionSavesReal, worldReal)) targets.push(s);
      }
    }
  } else {
    targets = allSaves.filter((s) => s.scope === 'global');
  }
  const keepN = Math.max(1, Math.min(20, Math.round(Number(keep) || AUTO_BACKUP_KEEP)));
  const backedUp = [];
  const removed = [];
  let skipped = 0;

  for (const s of targets) {
    const folder = String(s.folder || path.basename(s.dir));
    const sig = autoBackupSignature(s);
    const prev = scope[folder] && typeof scope[folder] === 'object' ? scope[folder] : null;
    const existingBackups = prev && Array.isArray(prev.backups)
      ? prev.backups.filter((n) => {
          if (typeof n !== 'string' || !n || path.basename(n) !== n || !/\.zip$/i.test(n)) return false;
          return fs.existsSync(path.join(backupsDir, n));
        })
      : [];
    if (prev && prev.sig === sig && existingBackups.length) {
      skipped++;
      continue;
    }
    let result;
    try {
      result = await backupSave(gameDir, s.dir);
    } catch (e) {
      throw new Error(`启动前自动备份存档「${s.name || folder}」失败：${(e && e.message) || e}`);
    }
    backedUp.push({ folder, name: result.name, file: result.file, size: result.size });
    const keepNames = [result.name, ...existingBackups.filter((n) => n !== result.name)].slice(0, keepN);
    const dropNames = [result.name, ...existingBackups.filter((n) => n !== result.name)].slice(keepN);
    scope[folder] = { sig, lastBackup: Date.now(), backups: keepNames };
    try {
      await writeAutoBackupState(gameDir, state);
    } catch (e) {
      throw new Error(`自动备份「${s.name || folder}」已生成，但写入备份记录失败：${(e && e.message) || e}`);
    }
    for (const name of dropNames) {
      const abs = path.resolve(backupsDir, name);
      if (path.dirname(abs) !== path.resolve(backupsDir)) continue;
      try {
        await fsp.unlink(abs);
        removed.push(name);
      } catch {}
    }
  }
  return { ok: true, scope: scopeKey, saveCount: targets.length, backedUp, skipped, removed };
}

module.exports = {
  listSaves,
  listBackups,
  backupSave,
  autoBackupBeforeLaunch,
  importBackup,
  importZip,
  resolveSaveDir,
  resolveBackupFile,
  listBackupDir,
  ensureBackupDir,
  saveRoots,
  validateZipEntries,
  GAME_TYPES,
};
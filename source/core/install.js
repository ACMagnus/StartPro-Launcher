'use strict';
/**
 * 原版版本安装：客户端 jar + 依赖库 + 资源文件(assets) + 版本 JSON
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const fsp = fs.promises;
const { fetchJson, downloadFile, pool, applyMirror } = require('./net');
const { versionDir, mergeVersionJson, sanitizeVersionName } = require('./version');

// 资源文件都是几百 KB 级别的小文件，并发越高越能掩盖网络往返延迟；可用环境变量覆盖便于压测
const ASSET_CONCURRENCY = Number(process.env.SPL_ASSET_CONCURRENCY) || 96;
const LIB_CONCURRENCY = Number(process.env.SPL_LIB_CONCURRENCY) || 32;
const IN_PROGRESS_MARKER = '.spl-installing.json';

function osName() {
  if (process.platform === 'win32') return 'windows';
  if (process.platform === 'darwin') return 'osx';
  return 'linux';
}

function archName() {
  // 与 Mojang / Forge 规则中的 os.arch 命名保持一致，避免 ARM 设备被错误当成 x86
  if (process.arch === 'x64') return 'x86_64';
  if (process.arch === 'ia32') return 'x86';
  if (process.arch === 'arm64') return 'arm64';
  if (process.arch === 'arm') return 'arm32';
  return process.arch || 'x86';
}

/** 判断规则的 os.arch 是否匹配当前进程（兼容常见别名，但不再把 x86 规则套用到 x64） */
function archMatches(required) {
  const have = String(archName()).toLowerCase();
  const want = String(required || '').toLowerCase();
  const groups = {
    x86_64: ['x86_64', 'amd64', 'x64'],
    x86: ['x86', 'i386', 'i686'],
    arm64: ['arm64', 'aarch64'],
    arm32: ['arm', 'arm32'],
  };
  const aliases = groups[have] || [have];
  return aliases.includes(want);
}

/** 解析库的 rules，判断当前平台是否需要该库 */
function rulesAllow(lib, features = {}) {
  if (!lib.rules) return true;
  let allowed = false;
  for (const rule of lib.rules) {
    let match = true;
    if (rule.os) {
      if (rule.os.name && rule.os.name !== osName()) match = false;
      if (rule.os.arch && !archMatches(rule.os.arch)) match = false;
      if (rule.os.version) {
        try {
          if (!new RegExp(rule.os.version).test(require('os').release())) match = false;
        } catch {}
      }
    }
    if (rule.features) {
      for (const [k, v] of Object.entries(rule.features)) {
        if (Boolean(features[k]) !== Boolean(v)) match = false;
      }
    }
    if (match) allowed = rule.action === 'allow';
  }
  return allowed;
}

/** 版本 JSON 里某个库需要下载的实际文件 */

function uniqLibraries(list) {
  const seen = new Set();
  return (list || []).filter((l) => {
    const k = JSON.stringify(l);
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

function libraryArtifact(lib) {
  if (!rulesAllow(lib)) return null;
  if (lib.downloads && lib.downloads.artifact) return lib.downloads.artifact;
  // 老版本写法：只有 name + url
  if (lib.name && lib.url) {
    const parts = lib.name.split(':');
    const [group, artifact, version] = parts;
    const file = `${artifact}-${version}${parts[3] ? '-' + parts[3] : ''}.jar`;
    const rel = `${group.replace(/\./g, '/')}/${artifact}/${version}/${file}`;
    return { path: rel, url: lib.url.replace(/\/$/, '') + '/' + rel, size: 0 };
  }
  return null;
}

/** 老版本 natives 分类器 jar：按当前系统与架构选中 classifiers 中的实际文件 */
function nativeArtifact(lib) {
  if (!rulesAllow(lib) || !lib.natives || !lib.downloads || !lib.downloads.classifiers) return null;
  const key = lib.natives[osName()];
  if (!key) return null;
  const clsKey = String(key).replace('${arch}', process.arch === 'ia32' ? '32' : '64');
  const cls = lib.downloads.classifiers[clsKey];
  return cls && cls.url && cls.path ? cls : null;
}

/**
 * @param {string} versionId
 * @param {object} ctx { gameDir, mirror, onProgress }
 */
async function installVersion(versionId, ctx) {
  const gameDir = ctx.gameDir;
  const targetId = sanitizeVersionName(ctx.targetName, versionId) || versionId;
  const mirror = ctx.mirror || 'official';
  const report = ctx.onProgress || (() => {});

  report({ phase: 'meta', title: '获取版本信息', detail: versionId, current: 0, total: 1 });

  let manifest = ctx.manifest;
  if (!manifest) {
    const hosts = require('./config').MIRROR_HOSTS;
    const host = hosts[mirror] || hosts.official;
    manifest = await fetchJson(host.versionManifest, { timeout: 30000, fallbackUrls: mirror === 'bmclapi' ? [hosts.official.versionManifest] : [] });
  }
  if (!manifest || !Array.isArray(manifest.versions)) throw new Error('版本清单格式异常');
  const meta = manifest.versions.find((v) => v.id === versionId);
  if (!meta) throw new Error(`未找到版本 ${versionId}`);

  const versionJson = await fetchJson(applyMirror(meta.url, mirror), { timeout: 30000, fallbackUrls: mirror === 'bmclapi' ? [meta.url] : [] });
  const vdir = versionDir(gameDir, targetId);
  const versionJsonPath = path.join(vdir, `${targetId}.json`);
  const existedBefore = fs.existsSync(vdir);
  let completeBefore = false;
  if (existedBefore) {
    completeBefore = fs.existsSync(versionJsonPath);
    if (targetId !== versionId) {
      if (completeBefore) throw new Error(`版本「${targetId}」已存在，请换一个名称`);
      // 上次安装被强杀/断电时只可能留下安装中标记；没有标记的同名目录不是本启动器创建的，
      // 不自动覆盖，给出与界面一致的明确提示。
      if (!fs.existsSync(path.join(vdir, IN_PROGRESS_MARKER))) {
        throw new Error(`版本目录「${targetId}」已存在但不是完整版本，请先删除该文件夹或换一个名称`);
      }
    }
  }
  let createdDir = false;
  try {
    if (!existedBefore) {
      await fsp.mkdir(vdir, { recursive: true });
      createdDir = true;
    }
    await fsp.writeFile(
      path.join(vdir, IN_PROGRESS_MARKER),
      JSON.stringify({ v: 1, versionId, targetId, startedAt: new Date().toISOString() }),
      'utf8'
    );

    // 1) 客户端 jar：与依赖库并行下载，避免 20–30 MB 的 jar 串行拖住整体进度
    report({ phase: 'client', title: '下载客户端', detail: `${targetId}.jar`, current: 0, total: 1 });
    const client = versionJson.downloads && versionJson.downloads.client;
    let clientErr = null;
    const clientTask = client
      ? downloadFile(applyMirror(client.url, mirror), path.join(vdir, `${targetId}.jar`), {
          sha1: client.sha1,
          size: client.size,
          fallbackUrls: mirror === 'bmclapi' ? [client.url] : [],
        }).catch((e) => {
          clientErr = e;
        })
      : Promise.resolve();

    // 2) 依赖库 + 资源文件 + 客户端 jar 全部并行：
    //    资源索引很小，先拉索引，再把资源下载与依赖库下载同时跑，
    //    整体耗时从“三段相加”变成“取最长一段”，大版本安装快 30%–50%。
    const libs = uniqLibraries((versionJson.libraries || []).filter((l) => rulesAllow(l)));
    const nativesDir = path.join(vdir, 'natives');
    await fsp.mkdir(nativesDir, { recursive: true });

    const assetIndex = versionJson.assetIndex;
    const wantAssets = !!(assetIndex && assetIndex.url && !ctx.skipAssets);
    const assetIndexFile = wantAssets ? path.join(gameDir, 'assets', 'indexes', `${assetIndex.id}.json`) : '';
    const assetBase = mirror === 'bmclapi' ? 'https://bmclapi2.bangbang93.com/assets' : 'https://resources.download.minecraft.net';
    const altBase = mirror === 'bmclapi' ? 'https://resources.download.minecraft.net' : 'https://bmclapi2.bangbang93.com/assets';

    let libDone = 0;
    let assetDone = 0;
    let assetTotal = 0;
    let assetsStarted = false;
    let lastReportAt = 0;
    const reportDownload = (force = false) => {
      const now = Date.now();
      if (!force && now - lastReportAt < 150) return;
      lastReportAt = now;
      if (assetsStarted && assetTotal > 0) {
        const total = libs.length + assetTotal;
        const current = libDone + assetDone;
        const libsLeft = libDone < libs.length;
        report({
          phase: 'assets',
          title: libsLeft ? '下载依赖库与资源' : '下载资源文件',
          detail: libsLeft ? `${libDone}/${libs.length} 依赖库 · ${assetDone}/${assetTotal} 资源` : `${assetDone}/${assetTotal}`,
          current,
          total,
        });
      } else if (!assetsStarted && libs.length) {
        report({ phase: 'libraries', title: '下载依赖库', detail: `${libDone}/${libs.length}`, current: libDone, total: libs.length });
      }
    };

    report({ phase: 'libraries', title: '下载依赖库', detail: `0/${libs.length}`, current: 0, total: libs.length });
    let assetErrors = [];
    let assetIndexJson = null;

    const libPromise = pool(
      libs,
      LIB_CONCURRENCY,
      async (lib) => {
        const art = libraryArtifact(lib);
        if (art && art.url) {
          const dest = path.join(gameDir, 'libraries', art.path);
          await downloadFile(applyMirror(art.url, mirror), dest, { sha1: art.sha1 || null, size: art.size || 0, fallbackUrls: mirror === 'bmclapi' ? [art.url] : [] });
        }
        // 老版本 natives（分类器 jar 解压）
        const nativeArt = nativeArtifact(lib);
        if (nativeArt) {
          const dest = path.join(gameDir, 'libraries', nativeArt.path);
          await downloadFile(applyMirror(nativeArt.url, mirror), dest, {
            sha1: nativeArt.sha1,
            size: nativeArt.size,
            fallbackUrls: mirror === 'bmclapi' ? [nativeArt.url] : [],
          });
        }
      },
      (done) => {
        libDone = done;
        reportDownload();
      }
    );

    const assetPromise = (async () => {
      if (!wantAssets) return;
      await downloadFile(applyMirror(assetIndex.url, mirror), assetIndexFile, {
        sha1: assetIndex.sha1,
        size: assetIndex.size,
        fallbackUrls: mirror === 'bmclapi' ? [assetIndex.url] : [],
      });
      assetIndexJson = JSON.parse(await fsp.readFile(assetIndexFile, 'utf8'));
      const objects = Object.values(assetIndexJson.objects || {});
      assetTotal = objects.length;
      assetsStarted = true;
      reportDownload(true);
      await pool(
        objects,
        ASSET_CONCURRENCY,
        async (obj) => {
          const hash = obj.hash;
          const sub = hash.slice(0, 2);
          const dest = path.join(gameDir, 'assets', 'objects', sub, hash);
          try {
            await downloadFile(`${assetBase}/${sub}/${hash}`, dest, {
              sha1: hash,
              size: obj.size,
              retries: 2,
              fallbackUrls: [`${altBase}/${sub}/${hash}`],
            });
          } catch (e) {
            // 主源与备用源都失败时记录，不阻断整体安装
            assetErrors.push(hash);
          }
        },
        (done, total) => {
          assetDone = done;
          if (done % 10 === 0 || done === total) reportDownload(true);
        }
      );
    })();

    const settled = await Promise.allSettled([libPromise, assetPromise, clientTask]);
    if (settled[0].status === 'rejected') throw settled[0].reason;
    if (settled[1].status === 'rejected') throw settled[1].reason;
    if (clientErr) throw clientErr;
    // 依赖库全部就绪后统一解压 natives 并写入标记：全部成功才替换旧文件，
    // 同时让首次启动直接复用标记，不再重复解压；准备失败不阻断安装（启动前还会再检查）。
    try {
      prepareNativesFromLibraries(libs, vdir, gameDir);
    } catch {}
    report({ phase: 'client', title: '下载客户端', detail: `${targetId}.jar`, current: 1, total: 1 });

    // 3) 资源索引的收尾：旧版本需要 virtual / resources 目录，否则 1.6~1.7 会丢失材质与音效
    if (wantAssets && assetIndexJson) {
      const indexJson = assetIndexJson;
      const assetIndex = versionJson.assetIndex;
      if (indexJson.virtual) {
        const virtualDir = path.join(gameDir, 'assets', 'virtual', assetIndex.id);
        const entries = Object.entries(indexJson.objects || {});
        report({ phase: 'virtual', title: '建立旧版资源目录', detail: `virtual/${assetIndex.id}`, current: 0, total: entries.length });
        await pool(
          entries,
          24,
          async ([name, obj]) => {
            const sub = obj.hash.slice(0, 2);
            const src = path.join(gameDir, 'assets', 'objects', sub, obj.hash);
            const dst = path.join(virtualDir, name);
            if (!fs.existsSync(src)) return;
            await fsp.mkdir(path.dirname(dst), { recursive: true });
            if (fs.existsSync(dst)) return;
            try {
              await fsp.link(src, dst); // 同一磁盘用硬链接，省空间
            } catch {
              await fsp.copyFile(src, dst);
            }
          },
          (done, total) => {
            if (done % 200 === 0 || done === total)
              report({ phase: 'virtual', title: '建立旧版资源目录', detail: `${done}/${total}`, current: done, total });
          }
        );
      }
      if (indexJson.map_to_resources) {
        const resDir = path.join(gameDir, 'resources');
        const entries = Object.entries(indexJson.objects || {});
        report({ phase: 'virtual', title: '建立 resources 目录', detail: `resources`, current: 0, total: entries.length });
        await pool(entries, 24, async ([name, obj]) => {
          const sub = obj.hash.slice(0, 2);
          const src = path.join(gameDir, 'assets', 'objects', sub, obj.hash);
          const dst = path.join(resDir, name);
          if (!fs.existsSync(src)) return;
          await fsp.mkdir(path.dirname(dst), { recursive: true });
          if (fs.existsSync(dst)) return;
          try {
            await fsp.link(src, dst);
          } catch {
            await fsp.copyFile(src, dst);
          }
        });
      }

      if (assetErrors.length) {
        const totalObjects = Object.keys(indexJson.objects || {}).length;
        report({
          phase: 'assets',
          title: '资源文件部分失败',
          detail: `${assetErrors.length}/${totalObjects} 个文件未下载成功（缺少音效不影响启动）`,
          current: totalObjects,
          total: totalObjects,
        });
      }
    }

    // 4) 写版本 JSON
    report({ phase: 'finish', title: '写入版本信息', detail: targetId, current: 0, total: 1 });
    const written = targetId === versionId ? versionJson : { ...versionJson, id: targetId };
    await fsp.writeFile(path.join(vdir, `${targetId}.json`), JSON.stringify(written, null, 4), 'utf8');

    // 记录安装清单，避免重复校验
    await fsp.writeFile(
      path.join(vdir, '.pcl2_install.json'),
      // 自定义名称安装的原版没有 inheritsFrom，必须记录真实 Minecraft 版本，
      // 否则版本列表/加载器安装与 Mod 搜索会把自定义名称当成游戏版本。
      JSON.stringify({ installedAt: new Date().toISOString(), source: 'mojang', mirror, gameVersion: versionId }, null, 2)
    );
    await fsp.unlink(path.join(vdir, IN_PROGRESS_MARKER)).catch(() => {});

    report({ phase: 'finish', title: '安装完成', detail: targetId, current: 1, total: 1 });
    return {
      id: targetId,
      dir: vdir,
      assetFailures: assetErrors.length,
      assetTotal: assetIndexJson ? Object.keys(assetIndexJson.objects || {}).length : 0,
    };
  } catch (err) {
    // 失败时清掉本轮新建的版本目录，避免留下同名空壳导致再次安装被误报“版本已存在”；
    // 已存在的原版目录保留原文件，已有完整版本时清除本次中断标记。
    if (createdDir) {
      await fsp.rm(vdir, { recursive: true, force: true }).catch(() => {});
    } else if (completeBefore) {
      await fsp.unlink(path.join(vdir, IN_PROGRESS_MARKER)).catch(() => {});
    }
    throw err;
  }
}

/** 解压 natives jar 中的本地库文件 */
function extractNatives(jarPath, destDir) {
  try {
    const AdmZip = tryRequire('adm-zip');
    if (AdmZip) {
      const zip = new AdmZip(jarPath);
      for (const entry of zip.getEntries()) {
        const name = entry.entryName;
        if (entry.isDirectory) continue;
        if (name.startsWith('META-INF')) continue;
        if (!/\.(dll|so|dylib|jnilib)$/i.test(name)) continue;
        const out = path.join(destDir, path.basename(name));
        fs.writeFileSync(out, entry.getData());
      }
      return;
    }
    // 无依赖时退回系统 unzip
    const { execFileSync } = require('child_process');
    execFileSync('unzip', ['-o', '-j', jarPath, '*.dll', '*.so', '*.dylib', '*.jnilib', '-d', destDir], {
      stdio: 'ignore',
    });
  } catch {
    /* natives 解压失败不致命，运行时会有明确报错 */
  }
}

function tryRequire(name) {
  try {
    return require(name);
  } catch {
    return null;
  }
}

const NATIVES_MARKER = '.spl-natives.json';
const NATIVE_FILE_RE = /\.(dll|so|dylib|jnilib)$/i;

/**
 * 收集当前系统/架构需要的 natives 分类器 jar（去重，只保留实际存在的非空文件）
 */
function collectNativeJars(libraries, gameDir) {
  const jars = [];
  const seen = new Set();
  for (const lib of libraries || []) {
    if (!rulesAllow(lib)) continue;
    const art = nativeArtifact(lib);
    if (!art || !art.path) continue;
    const abs = path.join(gameDir, 'libraries', art.path);
    if (seen.has(abs)) continue;
    seen.add(abs);
    let st;
    try { st = fs.statSync(abs); } catch { continue; }
    if (!st.isFile() || st.size <= 0) continue;
    jars.push({ abs, rel: art.path, size: st.size, mtime: Math.round(st.mtimeMs) });
  }
  return jars;
}

function nativesSignature(jars) {
  return crypto
    .createHash('sha1')
    .update(jars.map((j) => `${j.rel}:${j.size}:${j.mtime}`).join('|'))
    .digest('hex');
}

/**
 * 安装 / 修复 / 启动前共用的 natives 准备逻辑：
 * - 解压到版本目录下的临时目录，全部成功后再替换旧本地库，失败不破坏已有可用文件；
 * - 成功后在 natives 目录写入 .spl-natives.json（来源 jar 签名 + 文件清单），
 *   后续启动、修复、重复安装只要签名与文件完整就能直接复用，不再重复解压；
 * - 返回 restored 表示本次实际补回（原先缺失或大小不符）的本地库文件数。
 */
function prepareNativesFromLibraries(libraries, vdir, gameDir) {
  const natives = path.join(vdir, 'natives');
  fs.mkdirSync(natives, { recursive: true });
  const jars = collectNativeJars(libraries, gameDir);
  if (!jars.length) {
    return { ok: true, prepared: false, extracted: false, cached: false, files: 0, restored: 0, jars: 0 };
  }
  const sig = nativesSignature(jars);
  const markerFile = path.join(natives, NATIVES_MARKER);
  try {
    const marker = JSON.parse(fs.readFileSync(markerFile, 'utf8'));
    if (marker && marker.v === 1 && marker.sig === sig && Array.isArray(marker.files) && marker.files.length) {
      const allThere = marker.files.every((f) => {
        const name = typeof f === 'string' ? f : f && f.name;
        if (!name || /[\\/]/.test(name)) return false;
        try {
          const st = fs.statSync(path.join(natives, name));
          return st.isFile() && st.size > 0 && (!f || typeof f === 'string' || !f.size || st.size === f.size);
        } catch {
          return false;
        }
      });
      if (allThere) {
        return { ok: true, prepared: true, extracted: false, cached: true, files: marker.files.length, restored: 0, jars: jars.length };
      }
    }
  } catch {}
  const tmp = fs.mkdtempSync(path.join(vdir, '.natives-'));
  try {
    for (const jar of jars) extractNatives(jar.abs, tmp);
    const files = fs
      .readdirSync(tmp, { withFileTypes: true })
      .filter((e) => e.isFile() && NATIVE_FILE_RE.test(e.name))
      .map((e) => ({ name: e.name, size: fs.statSync(path.join(tmp, e.name)).size }))
      .filter((f) => f.size > 0);
    if (!files.length) {
      return { ok: false, prepared: false, extracted: false, cached: false, files: 0, restored: 0, jars: jars.length, error: '未能从 natives 压缩包解压出本地库' };
    }
    let restored = 0;
    for (const f of files) {
      try {
        const st = fs.statSync(path.join(natives, f.name));
        if (!st.isFile() || st.size !== f.size) restored++;
      } catch {
        restored++;
      }
    }
    // 只有新目录解压成功后才清理旧本地库，避免解压失败反而破坏原本可用的 natives
    for (const name of fs.readdirSync(natives)) {
      if (!NATIVE_FILE_RE.test(name)) continue;
      try { fs.unlinkSync(path.join(natives, name)); } catch {}
    }
    for (const f of files) fs.copyFileSync(path.join(tmp, f.name), path.join(natives, f.name));
    const markerTmp = `${markerFile}.${process.pid}.tmp`;
    fs.writeFileSync(
      markerTmp,
      JSON.stringify({
        v: 1,
        sig,
        jars: jars.map((j) => ({ path: j.rel, size: j.size, mtime: j.mtime })),
        files,
      }, null, 2),
      'utf8'
    );
    fs.renameSync(markerTmp, markerFile);
    return { ok: true, prepared: true, extracted: true, cached: false, files: files.length, restored, jars: jars.length };
  } finally {
    fs.rmSync(tmp, { recursive: true, force: true });
  }
}

/** 按版本（含 inheritsFrom 合并后的依赖库）准备 natives，供启动前自动修复直接调用 */
function prepareNatives(versionId, gameDir) {
  const version = mergeVersionJson(versionId, gameDir);
  return prepareNativesFromLibraries(version.libraries || [], versionDir(gameDir, versionId), gameDir);
}

/** 下载加载器 profile 里的依赖库（Fabric / Quilt 等），缺失时自动回退官方 Maven */
async function ensureLibraries(libraries, { gameDir, mirror = 'official', onProgress = () => {} } = {}) {
  const libs = uniqLibraries((libraries || []).filter((l) => rulesAllow(l)));
  let done = 0;
  const report = () => onProgress(done, libs.length);
  report();
  await pool(
    libs,
    LIB_CONCURRENCY,
    async (lib) => {
      const art = libraryArtifact(lib);
      if (!art || !art.url) return;
      const dest = path.join(gameDir, 'libraries', art.path);
      await downloadFile(applyMirror(art.url, mirror), dest, {
        sha1: art.sha1 || null,
        size: art.size || 0,
        fallbackUrls: mirror === 'bmclapi' ? [art.url] : [],
      });
    },
    (d) => {
      done = d;
      report();
    }
  );
  return libs.length;
}

module.exports = { installVersion, rulesAllow, libraryArtifact, nativeArtifact, osName, archName, archMatches, extractNatives, ensureLibraries, uniqLibraries, prepareNativesFromLibraries, prepareNatives, collectNativeJars, NATIVES_MARKER };

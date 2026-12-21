'use strict';
/**
 * 原版版本安装：客户端 jar + 依赖库 + 资源文件(assets) + 版本 JSON
 */
const fs = require('fs');
const path = require('path');
const fsp = fs.promises;
const { fetchJson, downloadFile, pool, applyMirror } = require('./net');
const { versionsDir, versionDir, sanitizeVersionName } = require('./version');

// 资源文件都是几百 KB 级别的小文件，并发越高越能掩盖网络往返延迟；可用环境变量覆盖便于压测
const ASSET_CONCURRENCY = Number(process.env.SPL_ASSET_CONCURRENCY) || 96;
const LIB_CONCURRENCY = Number(process.env.SPL_LIB_CONCURRENCY) || 32;

function osName() {
  if (process.platform === 'win32') return 'windows';
  if (process.platform === 'darwin') return 'osx';
  return 'linux';
}

function archName() {
  return process.arch === 'x64' ? 'x86_64' : 'x86';
}

/** 解析库的 rules，判断当前平台是否需要该库 */
function rulesAllow(lib, features = {}) {
  if (!lib.rules) return true;
  let allowed = false;
  for (const rule of lib.rules) {
    let match = true;
    if (rule.os) {
      if (rule.os.name && rule.os.name !== osName()) match = false;
      if (rule.os.arch && rule.os.arch !== archName() && rule.os.arch !== 'x86') match = false;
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
  if (targetId !== versionId && fs.existsSync(vdir)) throw new Error(`版本「${targetId}」已存在，请换一个名称`);
  await fsp.mkdir(vdir, { recursive: true });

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
        extractNatives(dest, nativesDir);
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
    JSON.stringify({ installedAt: new Date().toISOString(), source: 'mojang', mirror }, null, 2)
  );

  report({ phase: 'finish', title: '安装完成', detail: targetId, current: 1, total: 1 });
  return {
    id: targetId,
    dir: vdir,
    assetFailures: assetErrors.length,
    assetTotal: assetIndexJson ? Object.keys(assetIndexJson.objects || {}).length : 0,
  };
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
    execFileSync('unzip', ['-o', '-j', jarPath, '*.dll', '*.so', '*.dylib', '-d', destDir], {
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

module.exports = { installVersion, rulesAllow, libraryArtifact, nativeArtifact, osName, archName, extractNatives, ensureLibraries, uniqLibraries };

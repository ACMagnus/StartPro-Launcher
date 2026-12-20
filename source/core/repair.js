'use strict';
/**
 * 版本修复 / 文件补全（PCL 的「检查并补全缺失文件」）：
 * 只检查真实缺失或大小不符的文件，缺什么补什么，不重复下载已完整的文件。
 * 覆盖：客户端 jar（沿 inheritsFrom 回溯）、依赖库（含老版本 natives）、资源索引与资源对象、旧版 virtual/resources 目录。
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const { fetchJson, downloadFile, pool, applyMirror } = require('./net');
const { versionDir, mergeVersionJson, readVersionJson, baseVersionId } = require('./version');
const { rulesAllow, libraryArtifact, osName, extractNatives, uniqLibraries } = require('./install');

const ASSET_CONCURRENCY = Number(process.env.SPL_ASSET_CONCURRENCY) || 96;

async function exists(p) {
  try { await fsp.access(p); return true; } catch { return false; }
}

async function sizeOf(p) {
  try { return (await fsp.stat(p)).size; } catch { return -1; }
}

function clientJarTarget(versionId, gameDir) {
  const chain = [];
  let cur = versionId;
  for (let depth = 0; depth < 8 && cur; depth++) {
    const dir = versionDir(gameDir, cur);
    let json;
    try { json = readVersionJson(cur, gameDir); } catch { break; }
    chain.push({ id: cur, dir, json });
    if (!json.inheritsFrom) break;
    cur = json.inheritsFrom;
  }
  // 沿继承链寻找客户端 jar 的官方清单（Fabric/Forge 子版本通常没有 downloads.client，需回溯到原版底座）
  let expected = null;
  for (let i = chain.length - 1; i >= 0; i--) {
    const c = chain[i].json.downloads && chain[i].json.downloads.client;
    if (c && (c.url || c.sha1 || c.size)) {
      expected = { item: chain[i], client: c };
      break;
    }
  }
  const existing = [];
  for (const item of chain) {
    const jar = path.join(item.dir, `${item.id}.jar`);
    try {
      const st = fs.statSync(jar);
      if (st.isFile()) existing.push({ jar, size: st.size });
    } catch {}
  }
  if (expected) {
    const wantSize = Number(expected.client.size) || 0;
    // 只有非空且大小与官方清单一致的 jar 才算完整；0 字节或截断的 jar 必须重新补全
    const good = existing.find((e) => e.size > 0 && (!wantSize || e.size === wantSize));
    if (good) return { ok: true, path: good.jar };
    return {
      ok: false,
      path: path.join(expected.item.dir, `${expected.item.id}.jar`),
      client: expected.client,
    };
  }
  // 没有官方清单（自建/整合包版本）：只要求存在非空 jar
  const good = existing.find((e) => e.size > 0);
  if (good) return { ok: true, path: good.jar };
  return { ok: false, path: existing.length ? existing[0].jar : '', client: null };
}

/**
 * @param {string} versionId
 * @param {object} opts { gameDir, mirror, onProgress }
 */
async function repairVersion(versionId, opts = {}) {
  const gameDir = opts.gameDir;
  const mirror = opts.mirror || 'bmclapi';
  const report = opts.onProgress || (() => {});
  if (!gameDir) throw new Error('还没有设置游戏目录');

  report({ phase: 'meta', title: '检查版本文件', detail: versionId, current: 0, total: 1 });
  const merged = mergeVersionJson(versionId, gameDir);
  const vdir = versionDir(gameDir, versionId);
  const fixed = { client: 0, libraries: 0, assets: 0, virtual: 0 };
  const checked = { libraries: 0, assets: 0 };
  const errors = [];

  // 1) 客户端 jar
  const jar = clientJarTarget(versionId, gameDir);
  if (!jar.ok && jar.client && jar.path) {
    report({ phase: 'client', title: '补全客户端 jar', detail: path.basename(jar.path), current: 0, total: 1 });
    await fsp.mkdir(path.dirname(jar.path), { recursive: true });
    await downloadFile(applyMirror(jar.client.url, mirror), jar.path, {
      sha1: jar.client.sha1 || null,
      size: jar.client.size || 0,
      fallbackUrls: mirror === 'bmclapi' ? [jar.client.url] : [],
    });
    fixed.client = 1;
  }

  // 2) 依赖库 + natives（与安装流程一致先去重，避免官方 JSON 重复条目被统计两次或并发补两次）
  const libs = uniqLibraries((merged.libraries || []).filter((l) => rulesAllow(l)));
  const missingLibs = [];
  const missingTargets = new Set();
  const queueMissing = (item) => {
    const key = path.resolve(item.dest);
    if (missingTargets.has(key)) return;
    missingTargets.add(key);
    missingLibs.push(item);
  };
  checked.libraries = libs.length;
  for (const lib of libs) {
    const art = libraryArtifact(lib);
    if (art && art.url && art.path) {
      const dest = path.join(gameDir, 'libraries', art.path);
      const st = await sizeOf(dest);
      if (st < 0 || (art.size && st !== art.size)) queueMissing({ lib, art, dest });
    }
    if (lib.natives) {
      const key = lib.natives[osName()];
      const cls = key && lib.downloads && lib.downloads.classifiers
        ? lib.downloads.classifiers[key.replace('${arch}', process.arch === 'ia32' ? '32' : '64')]
        : null;
      if (cls && cls.url && cls.path) {
        const dest = path.join(gameDir, 'libraries', cls.path);
        const st = await sizeOf(dest);
        if (st < 0 || (cls.size && st !== cls.size)) {
          queueMissing({ lib, art: cls, dest, native: true });
        }
      }
    }
  }
  if (missingLibs.length) {
    const nativesDir = path.join(vdir, 'natives');
    await fsp.mkdir(nativesDir, { recursive: true });
    report({ phase: 'libraries', title: '补全依赖库', detail: `0/${missingLibs.length}`, current: 0, total: missingLibs.length });
    await pool(
      missingLibs,
      32,
      async (item) => {
        try {
          await downloadFile(applyMirror(item.art.url, mirror), item.dest, {
            sha1: item.art.sha1 || null,
            size: item.art.size || 0,
            fallbackUrls: mirror === 'bmclapi' ? [item.art.url] : [],
          });
          if (item.native) extractNatives(item.dest, nativesDir);
          fixed.libraries++;
        } catch (e) {
          errors.push(`${item.art.path || 'library'}: ${String(e.message || e)}`);
        }
      },
      (done, total) => {
        report({ phase: 'libraries', title: '补全依赖库', detail: `${done}/${total}`, current: done, total });
      }
    );
  }

  // 3) 资源索引与资源对象
  const assetIndex = merged.assetIndex;
  if (assetIndex && assetIndex.id) {
    const idxFile = path.join(gameDir, 'assets', 'indexes', `${assetIndex.id}.json`);
    let idxJson = null;
    if (await exists(idxFile)) {
      try { idxJson = JSON.parse(await fsp.readFile(idxFile, 'utf8')); } catch { idxJson = null; }
    }
    if (!idxJson && assetIndex.url) {
      report({ phase: 'assets', title: '补全资源索引', detail: `${assetIndex.id}.json`, current: 0, total: 1 });
      await downloadFile(applyMirror(assetIndex.url, mirror), idxFile, {
        sha1: assetIndex.sha1 || null,
        size: assetIndex.size || 0,
        fallbackUrls: mirror === 'bmclapi' ? [assetIndex.url] : [],
      });
      idxJson = JSON.parse(await fsp.readFile(idxFile, 'utf8'));
    }
    if (idxJson) {
      const entries = Object.entries(idxJson.objects || {});
      checked.assets = entries.length;
      const missingAssets = [];
      for (const [name, obj] of entries) {
        if (!obj || !obj.hash) continue;
        const dest = path.join(gameDir, 'assets', 'objects', obj.hash.slice(0, 2), obj.hash);
        const st = await sizeOf(dest);
        if (st < 0 || (obj.size && st !== obj.size)) missingAssets.push({ name, obj, dest });
      }
      if (missingAssets.length) {
        const assetBase = mirror === 'bmclapi' ? 'https://bmclapi2.bangbang93.com/assets' : 'https://resources.download.minecraft.net';
        const altBase = mirror === 'bmclapi' ? 'https://resources.download.minecraft.net' : 'https://bmclapi2.bangbang93.com/assets';
        let done = 0;
        let last = 0;
        report({ phase: 'assets', title: '补全资源文件', detail: `0/${missingAssets.length}`, current: 0, total: missingAssets.length });
        await pool(
          missingAssets,
          ASSET_CONCURRENCY,
          async (item) => {
            const hash = item.obj.hash;
            const sub = hash.slice(0, 2);
            try {
              await downloadFile(`${assetBase}/${sub}/${hash}`, item.dest, {
                sha1: hash,
                size: item.obj.size || 0,
                retries: 2,
                fallbackUrls: [`${altBase}/${sub}/${hash}`],
              });
              fixed.assets++;
            } catch (e) {
              errors.push(`asset ${item.name}: ${String(e.message || e)}`);
            }
          },
          (d) => {
            done = d;
            const now = Date.now();
            if (now - last > 120 || d === missingAssets.length) {
              last = now;
              report({ phase: 'assets', title: '补全资源文件', detail: `${done}/${missingAssets.length}`, current: done, total: missingAssets.length });
            }
          }
        );
      }
      // 旧版本 virtual / resources 目录（1.6~1.7 需要，不补会丢材质与音效）
      if (idxJson.virtual) await ensureMappedAssets(gameDir, idxJson, 'virtual', assetIndex.id, fixed, report);
      if (idxJson.map_to_resources) await ensureMappedAssets(gameDir, idxJson, 'resources', '', fixed, report);
    }
  }

  report({ phase: 'finish', title: '版本检查完成', detail: versionId, current: 1, total: 1 });
  return {
    ok: true,
    versionId,
    baseVersion: baseVersionId(versionId, gameDir),
    checked,
    fixed,
    totalFixed: fixed.client + fixed.libraries + fixed.assets + fixed.virtual,
    errors,
  };
}

async function ensureMappedAssets(gameDir, idxJson, mode, indexId, fixed, report) {
  const baseDir = mode === 'virtual'
    ? path.join(gameDir, 'assets', 'virtual', indexId)
    : path.join(gameDir, 'resources');
  const entries = Object.entries(idxJson.objects || {});
  let done = 0;
  report({ phase: 'virtual', title: mode === 'virtual' ? '建立旧版资源目录' : '建立 resources 目录', detail: `0/${entries.length}`, current: 0, total: entries.length });
  await pool(
    entries,
    24,
    async ([name, obj]) => {
      if (!obj || !obj.hash) return;
      const src = path.join(gameDir, 'assets', 'objects', obj.hash.slice(0, 2), obj.hash);
      const dst = path.join(baseDir, name);
      if (!(await exists(src)) || (await exists(dst))) return;
      await fsp.mkdir(path.dirname(dst), { recursive: true });
      try { await fsp.link(src, dst); } catch { await fsp.copyFile(src, dst); }
      fixed.virtual++;
    },
    (d) => {
      done = d;
      if (d % 200 === 0 || d === entries.length) {
        report({ phase: 'virtual', title: mode === 'virtual' ? '建立旧版资源目录' : '建立 resources 目录', detail: `${done}/${entries.length}`, current: done, total: entries.length });
      }
    }
  );
}

module.exports = { repairVersion, clientJarTarget };

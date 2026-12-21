'use strict';
/**
 * 游玩辅助 —— 彗星端 Star Moon（Meteor Client 大部烩包）
 * 只使用 Star Moon 官方地址下载：GitHub Pages 官方站点直链，失败时回退作者仓库 raw 文件，
 * 不经过 jsDelivr 等第三方镜像。每个包都是「Meteor 本体 + 汉化 + 依赖」单 jar，依赖 Fabric。
 */
const fsp = require('fs').promises;
const path = require('path');
const { downloadFile } = require('./net');
const { versionGameDir } = require('./version');

const SITE = 'https://acmagnus.github.io/star-moon-download/';
const OFFICIAL_BASE = `${SITE}packages/`;
const RAW_BASE = 'https://raw.githubusercontent.com/ACMagnus/star-moon-download/main/packages/';

// 17 个正式版共用 12 个包，和 Star Moon 官方版本表一一对应（新 → 旧）。
const VERSIONS = [
  { mc: '26.3', pkg: '26.3', build: '26.3-55', java: 25, size: 11232652, sha256: 'b1b35c3b7e0f0f6a34bcb60f6d9de80b5c5a69a83d8b1d86494eeab83c115dd5', note: '19 个模组' },
  { mc: '26.2', pkg: '26.2', build: '26.2-35', java: 25, size: 6903140, sha256: 'fc75a5eed6761f5faf37d47e6101842b1150af6b017ed3c0ab8e86df779b7507' },
  { mc: '26.1.2', pkg: '26.1.2', build: '26.1.2-42', java: 25, size: 5171385, sha256: '5e36057d98c2c3bbc91ece28f874d7b0cfc2f46970a5e8768a81a01a45bdfd4a', shared: '26.1 / 26.1.1 / 26.1.2 共用' },
  { mc: '1.21.11', pkg: '1.21.11', build: '1.21.11-86', java: 21, size: 5164168, sha256: 'e10ed5c66f21146be66f339da9a3c118acf962c4819ee31b183895fd224e960b' },
  { mc: '1.21.10', pkg: '1.21.10', build: '1.21.10-57', java: 21, size: 5048754, sha256: 'c3c5a09d780cb67fa8fd25880de2511a3972a0ab62b5079f3559b25d7063fa13', shared: '1.21.9 / 1.21.10 共用' },
  { mc: '1.21.8', pkg: '1.21.8', build: '1.21.8-69', java: 21, size: 4433625, sha256: '23983deaa211c669e7c68a9cbee7bcece60f79b1777e2c2476dc757a1eaf4e35' },
  { mc: '1.21.7', pkg: '1.21.7', build: '1.21.7-4', java: 21, size: 4365851, sha256: '5a81d166cba45b0c86f98a53ee6e09ec7990aad4696cce58a2b6576226d325de' },
  { mc: '1.21.6', pkg: '1.21.6', build: '1.21.6-7', java: 21, size: 4366243, sha256: '80441cec2c683d1dc8ba78d65ad295c579583d06140c9a911b2df82391b1866f' },
  { mc: '1.21.5', pkg: '1.21.5', build: '1.21.5-54', java: 21, size: 4343447, sha256: 'a0b60f58997bd3e139ea1020734485c8537eefae42e9941cb607c82ce3fdc458' },
  { mc: '1.21.4', pkg: '1.21.4', build: '1.21.4-42', java: 21, size: 4320227, sha256: 'ccdbc985a8d6d672e8e66356cac01b88b72df663bacabbebd46d50f54a66943d' },
  { mc: '1.21.2', pkg: '1.21.2', build: '0.5.9', java: 21, size: 4278930, sha256: 'ab8f739870dff88e8f37680329f52fbfff71ac4fe232096e100d88bbaa014f95', shared: '1.21.2 / 1.21.3 共用' },
  { mc: '1.21', pkg: '1.21', build: '0.5.8', java: 21, size: 4275580, sha256: 'e1174bea1ac09a493fd78df70be0fd0c6245ee14fc0538ddb519665568dc5a09', shared: '1.21 / 1.21.1 共用' },
];

// 兼容别名版本（显示在列表里，但下载同一个官方包）
const ALIASES = [
  { mc: '26.1.1', pkg: '26.1.2' },
  { mc: '26.1', pkg: '26.1.2' },
  { mc: '1.21.9', pkg: '1.21.10' },
  { mc: '1.21.3', pkg: '1.21.2' },
  { mc: '1.21.1', pkg: '1.21' },
];

function resolve(mcVersion) {
  const mc = String(mcVersion || '').trim();
  const direct = VERSIONS.find((v) => v.mc === mc);
  if (direct) return direct;
  const alias = ALIASES.find((v) => v.mc === mc);
  return alias ? VERSIONS.find((v) => v.pkg === alias.pkg) || null : null;
}

function officialUrl(pkg) {
  return `${OFFICIAL_BASE}star-moon-${pkg}.jar`;
}

function list() {
  const all = VERSIONS.map((v) => ({
    ...v,
    file: `star-moon-${v.pkg}.jar`,
    url: officialUrl(v.pkg),
    shared: v.shared || '',
  }));
  for (const a of ALIASES) {
    const base = all.find((v) => v.pkg === a.pkg);
    if (base) all.push({ ...base, mc: a.mc, alias: true, shared: '' });
  }
  return all.sort((x, y) => compareMc(y.mc, x.mc));
}

function compareMc(a, b) {
  const pa = String(a).split('.').map(Number);
  const pb = String(b).split('.').map(Number);
  for (let i = 0; i < Math.max(pa.length, pb.length); i++) {
    const d = (pa[i] || 0) - (pb[i] || 0);
    if (d) return d;
  }
  return 0;
}

async function install(opts = {}) {
  const { mcVersion, gameDir, versionId, isolation = true, onProgress = () => {} } = opts;
  const item = resolve(mcVersion);
  if (!item) throw new Error(`没有找到 ${mcVersion || '该版本'} 对应的彗星端`);
  if (!gameDir) throw new Error('还没有设置游戏目录，请先去设置里选好 .minecraft 文件夹');

  const base = versionId ? versionGameDir(gameDir, versionId, isolation) : gameDir;
  const modsDir = path.join(base, 'mods');
  await fsp.mkdir(modsDir, { recursive: true });

  const fileName = `star-moon-${item.pkg}.jar`;
  const dest = path.join(modsDir, fileName);
  const url = officialUrl(item.pkg);
  const fallback = `${RAW_BASE}${fileName}`;
  const size = item.size || 0;
  let lastEmit = 0;

  onProgress({
    phase: 'download',
    title: '下载彗星端 · Star Moon',
    detail: `${fileName}（官方直链）`,
    current: 0,
    total: 1,
  });

  const result = await downloadFile(url, dest, {
    sha256: item.sha256,
    size,
    fallbackUrls: [fallback],
    onProgress: (current, total) => {
      const now = Date.now();
      if (now - lastEmit < 120 && current < total) return;
      lastEmit = now;
      onProgress({
        phase: 'download',
        title: '下载彗星端 · Star Moon',
        detail: fileName,
        current: Number(current) || 0,
        total: Number(total) || size || 1,
        unit: 'bytes',
      });
    },
  });

  // 同一个 mods 里只保留当前这一份 Star Moon（含被内容管理禁用成 .jar.disabled 的旧包），
  // 避免旧包残留造成重复条目或误启用后冲突；当前同名文件刚写完，不删除。
  const removed = [];
  for (const name of await fsp.readdir(modsDir).catch(() => [])) {
    if (name !== fileName && /^star-moon-.*\.jar(?:\.disabled)?$/i.test(name)) {
      await fsp.unlink(path.join(modsDir, name)).catch(() => {});
      removed.push(name);
    }
  }

  onProgress({
    phase: 'finish',
    title: '彗星端已放入 mods',
    detail: fileName,
    current: 1,
    total: 1,
  });

  return {
    ok: true,
    file: dest,
    fileName,
    mcVersion: String(mcVersion || item.mc),
    pkg: item.pkg,
    build: item.build,
    size,
    cached: !!result.cached,
    removed,
    url,
  };
}

module.exports = { SITE, VERSIONS, ALIASES, list, resolve, officialUrl, install };
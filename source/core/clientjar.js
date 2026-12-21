'use strict';
/**
 * 客户端 jar 解析（供启动、启动前检查、版本修复与诊断共用）：
 * - 衍生版本（Fabric/Forge/整合包）优先使用自身目录下的 jar，否则沿 inheritsFrom 回溯底座；
 * - 0 字节 jar 一律视为损坏并跳过；
 * - 与底座官方清单大小不一致的 jar 只有在本身是有效 ZIP 时才视为独立/修改版客户端 jar，
 *   截断或损坏的残片会被跳过并回退到底座 jar，修复流程也就能补全真正会被启动使用的那个文件。
 */
const fs = require('fs');
const path = require('path');
const { versionDir, readVersionJson } = require('./version');

function isZipFile(file, size) {
  let fd;
  try {
    if (!size || size < 22) return false;
    fd = fs.openSync(file, 'r');
    const tailLen = Math.min(65557, size); // EOCD 固定 22 字节 + 最多 65535 字节注释
    const buf = Buffer.alloc(tailLen);
    const read = fs.readSync(fd, buf, 0, tailLen, size - tailLen);
    if (read !== tailLen) return false;
    for (let i = tailLen - 22; i >= 0; i--) {
      if (buf[i] === 0x50 && buf[i + 1] === 0x4b && buf[i + 2] === 0x05 && buf[i + 3] === 0x06) {
        const commentLen = buf.readUInt16LE(i + 20);
        if (i + 22 + commentLen === tailLen) return true;
      }
    }
    return false;
  } catch {
    return false;
  } finally {
    if (fd !== undefined) {
      try { fs.closeSync(fd); } catch {}
    }
  }
}

function inspectClientJar(versionId, gameDir) {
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
  // 沿继承链寻找客户端 jar 的官方清单（从最底层底座开始，Fabric/Forge 子版本通常没有 downloads.client）
  let expected = null;
  for (let i = chain.length - 1; i >= 0; i--) {
    const c = chain[i].json.downloads && chain[i].json.downloads.client;
    if (c && (c.url || c.sha1 || c.size)) {
      expected = { item: chain[i], client: c };
      break;
    }
  }
  const wantSize = expected ? Number(expected.client.size) || 0 : 0;
  let firstExisting = '';
  for (const item of chain) {
    const jar = path.join(item.dir, `${item.id}.jar`);
    let st;
    try { st = fs.statSync(jar); } catch { continue; }
    if (!st.isFile() || st.size <= 0) continue;
    if (!firstExisting) firstExisting = jar;
    if (expected && wantSize && st.size !== wantSize && !isZipFile(jar, st.size)) continue;
    return {
      ok: true,
      path: jar,
      existingPath: jar,
      client: expected ? expected.client : null,
    };
  }
  if (expected) {
    return {
      ok: false,
      path: path.join(expected.item.dir, `${expected.item.id}.jar`),
      existingPath: '',
      client: expected.client,
    };
  }
  return { ok: false, path: firstExisting, existingPath: '', client: null };
}

module.exports = { inspectClientJar, isZipFile };
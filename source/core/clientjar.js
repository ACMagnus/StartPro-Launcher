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

function readExact(fd, length, position) {
  const buf = Buffer.alloc(length);
  let off = 0;
  while (off < length) {
    let n = 0;
    try {
      n = fs.readSync(fd, buf, off, length - off, position + off);
    } catch {
      return null;
    }
    if (!n) return null;
    off += n;
  }
  return buf;
}

/**
 * 校验 EOCD 指向的中央目录结构，避免仅凭文件尾恰好出现 PK\x05\x06 就误判为独立客户端 jar。
 * 仅接受标准单卷 ZIP（不支持 ZIP64 / 分卷）：磁盘号必须为 0，中央目录必须紧邻 EOCD，
 * 每个中央目录项签名/长度都必须自洽，并逐项核对本地文件头签名与边界。
 */
function validateZipStructure(fd, size, eocdPos, eocd) {
  const disk = eocd.readUInt16LE(4);
  const cdDisk = eocd.readUInt16LE(6);
  const entriesOnDisk = eocd.readUInt16LE(8);
  const totalEntries = eocd.readUInt16LE(10);
  const cdSize = eocd.readUInt32LE(12);
  const cdOffset = eocd.readUInt32LE(16);
  if (disk !== 0 || cdDisk !== 0 || entriesOnDisk !== totalEntries) return false;
  // ZIP64 字段为哨兵值：本函数不做完整 ZIP64 解析，保守返回 false，让它回退底座 jar 启动
  if (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) return false;
  if (cdOffset + cdSize !== eocdPos) return false;
  if (totalEntries === 0) return cdSize === 0 && cdOffset === eocdPos;
  if (cdSize < 46 || cdSize < totalEntries * 46 || cdSize > 32 * 1024 * 1024) return false;
  const cd = readExact(fd, cdSize, cdOffset);
  if (!cd) return false;
  let p = 0;
  const localOffsets = new Set();
  for (let idx = 0; idx < totalEntries; idx++) {
    if (p + 46 > cdSize || cd.readUInt32LE(p) !== 0x02014b50) return false;
    const nameLen = cd.readUInt16LE(p + 28);
    const extraLen = cd.readUInt16LE(p + 30);
    const commentLen = cd.readUInt16LE(p + 32);
    const localOffset = cd.readUInt32LE(p + 42);
    if (localOffset >= cdOffset) return false;
    localOffsets.add(localOffset);
    p += 46 + nameLen + extraLen + commentLen;
    if (p > cdSize) return false;
  }
  if (p !== cdSize) return false;
  // 全量核对每个条目的本地文件头：签名正确、固定头完整、文件名/扩展区不越过中央目录起点
  for (const offset of localOffsets) {
    if (offset + 30 > cdOffset) return false;
    const header = readExact(fd, 30, offset);
    if (!header || header.readUInt32LE(0) !== 0x04034b50) return false;
    const localNameLen = header.readUInt16LE(26);
    const localExtraLen = header.readUInt16LE(28);
    if (offset + 30 + localNameLen + localExtraLen > cdOffset) return false;
  }
  return true;
}

function isZipFile(file, size) {
  let fd;
  try {
    if (!Number.isFinite(size)) size = fs.statSync(file).size;
    if (!size || size < 22) return false;
    fd = fs.openSync(file, 'r');
    const tailLen = Math.min(65557, size); // EOCD 固定 22 字节 + 最多 65535 字节注释
    const buf = Buffer.alloc(tailLen);
    const read = fs.readSync(fd, buf, 0, tailLen, size - tailLen);
    if (read !== tailLen) return false;
    let checked = 0;
    for (let i = tailLen - 22; i >= 0 && checked < 16; i--) {
      if (buf[i] !== 0x50 || buf[i + 1] !== 0x4b || buf[i + 2] !== 0x05 || buf[i + 3] !== 0x06) continue;
      const commentLen = buf.readUInt16LE(i + 20);
      if (i + 22 + commentLen !== tailLen) continue;
      checked++;
      const eocdPos = size - tailLen + i;
      if (validateZipStructure(fd, size, eocdPos, buf.subarray(i, i + 22))) return true;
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
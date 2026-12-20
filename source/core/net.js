'use strict';
/**
 * 网络层：JSON 请求、带并发/重试/校验的文件下载
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');
const fsp = fs.promises;

const UA = 'StartPro/1.5.7 (Electron)';

/* ---------- 任务取消：所有进行中的任务共用一组 AbortController ---------- */
const cancelControllers = new Set();
function addCancelController(c) { if (c) cancelControllers.add(c); }
function removeCancelController(c) { cancelControllers.delete(c); }
function cancelAllActive() {
  let n = 0;
  for (const c of cancelControllers) {
    if (!c.signal.aborted) {
      try { c.abort(); n++; } catch {}
    }
  }
  return n > 0 || cancelControllers.size > 0;
}
function cancelError() {
  const e = new Error('已取消');
  e.name = 'AbortError';
  e.code = 'TASK_CANCELLED';
  return e;
}
function isCancelled() {
  for (const c of cancelControllers) if (c.signal.aborted) return true;
  return false;
}
function throwIfCancelled() { if (isCancelled()) throw cancelError(); }
function reqSignal(timeout) {
  const list = [];
  if (timeout) list.push(AbortSignal.timeout(timeout));
  for (const c of cancelControllers) list.push(c.signal);
  if (!list.length) return undefined;
  if (list.length === 1) return list[0];
  return AbortSignal.any ? AbortSignal.any(list) : list[0];
}

async function fetchJson(url, { timeout = 20000, retries = 3, fallbackUrls = [] } = {}) {
  const candidates = [url, ...(fallbackUrls || [])].filter((u, i, a) => u && a.indexOf(u) === i);
  let lastErr;
  for (let round = 0; round < Math.max(1, retries); round++) {
    for (const cur of candidates) {
      try {
        throwIfCancelled();
        const res = await fetch(cur, { headers: { 'User-Agent': UA }, signal: reqSignal(timeout) });
        if (!res.ok) throw new Error(`HTTP ${res.status} ${cur}`);
        return await res.json();
      } catch (e) {
        if (isCancelled()) throw cancelError();
        lastErr = e;
      }
    }
    if (round < retries - 1) await new Promise((r) => setTimeout(r, 500 * (round + 1)));
  }
  throw new Error(`请求失败：${lastErr && lastErr.message ? lastErr.message : lastErr}`);
}

async function fetchText(url, { timeout = 20000, retries = 3 } = {}) {
  let lastErr;
  for (let i = 0; i < retries; i++) {
    try {
      throwIfCancelled();
      const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: reqSignal(timeout) });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
      return await res.text();
    } catch (e) {
      if (isCancelled()) throw cancelError();
      lastErr = e;
      if (i < retries - 1) await new Promise((r) => setTimeout(r, 500 * (i + 1)));
    }
  }
  throw new Error(`请求失败：${lastErr && lastErr.message ? lastErr.message : lastErr}`);
}

function hashFile(file, algo) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash(algo);
    const rs = fs.createReadStream(file);
    rs.on('error', reject);
    rs.on('data', (c) => hash.update(c));
    rs.on('end', () => resolve(hash.digest('hex')));
  });
}

async function sha1File(file) {
  return hashFile(file, 'sha1');
}

async function sha256File(file) {
  return hashFile(file, 'sha256');
}

async function exists(p) {
  try {
    await fsp.access(p);
    return true;
  } catch {
    return false;
  }
}

const SEG_MIN = 2 * 1024 * 1024;
const SEG_TIMEOUT = 3 * 60 * 1000;
const BLOCK_IDLE = Number(process.env.SPL_BLOCK_IDLE) || 15000; // 单块 15 秒没有收到任何字节就判定连接卡死并重连
const DL_IDLE = Number(process.env.SPL_DL_IDLE) || 15000; // 单连接下载同样有 15 秒无数据看门狗，卡死就断开换线重试
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** 并发连接数随体积增长，上限 24，避免大文件被单连接限速（8MB 起就并发，模组包也能吃满带宽） */
function segmentsFor(size) {
  if (size >= 128 * 1024 * 1024) return 24;
  if (size >= 64 * 1024 * 1024) return 16;
  if (size >= 24 * 1024 * 1024) return 12;
  if (size >= 8 * 1024 * 1024) return 8;
  return 4;
}

/** 动态块大小：每个工作线程分到约 2 个块，既保留慢连接任务窃取，又避免过多小请求的开销 */
function blockSizeFor(size, workers) {
  const per = Math.ceil(size / Math.max(1, workers * 2));
  return Math.max(1024 * 1024, Math.min(8 * 1024 * 1024, per));
}

/** 第三方反代（gh-proxy 等）不支持并发 Range，大文件分段会挂起，只走单连接 */
function isProxyUrl(url) {
  try {
    const h = new URL(url).hostname.toLowerCase();
    return /ghproxy|gh-proxy|ghfast/.test(h);
  } catch {
    return false;
  }
}

/** 不知道文件大小时，用 Range: bytes=0-0 探测总长度与是否支持分段（只传 1 字节，开销可忽略） */
async function probeRemote(url, { timeout = 12000 } = {}) {
  if (!url || isProxyUrl(url)) return { ok: false };
  try {
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Range: 'bytes=0-0', 'Accept-Encoding': 'identity' },
      signal: reqSignal(timeout),
    });
    const cr = res.headers.get('content-range') || '';
    const m = /\/(\d+)\s*$/.exec(cr);
    const total = res.status === 206 && m ? Number(m[1]) : 0;
    try {
      if (res.body) await res.body.cancel();
    } catch {}
    if (!total) return { ok: false };
    // 记录 302 跳转后的最终 CDN 地址：所有分段直接打 CDN，省掉每块一次跳转往返
    return { ok: true, total, ranges: true, url: res.url || url };
  } catch {
    if (isCancelled()) throw cancelError();
    return { ok: false };
  }
}

async function downloadSegmented(url, dest, size, { timeout = 30 * 60 * 1000, onProgress = null } = {}) {
  throwIfCancelled();
  if (!size || size < SEG_MIN) return downloadOnce(url, dest, { timeout, size, onProgress });
  const workers = segmentsFor(size);
  const block = blockSizeFor(size, workers);
  const totalBlocks = Math.ceil(size / block);
  const tmp = dest + '.tmp';
  await fsp.mkdir(path.dirname(dest), { recursive: true });

  // 预分配目标临时文件，所有工作线程用同一个 FileHandle 按偏移写入（pwrite），
  // 不需要先写分片再拼接，也不存在多个写流竞争截断的问题。
  const fh = await fsp.open(tmp, 'w+');
  await fh.truncate(size);

  const segBytes = new Uint32Array(totalBlocks);
  const blockDone = new Uint8Array(totalBlocks); // 已完整写好的分块；回退单连接时复用最前面的连续分块
  let nextBlock = 0;
  let rangeUnsupported = false;
  let segmentFailed = false; // 任一分块重试耗尽后立即叫停其余分块，尽快回退单连接，不白等整包下完
  const stalledBlocks = new Set(); // 出现过 15 秒无数据的分块编号，用于尽快识别整条分段线路卡死
  const rangeAbort = new AbortController();
  const abortWorkers = () => {
    try { rangeAbort.abort(); } catch {}
  };
  let lastReport = 0;
  let lastTotal = 0;
  const sumBytes = () => {
    let n = 0;
    for (let i = 0; i < totalBlocks; i++) n += segBytes[i];
    return n;
  };
  const report = (force = false) => {
    if (!onProgress) return;
    const now = Date.now();
    if (!force && now - lastReport < 120) return;
    lastReport = now;
    lastTotal = Math.min(size, sumBytes());
    onProgress(lastTotal, size);
  };
  report(true);

  const writeBlock = async (bi) => {
    const start = bi * block;
    const end = Math.min(size - 1, start + block - 1);
    const expected = end - start + 1;
    let lastErr = null;
    let blockStalls = 0;
    for (let attempt = 0; attempt < 4; attempt++) {
      if (rangeUnsupported) throw new Error('RANGE_UNSUPPORTED');
      if (segmentFailed) throw lastErr || new Error('SEGMENT_ABORTED');
      const controller = new AbortController();
      let stalled = false;
      const idle = setTimeout(() => { stalled = true; controller.abort(new Error('STALLED')); }, BLOCK_IDLE);
      const hard = setTimeout(() => controller.abort(new Error('BLOCK_TIMEOUT')), Math.min(timeout, SEG_TIMEOUT));
      const sigs = [controller.signal, rangeAbort.signal];
      for (const c of cancelControllers) sigs.push(c.signal);
      const signal = AbortSignal.any ? AbortSignal.any(sigs) : controller.signal;
      try {
        const res = await fetch(url, {
          headers: { 'User-Agent': UA, Range: `bytes=${start}-${end}`, 'Accept-Encoding': 'identity' },
          signal,
        });
        if (res.status !== 206) {
          const status = res.status;
          try {
            if (res.body) await res.body.cancel();
          } catch {}
          // 只有 200（服务端忽略 Range 直接回整包）才代表不支持分段；
          // 500/503/429 等临时错误交给分块重试，不要一遇到一次抖动就放弃全部分段。
          if (status === 200) throw new Error('RANGE_UNSUPPORTED');
          throw new Error(`HTTP ${status}`);
        }
        if (!res.body) throw new Error('EMPTY_BODY');
        idle.refresh();
        let written = 0;
        segBytes[bi] = 0;
        // 每个块用独立的写流顺序落盘（pipeline 自动处理背压），块内失败只需重下这一小块
        const out = fs.createWriteStream(tmp, { flags: 'r+', start });
        const counter = new Transform({
          transform(chunkBuf, enc, cb) {
            idle.refresh();
            written += chunkBuf.length;
            segBytes[bi] = Math.min(written, expected);
            report();
            cb(null, chunkBuf);
          },
        });
        await pipeline(Readable.fromWeb(res.body), counter, out);
        if (written !== expected) throw new Error('SEGMENT_SHORT');
        blockDone[bi] = 1;
        // 该分块已恢复并下完，不再计入“卡死分块”
        stalledBlocks.delete(bi);
        blockStalls = 0;
        return;
      } catch (e) {
        lastErr = e;
        segBytes[bi] = 0;
        if (isCancelled()) {
          abortWorkers();
          throw cancelError();
        }
        // 卡死判定：同一分块连续两次无数据，或已有两个不同分块卡死，说明分段线路基本不可用，
        // 不再让每个分块各等满 4 轮（最多 60 秒），立即回退单连接。
        if (stalled) {
          blockStalls++;
          stalledBlocks.add(bi);
          if (blockStalls >= 2 || stalledBlocks.size >= 2) {
            segmentFailed = true;
            abortWorkers();
          }
        }
        // 其他分块已判定失败或服务端不支持 Range：不用再退避重试，立即退出让下载器回退单连接
        if (rangeUnsupported || segmentFailed) throw e;
        if (e && e.message === 'RANGE_UNSUPPORTED') {
          rangeUnsupported = true;
          abortWorkers();
          break;
        }
        if (attempt < 3) await sleep(250 * (attempt + 1));
      } finally {
        clearTimeout(idle);
        clearTimeout(hard);
      }
    }
    report(true);
    segmentFailed = true;
    abortWorkers();
    throw lastErr || new Error('SEGMENT_FAILED');
  };

  const worker = async () => {
    while (!rangeUnsupported && !segmentFailed) {
      if (isCancelled()) throw cancelError();
      const bi = nextBlock++;
      if (bi >= totalBlocks) return;
      await writeBlock(bi);
    }
  };

  let failed = false;
  try {
    const settled = await Promise.allSettled(Array.from({ length: Math.min(workers, totalBlocks) }, worker));
    failed = rangeUnsupported || settled.some((x) => x.status === 'rejected');
  } finally {
    await fh.close().catch(() => {});
  }

  if (failed) {
    // 复用已完成的连续前缀：只保留从文件开头起、已经完整写好的分块，
    // 让 downloadOnce 从这里带 Range 续传，不再把已经下好的部分全部丢掉重下。
    let prefixBlocks = 0;
    while (prefixBlocks < totalBlocks && blockDone[prefixBlocks]) prefixBlocks++;
    const prefixBytes = Math.min(size, prefixBlocks * block);
    if (prefixBytes > 0) {
      await fsp.truncate(tmp, prefixBytes).catch(() => {});
      const st = await fsp.stat(tmp).catch(() => null);
      if (!st || st.size !== prefixBytes) await fsp.unlink(tmp).catch(() => {});
    } else {
      await fsp.unlink(tmp).catch(() => {});
    }
    throwIfCancelled();
    return downloadOnce(url, dest, { timeout, size, onProgress });
  }
  try {
    const st = await fsp.stat(tmp).catch(() => null);
    if (!st || st.size !== size) throw new Error('SEGMENT_TOTAL_SIZE_MISMATCH');
    await fsp.rename(tmp, dest);
    if (onProgress) onProgress(size, size);
    return (await fsp.stat(dest)).size;
  } finally {
    await fsp.unlink(tmp).catch(() => {});
  }
}

async function downloadOnce(url, dest, { timeout = 30 * 60 * 1000, size = 0, onProgress = null, idleTimeout = DL_IDLE } = {}) {
  throwIfCancelled();
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  const tmp = dest + '.tmp';
  let start = 0;
  try {
    start = (await fsp.stat(tmp)).size;
  } catch {}
  const headers = { 'User-Agent': UA };
  if (start > 0) headers.Range = `bytes=${start}-`;
  // 看门狗：连接建立、等响应头或流式读取阶段只要超过 idleTimeout 没有任何新字节，
  // 就主动中断这条连接，让 downloadFile 立刻切换备用源 / 重试，而不是死等 30 分钟总超时。
  const stallController = new AbortController();
  const baseSignal = reqSignal(timeout);
  const signal = baseSignal && AbortSignal.any ? AbortSignal.any([baseSignal, stallController.signal]) : (baseSignal || stallController.signal);
  let idleTimer = null;
  const armIdle = () => {
    if (!idleTimeout || idleTimeout <= 0) return;
    clearTimeout(idleTimer);
    idleTimer = setTimeout(() => {
      try { stallController.abort(); } catch {}
    }, idleTimeout);
  };
  try {
    armIdle();
    const res = await fetch(url, { headers, signal });
    armIdle();
    // 旧残片的断点已失效（服务端返回 416 Range Not Satisfiable）：丢弃残片，立刻从 0 重新请求
    if (start > 0 && res.status === 416) {
      try { if (res.body) await res.body.cancel(); } catch {}
      clearTimeout(idleTimer);
      await fsp.unlink(tmp).catch(() => {});
      return downloadOnce(url, dest, { timeout, size, onProgress, idleTimeout });
    }
    // 服务器不支持 Range 时必须从头覆盖，不能接着旧 tmp 追加
    const append = start > 0 && res.status === 206;
    if (append) {
      const cr = res.headers.get('content-range') || '';
      const m = /^bytes\s+(\d+)-/.exec(cr);
      if (m && Number(m[1]) !== start) throw new Error(`续传起点不一致：期望 ${start}，服务端返回 ${m[1]}`);
    }
    if (!res.ok && res.status !== 206) throw new Error(`HTTP ${res.status}`);
    let received = append ? start : 0;
    const declared = Number(res.headers.get('content-length') || 0);
    const total = size || (declared ? received + declared : 0);
    let lastReport = 0;
    const report = (force = false) => {
      if (!onProgress) return;
      const now = Date.now();
      if (!force && now - lastReport < 250) return;
      lastReport = now;
      onProgress(total ? Math.min(total, received) : received, total);
    };
    report(true);
    const out = append ? fs.createWriteStream(tmp, { flags: 'a' }) : fs.createWriteStream(tmp, { flags: 'w' });
    // 流式落盘：整合包/客户端 jar 动辄上百 MB，整段读进内存会直接把启动器顶崩
    if (res.body) {
      const counter = new Transform({
        transform(chunkBuf, enc, cb) {
          armIdle();
          received += chunkBuf.length;
          report();
          cb(null, chunkBuf);
        },
      });
      await pipeline(Readable.fromWeb(res.body), counter, out);
    } else {
      out.destroy();
      const buf = Buffer.from(await res.arrayBuffer());
      armIdle();
      if (append) await fsp.appendFile(tmp, buf);
      else await fsp.writeFile(tmp, buf);
      received += buf.length;
    }
    await fsp.rename(tmp, dest);
    report(true);
    return (await fsp.stat(dest)).size;
  } catch (e) {
    if (isCancelled()) throw cancelError();
    if (stallController.signal.aborted) {
      throw new Error(`连接超时：${Math.round(idleTimeout / 100) / 10} 秒没有收到数据`);
    }
    throw e;
  } finally {
    clearTimeout(idleTimer);
  }
}

/**
 * 下载单个文件（带重试 + 可选的 sha1 校验）
 */
async function downloadFileImpl(url, dest, opts = {}) {
  const { sha1 = null, sha256 = null, size = 0, retries = 3, onProgress = null, fallbackUrls = [] } = opts;
  throwIfCancelled();
  if (await exists(dest)) {
    if (sha256) {
      const h = await sha256File(dest);
      if (h === sha256) return { cached: true, bytes: size };
    } else if (sha1) {
      const h = await sha1File(dest);
      if (h === sha1) return { cached: true, bytes: size };
    } else {
      const st = await fsp.stat(dest).catch(() => null);
      if (!size || (st && st.size === size)) return { cached: true, bytes: size };
    }
    await fsp.unlink(dest).catch(() => {});
  }
  // 主地址 + 备用地址（例如 BMCLAPI 跳转到失效节点时自动切回官方源）。
  // 每一轮按顺序把所有地址都试一遍，再进入下一轮退避重试，单个地址挂掉不会卡死整个下载。
  const candidates = [url, ...(fallbackUrls || [])].filter((u, i, a) => u && a.indexOf(u) === i);
  let lastErr;
  const tmpPath = dest + '.tmp';
  let lastExpectedSize = size || 0;
  for (let round = 0; round < Math.max(1, retries); round++) {
    for (const curUrl of candidates) {
      try {
        // 只有「不知道大小」或「大到要走分段」时才先探测：拿到跳转后的最终 CDN 地址并确认 Range。
        // 已知大小的小文件直接单连接下载，省掉每个文件一次多余的探测往返（资源文件尤其明显）。
        throwIfCancelled();
        let effectiveSize = size || 0;
        let targetUrl = curUrl;
        if (!isProxyUrl(curUrl) && (!size || size >= SEG_MIN)) {
          const probe = await probeRemote(curUrl);
          throwIfCancelled();
          if (probe.ok && probe.ranges) {
            targetUrl = probe.url || curUrl;
            if (!effectiveSize) effectiveSize = probe.total;
          }
        }
        lastExpectedSize = effectiveSize || lastExpectedSize;
        // 上一次尝试留下了未下完的 .tmp：直接走单连接断点续传，不能让分段下载把已有进度清空重下
        const stTmp = await fsp.stat(tmpPath).catch(() => null);
        const hasPartial = !!(stTmp && stTmp.size > 0 && (!effectiveSize || stTmp.size < effectiveSize));
        const canSegment = !hasPartial && effectiveSize >= SEG_MIN && !isProxyUrl(curUrl);
        const bytes = canSegment
          ? await downloadSegmented(targetUrl, dest, effectiveSize, { onProgress })
          : await downloadOnce(curUrl, dest, { size: effectiveSize, onProgress });
        if (effectiveSize && bytes !== effectiveSize) throw new Error(`size mismatch ${bytes}/${effectiveSize}`);
        if (sha256) {
          const h = await sha256File(dest);
          if (h !== sha256) throw new Error('sha256 mismatch');
        } else if (sha1) {
          const h = await sha1File(dest);
          if (h !== sha1) throw new Error('sha1 mismatch');
        }
        if (onProgress) onProgress(bytes, effectiveSize || bytes);
        return { cached: false, bytes };
      } catch (e) {
        if (isCancelled() || (e && (e.code === 'TASK_CANCELLED' || e.name === 'AbortError'))) {
          await fsp.unlink(dest).catch(() => {});
          await fsp.unlink(tmpPath).catch(() => {});
          if (isCancelled()) throw cancelError();
        }
        lastErr = e;
        await fsp.unlink(dest).catch(() => {});
        // 未下完的 .tmp 保留到下一轮断点续传（更新包这类清单里没有大小的下载也能续传）；
        // 已知总大小时，完整但校验失败/大小异常的文件直接清掉；未知大小时完整残片若无法续传，
        // 下一轮会收到 200 整包覆盖或 416 后清掉重来，最终仍以 SHA-256 校验为准。
        const st = await fsp.stat(tmpPath).catch(() => null);
        const resumable = st && st.size > 0 && (!lastExpectedSize || st.size < lastExpectedSize);
        if (!resumable) await fsp.unlink(tmpPath).catch(() => {});
      }
    }
    if (round < retries - 1) await sleep(400 * (round + 1));
  }
  throw new Error(`下载失败: ${path.basename(dest)} (${lastErr && lastErr.message})`);
}

/**
 * 并发池：按 concurrency 并发执行 tasks，每完成一项回调 onItemDone
 */
async function pool(items, concurrency, worker, onItemDone) {
  let idx = 0;
  let done = 0;
  const errors = [];
  async function run() {
    while (idx < items.length) {
      if (isCancelled()) {
        if (!errors.some((e) => e && e.code === 'TASK_CANCELLED')) errors.push(cancelError());
        return;
      }
      const cur = idx++;
      try {
        await worker(items[cur], cur);
      } catch (e) {
        if (isCancelled()) {
          if (!errors.some((x) => x && x.code === 'TASK_CANCELLED')) errors.push(cancelError());
          return;
        }
        errors.push(e);
      }
      done++;
      if (onItemDone) onItemDone(done, items.length, errors.length);
    }
  }
  await Promise.all(Array.from({ length: Math.min(concurrency, items.length || 1) }, run));
  if (errors.length) throw errors[0];
  return done;
}

/** 把 BMCLAPI 镜像规则应用到官方 URL 上 */
function applyMirror(url, mirror) {
  if (mirror !== 'bmclapi') return url;
  return url
    .replace('https://launchermeta.mojang.com', 'https://bmclapi2.bangbang93.com')
    .replace('https://launcher.mojang.com', 'https://bmclapi2.bangbang93.com')
    .replace('https://piston-meta.mojang.com', 'https://bmclapi2.bangbang93.com')
    .replace('https://piston-data.mojang.com', 'https://bmclapi2.bangbang93.com')
    .replace('https://libraries.minecraft.net', 'https://bmclapi2.bangbang93.com/maven')
    .replace('https://resources.download.minecraft.net', 'https://bmclapi2.bangbang93.com/assets');
}

const inflightDownloads = new Map();
/**
 * 同一目标路径的并发下载合并为一次任务，避免重复依赖项同时写同一个 .tmp 导致 rename ENOENT。
 */
function downloadFile(url, dest, opts = {}) {
  const key = path.resolve(dest);
  const running = inflightDownloads.get(key);
  if (running) return running;
  const task = downloadFileImpl(url, dest, opts).finally(() => {
    if (inflightDownloads.get(key) === task) inflightDownloads.delete(key);
  });
  inflightDownloads.set(key, task);
  return task;
}

module.exports = { fetchJson, fetchText, downloadFile, pool, sha1File, sha256File, exists, applyMirror, UA, segmentsFor, blockSizeFor, probeRemote, isProxyUrl, SEG_MIN, downloadSegmented, downloadOnce, DL_IDLE, addCancelController, removeCancelController, cancelAllActive, cancelError, isCancelled, throwIfCancelled, reqSignal };

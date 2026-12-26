'use strict';
/**
 * 网络层：JSON 请求、带并发/重试/校验的文件下载
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Readable, Transform } = require('stream');
const { pipeline } = require('stream/promises');
const { AsyncLocalStorage } = require('async_hooks');
const fsp = fs.promises;

const UA = 'StartPro/1.5.113 (Electron)';

/* ---------- 任务取消：全局活动控制器 + 每个异步调用链独立的作用域 ---------- */
const cancelControllers = new Set();
// 每次 IPC 任务调用或顶层网络调用拥有独立作用域，记录本次调用链创建/继承的控制器。
// cancelAllActive 立即从全局集合移除已取消控制器，避免新任务被旧控制器误伤；
// 旧调用链仍通过自己的作用域看到已中止的控制器，继续收尾清理而不是被当作失败后重试。
const cancelScope = new AsyncLocalStorage();

function currentCancelControllers() {
  const scope = cancelScope.getStore();
  return scope ? Array.from(scope) : Array.from(cancelControllers);
}
/** 为一次 IPC 处理/任务调用建立独立取消作用域，异步链和定时器都会自动继承 */
function runInCancelScope(fn) {
  return cancelScope.run(new Set(), fn);
}
/** 顶层网络调用若不在任务作用域内，则快照当前全局控制器，保证取消后旧请求仍能感知中止 */
function withCancelScope(fn) {
  return function (...args) {
    if (cancelScope.getStore()) return fn.apply(this, args);
    const snapshot = new Set(cancelControllers);
    return cancelScope.run(snapshot, () => fn.apply(this, args));
  };
}
function addCancelController(c) {
  if (!c) return;
  cancelControllers.add(c);
  const scope = cancelScope.getStore();
  if (scope) scope.add(c);
}
function removeCancelController(c) {
  // 只从全局活动集合移除；当前调用作用域保留引用，旧流程收尾阶段仍能识别自己被取消
  cancelControllers.delete(c);
}
function cancelAllActive() {
  let n = 0;
  let removed = 0;
  for (const c of Array.from(cancelControllers)) {
    cancelControllers.delete(c);
    removed++;
    if (!c.signal.aborted) {
      try { c.abort(); n++; } catch {}
    }
  }
  return n > 0 || removed > 0;
}
function cancelError() {
  const e = new Error('已取消');
  e.name = 'AbortError';
  e.code = 'TASK_CANCELLED';
  return e;
}
function isCancelled(signal) {
  if (signal && signal.aborted) return true;
  const scope = cancelScope.getStore();
  if (scope) {
    for (const c of scope) if (c.signal.aborted) return true;
    return false;
  }
  for (const c of cancelControllers) if (c.signal.aborted) return true;
  return false;
}
function throwIfCancelled(signal) { if (isCancelled(signal)) throw cancelError(); }
function reqSignal(timeout, extraSignal) {
  const list = [];
  if (timeout) list.push(AbortSignal.timeout(timeout));
  const scope = cancelScope.getStore();
  for (const c of (scope || cancelControllers)) list.push(c.signal);
  if (extraSignal) list.push(extraSignal);
  if (!list.length) return undefined;
  const unique = Array.from(new Set(list));
  if (unique.length === 1) return unique[0];
  return AbortSignal.any ? AbortSignal.any(unique) : unique[0];
}

async function fetchJson(url, { timeout = 20000, retries = 3, fallbackUrls = [], signal = null } = {}) {
  const candidates = [url, ...(fallbackUrls || [])].filter((u, i, a) => u && a.indexOf(u) === i);
  let lastErr;
  for (let round = 0; round < Math.max(1, retries); round++) {
    for (const cur of candidates) {
      try {
        throwIfCancelled(signal);
        const res = await fetch(cur, { headers: { 'User-Agent': UA }, signal: reqSignal(timeout, signal) });
        if (!res.ok) throw new Error(`HTTP ${res.status} ${cur}`);
        return await res.json();
      } catch (e) {
        if (isCancelled(signal)) throw cancelError();
        lastErr = e;
      }
    }
    if (round < retries - 1) await new Promise((r) => setTimeout(r, 500 * (round + 1)));
  }
  throw new Error(`请求失败：${lastErr && lastErr.message ? lastErr.message : lastErr}`);
}

async function fetchText(url, { timeout = 20000, retries = 3, signal = null } = {}) {
  let lastErr;
  for (let i = 0; i < retries; i++) {
    try {
      throwIfCancelled(signal);
      const res = await fetch(url, { headers: { 'User-Agent': UA }, signal: reqSignal(timeout, signal) });
      if (!res.ok) throw new Error(`HTTP ${res.status} ${url}`);
      return await res.text();
    } catch (e) {
      if (isCancelled(signal)) throw cancelError();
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

function hashFileRange(file, start, length) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    const rs = fs.createReadStream(file, { start, end: start + length - 1 });
    rs.on('error', reject);
    rs.on('data', (c) => hash.update(c));
    rs.on('end', () => resolve(hash.digest('hex')));
  });
}

const SEG_META_VERSION = 1;
function segMetaPath(tmp) {
  return tmp + '.json';
}
async function removeSegmentMeta(tmp) {
  await fsp.unlink(segMetaPath(tmp)).catch(() => {});
}
async function writeSegmentMeta(tmp, size, block, done, hashes) {
  const metaFile = segMetaPath(tmp);
  const tempFile = `${metaFile}.${process.pid}.writing`;
  const body = JSON.stringify({
    v: SEG_META_VERSION,
    size,
    block,
    totalBlocks: done.length,
    done: Array.from(done),
    hashes: hashes.slice(),
  });
  try {
    await fsp.writeFile(tempFile, body, 'utf8');
    await fsp.rename(tempFile, metaFile);
  } catch {
    await fsp.unlink(tempFile).catch(() => {});
  }
}
/** 读取并校验上一次进程留下的分段进度；逐块校验 SHA-256，损坏或不完整的块会被丢弃重下 */
async function readSegmentMeta(tmp, size, block, totalBlocks) {
  try {
    const raw = JSON.parse(await fsp.readFile(segMetaPath(tmp), 'utf8'));
    if (!raw || raw.v !== SEG_META_VERSION || raw.size !== size || raw.block !== block || raw.totalBlocks !== totalBlocks) return null;
    if (!Array.isArray(raw.done) || !Array.isArray(raw.hashes) || raw.done.length !== totalBlocks || raw.hashes.length !== totalBlocks) return null;
    const st = await fsp.stat(tmp).catch(() => null);
    if (!st || st.size !== size) return null;
    const done = new Uint8Array(totalBlocks);
    const hashes = new Array(totalBlocks).fill(null);
    for (let i = 0; i < totalBlocks; i++) {
      if (!raw.done[i]) continue;
      const expectedHash = raw.hashes[i];
      if (typeof expectedHash !== 'string' || expectedHash.length !== 64) continue;
      const start = i * block;
      const length = Math.min(size, start + block) - start;
      const actual = await hashFileRange(tmp, start, length).catch(() => null);
      if (actual === expectedHash) {
        done[i] = 1;
        hashes[i] = expectedHash;
      }
    }
    return { done, hashes };
  } catch {
    return null;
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
async function probeRemote(url, { timeout = 12000, signal = null } = {}) {
  if (!url || isProxyUrl(url)) return { ok: false };
  try {
    throwIfCancelled(signal);
    const res = await fetch(url, {
      headers: { 'User-Agent': UA, Range: 'bytes=0-0', 'Accept-Encoding': 'identity' },
      signal: reqSignal(timeout, signal),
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
    if (isCancelled(signal)) throw cancelError();
    return { ok: false };
  }
}

async function downloadSegmented(url, dest, size, { timeout = 30 * 60 * 1000, onProgress = null, signal = null } = {}) {
  throwIfCancelled(signal);
  if (!size || size < SEG_MIN) return downloadOnce(url, dest, { timeout, size, onProgress, signal });
  const workers = segmentsFor(size);
  const block = blockSizeFor(size, workers);
  const totalBlocks = Math.ceil(size / block);
  const tmp = dest + '.tmp';
  await fsp.mkdir(path.dirname(dest), { recursive: true });

  // 读取上一次进程被中断时留下的分段进度（.tmp.json 记录了已完成分块及其 SHA-256）。
  // 校验通过的已完成分块直接复用，只下载剩余分块；没有元数据或校验失败才按全新任务预分配。
  const resumed = await readSegmentMeta(tmp, size, block, totalBlocks);
  const fh = await fsp.open(tmp, resumed ? 'r+' : 'w+');
  if (!resumed) {
    await removeSegmentMeta(tmp); // 丢弃失效元数据，避免中途被强杀时留下与新文件不匹配的旧进度
    await fh.truncate(size);
  }

  const segBytes = new Uint32Array(totalBlocks);
  const blockDone = new Uint8Array(totalBlocks); // 已完整写好的分块；回退单连接时复用最前面的连续分块
  const blockHashes = new Array(totalBlocks).fill(null);
  let nextBlock = 0;
  if (resumed) {
    for (let i = 0; i < totalBlocks; i++) {
      if (!resumed.done[i]) continue;
      blockDone[i] = 1;
      blockHashes[i] = resumed.hashes[i];
      const start = i * block;
      segBytes[i] = Math.min(size, start + block) - start;
    }
  }
  let metaChain = Promise.resolve();
  const persistMeta = () => {
    // 多个分块可能同时完成：串行写元数据，且每次写入时取最新的 blockDone/blockHashes，避免进度回退。
    metaChain = metaChain.then(() => writeSegmentMeta(tmp, size, block, blockDone, blockHashes)).catch(() => {});
    return metaChain;
  };
  if (resumed) await persistMeta();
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
      if (signal) sigs.push(signal);
      const reqSig = AbortSignal.any ? AbortSignal.any(sigs) : controller.signal;
      try {
        const res = await fetch(url, {
          headers: { 'User-Agent': UA, Range: `bytes=${start}-${end}`, 'Accept-Encoding': 'identity' },
          signal: reqSig,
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
        const blockHash = crypto.createHash('sha256');
        // 每个块用独立的写流顺序落盘（pipeline 自动处理背压），块内失败只需重下这一小块
        const out = fs.createWriteStream(tmp, { flags: 'r+', start });
        const counter = new Transform({
          transform(chunkBuf, enc, cb) {
            idle.refresh();
            written += chunkBuf.length;
            segBytes[bi] = Math.min(written, expected);
            blockHash.update(chunkBuf);
            report();
            cb(null, chunkBuf);
          },
        });
        await pipeline(Readable.fromWeb(res.body), counter, out);
        if (written !== expected) throw new Error('SEGMENT_SHORT');
        blockDone[bi] = 1;
        blockHashes[bi] = blockHash.digest('hex');
        // 记录已完成分块与块哈希，进程被强杀后下一轮可校验并只补下剩余分块
        await persistMeta();
        // 该分块已恢复并下完，不再计入“卡死分块”
        stalledBlocks.delete(bi);
        blockStalls = 0;
        return;
      } catch (e) {
        lastErr = e;
        segBytes[bi] = 0;
        if (isCancelled(signal)) {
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

  const takeBlock = () => {
    while (nextBlock < totalBlocks) {
      const bi = nextBlock++;
      if (!blockDone[bi]) return bi;
    }
    return -1;
  };

  const worker = async () => {
    while (!rangeUnsupported && !segmentFailed) {
      if (isCancelled(signal)) throw cancelError();
      const bi = takeBlock();
      if (bi < 0) return;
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
    await metaChain;
    await removeSegmentMeta(tmp);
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
    throwIfCancelled(signal);
    return downloadOnce(url, dest, { timeout, size, onProgress, signal });
  }
  try {
    await metaChain;
    await removeSegmentMeta(tmp);
    throwIfCancelled(signal);
    const st = await fsp.stat(tmp).catch(() => null);
    if (!st || st.size !== size) throw new Error('SEGMENT_TOTAL_SIZE_MISMATCH');
    await fsp.rename(tmp, dest);
    if (onProgress) onProgress(size, size);
    return (await fsp.stat(dest)).size;
  } finally {
    await fsp.unlink(tmp).catch(() => {});
    await removeSegmentMeta(tmp);
  }
}

async function downloadOnce(url, dest, { timeout = 30 * 60 * 1000, size = 0, onProgress = null, idleTimeout = DL_IDLE, signal: extraSignal = null } = {}) {
  throwIfCancelled(extraSignal);
  await fsp.mkdir(path.dirname(dest), { recursive: true });
  const tmp = dest + '.tmp';
  let start = 0;
  try {
    start = (await fsp.stat(tmp)).size;
  } catch {}
  // 强制不压缩传输：部分 CDN 会对 jar/zip 启用 gzip，fetch 自动解压后 content-length 会与真实字节数不一致，
  // 进度、断点偏移与校验都会出错；identity 保证落盘字节与源文件完全一致。
  const headers = { 'User-Agent': UA, 'Accept-Encoding': 'identity' };
  if (start > 0) headers.Range = `bytes=${start}-`;
  // 看门狗：连接建立、等响应头或流式读取阶段只要超过 idleTimeout 没有任何新字节，
  // 就主动中断这条连接，让 downloadFile 立刻切换备用源 / 重试，而不是死等 30 分钟总超时。
  const stallController = new AbortController();
  const baseSignal = reqSignal(timeout, extraSignal);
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
      return downloadOnce(url, dest, { timeout, size, onProgress, idleTimeout, signal: extraSignal });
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
    // 流式落盘：整合包/客户端 jar 动辄上百 MB，整段读进内存会直接把启动器顶崩
    if (res.body) {
      const out = append ? fs.createWriteStream(tmp, { flags: 'a' }) : fs.createWriteStream(tmp, { flags: 'w' });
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
      // 无响应体时不能先创建再立即 destroy 写流：异步 open 可能在 writeFile 之后才以 'w' 截断文件，
      // 造成偶发落盘内容为空/哈希不匹配并触发无谓重下。
      const buf = Buffer.from(await res.arrayBuffer());
      armIdle();
      if (append) await fsp.appendFile(tmp, buf);
      else await fsp.writeFile(tmp, buf);
      received += buf.length;
    }
    throwIfCancelled(extraSignal);
    await fsp.rename(tmp, dest);
    report(true);
    return (await fsp.stat(dest)).size;
  } catch (e) {
    if (isCancelled(extraSignal)) throw cancelError();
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
  const { sha1 = null, sha256 = null, size = 0, retries = 3, onProgress = null, fallbackUrls = [], timeout, idleTimeout, signal = null } = opts;
  throwIfCancelled(signal);
  const tmpPath = dest + '.tmp';
  const dropStaleTmp = async () => {
    await fsp.unlink(tmpPath).catch(() => {});
    await removeSegmentMeta(tmpPath);
  };
  if (await exists(dest)) {
    let cached = false;
    if (sha256) cached = (await sha256File(dest)) === sha256;
    else if (sha1) cached = (await sha1File(dest)) === sha1;
    else {
      const st = await fsp.stat(dest).catch(() => null);
      cached = !size || (!!st && st.size === size);
    }
    if (cached) {
      // 目标文件已完整且校验通过，顺带清掉上次异常退出遗留的 .tmp/.tmp.json
      await dropStaleTmp();
      return { cached: true, bytes: size };
    }
    await fsp.unlink(dest).catch(() => {});
  }
  // 上次进程在改名落盘前被杀（.tmp 已是完整文件但没有分段元数据）：先做校验，
  // 通过就直接改名复用，避免重建几百 MB 的更新包/客户端；校验不通过的完整残片再丢弃。
  if (!fs.existsSync(segMetaPath(tmpPath))) {
    const stTmp0 = await fsp.stat(tmpPath).catch(() => null);
    if (stTmp0 && stTmp0.size > 0 && (!size || stTmp0.size === size)) {
      let reusable = false;
      if (sha256) reusable = (await sha256File(tmpPath)) === sha256;
      else if (sha1) reusable = (await sha1File(tmpPath)) === sha1;
      // 没有任何校验值时无法确认同尺寸 .tmp 的内容完整：分段下载预分配后中断会留下满尺寸空洞文件，
      // 不能仅凭大小把它当成下载完成直接改名，统一丢弃重下。
      else reusable = false;
      if (reusable) {
        await fsp.rename(tmpPath, dest);
        if (onProgress) onProgress(stTmp0.size, stTmp0.size);
        return { cached: false, bytes: stTmp0.size, resumed: true };
      }
      if (size && stTmp0.size === size) await fsp.unlink(tmpPath).catch(() => {});
    }
  }
  // 主地址 + 备用地址（例如 BMCLAPI 跳转到失效节点时自动切回官方源）。
  // 每一轮按顺序把所有地址都试一遍，再进入下一轮退避重试，单个地址挂掉不会卡死整个下载。
  const candidates = [url, ...(fallbackUrls || [])].filter((u, i, a) => u && a.indexOf(u) === i);
  let lastErr;
  let lastExpectedSize = size || 0;
  for (let round = 0; round < Math.max(1, retries); round++) {
    for (const curUrl of candidates) {
      try {
        // 只有「不知道大小」或「大到要走分段」时才先探测：拿到跳转后的最终 CDN 地址并确认 Range。
        // 已知大小的小文件直接单连接下载，省掉每个文件一次多余的探测往返（资源文件尤其明显）。
        throwIfCancelled(signal);
        let effectiveSize = size || 0;
        let targetUrl = curUrl;
        if (!isProxyUrl(curUrl) && (!size || size >= SEG_MIN)) {
          const probe = await probeRemote(curUrl, { signal });
          throwIfCancelled(signal);
          if (probe.ok && probe.ranges) {
            targetUrl = probe.url || curUrl;
            if (!effectiveSize) effectiveSize = probe.total;
            // 已知期望大小与远端实际总长不一致时尽早报错，避免按错误大小分段空跑多轮；
            // 调用方（如更新器）可据此去掉大小提示重新探测一次，从清单 size 写错的场景恢复。
            else if (probe.total && probe.total !== effectiveSize) {
              throw new Error(`size mismatch: 期望 ${effectiveSize}，远端 ${probe.total}`);
            }
          }
        }
        lastExpectedSize = effectiveSize || lastExpectedSize;
        // 上一次尝试留下了未下完的 .tmp：直接走单连接断点续传，不能让分段下载把已有进度清空重下
        const stTmp = await fsp.stat(tmpPath).catch(() => null);
        const hasPartial = !!(stTmp && stTmp.size > 0 && (!effectiveSize || stTmp.size < effectiveSize));
        const canSegment = !hasPartial && effectiveSize >= SEG_MIN && !isProxyUrl(curUrl);
        const bytes = canSegment
          ? await downloadSegmented(targetUrl, dest, effectiveSize, { timeout, onProgress, signal })
          : await downloadOnce(curUrl, dest, { timeout, idleTimeout, size: effectiveSize, onProgress, signal });
        if (effectiveSize && bytes !== effectiveSize) throw new Error(`size mismatch ${bytes}/${effectiveSize}`);
        if (sha256) {
          const h = await sha256File(dest);
          if (h !== sha256) throw new Error('sha256 mismatch');
        } else if (sha1) {
          const h = await sha1File(dest);
          if (h !== sha1) throw new Error('sha1 mismatch');
        }
        if (onProgress) onProgress(bytes, effectiveSize || bytes);
        await removeSegmentMeta(tmpPath);
        return { cached: false, bytes };
      } catch (e) {
        // 只有用户取消才丢弃已下进度；普通 AbortError/超时保留可续传的 .tmp 和分段元数据。
        if (isCancelled(signal) || (e && e.code === 'TASK_CANCELLED')) {
          await fsp.unlink(dest).catch(() => {});
          await fsp.unlink(tmpPath).catch(() => {});
          await removeSegmentMeta(tmpPath);
          if (isCancelled(signal)) throw cancelError();
        }
        lastErr = e;
        await fsp.unlink(dest).catch(() => {});
        // 未下完的 .tmp 保留到下一轮断点续传（更新包这类清单里没有大小的下载也能续传）；
        // 已知总大小时，完整但校验失败/大小异常的文件直接清掉；未知大小时完整残片若无法续传，
        // 下一轮会收到 200 整包覆盖或 416 后清掉重来，最终仍以 SHA-256 校验为准。
        const st = await fsp.stat(tmpPath).catch(() => null);
        const resumable = st && st.size > 0 && (!lastExpectedSize || st.size < lastExpectedSize);
        if (!resumable) {
          await fsp.unlink(tmpPath).catch(() => {});
          await removeSegmentMeta(tmpPath);
        }
      }
    }
    if (round < retries - 1) {
      await sleep(400 * (round + 1));
      throwIfCancelled(signal);
    }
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

/** 给一个共享下载挂接调用方：独立取消只影响自己；所有调用方都取消时才中止底层下载并等待清理 */
function attachDownloadSubscriber(entry, opts = {}) {
  const signal = opts && opts.signal ? opts.signal : null;
  if (signal && signal.aborted) return Promise.reject(cancelError());
  return new Promise((resolve, reject) => {
    const sub = {
      onProgress: typeof opts.onProgress === 'function' ? opts.onProgress : null,
      settled: false,
      onAbort: null,
    };
    const detach = () => {
      if (sub.onAbort && signal) {
        signal.removeEventListener('abort', sub.onAbort);
        sub.onAbort = null;
      }
    };
    const finish = (fn, value) => {
      if (sub.settled) return;
      sub.settled = true;
      detach();
      entry.subscribers.delete(sub);
      fn(value);
    };
    sub.resolve = (value) => finish(resolve, value);
    sub.reject = (err) => finish(reject, err);
    if (signal) {
      sub.onAbort = () => {
        if (sub.settled) return;
        if (entry.state === 'running' && entry.subscribers.size === 1) {
          // 最后一个调用方取消：中止底层下载，并等 .tmp 清理完成后再拒绝，
          // 保持“取消返回时不会遗留临时文件”的调用方语义。
          entry.subscribers.delete(sub);
          entry.state = 'cancelling';
          try {
            entry.controller.abort();
          } catch {}
          entry.jobDone.then(
            () => finish(reject, cancelError()),
            () => finish(reject, cancelError())
          );
          return;
        }
        finish(reject, cancelError());
        // 还有别的调用方：共享任务继续；map 中保留 entry，其他调用方照常等待结果。
      };
      signal.addEventListener('abort', sub.onAbort, { once: true });
    }
    entry.subscribers.add(sub);
  });
}

/**
 * 同一目标路径的并发下载合并为一次任务，避免重复依赖项同时写同一个 .tmp 导致 rename ENOENT。
 * 每个调用方仍保留自己的取消信号与进度回调：单个调用方取消不会中断其他调用方；
 * 只有全部调用方都取消时才真正中止底层下载，并等待旧任务清理完成后再允许同目标重试。
 */
function downloadFile(url, dest, opts = {}) {
  const key = path.resolve(dest);
  const options = opts || {};
  const callerSignal = options.signal || null;
  if (isCancelled(callerSignal)) return Promise.reject(cancelError());
  const running = inflightDownloads.get(key);
  if (running) {
    if (running.state === 'running') {
      // 旧任务已被全局/所属任务取消，但底层清理尚未结束：新任务不能加入这个注定失败的共享任务，
      // 也不能被旧作用域中的已中止控制器误伤，等旧任务清理完再以新作用域重新开始。
      const staleByScope = running.cancelControllers && running.cancelControllers.some((c) => c.signal.aborted);
      if (staleByScope) {
        return running.jobDone.then(
          () => downloadFile(url, dest, opts),
          () => downloadFile(url, dest, opts)
        );
      }
      return attachDownloadSubscriber(running, options);
    }
    return running.jobDone.then(
      () => downloadFile(url, dest, opts),
      () => downloadFile(url, dest, opts)
    );
  }
  let finishJob;
  const entry = {
    key,
    state: 'running',
    controller: new AbortController(),
    cancelControllers: currentCancelControllers(),
    subscribers: new Set(),
    jobDone: new Promise((resolve) => { finishJob = resolve; }),
  };
  inflightDownloads.set(key, entry);
  const callerPromise = attachDownloadSubscriber(entry, options);
  const { signal: _ignoredSignal, onProgress: _ignoredProgress, ...baseOpts } = options;
  const job = downloadFileImpl(url, dest, {
    ...baseOpts,
    signal: entry.controller.signal,
    onProgress: (got, total) => {
      for (const sub of [...entry.subscribers]) {
        if (!sub.onProgress || sub.settled) continue;
        try {
          sub.onProgress(got, total);
        } catch {}
      }
    },
  });
  job.then(
    (result) => {
      const subscribers = [...entry.subscribers];
      entry.subscribers.clear();
      entry.state = 'settled';
      if (inflightDownloads.get(key) === entry) inflightDownloads.delete(key);
      for (const sub of subscribers) sub.resolve(result);
      finishJob();
    },
    (err) => {
      const subscribers = [...entry.subscribers];
      entry.subscribers.clear();
      entry.state = 'settled';
      if (inflightDownloads.get(key) === entry) inflightDownloads.delete(key);
      for (const sub of subscribers) sub.reject(err);
      finishJob();
    }
  );
  return callerPromise;
}

module.exports = {
  fetchJson: withCancelScope(fetchJson),
  fetchText: withCancelScope(fetchText),
  downloadFile: withCancelScope(downloadFile),
  pool: withCancelScope(pool),
  probeRemote: withCancelScope(probeRemote),
  downloadSegmented: withCancelScope(downloadSegmented),
  downloadOnce: withCancelScope(downloadOnce),
  sha1File, sha256File, exists, applyMirror, UA, segmentsFor, blockSizeFor, isProxyUrl, SEG_MIN, DL_IDLE,
  addCancelController, removeCancelController, cancelAllActive, cancelError, isCancelled, throwIfCancelled, reqSignal,
  runInCancelScope,
};

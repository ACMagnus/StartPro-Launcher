'use strict';
/**
 * 单连接下载看门狗离线测试：模拟等响应头卡死、响应体中途断流、慢速但持续有数据、校验失败切备用源。
 * 运行：SPL_DL_IDLE=250 node scripts/net-test.js
 */
process.env.SPL_DL_IDLE = process.env.SPL_DL_IDLE || '250';
process.env.SPL_BLOCK_IDLE = process.env.SPL_BLOCK_IDLE || '400';
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const assert = require('assert');
const net = require('../core/net');

const payload = Buffer.alloc(128 * 1024);
for (let i = 0; i < payload.length; i++) payload[i] = i % 251;
const sha1 = crypto.createHash('sha1').update(payload).digest('hex');
const sha256 = crypto.createHash('sha256').update(payload).digest('hex');

const big = Buffer.alloc(4 * 1024 * 1024);
for (let i = 0; i < big.length; i++) big[i] = (i * 7 + 3) % 251;
const bigSha1 = crypto.createHash('sha1').update(big).digest('hex');
const MB = 1024 * 1024;

async function main() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'spl-net-test-'));
  const counts = {};
  const hits = {};
  const hangingResponses = new Set();
  const timers = new Set();
  const slowRange = (req, res, start, end) => {
    res.writeHead(206, {
      'Content-Length': end - start + 1,
      'Content-Range': `bytes ${start}-${end}/${big.length}`,
      'Accept-Ranges': 'bytes',
      'Content-Type': 'application/octet-stream',
    });
    let off = start;
    const timer = setInterval(() => {
      if (res.destroyed) {
        clearInterval(timer);
        timers.delete(timer);
        return;
      }
      if (off > end) {
        clearInterval(timer);
        timers.delete(timer);
        res.end();
        return;
      }
      const next = Math.min(end + 1, off + 8 * 1024);
      res.write(big.subarray(off, next));
      off = next;
    }, 120); // 1MB 约 15 秒才发完，用来验证失败时不会等其余分块慢慢下完
    timers.add(timer);
    res.on('close', () => { clearInterval(timer); timers.delete(timer); });
  };
  const rangeOf = (req) => {
    const m = /^bytes=(\d+)-(\d+)$/.exec(req.headers.range || '');
    return m ? [Number(m[1]), Number(m[2])] : null;
  };
  const server = http.createServer((req, res) => {
    counts[req.url] = (counts[req.url] || 0) + 1;
    const range = rangeOf(req);
    if (req.url === '/seg-ok') {
      if (range) {
        const [s, e] = range;
        res.writeHead(206, { 'Content-Length': e - s + 1, 'Content-Range': `bytes ${s}-${e}/${big.length}`, 'Accept-Ranges': 'bytes' });
        res.end(big.subarray(s, e + 1));
      } else {
        res.writeHead(200, { 'Content-Length': big.length });
        res.end(big);
      }
      return;
    }
    if (req.url === '/seg-fail-one') {
      if (!range) {
        hits['fail-full'] = (hits['fail-full'] || 0) + 1;
        res.writeHead(200, { 'Content-Length': big.length });
        res.end(big);
        return;
      }
      const [s, e] = range;
      if (s === 0 && e === 0) {
        res.writeHead(206, { 'Content-Length': 1, 'Content-Range': `bytes 0-0/${big.length}`, 'Accept-Ranges': 'bytes' });
        res.end(big.subarray(0, 1));
        return;
      }
      if (s === 2 * MB) {
        res.writeHead(500);
        res.end('range block broken');
        return;
      }
      slowRange(req, res, s, e);
      return;
    }
    if (req.url === '/seg-stall-all') {
      if (!range) {
        hits['stall-full'] = (hits['stall-full'] || 0) + 1;
        res.writeHead(200, { 'Content-Length': big.length });
        res.end(big);
        return;
      }
      const [s, e] = range;
      if (s === 0 && e === 0) {
        res.writeHead(206, { 'Content-Length': 1, 'Content-Range': `bytes 0-0/${big.length}`, 'Accept-Ranges': 'bytes' });
        res.end(big.subarray(0, 1));
        return;
      }
      // 每个分块只发 4KB 就卡住不吐数据
      res.writeHead(206, {
        'Content-Length': e - s + 1,
        'Content-Range': `bytes ${s}-${e}/${big.length}`,
        'Accept-Ranges': 'bytes',
      });
      res.write(big.subarray(s, s + 4096));
      hangingResponses.add(res);
      return;
    }
    if (req.url === '/seg-range-broken') {
      if (!range) {
        hits['broken-full'] = (hits['broken-full'] || 0) + 1;
        res.writeHead(200, { 'Content-Length': big.length });
        res.end(big);
        return;
      }
      const [s, e] = range;
      if (s === 0 && e === 0) {
        res.writeHead(206, { 'Content-Length': 1, 'Content-Range': `bytes 0-0/${big.length}`, 'Accept-Ranges': 'bytes' });
        res.end(big.subarray(0, 1));
        return;
      }
      if (s === MB) {
        // 模拟 CDN 中途忽略 Range：直接回整包 200
        res.writeHead(200, { 'Content-Length': big.length });
        res.end(big);
        return;
      }
      slowRange(req, res, s, e);
      return;
    }
    if (req.url === '/ok') {
      res.writeHead(200, { 'Content-Length': payload.length, 'Content-Type': 'application/octet-stream' });
      res.end(payload);
      return;
    }
    if (req.url === '/stall-headers') {
      hangingResponses.add(res);
      return; // 永远不返回响应头
    }
    if (req.url === '/stall-body-once') {
      if (counts[req.url] === 1) {
        res.writeHead(200, { 'Content-Length': payload.length });
        res.write(payload.subarray(0, 4096)); // 发一点数据后卡死
        hangingResponses.add(res);
        return;
      }
      res.writeHead(200, { 'Content-Length': payload.length });
      res.end(payload);
      return;
    }
    if (req.url === '/slow-stream') {
      res.writeHead(200, { 'Content-Length': payload.length });
      let off = 0;
      const timer = setInterval(() => {
        if (off >= payload.length) {
          clearInterval(timer);
          res.end();
          return;
        }
        res.write(payload.subarray(off, off + 16 * 1024));
        off += 16 * 1024;
      }, 80);
      return;
    }
    if (req.url === '/bad') {
      res.writeHead(200, { 'Content-Length': payload.length });
      res.end(Buffer.alloc(payload.length, 7));
      return;
    }
    if (req.url === '/never') {
      hangingResponses.add(res);
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  let pass = 0;
  const ok = (name, cond) => {
    assert(cond, name);
    pass++;
    console.log('PASS', name);
  };
  const dest = (name) => path.join(tmpRoot, name);

  try {
    // 1. 正常下载 + 校验 + 二次命中缓存
    const p1 = dest('ok.bin');
    const r1 = await net.downloadFile(`${base}/ok`, p1, { sha1, sha256, size: payload.length, retries: 1 });
    ok('正常单连接下载并校验通过', !r1.cached && r1.bytes === payload.length && fs.readFileSync(p1).equals(payload));
    const hitsAfterFirst = counts['/ok'];
    const r2 = await net.downloadFile(`${base}/ok`, p1, { sha1, sha256, size: payload.length, retries: 1 });
    ok('已有且校验一致的文件直接命中缓存', r2.cached && counts['/ok'] === hitsAfterFirst);

    // 2. 响应体发到一半卡死：看门狗中断后自动重试成功
    const p2 = dest('stall-body.bin');
    const t2 = Date.now();
    const r3 = await net.downloadFile(`${base}/stall-body-once`, p2, { sha1, size: payload.length, retries: 2, timeout: 60000 });
    const dt2 = Date.now() - t2;
    ok('响应体中途卡死被看门狗及时中断并重试成功', !r3.cached && fs.readFileSync(p2).equals(payload) && dt2 < 5000);

    // 3. 等响应头一直不返回：快速切到备用源
    const p3 = dest('fallback.bin');
    counts['/ok'] = 0;
    const t3 = Date.now();
    const r4 = await net.downloadFile(`${base}/stall-headers`, p3, {
      sha1, size: payload.length, retries: 1, timeout: 60000, fallbackUrls: [`${base}/ok`],
    });
    const dt3 = Date.now() - t3;
    ok('主源等响应头卡死时快速切换备用源', fs.readFileSync(p3).equals(payload) && counts['/ok'] === 1 && dt3 < 4000);

    // 4. 慢速但持续有数据不误杀（每 80ms 一块，小于 250ms 看门狗）
    const p4 = dest('slow.bin');
    const r5 = await net.downloadFile(`${base}/slow-stream`, p4, { sha1, size: payload.length, retries: 1, idleTimeout: 250 });
    ok('慢速但持续有数据不会被看门狗误杀', fs.readFileSync(p4).equals(payload) && r5.bytes === payload.length);

    // 5. 校验失败自动尝试备用源
    const p5 = dest('checksum.bin');
    counts['/ok'] = 0;
    const r6 = await net.downloadFile(`${base}/bad`, p5, {
      sha1, size: payload.length, retries: 1, fallbackUrls: [`${base}/ok`],
    });
    ok('主源内容校验失败后由备用源补上', fs.readFileSync(p5).equals(payload) && counts['/ok'] === 1);

    // 6. 总超时兜底仍有效
    const p6 = dest('timeout.bin');
    await assert.rejects(
      () => net.downloadFile(`${base}/never`, p6, { size: payload.length, retries: 1, timeout: 150, idleTimeout: 0 }),
      /下载失败/
    );
    ok('关闭看门狗时总超时兜底仍生效', !fs.existsSync(p6) && !fs.existsSync(p6 + '.tmp'));

    // 7. 大文件分段下载正常路径
    const p7 = dest('seg-ok.bin');
    const r7 = await net.downloadFile(`${base}/seg-ok`, p7, { sha1: bigSha1, size: big.length, retries: 1, timeout: 60000 });
    ok('大文件分段下载正常完成并通过校验', !r7.cached && r7.bytes === big.length && fs.readFileSync(p7).equals(big));

    // 8. 某个分块持续 500：重试耗尽后立即叫停其它慢分块并回退单连接，不等整包下完
    const p8 = dest('seg-fail-one.bin');
    const t8 = Date.now();
    const r8 = await net.downloadFile(`${base}/seg-fail-one`, p8, { sha1: bigSha1, size: big.length, retries: 1, timeout: 60000 });
    const dt8 = Date.now() - t8;
    ok('分块持续失败时快速叫停其余分块并回退单连接成功', fs.readFileSync(p8).equals(big) && (hits['fail-full'] || 0) >= 1 && dt8 < 4500);

    // 9. 服务端中途对某个 Range 回 200：立即中止其余分块并回退单连接
    const p9 = dest('seg-range-broken.bin');
    const t9 = Date.now();
    const r9 = await net.downloadFile(`${base}/seg-range-broken`, p9, { sha1: bigSha1, size: big.length, retries: 1, timeout: 60000 });
    const dt9 = Date.now() - t9;
    ok('分段中途遇到不支持 Range 时立即回退单连接成功', fs.readFileSync(p9).equals(big) && (hits['broken-full'] || 0) >= 1 && dt9 < 3000);

    // 10. 所有分块都卡住不吐数据：两次无数据判定后立即回退单连接，不逐个等满 4 轮
    const p10 = dest('seg-stall-all.bin');
    const t10 = Date.now();
    const r10 = await net.downloadFile(`${base}/seg-stall-all`, p10, { sha1: bigSha1, size: big.length, retries: 1, timeout: 60000 });
    const dt10 = Date.now() - t10;
    ok('多个分块同时卡死时快速回退单连接成功', fs.readFileSync(p10).equals(big) && (hits['stall-full'] || 0) >= 1 && dt10 < 2500);

    console.log(`\n下载看门狗与分段回退测试：${pass}/${pass} 通过`);
  } finally {
    for (const t of timers) clearInterval(t);
    for (const res of hangingResponses) {
      try { res.destroy(); } catch {}
    }
    if (server.closeAllConnections) server.closeAllConnections();
    server.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}
main().catch((e) => {
  console.error('FAIL', e && e.stack ? e.stack : e);
  process.exit(1);
});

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
const { spawn } = require('child_process');
const net = require('../core/net');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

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
    const m = /^bytes=(\d+)-(\d*)$/.exec(req.headers.range || '');
    if (!m) return null;
    const start = Number(m[1]);
    const open = m[2] === '';
    return [start, open ? big.length - 1 : Number(m[2]), open];
  };
  const server = http.createServer((req, res) => {
    counts[req.url] = (counts[req.url] || 0) + 1;
    if (req.url === '/same-dest') {
      hits['same-dest'] = (hits['same-dest'] || 0) + 1;
      setTimeout(() => {
        res.writeHead(200, { 'Content-Length': payload.length, 'Content-Type': 'application/octet-stream' });
        res.end(payload);
      }, 150);
      return;
    }
    const range = rangeOf(req);
    if (req.url.startsWith('/resume-proc')) {
      const mode = /mode=fast/.test(req.url) ? 'fast' : 'slow';
      if (range) {
        const [s, e] = range;
        const send = () => {
          if (res.destroyed) return;
          if (mode === 'fast' && !(s === 0 && e === 0)) {
            if (!hits['resume-fast-ranges']) hits['resume-fast-ranges'] = [];
            hits['resume-fast-ranges'].push(req.headers.range);
          }
          res.writeHead(206, {
            'Content-Length': e - s + 1,
            'Content-Range': `bytes ${s}-${e}/${big.length}`,
            'Accept-Ranges': 'bytes',
            'Content-Type': 'application/octet-stream',
          });
          res.end(big.subarray(s, e + 1));
        };
        // 探测与第 0 个分块立即返回；其余分块在 slow 模式延迟 2.5 秒，便于在中途强杀子进程。
        if (mode === 'fast' || s === 0) send();
        else {
          const t = setTimeout(() => { timers.delete(t); send(); }, 2500);
          timers.add(t);
          res.on('close', () => { clearTimeout(t); timers.delete(t); });
        }
      } else {
        res.writeHead(200, { 'Content-Length': big.length, 'Accept-Ranges': 'bytes' });
        res.end(big);
      }
      return;
    }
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
      const [s, e, open] = range;
      if (s === 0 && e === 0) {
        res.writeHead(206, { 'Content-Length': 1, 'Content-Range': `bytes 0-0/${big.length}`, 'Accept-Ranges': 'bytes' });
        res.end(big.subarray(0, 1));
        return;
      }
      // 单连接续传（bytes=偏移-）：直接把剩余部分快速发完，并记录续传起点
      if (open && s > 0) {
        hits['fail-resume-start'] = s;
        res.writeHead(206, { 'Content-Length': big.length - s, 'Content-Range': `bytes ${s}-${big.length - 1}/${big.length}`, 'Accept-Ranges': 'bytes' });
        res.end(big.subarray(s));
        return;
      }
      if (s === 0 && e === MB - 1) {
        res.writeHead(206, { 'Content-Length': MB, 'Content-Range': `bytes 0-${MB - 1}/${big.length}`, 'Accept-Ranges': 'bytes' });
        res.end(big.subarray(0, MB));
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
    if (req.url === '/seg-resume-ignored') {
      if (!range) {
        hits['ignored-full'] = (hits['ignored-full'] || 0) + 1;
        res.writeHead(200, { 'Content-Length': big.length });
        res.end(big);
        return;
      }
      const [s, e, open] = range;
      if (s === 0 && e === 0) {
        res.writeHead(206, { 'Content-Length': 1, 'Content-Range': `bytes 0-0/${big.length}`, 'Accept-Ranges': 'bytes' });
        res.end(big.subarray(0, 1));
        return;
      }
      if (s === 0 && e === MB - 1) {
        res.writeHead(206, { 'Content-Length': MB, 'Content-Range': `bytes 0-${MB - 1}/${big.length}`, 'Accept-Ranges': 'bytes' });
        res.end(big.subarray(0, MB));
        return;
      }
      // 对带 Range 的续传请求也回 200 整包，模拟服务端忽略 Range：downloadOnce 必须从头覆盖而不是追加
      if (open && s > 0) {
        hits['ignored-resume-start'] = s;
        res.writeHead(200, { 'Content-Length': big.length });
        res.end(big);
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
      const [s, e, open] = range;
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
      const [s, e, open] = range;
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
    if (req.url === '/need-identity') {
      if ((req.headers['accept-encoding'] || '').trim().toLowerCase() !== 'identity') {
        hits['identity-bad'] = (hits['identity-bad'] || 0) + 1;
        res.writeHead(415);
        res.end('identity required');
        return;
      }
      res.writeHead(200, { 'Content-Length': payload.length, 'Content-Type': 'application/octet-stream' });
      res.end(payload);
      return;
    }
    if (req.url === '/ok') {
      res.writeHead(200, { 'Content-Length': payload.length, 'Content-Type': 'application/octet-stream' });
      res.end(payload);
      return;
    }
    if (req.url === '/stall-body-resume-once') {
      if (counts[req.url] === 1) {
        res.writeHead(200, { 'Content-Length': payload.length });
        res.write(payload.subarray(0, 65536)); // 先发一半再卡死
        hangingResponses.add(res);
        return;
      }
      hits['retry-resume-range'] = req.headers.range || '';
      if (req.headers.range === 'bytes=65536-') {
        res.writeHead(206, { 'Content-Length': payload.length - 65536, 'Content-Range': `bytes 65536-${payload.length - 1}/${payload.length}`, 'Accept-Ranges': 'bytes' });
        res.end(payload.subarray(65536));
      } else {
        res.writeHead(200, { 'Content-Length': payload.length });
        res.end(payload);
      }
      return;
    }
    if (req.url === '/range-416-once') {
      if (counts[req.url] === 1) {
        res.writeHead(200, { 'Content-Length': payload.length });
        res.write(payload.subarray(0, 4096));
        hangingResponses.add(res);
        return;
      }
      if (req.headers.range === 'bytes=4096-') {
        hits['416-range'] = req.headers.range;
        res.writeHead(416, { 'Content-Range': `bytes */${payload.length}` });
        res.end();
        return;
      }
      res.writeHead(200, { 'Content-Length': payload.length });
      res.end(payload);
      return;
    }
    if (req.url === '/unknown-size-resume') {
      if (counts[req.url] === 1) {
        // 探测请求不返回 206，让 downloadFile 保持“总大小未知”的状态
        res.writeHead(200, { 'Content-Length': payload.length });
        res.end(payload);
        return;
      }
      if (counts[req.url] === 2) {
        res.writeHead(200, { 'Content-Length': payload.length });
        res.write(payload.subarray(0, 65536));
        hangingResponses.add(res);
        return;
      }
      hits['unknown-resume-range'] = req.headers.range || '';
      if (req.headers.range === 'bytes=65536-') {
        res.writeHead(206, { 'Content-Length': payload.length - 65536, 'Content-Range': `bytes 65536-${payload.length - 1}/${payload.length}`, 'Accept-Ranges': 'bytes' });
        res.end(payload.subarray(65536));
      } else {
        res.writeHead(200, { 'Content-Length': payload.length });
        res.end(payload);
      }
      return;
    }
    if (req.url === '/bad-content-range-once') {
      if (counts[req.url] === 1) {
        res.writeHead(200, { 'Content-Length': payload.length });
        res.write(payload.subarray(0, 4096));
        hangingResponses.add(res);
        return;
      }
      if (counts[req.url] === 2) {
        // 续传时错误地从 0 返回 206：客户端必须识别并拒绝追加，否则文件会损坏
        res.writeHead(206, { 'Content-Length': payload.length, 'Content-Range': `bytes 0-${payload.length - 1}/${payload.length}`, 'Accept-Ranges': 'bytes' });
        res.end(payload);
        return;
      }
      if (req.headers.range === 'bytes=4096-') {
        res.writeHead(206, { 'Content-Length': payload.length - 4096, 'Content-Range': `bytes 4096-${payload.length - 1}/${payload.length}`, 'Accept-Ranges': 'bytes' });
        res.end(payload.subarray(4096));
      } else {
        res.writeHead(200, { 'Content-Length': payload.length });
        res.end(payload);
      }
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

    // 1.5 单连接下载必须要求不压缩传输：部分 CDN 的 gzip 解压会打乱 content-length、进度与断点偏移
    const p1e = dest('identity.bin');
    counts['/need-identity'] = 0;
    hits['identity-bad'] = 0;
    const r1e = await net.downloadFile(`${base}/need-identity`, p1e, { sha1, size: payload.length, retries: 1 });
    ok('单连接下载发送 Accept-Encoding: identity 避免压缩传输',
      fs.readFileSync(p1e).equals(payload) && r1e.bytes === payload.length && counts['/need-identity'] === 1 && hits['identity-bad'] === 0);

    // 1.6 改名落盘前被强杀留下的完整 .tmp：校验通过直接复用；校验失败才重新下载
    const p1f = dest('full-tmp-known.bin');
    fs.writeFileSync(p1f + '.tmp', payload);
    counts['/ok'] = 0;
    const r1f = await net.downloadFile(`${base}/ok`, p1f, { sha1, sha256, size: payload.length, retries: 1 });
    ok('已知大小的完整 .tmp 校验通过后直接改名复用，不再重下',
      r1f.resumed === true && r1f.bytes === payload.length && counts['/ok'] === 0
        && fs.readFileSync(p1f).equals(payload) && !fs.existsSync(p1f + '.tmp'));

    const p1u = dest('full-tmp-unknown.bin');
    fs.writeFileSync(p1u + '.tmp', payload);
    counts['/ok'] = 0;
    const r1u = await net.downloadFile(`${base}/ok`, p1u, { sha256, retries: 1 });
    ok('未知大小的完整 .tmp 通过 SHA-256 校验后也能直接复用',
      r1u.resumed === true && r1u.bytes === payload.length && counts['/ok'] === 0
        && fs.readFileSync(p1u).equals(payload) && !fs.existsSync(p1u + '.tmp'));

    const p1w = dest('stale-full-tmp.bin');
    fs.writeFileSync(p1w + '.tmp', Buffer.alloc(payload.length, 9));
    counts['/ok'] = 0;
    const r1w = await net.downloadFile(`${base}/ok`, p1w, { sha1, sha256, size: payload.length, retries: 1 });
    ok('完整 .tmp 校验失败时丢弃并重新下载',
      !r1w.resumed && counts['/ok'] === 1 && fs.readFileSync(p1w).equals(payload) && !fs.existsSync(p1w + '.tmp'));

    // 1.6.1 没有校验值的同尺寸 .tmp 可能是分段预分配中断留下的空洞文件，不能当作已完整下载
    const p1n = dest('orphan-full-tmp-no-hash.bin');
    fs.rmSync(p1n, { force: true });
    fs.writeFileSync(p1n + '.tmp', Buffer.alloc(payload.length, 9));
    counts['/ok'] = 0;
    const r1n = await net.downloadFile(`${base}/ok`, p1n, { size: payload.length, retries: 1 });
    ok('无校验值的同尺寸残留 .tmp 被丢弃并重新下载，不把损坏内容当完成文件',
      !r1n.resumed && !r1n.cached && counts['/ok'] === 1
        && fs.readFileSync(p1n).equals(payload) && !fs.existsSync(p1n + '.tmp'));

    const p1c = dest('cached-clean.bin');
    fs.writeFileSync(p1c, payload);
    fs.writeFileSync(p1c + '.tmp', 'garbage');
    fs.writeFileSync(p1c + '.tmp.json', '{}');
    counts['/ok'] = 0;
    const r1c = await net.downloadFile(`${base}/ok`, p1c, { sha1, size: payload.length, retries: 1 });
    ok('命中完整目标文件时清理遗留的 .tmp / .tmp.json',
      r1c.cached === true && counts['/ok'] === 0 && !fs.existsSync(p1c + '.tmp') && !fs.existsSync(p1c + '.tmp.json'));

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

    // 4.5 downloadFile 必须把调用方的 idleTimeout/timeout 透传到底层下载
    const p4idle = dest('opts-idle.bin');
    await assert.rejects(
      () => net.downloadFile(`${base}/slow-stream`, p4idle, { sha1, size: payload.length, retries: 1, timeout: 60000, idleTimeout: 30 }),
      /下载失败/
    );
    ok('downloadFile 透传调用方指定的 idleTimeout（30ms 看门狗优先生效）', !fs.existsSync(p4idle));
    const p4timeout = dest('opts-timeout.bin');
    const t4timeout = Date.now();
    await assert.rejects(
      () => net.downloadFile(`${base}/never`, p4timeout, { size: payload.length, retries: 1, timeout: 100, idleTimeout: 0 }),
      /下载失败/
    );
    ok('downloadFile 透传调用方指定的总超时 timeout', Date.now() - t4timeout < 1200 && !fs.existsSync(p4timeout) && !fs.existsSync(p4timeout + '.tmp.json'));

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

    // 6.5 单连接中途卡死重试：保留 .tmp 并在下一轮带 Range 从断点续传
    const p65 = dest('retry-resume.bin');
    const r65 = await net.downloadFile(`${base}/stall-body-resume-once`, p65, { sha1, size: payload.length, retries: 2, timeout: 60000 });
    ok('单连接卡死重试时保留临时文件并从断点续传', fs.readFileSync(p65).equals(payload) && hits['retry-resume-range'] === 'bytes=65536-');

    // 6.6 续传响应 Content-Range 起点错误：拒绝追加，保留已下前缀并继续重试
    const p66 = dest('bad-content-range.bin');
    const r66 = await net.downloadFile(`${base}/bad-content-range-once`, p66, { sha1, size: payload.length, retries: 3, timeout: 60000 });
    ok('续传响应起点错误时拒绝追加并最终重新续传成功', fs.readFileSync(p66).equals(payload) && counts['/bad-content-range-once'] === 3);

    // 6.7 未知总大小（如更新清单未提供 size）：中途卡死后同样保留 .tmp 并带 Range 续传
    const p67 = dest('unknown-size-resume.bin');
    const r67 = await net.downloadFile(`${base}/unknown-size-resume`, p67, { sha1, retries: 2, timeout: 60000 });
    ok('总大小未知时单连接卡死重试也能从断点续传', fs.readFileSync(p67).equals(payload) && hits['unknown-resume-range'] === 'bytes=65536-');

    // 6.8 续传返回 416（残片失效）：自动丢弃残片并从 0 重新下载
    const p68 = dest('range-416.bin');
    const r68 = await net.downloadFile(`${base}/range-416-once`, p68, { sha1, size: payload.length, retries: 2, timeout: 60000 });
    ok('续传遇到 416 时丢弃失效残片并从头下载成功', fs.readFileSync(p68).equals(payload) && hits['416-range'] === 'bytes=4096-');

    // 7. 大文件分段下载正常路径
    const p7 = dest('seg-ok.bin');
    const r7 = await net.downloadFile(`${base}/seg-ok`, p7, { sha1: bigSha1, size: big.length, retries: 1, timeout: 60000 });
    ok('大文件分段下载正常完成并通过校验', !r7.cached && r7.bytes === big.length && fs.readFileSync(p7).equals(big));

    // 8. 某个分块持续 500：重试耗尽后立即叫停其它慢分块并回退单连接，不等整包下完
    const p8 = dest('seg-fail-one.bin');
    const t8 = Date.now();
    const r8 = await net.downloadFile(`${base}/seg-fail-one`, p8, { sha1: bigSha1, size: big.length, retries: 1, timeout: 60000 });
    const dt8 = Date.now() - t8;
    ok('分块持续失败时快速叫停其余分块并回退单连接成功', fs.readFileSync(p8).equals(big) && ((hits['fail-full'] || 0) >= 1 || hits['fail-resume-start'] === MB) && dt8 < 4500);
    ok('回退单连接时复用已完成的第 0 个分块并从 1MB 偏移续传', hits['fail-resume-start'] === MB && (hits['fail-full'] || 0) === 0);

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

    // 11. 续传时服务端忽略 Range 返回 200 整包：必须从头覆盖，不能把整包追加在旧前缀后面
    const p11 = dest('seg-resume-ignored.bin');
    const r11 = await net.downloadFile(`${base}/seg-resume-ignored`, p11, { sha1: bigSha1, size: big.length, retries: 1, timeout: 60000 });
    ok('续传请求被服务端忽略 Range 时自动从头覆盖且校验一致', fs.readFileSync(p11).equals(big) && hits['ignored-resume-start'] === MB);

    // 12. 同一目标并发下载（真实元数据里存在重复依赖库条目）：合并为一次请求，不能互相踩 .tmp
    const p12 = dest('same-dest.bin');
    const [r12a, r12b] = await Promise.all([
      net.downloadFile(`${base}/same-dest`, p12, { sha1, size: payload.length, retries: 1, timeout: 60000 }),
      net.downloadFile(`${base}/same-dest`, p12, { sha1, size: payload.length, retries: 1, timeout: 60000 }),
    ]);
    ok('同一目标并发下载合并为一次请求且结果正确', fs.readFileSync(p12).equals(payload) && r12a.bytes === payload.length && r12b.bytes === payload.length && hits['same-dest'] === 1);

    // 13. 分段下载跨进程续传：子进程下完第 0 个 1MB 分块后被强杀，下一进程校验分块哈希并只补下剩余 3 块。
    // 同时验证已完成分块被篡改时能够识别并重新下载（块哈希校验有效）。
    const p13 = dest('resume-proc-corrupt.bin');
    const p13b = dest('resume-proc-valid.bin');
    const childScript = path.join(tmpRoot, 'resume-child.js');
    fs.writeFileSync(
      childScript,
      `const net=require(${JSON.stringify(path.resolve(__dirname, '../core/net.js'))});` +
      `net.downloadFile(process.argv[2], process.argv[3], { size: ${big.length}, retries: 1, timeout: 60000 })` +
      `.then(() => process.exit(0)).catch(e => { console.error(e && e.message); process.exit(1); });`
    );
    const child = spawn(process.execPath, [childScript, `${base}/resume-proc?mode=slow`, p13], {
      env: { ...process.env, SPL_BLOCK_IDLE: '5000', SPL_DL_IDLE: '5000' },
      stdio: 'ignore',
    });
    const metaFile = p13 + '.tmp.json';
    let childMeta = null;
    const waitMeta = Date.now() + 8000;
    while (Date.now() < waitMeta) {
      try {
        childMeta = JSON.parse(fs.readFileSync(metaFile, 'utf8'));
        if (childMeta.done && childMeta.done[0] === 1) break;
      } catch {}
      await new Promise((r) => setTimeout(r, 30));
    }
    const childExited = new Promise((r) => child.once('exit', r));
    if (child.exitCode === null) child.kill('SIGKILL');
    await childExited;
    const killedMidway = !!(childMeta && childMeta.done && childMeta.done[0] === 1 && childMeta.done.filter(Boolean).length === 1 && fs.existsSync(p13 + '.tmp'));
    ok('分段下载中途写入了可恢复的进度元数据（第 0 块完成、其余未完成）', killedMidway);
    fs.copyFileSync(p13 + '.tmp', p13b + '.tmp');
    fs.copyFileSync(metaFile, p13b + '.tmp.json');
    // 篡改 p13 临时文件第 0 块中的一个字节，模拟断电/坏块
    const badFd = fs.openSync(p13 + '.tmp', 'r+');
    fs.writeSync(badFd, Buffer.from([255, 0]), 0, 2, 100);
    fs.closeSync(badFd);

    hits['resume-fast-ranges'] = [];
    const r13 = await net.downloadFile(`${base}/resume-proc?mode=fast`, p13, { sha1: bigSha1, size: big.length, retries: 1, timeout: 60000 });
    const corruptRanges = hits['resume-fast-ranges'].slice();
    ok(
      '已完成分块被篡改时校验哈希失败并重新下载该块，最终文件一致',
      fs.readFileSync(p13).equals(big) && corruptRanges.includes(`bytes=0-${MB - 1}`) && corruptRanges.length === 4
        && !fs.existsSync(p13 + '.tmp') && !fs.existsSync(metaFile)
    );

    hits['resume-fast-ranges'] = [];
    const r13b = await net.downloadFile(`${base}/resume-proc?mode=fast`, p13b, { sha1: bigSha1, size: big.length, retries: 1, timeout: 60000 });
    const validRanges = hits['resume-fast-ranges'].slice();
    ok(
      '进程被强杀后下一进程复用校验通过的已完成分块，只请求剩余 3 个分块',
      !r13b.cached && fs.readFileSync(p13b).equals(big) && validRanges.length === 3
        && !validRanges.some((r) => r.startsWith('bytes=0-'))
        && validRanges.includes(`bytes=${MB}-${2 * MB - 1}`)
        && !fs.existsSync(p13b + '.tmp') && !fs.existsSync(p13b + '.tmp.json')
    );


    // 14. 独立 AbortSignal 取消单连接下载：立即中止并清理临时文件，且不影响同时进行的其他下载
    const ac14 = new AbortController();
    const p14 = dest('signal-single.bin');
    const p14ok = dest('signal-ok.bin');
    let e14 = null;
    const dl14 = net.downloadFile(`${base}/slow-stream`, p14, {
      sha1, size: payload.length, retries: 3, timeout: 60000, idleTimeout: 5000, signal: ac14.signal,
    }).catch((e) => { e14 = e; });
    const otherDownload = net.downloadFile(`${base}/ok`, p14ok, {
      sha1, size: payload.length, retries: 1, timeout: 60000, signal: new AbortController().signal,
    });
    await sleep(140);
    const t14 = Date.now();
    ac14.abort();
    await dl14;
    const dt14 = Date.now() - t14;
    const r14ok = await otherDownload;
    ok(
      '独立取消信号立即中止单连接下载并清理 .tmp，不误伤其他下载',
      !!e14 && e14.code === 'TASK_CANCELLED' && dt14 < 1500 && !fs.existsSync(p14) && !fs.existsSync(p14 + '.tmp')
        && r14ok.bytes === payload.length && fs.readFileSync(p14ok).equals(payload) && !net.isCancelled()
    );

    // 15. 独立 AbortSignal 取消分段下载：中止所有分块、清理 .tmp 与分段元数据且不触发重试
    const ac15 = new AbortController();
    const p15 = dest('signal-seg.bin');
    const slowHitsBefore = counts['/resume-proc?mode=slow'] || 0;
    let e15 = null;
    const t15 = Date.now();
    const dl15 = net.downloadFile(`${base}/resume-proc?mode=slow`, p15, {
      sha1: bigSha1, size: big.length, retries: 3, timeout: 60000, signal: ac15.signal,
    }).catch((e) => { e15 = e; });
    await sleep(180);
    ac15.abort();
    await dl15;
    const dt15 = Date.now() - t15;
    ok(
      '独立取消信号立即中止分段下载并清理 .tmp/元数据',
      !!e15 && e15.code === 'TASK_CANCELLED' && dt15 < 1800 && !fs.existsSync(p15) && !fs.existsSync(p15 + '.tmp')
        && !fs.existsSync(p15 + '.tmp.json') && (counts['/resume-proc?mode=slow'] || 0) - slowHitsBefore <= 5 && !net.isCancelled()
    );

    // 16. fetchJson 支持独立取消信号（Java 元数据/清单请求可随启动取消立即结束）
    const ac16 = new AbortController();
    let e16 = null;
    const t16 = Date.now();
    const req16 = net.fetchJson(`${base}/never`, { timeout: 60000, retries: 3, signal: ac16.signal }).catch((e) => { e16 = e; });
    await sleep(80);
    ac16.abort();
    await req16;
    ok('fetchJson 收到独立取消信号立即返回 TASK_CANCELLED 且不重试', !!e16 && e16.code === 'TASK_CANCELLED' && Date.now() - t16 < 1500 && !net.isCancelled());

    // 17. 原有全局任务取消仍然有效（makeTask/cancelAllActive 旧路径）
    const gc17 = new AbortController();
    net.addCancelController(gc17);
    const p17 = dest('global-cancel.bin');
    let e17 = null;
    const dl17 = net.downloadFile(`${base}/slow-stream`, p17, {
      sha1, size: payload.length, retries: 3, timeout: 60000, idleTimeout: 5000,
    }).catch((e) => { e17 = e; });
    await sleep(100);
    const t17 = Date.now();
    net.cancelAllActive();
    await dl17;
    net.removeCancelController(gc17);
    ok(
      '全局任务取消依然立即中止下载，移除控制器后新请求恢复正常',
      !!e17 && e17.code === 'TASK_CANCELLED' && Date.now() - t17 < 1500 && !fs.existsSync(p17) && !fs.existsSync(p17 + '.tmp')
        && !net.isCancelled()
    );
    const p17b = dest('after-global-cancel.bin');
    const r17b = await net.downloadFile(`${base}/ok`, p17b, { sha1, size: payload.length, retries: 1 });
    ok('全局取消清理后下一次下载正常完成', r17b.bytes === payload.length && fs.readFileSync(p17b).equals(payload));

    // 18. 同目标合并下载：后到调用方自己的取消信号只结束它自己，不中断共享下载和第一个调用方
    const p18 = dest('coalesce-second-cancel.bin');
    const slow18Before = counts['/slow-stream'] || 0;
    const ac18a = new AbortController();
    const ac18b = new AbortController();
    let prog18a = 0;
    let prog18bAfterCancel = -1;
    const dl18a = net.downloadFile(`${base}/slow-stream`, p18, {
      sha1, size: payload.length, retries: 1, timeout: 60000, idleTimeout: 5000, signal: ac18a.signal,
      onProgress: () => prog18a++,
    });
    const dl18b = net.downloadFile(`${base}/slow-stream`, p18, {
      sha1, size: payload.length, retries: 1, timeout: 60000, idleTimeout: 5000, signal: ac18b.signal,
      onProgress: () => { if (!ac18b.signal.aborted) prog18bAfterCancel++; },
    }).catch((e) => e);
    await sleep(120);
    const t18 = Date.now();
    ac18b.abort();
    const e18b = await dl18b;
    const dt18 = Date.now() - t18;
    await sleep(100);
    const prog18bSnapshot = prog18bAfterCancel;
    await sleep(120);
    const r18a = await dl18a;
    ok(
      '合并下载中后到调用方取消只拒绝自身，不中断共享下载',
      !!e18b && e18b.code === 'TASK_CANCELLED' && dt18 < 1200 && prog18a > 0 && prog18bSnapshot === prog18bAfterCancel
        && r18a.bytes === payload.length && fs.readFileSync(p18).equals(payload)
        && (counts['/slow-stream'] || 0) - slow18Before === 1 && !fs.existsSync(p18 + '.tmp')
    );

    // 19. 同目标合并下载：第一个调用方取消、第二个没有信号时，共享任务继续给第二个完成
    const p19 = dest('coalesce-first-cancel.bin');
    const slow19Before = counts['/slow-stream'] || 0;
    const ac19a = new AbortController();
    const dl19a = net.downloadFile(`${base}/slow-stream`, p19, {
      sha1, size: payload.length, retries: 1, timeout: 60000, idleTimeout: 5000, signal: ac19a.signal,
    }).catch((e) => e);
    const dl19b = net.downloadFile(`${base}/slow-stream`, p19, {
      sha1, size: payload.length, retries: 1, timeout: 60000, idleTimeout: 5000,
    });
    await sleep(140);
    ac19a.abort();
    const e19a = await dl19a;
    const r19b = await dl19b;
    ok(
      '合并下载中首个调用方取消不会中断其他调用方',
      !!e19a && e19a.code === 'TASK_CANCELLED' && r19b.bytes === payload.length && fs.readFileSync(p19).equals(payload)
        && (counts['/slow-stream'] || 0) - slow19Before === 1 && !fs.existsSync(p19 + '.tmp')
    );

    // 20. 同目标合并下载：全部调用方取消才中止底层任务；紧接着的新下载等待旧清理完成后可正常开始
    const p20 = dest('coalesce-all-cancel.bin');
    const slow20Before = counts['/slow-stream'] || 0;
    const ac20a = new AbortController();
    const ac20b = new AbortController();
    const dl20a = net.downloadFile(`${base}/slow-stream`, p20, {
      sha1, size: payload.length, retries: 1, timeout: 60000, idleTimeout: 5000, signal: ac20a.signal,
    }).catch((e) => e);
    const dl20b = net.downloadFile(`${base}/slow-stream`, p20, {
      sha1, size: payload.length, retries: 1, timeout: 60000, idleTimeout: 5000, signal: ac20b.signal,
    }).catch((e) => e);
    await sleep(120);
    const t20 = Date.now();
    ac20a.abort();
    ac20b.abort();
    const [e20a, e20b] = await Promise.all([dl20a, dl20b]);
    const r20 = await net.downloadFile(`${base}/ok`, p20, { sha1, size: payload.length, retries: 1 });
    const dt20 = Date.now() - t20;
    ok(
      '合并下载全部调用方取消时中止底层任务并清理，紧接着的重试正常完成',
      !!e20a && e20a.code === 'TASK_CANCELLED' && !!e20b && e20b.code === 'TASK_CANCELLED' && dt20 < 2000
        && r20.bytes === payload.length && fs.readFileSync(p20).equals(payload)
        && (counts['/slow-stream'] || 0) - slow20Before === 1 && !fs.existsSync(p20 + '.tmp') && !fs.existsSync(p20 + '.tmp.json')
    );

    // 21. 带着已中止信号加入正在进行的同目标下载：立即拒绝该调用方，不干扰已运行的共享任务
    const p21 = dest('coalesce-pre-aborted.bin');
    const slow21Before = counts['/slow-stream'] || 0;
    const dl21a = net.downloadFile(`${base}/slow-stream`, p21, {
      sha1, size: payload.length, retries: 1, timeout: 60000, idleTimeout: 5000,
    });
    await sleep(80);
    const ac21pre = new AbortController();
    ac21pre.abort();
    const e21pre = await net.downloadFile(`${base}/slow-stream`, p21, {
      sha1, size: payload.length, retries: 1, timeout: 60000, signal: ac21pre.signal,
    }).catch((e) => e);
    const r21 = await dl21a;
    ok(
      '已取消的调用方加入同目标下载立即返回 TASK_CANCELLED 且不干扰原任务',
      !!e21pre && e21pre.code === 'TASK_CANCELLED' && r21.bytes === payload.length
        && fs.readFileSync(p21).equals(payload) && (counts['/slow-stream'] || 0) - slow21Before === 1
    );

    // 22. cancelAllActive 立即移除已中止控制器：旧下载仍被取消并清理，紧接着的新下载不被误伤
    const gc22 = new AbortController();
    net.addCancelController(gc22);
    const p22old = dest('global-cancel-old.bin');
    const p22new = dest('global-cancel-new.bin');
    const slow22Before = counts['/slow-stream'] || 0;
    let e22old = null;
    const dl22old = net.downloadFile(`${base}/slow-stream`, p22old, {
      sha1, size: payload.length, retries: 1, timeout: 60000, idleTimeout: 5000,
    }).catch((e) => { e22old = e; });
    await sleep(100);
    const t22 = Date.now();
    const had22 = net.cancelAllActive();
    const immediatelyClean22 = net.isCancelled() === false;
    let e22new = null;
    const r22new = await net.downloadFile(`${base}/ok`, p22new, {
      sha1, size: payload.length, retries: 1, timeout: 60000,
    }).catch((e) => { e22new = e; return null; });
    await dl22old;
    const dt22 = Date.now() - t22;
    ok(
      '全局取消立即移除已中止控制器，旧下载仍被中止并清理，紧接着的新下载不被误取消',
      had22 === true && immediatelyClean22 && !!e22old && e22old.code === 'TASK_CANCELLED'
        && !!r22new && !e22new && r22new.bytes === payload.length && fs.readFileSync(p22new).equals(payload)
        && dt22 < 2000 && !fs.existsSync(p22old) && !fs.existsSync(p22old + '.tmp') && !fs.existsSync(p22old + '.tmp.json')
        && (counts['/slow-stream'] || 0) - slow22Before === 1 && !net.isCancelled()
    );

    // 23. 同目标旧共享下载已被全局取消但尚未清理完：紧接着的新任务等待清理后重新下载成功
    const gc23 = new AbortController();
    net.addCancelController(gc23);
    const p23 = dest('global-cancel-coalesce.bin');
    const slow23Before = counts['/slow-stream'] || 0;
    let e23old = null;
    const dl23old = net.downloadFile(`${base}/slow-stream`, p23, {
      sha1, size: payload.length, retries: 1, timeout: 60000, idleTimeout: 5000,
    }).catch((e) => { e23old = e; });
    await sleep(110);
    const t23 = Date.now();
    net.cancelAllActive();
    let e23new = null;
    const r23new = await net.downloadFile(`${base}/ok`, p23, {
      sha1, size: payload.length, retries: 1, timeout: 60000,
    }).catch((e) => { e23new = e; return null; });
    await dl23old;
    ok(
      '旧共享下载因全局取消正在清理时，新任务不会加入旧任务，而是等待后重新下载成功',
      !!e23old && e23old.code === 'TASK_CANCELLED' && !!r23new && !e23new && r23new.bytes === payload.length
        && fs.readFileSync(p23).equals(payload) && Date.now() - t23 < 2000
        && (counts['/slow-stream'] || 0) - slow23Before === 1
        && !fs.existsSync(p23 + '.tmp') && !fs.existsSync(p23 + '.tmp.json') && !net.isCancelled()
    );

    // 24. 取消作用域隔离：旧作用域内后续网络调用仍识别已取消，外部新调用照常开始
    const p24old = dest('scope-cancel-old.bin');
    const p24new = dest('scope-cancel-new.bin');
    let scope24Result = null;
    let scope24CancelAt = 0;
    const scope24Done = net.runInCancelScope(async () => {
      const gc24 = new AbortController();
      net.addCancelController(gc24);
      const oldReq = net.downloadFile(`${base}/slow-stream`, p24old, {
        sha1, size: payload.length, retries: 1, timeout: 60000, idleTimeout: 5000,
      }).catch((e) => e);
      await sleep(100);
      scope24CancelAt = Date.now();
      net.cancelAllActive();
      const inScopeAfterCancel = await net.fetchJson(`${base}/ok`, { retries: 1, timeout: 5000 }).then(() => null, (e) => e);
      const oldErr = await oldReq;
      scope24Result = { inScopeAfterCancel, oldErr };
    });
    // 等旧作用域触发全局取消后，立即在外部（新作用域）发起下载
    const wait24 = Date.now() + 3000;
    while (!scope24CancelAt && Date.now() < wait24) await sleep(5);
    let e24new = null;
    const r24new = await net.downloadFile(`${base}/ok`, p24new, {
      sha1, size: payload.length, retries: 1, timeout: 60000,
    }).catch((e) => { e24new = e; return null; });
    await scope24Done;
    ok(
      '旧取消作用域内后续调用继续返回 TASK_CANCELLED，新作用域下载不受影响',
      !!scope24Result && !!scope24Result.inScopeAfterCancel && scope24Result.inScopeAfterCancel.code === 'TASK_CANCELLED'
        && !!scope24Result.oldErr && scope24Result.oldErr.code === 'TASK_CANCELLED'
        && !!r24new && !e24new && r24new.bytes === payload.length && fs.readFileSync(p24new).equals(payload)
        && !fs.existsSync(p24old) && !fs.existsSync(p24old + '.tmp') && !net.isCancelled()
    );

    // 16. 已知期望大小与 Range 探测到的远端总长不一致：立即报 size mismatch，不按错误大小空跑分段
    const pSizeMismatch = dest('size-mismatch-probe.bin');
    const cSizeMismatchBefore = counts['/seg-ok'] || 0;
    let eSizeMismatch = null;
    try {
      await net.downloadFile(`${base}/seg-ok`, pSizeMismatch, { sha1: bigSha1, size: big.length + 10, retries: 1, timeout: 60000 });
    } catch (e) { eSizeMismatch = e; }
    ok('期望大小与远端总长不一致时探测阶段立即报错且不生成文件',
      !!eSizeMismatch && /size mismatch/.test(eSizeMismatch.message) && (counts['/seg-ok'] || 0) - cSizeMismatchBefore === 1
        && !fs.existsSync(pSizeMismatch) && !fs.existsSync(pSizeMismatch + '.tmp'));

    // 25. 无响应体响应走 arrayBuffer 落盘：不能因提前创建并销毁写流，被异步 open 截断导致校验失败重下
    const realFetch = global.fetch;
    let bodylessHits = 0;
    global.fetch = async () => {
      bodylessHits++;
      return {
        ok: true, status: 200, url: '', headers: { get: () => null }, body: null,
        arrayBuffer: async () => Buffer.from(payload),
      };
    };
    let bodylessOk = true;
    try {
      for (let i = 0; i < 120; i++) {
        bodylessHits = 0;
        const p = dest(`bodyless-${i}.bin`);
        const r = await net.downloadFile(`https://bodyless.example/${i}`, p, { sha1, size: payload.length, retries: 1, timeout: 6000 });
        if (bodylessHits !== 1 || !r || r.bytes !== payload.length || !fs.readFileSync(p).equals(payload)) { bodylessOk = false; break; }
      }
    } finally {
      global.fetch = realFetch;
    }
    ok('无响应体下载只请求一次且落盘通过校验，不被异步写流截断触发重下', bodylessOk);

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

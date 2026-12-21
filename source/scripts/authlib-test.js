'use strict';
/**
 * authlib-injector 下载与取消回归（本地 HTTP 服务 + 替换全局 fetch 提供元数据）：
 * - 元数据版本与 SHA-256 校验、下载缓存、二次调用不重复请求
 * - 下载中取消会立即中止并清理临时文件
 * - 取消旧安装后立即重试同名版本：等待旧清理完成且不会被旧流程的 unlink 删掉新文件
 * 运行：node scripts/authlib-test.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const http = require('http');
const crypto = require('crypto');
const assert = require('assert');
const authlib = require('../core/authlib');

let pass = 0;
const ok = (name, cond) => {
  assert(cond, name);
  pass++;
  console.log('PASS', name);
};
const sha256 = (b) => crypto.createHash('sha256').update(b).digest('hex');
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function main() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spl-authlib-test-'));
  const payload = Buffer.from('AUTHLIB-INJECTOR-JAR-PAYLOAD-0123456789', 'utf8');
  const hits = {};
  let metaMode = 'good';
  const server = http.createServer((req, res) => {
    hits[req.url] = (hits[req.url] || 0) + 1;
    if (req.url === '/injector.jar') {
      res.writeHead(200, { 'Content-Type': 'application/java-archive', 'Content-Length': payload.length });
      res.end(payload);
      return;
    }
    if (req.url === '/slow.jar') {
      res.writeHead(200, { 'Content-Type': 'application/java-archive', 'Content-Length': payload.length });
      res.write(payload.subarray(0, 10));
      return;
    }
    res.writeHead(404);
    res.end('not found');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const originalFetch = global.fetch;
  global.fetch = async (url, init) => {
    const u = typeof url === 'string' ? url : (url && url.url) || String(url);
    if (u.startsWith('https://authlib-injector.yushi.moe/') || u.startsWith('https://bmclapi2.bangbang93.com/mirrors/authlib-injector/')) {
      const mode = metaMode;
      const body = {
        version: '1.0',
        download_url: `${base}/${mode === 'slow' ? 'slow.jar' : 'injector.jar'}`,
        checksums: { sha256: sha256(payload) },
      };
      return new Response(JSON.stringify(body), { status: 200, headers: { 'Content-Type': 'application/json' } });
    }
    return originalFetch(url, init);
  };

  try {
    const root1 = path.join(root, 'install');
    const jar1 = await authlib.ensureInjector(root1, 'official');
    ok('authlib-injector 下载并校验 SHA-256 后返回 jar 路径',
      path.resolve(jar1) === path.resolve(path.join(root1, 'authlib-injector', 'authlib-injector-1.0.jar'))
        && fs.readFileSync(jar1).equals(payload));
    const before = hits['/injector.jar'];
    const jar1b = await authlib.ensureInjector(root1, 'official');
    ok('同版本 injector 再次调用直接复用已校验文件，不重复下载',
      jar1b === jar1 && hits['/injector.jar'] === before);

    metaMode = 'slow';
    const root2 = path.join(root, 'cancel-retry');
    const ac = new AbortController();
    const first = authlib.ensureInjector(root2, 'official', () => {}, { signal: ac.signal }).catch((e) => e);
    const waitSlow = Date.now() + 2000;
    while (hits['/slow.jar'] !== 1 && Date.now() < waitSlow) await sleep(20);
    const tCancel = Date.now();
    ac.abort();
    metaMode = 'good';
    const second = authlib.ensureInjector(root2, 'official');
    const [firstErr, jar2] = await Promise.all([first, second]);
    const dt = Date.now() - tCancel;
    const dir2 = path.join(root2, 'authlib-injector');
    const residue = fs.existsSync(dir2) ? fs.readdirSync(dir2).filter((n) => /\.tmp/.test(n)) : [];
    ok('取消旧 injector 下载后立即重试会等待旧清理完成并下载成功，不被旧 unlink 误删',
      !!firstErr && firstErr.code === 'TASK_CANCELLED' && dt < 2000
        && path.resolve(jar2) === path.resolve(path.join(dir2, 'authlib-injector-1.0.jar'))
        && fs.readFileSync(jar2).equals(payload) && residue.length === 0);

    const acPre = new AbortController();
    acPre.abort();
    const preErr = await authlib.latestMeta('official', { signal: acPre.signal }).catch((e) => e);
    ok('latestMeta 收到预取消信号立即返回 TASK_CANCELLED', !!preErr && preErr.code === 'TASK_CANCELLED');

    console.log(`\nauthlib-injector 回归：${pass}/${pass} 通过`);
  } finally {
    global.fetch = originalFetch;
    await new Promise((r) => server.close(r));
    fs.rmSync(root, { recursive: true, force: true });
  }
}

main().catch((e) => {
  console.error('FAIL', e && e.stack ? e.stack : e);
  process.exit(1);
});
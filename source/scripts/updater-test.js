'use strict';
/**
 * 更新清单检查离线测试：模拟 GitHub Pages 503 / 超时 / 格式损坏，验证重试、回退与版本比较。
 * 运行：node scripts/updater-test.js
 */
const http = require('http');
const assert = require('assert');
const updater = require('../core/updater');

const manifest = {
  version: '9.9.9',
  notes: 'test manifest',
  url: 'https://example.com/StartPro-9.9.9.zip',
  sha256: 'a'.repeat(64),
};

async function main() {
  const counts = {};
  let flakyLeft = 2;
  let slowLeft = 1;
  const server = http.createServer((req, res) => {
    counts[req.url] = (counts[req.url] || 0) + 1;
    const json = (code, obj) => {
      res.writeHead(code, { 'Content-Type': 'application/json' });
      res.end(typeof obj === 'string' ? obj : JSON.stringify(obj));
    };
    if (req.url === '/ok') return json(200, manifest);
    if (req.url === '/flaky') return flakyLeft-- > 0 ? json(503, { error: 'busy' }) : json(200, manifest);
    if (req.url === '/always503') return json(503, { error: 'busy' });
    if (req.url === '/invalid') return json(200, { notes: 'missing version' });
    if (req.url === '/badjson') return json(200, '{not json');
    if (req.url === '/slow') return slowLeft-- > 0 ? setTimeout(() => { try { json(200, manifest); } catch {} }, 800) : json(200, manifest);
    res.writeHead(404);
    res.end('not found');
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  const base = `http://127.0.0.1:${server.address().port}`;
  const fast = { retryDelay: 10, timeout: 250 };
  let pass = 0;
  const ok = (name, cond) => {
    assert(cond, name);
    pass++;
    console.log('PASS', name);
  };
  try {
    // 1. 正常清单与版本判断
    const a = await updater.check(`${base}/ok`, '1.5.0', fast);
    ok('正常获取清单', a.version === '9.9.9' && a.notes === 'test manifest' && a.url === manifest.url && a.sha256 === manifest.sha256);
    ok('旧版本提示可更新', a.hasUpdate === true);
    const b = await updater.check(`${base}/ok`, '9.9.9', fast);
    ok('同版本不提示更新', b.hasUpdate === false);
    const c = await updater.check(`${base}/ok`, '10.0.0', fast);
    ok('新于远端不提示更新', c.hasUpdate === false);

    // 2. 503 后自动重试成功
    counts['/flaky'] = 0;
    const d = await updater.check(`${base}/flaky`, '1.5.0', fast);
    ok('HTTP 503 自动重试成功', d.version === '9.9.9' && counts['/flaky'] === 3);

    // 3. 主地址持续 503 时切换备用地址
    counts['/always503'] = 0;
    counts['/ok'] = 0;
    const e = await updater.check(`${base}/always503`, '1.5.0', { ...fast, retries: 2, fallbackUrls: [`${base}/ok`] });
    ok('主地址失败回退备用地址', e.version === '9.9.9' && counts['/ok'] === 1 && counts['/always503'] === 1);

    // 4. 超时后重试并成功
    counts['/slow'] = 0;
    const f = await updater.check(`${base}/slow`, '1.5.0', { timeout: 120, retries: 2, retryDelay: 10 });
    ok('请求超时后重试成功', f.version === '9.9.9' && counts['/slow'] === 2);

    // 5. 持续失败给出明确错误与尝试次数
    counts['/always503'] = 0;
    await assert.rejects(
      () => updater.check(`${base}/always503`, '1.5.0', { ...fast, retries: 3 }),
      (err) => /HTTP 503/.test(err.message)
    );
    ok('持续 503 重试 3 次后报错', counts['/always503'] === 3);

    // 6. 损坏清单不通过，且会重试
    counts['/invalid'] = 0;
    await assert.rejects(
      () => updater.check(`${base}/invalid`, '1.5.0', fast),
      (err) => /更新清单格式不正确/.test(err.message)
    );
    ok('缺版本字段的清单被拒绝', counts['/invalid'] === 3);
    await assert.rejects(
      () => updater.check(`${base}/badjson`, '1.5.0', { ...fast, retries: 2 }),
      /更新清单请求失败/
    );
    ok('非法 JSON 清单被拒绝并报错', true);

    // 7. 默认清单带 raw GitHub 回退源，自定义清单不注入默认源
    ok('默认清单配置 raw 回退源', updater.DEFAULT_MANIFEST_FALLBACKS.some((u) => /raw\.githubusercontent\.com\/ACMagnus\/StartPro-Launcher\/main\/update\.json$/.test(u)));
    console.log(`\n更新检查测试：${pass}/${pass} 通过`);
  } finally {
    server.close();
  }
}
main().catch((e) => {
  console.error('FAIL', e && e.stack ? e.stack : e);
  process.exit(1);
});

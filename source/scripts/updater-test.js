'use strict';
/**
 * 更新清单检查离线测试：模拟 GitHub Pages 503 / 超时 / 格式损坏，验证重试、回退与版本比较。
 * 运行：node scripts/updater-test.js
 */
const http = require('http');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const assert = require('assert');
const AdmZip = require('adm-zip');
const updater = require('../core/updater');
const winPath = require('../core/win');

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
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'spl-updater-test-'));
  const makeZip = (file, entries) => {
    const zip = new AdmZip();
    for (const [name, body] of entries) zip.addFile(name, Buffer.from(body));
    zip.writeZip(file);
    const buf = fs.readFileSync(file);
    return { buf, sha: crypto.createHash('sha256').update(buf).digest('hex') };
  };
  const goodPkg = makeZip(path.join(tmpRoot, 'good.zip'), [
    ['StartPro Launcher.exe', 'exe'],
    ['resources/app.asar', 'asar'],
    ['start.bat', 'bat'],
  ]);
  manifest.size = goodPkg.buf.length;
  // AdmZip.addFile 会自动清洗 ../，这里手写最小 store zip 才能构造真实的路径穿越包
  const crcTable = (() => {
    const t = [];
    for (let n = 0; n < 256; n++) {
      let c = n;
      for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
      t[n] = c >>> 0;
    }
    return t;
  })();
  const rawZip = (file, entries) => {
    const locals = [];
    const centrals = [];
    let offset = 0;
    for (const [name0, body] of entries) {
      const name = Buffer.from(name0, 'utf8');
      const data = Buffer.from(body);
      let crc = 0xffffffff;
      for (const b of data) crc = crcTable[(crc ^ b) & 0xff] ^ (crc >>> 8);
      crc = (crc ^ 0xffffffff) >>> 0;
      const local = Buffer.alloc(30);
      local.writeUInt32LE(0x04034b50, 0);
      local.writeUInt16LE(20, 4);
      local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(data.length, 18);
      local.writeUInt32LE(data.length, 22);
      local.writeUInt16LE(name.length, 26);
      offset += local.length + name.length + data.length;
      locals.push(local, name, data);
      const central = Buffer.alloc(46);
      central.writeUInt32LE(0x02014b50, 0);
      central.writeUInt16LE(20, 6);
      central.writeUInt32LE(crc, 16);
      central.writeUInt32LE(data.length, 20);
      central.writeUInt32LE(data.length, 24);
      central.writeUInt16LE(name.length, 28);
      central.writeUInt32LE((0o100644 << 16) >>> 0, 38);
      central.writeUInt32LE(offset - local.length - name.length - data.length, 42);
      centrals.push(central, name);
    }
    const cd = Buffer.concat(centrals);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(0x06054b50, 0);
    eocd.writeUInt16LE(entries.length, 8);
    eocd.writeUInt16LE(entries.length, 10);
    eocd.writeUInt32LE(cd.length, 12);
    eocd.writeUInt32LE(offset, 16);
    const buf = Buffer.concat([...locals, cd, eocd]);
    fs.writeFileSync(file, buf);
    return { buf, sha: crypto.createHash('sha256').update(buf).digest('hex') };
  };
  const badPkg = rawZip(path.join(tmpRoot, 'bad.zip'), [
    ['../evil.txt', 'evil'],
    ['StartPro Launcher.exe', 'exe'],
    ['resources/app.asar', 'asar'],
    ['start.bat', 'bat'],
  ]);
  const server = http.createServer((req, res) => {
    counts[req.url] = (counts[req.url] || 0) + 1;
    const json = (code, obj) => {
      res.writeHead(code, { 'Content-Type': 'application/json' });
      res.end(typeof obj === 'string' ? obj : JSON.stringify(obj));
    };
    if (req.url === '/ok') return json(200, manifest);
    if (req.url === '/old') return json(200, { ...manifest, version: '9.9.8' });
    if (req.url === '/beta') return json(200, { ...manifest, version: '9.9.9-beta.1' });
    if (req.url === '/build') return json(200, { ...manifest, version: '9.9.9+build.5' });
    if (req.url === '/new') return json(200, { ...manifest, version: '9.9.10' });
    if (req.url === '/ok-nosize') { const m = { ...manifest }; delete m.size; return json(200, m); }
    if (req.url === '/ok-badsize') {
      return json(200, { ...manifest, url: `${base}/pkg-ok.zip`, sha256: goodPkg.sha, size: goodPkg.buf.length + 64 });
    }
    if (req.url === '/ok-badsize-small') {
      return json(200, { ...manifest, url: `${base}/pkg-ok.zip`, sha256: goodPkg.sha, size: Math.max(1, goodPkg.buf.length - 5) });
    }
    if (req.url === '/pkg-resume.zip') {
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': goodPkg.buf.length });
      res.end(goodPkg.buf);
      return;
    }
    if (req.url === '/pkg-ok.zip') {
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': goodPkg.buf.length });
      res.end(goodPkg.buf);
      return;
    }
    if (req.url === '/pkg-bad.zip') {
      res.writeHead(200, { 'Content-Type': 'application/zip', 'Content-Length': badPkg.buf.length });
      res.end(badPkg.buf);
      return;
    }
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
    ok('清单可携带更新包大小，缺省时回退为 0', a.size === goodPkg.buf.length && (await updater.check(`${base}/ok-nosize`, '1.5.0', fast)).size === 0);
    // 语义化版本优先级：正式版高于同主版本预发布版，构建元数据不参与比较
    const cmp = updater.compareVersion;
    ok('版本比较：正式版高于同主版本预发布版，预发布版仍高于更低主版本',
      cmp('2.3.0', '2.3.0-beta.1') === 1 && cmp('2.3.0-beta.1', '2.3.0') === -1
        && cmp('2.3.0-rc.1', '2.2.9') === 1 && cmp('2.2.9', '2.3.0-beta.1') === -1);
    ok('版本比较：预发布标识按语义化规则排序（数字按数值、数字低于文字、缺失段更低）',
      cmp('2.3.0-beta.2', '2.3.0-beta.10') === -1 && cmp('2.3.0-alpha', '2.3.0-beta') === -1
        && cmp('2.3.0-1', '2.3.0-alpha') === -1 && cmp('2.3.0-beta', '2.3.0-beta.1') === -1
        && cmp('2.3.0-beta.2', '2.3.0-beta.1') === 1);
    ok('版本比较：忽略构建元数据、前导 v 与多余的 0 段',
      cmp('2.3.0+build.5', '2.3.0') === 0 && cmp('2.2.9+build.1', '2.2.9') === 0
        && cmp('v2.3.0', '2.3.0') === 0 && cmp('2.3.0', '2.3.0.0') === 0);
    const stableOnBeta = await updater.check(`${base}/beta`, '9.9.9', fast);
    const stableOnBuild = await updater.check(`${base}/build`, '9.9.9', fast);
    const betaOnOlder = await updater.check(`${base}/beta`, '9.9.8', fast);
    ok('检查更新：同主版本预发布版与构建元数据不会向正式版误报更新，更旧版本仍能收到提示',
      stableOnBeta.hasUpdate === false && stableOnBuild.hasUpdate === false && betaOnOlder.hasUpdate === true);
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

    // 3.5 并行查询双源并选择较新清单，不等待卡住的主源
    counts['/old'] = 0;
    counts['/new'] = 0;
    const raced = await updater.check(`${base}/old`, '1.5.0', { ...fast, fallbackUrls: [`${base}/new`] });
    ok('双源并行时选择版本较新的清单', raced.version === '9.9.10' && raced.hasUpdate === true && counts['/old'] === 1 && counts['/new'] === 1);

    counts['/slow'] = 0;
    slowLeft = 1;
    counts['/ok'] = 0;
    const raceStart = Date.now();
    const hung = await updater.check(`${base}/slow`, '1.5.0', { timeout: 5000, retries: 1, graceMs: 120, fallbackUrls: [`${base}/ok`] });
    const hungMs = Date.now() - raceStart;
    ok('主源卡住时按宽限时间返回可用的备用清单', hung.version === '9.9.9' && counts['/ok'] === 1 && hungMs < 600);

    counts['/always503'] = 0;
    counts['/ok'] = 0;
    const oneOk = await updater.check(`${base}/always503`, '1.5.0', { ...fast, fallbackUrls: [`${base}/ok`] });
    ok('双源中主源 503 时仍使用备用清单', oneOk.version === '9.9.9' && counts['/ok'] === 1);

    // 4. 超时后重试并成功
    counts['/slow'] = 0;
    slowLeft = 1;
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

    // 6.5 更新包解压：正常包可暂存；含 ../ 路径穿越的包即使 SHA-256 匹配也必须在解压前拒绝
    const stageGood = path.join(tmpRoot, 'stage-good');
    const goodInfo = { version: '9.9.9', url: `${base}/pkg-ok.zip`, sha256: goodPkg.sha };
    const staged = await updater.stageUpdate(goodInfo, stageGood);
    ok('正常更新包下载、解压并定位到包根目录',
      staged.root === path.join(stageGood, 'staging-9.9.9')
        && fs.existsSync(path.join(staged.root, 'StartPro Launcher.exe'))
        && fs.existsSync(path.join(staged.root, 'resources', 'app.asar'))
        && fs.existsSync(path.join(staged.root, 'start.bat'))
        && fs.existsSync(staged.file));

    const stageBadRoot = path.join(tmpRoot, 'stage-bad');
    const badInfo = { version: '9.9.8', url: `${base}/pkg-bad.zip`, sha256: badPkg.sha };
    let badErr = null;
    try { await updater.stageUpdate(badInfo, stageBadRoot); } catch (e) { badErr = e; }
    ok('含 ../ 路径穿越的更新包被拒绝解压且清理暂存目录',
      !!badErr && /非法路径/.test(badErr.message)
        && !fs.existsSync(path.join(stageBadRoot, 'staging-9.9.8'))
        && !fs.existsSync(path.join(stageBadRoot, 'evil.txt'))
        && !fs.existsSync(path.resolve(stageBadRoot, '..', 'evil.txt')));

    // 6.6 缺少 SHA-256 的更新清单一律拒绝暂存
    await assert.rejects(() => updater.stageUpdate({ version: '9.9.8', url: `${base}/pkg-ok.zip`, sha256: '' }, path.join(tmpRoot, 'stage-nosha')), /缺少 SHA-256/);
    ok('缺少 SHA-256 的更新包在下载前被拒绝', !fs.existsSync(path.join(tmpRoot, 'stage-nosha')));

    // 6.7 更新包已知大小与 SHA-256：完整 .tmp 校验后直接复用，损坏残片重新下载
    const resumeDir = path.join(tmpRoot, 'update-resume');
    fs.mkdirSync(resumeDir, { recursive: true });
    const resumeInfo = { version: '9.9.9', url: `${base}/pkg-resume.zip`, sha256: goodPkg.sha, size: goodPkg.buf.length };
    fs.writeFileSync(path.join(resumeDir, 'StartPro-9.9.9.zip.tmp'), goodPkg.buf);
    counts['/pkg-resume.zip'] = 0;
    const resumed = await updater.downloadUpdate(resumeInfo, resumeDir);
    ok('完整更新包 .tmp 通过 SHA-256 校验后直接复用，不再重新下载整包',
      resumed.size === goodPkg.buf.length && counts['/pkg-resume.zip'] === 0
        && fs.readFileSync(resumed.file).equals(goodPkg.buf)
        && !fs.existsSync(path.join(resumeDir, 'StartPro-9.9.9.zip.tmp')));

    const corruptDir = path.join(tmpRoot, 'update-corrupt-tmp');
    fs.mkdirSync(corruptDir, { recursive: true });
    fs.writeFileSync(path.join(corruptDir, 'StartPro-9.9.9.zip.tmp'), Buffer.alloc(goodPkg.buf.length, 0x5a));
    counts['/pkg-resume.zip'] = 0;
    const redownloaded = await updater.downloadUpdate(resumeInfo, corruptDir);
    ok('大小相同但 SHA-256 不符的更新包残片会丢弃并重新下载',
      redownloaded.size === goodPkg.buf.length && counts['/pkg-resume.zip'] === 1
        && fs.readFileSync(redownloaded.file).equals(goodPkg.buf));

    // 6.7.1 已完整下载的更新包：校验 SHA-256 一致后直接复用，避免「仅下载」后再点安装重复下载 100 MB
    const cachedDir = path.join(tmpRoot, 'update-final-cache');
    fs.mkdirSync(cachedDir, { recursive: true });
    const cachedZip = path.join(cachedDir, 'StartPro-9.9.9.zip');
    fs.writeFileSync(cachedZip, goodPkg.buf);
    counts['/pkg-resume.zip'] = 0;
    const cached = await updater.downloadUpdate(resumeInfo, cachedDir);
    ok('已下载完整的更新包 SHA-256 一致时直接复用，不再重新下载',
      cached.cached === true && cached.size === goodPkg.buf.length && counts['/pkg-resume.zip'] === 0
        && fs.readFileSync(cached.file).equals(goodPkg.buf));
    const cachedStage = await updater.stageUpdate(resumeInfo, cachedDir);
    ok('「仅下载」后点击「立即更新并重启」复用同一更新包并直接暂存解压',
      counts['/pkg-resume.zip'] === 0 && cachedStage.size === goodPkg.buf.length
        && fs.readFileSync(path.join(cachedStage.root, 'resources', 'app.asar'), 'utf8') === 'asar');

    const corruptFinalDir = path.join(tmpRoot, 'update-corrupt-final');
    fs.mkdirSync(corruptFinalDir, { recursive: true });
    fs.writeFileSync(path.join(corruptFinalDir, 'StartPro-9.9.9.zip'), Buffer.alloc(goodPkg.buf.length, 0x41));
    counts['/pkg-resume.zip'] = 0;
    const refreshed = await updater.downloadUpdate(resumeInfo, corruptFinalDir);
    ok('已存在的更新包 SHA-256 不符时丢弃并重新下载',
      refreshed.cached === false && counts['/pkg-resume.zip'] >= 1
        && fs.readFileSync(refreshed.file).equals(goodPkg.buf));

    counts['/pkg-resume.zip'] = 0;
    await assert.rejects(
      () => updater.downloadUpdate({ version: '9.9.9', url: `${base}/pkg-resume.zip`, sha256: 'b'.repeat(64) }, cachedDir),
      /sha256 mismatch/i
    );
    ok('清单 SHA-256 变化时不会复用旧更新包', counts['/pkg-resume.zip'] >= 1 && !fs.existsSync(cachedZip));

    // 6.8 清单 size 写错（偏大/偏小）：按大小失败后自动去掉大小提示重新探测并完成下载，SHA-256 仍强制校验
    counts['/pkg-ok.zip'] = 0;
    const bigSizeInfo = await updater.check(`${base}/ok-badsize`, '1.5.0', fast);
    const stageBigSize = path.join(tmpRoot, 'stage-badsize-big');
    const bigSizeStaged = await updater.stageUpdate(bigSizeInfo, stageBigSize);
    ok('清单 size 偏大时自动去大小重探并完成下载解压，不误报更新失败',
      bigSizeInfo.size === goodPkg.buf.length + 64
        && bigSizeStaged.size === goodPkg.buf.length && counts['/pkg-ok.zip'] >= 2
        && fs.readFileSync(bigSizeStaged.file).equals(goodPkg.buf)
        && fs.readFileSync(path.join(bigSizeStaged.root, 'resources', 'app.asar'), 'utf8') === 'asar');

    counts['/pkg-ok.zip'] = 0;
    const smallSizeInfo = await updater.check(`${base}/ok-badsize-small`, '1.5.0', fast);
    const stageSmallSize = path.join(tmpRoot, 'stage-badsize-small');
    const smallSizeStaged = await updater.stageUpdate(smallSizeInfo, stageSmallSize);
    ok('清单 size 偏小时同样自动重探并完成下载解压',
      smallSizeInfo.size === goodPkg.buf.length - 5
        && smallSizeStaged.size === goodPkg.buf.length && counts['/pkg-ok.zip'] >= 2
        && fs.readFileSync(smallSizeStaged.file).equals(goodPkg.buf)
        && fs.readFileSync(path.join(smallSizeStaged.root, 'start.bat'), 'utf8') === 'bat');

    // 7. 默认清单带 raw GitHub 回退源，自定义清单不注入默认源
    ok('默认清单配置 raw 回退源', updater.DEFAULT_MANIFEST_FALLBACKS.some((u) => /raw\.githubusercontent\.com\/ACMagnus\/StartPro-Launcher\/main\/update\.json$/.test(u)));

    // 8. Windows 系统工具路径：优先 %SystemRoot% 绝对路径，避免精简 PATH 下找不到 powershell/robocopy
    const psSys = 'D:\\Win\\System32\\WindowsPowerShell\\v1.0\\powershell.exe';
    const psNative = 'D:\\Win\\Sysnative\\WindowsPowerShell\\v1.0\\powershell.exe';
    ok('SystemRoot 拼出的 PowerShell 绝对路径优先选中',
      winPath.resolveSystemExe('powershell', { env: { SystemRoot: 'D:\\Win' }, existsSync: (p) => p === psSys }) === psSys);
    ok('System32 缺失时回退 Sysnative，仍不依赖 PATH',
      winPath.resolveSystemExe('powershell', { env: { SystemRoot: 'D:\\Win\\' }, existsSync: (p) => p === psNative }) === psNative);
    ok('未设置 SystemRoot 时用 WINDIR，二者都缺失时回退命令名',
      winPath.resolveSystemExe('powershell', { env: { WINDIR: 'E:\\NT' }, existsSync: (p) => p.startsWith('E:\\NT\\System32\\') }) === 'E:\\NT\\System32\\WindowsPowerShell\\v1.0\\powershell.exe'
        && winPath.resolveSystemExe('powershell', { env: {}, existsSync: () => false }) === 'powershell');
    ok('robocopy 候选路径指向 System32 / Sysnative',
      winPath.resolveSystemExe('robocopy', { env: { SystemRoot: 'C:\\Windows' }, existsSync: (p) => p === 'C:\\Windows\\Sysnative\\robocopy.exe' }) === 'C:\\Windows\\Sysnative\\robocopy.exe');
    ok('reg / where 候选路径同样指向 SystemRoot 下的 System32 与 Sysnative',
      winPath.resolveSystemExe('reg', { env: { SystemRoot: 'C:\\Win' }, existsSync: (p) => p === 'C:\\Win\\System32\\reg.exe' }) === 'C:\\Win\\System32\\reg.exe'
        && winPath.resolveSystemExe('where', { env: { SystemRoot: 'C:\\Win' }, existsSync: (p) => p === 'C:\\Win\\Sysnative\\where.exe' }) === 'C:\\Win\\Sysnative\\where.exe'
        && winPath.resolveSystemExe('reg', { env: {}, existsSync: () => false }) === 'reg');
    const apply = updater.applyScript('C:\\Windows\\System32\\robocopy.exe');
    ok('更新替换脚本通过绝对路径调用 robocopy，不依赖 PATH',
      apply.includes("& 'C:\\Windows\\System32\\robocopy.exe' $Source $Dest") && !/& robocopy /.test(apply));
    const applyQuoted = updater.applyScript("C:\\O'Brien\\robocopy.exe");
    ok('更新替换脚本对含单引号路径正确转义',
      applyQuoted.includes("& 'C:\\O''Brien\\robocopy.exe' $Source $Dest"));
    console.log(`\n更新检查测试：${pass}/${pass} 通过`);
  } finally {
    server.close();
    fs.rmSync(tmpRoot, { recursive: true, force: true });
  }
}
main().catch((e) => {
  console.error('FAIL', e && e.stack ? e.stack : e);
  process.exit(1);
});

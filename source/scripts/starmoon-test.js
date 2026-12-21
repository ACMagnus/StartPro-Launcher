'use strict';
/**
 * 游玩辅助 · 彗星端回归：版本表、别名解析、隔离目录、旧包（含禁用包）替换与下载失败保护。
 * 运行：node scripts/starmoon-test.js
 */
const assert = require('assert');
const fs = require('fs');
const os = require('os');
const path = require('path');

const net = require('../core/net');
const realDownloadFile = net.downloadFile;
let calls = [];
let failNext = false;
net.downloadFile = async (url, dest, opts = {}) => {
  calls.push({ url, dest, opts });
  if (failNext) throw new Error('mock network down');
  fs.mkdirSync(path.dirname(dest), { recursive: true });
  fs.writeFileSync(dest, 'mock-star-moon-jar');
  return { cached: false };
};
delete require.cache[require.resolve('../core/starmoon')];
const starmoon = require('../core/starmoon');

let pass = 0;
const ok = (name, cond) => {
  assert(cond, name);
  pass++;
  console.log('PASS', name);
};
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spl-star-moon-test-'));

(async () => {
  const list = starmoon.list();
  ok(
    '版本表包含 12 个正式包与 5 个别名，按游戏版本从新到旧排列，别名共用同一个官方包',
    list.length === 17 && list[0].mc === '26.3' && list[list.length - 1].mc === '1.21'
      && list.filter((x) => x.alias).length === 5
      && list.filter((x) => x.alias).every((x) => x.file === `star-moon-${x.pkg}.jar` && x.url === `https://acmagnus.github.io/star-moon-download/packages/star-moon-${x.pkg}.jar`)
      && starmoon.resolve('1.21.1').pkg === '1.21' && starmoon.resolve('1.21.1').alias === undefined
      && starmoon.resolve('1.21.3').pkg === '1.21.2' && starmoon.resolve('26.1').pkg === '26.1.2'
      && starmoon.resolve('1.20.1') === null && starmoon.resolve('') === null
  );

  await assert.rejects(() => starmoon.install({ mcVersion: '1.20.1', gameDir: tmp }), /没有找到/);
  await assert.rejects(() => starmoon.install({ mcVersion: '1.21.4' }), /游戏目录/);
  ok('不支持的版本与未设置游戏目录会给出明确错误，不发起下载', calls.length === 0);

  const versionId = '1.21.11-Fabric 0.20.1';
  const vdir = path.join(tmp, 'versions', versionId);
  const mods = path.join(vdir, 'mods');
  fs.mkdirSync(mods, { recursive: true });
  fs.writeFileSync(path.join(mods, 'star-moon-1.21.10.jar'), 'old');
  fs.writeFileSync(path.join(mods, 'star-moon-1.21.4.jar.disabled'), 'old-disabled');
  fs.writeFileSync(path.join(mods, 'STAR-MOON-26.2.JAR.disabled'), 'old-upper');
  fs.writeFileSync(path.join(mods, 'keep-me.jar'), 'keep');
  const progress = [];
  const r = await starmoon.install({
    mcVersion: '1.21.11', gameDir: tmp, versionId, isolation: true,
    onProgress: (p) => progress.push(p),
  });
  const names = fs.readdirSync(mods).sort();
  ok(
    '隔离版本模式把包写入当前版本 mods，并清理旧包与被内容管理禁用的旧包，保留其他 Mod',
    r.ok && r.fileName === 'star-moon-1.21.11.jar' && r.versionId === undefined
      && fs.readFileSync(path.join(mods, 'star-moon-1.21.11.jar'), 'utf8') === 'mock-star-moon-jar'
      && fs.existsSync(path.join(mods, 'keep-me.jar'))
      && !fs.existsSync(path.join(mods, 'star-moon-1.21.10.jar'))
      && !fs.existsSync(path.join(mods, 'star-moon-1.21.4.jar.disabled'))
      && !fs.existsSync(path.join(mods, 'STAR-MOON-26.2.JAR.disabled'))
      && r.removed.sort().join(',') === 'STAR-MOON-26.2.JAR.disabled,star-moon-1.21.10.jar,star-moon-1.21.4.jar.disabled'
      && calls.length === 1 && calls[0].url === 'https://acmagnus.github.io/star-moon-download/packages/star-moon-1.21.11.jar'
      && calls[0].opts.sha256 === starmoon.VERSIONS.find((v) => v.mc === '1.21.11').sha256
      && calls[0].opts.size === 5164168 && calls[0].opts.fallbackUrls[0].includes('/star-moon-1.21.11.jar')
      && progress.some((p) => p.phase === 'download') && progress.some((p) => p.phase === 'finish')
  );

  // 同版本旧禁用副本存在时，重新下载后只留下新的启用包
  fs.writeFileSync(path.join(mods, 'star-moon-1.21.11.jar.disabled'), 'disabled-same');
  const r2 = await starmoon.install({ mcVersion: '1.21.11', gameDir: tmp, versionId, isolation: true });
  ok(
    '当前包同名 .disabled 旧副本会被清理，最终只保留启用状态的新包',
    r2.removed.length === 1 && r2.removed[0] === 'star-moon-1.21.11.jar.disabled'
      && fs.existsSync(path.join(mods, 'star-moon-1.21.11.jar'))
      && !fs.existsSync(path.join(mods, 'star-moon-1.21.11.jar.disabled'))
    && fs.readdirSync(mods).filter((n) => /^star-moon-/i.test(n)).join(',') === 'star-moon-1.21.11.jar'
  );

  // 下载失败不得删除已有包
  fs.writeFileSync(path.join(mods, 'star-moon-1.21.10.jar'), 'existing');
  failNext = true;
  await assert.rejects(() => starmoon.install({ mcVersion: '1.21.11', gameDir: tmp, versionId, isolation: true }), /mock network down/);
  failNext = false;
  ok('下载失败时直接抛错且保留现有 mods 内容，不会先删旧包', fs.existsSync(path.join(mods, 'star-moon-1.21.10.jar')) && fs.existsSync(path.join(mods, 'star-moon-1.21.11.jar')));

  // 非隔离模式写入共享 .minecraft/mods
  const shared = path.join(tmp, 'shared');
  fs.mkdirSync(path.join(shared, 'mods'), { recursive: true });
  const r3 = await starmoon.install({ mcVersion: '1.21.1', gameDir: shared, versionId: '1.21.1-Fabric', isolation: false });
  ok(
    '关闭版本隔离时写入共享 mods，别名 1.21.1 使用 1.21 官方包',
    r3.fileName === 'star-moon-1.21.jar' && r3.pkg === '1.21'
      && fs.existsSync(path.join(shared, 'mods', 'star-moon-1.21.jar'))
      && !fs.existsSync(path.join(shared, 'versions'))
  );

  fs.rmSync(tmp, { recursive: true, force: true });
  net.downloadFile = realDownloadFile;
  delete require.cache[require.resolve('../core/starmoon')];
  console.log(`\n彗星端下载回归：${pass}/${pass} 通过`);
})().catch((e) => {
  net.downloadFile = realDownloadFile;
  try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
  console.error(e);
  process.exit(1);
});

'use strict';
/**
 * 存档导入离线测试：正常 zip 导入不覆盖旧存档；拒绝路径穿越 / 绝对路径 / 符号链接条目。
 * 需要 NODE_PATH 指向含 adm-zip 的 node_modules（与应用打包环境一致）。
 * 运行：NODE_PATH=/tmp/tools/node_modules node scripts/saves-test.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { importZip, listSaves } = require('../core/saves');

const table = (() => {
  const t = [];
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (const b of buf) c = table[(c ^ b) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** 生成 store 方式的最小 zip；支持自定义 Unix 权限位（用于构造符号链接条目） */
function makeZip(file, entries) {
  const locals = [];
  const centrals = [];
  let offset = 0;
  for (const it of entries) {
    const name = Buffer.from(it.name, 'utf8');
    const data = Buffer.isBuffer(it.data) ? it.data : Buffer.from(String(it.data || ''), 'utf8');
    const crc = crc32(data);
    const mode = it.mode || (it.name.endsWith('/') ? 0o040755 : 0o100644);
    const local = Buffer.alloc(30);
    local.writeUInt32LE(0x04034b50, 0);
    local.writeUInt16LE(20, 4);
    local.writeUInt16LE(0, 6);
    local.writeUInt16LE(0, 8);
    local.writeUInt16LE(0, 10);
    local.writeUInt16LE(0, 12);
    local.writeUInt32LE(crc, 14);
    local.writeUInt32LE(data.length, 18);
    local.writeUInt32LE(data.length, 22);
    local.writeUInt16LE(name.length, 26);
    local.writeUInt16LE(0, 28);
    locals.push(local, name, data);

    const central = Buffer.alloc(46);
    central.writeUInt32LE(0x02014b50, 0);
    central.writeUInt16LE(0x031e, 4);
    central.writeUInt16LE(20, 6);
    central.writeUInt16LE(0, 8);
    central.writeUInt16LE(0, 10);
    central.writeUInt16LE(0, 12);
    central.writeUInt16LE(0, 14);
    central.writeUInt32LE(crc, 16);
    central.writeUInt32LE(data.length, 20);
    central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(name.length, 28);
    central.writeUInt16LE(0, 30);
    central.writeUInt16LE(0, 32);
    central.writeUInt16LE(0, 34);
    central.writeUInt16LE(0, 36);
    central.writeUInt32LE((mode << 16) >>> 0, 38);
    central.writeUInt32LE(offset, 42);
    centrals.push(central, name);
    offset += local.length + name.length + data.length;
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);
  fs.writeFileSync(file, Buffer.concat([...locals, cd, eocd]));
}

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spl-saves-test-'));
  const gameDir = path.join(root, 'game');
  fs.mkdirSync(gameDir, { recursive: true });
  let pass = 0;
  const ok = (name, cond) => {
    assert(cond, name);
    pass++;
    console.log('PASS', name);
  };
  try {
    // 1. 正常存档 zip（套一层目录）可导入，再次同名导入生成 -2 而不覆盖旧存档
    const good = path.join(root, 'good.zip');
    makeZip(good, [
      { name: 'MyWorld/', data: '' },
      { name: 'MyWorld/level.dat', data: 'not-real-nbt-but-valid-world-marker' },
      { name: 'MyWorld/region/r.0.0.mca', data: 'region-data' },
    ]);
    const r1 = await importZip(gameDir, good, { folderName: '测试存档' });
    ok('正常存档压缩包导入到 saves/测试存档 且文件完整',
      r1.dir === path.join(gameDir, 'saves', '测试存档') && fs.existsSync(path.join(r1.dir, 'level.dat')) && fs.readFileSync(path.join(r1.dir, 'region', 'r.0.0.mca'), 'utf8') === 'region-data');
    fs.writeFileSync(path.join(r1.dir, 'level.dat'), 'keep-me');
    const r2 = await importZip(gameDir, good, { folderName: '测试存档' });
    ok('重复导入同名存档自动改名且不覆盖旧存档',
      r2.name !== r1.name && r2.dir !== r1.dir && fs.readFileSync(path.join(r1.dir, 'level.dat'), 'utf8') === 'keep-me');
    const saves = await listSaves(gameDir);
    ok('存档列表能扫描到导入的世界', saves.length >= 1 && saves.some((s) => s.dir === r2.dir));

    // 2. 路径穿越条目必须在解压前被拒绝，不能写出 backup 目录
    const evil = path.join(root, 'evil.zip');
    makeZip(evil, [
      { name: '../evil.txt', data: 'pwned' },
      { name: 'MyWorld/level.dat', data: 'x' },
    ]);
    await assert.rejects(() => importZip(gameDir, evil, { folderName: '恶意' }), /非法路径/);
    ok('拒绝 ../ 路径穿越条目且未写出目标目录', !fs.existsSync(path.join(gameDir, 'backups', 'evil.txt')) && !fs.readdirSync(path.join(gameDir, 'backups')).some((n) => n.includes('evil')));

    // 3. 绝对路径与 Windows 盘符路径条目被拒绝
    const abs = path.join(root, 'abs.zip');
    makeZip(abs, [{ name: '/tmp/spl-abs-evil.txt', data: 'x' }]);
    await assert.rejects(() => importZip(gameDir, abs), /非法路径/);
    const drive = path.join(root, 'drive.zip');
    makeZip(drive, [{ name: 'C:/evil.txt', data: 'x' }]);
    await assert.rejects(() => importZip(gameDir, drive), /非法路径/);
    ok('拒绝绝对路径与盘符路径条目', !fs.existsSync('/tmp/spl-abs-evil.txt'));

    // 4. 符号链接条目被拒绝
    const link = path.join(root, 'link.zip');
    makeZip(link, [{ name: 'MyWorld/link', data: '/etc/passwd', mode: 0o120777 }]);
    await assert.rejects(() => importZip(gameDir, link), /符号链接/);
    ok('拒绝 zip 内的符号链接条目', true);

    console.log(`\n存档导入安全测试：${pass}/${pass} 通过`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error('FAIL', e && e.stack ? e.stack : e);
  process.exit(1);
});
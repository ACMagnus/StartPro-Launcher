'use strict';
/**
 * 存档导入离线测试：正常 zip 导入不覆盖旧存档；拒绝路径穿越 / 绝对路径 / 符号链接条目。
 * 需要 NODE_PATH 指向含 adm-zip 的 node_modules（与应用打包环境一致）。
 * 运行：NODE_PATH=/tmp/tools/node_modules node scripts/saves-test.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const zlib = require('zlib');
const assert = require('assert');
const { importZip, listSaves, resolveSaveDir, resolveBackupFile, listBackups, backupSave, ensureBackupDir, autoBackupBeforeLaunch } = require('../core/saves');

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

    // 2b. 压缩包校验组件缺失时必须失败关闭，不能跳过路径校验继续解压
    const Module = require('module');
    const origLoad = Module._load;
    Module._load = function (request) {
      if (request === 'adm-zip') {
        const err = new Error("Cannot find module 'adm-zip'");
        err.code = 'MODULE_NOT_FOUND';
        throw err;
      }
      return origLoad.apply(this, arguments);
    };
    try {
      await assert.rejects(() => importZip(gameDir, evil, { folderName: '缺校验组件' }), /缺少压缩包安全校验组件/);
    } finally {
      Module._load = origLoad;
    }
    ok('缺少压缩包校验组件时拒绝导入，不会跳过路径安全校验直接解压',
      !fs.existsSync(path.join(gameDir, 'saves', '缺校验组件'))
        && !fs.existsSync(path.join(gameDir, 'backups', 'evil.txt'))
        && fs.existsSync(path.join(gameDir, 'saves', '测试存档', 'level.dat')));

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

    // 5. 存档/备份路径边界：拒绝目录内软链接条目逃逸，允许整目录软链到其他磁盘
    const canLink = (() => {
      try {
        fs.symlinkSync(path.join(root, 'link-probe-target'), path.join(root, 'link-probe'), 'dir');
        return true;
      } catch (e) {
        if (e && (e.code === 'EPERM' || e.code === 'EACCES')) return false;
        throw e;
      }
    })();
    if (canLink) {
      fs.mkdirSync(path.join(gameDir, 'saves'), { recursive: true });
      const outsideWorld = path.join(root, 'outside-world');
      fs.mkdirSync(outsideWorld, { recursive: true });
      fs.writeFileSync(path.join(outsideWorld, 'level.dat'), 'outside');
      const linkedSave = path.join(gameDir, 'saves', '外链世界');
      fs.symlinkSync(outsideWorld, linkedSave, 'dir');
      await assert.rejects(() => resolveSaveDir(gameDir, linkedSave), /不在当前游戏目录内/);
      ok('resolveSaveDir 拒绝 saves 内指向外部的软链接世界', true);
      const selfLink = path.join(gameDir, 'saves', '根别名');
      fs.symlinkSync('.', selfLink, 'dir');
      await assert.rejects(() => resolveSaveDir(gameDir, selfLink), /不在当前游戏目录内/);
      ok('resolveSaveDir 拒绝指向存档根本身的软链接', true);

      const innerWorld = path.join(gameDir, 'saves', '内部世界');
      fs.mkdirSync(innerWorld, { recursive: true });
      fs.writeFileSync(path.join(innerWorld, 'level.dat'), 'inside');
      const innerLink = path.join(gameDir, 'saves', '内部别名');
      fs.symlinkSync('内部世界', innerLink, 'dir');
      const innerResolved = await resolveSaveDir(gameDir, innerLink);
      ok('resolveSaveDir 允许仍位于同一存档根内的软链接世界', innerResolved === path.resolve(innerLink));
      const innerList = await listSaves(gameDir);
      const innerRows = innerList.filter((x) => x.folder === '内部世界' || x.folder === '内部别名');
      ok('列表只展示一次存档根内软链接别名对应的世界并优先真实目录，外部软链接世界仍不收录',
        innerRows.length === 1 && innerRows[0].folder === '内部世界' && innerRows[0].isAlias === false
          && !innerList.some((x) => x.folder === '外链世界'));
      const nestedWorld = path.join(gameDir, 'saves', '分组', '嵌套世界');
      fs.mkdirSync(nestedWorld, { recursive: true });
      fs.writeFileSync(path.join(nestedWorld, 'level.dat'), 'nested');
      const nestedAlias = path.join(gameDir, 'saves', '嵌套别名');
      fs.symlinkSync(nestedWorld, nestedAlias, 'dir');
      const nestedRows = (await listSaves(gameDir)).filter((x) => x.folder === '嵌套别名');
      ok('只以软链接别名暴露的嵌套存档会标记 isAlias 并可按别名路径校验删除',
        nestedRows.length === 1 && nestedRows[0].isAlias === true
          && (await resolveSaveDir(gameDir, nestedAlias)) === path.resolve(nestedAlias));

      const gameDup = path.join(root, 'game-dup');
      const dupWorld = path.join(gameDup, 'versions', '1.21.4', 'saves', '世界A');
      fs.mkdirSync(dupWorld, { recursive: true });
      fs.writeFileSync(path.join(dupWorld, 'level.dat'), 'dup');
      fs.symlinkSync(path.join(gameDup, 'versions', '1.21.4'), path.join(gameDup, 'versions', '00-alias'), 'dir');
      const dupRows = (await listSaves(gameDup)).filter((x) => x.folder === '世界A');
      ok('多个版本目录指向同一真实存档时列表按真实路径去重并归属真实版本目录',
        dupRows.length === 1 && dupRows[0].versionId === '1.21.4' && dupRows[0].scope === 'version');

      const game2 = path.join(root, 'game2');
      const realSaves = path.join(root, 'real-saves');
      fs.mkdirSync(path.join(realSaves, '外置世界'), { recursive: true });
      fs.writeFileSync(path.join(realSaves, '外置世界', 'level.dat'), 'moved');
      fs.mkdirSync(game2, { recursive: true });
      fs.symlinkSync(realSaves, path.join(game2, 'saves'), 'dir');
      const movedRootResolved = await resolveSaveDir(game2, path.join(game2, 'saves', '外置世界'));
      ok('整个 saves 目录软链到外部磁盘时仍可正常识别存档', movedRootResolved === path.join(game2, 'saves', '外置世界'));

      // 6. 存档内部文件软链接边界：元数据/图标与备份都不得跟随链接读取或打包存档目录外内容
      const metaWorld = path.join(gameDir, 'saves', '边界世界');
      fs.mkdirSync(metaWorld, { recursive: true });
      fs.writeFileSync(path.join(metaWorld, 'level.dat'), 'fake-level');
      fs.writeFileSync(path.join(metaWorld, 'region.mca'), 'region-data');
      fs.writeFileSync(path.join(metaWorld, 'real-icon.png'), Buffer.from('INNER_ICON'));
      fs.symlinkSync('real-icon.png', path.join(metaWorld, 'icon.png'), 'file');
      const metaListInner = await listSaves(gameDir);
      const listedInnerWorld = metaListInner.find((s) => s.folder === '边界世界');
      ok('存档内指向同目录的图标软链接仍可正常展示',
        !!listedInnerWorld && listedInnerWorld.icon === `data:image/png;base64,${Buffer.from('INNER_ICON').toString('base64')}`);

      const outsideIcon = path.join(root, 'outside-secret-icon.png');
      fs.writeFileSync(outsideIcon, 'TOP_SECRET_ICON');
      fs.unlinkSync(path.join(metaWorld, 'icon.png'));
      fs.symlinkSync(outsideIcon, path.join(metaWorld, 'icon.png'), 'file');
      const metaListNoIcon = await listSaves(gameDir);
      const noIconWorld = metaListNoIcon.find((s) => s.folder === '边界世界');
      ok('存档内指向外部的图标软链接不会被读取为缩略图',
        !!noIconWorld && noIconWorld.icon === null && !JSON.stringify(noIconWorld).includes(Buffer.from('TOP_SECRET_ICON').toString('base64')));

      const outsideLevel = path.join(root, 'outside-level.dat');
      fs.writeFileSync(outsideLevel, 'EXTERNAL_LEVEL');
      const leakMetaWorld = path.join(gameDir, 'saves', '外链元数据世界');
      fs.mkdirSync(leakMetaWorld, { recursive: true });
      fs.symlinkSync(outsideLevel, path.join(leakMetaWorld, 'level.dat'), 'file');
      const metaListLeak = await listSaves(gameDir);
      ok('level.dat 指向存档目录外时不收录该世界也不读取外部文件',
        !metaListLeak.some((s) => s.folder === '外链元数据世界'));

      const cleanBackupWorld = path.join(gameDir, 'saves', '备份世界');
      fs.mkdirSync(cleanBackupWorld, { recursive: true });
      fs.writeFileSync(path.join(cleanBackupWorld, 'level.dat'), 'backup-level');
      fs.writeFileSync(path.join(cleanBackupWorld, 'data.txt'), 'backup-data');
      const firstBackup = await backupSave(gameDir, cleanBackupWorld);
      const backupsBefore = await listBackups(gameDir);
      ok('正常世界仍可完成 zip 备份并出现在备份列表',
        firstBackup.ok && fs.existsSync(firstBackup.file) && backupsBefore.some((b) => b.name === firstBackup.name));

      const outsideSecret = path.join(root, 'outside-secret.txt');
      fs.writeFileSync(outsideSecret, 'TOP_SECRET_BACKUP');
      const extFileLink = path.join(cleanBackupWorld, '外链文件.txt');
      fs.symlinkSync(outsideSecret, extFileLink, 'file');
      await assert.rejects(() => backupSave(gameDir, cleanBackupWorld), /指向存档目录外/);
      const backupsAfterFile = await listBackups(gameDir);
      ok('存档内指向外部的文件软链接会阻止备份且不产生新 zip',
        backupsAfterFile.length === backupsBefore.length && !backupsAfterFile.some((b) => b.name !== firstBackup.name && b.name.startsWith('备份世界-')));

      fs.unlinkSync(extFileLink);
      const outsideDirForBackup = path.join(root, 'outside-backup-dir');
      fs.mkdirSync(outsideDirForBackup, { recursive: true });
      fs.writeFileSync(path.join(outsideDirForBackup, 'secret.txt'), 'TOP_SECRET_DIR');
      const extDirLink = path.join(cleanBackupWorld, '外链目录');
      fs.symlinkSync(outsideDirForBackup, extDirLink, 'dir');
      await assert.rejects(() => backupSave(gameDir, cleanBackupWorld), /指向存档目录外/);
      fs.unlinkSync(extDirLink);
      ok('存档内指向外部的目录软链接同样会阻止备份', true);

      const innerFileLink = path.join(cleanBackupWorld, '内部文件别名.txt');
      fs.symlinkSync('data.txt', innerFileLink, 'file');
      const innerBackup = await backupSave(gameDir, cleanBackupWorld);
      ok('存档内指向同目录文件的软链接不阻断正常备份',
        innerBackup.ok && fs.existsSync(innerBackup.file) && fs.statSync(innerBackup.file).size > 0);

      const backupDir = path.join(gameDir, 'backups', 'saves');
      fs.mkdirSync(backupDir, { recursive: true });
      fs.writeFileSync(path.join(backupDir, '正常备份.zip'), 'PK');
      const outsideZip = path.join(root, 'outside.zip');
      fs.writeFileSync(outsideZip, 'PK');
      const linkedZip = path.join(backupDir, '外链备份.zip');
      fs.symlinkSync(outsideZip, linkedZip, 'file');
      await assert.rejects(() => resolveBackupFile(gameDir, linkedZip), /不在备份目录内/);
      const backups = await listBackups(gameDir);
      ok('resolveBackupFile / listBackups 拒绝并隐藏指向外部的软链接备份',
        backups.some((b) => b.name === '正常备份.zip') && !backups.some((b) => b.name === '外链备份.zip'));
    } else {
      console.log('SKIP 当前系统无创建符号链接权限，跳过软链接边界用例');
    }

    // 11. 顶层 saves 目录异常时给出明确错误，不再静默返回空列表
    const badSavesFileGame = path.join(root, 'bad-saves-file-game');
    fs.mkdirSync(badSavesFileGame, { recursive: true });
    fs.writeFileSync(path.join(badSavesFileGame, 'saves'), 'not-a-directory');
    let badSavesFileErr = null;
    try { await listSaves(badSavesFileGame); } catch (e) { badSavesFileErr = e; }
    ok('顶层 saves 是普通文件时明确报错说明不是文件夹',
      !!badSavesFileErr && /存档目录 saves 不是文件夹/.test(badSavesFileErr.message));

    if (canLink) {
      const badSavesDeadGame = path.join(root, 'bad-saves-dead-game');
      fs.mkdirSync(badSavesDeadGame, { recursive: true });
      fs.symlinkSync(path.join(root, 'missing-saves-target'), path.join(badSavesDeadGame, 'saves'), 'dir');
      let badSavesDeadErr = null;
      try { await listSaves(badSavesDeadGame); } catch (e) { badSavesDeadErr = e; }
      ok('顶层 saves 是失效软链接时明确报错并保留链接',
        !!badSavesDeadErr && /存档目录 saves 是失效的软链接/.test(badSavesDeadErr.message)
          && fs.lstatSync(path.join(badSavesDeadGame, 'saves')).isSymbolicLink());

      const badSavesTargetGame = path.join(root, 'bad-saves-target-game');
      fs.mkdirSync(badSavesTargetGame, { recursive: true });
      const notDirTarget = path.join(root, 'saves-target-file.txt');
      fs.writeFileSync(notDirTarget, 'x');
      fs.symlinkSync(notDirTarget, path.join(badSavesTargetGame, 'saves'), 'file');
      let badSavesTargetErr = null;
      try { await listSaves(badSavesTargetGame); } catch (e) { badSavesTargetErr = e; }
      ok('顶层 saves 软链接指向文件时明确报错说明目标不是文件夹',
        !!badSavesTargetErr && /存档目录 saves 指向的不是文件夹/.test(badSavesTargetErr.message));

      const goodRootLinkGame = path.join(root, 'good-saves-link-game');
      const externalSaves = path.join(root, 'external-saves');
      const extWorld = path.join(externalSaves, '外置世界');
      fs.mkdirSync(extWorld, { recursive: true });
      fs.writeFileSync(path.join(extWorld, 'level.dat'), 'EXT_LEVEL');
      fs.mkdirSync(goodRootLinkGame, { recursive: true });
      fs.symlinkSync(externalSaves, path.join(goodRootLinkGame, 'saves'), 'dir');
      const linkedRootList = await listSaves(goodRootLinkGame);
      ok('整个 saves 目录软链接到其他磁盘时仍正常列出存档',
        linkedRootList.length === 1 && linkedRootList[0].folder === '外置世界');
    } else {
      console.log('SKIP 当前系统无创建符号链接权限，跳过 saves 根软链接异常用例');
    }

    // 12. 存档导入与备份目录异常：导入前校验 saves 根，备份根/备份槽异常给出明确中文错误
    let importBadSavesErr = null;
    try { await importZip(badSavesFileGame, good); } catch (e) { importBadSavesErr = e; }
    ok('顶层 saves 是普通文件时导入存档明确报错而不是抛出 EEXIST',
      !!importBadSavesErr && /存档目录 saves 不是文件夹/.test(importBadSavesErr.message)
        && fs.readFileSync(path.join(badSavesFileGame, 'saves'), 'utf8') === 'not-a-directory');

    const badBackupRootGame = path.join(root, 'bad-backup-root-game');
    const badBackupRootWorld = path.join(badBackupRootGame, 'saves', 'W');
    fs.mkdirSync(badBackupRootWorld, { recursive: true });
    fs.writeFileSync(path.join(badBackupRootWorld, 'level.dat'), 'x');
    fs.writeFileSync(path.join(badBackupRootGame, 'backups'), 'keep-backup-file');
    const badRootListErr = await listBackups(badBackupRootGame).catch((e) => e);
    const badRootSaveErr = await backupSave(badBackupRootGame, badBackupRootWorld).catch((e) => e);
    ok('backups 是普通文件时备份列表与新建备份都明确报错且文件保持不变',
      badRootListErr instanceof Error && /备份目录 backups 不是文件夹/.test(badRootListErr.message)
        && badRootSaveErr instanceof Error && /备份目录 backups 不是文件夹/.test(badRootSaveErr.message)
        && fs.readFileSync(path.join(badBackupRootGame, 'backups'), 'utf8') === 'keep-backup-file');

    const badBackupSlotGame = path.join(root, 'bad-backup-slot-game');
    const badBackupSlotWorld = path.join(badBackupSlotGame, 'saves', 'W');
    fs.mkdirSync(badBackupSlotWorld, { recursive: true });
    fs.writeFileSync(path.join(badBackupSlotWorld, 'level.dat'), 'x');
    fs.mkdirSync(path.join(badBackupSlotGame, 'backups'), { recursive: true });
    fs.writeFileSync(path.join(badBackupSlotGame, 'backups', 'saves'), 'keep-slot-file');
    const badSlotListErr = await listBackups(badBackupSlotGame).catch((e) => e);
    const badSlotSaveErr = await backupSave(badBackupSlotGame, badBackupSlotWorld).catch((e) => e);
    const badSlotEnsureErr = await ensureBackupDir(badBackupSlotGame).catch((e) => e);
    ok('backups/saves 是普通文件时备份列表、新建备份和打开目录都明确报错且文件保持不变',
      badSlotListErr instanceof Error && /备份目录 backups\/saves 不是文件夹/.test(badSlotListErr.message)
        && badSlotSaveErr instanceof Error && /备份目录 backups\/saves 不是文件夹/.test(badSlotSaveErr.message)
        && badSlotEnsureErr instanceof Error && /备份目录 backups\/saves 不是文件夹/.test(badSlotEnsureErr.message)
        && fs.readFileSync(path.join(badBackupSlotGame, 'backups', 'saves'), 'utf8') === 'keep-slot-file');

    const fileAsGame = path.join(root, 'game-is-file');
    fs.writeFileSync(fileAsGame, 'not-a-directory');
    const fileAsGameErr = await listSaves(fileAsGame).catch((e) => e);
    ok('游戏目录本身是普通文件时明确报上级路径不是文件夹，而不是显示空存档列表',
      fileAsGameErr instanceof Error && /无法检查存档目录 saves：上级路径不是文件夹/.test(fileAsGameErr.message));

    if (canLink) {
      const badBackupDeadGame = path.join(root, 'bad-backup-dead-game');
      fs.mkdirSync(path.join(badBackupDeadGame, 'saves', 'W'), { recursive: true });
      fs.writeFileSync(path.join(badBackupDeadGame, 'saves', 'W', 'level.dat'), 'x');
      fs.symlinkSync(path.join(root, 'missing-backups-target'), path.join(badBackupDeadGame, 'backups'), 'dir');
      const badBackupDeadListErr = await listBackups(badBackupDeadGame).catch((e) => e);
      const badBackupDeadSaveErr = await backupSave(badBackupDeadGame, path.join(badBackupDeadGame, 'saves', 'W')).catch((e) => e);
      ok('backups 根目录是失效软链接时备份列表与新建备份明确报错并保留链接',
        badBackupDeadListErr instanceof Error && /备份目录 backups 是失效的软链接/.test(badBackupDeadListErr.message)
          && badBackupDeadSaveErr instanceof Error && /备份目录 backups 是失效的软链接/.test(badBackupDeadSaveErr.message)
          && fs.lstatSync(path.join(badBackupDeadGame, 'backups')).isSymbolicLink());

      const badSlotDeadGame = path.join(root, 'bad-backup-slot-dead-game');
      fs.mkdirSync(path.join(badSlotDeadGame, 'saves', 'W'), { recursive: true });
      fs.writeFileSync(path.join(badSlotDeadGame, 'saves', 'W', 'level.dat'), 'x');
      fs.mkdirSync(path.join(badSlotDeadGame, 'backups'), { recursive: true });
      fs.symlinkSync(path.join(root, 'missing-backup-slot-target'), path.join(badSlotDeadGame, 'backups', 'saves'), 'dir');
      const badSlotDeadListErr = await listBackups(badSlotDeadGame).catch((e) => e);
      const badSlotDeadSaveErr = await backupSave(badSlotDeadGame, path.join(badSlotDeadGame, 'saves', 'W')).catch((e) => e);
      ok('backups/saves 是失效软链接时备份列表与新建备份明确报错并保留链接',
        badSlotDeadListErr instanceof Error && /备份目录 backups\/saves 是失效的软链接/.test(badSlotDeadListErr.message)
          && badSlotDeadSaveErr instanceof Error && /备份目录 backups\/saves 是失效的软链接/.test(badSlotDeadSaveErr.message)
          && fs.lstatSync(path.join(badSlotDeadGame, 'backups', 'saves')).isSymbolicLink());

      const linkedBackupGame = path.join(root, 'linked-backup-game');
      const linkedWorld = path.join(linkedBackupGame, 'saves', '外置备份世界');
      fs.mkdirSync(linkedWorld, { recursive: true });
      fs.writeFileSync(path.join(linkedWorld, 'level.dat'), 'x');
      const externalBackupSlot = path.join(root, 'external-backup-slot');
      fs.mkdirSync(externalBackupSlot, { recursive: true });
      fs.symlinkSync(externalBackupSlot, path.join(linkedBackupGame, 'backups'), 'dir');
      const linkedBackup = await backupSave(linkedBackupGame, linkedWorld);
      const linkedBackupList = await listBackups(linkedBackupGame);
      ok('整个 backups 目录软链接到其他磁盘时仍可正常备份并列出',
        linkedBackup.ok && fs.existsSync(path.join(externalBackupSlot, 'saves', linkedBackup.name))
          && linkedBackupList.some((b) => b.name === linkedBackup.name));
    } else {
      console.log('SKIP 当前系统无创建符号链接权限，跳过备份目录软链接异常用例');
    }

    // 12.5 level.dat 中 Minecraft 写入的 modified UTF-8 emoji 世界名应正确显示
    const emojiGame = path.join(root, 'emoji-save-game');
    const emojiWorld = path.join(emojiGame, 'saves', 'EmojiWorld');
    fs.mkdirSync(emojiWorld, { recursive: true });
    const emojiLevelName = Buffer.from('eda0bdedb880e5ad98e6a1a3', 'hex');
    const levelRaw = Buffer.concat([
      Buffer.from([0x0a, 0x00, 0x00, 0x08, 0x00, 0x09]), Buffer.from('LevelName'),
      Buffer.from([(emojiLevelName.length >> 8) & 0xff, emojiLevelName.length & 0xff]), emojiLevelName,
      Buffer.from([0x00]),
    ]);
    fs.writeFileSync(path.join(emojiWorld, 'level.dat'), zlib.gzipSync(levelRaw));
    const emojiSaves = await listSaves(emojiGame);
    ok('存档 level.dat 中 Minecraft modified UTF-8 的 emoji 世界名显示正常不乱码',
      emojiSaves.length === 1 && emojiSaves[0].name === '😀存档' && emojiSaves[0].folder === 'EmojiWorld');

    // 13. 版本删除临时目录中的 saves 不应作为幽灵隔离存档出现在列表里
    const ghostGame = path.join(root, 'ghost-save-game');
    fs.mkdirSync(path.join(ghostGame, 'saves'), { recursive: true });
    const staleVerSave = path.join(ghostGame, 'versions', `.spl-deleting-999999999-${Date.now()}-abcd1234`, 'saves', '幽灵世界');
    fs.mkdirSync(staleVerSave, { recursive: true });
    fs.writeFileSync(path.join(staleVerSave, 'level.dat'), 'ghost');
    const realIsoSave = path.join(ghostGame, 'versions', '1.21.4', 'saves', '隔离世界');
    fs.mkdirSync(realIsoSave, { recursive: true });
    fs.writeFileSync(path.join(realIsoSave, 'level.dat'), 'real');
    const ghostList = await listSaves(ghostGame);
    ok('删除临时目录中的存档不会出现在存档列表，同时保留正常隔离存档',
      ghostList.length === 1 && ghostList[0].folder === '隔离世界' && ghostList[0].versionId === '1.21.4'
        && !ghostList.some((s) => String(s.versionId).startsWith('.spl-deleting-')));

    // 13.5 手工创建的点前缀版本目录（如 .spl-my-version）应正常显示存档；内部复制移存与格式不符名称按普通版本处理
    const dotGame = path.join(root, 'dot-save-game');
    const dotUserSave = path.join(dotGame, 'versions', '.spl-my-version', 'saves', '点前缀世界');
    const dotMalformedSave = path.join(dotGame, 'versions', '.spl-deleting-not-generated', 'saves', '误穿世界');
    const dotInternalSave = path.join(dotGame, 'versions', `.spl-copying-999999999-${Date.now()}-abcd1234`, 'saves', '暂存世界');
    for (const d of [dotUserSave, dotMalformedSave, dotInternalSave]) {
      fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(path.join(d, 'level.dat'), 'save');
    }
    const dotList = await listSaves(dotGame);
    ok('手工点前缀版本与格式不符名称的隔离存档正常列出，内部复制暂存目录仍被过滤',
      dotList.length === 2
        && dotList.some((s) => s.folder === '点前缀世界' && s.versionId === '.spl-my-version')
        && dotList.some((s) => s.folder === '误穿世界' && s.versionId === '.spl-deleting-not-generated')
        && !dotList.some((s) => s.folder === '暂存世界' || String(s.versionId).startsWith('.spl-copying-')));

    // 14. 启动前自动备份存档：只备份当前隔离版本、跳过未变化世界、保留策略与损坏状态容错
    const abGame = path.join(root, 'auto-backup-game');
    const abCurrent = path.join(abGame, 'versions', '1.21.4', 'saves', '当前世界');
    const abOtherVersion = path.join(abGame, 'versions', '1.20.1', 'saves', '其他版本世界');
    const abGlobal = path.join(abGame, 'saves', '全局世界');
    for (const d of [abCurrent, abOtherVersion, abGlobal]) {
      fs.mkdirSync(path.join(d, 'region'), { recursive: true });
      fs.writeFileSync(path.join(d, 'level.dat'), 'level-' + path.basename(d));
      fs.writeFileSync(path.join(d, 'region', 'r.0.0.mca'), 'region-' + path.basename(d));
    }
    const abFirst = await autoBackupBeforeLaunch({ gameDir: abGame, versionId: '1.21.4', isolation: true, keep: 2 });
    const abFirstFiles = await listBackups(abGame);
    ok('启动前自动备份只备份当前隔离版本的世界并生成可列出的备份',
      abFirst.ok && abFirst.scope === 'version:1.21.4' && abFirst.saveCount === 1 && abFirst.backedUp.length === 1
        && abFirst.backedUp[0].folder === '当前世界' && fs.existsSync(abFirst.backedUp[0].file)
        && abFirstFiles.length === 1 && abFirstFiles[0].name === abFirst.backedUp[0].name
        && !abFirst.backedUp.some((x) => x.folder === '其他版本世界' || x.folder === '全局世界'));
    const abSecond = await autoBackupBeforeLaunch({ gameDir: abGame, versionId: '1.21.4', isolation: true, keep: 2 });
    const abSecondFiles = await listBackups(abGame);
    ok('存档未变化时再次启动跳过备份，不会重复生成压缩包',
      abSecond.backedUp.length === 0 && abSecond.skipped === 1 && abSecondFiles.length === 1);
    fs.unlinkSync(abFirst.backedUp[0].file);
    const abRegen = await autoBackupBeforeLaunch({ gameDir: abGame, versionId: '1.21.4', isolation: true, keep: 2 });
    ok('上次自动备份被手动删除后，下次启动会重新生成备份',
      abRegen.backedUp.length === 1 && abRegen.backedUp[0].folder === '当前世界'
        && fs.existsSync(abRegen.backedUp[0].file) && abRegen.skipped === 0);
    const abManual = await backupSave(abGame, abCurrent);
    fs.writeFileSync(path.join(abCurrent, 'region', 'r.0.0.mca'), 'changed-region-data-longer');
    const abThird = await autoBackupBeforeLaunch({ gameDir: abGame, versionId: '1.21.4', isolation: true, keep: 1 });
    const abThirdFiles = (await listBackups(abGame)).map((b) => b.name);
    ok('存档变化后再次备份，并按保留数量删除最旧的自动备份且保留手动备份',
      abThird.backedUp.length === 1 && abThird.backedUp[0].folder === '当前世界'
        && abThird.removed.includes(abRegen.backedUp[0].name)
        && !fs.existsSync(abRegen.backedUp[0].file)
        && fs.existsSync(abThird.backedUp[0].file)
        && fs.existsSync(abManual.file) && abThirdFiles.includes(abManual.name) && abThirdFiles.includes(abThird.backedUp[0].name));
    fs.writeFileSync(path.join(abGame, 'backups', '.auto-backup.json'), '{broken-json', 'utf8');
    const abFourth = await autoBackupBeforeLaunch({ gameDir: abGame, versionId: '1.21.4', isolation: true, keep: 2 });
    ok('自动备份状态文件损坏时按首次备份处理并重新生成备份',
      abFourth.ok && abFourth.backedUp.length === 1 && fs.existsSync(abFourth.backedUp[0].file));
    const abGlobalRes = await autoBackupBeforeLaunch({ gameDir: abGame, versionId: '1.21.4', isolation: false, keep: 2 });
    const abGlobalAgain = await autoBackupBeforeLaunch({ gameDir: abGame, versionId: '1.21.4', isolation: false, keep: 2 });
    ok('关闭版本隔离时只备份根 saves 下的全局世界，第二次启动命中跳过',
      abGlobalRes.scope === 'global' && abGlobalRes.saveCount === 1 && abGlobalRes.backedUp.length === 1
        && abGlobalRes.backedUp[0].folder === '全局世界' && abGlobalAgain.backedUp.length === 0 && abGlobalAgain.skipped === 1);

    // 15. 版本目录或其 saves 目录是软链接时，自动备份仍按当前版本真实 saves 归属找到世界
    const abAliasGame = path.join(root, 'auto-backup-alias-game');
    const abAliasBase = path.join(abAliasGame, 'versions', 'Base');
    const abAliasWorld = path.join(abAliasBase, 'saves', '别名版本世界');
    fs.mkdirSync(path.join(abAliasWorld, 'region'), { recursive: true });
    fs.writeFileSync(path.join(abAliasWorld, 'level.dat'), 'alias-level');
    fs.writeFileSync(path.join(abAliasWorld, 'region', 'r.0.0.mca'), 'alias-region');
    fs.writeFileSync(path.join(abAliasBase, 'Base.json'), '{}');
    fs.symlinkSync(abAliasBase, path.join(abAliasGame, 'versions', '别名版'), 'dir');
    const abAliasRes = await autoBackupBeforeLaunch({ gameDir: abAliasGame, versionId: '别名版', isolation: true, keep: 2 });
    ok('版本目录为软链接别名时自动备份仍备份其真实隔离存档',
      abAliasRes.ok && abAliasRes.scope === 'version:别名版' && abAliasRes.saveCount === 1
        && abAliasRes.backedUp.length === 1 && abAliasRes.backedUp[0].folder === '别名版本世界'
        && fs.existsSync(abAliasRes.backedUp[0].file));

    const abShareGame = path.join(root, 'auto-backup-shared-saves-game');
    const abShareSrc = path.join(abShareGame, 'versions', 'A-Source');
    const abShareWorld = path.join(abShareSrc, 'saves', '共享世界');
    fs.mkdirSync(path.join(abShareWorld, 'region'), { recursive: true });
    fs.writeFileSync(path.join(abShareWorld, 'level.dat'), 'shared-level');
    fs.writeFileSync(path.join(abShareWorld, 'region', 'r.0.0.mca'), 'shared-region');
    fs.writeFileSync(path.join(abShareSrc, 'A-Source.json'), '{}');
    const abShareDst = path.join(abShareGame, 'versions', 'Z-Linked');
    fs.mkdirSync(abShareDst, { recursive: true });
    fs.writeFileSync(path.join(abShareDst, 'Z-Linked.json'), '{}');
    fs.symlinkSync(path.join(abShareSrc, 'saves'), path.join(abShareDst, 'saves'), 'dir');
    const abShareList = await listSaves(abShareGame);
    const abShareRes = await autoBackupBeforeLaunch({ gameDir: abShareGame, versionId: 'Z-Linked', isolation: true, keep: 2 });
    ok('版本 saves 目录软链接共享时按真实目录归属备份，不因世界归到先扫描版本而漏备份',
      abShareList.length === 1 && abShareList[0].versionId === 'A-Source'
        && abShareRes.ok && abShareRes.scope === 'version:Z-Linked' && abShareRes.saveCount === 1
        && abShareRes.backedUp.length === 1 && abShareRes.backedUp[0].folder === '共享世界'
        && fs.existsSync(abShareRes.backedUp[0].file));

    const abGlobalAliasGame = path.join(root, 'auto-backup-global-alias-game');
    const abGlobalAliasWorld = path.join(abGlobalAliasGame, 'saves', '全局共享世界');
    fs.mkdirSync(path.join(abGlobalAliasWorld, 'region'), { recursive: true });
    fs.writeFileSync(path.join(abGlobalAliasWorld, 'level.dat'), 'global-alias-level');
    fs.writeFileSync(path.join(abGlobalAliasWorld, 'region', 'r.0.0.mca'), 'global-alias-region');
    const abGlobalAliasVer = path.join(abGlobalAliasGame, 'versions', '1.21.4');
    fs.mkdirSync(abGlobalAliasVer, { recursive: true });
    fs.writeFileSync(path.join(abGlobalAliasVer, '1.21.4.json'), '{}');
    fs.symlinkSync(path.join(abGlobalAliasGame, 'saves'), path.join(abGlobalAliasVer, 'saves'), 'dir');
    const abGlobalAliasList = await listSaves(abGlobalAliasGame);
    const abGlobalAliasRes = await autoBackupBeforeLaunch({ gameDir: abGlobalAliasGame, versionId: '1.21.4', isolation: true, keep: 2 });
    const abGlobalAliasAgain = await autoBackupBeforeLaunch({ gameDir: abGlobalAliasGame, versionId: '1.21.4', isolation: true, keep: 2 });
    ok('版本 saves 软链接到全局 saves 时自动备份按真实路径仍备份世界并记录跳过状态',
      abGlobalAliasList.length === 1 && abGlobalAliasList[0].scope === 'global'
        && abGlobalAliasRes.ok && abGlobalAliasRes.scope === 'version:1.21.4' && abGlobalAliasRes.saveCount === 1
        && abGlobalAliasRes.backedUp.length === 1 && abGlobalAliasRes.backedUp[0].folder === '全局共享世界'
        && fs.existsSync(abGlobalAliasRes.backedUp[0].file)
        && abGlobalAliasAgain.backedUp.length === 0 && abGlobalAliasAgain.skipped === 1);

    console.log(`\n存档导入安全测试：${pass}/${pass} 通过`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error('FAIL', e && e.stack ? e.stack : e);
  process.exit(1);
});
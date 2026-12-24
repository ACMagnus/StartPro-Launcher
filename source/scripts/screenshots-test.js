'use strict';
/**
 * 截图路径边界离线测试：正常/隔离目录可读，拒绝指向游戏目录外的软链接文件或目录。
 * 运行：node scripts/screenshots-test.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { resolveShotFile, listScreenshots, ensureShotDir } = require('../core/screenshots');

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spl-shots-test-'));
  let pass = 0;
  const ok = (name, cond) => {
    assert(cond, name);
    pass++;
    console.log('PASS', name);
  };
  try {
    const gameDir = path.join(root, 'game');
    const shotDir = path.join(gameDir, 'screenshots');
    const isoDir = path.join(gameDir, 'versions', '1.21.4', 'screenshots');
    fs.mkdirSync(shotDir, { recursive: true });
    fs.mkdirSync(isoDir, { recursive: true });
    const good = path.join(shotDir, 'Good.png');
    const iso = path.join(isoDir, 'Iso.jpg');
    fs.writeFileSync(good, 'png');
    fs.writeFileSync(iso, 'jpg');

    const list1 = await listScreenshots(gameDir);
    ok('列出全局与版本隔离目录中的截图', list1.length === 2 && list1.some((x) => x.name === 'Good.png') && list1.some((x) => x.name === 'Iso.jpg'));
    ok('正常截图可通过路径校验',
      (await resolveShotFile(gameDir, good)) === path.resolve(good) &&
      (await resolveShotFile(gameDir, iso)) === path.resolve(iso));

    await assert.rejects(() => resolveShotFile(gameDir, path.join(shotDir, 'note.txt')), /不是支持的图片文件/);
    const outsidePng = path.join(root, 'outside.png');
    fs.writeFileSync(outsidePng, 'secret');
    await assert.rejects(() => resolveShotFile(gameDir, outsidePng), /不在当前游戏目录内/);
    ok('拒绝游戏目录外的图片与非图片后缀', true);

    const canLink = (() => {
      try {
        fs.symlinkSync(good, path.join(shotDir, '.probe-link'), 'file');
        fs.unlinkSync(path.join(shotDir, '.probe-link'));
        return true;
      } catch (e) {
        if (e && (e.code === 'EPERM' || e.code === 'EACCES')) return false;
        throw e;
      }
    })();

    if (canLink) {
      const leak = path.join(shotDir, 'Leak.png');
      fs.symlinkSync(outsidePng, leak, 'file');
      await assert.rejects(() => resolveShotFile(gameDir, leak), /不在当前游戏目录内/);
      const list2 = await listScreenshots(gameDir);
      ok('拒绝外部软链接截图且截图列表不收录它', !list2.some((x) => x.name === 'Leak.png'));

      const linkedDir = path.join(shotDir, 'linked-dir');
      const outsideDir = path.join(root, 'outside-shots');
      fs.mkdirSync(outsideDir, { recursive: true });
      fs.writeFileSync(path.join(outsideDir, 'Hidden.png'), 'secret');
      fs.symlinkSync(outsideDir, linkedDir, 'dir');
      await assert.rejects(() => resolveShotFile(gameDir, path.join(linkedDir, 'Hidden.png')), /不在当前游戏目录内/);
      ok('拒绝通过 screenshots 内软链接目录读取外部图片', true);

      const alias = path.join(shotDir, 'Alias.png');
      fs.symlinkSync('Good.png', alias, 'file');
      const aliasResolved = await resolveShotFile(gameDir, alias);
      ok('允许仍位于同一截图根内的软链接图片', aliasResolved === path.resolve(alias));
      const aliasList = await listScreenshots(gameDir);
      ok('同一根内图片软链接别名不重复收录并优先真实文件',
        aliasList.filter((x) => x.name === 'Good.png' || x.name === 'Alias.png').length === 1 &&
        aliasList.some((x) => x.name === 'Good.png' && x.isAlias === false) && !aliasList.some((x) => x.name === 'Alias.png'));

      const rawImage = path.join(shotDir, 'raw.bin');
      fs.writeFileSync(rawImage, 'png');
      const onlyAlias = path.join(shotDir, 'OnlyAlias.png');
      fs.symlinkSync('raw.bin', onlyAlias, 'file');
      const onlyAliasResolved = await resolveShotFile(gameDir, onlyAlias);
      const onlyAliasList = await listScreenshots(gameDir);
      const onlyAliasEntry = onlyAliasList.find((x) => x.name === 'OnlyAlias.png');
      ok('截图根内只以软链接别名暴露的图片也能校验读取并出现在列表，且标记为 isAlias',
        onlyAliasResolved === path.resolve(onlyAlias) &&
        onlyAliasList.filter((x) => x.name === 'OnlyAlias.png').length === 1 &&
        !!onlyAliasEntry && onlyAliasEntry.file === onlyAlias && onlyAliasEntry.isAlias === true);

      const gameDup = path.join(root, 'game-dup');
      const dupShot = path.join(gameDup, 'versions', '1.21.4', 'screenshots', 'Shot.png');
      fs.mkdirSync(path.dirname(dupShot), { recursive: true });
      fs.writeFileSync(dupShot, 'png');
      fs.symlinkSync(path.join(gameDup, 'versions', '1.21.4'), path.join(gameDup, 'versions', '00-alias'), 'dir');
      const dupRows = (await listScreenshots(gameDup)).filter((x) => x.name === 'Shot.png');
      ok('多个版本目录指向同一真实截图目录时列表按真实路径去重并归属真实版本目录',
        dupRows.length === 1 && dupRows[0].versionId === '1.21.4' && dupRows[0].scope === 'version');

      const game2 = path.join(root, 'game2');
      const realIso = path.join(root, 'real-version', 'screenshots');
      fs.mkdirSync(realIso, { recursive: true });
      const ext = path.join(realIso, 'Ext.png');
      fs.writeFileSync(ext, 'png');
      fs.mkdirSync(path.join(game2, 'versions'), { recursive: true });
      fs.symlinkSync(path.join(root, 'real-version'), path.join(game2, 'versions', '1.21.4'), 'dir');
      const movedResolved = await resolveShotFile(game2, path.join(game2, 'versions', '1.21.4', 'screenshots', 'Ext.png'));
      const movedList = await listScreenshots(game2);
      ok('整个版本目录软链到外部磁盘时截图仍可正常读取',
        movedResolved === path.join(game2, 'versions', '1.21.4', 'screenshots', 'Ext.png') && movedList.some((x) => x.name === 'Ext.png'));

      const game3 = path.join(root, 'game3');
      const realShots = path.join(root, 'real-shots');
      fs.mkdirSync(realShots, { recursive: true });
      fs.writeFileSync(path.join(realShots, 'Root.png'), 'png');
      fs.mkdirSync(game3, { recursive: true });
      fs.symlinkSync(realShots, path.join(game3, 'screenshots'), 'dir');
      const rootResolved = await resolveShotFile(game3, path.join(game3, 'screenshots', 'Root.png'));
      ok('整个 screenshots 目录软链到外部磁盘时截图仍可正常读取', rootResolved === path.join(game3, 'screenshots', 'Root.png'));
    } else {
      console.log('SKIP 当前系统无创建符号链接权限，跳过软链接边界用例');
    }

    // 根目录类型异常：不再静默显示空截图列表
    const badShotFileGame = path.join(root, 'bad-shot-file-game');
    fs.mkdirSync(badShotFileGame, { recursive: true });
    fs.writeFileSync(path.join(badShotFileGame, 'screenshots'), 'not-a-directory');
    let badShotFileErr = null;
    try { await listScreenshots(badShotFileGame); } catch (e) { badShotFileErr = e; }
    ok('顶层 screenshots 是普通文件时明确报错说明不是文件夹',
      !!badShotFileErr && /截图目录 screenshots 不是文件夹/.test(badShotFileErr.message));

    if (canLink) {
      const badShotDeadGame = path.join(root, 'bad-shot-dead-game');
      fs.mkdirSync(badShotDeadGame, { recursive: true });
      fs.symlinkSync(path.join(root, 'missing-shots-target'), path.join(badShotDeadGame, 'screenshots'), 'dir');
      let badShotDeadErr = null;
      try { await listScreenshots(badShotDeadGame); } catch (e) { badShotDeadErr = e; }
      ok('顶层 screenshots 是失效软链接时明确报错并保留链接',
        !!badShotDeadErr && /截图目录 screenshots 是失效的软链接/.test(badShotDeadErr.message)
          && fs.lstatSync(path.join(badShotDeadGame, 'screenshots')).isSymbolicLink());

      const badShotTargetGame = path.join(root, 'bad-shot-target-game');
      fs.mkdirSync(badShotTargetGame, { recursive: true });
      const shotTargetFile = path.join(root, 'shots-target-file.txt');
      fs.writeFileSync(shotTargetFile, 'x');
      fs.symlinkSync(shotTargetFile, path.join(badShotTargetGame, 'screenshots'), 'file');
      let badShotTargetErr = null;
      try { await listScreenshots(badShotTargetGame); } catch (e) { badShotTargetErr = e; }
      ok('顶层 screenshots 软链接指向文件时明确报错说明目标不是文件夹',
        !!badShotTargetErr && /截图目录 screenshots 指向的不是文件夹/.test(badShotTargetErr.message));
    } else {
      console.log('SKIP 当前系统无创建符号链接权限，跳过 screenshots 根软链接异常用例');
    }

    // 打开截图目录前校验并创建目录
    const ensureGame = path.join(root, 'ensure-shots-game');
    const ensuredGlobal = await ensureShotDir(ensureGame);
    const ensuredIso = await ensureShotDir(ensureGame, '1.21.4', true);
    ok('缺失的全局与版本隔离截图目录可正常校验并创建',
      ensuredGlobal === path.join(ensureGame, 'screenshots') && fs.statSync(ensuredGlobal).isDirectory()
        && ensuredIso === path.join(ensureGame, 'versions', '1.21.4', 'screenshots') && fs.statSync(ensuredIso).isDirectory());

    const isoSlotFileGame = path.join(root, 'iso-shot-slot-file-game');
    fs.mkdirSync(path.join(isoSlotFileGame, 'versions', '1.21.4'), { recursive: true });
    fs.writeFileSync(path.join(isoSlotFileGame, 'versions', '1.21.4', 'screenshots'), 'not-a-directory');
    const isoSlotFileErr = await ensureShotDir(isoSlotFileGame, '1.21.4', true).catch((e) => e);
    ok('版本隔离目录下 screenshots 是普通文件时打开截图目录明确报错',
      isoSlotFileErr instanceof Error && /截图目录 screenshots 不是文件夹/.test(isoSlotFileErr.message)
        && fs.readFileSync(path.join(isoSlotFileGame, 'versions', '1.21.4', 'screenshots'), 'utf8') === 'not-a-directory');

    const ensureBadFileGame = path.join(root, 'ensure-shot-bad-file-game');
    fs.mkdirSync(ensureBadFileGame, { recursive: true });
    fs.writeFileSync(path.join(ensureBadFileGame, 'screenshots'), 'keep-file');
    const ensureBadFileErr = await ensureShotDir(ensureBadFileGame).catch((e) => e);
    ok('顶层 screenshots 是普通文件时打开截图目录明确报错且文件保持不变',
      ensureBadFileErr instanceof Error && /截图目录 screenshots 不是文件夹/.test(ensureBadFileErr.message)
        && fs.readFileSync(path.join(ensureBadFileGame, 'screenshots'), 'utf8') === 'keep-file');

    if (canLink) {
      const ensureDeadGame = path.join(root, 'ensure-shot-dead-game');
      fs.mkdirSync(ensureDeadGame, { recursive: true });
      fs.symlinkSync(path.join(root, 'missing-shot-dir-target'), path.join(ensureDeadGame, 'screenshots'), 'dir');
      const ensureDeadErr = await ensureShotDir(ensureDeadGame).catch((e) => e);
      ok('顶层 screenshots 是失效软链接时打开截图目录明确报错并保留链接',
        ensureDeadErr instanceof Error && /截图目录 screenshots 是失效的软链接/.test(ensureDeadErr.message)
          && fs.lstatSync(path.join(ensureDeadGame, 'screenshots')).isSymbolicLink());

      const ensureLinkedGame = path.join(root, 'ensure-shot-linked-game');
      const externalShotDir = path.join(root, 'external-shot-dir');
      fs.mkdirSync(externalShotDir, { recursive: true });
      fs.mkdirSync(ensureLinkedGame, { recursive: true });
      fs.symlinkSync(externalShotDir, path.join(ensureLinkedGame, 'screenshots'), 'dir');
      const ensureLinkedDir = await ensureShotDir(ensureLinkedGame);
      ok('整个 screenshots 目录软链接到其他磁盘时打开截图目录仍正常',
        ensureLinkedDir === path.join(ensureLinkedGame, 'screenshots')
          && fs.realpathSync(ensureLinkedDir) === fs.realpathSync(externalShotDir));
    } else {
      console.log('SKIP 当前系统无创建符号链接权限，跳过截图目录打开软链接异常用例');
    }

    const hiddenShotGame = path.join(root, 'hidden-shot-game');
    const hiddenDeleting = path.join(hiddenShotGame, 'versions', '.spl-deleting-999999-1700000000000-abc123', 'screenshots');
    const hiddenRecover = path.join(hiddenShotGame, 'versions', '.spl-recover-999999-1700000000000-def456', 'screenshots');
    const hiddenReal = path.join(hiddenShotGame, 'versions', '1.21.4', 'screenshots');
    for (const d of [hiddenDeleting, hiddenRecover, hiddenReal]) fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(hiddenDeleting, 'Ghost.png'), 'png');
    fs.writeFileSync(path.join(hiddenRecover, 'Recover.png'), 'png');
    fs.writeFileSync(path.join(hiddenReal, 'Keep.png'), 'png');
    const hiddenList = await listScreenshots(hiddenShotGame);
    ok('版本删除临时目录与回滚保留目录中的截图不进入截图列表，正常隔离截图保留',
      hiddenList.length === 1 && hiddenList[0].name === 'Keep.png' && hiddenList[0].versionId === '1.21.4');
    let hiddenGhostErr = null;
    try { await resolveShotFile(hiddenShotGame, path.join(hiddenDeleting, 'Ghost.png')); } catch (e) { hiddenGhostErr = e; }
    ok('版本删除临时目录中的截图也被路径校验拒绝',
      !!hiddenGhostErr && /不在当前游戏目录内/.test(hiddenGhostErr.message));

    const dotShotGame = path.join(root, 'dot-shot-game');
    const dotUserShotDir = path.join(dotShotGame, 'versions', '.spl-my-version', 'screenshots');
    const dotMalformedShotDir = path.join(dotShotGame, 'versions', '.spl-recover-not-generated', 'screenshots');
    const dotInternalShotId = `.spl-recover-999999-${Date.now()}-abc12345`;
    const dotInternalShotDir = path.join(dotShotGame, 'versions', dotInternalShotId, 'screenshots');
    for (const d of [dotUserShotDir, dotMalformedShotDir, dotInternalShotDir]) fs.mkdirSync(d, { recursive: true });
    fs.writeFileSync(path.join(dotUserShotDir, 'User.png'), 'user');
    fs.writeFileSync(path.join(dotMalformedShotDir, 'Malformed.png'), 'malformed');
    fs.writeFileSync(path.join(dotInternalShotDir, 'Internal.png'), 'internal');
    const dotShotList = await listScreenshots(dotShotGame);
    ok('手工点前缀版本与格式不符名称的隔离截图正常列出，内部回滚保留目录仍被过滤',
      dotShotList.length === 2
        && dotShotList.some((x) => x.name === 'User.png' && x.versionId === '.spl-my-version')
        && dotShotList.some((x) => x.name === 'Malformed.png' && x.versionId === '.spl-recover-not-generated')
        && !dotShotList.some((x) => x.name === 'Internal.png' || x.versionId === dotInternalShotId));
    const dotUserResolved = await resolveShotFile(dotShotGame, path.join(dotUserShotDir, 'User.png')).catch(() => null);
    let dotInternalErr = null;
    try { await resolveShotFile(dotShotGame, path.join(dotInternalShotDir, 'Internal.png')); } catch (e) { dotInternalErr = e; }
    ok('手工点前缀版本截图可通过路径校验，内部回滚保留目录截图仍被拒绝',
      dotUserResolved === path.join(dotUserShotDir, 'User.png')
        && !!dotInternalErr && /不在当前游戏目录内/.test(dotInternalErr.message));

    console.log(`\n截图路径安全测试：${pass}/${pass} 组通过`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error('FAIL', e && e.stack ? e.stack : e);
  process.exit(1);
});

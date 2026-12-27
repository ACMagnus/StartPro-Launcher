'use strict';
/**
 * 空间清理离线测试：正常统计/清理、软链接目录边界、重定向到存档目录保护与整目录软链兼容。
 * 运行：node scripts/cleaner-test.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { scan, clean } = require('../core/cleaner');

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spl-cleaner-test-'));
  let pass = 0;
  const ok = (name, cond) => {
    assert(cond, name);
    pass++;
    console.log('PASS', name);
  };
  try {
    const game = path.join(root, 'game');
    const mk = (rel, data = 'x') => {
      const file = path.join(game, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, data);
      return file;
    };
    mk('logs/a.log', '12345');
    mk('logs/sub/b.log', '1234567');
    mk('crash-reports/c.txt', '123');
    mk('.spl-trash/t.txt', '1');
    mk('versions/1.21.4/logs/v.log', 'abcd');
    mk('versions/1.21.4/crash-reports/vc.txt', 'yy');

    const s1 = await scan(game);
    const cat = (res, key) => res.categories.find((c) => c.key === key);
    ok('正常扫描统计全局与版本目录中的日志、崩溃和回收站文件',
      s1.totalFiles === 6 && s1.totalBytes === 22 &&
      cat(s1, 'logs').files === 3 && cat(s1, 'logs').bytes === 16 &&
      cat(s1, 'crash').files === 2 && cat(s1, 'crash').bytes === 5 &&
      cat(s1, 'trash').files === 1 && cat(s1, 'trash').bytes === 1 &&
      s1.skipped.length === 0);

    const c0 = await clean(game, []);
    ok('显式传入空分类列表时不清理任何内容',
      c0.removedFiles === 0 && c0.freedBytes === 0 && c0.errors.length === 0 &&
      fs.existsSync(path.join(game, 'logs/a.log')) &&
      fs.existsSync(path.join(game, 'crash-reports/c.txt')) &&
      fs.existsSync(path.join(game, '.spl-trash/t.txt')));

    const c1 = await clean(game, ['logs']);
    ok('只清理选中的日志分类并准确统计释放空间',
      c1.removedFiles === 3 && c1.freedBytes === 16 && c1.errors.length === 0 && c1.skipped.length === 0 &&
      !fs.existsSync(path.join(game, 'logs/a.log')) &&
      !fs.existsSync(path.join(game, 'logs/sub/b.log')) &&
      !fs.existsSync(path.join(game, 'versions/1.21.4/logs/v.log')) &&
      fs.existsSync(path.join(game, 'crash-reports/c.txt')) &&
      fs.existsSync(path.join(game, '.spl-trash/t.txt')));
    const s2 = await scan(game);
    ok('清理后未选中的崩溃与回收站文件保持不变',
      cat(s2, 'logs').files === 0 && cat(s2, 'crash').files === 2 && cat(s2, 'trash').files === 1);

    let canLink = false;
    try {
      fs.symlinkSync(path.join(root, 'probe-target'), path.join(root, 'probe-link'), 'dir');
      fs.unlinkSync(path.join(root, 'probe-link'));
      canLink = true;
    } catch (e) {
      if (!e || (e.code !== 'EPERM' && e.code !== 'EACCES')) throw e;
    }

    if (canLink) {
      const game2 = path.join(root, 'game2');
      const outsideLogs = path.join(root, 'outside-logs');
      const outsideCrash = path.join(root, 'outside-crash');
      const outsideTrash = path.join(root, 'outside-trash');
      for (const d of [game2, outsideLogs, outsideCrash, outsideTrash]) fs.mkdirSync(d, { recursive: true });
      fs.writeFileSync(path.join(outsideLogs, 'ext.log'), 'EXT_LOG');
      fs.writeFileSync(path.join(outsideCrash, 'ext-crash.txt'), 'EXT_CRASH');
      fs.writeFileSync(path.join(outsideTrash, 'ext-trash.txt'), 'EXT_TRASH');
      fs.mkdirSync(path.join(game2, 'saves'), { recursive: true });
      fs.writeFileSync(path.join(game2, 'saves', 'keep.dat'), 'SAVE');
      fs.symlinkSync(outsideLogs, path.join(game2, 'logs'), 'dir');
      fs.symlinkSync(path.join(game2, 'saves'), path.join(game2, 'crash-reports'), 'dir');
      fs.symlinkSync(outsideTrash, path.join(game2, '.spl-trash'), 'dir');
      fs.mkdirSync(path.join(game2, 'versions', '1.21.4', 'crash-reports'), { recursive: true });
      fs.writeFileSync(path.join(game2, 'versions', '1.21.4', 'crash-reports', 'vc.txt'), 'V');
      fs.symlinkSync(outsideLogs, path.join(game2, 'versions', '1.21.4', 'logs'), 'dir');

      const s3 = await scan(game2);
      ok('扫描跳过指向外部或存档目录的软链接分类目录并报告原因',
        s3.skipped.length === 4 &&
        s3.skipped.every((x) => /已跳过清理/.test(x.reason)) &&
        new Set(s3.skipped.map((x) => x.key)).size === 3 &&
        cat(s3, 'logs').files === 0 && cat(s3, 'logs').bytes === 0 &&
        cat(s3, 'crash').files === 1 && cat(s3, 'crash').bytes === 1 &&
        cat(s3, 'trash').files === 0 && s3.totalFiles === 1 && s3.totalBytes === 1);

      const c2 = await clean(game2, ['logs', 'crash', 'trash']);
      ok('清理不跟随软链接删除外部文件或存档目录文件',
        c2.removedFiles === 1 && c2.freedBytes === 1 && c2.skipped.length === 4 &&
        fs.existsSync(path.join(outsideLogs, 'ext.log')) &&
        fs.existsSync(path.join(outsideCrash, 'ext-crash.txt')) &&
        fs.existsSync(path.join(outsideTrash, 'ext-trash.txt')) &&
        fs.existsSync(path.join(game2, 'saves', 'keep.dat')) &&
        !fs.existsSync(path.join(game2, 'versions', '1.21.4', 'crash-reports', 'vc.txt')));

      const game3 = path.join(root, 'game3');
      const outsideDir = path.join(root, 'outside-inner');
      fs.mkdirSync(path.join(game3, 'logs'), { recursive: true });
      fs.mkdirSync(outsideDir, { recursive: true });
      fs.writeFileSync(path.join(game3, 'logs', 'real.log'), '123456');
      const secret = path.join(root, 'outside-secret.txt');
      fs.writeFileSync(secret, 'TOP_SECRET');
      const secret2 = path.join(outsideDir, 'secret2.txt');
      fs.writeFileSync(secret2, 'TOP_SECRET_2');
      fs.symlinkSync(secret, path.join(game3, 'logs', 'link.txt'), 'file');
      fs.symlinkSync(outsideDir, path.join(game3, 'logs', 'dirlink'), 'dir');

      const s4 = await scan(game3);
      ok('目录内部的文件/目录软链接不被统计',
        cat(s4, 'logs').files === 1 && cat(s4, 'logs').bytes === 6 && s4.skipped.length === 0);
      const c3 = await clean(game3, ['logs']);
      ok('清理只删除真实日志文件且保留软链接指向的外部内容',
        c3.removedFiles === 1 && c3.freedBytes === 6 &&
        !fs.existsSync(path.join(game3, 'logs', 'real.log')) &&
        fs.existsSync(secret) && fs.existsSync(secret2));

      const game4 = path.join(root, 'game4');
      const realVersion = path.join(root, 'real-version-disk');
      fs.mkdirSync(path.join(game4, 'versions'), { recursive: true });
      fs.mkdirSync(path.join(realVersion, 'logs'), { recursive: true });
      fs.mkdirSync(path.join(realVersion, 'crash-reports'), { recursive: true });
      fs.writeFileSync(path.join(realVersion, 'logs', 'link-v.log'), '12345');
      fs.writeFileSync(path.join(realVersion, 'crash-reports', 'link-vc.txt'), '12');
      fs.writeFileSync(path.join(realVersion, 'keep.dat'), 'KEEP');
      fs.symlinkSync(realVersion, path.join(game4, 'versions', 'linked-version'), 'dir');
      fs.symlinkSync(game4, path.join(game4, 'versions', 'self-root'), 'dir');
      fs.mkdirSync(path.join(game4, 'logs'), { recursive: true });
      fs.writeFileSync(path.join(game4, 'logs', 'global.log'), '1234');
      const s6 = await scan(game4);
      ok('版本目录整体为软链接且指向其他磁盘时仍统计其日志与崩溃，并对重定向回根目录的软链接去重',
        s6.skipped.length === 0 && cat(s6, 'logs').files === 2 && cat(s6, 'logs').bytes === 9 &&
        cat(s6, 'crash').files === 1 && cat(s6, 'crash').bytes === 2 && s6.totalFiles === 3);
      const c5 = await clean(game4, ['logs', 'crash']);
      ok('清理版本目录软链接指向磁盘中的日志与崩溃但保留同目录其他文件，且不重复清理根日志',
        c5.removedFiles === 3 && c5.freedBytes === 11 && c5.errors.length === 0 &&
        !fs.existsSync(path.join(realVersion, 'logs', 'link-v.log')) &&
        !fs.existsSync(path.join(realVersion, 'crash-reports', 'link-vc.txt')) &&
        fs.existsSync(path.join(realVersion, 'keep.dat')) &&
        !fs.existsSync(path.join(game4, 'logs', 'global.log')));

      const game5 = path.join(root, 'game5');
      fs.mkdirSync(path.join(game5, 'versions', '1.21.4', 'logs'), { recursive: true });
      fs.writeFileSync(path.join(game5, 'versions', '1.21.4', 'logs', 'ok.log'), '12345');
      fs.symlinkSync(path.join(root, 'missing-version'), path.join(game5, 'versions', 'dead-link'), 'dir');
      const plainFile = path.join(root, 'plain-file-version');
      fs.writeFileSync(plainFile, 'not-a-dir');
      fs.symlinkSync(plainFile, path.join(game5, 'versions', 'file-link'), 'dir');
      const s7 = await scan(game5);
      ok('清理器统计并提示失效或指向普通文件的版本目录软链接，同时继续统计正常版本日志',
        s7.skipped.length === 2 &&
        s7.skipped.some((x) => /versions\/dead-link/.test(x.label || '') && /失效|不存在/.test(x.reason || '')) &&
        s7.skipped.some((x) => /versions\/file-link/.test(x.label || '') && /不是文件夹/.test(x.reason || '')) &&
        cat(s7, 'logs').files === 1 && cat(s7, 'logs').bytes === 5);
      const c6 = await clean(game5, ['logs']);
      ok('清理返回异常版本软链接提示且正常日志照常清理',
        c6.removedFiles === 1 && c6.freedBytes === 5 && c6.skipped.length === 2 &&
        !fs.existsSync(path.join(game5, 'versions', '1.21.4', 'logs', 'ok.log')) &&
        fs.existsSync(plainFile));

      const realGame = path.join(root, 'real-game');
      fs.mkdirSync(path.join(realGame, 'logs'), { recursive: true });
      fs.writeFileSync(path.join(realGame, 'logs', 'root.log'), '1234');
      const linkedGame = path.join(root, 'linked-game');
      fs.symlinkSync(realGame, linkedGame, 'dir');
      const s5 = await scan(linkedGame);
      const c4 = await clean(linkedGame, ['logs']);
      ok('整个游戏目录通过软链接放到其他磁盘时仍可正常清理日志',
        s5.skipped.length === 0 && cat(s5, 'logs').files === 1 && cat(s5, 'logs').bytes === 4 &&
        c4.removedFiles === 1 && c4.freedBytes === 4 && !fs.existsSync(path.join(realGame, 'logs', 'root.log')));
    } else {
      console.log('SKIP 当前系统无创建符号链接权限，跳过软链接边界用例');
    }

    const hiddenGame = path.join(root, 'hidden-cleaner-game');
    const hiddenMk = (rel, data = 'x') => {
      const file = path.join(hiddenGame, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, data);
      return file;
    };
    hiddenMk('logs/global.log', '12');
    const hiddenRealLog = hiddenMk('versions/1.21.4/logs/real.log', '123');
    const hiddenDeletingDir = 'versions/.spl-deleting-999999-1700000000000-abc123';
    const hiddenRecoverDir = 'versions/.spl-recover-999999-1700000000000-def456';
    const hiddenOldLog = hiddenMk(`${hiddenDeletingDir}/logs/old.log`, '12345');
    const hiddenOldCrash = hiddenMk(`${hiddenDeletingDir}/crash-reports/c.txt`, '123');
    const hiddenOldTrash = hiddenMk(`${hiddenDeletingDir}/.spl-trash/t.txt`, '1');
    const hiddenRecoverLog = hiddenMk(`${hiddenRecoverDir}/logs/recover.log`, '123456');
    const hs = await scan(hiddenGame);
    ok('空间清理不统计版本删除临时目录与回滚保留目录中的日志、崩溃和回收站',
      hs.totalFiles === 2 && hs.totalBytes === 5 && hs.skipped.length === 0 &&
      cat(hs, 'logs').files === 2 && cat(hs, 'logs').bytes === 5 &&
      cat(hs, 'crash').files === 0 && cat(hs, 'trash').files === 0);
    const hc = await clean(hiddenGame, ['logs', 'crash', 'trash']);
    ok('清理只删除正常版本日志，版本删除临时目录与回滚保留目录内容保持不变',
      hc.removedFiles === 2 && hc.freedBytes === 5 && hc.errors.length === 0 &&
      !fs.existsSync(hiddenRealLog) &&
      fs.existsSync(hiddenOldLog) && fs.existsSync(hiddenOldCrash) && fs.existsSync(hiddenOldTrash) &&
      fs.existsSync(hiddenRecoverLog));

    const dotCleanGame = path.join(root, 'dot-cleaner-game');
    const dotMk = (rel, data = 'x') => {
      const file = path.join(dotCleanGame, rel);
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file, data);
      return file;
    };
    const dotUserLog = dotMk('versions/.spl-my-version/logs/user.log', '1234');
    const dotMalformedLog = dotMk('versions/.spl-deleting-not-generated/logs/malformed.log', '123');
    const dotInternalCopyLog = dotMk(`versions/.spl-copying-999999-${Date.now()}-abcd1234/logs/copy.log`, '12345');
    const dotInternalDeletingLog = dotMk('versions/.spl-deleting-999999-1700000000000-abc123/logs/delete.log', '12345');
    const dotInternalRecoverLog = dotMk('versions/.spl-recover-999999-1700000000000-def456/logs/recover.log', '12345');
    const dcs = await scan(dotCleanGame);
    ok('空间清理只跳过严格格式的内部临时目录，普通点前缀版本与格式不符名称仍纳入统计',
      cat(dcs, 'logs').files === 2 && cat(dcs, 'logs').bytes === 7 && dcs.skipped.length === 0);
    const dcc = await clean(dotCleanGame, ['logs']);
    ok('清理点前缀普通版本日志但不触碰内部临时目录日志',
      dcc.removedFiles === 2 && dcc.freedBytes === 7 && dcc.errors.length === 0
        && !fs.existsSync(dotUserLog) && !fs.existsSync(dotMalformedLog)
        && fs.existsSync(dotInternalCopyLog) && fs.existsSync(dotInternalDeletingLog) && fs.existsSync(dotInternalRecoverLog));

    console.log(`\n空间清理安全测试：${pass}/${pass} 组通过`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error('FAIL', e && e.stack ? e.stack : e);
  process.exit(1);
});

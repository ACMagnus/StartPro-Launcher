'use strict';
/**
 * 本地回收站边界测试：正常退回移动、重名不覆盖、.spl-trash 被重定向/不是目录时拒绝写入。
 * 运行：node scripts/trash-test.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const {
  TRASH_DIR_NAME,
  REDIRECT_ERROR,
  ensureSafeLocalTrashDir,
  moveToLocalTrash,
  resolveTrashEntry,
  removeSymlinkAlias,
  findSymlinkAliases,
} = require('../core/trash');

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'spl-trash-test-'));
let pass = 0;
const ok = (name, cond) => {
  assert(cond, name);
  pass++;
  console.log('PASS', name);
};
const mk = (root, rel, content = 'data') => {
  const file = path.join(root, rel);
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, content);
  return file;
};
const dir = (root, rel) => {
  const d = path.join(root, rel);
  fs.mkdirSync(d, { recursive: true });
  return d;
};
const linkDir = (target, link) => {
  fs.symlinkSync(target, link, process.platform === 'win32' ? 'junction' : 'dir');
};
const rmLink = (p) => {
  if (process.platform === 'win32') {
    try { fs.rmdirSync(p); } catch { fs.rmSync(p, { force: true }); }
  } else {
    fs.unlinkSync(p);
  }
};

async function main() {
  // 1. 正常情况下在游戏目录下创建 .spl-trash 并移入，保留原名
  const g1 = dir(tmp, 'game1');
  const save1 = dir(g1, 'saves/世界一');
  mk(save1, 'level.dat', 'level');
  const moved1 = await moveToLocalTrash(g1, save1);
  const trash1 = path.join(g1, TRASH_DIR_NAME);
  ok('正常情况下移动到游戏目录内 .spl-trash 并保留原名称',
    moved1.ok === true && path.dirname(moved1.trashPath) === path.resolve(trash1)
      && /世界一$/.test(path.basename(moved1.trashPath)) && fs.existsSync(moved1.trashPath)
      && fs.existsSync(path.join(moved1.trashPath, 'level.dat')) && !fs.existsSync(save1));
  ok('ensureSafeLocalTrashDir 对普通 .spl-trash 返回目录且幂等', await ensureSafeLocalTrashDir(g1) === trash1);

  // 2. 同一毫秒内移动同名条目时不覆盖已有回收站文件
  const g2 = dir(tmp, 'game2');
  const a = dir(g2, 'saves/a');
  const b = dir(g2, 'saves/b');
  mk(a, 'payload.txt', 'AAA');
  mk(b, 'payload.txt', 'BBB');
  const [m2a, m2b] = await Promise.all([moveToLocalTrash(g2, a), moveToLocalTrash(g2, b)]);
  ok('连续移动同名目录生成不同归档路径，不互相覆盖',
    m2a.trashPath !== m2b.trashPath && fs.existsSync(m2a.trashPath) && fs.existsSync(m2b.trashPath)
      && fs.readFileSync(path.join(m2a.trashPath, 'payload.txt'), 'utf8') === 'AAA'
      && fs.readFileSync(path.join(m2b.trashPath, 'payload.txt'), 'utf8') === 'BBB');

  // 3. .spl-trash 指向游戏目录外：拒绝并保持源文件与外部目录不变
  const g3 = dir(tmp, 'game3');
  const outside = dir(tmp, 'outside-trash');
  const outsideKeep = mk(outside, 'keep.txt', 'KEEP');
  const save3 = dir(g3, 'saves/外链世界');
  mk(save3, 'level.dat', 'level');
  linkDir(outside, path.join(g3, TRASH_DIR_NAME));
  let err3 = null;
  try { await moveToLocalTrash(g3, save3); } catch (e) { err3 = e; }
  ok(' .spl-trash 指向游戏目录外时拒绝移动，源文件保留且外部目录不新增文件'.trim(),
    !!err3 && err3.message === REDIRECT_ERROR && fs.existsSync(path.join(save3, 'level.dat'))
      && fs.existsSync(outsideKeep) && fs.readdirSync(outside).length === 1);

  // 4. .spl-trash 指向游戏目录内的 saves（重定向到其他重要目录）同样拒绝
  const g4 = dir(tmp, 'game4');
  const saves4 = dir(g4, 'saves');
  const save4 = dir(saves4, '待删世界');
  mk(save4, 'level.dat', 'level');
  linkDir(saves4, path.join(g4, TRASH_DIR_NAME));
  let err4 = null;
  try { await moveToLocalTrash(g4, save4); } catch (e) { err4 = e; }
  ok('.spl-trash 指向游戏目录内 saves 时也拒绝移动，避免删除项混入存档目录',
    !!err4 && err4.message === REDIRECT_ERROR && fs.existsSync(save4) && fs.existsSync(path.join(save4, 'level.dat')));

  // 5. .spl-trash 是普通文件：拒绝且不覆盖该文件
  const g5 = dir(tmp, 'game5');
  const file5 = mk(g5, TRASH_DIR_NAME, 'NOT_A_DIR');
  const save5 = dir(g5, 'saves/世界五');
  mk(save5, 'level.dat', 'level');
  let err5 = null;
  try { await moveToLocalTrash(g5, save5); } catch (e) { err5 = e; }
  ok('.spl-trash 是普通文件时拒绝移动，源文件与同名文件均保持原样',
    !!err5 && err5.message === REDIRECT_ERROR && fs.existsSync(save5)
      && fs.readFileSync(file5, 'utf8') === 'NOT_A_DIR');

  // 6. .spl-trash 是悬空软链接：拒绝且不在外部创建目标
  const g6 = dir(tmp, 'game6');
  const danglingTarget = path.join(tmp, 'dangling-trash-target');
  const save6 = dir(g6, 'saves/悬空世界');
  mk(save6, 'level.dat', 'level');
  linkDir(danglingTarget, path.join(g6, TRASH_DIR_NAME));
  let err6 = null;
  try { await moveToLocalTrash(g6, save6); } catch (e) { err6 = e; }
  ok('.spl-trash 是指向外部的悬空软链接时拒绝移动且不创建外部目标目录',
    !!err6 && err6.message === REDIRECT_ERROR && fs.existsSync(save6) && !fs.existsSync(danglingTarget));

  // 7. 整个游戏目录本身是软链接（用户把游戏目录放到其他磁盘）时仍允许正常移动
  const realGame = dir(tmp, 'real-game');
  const linkedGame = path.join(tmp, 'linked-game');
  linkDir(realGame, linkedGame);
  const save7 = dir(realGame, 'saves/整目录软链世界');
  mk(save7, 'level.dat', 'level');
  const moved7 = await moveToLocalTrash(linkedGame, save7);
  const expectedTrash7 = path.join(linkedGame, TRASH_DIR_NAME);
  ok('整个游戏目录为软链接时 .spl-trash 仍可正常创建并移动',
    moved7.ok === true && path.dirname(moved7.trashPath) === path.resolve(expectedTrash7)
      && fs.existsSync(moved7.trashPath) && fs.existsSync(path.join(realGame, TRASH_DIR_NAME, path.basename(moved7.trashPath))));

  // 8. 缺少目标或未设置游戏目录时给出明确错误，不提前创建 .spl-trash
  const g8 = dir(tmp, 'game8');
  let err8 = null;
  try { await moveToLocalTrash(g8, path.join(g8, 'missing')); } catch (e) { err8 = e; }
  const noDirErr = await ensureSafeLocalTrashDir('   ').then(() => null, (e) => e);
  ok('目标不存在或未设置游戏目录时报错明确且不创建回收站目录',
    !!err8 && /不存在/.test(err8.message) && !fs.existsSync(path.join(g8, TRASH_DIR_NAME))
      && !!noDirErr && /游戏目录/.test(noDirErr.message));

  // 9. 备份文件（单文件）同样走相同边界，自身是文件时也能移动
  const g9 = dir(tmp, 'game9');
  const backup = mk(g9, 'backups/saves/世界-2026.zip', 'ZIPDATA');
  const moved9 = await moveToLocalTrash(g9, backup);
  ok('单文件备份移动正常并在回收站内保持可读',
    path.basename(moved9.trashPath).endsWith('世界-2026.zip')
      && fs.readFileSync(moved9.trashPath, 'utf8') === 'ZIPDATA' && !fs.existsSync(backup));

  // 10. 软链接别名解析：删除别名时应返回真实目标，普通条目原样返回，悬空别名给出明确错误
  const canLink = (() => {
    try {
      fs.symlinkSync(dir(tmp, 'link-probe-target'), path.join(tmp, 'link-probe'), process.platform === 'win32' ? 'junction' : 'dir');
      return true;
    } catch (e) {
      if (e && (e.code === 'EPERM' || e.code === 'EACCES')) return false;
      throw e;
    }
  })();
  if (canLink) {
    const g10 = dir(tmp, 'game10');
    const realWorld = dir(g10, 'saves/nested/真实世界');
    mk(realWorld, 'level.dat', 'REAL');
    const alias = path.join(g10, 'saves', '别名世界');
    linkDir(realWorld, alias);
    const entryAlias = await resolveTrashEntry(alias);
    ok('resolveTrashEntry 对软链接别名返回真实目标与别名路径',
      entryAlias.isAlias === true && entryAlias.alias === path.resolve(alias)
        && entryAlias.source === fs.realpathSync(realWorld));
    const plain = dir(g10, 'saves/普通世界');
    mk(plain, 'level.dat', 'PLAIN');
    const entryPlain = await resolveTrashEntry(plain);
    ok('resolveTrashEntry 对普通目录原样返回且不标记为别名',
      entryPlain.isAlias === false && entryPlain.alias === '' && entryPlain.source === path.resolve(plain));
    const broken = path.join(g10, 'saves', '悬空别名');
    fs.symlinkSync(path.join(g10, 'saves', '不存在'), broken, process.platform === 'win32' ? 'junction' : 'dir');
    let brokenErr = null;
    try { await resolveTrashEntry(broken); } catch (e) { brokenErr = e; }
    ok('resolveTrashEntry 对悬空软链接别名报错明确', !!brokenErr && /失效|不存在/.test(brokenErr.message));

    const alias2 = path.join(g10, 'saves', '待清理别名');
    linkDir(realWorld, alias2);
    await removeSymlinkAlias(alias2);
    ok('removeSymlinkAlias 只移除软链接别名并保留真实目录',
      !fs.existsSync(alias2) && fs.existsSync(path.join(realWorld, 'level.dat')));
    let plainErr = null;
    try { await removeSymlinkAlias(plain); } catch (e) { plainErr = e; }
    ok('removeSymlinkAlias 遇到被替换成真实目录的路径时拒绝删除',
      !!plainErr && /不是软链接/.test(plainErr.message) && fs.existsSync(path.join(plain, 'level.dat')));

    const versionAlias = path.join(g10, 'versions', '1.0', 'saves', '版本别名');
    fs.mkdirSync(path.dirname(versionAlias), { recursive: true });
    linkDir(realWorld, versionAlias);
    const otherTarget = dir(g10, 'saves/另一个世界');
    const otherAlias = path.join(g10, 'saves', '无关别名');
    linkDir(otherTarget, otherAlias);
    const foundAliases = await findSymlinkAliases([
      path.join(g10, 'saves'),
      path.join(g10, 'versions', '1.0', 'saves'),
      path.join(g10, 'saves'),
    ], realWorld);
    const foundKeys = foundAliases.map((p) => path.resolve(p)).sort();
    const wantKeys = [alias, versionAlias].map((p) => path.resolve(p)).sort();
    ok('findSymlinkAliases 跨普通根与版本隔离根找出同一真实目标的全部别名并去重',
      foundAliases.length === 2 && foundKeys.every((p, i) => p === wantKeys[i]));
    const missingAliases = await findSymlinkAliases([path.join(g10, 'saves'), path.join(g10, 'versions', '1.0', 'saves')], path.join(g10, 'saves', '不存在目标'));
    ok('findSymlinkAliases 目标不存在时返回空数组且不误删无关别名',
      missingAliases.length === 0 && fs.existsSync(otherAlias));
    for (const p of [alias, versionAlias, otherAlias]) {
      try { fs.unlinkSync(p); } catch (e) { if (process.platform === 'win32') { try { fs.rmdirSync(p); } catch {} } }
    }
  } else {
    console.log('SKIP 当前系统无创建符号链接权限，跳过别名解析用例');
  }

  // 11. 跨磁盘移动到本地回收站：rename 返回 EXDEV 时复制到回收站并删除源
  const tmpDev = fs.statSync(tmp).dev;
  let crossBase = '';
  for (const cand of ['/dev/shm', path.join(os.homedir(), '.cache')]) {
    try {
      if (!fs.existsSync(cand) || !fs.statSync(cand).isDirectory()) continue;
      if (fs.statSync(cand).dev === tmpDev) continue;
      crossBase = fs.mkdtempSync(path.join(cand, 'spl-trash-cross-'));
      break;
    } catch {}
  }
  if (crossBase) {
    const g11 = dir(tmp, 'game-cross');
    const crossWorld = dir(crossBase, '跨盘世界');
    mk(crossWorld, 'level.dat', 'CROSS_DATA');
    mk(crossWorld, 'region/r.0.0.mca', 'REGION');
    const moved11 = await moveToLocalTrash(g11, crossWorld);
    const dest11 = moved11 && moved11.trashPath;
    ok('目标与游戏目录不在同一磁盘时本地回收站改用复制后删除，内容和文件名保持完整',
      moved11.ok === true && !!dest11 && fs.existsSync(path.join(dest11, 'level.dat'))
        && fs.readFileSync(path.join(dest11, 'level.dat'), 'utf8') === 'CROSS_DATA'
        && fs.readFileSync(path.join(dest11, 'region/r.0.0.mca'), 'utf8') === 'REGION'
        && !fs.existsSync(crossWorld) && /跨盘世界$/.test(path.basename(dest11)));
    // 上面已经删除了源目录，重新创建一次供清理检查
    try { fs.rmSync(crossBase, { recursive: true, force: true }); } catch {}
  } else {
    console.log('SKIP 当前环境没有可用的跨设备目录，跳过跨磁盘回收站用例');
  }

  console.log(`\n本地回收站边界测试：${pass}/${pass} 通过`);
}

main()
  .then(() => {
    fs.rmSync(tmp, { recursive: true, force: true });
    process.exit(0);
  })
  .catch((e) => {
    console.error('FAIL', e && e.stack ? e.stack : e);
    try { fs.rmSync(tmp, { recursive: true, force: true }); } catch {}
    process.exit(1);
  });
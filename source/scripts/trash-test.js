'use strict';
/**
 * 本地回收站边界测试：正常退回移动、重名不覆盖、.spl-trash 被重定向/不是目录时拒绝写入。
 * 运行：node scripts/trash-test.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { TRASH_DIR_NAME, REDIRECT_ERROR, ensureSafeLocalTrashDir, moveToLocalTrash } = require('../core/trash');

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
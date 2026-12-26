'use strict';
/**
 * 版本目录操作回归：版本名校验、继承依赖查询、重命名同步更新 inheritsFrom / 安装元数据与失败回滚。
 * 运行：node scripts/version-test.js
 */
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const assert = require('assert');
const { spawn } = require('child_process');
const versionMod = require('../core/version');
const { validateVersionName, findDependentVersions, renameVersionOnDisk, copyVersionOnDisk, mergeVersionJson, readVersionJson, listLocalVersions, listLocalVersionsAsync, resolveLoader, cleanupStaleDeleteDirs, baseVersionId } = versionMod;

let passed = 0;
function ok(name, cond) {
  assert(cond, name);
  passed++;
  console.log('PASS', name);
}

function writeJson(file, obj) {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify(obj, null, 2) + '\n', 'utf8');
}

function makeVersion(gameDir, id, json, jar = 'jar') {
  const dir = path.join(gameDir, 'versions', id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ id, ...json }, null, 2) + '\n', 'utf8');
  fs.writeFileSync(path.join(dir, `${id}.jar`), jar, 'utf8');
  return dir;
}

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spl-version-test-'));
  const gameDir = path.join(root, 'game');
  try {
    // 1. 版本名校验：拦截路径分隔符、Windows 保留名、首尾点与过长名称
    for (const good of ['My Pack', '1.21.4-Fabric 0.16.10', '测试版本', 'v1.0-beta']) {
      ok(`合法版本名通过：${good}`, validateVersionName(good) === '');
    }
    const badNames = ['', '   ', '.', '..', 'a/b', 'a\\b', 'bad:name', 'CON', 'nul.txt', 'com1', '.hidden', 'name.', 'a  b', 'x'.repeat(81)];
    for (const bad of badNames) {
      const msg = validateVersionName(bad);
      assert(msg, `应拒绝版本名: ${JSON.stringify(bad)}`);
      passed++;
      console.log(`PASS 非法版本名被拒绝：${JSON.stringify(bad)} → ${msg}`);
    }

    // 2. 构造 base ← fabric ← pack 继承链，其中 fabric 使用自定义名称
    makeVersion(gameDir, 'base', { type: 'release', mainClass: 'net.minecraft.client.main.Main', libraries: [] });
    const fabricDir = makeVersion(gameDir, 'fabric-cn-1', { type: 'fabric', inheritsFrom: 'base', mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient' });
    writeJson(path.join(fabricDir, '.pcl2_install.json'), { source: 'fabric', parentId: 'base', loaderVersion: '0.16.10' });
    const packDir = makeVersion(gameDir, 'pack-1', { type: 'modpack', inheritsFrom: 'fabric-cn-1' });
    writeJson(path.join(packDir, '.pcl2_install.json'), { source: 'modrinth-pack', parentId: 'fabric-cn-1', baseVersion: 'base' });

    ok('查询直接继承 base 的版本', JSON.stringify(await findDependentVersions(gameDir, 'base')) === JSON.stringify(['fabric-cn-1']));
    ok('查询直接继承 fabric-cn-1 的版本', JSON.stringify(await findDependentVersions(gameDir, 'fabric-cn-1')) === JSON.stringify(['pack-1']));
    ok('没有衍生版本时返回空列表', (await findDependentVersions(gameDir, 'pack-1')).length === 0);
    ok('不存在的父版本返回空列表', (await findDependentVersions(gameDir, 'missing')).length === 0);

    // 3. 重命名 base：子版本 json 与安装元数据同步更新，孙版本不受影响
    const r1 = await renameVersionOnDisk(gameDir, 'base', 'base-new');
    ok('重命名 base 成功并报告受影响子版本', r1.id === 'base-new' && r1.oldId === 'base' && JSON.stringify(r1.updatedDependents) === JSON.stringify(['fabric-cn-1']));
    const newBaseDir = path.join(gameDir, 'versions', 'base-new');
    ok('重命名后旧目录消失、新目录与 json/jar 文件存在',
      !fs.existsSync(path.join(gameDir, 'versions', 'base')) && fs.existsSync(path.join(newBaseDir, 'base-new.json')) && fs.existsSync(path.join(newBaseDir, 'base-new.jar')));
    ok('重命名后版本 JSON 的 id 同步更新',
      JSON.parse(fs.readFileSync(path.join(newBaseDir, 'base-new.json'), 'utf8')).id === 'base-new');
    const fabricJsonAfterBase = JSON.parse(fs.readFileSync(path.join(fabricDir, 'fabric-cn-1.json'), 'utf8'));
    const fabricMetaAfterBase = JSON.parse(fs.readFileSync(path.join(fabricDir, '.pcl2_install.json'), 'utf8'));
    ok('子版本 inheritsFrom 与安装元数据 parentId 同步指向新名称',
      fabricJsonAfterBase.inheritsFrom === 'base-new' && fabricMetaAfterBase.parentId === 'base-new');
    ok('孙版本仍指向 fabric-cn-1 且继承链合并正常',
      JSON.parse(fs.readFileSync(path.join(packDir, 'pack-1.json'), 'utf8')).inheritsFrom === 'fabric-cn-1'
        && mergeVersionJson('pack-1', gameDir).mainClass === 'net.fabricmc.loader.impl.launch.knot.KnotClient');

    // 4. 重命名中间层 fabric：pack 的 inheritsFrom / parentId 同步更新，自身安装元数据保留正确父版本
    const r2 = await renameVersionOnDisk(gameDir, 'fabric-cn-1', 'My Fabric');
    ok('重命名 fabric 为自定义名称成功并更新子整合包', JSON.stringify(r2.updatedDependents) === JSON.stringify(['pack-1']));
    const newFabricDir = path.join(gameDir, 'versions', 'My Fabric');
    ok('自定义名称目录与 json/jar 建立', fs.existsSync(path.join(newFabricDir, 'My Fabric.json')) && fs.existsSync(path.join(newFabricDir, 'My Fabric.jar')));
    const packJsonAfter = JSON.parse(fs.readFileSync(path.join(packDir, 'pack-1.json'), 'utf8'));
    const packMetaAfter = JSON.parse(fs.readFileSync(path.join(packDir, '.pcl2_install.json'), 'utf8'));
    const fabricMetaAfter = JSON.parse(fs.readFileSync(path.join(newFabricDir, '.pcl2_install.json'), 'utf8'));
    ok('整合包 inheritsFrom 与 parentId 指向新 fabric 名称',
      packJsonAfter.inheritsFrom === 'My Fabric' && packMetaAfter.parentId === 'My Fabric');
    ok('被重命名版本自己的 parentId 仍指向 base-new',
      fabricMetaAfter.parentId === 'base-new');
    ok('重命名后整条继承链可正常合并', mergeVersionJson('pack-1', gameDir).mainClass === 'net.fabricmc.loader.impl.launch.knot.KnotClient');

    // 4.1 重命名/复制原版保留真实 Minecraft 版本，避免自定义名称后安装加载器与搜索 Mod 失效
    const gMeta = path.join(root, 'game-version-meta');
    const vanillaDir = makeVersion(gMeta, '1.21.4', { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
    writeJson(path.join(vanillaDir, '.pcl2_install.json'), { installedAt: '2026-01-01T00:00:00.000Z', source: 'mojang', mirror: 'bmclapi' });
    await renameVersionOnDisk(gMeta, '1.21.4', '我的原版');
    const renamedMetaDir = path.join(gMeta, 'versions', '我的原版');
    const renamedMeta = JSON.parse(fs.readFileSync(path.join(renamedMetaDir, '.pcl2_install.json'), 'utf8'));
    ok('重命名原版后安装元数据保留原字段并记录真实游戏版本',
      renamedMeta.gameVersion === '1.21.4' && renamedMeta.source === 'mojang' && renamedMeta.mirror === 'bmclapi'
        && baseVersionId('我的原版', gMeta) === '1.21.4');
    await renameVersionOnDisk(gMeta, '我的原版', '我的原版2');
    const renamedMeta2 = JSON.parse(fs.readFileSync(path.join(gMeta, 'versions', '我的原版2', '.pcl2_install.json'), 'utf8'));
    ok('自定义名称版本再次重命名时不会把当前名称覆盖成游戏版本',
      renamedMeta2.gameVersion === '1.21.4' && baseVersionId('我的原版2', gMeta) === '1.21.4');
    makeVersion(gMeta, 'Fabric 继承测试', { type: 'fabric', inheritsFrom: '我的原版2', mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient' });
    ok('继承自定义名称原版的加载器版本仍解析到真实游戏版本',
      baseVersionId('Fabric 继承测试', gMeta) === '1.21.4');
    await copyVersionOnDisk(gMeta, '我的原版2', '原版副本');
    const copyMeta = JSON.parse(fs.readFileSync(path.join(gMeta, 'versions', '原版副本', '.pcl2_install.json'), 'utf8'));
    ok('复制自定义名称原版时把真实游戏版本写入副本元数据',
      copyMeta.gameVersion === '1.21.4' && copyMeta.source === 'mojang' && baseVersionId('原版副本', gMeta) === '1.21.4');
    makeVersion(gMeta, '26.1', { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
    await renameVersionOnDisk(gMeta, '26.1', '新年版本');
    const newYearMeta = JSON.parse(fs.readFileSync(path.join(gMeta, 'versions', '新年版本', '.pcl2_install.json'), 'utf8'));
    ok('没有安装元数据的原版重命名时会补写游戏版本元数据', newYearMeta.gameVersion === '26.1' && baseVersionId('新年版本', gMeta) === '26.1');
    makeVersion(gMeta, '26.2', { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
    await copyVersionOnDisk(gMeta, '26.2', '新年副本');
    const newYearCopyMeta = JSON.parse(fs.readFileSync(path.join(gMeta, 'versions', '新年副本', '.pcl2_install.json'), 'utf8'));
    ok('没有安装元数据的原版复制时会创建带游戏版本的元数据', newYearCopyMeta.gameVersion === '26.2' && baseVersionId('新年副本', gMeta) === '26.2');
    makeVersion(gMeta, 'bad-meta', { type: 'release' });
    writeJson(path.join(gMeta, 'versions', 'bad-meta', '.pcl2_install.json'), { gameVersion: '../evil' });
    ok('元数据中的非法 gameVersion 被忽略，不用于查询或拼接路径', baseVersionId('bad-meta', gMeta) === 'bad-meta');

    // 5. 重名、同名、非法名称均拒绝且不改动现有目录
    makeVersion(gameDir, 'occupied', { type: 'release' });
    for (const [label, target] of [['同名已存在', 'occupied'], ['与原名称相同', 'pack-1'], ['Windows 保留名称', 'CON'], ['包含路径分隔符', 'bad/name'], ['以点结尾', 'bad.']]) {
      const newName = label === '与原名称相同' ? 'pack-1' : target;
      let msg = '';
      try { await renameVersionOnDisk(gameDir, 'pack-1', newName); } catch (e) { msg = e.message; }
      assert(msg, `${label} 应抛错`);
      passed++;
      console.log(`PASS 重命名被拒绝（${label}）：${msg}`);
    }
    ok('被拒绝的重命名不会改动原版本目录', fs.existsSync(path.join(packDir, 'pack-1.json')) && fs.existsSync(path.join(gameDir, 'versions', 'occupied', 'occupied.json')));

    // 6. 中途写入失败回滚：目标子版本 JSON 不可写时，目录、文件名与已写内容全部恢复
    if (typeof process.getuid === 'function' && process.getuid() !== 0) {
      const g2 = path.join(root, 'game-rollback');
      const aDir = makeVersion(g2, 'a', { type: 'release' });
      const bDir = makeVersion(g2, 'b', { type: 'fabric', inheritsFrom: 'a' });
      fs.chmodSync(path.join(bDir, 'b.json'), 0o444);
      fs.chmodSync(bDir, 0o555);
      let rollbackErr = '';
      try {
        await renameVersionOnDisk(g2, 'a', 'a2');
      } catch (e) {
        rollbackErr = e.message;
      } finally {
        fs.chmodSync(bDir, 0o755);
        fs.chmodSync(path.join(bDir, 'b.json'), 0o644);
      }
      const bJson = JSON.parse(fs.readFileSync(path.join(bDir, 'b.json'), 'utf8'));
      const aJsonPath = path.join(aDir, 'a.json');
      ok('依赖 JSON 写入失败时重命名抛错并完整回滚',
        !!rollbackErr && fs.existsSync(aJsonPath) && !fs.existsSync(path.join(g2, 'versions', 'a2'))
          && fs.existsSync(path.join(aDir, 'a.jar')) && JSON.parse(fs.readFileSync(aJsonPath, 'utf8')).id === 'a'
          && bJson.inheritsFrom === 'a');
    } else {
      console.log('SKIP 当前为 root，跳过权限型回滚测试');
    }

    // 6.1 重命名入口边界：非目录源、缺少/损坏版本 JSON、失效目标软链接都在改名之前拒绝
    const gGuard = path.join(root, 'game-rename-guards');
    const guardGood = makeVersion(gGuard, 'good', { type: 'release' });
    const guardFile = path.join(gGuard, 'versions', 'plain-file');
    fs.writeFileSync(guardFile, 'not a directory', 'utf8');
    let guardFileErr = '';
    try { await renameVersionOnDisk(gGuard, 'plain-file', 'plain-file-new'); } catch (e) { guardFileErr = e.message; }
    ok('重命名源路径是普通文件时拒绝且不创建目标',
      /版本目录不是文件夹，无法重命名/.test(guardFileErr) && fs.existsSync(guardFile) && !fs.existsSync(path.join(gGuard, 'versions', 'plain-file-new')));

    const guardNoJson = path.join(gGuard, 'versions', 'no-json');
    fs.mkdirSync(guardNoJson, { recursive: true });
    fs.writeFileSync(path.join(guardNoJson, 'marker.txt'), 'keep-me', 'utf8');
    let guardNoJsonErr = '';
    try { await renameVersionOnDisk(gGuard, 'no-json', 'no-json-new'); } catch (e) { guardNoJsonErr = e.message; }
    ok('重命名缺少版本 JSON 的目录时拒绝且保留原目录',
      /版本缺少版本 JSON，无法重命名/.test(guardNoJsonErr)
        && fs.existsSync(path.join(guardNoJson, 'marker.txt')) && !fs.existsSync(path.join(gGuard, 'versions', 'no-json-new')));

    const guardBadDir = makeVersion(gGuard, 'bad-json', { type: 'release' });
    fs.writeFileSync(path.join(guardBadDir, 'bad-json.json'), '{broken', 'utf8');
    let guardBadErr = '';
    try { await renameVersionOnDisk(gGuard, 'bad-json', 'bad-json-new'); } catch (e) { guardBadErr = e.message; }
    ok('重命名版本 JSON 损坏时在改名之前报错并保留原目录',
      /版本 JSON 解析失败，无法重命名/.test(guardBadErr)
        && fs.existsSync(path.join(guardBadDir, 'bad-json.json')) && !fs.existsSync(path.join(gGuard, 'versions', 'bad-json-new')));

    const guardDangleSrc = makeVersion(gGuard, 'dangle-src', { type: 'release' });
    const guardDangleDst = path.join(gGuard, 'versions', 'dangle-dst');
    let guardDangleReady = false;
    try {
      fs.symlinkSync(path.join(root, 'rename-missing-target'), guardDangleDst, process.platform === 'win32' ? 'junction' : 'dir');
      guardDangleReady = true;
    } catch {}
    if (guardDangleReady) {
      let guardDangleErr = '';
      try { await renameVersionOnDisk(gGuard, 'dangle-src', 'dangle-dst'); } catch (e) { guardDangleErr = e.message; }
      ok('目标位置是失效软链接时按同名版本已存在拒绝且不改动链接与原版本',
        /同名版本已存在/.test(guardDangleErr) && fs.lstatSync(guardDangleDst).isSymbolicLink()
          && fs.existsSync(path.join(guardDangleSrc, 'dangle-src.json')) && fs.existsSync(path.join(guardDangleSrc, 'dangle-src.jar')));
      try { fs.unlinkSync(guardDangleDst); } catch {}
    } else {
      console.log('SKIP 当前平台无法创建目录符号链接，跳过失效目标软链接重命名断言');
    }

    // 6.2 提交回调失败（例如配置落盘失败）：目录、JSON/jar 与子版本引用全部回滚
    const gCommit = path.join(root, 'game-rename-commit');
    const commitADir = makeVersion(gCommit, 'commit-a', { type: 'release' });
    const commitChildDir = makeVersion(gCommit, 'commit-child', { type: 'fabric', inheritsFrom: 'commit-a' });
    writeJson(path.join(commitChildDir, '.pcl2_install.json'), { source: 'fabric', parentId: 'commit-a', loaderVersion: '0.16.10' });
    let commitErr = '';
    let commitInfo = null;
    try {
      await renameVersionOnDisk(gCommit, 'commit-a', 'commit-a2', {
        beforeCommit: async (info) => {
          commitInfo = info;
          throw new Error('保存配置失败：模拟只读目录');
        },
      });
    } catch (e) { commitErr = e.message; }
    const commitChildJson = JSON.parse(fs.readFileSync(path.join(commitChildDir, 'commit-child.json'), 'utf8'));
    const commitChildMeta = JSON.parse(fs.readFileSync(path.join(commitChildDir, '.pcl2_install.json'), 'utf8'));
    ok('提交回调收到新名称与受影响子版本信息',
      !!commitInfo && commitInfo.id === 'commit-a2' && commitInfo.oldId === 'commit-a' && JSON.stringify(commitInfo.updatedDependents) === JSON.stringify(['commit-child']));
    ok('提交回调失败时完整回滚目录名、JSON/jar 与子版本 inheritsFrom/parentId',
      /保存配置失败/.test(commitErr)
        && !fs.existsSync(path.join(gCommit, 'versions', 'commit-a2'))
        && fs.existsSync(path.join(commitADir, 'commit-a.json')) && fs.existsSync(path.join(commitADir, 'commit-a.jar'))
        && JSON.parse(fs.readFileSync(path.join(commitADir, 'commit-a.json'), 'utf8')).id === 'commit-a'
        && commitChildJson.inheritsFrom === 'commit-a' && commitChildMeta.parentId === 'commit-a'
        && !fs.existsSync(path.join(commitADir, '.pcl2_install.json')));

    // 7. 加载器识别沿 inheritsFrom 链解析：自定义名称父版本可识别、modpack 展示名不误判、循环/缺失安全
    const g3 = path.join(root, 'game-chain');
    makeVersion(g3, '1.21.4', { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
    makeVersion(g3, '我的主加载器', { type: 'fabric', inheritsFrom: '1.21.4', mainClass: 'net.fabricmc.loader.impl.launch.knot.KnotClient' });
    makeVersion(g3, '我的 Quilt 主版本', { inheritsFrom: '1.21.4', mainClass: 'org.quiltmc.loader.impl.launch.knot.KnotClient' });
    makeVersion(g3, '1.20.1-Fabric 0.16.10', { type: 'release', inheritsFrom: '1.20.1', mainClass: 'net.minecraft.client.main.Main' });
    makeVersion(g3, 'pack-custom-fabric', { type: 'modpack', inheritsFrom: '我的主加载器' });
    makeVersion(g3, 'Forge 冒险整合包', { type: 'modpack', inheritsFrom: '我的主加载器' });
    makeVersion(g3, 'Quilt 风格名称但继承原版', { type: 'modpack', inheritsFrom: '1.21.4' });
    makeVersion(g3, 'pack-custom-quilt', { type: 'modpack', inheritsFrom: '我的 Quilt 主版本' });
    makeVersion(g3, 'pack-name-parent', { type: 'modpack', inheritsFrom: '1.20.1-Fabric 0.16.10' });
    makeVersion(g3, 'pack-missing-parent', { type: 'modpack', inheritsFrom: '1.19.2-Fabric 0.14.0' });
    makeVersion(g3, 'cycle-a', { type: 'modpack', inheritsFrom: 'cycle-b' });
    makeVersion(g3, 'cycle-b', { type: 'modpack', inheritsFrom: 'cycle-a' });

    const syncLoaders = Object.fromEntries(listLocalVersions(g3).map((v) => [v.id, v.loader]));
    const asyncLoaders = Object.fromEntries((await listLocalVersionsAsync(g3)).map((v) => [v.id, v.loader]));
    ok('自定义名称 Fabric 父版本的整合包识别为 Fabric（同步/异步一致）',
      syncLoaders['pack-custom-fabric'] === 'Fabric' && asyncLoaders['pack-custom-fabric'] === 'Fabric');
    ok('整合包展示名含 Forge 时仍按父版本显式类型识别为 Fabric',
      syncLoaders['Forge 冒险整合包'] === 'Fabric' && asyncLoaders['Forge 冒险整合包'] === 'Fabric');
    ok('仅整合包展示名含 Quilt、实际继承原版时不误判加载器',
      syncLoaders['Quilt 风格名称但继承原版'] === '' && asyncLoaders['Quilt 风格名称但继承原版'] === '');
    ok('自定义名称 Quilt 主类的父版本链识别为 Quilt',
      syncLoaders['pack-custom-quilt'] === 'Quilt' && asyncLoaders['pack-custom-quilt'] === 'Quilt');
    ok('父版本无显式类型时回退到父目录名关键词识别 Fabric',
      syncLoaders['pack-name-parent'] === 'Fabric' && asyncLoaders['pack-name-parent'] === 'Fabric');
    ok('父版本 JSON 缺失时保留 inheritsFrom 字符串回退识别',
      resolveLoader({ type: 'modpack', inheritsFrom: '1.19.2-Fabric 0.14.0' }, 'pack-missing-parent', path.join(root, 'no-such-game')) === 'Fabric');
    ok('继承链成环时安全终止且不误判',
      syncLoaders['cycle-a'] === '' && syncLoaders['cycle-b'] === '' && asyncLoaders['cycle-a'] === '' && asyncLoaders['cycle-b'] === '');
    ok('原版与自定义名称加载器本身识别不受影响',
      syncLoaders['1.21.4'] === '' && syncLoaders['我的主加载器'] === 'Fabric' && syncLoaders['我的 Quilt 主版本'] === 'Quilt');

    // 8. 损坏的版本 JSON 根节点（null / 数组 / 标量）：列表跳过坏条目，读取与合并给出明确错误，不拖垮其它版本
    const gBadRoot = path.join(root, 'game-bad-root');
    makeVersion(gBadRoot, 'good-1.21.4', { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
    makeVersion(gBadRoot, 'bad-dependent', { type: 'fabric', inheritsFrom: 'good-1.21.4' });
    const badRoots = { 'bad-null': 'null', 'bad-array': '[]', 'bad-string': '"oops"', 'bad-number': '42', 'bad-bool': 'true', 'bad-syntax': '{' };
    for (const [id, text] of Object.entries(badRoots)) {
      const dir = path.join(gBadRoot, 'versions', id);
      fs.mkdirSync(dir, { recursive: true });
      fs.writeFileSync(path.join(dir, `${id}.json`), text, 'utf8');
      fs.writeFileSync(path.join(dir, `${id}.jar`), 'jar', 'utf8');
    }
    let syncList = [];
    let syncErr = '';
    try { syncList = listLocalVersions(gBadRoot); } catch (e) { syncErr = e.message; }
    ok('同步版本列表跳过 null/数组/标量根节点的损坏版本，不影响合法版本',
      syncErr === '' && syncList.map((v) => v.id).sort().join(',') === 'bad-dependent,good-1.21.4');
    let asyncList = [];
    let asyncErr = '';
    try { asyncList = await listLocalVersionsAsync(gBadRoot); } catch (e) { asyncErr = e.message; }
    ok('异步版本列表同样跳过根节点不是对象的损坏版本',
      asyncErr === '' && asyncList.map((v) => v.id).sort().join(',') === 'bad-dependent,good-1.21.4');
    const badReadErrors = {};
    for (const id of ['bad-null', 'bad-array', 'bad-string', 'bad-bool', 'bad-syntax']) {
      try { readVersionJson(id, gBadRoot); badReadErrors[id] = ''; } catch (e) { badReadErrors[id] = e.message; }
    }
    ok('readVersionJson 对根节点非对象与语法损坏版本给出明确中文错误',
      /版本 JSON 格式不正确/.test(badReadErrors['bad-null']) && /版本 JSON 格式不正确/.test(badReadErrors['bad-array'])
        && /版本 JSON 格式不正确/.test(badReadErrors['bad-string']) && /版本 JSON 格式不正确/.test(badReadErrors['bad-bool'])
        && /版本 JSON 解析失败/.test(badReadErrors['bad-syntax']));
    let mergeNullErr = '';
    try { mergeVersionJson('bad-null', gBadRoot); } catch (e) { mergeNullErr = e.message; }
    let mergeArrErr = '';
    try { mergeVersionJson('bad-array', gBadRoot); } catch (e) { mergeArrErr = e.message; }
    ok('mergeVersionJson 遇到根节点非对象的损坏版本不再抛出 TypeError',
      /版本 JSON 格式不正确/.test(mergeNullErr) && /版本 JSON 格式不正确/.test(mergeArrErr));
    let depErr = '';
    let deps = [];
    try { deps = await findDependentVersions(gBadRoot, 'good-1.21.4'); } catch (e) { depErr = e.message; }
    ok('继承依赖查询遇到损坏版本 JSON 不崩溃并保留合法子版本',
      depErr === '' && JSON.stringify(deps) === JSON.stringify(['bad-dependent']));

    // 8.1 版本复制事务：先写隐藏暂存目录，完成后原子改名为目标；目标在提交前始终不出现
    const gCopy = path.join(root, 'game-copy');
    const vCopy = path.join(gCopy, 'versions');
    makeVersion(gCopy, 'copy-src', { type: 'release', mainClass: 'net.minecraft.client.main.Main' });
    fs.mkdirSync(path.join(vCopy, 'copy-src', 'mods'), { recursive: true });
    fs.writeFileSync(path.join(vCopy, 'copy-src', 'mods', 'demo.jar'), 'copy-mod', 'utf8');
    const origCp = fsp.cp;
    let cpSeen = null;
    let commitCalled = false;
    fsp.cp = async function copyProbe(src, dest, options) {
      if (!cpSeen) {
        cpSeen = {
          dest: String(dest),
          base: path.basename(String(dest)),
          targetExists: fs.existsSync(path.join(vCopy, 'copy-dst')),
          markerExists: fs.existsSync(path.join(String(dest), '.spl-copying')),
          src: String(src),
        };
      }
      return origCp.call(this, src, dest, options);
    };
    let copyRes = null;
    let copyErr = null;
    try {
      copyRes = await copyVersionOnDisk(gCopy, 'copy-src', 'copy-dst', { beforeCommit: () => { commitCalled = true; } });
    } catch (e) {
      copyErr = e;
    } finally {
      fsp.cp = origCp;
    }
    const copyDstPath = path.join(vCopy, 'copy-dst');
    const copyJson = fs.existsSync(path.join(copyDstPath, 'copy-dst.json'))
      ? JSON.parse(fs.readFileSync(path.join(copyDstPath, 'copy-dst.json'), 'utf8')) : null;
    ok('复制版本先写入带标记的隐藏暂存目录，目标版本目录在提交前不存在',
      !copyErr && !!cpSeen && /^\.spl-copying-\d+-\d+-[a-z0-9]{1,12}$/.test(cpSeen.base)
        && path.dirname(cpSeen.dest) === vCopy && cpSeen.targetExists === false && cpSeen.markerExists === true);
    ok('复制完成后原子提交目标目录并清理暂存标记，JSON/jar 与独立设置回调正常',
      !!copyRes && copyRes.ok === true && copyRes.id === 'copy-dst' && commitCalled
        && !!copyJson && copyJson.id === 'copy-dst'
        && fs.existsSync(path.join(copyDstPath, 'copy-dst.jar'))
        && !fs.existsSync(path.join(copyDstPath, 'copy-src.json'))
        && !fs.existsSync(path.join(copyDstPath, 'copy-src.jar'))
        && fs.readFileSync(path.join(copyDstPath, 'mods', 'demo.jar'), 'utf8') === 'copy-mod'
        && !fs.existsSync(path.join(copyDstPath, '.spl-copying'))
        && fs.existsSync(path.join(vCopy, 'copy-src', 'copy-src.json'))
        && fs.readdirSync(vCopy).filter((n) => n.startsWith('.spl-copying-')).length === 0);

    // 复制中途失败：清理本次暂存目录，不留下目标半成品
    makeVersion(gCopy, 'copy-fail-src', { type: 'release' });
    let failCopyErr = null;
    fsp.cp = async function failingCopy(src, dest) {
      fs.writeFileSync(path.join(String(dest), 'partial.bin'), 'partial', 'utf8');
      throw new Error('mock ENOSPC');
    };
    try {
      await copyVersionOnDisk(gCopy, 'copy-fail-src', 'copy-fail-dst');
    } catch (e) {
      failCopyErr = e;
    } finally {
      fsp.cp = origCp;
    }
    ok('复制中途写盘失败会回滚暂存目录且不留下目标版本半成品',
      !!failCopyErr && /mock ENOSPC/.test(failCopyErr.message)
        && !fs.existsSync(path.join(vCopy, 'copy-fail-dst'))
        && fs.readdirSync(vCopy).filter((n) => n.startsWith('.spl-copying-')).length === 0
        && fs.existsSync(path.join(vCopy, 'copy-fail-src', 'copy-fail-src.json')));

    // 预检后目标被并发创建：提交前复查拒绝覆盖并保留对方内容
    makeVersion(gCopy, 'copy-race-src', { type: 'release' });
    const raceDst = path.join(vCopy, 'copy-race-dst');
    let raceErr = null;
    fsp.cp = async function racingCopy(src, dest, options) {
      fs.mkdirSync(raceDst, { recursive: true });
      fs.writeFileSync(path.join(raceDst, 'competitor.txt'), 'KEEP', 'utf8');
      return origCp.call(this, src, dest, options);
    };
    try {
      await copyVersionOnDisk(gCopy, 'copy-race-src', 'copy-race-dst');
    } catch (e) {
      raceErr = e;
    } finally {
      fsp.cp = origCp;
    }
    ok('复制提交前目标被并发创建时拒绝覆盖且保留已有目录内容',
      !!raceErr && /同名版本已存在/.test(raceErr.message)
        && fs.readFileSync(path.join(raceDst, 'competitor.txt'), 'utf8') === 'KEEP'
        && !fs.existsSync(path.join(raceDst, 'copy-race-src.json'))
        && fs.readdirSync(vCopy).filter((n) => n.startsWith('.spl-copying-')).length === 0);

    // 9. 清理版本删除残留临时目录：仅删除已退出进程生成的真实目录，跳过活动事务/存活进程/异常命名/软链接/无 JSON 目录
    const gCleanup = path.join(root, 'game-cleanup');
    const vCleanup = path.join(gCleanup, 'versions');
    fs.mkdirSync(vCleanup, { recursive: true });
    const staleName = `.spl-deleting-999999999-${Date.now()}-abcd1234`;
    const activeName = `.spl-deleting-999999998-${Date.now()}-efgh5678`;
    const aliveChild = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 15000)'], { stdio: 'ignore' });
    const aliveName = `.spl-deleting-${aliveChild.pid}-${Date.now()}-alive123`;
    const noJsonName = `.spl-deleting-999999997-${Date.now()}-nojson12`;
    const malformedName = '.spl-deleting-not-generated-by-spl';
    const fileDeleteName = `.spl-deleting-999999996-${Date.now()}-file1234`;
    const staleDir = path.join(vCleanup, staleName);
    fs.mkdirSync(path.join(staleDir, 'saves', '旧世界'), { recursive: true });
    fs.writeFileSync(path.join(staleDir, 'old.json'), JSON.stringify({ id: 'old', type: 'release' }), 'utf8');
    fs.writeFileSync(path.join(staleDir, 'saves', '旧世界', 'level.dat'), 'old-level', 'utf8');
    const activeDir = path.join(vCleanup, activeName);
    fs.mkdirSync(activeDir, { recursive: true });
    fs.writeFileSync(path.join(activeDir, 'active.json'), '{}', 'utf8');
    const aliveDir = path.join(vCleanup, aliveName);
    fs.mkdirSync(aliveDir, { recursive: true });
    fs.writeFileSync(path.join(aliveDir, 'alive.json'), '{}', 'utf8');
    const noJsonDir = path.join(vCleanup, noJsonName);
    fs.mkdirSync(path.join(noJsonDir, 'saves'), { recursive: true });
    fs.writeFileSync(path.join(noJsonDir, 'saves', 'keep.txt'), 'keep', 'utf8');
    const keepMarkerName = `.spl-deleting-999999993-${Date.now()}-keep1234`;
    const keepMarkerDir = path.join(vCleanup, keepMarkerName);
    fs.mkdirSync(keepMarkerDir, { recursive: true });
    fs.writeFileSync(path.join(keepMarkerDir, 'recover.json'), '{}', 'utf8');
    fs.writeFileSync(path.join(keepMarkerDir, '.spl-keep'), 'rollback-failed', 'utf8');
    const malformedDir = path.join(vCleanup, malformedName);
    fs.mkdirSync(malformedDir, { recursive: true });
    fs.writeFileSync(path.join(malformedDir, 'keep.json'), '{}', 'utf8');
    fs.writeFileSync(path.join(vCleanup, fileDeleteName), 'not-dir', 'utf8');
    const outsideDir = path.join(root, 'outside-cleanup-target');
    fs.mkdirSync(outsideDir, { recursive: true });
    fs.writeFileSync(path.join(outsideDir, 'keep.txt'), 'outside-keep', 'utf8');
    let canLink = true;
    try {
      fs.symlinkSync(outsideDir, path.join(vCleanup, '.spl-deleting-999999995-' + Date.now() + '-link1234'), 'dir');
      fs.symlinkSync(outsideDir, path.join(staleDir, 'escape-link'), 'dir');
    } catch (e) {
      canLink = false;
    }
    let cleanRes;
    try {
      cleanRes = await cleanupStaleDeleteDirs(gCleanup, { active: new Set([activeName]) });
    } finally {
      aliveChild.kill();
    }
    ok('清理残留删除目录只移除已退出进程遗留的真实版本目录，保留 .spl-keep 待恢复标记目录',
      cleanRes.removed.length === 1 && cleanRes.removed[0] === staleName && cleanRes.failed.length === 0
        && !fs.existsSync(staleDir) && fs.existsSync(activeDir) && fs.existsSync(aliveDir)
        && fs.existsSync(noJsonDir) && fs.existsSync(malformedDir) && fs.existsSync(keepMarkerDir)
        && fs.existsSync(path.join(vCleanup, fileDeleteName)));
    ok('清理残留删除目录不跟随目录内软链接删除外部内容，并保留外部软链接条目',
      fs.readFileSync(path.join(outsideDir, 'keep.txt'), 'utf8') === 'outside-keep'
        && (!canLink || fs.readdirSync(vCleanup).some((n) => n.startsWith('.spl-deleting-') && n.endsWith('-link1234'))));

    const rmFailName = `.spl-deleting-999999994-${Date.now()}-rmfail12`;
    const rmFailDir = path.join(vCleanup, rmFailName);
    fs.mkdirSync(rmFailDir, { recursive: true });
    fs.writeFileSync(path.join(rmFailDir, 'fail.json'), '{}', 'utf8');
    const origRm = fsp.rm;
    fsp.rm = async function patchedRm(target, options) {
      if (String(target) === rmFailDir) {
        const err = new Error('mock EBUSY');
        err.code = 'EBUSY';
        throw err;
      }
      return origRm.call(this, target, options);
    };
    let failCleanRes;
    try {
      failCleanRes = await cleanupStaleDeleteDirs(gCleanup);
    } finally {
      fsp.rm = origRm;
    }
    ok('清理残留删除目录时删除失败会返回失败项且保留目录，不抛异常',
      failCleanRes.failed.length === 1 && failCleanRes.failed[0].name === rmFailName
        && /EBUSY|mock EBUSY/.test(failCleanRes.failed[0].error) && fs.existsSync(rmFailDir));
    const retryClean = await cleanupStaleDeleteDirs(gCleanup);
    ok('删除失败项在下次清理时重试成功',
      retryClean.removed.includes(rmFailName) && retryClean.failed.length === 0 && !fs.existsSync(rmFailDir));
    await cleanupStaleDeleteDirs(path.join(root, 'no-such-dir')).then((r) => {
      ok('游戏目录不存在时清理返回空结果而不报错', r.removed.length === 0 && r.failed.length === 0);
    });

    // 10. 清理版本复制残留暂存目录：带 .spl-copying 标记的已退出进程目录可回收，活动/存活/无标记/软链接/待恢复目录保留
    const gCopyCleanup = path.join(root, 'game-copy-cleanup');
    const vCopyCleanup = path.join(gCopyCleanup, 'versions');
    fs.mkdirSync(vCopyCleanup, { recursive: true });
    const staleCopyName = `.spl-copying-999999999-${Date.now()}-abcd1234`;
    const staleCopyDir = path.join(vCopyCleanup, staleCopyName);
    fs.mkdirSync(path.join(staleCopyDir, 'mods'), { recursive: true });
    fs.writeFileSync(path.join(staleCopyDir, '.spl-copying'), 'spl-copy-v1\n', 'utf8');
    fs.writeFileSync(path.join(staleCopyDir, 'mods', 'half.jar'), 'half', 'utf8');
    const activeCopyName = `.spl-copying-999999998-${Date.now()}-efgh5678`;
    const activeCopyDir = path.join(vCopyCleanup, activeCopyName);
    fs.mkdirSync(activeCopyDir, { recursive: true });
    fs.writeFileSync(path.join(activeCopyDir, '.spl-copying'), 'spl-copy-v1\n', 'utf8');
    fs.writeFileSync(path.join(activeCopyDir, 'active.json'), '{}', 'utf8');
    const aliveCopyChild = spawn(process.execPath, ['-e', 'setTimeout(() => {}, 15000)'], { stdio: 'ignore' });
    const aliveCopyName = `.spl-copying-${aliveCopyChild.pid}-${Date.now()}-alive123`;
    const aliveCopyDir = path.join(vCopyCleanup, aliveCopyName);
    fs.mkdirSync(aliveCopyDir, { recursive: true });
    fs.writeFileSync(path.join(aliveCopyDir, '.spl-copying'), 'spl-copy-v1\n', 'utf8');
    const unmarkedCopyName = `.spl-copying-999999997-${Date.now()}-nomark12`;
    const unmarkedCopyDir = path.join(vCopyCleanup, unmarkedCopyName);
    fs.mkdirSync(unmarkedCopyDir, { recursive: true });
    fs.writeFileSync(path.join(unmarkedCopyDir, 'keep.txt'), 'keep', 'utf8');
    const keepCopyName = `.spl-copying-999999996-${Date.now()}-keep1234`;
    const keepCopyDir = path.join(vCopyCleanup, keepCopyName);
    fs.mkdirSync(keepCopyDir, { recursive: true });
    fs.writeFileSync(path.join(keepCopyDir, '.spl-copying'), 'spl-copy-v1\n', 'utf8');
    fs.writeFileSync(path.join(keepCopyDir, '.spl-keep'), 'rollback-failed', 'utf8');
    const outsideCopyDir = path.join(root, 'outside-copy-cleanup-target');
    fs.mkdirSync(outsideCopyDir, { recursive: true });
    fs.writeFileSync(path.join(outsideCopyDir, 'keep.txt'), 'outside-keep', 'utf8');
    let copyLinkName = '';
    try {
      copyLinkName = `.spl-copying-999999995-${Date.now()}-link1234`;
      fs.symlinkSync(outsideCopyDir, path.join(vCopyCleanup, copyLinkName), 'dir');
    } catch {
      copyLinkName = '';
    }
    let copyCleanRes;
    try {
      copyCleanRes = await cleanupStaleDeleteDirs(gCopyCleanup, { active: new Set([activeCopyName]) });
    } finally {
      aliveCopyChild.kill();
    }
    ok('清理复制残留只移除带标记且进程已退出的真实暂存目录，保留活动/存活/无标记/待恢复/软链接目录',
      copyCleanRes.removed.length === 1 && copyCleanRes.removed[0] === staleCopyName && copyCleanRes.failed.length === 0
        && !fs.existsSync(staleCopyDir) && fs.existsSync(activeCopyDir) && fs.existsSync(aliveCopyDir)
        && fs.existsSync(unmarkedCopyDir) && fs.existsSync(keepCopyDir)
        && (!copyLinkName || fs.existsSync(path.join(vCopyCleanup, copyLinkName)))
        && fs.readFileSync(path.join(outsideCopyDir, 'keep.txt'), 'utf8') === 'outside-keep');

    // 11. 内部临时版本目录识别：只匹配本启动器严格生成的三种事务目录名，普通点前缀版本不误伤
    const tempNameOk = ['isInternalVersionTempName', 'isInternalVersionTempName']
      .length === 2 && typeof versionMod.isInternalVersionTempName === 'function';
    ok('版本模块导出内部临时目录识别函数', tempNameOk);
    const isTempName = versionMod.isInternalVersionTempName;
    const internalNames = [
      '.spl-deleting-12345-1700000000000-abc123',
      '.spl-copying-999999-1798064505579-plyg1wy1',
      '.spl-recover-12345-1700000000000-def456',
    ];
    ok('严格匹配内部删除/复制/回滚保留临时目录名',
      internalNames.every((n) => isTempName(n) === true));
    const userNames = [
      '.spl-my-version',
      '.spl-keep-1.21.4',
      '.spl-deleting-not-generated-by-spl',
      '.spl-copying-123-1700000000000-ABC123',
      '.spl-deleting-123-1700000000000-abc123.bak',
      'spl-deleting-123-1700000000000-abc123',
      '', null, undefined, 123,
    ];
    ok('普通点前缀版本与不符合内部格式的名称不被判定为临时目录',
      userNames.every((n) => isTempName(n) === false));

    console.log(`\n版本目录操作回归：${passed}/${passed} 通过`);
  } finally {
    await fsp.rm(root, { recursive: true, force: true }).catch(() => {});
  }
})().catch((e) => {
  console.error(e && e.stack ? e.stack : e);
  process.exit(1);
});
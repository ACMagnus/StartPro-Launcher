'use strict';
/**
 * 配置持久化与备份导入离线测试：
 * 原子写入、.bak 自动恢复、损坏文件保留、默认值深拷贝、原型污染键剔除。
 * 运行：node scripts/config-test.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { Config, DEFAULTS, normalizeThemeColor, normalizeGameDimension, normalizeMemoryLimit, normalizeWindowOpacity, GAME_MEMORY_MIN, GAME_MEMORY_MAX, WINDOW_OPACITY_MIN, WINDOW_OPACITY_MAX } = require('../core/config');
const { buildBackup, sanitizeImported } = require('../core/configbackup');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spl-config-test-'));
let pass = 0;
const ok = (name, cond) => {
  assert(cond, name);
  pass++;
  console.log('PASS', name);
};

function dir(name) {
  const d = path.join(root, name);
  fs.mkdirSync(d, { recursive: true });
  return d;
}
function leftoverTemps(d) {
  return fs.readdirSync(d).filter((n) => n.endsWith('.tmp'));
}
function gameDirWithNul() {
  return 'bad' + String.fromCharCode(0) + 'dir';
}

try {
  // 1. 默认值深拷贝：不同 Config 实例之间不能共享数组/对象，也不能污染 DEFAULTS
  const d1 = dir('defaults-a');
  const a = new Config(d1);
  ok('首次启动 isNew=true 且默认值生效', a.isNew === true && a.get('customInfo') === 'StartPro');
  a.get('gameFolders').unshift('/tmp/extra-folder');
  a.get('versionSettings')['v1'] = { isolation: 'on' };
  const d2 = dir('defaults-b');
  const b = new Config(d2);
  ok('不同 Config 实例不共享 gameFolders/versionSettings 引用',
    !b.get('gameFolders').includes('/tmp/extra-folder') && !b.get('versionSettings').v1);
  ok('修改实例配置不会污染 DEFAULTS',
    !DEFAULTS.gameFolders.includes('/tmp/extra-folder') && !DEFAULTS.versionSettings.v1);

  // 2. 原子写入 + 首次保存生成 .bak + 后续保存保留上一份有效配置
  const d3 = dir('atomic');
  const c = new Config(d3);
  const homeDir = path.join(root, 'game-home');
  c.set({ gameDir: homeDir, customInfo: 'A', versionSettings: { v1: { memoryMode: 'custom', maxMemory: 2048 } } });
  const mainFile = path.join(d3, 'config.json');
  const bakFile = mainFile + '.bak';
  ok('保存后主配置与首次备份均存在且为有效 JSON',
    fs.existsSync(mainFile) && fs.existsSync(bakFile) && JSON.parse(fs.readFileSync(bakFile, 'utf8')).customInfo === 'A');
  c.set({ customInfo: 'B', starredVersions: ['1.21.4'] });
  const mainObj = JSON.parse(fs.readFileSync(mainFile, 'utf8'));
  const bakObj = JSON.parse(fs.readFileSync(bakFile, 'utf8'));
  ok('第二次保存后主配置为新值、备份为上一份有效配置',
    mainObj.customInfo === 'B' && mainObj.starredVersions.includes('1.21.4')
      && bakObj.customInfo === 'A' && !(bakObj.starredVersions || []).includes('1.21.4')
      && leftoverTemps(d3).length === 0);
  ok('保存后的 gameFolders 自动包含新 gameDir', mainObj.gameFolders.includes(homeDir));
  ok('主配置与备份 JSON 文件以换行结尾，便于手工编辑和命令行工具处理',
    fs.readFileSync(mainFile, 'utf8').endsWith('\n') && fs.readFileSync(bakFile, 'utf8').endsWith('\n'));

  // 3. 主配置损坏：自动从 .bak 恢复并保留损坏文件，同时恢复主文件供下次正常启动
  fs.writeFileSync(mainFile, '{broken json', 'utf8');
  const restored = new Config(d3);
  ok('主配置损坏时自动从备份恢复关键设置与账号数据',
    restored.loadedFromBackup === true && restored.get('customInfo') === 'A' && restored.get('gameDir') === homeDir
      && restored.get('versionSettings').v1.maxMemory === 2048);
  ok('损坏的主配置被另存为 config.json.corrupt 且原内容完整',
    fs.existsSync(mainFile + '.corrupt') && fs.readFileSync(mainFile + '.corrupt', 'utf8') === '{broken json');
  ok('恢复后主配置已写回有效 JSON，并给出恢复提示',
    JSON.parse(fs.readFileSync(mainFile, 'utf8')).customInfo === 'A' && /备份恢复/.test(restored.recoveryNotice())
      && fs.readFileSync(mainFile, 'utf8').endsWith('\n'));
  const recheck = new Config(d3);
  ok('下一次启动直接读取主配置，不再重复走恢复流程',
    recheck.loadedFromBackup === false && recheck.recoveryNotice() === '' && recheck.get('customInfo') === 'A');

  // 4. 主配置与备份同时丢失/损坏：落回默认值但明确记录错误并保留损坏文件
  const d4 = dir('no-backup');
  const main4 = path.join(d4, 'config.json');
  fs.writeFileSync(main4, '[]', 'utf8'); // 根节点不是对象同样视为损坏
  const broken = new Config(d4);
  ok('无可用备份时使用默认配置但不静默：loadError 与提示均存在',
    broken.loadedFromBackup === false && !!broken.loadError && /默认设置/.test(broken.recoveryNotice())
      && broken.isNew === false && broken.get('customInfo') === 'StartPro');
  ok('非对象 JSON 同样被保留为 corrupt 文件', fs.existsSync(main4 + '.corrupt') && fs.readFileSync(main4 + '.corrupt', 'utf8') === '[]');
  ok('默认配置同样补全 gameFolders 且无临时文件残留', broken.get('gameFolders').includes(broken.get('gameDir')) && leftoverTemps(d4).length === 0);

  // 5. 备份也损坏时不能误判为已恢复
  const d5 = dir('both-broken');
  fs.writeFileSync(path.join(d5, 'config.json'), '{bad-main', 'utf8');
  fs.writeFileSync(path.join(d5, 'config.json.bak'), '{bad-bak', 'utf8');
  const both = new Config(d5);
  ok('主配置与备份同时损坏时回退默认值并保留 loadError',
    both.loadedFromBackup === false && !!both.loadError && both.get('customInfo') === 'StartPro');

  // 6. 写入失败不产生半截主文件或临时文件
  const d6 = dir('save-fail');
  const main6 = path.join(d6, 'config.json');
  fs.mkdirSync(main6); // 让 rename 覆盖目录失败
  const badSave = new Config(d6);
  const okSave = badSave.save();
  ok('保存失败返回 false、记录错误且不遗留临时文件',
    okSave === false && !!badSave.lastSaveError && leftoverTemps(d6).length === 0);
  fs.rmSync(d6, { recursive: true, force: true });

  // 6b. Config.set 保存失败必须回滚内存；strict 模式向上抛错，避免 IPC 返回“假保存”
  const d6b = dir('save-fail-set');
  const setFail = new Config(d6b);
  setFail.set({ customInfo: 'Stable', maxMemory: 2048 });
  fs.rmSync(path.join(d6b, 'config.json'), { force: true });
  fs.mkdirSync(path.join(d6b, 'config.json'));
  setFail.set({ customInfo: 'Unsaved', maxMemory: 1024 });
  ok('Config.set 普通模式保存失败时回滚内存配置并记录错误',
    setFail.get('customInfo') === 'Stable' && setFail.get('maxMemory') === 2048
      && !!setFail.lastSaveError && leftoverTemps(d6b).length === 0);
  let strictErr = null;
  try {
    setFail.set({ customInfo: 'StrictUnsaved' }, { strict: true });
  } catch (e) {
    strictErr = e;
  }
  ok('Config.set strict 模式保存失败时抛错且内存仍保持上一份有效值',
    !!strictErr && /保存配置失败/.test(strictErr.message)
      && setFail.get('customInfo') === 'Stable' && !!setFail.lastSaveError
      && leftoverTemps(d6b).length === 0);
  fs.rmSync(path.join(d6b, 'config.json'), { recursive: true, force: true });
  setFail.set({ customInfo: 'Recovered' }, { strict: true });
  ok('存储恢复后 Config.set strict 可正常保存新值',
    setFail.get('customInfo') === 'Recovered'
      && JSON.parse(fs.readFileSync(path.join(d6b, 'config.json'), 'utf8')).customInfo === 'Recovered');

  // 7. 配置备份：导出不含敏感字段与路径，导入剔除原型污染键并保留正常嵌套设置
  const exported = buildBackup({
    customInfo: 'MyPack',
    maxMemory: 4096,
    versionSettings: { v1: { isolation: 'on', javaPath: '/secret/version-java', maxMemory: 3072 }, v2: { javaPath: '/only/secret/java' } },
    accounts: [{ accessToken: 'secret' }],
    aiApiKey: 'sk-secret',
    gameDir: '/secret/path',
    curseForgeApiKey: 'cf-secret',
  });
  ok('导出备份剔除账号、API Key、Client ID 与机器路径',
    exported.data.customInfo === 'MyPack' && exported.data.maxMemory === 4096
      && !('accounts' in exported.data) && !('aiApiKey' in exported.data)
      && !('curseForgeApiKey' in exported.data) && !('gameDir' in exported.data));
  ok('导出备份剔除版本级 javaPath 并保留其它版本设置',
    exported.data.versionSettings.v1.isolation === 'on' && exported.data.versionSettings.v1.maxMemory === 3072
      && !('javaPath' in exported.data.versionSettings.v1) && !('v2' in exported.data.versionSettings));
  const exportWithBgFlag = buildBackup({ backgroundCleared: true, backgroundImage: '/secret/bg.png' });
  ok('背景清除标记属于本机界面状态，不写入配置备份',
    !('backgroundCleared' in exportWithBgFlag.data) && !('backgroundImage' in exportWithBgFlag.data));
  const d7 = dir('bg-cleared-flag');
  fs.writeFileSync(path.join(d7, 'config.json'), JSON.stringify({ backgroundCleared: 'yes' }), 'utf8');
  const bgDefault = new Config(dir('bg-cleared-default'));
  const bgLoaded = new Config(d7);
  ok('backgroundCleared 默认 false，非布尔旧值/脏数据规范化为 false',
    bgDefault.get('backgroundCleared') === false && bgLoaded.get('backgroundCleared') === false);
  fs.writeFileSync(path.join(d7, 'config.json'), JSON.stringify({ backgroundCleared: true }), 'utf8');
  ok('backgroundCleared=true 在重新加载后保持开启', new Config(d7).get('backgroundCleared') === true);
  const iconDefault = new Config(dir('icon-default'));
  ok('launcherIcon 默认空字符串', iconDefault.get('launcherIcon') === '');
  const exportWithIcon = buildBackup({ launcherIcon: '/secret/icon.png' });
  ok('启动器图标路径属于本机资源，不写入配置备份', !('launcherIcon' in exportWithIcon.data));
  const rawImport = JSON.parse(`{
    "customInfo": "Imported",
    "maxMemory": 3072,
    "themeColor": 123,
    "accounts": [{"secret": 1}],
    "aiApiKey": "leak",
    "versionSettings": {
      "__proto__": {"polluted": true},
      "constructor": {"x": 1},
      "v1": {"isolation": "on", "javaPath": "/imported/secret/java", "nested": {"__proto__": {"a": 1}, "ok": 2, "bad": null}}
    }
  }`);
  const imported = sanitizeImported(rawImport);
  const vs = imported.patch.versionSettings;
  ok('导入备份只接受白名单字段并记录跳过数量',
    imported.patch.customInfo === 'Imported' && imported.patch.maxMemory === 3072
      && !('accounts' in imported.patch) && !('aiApiKey' in imported.patch) && imported.skipped === 1);
  ok('导入备份剔除 __proto__/constructor 等危险键且不污染原型',
    Object.getPrototypeOf(vs) === Object.prototype && !Object.prototype.hasOwnProperty.call(vs, '__proto__')
      && !Object.prototype.hasOwnProperty.call(vs, 'constructor') && vs.v1.isolation === 'on'
      && vs.v1.nested.ok === 2 && vs.v1.nested.bad === null
      && Object.getPrototypeOf(vs.v1.nested) === Object.prototype && ({}).polluted === undefined);
  ok('导入备份同样剔除版本级 javaPath 路径', !('javaPath' in vs.v1));
  const badEnumImport = sanitizeImported({
    customInfo: 'Keep',
    themeColor: 'not-a-color',
    mirror: 'weird-mirror',
    windowMode: 'weird-window',
    skinModel: 'weird-skin',
    titleBar: 'weird-title',
    launcherVisibility: 'weird-visibility',
    processPriority: 'weird-priority',
    aiProvider: 'weird-ai',
  });
  ok('导入备份拒绝非法主题色与枚举字符串并保留合法字段',
    badEnumImport.patch.customInfo === 'Keep' && badEnumImport.applied === 1 && badEnumImport.skipped === 8
      && ['themeColor', 'mirror', 'windowMode', 'skinModel', 'titleBar', 'launcherVisibility', 'processPriority', 'aiProvider']
        .every((key) => !(key in badEnumImport.patch)));
  const goodEnumImport = sanitizeImported({
    themeColor: '#C94B4B',
    mirror: 'official',
    windowMode: 'custom',
    skinModel: 'msa',
    titleBar: 'image',
    launcherVisibility: 'close',
    processPriority: 'high',
    aiProvider: 'deepseek',
  });
  ok('导入备份接受合法主题色与全部枚举值',
    goodEnumImport.skipped === 0 && goodEnumImport.applied === 8
      && goodEnumImport.patch.themeColor === '#C94B4B' && goodEnumImport.patch.mirror === 'official'
      && goodEnumImport.patch.windowMode === 'custom' && goodEnumImport.patch.skinModel === 'msa'
      && goodEnumImport.patch.titleBar === 'image' && goodEnumImport.patch.launcherVisibility === 'close'
      && goodEnumImport.patch.processPriority === 'high' && goodEnumImport.patch.aiProvider === 'deepseek');

  // 8. 主配置加载与运行时 set 同样剔除原型污染键，避免手工编辑/外部 IPC 注入
  const d8 = dir('main-sanitize');
  const rawMain = JSON.parse(`{
    "customInfo": "CleanMain",
    "maxMemory": 2048,
    "__proto__": {"pollutedTop": true},
    "constructor": {"proto": true},
    "versionSettings": {
      "__proto__": {"pollutedVs": true},
      "constructor": {"x": 1},
      "v1": {"isolation": "on", "nested": {"__proto__": {"a": 1}, "ok": 2, "bad": null}}
    }
  }`);
  fs.writeFileSync(path.join(d8, 'config.json'), JSON.stringify(rawMain), 'utf8');
  const sanitized = new Config(d8);
  const vsMain = sanitized.get('versionSettings');
  ok('主配置加载剔除顶层与 versionSettings 的 __proto__/constructor 键且不污染原型',
    sanitized.get('customInfo') === 'CleanMain' && sanitized.loadedFromBackup === false
      && Object.getPrototypeOf(vsMain) === Object.prototype
      && !Object.prototype.hasOwnProperty.call(vsMain, '__proto__')
      && !Object.prototype.hasOwnProperty.call(vsMain, 'constructor')
      && vsMain.v1.isolation === 'on' && vsMain.v1.nested.ok === 2 && vsMain.v1.nested.bad === null
      && Object.getPrototypeOf(vsMain.v1.nested) === Object.prototype
      && ({}).pollutedTop === undefined && ({}).pollutedVs === undefined && ({}).a === undefined);
  const patch = JSON.parse(`{"customInfo":"Patched","__proto__":{"pollutedPatch":true},"constructor":{"bad":1},"versionSettings":{"v2":{"__proto__":{"nestedPolluted":true},"ok":true}}}`);
  sanitized.set(patch);
  const vsAfter = sanitized.get('versionSettings');
  ok('Config.set 运行时补丁同样剔除危险键并正常保存其它字段',
    sanitized.get('customInfo') === 'Patched' && !Object.prototype.hasOwnProperty.call(sanitized.get(), '__proto__')
      && !Object.prototype.hasOwnProperty.call(vsAfter, '__proto__') && !Object.prototype.hasOwnProperty.call(vsAfter, 'constructor')
      && vsAfter.v2.ok === true && Object.getPrototypeOf(vsAfter.v2) === Object.prototype
      && ({}).pollutedPatch === undefined && ({}).nestedPolluted === undefined
      && JSON.parse(fs.readFileSync(path.join(d8, 'config.json'), 'utf8')).customInfo === 'Patched');

  // 9. 旧版本清空输入框遗留的空 gameDir：启动时自动修复，避免版本列表与路径全部失效
  const d9 = dir('repair-empty-dir');
  const gamesA = path.join(root, 'games-a');
  fs.writeFileSync(path.join(d9, 'config.json'), JSON.stringify({ gameDir: '   ', gameFolders: ['', 123, gamesA] }), 'utf8');
  const repaired = new Config(d9);
  ok('空白 gameDir 启动时回退到文件夹列表中首个有效目录并去除非法项',
    repaired.get('gameDir') === gamesA && repaired.get('gameFolders').length === 1 && repaired.get('gameFolders')[0] === gamesA);
  const d10 = dir('repair-no-dir');
  fs.writeFileSync(path.join(d10, 'config.json'), JSON.stringify({ gameDir: 123, gameFolders: ['  ', gameDirWithNul()] }), 'utf8');
  const fallback = new Config(d10);
  ok('没有可用目录时 gameDir 回退默认 .minecraft 并补回文件夹列表',
    fallback.get('gameDir') === DEFAULTS.gameDir && fallback.get('gameFolders').length === 1
      && fallback.get('gameFolders')[0] === DEFAULTS.gameDir);

  // 10. 旧配置/写入的游戏窗口宽高统一规范到 1–16384 整数，空白与负数回退默认值
  const d11 = dir('repair-window-size');
  fs.writeFileSync(path.join(d11, 'config.json'), JSON.stringify({
    gameWidth: -200,
    gameHeight: 999999,
    versionSettings: { v1: { windowWidth: -5, windowHeight: 123456.7 } },
  }), 'utf8');
  const winClean = new Config(d11);
  const winV1 = winClean.get('versionSettings').v1;
  ok('加载旧配置时将负数/超大的全局与版本游戏窗口宽高规范为 1–16384 整数',
    winClean.get('gameWidth') === 854 && winClean.get('gameHeight') === 16384
      && winV1.windowWidth === 854 && winV1.windowHeight === 16384);
  const d12 = dir('set-window-size');
  const winSet = new Config(d12);
  winSet.set({ gameWidth: 0, gameHeight: ' 720.6 ', versionSettings: { v2: { windowWidth: 800.4, windowHeight: -1 } } });
  const setV2 = winSet.get('versionSettings').v2;
  ok('Config.set 同样规范化全局与版本窗口宽高（含字符串去空格、四舍五入与非法值回退）',
    winSet.get('gameWidth') === 854 && winSet.get('gameHeight') === 721
      && setV2.windowWidth === 800 && setV2.windowHeight === 480);
  ok('normalizeGameDimension 边界：最小 1、最大 16384、空白/布尔/非正数回退',
    normalizeGameDimension(1, 854) === 1 && normalizeGameDimension(99999, 854) === 16384
      && normalizeGameDimension(' 640.4 ', 480) === 640
      && normalizeGameDimension('', 854) === 854 && normalizeGameDimension(-1, 854) === 854
      && normalizeGameDimension(true, 854) === 854 && normalizeGameDimension(NaN, 480) === 480);

  // 11. 旧配置/写入的全局与版本内存统一规范：0=自动，负数/非法回归自动，低于 512 抬到 512，超出封顶 1 TB
  const d13 = dir('repair-memory');
  fs.writeFileSync(path.join(d13, 'config.json'), JSON.stringify({
    maxMemory: -100,
    versionSettings: {
      v1: { memoryMode: 'custom', maxMemory: -5 },
      v2: { memoryMode: 'custom', maxMemory: 0 },
      v3: { memoryMode: 'custom', maxMemory: 999999999 },
      v4: { memoryMode: 'custom', maxMemory: 256 },
      v5: { memoryMode: 'custom', maxMemory: ' 2048.6 ' },
    },
  }), 'utf8');
  const memClean = new Config(d13);
  const mv = memClean.get('versionSettings');
  ok('加载旧配置时全局负内存回退自动、版本负/零内存回到自动并清除无效自定义模式',
    memClean.get('maxMemory') === 0 && mv.v1.maxMemory === 0 && mv.v1.memoryMode === 'auto'
      && mv.v2.maxMemory === 0 && mv.v2.memoryMode === 'auto');
  ok('加载旧配置时版本内存低于 512 抬到 512、超大封顶 1 TB、字符串小数四舍五入',
    mv.v3.maxMemory === GAME_MEMORY_MAX && mv.v3.memoryMode === 'custom'
      && mv.v4.maxMemory === GAME_MEMORY_MIN && mv.v4.memoryMode === 'custom'
      && mv.v5.maxMemory === 2049 && mv.v5.memoryMode === 'custom');
  const d14 = dir('set-memory');
  const memSet = new Config(d14);
  memSet.set({ maxMemory: -50, versionSettings: { v1: { memoryMode: 'custom', maxMemory: -1 }, v2: { memoryMode: 'custom', maxMemory: 100 } } });
  const ms = memSet.get('versionSettings');
  ok('Config.set 同样规范化全局与版本内存上限并修正无效 memoryMode',
    memSet.get('maxMemory') === 0 && ms.v1.maxMemory === 0 && ms.v1.memoryMode === 'auto'
      && ms.v2.maxMemory === 512 && ms.v2.memoryMode === 'custom');
  ok('normalizeMemoryLimit 边界：0/负数/空白/非法值回退自动，512–1048576 闭区间取整',
    normalizeMemoryLimit(0, 0) === 0 && normalizeMemoryLimit(-5, 0) === 0 && normalizeMemoryLimit('', 0) === 0
      && normalizeMemoryLimit('  ', 0) === 0 && normalizeMemoryLimit('abc', 0) === 0 && normalizeMemoryLimit(true, 0) === 0
      && normalizeMemoryLimit(NaN, 0) === 0 && normalizeMemoryLimit(Infinity, 0) === 0
      && normalizeMemoryLimit(1, 0) === 512 && normalizeMemoryLimit(511.6, 0) === 512
      && normalizeMemoryLimit(' 1024.4 ', 0) === 1024 && normalizeMemoryLimit(1048577, 0) === 1048576
      && normalizeMemoryLimit(4096, 0) === 4096);

  // 12. 旧配置/写入的窗口不透明度统一规范到 50–100 的整数：非正数/非法值回退默认 100，低于 50 抬到 50
  const d15 = dir('repair-opacity-neg');
  fs.writeFileSync(path.join(d15, 'config.json'), JSON.stringify({ windowOpacity: -5 }), 'utf8');
  const opacityNeg = new Config(d15);
  const d16 = dir('repair-opacity-huge');
  fs.writeFileSync(path.join(d16, 'config.json'), JSON.stringify({ windowOpacity: 9999 }), 'utf8');
  const opacityHuge = new Config(d16);
  const d17 = dir('repair-opacity-str');
  fs.writeFileSync(path.join(d17, 'config.json'), JSON.stringify({ windowOpacity: ' 88.6 ' }), 'utf8');
  const opacityStr = new Config(d17);
  ok('加载旧配置时将负数窗口不透明度回退 100、超大值封顶 100，合法数字字符串四舍五入保留',
    opacityNeg.get('windowOpacity') === 100 && opacityHuge.get('windowOpacity') === 100
      && opacityStr.get('windowOpacity') === 89);
  const d18 = dir('set-opacity');
  const opacitySet = new Config(d18);
  opacitySet.set({ windowOpacity: 20 });
  const opSmall = opacitySet.get('windowOpacity');
  opacitySet.set({ windowOpacity: 9999 });
  const opLarge = opacitySet.get('windowOpacity');
  opacitySet.set({ windowOpacity: 'abc' });
  const opBad = opacitySet.get('windowOpacity');
  ok('Config.set 同样规范化窗口不透明度：低于 50 抬到 50、超出封顶 100、非法回退 100',
    opSmall === WINDOW_OPACITY_MIN && opLarge === WINDOW_OPACITY_MAX && opBad === 100
      && JSON.parse(fs.readFileSync(path.join(d18, 'config.json'), 'utf8')).windowOpacity === 100);
  ok('normalizeWindowOpacity 边界：50–100 闭区间取整，0/负数/空白/非法值回退默认 100',
    normalizeWindowOpacity(50, 100) === 50 && normalizeWindowOpacity(100, 100) === 100
      && normalizeWindowOpacity(49.4, 100) === 50 && normalizeWindowOpacity(100.4, 100) === 100
      && normalizeWindowOpacity(' 72.6 ', 100) === 73
      && normalizeWindowOpacity(0, 100) === 100 && normalizeWindowOpacity(-5, 100) === 100
      && normalizeWindowOpacity('', 100) === 100 && normalizeWindowOpacity('  ', 100) === 100
      && normalizeWindowOpacity('abc', 100) === 100 && normalizeWindowOpacity(true, 100) === 100
      && normalizeWindowOpacity(NaN, 100) === 100 && normalizeWindowOpacity(Infinity, 100) === 100);

  // 13. 全局枚举与主题色：旧配置/手工编辑/外部 IPC 的非法值在加载与保存时统一回退默认值
  const d19 = dir('repair-global-enums');
  fs.writeFileSync(path.join(d19, 'config.json'), JSON.stringify({
    themeColor: ' #C94B4B ',
    mirror: 'weird-mirror',
    windowMode: 'weird-window',
    skinModel: 'weird-skin',
    titleBar: 'weird-title',
    launcherVisibility: 'weird-visibility',
    processPriority: 'weird-priority',
    aiProvider: 'weird-ai',
  }), 'utf8');
  const enumLoaded = new Config(d19);
  ok('加载旧配置时非法全局枚举回退默认值，带空白的合法主题色规范为小写',
    enumLoaded.get('themeColor') === '#c94b4b'
      && enumLoaded.get('mirror') === DEFAULTS.mirror && enumLoaded.get('windowMode') === DEFAULTS.windowMode
      && enumLoaded.get('skinModel') === DEFAULTS.skinModel && enumLoaded.get('titleBar') === DEFAULTS.titleBar
      && enumLoaded.get('launcherVisibility') === DEFAULTS.launcherVisibility
      && enumLoaded.get('processPriority') === DEFAULTS.processPriority && enumLoaded.get('aiProvider') === DEFAULTS.aiProvider);

  const d20 = dir('set-global-enums');
  const enumSet = new Config(d20);
  enumSet.set({
    themeColor: '#2E9E6B',
    mirror: 'gone', windowMode: 'gone', skinModel: 'gone', titleBar: 'gone',
    launcherVisibility: 'gone', processPriority: 'gone', aiProvider: 'gone',
    versionSettings: {
      keep: { isolation: 'on', memoryMode: 'global', windowMode: 'default', serverAddress: 'bad:bad:bad', maxMemory: 10 },
      junk: { isolation: 'weird', memoryMode: 'weird', windowMode: 'weird', optimizeMem: 'weird', loginMode: 'weird', fullscreen: 'weird', serverAddress: 'foo:bar:baz' },
      notObject: 'oops',
    },
  });
  const enumSetKeep = enumSet.get('versionSettings').keep || {};
  const enumSetDisk = JSON.parse(fs.readFileSync(path.join(d20, 'config.json'), 'utf8'));
  ok('Config.set 将非法全局枚举回退默认、主题色规范为小写并落盘一致',
    enumSet.get('themeColor') === '#2e9e6b' && enumSet.get('mirror') === DEFAULTS.mirror
      && enumSet.get('windowMode') === DEFAULTS.windowMode && enumSet.get('skinModel') === DEFAULTS.skinModel
      && enumSet.get('titleBar') === DEFAULTS.titleBar && enumSet.get('launcherVisibility') === DEFAULTS.launcherVisibility
      && enumSet.get('processPriority') === DEFAULTS.processPriority && enumSet.get('aiProvider') === DEFAULTS.aiProvider
      && enumSetDisk.themeColor === '#2e9e6b' && enumSetDisk.mirror === DEFAULTS.mirror);
  ok('Config.set 逐项清洗版本设置：非法直连地址与枚举值被剔除，同一条目合法字段保留，全非法条目整条移除',
    enumSetKeep.isolation === 'on' && enumSetKeep.memoryMode === 'global' && enumSetKeep.windowMode === 'default'
      && enumSetKeep.maxMemory === 512 && !('serverAddress' in enumSetKeep)
      && !('junk' in enumSet.get('versionSettings')) && !('notObject' in enumSet.get('versionSettings')));

  // 14. 版本级设置：加载时剔除非法枚举/直连地址，保留合法 IPv6 与其它数值设置，非法条目整条忽略
  const d21 = dir('repair-version-settings');
  fs.writeFileSync(path.join(d21, 'config.json'), JSON.stringify({
    versionSettings: {
      good: { isolation: 'on', memoryMode: 'custom', maxMemory: 1024, windowMode: 'custom', windowWidth: 800, optimizeMem: 'off', loginMode: 'offline', fullscreen: 'on', serverAddress: '  [2001:db8::1]:25566  ', javaPath: '/java' },
      partial: { isolation: 'weird', memoryMode: 'bogus', windowMode: 'weird', optimizeMem: 'weird', loginMode: 'weird', fullscreen: 'weird', serverAddress: 'foo:bar:baz', maxMemory: -1, windowWidth: -2 },
      plain: { isolation: 'off', serverAddress: '  play.example.com  ' },
      emptyAddr: { serverAddress: '   ' },
      badEntry: 'oops',
      badArray: [1, 2],
    },
  }), 'utf8');
  const versClean = new Config(d21).get('versionSettings');
  ok('加载旧配置时保留合法版本设置与 IPv6 直连地址（去空白），非法枚举/地址/非对象条目整条或逐项剔除',
    versClean.good && versClean.good.isolation === 'on' && versClean.good.memoryMode === 'custom'
      && versClean.good.maxMemory === 1024 && versClean.good.windowMode === 'custom' && versClean.good.windowWidth === 800
      && versClean.good.optimizeMem === 'off' && versClean.good.loginMode === 'offline' && versClean.good.fullscreen === 'on'
      && versClean.good.serverAddress === '[2001:db8::1]:25566' && versClean.good.javaPath === '/java'
      && versClean.partial && versClean.partial.maxMemory === 0 && versClean.partial.windowWidth === 854
      && !('isolation' in versClean.partial) && !('memoryMode' in versClean.partial) && !('windowMode' in versClean.partial)
      && !('optimizeMem' in versClean.partial) && !('loginMode' in versClean.partial) && !('fullscreen' in versClean.partial)
      && !('serverAddress' in versClean.partial)
      && versClean.plain && versClean.plain.isolation === 'off' && versClean.plain.serverAddress === 'play.example.com'
      && !('emptyAddr' in versClean) && !('badEntry' in versClean) && !('badArray' in versClean));
  ok('normalizeThemeColor 边界：合法大小写/空白归一为小写，非法类型与取值回退默认 #1e6fd9',
    normalizeThemeColor(' #AABBCC ') === '#aabbcc' && normalizeThemeColor('#c94b4b') === '#c94b4b'
      && normalizeThemeColor('red') === '#1e6fd9' && normalizeThemeColor('#12345') === '#1e6fd9'
      && normalizeThemeColor(123) === '#1e6fd9' && normalizeThemeColor('') === '#1e6fd9' && normalizeThemeColor(null) === '#1e6fd9');

  console.log(`\n配置持久化与备份测试：${pass}/${pass} 通过`);
} finally {
  fs.rmSync(root, { recursive: true, force: true });
}
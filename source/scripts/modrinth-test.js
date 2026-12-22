'use strict';
/**
 * Modrinth 安装离线回归：非 Mod（资源包/光影/数据包）下载不能被 Fabric/Forge 等 Mod 加载器误过滤，
 * Mod 仍应严格按加载器筛选。全程使用内存 fetch 桩，不访问网络。
 * 运行：node scripts/modrinth-test.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const assert = require('assert');
const AdmZip = require('adm-zip');

const payload = Buffer.from('offline-modrinth-resourcepack');
const sha1 = crypto.createHash('sha1').update(payload).digest('hex');

function makePackZip(index, files = []) {
  const z = new AdmZip();
  z.addFile('modrinth.index.json', Buffer.from(JSON.stringify(index)));
  for (const [name, data] of files) z.addFile(name, Buffer.from(data));
  return z.toBuffer();
}
const overrideZip = makePackZip(
  {
    formatVersion: 1, game: 'minecraft', versionId: '1', name: 'Override Order',
    files: [], dependencies: { minecraft: '1.21.4' },
  },
  [
    // 故意让 client-overrides 在压缩包中先出现，验证结果不受条目顺序影响
    ['client-overrides/config/test.txt', 'client'],
    ['overrides/config/test.txt', 'base'],
    ['overrides/config/base-only.txt', 'only-base'],
  ]
);
const wrongZip = makePackZip({
  formatVersion: 1, game: 'minecraft', versionId: '1', name: 'Wrong Version Pack',
  files: [], dependencies: { minecraft: '1.20.1', forge: '47.2.0' },
});
const cdnBundles = {
  'https://cdn.example/override-pack.mrpack': overrideZip,
  'https://cdn.example/WrongPack.mrpack': wrongZip,
};
const overrideZipSha1 = crypto.createHash('sha1').update(overrideZip).digest('hex');
const wrongZipSha1 = crypto.createHash('sha1').update(wrongZip).digest('hex');
const versionsByProject = {
  'demo-resource': [{
    id: 'rv1', project_id: 'rp1', name: 'Demo Resource', version_number: '1.0',
    version_type: 'release', game_versions: ['1.21.4'], loaders: ['minecraft'],
    files: [{ url: 'https://cdn.example/demo-resource.zip', filename: 'demo-resource.zip', primary: true, size: payload.length, hashes: { sha1 } }],
  }],
  'demo-datapack': [{
    id: 'dv1', project_id: 'dp1', name: 'Demo Datapack', version_number: '2.0',
    version_type: 'release', game_versions: ['1.21.4'], loaders: ['datapack'],
    files: [{ url: 'https://cdn.example/demo-datapack.zip', filename: 'demo-datapack.zip', primary: true, size: payload.length, hashes: { sha1 } }],
  }],
  'demo-mod': [{
    id: 'mv1', project_id: 'mp1', name: 'Demo Mod', version_number: '3.0',
    version_type: 'release', game_versions: ['1.21.4'], loaders: ['minecraft'],
    files: [{ url: 'https://cdn.example/demo-mod.jar', filename: 'demo-mod.jar', primary: true, size: payload.length, hashes: { sha1 } }],
  }],
  'needs-dep': [{
    id: 'nd1', project_id: 'nd1p', name: 'Needs Missing Compatible Dep', version_number: '1.0',
    version_type: 'release', game_versions: ['1.21.4'], loaders: ['fabric'],
    dependencies: [{ dependency_type: 'required', project_id: 'dep-lib', version_id: null }],
    files: [{ url: 'https://cdn.example/needs-dep.jar', filename: 'needs-dep.jar', primary: true, size: payload.length, hashes: { sha1 } }],
  }],
  'dep-lib': [{
    id: 'dl1', project_id: 'dep-lib', name: 'Old Dep', version_number: '0.9',
    version_type: 'release', game_versions: ['1.20.1'], loaders: ['fabric'],
    files: [{ url: 'https://cdn.example/dep-lib-1.20.1.jar', filename: 'dep-lib-1.20.1.jar', primary: true, size: payload.length, hashes: { sha1 } }],
  }],
  'needs-okdep': [{
    id: 'no1', project_id: 'no1p', name: 'Needs Compatible Dep', version_number: '1.0',
    version_type: 'release', game_versions: ['1.21.4'], loaders: ['fabric'],
    dependencies: [{ dependency_type: 'required', project_id: 'okdep', version_id: null }],
    files: [{ url: 'https://cdn.example/needs-okdep.jar', filename: 'needs-okdep.jar', primary: true, size: payload.length, hashes: { sha1 } }],
  }],
  'okdep': [
    {
      id: 'ok-new', project_id: 'okdep', name: 'Ok Dep Newer Wrong MC', version_number: '2.0',
      version_type: 'release', date_published: '2026-05-01T00:00:00Z', game_versions: ['1.20.1'], loaders: ['fabric'],
      files: [{ url: 'https://cdn.example/okdep-1.20.1.jar', filename: 'okdep-1.20.1.jar', primary: true, size: payload.length, hashes: { sha1 } }],
    },
    {
      id: 'ok-fit', project_id: 'okdep', name: 'Ok Dep Compatible', version_number: '1.9',
      version_type: 'release', date_published: '2026-04-01T00:00:00Z', game_versions: ['1.21.4'], loaders: ['fabric'],
      files: [{ url: 'https://cdn.example/okdep-1.21.4.jar', filename: 'okdep-1.21.4.jar', primary: true, size: payload.length, hashes: { sha1 } }],
    },
  ],
  'needs-badver': [{
    id: 'nb1', project_id: 'nb1p', name: 'Needs Bad Explicit Dep', version_number: '1.0',
    version_type: 'release', game_versions: ['1.21.4'], loaders: ['fabric'],
    dependencies: [{ dependency_type: 'required', project_id: 'badver-lib', version_id: 'bad1' }],
    files: [{ url: 'https://cdn.example/needs-badver.jar', filename: 'needs-badver.jar', primary: true, size: payload.length, hashes: { sha1 } }],
  }],
  'badver-lib': [{
    id: 'bad1', project_id: 'badver-lib', name: 'Bad Explicit Dep', version_number: '0.5',
    version_type: 'release', game_versions: ['1.20.1'], loaders: ['fabric'],
    files: [{ url: 'https://cdn.example/badver-lib-1.20.1.jar', filename: 'badver-lib-1.20.1.jar', primary: true, size: payload.length, hashes: { sha1 } }],
  }],
  'needs-nested': [{
    id: 'nn1', project_id: 'nn1p', name: 'Needs Nested Dep', version_number: '1.0',
    version_type: 'release', game_versions: ['1.21.4'], loaders: ['fabric'],
    dependencies: [{ dependency_type: 'required', project_id: 'nest-a', version_id: null }],
    files: [{ url: 'https://cdn.example/needs-nested.jar', filename: 'needs-nested.jar', primary: true, size: payload.length, hashes: { sha1 } }],
  }],
  'nest-a': [{
    id: 'na1', project_id: 'nest-a', name: 'Nested A', version_number: '1.0',
    version_type: 'release', game_versions: ['1.21.4'], loaders: ['fabric'],
    dependencies: [{ dependency_type: 'required', project_id: 'nest-missing', version_id: null }],
    files: [{ url: 'https://cdn.example/nest-a.jar', filename: 'nest-a.jar', primary: true, size: payload.length, hashes: { sha1 } }],
  }],
  'nest-missing': [{
    id: 'nm1', project_id: 'nest-missing', name: 'Nested Missing Compatible', version_number: '0.1',
    version_type: 'release', game_versions: ['1.20.1'], loaders: ['fabric'],
    files: [{ url: 'https://cdn.example/nest-missing-1.20.1.jar', filename: 'nest-missing-1.20.1.jar', primary: true, size: payload.length, hashes: { sha1 } }],
  }],
  'pack-pick': [
    {
      id: 'pp-wrong', project_id: 'pack-pick', name: 'Newer Wrong Pack', version_number: '2.0',
      version_type: 'release', date_published: '2026-06-01T00:00:00Z', game_versions: ['1.20.1'], loaders: ['forge'],
      files: [{ url: 'https://cdn.example/pick-wrong.mrpack', filename: 'pick-wrong.mrpack', primary: true, size: payload.length, hashes: { sha1 } }],
    },
    {
      id: 'pp-alpha', project_id: 'pack-pick', name: 'Newer Alpha Pack', version_number: '1.9-alpha',
      version_type: 'alpha', date_published: '2026-05-15T00:00:00Z', game_versions: ['1.21.4'], loaders: ['fabric'],
      files: [{ url: 'https://cdn.example/pick-alpha.mrpack', filename: 'pick-alpha.mrpack', primary: true, size: payload.length, hashes: { sha1 } }],
    },
    {
      id: 'pp-ok', project_id: 'pack-pick', name: 'Compatible Release Pack', version_number: '1.8',
      version_type: 'release', date_published: '2026-05-01T00:00:00Z', game_versions: ['1.21.4'], loaders: ['fabric'],
      files: [{ url: 'https://cdn.example/pick-ok.mrpack', filename: 'pick-ok.mrpack', primary: true, size: payload.length, hashes: { sha1 } }],
    },
  ],
  'wrong-pack': [{
    id: 'wrong-v1', project_id: 'wrong-pack', name: 'Wrong Version Pack', version_number: '1.0',
    version_type: 'release', date_published: '2026-06-01T00:00:00Z', game_versions: ['1.20.1'], loaders: ['forge'],
    files: [{ url: 'https://cdn.example/WrongPack.mrpack', filename: 'WrongPack.mrpack', primary: true, size: wrongZip.length, hashes: { sha1: wrongZipSha1 } }],
  }],
  'override-pack': [{
    id: 'ov1', project_id: 'override-pack', name: 'Override Order', version_number: '1.0',
    version_type: 'release', date_published: '2026-05-01T00:00:00Z', game_versions: ['1.21.4'], loaders: ['fabric'],
    files: [{ url: 'https://cdn.example/override-pack.mrpack', filename: 'override-pack.mrpack', primary: true, size: overrideZip.length, hashes: { sha1: overrideZipSha1 } }],
  }],
};
const versionById = {};
for (const list of Object.values(versionsByProject)) for (const v of list) versionById[v.id] = v;
const seen = [];
function jsonResponse(obj) {
  return { ok: true, status: 200, url: '', headers: { get: () => null }, json: async () => obj, text: async () => JSON.stringify(obj), arrayBuffer: async () => Buffer.from(JSON.stringify(obj)) };
}
function bufResponse(buf) {
  return { ok: true, status: 200, url: '', headers: { get: (k) => (String(k).toLowerCase() === 'content-length' ? String(buf.length) : null) }, json: async () => ({}), text: async () => buf.toString('utf8'), arrayBuffer: async () => buf, body: null };
}
global.fetch = async (url) => {
  const u = String(url);
  seen.push(u);
  for (const [project, versions] of Object.entries(versionsByProject)) {
    if (u === `https://api.modrinth.com/v2/project/${project}/version`) return jsonResponse(versions);
  }
  const verMatch = /^https:\/\/api\.modrinth\.com\/v2\/version\/([^/]+)$/.exec(u);
  if (verMatch) {
    const v = versionById[decodeURIComponent(verMatch[1])];
    if (v) return jsonResponse(v);
    return { ok: false, status: 404, url: '', headers: { get: () => null }, json: async () => ({}), text: async () => 'not found', arrayBuffer: async () => Buffer.alloc(0) };
  }
  if (cdnBundles[u]) return bufResponse(cdnBundles[u]);
  if (u.startsWith('https://cdn.example/')) return bufResponse(payload);
  throw new Error(`unexpected fetch: ${u}`);
};

const modrinth = require('../core/modrinth');

let passed = 0;
function ok(name, cond) {
  assert(cond, name);
  passed++;
  console.log('PASS', name);
}

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spl-modrinth-test-'));
  const gameDir = path.join(root, 'game');
  try {
    const r = await modrinth.installProject({
      idOrSlug: 'demo-resource', gameDir, versionId: '1.21.4-Fabric', gameVersion: '1.21.4',
      loader: 'fabric', kind: 'resourcepack', isolation: true,
    });
    const rpFile = path.join(gameDir, 'versions', '1.21.4-Fabric', 'resourcepacks', 'demo-resource.zip');
    ok('资源包下载忽略 Fabric 加载器筛选并落到版本隔离目录', fs.existsSync(rpFile) && fs.readFileSync(rpFile).equals(payload) && r.version === '1.0');

    const d = await modrinth.installProject({
      idOrSlug: 'demo-datapack', gameDir, versionId: '1.21.4-Fabric', gameVersion: '1.21.4',
      loader: 'fabric', kind: 'datapack', isolation: true,
    });
    const dpFile = path.join(gameDir, 'versions', '1.21.4-Fabric', 'datapacks', 'demo-datapack.zip');
    ok('数据包下载忽略 Fabric 加载器筛选并落到版本隔离 datapacks', fs.existsSync(dpFile) && d.version === '2.0');

    let modErr = '';
    let err = '';
    try {
      await modrinth.installProject({
        idOrSlug: 'demo-mod', gameDir, versionId: '1.21.4-Fabric', gameVersion: '1.21.4',
        loader: 'fabric', kind: 'mod', isolation: true,
      });
    } catch (e) { modErr = String(e.message || e); }
    ok('Mod 仍严格按加载器筛选，不兼容 Fabric 时不悄悄下载', /没有找到兼容 1\.21\.4 \/ fabric 的文件/.test(modErr));

    err = '';
    try {
      await modrinth.installProject({
        idOrSlug: 'needs-dep', gameDir, versionId: '1.21.4-Fabric', gameVersion: '1.21.4',
        loader: 'fabric', kind: 'mod', isolation: true,
      });
    } catch (e) { err = String(e.message || e); }
    const badDepDest = path.join(gameDir, 'versions', '1.21.4-Fabric', 'mods', 'dep-lib-1.20.1.jar');
    const needsDepMain = path.join(gameDir, 'versions', '1.21.4-Fabric', 'mods', 'needs-dep.jar');
    ok('必需前置没有兼容版本时明确失败、不退回旧版本且回滚已下载主文件', /前置 dep-lib 没有兼容 1\.21\.4 \/ fabric 的版本/.test(err) && !fs.existsSync(badDepDest) && !fs.existsSync(needsDepMain) && !seen.includes('https://cdn.example/dep-lib-1.20.1.jar'));

    fs.mkdirSync(path.dirname(needsDepMain), { recursive: true });
    fs.writeFileSync(needsDepMain, 'existing-main');
    err = '';
    try {
      await modrinth.installProject({
        idOrSlug: 'needs-dep', gameDir, versionId: '1.21.4-Fabric', gameVersion: '1.21.4',
        loader: 'fabric', kind: 'mod', isolation: true,
      });
    } catch (e) { err = String(e.message || e); }
    ok('失败回滚保留安装前已存在的同名文件', /前置 dep-lib 没有兼容/.test(err) && fs.existsSync(needsDepMain) && fs.readFileSync(needsDepMain, 'utf8') === 'existing-main');
    fs.rmSync(needsDepMain, { force: true });

    const modsDirNested = path.join(gameDir, 'versions', '1.21.4-Fabric', 'mods');
    fs.mkdirSync(modsDirNested, { recursive: true });
    const keepFile = path.join(modsDirNested, 'keep.jar');
    fs.writeFileSync(keepFile, 'keep');
    err = '';
    try {
      await modrinth.installProject({
        idOrSlug: 'needs-nested', gameDir, versionId: '1.21.4-Fabric', gameVersion: '1.21.4',
        loader: 'fabric', kind: 'mod', isolation: true,
      });
    } catch (e) { err = String(e.message || e); }
    const nestedFiles = ['needs-nested.jar', 'nest-a.jar', 'nest-missing-1.20.1.jar'].map((f) => path.join(modsDirNested, f));
    ok('嵌套前置失败时一并回滚主文件与各级已下载前置，不误删其他 Mod', /前置 nest-missing 没有兼容 1\.21\.4 \/ fabric 的版本/.test(err) && nestedFiles.every((f) => !fs.existsSync(f)) && !seen.includes('https://cdn.example/nest-missing-1.20.1.jar') && fs.existsSync(keepFile) && fs.readFileSync(keepFile, 'utf8') === 'keep' && fs.readdirSync(modsDirNested).every((n) => !n.startsWith('.spl-install-') && !n.startsWith('.spl-backup-')));

    const okMods = path.join(gameDir, 'versions', '1.21.4-Fabric', 'mods');
    fs.writeFileSync(path.join(okMods, 'needs-okdep.jar'), 'older-main-version');
    const okDep = await modrinth.installProject({
      idOrSlug: 'needs-okdep', gameDir, versionId: '1.21.4-Fabric', gameVersion: '1.21.4',
      loader: 'fabric', kind: 'mod', isolation: true,
    });
    const okMainDest = path.join(okMods, 'needs-okdep.jar');
    const okDepDest = path.join(okMods, 'okdep-1.21.4.jar');
    const wrongDepDest = path.join(okMods, 'okdep-1.20.1.jar');
    ok('必需前置优先选择当前版本+加载器的兼容文件，并整体提交替换旧主文件', fs.existsSync(okDepDest) && fs.existsSync(okMainDest) && fs.readFileSync(okMainDest).equals(payload) && !fs.existsSync(wrongDepDest) && okDep.dependencies.some((d) => d.version_id === 'ok-fit') && !seen.includes('https://cdn.example/okdep-1.20.1.jar'));

    const mainCdnHits = () => seen.filter((u) => u === 'https://cdn.example/needs-okdep.jar').length;
    const depCdnHits = () => seen.filter((u) => u === 'https://cdn.example/okdep-1.21.4.jar').length;
    const mainHitsBefore = mainCdnHits();
    const depHitsBefore = depCdnHits();
    await modrinth.installProject({
      idOrSlug: 'needs-okdep', gameDir, versionId: '1.21.4-Fabric', gameVersion: '1.21.4',
      loader: 'fabric', kind: 'mod', isolation: true,
    });
    ok('已安装且校验一致的主 Mod 与前置再次安装时均复用本地文件，不重复下载',
      mainCdnHits() === mainHitsBefore && depCdnHits() === depHitsBefore
        && fs.readFileSync(okMainDest).equals(payload) && fs.readFileSync(okDepDest).equals(payload));

    fs.writeFileSync(okDepDest, 'corrupted-dependency');
    await modrinth.installProject({
      idOrSlug: 'needs-okdep', gameDir, versionId: '1.21.4-Fabric', gameVersion: '1.21.4',
      loader: 'fabric', kind: 'mod', isolation: true,
    });
    ok('本地前置文件校验不一致时重新下载修复，主文件仍按校验复用',
      mainCdnHits() === mainHitsBefore && depCdnHits() === depHitsBefore + 1
        && fs.readFileSync(okDepDest).equals(payload) && fs.readFileSync(okMainDest).equals(payload));

    ok('安装成功与失败回滚后均不遗留暂存目录或备份文件', fs.readdirSync(okMods).every((n) => !n.startsWith('.spl-install-') && !n.startsWith('.spl-backup-')));

    err = '';
    try {
      await modrinth.installProject({
        idOrSlug: 'needs-badver', gameDir, versionId: '1.21.4-Fabric', gameVersion: '1.21.4',
        loader: 'fabric', kind: 'mod', isolation: true,
      });
    } catch (e) { err = String(e.message || e); }
    const badVerDest = path.join(gameDir, 'versions', '1.21.4-Fabric', 'mods', 'badver-lib-1.20.1.jar');
    ok('显式指定前置版本不兼容当前游戏版本时拒绝下载', /前置 badver-lib 没有兼容 1\.21\.4 \/ fabric 的版本/.test(err) && !fs.existsSync(badVerDest) && !seen.includes('https://cdn.example/badver-lib-1.20.1.jar'));

    // 整合包版本选择与覆盖目录：基础 1.21.4 预置在本地，避免触发原版下载
    const baseDir = path.join(gameDir, 'versions', '1.21.4');
    fs.mkdirSync(baseDir, { recursive: true });
    fs.writeFileSync(path.join(baseDir, '1.21.4.json'), JSON.stringify({ id: '1.21.4', type: 'release' }));
    fs.writeFileSync(path.join(baseDir, '1.21.4.jar'), 'fake-base-jar');

    const pickedPack = modrinth.pickPackVersion(versionsByProject['pack-pick'], { gameVersion: '1.21.4', loader: 'fabric' });
    ok('整合包优先选择当前版本+加载器的正式版，跳过更新的不兼容版与 alpha 版', pickedPack && pickedPack.id === 'pp-ok');

    const seenBeforeWrong = seen.length;
    err = '';
    try {
      await modrinth.installPackProject({ idOrSlug: 'wrong-pack', gameDir, gameVersion: '1.21.4', loader: 'fabric' });
    } catch (e) { err = String(e.message || e); }
    ok('整合包没有兼容版本时明确失败且不下载不兼容文件',
      /没有找到兼容 1\.21\.4 \/ fabric 的 Modrinth 整合包文件/.test(err)
        && !seen.slice(seenBeforeWrong).some((u) => u.includes('WrongPack.mrpack')));

    const ovPack = await modrinth.installPackProject({ idOrSlug: 'override-pack', gameDir, gameVersion: '1.21.4', loader: 'fabric' });
    const ovConfigDir = path.join(gameDir, 'versions', 'Override Order', 'config');
    ok('client-overrides 始终覆盖同名 overrides（不受压缩包条目顺序影响），基础独有覆盖仍保留',
      ovPack.id === 'Override Order' && fs.existsSync(ovConfigDir)
        && fs.readFileSync(path.join(ovConfigDir, 'test.txt'), 'utf8') === 'client'
        && fs.readFileSync(path.join(ovConfigDir, 'base-only.txt'), 'utf8') === 'only-base');

    const seenBeforeProtected = seen.length;
    const protectedCases = [['Protected Pack', 'Protected Pack.json'], ['Protected Jar', 'Protected Jar.jar'], ['Protected Dot', '.pcl2_install.json']];
    const protectedResults = [];
    for (const [packName, rel] of protectedCases) {
      const z = new AdmZip();
      z.addFile('modrinth.index.json', Buffer.from(JSON.stringify({
        formatVersion: 1, game: 'minecraft', versionId: '1', name: packName,
        files: [{ path: rel, downloads: ['https://cdn.example/should-not-download.bin'], hashes: {} }],
        dependencies: { minecraft: '1.21.4' },
      })));
      const packPath = path.join(root, `${packName.replace(/ /g, '-')}.mrpack`);
      fs.writeFileSync(packPath, z.toBuffer());
      let packErr = '';
      try { await modrinth.installModpack({ filePath: packPath, gameDir }); } catch (e) { packErr = String(e.message || e); }
      protectedResults.push({ rel, packErr, exists: fs.existsSync(path.join(gameDir, 'versions', packName)) });
    }
    ok('index 文件不能覆盖版本 JSON/JAR 或安装元数据，失败后清理版本目录且不下载',
      protectedResults.every((x) => /非法覆盖路径/.test(x.packErr) && !x.exists)
        && !seen.slice(seenBeforeProtected).some((u) => u.includes('should-not-download.bin')));

    console.log(`\nModrinth 安装离线回归：${passed}/${passed} 通过`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error(e && e.stack ? e.stack : e);
  process.exit(1);
});

'use strict';
/**
 * OptiFine 安装离线回归：正常安装/自定义名称、已有版本不覆盖、安装器 JSON 校验、
 * 名称非法与安装器/下载失败时不留下半成品版本目录。
 * 全程用本地模块桩与假 fetch，不访问网络，也不启动真实 Java 安装器。
 * 运行：node scripts/optifine-test.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const Module = require('module');
const realChildProcess = require('child_process');
const { EventEmitter } = require('events');
const { PassThrough } = require('stream');

const root = path.resolve(__dirname, '..');
const installPath = require.resolve(path.join(root, 'core', 'install.js'));
const optifinePath = require.resolve(path.join(root, 'core', 'optifine.js'));
const version = require(path.join(root, 'core', 'version.js'));
const savedInstall = require.cache[installPath];

const MC = '1.20.1';
const EDITION = 'HD_U_I7';
const CREATED = `${MC}-OptiFine_${EDITION}`;
const dirs = [];

let passed = 0;
function ok(name, cond) {
  assert(cond, name);
  passed++;
  console.log('PASS', name);
}

function makeDir(tag) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), `spl-of-test-${tag}-`));
  dirs.push(dir);
  return dir;
}

function makeFakeSpawn(onRun) {
  return function fakeSpawn(cmd, args, opts) {
    const proc = new EventEmitter();
    proc.stdout = new PassThrough();
    proc.stderr = new PassThrough();
    proc.kill = () => {};
    setTimeout(() => {
      let code = 0;
      try {
        const r = onRun({ cmd, args, opts, proc });
        if (typeof r === 'number') code = r;
      } catch (e) {
        proc.emit('error', e);
        return;
      }
      proc.stdout.end();
      proc.stderr.end();
      setImmediate(() => proc.emit('close', code));
    }, 5);
    return proc;
  };
}

/** 重新加载 optifine 模块，替换 install 与 child_process 依赖 */
function loadOptifine(stubs) {
  require.cache[installPath] = {
    id: installPath,
    filename: installPath,
    loaded: true,
    exports: {
      installVersion: stubs.installVersion || (async (id, ctx) => writeBase(ctx.gameDir, id)),
    },
  };
  const origLoad = Module._load;
  Module._load = function patchedLoad(request, parent, isMain) {
    if (request === 'child_process' && stubs.spawn) return { ...realChildProcess, spawn: stubs.spawn };
    return origLoad.apply(this, arguments);
  };
  const origOpt = require.cache[optifinePath];
  delete require.cache[optifinePath];
  try {
    return require(optifinePath);
  } finally {
    Module._load = origLoad;
    if (savedInstall) require.cache[installPath] = savedInstall;
    else delete require.cache[installPath];
    if (origOpt) require.cache[optifinePath] = origOpt;
    else delete require.cache[optifinePath];
  }
}

function writeBase(gameDir, id = MC) {
  const dir = version.versionDir(gameDir, id);
  fs.mkdirSync(dir, { recursive: true });
  fs.writeFileSync(path.join(dir, `${id}.json`), JSON.stringify({ id, type: 'release', mainClass: 'net.minecraft.client.main.Main' }, null, 4));
  fs.writeFileSync(path.join(dir, `${id}.jar`), 'base-jar');
  return dir;
}

function makeFetch(status, urls) {
  const buf = Buffer.alloc(120000, 1);
  return async (url) => {
    urls.push(String(url));
    if (status !== 200) return { ok: false, status, text: async () => '', arrayBuffer: async () => new ArrayBuffer(0) };
    if (/adloadx/.test(url)) {
      const html = Buffer.from(`<a href="downloadx?f=OptiFine_${MC}_${EDITION}.jar&amp;x=TOKEN123">download</a>`, 'utf8');
      return {
        ok: true,
        status: 200,
        arrayBuffer: async () => html.buffer.slice(html.byteOffset, html.byteOffset + html.byteLength),
      };
    }
    if (/downloadx/.test(url)) {
      return { ok: true, status: 200, arrayBuffer: async () => buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength) };
    }
    return { ok: false, status: 404, text: async () => '', arrayBuffer: async () => new ArrayBuffer(0) };
  };
}

function writeInstallerOutput(args, fixture, proc) {
  const homeArg = args.find((a) => String(a).startsWith('-Duser.home='));
  assert(homeArg, 'OptiFine 安装器参数缺少 -Duser.home');
  const home = homeArg.slice('-Duser.home='.length);
  const created = fixture.created || CREATED;
  const mcDir = path.join(home, '.minecraft');
  const dir = path.join(mcDir, 'versions', created);
  fs.mkdirSync(dir, { recursive: true });
  if (!fixture.omitJson) {
    const jsonText = fixture.jsonText != null ? fixture.jsonText : JSON.stringify({ id: created, type: 'release', mainClass: 'x' });
    fs.writeFileSync(path.join(dir, `${created}.json`), jsonText, 'utf8');
  }
  fs.writeFileSync(path.join(dir, `${created}.jar`), 'patched-jar');
  fs.writeFileSync(path.join(dir, 'generated.txt'), 'ok');
  if (fixture.extraDir) fs.mkdirSync(path.join(dir, 'extra-subdir'), { recursive: true });
  const libDir = path.join(mcDir, 'libraries', 'optifine');
  fs.mkdirSync(libDir, { recursive: true });
  fs.writeFileSync(path.join(libDir, 'optifine-1.20.1.jar'), 'lib');
  if (fixture.code) return fixture.code;
  proc.stdout.write('OptiFine patched\n');
  return 0;
}

async function runCase(opts = {}) {
  const g = opts.gameDir || makeDir('case');
  if (opts.baseExists !== false) {
    const baseDir = writeBase(g);
    if (opts.baseJarOnly) fs.unlinkSync(path.join(baseDir, `${MC}.json`));
    if (opts.corruptBaseJson) fs.writeFileSync(path.join(baseDir, `${MC}.json`), '{broken', 'utf8');
  }
  if (opts.existingTarget) {
    const dir = version.versionDir(g, opts.existingTarget);
    fs.mkdirSync(dir, { recursive: true });
    fs.writeFileSync(path.join(dir, `${opts.existingTarget}.json`), JSON.stringify({ id: 'sentinel', keep: true }), 'utf8');
    fs.writeFileSync(path.join(dir, `${opts.existingTarget}.jar`), 'old-jar');
    fs.writeFileSync(path.join(dir, 'user-marker.txt'), 'keep');
  }
  const progress = [];
  const urls = [];
  let spawnCalls = 0;
  let installCalls = 0;
  const origFetch = global.fetch;
  global.fetch = makeFetch(opts.fetchStatus || 200, urls);
  const optifine = loadOptifine({
    installVersion: async (id, ctx) => {
      installCalls++;
      writeBase(ctx.gameDir, id);
    },
    spawn: makeFakeSpawn(({ args, proc }) => {
      spawnCalls++;
      return writeInstallerOutput(args, opts.fixture || {}, proc);
    }),
  });
  let result;
  let error;
  try {
    result = await optifine.installOptiFine({
      mcVersion: MC,
      edition: EDITION,
      gameDir: g,
      javaPath: 'java',
      javaMajor: '21',
      name: opts.name || '',
      onProgress: (p) => progress.push(p),
      onLog: () => {},
    });
  } catch (e) {
    error = e;
  } finally {
    global.fetch = origFetch;
  }
  return { gameDir: g, result, error, progress, urls, spawnCalls, installCalls };
}

(async () => {
  try {
    // 1) 默认名称正常安装
    {
      const c = await runCase();
      const dir = version.versionDir(c.gameDir, CREATED);
      const j = JSON.parse(fs.readFileSync(path.join(dir, `${CREATED}.json`), 'utf8'));
      const meta = JSON.parse(fs.readFileSync(path.join(dir, '.pcl2_install.json'), 'utf8'));
      ok('OptiFine 正常安装生成版本 JSON、元数据并复制依赖库',
        !c.error && c.result && c.result.id === CREATED && c.result.baseVersion === MC && c.result.edition === EDITION
          && j.id === CREATED && meta.source === 'optifine' && meta.baseVersion === MC && meta.edition === EDITION
          && fs.existsSync(path.join(dir, 'generated.txt'))
          && fs.existsSync(path.join(c.gameDir, 'libraries', 'optifine', 'optifine-1.20.1.jar'))
          && c.progress.some((p) => p.phase === 'finish') && c.urls.length === 2);
    }

    // 2) 自定义名称 + 自动补装原版
    {
      const c = await runCase({ baseExists: false, name: 'My OptiFine' });
      const dir = version.versionDir(c.gameDir, 'My OptiFine');
      const j = JSON.parse(fs.readFileSync(path.join(dir, 'My OptiFine.json'), 'utf8'));
      const meta = JSON.parse(fs.readFileSync(path.join(dir, '.pcl2_install.json'), 'utf8'));
      ok('OptiFine 自定义名称安装重命名 JSON/jar，并在缺少原版时自动安装底座',
        !c.error && c.result && c.result.id === 'My OptiFine' && c.installCalls === 1
          && j.id === 'My OptiFine' && meta.source === 'optifine'
          && fs.existsSync(path.join(dir, 'My OptiFine.jar'))
          && !fs.existsSync(version.versionDir(c.gameDir, CREATED)));
    }

    // 2.1) 原版目录只有 jar、缺少 JSON：先补全原版再继续，不能等下载安装器后才报错
    {
      const c = await runCase({ baseJarOnly: true });
      ok('OptiFine 检测到原版 JSON 缺失时自动补全原版后继续安装',
        !c.error && c.result && c.result.id === CREATED && c.installCalls === 1
          && c.urls.length === 2 && c.spawnCalls === 1
          && fs.existsSync(path.join(c.gameDir, 'versions', MC, `${MC}.json`)));
    }

    // 2.2) 原版 JSON 损坏：同样先重装原版修复，避免拿着坏底座继续跑安装器
    {
      const c = await runCase({ corruptBaseJson: true });
      ok('OptiFine 检测到原版 JSON 损坏时自动补全原版后继续安装',
        !c.error && c.result && c.result.id === CREATED && c.installCalls === 1
          && c.urls.length === 2 && c.spawnCalls === 1);
    }

    // 3) 已有同名版本不覆盖
    {
      const c = await runCase({ existingTarget: CREATED });
      const dir = version.versionDir(c.gameDir, CREATED);
      const j = JSON.parse(fs.readFileSync(path.join(dir, `${CREATED}.json`), 'utf8'));
      ok('OptiFine 目标版本已存在时拒绝覆盖并保留原目录',
        c.error && /已存在/.test(c.error.message) && j.id === 'sentinel' && j.keep === true
          && fs.readFileSync(path.join(dir, 'user-marker.txt'), 'utf8') === 'keep'
          && fs.readFileSync(path.join(dir, `${CREATED}.jar`), 'utf8') === 'old-jar'
          && !fs.existsSync(path.join(dir, '.pcl2_install.json'))
          && !fs.existsSync(path.join(c.gameDir, 'libraries', 'optifine')));
    }

    // 3.1) 自定义名称目标已存在：不先安装原版、不下载安装器、不启动安装器
    {
      const c = await runCase({ baseExists: false, name: 'My OptiFine', existingTarget: 'My OptiFine' });
      const dir = version.versionDir(c.gameDir, 'My OptiFine');
      ok('OptiFine 自定义名称冲突在安装原版与下载安装器前拒绝',
        c.error && /版本「My OptiFine」已存在/.test(c.error.message)
          && c.installCalls === 0 && c.urls.length === 0 && c.spawnCalls === 0
          && !fs.existsSync(version.versionDir(c.gameDir, MC))
          && fs.readFileSync(path.join(dir, 'user-marker.txt'), 'utf8') === 'keep'
          && fs.readFileSync(path.join(dir, 'My OptiFine.jar'), 'utf8') === 'old-jar'
          && !fs.existsSync(path.join(dir, '.pcl2_install.json')));
    }

    // 4) 安装器生成的 JSON 语法损坏
    {
      const c = await runCase({ fixture: { jsonText: '{bad json' } });
      ok('OptiFine 安装器 JSON 语法损坏时给出明确错误且不残留版本目录',
        c.error && /安装器生成的版本 JSON 解析失败（1\.20\.1-OptiFine_HD_U_I7\.json）/.test(c.error.message)
          && !fs.existsSync(version.versionDir(c.gameDir, CREATED))
          && !fs.existsSync(path.join(c.gameDir, 'libraries', 'optifine')));
    }

    // 5) 安装器生成的 JSON 根节点为 null
    {
      const c = await runCase({ fixture: { jsonText: 'null' } });
      ok('OptiFine 安装器 JSON 根节点非对象时给出明确格式错误且不残留版本目录',
        c.error && /安装器生成的版本 JSON 格式不正确（1\.20\.1-OptiFine_HD_U_I7\.json 根节点必须是对象）/.test(c.error.message)
          && !fs.existsSync(version.versionDir(c.gameDir, CREATED)));
    }

    // 6) 安装器没有生成版本 JSON
    {
      const c = await runCase({ fixture: { omitJson: true } });
      ok('OptiFine 安装器缺少版本 JSON 时报错且不创建目标版本',
        c.error && /没有生成版本 JSON/.test(c.error.message)
          && !fs.existsSync(version.versionDir(c.gameDir, CREATED)));
    }

    // 7) 显式名称与原版相同：下载前即拒绝
    {
      const c = await runCase({ name: MC });
      ok('OptiFine 安装名称与原版相同时提前拒绝，不下载安装器也不创建版本',
        c.error && /不能与原版版本相同/.test(c.error.message)
          && c.urls.length === 0 && c.spawnCalls === 0
          && JSON.stringify(fs.readdirSync(path.join(c.gameDir, 'versions')).sort()) === JSON.stringify([MC]));
    }

    // 8) 安装器退出码非 0
    {
      const c = await runCase({ fixture: { code: 2 } });
      ok('OptiFine 安装器退出码非 0 时报错且不创建目标版本',
        c.error && /退出代码 2/.test(c.error.message)
          && !fs.existsSync(version.versionDir(c.gameDir, CREATED))
          && fs.existsSync(version.versionDir(c.gameDir, MC)));
    }

    // 9) 安装器下载失败
    {
      const c = await runCase({ fetchStatus: 404 });
      ok('OptiFine 安装器下载失败时不启动安装器也不创建目标版本',
        c.error && /HTTP 404/.test(c.error.message) && c.spawnCalls === 0
          && !fs.existsSync(version.versionDir(c.gameDir, CREATED))
          && fs.existsSync(version.versionDir(c.gameDir, MC)));
    }

    // 10) 复制落位中途失败时回滚本轮新建目标目录
    {
      const c = await runCase({ fixture: { extraDir: true } });
      ok('OptiFine 落位复制中途失败时清理本轮新建目标目录',
        c.error && !fs.existsSync(version.versionDir(c.gameDir, CREATED))
          && !fs.existsSync(path.join(c.gameDir, 'libraries', 'optifine')));
    }

    console.log(`\nOptiFine 安装回归：${passed}/${passed} 通过`);
  } finally {
    for (const d of dirs) fs.rmSync(d, { recursive: true, force: true });
  }
})().catch((e) => {
  console.error('FAIL', e && e.stack ? e.stack : e);
  process.exit(1);
});
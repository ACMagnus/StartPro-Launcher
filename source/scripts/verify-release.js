'use strict';
/**
 * 发行包完整性校验（发布前/发布后核对，防止 1.5.12 漏打 adm-zip 的事故再次发生）：
 *   1. app.asar 必须包含 main.js、preload.js、package.json、全部 core/*.js、renderer/index.html；
 *   2. package.json 中声明的每个生产依赖都必须实际打进 asar，且版本与 package-lock 一致；
 *   3. 解包到临时目录，在移除 NODE_PATH 的干净环境下逐个 require 所有 core 模块；
 *   4. 发行目录里的 StartPro-Web.html 必须存在，源码版本一致时还要求与源码构建产物 SHA-256 相同。
 *
 * 用法：
 *   NODE_PATH=/tmp/tools/node_modules node scripts/verify-release.js <发行目录或 app.asar>
 * 依赖：asar（仅用于读取/解包，Node 侧维护脚本使用，不随发行包分发）
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');
const { spawnSync } = require('child_process');

let asar = null;
try {
  asar = require('asar');
} catch (e) {
  try {
    asar = require('@electron/asar');
  } catch (e2) {
    console.error('缺少 asar 模块：请通过 NODE_PATH 指向包含 asar 的 node_modules，或先执行 npm install asar');
    process.exit(2);
  }
}

const srcRoot = path.resolve(__dirname, '..');
const sha256 = (file) => crypto.createHash('sha256').update(fs.readFileSync(file)).digest('hex');
let pass = 0;
let fail = 0;
const ok = (name, cond, detail = '') => {
  if (cond) {
    pass++;
    console.log('PASS', name);
  } else {
    fail++;
    console.log('FAIL', name, detail || '');
  }
};

function main() {
  const targetArg = process.argv[2];
  if (!targetArg) {
    console.error('用法：node scripts/verify-release.js <发行目录或 app.asar>');
    process.exit(2);
  }
  const target = path.resolve(targetArg);
  let asarPath = target;
  let releaseDir = null;
  if (fs.existsSync(target) && fs.statSync(target).isDirectory()) {
    releaseDir = target;
    asarPath = path.join(target, 'resources', 'app.asar');
  } else {
    releaseDir = path.basename(path.dirname(path.dirname(target))) === 'resources' ? path.dirname(path.dirname(target)) : null;
  }
  ok('app.asar 存在且非空', fs.existsSync(asarPath) && fs.statSync(asarPath).isFile() && fs.statSync(asarPath).size > 0, asarPath);
  if (fail) process.exit(1);

  const entries = asar.listPackage(asarPath).map((p) => p.replace(/^[\\/]+/, '').replace(/\\/g, '/'));
  const entrySet = new Set(entries);
  const readAsarJson = (rel) => JSON.parse(asar.extractFile(asarPath, rel).toString('utf8'));
  const pkg = readAsarJson('package.json');
  ok('asar 内 package.json 可读取', pkg && typeof pkg.version === 'string' && pkg.version.length > 0);

  // 1. 核心文件与源码模块完整性
  const sourceCore = fs.readdirSync(path.join(srcRoot, 'core')).filter((f) => f.endsWith('.js')).sort();
  for (const rel of ['main.js', 'preload.js', 'package.json', 'renderer/index.html']) {
    ok(`asar 包含 ${rel}`, entrySet.has(rel));
  }
  const missingCore = sourceCore.filter((f) => !entrySet.has(`core/${f}`));
  ok(`asar 包含全部 ${sourceCore.length} 个 core 模块`, missingCore.length === 0, missingCore.join(', '));
  ok('asar 内 main.js 与源码一致', (() => {
    try {
      return sha256(path.join(srcRoot, 'main.js')) === crypto.createHash('sha256').update(asar.extractFile(asarPath, 'main.js')).digest('hex');
    } catch {
      return false;
    }
  })());
  ok('asar 内 renderer/index.html 与源码一致', (() => {
    try {
      return sha256(path.join(srcRoot, 'renderer', 'index.html')) === crypto.createHash('sha256').update(asar.extractFile(asarPath, 'renderer/index.html')).digest('hex');
    } catch {
      return false;
    }
  })());

  // 2. 生产依赖必须全部随包携带，版本与 lock 文件一致
  const deps = Object.keys(pkg.dependencies || {});
  ok('存在生产依赖声明', deps.length > 0);
  let lock = null;
  try {
    lock = JSON.parse(fs.readFileSync(path.join(srcRoot, 'package-lock.json'), 'utf8'));
  } catch {}
  for (const dep of deps) {
    const depPkgPath = `node_modules/${dep}/package.json`;
    const present = entrySet.has(depPkgPath);
    let actualVersion = '';
    if (present) {
      try {
        actualVersion = readAsarJson(depPkgPath).version || '';
      } catch {}
    }
    const locked = lock && lock.packages && lock.packages[`node_modules/${dep}`] ? lock.packages[`node_modules/${dep}`].version : null;
    ok(
      `asar 包含生产依赖 ${dep}${actualVersion ? '@' + actualVersion : ''}`,
      present && !!actualVersion && (!locked || locked === actualVersion),
      present ? `lock=${locked || '?'} actual=${actualVersion || '?'}` : '缺失'
    );
  }
  const nodeModulesEntries = entries.filter((p) => p.startsWith('node_modules/'));
  console.log(`INFO asar: ${fs.statSync(asarPath).size} B，${entries.length} 条目，其中 node_modules ${nodeModulesEntries.length} 条目，版本 ${pkg.version}`);

  // 3. 解包到临时目录，在干净环境（无 NODE_PATH / NODE_OPTIONS）加载全部 core 模块
  const extractDir = fs.mkdtempSync(path.join(os.tmpdir(), 'spl-verify-release-'));
  try {
    asar.extractAll(asarPath, extractDir);
    const cleanEnv = { ...process.env };
    delete cleanEnv.NODE_PATH;
    delete cleanEnv.NODE_OPTIONS;
    delete cleanEnv.ELECTRON_RUN_AS_NODE;
    const loadScript = [
      "const fs=require('fs');",
      "const files=fs.readdirSync('./core').filter(f=>f.endsWith('.js')).sort();",
      "if (!files.length) throw new Error('core 目录为空');",
      "const missing=files.filter(f=>!fs.existsSync('./core/'+f));",
      "if (missing.length) throw new Error('缺少 '+missing.join(','));",
      "for (const f of files) require('./core/'+f);",
      "const AdmZip=require('adm-zip'); if (typeof AdmZip!=='function') throw new Error('adm-zip 加载异常');",
      "console.log('LOADED', files.length);",
    ].join('');
    const r = spawnSync(process.execPath, ['-e', loadScript], { cwd: extractDir, env: cleanEnv, encoding: 'utf8', timeout: 60000 });
    const loadedMatch = /LOADED (\d+)/.exec(r.stdout || '');
    ok(
      `解包后脱离 NODE_PATH 可加载全部 ${sourceCore.length} 个 core 模块与 adm-zip`,
      r.status === 0 && !!loadedMatch && Number(loadedMatch[1]) === sourceCore.length,
      (r.error && r.error.message) || (r.stderr || '').split('\n').slice(0, 3).join(' | ')
    );
  } finally {
    fs.rmSync(extractDir, { recursive: true, force: true });
  }

  // 4. 发行目录的网页版文件与源码版本一致时的哈希核对
  if (releaseDir) {
    const webFile = path.join(releaseDir, 'StartPro-Web.html');
    ok('发行目录包含非空 StartPro-Web.html', fs.existsSync(webFile) && fs.statSync(webFile).size > 0, webFile);
    let sourcePkg = null;
    try {
      sourcePkg = JSON.parse(fs.readFileSync(path.join(srcRoot, 'package.json'), 'utf8'));
    } catch {}
    const srcWebFile = path.join(srcRoot, 'StartPro-Web.html');
    if (sourcePkg && sourcePkg.version === pkg.version && fs.existsSync(webFile) && fs.existsSync(srcWebFile)) {
      const a = sha256(webFile);
      const b = sha256(srcWebFile);
      ok('发行目录 StartPro-Web.html 与源码构建产物 SHA-256 一致', a === b, `${a.slice(0, 12)} vs ${b.slice(0, 12)}`);
    } else if (sourcePkg && fs.existsSync(webFile)) {
      console.log(`INFO 源码版本 ${sourcePkg.version} 与 asar 版本 ${pkg.version} 不同，跳过网页版哈希比对`);
    }
  }

  console.log(`\n发行包完整性校验：${pass}/${pass + fail} 通过${fail ? '（存在失败项）' : ''}`);
  process.exit(fail ? 1 : 0);
}

main();

'use strict';
/**
 * 安装器离线回归：
 * - 自定义版本名校验/规范化（跨平台安全、保留自动名称）
 * - Forge 安装器独立临时目录、失败清理、成功重命名、日志跨块 UTF-8 解码
 * 运行：node scripts/installer-test.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const { sanitizeVersionName } = require('../core/version');
const forge = require('../core/forge');
const { extractCommand } = require('../core/java');

const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spl-installer-test-'));
let pass = 0;
const ok = (name, cond) => {
  assert(cond, name);
  pass++;
  console.log('PASS', name);
};
const tempDirs = () => fs.readdirSync(os.tmpdir()).filter((n) => n.startsWith('startpro-forge-') || n.startsWith('startpro-neoforge-'));

async function main() {
  // 1. 版本名规范化
  ok('自动生成的加载器版本名保持不变',
    sanitizeVersionName('1.21.4-Fabric 0.16.10', 'x') === '1.21.4-Fabric 0.16.10'
      && sanitizeVersionName('1.21.1-NeoForge 21.1.209', 'x') === '1.21.1-NeoForge 21.1.209');
  ok('Windows 非法字符全部替换、首尾点空格清理',
    sanitizeVersionName('  a:b*c?d"e<f>g|h  ', 'fb') === 'a_b_c_d_e_f_g_h'
      && sanitizeVersionName('name. . ', 'fb') === 'name'
      && sanitizeVersionName('..hidden', 'fb') === 'hidden');
  ok('路径分隔符不会残留，结果始终是单层安全名称',
    !/[\\/]/.test(sanitizeVersionName('..\\..\\evil/name', 'fb')) && sanitizeVersionName('..\\..\\evil/name', 'fb').startsWith('_'));
  ok('空名称/仅点号回退到 fallback，Windows 保留设备名加前缀，超长名称截断到 80',
    sanitizeVersionName('...', 'fallback') === 'fallback'
      && sanitizeVersionName('', 'fallback') === 'fallback'
      && sanitizeVersionName('CON', 'fb') === '_CON'
      && sanitizeVersionName('nul.txt', 'fb') === '_nul.txt'
      && sanitizeVersionName('x'.repeat(120), 'fb').length === 80);

  // 1.5 Windows 解压命令安全传递路径（用户名/目录可能包含单引号或 $）
  const trickyZip = "C:\\Users\\O'Brien\\$tmp\\jdk.zip";
  const trickyOut = "C:\\Users\\O'Brien\\$tmp\\out";
  const winCmd = extractCommand(trickyZip, trickyOut, 'win32');
  ok('Windows 解压命令通过环境变量传路径，不把单引号/美元符号拼进 PowerShell 代码',
    winCmd.cmd === 'powershell' && !winCmd.args.join(' ').includes(trickyZip)
      && !winCmd.args.join(' ').includes('$tmp') && /\$env:SPL_ZIP/.test(winCmd.args[winCmd.args.length - 1])
      && winCmd.env.SPL_ZIP === trickyZip && winCmd.env.SPL_DEST === trickyOut);
  const nixCmd = extractCommand('/tmp/a b.zip', "/tmp/O'Brien", 'linux');
  ok('Linux/macOS zip 解压改用 unzip 并通过参数数组传递含空格/引号路径',
    nixCmd.cmd === 'unzip' && nixCmd.args.includes('/tmp/a b.zip') && nixCmd.args.includes("/tmp/O'Brien") && !nixCmd.args.includes('-C'));

  // 2. 模拟下载源（只响应 Forge installer 地址）
  const originalFetch = global.fetch;
  let fetchCalls = [];
  global.fetch = async (url, init = {}) => {
    const u = String(url);
    fetchCalls.push({ url: u, range: (init.headers && (init.headers.Range || init.headers.range)) || '', encoding: (init.headers && (init.headers['Accept-Encoding'] || init.headers['accept-encoding'])) || '' });
    if (!/forge-1\.17\.1-0\.0\.[12]-installer\.jar$/.test(u)) throw new Error(`unexpected fetch ${u}`);
    const range = (init.headers && (init.headers.Range || init.headers.range)) || '';
    if (range === 'bytes=0-0') {
      return new Response(Buffer.from('J'), { status: 206, headers: { 'Content-Range': 'bytes 0-0/4', 'Content-Length': '1' } });
    }
    return new Response(Buffer.from('JAR!'), { status: 200, headers: { 'Content-Length': '4' } });
  };

  try {
    // 3. 安装器失败：临时目录必须清理，错误日志跨块中文完整
    const badDir = path.join(root, 'bad-game');
    fs.mkdirSync(badDir, { recursive: true });
    const failJava = path.join(root, 'fail-java.sh');
    const failCode = `const o=process.stdout;o.write(Buffer.from("e4b8","hex"));setTimeout(()=>{o.write(Buffer.from("ad0a","hex"));process.stderr.write("installer boom\\n");process.exit(2);},30);`;
    fs.writeFileSync(failJava, `#!/bin/sh\n"${process.execPath}" -e '${failCode}'\n`);
    fs.chmodSync(failJava, 0o755);
    const beforeFail = tempDirs();
    const failLogs = [];
    let failErr = null;
    try {
      await forge.installForge({ mcVersion: '1.17.1', forgeVersion: '0.0.1', gameDir: badDir, javaPath: failJava, installBase: false, onLog: (l) => failLogs.push(l) });
    } catch (e) {
      failErr = e;
    }
    const leakedFail = tempDirs().filter((n) => !beforeFail.includes(n));
    ok('Forge 安装器失败时抛出可读错误', !!failErr && /安装器退出码 2/.test(failErr.message));
    ok('安装器失败后独立临时目录被清理，不残留 installer.jar',
      leakedFail.length === 0 && !fs.existsSync(path.join(badDir, 'versions', '1.17.1-Forge 0.0.1')));
    ok('安装器日志跨块 UTF-8 中文完整拼接且未出现替换字符',
      failLogs.includes('中') && failLogs.includes('installer boom') && !failLogs.some((l) => l.includes('\uFFFD')));
    ok('安装器请求下载了 installer 并带 identity 编码探测',
      fetchCalls.length >= 2 && fetchCalls[0].encoding === 'identity');

    // 4. 安装器成功 + 自定义名称规范化 + 生成目录重命名
    fetchCalls = [];
    const gameDir = path.join(root, 'good-game');
    fs.mkdirSync(path.join(gameDir, 'versions', '1.17.1'), { recursive: true });
    fs.writeFileSync(path.join(gameDir, 'versions', '1.17.1', '1.17.1.json'), JSON.stringify({ id: '1.17.1' }), 'utf8');
    fs.writeFileSync(path.join(gameDir, 'versions', '1.17.1', '1.17.1.jar'), 'jar');
    const okJava = path.join(root, 'ok-java.sh');
    const mkCode = `const fs=require("fs"),path=require("path");const g=process.argv[1];const id="1.17.1-forge-0.0.2";const d=path.join(g,"versions",id);fs.mkdirSync(d,{recursive:true});fs.writeFileSync(path.join(d,id+".json"),JSON.stringify({id,inheritsFrom:"1.17.1",mainClass:"cpw.mods.modern.Main"}));fs.writeFileSync(path.join(d,id+".jar"),"jar");process.stdout.write("安装完成\\n");`;
    fs.writeFileSync(okJava, `#!/bin/sh\n"${process.execPath}" -e '${mkCode}' "$4"\n`);
    fs.chmodSync(okJava, 0o755);
    const beforeOk = tempDirs();
    const succLogs = [];
    const res = await forge.installForge({
      mcVersion: '1.17.1', forgeVersion: '0.0.2', gameDir, javaPath: okJava, installBase: false,
      name: 'Forge:Custom*Name', onLog: (l) => succLogs.push(l),
    });
    const leakedOk = tempDirs().filter((n) => !beforeOk.includes(n));
    const outDir = path.join(gameDir, 'versions', 'Forge_Custom_Name');
    const outJson = JSON.parse(fs.readFileSync(path.join(outDir, 'Forge_Custom_Name.json'), 'utf8'));
    const marker = JSON.parse(fs.readFileSync(path.join(outDir, '.pcl2_install.json'), 'utf8'));
    ok('Forge 安装成功并应用规范化后的自定义名称',
      res.id === 'Forge_Custom_Name' && fs.existsSync(outDir) && fs.existsSync(path.join(outDir, 'Forge_Custom_Name.jar'))
        && outJson.id === 'Forge_Custom_Name' && outJson.type === 'forge' && marker.originalId === '1.17.1-forge-0.0.2');
    ok('成功安装后临时目录被清理，生成目录已重命名（旧目录不存在）',
      leakedOk.length === 0 && !fs.existsSync(path.join(gameDir, 'versions', '1.17.1-forge-0.0.2')));
    ok('成功安装输出日志可读且包含中文', succLogs.includes('安装完成') && fetchCalls.length === 2);
  } finally {
    global.fetch = originalFetch;
  }

  console.log(`\n安装器回归测试：${pass}/${pass} 通过`);
}

main()
  .catch((e) => {
    console.error('FAIL', e && e.stack ? e.stack : e);
    process.exitCode = 1;
  })
  .finally(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
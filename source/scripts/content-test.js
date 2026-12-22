'use strict';
/**
 * 内容管理回归：资源包/光影包文件夹启停（含版本号与点号名称）、Mod 元数据、重名检测与路径校验。
 * 运行：NODE_PATH=/tmp/tools/node_modules node scripts/content-test.js
 */
const fs = require('fs');
const os = require('os');
const path = require('path');
const assert = require('assert');
const AdmZip = require('adm-zip');
const content = require('../core/content');

let passed = 0;
function ok(name, cond) {
  assert(cond, name);
  passed++;
  console.log('PASS', name);
}

function throws(fn, re, name) {
  let msg = '';
  try {
    fn();
  } catch (e) {
    msg = String((e && e.message) || e);
  }
  assert(re.test(msg), `${name}（实际：${msg || '未抛错'}）`);
  passed++;
  console.log('PASS', name);
}

function makeModJar(file, meta) {
  const zip = new AdmZip();
  zip.addFile('fabric.mod.json', Buffer.from(JSON.stringify(meta), 'utf8'));
  zip.addFile('META-INF/MANIFEST.MF', Buffer.from('Manifest-Version: 1.0\n', 'utf8'));
  zip.writeZip(file);
}

function makePackZip(file, pack) {
  const zip = new AdmZip();
  zip.addFile('pack.mcmeta', Buffer.from(JSON.stringify({ pack }), 'utf8'));
  zip.addFile('assets/test.txt', Buffer.from('x', 'utf8'));
  zip.writeZip(file);
}

(() => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spl-content-test-'));
  const gameDir = path.join(root, 'game');
  try {
    // 1. 资源包/光影包文件夹：名称带版本号或点号也必须能列出、单独启停和删除
    const rpDir = path.join(gameDir, 'resourcepacks');
    const spDir = path.join(gameDir, 'shaderpacks');
    fs.mkdirSync(path.join(rpDir, 'Fresh Animations 1.9'), { recursive: true });
    fs.writeFileSync(path.join(rpDir, 'Fresh Animations 1.9', 'pack.mcmeta'), JSON.stringify({ pack: { pack_format: 34, description: '动画资源包' } }));
    fs.mkdirSync(path.join(rpDir, 'Vanilla Tweaks.zip'), { recursive: true });
    fs.mkdirSync(path.join(spDir, 'BSL 8.3.6'), { recursive: true });
    const rpList = content.list(gameDir, 'resourcepacks');
    ok('资源包列表能扫描到带版本号和点号的文件夹',
      rpList.items.some((x) => x.name === 'Fresh Animations 1.9' && x.isDir && x.enabled && x.version === '格式 34')
      && rpList.items.some((x) => x.name === 'Vanilla Tweaks.zip' && x.isDir));

    let r = content.toggle(gameDir, 'resourcepacks', 'Fresh Animations 1.9', false);
    ok('单个禁用带版本号的资源包文件夹会改名为 .disabled',
      r.items.some((x) => x.name === 'Fresh Animations 1.9.disabled' && !x.enabled && x.isDir)
      && !fs.existsSync(path.join(rpDir, 'Fresh Animations 1.9'))
      && fs.existsSync(path.join(rpDir, 'Fresh Animations 1.9.disabled', 'pack.mcmeta')));
    r = content.toggle(gameDir, 'resourcepacks', 'Fresh Animations 1.9.disabled', true);
    ok('单个启用带版本号的资源包文件夹会恢复原名并保留内容',
      r.items.some((x) => x.name === 'Fresh Animations 1.9' && x.enabled && x.isDir)
      && fs.existsSync(path.join(rpDir, 'Fresh Animations 1.9', 'pack.mcmeta')));

    r = content.toggle(gameDir, 'shaderpacks', 'BSL 8.3.6', false);
    ok('光影包文件夹名称带点号时也能单独禁用',
      r.items.length === 1 && r.items[0].name === 'BSL 8.3.6.disabled' && !r.items[0].enabled);
    r = content.toggle(gameDir, 'shaderpacks', 'BSL 8.3.6.disabled', true);
    ok('光影包文件夹名称带点号时也能单独启用',
      r.items.length === 1 && r.items[0].name === 'BSL 8.3.6' && r.items[0].enabled);

    r = content.toggleAll(gameDir, 'resourcepacks', false);
    ok('批量禁用同时处理资源包文件夹与 .zip 文件夹',
      r.items.every((x) => !x.enabled)
      && fs.existsSync(path.join(rpDir, 'Fresh Animations 1.9.disabled'))
      && fs.existsSync(path.join(rpDir, 'Vanilla Tweaks.zip.disabled')));
    r = content.toggleAll(gameDir, 'resourcepacks', true);
    ok('批量启用还原全部资源包名称', r.items.every((x) => x.enabled));

    // 2. 资源包/光影包 zip 元数据与 Mod jar 元数据
    makePackZip(path.join(rpDir, 'Faithful 32x.zip'), { pack_format: 22, description: '经典像素材质' });
    const rpZip = content.list(gameDir, 'resourcepacks').items.find((x) => x.name === 'Faithful 32x.zip');
    ok('资源包 zip 读取 pack.mcmeta 描述与格式',
      rpZip && rpZip.id === '' && rpZip.version === '格式 22' && rpZip.desc === '经典像素材质');

    const modsDir = path.join(gameDir, 'mods');
    fs.mkdirSync(modsDir, { recursive: true });
    makeModJar(path.join(modsDir, 'sodium-fabric-0.6.jar'), { id: 'sodium', name: 'Sodium', version: '0.6.0', description: '渲染优化' });
    makeModJar(path.join(modsDir, 'sodium-extra.jar'), { id: 'sodium', name: 'Sodium Extra', version: '0.6.1', description: '附加选项' });
    const modList = content.list(gameDir, 'mods');
    const sodium = modList.items.find((x) => x.name === 'sodium-fabric-0.6.jar');
    ok('Mod jar 能读取 fabric.mod.json 元数据',
      sodium && sodium.id === 'sodium' && sodium.title === 'Sodium' && sodium.version === '0.6.0' && sodium.desc === '渲染优化');
    ok('不同文件名的同一 modId 会被标记为重复安装',
      modList.duplicates.length === 1 && modList.duplicates[0].key === 'sodium' && modList.duplicates[0].names.length === 2);

    r = content.toggle(gameDir, 'mods', 'sodium-extra.jar', false);
    ok('Mod 单独禁用后保留元数据并仍提示同 modId 重复安装', r.duplicates.length === 1
      && r.items.some((x) => x.name === 'sodium-extra.jar.disabled' && !x.enabled && x.title === 'Sodium Extra'));
    r = content.toggle(gameDir, 'mods', 'sodium-extra.jar.disabled', true);
    ok('Mod 再次启用后恢复正常名称与重复提醒', r.duplicates.length === 1 && r.items.some((x) => x.name === 'sodium-extra.jar' && x.enabled));

    // 3. 重名冲突与非法名称
    fs.mkdirSync(path.join(rpDir, 'Pack 1.0.disabled'), { recursive: true });
    fs.mkdirSync(path.join(rpDir, 'Pack 1.0'), { recursive: true });
    throws(() => content.toggle(gameDir, 'resourcepacks', 'Pack 1.0', false), /目标文件已存在/, '目标名称已被占用时拒绝覆盖');
    const collision = content.toggleAll(gameDir, 'resourcepacks', true);
    ok('批量启用遇到目标名称冲突时跳过并记录失败项',
      Array.isArray(collision.failed)
      && collision.failed.length === 1
      && collision.failed[0].name === 'Pack 1.0.disabled'
      && /目标文件已存在/.test(collision.failed[0].error)
      && collision.items.some((x) => x.name === 'Pack 1.0' && x.enabled)
      && collision.items.some((x) => x.name === 'Pack 1.0.disabled' && !x.enabled));
    fs.rmSync(path.join(rpDir, 'Pack 1.0.disabled'), { recursive: true, force: true });

    fs.mkdirSync(path.join(modsDir, 'BadDir.jar'), { recursive: true });
    throws(() => content.toggle(gameDir, 'mods', 'BadDir.jar', false), /不是可管理的Mod文件/, 'Mod 目录中不接受文件夹');
    fs.rmSync(path.join(modsDir, 'BadDir.jar'), { recursive: true, force: true });
    fs.writeFileSync(path.join(rpDir, 'notes.txt'), 'not a pack');
    throws(() => content.toggle(gameDir, 'resourcepacks', 'notes.txt', false), /不是可管理的资源包文件/, '非资源包文件扩展名被拒绝');
    throws(() => content.toggle(gameDir, 'resourcepacks', '../escape.zip', false), /非法的文件名/, '拒绝父目录穿越名称');
    throws(() => content.toggle(gameDir, 'resourcepacks', 'sub/pack.zip', false), /非法的文件名/, '拒绝带路径分隔符的名称');
    throws(() => content.toggle(gameDir, 'resourcepacks', 'missing.zip', false), /资源包不存在/, '不存在的条目给出明确错误');
    throws(() => content.list(gameDir, 'unknown'), /不支持的内容类型/, '未知内容类型给出明确错误');

    // 4. 删除：普通文件与带版本号文件夹都可以删除
    content.remove(gameDir, 'mods', 'sodium-fabric-0.6.jar');
    ok('Mod 文件删除成功', !fs.existsSync(path.join(modsDir, 'sodium-fabric-0.6.jar')));
    content.remove(gameDir, 'resourcepacks', 'Fresh Animations 1.9');
    ok('带版本号的资源包文件夹删除成功且不残留',
      !fs.existsSync(path.join(rpDir, 'Fresh Animations 1.9')) && !fs.existsSync(path.join(rpDir, 'Fresh Animations 1.9.disabled')));
    content.remove(gameDir, 'resourcepacks', 'Vanilla Tweaks.zip');
    ok('扩展名像 .zip 的资源包文件夹也可删除', !fs.existsSync(path.join(rpDir, 'Vanilla Tweaks.zip')));
    content.remove(gameDir, 'shaderpacks', 'BSL 8.3.6');
    ok('光影包文件夹删除成功', !fs.existsSync(path.join(spDir, 'BSL 8.3.6')));

    console.log(`\n全部通过：${passed} 项`);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
})();
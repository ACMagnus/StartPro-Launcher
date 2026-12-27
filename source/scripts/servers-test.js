'use strict';
/**
 * 服务器列表回归：版本隔离目录选择、servers.dat NBT 读写、地址解析、MOTD 清洗与本地 Server List Ping。
 * 运行：node scripts/servers-test.js
 */
const fs = require('fs');
const fsp = fs.promises;
const os = require('os');
const path = require('path');
const net = require('net');
const dns = require('dns');
const zlib = require('zlib');
const assert = require('assert');
const servers = require('../core/servers');
const { readNbt, writeServersNbt } = require('../core/nbt');

let passed = 0;
function ok(name, cond) {
  assert(cond, name);
  passed++;
  console.log('PASS', name);
}

function varInt(v) {
  const out = [];
  v = v >>> 0;
  do {
    let b = v & 0x7f;
    v >>>= 7;
    if (v) b |= 0x80;
    out.push(b);
  } while (v);
  return Buffer.from(out);
}

function statusFrame(obj) {
  const text = Buffer.from(JSON.stringify(obj), 'utf8');
  const body = Buffer.concat([varInt(0), varInt(text.length), text]);
  return Buffer.concat([varInt(body.length), body]);
}

(async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'spl-servers-test-'));
  const base = path.join(root, 'game');
  const vid = '1.21.4-Fabric 0.16.10';
  let mockServer = null;
  let silentServer = null;
  const origResolveSrv = dns.promises.resolveSrv;
  try {
    // 1. 版本隔离路径选择
    ok('未选择版本时使用全局游戏目录', servers.serversGameDir(base, '', true) === base);
    ok('版本隔离开启时定位到 versions/<id>',
      (() => { fs.mkdirSync(path.join(base, 'versions', vid), { recursive: true }); return path.resolve(servers.serversGameDir(base, vid, true)) === path.resolve(path.join(base, 'versions', vid)); })());
    ok('版本隔离开启但版本目录不存在时回退到全局游戏目录', servers.serversGameDir(base, 'not-installed', true) === base);
    ok('版本隔离关闭时仍使用全局游戏目录', servers.serversGameDir(base, vid, false) === base);
    ok('非法版本名回退到全局游戏目录', servers.serversGameDir(base, '../evil', true) === base);

    // 2. 隔离目录写入：不影响全局 servers.dat，读回字段正确
    const isoDir = servers.serversGameDir(base, vid, true);
    const add1 = await servers.addServer(isoDir, { ip: 'play.example.com:25570', name: '' });
    ok('添加服务器返回更新后的列表并使用主机名补全名称',
      add1.ok && add1.servers.length === 1 && add1.servers[0].name === 'play.example.com' && add1.servers[0].ip === 'play.example.com:25570');
    ok('隔离目录生成了 gzip NBT 的 servers.dat，全局目录未受影响',
      fs.existsSync(servers.serversDatPath(isoDir)) && zlib.gunzipSync(fs.readFileSync(servers.serversDatPath(isoDir))).length > 0
        && !fs.existsSync(servers.serversDatPath(base)) && (await servers.listServers(base)).length === 0);
    const parsedNbt = readNbt(zlib.gunzipSync(fs.readFileSync(servers.serversDatPath(isoDir))));
    ok('servers.dat 顶层结构为标准 servers 列表',
      parsedNbt.data && Array.isArray(parsedNbt.data.servers) && parsedNbt.data.servers[0].ip === 'play.example.com:25570'
        && parsedNbt.data.servers[0].acceptTextures === 0);
    const add2 = await servers.addServer(isoDir, { ip: 'mc.hypixel.net', name: 'Hypixel' });
    ok('追加服务器保留已有条目', add2.servers.length === 2 && add2.servers[1].name === 'Hypixel');
    const upd = await servers.updateServer(isoDir, 0, { name: '主服务器', ip: '127.0.0.1:25565' });
    ok('更新服务器名称与地址', upd.ok && upd.servers[0].name === '主服务器' && upd.servers[0].ip === '127.0.0.1:25565');
    let badUpdate = '';
    try { await servers.updateServer(isoDir, 0, { ip: 'http://bad host' }); } catch (e) { badUpdate = e.message; }
    ok('更新时拒绝非法服务器地址', /格式不正确/.test(badUpdate));
    let badIndex = '';
    try { await servers.removeServer(isoDir, 99); } catch (e) { badIndex = e.message; }
    ok('删除不存在的索引给出明确错误', /不存在/.test(badIndex));
    const rem = await servers.removeServer(isoDir, 0);
    ok('删除服务器后列表与文件同步', rem.ok && rem.servers.length === 1 && rem.servers[0].name === 'Hypixel'
      && (await servers.listServers(isoDir)).length === 1);

    // 2.5 servers.dat 异常条目（空地址）被列出时忽略，但保留原始索引，后续修改不能误伤其他服务器
    const dirtyDir = path.join(root, 'dirty-servers');
    await fsp.mkdir(dirtyDir, { recursive: true });
    fs.writeFileSync(
      servers.serversDatPath(dirtyDir),
      writeServersNbt([
        { name: '第一台', ip: 'one.example.com', acceptTextures: false },
        { name: '损坏条目', ip: '', acceptTextures: false },
        { name: '第三台', ip: 'three.example.com', acceptTextures: false },
      ])
    );
    const dirtyList = await servers.listServers(dirtyDir);
    ok('异常服务器条目被过滤但其余条目保留 servers.dat 原始索引',
      dirtyList.length === 2 && dirtyList[0].index === 0 && dirtyList[0].name === '第一台'
        && dirtyList[1].index === 2 && dirtyList[1].name === '第三台');
    const dirtyRem = await servers.removeServer(dirtyDir, dirtyList[1].index);
    const dirtyRaw = readNbt(zlib.gunzipSync(fs.readFileSync(servers.serversDatPath(dirtyDir)))).data.servers;
    ok('按原始索引删除会移除第三台并保留第一台与中间异常条目的位置',
      dirtyRem.ok && dirtyRem.servers.length === 1 && dirtyRem.servers[0].name === '第一台'
        && dirtyRaw.length === 2 && dirtyRaw[0].name === '第一台' && dirtyRaw[1].name === '损坏条目');

    // 2.6 servers.dat 路径边界与异常文件类型
    // 2.6.1 指向游戏目录之外的 servers.dat 软链接必须被拒绝，外部数据不能被读取或改写
    const linkDir = path.join(root, 'link-servers');
    await fsp.mkdir(linkDir, { recursive: true });
    const outsideDat = path.join(root, 'outside-servers.dat');
    const outsideNbt = writeServersNbt([{ name: '外部服务器', ip: 'outside.example.com', acceptTextures: true }]);
    fs.writeFileSync(outsideDat, outsideNbt);
    fs.symlinkSync(outsideDat, servers.serversDatPath(linkDir), 'file');
    let outsideListErr = '';
    try { await servers.listServers(linkDir); } catch (e) { outsideListErr = e.message; }
    let outsideAddErr = '';
    try { await servers.addServer(linkDir, { ip: 'inside.example.com', name: '新增' }); } catch (e) { outsideAddErr = e.message; }
    ok('servers.dat 软链接指向游戏目录之外时拒绝读取与写入，外部文件保持不变',
      /指向游戏目录之外/.test(outsideListErr) && /指向游戏目录之外/.test(outsideAddErr)
        && fs.readFileSync(outsideDat).equals(outsideNbt)
        && fs.lstatSync(servers.serversDatPath(linkDir)).isSymbolicLink());

    // 2.6.2 指向目录内部共享文件的 servers.dat 软链接仍可正常读写，且保留软链接
    const sharedDir = path.join(root, 'shared-servers');
    await fsp.mkdir(path.join(sharedDir, 'shared'), { recursive: true });
    const sharedDat = path.join(sharedDir, 'shared', 'servers-real.dat');
    fs.writeFileSync(sharedDat, writeServersNbt([{ name: '共享服', ip: 'shared.example.com', acceptTextures: false }]));
    fs.symlinkSync(sharedDat, servers.serversDatPath(sharedDir), 'file');
    const sharedAdd = await servers.addServer(sharedDir, { ip: 'second.example.com', name: '第二台' });
    const sharedList = await servers.listServers(sharedDir);
    ok('游戏目录内部的 servers.dat 软链接保留链接并更新真实共享文件',
      sharedAdd.ok && sharedList.length === 2 && sharedList[1].name === '第二台'
        && fs.lstatSync(servers.serversDatPath(sharedDir)).isSymbolicLink()
        && readNbt(zlib.gunzipSync(fs.readFileSync(sharedDat))).data.servers.length === 2);

    // 2.6.3 预先存在的 servers.dat.tmp 软链接不能被当作临时文件写入（旧实现会覆盖其指向的外部文件）
    const tmpLinkDir = path.join(root, 'tmp-link-servers');
    await fsp.mkdir(tmpLinkDir, { recursive: true });
    const sentinel = path.join(root, 'tmp-sentinel.bin');
    const sentinelData = Buffer.from('DO-NOT-TOUCH');
    fs.writeFileSync(sentinel, sentinelData);
    fs.symlinkSync(sentinel, path.join(tmpLinkDir, 'servers.dat.tmp'), 'file');
    const tmpAdd = await servers.addServer(tmpLinkDir, { ip: 'fresh.example.com', name: '新服务器' });
    const leftovers = fs.readdirSync(tmpLinkDir).filter((n) => n.endsWith('.tmp') && n !== 'servers.dat.tmp');
    ok('保存 servers.dat 使用全新临时文件，不覆盖 servers.dat.tmp 软链接指向的外部文件且无临时文件残留',
      tmpAdd.ok && tmpAdd.servers.length === 1 && fs.readFileSync(sentinel).equals(sentinelData)
        && fs.lstatSync(path.join(tmpLinkDir, 'servers.dat.tmp')).isSymbolicLink()
        && leftovers.length === 0);

    // 2.6.4 servers.dat 是文件夹 / 悬空软链接时给出明确错误，而不是伪装成空列表
    const dirDatDir = path.join(root, 'dir-servers');
    await fsp.mkdir(path.join(dirDatDir, 'servers.dat'), { recursive: true });
    let dirDatErr = '';
    try { await servers.listServers(dirDatDir); } catch (e) { dirDatErr = e.message; }
    ok('servers.dat 是文件夹时明确报错而非显示空列表', /是文件夹而不是文件/.test(dirDatErr)
      && fs.statSync(path.join(dirDatDir, 'servers.dat')).isDirectory());
    const deadDir = path.join(root, 'dead-servers');
    await fsp.mkdir(deadDir, { recursive: true });
    fs.symlinkSync(path.join(root, 'not-exist-servers.dat'), servers.serversDatPath(deadDir), 'file');
    let deadErr = '';
    try { await servers.listServers(deadDir); } catch (e) { deadErr = e.message; }
    ok('servers.dat 是悬空软链接时明确报错并保留链接', /失效的软链接/.test(deadErr)
      && fs.lstatSync(servers.serversDatPath(deadDir)).isSymbolicLink());

    // 2.6.5 游戏目录本身不是文件夹时给出明确错误
    const notDir = path.join(root, 'not-a-dir');
    fs.writeFileSync(notDir, 'plain file');
    let notDirErr = '';
    try { await servers.listServers(notDir); } catch (e) { notDirErr = e.message; }
    ok('游戏目录不是文件夹时明确报错', /游戏目录不是文件夹/.test(notDirErr));

    // 2.7 NBT 字符串使用 Java modified UTF-8：emoji / 扩展区汉字与标准 UTF-8 互操作
    const emojiName = '😀起飞服';
    const emojiMod = Buffer.from('eda0bdedb880e8b5b7e9a39ee69c8d', 'hex');
    const emojiRaw = zlib.gunzipSync(writeServersNbt([
      { name: emojiName, ip: 'emoji.example.com', acceptTextures: false },
      { name: '𠀀世界', ip: 'ext-b.example.com', acceptTextures: true },
    ]));
    ok('servers.dat 中 emoji 与扩展区汉字按 Java modified UTF-8 写入而非标准 4 字节 UTF-8',
      emojiRaw.includes(emojiMod)
        && emojiRaw.includes(Buffer.from('eda180edb080', 'hex'))
        && !emojiRaw.includes(Buffer.from('😀', 'utf8'))
        && !emojiRaw.includes(Buffer.from('𠀀', 'utf8')));
    const emojiParsed = readNbt(emojiRaw).data.servers;
    ok('emoji 与扩展区汉字服务器名写入后可无损读回，其他字段保持正确',
      emojiParsed.length === 2 && emojiParsed[0].name === emojiName && emojiParsed[1].name === '𠀀世界'
        && emojiParsed[1].acceptTextures === 1);
    const makeRawServersNbt = (valueBytes) => Buffer.concat([
      Buffer.from([0x0a, 0x00, 0x00, 0x08, 0x00, 0x07]), Buffer.from('servers'),
      Buffer.from([(valueBytes.length >> 8) & 0xff, valueBytes.length & 0xff]), valueBytes,
      Buffer.from([0x00]),
    ]);
    ok('能正确读取 Minecraft/Java 写入的 modified UTF-8 emoji 名称，不出现替换字符乱码',
      readNbt(makeRawServersNbt(emojiMod)).data.servers === emojiName);
    ok('兼容读取旧版启动器写入的标准 UTF-8 emoji 名称',
      readNbt(makeRawServersNbt(Buffer.from(emojiName, 'utf8'))).data.servers === emojiName);

    // 3. 地址解析与 MOTD 清洗
    const a1 = servers.parseAddress('play.example.com');
    const a2 = servers.parseAddress('play.example.com:25570');
    const a3 = servers.parseAddress('[2001:db8::1]:25566');
    ok('地址解析支持默认端口、自定义端口与 IPv6 方括号',
      a1.host === 'play.example.com' && a1.port === 25565 && !a1.explicitPort
        && a2.port === 25570 && a2.explicitPort
        && a3.host === '2001:db8::1' && a3.port === 25566 && a3.explicitPort);
    const longHost = 'a'.repeat(254);
    ok('地址解析返回是否显式写了端口', a1.explicitPort === false && a2.explicitPort === true && a3.explicitPort === true);
    for (const bad of ['', 'host:abc', 'host:70000', '[2001:db8::1', 'a b', 'bad[host:25565', 'bad]host:25565', longHost]) {
      let threw = false;
      try { servers.parseAddress(bad); } catch { threw = true; }
      assert(threw, `应拒绝地址 ${bad}`);
      passed++;
      console.log(`PASS 非法地址被拒绝：${JSON.stringify(bad.length > 30 ? `a×${bad.length}` : bad)}`);
    }
    ok('服务器列表地址校验与直连启动参数完全一致（含方括号注入与 253 字符主机名上限）',
      (() => {
        for (const sample of ['play.example.com', 'host:25570', '[2001:db8::1]:25566', '::1', 'bad[host:25565', 'bad]host:25565', longHost, 'a'.repeat(253)]) {
          let listOk = true;
          let directOk = true;
          try { servers.parseAddress(sample); } catch { listOk = false; }
          try { require('../core/server-address').parseServerAddress(sample); } catch { directOk = false; }
          if (listOk !== directOk) return false;
        }
        return true;
      })());
    ok('MOTD 清洗支持字符串/文本对象/extra 组合并去除颜色代码',
      servers.flattenMOTD('§aHello') === 'Hello'
        && servers.flattenMOTD({ text: '§bA', extra: [{ text: ' ' }, { text: 'B' }] }) === 'A B'
        && servers.flattenMOTD({ translate: 'multiplayer.status', with: ['x'] }) === 'multiplayer.statusx');

    // 4. 本地模拟 Minecraft Server List Ping（不访问外网）
    mockServer = net.createServer((sock) => {
      let sent = false;
      sock.on('data', () => {
        if (sent) return;
        sent = true;
        sock.write(statusFrame({
          version: { name: 'Paper 1.21.4', protocol: 769 },
          players: { online: 7, max: 20 },
          description: { text: '§aA Minecraft Server\n', extra: [{ text: '欢迎游玩' }] },
        }));
      });
      sock.on('error', () => {});
    });
    await new Promise((res, rej) => { mockServer.once('error', rej); mockServer.listen(0, '127.0.0.1', res); });
    const port = mockServer.address().port;
    const ping = await servers.pingServer(`127.0.0.1:${port}`, { timeout: 2500 });
    ok('Server List Ping 返回延迟、版本、人数与清洗后的 MOTD',
      ping.ok === true && ping.version === 'Paper 1.21.4' && ping.protocol === 769
        && ping.online === 7 && ping.max === 20 && ping.latency >= 1
        && ping.motd.includes('A Minecraft Server') && ping.motd.includes('欢迎游玩') && !ping.motd.includes('§'));
    await new Promise((res) => mockServer.close(res));
    mockServer = null;
    const pingRefused = await servers.pingServer(`127.0.0.1:${port}`, { timeout: 1200 });
    ok('连接被拒绝时返回 ok=false 与可读原因', pingRefused.ok === false && /连接被拒绝/.test(pingRefused.error));
    const pingInvalid = await servers.pingServer('host:99999');
    ok('测速非法地址返回 ok=false 而不抛异常', pingInvalid.ok === false && /端口号|格式不正确/.test(pingInvalid.error));

    // 4.1 SRV 查询无响应必须按预算回退原地址，不能无限卡住测速
    try {
      dns.promises.resolveSrv = () => new Promise(() => {});
      const started = Date.now();
      const hung = await servers.pingServer('localhost', { timeout: 700 });
      const elapsed = Date.now() - started;
      ok('SRV 查询无响应时测速在超时预算内回退原地址并正常返回',
        hung.ok === false && elapsed < 1200 && /连接|超时/.test(hung.error));
    } finally {
      dns.promises.resolveSrv = origResolveSrv;
    }

    // 4.2 SRV 目标无响应时，整体测速共享 timeout 预算，不被单个目标吃满
    silentServer = net.createServer((sock) => {
      sock.on('data', () => {});
      sock.on('error', () => {});
    });
    await new Promise((res, rej) => { silentServer.once('error', rej); silentServer.listen(0, '127.0.0.1', res); });
    const silentPort = silentServer.address().port;
    try {
      dns.promises.resolveSrv = async () => [{ name: '127.0.0.1', port: silentPort, priority: 0, weight: 0 }];
      const started = Date.now();
      const slow = await servers.pingServer('localhost', { timeout: 1500 });
      const elapsed = Date.now() - started;
      ok('SRV 目标与回退目标共享总超时预算，无响应目标不会拖满 1.5 秒',
        slow.ok === false && elapsed >= 500 && elapsed < 1250 && /超时|拒绝|连接/.test(slow.error));
    } finally {
      dns.promises.resolveSrv = origResolveSrv;
    }

    console.log(`\n服务器列表回归：${passed}/${passed} 通过`);
  } finally {
    dns.promises.resolveSrv = origResolveSrv;
    if (silentServer) await new Promise((res) => silentServer.close(res));
    if (mockServer) await new Promise((res) => mockServer.close(res));
    await fsp.rm(root, { recursive: true, force: true }).catch(() => {});
  }
})().catch((e) => {
  console.error(e && e.stack ? e.stack : e);
  process.exit(1);
});
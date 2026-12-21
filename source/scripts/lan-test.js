'use strict';
/**
 * 局域网发现回归：广播解析、监听端口选择，以及自定义端口能真正收到房间广播。
 * 运行：node scripts/lan-test.js
 */
const dgram = require('dgram');
const assert = require('assert');
const { startLanScan, parseAnnounce, lanPorts, normalizePort, normalizeHost } = require('../core/lanscan');

let passed = 0;
function ok(name, cond) {
  assert(cond, name);
  passed++;
  console.log('PASS', name);
}

function freeUdpPort() {
  return new Promise((resolve, reject) => {
    const s = dgram.createSocket('udp4');
    s.on('error', reject);
    s.bind(0, '127.0.0.1', () => {
      const port = s.address().port;
      s.close(() => resolve(port));
    });
  });
}

(async () => {
  // 1. 端口选择：默认 4445 保留 4445/4446 兼容；自定义端口只监听指定端口
  ok('默认未配置端口时监听 4445 与 4446', JSON.stringify(lanPorts(undefined)) === JSON.stringify([4445, 4446]));
  ok('默认端口 4445 同时兼容 4446', JSON.stringify(lanPorts(4445)) === JSON.stringify([4445, 4446]));
  ok('自定义端口只监听该端口', JSON.stringify(lanPorts(25580)) === JSON.stringify([25580]));
  ok('字符串端口会被规范化为数字', JSON.stringify(lanPorts('25581')) === JSON.stringify([25581]));
  ok('非法端口回退默认端口列表', JSON.stringify(lanPorts(0)) === JSON.stringify([4445, 4446])
    && JSON.stringify(lanPorts(70000)) === JSON.stringify([4445, 4446])
    && JSON.stringify(lanPorts('abc')) === JSON.stringify([4445, 4446]));
  ok('normalizePort 只接受 1–65535 的整数', normalizePort(1) === 1 && normalizePort(65535) === 65535
    && normalizePort(1.5) === 0 && normalizePort(-1) === 0 && normalizePort('x') === 0);

  // 2. 广播解析与颜色代码清洗
  const parsed = parseAnnounce('[MOTD]§a生存§r世界[/MOTD][AD]25566[/AD]');
  ok('解析局域网广播并清洗 MOTD 颜色代码', !!parsed && parsed.motd === '生存世界' && parsed.port === 25566);
  ok('非房间广播被忽略', parseAnnounce('hello') === null && parseAnnounce('[MOTD]只有标题[/MOTD]') === null);
  ok('非法房间端口被忽略（非数字/0/负数/小数/超范围）',
    parseAnnounce('[MOTD]坏广播[/MOTD][AD]not-a-port[/AD]') === null
      && parseAnnounce('[MOTD]坏广播[/MOTD][AD]0[/AD]') === null
      && parseAnnounce('[MOTD]坏广播[/MOTD][AD]-1[/AD]') === null
      && parseAnnounce('[MOTD]坏广播[/MOTD][AD]25565.5[/AD]') === null
      && parseAnnounce('[MOTD]坏广播[/MOTD][AD]70000[/AD]') === null);
  ok('广播来源主机规范化：去掉 IPv4 映射前缀并回退回环地址',
    normalizeHost({ address: '192.168.1.20' }) === '192.168.1.20'
      && normalizeHost({ address: '::ffff:192.168.1.20' }) === '192.168.1.20'
      && normalizeHost({ address: ' 10.0.0.8 ' }) === '10.0.0.8'
      && normalizeHost(null) === '127.0.0.1' && normalizeHost({}) === '127.0.0.1');

  // 3. 自定义端口实际监听：本机 UDP 单播发送广播，回调应收到对应端口与 MOTD
  const port = await freeUdpPort();
  assert(port !== 4445 && port !== 4446, '随机端口不应撞上默认端口');
  const sender = dgram.createSocket('udp4');
  let scanner = null;
  try {
    const gotList = await new Promise((resolve, reject) => {
      let timer = null;
      let repeat = null;
      const finish = (err, value) => {
        if (timer) clearTimeout(timer);
        if (repeat) clearInterval(repeat);
        if (err) reject(err);
        else resolve(value);
      };
      const received = [];
      scanner = startLanScan((info) => {
        received.push(info);
        if (received.length >= 2) finish(null, received);
      }, { port });
      ok('自定义端口启动后 ports 字段与配置一致', JSON.stringify(scanner.ports) === JSON.stringify([port]));
      const payload = Buffer.from('[MOTD]§b自定义端口[/MOTD][AD]30001[/AD]', 'utf8');
      const send = () => sender.send(payload, port, '127.0.0.1', () => {});
      repeat = setInterval(send, 60);
      send();
      timer = setTimeout(() => finish(new Error(`自定义端口 ${port} 未在 2 秒内收到广播`)), 2000);
    });
    const got = gotList[0];
    ok('自定义端口能收到房间广播并携带真实来源主机',
      got.motd === '自定义端口' && got.port === 30001 && got.host === '127.0.0.1'
        && got.key === '127.0.0.1:30001');
    ok('同一房间重复广播保持稳定键值（不会按监听端口或原始报文重复建卡片）',
      gotList.length === 2 && gotList[1].key === got.key && gotList[1].host === '127.0.0.1'
        && gotList[1].port === 30001);
  } finally {
    try { scanner && scanner.close(); } catch {}
    try { sender.close(); } catch {}
  }

  console.log(`\n局域网发现回归：${passed}/${passed} 通过`);
  process.exit(0);
})().catch((e) => {
  console.error('FAIL', e && e.stack ? e.stack : e);
  process.exit(1);
});
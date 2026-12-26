'use strict';
/**
 * 局域网发现回归：广播解析、监听端口选择，以及自定义端口能真正收到房间广播。
 * 运行：node scripts/lan-test.js
 */
const dgram = require('dgram');
const assert = require('assert');
const { EventEmitter } = require('events');
const { startLanScan, parseAnnounce, lanPorts, normalizePort, normalizeHost } = require('../core/lanscan');

let passed = 0;
function ok(name, cond) {
  assert(cond, name);
  passed++;
  console.log('PASS', name);
}

function udpError(code, message) {
  return Object.assign(new Error(message || code), { code });
}

/** 可控 UDP socket 桩：模拟 bind 成功/失败、组播加入失败、延迟 bind 和运行中错误 */
function fakeSocket(opts = {}) {
  const socket = new EventEmitter();
  socket.closed = false;
  socket.memberships = 0;
  socket.bind = (port, cb) => {
    socket.boundPort = port;
    if (opts.bindSyncError) throw opts.bindSyncError;
    if (opts.deferBind) {
      opts.deferBind.push(cb);
      return;
    }
    setImmediate(() => {
      if (opts.bindError) socket.emit('error', opts.bindError);
      else cb();
    });
  };
  socket.addMembership = () => {
    socket.memberships++;
    if (opts.multicastError) throw opts.multicastError;
  };
  socket.close = () => {
    socket.closed = true;
  };
  return socket;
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

  // 3. 启动/运行期错误处理：绑定失败、组播失败、运行中中断和提前停止都不能被静默吞掉
  const deniedErr = await startLanScan(() => {}, {
    port: 31001,
    createSocket: () => fakeSocket({ bindError: udpError('EACCES', 'bind EACCES') }),
  }).ready.then(
    () => null,
    (e) => e
  );
  ok('端口绑定权限不足时 ready 明确失败并提示可操作原因',
    !!deniedErr && /无法监听 UDP 31001/.test(deniedErr.message) && /需要管理员权限/.test(deniedErr.message)
      && /改用 1024–65535/.test(deniedErr.message) && deniedErr.status.boundPorts.length === 0);

  const partialUpdates = [];
  const partialSockets = [];
  const partial = startLanScan(() => {}, {
    port: 4445,
    onStatus: (s) => partialUpdates.push(s),
    createSocket: (port) => {
      const s = fakeSocket(port === 4445
        ? { bindError: udpError('EADDRINUSE', 'bind EADDRINUSE') }
        : { multicastError: udpError('ENODEV', 'no multicast route') });
      partialSockets.push(s);
      return s;
    },
  });
  const partialReady = await partial.ready;
  ok('默认双端口部分失败时保留可用端口并报告占用错误',
    partialReady.active === true && partialReady.boundPorts.join(',') === '4446'
      && partialReady.errors.some((x) => /UDP 4445/.test(x) && /已被其他程序占用/.test(x)));
  ok('绑定成功但组播加入失败时返回告警，不再静默吞掉错误',
    partialReady.warnings.length === 1 && /UDP 4446/.test(partialReady.warnings[0])
      && /无法加入组播 224\.0\.2\.60/.test(partialReady.warnings[0]) && /ENODEV/.test(partialReady.warnings[0]));
  const failedBoundSocket = partialSockets.find((s) => s.boundPort === 4446);
  failedBoundSocket.emit('error', udpError('ENETDOWN', 'network down'));
  ok('运行中 socket 出错会通过 onStatus 推送监听中断状态',
    partialUpdates.length === 1 && partialUpdates[0].active === false
      && partialUpdates[0].boundPorts.length === 0 && /UDP 4446/.test(partialUpdates[0].error));
  ok('运行中 socket 出错后会主动关闭已绑定 socket，避免端口泄漏',
    failedBoundSocket.closed === true);
  partial.close();

  // 一个端口已绑定、另一个端口仍在 bind 时出错：ready 尚未完成，也要关闭出错 socket
  const raceBinds = [];
  const raceSockets = [];
  const raceScanner = startLanScan(() => {}, {
    port: 4445,
    createSocket: (port) => {
      const s = fakeSocket(port === 4446 ? { deferBind: raceBinds } : {});
      raceSockets.push(s);
      return s;
    },
  });
  const raceReady = raceScanner.ready.then((s) => ({ ok: true, s }), (e) => ({ ok: false, e }));
  await new Promise((r) => setImmediate(r));
  const raceBound = raceSockets.find((s) => s.boundPort === 4445);
  const racePending = raceSockets.find((s) => s.boundPort === 4446);
  raceBound.emit('error', udpError('ENETDOWN', 'network down'));
  ok('另一端口尚未就绪时出错也会立即关闭出错 socket',
    raceBound.closed === true);
  raceBinds.forEach((cb) => cb());
  const raceOutcome = await raceReady;
  ok('另一端口就绪后仍按可用端口返回状态',
    raceOutcome.ok === true && raceOutcome.s.boundPorts.join(',') === '4446'
      && racePending.closed === false);
  raceScanner.close();
  ok('关闭监听后释放剩余已绑定 socket', racePending.closed === true);

  const pendingBinds = [];
  const pendingSocket = fakeSocket({ deferBind: pendingBinds });
  const pendingScanner = startLanScan(() => {}, { port: 31002, createSocket: () => pendingSocket });
  const pendingReady = pendingScanner.ready.then(() => null, (e) => e);
  pendingScanner.close();
  const closedErr = await pendingReady;
  ok('bind 回调到达前停止监听会取消启动且不产生未处理异常',
    !!closedErr && closedErr.code === 'LAN_CLOSED' && pendingSocket.closed === false);
  pendingBinds.forEach((cb) => cb());
  await new Promise((r) => setImmediate(r));
  ok('提前停止后迟到的 bind 回调会释放 socket，避免监听泄漏', pendingSocket.closed === true);

  // 4. 自定义端口实际监听：本机 UDP 单播发送广播，回调应收到对应端口与 MOTD
  const port = await freeUdpPort();
  assert(port !== 4445 && port !== 4446, '随机端口不应撞上默认端口');
  const sender = dgram.createSocket('udp4');
  let scanner = null;
  try {
    let finish = () => {};
    const received = [];
    scanner = startLanScan((info) => {
      received.push(info);
      if (received.length >= 2) finish(null, received);
    }, { port });
    ok('自定义端口启动后 ports 字段与配置一致', JSON.stringify(scanner.ports) === JSON.stringify([port]));
    const realReady = await scanner.ready;
    ok('真实 UDP 监听就绪后报告已绑定端口', realReady.active === true && realReady.boundPorts.includes(port));
    const gotList = await new Promise((resolve, reject) => {
      let timer = null;
      let repeat = null;
      finish = (err, value) => {
        if (timer) clearTimeout(timer);
        if (repeat) clearInterval(repeat);
        if (err) reject(err);
        else resolve(value);
      };
      if (received.length >= 2) return finish(null, received);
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
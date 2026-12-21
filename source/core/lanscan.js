'use strict';
/**
 * 局域网联机扫描：监听 Minecraft 局域网广播（UDP 4445，组播 224.0.2.60）
 * 游戏内「对局域网开放」后会把 "[MOTD]世界名[/MOTD][AD]端口[/AD]" 广播出来
 */
const dgram = require('dgram');

function parseAnnounce(text) {
  const raw = String(text == null ? '' : text);
  const motd = /\[MOTD\](.*?)\[\/MOTD\]/s.exec(raw);
  const port = /\[AD\](.*?)\[\/AD\]/s.exec(raw);
  if (!motd || !port) return null;
  const portNum = Number(String(port[1]).trim());
  // 端口必须是 1–65535 的整数：异常/损坏的 [AD] 广播直接忽略，避免界面出现 host:NaN
  if (!Number.isInteger(portNum) || portNum < 1 || portNum > 65535) return null;
  return { motd: motd[1].replace(/§[0-9a-fk-or]/g, '').trim(), port: portNum, raw };
}

/** 规范化广播来源主机：去掉 IPv4 映射前缀，缺失时回退本机回环地址 */
function normalizeHost(rinfo) {
  const raw = rinfo && typeof rinfo.address === 'string' ? rinfo.address.trim() : '';
  if (!raw) return '127.0.0.1';
  return raw.replace(/^::ffff:/i, '');
}

function normalizePort(value) {
  const n = Number(value);
  return Number.isInteger(n) && n >= 1 && n <= 65535 ? n : 0;
}

/** 端口列表：默认端口 4445 保留 4445/4446 双端口兼容；设置自定义端口后只监听该端口 */
function lanPorts(port) {
  const n = normalizePort(port);
  if (!n || n === 4445) return [4445, 4446];
  return [n];
}

function startLanScan(onServer, opts = {}) {
  const sockets = [];
  const portArg = opts && typeof opts === 'object' ? opts.port : opts;
  const ports = lanPorts(portArg);

  const listen = (port) => {
    const socket = dgram.createSocket({ type: 'udp4', reuseAddr: true });
    socket.on('error', () => {});
    socket.on('message', (msg, rinfo) => {
      const info = parseAnnounce(msg.toString('utf8'));
      if (!info) return;
      // 用真实广播来源地址而不是固定 127.0.0.1：其他电脑开放的局域网房间也能直接复制地址连接。
      // key 只由「主机 + 房间端口」组成：同一房间同时发到 4445/4446 或周期性重播时不会重复列出，
      // 不同主机恰好使用相同端口/世界名时也不会被误当成同一个房间吞掉。
      const host = normalizeHost(rinfo);
      onServer({ ...info, host, key: `${host}:${info.port}` });
    });
    socket.bind(port, () => {
      try {
        socket.addMembership('224.0.2.60');
      } catch {}
    });
    sockets.push(socket);
  };

  ports.forEach(listen);

  return {
    ports: ports.slice(),
    close: () => sockets.forEach((s) => { try { s.close(); } catch {} }),
  };
}

module.exports = { startLanScan, parseAnnounce, lanPorts, normalizePort, normalizeHost };

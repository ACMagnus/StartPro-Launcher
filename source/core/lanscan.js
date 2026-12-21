'use strict';
/**
 * 局域网联机扫描：监听 Minecraft 局域网广播（UDP 4445，组播 224.0.2.60）
 * 游戏内「对局域网开放」后会把 "[MOTD]世界名[/MOTD][AD]端口[/AD]" 广播出来
 */
const dgram = require('dgram');

function parseAnnounce(text) {
  const motd = /\[MOTD\](.*?)\[\/MOTD\]/s.exec(text);
  const port = /\[AD\](.*?)\[\/AD\]/s.exec(text);
  if (!motd || !port) return null;
  return { motd: motd[1].replace(/§[0-9a-fk-or]/g, '').trim(), port: Number(port[1]), raw: text };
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
    socket.on('message', (msg) => {
      const info = parseAnnounce(msg.toString('utf8'));
      if (info) onServer({ ...info, key: `${port}:${msg.toString('utf8')}` });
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

module.exports = { startLanScan, parseAnnounce, lanPorts, normalizePort };

'use strict';
/**
 * 局域网联机扫描：监听 Minecraft 局域网广播（UDP 4445，组播 224.0.2.60）
 * 游戏内「对局域网开放」后会把 "[MOTD]世界名[/MOTD][AD]端口[/AD]" 广播出来
 */
const dgram = require('dgram');
const MULTICAST_ADDR = '224.0.2.60';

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

/** 将 UDP 绑定错误转成可直接展示的中文提示，避免界面只显示“监听中”却收不到房间 */
function formatListenError(port, err) {
  const code = err && err.code ? String(err.code) : '';
  if (code === 'EACCES') return `无法监听 UDP ${port}：端口 ${port} 需要管理员权限或已被系统保留，请改用 1024–65535 的端口`;
  if (code === 'EADDRINUSE') return `无法监听 UDP ${port}：端口 ${port} 已被其他程序占用`;
  if (code === 'EADDRNOTAVAIL') return `无法监听 UDP ${port}：本机网络地址不可用，请检查网络适配器`;
  const detail = err && err.message ? err.message : code || '未知错误';
  return `无法监听 UDP ${port}：${detail}`;
}

function formatMulticastWarning(port, err) {
  const code = err && err.code ? String(err.code) : (err && err.message) || '未知错误';
  return `UDP ${port} 已绑定，但无法加入组播 ${MULTICAST_ADDR}（${code}），可能无法自动发现局域网房间；请检查防火墙或网络适配器，或手动填写地址`;
}

/**
 * 启动监听并返回可等待的就绪状态。
 * - ready 在所有端口完成 bind/失败判定后 resolve（至少一个端口成功）或 reject（全部失败/已取消）；
 * - status 会通过 onStatus 在运行中监听意外中断时推送，界面不再误以为仍在监听；
 * - close 可在 bind 完成前调用，回调到达后会释放尚未关闭的 socket，避免监听泄漏。
 */
function startLanScan(onServer, opts = {}) {
  const sockets = [];
  const portArg = opts && typeof opts === 'object' ? opts.port : opts;
  const ports = lanPorts(portArg);
  const createSocket =
    opts && typeof opts === 'object' && typeof opts.createSocket === 'function'
      ? opts.createSocket
      : () => dgram.createSocket({ type: 'udp4', reuseAddr: true });
  const onStatus = opts && typeof opts === 'object' && typeof opts.onStatus === 'function' ? opts.onStatus : null;

  const entries = [];
  let closed = false;
  let started = false;
  let readySettled = false;
  let resolveReady;
  let rejectReady;

  const ready = new Promise((resolve, reject) => {
    resolveReady = resolve;
    rejectReady = reject;
  });

  const snapshot = () => {
    const boundPorts = entries.filter((e) => e.phase === 'bound').map((e) => e.port);
    const errors = [];
    const warnings = [];
    for (const e of entries) {
      if (e.phase === 'failed' && e.error) errors.push(formatListenError(e.port, e.error));
      if (e.warning) warnings.push(e.warning);
    }
    return {
      ports: ports.slice(),
      boundPorts,
      active: !closed && boundPorts.length > 0,
      closed,
      errors,
      warnings,
      error: errors.join('；'),
    };
  };

  const settleReady = () => {
    if (!started || readySettled) return;
    if (entries.some((e) => !e.settled)) return;
    readySettled = true;
    const status = snapshot();
    if (closed || !status.boundPorts.length) {
      const err = new Error(closed ? '局域网监听已取消' : status.error || `无法监听 UDP ${ports.join(' / ')}`);
      err.code = closed ? 'LAN_CLOSED' : 'LAN_BIND_FAILED';
      err.status = status;
      rejectReady(err);
    } else {
      resolveReady(status);
    }
  };

  const publish = () => {
    if (!readySettled || !onStatus || closed) return;
    try {
      onStatus(snapshot());
    } catch {}
  };

  const listen = (port) => {
    const entry = { port, socket: null, phase: 'binding', settled: false, error: null, warning: '' };
    entries.push(entry);

    let socket;
    try {
      socket = createSocket(port);
    } catch (e) {
      entry.phase = 'failed';
      entry.error = e || new Error('创建 UDP socket 失败');
      entry.settled = true;
      return;
    }
    entry.socket = socket;
    sockets.push(socket);

    socket.on('error', (err) => {
      if (closed || entry.phase === 'closed' || entry.phase === 'failed') return;
      const wasReady = readySettled;
      entry.phase = 'failed';
      entry.error = err || new Error('未知 UDP 错误');
      // 运行中或等待其他端口就绪期间触发的 error 不会自动关闭已绑定的 UDP socket；
      // 必须在这里主动释放，否则端口会一直占用，且 close() 因 phase=failed 也不会再关闭它。
      try { socket.close(); } catch {}
      if (!entry.settled) {
        entry.settled = true;
        settleReady();
      } else if (wasReady) {
        publish();
      }
    });

    socket.on('message', (msg, rinfo) => {
      if (closed) return;
      const info = parseAnnounce(msg.toString('utf8'));
      if (!info) return;
      // 用真实广播来源地址而不是固定 127.0.0.1：其他电脑开放的局域网房间也能直接复制地址连接。
      // key 只由「主机 + 房间端口」组成：同一房间同时发到 4445/4446 或周期性重播时不会重复列出，
      // 不同主机恰好使用相同端口/世界名时也不会被误当成同一个房间吞掉。
      const host = normalizeHost(rinfo);
      onServer({ ...info, host, key: `${host}:${info.port}` });
    });

    try {
      socket.bind(port, () => {
        // bind 回调前用户已经停止监听：此时不再保留 socket，等回到这里再关闭，避免 close 未绑定 socket 抛错而泄漏
        if (closed || entry.phase !== 'binding') {
          try { socket.close(); } catch {}
          return;
        }
        entry.phase = 'bound';
        entry.settled = true;
        try {
          socket.addMembership(MULTICAST_ADDR);
        } catch (e) {
          entry.warning = formatMulticastWarning(port, e);
        }
        settleReady();
      });
    } catch (e) {
      entry.phase = 'failed';
      entry.error = e || new Error('绑定 UDP 端口失败');
      entry.settled = true;
      try { socket.close(); } catch {}
    }
  };

  ports.forEach(listen);
  started = true;
  settleReady();

  return {
    ports: ports.slice(),
    ready,
    get status() {
      return snapshot();
    },
    close: () => {
      if (closed) return;
      closed = true;
      for (const e of entries) {
        if (e.phase === 'binding') {
          e.phase = 'closed';
          e.settled = true;
        } else if (e.phase === 'bound') {
          e.phase = 'closed';
          e.settled = true;
          try { e.socket.close(); } catch {}
        }
      }
      settleReady();
    },
  };
}

module.exports = { startLanScan, parseAnnounce, lanPorts, normalizePort, normalizeHost, formatListenError };
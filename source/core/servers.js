'use strict';
/**
 * 服务器列表：读写原版 servers.dat（NBT），并实现 Minecraft Server List Ping，
 * 用于在启动器里直接看到每个服务器的 MOTD、版本、在线人数与延迟。
 */
const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const net = require('net');
const dns = require('dns');
const zlib = require('zlib');
const { readNbt, writeServersNbt } = require('./nbt');
const { versionGameDir } = require('./version');

function serversDatPath(gameDir) {
  return path.join(gameDir, 'servers.dat');
}

/** 当前选中版本实际使用的游戏目录：版本隔离时落到 versions/<id>，否则为全局游戏目录 */
function serversGameDir(gameDir, versionId, isolated) {
  if (!versionId) return gameDir;
  try {
    const dir = versionGameDir(gameDir, versionId, !!isolated);
    return fs.existsSync(dir) ? dir : gameDir;
  } catch {
    return gameDir;
  }
}

/** 解析 host[:port]，支持 [IPv6]:port 与裸 IPv6；拒绝协议前缀、空白与路径等非法写法 */
function parseAddress(input) {
  let raw = String(input == null ? '' : input).trim();
  if (!raw) throw new Error('服务器地址不能为空');
  let host = raw;
  let port = 25565;
  let explicitPort = false;
  if (raw.startsWith('[')) {
    const m = /^\[([^\]]+)\](?::(\d+))?$/.exec(raw);
    if (!m) throw new Error('IPv6 地址格式不正确');
    host = m[1].trim();
    if (net.isIP(host) !== 6) throw new Error('服务器地址格式不正确：方括号中应为 IPv6 地址');
    if (m[2]) {
      port = Number(m[2]);
      explicitPort = true;
    }
  } else {
    const colons = (raw.match(/:/g) || []).length;
    if (colons === 0) {
      host = raw;
    } else if (colons === 1) {
      const idx = raw.indexOf(':');
      host = raw.slice(0, idx).trim();
      const portText = raw.slice(idx + 1);
      if (!/^\d+$/.test(portText)) throw new Error('服务器地址格式不正确：端口必须为数字');
      port = Number(portText);
      explicitPort = true;
    } else {
      // 多个冒号：仅接受合法裸 IPv6 地址（默认端口；显式端口请写 [::1]:25565）
      if (net.isIP(raw) !== 6) throw new Error('服务器地址格式不正确，请填写 host、host:port 或 [IPv6]:port');
      host = raw;
    }
  }
  if (!host || /[\s/@\\]/.test(host)) throw new Error('服务器地址格式不正确，请填写 host、host:port 或 [IPv6]:port');
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw new Error('端口号必须在 1–65535 之间');
  return { host, port, explicitPort };
}

function isValidServer(s) {
  return !!s && typeof s === 'object' && typeof s.ip === 'string' && !!s.ip.trim();
}

/** 读取 servers.dat 中的原始数组（保留异常条目的位置，修改/删除按原始索引定位） */
async function readServersRaw(gameDir) {
  const file = serversDatPath(gameDir);
  let raw;
  try {
    raw = await fsp.readFile(file);
  } catch {
    return [];
  }
  let data;
  try {
    try {
      data = readNbt(zlib.gunzipSync(raw)).data;
    } catch {
      data = readNbt(raw).data;
    }
  } catch (e) {
    throw new Error('servers.dat 解析失败：' + (e.message || e));
  }
  return Array.isArray(data && data.servers) ? data.servers : [];
}

async function listServers(gameDir) {
  const list = await readServersRaw(gameDir);
  // index 必须是 servers.dat 中的原始位置，异常条目被过滤后不能导致后续索引前移，
  // 否则界面上的更新/删除操作会改错服务器。
  return list
    .map((s, i) => ({ s, i }))
    .filter(({ s }) => isValidServer(s))
    .map(({ s, i }) => ({
      index: i,
      name: String(s.name || s.ip || '未命名服务器'),
      ip: String(s.ip || ''),
      acceptTextures: !!s.acceptTextures,
    }));
}

async function saveServers(gameDir, servers) {
  const file = serversDatPath(gameDir);
  const tmp = file + '.tmp';
  await fsp.mkdir(path.dirname(file), { recursive: true });
  await fsp.writeFile(tmp, writeServersNbt(servers));
  await fsp.rename(tmp, file);
  return servers;
}

function cleanName(name, ip) {
  const n = String(name == null ? '' : name).trim().slice(0, 64);
  return n || parseAddress(ip).host;
}

async function addServer(gameDir, payload = {}) {
  const parsed = parseAddress(payload.ip);
  const ip = payload.ip.trim();
  const servers = await readServersRaw(gameDir);
  servers.push({ name: cleanName(payload.name, ip), ip, acceptTextures: false });
  await saveServers(gameDir, servers);
  return { ok: true, servers: await listServers(gameDir), host: parsed };
}

async function updateServer(gameDir, index, patch = {}) {
  const servers = await readServersRaw(gameDir);
  const i = Number(index);
  if (!Number.isInteger(i) || i < 0 || i >= servers.length || !isValidServer(servers[i])) {
    throw new Error('服务器不存在或已被删除');
  }
  const nextIp = patch.ip !== undefined ? String(patch.ip).trim() : servers[i].ip;
  parseAddress(nextIp);
  servers[i] = {
    ...servers[i],
    name: patch.name !== undefined ? cleanName(patch.name, nextIp) : servers[i].name,
    ip: nextIp,
  };
  await saveServers(gameDir, servers);
  return { ok: true, servers: await listServers(gameDir) };
}

async function removeServer(gameDir, index) {
  const servers = await readServersRaw(gameDir);
  const i = Number(index);
  if (!Number.isInteger(i) || i < 0 || i >= servers.length || !isValidServer(servers[i])) {
    throw new Error('服务器不存在或已被删除');
  }
  servers.splice(i, 1);
  await saveServers(gameDir, servers);
  return { ok: true, servers: await listServers(gameDir) };
}

/* ------------------------- Minecraft Server List Ping ------------------------- */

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

function readVarInt(buf, offset = 0) {
  let value = 0;
  let shift = 0;
  let o = offset;
  for (let i = 0; i < 5; i++) {
    if (o >= buf.length) return null;
    const b = buf[o++];
    value |= (b & 0x7f) << shift;
    if (!(b & 0x80)) return { value: value >>> 0, next: o };
    shift += 7;
  }
  throw new Error('VarInt 过长');
}

function mcString(s) {
  const data = Buffer.from(String(s), 'utf8');
  return Buffer.concat([varInt(data.length), data]);
}

function packet(payload) {
  return Buffer.concat([varInt(payload.length), payload]);
}

function handshakePacket(host, port) {
  const body = Buffer.concat([
    varInt(0x00),
    varInt(763), // 1.20.1 协议号；Status 查询不校验具体版本
    mcString(host),
    Buffer.from([(port >> 8) & 0xff, port & 0xff]),
    varInt(1), // next state = status
  ]);
  return packet(body);
}

function statusRequestPacket() {
  return packet(varInt(0x00));
}

function stripColors(s) {
  return String(s || '').replace(/§[0-9a-fk-or]/gi, '');
}

function flattenMOTD(desc) {
  if (!desc) return '';
  if (typeof desc === 'string') return stripColors(desc).trim();
  const parts = [];
  const walk = (d) => {
    if (!d) return;
    if (typeof d === 'string') {
      parts.push(d);
      return;
    }
    if (Array.isArray(d)) {
      d.forEach(walk);
      return;
    }
    if (typeof d === 'object') {
      if (d.text) parts.push(String(d.text));
      if (d.translate) parts.push(String(d.translate));
      if (Array.isArray(d.extra)) d.extra.forEach(walk);
      if (Array.isArray(d.with)) d.with.forEach(walk);
    }
  };
  walk(desc);
  const text = stripColors(parts.join('')).trim();
  return text || stripColors(JSON.stringify(desc)).slice(0, 160);
}

function parseStatusBuffer(buf) {
  const lenInfo = readVarInt(buf, 0);
  if (!lenInfo) return null;
  const total = lenInfo.next + lenInfo.value;
  if (buf.length < total) return null;
  const pkt = buf.subarray(lenInfo.next, total);
  const idInfo = readVarInt(pkt, 0);
  if (!idInfo || idInfo.value !== 0) throw new Error('服务器返回了无法识别的数据包');
  const strLen = readVarInt(pkt, idInfo.next);
  if (!strLen) throw new Error('服务器状态响应不完整');
  const start = strLen.next;
  const jsonText = pkt.toString('utf8', start, start + strLen.value);
  return JSON.parse(jsonText);
}

async function resolveTargets(host, port, explicitPort) {
  const targets = [];
  const isIp = net.isIP(host) > 0;
  if (!explicitPort && !isIp) {
    try {
      const srv = await dns.promises.resolveSrv(`_minecraft._tcp.${host}`);
      srv
        .sort((a, b) => a.priority - b.priority || b.weight - a.weight)
        .slice(0, 3)
        .forEach((r) => targets.push({ host: r.name, port: r.port }));
    } catch {}
  }
  if (!targets.some((t) => t.host === host && t.port === port)) targets.push({ host, port });
  return targets;
}

function pingOne(host, port, timeout) {
  return new Promise((resolve, reject) => {
    const started = Date.now();
    let settled = false;
    let firstByteAt = 0;
    let buf = Buffer.alloc(0);
    const socket = net.createConnection({ host, port });
    socket.setNoDelay(true);
    const done = (err, val) => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      try {
        socket.destroy();
      } catch {}
      if (err) reject(err);
      else resolve(val);
    };
    const timer = setTimeout(() => done(new Error('连接超时')), timeout);
    socket.on('connect', () => {
      try {
        socket.write(Buffer.concat([handshakePacket(host, port), statusRequestPacket()]));
      } catch (e) {
        done(e);
      }
    });
    socket.on('data', (chunk) => {
      if (!firstByteAt) firstByteAt = Date.now();
      buf = Buffer.concat([buf, chunk]);
      if (buf.length > 1024 * 1024) return done(new Error('服务器响应过大'));
      try {
        const status = parseStatusBuffer(buf);
        if (!status) return;
        const players = status.players || {};
        done(null, {
          latency: Math.max(1, firstByteAt - started),
          version: (status.version && status.version.name) || '',
          protocol: status.version && status.version.protocol,
          motd: flattenMOTD(status.description),
          online: Number(players.online) || 0,
          max: Number(players.max) || 0,
        });
      } catch (e) {
        done(new Error(e.message === 'Unexpected end of JSON input' ? '服务器状态数据不完整' : e.message));
      }
    });
    socket.on('error', (e) => {
      const code = e && e.code;
      const msg =
        code === 'ECONNREFUSED'
          ? '连接被拒绝（服务器未开启或端口错误）'
          : code === 'ENOTFOUND' || code === 'EAI_AGAIN'
            ? '找不到服务器地址'
            : code === 'ETIMEDOUT'
              ? '连接超时'
              : code === 'ECONNRESET'
                ? '连接被服务器重置'
                : String((e && e.message) || '连接失败');
      done(new Error(msg));
    });
    socket.on('close', () => {
      if (!settled) done(new Error('服务器关闭了连接'));
    });
  });
}

async function pingServer(address, { timeout = 4500 } = {}) {
  let parsed;
  try {
    parsed = parseAddress(address);
  } catch (e) {
    return { ok: false, error: e.message };
  }
  const targets = await resolveTargets(parsed.host, parsed.port, parsed.explicitPort);
  let lastErr = null;
  for (const t of targets) {
    try {
      const info = await pingOne(t.host, t.port, timeout);
      return { ok: true, host: parsed.host, port: parsed.port, target: `${t.host}:${t.port}`, ...info };
    } catch (e) {
      lastErr = e;
    }
  }
  return { ok: false, host: parsed.host, port: parsed.port, error: (lastErr && lastErr.message) || '无法连接' };
}

module.exports = {
  listServers,
  saveServers,
  addServer,
  updateServer,
  removeServer,
  pingServer,
  parseAddress,
  flattenMOTD,
  serversDatPath,
  serversGameDir,
};

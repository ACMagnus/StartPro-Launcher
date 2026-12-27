'use strict';
/**
 * Minecraft 直连服务器地址解析（供启动参数与配置校验共用）：
 * 支持 host、host:port、[IPv6]:port 与未加方括号的 IPv6 字面量。
 */
const net = require('net');
const MAX_HOST_LENGTH = 253;

function parseServerAddress(raw, opts = {}) {
  const label = opts && typeof opts.label === 'string' ? opts.label : '直连';
  const text = String(raw || '').trim();
  if (!text) return null;
  let host = '';
  let port = 25565;
  let explicitPort = false;
  const bad = () => new Error(`${label}服务器地址格式不正确，请填写如 play.example.com、play.example.com:25565 或 [::1]:25565`);
  if (text.startsWith('[')) {
    const m = /^\[([^\]]+)\](?::(\d+))?$/.exec(text);
    if (!m) throw bad();
    host = m[1].trim();
    if (net.isIP(host) !== 6) throw bad();
    if (m[2] !== undefined) { port = Number(m[2]); explicitPort = true; }
  } else {
    const colons = (text.match(/:/g) || []).length;
    if (colons === 0) {
      host = text;
    } else if (colons === 1) {
      const i = text.lastIndexOf(':');
      host = text.slice(0, i).trim();
      const ps = text.slice(i + 1);
      if (!/^\d+$/.test(ps)) throw bad();
      port = Number(ps);
      explicitPort = true;
    } else {
      // 未加方括号的 IPv6 字面量：默认端口；显式端口请写成 [::1]:25565
      if (net.isIP(text) !== 6) throw bad();
      host = text;
    }
  }
  if (!host || host.length > MAX_HOST_LENGTH || /[\s/@\\\[\]]/.test(host)) throw bad();
  if (!Number.isInteger(port) || port < 1 || port > 65535) throw bad();
  const ipv6 = host.includes(':');
  return { host, port, explicitPort, address: ipv6 ? `[${host}]:${port}` : `${host}:${port}` };
}

module.exports = { parseServerAddress };

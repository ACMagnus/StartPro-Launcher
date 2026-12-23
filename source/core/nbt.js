'use strict';
/**
 * 最小可用的 NBT 读取器 + servers.dat 写入器。
 * 用于读取存档 level.dat 的世界名/游戏模式，以及读写服务器列表 servers.dat。
 * 不引入第三方 NBT 依赖，保持启动器体积不变。
 */

/**
 * NBT 字符串使用 Java DataInput/DataOutput 的 modified UTF-8：
 * - U+0000 编码为 C0 80（而不是 0x00）；
 * - BOM 之外的基本平面（含中文、emoji 拆成的代理项）每个 UTF-16 码元按 1~3 字节存储，
 *   因此 emoji 等增补字符占 6 字节（ed a0 bd ed b8 80），不是标准 UTF-8 的 4 字节。
 * 写入时必须按该格式，否则 Minecraft 的 DataInput.readUTF 会抛 UTFDataFormatException，
 * 导致含 emoji 名称的 servers.dat 无法加载；读取时同时兼容旧版启动器写入的标准 UTF-8，避免旧文件乱码。
 */
function decodeNbtString(buf) {
  const bytes = buf || Buffer.alloc(0);
  let out = '';
  let i = 0;
  const cont = (b) => (b & 0xc0) === 0x80;
  while (i < bytes.length) {
    const b0 = bytes[i];
    if (b0 < 0x80) {
      out += String.fromCharCode(b0);
      i += 1;
    } else if ((b0 & 0xe0) === 0xc0 && i + 1 < bytes.length && cont(bytes[i + 1])) {
      const code = ((b0 & 0x1f) << 6) | (bytes[i + 1] & 0x3f);
      out += String.fromCharCode(code);
      i += 2;
    } else if ((b0 & 0xf0) === 0xe0 && i + 2 < bytes.length && cont(bytes[i + 1]) && cont(bytes[i + 2])) {
      const code = ((b0 & 0x0f) << 12) | ((bytes[i + 1] & 0x3f) << 6) | (bytes[i + 2] & 0x3f);
      out += String.fromCharCode(code);
      i += 3;
    } else if ((b0 & 0xf8) === 0xf0 && i + 3 < bytes.length && cont(bytes[i + 1]) && cont(bytes[i + 2]) && cont(bytes[i + 3])) {
      // 兼容旧版启动器用标准 UTF-8 写入的 4 字节增补字符
      const cp = ((b0 & 0x07) << 18) | ((bytes[i + 1] & 0x3f) << 12) | ((bytes[i + 2] & 0x3f) << 6) | (bytes[i + 3] & 0x3f);
      out += cp >= 0x10000 && cp <= 0x10ffff ? String.fromCodePoint(cp) : '\ufffd';
      i += 4;
    } else {
      out += '\ufffd';
      i += 1;
    }
  }
  return out;
}

/** 把 JS 字符串编码为 Java modified UTF-8（逐 UTF-16 码元，增补字符自动拆成两个 3 字节序列） */
function encodeNbtString(value) {
  const str = String(value == null ? '' : value);
  const out = [];
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i);
    if (c >= 0x0001 && c <= 0x007f) {
      out.push(c);
    } else if (c <= 0x07ff) {
      out.push(0xc0 | (c >> 6), 0x80 | (c & 0x3f));
    } else {
      out.push(0xe0 | (c >> 12), 0x80 | ((c >> 6) & 0x3f), 0x80 | (c & 0x3f));
    }
  }
  return Buffer.from(out);
}

class Reader {
  constructor(buf) {
    this.b = buf;
    this.o = 0;
  }
  need(n) {
    if (this.o + n > this.b.length) throw new Error('NBT 数据不完整');
  }
  u8() {
    this.need(1);
    return this.b.readUInt8(this.o++);
  }
  i8() {
    this.need(1);
    return this.b.readInt8(this.o++);
  }
  u16() {
    this.need(2);
    const v = this.b.readUInt16BE(this.o);
    this.o += 2;
    return v;
  }
  i16() {
    this.need(2);
    const v = this.b.readInt16BE(this.o);
    this.o += 2;
    return v;
  }
  i32() {
    this.need(4);
    const v = this.b.readInt32BE(this.o);
    this.o += 4;
    return v;
  }
  i64() {
    this.need(8);
    const v = this.b.readBigInt64BE(this.o);
    this.o += 8;
    // 时间戳 / 数值都在 Number 安全范围内，避免把 BigInt 带进 IPC
    return Number(v);
  }
  f32() {
    this.need(4);
    const v = this.b.readFloatBE(this.o);
    this.o += 4;
    return v;
  }
  f64() {
    this.need(8);
    const v = this.b.readDoubleBE(this.o);
    this.o += 8;
    return v;
  }
  str() {
    const len = this.u16();
    this.need(len);
    const v = decodeNbtString(this.b.subarray(this.o, this.o + len));
    this.o += len;
    return v;
  }
  skip(n) {
    this.need(n);
    this.o += n;
  }
}

function readPayload(r, type) {
  switch (type) {
    case 1:
      return r.i8();
    case 2:
      return r.i16();
    case 3:
      return r.i32();
    case 4:
      return r.i64();
    case 5:
      return r.f32();
    case 6:
      return r.f64();
    case 7: {
      const len = r.i32();
      r.need(len);
      const v = Buffer.from(r.b.subarray(r.o, r.o + len));
      r.o += len;
      return v;
    }
    case 8:
      return r.str();
    case 9: {
      const et = r.u8();
      const len = r.i32();
      if (len < 0 || len > 2000000) throw new Error('NBT 列表长度异常');
      const arr = [];
      for (let i = 0; i < len; i++) arr.push(readPayload(r, et));
      return arr;
    }
    case 10: {
      const obj = {};
      for (let guard = 0; guard < 100000; guard++) {
        const t = r.u8();
        if (t === 0) return obj;
        const name = r.str();
        obj[name] = readPayload(r, t);
      }
      throw new Error('NBT Compound 嵌套过深');
    }
    case 11: {
      const len = r.i32();
      const arr = [];
      for (let i = 0; i < len; i++) arr.push(r.i32());
      return arr;
    }
    case 12: {
      const len = r.i32();
      const arr = [];
      for (let i = 0; i < len; i++) arr.push(r.i64());
      return arr;
    }
    default:
      throw new Error('未知 NBT 标签类型：' + type);
  }
}

/** 解析未压缩的 NBT 数据，返回 { name, data } */
function readNbt(buffer) {
  const r = new Reader(buffer);
  const type = r.u8();
  if (type !== 10) throw new Error('NBT 根标签不是 Compound');
  const name = r.str();
  const data = readPayload(r, 10);
  return { name, data };
}

class Writer {
  constructor() {
    this.parts = [];
  }
  u8(n) {
    const b = Buffer.allocUnsafe(1);
    b.writeUInt8(n & 0xff, 0);
    this.parts.push(b);
  }
  i32(n) {
    const b = Buffer.allocUnsafe(4);
    b.writeInt32BE(n | 0, 0);
    this.parts.push(b);
  }
  str(s) {
    const data = encodeNbtString(s);
    if (data.length > 0xffff) throw new Error('NBT 字符串过长');
    const len = Buffer.allocUnsafe(2);
    len.writeUInt16BE(data.length, 0);
    this.parts.push(len, data);
  }
  concat() {
    return Buffer.concat(this.parts);
  }
}

/**
 * 生成原版格式（gzip 压缩）的 servers.dat
 * servers: [{ name, ip, acceptTextures? }]
 */
function writeServersNbt(servers) {
  const zlib = require('zlib');
  const w = new Writer();
  w.u8(10); // root TAG_Compound
  w.str('');
  w.u8(9); // TAG_List
  w.str('servers');
  w.u8(10); // element TAG_Compound
  w.i32(servers.length);
  for (const s of servers) {
    w.u8(8);
    w.str('name');
    w.str(s.name || '');
    w.u8(8);
    w.str('ip');
    w.str(s.ip || '');
    w.u8(1);
    w.str('acceptTextures');
    w.u8(s.acceptTextures ? 1 : 0);
    w.u8(0); // end of this server TAG_Compound
  }
  w.u8(0); // end root compound
  return zlib.gzipSync(w.concat());
}

module.exports = { readNbt, writeServersNbt };
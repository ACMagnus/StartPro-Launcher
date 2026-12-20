'use strict';
/**
 * 最小可用的 NBT 读取器 + servers.dat 写入器。
 * 用于读取存档 level.dat 的世界名/游戏模式，以及读写服务器列表 servers.dat。
 * 不引入第三方 NBT 依赖，保持启动器体积不变。
 */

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
    const v = this.b.toString('utf8', this.o, this.o + len);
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
    const data = Buffer.from(String(s == null ? '' : s), 'utf8');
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
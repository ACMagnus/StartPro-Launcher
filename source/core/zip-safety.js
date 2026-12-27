'use strict';
/**
 * 压缩包解压前安全校验：拒绝 ../ 路径穿越、绝对路径、盘符路径、NUL 与符号链接条目。
 * 校验组件缺失时失败关闭，避免外部压缩包/下载包写出目标目录。
 */
const path = require('path');

function validateZipEntries(zipFile, targetDir) {
  let AdmZip = null;
  try {
    AdmZip = require('adm-zip');
  } catch {
    // 不能在校验组件缺失时静默跳过：那会让路径穿越/绝对路径条目直接进入解压流程。
    throw new Error('缺少压缩包安全校验组件，无法安全解压，请重新安装或修复应用');
  }
  let entries;
  try {
    entries = new AdmZip(zipFile).getEntries();
  } catch (e) {
    throw new Error(`压缩包无法读取或已损坏：${(e && e.message) || e}`);
  }
  if (entries.length > 200000) throw new Error('压缩包文件数量异常，已拒绝解压');
  const root = path.resolve(targetDir);
  const prefix = root + path.sep;
  for (const e of entries) {
    const raw = String(e.entryName || '').replace(/\\/g, '/');
    if (!raw) continue;
    if (raw.includes('\0') || raw.startsWith('/') || /^[a-zA-Z]:/.test(raw)) {
      throw new Error(`压缩包包含非法路径：${raw}`);
    }
    if (raw.split('/').some((p) => p === '..')) throw new Error(`压缩包包含非法路径：${raw}`);
    const dest = path.resolve(root, raw);
    if (dest !== root && !dest.startsWith(prefix)) throw new Error(`压缩包包含非法路径：${raw}`);
    const attr = Number((e.header && e.header.attr) || 0);
    const mode = (attr >>> 16) & 0o170000;
    if (mode === 0o120000) throw new Error(`压缩包包含符号链接：${raw}`);
  }
}

module.exports = { validateZipEntries };

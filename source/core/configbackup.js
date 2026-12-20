'use strict';
/**
 * 启动器配置备份 / 恢复：
 * 只导出界面与游戏偏好，不包含账号令牌、API Key、Client ID 等敏感信息，也不包含机器相关路径。
 */
const { DEFAULTS } = require('./config');

const SECRET_KEYS = new Set([
  'accounts',
  'account',
  'aiApiKey',
  'curseForgeApiKey',
  'msClientId',
  'gameDir',
  'gameFolders',
  'javaPath',
  'backgroundImage',
  'backgroundMusic',
  'skinFile',
  'versionList',
]);

const BACKUP_KEYS = Object.keys(DEFAULTS).filter((k) => !SECRET_KEYS.has(k));
const OBJECT_KEYS = new Set(['versionSettings']);
const ARRAY_KEYS = new Set(['starredVersions']);

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

const DANGEROUS_KEYS = new Set(['__proto__', 'constructor', 'prototype']);

/** 递归克隆并剔除原型污染键，仅保留 JSON 可表示的基础值 */
function safeValue(v, depth = 0) {
  if (depth > 12) return undefined;
  if (v === null || typeof v === 'string' || typeof v === 'boolean') return v;
  if (typeof v === 'number') return Number.isFinite(v) ? v : undefined;
  if (Array.isArray(v)) {
    return v.map((x) => safeValue(x, depth + 1)).filter((x) => x !== undefined);
  }
  if (isPlainObject(v)) {
    const out = {};
    for (const k of Object.keys(v)) {
      if (DANGEROUS_KEYS.has(k)) continue;
      const sv = safeValue(v[k], depth + 1);
      if (sv !== undefined) out[k] = sv;
    }
    return out;
  }
  return undefined;
}

function buildBackup(configData) {
  const data = {};
  for (const key of BACKUP_KEYS) {
    const v = configData ? configData[key] : undefined;
    if (v === undefined || typeof v === 'function') continue;
    if (v === null || ['string', 'number', 'boolean'].includes(typeof v) || Array.isArray(v) || isPlainObject(v)) {
      data[key] = JSON.parse(JSON.stringify(v));
    }
  }
  return {
    app: 'StartPro Launcher',
    kind: 'config-backup',
    version: 1,
    exportedAt: new Date().toISOString(),
    data,
  };
}

function sanitizeImported(raw) {
  const src = isPlainObject(raw) && isPlainObject(raw.data) ? raw.data : raw;
  if (!isPlainObject(src)) throw new Error('不是有效的配置文件');
  const out = {};
  let skipped = 0;
  for (const key of BACKUP_KEYS) {
    if (!(key in src)) continue;
    const v = src[key];
    const def = DEFAULTS[key];
    if (OBJECT_KEYS.has(key)) {
      const clean = isPlainObject(v) ? safeValue(v) : undefined;
      if (isPlainObject(clean)) out[key] = clean;
      else skipped++;
    } else if (ARRAY_KEYS.has(key)) {
      if (Array.isArray(v)) out[key] = v.filter((x) => typeof x === 'string');
      else skipped++;
    } else if (typeof def === 'number') {
      if (typeof v === 'number' && Number.isFinite(v)) out[key] = v;
      else skipped++;
    } else if (typeof def === 'boolean') {
      if (typeof v === 'boolean') out[key] = v;
      else skipped++;
    } else if (typeof def === 'string') {
      if (typeof v === 'string') out[key] = v;
      else skipped++;
    }
  }
  return { patch: out, applied: Object.keys(out).length, skipped };
}

module.exports = { BACKUP_KEYS, SECRET_KEYS, buildBackup, sanitizeImported };

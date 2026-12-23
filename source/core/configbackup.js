'use strict';
/**
 * 启动器配置备份 / 恢复：
 * 只导出界面与游戏偏好，不包含账号令牌、API Key、Client ID 等敏感信息，也不包含机器相关路径。
 */
const { DEFAULTS, sanitizeConfigValue: safeValue } = require('./config');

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
  'backgroundCleared',
  'backgroundMusic',
  'skinFile',
  'launcherIcon',
  'versionList',
]);

const BACKUP_KEYS = Object.keys(DEFAULTS).filter((k) => !SECRET_KEYS.has(k));
const OBJECT_KEYS = new Set(['versionSettings']);
const ARRAY_KEYS = new Set(['starredVersions']);
// 与设置页控件/启动逻辑实际支持的取值保持一致：备份可能来自旧版本或被手工修改，非法字符串不能原样落盘
const ENUM_SETTINGS = {
  mirror: ['official', 'bmclapi'],
  windowMode: ['default', 'custom'],
  skinModel: ['random', 'steve', 'alex', 'msa', 'custom'],
  titleBar: ['none', 'default', 'text', 'image'],
  launcherVisibility: ['keep', 'minimize', 'close'],
  processPriority: ['low', 'normal', 'high'],
  aiProvider: ['custom', 'deepseek', 'openai', 'ollama'],
};
const THEME_COLOR_RE = /^#[0-9a-f]{6}$/i;

function isPlainObject(v) {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}

function isValidStringSetting(key, value) {
  if (typeof value !== 'string') return false;
  if (ENUM_SETTINGS[key] && !ENUM_SETTINGS[key].includes(value)) return false;
  if (key === 'themeColor' && !THEME_COLOR_RE.test(value)) return false;
  return true;
}

/** 版本级设置里可能带有指定 Java 路径，同样属于本机路径，备份/导入时剔除 */
function sanitizeVersionSettings(v) {
  const clean = safeValue(v);
  if (!isPlainObject(clean)) return undefined;
  const out = {};
  for (const id of Object.keys(clean)) {
    const item = clean[id];
    if (!isPlainObject(item)) continue;
    const copy = { ...item };
    delete copy.javaPath;
    if (Object.keys(copy).length) out[id] = copy;
  }
  return out;
}

function buildBackup(configData) {
  const data = {};
  for (const key of BACKUP_KEYS) {
    const v = configData ? configData[key] : undefined;
    if (v === undefined || typeof v === 'function') continue;
    if (v === null || ['string', 'number', 'boolean'].includes(typeof v) || Array.isArray(v) || isPlainObject(v)) {
      const clean = key === 'versionSettings' ? sanitizeVersionSettings(v) : safeValue(v);
      if (clean !== undefined) data[key] = clean;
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
      const clean = isPlainObject(v) ? sanitizeVersionSettings(v) : undefined;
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
      if (isValidStringSetting(key, v)) out[key] = v;
      else skipped++;
    }
  }
  return { patch: out, applied: Object.keys(out).length, skipped };
}

module.exports = { BACKUP_KEYS, SECRET_KEYS, buildBackup, sanitizeImported };

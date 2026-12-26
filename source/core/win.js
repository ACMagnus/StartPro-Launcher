'use strict';
/**
 * Windows 系统工具路径解析。
 * 从资源管理器/双击启动时 PATH 通常包含 System32，但在精简 PATH、计划任务或
 * 被其他程序拉起的环境中可能找不到 powershell.exe / robocopy.exe。
 * 这里优先按 %SystemRoot% 拼出绝对路径，找不到时再退回命令名交给 PATH 解析。
 */
const fs = require('fs');

function systemRoot(env = process.env) {
  const v = String((env && (env.SystemRoot || env.WINDIR)) || '').trim();
  return (v || 'C:\\Windows').replace(/[\\/]+$/, '');
}

function systemExeCandidates(name, env = process.env) {
  const root = systemRoot(env);
  if (name === 'powershell') {
    return [
      `${root}\\System32\\WindowsPowerShell\\v1.0\\powershell.exe`,
      `${root}\\Sysnative\\WindowsPowerShell\\v1.0\\powershell.exe`,
    ];
  }
  if (name === 'robocopy') {
    return [
      `${root}\\System32\\robocopy.exe`,
      `${root}\\Sysnative\\robocopy.exe`,
    ];
  }
  return [];
}

function resolveSystemExe(name, opts = {}) {
  const env = opts.env || process.env;
  const existsSync = opts.existsSync || fs.existsSync;
  for (const candidate of systemExeCandidates(name, env)) {
    try {
      if (existsSync(candidate)) return candidate;
    } catch {}
  }
  return name || '';
}

module.exports = { systemRoot, systemExeCandidates, resolveSystemExe };
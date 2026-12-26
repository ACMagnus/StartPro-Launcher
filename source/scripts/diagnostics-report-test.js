'use strict';
/**
 * 诊断与反馈报告回归：检查结果规整、合并报告结构、日志筛选/脱敏、用户目录替换与空日志处理。
 * 运行：node scripts/diagnostics-report-test.js
 */
const assert = require('assert');
const {
  normalizeDiagnosticsResult,
  redactHomePaths,
  redactLocalPaths,
  redactGenericPaths,
  buildDiagnosticsReport,
} = require('../core/diagnostics-report');

let pass = 0;
const ok = (name, cond) => {
  assert(cond, name);
  pass++;
  console.log('PASS', name);
};

const RAW = {
  score: 5,
  counts: { pass: 999, warn: 0, fail: 0, info: 0 },
  version: '1.21.4\n伪造行',
  generatedAt: '2026-12-21T10:00:00.000Z',
  checks: [
    { group: 'runtime', id: 'runtime', title: '运行环境', status: 'pass', detail: 'StartPro 1.5.113 · linux x64' },
    {
      group: 'files', id: 'gameDir', title: '游戏目录', status: 'warn',
      detail: '目录 /home/tester/.minecraft 无法写入\nBearer SECRET_BEARER_1526 apiKey=SECRET_KEY_1526',
      fix: { label: '去设置', act: 'settings', tab: 'game' },
    },
    { group: 'log', id: 'errors', title: '最近日志', status: 'fail', detail: 'ERROR password=SECRET_PASS_1526' },
    { group: 'unknown', id: 'odd', title: '未知状态', status: 'mystery', detail: '降级为提示' },
  ],
};
const LOGS = [
  '2026-12-21T08:00:00.000Z [INFO] [app] 启动器已启动 | {"dir":"/home/tester/.minecraft","version":"1.5.113"}',
  '2026-12-21T08:00:01.000Z [INFO] [auth] login accessToken=SECRET_ACCESS_1526 Bearer SECRET_LOG_BEARER_1526',
  '2026-12-21T08:00:02.000Z [INFO] [launch] ERROR: 启动失败 api_key=SECRET_LOG_KEY_1526 password=SECRET_LOG_PASS_1526',
  '2026-12-21T08:00:03.000Z [INFO] [net] payload {"apiKey":"SECRET_LOG_JSON_1526","safe":"visible"}',
];

ok(
  '检查结果规整：忽略不可信评分与计数，按检查项重算分数与统计并保留未知状态为提示',
  (() => {
    const r = normalizeDiagnosticsResult(RAW);
    return r && r.ok === false && r.score === 72 && r.counts.pass === 1 && r.counts.warn === 1 && r.counts.fail === 1 && r.counts.info === 1
      && r.checks.length === 4 && r.checks[3].status === 'info' && r.checks[0].group === 'runtime'
      && r.version === '1.21.4 伪造行' && r.generatedAt === '2026-12-21T10:00:00.000Z'
      && r.checks[1].fix && r.checks[1].fix.label === '去设置' && r.checks[1].fix.act === undefined;
  })()
);
ok(
  '空结构、非对象与无有效检查项的结果一律判为无效',
  normalizeDiagnosticsResult(null) === null && normalizeDiagnosticsResult([]) === null && normalizeDiagnosticsResult({}) === null
    && normalizeDiagnosticsResult({ checks: [] }) === null && normalizeDiagnosticsResult({ checks: 'x' }) === null
    && normalizeDiagnosticsResult({ checks: [null, 1, {}] }) === null
);
ok(
  '缺少有效检查结果时拒绝生成报告',
  (() => {
    let threw = false;
    try { buildDiagnosticsReport({ logs: LOGS }); } catch (e) { threw = /全面检查结果/.test(e.message); }
    return threw;
  })()
);

const report = buildDiagnosticsReport({
  appVersion: '1.5.113',
  platform: 'linux x64 · Electron 33.0.0',
  generatedAt: '2026-12-21T10:05:00.000Z',
  logLevel: 'debug',
  level: 'all',
  query: '',
  file: 'all',
  homeDir: '/home/tester',
  logs: LOGS,
  result: RAW,
});
const lines = report.split('\n');
ok(
  '合并报告头部包含版本、平台、时间、版本、重算评分、结论、日志范围与附带行数',
  report.startsWith('StartPro Launcher 诊断与日志报告\n')
    && report.includes('启动器版本: 1.5.113') && report.includes('运行平台: linux x64 · Electron 33.0.0')
    && report.includes('诊断时间: ') && report.includes('游戏版本: 1.21.4 伪造行')
    && report.includes('综合评分: 72 / 100（通过 1 · 警告 1 · 失败 1 · 提示 1）')
    && report.includes('检查结论: 发现 1 个必须处理的问题')
    && report.includes('日志范围: 全部日志（含轮转历史）') && report.includes('附带日志行数: 4')
    && report.includes('---- 全面检查结果 ----') && report.includes('---- 启动器日志（已脱敏） ----')
);
ok(
  '全面检查明细按分组输出状态、标题、单行详情与建议操作，且不携带未知修复动作',
  report.includes('[运行环境]\n[通过] 运行环境\n  详情: StartPro 1.5.113 · linux x64')
    && report.includes('[文件与磁盘]\n[警告] 游戏目录\n  详情: 目录 <用户目录>/.minecraft 无法写入 Bearer *** apiKey=***\n  建议操作: 去设置')
    && report.includes('[运行日志]\n[失败] 最近日志\n  详情: ERROR password=***')
    && report.includes('[unknown]\n[提示] 未知状态\n  详情: 降级为提示')
    && lines.filter((l) => l.startsWith('  详情:')).every((l) => !/[\r\n]/.test(l))
);
ok(
  '诊断详情与日志正文二次脱敏，令牌/Bearer/API Key/密码原文不出现，用户目录替换为占位符',
  !/SECRET_BEARER_1526|SECRET_KEY_1526|SECRET_PASS_1526|SECRET_ACCESS_1526|SECRET_LOG_BEARER_1526|SECRET_LOG_KEY_1526|SECRET_LOG_PASS_1526|SECRET_LOG_JSON_1526|\/home\/tester/.test(report)
    && report.includes('Bearer ***') && report.includes('apiKey=***') && report.includes('password=***')
    && report.includes('accessToken=***') && report.includes('api_key=***')
    && report.includes('"apiKey":"***"') && report.includes('"safe":"visible"')
    && report.includes('"dir":"<用户目录>/.minecraft"')
);
ok(
  'Windows 本机用户目录的普通路径与 JSON 转义路径都会替换',
  (() => {
    const out = redactHomePaths('C:\\Users\\Alice\\AppData and {"p":"C:\\\\Users\\\\Alice\\\\saves"}', 'C:\\Users\\Alice');
    return !out.includes('Alice') && out.includes('<用户目录>\\AppData') && out.includes('"p":"<用户目录>\\\\saves"');
  })()
);
ok(
  '用户目录之外的盘符/挂载点目录按最长路径优先替换为占位符，兼容正反斜杠与 JSON 转义',
  (() => {
    const out = redactLocalPaths(
      '游戏 D:\\Games\\SecretWorld\\saves / D:/Games/SecretWorld/mods {"g":"D:\\\\Games\\\\SecretWorld\\\\logs"} 配置 C:\\Users\\Alice\\AppData\\Roaming\\SPL 用户 C:\\Users\\Alice\\Desktop',
      [
        { path: 'D:\\Games\\SecretWorld\\', label: '<游戏目录>' },
        { path: 'C:\\Users\\Alice\\AppData\\Roaming\\SPL', label: '<配置目录>' },
        { path: 'C:\\Users\\Alice', label: '<用户目录>' },
      ]
    );
    return !out.includes('SecretWorld') && !out.includes('Alice') && !out.includes('Games')
      && out.includes('游戏 <游戏目录>\\saves / <游戏目录>/mods')
      && out.includes('"g":"<游戏目录>\\\\logs"')
      && out.includes('配置 <配置目录> 用户 <用户目录>\\Desktop');
  })()
);
ok(
  'Windows 盘符与反斜杠路径大小写不一致时仍能脱敏，POSIX 路径保持大小写敏感',
  (() => {
    const out = redactLocalPaths(
      'game c:\\games\\secret\\saves / C:/GAMES/SECRET/mods {"p":"c:\\\\games\\\\secret\\\\logs"} home C:\\USERS\\ALICE\\x posix /HOME/Tester && /home/Tester',
      [
        { path: 'C:\\Games\\Secret', label: '<游戏目录>' },
        { path: 'C:\\Users\\Alice', label: '<用户目录>' },
        { path: '/home/Tester', label: '<POSIX目录>' },
      ]
    );
    return !out.includes('secret') && !out.includes('SECRET') && !out.includes('ALICE')
      && out.includes('game <游戏目录>\\saves / <游戏目录>/mods')
      && out.includes('"p":"<游戏目录>\\\\logs"')
      && out.includes('home <用户目录>\\x')
      && out.includes('posix /HOME/Tester && <POSIX目录>');
  })()
);
ok(
  '合并报告替换自定义游戏目录与配置目录，游戏目录位于用户目录内时优先使用更具体的占位符',
  (() => {
    const out = buildDiagnosticsReport({
      appVersion: '1.5.113', platform: 'linux x64', generatedAt: '2026-12-21T10:05:00.000Z',
      logLevel: 'info', level: 'all', query: '', file: 'all',
      homeDir: '/home/tester',
      localPaths: [
        { path: '/mnt/disk2/SecretWorld', label: '<游戏目录>' },
        { path: '/home/tester/.minecraft-isolated', label: '<游戏目录2>' },
        { path: '/home/tester/.config/SPL', label: '<配置目录>' },
      ],
      logs: ['2026-12-21T08:00:00.000Z [INFO] [app] 启动 | {"gameDir":"/mnt/disk2/SecretWorld","config":"/home/tester/.config/SPL"}'],
      result: {
        generatedAt: '2026-12-21T10:00:00.000Z', version: '1.21.4',
        checks: [{ group: 'files', id: 'gameDir', title: '游戏目录', status: 'warn', detail: '目录 /mnt/disk2/SecretWorld/saves；隔离 /home/tester/.minecraft-isolated；配置 /home/tester/.config/SPL；家 /home/tester/.minecraft' }],
      },
    });
    return !/SecretWorld|\/home\/tester|\/mnt\/disk2/.test(out)
      && out.includes('目录 <游戏目录>/saves')
      && out.includes('隔离 <游戏目录2>')
      && out.includes('配置 <配置目录>')
      && out.includes('家 <用户目录>/.minecraft')
      && out.includes('"gameDir":"<游戏目录>"')
      && out.includes('"config":"<配置目录>"');
  })()
);
const filtered = buildDiagnosticsReport({
  appVersion: '1.5.113', platform: 'win32 x64 · Electron 33.0.0', generatedAt: '2026-12-21T10:05:00.000Z',
  logLevel: 'info', level: 'issues', query: 'launch', file: 'launcher.1.log', homeDir: '', logs: LOGS, result: RAW,
});
ok(
  '日志筛选与文件范围沿用日志查看器规则，仅附带匹配行并标注单文件范围',
  filtered.includes('日志范围: 单文件 launcher.1.log') && filtered.includes('附带日志行数: 1')
    && filtered.includes('筛选条件: 问题（警告与错误） / 搜索「launch」')
    && filtered.includes('ERROR: 启动失败 api_key=*** password=***')
    && !filtered.includes('启动器已启动') && !filtered.includes('accessToken=')
);
const emptyLogs = buildDiagnosticsReport({
  appVersion: '1.5.113', platform: 'linux x64', generatedAt: '2026-12-21T10:05:00.000Z',
  logLevel: 'info', level: 'all', query: '', file: 'all', homeDir: '', logs: [], result: RAW,
});
ok(
  '尚无启动器日志时仍生成完整诊断报告，日志部分标注 0 行',
  emptyLogs.includes('StartPro Launcher 诊断与日志报告') && emptyLogs.includes('附带日志行数: 0')
    && emptyLogs.includes('--- 全面检查结果 ----') && emptyLogs.includes('---- 启动器日志（已脱敏） ----')
    && emptyLogs.includes('导出日志行数: 0') && !emptyLogs.includes('SECRET_')
);

ok(
  '通用路径匿名化替换未知 POSIX/Windows/UNC 绝对路径，同时保留 URL、相对路径、版本号、日期与除法文字',
  (() => {
    const out = redactGenericPaths(
      'POSIX /opt/tools/secret/run.sh 与 /mnt/disk9/项目/data.json；Windows D:\\Tools\\My App\\java.exe，JSON "E:\\\\Cache\\\\x" 正斜杠 C:/Program Files/Java/jdk-21/bin/java.exe，UNC \\\\nas\\share\\secret\\file.txt；URL https://example.com/a/b?q=/x/y 保持；相对 mods/foo.jar、版本 1.21.4、日期 2026/12/21、除法 10 / 20 不变。'
    );
    return !/run\.sh|\/mnt\/disk9|项目|Tools|My App|Cache|jdk-21|nas|share|secret/.test(out)
      && out.includes('https://example.com/a/b?q=/x/y') && out.includes('mods/foo.jar')
      && out.includes('版本 1.21.4') && out.includes('日期 2026/12/21') && out.includes('除法 10 / 20')
      && (out.match(/<本地路径>/g) || []).length >= 6 && out.includes('URL https://example.com/a/b?q=/x/y 保持');
  })()
);
ok(
  '通用路径匿名化完整吞并中文首段 POSIX 路径，不留下路径残片，也不误伤数字斜杠与相对中文路径',
  (() => {
    const out = redactGenericPaths('中文路径 /用户/张三/文档/secret.txt 与 /数据/项目/mod.jar；版本 /12/34/56 保留；相对/中文/路径 不改');
    return !/张三|secret\.txt|项目|mod\.jar|用户\/张三/.test(out)
      && out.includes('中文路径 <本地路径> 与 <本地路径>')
      && out.includes('版本 /12/34/56 保留')
      && out.includes('相对/中文/路径 不改')
      && (out.match(/<本地路径>/g) || []).length === 2;
  })()
);
ok(
  '通用路径匿名化把未加引号的 Program Files / My Documents 等带空格目录整体并入路径',
  (() => {
    const out = redactGenericPaths(
      '盘符 C:\\Program Files 与 D:\\My Documents；完整 C:\\Program Files (x86)\\Common Files\\x.dll；树 /home/me/My Games/save.dat；普通 C:\\Program Files 说明。'
    );
    return !/Program|Files|Documents|x\.dll|My Games|save\.dat|C:\\/.test(out)
      && out.includes('盘符 <本地路径> 与 <本地路径>')
      && out.includes('完整 <本地路径>；')
      && out.includes('树 <本地路径>')
      && out.includes('普通 <本地路径> 说明。')
      && (out.match(/<本地路径>/g) || []).length === 5;
  })()
);
ok(
  '通用路径匿名化完整吞并未加引号的自定义带空格目录与 UNC 共享路径，同时保留后续说明文字',
  (() => {
    const out = redactGenericPaths(
      '自定义 D:\\My Custom Folder\\mod.jar 与 E:\\Users\\John Doe；目录 D:\\One Two Three 说明；英文 C:\\temp failed to write；UNC \\\\nas\\My Share\\save.dat 与 \\\\nas\\Share\\file；后面 F:\\Alpha Beta\\x 保留'
    );
    return !/Custom|Folder|mod\.jar|John|Doe|One|Two|Three|My Share|save\.dat|Alpha|Beta/.test(out)
      && out.includes('自定义 <本地路径> 与 <本地路径>；')
      && out.includes('目录 <本地路径> 说明；')
      && out.includes('英文 <本地路径> failed to write；')
      && out.includes('UNC <本地路径> 与 <本地路径>；')
      && out.includes('后面 <本地路径> 保留')
      && (out.match(/<本地路径>/g) || []).length === 7;
  })()
);
ok(
  '通用路径匿名化不会重复改写已知占位符及其后缀',
  (() => {
    const src = '<游戏目录>/saves 与 <用户目录>/.minecraft 与 <本地路径>/x 与 <Java路径>/bin/java.exe';
    return redactGenericPaths(src) === src;
  })()
);
ok(
  '合并报告把检查详情与日志中未识别的绝对路径统一替换为 <本地路径>，保留已知目录占位符与镜像地址',
  (() => {
    const logs = [
      '2026-12-21T08:00:00.000Z [INFO] [app] 未知日志 /var/tmp/spl-secret/session.log 与 {"cache":"C:\\\\Other\\\\Cache\\\\token.txt"}',
      '2026-12-21T08:00:01.000Z [INFO] [net] 镜像 https://bmclapi2.bangbang93.com/maven/foo.jar 相对 mods/demo.jar',
    ];
    const base = {
      appVersion: '1.5.113', platform: 'linux x64', generatedAt: '2026-12-21T10:05:00.000Z',
      logLevel: 'info', level: 'all', query: '', file: 'all', homeDir: '/home/tester',
      localPaths: [{ path: '/mnt/disk2/GameWorld', label: '<游戏目录>' }], logs,
      result: {
        generatedAt: '2026-12-21T10:00:00.000Z', version: '1.21.4',
        checks: [{
          group: 'files', id: 'tools', title: '工具检查', status: 'warn',
          detail: '游戏 /mnt/disk2/GameWorld/saves；工具 /opt/vendor/tool/run.sh；Windows D:\\Other\\Secret\\tool.exe；镜像 https://bmclapi2.bangbang93.com/maven/foo.jar',
        }],
      },
    };
    const out = buildDiagnosticsReport(base);
    const plain = buildDiagnosticsReport({ ...base, redactUnknownPaths: false });
    return out.includes('游戏 <游戏目录>/saves') && out.includes('工具 <本地路径>') && out.includes('Windows <本地路径>')
      && out.includes('未知日志 <本地路径>') && out.includes('"cache":"<本地路径>"')
      && out.includes('镜像 https://bmclapi2.bangbang93.com/maven/foo.jar') && out.includes('相对 mods/demo.jar')
      && out.includes('统一替换为 <本地路径>')
      && !/\/opt\/vendor|D:\\Other|\/var\/tmp\/spl-secret|Other\\\\Cache|token\.txt|run\.sh/.test(out)
      && plain.includes('/opt/vendor/tool/run.sh') && plain.includes('D:\\Other\\Secret\\tool.exe') && plain.includes('/var/tmp/spl-secret/session.log');
  })()
);

console.log(`\n诊断与反馈报告回归：${pass}/${pass} 通过`);
'use strict';
/**
 * 账号与微软登录离线回归：
 * - Xbox Live / XSTS / Minecraft 认证请求体（Xbox user.auth 缺少 RelyingParty + TokenType 会直接 HTTP 400）
 * - 设备码轮询、refresh token 续期、外置登录与离线账号校验
 * 运行：node scripts/accounts-test.js
 */
const assert = require('assert');
const accounts = require('../core/accounts');
const { offlineUuid } = require('../core/launch');

let passed = 0;
function ok(name, cond) {
  assert(cond, name);
  passed++;
  console.log('PASS', name);
}

function jsonResponse(status, body) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => body,
    text: async () => JSON.stringify(body),
  };
}

const realFetch = global.fetch;
const calls = [];

function installFetch(handler) {
  calls.length = 0;
  global.fetch = async (url, init = {}) => {
    const entry = { url: String(url), init, body: init.body };
    calls.push(entry);
    return handler(entry);
  };
}

function mockMicrosoftFlow({ refreshTokenOut = '', xstsError = null } = {}) {
  return (entry) => {
    const { url } = entry;
    if (url.endsWith('/devicecode')) {
      return jsonResponse(200, { device_code: 'dev-code', user_code: 'ABCD-EFGH', verification_uri: 'https://example.invalid' });
    }
    if (url.includes('login.microsoftonline.com') && url.endsWith('/token')) {
      if (entry.init.body && String(entry.init.body).includes('refresh_token')) {
        return jsonResponse(200, { access_token: 'ms-access-refreshed', refresh_token: 'ms-refresh-new' });
      }
      return jsonResponse(200, { access_token: 'ms-access-token', refresh_token: refreshTokenOut || 'ms-refresh-token' });
    }
    if (url === 'https://user.auth.xboxlive.com/user/authenticate') {
      return jsonResponse(200, { Token: 'xbl-token' });
    }
    if (url === 'https://xsts.auth.xboxlive.com/xsts/authorize') {
      if (xstsError) return jsonResponse(401, { XErr: xstsError });
      return jsonResponse(200, { Token: 'xsts-token', DisplayClaims: { xui: [{ uhs: 'uhs-123', xid: '2535412345678901' }] } });
    }
    if (url === 'https://api.minecraftservices.com/authentication/login_with_xbox') {
      return jsonResponse(200, { access_token: 'mc-access-token', expires_in: 3600 });
    }
    if (url === 'https://api.minecraftservices.com/minecraft/profile') {
      return jsonResponse(200, {
        id: '0123456789abcdef0123456789abcdef',
        name: 'Steve',
        skins: [{ id: 'skin-1' }],
        capes: [{ id: 'cape-1' }],
      });
    }
    throw new Error('未预期的请求：' + url);
  };
}

(async () => {
  try {
    // 1. 微软完整认证链路：逐字段检查 Xbox Live 请求体与后续请求
    installFetch(mockMicrosoftFlow());
    const acc = await accounts.completeMicrosoft('ms-access-token', 'refresh-token-1');
    const byUrl = Object.fromEntries(calls.map((c) => [c.url, c]));
    const xblBody = JSON.parse(byUrl['https://user.auth.xboxlive.com/user/authenticate'].body);
    ok('Xbox Live user.auth 使用规范的 Properties/RelyingParty/TokenType 请求体',
      JSON.stringify(xblBody) === JSON.stringify({
        Properties: {
          AuthMethod: 'RPS',
          SiteName: 'user.auth.xboxlive.com',
          RpsTicket: 'd=ms-access-token',
        },
        RelyingParty: 'http://auth.xboxlive.com',
        TokenType: 'JWT',
      }));
    ok('Xbox Live 请求体不再包含无效的顶层 RpsTicket / RpsTicketType 字段',
      !('RpsTicket' in xblBody) && !('RpsTicketType' in xblBody));
    const xstsBody = JSON.parse(byUrl['https://xsts.auth.xboxlive.com/xsts/authorize'].body);
    ok('XSTS 请求体包含 RETAIL 沙箱、XBL Token 与 Minecraft RelyingParty',
      JSON.stringify(xstsBody.Properties) === JSON.stringify({ SandboxId: 'RETAIL', UserTokens: ['xbl-token'] })
        && xstsBody.RelyingParty === 'rp://api.minecraftservices.com/' && xstsBody.TokenType === 'JWT');
    const loginBody = JSON.parse(byUrl['https://api.minecraftservices.com/authentication/login_with_xbox'].body);
    ok('Minecraft login_with_xbox 携带 XBL3.0 身份令牌', loginBody.identityToken === 'XBL3.0 x=uhs-123;xsts-token');
    const profileCall = calls.find((c) => c.url === 'https://api.minecraftservices.com/minecraft/profile');
    ok('档案请求携带 Minecraft Bearer Token', profileCall.init.headers.Authorization === 'Bearer mc-access-token');
    ok('返回标准 msa 账号（UUID 带连字符、保留 refresh token、皮肤与披风）',
      acc.type === 'msa' && acc.id === '01234567-89ab-cdef-0123-456789abcdef' && acc.name === 'Steve'
        && acc.accessToken === 'mc-access-token' && acc.msRefreshToken === 'refresh-token-1'
        && acc.skins.length === 1 && acc.capes.length === 1
        && acc.expiresAt > Date.now() + 3000 * 1000);
    ok('微软登录保留 XSTS 的 XUID 供启动参数 --xuid 使用', acc.xuid === '2535412345678901');

    // 2. XSTS 常见 Xbox 错误映射
    installFetch(mockMicrosoftFlow({ xstsError: 2148916233 }));
    let errMsg = '';
    try { await accounts.completeMicrosoft('ms-access-token'); } catch (e) { errMsg = e.message; }
    ok('XSTS 2148916233 映射为“没有 Xbox 档案”提示', /没有 Xbox 档案/.test(errMsg));

    // 3. 设备码登录：pending / slow_down / 成功
    let tokenStep = 0;
    const flow = mockMicrosoftFlow({ refreshTokenOut: 'refresh-from-poll' });
    installFetch((entry) => {
      if (String(entry.url).endsWith('/token') && String(entry.body || '').includes('device_code')) {
        tokenStep++;
        if (tokenStep === 1) return jsonResponse(400, { error: 'authorization_pending' });
        if (tokenStep === 2) return jsonResponse(400, { error: 'slow_down' });
      }
      return flow(entry);
    });
    const start = await accounts.startMicrosoft('client-id-123');
    ok('startMicrosoft 返回设备码与用户码', start.device_code === 'dev-code' && start.user_code === 'ABCD-EFGH');
    const startCall = calls.find((c) => String(c.url).endsWith('/devicecode'));
    ok('设备码请求包含 client_id 与 XboxLive.signin offline_access',
      String(startCall.body).includes('client_id=client-id-123') && String(startCall.body).includes('XboxLive.signin+offline_access'));
    const p1 = await accounts.pollMicrosoft('client-id-123', 'dev-code');
    const p2 = await accounts.pollMicrosoft('client-id-123', 'dev-code');
    const p3 = await accounts.pollMicrosoft('client-id-123', 'dev-code');
    ok('设备码轮询正确处理 authorization_pending / slow_down / 完成登录',
      p1.pending === true && !p1.slow && p2.pending === true && p2.slow === true
        && p3.type === 'msa' && p3.msRefreshToken === 'refresh-from-poll');

    // 4. refresh token 续期：校验表单字段并写回新的 refresh token
    installFetch(mockMicrosoftFlow());
    const refreshed = await accounts.refreshMicrosoft('client-id-123', 'old-refresh');
    const refreshCall = calls.find((c) => String(c.url).endsWith('/token'));
    const refreshBody = String(refreshCall.body);
    ok('refreshMicrosoft 使用 refresh_token 授权并携带 scope',
      refreshBody.includes('grant_type=refresh_token') && refreshBody.includes('refresh_token=old-refresh')
        && refreshBody.includes('client_id=client-id-123') && refreshBody.includes('XboxLive.signin+offline_access'));
    ok('续期后保留新的 refresh token 与最新 access token',
      refreshed.type === 'msa' && refreshed.accessToken === 'mc-access-token' && refreshed.msRefreshToken === 'ms-refresh-new');

    // 4.5 启动取消信号贯穿微软续期与 Xbox/Minecraft 认证请求
    let hangCalls = 0;
    installFetch((entry) => {
      hangCalls++;
      return new Promise((resolve, reject) => {
        const sig = entry.init && entry.init.signal;
        const abortErr = () => {
          const e = new Error('aborted');
          e.name = 'AbortError';
          reject(e);
        };
        if (sig && sig.aborted) return abortErr();
        if (sig) sig.addEventListener('abort', abortErr, { once: true });
      });
    });
    const acRefresh = new AbortController();
    const tRefresh = Date.now();
    const pendingRefresh = accounts.refreshMicrosoft('client-id-123', 'old-refresh', { signal: acRefresh.signal }).catch((e) => e);
    await new Promise((r) => setTimeout(r, 50));
    const refreshHasSignal = !!(calls[0] && calls[0].init && calls[0].init.signal && typeof calls[0].init.signal.aborted === 'boolean');
    acRefresh.abort();
    const refreshAbortErr = await pendingRefresh;
    ok('refreshMicrosoft 将取消信号合并进微软请求并可立即中止',
      refreshHasSignal && hangCalls === 1 && !!refreshAbortErr && refreshAbortErr.code === 'TASK_CANCELLED' && Date.now() - tRefresh < 1000);

    let hangStep2 = 0;
    installFetch((entry) => {
      if (entry.url === 'https://user.auth.xboxlive.com/user/authenticate') return jsonResponse(200, { Token: 'xbl-token' });
      hangStep2++;
      return new Promise((resolve, reject) => {
        const sig = entry.init && entry.init.signal;
        const abortErr = () => {
          const e = new Error('aborted');
          e.name = 'AbortError';
          reject(e);
        };
        if (sig && sig.aborted) return abortErr();
        if (sig) sig.addEventListener('abort', abortErr, { once: true });
      });
    });
    const acComplete = new AbortController();
    const pendingComplete = accounts.completeMicrosoft('ms-access-token', 'refresh', { signal: acComplete.signal }).catch((e) => e);
    await new Promise((r) => setTimeout(r, 50));
    acComplete.abort();
    const completeAbortErr = await pendingComplete;
    ok('completeMicrosoft 在 Xbox/XSTS 链路中途取消后立即停止且不继续后续步骤',
      hangStep2 === 1 && calls.length === 2 && calls.every((c) => c.init && c.init.signal)
        && !!completeAbortErr && completeAbortErr.code === 'TASK_CANCELLED');

    const acPre = new AbortController();
    acPre.abort();
    calls.length = 0;
    const preErr = await accounts.refreshMicrosoft('client-id-123', 'old-refresh', { signal: acPre.signal }).catch((e) => e);
    ok('预取消信号在发起任何网络请求前直接返回 TASK_CANCELLED',
      !!preErr && preErr.code === 'TASK_CANCELLED' && calls.length === 0);

    // 5. 缺少 Client ID / 拒绝令牌时给出明确错误
    let noIdErr = '';
    try { await accounts.startMicrosoft(''); } catch (e) { noIdErr = e.message; }
    ok('未填写 Azure Client ID 时阻止发起微软登录', /Client ID/.test(noIdErr));
    let noTokenErr = '';
    installFetch(() => jsonResponse(401, { error: 'invalid_grant', error_description: 'bad refresh' }));
    try { await accounts.refreshMicrosoft('client-id-123', 'bad'); } catch (e) { noTokenErr = e.message; }
    ok('refresh token 失效时返回可读错误', /bad refresh|续期失败/.test(noTokenErr));

    // 6. 外置登录：请求路径与账号映射
    installFetch(() => jsonResponse(200, {
      accessToken: 'ygg-token',
      selectedProfile: { id: 'abcdef0123456789abcdef0123456789', name: 'Alex' },
    }));
    const ext = await accounts.loginAuthlib({ server: 'https://littleskin.cn/api/yggdrasil/', username: 'alex@example.com', password: 'pw' });
    const authCall = calls[0];
    const authBody = JSON.parse(authCall.body);
    ok('外置登录请求正确端点与载荷',
      authCall.url === 'https://littleskin.cn/api/yggdrasil/authserver/authenticate'
        && authCall.init.method === 'POST' && authBody.username === 'alex@example.com'
        && authBody.password === 'pw' && authBody.agent && authBody.agent.name === 'Minecraft');
    ok('外置登录映射为 authlib 账号并去除服务器末尾斜杠',
      ext.type === 'authlib' && ext.id === 'abcdef01-2345-6789-abcd-ef0123456789'
        && ext.name === 'Alex' && ext.accessToken === 'ygg-token'
        && ext.server === 'https://littleskin.cn/api/yggdrasil');

    // 6.1 外置登录支持取消信号：关闭登录弹窗后中止在途认证，预取消不发起请求
    installFetch(({ init }) => new Promise((resolve, reject) => {
      const signal = init && init.signal;
      const abort = () => {
        const err = new Error('aborted');
        err.name = 'AbortError';
        reject(err);
      };
      if (signal && signal.aborted) return abort();
      if (signal) signal.addEventListener('abort', abort, { once: true });
    }));
    const acExt = new AbortController();
    const pendingExt = accounts.loginAuthlib(
      { server: 'https://littleskin.cn/api/yggdrasil', username: 'alex', password: 'pw' },
      { signal: acExt.signal }
    );
    await new Promise((r) => setTimeout(r, 30));
    acExt.abort();
    const extAbortErr = await pendingExt.catch((e) => e);
    ok('外置登录在途请求可被取消信号中止并返回 TASK_CANCELLED',
      !!extAbortErr && extAbortErr.code === 'TASK_CANCELLED'
        && calls.length === 1 && !!(calls[0].init && calls[0].init.signal));

    const acExtPre = new AbortController();
    acExtPre.abort();
    calls.length = 0;
    const extPreErr = await accounts.loginAuthlib(
      { server: 'https://littleskin.cn/api/yggdrasil', username: 'alex', password: 'pw' },
      { signal: acExtPre.signal }
    ).catch((e) => e);
    ok('外置登录预取消信号在发起任何网络请求前直接返回 TASK_CANCELLED',
      !!extPreErr && extPreErr.code === 'TASK_CANCELLED' && calls.length === 0);

    // 7. 离线账号：UUID 与官方一致
    const off = accounts.addOffline('Steve');
    ok('离线账号 UUID 与 OfflinePlayer 规则一致', off.type === 'offline' && off.uuid === undefined && off.id === offlineUuid('Steve'));
    let badName = '';
    try { accounts.addOffline('bad name'); } catch (e) { badName = e.message; }
    ok('离线用户名非法字符被拒绝', /只能包含/.test(badName));

    console.log(`\n账号与微软登录回归：${passed}/${passed} 通过`);
  } finally {
    global.fetch = realFetch;
  }
})().catch((e) => {
  global.fetch = realFetch;
  console.error(e && e.stack ? e.stack : e);
  process.exit(1);
});
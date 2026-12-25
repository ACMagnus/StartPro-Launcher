/* ============================================================
   应用框架：状态、路由、通用组件
   ============================================================ */
(function () {
  const PCL = (window.PCL = {});
  const API = window.API;

  // 局域网房间超过 15 秒没有再次广播就视为已关闭（游戏正常每 1.5 秒广播一次），每 5 秒清理一次
  const LAN_ROOM_TTL = 15000;
  const LAN_PRUNE_INTERVAL = 5000;
  let lanPruneTimer = null;

  PCL.state = {
    page: 'home',
    params: {},
    settings: {},
    accounts: [],
    versions: [],
    manifest: null,
    news: [],
    tasks: {},
    running: false,
    runningVersion: '',
    runStarted: false,
    runProgress: 0,
    runPhase: '',
    runDetail: '',
    runTip: '',
    logs: [],
    lanServers: [],
    pageData: { lanError: '', lanWarning: '' }
  };

  /* ------------------------------ 工具函数 ------------------------------ */
  PCL.$ = (sel, root = document) => root.querySelector(sel);
  PCL.$$ = (sel, root = document) => Array.from(root.querySelectorAll(sel));

  PCL.esc = (s) =>
    String(s == null ? '' : s)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');

  PCL.fmtNum = (n) => {
    if (!n) return '0';
    if (n >= 1e8) return (n / 1e8).toFixed(1) + ' 亿';
    if (n >= 1e4) return (n / 1e4).toFixed(1) + ' 万';
    return String(n);
  };

  PCL.fmtSize = (bytes) => {
    if (!bytes) return '—';
    const u = ['B', 'KB', 'MB', 'GB'];
    let i = 0;
    let v = bytes;
    while (v >= 1024 && i < u.length - 1) {
      v /= 1024;
      i++;
    }
    return `${v.toFixed(v >= 10 || i === 0 ? 0 : 1)} ${u[i]}`;
  };

  // 内存滑条上限：至少保留原有 8 GB 兼容范围，物理内存更大时放宽到约 75%（按 256 MB 对齐），
  // 并保证已保存的自定义值不会被滑条截断。
  PCL.memSliderMax = (totalMB, currentMB = 0) => {
    const step = 256;
    const total = Number(totalMB) > 0 ? Number(totalMB) : 8192;
    const cap = Math.max(8192, Math.floor((total * 0.75) / step) * step);
    const current = Math.max(0, Number(currentMB) || 0);
    return Math.max(cap, Math.ceil(current / step) * step);
  };

  // 游戏窗口宽高：只接受 1–16384 之间的整数，空值/负数/非法值回退该字段默认值
  PCL.normalizeGameDimension = (value, fallback) => {
    if (typeof value !== 'number' && typeof value !== 'string') return fallback;
    if (typeof value === 'string' && !value.trim()) return fallback;
    const n = Math.round(Number(value));
    if (!Number.isFinite(n) || n <= 0) return fallback;
    return Math.max(1, Math.min(16384, n));
  };

  // 内存上限（MB）：0 = 自动；非零值规范为 512–1048576 的整数，负数/空白/非法值回退 fallback
  PCL.MEMORY_MIN = 512;
  PCL.MEMORY_MAX = 1048576;
  PCL.normalizeMemoryLimit = (value, fallback = 0) => {
    if (typeof value !== 'number' && typeof value !== 'string') return fallback;
    if (typeof value === 'string' && !value.trim()) return fallback;
    const n = Math.round(Number(value));
    if (!Number.isFinite(n)) return fallback;
    if (n <= 0) return 0;
    return Math.max(PCL.MEMORY_MIN, Math.min(PCL.MEMORY_MAX, n));
  };

  // 窗口不透明度（%）：只接受正数有限数字或数字字符串，四舍五入限制在 50–100；空白/非正数/非法值回退 100
  PCL.WINDOW_OPACITY_MIN = 50;
  PCL.WINDOW_OPACITY_MAX = 100;
  PCL.normalizeWindowOpacity = (value, fallback = 100) => {
    if (typeof value !== 'number' && typeof value !== 'string') return fallback;
    if (typeof value === 'string' && !value.trim()) return fallback;
    const n = Math.round(Number(value));
    if (!Number.isFinite(n) || n <= 0) return fallback;
    return Math.max(PCL.WINDOW_OPACITY_MIN, Math.min(PCL.WINDOW_OPACITY_MAX, n));
  };

  PCL.fmtTime = (iso) => {
    if (!iso) return '—';
    const d = new Date(iso);
    if (isNaN(d)) return String(iso);
    const now = Date.now();
    const diff = now - d.getTime();
    if (diff < 60e3) return '刚刚';
    if (diff < 3600e3) return `${Math.floor(diff / 60e3)} 分钟前`;
    if (diff < 86400e3) return `${Math.floor(diff / 3600e3)} 小时前`;
    if (diff < 30 * 86400e3) return `${Math.floor(diff / 86400e3)} 天前`;
    return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
  };

  /* ------------------------------ Toast ------------------------------ */
  PCL.toast = (msg, type = 'info', ms = 2600) => {
    const layer = PCL.$('#toasts');
    const el = document.createElement('div');
    el.className = `toast ${type}`;
    el.textContent = msg;
    layer.appendChild(el);
    setTimeout(() => {
      el.style.transition = 'opacity .25s ease, transform .25s ease';
      el.style.opacity = '0';
      el.style.transform = 'translateX(16px)';
      setTimeout(() => el.remove(), 260);
    }, ms);
  };

  /* ------------------------------ Modal ------------------------------ */
  // 多个弹窗可叠加（如账号管理上再弹删除确认）；Esc 只关闭当前最上层弹窗，避免连带关闭下层弹窗
  const modalStack = [];
  document.addEventListener('keydown', (e) => {
    if (e.key !== 'Escape') return;
    while (modalStack.length && !modalStack[modalStack.length - 1].wrap.isConnected) modalStack.pop();
    const top = modalStack[modalStack.length - 1];
    if (top) top.close();
  });
  PCL.modal = ({ title, body, footer, width = 520, onMount, onClose, key }) => {
    // 可选的 key 用于入口防重入：同一 key 的弹窗尚在栈中时复用最上层实例，避免双击叠出多层相同弹窗
    if (key) {
      while (modalStack.length && !modalStack[modalStack.length - 1].wrap.isConnected) modalStack.pop();
      const existing = modalStack.find((item) => item.key === key && item.wrap.isConnected);
      if (existing) {
        const box = existing.wrap.querySelector('.modal');
        if (box && typeof box.animate === 'function') {
          box.animate(
            [{ transform: 'scale(1)' }, { transform: 'scale(1.012)' }, { transform: 'scale(1)' }],
            { duration: 180, easing: 'ease-out' }
          );
        }
        return { el: existing.wrap, close: existing.close, reused: true };
      }
    }
    const host = PCL.$('#modals');
    const wrap = document.createElement('div');
    wrap.className = 'overlay';
    const openedAt = performance.now();
    wrap.innerHTML = `
      <div class="modal" style="width:${width}px">
        <div class="modal-head">
          <span>${PCL.esc(title)}</span>
          <button class="modal-close" data-close>✕</button>
        </div>
        <div class="modal-body">${body}</div>
        ${footer ? `<div class="modal-foot">${footer}</div>` : ''}
      </div>`;
    host.appendChild(wrap);
    const entry = { wrap, close: null, key: key || null };
    const close = () => {
      const idx = modalStack.indexOf(entry);
      if (idx >= 0) modalStack.splice(idx, 1);
      if (!wrap.isConnected) return;
      wrap.remove();
      if (onClose) {
        try { onClose(); } catch (e) { console.error('[StartPro] modal onClose', e); }
      }
    };
    entry.close = close;
    modalStack.push(entry);
    wrap.addEventListener('mousedown', (e) => {
      if (e.target !== wrap) return;
      // 点击按钮打开弹窗时，双击的第二次按下会落到刚出现的遮罩上；给新弹窗一个短暂防误触窗口，避免弹窗闪现即被关闭
      if (performance.now() - openedAt < 350) return;
      close();
    });
    PCL.$$('[data-close]', wrap).forEach((b) => b.addEventListener('click', close));
    if (onMount) onMount(wrap, close);
    return { el: wrap, close };
  };

  // 输入框回车提交统一入口：中文输入法组合期间（isComposing / keyCode 229）按回车是在选词，不能当作提交
  PCL.isSubmitEnter = (e) => !!e && e.key === 'Enter' && !e.isComposing && e.keyCode !== 229;
  // 去除 Electron IPC 包装前缀，供弹窗确认/输入回调等异步操作统一展示失败原因
  PCL.errorText = (e) => {
    const raw = e && typeof e === 'object' && 'message' in e ? e.message : e;
    const text = String(raw == null ? '' : raw)
      .replace(/^Error invoking remote method '[^']+':\s*/i, '')
      .replace(/^Error:\s*/i, '')
      .trim();
    return text || '未知错误';
  };
  PCL.reportActionError = (title, e) => {
    PCL.toast(`${title ? title + '失败' : '操作失败'}：${PCL.errorText(e)}`, 'error', 5000);
  };
  // 崩溃分析弹窗统一入口：更多页手动分析与游戏异常退出后的自动分析共用同一套展示、打开目录与复制摘要逻辑
  PCL.showCrashAnalysis = (r, versionId, opts = {}) => {
    const o = opts && typeof opts === 'object' ? opts : {};
    if (!r || !r.ok) {
      const errorText = (r && r.error) || '没有可分析的日志';
      PCL.modal({
        key: `crash-analysis-error:${versionId}`,
        title: '崩溃分析',
        width: 520,
        body: `<div style="font-size:13px;line-height:1.9">${PCL.esc(errorText)}</div>`,
        footer: '<button class="btn primary" data-close>知道了</button>',
      });
      return;
    }
    const causes = (r.causes || []).length
      ? r.causes.map((l) => `<div class="crash-line">${PCL.esc(l)}</div>`).join('')
      : '<div class="tiny muted">日志里没有提取到明确的 Caused by 行。</div>';
    const tips = (r.tips || []).map((t) => `<li>${PCL.esc(t)}</li>`).join('');
    const autoLabel = o.autoLabel || (o.autoCode !== undefined && o.autoCode !== null && o.autoCode !== '' ? `代码 ${o.autoCode}` : '');
    const autoNote = autoLabel
      ? `<div class="tiny muted" style="margin-bottom:8px">检测到游戏异常退出（${PCL.esc(autoLabel)}），已自动读取本次启动生成的日志：</div>`
      : '';
    PCL.modal({
      key: `crash-analysis:${versionId}`,
      title: o.title || '崩溃分析',
      width: 760,
      body: `
        ${autoNote}
        <div class="crash-head">
          <span class="tag">${PCL.esc(r.kind === 'log' ? 'latest.log' : 'crash-report')}</span>
          <span class="grow ellipsis">${PCL.esc(r.name)}</span>
          <span class="tiny muted">${new Date(r.mtime).toLocaleString('zh-CN')}</span>
        </div>
        <div class="crash-summary">${PCL.esc(r.summary)}</div>
        ${r.suspected ? `<div class="crash-sub">${PCL.esc(r.suspected)}</div>` : ''}
        <div class="card-title mt-10" style="font-size:13px">关键堆栈</div>
        <div class="crash-log">${causes}</div>
        <div class="card-title mt-10" style="font-size:13px">排查建议</div>
        <ol class="crash-tips">${tips}</ol>
        <div class="tiny muted mt-8">只读取本地日志，不会上传。</div>`,
      footer: `<button class="btn" data-copy-crash>复制摘要</button><button class="btn" data-open-dir>${Icons.folder}打开崩溃目录</button><button class="btn primary" data-close>关闭</button>`,
      onMount: (wrap) => {
        wrap.querySelector('[data-copy-crash]')?.addEventListener('click', async () => {
          const text = [
            'StartPro 崩溃分析',
            `版本：${versionId || '未知'}`,
            `来源：${r.kind === 'log' ? 'latest.log' : 'crash-report'} · ${r.name}`,
            ...(r.suspected ? [r.suspected] : []),
            `摘要：${r.summary}`,
            '关键堆栈：',
            ...((r.causes && r.causes.length) ? r.causes.map((l) => '  ' + l) : ['  （无）']),
            '排查建议：',
            ...((r.tips && r.tips.length) ? r.tips.map((t, i) => `  ${i + 1}. ${t}`) : ['  （无）']),
          ].join('\n');
          try {
            await API.clipboard.writeText(text);
            PCL.toast('已复制崩溃摘要', 'success', 2600);
          } catch (e) {
            PCL.reportActionError('复制崩溃摘要', e);
          }
        });
        wrap.querySelector('[data-open-dir]')?.addEventListener('click', () =>
          PCL.openDir('打开崩溃目录', () => API.crash.openDir(r.dir, versionId))
        );
      },
    });
  };
  // 游戏异常退出后的自动崩溃分析：只在非 0 退出、非用户主动结束、且本次启动后确有新日志时弹分析结果
  PCL.handleGameExit = async (p) => {
    if (!p) return { analyzed: false, reason: 'no-payload' };
    const rawCode = p.code;
    const code = rawCode === null || rawCode === undefined || rawCode === '' ? -1 : Number(rawCode);
    if (!Number.isFinite(code) || code === 0) return { analyzed: false, reason: 'normal-exit' };
    if (p.stopped) return { analyzed: false, reason: 'user-stopped' };
    const exitLabel = p.signal ? `信号 ${p.signal}` : `代码 ${code}`;
    const versionId = p.versionId || PCL.state.runningVersion || (PCL.currentVersion() ? PCL.currentVersion().id : '');
    const since = Number(p.startedAt);
    try {
      const r = await API.crash.analyze(versionId, since > 0 ? { since } : {});
      if (PCL.state.running) return { analyzed: false, reason: 'new-launch' };
      if (r && r.ok) {
        PCL.showCrashAnalysis(r, versionId, { autoCode: code, autoLabel: exitLabel, title: '崩溃分析 · 自动检测' });
        return { analyzed: true, ok: true };
      }
      if (r && r.stale) {
        PCL.toast(`游戏异常退出（${exitLabel}），未找到本次启动生成的崩溃报告`, 'error', 5000);
        return { analyzed: true, ok: false, stale: true };
      }
      PCL.toast(`游戏异常退出（${exitLabel}）：${(r && r.error) || '未找到崩溃日志'}`, 'error', 5200);
      return { analyzed: true, ok: false };
    } catch (e) {
      if (!PCL.state.running) PCL.toast(`游戏异常退出（${exitLabel}），自动崩溃分析失败：${PCL.errorText(e)}`, 'error', 5200);
      return { analyzed: true, ok: false, error: PCL.errorText(e) };
    }
  };
  // 打开目录等系统操作统一入口：失败时提示具体操作与清理后的原因，避免落到笼统「操作失败」
  PCL.openDir = async (title, opener) => {
    try {
      const r = await opener();
      if (r && r.ok === false) throw new Error(r.error || '打开失败');
      return r;
    } catch (e) {
      PCL.reportActionError(title, e);
      return null;
    }
  };
  // 打开外部链接：统一处理主进程校验失败、系统无可用浏览器等错误，提示具体失败原因
  PCL.openExternal = async (url, title = '打开链接') => {
    try {
      const r = await API.openExternal(url);
      if (r && r.ok === false) throw new Error(r.error || '未能打开链接');
      return r;
    } catch (e) {
      PCL.reportActionError(title, e);
      return null;
    }
  };

  // 事件回调里没有显式 catch 的异步失败统一提示，避免 Promise 拒绝变成无反馈的未处理异常；
  // 调用方自己 try/catch 时会展示更具体的提示，不会进入这里。
  window.addEventListener('unhandledrejection', (ev) => {
    const reason = ev && ev.reason;
    const action = reason && reason.splAction ? reason.splAction : '';
    console.warn('[StartPro] 未处理的异步错误：', reason);
    try {
      PCL.toast(`${action || '操作'}失败：${PCL.errorText(reason)}`, 'error', 5000);
    } catch {}
    if (ev && typeof ev.preventDefault === 'function') ev.preventDefault();
    if (action === '保存设置') {
      const page = PCL.state && PCL.state.page;
      // 设置/版本选择页的开关与输入框可能是先改 DOM 再异步保存，失败后按已保存配置重绘回滚
      if (page === 'settings' || page === 'select') {
        Promise.resolve().then(() => { try { PCL.render(); } catch {} });
      }
    }
  });

  PCL.confirm = (title, text, onOk, okText = '确定', key) =>
    PCL.modal({
      // 同一确认框重复触发（双击、键盘连按等）复用已有弹窗，避免叠出多层确认
      key: key || `confirm:${title}:${text}`,
      title,
      width: 420,
      body: `<div style="line-height:1.8;font-size:13px">${PCL.esc(text)}</div>`,
      footer: `<button class="btn" data-close>取消</button><button class="btn primary" data-ok>${PCL.esc(okText)}</button>`,
      onMount: (wrap, close) => {
        let accepted = false;
        wrap.querySelector('[data-ok]').addEventListener('click', async () => {
          if (accepted) return;
          accepted = true;
          close();
          try {
            await onOk();
          } catch (e) {
            // 弹窗关闭后回调仍可能异步失败（例如删除版本内容时磁盘被占用）：必须给出提示，不能留成未处理异常
            PCL.reportActionError(title, e);
          }
        });
      },
    });

  PCL.prompt = (title, label, value, onOk, placeholder = '', key) =>
    PCL.modal({
      key: key || `prompt:${title}:${label}`,
      title,
      width: 440,
      body: `<label class="tiny muted">${PCL.esc(label)}</label>
             <input class="input mt-8" id="promptInput" value="${PCL.esc(value || '')}" placeholder="${PCL.esc(placeholder)}" />`,
      footer: `<button class="btn" data-close>取消</button><button class="btn primary" data-ok>确定</button>`,
      onMount: (wrap, close) => {
        const input = wrap.querySelector('#promptInput');
        setTimeout(() => input.focus(), 30);
        let submitted = false;
        const submit = async () => {
          if (submitted || !wrap.isConnected) return;
          submitted = true;
          const v = input.value.trim();
          close();
          try {
            await onOk(v);
          } catch (e) {
            PCL.reportActionError(title, e);
          }
        };
        wrap.querySelector('[data-ok]').addEventListener('click', submit);
        input.addEventListener('keydown', (e) => {
          if (!PCL.isSubmitEnter(e)) return;
          e.preventDefault();
          submit();
        });
      },
    });

  /* ------------------------------ 皮肤头像 ------------------------------ */
  // 8x8 像素的 Steve 风格头像，按用户名哈希微调色相
  const HEAD = [
    'HHHHHHHH',
    'HHHHHHHH',
    'HHHHLLHH',
    'HHHLLLLH',
    'LWBLLBWL',
    'LLLLLLLL',
    'LLLMMLLL',
    'LLLLLLLL',
  ];
  PCL.drawHead = (canvas, name = 'Steve') => {
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const size = 8;
    canvas.width = 48;
    canvas.height = 48;
    const cell = canvas.width / size;
    const settings = (PCL.state && PCL.state.settings) || {};
    const model = settings.skinModel || 'random';
    const custom = (model === 'custom' || model === 'msa') && PCL.skinImage;
    if (custom && PCL.skinImage.complete && PCL.skinImage.naturalWidth) {
      // 64x64 皮肤：脸部在 (8,8)，帽子层在 (40,8)，按皮肤实际分辨率缩放
      const img = PCL.skinImage;
      const scale = (img.naturalWidth || 64) / 64;
      ctx.imageSmoothingEnabled = false;
      ctx.clearRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 8 * scale, 8 * scale, 8 * scale, 8 * scale, 0, 0, 48, 48);
      ctx.globalAlpha = 1;
      try {
        ctx.drawImage(img, 40 * scale, 8 * scale, 8 * scale, 8 * scale, 0, 0, 48, 48);
      } catch {}
      ctx.globalAlpha = 1;
      return;
    }
    // 离线头像：Steve / Alex 两套配色，random 按用户名稳定选择
    const useAlex = model === 'alex' || (model === 'random' && (String(name).length + String(name).charCodeAt(0)) % 2 === 1);
    const palette = useAlex
      ? { skin: '#f6d7b9', light: '#fbe4cb', shade: '#ecc7a6', hair: '#e28b2f', hairDark: '#c97521' }
      : { skin: '#f4e0c4', light: '#f8e6cd', shade: '#ead2b8', hair: '#e39950', hairDark: '#d88e45' };
    const skin = palette.skin;
    const light = palette.light;
    const shade = palette.shade;
    const hair = palette.hair;
    const hairDark = palette.hairDark;
    const eyeW = '#f9fdf8';
    const eyeB = '#225d23';
    const mouth = '#e5b3a4';
    const hairTones = useAlex ? [hair, '#e2943e', '#df8e3d', '#e89a50'] : [hair, '#dd934a', '#df8e3d', '#e89a50'];
    const skinTones = [skin, light, palette.skin === '#f6d7b9' ? '#f2d0ac' : '#f0dcc2'];
    const map = { H: hair, J: hairDark, S: skin, L: light, D: shade, W: eyeW, B: eyeB, M: mouth };
    for (let y = 0; y < size; y++) {
      for (let x = 0; x < size; x++) {
        const ch = HEAD[y][x];
        let color = map[ch] || skin;
        if (ch === 'H') color = hairTones[(x * 5 + y * 3) % hairTones.length];
        if (ch === 'L') color = skinTones[(x * 3 + y * 2) % skinTones.length];
        if (ch === 'W' && x > 4) color = skin;
        ctx.fillStyle = color;
        ctx.fillRect(x * cell, y * cell, cell, cell);
      }
    }

  };

  /* 版本前的方块图案：等距像素方块（草方块 / 命令方块 / 石头 / 熔炉 / 羊毛 …） */
  const BLOCK_PALETTES = {
    grass: { top: '#79c34c', top2: '#5aa832', left: '#8a5a33', right: '#6b4426', fringe: '#4f9a2c', fringe2: '#3f7d22' },
    command: { top: '#e0a154', top2: '#c4813a', left: '#bd7128', right: '#96541c', fringe: '#8a4a16', fringe2: '#743d11' },
    stone: { top: '#a7adb3', top2: '#8b9299', left: '#858c93', right: '#666d73', fringe: '#5c6369', fringe2: '#4c5257' },
    forge: { top: '#8f969c', top2: '#757c82', left: '#6f767c', right: '#565d63', fringe: '#4a5055', fringe2: '#3b4044' },
    neoforge: { top: '#b98ad8', top2: '#9a66bd', left: '#8d5cab', right: '#6d4288', fringe: '#5f3a76', fringe2: '#4c2d5f' },
    fabric: { top: '#ececdf', top2: '#d3d3c2', left: '#c9c9b8', right: '#a7a795', fringe: '#8f8f7c', fringe2: '#7a7a68' },
    quilt: { top: '#dcc7ea', top2: '#c4a8d8', left: '#b596ca', right: '#9576aa', fringe: '#86669b', fringe2: '#715687' },
    modpack: { top: '#b98a5c', top2: '#9a6d42', left: '#8d6039', right: '#6c472a', fringe: '#5a3a22', fringe2: '#492e1b' },
    optifine: { top: '#8fe6e2', top2: '#5fc9c6', left: '#4fb5b3', right: '#378b8a', fringe: '#2f7877', fringe2: '#256261' },
  };

  PCL.blockIcon = (kind, cls) => {
    const p = BLOCK_PALETTES[kind] || BLOCK_PALETTES.grass;
    const dot = 'rgba(0,0,0,.16)';
    const hi = 'rgba(255,255,255,.18)';
    const edge = 'rgba(18,28,38,.24)';
    const deco = {
      forge: `<rect x="5.5" y="15.2" width="7.5" height="7.5" fill="#33302b"/><rect x="6.8" y="16.6" width="5" height="4.8" fill="#f08a2c"/><rect x="7.6" y="18" width="3.4" height="2.2" fill="#ffce7a"/><rect x="20" y="17" width="2" height="2" fill="${dot}"/>`,
      command: `<rect x="4" y="10.8" width="1.4" height="1.4" fill="${dot}"/><rect x="9" y="13.6" width="1.4" height="1.4" fill="${dot}"/><rect x="14" y="16.4" width="1.4" height="1.4" fill="${dot}"/><rect x="20" y="13" width="1.4" height="1.4" fill="${dot}"/><rect x="24" y="15" width="1.4" height="1.4" fill="${dot}"/>`,
      quilt: `<rect x="6" y="14" width="3" height="3" fill="rgba(75,45,95,.18)"/><rect x="11" y="20" width="3" height="3" fill="rgba(75,45,95,.2)"/><rect x="19" y="17" width="2" height="2" fill="rgba(75,45,95,.16)"/><rect x="23" y="21" width="3" height="3" fill="rgba(75,45,95,.2)"/><rect x="7" y="17.5" width="2.6" height="2.6" fill="#f1e6f8"/><rect x="22" y="19" width="2.6" height="2.6" fill="#a7d8e8"/><rect x="13" y="7" width="2" height="2" fill="#f1e6f8"/>`,
      fabric: `<rect x="6" y="14" width="3" height="3" fill="rgba(0,0,0,.16)"/><rect x="11" y="20" width="3" height="3" fill="rgba(0,0,0,.18)"/><rect x="8" y="24" width="2" height="2" fill="rgba(0,0,0,.14)"/><rect x="19" y="17" width="2" height="2" fill="rgba(0,0,0,.16)"/><rect x="23" y="21" width="3" height="3" fill="rgba(0,0,0,.18)"/><rect x="20" y="25" width="2" height="2" fill="rgba(0,0,0,.12)"/><rect x="6.5" y="17.5" width="2.6" height="2.6" fill="#e59fc4"/><rect x="22.5" y="19" width="2.6" height="2.6" fill="#8fc0e4"/><rect x="13" y="7" width="2" height="2" fill="#e59fc4"/>`,
      optifine: `<rect x="8" y="12" width="2" height="2" fill="#eaffff"/><rect x="6" y="14" width="2" height="2" fill="#d8fbfa"/><rect x="21" y="18" width="2" height="2" fill="#eaffff"/><rect x="23" y="20" width="2" height="2" fill="#d8fbfa"/>`,
      modpack: `<rect x="4" y="10" width="12" height="1.2" fill="rgba(60,35,15,.35)"/><rect x="16" y="16.6" width="12" height="1.2" fill="rgba(60,35,15,.35)"/><rect x="14" y="4" width="1.2" height="12" fill="rgba(60,35,15,.30)"/>`,
      stone: `<path d="M7 13 L11 17 L9 18 L5 14 Z" fill="rgba(40,45,50,.22)"/><path d="M20 20 L24 24 L23 25 L19 21 Z" fill="rgba(40,45,50,.18)"/>`,
      grass: `<rect x="5" y="12" width="2" height="2" fill="#6cb23e"/><rect x="9" y="14.5" width="2" height="2" fill="#84cc55"/><rect x="19" y="14" width="2" height="2" fill="#4f9a2c"/><rect x="24" y="17" width="2" height="2" fill="#437f24"/>`,
    };
    return `<span class="block-icon ${cls || ''}" aria-hidden="true"><svg viewBox="0 0 32 32" xmlns="http://www.w3.org/2000/svg">
      <polygon points="16,2 30,9.4 16,16.8 2,9.4" fill="${p.top}" stroke="${edge}" stroke-width=".6"/>
      <polygon points="16,2 30,9.4 16,16.8 2,9.4" fill="${p.top2}" opacity=".28"/>
      <polygon points="2,9.4 16,16.8 16,30 2,22.6" fill="${p.left}" stroke="${edge}" stroke-width=".6"/>
      <polygon points="16,16.8 30,9.4 30,22.6 16,30" fill="${p.right}" stroke="${edge}" stroke-width=".6"/>
      <polygon points="2,10.2 16,17.6 16,19.6 2,12.2" fill="${p.fringe}"/>
      <polygon points="16,17.6 30,10.2 30,12.2 16,19.6" fill="${p.fringe2}"/>
      <polygon points="2,9.4 16,2 16,3.6 2,11" fill="${hi}"/>
      <rect x="7" y="15" width="2" height="2" fill="${dot}"/><rect x="11" y="19" width="2" height="2" fill="${hi}"/>
      <rect x="5" y="20" width="2" height="2" fill="${hi}"/><rect x="20" y="16" width="2" height="2" fill="${dot}"/>
      <rect x="24" y="19" width="2" height="2" fill="${hi}"/><rect x="19" y="23" width="2" height="2" fill="${dot}"/>
      <rect x="12" y="6" width="2" height="2" fill="${hi}"/><rect x="17" y="10" width="2" height="2" fill="${dot}"/>
      ${deco[kind] || ''}
    </svg></span>`;
  };

  PCL.blockKind = (v) => {
    if ((v && v.type) === 'modpack') return 'modpack';
    const loader = ((v && v.loader) || '').toLowerCase();
    if (loader.includes('neoforge')) return 'neoforge';
    if (loader.includes('forge')) return 'forge';
    if (loader.includes('quilt')) return 'quilt';
    if (loader.includes('fabric')) return 'fabric';
    if (loader.includes('opti')) return 'optifine';
    if ((v && v.type) === 'modpack') return 'modpack';
    if ((v && v.type) === 'snapshot') return 'command';
    if (v && (v.type === 'old_beta' || v.type === 'old_alpha')) return 'stone';
    return 'grass';
  };

  /* 版本图标文字：与原版 PCL2 的草方块角标风格一致 */
  PCL.verIconText = (v) => {
    if (!v) return '?';
    if (v.type === 'modpack') return 'MP';
    const loader = (v.loader || '').toLowerCase();
    if (loader.includes('fabric')) return 'FB';
    if (loader.includes('quilt')) return 'QT';
    if (loader.includes('neoforge')) return 'NF';
    if (loader.includes('forge')) return 'FG';
    if (loader.includes('opti')) return 'OF';
    if (v.type === 'modpack') return 'MP';
    return 'MC';
  };

  /* 按版本号推断建议的 Java 版本（与原版要求一致） */
  PCL.suggestJava = (id) => {
    const v = String(id || '');
    const m = /^(\d+)\.(\d+)/.exec(v);
    if (!m) return 21;
    const major = Number(m[1]);
    const minor = Number(m[2]);
    if (major > 1) return 21; // 26.x 等新版本号体系
    if (minor >= 21) return 21;
    if (minor === 20) return /^1\.20\.[0-4]/.test(v) ? 17 : 21;
    if (minor >= 17) return 17;
    return 8;
  };

  /* ------------------------------ 导航 ------------------------------ */
  const NAV = [
    { id: 'home', label: '启动', icon: 'power' },
    { id: 'download', label: '下载', icon: 'download' },
    { id: 'multiplayer', label: '联机', icon: 'globe' },
    { id: 'settings', label: '设置', icon: 'gear' },
    { id: 'more', label: '更多', icon: 'grid' },
  ];

  function buildNav() {
    const nav = PCL.$('#topnav');
    PCL.$('#vdBack')?.addEventListener('click', () => PCL.go(PCL.state.page === 'select' ? 'home' : 'select'));
    nav.innerHTML = NAV.map(
      (n) =>
        `<button class="tab" data-page="${n.id}">${Icons[n.icon] || ''}<span>${n.label}</span></button>`
    ).join('');
    nav.addEventListener('click', (e) => {
      const btn = e.target.closest('[data-page]');
      if (btn) PCL.go(btn.dataset.page);
    });
    // 悬停/按下时就预加载对应页面脚本，点击时不再等脚本网络加载
    const preloadFromEvent = (e) => {
      const btn = e.target.closest && e.target.closest('[data-page]');
      if (btn && btn.dataset.page) ensurePage(btn.dataset.page);
    };
    nav.addEventListener('pointerover', preloadFromEvent, { passive: true });
    nav.addEventListener('pointerdown', preloadFromEvent, { passive: true });
  }

  function syncNav() {
    const isVD = PCL.state.page === 'version';
    const isSelect = PCL.state.page === 'select';
    const isDetail = isVD || isSelect;
    document.body.classList.toggle('version-mode', isDetail);
    document.body.classList.toggle('select-mode', isSelect);
    document.body.dataset.page = PCL.state.page;
    const bar = PCL.$('#vdBar');
    if (bar) {
      bar.hidden = !isDetail;
      if (isDetail) {
        PCL.$('#vdTitle').textContent = isSelect
          ? '版本选择'
          : `版本设置 - ${PCL.state.params.id || (PCL.state.settings && PCL.state.settings.version) || ''}`;
      }
    }
    PCL.$$('#topnav .tab').forEach((t) =>
      t.classList.toggle('active', t.dataset.page === (PCL.state.page === 'select' ? 'home' : PCL.state.page))
    );
  }

  /* ------------------------------ 路由 ------------------------------ */
  let renderSeq = 0;

  // 除首页外的页面脚本首屏不解析，点到哪个页面再按需加载（Web 单文件版已内联，自动跳过）
  const PAGE_SCRIPTS = {
    select: 'pages/select.js',
    versions: 'pages/versions.js',
    version: 'pages/versions.js',
    download: 'pages/download.js',
    multiplayer: 'pages/multiplayer.js',
    settings: 'pages/settings.js',
    more: 'pages/more.js',
  };
  const scriptLoads = {};
  function loadScriptOnce(file) {
    if (!scriptLoads[file]) {
      scriptLoads[file] = new Promise((resolve, reject) => {
        const el = document.createElement('script');
        el.src = 'js/' + file;
        el.async = true;
        el.onload = () => resolve();
        el.onerror = () => {
          delete scriptLoads[file];
          el.remove();
          reject(new Error('页面脚本加载失败：' + file));
        };
        document.body.appendChild(el);
      });
    }
    return scriptLoads[file];
  }
  async function ensurePage(page) {
    if ((window.PCLPages && window.PCLPages[page]) || !PAGE_SCRIPTS[page]) return;
    try {
      await loadScriptOnce(PAGE_SCRIPTS[page]);
    } catch (e) {
      console.error('[StartPro]', e);
    }
  }
  PCL.ensurePage = ensurePage;
  function preloadPagesIdle() {
    const files = [...new Set(Object.values(PAGE_SCRIPTS))];
    const run = async () => {
      for (const file of files) {
        // 同一个文件可能注册多个页面（versions.js 同时注册 versions 和 version）
        const loaded = Object.keys(PAGE_SCRIPTS).some((k) => PAGE_SCRIPTS[k] === file && window.PCLPages && window.PCLPages[k]);
        if (loaded) continue;
        try {
          await loadScriptOnce(file);
        } catch {}
        await new Promise((r) => setTimeout(r, 0));
      }
    };
    if (window.requestIdleCallback) window.requestIdleCallback(() => run(), { timeout: 900 });
    else setTimeout(run, 120);
  }

  PCL.go = async (page, params = {}) => {
    await ensurePage(page);
    PCL.state.page = page;
    PCL.state.params = params;
    syncNav();
    await PCL.render();
  };

  PCL.render = async () => {
    const seq = ++renderSeq;
    const main = PCL.$('#main');
    const page = window.PCLPages[PCL.state.page] || window.PCLPages.home;
    let html;
    try {
      html = await page.render(PCL.state);
    } catch (e) {
      if (seq !== renderSeq) return;
      console.error('[StartPro] 页面渲染失败', e);
      main.innerHTML = `<div class="view ${page.sidebar ? 'with-sidebar' : ''}"><div class="card"><div class="card-title">页面加载失败</div><div class="tiny" style="color:var(--danger);word-break:break-all">${PCL.esc(
        String(e && e.message ? e.message : e)
      )}</div><button class="btn small primary mt-12" id="btnRenderRetry">重试</button></div></div>`;
      PCL.$('#btnRenderRetry')?.addEventListener('click', () => PCL.render());
      return;
    }
    // 页面切换或重复刷新时，丢弃已经过期的异步渲染结果，避免旧页面覆盖新页面
    if (seq !== renderSeq) return;
    main.innerHTML = `<div class="view ${page.sidebar ? 'with-sidebar' : ''}">${html}</div>`;
    main.scrollTop = 0;
    if (seq !== renderSeq) return;
    if (page.mount) {
      try {
        await page.mount(main, PCL.state);
      } catch (e) {
        console.error('[StartPro] 页面挂载失败', e);
        PCL.toast('页面交互初始化失败：' + String(e && e.message ? e.message : e), 'error', 4000);
      }
    }
  };

  /* 局部刷新：不带整页重绘，避免滚动跳动 */
  PCL.refresh = async () => PCL.render();

  /** 重绘联机页时保留手动输入框草稿与焦点，避免新房间广播/过期清理打断输入 */
  async function rerenderLanKeepingDraft() {
    const el = PCL.$('#lanAddr');
    const draft = el ? el.value : '';
    const focused = !!el && document.activeElement === el;
    await PCL.render();
    const next = PCL.$('#lanAddr');
    if (next && draft) next.value = draft;
    if (next && focused) {
      try { next.focus(); } catch {}
    }
  }

  /**
   * 清理长时间未再广播的局域网房间；返回移除数量。
   * lastSeen 缺失的历史/演示条目保留，避免旧数据被误删。
   */
  PCL.pruneLanServers = async (now = Date.now(), ttl = LAN_ROOM_TTL) => {
    const s = PCL.state;
    const list = Array.isArray(s.lanServers) ? s.lanServers : [];
    const kept = list.filter((srv) => {
      const seen = Number(srv && srv.lastSeen);
      return !Number.isFinite(seen) || seen <= 0 || now - seen <= ttl;
    });
    if (kept.length === list.length) return 0;
    s.lanServers = kept;
    if (s.page === 'multiplayer') await rerenderLanKeepingDraft();
    return list.length - kept.length;
  };

  PCL.startLanPrune = () => {
    if (lanPruneTimer) return;
    const tick = () => {
      if (!PCL.state.pageData.lanScanning || PCL.state.settings.lanEnabled === false) {
        PCL.stopLanPrune();
        return;
      }
      PCL.pruneLanServers().catch(() => {});
    };
    lanPruneTimer = setInterval(tick, LAN_PRUNE_INTERVAL);
  };

  PCL.stopLanPrune = () => {
    if (lanPruneTimer) {
      clearInterval(lanPruneTimer);
      lanPruneTimer = null;
    }
  };

  PCL.isLanPruneRunning = () => !!lanPruneTimer;

  /* ------------------------------ 个性化应用 ------------------------------ */
  // 主题色只接受 #RRGGBB：旧配置/预览缓存里的非法值不能让 --accent 变成无效 CSS 变量导致整页主色失效
  PCL.normalizeThemeColor = (value, fallback = '#1e6fd9') => {
    const text = typeof value === 'string' ? value.trim() : '';
    return /^#[0-9a-f]{6}$/i.test(text) ? text.toLowerCase() : fallback;
  };
  function hexToRgb(hex) {
    const m = /^#?([a-f\d]{2})([a-f\d]{2})([a-f\d]{2})$/i.exec(String(hex || ''));
    return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [30, 111, 217];
  }
  function rgba(hex, a) {
    const [r, g, b] = hexToRgb(hex);
    return `rgba(${r}, ${g}, ${b}, ${a})`;
  }

  let musicSeq = 0;
  PCL.applyMusic = async () => {
    // 读取音乐数据是异步的：期间用户可能又关闭音乐、清除音乐或切换了另一首。
    // 用序号丢弃过期调用，并在每次 await 后重新核对当前设置，避免旧请求晚到反而开始播放旧曲目。
    const seq = ++musicSeq;
    const s = (PCL.state && PCL.state.settings) || {};
    if (!PCL.bgAudio) {
      PCL.bgAudio = new Audio();
      PCL.bgAudio.loop = true;
      PCL.bgAudio.volume = 0.35;
      PCL.bgAudio.addEventListener('error', () => {});
    }
    const audio = PCL.bgAudio;
    if (!s.playMusic) {
      try { audio.pause(); } catch {}
      return;
    }
    const wantedPath = String(s.backgroundMusic || '');
    if (audio.dataset.path !== wantedPath) {
      let r;
      try { r = await API.personal.getMusic(); } catch { r = null; }
      if (seq !== musicSeq) return;
      const now = (PCL.state && PCL.state.settings) || {};
      if (!now.playMusic) {
        try { audio.pause(); } catch {}
        return;
      }
      if (String(now.backgroundMusic || '') !== wantedPath) return;
      if (!r || !r.ok || !r.dataUrl) return;
      audio.src = r.dataUrl;
      audio.dataset.path = wantedPath;
    }
    if (seq !== musicSeq) return;
    const latest = (PCL.state && PCL.state.settings) || {};
    if (!latest.playMusic || String(latest.backgroundMusic || '') !== wantedPath) return;
    try { await audio.play(); } catch {}
  };

  PCL.applyPersonal = async () => {
    // 设置可能在异步读取背景/皮肤期间被再次修改；用序号丢弃旧的完成回调
    const seq = (PCL.personalSeq = (PCL.personalSeq || 0) + 1);
    const s = (PCL.state && PCL.state.settings) || {};
    const root = document.documentElement;
    const accent = PCL.normalizeThemeColor(s.themeColor);
    root.style.setProperty('--accent', accent);
    root.style.setProperty('--accent-soft', rgba(accent, 0.12));
    root.style.setProperty('--accent-border', rgba(accent, 0.35));
    const tb = document.getElementById('titlebar');
    if (tb) {
      tb.classList.toggle('tb-none', (s.titleBar || 'default') === 'none');
      tb.classList.toggle('tb-text', (s.titleBar || 'default') === 'text');
      tb.classList.toggle('tb-image', (s.titleBar || 'default') === 'image');
      tb.classList.toggle('hide-brand', s.showPclIcon === false);
    }
    document.body.classList.toggle('color-bg', !!s.colorBackground);
    const applySkin = (skin) => {
      if (seq !== PCL.personalSeq || !skin || !skin.ok) return;
      const img = new Image();
      img.onload = () => {
        if (seq !== PCL.personalSeq) return;
        PCL.skinImage = img;
        if (PCL.state && (PCL.state.page === 'home' || PCL.state.page === 'settings')) PCL.render();
      };
      img.src = skin.dataUrl || skin.url;
    };
    const [bg, skin] = await Promise.all([
      API.personal.getBackground().catch(() => ({ ok: false })),
      API.personal.getSkin().catch(() => ({ ok: false })),
    ]);
    if (seq !== PCL.personalSeq) return;
    PCL.bgDataUrl = bg && bg.ok ? bg.dataUrl : '';
    if (PCL.bgDataUrl && !s.colorBackground) {
      document.body.classList.add('has-bg');
      document.body.style.backgroundImage = `url("${PCL.bgDataUrl}")`;
    } else {
      document.body.classList.remove('has-bg');
      document.body.style.backgroundImage = '';
    }
    if (tb) tb.style.backgroundImage = (s.titleBar || 'default') === 'image' && PCL.bgDataUrl ? `url("${PCL.bgDataUrl}")` : '';
    if (skin && skin.ok) {
      applySkin(skin);
    } else {
      PCL.skinImage = null;
    }
    // 正版皮肤只走后台刷新，不阻塞首屏；刷新完成后再重绘一次
    if (skin && skin.pending && !PCL.skinRefreshStarted) {
      PCL.skinRefreshStarted = true;
      API.personal.refreshSkin()
        .then((fresh) => {
          if (seq === PCL.personalSeq && fresh && fresh.ok) applySkin(fresh);
        })
        .catch(() => {})
        .finally(() => { PCL.skinRefreshStarted = false; });
    }
    await PCL.applyMusic();
  };

  /* ------------------------------ 设置读写 ------------------------------ */
  const PERSONAL_SETTING_KEYS = ['themeColor', 'colorBackground', 'backgroundImage', 'backgroundMusic', 'playMusic', 'titleBar', 'showPclIcon', 'skinFile', 'skinModel'];

  // 切换文件夹或版本后，清理「更多」页缓存的存档/截图/服务器列表，避免展示旧目录数据
  PCL.syncGameDataCaches = (prev = {}, next = {}) => {
    const pd = PCL.state.pageData || (PCL.state.pageData = {});
    const prevDir = String(prev.gameDir || '');
    const nextDir = String(next.gameDir || '');
    const prevVersion = String(prev.version || '');
    const nextVersion = String(next.version || '');
    const prevIsolation = !!prev.versionIsolation;
    const nextIsolation = !!next.versionIsolation;
    if (prevDir !== nextDir) {
      pd._srvGen = (pd._srvGen || 0) + 1;
      pd._savesGen = (pd._savesGen || 0) + 1;
      pd._shotsGen = (pd._shotsGen || 0) + 1;
      delete pd.serversData;
      delete pd.savesData;
      delete pd.shotsData;
      delete pd._savesLoading;
      delete pd._shotsLoading;
      pd.versionDetail = null;
      pd.vSettings = null;
      pd.content = null;
    } else if (prevVersion !== nextVersion) {
      pd._srvGen = (pd._srvGen || 0) + 1;
      delete pd.serversData;
    }
    // 版本隔离决定 mods / 资源包 / 光影包 / servers.dat 实际读写目录；切换后旧缓存必须失效
    if (prevIsolation !== nextIsolation) {
      pd._srvGen = (pd._srvGen || 0) + 1;
      delete pd.serversData;
      pd.versionDetail = null;
      pd.vSettings = null;
      pd.content = null;
    }
  };

  PCL.saveSettings = async (patch, silent = true) => {
    // 快照旧设置：调用方可能在等待 IPC 返回期间直接修改 PCL.state.settings，
    // 不能让旧对象被原地改写而漏掉目录/版本/隔离变化检测。
    const prev = { ...(PCL.state.settings || {}) };
    let next;
    try {
      next = await API.settings.set(patch);
    } catch (e) {
      // 主进程已回滚未落盘的修改；渲染层同样保留旧状态，避免界面显示“假保存”
      PCL.state.settings = prev;
      const err = new Error(PCL.errorText(e));
      err.splAction = '保存设置';
      throw err;
    }
    PCL.state.settings = next;
    const isolationChanged = !!(patch && Object.prototype.hasOwnProperty.call(patch, 'versionIsolation'))
      && (!!prev.versionIsolation !== !!PCL.state.settings.versionIsolation);
    PCL.syncGameDataCaches(prev, PCL.state.settings);
    if (isolationChanged && API.versions && typeof API.versions.list === 'function') {
      try { PCL.state.versions = await API.versions.list(); } catch {}
    }
    if (patch && patch.lanEnabled === false) PCL.stopLanPrune();
    // 只改动 AI、Java、内存等设置时不必重新读取背景、皮肤和音乐，避免设置页输入被媒体 I/O 拖慢
    if (Object.keys(patch || {}).some((k) => PERSONAL_SETTING_KEYS.includes(k))) {
      await PCL.applyPersonal();
    }
    if (!silent) PCL.toast('已保存', 'success', 1500);
    return PCL.state.settings;
  };

  /* ------------------------------ 当前账号/版本 ------------------------------ */
  PCL.currentAccount = () => {
    const s = PCL.state;
    return s.accounts.find((a) => a.id === s.settings.account) || s.accounts[0] || null;
  };
  PCL.currentVersion = () => {
    const s = PCL.state;
    return s.versions.find((v) => v.id === s.settings.version) || s.versions[0] || null;
  };

  /* ------------------------------ 任务浮窗 ------------------------------ */
  const panel = () => PCL.$('#taskPanel');
  // 任务浮窗按 taskId 维护各自的最新进度与取消状态：多个任务并存时，
  // 只有新启动的任务会抢占显示，旧任务的后台进度/完成不会覆盖或隐藏当前任务。
  const taskEntries = new Map();
  let activeTaskId = '';
  let taskHideTimer = null;
  const taskKeyOf = (p) => String((p && p.taskId) || '');
  const clearTaskHide = () => {
    if (taskHideTimer) {
      clearTimeout(taskHideTimer);
      taskHideTimer = null;
    }
  };
  const setTaskCancelState = (entry) => {
    const btn = PCL.$('#tpCancel');
    if (!btn) return;
    btn.style.display = '';
    if (entry && entry.cancelling) {
      btn.disabled = true;
      btn.textContent = '取消中…';
    } else {
      btn.disabled = false;
      btn.textContent = '取消';
    }
  };
  const fmtBytes = (n) => {
    const v = Math.max(0, Number(n) || 0);
    if (v >= 1073741824) return `${(v / 1073741824).toFixed(2)} GB`;
    if (v >= 1048576) return `${(v / 1048576).toFixed(1)} MB`;
    if (v >= 1024) return `${Math.round(v / 1024)} KB`;
    return `${Math.round(v)} B`;
  };
  const fmtEta = (sec) => {
    const x = Math.max(1, Math.ceil(sec));
    if (x >= 3600) return `${Math.floor(x / 3600)} 时 ${Math.floor((x % 3600) / 60)} 分`;
    if (x >= 60) return `${Math.floor(x / 60)} 分 ${x % 60} 秒`;
    return `${x} 秒`;
  };
  const paintTask = (entry) => {
    const el = panel();
    if (!el || !entry) return;
    const p = entry.data || {};
    const bytesMode = p.unit === 'bytes';
    const total = Math.max(0, Number(p.total) || 0);
    const current = Math.max(0, Number(p.current) || 0);
    const now = Date.now();
    // 字节级进度（Star Moon / Java 等）显示 MB/GB 与实时速度，不再把原始字节数直接甩给用户
    let speedText = '';
    let etaText = '';
    if (bytesMode) {
      const dt = (now - entry.speedAt) / 1000;
      if (dt >= 0.15 && current >= entry.speedCurrent) {
        const inst = (current - entry.speedCurrent) / dt;
        entry.speed = entry.speed ? entry.speed * 0.5 + inst * 0.5 : inst;
        entry.speedAt = now;
        entry.speedCurrent = current;
      }
      if (entry.speed > 0 && !/MB\/s/i.test(String(p.detail || ''))) speedText = ` · ${(entry.speed / 1048576).toFixed(1)} MB/s`;
      if (entry.speed > 0 && total > current) etaText = ` · 剩余 ${fmtEta((total - current) / entry.speed)}`;
    }
    PCL.$('#tpTitle').textContent = p.title || '正在处理';
    PCL.$('#tpDetail').textContent = `${p.detail || ''}${speedText}${etaText}`;
    const pct = total ? Math.min(100, Math.round((current / total) * 100)) : 0;
    PCL.$('#tpPercent').textContent = total ? `${pct}%` : '';
    PCL.$('#tpCount').textContent = total
      ? (bytesMode ? `${fmtBytes(current)} / ${fmtBytes(total)}` : `${current}/${total}`)
      : '';
    const bar = PCL.$('#tpBar');
    bar.classList.toggle('indeterminate', !total);
    bar.firstElementChild.style.width = `${pct}%`;
    el.dataset.taskId = entry.id;
    setTaskCancelState(entry);
  };
  PCL.showTask = (p) => {
    if (!p || typeof p !== 'object') return;
    const el = panel();
    if (!el) return;
    clearTaskHide();
    const id = taskKeyOf(p);
    let entry = taskEntries.get(id);
    if (!entry) {
      // 新任务优先显示；同一任务的后续进度只刷新自己，不抢占正在显示的其他任务
      entry = { id, data: null, speedAt: Date.now(), speedCurrent: Math.max(0, Number(p.current) || 0), speed: 0, cancelling: false };
      taskEntries.set(id, entry);
      activeTaskId = id;
    } else if (!activeTaskId) {
      activeTaskId = id;
    }
    entry.data = { ...p, taskId: id };
    if (activeTaskId === id) {
      el.classList.add('on');
      paintTask(entry);
    }
  };
  PCL.finishTask = (p) => {
    if (!p || typeof p !== 'object') return false;
    const id = taskKeyOf(p) || activeTaskId;
    if (!id) return false;
    const wasShown = activeTaskId === id;
    taskEntries.delete(id);
    if (!wasShown) return false;
    const remaining = [...taskEntries.keys()];
    if (remaining.length) {
      // 当前任务结束但还有后台任务在跑：立即切回最近启动的剩余任务，不显示“完成”也不隐藏浮窗
      clearTaskHide();
      activeTaskId = remaining[remaining.length - 1];
      const el = panel();
      if (el) el.classList.add('on');
      paintTask(taskEntries.get(activeTaskId));
      return true;
    }
    activeTaskId = '';
    const wasCancel = !!p.cancelled || /已取消/.test(String(p.error || ''));
    const el = panel();
    if (!el) return true;
    el.classList.add('on');
    PCL.$('#tpPercent').textContent = wasCancel ? '已取消' : '完成';
    PCL.$('#tpBar').classList.remove('indeterminate');
    PCL.$('#tpBar').firstElementChild.style.width = wasCancel ? '0%' : '100%';
    const cb = PCL.$('#tpCancel');
    if (cb) cb.style.display = 'none';
    clearTaskHide();
    taskHideTimer = setTimeout(() => {
      taskHideTimer = null;
      PCL.hideTask();
    }, wasCancel ? 900 : 1400);
    return true;
  };
  PCL.hideTask = () => {
    clearTaskHide();
    const el = panel();
    if (el) el.classList.remove('on');
    if (activeTaskId) {
      taskEntries.delete(activeTaskId);
      activeTaskId = '';
    }
  };
  const tpCancel = PCL.$('#tpCancel');
  if (tpCancel) {
    tpCancel.addEventListener('click', async () => {
      if (tpCancel.disabled) return;
      const id = activeTaskId || (panel() && panel().dataset.taskId) || '';
      const entry = taskEntries.get(id);
      if (!entry) return;
      entry.cancelling = true;
      setTaskCancelState(entry);
      try {
        const r = await API.task.cancel();
        if (r && r.ok === false) throw new Error(r.error || '取消失败');
        if (r && r.cancelled === false) {
          entry.cancelling = false;
          if (activeTaskId === id) setTaskCancelState(entry);
        }
      } catch (e) {
        entry.cancelling = false;
        if (activeTaskId === id) setTaskCancelState(entry);
        PCL.toast('取消失败：' + PCL.errorText(e), 'error', 4200);
      }
    });
  }

  /* ------------------------------ 启动状态 ------------------------------ */
  PCL.launchLog = (line) => {
    const s = PCL.state;
    s.logs.push(line);
    if (s.logs.length > 400) s.logs.shift();
    const box = PCL.$('#launchLog');
    if (box) {
      box.textContent = s.logs.slice(-120).join('\n');
      box.scrollTop = box.scrollHeight;
    }
  };

  /* ------------------------------ 初始化 ------------------------------ */
  // 首屏校正当前版本：读取设置/版本列表失败时不能把失败当成“没有版本”去清空或改写配置；
  // 自动保存失败只提示警告并保留可操作的旧状态，避免悄悄写入假版本或丢失用户选择。
  PCL.reconcileInitialVersion = async (vs, opts = {}) => {
    const warnings = [];
    if (opts.settingsError) {
      warnings.push('读取启动器设置失败：' + PCL.errorText(opts.settingsError) + '，本次将使用默认设置');
    }
    if (opts.versionsError) {
      warnings.push('读取版本列表失败：' + PCL.errorText(opts.versionsError));
    }
    if (warnings.length) return warnings;
    const list = Array.isArray(vs) ? vs : [];
    const st = PCL.state.settings || {};
    if (list.length && !list.some((v) => v.id === st.version)) {
      const next = list[0].id;
      try {
        await PCL.saveSettings({ version: next });
      } catch (e) {
        warnings.push(`保存默认版本失败：${PCL.errorText(e)}，本次将临时使用 ${next}`);
      }
    } else if (!list.length && st.version) {
      try {
        await PCL.saveSettings({ version: '' });
      } catch (e) {
        warnings.push('清空失效版本记录失败：' + PCL.errorText(e));
      }
    }
    return warnings;
  };

  PCL.init = async () => {
    const API = window.API;
    let settingsError = null;
    let versionsError = null;
    const [settings, accounts, versions, news, appInfo, folders] = await Promise.all([
      API.settings.get().catch((e) => { settingsError = e; return null; }),
      API.accounts.list().catch(() => []),
      API.versions.list()
        .then((list) => {
          if (!Array.isArray(list)) throw new Error('版本列表返回格式异常');
          return list;
        })
        .catch((e) => { versionsError = e; return []; }),
      API.news().catch(() => []),
      API.appInfo().catch(() => ({})),
      API.folders && API.folders.list ? API.folders.list().catch(() => []) : Promise.resolve([]),
    ]);
    const st = settings && typeof settings === 'object' ? settings : {};
    const vs = Array.isArray(versions) ? versions : [];
    PCL.state.settings = st;
    PCL.state.accounts = accounts || [];
    PCL.state.versions = vs;
    PCL.state.news = news || [];
    PCL.state.folders = Array.isArray(folders) && folders.length
      ? folders
      : st.gameDir
        ? [{ path: st.gameDir, name: String(st.gameDir).split(/[\\/]/).filter(Boolean).pop() || '.minecraft', active: true, exists: true }]
        : [];
    PCL.state.pageData.appInfo = appInfo || {};
    // 首屏不要等背景图/音乐解码：主题色已经同步应用，媒体在后台继续加载
    PCL.applyPersonal().catch(() => {});
    const initWarnings = await PCL.reconcileInitialVersion(vs, { settingsError, versionsError });

    buildNav();
    initWarnings.forEach((w) => PCL.toast(w, 'error', 5200));

    // 窗口控制
    const btnMin = PCL.$('#btnMin');
    const btnMax = PCL.$('#btnMax');
    const btnClose = PCL.$('#btnClose');
    btnMin.addEventListener('click', () => API.win.minimize());
    btnMax.addEventListener('click', () => API.win.toggleMaximize());
    btnClose.addEventListener('click', () => API.win.close());

    // 任务进度
    const refreshVersionsAfterTask = () => API.versions.list().then((vs) => {
      PCL.state.versions = vs;
      if (PCL.state.page === 'versions' || PCL.state.page === 'home') PCL.render();
    }).catch((e) => {
      PCL.toast('刷新版本列表失败：' + PCL.errorText(e), 'error', 4200);
    });
    API.on('task:progress', (p) => PCL.showTask(p));
    API.on('task:done', (p) => {
      PCL.finishTask(p);
      const wasCancel = !!p.cancelled || /已取消/.test(String(p.error || ''));
      if (wasCancel) {
        PCL.toast(`${p.title} 已取消`, 'info', 2600);
        API.versions.list().then((vs) => {
          PCL.state.versions = vs;
          if (PCL.state.page === 'versions' || PCL.state.page === 'home') PCL.render();
        }).catch(() => {});
      } else if (p.success) {
        // 版本安装可能部分资源文件失败：明确提示警告，而不是只显示「完成」
        if (p.warning) PCL.toast(`${p.title} 完成，但${p.warning}`, 'error', 6500);
        else PCL.toast(`${p.title} 完成`, 'success');
        refreshVersionsAfterTask();
      } else {
        PCL.toast(`${p.title} 失败：${p.error || '未知错误'}`, 'error', 5000);
      }
    });

    API.on('task:log', (p) => {
      const lines = Array.isArray(p.lines) ? p.lines : p.line ? [p.line] : [];
      for (const line of lines) PCL.launchLog('[安装器] ' + line);
    });

    API.on('launch:phase', (p) => {
      PCL.state.runPhase = p.phase || PCL.state.runPhase;
      if (p.detail) PCL.state.runDetail = p.detail;
      if (Number.isFinite(Number(p.progress))) PCL.state.runProgress = Math.max(0, Math.min(99, Number(p.progress)));
      if (PCL.state.page === 'home' && PCL.state.running) PCL.render();
    });

    // 游戏日志
    API.on('launch:log', (p) => {
      const lines = Array.isArray(p.lines) ? p.lines : p.line ? [p.line] : [];
      for (const line of lines) PCL.launchLog(line);
    });
    API.on('launch:exit', (p) => {
      PCL.state.running = false;
      PCL.state.runStarted = false;
      PCL.state.runProgress = 0;
      PCL.state.runPhase = '已退出';
      const exitLabel = p.signal ? `信号 ${p.signal}` : `代码 ${p.code === null || p.code === undefined ? -1 : p.code}`;
      PCL.toast(`游戏已退出（${exitLabel}）`, Number(p.code) === 0 ? 'info' : 'error', 3500);
      if (PCL.state.page === 'home') PCL.render();
      void PCL.handleGameExit(p);
    });

    // 局域网：同一房间（主机 + 房间端口）持续广播时刷新 MOTD 与最后在线时间，不新增卡片；
    // 新房间或 MOTD 变化时重绘但保留手动连接输入草稿。
    API.on('lan:server', (srv) => {
      if (!srv || !Number.isFinite(Number(srv.port))) return;
      const s = PCL.state;
      const item = { ...srv, port: Number(srv.port), lastSeen: Date.now() };
      const existing = s.lanServers.find((x) => x && x.key === item.key);
      if (existing) {
        const changed = existing.motd !== item.motd;
        Object.assign(existing, item);
        if (changed && s.page === 'multiplayer') rerenderLanKeepingDraft();
        return;
      }
      s.lanServers.push(item);
      if (s.page === 'multiplayer') rerenderLanKeepingDraft();
    });

    // 已开始监听后端口意外不可用/监听中断：立即复位界面，避免继续显示“监听中”却永远收不到房间。
    API.on('lan:status', (p) => {
      if (!p) return;
      const s = PCL.state;
      if (p.active === false) {
        if (!s.pageData.lanScanning) return;
        if (typeof PCL.stopLanPrune === 'function') PCL.stopLanPrune();
        s.pageData.lanScanning = false;
        s.pageData.lanWarning = '';
        s.pageData.lanError = p.error || '局域网监听已中断，请重新开始扫描';
        s.lanServers = [];
        PCL.toast(s.pageData.lanError, 'error', 4200);
        if (s.page === 'multiplayer') rerenderLanKeepingDraft();
        return;
      }
      if (s.pageData.lanScanning && (p.warning || '') !== (s.pageData.lanWarning || '')) {
        s.pageData.lanWarning = p.warning || '';
        if (s.page === 'multiplayer') rerenderLanKeepingDraft();
      }
    });

    await PCL.go('home');
    // 首页显示后再利用空闲时间预取其余页面脚本，既不影响首屏，首次切换页面也无需等待
    preloadPagesIdle();

    // 自动更新：不占启动关键路径。弹窗/游戏中自动延后，检查期间进入这些状态也会稍后重试。
    PCL.updateAuto = { checked: false, running: false, timer: null };
    const autoUpdateTick = async () => {
      if (!PCL.state.settings || PCL.state.settings.autoCheckUpdates === false) return;
      if (PCL.updateAuto.checked || PCL.updateAuto.running) return;
      if (PCL.state.running) {
        PCL.updateAuto.timer = setTimeout(autoUpdateTick, 15000);
        return;
      }
      if (document.querySelector('#modals .overlay')) {
        PCL.updateAuto.timer = setTimeout(autoUpdateTick, 2500);
        return;
      }
      const more = window.PCLPages && window.PCLPages.more;
      if (!more || typeof more.checkUpdate !== 'function') {
        PCL.updateAuto.timer = setTimeout(autoUpdateTick, 1500);
        return;
      }
      PCL.updateAuto.running = true;
      try {
        const r = await more.checkUpdate(true);
        if (r && r.deferred) {
          // 检查期间游戏启动或弹窗打开：保持未检查状态，稍后重试而不是永久跳过
          PCL.updateAuto.checked = false;
          PCL.updateAuto.timer = setTimeout(autoUpdateTick, 5000);
        } else {
          PCL.updateAuto.checked = true;
        }
      } catch {
        PCL.updateAuto.checked = true;
      } finally {
        PCL.updateAuto.running = false;
      }
    };
    PCL.autoUpdateTick = autoUpdateTick;
    if (PCL.state.settings.autoCheckUpdates !== false) {
      PCL.updateAuto.timer = setTimeout(autoUpdateTick, 4000);
    }
  };

  window.addEventListener('DOMContentLoaded', () => PCL.init());
})();

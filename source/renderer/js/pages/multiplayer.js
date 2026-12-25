/* ============================ 联机 ============================ */
(function () {
  const P = (window.PCLPages = window.PCLPages || {});
  const API = window.API;

  /** 房间地址：使用广播来源主机；缺少 host 的历史/异常条目不再伪装成本机 127.0.0.1 */
  function roomAddr(s) {
    const hostRaw = String((s && s.host) || '').trim();
    if (!hostRaw) return `未知主机:${s && s.port != null ? s.port : ''}`;
    const host = hostRaw.includes(':') && !hostRaw.startsWith('[') ? `[${hostRaw}]` : hostRaw;
    return `${host}:${s.port}`;
  }

  P.multiplayer = {
    render(state) {
      const srv = state.lanServers || [];
      const enabled = state.settings.lanEnabled !== false;
      const scanning = enabled && !!state.pageData.lanScanning;
      const lanBusy = enabled && !!state.pageData.lanBusy;
      const lanError = enabled && !scanning ? String(state.pageData.lanError || '') : '';
      const lanWarning = scanning ? String(state.pageData.lanWarning || '') : '';
      const statusText = !enabled
        ? '已在设置中关闭'
        : lanBusy
          ? scanning ? '正在停止监听…' : '正在启动监听…'
          : scanning ? '监听中' : lanError ? '监听失败' : '未开启';
      const lanBtnText = lanBusy ? (scanning ? '停止中…' : '启动中…') : scanning ? '停止监听' : '开始扫描';
      const statusColor = !enabled ? '#c3cedb' : scanning ? 'var(--success)' : lanError ? 'var(--danger)' : '#c3cedb';
      const statusGlow = scanning ? '0 0 0 3px rgba(47,160,96,.15)' : lanError ? '0 0 0 3px rgba(217,83,79,.15)' : 'none';
      const portRaw = Number(state.settings.lanPort);
      const watchPorts = portRaw >= 1 && portRaw <= 65535 && portRaw !== 4445 ? String(portRaw) : '4445 / 4446';

      const list = srv.length
        ? srv
            .map((s, i) => {
              const addr = roomAddr(s);
              return `<div class="server-card" data-srv="${i}">
            <div class="vicon" style="background:linear-gradient(160deg,#8ab4e8,#3f74b5);width:38px;height:38px">LAN</div>
            <div class="grow" style="min-width:0">
              <div class="motd ellipsis">${PCL.esc(s.motd)}</div>
              <div class="addr">${PCL.esc(addr)}</div>
            </div>
            <button class="btn small" data-copy="${PCL.esc(addr)}">复制地址</button>
          </div>`;
            })
            .join('')
        : `<div class="empty">${
            !enabled
              ? '已在「设置 → 联机」关闭局域网发现<br/><span class="tiny">重新开启后返回本页即可开始扫描</span>'
              : scanning
                ? '正在监听局域网广播…<br/><span class="tiny">请在游戏内按 Esc → 对局域网开放</span>'
                : '尚未发现局域网房间'
          }</div>`;

      return `
      <div class="lan-head">
        <div>
          <div class="dl-head" style="margin:0">
            <div>
              <div class="title">局域网联机</div>
              <div class="desc">监听 Minecraft 的 UDP ${watchPorts} 广播，自动发现同一网络内「对局域网开放」的世界。</div>
            </div>
          </div>
        </div>
        <div class="flex gap-8 center">
          <span class="lan-status"><span class="dot" style="background:${statusColor};box-shadow:${statusGlow}"></span>${statusText}</span>
          <button class="btn ${scanning || !enabled || lanBusy ? '' : 'primary'}" id="btnLan" ${enabled && !lanBusy ? '' : enabled ? 'disabled' : 'disabled title="可在 设置 → 联机 中重新开启"'}>${lanBtnText}</button>
        </div>
      </div>

      ${lanError ? `<div class="lan-notice error" role="alert">${PCL.esc(lanError)}</div>` : ''}
      ${lanWarning ? `<div class="lan-notice warn" role="status">${PCL.esc(lanWarning)}</div>` : ''}

      <div class="card">
        <div class="card-title">发现的房间 <span class="sub">${srv.length} 个</span></div>
        ${list}
      </div>

      <div class="card mt-12">
        <div class="card-title">手动连接</div>
        <div class="search-bar" style="margin-bottom:0">
          <input class="input" id="lanAddr" placeholder="服务器地址，例如 192.168.1.20:25565" />
          <button class="btn" id="btnCopyAddr">复制地址</button>
        </div>
        <div class="tiny muted mt-12" style="line-height:1.8">
          多人游戏 → 直接连接 → 粘贴地址即可进入。若房主勾选了「在线模式」，则需要正版账号才能进入。
        </div>
      </div>

      <div class="card mt-12">
        <div class="card-title">联机小贴士</div>
        <div class="tiny sub" style="line-height:1.9">
          1. 确保双方在同一局域网（或已通过内网穿透工具互联）。<br/>
          2. 房主在游戏内 Esc → 对局域网开放，端口随机分配，本页会自动读取。<br/>
          3. 若系统防火墙拦截 UDP，可能无法发现房间，此时请手动填写地址。
        </div>
      </div>`;
    },

    mount(root, state) {
      const btn = PCL.$('#btnLan', root);
      if (btn)
        btn.addEventListener('click', async () => {
          if (state.settings.lanEnabled === false) {
            PCL.toast('局域网发现已在设置中关闭', 'error', 2400);
            return;
          }
          if (state.pageData.lanBusy) return;
          state.pageData.lanBusy = true;
          btn.disabled = true;
          btn.textContent = state.pageData.lanScanning ? '停止中…' : '启动中…';
          try {
            if (!state.pageData.lanScanning) {
              state.pageData.lanError = '';
              state.pageData.lanWarning = '';
              let r = { ok: true };
              try {
                r = await API.lan.start();
              } catch (e) {
                r = { ok: false, error: String((e && e.message) || e) };
              }
              if (!r || r.ok === false) {
                state.pageData.lanScanning = false;
                state.pageData.lanWarning = '';
                state.pageData.lanError = (r && r.error) || '无法开始监听局域网广播';
                PCL.toast(state.pageData.lanError, 'error', 3600);
                return;
              }
              state.pageData.lanScanning = true;
              const notes = [...(Array.isArray(r.errors) ? r.errors : []), ...(Array.isArray(r.warnings) ? r.warnings : [])].filter(Boolean);
              state.pageData.lanWarning = notes.join('；');
              if (typeof PCL.startLanPrune === 'function') PCL.startLanPrune();
              if (state.pageData.lanWarning) PCL.toast('已开始监听，但存在网络提示', 'info', 3200);
              else PCL.toast('已开始监听局域网广播', 'success', 1800);
            } else {
              await API.lan.stop().catch(() => {});
              if (typeof PCL.stopLanPrune === 'function') PCL.stopLanPrune();
              state.pageData.lanScanning = false;
              state.pageData.lanError = '';
              state.pageData.lanWarning = '';
              state.lanServers = [];
            }
          } finally {
            state.pageData.lanBusy = false;
            if (state.page === 'multiplayer') PCL.render();
          }
        });

      PCL.$$('[data-copy]', root).forEach((b) =>
        b.addEventListener('click', () => copy(b.dataset.copy))
      );
      PCL.$('#btnCopyAddr', root)?.addEventListener('click', () => {
        const v = PCL.$('#lanAddr', root).value.trim();
        if (!v) return PCL.toast('请输入地址', 'error');
        copy(v);
      });

      PCL.$$('.server-card', root).forEach((c) =>
        c.addEventListener('dblclick', () => {
          const a = c.querySelector('.addr');
          if (a) copy(a.textContent);
        })
      );
    },
  };

  async function copy(text) {
    const value = String(text == null ? '' : text);
    if (!value) return PCL.toast('没有可复制的地址', 'error');
    try {
      // 打包后的 Electron 页面运行在 file:// 下，navigator.clipboard 可能因安全上下文/权限不可用；
      // 优先走主进程 clipboard IPC，确保「复制地址」在桌面端真实可用。
      const r = API.clipboard && typeof API.clipboard.writeText === 'function'
        ? await API.clipboard.writeText(value)
        : await navigator.clipboard.writeText(value);
      if (r && r.ok === false) throw new Error(r.error || '复制失败');
      PCL.toast('已复制：' + value, 'success', 1800);
    } catch (e) {
      PCL.toast('复制失败，请手动选择文本', 'error');
    }
  }
})();

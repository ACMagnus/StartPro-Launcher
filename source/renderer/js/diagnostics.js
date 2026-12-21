/* ============================================================
   全面检查：运行环境、文件完整性、Java、网络、账号、日志
   ============================================================ */
(function () {
  const PCL = window.PCL;
  const API = window.API;

  const GROUP_NAMES = {
    runtime: '运行环境',
    files: '文件与磁盘',
    version: '版本完整性',
    java: 'Java',
    settings: '启动设置',
    account: '账号',
    network: '网络与镜像',
    log: '运行日志',
    app: '启动器',
  };
  const DOT = { pass: '✓', warn: '!', fail: '×', info: 'i' };
  let lastResult = null;
  let closeModal = null;
  let runSeq = 0;
  let reportBusy = false;

  function esc(s) { return PCL.esc(s); }

  function errText(e, fallback) {
    let msg = (e && e.message) || '';
    const i = msg.lastIndexOf('Error: ');
    if (i >= 0) msg = msg.slice(i + 7);
    msg = msg.trim();
    return msg || fallback || '操作失败';
  }

  function syncReportButtons(wrap) {
    if (!wrap || !wrap.querySelector) return;
    const previewBtn = wrap.querySelector('#dgPreview');
    const copyBtn = wrap.querySelector('#dgCopy');
    const exportBtn = wrap.querySelector('#dgExport');
    const disabled = reportBusy || !lastResult;
    for (const btn of [previewBtn, copyBtn, exportBtn]) {
      if (!btn) continue;
      btn.disabled = disabled;
      btn.title = reportBusy ? '正在生成报告…' : (lastResult ? '自动附带已脱敏的启动器日志' : '检查完成后可用');
    }
  }

  function hero(result) {
    const cls = result.counts.fail ? 'fail' : result.counts.warn ? 'warn' : '';
    const title = result.counts.fail
      ? `发现 ${result.counts.fail} 个必须处理的问题`
      : result.counts.warn
        ? `发现 ${result.counts.warn} 个建议优化项`
        : '全部通过，可以放心启动';
    return `<div class="dg-hero ${cls}">
      <div class="dg-score">${result.score}<small>分</small></div>
      <div class="dg-hero-main">
        <div class="dg-hero-title">${esc(title)}</div>
        <div class="dg-hero-sub">检查了运行环境、版本文件、Java、内存、账号、网络与最近日志。</div>
      </div>
      <div class="dg-counts">
        <div class="dg-count"><b>${result.counts.pass}</b>通过</div>
        <div class="dg-count warn"><b>${result.counts.warn}</b>警告</div>
        <div class="dg-count fail"><b>${result.counts.fail}</b>失败</div>
      </div>
    </div>`;
  }

  function rows(result) {
    const groups = {};
    for (const c of result.checks) (groups[c.group] || (groups[c.group] = [])).push(c);
    return Object.entries(groups).map(([g, list]) => `
      <div class="dg-group-title">${esc(GROUP_NAMES[g] || g)}</div>
      ${list.map((c) => `<div class="dg-row">
        <span class="dg-dot ${c.status}">${DOT[c.status] || 'i'}</span>
        <div class="dg-main">
          <div class="dg-title">${esc(c.title)}</div>
          <div class="dg-detail">${esc(c.detail)}</div>
        </div>
        ${c.fix ? `<button class="dg-fix" data-dg-fix="${esc(c.id)}">${esc(c.fix.label)}</button>` : ''}
      </div>`).join('')}
    `).join('');
  }

  function setLoading(wrap) {
    lastResult = null;
    wrap.querySelector('#dgHero').innerHTML = '';
    wrap.querySelector('#dgBody').innerHTML = `<div class="dg-loading">
      <div class="dg-spinner"></div>
      <div>正在全面检查…</div>
      <div class="dg-steps">运行环境 → 游戏目录 → 版本文件 → Java → 网络 → 日志</div>
    </div>`;
    wrap.querySelector('#dgTime').textContent = '检查中';
    syncReportButtons(wrap);
  }

  async function run(wrap) {
    const seq = ++runSeq;
    reportBusy = false;
    setLoading(wrap);
    try {
      if (!API.diagnostics || typeof API.diagnostics.run !== 'function') {
        throw new Error('当前版本没有接入检查引擎');
      }
      const result = await API.diagnostics.run(PCL.state.logs || []);
      if (seq !== runSeq || !wrap || wrap.isConnected === false) return;
      lastResult = result;
      wrap.querySelector('#dgHero').innerHTML = hero(result);
      wrap.querySelector('#dgBody').innerHTML = rows(result);
      wrap.querySelector('#dgTime').textContent = '检查于 ' + new Date(result.generatedAt).toLocaleTimeString('zh-CN', { hour12: false });
    } catch (e) {
      if (seq !== runSeq || !wrap || wrap.isConnected === false) return;
      lastResult = null;
      wrap.querySelector('#dgHero').innerHTML = `<div class="dg-hero fail">
        <div class="dg-score">0<small>分</small></div>
        <div class="dg-hero-main"><div class="dg-hero-title">检查没有完成</div>
        <div class="dg-hero-sub">${esc(e.message || e)}。可以重试，或查看运行日志。</div></div>
      </div>`;
      wrap.querySelector('#dgBody').innerHTML = `<div class="dg-row">
        <span class="dg-dot fail">×</span>
        <div class="dg-main"><div class="dg-title">检查引擎异常</div>
        <div class="dg-detail">${esc(e.message || e)}</div></div>
      </div>`;
      wrap.querySelector('#dgTime').textContent = '检查失败';
    } finally {
      if (seq === runSeq && wrap && wrap.isConnected !== false) syncReportButtons(wrap);
    }
  }

  async function reportAction(kind, wrap) {
    if (!lastResult || reportBusy) return;
    const method = kind === 'copy' ? 'copyReport' : 'exportReport';
    if (!API.diagnostics || typeof API.diagnostics[method] !== 'function') {
      PCL.toast('当前版本不支持生成诊断报告', 'error', 3600);
      return;
    }
    reportBusy = true;
    syncReportButtons(wrap);
    try {
      const opts = {
        result: lastResult,
        file: 'all',
        level: 'all',
        query: '',
        logs: PCL.state.logs || [],
      };
      if (kind === 'copy') {
        const r = await API.diagnostics.copyReport(opts);
        if (!r || r.ok === false) throw new Error((r && r.error) || '复制失败');
        const lines = Number.isFinite(Number(r.lines)) ? Number(r.lines) : 0;
        PCL.toast(`已复制诊断与脱敏日志（${lines} 行）到剪贴板，可直接粘贴到反馈 Issue`, 'success', 4500);
      } else {
        const r = await API.diagnostics.exportReport(opts);
        if (r && r.canceled) return;
        if (!r || r.ok === false) throw new Error((r && r.error) || '导出失败');
        const lines = Number.isFinite(Number(r.lines)) ? Number(r.lines) : 0;
        PCL.toast(`已导出诊断与脱敏日志（${lines} 行）：${r.path || ''}`, 'success', 4800);
      }
    } catch (e) {
      PCL.toast(errText(e, kind === 'copy' ? '复制诊断报告失败' : '导出诊断报告失败'), 'error', 4800);
    } finally {
      reportBusy = false;
      syncReportButtons(wrap);
    }
  }

  /** 只读预览即将复制/导出的完整报告；预览窗口内可确认后直接复制或导出 */
  function showPreview(payload, baseOpts = {}) {
    const base = {
      file: baseOpts.file || 'all',
      level: baseOpts.level || 'all',
      query: baseOpts.query || '',
      logs: Array.isArray(baseOpts.logs) ? baseOpts.logs : (PCL.state.logs || []),
    };
    if (payload && payload.result) base.result = payload.result;
    if (payload && payload.previewId) base.previewId = payload.previewId;
    const chars = Number.isFinite(Number(payload && payload.chars))
      ? Number(payload.chars)
      : String((payload && payload.text) || '').length;
    const lines = Number.isFinite(Number(payload && payload.lines)) ? Number(payload.lines) : 0;
    const score = payload && payload.score != null ? payload.score : '-';
    return PCL.modal({
      title: '诊断与日志报告预览',
      width: 760,
      body: `<div class="dg-preview-shell">
        <div class="dg-preview-meta">
          <span>综合评分 <b>${esc(score)}</b></span>
          <span>附带日志 <b>${lines}</b> 行</span>
          <span><b>${chars}</b> 字符</span>
          <span class="dg-preview-scope">${esc((payload && payload.scopeLabel) || '')}</span>
        </div>
        <div class="dg-preview-note">下面就是即将复制/导出的完整报告（检查结果 + 脱敏日志），复制和导出会原样沿用本次预览快照。请先确认没有不希望公开的信息，再复制或导出。</div>
        <pre class="dg-preview-text" id="dgPreviewText" tabindex="0">${esc((payload && payload.text) || '')}</pre>
        <div class="dg-preview-status" id="dgPvStatus">预览为只读文本，关闭本窗口不会发送任何内容。</div>
      </div>`,
      footer: `<button class="btn" id="dgPvCopy">复制到剪贴板</button><button class="btn" id="dgPvExport">导出文件…</button><button class="btn primary" data-close>关闭</button>`,
      onMount: (wrap) => {
        let busy = false;
        const copyBtn = wrap.querySelector('#dgPvCopy');
        const exportBtn = wrap.querySelector('#dgPvExport');
        const status = wrap.querySelector('#dgPvStatus');
        const setBusy = (on, text) => {
          busy = on;
          for (const b of [copyBtn, exportBtn]) if (b) b.disabled = on;
          if (status && text) status.textContent = text;
        };
        wrap.addEventListener('click', async (e) => {
          const kind = e.target.closest('#dgPvCopy') ? 'copy' : e.target.closest('#dgPvExport') ? 'export' : null;
          if (!kind || busy) return;
          const method = kind === 'copy' ? 'copyReport' : 'exportReport';
          if (!API.diagnostics || typeof API.diagnostics[method] !== 'function') {
            PCL.toast('当前版本不支持生成诊断报告', 'error', 3600);
            return;
          }
          setBusy(true, kind === 'copy' ? '正在复制到剪贴板…' : '请选择导出位置…');
          try {
            if (kind === 'copy') {
              const r = await API.diagnostics.copyReport(base);
              if (!r || r.ok === false) throw new Error((r && r.error) || '复制失败');
              const n = Number.isFinite(Number(r.lines)) ? Number(r.lines) : lines;
              PCL.toast(`已复制诊断与脱敏日志（${n} 行）到剪贴板`, 'success', 4200);
              setBusy(false, `已复制 ${n} 行到剪贴板，可直接粘贴到反馈 Issue。`);
            } else {
              const r = await API.diagnostics.exportReport(base);
              if (r && r.canceled) {
                setBusy(false, '已取消导出，报告预览仍保留。');
                return;
              }
              if (!r || r.ok === false) throw new Error((r && r.error) || '导出失败');
              const n = Number.isFinite(Number(r.lines)) ? Number(r.lines) : lines;
              PCL.toast(`已导出诊断与脱敏日志（${n} 行）：${r.path || ''}`, 'success', 4600);
              setBusy(false, `已导出到：${r.path || ''}`);
            }
          } catch (err) {
            const msg = errText(err, kind === 'copy' ? '复制诊断报告失败' : '导出诊断报告失败');
            PCL.toast(msg, 'error', 4800);
            setBusy(false, '操作失败：' + msg);
          }
        });
      },
    });
  }

  /** 生成预览数据并打开只读预览窗口；反馈页调用时不传 result，由主进程重新检查 */
  async function previewReport(opts = {}) {
    if (!API.diagnostics || typeof API.diagnostics.previewReport !== 'function') {
      throw new Error('当前版本不支持预览诊断报告');
    }
    const baseOpts = opts && typeof opts === 'object' ? opts : {};
    const payload = await API.diagnostics.previewReport({
      ...baseOpts,
      file: baseOpts.file || 'all',
      level: baseOpts.level || 'all',
      query: baseOpts.query || '',
      logs: Array.isArray(baseOpts.logs) ? baseOpts.logs : (PCL.state.logs || []),
    });
    if (!payload || payload.ok === false) throw new Error((payload && payload.error) || '生成报告预览失败');
    showPreview(payload, baseOpts);
    return payload;
  }

  async function previewAction(wrap) {
    if (!lastResult || reportBusy) return;
    reportBusy = true;
    syncReportButtons(wrap);
    try {
      await previewReport({
        result: lastResult,
        file: 'all',
        level: 'all',
        query: '',
        logs: PCL.state.logs || [],
      });
    } catch (e) {
      PCL.toast(errText(e, '生成报告预览失败'), 'error', 4800);
    } finally {
      reportBusy = false;
      syncReportButtons(wrap);
    }
  }

  async function applyFix(fix, wrap) {
    if (!fix) return;
    if (fix.act === 'mirror') {
      try {
        await API.settings.set({ mirror: 'bmclapi' });
        PCL.state.settings.mirror = 'bmclapi';
        PCL.toast('已切换到 BMCLAPI 镜像', 'success', 2200);
        await run(wrap);
      } catch (e) {
        PCL.toast('切换失败：' + (e.message || e), 'error', 3000);
      }
      return;
    }
    if (fix.act === 'settings' || fix.act === 'page') {
      if (closeModal) closeModal();
      if (fix.act === 'settings') {
        if (fix.tab) PCL.state.pageData.setTab = fix.tab;
        await PCL.go('settings');
      } else {
        await PCL.go(fix.page || 'home');
      }
      return;
    }
    if (fix.act === 'openDir') {
      API.versions.open('');
      return;
    }
    if (fix.act === 'showLog') {
      if (closeModal) closeModal();
      const logs = (PCL.state.logs || []).join('\n') || '暂无日志：启动一次游戏后会在这里显示输出。';
      PCL.modal({
        title: '运行日志',
        width: 720,
        body: `<pre style="font:12px/1.7 'Cascadia Mono',Consolas,monospace;white-space:pre-wrap;word-break:break-all;background:#f6f9fc;border:1px solid var(--line);border-radius:6px;padding:12px;max-height:420px;overflow:auto;user-select:text">${esc(logs)}</pre>`,
        footer: '<button class="btn primary" data-close>关闭</button>',
      });
    }
  }

  function open() {
    let wrapRef = null;
    const modal = PCL.modal({
      title: '全面检查',
      width: 680,
      body: `<div class="dg-shell">
        <div id="dgHero"></div>
        <div class="dg-body" id="dgBody"></div>
        <div class="dg-report-note">反馈问题时可直接复制或导出本页结果：会自动附带最近 5000 行脱敏启动器日志（含轮转历史），令牌、API Key、密码等不会出现在报告中。不确定是否包含敏感信息时，可先“预览报告…”确认内容。</div>
        <div class="dg-footer">
          <span class="dg-time" id="dgTime">准备中</span>
          <button class="btn" id="dgPreview" disabled>预览报告…</button>
          <button class="btn" id="dgCopy" disabled>复制反馈信息</button>
          <button class="btn" id="dgExport" disabled>导出报告…</button>
          <button class="btn" data-dg-recheck>重新检查</button>
          <button class="btn primary" data-close>关闭</button>
        </div>
      </div>`,
      onMount: (wrap, close) => {
        wrapRef = wrap;
        closeModal = close;
        wrap.addEventListener('click', (e) => {
          const previewBtn = e.target.closest('#dgPreview');
          if (previewBtn) { previewAction(wrap); return; }
          const copyBtn = e.target.closest('#dgCopy');
          if (copyBtn) { reportAction('copy', wrap); return; }
          const exportBtn = e.target.closest('#dgExport');
          if (exportBtn) { reportAction('export', wrap); return; }
          const re = e.target.closest('[data-dg-recheck]');
          if (re) { if (!reportBusy) run(wrap); return; }
          const btn = e.target.closest('[data-dg-fix]');
          if (!btn || !lastResult) return;
          const check = lastResult.checks.find((c) => c.id === btn.dataset.dgFix);
          applyFix(check && check.fix, wrap);
        });
        run(wrap);
      },
    });
    return { modal, wrap: wrapRef };
  }

  PCL.diagnostics = { open, run: () => run(document.querySelector('.dg-shell') || document), previewReport, showPreview };
})();
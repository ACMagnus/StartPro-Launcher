/* ============================ 更多 ============================ */
(function () {
  const P = (window.PCLPages = window.PCLPages || {});
  const API = window.API;

  const GUIDES = [
    {
      key: 'minecraft',
      icon: 'box',
      tone: 'grass',
      title: 'Minecraft 新手指南',
      desc: '适用于 Minecraft 新玩家，从安装到进入世界',
      body: '1. 在「下载」页选择版本并点击安装，启动器会自动补齐依赖与资源文件。\n2. 回到「启动」页，添加账号（正版或离线）后点「启动游戏」。\n3. 首次进入世界建议选择「生存模式」，并记住地图种子。',
    },
    {
      key: 'pack',
      icon: 'package',
      tone: 'pack',
      title: '整合包制作指南',
      desc: '介绍整合包的制作方法与 StartPro 相关功能',
      body: '1. 安装一个基础版本（推荐 Fabric 或 Forge）。\n2. 在「下载 → Mod」安装需要的 Mod，并在版本目录的 config 中调整配置。\n3. 在版本设置页的「导出」页导出 ZIP，即可分享给其他人。',
    },
    {
      key: 'resource',
      icon: 'image',
      tone: 'stone',
      title: '资源安装指南',
      desc: '介绍资源包、光影、数据包等的安装',
      body: '资源包放到 .minecraft/resourcepacks，光影放到 shaderpacks。\n在游戏中打开「选项 → 资源包」或安装 Iris 后选择光影即可。',
    },
  ];

  const FAQ = [
    ['游戏崩溃 / 无法启动怎么办？', '先看「更多 → 百宝箱 → 运行日志」里的最后几行；多数是 Java 版本不匹配或 Mod 冲突。'],
    ['如何更换 Java？', '设置 → 游戏 → 游戏 Java，可自动搜索或一键安装 Temurin JDK。'],
    ['下载速度慢？', '设置 → 启动器 → 下载源，切换为 BMCLAPI 镜像。'],
  ];

  P.more = {
    sidebar: true,
    render(state) {
      const pd = state.pageData;
      const tab = pd.moreTab || 'help';
      const q = (pd.helpQuery || '').trim().toLowerCase();
      const info = pd.appInfo || {};
      const logs = state.logs || [];

      const side = [
        ['help', '帮助', 'help'],
        ['feedback', '反馈', 'alert'],
        ['saves', '存档管理', 'save'],
        ['shots', '截图管理', 'image'],
        ['servers', '服务器列表', 'globe'],
        ['toolbox', '百宝箱', 'box'],
        ['about', '关于与鸣谢', 'info'],
      ]
        .map(
          ([id, label, icon]) =>
            `<div class="item ${tab === id ? 'active' : ''}" data-mtab="${id}">${Icons[icon]}<span>${label}</span></div>`
        )
        .join('');

      const matches = (t, d) => !q || (t + ' ' + d).toLowerCase().includes(q);
      const guideRows = GUIDES.filter((g) => matches(g.title, g.desc))
        .map(
          (g) => `<div class="help-row" data-guide="${g.key}">
            <span class="help-ico ${g.tone}">${Icons[g.icon]}</span>
            <div class="help-main"><div class="help-title">${g.title}</div><div class="help-desc">${g.desc}</div></div>
            <span class="help-go">${Icons.chevron}</span>
          </div>`
        )
        .join('');
      const faqRows = FAQ.filter(([t, d]) => matches(t, d))
        .map(
          ([t, d], i) => `<div class="help-row" data-faq="${i}">
            <span class="help-ico faq">?</span>
            <div class="help-main"><div class="help-title">${PCL.esc(t)}</div><div class="help-desc">${PCL.esc(d)}</div></div>
          </div>`
        )
        .join('');

      let body = '';
      if (tab === 'help') {
        body = `
          <div class="ai-banner" data-ai-open>
            <span class="ai-banner-ico">SPL</span>
            <div class="ai-banner-main">
              <div class="ai-banner-title">SPL 小助手 <em>本地 · 不联网</em></div>
              <div class="ai-banner-sub">安装、Java、Mod、登录、报错，直接问它</div>
            </div>
            <button class="btn primary">问 SPL</button>
          </div>
          <div class="help-search"><span class="hs-ico">${Icons.search}</span>
            <input id="helpSearch" placeholder="搜索帮助" value="${PCL.esc(pd.helpQuery || '')}" />
          </div>
          <div class="card more-card">
            <div class="card-title">指南 <span class="sub" style="margin-left:7px">${GUIDES.length} 篇</span><span class="more-chev">${Icons.chevron}</span></div>
            ${guideRows || '<div class="empty" style="padding:24px 0">没有匹配的指南</div>'}
          </div>
          <div class="card more-card mt-10">
            <div class="card-title">常见问题 <span class="sub" style="margin-left:7px">${FAQ.length} 条</span></div>
            ${faqRows || '<div class="empty" style="padding:24px 0">没有匹配的条目</div>'}
          </div>
          <div class="card more-card mt-10">
            <div class="card-title">Minecraft</div>
            <div class="help-row" data-guide="minecraft">
              <span class="help-ico grass">${Icons.box}</span>
              <div class="help-main"><div class="help-title">版本与安装</div><div class="help-desc">查看已安装版本、安装新版本与导入整合包</div></div>
              <span class="help-go">${Icons.chevron}</span>
            </div>
          </div>`;
      } else if (tab === 'feedback') {
        body = `
          <div class="card more-card">
            <div class="card-title">问题反馈 <span class="sub" style="margin-left:7px">自动附带脱敏诊断与日志</span></div>
            <div class="fb-intro">遇到启动失败、界面异常或有改进建议？复制或导出反馈信息后，到 GitHub Issues 描述问题并粘贴/附上报告，能更快定位原因。</div>
            <div class="fb-actions">
              <button class="btn" data-fb-act="preview">${Icons.doc}<span class="fb-btn-text">预览报告…</span></button>
              <button class="btn primary" data-fb-act="copy">${Icons.copy}<span class="fb-btn-text">复制反馈信息</span></button>
              <button class="btn" data-fb-act="export">${Icons.doc}<span class="fb-btn-text">导出反馈报告…</span></button>
              <button class="btn" data-fb-act="issues">${Icons.link}<span class="fb-btn-text">打开 GitHub Issues</span></button>
            </div>
            <div class="fb-note" id="fbNote">报告会自动运行全面检查并附带最多 5000 行启动器日志（含轮转历史），令牌、API Key、密码、Cookie 与本机用户目录、游戏目录、配置目录、Java 路径会自动脱敏，其他未识别的绝对路径统一替换为 <本地路径>；不确定内容时建议先点“预览报告…”确认，再复制或导出（长日志预览默认折叠，复制/导出保持完整快照）。</div>
          </div>
          <div class="card more-card mt-10">
            <div class="card-title">先自查</div>
            <div class="help-row" style="cursor:pointer" data-fb-act="diagnose">
              <span class="help-ico stone">${Icons.shield}</span>
              <div class="help-main"><div class="help-title">运行全面检查</div><div class="help-desc">检查 Java、版本文件、网络、内存与账号，并在结果页直接复制或导出反馈报告</div></div>
              <span class="help-go">${Icons.chevron}</span>
            </div>
            <div class="help-row" style="cursor:pointer" data-fb-act="launcherLog">
              <span class="help-ico faq">${Icons.log}</span>
              <div class="help-main"><div class="help-title">查看启动器日志</div><div class="help-desc">查看最近日志、按文件筛选并复制具体报错</div></div>
              <span class="help-go">${Icons.chevron}</span>
            </div>
          </div>`;
      } else if (tab === 'about') {
        body = `
          <div class="card more-card">
            <div class="card-title">关于</div>
            <div style="margin-bottom:12px;padding:12px 14px;border:1px solid #d8e6fa;border-radius:6px;background:#f5f9ff">
              <div style="font-size:13px;font-weight:700;color:#1f5fa8">特别鸣谢 · Plain Craft Launcher 2</div>
              <div class="tiny muted mt-6" style="line-height:1.8">
                版本选择页的页面结构、版本分组规则、文件夹菜单与交互细节参考自 PCL2 公开源码；PCL2 作者为龙腾猫跃（LTCat）。
              </div>
              <div style="display:flex;gap:8px;margin-top:9px">
                <button class="btn small outline" data-open-url="https://github.com/Meloong-Git/PCL">PCL2 项目</button>
                <button class="btn small outline" data-open-url="https://meloong.com/afd/a/LTCat">赞助龙腾猫跃</button>
              </div>
            </div>
            <div class="kv">
              <span class="k">启动器</span><span class="v">StartPro Launcher（SPL）· Minecraft 启动器 v${PCL.esc(info.version || '1.0.0')}</span>
              <span class="k">作者</span><span class="v">竹下一刀魂</span>
              <span class="k">运行环境</span><span class="v">${PCL.esc(info.platform || '')} · Electron ${PCL.esc(info.electron || '-')}</span>
              <span class="k">配置目录</span><span class="v ellipsis">${PCL.esc(info.userData || '')}</span>
              <span class="k">物理内存</span><span class="v">${info.totalMem ? (info.totalMem / 1024).toFixed(1) + ' GB' : '—'}</span>
            </div>
            <div class="tiny muted mt-12" style="line-height:1.9">
              StartPro 是第三方独立实现，不是 PCL2 官方版本，与龙腾猫跃及 PCL2 官方无隶属关系。<br/>
              界面布局、分组规则与交互逻辑参考自 Plain Craft Launcher 2 的公开源码；PCL2 版权归龙腾猫跃所有，按《PCL 分发有限许可》发布，许可与署名说明见项目根目录 THIRD_PARTY_NOTICES.md。<br/>
              Minecraft 是 Mojang Studios 的商标，本项目与 Mojang 无关联，请使用正版游戏。
            </div>
          </div>
          <div class="card more-card mt-10">
            <div class="card-title">鸣谢</div>
            <div class="help-row" style="cursor:pointer" data-open-url="https://github.com/Meloong-Git/PCL"><span class="help-ico grass">${Icons.star}</span><div class="help-main"><div class="help-title">龙腾猫跃 · Plain Craft Launcher 2</div><div class="help-desc">PCL2 作者；版本选择页的结构、分组与交互参考来源</div></div><span class="help-go">${Icons.link || Icons.chevron}</span></div>
            <div class="help-row" style="cursor:pointer" data-open-url="https://meloong.com/afd/a/LTCat"><span class="help-ico faq">¥</span><div class="help-main"><div class="help-title">赞助 PCL2 作者</div><div class="help-desc">如果 PCL2 帮到了你，可以通过爱发电支持龙腾猫跃</div></div><span class="help-go">${Icons.link || Icons.chevron}</span></div>
            <div class="help-row"><span class="help-ico stone">${Icons.box}</span><div class="help-main"><div class="help-title">Mojang Studios</div><div class="help-desc">Minecraft 与官方版本清单</div></div></div>
          </div>`;
      } else if (tab === 'saves') {
        body = renderSaves(pd);
      } else if (tab === 'shots') {
        body = renderShots(pd);
      } else if (tab === 'servers') {
        body = renderServers(pd);
      } else {
        body = `
          <div class="more-grid">
            <div class="more-tile" data-act="goSaves"><div class="mt-icon">${Icons.save}</div><div><div class="mt-title">存档管理</div><div class="mt-desc">备份、还原与导入单人世界</div></div></div>
            <div class="more-tile" data-act="goShots"><div class="mt-icon">${Icons.image}</div><div><div class="mt-title">截图管理</div><div class="mt-desc">缩略图浏览、大图预览与清理</div></div></div>
            <div class="more-tile" data-act="goServers"><div class="mt-icon">${Icons.globe}</div><div><div class="mt-title">服务器列表</div><div class="mt-desc">管理 servers.dat，测试延迟与人数</div></div></div>
            <div class="more-tile" data-act="crash"><div class="mt-icon">${Icons.alert}</div><div><div class="mt-title">崩溃分析</div><div class="mt-desc">读取 crash-report / latest.log 并给出排查建议</div></div></div>
            <div class="more-tile" data-act="update"><div class="mt-icon">${Icons.refresh || Icons.download}</div><div><div class="mt-title">检查更新</div><div class="mt-desc">从更新清单获取新版本并下载</div></div></div>
            <div class="more-tile diagnose" data-act="diagnose"><div class="mt-icon">${Icons.shield}</div><div><div class="mt-title">全面检查</div><div class="mt-desc">Java、版本文件、网络、内存、账号一次查完</div></div></div>
            <div class="more-tile" data-act="openDir"><div class="mt-icon">${Icons.folder}</div><div><div class="mt-title">打开游戏目录</div><div class="mt-desc">${PCL.esc(state.settings.gameDir || '')}</div></div></div>
            <div class="more-tile" data-act="openVersions"><div class="mt-icon">${Icons.box}</div><div><div class="mt-title">版本文件夹</div><div class="mt-desc">查看全部已安装版本</div></div></div>
            <div class="more-tile" data-act="cleaner"><div class="mt-icon">${Icons.trash}</div><div><div class="mt-title">空间清理</div><div class="mt-desc">清理游戏日志、崩溃报告与启动器回收站</div></div></div>
            <div class="more-tile" data-act="preview"><div class="mt-icon">${Icons.cpu}</div><div><div class="mt-title">启动参数预览</div><div class="mt-desc">检查 classpath 与 JVM 参数</div></div></div>
            <div class="more-tile" data-act="launcherLog"><div class="mt-icon">${Icons.log}</div><div><div class="mt-title">启动器日志</div><div class="mt-desc">查看最近日志、筛选异常并复制或导出</div></div></div>
            <div class="more-tile" data-act="log"><div class="mt-icon">${Icons.log}</div><div><div class="mt-title">运行日志</div><div class="mt-desc">最近 ${logs.length} 行游戏输出</div></div></div>
            <div class="more-tile" data-act="config"><div class="mt-icon">${Icons.sliders}</div><div><div class="mt-title">当前配置</div><div class="mt-desc">以 JSON 查看全部设置</div></div></div>
            <div class="more-tile" data-act="links"><div class="mt-icon">${Icons.link}</div><div><div class="mt-title">相关链接</div><div class="mt-desc">PCL2 参考站、Modrinth、Minecraft</div></div></div>
          </div>`;
      }

      return `<div class="sidebar">${side}</div><div class="grow" style="overflow-y:auto">${body}</div>`;
    },

    mount(root, state) {
      const pd = state.pageData;
      PCL.$$('[data-mtab]', root).forEach((el) =>
        el.addEventListener('click', () => {
          pd.moreTab = el.dataset.mtab;
          PCL.render();
        })
      );

      if (!pd.appInfo) {
        API.appInfo().then((i) => {
          pd.appInfo = i;
          if (state.page === 'more') PCL.render();
        });
      }

      const search = PCL.$('#helpSearch', root);
      if (search) {
        let timer = null;
        search.addEventListener('input', () => {
          pd.helpQuery = search.value;
          clearTimeout(timer);
          timer = setTimeout(() => {
            PCL.render().then(() => {
              const s = PCL.$('#helpSearch');
              if (s) {
                s.focus();
                s.setSelectionRange(s.value.length, s.value.length);
              }
            });
          }, 240);
        });
      }

      PCL.$$('[data-ai-open]', root).forEach((el) =>
        el.addEventListener('click', () => PCL.assistant && PCL.assistant.open())
      );

      PCL.$$('[data-open-url]', root).forEach((el) =>
        el.addEventListener('click', (e) => {
          e.preventDefault();
          PCL.openExternal(el.dataset.openUrl, '打开链接');
        })
      );

      PCL.$$('[data-guide]', root).forEach((el) =>
        el.addEventListener('click', () => {
          const g = GUIDES.find((x) => x.key === el.dataset.guide);
          if (g)
            PCL.modal({
              key: `guide:${g.key}`,
              title: g.title,
              width: 560,
              body: `<div style="font-size:13px;line-height:1.95;white-space:pre-wrap">${PCL.esc(g.body)}</div>`,
              footer: '<button class="btn primary" data-close>知道了</button>',
            });
        })
      );

      PCL.$$('[data-faq]', root).forEach((el) =>
        el.addEventListener('click', () => {
          const [t, d] = FAQ[Number(el.dataset.faq)];
          PCL.modal({
            key: `faq:${el.dataset.faq}`,
            title: t,
            width: 520,
            body: `<div style="font-size:13px;line-height:1.9">${PCL.esc(d)}</div>`,
            footer: '<button class="btn primary" data-close>知道了</button>',
          });
        })
      );

      PCL.$$('[data-act]', root).forEach((tile) =>
        tile.addEventListener('click', () => {
          const act = tile.dataset.act;
          if (act === 'diagnose') PCL.diagnostics.open();
          else if (act === 'update') checkUpdate();
          else if (act === 'crash') analyzeCrash();
          else if (act === 'cleaner') openCleaner();
          else if (act === 'openDir' || act === 'openVersions') PCL.openDir(act === 'openDir' ? '打开游戏目录' : '打开 versions 目录', () => API.versions.open(''));
          else if (act === 'preview') preview();
          else if (act === 'launcherLog') showLauncherLog();
          else if (act === 'log') showLog(state);
          else if (act === 'config') showConfig(state);
          else if (act === 'links') showLinks();
          else if (act === 'goSaves') { pd.moreTab = 'saves'; PCL.render(); }
          else if (act === 'goShots') { pd.moreTab = 'shots'; PCL.render(); }
          else if (act === 'goServers') { pd.moreTab = 'servers'; PCL.render(); }
        })
      );

      PCL.$$('[data-fb-act]', root).forEach((el) =>
        el.addEventListener('click', () => handleFeedbackAction(el.dataset.fbAct, el))
      );

      const tab = pd.moreTab || 'help';
      if (tab === 'saves') mountSaves(root, state);
      else if (tab === 'shots') mountShots(root, state);
      else if (tab === 'servers') mountServers(root, state);
    },
  };

/* ==================== 存档管理 / 截图管理 / 服务器列表 ==================== */
  const safeErr = (e, fallback) => {
    let m = (e && e.message) || '';
    const i = m.lastIndexOf('Error: ');
    if (i >= 0) m = m.slice(i + 7);
    m = m.trim();
    return m || fallback || '操作失败';
  };

  const shortTime = (ts) => {
    if (!ts) return '未知时间';
    const d = new Date(ts);
    if (isNaN(d)) return String(ts);
    const now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const md = `${pad(d.getMonth() + 1)}-${pad(d.getDate())} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
    return d.getFullYear() === now.getFullYear() ? md : `${d.getFullYear()}-${md}`;
  };

  const loadingCard = (text) =>
    `<div class="card more-card"><div class="feature-loading"><span class="spinner"></span><span>${PCL.esc(text)}</span></div></div>`;
  const errorCard = (text, retryAttr) =>
    `<div class="card more-card"><div class="feature-empty"><div class="fe-ico err">${Icons.alert}</div><div class="fe-title">读取失败</div><div class="fe-desc">${PCL.esc(text)}</div><div class="mt-10"><button class="btn small" ${retryAttr}>重试</button></div></div></div>`;
  const emptyCard = (icon, title, desc, actionHtml = '') =>
    `<div class="card more-card"><div class="feature-empty"><div class="fe-ico">${Icons[icon]}</div><div class="fe-title">${PCL.esc(title)}</div><div class="fe-desc">${PCL.esc(desc)}</div>${actionHtml ? `<div class="mt-10">${actionHtml}</div>` : ''}</div></div>`;
  const headBar = (title, desc, actions = '') =>
    `<div class="tool-head"><div class="tool-head-main"><div class="tool-title">${PCL.esc(title)}</div><div class="tool-sub">${PCL.esc(desc)}</div></div><div class="tool-actions">${actions}</div></div>`;

  /* ------------------------------ 存档管理 ------------------------------ */
  // 导入、备份、还原与两种删除都会写入游戏目录或备份目录：共用页面级互斥，
  // 重绘/切页签后仍保持禁用，避免并发搬移同一存档或同时生成多条备份。
  const savesBusyState = (pd) => ({
    any: !!(pd.savesImportBusy || pd.savesBackupBusy || pd.savesRestoreBusy || pd.savesDeleteWorldBusy || pd.savesDeleteBackupBusy),
    importBusy: !!pd.savesImportBusy,
    backupBusy: !!pd.savesBackupBusy,
    backupDir: String(pd.savesBackupDir || ''),
    restoreBusy: String(pd.savesRestoreBusy || ''),
    deleteWorldBusy: String(pd.savesDeleteWorldBusy || ''),
    deleteBackupBusy: String(pd.savesDeleteBackupBusy || ''),
  });

  function syncSavesBusyUi(root, pd) {
    const st = savesBusyState(pd);
    const importBtn = PCL.$('[data-sv="import"]', root);
    if (importBtn) {
      importBtn.disabled = st.any;
      importBtn.innerHTML = st.importBusy ? '选择文件…' : `${Icons.download}导入存档`;
    }
    PCL.$$('[data-sv-act="backup"]', root).forEach((b) => {
      b.disabled = st.any;
      b.innerHTML = st.backupBusy && st.backupDir === String(b.dataset.dir || '') ? '备份中…' : `${Icons.save}备份`;
    });
    PCL.$$('[data-sv-act="del"]', root).forEach((b) => {
      b.disabled = st.any;
      b.innerHTML = st.deleteWorldBusy && st.deleteWorldBusy === String(b.dataset.dir || '') ? '删除中…' : '删除';
    });
    PCL.$$('[data-sv-act="restore"]', root).forEach((b) => {
      b.disabled = st.any;
      b.innerHTML = st.restoreBusy && st.restoreBusy === String(b.dataset.file || '') ? '还原中…' : `${Icons.refresh}还原`;
    });
    PCL.$$('[data-sv-act="bkdel"]', root).forEach((b) => {
      b.disabled = st.any;
      b.innerHTML = st.deleteBackupBusy && st.deleteBackupBusy === String(b.dataset.file || '') ? '删除中…' : '删除';
    });
  }

  function renderSaves(pd) {
    const sub = pd.svTab || 'worlds';
    const d = pd.savesData;
    const busyState = savesBusyState(pd);
    const busy = busyState.any;
    const importBusy = busyState.importBusy;
    const backupBusy = busyState.backupBusy;
    const backupDir = busyState.backupDir;
    const restoreBusy = busyState.restoreBusy;
    const deleteWorldBusy = busyState.deleteWorldBusy;
    const deleteBackupBusy = busyState.deleteBackupBusy;
    const head = headBar(
      '存档管理',
      '备份、还原与导入单人世界。备份会打包整个存档目录，还原时作为新世界导入，不覆盖现有存档',
      `<button class="btn small" data-sv="openBackup">${Icons.folder}备份目录</button>
       <button class="btn small primary" data-sv="import" ${busy ? 'disabled' : ''}>${importBusy ? '选择文件…' : `${Icons.download}导入存档`}</button>
       <button class="btn small" data-sv="refresh" title="刷新">${Icons.refresh}</button>`
    );
    const count = d && d.items ? d.items.length : 0;
    const bkCount = d && d.backups ? d.backups.length : 0;
    const tabs = `<div class="sub-tabs">
      <button class="sub-tab ${sub === 'worlds' ? 'on' : ''}" data-svtab="worlds">世界<span class="sub-num">${count}</span></button>
      <button class="sub-tab ${sub === 'backups' ? 'on' : ''}" data-svtab="backups">备份<span class="sub-num">${bkCount}</span></button>
    </div>`;

    let inner = '';
    if (!d || d.loading) {
      inner = loadingCard('正在读取存档列表…');
    } else if (d.error) {
      inner = errorCard(d.error, 'data-sv="refresh"');
    } else if (sub === 'worlds') {
      if (!d.items.length) {
        inner = emptyCard('box', '还没有存档', '进入单人游戏创建一个世界后，它会出现在这里。也可以点右上角「导入存档」导入别人的世界。');
      } else {
        inner = `<div class="card more-card sv-card">${d.items
          .map((w) => {
            const iconHtml = w.icon
              ? `<img src="${w.icon}" alt="" draggable="false">`
              : `<span class="sv-icon-ph">${Icons.box}</span>`;
            const modeCls = `mode-${Number(w.gameType) || 0}`;
            const tags = [
              `<span class="tag sv-mode ${modeCls}">${PCL.esc(w.gameTypeLabel || '生存模式')}</span>`,
              w.versionName ? `<span class="tag sv-ver">${PCL.esc(w.versionName)}</span>` : '',
              w.scope === 'version'
                ? `<span class="tag sv-iso" title="${PCL.esc('该存档从属于版本 ' + (w.versionId || ''))}">版本隔离 · ${PCL.esc(w.versionId || '')}</span>`
                : '',
            ]
              .filter(Boolean)
              .join('');
            return `<div class="sv-row">
              <div class="sv-icon">${iconHtml}</div>
              <div class="sv-main">
                <div class="sv-name"><span class="ellipsis">${PCL.esc(w.name)}</span>${tags}</div>
                <div class="sv-sub"><span class="ellipsis">${PCL.esc(w.folder)}</span><span>${PCL.fmtSize(w.size)}</span><span title="${PCL.esc(new Date(w.lastPlayed || w.mtime || 0).toLocaleString('zh-CN'))}">最后游玩 ${shortTime(w.lastPlayed || w.mtime)}</span></div>
              </div>
              <div class="sv-actions">
                <button class="btn small primary" data-sv-act="backup" data-dir="${PCL.esc(w.dir)}" ${busy ? 'disabled' : ''}>${backupBusy && backupDir === String(w.dir) ? '备份中…' : `${Icons.save}备份`}</button>
                <button class="btn small" data-sv-act="open" data-dir="${PCL.esc(w.dir)}">打开</button>
                <button class="btn small danger-ghost" data-sv-act="del" data-dir="${PCL.esc(w.dir)}" data-alias="${w.isAlias ? '1' : '0'}" ${busy ? 'disabled' : ''}>${deleteWorldBusy && deleteWorldBusy === String(w.dir) ? '删除中…' : '删除'}</button>
              </div>
            </div>`;
          })
          .join('')}</div>
          <div class="tiny muted mt-8" style="padding:0 4px">删除会把存档移到系统回收站（系统回收站不可用时移到游戏目录的 .spl-trash），误删可以手动找回。</div>`;
      }
    } else if (!d.backups.length) {
      inner = emptyCard('save', '还没有备份', '在世界列表里点某个存档右侧的「备份」，就会在这里生成一份完整的 zip 备份。');
    } else {
      inner = `<div class="card more-card sv-card">${d.backups
        .map(
          (b) => `<div class="sv-row">
            <div class="sv-icon bk"><span class="sv-icon-ph">${Icons.save}</span></div>
            <div class="sv-main">
              <div class="sv-name"><span class="ellipsis">${PCL.esc(b.name)}</span><span class="tag sv-bk">备份包</span></div>
              <div class="sv-sub"><span>${PCL.fmtSize(b.size)}</span><span title="${PCL.esc(new Date(b.createdAt || b.mtime || 0).toLocaleString('zh-CN'))}">${shortTime(b.createdAt || b.mtime)}</span><span class="ellipsis" title="${PCL.esc(b.file || '')}">${PCL.esc(b.file || '')}</span></div>
            </div>
            <div class="sv-actions">
              <button class="btn small primary" data-sv-act="restore" data-file="${PCL.esc(b.file)}" ${busy ? 'disabled' : ''}>${restoreBusy === String(b.file) ? '还原中…' : `${Icons.refresh}还原`}</button>
              <button class="btn small" data-sv-act="bkopen" data-file="${PCL.esc(b.file)}">位置</button>
              <button class="btn small danger-ghost" data-sv-act="bkdel" data-file="${PCL.esc(b.file)}" ${busy ? 'disabled' : ''}>${deleteBackupBusy && deleteBackupBusy === String(b.file) ? '删除中…' : '删除'}</button>
            </div>
          </div>`
        )
        .join('')}</div>
        <div class="tiny muted mt-8" style="padding:0 4px">还原会新建一个世界，不会覆盖现有存档；备份文件默认保存在游戏目录的 backups/saves 下。</div>`;
    }
    return head + tabs + inner;
  }

  const onSavesPage = (state) =>
    state.page === 'more' && (state.pageData.moreTab || 'help') === 'saves';
  const onShotsPage = (state) =>
    state.page === 'more' && (state.pageData.moreTab || 'help') === 'shots';
  const onServersPage = (state) =>
    state.page === 'more' && (state.pageData.moreTab || 'help') === 'servers';

  async function loadSaves(state, silent = false) {
    const pd = state.pageData;
    if (pd._savesLoading) {
      // 加载期间的新请求不能静默丢弃：合并为当前加载结束后的一次补刷新，并让调用方等待补刷新完成
      pd._savesPendingSilent = pd._savesPendingSilent === undefined ? silent : pd._savesPendingSilent && silent;
      return new Promise((resolve) => {
        if (!pd._savesPendingWaiters) pd._savesPendingWaiters = [];
        pd._savesPendingWaiters.push(resolve);
      });
    }
    pd._savesLoading = true;
    const gen = (pd._savesGen || 0) + 1;
    pd._savesGen = gen;
    const gameDir = String((state.settings && state.settings.gameDir) || '');
    if (!silent) {
      pd.savesData = { loading: true, items: [], backups: [], gameDir };
      if (onSavesPage(state)) PCL.render();
    }
    try {
      const [items, backups] = await Promise.all([API.saves.list(), API.saves.backups()]);
      if (pd._savesGen !== gen) return;
      pd.savesData = { items: items || [], backups: backups || [], gameDir, loading: false };
    } catch (e) {
      if (pd._savesGen !== gen) return;
      pd.savesData = { items: [], backups: [], error: safeErr(e, '读取存档失败'), gameDir, loading: false };
    } finally {
      if (pd._savesGen === gen) pd._savesLoading = false;
    }
    if (onSavesPage(state)) PCL.render();
    if (pd._savesPendingSilent !== undefined) {
      const nextSilent = pd._savesPendingSilent;
      const waiters = pd._savesPendingWaiters || [];
      pd._savesPendingSilent = undefined;
      pd._savesPendingWaiters = [];
      try {
        await loadSaves(state, nextSilent);
      } finally {
        waiters.forEach((done) => done());
      }
    }
  }

  function mountSaves(root, state) {
    const pd = state.pageData;
    const curDir = String((state.settings && state.settings.gameDir) || '');
    if (!pd.savesData) loadSaves(state);
    else if (!pd.savesData.loading && !pd._savesLoading && !pd.savesData.error && pd.savesData.gameDir !== curDir) loadSaves(state);

    PCL.$$('[data-svtab]', root).forEach((btn) =>
      btn.addEventListener('click', () => {
        pd.svTab = btn.dataset.svtab;
        PCL.render();
      })
    );

    PCL.$$('[data-sv]', root).forEach((btn) =>
      btn.addEventListener('click', async () => {
        const act = btn.dataset.sv;
        if (act === 'refresh') {
          loadSaves(state);
        } else if (act === 'openBackup') {
          PCL.openDir('打开备份目录', () => API.saves.openBackupDir());
        } else if (act === 'import') {
          if (savesBusyState(pd).any) return;
          pd.savesImportBusy = true;
          syncSavesBusyUi(root, pd);
          let refreshed = false;
          try {
            const r = await API.saves.import();
            if (r && r.canceled) return;
            if (r && r.ok === false) throw new Error(r.error || '导入失败');
            pd.savesImportBusy = false;
            if (root.isConnected) syncSavesBusyUi(root, pd);
            PCL.toast(`已导入存档「${(r && r.name) || '未命名'}」`, 'success', 3600);
            refreshed = true;
            await loadSaves(state, true);
          } catch (e) {
            pd.savesImportBusy = false;
            PCL.toast(safeErr(e, '导入失败'), 'error', 5200);
          } finally {
            pd.savesImportBusy = false;
            if (root.isConnected) {
              syncSavesBusyUi(root, pd);
            } else if (!refreshed && onSavesPage(state)) {
              // 选择文件或导入期间发生过重绘/切换页签：按清空后的互斥状态重建入口
              await PCL.render();
            }
          }
        }
      })
    );

    PCL.$$('[data-sv-act]', root).forEach((btn) =>
      btn.addEventListener('click', async () => {
        const act = btn.dataset.svAct;
        const dir = btn.dataset.dir || '';
        const file = btn.dataset.file || '';
        const isAlias = btn.dataset.alias === '1';
        if (act === 'backup') {
          // 备份包按时间戳命名且会写 backups/saves：与导入/还原/删除共用页面级互斥，重绘后仍保持禁用
          if (savesBusyState(pd).any) return;
          pd.savesBackupBusy = true;
          pd.savesBackupDir = dir;
          syncSavesBusyUi(root, pd);
          let refreshed = false;
          try {
            const r = await API.saves.backup(dir);
            if (r && r.ok === false) throw new Error(r.error || '备份失败');
            pd.savesBackupBusy = false;
            pd.savesBackupDir = '';
            if (root.isConnected) syncSavesBusyUi(root, pd);
            PCL.toast(`已备份：${(r && r.name) || ''}`, 'success', 3600);
            refreshed = true;
            await loadSaves(state, true);
          } catch (e) {
            pd.savesBackupBusy = false;
            pd.savesBackupDir = '';
            PCL.toast(safeErr(e, '备份失败'), 'error', 5200);
            if (root.isConnected) {
              syncSavesBusyUi(root, pd);
            } else if (!refreshed && onSavesPage(state)) {
              await PCL.render();
            }
          }
        } else if (act === 'open') {
          PCL.openDir('打开存档', () => API.saves.open(dir));
        } else if (act === 'del') {
          if (savesBusyState(pd).any) return;
          const delTip = isAlias
            ? '该存档是软链接别名，删除会把它指向的真实存档移入回收站，并移除这个别名。确定删除吗？'
            : '删除后存档会被移到系统回收站，可以从回收站还原。确定删除吗？';
          PCL.confirm('删除存档', delTip, async () => {
            if (savesBusyState(pd).any) return;
            pd.savesDeleteWorldBusy = dir;
            syncSavesBusyUi(root, pd);
            let refreshed = false;
            try {
              const r = await API.saves.remove(dir);
              if (r && r.ok === false) throw new Error(r.error || '删除失败');
              if (r && r.aliasRemoved === false) {
                PCL.toast(`存档已移到回收站，但移除软链接别名失败：${r.aliasError || '请手动删除残留别名'}`, 'error', 5200);
              } else if (r && r.isAlias) {
                PCL.toast('存档已移到回收站，并已移除软链接别名', 'success', 3600);
              } else {
                PCL.toast(r && r.trashed === false ? '系统回收站不可用，已移到本地回收站 .spl-trash' : '存档已移到回收站', 'success', 3600);
              }
              pd.savesDeleteWorldBusy = '';
              if (root.isConnected) syncSavesBusyUi(root, pd);
              refreshed = true;
              await loadSaves(state, true);
            } catch (e) {
              pd.savesDeleteWorldBusy = '';
              PCL.toast(safeErr(e, '删除失败'), 'error', 5200);
            } finally {
              pd.savesDeleteWorldBusy = '';
              if (root.isConnected) {
                syncSavesBusyUi(root, pd);
              } else if (!refreshed && onSavesPage(state)) {
                await PCL.render();
              }
            }
          }, '删除', `confirm:delete-save:${dir}`);
        } else if (act === 'restore') {
          if (savesBusyState(pd).any) return;
          PCL.confirm('还原备份', '备份会作为一个新存档导入，不会覆盖现有世界。确定还原吗？', async () => {
            if (savesBusyState(pd).any) return;
            pd.savesRestoreBusy = file;
            // 禁用全部存档写入/还原/删除入口，重绘后也只允许一个还原任务
            syncSavesBusyUi(root, pd);
            let refreshed = false;
            try {
              const r = await API.saves.restore(file);
              if (r && r.ok === false) throw new Error(r.error || '还原失败');
              pd.savesRestoreBusy = '';
              if (root.isConnected) syncSavesBusyUi(root, pd);
              PCL.toast(`已还原为「${(r && r.name) || ''}」`, 'success', 3600);
              refreshed = true;
              await loadSaves(state, true);
            } catch (e) {
              pd.savesRestoreBusy = '';
              PCL.toast(safeErr(e, '还原失败'), 'error', 5200);
            } finally {
              pd.savesRestoreBusy = '';
              if (root.isConnected) {
                syncSavesBusyUi(root, pd);
              } else if (!refreshed && onSavesPage(state)) {
                await PCL.render();
              }
            }
          }, '还原', `confirm:restore-backup:${file}`);
        } else if (act === 'bkopen') {
          PCL.openDir('在文件夹中显示备份', () => API.saves.openBackup(file));
        } else if (act === 'bkdel') {
          if (savesBusyState(pd).any) return;
          PCL.confirm('删除备份', '备份文件会被移到系统回收站。确定删除吗？', async () => {
            if (savesBusyState(pd).any) return;
            pd.savesDeleteBackupBusy = file;
            syncSavesBusyUi(root, pd);
            let refreshed = false;
            try {
              const r = await API.saves.removeBackup(file);
              if (r && r.ok === false) throw new Error(r.error || '删除失败');
              pd.savesDeleteBackupBusy = '';
              if (root.isConnected) syncSavesBusyUi(root, pd);
              PCL.toast(r && r.trashed === false ? '系统回收站不可用，备份已移到 .spl-trash' : '备份已移到回收站', 'success', 3600);
              refreshed = true;
              await loadSaves(state, true);
            } catch (e) {
              pd.savesDeleteBackupBusy = '';
              PCL.toast(safeErr(e, '删除失败'), 'error', 5200);
            } finally {
              pd.savesDeleteBackupBusy = '';
              if (root.isConnected) {
                syncSavesBusyUi(root, pd);
              } else if (!refreshed && onSavesPage(state)) {
                await PCL.render();
              }
            }
          }, '删除', `confirm:delete-backup:${file}`);
        }
      })
    );
  }

  /* ------------------------------ 截图管理 ------------------------------ */
  function renderShots(pd) {
    const d = pd.shotsData;
    const deleteBusy = String(pd.shotDeleteBusy || '');
    const head = headBar(
      '截图管理',
      '游戏内按 F2 生成的截图会自动出现在这里，支持缩略图浏览与大图查看',
      `<button class="btn small" data-shot="openDir">${Icons.folder}截图目录</button>
       <button class="btn small" data-shot="refresh" title="刷新">${Icons.refresh}</button>`
    );
    let inner = '';
    if (!d || d.loading) {
      inner = loadingCard('正在扫描截图…');
    } else if (d.error) {
      inner = errorCard(d.error, 'data-shot="refresh"');
    } else if (!d.items.length) {
      inner = emptyCard(
        'image',
        '还没有截图',
        '进入游戏后按 F2 截图，图片会保存在对应版本的 screenshots 文件夹里，并显示在这里。',
        `<button class="btn small" data-shot="openDir">${Icons.folder}打开截图目录</button>`
      );
    } else {
      inner = `<div class="shot-grid">${d.items
        .map((s) => {
          const thumb = d.thumbs && d.thumbs[s.key];
          const thumbHtml = thumb
            ? `<img src="${thumb}" alt="" draggable="false"><span class="shot-zoom">查看大图</span>`
            : thumb === ''
            ? `<span class="shot-noprev">无法预览</span>`
            : `<span class="shot-loading-ico">${Icons.image}</span><span class="shot-zoom">查看大图</span>`;
          return `<div class="shot-card" data-shot-card="${PCL.esc(s.key)}">
            <button class="shot-thumb" data-shot-view="${PCL.esc(s.file)}" title="查看大图">${thumbHtml}</button>
            <div class="shot-info">
              <div class="shot-name ellipsis" title="${PCL.esc(s.name)}">${PCL.esc(s.name)}</div>
              <div class="shot-sub">
                <span>${PCL.fmtSize(s.size)}</span><span>${shortTime(s.mtime)}</span>
                ${s.scope === 'version' ? `<span class="tag sv-iso" title="${PCL.esc('版本 ' + (s.versionId || ''))}">${PCL.esc(s.versionId || '版本隔离')}</span>` : ''}
              </div>
            </div>
            <div class="shot-actions">
              <button class="btn small" data-shot-open="${PCL.esc(s.file)}">文件位置</button>
              <button class="btn small danger-ghost" data-shot-del="${PCL.esc(s.file)}" data-alias="${s.isAlias ? '1' : '0'}" ${deleteBusy ? 'disabled' : ''}>${deleteBusy === s.file ? '删除中…' : '删除'}</button>
            </div>
          </div>`;
        })
        .join('')}</div>
        <div class="tiny muted mt-8" style="padding:0 4px">共 ${d.items.length} 张截图 · 缩略图在本地生成，不上传任何内容。</div>`;
    }
    return head + inner;
  }

  async function loadShots(state, silent = false) {
    const pd = state.pageData;
    if (pd._shotsLoading) {
      // 加载期间的新请求不能静默丢弃：合并为当前加载结束后的一次补刷新，并让调用方等待补刷新完成
      pd._shotsPendingSilent = pd._shotsPendingSilent === undefined ? silent : pd._shotsPendingSilent && silent;
      return new Promise((resolve) => {
        if (!pd._shotsPendingWaiters) pd._shotsPendingWaiters = [];
        pd._shotsPendingWaiters.push(resolve);
      });
    }
    pd._shotsLoading = true;
    const gen = (pd._shotsGen || 0) + 1;
    pd._shotsGen = gen;
    const gameDir = String((state.settings && state.settings.gameDir) || '');
    const keepThumbs = () => {
      // 只继承已有结果（成功 dataUrl 或失败 ''）；进行中的 null 不能带进新列表，否则会永远不再请求
      const src = (pd.shotsData && pd.shotsData.gameDir === gameDir && pd.shotsData.thumbs) || {};
      const out = {};
      for (const key of Object.keys(src)) {
        if (typeof src[key] === 'string') out[key] = src[key];
      }
      return out;
    };
    if (!silent) {
      const oldThumbs = keepThumbs();
      pd.shotsData = { loading: true, items: [], thumbs: oldThumbs, gameDir };
      if (onShotsPage(state)) PCL.render();
    }
    try {
      const items = await API.screenshots.list();
      if (pd._shotsGen !== gen) return;
      const oldThumbs = keepThumbs();
      pd.shotsData = { items: items || [], thumbs: oldThumbs, gameDir, loading: false };
    } catch (e) {
      if (pd._shotsGen !== gen) return;
      pd.shotsData = { items: [], thumbs: {}, error: safeErr(e, '读取截图失败'), gameDir, loading: false };
    } finally {
      if (pd._shotsGen === gen) pd._shotsLoading = false;
    }
    if (onShotsPage(state)) PCL.render();
    pumpThumbs(state);
    if (pd._shotsPendingSilent !== undefined) {
      const nextSilent = pd._shotsPendingSilent;
      const waiters = pd._shotsPendingWaiters || [];
      pd._shotsPendingSilent = undefined;
      pd._shotsPendingWaiters = [];
      try {
        await loadShots(state, nextSilent);
      } finally {
        waiters.forEach((done) => done());
      }
    }
  }

  function updateShotThumb(key, url) {
    const cards = document.querySelectorAll(`[data-shot-card="${CSS.escape(String(key))}"] .shot-thumb`);
    cards.forEach((btn) => {
      if (url) btn.innerHTML = `<img src="${url}" alt="" draggable="false"><span class="shot-zoom">查看大图</span>`;
      else btn.innerHTML = `<span class="shot-noprev">无法预览</span>`;
    });
  }

  function pumpThumbs(state) {
    const pd = state.pageData;
    const d = pd.shotsData;
    if (!d || !d.items || !d.items.length || !onShotsPage(state)) return;
    const d2 = d;
    if (!d2.thumbs) d2.thumbs = {};
    const thumbs = d2.thumbs;
    let running = 0;
    // undefined=未请求、null=请求中、''=失败（不再自动重试，手动刷新时才清除）、非空=成功
    const queue = d2.items.filter((s) => !Object.prototype.hasOwnProperty.call(thumbs, s.key));
    // 页面切换/页签切换/列表刷新后旧数据对象已失效：停止继续派发队列，避免离开截图页后仍在后台批量读图
    const stillActive = () => pd.shotsData === d2 && onShotsPage(state);
    const next = () => {
      if (!stillActive()) return;
      while (running < 4 && queue.length) {
        const s = queue.shift();
        if (Object.prototype.hasOwnProperty.call(thumbs, s.key)) continue;
        const key = s.key;
        thumbs[key] = null;
        running++;
        API.screenshots.thumb(s.file)
          .then((r) => {
            const url = r && r.ok ? r.dataUrl : '';
            if (pd.shotsData !== d2) return;
            thumbs[key] = url;
            updateShotThumb(key, url);
          })
          .catch(() => {
            if (pd.shotsData !== d2) return;
            thumbs[key] = '';
            updateShotThumb(key, '');
          })
          .finally(() => {
            running--;
            next();
          });
      }
    };
    next();
  }

  function viewShot(state, file) {
    const pd = state.pageData;
    const item = ((pd.shotsData && pd.shotsData.items) || []).find((x) => x.file === file);
    const title = item ? item.name : '截图预览';
    const meta = item ? `${PCL.fmtSize(item.size)} · ${shortTime(item.mtime)}` : '';
    PCL.modal({
      key: `shot-view:${file}`,
      title,
      width: 960,
      body: `<div class="shot-view"><div class="feature-loading"><span class="spinner"></span><span>正在加载大图…</span></div></div>
        <div class="tiny muted mt-8" style="text-align:center">${PCL.esc(meta)}</div>`,
      footer: `<button class="btn" data-shot-locate>${Icons.folder}在文件夹中显示</button><button class="btn primary" data-close>关闭</button>`,
      onMount: (wrap) => {
        wrap.querySelector('[data-shot-locate]')?.addEventListener('click', () =>
          PCL.openDir('在文件夹中显示截图', () => API.screenshots.open(file))
        );
        const box = wrap.querySelector('.shot-view');
        API.screenshots.view(file)
          .then((r) => {
            if (!box.isConnected) return;
            if (r && r.ok && r.dataUrl) {
              box.innerHTML = `<img src="${r.dataUrl}" alt="" draggable="false">`;
            } else {
              box.innerHTML = `<div class="feature-empty" style="padding:40px 0"><div class="fe-ico">${Icons.image}</div><div class="fe-title">无法读取这张图片</div><div class="fe-desc">文件可能已损坏，或格式暂不支持预览。</div></div>`;
            }
          })
          .catch((e) => {
            if (!box.isConnected) return;
            box.innerHTML = `<div class="feature-empty" style="padding:40px 0"><div class="fe-ico">${Icons.image}</div><div class="fe-title">无法读取这张图片</div><div class="fe-desc">${PCL.esc(safeErr(e, '图片加载失败'))}</div></div>`;
          });
      },
    });
  }

  function mountShots(root, state) {
    const pd = state.pageData;
    const curDir = String((state.settings && state.settings.gameDir) || '');
    if (!pd.shotsData) loadShots(state);
    else if (!pd.shotsData.loading && !pd._shotsLoading && !pd.shotsData.error && pd.shotsData.gameDir !== curDir) loadShots(state);
    else pumpThumbs(state);

    PCL.$$('[data-shot]', root).forEach((btn) =>
      btn.addEventListener('click', () => {
        const act = btn.dataset.shot;
        if (act === 'refresh') {
          // 手动刷新允许重新尝试上次失败的缩略图，成功/进行中的保持不变
          if (pd.shotsData && pd.shotsData.thumbs) {
            for (const key of Object.keys(pd.shotsData.thumbs)) {
              if (pd.shotsData.thumbs[key] === '') delete pd.shotsData.thumbs[key];
            }
          }
          loadShots(state, true);
        } else if (act === 'openDir') {
          PCL.openDir('打开截图目录', () => API.screenshots.openDir());
        }
      })
    );

    PCL.$$('[data-shot-view]', root).forEach((btn) =>
      btn.addEventListener('click', () => viewShot(state, btn.dataset.shotView))
    );

    PCL.$$('[data-shot-open]', root).forEach((btn) =>
      btn.addEventListener('click', () => {
        PCL.openDir('在文件夹中显示截图', () => API.screenshots.open(btn.dataset.shotOpen));
      })
    );

    PCL.$$('[data-shot-del]', root).forEach((btn) =>
      btn.addEventListener('click', () => {
        if (pd.shotDeleteBusy) return;
        const file = btn.dataset.shotDel;
        const isAlias = btn.dataset.alias === '1';
        const item = ((pd.shotsData && pd.shotsData.items) || []).find((x) => x.file === file);
        const delTip = isAlias
          ? `「${(item && item.name) || '这张截图'}」是软链接别名，删除会把它指向的真实图片移入回收站并移除这个别名。确定删除吗？`
          : `确定删除「${(item && item.name) || '这张截图'}」吗？文件会被移到系统回收站。`;
        PCL.confirm('删除截图', delTip, async () => {
          // 删除会移入回收站并触发列表补刷新：一次只允许删除一张，重绘或切页签后仍保持全部删除入口禁用
          if (pd.shotDeleteBusy) return;
          pd.shotDeleteBusy = file;
          if (onShotsPage(state)) await PCL.render();
          try {
            const r = await API.screenshots.remove(file);
            if (r && r.ok === false) throw new Error(r.error || '删除失败');
            if (r && r.aliasRemoved === false) {
              PCL.toast(`截图已移到回收站，但移除软链接别名失败：${r.aliasError || '请手动删除残留别名'}`, 'error', 5200);
            } else if (r && r.isAlias) {
              PCL.toast('截图已移到回收站，并已移除软链接别名', 'success', 3600);
            } else {
              PCL.toast(r && r.trashed === false ? '系统回收站不可用，截图已移到本地回收站 .spl-trash' : '截图已移到回收站', 'success', 3600);
            }
            await loadShots(state, true);
          } catch (e) {
            PCL.toast(safeErr(e, '删除失败'), 'error', 5200);
          } finally {
            pd.shotDeleteBusy = '';
            if (onShotsPage(state)) await PCL.render();
          }
        }, '删除');
      })
    );
  }

  /* ------------------------------ 服务器列表 ------------------------------ */
  // 后端会过滤空地址等异常条目但保留 servers.dat 原始 index；界面必须使用该原始索引，
  // 不能拿过滤后列表的可见下标去编辑/删除，否则异常条目后面的服务器会错位或误删。
  function serverRawIndex(s, i) {
    const raw = Number(s && s.index);
    return Number.isInteger(raw) && raw >= 0 ? raw : i;
  }

  function serverByIndex(d, index) {
    const items = d && Array.isArray(d.items) ? d.items : [];
    return items.find((x, i) => serverRawIndex(x, i) === index) || null;
  }

  function renderServerRow(pd, s, i) {
    const d = pd.serversData;
    const rawIndex = serverRawIndex(s, i);
    const mutation = pd.serversMutationBusy || null;
    const deletingThis = mutation && mutation.kind === 'delete' && mutation.index === rawIndex;
    const savingThis = mutation && mutation.kind === 'save' && mutation.index === rawIndex;
    let status;
    if (d.pinging && d.pinging[s.ip]) {
      status = `<div class="srv-stat pinging"><span class="spinner sm"></span><span>正在测速…</span></div>`;
    } else if (d.pings && d.pings[s.ip] && d.pings[s.ip].ok) {
      const p = d.pings[s.ip];
      const lat = Number(p.latency) || 0;
      const cls = lat < 150 ? 'good' : lat < 400 ? 'mid' : 'bad';
      const motd = String(p.motd || '')
        .split('\n')
        .filter((l) => l.trim() !== '')
        .map((l) => `<div class="ellipsis">${PCL.esc(l)}</div>`)
        .join('');
      status = `<div class="srv-stat ok">
        <div class="srv-line"><span class="srv-ping ${cls}">${lat} ms</span><span class="srv-ver ellipsis">${PCL.esc(p.version || '')}</span><span class="srv-players" title="在线人数">${p.online == null ? '?' : p.online}/${p.max == null ? '?' : p.max}</span></div>
        <div class="srv-motd tiny">${motd || '<span class="muted">（无 MOTD）</span>'}</div>
      </div>`;
    } else if (d.pings && d.pings[s.ip]) {
      status = `<div class="srv-stat fail">
        <div class="srv-line"><span class="srv-err ellipsis">${PCL.esc(d.pings[s.ip].error || '无法连接')}</span></div>
      </div>`;
    } else {
      status = `<div class="srv-stat idle"><span class="muted">尚未测速</span></div>`;
    }
    return `<div class="srv-row">
      <div class="srv-ico">${Icons.globe}</div>
      <div class="srv-main"><div class="srv-name ellipsis" title="${PCL.esc(s.name)}">${PCL.esc(s.name)}</div><div class="srv-ip ellipsis" title="${PCL.esc(s.ip)}">${PCL.esc(s.ip)}</div></div>
      <div class="srv-status-wrap">${status}</div>
      <div class="srv-actions">
        <button class="btn small" data-srv-act="ping" data-ip="${PCL.esc(s.ip)}" ${mutation ? 'disabled' : ''}>测速</button>
        <button class="btn small" data-srv-act="edit" data-index="${rawIndex}" ${mutation ? 'disabled' : ''}>${savingThis ? '保存中…' : '编辑'}</button>
        <button class="btn small danger-ghost" data-srv-act="del" data-index="${rawIndex}" ${mutation ? 'disabled' : ''}>${deletingThis ? '删除中…' : '删除'}</button>
      </div>
    </div>`;
  }

  function renderServers(pd) {
    const d = pd.serversData;
    const ctx = d && d.context;
    const mutation = pd.serversMutationBusy || null;
    const savingNew = mutation && mutation.kind === 'save' && mutation.index == null;
    const scopeText = ctx && ctx.isolated ? `版本「${ctx.versionId}」的隔离目录` : '当前游戏目录';
    const head = headBar(
      '服务器列表',
      `读写${scopeText}的 servers.dat；测速使用 Minecraft 服务器列表查询，会返回延迟、版本、人数与 MOTD`,
      `<button class="btn small" data-srv="add" ${mutation ? 'disabled' : ''}>${Icons.plus}${savingNew ? '保存中…' : '添加服务器'}</button>
       <button class="btn small primary" data-srv="pingAll" ${mutation ? 'disabled' : ''}>${Icons.wifi}全部测速</button>
       <button class="btn small" data-srv="refresh" title="刷新" ${mutation ? 'disabled' : ''}>${Icons.refresh}</button>`
    );
    let inner = '';
    if (!d || d.loading) {
      inner = loadingCard('正在读取服务器列表…');
    } else if (d.error) {
      inner = errorCard(d.error, 'data-srv="refresh"');
    } else if (!d.items.length) {
      inner = `<div style="margin: 0 auto; max-width: 520px">
        ${emptyCard(
          'globe',
          '服务器列表是空的',
          '添加常玩的服务器后，可以直接在启动器里查看延迟、在线人数与服务器标题；它们也会同步到游戏内的多人游戏列表。',
          `<button class="btn small primary" data-srv="add" ${mutation ? 'disabled' : ''}>${Icons.plus}${savingNew ? '保存中…' : '添加服务器'}</button>`
        )}
        ${ctx && ctx.file ? `<div class="tiny muted mt-8" style="padding:0 4px;word-break:break-all">当前读写：${PCL.esc(ctx.file)}${ctx.isolated ? '（版本隔离）' : ''}</div>` : ''}
      </div>`;
    } else {
      inner = `<div class="card more-card srv-card">${d.items.map((s, i) => renderServerRow(pd, s, i)).join('')}</div>
        <div class="tiny muted mt-8" style="padding:0 4px">列表保存在 servers.dat，改动后重启游戏或重新打开多人游戏界面即可生效。</div>
        ${ctx && ctx.file ? `<div class="tiny muted mt-6" style="padding:0 4px;word-break:break-all" title="${PCL.esc(ctx.file)}">当前读写：${PCL.esc(ctx.file)}${ctx.isolated ? '（版本隔离）' : ''}</div>` : ''}`;
    }
    return head + inner;
  }

  async function loadServers(state, opts = {}) {
    const pd = state.pageData;
    const autoPing = opts.autoPing !== false;
    const gen = (pd._srvGen || 0) + 1;
    pd._srvGen = gen;
    pd.serversData = { loading: true, items: [], pings: {}, pinging: {} };
    if (onServersPage(state)) PCL.render();
    try {
      const ctxPromise = API.servers.context ? API.servers.context().catch(() => null) : Promise.resolve(null);
      const [context, items] = await Promise.all([ctxPromise, API.servers.list()]);
      if (pd._srvGen !== gen) return;
      pd.serversData = { items: items || [], context: context || null, pings: {}, pinging: {}, loading: false };
    } catch (e) {
      if (pd._srvGen !== gen) return;
      pd.serversData = { items: [], context: null, pings: {}, pinging: {}, error: safeErr(e, '读取服务器列表失败'), loading: false };
    }
    if (onServersPage(state)) PCL.render();
    if (autoPing && pd.serversData && pd.serversData.items && pd.serversData.items.length) pingAll(state);
  }

  async function pingOne(state, ip) {
    const pd = state.pageData;
    const d = pd.serversData;
    if (!d || d.loading || (d.pinging && d.pinging[ip])) return;
    const gen = pd._srvGen;
    d.pinging[ip] = true;
    if (onServersPage(state)) PCL.render();
    let res;
    try {
      res = await API.servers.ping(ip);
      if (!res) res = { ok: false, error: '没有返回测速结果' };
    } catch (e) {
      res = { ok: false, error: safeErr(e, '测速失败') };
    }
    if (pd._srvGen !== gen || pd.serversData !== d) return;
    delete d.pinging[ip];
    d.pings[ip] = res;
    if (onServersPage(state)) PCL.render();
  }

  function pingAll(state) {
    const pd = state.pageData;
    const d = pd.serversData;
    // 同一份列表的整批测速在途时忽略重复点击，避免清空进度后对同一批地址并发重复请求、旧结果覆盖新结果
    if (!d || !d.items || !d.items.length || d._pingAllRunning) return;
    const ips = [...new Set(d.items.map((s) => s.ip).filter(Boolean))];
    d.pings = {};
    d.pinging = {};
    if (!ips.length) return;
    d._pingAllRunning = true;
    const gen = pd._srvGen;
    if (onServersPage(state)) PCL.render();
    let idx = 0;
    const worker = async () => {
      while (idx < ips.length) {
        if (pd._srvGen !== gen || pd.serversData !== d) return;
        const ip = ips[idx++];
        await pingOne(state, ip);
      }
    };
    const run = async () => {
      try {
        await Promise.all(Array.from({ length: Math.min(3, ips.length) }, () => worker()));
      } finally {
        if (pd.serversData === d) d._pingAllRunning = false;
      }
    };
    run();
  }

  function editServer(state, index) {
    const pd = state.pageData;
    if (pd.serversMutationBusy) return;
    const d = pd.serversData;
    const cur = index != null ? serverByIndex(d, index) : null;
    PCL.modal({
      key: cur ? `server-edit:${index}` : 'server-add',
      title: cur ? '编辑服务器' : '添加服务器',
      width: 480,
      body: `<label class="tiny muted">名称</label>
        <input class="input mt-6" id="srvName" maxlength="64" placeholder="例如：生电服" value="${PCL.esc(cur ? cur.name : '')}" />
        <label class="tiny muted mt-10" style="display:block">地址</label>
        <input class="input mt-6" id="srvIp" placeholder="play.example.com 或 1.2.3.4:25566" value="${PCL.esc(cur ? cur.ip : '')}" />
        <div class="tiny muted mt-8">不写端口默认 25565；支持 IPv6 写法 [::1]:25565。名称不填时默认使用地址。</div>`,
      footer: `<button class="btn" data-close>取消</button><button class="btn primary" data-ok>保存</button>`,
      onMount: (wrap, close) => {
        const nameI = wrap.querySelector('#srvName');
        const ipI = wrap.querySelector('#srvIp');
        const okBtn = wrap.querySelector('[data-ok]');
        setTimeout(() => (cur ? ipI : nameI).focus(), 30);
        let saving = false;
        const save = async () => {
          if (saving || pd.serversMutationBusy) return;
          const ip = ipI.value.trim();
          const name = nameI.value.trim();
          if (!ip) {
            PCL.toast('请填写服务器地址', 'error', 3000);
            ipI.focus();
            return;
          }
          saving = true;
          pd.serversMutationBusy = { kind: 'save', index: cur ? index : null };
          if (onServersPage(state)) await PCL.render();
          okBtn.disabled = true;
          okBtn.textContent = '保存中…';
          try {
            if (cur) await API.servers.update(index, { name, ip });
            else await API.servers.add({ name, ip });
            close();
            PCL.toast(cur ? '服务器已保存' : '服务器已添加', 'success', 2400);
            await loadServers(state, { autoPing: true });
          } catch (e) {
            saving = false;
            if (okBtn.isConnected) {
              okBtn.disabled = false;
              okBtn.textContent = '保存';
            }
            PCL.toast(safeErr(e, '保存失败'), 'error', 5000);
          } finally {
            pd.serversMutationBusy = null;
            if (onServersPage(state)) await PCL.render();
          }
        };
        okBtn.addEventListener('click', save);
        [nameI, ipI].forEach((inp) =>
          inp.addEventListener('keydown', (e) => {
            if (PCL.isSubmitEnter(e)) save();
          })
        );
      },
    });
  }

  function serverContextSig(ctx) {
    if (!ctx || typeof ctx !== 'object') return '';
    return [ctx.versionId || '', ctx.gameDir || '', ctx.isolated ? '1' : '0', ctx.file || ''].join('|');
  }

  // 版本/文件夹可能在别处切换（版本管理、启动、重命名或文件夹菜单），挂载时核对真实上下文
  async function verifyServersContext(state, cached, gen) {
    const pd = state.pageData;
    if (pd.serversMutationBusy) return;
    if (!API.servers || typeof API.servers.context !== 'function') return;
    if (pd._srvCtxChecking === cached) return;
    pd._srvCtxChecking = cached;
    let ctx = null;
    try {
      ctx = await API.servers.context();
    } catch {}
    if (pd._srvCtxChecking === cached) delete pd._srvCtxChecking;
    if (!ctx) return;
    if (!onServersPage(state)) return;
    if (pd.serversData !== cached || (pd._srvGen || 0) !== gen) return;
    if (serverContextSig(cached.context) === serverContextSig(ctx)) return;
    await loadServers(state, { autoPing: true });
  }

  function mountServers(root, state) {
    const pd = state.pageData;
    if (!pd.serversData) loadServers(state, { autoPing: true });
    else if (!pd.serversData.loading && !pd.serversData.error) {
      verifyServersContext(state, pd.serversData, pd._srvGen || 0);
    }

    PCL.$$('[data-srv]', root).forEach((btn) =>
      btn.addEventListener('click', () => {
        if (pd.serversMutationBusy) return;
        const act = btn.dataset.srv;
        if (act === 'refresh') loadServers(state, { autoPing: true });
        else if (act === 'pingAll') pingAll(state);
        else if (act === 'add') editServer(state, null);
      })
    );

    PCL.$$('[data-srv-act]', root).forEach((btn) =>
      btn.addEventListener('click', async () => {
        if (pd.serversMutationBusy) return;
        const act = btn.dataset.srvAct;
        if (act === 'ping') {
          pingOne(state, btn.dataset.ip);
        } else if (act === 'edit') {
          editServer(state, Number(btn.dataset.index));
        } else if (act === 'del') {
          const index = Number(btn.dataset.index);
          const cur = serverByIndex(pd.serversData, index);
          PCL.confirm('删除服务器', `确定从列表中删除「${(cur && cur.name) || '这个服务器'}」吗？`, async () => {
            // servers.dat 是整文件读改写：一次只允许一个增删改，期间重绘/切页签后仍禁用全部操作，避免并发覆盖
            if (pd.serversMutationBusy) return;
            pd.serversMutationBusy = { kind: 'delete', index, ip: cur && cur.ip };
            if (onServersPage(state)) await PCL.render();
            try {
              const r = await API.servers.remove(index);
              if (r && r.ok === false) throw new Error(r.error || '删除失败');
              PCL.toast('服务器已删除', 'success', 2400);
              await loadServers(state, { autoPing: true });
            } catch (e) {
              PCL.toast(safeErr(e, '删除失败'), 'error', 5000);
            } finally {
              pd.serversMutationBusy = null;
              if (onServersPage(state)) await PCL.render();
            }
          }, '删除');
        }
      })
    );
  }

  async function checkUpdate(auto = false) {
    if (PCL._updateChecking) return PCL._updateChecking;
    PCL._updateChecking = (async () => {
    const r = await API.update.check();
    if (!r.ok) {
      if (auto) return r;
      PCL.modal({
        key: 'update-check-error',
        title: '检查更新',
        width: 520,
        body: `<div style="font-size:13px;line-height:1.9">${PCL.esc(r.error || '检查更新失败')}</div>
          <div class="tiny muted mt-8">默认使用官方 update.json；也可以在「设置 → 启动器 → 更新清单」填写自定义 JSON 地址。</div>`,
        footer: `<button class="btn" data-open-update>打开更新目录</button><button class="btn primary" data-close>知道了</button>`,
        onMount: (wrap) => wrap.querySelector('[data-open-update]')?.addEventListener('click', () => PCL.openDir('打开更新目录', () => API.update.openDir())),
      });
      return r;
    }
    if (!r.hasUpdate) {
      if (!auto) PCL.toast(`已是最新版本 ${r.current}`, 'success', 2400);
      return r;
    }
    if (auto && (PCL.state.running || document.querySelector('#modals .overlay'))) {
      // 自动检查耗时期间用户开始游戏或打开了其他弹窗：交给定时器稍后重试，不把提示吞掉
      return { ...r, deferred: true };
    }
    PCL.modal({
      key: 'update-available',
      title: `发现新版本 ${r.version}`,
      width: 620,
      body: `<div class="tiny muted">当前版本 ${PCL.esc(r.current)} → 新版本 ${PCL.esc(r.version)}</div>
        <div style="margin-top:12px;font-size:13px;line-height:1.9;white-space:pre-wrap">${PCL.esc(r.notes || '暂无更新说明')}</div>
        <div class="tiny muted mt-12">更新包会校验 SHA-256；安装时启动器会退出，替换完成后自动重新打开，配置和存档不受影响。</div>`,
      footer: `<button class="btn" data-open-update>打开更新目录</button><button class="btn" data-dl-update>仅下载</button><button class="btn primary" data-install-update>立即更新并重启</button>`,
      onMount: (wrap, close) => {
        wrap.querySelector('[data-open-update]')?.addEventListener('click', () => PCL.openDir('打开更新目录', () => API.update.openDir()));
        const dlBtn = wrap.querySelector('[data-dl-update]');
        const instBtn = wrap.querySelector('[data-install-update]');
        const updateErr = (e, fallback) => {
          const msg = String((e && e.message) || e || fallback).replace(/^Error invoking remote method .*?: /, '').replace(/^Error:\s*/, '').trim();
          return msg || fallback;
        };
        // 下载与安装共用同一更新包路径：任一操作在途时两个按钮都禁用，避免并发下载/安装互相覆盖同一 zip
        let downloading = false;
        let installing = false;
        let downloaded = false;
        const syncButtons = () => {
          if (dlBtn) {
            dlBtn.disabled = downloading || installing || downloaded;
            if (!downloading && !downloaded) dlBtn.textContent = '仅下载';
          }
          if (instBtn) instBtn.disabled = downloading || installing;
        };
        dlBtn?.addEventListener('click', async () => {
          if (downloading || installing) return;
          downloading = true;
          if (dlBtn) dlBtn.textContent = '下载中…';
          syncButtons();
          try {
            const d = await API.update.download(r);
            if (!d || d.ok === false) throw new Error((d && d.error) || '下载失败');
            downloading = false;
            downloaded = true;
            if (dlBtn) dlBtn.textContent = '已下载';
            syncButtons();
            PCL.toast(`更新包已下载：${d.file || ''}`, 'success', 5000);
          } catch (err) {
            downloading = false;
            syncButtons();
            PCL.toast(updateErr(err, '下载失败'), 'error', 5000);
          }
        });
        instBtn?.addEventListener('click', async () => {
          if (downloading || installing) return;
          installing = true;
          if (instBtn) instBtn.textContent = '下载并准备更新…';
          syncButtons();
          try {
            const d = await API.update.install(r);
            if (!d || d.ok === false) throw new Error((d && d.error) || '自动更新失败');
            if (instBtn) instBtn.textContent = '正在重启…';
            PCL.toast('更新已准备，启动器即将重启完成安装', 'success', 4000);
            close();
          } catch (err) {
            installing = false;
            if (instBtn) instBtn.textContent = '立即更新并重启';
            syncButtons();
            PCL.toast(updateErr(err, '自动更新失败'), 'error', 6000);
          }
        });
      },
    });
    return r;
    })();
    try { return await PCL._updateChecking; }
    finally { PCL._updateChecking = null; }
  }

  async function analyzeCrash() {
    const ver = PCL.currentVersion();
    const versionId = ver ? ver.id : '';
    const r = await API.crash.analyze(versionId);
    if (!r.ok) {
      PCL.modal({
        key: `crash-analysis-error:${versionId}`,
        title: '崩溃分析',
        width: 520,
        body: `<div style="font-size:13px;line-height:1.9">${PCL.esc(r.error || '没有可分析的日志')}</div>`,
        footer: '<button class="btn primary" data-close>知道了</button>',
      });
      return;
    }
    const causes = (r.causes || []).length
      ? r.causes.map((l) => `<div class="crash-line">${PCL.esc(l)}</div>`).join('')
      : '<div class="tiny muted">日志里没有提取到明确的 Caused by 行。</div>';
    const tips = (r.tips || []).map((t) => `<li>${PCL.esc(t)}</li>`).join('');
    PCL.modal({
      key: `crash-analysis:${versionId}`,
      title: '崩溃分析',
      width: 760,
      body: `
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
      footer: `<button class="btn" data-open-dir>${Icons.folder}打开崩溃目录</button><button class="btn primary" data-close>关闭</button>`,
      onMount: (wrap) => {
        wrap.querySelector('[data-open-dir]')?.addEventListener('click', () =>
          PCL.openDir('打开崩溃目录', () => API.crash.openDir(r.dir, versionId))
        );
      },
    });
  }

  async function openCleaner() {
    PCL.modal({
      key: 'space-cleaner',
      title: '空间清理',
      width: 620,
      body: `<div class="clean-head tiny muted">只清理可安全重建的日志、崩溃报告和启动器回收站，不会碰存档、Mod 与资源文件。</div><div id="cleanerBody"><div class="tiny muted">正在扫描…</div></div>`,
      footer: `<button class="btn" data-close>关闭</button><button class="btn primary" id="cleanerRun" disabled>清理选中项</button>`,
      onMount: (wrap) => {
        const body = wrap.querySelector('#cleanerBody');
        const run = wrap.querySelector('#cleanerRun');
        let last = null;
        const draw = (data) => {
          last = data;
          const cats = data.categories || [];
          if (!cats.length) {
            body.innerHTML = '<div class="empty">没有可清理的内容</div>';
            run.disabled = true;
            return;
          }
          const skipped = Array.isArray(data.skipped) ? data.skipped : [];
          const skippedHtml = skipped.length
            ? `<div class="tiny mt-8" style="color:#b45309">已跳过 ${skipped.length} 个异常清理目录：${PCL.esc(
                [...new Set(skipped.map((x) => `${x.label || x.key || '清理目录'}（${x.reason || '目录已被重定向'}）`))].join('；')
              )}</div>`
            : '';
          body.innerHTML =
            cats
              .map(
                (c) => `<label class="clean-row">
                  <input type="checkbox" data-clean-key="${PCL.esc(c.key)}" ${c.files > 0 ? 'checked' : ''} ${c.files > 0 ? '' : 'disabled'} />
                  <div class="clean-main">
                    <div class="clean-title"><span>${PCL.esc(c.label)}</span><span class="clean-size">${PCL.fmtSize(c.bytes)}</span></div>
                    <div class="tiny muted">${PCL.esc(c.desc)} · ${c.files} 个文件</div>
                  </div>
                </label>`
              )
              .join('') +
            `<div class="clean-total">共可释放 <b>${PCL.fmtSize(data.totalBytes)}</b>（${data.totalFiles} 个文件）</div>` +
            skippedHtml;
          run.disabled = data.totalFiles === 0;
        };
        const doScan = async () => {
          body.innerHTML = '<div class="tiny muted">正在扫描…</div>';
          run.disabled = true;
          try {
            draw(await API.cleaner.scan());
          } catch (e) {
            body.innerHTML = `<div class="empty">扫描失败：${PCL.esc(safeErr(e, '未知错误'))}</div>`;
          }
        };
        run.addEventListener('click', async () => {
          const keys = PCL.$$('[data-clean-key]:checked', wrap).map((i) => i.dataset.cleanKey);
          if (!keys.length) return PCL.toast('请先勾选要清理的项目', 'error');
          run.disabled = true;
          run.textContent = '清理中…';
          try {
            const r = await API.cleaner.clean(keys);
            PCL.toast(`已清理 ${r.removedFiles} 个文件，释放 ${PCL.fmtSize(r.freedBytes)}`, 'success', 3200);
            if (r.skipped && r.skipped.length) PCL.toast(`已跳过 ${r.skipped.length} 个被重定向的清理目录`, 'error', 3600);
            if (r.errors && r.errors.length) PCL.toast(`${r.errors.length} 个文件无法删除，可能正被占用`, 'error', 3600);
            await doScan();
          } catch (e) {
            PCL.toast(safeErr(e, '清理失败'), 'error');
            run.disabled = false;
          } finally {
            run.textContent = '清理选中项';
          }
        });
        doScan();
      },
    });
  }

  async function preview() {
    const ver = PCL.currentVersion();
    if (!ver) return PCL.toast('尚未选择版本', 'error');
    const r = await API.launch.preview(ver.id);
    PCL.modal({
      key: 'launch-preview',
      title: '启动参数预览',
      width: 720,
      body: r.ok
        ? `<div class="tiny muted" style="margin-bottom:8px">需要 Java ${r.requiresJava || '未知'} · 分配内存 ${r.memory} MB</div>
           <pre style="font:12px/1.7 'Cascadia Mono',Consolas,monospace;white-space:pre-wrap;word-break:break-all;background:#f6f9fc;border:1px solid var(--line);border-radius:6px;padding:12px;max-height:360px;overflow:auto;user-select:text">${PCL.esc(r.command)}</pre>`
        : `<div class="empty">${PCL.esc(r.error || '')}</div>`,
      footer: `<button class="btn primary" data-close>关闭</button>`,
    });
  }

  const launcherLogLevel = (line) => {
    const s = String(line == null ? '' : line);
    if (/\[ERROR\]/i.test(s) || /(?:^|\s)ERROR:\s/.test(s)) return 'error';
    if (/\[WARN(?:ING)?\]/i.test(s) || /(?:^|\s)WARN(?:ING)?:\s/.test(s)) return 'warn';
    if (/\[DEBUG\]/i.test(s)) return 'debug';
    return 'info';
  };

  function showLauncherLog() {
    PCL.modal({
      key: 'launcher-log-viewer',
      title: '启动器日志',
      width: 920,
      body: `
        <div class="ll-toolbar">
          <div class="ll-filter-group" role="group" aria-label="日志级别筛选">
            <button class="btn small ll-level on" data-ll-level="all">全部</button>
            <button class="btn small ll-level" data-ll-level="issues">问题</button>
            <button class="btn small ll-level" data-ll-level="errors">仅错误</button>
          </div>
          <select class="select ll-file" id="llFile" aria-label="选择日志文件"><option value="all">全部日志（含轮转历史）</option></select>
          <div class="ll-search"><span class="ll-search-ico">${Icons.search}</span><input id="llSearch" maxlength="200" placeholder="搜索日志内容，例如版本号、错误或 Mod 名称" /></div>
          <button class="btn small" id="llRefresh" title="重新读取日志">${Icons.refresh}</button>
        </div>
        <div class="ll-meta" id="llMeta">正在读取启动器日志…</div>
        <pre class="ll-view" id="llView">正在读取最近日志…</pre>
        <div class="ll-foot-note" id="llPath">日志在本机以只读方式展示，令牌、API Key、密码等已自动脱敏，不会上传。</div>`,
      footer: `<button class="btn" id="llOpenDir">${Icons.folder}打开日志目录</button><button class="btn" id="llCopy" disabled>复制当前结果</button><button class="btn" id="llExport" disabled>导出…</button><button class="btn primary" data-close>关闭</button>`,
      onMount: (wrap) => {
        const view = wrap.querySelector('#llView');
        const meta = wrap.querySelector('#llMeta');
        const pathNote = wrap.querySelector('#llPath');
        const search = wrap.querySelector('#llSearch');
        const fileSelect = wrap.querySelector('#llFile');
        const copyBtn = wrap.querySelector('#llCopy');
        const exportBtn = wrap.querySelector('#llExport');
        const refreshBtn = wrap.querySelector('#llRefresh');
        const levelBtns = [...wrap.querySelectorAll('[data-ll-level]')];
        let lines = [];
        let info = {};
        let level = 'all';
        let query = '';
        let selectedFile = 'all';
        let reqSeq = 0;

        const formatBytes = (n) => {
          const b = Number(n) || 0;
          if (b < 1024) return `${b} B`;
          if (b < 1024 * 1024) return `${(b / 1024).toFixed(1)} KB`;
          return `${(b / 1024 / 1024).toFixed(2)} MB`;
        };

        const renderFileOptions = (files) => {
          const list = Array.isArray(files) ? files : [];
          fileSelect.innerHTML = '';
          const allOpt = document.createElement('option');
          allOpt.value = 'all';
          allOpt.textContent = '全部日志（含轮转历史）';
          fileSelect.appendChild(allOpt);
          for (const f of list) {
            if (!f || !f.name) continue;
            const opt = document.createElement('option');
            opt.value = f.name;
            opt.textContent = `${f.name}（${f.current ? '当前' : '历史'} · ${formatBytes(f.bytes)}）`;
            fileSelect.appendChild(opt);
          }
          if (selectedFile !== 'all' && !list.some((f) => f && f.name === selectedFile)) selectedFile = 'all';
          fileSelect.value = selectedFile;
        };

        const visibleLines = () => {
          const q = query.trim().toLowerCase();
          return lines.filter((line) => {
            const cls = launcherLogLevel(line);
            if (level === 'issues' && cls !== 'error' && cls !== 'warn') return false;
            if (level === 'errors' && cls !== 'error') return false;
            if (q && !String(line).toLowerCase().includes(q)) return false;
            return true;
          });
        };

        const draw = (scrollBottom = true) => {
          const counts = { error: 0, warn: 0, info: 0, debug: 0 };
          for (const line of lines) counts[launcherLogLevel(line)]++;
          const visible = visibleLines();
          meta.textContent = `显示 ${visible.length} / ${lines.length} 行 · 错误 ${counts.error} · 警告 ${counts.warn} · 日志文件 ${(info.files || []).length} 个 · 范围 ${selectedFile === 'all' ? '全部' : selectedFile} · 当前级别 ${info.logLevel || 'info'}`;
          view.textContent = visible.length
            ? visible.join('\n')
            : lines.length
            ? '当前筛选条件下没有匹配的日志。可以切换为「全部」或清空搜索关键词。'
            : selectedFile !== 'all'
            ? `所选日志文件 ${selectedFile} 为空或已被轮转清理。可以刷新，或切换为「全部日志（含轮转历史）」。`
            : '还没有启动器日志。启动游戏、保存设置或检查更新后，这里会出现新的记录。';
          copyBtn.disabled = !visible.length;
          exportBtn.disabled = !visible.length;
          if (scrollBottom) view.scrollTop = view.scrollHeight;
        };

        const load = async () => {
          const seq = ++reqSeq;
          copyBtn.disabled = true;
          exportBtn.disabled = true;
          refreshBtn.disabled = true;
          fileSelect.disabled = true;
          meta.textContent = '正在读取启动器日志…';
          view.textContent = selectedFile === 'all' ? '正在读取最近日志…' : `正在读取 ${selectedFile}…`;
          try {
            const r = await API.logs.read({ maxLines: 1000, file: selectedFile });
            if (seq !== reqSeq || !wrap.isConnected) return;
            if (!r || r.ok === false) throw new Error((r && r.error) || '读取日志失败');
            info = r;
            lines = Array.isArray(r.lines) ? r.lines : [];
            selectedFile = r.selectedFile || selectedFile;
            renderFileOptions(r.files || []);
            pathNote.textContent = selectedFile === 'all'
              ? `日志目录：${r.dir || r.file || '未知路径'} · 只读展示最近 ${lines.length} 行（含轮转历史）；敏感字段已自动脱敏，不会上传。`
              : `当前查看：${selectedFile}（仅显示该文件最近 ${lines.length} 行）· 日志目录：${r.dir || r.file || '未知路径'} · 敏感字段已自动脱敏，不会上传。`;
            draw(true);
          } catch (e) {
            if (seq !== reqSeq || !wrap.isConnected) return;
            lines = [];
            info = {};
            meta.textContent = '读取启动器日志失败';
            view.textContent = safeErr(e, '无法读取启动器日志');
            pathNote.textContent = '可以点击左下角「打开日志目录」手动查看日志文件。';
            copyBtn.disabled = true;
            exportBtn.disabled = true;
          } finally {
            if (seq === reqSeq && wrap.isConnected) {
              refreshBtn.disabled = false;
              fileSelect.disabled = false;
            }
          }
        };

        levelBtns.forEach((btn) =>
          btn.addEventListener('click', () => {
            level = btn.dataset.llLevel;
            levelBtns.forEach((b) => {
              const on = b === btn;
              b.classList.toggle('on', on);
              b.setAttribute('aria-pressed', on ? 'true' : 'false');
            });
            draw(true);
          })
        );
        search.addEventListener('input', () => {
          query = search.value;
          draw(true);
        });
        fileSelect.addEventListener('change', () => {
          selectedFile = fileSelect.value || 'all';
          load();
        });
        refreshBtn.addEventListener('click', load);
        wrap.querySelector('#llOpenDir').addEventListener('click', () => {
          API.logs.openDir().then((r) => {
            if (r && r.ok === false) PCL.toast(r.error || '打开日志目录失败', 'error', 4200);
          }).catch((e) => PCL.toast(safeErr(e, '打开日志目录失败'), 'error', 4200));
        });
        copyBtn.addEventListener('click', async () => {
          const visible = visibleLines();
          if (!visible.length) return;
          try {
            const r = await API.logs.copy(visible.join('\n'));
            if (r && r.ok === false) throw new Error(r.error || '复制失败');
            PCL.toast(`已复制 ${visible.length} 行日志到剪贴板`, 'success', 2800);
          } catch (e) {
            PCL.toast(safeErr(e, '复制日志失败'), 'error', 4500);
          }
        });
        exportBtn.addEventListener('click', async () => {
          const visible = visibleLines();
          if (!visible.length) return;
          exportBtn.disabled = true;
          try {
            const r = await API.logs.export({ level, query: query.trim(), file: selectedFile });
            if (r && r.canceled) return;
            if (!r || r.ok === false) throw new Error((r && r.error) || '导出失败');
            PCL.toast(`已导出 ${r.lines} 行日志（${selectedFile === 'all' ? '全部日志' : selectedFile}）：${r.path || ''}`, 'success', 4800);
          } catch (e) {
            PCL.toast(safeErr(e, '导出日志失败'), 'error', 4800);
          } finally {
            if (wrap.isConnected) exportBtn.disabled = !visibleLines().length;
          }
        });
        load();
      },
    });
  }

  async function handleFeedbackAction(act, btn) {
    if (act === 'issues') {
      PCL.openExternal('https://github.com/ACMagnus/StartPro-Launcher/issues', '打开反馈页');
      return;
    }
    if (act === 'diagnose') {
      PCL.diagnostics.open();
      return;
    }
    if (act === 'launcherLog') {
      showLauncherLog();
      return;
    }
    if (act !== 'copy' && act !== 'export' && act !== 'preview') return;
    const method = act === 'copy' ? 'copyReport' : act === 'export' ? 'exportReport' : 'previewReport';
    if (!API.diagnostics || typeof API.diagnostics[method] !== 'function') {
      PCL.toast('当前版本不支持生成反馈报告', 'error', 3600);
      return;
    }
    const note = document.querySelector('#fbNote');
    const prevNote = note ? note.textContent : '';
    const buttons = [...document.querySelectorAll('[data-fb-act="copy"],[data-fb-act="export"],[data-fb-act="preview"]')];
    // 只改文字节点，完成后能保留按钮图标，不会把 SVG 替换成纯文本
    const labelEl = btn ? btn.querySelector('.fb-btn-text') : null;
    const original = labelEl ? labelEl.textContent : (btn ? btn.textContent : '');
    buttons.forEach((b) => { b.disabled = true; });
    const setLabel = (text) => {
      if (labelEl) labelEl.textContent = text;
      else if (btn) btn.textContent = text;
    };
    if (btn) setLabel(act === 'copy' ? '正在检查并复制…' : act === 'export' ? '正在检查并导出…' : '正在检查并预览…');
    if (note) note.textContent = '正在运行全面检查并整理诊断与脱敏日志，请稍候…';
    try {
      // 不传 result：由主进程重新运行全面检查，保证反馈报告反映当前真实环境
      const opts = { file: 'all', level: 'all', query: '', logs: PCL.state.logs || [] };
      if (act === 'preview') {
        if (!PCL.diagnostics || typeof PCL.diagnostics.previewReport !== 'function') {
          throw new Error('当前版本不支持预览反馈报告');
        }
        const p = await PCL.diagnostics.previewReport(opts);
        const plines = Number.isFinite(Number(p && p.lines)) ? Number(p.lines) : 0;
        if (note && note.isConnected) note.textContent = `已生成报告预览（综合评分 ${(p && p.score != null) ? p.score : '-'}，附带 ${plines} 行日志）。请在预览窗口确认内容后再复制或导出。`;
        return;
      }
      if (act === 'copy') {
        const r = await API.diagnostics.copyReport(opts);
        if (!r || r.ok === false) throw new Error((r && r.error) || '复制失败');
        const lines = Number.isFinite(Number(r.lines)) ? Number(r.lines) : 0;
        PCL.toast(`已复制诊断与脱敏日志（${lines} 行），可直接粘贴到 GitHub Issue`, 'success', 4500);
        if (note && note.isConnected) note.textContent = `已复制诊断与脱敏日志（${lines} 行）。打开 GitHub Issues 描述问题后直接粘贴即可。`;
      } else {
        const r = await API.diagnostics.exportReport(opts);
        if (r && r.canceled) {
          if (note && note.isConnected) note.textContent = prevNote;
          return;
        }
        if (!r || r.ok === false) throw new Error((r && r.error) || '导出失败');
        const lines = Number.isFinite(Number(r.lines)) ? Number(r.lines) : 0;
        PCL.toast(`已导出诊断与脱敏日志（${lines} 行）：${r.path || ''}`, 'success', 4800);
        if (note && note.isConnected) note.textContent = `已导出反馈报告（${lines} 行）：${r.path || ''}。提交 Issue 时可把该文件直接拖入附件。`;
      }
    } catch (e) {
      PCL.toast(safeErr(e, act === 'copy' ? '复制反馈信息失败' : '导出反馈报告失败'), 'error', 4800);
      if (note && note.isConnected) note.textContent = prevNote;
    } finally {
      buttons.forEach((b) => { b.disabled = false; });
      if (btn && btn.isConnected) setLabel(original);
    }
  }

  function showLog(state) {
    const text = (state.logs || []).join('\n') || '暂无日志：启动一次游戏后会在这里显示输出。';
    PCL.modal({
      key: 'run-log',
      title: '运行日志',
      width: 720,
      body: `<pre style="font:12px/1.7 'Cascadia Mono',Consolas,monospace;white-space:pre-wrap;word-break:break-all;background:#f6f9fc;border:1px solid var(--line);border-radius:6px;padding:12px;max-height:420px;overflow:auto;user-select:text">${PCL.esc(text)}</pre>`,
      footer: `<button class="btn primary" data-close>关闭</button>`,
    });
  }

  function showConfig(state) {
    const cfg = { ...state.settings, accounts: state.accounts, versions: state.versions.map((v) => v.id) };
    PCL.modal({
      key: 'config-summary',
      title: '当前配置',
      width: 680,
      body: `<pre style="font:12px/1.7 'Cascadia Mono',Consolas,monospace;white-space:pre-wrap;background:#f6f9fc;border:1px solid var(--line);border-radius:6px;padding:12px;max-height:420px;overflow:auto;user-select:text">${PCL.esc(JSON.stringify(cfg, null, 2))}</pre>`,
      footer: `<button class="btn primary" data-close>关闭</button>`,
    });
  }

  // 供启动流程调用：自动检查更新（不弹“已是最新版本”的提示）
  P.more.checkUpdate = checkUpdate;

  function showLinks() {
    const links = [
      ['PCL2 官网（爱发电）', 'https://afdian.com/a/LTCat'],
      ['Modrinth', 'https://modrinth.com'],
      ['Minecraft 官网', 'https://www.minecraft.net'],
      ['Fabric Wiki', 'https://fabricmc.net/wiki/'],
      ['BMCLAPI 镜像', 'https://bmclapi2.bangbang93.com'],
    ];
    PCL.modal({
      key: 'related-links',
      title: '相关链接',
      width: 520,
      body: links
        .map(
          ([t, u]) => `<div class="row" data-url="${PCL.esc(u)}" style="cursor:pointer">
            <div class="row-main"><div class="row-title">${PCL.esc(t)}</div><div class="row-desc">${PCL.esc(u)}</div></div>
            <span style="color:var(--accent)">${Icons.chevron}</span>
          </div>`
        )
        .join(''),
      footer: `<button class="btn primary" data-close>关闭</button>`,
      onMount: (wrap) => {
        PCL.$$('[data-url]', wrap).forEach((r) =>
          r.addEventListener('click', () => PCL.openExternal(r.dataset.url, '打开链接'))
        );
      },
    });
  }
})();

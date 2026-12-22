/* ============================ 下载 ============================ */
(function () {
  const P = (window.PCLPages = window.PCLPages || {});
  const API = window.API;

  const SIDE = [
    { id: 'auto', label: '自动安装', icon: 'download', div: 'Minecraft' },
    { id: 'manual', label: '手动安装包', icon: 'wrench' },
    { id: 'helper', label: '游玩辅助', icon: 'star', div: '社区资源' },
    { id: 'mod', label: 'Mod', icon: 'mod' },
    { id: 'pack', label: '整合包', icon: 'package' },
    { id: 'datapack', label: '数据包', icon: 'folder' },
    { id: 'resource', label: '资源包', icon: 'image' },
    { id: 'shader', label: '光影包', icon: 'shader' },
  ];

  /** PCL 风格：可装 Mod 的修改版加载器 */
  const LOADER_QUICK = [
    { id: '', label: '原版 Minecraft', block: 'grass', tag: '纯净原版', tagCls: '', desc: '纯净稳定；想装 Mod 时可在版本设置里补装加载器' },
    { id: 'fabric', label: 'Fabric', block: 'fabric', tag: '可装 Mod', tagCls: '', desc: '轻量、更新快，高版本 Mod 首选；会自动附带 Fabric API' },
    { id: 'forge', label: 'Forge', block: 'forge', tag: '可装 Mod', tagCls: '', desc: '老牌加载器，整合包与大型 Mod 的兼容性最全' },
    { id: 'neo', label: 'NeoForge', block: 'neoforge', tag: '可装 Mod', tagCls: '', desc: '新一代 Forge 分支，新版本大型 Mod 常用' },
    { id: 'quilt', label: 'Quilt', block: 'fabric', tag: '可装 Mod', tagCls: '', cls: 'mq-quilt', desc: 'Fabric 社区分支，兼容大多数 Fabric Mod' },
    { id: 'optifine', label: 'OptiFine', block: 'optifine', tag: '光影优化', tagCls: 'warn', desc: '高清材质与光影优化，也可以作为 Forge 的光影前置' },
  ];

  /** 彗星端 Star Moon：Meteor Client 1.21 → 26.3 全正式版大杂烩包（官方直链） */
  const STAR_MOON = [
    { mc: '26.3', pkg: '26.3', build: '26.3-55', java: 25, size: 11232652, note: '19 个模组', latest: true },
    { mc: '26.2', pkg: '26.2', build: '26.2-35', java: 25, size: 6903140 },
    { mc: '26.1.2', pkg: '26.1.2', build: '26.1.2-42', java: 25, size: 5171385, note: '26.1–26.1.2 共用' },
    { mc: '26.1.1', pkg: '26.1.2', build: '26.1.2-42', java: 25, size: 5171385, alias: true },
    { mc: '26.1', pkg: '26.1.2', build: '26.1.2-42', java: 25, size: 5171385, alias: true },
    { mc: '1.21.11', pkg: '1.21.11', build: '1.21.11-86', java: 21, size: 5164168 },
    { mc: '1.21.10', pkg: '1.21.10', build: '1.21.10-57', java: 21, size: 5048754, note: '1.21.9–1.21.10 共用' },
    { mc: '1.21.9', pkg: '1.21.10', build: '1.21.10-57', java: 21, size: 5048754, alias: true },
    { mc: '1.21.8', pkg: '1.21.8', build: '1.21.8-69', java: 21, size: 4433625 },
    { mc: '1.21.7', pkg: '1.21.7', build: '1.21.7-4', java: 21, size: 4365851 },
    { mc: '1.21.6', pkg: '1.21.6', build: '1.21.6-7', java: 21, size: 4366243 },
    { mc: '1.21.5', pkg: '1.21.5', build: '1.21.5-54', java: 21, size: 4343447 },
    { mc: '1.21.4', pkg: '1.21.4', build: '1.21.4-42', java: 21, size: 4320227 },
    { mc: '1.21.3', pkg: '1.21.2', build: '0.5.9', java: 21, size: 4278930, alias: true },
    { mc: '1.21.2', pkg: '1.21.2', build: '0.5.9', java: 21, size: 4278930, note: '1.21.2–1.21.3 共用' },
    { mc: '1.21.1', pkg: '1.21', build: '0.5.8', java: 21, size: 4275580, alias: true },
    { mc: '1.21', pkg: '1.21', build: '0.5.8', java: 21, size: 4275580, note: '1.21–1.21.1 共用' },
  ];
  const STAR_MOON_SITE = 'https://acmagnus.github.io/star-moon-download/';

  const lwErr = (e) =>
    String((e && e.message) || e || '操作失败')
      .replace(/^Error invoking remote method '[^']+':\s*/i, '')
      .replace(/^Error:\s*/i, '')
      .trim() || '操作失败';

  function moddedCardHtml(gv) {
    const items = LOADER_QUICK.map(
      (l) => `<button type="button" class="modded-item ${l.cls || ''}" data-loader-quick="${l.id}" data-gv="${PCL.esc(gv)}">
        <span class="modded-ico">${PCL.blockIcon(l.block)}</span>
        <span class="modded-main">
          <span class="modded-name">${PCL.esc(l.label)}<em class="lw-tag ${l.tagCls || ''}">${PCL.esc(l.tag)}</em></span>
          <span class="modded-desc">${PCL.esc(l.desc)}</span>
        </span>
        <span class="modded-arrow">${Icons.chevron}</span>
      </button>`
    ).join('');
    return `<div class="card modded-card">
      <div class="modded-head">
        <div class="card-title" style="margin:0">安装到 <span style="color:var(--accent)">${PCL.esc(gv)}</span> <span class="sub">点下面任意一项继续</span></div>
      </div>
      <div class="modded-grid">${items}</div>
      <div class="tiny muted mt-8">选好加载器后再确认加载器版本。安装会新建独立版本，原版和已有版本都会保留。</div>
    </div>`;
  }

  /** 从版本名反推 Modrinth 加载器过滤器 */
  function loaderOf(versionId) {
    const s = String(versionId || '');
    if (/neoforge/i.test(s)) return 'neoforge';
    if (/forge/i.test(s)) return 'forge';
    if (/fabric/i.test(s)) return 'fabric';
    if (/quilt/i.test(s)) return 'quilt';
    return '';
  }

  /** 优先使用版本扫描得到的真实 loader，整合包名里不一定带 Fabric/Forge */
  function gameVersionOfCurrent(state) {
    const v = PCL.currentVersion();
    return (v && v.gameVersion) || ((v && v.id) || state.settings.version || '').split('-')[0];
  }
  function loaderOfCurrent(state) {
    const v = PCL.currentVersion();
    const loader = (v && v.loader ? v.loader : loaderOf(v ? v.id : state.settings.version)).toLowerCase();
    if (loader.includes('neoforge')) return 'neoforge';
    if (loader.includes('forge')) return 'forge';
    if (loader.includes('quilt')) return 'quilt';
    if (loader.includes('fabric')) return 'fabric';
    return '';
  }

  /** 当前版本是否可以安全接收彗星端 mods；不能时返回完整原因（空字符串表示可下载） */
  function starMoonGate(state) {
    const v = PCL.currentVersion();
    const currentId = (v && v.id) || state.settings.version || '';
    const gv = currentId ? gameVersionOfCurrent(state) : '';
    const loader = currentId ? loaderOfCurrent(state) : '';
    const loaderLabel = loader ? ({ fabric: 'Fabric', forge: 'Forge', neoforge: 'NeoForge', quilt: 'Quilt' }[loader] || loader) : '原版';
    const matched = STAR_MOON.find((x) => x.mc === gv);
    const blocked = (x) => {
      if (!currentId) return '还没有选择游戏版本，请先到「自动安装」装好版本再回来下载';
      if (!matched || String(x.mc) !== String(gv)) return `当前版本是 ${currentId}（Minecraft ${gv || '未知'}），请先切到 ${x.mc} 的 Fabric 版本，再回到这里下载`;
      if (loader !== 'fabric') return `当前版本是 ${loaderLabel}${loader ? '' : '（原版）'}，彗星端需要 Fabric，请先装好 ${gv} 的 Fabric 版本再下载`;
      return '';
    };
    const shortLabel = (x) => {
      if (!currentId) return '未选版本';
      if (!matched) return '版本不支持';
      if (String(x.mc) !== String(gv)) return '先切该版本';
      if (loader !== 'fabric') return '需 Fabric';
      return '下载到 mods';
    };
    return { currentId, gv, loader, loaderLabel, matched, blocked, shortLabel };
  }

  function helperHtml(state) {
    const { currentId, gv, loader, loaderLabel, matched, blocked, shortLabel } = starMoonGate(state);

    let bannerCls = '';
    let bannerIco = Icons.star;
    let bannerTitle = '';
    let bannerDesc = '';
    if (!currentId) {
      bannerCls = 'warn';
      bannerIco = Icons.alert;
      bannerTitle = '还没有选择游戏版本';
      bannerDesc = '彗星端要放进某个 Fabric 版本的 mods 文件夹。请先到「自动安装」装一个版本，再回来下载。';
    } else if (!matched) {
      bannerCls = 'warn';
      bannerIco = Icons.alert;
      bannerTitle = `当前版本 ${gv || currentId} 不在彗星端支持范围`;
      bannerDesc = '彗星端覆盖 Minecraft 1.21 → 26.3 的正式版；可以从下面的列表挑对应版本下载，但当前版本运行时不会加载它。';
    } else if (loader !== 'fabric') {
      bannerCls = 'warn';
      bannerIco = Icons.alert;
      bannerTitle = `当前版本是 ${loaderLabel}${loader ? '' : '（原版）'}，彗星端需要 Fabric`;
      bannerDesc = `先去「自动安装」选 ${gv} → Fabric 建好版本，再回来点「下载到 mods」；下载会直接放进那个版本的 mods 文件夹。`;
    } else {
      bannerTitle = `当前版本已匹配：${currentId}（Minecraft ${gv} · Fabric）`;
      bannerDesc = `已自动高亮 ${gv} 对应的官方包，点「下载到 mods」会直接装进当前版本的 mods 文件夹。`;
    }

    const rows = STAR_MOON.map((x) => {
      const isCur = !!gv && x.mc === gv;
      const reason = blocked(x);
      const label = shortLabel(x);
      const tags = [];
      if (x.latest) tags.push('<em class="sm-chip hot">最新</em>');
      if (x.alias) tags.push(`<em class="sm-chip alias">共用 ${PCL.esc(x.pkg)} 包</em>`);
      else if (x.note) tags.push(`<em class="sm-chip note">${PCL.esc(x.note)}</em>`);
      if (isCur) tags.push('<em class="sm-chip cur">当前版本</em>');
      return `<div class="sm-row ${isCur ? 'current' : ''} ${reason ? 'blocked' : ''}" data-sm-row="${PCL.esc(x.mc)}">
        <div class="sm-ver"><span>${PCL.esc(x.mc)}</span>${tags.join('')}</div>
        <div class="sm-build">${PCL.esc(x.build)}${x.alias ? `<small>star-moon-${PCL.esc(x.pkg)}.jar</small>` : ''}</div>
        <div class="sm-java">Java ${x.java}</div>
        <div class="sm-size">${(x.size / 1048576).toFixed(1)} MB</div>
        <button type="button" class="btn small primary sm-btn" data-sm-download="${PCL.esc(x.mc)}" data-sm-pkg="${PCL.esc(x.pkg)}"${reason ? ` disabled title="${PCL.esc(reason)}"` : ''}>${Icons.download}<span>${PCL.esc(label)}</span></button>
      </div>`;
    }).join('');

    return `<div class="dl-head">
      <div>
        <div class="title">游玩辅助 <span class="hot-chip">彗星端 · Star Moon</span></div>
        <div class="desc">Meteor Client 本体、汉化、依赖库全塞进一个 jar，覆盖 1.21 到 26.3 的正式版；官方直链下载，自动校验 SHA-256 并放进当前版本的 mods 文件夹。</div>
      </div>
      <button type="button" class="btn small outline sm-site-btn" id="btnStarMoonSite">${Icons.link}<span>Star Moon 官网</span></button>
    </div>

    <div class="sm-banner ${bannerCls}">
      <span class="sm-banner-ico">${bannerIco}</span>
      <div class="sm-banner-main">
        <div class="sm-banner-title">${PCL.esc(bannerTitle)}</div>
        <div class="sm-banner-desc">${PCL.esc(bannerDesc)}</div>
        <div class="sm-banner-meta">
          <span class="sm-meta-chip ${loader === 'fabric' ? 'ok' : ''}">${loader === 'fabric' ? Icons.check : Icons.info}<span>Fabric ${loader === 'fabric' ? '已就绪' : '必需'}</span></span>
          <span class="sm-meta-chip">${Icons.download}<span>官方 GitHub Pages 直链</span></span>
          <span class="sm-meta-chip">${Icons.box}<span>单 jar 大杂烩</span></span>
        </div>
      </div>
    </div>

    <div class="card sm-card">
      <div class="sm-table">
        <div class="sm-table-head">
          <div>游戏版本</div>
          <div>彗星端构建</div>
          <div>Java</div>
          <div>大小</div>
          <div style="text-align:right">操作</div>
        </div>
        ${rows}
      </div>
      <div class="sm-foot">${Icons.info}<span>每个包已内置 Meteor 本体、汉化与依赖，需要 Fabric 加载器；只允许把当前 Fabric 版本对应的包下载到 mods，其他版本请先切换版本。下载后会自动替换当前版本 mods 里的旧 Star Moon 包，避免重复冲突。</span></div>
    </div>`;
  }

  function mountHelper(root, state) {
    PCL.$('#btnStarMoonSite', root)?.addEventListener('click', () => API.openExternal(STAR_MOON_SITE));
    PCL.$$('[data-sm-download]', root).forEach((btn) =>
      btn.addEventListener('click', async () => {
        if (btn.disabled) return;
        const mc = btn.dataset.smDownload;
        const pkg = btn.dataset.smPkg;
        const gate = starMoonGate(state);
        const item = STAR_MOON.find((x) => x.mc === mc) || { mc, pkg };
        const reason = gate.blocked(item);
        if (reason) {
          PCL.toast(reason, 'warn', 4200);
          return;
        }
        const label = btn.querySelector('span');
        const oldText = label ? label.textContent : btn.textContent;
        btn.disabled = true;
        if (label) label.textContent = '下载中…';
        else btn.textContent = '下载中…';
        try {
          const v = PCL.currentVersion();
          const versionId = (v && v.id) || state.settings.version || '';
          const r = await API.starmoon.install({ mcVersion: mc, versionId });
          if (!r || r.ok === false) throw new Error((r && r.error) || '下载失败');
          const fileName = (r && r.fileName) || `star-moon-${pkg}.jar`;
          let msg = `已下载 ${fileName} 到 mods`;
          if (r.removed && r.removed.length) msg += `，并替换旧包 ${r.removed.join('、')}`;
          PCL.toast(msg, 'success', 3600);
        } catch (e) {
          PCL.toast(lwErr(e), 'error', 5200);
        } finally {
          if (btn.isConnected) {
            btn.disabled = false;
            if (label) label.textContent = oldText;
            else btn.textContent = oldText;
          }
        }
      })
    );
  }

  P.download = {
    sidebar: true,
    render(state) {
      const pd = state.pageData;
      const tab = pd.dlTab || 'auto';
      const side = SIDE.map(
        (s) =>
          `${s.div ? `<div class="divider">${s.div}</div>` : ''}
           <div class="item ${tab === s.id ? 'active' : ''}" data-tab="${s.id}">${Icons[s.icon]}<span>${s.label}</span></div>`
      ).join('');

      return `<div class="sidebar">${side}</div>
        <div class="grow" style="overflow-y:auto;padding-right:2px">
          ${tab === 'auto' ? autoHtml(state) : ''}
          ${tab === 'helper' ? helperHtml(state) : ''}
          ${tab === 'manual' ? manualHtml(state) : ''}
          ${['mod', 'datapack', 'resource', 'shader'].includes(tab) ? searchHtml(state, tab) : ''}
          ${tab === 'pack' ? packHtml(state) : ''}
        </div>
        <div class="fab-power" id="fabPower" title="启动游戏">${Icons.power}</div>`;
    },

    mount(root, state) {
      const pd = state.pageData;
      PCL.$('#fabPower', root)?.addEventListener('click', () => PCL.go('home'));
      PCL.$$('.sidebar .item', root).forEach((item) =>
        item.addEventListener('click', async () => {
          pd.dlTab = item.dataset.tab;
          if ((pd.dlTab === 'auto' || pd.dlTab === 'mod') && !pd.manifest) await loadManifest(state);
          if (pd.dlTab === 'auto' && !pd.fabricLoaders) await loadFabric(state);
          PCL.render();
        })
      );

      if ((pd.dlTab || 'auto') === 'auto' || !pd.dlTab) {
        if (!pd.manifest && !pd.manifestError && !pd.manifestLoading) {
          // 只在首次进入时自动加载；失败后停在错误卡片，交给用户点“重新获取”
          loadManifest(state).then(() => PCL.render());
        }
        if (pd.manifest || pd.manifestError) mountAuto(root, state);
      } else if (['mod', 'resource', 'datapack', 'shader'].includes(pd.dlTab)) {
        mountSearch(root, state, pd.dlTab);
      } else if (pd.dlTab === 'pack') {
        mountPack(root, state);
      } else if (pd.dlTab === 'manual') {
        mountManual(root, state);
      } else if (pd.dlTab === 'helper') {
        mountHelper(root, state);
      }
    },
  };

  /* ---------------------- 数据加载 ---------------------- */
  async function loadManifest(state) {
    const pd = state.pageData;
    pd.manifestError = null;
    pd.manifestLoading = true;
    try {
      const m = await API.manifest();
      if (!m || !Array.isArray(m.versions) || !m.versions.length) throw new Error('版本清单为空');
      pd.manifest = m;
      // 保留清单里的全部版本（正式版 / 快照 / 远古版本），选择器里再分类过滤
      pd.gameVersions = m.versions;
      const latest = m.versions.find((v) => v.type === 'release');
      pd.gameVersion = pd.gameVersion || (latest ? latest.id : '');
    } catch (e) {
      const msg = String(e && e.message ? e.message : e).replace(/^获取版本列表失败：/, '');
      pd.manifest = null;
      pd.manifestError = msg;
      pd.gameVersions = [];
      PCL.toast('获取版本列表失败：' + msg, 'error', 4500);
    } finally {
      pd.manifestLoading = false;
    }
  }

  function manifestStateHtml(pd) {
    if (pd.manifestError) {
      return `<div class="card">
        <div class="card-title">版本列表</div>
        <div class="tiny" style="color:var(--danger);line-height:1.8;word-break:break-all">${PCL.esc(pd.manifestError)}</div>
        <div class="tiny muted mt-8">已自动尝试官方源与 BMCLAPI，仍失败请检查网络或代理设置。</div>
        <button class="btn small primary mt-12" id="btnRetryManifest">重新获取</button>
      </div>`;
    }
    return `<div class="card">
      <div class="card-title">版本列表</div>
      <div class="tiny muted">正在获取版本列表…</div>
    </div>`;
  }

  async function loadFabric(state) {
    try {
      const [loaders] = await Promise.all([API.fabric.loaders()]);
      state.pageData.fabricLoaders = loaders;
      state.pageData.fabricLoader = loaders[0] ? loaders[0].version : '';
    } catch (e) {
      state.pageData.fabricLoaders = [{ version: '0.16.10', stable: true }];
      state.pageData.fabricLoader = '0.16.10';
    }
  }

  /* ---------------------- 自动安装 ---------------------- */
  /** 由版本发布日期推断所需 Java（与官方 javaVersion 一致：1.20.5→21，1.17→17） */
  function javaNeeded(pd, gv) {
    const v = (pd.gameVersions || []).find((x) => x.id === gv);
    if (v && v.javaVersion && v.javaVersion.majorVersion) return v.javaVersion.majorVersion;
    const t = v && v.releaseTime ? new Date(v.releaseTime).getTime() : 0;
    if (t >= Date.UTC(2024, 3, 23)) return 21;
    if (t >= Date.UTC(2021, 5, 8)) return 17;
    return 8;
  }

  function autoHtml(state) {
    const pd = state.pageData;
    if (!pd.manifest) return manifestStateHtml(pd);
    const all = pd.gameVersions || [];
    const releases = all.filter((v) => v.type === 'release');
    const snaps = all.filter((v) => v.type === 'snapshot' && !isFool(v.id));
    const old = all.filter((v) => v.type === 'old_beta' || v.type === 'old_alpha');
    const fools = all.filter((v) => v.type === 'snapshot' && isFool(v.id));
    const latestRelease = releases[0];
    const latestSnap = snaps[0];
    const open = pd.dlOpen || {};
    if (pd.selectedGv && !all.some((v) => v.id === pd.selectedGv)) pd.selectedGv = '';

    const fmtDate = (t) => {
      if (!t) return '';
      const d = new Date(t);
      return `${d.getFullYear()}/${String(d.getMonth() + 1).padStart(2, '0')}/${String(d.getDate()).padStart(2, '0')} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
    };

    const latestRow = (v, kind) =>
      v
        ? `<div class="latest-row" data-gv="${PCL.esc(v.id)}">
            <span class="latest-block">${PCL.blockIcon(kind === 'release' ? 'grass' : 'command')}</span>
            <div class="latest-main">
              <div class="latest-name">${PCL.esc(v.id)}</div>
              <div class="latest-sub">最新${kind === 'release' ? '正式版' : '预览版'}，发布于 ${fmtDate(v.releaseTime)}</div>
            </div>
          </div>`
        : '<div class="latest-row disabled"><div class="latest-main"><div class="latest-sub">版本清单加载中…</div></div></div>';

    const group = (key, label, list) => {
      const expanded = !!open[key];
      const rows = expanded
        ? list
            .map(
              (v) => `<div class="ver-row" data-gv="${PCL.esc(v.id)}">
                <span class="ver-id">${PCL.esc(v.id)}</span>
                <span class="ver-date">${fmtDate(v.releaseTime)}</span>
              </div>`
            )
            .join('')
        : '';
      return `<div class="ver-group ${expanded ? 'open' : ''}" data-group="${key}">
        <div class="ver-head" data-toggle="${key}">
          <span class="ver-title">${label} <span class="ver-count">(${list.length})</span></span>
          <span class="ver-chev">${Icons.chevron}</span>
        </div>
        <div class="ver-body">${rows}</div>
      </div>`;
    };

    if (pd.selectedGv) {
      return `
      <div class="dl-head">
        <div>
          <div class="title">自动安装</div>
          <div class="desc">已选择 <b style="color:var(--text-2)">${PCL.esc(pd.selectedGv)}</b>，点下面任意一项就能装原版或带加载器的修改版。</div>
        </div>
      </div>
      <div class="card ver-picked">
        <div class="ver-picked-main">
          <span class="latest-block">${PCL.blockIcon('grass')}</span>
          <div>
            <div class="tiny muted">已选 Minecraft 版本</div>
            <div class="ver-picked-id">${PCL.esc(pd.selectedGv)}</div>
          </div>
        </div>
        <button class="btn small" id="btnReselectVer">重新选择版本</button>
      </div>
      ${moddedCardHtml(pd.selectedGv)}`;
    }

    return `
    <div class="dl-head">
      <div>
        <div class="title">自动安装</div>
        <div class="desc">先点一个版本，下面就能点选原版 Minecraft、Fabric、Forge、NeoForge、Quilt、OptiFine 来安装。</div>
      </div>
    </div>
    <div class="card latest-card">
      <div class="card-title">最新版本 <span class="sub" style="font-weight:400;font-size:11px;color:var(--text-3);margin-left:6px">点版本后显示可安装项</span></div>
      ${latestRow(latestRelease, 'release')}
      ${latestRow(latestSnap, 'snapshot')}
    </div>
    <div class="ver-groups">
      ${group('release', '正式版', releases)}
      ${group('snapshot', '预览版', snaps)}
      ${group('old', '远古版', old)}
      ${group('fool', '愚人节版', fools)}
    </div>`;
  }

  const FOOL_IDS = new Set([
    '15w14a', '3D Shareware v1.34', '20w14∞', '22w13oneBlockAt', '23w13a_or_b',
    '24w14potato', '25w14craftmine', '1.RV-Pre1', '23w13a_or_b_2',
  ]);
  function isFool(id) {
    return FOOL_IDS.has(id) || /craftmine|potato|oneblock|shareware|∞/i.test(id || '');
  }

  function mountAuto(root, state) {
    const pd = state.pageData;
    PCL.$('#btnRetryManifest', root)?.addEventListener('click', async () => {
      pd.manifestError = null;
      pd.manifestLoading = true;
      PCL.render();
      await loadManifest(state);
      PCL.render();
    });
    if (!pd.javaList) {
      API.java
        .detect()
        .then((list) => {
          pd.javaList = list;
        })
        .catch(() => {});
    }

    PCL.$('#btnReselectVer', root)?.addEventListener('click', () => {
      pd.selectedGv = '';
      PCL.render();
    });

    PCL.$$('[data-loader-quick]', root).forEach((el) =>
      el.addEventListener('click', () => openLoaderWizard(state, el.dataset.loaderQuick || '', el.dataset.gv || pd.selectedGv || ''))
    );

    PCL.$$('[data-gv]', root).forEach((el) =>
      el.addEventListener('click', () => {
        pd.selectedGv = el.dataset.gv || '';
        pd.dlOpen = {};
        PCL.render();
      })
    );

    PCL.$$('[data-toggle]', root).forEach((el) =>
      el.addEventListener('click', () => {
        pd.dlOpen = pd.dlOpen || {};
        pd.dlOpen[el.dataset.toggle] = !pd.dlOpen[el.dataset.toggle];
        PCL.render();
      })
    );
  }

  async function openInstallModal(state, gv) {
    const pd = state.pageData;
    pd.gameVersion = gv;
    const javas = pd.javaList || [];
    const need = javaNeeded(pd, gv);
    const javaReady = javas.find((j) => j.major === need) || javas.find((j) => j.major > need);

    const body = `
      <div class="set-row"><label>游戏版本</label><input class="input" value="${PCL.esc(gv)}" readonly /></div>
      <div class="set-row"><label>加载器</label>
        <select class="select" id="imLoader">
          <option value="">原版</option>
          <option value="fabric">Fabric</option>
          <option value="quilt">Quilt</option>
          <option value="forge">Forge</option>
          <option value="neo">NeoForge</option>
          <option value="optifine">OptiFine</option>
        </select>
      </div>
      <div id="imLoaderBox"></div>
      <div class="set-row"><label>安装后名称</label><input class="input" id="imName" value="${PCL.esc(gv)}" /></div>
      <div class="tiny muted mt-8">该版本需要 Java ${need} · ${
        javaReady ? `已找到 Java ${javaReady.major}` : '本机未检测到，安装后启动时会自动下载'
      }</div>`;

    PCL.modal({
      title: '安装游戏',
      width: 520,
      body,
      footer: '<button class="btn" data-close>取消</button><button class="btn primary" id="imInstall">开始安装</button>',
      onMount: (wrap, close) => {
        const loaderSel = PCL.$('#imLoader', wrap);
        const box = PCL.$('#imLoaderBox', wrap);
        const nameInput = PCL.$('#imName', wrap);

        const refreshLoaderBox = async (loader) => {
          if (!loader) {
            box.innerHTML = '';
            nameInput.value = gv;
            return;
          }
          if (loader === 'fabric') {
            if (!pd.fabricLoaders) await loadFabric(state);
            const opts = (pd.fabricLoaders || [])
              .map((l) => `<option value="${PCL.esc(l.version)}">${PCL.esc(l.version)}${l.stable ? '（推荐）' : ''}</option>`)
              .join('');
            box.innerHTML = `<div class="set-row"><label>Fabric 版本</label><select class="select" id="imFab">${opts}</select></div>
              <div class="tiny muted mt-6">按 PCL 习惯，安装 Fabric 时会自动下载并安装 Fabric API。</div>`;
            nameInput.value = `${gv}-Fabric ${pd.fabricLoader || ''}`.trim();
          } else if (loader === 'quilt') {
            box.innerHTML = '<div class="set-row"><label>Quilt 版本</label><select class="select" id="imQuilt"><option>加载中…</option></select></div>';
            const r = await API.quilt.list(gv);
            if (loaderSel.value !== 'quilt') return;
            const opts = (r.versions || [])
              .map((l) => `<option value="${PCL.esc(l.version)}">${PCL.esc(l.version)}${l.stable ? '（推荐）' : ''}</option>`)
              .join('');
            box.innerHTML = `<div class="set-row"><label>Quilt 版本</label><select class="select" id="imQuilt">${opts || '<option value="">暂无可用版本</option>'}</select></div>`;
            nameInput.value = `${gv}-Quilt ${((r.versions || [])[0] || {}).version || ''}`.trim();
          } else if (loader === 'optifine') {
            box.innerHTML = '<div class="set-row"><label>OptiFine 版本</label><select class="select" id="imOF"><option>加载中…</option></select></div>';
            const r = await API.optifine.list(gv);
            if (loaderSel.value !== 'optifine') return;
            const opts = (r.versions || [])
              .map((v) => `<option value="${PCL.esc(v.edition)}">${PCL.esc(v.edition)}</option>`)
              .join('');
            box.innerHTML = `<div class="set-row"><label>OptiFine 版本</label><select class="select" id="imOF">${
              opts || `<option value="">${PCL.esc(r.error || '暂无该版本的 OptiFine')}</option>`
            }</select></div><div class="tiny muted mt-6">从 optifine.net 官方下载并调用官方安装器，需要 Java 8+。</div>`;
            nameInput.value = `${gv}-OptiFine ${((r.versions || [])[0] || {}).edition || ''}`.trim();
          } else if (loader === 'forge') {
            box.innerHTML = '<div class="set-row"><label>Forge 版本</label><select class="select" id="imForge"><option>加载中…</option></select></div>';
            await loadForge(state);
            if (loaderSel.value !== 'forge') return;
            const opts = (pd.forgeVersions || [])
              .map((f) => `<option value="${PCL.esc(f.version)}">${PCL.esc(f.version)}${f.recommended ? '（推荐）' : ''}</option>`)
              .join('');
            box.innerHTML = `<div class="set-row"><label>Forge 版本</label><select class="select" id="imForge">${
              opts || '<option value="">暂无可用版本</option>'
            }</select></div>${
              pd.forgeError
                ? `<div class="tiny" style="color:var(--danger);line-height:1.7;word-break:break-all">${PCL.esc(pd.forgeError)}</div>
                   <button class="btn small mt-8" id="btnRetryForge">重新获取</button>`
                : ''
            }`;
            PCL.$('#btnRetryForge', wrap)?.addEventListener('click', () => refreshLoaderBox('forge'));
            nameInput.value = `${gv}-Forge ${pd.forgeVersion || ''}`.trim();
          } else {
            box.innerHTML = '<div class="set-row"><label>NeoForge 版本</label><select class="select" id="imNeo"><option>加载中…</option></select></div>';
            await loadNeo(state);
            if (loaderSel.value !== 'neo') return;
            const opts = (pd.neoVersions || [])
              .map((n) => `<option value="${PCL.esc(n.version)}">${PCL.esc(n.version)}</option>`)
              .join('');
            box.innerHTML = `<div class="set-row"><label>NeoForge 版本</label><select class="select" id="imNeo">${
              opts || '<option value="">暂无可用版本</option>'
            }</select></div>${
              pd.neoError
                ? `<div class="tiny" style="color:var(--danger);line-height:1.7;word-break:break-all">${PCL.esc(pd.neoError)}</div>
                   <button class="btn small mt-8" id="btnRetryNeo">重新获取</button>`
                : ''
            }`;
            PCL.$('#btnRetryNeo', wrap)?.addEventListener('click', () => refreshLoaderBox('neo'));
            nameInput.value = `${gv}-NeoForge ${pd.neoVersion || ''}`.trim();
          }
        };

        loaderSel.addEventListener('change', () => refreshLoaderBox(loaderSel.value));

        PCL.$('#imInstall', wrap).addEventListener('click', async (e) => {
          const btn = e.currentTarget;
          const loader = loaderSel.value;
          btn.disabled = true;
          btn.textContent = '安装中…';
          try {
            if (loader === 'fabric') {
              const lv = PCL.$('#imFab', wrap).value;
              const r = await API.install.fabric({ gameVersion: gv, loaderVersion: lv, installBase: true, name: nameInput.value.trim() });
              await afterInstall(state, r);
            } else if (loader === 'quilt') {
              const lv = PCL.$('#imQuilt', wrap).value;
              if (!lv) throw new Error('暂无可用 Quilt 版本');
              const r = await API.quilt.install({ gameVersion: gv, loaderVersion: lv, installBase: true, name: nameInput.value.trim() });
              await afterInstall(state, r);
            } else if (loader === 'optifine') {
              const edition = PCL.$('#imOF', wrap).value;
              if (!edition) throw new Error('暂无可用 OptiFine 版本');
              const r = await API.optifine.install({ mcVersion: gv, edition, name: nameInput.value.trim() });
              await afterInstall(state, r);
            } else if (loader === 'forge') {
              const fv = PCL.$('#imForge', wrap).value;
              if (!fv) throw new Error('暂无可用 Forge 版本');
              const r = await API.forge.install({ mcVersion: gv, forgeVersion: fv, kind: 'forge', name: nameInput.value.trim() });
              await afterInstall(state, r);
            } else if (loader === 'neo') {
              const nv = PCL.$('#imNeo', wrap).value;
              if (!nv) throw new Error('暂无可用 NeoForge 版本');
              const r = await API.forge.install({ mcVersion: gv, neoVersion: nv, kind: 'neoforge', name: nameInput.value.trim() });
              await afterInstall(state, r);
            } else {
              const r = await API.install.version(gv, nameInput.value.trim());
              await afterInstall(state, r);
            }
            close();
          } catch (err) {
            PCL.toast(String(err.message || err).replace(/^Error invoking remote method .*?: /, ''), 'error', 5000);
            btn.disabled = false;
            btn.textContent = '开始安装';
          }
          PCL.render();
        });
      },
    });
  }

/** PCL 风格加载器向导：先选游戏版本，再选加载器版本 */
  function openLoaderWizard(state, loaderId, presetGv = '') {
    const pd = state.pageData;
    const exists = LOADER_QUICK.some((l) => l.id === loaderId);
    const loader = exists ? loaderId : '';
    const meta = LOADER_QUICK.find((l) => l.id === loader) || LOADER_QUICK[0];
    const releases = (pd.gameVersions || []).filter((v) => v.type === 'release');
    const allIds = releases.map((v) => v.id);
    if (!allIds.length) return PCL.toast('版本清单还没有加载好，请稍后再试', 'error');
    const preset = String(presetGv || '').trim();
    const selectIds = preset && !allIds.includes(preset) ? [preset, ...allIds] : allIds;
    const defaultGv = preset || selectIds[0];

    PCL.modal({
      title: `安装 ${meta.label}`,
      width: 540,
      body: `
        <div class="lw-head">
          <span class="lw-ico ${meta.cls || ''}">${PCL.blockIcon(meta.block)}</span>
          <div class="lw-info">
            <div class="lw-title">${PCL.esc(meta.label)}<em class="lw-tag ${meta.tagCls || ''}">${PCL.esc(meta.tag)}</em></div>
            <div class="lw-desc">${PCL.esc(meta.desc)}</div>
          </div>
        </div>
        <div class="set-row"><label>游戏版本</label><select class="select" id="lwGame"></select></div>
        <div id="lwBox"></div>
        <div class="set-row"><label>安装后名称</label><input class="input" id="lwName" value="${PCL.esc(defaultGv)}" /></div>
        <div class="lw-msg" id="lwMsg"></div>`,
      footer: '<button class="btn" data-close>取消</button><button class="btn primary" id="lwInstall" disabled>开始安装</button>',
      onMount: (wrap, close) => {
        const gameSel = PCL.$('#lwGame', wrap);
        const box = PCL.$('#lwBox', wrap);
        const nameInput = PCL.$('#lwName', wrap);
        const msg = PCL.$('#lwMsg', wrap);
        const installBtn = PCL.$('#lwInstall', wrap);
        let reqSeq = 0;
        let loaderVersion = '';
        let fabricApiBox = null;
        let busy = false;

        const setMsg = (text, cls = '') => {
          msg.className = 'lw-msg' + (cls ? ' ' + cls : '');
          msg.textContent = text || '';
        };
        const loadingHtml = (text) =>
          `<div class="lw-loading"><span class="spinner sm"></span><span>${PCL.esc(text)}</span></div>`;
        const setGames = (ids, selected) => {
          const list = ids && ids.length ? ids : selectIds;
          gameSel.innerHTML = list
            .map((id) => `<option value="${PCL.esc(id)}">${PCL.esc(id)}${id === allIds[0] ? '（最新正式版）' : ''}</option>`)
            .join('');
          if (selected && list.includes(selected)) gameSel.value = selected;
        };
        const loaderNameFor = (gv, ver) => {
          if (loader === 'fabric') return `${gv}-Fabric ${ver}`.trim();
          if (loader === 'quilt') return `${gv}-Quilt ${ver}`.trim();
          if (loader === 'forge') return `${gv}-Forge ${ver}`.trim();
          if (loader === 'neo') return `${gv}-NeoForge ${ver}`.trim();
          if (loader === 'optifine') return `${gv}-OptiFine ${ver}`.trim();
          return gv;
        };
        const renderVerSelect = (label, list, recommendedIdx = 0, extraHtml = '') => {
          const opts = list
            .map((x) => `<option value="${PCL.esc(x.value)}">${PCL.esc(x.label)}</option>`)
            .join('');
          box.innerHTML = `<div class="set-row"><label>${PCL.esc(label)}</label><select class="select" id="lwVer">${opts}</select></div>${extraHtml}`;
          const verSel = PCL.$('#lwVer', wrap);
          if (recommendedIdx > 0 && recommendedIdx < list.length) verSel.value = list[recommendedIdx].value;
          const gv = gameSel.value;
          const sync = () => {
            loaderVersion = verSel.value;
            nameInput.value = loaderNameFor(gv, verSel.value);
          };
          verSel.addEventListener('change', sync);
          sync();
          fabricApiBox = PCL.$('#lwFabApi', wrap);
          installBtn.disabled = false;
        };
        const fail = (text) => {
          reqSeq++;
          box.innerHTML = '';
          setMsg(text, 'err');
          installBtn.disabled = true;
        };

        /* ---- Fabric ---- */
        async function loadFabricFor(gv) {
          const seq = ++reqSeq;
          installBtn.disabled = true;
          box.innerHTML = loadingHtml('正在读取 Fabric 版本…');
          setMsg('');
          try {
            if (!pd.fabricLoaders) await loadFabric(state);
            if (seq !== reqSeq) return;
            const list = (pd.fabricLoaders || []).map((l) => ({
              value: l.version,
              label: `${l.version}${l.stable ? '（推荐）' : ''}`,
            }));
            if (!list.length) throw new Error('没有读取到 Fabric 版本');
            const stableIdx = Math.max(0, (pd.fabricLoaders || []).findIndex((l) => l.stable));
            renderVerSelect(
              'Fabric 版本',
              list,
              stableIdx,
              '<label class="lw-check"><input type="checkbox" id="lwFabApi" checked><span>同时安装 Fabric API（大多数 Fabric Mod 的前置）</span></label>'
            );
            setMsg('安装会自动下载原版底座与 Fabric，写入独立版本，不改动原版。');
          } catch (e) {
            if (seq !== reqSeq) return;
            fail('Fabric 版本读取失败：' + lwErr(e));
          }
        }
        async function initFabric() {
          setGames(selectIds, defaultGv);
          const seq = ++reqSeq;
          setMsg('正在读取 Fabric 支持的版本…');
          try {
            if (!pd.fabricGameIds) {
              const games = await API.fabric.games();
              pd.fabricGameIds = new Set((games || []).map((g) => g.id));
            }
            if (seq !== reqSeq) return;
            const supported = selectIds.filter((id) => pd.fabricGameIds.has(id));
            if (preset && !supported.includes(preset)) {
              setGames(supported, supported[0]);
              fail(`Fabric 暂不支持 ${preset}${supported.length ? '，可以在上方换一个版本' : ''}`);
              return;
            }
            if (supported.length) setGames(supported, preset || supported[0]);
          } catch (e) {
            /* 保留全部正式版 */
          }
          if (seq !== reqSeq) return;
          await loadFabricFor(gameSel.value);
        }

        /* ---- Forge / NeoForge ---- */
        async function fetchForgeLike(gv) {
          if (loader === 'forge') {
            if (!pd.lwForgeCache) pd.lwForgeCache = {};
            if (pd.lwForgeCache[gv]) return pd.lwForgeCache[gv];
            const r = await API.forge.versions(gv);
            if (r && r.error) throw new Error(r.error);
            const list = Array.isArray(r) ? r : [];
            if (list.length) pd.lwForgeCache[gv] = list;
            return list;
          }
          if (!pd.lwNeoCache) pd.lwNeoCache = {};
          if (pd.lwNeoCache[gv]) return pd.lwNeoCache[gv];
          const r = await API.forge.neoVersions(gv);
          if (r && r.error) throw new Error(r.error);
          const list = Array.isArray(r) ? r : [];
          if (list.length) pd.lwNeoCache[gv] = list;
          return list;
        }
        function renderForgeLike(gv, list) {
          const items = list.map((x) => ({
            value: x.version,
            label: `${x.version}${x.recommended ? '（推荐）' : x.latest ? '（最新）' : ''}`,
          }));
          const idx = Math.max(0, list.findIndex((x) => x.recommended || x.latest));
          renderVerSelect(`${meta.label} 版本`, items, idx);
          setMsg(`安装会自动补齐 ${meta.label} 依赖库并生成独立版本，原版和已有版本都会保留。`);
        }
        async function loadForgeLikeFor(gv) {
          const seq = ++reqSeq;
          installBtn.disabled = true;
          box.innerHTML = loadingHtml(`正在读取 ${meta.label} ${gv} 版本…`);
          setMsg('');
          try {
            const list = await fetchForgeLike(gv);
            if (seq !== reqSeq) return;
            if (!list.length) throw new Error(`${gv} 暂时没有可用的 ${meta.label} 版本`);
            renderForgeLike(gv, list);
          } catch (e) {
            if (seq !== reqSeq) return;
            fail(`${gv} 的 ${meta.label} 版本读取失败：${lwErr(e)}。可以在上方换一个游戏版本再试。`);
          }
        }
        async function initForgeLike() {
          setGames(selectIds, defaultGv);
          if (preset) {
            const seq = ++reqSeq;
            installBtn.disabled = true;
            box.innerHTML = loadingHtml(`正在读取 ${meta.label} ${preset} 版本…`);
            setMsg('');
            try {
              const list = await fetchForgeLike(preset);
              if (seq !== reqSeq) return;
              if (!list.length) throw new Error(`${preset} 暂时没有可用的 ${meta.label} 版本`);
              renderForgeLike(preset, list);
            } catch (e) {
              if (seq !== reqSeq) return;
              fail(`${preset} 的 ${meta.label} 版本读取失败：${lwErr(e)}。可以在上方换一个游戏版本再试。`);
            }
            return;
          }
          const seq = ++reqSeq;
          // NeoForge 通常比最新正式版慢 1~2 个版本，从较新的版本开始自动找第一个能装的
          let order = allIds.slice();
          if (loader === 'neo' && allIds.length > 4) {
            order = [...allIds.slice(2, 5), ...allIds.slice(0, 2), ...allIds.slice(5)];
          }
          let lastErr = '';
          for (const gv of order.slice(0, loader === 'neo' ? 6 : 4)) {
            if (seq !== reqSeq) return;
            setMsg(`正在查找可用的 ${meta.label} 版本（${gv}）…`);
            try {
              const list = await fetchForgeLike(gv);
              if (!list.length) {
                lastErr = `${gv} 没有可用版本`;
                continue;
              }
              if (seq !== reqSeq) return;
              setGames(allIds, gv);
              renderForgeLike(gv, list);
              return;
            } catch (e) {
              lastErr = lwErr(e);
            }
          }
          if (seq !== reqSeq) return;
          fail(`没有找到可用的 ${meta.label}：${lastErr || '最近几个版本都没有构建'}。可以在上方换一个游戏版本再试。`);
        }

        /* ---- Quilt ---- */
        async function loadQuiltFor(gv) {
          const seq = ++reqSeq;
          installBtn.disabled = true;
          box.innerHTML = loadingHtml(`正在读取 Quilt ${gv} 版本…`);
          setMsg('');
          try {
            const r = await API.quilt.list(gv);
            if (seq !== reqSeq) return;
            if (r && r.error) throw new Error(r.error);
            const vers = (r && r.versions) || [];
            if (!vers.length) throw new Error(`${gv} 暂时没有可用的 Quilt 版本`);
            const list = vers.map((l) => ({
              value: l.version,
              label: `${l.version}${l.stable ? '（推荐）' : ''}`,
            }));
            const stableIdx = Math.max(0, vers.findIndex((l) => l.stable));
            renderVerSelect('Quilt 版本', list, stableIdx);
            setMsg('Quilt 与大多数 Fabric Mod 兼容；安装会新建独立版本，不改动原版。');
          } catch (e) {
            if (seq !== reqSeq) return;
            fail(`${gv} 的 Quilt 版本读取失败：${lwErr(e)}。可以在上方换一个游戏版本再试。`);
          }
        }
        async function initQuilt() {
          setGames(selectIds, defaultGv);
          if (preset) {
            await loadQuiltFor(preset);
            return;
          }
          const seq = ++reqSeq;
          for (const gv of allIds.slice(0, 4)) {
            if (seq !== reqSeq) return;
            box.innerHTML = loadingHtml(`正在查找可用的 Quilt 版本（${gv}）…`);
            setMsg('');
            try {
              const r = await API.quilt.list(gv);
              if (seq !== reqSeq) return;
              if (r && r.error) throw new Error(r.error);
              const vers = (r && r.versions) || [];
              if (!vers.length) continue;
              setGames(allIds, gv);
              const list = vers.map((l) => ({
                value: l.version,
                label: `${l.version}${l.stable ? '（推荐）' : ''}`,
              }));
              const stableIdx = Math.max(0, vers.findIndex((l) => l.stable));
              renderVerSelect('Quilt 版本', list, stableIdx);
              setMsg('Quilt 与大多数 Fabric Mod 兼容；安装会新建独立版本，不改动原版。');
              return;
            } catch (e) {
              /* 试下一个 */
            }
          }
          if (seq !== reqSeq) return;
          fail('没有找到可用的 Quilt 版本。可以在上方换一个游戏版本再试。');
        }

        /* ---- OptiFine ---- */
        function renderOptifineFor(gv) {
          const all = pd.lwOptiAll || [];
          const editions = [...new Set(all.filter((x) => x.mcVersion === gv).map((x) => x.edition))];
          if (!editions.length) {
            fail(`${gv} 暂时没有可用的 OptiFine 版本。`);
            return;
          }
          const list = editions.map((e) => ({ value: e, label: e }));
          renderVerSelect('OptiFine 版本', list, 0);
          setMsg('OptiFine 会调用官方安装器生成独立版本，需要 Java 8 或更高版本。');
        }
        async function initOptifine() {
          const seq = ++reqSeq;
          box.innerHTML = loadingHtml('正在读取 OptiFine 版本列表…');
          setMsg('');
          try {
            const r = await API.optifine.list('');
            if (seq !== reqSeq) return;
            if (r && r.error) throw new Error(r.error);
            const entries = (r && r.versions) || [];
            if (!entries.length) throw new Error('没有读取到 OptiFine 版本');
            pd.lwOptiAll = entries;
            const supported = selectIds.filter((id) => entries.some((x) => x.mcVersion === id));
            if (!supported.length) throw new Error('没有和当前正式版匹配的 OptiFine 版本');
            if (preset && !supported.includes(preset)) {
              setGames(supported, supported[0]);
              fail(`${preset} 暂时没有可用的 OptiFine 版本，可以在上方换一个游戏版本。`);
              return;
            }
            setGames(supported, preset || supported[0]);
            renderOptifineFor(gameSel.value);
          } catch (e) {
            if (seq !== reqSeq) return;
            fail('OptiFine 版本读取失败：' + lwErr(e));
          }
        }

        /* ---- 原版 ---- */
        function initVanilla() {
          setGames(selectIds, defaultGv);
          box.innerHTML = '<div class="lw-loading" style="padding:6px 0 2px"><span>将安装纯净原版 Minecraft，不附带加载器。</span></div>';
          nameInput.value = gameSel.value;
          setMsg(`该版本需要 Java ${javaNeeded(pd, gameSel.value)}；缺少时会在启动前自动下载。`);
          installBtn.disabled = false;
        }

        gameSel.addEventListener('change', () => {
          const gv = gameSel.value;
          if (loader === 'fabric') loadFabricFor(gv);
          else if (loader === 'forge' || loader === 'neo') loadForgeLikeFor(gv);
          else if (loader === 'quilt') loadQuiltFor(gv);
          else if (loader === 'optifine') {
            reqSeq++;
            renderOptifineFor(gv);
          } else {
            nameInput.value = gv;
            setMsg(`该版本需要 Java ${javaNeeded(pd, gv)}；缺少时会在启动前自动下载。`);
          }
        });

        if (loader === 'fabric') initFabric();
        else if (loader === 'forge' || loader === 'neo') initForgeLike();
        else if (loader === 'quilt') initQuilt();
        else if (loader === 'optifine') initOptifine();
        else initVanilla();

        installBtn.addEventListener('click', async () => {
          if (busy) return;
          const gv = gameSel.value;
          if (!gv) return;
          const name = nameInput.value.trim();
          busy = true;
          installBtn.disabled = true;
          installBtn.textContent = '安装中…';
          try {
            let r;
            if (loader === 'fabric') {
              if (!loaderVersion) throw new Error('请先选择 Fabric 版本');
              r = await API.install.fabric({
                gameVersion: gv,
                loaderVersion,
                installBase: true,
                name,
                withFabricApi: !fabricApiBox || fabricApiBox.checked,
              });
            } else if (loader === 'quilt') {
              if (!loaderVersion) throw new Error('请先选择 Quilt 版本');
              r = await API.quilt.install({ gameVersion: gv, loaderVersion, installBase: true, name });
            } else if (loader === 'optifine') {
              if (!loaderVersion) throw new Error('请先选择 OptiFine 版本');
              r = await API.optifine.install({ mcVersion: gv, edition: loaderVersion, name });
            } else if (loader === 'forge') {
              if (!loaderVersion) throw new Error('请先选择 Forge 版本');
              r = await API.forge.install({ mcVersion: gv, forgeVersion: loaderVersion, kind: 'forge', name });
            } else if (loader === 'neo') {
              if (!loaderVersion) throw new Error('请先选择 NeoForge 版本');
              r = await API.forge.install({ mcVersion: gv, neoVersion: loaderVersion, kind: 'neoforge', name });
            } else {
              r = await API.install.version(gv, name);
            }
            if (r && r.ok === false) throw new Error(r.error || '安装失败');
            await afterInstall(state, r);
            close();
          } catch (e) {
            busy = false;
            installBtn.disabled = false;
            installBtn.textContent = '开始安装';
            const text = lwErr(e);
            setMsg(text, 'err');
            PCL.toast(text, 'error', 5000);
          }
          PCL.render();
        });
      },
    });
  }

  async function afterInstall(state, r) {
    if (!r) return;
    if (r.ok === false) {
      PCL.toast(r.error || '安装失败', 'error', 6000);
      return;
    }
    const id = r.id || (state.pageData.loader === '' ? state.pageData.gameVersion : '');
    if (id) {
      await PCL.saveSettings({ version: id });
      state.versions = await API.versions.list();
      PCL.toast(`已安装 ${id}`, 'success', 3000);
    }
  }

  async function loadForge(state) {
    const pd = state.pageData;
    pd.forgeVersions = [];
    pd.forgeVersion = '';
    pd.forgeError = '';
    try {
      const list = await API.forge.versions(pd.gameVersion || (pd.gameVersions && pd.gameVersions[0].id));
      if (list && list.error) {
        pd.forgeError = String(list.error);
        PCL.toast('Forge 版本列表获取失败：' + pd.forgeError, 'error', 4500);
        return;
      }
      pd.forgeVersions = Array.isArray(list) ? list : [];
      if (!pd.forgeVersions.length) throw new Error('没有可用的 Forge 版本');
      const rec = pd.forgeVersions.find((f) => f.recommended) || pd.forgeVersions.find((f) => f.latest) || pd.forgeVersions[0];
      pd.forgeVersion = rec ? rec.version : '';
    } catch (e) {
      pd.forgeVersions = [];
      pd.forgeError = String(e && e.message ? e.message : e);
      PCL.toast('Forge 版本列表获取失败：' + pd.forgeError, 'error', 4500);
    }
  }

  async function loadNeo(state) {
    const pd = state.pageData;
    pd.neoVersions = [];
    pd.neoVersion = '';
    pd.neoError = '';
    try {
      const list = await API.forge.neoVersions(pd.gameVersion || (pd.gameVersions && pd.gameVersions[0].id));
      if (list && list.error) {
        pd.neoError = String(list.error);
        PCL.toast('NeoForge 版本列表获取失败：' + pd.neoError, 'error', 4500);
        return;
      }
      pd.neoVersions = Array.isArray(list) ? list : [];
      if (!pd.neoVersions.length) throw new Error('没有可用的 NeoForge 版本');
      pd.neoVersion = pd.neoVersions[0].version;
    } catch (e) {
      pd.neoVersions = [];
      pd.neoError = String(e && e.message ? e.message : e);
      PCL.toast('NeoForge 版本列表获取失败：' + pd.neoError, 'error', 4500);
    }
  }

  /* ---------------------- 手动安装 ---------------------- */
  function manualHtml() {
    return `
    <div class="dl-head">
      <div>
        <div class="title">手动安装</div>
        <div class="desc">把官方的版本文件夹（含 .json 与 .jar）放进 versions 目录，启动器会自动识别。</div>
      </div>
      <button class="btn" id="btnOpenVersions">${Icons.folder}打开 versions 目录</button>
    </div>
    <div class="card">
      <div class="card-title">目录结构</div>
      <pre style="font:12px/1.8 'Cascadia Mono',Consolas,monospace;color:var(--text-2);margin:0;white-space:pre-wrap">.minecraft/
└── versions/
    └── 1.21.4/
        ├── 1.21.4.json
        ├── 1.21.4.jar
        └── natives/</pre>
      <div class="tiny muted mt-12" style="line-height:1.8">
        支持带 inheritsFrom 的衍生版本（Fabric、Forge、OptiFine、整合包），启动器会自动合并父版本的依赖库与启动参数。
      </div>
    </div>`;
  }

  function mountManual(root) {
    PCL.$('#btnOpenVersions', root)?.addEventListener('click', () => API.versions.open(''));
  }

  /* ---------------------- Mod / 资源包搜索 ---------------------- */
  const CONTENT_META = {
    mod: { key: 'modSearch', queryKey: 'modQuery', type: 'mod', title: 'Mod 下载', desc: '进入页面默认按下载量展示热门 Mod；下载会落到当前版本的 mods 目录，请确认版本与加载器匹配。', ph: '搜索 Mod，例如 sodium、create；留空查看热门…' },
    datapack: { key: 'datapackSearch', queryKey: 'datapackQuery', type: 'datapack', title: '数据包下载', desc: '进入页面默认展示热门数据包；下载会落到当前版本的 datapacks 目录，适用于刷怪、地形、配方等原版扩展。', ph: '搜索数据包，例如 terralith、tectonic；留空查看热门…' },
    resource: { key: 'resourceSearch', queryKey: 'resourceQuery', type: 'resourcepack', title: '资源包下载', desc: '进入页面默认展示热门资源包；下载会落到当前版本的 resourcepacks 目录。', ph: '搜索资源包，例如 faithful、fresh animations；留空查看热门…' },
    shader: { key: 'shaderSearch', queryKey: 'shaderQuery', type: 'shader', title: '光影包下载', desc: '进入页面默认展示热门光影包；下载会落到当前版本的 shaderpacks 目录，需要 Iris 或 OptiFine 才能生效。', ph: '搜索光影，例如 complementary、bsl；留空查看热门…' },
  };

  function searchHtml(state, tab) {
    const pd = state.pageData;
    const meta = CONTENT_META[tab] || CONTENT_META.mod;
    const key = meta.key;
    const res = pd[key];
    const kind = meta.type;
    const query = String(pd[meta.queryKey] || '').trim();
    const source = tab === 'mod' ? (pd.modSource || 'modrinth') : 'modrinth';
    const loading = !!pd[key + 'Loading'];
    const isHot = !query;

    const cards = res && res.hits
      ? res.hits
          .map(
            (h) => `<div class="result-card" data-project="${PCL.esc(h.id || h.slug)}" data-title="${PCL.esc(h.title)}">
            ${h.icon ? `<img class="cover" src="${PCL.esc(h.icon)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" />` : `<div class="cover" style="display:grid;place-items:center;color:var(--accent)">${Icons.box}</div>`}
            <div class="rc-main">
              <div class="rc-title">${PCL.esc(h.title)}</div>
              <div class="rc-desc">${PCL.esc(h.description || '')}</div>
              <div class="rc-foot">
                <span class="ellipsis">${PCL.esc(h.author || '')} · ↓ ${PCL.fmtNum(h.downloads)}</span>
                <button class="btn small outline" data-install="${PCL.esc(h.id || h.slug)}" data-file="${PCL.esc(h.fileId || '')}">下载</button>
              </div>
            </div>
          </div>`
          )
          .join('')
      : '';

    const err = pd[key + 'Error'];
    const currentId = (PCL.currentVersion() && PCL.currentVersion().id) || state.settings.version || '';
    const snapshot = /snapshot|pre-release|pre\d|^w\d|rc\d/i.test(currentId);
    const emptyText = tab === 'mod' && snapshot && !isHot
      ? `没有找到支持 ${PCL.esc(gameVersionOfCurrent(state))} 的 Mod。当前版本是快照（${PCL.esc(currentId)}），${source === 'curseforge' ? 'CurseForge' : 'Modrinth'} 通常不收录快照；请切换到正式版后再搜索。`
      : isHot
        ? '暂时没有可用的热门推荐，检查网络后重试'
        : '没有找到相关项目，换个关键词试试';
    const totalHits = res && Number(res.total) > 0 ? Number(res.total) : 0;
    const shown = res && res.hits ? res.hits.length : 0;
    const nextOffset = res && Number.isFinite(Number(res.nextOffset)) ? Number(res.nextOffset) : shown;
    const canMore = tab !== 'pack' && (source === 'modrinth' || tab === 'mod') && totalHits > shown && nextOffset < totalHits && shown > 0;
    const loadMoreHtml = canMore
      ? `<div class="load-more"><button class="btn outline" id="btnLoadMore" ${pd[key + 'LoadingMore'] ? 'disabled' : ''}>${
          pd[key + 'LoadingMore'] ? '正在加载…' : `加载更多（已显示 ${shown} / ${PCL.fmtNum(totalHits)}）`
        }</button></div>`
      : '';
    const errorBody = err
      ? `<div class="empty">搜索失败：${PCL.esc(String(err).replace(/^Error invoking remote method .*?: /, ''))}<div style="margin-top:10px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap"><button class="btn small" data-retry>重试</button></div></div>`
      : loading
        ? `<div class="empty">正在加载${isHot ? '热门推荐' : '搜索结果'}…</div>`
        : res
          ? cards
            ? `<div class="result-grid">${cards}</div>${loadMoreHtml}`
            : `<div class="empty">${emptyText}</div>`
          : `<div class="empty">${query ? '点击“搜索”获取结果' : '正在加载热门推荐…'}</div>`;

    const body = errorBody;

    const sourceRow = tab === 'mod'
      ? `<div class="source-row">
          <span class="tiny muted">内容源</span>
          <button class="btn small ${source === 'modrinth' ? 'primary' : 'outline'}" data-cfsrc="modrinth">Modrinth</button>
          <button class="btn small ${source === 'curseforge' ? 'primary' : 'outline'}" data-cfsrc="curseforge">CurseForge</button>
          ${source === 'curseforge' ? `<span class="tiny muted">免 Key 直连 · PCL 同款镜像，热门和搜索都能用</span>` : ''}
        </div>`
      : '';
    return `
    <div class="dl-head">
      <div>
        <div class="title">${meta.title}${isHot ? '<span class="hot-chip">热门</span>' : ''}</div>
        <div class="desc">${meta.desc}</div>
      </div>
    </div>
    ${sourceRow}
    <div class="search-bar">
      <input class="input" id="searchInput" placeholder="${meta.ph}" value="${PCL.esc(query)}" />
      <button class="btn primary" id="btnSearch">${Icons.search}${isHot ? '刷新热门' : '搜索'}</button>
    </div>
    <div class="tiny muted" style="margin-bottom:10px">
      数据来源 ${source === 'curseforge' ? 'CurseForge 免 Key 镜像（PCL 同款）' : 'Modrinth 开放 API'} · ${isHot ? '热门推荐，按下载量排序' : '关键词搜索'} · 当前版本：<b style="color:var(--text-2)">${PCL.esc(state.settings.version || '未选择')}</b>
    </div>
    <div class="card" style="padding:${res && res.hits && res.hits.length ? '12px' : '0'};${res && res.hits && res.hits.length ? '' : 'background:transparent;border-color:transparent;box-shadow:none'}">${body}</div>`;
  }

  /** 进入页面即加载热门，不要求用户先输入关键词 */
  async function loadHotContent(state, tab) {
    const pd = state.pageData;
    const meta = CONTENT_META[tab] || CONTENT_META.mod;
    const key = meta.key;
    if (String(pd[meta.queryKey] || '').trim() || pd[key] || pd[key + 'Loading']) return;
    const source = tab === 'mod' ? (pd.modSource || 'modrinth') : 'modrinth';
    const token = (pd[key + 'Token'] || 0) + 1;
    pd[key + 'Token'] = token;
    pd[key + 'Loading'] = true;
    pd[key + 'LoadingMore'] = false;
    pd[key + 'Error'] = '';
    try {
      if (source === 'curseforge') {
        const r = await API.curseforge.search({ query: '', kind: 'mod', gameVersion: gameVersionOfCurrent(state), loader: loaderOfCurrent(state) });
        if (r && r.ok === false) throw new Error(r.error || 'CurseForge 热门加载失败');
        if (pd[key + 'Token'] !== token) return;
        pd.modSearchKeyless = !!r.keyless;
        const hits = r.hits || [];
        pd[key] = { hits, total: r.total || 0, nextOffset: hits.length };
      } else {
        const r = await API.modrinth.search({
          query: '',
          type: meta.type,
          gameVersion: gameVersionOfCurrent(state),
          loader: meta.type === 'mod' ? loaderOfCurrent(state) : '',
          limit: 18,
          sort: 'downloads',
        });
        if (pd[key + 'Token'] !== token) return;
        const hits = (r && r.hits) || [];
        pd[key] = { ...(r || {}), hits, total: (r && r.total) || 0, nextOffset: hits.length };
      }
    } catch (e) {
      if (pd[key + 'Token'] !== token) return;
      pd[key] = { hits: [] };
      pd[key + 'Error'] = String(e.message || e).replace(/^Error invoking remote method .*?: /, '');
    } finally {
      if (pd[key + 'Token'] === token) {
        pd[key + 'Loading'] = false;
        PCL.render();
      }
    }
  }

  function mountSearch(root, state, tab) {
    const pd = state.pageData;
    const meta = CONTENT_META[tab] || CONTENT_META.mod;
    const input = PCL.$('#searchInput', root);
    const source = () => (tab === 'mod' ? (pd.modSource || 'modrinth') : 'modrinth');

    const doSearch = async () => {
      const q = input.value.trim();
      pd[meta.queryKey] = q;
      const btn = PCL.$('#btnSearch', root);
      // 不禁用按钮：搜索进行中仍可修改关键词再次搜索，由 token 让旧请求结果自动失效
      if (btn) btn.textContent = '搜索中…';
      const token = (pd[meta.key + 'Token'] || 0) + 1;
      pd[meta.key + 'Token'] = token;
      pd[meta.key + 'Loading'] = true;
      // 新搜索会丢弃上一轮“加载更多”请求；不清掉标记会让新结果的“加载更多”永久停在“正在加载…”
      pd[meta.key + 'LoadingMore'] = false;
      pd[meta.key + 'Error'] = '';
      try {
        const gameVersion = gameVersionOfCurrent(state);
        const loader = loaderOfCurrent(state);
        if (source() === 'curseforge') {
          const r = await API.curseforge.search({ query: q, kind: 'mod', gameVersion, loader });
          if (r && r.ok === false) throw new Error(r.error || 'CurseForge 搜索失败');
          if (pd[meta.key + 'Token'] !== token) return;
          pd.modSearchKeyless = !!r.keyless;
          const hits = r.hits || [];
          pd[meta.key] = { hits, total: r.total || 0, nextOffset: hits.length };
        } else {
          const r = await API.modrinth.search({
            query: q,
            type: meta.type,
            gameVersion,
            loader: meta.type === 'mod' ? loader : '',
            limit: 18,
            sort: q ? 'relevance' : 'downloads',
          });
          if (pd[meta.key + 'Token'] !== token) return;
          const hits = (r && r.hits) || [];
          pd[meta.key] = { ...(r || {}), hits, total: (r && r.total) || 0, nextOffset: hits.length };
        }
        pd[meta.key + 'Error'] = '';
      } catch (e) {
        if (pd[meta.key + 'Token'] !== token) return;
        const msg = String(e.message || e).replace(/^Error invoking remote method .*?: /, '');
        PCL.toast('搜索失败：' + msg, 'error');
        pd[meta.key] = { hits: [] };
        pd[meta.key + 'Error'] = msg;
      } finally {
        if (pd[meta.key + 'Token'] === token) {
          pd[meta.key + 'Loading'] = false;
          PCL.render().then(() => {
            const i = PCL.$('#searchInput');
            if (i) i.value = q;
          });
        }
      }
    };

    PCL.$$('[data-cfsrc]', root).forEach((el) =>
      el.addEventListener('click', () => {
        // 先递增 token 让在途的旧内容源请求作废，再清空列表与分页状态，避免旧源结果在切换间隙或之后回写
        pd.modSearchToken = (pd.modSearchToken || 0) + 1;
        pd.modSource = el.dataset.cfsrc;
        pd.modSearch = null;
        pd.modSearchLoading = false;
        pd.modSearchLoadingMore = false;
        pd.modSearchError = '';
        pd.modSearchKeyless = false;
        pd.modSearchAuto = !!String(pd[meta.queryKey] || '').trim();
        PCL.render();
      })
    );
    PCL.$('#btnLoadMore', root)?.addEventListener('click', async () => {
      const res = pd[meta.key];
      if (!res || !Array.isArray(res.hits) || pd[meta.key + 'LoadingMore']) return;
      const token = pd[meta.key + 'Token'] || 0;
      pd[meta.key + 'LoadingMore'] = true;
      PCL.$('#btnLoadMore', root)?.setAttribute('disabled', 'disabled');
      try {
        const q = String(pd[meta.queryKey] || '').trim();
        const offset = Number.isFinite(Number(res.nextOffset)) ? Math.max(0, Number(res.nextOffset)) : res.hits.length;
        const src = source();
        const gameVersion = gameVersionOfCurrent(state);
        const loader = loaderOfCurrent(state);
        const r = src === 'curseforge'
          ? await API.curseforge.search({ query: q, kind: 'mod', gameVersion, loader, pageSize: 18, index: offset })
          : await API.modrinth.search({
              query: q,
              type: meta.type,
              gameVersion,
              loader: meta.type === 'mod' ? loader : '',
              limit: 18,
              offset,
              sort: q ? 'relevance' : 'downloads',
            });
        if (src === 'curseforge' && r && r.ok === false) throw new Error(r.error || 'CurseForge 加载更多失败');
        if ((pd[meta.key + 'Token'] || 0) !== token) return;
        const pageHits = (r && r.hits) || [];
        const seen = new Set(res.hits.map((h) => h.id || h.slug));
        const merged = res.hits.concat(pageHits.filter((h) => !seen.has(h.id || h.slug)));
        const total = Number(r && r.total) || Number(res.total) || merged.length;
        pd[meta.key] = {
          ...res,
          ...(r || {}),
          hits: merged,
          total,
          // 按服务端实际返回条数推进翻页游标，去重或单页空结果都不会卡住分页
          nextOffset: pageHits.length ? offset + pageHits.length : total,
        };
        if (src === 'curseforge' && r) pd.modSearchKeyless = !!r.keyless;
      } catch (e) {
        PCL.toast('加载更多失败：' + String(e.message || e).replace(/^Error invoking remote method .*?: /, ''), 'error', 4000);
      } finally {
        if ((pd[meta.key + 'Token'] || 0) === token) {
          pd[meta.key + 'LoadingMore'] = false;
          await PCL.render();
        }
      }
    });
    PCL.$('#btnSearch', root)?.addEventListener('click', doSearch);
    PCL.$('[data-retry]', root)?.addEventListener('click', doSearch);
    input?.addEventListener('keydown', (e) => e.key === 'Enter' && doSearch());

    PCL.$$('[data-install]', root).forEach((btn) =>
      btn.addEventListener('click', async () => {
        const card = btn.closest('.result-card');
        btn.disabled = true;
        btn.textContent = '下载中…';
        const kind = meta.type;
        const src = source();
        try {
          const r = src === 'curseforge'
            ? await API.curseforge.install({
                projectId: btn.dataset.install,
                fileId: btn.dataset.file,
                title: card.dataset.title,
                kind: 'mod',
                versionId: state.settings.version,
                gameVersion: gameVersionOfCurrent(state),
                loader: loaderOfCurrent(state),
              })
            : await API.modrinth.install({
                idOrSlug: btn.dataset.install,
                title: card.dataset.title,
                kind,
                versionId: state.settings.version,
                gameVersion: gameVersionOfCurrent(state),
                // 只有 Mod 才按 Fabric/Forge 等加载器筛选；资源包/光影/数据包的 loaders 与 Mod 加载器无关
                loader: kind === 'mod' ? loaderOfCurrent(state) : '',
              });
          if (r && r.ok === false) throw new Error(r.error || '下载失败');
          const deps = Array.isArray(r && r.dependencies) ? r.dependencies.length : 0;
          PCL.toast(`已下载 ${card.dataset.title}${deps ? `，并安装 ${deps} 个必需前置` : ''}`, 'success', deps ? 3200 : 1800);
        } catch (e) {
          PCL.toast('下载失败：' + String(e.message || e).replace(/^Error invoking remote method .*?: /, ''), 'error', 4500);
        } finally {
          btn.disabled = false;
          btn.textContent = '下载';
        }
      })
    );

    if (pd[meta.key + 'Auto']) {
      pd[meta.key + 'Auto'] = false;
      setTimeout(doSearch, 0);
    } else if (!String(pd[meta.queryKey] || '').trim() && !pd[meta.key] && !pd[meta.key + 'Error'] && !pd[meta.key + 'Loading']) {
      loadHotContent(state, tab);
    }
  }

  /* ---------------------- 整合包 ---------------------- */
  function packHtml(state) {
    const pd = state.pageData;
    const res = pd.packSearch;
    const source = pd.packSource || 'modrinth';
    const query = String(pd.packQuery || '').trim();
    const loading = !!pd.packLoading;
    const isHot = !query;
    const cards =
      res && res.hits
        ? res.hits
            .map(
              (h) => `<div class="result-card" data-project="${PCL.esc(h.id)}" data-title="${PCL.esc(h.title)}">
                ${h.icon ? `<img class="cover" src="${PCL.esc(h.icon)}" loading="lazy" decoding="async" referrerpolicy="no-referrer" />` : `<div class="cover" style="display:grid;place-items:center;color:var(--accent)">${Icons.package}</div>`}
                <div class="rc-main">
                  <div class="rc-title">${PCL.esc(h.title)}</div>
                  <div class="rc-desc">${PCL.esc(h.description || '')}</div>
                  <div class="rc-foot">
                    <span class="ellipsis">↓ ${PCL.fmtNum(h.downloads)}</span>
                    <button class="btn small outline" data-install="${PCL.esc(h.id)}" data-file="${PCL.esc(h.fileId || '')}">安装</button>
                  </div>
                </div>
              </div>`
            )
            .join('')
        : '';

    const errorBody = pd.packError
      ? `<div class="empty" style="color:var(--danger)">搜索失败：${PCL.esc(pd.packError)}<div style="margin-top:10px;display:flex;gap:8px;justify-content:center;flex-wrap:wrap"><button class="btn small" data-retry>重试</button></div></div>`
      : loading
        ? `<div class="empty">正在加载${isHot ? '热门整合包' : '搜索结果'}…</div>`
        : res
          ? cards
            ? `<div class="result-grid">${cards}</div>`
            : `<div class="empty">${isHot ? '暂时没有可用的热门整合包，检查网络后重试' : '没有找到相关整合包'}</div>`
          : `<div class="empty">${query ? '点击“搜索”获取结果' : '正在加载热门整合包…'}</div>`;

    return `
    <div class="dl-head">
      <div>
        <div class="title">整合包${isHot ? '<span class="hot-chip">热门</span>' : ''}</div>
        <div class="desc">默认按下载量展示热门整合包；支持 Modrinth (.mrpack) 与 CurseForge (.zip)，自动安装基础版本、下载全部 Mod 并写入覆盖配置。</div>
      </div>
      <button class="btn" id="btnLocalPack">${Icons.folder}安装本地整合包</button>
    </div>
    <div class="source-row">
      <span class="tiny muted">内容源</span>
      <button class="btn small ${source === 'modrinth' ? 'primary' : 'outline'}" data-pksrc="modrinth">Modrinth</button>
      <button class="btn small ${source === 'curseforge' ? 'primary' : 'outline'}" data-pksrc="curseforge">CurseForge</button>
      ${source === 'curseforge' ? `<span class="tiny muted">免 Key 直连 · PCL 同款镜像，热门和搜索都能用</span>` : ''}
    </div>
    <div class="pack-banner">
      <div class="mt-icon" style="width:40px;height:40px;border-radius:8px;display:grid;place-items:center;background:var(--accent-soft);color:var(--accent)">${Icons.package}</div>
      <div class="grow">
        <div class="bold">${isHot ? '热门整合包 · 按下载量排序' : `从 ${source === 'curseforge' ? 'CurseForge' : 'Modrinth'} 安装整合包`}</div>
        <div class="tiny muted" style="margin-top:3px">整合包会安装为独立版本，不会影响已有存档与 Mod。</div>
      </div>
    </div>
    <div class="search-bar">
      <input class="input" id="packInput" placeholder="搜索整合包，例如 fabulously optimized；留空查看热门…" value="${PCL.esc(query)}" />
      <button class="btn primary" id="btnPackSearch">${Icons.search}${isHot ? '刷新热门' : '搜索'}</button>
    </div>
    ${errorBody}`;
  }

  async function loadPackHot(state) {
    const pd = state.pageData;
    if (String(pd.packQuery || '').trim() || pd.packSearch || pd.packLoading) return;
    const source = pd.packSource || 'modrinth';
    const token = (pd.packToken || 0) + 1;
    pd.packToken = token;
    pd.packLoading = true;
    pd.packError = '';
    try {
      if (source === 'curseforge') {
        const r = await API.curseforge.search({ query: '', kind: 'modpack', gameVersion: gameVersionOfCurrent(state), loader: loaderOfCurrent(state) });
        if (r && r.ok === false) throw new Error(r.error || 'CurseForge 热门整合包加载失败');
        if (pd.packToken !== token) return;
        pd.packSearch = { hits: r.hits || [], total: r.total || 0 };
      } else {
        const r = await API.modrinth.search({
          query: '',
          type: 'modpack',
          gameVersion: gameVersionOfCurrent(state),
          loader: loaderOfCurrent(state),
          limit: 12,
          sort: 'downloads',
        });
        if (pd.packToken !== token) return;
        pd.packSearch = r;
      }
    } catch (e) {
      if (pd.packToken !== token) return;
      pd.packSearch = null;
      pd.packError = String(e.message || e).replace(/^Error invoking remote method .*?: /, '');
    } finally {
      if (pd.packToken === token) {
        pd.packLoading = false;
        PCL.render();
      }
    }
  }

  function mountPack(root, state) {
    const pd = state.pageData;
    const source = () => (pd.packSource || 'modrinth');
    const input = PCL.$('#packInput', root);
    const search = async () => {
      const q = input.value.trim();
      pd.packQuery = q;
      pd.packError = '';
      const btn = PCL.$('#btnPackSearch', root);
      // 不禁用按钮，允许在旧搜索未返回时直接发起新搜索；旧结果由 token 拦截
      if (btn) btn.textContent = '搜索中…';
      const token = (pd.packToken || 0) + 1;
      pd.packToken = token;
      pd.packLoading = true;
      try {
        if (source() === 'curseforge') {
          const r = await API.curseforge.search({ query: q, kind: 'modpack', gameVersion: gameVersionOfCurrent(state), loader: loaderOfCurrent(state) });
          if (r && r.ok === false) throw new Error(r.error || 'CurseForge 搜索失败');
          if (pd.packToken !== token) return;
          pd.packSearch = { hits: r.hits || [], total: r.total || 0 };
        } else {
          const r = await API.modrinth.search({
            query: q,
            type: 'modpack',
            gameVersion: gameVersionOfCurrent(state),
            loader: loaderOfCurrent(state),
            limit: 12,
            sort: q ? 'relevance' : 'downloads',
          });
          // 必须先校验 token 再写状态：旧请求乱序返回时不能覆盖较新搜索的结果，否则下次重绘会显示过期列表
          if (pd.packToken !== token) return;
          pd.packSearch = r && typeof r === 'object' ? r : { hits: [], total: 0 };
        }
        pd.packError = '';
      } catch (e) {
        if (pd.packToken !== token) return;
        pd.packError = String(e.message || e).replace(/^Error invoking remote method .*?: /, '');
        pd.packSearch = null;
        PCL.toast('整合包搜索失败：' + pd.packError, 'error', 4500);
      } finally {
        if (pd.packToken === token) {
          pd.packLoading = false;
          PCL.render().then(() => {
            const i = PCL.$('#packInput');
            if (i) i.value = q;
          });
        }
      }
    };
    PCL.$$('[data-pksrc]', root).forEach((el) =>
      el.addEventListener('click', () => {
        // 切换内容源时立即作废在途搜索/热门请求，避免旧源结果覆盖新源列表
        pd.packToken = (pd.packToken || 0) + 1;
        pd.packSource = el.dataset.pksrc;
        pd.packSearch = null;
        pd.packLoading = false;
        pd.packError = '';
        pd.packAuto = !!String(pd.packQuery || '').trim();
        PCL.render();
      })
    );
    PCL.$('#btnPackSearch', root)?.addEventListener('click', search);
    PCL.$('[data-retry]', root)?.addEventListener('click', search);
    input?.addEventListener('keydown', (e) => e.key === 'Enter' && search());

    PCL.$('#btnLocalPack', root)?.addEventListener('click', async () => {
      const file = await API.install.choosePack();
      if (!file) return;
      try {
        const r = await API.install.pack(file);
        if (r && r.ok === false) throw new Error(r.error || '安装失败');
        if (r && r.id) {
          state.versions = await API.versions.list();
          await PCL.saveSettings({ version: r.id });
          PCL.toast(`整合包已安装：${r.id}`, 'success', 4000);
          PCL.render();
        }
      } catch (e) {
        PCL.toast('安装整合包失败：' + String(e.message || e).replace(/^Error invoking remote method .*?: /, ''), 'error', 5000);
      }
    });

    PCL.$$('[data-install]', root).forEach((btn) =>
      btn.addEventListener('click', async () => {
        const card = btn.closest('.result-card');
        btn.disabled = true;
        btn.textContent = '安装中…';
        try {
          // 这里必须安装整个整合包，而不是把 .mrpack 当 Mod 丢进 mods 文件夹
          const r = source() === 'curseforge'
            ? await API.curseforge.installPackProject({
                projectId: btn.dataset.install,
                fileId: btn.dataset.file,
                title: card.dataset.title,
                gameVersion: gameVersionOfCurrent(state),
                loader: loaderOfCurrent(state),
              })
            : await API.modrinth.installPackProject({
                idOrSlug: btn.dataset.install,
                title: card.dataset.title,
                gameVersion: gameVersionOfCurrent(state),
                loader: loaderOfCurrent(state),
              });
          if (r && r.ok === false) throw new Error(r.error || '安装失败');
          if (r && r.id) {
            state.versions = await API.versions.list();
            await PCL.saveSettings({ version: r.id });
            PCL.toast(`整合包已安装：${r.id}`, 'success', 4500);
            PCL.render();
          }
        } catch (e) {
          PCL.toast('安装整合包失败：' + String(e.message || e).replace(/^Error invoking remote method .*?: /, ''), 'error', 5000);
        } finally {
          btn.disabled = false;
          btn.textContent = '安装';
        }
      })
    );

    if (pd.packAuto) {
      pd.packAuto = false;
      setTimeout(search, 0);
    } else if (!String(pd.packQuery || '').trim() && !pd.packSearch && !pd.packError && !pd.packLoading) {
      loadPackHot(state);
    }
  }

  /* ---------------------- 游戏版本选择器（全部版本） ---------------------- */
  const TYPE_LABEL = { release: '正式版', snapshot: '快照', old_beta: '远古 Beta', old_alpha: '远古 Alpha' };
  const TYPE_CLASS = { release: 'release', snapshot: 'snapshot', old_beta: 'old', old_alpha: 'old' };

  function pickGameVersion(state) {
    const pd = state.pageData;
    if (!pd.manifest) return PCL.toast('版本清单还在加载', 'error');
    const all = pd.versionsAll || pd.gameVersions || [];
    const installedIds = (state.versions || []).map((v) => v.id);

    let kw = '';
    let type = 'all';

    const m = PCL.modal({
      title: '选择游戏版本',
      width: 620,
      body: `<div class="search-bar" style="margin-bottom:10px">
          <input class="input" id="vpSearch" placeholder="搜索版本号，例如 1.21、1.7.10、23w" />
        </div>
        <div class="flex gap-8" id="vpChips" style="margin-bottom:10px">
          ${['all', 'release', 'snapshot', 'old']
            .map(
              (t) =>
                `<button class="btn small ${t === type ? 'primary' : ''}" data-type="${t}">${
                  t === 'all' ? '全部' : t === 'release' ? '正式版' : t === 'snapshot' ? '快照' : '远古版本'
                }</button>`
            )
            .join('')}
        </div>
        <div id="vpList" style="max-height:420px;overflow-y:auto;border:1px solid var(--line);border-radius:8px"></div>
        <div class="tiny muted mt-8" id="vpCount"></div>`,
      footer: `<button class="btn primary" data-close>关闭</button>`,
      onMount: (wrap, close) => {
        const list = wrap.querySelector('#vpList');
        const count = wrap.querySelector('#vpCount');
        const search = wrap.querySelector('#vpSearch');

        const draw = () => {
          const q = kw.toLowerCase();
          const rows = all.filter((v) => {
            if (q && !v.id.toLowerCase().includes(q)) return false;
            if (type !== 'all') {
              if (type === 'old') return v.type === 'old_beta' || v.type === 'old_alpha';
              return v.type === type;
            }
            return true;
          });
          count.textContent = `共 ${rows.length} 个版本 · 点击一行即可选用`;
          list.innerHTML = rows.length
            ? rows
                .map(
                  (v) => `<div class="row" data-vid="${PCL.esc(v.id)}" style="cursor:pointer;padding:8px 12px">
                  ${PCL.blockIcon(PCL.blockKind(v), 'sm')}
                  <span class="tag ${TYPE_CLASS[v.type] || 'snapshot'}" style="flex:0 0 auto">${TYPE_LABEL[v.type] || v.type}</span>
                  <div class="row-main">
                    <div class="row-title">${PCL.esc(v.id)}</div>
                    <div class="row-desc">发布于 ${PCL.fmtTime(v.releaseTime)}</div>
                  </div>
                  ${installedIds.includes(v.id) ? '<span class="tag" style="background:#eefaf3;border-color:#bfe6d2;color:#2fa060">已安装</span>' : ''}
                </div>`
                )
                .join('')
            : '<div class="empty">没有匹配的版本</div>';
          PCL.$$('#vpList [data-vid]', wrap).forEach((row) =>
            row.addEventListener('click', () => {
              pd.gameVersion = row.dataset.vid;
              pd.forgeVersions = null;
              pd.neoVersions = null;
              close();
              PCL.render();
            })
          );
        };

        search.addEventListener('input', () => {
          kw = search.value.trim();
          draw();
        });
        PCL.$$('#vpChips [data-type]', wrap).forEach((b) =>
          b.addEventListener('click', () => {
            type = b.dataset.type;
            PCL.$$('#vpChips [data-type]', wrap).forEach((x) => x.classList.toggle('primary', x.dataset.type === type));
            draw();
          })
        );
        draw();
      },
    });
    return m;
  }

  PCL.pickGameVersion = pickGameVersion;

})();

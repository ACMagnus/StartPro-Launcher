/* ============================ 版本选择（PCL2 移植） ============================
 * 页面结构、文件夹列表、版本分组与右键菜单按 PCL2 2.13.1.1 的
 * PageSelectLeft / PageSelectRight / ModMinecraft 逻辑移植。
 * PCL2 版权归龙腾猫跃所有，以《PCL 分发有限许可》发布；本项目为 Electron/JS
 * 独立实现，不直接运行其 VB.NET/WPF 源码。许可与署名见 THIRD_PARTY_NOTICES.md。
 * ============================================================================ */
(function () {
  const P = (window.PCLPages = window.PCLPages || {});
  const API = window.API;

  const FOOL_IDS = new Set([
    '15w14a', '3D Shareware v1.34', '20w14infinite', '20w14∞', '22w13oneBlockAt',
    '23w13a_or_b', '24w14potato', '25w14craftmine', '1.RV-Pre1', '23w13a_or_b_2',
  ]);

  const isFool = (id) => FOOL_IDS.has(id) || /craftmine|potato|oneblock|shareware|infinite|∞/i.test(String(id || ''));

  /** 1.0 ~ 1.5.9 归入远古版，和 PCL2 的“不常用版本”观感一致 */
  function isOldRelease(id) {
    const m = /^1\.(\d+)(?:\.|$)/.exec(String(id || ''));
    return !!m && Number(m[1]) <= 5;
  }

  function sortByRelease(items) {
    return items.slice().sort((a, b) => {
      const ta = Date.parse(a.releaseTime) || 0;
      const tb = Date.parse(b.releaseTime) || 0;
      if (tb !== ta) return tb - ta;
      return String(b.id).localeCompare(String(a.id), 'zh-CN', { numeric: true });
    });
  }

  /** 1.21.10 / 1.21.1 归为同一 drop，只把最新的放进“常规版本” */
  function dropOf(v) {
    const gv = String(v.gameVersion || v.inheritsFrom || v.id || '');
    const m1 = /^1\.(\d+)/.exec(gv);
    if (m1) return `1.${m1[1]}`;
    const m2 = /^(\d+\.\d+)/.exec(gv);
    return m2 ? m2[1] : gv;
  }

  function moddedLabel(items) {
    const loaders = [...new Set(items.map((v) => String(v.loader || '').trim()).filter(Boolean))];
    if (loaders.length > 1) return '可安装 Mod';
    return `${loaders[0] || 'Mod'} 版本`;
  }

  function groupVersions(versions, starredIds) {
    const starred = versions.filter((v) => starredIds.has(v.id));
    const rest = versions.filter((v) => !starredIds.has(v.id));
    const buckets = { modded: [], release: [], snap: [], old: [], fool: [], pack: [], other: [] };

    for (const v of rest) {
      if (isFool(v.id)) buckets.fool.push(v);
      else if (v.type === 'modpack') buckets.pack.push(v);
      else if (v.loader) buckets.modded.push(v);
      else if (v.type === 'old_beta' || v.type === 'old_alpha' || isOldRelease(v.id)) buckets.old.push(v);
      else if (v.type === 'snapshot') buckets.snap.push(v);
      else if (v.type === 'modified') buckets.other.push(v);
      else buckets.release.push(v);
    }

    const releases = sortByRelease(buckets.release);
    const latestByDrop = new Map();
    for (const v of releases) {
      const drop = dropOf(v);
      if (!latestByDrop.has(drop)) latestByDrop.set(drop, v);
    }

    // PCL2 只把“整体最新版本”是快照时的那一个快照放进常规版本；其余快照进不常用
    const latestOverall = sortByRelease([...buckets.release, ...buckets.snap])[0] || null;
    const latestSnap = latestOverall && latestOverall.type === 'snapshot' ? latestOverall : null;
    const useful = sortByRelease([...latestByDrop.values(), latestSnap].filter(Boolean));
    const usefulIds = new Set(useful.map((v) => v.id));
    const rubbish = sortByRelease([
      ...buckets.old,
      ...buckets.snap.filter((v) => v !== latestSnap),
      ...releases.filter((v) => !usefulIds.has(v.id)),
    ]);

    const groups = [];
    if (starred.length) groups.push({ key: 'star', label: '收藏夹', items: sortByRelease(starred), noCount: true });
    const modded = sortByRelease(buckets.modded);
    if (modded.length) groups.push({ key: 'modded', label: moddedLabel(modded), items: modded });
    if (useful.length) groups.push({ key: 'vanilla', label: '常规版本', items: useful });
    if (rubbish.length) groups.push({ key: 'rubbish', label: '不常用版本', items: rubbish });
    if (buckets.fool.length) groups.push({ key: 'fool', label: '愚人节版本', items: sortByRelease(buckets.fool) });
    if (buckets.pack.length) groups.push({ key: 'pack', label: '整合包', items: sortByRelease(buckets.pack) });
    if (buckets.other.length) groups.push({ key: 'other', label: '其他版本', items: sortByRelease(buckets.other) });
    return groups;
  }

  function folderName(dir) {
    const parts = String(dir || '').split(/[\\/]/).filter(Boolean);
    if (!parts.length) return '.minecraft';
    const base = parts[parts.length - 1];
    if (base === '.minecraft') {
      const parent = parts[parts.length - 2] || '';
      const grand = parts[parts.length - 3] || '';
      if (!parent || /roaming/i.test(parent) || /^(home|users)$/i.test(grand)) return '官方启动器文件夹';
      return parent;
    }
    return base;
  }

  /** PCL2 的版本条目只显示“加载器/类型 + 基础版本”，不显示发布时间 */
  function rowInfo(v) {
    const id = String(v.id || '');
    const base = v.gameVersion || v.inheritsFrom || id;
    const tail = id.startsWith(base)
      ? id
          .slice(base.length)
          .replace(/^[\s_-]+/, '')
          .replace(/[-_]/g, ' · ')
          .replace(/\s+/g, ' ')
          .trim()
      : '';

    if (v.type === 'modpack') return base && base !== id ? `整合包 · ${base}` : '整合包';
    if (v.type === 'old_beta') return `远古 Beta · ${base}`;
    if (v.type === 'old_alpha') return `远古 Alpha · ${base}`;
    if (v.type === 'snapshot') return `快照 · ${base}`;
    if (v.loader) return tail ? `${base} · ${tail}` : `${base} · ${v.loader}`;
    if (v.type === 'modified') return base && base !== id ? `自定义 · ${base}` : '自定义';
    return `原版 · ${base}`;
  }

  function rowHtml(v, starred, busy = false) {
    const id = PCL.esc(v.id);
    return `<div class="vsel-row${busy ? ' busy' : ''}" data-id="${id}" role="button" tabindex="0" aria-disabled="${busy ? 'true' : 'false'}" title="选用 ${id}">
      <span class="vsel-icon">${PCL.blockIcon(isOldRelease(v.id) ? 'stone' : PCL.blockKind(v), 'sm')}</span>
      <div class="vsel-row-main">
        <div class="vsel-row-name">${id}</div>
        <div class="vsel-row-sub">${PCL.esc(rowInfo(v))}</div>
      </div>
      <div class="vsel-row-actions">
        <button class="vsel-act star ${starred ? 'starred' : ''}" data-act="star" ${busy ? 'disabled' : ''} title="${starred ? '取消收藏' : '收藏'}">${Icons.star}</button>
        <button class="vsel-act danger" data-act="del" ${busy ? 'disabled' : ''} title="删除版本">${Icons.trash}</button>
        <button class="vsel-act" data-act="settings" ${busy ? 'disabled' : ''} title="版本设置">${Icons.gear}</button>
      </div>
    </div>`;
  }

  P.select = {
    sidebar: true,

    render(state) {
      const pd = state.pageData;
      const versions = state.versions || [];
      const starredIds = new Set(
        Array.isArray(state.settings.starredVersions) ? state.settings.starredVersions.map(String) : []
      );
      const groups = groupVersions(versions, starredIds);
      const gameDir = state.settings.gameDir || '';
      const folders = Array.isArray(state.folders) && state.folders.length
        ? state.folders
        : [{ path: gameDir, name: folderName(gameDir), active: true, exists: true }];
      const activeFolder = folders.find((f) => f.active || f.path === gameDir) || folders[0];
      const open = pd.vselOpen || {};
      const actionBusy = String(pd.vselActionBusy || '');
      const busy = !!actionBusy;

      const cards = groups.length
        ? groups
            .map((g) => {
              const expanded = open[g.key] !== undefined ? !!open[g.key] : !['rubbish', 'fool', 'other'].includes(g.key);
              const title = g.noCount ? g.label : `${g.label} (${g.items.length})`;
              return `<section class="vsel-card" data-card="${g.key}">
                <button class="vsel-card-head" data-group="${g.key}" aria-expanded="${expanded}">
                  <span class="vsel-card-title">${PCL.esc(title)}</span>
                  <span class="vsel-card-chev ${expanded ? 'open' : ''}">${Icons.chevron}</span>
                </button>
                ${expanded ? `<div class="vsel-rows">${g.items.map((v) => rowHtml(v, starredIds.has(v.id), busy)).join('')}</div>` : ''}
              </section>`;
            })
            .join('')
        : `<div class="vsel-empty">
             <div class="vsel-empty-title">无可用版本</div>
             <div class="vsel-empty-line"></div>
             <div class="vsel-empty-sub">未找到任何版本的游戏，请先下载任意版本的游戏。<br>若有已存在的游戏，请在左侧列表中选择“添加已有文件夹”，选择 .minecraft 文件夹将其导入。</div>
             <button class="btn primary" id="vselEmptyInstall" ${busy ? 'disabled' : ''}>下载游戏</button>
           </div>`;

      const folderRows = folders
        .map((f) => {
          const active = f === activeFolder || f.path === (activeFolder && activeFolder.path);
          const name = f.name || folderName(f.path);
          return `<div class="vsel-folder ${active ? 'active' : ''}${busy ? ' busy' : ''}" data-folder="${PCL.esc(f.path)}" role="button" tabindex="0" aria-disabled="${busy ? 'true' : 'false'}" title="${PCL.esc(f.path)} · 点击切换，双击打开">
            <span class="vsel-folder-main"><b>${PCL.esc(name)}</b><i>${PCL.esc(f.path)}</i></span>
            <button class="vsel-folder-more" data-folder-menu="${PCL.esc(f.path)}" ${busy ? 'disabled' : ''} title="文件夹操作">${Icons.gear}</button>
          </div>`;
        })
        .join('');

      const createLabel = actionBusy === 'folder:create' ? '创建中…' : '新建 .minecraft 文件夹';
      const addLabel = actionBusy === 'folder:add' ? '添加中…' : '添加已有文件夹';
      return `<aside class="vsel-side">
        <div class="vsel-side-label">文件夹列表${busy ? ' · 处理中…' : ''}</div>
        <div class="vsel-folder-list">${folderRows}</div>

        <div class="vsel-side-label">添加或导入</div>
        <button class="vsel-side-item" data-side="create" ${busy ? 'disabled' : ''}>${Icons.plus}${createLabel}</button>
        <button class="vsel-side-item" data-side="add" ${busy ? 'disabled' : ''}>${Icons.plus}${addLabel}</button>
        <button class="vsel-side-item" data-side="pack" ${busy ? 'disabled' : ''}>${Icons.package}导入整合包</button>
      </aside>

      <div class="grow vsel-grow">
        <div class="vsel-list">${cards}</div>
      </div>`;
    },

    mount(root, state) {
      const pd = state.pageData;

      const syncSelectUi = () => {
        if (PCL.state.page !== 'select') return;
        const main = PCL.$('#main');
        if (!main) return;
        const busy = !!pd.vselActionBusy;
        const action = String(pd.vselActionBusy || '');
        const createBtn = PCL.$('[data-side="create"]', main);
        const addBtn = PCL.$('[data-side="add"]', main);
        const packBtn = PCL.$('[data-side="pack"]', main);
        if (createBtn) {
          createBtn.disabled = busy;
          createBtn.innerHTML = `${Icons.plus}${action === 'folder:create' ? '创建中…' : '新建 .minecraft 文件夹'}`;
        }
        if (addBtn) {
          addBtn.disabled = busy;
          addBtn.innerHTML = `${Icons.plus}${action === 'folder:add' ? '添加中…' : '添加已有文件夹'}`;
        }
        if (packBtn) packBtn.disabled = busy;
        PCL.$$('.vsel-folder', main).forEach((folder) => {
          folder.classList.toggle('busy', busy);
          folder.setAttribute('aria-disabled', busy ? 'true' : 'false');
          const more = folder.querySelector('[data-folder-menu]');
          if (more) more.disabled = busy;
        });
        PCL.$$('.vsel-row', main).forEach((row) => {
          row.classList.toggle('busy', busy);
          row.setAttribute('aria-disabled', busy ? 'true' : 'false');
          PCL.$$('[data-act]', row).forEach((btn) => { btn.disabled = busy; });
        });
        const emptyInstall = PCL.$('#vselEmptyInstall', main);
        if (emptyInstall) emptyInstall.disabled = busy;
      };

      const refreshData = async () => {
        let foldersError = null;
        let versionsError = null;
        let settingsError = null;
        const [folders, versions, settings] = await Promise.all([
          API.folders.list().catch((e) => { foldersError = e; return null; }),
          API.versions.list()
            .then((list) => {
              if (!Array.isArray(list)) throw new Error('版本列表返回格式异常');
              return list;
            })
            .catch((e) => { versionsError = e; return null; }),
          API.settings.get().catch((e) => { settingsError = e; return null; }),
        ]);
        const prevSettings = state.settings || {};
        if (Array.isArray(folders) && folders.length) state.folders = folders;
        // 版本列表读取失败时保留原有列表和当前版本选择，不能把失败当成“没有版本”而清空配置
        if (Array.isArray(versions)) state.versions = versions;
        if (settings && typeof settings === 'object') state.settings = { ...prevSettings, ...settings };
        if (PCL.syncGameDataCaches) PCL.syncGameDataCaches(prevSettings, state.settings);
        const warnings = [];
        if (versionsError) warnings.push('刷新版本列表失败：' + PCL.errorText(versionsError));
        if (foldersError) warnings.push('刷新文件夹列表失败：' + PCL.errorText(foldersError));
        if (settingsError) warnings.push('读取启动器设置失败：' + PCL.errorText(settingsError));
        if (!versionsError && !settingsError) {
          const hasCurrent = state.versions.some((v) => v.id === state.settings.version);
          const nextVersion = state.versions.length ? (hasCurrent ? state.settings.version : state.versions[0].id) : '';
          if (nextVersion !== state.settings.version) {
            try {
              // 走统一的保存入口，确保自动补选/清空版本时同步清理旧版本的服务器等缓存
              await PCL.saveSettings({ version: nextVersion });
            } catch (e) {
              // 保存失败时主进程与渲染层都保留旧版本，不能把本地状态改成未落盘的 nextVersion
              if (PCL.syncGameDataCaches) PCL.syncGameDataCaches(prevSettings, state.settings);
              warnings.push('自动切换版本失败：' + PCL.errorText(e));
            }
          }
        }
        if (warnings.length) PCL.toast(warnings.join('；'), 'error', 4600);
        if (PCL.state.page === 'select') PCL.render();
      };

      const folders = Array.isArray(state.folders) && state.folders.length
        ? state.folders
        : [{ path: state.settings.gameDir || '', name: folderName(state.settings.gameDir), active: true, exists: true }];

      let pendingFolderOpen = '';
      const activateFolder = async (path, open = false) => {
        if (!path) return;
        const openCurrentDir = () => PCL.openDir('打开游戏目录', () => API.versions.open(''));
        if (pd.vselActionBusy) {
          // 单击切换尚未完成时又双击同一文件夹：只记录双击意图，等切换完成后补开目录
          if (open && String(pd.vselActionBusy).startsWith('folder:switch:')) pendingFolderOpen = path;
          return;
        }
        if (path === state.settings.gameDir) {
          if (open) await openCurrentDir();
          return;
        }
        pd.vselActionBusy = 'folder:switch:' + path;
        syncSelectUi();
        let switched = false;
        try {
          const r = await API.folders.switch(path);
          if (r && r.ok === false) throw new Error(r.error || '切换失败');
          switched = true;
          await refreshData();
          PCL.toast(`已切换到 ${folderName(path)}`, 'success', 1400);
        } catch (e) {
          PCL.toast('切换文件夹失败：' + PCL.errorText(e), 'error');
        } finally {
          pd.vselActionBusy = '';
          syncSelectUi();
        }
        const shouldOpen = switched && (open || pendingFolderOpen === path);
        pendingFolderOpen = '';
        if (shouldOpen) await openCurrentDir();
      };

      const refreshFolders = async () => {
        if (pd.vselActionBusy) return;
        pd.vselActionBusy = 'folder:refresh';
        syncSelectUi();
        try {
          await refreshData();
        } finally {
          pd.vselActionBusy = '';
          syncSelectUi();
        }
      };

      // PCL2 的文件夹操作是右键菜单，不是常驻按钮
      let menu = null;
      let menuOutside = null;
      const closeMenu = () => {
        if (menu && menu.parentNode) menu.parentNode.removeChild(menu);
        menu = null;
        if (menuOutside) {
          document.removeEventListener('mousedown', menuOutside, true);
          menuOutside = null;
        }
      };
      const openFolderMenu = (path, x, y) => {
        if (pd.vselActionBusy) return;
        closeMenu();
        const only = folders.length <= 1;
        menu = document.createElement('div');
        menu.className = 'vsel-menu';
        menu.innerHTML = `
          <button data-menu="open">${Icons.folder}<span>打开文件夹</span></button>
          <button data-menu="refresh">${Icons.refresh}<span>刷新版本列表</span></button>
          <div class="vsel-menu-sep"></div>
          <button data-menu="remove" class="danger" ${only ? 'disabled' : ''}>${Icons.trash}<span>移出列表</span></button>`;
        document.body.appendChild(menu);
        const mw = menu.offsetWidth || 168;
        const mh = menu.offsetHeight || 112;
        menu.style.left = `${Math.max(6, Math.min(x, window.innerWidth - mw - 8))}px`;
        menu.style.top = `${Math.max(6, Math.min(y, window.innerHeight - mh - 8))}px`;

        menu.querySelectorAll('[data-menu]').forEach((btn) =>
          btn.addEventListener('click', async () => {
            const action = btn.dataset.menu;
            closeMenu();
            if (pd.vselActionBusy) return;
            if (action === 'open') return activateFolder(path, true);
            if (action === 'refresh') return refreshFolders();
            if (action === 'remove') {
              if (folders.length <= 1) return PCL.toast('至少要保留一个游戏文件夹', 'error');
              PCL.confirm(
                '从列表移除文件夹',
                `只会把「${path}」从启动器列表移除，不会删除磁盘上的任何文件。确定继续吗？`,
                async () => {
                  if (pd.vselActionBusy) return;
                  pd.vselActionBusy = 'folder:remove:' + path;
                  syncSelectUi();
                  try {
                    const r = await API.folders.remove(path);
                    if (r && r.ok === false) throw new Error(r.error || '移除失败');
                    await refreshData();
                    PCL.toast('已从列表移除', 'success');
                  } catch (e) {
                    PCL.toast('移除失败：' + PCL.errorText(e), 'error');
                  } finally {
                    pd.vselActionBusy = '';
                    syncSelectUi();
                  }
                },
                '移除'
              );
            }
          })
        );

        setTimeout(() => {
          menuOutside = (e) => {
            if (!menu) return closeMenu();
            if (menu.contains(e.target)) return;
            closeMenu();
          };
          document.addEventListener('mousedown', menuOutside, true);
        }, 0);
      };

      PCL.$('#vselEmptyInstall', root)?.addEventListener('click', () => {
        pd.dlTab = 'auto';
        PCL.go('download');
      });

      PCL.$$('[data-folder]', root).forEach((folder) => {
        const path = folder.dataset.folder;
        folder.addEventListener('click', (e) => {
          if (e.target.closest('[data-folder-menu]')) return;
          activateFolder(path);
        });
        folder.addEventListener('dblclick', (e) => {
          if (e.target.closest('[data-folder-menu]')) return;
          activateFolder(path, true);
        });
        folder.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            activateFolder(path);
          }
        });
        folder.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          openFolderMenu(path, e.clientX, e.clientY);
        });
      });

      PCL.$$('[data-folder-menu]', root).forEach((btn) =>
        btn.addEventListener('click', (e) => {
          e.stopPropagation();
          const rect = btn.getBoundingClientRect();
          openFolderMenu(btn.dataset.folderMenu, rect.left, rect.bottom + 4);
        })
      );

      PCL.$$('[data-side]', root).forEach((btn) =>
        btn.addEventListener('click', async () => {
          if (pd.vselActionBusy) return;
          const side = btn.dataset.side;
          if (side === 'pack') {
            pd.dlTab = 'pack';
            PCL.go('download');
            return;
          }
          if (side !== 'add' && side !== 'create') return;
          pd.vselActionBusy = 'folder:' + side;
          syncSelectUi();
          try {
            const r = await API.folders[side]();
            if (!r || r.canceled) return;
            if (r.ok === false) throw new Error(r.error || '操作失败');
            await refreshData();
            PCL.toast(side === 'create' ? '已创建并切换文件夹' : '已添加并切换文件夹', 'success', 1600);
          } catch (e) {
            PCL.toast('操作失败：' + PCL.errorText(e), 'error');
          } finally {
            pd.vselActionBusy = '';
            syncSelectUi();
          }
        })
      );

      const choose = async (id) => {
        if (pd.vselActionBusy) return;
        if (id === state.settings.version) return PCL.go('home');
        pd.vselActionBusy = 'version:choose:' + id;
        syncSelectUi();
        try {
          await PCL.saveSettings({ version: id });
        } catch (e) {
          PCL.reportActionError('选用版本', e);
          pd.vselActionBusy = '';
          if (PCL.state.page === 'select') PCL.render();
          return;
        }
        pd.vselActionBusy = '';
        PCL.toast(`已选用 ${id}`, 'success', 1600);
        if (PCL.state.page === 'select') PCL.go('home');
      };

      const removeVersion = (id) => {
        if (pd.vselActionBusy) return;
        PCL.confirm(
          '删除版本',
          `确定删除「${id}」吗？该版本的 jar、Mod 与存档都会被移除，且不可恢复。`,
          async () => {
            if (pd.vselActionBusy) return;
            pd.vselActionBusy = 'version:delete:' + id;
            syncSelectUi();
            let deleteResult = null;
            try {
              deleteResult = await API.versions.del(id);
              if (deleteResult && deleteResult.ok === false) throw new Error(deleteResult.error || '版本不存在');
            } catch (e) {
              PCL.toast('删除失败：' + PCL.errorText(e), 'error', 4200);
              pd.vselActionBusy = '';
              syncSelectUi();
              return;
            }
            const warnings = [];
            if (deleteResult && deleteResult.warning) warnings.push(String(deleteResult.warning));
            let nextVersions = null;
            try {
              const list = await API.versions.list();
              if (!Array.isArray(list)) throw new Error('版本列表返回格式异常');
              nextVersions = list;
              state.versions = list;
            } catch (e) {
              // 删除已完成，列表读不到时至少从当前缓存里去掉已删除项，供后续默认版本补选使用
              nextVersions = (state.versions || []).filter((v) => v.id !== id);
              state.versions = nextVersions;
              warnings.push('刷新版本列表失败：' + PCL.errorText(e));
            }
            if (state.settings.version === id) {
              const nextId = nextVersions && nextVersions.length ? nextVersions[0].id : '';
              try {
                // 先保存再让统一入口更新本地状态，避免旧值快照漏检版本变化而残留服务器缓存
                await PCL.saveSettings({ version: nextId });
              } catch (e) {
                warnings.push('切换默认版本失败：' + PCL.errorText(e));
              }
            }
            if (warnings.length) PCL.toast(`已删除 ${id}，但${warnings.join('；')}`, 'error', 5200);
            else PCL.toast('已删除', 'success', 3000);
            pd.vselActionBusy = '';
            if (PCL.state.page === 'select') PCL.render();
          },
          '删除'
        );
      };

      const copyVersion = (id) => {
        if (pd.vselActionBusy) return;
        PCL.prompt('复制版本', '新版本名称', `${id}-副本`, async (name) => {
          if (!name) return;
          if (pd.vselActionBusy) {
            PCL.toast('正在处理其他版本操作，请稍候', 'info', 1800);
            return;
          }
          pd.vselActionBusy = 'version:copy:' + id;
          syncSelectUi();
          try {
            await API.versions.copy(id, name);
          } catch (e) {
            PCL.toast('复制失败：' + PCL.errorText(e), 'error', 5000);
            pd.vselActionBusy = '';
            syncSelectUi();
            return;
          }
          try {
            const list = await API.versions.list();
            if (!Array.isArray(list)) throw new Error('版本列表返回格式异常');
            state.versions = list;
            PCL.toast(`已复制为 ${name}`, 'success', 2400);
          } catch (e) {
            PCL.toast(`已复制为 ${name}，但刷新版本列表失败：${PCL.errorText(e)}`, 'error', 5200);
          }
          pd.vselActionBusy = '';
          if (PCL.state.page === 'select') PCL.render();
        }, '例如 1.21.4-副本');
      };

      // 版本卡片右键菜单（PCL2 习惯：设当前 / 打开目录 / 版本设置 / 复制 / 删除）
      const openVersionMenu = (id, x, y) => {
        if (pd.vselActionBusy) return;
        closeMenu();
        menu = document.createElement('div');
        menu.className = 'vsel-menu';
        menu.innerHTML = `
          <button data-menu="use">${Icons.play}<span>设为当前版本</span></button>
          <button data-menu="folder">${Icons.folder}<span>打开版本文件夹</span></button>
          <button data-menu="settings">${Icons.gear}<span>版本设置</span></button>
          <div class="vsel-menu-sep"></div>
          <button data-menu="copy">${Icons.copy}<span>复制版本</span></button>
          <button data-menu="del" class="danger">${Icons.trash}<span>删除版本</span></button>`;
        document.body.appendChild(menu);
        const mw = menu.offsetWidth || 176;
        const mh = menu.offsetHeight || 180;
        menu.style.left = `${Math.max(6, Math.min(x, window.innerWidth - mw - 8))}px`;
        menu.style.top = `${Math.max(6, Math.min(y, window.innerHeight - mh - 8))}px`;
        menu.querySelectorAll('[data-menu]').forEach((btn) =>
          btn.addEventListener('click', async () => {
            const action = btn.dataset.menu;
            closeMenu();
            if (pd.vselActionBusy) return;
            if (action === 'use') return choose(id);
            if (action === 'folder') return PCL.openDir('打开版本文件夹', () => API.versions.open(id));
            if (action === 'settings') {
              pd.vTab = 'launch';
              return PCL.go('version', { id });
            }
            if (action === 'copy') return copyVersion(id);
            if (action === 'del') return removeVersion(id);
          })
        );
        setTimeout(() => {
          menuOutside = (e) => {
            if (!menu) return closeMenu();
            if (menu.contains(e.target)) return;
            closeMenu();
          };
          document.addEventListener('mousedown', menuOutside, true);
        }, 0);
      };

      PCL.$$('.vsel-row', root).forEach((row) => {
        const id = row.dataset.id;
        row.addEventListener('contextmenu', (e) => {
          e.preventDefault();
          openVersionMenu(id, e.clientX, e.clientY);
        });
        row.addEventListener('click', async (e) => {
          if (pd.vselActionBusy) return;
          const act = e.target.closest('[data-act]');
          if (act) {
            e.stopPropagation();
            if (act.dataset.act === 'star') {
              const set = new Set(
                Array.isArray(state.settings.starredVersions) ? state.settings.starredVersions.map(String) : []
              );
              if (set.has(id)) set.delete(id);
              else set.add(id);
              pd.vselActionBusy = 'version:star:' + id;
              syncSelectUi();
              try {
                await PCL.saveSettings({ starredVersions: [...set] });
              } catch (e) {
                PCL.reportActionError('更新版本收藏', e);
              }
              pd.vselActionBusy = '';
              if (PCL.state.page === 'select') PCL.render();
            } else if (act.dataset.act === 'settings') {
              pd.vTab = 'launch';
              PCL.go('version', { id });
            } else if (act.dataset.act === 'del') {
              removeVersion(id);
            }
            return;
          }
          choose(id);
        });
        row.addEventListener('keydown', (e) => {
          if (e.key === 'Enter' || e.key === ' ') {
            e.preventDefault();
            choose(id);
          }
        });
      });

      PCL.$$('[data-group]', root).forEach((head) =>
        head.addEventListener('click', () => {
          const key = head.dataset.group;
          pd.vselOpen = pd.vselOpen || {};
          const currentlyOpen = head.getAttribute('aria-expanded') === 'true';
          pd.vselOpen[key] = !currentlyOpen;
          PCL.render();
        })
      );

      closeMenu();
    },
  };
})();

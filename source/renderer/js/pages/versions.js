/* ============================ 版本管理 ============================ */
(function () {
  const P = (window.PCLPages = window.PCLPages || {});
  const API = window.API;

  P.versions = {
    render(state) {
      const versions = state.versions || [];
      const kw = (state.pageData.versionKeyword || '').toLowerCase();
      const filtered = kw ? versions.filter((v) => v.id.toLowerCase().includes(kw)) : versions;
      const actionBusy = String(state.pageData.verPageBusy || '');
      const busy = !!actionBusy;

      const rows = filtered.length
        ? filtered
            .map((v) => {
              const useLabel = actionBusy === 'use:' + v.id ? '选用中…' : '选用';
              return `<div class="version-row${busy ? ' busy' : ''}" data-id="${PCL.esc(v.id)}" aria-disabled="${busy ? 'true' : 'false'}">
          <div class="ver-block">${PCL.blockIcon(PCL.blockKind(v))}</div>
          <div class="row-main">
            <div class="version-name">
              ${PCL.esc(v.id)}
              ${v.id === state.settings.version ? '<span class="tag">当前</span>' : ''}
            </div>
            <div class="version-sub">
              <span>${v.loader || '原版'}</span>
              <span>${PCL.fmtSize(v.size)}</span>
              <span>${v.mods ? v.mods + ' 个 Mod' : '无 Mod'}</span>
              <span>最近使用 ${PCL.fmtTime(v.lastUsed)}</span>
            </div>
          </div>
          <div class="actions">
            <button class="btn small" data-act="use" ${busy ? 'disabled' : ''}>${useLabel}</button>
            <button class="btn small" data-act="detail" ${busy ? 'disabled' : ''}>设置</button>
            <button class="btn small" data-act="folder" ${busy ? 'disabled' : ''}>${Icons.folder}</button>
            <button class="btn small" data-act="copy" ${busy ? 'disabled' : ''}>${Icons.copy}</button>
            <button class="btn small danger" data-act="del" ${busy ? 'disabled' : ''}>${Icons.trash}</button>
          </div>
        </div>`;
            })
            .join('')
        : `<div class="empty">${versions.length ? '没有匹配的版本' : '还没有安装任何版本，去「下载」页安装一个吧'}</div>`;

      return `
      <div class="version-toolbar">
        <input class="input" id="verSearch" placeholder="搜索版本…" value="${PCL.esc(state.pageData.versionKeyword || '')}" />
        <button class="btn" id="btnReload" ${busy ? 'disabled' : ''}>${Icons.refresh}${actionBusy === 'refresh' ? '刷新中…' : '刷新'}</button>
        <button class="btn" id="btnOpenDir" ${busy ? 'disabled' : ''}>${Icons.folder}打开游戏目录</button>
        <button class="btn primary" style="margin-left:auto" id="btnGoDownload" ${busy ? 'disabled' : ''}>${Icons.plus}安装新版本</button>
      </div>
      <div class="card" style="padding:6px 10px">${rows}</div>
      <div class="tiny muted mt-12">共 ${filtered.length} 个版本 · 游戏目录：${PCL.esc(state.settings.gameDir || '')}</div>`;
    },

    mount(root, state) {
      const pd = state.pageData;
      const syncVersionsUi = () => {
        if (PCL.state.page !== 'versions') return;
        const main = PCL.$('#main');
        if (!main) return;
        const action = String(pd.verPageBusy || '');
        const busy = !!action;
        const reload = PCL.$('#btnReload', main);
        if (reload) {
          reload.disabled = busy;
          reload.innerHTML = `${Icons.refresh}${action === 'refresh' ? '刷新中…' : '刷新'}`;
        }
        const openDir = PCL.$('#btnOpenDir', main);
        if (openDir) openDir.disabled = busy;
        const goDownload = PCL.$('#btnGoDownload', main);
        if (goDownload) goDownload.disabled = busy;
        PCL.$$('.version-row', main).forEach((row) => {
          row.classList.toggle('busy', busy);
          row.setAttribute('aria-disabled', busy ? 'true' : 'false');
          PCL.$$('[data-act]', row).forEach((btn) => {
            btn.disabled = busy;
            if (btn.dataset.act === 'use') btn.textContent = action === 'use:' + row.dataset.id ? '选用中…' : '选用';
          });
        });
      };

      const search = PCL.$('#verSearch', root);
      if (search) {
        let timer = null;
        search.addEventListener('input', () => {
          pd.versionKeyword = search.value;
          clearTimeout(timer);
          timer = setTimeout(() => {
            if (PCL.state.page !== 'versions') return;
            PCL.render().then(() => {
              const s = PCL.$('#verSearch');
              if (s) {
                s.focus();
                s.setSelectionRange(s.value.length, s.value.length);
              }
            });
          }, 260);
        });
      }

      PCL.$('#btnReload', root)?.addEventListener('click', async () => {
        if (pd.verPageBusy) return;
        pd.verPageBusy = 'refresh';
        syncVersionsUi();
        let ok = false;
        try {
          const list = await API.versions.list();
          if (!Array.isArray(list)) throw new Error('版本列表返回格式异常');
          state.versions = list;
          ok = true;
        } catch (err) {
          PCL.toast('刷新版本列表失败：' + PCL.errorText(err), 'error', 5000);
        } finally {
          pd.verPageBusy = '';
        }
        if (PCL.state.page !== 'versions') return;
        if (ok) await PCL.render();
        else syncVersionsUi();
      });
      PCL.$('#btnOpenDir', root)?.addEventListener('click', () => {
        if (pd.verPageBusy) return;
        PCL.openDir('打开游戏目录', () => API.versions.open(''));
      });
      PCL.$('#btnGoDownload', root)?.addEventListener('click', () => {
        if (pd.verPageBusy) return;
        PCL.go('download');
      });

      PCL.$$('.version-row', root).forEach((row) => {
        const id = row.dataset.id;
        row.addEventListener('click', (e) => {
          if (pd.verPageBusy) return;
          const btn = e.target.closest('[data-act]');
          if (!btn) return;
          e.stopPropagation();
          const act = btn.dataset.act;
          if (act === 'use') {
            (async () => {
              if (pd.verPageBusy) return;
              pd.verPageBusy = 'use:' + id;
              syncVersionsUi();
              try {
                await PCL.saveSettings({ version: id });
              } catch (e) {
                PCL.reportActionError('选用版本', e);
                pd.verPageBusy = '';
                if (PCL.state.page === 'versions') PCL.render();
                return;
              }
              pd.verPageBusy = '';
              PCL.toast(`已选用 ${id}`, 'success', 1600);
              if (PCL.state.page === 'versions') PCL.render();
            })();
          } else if (act === 'folder') {
            PCL.openDir('打开版本目录', () => API.versions.open(id));
          } else if (act === 'copy') {
            PCL.prompt('复制版本', '新版本名称', `${id}-副本`, async (name) => {
              if (!name) return;
              if (pd.verPageBusy) {
                PCL.toast('正在处理其他版本操作，请稍候', 'info', 1800);
                return;
              }
              pd.verPageBusy = 'copy:' + id;
              syncVersionsUi();
              try {
                await API.versions.copy(id, name);
              } catch (e) {
                PCL.toast('复制失败：' + PCL.errorText(e), 'error', 5000);
                pd.verPageBusy = '';
                syncVersionsUi();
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
              pd.verPageBusy = '';
              if (PCL.state.page === 'versions') PCL.render();
            });
          } else if (act === 'del') {
            PCL.confirm('删除版本', `确定删除「${id}」吗？该版本的 jar、Mod 与存档都会被移除，且不可恢复。`, async () => {
              if (pd.verPageBusy) return;
              pd.verPageBusy = 'delete:' + id;
              syncVersionsUi();
              let deleteResult = null;
              try {
                deleteResult = await API.versions.del(id);
                if (deleteResult && deleteResult.ok === false) throw new Error(deleteResult.error || '版本不存在');
              } catch (e) {
                PCL.toast('删除失败：' + PCL.errorText(e), 'error', 4200);
                pd.verPageBusy = '';
                syncVersionsUi();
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
                nextVersions = (state.versions || []).filter((v) => v.id !== id);
                state.versions = nextVersions;
                warnings.push('刷新版本列表失败：' + PCL.errorText(e));
              }
              if (state.settings.version === id) {
                const nextId = nextVersions && nextVersions.length ? nextVersions[0].id : '';
                try {
                  // 不预先改写本地版本号，交给 PCL.saveSettings 检测变化并清理旧版本缓存
                  await PCL.saveSettings({ version: nextId });
                } catch (e) {
                  warnings.push('切换默认版本失败：' + PCL.errorText(e));
                }
              }
              if (warnings.length) PCL.toast(`已删除 ${id}，但${warnings.join('；')}`, 'error', 5200);
              else PCL.toast('已删除', 'success', 3000);
              pd.verPageBusy = '';
              if (PCL.state.page === 'versions') PCL.render();
            }, '删除');
          } else if (act === 'detail') {
            pd.vTab = 'launch';
            PCL.go('version', { id });
          }
        });
        row.addEventListener('dblclick', () => {
          if (pd.verPageBusy) return;
          pd.vTab = 'overview';
          PCL.go('version', { id });
        });
      });
    },
  };

  /* ---------------------- 给已有原版安装 Mod 加载器 ---------------------- */
  const LOADER_LABEL = { fabric: 'Fabric', forge: 'Forge', neo: 'NeoForge', quilt: 'Quilt' };

  async function loaderVersionsFor(loader, gameVersion) {
    if (loader === 'fabric') {
      const list = await API.fabric.loaders();
      return (list || []).map((x) => ({ version: x.version, stable: !!x.stable }));
    }
    if (loader === 'forge' || loader === 'neo') {
      const r = loader === 'neo' ? await API.forge.neoVersions(gameVersion) : await API.forge.versions(gameVersion);
      if (r && r.error) throw new Error(r.error);
      return (Array.isArray(r) ? r : []).map((x) => ({ version: x.version, stable: !!x.recommended || !!x.latest }));
    }
    if (loader === 'quilt') {
      const r = await API.quilt.list(gameVersion);
      if (r && r.error) throw new Error(r.error);
      return (((r || {}).versions) || []).map((x) => ({ version: x.version, stable: !!x.stable }));
    }
    return [];
  }

  function openLoaderInstall(id, v) {
    const base = (v && (v.gameVersion || v.inheritsFrom)) || id;
    const body = `
      <div class="set-row"><label>当前版本</label><input class="input" value="${PCL.esc(id)}" readonly /></div>
      <div class="set-row"><label>基础版本</label><input class="input" value="${PCL.esc(base)}" readonly /></div>
      <div class="set-row"><label>加载器</label>
        <select class="select" id="liLoader">
          <option value="fabric">Fabric</option>
          <option value="forge">Forge</option>
          <option value="neo">NeoForge</option>
          <option value="quilt">Quilt</option>
        </select>
      </div>
      <div id="liVerBox"><div class="tiny muted mt-8">正在读取加载器版本…</div></div>
      <div class="set-row"><label>安装后名称</label><input class="input" id="liName" value="${PCL.esc(base + '-Fabric')}" /></div>
      <div class="tiny muted mt-8" id="liHint">安装会新建一个带加载器的版本，原版保留。Fabric 会按 PCL 的习惯自动安装 Fabric API。</div>`;
    PCL.modal({
      key: `loader-install:${id}`,
      title: `安装 Mod 加载器 · ${id}`,
      width: 560,
      body,
      footer: '<button class="btn" data-close>取消</button><button class="btn primary" id="liInstall">开始安装</button>',
      onMount: (wrap, close) => {
        const loaderSel = PCL.$('#liLoader', wrap);
        const box = PCL.$('#liVerBox', wrap);
        const nameInput = PCL.$('#liName', wrap);
        const hint = PCL.$('#liHint', wrap);
        const installBtn = PCL.$('#liInstall', wrap);
        let versions = [];
        let reqSeq = 0;
        let installing = false;

        const refresh = async (loader) => {
          if (installing) return;
          // 切换加载器时旧请求必须作废：否则 Fabric 列表晚到会覆盖 Forge 下拉框，
          // 按钮却按 Forge 提交 Fabric 版本号，安装必然失败或装错加载器
          const seq = ++reqSeq;
          versions = [];
          installBtn.disabled = true;
          box.innerHTML = '<div class="tiny muted mt-8">正在读取加载器版本…</div>';
          try {
            const list = await loaderVersionsFor(loader, base);
            if (seq !== reqSeq) return;
            versions = Array.isArray(list) ? list : [];
            if (!versions.length) throw new Error(`没有找到适用于 ${base} 的 ${LOADER_LABEL[loader]} 版本`);
            const opts = versions
              .map((x) => `<option value="${PCL.esc(x.version)}">${PCL.esc(x.version)}${x.stable ? '（推荐）' : ''}</option>`)
              .join('');
            box.innerHTML = `<div class="set-row"><label>${LOADER_LABEL[loader]} 版本</label><select class="select" id="liVer">${opts}</select></div>`;
            const verSel = PCL.$('#liVer', wrap);
            const syncName = () => {
              nameInput.value = `${base}-${LOADER_LABEL[loader]} ${verSel.value}`.trim();
            };
            verSel.addEventListener('change', syncName);
            syncName();
            hint.textContent = loader === 'fabric'
              ? '安装会新建一个带 Fabric 的版本，原版保留；Fabric API 会一起安装（PCL 默认行为）。'
              : '安装会新建一个带加载器的版本，原版保留；不会改动原来的版本。';
            installBtn.disabled = installing;
          } catch (e) {
            if (seq !== reqSeq) return;
            box.innerHTML = `<div class="tiny" style="color:var(--danger);line-height:1.7">${PCL.esc(String(e.message || e))}</div>`;
            hint.textContent = '读取版本失败，可以重新选择加载器或稍后再试。';
            installBtn.disabled = true;
          }
        };

        loaderSel.addEventListener('change', () => { if (!installing) refresh(loaderSel.value); });
        refresh('fabric');

        installBtn.addEventListener('click', async () => {
          if (installing) return;
          const loader = loaderSel.value;
          const verSel = PCL.$('#liVer', wrap);
          if (!verSel || !verSel.value) return PCL.toast('请先选择加载器版本', 'error');
          if (!versions.some((x) => x.version === verSel.value)) {
            return PCL.toast('加载器版本列表已更新，请重新选择加载器', 'error');
          }
          installing = true;
          loaderSel.disabled = true;
          nameInput.disabled = true;
          installBtn.disabled = true;
          installBtn.textContent = '安装中…';
          let r;
          try {
            r = await API.versions.installLoader({
              gameVersion: base,
              loader,
              loaderVersion: verSel.value,
              name: nameInput.value.trim(),
            });
            if (!r || r.ok === false) throw new Error((r && r.error) || '安装失败');
          } catch (e) {
            // 只有加载器安装本身失败才恢复安装按钮；安装成功后的收尾失败单独提示，避免重复安装
            installing = false;
            PCL.toast('安装加载器失败：' + PCL.errorText(e), 'error', 5000);
            if (loaderSel.isConnected) loaderSel.disabled = false;
            if (nameInput.isConnected) nameInput.disabled = false;
            if (installBtn.isConnected) {
              installBtn.disabled = false;
              installBtn.textContent = '开始安装';
            }
            return;
          }
          close();
          let switched = true;
          try {
            await PCL.saveSettings({ version: r.id });
          } catch (e) {
            switched = false;
            PCL.toast(`已安装 ${r.id}，但设为当前版本失败：${PCL.errorText(e)}`, 'error', 6000);
          }
          try {
            PCL.state.versions = await API.versions.list();
          } catch (e) {
            PCL.toast('刷新版本列表失败：' + PCL.errorText(e), 'error', 5000);
          }
          PCL.toast(`已安装 ${r.id}${r.fabricApi ? '，Fabric API 已就绪' : ''}${switched ? '' : '（当前版本未切换）'}`, switched ? 'success' : 'info', 4500);
          if (r.fabricApiError) PCL.toast('Fabric API 下载失败：' + r.fabricApiError, 'error', 5000);
          PCL.state.pageData.versionDetail = null;
          PCL.state.pageData.vSettings = null;
          PCL.state.pageData.vTab = 'mods';
          if (PCL.state.page === 'version') PCL.go('version', { id: r.id });
          else PCL.render();
        });
      },
    });
  }

  P.openLoaderInstall = openLoaderInstall;

  /* ---------------------- 版本设置弹窗 ---------------------- */
  async function versionDetailModal(id) {
    let detail = null;
    let stored = {};
    try {
      [detail, stored] = await Promise.all([API.versions.detail(id), API.versions.getSettings(id)]);
    } catch (e) {
      PCL.toast('读取版本信息失败：' + (e.message || e), 'error');
      return;
    }
    const globals = PCL.state.settings || {};
    const v = PCL.state.versions.find((x) => x.id === id) || { id };
    let iso = stored.isolation === 'on' || (stored.isolation !== 'off' && globals.versionIsolation);
    const globalW = PCL.normalizeGameDimension(globals.gameWidth, 854);
    const globalH = PCL.normalizeGameDimension(globals.gameHeight, 480);
    const winW = stored.windowMode === 'custom' && Object.prototype.hasOwnProperty.call(stored, 'windowWidth')
      ? PCL.normalizeGameDimension(stored.windowWidth, globalW)
      : globalW;
    const winH = stored.windowMode === 'custom' && Object.prototype.hasOwnProperty.call(stored, 'windowHeight')
      ? PCL.normalizeGameDimension(stored.windowHeight, globalH)
      : globalH;
    const storedMem = PCL.normalizeMemoryLimit(stored.maxMemory, 0);
    const mem = stored.memoryMode === 'custom' && storedMem > 0 ? storedMem : 0;

    const tabHtml = (tab) => {
      if (tab === 'overview') {
        return `<div class="kv">
          <span class="k">版本名称</span><span class="v">${PCL.esc(id)}</span>
          <span class="k">基础版本</span><span class="v">${PCL.esc(v.inheritsFrom || '（无）')}</span>
          <span class="k">加载器</span><span class="v">${PCL.esc(v.loader || '原版')}</span>
          <span class="k">主类</span><span class="v">${PCL.esc(detail.mainClass || '')}</span>
          <span class="k">Java 要求</span><span class="v">${detail.javaVersion ? 'Java ' + detail.javaVersion.majorVersion : '未标注'}</span>
          <span class="k">资源索引</span><span class="v">${PCL.esc(detail.assets || '—')}</span>
          <span class="k">版本目录</span><span class="v">${PCL.esc(detail.dir || '')}</span>
        </div>
        <div class="mt-16 tiny muted" style="line-height:1.8">
          版本隔离：${iso ? '已开启（Mod、存档、配置都在该版本目录内）' : '已关闭（与其他版本共用 .minecraft 根目录）'}
        </div>`;
      }
      if (tab === 'mods') {
        const mods = detail.mods || [];
        return mods.length
          ? `<div style="max-height:340px">${mods
              .map(
                (m) => `<div class="row" style="padding:7px 4px">
                  <div class="vicon" style="width:26px;height:26px;font-size:9px">MOD</div>
                  <div class="row-main"><div class="row-title" style="font-weight:400">${PCL.esc(m)}</div></div>
                </div>`
              )
              .join('')}</div>`
          : `<div class="empty">该版本 mods 目录为空<br/><span class="tiny">可以在「下载 → Mod」里搜索安装</span></div>`;
      }
      return `<div class="field"><label>窗口宽度</label><div class="control"><input class="input" id="vW" type="number" min="1" max="16384" step="1" value="${winW}" /></div></div>
        <div class="field"><label>窗口高度</label><div class="control"><input class="input" id="vH" type="number" min="1" max="16384" step="1" value="${winH}" /></div></div>
        <div class="field"><label>最大内存</label><div class="control"><input class="input" id="vMem" type="number" min="0" max="${PCL.MEMORY_MAX}" step="1" value="${mem}" placeholder="0 = 自动" /><span class="hint">MB（0 自动，512–${PCL.MEMORY_MAX}）</span></div></div>
        <div class="field"><label>JVM 参数</label><div class="control"><input class="input" id="vJvm" value="${PCL.esc(stored.jvmArgs || '')}" placeholder="-XX:+UseG1GC" /></div></div>
        <div class="field"><label>版本隔离</label><div class="control"><div class="switch ${iso ? 'on' : ''}" id="vIso"></div><span class="hint">开启后该版本的 Mod、存档独立存放</span></div></div>
        <div class="tiny muted mt-12">这些设置只对「${PCL.esc(id)}」生效；0 内存表示跟随全局自动分配。</div>`;
    };

    PCL.modal({
      key: `version-settings:${id}`,
      title: `版本设置 · ${id}`,
      width: 600,
      body: `<div class="flex gap-8" style="margin-bottom:14px">
          <button class="btn small outline" data-tab="overview">概览</button>
          <button class="btn small outline" data-tab="mods">Mod 管理</button>
          <button class="btn small outline" data-tab="launch">启动设置</button>
        </div>
        <div id="verTabBody"></div>`,
      footer: `<button class="btn" data-close>关闭</button><button class="btn primary" id="verSave">保存</button>`,
      onMount: (wrap, close) => {
        let tab = 'overview';
        const body = wrap.querySelector('#verTabBody');
        const draw = () => {
          body.innerHTML = tabHtml(tab);
          PCL.$$('[data-tab]', wrap).forEach((b) => b.classList.toggle('primary', b.dataset.tab === tab));
          PCL.$('#vIso', wrap)?.addEventListener('click', (e) => {
            iso = e.currentTarget.classList.toggle('on');
          });
        };
        PCL.$$('[data-tab]', wrap).forEach((b) =>
          b.addEventListener('click', () => {
            tab = b.dataset.tab;
            draw();
          })
        );
        draw();

        let saving = false;
        wrap.querySelector('#verSave').addEventListener('click', async () => {
          if (saving) return;
          if (tab !== 'launch') {
            close();
            return;
          }
          const saveBtn = wrap.querySelector('#verSave');
          const wInput = wrap.querySelector('#vW');
          const hInput = wrap.querySelector('#vH');
          const rawW = wInput ? wInput.value : '';
          const rawH = hInput ? hInput.value : '';
          const width = PCL.normalizeGameDimension(rawW, 854);
          const height = PCL.normalizeGameDimension(rawH, 480);
          if (wInput) wInput.value = String(width);
          if (hInput) hInput.value = String(height);
          const adjusted = String(rawW).trim() !== String(width) || String(rawH).trim() !== String(height);
          const memInput = wrap.querySelector('#vMem');
          const rawMem = memInput ? memInput.value : '';
          const memValue = PCL.normalizeMemoryLimit(rawMem, 0);
          if (memInput) memInput.value = String(memValue);
          const memAdjusted = String(rawMem).trim() !== String(memValue) && Number(rawMem) !== memValue;
          const patch = {
            windowMode: 'custom',
            windowWidth: width,
            windowHeight: height,
            memoryMode: memValue > 0 ? 'custom' : 'auto',
            maxMemory: memValue,
            jvmArgs: wrap.querySelector('#vJvm').value.trim(),
            isolation: iso ? 'on' : 'off',
          };
          saving = true;
          if (saveBtn) {
            saveBtn.disabled = true;
            saveBtn.textContent = '保存中…';
          }
          try {
            await API.versions.setSettings(id, patch);
          } catch (e) {
            saving = false;
            if (saveBtn && saveBtn.isConnected) {
              saveBtn.disabled = false;
              saveBtn.textContent = '保存';
            }
            PCL.toast('保存版本设置失败：' + PCL.errorText(e), 'error', 4200);
            return;
          }
          const notes = [];
          if (adjusted) notes.push(`窗口宽高需为 1–16384，已调整为 ${width} × ${height}`);
          if (memAdjusted) notes.push(`最大内存需为 0（自动）或 512–${PCL.MEMORY_MAX} MB，已调整为 ${memValue}`);
          let refreshWarning = '';
          try {
            const list = await API.versions.list();
            if (!Array.isArray(list)) throw new Error('版本列表返回格式异常');
            PCL.state.versions = list;
          } catch (e) {
            // 设置已经落盘，列表刷新失败只能作为警告提示，不能把保存误报为失败并让用户重复提交
            refreshWarning = '刷新版本列表失败：' + PCL.errorText(e);
          }
          const summary = [`版本设置已保存${notes.length ? '；' + notes.join('；') : ''}`, refreshWarning].filter(Boolean).join('；');
          PCL.toast(summary, refreshWarning ? 'error' : notes.length ? 'info' : 'success', refreshWarning ? 5200 : notes.length ? 3600 : 2600);
          close();
          PCL.render();
        });
      },
    });
  }

  PCL.versionDetailModal = versionDetailModal;

  /* ---------------------- 版本设置页（PCL2 侧栏详情） ---------------------- */
  P.version = {
    sidebar: true,
    async render(state) {
      const id = state.params.id || state.settings.version;
      if (!id) return '<div class="empty">未选择版本</div>';
      const pd = state.pageData;
      if (!pd.versionDetail || pd.versionDetail.id !== id) {
        try {
          pd.versionDetail = { ...(await API.versions.detail(id)), id };
        } catch (e) {
          return `<div class="card" style="margin:18px">读取版本信息失败：${PCL.esc(e.message || e)}</div>`;
        }
      }
      if (!pd.vSettings || pd.vSettings.id !== id) {
        pd.vSettings = { id, ...(await API.versions.getSettings(id)) };
      }
      const detail = pd.versionDetail;
      const v = (state.versions || []).find((x) => x.id === id) || { id };
      const vc = pd.vSettings;
      const tab = pd.vTab || 'launch';
      const contentAction = String(pd.contentActionBusy || '');
      const contentBusy = !!contentAction;
      const exportAction = String(pd.versionExportBusy || '');
      const repairBusyId = String(pd.versionRepairBusy || '');
      const renameBusyId = String(pd.versionRenameBusy || '');
      // 导出、文件修复、内容启停/删除、重命名都会读写同一个版本目录：共用页面级互斥，切页签重绘后仍保持禁用
      const fileBusy = contentBusy || !!exportAction || !!repairBusyId || !!renameBusyId;
      const repairResult = pd.versionRepairResult && pd.versionRepairResult.id === id ? pd.versionRepairResult.text : '';
      const s = state.settings || {};
      const info = pd.appInfo || {};
      const javas = pd.javaList || [];

      const sideItem = (key, label, icon) =>
        `<div class="vside-item ${tab === key ? 'active' : ''}" data-vtab="${key}">
           <span class="vside-icon">${Icons[icon] || ''}</span><span>${label}</span>
         </div>`;

      const banner = `<div class="vd-banner" id="vdBanner">
        <span class="vd-info">!</span>
        <span>这些设置只对该游戏版本生效，不影响其他版本。</span>
        <button class="vd-x" id="vdBannerX">×</button>
      </div>`;

      if (tab === 'mods' && (!pd.content || pd.content.id !== id)) {
        try {
          const [cm, cr, cs] = await Promise.all([
            API.content.list(id, 'mods'),
            API.content.list(id, 'resourcepacks'),
            API.content.list(id, 'shaderpacks'),
          ]);
          pd.content = { id, data: { mods: cm, resourcepacks: cr, shaderpacks: cs } };
        } catch (e) {
          pd.content = { id, data: {}, error: String(e.message || e) };
        }
        if (!pd.contentKind) pd.contentKind = 'mods';
      }
      let body = '';
      if (tab === 'overview') {
        body = `
          <div class="card vd-card vd-overview">
            <div class="vd-over-head">
              <div class="vd-over-block">${PCL.blockIcon(PCL.blockKind(v))}</div>
              <div>
                <div class="vd-over-name">${PCL.esc(id)} ${id === s.version ? '<span class="tag">当前使用</span>' : ''}</div>
                <div class="vd-over-sub">${PCL.esc(v.loader || '原版')} · ${PCL.fmtSize(v.size)} · ${v.mods ? v.mods + ' 个 Mod' : '无 Mod'}</div>
              </div>
              <div class="vd-over-actions">
                <button class="btn small" id="vdRename" ${fileBusy ? 'disabled' : ''}>${Icons.copy}${renameBusyId === id ? '重命名中…' : '重命名'}</button>
                <button class="btn small" id="vdOpenDir2">${Icons.folder}打开版本目录</button>
              </div>
            </div>
            <div class="kv vd-kv">
              <span class="k">基础版本</span><span class="v">${PCL.esc(v.inheritsFrom || '（无）')}</span>
              <span class="k">加载器</span><span class="v">${PCL.esc(v.loader || '原版')}</span>
              <span class="k">主类</span><span class="v ellipsis">${PCL.esc(detail.mainClass || '')}</span>
              <span class="k">Java 要求</span><span class="v">${detail.javaVersion ? 'Java ' + detail.javaVersion.majorVersion : '未标注'}</span>
              <span class="k">资源索引</span><span class="v">${PCL.esc(detail.assets || '—')}</span>
              <span class="k">版本目录</span><span class="v ellipsis">${PCL.esc(detail.dir || '')}</span>
            </div>
            <div class="vd-repair">
              <div class="vd-repair-main">
                <div class="vd-repair-title">版本文件自检</div>
                <div class="vd-repair-desc" id="vdRepairDesc">${PCL.esc(
                  repairBusyId === id
                    ? pd.versionRepairText || '正在逐个检查版本文件，缺失的会自动补全…'
                    : repairBusyId
                      ? '其他版本正在检查修复，请稍候…'
                      : fileBusy
                        ? '其他版本文件操作进行中，请稍候…'
                        : repairResult || '检查客户端 jar、依赖库、资源索引与资源文件，缺什么补什么。'
                )}</div>
              </div>
              <button class="btn small" id="vdRepair" ${fileBusy ? 'disabled' : ''}>${Icons.wrench}${
                repairBusyId === id ? '检查中…' : repairBusyId ? '其他版本修复中…' : fileBusy ? '其他操作进行中…' : '检查并修复'
              }</button>
            </div>
          </div>`;
      } else if (tab === 'mods') {
        const mainLoader = /fabric/i.test(detail.mainClass || '')
          ? 'Fabric'
          : /neoforge/i.test(detail.mainClass || '')
            ? 'NeoForge'
            : /quilt/i.test(detail.mainClass || '')
              ? 'Quilt'
              : /forge/i.test(detail.mainClass || '')
                ? 'Forge'
                : '';
        const loaderName = String(v.loader || mainLoader || '').trim();
        const cdata = (pd.content && pd.content.id === id && pd.content.data) || {};
        const kind = pd.contentKind || 'mods';
        const kinds = [
          { id: 'mods', label: 'Mod', icon: 'mod', empty: '该版本的 Mods 目录为空，可以在「下载 → Mod」里安装。' },
          { id: 'resourcepacks', label: '资源包', icon: 'image', empty: '该版本还没有资源包，可以把 zip 拖进目录，或到「下载 → 资源包」获取。' },
          { id: 'shaderpacks', label: '光影包', icon: 'shader', empty: '该版本还没有光影包，可以把 zip 拖进目录，或到「下载 → 光影包」获取。' },
        ];
        const curKind = kinds.find((k) => k.id === kind) || kinds[0];
        const cur = cdata[kind] || { items: [], duplicates: [], dir: '' };
        const items = cur.items || [];
        const dups = cur.duplicates || [];
        const dupHtml = dups.length
          ? `<div class="content-dup">${Icons.alert}<span>发现 ${dups.length} 组重复安装：${dups
              .map((d) => `${PCL.esc(d.label)}（${d.names.length} 份）`)
              .join('、')}。同一内容装多份可能导致崩溃，建议只保留一份。</span></div>`
          : '';
        const tabsHtml = kinds
          .map((k) => {
            const n = (cdata[k.id] && cdata[k.id].items ? cdata[k.id].items.length : 0);
            return `<button class="content-tab ${kind === k.id ? 'active' : ''}" data-ckey="${k.id}">${k.label}<span>${n}</span></button>`;
          })
          .join('');
        const errHtml = pd.content && pd.content.error
          ? `<div class="content-dup">${Icons.alert}<span>读取内容列表失败：${PCL.esc(pd.content.error)}</span></div>`
          : '';
        body = `
          ${
            kind === 'mods'
              ? `<div class="card vd-card">
            <div class="card-title">Mod 加载器
              <span class="tag" style="margin-left:8px;${loaderName ? 'background:#eefaf3;border-color:#bfe6d2;color:#2fa060' : ''}">${PCL.esc(loaderName || '原版')}</span>
              ${loaderName ? '' : '<button class="btn small primary" style="margin-left:auto" id="vdInstallLoader">安装 Mod 加载器</button>'}
            </div>
            <div class="tiny muted" style="line-height:1.8">
              ${
                loaderName
                  ? `当前是 ${PCL.esc(loaderName)} 版本，可以直接在「下载 → Mod」里安装模组。`
                  : '当前是原版版本。原版不能加载 Mod；安装一个带 Fabric / Forge / NeoForge / Quilt 的新版本后，再去「下载 → Mod」装模组。'
              }
            </div>
          </div>`
              : ''
          }
          <div class="card vd-card ${kind === 'mods' ? 'mt-12' : ''}">
            <div class="card-title">内容管理
              <span class="sub" style="margin-left:7px">${items.length} 个文件${kind === 'mods' ? '' : ' · ' + curKind.label}</span>
              <div style="margin-left:auto;display:flex;gap:6px">
                <button class="btn small" id="vdContentEnableAll" ${fileBusy ? 'disabled' : ''}>${contentAction === `all:${kind}:enable` ? '启用中…' : '全部启用'}</button>
                <button class="btn small" id="vdContentDisableAll" ${fileBusy ? 'disabled' : ''}>${contentAction === `all:${kind}:disable` ? '禁用中…' : '全部禁用'}</button>
                <button class="btn small" id="vdContentOpen">${Icons.folder}打开目录</button>
              </div>
            </div>
            <div class="content-tabs">${tabsHtml}</div>
            ${errHtml}
            ${dupHtml}
            <div class="vd-mod-list">
              ${
                items.length
                  ? items
                      .map((it) => {
                        const enabled = !!it.enabled;
                        const sub = [it.base, it.desc].filter(Boolean).join(' · ');
                        return `<div class="vd-mod ${enabled ? '' : 'off'}">
                          <span class="vd-mod-ico">${Icons[curKind.icon] || Icons.mod}</span>
                          <span class="grow content-main">
                            <span class="content-title">${PCL.esc(it.title || it.base)}${it.version ? `<em>${PCL.esc(it.version)}</em>` : ''}</span>
                            <span class="content-sub ellipsis">${PCL.esc(sub)} · ${PCL.fmtSize(it.size)}</span>
                          </span>
                          <span class="tag">${enabled ? '已启用' : '已禁用'}</span>
                          <button class="btn small" data-content-toggle="${PCL.esc(it.name)}" data-enabled="${enabled ? '0' : '1'}" ${fileBusy ? 'disabled' : ''}>${contentAction === `toggle:${kind}:${it.name}` ? '处理中…' : enabled ? '禁用' : '启用'}</button>
                          <button class="btn small danger" data-content-del="${PCL.esc(it.name)}" title="删除" ${fileBusy ? 'disabled' : ''}>${Icons.trash}</button>
                        </div>`;
                      })
                      .join('')
                  : `<div class="empty" style="padding:26px 0">${curKind.empty}</div>`
              }
            </div>
            <div class="tiny muted mt-8">${curKind.label}目录：${PCL.esc(cur.dir || '')} · .disabled 是 PCL 兼容的禁用文件，删除不可撤销。</div>
          </div>`;
      } else if (tab === 'export') {
        body = `
          <div class="card vd-card">
            <div class="card-title">导出</div>
            <div class="set-row"><label>版本目录</label><input class="input" value="${PCL.esc(detail.dir || '')}" readonly /></div>
            <div class="set-row"><label>导出内容</label><span class="tiny muted">版本 JSON、客户端 jar、Mods 与配置（不含存档与日志）</span></div>
            <div class="row" style="gap:8px;flex-wrap:wrap">
              <button class="btn primary" id="vdExport" ${fileBusy ? 'disabled' : ''}>${exportAction === 'zip' ? '导出中…' : `${Icons.package}导出为 ZIP 压缩包`}</button>
              <button class="btn" id="vdExportPack" ${fileBusy ? 'disabled' : ''}>${exportAction === 'pack' ? '导出中…' : `${Icons.package}导出整合包 (.mrpack)`}</button>
            </div>
            <div class="tiny muted mt-8">ZIP 用于备份/手动安装；.mrpack 会把 Mod、资源包、光影与配置放进 overrides，可在「下载 → 整合包」重新导入。</div>
          </div>`;
      } else {
        const isoVal = vc.isolation || '';
        const memMode = vc.memoryMode || 'global';
        const totalMB = info.totalMem || s.totalMem || 4096;
        const freeMB = info.freeMem || Math.round(totalMB * 0.55);
        const usedMB = Math.max(0, totalMB - freeMB);
        const customAlloc = PCL.normalizeMemoryLimit(vc.maxMemory, 0);
        const globalAlloc = PCL.normalizeMemoryLimit(s.maxMemory, 0);
        const allocMB = memMode === 'custom' && customAlloc > 0 ? customAlloc : globalAlloc || s.defaultMemory || totalMB;
        const memMax = PCL.memSliderMax(totalMB, allocMB);
        const fmtGB = (mb) => (mb >= 1024 ? (mb / 1024).toFixed(1) + ' GB' : Math.round(mb) + ' MB');
        const usedPct = Math.min(100, (usedMB / totalMB) * 100);
        const allocPct = Math.min(100, (allocMB / totalMB) * 100);
        const javaVal = vc.javaPath || '';
        const javaOpts = javas
          .map((j) => `<option value="${PCL.esc(j.path)}" ${javaVal === j.path ? 'selected' : ''}>Java ${j.major} · ${PCL.esc((j.path || '').split(/[\\/]/).slice(-2).join('/'))}</option>`)
          .join('');
        body = `
          ${banner}
          <div class="card vd-card">
            <div class="card-title">启动选项</div>
            <div class="set-row vd-row"><label>版本隔离</label>
              <select class="select" id="vdIso">
                <option value="on" ${isoVal !== 'off' ? 'selected' : ''}>开启</option>
                <option value="off" ${isoVal === 'off' ? 'selected' : ''}>关闭</option>
              </select>
            </div>
            <div class="set-row vd-row"><label>游戏窗口标题</label>
              <input class="input" id="vdTitleInput" value="${PCL.esc(vc.gameTitle || '')}" placeholder="跟随全局设置" />
            </div>
            <div class="set-row vd-row"><label>自定义信息</label>
              <input class="input" id="vdCustomInfo" value="${PCL.esc(vc.customInfo || '')}" placeholder="跟随全局设置" />
            </div>
            <div class="set-row vd-row"><label>游戏 Java</label>
              <select class="select" id="vdJava">
                <option value="" ${!javaVal ? 'selected' : ''}>跟随全局设置</option>
                ${javaOpts}
              </select>
            </div>
            <div class="set-row vd-row"><label>全屏启动</label>
              <select class="select" id="vdFullscreen">
                <option value="" ${!vc.fullscreen ? 'selected' : ''}>跟随全局设置</option>
                <option value="on" ${vc.fullscreen === 'on' ? 'selected' : ''}>全屏</option>
                <option value="off" ${vc.fullscreen === 'off' ? 'selected' : ''}>窗口模式</option>
              </select>
            </div>
          </div>

          <div class="card vd-card mt-12">
            <div class="card-title">存档保护</div>
            <div class="set-row vd-row"><label>启动前自动备份存档</label>
              <select class="select" id="vdAutoBackupSaves">
                <option value="off" ${vc.autoBackupSaves !== 'on' ? 'selected' : ''}>关闭</option>
                <option value="on" ${vc.autoBackupSaves === 'on' ? 'selected' : ''}>开启</option>
              </select>
            </div>
            <div class="tiny muted" style="line-height:1.7">开启后，每次启动该版本前只备份有变化的世界，每个世界保留最近 3 份自动备份，可在「更多 → 百宝箱 → 存档管理」查看与还原；手动备份不受影响。</div>
          </div>

          <div class="card vd-card mt-12">
            <div class="card-title">游戏内存</div>
            <div class="vd-mem-modes">
              <label class="skin-radio ${memMode === 'global' ? 'on' : ''}" data-memmode="global"><span class="radio-dot"></span>跟随全局设置</label>
              <label class="skin-radio ${memMode === 'auto' ? 'on' : ''}" data-memmode="auto"><span class="radio-dot"></span>自动配置</label>
              <label class="skin-radio ${memMode === 'custom' ? 'on' : ''}" data-memmode="custom"><span class="radio-dot"></span>自定义</label>
            </div>
            <div class="vd-mem-slider ${memMode === 'custom' ? '' : 'hidden'}">
              <input class="mem-range" id="vdMemRange" type="range" min="512" max="${memMax}" step="256" value="${allocMB}" title="可分配上限 ${memMax} MB（按物理内存约 75%，至少 8 GB）" />
              <span class="vd-mem-val" id="vdMemVal">${fmtGB(allocMB)}</span>
            </div>
            <div class="set-row vd-row mt-8"><label>启动游戏前进行内存优化</label>
              <select class="select" id="vdOptimize">
                <option value="" ${!vc.optimizeMem ? 'selected' : ''}>跟随全局设置（${s.optimizeMem !== false ? '开启' : '关闭'}）</option>
                <option value="on" ${vc.optimizeMem === 'on' ? 'selected' : ''}>开启</option>
                <option value="off" ${vc.optimizeMem === 'off' ? 'selected' : ''}>关闭</option>
              </select>
            </div>
            <div class="vd-bars">
              <div class="vd-bar-col">
                <div class="vd-bar-head"><span>已使用内存</span><span></span></div>
                <div class="vd-bar"><i style="width:${usedPct}%"></i></div>
                <div class="vd-bar-num">${fmtGB(usedMB)} / ${fmtGB(totalMB)}</div>
              </div>
              <div class="vd-bar-col">
                <div class="vd-bar-head"><span>游戏分配</span><span></span></div>
                <div class="vd-bar"><i style="width:${allocPct}%"></i></div>
                <div class="vd-bar-num">${fmtGB(allocMB)}</div>
              </div>
            </div>
          </div>

          <div class="card vd-card mt-12">
            <div class="card-title">服务器</div>
            <div class="set-row vd-row"><label>登录方式</label>
              <select class="select" id="vdLoginMode">
                <option value="" ${!vc.loginMode ? 'selected' : ''}>正版登录或离线登录</option>
                <option value="online" ${vc.loginMode === 'online' ? 'selected' : ''}>仅正版登录</option>
                <option value="offline" ${vc.loginMode === 'offline' ? 'selected' : ''}>仅离线登录</option>
              </select>
            </div>
            <div class="set-row vd-row"><label>服务器地址</label>
              <input class="input" id="vdServer" value="${PCL.esc(vc.serverAddress || '')}" placeholder="留空则直接进入游戏主菜单" />
            </div>
          </div>

          <div class="card vd-card mt-12">
            <div class="card-title">高级启动参数</div>
            <div class="set-row vd-row"><label>JVM 参数</label>
              <input class="input" id="vdJvmArgs" value="${PCL.esc(vc.jvmArgs || '')}" placeholder="留空则使用全局 JVM 参数；多个参数用空格分隔" />
            </div>
            <div class="set-row vd-row"><label>游戏参数</label>
              <input class="input" id="vdGameArgs" value="${PCL.esc(vc.gameArgs || '')}" placeholder="留空则使用全局游戏参数，例如 --width 1280 --height 720" />
            </div>
            <div class="tiny muted" style="line-height:1.7">参数按空格分隔，含空格的路径用英文双引号包住；保存后下次启动生效。</div>
          </div>`;
      }

      return `
        <div class="vside">
          ${sideItem('overview', '概览', 'box')}
          ${sideItem('launch', '设置', 'wrench')}
          ${sideItem('mods', '内容管理', 'mod')}
          ${sideItem('export', '导出', 'package')}
        </div>
        <div class="grow vd-grow">${body}</div>`;
    },

    async mount(root, state) {
      const id = state.params.id || state.settings.version;
      const isDetailFileBusy = () =>
        !!(state.pageData.versionExportBusy || state.pageData.versionRepairBusy || state.pageData.contentActionBusy || state.pageData.versionRenameBusy);
      PCL.$$('[data-vtab]', root).forEach((el) =>
        el.addEventListener('click', () => {
          state.pageData.vTab = el.dataset.vtab;
          PCL.render();
        })
      );

      PCL.$('#vdBannerX', root)?.addEventListener('click', () => {
        const b = PCL.$('#vdBanner', root);
        if (b) b.remove();
      });
      PCL.$('#vdOpenDir2', root)?.addEventListener('click', () => PCL.openDir('打开版本目录', () => API.versions.open(id)));
      PCL.$('#vdRename', root)?.addEventListener('click', () => {
        if (isDetailFileBusy()) return;
        const body = `<div class="set-row"><label>新版本名称</label><input class="input" id="vdRenameInput" value="${PCL.esc(id)}" maxlength="80" /></div>
          <div class="tiny muted mt-8">只修改版本文件夹、JSON 与 jar 的名称，Mod、存档和独立设置都会保留。</div>
          <div class="tiny mt-8" id="vdRenameErr" style="color:var(--danger)"></div>`;
        PCL.modal({
          key: `version-rename:${id}`,
          title: `重命名版本 · ${id}`,
          width: 500,
          body,
          footer: '<button class="btn" data-close>取消</button><button class="btn primary" id="vdRenameSave">重命名</button>',
          onMount: (wrap, close) => {
            const input = PCL.$('#vdRenameInput', wrap);
            const saveBtn = PCL.$('#vdRenameSave', wrap);
            const err = PCL.$('#vdRenameErr', wrap);
            let saving = false;
            input?.focus();
            input?.select();
            const submit = async () => {
              if (saving) return;
              if (isDetailFileBusy()) {
                if (err) err.textContent = '其他版本文件操作正在进行，请稍候';
                return;
              }
              const name = String(input?.value || '').trim();
              if (!name) { if (err) err.textContent = '请输入新版本名称'; return; }
              if (name === id) { if (err) err.textContent = '新名称和原版本相同'; return; }
              saving = true;
              state.pageData.versionRenameBusy = id;
              saveBtn.disabled = true;
              saveBtn.textContent = '重命名中…';
              if (state.page === 'version') await PCL.render();
              let r;
              try {
                r = await API.versions.rename(id, name);
                if (!r || r.ok === false) throw new Error((r && r.error) || '重命名失败');
              } catch (e) {
                state.pageData.versionRenameBusy = '';
                saving = false;
                if (err) err.textContent = PCL.errorText(e);
                saveBtn.disabled = false;
                saveBtn.textContent = '重命名';
                if (state.page === 'version') await PCL.render();
                return;
              }
              state.pageData.versionRenameBusy = '';
              // 重命名已经在磁盘生效：后续刷新列表/同步当前版本失败要独立提示，不能回灌成“重命名失败”
              close();
              PCL.toast(`已重命名为 ${r.id}`, 'success', 2400);
              PCL.state.pageData.versionDetail = null;
              PCL.state.pageData.vSettings = null;
              PCL.state.pageData.content = null;
              try {
                PCL.state.versions = await API.versions.list();
              } catch (e) {
                PCL.toast(`已重命名为 ${r.id}，但刷新版本列表失败：${PCL.errorText(e)}`, 'error', 6000);
              }
              if (state.settings.version === id) {
                try {
                  await PCL.saveSettings({ version: r.id });
                } catch (e) {
                  PCL.toast(`已重命名为 ${r.id}，但更新当前版本设置失败：${PCL.errorText(e)}`, 'error', 6000);
                }
              }
              await PCL.go('version', { id: r.id });
            };
            saveBtn?.addEventListener('click', submit);
            input?.addEventListener('keydown', (e) => { if (PCL.isSubmitEnter(e)) submit(); });
          },
        });
      });
      PCL.$('#vdRepair', root)?.addEventListener('click', async (ev) => {
        // 修复会下载/覆盖版本文件：与其他版本文件操作页面级互斥，期间重绘或切到其他版本仍保持禁用，完成后结果按版本保留
        if (isDetailFileBusy()) return;
        const btn = ev.currentTarget;
        const desc = PCL.$('#vdRepairDesc', root);
        const runningText = '正在逐个检查版本文件，缺失的会自动补全…';
        state.pageData.versionRepairBusy = id;
        state.pageData.versionRepairText = runningText;
        state.pageData.versionRepairResult = null;
        btn.disabled = true;
        btn.innerHTML = `${Icons.refresh}<span>检查中…</span>`;
        if (desc) desc.textContent = runningText;
        try {
          const r = await API.versions.repair(id);
          if (!r || r.ok === false) throw new Error((r && r.error) || '修复失败');
          const fixed = r.fixed || { client: 0, libraries: 0, natives: 0, assets: 0, virtual: 0 };
          const baseText = r.totalFixed
            ? `已补全 ${r.totalFixed} 个文件：客户端 ${fixed.client} · 依赖库 ${fixed.libraries}${fixed.natives ? ` · 本地库 ${fixed.natives}` : ''} · 资源 ${fixed.assets}${fixed.virtual ? ` · 旧版映射 ${fixed.virtual}` : ''}`
            : (r.message || '文件完整，无需修复');
          const errCount = (r.errors || []).length;
          const errText = errCount ? `；${errCount} 个文件未能下载（${(r.errors || []).slice(0, 2).join('；')}）` : '';
          const resultText = `已检查 ${(r.checked && r.checked.libraries) || 0} 个依赖库、${(r.checked && r.checked.assets) || 0} 个资源。${baseText}${errText}`;
          state.pageData.versionRepairResult = { id, text: resultText };
          if (desc) desc.textContent = resultText;
          PCL.toast(r.totalFixed ? `已补全 ${r.totalFixed} 个文件` : '版本文件完整', errCount ? 'error' : 'success', 3600);
        } catch (e) {
          const msg = PCL.errorText(e);
          const resultText = '修复失败：' + msg;
          state.pageData.versionRepairResult = { id, text: resultText };
          if (desc) desc.textContent = resultText;
          PCL.toast(resultText, 'error', 5200);
        } finally {
          state.pageData.versionRepairBusy = '';
          state.pageData.versionRepairText = '';
          if (state.page === 'version') await PCL.render();
        }
      });
      PCL.$('#vdOpenMods', root)?.addEventListener('click', () => PCL.openDir('打开Mod文件夹', () => API.mods.open(id)));
      PCL.$('#vdInstallLoader', root)?.addEventListener('click', () => {
        const v = (state.versions || []).find((x) => x.id === id) || { id };
        openLoaderInstall(id, v);
      });

      const contentLabel = (kind) => (kind === 'mods' ? 'Mod' : kind === 'resourcepacks' ? '资源包' : '光影包');
      const ensureContent = () => {
        if (!state.pageData.content || state.pageData.content.id !== id) {
          state.pageData.content = { id, data: {} };
        }
        const data = state.pageData.content.data;
        for (const k of ['mods', 'resourcepacks', 'shaderpacks']) {
          if (!data[k] || !Array.isArray(data[k].items)) data[k] = { items: [], duplicates: [], dir: '' };
        }
        return data;
      };
      const applyContentResult = (kind, result) => {
        if (!result || !Array.isArray(result.items)) return false;
        ensureContent()[kind] = result;
        state.pageData.versionDetail = null;
        return true;
      };
      const reloadContent = async (kind) => {
        const k = kind || state.pageData.contentKind || 'mods';
        const r = await API.content.list(id, k);
        if (!r || !Array.isArray(r.items)) throw new Error('内容列表返回格式异常');
        applyContentResult(k, r);
        await PCL.render();
      };
      const dropCachedContent = (kind, name) => {
        const data = ensureContent();
        const payload = data[kind];
        if (!payload || !Array.isArray(payload.items)) return;
        const base = String(name || '').replace(/\.disabled$/i, '');
        payload.items = payload.items.filter((x) => x && x.name !== name && x.base !== base);
        if (Array.isArray(payload.duplicates)) {
          payload.duplicates = payload.duplicates
            .map((g) => ({ ...g, names: (g.names || []).filter((n) => n !== name) }))
            .filter((g) => (g.names || []).length > 1);
        }
        state.pageData.versionDetail = null;
      };
      const syncContentActionUi = () => {
        const busy = !!state.pageData.contentActionBusy;
        const action = String(state.pageData.contentActionBusy || '');
        const kind = state.pageData.contentKind || 'mods';
        PCL.$$('[data-content-toggle]', root).forEach((b) => {
          b.disabled = busy;
          const orig = b.dataset.enabled === '1' ? '启用' : '禁用';
          b.textContent = busy && action === `toggle:${kind}:${b.dataset.contentToggle}` ? '处理中…' : orig;
        });
        PCL.$$('[data-content-del]', root).forEach((b) => { b.disabled = busy; });
        const enableAll = PCL.$('#vdContentEnableAll', root);
        if (enableAll) {
          enableAll.disabled = busy;
          enableAll.textContent = busy && action === `all:${kind}:enable` ? '启用中…' : '全部启用';
        }
        const disableAll = PCL.$('#vdContentDisableAll', root);
        if (disableAll) {
          disableAll.disabled = busy;
          disableAll.textContent = busy && action === `all:${kind}:disable` ? '禁用中…' : '全部禁用';
        }
      };
      const restoreContentActionUi = async () => {
        syncContentActionUi();
        if (state.page === 'version') await PCL.render();
      };
      PCL.$$('[data-ckey]', root).forEach((btn) =>
        btn.addEventListener('click', () => {
          state.pageData.contentKind = btn.dataset.ckey;
          PCL.render();
        })
      );
      PCL.$$('[data-content-toggle]', root).forEach((btn) =>
        btn.addEventListener('click', async () => {
          if (isDetailFileBusy()) return;
          const kind = state.pageData.contentKind || 'mods';
          const label = contentLabel(kind);
          const name = btn.dataset.contentToggle;
          const enabled = btn.dataset.enabled === '1';
          const action = `${enabled ? '启用' : '禁用'}「${label}」`;
          const shownName = () => {
            const data = (state.pageData.content && state.pageData.content.data) || {};
            const items = (data[kind] && data[kind].items) || [];
            const base = name.replace(/\.disabled$/i, '');
            const hit = items.find((x) => x && (x.name === name || x.base === base));
            return hit && hit.name ? hit.name : name;
          };
          // 启停会重命名磁盘文件，重绘后也不能恢复可点击：操作状态记在页面数据上并禁用整组内容按钮
          state.pageData.contentActionBusy = `toggle:${kind}:${name}`;
          syncContentActionUi();
          let r;
          try {
            r = await API.content.toggle(id, kind, name, enabled);
          } catch (e) {
            state.pageData.contentActionBusy = '';
            PCL.reportActionError(action, e);
            await restoreContentActionUi();
            return;
          }
          state.pageData.contentActionBusy = '';
          // 切换接口本身返回最新列表：直接应用，避免列表刷新失败倒灌成“切换失败”
          if (applyContentResult(kind, r)) {
            await PCL.render();
            PCL.toast(`已${enabled ? '启用' : '禁用'}「${shownName()}」`, 'success', 1500);
            return;
          }
          try {
            await reloadContent(kind);
            PCL.toast(`已${enabled ? '启用' : '禁用'}「${shownName()}」`, 'success', 1500);
          } catch (e) {
            PCL.toast(`已${enabled ? '启用' : '禁用'}「${name}」，但刷新内容列表失败：${PCL.errorText(e)}`, 'error', 5600);
            await restoreContentActionUi();
          }
        })
      );
      PCL.$$('[data-content-del]', root).forEach((btn) =>
        btn.addEventListener('click', () => {
          if (isDetailFileBusy()) return;
          const kind = state.pageData.contentKind || 'mods';
          const label = contentLabel(kind);
          const name = btn.dataset.contentDel;
          PCL.confirm('删除' + label, `确定删除「${name}」？此操作不可撤销。`, async () => {
            if (isDetailFileBusy()) return;
            state.pageData.contentActionBusy = `delete:${kind}:${name}`;
            syncContentActionUi();
            try {
              const r = await API.content.remove(id, kind, name);
              if (r && r.ok === false) throw new Error(r.error || '删除失败');
            } catch (e) {
              state.pageData.contentActionBusy = '';
              PCL.reportActionError('删除「' + label + '」', e);
              await restoreContentActionUi();
              return;
            }
            state.pageData.contentActionBusy = '';
            // 删除已经生效：列表刷新失败只能提示警告，并在缓存中先移除已删除条目
            try {
              await reloadContent(kind);
            } catch (e) {
              dropCachedContent(kind, name);
              await PCL.render();
              PCL.toast(`已删除「${name}」，但刷新内容列表失败：${PCL.errorText(e)}`, 'error', 6000);
              return;
            }
            PCL.toast(`已删除「${name}」`, 'success', 1800);
          }, '删除');
        })
      );
      const toggleAll = async (btn, enabled) => {
        if (!btn || btn.disabled || isDetailFileBusy()) return;
        const kind = state.pageData.contentKind || 'mods';
        const label = contentLabel(kind);
        const action = `${enabled ? '全部启用' : '全部禁用'}「${label}」`;
        state.pageData.contentActionBusy = `all:${kind}:${enabled ? 'enable' : 'disable'}`;
        syncContentActionUi();
        let r;
        try {
          r = await API.content.toggleAll(id, kind, enabled);
        } catch (e) {
          state.pageData.contentActionBusy = '';
          PCL.reportActionError(action, e);
          await restoreContentActionUi();
          return;
        }
        state.pageData.contentActionBusy = '';
        const failed = Array.isArray(r && r.failed) ? r.failed : [];
        if (applyContentResult(kind, r)) {
          await PCL.render();
        } else {
          try {
            await reloadContent(kind);
          } catch (e) {
            PCL.toast(`已请求${enabled ? '启用' : '禁用'}全部${label}，但刷新内容列表失败：${PCL.errorText(e)}`, 'error', 6000);
            await restoreContentActionUi();
            return;
          }
        }
        if (failed.length) {
          const names = failed.map((f) => (f && f.name ? f.name : String(f))).slice(0, 3).join('、');
          const extra = failed.length > 3 ? ` 等 ${failed.length} 项` : '';
          const reason = failed[0] && failed[0].error ? `（${PCL.errorText(failed[0].error)}）` : '';
          PCL.toast(`已${enabled ? '启用' : '禁用'}部分${label}，但有 ${failed.length} 项失败${reason}：${names}${extra}`, 'error', 6500);
        } else {
          PCL.toast(`已${enabled ? '全部启用' : '全部禁用'}${label}`, 'success', 1800);
        }
      };
      PCL.$('#vdContentEnableAll', root)?.addEventListener('click', (e) => toggleAll(e.currentTarget, true));
      PCL.$('#vdContentDisableAll', root)?.addEventListener('click', (e) => toggleAll(e.currentTarget, false));
      PCL.$('#vdContentOpen', root)?.addEventListener('click', () => {
        const kind = state.pageData.contentKind || 'mods';
        PCL.openDir('打开' + contentLabel(kind) + '文件夹', () => API.content.open(id, kind));
      });

      if (!state.pageData.javaList) {
        API.java.detect()
          .then((list) => {
            state.pageData.javaList = list;
            if (state.page === 'version') PCL.render();
          })
          .catch(() => {});
      }

      const save = async (patch, rerender = false) => {
        let v;
        try {
          v = await API.versions.setSettings(id, patch);
        } catch (e) {
          // 保存失败时不能保留界面里看似已修改的控件值：提示原因并按上次成功保存的设置重绘回滚
          PCL.reportActionError('保存版本设置', e);
          if (state.page === 'version' && (state.params.id || state.settings.version) === id) {
            await PCL.render();
          }
          return false;
        }
        state.pageData.vSettings = { id, ...v };
        // 版本隔离开关会改变 mods / 资源包 / 光影包 / servers.dat 的实际目录：
        // 立即丢弃当前版本的详情与内容缓存并刷新版本列表，避免继续展示/操作旧目录里的文件
        if (patch && Object.prototype.hasOwnProperty.call(patch, 'isolation')) {
          state.pageData.versionDetail = null;
          state.pageData.content = null;
          state.pageData._srvGen = (state.pageData._srvGen || 0) + 1;
          delete state.pageData.serversData;
          try { state.versions = await API.versions.list(); } catch {}
        }
        if (rerender) PCL.render();
        else PCL.toast('已保存', 'success', 1200);
        return true;
      };

      PCL.$('#vdIso', root)?.addEventListener('change', (e) => save({ isolation: e.target.value }));
      PCL.$('#vdTitleInput', root)?.addEventListener('change', (e) => save({ gameTitle: e.target.value.trim() }));
      PCL.$('#vdCustomInfo', root)?.addEventListener('change', (e) => save({ customInfo: e.target.value.trim() }));
      PCL.$('#vdJava', root)?.addEventListener('change', (e) => save({ javaPath: e.target.value }));
      PCL.$('#vdFullscreen', root)?.addEventListener('change', (e) => save({ fullscreen: e.target.value }));
      PCL.$('#vdJvmArgs', root)?.addEventListener('change', (e) => save({ jvmArgs: e.target.value.trim() }));
      PCL.$('#vdGameArgs', root)?.addEventListener('change', (e) => save({ gameArgs: e.target.value.trim() }));
      PCL.$('#vdAutoBackupSaves', root)?.addEventListener('change', (e) => save({ autoBackupSaves: e.target.value }));
      PCL.$('#vdOptimize', root)?.addEventListener('change', (e) => save({ optimizeMem: e.target.value }));
      PCL.$('#vdLoginMode', root)?.addEventListener('change', (e) => save({ loginMode: e.target.value }));
      PCL.$('#vdServer', root)?.addEventListener('change', (e) => save({ serverAddress: e.target.value.trim() }));

      PCL.$$('[data-memmode]', root).forEach((el) =>
        el.addEventListener('click', () => save({ memoryMode: el.dataset.memmode }, true))
      );
      const range = PCL.$('#vdMemRange', root);
      if (range) {
        const label = PCL.$('#vdMemVal', root);
        const fmt = (mb) => (mb >= 1024 ? (mb / 1024).toFixed(1) + ' GB' : mb + ' MB');
        range.addEventListener('input', () => {
          if (label) label.textContent = fmt(Number(range.value));
        });
        range.addEventListener('change', () => save({ memoryMode: 'custom', maxMemory: Number(range.value) }, true));
      }

      PCL.$('#vdExport', root)?.addEventListener('click', async (e) => {
        if (isDetailFileBusy()) return;
        const btn = e.currentTarget;
        const packBtn = PCL.$('#vdExportPack', root);
        const zipOrig = btn.innerHTML;
        const packOrig = packBtn ? packBtn.innerHTML : '';
        state.pageData.versionExportBusy = 'zip';
        btn.disabled = true;
        btn.textContent = '导出中…';
        if (packBtn) packBtn.disabled = true;
        try {
          const r = await API.versions.export(id);
          if (r && r.ok === false) {
            if (r.canceled || r.cancelled) return;
            throw new Error(r.error || '导出失败');
          }
          if (r && r.path) PCL.toast('已导出到 ' + r.path, 'success', 4000);
        } catch (err) {
          PCL.reportActionError('导出', err);
        } finally {
          state.pageData.versionExportBusy = '';
          if (btn.isConnected) {
            btn.disabled = false;
            btn.innerHTML = zipOrig;
            const livePack = PCL.$('#vdExportPack', root);
            if (livePack) {
              livePack.disabled = false;
              livePack.innerHTML = packOrig;
            }
          } else if (state.page === 'version') {
            // 导出期间发生过重绘或切到其他页签：按清空后的状态重建当前版本页，避免恢复后仍残留禁用状态
            await PCL.render();
          }
        }
      });

      PCL.$('#vdExportPack', root)?.addEventListener('click', async (e) => {
        if (isDetailFileBusy()) return;
        const btn = e.currentTarget;
        const zipBtn = PCL.$('#vdExport', root);
        const packOrig = btn.innerHTML;
        const zipOrig = zipBtn ? zipBtn.innerHTML : '';
        state.pageData.versionExportBusy = 'pack';
        btn.disabled = true;
        btn.textContent = '导出中…';
        if (zipBtn) zipBtn.disabled = true;
        try {
          const r = await API.versions.exportPack(id, '');
          if (r && r.ok === false) throw new Error(r.error || '导出失败');
          if (r && r.path) PCL.toast('已导出整合包：' + r.path, 'success', 5000);
        } catch (err) {
          PCL.reportActionError('导出整合包', err);
        } finally {
          state.pageData.versionExportBusy = '';
          if (btn.isConnected) {
            btn.disabled = false;
            btn.innerHTML = packOrig;
            const liveZip = PCL.$('#vdExport', root);
            if (liveZip) {
              liveZip.disabled = false;
              liveZip.innerHTML = zipOrig;
            }
          } else if (state.page === 'version' && state.pageData.vTab === 'export') {
            await PCL.render();
          }
        }
      });
    },
  };

})();

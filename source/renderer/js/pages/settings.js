/* ============================ 设置 ============================ */
(function () {
  const P = (window.PCLPages = window.PCLPages || {});
  const API = window.API;

  const TABS = [
    { id: 'game', label: '游戏', icon: 'leaf' },
    { id: 'personal', label: '个性化', icon: 'brush' },
    { id: 'launcher', label: '启动器', icon: 'window' },
    { id: 'network', label: '联机', icon: 'wifi' },
  ];

  const COLORS = ['#1e6fd9', '#2e9e6b', '#e07a2c', '#c94b4b', '#7a5cd6', '#2b3a4d'];

  // 设置项事件回调统一走这里：保存失败时提示清理后的原因并按已保存配置重绘回滚控件，
  // 避免 Promise 拒绝变成未处理异常或界面保留“假保存”的值。
  async function saveSettingsSafely(patch) {
    try {
      return await PCL.saveSettings(patch);
    } catch (e) {
      PCL.reportActionError('保存设置', e);
      if (PCL.state.page === 'settings') {
        try { await PCL.render(); } catch {}
      }
      return null;
    }
  }

  // 选择文件/目录或弹窗类按钮统一防重入：在异步操作（例如系统选择器）返回前禁用并忽略后续点击，
  // 避免双击并发打开多个弹窗/选择器，或晚到的旧结果覆盖用户新选择
  function bindOnceClick(el, handler) {
    if (!el) return;
    let busy = false;
    el.addEventListener('click', async (e) => {
      if (busy) return;
      busy = true;
      const prevDisabled = !!el.disabled;
      el.disabled = true;
      try {
        await handler(e);
      } finally {
        busy = false;
        if (el.isConnected) el.disabled = prevDisabled;
      }
    });
  }

  // 更改游戏目录后主进程会清空旧目录的版本选择；若新目录已有版本，自动选中最新的第一个，
  // 避免主页显示着版本但「版本设置」因 settings.version 为空而无反应、下载页一直显示未选择版本。
  async function applyGameDirChange(state, dir) {
    // 主操作只有保存 gameDir 本身；后续列表刷新失败应提示警告而不是回滚已成功切换的目录
    const saved = await PCL.saveSettings({ gameDir: dir });
    if (saved && typeof saved === 'object') state.settings = saved;
    const warnings = [];
    try {
      const folders = await API.folders.list();
      if (Array.isArray(folders) && folders.length) state.folders = folders;
    } catch (e) {
      warnings.push('刷新文件夹列表失败：' + PCL.errorText(e));
    }
    let versions = null;
    try {
      const list = await API.versions.list();
      if (!Array.isArray(list)) throw new Error('版本列表返回格式异常');
      versions = list;
      state.versions = list;
    } catch (e) {
      warnings.push('刷新版本列表失败：' + PCL.errorText(e));
    }
    if (versions && versions.length) {
      const hasCurrent = versions.some((v) => v.id === state.settings.version);
      if (!hasCurrent) {
        try {
          const next = await PCL.saveSettings({ version: versions[0].id });
          if (next && typeof next === 'object') state.settings = next;
        } catch (e) {
          warnings.push('自动选择版本失败：' + PCL.errorText(e));
        }
      }
    }
    return warnings;
  }

  P.settings = {
    sidebar: true,
    render(state) {
      const pd = state.pageData;
      const tab = pd.setTab || 'game';
      const s = state.settings || {};
      const side = TABS.map(
        (t) =>
          `${t.div ? `<div class="divider">${t.div}</div>` : ''}
           <div class="item ${tab === t.id ? 'active' : ''}" data-tab="${t.id}">${Icons[t.icon]}<span>${t.label}</span></div>`
      ).join('');

      let body = '';
      if (tab === 'game') body = gameHtml(state, s);
      else if (tab === 'personal') body = personalHtml(state, s);
      else if (tab === 'network') body = networkHtml(state, s);
      else body = launcherHtml(state, s);

      return `<div class="sidebar">${side}</div><div class="grow" style="overflow-y:auto">${body}</div>`;
    },

    mount(root, state) {
      PCL.$$('.sidebar .item', root).forEach((it) =>
        it.addEventListener('click', () => {
          state.pageData.setTab = it.dataset.tab;
          // 立即重绘当前页签；若「游戏」页 Java 列表尚未就绪，由 mount 在后台等待扫描完成后只更新 Java 控件
          PCL.render();
        })
      );

      const tab = state.pageData.setTab || 'game';
      state.pageData._settingsRoot = root;
      if (tab === 'game' && !state.pageData.javaList) {
        detectJava(state).then(() => {
          if (state.page === 'settings' && (state.pageData.setTab || 'game') === 'game' && root.isConnected) syncJavaControls(root, state);
        });
      }
      if (tab === 'game') mountGame(root, state);
      else if (tab === 'personal') mountPersonal(root, state);
      else if (tab === 'network') mountNetwork(root, state);
      else mountLauncher(root, state);
    },
  };

  /* ---------------------- 游戏 ---------------------- */
  function javaOptionsHtml(javas, currentJava) {
    const options = (javas || [])
      .map(
        (j) =>
          `<option value="${PCL.esc(j.path)}" ${currentJava === j.path ? 'selected' : ''}>Java ${j.major} · ${PCL.esc(
            (j.path || '').split(/[\\/]/).slice(-3).join('/')
          )}</option>`
      )
      .join('');
    return `${options || '<option value="">未检测到 Java</option>'}${!(javas || []).length && currentJava ? `<option value="${PCL.esc(currentJava)}" selected>手动指定</option>` : ''}`;
  }

  /** 仅更新 Java 下拉框与扫描按钮，不整页重绘：后台扫描完成时保留滚动位置、输入焦点和未提交内容 */
  function syncJavaControls(root, state) {
    if (!root || !root.isConnected || state.page !== 'settings') return;
    const select = PCL.$('#setJavaSelect', root);
    if (select) select.innerHTML = javaOptionsHtml(state.pageData.javaList || [], state.settings?.javaPath || '');
    const btn = PCL.$('#btnDetectJava', root);
    if (btn) {
      btn.disabled = !!state.pageData.javaDetecting;
      btn.innerHTML = state.pageData.javaDetecting ? '扫描中…' : `${Icons.refresh}自动寻找 Java`;
    }
  }

  function gameHtml(state, s) {
    const javas = state.pageData.javaList || [];
    const currentJava = s.javaPath || '';
    const javaOptions = javaOptionsHtml(javas, currentJava);
    const winCustom = s.windowMode === 'custom';
    const autoMem = PCL.normalizeMemoryLimit(Number(s.defaultMemory) || 8192, 8192);
    const savedMem = PCL.normalizeMemoryLimit(s.maxMemory, 0);
    const memAuto = savedMem === 0;
    const memVal = memAuto ? autoMem : savedMem;
    const totalMem = Number(s.totalMem) || 0;
    const memMax = PCL.memSliderMax(totalMem, memVal);
    const memText = memAuto ? `自动（${autoMem} MB）` : `${memVal} MB`;

    const skin = [
      ['random', '随机'],
      ['steve', 'Steve'],
      ['alex', 'Alex'],
      ['msa', '正版皮肤'],
      ['custom', '自定义'],
    ]
      .map(
        ([k, label]) =>
          `<label class="skin-radio ${s.skinModel === k ? 'on' : ''}" data-skin="${k}">
             <span class="radio-dot"></span>${label}
           </label>`
      )
      .join('');

    return `
      <div class="card settings-card">
        <div class="card-title">皮肤</div>
        <div class="skin-radios">${skin}</div>
        <div class="pers-btns mt-8">
          <button class="btn small" id="setSkinPick">选择皮肤 PNG</button>
          <button class="btn small" id="setSkinClear">恢复默认</button>
          <span class="tiny muted ellipsis" id="skinFileLabel">${s.skinFile ? PCL.esc(s.skinFile) : '未选择自定义皮肤'}</span>
        </div>
        <div class="tiny muted mt-6">支持 64×64 或 128×128 的 Minecraft 皮肤 PNG；自定义皮肤会用于启动页头像。</div>
      </div>

      <div class="card settings-card mt-12">
        <div class="card-title">启动选项</div>
        <div class="set-row">
          <label>游戏窗口标题</label>
          <input class="input" id="setGameTitle" value="${PCL.esc(s.gameTitle || '')}" placeholder="默认" />
        </div>
        <div class="set-row">
          <label>自定义信息</label>
          <input class="input" id="setCustomInfo" value="${PCL.esc(s.customInfo || 'StartPro')}" />
        </div>
        <div class="set-row">
          <label>版本隔离</label>
          <select class="select" id="setIsolation">
            <option value="1" ${s.versionIsolation ? 'selected' : ''}>隔离所有版本</option>
            <option value="0" ${!s.versionIsolation ? 'selected' : ''}>关闭</option>
          </select>
        </div>
        <div class="set-row">
          <label>启动器可见性</label>
          <select class="select" id="setVisibility">
            <option value="keep" ${s.launcherVisibility !== 'minimize' && s.launcherVisibility !== 'close' ? 'selected' : ''}>游戏启动后仍保持不变</option>
            <option value="minimize" ${s.launcherVisibility === 'minimize' ? 'selected' : ''}>游戏启动后最小化</option>
            <option value="close" ${s.launcherVisibility === 'close' ? 'selected' : ''}>游戏启动后关闭启动器</option>
          </select>
        </div>
        <div class="set-row">
          <label>进程优先级</label>
          <select class="select" id="setPriority">
            <option value="low" ${s.processPriority === 'low' ? 'selected' : ''}>低</option>
            <option value="normal" ${s.processPriority !== 'high' && s.processPriority !== 'low' ? 'selected' : ''}>中（平衡）</option>
            <option value="high" ${s.processPriority === 'high' ? 'selected' : ''}>高</option>
          </select>
        </div>
        <div class="set-row">
          <label>全屏启动</label>
          <select class="select" id="setFullscreen">
            <option value="0" ${!s.fullscreen ? 'selected' : ''}>窗口模式</option>
            <option value="1" ${s.fullscreen ? 'selected' : ''}>全屏</option>
          </select>
        </div>
        <div class="set-row">
          <label>内存优化（G1GC）</label>
          <select class="select" id="setOptimizeMem">
            <option value="1" ${s.optimizeMem !== false ? 'selected' : ''}>开启（推荐）</option>
            <option value="0" ${s.optimizeMem === false ? 'selected' : ''}>关闭</option>
          </select>
        </div>
        <div class="set-row">
          <label>全局 JVM 参数</label>
          <input class="input" id="setGlobalJvmArgs" value="${PCL.esc(s.jvmArgs || '')}" placeholder="-XX:+UseG1GC -Dfile.encoding=UTF-8" />
        </div>
        <div class="set-row">
          <label>全局游戏参数</label>
          <input class="input" id="setGlobalGameArgs" value="${PCL.esc(s.gameArgs || '')}" placeholder="例如 --demo 或 --width 1280 --height 720" />
        </div>
        <div class="tiny muted mt-6">版本设置里填写了对应参数时，该版本会优先使用自己的参数；留空则跟随这里的全局设置。</div>
        <div class="set-row">
          <label>游戏窗口</label>
          <div class="set-window">
            <select class="select" id="setWindowMode">
              <option value="default" ${s.windowMode !== 'custom' ? 'selected' : ''}>默认大小</option>
              <option value="custom" ${s.windowMode === 'custom' ? 'selected' : ''}>自定义</option>
            </select>
            <input class="input" id="setW" type="number" min="1" max="16384" step="1" value="${PCL.normalizeGameDimension(s.gameWidth, 854)}" style="width:78px" ${winCustom ? '' : 'disabled title="选择“自定义”后可编辑"'} />
            <span class="hint">×</span>
            <input class="input" id="setH" type="number" min="1" max="16384" step="1" value="${PCL.normalizeGameDimension(s.gameHeight, 480)}" style="width:78px" ${winCustom ? '' : 'disabled title="选择“自定义”后可编辑"'} />
          </div>
        </div>
        <div class="tiny muted mt-6">默认大小为 854 × 480；选择“自定义”后可填写窗口宽高。版本设置里可以单独覆盖。</div>
        <div class="set-row">
          <label>游戏 Java</label>
          <div class="set-java">
            <select class="select" id="setJavaSelect">
              ${javaOptions}
            </select>
            <button class="btn small" id="btnDetectJava" ${state.pageData.javaDetecting ? 'disabled' : ''}>${state.pageData.javaDetecting ? '扫描中…' : `${Icons.refresh}自动寻找 Java`}</button>
            <button class="btn small" id="btnJavaManage">${Icons.download}自动安装</button>
          </div>
        </div>
        <div class="tiny muted mt-6">启动时会自动扫描 PATH、JAVA_HOME、注册表、常见 JDK 目录和各启动器自带的 Java；也可以点“自动寻找 Java”重新扫描。</div>
      </div>

      <div class="card settings-card mt-12">
        <div class="card-title">内存</div>
        <div class="mem-head">
          <span class="mem-title">分配给游戏的内存
            <label class="mem-auto"><input type="checkbox" id="setMemAuto" ${memAuto ? 'checked' : ''} />自动分配</label>
          </span>
          <span id="memLabel" class="mem-value">${memText}</span>
        </div>
        <input class="mem-range" id="setMemRange" type="range" min="512" max="${memMax}" step="256" value="${memVal}" ${memAuto ? 'disabled' : ''} />
        <div class="mem-scale"><span>512 MB</span><span>物理内存 ${totalMem ? (totalMem / 1024).toFixed(1) + ' GB' : '未知'}</span><span>${memMax} MB</span></div>
        <div class="tiny muted mt-6" id="memHint">${memAuto ? '当前自动按物理内存的 1/4 分配并封顶 8 GB；取消勾选“自动分配”后可手动调整。' : `当前手动分配 ${memVal} MB；重新勾选“自动分配”可恢复自动模式。`}</div>
      </div>`;
  }

  function mountGame(root, state) {
    const applyPickedSkin = async (r) => {
      // 主进程 pickSkin 会同时把 skinModel 设为 custom；这里同步本地状态并重新加载皮肤预览，
      // 避免选完皮肤后界面仍高亮旧模型、主页头像也不更新，直到重启才生效。
      if (r && r.path) PCL.state.settings.skinFile = r.path;
      PCL.state.settings.skinModel = 'custom';
      await PCL.applyPersonal();
      PCL.toast('已选择自定义皮肤', 'success');
      PCL.render();
    };
    PCL.$$('[data-skin]', root).forEach((el) =>
      bindOnceClick(el, async () => {
        if (el.dataset.skin === 'custom' && !state.settings.skinFile) {
          let r;
          try {
            r = await API.personal.pickSkin();
          } catch (e) {
            PCL.reportActionError('选择皮肤', e);
            return;
          }
          if (!r || !r.ok) {
            if (!r || !r.cancelled) PCL.toast((r && r.error) || '选择皮肤失败', 'error');
            return;
          }
          await applyPickedSkin(r);
          return;
        }
        const saved = await saveSettingsSafely({ skinModel: el.dataset.skin });
        if (!saved) return;
        PCL.render();
      })
    );
    bindOnceClick(PCL.$('#setSkinPick', root), async () => {
      let r;
      try {
        r = await API.personal.pickSkin();
      } catch (e) {
        PCL.reportActionError('选择皮肤', e);
        return;
      }
      if (!r || !r.ok) {
        if (!r || !r.cancelled) PCL.toast((r && r.error) || '选择皮肤失败', 'error');
        return;
      }
      await applyPickedSkin(r);
    });
    bindOnceClick(PCL.$('#setSkinClear', root), async () => {
      const saved = await saveSettingsSafely({ skinFile: '', skinModel: 'steve' });
      if (!saved) return;
      PCL.toast('已恢复默认皮肤', 'success');
      PCL.render();
    });

    PCL.$('#setGameTitle', root)?.addEventListener('change', (e) => { void saveSettingsSafely({ gameTitle: e.target.value.trim() }); });
    PCL.$('#setCustomInfo', root)?.addEventListener('change', (e) => { void saveSettingsSafely({ customInfo: e.target.value.trim() }); });
    PCL.$('#setIsolation', root)?.addEventListener('change', async (e) => {
      const enabled = e.target.value === '1';
      const saved = await saveSettingsSafely({ versionIsolation: enabled });
      if (!saved) return;
      PCL.$$('[data-switch="versionIsolation"]', root).forEach((x) => x.classList.toggle('on', enabled));
    });
    PCL.$('#setVisibility', root)?.addEventListener('change', (e) => { void saveSettingsSafely({ launcherVisibility: e.target.value }); });
    PCL.$('#setPriority', root)?.addEventListener('change', (e) => { void saveSettingsSafely({ processPriority: e.target.value }); });
    PCL.$('#setFullscreen', root)?.addEventListener('change', (e) => { void saveSettingsSafely({ fullscreen: e.target.value === '1' }); });
    PCL.$('#setOptimizeMem', root)?.addEventListener('change', async (e) => {
      const on = e.target.value === '1';
      if (await saveSettingsSafely({ optimizeMem: on })) {
        PCL.toast(on ? '已开启全局 G1GC 内存优化' : '已关闭全局内存优化', 'success', 1800);
      }
    });
    PCL.$('#setGlobalJvmArgs', root)?.addEventListener('change', (e) => { void saveSettingsSafely({ jvmArgs: e.target.value.trim() }); });
    PCL.$('#setGlobalGameArgs', root)?.addEventListener('change', (e) => { void saveSettingsSafely({ gameArgs: e.target.value.trim() }); });
    PCL.$('#setWindowMode', root)?.addEventListener('change', async (e) => {
      const saved = await saveSettingsSafely({ windowMode: e.target.value });
      if (!saved) return;
      PCL.render();
    });
    const saveGameDimension = async (input, key, label, fallback) => {
      if (!input) return;
      const raw = input.value;
      const value = PCL.normalizeGameDimension(raw, fallback);
      input.value = String(value);
      try {
        await PCL.saveSettings({ [key]: value });
        if (String(raw).trim() !== String(value)) {
          PCL.toast(`${label}需为 1–16384，已调整为 ${value}`, 'info', 2600);
        }
      } catch (e) {
        input.value = String(PCL.normalizeGameDimension(PCL.state.settings[key], fallback));
        PCL.reportActionError('保存游戏窗口大小', e);
      }
    };
    PCL.$('#setW', root)?.addEventListener('change', (e) => saveGameDimension(e.target, 'gameWidth', '窗口宽度', 854));
    PCL.$('#setH', root)?.addEventListener('change', (e) => saveGameDimension(e.target, 'gameHeight', '窗口高度', 480));

    const range = PCL.$('#setMemRange', root);
    const memAutoBox = PCL.$('#setMemAuto', root);
    if (memAutoBox)
      memAutoBox.addEventListener('change', async () => {
        if (memAutoBox.checked) {
          const saved = await saveSettingsSafely({ maxMemory: 0 });
          if (!saved) return;
          PCL.toast('已恢复自动分配内存', 'success', 1600);
        } else {
          const cur = Math.max(512, Number(range && range.value) || Number(state.settings.defaultMemory) || 8192);
          const saved = await saveSettingsSafely({ maxMemory: cur });
          if (!saved) return;
          PCL.toast(`已切换为手动分配 ${cur} MB`, 'success', 1600);
        }
        PCL.render();
      });
    if (range) {
      const label = PCL.$('#memLabel', root);
      const hint = PCL.$('#memHint', root);
      range.addEventListener('input', () => {
        const mb = Number(range.value) || 0;
        if (label) label.textContent = `${mb} MB`;
        if (hint && !memAutoBox?.checked) hint.textContent = `当前手动分配 ${mb} MB；重新勾选“自动分配”可恢复自动模式。`;
      });
      range.addEventListener('change', () => { void saveSettingsSafely({ maxMemory: Number(range.value) || 0 }); });
    }

    PCL.$('#setJavaSelect', root)?.addEventListener('change', async (e) => {
      const saved = await saveSettingsSafely({ javaPath: e.target.value });
      if (!saved) return;
      PCL.toast('已切换 Java', 'success', 1600);
      syncJavaControls(root, state);
    });
    PCL.$('#btnDetectJava', root)?.addEventListener('click', async (e) => {
      const btn = e.currentTarget;
      if (state.pageData.javaDetecting) return;
      state.pageData.javaDetecting = true;
      btn.disabled = true;
      btn.textContent = '扫描中…';
      try {
        await detectJava(state, true);
      } finally {
        state.pageData.javaDetecting = false;
        syncJavaControls(root, state);
      }
    });
    PCL.$('#btnJavaManage', root)?.addEventListener('click', () => javaManageModal(state, root));
  }

  function javaManageModal(state, root) {
    const list = state.pageData.javaList || [];
    const rows = list.length
      ? list
          .map(
            (j) => `<div class="java-item" data-pick-java="${PCL.esc(j.path)}" style="cursor:pointer">
              <span class="tag">Java ${j.major}</span>
              ${j.managed ? '<span class="tag" style="background:#eaf6ee;border-color:#bfe3cb;color:#2c7a4b">启动器安装</span>' : ''}
              ${j.source && j.source !== 'PATH' ? `<span class="tag" style="background:#f5f7fa;border-color:#e2e6eb;color:#6b7785">${PCL.esc(j.source)}</span>` : ''}
              <span class="grow ellipsis" style="font-size:11.5px">${PCL.esc(j.path)}</span>
              <span class="tiny muted">${PCL.esc(j.output || '')}</span>
            </div>`
          )
          .join('')
      : '<div class="tiny muted">未检测到本机 Java</div>';

    PCL.modal({
      key: 'java-manage',
      title: 'Java 管理',
      width: 600,
      body: `
        <div class="card-title" style="font-size:12px;margin-bottom:8px">已检测到的 Java</div>
        <div class="java-list">${rows}</div>
        <div class="card-title mt-12" style="font-size:12px">自动安装（Adoptium Temurin JDK）</div>
        <div class="flex gap-8 mt-8" style="flex-wrap:wrap">
          <button class="btn" data-install-java="8">Java 8</button>
          <button class="btn" data-install-java="17">Java 17</button>
          <button class="btn primary" data-install-java="21">Java 21（推荐）</button>
          <button class="btn" data-install-java="25">Java 25</button>
        </div>
        <div class="tiny muted mt-8">下载后自动解压到启动器目录并设为默认，约 100–200 MB；Adoptium 官方源不可用时自动切换南京大学镜像。</div>`,
      footer: '<button class="btn primary" data-close>完成</button>',
      onMount: (wrap, close) => {
        let installing = false;
        const pickRows = () => PCL.$$('[data-pick-java]', wrap);
        PCL.$$('[data-pick-java]', wrap).forEach((el) =>
          el.addEventListener('click', async () => {
            if (installing) return;
            const saved = await saveSettingsSafely({ javaPath: el.dataset.pickJava });
            if (!saved) return;
            close();
            PCL.toast('已切换 Java', 'success', 1600);
            syncJavaControls(root, state);
          })
        );
        PCL.$$('[data-install-java]', wrap).forEach((btn) =>
          btn.addEventListener('click', async () => {
            if (installing) return;
            const major = Number(btn.dataset.installJava);
            const label = btn.textContent;
            installing = true;
            const allBtns = PCL.$$('[data-install-java]', wrap);
            allBtns.forEach((b) => { b.disabled = true; });
            pickRows().forEach((row) => {
              row.setAttribute('aria-disabled', 'true');
              row.style.opacity = '0.55';
            });
            btn.textContent = `下载 Java ${major} 中…`;
            let r;
            try {
              r = await API.java.download(major);
              if (r && r.ok === false) throw new Error(r.error || '下载失败');
            } catch (err) {
              PCL.toast('安装 Java 失败：' + PCL.errorText(err), 'error', 5000);
              installing = false;
              allBtns.forEach((b) => { b.disabled = false; });
              pickRows().forEach((row) => {
                row.removeAttribute('aria-disabled');
                row.style.opacity = '';
              });
              if (btn.isConnected) btn.textContent = label;
              return;
            }
            const warnings = [];
            try {
              const list = await API.java.detect();
              state.pageData.javaList = Array.isArray(list) ? list : [];
            } catch (err) {
              warnings.push('刷新 Java 列表失败：' + PCL.errorText(err));
            }
            try {
              await PCL.saveSettings({ javaPath: r.path });
            } catch (err) {
              warnings.push('设为默认失败：' + PCL.errorText(err));
            }
            installing = false;
            close();
            if (warnings.length) PCL.toast(`Java ${major} 已安装，但${warnings.join('；')}`, 'error', 5200);
            else PCL.toast(`Java ${major} 安装完成，已设为默认`, 'success', 2600);
            syncJavaControls(root, state);
          })
        );
      },
    });
  }

  async function detectJava(state, force) {
    if (state.pageData.javaList && !force) return;
    try {
      const list = force
        ? await API.java.detect()
        : PCL.javaScan
          ? await PCL.javaScan
          : await API.java.detect();
      state.pageData.javaList = Array.isArray(list) ? list : [];
    } catch (e) {
      state.pageData.javaList = [];
    }
    if (force) {
      PCL.javaScan = Promise.resolve(state.pageData.javaList);
      syncJavaControls(state.pageData._settingsRoot, state);
      const n = state.pageData.javaList.length;
      PCL.toast(n ? `自动找到 ${n} 个 Java` : '没有找到已有 Java，可以点“自动安装”', n ? 'success' : 'error', 2400);
    }
  }

  /* ---------------------- 联机 ---------------------- */
  function networkHtml(state, s) {
    const lanEnabled = s.lanEnabled !== false;
    const lanPort = Number(s.lanPort) >= 1 && Number(s.lanPort) <= 65535 ? Number(s.lanPort) : 4445;
    return `
      <div class="card settings-card">
        <div class="card-title">联机</div>
        <div class="set-row">
          <label>局域网发现</label>
          <div class="control"><div class="switch ${lanEnabled ? 'on' : ''}" data-switch="lanEnabled"></div>
          <span class="hint">${lanEnabled ? `监听 UDP ${lanPort === 4445 ? '4445 / 4446' : lanPort}，自动发现「对局域网开放」的房间` : '已关闭：联机页不会启动监听，也不会接收房间广播'}</span></div>
        </div>
        <div class="set-row">
          <label>监听端口</label>
          <input class="input" id="setLanPort" type="number" min="1" max="65535" value="${lanPort}" style="max-width:120px" ${lanEnabled ? '' : 'disabled title="请先开启局域网发现"'} />
        </div>
        <div class="tiny muted mt-8">默认端口 4445 会同时兼容游戏广播的 4445 / 4446；改成其他端口后只监听自定义端口。修改开关或端口会停止当前监听，需要回到「联机」页重新点“开始扫描”。进入游戏后仍需在「多人游戏」中粘贴连接。</div>
      </div>`;
  }

  function mountNetwork(root, state) {
    bindSwitch(root, 'lanEnabled', state);
    PCL.$('#setLanPort', root)?.addEventListener('change', async (e) => {
      const raw = Math.round(Number(e.target.value));
      const port = Number.isInteger(raw) && raw >= 1 && raw <= 65535 ? raw : 4445;
      const wasScanning = !!state.pageData.lanScanning;
      e.target.value = port;
      if (wasScanning) {
        await API.lan.stop().catch(() => {});
        state.pageData.lanScanning = false;
        state.lanServers = [];
      }
      state.pageData.lanError = '';
      state.pageData.lanWarning = '';
      const saved = await saveSettingsSafely({ lanPort: port });
      if (!saved) return;
      PCL.toast(wasScanning ? '监听端口已更新，请重新开始扫描' : '监听端口已保存', 'success', 2000);
      PCL.render();
    });
  }

  /* ---------------------- 个性化 ---------------------- */
  const THEMES = [
    ['龙猫蓝', '#1e6fd9'],
    ['甜柠青', '#2e9e6b'],
    ['小草绿', '#58a55c'],
    ['菠萝黄', '#d6a12b'],
    ['橡木棕', '#9a6b47'],
  ];

  function themeOption(name, color, checked, disabled, extra = '') {
    return `<span class="skin-radio ${checked ? 'on' : ''} ${disabled ? 'disabled' : ''}" ${disabled ? '' : `data-theme="${color}" data-theme-name="${name}"`} ${extra}>
      <span class="radio-dot"></span>${name}</span>`;
  }

  function personalHtml(state, s) {
    const cur = (PCL.normalizeThemeColor ? PCL.normalizeThemeColor(s.themeColor) : (s.themeColor || '#1e6fd9'));
    const opacity = PCL.normalizeWindowOpacity(s.windowOpacity, 100);
    const themeRow = THEMES.map(([n, c]) => themeOption(n, c, cur === c, false)).join('');
    const hiddenTop = Array.from({ length: 5 }, () => themeOption('???', '#ccc', false, true)).join('');
    const hiddenBottom = [
      themeOption('???', '#ccc', false, true),
      themeOption('???', '#ccc', false, true),
      themeOption('跳票红', '#c94b4b', cur === '#c94b4b', false),
      themeOption('???', '#ccc', false, true),
      themeOption('自定义', '#ccc', false, true),
    ].join('');
    return `
      <div class="card settings-card pers-card">
        <div class="card-title">启动器</div>
        <div class="pers-row">
          <label>不透明度</label>
          <div class="pers-opacity">
            <input type="range" id="persOpacity" min="50" max="100" step="1" value="${opacity}" aria-label="启动器不透明度" />
            <span class="tiny muted pers-opacity-val" id="persOpacityVal">${opacity}%</span>
          </div>
        </div>
        <div class="pers-row">
          <label>主题</label>
          <div class="pers-themes">${themeRow}</div>
        </div>
        <div class="pers-row">
          <label>隐藏主题</label>
          <div class="pers-themes pers-themes-multi">
            <div class="pers-theme-line">${hiddenTop}</div>
            <div class="pers-theme-line">${hiddenBottom}</div>
          </div>
        </div>
        <label class="check pers-check"><input type="checkbox" data-pers="showPclIcon" ${s.showPclIcon !== false ? 'checked' : ''} /> 打开启动器时显示 SPL 图标</label>
      </div>

      <div class="card settings-card mt-12">
        <div class="card-title pers-blue-title">背景图片</div>
        <label class="check pers-check"><input type="checkbox" data-pers="colorBackground" ${s.colorBackground ? 'checked' : ''} /> 使用彩色背景</label>
        <div class="pers-btns">
          <button class="btn" id="persBgPick">选择背景图片</button>
          <button class="btn" id="persBgFolder">打开背景图片文件夹</button>
          <button class="btn" id="persBgRefresh">刷新背景</button>
          <button class="btn" id="persBgClear">清除背景</button>
        </div>
        <div class="tiny muted mt-6 ellipsis">${s.backgroundImage ? PCL.esc(s.backgroundImage) : '当前未设置自定义背景'}</div>
      </div>

      <div class="card settings-card mt-12">
        <div class="card-title">背景音乐</div>
        <label class="check pers-check"><input type="checkbox" data-pers="playMusic" ${s.playMusic ? 'checked' : ''} /> 播放背景音乐</label>
        <div class="pers-btns">
          <button class="btn" id="persMusicPick">选择音乐</button>
          <button class="btn" id="persMusicClear">清除音乐</button>
        </div>
        <div class="tiny muted mt-6 ellipsis">${s.backgroundMusic ? PCL.esc(s.backgroundMusic) : '支持 mp3 / ogg / wav / m4a'}</div>
      </div>

      <div class="card settings-card mt-12">
        <div class="card-title">启动器图标</div>
        <div class="tiny muted" style="line-height:1.8">设置任务栏与窗口使用的启动器图标，支持 PNG / JPG / ICO 图片；更换后立即生效，下次启动继续使用。</div>
        <div class="pers-btns">
          <button class="btn" id="persIconPick">选择图标</button>
          <button class="btn" id="persIconClear" ${s.launcherIcon ? '' : 'disabled'}>恢复默认图标</button>
        </div>
        <div class="tiny muted mt-6 ellipsis" id="persIconFileLabel">${s.launcherIcon ? PCL.esc(s.launcherIcon) : '当前使用默认 SPL 图标'}</div>
      </div>

      <div class="card settings-card mt-12">
        <div class="card-title">标题栏</div>
        <div class="pers-titlebar">
          ${[
            ['none', '无'],
            ['default', '默认'],
            ['text', '文本'],
            ['image', '图片'],
          ]
            .map(([k, n]) => `<span class="skin-radio ${(s.titleBar || 'default') === k ? 'on' : ''}" data-titlebar="${k}"><span class="radio-dot"></span>${n}</span>`)
            .join('')}
        </div>
      </div>`;
  }

  function mountPersonal(root, state) {
    const persistence = (patch) => saveSettingsSafely(patch);
    PCL.$$('[data-theme]', root).forEach((el) =>
      el.addEventListener('click', async () => {
        const saved = await persistence({ themeColor: el.dataset.theme, themeName: el.dataset.themeName });
        if (!saved) return;
        document.documentElement.style.setProperty('--accent', el.dataset.theme);
        PCL.render();
      })
    );
    const op = PCL.$('#persOpacity', root);
    if (op) {
      const opacityLabel = PCL.$('#persOpacityVal', root);
      const syncOpacityLabel = (value) => {
        if (opacityLabel) opacityLabel.textContent = `${value}%`;
      };
      op.addEventListener('input', () => {
        syncOpacityLabel(PCL.normalizeWindowOpacity(op.value, 100));
      });
      op.addEventListener('change', async () => {
        const next = PCL.normalizeWindowOpacity(op.value, 100);
        if (String(next) !== op.value) {
          op.value = String(next);
          PCL.toast(`不透明度需为 50–100%，已调整为 ${next}%`, 'info', 2600);
        }
        syncOpacityLabel(next);
        await persistence({ windowOpacity: next });
      });
    }
    PCL.$$('[data-pers]', root).forEach((el) =>
      el.addEventListener('change', () => { void persistence({ [el.dataset.pers]: el.checked }); })
    );
    PCL.$$('[data-titlebar]', root).forEach((el) =>
      el.addEventListener('click', async () => {
        const saved = await persistence({ titleBar: el.dataset.titlebar });
        if (!saved) return;
        PCL.render();
      })
    );
    bindOnceClick(PCL.$('#persBgPick', root), async () => {
      let r;
      try {
        r = await API.personal.pickBackground();
      } catch (e) {
        PCL.reportActionError('选择背景', e);
        return;
      }
      if (!r || !r.ok) {
        if (!r || !r.cancelled) PCL.toast((r && r.error) || '选择背景失败', 'error');
        return;
      }
      PCL.state.settings.backgroundImage = r.path;
      PCL.state.settings.backgroundCleared = false;
      try {
        await PCL.applyPersonal();
      } catch (e) {
        PCL.toast('背景已更新，但刷新背景预览失败：' + PCL.errorText(e), 'error', 4500);
        PCL.render();
        return;
      }
      PCL.toast('背景已更新', 'success');
      PCL.render();
    });
    bindOnceClick(PCL.$('#persBgFolder', root), async () => {
      try {
        await API.personal.openDir('background');
      } catch (e) {
        PCL.reportActionError('打开背景文件夹', e);
      }
    });
    bindOnceClick(PCL.$('#persBgRefresh', root), async () => {
      try {
        await PCL.applyPersonal();
      } catch (e) {
        PCL.reportActionError('刷新背景', e);
        return;
      }
      PCL.toast('已刷新背景', 'success', 1600);
    });
    bindOnceClick(PCL.$('#persBgClear', root), async () => {
      let r;
      try {
        r = await API.personal.clearBackground();
      } catch (e) {
        PCL.reportActionError('清除背景', e);
        return;
      }
      if (r && r.ok === false) {
        PCL.toast('清除背景失败：' + (r.error || '未知错误'), 'error', 4500);
        return;
      }
      PCL.state.settings.backgroundImage = '';
      PCL.state.settings.backgroundCleared = true;
      try {
        await PCL.applyPersonal();
      } catch (e) {
        PCL.toast('背景已清除，但刷新背景显示失败：' + PCL.errorText(e), 'error', 4500);
        PCL.render();
        return;
      }
      PCL.toast('已清除背景', 'success');
      PCL.render();
    });
    bindOnceClick(PCL.$('#persIconPick', root), async () => {
      let r;
      try {
        r = await API.personal.pickIcon();
      } catch (e) {
        PCL.reportActionError('设置启动器图标', e);
        return;
      }
      if (!r || !r.ok) {
        if (!r || !r.cancelled) PCL.toast((r && r.error) || '设置启动器图标失败', 'error');
        return;
      }
      PCL.state.settings.launcherIcon = r.path;
      PCL.toast('启动器图标已更新', 'success');
      PCL.render();
    });
    bindOnceClick(PCL.$('#persIconClear', root), async () => {
      let r;
      try {
        r = await API.personal.clearIcon();
      } catch (e) {
        PCL.reportActionError('恢复默认图标', e);
        return;
      }
      if (!r || !r.ok) {
        PCL.toast((r && r.error) || '恢复默认图标失败', 'error');
        return;
      }
      PCL.state.settings.launcherIcon = '';
      PCL.toast('已恢复默认图标', 'success');
      PCL.render();
    });
    bindOnceClick(PCL.$('#persMusicPick', root), async () => {
      let r;
      try {
        r = await API.personal.pickMusic();
      } catch (e) {
        PCL.reportActionError('选择背景音乐', e);
        return;
      }
      if (!r || !r.ok) {
        if (!r || !r.cancelled) PCL.toast((r && r.error) || '选择音乐失败', 'error');
        return;
      }
      PCL.state.settings.backgroundMusic = r.path;
      const saved = await saveSettingsSafely({ playMusic: true });
      if (!saved) return;
      PCL.toast('背景音乐已更新', 'success');
      PCL.render();
    });
    bindOnceClick(PCL.$('#persMusicClear', root), async () => {
      try {
        const r = await API.personal.clearMusic();
        if (r && r.ok === false) throw new Error(r.error || '清除失败');
      } catch (e) {
        PCL.toast('清除背景音乐失败：' + PCL.errorText(e), 'error', 4200);
        return;
      }
      PCL.state.settings.backgroundMusic = '';
      const saved = await saveSettingsSafely({ playMusic: false });
      if (!saved) return;
      PCL.toast('已清除背景音乐', 'success');
      PCL.render();
    });
  }

  /* ---------------------- 启动器 ---------------------- */
  function launcherHtml(state, s) {
    const pd = state.pageData || {};
    const mirrorTesting = !!pd.mirrorTesting;
    const mirrorResult = pd.mirrorTestResult || '实测官方源与 BMCLAPI 延迟，自动选更快的那个';
    const aiBusy = String(pd.aiActionBusy || '');
    const aiModels = Array.isArray(pd.aiModels) ? pd.aiModels : [];
    const backupBusy = String(pd.configBackupBusy || '');
    return `
      <div class="card settings-card">
        <div class="card-title">游戏目录</div>
        <div class="set-row">
          <label>游戏文件夹</label>
          <input class="input" id="setGameDir" value="${PCL.esc(s.gameDir || '')}" />
          <button class="btn small" id="btnPickDir">${Icons.folder}选择</button>
        </div>
      </div>

      <div class="card settings-card mt-12">
        <div class="card-title">下载</div>
        <div class="field">
          <label>下载源</label>
          <div class="control">
            <div class="radio-row">
              <label class="check"><input type="radio" name="mirror" value="official" ${s.mirror !== 'bmclapi' ? 'checked' : ''} /> 官方源（Mojang）</label>
              <label class="check"><input type="radio" name="mirror" value="bmclapi" ${s.mirror === 'bmclapi' ? 'checked' : ''} /> BMCLAPI 镜像</label>
            </div>
          </div>
        </div>
        <div class="mirror-test-row">
          <button class="btn small" id="btnMirrorTest" ${mirrorTesting ? 'disabled' : ''}>${mirrorTesting ? `${Icons.refresh}<span>测速中…</span>` : `${Icons.wifi}测速并自动选最快`}</button>
          <span class="tiny muted" id="mirrorTestResult">${PCL.esc(mirrorResult)}</span>
        </div>
        <div class="tiny muted" style="line-height:1.8">
          镜像只替换资源地址，文件仍按 SHA-1 校验；切换到镜像后依赖库与资源文件都会走 bangbang93 的节点。
        </div>
      </div>

      <div class="card settings-card mt-12">
        <div class="card-title">CurseForge</div>
        <div class="field">
          <label>官方 Key（可选）</label>
          <div class="control">
            <input class="input" id="setCfKey" value="${PCL.esc(s.curseForgeApiKey || '')}" placeholder="留空即可，默认免 Key 直连" />
            <button class="btn small" id="btnCfKey">申请 Key</button>
          </div>
        </div>
        <div class="tiny muted" style="line-height:1.8">
          不用填。和 PCL2 一样默认走免 Key 镜像，直接就能在「下载 → Mod / 整合包」搜索和下载 CurseForge 内容，并自动安装必需前置；只有想改用 CurseForge 官方 API 直连时才需要填自己的 Key（仅保存在本机）。
        </div>
      </div>

      <div class="card settings-card mt-12">
        <div class="card-title">内置 AI</div>
        <div class="field">
          <label>启用在线 AI</label>
          <div class="control"><div class="switch ${s.aiEnabled !== false ? 'on' : ''}" data-switch="aiEnabled"></div><span class="hint">配置接口和模型后，小助手优先调用在线模型</span></div>
        </div>
        <div class="field">
          <label>接口预设</label>
          <div class="control">
            <select class="select" id="setAiProvider" style="max-width:220px">
              <option value="custom" ${!s.aiProvider || s.aiProvider === 'custom' ? 'selected' : ''}>自定义 / 兼容接口</option>
              <option value="deepseek" ${s.aiProvider === 'deepseek' ? 'selected' : ''}>DeepSeek</option>
              <option value="openai" ${s.aiProvider === 'openai' ? 'selected' : ''}>OpenAI</option>
              <option value="ollama" ${s.aiProvider === 'ollama' ? 'selected' : ''}>Ollama 本地</option>
            </select>
          </div>
        </div>
        <div class="field">
          <label>Base URL</label>
          <div class="control"><input class="input" id="setAiBase" value="${PCL.esc(s.aiBaseUrl || '')}" placeholder="https://api.deepseek.com/v1" /></div>
        </div>
        <div class="field">
          <label>API Key</label>
          <div class="control"><input class="input" type="password" id="setAiKey" value="${PCL.esc(s.aiApiKey || '')}" placeholder="sk-…（Ollama 本地可留空）" /></div>
        </div>
        <div class="field">
          <label>模型</label>
          <div class="control">
            <input class="input" id="setAiModel" value="${PCL.esc(s.aiModel || '')}" placeholder="deepseek-chat / gpt-4o-mini / qwen2.5:7b" list="aiModelList" />
            <datalist id="aiModelList">${aiModels.map((m) => `<option value="${PCL.esc(m)}"></option>`).join('')}</datalist>
            <button class="btn small" id="btnAiModels" ${aiBusy ? 'disabled' : ''}>${aiBusy === 'models' ? '读取中…' : '刷新模型'}</button>
            <button class="btn small" id="btnAiTest" ${aiBusy ? 'disabled' : ''}>${aiBusy === 'test' ? '测试中…' : '测试连接'}</button>
          </div>
        </div>
        <div class="tiny muted" style="line-height:1.8">
          API Key 只保存在本机配置里，不会上传到 StartPro 服务器；问题、启动器状态和最近日志会发送到你填写的 AI 接口。使用 Ollama 时保持默认地址即可，完全本地运行。
        </div>
      </div>

      <div class="card settings-card mt-12">
        <div class="card-title">启动器</div>
        <div class="field">
          <label>版本隔离</label>
          <div class="control"><div class="switch ${s.versionIsolation ? 'on' : ''}" data-switch="versionIsolation"></div><span class="hint">与「游戏」页共用同一开关</span></div>
        </div>
        <div class="field">
          <label>日志级别</label>
          <div class="control log-control">
            <select class="select" id="setLogLevel" style="max-width:160px">
              <option value="info" ${s.logLevel !== 'debug' ? 'selected' : ''}>一般（info）</option>
              <option value="debug" ${s.logLevel === 'debug' ? 'selected' : ''}>详细（debug）</option>
            </select>
            <button class="btn small" id="btnOpenLogs">打开日志目录</button>
            <span class="hint" id="logLevelHint">${s.logLevel === 'debug' ? '详细模式：额外记录窗口尺寸、启动参数摘要等调试信息' : '一般模式：记录启动、游戏进程与错误'}</span>
            <span class="tiny muted ellipsis" id="logDir" title="${PCL.esc(s.logFile || s.logDir || '浏览器预览不写入本地日志')}">${PCL.esc(s.logFile || s.logDir || '浏览器预览不写入本地日志')}</span>
          </div>
        </div>
        <div class="field">
          <label>更新清单</label>
          <div class="control"><input class="input" id="setUpdateUrl" value="${PCL.esc(s.updateManifestUrl || '')}" placeholder="https://…/update.json" /></div>
        </div>
        <div class="field">
          <label>自动检查更新</label>
          <div class="control"><div class="switch ${s.autoCheckUpdates !== false ? 'on' : ''}" data-switch="autoCheckUpdates"></div><span class="hint">启动后自动检查，发现新版本可一键更新并重启</span></div>
        </div>
        <div class="field">
          <label>配置文件</label>
          <div class="control"><span class="tiny muted ellipsis">${PCL.esc(s.userData || '（浏览器预览，保存在 localStorage）')}</span></div>
        </div>
      </div>

      <div class="card settings-card mt-12">
        <div class="card-title">配置备份</div>
        <div class="tiny muted" style="line-height:1.8">导出界面主题、游戏启动与下载偏好到 JSON；不包含账号令牌、API Key 和本机路径。换电脑或重装启动器后可一键恢复。</div>
        <div class="pers-btns mt-8">
          <button class="btn small" id="btnExportConfig" ${backupBusy ? 'disabled' : ''}>${backupBusy === 'export' ? '导出中…' : '导出配置'}</button>
          <button class="btn small" id="btnImportConfig" ${backupBusy ? 'disabled' : ''}>${backupBusy === 'import' ? '导入中…' : '导入配置'}</button>
          <span class="tiny muted ellipsis" id="configBackupResult">${PCL.esc((state.pageData && state.pageData.configBackupMsg) || '')}</span>
        </div>
      </div>

      <div class="card settings-card mt-12">
        <div class="card-title">账户</div>
        <div class="field">
          <label>微软登录 Client ID</label>
          <div class="control"><input class="input" id="setMsClientId" value="${PCL.esc(s.msClientId || '')}" placeholder="Azure 应用的 Application (client) ID" /></div>
        </div>
        <div class="tiny muted" style="line-height:1.8">
          在 Azure 门户注册「移动和桌面应用」，启用公共客户端流，把 Client ID 填到这里；主页「正版登录」会用设备码完成微软/Xbox/Minecraft 验证。
        </div>
        <div class="field">
          <label>账号数量</label>
          <div class="control"><span class="hint">${state.accounts.length} 个（可在主页管理）</span></div>
        </div>
      </div>`;
  }

  function mountLauncher(root, state) {
    const AI_PRESETS = {
      deepseek: { base: 'https://api.deepseek.com/v1', model: 'deepseek-chat' },
      openai: { base: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
      ollama: { base: 'http://127.0.0.1:11434/v1', model: 'qwen2.5:7b' },
    };
    const aiField = (id) => PCL.$(`#${id}`, root);
    // 配置导出与导入共用配置/文件链路：记在页面数据中互斥，期间切换页签重绘后按钮仍保持禁用
    const restoreConfigBackupButtons = () => {
      const exp = PCL.$('#btnExportConfig', root);
      const imp = PCL.$('#btnImportConfig', root);
      if (!exp || !imp) return false;
      exp.disabled = false;
      imp.disabled = false;
      exp.textContent = '导出配置';
      imp.textContent = '导入配置';
      return true;
    };
    PCL.$('#btnExportConfig', root)?.addEventListener('click', async () => {
      if (state.pageData.configBackupBusy) return;
      const btn = PCL.$('#btnExportConfig', root);
      const other = PCL.$('#btnImportConfig', root);
      state.pageData.configBackupBusy = 'export';
      if (btn) {
        btn.disabled = true;
        btn.textContent = '导出中…';
      }
      if (other) other.disabled = true;
      const out = PCL.$('#configBackupResult', root);
      try {
        const r = await API.settings.exportBackup();
        if (!r || r.ok === false) {
          if (!(r && r.cancelled)) PCL.toast((r && r.error) || '导出失败', 'error');
          return;
        }
        state.pageData.configBackupMsg = `已导出 ${r.keys || ''} 项 → ${r.path}`;
        if (out) out.textContent = state.pageData.configBackupMsg;
        PCL.toast('启动器配置已导出', 'success', 2400);
      } catch (e) {
        PCL.reportActionError('导出配置', e);
      } finally {
        state.pageData.configBackupBusy = '';
        if (!restoreConfigBackupButtons() && state.page === 'settings' && (state.pageData.setTab || 'game') === 'launcher') await PCL.render();
      }
    });
    PCL.$('#btnImportConfig', root)?.addEventListener('click', async () => {
      if (state.pageData.configBackupBusy) return;
      const btn = PCL.$('#btnImportConfig', root);
      const other = PCL.$('#btnExportConfig', root);
      state.pageData.configBackupBusy = 'import';
      if (btn) {
        btn.disabled = true;
        btn.textContent = '导入中…';
      }
      if (other) other.disabled = true;
      const out = PCL.$('#configBackupResult', root);
      try {
        const prevSettings = PCL.state.settings || {};
        const r = await API.settings.importBackup();
        if (!r || r.ok === false) {
          if (!(r && r.cancelled)) PCL.toast((r && r.error) || '导入失败', 'error', 4000);
          return;
        }
        PCL.state.settings = await API.settings.get();
        PCL.syncGameDataCaches(prevSettings, PCL.state.settings);
        if (!!prevSettings.versionIsolation !== !!PCL.state.settings.versionIsolation && API.versions && typeof API.versions.list === 'function') {
          try { PCL.state.versions = await API.versions.list(); } catch {}
        }
        // 主进程在导入关闭局域网发现或修改端口时会立即停止旧监听，界面状态必须同步复位，
        // 否则会继续显示“监听中”并保留旧房间，用户需要点两次才能重新扫描
        if (prevSettings.lanEnabled !== PCL.state.settings.lanEnabled || prevSettings.lanPort !== PCL.state.settings.lanPort) {
          if (typeof PCL.stopLanPrune === 'function') PCL.stopLanPrune();
          PCL.state.pageData.lanScanning = false;
          PCL.state.pageData.lanError = '';
          PCL.state.pageData.lanWarning = '';
          PCL.state.lanServers = [];
        }
        if (PCL.applyPersonal) await PCL.applyPersonal();
        const ignored = r.ignoredVersion ? `；已忽略本机不存在的版本「${r.ignoredVersion}」` : '';
        const invalid = Number(r.invalidFields) > 0 ? `；已跳过 ${r.invalidFields} 项无效设置` : '';
        const suffix = `${ignored}${invalid}`;
        const msg = `已恢复 ${r.applied} 项设置${suffix}`;
        // 结果保存在页面状态中，PCL.render() 与异步个性化刷新重绘后仍能保留提示
        state.pageData.configBackupMsg = msg;
        PCL.toast(`已导入 ${r.applied} 项启动器配置${suffix}`, 'success', (r.ignoredVersion || Number(r.invalidFields) > 0) ? 3400 : 2600);
        state.pageData.configBackupBusy = '';
        await PCL.render();
        const freshOut = PCL.$('#configBackupResult');
        if (freshOut) freshOut.textContent = msg;
      } catch (e) {
        PCL.reportActionError('导入配置', e);
      } finally {
        state.pageData.configBackupBusy = '';
        if (!restoreConfigBackupButtons() && state.page === 'settings' && (state.pageData.setTab || 'game') === 'launcher') await PCL.render();
      }
    });
    const saveAiFields = async (scope = root) => {
      const field = (id) => PCL.$(`#${id}`, scope);
      if (!field('setAiBase')) return PCL.state.settings;
      return saveSettingsSafely({
        aiProvider: field('setAiProvider')?.value || 'custom',
        aiBaseUrl: field('setAiBase')?.value.trim() || '',
        aiApiKey: field('setAiKey')?.value.trim() || '',
        aiModel: field('setAiModel')?.value.trim() || '',
      });
    };
    const restoreAiButtons = () => {
      const m = PCL.$('#btnAiModels', root);
      const t = PCL.$('#btnAiTest', root);
      if (!m || !t) return false;
      m.disabled = false;
      t.disabled = false;
      m.textContent = '刷新模型';
      t.textContent = '测试连接';
      return true;
    };

    PCL.$('#setAiProvider', root)?.addEventListener('change', async (e) => {
      const preset = AI_PRESETS[e.target.value];
      if (preset) {
        aiField('setAiBase').value = preset.base;
        aiField('setAiModel').value = preset.model;
      }
      if (!(await saveAiFields())) return;
      PCL.toast('AI 接口预设已切换', 'success', 1600);
    });
    ['setAiBase', 'setAiKey', 'setAiModel'].forEach((id) =>
      aiField(id)?.addEventListener('change', () => { void saveAiFields(); })
    );
    // 刷新模型与测试连接共用 AI 配置：页面级互斥，期间重绘或切页签回来仍保持禁用，晚到结果写入页面数据不丢失
    PCL.$('#btnAiModels', root)?.addEventListener('click', async () => {
      if (state.pageData.aiActionBusy) return;
      const btn = PCL.$('#btnAiModels', root);
      const testBtn = PCL.$('#btnAiTest', root);
      state.pageData.aiActionBusy = 'models';
      if (btn) {
        btn.disabled = true;
        btn.textContent = '读取中…';
      }
      if (testBtn) testBtn.disabled = true;
      try {
        const scope = root.isConnected ? root : document;
        if (!(await saveAiFields(scope))) return;
        const r = await API.ai.models();
        if (!r || r.ok === false) throw new Error((r && r.error) || '读取模型列表失败');
        const models = Array.isArray(r.models) ? r.models : [];
        state.pageData.aiModels = models;
        const liveScope = root.isConnected ? root : document;
        const list = PCL.$('#aiModelList', liveScope);
        if (list) list.innerHTML = models.map((m) => `<option value="${PCL.esc(m)}"></option>`).join('');
        const modelInput = PCL.$('#setAiModel', liveScope);
        if (models.length && modelInput && !modelInput.value) {
          modelInput.value = models[0];
          await saveAiFields(liveScope);
        }
        PCL.toast(`已读取 ${models.length} 个模型`, 'success', 2200);
      } catch (err) {
        PCL.toast('读取模型列表失败：' + PCL.errorText(err), 'error', 6000);
      } finally {
        state.pageData.aiActionBusy = '';
        if (!restoreAiButtons() && state.page === 'settings' && (state.pageData.setTab || 'game') === 'launcher') await PCL.render();
      }
    });
    PCL.$('#btnAiTest', root)?.addEventListener('click', async () => {
      if (state.pageData.aiActionBusy) return;
      const btn = PCL.$('#btnAiTest', root);
      const modelBtn = PCL.$('#btnAiModels', root);
      state.pageData.aiActionBusy = 'test';
      if (btn) {
        btn.disabled = true;
        btn.textContent = '测试中…';
      }
      if (modelBtn) modelBtn.disabled = true;
      try {
        const scope = root.isConnected ? root : document;
        if (!(await saveAiFields(scope))) return;
        const r = await API.ai.test();
        if (!r || r.ok === false) throw new Error((r && r.error) || 'AI 连接失败');
        PCL.toast(`AI 连接成功：${r.reply || 'OK'}`, 'success', 4000);
      } catch (err) {
        PCL.toast('测试 AI 连接失败：' + PCL.errorText(err), 'error', 7000);
      } finally {
        state.pageData.aiActionBusy = '';
        if (!restoreAiButtons() && state.page === 'settings' && (state.pageData.setTab || 'game') === 'launcher') await PCL.render();
      }
    });

    bindOnceClick(PCL.$('#btnPickDir', root), async (e) => {
      const btn = e.currentTarget;
      try {
        const dir = await API.dir.choose();
        if (!dir) return;
        btn.disabled = true;
        const warnings = await applyGameDirChange(state, dir);
        if (warnings.length) PCL.toast('游戏目录已更新，但' + warnings.join('；'), 'error', 5200);
        else PCL.toast('游戏目录已更新', 'success', 1600);
        PCL.render();
      } catch (err) {
        PCL.toast('切换游戏目录失败：' + PCL.errorText(err), 'error', 4200);
      } finally {
        if (btn) btn.disabled = false;
      }
    });
    PCL.$('#setGameDir', root)?.addEventListener('change', async (e) => {
      const input = e.target;
      const dir = input.value.trim();
      if (!dir) {
        PCL.toast('游戏目录不能为空，已保留原目录', 'error', 3200);
        input.value = state.settings.gameDir || '';
        return;
      }
      try {
        input.disabled = true;
        const warnings = await applyGameDirChange(state, dir);
        if (warnings.length) PCL.toast('游戏目录已更新，但' + warnings.join('；'), 'error', 5200);
        else PCL.toast('游戏目录已更新', 'success', 1600);
        PCL.render();
      } catch (err) {
        input.disabled = false;
        input.value = state.settings.gameDir || '';
        PCL.toast('切换游戏目录失败：' + PCL.errorText(err), 'error', 4200);
      }
    });
    PCL.$$('input[name="mirror"]', root).forEach((r) =>
      r.addEventListener('change', async () => {
        const saved = await saveSettingsSafely({ mirror: r.value });
        if (!saved) return;
        PCL.toast('下载源已切换', 'success', 1600);
      })
    );
    PCL.$('#btnMirrorTest', root)?.addEventListener('click', async (ev) => {
      // 测速状态记在页面数据中：测速期间切到别的页签再回来，按钮仍保持禁用且不会重复发起测速
      if (state.pageData.mirrorTesting) return;
      const btn = ev.currentTarget;
      const out = PCL.$('#mirrorTestResult', root);
      const oldHtml = btn.innerHTML;
      state.pageData.mirrorTesting = true;
      state.pageData.mirrorTestResult = '正在实测官方源与 BMCLAPI 的响应延迟…';
      btn.disabled = true;
      btn.innerHTML = `${Icons.refresh}<span>测速中…</span>`;
      if (out) out.textContent = state.pageData.mirrorTestResult;
      const setMirrorResult = (text) => {
        state.pageData.mirrorTestResult = text;
        if (out) out.textContent = text;
      };
      try {
        const r = await API.mirror.test();
        if (!r || !Array.isArray(r.results)) throw new Error('测速返回格式异常');
        const summary = r.results.map((x) => `${x.name}${x.ok ? ' ' + x.ms + ' ms' : ' 连接失败'}`).join(' · ');
        if (!r.fastest) {
          setMirrorResult('两个源都没有响应：' + summary);
          PCL.toast('测速失败：两个下载源都连不上', 'error', 4000);
          return;
        }
        const saved = await saveSettingsSafely({ mirror: r.fastest });
        if (!saved) {
          setMirrorResult('测速完成，但保存下载源失败，请重试');
          return;
        }
        PCL.$$('input[name="mirror"]', root).forEach((inp) => { inp.checked = inp.value === r.fastest; });
        const fastestName = r.fastest === 'bmclapi' ? 'BMCLAPI 镜像' : '官方源（Mojang）';
        setMirrorResult(`${summary} → 已自动切换到 ${fastestName}`);
        PCL.toast(`已自动切换到最快的下载源：${fastestName}`, 'success', 2800);
      } catch (e) {
        const msg = PCL.errorText(e);
        setMirrorResult('测速失败：' + msg);
        PCL.toast('测速失败：' + msg, 'error', 4200);
      } finally {
        state.pageData.mirrorTesting = false;
        if (btn.isConnected) {
          btn.disabled = false;
          btn.innerHTML = oldHtml;
        } else if (state.page === 'settings' && (state.pageData.setTab || 'game') === 'launcher') {
          // 测速期间发生过重绘：按清空后的状态重建按钮并显示已保存的测速结果
          await PCL.render();
        }
      }
    });
    PCL.$('#setLogLevel', root)?.addEventListener('change', async (e) => {
      const level = e.target.value === 'debug' ? 'debug' : 'info';
      const saved = await saveSettingsSafely({ logLevel: level });
      if (!saved) return;
      const hint = PCL.$('#logLevelHint', root);
      if (hint) hint.textContent = level === 'debug'
        ? '详细模式：额外记录窗口尺寸、启动参数摘要等调试信息'
        : '一般模式：记录启动、游戏进程与错误';
      PCL.toast(level === 'debug' ? '日志级别已切换为详细（debug）' : '日志级别已切换为一般（info）', 'success', 1800);
    });
    PCL.$('#btnOpenLogs', root)?.addEventListener('click', async () => {
      try {
        const r = await API.logs.openDir();
        if (r && r.ok === false) throw new Error(r.error || '打开失败');
        PCL.toast('已打开启动器日志目录', 'success', 1800);
      } catch (e) {
        PCL.toast('打开日志目录失败：' + String(e.message || e).replace(/^Error invoking remote method .*?: /, ''), 'error', 3200);
      }
    });
    PCL.$('#setUpdateUrl', root)?.addEventListener('change', async (e) => {
      if (await saveSettingsSafely({ updateManifestUrl: e.target.value.trim() })) PCL.toast('更新清单地址已保存', 'success', 1600);
    });
    PCL.$('#setCfKey', root)?.addEventListener('change', async (e) => {
      if (await saveSettingsSafely({ curseForgeApiKey: e.target.value.trim() })) PCL.toast('CurseForge 官方 Key 已保存', 'success', 1600);
    });
    PCL.$('#btnCfKey', root)?.addEventListener('click', () =>
      PCL.openExternal('https://console.curseforge.com/?#api-keys', '打开 CurseForge 控制台')
    );
    PCL.$('#setMsClientId', root)?.addEventListener('change', async (e) => {
      if (await saveSettingsSafely({ msClientId: e.target.value.trim() })) PCL.toast('微软登录 Client ID 已保存', 'success', 1600);
    });
    bindSwitch(root, 'versionIsolation', state);
    bindSwitch(root, 'autoCheckUpdates', state);
    bindSwitch(root, 'aiEnabled', state);
  }

  function bindSwitch(root, key, state) {
    PCL.$$(`[data-switch="${key}"]`, root).forEach((el) =>
      el.addEventListener('click', async () => {
        el.classList.toggle('on');
        const on = el.classList.contains('on');
        const saved = await saveSettingsSafely({ [key]: on });
        if (!saved) return;
        if (key === 'autoCheckUpdates' && PCL.updateAuto) {
          clearTimeout(PCL.updateAuto.timer);
          if (!on) {
            PCL.updateAuto.timer = null;
          } else if (!PCL.updateAuto.checked && typeof PCL.autoUpdateTick === 'function') {
            PCL.updateAuto.timer = setTimeout(PCL.autoUpdateTick, 1200);
          }
        }
        if (key === 'versionIsolation') {
          state.settings.versionIsolation = el.classList.contains('on');
          PCL.$$(`[data-switch="versionIsolation"]`, root).forEach((x) => x.classList.toggle('on', el.classList.contains('on')));
        }
        if (key === 'lanEnabled') {
          if (!on) {
            // 主进程在 settings:set 里会关闭正在监听的 socket；这里同步清掉界面里的扫描状态
            state.pageData.lanScanning = false;
            state.pageData.lanError = '';
            state.pageData.lanWarning = '';
            state.lanServers = [];
          }
          // 重新渲染以更新提示文案与端口输入框的禁用状态
          PCL.render();
        }
      })
    );
  }
})();

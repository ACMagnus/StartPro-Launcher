/* 启动引导：主题色、版本号、调试钩子 */
(function () {
  const origInit = PCL.init;
  PCL.init = async function () {
    await origInit.apply(this, arguments);
    // 应用主题色：非法旧值回退默认蓝，避免把无效 CSS 变量写入根节点
    document.documentElement.style.setProperty('--accent', PCL.normalizeThemeColor(PCL.state.settings.themeColor));
    // 版本号：直接复用首屏并发拉取到的 appInfo，不再多发一次 IPC
    try {
      const info = PCL.state.pageData.appInfo || {};
      const el = PCL.$('#brandVer');
      if (el && info.version) el.textContent = 'v' + info.version;
      // 配置损坏恢复/回退默认时明确告知用户，避免误以为账号与设置被清空
      if (info.configNotice) PCL.toast(info.configNotice, 'error', 7000);
    } catch (e) {}

    // 后台自动寻找本机 Java；找不到不阻塞界面，打开设置时会复用这份结果
    PCL.javaScan = API.java.detect()
      .then((list) => {
        const found = Array.isArray(list) ? list : [];
        PCL.state.pageData.javaList = found;
        const selected = PCL.state.settings.javaPath || '';
        const same = (a, b) => {
          if (!a || !b) return false;
          return String(a).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase() ===
            String(b).replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase();
        };
        const selectedFound = found.some((j) => same(j.path, selected));
        if (found.length && (!selected || !selectedFound)) {
          PCL.state.settings.javaPath = found[0].path;
          API.settings.set({ javaPath: found[0].path }).catch(() => {});
        }
        return found;
      })
      .catch(() => []);

    // 支持 #download:mod 这样的深链接（便于截图与调试）
    const hash = (location.hash || '').replace('#', '');
    const [hp, ht] = hash.split(':');
    if (ht) {
      if (hp === 'download') PCL.state.pageData.dlTab = ht;
      if (hp === 'settings') PCL.state.pageData.setTab = ht;
      if (hp === 'version') PCL.state.pageData.vTab = ht;
      if (hp === 'more') PCL.state.pageData.moreTab = ht;
    }
    if (hp && (window.PCLPages[hp] || PCL.ensurePage)) await PCL.go(hp);
    window.addEventListener('hashchange', () => {
      const h = (location.hash || '').replace('#', '');
      const [p, t] = h.split(':');
      if (t) {
        if (p === 'download') PCL.state.pageData.dlTab = t;
        if (p === 'settings') PCL.state.pageData.setTab = t;
        if (p === 'version') PCL.state.pageData.vTab = t;
        if (p === 'more') PCL.state.pageData.moreTab = t;
      }
      if (p) PCL.go(p);
    });
  };
})();

/* 调试：?debug 时把关键尺寸写进标题，便于排查布局 */
(function () {
  if (!location.search.includes('debug')) return;
  setTimeout(() => {
    const el = document.querySelector('.view');
    const main = document.getElementById('main');
    const app = document.querySelector('.app');
    document.title = JSON.stringify({
      win: [innerWidth, innerHeight],
      app: app ? app.getBoundingClientRect().height : 0,
      main: main ? main.getBoundingClientRect().height : 0,
      view: el ? el.getBoundingClientRect().height : 0,
      bodyH: document.body.scrollHeight,
      dpr: devicePixelRatio,
    });
  }, 800);
})();

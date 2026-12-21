'use strict';
/**
 * 界面冒烟测试：无头 Chromium + DevTools 协议，逐页切换并点击关键按钮，
 * 捕获任何 JS 异常（用于提交前回归）。
 *   node scripts/ui-smoke.js
 */
const { spawn } = require('child_process');
const path = require('path');
const fs = require('fs');
const os = require('os');

const PORT = 9333;
const URL = 'file://' + path.join(__dirname, '..', 'renderer', 'index.html');

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

(async () => {
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'pcl2-smoke-'));
  const chrome = spawn('chromium', [
    '--headless=new', '--no-sandbox', '--disable-gpu', '--hide-scrollbars',
    '--window-size=1024,700', `--remote-debugging-port=${PORT}`,
    `--user-data-dir=${prof}`, URL,
  ], { stdio: 'ignore' });

  let targets = [];
  for (let i = 0; i < 30; i++) {
    await wait(400);
    try {
      const list = await (await fetch(`http://127.0.0.1:${PORT}/json`)).json();
      targets = list.filter((t) => t.type === 'page');
      if (targets.length) break;
    } catch {}
  }
  if (!targets.length) throw new Error('无法连接 Chromium');

  const ws = new WebSocket(targets[0].webSocketDebuggerUrl);
  const errors = [];
  const logs = [];
  let seq = 0;
  const pending = new Map();

  await new Promise((res, rej) => {
    ws.onopen = res;
    ws.onerror = rej;
  });
  ws.onmessage = (ev) => {
    const msg = JSON.parse(ev.data);
    if (msg.id && pending.has(msg.id)) {
      pending.get(msg.id)(msg);
      pending.delete(msg.id);
      return;
    }
    if (msg.method === 'Runtime.exceptionThrown') {
      const d = msg.params.exceptionDetails;
      errors.push(d.exception ? `${d.exception.description}` : d.text);
    }
    if (msg.method === 'Log.entryAdded' && msg.params.entry.level === 'error') {
      errors.push('LOG: ' + msg.params.entry.text);
    }
    if (msg.method === 'Runtime.consoleAPICalled' && msg.params.type === 'error') {
      errors.push('CONSOLE: ' + msg.params.args.map((a) => a.value || a.description).join(' '));
    }
  };

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = ++seq;
      pending.set(id, (m) => (m.error ? reject(new Error(JSON.stringify(m.error))) : resolve(m.result)));
      ws.send(JSON.stringify({ id, method, params }));
    });

  await send('Runtime.enable');
  await send('Log.enable');
  await wait(1500);

  const ev = async (expr, awaitPromise = true) => {
    const r = await send('Runtime.evaluate', { expression: expr, awaitPromise, returnByValue: true });
    if (r.exceptionDetails) {
      errors.push('EVAL: ' + (r.exceptionDetails.exception ? r.exceptionDetails.exception.description : r.exceptionDetails.text));
    }
    return r.result && r.result.value;
  };

  const steps = [
    ['准备', `(async()=>{await new Promise(r=>setTimeout(r,600));return !!window.PCL})()`],
    ['主页', `PCL.go('home')`],
    ['下载页', `PCL.go('download')`],
    ['版本管理', `PCL.go('versions')`],
    ['设置·游戏', `(async()=>{PCL.state.pageData.setTab='game';await PCL.go('settings')})()`],
    ['设置·窗口模式禁用/启用宽高输入', `(async()=>{const sel=document.querySelector('#setWindowMode');if(!sel)throw new Error('缺少窗口模式选项');sel.value='default';sel.dispatchEvent(new Event('change',{bubbles:true}));await new Promise(r=>setTimeout(r,450));const w=document.querySelector('#setW');const h=document.querySelector('#setH');if(!w||!h||!w.disabled||!h.disabled)throw new Error('默认大小下宽高输入未禁用');const sel2=document.querySelector('#setWindowMode');sel2.value='custom';sel2.dispatchEvent(new Event('change',{bubbles:true}));await new Promise(r=>setTimeout(r,450));const w2=document.querySelector('#setW');const h2=document.querySelector('#setH');if(!w2||!h2||w2.disabled||h2.disabled)throw new Error('自定义模式下宽高输入未启用');const sel3=document.querySelector('#setWindowMode');sel3.value='default';sel3.dispatchEvent(new Event('change',{bubbles:true}));await new Promise(r=>setTimeout(r,450));if(!document.querySelector('#setW').disabled)throw new Error('切回默认大小后宽高输入未禁用');return 'ok';})()`],
    ['设置·内存自动分配与动态上限', `(async()=>{const prev=PCL.state.settings.maxMemory;try{PCL.state.pageData.setTab='game';await PCL.go('settings');await new Promise(r=>setTimeout(r,400));const range=document.querySelector('#setMemRange');const auto=document.querySelector('#setMemAuto');const label=document.querySelector('#memLabel');if(!range||!auto||!label)throw new Error('缺少内存滑条或自动分配开关');if(Number(range.max)<12288)throw new Error('16GB 物理内存下上限未放宽: '+range.max);if(range.disabled)throw new Error('手动内存模式下滑条不应禁用');const scale=[...document.querySelectorAll('.mem-scale span')].map(x=>x.textContent).join('|');if(!scale.includes('16.0 GB'))throw new Error('物理内存显示异常: '+scale);auto.checked=true;auto.dispatchEvent(new Event('change',{bubbles:true}));await new Promise(r=>setTimeout(r,450));if(PCL.state.settings.maxMemory!==0)throw new Error('勾选自动分配后未保存 maxMemory=0: '+PCL.state.settings.maxMemory);const r1=document.querySelector('#setMemRange');if(!r1||!r1.disabled)throw new Error('自动模式下内存滑条未禁用');if(!document.querySelector('#memLabel').textContent.includes('自动'))throw new Error('自动模式标签异常');if(PCL.state.settings.totalMem!==16384)throw new Error('保存设置后 totalMem 丢失');const a1=document.querySelector('#setMemAuto');a1.checked=false;a1.dispatchEvent(new Event('change',{bubbles:true}));await new Promise(r=>setTimeout(r,500));const r2=document.querySelector('#setMemRange');if(!r2||r2.disabled)throw new Error('取消自动分配后滑条仍禁用');if(Number(r2.max)<12288)throw new Error('重新渲染后上限丢失: '+r2.max);r2.value='10240';r2.dispatchEvent(new Event('input',{bubbles:true}));r2.dispatchEvent(new Event('change',{bubbles:true}));await new Promise(r=>setTimeout(r,450));if(PCL.state.settings.maxMemory!==10240)throw new Error('超过 8GB 的手动内存未保存: '+PCL.state.settings.maxMemory);return JSON.stringify({max:r2.max,maxMemory:PCL.state.settings.maxMemory,totalMem:PCL.state.settings.totalMem});}finally{await PCL.saveSettings({maxMemory:prev});PCL.state.pageData.setTab='game';await PCL.go('settings');await new Promise(r=>setTimeout(r,200));}})()`],
    ['设置·联机发现开关与端口', `(async()=>{const prev={lanEnabled:PCL.state.settings.lanEnabled!==false,lanPort:PCL.state.settings.lanPort||4445};try{PCL.state.pageData.setTab='network';await PCL.go('settings');await new Promise(r=>setTimeout(r,400));let sw=document.querySelector('[data-switch="lanEnabled"]');const portI=document.querySelector('#setLanPort');if(!sw||!portI)throw new Error('缺少联机发现开关或端口输入');if(portI.value!=='4445')throw new Error('默认端口显示异常: '+portI.value);if(!document.body.innerText.includes('UDP 4445 / 4446'))throw new Error('未提示默认兼容端口');PCL.state.pageData.lanScanning=true;PCL.state.lanServers=[{key:'x',motd:'旧房间',port:1234}];sw.click();await new Promise(r=>setTimeout(r,450));if(PCL.state.settings.lanEnabled!==false)throw new Error('关闭局域网发现未保存');const p2=document.querySelector('#setLanPort');if(!p2||!p2.disabled)throw new Error('关闭后发现端口输入未禁用');if(PCL.state.pageData.lanScanning||PCL.state.lanServers.length)throw new Error('关闭局域网发现后未清理监听状态与旧房间');PCL.state.pageData.setTab='game';await PCL.go('home');await PCL.go('multiplayer');await new Promise(r=>setTimeout(r,300));const btn=document.querySelector('#btnLan');if(!btn||!btn.disabled)throw new Error('关闭后发现联机页仍可开始扫描');if(!document.body.innerText.includes('已在「设置 → 联机」关闭局域网发现'))throw new Error('联机页未提示已关闭');if(PCL.state.lanServers.length)throw new Error('关闭后未清理旧房间列表');await PCL.go('settings');PCL.state.pageData.setTab='network';await PCL.go('settings');await new Promise(r=>setTimeout(r,400));let sw2=document.querySelector('[data-switch="lanEnabled"]');sw2.click();await new Promise(r=>setTimeout(r,450));if(PCL.state.settings.lanEnabled!==true)throw new Error('重新开启失败');let p3=document.querySelector('#setLanPort');if(p3.disabled)throw new Error('开启后端口输入仍禁用');p3.value='70000';p3.dispatchEvent(new Event('change',{bubbles:true}));await new Promise(r=>setTimeout(r,450));if(PCL.state.settings.lanPort!==4445)throw new Error('非法端口应回退 4445: '+PCL.state.settings.lanPort);let p4=document.querySelector('#setLanPort');if(!p4||p4.value!=='4445')throw new Error('非法端口回退后界面未更新');p4.value='25590';p4.dispatchEvent(new Event('change',{bubbles:true}));await new Promise(r=>setTimeout(r,450));if(PCL.state.settings.lanPort!==25590)throw new Error('自定义端口保存失败: '+PCL.state.settings.lanPort);await PCL.go('multiplayer');await new Promise(r=>setTimeout(r,300));const b2=document.querySelector('#btnLan');if(!b2||b2.disabled)throw new Error('开启局域网发现后按钮仍禁用');if(!document.body.innerText.includes('UDP 25590'))throw new Error('联机页未显示自定义端口');b2.click();await new Promise(r=>setTimeout(r,450));if(!PCL.state.pageData.lanScanning)throw new Error('点击开始扫描后状态未更新');const b3=document.querySelector('#btnLan');if(!b3||!b3.textContent.includes('停止监听'))throw new Error('扫描中按钮未切换为停止监听');b3.click();await new Promise(r=>setTimeout(r,450));if(PCL.state.pageData.lanScanning)throw new Error('停止监听后状态未复位');return 'ok';}finally{await window.API.lan.stop().catch(()=>{});PCL.state.pageData.lanScanning=false;PCL.state.lanServers=[];await PCL.saveSettings({lanEnabled:prev.lanEnabled,lanPort:prev.lanPort});PCL.state.pageData.setTab='game';await PCL.go('home');}})()`],
    ['设置·个性化', `(async()=>{PCL.state.pageData.setTab='personal';await PCL.go('settings')})()`],
    ['设置·启动器日志级别与目录', `(async()=>{const prev=PCL.state.settings.logLevel||'info';try{PCL.state.pageData.setTab='launcher';await PCL.go('settings');await new Promise(r=>setTimeout(r,350));const sel=document.querySelector('#setLogLevel');const btn=document.querySelector('#btnOpenLogs');const dir=document.querySelector('#logDir');if(!sel||!btn||!dir||!dir.textContent.trim())throw new Error('缺少日志级别、打开目录按钮或日志路径');sel.value='debug';sel.dispatchEvent(new Event('change',{bubbles:true}));await new Promise(r=>setTimeout(r,400));if(PCL.state.settings.logLevel!=='debug')throw new Error('日志级别未保存');const h=document.querySelector('#logLevelHint');if(!h||!h.textContent.includes('详细'))throw new Error('日志级别提示未更新: '+(h&&h.textContent));btn.click();await new Promise(r=>setTimeout(r,300));return JSON.stringify({level:PCL.state.settings.logLevel,dir:dir.textContent.trim()});}finally{await PCL.saveSettings({logLevel:prev});PCL.state.pageData.setTab='launcher';await PCL.go('settings');await new Promise(r=>setTimeout(r,200));}})()`],
    ['联机页', `PCL.go('multiplayer')`],
    ['更多页', `PCL.go('more')`],
    ['服务器列表·版本隔离上下文', `(async()=>{PCL.state.pageData.moreTab='servers';await PCL.go('more');await new Promise(r=>setTimeout(r,900));const body=document.body.innerText;const rows=document.querySelectorAll('.srv-row').length;if(rows<1)throw new Error('服务器列表未渲染');if(!body.includes('当前读写：')||!body.includes('版本隔离'))throw new Error('未显示版本隔离读写路径');return JSON.stringify({rows,isolated:true})})()`],
    ['服务器列表·切换版本自动刷新', `(async()=>{const first=PCL.state.settings.version;const alt='1.20.1-Forge 47.2.0';await window.API.settings.set({version:alt});PCL.state.settings.version=alt;PCL.state.pageData.moreTab='servers';await PCL.go('versions');await PCL.go('more');await new Promise(r=>setTimeout(r,900));let body=document.body.innerText;if(!body.includes(alt)||!body.includes('1.20.1 测试服'))throw new Error('切换版本后服务器列表未刷新');await PCL.saveSettings({version:first});PCL.state.pageData.moreTab='servers';await PCL.go('versions');await PCL.go('more');await new Promise(r=>setTimeout(r,900));body=document.body.innerText;if(!body.includes('Hypixel')||!body.includes(first))throw new Error('切回版本后列表未恢复');return 'ok'})()`],
    ['服务器列表·异常条目过滤后按原始索引编辑/删除', `(async()=>{const origList=window.API.servers.list,origUpdate=window.API.servers.update,origRemove=window.API.servers.remove;const dirty=[{index:0,name:'第一台',ip:'one.example.com',acceptTextures:false},{index:2,name:'第三台',ip:'three.example.com',acceptTextures:false}];const calls=[];window.API.servers.list=async()=>dirty.map(x=>({...x}));window.API.servers.update=async(i,p)=>{calls.push(['update',i,p]);const t=dirty.find(x=>x.index===i);if(t)Object.assign(t,p);return {ok:true,servers:dirty};};window.API.servers.remove=async(i)=>{calls.push(['remove',i]);return {ok:true,servers:dirty.filter(x=>x.index!==i)};};try{PCL.state.pageData.serversData=null;PCL.state.pageData.moreTab='servers';await PCL.go('versions');await PCL.go('more');await new Promise(r=>setTimeout(r,900));const rows=[...document.querySelectorAll('.srv-row')];if(rows.length!==2)throw new Error('未渲染两条有效服务器: '+rows.length);const idxs=rows.map(r=>{const b=r.querySelector('[data-srv-act="edit"]');return b&&b.dataset.index;});if(idxs.join(',')!=='0,2')throw new Error('编辑按钮未携带原始索引: '+idxs.join(','));rows[1].querySelector('[data-srv-act="edit"]').click();await new Promise(r=>setTimeout(r,300));if(!document.body.innerText.includes('编辑服务器'))throw new Error('编辑弹窗标题异常');const ipI=document.querySelector('#srvIp');if(!ipI||ipI.value!=='three.example.com')throw new Error('编辑按钮误命中其他服务器: '+(ipI&&ipI.value));document.querySelector('#srvName').value='第三台改名';document.querySelector('[data-ok]').click();await new Promise(r=>setTimeout(r,700));const up=calls.find(c=>c[0]==='update');if(!up||up[1]!==2||up[2].name!=='第三台改名')throw new Error('更新未提交原始索引 2: '+JSON.stringify(calls));const afterRows=document.querySelectorAll('.srv-row');if(afterRows.length!==2)throw new Error('保存后服务器列表未重载');afterRows[1].querySelector('[data-srv-act="del"]').click();await new Promise(r=>setTimeout(r,300));if(!document.body.innerText.includes('第三台改名'))throw new Error('删除确认未显示目标名称');const okBtn=document.querySelector('[data-ok]');if(!okBtn)throw new Error('删除确认框缺少确定按钮');okBtn.click();await new Promise(r=>setTimeout(r,700));const rm=calls.find(c=>c[0]==='remove');if(!rm||rm[1]!==2)throw new Error('删除未提交原始索引 2: '+JSON.stringify(calls));return JSON.stringify(calls);}finally{window.API.servers.list=origList;window.API.servers.update=origUpdate;window.API.servers.remove=origRemove;PCL.state.pageData.serversData=null;await PCL.go('versions');await PCL.go('more');await new Promise(r=>setTimeout(r,500));}})()`],
    ['更多页·切换游戏目录自动刷新', `(async()=>{const oldDir=PCL.state.settings.gameDir;const oldVersion=PCL.state.settings.version;const origSaves=window.API.saves.list;const origShots=window.API.screenshots.list;let saveCalls=0,shotCalls=0;window.API.saves.list=async()=>{saveCalls++;return origSaves();};window.API.screenshots.list=async()=>{shotCalls++;return origShots();};try{PCL.state.pageData.moreTab='saves';await PCL.go('versions');await PCL.go('more');await new Promise(r=>setTimeout(r,700));PCL.state.pageData.moreTab='shots';await PCL.go('versions');await PCL.go('more');await new Promise(r=>setTimeout(r,700));const baseSave=saveCalls,baseShot=shotCalls;if(baseSave<1||baseShot<1)throw new Error('旧目录列表未加载');await PCL.saveSettings({gameDir:oldDir+'-alt'});if(PCL.state.settings.version!=='')throw new Error('切换游戏目录后仍保留旧版本选择');PCL.state.pageData.moreTab='saves';await PCL.go('versions');await PCL.go('more');await new Promise(r=>setTimeout(r,700));if(saveCalls<=baseSave)throw new Error('切换游戏目录后存档列表未刷新');PCL.state.pageData.moreTab='shots';await PCL.go('versions');await PCL.go('more');await new Promise(r=>setTimeout(r,700));if(shotCalls<=baseShot)throw new Error('切换游戏目录后截图列表未刷新');return JSON.stringify({baseSave,baseShot,saveCalls,shotCalls})}finally{window.API.saves.list=origSaves;window.API.screenshots.list=origShots;await PCL.saveSettings({gameDir:oldDir,version:oldVersion});}})()`],
    ['Java 管理弹窗', `(async()=>{PCL.state.pageData.setTab='game';await PCL.go('settings');await new Promise(r=>setTimeout(r,500));document.getElementById('btnJavaManage').click();await new Promise(r=>setTimeout(r,400));const has=!!document.querySelector('[data-install-java="21"]');document.querySelectorAll('[data-close]').forEach(b=>b.click());return has})()`],
    ['添加账号弹窗', `(async()=>{PCL.addAccountModal();await new Promise(r=>setTimeout(r,200));document.querySelector('#accOk')&&document.querySelector('#accOk').click();await new Promise(r=>setTimeout(r,300));document.querySelectorAll('[data-close]').forEach(b=>b.click())})()`],
    ['主页·账号管理删除并同步当前账号', `(async()=>{await PCL.go('home');await new Promise(r=>setTimeout(r,250));const added=await window.API.accounts.addOffline('UiTemp');PCL.state.accounts=await window.API.accounts.list();await PCL.saveSettings({account:added.id});PCL.state.settings.account=added.id;await PCL.go('home');await new Promise(r=>setTimeout(r,250));const mb=document.getElementById('btnAccountManage');if(!mb)throw new Error('缺少账号管理入口');mb.click();await new Promise(r=>setTimeout(r,250));if(!document.body.innerText.includes('账号管理'))throw new Error('账号管理弹窗未打开');const del=document.querySelector('[data-acc-del="'+added.id+'"]');if(!del)throw new Error('账号列表缺少新增账号');del.click();await new Promise(r=>setTimeout(r,200));const ok=document.querySelector('[data-ok]');if(!ok)throw new Error('缺少删除确认');ok.click();await new Promise(r=>setTimeout(r,500));if(PCL.state.accounts.some(a=>a.id===added.id))throw new Error('账号删除后仍留在列表');if(PCL.state.settings.account===added.id)throw new Error('删除当前账号后仍指向已删账号');if(!document.querySelector('#accManageList'))throw new Error('账号管理弹窗被误关闭');document.querySelectorAll('#modals [data-close]').forEach(b=>b.click());return JSON.stringify({left:PCL.state.accounts.length,current:PCL.state.settings.account});})()`],
    ['版本设置页', `(async()=>{await PCL.go('version',{id:PCL.state.versions[0]?PCL.state.versions[0].id:'1.21.4'});await new Promise(r=>setTimeout(r,900));const ok=!!document.querySelector('.vside-item.active')&&!!document.querySelector('#vdBanner');document.querySelector('[data-vtab="mods"]').click();await new Promise(r=>setTimeout(r,400));const rp=document.querySelector('[data-ckey="resourcepacks"]');if(!rp)throw new Error('缺少资源包分栏');rp.click();await new Promise(r=>setTimeout(r,700));const fb=document.querySelector('[data-content-toggle="Fresh Animations 1.9"]');if(!fb)throw new Error('未显示带版本号的资源包文件夹');fb.click();await new Promise(r=>setTimeout(r,700));const off=document.querySelector('[data-content-toggle="Fresh Animations 1.9.disabled"]');if(!off)throw new Error('禁用带版本号资源包文件夹后未改名为 .disabled');off.click();await new Promise(r=>setTimeout(r,700));if(!document.querySelector('[data-content-toggle="Fresh Animations 1.9"]'))throw new Error('启用后未恢复资源包文件夹原名');document.querySelector('[data-vtab="launch"]')&&document.querySelector('[data-vtab="launch"]').click();await new Promise(r=>setTimeout(r,400));await PCL.go('versions');return ok})()`],
    ['版本设置·内存上限随物理内存放宽', `(async()=>{const prevInfo=PCL.state.pageData.appInfo;const origGet=await window.API.versions.getSettings(PCL.state.versions[0].id);const origSave=window.API.versions.setSettings;let saved=null;window.API.versions.setSettings=async(i,p)=>{saved=p;return {...origGet,...p};};try{PCL.state.pageData.appInfo={...(prevInfo||{}),totalMem:32768,freeMem:16384};PCL.state.pageData.vTab='launch';PCL.state.pageData.vSettings=null;await PCL.go('version',{id:PCL.state.versions[0].id});await new Promise(r=>setTimeout(r,800));const mode=document.querySelector('[data-memmode="custom"]');if(!mode)throw new Error('缺少自定义内存模式');mode.click();await new Promise(r=>setTimeout(r,500));const range=document.querySelector('#vdMemRange');if(!range)throw new Error('缺少版本内存滑条');if(Number(range.max)<24576)throw new Error('32GB 物理内存下版本内存上限未放宽: '+range.max);range.value='16384';range.dispatchEvent(new Event('input',{bubbles:true}));range.dispatchEvent(new Event('change',{bubbles:true}));await new Promise(r=>setTimeout(r,500));if(!saved||saved.memoryMode!=='custom'||saved.maxMemory!==16384)throw new Error('版本自定义 16GB 内存未保存: '+JSON.stringify(saved));return JSON.stringify({max:range.max,saved});}finally{window.API.versions.setSettings=origSave;PCL.state.pageData.appInfo=prevInfo;PCL.state.pageData.vSettings=null;PCL.state.pageData.vTab='overview';await PCL.go('versions');await new Promise(r=>setTimeout(r,300));}})()`],
    ['版本列表进入设置', `(async()=>{await PCL.go('versions');await new Promise(r=>setTimeout(r,500));const b=document.querySelector('[data-act="detail"]');if(b)b.click();await new Promise(r=>setTimeout(r,800));const ok=!!document.querySelector('.vside');document.getElementById('vdBack')&&document.getElementById('vdBack').click();await new Promise(r=>setTimeout(r,500));return ok})()`],
    ['下载·Mod 搜索', `(async()=>{PCL.state.pageData.dlTab='mod';await PCL.go('download');const i=document.getElementById('searchInput');if(i){i.value='sodium';document.getElementById('btnSearch').click();}await new Promise(r=>setTimeout(r,2500))})()`],
    ['下载·资源包不携带Mod加载器', `(async()=>{const prevVersion=PCL.state.settings.version;const origInstall=window.API.modrinth.install;const calls=[];window.API.modrinth.install=async(payload)=>{calls.push(payload);return {ok:true,dependencies:[]};};try{PCL.state.settings.version='1.21.4-Fabric 0.16.10';PCL.state.pageData.dlTab='resource';PCL.state.pageData.resourceSearch={total:1,hits:[{id:'rp-ui',title:'测试资源包',description:'demo',author:'tester',downloads:12}]};PCL.state.pageData.resourceSearchLoading=false;PCL.state.pageData.resourceSearchAuto=false;await PCL.go('download');await new Promise(r=>setTimeout(r,350));const rpBtn=document.querySelector('[data-install="rp-ui"]');if(!rpBtn)throw new Error('未渲染资源包下载按钮');rpBtn.click();await new Promise(r=>setTimeout(r,350));const rp=calls.find(c=>c.idOrSlug==='rp-ui');if(!rp||rp.kind!=='resourcepack'||rp.loader!=='')throw new Error('资源包安装仍误传加载器: '+JSON.stringify(rp));PCL.state.pageData.dlTab='mod';PCL.state.pageData.modSource='modrinth';PCL.state.pageData.modSearch={total:1,hits:[{id:'mod-ui',title:'测试 Mod',description:'demo',author:'tester',downloads:34}]};PCL.state.pageData.modSearchLoading=false;PCL.state.pageData.modSearchAuto=false;await PCL.go('download');await new Promise(r=>setTimeout(r,350));const modBtn=document.querySelector('[data-install="mod-ui"]');if(!modBtn)throw new Error('未渲染 Mod 下载按钮');modBtn.click();await new Promise(r=>setTimeout(r,350));const md=calls.find(c=>c.idOrSlug==='mod-ui');if(!md||md.kind!=='mod'||md.loader!=='fabric')throw new Error('Mod 安装未带 Fabric 加载器: '+JSON.stringify(md));return JSON.stringify(calls.map(c=>({id:c.idOrSlug,kind:c.kind,loader:c.loader})));}finally{window.API.modrinth.install=origInstall;PCL.state.settings.version=prevVersion;PCL.state.versions=await window.API.versions.list();PCL.state.pageData.modSearch=null;PCL.state.pageData.resourceSearch=null;}})()`],
    ['下载·CurseForge 加载更多分页', `(async()=>{const prevVersion=PCL.state.settings.version;const origSearch=window.API.curseforge.search;const page1=[{id:'cf1',title:'CF One',description:'a',downloads:10,fileId:1},{id:'cf2',title:'CF Two',description:'b',downloads:9,fileId:2}];const page2=[{id:'cf3',title:'CF Three',description:'c',downloads:8,fileId:3},{id:'cf4',title:'CF Four',description:'d',downloads:7,fileId:4}];const calls=[];window.API.curseforge.search=async(o)=>{calls.push(o);return o.index>=2?{total:4,hits:page2}:{total:4,hits:page1};};try{PCL.state.settings.version='1.21.4-Fabric 0.16.10';PCL.state.pageData.dlTab='mod';PCL.state.pageData.modSource='curseforge';PCL.state.pageData.modQuery='';PCL.state.pageData.modSearch={hits:page1.slice(),total:4,nextOffset:2};PCL.state.pageData.modSearchError='';PCL.state.pageData.modSearchLoading=false;PCL.state.pageData.modSearchAuto=false;await PCL.go('download');await new Promise(r=>setTimeout(r,350));const btn=document.getElementById('btnLoadMore');if(!btn)throw new Error('CurseForge 缺少加载更多按钮');btn.click();await new Promise(r=>setTimeout(r,450));const res=PCL.state.pageData.modSearch;if(!res||res.hits.length!==4||!res.hits.some(h=>h.id==='cf4'))throw new Error('CurseForge 加载更多未合并第二页: '+JSON.stringify(res&&res.hits));const call=calls.find(c=>c.index===2);if(!call||call.kind!=='mod'||call.gameVersion!=='1.21.4'||call.loader!=='fabric')throw new Error('CurseForge 分页参数异常: '+JSON.stringify(calls));if(document.getElementById('btnLoadMore'))throw new Error('已到末尾仍显示加载更多');return JSON.stringify(calls.map(c=>({index:c.index,loader:c.loader})));}finally{window.API.curseforge.search=origSearch;PCL.state.pageData.modSource='modrinth';PCL.state.pageData.modSearch=null;PCL.state.pageData.modSearchError='';PCL.state.settings.version=prevVersion;}})()`],
    ['下载·整合包', `(async()=>{PCL.state.pageData.dlTab='pack';await PCL.go('download');const i=document.getElementById('packInput');if(i){i.value='optimized';document.getElementById('btnPackSearch').click();}await new Promise(r=>setTimeout(r,2500))})()`],
    ['下载·自动安装', `(async()=>{PCL.state.pageData.dlTab='auto';await PCL.go('download');await new Promise(r=>setTimeout(r,1500));return !!document.querySelector('.latest-row')})()`],
    ['启动模拟', `(async()=>{await PCL.go('home');const b=document.getElementById('btnLaunch');if(b){b.click();await new Promise(r=>setTimeout(r,2500));}return PCL.state.running})()`],
    ['停止游戏', `(async()=>{document.getElementById('btnStopGame')&&document.getElementById('btnStopGame').click();await new Promise(r=>setTimeout(r,300));document.querySelector('[data-ok]')&&document.querySelector('[data-ok]').click();await new Promise(r=>setTimeout(r,300))})()`],
    ['安装游戏流程', `(async()=>{PCL.state.pageData.dlTab='auto';await PCL.go('download');await new Promise(r=>setTimeout(r,1500));document.querySelector('[data-gv]').click();await new Promise(r=>setTimeout(r,600));const b=document.getElementById('imInstall');if(b)b.click();await new Promise(r=>setTimeout(r,4200));return PCL.state.settings.version})()`],
    ['全面检查', `(async()=>{PCL.state.pageData.moreTab='toolbox';await PCL.go('more');await new Promise(r=>setTimeout(r,500));const tile=document.querySelector('[data-act="diagnose"]');if(!tile)throw new Error('缺少全面检查入口');tile.click();await new Promise(r=>setTimeout(r,900));const rows=document.querySelectorAll('.dg-row').length;const score=document.querySelector('.dg-score')&&document.querySelector('.dg-score').textContent.trim();const btn=document.querySelector('[data-dg-recheck]');if(btn){btn.click();await new Promise(r=>setTimeout(r,700));}document.querySelectorAll('.overlay [data-close]').forEach(b=>b.click());return JSON.stringify({rows,score})})()`],
    ['AI 助手问答', `(async()=>{await PCL.go('more');await new Promise(r=>setTimeout(r,500));const entry=document.querySelector('[data-ai-open]');if(!entry)return 'no-entry';entry.click();await new Promise(r=>setTimeout(r,500));const input=document.getElementById('aiInput');if(!input)return 'no-input';input.value='怎么安装 Fabric';document.getElementById('aiSend').click();await new Promise(r=>setTimeout(r,900));const bubbles=document.querySelectorAll('.ai-bubble.bot').length;const hasFab=!!document.getElementById('aiFab');document.querySelectorAll('[data-close]').forEach(b=>b.click());return JSON.stringify({bubbles,hasFab})})()`],
    ['打开版本选择', `(async()=>{await PCL.go('home');await new Promise(r=>setTimeout(r,400));document.getElementById('btnPickVersion').click();await new Promise(r=>setTimeout(r,300));document.querySelectorAll('[data-close]').forEach(b=>b.click())})()`],
    ['任务浮窗字节进度', `(async()=>{PCL.showTask({taskId:'t-bytes',title:'下载测试',detail:'file.jar',current:1048576,total:4194304,unit:'bytes'});await new Promise(r=>setTimeout(r,300));PCL.showTask({taskId:'t-bytes',title:'下载测试',detail:'file.jar',current:2097152,total:4194304,unit:'bytes'});const c=document.getElementById('tpCount').textContent;const d=document.getElementById('tpDetail').textContent;PCL.hideTask();if(c.indexOf('MB')<0||c.indexOf('/')<0)throw new Error('字节进度未格式化: '+c);if(d.indexOf('MB/s')<0)throw new Error('未显示速度: '+d);if(d.indexOf('剩余')<0)throw new Error('未显示剩余时间: '+d);return c+' | '+d})()`],
  ];

  for (const [name, expr] of steps) {
    process.stdout.write(`· ${name} … `);
    const t = Date.now();
    await ev(expr);
    await wait(400);
    console.log(`ok (${Date.now() - t}ms)`);
  }

  console.log('\n页面状态：', await ev(`JSON.stringify({page:PCL.state.page, running:PCL.state.running, versions:PCL.state.versions.length, toasts:document.querySelectorAll('.toast').length})`, false));

  ws.close();
  chrome.kill();

  if (errors.length) {
    console.error(`\n发现 ${errors.length} 个 JS 错误：`);
    errors.forEach((e) => console.error(' - ' + String(e).split('\n')[0]));
    process.exit(1);
  }
  console.log('\n界面冒烟测试通过：无 JS 异常');
})().catch((e) => {
  console.error('冒烟测试失败：', e);
  process.exit(1);
});

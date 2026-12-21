'use strict';
/**
 * 启动并发门闩与取消令牌回归：
 * - 准备阶段只允许一个启动流程，并发 launch:start 被拒绝且不影响第一个流程
 * - 取消只作用于对应那一次启动，不污染下一次启动
 * - 运行进程归属校验：旧流程不会清掉新流程的运行状态
 * - 取消钩子触发 task.cancel / AbortSignal，下次启动使用全新信号
 * 运行：node scripts/launch-session-test.js
 */
const assert = require('assert');
const { LaunchGate, cancelledError } = require('../core/launch-session');

let pass = 0;
const ok = (name, cond) => {
  assert(cond, name);
  pass++;
  console.log('PASS', name);
};

async function main() {
  const gate = new LaunchGate();

  // 1. 并发启动互斥
  const a = gate.begin('1.21.4');
  ok('首次启动可取得准备状态', gate.active === a && a.versionId === '1.21.4');
  let dupErr = null;
  try {
    gate.begin('1.20.1');
  } catch (e) {
    dupErr = e;
  }
  ok(
    '准备阶段再次启动被拒绝且不会替换当前流程',
    !!dupErr && dupErr.code === 'LAUNCH_IN_PROGRESS' && /正在启动中/.test(dupErr.message) && gate.active === a
  );

  // 2. 取消令牌：signal、钩子、错误码、幂等
  let hookA = 0;
  let hookB = 0;
  const untrackA = a.onCancel(() => hookA++);
  a.onCancel(() => hookB++);
  const signalA = a.signal;
  ok('取消前检查不抛错且信号未中止', !a.isCancelled() && !signalA.aborted && !a.check());

  ok('cancel 第一次返回 true 并触发中止与钩子', a.cancel('已取消启动') === true && signalA.aborted && hookA === 1 && hookB === 1);
  ok('重复 cancel 返回 false 且钩子不重复触发', a.cancel() === false && hookA === 1 && hookB === 1);
  let checkErr = null;
  try {
    a.check();
  } catch (e) {
    checkErr = e;
  }
  ok(
    '取消后 check 抛出带 LAUNCH_CANCELLED 码和渲染层可识别的中文文案',
    !!checkErr && checkErr.code === 'LAUNCH_CANCELLED' && /已取消启动/.test(checkErr.message)
  );
  let lateHook = 0;
  a.onCancel(() => lateHook++);
  ok('取消后才注册的钩子立即执行一次', lateHook === 1);
  untrackA();
  a.cancel();
  ok('反注册函数和再次取消都安全', lateHook === 1 && hookA === 1);

  // 3. 准备阶段结束后允许新启动，旧令牌仍保持取消状态
  a.finish();
  ok('失败/取消后释放门闩', gate.active === null);
  const b = gate.begin('1.21.4');
  ok(
    '上一次启动的取消状态不会污染新启动',
    gate.active === b && !b.isCancelled() && !b.signal.aborted && a.isCancelled() && b.id > a.id
  );

  // 4. 运行进程归属
  const fakeOldProc = { pid: 1001 };
  const fakeProc = { pid: 1002 };
  ok('非当前流程不能登记运行进程', gate.markRunning(a, fakeOldProc) === false && gate.running === null);
  ok('当前流程可登记运行进程', gate.markRunning(b, fakeProc) === true && gate.running.proc === fakeProc);
  let runErr = null;
  try {
    gate.begin('1.20.1');
  } catch (e) {
    runErr = e;
  }
  ok(
    '游戏运行时拒绝新启动并返回 GAME_RUNNING',
    !!runErr && runErr.code === 'GAME_RUNNING' && /已经在运行/.test(runErr.message)
  );
  ok('旧流程不能清掉新流程的运行状态', gate.clearRunning(a) === false && gate.running && gate.running.proc === fakeProc);
  b.finish();
  ok('启动成功后准备状态释放但运行状态保留', gate.active === null && gate.running && gate.running.proc === fakeProc);
  ok('运行进程退出时只允许拥有者清理运行状态', gate.clearRunning(b) === true && gate.running === null);

  // 5. 已取消的旧流程尚未收尾时允许安全接管；旧流程不能释放新门闩或登记运行进程
  const c = gate.begin('1.20.1');
  let rejectWait;
  const waited = new Promise((_, reject) => {
    rejectWait = reject;
  });
  c.onCancel(() => rejectWait(cancelledError(c.reason)));
  let oldOutcome = null;
  const oldFlow = (async () => {
    try {
      await waited;
      c.check();
    } catch (e) {
      oldOutcome = e;
    } finally {
      c.finish();
    }
  })();
  c.cancel();
  const d = gate.begin('1.20.1');
  ok(
    '已取消的旧流程尚未收尾时新启动可直接接管门闩',
    gate.active === d && !d.isCancelled() && !d.signal.aborted && d.id > c.id
  );
  let dupAfterTakeover = null;
  try {
    gate.begin('1.19.4');
  } catch (e) {
    dupAfterTakeover = e;
  }
  ok(
    '接管后的新流程准备期间仍拒绝并发启动',
    !!dupAfterTakeover && dupAfterTakeover.code === 'LAUNCH_IN_PROGRESS' && gate.active === d
  );
  ok('旧取消流程不能登记运行进程', gate.markRunning(c, { pid: 1003 }) === false && gate.running === null);
  await oldFlow;
  ok(
    '旧流程收到 LAUNCH_CANCELLED 且其收尾不会释放新门闩',
    !!oldOutcome && oldOutcome.code === 'LAUNCH_CANCELLED' && gate.active === d
  );
  const fakeProcD = { pid: 1004 };
  ok('接管后的新流程可正常登记运行进程', gate.markRunning(d, fakeProcD) === true && gate.running.proc === fakeProcD);
  d.finish();
  ok('新流程启动成功后门闩释放、运行状态保留', gate.active === null && gate.running && gate.running.proc === fakeProcD);
  gate.clearRunning(d);

  // 6. 只有指定 session 的 finish 才能释放门闩
  const e = gate.begin('1.19.4');
  a.finish();
  b.finish();
  ok('过期 session 重复 finish 不会误释放当前门闩', gate.active === e);
  e.finish();
  ok('当前 session finish 正常释放', gate.active === null);

  console.log(`\n启动会话与取消回归：${pass}/${pass} 通过`);
}

main().catch((e) => {
  console.error('FAIL', e && e.stack ? e.stack : e);
  process.exit(1);
});

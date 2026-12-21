'use strict';
/**
 * 单次启动流程的并发门闩与独立取消令牌。
 *
 * - 同一时间只允许一个启动流程处于准备阶段（in-flight），并发 IPC 调用会被直接拒绝；
 * - 取消只作用于对应的那一次启动：旧的取消状态不会污染下一次启动；
 * - 对外提供 AbortSignal 与 onCancel 钩子，用于中止本次启动的 Java / authlib 下载。
 */

function cancelledError(message) {
  const err = new Error(message || '已取消启动');
  err.code = 'LAUNCH_CANCELLED';
  return err;
}

class LaunchSession {
  constructor(gate, id, versionId) {
    this.gate = gate;
    this.id = id;
    this.versionId = versionId;
    this.cancelled = false;
    this.reason = '已取消启动';
    this.controller = new AbortController();
    this._hooks = new Set();
    this._finished = false;
  }

  get signal() {
    return this.controller.signal;
  }

  isCancelled() {
    return this.cancelled || this.controller.signal.aborted;
  }

  /** 取消本次启动：触发取消钩子并中止本次启动的网络请求，可重复调用。 */
  cancel(reason = '已取消启动') {
    if (this.cancelled) return false;
    this.cancelled = true;
    this.reason = String(reason || '已取消启动');
    try {
      this.controller.abort();
    } catch {}
    const hooks = [...this._hooks];
    this._hooks.clear();
    for (const hook of hooks) {
      try {
        hook();
      } catch {}
    }
    return true;
  }

  /** 注册取消回调；若已取消则立即执行一次，返回反注册函数。 */
  onCancel(hook) {
    if (typeof hook !== 'function') return () => {};
    if (this.cancelled) {
      try {
        hook();
      } catch {}
      return () => {};
    }
    this._hooks.add(hook);
    return () => this._hooks.delete(hook);
  }

  /** 在流程的每个 await 之后调用；已取消则抛出 LAUNCH_CANCELLED。 */
  check() {
    if (this.isCancelled()) throw cancelledError(this.reason);
  }

  /** 标记准备阶段结束；成功启动时 gate 仍保留 running 信息用于归属校验。 */
  finish() {
    if (this._finished) return;
    this._finished = true;
    this._hooks.clear();
    this.gate._release(this);
  }
}

class LaunchGate {
  constructor() {
    this.active = null;
    this.running = null;
    this.seq = 0;
  }

  begin(versionId) {
    if (this.running) {
      const err = new Error('游戏已经在运行');
      err.code = 'GAME_RUNNING';
      throw err;
    }
    if (this.active && !this.active.isCancelled()) {
      const err = new Error('游戏正在启动中，请稍候');
      err.code = 'LAUNCH_IN_PROGRESS';
      throw err;
    }
    // 已取消的旧流程可能还在异步收尾（清理临时文件、关闭下载连接）。允许新启动直接接管门闩，
    // 旧流程仍持有自己的 session：markRunning/clearRunning/finish 都按归属校验，不会影响新流程。
    const session = new LaunchSession(this, ++this.seq, versionId);
    this.active = session;
    return session;
  }

  /** 只允许本次流程自己登记运行进程，避免取消后的旧流程误覆盖新状态。 */
  markRunning(session, proc) {
    if (!session || this.active !== session || session.isCancelled() || !proc) return false;
    this.running = { session, proc, versionId: session.versionId };
    return true;
  }

  /** 仅当传入的 session 正是当前运行进程的拥有者时才清空运行状态。 */
  clearRunning(session) {
    if (!this.running) return false;
    if (session && this.running.session !== session) return false;
    this.running = null;
    return true;
  }

  _release(session) {
    if (this.active === session) this.active = null;
  }
}

module.exports = { LaunchGate, LaunchSession, cancelledError };

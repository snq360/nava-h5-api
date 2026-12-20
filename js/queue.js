/* Bounded concurrency queue: isolated task contexts, error isolation, per-task cancel,
   key dedupe and finished-task cleanup. Pure logic; closure tasks run as async main-thread jobs. */
(function () {
  'use strict';
  window.NOVA = window.NOVA || {};

  const cfg = window.NOVA_CONFIG;

  function describeRuntime(nav) {
    const cores = Math.max(1, (nav && nav.hardwareConcurrency) || 1);
    const max = Math.min(cores, cfg.maxConcurrency);
    const workerAvailable = typeof Worker !== 'undefined';
    return {
      cores,
      maxConcurrency: max,
      workerAvailable,
      threadModel: workerAvailable
        ? 'Main thread (UI + async requests) + background Web Worker for text jobs; closure subtasks run as async main-thread tasks'
        : 'Main thread async tasks only (Worker unavailable); UI status reports the fallback honestly',
      backend: 'none',
      note: 'Pure static H5: no Node process, backend thread pool, OS thread pool or subprocesses; concurrency stays bounded by device cores and the built-in cap.'
    };
  }

  let nextId = 1;

  class TaskQueue {
    constructor(options) {
      const opts = options || {};
      this.maxConcurrency = Math.max(1, Math.min(opts.maxConcurrency || cfg.maxConcurrency, cfg.maxConcurrency));
      this._pending = [];
      this._running = [];
      this._tasks = new Map();
      this._settlers = [];
    }

    enqueue(job) {
      const spec = job || {};
      if (spec.key) {
        const existing = [...this._tasks.values()].find(
          (t) => t.key === spec.key && (t.status === 'queued' || t.status === 'running')
        );
        if (existing) return existing;
      }
      const task = {
        id: 'task-' + nextId++,
        key: spec.key || null,
        label: spec.label || '未命名任务',
        status: 'queued',
        context: {},
        result: null,
        error: null,
        controller: new AbortController(),
        startedAt: null,
        finishedAt: null,
        run: spec.run
      };
      this._tasks.set(task.id, task);
      this._pending.push(task);
      this._schedule();
      return task;
    }

    _schedule() {
      while (this._running.length < this.maxConcurrency && this._pending.length) {
        const task = this._pending.shift();
        this._running.push(task);
        this._start(task);
      }
      this._checkSettled();
    }

    async _start(task) {
      task.status = 'running';
      task.startedAt = Date.now();
      try {
        const result = await task.run(task.context, task.controller.signal);
        if (task.controller.signal.aborted) throw Object.assign(new Error('canceled'), { canceled: true });
        task.result = result;
        task.status = 'done';
      } catch (e) {
        if (e && (e.canceled || task.controller.signal.aborted)) {
          task.status = 'canceled';
          task.error = e && e.message ? e.message : 'canceled';
        } else {
          task.status = 'failed';
          task.error = e && e.message ? e.message : String(e);
        }
      } finally {
        task.finishedAt = Date.now();
        this._running = this._running.filter((t) => t.id !== task.id);
        this._schedule();
      }
    }

    cancel(id) {
      const task = this._tasks.get(id);
      if (!task || task.status === 'done' || task.status === 'failed' || task.status === 'canceled') return false;
      if (task.status === 'queued') {
        this._pending = this._pending.filter((t) => t.id !== id);
        task.status = 'canceled';
        task.error = 'canceled before start';
        task.finishedAt = Date.now();
        return true;
      }
      task.controller.abort();
      return true;
    }

    clearFinished() {
      for (const [id, task] of this._tasks) {
        if (task.status === 'done' || task.status === 'failed' || task.status === 'canceled') this._tasks.delete(id);
      }
      this._pending = this._pending.filter((t) => this._tasks.has(t.id));
      this._checkSettled();
    }

    list() {
      return [...this._tasks.values()].map((t) => ({ ...t, context: { ...t.context }, controller: undefined, run: undefined }));
    }

    allSettled() {
      if (this._pending.length === 0 && this._running.length === 0) return Promise.resolve();
      return new Promise((resolve) => this._settlers.push(resolve));
    }

    _checkSettled() {
      if (this._pending.length === 0 && this._running.length === 0) {
        const pending = this._settlers;
        this._settlers = [];
        pending.forEach((resolve) => resolve());
      }
    }
  }

  window.NOVA.queue = { describeRuntime, TaskQueue, DEFAULT_MAX: cfg.maxConcurrency };
})();

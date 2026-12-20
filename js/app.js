/* Application controller: sessions, quota, wallet, agent selection, views, queue rendering,
   send pipeline and self-check. All DOM access is guarded for headless/missing-host runs. */
(function () {
  'use strict';
  window.NOVA = window.NOVA || {};

  const cfg = window.NOVA_CONFIG;
  const hasDom = typeof document !== 'undefined' && typeof window !== 'undefined';

  function el(id) {
    return hasDom ? document.getElementById(id) : null;
  }

  function readJson(value, fallback) {
    try { return value == null ? fallback : JSON.parse(value); } catch { return fallback; }
  }

  function App() {
    this.sdk = window.NOVA.sdk;
    this.brain = window.NOVA.brain;
    this.providers = window.NOVA.providers;
    this.rules = window.NOVA.rules;
    this.agents = window.NOVA.agents;
    this.queue = new window.NOVA.queue.TaskQueue();
    this.runtime = window.NOVA.queue.describeRuntime(typeof navigator !== 'undefined' ? navigator : {});
    this.state = {
      agentId: this.agents.DEFAULT_ID,
      messages: [],
      memory: {},
      quota: this.rules.freshQuota(cfg.dailyFree),
      wallet: { coins: 0 },
      remoteModels: [],
      modelId: '',
      busy: false
    };
    this.worker = null;
    this.wid = 0;
    this.controller = null;
  }

  App.prototype.workerJob = async function (type, payload) {
    if (!this.runtime.workerAvailable) return null;
    if (!this.worker) {
      try { this.worker = new Worker('js/worker.js'); } catch { this.worker = null; }
    }
    if (!this.worker) return null;
    return new Promise((resolve, reject) => {
      const reqId = 'w' + (++this.wid);
      const onMessage = (event) => {
        if (event.data && event.data.reqId === reqId) {
          this.worker.removeEventListener('message', onMessage);
          if (event.data.ok) resolve(event.data.result);
          else reject(new Error(event.data.error || 'worker error'));
        }
      };
      this.worker.addEventListener('message', onMessage);
      this.worker.postMessage({ reqId, type, payload });
    });
  };

  App.prototype.saveState = async function () {
    const payload = {
      messages: this.state.messages,
      memory: this.state.memory,
      quota: this.state.quota,
      wallet: this.state.wallet,
      agentId: this.state.agentId,
      modelId: this.state.modelId
    };
    await this.sdk.kv.set(cfg.storageKeys.settings, JSON.stringify(payload));
  };

  App.prototype.loadState = async function () {
    const raw = await this.sdk.kv.get(cfg.storageKeys.settings);
    const saved = readJson(raw, null);
    if (saved) {
      this.state.messages = Array.isArray(saved.messages) ? saved.messages : [];
      this.state.memory = saved.memory || {};
      this.state.quota = saved.quota || this.state.quota;
      this.state.wallet = saved.wallet || { coins: 0 };
      this.state.agentId = saved.agentId || this.agents.DEFAULT_ID;
      this.state.modelId = saved.modelId || '';
    }
  };

  App.prototype.currentAgent = function () {
    return this.agents.get(this.state.agentId);
  };

  App.prototype.modelSource = function () {
    return this.providers.builtInSource(window.NOVA_CONFIG, this.state.modelId);
  };

  App.prototype.renderQuota = function () {
    const remain = this.rules.remaining(this.state.quota, cfg.dailyFree);
    const chip = el('quota-chip');
    if (chip) chip.textContent = '剩余消息 ' + remain;
    const coins = el('wallet-coins');
    if (coins) coins.textContent = String(this.state.wallet.coins);
  };

  App.prototype.renderMessages = function () {
    const list = el('message-list');
    if (!list) return;
    list.innerHTML = '';
    this.state.messages.forEach((m) => {
      const row = document.createElement('div');
      row.className = 'msg ' + m.role;
      const bubble = document.createElement('div');
      bubble.className = 'bubble';
      bubble.textContent = m.content;
      row.appendChild(bubble);
      list.appendChild(row);
    });
    list.scrollTop = list.scrollHeight;
  };

  App.prototype.renderModelSelect = function () {
    const select = el('model-select');
    if (!select) return;
    select.innerHTML = '';
    if (!this.state.remoteModels.length) {
      const opt = document.createElement('option');
      opt.value = '';
      opt.textContent = '本地兜底（远程模型不可用）';
      opt.disabled = true;
      select.appendChild(opt);
      select.value = '';
      return;
    }
    this.state.remoteModels.forEach((model) => {
      const opt = document.createElement('option');
      opt.value = model.id;
      opt.textContent = model.label;
      select.appendChild(opt);
    });
    if (!this.state.remoteModels.some((m) => m.id === this.state.modelId)) {
      this.state.modelId = this.state.remoteModels[0].id;
    }
    select.value = this.state.modelId;
  };

  App.prototype.setModelStatus = function (text) {
    const line = el('model-status');
    if (line) line.textContent = text;
  };

  App.prototype.refreshModels = async function () {
    const select = el('model-select');
    if (select) select.disabled = true;
    this.setModelStatus('正在获取模型列表…');
    const source = this.providers.builtInSource(window.NOVA_CONFIG, '');
    const res = await this.providers.fetchModels(source);
    if (res.ok) {
      this.state.remoteModels = res.models;
      if (!this.state.remoteModels.some((m) => m.id === this.state.modelId)) {
        this.state.modelId = this.state.remoteModels[0].id;
      }
      this.renderModelSelect();
      this.setModelStatus(res.detail);
    } else {
      this.state.remoteModels = [];
      this.state.modelId = '';
      this.renderModelSelect();
      this.setModelStatus(res.detail);
    }
    if (select) select.disabled = false;
    this.renderSelfCheck();
    await this.saveState();
  };

  App.prototype.renderAgents = function () {
    const list = el('agent-list');
    if (!list) return;
    list.innerHTML = '';
    this.agents.list().forEach((agent) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'agent-card' + (agent.id === this.state.agentId ? ' active' : '');
      btn.dataset.id = agent.id;
      btn.textContent = agent.label;
      btn.addEventListener('click', () => {
        this.state.agentId = agent.id;
        this.renderAgents();
        this.renderAgentDetail();
      });
      list.appendChild(btn);
    });
    this.renderAgentDetail();
  };

  App.prototype.renderAgentDetail = function () {
    const agent = this.currentAgent();
    const detail = el('agent-detail');
    if (detail) detail.textContent = agent.label + ' · ' + agent.prompt;
  };

  App.prototype.renderTasks = function () {
    const list = el('task-list');
    if (!list) return;
    list.innerHTML = '';
    this.queue.list().forEach((task) => {
      const card = document.createElement('div');
      card.className = 'task-card status-' + task.status;
      const head = document.createElement('div');
      head.className = 'task-head';
      const label = document.createElement('span');
      label.textContent = task.label + '（' + task.status + '）';
      head.appendChild(label);
      if (task.status === 'queued' || task.status === 'running') {
        const cancel = document.createElement('button');
        cancel.type = 'button';
        cancel.className = 'ghost-btn small';
        cancel.textContent = '取消';
        cancel.addEventListener('click', () => this.queue.cancel(task.id));
        head.appendChild(cancel);
      }
      card.appendChild(head);
      const body = document.createElement('div');
      body.className = 'task-body';
      body.textContent = task.status === 'done' ? String(task.result || '') : (task.error || '');
      card.appendChild(body);
      list.appendChild(card);
    });
    const runtime = el('task-runtime');
    if (runtime) {
      runtime.textContent = '核心数 ' + this.runtime.cores + ' · 并发上限 ' + this.runtime.maxConcurrency +
        ' · Worker ' + (this.runtime.workerAvailable ? '可用' : '不可用') + ' · ' + this.runtime.backend + ' — ' + this.runtime.note;
    }
  };

  App.prototype.renderSelfCheck = function () {
    const source = this.modelSource();
    const entries = [
      ['SDK 宿主', this.sdk.hostPresent() ? '检测到 Builda 宿主' : '无宿主，使用浏览器本地降级'],
      ['私密存储', 'KV 可用时优先；失败降级 localStorage'],
      ['额度状态', '剩余 ' + this.rules.remaining(this.state.quota, cfg.dailyFree) + ' 条'],
      ['内置服务', cfg.service.baseURL ? '地址已配置；界面不开放地址或密钥输入' : '未配置服务地址'],
      ['并发运行时', this.runtime.backend + '，上限 ' + this.runtime.maxConcurrency],
      ['远程模型', source && source.model ? '已选择模型 ' + source.model : '未选择；远程请求将跳过，直接本地兜底']
    ];
    const checkList = el('check-list');
    if (!checkList) return;
    checkList.innerHTML = '';
    entries.forEach(([name, value]) => {
      const row = document.createElement('div');
      row.className = 'check-row';
      const n = document.createElement('span');
      n.className = 'check-name';
      n.textContent = name;
      const v = document.createElement('span');
      v.className = 'check-value';
      v.textContent = value;
      row.appendChild(n);
      row.appendChild(v);
      checkList.appendChild(row);
    });
    const info = el('system-info');
    if (info) info.textContent = 'NAVA H5 · engine h5 · ' + this.runtime.threadModel;
  };

  App.prototype.setStatus = function (text) {
    const line = el('status-line');
    if (line) line.textContent = text;
  };

  App.prototype.switchView = function (view) {
    ['chat', 'agents', 'tasks', 'wallet'].forEach((name) => {
      const panel = el('view-' + name);
      if (panel) panel.hidden = name !== view;
      const nav = el('nav-' + name);
      if (nav) nav.classList.toggle('active', name === view);
    });
  };

  App.prototype.runAgentTask = function () {
    const agent = this.currentAgent();
    const app = this;
    const workerType = agent.mode === 'summarize' ? 'summary' : agent.mode === 'prompt' ? 'prompt' : agent.mode === 'translate' ? 'translate' : null;
    const task = this.queue.enqueue({
      label: agent.label + ' 本地草稿',
      run: async (ctx, signal) => {
        await new Promise((resolve) => setTimeout(resolve, 20));
        if (signal.aborted) throw Object.assign(new Error('canceled'), { canceled: true });
        let draft = null;
        if (workerType) {
          try { draft = await app.workerJob(workerType, agent.label); } catch { draft = null; }
        }
        if (draft == null) {
          draft = agent.mode === 'summarize'
            ? this.agents.formatSummary('准备提炼的要点段落。')
            : agent.mode === 'prompt'
              ? this.agents.formatPromptDraft(agent.label)
              : agent.mode === 'translate'
                ? this.agents.translateFrame('待翻译文本')
                : '本地 ' + agent.label + ' 任务已完成。';
        }
        ctx.draft = draft;
        return draft;
      }
    });
    this.queue.allSettled().then(() => this.renderTasks());
    this.renderTasks();
  };

  App.prototype.sendMessage = async function () {
    if (this.state.busy) { this.setStatus('正在处理上一条消息，请稍候。'); return; }
    const input = el('message-input');
    if (!input) return;
    const text = input.value.trim();
    if (!text) { this.setStatus('请输入消息内容。'); return; }

    const consume = this.rules.consume(this.state.quota, cfg.dailyFree);
    if (!consume.ok) { this.setStatus('今日免费与奖励消息已用完，可观看激励广告获取额外消息。'); return; }
    this.state.quota = consume.quota;

    this.state.messages.push({ role: 'user', content: text });
    input.value = '';
    this.renderMessages();
    this.renderQuota();

    this.state.busy = true;
    this.controller = new AbortController();
    const assistant = { role: 'assistant', content: '', source: 'local' };
    this.state.messages.push(assistant);

    const history = this.state.messages.filter((m) => m !== assistant).map((m) => ({ role: m.role, content: m.content }));

    try {
      const source = this.modelSource();
      const canRemote = source && source.model && source.apiKey;
      if (canRemote) {
        try {
          const remote = await this.providers.chatWithFallbacks([source], history, {
            signal: this.controller.signal,
            onChunk: (chunk) => { assistant.content += chunk; this.renderMessages(); }
          });
          assistant.content = remote.text;
          assistant.source = 'remote';
        } catch (remoteErr) {
          this.setStatus(remoteErr && remoteErr.message ? remoteErr.message : '远程服务不可用，已回退本地引擎。');
          await this.localReply(assistant, text, history);
        }
      } else {
        await this.localReply(assistant, text, history);
      }
    } catch (e) {
      if (e && e.aborted) { this.setStatus('消息已取消。'); return; }
      assistant.content = '本地兜底回复生成失败：' + (e && e.message ? e.message : String(e));
    } finally {
      this.state.busy = false;
    }
    this.renderMessages();
    await this.saveState();
    this.renderQuota();
  };

  App.prototype.localReply = async function (assistant, text, history) {
    const reply = await this.brain.reply({
      text,
      history,
      memory: this.state.memory,
      signal: this.controller.signal,
      onChunk: (chunk) => { assistant.content += chunk; this.renderMessages(); }
    });
    assistant.content = reply.text;
    assistant.source = reply.source;
  };

  App.prototype.watchAd = async function () {
    const outcome = await this.sdk.ad.showRewarded(cfg.adPosId);
    if (outcome.outcome === 'earned') {
      const reward = this.rules.applyAdReward(this.state.quota, this.state.wallet, cfg);
      this.state.quota = reward.quota;
      this.state.wallet = reward.wallet;
      this.setStatus('广告已完成：+' + cfg.bonusPerAd + ' 条消息，+' + cfg.coinsPerAd + ' G 币。');
    } else {
      const map = { skipped: '广告中途关闭，未发放奖励。', failed: '广告失败，未发放奖励。', busy: '广告正在播放中，请稍后再试。', timeout: '广告加载超时，未发放奖励。', unsupported: '当前环境不支持激励广告。' };
      this.setStatus(map[outcome.outcome] || '广告未完成，未发放奖励。');
    }
    this.renderQuota();
    await this.saveState();
  };

  App.prototype.exchange = async function () {
    const result = this.rules.exchangeForMessages(this.state.quota, this.state.wallet, cfg);
    if (!result.ok) { this.setStatus('G 币不足：兑换 ' + cfg.messagesPerExchange + ' 条消息需要 ' + cfg.coinsPerExchange + ' G 币。'); return; }
    this.state.quota = result.quota;
    this.state.wallet = result.wallet;
    this.setStatus('已兑换 ' + cfg.messagesPerExchange + ' 条消息。');
    this.renderQuota();
    await this.saveState();
  };

  App.prototype.bindEvents = function () {
    const send = el('send-btn');
    if (send) send.addEventListener('click', () => this.sendMessage());
    const input = el('message-input');
    if (input) input.addEventListener('keydown', (e) => { if (e.key === 'Enter') this.sendMessage(); });
    ['chat', 'agents', 'tasks', 'wallet'].forEach((name) => {
      const nav = el('nav-' + name);
      if (nav) nav.addEventListener('click', () => this.switchView(name));
    });
    const ad = el('ad-btn');
    if (ad) ad.addEventListener('click', () => this.watchAd());
    const exchange = el('exchange-btn');
    if (exchange) exchange.addEventListener('click', () => this.exchange());
    const clear = el('task-clear');
    if (clear) clear.addEventListener('click', () => { this.queue.clearFinished(); this.renderTasks(); });
    const runTask = el('run-task-btn');
    if (runTask) runTask.addEventListener('click', () => this.runAgentTask());
    const modelSelect = el('model-select');
    if (modelSelect) modelSelect.addEventListener('change', () => {
      this.state.modelId = modelSelect.value;
      this.renderSelfCheck();
      this.saveState();
    });
    const refresh = el('model-refresh');
    if (refresh) refresh.addEventListener('click', () => this.refreshModels());
  };

  App.prototype.boot = async function () {
    await this.sdk.ready();
    await this.loadState();
    this.bindEvents();
    this.renderAgents();
    this.renderMessages();
    this.renderQuota();
    this.renderTasks();
    this.renderSelfCheck();
    await this.refreshModels();
    this.switchView('chat');
  };

  if (hasDom) {
    const app = new App();
    window.NOVA.app = app;
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', () => app.boot());
    else app.boot();
  } else {
    window.NOVA.App = App;
  }
})();

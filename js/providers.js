/* OpenAI-compatible remote adapter. Only the built-in service from config.js is wired up;
   the UI exposes no custom address or key input. Failure falls back to the local engine.
   Browser CORS and completion success are reported separately, never claimed as verified. */
(function () {
  'use strict';
  window.NOVA = window.NOVA || {};

  const cfg = window.NOVA_CONFIG;
  const REQUEST_TIMEOUT_MS = cfg.requestTimeoutMs;
  const RETRYABLE = new Set(['network', 'rate', 'server', 'timeout']);
  const ERROR_LABELS = {
    auth: '401 鉴权失败',
    forbidden: '403 禁止访问',
    rate: '429 限流',
    server: '5xx 服务不可用',
    'cors-blocked': 'CORS 跨域拦截',
    network: '网络不可达',
    timeout: '请求超时',
    http: 'HTTP 错误',
    config: '配置无效',
    'no-source': '无可用远程服务'
  };

  function normalizeBase(url) {
    return (url || '').trim().replace(/\/+$/, '');
  }

  function classifyError(status, bodyText, err) {
    if (!status) {
      const msg = (err && err.message) || '';
      if (/cors|access-control|cross-origin|cross origin/i.test(msg)) {
        return {
          kind: 'cors-blocked',
          label: ERROR_LABELS['cors-blocked'],
          message: '请求被浏览器跨域(CORS)策略拦截：上游响应缺少允许来源的响应头；前端无法绕过，已回退本地引擎。'
        };
      }
      return {
        kind: 'network',
        label: ERROR_LABELS.network,
        message: '请求未收到服务端响应：网络不可达或连接被重置；浏览器不暴露状态码时，CORS 预检失败也可能表现为同类失败。已回退本地引擎。'
      };
    }
    if (status === 401) return { kind: 'auth', label: ERROR_LABELS.auth, message: '接口返回 401：服务密钥无效或缺失。' };
    if (status === 403) return { kind: 'forbidden', label: ERROR_LABELS.forbidden, message: '接口返回 403：访问被拒绝（地区或权限限制）。' };
    if (status === 429) return { kind: 'rate', label: ERROR_LABELS.rate, message: '接口返回 429：请求过于频繁或额度受限，请稍后重试。' };
    if (status >= 500) return { kind: 'server', label: ERROR_LABELS.server, message: '接口返回 ' + status + '：上游服务暂时不可用（服务端错误），稍后可重试；这不等于浏览器 CORS 拦截。' };
    return { kind: 'http', label: ERROR_LABELS.http, message: '接口返回 ' + status + '：' + (bodyText || '').slice(0, 120) };
  }

  function isRetryable(kind) {
    return RETRYABLE.has(kind);
  }

  function parseSSELine(line) {
    const trimmed = String(line || '').trim();
    if (!trimmed || !trimmed.startsWith('data:')) return { skip: true };
    const data = trimmed.slice(5).trim();
    if (data === '[DONE]') return { done: true };
    let json;
    try { json = JSON.parse(data); } catch { return { skip: true }; }
    const delta = json.choices && json.choices[0] && json.choices[0].delta;
    const content = delta && delta.content;
    return content ? { content: String(content) } : {};
  }

  function parseModels(json) {
    if (!json || typeof json !== 'object') return [];
    const raw = Array.isArray(json) ? json : (json.data || json.models || json.items || []);
    if (!Array.isArray(raw)) return [];
    const seen = new Set();
    const out = [];
    for (const item of raw) {
      if (!item || typeof item !== 'object') continue;
      const id = item.id || item.model || item.name || '';
      if (!id || seen.has(id)) continue;
      seen.add(id);
      out.push({ id: String(id), label: String(item.name || item.display_name || item.title || id) });
    }
    return out;
  }

  function validateBase(config) {
    const base = normalizeBase(config && config.baseURL);
    return base ? { ok: true, base } : { ok: false, message: '未配置内置服务地址。' };
  }

  function validate(config) {
    const base = validateBase(config);
    if (!base.ok) return base;
    if (!(config && config.model)) return { ok: false, message: '尚未选择模型。' };
    return { ok: true, base: base.base };
  }

  function buildChatBody(config, messages, stream) {
    return { model: config.model, messages, stream: stream !== false, temperature: 0.7 };
  }

  async function fetchModels(config) {
    const base = validateBase(config);
    if (!base.ok) return { ok: false, status: 0, models: [], detail: base.message };
    try {
      const res = await fetch(base.base + '/models', {
        method: 'GET',
        headers: config.apiKey ? { Authorization: 'Bearer ' + config.apiKey } : {}
      });
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        const failure = classifyError(res.status, body);
        return { ok: false, status: res.status, kind: failure.kind, label: failure.label, detail: failure.message, failedAt: Date.now(), models: [] };
      }
      const json = await res.json().catch(() => null);
      const models = parseModels(json);
      if (!models.length) return { ok: false, status: res.status, kind: 'empty', label: '模型列表为空', detail: '模型列表为空，或返回结构无法解析。', failedAt: Date.now(), models: [] };
      return { ok: true, status: res.status, kind: 'ok', label: '模型已更新', models, detail: '已获取 ' + models.length + ' 个模型。' };
    } catch (e) {
      const failure = classifyError(0, '', e);
      return { ok: false, status: 0, kind: failure.kind, label: failure.label, detail: failure.message, failedAt: Date.now(), models: [] };
    }
  }

  async function postChat(config, messages, options) {
    const opts = options || {};
    const check = validate(config);
    if (!check.ok) throw { kind: 'config', message: check.message };
    const base = check.base;
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), REQUEST_TIMEOUT_MS);
    const onAbort = () => controller.abort();
    if (opts.signal) opts.signal.addEventListener('abort', onAbort);

    const started = performance.now();
    let firstToken = false;
    try {
      const res = await fetch(base + '/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(config.apiKey ? { Authorization: 'Bearer ' + config.apiKey } : {})
        },
        body: JSON.stringify(buildChatBody(config, messages, true)),
        signal: controller.signal
      });
      if (!res.ok) {
        const bodyText = await res.text().catch(() => '');
        throw classifyError(res.status, bodyText);
      }
      const reader = res.body.getReader();
      const decoder = new TextDecoder('utf-8');
      let buffer = '';
      let full = '';
      while (true) {
        const chunk = await reader.read();
        if (chunk.done) break;
        buffer += decoder.decode(chunk.value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop();
        for (const line of lines) {
          const parsed = parseSSELine(line);
          if (parsed.done) break;
          if (parsed.skip || !parsed.content) continue;
          if (!firstToken) { firstToken = true; opts.onLatency && opts.onLatency(performance.now() - started); }
          full += parsed.content;
          opts.onChunk && opts.onChunk(parsed.content);
        }
      }
      opts.onLatency && opts.onLatency(performance.now() - started);
      return { text: full, source: 'remote', latencyMs: Math.round(performance.now() - started) };
    } catch (e) {
      if (e && e.name === 'AbortError') {
        if (opts.signal && opts.signal.aborted) throw Object.assign(new Error('aborted'), { aborted: true });
        throw { kind: 'timeout', message: '请求超过 ' + REQUEST_TIMEOUT_MS / 1000 + ' 秒未响应，已回退本地引擎。' };
      }
      if (e && e.kind) throw e;
      throw classifyError(0, '', e);
    } finally {
      clearTimeout(timer);
      if (opts.signal) opts.signal.removeEventListener('abort', onAbort);
    }
  }

  async function postChatWithRetry(config, messages, options, maxRetries) {
    const attempts = Math.max(0, maxRetries == null ? cfg.transientRetries : maxRetries);
    let lastError;
    for (let i = 0; i <= attempts; i++) {
      try {
        return await postChat(config, messages, options);
      } catch (e) {
        lastError = e;
        if (e && e.aborted) throw e;
        if (!(e && e.kind && isRetryable(e.kind)) || i === attempts) throw e;
        await new Promise((resolve) => setTimeout(resolve, 300));
      }
    }
    throw lastError;
  }

  async function testConnection(config) {
    const check = validate(config);
    if (!check.ok) return { ok: false, status: 0, detail: check.message };
    const base = check.base;
    const started = performance.now();
    try {
      const res = await fetch(base + '/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          ...(config.apiKey ? { Authorization: 'Bearer ' + config.apiKey } : {})
        },
        body: JSON.stringify(buildChatBody(config, [{ role: 'user', content: 'ping' }], false))
      });
      const latency = Math.round(performance.now() - started);
      if (!res.ok) {
        const body = await res.text().catch(() => '');
        return { ok: false, status: res.status, latencyMs: latency, detail: classifyError(res.status, body).message };
      }
      const json = await res.json().catch(() => null);
      if (!(json && json.choices && json.choices[0])) {
        return { ok: false, status: res.status, latencyMs: latency, detail: '返回格式缺少 choices，未通过格式校验。' };
      }
      return { ok: true, status: res.status, latencyMs: latency, detail: '连接成功，模型 ' + config.model + '，延迟 ' + latency + ' ms。' };
    } catch (e) {
      const latency = Math.round(performance.now() - started);
      return { ok: false, status: 0, latencyMs: latency, detail: classifyError(0, '', e).message };
    }
  }

  function enabledSources(sources) {
    return (sources || []).filter((s) => s && s.enabled && s.baseURL && s.model);
  }

  async function chatWithFallbacks(sources, messages, options) {
    const list = enabledSources(sources);
    const errors = [];
    for (const src of list) {
      try {
        const res = await postChatWithRetry(src, messages, options);
        return Object.assign({}, res, { sourceId: src.id });
      } catch (e) {
        if (e && e.aborted) throw e;
        errors.push({ id: src.id, kind: e && e.kind, message: e && e.message ? e.message : String(e) });
      }
    }
    const err = new Error(errors.length ? errors[errors.length - 1].message : '没有可用的内置远程服务，已使用本地引擎。');
    err.kind = 'no-source';
    err.errors = errors;
    throw err;
  }

  function builtInSource(config, modelOverride) {
    const svc = config && config.service;
    const base = normalizeBase(svc && svc.baseURL);
    if (!svc || !base) return null;
    const model = modelOverride || svc.model || '';
    return {
      id: 'builtin',
      label: svc.label || '内置服务',
      baseURL: base,
      model,
      apiKey: svc.apiKey || '',
      enabled: true,
      tested: !!model,
      ok: !!model
    };
  }

  window.NOVA.providers = {
    REQUEST_TIMEOUT_MS,
    ERROR_LABELS,
    classifyError,
    parseModels,
    parseSSELine,
    isRetryable,
    fetchModels,
    validateBase,
    validate,
    buildChatBody,
    testConnection,
    chat: postChat,
    chatWithRetry: postChatWithRetry,
    chatWithFallbacks,
    enabledSources,
    builtInSource
  };
})();

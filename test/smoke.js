/* Node smoke harness: offline brain, rules, agents, provider error paths, queue isolation,
   SDK ad bridge outcomes. Not a browser UI test. */
'use strict';
global.window = {};
require('../js/config.js');
require('../js/rules.js');
require('../js/agents.js');
require('../js/brain.js');
require('../js/queue.js');
require('../js/providers.js');
require('../js/sdk-bridge.js');
require('../js/app.js');

const brain = window.NOVA.brain;
const rules = window.NOVA.rules;
const agents = window.NOVA.agents;
const providers = window.NOVA.providers;
const queue = window.NOVA.queue;
const sdk = window.NOVA.sdk;
const config = window.NOVA_CONFIG;

let passed = 0, failed = 0;
function check(name, cond, detail) {
  if (cond) { passed++; console.log('PASS ' + name); }
  else { failed++; console.log('FAIL ' + name + ' :: ' + (detail || '')); }
}

(async () => {
  // 1. Brain: Chinese greeting
  const zh = await brain.reply({ text: '你好', history: [], memory: {}, signal: { aborted: false }, onChunk: () => {} });
  check('zh greeting returns text', !!zh.text && zh.lang === 'zh', zh.text);
  check('zh greeting has suggestions', Array.isArray(zh.suggestions) && zh.suggestions.length > 0);

  // 2. English fallback with honest offline boundary
  const en = await brain.reply({ text: 'Tell me about quantum entanglement', history: [], memory: {}, signal: { aborted: false }, onChunk: () => {} });
  check('en fallback returns text', !!en.text && en.lang === 'en');
  check('en fallback honest boundary', /local|offline|web search/i.test(en.text));

  // 3. Code topic structured reply
  const code = await brain.reply({ text: 'My JavaScript function throws an error, how do I debug it?', history: [], memory: {}, signal: { aborted: false }, onChunk: () => {} });
  check('code topic structured reply', /minimal|reproduction|error|stack/i.test(code.text));

  // 4. Name capture into memory
  const mem = {};
  await brain.reply({ text: '我叫小恒', history: [], memory: mem, signal: { aborted: false }, onChunk: () => {} });
  check('name captured in memory', mem.name === '小恒', JSON.stringify(mem));

  // 5. Abort mid-stream
  const ac = { aborted: false };
  let aborted = false;
  try {
    await brain.reply({ text: '你好，介绍一下能力', history: [], memory: {}, signal: ac, onChunk: () => { ac.aborted = true; } });
  } catch (e) { aborted = !!e.aborted; }
  check('abort propagates from signal', aborted);

  // 6. Follow-up references history
  const hist = [{ role: 'user', content: '我在做一个聊天应用' }, { role: 'assistant', content: '好的' }];
  const follow = await brain.reply({ text: '接下来呢？', history: hist, memory: {}, signal: { aborted: false }, onChunk: () => {} });
  check('follow-up references history', follow.text.includes('聊天应用') || follow.text.length > 40);

  // 7. Rules: ad reward adds messages and coins without mutating inputs
  const q0 = { date: '2026-12-20', used: 3, bonus: 2 };
  const w0 = { coins: 4 };
  const reward = rules.applyAdReward(q0, w0, config);
  check('ad reward adds messages and coins', reward.quota.bonus === 7 && reward.wallet.coins === 14);
  check('ad reward does not mutate inputs', q0.bonus === 2 && w0.coins === 4);

  // 8. Exchange guards insufficient balance, converts when sufficient
  const noEx = rules.exchangeForMessages({ bonus: 0 }, { coins: 3 }, config);
  check('exchange insufficient coins blocked', noEx.ok === false);
  const ex = rules.exchangeForMessages({ bonus: 1 }, { coins: 12 }, config);
  check('exchange sufficient converts', ex.ok === true && ex.quota.bonus === 6 && ex.wallet.coins === 2);

  // 9. Quota consume and remaining
  const fresh = rules.freshQuota(config.dailyFree);
  const c1 = rules.consume(fresh, config.dailyFree);
  check('first consume ok', c1.ok === true && c1.quota.used === 1);
  check('remaining decreases', rules.remaining(c1.quota, config.dailyFree) === config.dailyFree - 1);

  // 10. Agent registry: unique ids, valid statuses, default fallback, formatters
  const agentList = agents.list();
  const ids = new Set(agentList.map((a) => a.id));
  check('agent list has six unique ids', agentList.length === 6 && ids.size === 6, agentList.map((a) => a.id).join(','));
  check('agent statuses valid', agentList.every((a) => agents.STATUS.includes(a.status) && a.mode && a.prompt));
  check('agent get unknown falls back to default', agents.get('nope').id === agents.DEFAULT_ID);
  const summary = agents.formatSummary('第一段结论。第二段补充说明。');
  check('summary formatter emits bullets', summary.includes('## 内容摘要') && summary.includes('- '));
  const draft = agents.formatPromptDraft('整理会议纪要');
  check('prompt draft has required sections', /角色|任务目标|背景信息|约束条件|输出格式/.test(draft));
  const frame = agents.translateFrame('hello');
  check('translate frame non-empty with boundary note', frame.includes('翻译辅助') && frame.includes('本地引擎'));

  // 11. Provider parsing, body builder, validation, built-in source
  const models = providers.parseModels({ data: [{ id: 'm-a', name: 'Model A' }, { id: 'm-b' }] });
  check('parseModels reads data array', models.length === 2 && models[0].label === 'Model A' && models[1].label === 'm-b');
  check('parseModels rejects invalid input', providers.parseModels('nope').length === 0 && providers.parseModels(null).length === 0);
  const body = providers.buildChatBody({ model: 'selected-model' }, [{ role: 'user', content: 'hi' }], true);
  check('chat body uses selected model and preserves messages', body.model === 'selected-model' && body.stream === true && body.messages.length === 1);
  check('validate rejects missing base', providers.validateBase({ baseURL: '' }).ok === false);
  check('validate rejects missing model', providers.validate({ baseURL: 'https://x/v1', model: '' }).ok === false);
  check('no custom preset export', typeof providers.listPresets === 'undefined');
  const src = providers.builtInSource({ service: { label: '内置', baseURL: 'https://apihub.agnes-ai.com/v1', model: 'm1', apiKey: 'secret' } });
  check('builtInSource maps service fields', src && src.id === 'builtin' && src.model === 'm1' && src.apiKey === 'secret');
  check('builtInSource null without base', providers.builtInSource({ service: { baseURL: '' } }) === null);
  check('config service apiKey empty', config.service.apiKey === '');

  const c503 = providers.classifyError(503, 'upstream connect error');
  check('503 classified as server rather than CORS', c503.kind === 'server' && c503.kind !== 'cors-blocked' && /503/.test(c503.message));
  const c401 = providers.classifyError(401, 'unauthorized');
  check('401 classified as auth', c401.kind === 'auth' && c401.label === providers.ERROR_LABELS.auth);
  const c429 = providers.classifyError(429, 'rate limit');
  check('429 classified as rate', c429.kind === 'rate' && c429.label === providers.ERROR_LABELS.rate);
  const corsErr = providers.classifyError(0, '', new Error('Blocked by CORS policy: Access-Control-Allow-Origin missing'));
  check('explicit CORS message classified as cors-blocked', corsErr.kind === 'cors-blocked');
  const netErr = providers.classifyError(0, '', new Error('Failed to fetch'));
  check('generic fetch failure classified as network', netErr.kind === 'network' && netErr.kind !== 'cors-blocked');

  // 12. Provider: missing config and unreachable host fail cleanly
  const bad = await providers.testConnection({ baseURL: '', model: '', apiKey: '' });
  check('provider missing config fails cleanly', bad.ok === false && bad.status === 0);
  const unreachable = await providers.testConnection({ baseURL: 'https://127.0.0.1:9', model: 'x', apiKey: 'k' });
  check('provider unreachable host fails cleanly', unreachable.ok === false);

  // 13. fetchModels mocks: success, 401, network, CORS
  const originalFetch = global.fetch;
  global.fetch = async () => ({ ok: true, status: 200, json: async () => ({ data: [{ id: 'm1' }, { id: 'm2' }] }) });
  const okModels = await providers.fetchModels({ baseURL: 'https://x/v1', apiKey: 'k' });
  check('fetchModels parses success list', okModels.ok === true && okModels.models.length === 2);

  global.fetch = async () => ({ ok: false, status: 401, text: async () => 'unauthorized' });
  const authFail = await providers.fetchModels({ baseURL: 'https://x/v1', apiKey: 'k' });
  check('fetchModels 401 reported as failure', authFail.ok === false && authFail.status === 401);

  global.fetch = async () => { throw new Error('network down'); };
  const netFail = await providers.fetchModels({ baseURL: 'https://x/v1', apiKey: 'k' });
  check('fetchModels network failure reported', netFail.ok === false && netFail.status === 0 && /跨域|CORS|网络/.test(netFail.detail));

  global.fetch = async () => { throw new Error('Blocked by CORS policy: Access-Control-Allow-Origin missing'); };
  const corsFail = await providers.fetchModels({ baseURL: 'https://x/v1', apiKey: 'k' });
  check('fetchModels CORS block classified distinctly', corsFail.ok === false && /CORS|跨域/.test(corsFail.detail));

  global.fetch = async () => ({ ok: false, status: 503, text: async () => 'upstream connect error or timeout' });
  const models503 = await providers.fetchModels({ baseURL: 'https://x/v1', apiKey: 'k' });
  check('fetchModels 503 returns server kind, status and failure time', models503.ok === false && models503.kind === 'server' && models503.status === 503 && typeof models503.failedAt === 'number');

  global.fetch = originalFetch;

  // App-level cache retention: failing refresh keeps prior models and selection, marks cached.
  const AppCtor = window.NOVA.App;
  const cacheApp = new AppCtor();
  cacheApp.state.remoteModels = [{ id: 'm1', label: 'Model 1' }];
  cacheApp.state.modelId = 'm1';
  global.fetch = async () => ({ ok: false, status: 503, text: async () => 'upstream connect error or timeout' });
  await cacheApp.refreshModels();
  check('cached models and selection retained after failed refresh', cacheApp.state.remoteModels.length === 1 && cacheApp.state.modelId === 'm1');
  check('failed refresh marks offline cache and server error', cacheApp.state.modelsCached === true && cacheApp.state.modelError && cacheApp.state.modelError.kind === 'server');
  const savedTestKey = config.service.apiKey;
  config.service.apiKey = 'k';
  const cachedSource = cacheApp.modelSource();
  check('remote state reports cached model unavailable', /离线缓存/.test(cacheApp.remoteModelState(cachedSource)));
  config.service.apiKey = savedTestKey;
  global.fetch = originalFetch;

  // 13b. SSE parsing, request body order, retry eligibility, retry wrapper and model override
  function makeStream(lines) {
    const parts = lines.map((l) => new TextEncoder().encode(l + '\n'));
    let i = 0;
    return {
      ok: true,
      status: 200,
      body: { getReader: () => ({ read: async () => (i < parts.length ? { value: parts[i++], done: false } : { done: true }) }) }
    };
  }
  const streamCfg = { baseURL: 'https://x/v1', model: 'm-stream', apiKey: 'k' };
  check('SSE data line extracts delta', providers.parseSSELine('data: {"choices":[{"delta":{"content":"你"}}]}').content === '你');
  check('SSE [DONE] flag', providers.parseSSELine('data: [DONE]').done === true);
  check('SSE skips blank and malformed JSON', providers.parseSSELine('').skip === true && providers.parseSSELine('data: {bad').skip === true);
  check('retryable kinds split correctly', providers.isRetryable('server') && providers.isRetryable('rate') && providers.isRetryable('network') &&
    !providers.isRetryable('auth') && !providers.isRetryable('forbidden') && !providers.isRetryable('cors-blocked'));
  check('builtInSource model override wins', providers.builtInSource({ service: { baseURL: 'https://x/v1', model: 'cfg-m', apiKey: 'k' } }, 'override-m').model === 'override-m');

  const streamMessages = [{ role: 'system', content: 'r' }, { role: 'user', content: 'u' }];
  let capturedBody = null;
  global.fetch = async (url, init) => {
    capturedBody = JSON.parse(init.body);
    return makeStream([
      'data: {"choices":[{"delta":{"content":"a"}}]}',
      'data: {"choices":[{"delta":{"content":"b"}}]}',
      'data: [DONE]'
    ]);
  };
  const chunks = [];
  const streamRes = await providers.chat(streamCfg, streamMessages, { onChunk: (c) => chunks.push(c) });
  check('stream chunks assembled into full text', streamRes.text === 'ab' && chunks.length === 2);
  check('request body keeps selected model and message order', capturedBody.model === 'm-stream' &&
    capturedBody.messages.map((m) => m.role).join(',') === 'system,user' && capturedBody.stream === true);

  let transientAttempts = 0;
  global.fetch = async () => {
    transientAttempts++;
    if (transientAttempts === 1) return { ok: false, status: 503, text: async () => 'upstream reset' };
    return makeStream(['data: {"choices":[{"delta":{"content":"ok"}}]}', 'data: [DONE]']);
  };
  const retryRes = await providers.chatWithRetry(streamCfg, [{ role: 'user', content: 'hi' }], {}, 1);
  check('transient 503 retried once then succeeds', transientAttempts === 2 && retryRes.text === 'ok');

  let authAttempts = 0;
  global.fetch = async () => { authAttempts++; return { ok: false, status: 401, text: async () => 'unauthorized' }; };
  let authErr = null;
  try { await providers.chatWithRetry(streamCfg, streamMessages, {}, 1); } catch (e) { authErr = e; }
  check('401 is not retried', authAttempts === 1 && authErr && authErr.kind === 'auth');

  let abortAttempts = 0;
  global.fetch = async () => { abortAttempts++; throw { aborted: true, kind: 'abort', message: 'aborted' }; };
  let abortErr = null;
  try { await providers.chatWithRetry(streamCfg, streamMessages, {}, 1); } catch (e) { abortErr = e; }
  check('aborted request is not retried', abortAttempts === 1 && abortErr && abortErr.aborted);
  global.fetch = originalFetch;

  // 14. Queue: bounded runtime, no fake OS thread count
  const rt = queue.describeRuntime(typeof navigator !== 'undefined' ? navigator : {});
  check('runtime reports bounded concurrency', rt.maxConcurrency >= 1 && rt.maxConcurrency <= queue.DEFAULT_MAX, JSON.stringify(rt));
  check('runtime declares no backend thread pool', /none/.test(rt.backend) && /Worker/.test(rt.threadModel));
  check('runtime does not claim fixed OS thread count', !/32\s*(os )?threads/i.test(JSON.stringify(rt)));

  const q1 = new queue.TaskQueue({ maxConcurrency: 2 });
  check('queue bound matches requested limit', q1.maxConcurrency === 2);
  let activeNow = 0, maxRunning = 0;
  const slowTask = (delay, value) => async (ctx, signal) => {
    activeNow += 1;
    maxRunning = Math.max(maxRunning, activeNow);
    await new Promise((r) => setTimeout(r, delay));
    activeNow -= 1;
    if (signal.aborted) throw Object.assign(new Error('canceled'), { canceled: true });
    ctx.value = value;
    return value;
  };
  const q1Tasks = [];
  for (let i = 0; i < 6; i++) q1Tasks.push(q1.enqueue({ label: 't' + i, run: slowTask(25, 'v' + i) }));
  await q1.allSettled();
  check('parallelism never exceeds bound', maxRunning <= 2, 'max=' + maxRunning);
  check('all bounded tasks finished with own results', q1Tasks.every((t) => t.status === 'done' && t.result === t.context.value));

  // 15. Error isolation: failing task does not touch siblings
  const q2 = new queue.TaskQueue({ maxConcurrency: 1 });
  const okA = q2.enqueue({ label: 'ok-a', run: async () => 'a' });
  const badTask = q2.enqueue({ label: 'bad', run: async () => { throw new Error('boom'); } });
  const okB = q2.enqueue({ label: 'ok-b', run: async () => 'b' });
  await q2.allSettled();
  check('error isolated: first task still done', okA.status === 'done' && okA.result === 'a');
  check('error isolated: failing task marked failed', badTask.status === 'failed' && /boom/.test(badTask.error));
  check('error isolated: later task still done', okB.status === 'done' && okB.result === 'b');

  // 16. Cancel queued and running tasks
  const q3 = new queue.TaskQueue({ maxConcurrency: 1 });
  const blocker = q3.enqueue({ run: async (ctx, signal) => new Promise((res) => {
    const timer = setTimeout(res, 200);
    signal.addEventListener('abort', () => { clearTimeout(timer); res(); });
  }) });
  const queuedTask = q3.enqueue({ label: 'queued', run: async () => 'y' });
  await new Promise((r) => setTimeout(r, 10));
  const cancelQueued = q3.cancel(queuedTask.id);
  check('cancel queued task returns true and marks canceled', cancelQueued && queuedTask.status === 'canceled');
  blocker.controller.abort();
  await q3.allSettled();

  const q4 = new queue.TaskQueue({ maxConcurrency: 1 });
  const runningTask = q4.enqueue({ label: 'running', run: async (ctx, signal) => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(Object.assign(new Error('canceled'), { canceled: true })), 80);
    signal.addEventListener('abort', () => { clearTimeout(timer); reject(Object.assign(new Error('canceled'), { canceled: true })); });
  }) });
  await new Promise((r) => setTimeout(r, 10));
  q4.cancel(runningTask.id);
  await q4.allSettled();
  check('cancel running task aborts and marks canceled', runningTask.status === 'canceled');

  // 17. Dedupe, cleanup, context isolation
  const q5 = new queue.TaskQueue();
  const d1 = q5.enqueue({ key: 'dup', label: 'd', run: async () => 1 });
  const d2 = q5.enqueue({ key: 'dup', label: 'd', run: async () => 2 });
  check('duplicate key returns existing task, no second enqueue', d1 === d2);
  await q5.allSettled();

  const q6 = new queue.TaskQueue();
  q6.enqueue({ run: async () => 1 });
  await q6.allSettled();
  q6.clearFinished();
  check('clearFinished removes only finished tasks', q6.list().length === 0);

  const q7 = new queue.TaskQueue();
  const iso1 = q7.enqueue({ input: { n: 1 }, run: async (ctx) => { ctx.n = 11; return ctx.n; } });
  const iso2 = q7.enqueue({ input: { n: 2 }, run: async (ctx) => { ctx.n = 22; return ctx.n; } });
  await q7.allSettled();
  check('task contexts do not pollute each other', iso1.context !== iso2.context && iso1.context.n === 11 && iso2.context.n === 22);

  // 18. SDK ad bridge outcomes
  window.Builda = null;
  check('ad unsupported without host', sdk.ad.supported() === false);
  const unsup = await sdk.ad.showRewarded(config.adPosId);
  check('ad unsupported outcome', unsup.outcome === 'unsupported');

  window.Builda = { ad: { showRewardAd: async () => ({ ok: true, data: { success: true, transId: 't1' } }) } };
  check('ad supported with host', sdk.ad.supported() === true);
  const earned = await sdk.ad.showRewarded(config.adPosId);
  check('ad earned outcome', earned.outcome === 'earned' && earned.transId === 't1');

  window.Builda = { ad: { showRewardAd: async () => ({ ok: true, data: { success: false, transId: '' } }) } };
  const skipped = await sdk.ad.showRewarded(config.adPosId);
  check('ad skipped outcome', skipped.outcome === 'skipped');

  window.Builda = { ad: { showRewardAd: async () => ({ ok: false, error: { code: 'BUSY', message: 'in progress' } }) } };
  const busy = await sdk.ad.showRewarded(config.adPosId);
  check('ad busy outcome', busy.outcome === 'busy');

  window.Builda = { ad: { showRewardAd: async () => { throw new Error('host down'); } } };
  const failedAd = await sdk.ad.showRewarded(config.adPosId);
  check('ad failed outcome', failedAd.outcome === 'failed');

  window.Builda = { ad: { showRewardAd: () => new Promise(() => {}) } };
  const timedOut = await sdk.ad.showRewarded(config.adPosId, { timeoutMs: 150 });
  check('ad timeout outcome', timedOut.outcome === 'timeout');

  window.Builda = null;

  console.log('\nResult: ' + passed + ' passed, ' + failed + ' failed');
  process.exit(failed ? 1 : 0);
})();

/* Headless Chromium check for the static dist bundle: element wiring, cached model
   retention after a mocked 503, fallback message, DOM secret absence and JS errors.
   Playwright is a local test dependency; this script is not part of the runtime bundle. */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..', 'dist');
const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8'
};

function serveFile(req, res) {
  const urlPath = decodeURIComponent(req.url.split('?')[0]);
  const rel = urlPath === '/' ? 'index.html' : urlPath.slice(1);
  const file = path.join(root, rel);
  if (!file.startsWith(root)) {
    res.writeHead(403);
    res.end();
    return;
  }
  fs.readFile(file, (err, data) => {
    if (err) {
      res.writeHead(404);
      res.end('not found');
      return;
    }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream' });
    res.end(data);
  });
}

const server = http.createServer(serveFile);

async function main() {
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const port = server.address().port;
  const browser = await chromium.launch({
    headless: true,
    executablePath: process.env.CHROMIUM_PATH || '/usr/local/bin/chromium'
  });
  const page = await browser.newPage({ viewport: { width: 390, height: 844 } });
  const jsErrors = [];

  page.on('pageerror', (err) => jsErrors.push(String(err && err.message || err)));
  page.on('console', (msg) => {
    const text = msg.text();
    if (/Uncaught|TypeError|ReferenceError|SyntaxError/.test(text)) jsErrors.push(text);
  });

  await page.addInitScript(() => {
    localStorage.setItem('nova.settings', JSON.stringify({ modelId: 'm1' }));
    localStorage.setItem('nova.model-cache', JSON.stringify({
      models: [{ id: 'm1', label: 'Model 1' }],
      modelId: 'm1',
      cached: true,
      error: null
    }));
  });

  await page.route('**/v1/models', (route) => route.fulfill({
    status: 503,
    contentType: 'text/plain; charset=utf-8',
    body: 'upstream connect error or disconnect/reset before headers. reset reason: connection timeout'
  }));
  await page.route('**/v1/chat/completions', (route) => route.fulfill({
    status: 503,
    contentType: 'text/plain; charset=utf-8',
    body: 'upstream connect error or disconnect/reset before headers. reset reason: connection timeout'
  }));

  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => document.querySelector('#model-select option'));

  const requiredIds = [
    'view-chat', 'view-agents', 'view-tasks', 'view-wallet',
    'nav-chat', 'nav-agents', 'nav-tasks', 'nav-wallet',
    'message-list', 'message-input', 'send-btn', 'status-line',
    'model-select', 'model-refresh', 'model-status',
    'agent-list', 'agent-detail', 'service-status',
    'task-list', 'task-runtime', 'task-clear', 'run-task-btn',
    'quota-chip', 'wallet-coins', 'ad-btn', 'exchange-btn',
    'check-list', 'system-info'
  ];
  const missing = [];
  for (const id of requiredIds) {
    if (!(await page.$('#' + id))) missing.push(id);
  }

  const agentCards = await page.$$eval('.agent-card', (nodes) => nodes.length);
  const passwordInputs = await page.$$eval('input[type=password]', (nodes) => nodes.length);
  const option = await page.$eval('#model-select option', (node) => ({ value: node.value, text: node.textContent }));
  const cached = await page.$eval('#model-select', (node) => node.dataset.cached);
  const statusText = await page.$eval('#model-status', (node) => node.textContent);
  const bodyText = await page.$eval('body', (node) => node.innerHTML);

  await page.fill('#message-input', '你好');
  await page.click('#send-btn');
  await page.waitForFunction(() => {
    const bubbles = document.querySelectorAll('.msg.assistant .bubble');
    return bubbles.length > 0 && bubbles[bubbles.length - 1].textContent.length > 0;
  });
  const assistantText = await page.$eval('.msg.assistant:last-child .bubble', (node) => node.textContent);
  const list = await page.$eval('#message-list', (node) => ({
    scrollTop: node.scrollTop,
    scrollHeight: node.scrollHeight,
    clientHeight: node.clientHeight
  }));

  const result = {
    missing,
    agentCards,
    passwordInputs,
    option,
    cached,
    statusText,
    assistantText,
    list,
    jsErrors,
    secretInDom: /\bsk-[A-Za-z0-9]{20,}/.test(bodyText)
  };

  await browser.close();
  server.close();

  const checks = [
    ['all required controls exist', missing.length === 0],
    ['six agent cards render', agentCards === 6],
    ['no password input', passwordInputs === 0],
    ['cached model option retained after 503', option.value === 'm1' && option.text.includes('离线缓存')],
    ['cached flag retained', cached === 'true'],
    ['status shows server error and failure time', /5xx 服务不可用/.test(statusText) && /最后失败/.test(statusText)],
    ['fallback message records remote reason', assistantText.startsWith('【远程不可用】')],
    ['message list can scroll and tracks height', list.scrollHeight >= list.clientHeight && list.scrollTop >= 0],
    ['no runtime secret in DOM', result.secretInDom === false],
    ['no application JS errors', jsErrors.length === 0]
  ];

  const failed = checks.filter(([, ok]) => !ok);
  console.log(JSON.stringify({ result, checks }, null, 2));
  if (failed.length) {
    console.error('FAILED checks: ' + failed.map(([name]) => name).join('; '));
    process.exit(1);
  }
  console.log('HEADLESS_OK');
}

main().catch((err) => {
  console.error(err);
  server.close();
  process.exit(1);
});

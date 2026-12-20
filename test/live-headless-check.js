/* Live headless Chromium check against the real mirror: model dropdown count and a
   remote SSE assistant reply. The local key stays in dist/js/config.local.js and is not
   printed. This script is a test dependency and is not part of the runtime bundle. */
'use strict';

const http = require('http');
const fs = require('fs');
const path = require('path');
const { chromium } = require('playwright');

const root = path.join(__dirname, '..', 'dist');
const expectedModels = Number(process.env.EXPECTED_MODEL_COUNT || 11);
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

  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'networkidle' });
  await page.waitForFunction(() => {
    const app = window.NOVA && window.NOVA.app;
    return app && app.state.remoteModels.length > 0;
  }, { timeout: 20000 });

  const modelState = await page.evaluate(() => {
    const app = window.NOVA.app;
    return {
      modelCount: app.state.remoteModels.length,
      optionCount: document.querySelectorAll('#model-select option').length,
      cached: app.state.modelsCached,
      hasError: !!app.state.modelError,
      selectedModel: app.state.modelId,
      status: document.querySelector('#model-status').textContent
    };
  });

  await page.fill('#message-input', '你好');
  await page.click('#send-btn');
  await page.waitForFunction(() => {
    const app = window.NOVA.app;
    const last = app.state.messages[app.state.messages.length - 1];
    return last && last.role === 'assistant' && last.source === 'remote' && last.content.length > 0;
  }, { timeout: 20000 });

  const finalState = await page.evaluate(() => {
    const app = window.NOVA.app;
    const last = app.state.messages[app.state.messages.length - 1];
    return {
      source: last.source,
      contentLength: last.content.length,
      modelCount: app.state.remoteModels.length,
      hasError: !!app.state.modelError
    };
  });
  const bodyText = await page.$eval('body', (node) => node.innerHTML);

  const result = {
    modelState,
    finalState,
    jsErrors,
    secretInDom: /\bsk-[A-Za-z0-9]{20,}/.test(bodyText)
  };

  await browser.close();
  server.close();

  const checks = [
    ['model dropdown loads expected mirror model count', modelState.optionCount === expectedModels && modelState.modelCount === expectedModels],
    ['remote model state has no cached fallback error', !modelState.hasError && modelState.cached === false],
    ['assistant reply comes from remote SSE', finalState.source === 'remote' && finalState.contentLength > 0],
    ['remote model list remains available after chat', finalState.modelCount === expectedModels && !finalState.hasError],
    ['no runtime secret in DOM', result.secretInDom === false],
    ['no application JS errors', jsErrors.length === 0]
  ];

  const failed = checks.filter(([, ok]) => !ok);
  console.log(JSON.stringify({ result, checks }, null, 2));
  if (failed.length) {
    console.error('FAILED checks: ' + failed.map(([name]) => name).join('; '));
    process.exit(1);
  }
  console.log('LIVE_HEADLESS_OK');
}

main().catch((err) => {
  console.error(err);
  server.close();
  process.exit(1);
});

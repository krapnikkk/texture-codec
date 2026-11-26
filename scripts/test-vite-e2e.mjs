import { execFileSync, spawn } from 'node:child_process';
import fs from 'node:fs/promises';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const viteAppDir = path.join(root, 'examples', 'vite-app');
const isWin = process.platform === 'win32';
const pnpmCmd = isWin ? 'pnpm.cmd' : 'pnpm';

function delay(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.unref();
    server.on('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const addr = server.address();
      const port = typeof addr === 'object' && addr ? addr.port : 0;
      server.close(() => resolve(port));
    });
  });
}

async function findBrowserExecutable() {
  const candidates = [
    process.env.CHROME_PATH,
    'C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe',
    'C:\\Program Files\\Microsoft\\Edge\\Application\\msedge.exe',
    'C:\\Program Files (x86)\\Microsoft\\Edge\\Application\\msedge.exe',
    '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
    '/usr/bin/google-chrome',
    '/usr/bin/google-chrome-stable',
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
  ].filter(Boolean);

  for (const candidate of candidates) {
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      // Try next browser binary.
    }
  }
  throw new Error('Chrome, Chromium, or Edge is required for Vite Module Worker E2E (set CHROME_PATH if installed elsewhere)');
}

async function waitForHttpReady(url, timeoutMs = 30_000) {
  const deadline = Date.now() + timeoutMs;
  while (Date.now() < deadline) {
    try {
      const res = await fetch(url);
      if (res.ok) return;
    } catch {
      // Server still booting.
    }
    await delay(150);
  }
  throw new Error(`Timed out waiting for Vite server at ${url}`);
}

async function connectWebSocket(url) {
  const socket = new WebSocket(url);
  await new Promise((resolve, reject) => {
    socket.addEventListener('open', resolve, { once: true });
    socket.addEventListener('error', () => reject(new Error(`CDP WebSocket failed: ${url}`)), { once: true });
  });
  return socket;
}

function createCdpClient(socket) {
  let nextId = 1;
  const pending = new Map();
  const exceptions = [];
  const consoleErrors = [];

  socket.addEventListener('message', (event) => {
    const message = JSON.parse(String(event.data));
    if (message.method === 'Runtime.exceptionThrown') {
      const desc =
        message.params?.exceptionDetails?.exception?.description ||
        message.params?.exceptionDetails?.text ||
        'Unknown runtime exception';
      exceptions.push(desc);
      return;
    }
    if (message.method === 'Runtime.consoleAPICalled' && message.params?.type === 'error') {
      const text = (message.params.args || []).map((arg) => arg.value ?? arg.description ?? '').join(' ');
      consoleErrors.push(text);
      return;
    }
    if (!message.id) return;
    const request = pending.get(message.id);
    if (!request) return;
    pending.delete(message.id);
    if (message.error) {
      request.reject(new Error(message.error.message));
    } else {
      request.resolve(message.result);
    }
  });

  const send = (method, params = {}) =>
    new Promise((resolve, reject) => {
      const id = nextId;
      nextId += 1;
      pending.set(id, { resolve, reject });
      socket.send(JSON.stringify({ id, method, params }));
    });

  return { send, exceptions, consoleErrors };
}

function killProcessTree(child) {
  if (!child || child.exitCode !== null) return;
  if (isWin && child.pid) {
    try {
      execFileSync('taskkill', ['/pid', String(child.pid), '/t', '/f'], { stdio: 'ignore' });
      return;
    } catch {
      // Fall through to standard kill.
    }
  }
  child.kill('SIGTERM');
}

async function runBrowserAgainstUrl(browserExecutable, url, label) {
  const tempProfile = await fs.mkdtemp(path.join(os.tmpdir(), `tco-vite-${label}-`));
  let stderr = '';
  let browser;
  try {
    let resolveDevTools;
    let rejectDevTools;
    const devToolsEndpoint = new Promise((resolve, reject) => {
      resolveDevTools = resolve;
      rejectDevTools = reject;
    });

    browser = spawn(
      browserExecutable,
      [
        '--headless=new',
        '--disable-gpu',
        '--no-sandbox',
        '--no-first-run',
        '--no-default-browser-check',
        `--user-data-dir=${tempProfile}`,
        '--remote-debugging-port=0',
        url,
      ],
      { stdio: ['ignore', 'ignore', 'pipe'] }
    );
    browser.stderr.setEncoding('utf8');
    browser.stderr.on('data', (chunk) => {
      stderr += chunk;
      const match = stderr.match(/DevTools listening on (ws:\/\/[^\s]+)/);
      if (match) resolveDevTools(match[1]);
    });
    browser.once('error', rejectDevTools);
    browser.once('exit', (code) => {
      if (code !== null && code !== 0) {
        rejectDevTools(new Error(`Headless browser exited early (${code})\n${stderr}`));
      }
    });

    const timeout = setTimeout(
      () => rejectDevTools(new Error(`Timed out waiting for CDP endpoint (${label})`)),
      30_000
    );
    const wsUrl = await devToolsEndpoint;
    clearTimeout(timeout);

    const devToolsOrigin = `http://${new URL(wsUrl).host}`;
    let pageTarget;
    for (let attempt = 0; attempt < 60 && !pageTarget; attempt += 1) {
      const targets = await fetch(`${devToolsOrigin}/json/list`).then((r) => r.json());
      pageTarget = targets.find((t) => t.type === 'page' && t.url.startsWith(url));
      if (!pageTarget) await delay(100);
    }
    if (!pageTarget?.webSocketDebuggerUrl) {
      throw new Error(`Unable to find page target for ${url}\n${stderr}`);
    }

    const pageSocket = await connectWebSocket(pageTarget.webSocketDebuggerUrl);
    const { send, exceptions, consoleErrors } = createCdpClient(pageSocket);
    await send('Runtime.enable');

    let e2eResult = null;
    for (let attempt = 0; attempt < 600; attempt += 1) {
      const evaluation = await send('Runtime.evaluate', {
        expression: 'window.__TCO_E2E_RESULT__ || null',
        returnByValue: true,
      });
      if (evaluation.result?.value) {
        e2eResult = evaluation.result.value;
        break;
      }
      await delay(100);
    }

    pageSocket.close();
    killProcessTree(browser);
    await delay(200);

    if (!e2eResult) {
      throw new Error(
        `Vite ${label} timed out waiting for __TCO_E2E_RESULT__. Exceptions=${JSON.stringify(exceptions)} ConsoleErrors=${JSON.stringify(consoleErrors)}`
      );
    }
    if (!e2eResult.ok) {
      throw new Error(`Vite ${label} E2E failed: ${e2eResult.error}`);
    }
    if (exceptions.length > 0 || consoleErrors.length > 0) {
      throw new Error(
        `Vite ${label} reported runtime/console errors: exceptions=${JSON.stringify(exceptions)} consoleErrors=${JSON.stringify(consoleErrors)}`
      );
    }
    console.log(
      `[PASS] Vite ${label} browser Worker E2E (${e2eResult.cases.length} containers + compare + cancel in ${e2eResult.durationMs} ms)`
    );
    for (const c of e2eResult.cases) {
      console.log(`       - ${c.container.padEnd(4)}: ${c.encodedBytes} B, PSNR ${c.psnrRgb} dB, SSIM ${c.ssim}`);
    }
  } finally {
    killProcessTree(browser);
    await fs.rm(tempProfile, { recursive: true, force: true, maxRetries: 5, retryDelay: 150 });
  }
}

async function runViteMode(browserExecutable, mode, args) {
  const port = await getFreePort();
  const url = `http://127.0.0.1:${port}/`;
  let serverLog = '';
  const server = spawn(pnpmCmd, ['exec', 'vite', ...args, '--host', '127.0.0.1', '--port', String(port), '--strictPort'], {
    cwd: viteAppDir,
    shell: isWin,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  server.stdout.setEncoding('utf8');
  server.stderr.setEncoding('utf8');
  server.stdout.on('data', (chunk) => { serverLog += chunk; });
  server.stderr.on('data', (chunk) => { serverLog += chunk; });

  try {
    await waitForHttpReady(url, 30_000);
    await runBrowserAgainstUrl(browserExecutable, url, mode);
  } catch (error) {
    console.error(`--- Vite ${mode} server output ---\n${serverLog}`);
    throw error;
  } finally {
    killProcessTree(server);
  }
}

async function main() {
  // 1. Real Vite production build check
  console.log('Running Vite production build (examples/vite-app)...');
  const buildOut = execFileSync(pnpmCmd, ['exec', 'vite', 'build'], {
    cwd: viteAppDir,
    encoding: 'utf8',
    shell: isWin,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  console.log(buildOut.trim());

  const assetsDir = path.join(viteAppDir, 'dist', 'assets');
  const emittedFiles = await fs.readdir(assetsDir);
  const wasmFiles = emittedFiles.filter((file) => file.endsWith('.wasm'));
  const jsFiles = emittedFiles.filter((file) => file.endsWith('.js'));
  if (wasmFiles.length < 5) {
    throw new Error(`Expected Vite build to emit WASM assets in dist/assets, found only ${wasmFiles.length}: ${wasmFiles.join(', ')}`);
  }
  console.log(`[PASS] Vite production build emitted ${wasmFiles.length} .wasm assets and ${jsFiles.length} .js chunks`);

  // 2. Real Headless Chrome/Edge E2E against BOTH `vite dev` AND `vite preview` (built bundle)
  const browserExecutable = await findBrowserExecutable();
  console.log(`Using browser: ${browserExecutable}`);

  await runViteMode(browserExecutable, 'dev', []);
  await runViteMode(browserExecutable, 'preview', ['preview']);

  console.log('\nVite build + Dev/Preview Module Worker browser E2E PASSED.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

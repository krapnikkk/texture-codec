import { execFileSync, spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import http from 'node:http';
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

async function connectRfc6455WebSocket(url) {
  const parsed = new URL(url);
  const key = crypto.randomBytes(16).toString('base64');
  const listeners = new Map([['message', new Set()], ['error', new Set()], ['close', new Set()]]);

  const socket = await new Promise((resolve, reject) => {
    const req = http.request({
      host: parsed.hostname,
      port: Number(parsed.port || 80),
      path: `${parsed.pathname}${parsed.search}`,
      headers: {
        Connection: 'Upgrade',
        Upgrade: 'websocket',
        'Sec-WebSocket-Version': '13',
        'Sec-WebSocket-Key': key,
      },
    });
    req.once('upgrade', (_res, netSocket, head) => {
      if (head.length > 0) netSocket.unshift(head);
      resolve(netSocket);
    });
    req.once('error', (err) => reject(err));
    req.end();
  });

  let buffer = Buffer.alloc(0);
  let fragments = [];
  socket.on('data', (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 2) {
      const byte0 = buffer[0];
      const byte1 = buffer[1];
      const fin = (byte0 & 0x80) !== 0;
      const opcode = byte0 & 0x0f;
      const masked = (byte1 & 0x80) !== 0;
      let length = byte1 & 0x7f;
      let offset = 2;

      if (length === 126) {
        if (buffer.length < offset + 2) return;
        length = buffer.readUInt16BE(offset);
        offset += 2;
      } else if (length === 127) {
        if (buffer.length < offset + 8) return;
        length = Number(buffer.readBigUInt64BE(offset));
        offset += 8;
      }

      const maskLen = masked ? 4 : 0;
      if (buffer.length < offset + maskLen + length) return;

      const mask = masked ? buffer.subarray(offset, offset + 4) : null;
      offset += maskLen;
      const payload = Buffer.from(buffer.subarray(offset, offset + length));
      buffer = buffer.subarray(offset + length);
      if (mask) {
        for (let i = 0; i < payload.length; i += 1) {
          payload[i] ^= mask[i & 3];
        }
      }

      if (opcode === 0x8) {
        socket.end();
        return;
      }
      if (opcode === 0x9) {
        // Respond to ping with masked pong
        const pongHeader = Buffer.alloc(6);
        pongHeader[0] = 0x8a;
        pongHeader[1] = 0x80 | (payload.length & 0x7f);
        const m = crypto.randomBytes(4);
        m.copy(pongHeader, 2);
        const maskedPong = Buffer.from(payload);
        for (let i = 0; i < maskedPong.length; i += 1) maskedPong[i] ^= m[i & 3];
        if (payload.length <= 125) socket.write(Buffer.concat([pongHeader, maskedPong]));
        continue;
      }
      if (opcode === 0x1 || opcode === 0x0) {
        fragments.push(payload);
        if (fin) {
          const text = Buffer.concat(fragments).toString('utf8');
          fragments = [];
          for (const fn of listeners.get('message')) fn({ data: text });
        }
      }
    }
  });
  socket.on('error', (err) => {
    for (const fn of listeners.get('error')) fn(err);
  });

  return {
    addEventListener(type, fn) {
      listeners.get(type)?.add(fn);
    },
    send(text) {
      const payload = Buffer.from(String(text), 'utf8');
      const mask = crypto.randomBytes(4);
      let header;
      if (payload.length < 126) {
        header = Buffer.alloc(6);
        header[0] = 0x81;
        header[1] = 0x80 | payload.length;
        mask.copy(header, 2);
      } else if (payload.length < 65536) {
        header = Buffer.alloc(8);
        header[0] = 0x81;
        header[1] = 0x80 | 126;
        header.writeUInt16BE(payload.length, 2);
        mask.copy(header, 4);
      } else {
        header = Buffer.alloc(14);
        header[0] = 0x81;
        header[1] = 0x80 | 127;
        header.writeBigUInt64BE(BigInt(payload.length), 2);
        mask.copy(header, 10);
      }
      for (let i = 0; i < payload.length; i += 1) {
        payload[i] ^= mask[i & 3];
      }
      socket.write(Buffer.concat([header, payload]));
    },
    close() {
      socket.end();
    },
  };
}

async function connectWebSocket(url) {
  const forceFallback = process.argv.includes('--force-rfc6455');
  if (!forceFallback && typeof globalThis.WebSocket === 'function') {
    const socket = new globalThis.WebSocket(url);
    await new Promise((resolve, reject) => {
      socket.addEventListener('open', resolve, { once: true });
      socket.addEventListener('error', () => reject(new Error(`CDP WebSocket failed: ${url}`)), { once: true });
    });
    return socket;
  }
  return connectRfc6455WebSocket(url);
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

async function runBrowserAgainstUrl(
  browserExecutable,
  url,
  label,
  { verifyStrictCsp = false } = {}
) {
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
    if (verifyStrictCsp && e2eResult.dynamicEvalBlocked !== true) {
      throw new Error(`Vite ${label} strict CSP check failed: new Function() was not blocked by CSP`);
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

const STRICT_CSP_HEADER =
  "default-src 'self'; script-src 'self' 'wasm-unsafe-eval'; worker-src 'self' blob:";

const STATIC_MIME_TYPES = new Map([
  ['.html', 'text/html; charset=utf-8'],
  ['.js', 'text/javascript; charset=utf-8'],
  ['.mjs', 'text/javascript; charset=utf-8'],
  ['.wasm', 'application/wasm'],
  ['.css', 'text/css; charset=utf-8'],
  ['.json', 'application/json; charset=utf-8'],
  ['.map', 'application/json; charset=utf-8'],
  ['.svg', 'image/svg+xml'],
  ['.png', 'image/png'],
]);

async function runStrictCspDistMode(browserExecutable) {
  const distDir = path.resolve(viteAppDir, 'dist');
  const port = await getFreePort();
  const origin = `http://127.0.0.1:${port}`;
  const url = `${origin}/?strictCsp=1`;
  let servedWasmCount = 0;
  let servedWorkerScript = false;

  const server = http.createServer(async (req, res) => {
    try {
      const requestUrl = new URL(req.url || '/', origin);
      const relativePath = requestUrl.pathname === '/' ? 'index.html' : requestUrl.pathname.replace(/^\/+/, '');
      const resolvedPath = path.resolve(distDir, relativePath);
      if (resolvedPath !== distDir && !resolvedPath.startsWith(`${distDir}${path.sep}`)) {
        res.writeHead(403, { 'Content-Security-Policy': STRICT_CSP_HEADER });
        res.end('Forbidden');
        return;
      }
      const data = await fs.readFile(resolvedPath);
      const ext = path.extname(resolvedPath).toLowerCase();
      if (ext === '.wasm') servedWasmCount += 1;
      if (ext === '.js' && path.basename(resolvedPath).startsWith('worker-')) {
        servedWorkerScript = true;
      }
      res.writeHead(200, {
        'Content-Type': STATIC_MIME_TYPES.get(ext) || 'application/octet-stream',
        'Content-Security-Policy': STRICT_CSP_HEADER,
      });
      res.end(data);
    } catch {
      res.writeHead(404, { 'Content-Security-Policy': STRICT_CSP_HEADER });
      res.end('Not Found');
    }
  });

  await new Promise((resolve, reject) => {
    server.once('error', reject);
    server.listen(port, '127.0.0.1', resolve);
  });

  try {
    await runBrowserAgainstUrl(browserExecutable, url, 'strict-csp', { verifyStrictCsp: true });
    if (servedWasmCount < 5 || !servedWorkerScript) {
      throw new Error(
        `Expected strict-CSP E2E to serve worker script and >=5 .wasm binaries (worker=${servedWorkerScript}, wasm=${servedWasmCount})`
      );
    }
    console.log(
      `[PASS] Strict CSP verified (${STRICT_CSP_HEADER}; worker + ${servedWasmCount} .wasm binaries instantiated, new Function blocked)`
    );
  } finally {
    await new Promise((resolve) => server.close(resolve));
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

  // 2. Real Headless Chrome/Edge E2E against `vite dev`, `vite preview`, AND strict-CSP static server
  const browserExecutable = await findBrowserExecutable();
  console.log(`Using browser: ${browserExecutable}`);

  await runViteMode(browserExecutable, 'dev', []);
  await runViteMode(browserExecutable, 'preview', ['preview']);
  await runStrictCspDistMode(browserExecutable);

  console.log('\nVite build + Dev/Preview/Strict-CSP Module Worker browser E2E PASSED.');
}

main().catch((error) => {
  console.error(error);
  process.exit(1);
});

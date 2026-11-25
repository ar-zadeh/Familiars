// scripts/preview-server.mjs: builds the browser preview and serves it on 127.0.0.1.
// Run it with `npm run preview`. It uses Node built-ins only.
//
//   1. node esbuild.config.mjs --preview   build dist/preview/; a failure stops the script with its status
//   2. serve dist/preview/ at http://127.0.0.1:PORT. PORT defaults to 4173.
//
// Each page response gets a new CSP nonce, in the header and in the page. A port in use
// prints the port and exits 1.
import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { createReadStream, readFileSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { dirname, extname, join, resolve, sep } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const previewDir = join(root, 'dist', 'preview');
const HOST = '127.0.0.1';
const DEFAULT_PORT = 4173;

const CONTENT_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.woff2': 'font/woff2',
  '.txt': 'text/plain; charset=utf-8',
};

/**
 * Returns the port from the PORT variable, or the default when PORT is unset or empty.
 * Returns null when PORT is not a whole number from 1 to 65535.
 */
function portFromEnv() {
  const raw = process.env.PORT;
  if (raw === undefined || raw === '') return DEFAULT_PORT;
  if (!/^\d+$/.test(raw)) return null;
  const port = Number(raw);
  return port >= 1 && port <= 65535 ? port : null;
}

/** The steering CSP with 'self' in place of the VS Code cspSource, and the given nonce. */
function policyFor(nonce) {
  return (
    `default-src 'none'; img-src 'self' data:; style-src 'self' 'unsafe-inline'; ` +
    `script-src 'nonce-${nonce}'; font-src 'self';`
  );
}

function sendNotFound(req, res) {
  res.writeHead(404, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end(req.method === 'HEAD' ? undefined : 'Not found');
}

/** Answers one request. Only GET and HEAD are served. */
function handleRequest(req, res, template) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    res.writeHead(405, { Allow: 'GET, HEAD' });
    res.end();
    return;
  }

  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url ?? '/', `http://${HOST}`).pathname);
  } catch {
    res.writeHead(400);
    res.end();
    return;
  }

  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Cache-Control', 'no-cache');

  if (pathname === '/' || pathname === '/index.html') {
    const nonce = randomBytes(16).toString('base64');
    const csp = policyFor(nonce);
    const page = template
      .replaceAll('{{CSP}}', () => csp)
      .replaceAll('{{NONCE}}', () => nonce);
    res.writeHead(200, {
      'Content-Type': CONTENT_TYPES['.html'],
      'Content-Security-Policy': csp,
      'Content-Length': Buffer.byteLength(page),
    });
    res.end(req.method === 'HEAD' ? undefined : page);
    return;
  }

  // The file must sit inside dist/preview/ after the path is resolved, so ../ cannot escape it.
  const filePath = join(previewDir, pathname);
  if (!filePath.startsWith(previewDir + sep)) {
    sendNotFound(req, res);
    return;
  }

  let stats;
  try {
    stats = statSync(filePath);
  } catch {
    sendNotFound(req, res);
    return;
  }
  if (!stats.isFile()) {
    sendNotFound(req, res);
    return;
  }

  res.writeHead(200, {
    'Content-Type': CONTENT_TYPES[extname(filePath).toLowerCase()] ?? 'application/octet-stream',
    'Content-Length': stats.size,
  });
  if (req.method === 'HEAD') {
    res.end();
    return;
  }
  const stream = createReadStream(filePath);
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}

function main() {
  const port = portFromEnv();
  if (port === null) {
    console.error('Kiro Familiars preview: PORT must be a whole number from 1 to 65535.');
    process.exitCode = 1;
    return;
  }

  // Step 1: build the preview. The build writes to this terminal directly.
  const build = spawnSync(process.execPath, ['esbuild.config.mjs', '--preview'], {
    cwd: root,
    stdio: 'inherit',
  });
  if (build.status !== 0) {
    process.exitCode = build.status ?? 1;
    return;
  }

  // Step 2: serve. The page template is read once; the build has just written it.
  const template = readFileSync(join(previewDir, 'index.html'), 'utf8');
  const server = createServer((req, res) => handleRequest(req, res, template));
  server.on('error', (error) => {
    if (error.code === 'EADDRINUSE') {
      console.error(
        `Kiro Familiars preview: port ${port} is in use on ${HOST}. Set PORT to a free port.`,
      );
    } else {
      console.error(`Kiro Familiars preview: ${error.message}`);
    }
    process.exit(1);
  });
  server.listen(port, HOST, () => {
    console.log(`Kiro Familiars preview: http://${HOST}:${port}`);
  });
}

main();

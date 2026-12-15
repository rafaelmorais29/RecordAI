import { createReadStream } from 'node:fs';
import { mkdir, stat } from 'node:fs/promises';
import { dirname, extname, resolve, sep } from 'node:path';
import { createAccountServer } from './account-server.mjs';

const port = Number(process.env.PORT || 8791);
const renderOrigin = process.env.RENDER_EXTERNAL_URL;
const origin = new URL(process.env.RECORDAI_DEMO_ORIGIN || renderOrigin || `http://127.0.0.1:${port}`);
const local = origin.protocol === 'http:' && ['127.0.0.1', 'localhost'].includes(origin.hostname);
if ((!local && origin.protocol !== 'https:') || origin.pathname !== '/' || origin.username || origin.password) {
  throw new Error('Informe a origem HTTPS da demo.');
}

const web = resolve(process.env.RECORDAI_DEMO_WEB || 'dist');
const database = resolve(process.env.RECORDAI_DEMO_DB || '.recordai/demo.sqlite');
await stat(resolve(web, 'index.html'));
await mkdir(dirname(database), { recursive: true });

const server = createAccountServer({ filename: database, origins: [origin.origin], secure: !local });
const [accounts] = server.listeners('request');
server.removeListener('request', accounts);

const mime = {
  '.html': 'text/html; charset=utf-8', '.css': 'text/css', '.js': 'text/javascript', '.json': 'application/json',
  '.png': 'image/png', '.jpg': 'image/jpeg', '.webp': 'image/webp', '.ico': 'image/x-icon',
  '.ttf': 'font/ttf', '.woff2': 'font/woff2', '.svg': 'image/svg+xml',
};

server.on('request', async (request, response) => {
  response.setHeader('X-Content-Type-Options', 'nosniff');
  response.setHeader('Referrer-Policy', 'no-referrer');
  try {
    const url = new URL(request.url, origin);
    if (url.pathname.startsWith('/api/')) {
      request.url = url.pathname.slice(4) + url.search;
      await accounts(request, response);
      return;
    }
    if (!['GET', 'HEAD'].includes(request.method)) {
      response.writeHead(405, { Allow: 'GET, HEAD' }).end();
      return;
    }
    const path = decodeURIComponent(url.pathname);
    const file = resolve(web, path === '/' ? 'index.html' : '.' + path);
    if (!file.startsWith(web + sep) || path.split(/[\\/]/).some(part => part.startsWith('.'))) {
      response.writeHead(404).end();
      return;
    }
    const info = await stat(file);
    if (!info.isFile()) {
      response.writeHead(404).end();
      return;
    }
    response.writeHead(200, {
      'Content-Type': mime[extname(file)] || 'application/octet-stream',
      'Content-Length': info.size,
      'Cache-Control': 'no-cache',
    });
    if (request.method === 'HEAD') response.end();
    else createReadStream(file).on('error', () => response.destroy()).pipe(response);
  } catch (error) {
    if (response.headersSent) response.destroy();
    else response.writeHead(error.code === 'ENOENT' ? 404 : 400).end();
  }
});

server.listen(port, local ? '127.0.0.1' : '0.0.0.0', () => process.stdout.write('RecordAI Demo disponível.\n'));

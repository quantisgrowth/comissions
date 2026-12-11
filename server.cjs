// Servidor local de desenvolvimento (zero dependências)
// Executa com: node server.cjs

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = 8000;
const configuredDist=process.env.COMISSIONS_DIST_DIR;
if(!configuredDist)throw Error('Gere o artefato de homologação e informe COMISSIONS_DIST_DIR antes de iniciar o servidor local.');
const DIST_DIR = path.resolve(configuredDist);
const config=fs.readFileSync(path.join(DIST_DIR,'runtime-config.js'),'utf8');
if(!config.includes('"environment":"homologation"')||!config.includes('xcrmszvoqhqgbbdfsbqv.supabase.co')||config.includes('dojpymvpdmuxbcxllwne'))throw Error('O servidor local aceita exclusivamente o artefato de homologação.');

const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'application/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.svg': 'image/svg+xml',
  '.ico': 'image/x-icon'
};

const server = http.createServer((req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method === 'OPTIONS') {
    res.writeHead(204);
    res.end();
    return;
  }

  let reqPath = req.url.split('?')[0].split('#')[0];
  if (reqPath === '/' || reqPath === '/index.html') {
    reqPath = '/index.html';
  } else if (reqPath === '/admin.html') {
    reqPath = '/admin.html';
  }

  // Remove prefixo /dist se foi passado
  if (reqPath.startsWith('/dist/')) {
    reqPath = reqPath.slice(5);
  }

  const filePath = path.resolve(DIST_DIR, '.'+reqPath);

  // Previne directory traversal
  if (!filePath.startsWith(DIST_DIR+path.sep)) {
    res.writeHead(403);
    res.end('Acesso proibido');
    return;
  }

  fs.stat(filePath, (err, stats) => {
    if (err || !stats.isFile()) {
      res.writeHead(404, { 'Content-Type': 'text/html; charset=utf-8' });
      res.end('<h1>404 - Arquivo não encontrado</h1>');
      return;
    }

    const ext = path.extname(filePath).toLowerCase();
    const contentType = MIME_TYPES[ext] || 'application/octet-stream';

    res.writeHead(200, { 'Content-Type': contentType });
    fs.createReadStream(filePath).pipe(res);
  });
});

server.listen(PORT, '127.0.0.1', () => {
  console.log(`\n======================================================`);
  console.log(` Servidor de desenvolvimento rodando com sucesso!`);
  console.log(` Portal do Cliente / Vendedor:  http://127.0.0.1:${PORT}/index.html`);
  console.log(` Portal SuperAdmin (Backoffice): http://127.0.0.1:${PORT}/admin.html`);
  console.log(`======================================================\n`);
});


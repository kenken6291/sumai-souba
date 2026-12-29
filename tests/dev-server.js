// 手元で画面を確かめるためのサーバー。架空のデータで動き、外部には接続しない
//   node tests/dev-server.js → http://localhost:8080 （仮パスワードはこの画面に表示）
const http = require('http'), fs = require('fs'), path = require('path');
const { createGas, sampleFetch } = require('./mock-gas.js');
const gas = createGas({ fetch: sampleFetch() }), root = path.join(__dirname, '../frontend'), port = Number(process.env.PORT) || 8080;
const types = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png' };
http.createServer((q, s) => {
  if (q.url === '/exec') { let b = ''; q.on('data', (d) => { b += d; }); q.on('end', () => { const n = gas.mails.length; const r = gas.raw(b); gas.mails.slice(n).forEach((m) => console.log('[メール] ' + m.to + '\n' + m.body)); s.setHeader('Content-Type', 'application/json'); s.end(JSON.stringify(r)); }); return; }
  const p = decodeURIComponent(q.url.split('?')[0]);
  if (p === '/js/config.js') { s.setHeader('Content-Type', 'text/javascript'); s.end(`window.APP_CONFIG={GAS_URL:'http://localhost:${port}/exec',APP_VERSION:'v1.0.0'}`); return; }
  const f = path.join(root, p === '/' ? 'index.html' : p);
  if (!f.startsWith(root) || !fs.existsSync(f)) { s.statusCode = 404; s.end(); return; }
  s.setHeader('Content-Type', types[path.extname(f)] || 'application/octet-stream'); s.end(fs.readFileSync(f));
}).listen(port, '127.0.0.1', () => console.log('http://localhost:' + port));

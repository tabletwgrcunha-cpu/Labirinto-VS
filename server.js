// Labirinto Voraz — servidor opcional (HTTP estático + WebSocket).
// O jogo também funciona sem servidor (online direto entre navegadores, ex.: no itch.io).
const http = require('http');
const fs = require('fs');
const path = require('path');
const os = require('os');
const { WebSocketServer } = require('ws');
const Rooms = require('./public/rooms.js');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

function lanIps() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  return out;
}

const server = http.createServer((req, res) => {
  const full = new URL(req.url || '/', 'http://x');
  if (full.pathname === '/lan') { // a página usa isto para saber que está num servidor do jogo
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ server: 'labirinto-voraz', ips: lanIps() }));
  }
  let url = decodeURIComponent(full.pathname);
  if (url === '/') url = '/index.html';
  const file = path.normalize(path.join(PUBLIC, url));
  if (!file.startsWith(PUBLIC)) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Não encontrado'); }
    res.writeHead(200, { 'Content-Type': MIME[path.extname(file)] || 'application/octet-stream', 'Cache-Control': 'no-cache' });
    res.end(data);
  });
});

const hub = Rooms.createHub();
const wss = new WebSocketServer({ server });

wss.on('connection', ws => {
  const conn = { send: m => { if (ws.readyState === 1) ws.send(JSON.stringify(m)); }, closed: false };
  ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    hub.handle(conn, m);
  });
  ws.on('close', () => { conn.closed = true; hub.leave(conn); });
});

setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.alive) { ws.terminate(); continue; }
    ws.alive = false; ws.ping();
  }
}, 20000);

server.listen(PORT, () => {
  console.log('Labirinto Voraz rodando em http://localhost:' + PORT);
  for (const ip of lanIps()) console.log('  na rede local (para o celular): http://' + ip + ':' + PORT);
});

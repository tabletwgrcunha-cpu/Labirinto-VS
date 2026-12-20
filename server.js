// Labirinto Voraz — servidor online (HTTP estático + WebSocket, simulação autoritativa).
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const os = require('os');
const QRCode = require('qrcode');
const Core = require('./public/game-core.js');

const PORT = Number(process.env.PORT) || 3000;
const PUBLIC = path.join(__dirname, 'public');
const MIME = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript; charset=utf-8', '.css': 'text/css; charset=utf-8', '.svg': 'image/svg+xml', '.png': 'image/png', '.ico': 'image/x-icon' };

const server = http.createServer((req, res) => {
  const full = new URL(req.url || '/', 'http://x');
  if (full.pathname === '/lan') {
    res.writeHead(200, { 'Content-Type': 'application/json' });
    return res.end(JSON.stringify({ ips: lanIps() }));
  }
  if (full.pathname === '/qr.svg') {
    const d = (full.searchParams.get('d') || '').slice(0, 300);
    return QRCode.toString(d, { type: 'svg', margin: 1 }, (err, svg) => {
      if (err) { res.writeHead(400); return res.end(); }
      res.writeHead(200, { 'Content-Type': 'image/svg+xml' }); res.end(svg);
    });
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

function lanIps() {
  const out = [];
  for (const list of Object.values(os.networkInterfaces())) for (const a of list || []) if (a.family === 'IPv4' && !a.internal) out.push(a.address);
  return out;
}

const wss = new WebSocketServer({ server });
const rooms = new Map();
const TICK = 1 / 60;
const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

function newCode() {
  let c;
  do { c = ''; for (let i = 0; i < 4; i++) c += LETTERS[Math.floor(Math.random() * LETTERS.length)]; } while (rooms.has(c));
  return c;
}
function cleanName(n, i) {
  n = String(n || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 14);
  return n || Core.PLAYER_NAMES[i];
}
function send(ws, msg) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(msg)); }
function sockets(room) {
  const list = room.slots.filter(Boolean).map(sl => sl.ws);
  if (room.tv) list.push(room.tv);
  if (room.phone) list.push(room.phone);
  return list;
}
function broadcast(room, msg) { const s = JSON.stringify(msg); for (const w of sockets(room)) if (w.readyState === 1) w.send(s); }

// ---- Modo TV + Celular: a TV (computador) controla os Caçadores, o celular controla quem for o Devorador ----
function tvLobbyMsg(room) {
  return { t: 'tvlobby', code: room.code, phone: !!room.phone, inGame: !!room.game, kinds: room.kinds, settings: room.settings };
}
function waitingPhone(room) {
  return room.type === 'tv' && !room.phone && room.game && room.game.phase !== 'over' &&
    room.game.players[room.game.eaterId].kind === 'human';
}

function lobbyMsg(room) {
  return {
    t: 'lobby', code: room.code, host: room.host, inGame: !!room.game, settings: room.settings,
    slots: room.slots.map((s, i) => s ? { name: s.name, human: true } : { name: 'Bot', human: false }),
  };
}

function startGame(room) {
  if (room.type === 'tv') {
    room.game = Core.createGame({
      slots: room.kinds.map((k, i) => k === 'human' ? { kind: 'human', name: Core.PLAYER_NAMES[i] } : { kind: 'bot', name: 'Bot ' + Core.PLAYER_NAMES[i] }),
      target: room.settings.target, botLevel: room.settings.botLevel, fog: true, handoff: 5,
    });
    room.acc = 0; room.last = Date.now(); room.tick = 0;
    if (!room.loop) room.loop = setInterval(() => loop(room), 8);
    broadcast(room, { t: 'start' });
    broadcast(room, tvLobbyMsg(room));
    return;
  }
  room.game = Core.createGame({
    slots: room.slots.map((s, i) => s ? { kind: 'human', name: s.name } : { kind: 'bot', name: 'Bot ' + Core.PLAYER_NAMES[i] }),
    target: room.settings.target, botLevel: room.settings.botLevel, fog: room.settings.fog,
  });
  room.acc = 0; room.last = Date.now(); room.tick = 0;
  if (!room.loop) room.loop = setInterval(() => loop(room), 8);
  broadcast(room, { t: 'start' });
  broadcast(room, lobbyMsg(room));
}

function loop(room) {
  const now = Date.now();
  room.acc += Math.min(0.25, (now - room.last) / 1000);
  room.last = now;
  let stepped = false;
  while (room.acc >= TICK) {
    const wait = waitingPhone(room); // sem celular, o Devorador humano não joga: o jogo espera
    if (!wait) Core.step(room.game, TICK);
    room.acc -= TICK; room.tick++; stepped = true;
    if (room.tick % (wait ? 15 : 2) === 0) broadcast(room, { t: 'state', s: Core.snapshot(room.game), waitPhone: wait });
  }
  if (!stepped) return;
}

function stopRoom(room) {
  if (room.loop) clearInterval(room.loop);
  rooms.delete(room.code);
}

function leave(ws) {
  const room = ws.room;
  if (!room) return;
  if (room.type === 'tv') {
    ws.room = null;
    if (ws === room.tv) {
      room.tv = null;
      send(room.phone, { t: 'error', msg: 'A TV saiu da sala.' });
      if (room.phone) room.phone.room = null;
      return stopRoom(room);
    }
    if (ws === room.phone) { room.phone = null; send(room.tv, tvLobbyMsg(room)); }
    return;
  }
  const slot = ws.slot;
  ws.room = null; ws.slot = -1;
  if (room.slots[slot] && room.slots[slot].ws === ws) room.slots[slot] = null;
  if (room.game) Core.setKind(room.game, slot, 'bot', 'Bot ' + Core.PLAYER_NAMES[slot]);
  if (!room.slots.some(Boolean)) return stopRoom(room);
  if (room.host === slot) room.host = room.slots.findIndex(Boolean);
  broadcast(room, lobbyMsg(room));
}

function join(ws, room, name) {
  const slot = room.slots.findIndex(s => !s);
  if (slot < 0) return send(ws, { t: 'error', msg: 'Sala cheia (4 jogadores).' });
  name = cleanName(name, slot);
  room.slots[slot] = { ws, name };
  ws.room = room; ws.slot = slot;
  if (room.host < 0) room.host = slot;
  if (room.game) Core.setKind(room.game, slot, 'human', name); // assume o lugar de um bot
  send(ws, { t: 'joined', code: room.code, slot });
  broadcast(room, lobbyMsg(room));
  if (room.game) send(ws, { t: 'start' });
}

wss.on('connection', ws => {
  ws.room = null; ws.slot = -1; ws.alive = true;
  ws.on('pong', () => { ws.alive = true; });
  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m || typeof m.t !== 'string') return;
    const room = ws.room;
    switch (m.t) {
      case 'create': {
        if (room) leave(ws);
        const r = { code: newCode(), slots: [null, null, null, null], host: -1, settings: { target: 7000, botLevel: 'normal', fog: true }, game: null, loop: null };
        rooms.set(r.code, r);
        join(ws, r, m.name);
        break;
      }
      case 'createTV': {
        if (room) leave(ws);
        const kinds = Array.isArray(m.kinds) ? m.kinds.slice(0, 4).map(k => k === 'human' ? 'human' : 'bot') : [];
        while (kinds.length < 4) kinds.push('bot');
        const st = m.settings || {};
        const r = {
          code: newCode(), type: 'tv', slots: [null, null, null, null], host: -1, tv: ws, phone: null, kinds,
          settings: { target: [3000, 5000, 7000, 10000].includes(st.target) ? st.target : 7000, botLevel: ['easy', 'normal', 'hard'].includes(st.botLevel) ? st.botLevel : 'normal', fog: true },
          game: null, loop: null,
        };
        rooms.set(r.code, r);
        ws.room = r;
        send(ws, tvLobbyMsg(r));
        break;
      }
      case 'joinPhone': {
        const r = rooms.get(String(m.code || '').toUpperCase().trim());
        if (!r || r.type !== 'tv') return send(ws, { t: 'error', msg: 'Sala de TV não encontrada.' });
        if (r.phone && r.phone !== ws && r.phone.readyState === 1) return send(ws, { t: 'error', msg: 'Já tem um celular conectado nesta sala.' });
        if (room && room !== r) leave(ws);
        r.phone = ws; ws.room = r;
        send(ws, { t: 'phonejoined', code: r.code });
        send(r.tv, tvLobbyMsg(r));
        if (r.game) send(ws, { t: 'start' });
        break;
      }
      case 'join': {
        const r = rooms.get(String(m.code || '').toUpperCase().trim());
        if (!r) return send(ws, { t: 'error', msg: 'Sala não encontrada.' });
        if (room) leave(ws);
        join(ws, r, m.name);
        break;
      }
      case 'settings': {
        if (!room || room.type === 'tv' || room.host !== ws.slot || room.game) return;
        const s = m.settings || {};
        if ([3000, 5000, 7000, 10000].includes(s.target)) room.settings.target = s.target;
        if (['easy', 'normal', 'hard'].includes(s.botLevel)) room.settings.botLevel = s.botLevel;
        if (typeof s.fog === 'boolean') room.settings.fog = s.fog;
        broadcast(room, lobbyMsg(room));
        break;
      }
      case 'start':
        if (room && room.type === 'tv') {
          if (ws === room.tv && (!room.game || room.game.phase === 'over')) startGame(room);
          break;
        }
        if (room && room.host === ws.slot && (!room.game || room.game.phase === 'over')) startGame(room);
        break;
      case 'lobby':
        if (room && room.type === 'tv') {
          if (ws === room.tv && room.game && room.game.phase === 'over') {
            room.game = null;
            if (room.loop) { clearInterval(room.loop); room.loop = null; }
            broadcast(room, tvLobbyMsg(room));
          }
          break;
        }
        if (room && room.host === ws.slot && room.game && room.game.phase === 'over') {
          room.game = null;
          if (room.loop) { clearInterval(room.loop); room.loop = null; }
          broadcast(room, lobbyMsg(room));
        }
        break;
      case 'input':
        if (!room || !room.game || !(m.dir === null || Core.DIRS[m.dir])) break;
        if (room.type === 'tv') {
          const eater = room.game.eaterId;
          if (ws === room.phone) Core.setInput(room.game, eater, m.dir);            // celular = Devorador
          else if (ws === room.tv && m.slot >= 0 && m.slot < 4 && m.slot !== eater) Core.setInput(room.game, m.slot, m.dir); // TV = Caçadores
          break;
        }
        Core.setInput(room.game, ws.slot, m.dir);
        break;
      case 'leave':
        leave(ws);
        break;
    }
  });
  ws.on('close', () => leave(ws));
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

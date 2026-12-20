/*
 * Labirinto Voraz — salas (compartilhado).
 * Roda no servidor Node (WebSocket) e também no navegador de quem cria a sala
 * (online sem servidor, via WebRTC). Cada conexão é um objeto { send(msg), closed }.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory(require('./game-core.js'));
  else root.MazeRooms = factory(root.MazeCore);
})(typeof self !== 'undefined' ? self : this, function (Core) {
  'use strict';

  const TICK = 1 / 60;
  const LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ';

  function randomCode() {
    let c = '';
    for (let i = 0; i < 4; i++) c += LETTERS[Math.floor(Math.random() * LETTERS.length)];
    return c;
  }

  // opts.fixedCode: usa sempre este código (sala única, no navegador do anfitrião)
  function createHub(opts) {
    opts = opts || {};
    const rooms = new Map();

    function newCode() {
      if (opts.fixedCode) return opts.fixedCode;
      let c;
      do { c = randomCode(); } while (rooms.has(c));
      return c;
    }
    function cleanName(n, i) {
      n = String(n || '').replace(/[\u0000-\u001f<>]/g, '').trim().slice(0, 14);
      return n || Core.PLAYER_NAMES[i];
    }
    function send(c, msg) { if (c && !c.closed) { try { c.send(msg); } catch (e) {} } }
    function conns(room) {
      const list = room.slots.filter(Boolean).map(sl => sl.c);
      if (room.tv) list.push(room.tv);
      if (room.phone) list.push(room.phone);
      return list;
    }
    function broadcast(room, msg) { for (const c of conns(room)) send(c, msg); }

    // ---- Modo TV + Celular: a TV controla os Caçadores, o celular controla quem for o Devorador ----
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
        slots: room.slots.map(s => s ? { name: s.name, human: true } : { name: 'Bot', human: false }),
      };
    }

    function startGame(room) {
      if (room.type === 'tv') {
        room.game = Core.createGame({
          slots: room.kinds.map((k, i) => k === 'human' ? { kind: 'human', name: Core.PLAYER_NAMES[i] } : { kind: 'bot', name: 'Bot ' + Core.PLAYER_NAMES[i] }),
          target: room.settings.target, botLevel: room.settings.botLevel, fog: true, handoff: 5,
          botHandoff: room.settings.botHandoff, classic: room.settings.classic,
        });
      } else {
        room.game = Core.createGame({
          slots: room.slots.map((s, i) => s ? { kind: 'human', name: s.name } : { kind: 'bot', name: 'Bot ' + Core.PLAYER_NAMES[i] }),
          target: room.settings.target, botLevel: room.settings.botLevel, fog: room.settings.fog,
          botHandoff: room.settings.botHandoff, classic: room.settings.classic,
        });
      }
      room.acc = 0; room.last = Date.now(); room.tick = 0;
      if (!room.loop) room.loop = setInterval(() => loop(room), 8);
      broadcast(room, { t: 'start' });
      broadcast(room, room.type === 'tv' ? tvLobbyMsg(room) : lobbyMsg(room));
    }

    function loop(room) {
      if (!room.game) return;
      const now = Date.now();
      room.acc += Math.min(0.25, (now - room.last) / 1000);
      room.last = now;
      while (room.acc >= TICK) {
        const wait = waitingPhone(room); // sem celular, o Devorador humano não joga: o jogo espera
        if (!wait) Core.step(room.game, TICK);
        room.acc -= TICK; room.tick++;
        if (room.tick % (wait ? 15 : 2) === 0) broadcast(room, { t: 'state', s: Core.snapshot(room.game), waitPhone: wait });
      }
    }

    function stopRoom(room) {
      if (room.loop) clearInterval(room.loop);
      room.loop = null;
      rooms.delete(room.code);
    }

    function endGame(room) {
      room.game = null;
      if (room.loop) { clearInterval(room.loop); room.loop = null; }
    }

    function leave(c) {
      const room = c.room;
      if (!room) return;
      if (room.type === 'tv') {
        c.room = null;
        if (c === room.tv) {
          room.tv = null;
          send(room.phone, { t: 'error', msg: 'A TV saiu da sala.' });
          if (room.phone) room.phone.room = null;
          return stopRoom(room);
        }
        if (c === room.phone) { room.phone = null; send(room.tv, tvLobbyMsg(room)); }
        return;
      }
      const slot = c.slot;
      c.room = null; c.slot = -1;
      if (room.slots[slot] && room.slots[slot].c === c) room.slots[slot] = null;
      if (room.game) Core.setKind(room.game, slot, 'bot', 'Bot ' + Core.PLAYER_NAMES[slot]);
      if (!room.slots.some(Boolean)) return stopRoom(room);
      if (room.host === slot) room.host = room.slots.findIndex(Boolean);
      broadcast(room, lobbyMsg(room));
    }

    function join(c, room, name) {
      const slot = room.slots.findIndex(s => !s);
      if (slot < 0) return send(c, { t: 'error', msg: 'Sala cheia (4 jogadores).' });
      name = cleanName(name, slot);
      room.slots[slot] = { c, name };
      c.room = room; c.slot = slot;
      if (room.host < 0) room.host = slot;
      if (room.game) Core.setKind(room.game, slot, 'human', name); // assume o lugar de um bot
      send(c, { t: 'joined', code: room.code, slot });
      broadcast(room, lobbyMsg(room));
      if (room.game) send(c, { t: 'start' });
    }

    function handle(c, m) {
      if (!m || typeof m.t !== 'string') return;
      if (c.slot === undefined) { c.slot = -1; c.room = null; }
      const room = c.room;
      switch (m.t) {
        case 'create': {
          if (room) leave(c);
          if (opts.fixedCode && rooms.size) return send(c, { t: 'error', msg: 'Esta sala já existe.' });
          const r = { code: newCode(), slots: [null, null, null, null], host: -1, settings: { target: 7000, botLevel: 'normal', fog: true, botHandoff: false, classic: false }, game: null, loop: null };
          rooms.set(r.code, r);
          join(c, r, m.name);
          break;
        }
        case 'createTV': {
          if (room) leave(c);
          if (opts.fixedCode && rooms.size) return send(c, { t: 'error', msg: 'Esta sala já existe.' });
          const kinds = Array.isArray(m.kinds) ? m.kinds.slice(0, 4).map(k => k === 'human' ? 'human' : 'bot') : [];
          while (kinds.length < 4) kinds.push('bot');
          const st = m.settings || {};
          const r = {
            code: newCode(), type: 'tv', slots: [null, null, null, null], host: -1, tv: c, phone: null, kinds,
            settings: { target: [3000, 5000, 7000, 10000].includes(st.target) ? st.target : 7000, botLevel: ['easy', 'normal', 'hard'].includes(st.botLevel) ? st.botLevel : 'normal', fog: true, botHandoff: st.botHandoff === true, classic: st.classic === true },
            game: null, loop: null,
          };
          rooms.set(r.code, r);
          c.room = r;
          send(c, tvLobbyMsg(r));
          break;
        }
        case 'joinPhone': {
          const r = rooms.get(String(m.code || '').toUpperCase().trim());
          if (!r || r.type !== 'tv') return send(c, { t: 'error', msg: 'Sala de TV não encontrada.' });
          if (r.phone && r.phone !== c && !r.phone.closed) return send(c, { t: 'error', msg: 'Já tem um celular conectado nesta sala.' });
          if (room && room !== r) leave(c);
          r.phone = c; c.room = r;
          send(c, { t: 'phonejoined', code: r.code });
          send(r.tv, tvLobbyMsg(r));
          if (r.game) send(c, { t: 'start' });
          break;
        }
        case 'join': {
          const r = rooms.get(String(m.code || '').toUpperCase().trim());
          if (!r || r.type === 'tv') return send(c, { t: 'error', msg: 'Sala não encontrada.' });
          if (room) leave(c);
          join(c, r, m.name);
          break;
        }
        case 'settings': {
          if (!room || room.type === 'tv' || room.host !== c.slot || room.game) return;
          const s = m.settings || {};
          if ([3000, 5000, 7000, 10000].includes(s.target)) room.settings.target = s.target;
          if (['easy', 'normal', 'hard'].includes(s.botLevel)) room.settings.botLevel = s.botLevel;
          if (typeof s.fog === 'boolean') room.settings.fog = s.fog;
          if (typeof s.botHandoff === 'boolean') room.settings.botHandoff = s.botHandoff;
          if (typeof s.classic === 'boolean') room.settings.classic = s.classic;
          broadcast(room, lobbyMsg(room));
          break;
        }
        case 'start':
          if (!room) break;
          if (room.type === 'tv') { if (c === room.tv && (!room.game || room.game.phase === 'over')) startGame(room); break; }
          if (room.host === c.slot && (!room.game || room.game.phase === 'over')) startGame(room);
          break;
        case 'lobby':
          if (!room || !room.game || room.game.phase !== 'over') break;
          if (room.type === 'tv') { if (c === room.tv) { endGame(room); broadcast(room, tvLobbyMsg(room)); } break; }
          if (room.host === c.slot) { endGame(room); broadcast(room, lobbyMsg(room)); }
          break;
        case 'input':
          if (!room || !room.game || !(m.dir === null || Core.DIRS[m.dir])) break;
          if (room.type === 'tv') {
            const eater = room.game.eaterId;
            if (c === room.phone) Core.setInput(room.game, eater, m.dir);                                             // celular = Devorador
            else if (c === room.tv && m.slot >= 0 && m.slot < 4 && m.slot !== eater) Core.setInput(room.game, m.slot, m.dir); // TV = Caçadores
            break;
          }
          Core.setInput(room.game, c.slot, m.dir);
          break;
        case 'leave':
          leave(c);
          break;
      }
    }

    return { handle, leave, rooms };
  }

  return { createHub, randomCode };
});

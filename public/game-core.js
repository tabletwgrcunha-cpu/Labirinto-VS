/*
 * Labirinto Voraz — núcleo do jogo (compartilhado entre navegador e servidor).
 * Um Devorador contra três Caçadores. Quem captura o Devorador vira o Devorador
 * e recebe os 1.600 pontos que ele carregava.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.MazeCore = factory();
})(typeof self !== 'undefined' ? self : this, function () {
  'use strict';

  const DIRS = { up: [0, -1], down: [0, 1], left: [-1, 0], right: [1, 0] };
  const DIR_KEYS = ['up', 'left', 'down', 'right'];
  const OPP = { up: 'down', down: 'up', left: 'right', right: 'left' };

  // Cor fixa de cada jogador, não importa o papel.
  const PLAYER_COLORS = ['#ff4040', '#3f8cff', '#ff6fd8', '#ff9d2e'];
  const PLAYER_NAMES = ['Vermelho', 'Azul', 'Rosa', 'Laranja'];

  const CAPTURE_BONUS = 1600;
  const PELLET_PTS = 10;
  const POWER_PTS = 50;
  const SPEED = { eater: 7.0, hunter: 6.7, fright: 4.2, eyes: 14, tunnel: 4.4, house: 3.6 };
  const RELEASE = [0.4, 2.2, 4.0];
  const VIEW = { w: 11, h: 9 }; // tamanho (em casas) da tela de cada Caçador quando a visão limitada está ligada
  const BOT_NOISE = { easy: 0.33, normal: 0.12, hard: 0.03 };

  // Legenda: # parede · pastilha  o superpastilha  - porta  H casa  P início do Devorador  T túnel  ' ' chão vazio
  const MAZE_DEFS = [
    {
      name: 'Cripta Violeta', wall: '#9b7bff', fill: '#1a1140',
      rows: [
        '#####################',
        '#.........#.........#',
        '#.###.###.#.###.###.#',
        '#o###.###.#.###.###o#',
        '#...................#',
        '#.###.#.#####.#.###.#',
        '#.....#...#...#.....#',
        '#####.###.#.###.#####',
        '#####.#       #.#####',
        '#####.# ##-## #.#####',
        'TTTTT.  #HHH#  .TTTTT',
        '#####.# ##### #.#####',
        '#####.#       #.#####',
        '#####.#.#####.#.#####',
        '#.........#.........#',
        '#.###.###.#.###.###.#',
        '#o..#.....P.....#..o#',
        '###.#.#.#####.#.#.###',
        '#.....#...#...#.....#',
        '#.#######.#.#######.#',
        '#...................#',
        '#####################',
      ],
    },
    {
      name: 'Recife Neon', wall: '#2fe0c8', fill: '#062a2e',
      rows: [
        '#####################',
        '#o.......###.......o#',
        '#.##.###.###.###.##.#',
        '#.##.###.###.###.##.#',
        '#...................#',
        '#.##.#.#######.#.##.#',
        '#....#....#....#....#',
        '####.####.#.####.####',
        '####.#         #.####',
        '####.# ###-### #.####',
        'TTTT.  #HHHHH#  .TTTT',
        '####.# ####### #.####',
        '####.#         #.####',
        '####.#.#######.#.####',
        '#.........P.........#',
        '#.##.###.###.###.##.#',
        '#o.#.............#.o#',
        '##.#.#.#######.#.#.##',
        '#.........#.........#',
        '#.#######.#.#######.#',
        '#...................#',
        '#####################',
      ],
    },
    {
      name: 'Forja Âmbar', wall: '#ffb347', fill: '#2e1a06',
      rows: [
        '#####################',
        '#.......#...#.......#',
        '#o#####.#.#.#.#####o#',
        '#.#.....#.#.#.....#.#',
        '#.#.###.....#.###.#.#',
        '#.........#.........#',
        '###.#.###.#.###.#.###',
        '###.#.#       #.#.###',
        '###.#.# ##-## #.#.###',
        'TTT...  #HHH#  ...TTT',
        '###.#.# ##### #.#.###',
        '###.#.#       #.#.###',
        '###.#.#.#####.#.#.###',
        '#.........P.........#',
        '#.###.###.#.###.###.#',
        '#o..#.....#.....#..o#',
        '###.#.#.#####.#.#.###',
        '#.....#...#...#.....#',
        '#.#######.#.#######.#',
        '#...................#',
        '#####################',
      ],
    },
  ];

  function parseMaze(def) {
    const rows = def.rows, H = rows.length, W = rows[0].length, N = W * H;
    const cell = new Uint8Array(N), pel = new Uint8Array(N), tun = new Uint8Array(N);
    let spawn = null, door = null;
    const house = [];
    for (let y = 0; y < H; y++) {
      if (rows[y].length !== W) throw new Error(def.name + ': linha ' + y + ' com largura errada');
      for (let x = 0; x < W; x++) {
        const c = rows[y][x], i = y * W + x;
        switch (c) {
          case '#': cell[i] = 1; break;
          case '-': cell[i] = 2; door = { x, y }; break;
          case 'H': cell[i] = 3; house.push({ x, y }); break;
          case '.': pel[i] = 1; break;
          case 'o': pel[i] = 2; break;
          case 'P': spawn = { x, y }; break;
          case 'T': tun[i] = 1; break;
          case ' ': break;
          default: throw new Error(def.name + ': caractere inválido ' + c);
        }
      }
    }
    const houseSpots = house.filter(h => Math.abs(h.x - door.x) <= 1).sort((a, b) => a.x - b.x);
    // Ordem de saída: centro, esquerda, direita
    const spots = [houseSpots[1], houseSpots[0], houseSpots[2]];
    const exit = { x: door.x, y: door.y - 1 };
    const floor = [];
    for (let i = 0; i < N; i++) if (cell[i] === 0) floor.push(i);
    const dist = new Uint16Array(N * N).fill(0xffff);
    const q = new Int32Array(N);
    for (const s of floor) {
      const base = s * N;
      let h = 0, t = 0;
      q[t++] = s; dist[base + s] = 0;
      while (h < t) {
        const c = q[h++], cx = c % W, cy = (c / W) | 0, cd = dist[base + c];
        for (let k = 0; k < 4; k++) {
          const d = DIRS[DIR_KEYS[k]];
          const nx = (cx + d[0] + W) % W, ny = cy + d[1];
          if (ny < 0 || ny >= H) continue;
          const n = ny * W + nx;
          if (cell[n] !== 0 || dist[base + n] !== 0xffff) continue;
          dist[base + n] = cd + 1;
          q[t++] = n;
        }
      }
    }
    let pelletTotal = 0;
    for (let i = 0; i < N; i++) if (pel[i]) pelletTotal++;
    return { def, name: def.name, W, H, N, cell, pel, tun, spawn, door, exit, spots, houseY: spots[0].y, dist, floor, pelletTotal };
  }

  const MAZES = MAZE_DEFS.map(parseMaze);

  // ---------- utilidades ----------
  function wrapX(m, x) { return ((x % m.W) + m.W) % m.W; }
  function tileOf(m, p) { return { x: wrapX(m, Math.round(p.x)), y: Math.round(p.y) }; }
  function idx(m, x, y) { return y * m.W + wrapX(m, x); }
  function isFloor(m, x, y) { return y >= 0 && y < m.H && m.cell[idx(m, x, y)] === 0; }
  function canGo(m, x, y, dir) { const d = DIRS[dir]; return isFloor(m, x + d[0], y + d[1]); }
  function dist(m, a, b) { return m.dist[idx(m, a.x, a.y) * m.N + idx(m, b.x, b.y)]; }
  function euclid(m, a, b) {
    let dx = Math.abs(a.x - b.x); dx = Math.min(dx, m.W - dx);
    const dy = a.y - b.y;
    return Math.sqrt(dx * dx + dy * dy);
  }

  // ---------- criação ----------
  function createGame(opts) {
    opts = opts || {};
    const slots = opts.slots || [{ kind: 'human' }, { kind: 'bot' }, { kind: 'bot' }, { kind: 'bot' }];
    const g = {
      target: opts.target || 7000,
      botLevel: BOT_NOISE[opts.botLevel] !== undefined ? opts.botLevel : 'normal',
      fog: !!opts.fog,
      handoff: opts.handoff || 2.2, // contagem depois de uma captura (maior no modo TV + Celular, para passar o celular)
      botHandoff: !!opts.botHandoff, // bot que pega o Devorador sorteia um humano (Caçador) para ser o Devorador
      classic: false, lives: 0,      // modo clássico: 1 humano, sempre Devorador, com vidas
      mazeIdx: Math.floor(Math.random() * MAZES.length),
      round: 1,
      time: 0, playTime: 0,
      phase: 'countdown', timer: 5.2,
      powerTime: 0, powerMax: 0, chain: 0,
      events: [],
      eaterId: Math.floor(Math.random() * 4), // sorteio do primeiro Devorador
      winner: -1, catcher: -1,
      lastSeen: null, wander: [null, null, null, null],
      pel: null, pelletsLeft: 0, pelStr: '', pelDirty: true,
      players: [],
    };
    for (let i = 0; i < 4; i++) {
      const s = slots[i] || { kind: 'bot' };
      g.players.push({
        id: i, kind: s.kind === 'human' ? 'human' : 'bot',
        name: (s.name || '').trim() || PLAYER_NAMES[i],
        score: 0, role: 'hunter', state: 'house',
        x: 0, y: 0, dir: null, next: null, fright: false, moving: false, pers: 0, releaseAt: 0,
      });
    }
    const humans = g.players.filter(p => p.kind === 'human');
    if (opts.classic && humans.length === 1) {
      // Modo clássico: o único humano é sempre o Devorador, com 3 vidas; sem os 1.600 pontos.
      g.classic = true; g.lives = 3; g.eaterId = humans[0].id;
    } else {
      g.players[g.eaterId].score = CAPTURE_BONUS;
    }
    loadMaze(g);
    resetPositions(g);
    g.events.push({ type: 'start', eater: g.eaterId });
    return g;
  }

  function loadMaze(g) {
    const m = MAZES[g.mazeIdx];
    g.maze = m;
    g.pel = new Uint8Array(m.pel);
    g.pelletsLeft = m.pelletTotal;
    g.pelDirty = true;
  }

  function resetPositions(g) {
    const m = g.maze;
    let hi = 0;
    for (const p of g.players) {
      p.fright = false; p.moving = false;
      if (p.kind === 'bot') p.next = null;
      if (p.id === g.eaterId) {
        p.role = 'eater'; p.state = 'active';
        p.x = m.spawn.x; p.y = m.spawn.y; p.dir = 'left';
        if (p.kind === 'human') p.next = null;
      } else {
        const s = m.spots[hi];
        p.role = 'hunter'; p.state = 'house';
        p.x = s.x; p.y = s.y; p.dir = 'up';
        p.pers = hi; p.releaseAt = RELEASE[hi];
        hi++;
      }
    }
    g.playTime = 0; g.powerTime = 0; g.chain = 0;
    g.lastSeen = null; g.wander = [null, null, null, null];
  }

  function setInput(g, id, dir) {
    const p = g.players[id];
    if (!p || p.kind !== 'human') return;
    if (dir === null || DIRS[dir]) p.next = dir;
  }

  function setKind(g, id, kind, name) {
    const p = g.players[id];
    if (!p) return;
    p.kind = kind === 'human' ? 'human' : 'bot';
    if (name !== undefined) p.name = name || PLAYER_NAMES[id];
    if (p.kind === 'bot') p.next = null;
  }

  // ---------- movimento ----------
  function advance(m, p, s) {
    const d = DIRS[p.dir];
    p.x += d[0] * s; p.y += d[1] * s;
    if (p.x < -0.5) p.x += m.W;
    else if (p.x >= m.W - 0.5) p.x -= m.W;
  }

  function gridMove(g, p, dist, onCenter) {
    const m = g.maze;
    let guard = 0;
    p.moving = false;
    while (dist > 1e-6 && guard++ < 12) {
      if (p.next && p.dir && p.next === OPP[p.dir]) p.dir = p.next;
      const cx = Math.round(p.x), cy = Math.round(p.y);
      const atC = Math.abs(p.x - cx) < 1e-4 && Math.abs(p.y - cy) < 1e-4;
      if (atC) {
        p.x = wrapX(m, cx); p.y = cy;
        if (onCenter && onCenter(p) === false) return;
        if (p.next && canGo(m, p.x, p.y, p.next)) p.dir = p.next;
        if (!p.dir || !canGo(m, p.x, p.y, p.dir)) return;
        const s = Math.min(dist, 1);
        advance(m, p, s); dist -= s; p.moving = true;
        if (s === 1) { p.x = wrapX(m, Math.round(p.x)); p.y = Math.round(p.y); }
      } else {
        const d = DIRS[p.dir];
        let to;
        if (d[0] > 0) to = Math.ceil(p.x) - p.x;
        else if (d[0] < 0) to = p.x - Math.floor(p.x);
        else if (d[1] > 0) to = Math.ceil(p.y) - p.y;
        else to = p.y - Math.floor(p.y);
        if (to < 1e-4) to = 1;
        const s = Math.min(dist, to);
        advance(m, p, s); dist -= s; p.moving = true;
        if (s >= to - 1e-9) { p.x = wrapX(m, Math.round(p.x)); p.y = Math.round(p.y); }
      }
    }
  }

  function moveToward(p, tx, ty, dist) {
    const dx = tx - p.x, dy = ty - p.y;
    const len = Math.abs(dx) + Math.abs(dy);
    if (len <= dist) { p.x = tx; p.y = ty; return dist - len; }
    if (Math.abs(dx) > 1e-6) { const s = Math.min(dist, Math.abs(dx)); p.x += Math.sign(dx) * s; p.dir = dx > 0 ? 'right' : 'left'; dist -= s; }
    if (dist > 0 && Math.abs(dy) > 1e-6) { const s = Math.min(dist, Math.abs(dy)); p.y += Math.sign(dy) * s; p.dir = dy > 0 ? 'down' : 'up'; dist -= s; }
    return 0;
  }

  // ---------- bots ----------
  function options(m, p, allowReverse) {
    const opts = DIR_KEYS.filter(d => canGo(m, p.x, p.y, d) && (allowReverse || d !== OPP[p.dir]));
    if (!opts.length) return DIR_KEYS.filter(d => canGo(m, p.x, p.y, d));
    return opts;
  }

  function pickBest(g, opts, score, noise) {
    if (!opts.length) return null;
    if (opts.length > 1 && Math.random() < noise) return opts[Math.floor(Math.random() * opts.length)];
    let best = null, bs = Infinity;
    for (const d of opts) { const s = score(d) + Math.random() * 0.01; if (s < bs) { bs = s; best = d; } }
    return best;
  }

  function neighbor(m, p, d) { const v = DIRS[d]; return { x: wrapX(m, Math.round(p.x) + v[0]), y: Math.round(p.y) + v[1] }; }

  function hunterTarget(g, p) {
    const m = g.maze;
    const eater = g.players[g.eaterId];
    let et;
    if (g.fog) {
      if (!g.lastSeen) return wanderTarget(g, p);
      et = g.lastSeen;
      const here = tileOf(m, p);
      if (here.x === et.x && here.y === et.y) { g.lastSeen = null; return wanderTarget(g, p); }
    } else et = tileOf(m, eater);
    if (p.pers === 1 && eater.dir) {
      const d = DIRS[eater.dir];
      for (let k = 4; k >= 1; k--) {
        const t = { x: wrapX(m, et.x + d[0] * k), y: et.y + d[1] * k };
        if (isFloor(m, t.x, t.y)) return t;
      }
    }
    if (p.pers === 2) {
      const here = tileOf(m, p);
      if (dist(m, here, et) <= 7) {
        const lead = g.players.find(h => h.role === 'hunter' && h.pers === 0 && h.state === 'active');
        if (lead) {
          const l = tileOf(m, lead);
          const t = { x: wrapX(m, 2 * et.x - l.x), y: 2 * et.y - l.y };
          if (isFloor(m, t.x, t.y)) return t;
        }
      }
    }
    return et;
  }

  function wanderTarget(g, p) {
    const m = g.maze;
    let w = g.wander[p.id];
    const here = tileOf(m, p);
    if (!w || (w.x === here.x && w.y === here.y)) {
      const cands = [];
      for (const i of m.floor) if (g.pel[i]) cands.push(i);
      const list = cands.length ? cands : m.floor;
      const i = list[Math.floor(Math.random() * list.length)];
      w = { x: i % m.W, y: (i / m.W) | 0 };
      g.wander[p.id] = w;
    }
    return w;
  }

  function botHunterCenter(g, p) {
    const m = g.maze;
    const noise = BOT_NOISE[g.botLevel];
    const eater = g.players[g.eaterId];
    if (p.fright) {
      const et = tileOf(m, eater);
      p.next = pickBest(g, options(m, p, false), d => -dist(m, neighbor(m, p, d), et), 0.25);
    } else {
      const t = hunterTarget(g, p);
      p.next = pickBest(g, options(m, p, false), d => dist(m, neighbor(m, p, d), t), noise);
    }
  }

  function threats(g) {
    const m = g.maze;
    const list = [];
    for (const h of g.players) {
      if (h.role !== 'hunter' || h.fright) continue;
      if (h.state === 'active') list.push({ t: tileOf(m, h), extra: 0 });
      else if (h.state === 'leaving') list.push({ t: m.exit, extra: 2 });
    }
    return list;
  }

  function bfsFrom(g, pred) {
    const m = g.maze, out = new Uint16Array(m.N).fill(0xffff), q = new Int32Array(m.N);
    let h = 0, t = 0;
    for (const i of m.floor) if (pred(i)) { out[i] = 0; q[t++] = i; }
    while (h < t) {
      const c = q[h++], cx = c % m.W, cy = (c / m.W) | 0;
      for (const k of DIR_KEYS) {
        const d = DIRS[k], nx = wrapX(m, cx + d[0]), ny = cy + d[1];
        if (ny < 0 || ny >= m.H) continue;
        const n = ny * m.W + nx;
        if (m.cell[n] !== 0 || out[n] !== 0xffff) continue;
        out[n] = out[c] + 1; q[t++] = n;
      }
    }
    return out;
  }

  function minThreat(g, th, tile) {
    let md = 999;
    for (const h of th) md = Math.min(md, dist(g.maze, h.t, tile) + h.extra);
    return md;
  }

  function botEaterCenter(g, p) {
    const m = g.maze;
    const noise = BOT_NOISE[g.botLevel] * 0.5;
    const th = threats(g);
    const pd = bfsFrom(g, i => g.pel[i] > 0);
    const here = tileOf(m, p);
    const dangerNow = minThreat(g, th, here);
    const powd = dangerNow < 7 ? bfsFrom(g, i => g.pel[i] === 2) : null;
    const frightened = g.powerTime > 1.2 ? g.players.filter(h => h.role === 'hunter' && h.fright && h.state === 'active') : [];
    p.next = pickBest(g, options(m, p, true), d => {
      const n = neighbor(m, p, d), ni = idx(m, n.x, n.y);
      let v = 0;
      let mt = 999;
      for (const h of th) {
        const dh = dist(m, h.t, n) + h.extra;
        mt = Math.min(mt, dh);
        if (dh < 7) v += (7 - dh) * (7 - dh) * 6;
      }
      if (mt <= 1) v += 1000;
      v += Math.min(pd[ni], 60) * 2;
      if (powd && powd[ni] !== 0xffff) v += powd[ni] * 3;
      for (const f of frightened) {
        const df = dist(m, tileOf(m, f), n);
        if (df < 10) v += df * 4 - 40;
      }
      if (d === OPP[p.dir]) v += 3;
      return v;
    }, noise);
  }

  function botEaterTick(g, p) {
    // Recuar no meio do corredor se um caçador aparecer bem na frente.
    const m = g.maze;
    if (!p.dir) return;
    const th = threats(g);
    if (!th.length) return;
    const d = DIRS[p.dir];
    const ahead = { x: wrapX(m, Math.round(p.x + d[0] * 0.5)), y: Math.round(p.y + d[1] * 0.5) };
    const behind = { x: wrapX(m, Math.round(p.x - d[0] * 0.5)), y: Math.round(p.y - d[1] * 0.5) };
    if (!isFloor(m, ahead.x, ahead.y) || !isFloor(m, behind.x, behind.y)) return;
    if (minThreat(g, th, ahead) <= 1 && minThreat(g, th, behind) >= 2) p.next = OPP[p.dir];
  }

  // ---------- regras ----------
  function eatAt(g, p) {
    const m = g.maze, i = idx(m, p.x, p.y), v = g.pel[i];
    if (!v) return;
    g.pel[i] = 0; g.pelletsLeft--; g.pelDirty = true;
    if (v === 1) { p.score += PELLET_PTS; g.events.push({ type: 'pellet' }); }
    else {
      p.score += POWER_PTS;
      g.powerMax = Math.max(3, 7 - (g.round - 1) * 0.5);
      g.powerTime = g.powerMax; g.chain = 0;
      for (const h of g.players) {
        if (h.role !== 'hunter' || h.state === 'eyes' || h.state === 'entering') continue;
        h.fright = true;
        if (h.kind === 'bot' && h.state === 'active' && h.dir) h.next = OPP[h.dir];
      }
      g.events.push({ type: 'power', x: p.x, y: p.y });
    }
  }

  function checkWin(g) {
    let best = -1;
    for (const p of g.players) if (p.score >= g.target && (best < 0 || p.score > g.players[best].score)) best = p.id;
    if (best >= 0) {
      g.phase = 'over'; g.winner = best;
      g.events.push({ type: 'over', winner: best });
      return true;
    }
    return false;
  }

  function updatePlayer(g, p, dt) {
    const m = g.maze;
    if (p.role === 'eater') {
      if (p.kind === 'bot') botEaterTick(g, p);
      gridMove(g, p, SPEED.eater * dt, q => {
        eatAt(g, q);
        if (q.kind === 'bot') botEaterCenter(g, q);
      });
      return;
    }
    switch (p.state) {
      case 'house':
        if (g.playTime >= p.releaseAt) p.state = 'leaving';
        break;
      case 'leaving': {
        let rem = SPEED.house * dt;
        if (Math.abs(p.x - m.door.x) > 1e-6 && Math.abs(p.y - m.houseY) > 1e-6) rem = moveToward(p, p.x, m.houseY, rem);
        if (rem > 0) rem = moveToward(p, m.door.x, Math.abs(p.x - m.door.x) > 1e-6 ? m.houseY : p.y, rem);
        if (rem > 0 && Math.abs(p.x - m.door.x) < 1e-6) rem = moveToward(p, m.exit.x, m.exit.y, rem);
        if (p.x === m.exit.x && p.y === m.exit.y) {
          p.state = 'active';
          if (p.kind === 'bot') p.dir = Math.random() < 0.5 ? 'left' : 'right';
          else p.dir = (p.next === 'left' || p.next === 'right') ? p.next : 'left';
        }
        break;
      }
      case 'active': {
        const inTunnel = m.tun[idx(m, Math.round(p.x), Math.round(p.y))];
        const sp = p.fright ? SPEED.fright : inTunnel ? SPEED.tunnel : SPEED.hunter;
        gridMove(g, p, sp * dt, q => { if (q.kind === 'bot') botHunterCenter(g, q); });
        break;
      }
      case 'eyes': {
        gridMove(g, p, SPEED.eyes * dt, q => {
          if (q.x === m.exit.x && q.y === m.exit.y) { q.state = 'entering'; return false; }
          q.next = pickBest(g, options(m, q, true), d => dist(m, neighbor(m, q, d), m.exit), 0);
        });
        break;
      }
      case 'entering': {
        const rem = moveToward(p, m.door.x, m.houseY, SPEED.eyes * 0.5 * dt);
        if (rem > 0 || (p.x === m.door.x && p.y === m.houseY)) { p.state = 'leaving'; p.fright = false; }
        break;
      }
    }
  }

  function collisions(g) {
    const m = g.maze, e = g.players[g.eaterId];
    for (const h of g.players) {
      if (h.role !== 'hunter' || h.state !== 'active') continue;
      if (euclid(m, e, h) > 0.72) continue;
      if (h.fright) {
        h.state = 'eyes'; h.fright = false;
        const pts = Math.min(1600, 200 * Math.pow(2, g.chain));
        g.chain++;
        e.score += pts;
        g.events.push({ type: 'eatHunter', x: h.x, y: h.y, pts, by: e.id, victim: h.id });
        if (checkWin(g)) return;
      } else {
        if (g.classic) {
          // Modo clássico: o Devorador perde uma vida e continua sendo o Devorador.
          g.lives--;
          g.phase = 'caught'; g.timer = 1.8; g.catcher = h.id;
          g.events.push({ type: 'caught', x: e.x, y: e.y, by: h.id, victim: e.id, pts: 0, lives: g.lives });
          return;
        }
        // Captura! Os 1.600 pontos passam do Devorador para quem pegou.
        const bonus = Math.min(CAPTURE_BONUS, e.score);
        e.score -= bonus; h.score += bonus;
        g.phase = 'caught'; g.timer = 1.8; g.catcher = h.id;
        g.events.push({ type: 'caught', x: e.x, y: e.y, by: h.id, victim: e.id, pts: bonus });
        checkWin(g);
        return;
      }
    }
  }

  // Câmera de cada Caçador: um recorte do mapa que segue o Caçador (presa nas bordas).
  function cameraRect(m, p) {
    const L = Math.max(0, Math.min(m.W - VIEW.w, p.x + 0.5 - VIEW.w / 2));
    const T = Math.max(0, Math.min(m.H - VIEW.h, p.y + 0.5 - VIEW.h / 2));
    return { L, T, w: VIEW.w, h: VIEW.h };
  }
  function inView(r, e, margin) {
    margin = margin || 0;
    const ex = e.x + 0.5, ey = e.y + 0.5;
    return ex >= r.L - margin && ex <= r.L + r.w + margin && ey >= r.T - margin && ey <= r.T + r.h + margin;
  }

  // Os bots caçadores só sabem onde o Devorador está se ele aparece na tela de algum Caçador.
  function updateVision(g) {
    if (!g.fog) return;
    const m = g.maze, e = g.players[g.eaterId];
    const margin = g.botLevel === 'hard' ? 1 : 0;
    for (const h of g.players) {
      if (h.role !== 'hunter') continue;
      if (inView(cameraRect(m, h), e, margin)) { g.lastSeen = tileOf(m, e); return; }
    }
  }

  function step(g, dt) {
    if (g.phase === 'over') return;
    g.time += dt;
    if (g.phase === 'countdown') {
      g.timer -= dt;
      if (g.timer <= 0) { g.phase = 'play'; g.events.push({ type: 'go' }); }
      return;
    }
    if (g.phase === 'caught') {
      g.timer -= dt;
      if (g.timer <= 0) {
        if (g.classic) {
          g.catcher = -1;
          if (g.lives <= 0) {
            g.phase = 'over'; g.winner = -1;
            g.events.push({ type: 'over', winner: -1, lost: true });
            return;
          }
          resetPositions(g);
          g.phase = 'countdown'; g.timer = 2.2;
          return;
        }
        const old = g.eaterId, catcher = g.players[g.catcher];
        let next = g.catcher, drawn = false;
        if (g.botHandoff && catcher.kind === 'bot') {
          // Opção: o bot não vira o Devorador; sorteia um jogador humano entre os Caçadores.
          const cands = g.players.filter(p => p.kind === 'human' && p.id !== old);
          if (cands.length) { next = cands[Math.floor(Math.random() * cands.length)].id; drawn = true; }
        }
        g.eaterId = next; g.catcher = -1;
        resetPositions(g);
        g.phase = 'countdown'; g.timer = g.handoff + (drawn ? 0.8 : 0);
        g.events.push({ type: 'newEater', eater: g.eaterId, drawn, by: catcher.id });
      }
      return;
    }
    if (g.phase === 'clear') {
      g.timer -= dt;
      if (g.timer <= 0) {
        g.round++;
        g.mazeIdx = (g.mazeIdx + 1) % MAZES.length;
        loadMaze(g); resetPositions(g);
        g.phase = 'countdown'; g.timer = 2.5;
        g.events.push({ type: 'newMaze', maze: g.mazeIdx });
      }
      return;
    }
    g.playTime += dt;
    if (g.powerTime > 0) {
      g.powerTime -= dt;
      if (g.powerTime <= 0) { g.powerTime = 0; for (const h of g.players) h.fright = false; }
    }
    const order = [g.eaterId].concat([0, 1, 2, 3].filter(i => i !== g.eaterId));
    for (const i of order) {
      updatePlayer(g, g.players[i], dt);
      if (g.phase !== 'play') return;
      if (i === g.eaterId && checkWin(g)) return;
      collisions(g);
      if (g.phase !== 'play') return;
    }
    updateVision(g);
    if (g.pelletsLeft <= 0) {
      g.phase = 'clear'; g.timer = 2.2;
      g.events.push({ type: 'clear' });
    }
  }

  function pelletString(g) {
    if (g.pelDirty) {
      let s = '';
      for (let i = 0; i < g.pel.length; i++) s += g.pel[i];
      g.pelStr = s; g.pelDirty = false;
    }
    return g.pelStr;
  }

  function snapshot(g, keepEvents) {
    const r = v => Math.round(v * 1000) / 1000;
    return {
      t: r(g.time), maze: g.mazeIdx, phase: g.phase, timer: r(g.timer),
      power: r(g.powerTime), powerMax: g.powerMax, round: g.round, target: g.target,
      eater: g.eaterId, catcher: g.catcher, winner: g.winner, fog: g.fog, handoff: g.handoff,
      classic: g.classic, lives: g.lives, botHandoff: g.botHandoff,
      pellets: pelletString(g), left: g.pelletsLeft,
      players: g.players.map(p => ({
        x: r(p.x), y: r(p.y), dir: p.dir, role: p.role, state: p.state, fr: p.fright,
        score: p.score, kind: p.kind, name: p.name, mv: p.moving,
      })),
      events: keepEvents ? g.events.slice() : g.events.splice(0),
    };
  }

  return {
    DIRS, DIR_KEYS, OPP, PLAYER_COLORS, PLAYER_NAMES, CAPTURE_BONUS, VIEW, MAZES, cameraRect, inView,
    createGame, step, setInput, setKind, snapshot, euclid,
  };
});

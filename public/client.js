(() => {
  'use strict';
  const C = window.MazeCore;
  const $ = s => document.querySelector(s);
  const COLORS = C.PLAYER_COLORS;
  const SCREENS = ['menu', 'local', 'online', 'lobby', 'tvsetup', 'tvlobby', 'phone', 'help', 'game'];
  const isTouch = matchMedia('(pointer: coarse)').matches || 'ontouchstart' in window;

  function show(id) {
    for (const s of SCREENS) $('#' + s).classList.toggle('hidden', s !== id);
    current = id;
    $('#pad').classList.toggle('hidden', !(id === 'game' && isTouch));
    if (id === 'game') { resize(); }
    fitScreen();
  }
  let current = 'menu';
  document.body.classList.toggle('touch', isTouch);

  // Celular: o menu atual inteiro cabe na tela (reduzido), com bordas pretas em volta.
  function fitScreen() {
    document.body.classList.toggle('ingame', current === 'game');
    document.body.classList.toggle('menus', isTouch && current !== 'game');
    for (const id of SCREENS) if (id !== current) $('#' + id).classList.remove('fit');
    if (!isTouch || current === 'game') return;
    const el = $('#' + current);
    const dw = window.innerWidth > window.innerHeight ? 760 : 440;
    el.classList.add('fit');
    el.style.setProperty('--dw', dw + 'px');
    const k = Math.min(window.innerWidth / dw, window.innerHeight / el.offsetHeight, 1.6) * 0.97;
    el.style.setProperty('--k', k.toFixed(4));
  }
  const fitObserver = new ResizeObserver(() => fitScreen());
  for (const id of SCREENS) if (id !== 'game') fitObserver.observe($('#' + id));
  window.addEventListener('resize', fitScreen);

  // Tela cheia (computador): botão nos menus, botão no jogo e tecla F.
  const fsOk = !!(document.fullscreenEnabled || document.webkitFullscreenEnabled);
  document.body.classList.toggle('no-fs', !fsOk);
  function isFs() { return !!(document.fullscreenElement || document.webkitFullscreenElement); }
  function toggleFs() {
    if (!fsOk) return;
    if (isFs()) (document.exitFullscreen || document.webkitExitFullscreen).call(document);
    else {
      const el = document.documentElement, req = el.requestFullscreen || el.webkitRequestFullscreen;
      try { Promise.resolve(req.call(el)).catch(() => {}); } catch (e) {}
    }
  }
  function fsLabels() {
    $('#btn-fs-menu').textContent = isFs() ? '✕ Sair da tela cheia' : '⛶ Tela cheia';
    $('#btn-fs').textContent = isFs() ? '✕' : '⛶';
  }
  $('#btn-fs-menu').addEventListener('click', toggleFs);
  $('#btn-fs').addEventListener('click', toggleFs);
  document.addEventListener('fullscreenchange', fsLabels);
  document.addEventListener('webkitfullscreenchange', fsLabels);
  window.addEventListener('keydown', e => {
    if (e.code === 'KeyF' && !/^(INPUT|SELECT|TEXTAREA)$/.test(e.target.tagName)) { e.preventDefault(); toggleFs(); }
  });
  document.querySelectorAll('[data-go]').forEach(b => b.addEventListener('click', () => { Sfx.unlock(); show(b.dataset.go); }));

  // ================= SOM =================
  const Sfx = {
    ctx: null, on: localStorage.getItem('lv-mute') !== '1', wak: 0, lastPellet: 0,
    unlock() { if (!this.ctx) { try { this.ctx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {} } if (this.ctx && this.ctx.state === 'suspended') this.ctx.resume(); },
    tone(f1, f2, dur, type, vol, delay) {
      if (!this.on || !this.ctx) return;
      const c = this.ctx, t = c.currentTime + (delay || 0);
      const o = c.createOscillator(), g = c.createGain();
      o.type = type || 'square'; o.frequency.setValueAtTime(f1, t);
      if (f2) o.frequency.exponentialRampToValueAtTime(f2, t + dur);
      g.gain.setValueAtTime(vol || 0.06, t); g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g); g.connect(c.destination); o.start(t); o.stop(t + dur + 0.02);
    },
    play(n) {
      switch (n) {
        case 'pellet': { const now = performance.now(); if (now - this.lastPellet < 70) return; this.lastPellet = now; this.wak ^= 1; this.tone(this.wak ? 520 : 390, this.wak ? 380 : 520, 0.07, 'triangle', 0.07); break; }
        case 'power': this.tone(200, 900, 0.35, 'sawtooth', 0.05); break;
        case 'eat': this.tone(300, 1400, 0.22, 'square', 0.05); break;
        case 'caught': this.tone(900, 90, 0.7, 'sawtooth', 0.07); this.tone(600, 60, 0.7, 'square', 0.04, 0.1); break;
        case 'tick': this.tone(660, 0, 0.08, 'square', 0.05); break;
        case 'go': this.tone(880, 1320, 0.2, 'square', 0.06); break;
        case 'spin': this.tone(1200, 0, 0.03, 'square', 0.03); break;
        case 'clear': [523, 659, 784, 1046].forEach((f, i) => this.tone(f, 0, 0.14, 'square', 0.05, i * 0.1)); break;
        case 'win': [523, 659, 784, 1046, 784, 1046].forEach((f, i) => this.tone(f, 0, 0.18, 'square', 0.06, i * 0.13)); break;
      }
    },
  };
  $('#btn-mute').textContent = Sfx.on ? '🔊' : '🔇';
  $('#btn-mute').addEventListener('click', () => { Sfx.on = !Sfx.on; localStorage.setItem('lv-mute', Sfx.on ? '0' : '1'); $('#btn-mute').textContent = Sfx.on ? '🔊' : '🔇'; });

  // ================= ESTADO =================
  let mode = null;          // 'local' | 'online'
  let game = null;          // partida local
  let schemes = [];         // controle de cada slot local
  let localOpts = null;
  let paused = false;
  let ws = null, mySlot = -1, lobby = null, pendingAction = null;
  let netRole = null, msgEl = '#o-msg', tvLobby = null, waitPhone = false, tvLinkCode = '';
  const NET_MODES = ['online', 'tv', 'phone'];
  let snaps = [], clockOffset = null, lastSnap = null;
  let popups = [], bannerUntil = 0, roulette = null, shake = 0, overShown = false;

  // ================= SETUP LOCAL =================
  const SCHEMES = [
    ['bot', '🤖 Bot'], ['all', '🕹️ Humano (setas / WASD / toque / controle)'],
    ['arrows', '⌨️ Humano: setas'], ['wasd', '⌨️ Humano: WASD'], ['ijkl', '⌨️ Humano: IJKL'],
    ['pad0', '🎮 Humano: controle 1'], ['pad1', '🎮 Humano: controle 2'], ['pad2', '🎮 Humano: controle 3'], ['pad3', '🎮 Humano: controle 4'],
  ];
  const saved = JSON.parse(localStorage.getItem('lv-local') || 'null');
  schemes = (saved && saved.schemes) || ['all', 'bot', 'bot', 'bot'];
  function buildLocalSlots() {
    const box = $('#local-slots');
    box.innerHTML = '';
    for (let i = 0; i < 4; i++) {
      const row = document.createElement('div');
      row.className = 'slot'; row.style.setProperty('--c', COLORS[i]);
      row.innerHTML = `<span class="sw"></span><span class="nm">P${i + 1} ${C.PLAYER_NAMES[i]}</span>`;
      const sel = document.createElement('select');
      for (const [v, t] of SCHEMES) { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o); }
      sel.value = schemes[i];
      sel.addEventListener('change', () => { schemes[i] = sel.value; });
      row.appendChild(sel);
      box.appendChild(row);
    }
  }
  buildLocalSlots();
  if (saved) {
    $('#l-target').value = saved.target; $('#l-bot').value = saved.bot; $('#l-fog').value = saved.fog === 'off' ? 'off' : 'on';
    $('#l-handoff').value = saved.handoff ? '1' : '0'; $('#l-classic').value = saved.classic ? '1' : '0';
  }

  $('#l-start').addEventListener('click', () => {
    Sfx.unlock();
    localOpts = { target: +$('#l-target').value, bot: $('#l-bot').value, fog: $('#l-fog').value, handoff: $('#l-handoff').value === '1', classic: $('#l-classic').value === '1' };
    localStorage.setItem('lv-local', JSON.stringify(Object.assign({ schemes }, localOpts)));
    startLocal();
  });

  function startLocal() {
    const humans = schemes.filter(s => s !== 'bot').length;
    const fog = localOpts.fog !== 'off';
    game = C.createGame({
      slots: schemes.map((s, i) => ({ kind: s === 'bot' ? 'bot' : 'human', name: s === 'bot' ? 'Bot ' + C.PLAYER_NAMES[i] : C.PLAYER_NAMES[i] })),
      target: localOpts.target, botLevel: localOpts.bot, fog, botHandoff: localOpts.handoff, classic: localOpts.classic,
    });
    mode = 'local'; paused = false; resetView();
    show('game');
  }

  function resetView() {
    popups = []; roulette = null; overShown = false; snaps = []; clockOffset = null; lastSnap = null;
    $('#overlay').classList.add('hidden'); $('#banner').classList.add('hidden');
    hudKey = '';
  }

  // ================= ENTRADA =================
  const KEYS = {
    arrows: { ArrowUp: 'up', ArrowDown: 'down', ArrowLeft: 'left', ArrowRight: 'right' },
    wasd: { KeyW: 'up', KeyS: 'down', KeyA: 'left', KeyD: 'right' },
    ijkl: { KeyI: 'up', KeyK: 'down', KeyJ: 'left', KeyL: 'right' },
  };
  function schemeKeys(s) { return s === 'all' ? Object.assign({}, KEYS.arrows, KEYS.wasd) : KEYS[s]; }

  window.addEventListener('keydown', e => {
    if (current !== 'game') return;
    if (e.code === 'Escape' || e.code === 'KeyP') { if (mode === 'local') togglePause(); else togglePause(); return; }
    let used = false;
    if (mode === 'local' && game) {
      schemes.forEach((s, i) => { const k = schemeKeys(s); if (k && k[e.code]) { C.setInput(game, i, k[e.code]); used = true; } });
    } else if (mode === 'tv') {
      tvSchemes.forEach((s, i) => { const k = KEYS[s]; if (k && k[e.code]) { used = true; if (!lastSnap || i !== lastSnap.eater) wsSend({ t: 'input', slot: i, dir: k[e.code] }); } });
    } else if (mode === 'online' || mode === 'phone') {
      const d = KEYS.arrows[e.code] || KEYS.wasd[e.code] || KEYS.ijkl[e.code];
      if (d) { sendInput(d); used = true; }
    }
    if (used || e.code.startsWith('Arrow') || e.code === 'Space') e.preventDefault();
  });

  function touchDir(d) {
    Sfx.unlock();
    if (mode === 'local' && game) schemes.forEach((s, i) => { if (s === 'all') C.setInput(game, i, d); });
    else if (mode === 'online' || mode === 'phone') sendInput(d);
  }
  function sendInput(d) {
    if (ws && ws.readyState === 1) ws.send(JSON.stringify({ t: 'input', dir: d }));
  }
  document.querySelectorAll('#pad button').forEach(b => b.addEventListener('pointerdown', e => { e.preventDefault(); touchDir(b.dataset.dir); }));
  let sw = null;
  const stage = $('#stage');
  stage.addEventListener('touchstart', e => { const t = e.touches[0]; sw = { x: t.clientX, y: t.clientY }; }, { passive: true });
  stage.addEventListener('touchmove', e => {
    if (!sw) return;
    const t = e.touches[0], dx = t.clientX - sw.x, dy = t.clientY - sw.y;
    if (Math.max(Math.abs(dx), Math.abs(dy)) > 24) {
      touchDir(Math.abs(dx) > Math.abs(dy) ? (dx > 0 ? 'right' : 'left') : (dy > 0 ? 'down' : 'up'));
      sw = { x: t.clientX, y: t.clientY };
    }
    e.preventDefault();
  }, { passive: false });

  const padState = [null, null, null, null];
  function pollPads() {
    const pads = navigator.getGamepads ? navigator.getGamepads() : [];
    for (let p = 0; p < 4; p++) {
      const gp = pads[p];
      if (!gp) continue;
      let d = null;
      const b = i => gp.buttons[i] && gp.buttons[i].pressed;
      if (b(12)) d = 'up'; else if (b(13)) d = 'down'; else if (b(14)) d = 'left'; else if (b(15)) d = 'right';
      else {
        const ax = gp.axes[0] || 0, ay = gp.axes[1] || 0;
        if (Math.max(Math.abs(ax), Math.abs(ay)) > 0.5) d = Math.abs(ax) > Math.abs(ay) ? (ax > 0 ? 'right' : 'left') : (ay > 0 ? 'down' : 'up');
      }
      if (b(9) && !padState[p + '_start']) { padState[p + '_start'] = true; togglePause(); } else if (!b(9)) padState[p + '_start'] = false;
      if (!d || d === padState[p]) { padState[p] = d; continue; }
      padState[p] = d;
      if (mode === 'local' && game) schemes.forEach((s, i) => { if (s === 'pad' + p || (s === 'all' && !schemes.includes('pad' + p))) C.setInput(game, i, d); });
      else if (mode === 'tv') tvSchemes.forEach((s, i) => { if (s === 'pad' + p && (!lastSnap || i !== lastSnap.eater)) wsSend({ t: 'input', slot: i, dir: d }); });
      else if (mode === 'online' || mode === 'phone') sendInput(d);
    }
  }

  // ================= PAUSA / FIM =================
  $('#btn-pause').addEventListener('click', togglePause);
  function togglePause() {
    if (current !== 'game') return;
    const snap = lastSnap;
    if (snap && snap.phase === 'over') return;
    if (mode === 'local') {
      paused = !paused;
      if (paused) overlay(`<h3>Pausado</h3><div class="row wrap"><button id="ov-resume" class="big">Continuar</button><button id="ov-restart" class="ghost">Reiniciar</button><button id="ov-menu" class="ghost">Menu</button></div>`);
      else hideOverlay();
    } else {
      if (!$('#overlay').classList.contains('hidden')) return hideOverlay();
      overlay(`<h3>Menu</h3><p class="muted">A partida online continua rodando.</p><div class="row wrap"><button id="ov-resume" class="big">Voltar ao jogo</button><button id="ov-quit" class="ghost">Sair da sala</button></div>`);
    }
  }
  function overlay(html) {
    const o = $('#overlay');
    o.innerHTML = html; o.classList.remove('hidden');
    const on = (id, fn) => { const b = o.querySelector('#' + id); if (b) b.addEventListener('click', fn); };
    on('ov-resume', () => { paused = false; hideOverlay(); });
    on('ov-restart', () => startLocal());
    on('ov-menu', () => { game = null; mode = null; show('local'); });
    on('ov-quit', () => quitNet());
    on('ov-again', () => { if (mode === 'local') startLocal(); else wsSend({ t: 'start' }); });
    on('ov-lobby', () => wsSend({ t: 'lobby' }));
  }
  function hideOverlay() { $('#overlay').classList.add('hidden'); }

  function showGameOver(s) {
    if (overShown) return;
    overShown = true;
    const w = s.winner;
    const rank = s.players.map((p, i) => ({ p, i })).sort((a, b) => b.p.score - a.p.score);
    let btns;
    if (mode === 'local') btns = `<button id="ov-again" class="big">Jogar de novo</button><button id="ov-menu" class="ghost">Menu</button>`;
    else if (mode === 'tv') btns = `<button id="ov-again" class="big">Jogar de novo</button><button id="ov-lobby" class="ghost">Voltar à sala</button>`;
    else if (mode === 'phone') btns = `<p class="muted">Aguardando a TV…</p>`;
    else if (lobby && lobby.host === mySlot) btns = `<button id="ov-again" class="big">Jogar de novo</button><button id="ov-lobby" class="ghost">Voltar à sala</button>`;
    else btns = `<p class="muted">Aguardando o anfitrião…</p><button id="ov-quit" class="ghost">Sair da sala</button>`;
    const title = w < 0
      ? `<h3 style="color:#ff6070">Fim de jogo!</h3><p class="muted">Os Caçadores pegaram você 3 vezes. Pontuação: <b>${s.players[s.eater].score}</b></p>`
      : `<h3 style="color:${COLORS[w]}">${esc(s.players[w].name)} venceu!</h3>`;
    overlay(`${title}
      <div class="rank">${rank.map((r, k) => `<div style="--c:${COLORS[r.i]}"><span>${k + 1}º · P${r.i + 1} ${esc(r.p.name)}</span><span>${r.p.score}</span></div>`).join('')}</div>
      <div class="row wrap">${btns}</div>`);
  }

  function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c])); }

  // ================= EVENTOS =================
  function banner(text, color, ms) {
    const b = $('#banner');
    b.textContent = text; b.style.borderColor = color || '#ffd23f'; b.style.color = color || '#fff';
    b.classList.remove('hidden');
    bannerUntil = performance.now() + (ms || 1500);
  }
  function pname(s, i) { return 'P' + (i + 1) + ' ' + s.players[i].name; }
  function handleEvents(evs, s) {
    for (const e of evs) {
      switch (e.type) {
        case 'start': roulette = { t0: performance.now(), final: e.eater, dur: 2400, last: -1 }; break;
        case 'go': Sfx.play('go'); break;
        case 'pellet': Sfx.play('pellet'); break;
        case 'power': Sfx.play('power'); break;
        case 'eatHunter':
          Sfx.play('eat');
          popups.push({ x: e.x, y: e.y, text: '+' + e.pts, color: COLORS[e.by], t0: performance.now() });
          break;
        case 'caught':
          Sfx.play('caught'); shake = 14;
          if (s.classic) {
            banner(e.lives > 0 ? `${pname(s, e.by)} pegou você!  ${'❤️'.repeat(e.lives)} restante${e.lives > 1 ? 's' : ''}` : 'Você perdeu a última vida!', COLORS[e.by], 1800);
            break;
          }
          popups.push({ x: e.x, y: e.y, text: '+' + e.pts, color: COLORS[e.by], t0: performance.now(), big: true });
          banner(`${pname(s, e.by)} pegou ${pname(s, e.victim)}!  +${e.pts}`, COLORS[e.by], 1800);
          break;
        case 'newEater':
          if ((mode === 'tv' || mode === 'phone') && s.players[e.eater].kind === 'human') {
            banner(`${e.drawn ? '🎲 Sorteado! ' : ''}📱 Passe o celular para ${pname(s, e.eater)}!`, COLORS[e.eater], 4200);
            if (mode === 'phone') try { navigator.vibrate && navigator.vibrate([200, 100, 200]); } catch (err) {}
          } else if (e.drawn) banner(`🎲 Sorteio: ${pname(s, e.eater)} é o Devorador!`, COLORS[e.eater], 2600);
          else banner(`${pname(s, e.eater)} é o Devorador!`, COLORS[e.eater], 2000);
          break;
        case 'clear': Sfx.play('clear'); banner('Labirinto limpo!', '#ffd23f', 2000); break;
        case 'newMaze': banner('Labirinto: ' + C.MAZES[e.maze].name, C.MAZES[e.maze].def.wall, 2200); break;
        case 'over': Sfx.play('win'); break;
      }
    }
  }

  // ================= ONLINE =================
  const defaultWs = /^https?:$/.test(location.protocol) ? (location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host : '';
  // Sem endereço de servidor = online direto entre navegadores (funciona no itch.io).
  $('#o-server').value = localStorage.getItem('lv-server') || '';
  let p2pHosting = false;
  fetch('lan').then(r => r.json()).then(j => { if (j && j.server === 'labirinto-voraz' && !$('#o-server').value) $('#o-server').value = defaultWs; }).catch(() => {});
  $('#o-name').value = localStorage.getItem('lv-name') || '';
  const params = new URLSearchParams(location.search);
  if (params.get('sala')) { $('#o-code').value = params.get('sala').toUpperCase(); show('online'); }

  if (/claude|anthropic/.test(location.hostname)) {
    $('#o-msg').textContent = 'Nesta página do Claude o online fica desativado. Jogue pelo itch.io ou pelo servidor do jogo (npm start) para ter o online.';
    $('#o-create').disabled = $('#o-join').disabled = true;
  }
  $('#o-create').addEventListener('click', () => connect({ t: 'create' }));
  $('#o-join').addEventListener('click', () => {
    const code = $('#o-code').value.trim().toUpperCase();
    if (code.length !== 4) return msg('Digite o código de 4 letras da sala.');
    connect({ t: 'join', code });
  });
  function msg(t) { $(msgEl).textContent = t || ''; }
  function wsSend(m) { if (ws && ws.readyState === 1) ws.send(JSON.stringify(m)); }

  function connect(action) {
    const name = $('#o-name').value.trim();
    localStorage.setItem('lv-name', name);
    action.name = name;
    const url = $('#o-server').value.trim();
    localStorage.setItem('lv-server', url === defaultWs ? '' : url);
    openWs(action, 'online', '#o-msg');
  }

  function backScreen() { return netRole === 'tv' ? 'tvsetup' : netRole === 'phone' ? 'phone' : 'online'; }

  function openWs(action, role, msgSel) {
    Sfx.unlock();
    msgEl = msgSel;
    const url = $('#o-server').value.trim();
    const creating = action.t === 'create' || action.t === 'createTV';
    if (!url && !MazeNet.available()) { msg('Não foi possível carregar a biblioteca de conexão (lib/peerjs.min.js).'); return; }
    if (ws) { ws.onclose = null; ws.close(); ws = null; }
    netRole = role;
    p2pHosting = !url && creating;
    msg(creating ? 'Criando sala…' : 'Conectando…');
    try {
      // servidor próprio → WebSocket; sem servidor → quem cria a sala vira o anfitrião (WebRTC)
      ws = url ? MazeNet.websocket(url) : creating ? MazeNet.host() : MazeNet.guest(action.code);
    } catch (e) { msg('Endereço inválido.'); return; }
    pendingAction = action;
    ws.onopen = () => { msg(''); ws.send(JSON.stringify(pendingAction)); };
    ws.onerror = e => msg(typeof e === 'string' ? e : 'Não foi possível conectar.');
    ws.onclose = () => {
      ws = null;
      if (NET_MODES.includes(mode) || ['lobby', 'tvlobby'].includes(current) || (current === 'phone' && !$('#ph-wait').classList.contains('hidden'))) {
        mode = null; show(backScreen()); resetPhoneUi(); msg('Conexão perdida com a sala.');
      }
    };
    ws.onmessage = ev => {
      let m; try { m = JSON.parse(ev.data); } catch (e) { return; }
      switch (m.t) {
        case 'error':
          if (netRole === 'phone' && (mode === 'phone' || current === 'phone')) { mode = null; show('phone'); resetPhoneUi(); }
          msg(m.msg); break;
        case 'joined': mySlot = m.slot; show('lobby'); break;
        case 'lobby':
          lobby = m; renderLobby();
          if (!m.inGame && current === 'game') { mode = null; show('lobby'); }
          break;
        case 'tvlobby':
          if (netRole === 'tv') {
            tvLobby = m; renderTvLobby();
            if (!m.inGame && current !== 'tvlobby') { mode = null; show('tvlobby'); }
          } else if (netRole === 'phone' && !m.inGame && current === 'game') { mode = null; show('phone'); }
          break;
        case 'phonejoined':
          $('#ph-joinbox').classList.add('hidden'); $('#ph-wait').classList.remove('hidden');
          $('#ph-code-shown').textContent = m.code; show('phone');
          break;
        case 'start': mode = netRole; resetView(); show('game'); break;
        case 'state': waitPhone = !!m.waitPhone; onState(m.s); break;
      }
    };
  }
  function quitNet() {
    const back = backScreen();
    wsSend({ t: 'leave' });
    mode = null; lobby = null; tvLobby = null; mySlot = -1;
    if (ws) { ws.onclose = null; ws.close(); ws = null; }
    resetPhoneUi();
    show(back);
  }
  const quitOnline = quitNet;

  // ================= MODO TV + CELULAR =================
  let tvSchemes = (() => { try { return JSON.parse(localStorage.getItem('lv-tv')) || null; } catch (e) { return null; } })() || ['arrows', 'wasd', 'bot', 'bot'];
  const HINTS = { arrows: 'setas', wasd: 'WASD', ijkl: 'IJKL', pad0: 'controle 1', pad1: 'controle 2', pad2: 'controle 3', pad3: 'controle 4' };
  (function buildTvSlots() {
    const box = $('#tv-slots');
    for (let i = 0; i < 4; i++) {
      const row = document.createElement('div');
      row.className = 'slot'; row.style.setProperty('--c', COLORS[i]);
      row.innerHTML = `<span class="sw"></span><span class="nm">P${i + 1} ${C.PLAYER_NAMES[i]}</span>`;
      const sel = document.createElement('select');
      for (const [v, t] of SCHEMES) if (v !== 'all') { const o = document.createElement('option'); o.value = v; o.textContent = t; sel.appendChild(o); }
      sel.value = tvSchemes[i];
      sel.addEventListener('change', () => { tvSchemes[i] = sel.value; });
      row.appendChild(sel);
      box.appendChild(row);
    }
  })();
  $('#tv-create').addEventListener('click', () => {
    if (!tvSchemes.some(s => s !== 'bot')) { msgEl = '#tv-msg'; return msg('Coloque pelo menos um jogador humano.'); }
    localStorage.setItem('lv-tv', JSON.stringify(tvSchemes));
    openWs({ t: 'createTV', kinds: tvSchemes.map(s => s === 'bot' ? 'bot' : 'human'), settings: { target: +$('#tv-target').value, botLevel: $('#tv-bot').value, botHandoff: $('#tv-handoff').value === '1', classic: $('#tv-classic').value === '1' } }, 'tv', '#tv-msg');
  });
  $('#tvl-start').addEventListener('click', () => { Sfx.unlock(); wsSend({ t: 'start' }); });
  $('#tvl-leave').addEventListener('click', quitNet);
  $('#tvl-copy').addEventListener('click', () => { navigator.clipboard && navigator.clipboard.writeText($('#tvl-link').value).catch(() => {}); $('#tvl-copy').textContent = 'Copiado!'; setTimeout(() => $('#tvl-copy').textContent = 'Copiar', 1500); });

  async function phoneLink(code) {
    let origin = location.origin;
    if (/^(localhost|127\.|\[::1\])/.test(location.hostname)) {
      try { const j = await (await fetch('lan')).json(); if (j.ips && j.ips[0]) origin = location.protocol + '//' + j.ips[0] + (location.port ? ':' + location.port : ''); } catch (e) {}
    }
    return origin + location.pathname + '?tv=' + code;
  }
  function renderTvLobby() {
    const m = tvLobby;
    $('#tvl-code').textContent = m.code;
    if (tvLinkCode !== m.code) {
      tvLinkCode = m.code;
      phoneLink(m.code).then(link => {
        $('#tvl-link').value = link;
        try { const q = qrcode(0, 'M'); q.addData(link); q.make(); $('#tvl-qr').innerHTML = q.createSvgTag({ cellSize: 5, margin: 2, scalable: true }); }
        catch (e) { $('#tvl-qr').style.display = 'none'; }
      });
    }
    const st = $('#tvl-phone');
    st.textContent = m.phone ? '📱 Celular conectado!' : '📱 Esperando o celular…';
    st.classList.toggle('ok', m.phone);
    $('#tvl-start').disabled = !m.phone;
    $('#tvl-host').classList.toggle('hidden', !p2pHosting);
    $('#tvl-slots').innerHTML = m.kinds.map((k, i) => `<div class="slot" style="--c:${COLORS[i]}"><span class="sw"></span><span class="nm">P${i + 1} ${C.PLAYER_NAMES[i]}</span>
      <span class="who">${k === 'human' ? 'Caçador no ' + HINTS[tvSchemes[i]] + ' · Devorador no celular' : '🤖 Bot'}</span></div>`).join('');
  }

  function resetPhoneUi() {
    $('#ph-joinbox').classList.remove('hidden'); $('#ph-wait').classList.add('hidden');
  }
  $('#ph-join').addEventListener('click', () => {
    const code = $('#ph-code').value.trim().toUpperCase();
    msgEl = '#ph-msg';
    if (code.length !== 4) return msg('Digite o código de 4 letras que aparece na TV.');
    openWs({ t: 'joinPhone', code }, 'phone', '#ph-msg');
  });
  if (params.get('tv')) { $('#ph-code').value = params.get('tv').toUpperCase().slice(0, 4); show('phone'); }
  if (/claude|anthropic/.test(location.hostname)) {
    $('#tv-msg').textContent = $('#ph-msg').textContent = 'Nesta página do Claude este modo fica desativado. Jogue pelo itch.io ou pelo servidor do jogo (npm start).';
    $('#tv-create').disabled = $('#ph-join').disabled = true;
  }

  $('#lb-leave').addEventListener('click', quitOnline);
  $('#lb-start').addEventListener('click', () => { Sfx.unlock(); wsSend({ t: 'start' }); });
  $('#lb-copy').addEventListener('click', () => { const i = $('#lb-link'); i.select(); navigator.clipboard && navigator.clipboard.writeText(i.value); $('#lb-copy').textContent = 'Copiado!'; setTimeout(() => $('#lb-copy').textContent = 'Copiar link', 1500); });
  ['lb-target', 'lb-bot', 'lb-fog', 'lb-handoff', 'lb-classic'].forEach(id => $('#' + id).addEventListener('change', () => {
    wsSend({ t: 'settings', settings: { target: +$('#lb-target').value, botLevel: $('#lb-bot').value, fog: $('#lb-fog').value === '1', botHandoff: $('#lb-handoff').value === '1', classic: $('#lb-classic').value === '1' } });
  }));

  function renderLobby() {
    if (!lobby) return;
    const host = lobby.host === mySlot;
    $('#lb-code').textContent = lobby.code;
    $('#lb-link').value = location.origin + location.pathname + '?sala=' + lobby.code;
    const box = $('#lb-slots');
    box.innerHTML = lobby.slots.map((s, i) => `<div class="slot" style="--c:${COLORS[i]}"><span class="sw"></span><span class="nm">P${i + 1} ${C.PLAYER_NAMES[i]}</span>
      <span class="who">${s.human ? esc(s.name) : '🤖 Bot (lugar livre)'}</span>
      ${i === mySlot ? '<span class="tag">você</span>' : ''}${i === lobby.host ? '<span class="tag">anfitrião</span>' : ''}</div>`).join('');
    $('#lb-target').value = String(lobby.settings.target);
    $('#lb-bot').value = lobby.settings.botLevel;
    $('#lb-fog').value = lobby.settings.fog ? '1' : '0';
    $('#lb-handoff').value = lobby.settings.botHandoff ? '1' : '0';
    $('#lb-classic').value = lobby.settings.classic ? '1' : '0';
    ['lb-target', 'lb-bot', 'lb-fog', 'lb-handoff', 'lb-classic'].forEach(id => $('#' + id).disabled = !host || lobby.inGame);
    $('#lb-start').classList.toggle('hidden', !host);
    $('#lb-host').classList.toggle('hidden', !p2pHosting);
    $('#lb-wait').classList.toggle('hidden', host);
    if (lobby.inGame && current === 'lobby') $('#lb-wait').textContent = 'Partida em andamento…';
    else $('#lb-wait').textContent = 'Aguardando o anfitrião começar…';
  }

  function onState(s) {
    const now = performance.now() / 1000;
    const off = s.t - now;
    if (clockOffset === null || Math.abs(off - clockOffset) > 0.4) clockOffset = off;
    else clockOffset += (off - clockOffset) * 0.05;
    if (snaps.length && s.t < snaps[snaps.length - 1].t) snaps = [];
    snaps.push(s);
    if (snaps.length > 40) snaps.shift();
    handleEvents(s.events, s);
  }
  function onlineView() {
    if (!snaps.length) return null;
    const rt = performance.now() / 1000 + clockOffset - 0.075;
    let b = snaps.findIndex(x => x.t >= rt);
    if (b === -1) return snaps[snaps.length - 1];
    if (b === 0) return snaps[0];
    const a = snaps[b - 1], c = snaps[b];
    const k = (rt - a.t) / Math.max(1e-6, c.t - a.t);
    return Object.assign({}, c, {
      players: c.players.map((p, i) => {
        const q = a.players[i];
        const dx = p.x - q.x, dy = p.y - q.y;
        if (Math.abs(dx) > 1.5 || Math.abs(dy) > 1.5) return p;
        return Object.assign({}, p, { x: q.x + dx * k, y: q.y + dy * k });
      }),
    });
  }

  // ================= DESENHO =================
  const cv = $('#cv'), ctx = cv.getContext('2d');
  const MT = 40; // tamanho da casa no desenho guardado do labirinto
  let TS = 20, DPR = 1, CW = 300, CH = 300, mazeCache = { key: '' };

  function resize() {
    // Celular deitado: placar numa coluna à esquerda, mapa no meio com a altura toda, direcional à direita.
    // Em pé: placar em cima, mapa com a largura toda, direcional embaixo.
    const land = isTouch && window.innerWidth > window.innerHeight;
    document.body.classList.toggle('land-touch', land);
    const hud = $('#hud').getBoundingClientRect();
    if (land) {
      CW = Math.max(160, Math.floor(window.innerWidth - (hud.width || 118) - 16 - 8 - 182));
      CH = Math.max(160, Math.floor(window.innerHeight - 16));
    } else {
      CW = Math.max(160, Math.floor(window.innerWidth - 16));
      CH = Math.max(160, Math.floor(window.innerHeight - Math.max(48, hud.height || 0) - 24 - (isTouch ? 182 : 0)));
    }
    DPR = Math.min(2, window.devicePixelRatio || 1);
    cv.width = CW * DPR; cv.height = CH * DPR;
    cv.style.width = CW + 'px'; cv.style.height = CH + 'px';
  }
  window.addEventListener('resize', () => { if (current === 'game') resize(); });

  function buildMaze(m) {
    if (mazeCache.key === m.name) return mazeCache.cv;
    const TS = MT;
    const c = document.createElement('canvas');
    c.width = m.W * TS; c.height = m.H * TS;
    const x = c.getContext('2d');
    x.fillStyle = '#05040c'; x.fillRect(0, 0, m.W * TS, m.H * TS);
    const wall = (cx, cy) => cy >= 0 && cy < m.H && cx >= 0 && cx < m.W ? m.cell[cy * m.W + cx] === 1 : true;
    const wallR = (cx, cy) => cy >= 0 && cy < m.H && cx >= 0 && cx < m.W && m.cell[cy * m.W + cx] === 1;
    x.fillStyle = m.def.fill;
    for (let y = 0; y < m.H; y++) for (let X = 0; X < m.W; X++) if (wallR(X, y)) x.fillRect(X * TS, y * TS, TS, TS);
    x.strokeStyle = m.def.wall; x.lineWidth = Math.max(2, TS * 0.12); x.lineCap = 'round';
    x.shadowColor = m.def.wall; x.shadowBlur = TS * 0.5;
    const ins = TS * 0.2;
    x.beginPath();
    for (let y = 0; y < m.H; y++) for (let X = 0; X < m.W; X++) {
      if (!wallR(X, y)) continue;
      const L = X * TS, T = y * TS, R = L + TS, B = T + TS;
      const open = (dx, dy) => { const nx = X + dx, ny = y + dy; return nx >= 0 && nx < m.W && ny >= 0 && ny < m.H && !wall(nx, ny); };
      if (open(0, -1)) { x.moveTo(L + (open(-1, 0) ? ins : 0), T + ins); x.lineTo(R - (open(1, 0) ? ins : 0), T + ins); }
      if (open(0, 1)) { x.moveTo(L + (open(-1, 0) ? ins : 0), B - ins); x.lineTo(R - (open(1, 0) ? ins : 0), B - ins); }
      if (open(-1, 0)) { x.moveTo(L + ins, T + (open(0, -1) ? ins : 0)); x.lineTo(L + ins, B - (open(0, 1) ? ins : 0)); }
      if (open(1, 0)) { x.moveTo(R - ins, T + (open(0, -1) ? ins : 0)); x.lineTo(R - ins, B - (open(0, 1) ? ins : 0)); }
    }
    x.stroke();
    x.shadowBlur = 0;
    x.fillStyle = '#0d0a1f';
    for (let y = 0; y < m.H; y++) for (let X = 0; X < m.W; X++) if (m.cell[y * m.W + X] === 3) x.fillRect(X * TS, y * TS, TS, TS);
    x.fillStyle = '#ff9ee8';
    x.fillRect(m.door.x * TS, m.door.y * TS + TS * 0.4, TS, TS * 0.2);
    mazeCache = { key: m.name, cv: c };
    return c;
  }

  function drawEater(x, y, r, color, dir, t, moving) {
    ctx.save();
    ctx.translate(x, y);
    const d = C.DIRS[dir || 'left'];
    ctx.shadowColor = color; ctx.shadowBlur = r * 0.9;
    ctx.fillStyle = color;
    ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    // brilho
    ctx.fillStyle = 'rgba(255,255,255,.25)';
    ctx.beginPath(); ctx.ellipse(-r * 0.35, -r * 0.4, r * 0.32, r * 0.2, -0.6, 0, Math.PI * 2); ctx.fill();
    // coroa
    ctx.fillStyle = '#ffd23f'; ctx.strokeStyle = '#7a4b00'; ctx.lineWidth = Math.max(1, r * 0.08);
    ctx.beginPath();
    const cy = -r * 0.82, cw = r * 0.62, ch = r * 0.5;
    ctx.moveTo(-cw, cy); ctx.lineTo(-cw, cy - ch); ctx.lineTo(-cw * 0.45, cy - ch * 0.45); ctx.lineTo(0, cy - ch * 1.15);
    ctx.lineTo(cw * 0.45, cy - ch * 0.45); ctx.lineTo(cw, cy - ch); ctx.lineTo(cw, cy); ctx.closePath();
    ctx.fill(); ctx.stroke();
    // olhos
    const ox = d[0] * r * 0.18, oy = d[1] * r * 0.14;
    for (const s of [-1, 1]) {
      ctx.fillStyle = '#fff';
      ctx.beginPath(); ctx.ellipse(s * r * 0.32 + ox, -r * 0.18 + oy, r * 0.2, r * 0.26, 0, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = '#120d24';
      ctx.beginPath(); ctx.arc(s * r * 0.32 + ox + d[0] * r * 0.08, -r * 0.16 + oy + d[1] * r * 0.1, r * 0.11, 0, Math.PI * 2); ctx.fill();
    }
    // boca mastigando (com dentinhos)
    const open = moving ? 0.1 + 0.22 * Math.abs(Math.sin(t * 16)) : 0.08;
    const mx = d[0] * r * 0.22, my = r * 0.42 + Math.max(0, d[1]) * r * 0.08 - Math.max(0, -d[1]) * r * 0.1;
    ctx.fillStyle = '#2a0614';
    ctx.beginPath(); ctx.ellipse(mx, my, r * 0.42, r * open + r * 0.04, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#fff';
    for (const s of [-1, 1]) {
      ctx.beginPath(); ctx.moveTo(mx + s * r * 0.2 - r * 0.07, my - r * open - r * 0.02); ctx.lineTo(mx + s * r * 0.2 + r * 0.07, my - r * open - r * 0.02); ctx.lineTo(mx + s * r * 0.2, my - r * open + r * 0.12); ctx.fill();
    }
    ctx.restore();
  }

  function drawHunter(x, y, r, color, dir, t, p, flash) {
    ctx.save();
    ctx.translate(x, y);
    const d = C.DIRS[dir || 'up'];
    const eyesOnly = p.state === 'eyes' || p.state === 'entering';
    if (!eyesOnly) {
      let body = color;
      if (p.fr) body = flash ? '#f2f2ff' : '#2c2f66';
      ctx.shadowColor = p.fr ? '#8ea0ff' : color; ctx.shadowBlur = r * 0.8;
      ctx.fillStyle = body;
      const w = r * 0.9, top = -r * 0.55, bot = r * 0.78;
      ctx.beginPath();
      // chifres
      ctx.moveTo(-w, bot);
      ctx.lineTo(-w, top + r * 0.1);
      ctx.lineTo(-w * 0.95, -r * 1.05);
      ctx.lineTo(-w * 0.45, top - r * 0.05);
      ctx.quadraticCurveTo(0, top - r * 0.25, w * 0.45, top - r * 0.05);
      ctx.lineTo(w * 0.95, -r * 1.05);
      ctx.lineTo(w, top + r * 0.1);
      ctx.lineTo(w, bot);
      ctx.closePath();
      ctx.fill();
      ctx.shadowBlur = 0;
      // pezinhos
      const step = p.mv ? Math.sin(t * 18) * r * 0.12 : 0;
      ctx.fillRect(-w * 0.85, bot - 1, w * 0.6, r * 0.2 + step);
      ctx.fillRect(w * 0.25, bot - 1, w * 0.6, r * 0.2 - step);
      if (p.fr) {
        // boca tremida
        ctx.strokeStyle = flash ? '#ff4060' : '#ffd0e0'; ctx.lineWidth = Math.max(1, r * 0.1);
        ctx.beginPath();
        for (let i = 0; i <= 6; i++) { const xx = -w * 0.6 + i * w * 0.2, yy = r * 0.38 + (i % 2 ? -1 : 1) * r * 0.09; i ? ctx.lineTo(xx, yy) : ctx.moveTo(xx, yy); }
        ctx.stroke();
      } else {
        // dentes
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.moveTo(-w * 0.55, r * 0.35); ctx.lineTo(w * 0.55, r * 0.35); ctx.lineTo(w * 0.35, r * 0.55); ctx.lineTo(w * 0.15, r * 0.38); ctx.lineTo(-w * 0.15, r * 0.38); ctx.lineTo(-w * 0.35, r * 0.55); ctx.closePath(); ctx.fill();
      }
    } else {
      ctx.strokeStyle = color; ctx.lineWidth = Math.max(1, r * 0.1); ctx.setLineDash([r * 0.25, r * 0.2]);
      ctx.beginPath(); ctx.arc(0, 0, r * 0.85, 0, Math.PI * 2); ctx.stroke(); ctx.setLineDash([]);
    }
    if (!p.fr || eyesOnly) {
      const ox = d[0] * r * 0.15, oy = d[1] * r * 0.12;
      for (const s of [-1, 1]) {
        ctx.fillStyle = '#fff';
        ctx.beginPath(); ctx.ellipse(s * r * 0.36 + ox, -r * 0.12 + oy, r * 0.22, r * 0.24, 0, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#120d24';
        ctx.beginPath(); ctx.arc(s * r * 0.36 + ox + d[0] * r * 0.1, -r * 0.1 + oy + d[1] * r * 0.1, r * 0.11, 0, Math.PI * 2); ctx.fill();
        if (!eyesOnly) { // sobrancelhas bravas
          ctx.strokeStyle = '#120d24'; ctx.lineWidth = Math.max(1, r * 0.12);
          ctx.beginPath(); ctx.moveTo(s * r * 0.6 + ox, -r * 0.48 + oy); ctx.lineTo(s * r * 0.15 + ox, -r * 0.32 + oy); ctx.stroke();
        }
      }
    } else {
      ctx.fillStyle = flash ? '#ff4060' : '#ffd0e0';
      for (const s of [-1, 1]) { ctx.beginPath(); ctx.arc(s * r * 0.32, -r * 0.12, r * 0.12, 0, Math.PI * 2); ctx.fill(); }
    }
    ctx.restore();
  }

  function label(x, y, i, mine) {
    ctx.font = `900 ${Math.max(9, TS * 0.45)}px Trebuchet MS, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
    ctx.lineWidth = 3; ctx.strokeStyle = '#05040c';
    const txt = mine ? '▼P' + (i + 1) : 'P' + (i + 1);
    ctx.strokeText(txt, x, y); ctx.fillStyle = mine ? '#fff' : COLORS[i]; ctx.fillText(txt, x, y);
  }

  function localHumanIds() {
    if (mode === 'local') return schemes.map((s, i) => s !== 'bot' ? i : -1).filter(i => i >= 0);
    if (mode === 'online' && mySlot >= 0) return [mySlot];
    if (mode === 'tv') return tvSchemes.map((s, i) => s !== 'bot' && (!lastSnap || i !== lastSnap.eater) ? i : -1).filter(i => i >= 0);
    if (mode === 'phone') return lastSnap && lastSnap.players[lastSnap.eater].kind === 'human' ? [lastSnap.eater] : [];
    return [];
  }

  function rolling(now) { return roulette && now - roulette.t0 < roulette.dur; }

  // Que telas mostrar:
  //  full  = mapa inteiro (Devorador, ou visão limitada desligada)
  //  cams  = só as telas dos Caçadores (cada uma segue um Caçador)
  //  split = Caçadores em cima e mapa inteiro embaixo (Devorador e Caçador no mesmo aparelho)
  function layoutMode(s, now) {
    if (mode === 'phone') return 'full';                                                 // celular = tela do Devorador
    if (mode === 'tv') return s.phase === 'over' || rolling(now) ? 'full' : 'cams';      // TV = telas dos Caçadores
    if (!s.fog || s.phase === 'over' || rolling(now)) return 'full';
    const mine = localHumanIds();
    if (!mine.length) return 'full';
    const eaterMine = mine.includes(s.eater);
    const hunterMine = mine.some(i => i !== s.eater);
    if (eaterMine && hunterMine) return 'split';
    return eaterMine ? 'full' : 'cams';
  }

  function fullView(m, x, y, w, h) {
    const ts = Math.min(w / m.W, h / m.H);
    const ox = x + (w - m.W * ts) / 2, oy = y + (h - m.H * ts) / 2;
    return { kind: 'full', ts, ox, oy, clip: [ox, oy, m.W * ts, m.H * ts] };
  }

  function camViews(s, m, x, y, w, h) {
    const ids = s.players.map((p, i) => i).filter(i => s.players[i].role === 'hunter');
    const VW = C.VIEW.w, VH = C.VIEW.h, gap = 6;
    let best = null;
    for (const [c, r] of [[3, 1], [1, 3], [2, 2]]) {
      const ts = Math.min((w - gap * (c - 1)) / c / VW, (h - gap * (r - 1)) / r / VH);
      if (!best || ts > best.ts) best = { c, r, ts };
    }
    const { c, r, ts } = best;
    const aw = VW * ts, ah = VH * ts;
    const totalW = c * aw + (c - 1) * gap, totalH = r * ah + (r - 1) * gap;
    const x0 = x + (w - totalW) / 2, y0 = y + (h - totalH) / 2;
    return ids.map((id, k) => {
      const col = k % c, row = Math.floor(k / c);
      let ax = x0 + col * (aw + gap);
      if (c === 2 && r === 2 && k === 2) ax = x0 + (totalW - aw) / 2; // terceira tela centralizada
      const ay = y0 + row * (ah + gap);
      const rect = C.cameraRect(m, s.players[id]);
      return { kind: 'cam', id, ts, ox: ax - rect.L * ts, oy: ay - rect.T * ts, clip: [ax, ay, aw, ah] };
    });
  }

  function computeViews(s, m, now) {
    const lm = layoutMode(s, now);
    if (lm === 'full') return [fullView(m, 0, 0, CW, CH)];
    if (lm === 'cams') return camViews(s, m, 0, 0, CW, CH);
    const topH = Math.floor(CH * 0.44);
    return camViews(s, m, 0, 0, CW, topH - 4).concat([fullView(m, 0, topH + 4, CW, CH - topH - 4)]);
  }

  function drawWorld(s, m, now) {
    const t = now / 1000;
    ctx.drawImage(buildMaze(m), 0, 0, m.W * TS, m.H * TS);
    const ps = s.pellets;
    for (let i = 0; i < ps.length; i++) {
      const v = ps.charCodeAt(i) - 48;
      if (!v) continue;
      const px = (i % m.W + 0.5) * TS, py = (((i / m.W) | 0) + 0.5) * TS;
      if (v === 1) { ctx.fillStyle = '#ffe9c4'; ctx.fillRect(px - TS * 0.08, py - TS * 0.08, TS * 0.16, TS * 0.16); }
      else {
        const pr = TS * (0.26 + 0.06 * Math.sin(t * 6));
        ctx.fillStyle = '#fff6d0'; ctx.shadowColor = '#ffd23f'; ctx.shadowBlur = TS * 0.6;
        ctx.beginPath(); ctx.arc(px, py, pr, 0, Math.PI * 2); ctx.fill(); ctx.shadowBlur = 0;
      }
    }
    const mine = localHumanIds();
    const eaterP = s.players[s.eater];
    const hunters = s.players.map((p, i) => ({ p, i })).filter(o => o.p.role === 'hunter');
    const flash = s.power > 0 && s.power < 1.8 && Math.floor(t * 8) % 2 === 0;
    const R = TS * 0.46;
    const drawAt = (p, fn) => {
      const xs = [p.x];
      if (p.x < 0.5) xs.push(p.x + m.W);
      if (p.x > m.W - 1.5) xs.push(p.x - m.W);
      for (const xx of xs) fn((xx + 0.5) * TS, (p.y + 0.5) * TS);
    };
    for (const o of hunters) {
      const bob = o.p.state === 'house' ? Math.sin(t * 6 + o.i) * TS * 0.15 : 0;
      drawAt(o.p, (X, Y) => drawHunter(X, Y + bob, R, COLORS[o.i], o.p.dir, t, o.p, flash));
    }
    const spin = rolling(now);
    const eaterColor = spin ? COLORS[rouletteIndex(now)] : COLORS[s.eater];
    if (!(s.phase === 'caught' && Math.floor(t * 10) % 2 === 0)) drawAt(eaterP, (X, Y) => drawEater(X, Y, R, eaterColor, eaterP.dir, t, eaterP.mv));
    s.players.forEach((p, i) => {
      if (p.role === 'eater' && spin) return;
      drawAt(p, (X, Y) => label(X, Y - TS * (p.role === 'eater' ? 0.95 : 0.6), i, mine.includes(i) && mine.length === 1));
    });
    popups = popups.filter(pp => now - pp.t0 < 1100);
    for (const pp of popups) {
      const k = (now - pp.t0) / 1100;
      ctx.globalAlpha = 1 - k;
      ctx.font = `900 ${TS * (pp.big ? 1.1 : 0.75)}px Trebuchet MS, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 4; ctx.strokeStyle = '#05040c';
      const X = (pp.x + 0.5) * TS, Y = (pp.y + 0.5 - k * 1.5) * TS;
      ctx.strokeText(pp.text, X, Y); ctx.fillStyle = pp.color; ctx.fillText(pp.text, X, Y);
      ctx.globalAlpha = 1;
    }
  }

  function drawView(s, m, v, now) {
    const [cx, cy, cw, ch] = v.clip;
    ctx.save();
    ctx.beginPath(); ctx.rect(cx, cy, cw, ch); ctx.clip();
    ctx.fillStyle = '#05040c'; ctx.fillRect(cx, cy, cw, ch);
    ctx.translate(v.ox, v.oy);
    TS = v.ts;
    drawWorld(s, m, now);
    ctx.restore();
    if (v.kind === 'cam') {
      const col = COLORS[v.id], me = localHumanIds().includes(v.id);
      ctx.strokeStyle = col; ctx.lineWidth = me ? 4 : 2;
      ctx.shadowColor = col; ctx.shadowBlur = me ? 12 : 0;
      ctx.strokeRect(cx + 1, cy + 1, cw - 2, ch - 2);
      ctx.shadowBlur = 0;
      const tag = mode === 'tv' ? (tvSchemes[v.id] !== 'bot' ? '  · ' + HINTS[tvSchemes[v.id]] : '  · bot') : (me ? '  · VOCÊ' : '');
      const txt = 'P' + (v.id + 1) + ' ' + s.players[v.id].name + tag;
      ctx.font = `800 ${Math.max(11, Math.min(15, ch * 0.06))}px Trebuchet MS, sans-serif`;
      ctx.textAlign = 'left'; ctx.textBaseline = 'top';
      const tw = ctx.measureText(txt).width;
      ctx.fillStyle = col; ctx.fillRect(cx, cy, tw + 14, Math.max(18, Math.min(22, ch * 0.09)));
      ctx.fillStyle = '#120d24'; ctx.fillText(txt, cx + 7, cy + 3);
    } else if (v.kind === 'full' && layoutMode(s, now) === 'split') {
      ctx.strokeStyle = COLORS[s.eater]; ctx.lineWidth = 2; ctx.strokeRect(cx, cy, cw, ch);
    }
  }

  // Celular quando o Devorador é um bot: não há tela do Devorador para mostrar.
  function botOnPhone(s, now) {
    return mode === 'phone' && s && s.phase !== 'over' && !rolling(now) && s.players[s.eater].kind === 'bot';
  }
  function wrapText(text, maxW) {
    const words = text.split(' '), lines = [];
    let line = '';
    for (const w of words) {
      const t = line ? line + ' ' + w : w;
      if (ctx.measureText(t).width > maxW && line) { lines.push(line); line = w; } else line = t;
    }
    if (line) lines.push(line);
    return lines;
  }
  function drawBotNotice(s, now) {
    const e = s.eater, p = s.players[e], col = COLORS[e];
    ctx.fillStyle = '#0b0820'; ctx.fillRect(0, 0, CW, CH);
    ctx.strokeStyle = col; ctx.lineWidth = 3; ctx.strokeRect(1.5, 1.5, CW - 3, CH - 3);
    const rows = [
      ['P' + (e + 1) + ' ' + p.name, col, 0.085, 900],
      ['é o Devorador agora, e ele é um bot.', '#ffffff', 0.055, 800],
      ['Bots não usam o celular, então não tem a tela dele aqui.', '#c9c4ff', 0.045, 600],
      ['Quando alguém pegar o Devorador, quem pegou joga por este celular.', '#ffd23f', 0.045, 700],
    ];
    // diminui tudo até caber na tela
    let base = Math.min(CW, CH * 1.1), layout;
    for (let tries = 0; tries < 12; tries++) {
      const r = base * 0.13;
      let h = r * 2.75;
      layout = rows.map(([text, color, k, weight]) => {
        const size = Math.max(11, Math.round(base * k));
        ctx.font = `${weight} ${size}px Trebuchet MS, sans-serif`;
        const lines = wrapText(text, CW * 0.88);
        h += lines.length * size * 1.25 + size * 0.45;
        return { lines, color, size, weight };
      });
      if (h <= CH * 0.94) { layout.r = r; layout.h = h; break; }
      base *= 0.9;
      layout.r = r; layout.h = h;
    }
    const r = layout.r, cx = CW / 2;
    let y = Math.max(8, (CH - layout.h) / 2) + r * 1.45;
    drawEater(cx, y + Math.sin(now / 300) * r * 0.06, r, col, 'down', now / 1000, true);
    ctx.font = `${Math.round(r * 0.75)}px sans-serif`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.fillText('🤖', cx + r * 1.15, y + r * 0.75);
    y += r * 1.3;
    for (const row of layout) {
      ctx.font = `${row.weight} ${row.size}px Trebuchet MS, sans-serif`;
      ctx.fillStyle = row.color; ctx.textBaseline = 'top';
      for (const line of row.lines) { ctx.fillText(line, cx, y); y += row.size * 1.25; }
      y += row.size * 0.45;
    }
  }

  function render(s, now) {
    const m = C.MAZES[s.maze];
    if (cv.width !== CW * DPR) resize();
    ctx.setTransform(DPR, 0, 0, DPR, 0, 0);
    ctx.clearRect(0, 0, CW, CH);
    if (botOnPhone(s, now)) { drawBotNotice(s, now); return; }
    let sx = 0, sy = 0;
    if (shake > 0) { sx = (Math.random() - 0.5) * shake; sy = (Math.random() - 0.5) * shake; shake *= 0.88; if (shake < 0.5) shake = 0; }
    ctx.translate(sx, sy);
    const views = computeViews(s, m, now);
    for (const v of views) drawView(s, m, v, now);

    const mine = localHumanIds();
    const areaW = CW;
    // barra do poder
    if (s.power > 0 && s.powerMax) {
      ctx.fillStyle = '#ffd23f';
      ctx.fillRect(0, CH - 5, areaW * (s.power / s.powerMax), 5);
    }
    // contagem
    if (s.phase === 'countdown') {
      const spin = rolling(now);
      const big = Math.min(CW / 12, CH / 9, 80);
      const txt = spin ? 'Sorteando o Devorador…' : (s.timer > 3 ? 'PRONTO?' : String(Math.ceil(s.timer)));
      ctx.font = `900 ${big * (spin ? 0.5 : 1)}px Trebuchet MS, sans-serif`;
      ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.lineWidth = 6; ctx.strokeStyle = '#05040c';
      const X = CW / 2, Y = CH * 0.5;
      ctx.strokeText(txt, X, Y); ctx.fillStyle = '#ffd23f'; ctx.fillText(txt, X, Y);
      const dual = mode === 'tv' || mode === 'phone';
      if (!spin && (mine.length || dual)) {
        let sub;
        const ep = s.players[s.eater];
        if (dual) sub = ep.kind === 'human' ? `📱 P${s.eater + 1} ${ep.name} joga no celular!` : `P${s.eater + 1} ${ep.name} (bot) é o Devorador`;
        else if (mine.includes(s.eater) && mine.length > 1) sub = 'Caçadores: telas de cima · Devorador: mapa de baixo';
        else if (mine.includes(s.eater)) sub = 'Você é o DEVORADOR! Coma tudo e fuja!';
        else sub = s.fog ? 'Você é CAÇADOR! Só dá pra ver pelas telas dos Caçadores.' : 'Você é CAÇADOR! Pegue o Devorador!';
        ctx.font = `800 ${big * 0.32}px Trebuchet MS, sans-serif`;
        ctx.lineWidth = 4; ctx.strokeText(sub, X, Y + big * 0.85);
        ctx.fillStyle = dual ? COLORS[s.eater] : mine.length === 1 ? COLORS[mine[0]] : '#fff'; ctx.fillText(sub, X, Y + big * 0.85);
      }
    }
    if (paused) { ctx.fillStyle = 'rgba(0,0,0,.35)'; ctx.fillRect(0, 0, CW, CH); }
  }

  function rouletteIndex(now) {
    const r = roulette;
    const k = Math.min(1, (now - r.t0) / r.dur);
    // desacelera e termina no sorteado
    const spins = 14;
    const pos = Math.floor(spins * (1 - Math.pow(1 - k, 2.2)));
    return (r.final + pos - spins + 400) % 4;
  }

  // ================= HUD =================
  let hudKey = '';
  function renderHud(s, now) {
    const mine = localHumanIds();
    let highlight = s.eater;
    const rolling = roulette && now - roulette.t0 < roulette.dur;
    if (rolling) {
      highlight = rouletteIndex(now);
      if (highlight !== roulette.last) { roulette.last = highlight; Sfx.play('spin'); }
    }
    const key = s.players.map(p => p.score + p.role + p.kind + p.name).join('|') + highlight + mine.join(',') + rolling + s.lives;
    if (key === hudKey) return;
    hudKey = key;
    $('#hud').innerHTML = s.players.map((p, i) => {
      const isE = i === highlight;
      let role = rolling ? '???' : (p.role === 'eater' ? '👑 Devorador' : '😈 Caçador');
      if (s.classic && p.role === 'eater') role = '👑 ' + '❤️'.repeat(Math.max(0, s.lives)) + '🖤'.repeat(Math.max(0, 3 - s.lives));
      return `<div class="card ${isE ? 'eater' : ''}" style="--c:${COLORS[i]}">
        <div class="top"><b>P${i + 1}</b><span class="nm">${esc(p.name)}</span>${mine.includes(i) ? '<span class="me">VOCÊ</span>' : ''}${p.kind === 'bot' ? ' 🤖' : ''}</div>
        <div class="sc">${p.score}${s.classic && p.role === 'eater' ? `<span class="lives">${'❤️'.repeat(Math.max(0, s.lives))}</span>` : ''}</div><div class="role">${role}</div>
        <div class="bar" style="width:${Math.min(100, p.score / s.target * 100)}%"></div></div>`;
    }).join('');
  }

  // ================= LAÇO =================
  let last = performance.now(), acc = 0;
  const DT = 1 / 60;
  function frame(now) {
    const dt = Math.min(0.1, (now - last) / 1000);
    last = now;
    if (current === 'game') {
      pollPads();
      let s = null;
      if (mode === 'local' && game) {
        if (!paused) {
          acc += dt;
          // segura o início enquanto a roleta gira
          const hold = roulette && now - roulette.t0 < roulette.dur && game.phase === 'countdown' && game.timer < 3.05;
          while (acc >= DT) { if (!hold) C.step(game, DT); acc -= DT; }
        }
        s = C.snapshot(game);
        handleEvents(s.events, s);
      } else if (NET_MODES.includes(mode)) {
        s = onlineView();
        if (waitPhone && (mode === 'tv' || mode === 'phone')) banner('📱 Esperando o celular se conectar…', '#ffd23f', 500);
      }
      if (s) {
        const mazeChanged = !lastSnap || lastSnap.maze !== s.maze;
        lastSnap = s;
        if (mazeChanged) resize();
        render(s, now);
        renderHud(s, now);
        $('#pad').classList.toggle('hidden', !isTouch || botOnPhone(s, now));
        if (s.phase === 'over') showGameOver(s);
        else if (overShown) { overShown = false; hideOverlay(); }
      }
      if (bannerUntil && now > bannerUntil) { $('#banner').classList.add('hidden'); bannerUntil = 0; }
    }
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);
})();

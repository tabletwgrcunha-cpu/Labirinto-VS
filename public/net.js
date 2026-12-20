/*
 * Labirinto Voraz — conexões.
 * Sem servidor (itch.io, arquivo local, qualquer site estático): online direto entre navegadores
 * via WebRTC (PeerJS). Quem cria a sala roda a partida no próprio navegador (MazeRooms) e os
 * outros se conectam nele. O serviço público do PeerJS só apresenta um aparelho ao outro.
 *
 * Os transportes imitam um WebSocket: readyState, send(texto), close(), onopen, onmessage({data}),
 * onclose, onerror(mensagem).
 */
(function (root) {
  'use strict';
  const PREFIX = 'labirinto-voraz-v1-';

  function peerOptions() {
    // Para testes com um PeerServer próprio: ?peerhost=localhost&peerport=9000&peerpath=/
    const q = new URLSearchParams(location.search);
    const o = { debug: 0 };
    if (q.get('peerhost')) {
      o.host = q.get('peerhost');
      o.port = Number(q.get('peerport')) || 9000;
      o.path = q.get('peerpath') || '/';
      o.secure = q.get('peersecure') === '1';
    }
    return o;
  }

  function errText(err) {
    const t = err && err.type;
    if (t === 'peer-unavailable') return 'Sala não encontrada. Confira o código e se quem criou a sala ainda está com ela aberta.';
    if (t === 'browser-incompatible') return 'Este navegador não suporta conexão direta (WebRTC).';
    if (t === 'network' || t === 'server-error' || t === 'socket-error' || t === 'socket-closed')
      return 'Não foi possível falar com o serviço de conexão. Verifique a internet e tente de novo.';
    return 'Não foi possível conectar' + (t ? ' (' + t + ')' : '') + '.';
  }

  function base() {
    return { readyState: 0, onopen: null, onmessage: null, onclose: null, onerror: null };
  }
  function fire(t, name, arg) { if (t[name]) { try { t[name](arg); } catch (e) { console.error(e); } } }

  function available() { return typeof root.Peer === 'function'; }

  // Anfitrião: cria a sala (código aleatório), roda a partida aqui e aceita conexões.
  function host() {
    const t = base();
    let peer = null, hub = null, selfConn = null, tries = 0, closed = false;
    const remotes = new Set();
    t.code = null;
    // sinal de vida: os convidados percebem rápido se o anfitrião sumir
    const ka = setInterval(() => { for (const dc of remotes) if (dc.open) try { dc.send('{"t":"ka"}'); } catch (e) {} }, 2000);
    t.send = str => { if (!hub) return; let m; try { m = JSON.parse(str); } catch (e) { return; } hub.handle(selfConn, m); };
    t.close = () => {
      if (closed) return;
      closed = true; t.readyState = 3;
      clearInterval(ka);
      if (hub) hub.leave(selfConn);
      for (const dc of remotes) { try { dc.close(); } catch (e) {} }
      if (peer) try { peer.destroy(); } catch (e) {}
    };
    function attempt() {
      tries++;
      t.code = root.MazeRooms.randomCode();
      hub = root.MazeRooms.createHub({ fixedCode: t.code });
      selfConn = { send: m => { const s = JSON.stringify(m); queueMicrotask(() => { if (!closed) fire(t, 'onmessage', { data: s }); }); }, closed: false };
      peer = new root.Peer(PREFIX + t.code, peerOptions());
      peer.on('open', () => { t.readyState = 1; fire(t, 'onopen'); });
      peer.on('connection', dc => {
        const c = { send: m => { if (dc.open) dc.send(JSON.stringify(m)); }, closed: false };
        remotes.add(dc);
        dc.on('data', d => { let m; try { m = typeof d === 'string' ? JSON.parse(d) : d; } catch (e) { return; } hub.handle(c, m); });
        const gone = () => { if (c.closed) return; c.closed = true; remotes.delete(dc); hub.leave(c); };
        dc.on('close', gone);
        dc.on('error', gone);
      });
      peer.on('disconnected', () => { if (!closed && !peer.destroyed) try { peer.reconnect(); } catch (e) {} });
      peer.on('error', err => {
        if (closed) return;
        if (err.type === 'unavailable-id' && tries < 6) { try { peer.destroy(); } catch (e) {} return attempt(); }
        if (t.readyState === 1 && err.type === 'peer-unavailable') return; // não afeta o anfitrião
        if (t.readyState !== 1) { fire(t, 'onerror', errText(err)); t.close(); fire(t, 'onclose'); }
      });
    }
    setTimeout(attempt, 0);
    return t;
  }

  // Convidado ou celular: conecta na sala do código.
  function guest(code) {
    const t = base();
    let peer = null, dc = null, closed = false, timer = null, lastData = 0, watch = null;
    t.send = str => { if (dc && dc.open) dc.send(str); };
    t.close = () => {
      if (closed) return;
      closed = true; t.readyState = 3;
      clearTimeout(timer); clearInterval(watch);
      if (peer) try { peer.destroy(); } catch (e) {}
    };
    const fail = text => { if (closed) return; fire(t, 'onerror', text); t.close(); fire(t, 'onclose'); };
    setTimeout(() => {
      peer = new root.Peer(peerOptions());
      timer = setTimeout(() => fail('Não deu para conectar com a sala. Confira o código. Se estiver certo, a rede pode estar bloqueando a conexão direta: tente o mesmo Wi-Fi ou outra rede.'), 12000);
      peer.on('open', () => {
        dc = peer.connect(PREFIX + String(code).toUpperCase(), { serialization: 'raw', reliable: true });
        dc.on('open', () => {
          clearTimeout(timer); t.readyState = 1; lastData = Date.now();
          watch = setInterval(() => { if (Date.now() - lastData > 8000) { t.close(); fire(t, 'onclose'); } }, 2000);
          fire(t, 'onopen');
        });
        dc.on('data', d => { lastData = Date.now(); fire(t, 'onmessage', { data: d }); });
        dc.on('close', () => { if (closed) return; t.close(); fire(t, 'onclose'); });
        dc.on('error', () => {});
      });
      peer.on('disconnected', () => { if (!closed && t.readyState !== 1) fail(errText({ type: 'network' })); });
      peer.on('error', err => { if (t.readyState === 1 && err.type !== 'peer-unavailable') return; fail(errText(err)); });
    }, 0);
    return t;
  }

  // Servidor próprio (npm start): WebSocket normal.
  function websocket(url) {
    const w = new WebSocket(url);
    const t = base();
    w.onopen = () => { t.readyState = 1; fire(t, 'onopen'); };
    w.onmessage = ev => fire(t, 'onmessage', ev);
    w.onerror = () => fire(t, 'onerror', 'Não foi possível conectar ao servidor.');
    w.onclose = () => { t.readyState = 3; fire(t, 'onclose'); };
    t.send = s => { if (w.readyState === 1) w.send(s); };
    t.close = () => { t.readyState = 3; try { w.close(); } catch (e) {} };
    return t;
  }

  root.MazeNet = { host, guest, websocket, available };
})(typeof self !== 'undefined' ? self : this);

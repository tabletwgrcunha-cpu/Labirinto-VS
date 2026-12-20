# Labirinto Voraz

Jogo de labirinto para 4 jogadores: **1 Devorador contra 3 Caçadores**.

- Cores fixas: **P1 vermelho, P2 azul, P3 rosa, P4 laranja**, seja qual for o papel.
- O primeiro Devorador é **sorteado**. Ele já começa com **1.600 pontos**.
- Se um Caçador pega o Devorador, os **1.600 pontos passam para quem pegou**, e quem pegou **vira o novo Devorador**.
- Pastilha 10 · superpastilha 50 (deixa os Caçadores vulneráveis) · Caçadores comidos em sequência: 200 / 400 / 800 / 1.600.
- Labirinto limpo → próximo labirinto, mesmo Devorador. Vence quem chegar primeiro aos pontos da partida (3.000 a 10.000).
- Telas: o Devorador vê o mapa inteiro. Cada Caçador tem a própria tela (uma câmera que segue ele), e os Caçadores veem as telas uns dos outros, mas não o resto do mapa. Os bots Caçadores só sabem onde o Devorador está quando ele aparece numa dessas telas.
  - Local com Devorador e Caçador no mesmo aparelho: tela dividida, com as telas dos Caçadores em cima e o mapa inteiro embaixo.
  - Local só com Caçadores: só as telas dos Caçadores. Local só com o Devorador: mapa inteiro.
  - Online: cada jogador vê conforme o próprio papel. Dá para desligar isso (opção "Visão dos Caçadores: Mapa inteiro").

## Modos
- **Local / contra bots**: cada lugar pode ser bot ou humano (setas, WASD, IJKL, controles 1 a 4, toque no celular).
- **TV + Celular** (como no clássico de console + portátil): o computador é a "TV" e mostra as telas dos Caçadores, que jogam no teclado ou no controle. O celular é a tela do Devorador, com o mapa inteiro e um direcional na tela. Quem pegar o Devorador **pega o celular**: depois da captura há uma pausa de uns 7 segundos para passar o aparelho. A TV mostra um QR code e um link; o celular precisa estar na mesma rede Wi-Fi (o servidor mostra o endereço da rede ao iniciar). Se o celular desconectar, o jogo espera ele voltar.
- **Online**: crie uma sala e passe o código ou o link. Lugares vazios viram bots; quem entra no meio da partida assume o lugar de um bot; quem cai vira bot.

O online e o TV + Celular **não precisam de servidor**: os navegadores se conectam direto (WebRTC, com a biblioteca PeerJS). Quem cria a sala é o anfitrião, e a partida roda no navegador dele, que precisa ficar com a aba aberta e visível. O serviço público e gratuito do PeerJS só serve para um aparelho encontrar o outro. Algumas redes muito fechadas (de empresa ou escola) bloqueiam a conexão direta; nesse caso, use o servidor próprio (abaixo).

## Publicar no itch.io
1. Gere o pacote: `npm run itch`, que cria `dist/labirinto-voraz-itch.zip` (não precisa de `npm install`).
2. No itch.io, em **Edit game**: *Kind of project* = **HTML**; envie o .zip e marque **"This file will be played in the browser"**.
3. Em *Cover image*, use `art/cover-630x500.png`. O ícone fica em `art/icon-512.png` (e `public/icon.svg`).
4. Em *Embed options*: tamanho de 1280 × 800 (ou "Click to launch in fullscreen"), e marque **Mobile friendly** e **Fullscreen button**.

Tudo funciona no itch.io: local, bots, online e TV + Celular. No TV + Celular, o QR code abre o jogo direto no celular. Se o link não abrir, abra a página do jogo no itch.io pelo celular, vá em **Modo TV + Celular → Sou o celular** e digite o código da TV.

## Servidor próprio (opcional)
```bash
npm install
npm start          # http://localhost:3000  (porta via PORT=...)
```
Aberto pelo servidor, o jogo usa WebSocket em vez da conexão direta, o que é útil em redes que bloqueiam WebRTC. Para jogar com amigos fora da sua rede, hospede o servidor (Render, Railway, Fly.io, uma VPS…) ou use um túnel (ngrok, cloudflared).

## Arquivos
- `public/game-core.js` — regras, labirintos, bots (o mesmo código roda no navegador e no servidor)
- `public/client.js` — desenho, controles, interface, cliente online
- `public/rooms.js` — salas e partidas online (roda no navegador do anfitrião ou no servidor)
- `public/net.js` — conexões: direta entre navegadores (PeerJS) ou WebSocket
- `public/lib/` — PeerJS e gerador de QR code (licença MIT)
- `server.js` — servidor opcional: HTTP + WebSocket
- `build-itch.js` — gera o .zip para o itch.io
- `art/` — ícone (64 a 512 px) e capa do itch.io (630 × 500)

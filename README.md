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

## Rodar
```bash
npm install
npm start          # http://localhost:3000  (porta via PORT=...)
```
Para jogar online com amigos fora da sua rede, hospede o servidor (Render, Railway, Fly.io, uma VPS…) ou exponha a porta com um túnel (ngrok, cloudflared). O servidor entrega a página e o WebSocket na mesma porta.

## Arquivos
- `public/game-core.js` — regras, labirintos, bots (o mesmo código roda no navegador e no servidor)
- `public/client.js` — desenho, controles, interface, cliente online
- `server.js` — servidor HTTP + WebSocket com salas e simulação autoritativa a 60 Hz

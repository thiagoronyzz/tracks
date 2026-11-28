# Vale Aberto — jogo 3D em terceira pessoa

Campo aberto com relevo, morros, casas espalhadas, árvores, pedras e grama
instanciada. Um personagem humanoide realista (avatar RPM de 1,87 m) com
animações de *walk / run* reamostradas de um rig de Mixamo e física de
controlador de personagem (Rapier KCC) sobre o terreno em malha.

```bash
npm install
npm run dev     # http://localhost:5173
npm run build
```

## Controles

| Ação | Tecla |
| --- | --- |
| Andar | `W` `A` `S` `D` |
| Correr | `Shift` (gasta fôlego) |
| Pular | `Espaço` (segurar = mais alto) |
| Agachar | `C` |
| Olhar | mouse (pointer lock; se o navegador bloquear, arraste com o botão) |
| Aproximar | roda do mouse |
| Pausar | `Esc` |
| Som | `M` |
| Ajuda | `H` |
| Entrar / sair do carro | `E` |
| Pegar pistola do chão | `F` (de perto) |
| Atirar | clique esquerdo |
| Mirar | botão direito (segurar) |
| Recarregar | `G` (recarrega sozinho se acabar) |
| Voltar ao centro | `R` (com o carro: volta o carro ao lugar) |

Dirigindo: `W`/`S` aceleram e freiam/ré, `A`/`D` dirigem, `Espaço` é o freio de
mão (derrapa), `E` desce do carro (abaixo de ~20 km/h).

No celular: metade esquerda da tela = analógico, metade direita = olhar,
botões de pular / correr / agachar e atirar / mirar / pegar.

## Como está organizado

```
src/main.js                 boot, carregamento, laço principal, qualidade adaptativa
src/core/{math,input}.js    utilidades matemáticas; teclado, mouse e toque
src/world/textures.js       texturas procedurais (grama, telha, madeira, reboco, pedra)
src/world/terrain.js        terreno 900×900 m em malha + colisor trimesh + heightAt/normalAt
src/world/houses.js         vila: 13 casas com fundação, paredes, telhado e colisores
src/world/props.js          árvores, pedras, cercas, fardos (com colisores)
src/world/sky.js            céu em gradiente, sol, nuvens, montanhas distantes, luz e sombra
src/world/grass.js          grama instanciada por célula (sem "teleporte" ao andar)
src/vehicle/carModel.js     sedã procedural: perfil extrudado, portas com pivô, interior
src/vehicle/car.js          física do carro (Rapier), dano, amassados, fogo, portas
src/vehicle/particles.js    fumaça e fogo em partículas
src/character/retarget.js   retarget do rig Mixamo para o avatar, com alinhamento de eixos
src/character/clip.js       reamostragem e mistura de poses por osso
src/character/character.js  personagem: locomoção, agachar, pulo, pouso, olhar, passos
src/character/controller.js física do jogador (KCC), pulo variável, cóiote, fôlego
src/camera/thirdPerson.js   câmera em terceira pessoa com colisão, bob e shake
src/ui/hud.js, src/style.css  HUD, telas e estilos
src/audio/audio.js          vento, passos, pulo e impacto (WebAudio procedural)
```

## Carros

- Chassi dinâmico de ~1.400 kg com centro de massa baixo e controlador de
  veículo por raios do Rapier: suspensão independente nas 4 rodas, motor nas
  traseiras, freio por roda e freio de mão que solta a traseira.
- Portas com dobradiça animada (abrem ao entrar e ao sair).
- Batidas: o dano vem da velocidade de aproximação. O painel amassa de verdade
  (os vértices da carroceria são empurrados para dentro perto do ponto do
  impacto), o motor perde potência, começam a sair fumaça e, quando funde, fogo
  com luz pulsante e o carro para.

## Pistola

- **48 pistolas** espalhadas pelo chão num raio de ~95 m (fora das casas e das
  encostas íngremes), deitadas de lado, com reflexo metálico ocasional. `F`
  recolhe a que estiver ao alcance (aparece o aviso) e dá 12 + 24 munições.
- Modelo construído peça por peça: ferrolho com serrilhas, janela de ejeção,
  miras, armação, guarda-mato, gatilho, punho inclinado 19°, painéis de
  aderência e cano polido com a boca aberta.
- **Empunhadura real**: o personagem faz uma busca numérica na carga para
  descobrir os ângulos de ombro/cotovelo que levam as duas mãos até a
  empunhadura (erro ~2 cm); os braços se levantam conforme a mira sobe/desce.
- Tiro por **raycast físico** (Rapier) a partir da boca do cano, com dispersão
  (0,5° mirando / 3,2° no quadril), recuo na câmera, ferrolho voltando e
  cápsula de latão ejetada que cai e quica no chão.
- No impacto: **furo de bala** (decálque instanciado alinhado à normal, com
  buraco, borda rasgada e fuligem), poeira, estilhaços com gravidade e quique,
  faíscas no metal, som por material (terra, madeira, pedra, telha, metal) e
  marcador no centro da tela. Até 220 furos ficam no mundo (reuso circular).
- **Clarão do disparo**: sprite aditivo com 9 raios, cone de gás incandescente,
  luz pontual de 26 cd que apaga em ~55 ms, fumaça subindo do cano, traçante e
  som procedural (estalo + corpo + eco duplo no vale).

## Notas técnicas

- Física em passo fixo de 1/120 s com acumulador e interpolação de render.
- Cápsula do jogador 1,80 m (raio 0,30 m); terreno, casas e árvores são colisores
  estáticos no mesmo mundo Rapier.
- A velocidade da passada é sincronizada com a distância percorrida, então não há
  pé arrastando no chão.
- Calibração automática na carga: mede a altura real da sola do sapato nas poses
  parado/andando/agachado e ajusta o modelo para apoiar no chão.

## Ferramentas de verificação (Node, sem navegador)

```
node tests/character-poses.mjs   # grade de poses + medidas de calibração
node tests/boot-sim.mjs          # simula o jogo (mundo + física + câmera) por ~20 s
node tests/world-view.mjs        # render de software do terreno e das casas
node tests/frame-view.mjs        # enquadramento da câmera com o personagem
node tests/car-sim.mjs           # carro: assentar, acelerar, curvar, frear, bater
node tests/car-crash.mjs         # curva de dano por velocidade de impacto
node tests/car-game-sim.mjs      # entrar no carro, dirigir, bater, sair e andar
node tests/car-view.mjs          # render de software do carro
node tests/enter-anim.mjs        # animação de entrar no carro (trajetória + quadros)
node tests/aim-pose.mjs          # calibração das mãos na empunhadura da pistola
node tests/gun-in-hand.mjs       # render do personagem segurando a pistola
node tests/pistol-sim.mjs        # coleta, tiros, furos, partículas, recarga
node tests/pistol-view.mjs       # render de software da pistola
node tests/fx-textures.mjs       # texturas do clarão, furo, fumaça e faísca
node tests/turn-test.mjs         # virada para qualquer direção sem andar de costas
```

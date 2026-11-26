# Participantes do Trabalho
Luana Lauschner - lauschner.luana@estudante.ufjf.br
Arthur Lima - arthur.lanna@estudante.ufjf.br
Lucas Cioletti - Lucas.cioletti@estudante.ufjf.br

# T3 — First-Person Action-Adventure · Castelo de Bodiam

Versão final do sistema (continuação do T1 e do T2) em three.js, usando as
bibliotecas do próprio repositório (`../build`, `../libs`). Os assets novos
ficam em `assets/` desta pasta; os já disponibilizados no repositório
(texturas em `../assets/textures`) são usados direto de lá.

## Como executar

O projeto usa módulos ES, então precisa ser servido por HTTP. A partir da raiz
do repositório:

```
python3 -m http.server 8000
```

e abrir <http://localhost:8000/T1/> (página `index.html`). O antigo `T2.html`
apenas redireciona para ela.

**GitHub Pages:** com esta pasta no branch publicado (`gh-pages`), o jogo fica
em `https://<usuario>.github.io/CG/T1/`.

## Organização dos arquivos

| Arquivo | Frente de trabalho | Conteúdo |
|---|---|---|
| `textures.js` | **Texturas** | LoadingManager (tela de carregamento), carregamento das texturas, materiais texturizados (Lambert + normal map) e geração de UVs em unidades do castelo. |
| `environment.js` | **Texturas / Shaders / Novos assets** | Castelo com texturas e normal mapping; **água (shader `Water`)**; plano base 3x3 e caminho externo; junção das malhas estáticas por material (desempenho). |
| `interior.js` | **Texturas** | Pedestais com textura colorida nas faces frontal/traseira (cada um aceita só a chave da sua cor), portal com textura de redemoinho, entrada no portal (fim de jogo). |
| `ceu.js` | **Shaders** | Duas skyspheres animadas (dia e noite) com `ShaderMaterial` próprio. |
| `tochas.js` | **Shaders / Novos assets** | Tochas (de parede e de pé) com o **shader de fogo** do repositório e luz pontual. |
| `arvores.js` | **Novos assets** | Árvores glTF (3 tipos) instanciadas ao longo do caminho externo. |
| `cameraShooting.js` | **Novos assets / gameplay** | Câmera, besta texturizada e **escudo** (botão direito, com animação de troca). |
| `enemies.js` | **Inimigos e gameplay** | Inimigos viram (animação) para o jogador e **atiram** projéteis brilhantes (gosma / fogo). |
| `jogo.js` | **Gameplay** | Barra de HP, dano 10% / 1% (escudo), invencibilidade (`G`), telas de morte e vitória, reinício. |
| `sons.js` | **Sons** | Música de fundo (`Q`) e efeitos sonoros do jogador, inimigos e sistema. |
| `keys.js` | Chaves | Chaves coloridas, cada uma para o seu pedestal. |
| `lighting.js` | Iluminação | Dia/noite; liga a direção do Sol/Lua ao céu e à água. |
| `collision.js` | Colisão | Sem alterações no T3. |
| `main.js` | — | Monta a cena, a tela de carregamento e o laço de renderização. |
| `index.html` / `T3.css` | — | Página, tela de carregamento, HUD, barra de HP e telas de fim. |
| `ferramentas/` | — | Scripts Python usados para gerar os normal maps e as texturas dos pedestais/portal. |

## Controles

| Ação | Teclas |
|---|---|
| Movimentação | `W` `A` `S` `D` e setas direcionais |
| Correr | `SHIFT` (segurar) |
| Pular | `ESPAÇO` |
| Olhar | Movimento do mouse |
| Disparo da besta | Botão **esquerdo** do mouse |
| Escudo | Botão **direito** do mouse (segurar) |
| Dia / noite | `H` |
| Pegar todas as chaves / voltar às chaves anteriores | `K` |
| Invencibilidade (depuração) | `G` |
| Música de fundo liga/desliga | `Q` |
| Câmera orbital (inspeção) | `C` |

## Itens do T3

### Texturas
- **Castelo:** muralhas, torres e pórtico com textura de arenito em blocos
  (`stonewall.jpg`, parecida com a pedra de Bodiam) e **normal mapping**
  (`stonewall_normal.jpg`, gerado com `ferramentas/gerar_normal_map.py`).
- **Repetição:** as UVs das peças são recalculadas a partir da posição dos
  vértices (1 unidade de UV = 1 unidade do castelo; `textures.js`), então as
  pedras têm o mesmo tamanho numa muralha de 80 unidades e num merlão de 1,8.
  O tamanho de um ladrilho é definido no material (`texture.repeat`). Nas torres
  cilíndricas a textura acompanha a curvatura (UV cilíndrica).
- **Construções internas, entrada e portas:** pedra cinza com normal map nas
  construções e escadas, madeira nas portas/escotilha/barris, caixotes,
  tábuas no telhado do poço, ferro na grade, calçada de pedriscos no pátio,
  assoalho nos alojamentos, grama e areia no chão.
- **Armas:** besta com madeira e metal; escudo de tábuas de madeira (com normal
  map) na face interna, cintas de ferro e alça.
- **Pedestais e portal:** cada pedestal tem uma textura própria (cor + símbolo)
  nas faces frontal e traseira, da mesma cor da chave que ele aceita; o portal
  tem uma textura de redemoinho que gira e brilha (`emissiveMap`).
- Chaves e inimigos: sem textura nova (como permitido).

### Shaders
- **Skyboxes animadas (`ceu.js`):** duas skyspheres com `ShaderMaterial`
  próprio. Gradiente horizonte/zênite, Sol/Lua na direção da luz principal,
  nuvens com ruído fractal (fbm) se movendo com o tempo e, à noite, estrelas
  piscando.
- **Água:** classe `Water` (`build/jsm/objects/Water.js`, a mesma do exemplo
  `exampleShaderWater`) na célula central do mapa; o brilho do Sol/Lua na água
  muda com o horário.
- **Fogo:** shader do repositório (`libs/util/shaders/fire.js`) em 17 tochas:
  construções internas, torres cilíndricas, torres centrais, pórtico (duas) e
  uma em cada pedestal. Cada tocha tem luz pontual. A malha do fogo é escalada
  para o tamanho da tocha e o `fireScale` (passo do raymarching) é ajustado na
  mesma proporção — sem isso o fogo pequeno ficaria quase invisível.

### Novos assets
- **Escudo:** botão direito do mouse (segurar). A besta desce e o escudo sobe
  (animação); ao soltar, volta a besta. Ocupa ~3/4 da altura da tela.
- **Caminho externo, plano base e árvores:** o mundo é uma matriz 3x3; a célula
  central tem o castelo, a água e o acesso, e as outras 8 formam o plano base de
  grama. A trilha de saída continua o passadiço até a borda do mundo e um anel
  de trilha contorna a água. Três tipos de árvore (glTF low poly) em fileiras dos
  dois lados das trilhas (~500 árvores, com `InstancedMesh`).

### Inimigos e gameplay
- Com o jogador perto e à vista (teste de linha de visão contra o cenário), o
  inimigo para a patrulha, **gira com animação** até ficar de frente e só então
  atira. Slime atira bolhas de **gosma** verde; dragão atira **bolas de fogo**.
  Todos os projéteis têm `emissive` e são bem mais lentos que os dardos.
- **HP:** barra (canto inferior esquerdo). Projétil: −10%; com o escudo
  erguido: −1%. Morte → tela "Você morreu" com reinício. Entrar no portal
  aberto → tela de fim de jogo com reinício.
- **Invencibilidade (`G`):** guarda o HP atual; ao desligar, a barra volta ao
  estado anterior.

### Sons
- Jogador: atingido / disparo da besta / pegar chave (e troca de arma, bloqueio
  com escudo).
- Inimigos (som posicional): atingidos / disparam / morrem.
- Sistema: música de fundo (`Q`, começa ligada) / porta abrindo / portal
  abrindo e fechando / chave posicionada no pedestal.

### Outros
- **Tela de carregamento:** todos os assets (texturas, modelos e sons) passam
  pelo mesmo `LoadingManager`; a barra mostra o progresso real e o botão START
  só é liberado no fim. O fundo é uma imagem do próprio castelo.

## Créditos dos assets novos

| Asset | Origem | Licença |
|---|---|---|
| `assets/objects/arvores/tree-big.glb`, `tree-small.glb` | Kenney, via pmndrs/market-assets | CC0 |
| `assets/objects/arvores/low-poly-tree.glb` | saravieira, via pmndrs/market-assets | CC0 |
| `musica_fundo.mp3` | "Loop - House in a Forest", HorrorPen (OpenGameArt) | CC-BY 3.0 |
| `chave_pegar`, `inimigo_*`, `troca_arma`, `chave_pedestal` | Kenney (Starter Kits) | CC0 / MIT |
| `jogador_atingido`, `porta_abrir` | dorian.mastin (freesound), via godot-demo-projects | CC0 |
| `besta_disparo`, `escudo_bloqueio` | godot-demo-projects (platformer) | MIT |
| `portal_abrir`, `portal_fechar` | Red Eclipse, via godot-demo-projects | CC-BY-SA 4.0 |
| Normal maps, texturas dos pedestais/portal, tela de carregamento | gerados pelo grupo (`ferramentas/`, captura do jogo) | — |

## Itens do T2

### Inimigos e chaves
- Dois modelos importados (`Slime` — monstro de gosma que se arrasta,
  morre com **5** disparos; `BlueDragon` — dragão que voa, morre com **3**), dois
  de cada.
- Posições: um dragão no **caminho de ronda da muralha oeste**, um guardião
  **dentro dos alojamentos**, um dragão e um guardião no pátio.
- Cada inimigo tem uma luz pontual colorida (verde / azul) de baixa intensidade e
  uma barra de energia que sempre fica de frente para a câmera.
- Ao zerar a energia, o inimigo some com uma transição de opacidade e solta uma
  **chave** (esfera `MeshPhongMaterial` com `emissive`), coletada ao chegar perto.
- Os inimigos só aparecem à **noite**.

### Interior do castelo
- Praça circular com a escotilha e 4 pedestais. Chegando perto de um pedestal
  com chave, ela é posicionada sobre ele e a luz pontual dele acende.
- Com as 4 chaves, as folhas da escotilha se abrem e o portal (poço recortado na
  ilha via CSG) brilha.

### Ambiente
- **Ilha e acesso:** a ilha do castelo tem o topo em `y = 0`; o acesso fica em
  `y = -0.2` (alturas diferentes, sem Z-fighting) e a água em `y = -2`
  (unidades do castelo). Barreiras invisíveis impedem cair na água.
- **Seteiras (CSG):** arco com base reta e topo arredondado (`arcoCSG`). Nas
  muralhas o corte atravessa a parede; em sólidos maciços (torres) vira um nicho
  com fundo escuro.
- **Pórtico (CSG):** túnel em arco recortado no bloco central da portaria, com
  arquivolta (arco maior − arco menor).
- **Torres cilíndricas acessíveis (CSG):** câmara interna no nível do caminho de
  ronda e duas portas em arco (uma para cada muralha). As torres ligam os
  caminhos de ronda das muralhas que se encontram nelas.

### Iluminação e materiais
- Luz direcional principal (Sol às 10h / Lua às 18h) com sombra em todos os
  elementos; luz direcional de preenchimento oposta, sem sombra; luz ambiente
  fraca.
- Sombras: mapa 4096×4096 (PCF) com o frustum restrito ao castelo.
- Todos os objetos usam `MeshLambertMaterial`, exceto as chaves
  (`MeshPhongMaterial` com `emissive`). No T3 os materiais Lambert ganharam
  textura (`map`) e normal map (`normalMap`).

### Interação
- Personagem um pouco mais alto que no T1 (altura 2,1; olhos a 1,95).
- `SHIFT`: aceleração suave até 1,75× a velocidade e leve abertura do FOV.
- `ESPAÇO`: pulo com *coyote time* e *buffer*, pequena "afundada" ao aterrissar.

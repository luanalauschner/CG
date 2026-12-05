/**
 * =====================================================================================
 *  T2 - INIMIGOS
 * =====================================================================================
 *  Dois modelos importados (OBJ + MTL, assets/objects), dois inimigos de cada:
 *
 *    MONSTRO DE GOSMA (Slime) - monstro de gosma que se ARRASTA pelo
 *        chão, balançando o corpo. Morre com 5 disparos.
 *    DRAGÃO AZUL (BlueDragon) - VOA/flutua, subindo e descendo e inclinando nas
 *        curvas. Morre com 3 disparos.
 *
 *  Posicionamento (exigido pelo enunciado):
 *    - um dragão patrulha o CAMINHO DE RONDA da muralha oeste;
 *    - um slime fica DENTRO dos alojamentos (construção interna oeste);
 *    - os outros dois ficam no pátio.
 *
 *  Cada inimigo tem:
 *    - uma luz pontual colorida de baixa intensidade (fácil de identificar);
 *    - uma barra de energia (dois planos sempre virados para a câmera);
 *    - ao zerar o HP, desaparece com uma transição de opacidade e solta uma chave.
 *  Os inimigos só existem no turno da NOITE (ver setNoite()).
 *
 *  Todos os materiais dos modelos são convertidos para MeshLambertMaterial
 *  (mantendo a textura), como pede o enunciado.
 *
 *  T3 - OS INIMIGOS ATIRAM
 *    - Quando o jogador está PERTO (alcance de cada tipo) e À VISTA (nenhuma parede
 *      no caminho), o inimigo para a patrulha e GIRA suavemente (animação) até ficar
 *      de frente para ele. Só atira quando já está virado para o jogador.
 *    - Projéteis relacionados ao tipo do inimigo:
 *         slime  -> bolha de GOSMA verde (com gotas menores atrás);
 *         dragão -> BOLA DE FOGO (núcleo amarelo + chama laranja translúcida).
 *      Todos têm brilho próprio (parâmetro 'emissive' do material) e são bem mais
 *      lentos que os dardos da besta (13-16 contra 75 unidades/s).
 *    - Um projétil que acerta o jogador chama o callback 'aoAtingirJogador' (o dano
 *      de 10% ou 1%, com o escudo, é calculado em jogo.js).
 *    - Sons: disparo, dano e morte (sons posicionais, saem de onde está o inimigo).
 *    - Cada inimigo solta a SUA chave (índice 'chave' em INSTANCIAS).
 * =====================================================================================
 */

import * as THREE from 'three';
import { OBJLoader } from '../build/jsm/loaders/OBJLoader.js';
import { MTLLoader } from '../build/jsm/loaders/MTLLoader.js';
import { getMaxSize } from '../libs/util/util.js';
import { ESCALA } from './environment.js';

const CAMINHO_MODELOS = './assets/objects/';

// Parâmetros de cada tipo de inimigo (medidas em unidades de MUNDO)
//   alcance : distância máxima até o jogador para o inimigo reagir e atirar
//   giro    : velocidade (rad/s) com que o inimigo vira para o jogador
//   cadencia: tempo (s) entre dois disparos
//   projetil: tipo, velocidade (unid./s) e raio do projétil
const TIPOS = {
   slime: {
      arquivo: 'Slime', tamanho: 3.6, vida: 5, velocidade: 1.8,
      flutua: false, corLuz: "rgb(120,255,110)",
      alcance: 24, giro: 2.2, cadencia: 2.4,
      projetil: { tipo: 'gosma', velocidade: 13, raio: 0.3 }
   },
   dragao: {
      arquivo: 'BlueDragon', tamanho: 4.4, vida: 3, velocidade: 3.2,
      flutua: true, alturaVoo: 1.6, corLuz: "rgb(90,170,255)",
      alcance: 32, giro: 3.0, cadencia: 1.9,
      projetil: { tipo: 'fogo', velocidade: 16, raio: 0.34 }
   }
};

const MIRA_OK      = 0.12; // diferença máxima (rad) entre a frente do inimigo e o jogador para atirar
const VIDA_PROJETIL = 7.0; // s até um projétil que não acertou nada sumir

// Onde fica cada inimigo (coordenadas do CASTELO, multiplicadas por ESCALA).
//   'linha'  : patrulha indo e voltando entre a e b
//   'circulo': voa em círculo em volta do centro
//   'chao'   : altura do piso sob o inimigo (onde a chave cai quando ele morre)
//   'chave'  : índice da chave (cor/pedestal) que o inimigo solta ao morrer
const INSTANCIAS = [
   { tipo: 'dragao', rota: 'linha',   a: [-39.6, 25, -22], b: [-39.6, 25, 22], chao: 25, chave: 0 }, // caminho de ronda oeste
   { tipo: 'slime',  rota: 'linha',   a: [-25, 0, -8],     b: [-25, 0, 8],     chao: 0,  chave: 1 }, // dentro dos alojamentos
   { tipo: 'dragao', rota: 'circulo', centro: [0, 4, -18], raio: 7,            chao: 0,  chave: 2 }, // pátio (voando)
   { tipo: 'slime',  rota: 'linha',   a: [-12, 0, -27],    b: [10, 0, -27],    chao: 0,  chave: 3 }  // pátio norte
];

const BARRA = { largura: 2.0, altura: 0.2, borda: 0.05 };
const TEMPO_MORTE = 1.4; // duração do fade-out (s)

export class SistemaDeInimigos {
   /**
    * @param {THREE.Scene} scene
    * @param {Function} aoMorrer callback(posicaoDoChao, indiceDaChave) - solta a chave
    * @param {Object} opcoes
    *   opcoes.collision        sistema de colisão (visão do jogador e projéteis)
    *   opcoes.sons             sistema de sons (sons.js)
    *   opcoes.gerenciador      LoadingManager (tela de carregamento)
    *   opcoes.aoAtingirJogador callback(projetil) chamado quando um projétil acerta o jogador
    */
   constructor(scene, aoMorrer, opcoes = {}) {
      this.scene    = scene;
      this.aoMorrer = aoMorrer;
      this.collision = opcoes.collision;
      this.sons      = opcoes.sons || null;
      this.gerenciador = opcoes.gerenciador;
      this.aoAtingirJogador = opcoes.aoAtingirJogador || (() => {});
      this.inimigos = [];
      this.projeteis = [];
      this.noite    = false;
      this.carregado = false;
      this._criarRecursosProjeteis();

      // Geometrias/materiais compartilhados das barras de vida.
      // O preenchimento tem a origem na borda ESQUERDA: escalar em X "esvazia"
      // a barra da direita para a esquerda.
      this.geoFundo = new THREE.PlaneGeometry(BARRA.largura + 2 * BARRA.borda, BARRA.altura + 2 * BARRA.borda);
      this.geoBarra = new THREE.PlaneGeometry(BARRA.largura, BARRA.altura).translate(BARRA.largura / 2, 0, 0);

      this._carregarModelos();
   }

   // ---------------------------------------------------------------------------
   // CARREGAMENTO (mesmo padrão de examples/geometriesExternalObjects.js)
   // ---------------------------------------------------------------------------
   _carregarOBJ(nome) {
      return new Promise((resolve, reject) => {
         const mtlLoader = new MTLLoader(this.gerenciador);
         mtlLoader.setPath(CAMINHO_MODELOS);
         mtlLoader.load(nome + '.mtl', (materiais) => {
            materiais.preload();
            const objLoader = new OBJLoader(this.gerenciador);
            objLoader.setMaterials(materiais);
            objLoader.setPath(CAMINHO_MODELOS);
            objLoader.load(nome + '.obj', resolve, undefined, reject);
         }, undefined, reject);
      });
   }

   async _carregarModelos() {
      const nomes = Object.keys(TIPOS);
      const modelos = await Promise.all(nomes.map(n => this._carregarOBJ(TIPOS[n].arquivo)));
      const base = {};
      nomes.forEach((n, i) => base[n] = this._prepararModelo(modelos[i], TIPOS[n].tamanho));

      for (const def of INSTANCIAS) this._criarInimigo(def, base[def.tipo]);
      this.carregado = true;
      this.setNoite(this.noite);
   }

   /** Normaliza o tamanho, apoia a base em y = 0 e centraliza em XZ. */
   _prepararModelo(obj, tamanho) {
      const s = tamanho / getMaxSize(obj);
      obj.scale.set(s, s, s);
      const caixa = new THREE.Box3().setFromObject(obj);
      const centro = caixa.getCenter(new THREE.Vector3());
      obj.position.set(-centro.x, -caixa.min.y, -centro.z);

      const modelo = new THREE.Group();
      modelo.add(obj);
      return modelo;
   }

   _criarInimigo(def, modeloBase) {
      const tipo = TIPOS[def.tipo];

      // raiz (posição, nunca gira) -> corpo (orientação/animação) -> modelo
      const raiz = new THREE.Group();
      const corpo = new THREE.Group();
      const modelo = modeloBase.clone(true);
      corpo.add(modelo);
      raiz.add(corpo);
      this.scene.add(raiz);

      // Materiais próprios (Lambert) para cada inimigo: precisam ser independentes
      // para o "flash" de dano e para o fade-out de um não afetar os outros.
      const materiais = [];
      modelo.traverse((filho) => {
         if (!filho.isMesh) return;
         const converter = (m) => {
            const lambert = new THREE.MeshLambertMaterial({
               map: m.map || null,
               color: m.map ? 0xffffff : m.color,
               side: THREE.DoubleSide
            });
            materiais.push(lambert);
            return lambert;
         };
         filho.material = Array.isArray(filho.material) ? filho.material.map(converter)
                                                        : converter(filho.material);
         filho.castShadow = filho.receiveShadow = true;
      });

      // Dimensões já na escala final (para a barra, a luz e o acerto)
      const caixa = new THREE.Box3().setFromObject(modelo);
      const altura = caixa.max.y - caixa.min.y;
      const raioAcerto = 0.42 * Math.max(caixa.max.x - caixa.min.x, caixa.max.z - caixa.min.z);

      // Luz pontual de baixa intensidade, colorida, no meio do corpo.
      // Ela fica direto na CENA (e não dentro da raiz do inimigo): o three.js só
      // conta luzes visíveis e presentes na cena, e mudar o NÚMERO de luzes obriga
      // a recompilar os shaders de TODOS os materiais - o jogo travava ao apertar
      // H (raiz.visible muda) e quando um inimigo morria (raiz sai da cena).
      // Assim o número de luzes é sempre o mesmo; só a intensidade muda.
      const luz = new THREE.PointLight(tipo.corLuz, 0, 13, 1.4);
      this.scene.add(luz);

      // Barra de energia: fundo escuro + preenchimento. Usa Lambert com emissive
      // para ser legível tanto de dia quanto de noite.
      const barra = new THREE.Group();
      barra.position.y = altura + 0.6;
      const matFundo = new THREE.MeshLambertMaterial({ color: 0x000000, emissive: "rgb(25,8,8)",
                                                       transparent: true, opacity: 0.85 });
      const matBarra = new THREE.MeshLambertMaterial({ color: 0x000000, emissive: "rgb(60,230,70)",
                                                       transparent: true });
      const fundo = new THREE.Mesh(this.geoFundo, matFundo);
      const preench = new THREE.Mesh(this.geoBarra, matBarra);
      preench.position.set(-BARRA.largura / 2, 0, 0.01);
      barra.add(fundo, preench);
      raiz.add(barra);

      const ini = {
         def, tipo, raiz, corpo, luz, alturaLuz: altura * 0.55,
         barra, preench, matBarra, matFundo, materiais,
         altura, raioAcerto,
         vida: tipo.vida, vidaMax: tipo.vida,
         t: Math.random(),          // fase da patrulha (0..1 ida e volta)
         sentido: 1,
         tempo: Math.random() * 10, // fase das animações
         flash: 0,
         morrendo: false, tMorte: 0, removido: false,
         // T3 - combate
         alerta: false,             // jogador perto e à vista: parou para atirar
         recargaTiro: 1 + Math.random(),
         tempoVisao: Math.random() * 0.3, // próximo teste de linha de visão
         temVisao: false
      };
      // Posição inicial
      this._posicionar(ini, 0);
      this._moverLuz(ini);
      this.inimigos.push(ini);
   }

   /** A luz (que está na cena, não na raiz) acompanha o inimigo. */
   _moverLuz(ini) {
      ini.luz.position.copy(ini.raiz.position);
      ini.luz.position.y += ini.alturaLuz;
   }

   // ---------------------------------------------------------------------------
   // DIA / NOITE
   // ---------------------------------------------------------------------------
   /** Os inimigos (e suas luzes) só existem no turno da noite. */
   setNoite(noite) {
      this.noite = noite;
      for (const ini of this.inimigos) {
         if (ini.removido) continue;
         ini.raiz.visible = noite;
         // A luz não é removida (só a intensidade muda) para não mudar o número
         // de luzes da cena, o que forçaria a recompilação dos shaders.
         if (!noite) ini.luz.intensity = 0;
      }
   }

   // ---------------------------------------------------------------------------
   // DANO
   // ---------------------------------------------------------------------------
   /**
    * Verifica se um ponto (ponta do dardo) está dentro de algum inimigo vivo.
    * O volume de acerto é um cilindro vertical em volta do modelo.
    * @returns {Object|null} o inimigo atingido
    */
   testarAcerto(ponto) {
      if (!this.noite) return null;
      for (const ini of this.inimigos) {
         if (ini.removido || ini.morrendo) continue;
         const p = ini.raiz.position;
         const dx = ponto.x - p.x, dz = ponto.z - p.z;
         if (dx * dx + dz * dz > ini.raioAcerto * ini.raioAcerto) continue;
         if (ponto.y < p.y || ponto.y > p.y + ini.altura) continue;
         return ini;
      }
      return null;
   }

   /** Aplica um disparo de dano ao inimigo. */
   atingir(ini) {
      if (ini.morrendo) return;
      ini.vida = Math.max(0, ini.vida - 1);
      ini.flash = 1;
      // Atingido, o inimigo reage na hora (mesmo que o jogador esteja longe)
      ini.alerta = true;
      if (ini.vida === 0) {
         ini.morrendo = true;
         ini.tMorte = 0;
         for (const m of ini.materiais) { m.transparent = true; m.depthWrite = false; }
         this._som('inimigoMorte', ini);
      } else {
         this._som('inimigoAtingido', ini);
      }
   }

   _som(nome, ini) {
      if (this.sons) this.sons.tocarEm(nome, ini.raiz.position);
   }

   /** Volta todos os inimigos ao estado inicial e remove os projéteis (reinício). */
   reiniciar() {
      for (const ini of this.inimigos) {
         if (ini.removido) this.scene.add(ini.raiz);
         ini.removido = false;
         ini.morrendo = false;
         ini.tMorte = 0;
         ini.vida = ini.vidaMax;
         ini.flash = 0;
         ini.alerta = false;
         ini.recargaTiro = 1 + Math.random();
         ini.t = Math.random();
         ini.sentido = 1;
         ini.corpo.position.set(0, 0, 0);
         ini.corpo.rotation.set(0, 0, 0);
         for (const m of ini.materiais) { m.opacity = 1; m.transparent = false; m.depthWrite = true; }
         ini.matBarra.opacity = 1;
         ini.matFundo.opacity = 0.85;
         this._posicionar(ini, 0);
         this._moverLuz(ini);
      }
      for (const p of this.projeteis) this.scene.remove(p.malha);
      this.projeteis = [];
      this.setNoite(this.noite);
   }

   get vivos() {
      return this.inimigos.filter(i => !i.removido && !i.morrendo).length;
   }

   // ---------------------------------------------------------------------------
   // ATUALIZAÇÃO
   // ---------------------------------------------------------------------------
   _posicionar(ini, delta) {
      const tipo = ini.tipo, def = ini.def;
      const anterior = ini.raiz.position.clone();

      if (def.rota === 'linha') {
         const a = new THREE.Vector3(...def.a).multiplyScalar(ESCALA);
         const b = new THREE.Vector3(...def.b).multiplyScalar(ESCALA);
         const comp = a.distanceTo(b);
         ini.t += ini.sentido * (tipo.velocidade * delta) / comp;
         if (ini.t > 1) { ini.t = 1; ini.sentido = -1; }
         if (ini.t < 0) { ini.t = 0; ini.sentido = 1; }
         // Desacelera perto das pontas (suaviza a meia-volta)
         const s = ini.t * ini.t * (3 - 2 * ini.t);
         ini.raiz.position.lerpVectors(a, b, s);
      } else {
         const c = new THREE.Vector3(...def.centro).multiplyScalar(ESCALA);
         const r = def.raio * ESCALA;
         ini.t += (tipo.velocidade * delta) / r;
         ini.raiz.position.set(c.x + Math.cos(ini.t) * r, c.y, c.z + Math.sin(ini.t) * r);
      }

      // Altura: dragões voam (sobem e descem), guardiões se arrastam no chão
      if (tipo.flutua) ini.raiz.position.y += tipo.alturaVoo + Math.sin(ini.tempo * 1.5) * 1.2;

      // Orientação: vira suavemente para a direção do movimento
      const dir = ini.raiz.position.clone().sub(anterior);
      dir.y = 0;
      if (dir.lengthSq() > 1e-6) {
         const alvo = Math.atan2(dir.x, dir.z);
         let diff = alvo - ini.corpo.rotation.y;
         diff = Math.atan2(Math.sin(diff), Math.cos(diff)); // menor ângulo
         ini.corpo.rotation.y += diff * Math.min(1, 6 * delta);
         // Dragão inclina nas curvas
         if (tipo.flutua) ini.corpo.rotation.z = THREE.MathUtils.lerp(ini.corpo.rotation.z,
                                                     -diff * 0.6, Math.min(1, 4 * delta));
      }

      // Guardião: balanço lateral e "arrasto" (leve compressão) enquanto anda
      if (!tipo.flutua) {
         ini.corpo.rotation.z = Math.sin(ini.tempo * 3.0) * 0.06;
         ini.corpo.scale.y = 1 + Math.sin(ini.tempo * 6.0) * 0.025;
      }
   }

   /**
    * @param {number} delta
    * @param {THREE.Camera} camera câmera ativa (para as barras ficarem de frente)
    * @param {Object} jogador { pos: posição dos pés, altura, raio } (alvo dos disparos)
    */
   update(delta, camera, jogador) {
      if (!this.carregado) return;

      this._atualizarProjeteis(delta, jogador);

      for (const ini of this.inimigos) {
         if (ini.removido) continue;
         ini.tempo += delta;

         if (!ini.morrendo) {
            this._atualizarAlerta(ini, delta, jogador);
            // Em alerta o inimigo PARA de patrulhar (delta 0: só a flutuação/balanço
            // continuam) e vira para o jogador; senão segue a patrulha normal
            this._posicionar(ini, ini.alerta ? 0 : delta);
            if (ini.alerta) this._mirarEAtirar(ini, delta, jogador);
         }

         // Barra de energia: sempre virada para a câmera (a raiz não gira, então
         // basta copiar a orientação da câmera)
         ini.barra.quaternion.copy(camera.quaternion);
         const frac = ini.vida / ini.vidaMax;
         ini.preench.scale.x = Math.max(frac, 0.0001);
         // verde -> amarelo -> vermelho conforme a energia cai
         ini.matBarra.emissive.setRGB(Math.min(1, 2 * (1 - frac)) * 0.95, Math.min(1, 2 * frac) * 0.9, 0.12);

         // Flash de dano (emissive avermelhado que se apaga rapidamente)
         if (ini.flash > 0) ini.flash = Math.max(0, ini.flash - delta * 6);
         for (const m of ini.materiais) m.emissive.setRGB(ini.flash * 0.9, ini.flash * 0.15, ini.flash * 0.1);

         // Luz pontual (pulsa levemente para chamar atenção)
         let intensidadeLuz = this.noite ? 9 + Math.sin(ini.tempo * 4) * 2 : 0;

         // Morte: transição de opacidade, depois some e solta a chave
         if (ini.morrendo) {
            ini.tMorte += delta;
            const op = Math.max(0, 1 - ini.tMorte / TEMPO_MORTE);
            for (const m of ini.materiais) m.opacity = op;
            ini.matBarra.opacity = op;
            ini.matFundo.opacity = 0.85 * op;
            intensidadeLuz *= op;
            ini.corpo.position.y += delta * (ini.tipo.flutua ? 0.6 : -0.4); // afunda/sobe ao sumir
            if (op === 0) {
               ini.removido = true;
               this.scene.remove(ini.raiz);
               // A chave aparece no chão onde o inimigo estava
               const chao = ini.raiz.position.clone();
               chao.y = ini.def.chao * ESCALA;
               this.aoMorrer(chao, ini.def.chave);
            }
         }
         ini.luz.intensity = ini.removido ? 0 : intensidadeLuz;
         this._moverLuz(ini);
      }
   }

   // ---------------------------------------------------------------------------
   // T3 - COMBATE: ALERTA, MIRA E DISPARO
   // ---------------------------------------------------------------------------

   /** Centro do corpo do inimigo (origem dos disparos e da linha de visão). */
   _centro(ini, alvo = new THREE.Vector3()) {
      alvo.copy(ini.raiz.position);
      alvo.y += ini.altura * 0.5;
      return alvo;
   }

   /** Peito do jogador (para onde os inimigos miram). */
   _peito(jogador, alvo = new THREE.Vector3()) {
      alvo.copy(jogador.pos);
      alvo.y += jogador.altura * 0.6;
      return alvo;
   }

   /**
    * Linha de visão: amostra pontos no segmento inimigo -> jogador e verifica se
    * algum está dentro de uma parede (mesmo teste de colisão usado pelos dardos).
    */
   _temVisao(de, ate) {
      const dir = new THREE.Vector3().subVectors(ate, de);
      const dist = dir.length();
      dir.divideScalar(dist);
      const p = new THREE.Vector3();
      // começa um pouco fora do corpo do inimigo e termina antes do jogador
      for (let d = 1.6; d < dist - 1.0; d += 1.2) {
         p.copy(de).addScaledVector(dir, d);
         if (this.collision.sphereCollision(p, 0.12) !== null) return false;
      }
      return true;
   }

   /** Decide se o inimigo entra (ou sai) do estado de alerta. */
   _atualizarAlerta(ini, delta, jogador) {
      if (!this.noite || !jogador) { ini.alerta = false; return; }
      const centro = this._centro(ini), peito = this._peito(jogador);
      const dist = centro.distanceTo(peito);

      // A linha de visão é testada algumas vezes por segundo (não a cada quadro)
      ini.tempoVisao -= delta;
      if (ini.tempoVisao <= 0) {
         ini.tempoVisao = 0.3;
         ini.temVisao = dist < ini.tipo.alcance && this._temVisao(centro, peito);
      }
      // Sai do alerta com uma folga de distância (evita ficar alternando na borda)
      if (ini.alerta) ini.alerta = dist < ini.tipo.alcance * 1.25 && ini.temVisao;
      else            ini.alerta = dist < ini.tipo.alcance && ini.temVisao;
   }

   /** Gira o inimigo (com animação) para o jogador e atira quando estiver de frente. */
   _mirarEAtirar(ini, delta, jogador) {
      const p = ini.raiz.position;
      const alvo = Math.atan2(jogador.pos.x - p.x, jogador.pos.z - p.z);
      let diff = alvo - ini.corpo.rotation.y;
      diff = Math.atan2(Math.sin(diff), Math.cos(diff));           // menor ângulo
      const passo = ini.tipo.giro * delta;                         // velocidade angular limitada
      ini.corpo.rotation.y += THREE.MathUtils.clamp(diff, -passo, passo);
      if (ini.tipo.flutua) ini.corpo.rotation.z = THREE.MathUtils.lerp(ini.corpo.rotation.z, 0, Math.min(1, 4 * delta));

      ini.recargaTiro -= delta;
      if (Math.abs(diff) < MIRA_OK && ini.recargaTiro <= 0 && ini.temVisao) {
         ini.recargaTiro = ini.tipo.cadencia * (0.85 + Math.random() * 0.3);
         this._atirar(ini, jogador);
      }
   }

   _criarRecursosProjeteis() {
      // Geometrias e materiais compartilhados. Todos com 'emissive' (brilho próprio).
      this.geoEsfera = new THREE.SphereGeometry(1, 16, 12);
      this.matGosma = new THREE.MeshPhongMaterial({
         color: "rgb(90,230,80)", emissive: "rgb(40,200,40)", emissiveIntensity: 1.3,
         specular: "rgb(220,255,220)", shininess: 80, transparent: true, opacity: 0.9
      });
      this.matFogoNucleo = new THREE.MeshLambertMaterial({
         color: "rgb(255,230,120)", emissive: "rgb(255,190,60)", emissiveIntensity: 1.6
      });
      this.matFogoChama = new THREE.MeshLambertMaterial({
         color: "rgb(255,110,20)", emissive: "rgb(255,80,0)", emissiveIntensity: 1.4,
         transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending
      });
   }

   /** Cria a malha do projétil de acordo com o tipo do inimigo. */
   _malhaProjetil(def) {
      const g = new THREE.Group();
      if (def.tipo === 'gosma') {
         const bolha = new THREE.Mesh(this.geoEsfera, this.matGosma);
         bolha.scale.setScalar(def.raio);
         g.add(bolha);
         // gotas menores "escorrendo" atrás da bolha principal (-Z local = frente)
         for (let i = 1; i <= 2; i++) {
            const gota = new THREE.Mesh(this.geoEsfera, this.matGosma);
            gota.scale.setScalar(def.raio * (0.55 - i * 0.15));
            gota.position.z = def.raio * (1.0 + i * 0.9);
            g.add(gota);
         }
      } else {
         const nucleo = new THREE.Mesh(this.geoEsfera, this.matFogoNucleo);
         nucleo.scale.setScalar(def.raio * 0.6);
         const chama = new THREE.Mesh(this.geoEsfera, this.matFogoChama);
         chama.scale.set(def.raio, def.raio, def.raio * 1.7);   // chama alongada para trás
         chama.position.z = def.raio * 0.4;
         g.add(nucleo, chama);
         g.userData.chama = chama;
      }
      g.traverse(o => { if (o.isMesh) { o.castShadow = false; o.receiveShadow = false; } });
      return g;
   }

   _atirar(ini, jogador) {
      const def = ini.tipo.projetil;
      // Sai da frente do inimigo, na altura do meio do corpo
      const origem = this._centro(ini);
      const frente = new THREE.Vector3(Math.sin(ini.corpo.rotation.y), 0, Math.cos(ini.corpo.rotation.y));
      origem.addScaledVector(frente, ini.raioAcerto * 0.9);

      const dir = this._peito(jogador).sub(origem).normalize();
      const malha = this._malhaProjetil(def);
      malha.position.copy(origem);
      malha.quaternion.setFromUnitVectors(new THREE.Vector3(0, 0, -1), dir);
      this.scene.add(malha);

      this.projeteis.push({ malha, def, vel: dir.multiplyScalar(def.velocidade), tempo: 0 });
      this._som('inimigoDisparo', ini);
   }

   _removerProjetil(i) {
      this.scene.remove(this.projeteis[i].malha);
      this.projeteis.splice(i, 1);
   }

   /** Move os projéteis e testa colisão com o jogador e com o cenário. */
   _atualizarProjeteis(delta, jogador) {
      const pos = new THREE.Vector3();
      for (let i = this.projeteis.length - 1; i >= 0; i--) {
         const pr = this.projeteis[i];
         pr.tempo += delta;

         // pequena animação: gosma "pulsa", fogo tremula
         const s = 1 + Math.sin(pr.tempo * 25) * 0.08;
         pr.malha.scale.set(s, s, 1 / s);
         if (pr.malha.userData.chama) pr.malha.userData.chama.material.opacity = 0.45 + Math.random() * 0.2;

         // Sub-passos para não "atravessar" o jogador ou paredes finas
         const nSub = Math.max(1, Math.ceil(pr.vel.length() * delta / 0.3));
         let fim = pr.tempo > VIDA_PROJETIL;
         for (let k = 0; k < nSub && !fim; k++) {
            pr.malha.position.addScaledVector(pr.vel, delta / nSub);
            pos.copy(pr.malha.position);

            // 1) Jogador: cilindro vertical (pés em jogador.pos)
            if (jogador) {
               const dx = pos.x - jogador.pos.x, dz = pos.z - jogador.pos.z;
               const r = jogador.raio + pr.def.raio;
               if (dx * dx + dz * dz < r * r && pos.y > jogador.pos.y - pr.def.raio &&
                   pos.y < jogador.pos.y + jogador.altura + pr.def.raio) {
                  this.aoAtingirJogador(pr);
                  fim = true;
                  break;
               }
            }
            // 2) Cenário
            if (this.collision.sphereCollision(pos, pr.def.raio * 0.5) !== null) fim = true;
         }
         if (fim) this._removerProjetil(i);
      }
   }
}

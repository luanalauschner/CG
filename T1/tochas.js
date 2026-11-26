/**
 * =====================================================================================
 *  T3 - TOCHAS COM SHADER DE FOGO
 * =====================================================================================
 *  Cada tocha é formada por:
 *    - o ASSET da tocha (modelado aqui, com texturas de madeira e ferro):
 *        * tocha de PAREDE: suporte de ferro preso à parede + cabo de madeira
 *          inclinado + copa de ferro;
 *        * tocha de PÉ (pedestais): haste de ferro com base e copa;
 *    - o FOGO: o shader de fogo do repositório (libs/util/shaders/fire.js, o mesmo
 *      de examples/exampleShaderFire.js). É um raymarching volumétrico dentro de uma
 *      caixa unitária; como o cálculo é feito no espaço do OBJETO (invModelMatrix),
 *      basta ESCALAR a malha para o fogo ficar do tamanho da tocha (bem menor que o
 *      bloco do exemplo). Cada tocha tem uma escala e um deslocamento de tempo
 *      próprios, para as chamas não ficarem idênticas e sincronizadas;
 *    - uma LUZ PONTUAL alaranjada, que tremula levemente.
 *
 *  Posições (enunciado): construções internas, torres cilíndricas, torres centrais
 *  (quadradas), pórtico de entrada (duas) e uma em cada pedestal.
 *  As coordenadas abaixo estão em unidades do CASTELO (multiplicadas por ESCALA).
 * =====================================================================================
 */

import * as THREE from 'three';
import Fire from '../libs/util/shaders/fire.js';
import { ESCALA } from './environment.js';
import { materialTexturizado, carregarTextura, TEX_LOCAL, TEX_REPO } from './textures.js';

// Tochas de PAREDE: posição (castelo) e direção para onde a tocha aponta (para fora da parede)
const TOCHAS_PAREDE = [
   // Construção interna A - alojamentos (parede oeste, lado de dentro)
   { p: [-32.95, 5.5, -3.5], n: [1, 0, 0] },
   { p: [-32.95, 5.5,  3.5], n: [1, 0, 0] },
   // Construção interna B - torre de menagem (parede leste, lado de dentro)
   { p: [32.75, 6.5, -5], n: [-1, 0, 0] },
   { p: [32.75, 6.5,  5], n: [-1, 0, 0] },
   // Torres cilíndricas: na parede da câmara, do lado oposto ao pátio
   ...[[-1, -1], [1, -1], [-1, 1], [1, 1]].map(([sx, sz]) => ({
      p: [40 * sx + sx * 6.5 * Math.SQRT1_2, 26.4, 40 * sz + sz * 6.5 * Math.SQRT1_2],
      n: [-sx * Math.SQRT1_2, 0, -sz * Math.SQRT1_2]
   })),
   // Torres centrais (quadradas, no meio das muralhas): face voltada ao caminho de ronda
   { p: [ 40.95, 26.6, 0], n: [-1, 0, 0] },  // leste
   { p: [-40.95, 26.6, 0], n: [ 1, 0, 0] },  // oeste
   { p: [0, 26.6, 40.95], n: [0, 0, -1] },   // sul (poterna)
   // Pórtico de entrada: duas, uma de cada lado da passagem, antes da grade
   { p: [ 3.95, 4.5, -47.6], n: [-1, 0, 0] },
   { p: [-3.95, 4.5, -47.6], n: [ 1, 0, 0] }
];

// Medidas da tocha em unidades de MUNDO
const TOCHA = { cabo: 0.55, raioCabo: 0.035, raioCopa: 0.085, alturaCopa: 0.12 };
const FOGO  = { largura: 0.30, altura: 0.62 };
const LUZ   = { cor: "rgb(255,150,60)", alcance: 16, decaimento: 1.4, dia: 2.5, noite: 9 };

export class SistemaDeTochas {
   /**
    * @param {THREE.Scene} scene
    * @param {Object} interior retornado por createInterior() (posições das tochas dos pedestais)
    */
   constructor(scene, interior) {
      this.scene = scene;
      this.tochas = [];
      this.noite = false;
      this.tempo = 0;

      // Textura do fogo: carregada como dado "cru" (sem conversão sRGB), como no
      // exemplo do repositório - o shader usa o canal vermelho como transparência
      this.texFogo = carregarTextura(TEX_REPO + 'fire.png', 1, false);
      this.texFogo.wrapS = this.texFogo.wrapT = THREE.ClampToEdgeWrapping;

      this.matMadeira = materialTexturizado({ mapa: TEX_REPO + 'wood.png', normal: TEX_LOCAL + 'wood_normal.jpg',
                                              cor: "rgb(120,80,50)", forcaNormal: 0.8 });
      this.matFerro   = materialTexturizado({ mapa: TEX_REPO + 'darkcement.jpg', normal: TEX_LOCAL + 'darkcement_normal.jpg',
                                              cor: "rgb(95,95,105)", forcaNormal: 0.6 });
      this.matCopa = this.matFerro.clone();       // copa aberta: precisa dos dois lados
      this.matCopa.side = THREE.DoubleSide;

      for (const t of TOCHAS_PAREDE) {
         const pos = new THREE.Vector3(...t.p).multiplyScalar(ESCALA);
         this._tochaDeParede(pos, new THREE.Vector3(...t.n));
      }
      for (const ped of interior.pedestais) this._tochaDePe(ped.tocha);
   }

   /** Copa + fogo + luz, montados sobre um grupo já posicionado (topo do cabo/haste). */
   _chama(grupo, topo) {
      const copa = new THREE.Mesh(new THREE.CylinderGeometry(TOCHA.raioCopa, TOCHA.raioCabo * 1.3,
                                                             TOCHA.alturaCopa, 12, 1, true), this.matCopa);
      copa.position.copy(topo);
      grupo.add(copa);

      // Fogo (shader): o tamanho varia um pouco de tocha para tocha.
      // CUIDADO NA CUSTOMIZAÇÃO: o shader anda pelo raio em passos de tamanho
      // 0.0288 * |fireScale| (em unidades de MUNDO), 20 passos. No exemplo
      // (caixa de 1 x 3 x 1 e fireScale = (1, 2.5, 1)) os 20 passos cobrem a caixa.
      // A tocha é ~10x menor: se o fireScale continuasse (1, 2.5, 1), quase todos
      // os passos cairiam FORA da caixa e o fogo ficaria praticamente invisível.
      // Por isso o fireScale acompanha a escala da malha (mesma proporção do exemplo).
      const fogo = new Fire(this.texFogo);
      const var_ = 0.85 + Math.random() * 0.3;
      fogo.scale.set(FOGO.largura * var_, FOGO.altura * var_, FOGO.largura * var_);
      fogo.setFileScale(new THREE.Vector3(fogo.scale.x, fogo.scale.y * 2.5 / 3, fogo.scale.z));
      fogo.position.copy(topo);
      fogo.position.y += TOCHA.alturaCopa / 2 + fogo.scale.y / 2 - 0.04;
      fogo.userData.semSombra = true;   // a caixa do shader não pode projetar sombra
      fogo.userData.semReceber = true;
      grupo.add(fogo);

      const luz = new THREE.PointLight(LUZ.cor, LUZ.dia, LUZ.alcance, LUZ.decaimento);
      luz.position.copy(fogo.position);
      luz.position.y += 0.1;
      grupo.add(luz);

      // Relógio próprio para o shader (Fire.update espera um THREE.Timer):
      // o deslocamento de tempo deixa cada chama dessincronizada das outras
      const desloc = Math.random() * 100;
      const relogio = { update: () => {}, getElapsed: () => this.tempo + desloc };

      this.tochas.push({ fogo, luz, relogio, fase: Math.random() * 10 });
   }

   /** Tocha presa à parede: suporte de ferro + cabo inclinado para fora. */
   _tochaDeParede(pos, normal) {
      const g = new THREE.Group();
      g.position.copy(pos);
      g.rotation.y = Math.atan2(normal.x, normal.z); // +Z local aponta para fora da parede
      this.scene.add(g);

      // Placa e braço do suporte
      const placa = new THREE.Mesh(new THREE.BoxGeometry(0.16, 0.3, 0.03), this.matFerro);
      placa.position.z = 0.015;
      const braco = new THREE.Mesh(new THREE.BoxGeometry(0.035, 0.035, 0.2), this.matFerro);
      braco.position.set(0, -0.05, 0.11);
      const anel = new THREE.Mesh(new THREE.TorusGeometry(0.05, 0.012, 6, 16), this.matFerro);
      anel.rotation.x = Math.PI / 2;
      anel.position.set(0, -0.05, 0.2);
      g.add(placa, braco, anel);

      // Cabo de madeira inclinado ~20° para fora da parede
      const incl = 0.35;
      const cabo = new THREE.Mesh(new THREE.CylinderGeometry(TOCHA.raioCabo, TOCHA.raioCabo * 0.75,
                                                             TOCHA.cabo, 10), this.matMadeira);
      cabo.rotation.x = incl;
      cabo.position.set(0, 0.05, 0.2 + Math.sin(incl) * 0.1);
      g.add(cabo);

      // Topo do cabo (ponto onde fica a copa com o fogo)
      const topo = new THREE.Vector3(0, 0.05 + Math.cos(incl) * TOCHA.cabo / 2,
                                     cabo.position.z + Math.sin(incl) * TOCHA.cabo / 2);
      this._chama(g, topo);
   }

   /** Tocha de pé (pedestais): base, haste de ferro e copa. */
   _tochaDePe(pos) {
      const g = new THREE.Group();
      g.position.copy(pos);
      this.scene.add(g);
      const alt = 1.5;
      const base = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.2, 0.08, 12), this.matFerro);
      base.position.y = 0.04;
      const haste = new THREE.Mesh(new THREE.CylinderGeometry(0.03, 0.04, alt, 10), this.matFerro);
      haste.position.y = alt / 2;
      const cabo = new THREE.Mesh(new THREE.CylinderGeometry(TOCHA.raioCabo, TOCHA.raioCabo, 0.3, 10), this.matMadeira);
      cabo.position.y = alt + 0.1;
      g.add(base, haste, cabo);
      this._chama(g, new THREE.Vector3(0, alt + 0.25 + TOCHA.alturaCopa / 2, 0));
   }

   /** Luz mais forte à noite (de dia o fogo aparece, mas ilumina pouco). */
   setNoite(noite) {
      this.noite = noite;
   }

   update(delta) {
      this.tempo += delta;
      const base = this.noite ? LUZ.noite : LUZ.dia;
      for (const t of this.tochas) {
         t.fogo.update(t.relogio);
         // tremulação: soma de senos com frequências diferentes
         const tremor = 0.85 + 0.1 * Math.sin(this.tempo * 9.0 + t.fase) +
                               0.05 * Math.sin(this.tempo * 23.0 + t.fase * 2.0);
         t.luz.intensity = base * tremor;
      }
   }
}

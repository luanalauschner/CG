/**
 * =====================================================================================
 *  T2 - INTERIOR DO CASTELO: PEDESTAIS, ESCOTILHA E PORTAL
 * =====================================================================================
 *    No pátio fica uma praça circular com uma escotilha no chão, cercada por quatro
 *  pedestais. Ao chegar perto de um pedestal carregando uma chave, a chave é
 *  colocada sobre ele e uma luz pontual acende.
 * 
 *    Com as quatro chaves posicionadas, as duas folhas da escotilha se abrem e o
 *  poço é revelado.
 *
 *    Todas as peças usam MeshLambertMaterial.
 *
 *  T3:
 *    - todas as peças agora têm TEXTURA (pedra, madeira, ferro);
 *    - cada pedestal tem uma COR (a mesma da chave que ele aceita) e uma textura
 *      própria nas faces FRONTAL e TRASEIRA da coluna (símbolo gravado na pedra);
 *    - o fundo do portal tem uma textura de redemoinho que gira;
 *    - com o portal totalmente aberto o jogador pode ENTRAR nele (fim do jogo);
 *    - reiniciar() volta tudo ao estado inicial (reinício do jogo).
 * =====================================================================================
 */

import * as THREE from 'three';
import { CSG } from '../libs/other/CSGMesh.js';
import { ESCALA, ESCOTILHA } from './environment.js';
import { materiais, materialTexturizado, carregarTextura, uvCaixa, TEX_LOCAL, TEX_REPO } from './textures.js';

/**
 * Cor de cada chave/pedestal (índice i = pedestal i = chave solta pelo inimigo i).
 * As texturas dos pedestais (assets/textures/pedestal_<nome>.png) têm estas cores.
 */
export const CORES_CHAVES = [
   { nome: 'vermelho', cor: "rgb(215,55,45)"  },
   { nome: 'azul',     cor: "rgb(55,105,230)" },
   { nome: 'verde',    cor: "rgb(55,175,75)"  },
   { nome: 'amarelo',  cor: "rgb(235,190,40)" }
];

// Criando os objetos do interior do castelo: praça, aro, escotilha, pedestais e portal.

const PRACA    = { raio: 8, altura: 0.12 };
const PEDESTAL = { distancia: 5.5, altura: 1.05 };   // distância até o centro da escotilha
const ARO      = { raioExt: 3.6, altura: 0.35 };     // aro de pedra em volta da escotilha
const RAIO_CHAVE = 0.28;                            // raio da chave (esfera) em unidades do castelo

/**
 * @param {THREE.Scene} scene
 * @param {CollisionSystem} collision
 */
export function createInterior(scene, collision) {
   const grupo = new THREE.Group();
   grupo.scale.setScalar(ESCALA);
   grupo.position.set(ESCOTILHA.x * ESCALA, 0, ESCOTILHA.z * ESCALA); // origem = centro da escotilha
   scene.add(grupo);
   grupo.updateMatrixWorld(true);

   // Materiais texturizados (ver textures.js)
   const M = materiais();
   const matPedra   = M.pedraEsc;                         // aro da escotilha e colunas
   const matPedraEs = materialTexturizado({               // lajes da praça e bases
      mapa: TEX_REPO + 'stone.jpg', normal: TEX_LOCAL + 'stone_normal.jpg',
      tamanho: 2.5, cor: "rgb(215,205,190)", forcaNormal: 1.0 });
   const matMadeira = M.madeira;                          // folhas da escotilha
   const matFerro   = M.ferro;                            // cintas, argolas e taças
   // Portal: a textura de redemoinho é usada como cor E como brilho próprio
   // (emissiveMap), então ela "acende" quando o portal abre (emissive aumenta).
   const texPortal  = carregarTextura(TEX_LOCAL + 'portal.png', 1, true);
   texPortal.center.set(0.5, 0.5);                        // gira em torno do centro
   const matPortal  = new THREE.MeshLambertMaterial({ color: "rgb(90,60,140)", map: texPortal,
                                                      emissive: "rgb(30,10,60)", emissiveMap: texPortal });
   const matAnel    = new THREE.MeshLambertMaterial({ color: "rgb(120,200,255)",
                                                      emissive: "rgb(20,40,70)" });

   /** Converte uma geometria posicionada em sólido CSG padrão de examples/geometryCSG.js. */
   function solido(geometria, x, y, z) {
      const m = new THREE.Mesh(geometria);
      m.position.set(x, y, z);
      m.updateMatrix();
      return CSG.fromMesh(m);
   }

   // ----------------------------------------------------------------------------
   // PRAÇA E ARO CSG: disco menos o furo da escotilha
   // ----------------------------------------------------------------------------
   const furo = solido(new THREE.CylinderGeometry(ESCOTILHA.raio, ESCOTILHA.raio, 2, 40), 0, 0, 0);

   // A praça tem um furo um pouco MENOR que o aro (que fica por cima dela): assim a
   // parede interna do poço é só a do aro. Com o mesmo furo nas duas peças, as
   // paredes internas ficavam coplanares e a textura piscava (z-fighting).
   const furoPraca = solido(new THREE.CylinderGeometry(ARO.raioExt - 0.1, ARO.raioExt - 0.1, 2, 48), 0, 0, 0);
   const praca = CSG.toMesh(
      solido(new THREE.CylinderGeometry(PRACA.raio, PRACA.raio, PRACA.altura, 48), 0, PRACA.altura / 2, 0)
         .subtract(furoPraca), new THREE.Matrix4(), matPedraEs);
   uvCaixa(praca.geometry); // UVs em unidades do castelo (ver textures.js)
   grupo.add(praca);

   const aro = CSG.toMesh(
      solido(new THREE.CylinderGeometry(ARO.raioExt, ARO.raioExt, ARO.altura, 48), 0, ARO.altura / 2, 0)
         .subtract(furo), new THREE.Matrix4(), matPedra);
   uvCaixa(aro.geometry);
   grupo.add(aro);

   // ----------------------------------------------------------------------------
   // PORTAL: fundo luminoso do poço + anéis girando + luz 
   // ----------------------------------------------------------------------------
   const yFundo = -ESCOTILHA.profundidade + 0.05;
   const fundo = new THREE.Mesh(new THREE.CircleGeometry(ESCOTILHA.raio, 40), matPortal);
   fundo.rotation.x = -Math.PI / 2;
   fundo.position.y = yFundo;
   grupo.add(fundo);

   // Revestimento de pedra da parede do poço (o recorte CSG da ilha é de grama):
   // cilindro aberto visto por dentro (BackSide)
   const geoRev = new THREE.CylinderGeometry(ESCOTILHA.raio - 0.01, ESCOTILHA.raio - 0.01,
                                             ESCOTILHA.profundidade, 40, 1, true);
   geoRev.translate(0, -ESCOTILHA.profundidade / 2, 0);
   const matRev = matPedraEs.clone();
   matRev.side = THREE.BackSide;
   grupo.add(new THREE.Mesh(uvCaixa(geoRev), matRev));

   const aneis = [];
   for (let i = 0; i < 3; i++) {
      const anel = new THREE.Mesh(new THREE.TorusGeometry(2.4 - i * 0.6, 0.06, 8, 48), matAnel);
      anel.rotation.x = Math.PI / 2;
      anel.position.y = yFundo + 0.3 + i * 0.45;
      grupo.add(anel);
      aneis.push(anel);
   }

   const luzPortal = new THREE.PointLight("rgb(150,110,255)", 0, 14 * ESCALA, 1.5);
   luzPortal.position.set(0, -0.6, 0);
   grupo.add(luzPortal);

   // ----------------------------------------------------------------------------
   // ESCOTILHA: duas folhas semicirculares com dobradiças nas bordas
   // Cada folha gira em torno da sua dobradiça (eixo Z) até ficar em pé.
   // ----------------------------------------------------------------------------
   const r = ESCOTILHA.raio - 0.02, espFolha = 0.2;
   const folhas = [];
   for (const lado of [-1, 1]) {
      const pivo = new THREE.Group();
      pivo.position.set(lado * r, 0, 0);
      grupo.add(pivo);

      // CylinderGeometry com thetaLength = PI gera meio disco. Em three.js o
      // ângulo é medido de +Z para +X, então [0,PI] é o lado +X e [PI,2PI] o -X.

      const meioDisco = uvCaixa(new THREE.CylinderGeometry(r, r, espFolha, 32, 1, false,
                                                   lado < 0 ? Math.PI : 0, Math.PI));
      const folha = new THREE.Mesh(meioDisco, matMadeira);
      folha.position.set(-lado * r, espFolha / 2 - 0.08, 0); // centro do disco no centro da escotilha
      pivo.add(folha);

      // Duas cintas de ferro sobre a folha 
      // Posições relativas ao centro do disco: a folha ocupa o lado 'lado' em X.

      for (const z of [-1.1, 1.1]) {
         const comp = Math.sqrt(r * r - z * z) - 0.15;
         const cinta = new THREE.Mesh(uvCaixa(new THREE.BoxGeometry(comp, 0.06, 0.3)), matFerro);
         cinta.position.set(lado * (comp / 2 + 0.05), espFolha / 2 + 0.01, z);
         folha.add(cinta);
      }

      // Argola perto do diâmetro (por onde a folha seria puxada)

      const argola = new THREE.Mesh(new THREE.TorusGeometry(0.22, 0.04, 6, 16), matFerro);
      argola.rotation.x = Math.PI / 2;
      argola.position.set(lado * 0.45, espFolha / 2 + 0.03, 0);
      folha.add(argola);

      folhas.push({ pivo, lado });
   }

   // Com o portal aberto, um cilindro invisível impede o jogador de andar sobre o poço

   const bloqueio = new THREE.Mesh(new THREE.CylinderGeometry(ARO.raioExt, ARO.raioExt, 3, 16));
   bloqueio.position.y = 1.5;
   bloqueio.visible = false;
   grupo.add(bloqueio);
   grupo.updateMatrixWorld(true);

   // ----------------------------------------------------------------------------
   // pedestais base, coluna octogonal e taça para a chave
   // ----------------------------------------------------------------------------

   // T3: a coluna virou um prisma de base quadrada para ter faces planas: as
   // faces FRONTAL e TRASEIRA (+Z e -Z locais) recebem a textura colorida do
   // pedestal; as laterais continuam de pedra. A frente de cada pedestal fica
   // virada para o centro da escotilha.
   const geoBase    = uvCaixa(new THREE.BoxGeometry(1.1, 0.2, 1.1));
   const geoColuna  = new THREE.BoxGeometry(0.62, 0.6, 0.62); // UVs originais: 0..1 por face
   const geoCapitel = uvCaixa(new THREE.BoxGeometry(0.8, 0.15, 0.8));
   const geoTaca    = uvCaixa(new THREE.CylinderGeometry(0.3, 0.18, 0.15, 16));

   const pedestais = [];
   for (let i = 0; i < 4; i++) {

      const ang = Math.PI / 4 + i * Math.PI / 2;
      const px = Math.cos(ang) * PEDESTAL.distancia, pz = Math.sin(ang) * PEDESTAL.distancia;

      const ped = new THREE.Group();
      ped.position.set(px, PRACA.altura, pz);
      ped.rotation.y = Math.atan2(-px, -pz); // +Z local aponta para o centro
      grupo.add(ped);

      // Textura própria do pedestal (cor da chave + símbolo)
      const texPed = carregarTextura(TEX_LOCAL + `pedestal_${CORES_CHAVES[i].nome}.png`, 1, true);
      const matFace = new THREE.MeshLambertMaterial({ map: texPed });
      // Ordem dos materiais da BoxGeometry: +X, -X, +Y, -Y, +Z (frente), -Z (trás)
      const matsColuna = [matPedra, matPedra, matPedra, matPedra, matFace, matFace];

      const base = new THREE.Mesh(geoBase, matPedraEs);
      base.position.y = 0.1;
      const coluna = new THREE.Mesh(geoColuna, matsColuna);
      coluna.position.y = 0.2 + 0.3;
      const capitel = new THREE.Mesh(geoCapitel, matPedraEs);
      capitel.position.y = 0.8 + 0.075;
      const taca = new THREE.Mesh(geoTaca, matFerro);
      taca.position.y = 0.95 + 0.075;
      ped.add(base, coluna, capitel, taca);

      // Colisor do pedestal  usando cilindro do tamanho da base

      const col = new THREE.Mesh(new THREE.CylinderGeometry(0.55, 0.55, PEDESTAL.altura, 8));
      col.position.y = PEDESTAL.altura / 2;
      col.visible = false;
      ped.add(col);
      grupo.updateMatrixWorld(true);
      collision.addCylinder(col, 0.55 * ESCALA);

      // Luz pontual da chave: criada desde o início com intensidade 0 para que não mude
      // a quantidade de luzes da cena. T3: tem a cor da chave do pedestal.

      const luz = new THREE.PointLight(CORES_CHAVES[i].cor, 0, 9 * ESCALA, 1.6);
      luz.position.y = PEDESTAL.altura + RAIO_CHAVE + 0.5;
      ped.add(luz);

      // Ponto (mundo) onde a chave fica apoiada
      const topo = new THREE.Vector3(0, PEDESTAL.altura + RAIO_CHAVE, 0);
      ped.localToWorld(topo);

      // Ponto (mundo) da TOCHA deste pedestal: atrás dele, do lado de fora da
      // praça (a tocha ilumina a face frontal sem atrapalhar a passagem)
      const dirFora = new THREE.Vector3(px, 0, pz).normalize();
      const tocha = new THREE.Vector3(px + dirFora.x * 1.6, PRACA.altura, pz + dirFora.z * 1.6);
      grupo.localToWorld(tocha);

      pedestais.push({ grupo: ped, luz, topo, tocha, cor: CORES_CHAVES[i].cor, chave: null, tempo: 0 });
   }

   // ----------------------------------------------------------------------------
   // ESTADO E ANIMAÇÃO
   // ----------------------------------------------------------------------------

   let aberto = false;   // o portal já foi liberado (4 chaves)?
   let t = 0;            // progresso da abertura [0,1]
   let tempo = 0;

   // O bloqueio só existe enquanto a escotilha está se abrindo: com ela totalmente
   // aberta o jogador pode entrar no portal (ver jogadorNoPortal)
   collision.addCylinder(bloqueio, ARO.raioExt * ESCALA, { isActive: () => aberto && t < 1 });

   const centroMundo = new THREE.Vector3(ESCOTILHA.x * ESCALA, 0, ESCOTILHA.z * ESCALA);

   return {
      pedestais,
      raioChave: RAIO_CHAVE * ESCALA,
      centro: centroMundo,
      get aberto() { return aberto; },
      /** Portal totalmente aberto (escotilha no fim do curso)? */
      get liberado() { return aberto && t >= 1; },
      aoAbrir: null,   // T3: callback chamado quando a 4ª chave abre o portal (som)

      /** True se o jogador (pés em 'pos') está dentro do portal já liberado. */
      jogadorNoPortal(pos) {
         if (!(aberto && t >= 1)) return false;
         const dx = pos.x - centroMundo.x, dz = pos.z - centroMundo.z;
         const r = ESCOTILHA.raio * ESCALA * 0.85;
         return dx * dx + dz * dz < r * r && pos.y < 2;
      },

      /** Volta pedestais, escotilha e portal ao estado inicial (reinício do jogo). */
      reiniciar() {
         for (const p of pedestais) {
            if (p.chave) scene.remove(p.chave);
            p.chave = null;
            p.tempo = 0;
            p.luz.intensity = 0;
         }
         aberto = false;
         t = 0;
      },
      get chavesPosicionadas() { return pedestais.filter(p => p.chave !== null).length; },

      /**
       * Coloca uma chave sobre o pedestal 'i'.
       * A chave sobe um pouco ao ser posicionada e a luz acende gradualmente.
       */

      colocarChave(i, malha) {
         const p = pedestais[i];
         p.chave = malha;
         p.tempo = 0;
         malha.position.copy(p.topo);
         scene.add(malha);
         if (pedestais.every(q => q.chave !== null)) {
            aberto = true;
            if (this.aoAbrir) this.aoAbrir();
         }
      },

      update(delta) {
         tempo += delta;

         // Chaves nos pedestais: animação de encaixe + luz acendendo

         for (const p of pedestais) {
            if (!p.chave) continue;
            p.tempo += delta;
            const s = Math.min(1, p.tempo / 0.8);
            p.luz.intensity = 6 * s;
            p.chave.position.y = p.topo.y + (1 - s) * 0.8 + Math.sin(tempo * 2 + p.topo.x) * 0.04;
            p.chave.rotation.y += delta * 1.5;
         }

         // Abertura da escotilha

         if (aberto && t < 1) t = Math.min(1, t + delta * 0.45);
         const s = t * t * (3 - 2 * t);
         for (const f of folhas) f.pivo.rotation.z = -f.lado * s * THREE.MathUtils.degToRad(105);

         // Portal

         const pulso = 0.75 + 0.25 * Math.sin(tempo * 3);
         matPortal.emissive.setRGB(0.12 + 0.55 * s * pulso, 0.04 + 0.25 * s * pulso, 0.24 + 0.75 * s * pulso);
         matAnel.emissive.setRGB(0.08 + 0.4 * s, 0.16 + 0.6 * s, 0.27 + 0.73 * s);
         luzPortal.intensity = 30 * s * pulso;
         texPortal.rotation -= delta * (0.4 + 1.6 * s);   // redemoinho girando
         for (let i = 0; i < aneis.length; i++) {
            aneis[i].rotation.z += delta * (0.6 + i * 0.5) * (i % 2 ? -1 : 1) * (0.3 + s);
            aneis[i].position.y = yFundo + 0.3 + i * 0.45 + s * Math.sin(tempo * 1.5 + i) * 0.15;
         }
      }
   };
}

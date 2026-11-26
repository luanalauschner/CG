/**
 * =====================================================================================
 *  T3 - ÁRVORES DO CAMINHO EXTERNO
 * =====================================================================================
 *  Assets importados (glTF, low poly, licença CC0):
 *    - 'tree-big.glb' e 'tree-small.glb' (Kenney): árvores altas e estreitas (ciprestes);
 *    - 'low-poly-tree.glb' (saravieira): árvore de copa arredondada.
 *  Os três arquivos vêm do repositório pmndrs/market-assets (CC0). Eles estavam com
 *  compressão Draco e foram convertidos para .glb simples (sem Draco), para o
 *  GLTFLoader do repositório carregar sem decodificador extra.
 *
 *  São CENTENAS de árvores. Para não pesar no desempenho, cada parte (malha) de cada
 *  modelo vira um THREE.InstancedMesh: a geometria é enviada uma vez à GPU e cada
 *  árvore é só uma matriz (posição, rotação e escala). Assim, ~500 árvores custam
 *  poucas chamadas de desenho.
 *
 *  As posições acompanham o caminho externo (ver CAMINHO_EXTERNO em environment.js):
 *  fileiras dos dois lados da trilha de saída e do anel em volta da água. Um gerador
 *  pseudoaleatório com semente fixa deixa o "bosque" sempre igual a cada execução.
 *  Cada árvore também ganha um colisor (cilindro no tronco).
 * =====================================================================================
 */

import * as THREE from 'three';
import { GLTFLoader } from '../build/jsm/loaders/GLTFLoader.js';
import { ESCALA, CELULA, MUNDO, CAMINHO_EXTERNO } from './environment.js';

const PASTA = './assets/objects/arvores/';

// Tipos de árvore: arquivo e altura (unidades de MUNDO) depois da normalização
const TIPOS = [
   { arquivo: 'tree-big.glb',      altura: 11.0 },
   { arquivo: 'low-poly-tree.glb', altura: 8.5  },
   { arquivo: 'tree-small.glb',    altura: 7.0  }
];

const Y_CHAO = -0.2;      // topo do gramado do plano base (unidades do castelo)
const ESPACO = 9;         // distância média entre árvores da mesma fileira (castelo)

/** Gerador pseudoaleatório com semente (mulberry32): mesmo resultado a cada execução. */
function aleatorio(semente) {
   let a = semente >>> 0;
   return function () {
      a = (a + 0x6D2B79F5) >>> 0;
      let t = a;
      t = Math.imul(t ^ (t >>> 15), t | 1);
      t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
      return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
   };
}

/**
 * Calcula a lista de árvores (posição em unidades do castelo, tipo, escala, rotação).
 * As fileiras correm paralelas aos trechos do caminho, afastadas da trilha.
 */
function planejarArvores() {
   const rnd = aleatorio(2026);
   const CE = CAMINHO_EXTERNO;
   const A = CE.anel, mL = CE.largura / 2;
   const lista = [];

   /** Fileira de árvores de (x0,z0) até (x1,z1), com 'pular' para evitar cruzamentos. */
   function fileira(x0, z0, x1, z1, pular = () => false) {
      const comp = Math.hypot(x1 - x0, z1 - z0);
      const n = Math.floor(comp / ESPACO);
      for (let i = 0; i <= n; i++) {
         const t = (i + 0.5 * rnd()) / (n + 0.5);
         const x = x0 + (x1 - x0) * t + (rnd() - 0.5) * 2.0;
         const z = z0 + (z1 - z0) * t + (rnd() - 0.5) * 2.0;
         if (pular(x, z)) continue;
         lista.push({
            x, z,
            tipo: Math.floor(rnd() * TIPOS.length),
            escala: 0.8 + rnd() * 0.45,
            rotacao: rnd() * Math.PI * 2
         });
      }
   }

   // Não plantar em cima de nenhuma trilha
   const naTrilha = (x, z) =>
      (Math.abs(z - CE.zSaida) < mL + 3 && x < -CELULA.meia) ||              // trilha de saída
      (Math.max(Math.abs(x), Math.abs(z)) > A - mL - 3 &&
       Math.max(Math.abs(x), Math.abs(z)) < A + mL + 3);                    // anel

   // --- Anel em volta da água: uma fileira por dentro e duas por fora ------------------
   for (const d of [-7.5, 8, 15]) {
      const r = A + d;
      fileira(-r,  -r,  r, -r, naTrilha); // norte
      fileira(-r,   r,  r,  r, naTrilha); // sul
      fileira(-r,  -r, -r,  r, naTrilha); // oeste
      fileira( r,  -r,  r,  r, naTrilha); // leste
   }
   // --- Trilha de saída (oeste): duas fileiras de cada lado ----------------------------
   for (const d of [-8, -15, 8, 15]) {
      fileira(-MUNDO.meia + 8, CE.zSaida + d, -A - 8, CE.zSaida + d, naTrilha);
   }
   return lista;
}

export class SistemaDeArvores {
   /**
    * @param {THREE.Scene} scene
    * @param {CollisionSystem} collision
    * @param {THREE.LoadingManager} gerenciador
    */
   constructor(scene, collision, gerenciador) {
      this.scene = scene;
      this.arvores = planejarArvores();

      // Colisores (cilindros nos troncos): podem ser criados antes dos modelos chegarem
      const geoColisor = new THREE.CylinderGeometry(1, 1, 4, 6);
      for (const a of this.arvores) {
         const col = new THREE.Mesh(geoColisor);
         col.position.set(a.x * ESCALA, Y_CHAO * ESCALA + 2, a.z * ESCALA);
         col.visible = false;
         col.updateMatrixWorld(true);
         scene.add(col);
         collision.addCylinder(col, 0.45 * a.escala);
      }

      const loader = new GLTFLoader(gerenciador);
      TIPOS.forEach((tipo, i) => {
         loader.load(PASTA + tipo.arquivo, (gltf) => this._instanciar(gltf.scene, i));
      });
   }

   /** Cria um InstancedMesh por malha do modelo, com uma instância por árvore do tipo. */
   _instanciar(modelo, indiceTipo) {
      const tipo = TIPOS[indiceTipo];
      const minhas = this.arvores.filter(a => a.tipo === indiceTipo);
      if (minhas.length === 0) return;

      // Normaliza: altura desejada, base em y = 0, centralizado em XZ
      const caixa = new THREE.Box3().setFromObject(modelo);
      const s = tipo.altura / (caixa.max.y - caixa.min.y);
      const centro = caixa.getCenter(new THREE.Vector3());
      const normalizacao = new THREE.Matrix4().makeScale(s, s, s)
         .multiply(new THREE.Matrix4().makeTranslation(-centro.x, -caixa.min.y, -centro.z));
      modelo.updateMatrixWorld(true);

      // Matrizes de cada árvore (posição + rotação + escala)
      const matrizes = minhas.map(a => new THREE.Matrix4().compose(
         new THREE.Vector3(a.x * ESCALA, Y_CHAO * ESCALA, a.z * ESCALA),
         new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), a.rotacao),
         new THREE.Vector3(a.escala, a.escala, a.escala)));

      modelo.traverse((malha) => {
         if (!malha.isMesh) return;
         // A transformação da malha dentro do modelo + a normalização são
         // "assadas" na geometria; o resto vem da matriz de cada instância.
         const geo = malha.geometry.clone().applyMatrix4(
            new THREE.Matrix4().multiplyMatrices(normalizacao, malha.matrixWorld));
         // Lambert (como o restante do cenário), mantendo a cor/textura do asset
         const orig = malha.material;
         const mat = new THREE.MeshLambertMaterial({ color: orig.color, map: orig.map || null });

         const inst = new THREE.InstancedMesh(geo, mat, matrizes.length);
         matrizes.forEach((m, k) => inst.setMatrixAt(k, m));
         inst.instanceMatrix.needsUpdate = true;
         inst.computeBoundingSphere();
         inst.castShadow = true;
         inst.receiveShadow = true;
         this.scene.add(inst);
      });
   }
}

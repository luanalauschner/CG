/**
 * =====================================================================================
 *  T2 - CHAVES
 * =====================================================================================
 *  - Ao ser eliminado, cada inimigo solta uma CHAVE: uma esfera com MeshPhongMaterial
 *    e atributo emissive;
 * 
 *  - A chave é adquirida quando o jogador chega suficientemente perto dela;
 * 
 *  - O HUD mostra quantas chaves o jogador carrega e
 *    quantas já estão nos pedestais;
 * 
 *  - Perto de um pedestal vazio, uma chave carregada é posicionada sobre ele
 * 
 *  - Tecla 'K': atribui todas as chaves ao jogador; pressionando de novo, ele volta
 *    a ter as chaves que possuía antes.
 *
 *  T3:
 *  - cada chave tem uma COR (a mesma do pedestal correspondente, ver interior.js) e
 *    só pode ser colocada no SEU pedestal: o inimigo i solta a chave i;
 *  - o jogador carrega um CONJUNTO de chaves (e não mais só uma contagem);
 *  - sons ao pegar uma chave e ao posicioná-la no pedestal;
 *  - reiniciar() remove as chaves do cenário (reinício do jogo).
 * =====================================================================================
 */

import * as THREE from 'three';
import { CORES_CHAVES } from './interior.js';

export const TOTAL_CHAVES = 4;

const DIST_COLETA   = 2.6;  // distância (mundo) para pegar uma chave do chão
const DIST_PEDESTAL = 3.2;  // distância (no plano XZ) para posicionar no pedestal

// Geometria/materiais compartilhados: um par de materiais por COR de chave
let geoChave = null, geoHalo = null;
const matsPorCor = [];

/**
 * Cria a malha de uma chave: esfera Phong emissiva + um aro fino (também Phong)
 * girando em volta, para a chave ser reconhecível de longe.
 * As chaves continuam sem textura (como permite o enunciado), só com cor.
 * @param {number} raio raio da esfera (unidades de mundo)
 * @param {number} indice índice da chave (define a cor, ver CORES_CHAVES)
 */
export function criarMalhaChave(raio, indice) {
   if (!geoChave) {
      geoChave = new THREE.SphereGeometry(1, 32, 24);
      geoHalo  = new THREE.TorusGeometry(1.45, 0.07, 8, 40);
   }
   if (!matsPorCor[indice]) {
      const cor = new THREE.Color(CORES_CHAVES[indice].cor);
      matsPorCor[indice] = {
         esfera: new THREE.MeshPhongMaterial({
            color: cor, emissive: cor.clone().multiplyScalar(0.7), emissiveIntensity: 0.9,
            specular: "rgb(255,255,230)", shininess: 90
         }),
         halo: new THREE.MeshPhongMaterial({
            color: cor.clone().lerp(new THREE.Color(1, 1, 1), 0.4),
            emissive: cor.clone().multiplyScalar(0.6), emissiveIntensity: 0.7, shininess: 60
         })
      };
   }
   const chave = new THREE.Group();
   const esfera = new THREE.Mesh(geoChave, matsPorCor[indice].esfera);
   const halo   = new THREE.Mesh(geoHalo, matsPorCor[indice].halo);
   halo.rotation.x = Math.PI / 2.6;
   esfera.castShadow = halo.castShadow = true;
   chave.add(esfera, halo);
   chave.scale.setScalar(raio);
   return chave;
}

export class SistemaDeChaves {
   /**
    * @param {THREE.Scene} scene
    * @param {Object} interior objeto retornado por createInterior()
    */
   constructor(scene, interior, sons = null) {
      this.scene    = scene;
      this.interior = interior;
      this.sons     = sons;
      this.raio     = interior.raioChave;

      this.noChao      = [];        // chaves soltas no cenário: { malha, indice, base, tempo }
      this.carregadas  = new Set(); // índices das chaves que o jogador carrega agora
      this.trapaca     = false;
      this.salvas      = new Set(); // chaves reais guardadas enquanto 'K' está ativo
      this.tempo       = 0;
      this.ativo       = true;      // false nas telas de fim de jogo

      // Uma luz por chave, criada AGORA e sempre na cena (apagada). Antes a luz era
      // criada quando o inimigo morria: o número de luzes da cena mudava e todos os
      // shaders eram recompilados, travando o jogo por um instante.
      this.luzes = CORES_CHAVES.map((c) => {
         const luz = new THREE.PointLight(c.cor, 0, 8.0, 2.0);
         scene.add(luz);
         return luz;
      });

      this._criarHUD();
      window.addEventListener('keydown', (e) => {
         if (e.code === 'KeyK' && !e.repeat && this.ativo) this.alternarTodas();
      });
   }

   /**
    * Chamado quando um inimigo morre: a chave aparece no lugar dele.
    * @param {THREE.Vector3} posicao ponto do chão onde a chave cai
    * @param {number} indice qual chave (cor/pedestal) o inimigo solta
    */
   soltarChave(posicao, indice) {
      const malha = criarMalhaChave(this.raio, indice);
      malha.position.copy(posicao);

      // Luz pontual emitida pela chave (na cor da chave): reaproveita a luz já
      // existente dessa chave, só acende e posiciona (ver construtor)
      const luz = this.luzes[indice];
      luz.intensity = 3.0;
      luz.position.set(posicao.x, posicao.y + 0.3, posicao.z);

      this.scene.add(malha);
      this.noChao.push({ malha, indice, luz, base: posicao.clone(), tempo: 0 });
   }

   /** Índices das chaves que ainda não estão em pedestais. */
   _livres() {
      const livres = new Set();
      this.interior.pedestais.forEach((p, i) => { if (!p.chave) livres.add(i); });
      return livres;
   }

   /** Remove todas as chaves do cenário e zera o inventário (reinício do jogo). */
   reiniciar() {
      for (const c of this.noChao) this.scene.remove(c.malha);
      for (const luz of this.luzes) luz.intensity = 0;
      this.noChao = [];
      this.carregadas = new Set();
      this.salvas = new Set();
      this.trapaca = false;
      this.ativo = true;
      this._atualizarHUD();
   }

   /**
    * Tecla 'K'. Liga: guarda as chaves reais e passa a carregar todas as que ainda
    * não estão nos pedestais. Desliga: volta às chaves que possuía antes (sem
    * contar as que já foram colocadas nos pedestais).
    */
   alternarTodas() {
      const livres = this._livres();
      if (!this.trapaca) {
         this.salvas     = new Set(this.carregadas);
         this.carregadas = livres;
         this.trapaca    = true;
      } else {
         // volta às chaves reais, sem as que já foram colocadas nos pedestais
         this.carregadas = new Set([...this.salvas].filter(i => livres.has(i)));
         this.trapaca    = false;
      }
      this._atualizarHUD();
   }

   /**
    * @param {number} delta
    * @param {THREE.Vector3} posJogador posição dos PÉS do jogador
    * @param {number} alturaJogador altura do personagem (para medir até o peito)
    */
   update(delta, posJogador, alturaJogador) {
      this.tempo += delta;
      const peito = posJogador.clone();
      peito.y += alturaJogador * 0.5;

      // --- Chaves no chão: flutuam, giram e são coletadas por proximidade -------
      for (let i = this.noChao.length - 1; i >= 0; i--) {
         const c = this.noChao[i];
         c.tempo += delta;
         // Ao cair, sobe um pouco e "assenta" flutuando
         const subida = Math.min(1, c.tempo / 0.6);
         c.malha.position.set(c.base.x,
                              c.base.y + 0.9 * subida + Math.sin(this.tempo * 2.5 + i) * 0.15,
                              c.base.z);
         c.malha.rotation.y += delta * 2;
         c.luz.position.set(c.malha.position.x, c.malha.position.y + 0.3, c.malha.position.z);

            if (c.tempo > 0.4 && c.malha.position.distanceTo(peito) < DIST_COLETA) {
                   this.scene.remove(c.malha);
                   c.luz.intensity = 0;

               this.noChao.splice(i, 1);

               // Com 'K' ativo a chave real vai para as "salvas" (e continua
               // disponível, já que o jogador carrega todas as livres)
               if (this.trapaca) this.salvas.add(c.indice);
               else this.carregadas.add(c.indice);

               if (this.sons) this.sons.tocar('chavePegar');
               this._atualizarHUD(true);
         }
      }

      // --- Pedestais: cada chave só entra no SEU pedestal (mesma cor) ----------
      if (this.carregadas.size > 0) {
         const ped = this.interior.pedestais;
         for (let i = 0; i < ped.length; i++) {
            if (ped[i].chave || !this.carregadas.has(i)) continue;
            const dx = ped[i].topo.x - posJogador.x, dz = ped[i].topo.z - posJogador.z;
            if (dx * dx + dz * dz > DIST_PEDESTAL * DIST_PEDESTAL) continue;
            if (Math.abs(ped[i].topo.y - posJogador.y) > 4) continue;

            this.carregadas.delete(i);
            this.interior.colocarChave(i, criarMalhaChave(this.raio, i));
            if (this.sons) this.sons.tocar('chavePedestal');
            this._atualizarHUD(true);
         }
      }
   }

   // ---------------------------------------------------------------------------
   // HUD
   // ---------------------------------------------------------------------------
   _criarHUD() {
      this.hud = document.getElementById('hud-chaves');
      this.slots = [];
      const linha = this.hud.querySelector('.slots');
      for (let i = 0; i < TOTAL_CHAVES; i++) {
         const s = document.createElement('span');
         s.className = 'slot';
         s.style.setProperty('--cor', CORES_CHAVES[i].cor); // cor da chave (CSS)
         linha.appendChild(s);
         this.slots.push(s);
      }
      this.texto = this.hud.querySelector('.texto');
      this._atualizarHUD();
   }

   _atualizarHUD(destaque = false) {
      const colocadas = this.interior.chavesPosicionadas;
      for (let i = 0; i < TOTAL_CHAVES; i++) {
         // Um slot por chave, na cor dela: vazio, carregada ou já no pedestal
         const noPedestal = this.interior.pedestais[i].chave !== null;
         this.slots[i].className = 'slot' +
            (noPedestal ? ' colocada' : (this.carregadas.has(i) ? ' cheia' : ''));
      }
      this.texto.textContent =
         `Chaves: ${this.carregadas.size}  |  Pedestais: ${colocadas}/${TOTAL_CHAVES}` +
         (this.trapaca ? '  (K)' : '') +
         (this.interior.aberto ? '  -  PORTAL ABERTO!' : '');
      if (destaque) {
         this.hud.classList.remove('pulso');
         void this.hud.offsetWidth; // reinicia a animação CSS
         this.hud.classList.add('pulso');
      }
   }
}

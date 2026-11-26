/**
 * =====================================================================================
 *  T3 - SONS
 * =====================================================================================
 *  Mesmo padrão do exemplo examples/exampleAudio.js:
 *    - um THREE.AudioListener preso à câmera em primeira pessoa (o "ouvido" do jogador);
 *    - os arquivos são carregados uma vez (THREE.AudioLoader, passando pelo
 *      LoadingManager -> aparecem na tela de carregamento) e guardados como buffers;
 *    - sons do jogador e do sistema usam THREE.Audio (som "na cabeça");
 *    - sons dos inimigos usam THREE.PositionalAudio: saem do ponto onde o inimigo
 *      está (volume e lado dependem da posição em relação à câmera).
 *
 *  Mapeamento pedido no enunciado:
 *    Jogador : atingido / dispara um dardo / pega uma chave   (+ troca de arma, escudo)
 *    Inimigos: atingidos / disparam / morrem
 *    Sistema : música de fundo (tecla Q liga/desliga) / porta abrindo /
 *              portal (abrir e fechar) / chave posicionada no pedestal
 *
 *  Os navegadores só liberam o áudio depois de uma interação do usuário: por isso a
 *  música começa ao clicar no botão START da tela de carregamento (iniciar()).
 * =====================================================================================
 */

import * as THREE from 'three';

const PASTA = './assets/sounds/';

// nome lógico -> arquivo e volume
const SONS = {
   musica:          { arquivo: 'musica_fundo.mp3',     volume: 0.35 },
   besta:           { arquivo: 'besta_disparo.mp3',    volume: 0.6 },
   jogadorAtingido: { arquivo: 'jogador_atingido.mp3', volume: 0.9 },
   escudoBloqueio:  { arquivo: 'escudo_bloqueio.mp3',  volume: 0.8 },
   chavePegar:      { arquivo: 'chave_pegar.mp3',      volume: 0.8 },
   trocaArma:       { arquivo: 'troca_arma.mp3',       volume: 0.35 },
   inimigoAtingido: { arquivo: 'inimigo_atingido.mp3', volume: 0.9 },
   inimigoDisparo:  { arquivo: 'inimigo_disparo.mp3',  volume: 0.8 },
   inimigoMorte:    { arquivo: 'inimigo_morte.mp3',    volume: 1.0 },
   porta:           { arquivo: 'porta_abrir.mp3',      volume: 0.7 },
   portalAbrir:     { arquivo: 'portal_abrir.mp3',     volume: 0.9 },
   portalFechar:    { arquivo: 'portal_fechar.mp3',    volume: 0.9 },
   chavePedestal:   { arquivo: 'chave_pedestal.mp3',   volume: 0.9 }
};

export class SistemaDeSons {
   /**
    * @param {THREE.Camera} camera câmera em primeira pessoa (recebe o AudioListener)
    * @param {THREE.Scene} scene cena (os sons posicionais são colocados nela)
    * @param {THREE.LoadingManager} gerenciador para a tela de carregamento
    */
   constructor(camera, scene, gerenciador) {
      this.scene    = scene;
      this.listener = new THREE.AudioListener();
      camera.add(this.listener);

      this.buffers = {};
      const loader = new THREE.AudioLoader(gerenciador);
      for (const [nome, def] of Object.entries(SONS)) {
         loader.load(PASTA + def.arquivo, (buffer) => { this.buffers[nome] = buffer; });
      }

      // Música de fundo (loop). Começa ligada, ao apertar START.
      this.musica = new THREE.Audio(this.listener);
      this.musicaLigada = true;

      // Pool de fontes posicionais reaproveitadas (evita criar um objeto por disparo)
      this.posicionais = [];
      for (let i = 0; i < 8; i++) {
         const holder = new THREE.Object3D();
         const audio = new THREE.PositionalAudio(this.listener);
         audio.setRefDistance(8);       // até 8 unidades o volume é "cheio"
         audio.setRolloffFactor(1.4);   // depois disso cai com a distância
         holder.add(audio);
         scene.add(holder);
         this.posicionais.push({ holder, audio });
      }
      this.proxPosicional = 0;

      // Tecla Q: liga/desliga a música de fundo
      window.addEventListener('keydown', (e) => {
         if (e.code === 'KeyQ' && !e.repeat) this.alternarMusica();
      });
   }

   /** Chamado pelo botão START (interação do usuário: o áudio pode começar). */
   iniciar() {
      if (this.listener.context.state === 'suspended') this.listener.context.resume();
      if (this.buffers.musica && !this.musica.buffer) {
         this.musica.setBuffer(this.buffers.musica);
         this.musica.setLoop(true);
         this.musica.setVolume(SONS.musica.volume);
      }
      if (this.musicaLigada && this.musica.buffer && !this.musica.isPlaying) this.musica.play();
   }

   alternarMusica() {
      this.musicaLigada = !this.musicaLigada;
      if (!this.musica.buffer) return;
      if (this.musicaLigada) this.musica.play();
      else                   this.musica.pause();
   }

   /** Toca um som "na cabeça" do jogador (jogador e sistema). */
   tocar(nome) {
      const buffer = this.buffers[nome];
      if (!buffer || this.listener.context.state !== 'running') return;
      const som = new THREE.Audio(this.listener);
      som.setBuffer(buffer);
      som.setVolume(SONS[nome].volume);
      som.play();
   }

   /** Toca um som que sai de um ponto do mundo (inimigos). */
   tocarEm(nome, posicao) {
      const buffer = this.buffers[nome];
      if (!buffer || this.listener.context.state !== 'running') return;
      const fonte = this.posicionais[this.proxPosicional];
      this.proxPosicional = (this.proxPosicional + 1) % this.posicionais.length;
      if (fonte.audio.isPlaying) fonte.audio.stop();
      fonte.holder.position.copy(posicao);
      fonte.holder.updateMatrixWorld(true);
      fonte.audio.setBuffer(buffer);
      fonte.audio.setVolume(SONS[nome].volume);
      fonte.audio.play();
   }
}

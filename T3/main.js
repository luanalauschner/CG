/**
 *  ARQUIVO PRINCIPAL - T3
 *
 *  Conecta os módulos do trabalho:
 *
 *    textures.js       -> TEXTURAS/MATERIAIS + LoadingManager (tela de carregamento)
 *    environment.js    -> AMBIENTE: castelo, ilha, acesso, ÁGUA (shader), plano base
 *                         e caminho externo
 *    arvores.js        -> ÁRVORES do caminho externo (assets glTF instanciados)
 *    interior.js       -> INTERIOR DO CASTELO: pedestais coloridos, escotilha e portal
 *    lighting.js       -> ILUMINAÇÃO: dia (10h) / noite (18h), sombras
 *    ceu.js            -> SKYSPHERES animadas (shader) de dia e de noite
 *    tochas.js         -> TOCHAS com SHADER DE FOGO e luz pontual
 *    enemies.js        -> INIMIGOS (agora atiram projéteis)
 *    keys.js           -> CHAVES coloridas (cada uma no seu pedestal)
 *    cameraShooting.js -> CÂMERA + BESTA + ESCUDO
 *    jogo.js           -> HP do jogador, invencibilidade (G), telas de morte/vitória
 *    sons.js           -> SONS e música de fundo (Q)
 *    collision.js      -> SISTEMA DE COLISÃO
 *
 * =====================================================================================
 */

import * as THREE from 'three';
import { initRenderer,
         onWindowResize,
         InfoBox,
         SecondaryBox } from "../libs/util/util.js";

import { CollisionSystem } from './collision.js';
import { gerenciadorDeCarga } from './textures.js';
import { createCastle, ESCALA, NIVEL_AGUA } from './environment.js';
import { createInterior } from './interior.js';
import { SistemaDeIluminacao } from './lighting.js';
import { SistemaDeInimigos } from './enemies.js';
import { SistemaDeChaves } from './keys.js';
import { CameraController, ShootingSystem, ALTURA_JOGADOR, RAIO_JOGADOR } from './cameraShooting.js';
import { SistemaDeTochas } from './tochas.js';
import { SistemaDeArvores } from './arvores.js';
import { SistemaDeSons } from './sons.js';
import { EstadoDoJogo } from './jogo.js';

// -------------------------------------------------------------------------------------
// 1) CENA, RENDERIZADOR E ILUMINAÇÃO (dia/noite + céus animados)
// -------------------------------------------------------------------------------------
const scene    = new THREE.Scene();
const renderer = initRenderer("rgb(132,178,226)", THREE.PCFShadowMap);
renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.5));
const luzes    = new SistemaDeIluminacao(scene, renderer);

// -------------------------------------------------------------------------------------
// 2) SISTEMA DE COLISÃO, AMBIENTE, INTERIOR, ÁRVORES E TOCHAS
//    O "chão infinito" do sistema de colisão é o nível da água (plano base);
//    a ilha do castelo, o acesso e o plano base têm colisores próprios, mais altos.
// -------------------------------------------------------------------------------------
const collision = new CollisionSystem(NIVEL_AGUA * ESCALA);
const castelo   = createCastle(scene, collision);
const interior  = createInterior(scene, collision);
const arvores   = new SistemaDeArvores(scene, collision, gerenciadorDeCarga);
const tochas    = new SistemaDeTochas(scene, interior);
luzes.setAgua(castelo.agua);   // brilho do Sol/Lua na água

// -------------------------------------------------------------------------------------
// 3) JOGADOR: CÂMERA EM PRIMEIRA PESSOA
//    O jogador nasce na ilha octogonal do acesso, olhando para o castelo.
// -------------------------------------------------------------------------------------
const spawn      = new THREE.Vector3(0, 0, -100 * ESCALA); // centro da ilha octogonal
const cameraCtrl = new CameraController(scene, renderer, collision, spawn);
const olharInicial = new THREE.Vector3(0, 8 * ESCALA, -49 * ESCALA);
cameraCtrl.fpCamera.lookAt(olharInicial);
cameraCtrl.setPausado(true);   // só começa ao apertar START na tela de carregamento

// -------------------------------------------------------------------------------------
// 4) SONS, CHAVES, ESTADO DO JOGO, INIMIGOS E ARMAS
// -------------------------------------------------------------------------------------
const sons   = new SistemaDeSons(cameraCtrl.fpCamera, scene, gerenciadorDeCarga);
const chaves = new SistemaDeChaves(scene, interior, sons);

let besta = null;      // criada logo abaixo (o callback de dano consulta o escudo)
let iniciado = false;  // true depois do botão START
const jogo = new EstadoDoJogo({
   sons,
   aoTerminar: () => {
      cameraCtrl.setPausado(true);  // libera o mouse para clicar em "Reiniciar"
      chaves.ativo = false;
   },
   aoReiniciar: reiniciarJogo
});

const inimigos = new SistemaDeInimigos(scene, (posicao, indice) => chaves.soltarChave(posicao, indice), {
   collision,
   sons,
   gerenciador: gerenciadorDeCarga,
   // 10% de dano, ou 1% com o escudo erguido (ver jogo.js)
   aoAtingirJogador: () => jogo.receberDano(besta.escudoAtivo)
});
besta = new ShootingSystem(scene, cameraCtrl, collision, inimigos, sons);

// Sons do sistema: portas abrindo e portal abrindo (a 4ª chave)
for (const porta of castelo.doors) porta.aoAbrir = () => sons.tocar('porta');
interior.aoAbrir = () => sons.tocar('portalAbrir');

// Inimigos só aparecem à noite; as tochas iluminam mais à noite
luzes.aoMudar((noite) => {
   inimigos.setNoite(noite);
   tochas.setNoite(noite);
});

// Tecla 'H': alterna entre dia (10h) e noite (18h)
window.addEventListener('keydown', (e) => {
   if (e.code === 'KeyH' && !e.repeat && jogo.jogando && iniciado) luzes.alternar();
});

/** Volta todos os módulos ao estado inicial (botão "Reiniciar" das telas de fim). */
function reiniciarJogo() {
   inimigos.reiniciar();
   interior.reiniciar();
   chaves.reiniciar();                     // depois do interior (o HUD lê os pedestais)
   besta.reiniciar();
   if (luzes.noite) luzes.alternar();      // recomeça de dia
   cameraCtrl.renascer();
   cameraCtrl.fpCamera.position.set(spawn.x, spawn.y + 1.95, spawn.z);
   cameraCtrl.fpCamera.lookAt(olharInicial);
   cameraCtrl.setPausado(false);
   cameraCtrl.controls.lock();             // o clique no botão permite capturar o mouse
}

// -------------------------------------------------------------------------------------
// 5) SOMBRAS EM TODOS OS ELEMENTOS
//    Todos os objetos projetam e recebem sombra, exceto o que está marcado como
//    'semSombra' (armas presas à câmera, caixas do fogo, céus) e a água (só recebe).
// -------------------------------------------------------------------------------------
function configurarSombras(raiz) {
   raiz.traverse((o) => {
      if (!o.isMesh) return;
      o.receiveShadow = !o.userData.semReceber;
      o.castShadow = !o.userData.semSombra;
   });
}
configurarSombras(scene);
castelo.agua.castShadow = false;

// -------------------------------------------------------------------------------------
// 6) INTERFACE
// -------------------------------------------------------------------------------------
const info = new InfoBox();
   info.add("T3 - Castelo de Bodiam (FPAA)");
   info.addParagraph();
   info.add("Movimentação: W A S D ou setas");
   info.add("Correr: SHIFT   |   Pular: ESPAÇO");
   info.add("Olhar: mouse");
   info.add("Besta: botão esquerdo  |  Escudo: segurar o direito");
   info.add("H: dia / noite (inimigos só à noite)");
   info.add("K: pegar todas as chaves / voltar");
   info.add("G: invencibilidade  |  Q: música");
   info.add("C: câmera orbital");
   info.show();

const status = new SecondaryBox("");
status.changeStyle("rgba(0,0,0,0.35)", "white", "18px");

// -------------------------------------------------------------------------------------
// 7) TELA DE CARREGAMENTO (mesmo padrão de examples/exampleLoadingScreenWithButton.js)
//    TODOS os assets passam pelo gerenciadorDeCarga (texturas, modelos e sons): a
//    barra mostra quantos já chegaram e o botão START só é liberado no final.
// -------------------------------------------------------------------------------------
const telaCarga  = document.getElementById('loading-screen');
const botaoStart = document.getElementById('botao-start');
const barraCarga = document.querySelector('#carga .preenchimento');
const textoCarga = document.getElementById('texto-carga');

gerenciadorDeCarga.onProgress = (url, carregados, total) => {
   barraCarga.style.width = (100 * carregados / total).toFixed(0) + '%';
   textoCarga.textContent = `Carregando ${carregados} / ${total}: ${url.split('/').pop()}`;
};
gerenciadorDeCarga.onError = (url) => console.error('Falha ao carregar ' + url);
gerenciadorDeCarga.onLoad = () => {
   barraCarga.style.width = '100%';
   textoCarga.textContent = 'Tudo pronto!';
   botaoStart.disabled = false;
   botaoStart.textContent = 'START';
   botaoStart.classList.add('pronto');
   document.getElementById('loader').style.visibility = 'hidden';
};

/**
 * Compila agora os shaders de tudo o que existe na cena, inclusive dos inimigos,
 * que de dia estão invisíveis. Sem isso, a 1ª vez que se aperta H (noite) os
 * materiais dos inimigos eram compilados na hora e o jogo dava uma travada.
 */
function preaquecerShaders() {
   const visiveis = inimigos.inimigos.map(ini => ini.raiz.visible);
   for (const ini of inimigos.inimigos) if (!ini.removido) ini.raiz.visible = true;
   renderer.compile(scene, cameraCtrl.camera);
   inimigos.inimigos.forEach((ini, i) => { ini.raiz.visible = visiveis[i]; });
}

botaoStart.addEventListener('click', () => {
   preaquecerShaders();
   iniciado = true;
   sons.iniciar();                        // áudio liberado pela interação do usuário
   cameraCtrl.setPausado(false);
   cameraCtrl.controls.lock();
   telaCarga.classList.add('fade-out');
   telaCarga.addEventListener('transitionend', () => telaCarga.remove());
});

// -------------------------------------------------------------------------------------
// 8) REDIMENSIONAMENTO DA JANELA (as duas câmeras precisam ser corrigidas)
// -------------------------------------------------------------------------------------
window.addEventListener('resize', function () {
   onWindowResize(cameraCtrl.camera, renderer);
   cameraCtrl.onResize();
}, false);

// -------------------------------------------------------------------------------------
// 9) LAÇO PRINCIPAL
// -------------------------------------------------------------------------------------
const relogio = new THREE.Timer();
let sombrasInimigosOk = false;
const jogador = { pos: cameraCtrl.actor.position, altura: ALTURA_JOGADOR, raio: RAIO_JOGADOR };

render();
function render() {
   relogio.update();
   // Limita o delta para que uma pausa longa (troca de aba) não teleporte o jogador
   const delta = Math.min(relogio.getDelta(), 0.05);

   // Os modelos dos inimigos chegam de forma assíncrona: configura as sombras
   // deles assim que terminarem de carregar
   if (!sombrasInimigosOk && inimigos.carregado) {
      for (const ini of inimigos.inimigos) configurarSombras(ini.raiz);
      // as barras de energia não projetam sombra
      for (const ini of inimigos.inimigos) ini.barra.traverse(o => { o.castShadow = false; });
      sombrasInimigosOk = true;
   }

   // Elementos sempre animados (também atrás da tela de carregamento e das telas de fim)
   luzes.update(delta, cameraCtrl.camera);                 // céu animado
   tochas.update(delta);                                   // fogo e luz das tochas
   interior.update(delta);                                 // pedestais e portal
   collision.refreshDynamic();                             // caixas das portas em movimento
   castelo.update(delta, cameraCtrl.actor.position);       // portas e água

   // Lógica do jogo: só depois do START e enquanto não morreu/venceu
   const ativo = iniciado && jogo.jogando;
   cameraCtrl.update(delta);                               // câmera + movimentação
   inimigos.update(ativo ? delta : 0, cameraCtrl.camera, ativo ? jogador : null);
   besta.update(delta);                                    // recarga, dardos e escudo
   if (ativo) {
      chaves.update(delta, cameraCtrl.actor.position, ALTURA_JOGADOR);
      // Entrou no portal aberto: fim do jogo
      if (interior.jogadorNoPortal(cameraCtrl.actor.position)) jogo.vencer();
   }

   // As armas só aparecem na visão em primeira pessoa
   besta.setVisivel(!cameraCtrl.modoOrbital);

   status.changeMessage(
      luzes.nomeHorario +
      (luzes.noite ? `  |  inimigos: ${inimigos.vivos}` : "  |  aperte H para a noite") +
      (cameraCtrl.modoOrbital ? "  |  câmera orbital (C volta)" : "") +
      (cameraCtrl.correndo ? "  |  correndo" : "") +
      (sons.musicaLigada ? "" : "  |  música desligada (Q)")
   );

   renderer.render(scene, cameraCtrl.camera);
   requestAnimationFrame(render);
}

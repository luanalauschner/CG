/**
 * =====================================================================================
 *  T3 - ESTADO DO JOGO: HP DO JOGADOR, INVENCIBILIDADE E TELAS DE FIM
 * =====================================================================================
 *  - BARRA DE HP (canto inferior esquerdo, elemento #hp em index.html). É uma barra
 *    (e não um número): a largura do preenchimento é a fração de HP restante, e a cor
 *    passa de verde para vermelho conforme ela cai.
 *  - DANO: um projétil inimigo tira 10% do HP; com o ESCUDO erguido, só 1%.
 *  - Tecla 'G': modo de INVENCIBILIDADE (depuração). Ao ligar, o HP atual é guardado
 *    e a barra fica cheia (dourada); ao desligar, a barra volta ao estado anterior.
 *  - MORTE (HP = 0): tela "Você morreu" com o botão de reiniciar.
 *  - VITÓRIA (entrar no portal aberto): tela de fim de jogo com o botão de reiniciar.
 *  - REINICIAR: chama a função de reinício de cada módulo (sem recarregar a página).
 * =====================================================================================
 */

export const DANO = { normal: 10, comEscudo: 1 }; // em % do HP máximo
const HP_MAX = 100;

export class EstadoDoJogo {
   /**
    * @param {Object} opcoes
    *   opcoes.aoReiniciar  função que reinicia os módulos do jogo
    *   opcoes.aoTerminar   função chamada ao morrer/vencer (pausa o jogador)
    *   opcoes.sons         sistema de sons
    */
   constructor({ aoReiniciar, aoTerminar, sons }) {
      this.aoReiniciar = aoReiniciar;
      this.aoTerminar  = aoTerminar;
      this.sons        = sons;

      this.hp = HP_MAX;
      this.invencivel = false;
      this.hpGuardado = HP_MAX;     // HP antes de ligar a invencibilidade
      this.estado = 'jogando';      // 'jogando' | 'morto' | 'vitoria'

      this.barra   = document.querySelector('#hp .preenchimento');
      this.rotulo  = document.querySelector('#hp .rotulo');
      this.caixaHp = document.getElementById('hp');
      this.flash   = document.getElementById('flash-dano');
      this.telaMorte   = document.getElementById('tela-morte');
      this.telaVitoria = document.getElementById('tela-vitoria');

      for (const botao of document.querySelectorAll('.botao-reiniciar')) {
         botao.addEventListener('click', (e) => { e.stopPropagation(); this.reiniciar(); });
      }

      window.addEventListener('keydown', (e) => {
         if (e.code === 'KeyG' && !e.repeat && this.estado === 'jogando') this.alternarInvencibilidade();
      });

      this._atualizarBarra();
   }

   get jogando() { return this.estado === 'jogando'; }

   /**
    * Projétil inimigo acertou o jogador.
    * @param {boolean} comEscudo escudo erguido no momento do impacto?
    */
   receberDano(comEscudo) {
      if (!this.jogando) return;
      if (this.sons) this.sons.tocar(comEscudo ? 'escudoBloqueio' : 'jogadorAtingido');
      this._piscar(comEscudo);
      if (this.invencivel) return;

      this.hp = Math.max(0, this.hp - (comEscudo ? DANO.comEscudo : DANO.normal));
      this._atualizarBarra();
      if (this.hp <= 0) this._terminar('morto');
   }

   /** Tecla G: liga/desliga a invencibilidade, preservando o HP anterior. */
   alternarInvencibilidade() {
      this.invencivel = !this.invencivel;
      if (this.invencivel) {
         this.hpGuardado = this.hp;     // guarda o estado da barra
      } else {
         this.hp = this.hpGuardado;     // a barra volta ao estado anterior
      }
      this._atualizarBarra();
   }

   /** Jogador entrou no portal aberto. */
   vencer() {
      if (!this.jogando) return;
      if (this.sons) this.sons.tocar('portalFechar');
      this._terminar('vitoria');
   }

   _terminar(estado) {
      this.estado = estado;
      (estado === 'morto' ? this.telaMorte : this.telaVitoria).classList.add('visivel');
      this.aoTerminar(estado);
   }

   reiniciar() {
      this.hp = HP_MAX;
      this.hpGuardado = HP_MAX;
      this.invencivel = false;
      this.estado = 'jogando';
      this.telaMorte.classList.remove('visivel');
      this.telaVitoria.classList.remove('visivel');
      this._atualizarBarra();
      this.aoReiniciar();
   }

   /** Desenha a barra: largura = fração de HP; cor de verde (cheia) a vermelho (vazia). */
   _atualizarBarra() {
      const frac = this.invencivel ? 1 : this.hp / HP_MAX;
      this.barra.style.width = (frac * 100).toFixed(1) + '%';
      const matiz = Math.round(120 * frac);   // 120 = verde, 0 = vermelho (HSL)
      this.barra.style.background = this.invencivel
         ? 'linear-gradient(90deg, #f7d25b, #fff3b0)'
         : `linear-gradient(90deg, hsl(${matiz},75%,38%), hsl(${matiz},80%,55%))`;
      this.caixaHp.classList.toggle('invencivel', this.invencivel);
      this.rotulo.textContent = this.invencivel ? 'HP  (invencível - G)' : 'HP';
   }

   /** Tela pisca em vermelho (ou azulada, se o escudo bloqueou). */
   _piscar(comEscudo) {
      this.flash.classList.remove('ativo', 'escudo');
      void this.flash.offsetWidth;   // reinicia a animação CSS
      this.flash.classList.add('ativo');
      if (comEscudo) this.flash.classList.add('escudo');
   }
}

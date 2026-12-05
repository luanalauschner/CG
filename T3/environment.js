
import * as THREE from 'three';
import { CSG } from '../libs/other/CSGMesh.js';
import { Water } from '../build/jsm/objects/Water.js';   // shader de água (mesmo do exemplo exampleShaderWater)
import { mergeGeometries } from '../build/jsm/utils/BufferGeometryUtils.js';
import { STEP_HEIGHT } from './collision.js';
import { materiais, uvCaixa, uvCilindro, uvCilindricoCSG, carregarTextura, TEX_REPO } from './textures.js';

// =====================================================================================
// DIMENSÕES GERAIS DO CASTELO
// =====================================================================================
const MURALHA = {
   meio:      40,   // distância do centro até a linha média de cada muralha
   espessura:  4,   // espessura da muralha (também é a largura do caminho de ronda)
   altura:    25    // altura do topo da muralha (piso do caminho de ronda)
};
const FACE_INT = MURALHA.meio - MURALHA.espessura / 2; // 38 - face interna
const FACE_EXT = MURALHA.meio + MURALHA.espessura / 2; // 42 - face externa

// Fator de escala geral do castelo
// O jogador não é afetado - por isso o castelo fica maior/menor EM RELAÇÃO a ele.
export const ESCALA = 1.6;

// Ameias: o vão entre merlões, já multiplicado por ESCALA, precisa ser menor que
// o diâmetro do jogador (1.0 unidade de mundo) para que ele não consiga passar
// por entre as ameias e cair fora do previsto (0.55 * 1.6 = 0.88 < 1.0).
const MERLAO = { largura: 1.8, vaoMax: 0.55, altura: 1.4, espessura: 0.8 };

const PORTAO = { meiaLargura: 4, altura: 10 };  // vão da entrada principal
const TORRE_CANTO = { raio: 8.5, altura: 30 }; // torres cilíndricas

// Torres cilíndricas ACESSÍVEIS (T2). Medidas em unidades do castelo:
//   piso da câmara = altura do caminho de ronda (entra-se pela muralha);
//   laje (fechada) entre yTeto e yTerraco, separando a câmara do terraço;
//   terraço no topo, cercado por um parapeito de (raio - rTerraco) de espessura.
const TORRE_ACESSO = {
   rCamara:  6.5,  // raio interno da câmara (paredes de 2 unidades)
   yTeto:    28,   // face inferior da laje
   yTerraco: 29.4, // piso do terraço (face superior da laje): parapeito na altura da cintura
   rTerraco: 7.5,  // raio interno do parapeito do terraço
   porta: { largura: 2.0, alturaReta: 1.9 } // porta em arco (topo = 25 + 1.9 + 1.0)
};

// Seteiras: base reta e topo em semicírculo (raio = largura / 2)
const SETEIRA = { largura: 0.6, alturaReta: 2.0, yParede: 11 };

// Ilha onde o castelo está assentado e nível da água (plano base).
// A ilha tem o topo em y = 0, então TODO o castelo continua sendo modelado a
// partir de y = 0, mas agora fica acima do plano base (água).
export const NIVEL_AGUA = -2.0;
const ILHA = { x0: -62, x1: 62, z0: -60, z1: 62, yBase: -6 };

// Acesso externo: fica um pouco mais BAIXO que a ilha do castelo (topo em
// -0.2), para os dois elementos não ficarem coplanares (Z-fighting). A trilha
// de areia fica, por sua vez, um pouco acima do gramado do acesso.
const ACESSO = { yTopo: -0.2, yAreia: -0.08 };
const ATERRO = { meiaLargura: 6.5 };   // aterro entre a ilha do castelo e o octógono

// T3 - MUNDO EXTERNO como uma matriz 3x3 de células quadradas.
// A célula CENTRAL contém o castelo, a água (fosso/lago) e o acesso (ponte,
// octógono e passadiço). As outras 8 células formam o PLANO BASE (gramado), por
// onde passa o caminho externo com as árvores.
export const CELULA = { meia: 150 };             // célula central: [-150,150] x [-150,150]
export const MUNDO  = { meia: 3 * CELULA.meia }; // mundo inteiro:  [-450,450] x [-450,450]

// Caminho externo (trilha de areia sobre o gramado, em unidades do castelo):
//  - SAÍDA: continua o passadiço do octógono para o oeste até a borda do mundo;
//  - ANEL: contorna toda a parte com água, a 'distAgua' da margem.
export const CAMINHO_EXTERNO = {
   largura: 7,
   zSaida: -100,                       // mesmo z do octógono/passadiço
   anel: CELULA.meia + 12              // linha central do anel em volta da água
};

// Escotilha circular do portal (interior do castelo, ver interior.js).
// O poço sob a escotilha é recortado da ilha via CSG nesta função.
// T3: profundidade reduzida de 2.2 para 1.8 - com 2.2 o fundo do portal ficava
// ABAIXO do plano da água (y = -2) e a água aparecia dentro do poço.
export const ESCOTILHA = { x: 0, z: 20, raio: 3.0, profundidade: 1.8 };

// Padrão de degrau usado nas duas escadas internas do castelo (mesma
// proporção de SUBIDA nas duas - o piso/profundidade de cada uma é calculado
// à parte, ver construirAlojamentos()/construirTorreDeMenagem(), porque cada
// escada precisa terminar exatamente na abertura do parapeito do seu prédio).
//
// 'espelhoAlvo' é derivado de STEP_HEIGHT (o degrau máximo que o personagem
// sobe sem travar, ver collision.js): o "* ESCALA" no denominador cancela a
// escala do castelo, então a subida real (em unidades de MUNDO) é sempre
// 0.6 * STEP_HEIGHT (60% do máximo) - com folga confortável, mas sem exagerar
// na quantidade de degraus.
const DEGRAU = {
   espelhoAlvo: (STEP_HEIGHT / ESCALA) * 0.6
};

/** Quantidade de degraus para vencer 'alturaTotal' usando o degrau-alvo do castelo. */
function contarDegraus(alturaTotal) {
   return Math.max(1, Math.ceil(alturaTotal / DEGRAU.espelhoAlvo));
}

/**
 * Geometria em formato de MEIA LUA (semicírculo com espessura).
 *
 * O contorno é desenhado com THREE.Shape (lado reto + arco de 180°) e ganha
 * volume com THREE.ExtrudeGeometry. Resultado:
 *   - lado reto (diâmetro) apoiado em y = 0, de x = -raio até x = +raio;
 *   - arco para cima (+Y), com o topo em y = raio;
 *   - espessura ao longo de Z, centrada em z = 0.
 * Com 'raioInterno' > 0 o miolo é removido e a peça vira um MEIO ANEL (um
 * arco, útil para molduras de portas e janelas).
 *
 * A geometria funciona direto com THREE.Mesh e também com a CSG
 * (CSG.fromMesh aceita geometrias não indexadas, como a do ExtrudeGeometry).
 *
 * @param {number} raio        raio externo da meia lua
 * @param {number} espessura   espessura (profundidade em Z)
 * @param {number} raioInterno raio do vão interno (0 = meia lua cheia)
 * @param {number} segmentos   quantidade de segmentos do arco (suavidade)
 * @returns {THREE.BufferGeometry}
 */
export function geometriaMeiaLua(raio, espessura, raioInterno = 0, segmentos = 32) {
   const contorno = new THREE.Shape();
   contorno.moveTo(raio, 0);
   contorno.absarc(0, 0, raio, 0, Math.PI, false);       // arco externo: da direita para a esquerda
   if (raioInterno > 0) {
      contorno.lineTo(-raioInterno, 0);                  // base reta do lado esquerdo
      contorno.absarc(0, 0, raioInterno, Math.PI, 0, true); // arco interno, voltando para a direita
   }
   contorno.closePath();                                 // fecha pela base reta

   const geo = new THREE.ExtrudeGeometry(contorno, {
      depth: espessura,
      bevelEnabled: false,
      curveSegments: segmentos
   });
   geo.translate(0, 0, -espessura / 2);                  // centraliza a espessura em z = 0
   return geo;
}

// =====================================================================================
// FUNÇÃO PRINCIPAL
// =====================================================================================
/**
 * Cria todo o cenário e registra os volumes de colisão.
 *
 * @param {THREE.Scene} scene cena principal
 * @param {CollisionSystem} collision sistema de colisão (ver collision.js)
 * @returns {{group:THREE.Group, doors:AnimatedDoor[], update:Function}}
 */
export function createCastle(scene, collision) {

   const castelo = new THREE.Group();
   scene.add(castelo);

   // Aplica o fator de escala geral a TODO o castelo (única variável a mudar
   // para deixá-lo maior/menor). A matriz é forçada agora, antes de criar
   // qualquer peça, para que os colisores (calculados a partir da posição
   // "mundo" de cada malha) já nasçam com o tamanho correto.
   castelo.scale.setScalar(ESCALA);
   castelo.updateMatrixWorld(true);

   // ----------------------------------------------------------------------------
   // MATERIAIS
   // ----------------------------------------------------------------------------
   // T3: todos os materiais agora são TEXTURIZADOS (ver textures.js). Os nomes
   // foram mantidos, então o restante da modelagem não precisou mudar.
   //  - pedra do castelo (muralhas, torres, pórtico): arenito em blocos + normal map;
   //  - construções internas/escadas: pedra cinza rústica + normal map;
   //  - madeira (portas, barris, poço), caixotes, ferro, grama, areia, calçada.
   const M = materiais();
   const matPedra    = M.pedra;       // muralhas, alvenaria da portaria e moldura do portão
   const matPedraEsc = M.pedraEsc;    // torres (canto/quadradas), cordão decorativo e brocal do poço
   const matAmeia    = M.ameia;       // merlões (muralhas, torres e terraços)
   const matDegrau   = M.degrau;      // degraus e muretas das escadas
   const matPredio   = M.predio;      // paredes/lajes das duas construções internas
   const matTelhado  = M.telhado;     // telhado do poço (tábuas)
   const matMadeira  = M.madeira;     // folhas de porta, barris e estrutura do poço
   const matCaixote  = M.caixote;     // caixotes (imagem do caixote inteira em cada face)
   const matFerro    = M.ferro;       // grade do portão e travessas de reforço das portas
   const matVao      = M.vao;         // aberturas escuras: fundo das seteiras, janelas e interior do poço
   const matGrama    = M.grama;       // ilha do castelo
   const matGramaAc  = M.gramaAcesso; // gramado do acesso e plano base
   const matAreia    = M.areia;       // trilhas de areia
   const matCalcada  = M.calcada;     // calçada do pátio
   const matArrimo   = M.arrimo;      // muro de arrimo de pedra nas laterais do aterro
   const matAssoalho = M.assoalho;    // T3: piso de tábuas dentro dos alojamentos

   const doors = []; // portas animadas criadas ao longo da modelagem
   let agua = null;  // malha da água (shader), criada em construirIlhaEAcesso()

   // ============================================================================
   // FERRAMENTAS DE CONSTRUÇÃO
   // ============================================================================

   // Cache de geometrias por dimensão: o castelo repete MUITAS peças do mesmo
   // tamanho (merlões, degraus, faixas decorativas, barris...). Reaproveitar a
   // mesma BoxGeometry/CylinderGeometry entre meshes idênticos evita centenas
   // de buffers de geometria duplicados na GPU - cada mesh mantém sua própria
   // posição/matriz, então o colisor (calculado por Box3.setFromObject, que
   // usa a matriz de mundo) não é afetado pela geometria ser compartilhada.
   const geoCacheBox = new Map();
   const geoCacheCil = new Map();

   /**
    * Devolve uma BoxGeometry para as dimensões dadas, reaproveitando do cache
    * quando já existe uma peça igual (mesma largura/altura/profundidade).
    */
   function geometriaBox(largura, altura, profundidade, uvOriginal = false) {
      const chave = `${largura.toFixed(6)}|${altura.toFixed(6)}|${profundidade.toFixed(6)}|${uvOriginal}`;
      let geo = geoCacheBox.get(chave);
      if (!geo) {
         geo = new THREE.BoxGeometry(largura, altura, profundidade);
         // T3: UVs em unidades do castelo (a textura não estica com o tamanho
         // da peça). Os caixotes mantêm as UVs originais (0..1 em cada face).
         // As UVs são recalculadas em coordenadas do CASTELO na junção das
         // malhas (ver juntarMalhasEstaticas), por isso a marcação 'uvCaixa'.
         if (!uvOriginal) { uvCaixa(geo); geo.userData.uvCaixa = true; }
         geoCacheBox.set(chave, geo);
      }
      return geo;
   }

   /**
    * Devolve uma CylinderGeometry (raio igual no topo/base) para as dimensões
    * dadas, reaproveitando do cache quando já existe uma peça igual.
    */
   function geometriaCilindro(raio, altura, lados) {
      const chave = `${raio.toFixed(6)}|${altura.toFixed(6)}|${lados}`;
      let geo = geoCacheCil.get(chave);
      if (!geo) {
         geo = uvCilindro(new THREE.CylinderGeometry(raio, raio, altura, lados), raio);
         geoCacheCil.set(chave, geo);
      }
      return geo;
   }

   /**
    * Cria um paralelepípedo a partir dos seus LIMITES (mínimo/máximo em cada eixo).
    * Trabalhar com limites deixa o código do layout
    * muito mais legível e faz o registro do colisor ser exato.
    *
    * @param {number} x0,x1 limites mínimo/máximo no eixo X
    * @param {number} y0,y1 limites mínimo/máximo no eixo Y (altura)
    * @param {number} z0,z1 limites mínimo/máximo no eixo Z
    * @param {THREE.Material} material material texturizado (ver textures.js)
    * @param {boolean} colide se false, é apenas decoração (não entra na colisão)
    * @returns {THREE.Mesh} a malha criada (já adicionada ao grupo "castelo")
    */
   function bloco(x0, x1, y0, y1, z0, z1, material, colide = true) {
      const geo = geometriaBox(x1 - x0, y1 - y0, z1 - z0, material?.userData?.uvOriginal === true);
      const mesh = new THREE.Mesh(geo, material);
      mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      castelo.add(mesh);
      if (colide) collision.addBox(mesh);
      return mesh;
   }

   /**
    * Cria um cilindro vertical (torres, poço, barris).
    *
    * @param {number} raio raio do cilindro (constante do topo à base)
    * @param {number} altura altura total do cilindro
    * @param {number} x,z centro do cilindro no plano horizontal
    * @param {number} yBase base do cilindro
    * @param {THREE.Material} material material texturizado (ver textures.js)
    * @param {boolean} colide se false, é apenas decoração (não entra na colisão)
    * @param {number} lados nº de segmentos radiais (suavidade do cilindro)
    * @returns {THREE.Mesh} a malha criada (já adicionada ao grupo "castelo")
    */
   function cilindro(raio, altura, x, yBase, z, material, colide = true, lados = 28) {
      const geo = geometriaCilindro(raio, altura, lados);
      const mesh = new THREE.Mesh(geo, material);
      mesh.position.set(x, yBase + altura / 2, z);
      castelo.add(mesh);
      // addCylinder recebe o raio em coordenadas de MUNDO: como o colisor não
      // é recalculado a partir da geometria (só x/z/minY/maxY vêm da caixa
      // envolvente), o raio precisa ser escalado manualmente aqui.
      if (colide) collision.addCylinder(mesh, raio * ESCALA);
      return mesh;
   }

   /**
    * Cria uma peça em MEIA LUA a partir dos seus LIMITES, no mesmo padrão de
    * bloco(): a meia lua ocupa exatamente a caixa [x0,x1] x [y0,y1] x [z0,z1].
    *   - a base reta fica embaixo (y0) e o arco sobe até o topo (y1);
    *   - a ESPESSURA fica no eixo horizontal mais fino da caixa, e o arco se
    *     estende pelo outro (como uma parede com o topo arredondado);
    *   - se a altura for diferente da metade da largura, o arco vira meia
    *     elipse (a geometria unitária é escalada em cada eixo).
    *
    * @param {number} x0,x1 limites mínimo/máximo no eixo X
    * @param {number} y0,y1 base (lado reto) e topo do arco
    * @param {number} z0,z1 limites mínimo/máximo no eixo Z
    * @param {THREE.Material} material material texturizado (ver textures.js)
    * @param {boolean} colide se false, é apenas decoração (não entra na colisão)
    * @returns {THREE.Mesh} a malha criada (já adicionada ao grupo "castelo")
    */
   function meiaLua(x0, x1, y0, y1, z0, z1, material, colide = true) {
      const espessuraEmX = (x1 - x0) < (z1 - z0);
      const largura    = espessuraEmX ? (z1 - z0) : (x1 - x0); // diâmetro do arco
      const espessura  = espessuraEmX ? (x1 - x0) : (z1 - z0);

      // T3: a geometria é criada no tamanho real (e não mais escalada a partir de
      // uma meia lua unitária) para as UVs da textura ficarem em unidades do castelo.
      const geo = uvCaixa(geometriaMeiaLua(largura / 2, espessura));
      geo.userData.uvCaixa = true;
      const mesh = new THREE.Mesh(geo, material);
      // Se a altura for diferente do raio, o arco vira meia elipse
      mesh.scale.set(1, (y1 - y0) / (largura / 2), 1);
      // Espessura em X: gira 90° para o arco ficar ao longo de Z
      if (espessuraEmX) mesh.rotation.y = Math.PI / 2;
      mesh.position.set((x0 + x1) / 2, y0, (z0 + z1) / 2);
      castelo.add(mesh);

      // O colisor é a caixa envolvente (inclui os "cantos" acima do arco):
      // simples e suficiente para impedir que o jogador atravesse a peça.
      if (colide) collision.addBox(mesh);
      return mesh;
   }

   /**
    * Cria uma fileira de ameias (merlões) alternando bloco/vão, preenchendo
    * EXATAMENTE o intervalo [de, ate] (o primeiro merlão começa em 'de' e o
    * último termina em 'ate').
    *
    * Detalhe importante para a jogabilidade: a quantidade de merlões é escolhida
    * de forma que nenhum vão fique maior que MERLAO.vaoMax. Como o diâmetro do
    * cilindro de colisão do jogador é 1.0 unidade, ele nunca consegue escapar por
    * entre as ameias - as únicas saídas são as previstas no projeto (as bordas
    * internas do caminho de ronda).
    *
    * Trechos sem ameias (torres, chegada de escadas) são obtidos chamando esta
    * função uma vez para cada intervalo contíguo.
    *
    * @param {string} eixo   'x' (fileira ao longo de X) ou 'z'
    * @param {number} f0,f1  limites no eixo perpendicular (espessura do merlão)
    * @param {number} de,ate intervalo preenchido pela fileira
    * @param {number} y0,y1  base e topo dos merlões
    */
   function fileiraDeMerloes(eixo, f0, f1, de, ate, y0, y1, material) {
      const vaoTotal = ate - de;
      if (vaoTotal <= 0.01) return;

      // Menor quantidade de merlões que mantém todos os vãos <= vaoMax:
      //   (vaoTotal - qtd*largura) / (qtd - 1) <= vaoMax
      const qtd = Math.max(1, Math.ceil((vaoTotal + MERLAO.vaoMax) /
                                        (MERLAO.largura + MERLAO.vaoMax)));

      // Trecho curto demais para ter ameias: vira um bloco maciço
      if (qtd === 1) {
         if (eixo === 'x') bloco(de, ate, y0, y1, f0, f1, material);
         else              bloco(f0, f1, y0, y1, de, ate, material);
         return;
      }

      const largura = Math.min(MERLAO.largura, vaoTotal / qtd);
      const vao     = (vaoTotal - qtd * largura) / (qtd - 1);

      for (let i = 0; i < qtd; i++) {
         const a = de + i * (largura + vao);
         const b = a + largura;
         if (eixo === 'x') bloco(a, b, y0, y1, f0, f1, material);
         else              bloco(f0, f1, y0, y1, a, b, material);
      }
   }

   /**
    * 
    * Cria uma escada visual para representar os locais onde o jogador pode subir.
    *
    * @param {Object} p
    *   p.eixo     'x' ou 'z' : eixo em que a escada avança
    *   p.inicio   coordenada do pé da escada nesse eixo
    *   p.sentido  +1 ou -1 : sentido da subida
    *   p.lat0/lat1 limites laterais (no outro eixo horizontal)
    *   p.baseY    altura do piso onde a escada começa
    *   p.degraus  número de degraus
    *   p.espelho  altura de cada degrau (subida)
    *   p.piso     profundidade de cada degrau (avanço)
    *   p.mureta   altura da mureta lateral (0 = sem mureta)
    *   p.muretas  [bool,bool] indica em quais lados a mureta é construída.
    *              Onde a escada encosta em um prédio a mureta é omitida, senão
    *              ela fecharia a passagem de chegada ao terraço.
    */
   function escada(p) {
      const mureta  = p.mureta || 0;
      const lados   = p.muretas || [true, true];
      const espMur  = 1.0; // espessura da mureta lateral

      for (let i = 0; i < p.degraus; i++) {
         const a = p.inicio + p.sentido * (i * p.piso);
         const b = p.inicio + p.sentido * ((i + 1) * p.piso);
         const de  = Math.min(a, b), ate = Math.max(a, b);
         const topo = p.baseY + (i + 1) * p.espelho;

         if (p.eixo === 'x') {
            bloco(de, ate, p.baseY, topo, p.lat0, p.lat1, matDegrau, false);
            if (mureta > 0 && lados[0])
               bloco(de, ate, topo, topo + mureta, p.lat0 - espMur, p.lat0, matDegrau);
            if (mureta > 0 && lados[1])
               bloco(de, ate, topo, topo + mureta, p.lat1, p.lat1 + espMur, matDegrau);
         } else {
            bloco(p.lat0, p.lat1, p.baseY, topo, de, ate, matDegrau, false);
            if (mureta > 0 && lados[0])
               bloco(p.lat0 - espMur, p.lat0, topo, topo + mureta, de, ate, matDegrau);
            if (mureta > 0 && lados[1])
               bloco(p.lat1, p.lat1 + espMur, topo, topo + mureta, de, ate, matDegrau);
         }
      }
   }

   /**
    * Cria uma "rampa" invisível usando centenas de micro-degraus.
    * Como as caixas são retas, o sistema AABB do collision.js funciona perfeitamente,
    * e como os degraus são minúsculos, a câmera desliza sem tremer.
    */
   function rampaInvisivel(p) {
      const avancoTotal = p.degraus * p.piso;
      const alturaTotal = p.degraus * p.espelho;

      // Define que cada micro-degrau terá um avanço muito pequeno
      const tamanhoMicroPiso = 0.15;
      const qtdMicroDegraus = Math.ceil(Math.abs(avancoTotal) / tamanhoMicroPiso);
      
      const microPiso = Math.abs(avancoTotal) / qtdMicroDegraus;
      const microEspelho = alturaTotal / qtdMicroDegraus;

      for (let i = 0; i < qtdMicroDegraus; i++) {
         const a = p.inicio + p.sentido * (i * microPiso);
         const b = p.inicio + p.sentido * ((i + 1) * microPiso);
         const de = Math.min(a, b);
         const ate = Math.max(a, b);
         
         const baseDegrau = p.baseY;
         const topoDegrau = p.baseY + ((i + 1) * microEspelho);

         let meshInvisivel;
         if (p.eixo === 'x') {
            // Usa a própria função bloco(), que já registra a colisão no collision.js
            meshInvisivel = bloco(de, ate, baseDegrau, topoDegrau, p.lat0, p.lat1, matDegrau);
         } else {
            meshInvisivel = bloco(p.lat0, p.lat1, baseDegrau, topoDegrau, de, ate, matDegrau);
         }
         
         // Esconde o micro-degrau da visão do jogador
         meshInvisivel.visible = false;
      }
   }

   /**
    * Cria uma parede com um vão de porta no meio: duas laterais + verga em cima.
    * O vão fica entre 'vao0' e 'vao1' e tem 'alturaVao' de altura livre.
    *
    * @param {string} eixo 'x' se a parede é perpendicular a X (vão medido em Z), senão 'z'
    * @param {number} e0,e1  limites da parede no eixo perpendicular (sua espessura)
    * @param {number} y0,y1  base e topo da parede
    * @param {number} l0,l1  limites totais da parede no eixo do vão (largura da parede)
    * @param {number} vao0,vao1 limites do vão (porta), dentro do intervalo [l0,l1]
    * @param {number} alturaVao altura livre do vão, a partir de y0 (acima disso entra a verga)
    * @param {THREE.Material} material material das três partes (laterais + verga)
    */
   function paredeComVao(eixo, e0, e1, y0, y1, l0, l1, vao0, vao1, alturaVao, material) {
      if (eixo === 'x') {
         bloco(e0, e1, y0, y1, l0, vao0, material);            // lateral 1
         bloco(e0, e1, y0, y1, vao1, l1, material);            // lateral 2
         bloco(e0, e1, y0 + alturaVao, y1, vao0, vao1, material); // verga
      } else {
         bloco(l0, vao0, y0, y1, e0, e1, material);
         bloco(vao1, l1, y0, y1, e0, e1, material);
         bloco(vao0, vao1, y0 + alturaVao, y1, e0, e1, material);
      }
   }

   // ============================================================================
   // FERRAMENTAS DE CSG (T2)
   //
   // Usamos a biblioteca CSG do próprio repositório (libs/other/CSGMesh.js), no
   // mesmo padrão do exemplo examples/geometryCSG.js:
   //    malha -> updateMatrix() -> CSG.fromMesh() -> union/subtract -> CSG.toMesh()
   // Todas as peças são montadas em coordenadas do CASTELO (antes da ESCALA): o
   // resultado é adicionado ao grupo "castelo", que aplica a escala.
   // ============================================================================

   /** Converte uma geometria posicionada/rotacionada (em Y) em um sólido CSG. */
   function solidoCSG(geometria, x, y, z, rotY = 0) {
      const m = new THREE.Mesh(geometria);
      m.position.set(x, y, z);
      m.rotation.y = rotY;
      m.updateMatrix(); // CSG.fromMesh usa mesh.matrix
      return CSG.fromMesh(m);
   }

   /**
    * Sólido em forma de ARCO (paralelepípedo + semicilindro no topo), usado como
    * "ferramenta de corte" das seteiras, portas das torres e túnel do pórtico.
    * A base do arco é reta e o topo é arredondado.
    *
    * @param {number} x,z     centro do arco no plano horizontal
    * @param {number} yBase   altura da base (parte reta de baixo)
    * @param {number} rotY    rotação em Y: com 0 a profundidade fica ao longo de Z
    * @param {number} largura largura do vão (o semicírculo tem raio largura/2)
    * @param {number} alturaReta altura da parte reta (antes do semicírculo)
    * @param {number} profundidade comprimento do corte (atravessa a parede)
    */
   function arcoCSG(x, yBase, z, rotY, largura, alturaReta, profundidade, lados = 16) {
      const caixa = solidoCSG(new THREE.BoxGeometry(largura, alturaReta, profundidade),
                              x, yBase + alturaReta / 2, z, rotY);
      // Cilindro deitado (eixo ao longo de Z local) formando o topo arredondado
      const geoCil = new THREE.CylinderGeometry(largura / 2, largura / 2, profundidade, lados)
                        .rotateX(Math.PI / 2);
      const topo = solidoCSG(geoCil, x, yBase + alturaReta, z, rotY);
      return caixa.union(topo);
   }

   /**
    * Cria uma malha a partir de um sólido CSG base menos uma lista de cortes.
    * Os cortes são unidos antes (uma única subtração é mais barata que várias).
    */
   function malhaCSG(base, cortes, material, eixoCilindro = null) {
      let resultado = base;
      if (cortes.length > 0) {
         let ferramenta = cortes[0];
         for (let i = 1; i < cortes.length; i++) ferramenta = ferramenta.union(cortes[i]);
         resultado = base.subtract(ferramenta);
      }
      const mesh = CSG.toMesh(resultado, new THREE.Matrix4(), material);
      // T3: UVs em unidades do castelo. Em sólidos cilíndricos (torres) a textura
      // "abraça" a parede curva; nos demais, projeção de caixa.
      if (eixoCilindro) uvCilindricoCSG(mesh.geometry, eixoCilindro.x, eixoCilindro.z, eixoCilindro.raio);
      else              uvCaixa(mesh.geometry);
      castelo.add(mesh);
      return mesh;
   }

   /**
    * Paralelepípedo (definido pelos limites, como bloco()) com recortes CSG.
    * O colisor continua sendo a caixa inteira: as seteiras são estreitas demais
    * para o jogador passar, então não precisam existir na colisão.
    */
   function blocoCSG(x0, x1, y0, y1, z0, z1, material, cortes, colide = true) {
      const base = solidoCSG(new THREE.BoxGeometry(x1 - x0, y1 - y0, z1 - z0),
                             (x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      const mesh = malhaCSG(base, cortes, material);
      if (colide) collision.addBox(mesh);
      return mesh;
   }

   /**
    * Ferramenta de corte de UMA seteira.
    *
    * @param {number} x,z   ponto da face onde a seteira é aberta (centro do corte)
    * @param {number} yBase altura da base reta da seteira
    * @param {number} nx,nz direção (unitária) que aponta para DENTRO do sólido
    * @param {number} profundidade metade do comprimento do corte
    * @param {boolean} cega  true em sólidos maciços (torres): o corte vira um nicho
    *                        de 'profundidade' e recebe um fundo escuro, dando a
    *                        impressão de abertura. Em muralhas o corte atravessa.
    */
   function seteira(x, yBase, z, nx, nz, profundidade, cega) {
      const rotY = Math.atan2(nx, nz); // alinha o Z local com a normal da face
      if (cega) {
         // Fundo escuro um pouco antes do fim do nicho (evita Z-fighting). As partes
         // da placa fora do contorno do arco ficam escondidas dentro do sólido.
         const fundo = new THREE.Mesh(
            geometriaBox(SETEIRA.largura, SETEIRA.alturaReta + SETEIRA.largura / 2, 0.04), matVao);
         fundo.position.set(x + nx * (profundidade - 0.04),
                            yBase + (SETEIRA.alturaReta + SETEIRA.largura / 2) / 2,
                            z + nz * (profundidade - 0.04));
         fundo.rotation.y = rotY;
         castelo.add(fundo);
      }
      return arcoCSG(x, yBase, z, rotY, SETEIRA.largura, SETEIRA.alturaReta, 2 * profundidade);
   }

   /**
    * Muralha reta com seteiras que a ATRAVESSAM, distribuídas ao longo do seu
    * comprimento (o eixo da espessura é detectado automaticamente).
    *
    * @param {number[]} posicoes coordenadas, ao longo do comprimento, das seteiras
    */
   function muralhaComSeteiras(x0, x1, y0, y1, z0, z1, material, posicoes, yBase = SETEIRA.yParede) {
      const espessuraEmX = (x1 - x0) < (z1 - z0);
      const cortes = [];
      for (const p of posicoes) {
         if (espessuraEmX) {
            cortes.push(seteira((x0 + x1) / 2, yBase, p, 1, 0, (x1 - x0) / 2 + 0.5, false));
         } else {
            cortes.push(seteira(p, yBase, (z0 + z1) / 2, 0, 1, (z1 - z0) / 2 + 0.5, false));
         }
      }
      return blocoCSG(x0, x1, y0, y1, z0, z1, material, cortes);
   }

   /**
    * Volume de colisão INVISÍVEL (caixa). Usado onde a malha visível tem um
    * formato que não é uma caixa (pórtico em arco, torres ocas) e nas
    * barreiras da beira d'água.
    */
   function colisor(x0, x1, y0, y1, z0, z1, opcoes = {}) {
      const mesh = new THREE.Mesh(geometriaBox(x1 - x0, y1 - y0, z1 - z0));
      mesh.position.set((x0 + x1) / 2, (y0 + y1) / 2, (z0 + z1) / 2);
      mesh.visible = false;
      castelo.add(mesh);
      collision.addBox(mesh, opcoes);
      return mesh;
   }

   /** Barreira invisível que impede o jogador de cair na água (dardos passam). */
   function barreira(x0, x1, z0, z1, yBase) {
      return colisor(x0, x1, yBase, yBase + 4, z0, z1, { onlyActor: true });
   }

   // ============================================================================
   // 1) MURALHAS EXTERNAS
   // ============================================================================
   function construirMuralhas() {
      const H = MURALHA.altura;

      // As muralhas são criadas com seteiras recortadas via CSG (muralhaComSeteiras).
      // As posições evitam as torres e a portaria, que cobrem a face externa.

      // --- Muralha NORTE: interrompida pelo vão do portão principal --------------
      // (o trecho sobre o vão agora faz parte do bloco central do pórtico, ver
      //  construirPortaria(), que também é recortado via CSG)
      muralhaComSeteiras(-42, -PORTAO.meiaLargura, 0, H, -FACE_EXT, -FACE_INT, matPedra, [-26, -19]); // trecho oeste
      muralhaComSeteiras(PORTAO.meiaLargura, 42, 0, H, -FACE_EXT, -FACE_INT, matPedra, [19, 26]);     // trecho leste

      // --- Demais muralhas -------------------------------------------------------
      muralhaComSeteiras(-42, 42, 0, H,  FACE_INT,  FACE_EXT, matPedra, [-26, -19, -12, 12, 19, 26]); // sul
      muralhaComSeteiras(-FACE_EXT, -FACE_INT, 0, H, -42, 42, matPedra, [-26, -19, -12, 12, 19, 26]); // oeste

      // Muralha LESTE: dividida em dois trechos independentes.
      //  - Trecho de trás (torre intermediária -> torre de canto traseira,
      //    z positivo): reta, igual às demais muralhas.
      const zTorreInt = 6.5; // meia largura da torre intermediária (ver construirTorresIntermediarias)
      muralhaComSeteiras(FACE_INT, FACE_EXT, 0, H, zTorreInt - (zTorreInt/2), 42, matPedra, [12, 19, 26]); // leste - trecho reto (traseiro)

      // trecho torto
      muralhaComSeteiras(FACE_INT-5, FACE_EXT-5, 0, H, -42, zTorreInt -30, matPedra, [-31]);
      muralhaComSeteiras(FACE_INT, FACE_EXT, 0, H, zTorreInt -30, zTorreInt + (zTorreInt/2), matPedra, [-16, -9.5]);
      bloco(FACE_INT -5, FACE_EXT, 0, H, zTorreInt -35, zTorreInt-30, matPedra);

      // --- Ameias (merlões) na borda EXTERNA do caminho de ronda -----------------
      const yA0 = H, yA1 = H + MERLAO.altura;
      const e = MERLAO.espessura;

      // As fileiras são interrompidas onde há torres, pois o volume da torre já
      // fecha a borda. Nas torres de canto a fileira termina exatamente na face
      // da torre ('B'): como as torres agora são ocas (acessíveis), merlões
      // que entrassem no volume da torre apareceriam dentro da câmara.
      const T = 4.5;  // meia largura das torres quadradas intermediárias
      const B = MURALHA.meio - TORRE_CANTO.raio; // 31.5

      // Norte: interrompida por todo o bloco da portaria (x de -12 a 12)
      fileiraDeMerloes('x', -FACE_EXT, -FACE_EXT + e, -B, -12, yA0, yA1, matAmeia);
      fileiraDeMerloes('x', -FACE_EXT, -FACE_EXT + e,  12,  B, yA0, yA1, matAmeia);

      // Sul: interrompida apenas pela torre da poterna
      fileiraDeMerloes('x', FACE_EXT - e, FACE_EXT, -B, -T, yA0, yA1, matAmeia);
      fileiraDeMerloes('x', FACE_EXT - e, FACE_EXT,   T, B, yA0, yA1, matAmeia);

      // Oeste: interrompida pela torre intermediária
      fileiraDeMerloes('z', -FACE_EXT, -FACE_EXT + e, -B, -T, yA0, yA1, matAmeia);
      fileiraDeMerloes('z', -FACE_EXT, -FACE_EXT + e,   T, B, yA0, yA1, matAmeia);
      // Leste: trecho reto (traseiro)
      fileiraDeMerloes('z',  FACE_EXT - e, FACE_EXT,    T, B, yA0, yA1, matAmeia);

      // Leste: trecho torto (frente) - ameias acompanhando o contorno externo
      // do zigue-zague (recuo -> degrau de ligação -> volta à posição normal,
      // ver os 3 blocos do "trecho torto" acima). Mesmo padrão de
      // coroarTorreQuadrada(): a fileira que atravessa a quina (eixo x) fica
      // inteira, e as que chegam nela (eixo z) são encurtadas em 'e' para não
      // se sobrepor.
      const zDegrau = zTorreInt - 35; // z do degrau que liga os dois trechos retos
      // O trecho recuado começa na face da torre de canto nordeste (que agora é
      // oca): z onde a linha das ameias (x = FACE_EXT-5-e/2) cruza o cilindro.
      const dxTorreNE = (FACE_EXT - 5 - e / 2) - MURALHA.meio;
      const zIniRecuado = -MURALHA.meio + Math.sqrt(TORRE_CANTO.raio ** 2 - dxTorreNE ** 2);
      fileiraDeMerloes('z', FACE_EXT - 5 - e, FACE_EXT - 5, zIniRecuado, zDegrau - e, yA0, yA1, matAmeia); // trecho recuado
      fileiraDeMerloes('x', zDegrau, zDegrau + e, FACE_EXT - 5, FACE_EXT, yA0, yA1, matAmeia);       // degrau de ligação
      fileiraDeMerloes('z', FACE_EXT - e, FACE_EXT, zDegrau + e, T, yA0, yA1, matAmeia);              // volta à posição normal

      // --- Escada externa até o caminho de ronda ----------------------------------
      // Sobe do chão (baseY=0) direto até o topo da muralha sul (H), no trecho
      // livre entre a torre de canto sudoeste e o poço. Mesmo padrão das escadas
      // dos alojamentos/torre de menagem: corre PARALELA à parede (mesmo eixo da
      // muralha) e fica ENCOSTADA nela (lat1 = FACE_INT, flush com a face interna),
      // com mureta só do lado aberto (lat0, virado para o pátio) - do lado da
      // muralha (lat1) ela já serve de "parede", como acontece com os prédios.
      const degrausMuralha = contarDegraus(H);
      const inicioEscadaMuralha  = -30, chegadaEscadaMuralha = -4;

      const paramEscadaMuralha = {
         eixo: 'x', inicio: inicioEscadaMuralha, sentido: +1,
         lat0: FACE_INT - 3.5, lat1: FACE_INT,
         baseY: 0, degraus: degrausMuralha, espelho: H / degrausMuralha,
         piso: (chegadaEscadaMuralha - inicioEscadaMuralha) / degrausMuralha,
         mureta: 1.0, muretas: [true, false]
      };
      escada(paramEscadaMuralha);
      rampaInvisivel(paramEscadaMuralha);
   }

   // ============================================================================
   // 2) TORRES CILÍNDRICAS DE CANTO (acessíveis - T2)
   //
   //    Cada torre é um cilindro maciço do qual a CSG subtrai:
   //      - a CÂMARA, no nível do caminho de ronda;
   //      - o TERRAÇO, no topo (sobra o anel do parapeito);
   //      - duas PORTAS em arco, uma para cada muralha que chega na torre;
   //      - as SETEIRAS do corpo da torre (nichos com fundo escuro).
   //    Assim, saindo do caminho de ronda, o jogador entra pela porta na câmara
   //    e pode sair pela outra porta: as torres ligam os caminhos de ronda das
   //    duas muralhas que se encontram nelas.
   // ============================================================================
   function construirTorresDeCanto() {
      // canto = MURALHA.meio: a torre fica centrada exatamente no cruzamento
      // das linhas médias das muralhas (não na face interna nem na externa),
      // de modo que metade do cilindro fique para dentro e metade para fora
      // da espessura da muralha - efeito visual de torre "encaixada" na quina.
      const canto = MURALHA.meio;

      // Centro (largura útil) do caminho de ronda de cada muralha: da face
      // interna até a fileira de ameias da face externa.
      const meioRonda      = (FACE_INT + FACE_EXT - MERLAO.espessura) / 2;         // 39.6
      const meioRondaTorto = (FACE_INT - 5 + FACE_EXT - 5 - MERLAO.espessura) / 2; // trecho torto (leste, frente)

      for (const sx of [-1, 1]) {
         for (const sz of [-1, 1]) {
            // A muralha leste da frente (nordeste: sx=+1, sz=-1) é o trecho torto
            const rondaX = (sx > 0 && sz < 0) ? meioRondaTorto : sx * meioRonda;
            construirTorreAcessivel(sx * canto, sz * canto, sx, sz,
                                    sz * meioRonda - sz * canto, // porta da muralha norte/sul (desloc. em z)
                                    rondaX - sx * canto);        // porta da muralha oeste/leste (desloc. em x)
         }
      }
   }

   /**
    * Constrói UMA torre cilíndrica acessível.
    *
    * @param {number} cx,cz centro da torre
    * @param {number} sx,sz sinais do canto (-1/+1): a torre se liga às muralhas
    *                       que seguem para -sx (em X) e para -sz (em Z)
    * @param {number} latPortaX deslocamento em Z (relativo ao centro) da porta
    *                       que dá para a muralha que corre ao longo de X
    * @param {number} latPortaZ deslocamento em X da porta que dá para a muralha
    *                       que corre ao longo de Z
    */
   function construirTorreAcessivel(cx, cz, sx, sz, latPortaX, latPortaZ) {
      const R     = TORRE_CANTO.raio;
      const Htor  = TORRE_CANTO.altura;
      const yPiso = MURALHA.altura + 0.02; // um pouco acima do topo das muralhas
                                           // que atravessam a torre (evita Z-fighting)
      const A     = TORRE_ACESSO;
      const P     = A.porta;
      const cortes = [];

      // --- Corpo maciço ---------------------------------------------------------
      const corpo = solidoCSG(geometriaCilindro(R, Htor, 28), cx, Htor / 2, cz);

      // --- Câmara e terraço -------------------------------------------------------
      cortes.push(solidoCSG(geometriaCilindro(A.rCamara, A.yTeto - yPiso, 28),
                            cx, (yPiso + A.yTeto) / 2, cz));
      cortes.push(solidoCSG(geometriaCilindro(A.rTerraco, 4, 28),
                            cx, A.yTerraco + 2, cz));

      // --- Portas em arco (uma para cada muralha) ---------------------------------
      // O corte atravessa toda a parede (do raio da câmara até o raio externo),
      // considerando a largura da porta e o deslocamento lateral em relação ao
      // centro da torre.
      const portas = [
         { eixo: 'x', lado: -sx, lat: latPortaX },
         { eixo: 'z', lado: -sz, lat: latPortaZ }
      ];
      for (const pt of portas) {
         const latLonge = Math.abs(pt.lat) + P.largura / 2;
         const latPerto = Math.max(0, Math.abs(pt.lat) - P.largura / 2);
         const dentro = Math.sqrt(Math.max(0, A.rCamara ** 2 - latLonge ** 2));
         const fora   = Math.sqrt(R ** 2 - latPerto ** 2);
         const meio   = pt.lado * (dentro + fora) / 2;
         const prof   = (fora - dentro) + 1.0;
         if (pt.eixo === 'x') {
            cortes.push(arcoCSG(cx + meio, yPiso, cz + pt.lat, Math.PI / 2, P.largura, P.alturaReta, prof));
         } else {
            cortes.push(arcoCSG(cx + pt.lat, yPiso, cz + meio, 0, P.largura, P.alturaReta, prof));
         }
      }

      // --- Seteiras em espiral no corpo da torre ----------------------------------
      // A cada passo o ângulo avança 0.9 rad (~51,6°), espalhando as seteiras por
      // toda a circunferência. As que cairiam dentro das muralhas são puladas.
      const yIni = 5, yFim = MURALHA.altura - 4;
      const nSet = 12;
      for (let k = 0; k < nSet; k++) {
         const ang = -Math.PI / 4 + k * 0.9;
         const px = Math.cos(ang) * R, pz = Math.sin(ang) * R; // relativo ao centro
         const naMuralhaX = Math.abs(pz) < FACE_EXT - MURALHA.meio + 0.5 && px * sx < 0;
         const naMuralhaZ = Math.abs(px) < FACE_EXT - MURALHA.meio + 0.5 && pz * sz < 0;
         if (naMuralhaX || naMuralhaZ) continue;
         cortes.push(seteira(cx + px, yIni + (k / (nSet - 1)) * (yFim - yIni), cz + pz,
                             -Math.cos(ang), -Math.sin(ang), 1.2, true));
      }

      malhaCSG(corpo, cortes, matPedraEsc, { x: cx, z: cz, raio: R });

      // Cornija saliente no topo (decorativa)
      cilindro(R + 0.7, 0.8, cx, Htor - 0.6, cz, matPedra, false);

      // Coroa de merlões sobre o parapeito: 'n' blocos distribuídos em círculo,
      // cada um rotacionado para apontar radialmente para fora (decorativos).
      const n = 14;
      for (let i = 0; i < n; i++) {
         const ang = (i / n) * Math.PI * 2;
         const m   = new THREE.Mesh(geometriaBox(1.5, MERLAO.altura, 0.9), matAmeia);
         m.position.set(cx + Math.cos(ang) * (R - 0.2),
                        Htor + 0.2 + MERLAO.altura / 2,
                        cz + Math.sin(ang) * (R - 0.2));
         m.rotation.y = -ang; // faces voltadas para fora
         castelo.add(m);
      }

      // =====================================================================
      // COLISÃO DA TORRE OCA
      // O sistema de colisão só conhece caixas e cilindros maciços, então a
      // torre é descrita por partes:
      //   - cilindro maciço do chão até o piso da câmara;
      //   - anel de caixas na parede da câmara (com as portas livres);
      //   - laje: uma caixa (teto da câmara).
      // O topo da torre não é acessível, então o parapeito não precisa de colisão.
      // =====================================================================
      const base = cilindro(R, yPiso, cx, 0, cz, matPedraEsc, true);
      base.visible = false;

      // Uma caixa do anel fica livre se o seu CENTRO cair no vão de alguma porta.
      // A folga é menor que meia caixa, então as caixas que sobram na lateral
      // da porta chegam até a borda do vão (o batente) sem deixar frestas.
      const naPorta = (bx, bz, folga) => portas.some(pt => (pt.eixo === 'x')
         ? (bx * pt.lado > 0 && Math.abs(bz - pt.lat) < P.largura / 2 + folga)
         : (bz * pt.lado > 0 && Math.abs(bx - pt.lat) < P.largura / 2 + folga));

      // Parede da câmara: dois anéis de caixas pequenas e sobrepostas (espaçadas
      // de 0.6, com 0.8 de lado), um junto à face interna e outro junto à face
      // externa. Caixas grandes deixariam vãos largos ao lado das portas, por
      // onde dava para atravessar a parede.
      const tam = 0.8;
      for (const raioAnel of [A.rCamara + tam / 2, R - tam / 2]) {
         const qtd = Math.ceil((2 * Math.PI * raioAnel) / 0.6);
         for (let i = 0; i < qtd; i++) {
            const ang = (i / qtd) * Math.PI * 2;
            const bx = Math.cos(ang) * raioAnel, bz = Math.sin(ang) * raioAnel;
            if (naPorta(bx, bz, tam / 2 - 0.05)) continue;
            colisor(cx + bx - tam / 2, cx + bx + tam / 2, yPiso, A.yTeto,
                    cz + bz - tam / 2, cz + bz + tam / 2);
         }
      }

      // Laje (teto da câmara): quadrado inscrito na câmara
      const q = A.rCamara;
      colisor(cx - q, cx + q, A.yTeto, A.yTerraco, cz - q, cz + q);
   }

   /**
    * Coroa de merlões sobre uma torre quadrada (nos 4 lados do topo).
    */
   function coroarTorreQuadrada(x0, x1, z0, z1, topo) {
      const e = 0.8, y1 = topo + MERLAO.altura;
      fileiraDeMerloes('x', z0, z0 + e, x0, x1, topo, y1, matAmeia);
      fileiraDeMerloes('x', z1 - e, z1, x0, x1, topo, y1, matAmeia);
      fileiraDeMerloes('z', x0, x0 + e, z0 + e, z1 - e, topo, y1, matAmeia);
      fileiraDeMerloes('z', x1 - e, x1, z0 + e, z1 - e, topo, y1, matAmeia);
   }

   // ============================================================================
   // 3) TORRES QUADRADAS INTERMEDIÁRIAS (leste, oeste e sul)
   //    Avançam para FORA da muralha, deixando o caminho de ronda livre por dentro.
   // ============================================================================
   function construirTorresIntermediarias() {
      const H = 30, saliencia = 12, meiaLargura = 6.5;

      const xF = FACE_EXT + saliencia; // face externa das torres leste/oeste (e sul, em z)
      const yS = [8, 18];              // alturas das duas seteiras de cada torre

      // Leste: corpo da torre (com 2 seteiras CSG na face externa) + coroa de merlões
      blocoCSG(FACE_EXT - 1, xF, 0, H, -meiaLargura, meiaLargura, matPedraEsc,
               yS.map(y => seteira(xF, y, 0, -1, 0, 1.2, true)));
      coroarTorreQuadrada(FACE_EXT - 1, xF, -meiaLargura, meiaLargura, H);

      // Oeste: mesma estrutura da torre leste, espelhada em X
      blocoCSG(-xF, -FACE_EXT + 1, 0, H, -meiaLargura, meiaLargura, matPedraEsc,
               yS.map(y => seteira(-xF, y, 0, 1, 0, 1.2, true)));
      coroarTorreQuadrada(-xF, -FACE_EXT + 1, -meiaLargura, meiaLargura, H);

      // Sul (torre da poterna): mesma estrutura, girada 90° (avança em Z)
      blocoCSG(-meiaLargura, meiaLargura, 0, H, FACE_EXT - 1, xF, matPedraEsc,
               yS.map(y => seteira(0, y, xF, 0, -1, 1.2, true)));
      coroarTorreQuadrada(-meiaLargura, meiaLargura, FACE_EXT - 1, xF, H);
   }

   // ============================================================================
   // 4) PORTARIA (norte) + PORTA PRINCIPAL ANIMADA (grade que sobe)
   // ============================================================================
   function construirPortaria() {
      // A portaria é formada por TRÊS retângulos, como no castelo real:
      // as duas torres laterais e um bloco central do MESMO TAMANHO delas,
      // porém recuado (mais para dentro), passando através da muralha.
      const Htorres  = 35;   // altura das três partes da portaria
      const recuo    = 4;    // quanto o bloco central fica recuado (para dentro)
      const zFrente = -49, zFundo = -41;
      const L = PORTAO.meiaLargura;   // 4

      // Duas torres retangulares ladeando a passagem, cada uma com duas
      // seteiras (CSG) na fachada frontal
      const ySetPortaria = [9, 20];
      blocoCSG(L, L + 8, 0, Htorres, zFrente, zFundo, matPedraEsc,              // torre leste
               ySetPortaria.map(y => seteira(L + 4, y, zFrente, 0, 1, 1.2, true)));
      blocoCSG(-L - 8, -L, 0, Htorres, zFrente, zFundo, matPedraEsc,            // torre oeste
               ySetPortaria.map(y => seteira(-L - 4, y, zFrente, 0, 1, 1.2, true)));
      coroarTorreQuadrada(L, L + 8, zFrente, zFundo, Htorres);
      coroarTorreQuadrada(-L - 8, -L, zFrente, zFundo, Htorres);

      // ---------------------------------------------------------------------
      // PÓRTICO (CSG)
      // Bloco central: mesmo tamanho das torres, só que recuado em Z (passa
      // através da muralha, saindo um pouco do outro lado). Agora ele desce até
      // o chão e o TÚNEL de entrada é recortado nele com um arco (base reta e
      // topo arredondado), como no castelo de referência. Usa matPedra (cor da
      // muralha), reforçando visualmente que é parte da própria parede.
      // ---------------------------------------------------------------------
      const zC0 = zFrente + recuo, zC1 = zFundo + recuo; // -45 .. -37
      const ARCO = { largura: 6, alturaReta: 6 };         // topo do arco em y = 9
      const tunel = arcoCSG(0, -0.5, (zC0 + zC1) / 2, 0, ARCO.largura,
                            ARCO.alturaReta + 0.5, (zC1 - zC0) + 2, 32);
      const janela = seteira(0, 26, zC0, 0, 1, 1.2, true); // janela alta sobre a entrada
      blocoCSG(-L, L, 0, Htorres, zC0, zC1, matPedra, [tunel, janela], false);
      coroarTorreQuadrada(-L, L, zC0, zC1, Htorres);

      // Colisão do pórtico: dois pilares + a parte acima do arco
      const meioArco = ARCO.largura / 2;
      colisor(-L, -meioArco, 0, Htorres, zC0, zC1);
      colisor(meioArco, L, 0, Htorres, zC0, zC1);
      colisor(-meioArco, meioArco, ARCO.alturaReta + meioArco, Htorres, zC0, zC1);

      // Arquivolta: moldura saliente em volta do arco (arco maior - arco menor)
      const arcoExt = arcoCSG(0, 0, zC0 - 0.25, 0, ARCO.largura + 1.2, ARCO.alturaReta, 0.6, 32);
      const arcoInt = arcoCSG(0, -0.5, zC0 - 0.25, 0, ARCO.largura, ARCO.alturaReta + 0.5, 2, 32);
      malhaCSG(arcoExt.subtract(arcoInt), [], matPedraEsc);

      // Paredes de fechamento do túnel de entrada, do lado interno (pátio):
      // duas laterais + verga por cima, no mesmo padrão da muralha norte
      // (a passagem termina aqui, com o piso do caminho de ronda por cima).
      bloco(4, 7, 0, PORTAO.altura + 0.6, zFundo, zFundo + 8, matPedra);   // lateral leste
      bloco(-7, -4, 0, PORTAO.altura + 0.6, zFundo, zFundo + 8, matPedra); // lateral oeste
      // verga só sobre o vão (x de -4 a 4) e só onde o pórtico não está (z a partir
      // de zC1): antes ia de -7 a 7 e entrava nas laterais e no pórtico, deixando
      // faces coplanares sobrepostas (a parede "tremia")
      bloco(-4, 4, PORTAO.altura, PORTAO.altura + 0.6, zC1, zFundo + 8, matPedra); // verga

      // ---------------------------------------------------------------------
      // PORTA 1: grade (portcullis) que DESLIZA PARA CIMA
      // ---------------------------------------------------------------------
      const grade = new THREE.Group();
      grade.position.set(0, 0, zFrente + 3); // dentro do túnel de entrada
      castelo.add(grade);

      const barra = 0.22;
      // Barras verticais (9 barras simétricas, de -3.6 a 3.6)
      const geoBarraV = geometriaBox(barra, PORTAO.altura, barra);
      for (let x = -3.6; x <= 3.6 + 1e-6; x += 0.9) {
         const g = new THREE.Mesh(geoBarraV, matFerro);
         g.position.set(x, PORTAO.altura / 2, 0);
         grade.add(g);
      }
      // Barras horizontais
      const geoBarraH = geometriaBox(2 * L - 0.4, barra, barra * 0.8);
      for (let y = 0.6; y <= PORTAO.altura - 0.3; y += 1.5) {
         const g = new THREE.Mesh(geoBarraH, matFerro);
         g.position.set(0, y, 0);
         grade.add(g);
      }
      

      const portaPrincipal = new AnimatedDoor({
         nome: "Portão principal",
         // A grade sobe (translação em Y) até sumir dentro da portaria
         trilhas: [{ obj: grade, propriedade: 'posY', de: 0, para: PORTAO.altura + 0.4 }],
         // ponto/distância são posições em MUNDO: como a grade é filha do grupo
         // "castelo" (escalado por ESCALA), o gatilho precisa da mesma escala.
         ponto: new THREE.Vector3(0, 2, zFrente + 3).multiplyScalar(ESCALA),
         distancia: 14 * ESCALA,
         velocidade: 0.7,
         // A grade só deixa de bloquear quando já subiu quase todo o curso
         limiarColisao: 0.85
      });
      // Enquanto fechada, a grade bloqueia a passagem (colisor dinâmico)
      collision.addBox(grade, { dynamic: true, isActive: () => !portaPrincipal.aberta });
      doors.push(portaPrincipal);
   }

   // ============================================================================
   // 5) CONSTRUÇÃO INTERNA A - ALOJAMENTOS (oeste do pátio)
   //    Salão vazado + terraço superior + escada externa + porta animada.
   // ============================================================================
   function construirAlojamentos() {
      const x0 = -34, x1 = -16, z0 = -12, z1 = 12;
      const H  = 9, esp = 1;             // altura e espessura das paredes
      const lajeTopo = H + 0.6;          // piso do terraço

      // A escada é calculada ANTES do parapeito: assim a abertura por onde
      // ela chega no terraço nasce sempre no lugar certo, mesmo que o
      // degrau-alvo (DEGRAU.espelhoAlvo) mude depois.
      //   - 'degraus'/'espelho' seguem o degrau-alvo do castelo (subida segura);
      //   - 'piso' (profundidade) é calculado para a escada terminar em
      //     'chegada', a 'buffer' unidades da parede leste (onde fica a porta),
      //     deixando essa margem de parapeito sólido entre a abertura e o canto.
      const degrausAlojamentos = contarDegraus(lajeTopo);
      const buffer      = 2;
      const chegadaAlojamentos = x1 - buffer;
      const pisoAlojamentos    = (chegadaAlojamentos - x0) / degrausAlojamentos;

      // Paredes (a face leste tem o vão da porta)
      bloco(x0, x0 + esp, 0, H, z0, z1, matPredio);          // oeste
      bloco(x0, x1, 0, H, z0, z0 + esp, matPredio);          // norte
      bloco(x0, x1, 0, H, z1 - esp, z1, matPredio);          // sul
      paredeComVao('x', x1 - esp, x1, 0, H, z0, z1, -2, 2, 6, matPredio); // leste + vão

      // Laje do terraço
      bloco(x0, x1, H, lajeTopo, z0, z1, matPredio);
      // T3: piso interno de tábuas (decorativo: o chão de colisão é a ilha)
      bloco(x0 + esp, x1 - esp, 0, 0.04, z0 + esp, z1 - esp, matAssoalho, false);

      // Parapeito do terraço. A fileira norte só cobre até a abertura onde a
      // escada externa chega (calculada acima) - dali até o canto (x1) fica
      // livre para o jogador entrar no terraço.
      const p = 0.6, ph = 1.0;
      const aberturaAlojamentos = chegadaAlojamentos - 4;
      fileiraDeMerloes('x', z0, z0 + p, x0, aberturaAlojamentos, lajeTopo, lajeTopo + ph, matAmeia);
      fileiraDeMerloes('x', z1 - p, z1, x0, x1, lajeTopo, lajeTopo + ph, matAmeia);
      fileiraDeMerloes('z', x0, x0 + p, z0 + p, z1 - p, lajeTopo, lajeTopo + ph, matAmeia);
      fileiraDeMerloes('z', x1 - p, x1, z0 + p, z1 - p, lajeTopo, lajeTopo + ph, matAmeia);

      // Janelas na fachada leste (decorativas)
      for (const z of [-8, -5, 5, 8]) {
         bloco(x1 - 0.1, x1 + 0.12, 3.5, 6.0, z - 0.6, z + 0.6, matVao, false);
      }

      // Escada externa ao norte: sobe no sentido +X até o nível do terraço,
      // terminando exatamente na abertura do parapeito calculada acima.

      const paramEscadaAlojamento = {
         eixo: 'x', inicio: x0, sentido: +1, lat0: -15.5, lat1: -12,
         baseY: 0, degraus: degrausAlojamentos, espelho: lajeTopo / degrausAlojamentos,
         piso: pisoAlojamentos, mureta: 1.0, muretas: [true, false]
      };
      escada(paramEscadaAlojamento);
      rampaInvisivel(paramEscadaAlojamento);

      // Mobiliário simples no interior (caixotes)
      bloco(-32, -30, 0, 1.2, -9, -7, matCaixote);
      bloco(-32, -30.4, 1.2, 2.4, -8.6, -7.4, matCaixote);
      bloco(-31, -29, 0, 1.2, 6, 8, matCaixote);

      // ---------------------------------------------------------------------
      // PORTA 2: duas folhas de madeira que GIRAM para dentro
      // As dobradiças ficam recuadas meia espessura em relação à borda do vão,
      // de modo que a folha aberta encoste na ombreira sem penetrá-la.
      // ---------------------------------------------------------------------
      const xPorta = x1 - esp / 2;
      const eF     = 0.25;              // espessura da folha
      const folhaA = criarFolhaDePorta(xPorta, -2 + eF / 2, 2 - eF / 2, 6, eF, matMadeira, +1);
      const folhaB = criarFolhaDePorta(xPorta,  2 - eF / 2, 2 - eF / 2, 6, eF, matMadeira, -1);

      const portaAlojamentos = new AnimatedDoor({
         nome: "Porta dos alojamentos",
         trilhas: [
            { obj: folhaA.pivo, propriedade: 'rotY', de: 0, para: -Math.PI / 2 },
            { obj: folhaB.pivo, propriedade: 'rotY', de: 0, para:  Math.PI / 2 }
         ],
         ponto: new THREE.Vector3(xPorta, 1, 0).multiplyScalar(ESCALA),
         distancia: 7 * ESCALA,
         velocidade: 1.4
      });
      collision.addBox(folhaA.mesh, { dynamic: true, isActive: () => !portaAlojamentos.aberta });
      collision.addBox(folhaB.mesh, { dynamic: true, isActive: () => !portaAlojamentos.aberta });
      doors.push(portaAlojamentos);
   }

   // ============================================================================
   // 6) CONSTRUÇÃO INTERNA B - TORRE DE MENAGEM (leste do pátio)
   // ============================================================================
   function construirTorreDeMenagem() {
      const x0 = 14, x1 = 34, z0 = -10, z1 = 10;
      const H = 12, esp = 1.2;
      const lajeTopo = H + 0.6;

      // A escada é calculada ANTES do parapeito (mesma ideia da função
      // construirAlojamentos()): 'piso' é ajustado para ela terminar em
      // 'chegada', a 'buffer' unidades da parede oeste (onde fica a porta).
      const degrausMenagem = contarDegraus(lajeTopo);
      const buffer         = 2;
      const chegadaMenagem = x0 + buffer;
      const pisoMenagem     = (x1 - chegadaMenagem) / degrausMenagem;

      bloco(x1 - esp, x1, 0, H, z0, z1, matPredio);   // leste
      bloco(x0, x1, 0, H, z0, z0 + esp, matPredio);   // norte
      bloco(x0, x1, 0, H, z1 - esp, z1, matPredio);   // sul
      paredeComVao('x', x0, x0 + esp, 0, H, z0, z1, -2, 2, 6, matPredio); // oeste + vão

      // Laje do terraço e ameias em volta. A fileira sul só cobre a partir da
      // abertura onde a escada externa chega (calculada acima) até o canto leste.
      bloco(x0, x1, H, lajeTopo, z0, z1, matPredio);
      // T3: piso interno de lajes de pedra (decorativo: o chão de colisão é a ilha)
      bloco(x0 + esp, x1 - esp, 0, 0.04, z0 + esp, z1 - esp, matCalcada, false);
      const e = 0.7, ay = lajeTopo + MERLAO.altura;
      const aberturaMenagem = chegadaMenagem + 4;
      fileiraDeMerloes('x', z0, z0 + e, x0, x1, lajeTopo, ay, matAmeia);
      fileiraDeMerloes('x', z1 - e, z1, aberturaMenagem, x1, lajeTopo, ay, matAmeia);
      fileiraDeMerloes('z', x0, x0 + e, z0 + e, z1 - e, lajeTopo, ay, matAmeia);
      fileiraDeMerloes('z', x1 - e, x1, z0 + e, z1 - e, lajeTopo, ay, matAmeia);

      // Janelas decorativas
      for (const z of [-3, 0, 3]) {
         bloco(x0 - 0.12, x0 + 0.1, 7.5, 10.0, z - 0.6, z + 0.6, matVao, false);
      }

      // Escada externa ao sul: sobe no sentido -X até o terraço, terminando
      // exatamente na abertura do parapeito calculada acima.
      // (mureta apenas no lado externo, lat1)

      const paramEscadaMenagem = {
         eixo: 'x', inicio: x1, sentido: -1, lat0: 10, lat1: 13,
         baseY: 0, degraus: degrausMenagem, espelho: lajeTopo / degrausMenagem,
         piso: pisoMenagem, mureta: 1.0, muretas: [false, true]
      };
      escada(paramEscadaMenagem);
      rampaInvisivel(paramEscadaMenagem);

      // ---------------------------------------------------------------------
      // PORTA 3: folha única de madeira que GIRA para dentro
      // ---------------------------------------------------------------------
      const xPorta = x0 + esp / 2;
      const eF     = 0.3;               // espessura da folha
      const folha  = criarFolhaDePorta(xPorta, -2 + eF / 2, 4 - eF / 2, 6, eF, matMadeira, +1);

      const portaMenagem = new AnimatedDoor({
         nome: "Porta da torre de menagem",
         trilhas: [{ obj: folha.pivo, propriedade: 'rotY', de: 0, para: Math.PI / 2 }],
         // ponto/distância são posições em MUNDO: como a folha é filha do grupo
         // "castelo" (escalado por ESCALA), o gatilho precisa da mesma escala -
         // senão ele fica deslocado da porta real (abre cedo demais e, pior,
         // não é mais alcançável de dentro para reabrir na saída).
         ponto: new THREE.Vector3(xPorta, 1.5, 0).multiplyScalar(ESCALA),
         distancia: 7 * ESCALA,
         velocidade: 1.2
      });
      collision.addBox(folha.mesh, { dynamic: true, isActive: () => !portaMenagem.aberta });
      doors.push(portaMenagem);
   }

   /**
    * Cria uma folha de porta com dobradiça.
    * O pivô (THREE.Group) fica na dobradiça e a folha é deslocada meia largura,
    * de modo que girar o pivô em Y gira a porta em torno da dobradiça.
    *
    * @param {number} x      posição da porta no eixo X (parede perpendicular a X)
    * @param {number} zHinge posição da dobradiça em Z
    * @param {number} larg   largura da folha
    * @param {number} alt    altura da folha
    * @param {number} esp    espessura da folha
    * @param {number} sentido +1 se a folha se estende para +Z, -1 para -Z
    */
   function criarFolhaDePorta(x, zHinge, larg, alt, esp, material, sentido) {
      const pivo = new THREE.Group();
      pivo.position.set(x, 0, zHinge);
      castelo.add(pivo);

      const mesh = new THREE.Mesh(geometriaBox(esp, alt, larg), material);
      mesh.position.set(0, alt / 2, sentido * larg / 2);
      pivo.add(mesh);

      // Travessas de reforço (detalhe da porta de madeira)
      const geoTravessa = geometriaBox(esp * 1.6, 0.25, larg * 0.9);
      for (const h of [alt * 0.25, alt * 0.75]) {
         const t = new THREE.Mesh(geoTravessa, matFerro);
         t.position.set(0, h, sentido * larg / 2);
         pivo.add(t);
      }
      return { pivo, mesh };
   }

   // ============================================================================
   // 7) DETALHES DO PÁTIO (poço, barris, calçada)
   // ============================================================================
   function construirPatio() {
      // Calçada ligando o portão às duas construções. Ela é interrompida na
      // praça circular da escotilha do portal (ver interior.js).
      const raioPraca = 8;
      bloco(-3, 3, 0, 0.15, -38, ESCOTILHA.z - raioPraca + 0.5, matCalcada, false);
      bloco(-3, 3, 0, 0.15, ESCOTILHA.z + raioPraca - 0.5, 38, matCalcada, false);
      // Trecho leste-oeste dividido em dois: sem sobrepor o trecho norte-sul no
      // cruzamento (duas faces coplanares no mesmo lugar = z-fighting)
      bloco(-16, -3, 0, 0.15, -3, 3, matCalcada, false);
      bloco(  3, 14, 0, 0.15, -3, 3, matCalcada, false);

      // Poço no centro-sul do pátio
      construirPoco();

      // Barris encostados na muralha oeste, no trecho SUL do beco.
      // O trecho norte do beco (z de -15.5 a -12) precisa ficar livre: é por ele
      // que se chega ao pé da escada externa dos alojamentos.
      for (let i = 0; i < 4; i++) {
         cilindro(0.7, 1.5, -35.5, 0, 2 + i * 2.2, matMadeira, true, 14);
      }
      // Caixotes perto da torre de menagem
      bloco(8, 10, 0, 1.6, 14, 16, matCaixote);
      bloco(10, 11.6, 0, 1.2, 14.4, 16, matCaixote);
   }
   /** Poço com brocal de pedra, tampo escuro (efeito de buraco), guarda-mão de madeira e telhado. */
   function construirPoco(){
      // Brocal do poço: cilindro maciço de pedra (raio 2.4) que forma o aro visível.
      cilindro(2.4, 1.3, 0, 0, 34, matPedraEsc);
      // Tampo escuro por cima, mais estreito (raio 2.0) e raso (0.2): não é um
      // buraco real, é só a cor escura simulando o interior/sombra do poço.
      // Decorativo (não colide), senão o jogador ficaria "preso" andando por cima.
      cilindro(2.0, 0.2, 0, 1.3, 34, matVao, false);
      // Guarda-mão de madeira nas laterais (norte/sul), apoiado no brocal
      bloco(-2.5, -1.9, 1.3, 4.2, 33.4, 34.6, matMadeira);
      bloco( 1.9,  2.5, 1.3, 4.2, 33.4, 34.6, matMadeira);
      // Telhado do poço (decorativo, não colide)
      bloco(-2.8,  2.8, 4.2, 5.0, 32.6, 35.4, matTelhado, false);
   }

   // ============================================================================
   // 8) ILHA DO CASTELO, ÁGUA E ACESSO EXTERNO (T2)
   //
   //    Como no castelo de referência (Bodiam), a entrada principal leva a uma
   //    ponte reta até uma pequena ilha OCTOGONAL, de onde um passadiço vira para
   //    o oeste até a margem. Tudo fica acima do plano base (água):
   //      ilha do castelo  -> topo em y = 0     (gramado)
   //      acesso           -> topo em y = -0.2  (gramado, ligeiramente mais baixo)
   //      trilha           -> topo em y = -0.08 (areia, sobre o gramado do acesso)
   // ============================================================================

   function construcaoEntrada(){
      bloco(-6,  -4, -1, 10.0, -80, -75, matPedra);
      meiaLua(-6,  -4, 10, 12, -80, -75, matPedra);
   }
   function construirIlhaEAcesso() {
      // --- Água (T3: SHADER DE ÁGUA) -------------------------------------------------
      // Usa a classe Water do three.js (build/jsm/objects/Water.js), a mesma do
      // exemplo examples/exampleShaderWater.js. Em resumo, o shader:
      //   - renderiza a cena "espelhada" pelo plano da água em uma textura
      //     (reflexo do céu, do castelo e das árvores);
      //   - perturba as coordenadas dessa textura com um normal map de ondas
      //     (waternormals.jpg) que se desloca com o tempo -> ondulação;
      //   - mistura reflexo e cor da água pelo termo de Fresnel (olhando de cima
      //     vê-se a cor da água; olhando rasante, vê-se mais o reflexo);
      //   - adiciona o brilho especular do Sol/Lua (uniform sunDirection).
      // A água ocupa apenas a célula CENTRAL da matriz 3x3 do mundo.
      const normaisAgua = carregarTextura(TEX_REPO + 'NormalMapping/waternormals.jpg', 1, false);
      agua = new Water(new THREE.PlaneGeometry(2 * CELULA.meia, 2 * CELULA.meia), {
         textureWidth: 512,
         textureHeight: 512,
         waterNormals: normaisAgua,
         sunDirection: new THREE.Vector3(0.5, 0.8, 0.3).normalize(),
         sunColor: 0xffffff,
         waterColor: 0x1d4038,      // verde-escuro, como o fosso de Bodiam
         distortionScale: 2.5,
         fog: true
      });
      agua.material.uniforms.size.value = 0.6; // tamanho das ondas
      agua.rotation.x = -Math.PI / 2;
      agua.position.y = NIVEL_AGUA;
      agua.name = 'agua';
      castelo.add(agua);

      // --- Ilha do castelo, com o poço da escotilha recortado via CSG ------------
      // O colisor é a caixa inteira (o jogador anda sobre a escotilha fechada; o
      // poço aberto é bloqueado por um colisor próprio, ver interior.js).
      const E = ESCOTILHA;
      const poco = solidoCSG(geometriaCilindro(E.raio, E.profundidade + 0.2, 40),
                             E.x, -E.profundidade / 2 + 0.1, E.z);
      blocoCSG(ILHA.x0, ILHA.x1, ILHA.yBase, 0, ILHA.z0, ILHA.z1, matGrama, [poco]);

      // Trilha de areia da entrada do castelo até a ponte
      bloco(-3.5, 3.5, 0, 0.1, ILHA.z0, -49, matAreia, false);

      // --- Acesso ----------------------------------------------------------------
      const yT = ACESSO.yTopo, yA = ACESSO.yAreia, yB = ILHA.yBase;
      const oct = { x: 0, z: -100, raio: 17 };               // ilha octogonal
      const apotema = oct.raio * Math.cos(Math.PI / 8);      // distância centro -> lado
      const zPonte1 = oct.z + apotema;                       // aterro encosta no lado do octógono
      const xMargem = -150;                                  // começo da margem (terra firme)
      const zPass0 = oct.z - 6, zPass1 = oct.z + 6;          // largura do passadiço
      const W = ATERRO.meiaLargura;

      // Aterro da ilha do castelo até o octógono: corpo de pedra (muro de arrimo,
      // visível acima da água) com uma camada de grama por cima e a trilha de
      // areia no meio, como no modelo de referência
      bloco(-W, W, yB, yT - 0.35, zPonte1, ILHA.z0, matArrimo);
      bloco(-W, W, yT - 0.35, yT, zPonte1, ILHA.z0, matGramaAc);
      bloco(-3.5, 3.5, yT, yA, zPonte1, ILHA.z0, matAreia, false);

      // Construção feia na entrada
      construcaoEntrada()

      // Octógono: CylinderGeometry de 8 lados, girado 22,5° para ficar com um lado
      // virado para a ponte. O colisor é um cilindro com o raio EXTERNO (até os
      // vértices): com o raio do lado (apótema) sobrariam faixas do octógono sem
      // chão de colisão perto das saídas, por onde o jogador cairia na água. O
      // excesso fora do octógono não é alcançável, pois o anel de barreiras
      // (abaixo) fica por dentro dele.
      const octo = new THREE.Mesh(uvCilindro(new THREE.CylinderGeometry(oct.raio, oct.raio, yT - yB, 8), oct.raio), matGramaAc);
      octo.position.set(oct.x, (yT + yB) / 2, oct.z);
      octo.rotation.y = Math.PI / 8;
      castelo.add(octo);
      collision.addCylinder(octo, oct.raio * ESCALA);
      const octoAreia = new THREE.Mesh(uvCilindro(new THREE.CylinderGeometry(12, 12, yA - yT, 8), 12), matAreia);
      octoAreia.position.set(oct.x, (yT + yA) / 2, oct.z);
      octoAreia.rotation.y = Math.PI / 8;
      castelo.add(octoAreia);

      // Passadiço do octógono até a margem oeste
      bloco(xMargem, oct.x - apotema + 1, yB, yT, zPass0, zPass1, matGramaAc);

      // --- T3: PLANO BASE (as 8 células em volta da célula central) -----------------
      // Quatro faixas de terra firme (gramado) emolduram a água. O topo fica na
      // mesma altura do acesso (yT) e a base abaixo do nível da água.
      const C = CELULA.meia, W3 = MUNDO.meia;
      bloco(-W3, W3, yB, yT, -W3, -C, matGramaAc); // norte (3 células)
      bloco(-W3, W3, yB, yT,  C,  W3, matGramaAc); // sul   (3 células)
      bloco(-W3, -C, yB, yT, -C,  C,  matGramaAc); // oeste (1 célula)
      bloco( C,  W3, yB, yT, -C,  C,  matGramaAc); // leste (1 célula)

      // --- T3: CAMINHO EXTERNO (trilha de areia) ---------------------------------------
      // Saída: do passadiço até a borda oeste do mundo
      // Termina exatamente na borda oeste do octógono de areia (apótema do octógono
      // de raio 12): antes ia até x = -8 e ficava COPLANAR com ele (z-fighting).
      const CE = CAMINHO_EXTERNO, mL = CE.largura / 2;
      const zS0 = CE.zSaida - 3.5, zS1 = CE.zSaida + 3.5;
      bloco(-W3, oct.x - 12 * Math.cos(Math.PI / 8), yT, yA, zS0, zS1, matAreia, false);
      // Anel em volta da água (quatro trechos retos). O trecho OESTE é cortado onde
      // a trilha de saída o cruza, para as duas não ficarem sobrepostas no mesmo plano.
      const A = CE.anel;
      bloco(-A - mL, A + mL, yT, yA, -A - mL, -A + mL, matAreia, false); // norte
      bloco(-A - mL, A + mL, yT, yA,  A - mL,  A + mL, matAreia, false); // sul
      bloco(-A - mL, -A + mL, yT, yA, -A + mL, zS0,    matAreia, false); // oeste (norte da saída)
      bloco(-A - mL, -A + mL, yT, yA, zS1,     A - mL, matAreia, false); // oeste (sul da saída)
      bloco( A - mL,  A + mL, yT, yA, -A + mL, A - mL, matAreia, false); // leste

      // --- Barreiras invisíveis na beira d'água -----------------------------------
      // Ilha do castelo (aberta só onde o aterro chega)
      barreira(ILHA.x0, -W, ILHA.z0, ILHA.z0 + 0.6, 0);
      barreira(W, ILHA.x1, ILHA.z0, ILHA.z0 + 0.6, 0);
      barreira(ILHA.x0, ILHA.x1, ILHA.z1 - 0.6, ILHA.z1, 0);
      barreira(ILHA.x0, ILHA.x0 + 0.6, ILHA.z0, ILHA.z1, 0);
      barreira(ILHA.x1 - 0.6, ILHA.x1, ILHA.z0, ILHA.z1, 0);
      // Contorno do octógono (anel de pequenas caixas), aberto para a ponte (+z)
      // e para o passadiço (-x). A quantidade de caixas depende do perímetro:
      // com espaçamento de 0.8 e caixas de 0.9 elas se sobrepõem, então não
      // sobra vão por onde o jogador (diâmetro 1.0 de mundo) possa passar.
      const rAnel = apotema - 0.5;
      const nAnel = Math.ceil((2 * Math.PI * rAnel) / 0.8);

      // Laterais do aterro: entram um pouco no octógono, até encontrar o anel
      // acima (senão sobra um vão no canto entre o aterro e o octógono)
      const zFimAterro = oct.z + Math.sqrt(rAnel * rAnel - (W + 1) * (W + 1)) - 0.5;
      barreira(-W, -W + 0.6, zFimAterro, ILHA.z0, yT);
      barreira(W - 0.6, W, zFimAterro, ILHA.z0, yT);
      for (let i = 0; i < nAnel; i++) {
         const ang = (i / nAnel) * Math.PI * 2;
         const bx = Math.cos(ang) * rAnel, bz = Math.sin(ang) * rAnel;
         // As saídas são um pouco MAIS ESTREITAS que o aterro/passadiço: assim as
         // caixas das pontas cruzam as barreiras laterais deles e fecham os cantos.
         if (bz > 0 && Math.abs(bx) < W - 0.3) continue;    // saída para o aterro
         if (bx < 0 && Math.abs(bz) < 6 - 0.4) continue;    // saída para o passadiço
         barreira(oct.x + bx - 0.45, oct.x + bx + 0.45, oct.z + bz - 0.45, oct.z + bz + 0.45, yT);
      }
      // Laterais do passadiço
      barreira(xMargem, oct.x - apotema + 1.5, zPass0, zPass0 + 0.6, yT);
      barreira(xMargem, oct.x - apotema + 1.5, zPass1 - 0.6, zPass1, yT);
      // Beira da água no plano base (contorno da célula central), aberta onde o
      // passadiço chega na margem oeste
      barreira(-C - 0.6, C + 0.6, -C - 0.6, -C, yT);       // norte
      barreira(-C - 0.6, C + 0.6,  C, C + 0.6, yT);        // sul
      barreira( C, C + 0.6, -C, C, yT);                    // leste
      barreira(-C - 0.6, -C, -C, zPass0, yT);              // oeste (antes do passadiço)
      barreira(-C - 0.6, -C, zPass1, C, yT);               // oeste (depois do passadiço)
      // Limites do mundo (bordas da matriz 3x3)
      barreira(-W3, -W3 + 0.6, -W3, W3, yT);
      barreira( W3 - 0.6, W3, -W3, W3, yT);
      barreira(-W3, W3, -W3, -W3 + 0.6, yT);
      barreira(-W3, W3,  W3 - 0.6, W3, yT);
   }

   // ============================================================================
   // 9) OTIMIZAÇÃO (T3): JUNTA AS MALHAS ESTÁTICAS POR MATERIAL
   //
   //    O castelo tem milhares de peças (merlões, degraus, blocos...). Cada malha é
   //    uma chamada de desenho, e no T3 a cena é desenhada mais vezes por quadro
   //    (mapa de sombras + REFLEXO DA ÁGUA + câmera). Por isso, depois de montado,
   //    as peças ESTÁTICAS e visíveis que usam o mesmo material são fundidas em
   //    uma única geometria (BufferGeometryUtils.mergeGeometries), com a
   //    transformação de cada peça "assada" nos vértices.
   //    Os colisores não mudam: eles já foram calculados peça a peça quando cada
   //    malha foi criada (e as portas, que se movem, ficam de fora: estão dentro
   //    de grupos/pivôs, não são filhas diretas do grupo do castelo).
   // ============================================================================
   function juntarMalhasEstaticas() {
      castelo.updateMatrixWorld(true);
      const porMaterial = new Map();
      for (const filho of [...castelo.children]) {
         // Malhas INVISÍVEIS (colisores, micro-degraus das rampas, barreiras): a
         // caixa de colisão já foi calculada quando foram criadas, então elas saem
         // da cena. Eram centenas de objetos percorridos à toa em cada uma das
         // renderizações do quadro (câmera, sombra e reflexo da água).
         if (filho.isMesh && !filho.visible) { castelo.remove(filho); continue; }
         if (!filho.isMesh || filho === agua || Array.isArray(filho.material)) continue;
         let geo = filho.geometry.index ? filho.geometry.toNonIndexed() : filho.geometry.clone();
         // só os atributos comuns a todas as geometrias (CSG traz também 'color')
         for (const nome of Object.keys(geo.attributes)) {
            if (!['position', 'normal', 'uv'].includes(nome)) geo.deleteAttribute(nome);
         }
         geo.applyMatrix4(filho.matrix); // transformação da peça dentro do castelo
         // UVs de caixa recalculadas com a posição da peça NO CASTELO (e não mais
         // em relação ao centro de cada peça). Antes, duas peças encostadas no
         // mesmo plano tinham a textura deslocada uma em relação à outra; onde
         // elas se sobrepunham, o z-fighting alternava entre as duas texturas e a
         // parede parecia "tremer e mudar" conforme o jogador andava. Agora a
         // textura é contínua: peças vizinhas/sobrepostas mostram a mesma imagem.
         if (filho.geometry.userData.uvCaixa) uvCaixa(geo);
         if (!porMaterial.has(filho.material)) porMaterial.set(filho.material, []);
         porMaterial.get(filho.material).push(geo);
         castelo.remove(filho);
      }
      for (const [material, geos] of porMaterial) {
         const malha = new THREE.Mesh(mergeGeometries(geos), material);
         castelo.add(malha);
         geos.forEach(g => g.dispose());
      }
   }

   // ----------------------------------------------------------------------------
   // Executa a construção na ordem em que o castelo é montado
   // ----------------------------------------------------------------------------
   construirIlhaEAcesso();
   construirMuralhas();
   construirTorresDeCanto();
   construirTorresIntermediarias();
   construirPortaria();
   construirAlojamentos();
   construirTorreDeMenagem();
   construirPatio();
   juntarMalhasEstaticas();

   // ----------------------------------------------------------------------------
   // Interface pública do módulo
   // ----------------------------------------------------------------------------
   return {
      group: castelo,
      doors: doors,
      agua: agua,
      /**
       * Atualiza as animações das portas.
       * @param {number} delta tempo do quadro
       * @param {THREE.Vector3} posJogador posição do jogador (dispara a abertura)
       */
      update: function (delta, posJogador) {
         for (let i = 0; i < doors.length; i++) doors[i].update(delta, posJogador);
         // Animação da água: o tempo desloca o normal map das ondas
         agua.material.uniforms.time.value += delta * 0.8;
      }
   };
}

// =====================================================================================
// PORTA ANIMADA
// =====================================================================================
/**
 * Porta que abre/fecha automaticamente conforme a proximidade do jogador.
 *
 * O estado de abertura é um valor t em [0,1] que avança a uma velocidade constante.
 * Antes de ser aplicado, t passa por um smoothstep, o que dá aceleração e
 * desaceleração suaves ao movimento (a porta não "estala" no início nem no fim).
 *
 * Cada "trilha" descreve o que animar:
 *   { obj, propriedade: 'rotY' | 'posY', de, para }
 */
export class AnimatedDoor {
   constructor({ nome, trilhas, ponto, distancia, velocidade = 1.2, limiarColisao = 0.3 }) {
      this.nome          = nome;
      this.trilhas       = trilhas;
      this.ponto         = ponto;          // ponto de referência para a distância
      this.distancia     = distancia;      // raio de acionamento
      this.velocidade    = velocidade;     // fração da abertura por segundo
      this.limiarColisao = limiarColisao;  // a partir de que ponto deixa de bloquear
      this.t             = 0;              // 0 = fechada, 1 = totalmente aberta
      this.aoAbrir       = null;           // T3: callback chamado ao começar a abrir
      this._aplicar();
   }

   /**
    * Indica se a porta já liberou a passagem (o colisor é desligado).
    * Portas de dobradiça liberam cedo (a folha sai do vão logo no início do giro);
    * a grade do portão principal só libera quando já subiu quase todo o curso.
    */
   get aberta() { return this.t > this.limiarColisao; }

   /**
    * @param {number} delta
    * @param {THREE.Vector3} posJogador
    */
   update(delta, posJogador) {
      const dist = posJogador.distanceTo(this.ponto);
      const alvo = (dist < this.distancia) ? 1 : 0;
      if (this.t === alvo) return;

      // T3: avisa quando a porta COMEÇA a abrir (usado para tocar o som da porta)
      if (alvo === 1 && this.t === 0 && this.aoAbrir) this.aoAbrir(this);

      const sentido = Math.sign(alvo - this.t);
      this.t = THREE.MathUtils.clamp(this.t + sentido * this.velocidade * delta, 0, 1);
      this._aplicar();
   }

   /** Aplica o estado atual (com suavização) em todas as trilhas. */
   _aplicar() {
      const s = this.t * this.t * (3 - 2 * this.t); // smoothstep
      for (let i = 0; i < this.trilhas.length; i++) {
         const tr = this.trilhas[i];
         const valor = THREE.MathUtils.lerp(tr.de, tr.para, s);
         if (tr.propriedade === 'rotY') tr.obj.rotation.y = valor;
         else                           tr.obj.position.y = valor;
      }
   }
}

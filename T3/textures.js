/**
 * =====================================================================================
 *  T3 - TEXTURAS, MATERIAIS E GERENCIADOR DE CARREGAMENTO
 * =====================================================================================
 *  Concentra:
 *
 *   1) O LoadingManager único do projeto: TODOS os assets (texturas, modelos OBJ/GLB
 *      e sons) são carregados por ele, então a tela de carregamento (index.html)
 *      mostra o progresso real do carregamento.
 *
 *   2) O carregamento das texturas (cada arquivo é carregado uma única vez, com
 *      RepeatWrapping e a repetição desejada).
 *
 *   3) A criação dos materiais texturizados: MeshLambertMaterial (o mesmo tipo usado
 *      no T2) com 'map' (cor) e 'normalMap' (normal mapping / bump).
 *
 *   4) A geração de coordenadas de textura (UV) "em unidades do castelo".
 *
 *  ---------------------------------------------------------------------------------
 *  POR QUE GERAR AS UVs?
 *  As geometrias padrão do three.js (BoxGeometry, CylinderGeometry...) têm UVs que
 *  vão de 0 a 1 em cada face, qualquer que seja o tamanho da face. Com uma textura
 *  de pedra, uma muralha de 80 unidades e um merlão de 1.8 unidades mostrariam a
 *  MESMA quantidade de pedras (esticadas na muralha e minúsculas no merlão).
 *
 *  Por isso as UVs são recalculadas a partir da POSIÇÃO de cada vértice (projeção
 *  "de caixa"): 1 unidade de UV = 1 unidade do castelo. A face é projetada no plano
 *  perpendicular ao eixo dominante da sua normal:
 *        normal ~ X  ->  uv = (z, y)
 *        normal ~ Y  ->  uv = (x, z)
 *        normal ~ Z  ->  uv = (x, y)
 *  Assim o tamanho das pedras é o mesmo em todas as peças, e o tamanho "real" de
 *  um ladrilho da textura é definido no material, por texture.repeat = 1 / tamanho.
 * =====================================================================================
 */

import * as THREE from 'three';

// -------------------------------------------------------------------------------------
// 1) GERENCIADOR DE CARREGAMENTO (compartilhado por todo o projeto)
// -------------------------------------------------------------------------------------
export const gerenciadorDeCarga = new THREE.LoadingManager();

// Caminhos: assets do próprio trabalho (T3/assets) e assets já disponibilizados no
// repositório da disciplina (../assets) - estes NÃO são copiados para a pasta.
export const TEX_LOCAL = './assets/textures/';
export const TEX_REPO  = '../assets/textures/';

const carregador = new THREE.TextureLoader(gerenciadorDeCarga);
const cache = new Map();

/**
 * Carrega uma textura (uma única vez por combinação arquivo + repetição).
 *
 * @param {string} caminho  caminho do arquivo
 * @param {number} tamanho  tamanho (em unidades de UV) de UM ladrilho da imagem.
 *                          Ex.: 4 -> a imagem se repete a cada 4 unidades do castelo.
 * @param {boolean} cor     true para mapas de COR (sRGB); false para normal maps
 *                          (dados lineares, não podem passar por correção de cor).
 */
export function carregarTextura(caminho, tamanho = 1, cor = true) {
   const chave = `${caminho}|${tamanho}|${cor}`;
   if (cache.has(chave)) return cache.get(chave);

   const tex = carregador.load(caminho);
   tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
   tex.repeat.set(1 / tamanho, 1 / tamanho);
   tex.anisotropy = 8;                     // nitidez em ângulos rasantes (chão, muralhas)
   if (cor) tex.colorSpace = THREE.SRGBColorSpace;
   cache.set(chave, tex);
   return tex;
}

/**
 * Cria um MeshLambertMaterial texturizado.
 *
 * @param {Object} p
 *   p.mapa        arquivo da textura de cor
 *   p.normal      arquivo do normal map (opcional)
 *   p.tamanho     tamanho do ladrilho, em unidades de UV (ver carregarTextura)
 *   p.cor         cor multiplicada pela textura (tingimento), padrão branco
 *   p.forcaNormal intensidade do relevo do normal map
 *   p.sobreposta  true = camada fina apoiada sobre outra superfície (trilhas, calçada):
 *                 usa polygonOffset para vencer sempre o teste de profundidade contra
 *                 o chão de baixo, evitando o "pisca-pisca" (z-fighting) à distância
 *   p.uvOriginal  true = a malha usa as UVs originais da geometria (0..1 por face),
 *                 ex.: caixotes, em que a imagem inteira deve aparecer em cada face
 *   p.extra       outras propriedades do material (emissive, side...)
 */
export function materialTexturizado(p) {
   const tamanho = p.tamanho ?? 1;
   const mat = new THREE.MeshLambertMaterial({
      color: p.cor ?? 0xffffff,
      map: carregarTextura(p.mapa, tamanho, true),
      ...(p.extra || {})
   });
   if (p.normal) {
      mat.normalMap = carregarTextura(p.normal, tamanho, false);
      const f = p.forcaNormal ?? 1.0;
      mat.normalScale.set(f, f);
   }
   if (p.sobreposta) {
      mat.polygonOffset = true;
      mat.polygonOffsetFactor = -1;
      mat.polygonOffsetUnits = -4;
   }
   mat.userData.uvOriginal = p.uvOriginal === true;
   return mat;
}

// -------------------------------------------------------------------------------------
// 2) BIBLIOTECA DE MATERIAIS DO PROJETO
//    Criados sob demanda (uma vez) e compartilhados entre os módulos.
// -------------------------------------------------------------------------------------
let biblioteca = null;

/**
 * Materiais texturizados usados no castelo, no interior e nas armas.
 * Os tamanhos estão em unidades do castelo (o castelo é escalado por ESCALA = 1.6;
 * o jogador tem 2.1 de altura de MUNDO, ~1.3 unidade do castelo).
 */
export function materiais() {
   if (biblioteca) return biblioteca;

   const pedraCastelo = (cor) => materialTexturizado({
      mapa: TEX_REPO + 'stonewall.jpg', normal: TEX_LOCAL + 'stonewall_normal.jpg',
      tamanho: 4.5, cor, forcaNormal: 1.2
   });

   biblioteca = {
      // --- Castelo (muralhas, torres, pórtico): arenito em blocos, como Bodiam ---
      pedra:       pedraCastelo("rgb(255,240,212)"),
      pedraEsc:    pedraCastelo("rgb(242,226,196)"),
      ameia:       pedraCastelo("rgb(252,236,206)"),
      ruina:       pedraCastelo("rgb(200,186,160)"),

      // --- Construções internas e escadas: pedra cinza mais rústica ---------------
      predio:      materialTexturizado({ mapa: TEX_REPO + 'stone.jpg', normal: TEX_LOCAL + 'stone_normal.jpg',
                                         tamanho: 5, cor: "rgb(235,228,215)", forcaNormal: 1.1 }),
      degrau:      materialTexturizado({ mapa: TEX_REPO + 'stone.jpg', normal: TEX_LOCAL + 'stone_normal.jpg',
                                         tamanho: 3, cor: "rgb(200,195,188)", forcaNormal: 1.0 }),
      arrimo:      materialTexturizado({ mapa: TEX_REPO + 'stone.jpg', normal: TEX_LOCAL + 'stone_normal.jpg',
                                         tamanho: 4, cor: "rgb(190,165,135)", forcaNormal: 1.2 }),

      // --- Madeira: portas, escotilha, barris, estrutura do poço -------------------
      madeira:     materialTexturizado({ mapa: TEX_REPO + 'wood.png', normal: TEX_LOCAL + 'wood_normal.jpg',
                                         tamanho: 2.5, cor: "rgb(165,120,85)", forcaNormal: 1.0 }),
      // assoalho de tábuas (piso dos alojamentos)
      assoalho:    materialTexturizado({ mapa: TEX_REPO + 'floorWood.jpg', normal: TEX_LOCAL + 'floorWood_normal.jpg',
                                         tamanho: 6, cor: "rgb(200,165,130)", forcaNormal: 0.8 }),
      // caixotes: a imagem do caixote inteira em cada face (UVs originais)
      caixote:     materialTexturizado({ mapa: TEX_REPO + 'crate.jpg', normal: TEX_LOCAL + 'crate_normal.jpg',
                                         tamanho: 1, uvOriginal: true }),
      // telhado do poço: tábuas
      telhado:     materialTexturizado({ mapa: TEX_REPO + 'teto.jpg', normal: TEX_LOCAL + 'teto_normal.jpg',
                                         tamanho: 3, cor: "rgb(170,95,70)", forcaNormal: 1.0 }),

      // --- Ferro (grade do portão, cintas): superfície metálica rugosa ------------
      ferro:       materialTexturizado({ mapa: TEX_REPO + 'darkcement.jpg', normal: TEX_LOCAL + 'darkcement_normal.jpg',
                                         tamanho: 1.5, cor: "rgb(105,105,115)", forcaNormal: 0.8 }),
      // aberturas escuras (fundo de seteiras, janelas, interior do poço)
      vao:         materialTexturizado({ mapa: TEX_REPO + 'darkcement.jpg', tamanho: 2, cor: "rgb(70,58,45)" }),

      // --- Chão -------------------------------------------------------------------
      grama:       materialTexturizado({ mapa: TEX_REPO + 'grass.jpg', tamanho: 10, cor: "rgb(215,235,200)" }),
      gramaAcesso: materialTexturizado({ mapa: TEX_REPO + 'grass.jpg', tamanho: 10, cor: "rgb(230,245,210)" }),
      areia:       materialTexturizado({ mapa: TEX_REPO + 'sand.jpg', tamanho: 6, cor: "rgb(245,230,200)",
                                         sobreposta: true }),
      // calçada do pátio: cascalho/pedriscos com normal map próprio do repositório
      calcada:     materialTexturizado({ mapa: TEX_REPO + 'Pebbles/Pebbles_002_COLOR.jpg',
                                         normal: TEX_REPO + 'Pebbles/Pebbles_002_NRM.jpg',
                                         tamanho: 3.5, cor: "rgb(225,220,210)", forcaNormal: 1.0,
                                         sobreposta: true })
   };
   return biblioteca;
}

// -------------------------------------------------------------------------------------
// 3) GERAÇÃO DE UVs EM UNIDADES DO CASTELO
// -------------------------------------------------------------------------------------

/**
 * Projeção "de caixa": recalcula as UVs de QUALQUER geometria a partir da posição
 * e da normal de cada vértice (ver explicação no topo do arquivo).
 * Funciona com geometrias indexadas (BoxGeometry) e não indexadas (CSG, Extrude).
 *
 * @param {THREE.BufferGeometry} geo
 * @returns {THREE.BufferGeometry} a própria geometria (com o atributo 'uv' novo)
 */
export function uvCaixa(geo) {
   if (!geo.attributes.normal) geo.computeVertexNormals();
   const pos = geo.attributes.position, nor = geo.attributes.normal;
   const uv = new Float32Array(pos.count * 2);

   for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i), y = pos.getY(i), z = pos.getZ(i);
      const ax = Math.abs(nor.getX(i)), ay = Math.abs(nor.getY(i)), az = Math.abs(nor.getZ(i));
      if (ax >= ay && ax >= az)      { uv[2 * i] = z; uv[2 * i + 1] = y; } // face voltada para X
      else if (ay >= ax && ay >= az) { uv[2 * i] = x; uv[2 * i + 1] = z; } // piso / teto
      else                           { uv[2 * i] = x; uv[2 * i + 1] = y; } // face voltada para Z
   }
   geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
   return geo;
}

/**
 * UVs para uma CylinderGeometry do three.js: na lateral, u = comprimento do arco
 * (fração da volta * 2πr, aproveitando a UV original que vai de 0 a 1 em volta)
 * e v = altura; nas tampas, projeção no plano XZ.
 * Assim a pedra/madeira tem o mesmo tamanho dos blocos retos, sem esticar.
 */
export function uvCilindro(geo, raio) {
   const pos = geo.attributes.position, nor = geo.attributes.normal, uvOrig = geo.attributes.uv;
   const uv = new Float32Array(pos.count * 2);
   const volta = 2 * Math.PI * raio;
   for (let i = 0; i < pos.count; i++) {
      if (Math.abs(nor.getY(i)) > 0.9) {           // tampas (topo e base)
         uv[2 * i] = pos.getX(i); uv[2 * i + 1] = pos.getZ(i);
      } else {                                     // lateral
         uv[2 * i] = uvOrig.getX(i) * volta; uv[2 * i + 1] = pos.getY(i);
      }
   }
   geo.setAttribute('uv', new THREE.BufferAttribute(uv, 2));
   return geo;
}

/**
 * UVs cilíndricas para malhas CSG de torres (geometria NÃO indexada, coordenadas
 * já no sistema do castelo). As faces verticais curvas usam o ângulo em volta do
 * eixo (cx, cz); faces planas (pisos, fundo das seteiras) usam a projeção de caixa.
 * Cada triângulo é tratado separadamente para corrigir a "emenda" do ângulo
 * (quando o triângulo cruza o ponto em que atan2 salta de +π para -π).
 */
export function uvCilindricoCSG(geo, cx, cz, raio) {
   uvCaixa(geo); // base: projeção de caixa (usada nas faces que não são curvas)
   const pos = geo.attributes.position, nor = geo.attributes.normal, uv = geo.attributes.uv;
   const periodo = 2 * Math.PI * raio;

   for (let t = 0; t < pos.count; t += 3) {
      // Só faces aproximadamente verticais e radiais (parede curva da torre)
      let radial = true;
      for (let k = 0; k < 3; k++) {
         const i = t + k;
         const dx = pos.getX(i) - cx, dz = pos.getZ(i) - cz;
         const d = Math.hypot(dx, dz) || 1;
         const alinh = Math.abs((nor.getX(i) * dx + nor.getZ(i) * dz) / d);
         if (Math.abs(nor.getY(i)) > 0.5 || alinh < 0.9) { radial = false; break; }
      }
      if (!radial) continue;

      const u = [0, 0, 0];
      for (let k = 0; k < 3; k++) {
         const i = t + k;
         u[k] = Math.atan2(pos.getZ(i) - cz, pos.getX(i) - cx) * raio;
      }
      // corrige a emenda: aproxima os três valores (diferença de meia volta)
      for (let k = 1; k < 3; k++) {
         if (u[k] - u[0] >  periodo / 2) u[k] -= periodo;
         if (u[k] - u[0] < -periodo / 2) u[k] += periodo;
      }
      for (let k = 0; k < 3; k++) uv.setXY(t + k, u[k], pos.getY(t + k));
   }
   uv.needsUpdate = true;
   return geo;
}

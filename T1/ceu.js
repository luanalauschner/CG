/**
 * =====================================================================================
 *  T3 - SKYSPHERES ANIMADAS (DIA E NOITE)
 * =====================================================================================
 *  Cada céu é uma ESFERA grande, vista por dentro (side: BackSide), com um
 *  ShaderMaterial próprio. A esfera acompanha a posição da câmera a cada quadro,
 *  então o jogador nunca chega perto da "parede" do céu (parece infinito).
 *
 *  Como o shader funciona (os dois céus seguem a mesma ideia):
 *
 *   VERTEX SHADER
 *     Passa para o fragment shader a DIREÇÃO do ponto da esfera (posição local
 *     normalizada). Cada pixel do céu é, portanto, "uma direção de olhar".
 *     A profundidade é forçada para o fundo (gl_Position.z = w), então o céu é
 *     desenhado atrás de tudo, independentemente do raio da esfera.
 *
 *   FRAGMENT SHADER
 *     1) GRADIENTE: mistura a cor do horizonte com a cor do zênite conforme a
 *        altura da direção (dir.y);
 *     2) SOL / LUA: um disco (e um halo) na direção do astro (uniform 'dirAstro',
 *        a mesma direção da luz principal de lighting.js);
 *     3) NUVENS: a direção é projetada em um "teto" plano (dir.xz / dir.y) e ali é
 *        calculado um ruído fractal (fbm = soma de várias oitavas de value noise).
 *        O deslocamento 'tempo * vento' faz as nuvens andarem -> ANIMAÇÃO;
 *     4) (noite) ESTRELAS: a esfera de direções é dividida em células; cada célula
 *        tem uma estrela com posição/brilho aleatórios (hash) e um piscar animado
 *        pelo tempo.
 *     O uniform 'tempo' é incrementado em update(delta).
 * =====================================================================================
 */

import * as THREE from 'three';

// -------------------------------------------------------------------------------------
// GLSL compartilhado: hash, value noise 2D e fbm
// -------------------------------------------------------------------------------------
const RUIDO_GLSL = /* glsl */`
   // número pseudo-aleatório em [0,1) a partir de um ponto 2D
   float hash12(vec2 p) {
      vec3 p3 = fract(vec3(p.xyx) * 0.1031);
      p3 += dot(p3, p3.yzx + 33.33);
      return fract((p3.x + p3.y) * p3.z);
   }
   // value noise: interpola (suavemente) valores aleatórios dos cantos da célula
   float ruido(vec2 p) {
      vec2 i = floor(p), f = fract(p);
      vec2 u = f * f * (3.0 - 2.0 * f);
      return mix(mix(hash12(i),                  hash12(i + vec2(1.0, 0.0)), u.x),
                 mix(hash12(i + vec2(0.0, 1.0)), hash12(i + vec2(1.0, 1.0)), u.x), u.y);
   }
   // fbm: soma de 5 oitavas (cada uma com o dobro da frequência e metade da amplitude)
   float fbm(vec2 p) {
      float v = 0.0, a = 0.5;
      for (int i = 0; i < 5; i++) { v += a * ruido(p); p *= 2.03; a *= 0.5; }
      return v;
   }
   // nuvens: ruído no "teto" plano, deslocado pelo vento ao longo do tempo
   float nuvens(vec3 dir, float tempo, vec2 vento, float cobertura) {
      if (dir.y <= 0.0) return 0.0;
      vec2 teto = dir.xz / (dir.y + 0.12) * 1.6;      // projeção no plano das nuvens
      float n = fbm(teto + tempo * vento);
      n += 0.35 * fbm(teto * 2.7 - tempo * vento * 1.7); // camada fina, mais rápida
      float c = smoothstep(cobertura, cobertura + 0.35, n * 0.8);
      return c * smoothstep(0.0, 0.18, dir.y);       // somem perto do horizonte
   }
`;

const VERTEX = /* glsl */`
   varying vec3 vDir;
   void main() {
      vDir = normalize(position);
      vec4 p = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      gl_Position = p.xyww;   // z = w -> profundidade máxima (o céu fica atrás de tudo)
   }
`;

// -------------------------------------------------------------------------------------
// CÉU DE DIA
// -------------------------------------------------------------------------------------
const FRAG_DIA = /* glsl */`
   uniform float tempo;
   uniform vec3  dirAstro;      // direção do Sol
   uniform vec3  corZenite;
   uniform vec3  corHorizonte;
   varying vec3 vDir;
   ${RUIDO_GLSL}
   void main() {
      vec3 dir = normalize(vDir);
      float h = max(dir.y, 0.0);

      // 1) gradiente horizonte -> zênite (abaixo do horizonte, cor do horizonte)
      vec3 cor = mix(corHorizonte, corZenite, pow(h, 0.55));

      // 2) Sol: disco + halo (quanto mais alinhado com o Sol, mais claro)
      float alinh = max(dot(dir, normalize(dirAstro)), 0.0);
      cor += vec3(1.0, 0.85, 0.6) * pow(alinh, 12.0) * 0.35;           // halo largo
      cor += vec3(1.0, 0.95, 0.8) * smoothstep(0.9993, 0.9996, alinh);  // disco

      // 3) nuvens brancas (sombreadas na base), andando com o vento
      float c = nuvens(dir, tempo, vec2(0.018, 0.006), 0.42);
      vec3 corNuvem = mix(vec3(0.78, 0.80, 0.85), vec3(1.0), smoothstep(0.0, 1.0, c));
      corNuvem += vec3(1.0, 0.9, 0.7) * pow(alinh, 6.0) * 0.3;        // borda iluminada pelo Sol
      cor = mix(cor, corNuvem, c * 0.92);

      gl_FragColor = vec4(cor, 1.0);
      #include <colorspace_fragment>
   }
`;

// -------------------------------------------------------------------------------------
// CÉU DE NOITE
// -------------------------------------------------------------------------------------
const FRAG_NOITE = /* glsl */`
   uniform float tempo;
   uniform vec3  dirAstro;      // direção da Lua
   uniform vec3  corZenite;
   uniform vec3  corHorizonte;
   varying vec3 vDir;
   ${RUIDO_GLSL}

   // Estrelas: divide as direções em uma grade (coordenadas esféricas); cada
   // célula tem no máximo uma estrela, em posição aleatória, que pisca com o tempo.
   float estrelas(vec3 dir) {
      vec2 esf = vec2(atan(dir.z, dir.x), asin(clamp(dir.y, -1.0, 1.0)));
      vec2 grade = esf * vec2(60.0, 60.0);
      vec2 cel = floor(grade), f = fract(grade);
      float existe = step(0.82, hash12(cel));                       // ~18% das células
      vec2 centro = vec2(hash12(cel + 7.1), hash12(cel + 3.7)) * 0.6 + 0.2;
      float d = length(f - centro);
      float brilho = hash12(cel + 1.3);
      float pisca = 0.6 + 0.4 * sin(tempo * (1.5 + 3.0 * brilho) + brilho * 40.0);
      return existe * smoothstep(0.12, 0.0, d) * (0.4 + 0.6 * brilho) * pisca;
   }

   void main() {
      vec3 dir = normalize(vDir);
      float h = max(dir.y, 0.0);

      // 1) gradiente
      vec3 cor = mix(corHorizonte, corZenite, pow(h, 0.45));

      // 4) estrelas (mais visíveis no alto, apagadas perto do horizonte)
      cor += vec3(0.9, 0.93, 1.0) * estrelas(dir) * smoothstep(0.02, 0.25, dir.y);

      // 2) Lua: disco com manchas (ruído) + halo azulado
      float alinh = max(dot(dir, normalize(dirAstro)), 0.0);
      cor += vec3(0.35, 0.42, 0.6) * pow(alinh, 60.0) * 0.6;
      float disco = smoothstep(0.9990, 0.9993, alinh);
      float manchas = 0.82 + 0.18 * fbm(dir.xy * 180.0);
      cor = mix(cor, vec3(0.92, 0.94, 1.0) * manchas, disco);

      // 3) nuvens escuras e finas passando (iluminadas de leve pela Lua)
      float c = nuvens(dir, tempo, vec2(0.012, -0.004), 0.55);
      vec3 corNuvem = vec3(0.10, 0.12, 0.20) + vec3(0.25, 0.28, 0.38) * pow(alinh, 8.0);
      cor = mix(cor, corNuvem, c * 0.8);

      gl_FragColor = vec4(cor, 1.0);
      #include <colorspace_fragment>
   }
`;

/** Cria uma skysphere com o fragment shader dado. */
function criarCeu(fragmentShader, corZenite, corHorizonte) {
   const material = new THREE.ShaderMaterial({
      uniforms: {
         tempo:        { value: 0 },
         dirAstro:     { value: new THREE.Vector3(0, 1, 0) },
         corZenite:    { value: new THREE.Color(corZenite) },
         corHorizonte: { value: new THREE.Color(corHorizonte) }
      },
      vertexShader: VERTEX,
      fragmentShader,
      side: THREE.BackSide,   // vista por dentro
      depthWrite: false,
      fog: false
   });
   const esfera = new THREE.Mesh(new THREE.SphereGeometry(1000, 48, 24), material);
   esfera.frustumCulled = false;
   esfera.renderOrder = -1;   // desenhada primeiro
   esfera.userData.semSombra = true;
   esfera.userData.semReceber = true;
   return esfera;
}

export class Ceu {
   constructor(scene) {
      this.dia   = criarCeu(FRAG_DIA,   "rgb(60,120,205)", "rgb(185,212,238)");
      this.noite = criarCeu(FRAG_NOITE, "rgb(4,7,22)",     "rgb(26,36,70)");
      scene.add(this.dia, this.noite);
      this.setNoite(false);
   }

   /** Mostra o céu do horário atual e aponta o Sol/Lua na direção da luz principal. */
   setNoite(noite, dirAstro) {
      this.dia.visible = !noite;
      this.noite.visible = noite;
      if (dirAstro) {
         this.dia.material.uniforms.dirAstro.value.copy(dirAstro);
         this.noite.material.uniforms.dirAstro.value.copy(dirAstro);
      }
   }

   /** Animação (nuvens e estrelas) e acompanhamento da câmera. */
   update(delta, camera) {
      this.dia.material.uniforms.tempo.value += delta;
      this.noite.material.uniforms.tempo.value += delta;
      camera.getWorldPosition(this.dia.position);
      this.noite.position.copy(this.dia.position);
   }
}

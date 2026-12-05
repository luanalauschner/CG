"""
Gera mapas de normais (normal maps) a partir de uma textura de cor.

Ferramenta externa usada no T3 (o enunciado permite gerar os mapas de
bump/normal com ferramentas externas quando não há o asset pronto).

Como funciona:
  1. a imagem de cor vira um MAPA DE ALTURA (luminância, levemente suavizada):
     regiões escuras (ex.: rejunte entre as pedras) ficam "fundas" e as
     claras ficam "altas";
  2. as derivadas da altura em x e y são calculadas com o filtro de Sobel;
  3. a normal de cada pixel é n = normalize(-dx * forca, -dy * forca, 1);
  4. n (de -1..1) é convertido para cor RGB (0..255), no padrão OpenGL usado
     pelo three.js (verde = +Y).

Uso:  python3 gerar_normal_map.py entrada.jpg saida.jpg [forca] [suavizacao]
"""
import sys
import numpy as np
from PIL import Image, ImageFilter


def gerar(entrada, saida, forca=3.0, suavizacao=1.2):
    img = Image.open(entrada).convert('L')
    if suavizacao > 0:
        img = img.filter(ImageFilter.GaussianBlur(suavizacao))
    h = np.asarray(img, dtype=np.float32) / 255.0

    # Sobel com borda "wrap": a textura é repetida (RepeatWrapping), então a
    # derivada na borda usa os pixels do outro lado e não aparece emenda.
    def desloc(a, dy, dx):
        return np.roll(np.roll(a, dy, axis=0), dx, axis=1)

    dx = (desloc(h, -1, -1) + 2 * desloc(h, 0, -1) + desloc(h, 1, -1)
          - desloc(h, -1, 1) - 2 * desloc(h, 0, 1) - desloc(h, 1, 1)) / 8.0
    dy = (desloc(h, -1, -1) + 2 * desloc(h, -1, 0) + desloc(h, -1, 1)
          - desloc(h, 1, -1) - 2 * desloc(h, 1, 0) - desloc(h, 1, 1)) / 8.0

    # dx e dy foram calculados como (vizinho - pixel) com o sinal invertido;
    # o eixo y da imagem cresce para baixo, por isso dy entra com sinal trocado.
    nx = dx * forca * 10
    ny = -dy * forca * 10
    nz = np.ones_like(h)
    comp = np.sqrt(nx * nx + ny * ny + nz * nz)
    n = np.stack([nx / comp, ny / comp, nz / comp], axis=-1)

    rgb = ((n * 0.5 + 0.5) * 255).clip(0, 255).astype(np.uint8)
    Image.fromarray(rgb, 'RGB').save(saida, quality=92)


if __name__ == '__main__':
    args = sys.argv[1:]
    gerar(args[0], args[1],
          float(args[2]) if len(args) > 2 else 3.0,
          float(args[3]) if len(args) > 3 else 1.2)

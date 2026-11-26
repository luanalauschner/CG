"""
Gera as texturas ESPECIAIS do T3 que não existem prontas no repositório:

  - pedestal_<cor>.png : face frontal/traseira de cada pedestal. Cada pedestal
    tem uma COR (a mesma da chave que ele aceita) e um SÍMBOLO diferente
    gravado na pedra (círculo, triângulo, losango e cruz);
  - portal.png         : redemoinho mágico aplicado no fundo do portal.

A base das placas é a textura de granito do repositório (assets/textures),
tingida com a cor da chave, com moldura e o símbolo em relevo.

Uso (a partir da pasta T1):  python3 ferramentas/gerar_texturas.py
"""
import math
import numpy as np
from PIL import Image, ImageDraw, ImageFilter, ImageChops

BASE = '../assets/textures/granite.png'
SAIDA = 'assets/textures/'
N = 512

# Mesmas cores das chaves (keys.js -> CORES_CHAVES)
CORES = {
    'vermelho': (215, 55, 45),
    'azul':     (55, 105, 230),
    'verde':    (55, 175, 75),
    'amarelo':  (235, 190, 40),
}
SIMBOLOS = {'vermelho': 'circulo', 'azul': 'triangulo', 'verde': 'losango', 'amarelo': 'cruz'}


def mascara_simbolo(nome):
    m = Image.new('L', (N, N), 0)
    d = ImageDraw.Draw(m)
    c, r = N / 2, N * 0.26
    if nome == 'circulo':
        d.ellipse([c - r, c - r, c + r, c + r], fill=255)
        d.ellipse([c - r * 0.62, c - r * 0.62, c + r * 0.62, c + r * 0.62], fill=0)
        d.ellipse([c - r * 0.2, c - r * 0.2, c + r * 0.2, c + r * 0.2], fill=255)
    elif nome == 'triangulo':
        pts = [(c + r * 1.15 * math.cos(a), c + r * 1.15 * math.sin(a))
               for a in (-math.pi / 2, math.pi / 6, 5 * math.pi / 6)]
        d.polygon(pts, fill=255)
        pts2 = [(c + (x - c) * 0.5, c + (y - c) * 0.5) for x, y in pts]
        d.polygon(pts2, fill=0)
    elif nome == 'losango':
        d.polygon([(c, c - r * 1.2), (c + r * 0.85, c), (c, c + r * 1.2), (c - r * 0.85, c)], fill=255)
        d.polygon([(c, c - r * 0.55), (c + r * 0.4, c), (c, c + r * 0.55), (c - r * 0.4, c)], fill=0)
    elif nome == 'cruz':
        e = r * 0.32
        d.rectangle([c - e, c - r * 1.15, c + e, c + r * 1.15], fill=255)
        d.rectangle([c - r * 1.15, c - e, c + r * 1.15, c + e], fill=255)
        d.ellipse([c - e * 0.8, c - e * 0.8, c + e * 0.8, c + e * 0.8], fill=0)
    return m


def placa(cor, simbolo):
    pedra = Image.open(BASE).convert('L').resize((N, N))
    p = np.asarray(pedra, dtype=np.float32) / 255.0
    p = 0.55 + 0.45 * (p - p.mean()) / (p.std() * 3 + 1e-6)        # contraste controlado
    base = np.stack([p * c / 255.0 for c in cor], axis=-1) * 0.85

    # Moldura: faixa mais clara com sulco interno
    mold = Image.new('L', (N, N), 0)
    dm = ImageDraw.Draw(mold)
    dm.rectangle([18, 18, N - 19, N - 19], outline=255, width=26)
    mold = np.asarray(mold.filter(ImageFilter.GaussianBlur(2)), dtype=np.float32) / 255.0

    simb = mascara_simbolo(simbolo)
    s = np.asarray(simb.filter(ImageFilter.GaussianBlur(1.5)), dtype=np.float32) / 255.0
    # "relevo": sombra deslocada para baixo/direita e brilho para cima/esquerda
    sombra = np.asarray(ImageChops.offset(simb, 5, 5).filter(ImageFilter.GaussianBlur(4)),
                        dtype=np.float32) / 255.0
    luz = np.asarray(ImageChops.offset(simb, -3, -3).filter(ImageFilter.GaussianBlur(2)),
                     dtype=np.float32) / 255.0

    rgb = base.copy()
    rgb *= (1 - 0.35 * sombra[..., None] * (1 - s[..., None]))
    claro = np.array(cor, dtype=np.float32) / 255.0
    brilho = 0.55 + 0.45 * claro                                     # símbolo: cor clara/luminosa
    rgb = rgb * (1 - s[..., None]) + (brilho * (0.8 + 0.2 * p[..., None])) * s[..., None]
    rgb += 0.18 * luz[..., None] * (1 - s[..., None])
    rgb = rgb * (1 - mold[..., None]) + (base * 1.35) * mold[..., None]
    return Image.fromarray((rgb.clip(0, 1) * 255).astype(np.uint8), 'RGB')


def portal():
    y, x = np.mgrid[0:N, 0:N].astype(np.float32)
    x = (x - N / 2) / (N / 2)
    y = (y - N / 2) / (N / 2)
    r = np.sqrt(x * x + y * y)
    a = np.arctan2(y, x)
    espiral = 0.5 + 0.5 * np.sin(6 * a + 14 * r)                    # braços do redemoinho
    brilho = np.clip(1.15 - r, 0, 1) ** 1.3
    v = (0.35 + 0.65 * espiral) * brilho
    rgb = np.stack([0.45 * v + 0.35 * brilho ** 3,                  # roxo -> branco no centro
                    0.25 * v + 0.45 * brilho ** 4,
                    0.95 * v + 0.30 * brilho ** 2], axis=-1)
    return Image.fromarray((rgb.clip(0, 1) * 255).astype(np.uint8), 'RGB')


if __name__ == '__main__':
    for nome, cor in CORES.items():
        placa(cor, SIMBOLOS[nome]).save(SAIDA + f'pedestal_{nome}.png')
    portal().save(SAIDA + 'portal.png')

"""
Paints the surfaces of the 3D venue: brick, oak, floor boards, tiles... Each is
a seamless 512 px square. They are smooth on purpose: clean wood under a coat
of oil, soft worn bricks, painted plaster like the shell of an egg. What little
relief they have is lit once here, so that the browser only has to show it.

Every surface is stored around the same middle grey: the page multiplies it by
the colour a wall or a table has, times two. The last square is different: it
holds small pictures (a screen, a slate, prints) in their own colours.

    python surfaces.py out.webp        (needs numpy and pillow)
"""
import math
import random
import sys
import numpy as np
from PIL import Image, ImageDraw

N = 512
Y, X = np.mgrid[0:N, 0:N] / N


def rng(seed):
    return np.random.default_rng(seed)


def soft(t):
    return t * t * (3 - 2 * t)


def step(a, b, v):
    return soft(np.clip((v - a) / (b - a), 0, 1))


def look(x, y, cells_x, cells_y, seed):
    """Smooth random numbers 0..1 at any place; repeats after so many cells."""
    r = rng(seed).random((cells_y, cells_x))
    x0, y0 = np.floor(x).astype(int), np.floor(y).astype(int)
    fx, fy = soft(x - x0), soft(y - y0)
    at = lambda i, j: r[(y0 + j) % cells_y, (x0 + i) % cells_x]
    return (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy


def cloud(cx, cy, seed, octaves=3, keep=0.5):
    """Soft patches over the whole square, seamless, 0..1 around a half."""
    total, weight, out = 0, 1.0, 0
    for o in range(octaves):
        a, b = cx * 2**o, cy * 2**o
        out = out + look(X * a, Y * b, a, b, seed + o * 17) * weight
        total += weight
        weight *= keep
    return out / total


def blur(a, px):
    f = np.fft.fftfreq(N)
    k = np.exp(-2 * (np.pi * px) ** 2 * (f[:, None] ** 2 + f[None, :] ** 2))
    return np.real(np.fft.ifft2(np.fft.fft2(a) * k))


def lit(height, strength):
    """A little relief: brighter where it leans up and to the right, darker in the joints."""
    if not strength:
        return np.ones((N, N))
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
    n = 1 / np.sqrt(1 + dx * dx + dy * dy)
    return 0.4 + 0.6 * np.clip((dx * -0.35 + dy * 0.5 + 0.79) * n, 0, None) / 0.79


def rounded(dx, dy, w, h, r):
    """Distance to a rounded rectangle, negative inside."""
    qx, qy = np.abs(dx) - w / 2 + r, np.abs(dy) - h / 2 + r
    return np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - r


def hexed(h):
    c = np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def tones(which, palette):
    return np.array([hexed(h) for h in palette])[which]


def blend(a, b, k):
    return a * (1 - k[..., None]) + b * k[..., None]


# Wood -----------------------------------------------------------------------
def sawn(u, v, w, light, dark, seed, ring=0.0095, figure=1.0, period=None):
    """
    A board sawn from a log, `u` along it and `v` across it in metres: growth
    rings met at a slant make long arches, fine fibres run along them. `w` tells
    boards apart. `period`: metres after which it repeats along u.
    """
    many = 4096
    along = (lambda per: max(1, round(period * per))) if period else (lambda per: many)
    n = lambda a, b, s: look(u * (along(a) / period if period else a) + w * 13.7, v * b + w * 71.3, along(a), many, seed + s)
    slow = n(1.5, 5, 0) * 0.67 + n(3, 10, 1) * 0.33
    side = v + slow * 0.13 - 0.065 + (np.modf(w * 71.3)[0] - 0.5) * 0.24
    lean = 0.115 + (0.03 * np.sin(2 * np.pi * u / period) if period else u * 0.085) + np.modf(w * 23.9)[0] * 0.3
    f = np.modf(np.hypot(side, lean) / ring)[0]
    late = np.interp(f, [0, 0.10, 0.55, 0.90, 1.0], [0.42, 0.02, 0.22, 1.0, 0.42])
    fibre = n(5, 230, 2) * 0.6 + n(10, 460, 3) * 0.4
    band = n(1.4, 26, 4)
    k = np.clip(late * 0.40 * figure + fibre * 0.70 - 0.27 + band * 0.90 - 0.28, 0, 1)
    return blend(hexed(light), hexed(dark), k)


def oak(seed=11, staves=8, size=1.2):
    """Table tops, shelves, frames: staves glued side by side, their joints hardly to be seen."""
    row = np.floor(Y * staves).astype(int)
    r = rng(seed)
    tone = sawn(X * size, (Y * staves - row - 0.5) * size / staves, r.random(staves)[row], '#dab68b', '#cba47a', seed, period=size)
    return tone * r.uniform(0.975, 1.025, staves)[row][..., None], 0


def herringbone(cells=20, long=5, wide=0.078, seed=31):
    """Boards of 1 x `long` cells laid at right angles; the square is `cells` cells of `wide` metres."""
    x, y = X * cells, Y * cells
    i, j = np.floor(x).astype(int), np.floor(y).astype(int)
    # Along each diagonal a board starts every `2 * long` cells.
    k = (i - j) % (2 * long)
    lying = k < long
    along = np.where(lying, k, 2 * long - 1 - k)
    a = np.where(lying, i - along, i) % cells
    b = np.where(lying, j, j - along) % cells
    u = np.where(lying, x - i, y - j) + along
    v = np.where(lying, y - j, x - i)
    pick = lambda lo, hi, s: rng(seed + s).uniform(lo, hi, (cells, cells, 2))[b, a, lying.astype(int)]
    tone = sawn(u * wide, (v - 0.5) * wide, pick(0, 1, 1), '#d0beae', '#c6b2a0', seed, ring=0.012, figure=0.7)
    edge = np.minimum(np.minimum(u, long - u), np.minimum(v, 1 - v)) * wide
    return tone * (pick(0.965, 1.0, 3) * (0.86 + 0.14 * step(0.0, 0.0026, edge)))[..., None], 0


def deck(count=8, seed=23, size=1.2):
    """Straight boards with a dark joint between them."""
    row = np.floor(Y * count).astype(int)
    r = rng(seed)
    v = Y * count - row
    tone = sawn(X * size, (v - 0.5) * size / count, r.random(count)[row], '#cfa67a', '#b5895e', seed, period=size)
    return tone * (r.uniform(0.92, 1.06, count)[row] * (0.35 + 0.65 * step(0.0, 0.05, np.minimum(v, 1 - v))))[..., None], 0


# Walls and floors -----------------------------------------------------------
def plaster(seed=41):
    return np.ones((N, N, 3)) * (0.99 + 0.02 * cloud(3, 3, seed))[..., None], 0


BRICK = ['#875643', '#97604a', '#9f6750', '#905c47', '#a56e55', '#99634d']


def bricks(across, courses, joint, seed, palette, mortar, spread=0.05, round_=0.16, worn=0.0):
    """Soft faces, each with its own tone and a gentle cloud in it. `joint` as a share of a course; `worn`: pale patches."""
    ratio = courses / across  # length of a brick in courses
    v = Y * courses
    row = np.floor(v).astype(int)
    u = X * across + np.where(row % 2, 0.5, 0)
    col = np.floor(u).astype(int) % across
    r = rng(seed)
    pick = lambda lo, hi: r.uniform(lo, hi, (courses, across))[row % courses, col]
    dx = (u - np.floor(u) - 0.5) * ratio
    d = rounded(dx, v - np.floor(v) - 0.5, ratio - joint, 1 - joint, round_)
    face = 1 - step(-0.05, 0.03, d)
    tone = tones(r.integers(0, len(palette), (courses, across))[row % courses, col], palette)
    tone = tone * (pick(1 - spread, 1 + spread) * (1 + (cloud(14, 14, seed + 2) - 0.5) * 6 * spread) * (1 + (cloud(90, 90, seed + 4, 1) - 0.5) * 1.6 * spread))[..., None]
    tone = blend(tone, hexed('#a8857a'), worn * step(0.52, 0.74, cloud(3, 3, seed + 6, 2)))
    # The rim of a brick is round and takes less light, the joint lies in its shade.
    rim = 1 - 0.22 * step(-0.14, -0.02, d)
    return blend(hexed(mortar) * np.ones((N, N, 3)), tone * rim[..., None], face), blur(face, 1.2) * 0.5


def tiles(seed=51, count=4, gap=0.0088):
    u, v = X * count, Y * count
    i, j = np.floor(u).astype(int), np.floor(v).astype(int)
    d = rounded(u - i - 0.5, v - j - 0.5, 1 - 2 * gap, 1 - 2 * gap, 0.012)
    face = 1 - step(-0.006, 0.004, d)
    tone = tones((i * 7 + j * 5 + i * j) % 4, ['#d9cbbb', '#d3c4b3', '#ddd0c1', '#cfc0af']) * (0.97 + 0.06 * cloud(4, 4, seed))[..., None]
    return blend(hexed('#b9aa9a') * np.ones((N, N, 3)), tone, face), 0


def concrete(seed=61):
    return np.ones((N, N, 3)) * (0.86 + 0.28 * cloud(3, 3, seed, 5, 0.6))[..., None], 0


def slabs(seed=71):
    """Large honed stones."""
    tone, _ = bricks(2, 4, 0.018, seed, ['#cfc4b6', '#c9beaf', '#d5cabd', '#cbbfb1'], '#ab9f90', 0.008, 0.02)
    return tone * (0.97 + 0.06 * cloud(5, 5, seed + 9, 4))[..., None], 0


def grass(seed=81):
    """A lawn cut short: soft, with a hint of blades."""
    blades = 0
    for k, (a, b) in enumerate([(2, 5), (-3, 4), (4, 3), (-1, 5)]):
        n = look(X * 170, Y * 170, 170, 170, seed + 20 + k)
        n = sum(np.roll(n, (b * q, a * q), (0, 1)) for q in range(-2, 3)) / 5
        blades = np.maximum(blades, n)
    k = np.clip((blades - blades.mean()) / blades.std() * 0.16 + 0.5 + (cloud(6, 6, seed) - 0.5) * 0.5, 0, 1)
    return blend(hexed('#738f4d'), hexed('#94ac66'), k), 0


def weave(threads=96, seed=91):
    u, v = X * threads, Y * threads
    i, j = np.floor(u).astype(int), np.floor(v).astype(int)
    over = (i + j) % 2 == 0
    a, b = np.sin((u - i) * np.pi), np.sin((v - j) * np.pi)
    h = np.where(over, b * (0.55 + 0.45 * a), a * (0.55 + 0.45 * b))
    return np.ones((N, N, 3)) * ((0.86 + 0.14 * h) * (0.97 + 0.06 * cloud(5, 5, seed)))[..., None], 0


def basket(waves=8, rows=32, seed=101):
    """Willow rods round upright stakes; one row in four is a shade darker."""
    v = Y * rows
    j = np.floor(v).astype(int)
    hump = np.cos((X * waves + (j % 2) * 0.5) * 2 * np.pi)
    rod = np.sin((v - j) * np.pi)
    tone = np.where((j % 4 == 0)[..., None], hexed('#b98b5a'), hexed('#c69a68')) * (0.96 + 0.08 * look(X * 40, v * 0 + j + 0.5, 40, rows, seed))[..., None]
    return tone * (0.30 + 0.70 * np.clip(rod, 0, 1) ** 0.7 * (0.74 + 0.26 * hump))[..., None], 0


def glazed(seed=111):
    """Slim glazed wall tiles, stacked upright."""
    cols, rows = 10, 4
    u, v = X * cols, Y * rows
    i, j = np.floor(u).astype(int), np.floor(v).astype(int)
    r = rng(seed)
    d = rounded((u - i - 0.5) / cols * rows, v - j - 0.5, rows / cols - 0.03, 0.97, 0.04)
    face = 1 - step(-0.03, 0.01, d)
    sheen = (u - i - 0.5) * r.uniform(-1, 1, (rows, cols))[j, i] * 0.14 + (v - j - 0.5) * r.uniform(-1, 1, (rows, cols))[j, i] * 0.14
    tone = hexed('#ddd6cb') * (r.uniform(0.92, 1.06, (rows, cols))[j, i] + sheen)[..., None]
    return blend(hexed('#cbc3b7') * np.ones((N, N, 3)), tone, face), blur(face, 1.0) * 0.3


def painted():
    """The brick wall under a coat of paint."""
    return bricks(6, 20, 0.13, 7, ['#e9e4dd'], '#cfc8be', 0.004)


# Pictures -------------------------------------------------------------------
#: Where each one lies in the last square, in pixels; `SURFACE.art` in `mesh.ts` knows them too.
ART = {'screen': (0, 0, 304, 178), 'slate': (308, 0, 440, 196), 'phone': (444, 0, 508, 137), 'card': (444, 141, 508, 231),
       'print0': (0, 182, 124, 364), 'print1': (128, 182, 252, 364), 'print2': (256, 200, 380, 382), 'reserved': (384, 235, 508, 325)}
INK = '#4d4039'
#: Drawn this much larger, so that lines come out smooth.
FINE = 6


def sheet(name, ground):
    x0, y0, x1, y1 = ART[name]
    im = Image.new('RGB', ((x1 - x0) * FINE, (y1 - y0) * FINE), ground)
    d = ImageDraw.Draw(im)
    w, h = im.size
    pen = lambda *q: [k * (w if i % 2 == 0 else h) for i, k in enumerate(q)]
    bar = lambda x, y, long, thick, tint: d.rounded_rectangle(pen(x, y - thick / 2, x + long, y + thick / 2), thick * h / 2, fill=tint)
    return im, d, pen, bar


def screen():
    """The kitchen's list of orders; no words, for it hangs in restaurants of any language."""
    im, d, pen, bar = sheet('screen', '#f7f1ea')
    d.rectangle(pen(0, 0, 1, 0.11), fill='#2f2a29')
    bar(0.03, 0.056, 0.2, 0.034, '#fff6ec')
    bar(0.82, 0.056, 0.15, 0.03, '#e8b98f')
    r = random.Random(3)
    for i, (tint, lines) in enumerate([('#d9774b', 3), ('#c99a3f', 3), ('#6f8f5e', 2), ('#8d6a5a', 2)]):
        x = 0.028 + i * 0.243
        d.rounded_rectangle(pen(x, 0.16, x + 0.214, 0.68), 0.02 * im.width, fill='#ffffff', outline='#e6dbd0', width=5)
        d.rounded_rectangle(pen(x, 0.16, x + 0.214, 0.26), 0.02 * im.width, fill=tint)
        d.rectangle(pen(x, 0.22, x + 0.214, 0.26), fill=tint)
        bar(x + 0.02, 0.21, 0.09, 0.034, '#ffffff')
        for k in range(lines):
            bar(x + 0.02, 0.325 + k * 0.075, 0.012, 0.028, tint)
            bar(x + 0.045, 0.325 + k * 0.075, r.uniform(0.08, 0.14), 0.026, '#6a5f5a')
        d.rounded_rectangle(pen(x + 0.02, 0.585, x + 0.194, 0.65), 0.012 * im.width, fill='#f1e6da')
    d.rounded_rectangle(pen(0.028, 0.73, 0.972, 0.95), 0.02 * im.width, fill='#ffffff', outline='#e6dbd0', width=5)
    for i in range(30):
        k = 0.03 + 0.13 * (0.35 + 0.65 * math.exp(-((i - 20) / 5) ** 2)) * r.uniform(0.7, 1)
        x = 0.05 + i * 0.03
        d.rectangle(pen(x, 0.925 - k, x + 0.018, 0.925), fill='#d9774b' if i > 15 else '#e9cdb6')
    return im


def slate():
    im, d, pen, bar = sheet('slate', '#2e2b2a')
    chalk = '#efe6da'
    bar(0.27, 0.11, 0.46, 0.05, chalk)
    bar(0.32, 0.185, 0.36, 0.010, '#d9966a')
    for i, long in enumerate((0.34, 0.42, 0.3)):
        bar(0.11, 0.28 + i * 0.1, long, 0.030, chalk)
        bar(0.74, 0.28 + i * 0.1, 0.15, 0.030, '#e8b98f')
    d.line([tuple(pen(*q)) for q in ((0.335, 0.70), (0.665, 0.70), (0.61, 0.88), (0.39, 0.88), (0.335, 0.70))], fill=chalk, width=12, joint='curve')
    d.arc(pen(0.60, 0.72, 0.76, 0.83), -100, 110, fill=chalk, width=12)
    for i in range(3):
        d.arc(pen(0.39 + i * 0.085, 0.585, 0.465 + i * 0.085, 0.675), 70, 290, fill='#d9966a', width=10)
    return im


def phone():
    im, d, pen, bar = sheet('phone', '#fbf6f0')
    d.rectangle(pen(0, 0, 1, 0.16), fill='#2f2a29')
    bar(0.28, 0.085, 0.44, 0.032, '#fff6ec')
    for i, tint in enumerate(('#d9774b', '#7f9c5e', '#e2bd4f', '#8d6a5a')):
        y = 0.2 + i * 0.165
        d.rounded_rectangle(pen(0.06, y, 0.94, y + 0.14), 0.05 * im.width, fill='white', outline='#eadfd4', width=5)
        d.rounded_rectangle(pen(0.1, y + 0.02, 0.33, y + 0.12), 0.04 * im.width, fill=tint)
        bar(0.4, y + 0.05, 0.4, 0.018, '#5a504b')
        bar(0.4, y + 0.095, 0.22, 0.018, '#c25f36')
    d.rounded_rectangle(pen(0.06, 0.885, 0.94, 0.97), 0.07 * im.width, fill='#d9662f')
    bar(0.32, 0.928, 0.36, 0.018, 'white')
    return im


def card():
    """The card on a table with its square code; it leads nowhere."""
    im, d, pen, bar = sheet('card', '#f6efe6')
    bar(0.28, 0.12, 0.44, 0.06, '#3a3230')
    n = 13
    r = random.Random(9)
    dots = [[r.random() < 0.48 for _ in range(n)] for _ in range(n)]
    for a, b in ((0, 0), (0, n - 4), (n - 4, 0)):
        for i in range(-1, 5):
            for j in range(-1, 5):
                if 0 <= a + i < n and 0 <= b + j < n:
                    dots[a + i][b + j] = 0 <= i < 4 and 0 <= j < 4 and not (0 < i < 3 and 0 < j < 3)
    q = 0.66 / n
    for i in range(n):
        for j in range(n):
            if dots[i][j]:
                d.rectangle(pen(0.17 + j * q, 0.22 + i * q * im.width / im.height, 0.17 + (j + 1) * q, 0.22 + (i + 1) * q * im.width / im.height), fill='#2f2a29')
    bar(0.2, 0.79, 0.6, 0.045, '#5a504b')
    bar(0.3, 0.885, 0.4, 0.04, '#c25f36')
    return im


def reserved():
    """A clock: this table is taken for later."""
    im, d, pen, bar = sheet('reserved', '#d88a3c')
    d.ellipse([im.width * 0.5 - im.height * 0.27, im.height * 0.15, im.width * 0.5 + im.height * 0.27, im.height * 0.69], outline='#fff6ea', width=round(im.height * 0.055))
    d.line([tuple(pen(*q)) for q in ((0.5, 0.26), (0.5, 0.43), (0.58, 0.5))], fill='#fff6ea', width=round(im.height * 0.05), joint='curve')
    bar(0.3, 0.83, 0.4, 0.06, '#fff6ea')
    return im


def prints():
    a, d, pen, _ = sheet('print0', '#efe6da')
    d.rectangle(pen(0.13, 0.1, 0.87, 0.9), fill='#d9c8b4')
    d.ellipse(pen(0.32, 0.22, 0.72, 0.51), fill='#c08d6b')
    d.polygon(pen(0.34, 0.72, 0.39, 0.46, 0.61, 0.46, 0.66, 0.72), fill=INK)
    d.polygon(pen(0.38, 0.46, 0.43, 0.37, 0.57, 0.37, 0.62, 0.46), fill='#6b5a50')
    d.ellipse(pen(0.475, 0.335, 0.525, 0.37), fill=INK)
    d.arc(pen(0.58, 0.47, 0.77, 0.67), -80, 95, fill=INK, width=round(a.width * 0.03))
    d.polygon(pen(0.4, 0.48, 0.3, 0.44, 0.33, 0.42, 0.42, 0.45), fill=INK)
    d.rectangle(pen(0.27, 0.72, 0.73, 0.733), fill=INK)
    b, d, pen, _ = sheet('print1', '#efe6da')
    d.rectangle(pen(0.13, 0.1, 0.87, 0.9), fill='#e3d3bf')
    d.ellipse(pen(0.42, 0.2, 0.74, 0.418), fill='#d99a63')
    d.polygon(pen(0.13, 0.6, 0.36, 0.46, 0.62, 0.6, 0.87, 0.5, 0.87, 0.9, 0.13, 0.9), fill='#8b9a78')
    d.polygon(pen(0.13, 0.72, 0.42, 0.62, 0.87, 0.76, 0.87, 0.9, 0.13, 0.9), fill='#56654f')
    c, d, pen, _ = sheet('print2', '#efe6da')
    d.rectangle(pen(0.13, 0.1, 0.87, 0.9), fill='#ddcbb8')
    d.line(pen(0.5, 0.82, 0.48, 0.2), fill='#6d7a58', width=round(c.width * 0.02))
    for i in range(7):
        s, y = (1 if i % 2 else -1), 0.7 - i * 0.075
        reach = 0.25 - i * 0.02
        d.polygon(pen(0.49, y, 0.49 + s * reach * 0.45, y - 0.085, 0.49 + s * reach, y - 0.09, 0.49 + s * reach * 0.7, y - 0.02), fill='#7d8c62' if i % 3 else '#a5714f')
    return a, b, c


#: A corner of the last square without any pattern; `PLAIN` in `mesh.ts` is its middle.
PLAIN = (396, 334, 500, 502)


def art():
    """All pictures in one square, in their own colours at half strength."""
    out = np.ones((N, N, 3)) * 0.4
    out[PLAIN[1]:PLAIN[3], PLAIN[0]:PLAIN[2]] = 0.995
    a, b, c = prints()
    for name, im in {'screen': screen(), 'slate': slate(), 'phone': phone(), 'card': card(), 'reserved': reserved(), 'print0': a, 'print1': b, 'print2': c}.items():
        x0, y0, x1, y1 = ART[name]
        out[y0:y1, x0:x1] = np.asarray(im.resize((x1 - x0, y1 - y0), Image.LANCZOS)) / 255
    return np.where(out <= 0.04045, out / 12.92, ((out + 0.055) / 1.055) ** 2.4) * 0.5


SURFACES = [
    ('plaster', plaster, 0),
    ('brick', lambda: bricks(6, 20, 0.12, 7, BRICK, '#83604f', worn=0.3, round_=0.11), 2.4),
    ('oak floor', herringbone, 0),
    ('wood', oak, 0),
    ('boards', deck, 0),
    ('tiles', tiles, 0),
    ('concrete', concrete, 0),
    ('paving', slabs, 0),
    ('grass', grass, 0),
    ('weave', weave, 0),
    ('wicker', basket, 0),
    ('glazed', glazed, 1.5),
    ('painted', painted, 1.6),
]


def finish(tone, height, strength):
    out = tone * lit(height, strength)[..., None]
    # Around the same middle: half of full light, keeping the surface's own hue out of it.
    mean = out.reshape(-1, 3).mean(0)
    tint = np.where(mean <= 0.0031308, mean * 12.92, 1.055 * mean ** (1 / 2.4) - 0.055)
    return np.clip(out / mean * 0.5, 0, 1), '#' + ''.join(f'{round(v * 255):02x}' for v in tint)


if __name__ == '__main__':
    strip = []
    for name, make, strength in SURFACES:
        a, tint = finish(*make(), strength)
        strip.append(a)
        # The tint gives a surface the colour it was painted in here.
        print(f'{name}: {tint} spread {a.std():.3f}')
    strip.append(art())
    a = np.concatenate(strip)
    a = np.where(a <= 0.0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - 0.055)
    Image.fromarray((a * 255 + 0.5).astype(np.uint8)).save(sys.argv[1], quality=int(sys.argv[2]) if len(sys.argv) > 2 else 82, method=6)

"""
Paints the surfaces of the 3D venue: brick, oak, plaster, grass... Each is a
seamless 512 px square, worked out as a relief and lit once here, so that the
browser has nothing left to do but show it.

Every surface is stored around the same middle grey: the page multiplies it by
the colour a wall or a table has, times two.

    python surfaces.py out.webp        (needs numpy and pillow)
"""
import sys
import numpy as np
from PIL import Image

N = 512
Y, X = np.mgrid[0:N, 0:N] / N


def rng(seed):
    return np.random.default_rng(seed)


def noise(cells_x, cells_y, seed):
    """Smooth random relief, 0..1, that repeats seamlessly."""
    r = rng(seed).random((cells_y, cells_x))
    gx, gy = X * cells_x, Y * cells_y
    x0, y0 = np.floor(gx).astype(int), np.floor(gy).astype(int)
    fx, fy = gx - x0, gy - y0
    fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
    at = lambda i, j: r[(y0 + j) % cells_y, (x0 + i) % cells_x]
    return (at(0, 0) * (1 - fx) + at(1, 0) * fx) * (1 - fy) + (at(0, 1) * (1 - fx) + at(1, 1) * fx) * fy


def cloud(cx, cy, seed, octaves=4, keep=0.5):
    total, weight, out = 0, 1.0, 0
    for o in range(octaves):
        out = out + noise(min(N // 2, cx * 2**o), min(N // 2, cy * 2**o), seed + o * 17) * weight
        total += weight
        weight *= keep
    return out / total


def blur(a, px):
    f = np.fft.fftfreq(N)
    k = np.exp(-2 * (np.pi * px) ** 2 * (f[:, None] ** 2 + f[None, :] ** 2))
    return np.real(np.fft.ifft2(np.fft.fft2(a) * k))


def lit(height, strength=6.0, depth=1.4):
    """Light on a relief: from the upper left, and dark in the hollows."""
    dx = (np.roll(height, -1, 1) - np.roll(height, 1, 1)) * strength
    dy = (np.roll(height, -1, 0) - np.roll(height, 1, 0)) * strength
    n = 1 / np.sqrt(1 + dx * dx + dy * dy)
    sun = np.clip((-dx * 0.42 - dy * 0.55 + 0.72) * n, 0, None) / 0.72
    hollow = np.clip(1 + (height - blur(height, 7)) * depth, 0.35, 1.25)
    return (0.45 + 0.55 * sun) * hollow


def rounded(dx, dy, w, h, r):
    """Distance to a rounded rectangle, negative inside."""
    qx, qy = np.abs(dx) - w / 2 + r, np.abs(dy) - h / 2 + r
    return np.hypot(np.maximum(qx, 0), np.maximum(qy, 0)) + np.minimum(np.maximum(qx, qy), 0) - r


def step(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def hexed(h):
    c = np.array([int(h[i:i + 2], 16) / 255 for i in (1, 3, 5)])
    return np.where(c <= 0.04045, c / 12.92, ((c + 0.055) / 1.055) ** 2.4)


def tones(which, palette):
    return np.array([hexed(h) for h in palette])[which]


def bricks(across, courses, joint, seed, palette, joint_tone, wear=1.0, bond=0.5, spread=0.1):
    """`joint` as a share of a course. Works in units of one course."""
    ratio = courses / across  # length of a brick in courses
    v = Y * courses
    row = np.floor(v).astype(int)
    u = X * across + np.where(row % 2, bond, 0)
    col = np.floor(u).astype(int) % across
    r = rng(seed)
    pick = lambda lo, hi: r.uniform(lo, hi, (courses, across))[row % courses, col]
    dx = (u - np.floor(u) - 0.5) * ratio + pick(-0.03, 0.03)
    dy = v - np.floor(v) - 0.5 + pick(-0.02, 0.02)
    ragged = (cloud(48, 48, seed + 5) - 0.5) * 0.12 * wear
    d = rounded(dx, dy, ratio - joint, 1 - joint, 0.12) + ragged
    face = 1 - step(-0.09, 0.02, d)
    grain = cloud(40, 40, seed + 9)
    pits = step(0.68, 0.8, noise(150, 150, seed + 3)) * wear
    height = face * (0.8 + pick(-0.15, 0.15)) + (grain - 0.5) * 0.25 * wear - pits * 0.12
    tone = tones(r.integers(0, len(palette), (courses, across))[row % courses, col], palette)
    tone = tone * (pick(1 - spread, 1 + spread) + (cloud(20, 20, seed + 2) - 0.5) * 0.5 * wear)[..., None]
    return tone * face[..., None] + hexed(joint_tone) * (0.85 + 0.3 * grain)[..., None] * (1 - face)[..., None], height


def grain(u, v, seed, knots=0.0):
    """Wood: fibres along u. Both run 0..1 over the surface."""
    def at(cx, cy, s):  # noise looked up at u, v instead of x, y
        r = rng(s).random((cy, cx))
        gx, gy = u * cx, v * cy
        x0, y0 = np.floor(gx).astype(int), np.floor(gy).astype(int)
        fx, fy = gx - x0, gy - y0
        fx, fy = fx * fx * (3 - 2 * fx), fy * fy * (3 - 2 * fy)
        g = lambda i, j: r[(y0 + j) % cy, (x0 + i) % cx]
        return (g(0, 0) * (1 - fx) + g(1, 0) * fx) * (1 - fy) + (g(0, 1) * (1 - fx) + g(1, 1) * fx) * fy
    wave = at(3, 10, seed) + 0.5 * at(6, 24, seed + 1)
    rings = 0.5 + 0.5 * np.sin((v * 22 + wave * 2.6) * 2 * np.pi)
    fibre = at(8, 130, seed + 2) * 0.6 + at(16, 250, seed + 3) * 0.4
    pores = step(0.72, 0.9, at(26, 250, seed + 4))
    return rings * 0.45 + fibre * 0.55, pores


def wood(seed=11):
    g, pores = grain(X, Y, seed)
    tone = hexed('#d9b27c') * (0.88 + 0.24 * g + 0.16 * (cloud(3, 5, seed + 8) - 0.5))[..., None]
    tone = tone * (1 - 0.1 * pores)[..., None]
    return tone, g * 0.05 - pores * 0.03


def planks(count, seed=23):
    """Straight boards along u, each `1 / count` wide, staggered."""
    v = Y * count
    row = np.floor(v).astype(int) % count
    r = rng(seed)
    shift = r.random(count)[row]
    u = (X + shift) % 1
    g, pores = grain((X + shift) % 1, (Y + r.random(count)[row]) % 1, seed)
    d = rounded(u - 0.5, (v - np.floor(v) - 0.5) / count, 1 - 0.004, 1 / count - 0.004, 0.002)
    face = 1 - step(-0.004, 0.001, d)
    tone = hexed('#d2ab78') * (r.uniform(0.86, 1.1, count)[row] * (0.88 + 0.26 * g) * (1 - 0.18 * pores))[..., None]
    return tone * (0.6 + 0.4 * face)[..., None], face * 0.3 + g * 0.03


def herringbone(cells=8, long=4, seed=31):
    """Boards of 1 x `long` cells laid at right angles; the tile is `cells` cells."""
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
    r = rng(seed)
    pick = lambda lo, hi, s: rng(seed + s).uniform(lo, hi, (cells, cells, 2))[b, a, lying.astype(int)]
    d = rounded(u - long / 2, v - 0.5, long - 0.03, 1 - 0.03, 0.02)
    face = 1 - step(-0.05, 0.01, d)
    g, pores = grain((u / cells * 0.9 + pick(0, 1, 1)) % 1, (v / cells * 0.9 + pick(0, 1, 2)) % 1, seed + 3)
    tone = hexed('#d8bd98') * (pick(0.88, 1.08, 3) * (0.92 + 0.18 * g) * (1 - 0.08 * pores))[..., None]
    warm = pick(-1, 1, 4)[..., None] * np.array([0.02, 0, -0.035])
    return tone * (1 + warm) * (0.8 + 0.2 * face)[..., None], face * 0.12 + g * 0.03


def plaster(seed=41):
    h = cloud(26, 26, seed, 4, 0.6)
    return np.ones((N, N, 1)) * hexed('#f0ede7') * (0.985 + 0.03 * cloud(3, 3, seed + 3))[..., None], h * 0.16


def tiles(seed=51, count=4):
    u, v = X * count, Y * count
    i, j = np.floor(u).astype(int), np.floor(v).astype(int)
    r = rng(seed)
    d = rounded(u - i - 0.5, v - j - 0.5, 0.965, 0.965, 0.03)
    face = 1 - step(-0.03, 0.005, d)
    tone = hexed('#e6e0d6') * (r.uniform(0.93, 1.05, (count, count))[j, i] + (cloud(6, 6, seed + 2) - 0.5) * 0.12)[..., None]
    # Terrazzo: chips of stone in the cement.
    for k, (cells, chip) in enumerate([(22, '#cfae9c'), (26, '#b3b2ab'), (34, '#f8f5ef'), (30, '#96918b')]):
        q = rng(seed + 60 + k)
        px, py, size = q.random((cells, cells)), q.random((cells, cells)), q.uniform(0.0, 0.36, (cells, cells))
        gx, gy = X * cells, Y * cells
        a, b = np.floor(gx).astype(int), np.floor(gy).astype(int)
        dx, dy = gx - a - 0.3 - 0.4 * px[b, a], gy - b - 0.3 - 0.4 * py[b, a]
        turn = px[b, a] * 6.28
        ex, ey = dx * np.cos(turn) - dy * np.sin(turn), dx * np.sin(turn) + dy * np.cos(turn)
        s = np.where(size[b, a] > 0.16, size[b, a], 0)
        inside = 1 - step(0, 0.06, np.abs(ex) * 0.9 + np.abs(ey) * 1.5 - s)
        inside = np.where(s > 0, inside, 0)[..., None]
        tone = tone * (1 - inside) + hexed(chip) * inside
    return tone * face[..., None] + hexed('#b9b2a6') * (1 - face)[..., None], face * 0.35


def concrete(seed=61):
    big = cloud(4, 4, seed, 5, 0.62)
    h = cloud(30, 30, seed + 7)
    d = np.minimum(np.abs(X - np.round(X)), np.abs(Y - np.round(Y)))
    joint = 1 - step(0.002, 0.006, d)
    pits = step(0.8, 0.9, noise(170, 170, seed + 9))
    tone = hexed('#c9c5be') * (0.8 + 0.42 * big)[..., None]
    return tone * (1 - 0.45 * joint - 0.12 * pits)[..., None], h * 0.12 - joint * 0.5


def paving(seed=71):
    tone, h = bricks(3, 6, 0.05, seed, ['#cfc7ba', '#c7beb0', '#d6cfc3', '#c2baad', '#cdc3b4'], '#a79d8e', 0.5, 0.5, 0.06)
    return tone, h * 0.45


def grass(seed=81):
    base = cloud(7, 7, seed, 4)
    blades, height = 0, 0
    for k in range(4):
        turn = [0.2, 0.9, 1.7, 2.5][k]
        # Whole steps across the tile keep the stripes seamless.
        a, b = int(round(np.cos(turn) * 5)), int(round(np.sin(turn) * 5))
        n = noise(128, 128, seed + 20 + k) * 0.6 + noise(220, 220, seed + 30 + k) * 0.4
        n = (n + np.roll(n, (b, a), (0, 1)) + np.roll(n, (-b, -a), (0, 1)) + np.roll(n, (2 * b, 2 * a), (0, 1))) / 4
        blades = np.maximum(blades, n)
    height = blades
    k = (blades - blades.min()) / (blades.max() - blades.min())
    dark, light = hexed('#6b9148'), hexed('#a3c069')
    tone = dark + (light - dark) * np.clip(k * 1.3 - 0.25 + (base - 0.5) * 0.7, 0, 1)[..., None]
    return tone, height * 0.9


def weave(threads=64, seed=91):
    u, v = X * threads, Y * threads
    i, j = np.floor(u).astype(int), np.floor(v).astype(int)
    over = (i + j) % 2 == 0
    a = np.sin((u - i) * np.pi)
    b = np.sin((v - j) * np.pi)
    h = np.where(over, b * (0.55 + 0.45 * a), a * (0.55 + 0.45 * b))
    r = rng(seed)
    t = np.where(over, r.uniform(0.86, 1.1, threads)[j % threads], r.uniform(0.86, 1.1, threads)[i % threads])
    return hexed('#d9d4cb') * (t * (0.94 + 0.12 * cloud(5, 5, seed)))[..., None], h * 0.45


def wicker(cells=16, seed=101):
    u, v = X * cells, Y * cells * 2
    i, j = np.floor(u).astype(int), np.floor(v).astype(int)
    shifted = u + (j % 2) * 1.0
    hump = np.abs(np.sin(shifted * np.pi / 2))
    rod = np.sin((v - j) * np.pi)
    r = rng(seed)
    h = rod * (0.35 + 0.65 * hump)
    tone = hexed('#c99a5b') * (r.uniform(0.82, 1.12, (cells * 2, cells))[j % (cells * 2), (np.floor(shifted / 2).astype(int)) % cells] * (0.62 + 0.45 * h))[..., None]
    return tone, h * 1.0


def glazed(seed=111):
    """Slim glazed wall tiles, stacked upright."""
    cols, rows = 10, 4
    u, v = X * cols, Y * rows
    i, j = np.floor(u).astype(int), np.floor(v).astype(int)
    r = rng(seed)
    d = rounded((u - i - 0.5) / cols * rows, v - j - 0.5, rows / cols - 0.05, 0.95, 0.05)
    face = 1 - step(-0.07, 0.01, d)
    cx, cy = u - i - 0.5, v - j - 0.5
    lean = r.uniform(-1, 1, (2, rows, cols))
    sheen = (cx * lean[0][j, i] + cy * lean[1][j, i]) * 0.3 + (cloud(9, 9, seed + 1) - 0.5) * 0.35
    tone = hexed('#e2ddd2') * (r.uniform(0.86, 1.1, (rows, cols))[j, i] + sheen)[..., None]
    return tone * face[..., None] + hexed('#c9c2b5') * (1 - face)[..., None], face * 0.35


def asphalt(seed=121):
    h = noise(210, 210, seed) * 0.6 + noise(120, 120, seed + 1) * 0.4
    tone = hexed('#8b8783') * (0.86 + 0.2 * cloud(5, 5, seed + 2) + 0.24 * (h - 0.5))[..., None]
    return tone, h * 0.35


BRICK = ['#a9573d', '#b16143', '#a0503a', '#b46a4c', '#984a37', '#a65b45']


def painted():
    """The same wall under a coat of paint."""
    _, height = bricks(4, 12, 0.17, 7, BRICK, '#d6c9ba')
    return np.ones((N, N, 1)) * hexed('#e9e5de'), height * 0.8


SURFACES = [
    ('plaster', plaster, 3.0),
    ('brick', lambda: bricks(4, 12, 0.17, 7, BRICK, '#d6c9ba', spread=0.06), 5.0),
    ('oak floor', herringbone, 5.0),
    ('wood', wood, 5.0),
    ('boards', lambda: planks(6), 5.0),
    ('tiles', tiles, 4.0),
    ('concrete', concrete, 4.0),
    ('paving', paving, 5.0),
    ('grass', grass, 3.0),
    ('weave', weave, 3.0),
    ('wicker', wicker, 3.0),
    ('glazed', glazed, 5.0),
    ('asphalt', asphalt, 3.0),
    ('painted', painted, 5.0),
]


def finish(tone, height, strength):
    out = tone * lit(height, strength)[..., None]
    # Around the same middle: half of full light, keeping the surface's own hue out of it.
    mean = out.reshape(-1, 3).mean(0)
    return np.clip(out / mean * 0.5, 0, 1)


if __name__ == '__main__':
    strip = []
    for name, make, strength in SURFACES:
        a = finish(*make(), strength)
        srgb = np.where(a <= 0.0031308, a * 12.92, 1.055 * a ** (1 / 2.4) - 0.055)
        strip.append((srgb * 255 + 0.5).astype(np.uint8))
        print(f'{name}: {a.std():.3f}')
    Image.fromarray(np.concatenate(strip)).save(sys.argv[1], quality=int(sys.argv[2]) if len(sys.argv) > 2 else 78, method=6)

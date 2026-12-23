"""
Sculpts the people of the 3D venue: big round heads, broad smooth locks of
hair, soft clothes. Shapes are pressed into clay (a grid of distances), meshed,
thinned out and shaded once.

    python people.py people.b64 [part ...]     (needs bpy, numpy, scipy, scikit-image, meshoptimizer, zopfli)

With names of parts behind it only those are made again; the others are taken
over from the file.

Everybody is sculpted standing, with the arms a little away from the body. What
is worn below the head is sculpted a second time sitting at a table, because
that is how guests are seen: `shirt_` is that shape, carried back into the
standing pose. Posed like `SITTING` it is exactly what was sculpted.

Clay: x to their left, y backwards, z up. The file: x to their left, y up,
z forwards. Metres.
"""
import base64
import json
import math
import sys
import zlib
from concurrent.futures import ProcessPoolExecutor
from itertools import repeat
from multiprocessing import get_context
from typing import Callable, NamedTuple
import numpy as np
import bpy
import meshoptimizer
import zopfli.zlib
from mathutils import Vector
from mathutils.bvhtree import BVHTree
from scipy.ndimage import map_coordinates, zoom
from scipy.sparse import coo_matrix, diags
from skimage.measure import marching_cubes

# Positions are stored as fractions of this.
REACH = 1.6

# Where people bend, standing: height, or distance from the middle and height.
# The same numbers as in `people.ts`.
HIP = 0.485
KNEE = 0.29
SHOULDER = (0.178, 0.792)
ELBOW = (0.2435, 0.676)
WRIST = (0.2614, 0.472)
NECK = 0.93
#: The middle of the skull; heads and hair are sculpted around it.
HEAD = np.array([0, -0.035, 1.085])
#: `SITTING` of `life.ts`.
SITTING = {'y': 0.06, 'lean': 0.04, 'arm': 0.67, 'spread': 0.1, 'elbow': 1.29}
TABLE, SEAT = 0.76, 0.525

HIPS, TORSO, SKULL, ARM_L, FORE_L, ARM_R, FORE_R, THIGH_L, SHIN_L, THIGH_R, SHIN_R, EYES = range(12)
TOP, BOTTOM, SKIN, HAIR, BROW, SHOE, WHITE, APRON, METAL, FOOD, EYE, SOLE, IRIS, LIP, CORD, GLINT = range(16)

TAU = 2 * math.pi


# Clay -----------------------------------------------------------------------
def _min(a, b, k):
    """The smaller one; within `k` of each other they melt together."""
    if k <= 0:
        return np.minimum(a, b)
    h = np.maximum(k - np.abs(a - b), 0) / k
    return np.minimum(a, b) - h * h * k * 0.25


class Clay:
    """Distances to a surface on a grid, negative inside."""

    def __init__(self, lo, hi, h=0.004):
        self.lo, self.h = np.array(lo, np.float32), h
        self.d = np.full(np.ceil((np.array(hi) - np.array(lo)) / h).astype(int) + 1, 0.3, np.float32)

    def _at(self, lo, hi):
        a = np.clip(((np.array(lo) - self.lo) / self.h).astype(int) - 1, 0, np.array(self.d.shape) - 1)
        b = np.clip(((np.array(hi) - self.lo) / self.h).astype(int) + 2, 1, np.array(self.d.shape))
        s = tuple(slice(i, j) for i, j in zip(a, b))
        g = [(np.arange(i, j, dtype=np.float32) * self.h + l).reshape([-1 if k == q else 1 for q in range(3)]) for k, (i, j, l) in enumerate(zip(a, b, self.lo))]
        return s, g

    def add(self, shape, k=0.0):
        f, lo, hi = shape
        s, g = self._at(lo - k - 0.03, hi + k + 0.03)
        self.d[s] = _min(self.d[s], f(*g), k)
        return self

    def cut(self, shape, k=0.0):
        f, lo, hi = shape
        s, g = self._at(lo - k - 0.02, hi + k + 0.02)
        self.d[s] = -_min(-self.d[s], f(*g), k)
        return self

    def within(self, shape, k=0.0):
        s, g = self._at(self.lo, self.lo + self.h * np.array(self.d.shape))
        self.d[s] = -_min(-self.d[s], -shape[0](*g), k)
        return self

    def grow(self, r):
        self.d -= r
        return self

    def copy(self):
        c = object.__new__(Clay)
        c.lo, c.h, c.d = self.lo, self.h, self.d.copy()
        return c

    def off(self, v):
        """How far corners are from the surface."""
        return map_coordinates(self.d, ((v - self.lo) / self.h).T, order=1, mode='nearest')

    def onto(self, x, y, z, lift=0.0):
        """Slides a point along y onto the front of the shape."""
        i = (np.array((x, y, z)) - self.lo) / self.h
        ix, iz = int(i[0]), int(i[2])
        u, w = i[0] - ix, i[2] - iz
        col = sum(self.d[ix + a, :, iz + b] * (u if a else 1 - u) * (w if b else 1 - w) for a in (0, 1) for b in (0, 1))
        k = int(np.argmax(col < 0))
        t = col[k - 1] / (col[k - 1] - col[k] + 1e-9)
        return np.array((x, self.lo[1] + (k - 1 + t) * self.h - lift, z))

    def mesh(self, calm=6):
        v, f, _, _ = marching_cubes(np.pad(self.d, 1, constant_values=0.3), 0.0)
        v = ((v - 1) * self.h + self.lo).astype(np.float32)
        # Takes the steps of the grid out without shrinking the shape (Taubin).
        i, j = np.concatenate([f[:, 0], f[:, 1], f[:, 2]]), np.concatenate([f[:, 1], f[:, 2], f[:, 0]])
        a = coo_matrix((np.ones(len(i) * 2, np.float32), (np.concatenate([i, j]), np.concatenate([j, i]))), (len(v), len(v))).tocsr()
        a.data[:] = 1
        a = diags(1 / np.maximum(np.asarray(a.sum(1)).ravel(), 1)).astype(np.float32) @ a
        for _ in range(calm):
            for s in (0.52, -0.54):
                v = v + s * (a @ v - v)
        return v.astype(np.float32), f.astype(np.int32)


def ball(c, r, turn=None):
    """Ellipsoid; the columns of `turn` are its axes."""
    c, r = np.array(c, np.float32), np.broadcast_to(np.array(r, np.float32), 3)
    m = max(r)

    def f(x, y, z):
        p = [x - c[0], y - c[1], z - c[2]]
        if turn is not None:
            p = [sum(p[i] * float(turn[i][j]) for i in range(3)) for j in range(3)]
        a = np.sqrt((p[0] / r[0]) ** 2 + (p[1] / r[1]) ** 2 + (p[2] / r[2]) ** 2)
        b = np.sqrt((p[0] / r[0] ** 2) ** 2 + (p[1] / r[1] ** 2) ** 2 + (p[2] / r[2] ** 2) ** 2)
        return (a * (a - 1) / np.maximum(b, 1e-6)).astype(np.float32)

    return f, c - m, c + m


def chain(points, radii, squash=None):
    """Round strand through points; `squash` = (axis, share) flattens it."""
    P = np.array(points, np.float32)
    R = np.broadcast_to(np.array(radii, np.float32), len(P)).copy()
    S = np.eye(3, dtype=np.float32)
    if squash:
        n = np.array(squash[0], np.float32)
        n /= np.linalg.norm(n)
        S = S + np.outer(n, n) * (1 / squash[1] - 1)
    Q = P @ S.T

    def f(x, y, z):
        if squash:
            x, y, z = [S[i][0] * x + S[i][1] * y + S[i][2] * z for i in range(3)]
        out = None
        for a, b, ra, rb in zip(Q[:-1], Q[1:], R[:-1], R[1:]):
            u = b - a
            t = np.clip(((x - a[0]) * u[0] + (y - a[1]) * u[1] + (z - a[2]) * u[2]) / max(float(u @ u), 1e-9), 0, 1)
            d = np.sqrt((x - a[0] - t * u[0]) ** 2 + (y - a[1] - t * u[1]) ** 2 + (z - a[2] - t * u[2]) ** 2) - (ra + (rb - ra) * t)
            out = d if out is None else np.minimum(out, d)
        return out.astype(np.float32)

    return f, P.min(0) - R.max(), P.max(0) + R.max()


def curve(points, radii, n=6):
    """The points of a smooth line through points, with its thickness."""
    A = np.column_stack([np.array(points, float), np.broadcast_to(np.array(radii, float), len(points))])
    A = np.vstack([2 * A[0] - A[1], A, 2 * A[-1] - A[-2]])
    out = []
    for i in range(1, len(A) - 2):
        p0, p1, p2, p3 = A[i - 1:i + 3]
        for t in np.linspace(0, 1, n, endpoint=False):
            out.append(0.5 * (2 * p1 + (p2 - p0) * t + (2 * p0 - 5 * p1 + 4 * p2 - p3) * t * t + (3 * p1 - p0 - 3 * p2 + p3) * t ** 3))
    out = np.array([*out, A[-2]])
    return out[:, :3], np.maximum(out[:, 3], 0.002)


def block(c, half, r=0.02):
    """Rounded box."""
    c, half = np.array(c, np.float32), np.array(half, np.float32)

    def f(x, y, z):
        q = [np.abs(p - o) - b + r for p, o, b in zip((x, y, z), c, half)]
        o = np.sqrt(np.maximum(q[0], 0) ** 2 + np.maximum(q[1], 0) ** 2 + np.maximum(q[2], 0) ** 2)
        return (o + np.minimum(np.maximum(np.maximum(q[0], q[1]), q[2]), 0) - r).astype(np.float32)

    return f, c - half, c + half


def turning(axis, a):
    c, s = math.cos(a), math.sin(a)
    return np.array({'x': ((1, 0, 0), (0, c, -s), (0, s, c)), 'y': ((c, 0, s), (0, 1, 0), (-s, 0, c)), 'z': ((c, -s, 0), (s, c, 0), (0, 0, 1))}[axis])


def folds(clay, seed, amount, scale):
    """Soft unevenness of cloth: a slow noise pushed into the surface."""
    n = np.array(clay.d.shape)
    k = np.maximum((n * clay.h * scale).astype(int), 3)
    z = zoom(np.random.default_rng(seed).standard_normal(k).astype(np.float32), n / k, order=3)[:n[0], :n[1], :n[2]]
    clay.d += np.clip(z, -1.5, 1.5) * amount


def creases(clay, P, R, spans, depth=0.02):
    """Creases across a sleeve; spans = [(place along it 0..1, half width, how many, height, side they are deepest on)]."""
    P, R = P.astype(np.float32), R.astype(np.float32)
    s, g = clay._at(P.min(0) - R.max() - depth, P.max(0) + R.max() + depth)
    d0 = clay.d[s]
    near = np.abs(d0) < depth
    q = np.stack(np.broadcast_arrays(*g), -1)[near]
    way, out, over = along(q, P, R)
    total = np.linalg.norm(P[1:] - P[:-1], axis=1).sum()
    add = np.zeros(len(q), np.float32)
    for place, half, n, h, side in spans:
        e = np.array(side, np.float32)
        e /= np.linalg.norm(e)
        z = (way - place * total) / half
        slant = 0.55 * (out @ np.cross(e, P[-1] - P[0]) / max(np.linalg.norm(P[-1] - P[0]), 1e-6))
        fold = np.sqrt(np.sin(np.pi * n * 0.5 * (z + slant * 0.7)) ** 2 + 0.03)
        w = np.exp(-(z ** 2) * 1.4) * (0.25 + 0.75 * (0.5 + 0.5 * (out @ e)) ** 1.2) * np.exp(-(np.maximum(over - 0.004, 0) / 0.02) ** 2)
        add += h * w * (0.62 - fold)
    d1 = d0.copy()
    d1[near] += add
    clay.d[s] = d1


def along(q, P, R):
    """For points around a strand: how far along it they are, which way out they lie and how far above its skin."""
    seg = np.linalg.norm(P[1:] - P[:-1], axis=1)
    at = np.concatenate([[0], np.cumsum(seg)])
    best, way, out = np.full(len(q), 9.0, np.float32), np.zeros(len(q), np.float32), np.zeros((len(q), 3), np.float32)
    for i in range(len(P) - 1):
        u = (P[i + 1] - P[i]) / max(seg[i], 1e-9)
        t = np.clip((q - P[i]) @ u, 0, seg[i])
        o = q - P[i] - t[:, None] * u
        l = np.linalg.norm(o, axis=1)
        d = l - (R[i] + (R[i + 1] - R[i]) * t / max(seg[i], 1e-9))
        w = d < best
        best[w], way[w], out[w] = d[w], at[i] + t[w], (o / np.maximum(l, 1e-6)[:, None])[w]
    return way, out, best


def ease(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


# Joints ---------------------------------------------------------------------
def on(joint):
    """The whole piece moves with one joint."""
    return lambda v: (np.full(len(v), joint), np.full(len(v), joint), np.zeros(len(v)))


def either(left, right):
    """The left one of a pair moves with one joint, the right one with another."""
    return lambda v: (np.where(v[:, 0] > 0, left, right), np.where(v[:, 0] > 0, left, right), np.zeros(len(v)))


def between(a, b, low, high):
    """From joint `b` below to joint `a` above."""
    return lambda v: (np.full(len(v), a), np.full(len(v), b), ease(high, low, v[:, 2]))


def leg(v):
    """Hips, thigh and shin of somebody who stands."""
    z, left = v[:, 2], v[:, 0] > 0
    thigh, shin = np.where(left, THIGH_L, THIGH_R), np.where(left, SHIN_L, SHIN_R)
    up = z > (HIP + KNEE) / 2
    return np.where(up, HIPS, thigh), np.where(up, thigh, shin), np.where(up, ease(HIP + 0.02, HIP - 0.07, z), ease(KNEE + 0.045, KNEE - 0.045, z))


def limbs(trunk, arms, up):
    """The body, and along both sleeves. `arms`: {side: (points, radii)}."""
    def f(v):
        n = len(v)
        a, b, w = np.full(n, TORSO), np.full(n, TORSO), np.zeros(n)
        body = trunk[0](v[:, 0], v[:, 1], v[:, 2])
        for s, (P, R) in arms.items():
            upper, fore = (ARM_L, FORE_L) if s > 0 else (ARM_R, FORE_R)
            mine = v[:, 0] * s > 0
            way, _, over = along(v, P.astype(np.float32), R.astype(np.float32))
            joint = lambda q: along(np.array([q], np.float32), P.astype(np.float32), R.astype(np.float32) * 0)[0][0]
            shoulder, elbow = joint((s * SHOULDER[0], 0, SHOULDER[1] + up)), joint(P[2 * 6])
            arm = ease(shoulder - 0.045, shoulder + 0.05, way) * ease(-0.012, 0.022, body - over)
            low = (way > shoulder + 0.05) & (arm > 0.98)
            a = np.where(mine, np.where(low, upper, TORSO), a)
            b = np.where(mine, np.where(low, fore, upper), b)
            w = np.where(mine, np.where(low, ease(elbow - 0.045, elbow + 0.045, way), arm), w)
        return a, b, w
    return f


# What a part is made of -------------------------------------------------------
class Cut(NamedTuple):
    """A finished mesh."""
    points: np.ndarray
    normals: np.ndarray
    faces: np.ndarray


class Piece(NamedTuple):
    #: Fine mesh and how many triangles it may keep near by and far away, or two finished cuts.
    shape: tuple | None
    near: int | Cut
    far: int | Cut | None
    tone: int
    limb: Callable = on(SKULL)
    #: Rosy places: [(where, how wide, how much)].
    blush: list = []
    #: Shade it has anyway.
    own: Callable | None = None


def soft(clay, tone, near, far, limb=on(SKULL), blush=(), hidden=None):
    """`hidden`: which corners nobody can ever see."""
    v, f = clay.mesh()
    if hidden is not None:
        f = f[~hidden(v)[f].all(1)]
    return Piece(tidy(v, f), near, far, tone, limb, list(blush))


def tidy(v, f):
    used = np.unique(f)
    where = np.zeros(len(v), int)
    where[used] = np.arange(len(used))
    return v[used], where[f]


def tube(points, r, sides=3, closed=False, taper=None):
    """A wire."""
    P = np.array(points, float)
    n = len(P)
    T = np.roll(P, -1, 0) - np.roll(P, 1, 0) if closed else np.gradient(P, axis=0)
    T /= np.linalg.norm(T, axis=1)[:, None]
    up = np.array((0, -1.0, 0.02))
    A = np.cross(T, up)
    A /= np.linalg.norm(A, axis=1)[:, None]
    B = np.cross(A, T)
    a = (np.arange(sides) + 0.5) / sides * TAU
    N = np.cos(a)[None, :, None] * A[:, None] + np.sin(a)[None, :, None] * B[:, None]
    q = P[:, None] + N * (r * (np.ones(n) if taper is None else np.array(taper)))[:, None, None]
    f = []
    for i in range(n if closed else n - 1):
        for j in range(sides):
            c = [i * sides + j, i * sides + (j + 1) % sides, ((i + 1) % n) * sides + j, ((i + 1) % n) * sides + (j + 1) % sides]
            f += [(c[0], c[2], c[3]), (c[0], c[3], c[1])]
    return Cut(q.reshape(-1, 3), N.reshape(-1, 3), np.array(f))


def joined(cuts):
    start = np.cumsum([0] + [len(c.points) for c in cuts])
    return Cut(np.concatenate([c.points for c in cuts]), np.concatenate([c.normals for c in cuts]), np.concatenate([c.faces + s for c, s in zip(cuts, start)]))


# Head -----------------------------------------------------------------------
#: Middle of an eye and half its opening.
EYE_X, EYE_Z, EYE_W = 0.080, -0.020, 0.0265


def skull():
    c = Clay((-0.30, -0.30, -0.27), (0.30, 0.27, 0.29), 0.0026)
    c.add(ball((0, 0.012, 0.028), (0.222, 0.214, 0.222)))
    c.add(ball((0, -0.055, -0.075), (0.196, 0.166, 0.132)), 0.075)
    for s in (-1, 1):
        c.add(ball((s * 0.098, -0.105, -0.088), (0.098, 0.088, 0.082)), 0.055)
    c.add(ball((0, -0.112, -0.146), (0.082, 0.072, 0.052)), 0.05)
    c.add(ball((0, -0.232, -0.056), (0.0240, 0.0265, 0.0208)), 0.022)
    return c


SKULL_CLAY = skull()


def head():
    c = SKULL_CLAY.copy()
    for s in (-1, 1):
        tilt = turning('z', s * -0.42) @ turning('y', s * 0.10)
        c.add(ball((s * 0.232, 0.022, -0.03), (0.026, 0.049, 0.062), tilt), 0.018)
        c.cut(ball((s * 0.258, 0.004, -0.026), (0.018, 0.028, 0.040), tilt), 0.014)
        c.add(ball((s * 0.236, 0.006, -0.026), (0.013, 0.014, 0.02), tilt), 0.012)
    c.add(chain([(0, 0.036, -0.12), (0, 0.036, -0.27)], (0.076, 0.070)), 0.03)
    rosy = [((s * 0.135, -0.165, -0.082), (0.062, 0.07, 0.045), 0.42) for s in (-1, 1)]
    rosy += [((0, -0.262, -0.058), (0.03, 0.03, 0.026), 0.34)] + [((s * 0.25, 0.012, -0.03), (0.03, 0.045, 0.055), 0.45) for s in (-1, 1)]
    # Every style of hair covers the crown.
    crown = lambda v: ((v[:, 1] > -0.02) & (v[:, 2] > 0.05) & (np.abs(v[:, 0]) < 0.225)) | (v[:, 2] > 0.185) | (v[:, 2] < -0.265)
    return [soft(c, SKIN, 660, 210, blush=rosy, hidden=crown)]


def oval(c, r, o, d):
    """How far it is from `o` along `d` to the edge of an ellipse."""
    p, q = (o - c) / r, d / r
    a, b, e = (q * q).sum(-1), (p * q).sum(-1), (p * p).sum(-1) - 1
    return (-b + np.sqrt(np.maximum(b * b - a * e, 0))) / a


def face(lashes):
    """Eyes, brows and mouth, laid flat onto the face: nothing stands out of it."""
    near, far = [], []
    lift = 0.0011

    def laid(q, s, more=0.0):
        """From the plane of an eye onto the face."""
        slope = math.cos(math.atan2(SKULL_CLAY.onto(s * (EYE_X + 0.02), 0, EYE_Z)[1] - SKULL_CLAY.onto(s * (EYE_X - 0.02), 0, EYE_Z)[1], 0.04))
        return np.array([SKULL_CLAY.onto(s * EYE_X + x * slope, 0, EYE_Z + z, lift + more) for x, z in q])

    def flat(q, f, s, more=0.0):
        p = laid(q, s, more)
        # Lit like a shallow ball.
        x, z = np.array(q).T
        out = laid([(0.012, 0), (-0.012, 0)], s)
        side = np.cross((out[0] - out[1]) / np.linalg.norm(out[0] - out[1]), (0, 0, 1.0))
        n = side + np.outer(x, (out[0] - out[1]) / np.linalg.norm(out[0] - out[1])) * 9 + np.outer(z, (0, 0, 1)) * 9
        return Cut(p, n / np.linalg.norm(n, axis=1)[:, None], np.array(f))

    def ring(inner, outer, a, s, more=0.0):
        """A band between two edges around the pupil, without the places where it has no width."""
        n = len(a)
        d = np.stack([np.cos(a), np.sin(a)], -1)
        q = np.concatenate([MID + d * inner[:, None], MID + d * outer[:, None]])
        f = []
        for i in range(n):
            j = (i + 1) % n
            if outer[i] - inner[i] > 1e-5 or outer[j] - inner[j] > 1e-5:
                f += [(i, n + i, n + j), (i, n + j, j)]
        return flat(q, f, s, more)

    def disc(edge, a, s, more=0.0, mid=None):
        mid = MID if mid is None else mid
        q = np.concatenate([[mid], mid + np.stack([np.cos(a), np.sin(a)], -1) * edge[:, None]])
        n = len(a)
        return flat(q, [(0, 1 + i, 1 + (i + 1) % n) for i in range(n)], s, more)

    lid = 0.0 if lashes else 0.12
    open_, tall = np.array((EYE_W, EYE_W * (1 - 0.30 * lid))), -lid * 0.006
    MID = np.array((0.0, 0.0045))
    made = {k: [[], []] for k in ('eye', 'iris', 'white', 'glint')}
    for s in (-1, 1):
        for cut, n in ((0, 18), (1, 10)):
            a = np.arange(n) / n * TAU
            d = np.stack([np.cos(a), np.sin(a)], -1)
            whole = oval(np.array((0, tall)), open_, MID, d)
            edge = lambda c, r: np.minimum(oval(np.array(c), np.array(r), MID, d), whole)
            pupil, iris, dark = edge(MID, (0.0148, 0.0172)), edge((0, -0.0012), (0.0176, 0.0232)), edge((0, 0), (0.0205, 0.0268))
            if cut:
                made['eye'][1].append(disc(dark, a, s))
            else:
                made['eye'][0] += [disc(pupil, a, s), ring(iris, dark, a, s)]
                made['iris'][0].append(ring(pupil, iris, a, s))
            made['white'][cut].append(ring(dark, whole, a, s))
            b = np.arange(3 if cut else 8) / (3 if cut else 8) * TAU + 0.5
            made['glint'][cut].append(disc(np.full(len(b), 0.0062 if cut else 0.0050), b, s, 0.0006, np.array((0.0070, 0.0112))))
            if not cut:
                b = np.arange(6) / 6 * TAU
                made['glint'][cut].append(disc(np.full(6, 0.0023), b, s, 0.0006, np.array((-0.0066, -0.0118))))
        # The upper lid: a soft dark line, with a flick at the end.
        t = np.linspace(0.16, math.pi - 0.16, 11)
        if s < 0:
            t = math.pi - t
        rim = np.stack([(EYE_W + 0.0005) * np.cos(t), (open_[1] + 0.0004) * np.sin(t) + tall], -1)
        w = (0.35 + 0.75 * np.sin(t)) * (0.0027 if lashes else 0.0022)
        if lashes:
            rim, w = np.concatenate([[rim[0] + (s * 0.0105, 0.0050)], rim]), np.concatenate([[0.0004], w])
        out = np.gradient(rim, axis=0)
        out = np.stack([out[:, 1], -out[:, 0]], -1) * s
        out /= np.linalg.norm(out, axis=1)[:, None]
        q = np.concatenate([rim - out * w[:, None], rim + out * w[:, None]])
        n = len(rim)
        order = lambda i: [(i, n + i, n + i + 1), (i, n + i + 1, i + 1)] if s > 0 else [(i, n + i + 1, n + i), (i, i + 1, n + i + 1)]
        made['eye'][0].append(flat(q, [k for i in range(n - 1) for k in order(i)], s, 0.0004))
    darker = lambda v: 0.62 + 0.36 * ease(EYE_Z + EYE_W, EYE_Z - 0.4 * EYE_W, v[:, 2])
    parts = [Piece(None, joined(made[k][0]), joined(made[k][1]) if made[k][1] else None, tone, on(EYES), own=own)
             for k, tone, own in (('eye', EYE, None), ('iris', IRIS, None), ('white', WHITE, darker), ('glint', GLINT, None))]
    # Brows.
    c = Clay((-0.18, -0.27, 0.02), (0.18, -0.12, 0.13), 0.0022)
    up = 0.003
    for s in (-1, 1):
        r = (0.0062, 0.0074, 0.0060, 0.003) if lashes else (0.0086, 0.0104, 0.0088, 0.0042)
        p, r = curve([(s * 0.038, -0.2235, 0.080 + up), (s * 0.076, -0.2165, 0.083 + up), (s * 0.113, -0.196, 0.077 + up), (s * 0.141, -0.170, 0.056 + up)], r)
        c.add(chain([SKULL_CLAY.onto(x, y, z, 0.001) for x, y, z in p], r, ((s * 0.3, -1, 0.1), 0.62)))
    parts.append(soft(c, BROW, 92, 28, hidden=lambda v: SKULL_CLAY.off(v) < -0.002))
    # Mouth.
    smile = 1.3 if lashes else 1.1
    for n in (11, 5):
        t = np.linspace(-1, 1, n)
        mid = np.stack([t * (0.036 + 0.012 * smile), -0.111 + 0.013 * smile * t * t], -1)
        w = (0.35 + 0.8 * (1 - np.abs(t) ** 2.2)) * 0.0032
        p = np.array([SKULL_CLAY.onto(x, 0, z + k * h, lift) for k in (-1, 1) for (x, z), h in zip(mid, w)])
        f = [k for i in range(n - 1) for k in ((i, i + 1, n + i + 1), (i, n + i + 1, n + i))]
        (near if n == 11 else far).append(Cut(p, np.tile((0, -1.0, 0), (len(p), 1)), np.array(f)))
    parts.append(Piece(None, near[0], far[0], LIP))
    return parts


def glasses():
    def wires(n, k):
        out = []
        for s in (-1, 1):
            a = np.arange(n) / n * TAU
            mid, q = np.array((s * 0.0845, -0.262, -0.014)), turning('z', s * 0.13)
            out.append(tube([mid + q @ (math.cos(t) * 0.066, 0, math.sin(t) * 0.0647) for t in a], 0.0044 if k else 0.0052, closed=True))
            j = mid + q @ (s * 0.066, 0, 0.012)
            side = [j, j + (s * 0.008, 0.012, 0.002), (s * 0.236, -0.10, 0.004), (s * 0.243, 0.0, 0.006)]
            out.append(tube(side if k else [side[0], side[3]], 0.0042 if k else 0.0050))
        bridge = [(-0.021, -0.272, -0.006), (-0.008, -0.279, 0.004), (0.008, -0.279, 0.004), (0.021, -0.272, -0.006)]
        return joined(out + [tube(bridge if k else bridge[::3], 0.0042 if k else 0.0050)])
    return [Piece(None, wires(24, 1), wires(13, 0), METAL)]


# Hair -----------------------------------------------------------------------
def on_skull(x, y, z, k=1.0):
    """A place on the scalp in the direction of a point."""
    d = np.array((x, y - 0.022, z - 0.036))
    return tuple(np.array((0, 0.022, 0.036)) + d / np.linalg.norm(d) * 0.234 * k)


EARS = [(ball((s * 0.25, 0.012, -0.045), (0.05, 0.062, 0.075)), 0.01) for s in (-1, 1)]


def hair(cap, cuts, locks, near, far, k=0.0045, low=-0.30, limb=on(SKULL)):
    """A cap, open where the face is, with broad locks laid over it."""
    c = Clay((-0.33, -0.31, low), (0.33, 0.32, 0.42), 0.0038)
    for s in cap:
        c.add(s, 0.02)
    for s, q in cuts:
        c.cut(s, q)
    for p, r in locks:
        c.add(chain(*curve(p, r, 9)), k)
    return [soft(c, HAIR, near, far, limb, hidden=lambda v: SKULL_CLAY.off(v) < -0.005)]


NAPE = (block((0, 0, -0.29), (0.4, 0.4, 0.17), 0.03), 0.02)


def quiff():
    """Parted on their left, swept over in broad locks."""
    cap = [ball((0, 0.026, 0.040), (0.240, 0.234, 0.234)), ball((0.02, -0.055, 0.165), (0.150, 0.110, 0.085)), ball((0.130, -0.03, 0.150), (0.080, 0.110, 0.070))]
    return hair(cap, [(block((0, -0.27, -0.100), (0.34, 0.215, 0.228), 0.05), 0.02), NAPE, *EARS], [
        ([(0.118, -0.176, 0.150), (0.072, -0.206, 0.186), (0.008, -0.222, 0.206), (-0.060, -0.216, 0.196), (-0.112, -0.190, 0.160)], (0.022, 0.040, 0.049, 0.045, 0.016)),
        ([(0.120, -0.140, 0.186), (0.050, -0.176, 0.232), (-0.040, -0.188, 0.244), (-0.126, -0.158, 0.208), (-0.186, -0.106, 0.130)], (0.028, 0.045, 0.054, 0.049, 0.018)),
        ([(0.124, -0.092, 0.206), (0.045, -0.118, 0.252), (-0.056, -0.120, 0.260), (-0.150, -0.080, 0.206), (-0.214, -0.028, 0.104)], (0.032, 0.048, 0.056, 0.052, 0.022)),
        ([(0.120, -0.034, 0.216), (0.030, -0.048, 0.254), (-0.078, -0.042, 0.246), (-0.168, 0.002, 0.180), (-0.222, 0.050, 0.062)], (0.036, 0.050, 0.058, 0.054, 0.028)),
        ([(0.108, 0.030, 0.212), (0.015, 0.030, 0.244), (-0.088, 0.044, 0.222), (-0.172, 0.088, 0.130), (-0.200, 0.128, -0.005)], (0.040, 0.052, 0.058, 0.054, 0.030)),
        ([(0.080, 0.096, 0.190), (-0.005, 0.108, 0.212), (-0.090, 0.130, 0.166), (-0.142, 0.164, 0.058), (-0.128, 0.178, -0.065)], (0.042, 0.054, 0.058, 0.054, 0.030)),
        ([(0.142, -0.150, 0.148), (0.186, -0.120, 0.116), (0.212, -0.072, 0.062), (0.224, -0.040, 0.000)], (0.026, 0.040, 0.036, 0.014)),
        ([(0.140, -0.098, 0.186), (0.194, -0.064, 0.146), (0.226, -0.004, 0.088), (0.230, 0.052, 0.018)], (0.032, 0.047, 0.045, 0.020)),
        ([(0.138, -0.036, 0.206), (0.194, 0.006, 0.158), (0.220, 0.070, 0.082), (0.206, 0.122, -0.020)], (0.036, 0.050, 0.049, 0.026)),
        ([(0.124, 0.034, 0.206), (0.170, 0.090, 0.146), (0.180, 0.146, 0.050), (0.148, 0.172, -0.062)], (0.038, 0.052, 0.052, 0.028)),
        ([(0.084, 0.098, 0.190), (0.104, 0.158, 0.114), (0.096, 0.198, 0.006), (0.060, 0.202, -0.086)], (0.040, 0.054, 0.055, 0.030)),
        ([(0.000, 0.130, 0.184), (0.004, 0.190, 0.096), (-0.010, 0.212, -0.012), (-0.040, 0.202, -0.095)], (0.044, 0.056, 0.057, 0.032)),
    ], 960, 330)


def crop():
    """Short all round, the top brushed forward in broad locks."""
    cap = [ball((0, 0.026, 0.040), (0.243, 0.238, 0.238)), ball((0, -0.075, 0.150), (0.170, 0.110, 0.075))]
    L = []
    for x, tip, drop in ((-0.176, -0.196, 0.066), (-0.112, -0.138, 0.090), (-0.036, -0.056, 0.084), (0.044, 0.034, 0.094), (0.118, 0.118, 0.080), (0.180, 0.188, 0.058)):
        L.append(([on_skull(x * 0.45, 0.090, 0.25, 0.99), on_skull(x * 0.72, 0.0, 0.25, 1.040), on_skull(x, -0.115, 0.195, 1.055), on_skull(tip, -0.172 + abs(x) ** 2 * 2.4, drop + 0.052, 1.035), on_skull(tip * 1.02, -0.190 + abs(x) ** 2 * 2.4, drop, 0.985)], (0.034, 0.050, 0.052, 0.042, 0.016)))
    for s in (-1, 1):
        for a, b in ((0.0, 0.05), (0.09, 0.13), (0.16, 0.17)):
            L.append(([on_skull(s * 0.12, 0.06 + a, 0.22, 1.0), on_skull(s * 0.2, 0.05 + b, 0.13, 1.015), on_skull(s * 0.22, 0.05 + b, 0.02, 1.0)], (0.034, 0.046, 0.024)))
    return hair(cap, [(block((0, -0.27, -0.110), (0.34, 0.215, 0.235), 0.05), 0.02), NAPE, *EARS], L, 800, 270, 0.016)


def curtains(q, end):
    """A fringe: two broad locks to each side, from the parting down past the temples."""
    L = [([on_skull(q + 0.012, -0.150, 0.210, 0.97), on_skull(-0.028, -0.176, 0.196, 0.985), on_skull(-0.110, -0.170, 0.142, 0.985), on_skull(-0.176, -0.132, 0.062, 0.985), on_skull(-0.212, -0.080, -0.030, 0.975)], (0.018, 0.034, 0.037, 0.031, end)),
         ([on_skull(q + 0.014, -0.106, 0.226, 0.975), on_skull(-0.036, -0.130, 0.220, 1.0), on_skull(-0.132, -0.118, 0.168, 1.0), on_skull(-0.200, -0.074, 0.078, 0.995), on_skull(-0.226, -0.030, -0.018, 0.975)], (0.020, 0.036, 0.040, 0.035, end + 0.003)),
         ([on_skull(q + 0.002, -0.150, 0.210, 0.97), on_skull(q + 0.050, -0.172, 0.176, 0.985), on_skull(0.144, -0.152, 0.112, 0.985), on_skull(0.192, -0.112, 0.036, 0.980), on_skull(0.215, -0.076, -0.036, 0.972)], (0.018, 0.031, 0.033, 0.027, end - 0.001)),
         ([on_skull(q, -0.106, 0.226, 0.975), on_skull(q + 0.062, -0.126, 0.206, 1.0), on_skull(0.166, -0.100, 0.138, 1.0), on_skull(0.212, -0.056, 0.052, 0.992), on_skull(0.228, -0.026, -0.022, 0.975)], (0.020, 0.034, 0.037, 0.031, end + 0.002))]
    return L


FOREHEAD = (ball((0, -0.225, -0.045), (0.205, 0.150, 0.225)), 0.012)
CHEEKS = (block((0, -0.30, -0.17), (0.34, 0.23, 0.17), 0.05), 0.02)


def bun():
    """A soft fringe, the rest combed back and coiled up."""
    L = curtains(0.045, 0.012)
    # Over the crown to the bun; each lock starts beneath the fringe.
    for x, y, z in ((-0.19, -0.02, 0.120), (-0.150, -0.055, 0.176), (-0.095, -0.070, 0.216), (-0.035, -0.078, 0.236), (0.030, -0.078, 0.238), (0.092, -0.064, 0.220), (0.146, -0.044, 0.180), (0.188, -0.012, 0.124)):
        L.append(([on_skull(x, y, z, 0.955), on_skull(x * 0.82, y * 0.3 + 0.020, z + 0.012, 0.995), on_skull(x * 0.42, 0.078, z * 0.35 + 0.166, 1.005), (x * 0.10, 0.128, 0.258)], (0.022, 0.031, 0.031, 0.024)))
    for a in np.linspace(-1.35, 1.35, 9):
        x, y = math.sin(a), math.cos(a)
        L.append(([on_skull(0.20 * x, 0.155 * y + 0.03, -0.080, 0.95), on_skull(0.226 * x, 0.19 * y + 0.035, 0.04, 0.995), on_skull(0.14 * x, 0.165 * y + 0.03, 0.165, 1.0), (0.02 * x, 0.137, 0.250)], (0.020, 0.033, 0.031, 0.022)))
    a = np.linspace(0, TAU * 1.15, 12)
    L.append(([(math.cos(t) * 0.054, 0.135 + math.sin(t) * 0.052, 0.288 + 0.010 * i / 12) for i, t in enumerate(a)], np.linspace(0.046, 0.038, 12)))
    L.append(([(math.cos(t + 2) * 0.027, 0.135 + math.sin(t + 2) * 0.026, 0.326 + 0.008 * i / 12) for i, t in enumerate(a[:9])], np.linspace(0.037, 0.031, 9)))
    ring = lambda n: tube([(math.cos(t) * 0.062, 0.133 + math.sin(t) * 0.062, 0.258) for t in np.arange(n) / n * TAU], 0.013, 4, closed=True)
    ears = [(ball((s * 0.25, 0.006, -0.05), (0.05, 0.058, 0.07)), 0.01) for s in (-1, 1)]
    return hair([ball((0, 0.024, 0.036), (0.234, 0.228, 0.228))], [FOREHEAD, (block((0, 0, -0.30), (0.4, 0.4, 0.16), 0.03), 0.02), CHEEKS, *ears], L, 980, 340, 0.006) + [Piece(None, ring(16), ring(8), CORD)]


def falling(low, tip, n, start, back=0.0):
    """Locks from the crown down the sides and the back, `low` below the middle of the head, close to each other. `back`: how far they lie over a hood."""
    L = []
    for i, a in enumerate(np.linspace(-math.pi + start, math.pi - start, n)):
        x, y = math.sin(a), math.cos(a)
        end = low + 0.007 * math.sin(i * 2.4)
        b = back * max(y, 0)
        L.append(([on_skull(0.045 * x + 0.012, 0.045 * y + 0.036, 0.25, 0.985), on_skull(0.2 * x, 0.2 * y + 0.022, 0.14, 1.005), (0.234 * x, 0.022 + 0.226 * y, -0.01), (0.236 * x, 0.026 + 0.224 * y + b * 0.7, end * 0.55), (0.236 * x * tip, 0.026 + 0.222 * tip * y + b, end)], (0.034, 0.043, 0.047, 0.047, 0.030)))
    return L


def fall(low, tip, back=0.0):
    """What lies beneath those locks: open to the front, closed behind."""
    c = np.array([(0, 0.026, 0.04), (0, 0.028 + back * 0.5, low * 0.6), (0, 0.030 + back, low + 0.045)])
    return chain(c, (0.226, 0.226, 0.224 * tip))


#: The face and the throat stay free.
OPEN = [FOREHEAD, (block((0, -0.30, -0.24), (0.202, 0.262, 0.27), 0.06), 0.02)]


def bob():
    """A fringe, and hair to the chin that turns inwards."""
    return hair([ball((0, 0.024, 0.036), (0.236, 0.232, 0.230)), fall(-0.175, 0.92)], OPEN, curtains(-0.040, 0.018) + falling(-0.180, 0.90, 14, 1.12), 960, 330, 0.010)


def long():
    """Hair that falls over the shoulders."""
    return hair([ball((0, 0.024, 0.036), (0.236, 0.232, 0.230)), fall(-0.330, 0.90, 0.045)], OPEN, curtains(0.030, 0.018) + falling(-0.335, 0.90, 14, 1.12, 0.050), 1000, 340, 0.010, -0.42,
                between(SKULL, TORSO, -0.36, -0.14))


def curls():
    """A mop of soft balls."""
    cap = [ball((0, 0.026, 0.042), (0.238, 0.234, 0.234))]
    c = Clay((-0.33, -0.31, -0.30), (0.33, 0.33, 0.36), 0.0038)
    c.add(cap[0])
    for s, q in [(block((0, -0.27, -0.105), (0.34, 0.215, 0.235), 0.05), 0.02), NAPE, *EARS]:
        c.cut(s, q)
    n = 58
    for i in range(n):
        z = 1 - 1.52 * (i + 0.5) / n
        q, a = math.sqrt(1 - z * z), i * 2.39996
        d = np.array((math.cos(a) * q, math.sin(a) * q, z))
        r = 0.052 + 0.008 * math.sin(i * 7.3)
        at = np.array((0, 0.024, 0.044)) + d * 0.232
        # Not over the face or the ears.
        if (at[1] < -0.04 and at[2] < 0.135) or (abs(at[0]) > 0.17 and at[2] < 0.045 and -0.09 < at[1] < 0.10) or at[2] < -0.115:
            continue
        c.add(ball(at, r), 0.010)
    return [soft(c, HAIR, 1040, 340, hidden=lambda v: SKULL_CLAY.off(v) < -0.005)]


def beard():
    c = SKULL_CLAY.copy().grow(0.0125)
    c.within(ball((0, -0.115, -0.175), (0.236, 0.185, 0.150)), 0.02)
    c.cut(ball((0, -0.250, -0.030), (0.150, 0.110, 0.062)), 0.02)
    c.cut(ball((0, -0.235, -0.104), (0.052, 0.050, 0.0155)), 0.008)
    return [soft(c, HAIR, 300, 110, hidden=lambda v: SKULL_CLAY.off(v) < -0.004)]


# Hats -----------------------------------------------------------------------
def toque():
    """A cook's hat, a band and a soft crown, and the short hair below it."""
    back = turning('x', 0.10)
    at = lambda x, y, z: tuple(back @ np.array((x, y, z)))
    c = Clay((-0.33, -0.33, 0.05), (0.33, 0.36, 0.60), 0.0045)
    c.add(chain([at(0, 0.014, 0.10), at(0, 0.014, 0.265)], (0.238, 0.226)))
    c.cut(block((0, 0, -0.02), (0.5, 0.5, 0.130), 0.02), 0.012)
    for i in range(9):
        a = i / 9 * TAU
        c.add(ball(at(math.sin(a) * 0.112, 0.014 + math.cos(a) * 0.112, 0.352), (0.116, 0.116, 0.092)), 0.014)
    c.add(ball(at(0, 0.014, 0.388), (0.160, 0.160, 0.088)), 0.03)
    h = Clay((-0.33, -0.31, -0.30), (0.33, 0.32, 0.22), 0.0045)
    h.add(ball((0, 0.026, 0.040), (0.231, 0.229, 0.231)))
    for shape, k in [(block((0, -0.27, -0.110), (0.34, 0.215, 0.60), 0.05), 0.02), NAPE, *EARS, (block((0, 0, 0.42), (0.5, 0.5, 0.28), 0.01), 0.004)]:
        h.cut(shape, k)
    return [soft(c, WHITE, 520, 180), soft(h, HAIR, 220, 80, hidden=lambda v: (SKULL_CLAY.off(v) < -0.004) | (v[:, 2] > 0.125))]


def helmet():
    c = Clay((-0.32, -0.40, -0.16), (0.32, 0.33, 0.36), 0.0045)
    c.add(ball((0, 0.022, 0.050), (0.268, 0.262, 0.262)))
    c.cut(block((0, 0, -0.26), (0.5, 0.5, 0.19), 0.02), 0.02)
    c.cut(block((0, -0.30, -0.10), (0.215, 0.20, 0.225), 0.07), 0.014)
    c.add(chain([(-0.13, -0.225, 0.142), (0, -0.262, 0.155), (0.13, -0.225, 0.142)], (0.020, 0.030, 0.020), ((0, 0.35, 1), 0.55)), 0.03)
    return [soft(c, APRON, 460, 170, hidden=lambda v: SKULL_CLAY.off(v) < 0.004)]


# Hands ----------------------------------------------------------------------
def hand(wrist, along_, up, side, curl=0.35, spread=0.10, point=False, thumb=0.6):
    """`along_`: from the wrist to the fingers, `up`: back of the hand, `side`: +1 when the thumb lies towards along x up."""
    f = np.array(along_, float)
    f /= np.linalg.norm(f)
    n = np.array(up, float)
    n -= f * (n @ f)
    n /= np.linalg.norm(n)
    a = np.cross(f, n) * side
    w = np.array(wrist, float)
    P = lambda i, j, k: w + f * i + a * j + n * k
    c = Clay(w - 0.17, w + 0.17, 0.0030)
    c.add(chain([P(-0.03, 0, 0), P(0.02, 0, 0)], (0.030, 0.031)))
    c.add(ball(P(0.045, 0.0, 0.002), (0.046, 0.042, 0.0235), np.column_stack([f, a, n])), 0.018)
    for i in range(4):
        long_, r = (0.058, 0.064, 0.060, 0.048)[i], (0.0125, 0.0128, 0.0122, 0.0108)[i]
        q = curl if not point else curl * (1.5 if i else 0.18)
        d = f + a * (1.5 - i) * spread * 0.66
        d /= np.linalg.norm(d)
        p = [P(0.052, (0.0305 - i * 0.0205) * 0.9, 0.003)]
        p.append(p[0] + d * 0.026)
        bent = 0
        for k, share in enumerate((0.42, 0.34, 0.28)):
            bent += q * (0.7, 1.0, 0.8)[k]
            p.append(p[-1] + (d * math.cos(bent) - n * math.sin(bent)) * long_ * share)
        c.add(chain(p, [r * 1.08, r * 1.04, r, r * 0.97, r * 0.90]), 0.0055)
    t = [P(0.012, 0.022, -0.004), P(0.038, 0.044, -0.008), P(0.038 + 0.028 * math.cos(thumb), 0.044 + 0.028 * math.sin(thumb), -0.012), P(0.038 + 0.052 * math.cos(thumb * 0.8), 0.044 + 0.050 * math.sin(thumb * 0.8), -0.014)]
    c.add(chain(t, (0.017, 0.0155, 0.0138, 0.0118)), 0.012)
    return soft(c, SKIN, 170, 46, either(FORE_L, FORE_R), [(P(0.12, 0.0, -0.02), (0.05,) * 3, 0.30)])


def shoes(at, limb):
    o = []
    for x, y in at:
        c = Clay((x - 0.09, y - 0.18, 0.0), (x + 0.09, y + 0.11, 0.17), 0.004)
        c.add(ball((x, y - 0.075, 0.052), (0.056, 0.075, 0.044)))
        c.add(ball((x, y + 0.02, 0.062), (0.050, 0.066, 0.062)), 0.03)
        c.add(chain([(x, y + 0.012, 0.09), (x, y + 0.016, 0.135)], (0.046, 0.044)), 0.02)
        c.cut(block((x, y, -0.02), (0.2, 0.3, 0.044), 0.002))
        o.append(soft(c, SHOE, 96, 34, limb))
        c = Clay((x - 0.09, y - 0.18, -0.01), (x + 0.09, y + 0.12, 0.05), 0.004)
        c.add(chain([(x, y - 0.080, 0.013), (x, y + 0.026, 0.013)], (0.062, 0.056)))
        c.within(block((x, y, 0.013), (0.2, 0.3, 0.0135), 0.004), 0.006)
        o.append(soft(c, SOLE, 56, 20, limb, hidden=lambda v: v[:, 2] < 0.002))
    return o


def body():
    """Hands, trousers and shoes."""
    c = Clay((-0.24, -0.18, 0.06), (0.24, 0.18, 0.60), 0.005)
    c.add(ball((0, 0.004, 0.490), (0.150, 0.122, 0.085)))
    for s in (-1, 1):
        c.add(chain(*curve([(s * 0.074, 0.004, 0.470), (s * 0.080, -0.002, 0.300), (s * 0.084, 0.004, 0.120)], (0.086, 0.075, 0.066))), 0.016)
    folds(c, 9, 0.004, 12)
    c.cut(block((0, 0, 0.0), (0.5, 0.7, 0.115), 0.004), 0.008)
    o = [soft(c, BOTTOM, 360, 130, leg, hidden=lambda v: v[:, 2] > 0.53)]
    o += shoes([(0.086, 0.0), (-0.086, 0.0)], either(SHIN_L, SHIN_R))
    for s in (-1, 1):
        o.append(hand((s * WRIST[0], 0, WRIST[1]), (s * 0.05, -0.08, -1), (s, 0.10, 0.05), s, curl=0.38, thumb=0.4))
    return o


def body_():
    """The same, sitting at a table."""
    c = Clay((-0.26, -0.46, 0.04), (0.26, 0.22, 0.66), 0.005)
    c.add(ball((0, 0.02, 0.560), (0.140, 0.100, 0.060)))
    for s in (-1, 1):
        c.add(chain(*curve([(s * 0.070, 0.0, 0.572), (s * 0.092, -0.15, 0.575), (s * 0.100, -0.290, 0.540), (s * 0.102, -0.300, 0.40), (s * 0.100, -0.250, 0.14)], (0.066, 0.080, 0.078, 0.070, 0.066))), 0.02)
    folds(c, 8, 0.005, 12)
    c.cut(block((0, 0, 0.0), (0.5, 0.7, 0.115), 0.004), 0.008)
    return [
        soft(c, BOTTOM, 340, 120, on(HIPS), hidden=lambda v: v[:, 1] > 0.0),
        *shoes([(0.100, -0.262), (-0.100, -0.262)], on(HIPS)),
        hand((-0.120, -0.290, 0.812), (0.22, -1, -0.16), (0, -0.16, 1), 1, curl=0.32, point=True, thumb=0.35),
        hand((0.140, -0.279, 0.811), (-0.30, -1, -0.14), (0.05, -0.14, 1), -1, curl=0.42, thumb=0.45),
    ]


# Clothes --------------------------------------------------------------------
#: The chair: whatever somebody wears ends on it.
CHAIR = (block((0, 0, 0.30), (0.6, 0.6, SEAT - 0.325), 0.004), 0.03)
#: Elbow and wrist of somebody who sits at a table, from their left side.
AT_TABLE = {1: ((0.262, -0.055, 0.765), (0.150, -0.262, 0.812)), -1: ((-0.262, -0.050, 0.765), (-0.128, -0.275, 0.812))}


def sleeves(neck, shoulder, radii, seated):
    """The lines of both arms."""
    out = {}
    for s in (1, -1):
        p = [(s * neck[0], neck[1], neck[2]), (s * shoulder[0], shoulder[1], shoulder[2])]
        if seated:
            E, W = AT_TABLE[s]
            p += [E, (E[0] * 0.80 + W[0] * 0.2, E[1] * 0.55 + W[1] * 0.45, E[2] + 0.016), W]
        else:
            p += [(s * ELBOW[0], 0.002, ELBOW[1]), (s * 0.2565, -0.002, 0.580), (s * WRIST[0], 0, WRIST[1] + 0.012)]
        out[s] = curve(p, radii)
    return out


def cuffs(c, arms, r, long_):
    """The end of a sleeve: a band, and an opening for the hand."""
    for P, R in arms.values():
        d = P[-1] - P[-3]
        d /= np.linalg.norm(d)
        if long_:
            c.add(chain([P[-1] - d * (long_ - 0.008), P[-1] + d * 0.004], (r, r)), 0.003)
        c.cut(chain([P[-1] + d * 0.042, P[-1] + d * 0.09], (0.040, 0.040)), 0.004)
        c.cut(chain([P[-1] + d * 0.004, P[-1] + d * 0.08], (0.034, 0.034)), 0.004)


def hoodie(seated):
    z = SITTING['y'] if seated else 0.0
    c = Clay((-0.40, -0.44, 0.38 + z), (0.40, 0.32, 0.97 + z), 0.0045)
    back = (0.035, 0.022, 0.008) if seated else (0.006, 0.006, 0.006)
    trunk = chain([(0, back[0], 0.485 + z), (0, back[1], 0.62 + z), (0, back[2], 0.785 + z)], (0.180, 0.168, 0.128), ((0, 1, 0), 0.80))
    c.add(trunk)
    arms = sleeves((0.115, 0.012, 0.820 + z), (0.205, -0.002, 0.782 + z), (0.066, 0.076, 0.071, 0.064, 0.050), seated)
    for P, R in arms.values():
        c.add(chain(P, R), 0.028)
    cuffs(c, arms, 0.0455, 0.040)
    folds(c, 5, 0.0035, 9)
    for s, (P, R) in arms.items():
        creases(c, P, R, [(0.46, 0.055, 5, 0.0085, (-s * 0.5, -0.6, 0.6)), (0.86, 0.040, 4, 0.0070, (0, 0, 1) if seated else (s, 0, 0)), (0.12, 0.05, 3, 0.0060, (0, -1, -0.3))])
    # The hood lies round the neck.
    P, R = curve([(x, y, h + z) for x, y, h in ((0.0, -0.118, 0.845), (0.078, -0.092, 0.865), (0.134, -0.012, 0.893), (0.112, 0.098, 0.905), (0.0, 0.142, 0.908), (-0.112, 0.098, 0.905), (-0.134, -0.012, 0.893), (-0.078, -0.092, 0.865), (0.0, -0.118, 0.845))], (0.030, 0.038, 0.047, 0.054, 0.058, 0.054, 0.047, 0.038, 0.030))
    c.add(chain(P, R), 0.016)
    c.add(ball((0, 0.170, 0.845 + z), (0.128, 0.062, 0.092)), 0.03)
    c.cut(chain([(0, 0.01, 0.84 + z), (0, 0.02, 1.04 + z)], (0.080, 0.104)), 0.02)
    if seated:
        c.cut(*CHAIR)
    else:
        # A knitted hem.
        c.cut(block((0, 0, 0.30), (0.6, 0.6, 0.135), 0.004), 0.010)
        c.add(chain([(0, 0.004, 0.448), (0, 0.004, 0.462)], (0.166, 0.170), ((0, 1, 0), 0.80)), 0.003)
        c.cut(block((0, 0, 0.30), (0.6, 0.6, 0.126), 0.004), 0.006)
    o = [soft(c, TOP, 1120, 360, limbs(trunk, arms, z))]
    cords = []
    for s in (-1, 1):
        cords.append(tube([(s * x, y, h + z) for x, y, h in ((0.026, -0.150, 0.845), (0.031, -0.166, 0.810), (0.033, -0.160, 0.760), (0.037, -0.158, 0.708))], 0.0040))
    return o + [Piece(None, joined(cords), None, CORD, on(TORSO))]


def shirt(seated):
    z = SITTING['y'] if seated else 0.0
    c = Clay((-0.40, -0.44, 0.40 + z), (0.40, 0.30, 0.96 + z), 0.0045)
    back = (0.034, 0.020, 0.008) if seated else (0.004, 0.002, 0.004)
    trunk = chain([(0, back[0], 0.490 + z), (0, back[1], 0.630 + z), (0, back[2], 0.800 + z)], (0.178, 0.158, 0.116) if seated else (0.166, 0.150, 0.116), ((0, 1, 0), 0.82))
    c.add(trunk)
    c.add(ball((0, 0.014, 0.852 + z), (0.100, 0.084, 0.056)), 0.02)
    arms = sleeves((0.105, 0.006, 0.838 + z), (0.190, 0.0, 0.800 + z), (0.058, 0.066, 0.060, 0.054, 0.042), seated)
    for P, R in arms.values():
        c.add(chain(P, R), 0.024)
    cuffs(c, arms, 0.0425, 0.036)
    folds(c, 11, 0.0030, 9)
    for s, (P, R) in arms.items():
        creases(c, P, R, [(0.50, 0.050, 5, 0.0075, (-s * 0.4, -0.8, 0.3)), (0.88, 0.036, 4, 0.0055, (0, -0.3, 1) if seated else (s, -0.3, 0)), (0.10, 0.05, 3, 0.0050, (0, -1, -0.3))])
    for s in (-1, 1):
        c.add(chain(*curve([(s * x, y, h + z) for x, y, h in ((0.008, -0.108, 0.852), (0.060, -0.092, 0.882), (0.092, -0.010, 0.905), (0.055, 0.075, 0.915), (0, 0.090, 0.916))], (0.016, 0.021, 0.021, 0.020, 0.020))), 0.006)
    c.cut(chain([(0, 0.0, 0.86 + z), (0, 0.0, 1.0 + z)], (0.062, 0.082)), 0.008)
    c.cut(*(CHAIR if seated else (block((0, 0, 0.30), (0.6, 0.6, 0.137), 0.004), 0.010)))
    return [soft(c, TOP, 960, 330, limbs(trunk, arms, z))]


def tee(seated):
    """Short, wide sleeves."""
    z = SITTING['y'] if seated else 0.0
    c = Clay((-0.40, -0.34, 0.40 + z), (0.40, 0.30, 0.96 + z), 0.0045)
    back = (0.034, 0.020, 0.008) if seated else (0.004, 0.002, 0.004)
    trunk = chain([(0, back[0], 0.490 + z), (0, back[1], 0.630 + z), (0, back[2], 0.800 + z)], (0.178, 0.160, 0.118) if seated else (0.166, 0.153, 0.118), ((0, 1, 0), 0.82))
    c.add(trunk)
    arms = sleeves((0.105, 0.006, 0.836 + z), (0.190, 0.0, 0.798 + z), (0.040, 0.043, 0.039, 0.036, 0.030), seated)
    for P, R in arms.values():
        c.add(chain(P[:11], np.linspace(0.060, 0.070, 11)), 0.024)
        d = P[10] - P[8]
        d /= np.linalg.norm(d)
        # Cut square to the arm, and hollow.
        c.cut(chain([P[10] + d * 0.075, P[10] + d * 0.16], (0.080, 0.090)), 0.004)
        c.cut(chain([P[10] - d * 0.01, P[10] + d * 0.05], (0.050, 0.055)), 0.006)
    folds(c, 13, 0.0032, 9)
    for s, (P, R) in arms.items():
        creases(c, P[:11], R[:11] + 0.025, [(0.55, 0.05, 3, 0.0055, (-s * 0.4, -0.8, 0.3))])
    neck = [(math.sin(a) * 0.080, 0.002 + math.cos(a) * 0.080, 0.878 + z + 0.020 * math.cos(a)) for a in np.linspace(0, TAU, 17)]
    c.add(chain(neck, np.full(17, 0.0135)), 0.006)
    c.cut(chain([(0, 0.0, 0.86 + z), (0, 0.0, 1.0 + z)], (0.066, 0.086)), 0.006)
    c.cut(*(CHAIR if seated else (block((0, 0, 0.30), (0.6, 0.6, 0.137), 0.004), 0.010)))
    o = [soft(c, TOP, 760, 270, limbs(trunk, arms, z))]
    bare = Clay((-0.40, -0.44, 0.40 + z), (0.40, 0.14, 0.90 + z), 0.0045)
    for P, R in arms.values():
        bare.add(chain(P[7:], R[7:]))
    return o + [soft(bare, SKIN, 200, 80, limbs(trunk, arms, z))]


def apron():
    """The trunk once more, a little larger, cut to a bib and a skirt."""
    lo, hi = (-0.26, -0.28, 0.22), (0.26, 0.20, 0.86)
    trunk = chain([(0, -0.002, 0.30), (0, 0.0, 0.50), (0, 0.0, 0.64), (0, 0.004, 0.800)], (0.184, 0.166, 0.150, 0.116), ((0, 1, 0), 0.82))
    c = Clay(lo, hi, 0.004).add(trunk).grow(0.013)
    keep = Clay(lo, hi, 0.004).add(block((0, -0.16, 0.405), (0.190, 0.165, 0.150), 0.03)).add(block((0, -0.17, 0.62), (0.098, 0.13, 0.155), 0.025), 0.02)
    c.d = np.maximum(c.d, keep.d)
    inner = Clay(lo, hi, 0.004).add(trunk)
    folds(c, 21, 0.003, 11)
    # A pouch across the front.
    pouch = Clay(lo, hi, 0.004).add(trunk).grow(0.021)
    pouch.within(block((0, -0.16, 0.445), (0.085, 0.10, 0.055), 0.012), 0.004)
    c.d = _min(c.d, pouch.d, 0.002)
    limb = between(TORSO, HIPS, HIP - 0.11, HIP + 0.02)
    o = [soft(c, APRON, 430, 150, limb, hidden=lambda v: (inner.off(v) < 0.006) | (v[:, 1] > 0.002))]
    straps = lambda n: joined([tube(curve([(s * 0.080, -0.118, 0.765), (s * 0.088, -0.085, 0.850), (s * 0.075, 0.0, 0.905), (s * 0.05, 0.075, 0.895)], 0.01, n)[0], 0.0095, 4) for s in (-1, 1)])
    # Tied at the back.
    band = lambda n: tube([(math.sin(a) * 0.170, 0.004 + math.cos(a) * 0.140, 0.560) for a in np.linspace(-1.62, 1.62, n)], 0.0085, 4)
    k = Clay((-0.12, 0.10, 0.40), (0.12, 0.22, 0.64), 0.0032)
    for s in (-1, 1):
        k.add(ball((s * 0.036, 0.158, 0.566), (0.036, 0.013, 0.021), turning('y', s * 0.35)), 0.004)
        k.add(chain([(s * 0.006, 0.156, 0.556), (s * 0.026, 0.166, 0.500), (s * 0.036, 0.162, 0.448)], (0.007, 0.011, 0.012), ((0, 1, 0), 0.45)), 0.003)
    k.add(ball((0, 0.160, 0.562), (0.013, 0.012, 0.013)), 0.003)
    return o + [Piece(None, joined([straps(3), band(11)]), joined([straps(1), band(7)]), APRON, on(TORSO)), soft(k, APRON, 130, 40, on(TORSO))]


# Things in hand -------------------------------------------------------------
def lathe(profile, at, sides=20):
    """Hard edges: one band per step of the profile."""
    q, n, f = [], [], []
    a = np.linspace(0, TAU, sides + 1)
    ring = np.stack([np.sin(a), -np.cos(a), np.zeros_like(a)], -1)
    for (r0, z0), (r1, z1) in zip(profile, profile[1:]):
        slope = np.array([z1 - z0, r0 - r1]) / np.hypot(z1 - z0, r0 - r1)
        k = len(q) * (sides + 1)
        for r, z in ((r0, z0), (r1, z1)):
            q.append(ring * r + np.array([0, 0, z]) + np.array(at))
            n.append(ring * slope[0] + np.array([0, 0, slope[1]]))
        for i in range(sides):
            c = [k + i, k + i + 1, k + sides + 1 + i, k + sides + 2 + i]
            if r0:
                f.append((c[0], c[1], c[3]))
            if r1:
                f.append((c[0], c[3], c[2]))
    return Cut(np.concatenate(q), np.concatenate(n), np.array(f))


#: Where a waiter holds the tray, seen from the feet.
TRAY = np.array([-0.235, -0.365, 0.832])


def tray():
    """A round tray with two plates and a cup."""
    def one(cut, tone):
        return Piece(None, cut, cut, tone, on(TORSO))
    plate = [(0.030, 0.003), (0.064, 0.015), (0.057, 0.015), (0.028, 0.008), (0, 0.008)]
    dish = [(0.048, 0.011), (0.041, 0.032), (0.022, 0.042), (0, 0.045)]
    return [
        one(lathe([(0, -0.007), (0.142, -0.007), (0.160, 0.013), (0.154, 0.013), (0.138, 0.002), (0, 0.002)], TRAY, 28), METAL),
        one(joined([lathe(plate, TRAY + (-0.058, 0.030, 0), 18), lathe(plate, TRAY + (0.052, -0.052, 0), 18), lathe([(0.021, 0.002), (0.029, 0.052), (0.025, 0.052), (0.022, 0.044), (0, 0.044)], TRAY + (0.052, 0.062, 0), 12)]), WHITE),
        one(joined([lathe(dish, TRAY + (-0.058, 0.030, 0), 12), lathe(dish, TRAY + (0.052, -0.052, 0), 12)]), FOOD),
    ]


PARTS = {
    'head': head, 'face': lambda: face(False), 'lashes': lambda: face(True), 'glasses': glasses, 'beard': beard,
    'quiff': quiff, 'crop': crop, 'bun': bun, 'bob': bob, 'long': long, 'curls': curls, 'toque': toque, 'helmet': helmet,
    'body': body, 'hoodie': lambda: hoodie(False), 'shirt': lambda: shirt(False), 'tee': lambda: tee(False), 'apron': apron, 'tray': tray,
    'body_': body_, 'hoodie_': lambda: hoodie(True), 'shirt_': lambda: shirt(True), 'tee_': lambda: tee(True),
}
ON_HEAD = {'head', 'face', 'lashes', 'glasses', 'beard', 'quiff', 'crop', 'bun', 'bob', 'long', 'curls', 'toque', 'helmet'}
HAIRS = {'quiff', 'crop', 'bun', 'bob', 'long', 'curls'}


# From clay to the file --------------------------------------------------------
def thin(shape, triangles) -> Cut:
    """Fewer triangles; the light still falls as on the fine shape."""
    v, f = shape
    me = bpy.data.meshes.new('fine')
    me.vertices.add(len(v))
    me.vertices.foreach_set('co', v.astype(np.float32).ravel())
    me.loops.add(len(f) * 3)
    me.loops.foreach_set('vertex_index', f.astype(np.int32).ravel())
    me.polygons.add(len(f))
    me.polygons.foreach_set('loop_start', np.arange(0, len(f) * 3, 3))
    me.polygons.foreach_set('loop_total', np.full(len(f), 3))
    me.update()
    o = bpy.data.objects.new('fine', me)
    bpy.context.scene.collection.objects.link(o)
    d = o.modifiers.new('thin', 'DECIMATE')
    d.ratio = min(1, triangles / len(f))
    d.use_collapse_triangulate = True
    done = bpy.data.meshes.new_from_object(o.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    q = np.empty(len(done.vertices) * 3, np.float32)
    done.vertices.foreach_get('co', q)
    q = q.reshape(-1, 3).astype(float)
    g = np.array([tuple(p.vertices) for p in done.polygons])
    bpy.data.objects.remove(o)
    # The normals of the fine shape at the nearest place.
    e = v[f]
    out = np.cross(e[:, 1] - e[:, 0], e[:, 2] - e[:, 0])
    n = np.zeros_like(v, float)
    for i in range(3):
        np.add.at(n, f[:, i], out)
    n /= np.maximum(np.linalg.norm(n, axis=1), 1e-12)[:, None]
    tree = BVHTree.FromPolygons([Vector(p) for p in v], [tuple(int(i) for i in t) for t in f])
    normals = []
    for p in q:
        at, _, i, _ = tree.find_nearest(Vector(p))
        a, b, c = v[f[i]]
        m = np.linalg.lstsq(np.column_stack([a, b, c]), np.array(at), rcond=None)[0]
        k = (n[f[i]] * np.clip(m, 0, 1)[:, None]).sum(0)
        normals.append(k / max(np.linalg.norm(k), 1e-9))
    return Cut(q, np.array(normals), g)


def turned(M, axis, a, *through):
    """`M` after a turn about an axis through a point; everything in the axes of the file."""
    R = turning(axis, a)
    p = np.array(through, float)
    return M[0] @ R, M[0] @ (p - R @ p) + M[1]


def sitting():
    """Where `poseOf` in `people.ts` puts the joints of somebody who sits."""
    up, lean, arm, spread, bent = (SITTING[k] for k in ('y', 'lean', 'arm', 'spread', 'elbow'))
    M = {HIPS: (np.eye(3), np.array((0, up, 0)))}
    M[TORSO] = turned(M[HIPS], 'x', lean, 0, HIP, 0)
    M[SKULL] = M[EYES] = turned(M[TORSO], 'x', -lean * 0.5, 0, NECK, 0)
    for s, upper, fore in ((1, ARM_L, FORE_L), (-1, ARM_R, FORE_R)):
        M[upper] = turned(turned(M[TORSO], 'x', -arm, 0, SHOULDER[1], 0), 'z', s * spread, s * SHOULDER[0], SHOULDER[1], 0)
        M[fore] = turned(turned(M[upper], 'y', -s * min(0.75, bent * 0.53), s * ELBOW[0], 0, 0), 'x', -bent, 0, ELBOW[1], 0)
    return M


def filed(v):
    """From the axes of the clay to those of the file."""
    return np.stack([v[:, 0], v[:, 2], -v[:, 1]], -1)


def rays(n):
    k = (np.arange(n) + 0.5) / n
    phi, theta = np.arccos(1 - 2 * k), np.pi * (1 + 5 ** 0.5) * np.arange(n)
    return np.stack([np.cos(theta) * np.sin(phi), np.cos(phi), np.sin(theta) * np.sin(phi)], -1)


#: The big lamp stands this high, and is this wide to every side.
LAMP_UP, LAMP_WIDE = math.asin(7 / math.sqrt(114)), math.radians(21)


def lamp(k, n=9):
    """Rays to the big lamp when it stands `k` eighths of a turn to the left of somebody."""
    a = k / 8 * TAU
    mid = np.array((math.sin(a) * math.cos(LAMP_UP), math.sin(LAMP_UP), math.cos(a) * math.cos(LAMP_UP)))
    x = np.cross(mid, (0, 1, 0))
    x /= np.linalg.norm(x)
    y = np.cross(x, mid)
    i = np.arange(n)
    r, t = np.sqrt((i + 0.5) / n) * math.tan(LAMP_WIDE), i * 2.39996
    d = mid + np.outer(r * np.cos(t), x) + np.outer(r * np.sin(t), y)
    return d / np.linalg.norm(d, axis=1)[:, None]


#: Light that comes back from the floor and the walls into every fold.
BOUNCE = 0.14
#: Places around a corner that share its rays.
SPOTS = 7
SKY, LAMPS = rays(24 * SPOTS), np.stack([lamp(k, 3 * SPOTS) for k in range(8)])


def shade(points, normals, faces, tree):
    """
    How much open sky each corner sees, and how much of the lamp from eight
    sides. It speaks for the triangles around it, so it looks from a few places
    on the way to its neighbours.
    """
    around = [set() for _ in points]
    for a, b, c in faces:
        around[a] |= {b, c}
        around[b] |= {a, c}
        around[c] |= {a, b}
    sky, seen = np.ones(len(points)), np.zeros((len(points), 8))
    for i, (p, n) in enumerate(zip(points, normals)):
        near = sorted(around[i])
        near = [near[len(near) * j // (SPOTS - 1)] for j in range(SPOTS - 1)] if near else []
        o = [Vector(p + n * 0.006)] + [Vector(p + (points[j] - p) * 0.45 + n * 0.006) for j in near]
        o += o[:1] * (SPOTS - len(o))
        c = SKY @ n
        got = sum(c[j] for j in np.flatnonzero(c > 0.05) if not tree.ray_cast(o[j % SPOTS], Vector(SKY[j]), 0.6)[0])
        sky[i] = got / c[c > 0.05].sum()
        for k in range(8):
            # A side that is turned away gets nothing anyway.
            seen[i, k] = np.mean([tree.ray_cast(o[j % SPOTS], Vector(d), 0.9)[0] is None for j, d in enumerate(LAMPS[k])]) if (LAMPS[k] @ n).max() > -0.35 else 1
    return sky, seen, around


def blurred(v, around, times):
    """Every corner halfway towards the average of its neighbours."""
    for _ in range(times):
        v = np.array([v[i] * 0.5 + (v[list(a)].mean(0) if a else v[i]) * 0.5 for i, a in enumerate(around)])
    return v


def sculpt(name):
    """A part as a good cut and as a plain one for a distance."""
    bpy.ops.wm.read_factory_settings(use_empty=True)
    near, far = [], []
    for p in PARTS[name]():
        for cuts, size in ((near, p.near), (far, p.far)):
            if size is None:
                continue
            cut = size if isinstance(size, Cut) else thin(p.shape, size)
            a, b, w = p.limb(cut.points)
            rosy = 1 - np.prod([1 - s * np.exp(-1.6 * (((cut.points - np.array(at)) / np.array(r)) ** 2).sum(1)) for at, r, s in p.blush] or [np.ones(len(cut.points))], 0)
            own = np.ones(len(cut.points)) if p.own is None else p.own(cut.points)
            q = cut.points + HEAD if name in ON_HEAD else cut.points
            cuts.append({'position': filed(q), 'normal': filed(cut.normals), 'index': cut.faces, 'tone': p.tone, 'a': a, 'b': b, 'w': w, 'blush': rosy, 'own': own})
    return near, far


def make(names):
    """Every part takes a processor of its own."""
    need = [n for n in PARTS if n in {*names, 'head', 'crop', 'body', 'shirt', 'body_', 'shirt_'}]
    made = {}
    with ProcessPoolExecutor(mp_context=get_context('fork')) as pool:
        for name, (near, far) in zip(need, pool.map(sculpt, need)):
            made[name], made[f'{name}~'] = near, far
            print(name, *(sum(len(p['index']) for p in cut) for cut in (near, far)), flush=True)
        jobs = [(name, cut) for name in names for cut in ('', '~')]
        done = pool.map(finish, *zip(*jobs), repeat(made))
        return {name + cut: packed(r) for (name, cut), r in zip(jobs, done)}


def finish(name, cut, made):
    """Shade for a part, and back to the standing pose with those who sit."""
    seat = sitting()
    sits = name.endswith('_')
    worn = {name, 'head', 'body_' if sits else 'body'}
    if name in HAIRS or name in ('toque', 'helmet'):
        worn |= {'shirt'}
    elif name in ON_HEAD:
        worn |= {'shirt', 'crop'}
    elif name in ('body', 'body_'):
        worn |= {'shirt_' if sits else 'shirt', 'crop'}
    else:
        worn |= {'crop'}
    points, faces = [], []

    def put(q, f):
        faces.extend(tuple(int(i) + len(points) for i in t) for t in f)
        points.extend(Vector(p) for p in q)

    for part in worn:
        for p in made[part + cut]:
            q = p['position']
            if sits and not part.endswith('_'):
                R, t = seat[SKULL]
                q = q @ R.T + t
            # Eyes are painted on: they shade nothing.
            if p['tone'] not in (EYE, IRIS, WHITE, GLINT, LIP) or part == 'toque':
                put(q, p['index'])
    if sits:
        # The table in front of them and the seat below.
        put([(-0.6, TABLE - 0.02, 0.115), (0.6, TABLE - 0.02, 0.115), (0.6, TABLE - 0.02, 0.9), (-0.6, TABLE - 0.02, 0.9)], [(0, 1, 2), (0, 2, 3)])
        a = np.arange(12) / 12 * TAU
        put(np.stack([np.sin(a) * 0.2, np.full(12, SEAT - 0.02), np.cos(a) * 0.2 - 0.02], -1), [(0, i, i + 1) for i in range(1, 11)])
    tree = BVHTree.FromPolygons(points, faces)
    rows, start = {}, 0
    for p in made[name + cut]:
        n = len(p['position'])
        normal = p['normal']
        sky, seen, around = shade(p['position'], normal, p['index'], tree)
        # Under a table the floor is close.
        bounce = BOUNCE * (1.6 if sits and p['tone'] == BOTTOM else 1)
        if p['tone'] == SKIN:
            # On a smooth forehead the shade of single hairs would draw streaks.
            sky, seen = blurred(sky, around, 2), blurred(seen, around, 2)
        q = p['position']
        if sits:
            A = np.array([seat[j][0] for j in p['a']]) * (1 - p['w'])[:, None, None] + np.array([seat[j][0] for j in p['b']]) * p['w'][:, None, None]
            t = np.array([seat[j][1] for j in p['a']]) * (1 - p['w'])[:, None] + np.array([seat[j][1] for j in p['b']]) * p['w'][:, None]
            back = np.linalg.inv(A)
            q = np.einsum('nij,nj->ni', back, q - t)
            normal = np.einsum('nij,nj->ni', back, normal)
            normal /= np.linalg.norm(normal, axis=1)[:, None]
        for key, v in (('position', q), ('normal', normal), ('shade', (bounce + (1 - bounce) * sky) * p['own']), ('seen', seen), ('tone', np.full(n, p['tone'])), ('a', p['a']), ('b', p['b']), ('w', p['w']), ('blush', p['blush']), ('index', p['index'] + start)):
            rows.setdefault(key, []).append(v)
        start += n
    return {k: np.concatenate(v) for k, v in rows.items()}


# The file -------------------------------------------------------------------
#: Numbers of a corner, in the order they are stored, and how many bytes each takes.
COLUMNS = dict(x=2, y=2, z=2, share=1, across=1, up=1, shade=1, a=1, b=1, tone=1, blush=1, **{f'seen{k}': 1 for k in range(8)})


def packed(r):
    """A part as it is stored: whole numbers for each corner, corners in the order the triangles call for them."""
    share = lambda v: np.clip(v, 0, 1) * 255
    # A direction is a spot on an octahedron, unfolded into a square.
    n = r['normal'] / np.abs(r['normal']).sum(1)[:, None]
    x, y = n[:, 0], n[:, 1]
    fold = n[:, 2] < 0
    x, y = np.where(fold, (1 - np.abs(y)) * np.where(x < 0, -1, 1), x), np.where(fold, (1 - np.abs(x)) * np.where(y < 0, -1, 1), y)
    corners = np.round(np.column_stack([
        np.clip(r['position'] / REACH, -1, 1) * 4095, share(r['w']), x * 127, y * 127, np.clip(r['shade'], 0, 1) * 127,
        r['a'], r['b'], r['tone'], share(r['blush']), np.clip(r['seen'], 0, 1) * 15,
    ])).astype(int)
    order = np.zeros(r['index'].size, np.uint32)
    meshoptimizer.optimize_vertex_cache_strip(order, r['index'].astype(np.uint32).ravel(), order.size, len(corners))
    # Each triangle is turned so that the corner it brings along comes last.
    order = order.reshape(-1, 3)
    nth = np.arange(len(order))[:, None]
    met = np.full(len(corners), len(order))
    np.minimum.at(met, order, nth)
    new = met[order] == nth
    turn = np.where(new.sum(1) == 1, new.argmax(1) + 1, np.where(new.sum(1) == 2, new.argmin(1), 0))
    order = np.take_along_axis(order, (np.arange(3) + turn[:, None]) % 3, 1).ravel()
    used, first, index = np.unique(order, return_index=True, return_inverse=True)
    rank = np.argsort(np.argsort(first))
    assert len(used) < 65536
    return {'corners': corners[used[np.argsort(first)]], 'index': rank[index.ravel()].reshape(-1, 3)}


def steps(v, size):
    """How far each number is from the one before, the short way round; the lowest bit tells the direction."""
    half = 1 << (8 * size - 1)
    d = ((np.diff(v, prepend=0) + half) & (2 * half - 1)) - half
    return (d << 1) ^ (d >> 63)


def pack(parts, file):
    """
    Squeezed (zlib): the length of the header, the header (JSON: part ->
    corners, triangles; `part~` is the plain one for a distance), then column by
    column the numbers of all corners as `steps`, the low bytes before the high
    ones; then the triangles, also low bytes first: how far a corner is behind
    the first one that nobody has used yet. The file is the base64 text of it,
    which the page packs into its script.
    """
    text = json.dumps({name: [len(r['corners']), len(r['index'])] for name, r in parts.items()}, separators=(',', ':')).encode()
    blob = [np.array([len(text)], '<u4').tobytes(), text]

    def put(v, size):
        blob.extend(((v >> 8 * k) & 255).astype('u1').tobytes() for k in range(size))

    for column, size in zip(np.concatenate([r['corners'] for r in parts.values()]).T, COLUMNS.values()):
        put(steps(column, size), size)
    # Numbered in the order of their first use, a corner is new when it is one more than all before it.
    behind = []
    for r in parts.values():
        i = r['index'].ravel()
        behind.append(np.maximum.accumulate(np.concatenate([[-1], i[:-1]])) + 1 - i)
    put(np.concatenate(behind), 2)
    with open(file, 'wb') as f:
        f.write(base64.b64encode(zopfli.zlib.compress(b''.join(blob))))


def unpack(file):
    with open(file, 'rb') as f:
        data = zlib.decompress(base64.b64decode(f.read()))
    at = 4 + int(np.frombuffer(data, '<u4', 1)[0])
    head_ = json.loads(data[4:at])
    corners, triangles = np.sum(list(head_.values()), 0)

    def take(count, size):
        nonlocal at
        v = sum(np.frombuffer(data, 'u1', count, at + k * count).astype(int) << 8 * k for k in range(size))
        at += count * size
        return v

    columns = []
    for name, size in COLUMNS.items():
        d = take(corners, size)
        v = np.cumsum((d >> 1) ^ -(d & 1))
        half = 1 << (8 * size - 1)
        columns.append(((v + half) & (2 * half - 1)) - half if name in ('x', 'y', 'z', 'across', 'up') else v & (2 * half - 1))
    columns = np.array(columns).T
    behind = take(triangles * 3, 2)
    out, c, t = {}, 0, 0
    for name, (n, m) in head_.items():
        d = behind[t:t + m * 3]
        out[name] = {'corners': columns[c:c + n], 'index': (np.concatenate([[0], np.cumsum(d == 0)[:-1]]) - d).reshape(-1, 3)}
        c, t = c + n, t + m * 3
    return out


if __name__ == '__main__':
    file, only = sys.argv[1], sys.argv[2:]
    old = unpack(file) if only else {}
    new = make(only or list(PARTS))
    pack({name: new.get(name) or old[name] for part in PARTS for name in (part, f'{part}~')}, file)

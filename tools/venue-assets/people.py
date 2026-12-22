"""
Sculpts the people of the 3D venue: small bodies with big heads, one shape per
garment and hair style. Everything is described as soft solids that melt into
each other, turned into a mesh, thinned out and shaded once.

    python people.py people.b64 [preview.png]      (needs bpy, numpy)

Rest pose: standing, arms down, looking towards +z; metres, y up.
"""
import base64
import json
import sys
import numpy as np
import bpy
from mathutils import Vector
from mathutils.bvhtree import BVHTree

VOXEL = 0.0055
# Positions are stored as fractions of this.
REACH = 1.6

# Joints ---------------------------------------------------------------------
HIP = 0.455
KNEE = 0.265
SHOULDER = (0.138, 0.79)
ELBOW = (0.176, 0.645)
WRIST = (0.196, 0.52)
NECK = 0.875
HEAD = np.array([0, 1.105, 0.005])

HIPS, TORSO, SKULL, ARM_L, FORE_L, ARM_R, FORE_R, THIGH_L, SHIN_L, THIGH_R, SHIN_R = range(11)
TOP, BOTTOM, SKIN, HAIR, SLEEVE, SHOE, WHITE, APRON, METAL, FOOD, EYE, SOLE = range(12)


# Soft solids ----------------------------------------------------------------
def length(v):
    return np.sqrt((v * v).sum(-1))


def ellipsoid(p, c, r):
    q = (p - np.array(c)) / np.array(r)
    k = length(q)
    return (k - 1) * min(r) * np.clip(k, 0.6, 1.4)


def capsule(p, a, b, ra, rb=None):
    a, b = np.array(a, float), np.array(b, float)
    rb = ra if rb is None else rb
    ab = b - a
    t = np.clip(((p - a) @ ab) / (ab @ ab), 0, 1)
    return length(p - a - t[..., None] * ab) - (ra + (rb - ra) * t)


def path(p, points, radii, blend=0.02):
    d = None
    for i in range(len(points) - 1):
        e = capsule(p, points[i], points[i + 1], radii[i], radii[i + 1])
        d = e if d is None else melt(d, e, blend)
    return d


def box(p, c, half, r):
    q = np.abs(p - np.array(c)) - np.array(half) + r
    return length(np.maximum(q, 0)) + np.minimum(q.max(-1), 0) - r


def melt(a, b, k):
    h = np.clip(0.5 + 0.5 * (b - a) / k, 0, 1)
    return b + (a - b) * h - k * h * (1 - h)


def cut(a, b, k=0.004):
    """a without b."""
    return -melt(-a, b, k)


def turned(p, c, axis, angle):
    """Space turned back around `c`, so that a straight solid comes out tilted."""
    q = p - np.array(c)
    s, co = np.sin(-angle), np.cos(-angle)
    i, j = {'x': (1, 2), 'y': (2, 0), 'z': (0, 1)}[axis]
    out = q.copy()
    out[..., i] = co * q[..., i] - s * q[..., j]
    out[..., j] = s * q[..., i] + co * q[..., j]
    return out + np.array(c)


def mirror(p):
    q = p.copy()
    q[..., 0] = np.abs(q[..., 0])
    return q


# Garments -------------------------------------------------------------------
def head_shape(p, grow=0.0):
    x, y, z = p[..., 0], p[..., 1] - HEAD[1], p[..., 2] - HEAD[2]
    # Full cheeks, a small chin, a flat face.
    w = 0.172 + 0.012 * np.clip(-y / 0.1, 0, 1) - 0.052 * np.clip((-y - 0.075) / 0.1, 0, 1) ** 1.5
    d = np.where(z > 0, 0.158, 0.17) - 0.03 * np.clip((-y - 0.08) / 0.1, 0, 1)
    h = np.where(y > 0, 0.182, 0.172)
    k = (np.abs(x / (w + grow)) ** 2.35 + np.abs(y / (h + grow)) ** 2.3 + np.abs(z / (d + grow)) ** 2.35) ** (1 / 2.33)
    return (k - 1) * 0.16


def skin(p):
    m = mirror(p)
    d = head_shape(p)
    d = melt(d, ellipsoid(p, (0, 1.082, 0.166), (0.02, 0.017, 0.02)), 0.012)
    ear = cut(ellipsoid(m, (0.178, 1.09, -0.005), (0.02, 0.038, 0.029)), ellipsoid(m, (0.196, 1.092, 0.004), (0.01, 0.022, 0.016)), 0.008)
    d = melt(d, ear, 0.012)
    return melt(d, capsule(p, (0, 0.84, -0.01), (0, 0.98, -0.005), 0.05), 0.02)


def trunk(p):
    d = ellipsoid(p, (0, 0.60, 0), (0.142, 0.185, 0.108))
    d = melt(d, ellipsoid(p, (0, 0.74, -0.004), (0.142, 0.14, 0.1)), 0.05)
    return melt(d, capsule(p, (-0.085, 0.795, -0.006), (0.085, 0.795, -0.006), 0.062), 0.05)


def sleeve(m, thick=0.0, end=WRIST):
    return path(m, [(SHOULDER[0], SHOULDER[1], -0.004), (ELBOW[0], ELBOW[1], -0.006), (end[0], end[1], 0.004)], [0.059 + thick, 0.05 + thick, 0.045 + thick])


def folds(p, at, size):
    """Creases where cloth gathers."""
    return 0.0035 * np.sin((p[..., 1] - at) * 95 + np.sin(p[..., 0] * 28) * 1.3 + p[..., 2] * 18) * np.exp(-((p[..., 1] - at) / size) ** 2)


def hoodie(p):
    m = mirror(p)
    d = melt(trunk(p), sleeve(m), 0.035)
    d = d + folds(m, 0.655, 0.05) + folds(p, 0.53, 0.05) * 0.8
    # Flat hem, cuffs, a kangaroo pocket.
    d = np.maximum(d, 0.462 - p[..., 1])
    hem = np.maximum(np.abs(p[..., 1] - 0.478) - 0.018, ellipsoid(p, (0, 0.5, 0), (0.137, 0.4, 0.104)))
    d = melt(d, hem, 0.006)
    d = np.maximum(d, -(m[..., 1] - 0.535 + (m[..., 0] < 0.12) * 1.0))
    d = melt(d, capsule(m, (0.1925, 0.545, 0.002), (0.1945, 0.53, 0.0035), 0.0465), 0.004)
    pocket = np.maximum(ellipsoid(p, (0, 0.565, 0), (0.137, 0.185, 0.1165)), np.maximum(np.abs(p[..., 0]) - 0.088 + (p[..., 1] - 0.51) * 0.45, np.abs(p[..., 1] - 0.56) - 0.052))
    d = melt(d, np.where(p[..., 2] > 0, pocket, 1), 0.005)
    # The hood lies on the shoulders.
    ring = p - np.array([0, 0.865, -0.022])
    r = np.sqrt((ring[..., 0] / 1.12) ** 2 + (ring[..., 2] / 1.0) ** 2) - 0.082
    y = ring[..., 1] - 0.012 + ring[..., 2] * 0.24
    hood = np.sqrt(r * r + (y / 1.15) ** 2) - (0.03 + 0.014 * np.clip(-ring[..., 2] / 0.08, 0, 1))
    d = melt(d, hood, 0.012)
    d = melt(d, ellipsoid(p, (0, 0.822, -0.108), (0.075, 0.06, 0.036)), 0.025)
    return d


def shirt(p):
    """Plain top with a small collar: guests in summer, cooks and waiters."""
    m = mirror(p)
    d = melt(trunk(p) + 0.004, sleeve(m, -0.004), 0.03) + folds(m, 0.655, 0.045) * 0.7 + folds(p, 0.54, 0.05) * 0.7
    d = np.maximum(d, 0.455 - p[..., 1])
    d = np.maximum(d, -(m[..., 1] - 0.53 + (m[..., 0] < 0.12) * 1.0))
    ring = p - np.array([0, 0.868, -0.008])
    r = np.sqrt(ring[..., 0] ** 2 + ring[..., 2] ** 2) - 0.058
    collar = np.sqrt(r * r + ((ring[..., 1] + ring[..., 2] * 0.3) / 1.7) ** 2) - 0.0125
    return melt(d, collar, 0.006)


def tee(p):
    """Short, wide sleeves."""
    m = mirror(p)
    arm = path(m, [(SHOULDER[0] - 0.004, SHOULDER[1], -0.004), (ELBOW[0] + 0.004, ELBOW[1] + 0.012, -0.006)], [0.06, 0.057])
    # Cut square to the arm.
    end = ((m[..., 0] - ELBOW[0]) * (ELBOW[0] - SHOULDER[0]) + (m[..., 1] - ELBOW[1] - 0.02) * (ELBOW[1] - SHOULDER[1])) / 0.15
    d = melt(trunk(p) + 0.003, np.maximum(arm, np.where(m[..., 0] > 0.12, end, -1)), 0.026) + folds(p, 0.54, 0.05) * 0.7
    d = np.maximum(d, 0.452 - p[..., 1])
    ring = p - np.array([0, 0.862, -0.006])
    r = np.sqrt(ring[..., 0] ** 2 + ring[..., 2] ** 2) - 0.062
    return melt(d, np.sqrt(r * r + (ring[..., 1] + ring[..., 2] * 0.3) ** 2) - 0.011, 0.006)


def bare_arms(p):
    return path(mirror(p), [(SHOULDER[0] + 0.006, SHOULDER[1] - 0.03, -0.004), (ELBOW[0], ELBOW[1], -0.006), (WRIST[0], WRIST[1], 0.004)], [0.036, 0.034, 0.027], 0.015)


def hands(p):
    m = mirror(p)
    d = ellipsoid(m, (0.2, 0.482, 0.008), (0.026, 0.04, 0.034))
    d = melt(d, capsule(m, (0.196, 0.5, 0.03), (0.194, 0.475, 0.046), 0.0125), 0.008)
    return melt(d, capsule(m, (0.196, 0.55, 0.003), (0.1965, 0.49, 0.005), 0.026), 0.012)


def trousers(p):
    m = mirror(p)
    d = ellipsoid(p, (0, 0.475, 0), (0.128, 0.082, 0.1))
    leg = path(m, [(0.066, 0.45, 0), (0.07, KNEE, 0.004), (0.072, 0.09, 0)], [0.071, 0.061, 0.058])
    d = melt(d, leg + folds(m, KNEE, 0.03) * 0.7 + folds(m, 0.1, 0.035) * 0.9, 0.025)
    return np.maximum(d, 0.062 - p[..., 1])


def shoes(p):
    m = mirror(p)
    d = ellipsoid(m, (0.074, 0.048, 0.056), (0.046, 0.044, 0.07))
    d = melt(d, ellipsoid(m, (0.073, 0.058, -0.012), (0.043, 0.054, 0.05)), 0.03)
    return np.maximum(d, 0.017 - p[..., 1])


def soles(p):
    m = mirror(p)
    d = capsule(m * np.array([1, 0, 1]) + np.array([0, 0.014, 0]), (0.074, 0.014, 0.07), (0.072, 0.014, -0.022), 0.05)
    return np.maximum(d + 0.002, np.abs(p[..., 1] - 0.012) - 0.012)


# Hair -----------------------------------------------------------------------
def cap(p, grow, line, back=0.0):
    """Scalp down to a hairline: `line(x, z)` is its height above the middle of the head."""
    d = head_shape(p, grow)
    y = p[..., 1] - HEAD[1]
    return melt(d, 0, 1e-9) * 0 + np.maximum(d, line(p[..., 0], p[..., 2] - HEAD[2]) - y - back)


def lock(p, points, r0, r1, flat=0.6):
    return path(p, points, np.linspace(r0, r1, len(points)), 0.02)


def hair_quiff(p):
    line = lambda x, z: np.where(z > 0.03, 0.078 + 0.25 * np.abs(x), np.where(z > -0.045, 0.03 - 0.5 * (0.03 - z) * 0.6, -0.085)) + 0.0
    d = cap(p, 0.02, line)
    # Swept up from the forehead and over to one side, lock by lock.
    for x0, x1, h, r in [(-0.125, -0.165, 0.10, 0.036), (-0.085, -0.13, 0.165, 0.044), (-0.035, -0.07, 0.2, 0.048), (0.02, 0.0, 0.212, 0.048), (0.07, 0.062, 0.196, 0.044), (0.115, 0.125, 0.15, 0.036)]:
        d = melt(d, lock(p, [(x0 + 0.03, 1.105 + 0.105, 0.135), (x0 + 0.01, 1.105 + h * 0.86, 0.15), (x1, 1.105 + h, 0.085), (x1 * 0.95, 1.105 + h * 0.98, 0.0), (x1 * 0.8, 1.105 + h * 0.75, -0.09)], r * 0.62, r * 0.75), 0.011)
    for s in (-1, 1):
        d = melt(d, lock(p, [(s * 0.172, 1.16, 0.045), (s * 0.186, 1.1, 0.03), (s * 0.176, 1.055, 0.022)], 0.024, 0.012), 0.012)
        d = melt(d, lock(p, [(s * 0.165, 1.2, -0.03), (s * 0.186, 1.12, -0.06), (s * 0.15, 1.02, -0.1)], 0.036, 0.02), 0.014)
    return d


def hair_crop(p):
    line = lambda x, z: np.where(z > 0.03, 0.088 - 1.2 * x * x, np.where(z > -0.045, 0.012, -0.075))
    d = cap(p, 0.022, line)
    for i in range(9):
        a = -1.0 + i * 0.25
        x = np.sin(a) * 0.15
        z = np.cos(a) * 0.15
        d = melt(d, lock(p, [(x * 0.35, 1.29, z * 0.2), (x * 0.86, 1.262, z * 0.78), (x * 1.04 + 0.012, 1.2, z * 1.0)], 0.036, 0.018), 0.01)
    return d


def fringe(p, d, side=0.05, low=0.075):
    for i in range(7):
        a = -1.15 + i * 0.38
        x, z = np.sin(a) * 0.165, np.cos(a) * 0.158
        d = melt(d, lock(p, [(side * 0.6 + x * 0.25, 1.292, 0.04 + z * 0.2), (x * 0.82, 1.255, z * 0.86), (x * 1.06, 1.105 + low + 0.035 * abs(a), z * 1.05)], 0.036, 0.017), 0.01)
    return d


def hair_long(p):
    line = lambda x, z: np.where(z > 0.03, 0.09, np.where(z > -0.01, 0.0, -0.13))
    d = fringe(p, cap(p, 0.024, line))
    for i in range(9):
        a = 1.75 + i * (2 * np.pi - 3.5) / 8
        x, z = np.sin(a) * 0.172, np.cos(a) * 0.165
        out = 1.08 if 1 < i < 7 else 1.0
        d = melt(d, lock(p, [(x * 0.7, 1.24, z * 0.7), (x * 1.08, 1.12, z * 1.06), (x * 1.06 * out, 0.985, z * 1.04 * out), (x * 0.92, 0.845, z * 1.05 - 0.004)], 0.042, 0.026), 0.013)
    return d


def hair_bob(p):
    line = lambda x, z: np.where(z > 0.03, 0.09, np.where(z > 0.0, 0.0, -0.1))
    d = fringe(p, cap(p, 0.026, line), -0.05, 0.06)
    for i in range(9):
        a = 1.45 + i * (2 * np.pi - 2.9) / 8
        x, z = np.sin(a) * 0.178, np.cos(a) * 0.168
        d = melt(d, lock(p, [(x * 0.75, 1.24, z * 0.75), (x * 1.1, 1.12, z * 1.08), (x * 1.08, 0.985, z * 1.06)], 0.044, 0.034), 0.014)
    return d


def hair_bun(p):
    line = lambda x, z: np.where(z > 0.03, 0.1 - 1.6 * x * x, np.where(z > -0.045, 0.01, -0.09))
    d = cap(p, 0.017, line)
    for i in range(11):
        a = i * 2 * np.pi / 11
        x, z = np.sin(a) * 0.162, np.cos(a) * 0.155
        d = melt(d, lock(p, [(x * 1.02, 1.105 + (0.098 if z > 0.05 else 0.02), z * 1.02), (x * 0.8, 1.25, z * 0.72 - 0.02), (0, 1.29, -0.075)], 0.022, 0.026), 0.009)
    bun = ellipsoid(p, (0, 1.325, -0.09), (0.066, 0.058, 0.064))
    a = np.arctan2(p[..., 2] + 0.09, p[..., 0])
    bun = bun + 0.004 * np.sin(a * 3 + (p[..., 1] - 1.32) * 60)
    d = melt(d, bun, 0.012)
    return melt(d, lock(p, [(0.165, 1.15, 0.055), (0.184, 1.07, 0.05), (0.178, 1.01, 0.05)], 0.012, 0.007), 0.01)


def hair_curls(p):
    line = lambda x, z: np.where(z > 0.03, 0.085, np.where(z > -0.045, 0.02, -0.09))
    d = cap(p, 0.02, line)
    n = 64
    for i in range(n):
        y = 1 - 1.45 * (i + 0.5) / n
        q = np.sqrt(1 - y * y)
        a = i * 2.39996
        x, z = np.cos(a) * q, np.sin(a) * q
        if z > 0.15 and y < 0.48:
            continue
        r = 0.036 + 0.007 * np.sin(i * 7.3)
        d = melt(d, length(p - np.array([x * 0.178, 1.115 + y * 0.182, z * 0.174 - 0.004])) - r, 0.007)
    return d


# Odds and ends --------------------------------------------------------------
def brows(p):
    m = mirror(p)
    return path(m, [(0.044, 1.166, 0.1655), (0.068, 1.173, 0.159), (0.094, 1.161, 0.1455)], [0.0066, 0.0078, 0.0056], 0.004)


def eyes(p):
    m = mirror(p)
    return ellipsoid(m, (0.0625, 1.108, 0.1535), (0.0165, 0.0215, 0.0115))


def glints(p):
    return np.minimum(ellipsoid(p, (0.0685, 1.1165, 0.1628), (0.0055, 0.0062, 0.0035)), ellipsoid(p, (-0.0565, 1.1165, 0.1645), (0.0055, 0.0062, 0.0035)))


def mouth(p):
    d = None
    for i in range(4):
        a, b = -0.5 + i * 0.25, -0.25 + i * 0.25
        f = lambda t: (t * 0.062, 1.032 + t * t * 0.045, 0.1605 - t * t * 0.03)
        e = capsule(p, f(a), f(b), 0.0042)
        d = e if d is None else np.minimum(d, e)
    return d


def glasses(p):
    m = mirror(p)
    q = turned(m, (0.064, 1.106, 0.172), 'y', 0.18) - np.array([0.064, 1.106, 0.174])
    r = np.sqrt((q[..., 0] / 1.06) ** 2 + (q[..., 1]) ** 2) - 0.042
    d = np.sqrt(r * r + q[..., 2] ** 2) - 0.0052
    d = np.minimum(d, capsule(m, (0, 1.112, 0.183), (0.02, 1.112, 0.18), 0.0046))
    return np.minimum(d, capsule(m, (0.107, 1.112, 0.163), (0.182, 1.112, 0.0), 0.0046))


def beard(p):
    d = head_shape(p, 0.013)
    y = p[..., 1] - HEAD[1]
    z = p[..., 2] - HEAD[2]
    d = np.maximum(d, np.maximum(y + 0.045 + 0.55 * np.clip(0.16 - z, 0, 1) * 0 - np.clip((0.06 - z) * 0.9, 0, 0.06), -z - 0.03))
    return cut(d, ellipsoid(p, (0, 1.036, 0.18), (0.034, 0.012, 0.03)), 0.006)


def apron(p):
    """A bib and a skirt around the front; the back of the solid lies inside the body."""
    y = p[..., 1]
    bib = np.maximum(trunk(p) - 0.013, np.abs(p[..., 0]) - 0.088)
    skirt = ellipsoid(p, (0, 0.44, 0), (0.157, 0.5, 0.124))
    d = np.where(y > 0.55, melt(bib, np.maximum(skirt, y - 0.55), 0.004), skirt)
    d = np.maximum(d, np.maximum(y - 0.755, 0.24 - y))
    return np.maximum(d, 0.02 - p[..., 2])


def helmet(p):
    d = np.maximum(head_shape(p, 0.036), 1.055 + 0.05 * np.clip((p[..., 2] - 0.02) / 0.12, 0, 1) - p[..., 1])
    open_face = box(p, (0, 1.075, 0.21), (0.128, 0.105, 0.12), 0.05)
    d = cut(d, open_face, 0.01)
    peak = np.maximum(ellipsoid(p, (0, 1.2, 0.1), (0.15, 0.035, 0.155)), 0.06 - p[..., 2])
    return melt(d, peak, 0.012)


def toque(p):
    q = turned(p, (0, 1.26, -0.02), 'x', -0.1)
    d = capsule(q * np.array([1, 1, 1]), (0, 1.245, -0.012), (0, 1.33, -0.012), 0.158, 0.155)
    band = np.maximum(d, np.abs(q[..., 1] - 1.285) - 0.045)
    puff = None
    for i in range(8):
        a = i * np.pi / 4
        e = ellipsoid(q, (np.sin(a) * 0.085, 1.4, np.cos(a) * 0.085 - 0.012), (0.1, 0.085, 0.1))
        puff = e if puff is None else melt(puff, e, 0.012)
    puff = melt(puff, ellipsoid(q, (0, 1.42, -0.012), (0.13, 0.085, 0.13)), 0.02)
    return melt(band, puff, 0.012)


# Things in hand -------------------------------------------------------------
def turned_shape(profile, at, sides=20):
    """A lathe with hard edges: one band per step of the profile."""
    q, n, f = [], [], []
    a = np.linspace(0, 2 * np.pi, sides + 1)
    ring = np.stack([np.sin(a), np.zeros_like(a), np.cos(a)], -1)
    for (r0, y0), (r1, y1) in zip(profile, profile[1:]):
        slope = np.array([y1 - y0, r0 - r1]) / np.hypot(y1 - y0, r0 - r1)
        k = len(q) * (sides + 1)
        for r, y in ((r0, y0), (r1, y1)):
            q.append(ring * r + np.array([0, y, 0]) + np.array(at))
            n.append(ring * slope[0] + np.array([0, slope[1], 0]))
        for i in range(sides):
            c = [k + i, k + i + 1, k + sides + 1 + i, k + sides + 2 + i]
            f += [t for t in ([c[0], c[1], c[3]], [c[0], c[3], c[2]]) if not (r0 == 0 and t == [c[0], c[1], c[3]]) and not (r1 == 0 and t == [c[0], c[3], c[2]])]
    return np.concatenate(q), np.concatenate(n), np.array(f)


HAND = np.array([-0.165, 0.735, 0.275])
CARRIED = [
    (turned_shape([(0, -0.006), (0.135, -0.006), (0.155, 0.012), (0.149, 0.012), (0.132, 0.002), (0, 0.002)], HAND, 26), METAL),
    (turned_shape([(0.03, 0.002), (0.062, 0.014), (0.055, 0.014), (0.028, 0.007), (0, 0.007)], HAND + [-0.055, 0, -0.035], 18), WHITE),
    (turned_shape([(0.046, 0.01), (0.04, 0.03), (0.022, 0.04), (0, 0.043)], HAND + [-0.055, 0, -0.035], 12), FOOD),
    (turned_shape([(0.03, 0.002), (0.058, 0.014), (0.051, 0.014), (0.026, 0.007), (0, 0.007)], HAND + [0.05, 0, 0.045], 18), WHITE),
    (turned_shape([(0.042, 0.01), (0.035, 0.028), (0.02, 0.036), (0, 0.038)], HAND + [0.05, 0, 0.045], 12), FOOD),
    (turned_shape([(0.02, 0.002), (0.026, 0.05), (0.022, 0.05), (0.02, 0.042), (0, 0.042)], HAND + [0.045, 0, -0.06], 12), WHITE),
]

# name, solid, bounds, tone, triangles
PARTS = {
    'body': [
        (skin, ((-0.215, 0.83, -0.2), (0.215, 1.31, 0.2)), SKIN, 640),
        (hands, ((-0.25, 0.42, -0.06), (0.25, 0.58, 0.08)), SKIN, 220),
        (trousers, ((-0.16, 0.05, -0.13), (0.16, 0.57, 0.13)), BOTTOM, 460),
        (shoes, ((-0.14, 0.0, -0.09), (0.14, 0.13, 0.15)), SHOE, 220),
        (soles, ((-0.14, -0.005, -0.1), (0.14, 0.035, 0.15)), SOLE, 110),
        (brows, ((-0.11, 1.14, 0.12), (0.11, 1.19, 0.19)), HAIR, 50),
        (eyes, ((-0.09, 1.08, 0.12), (0.09, 1.14, 0.18)), EYE, 90),
        (glints, ((-0.075, 1.105, 0.15), (0.085, 1.13, 0.175)), WHITE, 24),
        (mouth, ((-0.05, 1.01, 0.13), (0.05, 1.06, 0.18)), EYE, 36),
    ],
    'hoodie': [(hoodie, ((-0.265, 0.45, -0.165), (0.265, 0.93, 0.135)), TOP, 1000)],
    'shirt': [(shirt, ((-0.265, 0.45, -0.14), (0.265, 0.91, 0.135)), TOP, 760)],
    'tee': [
        (tee, ((-0.265, 0.44, -0.14), (0.265, 0.91, 0.135)), TOP, 700),
        (bare_arms, ((-0.25, 0.48, -0.06), (0.25, 0.81, 0.06)), SKIN, 200),
    ],
    'quiff': [(hair_quiff, ((-0.24, 0.98, -0.22), (0.24, 1.38, 0.22)), HAIR, 900)],
    'crop': [(hair_crop, ((-0.23, 0.98, -0.22), (0.23, 1.35, 0.22)), HAIR, 700)],
    'long': [(hair_long, ((-0.25, 0.79, -0.24), (0.25, 1.36, 0.22)), HAIR, 900)],
    'bob': [(hair_bob, ((-0.25, 0.92, -0.24), (0.25, 1.36, 0.22)), HAIR, 860)],
    'bun': [(hair_bun, ((-0.23, 0.98, -0.23), (0.23, 1.41, 0.21)), HAIR, 860)],
    'curls': [(hair_curls, ((-0.25, 0.98, -0.25), (0.25, 1.37, 0.23)), HAIR, 1000)],
    'glasses': [(glasses, ((-0.2, 1.04, -0.02), (0.2, 1.17, 0.2)), METAL, 300)],
    'beard': [(beard, ((-0.21, 0.9, -0.05), (0.21, 1.12, 0.2)), HAIR, 260)],
    'apron': [(apron, ((-0.17, 0.22, 0.0), (0.17, 0.78, 0.16)), APRON, 260)],
    'toque': [(toque, ((-0.24, 1.2, -0.24), (0.24, 1.53, 0.22)), WHITE, 460)],
    'helmet': [(helmet, ((-0.25, 1.0, -0.25), (0.25, 1.36, 0.29)), APRON, 460)],
}


def solid(fn, bounds, voxel=VOXEL):
    lo, hi = np.array(bounds[0], float), np.array(bounds[1], float)
    n = np.ceil((hi - lo) / voxel).astype(int) + 1
    axes = [lo[i] + np.arange(n[i]) * voxel for i in range(3)]
    p = np.stack(np.meshgrid(*axes, indexing='ij'), -1).astype(np.float32)
    d = np.asarray(fn(p), np.float32)
    # Shapes end at their bounds, never open.
    for i in range(3):
        d[tuple(slice(None) if k != i else 0 for k in range(3))] = voxel
        d[tuple(slice(None) if k != i else -1 for k in range(3))] = voxel
    points, quads = net(d)
    return points * voxel + lo, quads


def net(d):
    """The surface where `d` crosses zero: one corner per crossed cell, one face per crossed edge."""
    inside = d < 0
    n = np.array(d.shape) - 1
    total, count = np.zeros((*n, 3), np.float32), np.zeros(n, np.int8)
    corner = lambda o: tuple(slice(o[i], o[i] + n[i]) for i in range(3))
    for axis in range(3):
        for u in (0, 1):
            for v in (0, 1):
                o = [0, 0, 0]
                o[(axis + 1) % 3], o[(axis + 2) % 3] = u, v
                e = list(o)
                e[axis] = 1
                a, b = d[corner(o)], d[corner(e)]
                hit = inside[corner(o)] != inside[corner(e)]
                t = np.zeros_like(a)
                t[hit] = a[hit] / (a[hit] - b[hit])
                for i in range(3):
                    total[..., i] += hit * (t if i == axis else o[i])
                count += hit
    cells = np.argwhere(count > 0)
    at = np.full(n, -1)
    at[tuple(cells.T)] = np.arange(len(cells))
    points = cells + total[tuple(cells.T)] / count[tuple(cells.T)][:, None]
    quads = []
    for axis in range(3):
        u, v = (axis + 1) % 3, (axis + 2) % 3
        lo = [slice(1, -1)] * 3
        lo[axis] = slice(0, -1)
        hi = list(lo)
        hi[axis] = slice(1, None)
        a, b = inside[tuple(lo)], inside[tuple(hi)]
        for one, other, order in ((a, b, (0, 1, 2, 3)), (b, a, (3, 2, 1, 0))):
            e = np.argwhere(one & ~other) + [0 if i == axis else 1 for i in range(3)]
            ring = []
            for du, dv in ((1, 1), (0, 1), (0, 0), (1, 0)):
                c = e.copy()
                c[:, u] -= du
                c[:, v] -= dv
                ring.append(at[tuple(c.T)])
            quads.append(np.stack([ring[i] for i in order], -1))
    return points, np.concatenate(quads)


def mesh_of(name, points, faces):
    me = bpy.data.meshes.new(name)
    me.from_pydata([tuple(q) for q in points], [], [tuple(int(i) for i in f) for f in faces])
    me.update()
    o = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(o)
    return o


def thin(o, triangles):
    """Fewer triangles; the light still falls as on the fine shape."""
    fine = BVHTree.FromPolygons([v.co.copy() for v in o.data.vertices], [tuple(f.vertices) for f in o.data.polygons])
    o.modifiers.clear()
    smooth = o.modifiers.new('smooth', 'SMOOTH')
    smooth.factor, smooth.iterations = 0.5, 2
    d = o.modifiers.new('thin', 'DECIMATE')
    d.ratio = min(1, triangles / (2 * len(o.data.polygons)))
    d.use_collapse_triangulate = True
    deps = bpy.context.evaluated_depsgraph_get()
    done = bpy.data.meshes.new_from_object(o.evaluated_get(deps))
    fine_normals = [Vector(v.normal) for v in o.data.vertices]
    fine_faces = [tuple(f.vertices) for f in o.data.polygons]
    out = []
    for v in done.vertices:
        hit = fine.find_nearest(v.co)
        n = Vector((0, 0, 0))
        for i in fine_faces[hit[2]]:
            n += fine_normals[i]
        out.append(n.normalized())
    return done, np.array([tuple(v.co) for v in done.vertices]), np.array([tuple(n) for n in out]), np.array([tuple(f.vertices) for f in done.polygons])


def ease(a, b, v):
    t = np.clip((v - a) / (b - a), 0, 1)
    return t * t * (3 - 2 * t)


def bones(q, tone, part):
    """Two joints per corner and how much of the second."""
    x, y = q[:, 0], q[:, 1]
    left = x > 0
    n = len(q)
    a, b, w = np.zeros(n, int), np.zeros(n, int), np.zeros(n)
    if part in ('quiff', 'crop', 'bob', 'bun', 'curls', 'glasses', 'beard', 'toque', 'helmet') or tone == EYE or (part == 'body' and tone in (HAIR, WHITE)):
        a[:] = b[:] = SKULL
        return a, b, w
    if part == 'long':
        a[:], b[:] = SKULL, TORSO
        return a, b, ease(0.98, 0.86, y) * 0.75
    if part == 'body' and tone == SKIN:
        head = y > 0.7
        a[head], b[head] = SKULL, TORSO
        w[head] = ease(0.94, 0.88, y[head])
        a[~head] = b[~head] = np.where(left[~head], FORE_L, FORE_R)
        return a, b, w
    if tone in (BOTTOM, SHOE, SOLE):
        thigh, shin = np.where(left, THIGH_L, THIGH_R), np.where(left, SHIN_L, SHIN_R)
        up = y > (HIP + KNEE) / 2 + 0.02
        a = np.where(up, HIPS, thigh)
        b = np.where(up, thigh, shin)
        w = np.where(up, ease(HIP + 0.045, HIP - 0.05, y), ease(KNEE + 0.035, KNEE - 0.035, y))
        return a, b, w
    if part == 'apron':
        a[:], b[:] = TORSO, HIPS
        return a, b, ease(0.56, 0.44, y)
    # Tops: the trunk, then along the sleeve.
    ax, ay = SHOULDER
    along = (np.abs(x) - ax) * (ELBOW[0] - ax) + (y - ay) * (ELBOW[1] - ay)
    along = along / np.hypot(ELBOW[0] - ax, ELBOW[1] - ay)
    arm = ease(0.112, 0.15, np.abs(x)) * ease(0.86, 0.8, y)
    arm = np.maximum(arm, ((np.abs(x) > 0.138) & (y < 0.72)) * 1.0)
    upper, fore = np.where(left, ARM_L, ARM_R), np.where(left, FORE_L, FORE_R)
    low = along > 0.09
    a = np.where(low & (arm > 0.5), upper, TORSO)
    b = np.where(low & (arm > 0.5), fore, upper)
    w = np.where(low & (arm > 0.5), ease(0.115, 0.185, along), arm)
    return a, b, w


def shade(corners, normals, tree, rays=72):
    """How much open sky each corner sees; the ground below counts for half."""
    k = (np.arange(rays) + 0.5) / rays
    phi = np.arccos(1 - 2 * k)
    theta = np.pi * (1 + 5 ** 0.5) * np.arange(rays)
    dirs = np.stack([np.cos(theta) * np.sin(phi), np.cos(phi), np.sin(theta) * np.sin(phi)], -1)
    out = np.zeros(len(corners))
    for i, (q, n) in enumerate(zip(corners, normals)):
        c = dirs @ n
        total = got = 0.0
        o = Vector(q + n * 0.006)
        for d, s in zip(dirs, c):
            if s <= 0.05:
                continue
            total += s
            v = Vector(d)
            if not tree.ray_cast(o, v, 0.5)[0]:
                got += s
        out[i] = got / total if total else 1
    return out


# People who are only a hand high on the screen need no more than this share.
FAR = 0.36


def make():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    near, far = {}, {}
    for part, pieces in PARTS.items():
        near[part], far[part] = [], []
        for fn, bounds, tone, budget in pieces:
            small = max(b - a for a, b in zip(*bounds)) < 0.23 or fn in (glasses,)
            points, quads = solid(fn, bounds, VOXEL * 0.45 if small else VOXEL)
            o = mesh_of(f'{part}-{fn.__name__}', points, quads)
            for made, most in ((near, budget), (far, budget * FAR)):
                if made is far and fn is glints:
                    continue
                me, q, n, f = thin(o, most)
                made[part].append((q, n, f, tone))
            bpy.data.objects.remove(o)
    out = finish(near)
    out |= {f'{part}~': r for part, r in finish(far).items()}
    out['tray'] = out['tray~'] = carried()
    for part, r in out.items():
        print(part, len(r['position']), 'corners', len(r['index']), 'triangles')
    return out


def finish(made):
    """Joints and shade for the pieces of every part."""

    def tree(*names):
        points, faces = [], []
        for q, n, f, tone in (piece for name in names for piece in made[name]):
            faces += [tuple(int(i) + len(points) for i in t) for t in f]
            points += [Vector(v) for v in q]
        return BVHTree.FromPolygons(points, faces)

    out = {}
    for part, pieces in made.items():
        alone = tree(part)
        around = tree(*{'body': ('body', 'shirt', 'crop'), 'shirt': ('body', 'shirt'), 'hoodie': ('body', 'hoodie')}.get(part, ('body', 'shirt', part)))
        rows = {'position': [], 'normal': [], 'shade': [], 'tone': [], 'a': [], 'b': [], 'w': [], 'index': []}
        start = 0
        for q, n, f, tone in pieces:
            a, b, w = bones(q, tone, part)
            # Hair sits on the head: only its own locks and the shoulders shade it.
            ao = shade(q, n, alone if tone in (HAIR, WHITE) else around)
            for key, v in (('position', q), ('normal', n), ('shade', ao), ('tone', np.full(len(q), tone)), ('a', a), ('b', b), ('w', w), ('index', f + start)):
                rows[key].append(v)
            start += len(q)
        out[part] = {k: np.concatenate(v) for k, v in rows.items()}
    return out


def carried():
    rows = {'position': [], 'normal': [], 'tone': [], 'index': []}
    start = 0
    for (q, n, f), tone in CARRIED:
        for key, v in (('position', q), ('normal', n), ('tone', np.full(len(q), tone)), ('index', f + start)):
            rows[key].append(v)
        start += len(q)
    r = {k: np.concatenate(v) for k, v in rows.items()}
    still = np.full(start, TORSO)
    return r | {'shade': np.where(r['normal'][:, 1] < 0, 0.45, 0.95), 'a': still, 'b': still, 'w': np.zeros(start)}


def pack(parts, file):
    """
    Header (JSON: part -> corners, triangles, offset; `part~` is the plain one
    for a distance) and then for each part:
    positions with the share of the second joint, normals with the shade,
    joints and tone, triangles. All numbers little-endian, all blocks on 4 bytes.
    The file is the base64 text of it, which the page packs into its script.
    """
    head, blob = {}, b''
    for name, r in parts.items():
        n, t = len(r['position']), len(r['index'])
        head[name] = [n, t, len(blob)]
        position = np.zeros((n, 4), '<i2')
        position[:, :3] = np.round(np.clip(r['position'] / REACH, -1, 1) * 32767)
        position[:, 3] = np.round(r['w'] * 32767)
        normal = np.zeros((n, 4), 'i1')
        normal[:, :3] = np.round(r['normal'] * 127)
        normal[:, 3] = np.round(np.clip(r['shade'], 0, 1) * 127)
        joints = np.stack([r['a'], r['b'], r['tone'], np.zeros(n)], -1).astype('u1')
        index = r['index'].astype('<u2').tobytes()
        blob += position.tobytes() + normal.tobytes() + joints.tobytes() + index + b'\0' * (-len(index) % 4)
    text = json.dumps(head, separators=(',', ':')).encode()
    text += b' ' * (-len(text) % 4)
    with open(file, 'wb') as f:
        f.write(base64.b64encode(np.array([len(text)], '<u4').tobytes() + text + blob))


COLOURS = {TOP: '#3b3c40', BOTTOM: '#4a4c55', SKIN: '#f0c3a2', HAIR: '#5a3826', SLEEVE: '#3b3c40', SHOE: '#2b2a2c', WHITE: '#f7f4ee', APRON: '#2f3a38', METAL: '#2a2624', FOOD: '#c4622a', EYE: '#241a18', SOLE: '#efece6'}


def preview(parts, file, far=False):
    scene = bpy.context.scene
    line = [('tee', 'quiff', 'glasses'), ('shirt', 'long'), ('shirt', 'crop', 'beard'), ('hoodie', 'bun'), ('shirt', 'bob', 'glasses'), ('hoodie', 'curls'), ('shirt', 'crop', 'apron', 'toque', 'tray'), ('hoodie', 'helmet')]
    hexed = lambda h: [((int(h[i:i + 2], 16) / 255) ** 2.2) for i in (1, 3, 5)] + [1]
    mats = {}
    for k, wear in enumerate(line):
        for part in ('body', *wear):
            r = parts[f'{part}~' if far else part]
            for tone in np.unique(r['tone']):
                pick = np.all(r['tone'][r['index']] == tone, 1)
                me = bpy.data.meshes.new(part)
                me.from_pydata([(q[0] + k * 0.62, -q[2], q[1]) for q in r['position']], [], [tuple(int(i) for i in f) for f in r['index'][pick]])
                me.normals_split_custom_set_from_vertices([(n[0], -n[2], n[1]) for n in r['normal']])
                if tone not in mats:
                    m = bpy.data.materials.new(str(tone))
                    m.use_nodes = True
                    s = m.node_tree.nodes['Principled BSDF']
                    s.inputs['Base Color'].default_value = hexed(COLOURS[tone])
                    s.inputs['Roughness'].default_value = 0.25 if tone in (EYE, METAL) else 0.7
                    mats[tone] = m
                me.materials.append(mats[tone])
                o = bpy.data.objects.new(part, me)
                scene.collection.objects.link(o)
    world = bpy.data.worlds.new('w')
    scene.world = world
    world.use_nodes = True
    world.node_tree.nodes['Background'].inputs[0].default_value = (0.9, 0.87, 0.84, 1)
    world.node_tree.nodes['Background'].inputs[1].default_value = 0.75
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN'))
    sun.data.energy, sun.data.angle = 2.4, 0.4
    sun.rotation_euler = (0.75, 0.55, 0.2)
    scene.collection.objects.link(sun)
    bpy.ops.mesh.primitive_plane_add(size=30)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam'))
    cam.data.lens = 100
    mid = Vector((0.62 * (len(line) - 1) / 2, 0, 0.74))
    d = Vector((0.42, -1, 0.42)).normalized()
    cam.location = mid + d * 12.6
    cam.rotation_euler = (-d).to_track_quat('-Z', 'Y').to_euler()
    scene.collection.objects.link(cam)
    scene.camera = cam
    scene.render.engine = 'CYCLES'
    scene.cycles.samples = 24
    scene.cycles.use_denoising = False
    scene.view_settings.view_transform = 'Standard'
    scene.render.resolution_x, scene.render.resolution_y = 1800, 700
    scene.render.filepath = file
    bpy.ops.render.render(write_still=True)


if __name__ == '__main__':
    parts = make()
    pack(parts, sys.argv[1])
    if len(sys.argv) > 2:
        preview(parts, sys.argv[2], 'far' in sys.argv[3:])

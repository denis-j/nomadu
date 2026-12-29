"""Croatia: a ship's wheel around the red and white chequers, with the walls of Dubrovnik in the waves."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *


def wheel():
    rim = [(0.60, -0.07), (0.745, -0.07), (0.765, -0.05), (0.765, 0.05), (0.745, 0.07), (0.60, 0.07), (0.60, -0.07)]
    loft([[(r * math.cos(TAU * i / 64), y, r * math.sin(TAU * i / 64)) for i in range(64)] for r, y in rim], 'wood', smooth=30, caps=False)
    for y in (-0.072, 0.072):
        for r, w in ((0.615, 0.018), (0.735, 0.018)):
            hoop(r, w, 'gold', at=(0, y, 0), n=60, seg=6)
        for i in range(8):
            a = TAU * i / 8 + math.pi / 8
            box((0.110, 0.022, 0.045), 'gold', at=(0.675 * math.cos(a), y, 0.675 * math.sin(a)), rot=(0, -a, 0))
            ball(0.017, 'bronze', at=(0.675 * math.cos(a), y * 1.25, 0.675 * math.sin(a)), detail=1)
    for i in range(8):
        a = TAU * i / 8
        out = lambda r: (r * math.cos(a), 0, r * math.sin(a))
        profile = [(0.030, 0.40), (0.030, 0.47), (0.050, 0.50), (0.034, 0.53), (0.044, 0.60), (0.044, 0.77), (0.032, 0.80), (0.052, 0.86), (0.050, 0.94), (0.034, 1.01), (0.042, 1.035), (0.024, 1.065), (0, 1.07)]
        lathe(profile, 'wood', rot=(0, math.pi / 2 - a, 0), seg=12, smooth=60)
        for r, k in ((0.785, 0.048), (0.50, 0.054), (1.045, 0.044)):
            q = [Vector(out(r)) + (Vector((-math.sin(a), 0, math.cos(a))) * math.cos(b) + Vector((0, 1, 0)) * math.sin(b)) * k for b in (TAU * j / 12 for j in range(12))]
            tube(q, 0.012, 'gold', closed=True, steps=1, seg=5)


def chequers():
    """Five by five, blown up like a cushion and cut round."""
    r, n, c = 0.40, 5, 0.80 / 5
    for side in (-1, 1):
        for i in range(n):
            for j in range(n):
                x0, z0 = -r + i * c, -r + j * c
                cell = [(x0, z0), (x0 + c, z0), (x0 + c, z0 + c), (x0, z0 + c)]
                pts = []
                for k in range(4):
                    a, b = cell[k], cell[(k + 1) % 4]
                    for t in range(5):
                        q = Vector((a[0] + (b[0] - a[0]) * t / 5, a[1] + (b[1] - a[1]) * t / 5))
                        if q.length > r * 0.985:
                            q = q * (r * 0.985 / q.length)
                        pts.append((q.x, q.y))
                area = abs(sum(p[0] * q[1] - q[0] * p[1] for p, q in zip(pts, pts[1:] + pts[:1]))) / 2
                if area < 0.0012:
                    continue
                mid = Vector((x0 + c / 2, z0 + c / 2))
                bulge = 0.075 * math.sqrt(max(0, 1 - (min(mid.length, r) / (r * 1.05)) ** 2))
                bm = bmesh.new()
                top, low = [], []
                for x, z in pts:
                    k = 0.075 * math.sqrt(max(0, 1 - (math.hypot(x, z) / (r * 1.05)) ** 2))
                    top.append(bm.verts.new((x, side * (0.055 + k), z))); low.append(bm.verts.new((x, side * 0.02, z)))
                m = bm.verts.new((mid.x, side * (0.055 + bulge + 0.012), mid.y)) if mid.length < r else bm.verts.new((sum(p[0] for p in pts) / len(pts), side * (0.062 + bulge), sum(p[1] for p in pts) / len(pts)))
                for q in range(len(pts)):
                    w = (q + 1) % len(pts)
                    if (top[q].co - top[w].co).length < 1e-6:
                        continue
                    bm.faces.new((top[q], top[w], m)); bm.faces.new((top[q], low[q], low[w], top[w]))
                bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
                add(bm, 'red' if (i + j) % 2 == 0 else 'white', smooth=45)
    lathe([(0.385, -0.085), (0.455, -0.085), (0.475, -0.06), (0.475, 0.06), (0.455, 0.085), (0.385, 0.085)], 'gold', rot=FACE, seg=48)
    for y in (-0.088, 0.088):
        for i in range(24):
            a = TAU * i / 24
            ball(0.020, 'blue', at=(0.425 * math.cos(a), y, 0.425 * math.sin(a)), detail=1)


def house(x, y, z, w, d, h, mat='white', turn=0.0):
    p = [box((w, d, h), mat, at=(0, 0, h / 2))]
    p.append(plate([(-d * 0.60, 0), (d * 0.60, 0), (0, d * 0.42)], w * 1.08, 'orange', at=(0, 0, h), rot=(0, 0, math.pi / 2), bevel=0.004, res=1))
    for i in range(max(1, int(w / 0.055))):
        k = max(1, int(w / 0.055))
        for zz in range(max(1, int(h / 0.085))):
            p.append(box((0.022, 0.012, 0.034), 'navy', at=(-w / 2 + w * (i + 0.5) / k, -d / 2, 0.055 + zz * 0.080)))
    group(p, at=(x, y, z), rot=(0, 0, turn))


def tower(x, y, z, r, h):
    lathe([(r * 1.12, 0), (r, h * 0.25), (r * 0.96, h), (r * 1.14, h + 0.025), (r * 1.14, h + 0.055), (0, h + 0.055)], 'stone', at=(x, y, z), seg=20)
    for i in range(9):
        a = TAU * i / 9
        box((0.034, 0.030, 0.045), 'stone', at=(x + r * 1.04 * math.cos(a), y + r * 1.04 * math.sin(a), z + h + 0.075), rot=(0, 0, a))
    for i in range(5):
        a = math.pi * (1.1 + 0.2 * i)
        box((0.016, 0.016, 0.05), 'black', at=(x + r * 0.99 * math.cos(a), y + r * 0.99 * math.sin(a), z + h * 0.68), rot=(0, 0, a + math.pi / 2))


def dubrovnik():
    y, z = -0.27, -0.80
    loft([[(x, -0.44 + 0.36 * (1 if k else 0), zz) for x, zz, k in ((-0.62, z - 0.12, 0), (0.62, z - 0.12, 0), (0.62, z - 0.12, 1), (-0.62, z - 0.12, 1))],
          [(x, -0.40 + 0.30 * (1 if k else 0), zz) for x, zz, k in ((-0.56, z + 0.06, 0), (0.56, z + 0.06, 0), (0.56, z + 0.06, 1), (-0.56, z + 0.06, 1))]], 'stone', smooth=20)
    box((1.06, 0.05, 0.20), 'stone', at=(0, -0.385, z + 0.13))
    for i in range(15):
        box((0.040, 0.05, 0.036), 'stone', at=(-0.49 + i * 0.07, -0.385, z + 0.245))
    for x, r, h in ((-0.55, 0.095, 0.30), (0.56, 0.085, 0.26)):
        tower(x, -0.34, z + 0.02, r, h)
    house(-0.36, -0.25, z + 0.05, 0.17, 0.14, 0.26); house(-0.17, -0.22, z + 0.05, 0.16, 0.15, 0.33, 'stone'); house(0.37, -0.24, z + 0.05, 0.18, 0.14, 0.25)
    house(0.19, -0.23, z + 0.05, 0.14, 0.14, 0.32); house(-0.27, -0.31, z + 0.05, 0.13, 0.10, 0.20, 'stone'); house(0.28, -0.32, z + 0.05, 0.13, 0.10, 0.19, 'stone')
    # the bell tower
    box((0.105, 0.105, 0.52), 'white', at=(0.01, -0.27, z + 0.31))
    box((0.125, 0.125, 0.018), 'gold', at=(0.01, -0.27, z + 0.47)); box((0.13, 0.13, 0.02), 'gold', at=(0.01, -0.27, z + 0.575))
    box((0.045, 0.115, 0.075), 'navy', at=(0.01, -0.27, z + 0.525))
    disc(0.034, 0.012, 'gold', at=(0.01, -0.325, z + 0.40), seg=16, edge=0.003)
    ball(0.055, 'patina', at=(0.01, -0.27, z + 0.585), scale=(1, 1, 1.15)); rod(0.006, 0.09, 'gold', at=(0.01, -0.27, z + 0.68), seg=5)


def waves():
    for row, (y, z, n, mat) in enumerate(((-0.455, -0.835, 9, 'blue'), (-0.500, -0.910, 9, 'sky'), (-0.545, -0.985, 8, 'blue'))):
        for i in range(n):
            x = -0.68 + 1.36 * (i + 0.5 * (row % 2)) / n + 0.06
            p = [crest([(-0.13, -0.07), (-0.09, 0.02), (-0.02, 0.078), (0.055, 0.070), (0.082, 0.030), (0.045, 0.035), (0.028, 0.010), (0.075, -0.035), (0.13, -0.07)], 0.06, mat, (0, 0, 0), 0.014)]
            p.append(tube([(-0.09, -0.02, 0.025), (-0.02, -0.022, 0.082), (0.055, -0.022, 0.074), (0.084, -0.02, 0.030)], 0.013, 'white', steps=2, seg=5))
            group(p, at=(x, y, z), scale=0.92)


def build():
    wheel(); chequers(); dubrovnik(); waves()
    plate(oval(0.50, 0.100, 36, 6), 0.06, 'gold', at=(0, -0.600, -1.035), bevel=0.014)
    plate(oval(0.47, 0.074, 36, 6), 0.05, 'red', at=(0, -0.615, -1.035), bevel=0.006)
    words('CROATIA', 0.150, 0.04, 'gold', at=(0, -0.642, -1.038), spacing=1.1, width=0.76)
    box((1.34, 0.52, 0.12), 'navy', at=(0, -0.31, -1.030))


if __name__ == '__main__':
    run(build, fit=1.94, lift=0.0)

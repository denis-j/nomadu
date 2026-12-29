"""Spain: a guitar before an open fan, with castanets and carnations."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

HUB = -0.50


def fan():
    a0, a1, n = math.radians(-4), math.radians(184), 34
    def at(r, i, y=0.0):
        a = a0 + (a1 - a0) * i / n
        return (r * math.cos(a), y + (0.030 if i % 2 else -0.030) * r, HUB + r * math.sin(a))
    def sheet(r0, r1, mat, y=0.0, thick=0.022, wave=0.0):
        bm = bmesh.new()
        rows = [[bm.verts.new(at(r + (wave if (i % 2) and r == r1 else 0), i, y)) for i in range(n + 1)] for r in (r0, (r0 + r1) / 2, r1)]
        for p, q in zip(rows, rows[1:]):
            for i in range(n):
                bm.faces.new((p[i], p[i + 1], q[i + 1], q[i]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=thick)
        add(bm, mat, at=(0, 0.16, 0), smooth=20)
    sheet(0.50, 1.02, 'red')
    sheet(0.99, 1.10, 'black', thick=0.030, wave=0.035)
    sheet(0.475, 0.530, 'gold', thick=0.034)
    sheet(0.945, 0.985, 'gold', thick=0.034)
    for i in range(1, n, 2):  # the sticks
        a = a0 + (a1 - a0) * i / n
        for r0, r1, w, m in ((0.02, 0.50, 0.018, 'black'),):
            tube([(r0 * math.cos(a), 0.16, HUB + r0 * math.sin(a)), (r1 * math.cos(a), 0.165, HUB + r1 * math.sin(a))], w, m, steps=1, seg=6, taper=lambda t: 0.8 + 0.9 * t)
        for r, s in ((0.30, 0.020), (0.40, 0.026)):
            ball(s, 'gold', at=(r * math.cos(a), 0.140, HUB + r * math.sin(a)), detail=1)
    for i in range(2, n, 3):  # dots, on both sides
        a = a0 + (a1 - a0) * (i + 0.5) / n
        for r in ((0.64, 0.86) if (i // 3) % 2 else (0.75,)):
            for y in (0.150, 0.172):
                ball(0.040, 'white', at=(r * math.cos(a), y, HUB + r * math.sin(a)), scale=(1, 0.40, 1), detail=2)
    disc(0.062, 0.12, 'gold', at=(0, 0.16, HUB))


def guitar(at, scale, turn):
    half = [(0, -0.55), (0.20, -0.535), (0.345, -0.43), (0.385, -0.27), (0.33, -0.10), (0.245, 0.02), (0.235, 0.11), (0.280, 0.22), (0.275, 0.335), (0.185, 0.42), (0.07, 0.435)]
    ring = half + [(-x, z) for x, z in reversed(half[1:])]
    p = []
    p.append(crest(ring, 0.215, 'wood', (0, 0, 0), 0.012))
    p.append(crest([(x * 0.985, z * 0.985 - 0.001) for x, z in ring], 0.03, 'amber', (0, -0.108, 0), 0.006))
    p.append(crest([(x * 0.985, z * 0.985 - 0.001) for x, z in ring], 0.03, 'crust', (0, 0.108, 0), 0.006))
    edge = [(x, 0, z) for x, z in ring]
    for y in (-0.112, 0.112):
        p.append(tube([(x * 0.99, y, z * 0.99) for x, _, z in edge], 0.014, 'white', closed=True, steps=5, seg=6))
    # the hole and its mosaic
    p.append(disc(0.112, 0.02, 'black', at=(0, -0.122, 0.045), seg=32))
    for r, w, m in ((0.118, 0.010, 'gold'), (0.142, 0.012, 'red'), (0.165, 0.009, 'gold')):
        p.append(hoop(r, w, m, at=(0, -0.126, 0.045), n=36, seg=6))
    for i in range(18):
        a = TAU * i / 18
        p.append(ball(0.012, 'white', at=(0.142 * math.cos(a), -0.138, 0.045 + 0.142 * math.sin(a)), detail=1))
    # neck, frets, head
    p.append(box((0.092, 0.050, 0.80), 'black', at=(0, -0.140, 0.555)))
    p.append(box((0.088, 0.080, 0.62), 'wood', at=(0, -0.085, 0.70)))
    for i in range(13):
        z = 0.945 - 0.80 * (1 - 0.5 ** (i / 9))
        p.append(box((0.094, 0.012, 0.011), 'gold', at=(0, -0.168, z)))
    head = [(-0.055, 0), (0.055, 0), (0.085, 0.05), (0.085, 0.27), (0.045, 0.30), (0, 0.275), (-0.045, 0.30), (-0.085, 0.27), (-0.085, 0.05)]
    p += group([plate(head, 0.055, 'wood', bevel=0.010)] + [plate(oval(0.013, 0.080, 16, 4), 0.062, 'black', at=(s * 0.040, 0, 0.155), bevel=0.003) for s in (-1, 1)], at=(0, -0.120, 0.945), rot=(-0.16, 0, 0))
    for s in (-1, 1):
        for i in range(3):
            z = 1.030 + i * 0.080
            p.append(rod(0.010, 0.07, 'gold', at=(s * 0.110, -0.095, z), rot=(0, math.pi / 2, 0), seg=6))
            p.append(ball(0.028, 'white', at=(s * 0.148, -0.095, z), scale=(0.7, 0.6, 1.1), detail=1))
    p.append(box((0.27, 0.030, 0.042), 'wood', at=(0, -0.135, -0.285)))
    p.append(box((0.16, 0.022, 0.012), 'white', at=(0, -0.155, -0.280)))
    for i in range(6):
        x = (i - 2.5)
        p.append(tube([(x * 0.0150, -0.180, 0.955), (x * 0.0215, -0.170, -0.285)], 0.0045, ('silver', 'gold')[i < 3], steps=1, seg=4))
    return group(p, at=at, rot=(0, turn, 0), scale=scale)


def carnation(at, r, mat='red'):
    p = []
    for i, (k, n) in enumerate(((1.0, 13), (0.84, 11), (0.66, 10), (0.48, 8), (0.30, 6))):
        # fringed layers, each cupped a little more than the one below
        rings = []
        for q, y in ((0.0, 0.10), (0.55, 0.04), (1.0, -0.16 - 0.05 * i)):
            rings.append([(q * r * k * (1 + (0.13 * (-1) ** j if q == 1 else 0)) * math.cos(TAU * j / (2 * n) + i), (y - 0.17 * i) * r + (0.05 * r * (-1) ** j if q == 1 else 0), q * r * k * (1 + (0.13 * (-1) ** j if q == 1 else 0)) * math.sin(TAU * j / (2 * n) + i)) for j in range(2 * n)])
        bm = bmesh.new()
        rows = [[bm.verts.new(v) for v in ring] for ring in rings[1:]]
        mid = bm.verts.new(rings[0][0])
        for j in range(2 * n):
            bm.faces.new((rows[0][j], rows[0][(j + 1) % (2 * n)], rows[1][(j + 1) % (2 * n)], rows[1][j]))
            bm.faces.new((mid, rows[0][(j + 1) % (2 * n)], rows[0][j]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=r * 0.07)
        p.append(add(bm, mat, smooth=35))
    p.append(ball(r * 0.17, mat, at=(0, -r * 0.80, 0), detail=1))
    p.append(ball(r * 0.45, 'green', at=(0, r * 0.25, 0), detail=1))
    return group(p, at=at)


def castanet(at, turn, scale):
    p = []
    shell = [(0, -0.17), (0.13, -0.12), (0.17, 0.01), (0.12, 0.12), (0.07, 0.17), (0.03, 0.14), (-0.03, 0.14), (-0.07, 0.17), (-0.12, 0.12), (-0.17, 0.01), (-0.13, -0.12)]
    for y in (-0.055, 0.055):
        p.append(crest(shell, 0.085, 'black', (0, y, 0), 0.036))
    p.append(ball(0.105, 'black', at=(0, -0.080, -0.02), scale=(1, 0.42, 1)))
    p.append(hoop(0.060, 0.010, 'gold', at=(0, -0.120, -0.02), n=20, seg=5))
    p.append(tube([(-0.05, -0.05, 0.13), (-0.02, -0.09, 0.22), (0.05, 0.0, 0.24), (0.04, 0.06, 0.13)], 0.014, 'red', seg=6))
    p.append(tube([(0.0, -0.05, 0.23), (0.12, -0.08, 0.19), (0.17, -0.10, 0.06)], 0.012, 'red', seg=6))
    p.append(lathe([(0, 0.02), (0.018, 0.015), (0.032, -0.07), (0, -0.075)], 'red', at=(0.17, -0.10, 0.05), seg=10))
    return group(p, at=at, rot=(0, turn, 0), scale=scale)


def build():
    fan()
    guitar((-0.045, -0.12, -0.155), 0.97, 0.20)
    castanet((-0.57, -0.24, -0.44), -0.35, 1.12); castanet((-0.35, -0.36, -0.53), 0.45, 1.05)
    for x, y, z, r, m in ((0.44, -0.28, -0.46, 0.165, 'red'), (0.66, -0.20, -0.56, 0.130, 'yellow'), (0.27, -0.34, -0.60, 0.120, 'yellow'), (0.52, -0.34, -0.66, 0.120, 'red')):
        carnation((x, y, z), r, m)
    for x, z, a, l in ((0.56, -0.40, 0.9, 0.26), (0.72, -0.48, 0.3, 0.26), (0.34, -0.42, 2.0, 0.20), (0.72, -0.64, -0.2, 0.24)):
        leaf(l, 0.070, 'green', (x, -0.20, z), a, thick=0.4)
    band = [(-0.62, 0.150), (-0.31, 0.110), (0, 0.098), (0.31, 0.110), (0.62, 0.150), (0.62, -0.070), (0.31, -0.110), (0, -0.122), (-0.31, -0.110), (-0.62, -0.070)]
    for s in (-1, 1):
        plate([(s * 0.50, 0.17), (s * 0.90, 0.24), (s * 0.80, 0.12), (s * 0.88, 0.02), (s * 0.50, -0.04)], 0.05, 'red', at=(0, -0.22, -0.83), bevel=0.010)
    plate(band, 0.06, 'gold', at=(0, -0.34, -0.83), bevel=0.014)
    plate([(x * 0.96, z * 0.80 + 0.002) for x, z in band], 0.05, 'red', at=(0, -0.362, -0.83), bevel=0.006)
    words('SPAIN', 0.190, 0.045, 'gold', at=(0, -0.392, -0.845), spacing=1.15, width=0.68)
    box((0.90, 0.42, 0.06), 'wood', at=(0, -0.08, -0.80))
    box((0.96, 0.46, 0.03), 'gold', at=(0, -0.08, -0.84))


if __name__ == '__main__':
    run(build, fit=1.96, lift=0.0)

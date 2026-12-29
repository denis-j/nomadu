"""France: the Eiffel Tower on a pleated tricolour cockade with ribbons and laurel."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *


def pleats(r0, r1, n, mat, y, deep=0.030, thick=0.05):
    """A ring of folded ribbon."""
    rings = []
    for r, f, back in ((r0, 0.5, 0), (r1, 1.0, 0), (r1, 1.0, 1), (r0, 0.5, 1)):
        ring = []
        for i in range(n * 2):
            a = TAU * i / (n * 2)
            fold = deep * f * (1 if i % 2 else -1)
            out = r * (1.012 if i % 2 and f == 1.0 else 1)
            ring.append((out * math.cos(a), y + fold + thick * back, out * math.sin(a)))
        rings.append(ring)
    return loft(rings + [rings[0]], mat, smooth=20, caps=False)


def ribbon(points, width, mat, y):
    """A flat band that hangs in a soft wave and ends in a swallowtail."""
    line, bm, sides = smooth_line(points, 6), bmesh.new(), []
    n = len(line)
    for back in (0, 0.022):
        rows = []
        for i, q in enumerate(line):
            d = (line[min(n - 1, i + 1)] - line[max(0, i - 1)]).normalized()
            across = Vector((d.z, 0, -d.x))
            wave = 0.022 * math.sin(i * 0.9)
            tail = d * (0.075 if i == n - 1 else 0)
            rows.append([bm.verts.new(q + across * width * k + Vector((0, y + back + wave, 0)) + (tail if k else -tail * 0.4)) for k in (-0.5, 0, 0.5)])
        for a, b in zip(rows, rows[1:]):
            for j in range(2):
                bm.faces.new((a[j], a[j + 1], b[j + 1], b[j]))
        sides.append([r[0] for r in rows] + [rows[-1][1]] + [r[2] for r in reversed(rows)] + [rows[0][1]])
    for i in range(len(sides[0])):
        j = (i + 1) % len(sides[0])
        bm.faces.new((sides[0][i], sides[0][j], sides[1][j], sides[1][i]))
    return add(bm, mat, smooth=60)


def half(z):
    """Half the tower's width at height z, from 0 to 1.78."""
    return 0.030 + 0.335 * math.exp(-z * 2.35)


def tower(at, scale):
    p, mat = [], 'bronze'
    turns = [Matrix.Rotation(i * math.pi / 2, 3, 'Z') for i in range(4)]
    levels = [0, 0.13, 0.26, 0.38, 0.50, 0.62, 0.74, 0.86, 0.98, 1.10, 1.22, 1.34, 1.46, 1.58]
    inner = lambda z: max(0.0, half(z) - (0.135 - 0.10 * min(1, z / 0.62)))
    for t in turns:
        p.append(tube([t @ Vector((half(z), half(z), z)) for z in levels], 0.020, mat, steps=1, seg=6, taper=lambda k: 1.15 - 0.55 * k))
        for i, (a, b) in enumerate(zip(levels, levels[1:])):
            wa, wb = half(a), half(b)
            if b <= 0.63:  # four separate feet below the second floor
                ia, ib = inner(a), inner(b)
                for s in (-1, 1):
                    p.append(tube([t @ Vector((s * ia, -wa, a)), t @ Vector((s * ib, -wb, b))], 0.014, mat, steps=1, seg=5))
                    p.append(tube([t @ Vector((s * ia, -wa, a)), t @ Vector((s * wb, -wb, b))], 0.0095, 'gold', steps=1, seg=4))
                    p.append(tube([t @ Vector((s * wa, -wa, a)), t @ Vector((s * ib, -wb, b))], 0.0095, 'gold', steps=1, seg=4))
                    p.append(tube([t @ Vector((s * ib, -wb, b)), t @ Vector((s * wb, -wb, b))], 0.010, mat, steps=1, seg=4))
            else:
                p.append(tube([t @ Vector((-wa, -wa, a)), t @ Vector((wb, -wb, b))], 0.008, 'gold', steps=1, seg=4))
                p.append(tube([t @ Vector((wa, -wa, a)), t @ Vector((-wb, -wb, b))], 0.008, 'gold', steps=1, seg=4))
                p.append(tube([t @ Vector((-wb, -wb, b)), t @ Vector((wb, -wb, b))], 0.009, mat, steps=1, seg=4))
        # the great arch between the feet
        r = 0.200
        for k, w in ((1.0, 0.016), (1.17, 0.011)):
            p.append(tube([t @ Vector((r * k * math.cos(a), -half(0.06 + 0.21 * math.sin(a)) - 0.004, 0.02 + r * 1.02 * k * math.sin(a))) for a in (math.pi * i / 12 for i in range(13))], w, 'gold', steps=1, seg=6))
        p.append(box((0.17, 0.17, 0.055), 'stone', at=t @ Vector((0.297, 0.297, 0.0))))
    for z, h, extra in ((0.265, 0.050, 0.045), (0.625, 0.045, 0.034), (1.585, 0.045, 0.026)):
        w = half(z) + extra
        p.append(box((2 * w, 2 * w, h), 'gold', at=(0, 0, z)))
        p.append(box((2 * w + 0.03, 2 * w + 0.03, 0.012), mat, at=(0, 0, z + h / 2)))
        p.append(box((2 * w + 0.03, 2 * w + 0.03, 0.012), mat, at=(0, 0, z - h / 2)))
    p.append(lathe([(0.045, 0), (0.045, 0.035), (0.030, 0.055), (0.012, 0.075), (0.008, 0.19), (0, 0.20)], mat, at=(0, 0, 1.60), seg=12))
    return group(p, at=at, scale=scale)


def build():
    for s in (-1, 1):
        for i, mat in enumerate(('red', 'white', 'navy')):
            ribbon([(s * (0.13 + i * 0.11), 0, -0.70), (s * (0.20 + i * 0.13), 0, -0.84), (s * (0.24 + i * 0.16), 0, -0.98 + i * 0.075)], 0.150, mat, 0.115 - i * 0.022)
    pleats(0.55, 0.86, 44, 'red', 0.060, deep=0.034)
    pleats(0.36, 0.67, 40, 'white', 0.015, deep=0.030)
    pleats(0.05, 0.47, 32, 'navy', -0.030, deep=0.026)
    disc(0.70, 0.03, 'gold', at=(0, 0.125, 0), seg=56)
    hoop(0.70, 0.022, 'gold', at=(0, 0.140, 0), n=56)
    for i in range(12):
        a = TAU * i / 12
        plate(star(0.055), 0.02, 'white', at=(0.57 * math.cos(a), 0.142, 0.57 * math.sin(a)), bevel=0.004, res=1)
    words('RF', 0.50, 0.04, 'navy', at=(0, 0.150, 0.0), rot=(0, 0, math.pi), bevel=0.012, width=0.52)
    tower(at=(0, -0.30, -0.80), scale=1.01)
    # a banner across the feet, laurel on both sides
    for s in (-1, 1):
        laurel(0.655, -math.pi / 2 + s * 0.62, -math.pi / 2 + s * 2.05, 'green', -0.10, n=8, length=0.21, width=0.085, berry='gold')
    band = [(-0.60, 0.075), (-0.30, 0.040), (0, 0.028), (0.30, 0.040), (0.60, 0.075), (0.60, -0.105), (0.30, -0.140), (0, -0.152), (-0.30, -0.140), (-0.60, -0.105)]
    plate(band, 0.055, 'gold', at=(0, -0.665, -0.80), bevel=0.014)
    plate([(x * 0.955, z * 0.76 - 0.013) for x, z in band], 0.05, 'navy', at=(0, -0.685, -0.80), bevel=0.006)
    words('FRANCE', 0.165, 0.04, 'gold', at=(0, -0.712, -0.862), spacing=1.15, width=0.70)
    for s in (-1, 1):
        plate([(s * 0.50, 0.10), (s * 0.80, 0.16), (s * 0.73, 0.075), (s * 0.80, -0.02), (s * 0.50, -0.08)], 0.04, 'red', at=(0, -0.620, -0.815), bevel=0.010)
        plate(star(0.042), 0.03, 'gold', at=(s * 0.485, -0.712, -0.835), bevel=0.004, res=1)
    box((0.70, 0.62, 0.04), 'stone', at=(0, -0.34, -0.835))


if __name__ == '__main__':
    run(build, fit=1.94, lift=0.0)

"""United States: the Statue of Liberty before a shield of stars and stripes."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

# the right half of the shield, from the top middle down to the tip
HALF = smooth_line([(0.0, 0.78, 0), (0.20, 0.80, 0), (0.40, 0.90, 0), (0.60, 0.78, 0), (0.78, 0.84, 0), (0.80, 0.55, 0), (0.86, 0.20, 0), (0.80, -0.20, 0), (0.58, -0.58, 0), (0.28, -0.82, 0), (0.0, -0.98, 0)], 5)


def outline(k=1.0, dz=0.0):
    right = [(p.x * k, p.y * k + dz) for p in HALF]
    return right + [(-x, z) for x, z in right[-2:0:-1]]


def edge(x, low):
    """Where a vertical line meets the shield, at the bottom or the top."""
    pts = [(p.x * 0.93, p.y * 0.93) for p in HALF]
    hits = [a[1] + (b[1] - a[1]) * (abs(x) - a[0]) / (b[0] - a[0]) for a, b in zip(pts, pts[1:]) if a[0] != b[0] and min(a[0], b[0]) <= abs(x) <= max(a[0], b[0])]
    return (min(hits) if low else max(hits)) if hits else None


def stripes(y, side):
    n = 11
    w = 0.79 * 2 / n
    for i in range(n):
        x0, x1 = -0.79 + i * w, -0.79 + (i + 1) * w
        xs = [x0 + (x1 - x0) * k / 4 for k in range(5)]
        low = [(x, edge(x, True)) for x in xs]
        low = [(x, z) for x, z in low if z is not None and z < 0.26]
        if len(low) > 1:
            plate([(low[-1][0], 0.27), (low[0][0], 0.27)] + low, 0.05 if i % 2 else 0.036, 'white' if i % 2 else 'red', at=(0, y, 0), bevel=0.008, res=1)
    xs = [-0.785 + 1.57 * k / 36 for k in range(37)]
    top = [(x, edge(x, False)) for x in xs]
    plate([(0.785, 0.25), *[(x, z) for x, z in reversed(top) if z is not None], (-0.785, 0.25)], 0.05, 'navy', at=(0, y, 0), bevel=0.008)
    box((1.60, 0.062, 0.030), 'gold', at=(0, y, 0.262))


def liberty(at, scale):
    p, mat = [], 'patina'
    # star fort and pedestal
    p.append(box((0.62, 0.56, 0.07), 'stone', at=(0, 0, 0.035)))
    p.append(box((0.50, 0.46, 0.05), 'bronze', at=(0, 0, 0.09)))
    p.append(box((0.42, 0.40, 0.25), 'stone', at=(0, 0, 0.235), taper=0.86))
    for side in range(4):
        t = Matrix.Rotation(side * math.pi / 2, 3, 'Z')
        for x in (-0.10, 0, 0.10):
            p.append(box((0.055, 0.03, 0.12), 'bronze', at=t @ Vector((x, -0.187, 0.245)), rot=(0, 0, side * math.pi / 2)))
    p.append(box((0.42, 0.40, 0.035), 'gold', at=(0, 0, 0.375)))
    # the robe, in deep folds
    rings = []
    for z, r, fold in ((0.39, 0.180, 0.10), (0.50, 0.168, 0.11), (0.68, 0.152, 0.10), (0.84, 0.142, 0.08), (0.96, 0.140, 0.07), (1.06, 0.148, 0.05), (1.14, 0.140, 0.04), (1.20, 0.095, 0.02), (1.24, 0.048, 0)):
        rings.append([(r * (1 + fold * math.sin(11 * a + z * 2.2)) * math.cos(a), 0.80 * r * (1 + fold * math.sin(11 * a + z * 2.2)) * math.sin(a), z) for a in (TAU * i / 66 for i in range(66))])
    p.append(loft(rings, mat, smooth=60))
    for i in range(6):  # the shawl, thrown over from her left shoulder
        t = i / 5
        p.append(tube([(0.115, -0.045, 1.175 - t * 0.05), (0.03, -0.125 - 0.015 * t, 1.06 - t * 0.15), (-0.10, -0.110, 0.96 - t * 0.21), (-0.145, 0.0, 0.92 - t * 0.21)], 0.024, mat, seg=6, steps=4))
    p.append(rod(0.042, 0.10, mat, at=(0, 0, 1.27), seg=12))
    p.append(ball(0.078, mat, at=(0, -0.008, 1.365), scale=(0.86, 0.95, 1.12), detail=3))
    p.append(ball(0.082, mat, at=(0, 0.022, 1.385), scale=(0.98, 0.95, 0.95), detail=2))
    p.append(plate([(-0.010, 0.022), (0.010, 0.022), (0.014, -0.016), (-0.014, -0.016)], 0.03, mat, at=(0, -0.080, 1.362), bevel=0.004, res=1))
    for s in (-1, 1):
        p.append(ball(0.0095, 'black', at=(s * 0.026, -0.077, 1.378), detail=1))
    p.append(ball(0.016, 'bronze', at=(0, -0.076, 1.325), scale=(1.2, 0.5, 0.4), detail=1))
    p.append(tube([(-0.085, 0.0, 1.420), (-0.055, -0.070, 1.425), (0, -0.092, 1.428), (0.055, -0.070, 1.425), (0.085, 0.0, 1.420)], 0.017, 'gold', seg=6, steps=3))
    for i in range(7):
        a = math.pi * (i + 0.5) / 7
        p.append(rod(0.014, 0.165, 'gold', at=(math.cos(a) * 0.150, 0.0 - 0.02, 1.430 + math.sin(a) * 0.145), rot=(0, math.pi / 2 - a, 0), seg=6, top=0.002))
    # the arm with the torch
    p.append(tube([(-0.095, 0, 1.165), (-0.175, -0.01, 1.30), (-0.215, -0.02, 1.47), (-0.225, -0.02, 1.62)], 0.050, mat, seg=10, steps=4, taper=lambda t: 1.20 - 0.62 * t))
    p.append(lathe([(0.018, 0), (0.022, 0.09), (0.060, 0.12), (0.066, 0.15), (0.040, 0.155), (0, 0.155)], 'gold', at=(-0.227, -0.02, 1.58), seg=16))
    for r, x, z, mat2 in ((0.046, 0, 0.19, 'orange'), (0.034, 0.012, 0.245, 'yellow'), (0.020, -0.004, 0.295, 'yellow')):
        p.append(ball(r, mat2, at=(-0.227 + x, -0.02, 1.58 + z), scale=(0.9, 0.9, 1.5)))
    # the arm with the tablet
    p.append(tube([(0.105, 0, 1.155), (0.175, -0.025, 1.03), (0.130, -0.115, 0.965)], 0.046, mat, seg=10, steps=4, taper=lambda t: 1.15 - 0.45 * t))
    p.append(box((0.125, 0.034, 0.205), 'bronze', at=(0.150, -0.120, 1.055), rot=(-0.12, 0.16, -0.25)))
    return group(p, at=at, scale=scale)


def build():
    plate(outline(1.0), 0.10, 'gold', bevel=0.022)
    stripes(-0.048, -1); stripes(0.048, 1)
    tube([(x * 0.965, 0, z * 0.965) for x, z in outline(1.0)][::2], 0.034, 'gold', closed=True, steps=1, seg=8, flat=1.9)
    for y in (-0.082, 0.082):
        for row, (z, n) in enumerate(((0.665, 4), (0.525, 5), (0.385, 6))):
            for i in range(n):
                x = (i - (n - 1) / 2) * 0.265
                if abs(x) > 0.70 or (row == 0 and abs(x) > 0.62):
                    continue
                plate(star(0.062), 0.030, 'white', at=(x, y, z), bevel=0.006, res=1)
    # wheat and laurel around the foot, and the banner
    for s in (-1, 1):
        laurel(0.93, -math.pi / 2 + s * 0.28, -math.pi / 2 + s * 1.30, 'gold', -0.02, n=9, length=0.19, width=0.075, berry='red')
    liberty(at=(0, -0.30, -0.86), scale=1.02)
    band = [(-0.50, 0.095), (0.50, 0.095), (0.50, -0.105), (-0.50, -0.105)]
    plate(band, 0.05, 'gold', at=(0, -0.635, -0.835), bevel=0.014)
    plate([(x * 0.95, z * 0.76) for x, z in band], 0.05, 'navy', at=(0, -0.655, -0.835), bevel=0.006)
    words('USA', 0.185, 0.04, 'gold', at=(0, -0.682, -0.842), spacing=1.3, width=0.42)
    for s in (-1, 1):
        plate(star(0.052), 0.03, 'white', at=(s * 0.345, -0.684, -0.840), bevel=0.005, res=1)
        plate([(s * 0.42, 0.13), (s * 0.70, 0.16), (s * 0.635, 0.045), (s * 0.70, -0.07), (s * 0.42, -0.07)], 0.04, 'red', at=(0, -0.590, -0.860), bevel=0.010)


if __name__ == '__main__':
    run(build, fit=1.96, lift=0.0)

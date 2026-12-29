"""Brazil: a toucan before the diamond and the blue globe of the flag, among the leaves of the rainforest."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *


def monstera(at, turn, size, mat, y=0.0):
    """A big leaf with deep cuts."""
    pts = []
    n = 5
    for side in (1, -1):
        rows = []
        for i in range(n):
            t = i / (n - 1)
            w = 0.46 * math.sin(math.pi * (0.20 + 0.72 * (1 - t))) + 0.06
            z = 0.06 + 0.78 * t
            rows += [(side * w * 0.60, z - 0.055), (side * w * 0.96, z - 0.055), (side * w * 1.04, z + 0.030), (side * w * 0.94, z + 0.105), (side * w * 0.60, z + 0.095)]
        pts.append(rows)
    outline = [(0, 0)] + pts[0] + [(0, 1.0)] + list(reversed(pts[1]))
    p = [plate([(x * size, z * size) for x, z in outline], 0.040, mat, bevel=0.012, res=1)]
    for s in (-1, 1):
        p.append(tube([(0, s * 0.024, -0.12 * size), (0, s * 0.026, 0.45 * size), (0, s * 0.022, 0.95 * size)], 0.013, 'lime', steps=2, seg=5, taper=lambda t: 1.3 - 0.9 * t))
        for i in range(4):
            z = (0.12 + 0.18 * i) * size
            for k in (-1, 1):
                p.append(tube([(0, s * 0.024, z), (k * 0.27 * size, s * 0.022, z + 0.055 * size)], 0.007, 'lime', steps=1, seg=4))
    group(p, at=(at[0], y, at[1]), rot=(0, math.pi / 2 - turn, 0))


def hibiscus(at, r, mat):
    p = []
    for i in range(5):
        a = TAU * i / 5 + 0.3
        p.append(ball(r * 0.52, mat, at=(math.cos(a) * r * 0.55, 0, math.sin(a) * r * 0.55), scale=(1.15, 0.30, 0.92), rot=(0, -a, 0)))
    p.append(ball(r * 0.20, 'red', at=(0, -r * 0.16, 0), detail=1))
    p.append(tube([(0, -r * 0.1, 0), (r * 0.10, -r * 0.45, r * 0.18), (r * 0.18, -r * 0.75, r * 0.42)], r * 0.055, 'yellow', seg=6, steps=3))
    for i in range(5):
        p.append(ball(r * 0.060, 'orange', at=(r * (0.12 + i * 0.018), -r * (0.55 + i * 0.05), r * (0.26 + i * 0.05)), detail=1))
    group(p, at=at)


def toucan(at, scale):
    p = []
    p.append(ball(0.30, 'black', at=(0.04, 0, 0.0), scale=(0.88, 0.80, 1.30), rot=(0, 0.42, 0), detail=3))
    p.append(ball(0.205, 'black', at=(-0.10, 0, 0.42), scale=(1.0, 0.92, 1.02), detail=3))
    p.append(ball(0.185, 'white', at=(-0.150, 0, 0.320), scale=(0.98, 0.99, 1.10), detail=3))
    p.append(ball(0.175, 'yellow', at=(-0.165, 0, 0.255), scale=(0.95, 0.99, 0.75), detail=3))
    p.append(tube([(-0.29, -0.09, 0.165), (-0.315, 0, 0.140), (-0.29, 0.09, 0.165)], 0.032, 'red', seg=8, steps=3))
    # the beak, in slices from orange to the black tip
    line = [Vector(q) for q in ((-0.235, 0, 0.445), (-0.42, 0, 0.485), (-0.62, 0, 0.455), (-0.78, 0, 0.365), (-0.865, 0, 0.235))]
    path = smooth_line(line, 5)
    size = lambda t: 0.135 * (1 - t ** 2.4) ** 0.75 + 0.010
    n = len(path) - 1
    def slice_(a, b, mat, grow=1.0):
        rings = []
        for i in range(a, b + 1):
            t = i / n
            d = (path[min(n, i + 1)] - path[max(0, i - 1)]).normalized()
            up = Vector((-d.z, 0, d.x)) * -1
            r = size(t) * grow
            rings.append([path[i] + up * math.sin(q) * r + Vector((0, 1, 0)) * math.cos(q) * r * 0.62 for q in (TAU * j / 20 for j in range(20))])
        p.append(loft(rings, mat, smooth=70))
    slice_(0, 1, 'black', 1.10)
    slice_(1, 14, 'orange'); slice_(14, n, 'black', 1.01)
    for s in (-1, 1):
        ridge = [path[i] + Vector((0, s * size(i / n) * 0.62 + s * 0.002, 0)) + Vector((0, 0, -0.008)) for i in range(2, n - 1)]
        p.append(tube(ridge, 0.008, 'bronze', steps=1, seg=5))
        for i in range(3, 13, 2):
            q = path[i] + Vector((0, s * size(i / n) * 0.52, size(i / n) * 0.50))
            p.append(ball(0.024, 'yellow', at=q, scale=(1.4, 0.4, 0.8), detail=1))
        e = (-0.155, s * 0.165, 0.475)
        p.append(ball(0.062, 'orange', at=(e[0], e[1] - s * 0.005, e[2]), scale=(1.1, 0.40, 1)))
        p.append(ball(0.044, 'sky', at=(e[0], e[1] + s * 0.014, e[2]), scale=(1, 0.40, 1)))
        p.append(ball(0.026, 'black', at=(e[0], e[1] + s * 0.027, e[2]), scale=(1, 0.45, 1)))
        p.append(ball(0.007, 'white', at=(e[0] - 0.008, e[1] + s * 0.038, e[2] + 0.010), detail=1))
        # the wing, in three rows of feathers
        for row, (m, l, mat) in enumerate(((4, 0.20, 'navy'), (4, 0.30, 'black'), (4, 0.42, 'navy'))):
            for i in range(m):
                x = 0.0 + i * 0.075 + row * 0.03
                z = 0.215 - row * 0.105 - i * 0.055
                p.append(leaf(l, 0.095, mat, (x, s * (0.225 - 0.012 * row), z), -math.pi / 2 + 0.52, lean=0.0, thick=0.40))
        for x in (0.02, 0.12):
            p.append(tube([(x, s * 0.10, -0.32), (x - 0.02, s * 0.105, -0.42)], 0.032, 'sky', seg=8, steps=2))
        for k in (-1, 0, 1):
            p.append(tube([(0.04, s * 0.105, -0.405), (-0.035, s * 0.105 + k * 0.040, -0.415), (-0.075, s * 0.105 + k * 0.052, -0.475)], 0.021, 'sky', seg=6, steps=3))
    for i, k in enumerate((-1, 0, 1)):
        p.append(leaf(0.52, 0.12, ('black', 'navy', 'black')[i], (0.20, k * 0.05, -0.27), -math.pi / 2 + 0.36 + 0.02 * k, thick=0.35))
    p.append(ball(0.085, 'red', at=(0.17, 0, -0.33), scale=(1, 1, 0.9)))
    group(p, at=at, scale=scale)


def build():
    lathe([(0, -0.05), (0.90, -0.05), (0.93, -0.03), (0.93, 0.03), (0.90, 0.05), (0, 0.05)], 'green', rot=FACE, seg=64)
    for y in (-0.05, 0.05):
        s = -1 if y < 0 else 1
        hoop(0.905, 0.030, 'gold', at=(0, y * 0.6, 0), n=60)
        dia = [(-0.83, 0), (0, -0.61), (0.83, 0), (0, 0.61)]
        plate(dia, 0.035, 'yellow', at=(0, y + s * 0.012, 0), bevel=0.012)
        disc(0.385, 0.05, 'blue', at=(0, y + s * 0.030, 0), seg=44)
        hoop(0.385, 0.014, 'gold', at=(0, y + s * 0.050, 0), n=40, seg=6)
        rnd = random.Random(9)
        for i in range(15):
            a, r = rnd.uniform(math.pi * 1.08, TAU - 0.25), rnd.uniform(0.12, 0.32)
            plate(star(rnd.choice((0.022, 0.030, 0.038))), 0.016, 'white', at=(r * math.cos(a), y + s * 0.058, r * math.sin(a)), bevel=0.003, res=1)
    tube([(-0.365, 0.108, -0.085), (-0.12, 0.112, 0.055), (0.14, 0.112, 0.085), (0.365, 0.108, 0.030)], 0.040, 'white', steps=5, seg=6, flat=0.35)
    # the jungle
    for x, z, a, l, m in ((-0.62, -0.50, 2.75, 0.50, 'green'), (0.62, -0.50, 0.40, 0.50, 'green'), (-0.52, -0.62, 3.65, 0.42, 'lime'), (0.52, -0.62, -0.52, 0.42, 'lime'), (0.74, 0.42, 0.95, 0.40, 'green'), (0.80, 0.10, 0.10, 0.36, 'lime')):
        monstera((x, z), a, l, m, -0.10)
    for s in (-1, 1):
        for k in range(4):
            leaf(0.40, 0.085, ('green', 'teal')[k % 2], (s * 0.30, -0.16 - 0.02 * k, -0.62), -math.pi / 2 + s * (0.55 + 0.36 * k), lean=0.15, thick=0.35)
    # the branch
    tube([(-0.72, -0.24, -0.44), (-0.32, -0.29, -0.485), (0.10, -0.30, -0.470), (0.48, -0.27, -0.415), (0.78, -0.22, -0.31)], 0.060, 'wood', seg=10, steps=5, taper=lambda t: 1.15 - 0.45 * t)
    tube([(0.42, -0.27, -0.42), (0.55, -0.31, -0.52), (0.66, -0.33, -0.56)], 0.026, 'wood', seg=8, taper=lambda t: 1.1 - 0.5 * t)
    toucan((0.16, -0.30, 0.055), 1.0)
    hibiscus((-0.50, -0.36, -0.48), 0.165, 'pink'); hibiscus((0.55, -0.36, -0.46), 0.135, 'red')
    hibiscus((-0.68, -0.28, -0.35), 0.095, 'yellow')
    # the name
    band = [(-0.56, 0.115), (-0.28, 0.072), (0, 0.058), (0.28, 0.072), (0.56, 0.115), (0.56, -0.085), (0.28, -0.128), (0, -0.142), (-0.28, -0.128), (-0.56, -0.085)]
    plate(band, 0.055, 'gold', at=(0, -0.33, -0.80), bevel=0.014)
    plate([(x * 0.955, z * 0.78 - 0.008) for x, z in band], 0.05, 'blue', at=(0, -0.350, -0.80), bevel=0.006)
    words('BRAZIL', 0.175, 0.04, 'gold', at=(0, -0.378, -0.842), spacing=1.15, width=0.66)
    box((0.40, 0.22, 0.05), 'green', at=(0, -0.20, -0.80))


if __name__ == '__main__':
    run(build, fit=1.94, lift=0.0)

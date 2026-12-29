"""Poland: a painted plate from Boleslawiec and pierogi fresh from the pan."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

C = 0.17  # height of the plate's centre


def pieroog(at, r, rot=(0, 0, 0)):
    """A filled half moon with its pinched edge."""
    n, p = 14, []
    arc = [(r * math.cos(math.pi * i / n), r * 0.92 * math.sin(math.pi * i / n)) for i in range(n + 1)]
    rings = []
    for t, h in ((-1, 0.0), (-0.86, 0.60), (-0.5, 0.92), (0, 1.0), (0.5, 0.92), (0.86, 0.60), (1, 0.0)):
        # across the belly from the front seam to the back one
        k = 1 - 0.16 * abs(t) ** 2
        rings.append([(x * (0.82 + 0.18 * (1 - abs(t))) * k, t * r * 0.36 * max(0.25, math.sin(math.pi * min(1, (i + 0.8) / (n + 1.6)))), z * h ** 0.5 * 0.86) for i, (x, z) in enumerate(arc)])
    p.append(loft(rings, 'dough', smooth=180))
    for i in range(n + 1):
        a = math.pi * i / n
        p.append(ball(r * 0.135, 'dough', at=(r * 0.86 * math.cos(a), 0, r * 0.80 * math.sin(a)), scale=(1.0, 0.75, 1.15), rot=(0, math.pi / 2 - a, 0)))
    for x, z, s in ((-0.22, 0.42, 1), (0.28, 0.36, 0.8), (0.02, 0.60, 0.7)):
        for side in (-1, 1):
            p.append(ball(r * 0.16 * s, 'crust', at=(x * r, side * r * 0.315, z * r), scale=(1.3, 0.35, 0.8), detail=1))
    return group(p, at=at, rot=rot)


def eye(x, z, s, y=-0.075):
    """The peacock's eye, the pattern the pottery is known for."""
    disc(0.088 * s, 0.030, 'blue', at=(x, y, z), seg=20, edge=0.006)
    disc(0.060 * s, 0.030, 'sky', at=(x, y - 0.010, z), seg=16, edge=0.006)
    disc(0.034 * s, 0.030, 'red', at=(x, y - 0.020, z), seg=12, edge=0.006)


def dish():
    lathe([(0, 0.05), (0.52, 0.05), (0.60, 0.035), (0.80, -0.055), (0.835, -0.050), (0.845, -0.075), (0.825, -0.095), (0.79, -0.095), (0.585, -0.010), (0.52, 0.005), (0, 0.005)],
          'white', at=(0, 0.10, C), rot=(-math.pi / 2, 0, 0), seg=72, smooth=60)
    y = 0.10
    hoop(0.832, 0.022, 'blue', at=(0, y - 0.085, C), n=72)
    for i in range(20):
        a = TAU * i / 20 + TAU / 40
        r = 0.700
        eye(r * math.cos(a), C + r * math.sin(a), 0.92, y - 0.062)
        b = a + TAU / 40
        for q in (0.755, 0.655):
            ball(0.018, 'green' if q > 0.7 else 'red', at=(q * math.cos(b), y - 0.058 - (q - 0.655) * 0.35, C + q * math.sin(b)), scale=(1, 0.5, 1), detail=1)
    hoop(0.575, 0.016, 'blue', at=(0, y - 0.010, C), n=60, seg=6)
    for i in range(36):
        a = TAU * i / 36
        ball(0.017, 'blue', at=(0.525 * math.cos(a), y + 0.0, C + 0.525 * math.sin(a)), scale=(1, 0.6, 1), detail=1)
    hoop(0.480, 0.010, 'sky', at=(0, y + 0.004, C), n=48, seg=5)
    # flowers in the middle
    for cx, cz, s, m in ((0, 0.18, 1.0, 'blue'), (-0.27, 0.08, 0.72, 'red'), (0.27, 0.08, 0.72, 'red'), (-0.15, 0.36, 0.55, 'yellow'), (0.15, 0.36, 0.55, 'yellow'), (0, -0.13, 0.85, 'red'), (-0.22, -0.18, 0.62, 'blue'), (0.22, -0.18, 0.62, 'blue')):
        for i in range(8):
            a = TAU * i / 8
            leaf(0.125 * s, 0.062 * s, m, (cx + 0.02 * s * math.cos(a), y - 0.012, C + cz + 0.02 * s * math.sin(a)), a, thick=0.45, detail=1)
        ball(0.036 * s, 'yellow' if m != 'yellow' else 'red', at=(cx, y - 0.026, C + cz), scale=(1, 0.6, 1), detail=1)
    for s in (-1, 1):
        for x, z, a, l in ((0.10, 0.02, 0.2, 0.16), (0.38, 0.20, 1.2, 0.15), (0.28, 0.27, 1.9, 0.13), (0.05, 0.32, 1.35, 0.12), (0.40, 0.02, -0.3, 0.11), (0.09, -0.02, 0.7, 0.13), (0.33, -0.14, 0.5, 0.13), (0.32, -0.24, -0.3, 0.12)):
            leaf(l, 0.050, 'green', (s * x, y - 0.010, C + z), a if s > 0 else math.pi - a, thick=0.4, detail=1)
    # behind: white over red
    disc(0.50, 0.03, 'gold', at=(0, y + 0.055, C), seg=56)
    for top, m in ((1, 'white'), (0, 'red')):
        arc = [(0.465 * math.cos(math.pi * i / 24), 0.465 * math.sin(math.pi * i / 24) * (1 if top else -1)) for i in range(25)]
        plate(arc, 0.05, m, at=(0, y + 0.060, C), bevel=0.008)
    for i, c in enumerate('SMACZNEGO'):  # "enjoy your meal"
        a = math.pi * (0.13 + 0.74 * i / 8)
        words(c, 0.165, 0.035, 'gold', at=(0.64 * math.cos(a), y + 0.046, C + 0.64 * math.sin(a)), rot=(0, 0, math.pi), bevel=0.003).rotation_euler = (0, a - math.pi / 2, math.pi)


def pot(at, r):
    x, y, z = at
    lathe([(0, 0), (r * 0.72, 0), (r, r * 0.35), (r * 1.02, r * 0.85), (r * 0.95, r * 1.0), (r * 0.80, r * 0.92), (0, r * 0.92)], 'blue', at=at, seg=28, smooth=60)
    hoop(r * 0.97, r * 0.09, 'gold', at=(x, y, z + r * 0.97), rot=FACE, n=28, seg=6)
    for i in range(12):
        a = TAU * i / 12
        ball(r * 0.13, 'white', at=(x + r * 1.0 * math.cos(a), y + r * 1.0 * math.sin(a), z + r * 0.58), detail=1)
    lathe([(r * 0.86, 0), (r * 0.80, r * 0.20), (r * 0.45, r * 0.34), (r * 0.25, r * 0.52), (0, r * 0.62)], 'white', at=(x, y, z + r * 0.88), seg=20, smooth=180)
    for i in range(3):
        leaf(r * 0.8, r * 0.13, 'green', (x - r * 0.1 + i * r * 0.15, y - r * 0.2, z + r * 1.25), 0.7 + i * 0.7, detail=1)


def build():
    dish()
    # the board
    plate(oval(0.90, 0.40, 56, 3.2), 0.13, 'wood', at=(0, -0.20, -0.625), rot=(math.pi / 2, 0, 0), bevel=0.030)
    lathe([(0.78, -0.98), (0.86, -0.98), (0.88, -0.95), (0.84, -0.92), (0.80, -0.90), (0.79, -0.72), (0.83, -0.69), (0, -0.69)], 'red', at=(0, -0.20, 0), scale=(1, 0.46, 1), seg=64, power=2.8)
    lathe([(0.80, -1.0), (0.895, -1.0), (0.895, -0.955), (0.80, -0.955)], 'gold', at=(0, -0.20, 0), scale=(1, 0.46, 1), seg=64, power=2.8)
    label('POLAND', (0, -0.590, -0.822), 0.46, 0.100, 'navy', size=0.150, width=0.70)
    top = -0.555
    for x, y, z, r, rot in ((-0.60, -0.34, top, 0.215, (0.12, 0, 0.25)), (-0.20, -0.42, top, 0.225, (0.15, 0, -0.08)), (0.21, -0.38, top, 0.220, (0.12, 0, 0.12)),
                            (-0.40, -0.17, top + 0.10, 0.215, (0.10, 0, 0.10)), (0.00, -0.18, top + 0.14, 0.225, (0.12, 0, -0.12))):
        pieroog((x, y, z), r, rot)
    pot((0.60, -0.32, top), 0.165)
    rnd = random.Random(2)
    for i in range(12):  # fried onion and dill
        x = rnd.uniform(-0.62, 0.32)
        if i % 2:
            hoop(0.040, 0.012, 'crust', at=(x, -0.47 + rnd.uniform(-0.03, 0.02), top + 0.03), rot=(1.2, rnd.random(), 0), n=10, seg=5)
        else:
            leaf(0.10, 0.030, 'green', (x, -0.50, top + 0.015), rnd.uniform(0.1, 2.9), detail=1)


if __name__ == '__main__':
    run(build, fit=1.90, lift=0.03)

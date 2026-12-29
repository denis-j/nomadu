"""Greece: a coin of old Athens with the owl of Athena, and the Parthenon behind it."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
from mathutils import noise


def flan():
    """A coin struck by hand is never quite round."""
    seg, rings = 72, []
    for r, y in ((0.55, 0.10), (0.90, 0.10), (0.975, 0.075), (1.0, 0.03), (1.0, -0.03), (0.975, -0.080), (0.925, -0.115), (0.865, -0.105), (0.835, -0.070), (0.55, -0.060)):
        ring = []
        for i in range(seg):
            a = TAU * i / seg
            wob = 1 + (0.035 * noise.noise((math.cos(a) * 1.3, math.sin(a) * 1.3, 2.0)) + 0.012 * noise.noise((math.cos(a) * 5, math.sin(a) * 5, 0))) * (r > 0.8)
            ring.append((r * wob * math.cos(a), y, r * wob * math.sin(a)))
        rings.append(ring)
    loft(rings, 'silver', smooth=60)


def owl():
    y = -0.10
    ball(0.33, 'gold', at=(0.03, y, -0.13), scale=(0.88, 0.62, 1.22), rot=(0, 0.16, 0), detail=3)
    ball(0.285, 'gold', at=(-0.075, y - 0.10, 0.375), scale=(1.06, 0.66, 0.90), detail=3)
    for s in (-1, 1):  # the ears and the brows
        tube([(-0.075, y - 0.29, 0.335), (-0.075 + s * 0.10, y - 0.285, 0.470), (-0.075 + s * 0.27, y - 0.13, 0.600)], 0.040, 'gold', seg=8, taper=lambda t: 1.0 - 0.55 * t)
        e = (-0.075 + s * 0.130, y - 0.265, 0.370)
        for i in range(16):
            a = TAU * i / 16
            leaf(0.070, 0.036, 'bronze', (e[0] + math.cos(a) * 0.075, e[1] + 0.030 + 0.03 * abs(math.cos(a)), e[2] + math.sin(a) * 0.075), a, detail=1)
        disc(0.090, 0.06, 'white', at=e, seg=24)
        hoop(0.090, 0.015, 'gold', at=(e[0], e[1] - 0.030, e[2]), n=24, seg=6)
        ball(0.052, 'black', at=(e[0], e[1] - 0.034, e[2]), scale=(1, 0.55, 1))
        ball(0.013, 'white', at=(e[0] - 0.016, e[1] - 0.062, e[2] + 0.018), detail=1)
    plate([(-0.040, 0.055), (0.040, 0.055), (0.014, -0.055), (0, -0.090), (-0.014, -0.055)], 0.08, 'orange', at=(-0.075, y - 0.300, 0.315), bevel=0.018)
    # breast feathers, then the folded wing
    for row in range(7):
        z = 0.115 - row * 0.078
        n = 5 if row % 2 else 4
        for i in range(n):
            x = -0.165 + (i - (n - 1) / 2) * 0.078 + row * 0.010
            t = (x - 0.0) / 0.30
            ball(0.045, 'yellow', at=(x, y - 0.205 * math.sqrt(max(0.05, 1 - t * t * 0.85)) + 0.004 * row, z), scale=(0.80, 0.34, 1.05), detail=1)
    for row, (n, l, mat) in enumerate(((5, 0.17, 'copper'), (5, 0.26, 'bronze'), (6, 0.40, 'copper'))):
        for i in range(n):
            t = i / (n - 1)
            x, z = 0.085 + 0.225 * t, 0.145 - row * 0.105 - 0.03 * t
            leaf(l, 0.085, mat, (x, y - 0.215 + 0.13 * t ** 1.5 + row * 0.012, z), -math.pi / 2 + 0.20 - 0.16 * t, lean=-0.15, thick=0.45)
    for i in range(4):
        leaf(0.33, 0.085, ('bronze', 'copper')[i % 2], (0.12 + i * 0.045, y - 0.03, -0.44), -math.pi / 2 + 0.38 + i * 0.05, thick=0.4)
    for x in (-0.10, 0.045):
        rod(0.040, 0.16, 'gold', at=(x, y - 0.05, -0.555), seg=10)
        for k in (-1, 0, 1):
            tube([(x, y - 0.06, -0.625), (x + k * 0.05, y - 0.12, -0.640), (x + k * 0.075, y - 0.13, -0.690)], 0.021, 'orange', steps=2, seg=6, taper=lambda t: 1 - 0.6 * t)
    tube([(-0.36, y - 0.02, -0.685), (0.0, y - 0.045, -0.695), (0.36, y - 0.02, -0.675)], 0.034, 'bronze', seg=8)


def olive(at, turn, scale):
    p = [tube([(0, 0, 0), (0.02, -0.02, 0.17), (-0.03, -0.02, 0.36)], 0.015, 'bronze', seg=6)]
    for i, (z, s) in enumerate(((0.07, -1), (0.12, 1), (0.19, -1), (0.24, 1), (0.31, -1), (0.36, 0.05))):
        p.append(leaf(0.20, 0.072, 'green', (0, -0.02, z), math.pi / 2 - s * 0.85, lean=0.12))
    for x, z in ((0.07, 0.03), (-0.075, 0.24)):
        p.append(ball(0.042, 'lime', at=(x, -0.05, z), scale=(0.85, 0.85, 1.15)))
    group(p, at=at, rot=(0, turn, 0), scale=scale)


def parthenon():
    y = 0.10
    for i, w in enumerate((1.26, 1.19, 1.12)):
        box((w, 0.10, 0.045), 'white', at=(0, y + 0.02, -0.36 + i * 0.045))
    for i in range(8):
        x = -0.49 + i * 0.14
        rod(0.046, 0.46, 'white', at=(x, y + 0.03, -0.02), seg=10, top=0.036)
        box((0.105, 0.10, 0.03), 'gold', at=(x, y + 0.03, 0.225))
    box((1.13, 0.10, 0.075), 'white', at=(0, y + 0.02, 0.277))
    for i in range(15):
        box((0.034, 0.02, 0.055), 'sky', at=(-0.525 + i * 0.075, y + 0.075, 0.277))
    plate([(-0.60, 0), (0.60, 0), (0, 0.23)], 0.10, 'gold', at=(0, y + 0.02, 0.325), bevel=0.01)
    plate([(-0.46, 0), (0.46, 0), (0, 0.17)], 0.04, 'sky', at=(0, y + 0.065, 0.345), bevel=0.005)
    ball(0.045, 'gold', at=(0, y + 0.08, 0.40), detail=2)
    words('GREECE', 0.20, 0.05, 'gold', at=(0, y + 0.02, -0.53), rot=(0, 0, math.pi), width=0.66)
    hoop(0.80, 0.018, 'gold', at=(0, 0.10, 0), n=60)


def build():
    flan()
    disc(0.845, 0.02, 'navy', at=(0, -0.058, 0), seg=64)
    for i in range(56):
        a = TAU * i / 56
        ball(0.024, 'gold', at=(0.795 * math.cos(a), -0.075, 0.795 * math.sin(a)), detail=1)
    owl()
    olive((-0.50, -0.085, 0.02), -0.35, 1.10)
    # the moon and the letters of Athens
    moon = [(0.40 + 0.088 * math.cos(a), -0.092, 0.50 + 0.088 * math.sin(a)) for a in (0.95 + 4.3 * i / 18 for i in range(19))]
    tube(moon, 0.034, 'silver', steps=1, seg=10, taper=lambda t: 0.08 + 0.92 * math.sin(math.pi * t) ** 0.7)
    words('A', 0.27, 0.05, 'silver', at=(0.55, -0.090, 0.20), bevel=0.010)
    hoop(0.082, 0.021, 'silver', at=(0.60, -0.090, -0.06), n=24); ball(0.026, 'silver', at=(0.60, -0.095, -0.06), detail=1)
    words('E', 0.27, 0.05, 'silver', at=(0.55, -0.090, -0.32), bevel=0.010)
    parthenon()


if __name__ == '__main__':
    run(build, fit=1.94, lift=0.0)

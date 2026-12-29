"""Malaysia: the moon kite wau bulan behind the twin towers, with the red hibiscus."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
from brazil import hibiscus

W = 0.36  # height of the wings


def scroll(x, z, s, turn, mat, y):
    """A tendril with a curl at its end, as cut from paper for the kites."""
    p = [tube([(0.16 * (1 - t) * math.cos(4.6 * t), 0, 0.16 * (1 - t) * math.sin(4.6 * t)) for t in (i / 12 for i in range(12))], 0.017, mat, steps=2, seg=6, taper=lambda t: 1.1 - 0.4 * t)]
    p.append(leaf(0.13, 0.055, mat, (0.13, 0, -0.03), -0.7, detail=1))
    return group(p, at=(x, y, z), rot=(0, turn, 0), scale=s)


def flower(x, z, r, mat, y, s=-1):
    for i in range(6):
        a = TAU * i / 6
        leaf(r, r * 0.62, mat, (x + 0.1 * r * math.cos(a), y, z + 0.1 * r * math.sin(a)), a, thick=0.35, detail=1)
    ball(r * 0.28, 'gold', at=(x, y + s * r * 0.14, z), scale=(1, 0.6, 1), detail=1)


def kite():
    y0 = 0.20
    n = 26
    top = [(-0.98 + 1.96 * i / n) for i in range(n + 1)]
    up = [(x, 0.30 * (1 - (abs(x) / 0.98) ** 1.7)) for x in top]
    low = [(x, -0.27 * (1 - (abs(x) / 0.98) ** 1.9)) for x in reversed(top[1:-1])]
    wing = up + low
    plate(wing, 0.05, 'navy', at=(0, y0, W), bevel=0.012)
    tube([(x, y0, W + z) for x, z in wing], 0.022, 'gold', closed=True, steps=1, seg=6)
    # the moon below
    moon = []
    for i in range(25):
        a = math.pi * (0.93 + 1.14 * i / 24)
        moon.append((0.52 * math.cos(a), 0.52 * math.sin(a)))
    for i in range(25):
        a = math.pi * (2.05 - 1.10 * i / 24)
        moon.append((0.40 * math.cos(a), 0.17 + 0.40 * math.sin(a)))
    mz = -0.10
    plate(moon, 0.05, 'red', at=(0, y0, mz), bevel=0.010)
    tube([(x, y0, mz + z) for x, z in moon], 0.018, 'gold', closed=True, steps=1, seg=6)
    # spine, head and the bow that hums in the wind
    tube([(0, y0 + 0.03, -0.60), (0, y0 + 0.03, 0.2), (0, y0 + 0.03, 1.0)], 0.022, 'wood', steps=1, seg=8)
    head = [(0, 0.40), (0.075, 0.24), (0.105, 0.10), (0.06, -0.02), (-0.06, -0.02), (-0.105, 0.10), (-0.075, 0.24)]
    plate([(p.x, p.y) for p in smooth_line([(x, z, 0) for x, z in head], 4, closed=True)], 0.05, 'red', at=(0, y0, W + 0.27), bevel=0.010)
    tube([(-0.48, y0 + 0.02, 0.80), (-0.26, y0 + 0.02, 0.905), (0, y0 + 0.02, 0.935), (0.26, y0 + 0.02, 0.905), (0.48, y0 + 0.02, 0.80)], 0.020, 'gold', steps=4, seg=8)
    tube([(-0.48, y0 + 0.02, 0.80), (0.48, y0 + 0.02, 0.80)], 0.008, 'silver', steps=1, seg=5)
    for s in (-1, 1):  # tassels
        for x, z in ((s * 0.98, W), (s * 0.49, 0.80), (s * 0.50, mz + 0.10)):
            ball(0.032, 'gold', at=(x, y0, z), detail=1)
            for k in range(4):
                a = TAU * k / 4
                tube([(x, y0, z - 0.02), (x + 0.018 * math.cos(a), y0 + 0.018 * math.sin(a), z - 0.10), (x + 0.028 * math.cos(a), y0 + 0.028 * math.sin(a), z - 0.18)], 0.013, ('red', 'yellow')[k % 2], steps=1, seg=5)
    for side in (-1, 1):
        y = y0 + side * 0.034
        for s in (-1, 1):
            flower(s * 0.50, W + 0.010, 0.135, 'red', y, side)
            flower(s * 0.76, W + 0.005, 0.070, 'yellow', y, side)
            for x, z, k, t in ((0.33, 0.125, 0.62, 2.4), (0.33, -0.115, 0.62, 4.0), (0.655, 0.085, 0.45, 0.6), (0.655, -0.080, 0.45, 5.2)):
                scroll(s * x, W + z, k, t if s > 0 else math.pi - t, 'gold', y)
            for x, z, a in ((0.42, 0.13, 0.9), (0.42, -0.12, -0.9), (0.62, 0.0, 0.0), (0.86, 0.0, 0.0)):
                leaf(0.10, 0.045, 'green', (s * x, y, W + z * 0.9), a if s > 0 else math.pi - a, thick=0.4, detail=1)
            for a in (0.35, 0.78, 1.18):
                q = -math.pi / 2 + s * a
                flower(0.455 * math.cos(q), mz + 0.045 + 0.455 * math.sin(q) * 0.99, 0.050 - 0.008 * a, 'yellow', y, side)
        flower(0, W, 0.17, 'red', y, side)
        for a in range(8):
            leaf(0.10, 0.045, 'gold', (0.17 * math.cos(TAU * a / 8), y, W + 0.17 * math.sin(TAU * a / 8)), TAU * a / 8, thick=0.4, detail=1)
        flower(0, W + 0.42, 0.065, 'yellow', y, side)


def tower(x, y, z, h, k):
    """One of the twins: an eight pointed star in plan, stepping in towards the mast."""
    def tier(r, a, b, mat='silver'):
        r *= k
        ring = []
        for i in range(32):
            t = TAU * i / 32
            ring.append((r * (1 + 0.075 * math.cos(8 * t)) * math.cos(t), r * (1 + 0.075 * math.cos(8 * t)) * math.sin(t)))
        loft([[(x + px, y + py, z + a * h) for px, py in ring], [(x + px, y + py, z + b * h) for px, py in ring]], mat, smooth=30)
    levels = ((0.135, 0.0, 0.60), (0.115, 0.60, 0.70), (0.095, 0.70, 0.775), (0.072, 0.775, 0.83), (0.048, 0.83, 0.87))
    for r, a, b in levels:
        tier(r, a, b)
        steps = max(1, round((b - a) / 0.050))
        for i in range(steps):
            q = a + (b - a) * (i + 0.5) / steps
            tier(r * 1.035, q - 0.007, q + 0.007, 'sky')
        tier(r * 1.07, b - 0.008, b + 0.004, 'gold')
    lathe([(0.040, 0.87 * h), (0.030, 0.90 * h), (0.014, 0.92 * h), (0.010, 0.985 * h), (0, 1.0 * h)], 'silver', at=(x, y, z), seg=12, scale=(k, k, 1))
    ball(0.020 * k, 'gold', at=(x, y, z + 0.955 * h), detail=1)


def build():
    lathe([(0, -1.0), (0.80, -1.0), (0.84, -0.98), (0.84, -0.71), (0.80, -0.69), (0, -0.69)], 'white', scale=(1, 0.62, 1), seg=64, power=2.4)
    for z in (-0.935, -0.845, -0.755):
        lathe([(0.80, z - 0.022), (0.850, z - 0.022), (0.850, z + 0.022), (0.80, z + 0.022)], 'red', scale=(1, 0.62, 1), seg=64, power=2.4)
    for z in (-0.985, -0.700):
        lathe([(0.80, z - 0.018), (0.862, z - 0.018), (0.862, z + 0.018), (0.80, z + 0.018)], 'gold', scale=(1, 0.62, 1), seg=64, power=2.4)
    label('MALAYSIA', (0, -0.535, -0.845), 0.54, 0.102, 'navy', size=0.146, width=0.86)
    # behind: crescent and star
    disc(0.115, 0.05, 'navy', at=(0, 0.530, -0.845), seg=32)
    hoop(0.115, 0.014, 'gold', at=(0, 0.550, -0.845), n=32, seg=6)
    disc(0.075, 0.03, 'yellow', at=(0.018, 0.560, -0.845), seg=28); disc(0.060, 0.04, 'navy', at=(-0.008, 0.562, -0.845), seg=24)
    plate(star(0.045, 0.5, 7), 0.02, 'yellow', at=(-0.028, 0.585, -0.845), bevel=0.003)
    kite()
    for s in (-1, 1):
        tower(s * 0.150, -0.10, -0.69, 1.10, 0.86)
    # the bridge between them
    box((0.14, 0.060, 0.034), 'silver', at=(0, -0.10, -0.23)); box((0.14, 0.068, 0.010), 'gold', at=(0, -0.10, -0.209)); box((0.14, 0.068, 0.010), 'gold', at=(0, -0.10, -0.251))
    for s in (-1, 1):
        tube([(s * 0.012, -0.10, -0.25), (s * 0.065, -0.10, -0.37)], 0.010, 'silver', steps=1, seg=6)
    box((0.58, 0.32, 0.06), 'stone', at=(0, -0.10, -0.67))
    for x, y, z, r, m in ((-0.52, -0.33, -0.500, 0.200, 'red'), (0.52, -0.33, -0.500, 0.200, 'red'), (-0.27, -0.40, -0.590, 0.115, 'pink'), (0.27, -0.40, -0.590, 0.115, 'pink'), (0, -0.42, -0.60, 0.100, 'yellow')):
        hibiscus((x, y, z), r, m)
    for s in (-1, 1):
        for x, z, a, l in ((0.62, -0.42, 0.75, 0.24), (0.66, -0.55, 0.10, 0.24), (0.45, -0.40, 1.7, 0.18), (0.36, -0.60, 2.6, 0.16), (0.60, -0.64, -0.25, 0.22)):
            leaf(l, 0.095, 'green', (s * x, -0.27, z), a if s > 0 else math.pi - a, lean=0.1, thick=0.35)


if __name__ == '__main__':
    run(build, fit=1.94, lift=0.02)

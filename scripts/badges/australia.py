"""Australia: the kangaroo road sign on red earth, with a koala that holds on to the post."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *


def diamond(k, round_=0.10):
    pts = []
    for q in range(4):
        a = q * math.pi / 2
        c = Vector((math.cos(a), math.sin(a), 0)) * (k - round_ * 1.414)
        for i in range(7):
            b = a - math.pi / 4 + math.pi / 2 * i / 6
            pts.append((c.x + round_ * math.cos(b), c.y + round_ * math.sin(b)))
    return pts


def kangaroo(at, scale):
    """In mid leap, facing left."""
    p, k = [], 'black'
    f = 0.75
    for x, z, r in ((-0.33, 0.39, 0.062), (0.035, -0.185, 0.085), (0.085, -0.262, 0.048), (0.27, -0.378, 0.038), (0.20, -0.05, 0.085)):
        p.append(ball(r, k, at=(x, 0, z), scale=(1, f, 1)))
    body = [(-0.20, 0.24), (-0.05, 0.27), (0.12, 0.20), (0.26, 0.04), (0.28, -0.12), (0.16, -0.20), (0.02, -0.13), (-0.14, 0.02), (-0.25, 0.12)]
    p.append(crest(body, 0.10, k, (0, 0, 0), 0.045))
    p.append(tube([(-0.17, 0, 0.19), (-0.27, 0, 0.28), (-0.33, 0, 0.38)], 0.070, k, seg=8, steps=4, flat=f, taper=lambda t: 1.25 - 0.55 * t))
    p.append(crest([(-0.28, 0.45), (-0.36, 0.47), (-0.48, 0.385), (-0.53, 0.345), (-0.51, 0.315), (-0.40, 0.325), (-0.29, 0.355)], 0.08, k, (0, 0, 0), 0.030))
    for dx, turn in ((-0.305, 1.95), (-0.265, 1.55)):
        p.append(leaf(0.16, 0.058, k, (dx, 0, 0.435), turn, thick=0.8))
    p.append(tube([(0.22, 0, -0.06), (0.38, 0, -0.10), (0.53, 0, -0.03), (0.66, 0, 0.09)], 0.070, k, seg=8, steps=5, flat=f, taper=lambda t: 1.15 - 0.90 * t))
    p.append(tube([(0.17, 0, -0.06), (0.03, 0, -0.18), (0.08, 0, -0.27)], 0.095, k, seg=8, steps=4, flat=f, taper=lambda t: 1.15 - 0.70 * t))
    p.append(tube([(0.08, 0, -0.26), (0.19, 0, -0.33), (0.27, 0, -0.38)], 0.040, k, seg=8, steps=3, flat=f))
    p.append(tube([(0.265, 0, -0.375), (0.17, 0, -0.44), (0.05, 0, -0.475)], 0.036, k, seg=8, steps=3, flat=f, taper=lambda t: 1.15 - 0.65 * t))
    p.append(tube([(-0.19, 0, 0.10), (-0.25, 0, -0.01), (-0.34, 0, 0.02), (-0.385, 0, -0.03)], 0.034, k, seg=8, steps=3, flat=f, taper=lambda t: 1.2 - 0.6 * t))
    p.append(tube([(-0.13, 0, 0.06), (-0.17, 0, -0.06), (-0.255, 0, -0.07), (-0.29, 0, -0.125)], 0.032, k, seg=8, steps=3, flat=f, taper=lambda t: 1.2 - 0.6 * t))
    group(p, at=at, scale=scale)


def koala(at, scale):
    p, fur = [], 'silver'
    p.append(ball(0.19, fur, at=(0, 0, 0), scale=(0.95, 0.88, 1.18), detail=3))
    p.append(ball(0.115, 'white', at=(0, -0.105, 0.01), scale=(0.95, 0.70, 1.25), detail=2))
    p.append(ball(0.165, fur, at=(0, -0.045, 0.275), scale=(1.12, 0.92, 0.95), detail=3))
    for s in (-1, 1):
        p.append(ball(0.085, fur, at=(s * 0.175, -0.010, 0.375), scale=(1, 0.55, 1)))
        p.append(ball(0.056, 'pink', at=(s * 0.180, -0.050, 0.375), scale=(1, 0.40, 1)))
        for i in range(5):
            a = (0.2 + i * 0.5) if s > 0 else math.pi - (0.2 + i * 0.5)
            p.append(ball(0.022, 'white', at=(s * 0.175 + math.cos(a) * 0.075, -0.035, 0.375 + math.sin(a) * 0.075), detail=1))
        p.append(ball(0.022, 'black', at=(s * 0.066, -0.184, 0.300), scale=(1, 0.6, 1.1)))
        p.append(ball(0.006, 'white', at=(s * 0.066 - 0.006, -0.198, 0.309), detail=1))
        p.append(tube([(s * 0.13, -0.05, 0.11), (s * 0.215, -0.02, 0.10), (s * 0.20, 0.10, 0.155), (s * 0.08, 0.17, 0.17)], 0.050, fur, seg=8, steps=3))
        p.append(tube([(s * 0.10, -0.07, -0.13), (s * 0.235, -0.05, -0.09), (s * 0.20, 0.08, -0.15), (s * 0.08, 0.17, -0.15)], 0.062, fur, seg=8, steps=3))
        for i in range(3):
            p.append(ball(0.017, 'black', at=(s * (0.03 + i * 0.024), 0.205, 0.19 - i * 0.022), detail=1))
    p.append(ball(0.050, 'black', at=(0, -0.200, 0.262), scale=(0.85, 0.65, 1.30)))
    p.append(tube([(-0.035, -0.192, 0.195), (0, -0.196, 0.183), (0.035, -0.192, 0.195)], 0.007, 'black', seg=5, steps=2))
    # a eucalyptus twig in its paw
    p.append(tube([(0.17, -0.13, 0.05), (0.21, -0.17, 0.16), (0.29, -0.17, 0.25)], 0.010, 'wood', seg=5, steps=3))
    for (x, z), a in (((0.20, 0.13), 0.1), ((0.22, 0.18), 2.0), ((0.25, 0.21), 0.2), ((0.29, 0.25), 1.0)):
        p.append(leaf(0.12, 0.040, 'green', (x, -0.17, z), a, thick=0.4))
    group(p, at=at, scale=scale)


def grass(x, y, z, s, mat):
    rnd = random.Random(int(x * 97 + y * 31))
    for i in range(9):
        a, l = TAU * i / 9, rnd.uniform(0.11, 0.17) * s
        tube([(x, y, z), (x + math.cos(a) * l * 0.35, y + math.sin(a) * l * 0.35, z + l * 0.75), (x + math.cos(a) * l * 0.75, y + math.sin(a) * l * 0.75, z + l)], 0.015 * s, mat, steps=2, seg=5, taper=lambda t: 1.1 - t)


def build():
    top = 0.32
    plate(diamond(0.86), 0.060, 'yellow', at=(0, -0.09, top), bevel=0.014)
    for r in (0.785,):
        tube([(x, -0.125, z + top) for x, z in diamond(r, 0.085)], 0.017, 'black', closed=True, steps=1, seg=6, flat=0.7)
    plate(diamond(0.84), 0.020, 'silver', at=(0, -0.052, top), bevel=0.004)
    kangaroo((0.0, -0.135, top + 0.02), 0.84)
    for z in (0.66, -0.66):
        ball(0.030, 'silver', at=(0, -0.125, top + z), scale=(1, 0.6, 1), detail=1)
    # the post, and the braces behind the sign
    rod(0.050, 1.86, 'silver', at=(0, 0.01, 0.05), seg=14)
    ball(0.055, 'silver', at=(0, 0.01, 0.98), scale=(1, 1, 0.6))
    for z, w in ((top + 0.30, 0.42), (top - 0.30, 0.42), (-0.55, 0.40)):
        box((w * 2, 0.03, 0.05), 'silver', at=(-0.13 if z < -0.5 else 0, -0.030, z))
        hoop(0.060, 0.014, 'bronze', at=(0, 0.01, z), rot=FACE, n=16, seg=6)
    # the second sign
    plate(oval(0.56, 0.130, 40, 7), 0.05, 'yellow', at=(-0.13, -0.09, -0.575), bevel=0.012)
    tube([(x - 0.13, -0.120, z - 0.575) for x, z in oval(0.525, 0.100, 40, 7)], 0.010, 'black', closed=True, steps=1, seg=6)
    words('AUSTRALIA', 0.165, 0.035, 'black', at=(-0.13, -0.122, -0.580), spacing=1.05, width=0.90)
    # red earth, rocks and spinifex
    lathe([(0.0, -1.06), (0.80, -1.06), (0.87, -1.03), (0.85, -0.965), (0.74, -0.915), (0.42, -0.885), (0, -0.865)], 'copper', scale=(1, 0.62, 1), seg=48, power=2.4, smooth=60)
    lathe([(0.0, -1.10), (0.90, -1.10), (0.93, -1.08), (0.90, -1.05), (0, -1.05)], 'gold', scale=(1, 0.62, 1), seg=48, power=2.4)
    rock = [(-0.29, 0), (-0.27, 0.10), (-0.21, 0.175), (-0.08, 0.20), (0.10, 0.19), (0.22, 0.155), (0.28, 0.08), (0.30, 0)]
    plate(rock, 0.22, 'red', at=(-0.42, 0.18, -0.93), bevel=0.05)
    for i in range(6):
        tube([(-0.62 + i * 0.075, 0.065, -0.90), (-0.625 + i * 0.077, 0.064, -0.80 + 0.008 * i)], 0.010, 'copper', steps=1, seg=5)
    for x, y, r in ((0.52, -0.22, 0.060), (0.60, -0.17, 0.045), (-0.60, -0.15, 0.05), (0.12, -0.37, 0.04)):
        ball(r, 'red', at=(x, y, -0.935), scale=(1.2, 1, 0.75), detail=1)
    for x, y, s, m in ((-0.30, -0.31, 1.1, 'yellow'), (-0.50, -0.24, 0.9, 'lime'), (0.42, -0.29, 1.0, 'yellow'), (0.62, 0.04, 1.1, 'lime'), (0.30, 0.28, 1.0, 'yellow')):
        grass(x, y, -0.945, s, m)
    group([rod(0.036, 0.62, 'wood', at=(0.70, 0.0, -0.66), seg=10), tube([(0.70, 0, -0.44), (0.76, 0, -0.30), (0.87, 0, -0.20)], 0.030, 'wood', seg=8, taper=lambda t: 1.1 - 0.5 * t),
           tube([(0.70, 0, -0.38), (0.67, 0, -0.28), (0.59, 0, -0.22)], 0.024, 'wood', seg=8, taper=lambda t: 1.1 - 0.5 * t)])
    for x, z, a in ((0.87, -0.20, 0.5), (0.84, -0.22, 1.4), (0.89, -0.21, -0.4), (0.59, -0.22, 2.4), (0.61, -0.22, 1.6), (0.80, -0.27, 2.0)):
        leaf(0.17, 0.060, 'green', (x, -0.01, z), a, lean=0.2, thick=0.4)
    koala((0.695, -0.165, -0.700), 0.78)


if __name__ == '__main__':
    run(build, fit=1.92, lift=0.02)

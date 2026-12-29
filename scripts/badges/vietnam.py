"""Vietnam: a bowl of pho, the noodles just lifted out, with a palm leaf hat behind it."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *


def lotus_mark(a, r, z, s, mat='blue'):
    """A small lotus painted on the bowl at the angle a."""
    p = []
    for k, l in ((-1.15, 0.80), (-0.6, 0.95), (0, 1.1), (0.6, 0.95), (1.15, 0.80)):
        p.append(leaf(0.16 * l, 0.060, mat, (0, 0, 0), math.pi / 2 + k, thick=0.35, detail=1))
    return group(p, at=(r * math.sin(a), -r * math.cos(a), z), rot=(0.70, 0, a), scale=s)


def bowl():
    p = []
    out = [(0.30, 0), (0.33, 0), (0.33, 0.07), (0.42, 0.10), (0.60, 0.20), (0.73, 0.36), (0.79, 0.53)]
    p.append(lathe([(0, 0.02)] + out + [(0.80, 0.555), (0.785, 0.575), (0.76, 0.56), (0.70, 0.42), (0, 0.42)], 'white', seg=64, smooth=60))
    p.append(hoop(0.785, 0.022, 'gold', at=(0, 0, 0.565), rot=FACE, n=64))
    p.append(hoop(0.335, 0.018, 'blue', at=(0, 0, 0.055), rot=FACE, n=40))
    for r, z, w, m in ((0.775, 0.470, 0.012, 'blue'), (0.505, 0.143, 0.014, 'blue'), (0.455, 0.115, 0.008, 'blue')):
        p.append(hoop(r, w, m, at=(0, 0, z), rot=FACE, n=60, seg=6))
    for i in range(10):
        a = TAU * i / 10 + TAU / 20
        p += lotus_mark(a, 0.655, 0.272, 0.82)
        b = a + TAU / 20
        for k, (r, z) in enumerate(((0.700, 0.325), (0.730, 0.375), (0.752, 0.420))):
            if i != 9:
                p.append(ball(0.022 - 0.004 * k, ('sky', 'blue')[k % 2], at=(r * math.sin(b), -r * math.cos(b), z), detail=1))
    # the broth and what swims in it
    p.append(lathe([(0, 0.44), (0.72, 0.44), (0.74, 0.455), (0.72, 0.47), (0, 0.475)], 'amber', seg=48))
    rnd = random.Random(21)
    for i in range(26):
        a, r = rnd.uniform(0, TAU), rnd.uniform(0.10, 0.50)
        c = (r * math.cos(a), r * math.sin(a))
        t = rnd.uniform(0, TAU)
        k = rnd.uniform(0.16, 0.26)
        p.append(tube([(c[0] + k * math.cos(t + q) * w, c[1] + k * math.sin(t + q) * w, 0.485 + rnd.uniform(0, 0.055)) for q, w in ((0, 1), (0.9, 0.8), (1.9, 1), (2.8, 0.7), (3.7, 1))], 0.019, 'white', steps=4, seg=6))
    for x, y, t, s in ((-0.44, -0.24, 0.3, 1), (-0.52, 0.02, 1.2, 0.95), (-0.30, -0.44, -0.4, 1.0), (-0.40, 0.28, 2.0, 0.9)):
        p.append(ball(1, 'bronze', at=(x, y, 0.545), scale=(0.165 * s, 0.115 * s, 0.028), rot=(0.18, -0.12, t)))
        p.append(ball(1, 'pink', at=(x, y - 0.004, 0.556), scale=(0.115 * s, 0.070 * s, 0.028), rot=(0.18, -0.12, t)))
    for i in range(15):  # spring onion
        a, r = rnd.uniform(0, TAU), rnd.uniform(0.15, 0.62)
        p.append(hoop(0.034, 0.013, ('lime', 'green')[i % 2], at=(r * math.cos(a), r * math.sin(a), 0.565), rot=(math.pi / 2 + rnd.uniform(-0.4, 0.4), 0, 0), n=10, seg=5))
    for x, y, t in ((0.42, -0.36, 0.2), (0.52, -0.24, 0.9), (0.33, -0.46, -0.7), (0.47, -0.42, -0.1), (0.56, -0.08, 1.4)):
        p.append(ball(1, 'green', at=(x, y, 0.60), scale=(0.105, 0.052, 0.020), rot=(0.25, -0.3, t)))
    for x, y in ((0.06, -0.56), (0.17, -0.50), (-0.08, -0.52), (0.60, 0.12), (0.12, -0.61)):
        p.append(hoop(0.036, 0.017, 'red', at=(x, y, 0.575), rot=(math.pi / 2 + 0.3, 0, 0.4), n=10, seg=6))
        p.append(ball(0.012, 'yellow', at=(x, y, 0.580), detail=1))
    # a wedge of lime on the rim
    w = [ball(0.150, 'green', scale=(1, 0.42, 1)), ball(0.128, 'lime', at=(0, -0.034, 0), scale=(1, 0.35, 1))]
    for i in range(7):
        a = TAU * i / 7
        w.append(tube([(0, -0.082, 0), (0.105 * math.cos(a), -0.066, 0.105 * math.sin(a))], 0.009, 'white', steps=1, seg=5))
    p += group(w, at=(0.655, -0.20, 0.66), rot=(-0.3, 0.2, 0.35))
    return p


def hat(at, scale, rot):
    p = [lathe([(0, 0.62), (0.03, 0.60), (0.72, 0.0), (0.735, -0.02), (0.70, -0.02), (0, 0.55)], 'dough', seg=48, smooth=60)]
    for i in range(1, 9):
        t = i / 8.4
        p.append(hoop(0.03 + 0.69 * t + 0.004, 0.010, 'crust', at=(0, 0, 0.60 - 0.60 * t), rot=FACE, n=48, seg=5))
    for i in range(32):
        a = TAU * i / 32
        p.append(tube([(0.04 * math.cos(a), 0.04 * math.sin(a), 0.60), (0.725 * math.cos(a), 0.725 * math.sin(a), 0.004)], 0.006, 'stone', steps=1, seg=4))
    p.append(hoop(0.725, 0.022, 'gold', at=(0, 0, -0.008), rot=FACE, n=48))
    p.append(ball(0.036, 'gold', at=(0, 0, 0.625)))
    return group(p, at=at, rot=rot, scale=scale)


def build():
    lathe([(0, -1.0), (0.66, -1.0), (0.70, -0.98), (0.70, -0.94), (0.64, -0.90), (0.62, -0.76), (0.68, -0.72), (0.68, -0.68), (0.64, -0.66), (0, -0.66)], 'red', scale=(1, 0.74, 1), seg=60)
    for z, r in ((-0.96, 0.705), (-0.70, 0.685)):
        lathe([(r - 0.05, z - 0.022), (r + 0.006, z - 0.022), (r + 0.006, z + 0.022), (r - 0.05, z + 0.022)], 'gold', scale=(1, 0.74, 1), seg=60)
    label('VIETNAM', (0, -0.500, -0.832), 0.47, 0.100, 'navy', size=0.142, width=0.74)
    for s in (-1, 1):
        plate(star(0.062), 0.03, 'yellow', at=(s * 0.565, -0.285, -0.832), rot=(0, 0, s * 0.95), bevel=0.008)
    plate(star(0.115), 0.05, 'yellow', at=(0, 0.470, -0.830), bevel=0.014)
    group(bowl(), at=(0, 0.06, -0.700), rot=(0.36, 0, 0))
    # noodles on their way up
    rnd = random.Random(8)
    for i in range(15):
        x = -0.02 + (i % 5) * 0.042; y = -0.13 + (i // 5) * 0.052
        d = rnd.uniform(-0.05, 0.05)
        tube([(x * 1.6 - 0.05, y * 1.5, -0.20), (x * 1.2 + d, y * 1.2, 0.06), (x + d * 0.5, y, 0.32), (x + 0.005, y - 0.01, 0.545), (x + 0.02, y + 0.03, 0.600), (x + 0.03, y + 0.075, 0.54), (x + 0.03 - d, y + 0.085, 0.34 + rnd.uniform(-0.08, 0.08))], 0.0185, 'white', steps=4, seg=7)
    for k, (dy, dz) in enumerate(((-0.175, 0.0), (0.08, 0.0))):
        a, b = Vector((-0.17, dy, 0.500 + dz)), Vector((0.92, dy * 0.55 - 0.02, 0.900 + dz))
        tube([a, a.lerp(b, 0.5), b], 0.030, 'red', steps=2, seg=10, taper=lambda t: 0.70 + 0.55 * t)
        for t in (0.60, 0.64, 0.97):
            q = a.lerp(b, t); d = b - a
            hoop(0.030 * (0.70 + 0.55 * t) + 0.004, 0.010, 'gold', at=q, rot=(math.pi / 2, math.atan2(d.x, d.z), 0), n=14, seg=5)
    hat((-0.44, 0.40, 0.18), 0.92, (0.62, -0.52, 0))


if __name__ == '__main__':
    run(build, fit=1.90, lift=0.03)

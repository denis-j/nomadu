"""Netherlands: a Delft tile with a windmill that stands out of it, tulips in front."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *


def frame():
    box((1.76, 0.12, 1.76), 'white')
    for s in (-1, 1):
        box((1.74, 0.145, 0.085), 'gold', at=(0, 0, s * 0.905))
        box((0.085, 0.145, 1.74), 'gold', at=(s * 0.905, 0, 0))
        for t in (-1, 1):
            box((0.125, 0.175, 0.125), 'gold', at=(s * 0.905, 0, t * 0.905))
            for y in (-0.09, 0.09):
                ball(0.036, 'blue', at=(s * 0.905, y, t * 0.905), scale=(1, 0.6, 1))
    for y in (-0.062, 0.062):
        for k, w in ((0.815, 0.020), (0.765, 0.010)):
            for s in (-1, 1):
                box((2 * k, 0.014, w), 'blue', at=(0, y, s * k)); box((w, 0.014, 2 * k), 'blue', at=(s * k, y, 0))
        for sx in (-1, 1):
            for sz in (-1, 1):  # the ox head ornament in each corner
                c = Vector((sx * 0.735, y * 1.02, sz * 0.735))
                for turn, l in ((0, 0.24), (0.62, 0.16), (-0.62, 0.16)):
                    a = math.atan2(-sz, -sx) + turn
                    leaf(l, 0.062, 'blue', c, a, thick=0.35)
                ball(0.036, 'blue', at=c, scale=(1, 0.5, 1))
                for k in (-1, 1):
                    a = math.atan2(-sz, -sx) + k * 1.0
                    ball(0.020, 'blue', at=(c.x + math.cos(a) * 0.17, c.y, c.z + math.sin(a) * 0.17), scale=(1, 0.5, 1), detail=1)


def cloud(x, z, s):
    for dx, r in ((-0.10, 0.052), (-0.03, 0.078), (0.055, 0.064), (0.12, 0.042)):
        tube([(x + s * (dx + r * math.cos(a)), -0.070, z + s * r * math.sin(a)) for a in (0, 0.7, 1.4, 2.1, 2.8, 3.3)], 0.013, 'sky', steps=2, seg=6)
    tube([(x - s * 0.17, -0.070, z), (x, -0.070, z - 0.008), (x + s * 0.18, -0.070, z)], 0.011, 'sky', steps=2, seg=6)


def windmill(at, scale):
    p = []
    # the brick foot, the gallery, the thatched tower
    p.append(lathe([(0.265, 0), (0.262, 0.02), (0.235, 0.30), (0, 0.30)], 'copper', seg=8, smooth=20))
    for i in range(5):
        p.append(lathe([(0.262 - i * 0.005, 0), (0.270 - i * 0.005, 0.006), (0.262 - i * 0.005, 0.012)], 'white', at=(0, 0, 0.045 + i * 0.052), seg=8, smooth=20))
    p.append(lathe([(0.0, 0), (0.36, 0), (0.36, 0.022), (0, 0.022)], 'wood', at=(0, 0, 0.30), seg=16, smooth=20))
    for i in range(16):
        a = TAU * i / 16
        p.append(rod(0.008, 0.085, 'white', at=(0.345 * math.cos(a), 0.345 * math.sin(a), 0.36), seg=5))
    p.append(hoop(0.345, 0.010, 'white', at=(0, 0, 0.405), rot=FACE, n=16, seg=5))
    p.append(lathe([(0.225, 0), (0.205, 0.10), (0.150, 0.52), (0.158, 0.545), (0, 0.55)], 'navy', at=(0, 0, 0.32), seg=8, smooth=20))
    for i in range(8):
        a = TAU * i / 8
        p.append(tube([(0.226 * math.cos(a), 0.226 * math.sin(a), 0.32), (0.206 * math.cos(a), 0.206 * math.sin(a), 0.42), (0.151 * math.cos(a), 0.151 * math.sin(a), 0.84)], 0.011, 'white', steps=1, seg=5))
    p.append(lathe([(0.165, 0), (0.175, 0.03), (0.150, 0.11), (0.090, 0.175), (0, 0.20)], 'copper', at=(0, 0, 0.865), scale=(1, 1.15, 1), seg=20, smooth=60))
    p.append(lathe([(0.172, 0), (0.185, 0.012), (0.172, 0.024)], 'gold', at=(0, 0, 0.862), scale=(1, 1.15, 1), seg=20))
    p.append(box((0.095, 0.03, 0.16), 'green', at=(0, -0.246, 0.10), rot=(0.07, 0, 0)))
    for x, z, y in ((0, 0.52, -0.178), (0, 0.70, -0.158)):
        p.append(box((0.060, 0.03, 0.070), 'white', at=(x, y, z))); p.append(box((0.042, 0.036, 0.052), 'yellow', at=(x, y, z)))
    # the sails
    hub = Vector((0, -0.285, 0.945))
    p.append(rod(0.030, 0.20, 'gold', at=(0, -0.21, 0.945), rot=(math.pi / 2, 0, 0), seg=10))
    p.append(ball(0.050, 'gold', at=hub))
    for i in range(4):
        a = math.radians(28) + i * math.pi / 2
        d, w = Vector((math.cos(a), 0, math.sin(a))), Vector((-math.sin(a), 0, math.cos(a)))
        p.append(tube([hub, hub + d * 0.72], 0.018, 'wood', steps=1, seg=6))
        for k in (0.070, 0.140):
            p.append(tube([hub + d * 0.13 + w * k, hub + d * 0.70 + w * k], 0.009, 'wood', steps=1, seg=5))
        for j in range(10):
            q = hub + d * (0.13 + j * 0.0633)
            p.append(tube([q - w * 0.030, q + w * 0.142], 0.0085, 'wood', steps=1, seg=5))
        mid = hub + d * 0.415 + w * 0.073 + Vector((0, 0.014, 0))
        p.append(box((0.555, 0.010, 0.125), ('red', 'white')[i % 2], at=mid, rot=(0, -a, 0)))
    group(p, at=at, scale=scale)


def tulip(x, y, z, s, color, lean):
    top = Vector((x + lean, y, z + 0.27 * s))
    tube([(x, y, z), (x + lean * 0.4, y, z + 0.14 * s), top], 0.015 * s, 'green', steps=3, seg=6)
    for i in range(5):
        a = TAU * i / 5 + x * 7
        ball(1, color, at=top + Vector((math.cos(a) * 0.030 * s, math.sin(a) * 0.030 * s, 0.062 * s)), scale=(0.038 * s, 0.038 * s, 0.080 * s), rot=(0, 0.16 * math.cos(a), 0), detail=2)
    for k in (-1, 1):
        leaf(0.24 * s, 0.050 * s, 'green', (x, y - 0.01, z), math.pi / 2 - k * 0.38, lean=0.2, thick=0.4, detail=1)


def build():
    frame()
    cloud(-0.42, 0.50, 1.0); cloud(0.47, 0.30, 0.85); cloud(-0.50, 0.12, 0.7)
    for i, (x, z) in enumerate(((0.36, 0.60), (0.47, 0.66), (0.56, 0.585))):  # birds
        tube([(x - 0.05, -0.070, z + 0.022), (x - 0.02, -0.070, z + 0.028), (x, -0.070, z), (x + 0.02, -0.070, z + 0.028), (x + 0.05, -0.070, z + 0.022)], 0.009, 'navy', steps=2, seg=5)
    # land and water
    loft([[(x, y, z) for x, y, z in ((-0.745, -0.06, -0.72), (0.745, -0.06, -0.72), (0.745, -0.06, -0.40), (0.35, -0.06, -0.36), (-0.35, -0.06, -0.38), (-0.745, -0.06, -0.42))],
          [(x, -0.45, z) for x, z in ((-0.745, -0.72), (0.745, -0.72), (0.745, -0.52), (0.35, -0.49), (-0.35, -0.50), (-0.745, -0.53))]], 'lime', smooth=30)
    for row in range(3):
        for i in range(8):
            x = -0.66 + i * 0.187 + (0.05 if row % 2 else 0)
            tube([(x + 0.075 * math.cos(a), -0.462, -0.690 + row * 0.055 + 0.032 * math.sin(a)) for a in (0, 0.8, 1.57, 2.35, 3.14)], 0.011, ('blue', 'sky', 'blue')[row], steps=1, seg=5)
    windmill(at=(0.02, -0.315, -0.47), scale=0.98)
    rnd = random.Random(3)
    colors = ('red', 'yellow', 'pink', 'orange', 'red', 'pink', 'yellow', 'red', 'orange', 'pink', 'yellow')
    for i, c in enumerate(colors):
        tulip(-0.66 + i * 0.132, -0.520 - 0.05 * (i % 2), -0.80, 1.02 + rnd.uniform(-0.12, 0.12) + 0.18 * abs(i - 5) / 5, c, rnd.uniform(-0.03, 0.03))
    # the name under it
    box((1.62, 0.56, 0.05), 'wood', at=(0, -0.33, -0.815))
    plate(oval(0.74, 0.092, 40, 6), 0.06, 'gold', at=(0, -0.605, -0.880), bevel=0.014)
    plate(oval(0.71, 0.066, 40, 6), 0.05, 'blue', at=(0, -0.620, -0.880), bevel=0.006)
    words('NETHERLANDS', 0.125, 0.04, 'gold', at=(0, -0.647, -0.882), spacing=1.1, width=1.14, bevel=0.005)
    # the maker's mark on the back
    for i in range(8):
        a = TAU * i / 8
        leaf(0.30, 0.15, 'blue' if i % 2 else 'sky', (0.10 * math.cos(a), 0.062, 0.10 * math.sin(a)), a, thick=0.25)
    hoop(0.50, 0.018, 'blue', at=(0, 0.062, 0), n=40); ball(0.10, 'gold', at=(0, 0.066, 0), scale=(1, 0.5, 1))


if __name__ == '__main__':
    run(build, fit=1.84, lift=0.03)

"""China: a panda at lunch before an old coin that wishes a safe journey."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

HAN = '/System/Library/Fonts/STHeiti Medium.ttc'
C = 0.14


def coin():
    square = [(-0.19, -0.19), (0.19, -0.19), (0.19, 0.19), (-0.19, 0.19)]
    plate(oval(0.84, 0.84, 72), 0.11, 'gold', at=(0, 0.22, C), bevel=0.014, holes=(square,)).data.set_sharp_from_angle(angle=0.2)
    hoop(0.800, 0.052, 'gold', at=(0, 0.22, C), n=72, flat=1.45)
    for y in (0.155, 0.285):
        s = -1 if y < 0.22 else 1
        hoop(0.715, 0.012, 'red', at=(0, y, C), n=60, seg=6)
        tube([(x * 1.12, y, C + z * 1.12) for x, z in square], 0.026, 'gold', closed=True, steps=1, seg=6)
        # "a safe journey all the way": above, below, right, left
        for c, x, z in (('一', 0, 0.465), ('路', 0, -0.465), ('平', 0.465, 0), ('安', -0.465, 0)):
            words(c, 0.34, 0.05, 'red', at=(x * -s, y + s * 0.004, C + z), rot=(0, 0, 0 if s < 0 else math.pi), bevel=0.008, font=HAN)
        for i in range(4):
            a = TAU * i / 4 + TAU / 8
            ball(0.045, 'red', at=(0.56 * math.cos(a), y, C + 0.56 * math.sin(a)), scale=(1, 0.45, 1))
            for k in (-1, 1):
                b = a + k * 0.17
                ball(0.026, 'gold', at=(0.56 * math.cos(b), y, C + 0.56 * math.sin(b)), scale=(1, 0.5, 1), detail=1)


def panda(at, scale):
    p = [ball(0.36, 'white', at=(0, 0, 0.32), scale=(0.98, 0.86, 0.98), detail=3)]
    p.append(ball(0.345, 'black', at=(0, 0.02, 0.475), scale=(1.0, 0.86, 0.52), detail=3))
    p.append(ball(0.315, 'white', at=(0, -0.05, 0.800), scale=(1.10, 0.92, 0.92), detail=3))
    p.append(ball(0.135, 'white', at=(0, -0.310, 0.715), scale=(1.15, 0.70, 0.80), detail=3))
    p.append(ball(0.042, 'black', at=(0, -0.405, 0.760), scale=(1.25, 0.7, 0.8)))
    p.append(tube([(0, -0.408, 0.740), (0, -0.402, 0.700)], 0.008, 'black', steps=1, seg=5))
    p.append(tube([(-0.055, -0.388, 0.695), (-0.03, -0.400, 0.677), (0, -0.402, 0.698), (0.03, -0.400, 0.677), (0.055, -0.388, 0.695)], 0.009, 'black', steps=3, seg=5))
    for s in (-1, 1):
        p.append(ball(0.105, 'black', at=(s * 0.255, 0.0, 1.045), scale=(1, 0.55, 1)))
        p.append(ball(0.088, 'black', at=(s * 0.128, -0.300, 0.835), scale=(0.80, 0.42, 1.15), rot=(0, s * 0.55, 0)))
        p.append(ball(0.033, 'white', at=(s * 0.118, -0.338, 0.848), scale=(1, 0.5, 1)))
        p.append(ball(0.024, 'black', at=(s * 0.115, -0.352, 0.848), scale=(1, 0.5, 1)))
        p.append(ball(0.009, 'white', at=(s * 0.115 - 0.008, -0.364, 0.857), detail=1))
        p.append(ball(0.045, 'pink', at=(s * 0.235, -0.285, 0.715), scale=(1.1, 0.35, 0.7)))
        # feet towards the viewer
        p.append(tube([(s * 0.20, -0.10, 0.13), (s * 0.285, -0.30, 0.125), (s * 0.300, -0.42, 0.14)], 0.118, 'black', seg=14, steps=3))
        p.append(ball(0.132, 'black', at=(s * 0.300, -0.42, 0.155), scale=(0.95, 0.55, 1.12)))
        p.append(ball(0.062, 'pink', at=(s * 0.300, -0.488, 0.135), scale=(1.05, 0.35, 0.95)))
        for i in range(4):
            a = 0.55 + i * 0.68
            p.append(ball(0.024, 'pink', at=(s * 0.300 + math.cos(a) * 0.082, -0.478, 0.155 + math.sin(a) * 0.092), scale=(1, 0.45, 1), detail=1))
    p.append(tube([(-0.29, -0.02, 0.50), (-0.37, -0.20, 0.42), (-0.24, -0.37, 0.44)], 0.092, 'black', seg=12, steps=4))
    p.append(tube([(0.29, -0.02, 0.50), (0.40, -0.20, 0.47), (0.27, -0.375, 0.545)], 0.092, 'black', seg=12, steps=4))
    p.append(ball(0.075, 'white', at=(0, 0.31, 0.20)))
    # the bamboo in its paws
    a, b = Vector((-0.42, -0.430, 0.330)), Vector((0.52, -0.440, 0.690))
    d = b - a
    p.append(tube([a, a.lerp(b, 0.5), b], 0.040, 'lime', steps=1, seg=10))
    for t in (0.0, 0.24, 0.5, 0.76, 1.0):
        p.append(hoop(0.040, 0.013, 'green', at=a.lerp(b, t), rot=(math.pi / 2, math.atan2(d.x, d.z), 0), n=12, seg=5))
    for t, w, l in ((1.0, 0.9, 0.24), (1.0, 0.1, 0.24), (0.97, -0.6, 0.20), (0.78, 1.6, 0.18), (0.02, 3.5, 0.17), (0.02, 2.6, 0.17)):
        p.append(leaf(l, 0.065, 'green', a.lerp(b, t), w, lean=0.15, thick=0.35))
    for x, z in ((-0.215, 0.445), (0.225, 0.590)):
        p.append(ball(0.088, 'black', at=(x, -0.445, z), scale=(0.9, 0.75, 1.0)))
    return group(p, at=at, scale=scale)


def stalk(x, y, z, h, lean, leaves):
    pts = [(x, y, z), (x + lean * 0.4, y, z + h * 0.5), (x + lean, y, z + h)]
    tube(pts, 0.036, 'green', seg=8, steps=4)
    line = smooth_line(pts, 4)
    for q in line[1:]:
        hoop(0.036, 0.011, 'lime', at=q, rot=FACE, n=12, seg=5)
    for i, a, l in leaves:
        leaf(l, 0.066, ('green', 'lime')[i % 2], line[i], a, lean=0.2, thick=0.35)


def lantern(at, scale):
    p = [ball(0.16, 'red', scale=(1, 1, 0.82), detail=3)]
    for i in range(10):
        a = TAU * i / 10
        p.append(tube([(0.055 * math.cos(a), 0.055 * math.sin(a), 0.125), (0.163 * math.cos(a), 0.163 * math.sin(a), 0), (0.055 * math.cos(a), 0.055 * math.sin(a), -0.125)], 0.007, 'gold', steps=4, seg=4))
    for z in (0.135, -0.135):
        p.append(rod(0.066, 0.035, 'gold', at=(0, 0, z), seg=16))
    p.append(hoop(0.035, 0.010, 'gold', at=(0, 0, 0.185), n=14, seg=5))
    for i in range(6):
        a = TAU * i / 6
        p.append(tube([(0.02 * math.cos(a), 0.02 * math.sin(a), -0.15), (0.035 * math.cos(a), 0.035 * math.sin(a), -0.30)], 0.013, ('red', 'gold')[i % 2], steps=1, seg=5))
    return group(p, at=at, scale=scale)


def build():
    coin()
    lathe([(0, -1.0), (0.80, -1.0), (0.84, -0.98), (0.84, -0.94), (0.79, -0.91), (0.77, -0.76), (0.83, -0.72), (0.83, -0.68), (0.79, -0.66), (0, -0.66)], 'red', scale=(1, 0.70, 1), seg=64, power=2.4)
    for z in (-0.962, -0.700):
        lathe([(0.78, z - 0.026), (0.848, z - 0.026), (0.848, z + 0.026), (0.78, z + 0.026)], 'gold', scale=(1, 0.70, 1), seg=64, power=2.4)
    label('CHINA', (0, -0.600, -0.832), 0.42, 0.105, 'navy', size=0.160, width=0.60)
    for s in (-1, 1):  # clouds
        for dx, dz, r in ((0, 0, 0.045), (0.070, 0.018, 0.052), (0.140, 0, 0.040)):
            hoop(r, 0.013, 'gold', at=(s * (0.520 + dx * 0.9), -0.565 + dx * 0.55, -0.840 + dz), rot=(0, 0, s * 0.42), n=16, seg=5)
    panda((0, -0.09, -0.675), 0.98)
    stalk(0.62, 0.02, -0.67, 1.10, 0.08, ((8, 1.2, 0.28), (8, 0.3, 0.26), (8, 2.1, 0.26), (6, 0.1, 0.24), (5, 2.6, 0.22), (4, 0.5, 0.24)))
    stalk(0.72, -0.10, -0.67, 0.72, 0.10, ((8, 1.0, 0.24), (8, 0.1, 0.24), (8, 2.0, 0.22), (5, -0.1, 0.20), (5, 2.7, 0.20)))
    stalk(-0.68, 0.02, -0.67, 0.78, -0.06, ((8, 2.0, 0.26), (8, 3.0, 0.24), (8, 1.0, 0.24), (5, 3.2, 0.22), (4, 0.6, 0.20)))
    lantern((-0.60, -0.26, -0.45), 0.98)
    rod(0.05, 0.03, 'gold', at=(-0.60, -0.26, -0.655))


if __name__ == '__main__':
    run(build, fit=1.94, lift=0.0)

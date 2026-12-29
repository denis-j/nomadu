"""Italy: the coffee pot from every kitchen, with an espresso and a cornetto."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

EDGE = math.pi / 8  # turns the eight sides so that one looks to the front


def pot():
    p = []
    def eight(profile, mat, seg=8):
        o = lathe(profile, mat, seg=seg, rot=(0, 0, EDGE), smooth=30)
        p.append(o)
    eight([(0, 0), (0.435, 0), (0.45, 0.02), (0.45, 0.05), (0.335, 0.50), (0.30, 0.53), (0, 0.53)], 'silver')
    p.append(lathe([(0.30, 0.50), (0.345, 0.51), (0.355, 0.54), (0.355, 0.60), (0.345, 0.63), (0.29, 0.65)], 'copper', seg=40))
    for z in (0.548, 0.592):
        p.append(hoop(0.357, 0.010, 'gold', at=(0, 0, z), rot=FACE, n=40, seg=6))
    eight([(0.27, 0.63), (0.30, 0.65), (0.425, 1.19), (0.44, 1.21), (0.44, 1.245), (0.41, 1.26), (0, 1.26)], 'silver')
    eight([(0.42, 1.255), (0.42, 1.285), (0.22, 1.37), (0.10, 1.40), (0, 1.40)], 'silver')
    p.append(lathe([(0.05, 1.39), (0.045, 1.43), (0.085, 1.47), (0.095, 1.52), (0.07, 1.57), (0, 1.585)], 'black', seg=20, smooth=60))
    p.append(hoop(0.055, 0.016, 'gold', at=(0, 0, 1.415), rot=FACE, n=20, seg=6))
    # spout
    sp = [(-0.33, 0.86), (-0.40, 1.02), (-0.62, 1.245), (-0.36, 1.245)]
    p.append(loft([[(x, y * w, z) for x, z, w in ((-0.30, 0.84, 0.03), (-0.44, 1.02, 0.35), (-0.64, 1.245, 0.28), (-0.36, 1.245, 1.0), (-0.32, 1.0, 0.8))] for y in (-0.150, 0.150)], 'silver', smooth=30))
    p.append(box((0.24, 0.16, 0.02), 'crust', at=(-0.48, 0, 1.240), taper=0.9))
    # handle and hinge
    grip = [(0.40, 1.12), (0.46, 1.235), (0.72, 1.245), (0.815, 1.17), (0.765, 0.62), (0.71, 0.55), (0.64, 0.58), (0.665, 1.04), (0.63, 1.10), (0.50, 1.09)]
    p.append(crest(grip, 0.13, 'black', (0, 0, 0), 0.040))
    p.append(rod(0.034, 0.20, 'gold', at=(0.435, 0, 1.275), rot=(math.pi / 2, 0, 0)))
    # valve
    p.append(rod(0.050, 0.05, 'gold', at=(0.23, -0.315, 0.28), rot=(math.pi / 2 - 0.23, 0, 0.62), seg=6))
    p.append(ball(0.026, 'copper', at=(0.246, -0.340, 0.282)))
    # the colours of the flag across the front
    for i, m in enumerate(('green', 'white', 'red')):
        p.append(plate([(-0.055, -0.115), (0.055, -0.115), (0.055, 0.115), (-0.055, 0.115)], 0.03, m, at=((i - 1) * 0.108, -0.363, 0.260), rot=(-0.243, 0, 0), bevel=0.007))
    p.append(plate(oval(0.185, 0.145, 32, 6), 0.02, 'gold', at=(0, -0.352, 0.260), rot=(-0.243, 0, 0), bevel=0.006))
    return p


def cup(at, scale):
    p = [lathe([(0, 0), (0.20, 0), (0.24, 0.02), (0.38, 0.065), (0.40, 0.085), (0.37, 0.090), (0.22, 0.050), (0, 0.050)], 'white', seg=44, smooth=60)]
    p.append(hoop(0.392, 0.012, 'red', at=(0, 0, 0.088), rot=FACE, n=44, seg=6))
    p.append(lathe([(0, 0.05), (0.12, 0.05), (0.13, 0.08), (0.20, 0.15), (0.245, 0.28), (0.255, 0.38), (0.240, 0.390), (0.225, 0.345), (0, 0.345)], 'red', seg=40, smooth=60))
    p.append(hoop(0.249, 0.013, 'gold', at=(0, 0, 0.385), rot=FACE, n=40, seg=6))
    p.append(lathe([(0, 0.335), (0.225, 0.335), (0.228, 0.355), (0, 0.360)], 'crust', seg=36))
    for i in range(14):
        a = TAU * i / 14
        p.append(ball(0.028, 'dough', at=(0.185 * math.cos(a), 0.185 * math.sin(a), 0.358), scale=(1.3, 1, 0.35), detail=1))
    p.append(tube([(0.225, 0, 0.32), (0.34, 0, 0.345), (0.375, 0, 0.25), (0.31, 0, 0.165), (0.205, 0, 0.165)], 0.028, 'red', seg=8, steps=5))
    # spoon
    p.append(tube([(-0.36, -0.20, 0.105), (-0.10, -0.285, 0.105), (0.10, -0.31, 0.100)], 0.013, 'gold', seg=6, steps=3))
    p.append(ball(0.052, 'gold', at=(0.15, -0.315, 0.100), scale=(1.4, 0.8, 0.35)))
    for k, x in enumerate((-0.05, 0.06)):
        p.append(tube([(x, 0, 0.42), (x + 0.045, 0, 0.51), (x - 0.03, 0, 0.60), (x + 0.02, 0, 0.70 + 0.03 * k)], 0.020, 'foam', seg=7, steps=5, taper=lambda t: 1.1 - 0.85 * t))
    return group(p, at=at, rot=(0, 0, -0.35), scale=scale)


def cornetto(at, scale, rot):
    p, n = [], 9
    for i in range(n):
        t = (i / (n - 1) - 0.5) * 2
        a = t * 1.25
        x, z = 0.30 * math.sin(a), 0.30 * math.cos(a) - 0.20
        r = 0.150 * (1 - 0.62 * abs(t) ** 1.5)
        p.append(ball(r, 'crust', at=(x, 0, z), scale=(0.62, 1.0, 1.0), rot=(0, a, 0), detail=3))
        p.append(ball(r * 0.93, 'dough', at=(0.30 * math.sin(a + 0.15), 0, 0.30 * math.cos(a + 0.15) - 0.20), scale=(0.40, 1.0, 1.0), rot=(0, a + 0.15, 0), detail=2))
    return group(p, at=at, rot=rot, scale=scale)


def bean(at, turn, lean=0.0):
    p = [ball(0.052, 'wood', scale=(1.35, 0.90, 0.72)), tube([(-0.062, -0.0, 0.028), (-0.02, 0.006, 0.040), (0.02, -0.006, 0.040), (0.062, 0.0, 0.028)], 0.007, 'black', steps=2, seg=4)]
    return group(p, at=at, rot=(lean, 0, turn))


def build():
    lathe([(0, -1.0), (0.84, -1.0), (0.87, -0.98), (0.87, -0.76), (0.84, -0.74), (0, -0.74)], 'white', scale=(1, 0.70, 1), seg=64)
    for z, m in ((-0.945, 'red'), (-0.795, 'green')):
        lathe([(0.82, z - 0.032), (0.880, z - 0.032), (0.880, z + 0.032), (0.82, z + 0.032)], m, scale=(1, 0.70, 1), seg=64)
    for z in (-0.99, -0.75):
        lathe([(0.82, z - 0.018), (0.895, z - 0.018), (0.895, z + 0.018), (0.82, z + 0.018)], 'gold', scale=(1, 0.70, 1), seg=64)
    label('ITALY', (0, -0.615, -0.870), 0.40, 0.108, 'navy', size=0.165, width=0.56)
    group(pot(), at=(-0.10, 0.12, -0.735), scale=1.06)
    cup((0.44, -0.33, -0.735), 0.86)
    cornetto((-0.50, -0.40, -0.625), 0.92, (-0.25, 0.0, 0.12))
    for x, y, t in ((-0.10, -0.52, 0.4), (0.01, -0.50, 1.5), (0.09, -0.555, -0.5), (-0.03, -0.44, 2.5), (-0.17, -0.45, 1.0)):
        bean((x, y, -0.700), t, 0.35)
    label('CIAO', (0, 0.615, -0.870), 0.34, 0.095, 'red', size=0.140, width=0.42)
    back = list(bpy.context.scene.objects)[-3:]
    for o, y in zip(back, (0.615, 0.640, 0.668)):
        o.location.y = y; o.rotation_euler.z = math.pi


if __name__ == '__main__':
    run(build, fit=1.82, lift=0.07)

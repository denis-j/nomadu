"""The Philippines: a jeepney in all its colours, packed for the beach."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *
from indonesia import palm

H = 0.315  # half its width


def sun(at, r, face=-1, mat='yellow'):
    """The sun of the flag with its eight rays."""
    x, y, z = at
    for i in range(8):
        a = TAU * i / 8
        for k, l in ((-0.16, 0.80), (0, 1.0), (0.16, 0.80)):
            tube([(x + r * 0.42 * math.cos(a + k * 0.8), y, z + r * 0.42 * math.sin(a + k * 0.8)), (x + r * l * math.cos(a + k), y, z + r * l * math.sin(a + k))], r * 0.055, mat, steps=1, seg=5, taper=lambda t: 1.1 - 0.7 * t)
    ball(r * 0.40, mat, at=(x, y, z), scale=(1, 0.35, 1), detail=2)


def wheel(x, y, z, r=0.175):
    s = -1 if y < 0 else 1
    lathe([(0, -0.055), (r * 0.80, -0.055), (r * 0.97, -0.040), (r, 0), (r * 0.97, 0.040), (r * 0.80, 0.055), (0, 0.055)], 'black', at=(x, y, z), rot=FACE, seg=32)
    f = y + s * 0.052
    disc(r * 0.64, 0.03, 'silver', at=(x, f, z), seg=28)
    hoop(r * 0.64, 0.012, 'red', at=(x, f + s * 0.012, z), n=28, seg=6)
    for i in range(8):
        a = TAU * i / 8
        ball(r * 0.085, 'gold', at=(x + r * 0.42 * math.cos(a), f + s * 0.018, z + r * 0.42 * math.sin(a)), detail=1)
    ball(r * 0.24, 'gold', at=(x, f + s * 0.012, z), scale=(1, 0.8, 1))
    for i in range(18):
        a = TAU * i / 18
        box((0.030, 0.112, 0.012), 'black', at=(x + r * math.cos(a), y, z + r * math.sin(a)), rot=(0, math.pi / 2 - a, 0))


def jeepney():
    floor = -0.40
    # the long body, open windows, the roof
    side = [(-0.44, floor), (0.86, floor), (0.88, 0.02), (-0.44, 0.02)]
    plate(side, H * 2, 'silver', bevel=0.016)
    for s in (-1, 1):
        y = s * (H + 0.004)
        for z, h, m in ((-0.325, 0.060, 'blue'), (-0.225, 0.110, 'red'), (-0.055, 0.075, 'yellow')):
            plate([(-0.42, z - h / 2), (0.85, z - h / 2), (0.86, z + h / 2), (-0.42, z + h / 2)], 0.022, m, at=(0, y, 0), bevel=0.005)
        for z in (-0.290, -0.160, -0.105, -0.010):
            tube([(-0.43, y + s * 0.010, z), (0.86, y + s * 0.010, z)], 0.010, 'gold', steps=1, seg=6)
        plate(oval(0.150, 0.150, 32), 0.03, 'navy', at=(0.17, s * (H + 0.022), -0.185), bevel=0.006)
        hoop(0.150, 0.014, 'gold', at=(0.17, s * (H + 0.036), -0.185), n=32, seg=6)
        sun((0.17, s * (H + 0.045), -0.185), 0.130)
        for x in (-0.33, -0.12, 0.44, 0.78):
            plate(star(0.050), 0.022, 'white', at=(x, s * (H + 0.018), -0.225), bevel=0.004)
        for i in range(12):
            ball(0.020, ('red', 'blue', 'green')[i % 3], at=(-0.37 + i * 0.108, s * (H + 0.016), -0.055), scale=(1, 0.6, 1), detail=1)
        # pillars, and the blinds rolled up between them
        for x in (-0.42, -0.10, 0.22, 0.54, 0.85):
            box((0.036, 0.036, 0.34), 'silver', at=(x, s * (H - 0.022), 0.180))
        for i in range(4):
            x = -0.26 + i * 0.32
            rod(0.026, 0.28, ('green', 'orange', 'sky', 'pink')[i], at=(x, s * (H - 0.010), 0.312), rot=(0, math.pi / 2, 0), seg=10)
            for k in (-1, 1):
                hoop(0.027, 0.006, 'white', at=(x + k * 0.08, s * (H - 0.010), 0.312), rot=(0, 0, math.pi / 2), n=10, seg=4)
        rod(0.012, 1.26, 'gold', at=(0.215, s * (H - 0.012), 0.100), rot=(0, math.pi / 2, 0), seg=8)
        # the bench inside
        box((1.10, 0.14, 0.05), 'red', at=(0.26, s * 0.20, 0.045))
        # mudguards
        for x in (-0.66, 0.56):
            arc = [(x + 0.225 * math.cos(math.pi * i / 10), s * (H - 0.015), -0.460 + 0.225 * math.sin(math.pi * i / 10)) for i in range(11)]
            tube(arc, 0.036, 'red' if x < 0 else 'blue', steps=1, seg=8)
            tube([(p[0], s * (H + 0.018), p[2] + 0.004) for p in arc], 0.012, 'gold', steps=1, seg=6)
        wheel(-0.66, s * (H - 0.030), -0.460); wheel(0.56, s * (H - 0.030), -0.460)
        # mirror and horn
        tube([(-0.50, s * (H - 0.03), 0.10), (-0.56, s * (H + 0.06), 0.13)], 0.010, 'silver', steps=1, seg=6)
        ball(0.050, 'silver', at=(-0.565, s * (H + 0.070), 0.150), scale=(0.35, 0.8, 1.2))
        tube([(-0.80, s * 0.20, -0.09), (-0.68, s * 0.20, -0.085), (-0.62, s * 0.20, -0.08)], 0.020, 'gold', steps=1, seg=8, taper=lambda t: 1.9 - 1.3 * t)
    box((1.42, H * 2 + 0.10, 0.055), 'red', at=(0.215, 0, 0.375))
    box((1.45, H * 2 + 0.13, 0.024), 'gold', at=(0.215, 0, 0.350))
    box((1.36, H * 2 + 0.02, 0.030), 'yellow', at=(0.215, 0, 0.412))
    for s in (-1, 1):
        for i in range(15):
            ball(0.021, ('blue', 'white', 'yellow')[i % 3], at=(-0.45 + i * 0.095, s * (H + 0.058), 0.378), detail=1)
    # the bonnet, in one line with an old jeep
    hood = [(-0.92, floor + 0.02), (-0.42, floor + 0.02), (-0.42, 0.03), (-0.60, 0.00), (-0.90, -0.045), (-0.93, -0.08)]
    plate(hood, 0.46, 'blue', bevel=0.016)
    for y in (-0.10, 0, 0.10):
        tube([(-0.905, y, -0.035), (-0.62, y, 0.005), (-0.45, y, 0.030)], 0.010, 'silver', steps=1, seg=6)
    for s in (-1, 1):
        plate(star(0.060), 0.018, 'yellow', at=(-0.545, s * 0.234, -0.115), bevel=0.004)
        for i in range(4):
            box((0.011, 0.012, 0.10), 'silver', at=(-0.83 + i * 0.035, s * 0.233, -0.17))
    # windscreen
    for y in (-0.27, 0, 0.27):
        tube([(-0.44, y, 0.02), (-0.47, y, 0.35)], 0.020, 'silver', steps=1, seg=6)
    box((0.012, 0.52, 0.30), 'sky', at=(-0.455, 0, 0.185), rot=(0, -0.09, 0))
    box((0.05, 0.62, 0.035), 'silver', at=(-0.455, 0, 0.030))
    # grille, lamps, bumper
    box((0.03, 0.44, 0.27), 'silver', at=(-0.935, 0, -0.215))
    for i in range(7):
        box((0.02, 0.026, 0.20), 'black', at=(-0.948, -0.105 + i * 0.035, -0.20))
    for s in (-1, 1):
        for z, r, m in ((-0.175, 0.058, 'white'), (-0.300, 0.034, 'orange')):
            ball(r, m, at=(-0.955, s * 0.180, z), scale=(0.55, 1, 1))
            hoop(r * 1.02, 0.012, 'gold', at=(-0.950, s * 0.180, z), rot=(0, 0, math.pi / 2), n=18, seg=6)
    tube([(-0.99, -0.34, -0.395), (-1.02, -0.18, -0.395), (-1.02, 0.18, -0.395), (-0.99, 0.34, -0.395)], 0.034, 'silver', steps=3, seg=8)
    box((0.05, 0.50, 0.05), 'silver', at=(-0.965, 0, -0.390))
    # the little horse every bonnet carries
    h = [ball(0.050, 'silver', at=(0, 0, 0.11), scale=(1.55, 0.7, 0.8), rot=(0, 0.35, 0)), tube([(-0.045, 0, 0.13), (-0.080, 0, 0.185), (-0.095, 0, 0.215)], 0.024, 'silver', steps=2, seg=8), ball(0.026, 'silver', at=(-0.118, 0, 0.208), scale=(1.5, 0.8, 0.8), rot=(0, -0.5, 0), detail=1),
         tube([(0.065, 0, 0.115), (0.115, 0, 0.125), (0.135, 0, 0.065)], 0.014, 'gold', steps=2, seg=6), tube([(-0.085, 0, 0.225), (-0.050, 0, 0.195), (-0.025, 0, 0.150)], 0.013, 'gold', steps=2, seg=6)]
    for s in (-1, 1):
        h += [tube([(0.045, s * 0.018, 0.09), (0.060, s * 0.018, 0.04), (0.045, s * 0.018, 0.0)], 0.011, 'silver', steps=2, seg=6), tube([(-0.050, s * 0.018, 0.12), (-0.105, s * 0.018, 0.115), (-0.110, s * 0.018, 0.075)], 0.011, 'silver', steps=2, seg=6)]
    group(h, at=(-0.735, 0, -0.012), scale=0.95)
    # where it goes
    plate(oval(0.255, 0.070, 32, 5), 0.05, 'gold', at=(-0.525, 0, 0.485), rot=(0, 0, -math.pi / 2), bevel=0.010)
    plate(oval(0.235, 0.052, 32, 5), 0.05, 'navy', at=(-0.538, 0, 0.485), rot=(0, 0, -math.pi / 2), bevel=0.006)
    words('MANILA', 0.090, 0.03, 'yellow', at=(-0.563, 0, 0.485), rot=(0, 0, -math.pi / 2), spacing=1.1, bevel=0.003)
    # the way in at the back
    box((0.02, 0.24, 0.36), 'black', at=(0.875, 0, -0.17)); box((0.12, 0.28, 0.03), 'silver', at=(0.93, 0, -0.415))
    for s in (-1, 1):
        tube([(0.89, s * 0.14, -0.36), (0.91, s * 0.14, 0.0), (0.89, s * 0.14, 0.33)], 0.014, 'gold', steps=2, seg=6)
        ball(0.034, 'red', at=(0.885, s * 0.24, -0.26), scale=(0.5, 1, 1))


def luggage():
    top = 0.428
    for s in (-1, 1):
        rod(0.012, 1.05, 'silver', at=(0.30, s * 0.27, top + 0.100), rot=(0, math.pi / 2, 0), seg=6)
        for x in (-0.22, 0.13, 0.48, 0.82):
            rod(0.010, 0.10, 'silver', at=(x, s * 0.27, top + 0.050), seg=6)
    # a surfboard on edge
    board = [(0.62 * math.cos(a) * (1 if math.cos(a) > 0 else 0.97), 0.125 * math.sin(a) * (1 - 0.22 * math.cos(a))) for a in (TAU * i / 40 for i in range(40))]
    group([plate(board, 0.045, 'orange', bevel=0.016), plate([(x * 0.93, z * 0.42) for x, z in board], 0.052, 'white', bevel=0.006), plate([(x * 0.90, z * 0.16) for x, z in board], 0.058, 'sky', bevel=0.004)], at=(0.30, 0.13, top + 0.150), rot=(0.10, 0, 0))
    # a crate of mangoes, a suitcase, a bunch of bananas, a coconut
    box((0.32, 0.26, 0.11), 'wood', at=(-0.10, -0.10, top + 0.055))
    for z in (0.03, 0.08):
        box((0.335, 0.275, 0.022), 'dough', at=(-0.10, -0.10, top + z))
    rnd = random.Random(3)
    for i in range(11):
        ball(0.050, ('yellow', 'orange', 'yellow', 'lime')[i % 4], at=(-0.215 + (i % 4) * 0.075, -0.17 + (i // 4) * 0.075, top + 0.130 + 0.015 * (i % 2)), scale=(1.25, 0.9, 0.9), rot=(0, rnd.uniform(-0.5, 0.5), rnd.uniform(0, 3)))
    box((0.30, 0.20, 0.17), 'teal', at=(0.26, -0.11, top + 0.088))
    for k in (-1, 1):
        box((0.026, 0.212, 0.182), 'crust', at=(0.26 + k * 0.085, -0.11, top + 0.088))
    tube([(0.21, -0.11, top + 0.175), (0.22, -0.11, top + 0.215), (0.30, -0.11, top + 0.215), (0.31, -0.11, top + 0.175)], 0.012, 'gold', steps=2, seg=6)
    for i in range(6):
        a = -0.9 + i * 0.36
        tube([(0.56, -0.10, top + 0.165), (0.56 + 0.10 * math.sin(a), -0.15, top + 0.115), (0.56 + 0.15 * math.sin(a), -0.155, top + 0.035)], 0.030, 'yellow', steps=3, seg=7, taper=lambda t: 0.45 + 0.75 * math.sin(math.pi * min(1, 0.1 + t * 0.85)))
    ball(0.026, 'wood', at=(0.56, -0.10, top + 0.175), detail=1)
    ball(0.070, 'crust', at=(0.76, -0.12, top + 0.065)); ball(0.062, 'green', at=(0.74, 0.02, top + 0.060))


def build():
    lathe([(0, -1.0), (0.94, -1.0), (0.98, -0.98), (0.98, -0.94), (0.93, -0.91), (0.91, -0.76), (0.97, -0.72), (0.97, -0.68), (0.93, -0.655), (0, -0.655)], 'blue', scale=(1, 0.54, 1), seg=72, power=2.8)
    for z in (-0.962, -0.700):
        lathe([(0.92, z - 0.026), (0.990, z - 0.026), (0.990, z + 0.026), (0.92, z + 0.026)], 'gold', scale=(1, 0.54, 1), seg=72, power=2.8)
    lathe([(0, -0.66), (0.92, -0.66), (0.91, -0.638), (0, -0.636)], 'stone', scale=(1, 0.54, 1), seg=72, power=2.8)
    label('PHILIPPINES', (0, -0.565, -0.832), 0.64, 0.100, 'red', size=0.140, width=1.06)
    for s in (-1, 1):
        plate(star(0.052), 0.03, 'yellow', at=(s * 0.775, -0.485, -0.832), rot=(0, 0, s * 0.32), bevel=0.006)
    words('MABUHAY', 0.150, 0.04, 'yellow', at=(0, 0.510, -0.832), rot=(0, 0, math.pi), spacing=1.1)
    start = set(bpy.context.scene.objects)
    jeepney(); luggage()
    group([o for o in bpy.context.scene.objects if o not in start], at=(0.02, -0.05, -0.036), rot=(0, 0, 0.10), scale=0.94)
    palm((0.74, 0.34, -0.65), 1.42, 0.10); palm((0.52, 0.40, -0.65), 1.12, -0.10)


if __name__ == '__main__':
    run(build, fit=1.96, lift=0.0)

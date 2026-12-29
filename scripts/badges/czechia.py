"""Czechia: the astronomical clock of Prague below two gothic spires, and a warm trdelnik."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

Z = 0.0  # the clock is built around the origin and then put in place
F = -0.10  # its face


def spire(x, y, z, s):
    box((0.27 * s, 0.27 * s, 0.50 * s), 'stone', at=(x, y, z + 0.25 * s))
    for k in (-1, 1):
        box((0.29 * s, 0.29 * s, 0.03 * s), 'gold', at=(x, y, z + (0.25 + k * 0.235) * s))
        plate([(-0.045 * s, -0.09 * s), (0.045 * s, -0.09 * s), (0.045 * s, 0.04 * s), (0, 0.10 * s), (-0.045 * s, 0.04 * s)], 0.02, 'black', at=(x, y + k * 0.137 * s, z + 0.27 * s), bevel=0.004)
    lathe([(0.185 * s, 0), (0.165 * s, 0.03 * s), (0.085 * s, 0.24 * s), (0.030 * s, 0.50 * s), (0, 0.52 * s)], 'navy', at=(x, y, z + 0.49 * s), seg=8, rot=(0, 0, math.pi / 8), smooth=30)
    rod(0.010 * s, 0.14 * s, 'gold', at=(x, y, z + 1.05 * s), seg=6)
    ball(0.030 * s, 'gold', at=(x, y, z + 1.03 * s)); plate(star(0.040 * s), 0.02, 'gold', at=(x, y, z + 1.14 * s), bevel=0.004)
    for a in range(4):
        t = TAU * a / 4 + TAU / 8
        px, py = x + 0.155 * s * math.cos(t), y + 0.155 * s * math.sin(t)
        lathe([(0.042 * s, 0), (0.030 * s, 0.05 * s), (0, 0.26 * s)], 'navy', at=(px, py, z + 0.50 * s), seg=8)
        rod(0.040 * s, 0.10 * s, 'stone', at=(px, py, z + 0.46 * s), seg=8)
        ball(0.016 * s, 'gold', at=(px, py, z + 0.765 * s), detail=1)


def sector(r, a0, a1, r1=0.0):
    n = 28
    out = [(r * math.cos(a0 + (a1 - a0) * i / n), r * math.sin(a0 + (a1 - a0) * i / n)) for i in range(n + 1)]
    return out + ([(r1 * math.cos(a1 + (a0 - a1) * i / n), r1 * math.sin(a1 + (a0 - a1) * i / n)) for i in range(n + 1)] if r1 else [])


def dial():
    disc(0.545, 0.06, 'gold', at=(0, F + 0.005, Z), seg=64)
    disc(0.515, 0.05, 'black', at=(0, F - 0.018, Z), seg=64)
    # the 24 hours of old
    for i in range(24):
        a = math.pi / 2 - TAU * i / 24
        n = ('XII', 'I', 'II', 'III', 'IV', 'V', 'VI', 'VII', 'VIII', 'IX', 'X', 'XI')[i % 12]
        words(n, 0.062, 0.016, 'gold', at=(0.462 * math.cos(a), F - 0.050, Z + 0.462 * math.sin(a)), rot=(0, math.pi / 2 - a, 0), bevel=0.0015)
    hoop(0.408, 0.013, 'gold', at=(0, F - 0.045, Z), n=56, seg=6)
    # day, dawn and night
    disc(0.400, 0.04, 'blue', at=(0, F - 0.030, Z), seg=56)
    plate(sector(0.398, math.pi * 1.10, math.pi * 1.90), 0.035, 'orange', at=(0, F - 0.040, Z), bevel=0.003)
    plate(sector(0.396, math.pi * 1.22, math.pi * 1.78), 0.035, 'black', at=(0, F - 0.050, Z), bevel=0.003)
    disc(0.135, 0.04, 'sky', at=(0, F - 0.050, Z), seg=36)
    rnd = random.Random(4)
    for i in range(6):
        plate(star(0.018), 0.012, 'white', at=(rnd.uniform(-0.15, 0.15), F - 0.070, Z - rnd.uniform(0.24, 0.35)), bevel=0.002, res=1)
    for r, x, z, a0, a1 in ((0.40, 0.33, 0.27, 2.75, 4.65), (0.40, -0.33, 0.27, -1.50, 0.40), (0.30, 0, 0.36, 3.6, 5.8), (0.60, 0, 0.60, 4.05, 5.37)):
        pts = [(x + r * math.cos(a0 + (a1 - a0) * i / 14), z + r * math.sin(a0 + (a1 - a0) * i / 14)) for i in range(15)]
        pts = [(u, 0, v) for u, v in pts if math.hypot(u, v) < 0.392]
        if len(pts) > 2:
            tube(pts, 0.007, 'gold', at=(0, F - 0.068, Z), steps=1, seg=5)
    # the ring of the zodiac sits off the centre
    cx, cz = 0.075, 0.095
    ring = oval(0.262, 0.262, 48)
    plate(ring, 0.030, 'navy', at=(cx, F - 0.085, Z + cz), bevel=0.005, holes=(oval(0.190, 0.190, 40),))
    for r in (0.262, 0.190):
        hoop(r, 0.010, 'gold', at=(cx, F - 0.095, Z + cz), n=44, seg=6)
    for i in range(12):
        a = TAU * i / 12 + 0.1
        at = (cx + 0.226 * math.cos(a), F - 0.104, Z + cz + 0.226 * math.sin(a))
        (plate(star(0.024, 0.45, 4 + i % 3), 0.014, 'gold', at=at, bevel=0.002, res=1) if i % 2 else ball(0.018, 'gold', at=at, scale=(1, 0.5, 1), detail=1))
        b = a + TAU / 24
        box((0.006, 0.014, 0.070), 'gold', at=(cx + 0.226 * math.cos(b), F - 0.103, Z + cz + 0.226 * math.sin(b)), rot=(0, math.pi / 2 - b, 0))
    # hands: a golden hand, the sun, the moon
    for a, l, end in ((2.45, 0.375, 'hand'), (2.45, -0.23, None), (0.95, 0.345, 'sun'), (4.35, 0.300, 'moon')):
        d = (math.cos(a), math.sin(a))
        tube([(0, F - 0.125, Z), (d[0] * l, F - 0.125, Z + d[1] * l)], 0.011, 'gold', steps=1, seg=6)
        at = (d[0] * l, F - 0.130, Z + d[1] * l)
        if end == 'sun':
            plate(star(0.070, 0.60, 12), 0.022, 'yellow', at=at, bevel=0.004); ball(0.038, 'yellow', at=(at[0], at[1] - 0.008, at[2]), scale=(1, 0.6, 1))
        elif end == 'moon':
            ball(0.044, 'silver', at=at, scale=(1, 0.7, 1)); ball(0.044, 'black', at=(at[0] + 0.012, at[1] + 0.003, at[2]), scale=(1, 0.7, 1))
        elif end == 'hand':
            ball(0.028, 'gold', at=at, scale=(1, 0.6, 1))
            for k in (-0.35, 0, 0.35):
                leaf(0.062, 0.018, 'gold', at, a + k, detail=1)
    ball(0.034, 'red', at=(0, F - 0.135, Z), scale=(1, 0.7, 1))


def dial_parts():
    before = set(bpy.context.scene.objects)
    dial()
    return [o for o in bpy.context.scene.objects if o not in before]


def figure(x, z, robe, head='white', y=-0.18):
    lathe([(0.055, 0), (0.050, 0.06), (0.036, 0.13), (0.044, 0.165), (0.018, 0.195), (0, 0.20)], robe, at=(x, y, z), seg=14, smooth=60)
    ball(0.032, head, at=(x, y - 0.004, z + 0.222), detail=2)
    ball(0.036, 'gold', at=(x, y + 0.004, z + 0.240), scale=(1, 1, 0.6), detail=1)
    box((0.14, 0.13, 0.03), 'gold', at=(x, y + 0.02, z - 0.012))
    lathe([(0.012, -0.10), (0.055, -0.025), (0, -0.024)], 'stone', at=(x, y + 0.02, z), seg=10)


def trdelnik(at, turn, scale):
    p = [rod(0.022, 0.86, 'wood', rot=(0, math.pi / 2, 0), seg=10)]
    turns, line = 9, []
    for i in range(turns * 12 + 1):
        a = TAU * i / 12
        line.append((-0.27 + 0.54 * i / (turns * 12), 0.098 * math.cos(a), 0.098 * math.sin(a)))
    p.append(tube(line, 0.041, 'crust', steps=1, seg=8))
    p.append(rod(0.118, 0.55, 'crust', rot=(0, math.pi / 2, 0), seg=16))
    rnd = random.Random(5)
    for i in range(90):  # sugar and nuts
        a, x = rnd.uniform(0, TAU), rnd.uniform(-0.27, 0.27)
        p.append(ball(rnd.uniform(0.010, 0.016), ('white', 'white', 'dough')[i % 3], at=(x, 0.137 * math.cos(a), 0.137 * math.sin(a)), detail=1))
    return group(p, at=at, rot=(0, 0, turn), scale=scale)


def build():
    lathe([(0, -1.0), (0.80, -1.0), (0.84, -0.98), (0.84, -0.94), (0.79, -0.91), (0.77, -0.79), (0.83, -0.75), (0.83, -0.71), (0.79, -0.69), (0, -0.69)], 'blue', scale=(1, 0.60, 1), seg=64, power=2.6)
    for z in (-0.962, -0.730):
        lathe([(0.78, z - 0.026), (0.848, z - 0.026), (0.848, z + 0.026), (0.78, z + 0.026)], 'gold', scale=(1, 0.60, 1), seg=64, power=2.6)
    label('CZECHIA', (0, -0.515, -0.846), 0.50, 0.100, 'red', size=0.148, width=0.80)
    # the house of the clock
    house = [(-0.70, -0.69), (0.70, -0.69), (0.70, 0.78), (0.38, 0.78), (0, 1.14), (-0.38, 0.78), (-0.70, 0.78)]
    plate(house, 0.36, 'stone', at=(0, 0.11, 0), bevel=0.014)
    for s in (-1, 1):
        for y in (-0.08, 0.30):
            tube([(s * 0.39, y, 0.79), (0, y, 1.16)], 0.028, 'gold', steps=1, seg=8)
            for i in range(4):
                ball(0.026, 'gold', at=(s * (0.325 - i * 0.080), y, 0.880 + i * 0.076), detail=1)
        rod(0.055, 1.56, 'stone', at=(s * 0.71, -0.08, 0.09), seg=8)
        for z in (-0.66, -0.35, 0.42, 0.86):
            rod(0.072, 0.035, 'gold', at=(s * 0.71, -0.08, z), seg=8)
        lathe([(0.070, 0), (0.045, 0.06), (0, 0.24)], 'navy', at=(s * 0.71, -0.08, 0.875), seg=8)
        ball(0.022, 'gold', at=(s * 0.71, -0.08, 1.120), detail=1)
        spire(s * 0.42, 0.20, 0.72, 0.70)
    box((1.30, 0.05, 0.04), 'gold', at=(0, -0.085, 0.690))
    group(dial_parts(), at=(0, 0.03, 0.005), scale=1.22)
    # the windows of the apostles, and the rooster above them
    for s in (-1, 1):
        plate([(-0.085, -0.10), (0.085, -0.10), (0.085, 0.03), (0, 0.11), (-0.085, 0.03)], 0.03, 'sky', at=(s * 0.135, -0.080, 0.820), bevel=0.004)
        tube([(s * 0.135 + x, -0.095, 0.820 + z) for x, z in ((-0.088, -0.10), (-0.088, 0.03), (0, 0.115), (0.088, 0.03), (0.088, -0.10))], 0.013, 'gold', closed=True, steps=1, seg=6)
        ball(0.030, 'gold', at=(s * 0.135, -0.100, 0.810), scale=(1, 0.6, 1)); ball(0.050, 'red', at=(s * 0.135, -0.095, 0.745), scale=(1, 0.5, 0.9))
    r = [ball(0.050, 'gold', scale=(1.2, 0.7, 1)), ball(0.030, 'gold', at=(-0.050, 0, 0.055)), rod(0.011, 0.03, 'orange', at=(-0.085, 0, 0.055), rot=(0, -math.pi / 2, 0), seg=6, top=0.001)]
    r += [leaf(0.095, 0.030, 'gold', (0.03, 0, 0.0), a, detail=1) for a in (0.5, 0.95, 1.4)] + [ball(0.014, 'red', at=(-0.050 + i * 0.012, 0, 0.088), detail=1) for i in range(3)]
    group(r, at=(0, -0.105, 0.985), scale=0.95)
    for x, z, m, h in ((-0.71, 0.47, 'red', 'white'), (0.71, 0.47, 'black', 'white')):
        figure(x, z, m, h)
    trdelnik((0.22, -0.370, -0.580), 0.22, 0.80)
    # behind: the flag
    plate(oval(0.42, 0.28, 40, 6), 0.03, 'gold', at=(0, 0.300, 0.05), bevel=0.008)
    plate([(-0.39, 0), (0.39, 0), (0.39, 0.25), (-0.39, 0.25)], 0.03, 'white', at=(0, 0.312, 0.05), bevel=0.004)
    plate([(-0.39, -0.25), (0.39, -0.25), (0.39, 0), (-0.39, 0)], 0.03, 'red', at=(0, 0.312, 0.05), bevel=0.004)
    plate([(0.39, -0.25), (0.39, 0.25), (0, 0)], 0.03, 'blue', at=(0, 0.322, 0.05), bevel=0.004)
    words('AHOJ', 0.200, 0.04, 'gold', at=(0, 0.302, -0.42), rot=(0, 0, math.pi), spacing=1.1)


if __name__ == '__main__':
    run(build, fit=1.92, lift=0.02)

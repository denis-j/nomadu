"""United Kingdom: a twelve-sided pound in two metals, with Big Ben, a red bus and a phone box breaking out of it."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *


def rim():
    p = [(0.70, -0.075), (0.97, -0.075), (1.0, -0.055), (1.0, 0.055), (0.97, 0.075), (0.93, 0.075), (0.915, 0.050), (0.735, 0.050), (0.72, 0.075), (0.70, 0.075)]
    bm, seg = bmesh.new(), 12
    # straight sides: twelve corners outside, a true circle inside
    rings, n = [], 72
    for r, z in p:
        ring = []
        for i in range(n):
            a = TAU * i / n
            k = 1.0
            if r > 0.9:
                k = math.cos(math.pi / seg) / math.cos((a + math.pi / seg) % (TAU / seg) - math.pi / seg)
                k = k * 1.018
            ring.append(bm.verts.new((r * k * math.cos(a), -z, r * k * math.sin(a))))
        rings.append(ring)
    for a, b in zip(rings, rings[1:] + rings[:1]):
        for j in range(n):
            bm.faces.new((a[j], a[(j + 1) % n], b[(j + 1) % n], b[j]))
    add(bm, 'gold', smooth=30)


def flag():
    disc(0.715, 0.09, 'navy', edge=0.004, seg=64)
    for a in (math.radians(31), -math.radians(31)):
        box((1.40, 0.030, 0.150), 'white', at=(0, -0.045, 0), rot=(0, a, 0))
        box((1.40, 0.030, 0.052), 'red', at=(0, -0.054, 0), rot=(0, a, 0))
    for l, w, y, mat in ((1.41, 0.30, -0.056, 'white'), (1.41, 0.180, -0.070, 'red')):
        box((l, 0.030, w), mat, at=(0, y, 0))
        box((w, 0.030, l), mat, at=(0, y, 0))


def big_ben(at, scale):
    p, w = [], 0.27
    p.append(box((w + 0.07, w + 0.07, 0.10), 'stone', at=(0, 0, 0.05)))
    p.append(box((w, w, 0.95), 'stone', at=(0, 0, 0.55)))
    for side in range(4):
        turn, yaw = Matrix.Rotation(side * math.pi / 2, 3, 'Z'), (0, 0, side * math.pi / 2)
        put = lambda x, y, z: turn @ Vector((x, y, z))
        for x in (-0.085, -0.028, 0.028, 0.085):
            for z in (0.22, 0.40, 0.58, 0.76):
                p.append(box((0.026, 0.014, 0.135), 'bronze', at=put(x, -w / 2 - 0.001, z), rot=yaw))
        for z in (0.12, 0.305, 0.49, 0.67, 0.85):
            p.append(box((w + 0.025, 0.02, 0.020), 'gold', at=put(0, -w / 2, z), rot=yaw))
        p.append(box((w + 0.04, 0.05, 0.30), 'stone', at=put(0, -w / 2 + 0.005, 1.02), rot=yaw))
        p.append(box((w + 0.005, 0.03, 0.265), 'gold', at=put(0, -w / 2 - 0.012, 1.02), rot=yaw))
        p.append(lathe([(0, 0), (0.122, 0), (0.122, 0.016), (0, 0.016)], 'white', at=put(0, -w / 2 - 0.026, 1.02), rot=(math.pi / 2, 0, side * math.pi / 2), seg=28))
        if side in (0, 1, 3):
            p.append(hoop(0.122, 0.010, 'navy', at=put(0, -w / 2 - 0.042, 1.02), rot=yaw, n=24, seg=5))
            for i in range(12):
                a = TAU * i / 12
                p.append(box((0.008, 0.008, 0.026), 'navy', at=put(math.cos(a) * 0.096, -w / 2 - 0.044, 1.02 + math.sin(a) * 0.096), rot=(0, math.pi / 2 - a, side * math.pi / 2)))
            for a, l in ((2.1, 0.062), (0.55, 0.092)):
                p.append(box((0.014, 0.010, l), 'navy', at=put(math.cos(a) * l / 2, -w / 2 - 0.047, 1.02 + math.sin(a) * l / 2), rot=(0, math.pi / 2 - a, side * math.pi / 2)))
        for x in (-0.09, 0, 0.09):
            p.append(plate([(-0.030, 0), (0.030, 0), (0.030, 0.055), (0, 0.085), (-0.030, 0.055)], 0.02, 'bronze', at=put(x, -w / 2 + 0.005, 1.205), rot=yaw, bevel=0.003, res=1))
    p.append(box((w + 0.075, w + 0.075, 0.030), 'gold', at=(0, 0, 1.185)))
    p.append(box((w - 0.01, w - 0.01, 0.11), 'stone', at=(0, 0, 1.245)))
    p.append(box((w + 0.05, w + 0.05, 0.022), 'gold', at=(0, 0, 1.305)))
    p.append(box((w + 0.03, w + 0.03, 0.15), 'navy', at=(0, 0, 1.39), taper=0.60))
    p.append(box((0.165, 0.165, 0.055), 'gold', at=(0, 0, 1.485)))
    p.append(box((0.175, 0.175, 0.24), 'navy', at=(0, 0, 1.63), taper=0.05))
    p.append(ball(0.020, 'gold', at=(0, 0, 1.765), detail=1)); p.append(rod(0.007, 0.11, 'gold', at=(0, 0, 1.81), seg=6))
    for x in (-1, 1):
        for y in (-1, 1):
            p.append(rod(0.022, 0.16, 'gold', at=(x * 0.150, y * 0.150, 1.27), seg=8, top=0.003))
    group(p, at=at, scale=scale)


def phone_box(at, scale, rot):
    p = [box((0.30, 0.30, 0.035), 'black', at=(0, 0, 0.018)), box((0.27, 0.27, 0.60), 'red', at=(0, 0, 0.33)), box((0.31, 0.31, 0.035), 'red', at=(0, 0, 0.625)),
         box((0.27, 0.27, 0.075), 'red', at=(0, 0, 0.675)), ball(0.165, 'red', at=(0, 0, 0.70), scale=(0.95, 0.95, 0.42))]
    for side in (0, 1, 3):
        turn, yaw = Matrix.Rotation(side * math.pi / 2, 3, 'Z'), (0, 0, side * math.pi / 2)
        p.append(box((0.19, 0.012, 0.42), 'silver', at=turn @ Vector((0, -0.133, 0.345)), rot=yaw))
        for z in range(7):
            p.append(box((0.20, 0.020, 0.012), 'red', at=turn @ Vector((0, -0.137, 0.165 + z * 0.060)), rot=yaw))
        for x in (-0.055, 0.055):
            p.append(box((0.012, 0.020, 0.42), 'red', at=turn @ Vector((x, -0.137, 0.345)), rot=yaw))
        p.append(box((0.21, 0.02, 0.045), 'white', at=turn @ Vector((0, -0.135, 0.677)), rot=yaw))
        p.append(box((0.15, 0.02, 0.012), 'black', at=turn @ Vector((0, -0.140, 0.677)), rot=yaw))
    group(p, at=at, rot=(0, 0, rot), scale=scale)


def bus(at, scale, rot):
    p = [plate(oval(0.36, 0.235, 32, 7), 0.25, 'red', at=(0, 0, 0.30), bevel=0.030)]
    for y in (-0.127, 0.127):
        for z, h in ((0.405, 0.095), (0.225, 0.100)):
            p.append(box((0.62, 0.012, h), 'black', at=(0, y, z)))
            for i in range(6):
                p.append(box((0.018, 0.018, h), 'red', at=(-0.26 + i * 0.104, y, z)))
        p.append(box((0.70, 0.012, 0.030), 'gold', at=(0, y, 0.315)))
        for x in (-0.20, 0.20):
            p.append(lathe([(0, -0.03), (0.070, -0.03), (0.070, 0.03), (0, 0.03)], 'black', at=(x, y * 0.92, 0.075), rot=FACE, seg=18))
            p.append(lathe([(0, -0.038), (0.034, -0.038), (0.034, 0.038), (0, 0.038)], 'silver', at=(x, y * 0.92, 0.075), rot=FACE, seg=12))
    for z, h in ((0.405, 0.095), (0.225, 0.10)):
        p.append(box((0.012, 0.19, h), 'black', at=(-0.358, 0, z)))
    for y in (-0.08, 0.08):
        p.append(ball(0.022, 'yellow', at=(-0.362, y, 0.125), detail=1))
    group(p, at=at, rot=(0, 0, rot), scale=scale)


def rose():
    y = 0.05
    for n, r, k, mat in ((5, 0.33, 0.24, 'red'), (5, 0.17, 0.145, 'white')):
        for i in range(n):
            a = TAU * i / n + math.pi / 2
            ball(k, mat, at=(r * math.cos(a), y + (0.03 if n == 5 and mat == 'white' else 0.01), r * math.sin(a)), scale=(1.1, 0.35, 0.85), rot=(0, math.pi / 2 - a, 0))
            if mat == 'red':
                b = a + math.pi / 5
                leaf(0.17, 0.12, 'green', (0.40 * math.cos(b), y + 0.01, 0.40 * math.sin(b)), b)
    ball(0.075, 'gold', at=(0, y + 0.07, 0), scale=(1, 0.6, 1))


def build():
    rim(); flag(); rose()
    arc_words('UNITED KINGDOM', 0.826, 0.142, 0.05, 'navy', -0.060, middle=-math.pi / 2, spread=1.12)
    for i in range(23):
        a = math.radians(-6 + i * 192 / 22)
        if abs(a - math.pi / 2) > 0.17:
            ball(0.024, 'silver', at=(0.826 * math.cos(a), -0.055, 0.826 * math.sin(a)), detail=1)
    # the ground they stand on
    lathe([(0, -0.03), (0.51, -0.03), (0.53, 0), (0.51, 0.03), (0, 0.03)], 'bronze', at=(0, -0.235, -0.505), scale=(1, 0.34, 1), seg=40)
    big_ben(at=(0.0, -0.17, -0.48), scale=0.88)
    phone_box(at=(-0.355, -0.24, -0.475), scale=0.74, rot=0.18)
    bus(at=(0.325, -0.27, -0.475), scale=0.70, rot=0.22)


if __name__ == '__main__':
    run(build, fit=1.98, lift=0.0)

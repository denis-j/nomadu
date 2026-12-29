"""Morocco: a city gate with a horseshoe arch, coloured tiles and a lantern."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

CZ, R, FOOT = 0.02, 0.36, -0.72  # the arch: its middle, its radius, the ground


def arch(k=1.0, foot=FOOT, n=22):
    """A horseshoe: the circle closes in again below its middle."""
    r, low = R * k, 0.62
    pts = [(r * math.cos(a), CZ + r * math.sin(a) * 1.08) for a in (-low + (math.pi + 2 * low) * i / n for i in range(n + 1))]
    x = r * math.cos(low)
    return [(x, foot)] + pts + [(-x, foot)]


def zellige(x, z, r, y, colors):
    """An eight pointed star with petals around it."""
    plate(star(r, 0.62, 8), 0.024, colors[0], at=(x, y, z), bevel=0.005, res=1)
    plate(star(r * 0.55, 0.62, 8, math.pi / 8), 0.024, colors[1], at=(x, y + (0.012 if y > 0 else -0.012), z), bevel=0.004, res=1)
    ball(r * 0.18, 'gold', at=(x, y + (0.026 if y > 0 else -0.026), z), detail=1)


def lantern(at, scale):
    p = [hoop(0.045, 0.010, 'gold', at=(0, 0, 0.40), n=14, seg=5)]
    p.append(lathe([(0.0, 0.37), (0.022, 0.35), (0.030, 0.30), (0.10, 0.235), (0.145, 0.205), (0.150, 0.185), (0.125, 0.180)], 'gold', seg=8, smooth=25))
    p.append(lathe([(0.118, 0.18), (0.135, 0.08), (0.118, -0.06), (0.0, -0.06)], 'yellow', seg=8, smooth=25))
    for i in range(8):
        a = TAU * i / 8
        c = lambda r, z: (r * math.cos(a), r * math.sin(a), z)
        p.append(tube([c(0.124, 0.185), c(0.142, 0.08), c(0.124, -0.065)], 0.011, 'gold', steps=2, seg=5))
        b = a + TAU / 16
        for z, r in ((0.12, 0.028), (0.0, 0.026)):
            p.append(ball(r, ('red', 'teal')[i % 2], at=(0.124 * math.cos(b), 0.124 * math.sin(b), z), scale=(0.8, 0.8, 1.35), detail=1))
    for z, r in ((0.062, 0.143), (-0.062, 0.127), (0.182, 0.130)):
        p.append(lathe([(r - 0.010, -0.010), (r + 0.006, 0), (r - 0.010, 0.010)], 'gold', at=(0, 0, z), seg=8, smooth=25))
    p.append(lathe([(0.122, -0.065), (0.080, -0.11), (0.030, -0.135), (0.022, -0.165), (0, -0.19)], 'gold', seg=8, smooth=25))
    group(p, at=at, scale=scale)


def tower(at, scale):
    """The minaret behind the gate."""
    p, w = [], 0.40
    p.append(box((w, w, 1.32), 'copper', at=(0, 0, 0.66)))
    for side in range(4):
        t, yaw = Matrix.Rotation(side * math.pi / 2, 3, 'Z'), (0, 0, side * math.pi / 2)
        for z in (0.80, 1.05):
            for x in (-0.09, 0.09):
                p.append(plate([(x + 0.055 * math.cos(a), 0.06 + 0.055 * math.sin(a)) for a in (math.pi * i / 8 for i in range(9))] + [(x - 0.055, -0.05), (x + 0.055, -0.05)], 0.03, 'black', at=t @ Vector((0, -w / 2, z)), rot=yaw, bevel=0.003, res=1))
                p.append(tube([t @ Vector((x + 0.068 * math.cos(a), -w / 2 - 0.010, z + 0.06 + 0.068 * math.sin(a))) for a in (math.pi * i / 6 for i in range(7))], 0.010, 'gold', steps=1, seg=5))
        p.append(box((w + 0.012, 0.03, 0.085), 'teal', at=t @ Vector((0, -w / 2 + 0.004, 1.235)), rot=yaw))
        for i in range(5):
            p.append(plate([(0, 0.034), (0.034, 0), (0, -0.034), (-0.034, 0)], 0.02, 'white', at=t @ Vector((-0.16 + i * 0.08, -w / 2 - 0.014, 1.235)), rot=yaw, bevel=0.003, res=1))
            p.append(plate([(-0.030, 0), (0.030, 0), (0.030, 0.045), (0, 0.085), (-0.030, 0.045)], 0.05, 'copper', at=t @ Vector((-0.165 + i * 0.0825, -w / 2 + 0.03, 1.32)), rot=yaw, bevel=0.004, res=1))
    p.append(box((0.21, 0.21, 0.26), 'copper', at=(0, 0, 1.44)))
    p.append(box((0.24, 0.24, 0.035), 'teal', at=(0, 0, 1.56)))
    p.append(ball(0.105, 'green', at=(0, 0, 1.585), scale=(1, 1, 1.15), detail=2))
    for z, r in ((1.72, 0.034), (1.775, 0.026), (1.82, 0.018)):
        p.append(ball(r, 'gold', at=(0, 0, z), detail=1))
    p.append(rod(0.007, 0.22, 'gold', at=(0, 0, 1.78), seg=6))
    group(p, at=at, scale=scale)


def orange_tree(x, y, z, s):
    lathe([(0.055, 0), (0.095, 0.10), (0.105, 0.12), (0.085, 0.125), (0, 0.12)], 'blue', at=(x, y, z), scale=(s, s, s), seg=16)
    for i in range(8):
        a = TAU * i / 8
        ball(0.016 * s, 'gold', at=(x + math.cos(a) * 0.086 * s, y + math.sin(a) * 0.086 * s, z + 0.068 * s), detail=1)
    rod(0.016 * s, 0.20 * s, 'wood', at=(x, y, z + 0.21 * s), seg=6)
    ball(0.125 * s, 'green', at=(x, y, z + 0.38 * s), detail=2)
    rnd = random.Random(int(x * 100))
    for i in range(34):
        v = Vector((rnd.uniform(-1, 1), rnd.uniform(-1, 1), rnd.uniform(-1, 1))).normalized()
        ball((0.036 if i % 4 else 0.034) * s, 'orange' if i % 4 == 0 else 'green', at=Vector((x, y, z + 0.38 * s)) + v * 0.122 * s, detail=1)


def build():
    wall = [(-0.80, FOOT), (0.80, FOOT), (0.80, 0.66), (-0.80, 0.66)]
    plate(wall, 0.34, 'copper', holes=[arch()], bevel=0.012)
    for y in (-0.185, 0.185):
        s = -1 if y < 0 else 1
        plate([(-0.66, FOOT), (0.66, FOOT), (0.66, 0.56), (-0.66, 0.56)], 0.03, 'blue', at=(0, y, 0), holes=[arch(1.06)], bevel=0.006)
        for k, w, mat in ((1.05, 0.022, 'gold'), (1.17, 0.015, 'white'), (1.36, 0.018, 'gold')):
            tube([(x, y + s * 0.018, z) for x, z in arch(k)], w, mat, steps=1, seg=6)
        for i in range(15):  # wedge stones around the arch
            a = -0.55 + (math.pi + 1.1) * (i + 0.5) / 15
            q = (R * 1.265 * math.cos(a), y + s * 0.018, CZ + R * 1.265 * 1.08 * math.sin(a))
            box((0.085, 0.024, 0.072), ('teal', 'white', 'yellow')[i % 3], at=q, rot=(0, -a, 0))
        for x in (-0.545, 0.545):
            for z, c in ((0.43, ('white', 'teal')), (0.0 - 0.36, ('yellow', 'red')), (-0.58, ('white', 'teal'))):
                zellige(x, z, 0.092, y + s * 0.022, c)
        zellige(0, 0.492, 0.055, y + s * 0.022, ('yellow', 'red'))
        for k, w in ((0.60, 0.016), (0.665, 0.022)):
            tube([(-k, y + s * 0.012, FOOT), (-k, y + s * 0.012, k * 0.40 + 0.31), (k, y + s * 0.012, k * 0.40 + 0.31), (k, y + s * 0.012, FOOT)], w * 0.8, 'gold', steps=1, seg=6)
    # the green roof and the battlements
    box((1.70, 0.50, 0.045), 'wood', at=(0, 0, 0.675))
    for i in range(17):
        x = -0.80 + i * 0.10
        for s in (-1, 1):
            tube([(x, s * 0.30, 0.690), (x, s * 0.17, 0.765), (x, 0.0, 0.835)], 0.047, 'green', steps=2, seg=8)
            ball(0.047, 'teal', at=(x, s * 0.300, 0.690), scale=(1, 0.5, 1), detail=1)
        box((0.045, 0.05, 0.05), 'gold', at=(x + 0.05 if i < 16 else x, -0.255, 0.635))
    tube([(-0.86, 0, 0.845), (0.86, 0, 0.845)], 0.035, 'gold', steps=1, seg=8)
    for s in (-1, 1):
        ball(0.055, 'gold', at=(s * 0.86, 0, 0.85))
        # side turrets
        box((0.24, 0.42, 1.36), 'copper', at=(s * 0.90, 0, -0.04))
        box((0.27, 0.45, 0.05), 'gold', at=(s * 0.90, 0, 0.62))
        for i in range(2):
            for y in (-0.16, 0, 0.16):
                plate([(-0.045, 0), (0.045, 0), (0.045, 0.07), (0, 0.13), (-0.045, 0.07)], 0.07, 'copper', at=(s * 0.90 - 0.062 + i * 0.124, y, 0.645), bevel=0.006, res=1)
        for y in (-0.215, 0.215):
            plate([(0.055 * math.cos(a), 0.10 + 0.055 * math.sin(a)) for a in (math.pi * i / 8 for i in range(9))] + [(-0.055, -0.10), (0.055, -0.10)], 0.03, 'teal', at=(s * 0.90, y, 0.30), bevel=0.004, res=1)
            zellige(s * 0.90, -0.05, 0.075, y * 1.02, ('blue', 'white'))
        # one wing of the door on each side, standing open
        leafdoor = [box((0.29, 0.045, 0.92), 'wood', at=(0, 0, 0.0))]
        for zz in range(5):
            for xx in range(3):
                leafdoor.append(ball(0.019, 'gold', at=(-0.09 + xx * 0.09, -0.028, -0.34 + zz * 0.17), detail=1))
        group(leafdoor, at=(s * 0.225, 0.235, -0.27), rot=(0, 0, -s * 0.95))
    lantern(at=(0, -0.08, 0.02), scale=0.80)
    tower(at=(0.63, 0.41, -0.72), scale=1.16)
    # steps, trees, the name
    for i, (w, d, z) in enumerate(((2.12, 1.10, -0.93), (2.02, 0.98, -0.84), (1.30, 0.66, -0.76))):
        box((w, d, 0.095), ('stone', 'white', 'stone')[i], at=(0, 0.02, z))
    for s in (-1, 1):
        orange_tree(s * 0.74, -0.355, -0.79, 1.12)
    plate(oval(0.52, 0.098, 36, 6), 0.06, 'gold', at=(0, -0.535, -0.885), bevel=0.014)
    plate(oval(0.49, 0.072, 36, 6), 0.05, 'blue', at=(0, -0.550, -0.885), bevel=0.006)
    words('MOROCCO', 0.145, 0.04, 'gold', at=(0, -0.577, -0.888), spacing=1.1, width=0.80)


if __name__ == '__main__':
    run(build, fit=1.86, lift=0.05)

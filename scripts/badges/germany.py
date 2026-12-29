"""Germany: a cuckoo clock from the Black Forest."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *


def fir(x, y, z, s):
    rod(0.022 * s, 0.10 * s, 'wood', at=(x, y, z + 0.05 * s), seg=8)
    for i, (r, h) in enumerate(((0.120, 0.17), (0.098, 0.15), (0.072, 0.13), (0.045, 0.11))):
        lathe([(0, 0.01), (r, 0), (r * 0.94, 0.018), (r * 0.42, h * 0.55), (0, h)], 'green', at=(x, y, z + (0.07 + i * 0.085) * s), scale=(s, s, s), seg=12)


def bird(at, scale, main='yellow'):
    p = [ball(0.085, main, at=(0, 0, 0), scale=(0.85, 1.25, 0.9)), ball(0.062, main, at=(0, -0.085, 0.072))]
    p.append(rod(0.022, 0.06, 'orange', at=(0, -0.158, 0.075), rot=(math.pi / 2, 0, 0), seg=8, top=0.002))
    for s in (-1, 1):
        p.append(ball(0.012, 'black', at=(s * 0.040, -0.128, 0.092), detail=1))
        p.append(ball(0.062, 'sky', at=(s * 0.070, 0.02, 0.015), scale=(0.35, 1.25, 0.75), rot=(0.3, 0, 0)))
    p.append(ball(0.050, 'sky', at=(0, 0.125, 0.01), scale=(0.8, 1.5, 0.35), rot=(-0.4, 0, 0)))
    group(p, at=at, scale=scale)


def leafy(points, side, y, mat='green'):
    line = smooth_line(points, 4)
    tube(points, 0.018, 'wood', steps=4, seg=6)
    for i in range(1, len(line) - 1, 2):
        d = line[i + 1] - line[i - 1]
        a = math.atan2(d.z, d.x)
        for s in (-1, 1):
            leaf(0.150, 0.092, mat if s * side > 0 else 'lime', (line[i].x, y - 0.02, line[i].z), a + s * 0.85, lean=0.25)


def build():
    body = [(-0.46, -0.34), (0.46, -0.34), (0.46, 0.30), (0, 0.74), (-0.46, 0.30)]
    plate(body, 0.46, 'wood', bevel=0.012)
    for z in (-0.26, -0.13, 0.0, 0.13, 0.26):  # planks
        for y in (-0.232, 0.232):
            box((0.90, 0.010, 0.010), 'black', at=(0, y, z))
    # the roof: rows of shingles, snow along the ridge
    for s in (-1, 1):
        slope = math.atan2(0.44, 0.46)
        for row in range(6):
            t = (row + 0.5) / 6
            x, z = s * (0.66 - 0.66 * t), 0.155 + 0.635 * t
            for i in range(6):
                yy = -0.30 + i * 0.12 + (0.03 if row % 2 else -0.03)
                box((0.150, 0.112, 0.030), ('wood', 'bronze')[(i + row) % 2], at=(x, yy, z + 0.02), rot=(0, s * slope, 0))
        plate([(0, 0.86), (s * 0.72, 0.175), (s * 0.72, 0.105), (0, 0.775)], 0.05, 'gold', at=(0, -0.375, 0), bevel=0.012)
        for i in range(6):
            t = (i + 0.7) / 6.6
            ball(0.030, 'red', at=(s * 0.72 * t, -0.405, 0.815 - 0.675 * t), scale=(1, 0.6, 1), detail=1)
        leafy([(s * 0.10, -0.33, 0.885), (s * 0.30, -0.34, 0.735), (s * 0.52, -0.34, 0.500), (s * 0.78, -0.34, 0.235)], s, -0.37)
        leafy([(s * 0.52, -0.22, 0.12), (s * 0.60, -0.24, -0.08), (s * 0.56, -0.24, -0.30), (s * 0.38, -0.24, -0.47)], -s, -0.27)
    tube([(0, -0.38, 0.845), (0, 0.0, 0.850), (0, 0.38, 0.845)], 0.045, 'white', steps=2, seg=8)
    bird((0, -0.20, 0.985), 1.35, 'gold')
    # the cuckoo at its door
    plate([(-0.105, 0), (0.105, 0), (0.105, 0.12), (0, 0.20), (-0.105, 0.12)], 0.05, 'black', at=(0, -0.235, 0.355), bevel=0.004)
    tube([(-0.115, -0.265, 0.345), (-0.115, -0.265, 0.475), (0, -0.265, 0.565), (0.115, -0.265, 0.475), (0.115, -0.265, 0.345)], 0.016, 'gold', steps=1, seg=6)
    for s in (-1, 1):
        box((0.012, 0.13, 0.165), 'red', at=(s * 0.128, -0.315, 0.425), rot=(0, 0, s * 0.35))
    box((0.18, 0.18, 0.022), 'gold', at=(0, -0.325, 0.340))
    bird((0, -0.345, 0.420), 0.92)
    # the face
    disc(0.285, 0.05, 'gold', at=(0, -0.250, 0.03))
    disc(0.255, 0.05, 'white', at=(0, -0.262, 0.03))
    disc(0.125, 0.03, 'red', at=(0, -0.283, 0.03))
    hoop(0.285, 0.022, 'gold', at=(0, -0.275, 0.03))
    for i in range(12):
        a = math.pi / 2 - TAU * i / 12
        at = (0.192 * math.cos(a), -0.292, 0.03 + 0.192 * math.sin(a))
        if i % 3 == 0:
            words({0: 'XII', 3: 'III', 6: 'VI', 9: 'IX'}[i], 0.092, 0.018, 'black', at=at, bevel=0.003)
        else:
            box((0.016, 0.016, 0.055), 'black', at=at, rot=(0, math.pi / 2 - a, 0))
    for turn, l, w in ((math.pi * 0.80, 0.145, 0.036), (math.pi * 0.31, 0.205, 0.028)):
        plate([(-w / 2, -0.03), (w / 2, -0.03), (w * 0.35, l * 0.62), (w, l * 0.70), (0, l), (-w, l * 0.70), (-w * 0.35, l * 0.62)], 0.014, 'gold', at=(0, -0.312, 0.03), rot=(0, math.pi / 2 - turn, 0), bevel=0.003)
    ball(0.028, 'gold', at=(0, -0.322, 0.03), scale=(1, 0.6, 1))
    # the balcony with the name and geraniums
    box((1.12, 0.30, 0.045), 'wood', at=(0, -0.33, -0.345))
    plate(oval(0.50, 0.082, 36, 5), 0.05, 'gold', at=(0, -0.475, -0.265), bevel=0.014)
    plate(oval(0.47, 0.058, 36, 5), 0.05, 'black', at=(0, -0.490, -0.265), bevel=0.006)
    words('GERMANY', 0.118, 0.035, 'gold', at=(0, -0.517, -0.267), spacing=1.1, width=0.72, bevel=0.005)
    rnd = random.Random(4)
    for i in range(17):
        x = -0.50 + i / 16
        ball(0.036, ('red', 'pink', 'red')[i % 3], at=(x, -0.43 + rnd.uniform(-0.02, 0.02), -0.170 + rnd.uniform(-0.015, 0.02)), detail=1)
        ball(0.034, 'green', at=(x + 0.02, -0.42, -0.205), detail=1)
    for s in (-1, 1):
        fir(s * 0.485, -0.35, -0.325, 0.92)
    # pendulum and the two pine cones
    rod(0.011, 0.36, 'gold', at=(0.0, -0.10, -0.52), seg=6)
    plate([(0.0066 * 16 * math.sin(a) ** 3, 0.0066 * (13 * math.cos(a) - 5 * math.cos(2 * a) - 2 * math.cos(3 * a) - math.cos(4 * a))) for a in (TAU * i / 28 for i in range(28))], 0.05, 'red', at=(0, -0.11, -0.745), bevel=0.018)
    hoop(0.140, 0.020, 'gold', at=(0, -0.10, -0.745), n=32)
    for s, end in ((-1, -0.66), (1, -0.80)):
        x = s * 0.27
        n = 9 if s < 0 else 13
        for i in range(n):
            hoop(0.018, 0.007, 'gold', at=(x, -0.10, -0.375 - i * 0.030), rot=(0, 0, math.pi / 2 * (i % 2)), n=8, seg=4)
        z = -0.375 - n * 0.030
        ball(0.075, 'bronze', at=(x, -0.10, z - 0.125), scale=(0.9, 0.9, 1.75), detail=2)
        for row in range(7):
            t = (row + 0.5) / 7
            r = 0.076 * math.sin(math.pi * (0.10 + 0.82 * t)) ** 0.7
            for j in range(9):
                a = TAU * (j + 0.5 * (row % 2)) / 9
                ball(0.030, 'copper', at=(x + r * math.cos(a), -0.10 + r * math.sin(a), z - 0.015 - 0.235 * t), scale=(0.9, 0.55, 0.9), rot=(0, 0, a + math.pi / 2), detail=1)
    # behind: the colours of the flag
    for i, mat in enumerate(('black', 'red', 'gold')):
        box((0.42, 0.03, 0.09), mat, at=(0, 0.240, 0.13 - i * 0.092))
    box((0.47, 0.02, 0.33), 'gold', at=(0, 0.234, 0.038))


if __name__ == '__main__':
    run(build, fit=1.92, lift=0.0)

"""Egypt: a pharaoh's golden mask."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *


def ease(points, z):
    for (z0, a), (z1, b) in zip(points, points[1:]):
        if z1 <= z <= z0:
            t = (z0 - z) / (z0 - z1)
            t = t * t * (3 - 2 * t)
            return a + (b - a) * t
    return points[-1][1]


WIDTH = ((1.00, 0.02), (0.96, 0.17), (0.90, 0.30), (0.80, 0.41), (0.60, 0.52), (0.30, 0.66), (0.0, 0.78), (-0.20, 0.79), (-0.45, 0.60), (-0.62, 0.52))
DEPTH = ((1.00, 0.02), (0.96, 0.14), (0.90, 0.25), (0.80, 0.33), (0.55, 0.38), (0.0, 0.33), (-0.62, 0.25))


def section(z, grow=1.0, n=44):
    w, d = ease(WIDTH, z) * grow, ease(DEPTH, z) * grow
    out = []
    for i in range(n):
        a = TAU * i / n
        c, s = math.cos(a), math.sin(a)
        x = w * math.copysign(abs(c) ** 0.85, c)
        out.append((x, 0.08 + d * math.copysign(abs(s) ** 0.9, s) * (0.82 if s < 0 else 1.0), z - 0.16 * (abs(x) / 0.8) ** 1.6))
    return out


def headcloth():
    n, top, low = 25, 1.0, -0.62
    h = (top - low) / n
    for i in range(n):
        z = top - i * h
        mat = 'navy' if i % 2 else 'gold'
        g = 0.985 if i % 2 else 1.0
        loft([section(z, g * 0.985), section(z - h * 0.25, g * 1.012), section(z - h * 0.75, g * 1.012), section(z - h, g * 0.985)], mat, smooth=60)
    # two lappets on the chest
    for s in (-1, 1):
        for i in range(13):
            z = -0.30 - i * 0.046
            x, y = s * (0.445 - 0.004 * i), -0.265 - 0.010 * min(i, 6)
            tube([(x - 0.100, y + 0.02, z), (x - 0.06, y, z), (x + 0.06, y, z), (x + 0.100, y + 0.02, z)], 0.025, 'navy' if i % 2 else 'gold', steps=2, seg=8, flat=1.7)
        box((0.225, 0.085, 0.035), 'gold', at=(s * 0.393, -0.318, -0.915))
    # the plait at the back
    for i in range(12):
        lathe([(0.105, 0), (0.12, 0.022), (0.105, 0.044)], 'gold' if i % 2 else 'navy', at=(0, 0.36 - 0.006 * i, -0.36 - i * 0.046), seg=16)


def face():
    skin = 'gold'
    ball(0.40, skin, at=(0, -0.10, 0.235), scale=(0.92, 0.84, 1.12), detail=4)
    ball(0.26, skin, at=(0, -0.21, 0.005), scale=(1.0, 0.80, 0.86), detail=3)
    ball(0.095, skin, at=(0, -0.395, -0.135), scale=(1.15, 0.75, 0.75), detail=2)
    for s in (-1, 1):
        ball(0.19, skin, at=(s * 0.150, -0.242, 0.120), scale=(1, 0.80, 1.05), detail=3)
        eye = (s * 0.158, -0.402, 0.292)
        turn = (0, 0, s * 0.42)
        almond = [(0.095 * math.cos(a), 0.041 * math.copysign(abs(math.sin(a)) ** 1.25, math.sin(a))) for a in (TAU * i / 24 for i in range(24))]
        plate([(x * 1.30, z * 1.50) for x, z in almond], 0.05, 'navy', at=(eye[0], eye[1] + 0.012, eye[2]), rot=turn, bevel=0.012)
        plate(almond, 0.05, 'white', at=(eye[0], eye[1] - 0.012, eye[2]), rot=turn, bevel=0.010)
        ball(0.043, 'black', at=(eye[0] - s * 0.004, eye[1] - 0.026, eye[2] + 0.004), scale=(1, 0.5, 0.95))
        ball(0.009, 'white', at=(eye[0] - 0.012, eye[1] - 0.050, eye[2] + 0.013), detail=1)
        tube([(s * 0.262, -0.375, 0.290), (s * 0.315, -0.315, 0.283), (s * 0.352, -0.225, 0.275)], 0.019, 'navy', seg=6, steps=4)
        tube([(s * 0.055, -0.448, 0.420), (s * 0.150, -0.436, 0.440), (s * 0.255, -0.375, 0.415), (s * 0.350, -0.235, 0.350)], 0.021, 'navy', seg=6, steps=5)
        # ears
        crest([(0, 0.11), (s * 0.075, 0.095), (s * 0.085, 0.0), (s * 0.040, -0.10), (0, -0.09)], 0.05, skin, (s * 0.365, -0.165, 0.235), 0.020)
        ball(0.022, 'navy', at=(s * 0.398, -0.200, 0.160), detail=1)
    # nose and mouth
    loft([[(0.030, -0.425, 0.360), (0.0, -0.462, 0.360), (-0.030, -0.425, 0.360), (0, -0.38, 0.360)],
          [(0.036, -0.435, 0.260), (0.0, -0.500, 0.260), (-0.036, -0.435, 0.260), (0, -0.38, 0.260)],
          [(0.060, -0.430, 0.155), (0.0, -0.548, 0.165), (-0.060, -0.430, 0.155), (0, -0.38, 0.150)],
          [(0.045, -0.420, 0.130), (0.0, -0.500, 0.128), (-0.045, -0.420, 0.130), (0, -0.38, 0.130)]], skin, smooth=120)
    for s in (-1, 1):
        ball(0.030, skin, at=(s * 0.050, -0.450, 0.152), scale=(1, 0.9, 0.8))
    ball(0.092, 'copper', at=(0, -0.418, 0.050), scale=(1.10, 0.52, 0.27), detail=3)
    ball(0.080, 'copper', at=(0, -0.420, 0.012), scale=(0.95, 0.55, 0.31), detail=3)
    # the band over the forehead
    tube([(-0.415, -0.105, 0.52), (-0.335, -0.265, 0.545), (-0.18, -0.360, 0.560), (0, -0.392, 0.565), (0.18, -0.360, 0.560), (0.335, -0.265, 0.545), (0.415, -0.105, 0.52)], 0.040, 'gold', seg=8, steps=4)
    for i in range(11):
        t = (i - 5) / 5
        a = t * 1.25
        ball(0.021, ('red', 'teal')[i % 2], at=(0.405 * math.sin(a), 0.0 - 0.425 * math.cos(a) * 1.0 - 0.01, 0.565 - 0.045 * t * t), detail=1)
    # the beard
    for i in range(11):
        z = -0.215 - i * 0.043
        lathe([(0.052, 0), (0.066, 0.021), (0.052, 0.043)], 'navy' if i % 2 else 'gold', at=(0, -0.415 - 0.004 * i, z), seg=14)
    ball(0.064, 'gold', at=(0, -0.475, -0.665), scale=(1, 1.2, 0.8))


def cobra():
    tube([(0.075, -0.36, 0.60), (0.075, -0.43, 0.645), (0.075, -0.445, 0.73), (0.075, -0.43, 0.83), (0.075, -0.465, 0.905), (0.075, -0.535, 0.895)], 0.034, 'gold', seg=8, steps=5, taper=lambda t: 0.85 + 0.25 * t)
    crest([(-0.02, -0.12), (0.085, -0.03), (0.070, 0.09), (0, 0.13), (-0.070, 0.09), (-0.085, -0.03)], 0.035, 'navy', (0.075, -0.445, 0.78), 0.014)
    for i in range(4):
        box((0.085 - 0.012 * abs(i - 1.5), 0.02, 0.016), ('red', 'gold')[i % 2], at=(0.075, -0.472, 0.725 + i * 0.034))
    for s in (-1, 1):
        ball(0.011, 'red', at=(0.075 + s * 0.028, -0.520, 0.918), detail=1)
    # the vulture beside it
    ball(0.058, 'gold', at=(-0.075, -0.435, 0.71), scale=(0.85, 0.9, 1.5))
    ball(0.045, 'gold', at=(-0.075, -0.475, 0.835), scale=(0.9, 1.1, 0.95))
    tube([(-0.075, -0.500, 0.845), (-0.075, -0.560, 0.840), (-0.075, -0.580, 0.795)], 0.020, 'navy', seg=6, steps=3, taper=lambda t: 1.1 - 0.8 * t)


def collar():
    for i, (r, mat) in enumerate(((0.43, 'gold'), (0.485, 'teal'), (0.54, 'red'), (0.595, 'gold'), (0.65, 'navy'), (0.705, 'teal'), (0.76, 'gold'))):
        line = [(r * math.cos(a), -0.245 + 0.12 * (1 - abs(math.sin(a))) - 0.006 * i, -0.13 + 1.02 * r * math.sin(a)) for a in (-math.pi * (0.10 + 0.80 * k / 22) for k in range(23))]
        tube(line, 0.034, mat, steps=1, seg=6, flat=0.8)
        if mat != 'gold':
            for k in range(1, 22, 1):
                q = line[k]
                ball(0.017, 'gold', at=(q[0], q[1] - 0.026, q[2]), detail=1)
    for k in range(21):
        a = -math.pi * (0.12 + 0.76 * k / 20)
        leaf(0.075, 0.050, ('red', 'teal', 'navy')[k % 3], (0.785 * math.cos(a), -0.285 + 0.12 * (1 - abs(math.sin(a))), -0.13 + 0.80 * math.sin(a)), a, thick=0.6, detail=1)


def build():
    headcloth(); face(); cobra(); collar()
    loft([[(x * 0.60, 0.05 + y * 0.24, z) for x, y in ((math.cos(TAU * i / 32), math.sin(TAU * i / 32)) for i in range(32))] for z in (-0.92, -0.55, -0.30)], 'gold', smooth=60)
    # the foot
    box((1.20, 0.74, 0.06), 'gold', at=(0, -0.04, -1.195))
    box((1.10, 0.66, 0.20), 'black', at=(0, -0.04, -1.075), taper=0.95)
    box((1.12, 0.68, 0.045), 'gold', at=(0, -0.04, -0.965))
    words('EGYPT', 0.165, 0.045, 'gold', at=(0, -0.375, -1.075), rot=(-0.13, 0, 0), spacing=1.2, width=0.62)
    for s in (-1, 1):
        ball(0.042, 'teal', at=(s * 0.42, -0.372, -1.075), scale=(1.25, 0.5, 0.85))
        hoop(0.052, 0.010, 'gold', at=(s * 0.42, -0.374, -1.075), n=18, seg=5)


if __name__ == '__main__':
    run(build, fit=1.94, lift=0.0)

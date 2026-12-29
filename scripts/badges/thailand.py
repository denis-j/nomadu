"""Thailand: a white elephant in festive dress that carries a golden pavilion, on a lotus."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *


def body_ring(x, grow=1.0):
    """Half height and half width of the body at x."""
    t = (x - 0.08) / 0.56
    k = max(0.0, 1 - abs(t) ** 2.6) ** 0.5
    return 0.27 * k * grow, 0.345 * k * grow


def cloth(x0, x1, drop, mat, grow, trim):
    """A blanket over the back that hangs down both sides."""
    n, grid = 12, []
    for i in range(n + 1):
        x = x0 + (x1 - x0) * i / n
        w, h = body_ring(x, grow)
        line = [(x, -w * 1.01, -drop)] + [(x, -w * math.cos(a), 0.06 + h * math.sin(a)) for a in (0, 0.35, 0.7, 1.1, 1.57, 2.04, 2.44, 2.79, 3.14)] + [(x, w * 1.01, -drop)]
        grid.append(line)
    bm = bmesh.new()
    vs = [[bm.verts.new(p) for p in line] for line in grid]
    for a, b in zip(vs, vs[1:]):
        for j in range(len(a) - 1):
            bm.faces.new((a[j], a[j + 1], b[j + 1], b[j]))
    bmesh.ops.solidify(bm, geom=list(bm.faces), thickness=0.012)
    p = [add(bm, mat, smooth=60)]
    for side in (0, -1):
        p.append(tube([line[side] for line in grid], 0.018, trim, steps=1, seg=6))
        for i in range(0, n + 1):
            q = grid[i][side]
            p.append(ball(0.020, trim, at=(q[0], q[1], q[2] - 0.034), scale=(0.7, 0.7, 1.4), detail=1))
    for line in (grid[0], grid[-1]):
        p.append(tube(line, 0.018, trim, steps=2, seg=6))
    return p


def pavilion(at, scale):
    p = [box((0.52, 0.44, 0.05), 'gold', at=(0, 0, 0.025)), box((0.46, 0.38, 0.05), 'red', at=(0, 0, 0.07)), box((0.49, 0.41, 0.02), 'gold', at=(0, 0, 0.10))]
    for x in (-0.19, 0, 0.19):
        for y in (-0.15, 0.15):
            p.append(rod(0.018, 0.26, 'gold', at=(x, y, 0.23), seg=8))
            p.append(ball(0.028, 'gold', at=(x, y, 0.12), detail=1))
    for y in (-0.165, 0.165):
        p.append(box((0.40, 0.012, 0.05), 'red', at=(0, y, 0.145)))
    p.append(box((0.24, 0.18, 0.16), 'red', at=(0, 0, 0.19)))
    # three roofs over each other, each with a gable and horns
    for z, w, d, h in ((0.36, 0.34, 0.27, 0.19), (0.47, 0.25, 0.20, 0.17), (0.57, 0.16, 0.135, 0.14)):
        gable = [(-d, 0), (-d * 0.55, h * 0.36), (0, h), (d * 0.55, h * 0.36), (d, 0), (0, h * 0.10)]
        p.append(plate(gable, w * 2, 'red', at=(0, 0, z), rot=(0, 0, math.pi / 2)))
        for s in (-1, 1):
            line = [(s * (w + 0.004), -d * 1.06, z - 0.02), (s * (w + 0.004), -d * 0.55, z + h * 0.40), (s * (w + 0.004), 0, z + h * 1.06), (s * (w + 0.004), d * 0.55, z + h * 0.40), (s * (w + 0.004), d * 1.06, z - 0.02)]
            p.append(tube(line, 0.016, 'gold', steps=3, seg=6))
            p.append(tube([(s * w, 0, z + h), (s * (w + 0.035), 0, z + h + 0.05), (s * (w + 0.02), 0, z + h + 0.12)], 0.015, 'gold', steps=3, seg=6, taper=lambda t: 1.1 - 0.9 * t))
            for y in (-d, d):
                p.append(tube([(s * w, y, z - 0.01), (s * (w + 0.05), y * 1.10, z + 0.01), (s * (w + 0.06), y * 1.14, z + 0.06)], 0.013, 'gold', steps=3, seg=6, taper=lambda t: 1.1 - 0.9 * t))
        for y in (-1, 1):
            p.append(box((w * 2.02, 0.022, 0.022), 'green', at=(0, y * d * 0.99, z)))
            for i in range(9):
                x = -w + (i + 0.5) * w * 2 / 9
                p.append(tube([(x, y * d * 0.98, z + 0.015), (x, y * d * 0.55, z + h * 0.40), (x, y * d * 0.05, z + h)], 0.009, 'orange', steps=2, seg=4))
    p.append(lathe([(0.10, 0), (0.105, 0.03), (0.07, 0.05), (0.075, 0.09), (0.045, 0.13), (0.05, 0.16), (0.026, 0.20), (0.030, 0.225), (0.013, 0.29), (0.004, 0.46), (0, 0.47)], 'gold', at=(0, 0, 0.66), seg=16))
    return group(p, at=at, scale=scale)


def elephant():
    p, skin = [], 'white'
    p.append(loft([[(x, body_ring(x)[0] * math.cos(TAU * j / 24), 0.06 + body_ring(x)[1] * math.sin(TAU * j / 24)) for j in range(24)]
                   for x in (-0.475, -0.45, -0.40, -0.30, -0.18, -0.05, 0.08, 0.22, 0.35, 0.47, 0.56, 0.615, 0.635)], skin, smooth=180))
    for x, y, bend in ((-0.27, -0.130, -0.05), (-0.20, 0.130, 0.05), (0.42, -0.130, 0.05), (0.36, 0.130, -0.05)):
        p.append(ball(0.17, skin, at=(x, y * 0.72, -0.03), scale=(0.95, 0.88, 1.35)))
        p.append(tube([(x, y, -0.06), (x + bend * 0.3, y, -0.18), (x + bend, y, -0.36), (x + bend, y, -0.555)], 0.125, skin, seg=14, steps=4, taper=lambda t: 1.10 - 0.34 * t + 0.32 * max(0, t - 0.8)))
        p.append(hoop(0.100, 0.022, 'gold', at=(x + bend, y, -0.40), rot=FACE, n=16, seg=6))
        p.append(hoop(0.100, 0.014, 'red', at=(x + bend, y, -0.44), rot=FACE, n=16, seg=6))
        for i in range(3):
            a = -math.pi / 2 - 0.9 + i * 0.75
            p.append(ball(0.034, 'gold', at=(x + bend + math.cos(a) * 0.105, y + math.sin(a) * 0.105, -0.535), scale=(1, 0.7, 0.9), detail=1))
    # the head
    p.append(ball(0.255, skin, at=(-0.55, 0, 0.21), scale=(0.95, 0.92, 1.08), detail=3))
    for s in (-1, 1):
        p.append(ball(0.135, skin, at=(-0.56, s * 0.085, 0.385), detail=2))
        p.append(ball(0.075, skin, at=(-0.71, s * 0.13, 0.08), detail=2))
        p.append(ball(0.030, 'black', at=(-0.715, s * 0.178, 0.245), scale=(1, 0.5, 1)))
        p.append(ball(0.010, 'white', at=(-0.725, s * 0.193, 0.255), detail=1))
        p.append(tube([(-0.765, s * 0.165, 0.275), (-0.715, s * 0.205, 0.295), (-0.66, s * 0.205, 0.270)], 0.012, 'gold', steps=3, seg=5))
        p.append(tube([(-0.72, s * 0.13, 0.05), (-0.84, s * 0.155, -0.05), (-0.95, s * 0.15, -0.045), (-1.03, s * 0.13, 0.04)], 0.036, 'stone', seg=8, steps=4, taper=lambda t: 1.05 - 0.85 * t))
        p.append(hoop(0.040, 0.012, 'gold', at=(-0.80, s * 0.147, -0.028), rot=(0, 0.7, 0) if s < 0 else (0, 0.7, 0), n=12, seg=5))
        ear = [(-0.10, 0.16), (0.06, 0.24), (0.23, 0.17), (0.27, -0.02), (0.19, -0.20), (0.08, -0.33), (-0.01, -0.20), (-0.09, -0.04)]
        p += group([crest(ear, 0.045, skin, (0, 0, 0), 0.020), crest([(x * 0.72 + 0.015, z * 0.72 - 0.005) for x, z in ear], 0.03, 'pink', (0, s * 0.020, 0), 0.010)], at=(-0.46, s * 0.27, 0.22), rot=(0, 0, s * 0.42))
    p.append(tube([(-0.70, 0, 0.18), (-0.82, 0, -0.02), (-0.89, 0, -0.20), (-1.01, 0, -0.27), (-1.12, 0, -0.15), (-1.15, 0, 0.07), (-1.09, 0, 0.24), (-0.99, 0, 0.29)], 0.150, skin, seg=14, steps=5, taper=lambda t: 1 - 0.66 * t ** 0.8))
    p.append(tube([(0.62, 0, 0.17), (0.71, 0, 0.05), (0.71, 0, -0.14), (0.74, 0, -0.25)], 0.024, skin, seg=6, steps=3))
    p.append(ball(0.042, 'black', at=(0.745, 0, -0.29), scale=(0.7, 0.7, 1.5), detail=1))
    # the headdress
    p.append(tube([(-0.60, -0.235, 0.35), (-0.735, -0.13, 0.40), (-0.79, 0, 0.36), (-0.735, 0.13, 0.40), (-0.60, 0.235, 0.35)], 0.022, 'gold', seg=6))
    p.append(ball(0.170, 'red', at=(-0.55, 0, 0.415), scale=(1, 1.15, 0.72), detail=3))
    p.append(lathe([(0.115, 0), (0.12, 0.025), (0.075, 0.05), (0.08, 0.075), (0.045, 0.11), (0.048, 0.13), (0.018, 0.17), (0.004, 0.27), (0, 0.28)], 'gold', at=(-0.55, 0, 0.525), seg=16))
    for i in range(7):
        a = math.pi * (0.5 + (i + 0.5) / 7)
        p.append(ball(0.024, ('teal', 'gold')[i % 2], at=(-0.60 + math.cos(a) * 0.150, (i - 3) * 0.058, 0.415), detail=1))
    p.append(ball(0.050, 'teal', at=(-0.79, 0, 0.32), scale=(0.6, 1, 1.3)))
    # a string of bells around the neck
    for i in range(13):
        a = math.pi * (1.0 + i / 12)
        p.append(ball(0.036, 'gold', at=(-0.375 - 0.05 * math.sin(-a), 0.285 * math.cos(a), 0.10 + 0.375 * math.sin(a)), detail=1))
    p += cloth(-0.26, 0.50, 0.13, 'navy', 1.05, 'gold')
    p += cloth(-0.16, 0.40, 0.02, 'red', 1.10, 'gold')
    for s in (-1, 1):
        for i in range(8):
            a = TAU * i / 8
            p.append(ball(0.036, 'gold', at=(0.12 + math.cos(a) * 0.066, s * 0.302, 0.12 + math.sin(a) * 0.066), scale=(1.3, 0.35, 0.65), rot=(0, -a, 0), detail=1))
        p.append(ball(0.036, 'teal', at=(0.12, s * 0.312, 0.12), scale=(1, 0.6, 1), detail=2))
        for x in (-0.09, 0.33):
            p.append(plate([(0, 0.05), (0.035, 0), (0, -0.05), (-0.035, 0)], 0.02, 'yellow', at=(x, s * 0.288, 0.11), bevel=0.004))
        for i in range(6):
            p.append(plate([(0, 0.032), (0.022, 0), (0, -0.032), (-0.022, 0)], 0.02, 'yellow', at=(-0.20 + i * 0.128, s * 0.284, -0.075), bevel=0.003))
    p += pavilion(at=(0.12, 0, 0.395), scale=0.86)
    return p


def lotus_foot():
    lathe([(0.80, -1.0), (0.92, -1.0), (0.95, -0.975), (0.95, -0.945), (0.90, -0.92), (0.86, -0.90), (0.86, -0.72), (0.92, -0.70), (0.93, -0.66), (0.88, -0.635), (0, -0.635)], 'gold', scale=(1, 0.52, 1), seg=64, power=2.3)
    for x, y in around(30, 0.90, 2.3, 0.52):
        a = math.atan2(y / 0.27, x)
        for r, h, mat in ((1.0, 0.115, 'pink'), (1.03, 0.070, 'red')):
            ball(1, mat, at=(x * r, y * r, -0.855 + h * 0.62), scale=(0.028, 0.088, h), rot=(0, 0, a), detail=2)
    plate(oval(0.50, 0.105, 36, 5), 0.07, 'gold', at=(0, -0.495, -0.815), bevel=0.016)
    plate(oval(0.465, 0.075, 36, 5), 0.05, 'navy', at=(0, -0.520, -0.815), bevel=0.008)
    words('THAILAND', 0.145, 0.045, 'gold', at=(0, -0.548, -0.818), spacing=1.1, width=0.78)


def lotus(at, r):
    for n, k, up, mat in ((9, 1.0, 0.45, 'pink'), (7, 0.66, 0.85, 'white'), (4, 0.30, 1.25, 'pink')):
        for i in range(n):
            a = TAU * i / n + k
            ball(1, mat, at=(at[0] + math.cos(a) * r * k * 0.62, at[1] + math.sin(a) * r * k * 0.62, at[2] + r * 0.40 * up), scale=(r * 0.17, r * 0.30, r * 0.50), rot=(0, 1.05 - 0.75 * up, a), detail=1)
    ball(r * 0.24, 'yellow', at=(at[0], at[1], at[2] + r * 0.55), detail=1)


def build():
    lotus_foot()
    group(elephant(), at=(0.10, 0.04, -0.075), scale=0.98)
    for x, y, r in ((-0.72, -0.12, 0.13), (-0.58, -0.30, 0.10), (0.70, -0.22, 0.12), (0.08, -0.36, 0.09), (0.80, 0.05, 0.09)):
        lotus((x, y, -0.64), r)


if __name__ == '__main__':
    run(build)

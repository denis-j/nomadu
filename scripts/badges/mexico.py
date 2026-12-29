"""Mexico: the pyramid of Chichén Itzá before the Aztec sun stone, a saguaro, an agave, and a sugar skull in a sombrero."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *


def circle(r, n=32):
    return [(r * math.cos(TAU * i / n), 0, r * math.sin(TAU * i / n)) for i in range(n)]


def sun_stone(at, scale):
    p, face = [], (math.pi / 2, 0, 0)
    p.append(lathe([(0, -0.05), (0.60, -0.05), (0.64, -0.03), (0.64, 0.03), (0.60, 0.05), (0, 0.05)], 'copper', rot=face, seg=64))
    p.append(tube(circle(0.645), 0.042, 'gold', closed=True, steps=2, seg=8))
    for r, w, mat in ((0.505, 0.020, 'gold'), (0.365, 0.020, 'gold'), (0.215, 0.018, 'gold')):
        p.append(tube(circle(r), w, mat, at=(0, -0.052, 0), closed=True, steps=2, seg=6))
    # one piece with the ground behind the face, clear of the copper: two surfaces at the same height flicker
    p.append(lathe([(0, 0.057), (0.375, 0.057), (0.375, 0.064), (0.495, 0.064), (0.495, 0.045)], 'teal', rot=face, seg=48))
    # tongues of fire around the edge
    for i in range(24):
        a = TAU * i / 24
        big = i % 3 == 0
        r, w = (0.17, 0.062) if big else (0.105, 0.05)
        p.append(plate([(-w, 0), (w, 0), (0.0, r)], 0.05, 'gold' if big else 'red', bevel=0.010,
                       at=(math.cos(a) * 0.665, 0, math.sin(a) * 0.665), rot=(0, math.pi / 2 - a, 0)))
    # the inner rays, and the day signs between the rings
    for i in range(8):
        a = TAU * i / 8 + math.pi / 2
        long = i % 2 == 0
        p.append(plate([(-0.052, 0), (0.052, 0), (0, 0.20 if long else 0.14)], 0.045, 'red' if long else 'orange', bevel=0.009,
                       at=(math.cos(a) * 0.222, -0.066, math.sin(a) * 0.222), rot=(0, math.pi / 2 - a, 0)))
    for i in range(20):
        a = TAU * (i + 0.5) / 20
        at_ = (math.cos(a) * 0.435, -0.072, math.sin(a) * 0.435)
        if i % 2:
            p.append(ball(0.030, 'gold', at=at_, scale=(1, 0.6, 1), detail=1))
        else:
            p.append(box((0.055, 0.03, 0.055), 'gold', at=at_, rot=(0, -a, 0)))
    for i in range(32):
        a = TAU * i / 32
        p.append(ball(0.021, 'gold', at=(math.cos(a) * 0.565, -0.052, math.sin(a) * 0.565), scale=(1, 0.7, 1), detail=1))
    # the face of the sun
    p.append(ball(0.185, 'gold', at=(0, -0.055, 0), scale=(1, 0.42, 1.02), detail=3))
    for s in (-1, 1):
        p.append(ball(0.044, 'white', at=(s * 0.068, -0.122, 0.030), scale=(1.15, 0.5, 0.85)))
        p.append(ball(0.021, 'black', at=(s * 0.068, -0.143, 0.030), scale=(1, 0.5, 1), detail=1))
        p.append(tube([(s * 0.020, -0.128, 0.078), (s * 0.075, -0.128, 0.098), (s * 0.130, -0.108, 0.068)], 0.013, 'copper', steps=3, seg=6))
        p.append(lathe([(0.0, -0.012), (0.045, -0.012), (0.045, 0.012), (0, 0.012)], 'teal', at=(s * 0.185, -0.075, -0.02), rot=face, seg=14))
    p.append(plate([(-0.020, 0.06), (0.020, 0.06), (0.040, -0.025), (-0.040, -0.025)], 0.05, 'copper', at=(0, -0.128, 0), bevel=0.010))
    p.append(ball(0.066, 'black', at=(0, -0.110, -0.070), scale=(1.05, 0.5, 0.42)))
    p.append(plate([(-0.026, 0.0), (0.026, 0.0), (0.020, -0.040), (0, -0.056), (-0.020, -0.040)], 0.028, 'red', at=(0, -0.136, -0.070), bevel=0.009))
    # the back: a plain ring with a star
    p.append(tube(circle(0.42), 0.022, 'gold', at=(0, 0.052, 0), closed=True, steps=2, seg=6))
    for i in range(12):
        a = TAU * i / 12
        p.append(plate([(-0.07, 0), (0.07, 0), (0, 0.24)], 0.04, 'gold' if i % 2 else 'teal', at=(math.cos(a) * 0.14, 0.058, math.sin(a) * 0.14),
                       rot=(0, math.pi / 2 - a, 0), bevel=0.008))
    p.append(ball(0.13, 'gold', at=(0, 0.06, 0), scale=(1, 0.4, 1)))
    return group(p, at=at, scale=scale)


def pyramid(at, scale):
    p, z, w, h, n = [], 0.0, 1.0, 0.078, 8
    for i in range(n):
        p.append(box((w, w, h), 'gold', at=(0, 0, z + h / 2), taper=0.955))
        p.append(box((w * 0.985, w * 0.985, 0.014), 'copper', at=(0, 0, z + h - 0.004)))
        for side in range(4):  # sunk panels, two either side of the stairs
            turn = Matrix.Rotation(side * math.pi / 2, 3, 'Z')
            for u in (-0.40, -0.27, 0.27, 0.40):
                if i < n - 1:
                    p.append(box((w * 0.095, 0.014, h * 0.46), 'copper', at=turn @ Vector((u * w, -w * 0.490, z + h * 0.46)), rot=(0, 0, side * math.pi / 2)))
        z += h
        w -= 0.094
    top, run = z, 0.5
    for side in range(4):
        turn = Matrix.Rotation(side * math.pi / 2, 3, 'Z')
        yaw = (0, 0, side * math.pi / 2)
        steps = 18
        lean = (0.5 - (w + 0.094) / 2) / top
        for i in range(steps):
            zz = top * (i + 0.5) / steps
            y = 0.5 + 0.075 - zz * lean
            p.append(box((0.20, 0.09, top / steps * 1.02), 'stone', at=turn @ Vector((0, -y + 0.03, zz)), rot=yaw))
        for s in (-1, 1):
            a, b = Vector((s * 0.122, -0.585, 0.03)), Vector((s * 0.122, -0.585 + top * lean, top + 0.02))
            q = [turn @ v for v in (a, b)]
            p.append(tube(q, 0.028, 'gold', steps=1, seg=6))
            if side == 0:
                p += serpent(s)
    # the temple
    p.append(box((0.27, 0.27, 0.165), 'stone', at=(0, 0, top + 0.082)))
    p.append(box((0.32, 0.32, 0.030), 'gold', at=(0, 0, top + 0.175)))
    p.append(box((0.285, 0.285, 0.045), 'red', at=(0, 0, top + 0.21)))
    p.append(box((0.31, 0.31, 0.020), 'gold', at=(0, 0, top + 0.24)))
    for side in range(4):
        turn = Matrix.Rotation(side * math.pi / 2, 3, 'Z')
        yaw = (0, 0, side * math.pi / 2)
        p.append(box((0.10, 0.02, 0.115), 'black', at=turn @ Vector((0, -0.131, top + 0.058)), rot=yaw))
        for u in (-0.112, -0.037, 0.037, 0.112):
            p.append(box((0.030, 0.03, 0.045), 'gold', at=turn @ Vector((u, -0.135, top + 0.268)), rot=yaw))
    return group(p, at=at, scale=scale)


def serpent(s):
    """A feathered serpent's head at the foot of the stairs."""
    x, y, p = s * 0.128, -0.64, []
    p.append(ball(0.052, 'green', at=(x, y, 0.045), scale=(0.85, 1.25, 0.85)))
    p.append(ball(0.040, 'green', at=(x, y - 0.050, 0.034), scale=(0.85, 1.1, 0.60)))
    p.append(box((0.036, 0.055, 0.010), 'red', at=(x, y - 0.082, 0.026)))
    for e in (-1, 1):
        p.append(ball(0.013, 'yellow', at=(x + e * 0.033, y - 0.022, 0.066), detail=1))
    for i in range(5):
        a = math.pi * i / 4
        p.append(ball(0.024, ('red', 'teal')[i % 2], at=(x + math.cos(a) * 0.055, y + 0.050, 0.048 + math.sin(a) * 0.055), scale=(1, 0.5, 1), detail=1))
    return p


def saguaro(at, scale):
    p = []
    def arm(points, r):
        line = smooth_line(points, 5)
        bm, rings, seg = bmesh.new(), [], 24
        n = len(line)
        for i, q in enumerate(line):
            d = (line[min(n - 1, i + 1)] - line[max(0, i - 1)]).normalized()
            side = Vector((0, 1, 0)); up = d.cross(side).normalized()
            t = i / (n - 1)
            k = r * (1 if t < 0.86 else math.sqrt(max(0.0, 1 - ((t - 0.86) / 0.14) ** 2)) * 0.98 + 0.02)
            rings.append([bm.verts.new(q + (side * math.cos(TAU * j / seg) + up * math.sin(TAU * j / seg)) * k * (1.08 if j % 3 == 0 else 0.90)) for j in range(seg)])
        for a, b in zip(rings, rings[1:]):
            for j in range(seg):
                bm.faces.new((a[j], a[(j + 1) % seg], b[(j + 1) % seg], b[j]))
        bm.faces.new(rings[0]); bm.faces.new(rings[-1])
        p.append(add(bm, 'green', smooth=75))
    arm([(0, 0, 0), (0, 0, 0.3), (0, 0, 0.6), (0, 0, 0.98)], 0.118)
    arm([(0.02, 0, 0.36), (-0.17, 0, 0.36), (-0.27, 0, 0.44), (-0.28, 0, 0.60), (-0.28, 0, 0.78)], 0.074)
    arm([(0, 0, 0.26), (0.14, 0, 0.26), (0.225, 0, 0.33), (0.235, 0, 0.44), (0.235, 0, 0.58)], 0.066)
    p += blossom(0.075, at=(0, -0.02, 1.0), rot=(-0.9, 0, 0))
    p += blossom(0.055, at=(-0.28, -0.03, 0.79), rot=(-0.9, 0, 0), color='orange')
    p += blossom(0.050, at=(0.235, -0.03, 0.59), rot=(-0.9, 0, 0), color='orange')
    rnd = random.Random(2)
    for _ in range(26):
        z, a = rnd.uniform(0.08, 0.86), rnd.uniform(math.pi, TAU)
        p.append(ball(0.011, 'yellow', at=(math.cos(a) * 0.118, math.sin(a) * 0.118, z), detail=1))
    return group(p, at=at, scale=scale)


def agave(at, scale):
    p = []
    for ring, (n, out, up) in enumerate(((9, 0.24, 0.14), (7, 0.17, 0.24), (5, 0.08, 0.30))):
        for i in range(n):
            a = TAU * i / n + ring * 0.4
            c, s = math.cos(a), math.sin(a)
            p.append(tube([(c * 0.03, s * 0.03, 0.01), (c * out * 0.6, s * out * 0.6, up * 0.55), (c * out, s * out, up)], 0.040, 'teal', seg=6, steps=4,
                          taper=lambda t: (0.75 + 1.1 * t) * (1 - t) ** 0.7 + 0.04))
    return group(p, at=at, scale=scale)


def skull(at, scale, rot):
    p = [ball(0.25, 'white', at=(0, 0, 0.27), scale=(0.96, 1.0, 0.98), detail=3),
         lathe([(0.095, 0), (0.118, 0.012), (0.130, 0.06), (0.150, 0.20)], 'white', at=(0, -0.050, 0), seg=28, power=3, smooth=60)]
    for s in (-1, 1):
        p.append(ball(0.075, 'white', at=(s * 0.150, -0.125, 0.180), scale=(0.9, 0.9, 0.7)))
        e = (s * 0.098, -0.205, 0.280)
        p.append(ball(0.072, 'black', at=e, scale=(1, 0.42, 1.05), rot=(0, 0, s * 0.40)))
        for i in range(10):
            a = TAU * i / 10
            p.append(ball(0.024, ('pink', 'orange')[s > 0], at=(e[0] + math.cos(a) * 0.082, e[1] - 0.004 + abs(math.cos(a)) * 0.012 + (0.02 if math.cos(a) * s > 0 else -0.01), e[2] + math.sin(a) * 0.086), detail=1))
        p.append(ball(0.020, 'teal', at=(e[0], e[1] - 0.030, e[2]), detail=1))
        p.append(plate([(0, 0.035), (0.020, -0.012), (0.004, -0.018)] if s > 0 else [(0, 0.035), (-0.004, -0.018), (-0.020, -0.012)], 0.03, 'black', at=(0, -0.238, 0.195), bevel=0.003))
        p += blossom(0.036, at=(s * 0.160, -0.190, 0.150), rot=(0, 0, s * 0.7), color=('teal', 'sky')[s > 0])
    p.append(box((0.215, 0.02, 0.012), 'black', at=(0, -0.180, 0.088)))
    for i in range(6):
        x = -0.090 + i * 0.036
        for z in (0.108, 0.066):
            p.append(ball(0.019, 'white', at=(x, -0.178, z), scale=(0.9, 0.7, 1.05), detail=1))
    p += blossom(0.050, at=(0, -0.235, 0.395), rot=(0.35, 0, 0), color='red')
    # the sombrero
    hat = [lathe([(0.0, 0.02), (0.30, 0.0), (0.43, 0.035), (0.475, 0.115), (0.492, 0.112), (0.445, 0.015), (0.30, -0.028), (0, -0.028)], 'red', seg=44, smooth=70),
           lathe([(0.225, 0.0), (0.205, 0.09), (0.155, 0.22), (0.105, 0.285), (0.05, 0.300), (0, 0.292)], 'red', seg=32, smooth=70)]
    ring = lambda r, z, w, mat: tube([(r * math.cos(TAU * i / 24), r * math.sin(TAU * i / 24), z) for i in range(24)], w, mat, closed=True, steps=2, seg=6)
    hat += [ring(0.485, 0.116, 0.019, 'gold'), ring(0.226, 0.035, 0.022, 'gold'), ring(0.205, 0.095, 0.013, 'teal'), ring(0.375, 0.022, 0.010, 'gold')]
    for i in range(18):
        a = TAU * i / 18
        hat.append(ball(0.020, ('yellow', 'teal')[i % 2], at=(math.cos(a) * 0.43, math.sin(a) * 0.43, 0.052), detail=1))
    for i in range(10):
        a = TAU * i / 10
        hat.append(plate([(-0.028, 0), (0.028, 0), (0, 0.075)], 0.02, 'gold', at=(math.cos(a) * 0.176, math.sin(a) * 0.176, 0.125), rot=(-0.42, 0, a + math.pi / 2), bevel=0.004))
    p += group(hat, at=(0, 0.02, 0.440), rot=(0.10, 0.10, 0))
    return group(p, at=at, rot=(0, 0, rot), scale=scale)


def marigold(r, at, color):
    p = []
    for ring, (n, k, y) in enumerate(((9, 1.0, 0), (7, 0.66, -0.25), (4, 0.30, -0.45))):
        for i in range(n):
            a = TAU * i / n + ring * 0.35
            p.append(ball(r * 0.36, color if ring != 1 else 'yellow', at=(math.cos(a) * r * k * 0.72, y * r, math.sin(a) * r * k * 0.72), scale=(1, 0.7, 1), detail=1))
    return group(p, at=at)


def build():
    def fret(x, y):
        a = math.atan2(y / 0.36, x)
        box((0.050, 0.024, 0.050), 'gold', at=(x, y, -0.785), rot=(0, math.pi / 4, a + math.pi / 2))
    plinth('MEXICO', 'teal', stud=fret)
    for x in (-0.505, 0.505):
        marigold(0.046, at=(x, -0.632, -0.785), color='orange')
    lathe([(0.90, GROUND - 0.01), (0.89, GROUND + 0.02), (0.78, GROUND + 0.035), (0, GROUND + 0.035)], 'copper', scale=(1, 0.585, 1), seg=60, power=2.6)
    sun_stone(at=(0.0, 0.30, 0.34), scale=0.86)
    pyramid(at=(0.0, 0.0, GROUND + 0.03), scale=0.74)
    saguaro(at=(-0.66, -0.02, GROUND + 0.02), scale=0.98)
    agave(at=(-0.60, -0.33, GROUND + 0.02), scale=0.82)
    skull(at=(0.62, -0.20, GROUND + 0.03), scale=0.92, rot=-0.10)
    for i, x in enumerate((-0.38, -0.27, -0.16, 0.16, 0.27, 0.38)):
        marigold(0.058, at=(x, -0.475 - 0.01 * (i % 2), GROUND + 0.055), color='orange')


if __name__ == '__main__':
    run(build)

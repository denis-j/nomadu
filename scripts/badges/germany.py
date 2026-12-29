"""Germany: a litre of beer with its head of foam, on a barrel, with a pretzel and hops."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *


def pretzel(at, scale, rot=(0, 0, 0)):
    half = [(-0.34, -0.36, -0.07), (-0.17, -0.11, -0.07), (0.02, 0.08, -0.05), (0.20, 0.33, 0), (0.43, 0.37, 0), (0.58, 0.15, 0), (0.51, -0.18, 0), (0.28, -0.42, 0)]
    line = [(x, y, z) for x, z, y in half] + [(0, 0, -0.49)] + [(-x, y * (0.2 if i > 4 else 1), z) for i, (x, z, y) in reversed(list(enumerate(half)))]
    # thin arms, a thick belly
    p = [tube(line, 0.100, 'crust', seg=12, steps=5, taper=lambda t: 0.62 + 0.62 * math.sin(math.pi * t) ** 3)]
    p.append(ball(0.075, 'dough', at=(0, -0.085, -0.50), scale=(2.6, 0.7, 0.55)))
    rnd = random.Random(3)
    path = smooth_line(line, 5)
    for i in range(4, len(path) - 4, 2):
        q = path[i]
        if q.z < -0.44 and abs(q.x) < 0.2:
            continue
        p.append(box((0.034, 0.030, 0.034), 'white', at=(q.x + rnd.uniform(-0.03, 0.03), q.y - 0.090, q.z + rnd.uniform(-0.03, 0.03)), rot=(rnd.random(), rnd.random(), rnd.random())))
    return group(p, at=at, rot=rot, scale=scale)


def hop(at, scale, lean=0.0):
    p = [ball(0.085, 'lime', at=(0, 0, -0.13), scale=(0.9, 0.9, 1.5))]
    for row in range(6):
        t = row / 5
        r = 0.095 * math.sin(math.pi * (0.22 + 0.70 * t)) ** 0.8
        for j in range(7):
            a = TAU * (j + 0.5 * (row % 2)) / 7
            p.append(ball(0.050, ('lime', 'green')[row % 2], at=(r * math.cos(a), r * math.sin(a), -0.02 - 0.22 * t), scale=(0.95, 0.42, 1.15), rot=(0.35, 0, a + math.pi / 2), detail=1))
    return group(p, at=at, rot=(0, lean, 0), scale=scale)


def hop_leaf(at, size, turn):
    pts = [(0, 0), (0.20, -0.10), (0.46, 0.10), (0.36, 0.28), (0.30, 0.42), (0.16, 0.50), (0, 0.86), (-0.16, 0.50), (-0.30, 0.42), (-0.36, 0.28), (-0.46, 0.10), (-0.20, -0.10)]
    p = [plate([(x * size, z * size) for x, z in pts], 0.035, 'green', bevel=0.010, res=1)]
    for a in (-0.75, 0, 0.75):
        p.append(tube([(0, -0.020, 0.02), (math.sin(a) * size * 0.40, -0.022, math.cos(a) * size * 0.58)], 0.008, 'lime', steps=1, seg=4))
    return group(p, at=at, rot=(0, turn, 0))


def foam():
    rnd = random.Random(11)
    ball(0.42, 'foam', at=(0, 0, 0.63), scale=(1.0, 1.0, 0.50), detail=3)
    for ring, (n, r, z, s) in enumerate(((15, 0.405, 0.625, 0.115), (11, 0.29, 0.765, 0.135), (6, 0.15, 0.860, 0.135), (1, 0, 0.910, 0.135))):
        for i in range(n):
            a = TAU * (i + 0.4 * ring) / n
            ball(s * rnd.uniform(0.88, 1.18), 'foam', at=(r * math.cos(a), r * math.sin(a), z + rnd.uniform(-0.02, 0.03)), detail=2)
    # where it runs over
    for a, l in ((-1.95, 0.30), (-1.62, 0.15), (-1.22, 0.42), (-0.80, 0.18), (-2.50, 0.16), (-2.95, 0.30), (0.9, 0.34), (1.5, 0.18), (2.1, 0.40), (2.6, 0.2)):
        x, y = 0.462 * math.cos(a), 0.462 * math.sin(a)
        tube([(x * 0.95, y * 0.95, 0.62), (x, y, 0.50), (x * 1.01, y * 1.01, 0.58 - l)], 0.060, 'foam', seg=10, steps=3, taper=lambda t: 1.05 - 0.25 * t)
        ball(0.066, 'foam', at=(x * 1.01, y * 1.01, 0.575 - l), scale=(0.95, 0.95, 1.2))


def mug():
    lathe([(0, -0.70), (0.47, -0.70), (0.50, -0.67), (0.50, -0.60), (0.455, -0.56), (0.440, -0.52), (0.445, 0.52), (0.470, 0.56), (0.470, 0.62), (0.44, 0.64), (0, 0.64)], 'beer', seg=60)
    hoop(0.500, 0.022, 'gold', at=(0, 0, -0.635), rot=FACE, n=60)
    hoop(0.468, 0.020, 'gold', at=(0, 0, 0.590), rot=FACE, n=60)
    # the eyes of the glass
    for z, h in ((0.305, 0.150), (-0.355, 0.150)):
        for i in range(11):
            a = TAU * i / 11 - math.pi / 2
            x, y = 0.440 * math.cos(a), 0.440 * math.sin(a)
            ball(1, 'amber', at=(x, y, z), scale=(0.095, 0.036, h * 0.92), rot=(0, 0, a + math.pi / 2), detail=3)
            group([hoop(1, 0.12, 'gold', n=24, seg=5)], at=(x * 1.01, y * 1.01, z), rot=(0, 0, a + math.pi / 2))[0].scale = (0.108, 0.108, h)
    # the colours of the flag around the middle
    for z, mat in ((0.068, 'black'), (-0.025, 'red'), (-0.118, 'gold')):
        lathe([(0.43, z - 0.046), (0.468, z - 0.046), (0.474, z - 0.036), (0.474, z + 0.036), (0.468, z + 0.046), (0.43, z + 0.046)], mat, seg=60)
    grip = [(0.42, 0, 0.44), (0.62, 0, 0.50), (0.80, 0, 0.38), (0.84, 0, 0.05), (0.79, 0, -0.27), (0.62, 0, -0.44), (0.42, 0, -0.42)]
    tube(grip, 0.082, 'beer', seg=14, steps=6)
    tube([(x + (0.075 if 0 < i < 6 else 0), 0, z + (0.05 if i in (1,) else -0.05 if i == 5 else 0)) for i, (x, _, z) in enumerate(grip)], 0.030, 'gold', seg=8, steps=6)


def barrel():
    lathe([(0, -1.02), (0.74, -1.02), (0.78, -1.0), (0.83, -0.86), (0.78, -0.72), (0.74, -0.70), (0, -0.70)], 'wood', scale=(1, 0.80, 1), seg=60)
    for i in range(24):
        a = TAU * i / 24
        tube([(0.745 * math.cos(a) * k, 0.745 * 0.80 * math.sin(a) * k, z) for k, z in ((1.0, -1.01), (1.105, -0.86), (1.0, -0.71))], 0.008, 'black', steps=3, seg=4)
    for z, r in ((-0.985, 0.795), (-0.735, 0.795)):
        lathe([(r - 0.05, z - 0.035), (r + 0.010, z - 0.035), (r + 0.014, z + 0.035), (r - 0.05, z + 0.035)], 'gold', scale=(1, 0.80, 1), seg=60)
    label('GERMANY', (0, -0.665, -0.862), 0.50, 0.105, 'navy', size=0.150, width=0.78)


def build():
    barrel()
    group_start = set(bpy.context.scene.objects)
    mug(); foam()
    group([o for o in bpy.context.scene.objects if o not in group_start], at=(-0.09, 0.08, 0))
    pretzel((-0.46, -0.50, -0.455), 0.46, rot=(-0.22, 0.12, 0))
    for x, y, z, t, s in ((0.40, -0.50, -0.70, 0.7, 0.36), (0.62, -0.38, -0.68, 1.3, 0.30), (0.26, -0.46, -0.68, -0.3, 0.30)):
        hop_leaf((x, y, z), s, t)
    hop((0.40, -0.555, -0.40), 1.05, 0.18); hop((0.58, -0.47, -0.42), 0.95, -0.25)
    # "cheers" on the far side
    round_words('PROST', 0.478, -0.025, 0.150, 0.03, 'white', middle=math.pi)
    for o in list(bpy.context.scene.objects)[-5:]:
        o.location.x -= 0.09; o.location.y += 0.08


if __name__ == '__main__':
    run(build, fit=1.82, lift=0.06)

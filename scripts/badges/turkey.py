"""Turkey: the blue eye against bad luck, set in gold under crescent and star, with tulips hanging from it."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *


def tulip(at, scale, color, turn=0.0, stem=0.0):
    p = []
    for i, (x, l, k) in enumerate(((0, 0.30, 1.0), (-0.055, 0.27, 0.92), (0.055, 0.27, 0.92))):
        p.append(ball(1, color, at=(x, -0.035 if i == 0 else 0.0, 0.13), scale=(0.062 * k, 0.050, l / 2), rot=(0, x * 5.5, 0)))
        p.append(ball(1, color, at=(x, 0.035, 0.13), scale=(0.062 * k, 0.050, l / 2), rot=(0, x * 5.5, 0), detail=1))
    p.append(ball(0.045, 'gold', at=(0, 0, 0.0), scale=(1.1, 1.1, 0.7), detail=1))
    if stem:
        p.append(tube([(0, 0, 0), (0.01, 0, -stem * 0.5), (0, 0, -stem)], 0.014, 'green', seg=6, steps=3))
        for s in (-1, 1):
            p.append(leaf(stem * 0.95, 0.05, 'green', (0, 0, -stem * 0.95), math.pi / 2 - s * 0.45, thick=0.4))
    group(p, at=at, rot=(0, turn, 0), scale=scale)


def chain(top, n, step=0.036):
    for i in range(n):
        hoop(0.021, 0.0075, 'gold', at=(top[0], top[1], top[2] - i * step), rot=(0, 0, math.pi / 2 * (i % 2)), n=8, seg=4)


def eye(y, side):
    """The rings of the eye, blown up like glass drops. `side` is -1 for the front."""
    rot = (math.pi / 2, 0, 0) if side < 0 else (-math.pi / 2, 0, 0)
    dome = lambda r, h, mat, at: lathe([(r * math.cos(t), h * math.sin(t)) for t in (0, 0.18, 0.4, 0.65, 0.95, 1.25)] + [(0, h)], mat, at=at, rot=rot, seg=56, smooth=80)
    dome(0.625, 0.120, 'navy', (0, y, 0))
    dome(0.415, 0.085, 'white', (0.0, y + side * 0.068, 0.0))
    dome(0.285, 0.070, 'sky', (0.0, y + side * 0.112, 0.0))
    dome(0.145, 0.055, 'black', (0.0, y + side * 0.155, 0.0))
    ball(0.028, 'white', at=(-0.048, y + side * 0.205, 0.052), scale=(1, 0.5, 1), detail=2)


def build():
    eye(-0.02, -1); eye(0.02, 1)
    lathe([(0.60, -0.06), (0.745, -0.06), (0.765, -0.035), (0.765, 0.035), (0.745, 0.06), (0.60, 0.06)], 'gold', rot=FACE, seg=64)
    for y in (-0.062, 0.062):
        hoop(0.635, 0.022, 'gold', at=(0, y, 0), n=56)
        hoop(0.745, 0.016, 'gold', at=(0, y, 0), n=56, seg=6)
        for i in range(36):
            a = TAU * i / 36
            ball(0.024, ('red', 'teal', 'gold')[i % 3], at=(0.690 * math.cos(a), y * 1.08, 0.690 * math.sin(a)), scale=(1, 0.8, 1), detail=1)
    # filigree: loops with a bead in each
    for i in range(24):
        a = TAU * (i + 0.5) / 24
        hoop(0.066, 0.013, 'gold', at=(0.818 * math.cos(a), 0, 0.818 * math.sin(a)), n=14, seg=6)
        ball(0.026, 'red' if i % 2 else 'teal', at=(0.818 * math.cos(a), 0, 0.818 * math.sin(a)), detail=1)
        ball(0.021, 'gold', at=(0.905 * math.cos(a), 0, 0.905 * math.sin(a)), detail=1)
    arc_words('TURKEY', 0.520, 0.150, 0.045, 'gold', -0.112, middle=-math.pi / 2, spread=1.25)
    for s in (-1, 1):
        for k, a in enumerate((0.12, 0.62, 1.12)):
            t = -math.pi / 2 + s * (1.32 + a * 0.82)
            plate(star(0.034), 0.03, 'gold', at=(0.520 * math.cos(t), -0.100, 0.520 * math.sin(t)), bevel=0.004, res=1)
    # crescent and star as the hanger
    moon = [(0.165 * math.cos(a), 0, 1.075 + 0.165 * math.sin(a)) for a in (math.pi / 2 + 0.55 + (TAU - 1.10) * i / 26 for i in range(27))]
    tube(moon, 0.046, 'red', steps=1, seg=10, taper=lambda t: 0.06 + 0.94 * math.sin(math.pi * t) ** 0.7)
    plate(star(0.092), 0.07, 'gold', at=(0, 0, 1.115), bevel=0.014)
    ball(0.045, 'gold', at=(0, 0, 0.880))
    # three pendants
    for x, n, color, k in ((-0.40, 1, 'red', 0.86), (0, 2, 'red', 1.0), (0.40, 1, 'red', 0.86)):
        z = -math.sqrt(0.90 ** 2 - x * x) - 0.03
        chain((x, 0, z), n)
        z -= n * 0.036 + 0.02
        tulip((x, 0, z), k, color, turn=math.pi)
        for s in (-1, 1):
            leaf(0.13 * k, 0.055, 'green', (x, 0, z), -math.pi / 2 + s * 1.15, thick=0.5)
    for s in (-1, 1):
        chain((s * 0.69, 0, -0.63), 1)
        disc(0.085, 0.045, 'navy', at=(s * 0.69, 0, -0.745), seg=24)
        for y in (-1, 1):
            disc(0.052, 0.02, 'white', at=(s * 0.69, y * 0.026, -0.745), seg=20)
            disc(0.030, 0.02, 'sky', at=(s * 0.69, y * 0.036, -0.745), seg=16, edge=0.005)
            ball(0.015, 'black', at=(s * 0.69, y * 0.046, -0.745), detail=1)
        hoop(0.085, 0.014, 'gold', at=(s * 0.69, 0, -0.745), n=20, seg=6)


if __name__ == '__main__':
    run(build, fit=1.98, lift=0.0)

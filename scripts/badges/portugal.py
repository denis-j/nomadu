"""Portugal: the Tower of Belém, a caravel under the cross of the Order of Christ, the armillary sphere, the rooster of Barcelos."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *


def ring(r, w, mat, rot=(0, 0, 0), flat=1.0, n=36):
    return tube([(r * math.cos(TAU * i / n), 0, r * math.sin(TAU * i / n)) for i in range(n)], w, mat, rot=rot, closed=True, steps=2, seg=8, flat=flat)


def sphere(at, scale):
    p = [ring(0.62, 0.030, 'gold', flat=1.7)]
    p += [ring(0.60, 0.020, 'gold', rot=(0, 0, a)) for a in (0.72, -0.72)]
    tilt = math.radians(-23)
    p.append(ring(0.61, 0.030, 'gold', rot=(math.pi / 2, tilt, 0), flat=1.0))
    for z in (0.33, -0.33):
        c = Matrix.Rotation(tilt, 3, 'Y') @ Vector((0, 0, z))
        o = ring(math.sqrt(0.60 ** 2 - z * z), 0.019, 'gold', rot=(math.pi / 2, tilt, 0)); o.location = c
        p.append(o)
    # the band of the zodiac
    p.append(lathe([(0.590, -0.052), (0.622, -0.052), (0.622, 0.052), (0.590, 0.052), (0.590, -0.052)], 'red', rot=(0.25, math.radians(24), 0), seg=56))
    axis = Matrix.Rotation(tilt, 3, 'Y') @ Vector((0, 0, 1))
    p.append(tube([axis * -0.74, axis * 0.74], 0.017, 'gold', steps=1))
    for s in (-1, 1):
        p.append(ball(0.042, 'gold', at=axis * 0.74 * s))
    group(p, at=at, scale=scale)


def shield(at, scale, rot=(0, 0, 0)):
    def form(w, h, n=8):
        pts = [(-w, h), (w, h)]
        for i in range(n + 1):
            a = -math.pi * i / n
            pts.append((w * math.cos(a), -h * 0.10 + h * 0.90 * math.sin(a)))
        return pts
    p = [plate(form(0.27, 0.31), 0.09, 'gold', bevel=0.020), plate(form(0.235, 0.275), 0.06, 'red', at=(0, -0.030, 0), bevel=0.010),
         plate(form(0.150, 0.180), 0.06, 'silver', at=(0, -0.052, 0.012), bevel=0.012)]
    for x, z in ((0, 0.085), (-0.078, 0.02), (0, 0.02), (0.078, 0.02), (0, -0.062)):
        p.append(plate([(a * 0.12, b * 0.115) for a, b in form(0.25, 0.28, 6)], 0.03, 'blue', at=(x, -0.088, z), bevel=0.006))
        for dx, dz in ((0, 0), (-0.011, 0.012), (0.011, 0.012), (-0.011, -0.012), (0.011, -0.012)):
            p.append(ball(0.0055, 'white', at=(x + dx, -0.106, z + dz), detail=1))
    for x, z in ((-0.192, 0.225), (0, 0.232), (0.192, 0.225), (-0.194, 0.04), (0.194, 0.04), (-0.145, -0.155), (0.145, -0.155)):
        p.append(box((0.044, 0.03, 0.030), 'gold', at=(x, -0.066, z)))
        for dx in (-0.016, 0, 0.016):
            p.append(box((0.011, 0.03, 0.020), 'gold', at=(x + dx, -0.066, z + 0.022)))
    group(p, at=at, scale=scale, rot=rot)


def merlons(w, d, z, size, mat, n):
    """Shields along the parapet, the mark of this tower."""
    p = []
    for side, (a, b) in enumerate(((w, d), (d, w), (w, d), (d, w))):
        turn = Matrix.Rotation(side * math.pi / 2, 3, 'Z')
        for i in range(n):
            u = -1 + (2 * i + 1) / n
            p.append(plate([(-size * 0.36, 0), (size * 0.36, 0), (size * 0.36, size * 0.62), (0, size), (-size * 0.36, size * 0.62)], 0.022, mat,
                           at=turn @ Vector((u * a / 2, -b / 2, z)), rot=(0, 0, side * math.pi / 2), bevel=0.004, res=1))
    return p


def turret(x, y, z, r, h, p):
    p.append(lathe([(0, -h * 0.55), (r * 0.35, -h * 0.42), (r * 1.08, -0.01), (r * 1.08, 0.012), (r, 0.02), (r, h), (r * 1.22, h + 0.012), (r * 1.22, h + 0.03)], 'stone', at=(x, y, z), seg=14))
    p.append(lathe([(r * 1.15, 0), (r * 1.12, r * 0.55), (r * 0.80, r * 1.15), (r * 0.28, r * 1.55), (r * 0.16, r * 1.75), (r * 0.26, r * 1.95), (0, r * 2.35)], 'gold', at=(x, y, z + h + 0.028), seg=14, smooth=60))
    for i in range(4):
        a = TAU * i / 4 + math.pi / 4
        p.append(box((r * 0.42, 0.012, h * 0.46), 'black', at=(x + math.cos(a) * r * 0.97, y + math.sin(a) * r * 0.97, z + h * 0.56), rot=(0, 0, a + math.pi / 2)))


def arch(w, h, mat='black', d=0.02):
    return [(-w, 0), (w, 0), (w, h)] + [(w * math.cos(math.pi * i / 6), h + w * math.sin(math.pi * i / 6)) for i in range(1, 6)] + [(-w, h)]


def tower(at, scale):
    p = []
    # the bastion by the water
    p.append(lathe([(0.43, 0), (0.46, 0.0), (0.46, 0.03), (0.43, 0.05), (0.42, 0.24), (0.45, 0.26), (0.45, 0.30), (0, 0.30)], 'stone', seg=36, power=5, scale=(1, 0.86, 1)))
    p += merlons(0.84, 0.72, 0.29, 0.085, 'stone', 7)
    for x, y in ((-0.42, -0.36), (0.42, -0.36), (-0.42, 0.36), (0.42, 0.36)):
        turret(x, y, 0.24, 0.060, 0.12, p)
    for i in range(5):
        p.append(plate(arch(0.026, 0.04), 0.03, 'black', at=(-0.26 + i * 0.13, -0.365, 0.105)))
        p.append(tube([(-0.26 + i * 0.13 + 0.036 * math.cos(a), -0.372, 0.145 + 0.036 * math.sin(a)) for a in (0, 0.8, 1.57, 2.35, 3.14)], 0.007, 'gold', steps=1, seg=4))
    # rope along the wall
    for z in (0.045, 0.272):
        q = [(math.copysign(1, math.cos(a)) * abs(math.cos(a)) ** 0.4 * 0.435, math.copysign(1, math.sin(a)) * abs(math.sin(a)) ** 0.4 * 0.374, z) for a in (TAU * i / 32 for i in range(32))]
        p.append(tube(q, 0.016, 'gold', closed=True, steps=1, seg=6))
    # the tower
    base, w, d = 0.28, 0.46, 0.42
    p.append(box((w, d, 0.74), 'stone', at=(0, 0.04, base + 0.37)))
    for z in (0.22, 0.46):
        p.append(box((w + 0.03, d + 0.03, 0.022), 'gold', at=(0, 0.04, base + z)))
    p.append(box((w + 0.09, d + 0.09, 0.05), 'stone', at=(0, 0.04, base + 0.745)))
    p += [setattr(o, 'location', o.location + Vector((0, 0.04, 0))) or o for o in merlons(w + 0.08, d + 0.08, base + 0.765, 0.088, 'stone', 5)]
    for x, y in ((-1, -1), (1, -1), (-1, 1), (1, 1)):
        turret(x * (w / 2 + 0.035), 0.04 + y * (d / 2 + 0.035), base + 0.70, 0.062, 0.13, p)
    p.append(box((0.32, 0.29, 0.22), 'stone', at=(0, 0.04, base + 0.86)))
    p.append(box((0.35, 0.32, 0.022), 'gold', at=(0, 0.04, base + 0.965)))
    p += [setattr(o, 'location', o.location + Vector((0, 0.04, 0))) or o for o in merlons(0.33, 0.30, base + 0.97, 0.070, 'stone', 4)]
    for x, y in ((-1, -1), (1, -1), (-1, 1), (1, 1)):
        turret(x * 0.165, 0.04 + y * 0.15, base + 0.945, 0.040, 0.085, p)
    # the loggia, windows, and the cross of the Order of Christ
    y = 0.04 - d / 2
    p.append(box((0.35, 0.10, 0.035), 'stone', at=(0, y - 0.05, base + 0.235)))
    p.append(box((0.36, 0.11, 0.022), 'gold', at=(0, y - 0.05, base + 0.215)))
    p.append(box((0.35, 0.10, 0.030), 'stone', at=(0, y - 0.05, base + 0.415)))
    p.append(box((0.34, 0.02, 0.14), 'black', at=(0, y - 0.005, base + 0.33)))
    for i in range(6):
        p.append(rod(0.011, 0.15, 'gold', at=(-0.16 + i * 0.064, y - 0.088, base + 0.325), seg=6))
    p.append(box((0.35, 0.015, 0.045), 'stone', at=(0, y - 0.092, base + 0.270)))
    for side in range(4):
        turn = Matrix.Rotation(side * math.pi / 2, 3, 'Z')
        reach = d / 2 if side % 2 == 0 else w / 2
        for x in (-0.10, 0.10):
            q = turn @ Vector((x, -reach - 0.002, 0)) + Vector((0, 0.04, base + 0.53))
            p.append(plate(arch(0.030, 0.075), 0.03, 'black', at=q, rot=(0, 0, side * math.pi / 2)))
            p.append(plate(arch(0.044, 0.085), 0.016, 'gold', at=q - Vector((0, 0, 0.012)), rot=(0, 0, side * math.pi / 2)))
    cross((0, y - 0.018, base + 0.655), 0.062, p, back='silver')
    p.append(rod(0.008, 0.26, 'gold', at=(0, 0.04, base + 1.10), seg=6))
    p.append(plate([(0, 0), (0.17, -0.02), (0.165, 0.10), (0, 0.12)], 0.016, 'red', at=(0.004, 0.04, base + 1.10), bevel=0.004))
    p.append(plate([(0, 0), (0.068, -0.008), (0.068, 0.115), (0, 0.12)], 0.022, 'green', at=(0.004, 0.04, base + 1.10), bevel=0.004))
    p.append(ball(0.026, 'gold', at=(0.074, 0.028, base + 1.155), detail=1))
    group(p, at=at, scale=scale, rot=(0, 0, -0.16))


def cross(at, r, p, back=None):
    """The cross with flared arms."""
    if back:
        p.append(lathe([(0, -0.010), (r * 1.25, -0.010), (r * 1.25, 0.010), (0, 0.010)], back, at=at, rot=(math.pi / 2, 0, 0), seg=20))
    for i in range(4):
        p.append(plate([(-r * 0.14, 0), (r * 0.14, 0), (r * 0.17, r * 0.55), (r * 0.46, r), (-r * 0.46, r), (-r * 0.17, r * 0.55)], 0.018, 'red',
                       at=(at[0], at[1] - 0.012, at[2]), rot=(0, TAU * i / 4, 0), bevel=0.003, res=1))


def sail(w, h, belly, at, p, crossed):
    n, bm, sides = 8, bmesh.new(), []
    for back in (0, 0.022):
        grid = []
        for i in range(n + 1):
            v = i / n
            half = w * (0.86 + 0.14 * (1 - v))
            grid.append([])
            for j in range(n + 1):
                u = -1 + 2 * j / n
                swell = belly * (1 - u * u) ** 0.8 * math.sin(math.pi * (0.12 + 0.80 * (1 - v)))
                grid[-1].append(bm.verts.new((u * half, back - swell, v * h + 0.035 * (1 - v) * (1 - u * u))))
        for a, b in zip(grid, grid[1:]):
            for j in range(n):
                bm.faces.new((a[j], a[j + 1], b[j + 1], b[j]))
        sides.append(grid[0] + [r[-1] for r in grid[1:]] + grid[-1][-2::-1] + [r[0] for r in grid[-2:0:-1]])
    for i in range(len(sides[0])):
        j = (i + 1) % len(sides[0])
        bm.faces.new((sides[0][i], sides[0][j], sides[1][j], sides[1][i]))
    p.append(add(bm, 'white', at=at, smooth=70))
    p.append(tube([(at[0] - w * 1.02, at[1], at[2] + h), (at[0] + w * 1.02, at[1], at[2] + h)], 0.013, 'bronze', steps=1))
    if crossed:
        cross((at[0], at[1] - belly * 1.0 - 0.004, at[2] + h * 0.47), crossed, p)


def caravel(at, scale, rot):
    p = []
    bm, rows, n = bmesh.new(), [], 16
    for i in range(n + 1):
        t = -1 + 2 * i / n
        beam = 0.155 * (1 - abs(t) ** 2.6) ** 0.7 + 0.014
        top = 0.19 + 0.13 * max(0, t) ** 2 + 0.20 * max(0, -t) ** 1.7
        keel = 0.07 * abs(t) ** 3
        rows.append([bm.verts.new((t * 0.46 + (0.05 * t if k > 1 else 0), s * beam * wide, keel + (top - keel) * h))
                     for s, seq in ((-1, ((0.10, 0), (0.70, 0.30), (1, 0.68), (0.95, 1))), (1, ((0.95, 1), (1, 0.68), (0.70, 0.30), (0.10, 0)))) for k, (wide, h) in enumerate(seq)])
    for a, b in zip(rows, rows[1:]):
        for j in range(8):
            bm.faces.new((a[j], a[(j + 1) % 8], b[(j + 1) % 8], b[j]))
    bm.faces.new(rows[0]); bm.faces.new(rows[-1])
    p.append(add(bm, 'bronze', smooth=50))
    for s in (-1, 1):
        for h, r, mat in ((0.99, 0.014, 'gold'), (0.66, 0.012, 'gold'), (0.36, 0.009, 'copper')):
            line = []
            for i in range(n + 1):
                t = -1 + 2 * i / n
                beam = 0.155 * (1 - abs(t) ** 2.6) ** 0.7 + 0.018
                top = 0.19 + 0.13 * max(0, t) ** 2 + 0.20 * max(0, -t) ** 1.7
                keel = 0.07 * abs(t) ** 3
                line.append((t * 0.485, s * beam * (0.98 if h > 0.5 else 0.78), keel + (top - keel) * h))
            p.append(tube(line, r, mat, steps=1, seg=5))
        for x in (-0.24, -0.12, 0, 0.12, 0.24):
            p.append(box((0.034, 0.02, 0.028), 'black', at=(x, s * 0.158, 0.150)))
    p.append(box((0.19, 0.20, 0.09), 'copper', at=(-0.375, 0, 0.345)))
    p.append(box((0.21, 0.22, 0.016), 'gold', at=(-0.375, 0, 0.392)))
    for x, h, w, sails in ((-0.27, 0.72, 0.15, ((0.27, 0.40),)), (0.02, 0.98, 0.225, ((0.20, 0.36), (0.62, 0.22))), (0.31, 0.74, 0.16, ((0.23, 0.36),))):
        p.append(rod(0.016, h, 'bronze', at=(x, 0, 0.14 + h / 2), seg=8, top=0.010))
        p.append(ball(0.022, 'gold', at=(x, 0, 0.15 + h), detail=1))
        for i, (z, hh) in enumerate(sails):
            sail(w * (1 if i == 0 else 0.72), hh, 0.075, (x, -0.022, 0.14 + z), p, (0.105 if w > 0.2 else 0.078) if i == 0 else 0.058)
        p.append(plate([(0, 0), (-0.13, 0.030), (0, 0.060)], 0.012, 'red', at=(x, 0, 0.15 + h - 0.065), bevel=0.003, res=1))
    p.append(tube([(0.46, 0, 0.29), (0.66, 0, 0.42)], 0.016, 'bronze', steps=1, taper=lambda t: 1 - 0.4 * t))
    for a, b in (((0.64, 0, 0.41), (0.31, 0, 0.86)), ((0.31, 0, 0.86), (0.02, 0, 1.10)), ((0.02, 0, 1.10), (-0.27, 0, 0.84)), ((-0.27, 0, 0.84), (-0.50, 0, 0.40))):
        p.append(tube([a, b], 0.005, 'gold', steps=1, seg=4))
    group(p, at=at, scale=scale, rot=rot)


def rooster(at, scale, rot):
    p = [lathe([(0.20, 0), (0.21, 0.02), (0.19, 0.045), (0.15, 0.075), (0.06, 0.11), (0.05, 0.20)], 'blue', seg=24)]
    for i in range(8):
        a = TAU * i / 8
        p.append(ball(0.020, ('yellow', 'red')[i % 2], at=(math.cos(a) * 0.172, math.sin(a) * 0.172, 0.062), detail=1))
    side = [(-0.05, 0.16), (0.10, 0.18), (0.20, 0.30), (0.20, 0.46), (0.155, 0.62), (0.165, 0.76), (0.09, 0.84), (0.0, 0.80), (-0.03, 0.66),
            (-0.09, 0.52), (-0.20, 0.52), (-0.24, 0.42), (-0.19, 0.26)]
    p.append(crest(side, 0.20, 'black', (0, 0, 0), 0.070))
    # tail feathers
    for i, (mat, top, out) in enumerate((('red', 0.80, 0.30), ('yellow', 0.735, 0.36), ('green', 0.66, 0.40), ('sky', 0.57, 0.42), ('red', 0.48, 0.41))):
        for y in (-0.030, 0.030):
            p.append(tube([(-0.15, y * 0.5, 0.44), (-0.15 - out * 0.35, y, top - 0.05), (-0.15 - out * 0.75, y * 1.2, top), (-0.15 - out, y * 1.2, top - 0.15)],
                          0.030, mat, seg=6, steps=4, flat=1.2, taper=lambda t: 0.7 + 0.75 * math.sin(t * math.pi * 0.85)))
    # comb, beak, wattle
    for x, z, r in ((0.025, 0.850, 0.046), (0.080, 0.888, 0.054), (0.135, 0.862, 0.044)):
        p.append(ball(r, 'red', at=(x, 0, z), scale=(0.8, 0.6, 1.25)))
    p.append(rod(0.036, 0.095, 'yellow', at=(0.200, 0, 0.765), rot=(0, math.pi / 2 + 0.15, 0), seg=8, top=0.003))
    p.append(ball(0.040, 'red', at=(0.165, 0, 0.690), scale=(0.7, 0.7, 1.35)))
    for s in (-1, 1):
        p.append(ball(0.028, 'white', at=(0.095, s * 0.092, 0.785), scale=(1, 0.5, 1)))
        p.append(ball(0.014, 'black', at=(0.099, s * 0.105, 0.785), detail=1))
        heart = []
        for i in range(20):
            a = TAU * i / 20
            heart.append((0.0058 * 16 * math.sin(a) ** 3, 0.0058 * (13 * math.cos(a) - 5 * math.cos(2 * a) - 2 * math.cos(3 * a) - math.cos(4 * a))))
        p.append(plate(heart, 0.04, 'red', at=(0.045, s * 0.100, 0.36), bevel=0.012))
        p.append(plate([(x * 0.45, z * 0.45) for x, z in heart], 0.03, 'yellow', at=(0.045, s * 0.122, 0.365), bevel=0.005, res=1))
        for x, z, mat in ((-0.09, 0.44, 'yellow'), (-0.13, 0.36, 'white'), (0.05, 0.52, 'yellow'), (0.10, 0.58, 'white'), (0.045, 0.62, 'sky'), (0.15, 0.27, 'yellow'), (-0.06, 0.25, 'white')):
            p.append(ball(0.018, mat, at=(x, s * 0.099, z), scale=(1, 0.6, 1), detail=1))
    group(p, at=at, scale=scale, rot=rot)


def build():
    def tile(x, y):
        box((0.046, 0.022, 0.046), 'sky', at=(x, y, -0.785), rot=(0, math.pi / 4, math.atan2(y / 0.36, x) + math.pi / 2))
    plinth('PORTUGAL', 'blue', stud=tile, size=0.19)
    sea()
    sphere(at=(-0.16, 0.24, 0.30), scale=0.92)
    shield(at=(-0.16, 0.17, 0.46), scale=0.86)
    tower(at=(0.52, 0.06, GROUND + 0.03), scale=0.98)
    caravel(at=(-0.40, -0.17, GROUND + 0.02), scale=0.84, rot=(0, -0.05, -0.12))
    rooster(at=(0.20, -0.40, GROUND + 0.03), scale=0.56, rot=(0, 0, 0.12))


if __name__ == '__main__':
    run(build)

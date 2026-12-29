"""Indonesia: a Komodo dragon on its island, before a volcano and terraces of rice."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

TOP = -0.56


def komodo():
    p, skin = [], 'patina'
    path = [(-0.60, -0.40, 0.055), (-0.50, -0.42, -0.06), (-0.34, -0.42, -0.20), (-0.08, -0.40, -0.255), (0.22, -0.38, -0.265), (0.46, -0.32, -0.30), (0.68, -0.18, -0.38), (0.80, 0.04, -0.44), (0.74, 0.28, -0.48), (0.52, 0.42, -0.50), (0.28, 0.44, -0.50)]
    def girth(t):
        for (a, x), (b, y) in zip(G, G[1:]):
            if t <= b:
                k = (t - a) / (b - a); k = k * k * (3 - 2 * k)
                return x + (y - x) * k
        return G[-1][1]
    G = ((0, 0.62), (0.10, 0.72), (0.22, 1.0), (0.36, 1.18), (0.48, 0.95), (0.62, 0.52), (0.80, 0.30), (1, 0.05))
    p.append(tube(path, 0.150, skin, seg=16, steps=7, taper=girth))
    line = smooth_line(path, 7)
    n = len(line) - 1
    rnd = random.Random(6)
    for i in range(3, n - 2):  # bands of scales, and a ridge along the back
        t = i / n
        r = 0.150 * girth(t)
        d = (line[i + 1] - line[i - 1]).normalized()
        side = d.cross(Vector((0, 0, 1))).normalized()
        up = side.cross(d)
        for a in (0.15, 0.62, 1.09, 1.57, 2.05, 2.52, 2.99):
            q = line[i] + side * math.cos(a + (0.24 if i % 2 else 0)) * r * 0.985 + up * math.sin(a + (0.24 if i % 2 else 0)) * r * 0.985
            p.append(ball(0.021 * (0.5 + 0.5 * girth(t)), ('teal', 'gold', 'patina')[(i + int(a * 2)) % 3], at=q, scale=(1.3, 1.1, 0.8), detail=1))
    # folds at the neck
    for i in (2, 4, 6):
        d = (line[i + 1] - line[i - 1]).normalized()
        o = hoop(0.150 * girth(i / n) * 1.0, 0.022, 'teal', n=20, seg=6)
        o.rotation_mode = 'QUATERNION'; o.rotation_quaternion = d.to_track_quat('Y', 'Z'); o.location = line[i]
        p.append(o)
    # the head
    h = [ball(0.125, skin, at=(0, 0, 0), scale=(1.10, 0.90, 0.82), detail=3), ball(0.105, skin, at=(-0.140, 0, -0.005), scale=(1.55, 0.80, 0.55), detail=3),
         ball(0.088, 'teal', at=(-0.115, 0, -0.070), scale=(1.70, 0.80, 0.36), rot=(0, -0.20, 0), detail=3), ball(0.070, 'red', at=(-0.150, 0, -0.045), scale=(1.65, 0.75, 0.30), rot=(0, -0.10, 0))]
    for s in (-1, 1):
        h.append(ball(0.040, 'gold', at=(-0.045, s * 0.088, 0.052), scale=(1, 0.55, 1)))
        h.append(ball(0.022, 'black', at=(-0.050, s * 0.108, 0.054), scale=(0.75, 0.5, 1.1)))
        h.append(tube([(0.01, s * 0.085, 0.085), (-0.05, s * 0.095, 0.100), (-0.11, s * 0.075, 0.075)], 0.017, 'teal', seg=6, steps=3))
        h.append(ball(0.012, 'black', at=(-0.275, s * 0.040, 0.020), detail=1))
        h.append(ball(0.028, 'teal', at=(0.075, s * 0.100, 0.0), scale=(0.7, 0.4, 1)))
        for i in range(5):
            h.append(rod(0.009, 0.028, 'white', at=(-0.255 + i * 0.045, s * (0.050 + i * 0.006), -0.050), rot=(math.pi, 0, 0), seg=5, top=0.001))
        h.append(tube([(-0.31, 0, -0.055), (-0.37, s * 0.012, -0.065), (-0.415, s * 0.040, -0.045)], 0.014, 'pink', seg=6, steps=3, taper=lambda t: 1.1 - 0.7 * t))
    h.append(tube([(-0.12, 0, -0.050), (-0.24, 0, -0.050), (-0.34, 0, -0.058)], 0.020, 'pink', seg=6, steps=2))
    p += group(h, at=(-0.665, -0.41, 0.120), rot=(0, 0.02, 0.18), scale=1.12)
    # legs
    for x, y, z, s, f in ((-0.32, -0.47, -0.24, -1, -0.10), (0.24, -0.45, -0.30, -1, 0.06), (-0.26, -0.33, -0.24, 1, -0.02), (0.34, -0.26, -0.30, 1, 0.10)):
        k = (x + f, y + s * 0.170, TOP + 0.055)
        p.append(tube([(x, y, z), (x + 0.05, y + s * 0.125, z - 0.045), k], 0.066, skin, seg=10, steps=4, taper=lambda t: 1.25 - 0.45 * t))
        p.append(ball(0.066, skin, at=k, scale=(1.2, 1, 0.6)))
        for i in range(4):
            a = math.pi + (i - 1.5) * 0.42 - s * -0.35
            e = (k[0] + math.cos(a) * 0.115, k[1] + math.sin(a) * 0.115, TOP + 0.030)
            p.append(tube([k, e], 0.024, skin, seg=6, steps=1))
            p.append(tube([e, (e[0] + math.cos(a) * 0.050, e[1] + math.sin(a) * 0.050, TOP + 0.008)], 0.016, 'black', seg=5, steps=1, taper=lambda t: 1.1 - 0.95 * t))
    return group(p, at=(0.10, 0.05, 0.0))


def volcano(at):
    x, y, z = at
    p = []
    def rough(profile, mat, folds, depth):
        o = lathe(profile, mat, seg=56, smooth=50)
        for v in o.data.vertices:
            a = math.atan2(v.co.y, v.co.x); r = math.hypot(v.co.x, v.co.y)
            k = 1 + depth * math.sin(a * folds) * min(1, max(0, (1.12 - v.co.z) * 1.6))
            v.co.x *= k; v.co.y *= k
        p.append(o)
    rough([(0.60, 0), (0.52, 0.12), (0.42, 0.32), (0.32, 0.55), (0.235, 0.80), (0.180, 1.02), (0.150, 1.08), (0.115, 1.05), (0, 1.02)], 'bronze', 11, 0.075)
    p.append(lathe([(0.0, 1.045), (0.125, 1.05), (0.118, 1.075), (0, 1.10)], 'orange', seg=24))
    for a, l in ((-1.75, 0.55), (-1.20, 0.36), (-2.35, 0.40), (1.4, 0.6), (2.1, 0.4), (0.7, 0.35), (-0.5, 0.42), (3.0, 0.38)):
        pts = []
        for i in range(6):
            t = i / 5 * l
            r = 0.158 + 0.215 * t / 0.55 + 0.02
            w = a + 0.10 * math.sin(i * 1.7)
            pts.append((r * math.cos(w), r * math.sin(w), 1.085 - t * 0.98))
        p.append(tube([(0.12 * math.cos(a), 0.12 * math.sin(a), 1.075)] + pts, 0.030, ('red', 'orange')[int(l * 100) % 2], seg=8, steps=3, taper=lambda t: 1.15 - 0.55 * t))
        p.append(ball(0.028, 'yellow', at=pts[-1], detail=1))
    rnd = random.Random(12)
    for i, (dx, dz, r) in enumerate(((0, 1.16, 0.095), (0.07, 1.25, 0.115), (-0.06, 1.30, 0.105), (0.02, 1.39, 0.125), (0.13, 1.42, 0.100), (0.20, 1.50, 0.085))):
        p.append(ball(r, 'foam', at=(dx, rnd.uniform(-0.03, 0.03), dz), detail=2))
    return group(p, at=at, scale=0.94)


def terraces(at, steps, r, turn):
    p = []
    for i in range(steps):
        k = r * (1 - i / (steps + 0.8))
        z = i * 0.085
        o = lathe([(0, z - 0.02), (k, z - 0.02), (k * 1.02, z + 0.03), (k, z + 0.080), (k * 0.94, z + 0.085), (0, z + 0.085)], ('green', 'lime')[i % 2], seg=40)
        for v in o.data.vertices:
            a = math.atan2(v.co.y, v.co.x)
            q = 1 + 0.09 * math.sin(3 * a + turn + i * 0.35) + 0.04 * math.sin(5 * a + i)
            v.co.x *= q; v.co.y *= q
        p.append(o)
    return group(p, at=at)


def palm(at, h, lean):
    x, y, z = at
    top = (x + lean, y, z + h)
    pts = [(x, y, z), (x + lean * 0.15, y, z + h * 0.4), (x + lean * 0.55, y, z + h * 0.75), top]
    tube(pts, 0.036, 'wood', seg=8, steps=4, taper=lambda t: 1.25 - 0.5 * t)
    for q in smooth_line(pts, 4)[1:-1]:
        hoop(0.036, 0.008, 'bronze', at=q, rot=FACE, n=10, seg=4)
    for i in range(8):
        a = TAU * i / 8 + 0.2
        d = (math.cos(a), math.sin(a) * 0.8)
        tube([top, (top[0] + d[0] * 0.14, top[1] + d[1] * 0.14, top[2] + 0.075), (top[0] + d[0] * 0.27, top[1] + d[1] * 0.27, top[2] + 0.03), (top[0] + d[0] * 0.34, top[1] + d[1] * 0.34, top[2] - 0.10)], 0.040, ('green', 'lime')[i % 2], seg=6, steps=3, flat=0.35, taper=lambda t: 0.35 + 1.0 * math.sin(math.pi * min(1, t * 0.95 + 0.05)))
    for i in range(3):
        ball(0.036, 'crust', at=(top[0] + 0.04 * math.cos(i * 2.1), top[1] - 0.03 + 0.03 * math.sin(i * 2.1), top[2] - 0.035), detail=1)


def build():
    lathe([(0, -1.0), (0.90, -1.0), (0.94, -0.98), (0.94, -0.94), (0.89, -0.91), (0.87, -0.74), (0.93, -0.70), (0.93, -0.66), (0, -0.66)], 'red', scale=(1, 0.66, 1), seg=64, power=2.3)
    for z in (-0.965, -0.685):
        lathe([(0.88, z - 0.026), (0.950, z - 0.026), (0.950, z + 0.026), (0.88, z + 0.026)], 'gold', scale=(1, 0.66, 1), seg=64, power=2.3)
    lathe([(0, -0.67), (0.90, -0.67), (0.92, -0.64), (0.88, -0.615), (0, -0.615)], 'sky', scale=(1, 0.66, 1), seg=64, power=2.3)
    lathe([(0, -0.63), (0.85, -0.63), (0.84, -0.595), (0.78, -0.565), (0, TOP)], 'stone', scale=(1, 0.66, 1), seg=64, power=2.3)
    for x, y in around(26, 0.885, 2.3, 0.66):
        ball(0.030, 'foam', at=(x, y, -0.620), scale=(1.4, 1.1, 0.6), detail=1)
    label('INDONESIA', (0, -0.635, -0.825), 0.58, 0.100, 'white', size=0.140, width=0.94)
    bpy.context.scene.objects[-1].data.materials[0] = metal('red')
    volcano((0.10, 0.18, TOP - 0.01))
    terraces((-0.46, 0.20, TOP), 8, 0.36, 0.5)
    terraces((0.56, 0.10, TOP), 3, 0.24, 2.0)
    palm((0.60, 0.06, TOP + 0.24), 0.52, 0.13)
    komodo()


if __name__ == '__main__':
    run(build, fit=1.94, lift=0.0)

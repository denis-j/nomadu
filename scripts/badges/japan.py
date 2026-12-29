"""Japan: a torii in the sea before Mount Fuji and the rising sun, a pagoda, the great wave, cherry blossom."""
import os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *

def sun():
    at, face = (0.02, 0.27, 0.26), (math.pi / 2, 0, 0)
    lathe([(0, -0.045), (0.60, -0.045), (0.63, -0.03), (0.63, 0.03), (0.60, 0.045), (0, 0.075)], 'red', at=at, rot=face, seg=64)
    ring = [(0.665 * math.cos(TAU * i / 32), 0, 0.665 * math.sin(TAU * i / 32)) for i in range(32)]
    tube(ring, 0.052, 'gold', at=at, closed=True, steps=2, seg=10)
    ring = [(0.575 * math.cos(TAU * i / 32), 0, 0.575 * math.sin(TAU * i / 32)) for i in range(32)]
    tube(ring, 0.014, 'gold', at=(at[0], at[1] - 0.052, at[2]), closed=True, steps=2, seg=6)
    # the back shows too when the badge is turned: a mon, five petals in a ring
    for i in range(5):
        a = TAU * i / 5 + math.pi / 2
        ball(0.19, 'gold', at=(at[0] + math.cos(a) * 0.23, at[1] + 0.055, at[2] + 0.20 + math.sin(a) * 0.23),
             scale=(1.0, 0.22, 0.72), rot=(0, -a, 0), detail=2)
    ball(0.085, 'silver', at=(at[0], at[1] + 0.08, at[2] + 0.20), scale=(1, 0.6, 1))


def fuji():
    rings, seg, height, radius = 15, 78, 1.06, 0.78
    bm = bmesh.new()
    rows = []
    for i in range(rings):
        t = i / (rings - 1)
        r = 0.105 + (radius - 0.105) * t
        z = height * (1 - t) ** 1.45
        row = []
        for j in range(seg):
            a = TAU * j / seg
            ridge = math.sin(a * 13 + 1.3 * math.sin(a * 3)) * 0.5 + math.sin(a * 21 + 2) * 0.3
            k = 1 + ridge * 0.075 * min(1, t * 3) * (1 - 0.35 * t)
            lip = 0.009 * math.sin(a * 3 + 1) if i == 0 else 0
            row.append(bm.verts.new((r * k * math.cos(a), r * k * math.sin(a) * 0.46, z + lip)))
        rows.append(row)
    snow = []
    for i in range(rings - 1):
        for j in range(seg):
            f = bm.faces.new((rows[i][j], rows[i + 1][j], rows[i + 1][(j + 1) % seg], rows[i][(j + 1) % seg]))
            a = TAU * (j + 0.5) / seg
            line = 3.7 + 2.0 * math.sin(a * 13 + 1.3 * math.sin(a * 3)) + 0.9 * math.sin(a * 5)
            f.material_index = 1 if i < line else 0
    dip = bm.verts.new((0, 0, height - 0.06))
    for j in range(seg):
        bm.faces.new((rows[0][j], rows[0][(j + 1) % seg], dip)).material_index = 1
    me = bpy.data.meshes.new('fuji')
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me); bm.free()
    me.materials.append(metal('blue')); me.materials.append(metal('silver'))
    add(me, 'blue', at=(-0.13, 0.06, GROUND), smooth=70)


def roof(w, eave, rise, mat='red', rib='gold'):
    """A square roof with corners that sweep up, ribs down each side, and a gilded edge."""
    parts, n, m = [], 10, 5
    bm = bmesh.new()
    grid = []
    for i in range(m + 1):
        t = i / m
        half = w * 0.36 + (eave - w * 0.36) * t
        row = []
        for side in range(4):
            for j in range(n):
                u = -1 + 2 * j / n
                z = rise * (1 - t) ** 1.7 + 0.30 * rise * abs(u) ** 3.2 * t ** 2
                out = half * (1 + 0.05 * abs(u) ** 4 * t)
                p = Vector((u * out, -out, z))
                p.rotate(Matrix.Rotation(side * math.pi / 2, 3, 'Z'))
                row.append(bm.verts.new(p))
        grid.append(row)
    k = 4 * n
    for a, b in zip(grid, grid[1:]):
        for j in range(k):
            bm.faces.new((a[j], b[j], b[(j + 1) % k], a[(j + 1) % k]))
    low = [bm.verts.new(v.co + Vector((0, 0, -0.030))) for v in grid[-1]]
    mid = [bm.verts.new(Vector((v.co.x * 0.6, v.co.y * 0.6, -0.012))) for v in grid[-1]]
    for j in range(k):
        bm.faces.new((grid[-1][j], low[j], low[(j + 1) % k], grid[-1][(j + 1) % k]))
        bm.faces.new((low[j], mid[j], mid[(j + 1) % k], low[(j + 1) % k]))
    bm.faces.new(mid); bm.faces.new(grid[0])
    parts.append(add(bm, mat, smooth=50))
    for side in range(4):
        turn = Matrix.Rotation(side * math.pi / 2, 3, 'Z')
        for u in (-1, -0.6, -0.2, 0.2, 0.6):
            line = []
            for i in range(m + 1):
                t = i / m
                half = w * 0.36 + (eave - w * 0.36) * t
                z = rise * (1 - t) ** 1.7 + 0.30 * rise * abs(u) ** 3.2 * t ** 2
                out = half * (1 + 0.05 * abs(u) ** 4 * t)
                line.append(turn @ Vector((u * out, -out, z + 0.004)))
            corner = u == -1
            if corner:
                line.append(line[-1] + (line[-1] - line[-2]) * 0.30 + Vector((0, 0, 0.022)))
            parts.append(tube(line, 0.0135 if corner else 0.0075, rib, steps=1, seg=6 if corner else 4))
    return parts


def pagoda(at, scale):
    parts, z, w = [], 0.0, 0.40
    parts += [box((0.60, 0.60, 0.05), 'stone', at=(0, 0, 0.025)), box((0.52, 0.52, 0.04), 'stone', at=(0, 0, 0.07))]
    z = 0.09
    for tier in range(5):
        h = 0.175 - tier * 0.008
        parts.append(box((w * 0.80, w * 0.80, h), 'gold', at=(0, 0, z + h / 2)))
        for side in range(4):
            turn = Matrix.Rotation(side * math.pi / 2, 3, 'Z')
            yaw = (0, 0, side * math.pi / 2)
            for u in (-1, -0.36, 0.36, 1):
                parts.append(rod(0.016, h, 'red', at=turn @ Vector((u * w * 0.40, -w * 0.40, z + h / 2)), seg=6))
            parts.append(box((w * 0.20, 0.02, h * 0.62), 'black', at=turn @ Vector((0, -w * 0.405, z + h * 0.36)), rot=yaw))
            if tier:
                parts.append(box((w * 1.06, 0.014, 0.014), 'red', at=turn @ Vector((0, -w * 0.53, z + 0.050)), rot=yaw))
                for u in (-0.9, -0.45, 0, 0.45, 0.9):
                    parts.append(box((0.011, 0.011, 0.05), 'red', at=turn @ Vector((u * w * 0.53, -w * 0.53, z + 0.025))))
        if tier:
            parts.append(box((w * 1.10, w * 1.10, 0.018), 'gold', at=(0, 0, z)))
        z += h
        top = tier == 4
        rise = 0.17 if top else 0.098
        parts += group(roof(w * (0.10 if top else 0.82), w * 0.93, rise), at=(0, 0, z))
        z += rise * (1 if top else 0.93)
        w *= 0.90
    spire = [(0.036, 0), (0.036, 0.02), (0.014, 0.035)]
    for i in range(6):
        y = 0.06 + i * 0.034
        r = 0.034 - i * 0.003
        spire += [(0.011, y - 0.010), (r, y - 0.005), (r, y + 0.005), (0.011, y + 0.010)]
    spire += [(0.010, 0.27), (0.024, 0.292), (0.016, 0.315), (0, 0.35)]
    parts.append(lathe(spire, 'gold', at=(0, 0, z - 0.012), seg=12))
    return group(parts, at=at, rot=(0, 0, math.radians(16)), scale=scale)


def torii(at, scale):
    parts = []
    for s in (-1, 1):
        parts.append(rod(0.050, 0.80, 'red', at=(s * 0.30, 0, 0.40), rot=(0, -s * 0.055, 0), seg=16, top=0.042))
        parts.append(lathe([(0.075, 0), (0.078, 0.10), (0.062, 0.125)], 'black', at=(s * 0.322, 0, 0), seg=16))
        parts.append(lathe([(0.062, 0), (0.066, 0.014), (0.062, 0.028)], 'gold', at=(s * 0.281, 0, 0.735), seg=16))
        parts.append(box((0.045, 0.030, 0.085), 'gold', at=(s * 0.385, 0, 0.600)))
    parts.append(box((0.92, 0.062, 0.070), 'red', at=(0, 0, 0.600)))
    parts.append(box((0.10, 0.045, 0.15), 'gold', at=(0, -0.01, 0.705)))
    parts.append(box((0.066, 0.02, 0.11), 'black', at=(0, -0.034, 0.705)))
    for z0, half, h, d, mat, lift in ((0.775, 0.53, 0.062, 0.080, 'red', 0.055), (0.836, 0.60, 0.046, 0.125, 'black', 0.080)):
        bm, rows = bmesh.new(), []
        for i in range(17):
            u = -1 + i / 8
            z = z0 + lift * abs(u) ** 2.4
            x = u * half
            lean = u * 0.03
            rows.append([bm.verts.new(q) for q in ((x, -d / 2, z), (x, d / 2, z), (x + lean, d / 2, z + h), (x + lean, -d / 2, z + h))])
        for a, b in zip(rows, rows[1:]):
            for j in range(4):
                bm.faces.new((a[j], a[(j + 1) % 4], b[(j + 1) % 4], b[j]))
        bm.faces.new(rows[0]); bm.faces.new(rows[-1])
        parts.append(add(bm, mat, smooth=40))
    # the straw rope with its paper streamers
    parts.append(tube([(-0.285, -0.05, 0.545), (-0.14, -0.062, 0.475), (0, -0.066, 0.455), (0.14, -0.062, 0.475), (0.285, -0.05, 0.545)],
                      0.027, 'yellow', seg=8, taper=lambda t: 0.6 + 0.4 * math.sin(t * math.pi)))
    for x, z in ((-0.15, 0.46), (0, 0.435), (0.15, 0.46)):
        zig = [(0, 0), (0.042, 0), (0.042, -0.045), (0.058, -0.045), (0.058, -0.10), (0.022, -0.10), (0.022, -0.055), (0, -0.055)]
        parts.append(plate([(p[0] - 0.028, p[1]) for p in zig], 0.014, 'white', at=(x, -0.075, z)))
    return group(parts, at=at, scale=scale)


def wave(at, scale):
    """The great wave: a body that curls over, silver ribs along it and claws of foam."""
    parts = []
    body = [(-0.42, 0.0), (-0.43, 0.30), (-0.34, 0.60), (-0.14, 0.82), (0.12, 0.88), (0.32, 0.76), (0.40, 0.58),
            (0.30, 0.62), (0.16, 0.64), (0.04, 0.54), (0.01, 0.38), (0.10, 0.20), (0.34, 0.07), (0.62, 0.0)]
    parts.append(crest(body, 0.24, 'blue', (0, 0, 0), 0.075))
    for k, (r, mat) in enumerate(((0.020, 'silver'), (0.018, 'sky'), (0.018, 'silver'))):
        off = 0.085 + k * 0.088
        line = []
        for x, z in ((0.44, 0.0), (0.18, 0.09), (0.0, 0.24), (-0.075, 0.42), (-0.03, 0.59), (0.10, 0.705), (0.24, 0.70)):
            cx, cz = 0.30, 0.42
            d = Vector((x - cx, z - cz)); d.normalize()
            line.append((x + d.x * off * 0.72, 0, max(0.0, z + d.y * off * 0.62)))
        for y in (-0.122, 0.122):
            parts.append(tube([(p[0], y, p[2]) for p in line], r, mat, steps=4, seg=6, taper=lambda t: 1.15 - 0.75 * t))
    # foam: a white lip with fingers that reach down
    lip = [(-0.36, 0.60), (-0.15, 0.835), (0.12, 0.905), (0.34, 0.785), (0.43, 0.585)]
    parts.append(tube([(x, 0, z) for x, z in lip], 0.066, 'white', seg=10, steps=5, taper=lambda t: 0.45 + 0.75 * t))
    rnd = random.Random(3)
    soft = smooth_line([(x, 0, z) for x, z in lip], 6)
    for i, p in enumerate(soft[4:]):
        t = i / (len(soft) - 5)
        for y in (-0.085, 0.085, 0.0):
            r = (0.030 + 0.030 * t) * rnd.uniform(0.8, 1.2)
            parts.append(ball(r, 'white', at=(p.x + rnd.uniform(-0.02, 0.02), y * rnd.uniform(0.7, 1.15), p.z + rnd.uniform(-0.01, 0.045)), detail=1))
    for x, z, dx, dz in ((0.43, 0.60, 0.05, -0.17), (0.35, 0.64, -0.01, -0.17), (0.26, 0.67, -0.05, -0.14), (0.47, 0.67, 0.12, -0.10), (0.17, 0.68, -0.05, -0.10)):
        for y in (-0.06, 0.06):
            parts.append(tube([(x, y, z), (x + dx * 0.7, y * 1.25, z + dz * 0.5), (x + dx * 0.55, y * 1.35, z + dz)], 0.030, 'white', seg=6, steps=3,
                              taper=lambda t: 1.1 - 0.85 * t))
    for x, z, r in ((0.56, 0.72, 0.030), (0.62, 0.60, 0.022), (0.52, 0.84, 0.020)):
        parts.append(ball(r, 'white', at=(x, -0.05, z), detail=1))
    return group(parts, at=at, scale=scale)


def cherry():
    branch = [(0.86, -0.22, GROUND + 0.02), (0.93, -0.27, -0.30), (0.86, -0.30, -0.08), (0.94, -0.26, 0.14), (0.84, -0.20, 0.34)]
    tube(branch, 0.034, 'bronze', seg=8, steps=5, taper=lambda t: 1.15 - 0.75 * t)
    tube([(0.88, -0.29, -0.10), (0.74, -0.38, -0.04), (0.62, -0.42, -0.10)], 0.019, 'bronze', seg=6, taper=lambda t: 1.1 - 0.7 * t)
    tube([(0.92, -0.27, -0.28), (0.78, -0.40, -0.28), (0.66, -0.45, -0.34)], 0.018, 'bronze', seg=6, taper=lambda t: 1.1 - 0.7 * t)
    spots = [(0.62, -0.45, -0.10, 0.085), (0.75, -0.42, -0.02, 0.078), (0.88, -0.36, 0.02, 0.070), (0.65, -0.49, -0.33, 0.082),
             (0.80, -0.44, -0.25, 0.075), (0.93, -0.33, -0.20, 0.070), (0.95, -0.30, 0.18, 0.068), (0.84, -0.25, 0.36, 0.074), (0.93, -0.22, 0.30, 0.055)]
    for i, (x, y, z, r) in enumerate(spots):
        blossom(r, at=(x, y, z), rot=(0.15, i * 0.9, (i % 3 - 1) * 0.35 + (0.35 if x > 0.85 else 0)), color='pink' if i % 3 else 'white')


def build():
    plinth('JAPAN', 'red')
    for x in (-0.50, 0.50):
        blossom(0.052, at=(x, -0.635, -0.785))
    sea(); sun(); fuji()
    pagoda(at=(0.56, 0.02, GROUND + 0.02), scale=0.98)
    torii(at=(-0.04, -0.37, GROUND + 0.02), scale=0.66)
    wave(at=(-0.60, -0.16, GROUND + 0.01), scale=0.92)
    cherry()


if __name__ == '__main__':
    run(build)

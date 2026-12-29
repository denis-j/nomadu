"""
The kit every badge is built with: shapes, metals, and the way to a small GLB.

A badge is a real little sculpture, not a coin with a picture pressed into it.
Each country's file only builds shapes; `finish()` joins them, bakes the soft
edges, the hammered surface and the dark patina in the hollows into one set of
textures, and writes a GLB of the size the app can carry.

Front is -Y and up is +Z (the export turns that into the app's axes).
"""
import bpy, bmesh, math, os, random, sys
from mathutils import Vector, Matrix
from mathutils.bvhtree import BVHTree

TAU = math.tau

# name: (linear color, roughness, hammered)
METALS = {
    'gold':    ((0.95, 0.58, 0.17), 0.24, 1.0),
    'bronze':  ((0.62, 0.27, 0.085), 0.30, 1.2),
    'copper':  ((0.90, 0.36, 0.17), 0.26, 1.0),
    'silver':  ((0.88, 0.89, 0.92), 0.20, 1.0),
    'white':   ((0.96, 0.95, 0.93), 0.34, 0.6),
    'red':     ((0.72, 0.018, 0.022), 0.26, 0.6),
    'black':   ((0.035, 0.035, 0.045), 0.30, 0.6),
    'blue':    ((0.012, 0.10, 0.48), 0.24, 0.6),
    'sky':     ((0.05, 0.36, 0.72), 0.26, 0.6),
    'teal':    ((0.01, 0.42, 0.40), 0.26, 0.6),
    'green':   ((0.02, 0.36, 0.10), 0.28, 0.8),
    'lime':    ((0.22, 0.55, 0.06), 0.30, 0.8),
    'pink':    ((0.92, 0.30, 0.42), 0.30, 0.4),
    'orange':  ((0.95, 0.27, 0.02), 0.28, 0.5),
    'yellow':  ((0.98, 0.66, 0.05), 0.28, 0.5),
    'stone':   ((0.80, 0.62, 0.38), 0.36, 1.4),
    'navy':    ((0.008, 0.028, 0.20), 0.22, 0.5),
    'wood':    ((0.30, 0.105, 0.035), 0.40, 1.4),
    'patina':  ((0.13, 0.50, 0.40), 0.36, 1.0),
    'beer':    ((0.78, 0.23, 0.008), 0.16, 0.4),
    'amber':   ((0.98, 0.42, 0.015), 0.16, 0.3),
    'foam':    ((0.97, 0.95, 0.90), 0.50, 0.9),
    'dough':   ((0.95, 0.66, 0.34), 0.36, 0.7),
    'crust':   ((0.66, 0.23, 0.045), 0.30, 0.8),
}


def reset():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    random.seed(7)


def metal(name):
    m = bpy.data.materials.get(name)
    if not m:
        m = bpy.data.materials.new(name)
        m.use_nodes = True
    return m


def add(bm_or_mesh, mat, name='part', at=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), smooth=40):
    if isinstance(bm_or_mesh, bmesh.types.BMesh):
        bmesh.ops.recalc_face_normals(bm_or_mesh, faces=bm_or_mesh.faces)
        me = bpy.data.meshes.new(name)
        bm_or_mesh.to_mesh(me)
        bm_or_mesh.free()
    else:
        me = bm_or_mesh
    ob = bpy.data.objects.new(name, me)
    bpy.context.collection.objects.link(ob)
    if not me.materials:
        me.materials.append(metal(mat))
    ob.location, ob.rotation_euler, ob.scale = at, rot, scale if hasattr(scale, '__len__') else (scale,) * 3
    me.shade_smooth()
    me.set_sharp_from_angle(angle=math.radians(smooth))
    return ob


def box(size, mat, at=(0, 0, 0), rot=(0, 0, 0), taper=1.0):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        k = taper if v.co.z > 0 else 1
        v.co = Vector((v.co.x * size[0] * k, v.co.y * size[1] * k, v.co.z * size[2]))
    return add(bm, mat, at=at, rot=rot)


def rod(r, h, mat, at=(0, 0, 0), rot=(0, 0, 0), seg=12, top=None):
    bm = bmesh.new()
    bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r if top is None else top, depth=h)
    return add(bm, mat, at=at, rot=rot)


def ball(r, mat, at=(0, 0, 0), scale=(1, 1, 1), rot=(0, 0, 0), detail=2):
    bm = bmesh.new()
    bmesh.ops.create_icosphere(bm, subdivisions=detail, radius=r)
    return add(bm, mat, at=at, rot=rot, scale=scale, smooth=180)


def lathe(profile, mat, at=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1), seg=48, power=2.0, smooth=40):
    """A profile of (radius, height) turned around Z. `power` above 2 squares the outline off."""
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        if r < 1e-6:
            rings.append([bm.verts.new((0, 0, z))])
            continue
        ring = []
        for i in range(seg):
            a = TAU * i / seg
            c, s = math.cos(a), math.sin(a)
            k = (abs(c) ** power + abs(s) ** power) ** (-1 / power)
            ring.append(bm.verts.new((r * c * k, r * s * k, z)))
        rings.append(ring)
    for a, b in zip(rings, rings[1:]):
        for i in range(seg):
            j = (i + 1) % seg
            if len(a) == 1 and len(b) == 1:
                continue
            if len(a) == 1:
                bm.faces.new((a[0], b[i], b[j]))
            elif len(b) == 1:
                bm.faces.new((a[i], a[j], b[0]))
            else:
                bm.faces.new((a[i], a[j], b[j], b[i]))
    for ring in (rings[0], rings[-1]):
        if len(ring) > 1:
            bm.faces.new(ring)
    return add(bm, mat, at=at, rot=rot, scale=scale, smooth=smooth)


def smooth_line(points, steps=6, closed=False):
    """Catmull-Rom through the points."""
    p = [Vector(q) for q in points]
    n = len(p)
    out = []
    for i in range(n if closed else n - 1):
        a, b, c, d = ((p[(i + k) % n] for k in (-1, 0, 1, 2)) if closed
                      else (p[max(0, i - 1)], p[i], p[i + 1], p[min(n - 1, i + 2)]))
        for s in range(steps):
            t = s / steps
            out.append(0.5 * ((2 * b) + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3))
    if not closed:
        out.append(p[-1])
    return out


def tube(points, r, mat, at=(0, 0, 0), rot=(0, 0, 0), seg=8, steps=6, taper=None, closed=False, flat=1.0, scale=(1, 1, 1)):
    """A round bar along a soft line. `taper(t)` scales the radius, `flat` squeezes it in Y."""
    line = smooth_line(points, steps, closed)
    bm = bmesh.new()
    rings = []
    n = len(line)
    for i, q in enumerate(line):
        d = (line[(i + 1) % n] - line[i - 1]) if closed else (line[min(n - 1, i + 1)] - line[max(0, i - 1)])
        d.normalize()
        side = d.cross(Vector((0, 1, 0)))
        if side.length < 0.05:
            side = d.cross(Vector((1, 0, 0)))
        side.normalize()
        up = side.cross(d)
        k = r * (taper(i / (n - 1)) if taper else 1)
        rings.append([bm.verts.new(q + side * math.cos(TAU * j / seg) * k + up * math.sin(TAU * j / seg) * k * flat) for j in range(seg)])
    pairs = list(zip(rings, rings[1:])) + ([(rings[-1], rings[0])] if closed else [])
    for a, b in pairs:
        for j in range(seg):
            bm.faces.new((a[j], a[(j + 1) % seg], b[(j + 1) % seg], b[j]))
    if not closed:
        bm.faces.new(rings[0])
        bm.faces.new(rings[-1])
    return add(bm, mat, at=at, rot=rot, scale=scale, smooth=60)


def plate(outline, depth, mat, at=(0, 0, 0), rot=(0, 0, 0), bevel=0.0, holes=(), res=2, scale=(1, 1, 1)):
    """An outline in (x, z), as thick as `depth`, with puffed edges."""
    cu = bpy.data.curves.new('plate', 'CURVE')
    cu.dimensions, cu.fill_mode = '2D', 'BOTH'
    cu.extrude, cu.bevel_depth, cu.bevel_resolution = max(0, depth / 2 - bevel), bevel, res
    cu.offset = -bevel
    for ring in (outline, *holes):
        sp = cu.splines.new('POLY')
        sp.points.add(len(ring) - 1)
        for pt, q in zip(sp.points, ring):
            pt.co = (q[0], q[1], 0, 1)
        sp.use_cyclic_u = True
    return _from_curve(cu, mat, at, rot, scale)


def _from_curve(cu, mat, at, rot, scale=(1, 1, 1)):
    tmp = bpy.data.objects.new('tmp', cu)
    bpy.context.collection.objects.link(tmp)
    bpy.context.view_layer.update()
    me = bpy.data.meshes.new_from_object(tmp.evaluated_get(bpy.context.evaluated_depsgraph_get()))
    bpy.data.objects.remove(tmp)
    me.materials.clear()
    # drawn in XY, stood up to face -Y
    me.transform(Matrix.Rotation(math.pi / 2, 4, 'X'))
    bm = bmesh.new()
    bm.from_mesh(me)
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
    bpy.data.meshes.remove(me)
    return add(bm, mat, at=at, rot=rot, scale=scale, smooth=50)


FONT = '/System/Library/Fonts/Supplemental/Copperplate.ttc'


def words(text, size, depth, mat, at=(0, 0, 0), rot=(0, 0, 0), bevel=0.006, spacing=1.0, font=FONT, width=None):
    cu = bpy.data.curves.new('words', 'FONT')
    cu.body, cu.size, cu.align_x, cu.align_y = text, size, 'CENTER', 'CENTER'
    cu.extrude, cu.bevel_depth, cu.bevel_resolution, cu.resolution_u = depth / 2, bevel, 1, 3
    cu.offset = 0.004
    cu.space_character = spacing
    if font and os.path.exists(font):
        cu.font = bpy.data.fonts.load(font, check_existing=True)
    ob = _from_curve(cu, mat, at, rot)
    if width:
        ob.scale[0] = width / ob.dimensions[0]
    return ob


def oval(rx, rz, seg=48, power=2.0):
    out = []
    for i in range(seg):
        c, s = math.cos(TAU * i / seg), math.sin(TAU * i / seg)
        k = (abs(c) ** power + abs(s) ** power) ** (-1 / power)
        out.append((rx * c * k, rz * s * k))
    return out


def group(objects, at=(0, 0, 0), rot=(0, 0, 0), scale=1.0):
    """Moves parts that were built around the origin into place together."""
    m = Matrix.Translation(at) @ Matrix.Rotation(rot[2], 4, 'Z') @ Matrix.Rotation(rot[1], 4, 'Y') @ Matrix.Rotation(rot[0], 4, 'X') @ Matrix.Diagonal((scale, scale, scale, 1))
    bpy.context.view_layer.update()
    for ob in objects:
        ob.matrix_world = m @ ob.matrix_world
    return objects


# ─── Flat things that face the front ──────────────────────────────────────────

FACE = (math.pi / 2, 0, 0)  # turns a lathe so that its +Z looks at the viewer


def hoop(r, w, mat, at=(0, 0, 0), rot=(0, 0, 0), flat=1.0, n=48, seg=8):
    return tube([(r * math.cos(TAU * i / n), 0, r * math.sin(TAU * i / n)) for i in range(n)], w, mat, at=at, rot=rot, closed=True, steps=1, seg=seg, flat=flat)


def disc(r, depth, mat, at=(0, 0, 0), edge=0.015, seg=56, dome=0.0):
    d, edge = depth / 2, min(edge, depth * 0.4)
    top = [(r * math.cos(t), d + dome * math.sin(t)) for t in (0.35, 0.75, 1.15)] if dome else []
    return lathe([(0, -d), (r - edge, -d), (r, -d + edge), (r, d - edge), (r - edge, d)] + top + [(0, d + dome)], mat, at=at, rot=FACE, seg=seg)


def star(r, inner=0.40, n=5, turn=0.0):
    return [((r if i % 2 == 0 else r * inner) * math.cos(math.pi / 2 + turn + math.pi * i / n), (r if i % 2 == 0 else r * inner) * math.sin(math.pi / 2 + turn + math.pi * i / n)) for i in range(2 * n)]


def arc_words(text, r, size, depth, mat, y, middle=math.pi / 2, spread=1.0, bevel=0.005):
    """Letters along a circle: over the top, or along the bottom when `middle` is below."""
    wide = {'I': 0.55, 'M': 1.2, 'W': 1.3, ' ': 0.6, 'J': 0.8, 'L': 0.9}
    steps = [wide.get(c, 1.0) * size * 0.78 * spread / r for c in text]
    under = math.sin(middle) < 0
    a, out = (-sum(steps) / 2 if under else sum(steps) / 2), []
    for c, w in zip(text, steps):
        mid = middle + a + (w / 2 if under else -w / 2)
        a += w if under else -w
        if c != ' ':
            out.append(words(c, size, depth, mat, at=(r * math.cos(mid), y, r * math.sin(mid)), rot=(0, (-math.pi / 2 if under else math.pi / 2) - mid, 0), bevel=bevel))
    return out


def round_words(text, r, z, size, depth, mat, spread=1.0, middle=0.0, bevel=0.005, squash=1.0):
    """Letters around an upright cylinder, read from the front; `squash` is its depth over its width."""
    wide = {'I': 0.55, 'M': 1.2, 'W': 1.3, ' ': 0.6, 'J': 0.8, 'L': 0.9}
    steps = [wide.get(c, 1.0) * size * 0.78 * spread / r for c in text]
    a, out = middle - sum(steps) / 2, []
    for c, w in zip(text, steps):
        m = a + w / 2
        a += w
        if c != ' ':
            out.append(words(c, size, depth, mat, at=(r * math.sin(m), -r * squash * math.cos(m), z), rot=(0, 0, math.atan2(squash * math.sin(m), math.cos(m))), bevel=bevel))
    return out


def label(text, at, w, h, inside, trim='gold', size=0.15, width=None):
    """A small enamel plate with the name."""
    x, y, z = at
    return [plate(oval(w, h, 36, 5), 0.07, trim, at=(x, y, z), bevel=0.016),
            plate(oval(w - 0.035, h - 0.030, 36, 5), 0.05, inside, at=(x, y - 0.025, z), bevel=0.008),
            words(text, size, 0.045, trim, at=(x, y - 0.053, z - 0.003), spacing=1.1, width=width)]


def leaf(length, width, mat, at, turn, lean=0.0, thick=0.35, detail=2):
    """A leaf that starts at `at` and points along the angle `turn` in the front plane."""
    d = Vector((math.cos(turn), -math.sin(lean), math.sin(turn)))
    return ball(1, mat, at=Vector(at) + d * length / 2, scale=(width / 2, width / 2 * thick, length / 2), rot=(0, math.pi / 2 - turn, 0), detail=detail)


def laurel(r, start, end, mat, y, n=9, length=0.17, width=0.07, berry=None):
    """A branch along a circle with leaves on both sides."""
    out = [tube([(r * math.cos(start + (end - start) * i / 8), y, r * math.sin(start + (end - start) * i / 8)) for i in range(9)], 0.014, mat, steps=1, seg=6)]
    way = 1 if end > start else -1
    for i in range(n):
        a = start + (end - start) * (i + 0.5) / n
        p = (r * math.cos(a), y, r * math.sin(a))
        for s in (-1, 1):
            out.append(leaf(length * (1 - 0.35 * i / n), width, mat, p, a + way * math.pi / 2 + s * 0.55, lean=0.25))
        if berry and i % 2:
            out.append(ball(0.024, berry, at=(p[0], y - 0.03, p[2]), detail=1))
    return out


def loft(sections, mat, at=(0, 0, 0), rot=(0, 0, 0), smooth=50, caps=True):
    """A skin over rings of points, all with the same number of them."""
    bm = bmesh.new()
    rings = [[bm.verts.new(p) for p in ring] for ring in sections]
    n = len(rings[0])
    for a, b in zip(rings, rings[1:]):
        for j in range(n):
            bm.faces.new((a[j], a[(j + 1) % n], b[(j + 1) % n], b[j]))
    if caps:
        bm.faces.new(rings[0]); bm.faces.new(rings[-1])
    return add(bm, mat, at=at, rot=rot, smooth=smooth)


# ─── What several badges share ────────────────────────────────────────────────

GROUND = -0.56  # the top of the plinth


def around(n, r, power=2.6, depth=0.60):
    """Points along the plinth's outline, evenly by angle."""
    for i in range(n):
        c, s = math.cos(TAU * i / n), math.sin(TAU * i / n)
        k = (abs(c) ** power + abs(s) ** power) ** (-1 / power)
        yield r * c * k, r * s * k * depth


def plinth(name, plate_metal, body='bronze', trim='gold', size=0.215, stud=None):
    """The foot every badge stands on, with its name on a plate."""
    lathe([(0.86, -1.0), (0.97, -1.0), (1.0, -0.975), (1.0, -0.93), (0.95, -0.90), (0.915, -0.87), (0.90, -0.70),
           (0.925, -0.665), (0.975, -0.64), (0.985, -0.60), (0.965, -0.575), (0.90, GROUND)],
          body, scale=(1, 0.60, 1), seg=72, power=2.6)
    plate(oval(0.62, 0.140, 40, 5), 0.09, trim, at=(0, -0.565, -0.785), bevel=0.018)
    plate(oval(0.575, 0.105, 40, 5), 0.05, plate_metal, at=(0, -0.600, -0.785), bevel=0.008)
    words(name, size, 0.05, trim, at=(0, -0.630, -0.790), spacing=1.12, width=min(0.84, 0.128 * len(name)))
    for x, y in around(40, 0.93):
        if y < -0.3 and abs(x) < 0.68:
            continue
        if stud:
            stud(x, y)
        else:
            ball(0.026, trim, at=(x, y, -0.785), detail=1)


def blossom(r, at, rot=(0, 0, 0), color='pink'):
    parts = []
    for i in range(5):
        a = TAU * i / 5 + math.pi / 2
        parts.append(ball(r * 0.60, color, at=(math.cos(a) * r * 0.62, 0, math.sin(a) * r * 0.62),
                          scale=(1.05, 0.42, 0.80), rot=(0, -a, 0), detail=1))
    parts.append(ball(r * 0.27, 'gold', at=(0, -r * 0.26, 0), detail=1))
    return group(parts, at=at, rot=rot)


def crest(points, thick, mat, at, bevel):
    return plate([(p.x, p.y) for p in smooth_line([(x, z, 0) for x, z in points], 5, closed=True)], thick, mat, at=at, bevel=bevel, res=2)


def sea():
    """Low swells across the front, in seigaiha arcs, so the torii stands in water."""
    lathe([(0.90, GROUND - 0.01), (0.89, GROUND + 0.03), (0.80, GROUND + 0.05), (0, GROUND + 0.05)], 'sky', scale=(1, 0.585, 1), seg=60, power=2.6)
    rnd = random.Random(5)
    for row, (y, xs) in enumerate(((-0.455, 9), (-0.375, 9), (0.40, 9))):
        for i in range(xs):
            x = -0.62 + i * 1.30 / (xs - 1) + (0.07 if row % 2 else 0)
            for r, mat in ((0.095, 'silver'), (0.055, 'white')):
                arc = [(x + r * math.cos(a), y, GROUND + 0.018 + r * 0.95 * math.sin(a)) for a in (0, 0.63, 1.26, 1.88, 2.51, 3.14)]
                tube(arc, 0.0125, mat, steps=2, seg=5)


# ─── From shapes to a GLB ─────────────────────────────────────────────────────

def _nodes(m, what):
    color, rough, hammered = METALS[m.name]
    t = m.node_tree
    t.nodes.clear()
    new, link = t.nodes.new, t.links.new
    out = new('ShaderNodeOutputMaterial')
    if what == 'normal':
        # The soft edge and the hammered surface: the mesh itself stays light.
        soft = new('ShaderNodeBevel'); soft.samples = 8; soft.inputs['Radius'].default_value = 0.011
        big = new('ShaderNodeTexNoise'); big.inputs['Scale'].default_value = 9; big.inputs['Detail'].default_value = 2
        fine = new('ShaderNodeTexNoise'); fine.inputs['Scale'].default_value = 38; fine.inputs['Detail'].default_value = 3
        pos = new('ShaderNodeNewGeometry')
        b1 = new('ShaderNodeBump'); b1.inputs['Distance'].default_value = 0.020 * hammered; b1.inputs['Strength'].default_value = 0.55
        b2 = new('ShaderNodeBump'); b2.inputs['Distance'].default_value = 0.0035 * hammered; b2.inputs['Strength'].default_value = 0.5
        link(pos.outputs['Position'], big.inputs['Vector']); link(pos.outputs['Position'], fine.inputs['Vector'])
        link(big.outputs[0], b1.inputs['Height']); link(fine.outputs[0], b2.inputs['Height'])
        link(soft.outputs[0], b1.inputs['Normal']); link(b1.outputs[0], b2.inputs['Normal'])
        p = new('ShaderNodeBsdfDiffuse'); link(b2.outputs[0], p.inputs['Normal'])
        link(p.outputs[0], out.inputs[0])
        return
    ao = new('ShaderNodeAmbientOcclusion'); ao.samples = 24; ao.inputs['Distance'].default_value = 0.13
    curve = new('ShaderNodeMath'); curve.operation = 'POWER'; curve.inputs[1].default_value = 1.7
    link(ao.outputs['AO'], curve.inputs[0])
    e = new('ShaderNodeEmission'); link(e.outputs[0], out.inputs[0])
    if what == 'color':
        mix = new('ShaderNodeMix'); mix.data_type = 'RGBA'
        dark = [c * 0.13 + 0.004 for c in color]
        mix.inputs[6].default_value = (*dark, 1)
        mix.inputs[7].default_value = (*color, 1)
        link(curve.outputs[0], mix.inputs[0]); link(mix.outputs[2], e.inputs[0])
    else:
        r = new('ShaderNodeMapRange')
        r.inputs['To Min'].default_value = min(1, rough + 0.38); r.inputs['To Max'].default_value = rough
        rgb = new('ShaderNodeCombineColor'); rgb.inputs[0].default_value = 1; rgb.inputs[2].default_value = 1
        link(curve.outputs[0], r.inputs['Value']); link(r.outputs[0], rgb.inputs[1]); link(rgb.outputs[0], e.inputs[0])


def use_gpu():
    s = bpy.context.scene
    s.render.engine = 'CYCLES'
    prefs = bpy.context.preferences.addons['cycles'].preferences
    try:
        prefs.compute_device_type = 'METAL'
        prefs.get_devices()
        for d in prefs.devices:
            d.use = True
        s.cycles.device = 'GPU'
    except Exception as err:
        print('CPU only', err)


def drop_hidden(mesh, rays=48):
    """Removes the faces inside other parts: from there no line reaches the open."""
    bm = bmesh.new(); bm.from_mesh(mesh)
    dirs = []
    for i in range(rays):
        z = 1 - (2 * i + 1) / rays
        a = i * 2.399963
        r = math.sqrt(1 - z * z)
        dirs.append(Vector((r * math.cos(a), r * math.sin(a), z)))
    bmesh.ops.triangulate(bm, faces=bm.faces)
    tree = BVHTree.FromBMesh(bm)
    def spots(f):
        # A big face is mostly covered and still seen at one end: look all over it.
        a, b, c = (v.co for v in f.verts)
        n = min(14, 2 + int(max((a - b).length, (b - c).length, (c - a).length) / 0.035))
        for i in range(n):
            for j in range(n - i):
                u, v = (i + 1 / 3) / n, (j + 1 / 3) / n
                yield a * (1 - u - v) + b * u + c * v
    def seen(f):
        for p in spots(f):
            start = p + f.normal * 0.0008
            for d in dirs:
                if d.dot(f.normal) > 0.03 and tree.ray_cast(start, d)[0] is None:
                    return True
        return False
    bmesh.ops.delete(bm, geom=[f for f in bm.faces if not seen(f)], context='FACES')
    bm.to_mesh(mesh); bm.free()


def finish(path, size=1024, fit=1.86, lift=0.05):
    bpy.ops.object.select_all(action='DESELECT')
    parts = [o for o in bpy.context.scene.objects if o.type == 'MESH']
    for o in parts:
        o.data = o.data.copy() if o.data.users > 1 else o.data
        o.select_set(True)
    bpy.context.view_layer.objects.active = parts[0]
    bpy.ops.object.transform_apply(location=True, rotation=True, scale=True)
    bpy.ops.object.join()
    ob = bpy.context.view_layer.objects.active
    # A little under the two units of the coins, and up a touch: the foot comes
    # towards the camera and would sit on the name below it.
    vs = [v.co.copy() for v in ob.data.vertices]
    lo = Vector([min(v[i] for v in vs) for i in range(3)]); hi = Vector([max(v[i] for v in vs) for i in range(3)])
    k = fit / max(hi - lo)
    ob.data.transform(Matrix.Translation((0, 0, lift)) @ Matrix.Scale(k, 4) @ Matrix.Translation(-(lo + hi) / 2))
    before = len(ob.data.polygons)
    drop_hidden(ob.data)
    bpy.ops.object.mode_set(mode='EDIT')
    bpy.ops.mesh.select_all(action='SELECT')
    bpy.ops.mesh.quads_convert_to_tris()
    bpy.ops.uv.smart_project(angle_limit=math.radians(60), island_margin=0.0015, area_weight=0.0, scale_to_bounds=False)
    bpy.ops.object.mode_set(mode='OBJECT')
    print('FACES', before, 'TRIS', len(ob.data.polygons), 'SIZE', [round(d * k, 2) for d in hi - lo])

    use_gpu()
    sc = bpy.context.scene
    sc.render.bake.margin = 6
    images = {}
    for what in ('normal', 'color', 'surface'):
        img = bpy.data.images.new(what, size, size, float_buffer=False)
        if what != 'color':
            img.colorspace_settings.name = 'Non-Color'
        images[what] = img
        sc.cycles.samples = 24 if what == 'normal' else 12
        for m in ob.data.materials:
            _nodes(m, what)
            n = m.node_tree.nodes.new('ShaderNodeTexImage'); n.image = img
            m.node_tree.nodes.active = n
        bpy.ops.object.bake(type='NORMAL' if what == 'normal' else 'EMIT', use_clear=True)
        img.pack()

    done = bpy.data.materials.new('badge'); done.use_nodes = True
    t = done.node_tree; p = t.nodes['Principled BSDF']
    def tex(what):
        n = t.nodes.new('ShaderNodeTexImage'); n.image = images[what]; return n
    t.links.new(tex('color').outputs[0], p.inputs['Base Color'])
    sep = t.nodes.new('ShaderNodeSeparateColor'); t.links.new(tex('surface').outputs[0], sep.inputs[0])
    t.links.new(sep.outputs[1], p.inputs['Roughness']); t.links.new(sep.outputs[2], p.inputs['Metallic'])
    nm = t.nodes.new('ShaderNodeNormalMap'); t.links.new(tex('normal').outputs[0], nm.inputs['Color']); t.links.new(nm.outputs[0], p.inputs['Normal'])
    ob.data.materials.clear(); ob.data.materials.append(done)
    for poly in ob.data.polygons:
        poly.material_index = 0
    bpy.ops.export_scene.gltf(filepath=path, export_format='GLB', use_selection=True, export_image_format='JPEG',
                              export_image_quality=88, export_yup=True, export_apply=True, export_animations=False)
    print('GLB', path, round(os.path.getsize(path) / 1024), 'KB')


def draft(path, angles=(0,), size=700):
    """A quick look before baking: the plain metals, rendered as they stand."""
    for m in bpy.data.materials:
        if m.name in METALS:
            color, rough, _ = METALS[m.name]
            m.node_tree.nodes.clear()
            p = m.node_tree.nodes.new('ShaderNodeBsdfPrincipled'); o = m.node_tree.nodes.new('ShaderNodeOutputMaterial')
            p.inputs['Base Color'].default_value = (*color, 1); p.inputs['Metallic'].default_value = 1; p.inputs['Roughness'].default_value = rough
            m.node_tree.links.new(p.outputs[0], o.inputs[0])
    photograph(path, angles, size)


def photograph(path, angles=(0,), size=700, tilt=6, samples=48, light='studio.exr', distance=5.2):
    use_gpu()
    s = bpy.context.scene
    w = bpy.data.worlds.new('w'); s.world = w; w.use_nodes = True
    env = w.node_tree.nodes.new('ShaderNodeTexEnvironment')
    env.image = bpy.data.images.load(os.path.join(bpy.utils.resource_path('LOCAL'), 'datafiles/studiolights/world', light))
    w.node_tree.links.new(env.outputs[0], w.node_tree.nodes['Background'].inputs[0])
    w.node_tree.nodes['Background'].inputs[1].default_value = 1.1
    sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); sun.data.energy = 2.2; sun.data.angle = 0.2
    sun.rotation_euler = (math.radians(48), 0, math.radians(-28)); s.collection.objects.link(sun)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); s.collection.objects.link(cam); s.camera = cam
    cam.data.lens = 70
    s.render.resolution_x = s.render.resolution_y = size
    s.render.film_transparent = True
    s.cycles.samples = samples; s.cycles.use_denoising = True
    s.view_settings.view_transform = 'Standard'
    for i, a in enumerate(angles):
        r, e = math.radians(a), math.radians(tilt)
        cam.location = Vector((math.sin(r) * math.cos(e), -math.cos(r) * math.cos(e), math.sin(e))) * distance
        cam.rotation_euler = (-cam.location).to_track_quat('-Z', 'Y').to_euler()
        s.render.filepath = path.replace('.png', f'-{i}.png')
        bpy.ops.render.render(write_still=True)


def run(build, fit=1.86, lift=0.05):
    """blender -b -P japan.py -- draft <png> | glb <out.glb>, then node pack.mjs <out.glb>"""
    mode, out = sys.argv[sys.argv.index('--') + 1:][:2]
    reset()
    build()
    if mode == 'draft':
        draft(out, (0, 35, 180))
    else:
        finish(out, fit=fit, lift=lift)

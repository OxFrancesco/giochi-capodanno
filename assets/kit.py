"""The workshop for the 3D models of the race and the duel. Runs inside Blender.

Blender's axes: x to the right, y ahead, z up. The game's: x to the right, y up, -z ahead. `export` turns one into the other.
Every face has a material by name. A material is only numbers, written on each corner: colour, how much of the player's
colour it takes, how rough, how metallic or how much light goes through it, how much it glows, and which picture it wears.
"""
import math
import struct

import bmesh
import bpy
import numpy as np
from mathutils import Matrix, Vector
from mathutils.bvhtree import BVHTree

TAU = math.tau

# name: (colour, tint, rough, metal 0..1 or soft -1..0, glow, layer or None, size of the picture)
MATERIALS = {}


def material(name, colour, tint=0.0, rough=0.5, metal=0.0, soft=0.0, glow=0.0, layer=None, tile=1.0):
    MATERIALS[name] = dict(colour=colour, tint=tint, rough=rough, metal=metal, soft=soft, glow=glow, layer=layer, tile=tile)


def hex_rgb(h):
    return tuple(int(h[i : i + 2], 16) / 255 for i in (1, 3, 5))


PEEL, SLICE, ROAD, WOOD, FROST, CORK, PAPER, RUBBER = range(8)

material("paint", "#ffffff", tint=1, rough=0.16)
material("paint_dark", "#8f8f98", tint=1, rough=0.22)
material("paint_light", "#ffffff", tint=0.45, rough=0.2)
material("ivory", "#f4efe2", rough=0.28)
material("white", "#fbfaf6", rough=0.35)
material("chrome", "#e9edf2", rough=0.08, metal=1)
material("steel", "#9aa1ab", rough=0.3, metal=1)
material("gold", "#ffc45a", rough=0.18, metal=1)
material("copper", "#e08a55", rough=0.25, metal=1)
material("gunmetal", "#3c4048", rough=0.35, metal=1)
material("rubber", "#1a1b1f", rough=0.82, layer=RUBBER, tile=0.35)
material("black", "#141519", rough=0.45)
material("gloss_black", "#101116", rough=0.12)
material("leather", "#7a3b22", rough=0.5)
material("leather_dark", "#4a2316", rough=0.55)
material("cork", "#e6b87c", rough=0.85, layer=CORK, tile=0.5)
material("wood", "#b8793f", rough=0.6, layer=WOOD, tile=1.4)
material("wood_dark", "#7c4a24", rough=0.65, layer=WOOD, tile=1.4)
material("foil", "#ffcf5c", rough=0.3, metal=1)
material("bottle", "#1f6a3f", rough=0.06, soft=0.6)
material("label", "#f6efdc", rough=0.6, layer=PAPER, tile=0.6)
material("lamp", "#fff3c9", rough=0.2, glow=0.8)
material("red_lamp", "#ff4b3e", rough=0.2, glow=0.7)
material("coral", "#e8654f", rough=0.3)
material("coral_glow", "#ff6a50", rough=0.3, glow=0.8)
material("neon", "#ffffff", tint=1, rough=0.12, glow=0.75)
material("beak", "#ff9a24", rough=0.35, soft=0.3)
material("pink", "#ff9db4", rough=0.4, soft=0.4)
material("mane", "#ffffff", tint=0.75, rough=0.45)
material("glove", "#fffdf7", rough=0.55, soft=0.35)
material("stitch", "#cfc8b8", rough=0.7)
material("orange", "#f5700a", rough=0.42, soft=0.35, layer=PEEL, tile=5.0)
material("orange_pith", "#ffe3b4", rough=0.6, soft=0.5)
material("orange_slice", "#ff9a26", rough=0.22, soft=0.8, layer=SLICE, tile=0.3)
material("lime", "#4f9a2c", rough=0.38, soft=0.35, layer=PEEL, tile=1.3)
material("lime_pith", "#e6f3a8", rough=0.5, soft=0.6)
material("lime_slice", "#a8d64a", rough=0.2, soft=0.8, layer=SLICE, tile=0.3)
material("olive", "#8b9e34", rough=0.22, soft=0.4)
material("pimento", "#e0362a", rough=0.25, soft=0.5)
material("cherry", "#c60f2e", rough=0.07, soft=0.35)
material("stem", "#6f7f33", rough=0.6)
material("leaf", "#4f8f2c", rough=0.4, soft=0.6)
material("leaf_vein", "#8fc255", rough=0.45, soft=0.6)
material("ice", "#d6efff", rough=0.12, soft=1, layer=FROST, tile=1.2)
material("ice_crack", "#ffffff", rough=0.3, soft=1, glow=0.15)
material("paper", "#ffffff", tint=1, rough=0.7, soft=0.7, layer=PAPER, tile=0.7)
material("paper_light", "#fff6e6", rough=0.7, soft=0.7, layer=PAPER, tile=0.7)
material("straw", "#ff5f7a", rough=0.3)
material("foam", "#fff7e2", rough=0.7, soft=0.6)
material("eye", "#ffffff", rough=0.07)
material("pupil", "#0e0f16", rough=0.04)
material("iris", "#3a4a78", rough=0.06)
material("glint", "#ffffff", rough=0.2, glow=0.9)
material("core", "#ffffff", tint=0.6, rough=0.2, glow=0.8)
material("inside", "#2a1f2c", rough=0.9)
material("label_ink", "#d5472f", rough=0.6)
material("screen", "#7de3ff", rough=0.2, glow=0.7)


# ---------- meshes ----------


def fresh():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def put(bm, mat, sharp=40, smooth=True, name="part"):
    me = bpy.data.meshes.new(name)
    bm.to_mesh(me)
    bm.free()
    return dress(me, mat, sharp, smooth, name)


def slot(mat):
    m = bpy.data.materials.get(mat)
    if m is None:
        assert mat in MATERIALS, mat
        m = bpy.data.materials.new(mat)
    return m


def dress(me, mat, sharp=40, smooth=True, name="part"):
    ob = bpy.data.objects.new(name, me)
    bpy.context.scene.collection.objects.link(ob)
    if isinstance(mat, str):
        me.materials.append(slot(mat))
    for p in me.polygons:
        p.use_smooth = smooth
    if smooth and sharp is not None:
        me.set_sharp_from_angle(angle=math.radians(sharp))
    return ob


def modify(ob, kind, **settings):
    m = ob.modifiers.new(kind, kind)
    for k, v in settings.items():
        setattr(m, k, v)
    return bake(ob)


def bake(ob):
    """Makes the modifiers real."""
    dg = bpy.context.evaluated_depsgraph_get()
    me = bpy.data.meshes.new_from_object(ob.evaluated_get(dg), preserve_all_data_layers=True, depsgraph=dg)
    ob.modifiers.clear()
    old = ob.data
    ob.data = me
    bpy.data.meshes.remove(old)
    return ob


def place(ob, at=(0, 0, 0), turn=(0, 0, 0), size=(1, 1, 1)):
    if isinstance(size, (int, float)):
        size = (size,) * 3
    rot = Matrix.Rotation(turn[2], 4, "Z") @ Matrix.Rotation(turn[1], 4, "Y") @ Matrix.Rotation(turn[0], 4, "X")
    ob.data.transform(Matrix.Translation(at) @ rot @ Matrix.Diagonal((*size, 1)))
    if size[0] * size[1] * size[2] < 0:
        ob.data.flip_normals()
    ob.data.update()
    return ob


def copy(ob, **where):
    new = ob.copy()
    new.data = ob.data.copy()
    bpy.context.scene.collection.objects.link(new)
    return place(new, **where)


def both(ob):
    """The same thing on the other side."""
    return [ob, copy(ob, size=(-1, 1, 1))]


def around(ob, n, start=0.0, axis=2):
    out = []
    for i in range(n):
        turn = [0, 0, 0]
        turn[axis] = start + i * TAU / n
        out.append(copy(ob, turn=turn))
    bpy.data.objects.remove(ob)
    return out


def flat(things):
    for t in things:
        if isinstance(t, (list, tuple)):
            yield from flat(t)
        elif t is not None:
            yield t


def join(*things, name="model"):
    obs = list(flat(things))
    for o in bpy.context.scene.objects:
        o.select_set(False)
    for o in obs:
        o.select_set(True)
    bpy.context.view_layer.objects.active = obs[0]
    if len(obs) > 1:
        with bpy.context.temp_override(active_object=obs[0], selected_editable_objects=obs, selected_objects=obs):
            bpy.ops.object.join()
    obs[0].name = name
    return obs[0]


# ---------- shapes ----------


def lathe(profile, mat, seg=48, sharp=32, mats=None):
    """Spins [radius, height] around z. `mats` names the material of each band between two points.

    The outside is on the right when walking along the outline: up the outside, inwards over the top, down the inside.
    """
    bm = bmesh.new()
    rings = []
    for r, z in profile:
        if r < 1e-6:
            rings.append([bm.verts.new((0, 0, z))])
        else:
            rings.append([bm.verts.new((math.cos(i / seg * TAU) * r, math.sin(i / seg * TAU) * r, z)) for i in range(seg)])
    names = []
    for k in range(len(rings) - 1):
        a, b = rings[k], rings[k + 1]
        m = mats[k] if mats else mat
        if m not in names:
            names.append(m)
        for i in range(seg):
            j = (i + 1) % seg
            if len(a) == 1 and len(b) == 1:
                continue
            if len(a) == 1:
                f = bm.faces.new((a[0], b[j], b[i]))
            elif len(b) == 1:
                f = bm.faces.new((a[i], a[j], b[0]))
            else:
                f = bm.faces.new((a[i], a[j], b[j], b[i]))
            f.material_index = names.index(m)
    bm.normal_update()
    ob = put(bm, None, None)
    for m in names:
        ob.data.materials.append(slot(m))
    if sharp is not None:
        ob.data.set_sharp_from_angle(angle=math.radians(sharp))
    return ob


def curve(points, steps=6):
    """A smooth line through a few points."""
    pts = [np.array(p, float) for p in points]
    out = []
    n = len(pts)
    for i in range(n - 1):
        p = [pts[max(0, i - 1)], pts[i], pts[i + 1], pts[min(n - 1, i + 2)]]
        for j in range(steps):
            k = j / steps
            out.append(0.5 * (2 * p[1] + (p[2] - p[0]) * k + (2 * p[0] - 5 * p[1] + 4 * p[2] - p[3]) * k * k + (3 * p[1] - p[0] - 3 * p[2] + p[3]) * k**3))
    out.append(pts[-1])
    return [tuple(p) for p in out]


def box(size, mat, at=(0, 0, 0), turn=(0, 0, 0), bevel=0.02, seg=3):
    bm = bmesh.new()
    bmesh.ops.create_cube(bm, size=1)
    for v in bm.verts:
        v.co = Vector((v.co.x * size[0], v.co.y * size[1], v.co.z * size[2]))
    if bevel:
        bmesh.ops.bevel(bm, geom=list(bm.edges), offset=min(bevel, min(size) * 0.49), segments=seg, profile=0.5, affect="EDGES")
    return place(put(bm, mat, 35), at, turn)


def cyl(r, long, mat, at=(0, 0, 0), turn=(0, 0, 0), seg=32, bevel=0.01, r2=None):
    """Along z, from its middle."""
    r2 = r if r2 is None else r2
    b = min(bevel, long * 0.4, max(r, r2) * 0.5)
    h = long / 2
    profile = [(0, -h), (r - b, -h), (r - b * 0.3, -h + b * 0.3), (r, -h + b), (r2, h - b), (r2 - b * 0.3, h - b * 0.3), (r2 - b, h), (0, h)]
    return place(lathe(profile, mat, seg, 40), at, turn)


def ball(r, mat, at=(0, 0, 0), size=(1, 1, 1), seg=32, turn=(0, 0, 0)):
    bm = bmesh.new()
    bmesh.ops.create_uvsphere(bm, u_segments=seg, v_segments=max(6, seg // 2), radius=r)
    return place(put(bm, mat, None), at, turn, size)


def ring(r, thick, mat, at=(0, 0, 0), turn=(0, 0, 0), seg=48, sides=12, size=(1, 1, 1)):
    bm = bmesh.new()
    rows = []
    for i in range(seg):
        a = i / seg * TAU
        rows.append([bm.verts.new(((r + math.cos(b / sides * TAU) * thick) * math.cos(a), (r + math.cos(b / sides * TAU) * thick) * math.sin(a), math.sin(b / sides * TAU) * thick)) for b in range(sides)])
    for i in range(seg):
        for b in range(sides):
            bm.faces.new((rows[i][b], rows[(i + 1) % seg][b], rows[(i + 1) % seg][(b + 1) % sides], rows[i][(b + 1) % sides]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return place(put(bm, mat, None), at, turn, size)


def tube(points, thick, mat, sides=12, closed=False, caps=True, smooth_steps=0):
    """A round pipe along a line. `thick` may be one number or one for each point."""
    pts = [Vector(p) for p in (curve(points, smooth_steps) if smooth_steps else points)]
    n = len(pts)
    if smooth_steps and not isinstance(thick, (int, float)):
        thick = [t[0] for t in curve([(t, 0, 0) for t in thick], smooth_steps)]
    bm = bmesh.new()
    rows = []
    normal = None
    for i, p in enumerate(pts):
        a = pts[(i - 1) % n] if closed or i > 0 else p
        b = pts[(i + 1) % n] if closed or i < n - 1 else p
        t = (b - a).normalized()
        if normal is None:
            normal = t.orthogonal().normalized()
        normal = (normal - t * normal.dot(t)).normalized()
        side = t.cross(normal)
        r = thick if isinstance(thick, (int, float)) else thick[i]
        rows.append([bm.verts.new(p + (normal * math.cos(k / sides * TAU) + side * math.sin(k / sides * TAU)) * r) for k in range(sides)])
    for i in range(n if closed else n - 1):
        for k in range(sides):
            bm.faces.new((rows[i][k], rows[(i + 1) % n][k], rows[(i + 1) % n][(k + 1) % sides], rows[i][(k + 1) % sides]))
    if caps and not closed:
        bm.faces.new(rows[0])
        bm.faces.new(rows[-1])
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return put(bm, mat, 50)


def loft(sections, mat, seg=40, caps=True, sharp=40):
    """A skin over cross sections along y: (y, half width, bottom, top, power). A high power is boxier."""
    bm = bmesh.new()
    rows = []
    for y, w, lo, hi, power in sections:
        row = []
        for i in range(seg):
            a = i / seg * TAU
            c, s = math.cos(a), math.sin(a)
            x = math.copysign(abs(c) ** (2 / power), c) * w
            z = math.copysign(abs(s) ** (2 / power), s)
            row.append(bm.verts.new((x, y, (lo + hi) / 2 + z * (hi - lo) / 2)))
        rows.append(row)
    for a, b in zip(rows, rows[1:]):
        for i in range(seg):
            bm.faces.new((a[i], a[(i + 1) % seg], b[(i + 1) % seg], b[i]))
    if caps:
        for row in (rows[0], rows[-1]):
            bm.faces.new(row)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    return put(bm, mat, sharp)


def soft_sections(keys, steps=8):
    return [tuple(p) for p in curve(keys, steps)]


def plate(points, thick, mat, bevel=0.01, seg=2, axis="x"):
    """A flat outline with a thickness, beside the x axis (or lying down, with axis="z")."""
    bm = bmesh.new()
    verts = [bm.verts.new((0, p[0], p[1]) if axis == "x" else (p[0], p[1], 0)) for p in points]
    face = bm.faces.new(verts)
    out = bmesh.ops.extrude_face_region(bm, geom=[face])
    move = Vector((thick, 0, 0)) if axis == "x" else Vector((0, 0, thick))
    for v in (g for g in out["geom"] if isinstance(g, bmesh.types.BMVert)):
        v.co += move
    for v in bm.verts:
        v.co -= move / 2
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    if bevel:
        edges = [e for e in bm.edges if len(e.link_faces) == 2 and e.calc_face_angle(0) > 0.6]
        bmesh.ops.bevel(bm, geom=edges, offset=bevel, segments=seg, profile=0.5, affect="EDGES")
    return put(bm, mat, 35)


def cut(ob, *tools):
    for t in flat(tools):
        m = ob.modifiers.new("cut", "BOOLEAN")
        m.operation = "DIFFERENCE"
        m.solver = "EXACT"
        m.object = t
        if hasattr(m, "material_mode"):
            m.material_mode = "TRANSFER"
        bake(ob)
        bpy.data.objects.remove(t)
    ob.data.set_sharp_from_angle(angle=math.radians(38))
    return ob


# ---------- sculpting with blended volumes ----------


class Clay:
    """Shapes that melt into each other: each is a distance to its surface, and near ones are blended."""

    def __init__(self, low, high, step):
        self.low = np.array(low, float)
        n = [int(math.ceil((h - l) / step)) + 1 for l, h in zip(low, high)]
        self.step = step
        g = [np.linspace(l, l + (k - 1) * step, k, dtype=np.float32) for l, k in zip(low, n)]
        self.x, self.y, self.z = np.meshgrid(*g, indexing="ij")
        self.d = np.full(self.x.shape, 9.0, np.float32)
        self.who = np.zeros(self.x.shape, np.uint8)
        self.near = np.full(self.x.shape, 9.0, np.float32)
        self.mats = []

    def at(self, centre, turn=(0, 0, 0)):
        p = np.stack([self.x - centre[0], self.y - centre[1], self.z - centre[2]])
        if any(turn):
            rot = Matrix.Rotation(turn[2], 3, "Z") @ Matrix.Rotation(turn[1], 3, "Y") @ Matrix.Rotation(turn[0], 3, "X")
            p = np.tensordot(np.array(rot.inverted(), np.float32), p, 1)
        return p

    def add(self, d, mat, blend=0.03):
        if mat not in self.mats:
            self.mats.append(mat)
        i = self.mats.index(mat)
        self.who = np.where(d < self.near, i, self.who).astype(np.uint8)
        self.near = np.minimum(self.near, d)
        if blend <= 0:
            self.d = np.minimum(self.d, d)
        else:
            h = np.clip(0.5 + 0.5 * (self.d - d) / blend, 0, 1)
            self.d = self.d * (1 - h) + d * h - blend * h * (1 - h)
        return self

    def carve(self, d, blend=0.01):
        h = np.clip(0.5 - 0.5 * (self.d + d) / blend, 0, 1)
        self.d = self.d * (1 - h) + (-d) * h + blend * h * (1 - h)
        return self

    def egg(self, c, r, turn=(0, 0, 0)):
        p = self.at(c, turn)
        r = np.array(r, np.float32).reshape(3, 1, 1, 1)
        k0 = np.sqrt(((p / r) ** 2).sum(0))
        k1 = np.sqrt(((p / (r * r)) ** 2).sum(0))
        return k0 * (k0 - 1) / np.maximum(k1, 1e-6)

    def limb(self, a, b, ra, rb):
        """A rounded cone from a to b."""
        a, b = np.array(a, np.float32), np.array(b, np.float32)
        ab = b - a
        p = np.stack([self.x - a[0], self.y - a[1], self.z - a[2]])
        t = np.clip((p * ab.reshape(3, 1, 1, 1)).sum(0) / float(ab @ ab), 0, 1)
        q = p - ab.reshape(3, 1, 1, 1) * t
        return np.sqrt((q * q).sum(0)) - (ra + (rb - ra) * t)

    def path(self, points, radii, steps=5):
        pts = curve(points, steps)
        rad = [r[0] for r in curve([(r, 0, 0) for r in radii], steps)]
        d = None
        for i in range(len(pts) - 1):
            e = self.limb(pts[i], pts[i + 1], rad[i], rad[i + 1])
            d = e if d is None else np.minimum(d, e)
        return d

    def spun(self, profile):
        """A turned shape: the distance to a lathe outline, given as [radius, height] from the bottom up."""
        r = np.sqrt(self.x**2 + self.y**2)
        pts = [(0, profile[0][1])] + list(profile) + [(0, profile[-1][1])]
        best = np.full(r.shape, 9.0, np.float32)
        inside = np.zeros(r.shape, bool)
        for (x1, y1), (x2, y2) in zip(pts, pts[1:]):
            ex, ey = x2 - x1, y2 - y1
            wx, wy = r - x1, self.z - y1
            t = np.clip((wx * ex + wy * ey) / max(1e-9, ex * ex + ey * ey), 0, 1)
            if not (x1 == 0 and x2 == 0):
                best = np.minimum(best, np.hypot(wx - ex * t, wy - ey * t))
            if y1 != y2:
                hit = (self.z > min(y1, y2)) & (self.z <= max(y1, y2))
                inside ^= hit & (r < x1 + (self.z - y1) * ex / ey)
        return np.where(inside, -best, best).astype(np.float32)

    def mesh(self, faces=6000, sharp=None):
        from skimage import measure

        v, f, _, _ = measure.marching_cubes(self.d, 0, spacing=(self.step,) * 3)
        v = v + self.low
        me = bpy.data.meshes.new("clay")
        me.from_pydata(v.tolist(), [], f[:, ::-1].tolist())
        me.validate()
        ob = dress(me, None, sharp)
        for m in self.mats:
            me.materials.append(slot(m))
        idx = np.clip(((v[f].mean(1) - self.low) / self.step).round().astype(int), 0, np.array(self.d.shape) - 1)
        me.polygons.foreach_set("material_index", self.who[idx[:, 0], idx[:, 1], idx[:, 2]].astype(np.int32))
        bm = bmesh.new()
        bm.from_mesh(me)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        bm.to_mesh(me)
        bm.free()
        modify(ob, "SMOOTH", factor=0.5, iterations=2)
        if len(ob.data.polygons) > faces:
            modify(ob, "DECIMATE", ratio=faces / len(ob.data.polygons))
        for p in ob.data.polygons:
            p.use_smooth = True
        return ob


# ---------- what goes out ----------


def shade(ob, rays=56, reach=0.45, seed=1):
    """How much of the sky each corner sees: the soft dark in the creases."""
    me = ob.data
    bm = bmesh.new()
    bm.from_mesh(me)
    tree = BVHTree.FromBMesh(bm)
    bm.free()
    size = max(ob.dimensions) or max((max(v.co) for v in me.vertices))
    far = reach * size
    rng = np.random.default_rng(seed)
    # Evenly over a half sphere, denser towards the normal.
    u = (np.arange(rays) + 0.5) / rays
    phi = np.arange(rays) * 2.399963
    r = np.sqrt(u)
    local = np.stack([r * np.cos(phi), r * np.sin(phi), np.sqrt(1 - u)], 1)
    ao = np.ones(len(me.vertices))
    for i, v in enumerate(me.vertices):
        n = v.normal
        if n.length < 0.5:
            continue
        t = n.orthogonal().normalized()
        b = n.cross(t)
        spin = rng.random() * TAU
        c, s = math.cos(spin), math.sin(spin)
        o = v.co + n * size * 0.004
        lost = 0.0
        for x, y, z in local:
            d = t * (x * c - y * s) + b * (x * s + y * c) + n * z
            hit = tree.ray_cast(o, d, far)
            if hit[0] is not None:
                lost += 1 - (hit[3] / far) ** 0.7
        ao[i] = 1 - lost / rays
    return np.clip(ao, 0, 1) ** 1.25


def slices(co, centre=(0, 0), r=1.0):
    return np.stack([0.5 + (co[:, 0] - centre[0]) / (2 * r), 0.5 + (co[:, 1] - centre[1]) / (2 * r)], 1)


def pack(ob, ao=True, uv=None, reach=0.45, ground=False):
    """Corners with everything the game needs, in the game's axes, each different one once."""
    me = ob.data
    me.calc_loop_triangles()
    nt, nl = len(me.loop_triangles), len(me.loops)
    tri = np.empty(nt * 3, np.int32)
    me.loop_triangles.foreach_get("loops", tri)
    tmat = np.empty(nt, np.int32)
    me.loop_triangles.foreach_get("material_index", tmat)
    lv = np.empty(nl, np.int32)
    me.loops.foreach_get("vertex_index", lv)
    co = np.empty(len(me.vertices) * 3, np.float32)
    me.vertices.foreach_get("co", co)
    co = co.reshape(-1, 3)
    nor = np.empty(nl * 3, np.float32)
    me.corner_normals.foreach_get("vector", nor)
    nor = nor.reshape(-1, 3)
    dark = shade(ob, reach=reach) if ao else np.ones(len(co))
    if ground:
        # Things that stand on something are darker near it.
        dark = dark * np.clip(0.55 + 0.45 * (co[:, 2] - co[:, 2].min()) / (0.12 * np.ptp(co[:, 2]) + 1e-6), 0, 1)
    v = lv[tri]
    p, n = co[v], nor[tri]
    # A model with few triangles may bend a normal to the wrong side of its face, and light would come from below.
    face = np.cross(p[1::3] - p[0::3], p[2::3] - p[0::3])
    face /= np.maximum(np.linalg.norm(face, axis=1, keepdims=True), 1e-12)
    bent = np.repeat((face * (n[0::3] + n[1::3] + n[2::3])).sum(1) < 0.3, 3)
    n = np.where(bent[:, None], np.repeat(face, 3, 0), n)
    mats = [MATERIALS[m.name] for m in me.materials]
    names = [m.name for m in me.materials]
    which = np.repeat(tmat, 3)
    colour = np.array([(*hex_rgb(m["colour"]), m["tint"]) for m in mats], np.float32)[which]
    par = np.array([(m["rough"], 0.5 + 0.5 * m["metal"] if m["metal"] > 0 else 0.5 * m["soft"] * 0.98, m["glow"], 0) for m in mats], np.float32)[which]
    par[:, 3] = dark[v]
    layer = np.array([0 if m["layer"] is None else m["layer"] + 1 for m in mats], np.float32)[which]
    tile = np.array([m["tile"] for m in mats], np.float32)[which]
    if uv is None:
        # Pictures that repeat are laid from the side each face looks at.
        fn = np.abs(np.cross(p[1::3] - p[0::3], p[2::3] - p[0::3]))
        side = np.repeat(fn.argmax(1), 3)
        a = np.where(side == 0, p[:, 1], p[:, 0])
        b = np.where(side == 2, p[:, 1], p[:, 2])
        uvs = np.stack([a, b], 1) / np.maximum(tile, 1e-3)[:, None]
    else:
        uvs = uv(p, names, which)
    out = np.concatenate([np.stack([p[:, 0], p[:, 2], -p[:, 1]], 1), np.stack([n[:, 0], n[:, 2], -n[:, 1]], 1), uvs, layer[:, None], colour, par], 1)
    key = np.round(out * 4096).astype(np.int64)
    _, first, back = np.unique(key, axis=0, return_index=True, return_inverse=True)
    order = np.argsort(first)
    rank = np.empty_like(order)
    rank[order] = np.arange(len(order))
    return out[first[order]], rank[back.reshape(-1)].astype(np.uint32)


def fewer(ob, most):
    """The same thing with at most so many triangles."""
    new = copy(ob)
    modify(new, "TRIANGULATE")
    if len(new.data.polygons) > most:
        modify(new, "DECIMATE", ratio=most / len(new.data.polygons))
    return new


def save(path, corners, triangles):
    """One model: how many corners and triangles, its box, then 24 bytes a corner and 4 a corner index."""
    p = corners[:, :3]
    low, high = p.min(0), p.max(0)
    span = np.maximum(high - low, 1e-6)
    uv = corners[:, 6:8]
    ulow, uhigh = uv.min(0), uv.max(0)
    uspan = np.maximum(uhigh - ulow, 1e-6)
    n = len(corners)
    row = np.zeros(n, dtype=[("p", "<u2", 3), ("layer", "u1"), ("_", "u1"), ("n", "i1", 4), ("uv", "<u2", 2), ("c", "u1", 4), ("k", "u1", 4)])
    row["p"] = np.round((p - low) / span * 65535)
    row["layer"] = corners[:, 8]
    row["n"][:, :3] = np.round(np.clip(corners[:, 3:6], -1, 1) * 127)
    row["uv"] = np.round((uv - ulow) / uspan * 65535)
    row["c"] = np.round(np.clip(corners[:, 9:13], 0, 1) * 255)
    row["k"] = np.round(np.clip(corners[:, 13:17], 0, 1) * 255)
    assert row.dtype.itemsize == 24, row.dtype.itemsize
    with open(path, "wb") as f:
        f.write(struct.pack("<II", n, len(triangles)))
        f.write(struct.pack("<10f", *low, *span, *ulow, *uspan))
        f.write(row.tobytes())
        f.write(triangles.astype("<u4").tobytes())
    return n, len(triangles) // 3


# ---------- a picture of it, to judge it here ----------


def preview(ob, path, tint="#e5383b", size=640, turn=0.6, high=0.38, samples=24, back="#15122b"):
    sc = bpy.context.scene
    for o in list(sc.objects):
        o.hide_render = o is not ob
    for m in ob.data.materials:
        k = MATERIALS[m.name]
        m.use_nodes = True
        b = next(x for x in m.node_tree.nodes if x.type == "BSDF_PRINCIPLED")
        base, t = hex_rgb(k["colour"]), hex_rgb(tint)
        c = [(x * (1 - k["tint"]) + x * y * k["tint"]) ** 2.2 for x, y in zip(base, t)]
        b.inputs["Base Color"].default_value = (*c, 1)
        b.inputs["Roughness"].default_value = k["rough"]
        b.inputs["Metallic"].default_value = k["metal"]
        b.inputs["Coat Weight"].default_value = 0.6 if k["rough"] < 0.25 and k["metal"] == 0 else 0
        b.inputs["Emission Color"].default_value = (*c, 1)
        b.inputs["Emission Strength"].default_value = k["glow"] * 3
    co = np.array([v.co[:] for v in ob.data.vertices])
    mid, far = (co.min(0) + co.max(0)) / 2, np.linalg.norm(np.ptp(co, axis=0))
    cam = bpy.data.objects.new("cam", bpy.data.cameras.new("cam"))
    sc.collection.objects.link(cam)
    d = Vector((math.sin(turn) * math.cos(high), math.cos(turn) * math.cos(high), math.sin(high)))
    cam.location = Vector(mid) + d * far * 1.75
    cam.rotation_euler = (-d).to_track_quat("-Z", "Y").to_euler()
    cam.data.lens = 60
    sc.camera = cam
    w = bpy.data.worlds.new("w")
    sc.world = w
    w.use_nodes = True
    w.node_tree.nodes["Background"].inputs[0].default_value = (0.10, 0.09, 0.2, 1)
    w.node_tree.nodes["Background"].inputs[1].default_value = 1.4
    for at, power, width in (((-3, 3, 5), 700, 3), ((4, 2, 2), 260, 2), ((0, -5, 3), 420, 3)):
        light = bpy.data.objects.new("l", bpy.data.lights.new("l", "AREA"))
        light.data.energy = power * (far / 3) ** 2
        light.data.size = width * far / 3
        light.location = Vector(mid) + Vector(at) * far / 3
        light.rotation_euler = (Vector(mid) - light.location).to_track_quat("-Z", "Y").to_euler()
        sc.collection.objects.link(light)
    sc.render.engine = "CYCLES"
    sc.cycles.samples = samples
    sc.cycles.use_denoising = True
    sc.render.resolution_x = sc.render.resolution_y = size
    sc.render.filepath = path
    sc.render.image_settings.file_format = "PNG"
    bpy.ops.render.render(write_still=True)

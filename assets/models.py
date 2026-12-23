"""Every 3D model of the race and the duel, made from nothing. See kit.py for the tools and make.sh to build them.

    blender -b -P models.py -- <out folder> [only these names...]
"""
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from kit import *  # noqa: E402,F403

# ---------- the kart ----------


def spring(at, long, r=0.045, turns=6, mat="coral", turn=(0, 0, 0)):
    pts = [(math.cos(i / 10 * TAU) * r, math.sin(i / 10 * TAU) * r, (i / (turns * 10) - 0.5) * long) for i in range(turns * 10 + 1)]
    return [place(tube(pts, 0.011, mat, 6), at, turn), cyl(0.018, long * 1.15, "chrome", at, turn, 12)]


def lamp(at, r=0.1, mat="lamp"):
    """Looks ahead."""
    bowl = lathe([(0, -0.13), (r * 0.5, -0.12), (r * 0.9, -0.06), (r * 1.06, 0.0), (r * 1.1, 0.02), (r * 1.06, 0.04), (r * 0.94, 0.035), (r * 0.9, 0.01)], "chrome", 28)
    lens = lathe([(r * 0.92, 0.015), (r * 0.7, 0.045), (r * 0.35, 0.06), (0, 0.065)], mat, 28)
    bars = [box((r * 1.8, 0.008, 0.012), "chrome", (0, 0, 0.066), bevel=0.003), box((0.012, r * 1.8, 0.008), "chrome", (0, 0, 0.066), bevel=0.003)]
    return place(join(bowl, lens, bars), at, (-math.pi / 2, 0, 0))


def hand(side):
    """A glove around the steering wheel."""
    c = Clay((-0.16, -0.16, -0.16), (0.16, 0.16, 0.16), 0.0062)
    c.add(c.egg((0, -0.02, 0.0), (0.062, 0.06, 0.05)), "glove")
    for i in range(4):
        x = -0.045 + i * 0.03
        c.add(c.path([(x, 0.0, 0.045), (x, 0.045, 0.045), (x, 0.066, 0.01), (x, 0.045, -0.024)], [0.019, 0.02, 0.0195, 0.017]), "glove", 0.012)
    c.add(c.path([(-side * 0.05, -0.02, 0.02), (-side * 0.074, 0.02, 0.028), (-side * 0.06, 0.05, 0.03)], [0.022, 0.021, 0.017]), "glove", 0.015)
    c.add(c.limb((0, -0.075, -0.012), (0, -0.1, -0.02), 0.05, 0.056), "glove", 0.02)
    ob = c.mesh(1500)
    cuff = ring(0.052, 0.014, "coral", (0, -0.112, -0.024), (math.pi / 2 - 0.2, 0, 0), 24, 8)
    return join(ob, cuff)


def kart():
    keys = [(-0.98, 0.2, 0.3, 0.56, 2.6), (-0.9, 0.34, 0.25, 0.66, 3), (-0.62, 0.45, 0.19, 0.74, 3.4), (-0.2, 0.47, 0.17, 0.66, 3.8), (0.2, 0.43, 0.17, 0.64, 3.4), (0.6, 0.34, 0.19, 0.6, 2.9), (0.9, 0.245, 0.22, 0.52, 2.5), (1.06, 0.17, 0.25, 0.46, 2.2)]
    body = loft(soft_sections(keys, 7), "paint", 56)
    cut(body, box((0.6, 0.8, 0.52), "leather_dark", (0, -0.24, 0.72), bevel=0.13, seg=6))
    cut(body, place(lathe([(0, -0.1), (0.115, -0.1), (0.125, 0.12), (0, 0.12)], "black", 32), (0, 1.06, 0.355), (math.pi / 2, 0, 0), (1.15, 1, 0.78)))
    parts = [body]
    # Where the driver sits: a padded rim, and a seat in rolls of leather.
    rim = []
    for i in range(40):
        a = i / 40 * TAU
        x, y = math.copysign(abs(math.cos(a)) ** 0.62, math.cos(a)) * 0.315, math.copysign(abs(math.sin(a)) ** 0.62, math.sin(a)) * 0.415
        rim.append((x, y - 0.24, 0.655 + 0.075 * max(0, -math.sin(a)) ** 1.5))
    parts.append(tube(rim, 0.033, "leather", 10, closed=True))
    for i in range(5):
        x = -0.2 + i * 0.1
        parts.append(tube([(x, -0.36, 0.47), (x, -0.53, 0.5), (x * 0.97, -0.61, 0.7), (x * 0.9, -0.64, 0.9), (x * 0.86, -0.645, 0.96)], [0.05, 0.058, 0.06, 0.056, 0.036], "leather", 12, smooth_steps=5))
    parts.append(tube([(-0.25, -0.64, 0.62), (-0.24, -0.67, 0.88), (-0.12, -0.68, 1.04), (0.12, -0.68, 1.04), (0.24, -0.67, 0.88), (0.25, -0.64, 0.62)], 0.022, "chrome", 12, smooth_steps=6))
    parts += [ball(0.017, "gold", (x, -0.585, z)) for x in (-0.1, 0, 0.1) for z in (0.68, 0.8)]
    # The wheel, the dashboard and two gloves holding on.
    tilt = (math.radians(62), 0, 0)
    parts += [ring(0.135, 0.017, "leather_dark", (0, 0.03, 0.765), tilt, 40, 10), cyl(0.034, 0.03, "chrome", (0, 0.03, 0.765), tilt, 20), cyl(0.014, 0.24, "steel", (0, 0.13, 0.7), (math.radians(62), 0, 0), 12)]
    parts += [box((0.24, 0.02, 0.012), "chrome", (0, 0.03, 0.765), (tilt[0], 0, a), 0.004) for a in (0, TAU / 3, -TAU / 3)][:1]
    for s in (-1, 1):
        parts.append(place(hand(s), (s * 0.135, 0.005, 0.79), (0.35, -s * 0.5, -s * 0.12)))
    dash = box((0.5, 0.06, 0.13), "wood_dark", (0, 0.125, 0.685), (-0.35, 0, 0), 0.025)
    parts.append(dash)
    for x in (-0.16, 0, 0.16):
        g = join(cyl(0.045, 0.02, "chrome", seg=24), cyl(0.036, 0.024, "white", seg=24), box((0.006, 0.03, 0.03), "coral", (0.006, 0.008, 0), (0, 0, -0.6), 0.001))
        parts.append(place(g, (x, 0.095, 0.69), (math.pi / 2 - 0.35, 0, 0)))
    # The bonnet: a stripe, vents, pins, and a glass screen in front of the driver.
    top = [p for p in soft_sections(keys, 7) if 0.2 <= p[0] <= 1.05]
    for x, w, mat in ((0, 0.13, "ivory"), (-0.095, 0.018, "coral"), (0.095, 0.018, "coral")):
        bm = bmesh.new()
        rows = []
        for y, half, lo, hi, power in top:
            row = []
            for k in range(5):
                px = x + (k / 4 - 0.5) * w * min(1, half / 0.3)
                z = (lo + hi) / 2 + (1 - min(0.98, abs(px) / half) ** power) ** (1 / power) * (hi - lo) / 2
                row.append(bm.verts.new((px, y, z + (0.0055 if 0 < k < 4 else 0.0005))))
            rows.append(row)
        for a, b in zip(rows, rows[1:]):
            for k in range(4):
                bm.faces.new((a[k], a[k + 1], b[k + 1], b[k]))
        parts.append(put(bm, mat, 60))
    for i in range(6):
        for s in (-1, 1):
            y = 0.33 + i * 0.062
            half = np.interp(y, [k[0] for k in top], [k[1] for k in top])
            parts.append(box((0.016, 0.03, 0.15 - i * 0.008), "black", (s * (half + 0.002), y, 0.41), (0.35, 0, s * 0.18), 0.006))
            parts.append(box((0.022, 0.014, 0.16 - i * 0.008), "paint_dark", (s * (half + 0.005), y + 0.02, 0.41), (0.35, 0, s * 0.18), 0.006))
    screen = []
    for k in range(13):
        a = (k / 12 - 0.5) * 2.1
        screen.append((math.sin(a) * 0.3, 0.02 + math.cos(a) * 0.2))
    bm = bmesh.new()
    lo = [bm.verts.new((x, y, 0.64)) for x, y in screen]
    hi = [bm.verts.new((x * 0.86, y - 0.07, 0.64 + 0.15 * math.cos((k / 12 - 0.5) * 2.4))) for k, (x, y) in enumerate(screen)]
    for k in range(12):
        bm.faces.new((lo[k], lo[k + 1], hi[k + 1], hi[k]))
    parts += [modify(put(bm, "screen", 60), "SOLIDIFY", thickness=0.01), tube([(x * 0.86, y - 0.07, 0.642 + 0.15 * math.cos((k / 12 - 0.5) * 2.4)) for k, (x, y) in enumerate(screen)], 0.009, "chrome", 8)]
    # The nose.
    parts.append(ring(0.13, 0.018, "chrome", (0, 1.062, 0.355), (math.pi / 2, 0, 0), 40, 10, (1.12, 1, 0.8)))
    parts += [box((0.25 * math.sqrt(1 - (i / 3.3) ** 2), 0.012, 0.011), "chrome", (0, 1.065, 0.355 + i * 0.027), bevel=0.004) for i in range(-3, 4)]
    for s in (-1, 1):
        parts += [lamp((s * 0.3, 0.93, 0.52), 0.098), tube([(s * 0.3, 0.83, 0.5), (s * 0.25, 0.8, 0.44), (s * 0.18, 0.78, 0.4)], 0.016, "chrome", 8, smooth_steps=4)]
    # Wings in front and behind.
    wing = [(-0.09, 0.0), (-0.05, 0.02), (0.02, 0.026), (0.08, 0.014), (0.1, 0.0), (0.02, -0.004), (-0.06, -0.006)]

    def foil(width, at, mat, size=1.0, tilt=0.0, bend=0.0):
        bm = bmesh.new()
        rows = []
        for i in range(17):
            k = i / 8 - 1
            rows.append([bm.verts.new((k * width / 2, y * size - bend * k * k, z * size)) for y, z in wing])
        for a, b in zip(rows, rows[1:]):
            for j in range(len(wing)):
                bm.faces.new((a[j], a[(j + 1) % len(wing)], b[(j + 1) % len(wing)], b[j]))
        bm.faces.new(rows[0])
        bm.faces.new(rows[-1])
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        ob = put(bm, mat, 50)
        modify(ob, "SUBSURF", levels=1)
        return place(ob, at, (tilt, 0, 0))

    parts += [foil(1.3, (0, 1.17, 0.17), "ivory", 1.35, 0.06, 0.16), foil(1.12, (0, 1.1, 0.235), "coral", 0.8, 0.22, 0.1)]
    for s in (-1, 1):
        parts.append(plate([(0.86, 0.12), (1.12, 0.12), (1.16, 0.17), (1.1, 0.29), (0.94, 0.27), (0.86, 0.2)], 0.022, "paint", 0.008))
        place(parts[-1], (s * 0.65, 0, 0))
        parts.append(tube([(s * 0.12, 0.98, 0.3), (s * 0.13, 1.1, 0.22), (s * 0.14, 1.15, 0.185)], 0.016, "steel", 8, smooth_steps=3))
    parts += [foil(1.36, (0, -0.95, 1.06), "paint", 1.7, -0.2), foil(1.3, (0, -1.06, 1.15), "ivory", 1.0, -0.5)]
    for s in (-1, 1):
        end = plate([(-1.18, 0.98), (-0.82, 0.96), (-0.76, 1.04), (-0.86, 1.2), (-1.12, 1.27), (-1.2, 1.22)], 0.026, "paint_dark", 0.009)
        parts.append(place(end, (s * 0.68, 0, 0)))
        parts.append(place(plate([(-0.98, 0.62), (-0.86, 0.62), (-0.9, 1.05), (-1.0, 1.05)], 0.03, "chrome", 0.008), (s * 0.27, 0, 0)))
        parts += [cyl(0.02, 0.012, "gold", (s * 0.697, y, z), (0, math.pi / 2, 0), 12, 0.003) for y, z in ((-1.12, 1.18), (-0.85, 1.05), (-0.95, 1.12))]
    # The engine behind the seat, with its trumpets.
    parts += [box((0.36, 0.24, 0.16), "gunmetal", (0, -0.8, 0.7), bevel=0.02)]
    parts += [box((0.4, 0.012, 0.13), "steel", (0, -0.9 + i * 0.028, 0.71), bevel=0.004) for i in range(8)]
    for s in (-1, 1):
        parts.append(place(box((0.1, 0.25, 0.09), "coral", bevel=0.02), (s * 0.12, -0.8, 0.8), (0, s * 0.5, 0)))
        for i in range(3):
            horn = lathe([(0.018, 0), (0.02, 0.05), (0.024, 0.085), (0.042, 0.115), (0.046, 0.12), (0.04, 0.117), (0.018, 0.08)], "gold", 20)
            parts.append(place(horn, (s * 0.055, -0.875 + i * 0.075, 0.815), (0, s * 0.28, 0)))
    # Pipes: three from each side of the bonnet, one along the side, out at the back.
    for s in (-1, 1):
        for i in range(3):
            y = 0.52 - i * 0.12
            parts.append(tube([(s * 0.34, y, 0.45), (s * 0.44, y - 0.02, 0.45), (s * 0.485, y - 0.09, 0.36), (s * 0.49, y - 0.18, 0.31)], 0.026, "chrome", 10, smooth_steps=5))
        parts.append(tube([(s * 0.49, 0.4, 0.3), (s * 0.5, 0.1, 0.29), (s * 0.51, -0.3, 0.29), (s * 0.46, -0.6, 0.3), (s * 0.32, -0.86, 0.36), (s * 0.24, -1.02, 0.42)], [0.036, 0.042, 0.043, 0.043, 0.044, 0.046], "chrome", 14, smooth_steps=7))
        horn = lathe([(0.046, 0), (0.05, 0.05), (0.075, 0.13), (0.082, 0.15), (0.078, 0.158), (0.066, 0.145), (0.04, 0.03), (0, 0.03)], "copper", 28, mats=["copper"] * 5 + ["black"] * 2)
        parts.append(place(horn, (s * 0.24, -1.0, 0.42), (math.pi / 2, 0, 0)))
        # A bottle on each flank: what this thing runs on.
        parts.append(place(join(wine(), name="tank"), (s * 0.535, -0.4, 0.44), (-math.pi / 2, 0, 0), 0.62))
        parts += [ring(0.12, 0.012, "leather", (s * 0.535, y, 0.44), (math.pi / 2, 0, 0), 28, 8) for y in (-0.27, -0.02)]
        parts += [cyl(0.018, 0.1, "gold", (s * 0.47, y, 0.44), (0, math.pi / 2, 0), 10, 0.003) for y in (-0.27, -0.02)]
        # What holds the wheels.
        for y, z in ((0.64, 0.28), (-0.62, 0.33)):
            for dy in (-0.09, 0.09):
                parts += [tube([(s * 0.24, y + dy, z + 0.05), (s * 0.55, y, z + 0.03)], 0.014, "steel", 8), tube([(s * 0.24, y + dy, z - 0.07), (s * 0.55, y, z - 0.05)], 0.014, "steel", 8)]
        parts += spring((s * 0.43, 0.64, 0.4), 0.22, turn=(0, s * 0.75, 0))
        parts.append(cyl(0.03, 0.03, "red_lamp", (s * 0.36, -0.93, 0.52), (math.pi / 2, 0, 0), 20))
        parts.append(ring(0.034, 0.008, "chrome", (s * 0.36, -0.945, 0.52), (math.pi / 2, 0, 0), 20, 8))
        parts += [cyl(0.011, 0.01, "chrome", (s * 0.462, y, 0.6), (0, math.pi / 2, 0), 8, 0.003) for y in (-0.55, -0.4, 0.12)]
    parts += [box((0.72, 1.7, 0.03), "black", (0, 0.02, 0.17), bevel=0.012), box((0.26, 0.012, 0.09), "ivory", (0, -0.99, 0.27), bevel=0.01), box((0.16, 0.016, 0.04), "coral", (0, -0.99, 0.27), bevel=0.004)]
    parts.append(cyl(0.05, 0.025, "chrome", (0.2, -0.5, 0.735), (0.05, 0.1, 0), 20, 0.006))
    return join(parts)


def wine():
    """A sparkling bottle, about 1 high, standing."""
    glass = lathe([(0, 0.02), (0.1, 0.02), (0.15, 0), (0.17, 0.012), (0.178, 0.04), (0.178, 0.46)] + curve([(0.178, 0.46), (0.168, 0.55), (0.12, 0.66), (0.075, 0.74), (0.062, 0.8)], 5)[1:], "bottle", 36)
    label = lathe([(0.1795, 0.14), (0.1815, 0.145), (0.1815, 0.355), (0.1795, 0.36)], "label", 36)
    lines = [lathe([(0.1818, z), (0.1828, z + 0.003), (0.1828, z + h), (0.1818, z + h + 0.003)], m, 36) for z, h, m in ((0.16, 0.008, "gold"), (0.325, 0.008, "gold"), (0.225, 0.045, "label_ink"))]
    foil = lathe([(0.0655, 0.72), (0.07, 0.735), (0.066, 0.8), (0.07, 0.86), (0.082, 0.865), (0.083, 0.885), (0.074, 0.89), (0.074, 0.93), (0.08, 0.955), (0.068, 0.985), (0, 0.995)], "foil", 28)
    return [glass, label, *lines, foil]


def wheel():
    """A unit across, rolling around x, its good side towards +x."""
    r = 0.5
    turn = (0, math.pi / 2, 0)
    tyre = lathe([(0.3, -0.27), (0.36, -0.3), (0.42, -0.305), (0.46, -0.285), (0.484, -0.235), (0.488, -0.1), (0.488, 0.1), (0.484, 0.235), (0.46, 0.285), (0.42, 0.305), (0.36, 0.3), (0.3, 0.27)], "rubber", 56, 60)
    parts = [place(tyre, turn=turn)]
    blocks = []
    for i in range(26):
        a = i / 26 * TAU
        for x, off, slant in ((-0.155, 0, 0.32), (0.155, 0.5, -0.32)):
            b = a + off / 26 * TAU
            blocks.append(place(box((0.2, 0.078, 0.034), "rubber", bevel=0.009, seg=2), (x, -math.sin(b) * 0.49, math.cos(b) * 0.49), (b, 0, 0)))
        blocks.append(place(box((0.075, 0.05, 0.03), "rubber", bevel=0.008, seg=2), (0, -math.sin(a + 0.06) * 0.489, math.cos(a + 0.06) * 0.489), (a + 0.06, 0, 0)))
    parts += blocks
    for s in (-1, 1):
        parts.append(ring(0.445, 0.006, "ivory", (s * 0.296, 0, 0), turn, 56, 6, (1, 1, 1)))
        parts.append(ring(0.375, 0.01, "rubber", (s * 0.305, 0, 0), turn, 56, 6))
        # Raised letters nobody can read at this speed.
        for i in range(24):
            if i % 12 in (4, 5, 10, 11):
                continue
            a = i / 24 * TAU
            parts.append(place(box((0.012, 0.045, 0.036), "ivory", bevel=0.004, seg=1), (s * 0.307, -math.sin(a) * 0.41, math.cos(a) * 0.41), (a, 0, 0)))
    rim = lathe([(0.3, -0.26), (0.325, -0.27), (0.33, -0.255), (0.305, -0.22), (0.285, -0.1), (0.285, 0.12), (0.305, 0.22), (0.33, 0.255), (0.325, 0.275), (0.3, 0.265), (0.27, 0.15), (0.265, -0.2)], "chrome", 56, 30)
    parts.append(place(rim, turn=turn))
    spoke = plate([(-0.03, 0.05), (0.03, 0.05), (0.044, 0.28), (-0.044, 0.28)], 0.05, "gold", 0.012)
    slit = plate([(-0.012, 0.1), (0.012, 0.1), (0.022, 0.25), (-0.022, 0.25)], 0.09, "black", 0)
    spoke = place(cut(spoke, slit), (0.15, 0, 0), (0, 0.0, 0))
    parts += around(spoke, 7, axis=0)
    hub = lathe([(0, 0.1), (0.085, 0.1), (0.085, 0.17), (0.07, 0.19), (0.05, 0.195), (0.045, 0.235), (0.03, 0.245), (0, 0.245)], "coral", 28)
    parts.append(place(hub, turn=turn))
    parts += around(cyl(0.012, 0.02, "chrome", (0.19, 0, 0.066), turn, 6, 0.002), 5, axis=0)
    parts.append(cyl(0.25, 0.03, "steel", (0.02, 0, 0), turn, 48, 0.006))
    parts += around(cyl(0.012, 0.034, "black", (0.02, 0, 0.18), turn, 8, 0), 14, axis=0)
    parts.append(box((0.09, 0.12, 0.09), "coral", (0.03, 0.17, 0.12), (-0.95, 0, 0), 0.018))
    parts.append(place(lathe([(0, -0.24), (0.26, -0.24), (0.26, -0.2), (0, -0.2)], "gunmetal", 32), turn=turn))
    return join(parts)


def far_wheel():
    """The same wheel a few lengths away: made simple, because blocks of rubber can't be thinned out."""
    turn = (0, math.pi / 2, 0)
    tyre = lathe([(0.3, -0.27), (0.42, -0.3), (0.5, -0.23), (0.5, 0.23), (0.42, 0.3), (0.3, 0.27)], "rubber", 18, 40)
    line = lathe([(0.45, 0.292), (0.43, 0.306), (0.405, 0.306), (0.385, 0.297)], "ivory", 18)
    rim = lathe([(0.33, 0.275), (0.3, 0.26), (0.27, 0.12), (0, 0.1)], "chrome", 18, 40, ["chrome", "chrome", "gunmetal"])
    back = lathe([(0, -0.2), (0.3, -0.25)], "gunmetal", 12)
    spokes = around(place(plate([(-0.03, 0.05), (0.03, 0.05), (0.044, 0.29), (-0.044, 0.29)], 0.05, "gold", 0), (0.16, 0, 0)), 5, axis=0)
    hub = lathe([(0.085, 0.13), (0.06, 0.22), (0, 0.24)], "coral", 10)
    return join([place(p, turn=turn) for p in (tyre, line, rim, back, hub)], spokes)


# ---------- the people: chess pieces, a duck, a bottle, a glass, a rocket, a seal ----------


def foot(mat="paint", r=0.24):
    """The base they share: felt, a rounded plinth, and a gold line."""
    k = r / 0.24
    wood = lathe([(0, 0.006), (0.225 * k, 0.006), (0.236 * k, 0.012), (0.241 * k, 0.03), (0.236 * k, 0.05), (0.222 * k, 0.058), (0.222 * k, 0.066), (0.226 * k, 0.074), (0.219 * k, 0.09)] + curve([(0.219 * k, 0.09), (0.18 * k, 0.108), (0.15 * k, 0.13), (0.128 * k, 0.17)], 6)[1:], mat, 64, 30)
    felt = lathe([(0, 0), (0.215 * k, 0), (0.215 * k, 0.008)], "leaf", 40)
    line = ring(0.223 * k, 0.0062, "gold", (0, 0, 0.062), seg=64, sides=8)
    return [wood, felt, line]


def collar(z, r, thick=0.018, mat="paint"):
    return [ring(r, thick, mat, (0, 0, z), seg=56, sides=14, size=(1, 1, 0.8)), ring(r * 0.93, thick * 0.55, "gold", (0, 0, z + thick * 1.05), seg=48, sides=8), ring(r * 0.93, thick * 0.55, "gold", (0, 0, z - thick * 1.05), seg=48, sides=8)]


def neck(points, mat="paint", seg=64):
    return lathe(curve(points, 7), mat, seg, None)


def pawn():
    head = ball(0.155, "paint", (0, 0, 0.575), seg=48)
    return join(foot(), neck([(0.13, 0.165), (0.098, 0.24), (0.084, 0.32), (0.092, 0.38)]), collar(0.4, 0.118), neck([(0.09, 0.42), (0.078, 0.44), (0.095, 0.47)]), head)


def rook():
    parts = foot() + [neck([(0.132, 0.165), (0.122, 0.26), (0.122, 0.42), (0.13, 0.46)], "paint_dark")]
    # Courses of stones, each one a little different.
    rng = np.random.default_rng(3)
    for row in range(6):
        z = 0.185 + row * 0.044
        n = 11
        for i in range(n):
            a = (i + 0.5 * (row % 2)) / n * TAU
            w = 0.071 + rng.uniform(-0.004, 0.004)
            stone = box((w, 0.03, 0.038), "paint", bevel=0.007, seg=2)
            d = 0.121 + rng.uniform(-0.002, 0.004)
            parts.append(place(stone, (math.sin(a) * d, math.cos(a) * d, z), (0, 0, -a)))
    parts += collar(0.455, 0.148, 0.016)
    parts.append(lathe([(0.14, 0.46), (0.185, 0.485), (0.19, 0.5), (0.19, 0.6), (0.186, 0.606), (0.14, 0.606), (0.136, 0.6), (0.136, 0.575), (0, 0.575)], "paint", 64, 30, ["paint"] * 5 + ["paint_dark"] * 3))
    tooth = box((0.105, 0.058, 0.1), "paint", (0, 0.163, 0.65), bevel=0.012)
    parts += around(tooth, 6, start=math.pi / 6)
    cap = box((0.115, 0.066, 0.018), "paint_light", (0, 0.163, 0.7), bevel=0.007)
    parts += around(cap, 6, start=math.pi / 6)
    # A door at the back, and two windows.
    parts += [box((0.07, 0.03, 0.1), "wood_dark", (0, -0.127, 0.215), bevel=0.012), cyl(0.034, 0.03, "wood_dark", (0, -0.127, 0.262), (math.pi / 2, 0, 0), 20), ball(0.006, "gold", (0.02, -0.145, 0.22))]
    for s in (-1, 1):
        parts += [box((0.022, 0.03, 0.055), "lamp", (s * 0.128, 0.02, 0.36), (0, 0, s * math.pi / 2), 0.006)]
    return join(parts)


def bishop():
    head = lathe(curve([(0.05, 0.485), (0.108, 0.52), (0.132, 0.58), (0.122, 0.66), (0.082, 0.74), (0.036, 0.795), (0, 0.81)], 7), "paint", 64, None)
    cut(head, place(box((0.4, 0.2, 0.03), "gold", bevel=0), (0, -0.135, 0.7), (0.75, 0, 0)))
    parts = foot() + [neck([(0.13, 0.165), (0.088, 0.26), (0.073, 0.36), (0.082, 0.42)]), collar(0.445, 0.125, 0.017), neck([(0.09, 0.46), (0.068, 0.475), (0.07, 0.5)]), head]
    parts += [ball(0.036, "gold", (0, 0, 0.835), seg=24), ring(0.024, 0.008, "gold", (0, 0, 0.806), seg=24, sides=8)]
    return join(parts)


def knight():
    """It looks towards +x."""
    c = Clay((-0.26, -0.17, 0.12), (0.34, 0.17, 0.9), 0.0072)
    c.add(c.path([(-0.02, 0, 0.12), (-0.045, 0, 0.28), (-0.06, 0, 0.44), (-0.02, 0, 0.6)], [0.135, 0.118, 0.105, 0.1]), "paint")
    c.add(c.path([(0.0, 0, 0.14), (0.045, 0, 0.27), (0.03, 0, 0.4)], [0.12, 0.1, 0.075]), "paint", 0.05)
    c.add(c.limb((0.0, 0, 0.615), (0.17, 0, 0.5), 0.1, 0.064), "paint", 0.04)
    c.add(c.limb((0.15, 0, 0.515), (0.225, 0, 0.455), 0.062, 0.058), "paint", 0.04)
    for s in (-1, 1):
        c.add(c.egg((0.055, s * 0.05, 0.53), (0.072, 0.045, 0.075), (0, 0.5, 0)), "paint", 0.03)  # cheeks
        c.add(c.egg((0.115, s * 0.058, 0.615), (0.055, 0.022, 0.018), (0, 0.5, 0)), "paint", 0.02)  # brows
        c.add(c.egg((0.245, s * 0.036, 0.462), (0.03, 0.024, 0.032)), "paint", 0.02)
        c.carve(c.egg((0.273, s * 0.036, 0.472), (0.014, 0.012, 0.018)), 0.008)
        c.add(c.path([(-0.01, s * 0.052, 0.7), (0.0, s * 0.064, 0.77), (0.018, s * 0.058, 0.83)], [0.03, 0.026, 0.006]), "paint", 0.02)
        c.carve(c.path([(0.016, s * 0.06, 0.73), (0.024, s * 0.064, 0.77), (0.028, s * 0.06, 0.805)], [0.013, 0.012, 0.003]), 0.008)
    c.carve(c.limb((0.17, -0.1, 0.425), (0.17, 0.1, 0.425), 0.008, 0.008) , 0.01)
    c.carve(c.limb((0.27, -0.1, 0.415), (0.19, 0.1, 0.43), 0.007, 0.007), 0.01)
    head = c.mesh(7000)
    parts = [head, foot()]
    # The mane falls in locks, from between the ears to the shoulders.
    line = curve([(0.05, 0, 0.72), (-0.03, 0, 0.735), (-0.115, 0, 0.67), (-0.165, 0, 0.54), (-0.178, 0, 0.4), (-0.165, 0, 0.27)], 4)
    for i, (x, _, z) in enumerate(line[:-1]):
        for s in (-1, 1):
            k = i / len(line)
            parts.append(tube([(x + 0.03, s * 0.008, z + 0.01), (x - 0.02, s * 0.03, z - 0.0), (x - 0.028 + 0.02 * k, s * 0.052, z - 0.05), (x + 0.01, s * 0.06, z - 0.092)], [0.02, 0.027, 0.02, 0.003], "mane", 8, smooth_steps=4))
    parts.append(tube([(0.115, 0, 0.66), (0.06, 0, 0.735), (0.0, 0, 0.745)], [0.004, 0.026, 0.02], "mane", 8, smooth_steps=5))
    # A bridle.
    band = [(0.155 + 0.0 * math.cos(a), math.cos(a) * 0.073, 0.512 + math.sin(a) * 0.082) for a in [i / 28 * TAU for i in range(28)]]
    parts.append(place(tube([(0, y, z - 0.512) for _, y, z in band], 0.0085, "gold", 8, closed=True), (0.158, 0, 0.508), (0, 0.62, 0)))
    for s in (-1, 1):
        parts += [ring(0.019, 0.006, "gold", (0.172, s * 0.079, 0.475), (math.pi / 2, 0, 0), 20, 8), tube([(0.165, s * 0.078, 0.49), (0.08, s * 0.1, 0.56), (0.0, s * 0.102, 0.67)], 0.0075, "leather", 8, smooth_steps=5)]
    parts += collar(0.165, 0.14, 0.014)
    return join(parts)


def crown(z, r, n, mat="gold"):
    band = lathe([(r * 0.93, z), (r, z + 0.004), (r * 1.02, z + 0.03), (r * 0.96, z + 0.034), (r * 0.92, z + 0.03)], mat, 48)
    out = [band]
    tip = plate([(-0.03, 0), (0.03, 0), (0.012, 0.045), (0.0, 0.085), (-0.012, 0.045)], 0.012, mat, 0.004)
    tip = place(tip, (0, 0, 0), (0, 0, math.pi / 2))
    tip = place(tip, (0, r * 1.0, z + 0.028), (-0.22, 0, 0))
    out += around(tip, n)
    pearl = ball(0.0165, "white", (0, r * 1.02 + 0.021, z + 0.118), seg=16)
    out += around(pearl, n)
    gem = ball(0.011, "coral", (0, r * 1.02, z + 0.016), (1, 0.5, 1), 12)
    out += around(gem, n, start=TAU / n / 2)
    return out


def queen():
    head = lathe(curve([(0.062, 0.53), (0.1, 0.57), (0.13, 0.63), (0.138, 0.69), (0.128, 0.735)], 6) + [(0.1, 0.745), (0, 0.75)], "paint", 64, 40)
    parts = foot() + [neck([(0.13, 0.165), (0.092, 0.27), (0.076, 0.39), (0.088, 0.46)]), collar(0.485, 0.138, 0.018), neck([(0.09, 0.5), (0.07, 0.515), (0.066, 0.54)]), head]
    parts += crown(0.73, 0.132, 8)
    parts += [lathe(curve([(0.1, 0.745), (0.075, 0.79), (0.03, 0.812), (0, 0.815)], 5), "coral", 40, None), ball(0.034, "gold", (0, 0, 0.842), seg=24)]
    parts += around(ball(0.012, "white", (0, 0.105, 0.51), seg=12), 14)
    return join(parts)


def king():
    head = lathe(curve([(0.062, 0.53), (0.108, 0.57), (0.136, 0.63), (0.14, 0.69), (0.13, 0.735)], 6) + [(0.1, 0.745), (0, 0.75)], "paint", 64, 40)
    parts = foot() + [neck([(0.135, 0.165), (0.102, 0.27), (0.088, 0.39), (0.098, 0.46)]), collar(0.485, 0.142, 0.02), neck([(0.098, 0.505), (0.074, 0.515), (0.07, 0.54)]), head]
    band = lathe([(0.128, 0.72), (0.142, 0.724), (0.146, 0.76), (0.136, 0.766), (0.12, 0.76)], "gold", 56)
    parts += [band, lathe(curve([(0.115, 0.755), (0.098, 0.82), (0.05, 0.855), (0, 0.86)], 5), "coral", 40, None)]
    arch = tube([(0, 0.137, 0.755), (0, 0.138, 0.815), (0, 0.075, 0.868), (0, 0, 0.878)], 0.0125, "gold", 8, smooth_steps=5)
    parts += around(arch, 4, start=math.pi / 4)
    parts += around(ball(0.014, "coral_glow", (0, 0.143, 0.742), (1, 0.5, 1), 12), 8)
    parts.append(ball(0.028, "gold", (0, 0, 0.888), seg=20))
    arm = [(-0.034, 0.0), (0.034, 0.0), (0.012, 0.05), (-0.012, 0.05)]
    for a in range(4):
        p = [(x * math.cos(a * math.pi / 2) - (0.052 - z) * math.sin(a * math.pi / 2), x * math.sin(a * math.pi / 2) + (0.052 - z) * math.cos(a * math.pi / 2)) for x, z in arm]
        parts.append(place(plate(p, 0.026, "gold", 0.006), (0, 0, 0.96), (0, 0, math.pi / 2)))
    return join(parts)


def duck():
    """It looks towards -y."""
    c = Clay((-0.32, -0.36, -0.02), (0.32, 0.42, 0.72), 0.0082)
    c.add(c.egg((0, 0.03, 0.17), (0.225, 0.275, 0.165)), "paint")
    c.add(c.egg((0, -0.1, 0.2), (0.17, 0.15, 0.15)), "paint", 0.07)
    c.add(c.path([(0, 0.2, 0.2), (0, 0.29, 0.27), (0, 0.34, 0.36)], [0.1, 0.066, 0.02]), "paint", 0.05)
    c.add(c.limb((0, -0.09, 0.28), (0, -0.1, 0.45), 0.1, 0.12), "paint", 0.06)
    c.add(c.egg((0, -0.1, 0.505), (0.165, 0.165, 0.16)), "paint", 0.03)
    for s in (-1, 1):
        c.add(c.egg((s * 0.105, -0.16, 0.46), (0.05, 0.045, 0.045)), "paint", 0.04)
        for k, (y, z, long) in enumerate(((0.0, 0.225, 0.15), (0.045, 0.195, 0.16), (0.075, 0.16, 0.15))):
            c.add(c.egg((s * (0.215 - k * 0.004), y + 0.04, z), (0.032, long, 0.05), (0.3, 0, s * 0.12)), "paint_light" if k else "paint", 0.012)
    c.carve(np.where(c.z < 0.006, c.z - 0.006, 9.0) * -1 * -1, 0.002)
    ob = c.mesh(7600)
    beak = Clay((-0.13, -0.44, 0.38), (0.13, -0.2, 0.56), 0.0052)
    beak.add(beak.egg((0, -0.285, 0.482), (0.078, 0.075, 0.026), (0.12, 0, 0)), "beak")
    beak.add(beak.egg((0, -0.35, 0.48), (0.066, 0.05, 0.016), (-0.16, 0, 0)), "beak", 0.03)
    beak.add(beak.egg((0, -0.29, 0.447), (0.058, 0.075, 0.016), (-0.1, 0, 0)), "beak", 0.004)
    beak.add(beak.egg((0, -0.29, 0.462), (0.05, 0.07, 0.01)), "pink", 0.004)
    for s in (-1, 1):
        beak.carve(beak.egg((s * 0.022, -0.315, 0.506), (0.007, 0.012, 0.012)), 0.005)
    tuft = [tube([(x, -0.07, 0.65), (x * 1.6, -0.05 + abs(x), 0.7), (x * 3, -0.01, 0.725)], [0.014, 0.011, 0.002], "paint", 7, smooth_steps=4) for x in (-0.018, 0.0, 0.018)]
    bow = [place(ball(0.055, "coral", size=(1, 0.42, 0.72), seg=20), (s * 0.055, -0.208, 0.335), (0.3, s * 0.35, s * 0.3)) for s in (-1, 1)] + [ball(0.026, "gold", (0, -0.225, 0.335), seg=16)]
    return join(ob, beak.mesh(1500), tuft, bow)


def bottle():
    glass = lathe([(0, 0.015), (0.12, 0.015), (0.16, 0), (0.174, 0.008), (0.182, 0.03), (0.182, 0.41)] + curve([(0.182, 0.41), (0.176, 0.47), (0.142, 0.545), (0.088, 0.61), (0.064, 0.665), (0.06, 0.72)], 6)[1:], "paint", 64, 40)
    label = lathe([(0.1835, 0.085), (0.186, 0.09), (0.186, 0.27), (0.1835, 0.275)], "label", 64)
    bands = [lathe([(0.1862, z), (0.1872, z + 0.002), (0.1872, z + h), (0.1862, z + h + 0.002)], m, 64) for z, h, m in ((0.1, 0.006, "gold"), (0.252, 0.006, "gold"), (0.118, 0.012, "coral"))]
    badge = [cyl(0.05, 0.014, "gold", (0, 0.184, 0.19), (math.pi / 2, 0, 0), 32, 0.004), cyl(0.04, 0.018, "coral", (0, 0.184, 0.19), (math.pi / 2, 0, 0), 32, 0.004)]
    badge += [place(b, turn=(0, 0, math.pi)) for b in [copy(x) for x in badge]]
    foil = lathe([(0.0635, 0.635), (0.071, 0.645), (0.067, 0.7), (0.066, 0.765), (0.08, 0.77), (0.082, 0.79), (0.07, 0.796), (0.07, 0.81)], "foil", 48)
    pleats = around(tube([(0, 0.0705, 0.65), (0, 0.068, 0.76)], 0.004, "foil", 6), 22)
    cork = lathe([(0.052, 0.8), (0.056, 0.83), (0.075, 0.852), (0.08, 0.88), (0.066, 0.905), (0.03, 0.914), (0, 0.915)], "cork", 36, 60)
    wire = around(tube([(0, 0.075, 0.79), (0, 0.082, 0.84), (0, 0.083, 0.88), (0, 0.05, 0.914), (0, 0.02, 0.92)], 0.0045, "steel", 6, smooth_steps=4), 4)
    cap = [cyl(0.036, 0.008, "coral", (0, 0, 0.92), seg=28, bevel=0.003), ring(0.076, 0.005, "steel", (0, 0, 0.79), seg=36, sides=6)]
    return join(glass, label, bands, badge, foil, pleats, cork, wire, cap)


def goblet():
    outer = curve([(0.026, 0.1), (0.022, 0.2), (0.022, 0.31), (0.034, 0.36), (0.075, 0.405), (0.145, 0.47), (0.186, 0.56), (0.192, 0.64), (0.18, 0.72), (0.163, 0.8)], 6)
    glass = lathe([(0, 0), (0.185, 0), (0.198, 0.006), (0.198, 0.014)] + curve([(0.19, 0.018), (0.12, 0.034), (0.05, 0.055), (0.026, 0.1)], 5) + outer[1:] + [(0.158, 0.806), (0.152, 0.8), (0.158, 0.76)], "paint", 64, 40)
    knob = [ball(0.042, "paint_light", (0, 0, 0.21), (1, 1, 0.75), 28), ring(0.036, 0.007, "gold", (0, 0, 0.21), seg=32, sides=8), ring(0.196, 0.005, "gold", (0, 0, 0.012), seg=56, sides=8), ring(0.158, 0.006, "gold", (0, 0, 0.804), seg=56, sides=8)]
    drink = lathe([(0.157, 0.75), (0.1, 0.752), (0, 0.752)], "foam", 48)
    rng = np.random.default_rng(5)
    bubbles = []
    for _ in range(26):
        a, d = rng.uniform(0, TAU), math.sqrt(rng.uniform(0, 1)) * 0.135
        bubbles.append(ball(rng.uniform(0.008, 0.021), "foam", (math.cos(a) * d, math.sin(a) * d, 0.753), seg=12))
    wedge = citrus(0.105, 0.024, "lime", 8)
    place(wedge, (0.13, -0.06, 0.83), (math.pi / 2, 0, 0.5))
    straw = tube([(-0.03, -0.02, 0.6), (-0.075, -0.055, 0.88), (-0.09, -0.066, 0.97), (-0.15, -0.11, 1.02)], 0.0135, "straw", 12, smooth_steps=6)
    rings = [ring(0.0145, 0.004, "white", (-0.0815 - i * 0.003, -0.06 - i * 0.002, 0.915 + i * 0.012), (0.1, -0.2, 0), 16, 6) for i in range(4)]
    return join(glass, knob, drink, bubbles, wedge, straw, rings)


def citrus(r, thick, kind="lime", n=9):
    """A round slice lying down, its middle at the origin."""
    skin = lathe([(r * 0.93, -thick / 2), (r * 0.985, -thick * 0.42), (r, 0), (r * 0.985, thick * 0.42), (r * 0.93, thick / 2)], kind, 48, None)
    pith = lathe([(r * 0.94, thick * 0.47), (0, thick * 0.47)], f"{kind}_pith", 48)
    under = lathe([(0, -thick * 0.47), (r * 0.94, -thick * 0.47)], f"{kind}_pith", 48)
    parts = [skin, pith, under]
    for i in range(n):
        a = i / n * TAU
        pts = []
        half = TAU / n / 2 - 0.045
        for t in np.linspace(-half, half, 7):
            pts.append((math.cos(t) * r * 0.86, math.sin(t) * r * 0.86))
        pts += [(r * 0.14, 0.012 * r), (r * 0.14, -0.012 * r)]
        for s in (-1, 1):
            seg = plate(pts, thick * 0.1, f"{kind}_slice", min(thick * 0.045, r * 0.02), 2, axis="z")
            parts.append(place(seg, (0, 0, s * thick * 0.5), (0, 0, a)))
    return join(parts)


def rocket():
    hull = lathe([(0, 0.05), (0.075, 0.05), (0.1, 0.06), (0.118, 0.1)] + curve([(0.118, 0.1), (0.14, 0.22), (0.148, 0.38), (0.134, 0.56), (0.112, 0.66)], 7)[1:], "paint", 64, 40)
    nose = lathe(curve([(0.111, 0.665), (0.088, 0.755), (0.05, 0.835), (0.016, 0.885), (0, 0.895)], 6), "coral", 64, None)
    parts = [hull, nose, ring(0.112, 0.009, "chrome", (0, 0, 0.663), seg=56, sides=10), tube([(0, 0, 0.88), (0, 0, 0.95)], [0.008, 0.003], "chrome", 8), ball(0.014, "gold", (0, 0, 0.955), seg=16)]
    for z, r in ((0.15, 0.1305), (0.29, 0.146)):
        parts.append(ring(r, 0.004, "paint_dark", (0, 0, z), seg=64, sides=6))
        parts += around(ball(0.0055, "chrome", (0, r + 0.003, z + 0.018), seg=8), 24)
    parts.append(lathe([(0.1478, 0.32), (0.1505, 0.323), (0.1512, 0.352), (0.1495, 0.355)], "ivory", 64))
    fin = [(0.1, 0.33), (0.13, 0.3), (0.235, 0.16), (0.27, 0.04), (0.268, -0.03), (0.245, -0.035), (0.2, 0.03), (0.1, 0.09)]
    f = place(plate(fin, 0.03, "coral", 0.01, 3), turn=(0, 0, 0))
    tip = ball(0.022, "gold", (0, 0.256, -0.03), seg=16)
    parts += around(join(f, tip), 3, start=math.radians(60))
    bell = lathe([(0, 0.04), (0.045, 0.03), (0.08, -0.02), (0.09, -0.024), (0.085, -0.02), (0.056, 0.03), (0.05, 0.06)], "copper", 40, 40, ["coral_glow"] * 2 + ["copper"] * 4)
    parts.append(bell)
    for s in (-1, 1):
        parts += [place(join(ring(0.036, 0.009, "chrome", seg=32, sides=8), ball(0.033, "screen", size=(1, 1, 0.35), seg=24)), (s * 0.147, 0, 0.44), (0, s * math.pi / 2, 0))]
    return place(join(parts), (0, 0, 0.035))


def seal():
    """It looks towards +x, with a ball on its nose."""
    c = Clay((-0.56, -0.36, -0.02), (0.46, 0.36, 0.76), 0.0096)
    c.add(c.path([(-0.38, 0, 0.055), (-0.3, 0, 0.07), (-0.19, 0, 0.115), (-0.06, 0, 0.18), (0.035, 0, 0.27), (0.085, 0, 0.38), (0.115, 0, 0.48), (0.15, 0, 0.56)], [0.03, 0.052, 0.1, 0.15, 0.148, 0.122, 0.11, 0.108]), "paint")
    c.add(c.egg((0.19, 0, 0.585), (0.115, 0.1, 0.092), (0, -0.1, 0)), "paint", 0.04)
    c.add(c.egg((0.07, 0, 0.24), (0.085, 0.1, 0.14), (0, -0.3, 0)), "paint_light", 0.02)
    for s in (-1, 1):
        c.add(c.egg((0.275, s * 0.036, 0.575), (0.052, 0.042, 0.036)), "paint_light", 0.018)
        c.add(c.path([(0.0, s * 0.09, 0.17), (0.07, s * 0.17, 0.075), (0.13, s * 0.29, 0.03)], [0.06, 0.05, 0.03]), "paint", 0.04)
        c.add(c.egg((0.12, s * 0.25, 0.032), (0.08, 0.13, 0.024), (0.12 * s, 0, -s * 0.45)), "paint", 0.05)
        c.add(c.path([(-0.3, s * 0.02, 0.07), (-0.4, s * 0.06, 0.05), (-0.47, s * 0.12, 0.04)], [0.05, 0.035, 0.025]), "paint", 0.03)
        c.add(c.egg((-0.44, s * 0.09, 0.045), (0.1, 0.05, 0.02), (0, 0.1, -s * 0.55)), "paint", 0.03)
        for k in (-0.03, 0.0, 0.03):
            c.carve(c.limb((0.14 + k, s * 0.38, 0.045), (0.12 + k * 0.6, s * 0.27, 0.058), 0.005, 0.003), 0.008)
    body = c.mesh(7600)
    nose = ball(0.03, "gloss_black", (0.325, 0, 0.605), (0.8, 1.2, 0.8), 20)
    hairs = [tube([(0.3, s * 0.06, 0.57 + k * 0.012), (0.33, s * 0.11, 0.572 + k * 0.022), (0.33, s * 0.165, 0.555 + k * 0.034)], [0.0045, 0.0035, 0.001], "ivory", 5, smooth_steps=4) for s in (-1, 1) for k in (-1, 0, 1)]
    r = 0.105
    toy = [ball(r, "ivory", (0.33, 0, 0.735), seg=36)]
    for i in range(3):
        bm = bmesh.new()
        rows = []
        for a in np.linspace(0, math.pi, 13):
            rows.append([bm.verts.new((math.sin(a) * math.cos(p) * (r + 0.0015), math.sin(a) * math.sin(p) * (r + 0.0015), math.cos(a) * (r + 0.0015))) for p in np.linspace(0, TAU / 6, 6)])
        for a, b in zip(rows, rows[1:]):
            for k in range(5):
                bm.faces.new((a[k], b[k], b[k + 1], a[k + 1]))
        bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-5)
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        toy.append(place(put(bm, ["coral", "gold", "screen"][i], None), (0.33, 0, 0.735), (0.35, 0.3, i * TAU / 3)))
    return join(body, nose, hairs, toy)


def eye():
    """A ball that looks towards -z in the game, a unit across."""
    white = ball(0.5, "eye", seg=36)
    parts = [white]
    for r, lift, mat in ((0.31, 0.012, "iris"), (0.265, 0.024, "pupil")):
        a = np.linspace(0, math.asin(r / 0.5), 7)
        profile = [(math.sin(t) * (0.5 + lift * (1 - (t / a[-1]) ** 4)), math.cos(t) * (0.5 + lift * (1 - (t / a[-1]) ** 4))) for t in a[::-1]]
        parts.append(place(lathe(profile, mat, 32, None), turn=(-math.pi / 2, 0, 0)))
    for x, z, r in ((0.1, 0.13, 0.075), (-0.09, -0.08, 0.035)):
        d = math.sqrt(0.25 - x * x - z * z) + 0.022
        parts.append(ball(r, "glint", (x, d, z), (1, 0.25, 1), 14))
    return join(parts)


# ---------- the duel ----------


def fist():
    """A glove closed around something upright. The knuckles look ahead."""
    c = Clay((-0.3, -0.34, -0.3), (0.3, 0.3, 0.3), 0.0085)
    c.add(c.egg((0.01, -0.085, 0), (0.115, 0.085, 0.15)), "glove")
    for i in range(4):
        z = 0.105 - i * 0.068
        r = 0.037 if i < 3 else 0.032
        c.add(c.path([(0.1, -0.075, z), (0.15, 0.02, z), (0.1, 0.105, z), (0.0, 0.118, z - 0.004), (-0.075, 0.07, z - 0.008)], [r, r * 1.06, r * 1.02, r, r * 0.86]), "glove", 0.014)
    c.add(c.path([(-0.06, -0.11, 0.07), (-0.125, -0.03, 0.11), (-0.1, 0.07, 0.115), (-0.03, 0.125, 0.1)], [0.05, 0.047, 0.043, 0.034]), "glove", 0.022)
    c.add(c.limb((0.0, -0.15, -0.016), (0.0, -0.175, -0.022), 0.095, 0.1), "glove", 0.03)
    ob = c.mesh(5200)
    lines = [tube([(0.055 + i * 0.026, -0.155 + abs(i) * 0.004, 0.07), (0.075 + i * 0.026, -0.165, 0.0), (0.055 + i * 0.026, -0.155, -0.075)], 0.0045, "stitch", 6, smooth_steps=5) for i in (-1, 0, 1)]
    cuff = [ring(0.1, 0.026, "paint", (0, -0.25, -0.04), (math.pi / 2 - 0.2, 0, 0), 40, 14), ring(0.108, 0.008, "gold", (0, -0.275, -0.046), (math.pi / 2 - 0.2, 0, 0), 40, 8), ring(0.108, 0.008, "gold", (0, -0.223, -0.034), (math.pi / 2 - 0.2, 0, 0), 40, 8)]
    # Nobody is in there.
    cuff.append(place(lathe([(0.116, 0), (0.1, 0.014), (0.092, 0.004), (0, 0.0)], "inside", 36, 50, ["glove", "inside", "inside"]), (0, -0.292, -0.05), (math.pi / 2 + 0.2, 0, 0)))
    return join(ob, lines, cuff)


def hilt():
    """The handle of a cocktail stick fit for a duel: a cork, wired like a bottle's, under a guard cut like a bottle cap."""
    cork = lathe([(0, -0.44), (0.09, -0.44), (0.115, -0.425), (0.128, -0.39), (0.122, -0.345), (0.094, -0.31)] + curve([(0.094, -0.31), (0.086, -0.2), (0.09, -0.05), (0.098, 0.1), (0.1, 0.16)], 5)[1:], "cork", 40, 50)
    parts = [cork]
    parts += [ring(r, 0.0135, "gold", (0, 0, z), seg=40, sides=10) for r, z in ((0.096, -0.3), (0.101, 0.155), (0.088, -0.14), (0.09, -0.02))]
    twist = []
    for s in (0, math.pi):
        twist.append(tube([(math.cos(s + i / 40 * TAU * 2.5) * 0.095, math.sin(s + i / 40 * TAU * 2.5) * 0.095, -0.29 + i / 40 * 0.44) for i in range(41)], 0.0062, "steel", 6))
    parts += twist
    parts += around(tube([(0, 0.1, -0.315), (0, 0.133, -0.37), (0, 0.126, -0.42), (0, 0.06, -0.455), (0, 0.02, -0.46)], 0.0075, "steel", 6, smooth_steps=4), 4)
    parts.append(cyl(0.05, 0.016, "coral", (0, 0, -0.458), seg=28, bevel=0.005))
    guard = crown_cap(0.24, 0.075)
    parts.append(place(guard, (0, 0, 0.215)))
    parts += [lathe([(0.075, 0.2), (0.085, 0.24), (0.062, 0.27), (0.058, 0.3), (0.05, 0.31), (0, 0.31)], "chrome", 36), ring(0.066, 0.012, "gold", (0, 0, 0.262), seg=36, sides=10)]
    return join(parts)


def crown_cap(r=0.5, high=0.2, mat="paint", inside="ivory"):
    """A bottle cap, its flutes down."""
    bm = bmesh.new()
    n, teeth = 126, 21
    rows = []
    for k, (rr, z, wave) in enumerate(((0.0, 1.0, 0), (0.5, 1.0, 0), (0.8, 0.985, 0), (0.88, 0.94, 0.0), (0.93, 0.83, 0.12), (0.965, 0.55, 0.6), (1.0, 0.15, 1), (1.03, 0.0, 1), (1.0, 0.02, 1), (0.93, 0.5, 0.6), (0.85, 0.86, 0), (0.0, 0.88, 0))):
        if rr == 0:
            rows.append([bm.verts.new((0, 0, z * high))])
            continue
        row = []
        for i in range(n):
            a = i / n * TAU
            d = rr * r * (1 + 0.045 * wave * math.cos(a * teeth))
            row.append(bm.verts.new((math.cos(a) * d, math.sin(a) * d, z * high)))
        rows.append(row)
    for k, (a, b) in enumerate(zip(rows, rows[1:])):
        for i in range(n):
            j = (i + 1) % n
            f = bm.faces.new((a[0], b[j], b[i])) if len(a) == 1 else bm.faces.new((a[i], a[j], b[0])) if len(b) == 1 else bm.faces.new((a[i], a[j], b[j], b[i]))
            f.material_index = 1 if k >= 7 else 0
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    ob = put(bm, None, None)
    ob.data.materials.append(slot(mat))
    ob.data.materials.append(slot(inside))
    ob.data.set_sharp_from_angle(angle=math.radians(50))
    return ob


def cap():
    """The prize in an ice cube, and the steps of the podium: a cap with a glass on it. A unit across."""
    z = 0.2
    parts = [crown_cap(0.5, 0.2), ring(0.36, 0.012, "ivory", (0, 0, z), seg=64, sides=8, size=(1, 1, 0.6)), ring(0.33, 0.006, "ivory", (0, 0, z), seg=64, sides=8, size=(1, 1, 0.8))]
    glass = [(-0.17, 0.17), (0.17, 0.17), (0.022, 0.0), (0.022, -0.14), (0.09, -0.165), (0.09, -0.19), (-0.09, -0.19), (-0.09, -0.165), (-0.022, -0.14), (-0.022, 0.0)]
    parts += [place(plate(glass, 0.026, "ivory", 0.007, axis="z"), (0, 0, z)), cyl(0.034, 0.03, "coral", (0.05, 0.105, z + 0.012), seg=24, bevel=0.008), tube([(0.02, 0.06, z + 0.014), (0.15, 0.24, z + 0.014)], 0.009, "ivory", 8)]
    return join(parts)


def beam():
    """A twisted stick of light, a unit long."""
    n = 60
    core = tube([(0, 0, i / 12) for i in range(13)], [0.022] * 12 + [0.018], "core", 12)
    parts = [core]
    for s in range(3):
        a0 = s / 3 * TAU
        parts.append(tube([(math.cos(a0 + i / n * TAU * 3) * 0.03, math.sin(a0 + i / n * TAU * 3) * 0.03, i / n) for i in range(n + 1)], 0.0185, "neon", 8))
    return join(parts)


def olive_tip():
    """What the stick is for. Upright, about a unit high."""
    parts = []
    c = Clay((-0.5, -0.5, -0.6), (0.5, 0.5, 0.6), 0.022)
    c.add(c.egg((0, 0, 0), (0.37, 0.37, 0.5)), "paint")
    c.carve(c.egg((0, 0, 0.5), (0.15, 0.15, 0.13)), 0.03)
    parts.append(c.mesh(2600))
    parts += [lathe(curve([(0.13, 0.4), (0.12, 0.46), (0.07, 0.5), (0, 0.51)], 4), "pimento", 24, None), ring(0.05, 0.02, "gold", (0, 0, -0.52), seg=20, sides=8)]
    return join(parts)


def arena():
    """A slice of lime to fight on, 9.4 across, its top at 0."""
    r, thick = 4.7, 0.56
    skin = lathe([(4.45, -thick)] + curve([(4.45, -thick), (4.62, -thick * 0.86), (4.7, -thick * 0.5), (4.62, -thick * 0.14), (4.45, -0.012)], 6)[1:], "lime", 128, None)
    pith = lathe([(4.46, -0.014), (4.3, 0.0), (0, 0.0)], "lime_pith", 128, 60)
    under = lathe([(0, -thick), (4.46, -thick)], "lime_pith", 96)
    parts = [skin, pith, under]
    n = 9
    rng = np.random.default_rng(8)
    for i in range(n):
        half = TAU / n / 2
        pts = []
        gap = 0.085
        for t in np.linspace(-half, half, 26):
            d = 4.12 - 0.1 * (abs(t) / half) ** 6
            x, y = math.cos(t) * d, math.sin(t) * d
            # The walls between two segments are as thick at the middle as outside.
            lim = math.tan(half) * x - gap / math.cos(half)
            pts.append((x, max(-lim, min(lim, y))))
        pts += [(0.62, math.tan(half) * 0.62 - gap / math.cos(half)), (0.5, 0), (0.62, -math.tan(half) * 0.62 + gap / math.cos(half))]
        seg = plate(pts, 0.09, "lime_slice", 0.034, 3, axis="z")
        parts.append(place(seg, (0, 0, -0.012), (0, 0, i / n * TAU)))
        if i % 3 == 1:
            a = i / n * TAU + rng.uniform(-0.12, 0.12)
            parts.append(place(ball(0.17, "ivory", size=(1.6, 0.8, 0.5), seg=20), (math.cos(a) * 1.5, math.sin(a) * 1.5, 0.045), (0, 0, a)))
    # Drops of juice along the edge.
    for _ in range(26):
        a, d = rng.uniform(0, TAU), rng.uniform(4.2, 4.5)
        parts.append(ball(rng.uniform(0.03, 0.085), "ice", (math.cos(a) * d, math.sin(a) * d, 0.0), (1, 1, 0.55), 14))
    return join(parts)


def coupe():
    """The giant glass the arena rests on: about 11 across, its rim at 0."""
    outer = curve([(0.5, -9.2), (0.42, -8.2), (0.5, -7.0), (1.5, -6.1), (3.6, -4.9), (5.0, -3.1), (5.5, -1.4), (5.6, -0.15)], 8)
    glass = lathe([(0, -11.4), (4.0, -11.4), (4.2, -11.32), (4.1, -11.24)] + curve([(4.1, -11.24), (2.0, -10.8), (0.8, -10.2), (0.5, -9.2)], 6)[1:] + outer[1:] + [(5.56, -0.06), (5.48, -0.1), (5.46, -0.3)], "ice", 96, 40)
    return join(glass, ring(5.55, 0.05, "gold", (0, 0, -0.1), seg=128, sides=8), ring(4.16, 0.05, "gold", (0, 0, -11.32), seg=96, sides=8))


# ---------- around the road ----------


def cup():
    """A party cup with ribs and a rolled rim. About 0.76 high."""
    outer = [(0, 0.03), (0.2, 0.03), (0.215, 0.0), (0.236, 0.0), (0.243, 0.012), (0.244, 0.05)]
    for i in range(5):
        z = 0.09 + i * 0.045
        r = 0.246 + z * 0.128
        outer += [(r, z), (r + 0.009, z + 0.01), (r + 0.009, z + 0.022), (r + 0.004, z + 0.032)]
    outer += [(0.297, 0.36), (0.302, 0.372), (0.306, 0.38), (0.339, 0.64), (0.346, 0.655), (0.344, 0.67), (0.35, 0.735)]
    lip = [(0.372, 0.737), (0.38, 0.75), (0.372, 0.764), (0.352, 0.764), (0.34, 0.75)]
    inner = [(0.335, 0.73), (0.3, 0.45)]
    n = len(outer) + len(lip) - 1
    return lathe(outer + lip + inner, "paint", 56, 34, ["paint"] * n + ["white"] * 2)


def filling():
    """What is in the cup, tinted like the drink: bubbles, ice, a straw and a slice."""
    drink = lathe([(0.3, 0.6), (0.327, 0.62), (0.32, 0.626), (0, 0.63)], "paint", 48, 60)
    rng = np.random.default_rng(2)
    parts = [drink]
    for _ in range(30):
        a, d = rng.uniform(0, TAU), 0.29 * rng.uniform(0.3, 1) ** 0.5
        parts.append(ball(rng.uniform(0.01, 0.03), "foam", (math.cos(a) * d, math.sin(a) * d, 0.632), seg=10))
    for x, y, t in ((0.08, 0.1, 0.4), (-0.11, 0.05, 1.1), (0.0, -0.12, 0.2)):
        parts.append(box((0.14, 0.14, 0.13), "ice", (x, y, 0.645), (0.2 * t, 0.3, t), 0.022))
    straw = tube([(0.12, -0.05, 0.5), (0.17, -0.1, 0.85), (0.19, -0.115, 0.98), (0.3, -0.18, 1.06)], 0.022, "straw", 12, smooth_steps=6)
    parts += [straw] + [ring(0.0235, 0.006, "white", (0.176 + i * 0.004, -0.104 - i * 0.003, 0.9 + i * 0.018), (0.12, 0.2, 0), 16, 6) for i in range(4)]
    parts.append(place(citrus(0.17, 0.045, "orange", 8), (-0.3, -0.12, 0.8), (math.pi / 2, 0.2, 0.35)))
    return join(parts)


def umbrella():
    """Paper, wood and a toothpick, two across, open at 0."""
    n = 14
    parts = []
    for i in range(n):
        bm = bmesh.new()
        rows = []
        for k in np.linspace(0.04, 1, 9):
            row = []
            for j in range(5):
                a = (i + j / 4) / n * TAU
                fold = math.cos((j / 4 - 0.5) * math.pi) * 0.05 * k
                d = k * (1 - 0.035 * math.sin(j / 4 * math.pi))
                row.append(bm.verts.new((math.cos(a) * d, math.sin(a) * d, 0.44 * (1 - k**1.25) - fold * 0.8)))
            rows.append(row)
        for r, (a, b) in enumerate(zip(rows, rows[1:])):
            for j in range(4):
                f = bm.faces.new((a[j], a[j + 1], b[j + 1], b[j]))
                f.material_index = 1 if r in (5,) or (r in (2, 3) and i % 2 == 0) else 0
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        ob = put(bm, None, 70)
        ob.data.materials.append(slot("paper"))
        ob.data.materials.append(slot("paper_light"))
        parts.append(modify(ob, "SOLIDIFY", thickness=0.012, offset=0))
        a = i / n * TAU
        parts.append(tube([(math.cos(a) * d, math.sin(a) * d, 0.44 * (1 - d**1.25) - 0.022) for d in np.linspace(0.05, 0.97, 7)], 0.011, "wood", 6))
        parts.append(tube([(math.cos(a) * 0.05, math.sin(a) * 0.05, 0.08), (math.cos(a) * 0.5, math.sin(a) * 0.5, 0.235)], 0.008, "wood", 5))
    parts += [cyl(0.026, 1.85, "wood", (0, 0, -0.42), seg=14), cyl(0.065, 0.1, "wood_dark", (0, 0, 0.07), seg=18, bevel=0.012), cyl(0.05, 0.05, "gold", (0, 0, 0.455), seg=18, bevel=0.012), ball(0.036, "coral", (0, 0, 0.52), seg=16)]
    return join(parts)


def ice_cube(seed=1, cracks=7):
    """A unit across, worn round, with air caught inside."""
    rng = np.random.default_rng(seed)
    c = Clay((-0.6, -0.6, -0.6), (0.6, 0.6, 0.6), 0.03)
    q = np.stack([np.abs(c.x) - 0.36, np.abs(c.y) - 0.36, np.abs(c.z) - 0.36])
    d = np.sqrt((np.maximum(q, 0) ** 2).sum(0)) + np.minimum(q.max(0), 0) - 0.12
    d = d + 0.012 * np.sin(c.x * 9 + 1) * np.sin(c.y * 8) * np.sin(c.z * 10 + 2)
    c.add(d.astype(np.float32), "ice")
    for s in (-1, 1):
        c.carve(c.egg((0, 0, s * 0.56), (0.32, 0.32, 0.13)), 0.05)
    return c.mesh(2600)


def ice_heart(seed=1):
    """The white cracks and bubbles in the middle of an ice cube."""
    rng = np.random.default_rng(seed)
    parts = []
    for _ in range(6):
        bm = bmesh.new()
        n = 9
        mid = bm.verts.new((0, 0, rng.uniform(-0.03, 0.03)))
        edge = [bm.verts.new((math.cos(i / n * TAU) * rng.uniform(0.1, 0.24), math.sin(i / n * TAU) * rng.uniform(0.1, 0.24), rng.uniform(-0.03, 0.03))) for i in range(n)]
        for i in range(n):
            bm.faces.new((mid, edge[i], edge[(i + 1) % n]))
        parts.append(place(modify(put(bm, "ice_crack", 10), "SOLIDIFY", thickness=0.006), rng.uniform(-0.12, 0.12, 3), rng.uniform(0, 6, 3)))
    for _ in range(26):
        p = rng.normal(0, 0.16, 3).clip(-0.36, 0.36)
        parts.append(ball(rng.uniform(0.008, 0.026), "ice_crack", p, (1, 1, 1.4), 8))
    return join(parts)


def orange():
    """A planet, a unit in radius: peel in squares that repeat, a navel below, a stem and leaves above."""
    n = 40
    bm = bmesh.new()
    uv = bm.loops.layers.uv.new("uv")
    for axis in range(3):
        for s in (-1, 1):
            grid = []
            for i in range(n + 1):
                row = []
                for j in range(n + 1):
                    a, b = math.tan((i / n - 0.5) * math.pi / 2), math.tan((j / n - 0.5) * math.pi / 2)
                    v = [0, 0, 0]
                    v[axis], v[(axis + 1) % 3], v[(axis + 2) % 3] = s, a, b
                    v = Vector(v).normalized()
                    dent = 0.05 * math.exp(-((1 - v.z) / 0.012)) + 0.018 * math.exp(-((1 + v.z) / 0.004))
                    row.append(bm.verts.new(v * (1 - dent)))
                grid.append(row)
            for i in range(n):
                for j in range(n):
                    f = bm.faces.new((grid[i][j], grid[i + 1][j], grid[i + 1][j + 1], grid[i][j + 1]))
                    for loop, (x, y) in zip(f.loops, ((i, j), (i + 1, j), (i + 1, j + 1), (i, j + 1))):
                        loop[uv].uv = (x / n * 14, y / n * 14)
    me = bpy.data.meshes.new("orange")
    bmesh.ops.remove_doubles(bm, verts=bm.verts, dist=1e-6)
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    bm.to_mesh(me)
    bm.free()
    return dress(me, "orange", None)


def leafy():
    """The stem and three leaves on top of the orange planet. The top of the planet is at 0; the planet's radius is 1."""
    parts = [lathe(curve([(0.085, -0.06), (0.07, -0.03), (0.034, 0.0), (0.026, 0.06), (0.03, 0.1)], 5) + [(0, 0.104)], "stem", 20, 50)]
    star = [((0.12 if i % 2 == 0 else 0.055) * math.cos(i / 10 * TAU), (0.12 if i % 2 == 0 else 0.055) * math.sin(i / 10 * TAU)) for i in range(10)]
    parts.append(place(plate(star, 0.02, "stem", 0.006, axis="z"), (0, 0, -0.035)))
    for turn, long, lift in ((0.3, 0.62, 0.22), (2.5, 0.5, 0.34), (4.3, 0.42, 0.16)):
        bm = bmesh.new()
        rows = []
        for i in range(17):
            k = i / 16
            half = 0.36 * long * math.sin(k**0.8 * math.pi) ** 0.9 * (1 - 0.25 * k) + 0.002
            row = []
            for j in range(9):
                u = j / 4 - 1
                x = 0.03 + k * long
                z = 0.05 + lift * math.sin(k * 2.2) * long + abs(u) * half * 0.38 - 0.02 * math.sin(k * 24) * abs(u) ** 2 * half * 3
                row.append(bm.verts.new((x, u * half, z)))
            rows.append(row)
        for a, b in zip(rows, rows[1:]):
            for j in range(8):
                bm.faces.new((a[j], b[j], b[j + 1], a[j + 1]))
        bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
        leaf = modify(put(bm, "leaf", None), "SOLIDIFY", thickness=0.01)
        vein = [tube([(0.03 + k * long, 0, 0.056 + lift * math.sin(k * 2.2) * long) for k in np.linspace(0, 0.97, 9)], [0.012] * 6 + [0.008, 0.006, 0.003], "leaf_vein", 6)]
        for k in np.linspace(0.15, 0.8, 6):
            for s in (-1, 1):
                half = 0.36 * long * math.sin(k**0.8 * math.pi) ** 0.9 * (1 - 0.25 * k)
                at = lambda t: (0.03 + (k + t * 0.1) * long, s * t * half * 0.85, 0.056 + lift * math.sin((k + t * 0.1) * 2.2) * long + t * half * 0.33)  # noqa: E731
                vein.append(tube([at(0), at(0.5), at(1)], [0.006, 0.005, 0.002], "leaf_vein", 5))
        parts.append(place(join(leaf, vein), turn=(0, 0, turn)))
    return join(parts)


def olive():
    c = Clay((-1.05, -1.05, -1.2), (1.05, 1.05, 1.2), 0.035)
    c.add(c.egg((0, 0, 0), (0.86, 0.86, 1.02)), "olive")
    c.carve(c.egg((0, 0, 1.02), (0.36, 0.36, 0.3)), 0.08)
    ob = c.mesh(5200)
    red = Clay((-0.4, -0.4, 0.6), (0.4, 0.4, 1.2), 0.02)
    red.add(red.egg((0, 0, 0.86), (0.31, 0.31, 0.2)), "pimento")
    for i in range(4):
        a = i / 4 * TAU + 0.4
        red.add(red.egg((math.cos(a) * 0.13, math.sin(a) * 0.13, 0.98), (0.15, 0.15, 0.09)), "pimento", 0.05)
    pick = [cyl(0.035, 3.6, "wood", (0, 0, 0.1), (0.5, 0.25, 0), 12, 0.01), ball(0.13, "gold", (0.42, -0.83, 1.62), seg=20)]
    return join(ob, red.mesh(1200), pick)


def cherry():
    c = Clay((-1.1, -1.1, -1.1), (1.1, 1.1, 1.1), 0.036)
    c.add(c.egg((0, 0, -0.02), (0.98, 0.98, 0.93)), "cherry")
    c.carve(c.egg((0, 0, 0.98), (0.42, 0.42, 0.24)), 0.22)
    c.carve(c.limb((0.0, 0.99, 0.6), (0.0, 1.02, -0.6), 0.03, 0.03), 0.12)
    ob = c.mesh(5200)
    stalk = tube([(0, 0, 0.68), (0.06, 0, 1.1), (0.26, 0.05, 1.7), (0.66, 0.1, 2.2), (0.8, 0.12, 2.34)], [0.06, 0.042, 0.04, 0.048, 0.085], "stem", 12, smooth_steps=8)
    return join(ob, stalk)


def ramp():
    """Planks on beams. The high end is ahead; it is 5.2 wide, 5 long and 1.15 high, from its middle on the ground."""
    parts = []
    rng = np.random.default_rng(4)
    long, high, half = 5.0, 1.15, 2.6
    slope = math.atan2(high, long)
    up = lambda y: (y / long + 0.5) * high  # noqa: E731
    n = 13
    for i in range(n):
        y = -long / 2 + (i + 0.5) * long / n
        jut = rng.uniform(-0.07, 0.07)
        plank = box((half * 2 - 0.1 + rng.uniform(-0.08, 0.05), long / n - 0.035, 0.09), "wood" if i % 3 else "wood_dark", bevel=0.018, seg=2)
        parts.append(place(plank, (jut * 0.4, y, up(y) - 0.05), (slope + rng.uniform(-0.006, 0.006), 0, rng.uniform(-0.006, 0.006))))
        for x in (-2.2, -0.75, 0.75, 2.2):
            parts.append(cyl(0.035, 0.02, "steel", (x, y, up(y) + 0.003), (slope, 0, 0), 10, 0.008))
    for x in (-2.35, -0.8, 0.8, 2.35):
        parts.append(box((0.16, long * 1.02, 0.16), "wood_dark", (x, 0, high / 2 - 0.17), (slope, 0, 0), 0.02))
        for y in (0.6, 1.6, 2.36):
            parts.append(box((0.14, 0.14, up(y) - 0.16), "wood_dark", (x, y, (up(y) - 0.16) / 2), bevel=0.02))
    for s in (-1, 1):
        parts.append(tube([(s * 2.35, 0.5, 0.05), (s * 2.35, 2.36, 0.95)], 0.05, "wood", 8))
        # A lit rope along each side.
        pts = [(s * 2.62, y, up(y) + 0.13 + 0.03 * math.cos(y * 5)) for y in np.linspace(-2.4, 2.45, 30)]
        parts.append(tube(pts, 0.03, "leather", 7))
        for y in np.linspace(-2.2, 2.3, 9):
            parts += [cyl(0.035, 0.26, "wood_dark", (s * 2.62, y, up(y) + 0.03), seg=8), ball(0.075, "lamp", (s * 2.62, y, up(y) + 0.2), seg=14)]
    # Three painted arrows.
    for y in (-1.5, 0.0, 1.5):
        arrow = plate([(-1.1, -0.35), (0, 0.42), (1.1, -0.35), (1.1, 0.02), (0, 0.8), (-1.1, 0.02)], 0.02, "ivory", 0, axis="z")
        parts.append(place(arrow, (0, y - 0.2, up(y - 0.2) + 0.004), (slope, 0, 0)))
    return join(parts)


def tower(high, w=0.7):
    """Trusses with lights."""
    parts = []
    for x in (-w / 2, w / 2):
        for y in (-w / 2, w / 2):
            parts.append(cyl(0.055, high, "chrome", (x, y, high / 2), seg=14))
    steps = int(high / 0.75)
    for i in range(steps):
        z0, z1 = i / steps * high, (i + 1) / steps * high
        for a, b in (((-1, -1), (1, -1)), ((1, -1), (1, 1)), ((1, 1), (-1, 1)), ((-1, 1), (-1, -1))):
            p, q = (a, b) if i % 2 else (b, a)
            parts.append(tube([(p[0] * w / 2, p[1] * w / 2, z0), (q[0] * w / 2, q[1] * w / 2, z1)], 0.026, "steel", 8))
            parts.append(tube([(a[0] * w / 2, a[1] * w / 2, z1), (b[0] * w / 2, b[1] * w / 2, z1)], 0.026, "steel", 8))
    return parts


def gate():
    """Over the start line: 11 apart, the beam from 4.55 to 5.75. The checks go on it separately. People come from behind."""
    parts = []
    for s in (-1, 1):
        parts.append(place(join(tower(6.1)), (s * 5.95, 0, -0.5)))
        parts += [box((1.15, 1.15, 0.3), "gunmetal", (s * 5.95, 0, -0.45), bevel=0.05), box((1.3, 1.3, 0.08), "coral", (s * 5.95, 0, -0.27), bevel=0.03)]
        parts += [box((0.95, 0.75, 0.16), "coral", (s * 5.95, 0, 5.72), bevel=0.05)]
        # A stack of loudspeakers.
        for i, z in enumerate((0.25, 1.35)):
            parts.append(box((0.9, 0.6, 1.02), "black", (s * 5.95, -0.62, z + 0.2), bevel=0.05))
            for r, dz in ((0.3, -0.16), (0.16, 0.32)):
                cone = lathe([(r * 1.12, 0), (r * 1.14, 0.03), (r, 0.035), (r * 0.9, 0.01), (r * 0.42, -0.07), (r * 0.36, -0.03), (0, 0.0)], "steel", 28, 40, ["chrome", "chrome", "gunmetal", "gunmetal", "coral", "coral"])
                parts.append(place(cone, (s * 5.95, -0.93, z + 0.2 + dz), (math.pi / 2, 0, 0)))
        # A bottle on top, ready to pop.
        parts.append(place(join(wine()), (s * 5.95, 0, 5.8), size=1.7))
    parts += [box((11.4, 0.34, 1.18), "paint_dark", (0, 0, 5.12), bevel=0.06), box((11.5, 0.42, 0.13), "gold", (0, 0, 5.74), bevel=0.04), box((11.5, 0.42, 0.13), "gold", (0, 0, 4.5), bevel=0.04)]
    for i in range(33):
        x = -5.6 + i * 0.35
        for z in (5.74, 4.5):
            for y in (-0.22, 0.22):
                parts.append(ball(0.062, "lamp", (x, y, z), seg=12))
    # Flags on a line.
    for i in range(17):
        x = -5.3 + i * 0.6625
        z = 4.32 - 0.22 * (1 - (x / 5.6) ** 2)
        flag = plate([(-0.18, 0), (0.18, 0), (0, -0.42)], 0.02, ["coral", "gold", "ivory", "screen"][i % 4], 0.004)
        parts.append(place(flag, (x, 0, z), (0.12, 0, math.pi / 2)))
    parts.append(tube([(x, 0, 4.33 - 0.22 * (1 - (x / 5.6) ** 2)) for x in np.linspace(-5.55, 5.55, 24)], 0.018, "ivory", 6))
    return join(parts)


def sign():
    """A board with bulbs around it, 2.6 by 1.6, its middle at 0. The arrow goes on its back side, towards who comes."""
    parts = [box((2.75, 0.12, 1.75), "gunmetal", bevel=0.05), box((2.82, 0.17, 0.1), "gold", (0, 0, 0.86), bevel=0.03), box((2.82, 0.17, 0.1), "gold", (0, 0, -0.86), bevel=0.03)]
    parts += [box((0.1, 0.17, 1.8), "gold", (s * 1.37, 0, 0), bevel=0.03) for s in (-1, 1)]
    for i in range(12):
        parts += [ball(0.055, "lamp", (-1.24 + i * 0.2255, -0.1, z), seg=12) for z in (-0.86, 0.86)]
    for i in range(6):
        parts += [ball(0.055, "lamp", (x, -0.1, -0.62 + i * 0.248), seg=12) for x in (-1.37, 1.37)]
    parts += [cyl(0.075, 1.9, "chrome", (s * 0.8, 0.02, -1.75), seg=16) for s in (-1, 1)]
    parts += [box((2.0, 0.3, 0.14), "gunmetal", (0, 0.02, -2.65), bevel=0.04)]
    return join(parts)


def hoop():
    """Light to drive through. The road is 10 wide; its middle is at 0."""
    pts = [(-5.75, 0, -0.5), (-5.75, 0, 3.6), (-2.9, 0, 6.7), (2.9, 0, 6.7), (5.75, 0, 3.6), (5.75, 0, -0.5)]
    line = []
    for a, b, c in zip([pts[0]] + pts, pts, pts[1:] + [pts[-1]]):
        a, b, c = (np.array(p, float) for p in (a, b, c))
        if np.allclose(a, b) or np.allclose(b, c):
            line.append(tuple(b))
            continue
        p, q = b + (a - b) / np.linalg.norm(a - b) * 0.7, b + (c - b) / np.linalg.norm(c - b) * 0.7
        for t in np.linspace(0, 1, 8):
            line.append(tuple(p * (1 - t) ** 2 + 2 * b * t * (1 - t) + q * t**2))
    parts = [tube(line, 0.11, "neon", 12)]
    parts.append(tube([(x * 1.045, 0.0, z * 1.03 + 0.05) for x, _, z in line], 0.075, "chrome", 10))
    at = np.array(line)
    along = np.concatenate([[0], np.cumsum(np.linalg.norm(np.diff(at, axis=0), axis=1))])
    for d in np.linspace(0.5, along[-1] - 0.5, 18):
        p = np.array([np.interp(d, along, at[:, k]) for k in range(3)])
        q = p * np.array([1.045, 1, 1.03]) + np.array([0, 0, 0.05])
        mid = (p + q) / 2
        a = math.atan2(q[2] - p[2], q[0] - p[0])
        parts.append(box((0.42, 0.2, 0.13), "gunmetal", tuple(mid), (0, -a, 0), 0.03))
    for s in (-1, 1):
        parts += [box((0.9, 0.8, 0.34), "gunmetal", (s * 5.8, 0, -0.55), bevel=0.06), box((0.7, 0.6, 0.1), "coral", (s * 5.8, 0, -0.34), bevel=0.03)]
    return join(parts)


def bracket():
    """Holds the glowing rail to the road. Its middle is where the rail runs."""
    return join(box((0.16, 0.24, 0.5), "chrome", (0.06, 0, -0.14), bevel=0.035), ring(0.185, 0.045, "chrome", turn=(math.pi / 2, 0, 0), seg=24, sides=10), box((0.42, 0.3, 0.1), "gunmetal", (-0.05, 0, -0.35), bevel=0.03), cyl(0.045, 0.03, "gold", (-0.16, 0, -0.29), seg=10, bevel=0.008))


def pop():
    """The cork that comes after you. Along y, about a unit."""
    cork = lathe([(0, -0.46), (0.2, -0.46), (0.225, -0.43), (0.215, 0.02), (0.25, 0.1), (0.31, 0.17), (0.33, 0.28), (0.28, 0.4), (0.14, 0.46), (0, 0.47)], "cork", 36, 50)
    parts = [cork, ring(0.222, 0.02, "steel", (0, 0, 0.03), seg=32, sides=8)]
    parts += around(tube([(0, 0.222, 0.02), (0, 0.3, 0.12), (0, 0.345, 0.27), (0, 0.27, 0.42), (0, 0.08, 0.485)], 0.017, "steel", 7, smooth_steps=5), 4)
    parts += [cyl(0.15, 0.03, "coral", (0, 0, 0.485), seg=28, bevel=0.01), ring(0.1, 0.008, "ivory", (0, 0, 0.502), seg=24, sides=6)]
    parts += [tube([(0.25, 0, 0.03), (0.33, 0.03, 0.02), (0.36, 0.0, -0.03), (0.33, -0.03, 0.0)], 0.014, "steel", 6, closed=True)]
    return place(join(parts), turn=(-math.pi / 2, 0, 0))


def puddle():
    """A drink somebody spilled: about 2.3 by 1.9, thick at the edge like a real one."""
    c = Clay((-1.35, -1.15, -0.06), (1.35, 1.15, 0.3), 0.021)
    rng = np.random.default_rng(9)
    d = c.egg((0, 0, 0), (0.95, 0.72, 0.075))
    c.add(d, "paint")
    for i in range(9):
        a = i / 9 * TAU + rng.uniform(-0.2, 0.2)
        r = rng.uniform(0.18, 0.36)
        c.add(c.egg((math.cos(a) * 0.86, math.sin(a) * 0.66, 0), (r, r, 0.07)), "paint", 0.12)
    for _ in range(7):
        a = rng.uniform(0, TAU)
        r = rng.uniform(0.05, 0.1)
        c.add(c.egg((math.cos(a) * 1.18, math.sin(a) * 0.98, 0), (r, r, 0.05)), "paint", 0.02)
    ob = c.mesh(2600)
    more = [ball(rng.uniform(0.03, 0.08), "foam", (rng.uniform(-0.6, 0.6), rng.uniform(-0.45, 0.45), 0.07), (1, 1, 0.6), 12) for _ in range(16)]
    more.append(box((0.3, 0.3, 0.28), "ice", (0.3, 0.15, 0.13), (0.3, 0.5, 0.7), 0.05))
    more.append(place(citrus(0.33, 0.07, "lime", 8), (-0.35, -0.12, 0.1), (0.15, 0.1, 0)))
    return join(ob, more)


def flame():
    """From the pipes, a unit long, towards behind."""
    ob = lathe(curve([(0, -0.1), (0.3, -0.05), (0.46, 0.1), (0.42, 0.3), (0.26, 0.58), (0.1, 0.84), (0, 1.0)], 5), "neon", 20, None)
    for v in ob.data.vertices:
        a = math.atan2(v.co.y, v.co.x)
        k = 1 + 0.16 * math.sin(a * 5 + v.co.z * 7) * min(1, max(0, v.co.z) * 2.5)
        v.co.x *= k
        v.co.y *= k
    return place(ob, turn=(math.pi / 2, 0, 0))


# name: (what makes it, how many triangles a phone gets close by and far away, how deep its creases look)
ALL = {
    "kart": (kart, 19000, 2600, 0.3),
    "wheel": (wheel, 3800, far_wheel, 0.4),
    "piece0": (pawn, 5200, 700, 0.4),
    "piece1": (rook, 8200, 900, 0.3),
    "piece2": (bishop, 6200, 750, 0.4),
    "piece3": (knight, 9000, 1100, 0.35),
    "piece4": (queen, 8600, 1000, 0.35),
    "piece5": (king, 8200, 1000, 0.35),
    "piece6": (duck, 7000, 900, 0.4),
    "piece7": (bottle, 6200, 800, 0.35),
    "piece8": (goblet, 8400, 900, 0.35),
    "piece9": (rocket, 8000, 900, 0.35),
    "piece10": (seal, 7000, 1000, 0.4),
    "eye": (eye, 1100, 260, 0.3),
    "fist": (fist, 4600, None, 0.35),
    "hilt": (hilt, 6400, None, 0.35),
    "beam": (beam, None, None, 0.2),
    "tip": (olive_tip, None, None, 0.3),
    "cap": (cap, 3600, 420, 0.4),
    "arena": (arena, 11000, None, 0.08),
    "coupe": (coupe, 5200, None, 0.3),
    "cup": (cup, 1700, 420, 0.6),
    "filling": (filling, 2200, 520, 0.4),
    "umbrella": (umbrella, 3600, 560, 0.5),
    "ice": (ice_cube, None, 220, 0.3),
    "heart": (ice_heart, None, 300, 0.3),
    "orange": (orange, None, 4600, 0),
    "leafy": (leafy, None, None, 0.4),
    "olive": (olive, 3200, None, 0.4),
    "cherry": (cherry, 2800, None, 0.4),
    "ramp": (ramp, 9000, 2600, 0.3),
    "gate": (gate, 12000, None, 0.12),
    "sign": (sign, 4200, 900, 0.3),
    "hoop": (hoop, 2600, None, 0.1),
    "bracket": (bracket, None, 150, 0.6),
    "pop": (pop, None, None, 0.4),
    "puddle": (puddle, 4600, 420, 0.2),
    "flame": (flame, None, None, 0),
}


def layout(ob, name):
    """How the pictures lie, for what doesn't just repeat."""
    if name == "orange":
        me = ob.data
        uv = np.empty(len(me.loops) * 2, np.float32)
        me.uv_layers[0].data.foreach_get("uv", uv)
        uv = uv.reshape(-1, 2)
        tri = np.empty(len(me.loop_triangles) * 3, np.int32)
        me.loop_triangles.foreach_get("loops", tri)
        return lambda p, names, which: uv[tri]
    return None


def build(name, out, look=False):
    make, keep, far, reach = ALL[name]
    fresh()
    ob = make()
    if isinstance(ob, list):
        ob = join(ob)
    if keep:
        ob = fewer(ob, keep)
    bpy.context.view_layer.update()
    ob.data.calc_loop_triangles()
    uv = layout(ob, name)
    corners, triangles = pack(ob, ao=reach > 0, uv=uv, reach=reach or 0.3)
    if name in ("arena",):
        # The pulp's picture is a whole slice, seen from above.
        pulp = corners[:, 8] == SLICE + 1
        x, z = corners[pulp, 0], corners[pulp, 2]
        turn = np.arctan2(-z, x) / TAU * 9 + 0.5
        corners[pulp, 6] = np.hypot(x, z) / 4.3 * 1.5
        corners[pulp, 7] = turn * 1.0
    n, t = save(f"{out}/{name}.bin", corners, triangles)
    line = f"{name}: {n} corners, {t} triangles"
    if far:
        small = far() if callable(far) else fewer(ob, far)
        small.data.calc_loop_triangles()
        c2, t2 = pack(small, ao=reach > 0, uv=layout(small, name), reach=reach or 0.3)
        n2, k2 = save(f"{out}/{name}.far.bin", c2, t2)
        line += f", far {n2} and {k2}"
        bpy.data.objects.remove(small)
    print("MADE", line, flush=True)
    if look:
        preview(ob, f"{out}/{name}.png", turn=LOOKS.get(name, (0.6, 0.38))[0], high=LOOKS.get(name, (0.6, 0.38))[1])


LOOKS = {"kart": (0.75, 0.42), "piece3": (1.2, 0.2), "piece10": (1.1, 0.3), "piece6": (math.pi - 0.6, 0.25), "eye": (0.3, 0.2), "arena": (0.4, 0.6), "gate": (math.pi - 0.4, 0.12), "sign": (math.pi - 0.4, 0.2), "ramp": (math.pi - 0.7, 0.4), "wheel": (1.15, 0.2), "fist": (0.5, 0.3), "coupe": (0.4, 0.2)}

if __name__ == "__main__":
    args = sys.argv[sys.argv.index("--") + 1 :]
    look = "--look" in args
    args = [a for a in args if a != "--look"]
    os.makedirs(args[0], exist_ok=True)
    for name in args[1:] or ALL:
        try:
            build(name, args[0], look)
        except Exception as e:  # noqa: BLE001
            import traceback

            traceback.print_exc()
            print("BROKEN", name, repr(e), flush=True)

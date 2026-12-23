"""The surfaces of the models and the sky, computed from noise: nothing here was photographed or downloaded.

    python3 pictures.py <out folder>

skin.webp     eight squares, one above the other: how light each surface is, spot by spot (128 is unchanged)
bumps.webp    the same squares: the slope of the surface in red and green, how rough it is in blue
sky.webp      the whole sky as a map, for the background and for what shiny things reflect
"""
import sys

import numpy as np
from PIL import Image
from scipy.ndimage import gaussian_filter, map_coordinates, zoom
from scipy.spatial import cKDTree

N = 512
rng = np.random.default_rng(12)
gy, gx = np.mgrid[0:N, 0:N] / N


def noise(scale, seed=0, stretch=(1, 1)):
    """Soft noise that repeats without a seam. Scale is the size of a blob, in pixels."""
    r = np.random.default_rng(seed)
    f = np.fft.fft2(r.normal(size=(N, N)))
    ky, kx = np.meshgrid(np.fft.fftfreq(N), np.fft.fftfreq(N), indexing="ij")
    f *= np.exp(-((kx * stretch[0]) ** 2 + (ky * stretch[1]) ** 2) * (scale * 2.2) ** 2)
    out = np.real(np.fft.ifft2(f))
    return (out - out.mean()) / out.std()


def fbm(scale, octaves=5, seed=0, stretch=(1, 1)):
    out = sum(noise(scale / 2**i, seed + i, stretch) * 0.55**i for i in range(octaves))
    return out / out.std()


def cells(points, stretch=(1.0, 1.0)):
    """Distances to the nearest and second nearest of some points, on a square that repeats."""
    pts = np.concatenate([points + (i, j) for i in (-1, 0, 1) for j in (-1, 0, 1)])
    k = np.array(stretch)
    d, who = cKDTree(pts * k).query(np.stack([gx, gy], -1).reshape(-1, 2) * k, k=2)
    return d[:, 0].reshape(N, N), d[:, 1].reshape(N, N), (who[:, 0] % len(points)).reshape(N, N)


def scattered(n, seed=0, tries=12):
    """Points that keep away from each other."""
    r = np.random.default_rng(seed)
    pts = [r.random(2)]
    for _ in range(n - 1):
        c = r.random((tries, 2))
        d = np.abs(c[:, None] - np.array(pts)[None])
        d = np.minimum(d, 1 - d)
        pts.append(c[np.hypot(d[..., 0], d[..., 1]).min(1).argmax()])
    return np.array(pts)


def slopes(h, strength):
    dx = (np.roll(h, -1, 1) - np.roll(h, 1, 1)) * strength
    dy = (np.roll(h, -1, 0) - np.roll(h, 1, 0)) * strength
    n = np.stack([-dx, -dy, np.ones_like(h)], -1)
    return n / np.linalg.norm(n, axis=-1, keepdims=True)


def light(x):
    return np.repeat(np.clip(x, 0, 1)[..., None], 3, -1)


def peel():
    d1, d2, _ = cells(scattered(420, 1))
    size = 0.0165 + 0.006 * noise(40, 3)
    pit = np.exp(-((d1 / size) ** 2) * 1.5)
    dome = np.clip((d2 - d1) * 24, 0, 1) ** 0.6
    small = np.exp(-((cells(scattered(1500, 2, 4))[0] / 0.006) ** 2))
    h = dome * 0.55 - pit * 1.1 - small * 0.16 + noise(60, 5) * 0.16
    tone = 0.5 + 0.045 * fbm(70, 4, 7) - pit * 0.15 + dome * 0.05
    c = light(tone)
    c[..., 1] -= pit * 0.045
    return c, slopes(h, 3.2), 0.42 + pit * 0.25 - dome * 0.12


def pulp():
    # Across: from the middle of the slice to its rim. Down: from one wall of a segment to the other.
    r = np.random.default_rng(4)
    pts = r.random((330, 2))
    bend = gx + 0.02 * np.sin(gy * 2 * np.pi * 2 + 1)
    k = (1.0, 3.6)
    all_ = np.concatenate([pts + (i, j) for i in (-1, 0, 1) for j in (-1, 0, 1)])
    d, who = cKDTree(all_ * k).query(np.stack([bend, gy + 0.018 * np.sin(gx * 9)], -1).reshape(-1, 2) * k, k=2)
    edge = (d[:, 1] - d[:, 0]).reshape(N, N)
    own = np.random.default_rng(6).random(len(pts))[(who[:, 0] % len(pts)).reshape(N, N)]
    dome = np.clip(edge * 13, 0, 1) ** 0.55
    h = gaussian_filter(dome, 1.2, mode="wrap") * 1.5 + noise(5, 9, (1, 3)) * 0.05 + own * 0.35
    glow = gaussian_filter(dome, 4, mode="wrap")
    tone = 0.36 + glow * 0.17 + own * 0.12 + noise(34, 2) * 0.03
    c = light(tone)
    c[..., 0] += (1 - dome) * 0.1
    c[..., 2] += (1 - dome) * 0.12
    return c, slopes(h, 3.4), 0.2 + (1 - dome) * 0.3


def asphalt():
    d1, d2, who = cells(np.random.default_rng(8).random((5200, 2)))
    own = np.random.default_rng(9).random(5200)[who]
    stone = np.clip((d2 - d1) * 120, 0, 1) ** 0.5
    h = stone * (0.35 + own * 0.75) + noise(50, 1) * 0.3
    line = np.abs(fbm(85, 5, 31))
    crack = np.exp(-((line / 0.018) ** 2)) * (noise(70, 33) > 0.55)
    glint = (own > 0.972) * stone
    tone = 0.47 + own * 0.06 * stone + noise(80, 3) * 0.022 - crack * 0.2 + glint * 0.2
    return light(tone), slopes(h * 0.6 - crack * 1.6, 1.2), 0.62 - glint * 0.4 + crack * 0.2


def grain():
    # Along the plank from left to right.
    warp = noise(110, 5, (0.3, 1)) * 0.011 + noise(30, 6, (0.2, 1)) * 0.0025
    rings = (gy + warp) * 11
    late = (0.5 + 0.5 * np.cos(rings * 2 * np.pi)) ** 5
    fibre = noise(2.0, 7, (0.05, 1)) * 0.5 + noise(5, 8, (0.06, 1)) * 0.5
    knot = np.exp(-(((gx - 0.66) / 0.05) ** 2 + ((gy - 0.4) / 0.022) ** 2))
    pores = np.clip(noise(1.7, 11, (0.08, 1)) - 1.7, 0, 1)
    tone = 0.52 - late * 0.13 + fibre * 0.05 - knot * 0.22 - pores * 0.16
    c = light(tone)
    c[..., 0] += late * 0.03
    return c, slopes(-late * 0.5 + fibre * 0.35 - pores * 1.4 - knot * 0.5, 2.0), 0.6 + late * 0.12


def frost():
    h = fbm(60, 6, 41) * 0.5
    r = np.random.default_rng(42)
    scratches = np.zeros((N, N))
    for _ in range(46):
        a, c, w = r.uniform(0, np.pi), r.uniform(-0.8, 0.8), r.uniform(0.0008, 0.0022)
        d = np.abs((gx - 0.5) * np.cos(a) + (gy - 0.5) * np.sin(a) - c * 0.5)
        scratches = np.maximum(scratches, np.exp(-((d / w) ** 2)) * r.uniform(0.3, 1) * (noise(60, r.integers(999)) > 0.2))
    d1, _, _ = cells(scattered(130, 43))
    bubble = np.exp(-((d1 / 0.008) ** 2))
    return light(0.5 + scratches * 0.22 + bubble * 0.2 + h * 0.03), slopes(h * 0.9 - scratches * 0.5 + bubble, 1.8), 0.14 + scratches * 0.4


def bark():
    """Cork."""
    d1, d2, who = cells(np.random.default_rng(51).random((900, 2)))
    own = np.random.default_rng(52).random(900)[who]
    hole = np.clip(noise(6, 53, (0.45, 1)) - 1.5, 0, 1) ** 0.5
    pits = np.clip(noise(2.4, 54) - 1.9, 0, 1)
    tone = 0.49 + (own - 0.5) * 0.12 + noise(50, 55) * 0.03 - hole * 0.33 - pits * 0.2
    c = light(tone)
    c[..., 0] += (own - 0.5) * 0.03
    return c, slopes(np.clip((d2 - d1) * 30, 0, 1) * 0.3 - hole * 2 - pits, 2.4), 0.82


def paper():
    f = noise(1.6, 61, (0.2, 1)) + noise(1.6, 62, (1, 0.2)) + noise(1.2, 63)
    fold = np.abs(((gx * 4 + noise(80, 64) * 0.02) % 1) - 0.5)
    return light(0.5 + f * 0.018 + noise(70, 65) * 0.02), slopes(f * 0.22 + np.exp(-((fold / 0.03) ** 2)) * 0.3, 1.1), 0.72 + f * 0.02


def tyre():
    d1, d2, _ = cells(np.random.default_rng(71).random((2600, 2)))
    h = np.clip((d2 - d1) * 60, 0, 1) * 0.35 + noise(3, 72) * 0.12
    dust = np.clip(fbm(60, 5, 73) - 0.4, 0, 2)
    return light(0.48 + dust * 0.13), slopes(h, 1.5), 0.78 + dust * 0.08


def value(p, seed):
    """Noise in space, so the sky has no seam and no poles."""
    size = 48
    grid = np.random.default_rng(seed).random((size,) * 3)
    return map_coordinates(grid, (p % size), order=3, mode="grid-wrap")


def clouds(p, seed, octaves=6, gain=0.55):
    out, a, total = 0, 1, 0
    for i in range(octaves):
        out = out + value(p * 2**i + i * 7.3, seed + i) * a
        total += a
        a *= gain
    return out / total


def sky(w=2048, h=1024):
    lat = (0.5 - (np.arange(h) + 0.5) / h) * np.pi
    lon = ((np.arange(w) + 0.5) / w) * 2 * np.pi - np.pi
    lon, lat = np.meshgrid(lon, lat)
    d = np.stack([np.cos(lat) * np.sin(lon), np.sin(lat), -np.cos(lat) * np.cos(lon)])
    base = d * 2.1 + 20
    bend = np.stack([clouds(base * 0.8 + 3, s, 4) for s in (101, 202, 303)]) - 0.5
    p = base + bend * 2.6
    big = clouds(p, 11, 7)
    veil = clouds(p * 1.7 + 9, 21, 7)
    dust = clouds(p * 1.3 + bend[::-1] * 1.5 + 31, 31, 7, 0.6)
    # A river of light across the sky, thicker at one end.
    axis = np.array([0.35, 0.82, 0.45])
    axis /= np.linalg.norm(axis)
    off = np.tensordot(axis, d, 1) + (big - 0.5) * 0.55
    river = np.exp(-((off / 0.24) ** 2))
    way = np.array([0.8, -0.1, -0.6])
    along = np.tensordot(way / np.linalg.norm(way), d, 1)

    def ramp(x, a, b):
        t = np.clip((x - a) / (b - a), 0, 1)
        return t * t * (3 - 2 * t)

    rgb = np.zeros((h, w, 3))
    add = lambda c, k: rgb.__iadd__(np.array(c)[None, None] * k[..., None])  # noqa: E731
    add((0.012, 0.010, 0.040), np.ones((h, w)))
    add((0.034, 0.012, 0.105), ramp(big, 0.42, 0.78))
    add((0.340, 0.050, 0.230), ramp(veil, 0.46, 0.74) * river * ramp(along, -0.7, 0.6) * 1.15)
    add((0.030, 0.230, 0.290), ramp(clouds(p * 1.2 + 77, 41, 6), 0.47, 0.76) * (0.3 + river) * ramp(-along, -0.5, 0.8) * 1.2)
    add((0.620, 0.260, 0.120), (ramp(veil, 0.58, 0.8) * river**2) * ramp(along, 0.1, 0.95) * 1.1)
    add((0.700, 0.520, 0.420), river**4 * ramp(big, 0.5, 0.75) * ramp(along, 0.35, 1) * 0.55)
    rgb *= (1 - 0.82 * ramp(dust, 0.5, 0.7) * np.clip(river * 1.3, 0, 1))[..., None]
    # Stars: many faint ones, more of them in the river, and a few bright ones with a halo.
    r = np.random.default_rng(77)
    n = 9000
    v = r.normal(size=(n, 3))
    v /= np.linalg.norm(v, axis=1, keepdims=True)
    keep = r.random(n) < 0.35 + 0.65 * np.exp(-((v @ axis / 0.3) ** 2))
    v = v[keep]
    x = ((np.arctan2(v[:, 0], -v[:, 2]) + np.pi) / (2 * np.pi) * w).astype(int) % w
    y = np.clip(((0.5 - np.arcsin(v[:, 1]) / np.pi) * h).astype(int), 1, h - 2)
    power = r.pareto(2.2, len(v)) * 0.16 + 0.05
    tint = np.array([[1, 0.86, 0.72], [0.78, 0.88, 1], [1, 1, 1], [1, 0.74, 0.62]])[r.integers(0, 4, len(v))]
    stars = np.zeros_like(rgb)
    np.add.at(stars, (y, x), tint * np.minimum(power, 2.2)[:, None])
    bright = np.zeros_like(rgb)
    pick = power > 0.62
    np.add.at(bright, (y[pick], x[pick]), tint[pick] * np.minimum(power[pick], 2.5)[:, None])
    halo = np.stack([gaussian_filter(bright[..., k], 1.1, mode=("nearest", "wrap")) * 6 + gaussian_filter(bright[..., k], 3.4, mode=("nearest", "wrap")) * 5 for k in range(3)], -1)
    rgb += stars * 0.9 + halo
    rgb = 1 - np.exp(-(rgb**1.22) * 2.0)
    out = np.clip(rgb, 0, 1) ** (1 / 2.2)
    return (out * 255 + r.random(out.shape)).clip(0, 255).astype(np.uint8)


if __name__ == "__main__":
    out = sys.argv[1]
    skins, bumps = [], []
    for make in (peel, pulp, asphalt, grain, frost, bark, paper, tyre):
        c, n, rough = make()
        skins.append(c)
        bumps.append(np.stack([n[..., 0] * 0.5 + 0.5, n[..., 1] * 0.5 + 0.5, np.broadcast_to(np.clip(rough, 0, 1), (N, N))], -1))
    for name, rows, q in (("skin", skins, 80), ("bumps", bumps, 84)):
        img = Image.fromarray((np.clip(np.concatenate(rows), 0, 1) * 255).astype(np.uint8))
        img.save(f"{out}/{name}.webp", quality=q, method=6)
        img.save(f"{out}/{name}.png")
    s = Image.fromarray(sky())
    s.save(f"{out}/sky.webp", quality=82, method=6)
    s.save(f"{out}/sky.png")

"""Puts every model into one file, squeezed: python3 pack.py <folder with .bin files> <party.bin>

A line of JSON with the name, place and length of each model, then the models. Neighbouring corners are alike, so each one
is kept as the difference from the one before, and all the first bytes come together, then all the second ones, and so
on: gzip makes much less of that. `src/client/models/load.ts` reads it back.
"""
import glob
import gzip
import json
import os
import struct
import sys

import numpy as np

ROW = np.dtype([("p", "<u2", 3), ("layer", "u1"), ("_", "u1"), ("n", "i1", 4), ("uv", "<u2", 2), ("c", "u1", 4), ("k", "u1", 4)])
# Finer than anyone can see on a phone: a kart is 2.7 across, and this is a third of a millimetre.
KEEP = 13


def steps(column, bits=8):
    d = np.diff(column.astype(np.int64), prepend=0) & ((1 << bits) - 1)
    return [(d & 255).astype(np.uint8), (d >> 8).astype(np.uint8)] if bits == 16 else [d.astype(np.uint8)]


def squeeze(raw):
    n, m = struct.unpack_from("<II", raw)
    box = raw[8:48]
    row = np.frombuffer(raw, ROW, n, 48)
    index = np.frombuffer(raw, "<u4", m, 48 + n * ROW.itemsize).astype(np.int64)
    assert n < 65536, n
    planes = []
    coarse = lambda v: ((v.astype(np.int64) + (1 << (15 - KEEP))) >> (16 - KEEP)).clip(0, (1 << KEEP) - 1)  # noqa: E731
    for k in range(3):
        planes += steps(coarse(row["p"][:, k]), 16)
    for k in range(2):
        planes += steps(coarse(row["uv"][:, k]), 16)
    for k in range(3):
        planes += steps((np.trunc(row["n"][:, k] / 2) * 2).astype(np.int64) & 255)  # towards zero: 128 would come back as -128
    planes += steps(row["layer"])
    for name in ("c", "k"):
        for k in range(4):
            planes += steps(row[name][:, k])
    # Corners are numbered in the order they are first used, so most of these are 0 or small.
    top = np.maximum.accumulate(np.concatenate([[-1], index]))[:-1]
    code = top + 1 - index
    assert code.min() >= 0 and code.max() < 65536
    tail = np.concatenate([(code & 255).astype(np.uint8), (code >> 8).astype(np.uint8)])
    return struct.pack("<II", n, m) + box + np.concatenate(planes).tobytes() + tail.tobytes()


if __name__ == "__main__":
    folder, out = sys.argv[1:]
    parts, at, data = {}, 0, []
    for path in sorted(glob.glob(f"{folder}/*.bin")):
        small = squeeze(open(path, "rb").read())
        small += b"\0" * (-len(small) % 4)
        parts[os.path.basename(path)[:-4]] = [at, len(small)]
        data.append(small)
        at += len(small)
    head = json.dumps(parts).encode()
    head += b" " * (-len(head) % 4)
    whole = struct.pack("<I", len(head)) + head + b"".join(data)
    with open(out, "wb") as f:
        f.write(gzip.compress(whole, 9, mtime=0))
    print(len(parts), "models,", len(whole) // 1024, "KB,", os.path.getsize(out) // 1024, "KB squeezed")

# Triangles of every model of a pack and of its low version: python3 tris.py web/packs/common.pack
import struct, sys
for f in sys.argv[1:]:
    b = open(f, 'rb').read(); n = struct.unpack_from('<I', b, 4)[0]; tris = {}; models = {}
    for i in range(n):
        k, id, o, l = struct.unpack_from('<4I', b, 8 + 16 * i)
        if k == 1: tris[id] = struct.unpack_from('<2I', b, o)[1] // 3
        if k == 4: c = struct.unpack_from('<I', b, o)[0]; models[id] = [struct.unpack_from('<I', b, o + 4 + 8 * j)[0] for j in range(c)]
    print(f)
    for id in sorted(models):
        if id < 1000: print('  ', id, [tris[m] for m in models[id]], '->', [tris[m] for m in models.get(id + 1000, [])], '->', [tris[m] for m in models.get(id + 2000, [])])

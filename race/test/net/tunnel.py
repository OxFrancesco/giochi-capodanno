"""A phone in a tunnel: it joins a room, reads nothing for a while with a small buffer, then reads again.
Prints how many of the snapshots it gets first are old. Usage: tunnel.py PORT ROOM SECONDS"""
import socket
import struct
import sys
import time

port, room, seconds = int(sys.argv[1]), sys.argv[2].encode(), float(sys.argv[3])
s = socket.socket()
s.setsockopt(socket.SOL_SOCKET, socket.SO_RCVBUF, 4096)
s.connect(("127.0.0.1", port))
s.sendall(b"GET /ws HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\n"
          b"Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nX-Forwarded-For: 10.99.0.1\r\n\r\n")
got = b""
while b"\r\n\r\n" not in got:
    got += s.recv(1024)
got = got.split(b"\r\n\r\n", 1)[1]
hello = bytes([1, 3, len(room)]) + room + bytes([0, 6]) + b"Tunnel" + bytes([1])
s.sendall(bytes([0x82, 0x80 | len(hello), 0, 0, 0, 0]) + hello)
time.sleep(0.2)
print("in", flush=True)
sys.stdin.readline()
time.sleep(seconds)


def ticks(until):
    """The tick of every snapshot that arrives until then, with the time it came."""
    global got
    out = []
    while time.time() < until:
        s.settimeout(max(0.01, until - time.time()))
        try:
            more = s.recv(65536)
        except TimeoutError:
            break
        if not more:
            print("closed", flush=True)
            sys.exit()
        got += more
        while len(got) >= 4:
            n, at = got[1] & 127, 2
            if n == 126:
                n, at = struct.unpack(">H", got[2:4])[0], 4
            if len(got) < at + n:
                break
            if got[0] & 15 == 2 and got[at] == 4:
                out.append((time.time(), struct.unpack("<I", got[at + 1:at + 5])[0]))
            got = got[at + n:]
    return out


seen = ticks(time.time() + 1.5)
# What the race's clock said when each came, counted back from the newest.
end, newest = seen[-1]
old = [(newest - (end - at) * 60) - tick for at, tick in seen]
print(f"{sum(1 for o in old if o > 30)} {max(old) / 60:.1f} {len(seen)}", flush=True)

// End-to-end checks of the race server over real sockets.
//   bun race/test/net/run.ts [--server race/out/server] [--root race/web] [--seconds 30] [name ...]
// Without names it runs all of them. It starts its own server on a port from 8190 up and stops it again.
import { connect, type Socket } from "node:net";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import { learn, Phone, ways } from "./phone";
import { drive, hello } from "./wire";

const args = process.argv.slice(2);
const option = (name: string, other: string) => { const i = args.indexOf(name); return i < 0 ? other : args.splice(i, 2)[1]!; };
const race = resolve(import.meta.dir, "../..");
const binary = resolve(option("--server", `${race}/out/server`));
const root = resolve(option("--root", `${race}/web`));
const seconds = Number(option("--seconds", "30"));
const port = Number(option("--port", "8190"));
const http = `http://127.0.0.1:${port}`, base = `ws://127.0.0.1:${port}/ws`;
const sleep = (ms: number) => new Promise(ok => setTimeout(ok, ms));

type Health = { rooms: number; phones: number; up_us: number; ticks: number; skipped_ticks: number; tick_avg_us: number; tick_worst_us: number; late_worst_us: number; snapshots: number; held_back: number; snapshot_bytes: number };
const health = async () => (await fetch(`${http}/health`)).json() as Promise<Health>;
let server: Bun.Subprocess<"ignore", "pipe", "inherit">;
let log = "";
const memory = () => Number(/VmRSS:\s+(\d+)/.exec(readFileSync(`/proc/${server.pid}/status`, "utf8"))![1]) / 1024;
const cpu = () => { const f = readFileSync(`/proc/${server.pid}/stat`, "utf8").split(") ")[1]!.split(" "); return (Number(f[11]) + Number(f[12])) / 100; };

function check(ok: unknown, what: string) { if (!ok) throw new Error(what); console.log(`   ok  ${what}`); }
const say = (what: string) => console.log(`       ${what}`);
const at = (list: number[], part: number) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * part))] ?? 0;
/** A house of its own for every room, as the proxy would report it. */
let house = 0;
const address = () => `10.${(++house >> 8) & 255}.${house & 255}.7`;

async function room(n: number, set = {}, where = address()) {
  const phones = [await new Phone(base, "Ada", where).open()];
  for (let i = 1; i < n; i++) phones.push(await new Phone(base, `Guest ${i}`, where).open(phones[0]!.room));
  phones[0]!.set(set);
  await phones[0]!.until(() => phones[0]!.players.filter(p => !p.bot).length === n, 3000, "full lobby");
  return phones;
}
async function go(phones: Phone[]) {
  phones[0]!.start();
  await Promise.all(phones.map(p => p.until(() => p.stage === "race" && !!p.snap, 10_000, "race")));
  for (const p of phones) p.drives();
}
const knowsTheWay = async (course = 0) => { if (!ways.has(course)) { await learn(base, course, address()); say(`learned course ${course}: ${ways.get(course)!.length} places`); } };

/** Rooms that race again and again, so that a long run also opens and ends many races. */
async function load(rooms: number, people: number, bots: number, least: number) {
  await knowsTheWay();
  const all: Phone[][] = [], already = (await health()).rooms, long = Math.max(least, seconds);
  for (let i = 0; i < rooms; i++) all.push(await room(people, { laps: 1 + i % 3, bots }));
  await Promise.all(all.map(go));
  const phones = all.flat();
  let races = 0, running = true;
  const keep = all.map(async r => {
    while (running) {
      await sleep(500);
      if (r[0]!.stage !== "results") continue;
      races++;
      r[0]!.again();
      await r[0]!.until(() => r[0]!.stage === "lobby", 5000, "lobby");
      await go(r);
    }
  });
  await sleep(12_000);
  const from = await health(), began = memory(), busy = cpu(), clock = performance.now();
  for (const p of phones) { p.gaps = []; p.bytes = 0; p.states = 0; }
  let worst = 0, sum = 0, late = 0, looks = 0;
  while (performance.now() - clock < long * 1000) {
    await sleep(10_000);
    const h = await health();
    worst = Math.max(worst, h.tick_worst_us); late = Math.max(late, h.late_worst_us); sum += h.tick_avg_us; looks++;
    if (looks % 6 === 0) say(`${((performance.now() - clock) / 1000).toFixed(0)} s: memory ${memory().toFixed(1)} MB, tick ${h.tick_avg_us} us, worst ${h.tick_worst_us} us, late ${h.late_worst_us} us, skipped ${h.skipped_ticks - from.skipped_ticks}`);
  }
  const to = await health(), time = (performance.now() - clock) / 1000;
  const used = (cpu() - busy) / time * 100, after = memory();
  const hz = (to.ticks - from.ticks) / ((to.up_us - from.up_us) / 1e6), gaps = phones.flatMap(p => p.gaps).filter(g => g < 1000);
  say(`${to.rooms} rooms, ${to.phones} phones, ${bots} computer drivers each, ${time.toFixed(0)} s, ${races} races ended`);
  say(`a tick for all rooms takes ${(sum / looks).toFixed(0)} us on average, ${worst} us at worst, and starts ${late} us late at worst`);
  say(`one core is ${used.toFixed(0)}% busy, memory ${began.toFixed(1)} -> ${after.toFixed(1)} MB`);
  say(`a snapshot is ${((to.snapshot_bytes - from.snapshot_bytes) / (to.snapshots - from.snapshots)).toFixed(0)} bytes, ${((to.snapshot_bytes - from.snapshot_bytes) / (to.snapshots - from.snapshots) * 20 / 1000).toFixed(1)} kB/s for each phone in a race`);
  say(`gaps between snapshots: median ${at(gaps, 0.5).toFixed(1)}, 99% ${at(gaps, 0.99).toFixed(1)}, worst ${at(gaps, 1).toFixed(1)} ms; ${to.held_back - from.held_back} left out`);
  running = false;
  await Promise.all(keep);
  check(phones.every(p => !p.closed), `all ${phones.length} phones are still connected`);
  check(Math.abs(hz - 60) < 0.6, `${hz.toFixed(3)} ticks a second, ${to.skipped_ticks - from.skipped_ticks} skipped`);
  for (const p of phones) p.leave();
  await sleep(1500);
  check((await health()).rooms <= already, "their rooms are closed");
}

const tests: Record<string, () => Promise<void>> = {
  async files() {
    const get = (path: string, headers = {}, method = "GET") => fetch(http + path, { headers, method });
    const page = await get("/");
    check(page.status === 200 && page.headers.get("content-type")!.startsWith("text/html"), "/ is the page");
    check(await (await get("/BCDF")).text() === await page.text(), "/BCDF is the same page");
    const js = await get("/host.js", { "accept-encoding": "gzip" }), tag = js.headers.get("etag")!;
    check(js.headers.get("content-encoding") === "gzip" && (await js.text()) === readFileSync(`${root}/host.js`, "utf8"), "host.js comes packed and whole");
    check((await get("/host.js", { "if-none-match": tag })).status === 304, "a known file is a 304");
    const head = await get("/host.js", { "accept-encoding": "identity" }, "HEAD");
    check(head.status === 200 && Number(head.headers.get("content-length")) === readFileSync(`${root}/host.js`).length, "HEAD has the size and no body");
    for (const path of ["/../server/package.blood", "/%2e%2e/server/package.blood", "/.gitignore", "//etc/passwd", "/packs/", "/\0"]) {
      const answer = await raw(`GET ${path} HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n`);
      check(/^HTTP\/1\.1 40[04]/.test(answer), `${JSON.stringify(path)} stays inside`);
    }
    const two = await raw("GET /health HTTP/1.1\r\nHost: x\r\n\r\nGET /nothing.txt HTTP/1.1\r\nHost: x\r\nConnection: close\r\n\r\n");
    check(/200 OK[\s\S]*404 Not Found/.test(two), "two requests in one packet get two answers");
  },

  async two() {
    await knowsTheWay();
    const phones = await room(2);
    await go(phones);
    const [a, b] = phones as [Phone, Phone];
    await Promise.all(phones.map(p => p.until(() => p.stage === "results", 240_000, "results")));
    const r = a.results!;
    check(r.order.length === 2 && r.times.every(t => t > 20_000), `both came home: ${r.times.map(t => (t / 1000).toFixed(1) + " s").join(", ")}`);
    check(a.jumps + b.jumps === 0, "no kart jumped");
    check(JSON.stringify(b.results) === JSON.stringify(r), "both phones have the same result");
    b.again();
    await b.until(() => b.stage === "lobby", 2000, "lobby for the guest alone");
    check(a.stage === "results", "the host still looks at the result");
    a.again();
    await a.until(() => a.stage === "lobby", 2000, "lobby");
    await go(phones);
    check(a.grids === 2 && b.grids === 2, "and off they go again");
    for (const p of phones) p.leave();
  },

  async twelve() {
    await knowsTheWay();
    const phones = await room(12, { bots: 11 });
    const late = await new Phone(base, "Late", address()).open(phones[0]!.room);
    check(late.refused === 2, "the thirteenth is told that the room is full");
    late.drop();
    await go(phones);
    check(phones.every(p => p.snap!.karts.length === 12 && p.players.length === 12), "twelve karts, no computer drivers");
    check(new Set(phones.map(p => p.id)).size === 12, "everybody has a kart of their own");
    const outside = await new Phone(base, "Outside", address()).open(phones[0]!.room);
    check(outside.refused === 4, "somebody new is told that the race is on");
    outside.drop();
    await Promise.all(phones.map(p => p.until(() => p.stage === "results", 300_000, "results")));
    const home = phones[0]!.results!.times.filter(t => t > 0).length;
    check(home >= 6, `${home} of 12 came home`);
    check(phones.every(p => p.seq - Math.max(...[p.snap!.ack]) < 60), "the server used the newest controls of everybody");
    const gaps = phones.flatMap(p => p.gaps);
    say(`snapshots every ${at(gaps, 0.5).toFixed(1)} ms, 99% within ${at(gaps, 0.99).toFixed(1)} ms, worst ${at(gaps, 1).toFixed(1)} ms`);
    for (const p of phones) p.leave();
  },

  async drop() {
    await knowsTheWay();
    const [a, b, c] = await room(3, { laps: 3 }) as [Phone, Phone, Phone];
    // In the lobby: the host goes, somebody else is host, the host comes back.
    a.drop();
    await b.until(() => b.host === 1, 3000, "new host");
    check(!b.players[0]!.online && b.players.filter(p => !p.bot).length === 3, "the seat of the host waits, somebody else is host");
    await a.open(b.room, a.token);
    await b.until(() => b.host === 0, 3000, "old host");
    check(a.id === 0 && b.players[0]!.online, "the host is back and is host again");
    await go([a, b, c]);
    await sleep(8000);
    const id = b.id, there = a.snap!.karts[id]!;
    b.drop();
    await sleep(5000);
    const later = a.snap!.karts[id]!;
    const alone = Math.hypot(later.x - there.x, later.z - there.z);
    check(alone > 40, `the computer drove the kart ${alone.toFixed(0)} m on while the phone was away`);
    await b.open(a.room, "0".repeat(32));
    check(b.refused === 4, "a wrong token gets nothing");
    b.ws.terminate();
    const token = b.token;
    await b.open(a.room, token);
    await b.until(() => !!b.snap, 2000, "snapshot");
    const mine = b.me!, seen = a.snap!.karts[id]!;
    const apart = Math.hypot(mine.x - seen.x, mine.z - seen.z);
    check(b.stage === "race" && b.id === id && apart < 15, `back in the same kart (${id}, now ${b.id}), where the others see it (${apart.toFixed(1)} m, ticks ${b.snap!.tick} and ${a.snap!.tick}, stage ${b.stage})`);
    b.drives();
    await sleep(3000);
    check(b.snap!.ack > 100 && b.seq - b.snap!.ack < 30, `its controls count again (input ${b.snap!.ack} of ${b.seq})`);
    // The host leaves for good in the middle of the race.
    a.leave();
    await sleep(500);
    const before = b.snap!.karts[0]!;
    await sleep(3000);
    const after = b.snap!.karts[0]!;
    check(Math.hypot(after.x - before.x, after.z - before.z) > 20, "the race goes on without the host, the computer has that kart");
    b.leave(); c.leave();
  },

  async away() {
    const [a, b] = await room(2) as [Phone, Phone], [c] = await room(1) as [Phone], rooms = (await health()).rooms;
    b.drop(); c.drop();
    await sleep(55_000);
    check(a.players.filter(p => !p.bot).length === 2, "after 55 s the seat is still kept");
    await a.until(() => a.players.filter(p => !p.bot).length === 1, 8000, "free seat");
    check((await health()).rooms === rooms - 1, "after a minute it is free, and the room without people is closed");
    await c.open(c.room, c.token);
    check(c.refused === 1, "its token opens nothing any more");
    a.leave();
  },

  async greedy() {
    const home = address(), mine: Phone[] = [];
    for (let i = 0; i < 8; i++) mine.push(await new Phone(base, "x", home).open());
    const more = await new Phone(base, "x", home).open();
    check(more.closed === 1013, "one address opens 8 rooms and not a ninth");
    const other = await new Phone(base, "x", address()).open();
    check(!!other.room, "another address still opens one");
    mine[0]!.leave(); await sleep(300);
    const next = await new Phone(base, "x", home).open();
    check(!!next.room, "a room that closed makes place for a new one");
    for (const p of [...mine, other, next]) p.leave();
    const real = address();
    let refused = 0;
    for (let k = 0; k < 7; k++) {
      const many = Array.from({ length: 100 }, (_, i) => `GET /nothing HTTP/1.1\r\nHost: x\r\nX-Forwarded-For: 9.${k}.${i}.1\r\nX-Forwarded-For: ${real}\r\n${i === 99 ? "Connection: close\r\n" : ""}\r\n`).join("");
      refused += (await raw(many)).split("429 Too Many Requests").length - 1;
    }
    check(refused > 0, "a made-up address in front of the proxy's own does not get past the limits");
  },

  async twice() {
    const [a, b] = await room(2) as [Phone, Phone];
    const again = await new Phone(base, "Ada", address()).open(a.room, a.token);
    await a.until(() => a.closed === 4001, 3000, "goodbye on the old page");
    check(again.id === 0 && b.players.filter(p => !p.bot).length === 2, "the same person on a second page takes the seat over");
    again.leave(); b.leave();
    const names = ["  \u0007Zo\u202Eë \t x  ", "", "👩‍🚀".repeat(4), "🏎️".repeat(6) + "123456", "a".repeat(40)];
    for (const name of names) {
      const p = await new Phone(base, name, address()).open();
      const shown = p.players[0]!.name;
      check([...shown].length <= 16 && shown.length > 0 && shown === shown.trim() && !/[\u0000-\u001f\u202a-\u202e]/.test(shown), `${JSON.stringify(name).slice(0, 30)} is shown as ${JSON.stringify(shown)}`);
      p.leave();
    }
  },

  async garbage() {
    const phones = await room(4, { bots: 8, laps: 9 });
    await go(phones);
    await sleep(1000);
    for (const p of phones) p.gaps = [];
    const bytes = (n: number) => crypto.getRandomValues(new Uint8Array(n));
    const end = performance.now() + 20_000;
    let opened = 0, closed = 0;
    const rude: ((s: Socket) => void)[] = [
      s => s.write(bytes(3000)),
      s => s.write(frame(bytes(40))),
      s => s.write(frame(new Uint8Array([1, 1, 200, 65, 66]))),
      s => s.write(frame(drive(4294967295, [{ steer: -128, gas: -128 }]))),
      s => s.write(frame(new Uint8Array([6, 0, 0, 0, 0, 255]))),
      s => s.write(frame(hello("", "", "x")).slice(0, 9)),
      s => s.write(new Uint8Array([0x82, 0xff, 0x7f, 255, 255, 255, 255, 255, 255, 255, 1, 2, 3, 4])),
      s => s.write(new Uint8Array([0x82, 0xfe, 0xff, 0xff, 1, 2, 3, 4])),
      s => s.write(new Uint8Array([0x82, 0x05, 1, 2, 3, 4, 5])),
      s => s.write(new Uint8Array([0x01, 0x81, 0, 0, 0, 0, 65])),
      s => { for (let i = 0; i < 400; i++) s.write(frame(new Uint8Array([7, 1, 0, 0, 0]))); },
    ];
    const pest = async (n: number) => {
      while (performance.now() < end) {
        const s = connect(port, "127.0.0.1");
        opened++;
        const gone = new Promise<void>(ok => { s.on("close", () => { closed++; ok(); }); s.on("error", () => {}); });
        await new Promise<void>(ok => { s.on("connect", () => ok()); s.on("error", () => ok()); });
        if (n % 5 === 0) s.write(bytes(200));
        else if (n % 5 === 1) s.write("GET / HTTP/1.1\r\nHost: x\r\nX-Slow: ");
        else {
          s.write(shake(address()));
          await new Promise<void>(ok => { s.once("data", () => ok()); s.once("close", () => ok()); });
          rude[Math.floor(Math.random() * rude.length)]!(s);
          if (n % 2) s.write(frame(hello("", "", "pest")));
        }
        await Promise.race([gone, sleep(200 + Math.random() * 1500)]);
        s.destroy();
      }
    };
    await Promise.all(Array.from({ length: 150 }, (_, n) => pest(n)));
    const gaps = phones.flatMap(p => p.gaps);
    check(server.exitCode === null, `the server is still there after ${opened} rude connections`);
    check(phones.every(p => !p.closed && p.stage === "race"), "all four phones still race");
    check(at(gaps, 0.99) < 80, `they got snapshots all the time: median ${at(gaps, 0.5).toFixed(0)} ms, 99% ${at(gaps, 0.99).toFixed(0)} ms, worst ${at(gaps, 1).toFixed(0)} ms`);
    // Half a request, half a frame, and silence after the handshake end by themselves.
    const slow = ["GET / HTTP/1.1\r\nHost: x\r\n", shake(address()), ""].map(text => new Promise<number>(ok => {
      const s = connect(port, "127.0.0.1"), from = performance.now();
      s.on("connect", () => { if (text) s.write(text); if (text.includes("Upgrade")) setTimeout(() => s.write(new Uint8Array([0x82, 0x90, 1])), 100); });
      s.on("data", () => {}); s.on("error", () => {});
      s.on("close", () => ok((performance.now() - from) / 1000));
      setTimeout(() => { s.destroy(); ok(99); }, 30_000);
    }));
    const took = await Promise.all(slow);
    check(took.every(t => t < 15), `half a request, half a frame and silence are closed after ${took.map(t => t.toFixed(0)).join(", ")} s`);
    for (const p of phones) p.leave();
    await sleep(300);
    const left = await health();
    say(`left over: ${left.phones} phones, ${left.rooms} rooms`);
  },

  async slow() {
    const phones = await room(2, { bots: 10, laps: 9 });
    // The third phone stops reading, as if the train went into a tunnel.
    const tunnel = Bun.spawn(["python3", `${import.meta.dir}/tunnel.py`, String(port), phones[0]!.room, "15"], { stdin: "pipe", stdout: "pipe" });
    const words = tunnel.stdout.getReader(), read = async () => new TextDecoder().decode((await words.read()).value).trim();
    check(await read() === "in", "a phone with a small buffer is in the room");
    await go(phones);
    await sleep(1000);
    tunnel.stdin.write("\n"); tunnel.stdin.flush();
    const before = await health(), full = memory();
    for (const p of phones) p.gaps = [];
    const [old, age, all] = (await read()).split(" ").map(Number) as [number, number, number];
    const after = await health();
    check(after.held_back - before.held_back > 100, `${after.held_back - before.held_back} snapshots were left out for it instead of waiting in line`);
    check(old < 30 && all > old + 10, `after 15 s without reading it gets ${old} old snapshots (the oldest ${age} s) and then new ones`);
    check(memory() - full < 5, `memory did not grow (${(memory() - full).toFixed(1)} MB)`);
    check(at(phones.flatMap(p => p.gaps), 0.99) < 80, "the others noticed nothing");
    tunnel.kill();
    for (const p of phones) p.leave();
  },

  async bunches() {
    const phones = await room(2);
    phones[0]!.start();
    await Promise.all(phones.map(p => p.until(() => p.stage === "race" && !!p.snap, 10_000, "race")));
    phones[0]!.drives();
    // The second network delivers ten times a second, six or seven messages together.
    phones[1]!.drives(100);
    await sleep(3000);
    for (const p of phones) p.used = [];
    await sleep(15_000);
    for (const p of phones) {
      const even = p.used.filter(n => n >= 2 && n <= 4).length / p.used.length;
      check(even > 0.9, `${p === phones[0] ? "even" : "bunched"} messages: ${(even * 100).toFixed(1)}% of snapshots used 2 to 4 inputs, the newest is ${p.seq - p.snap!.ack} ahead`);
    }
    for (const p of phones) p.leave();
  },

  async wild() {
    const probe = await new Phone(base, "x", address()).open();
    probe.set({ course: 255 });
    await probe.until(() => probe.settings!.laps === 1 && probe.settings!.bots === 0, 2000, "settings");
    const courses = probe.settings!.course + 1;
    probe.leave();
    const rooms: Phone[][] = [];
    for (let i = 0; i < courses * 2; i++) rooms.push(await room(12, { laps: 9, course: i % courses }));
    for (const p of rooms.flat()) p.wild = true;
    await Promise.all(rooms.map(go));
    await sleep(seconds * 1000);
    check(server.exitCode === null && rooms.flat().every(p => !p.closed), `${rooms.length} rooms of wild drivers on ${courses} courses for ${seconds} s, and the server stands`);
    for (const r of rooms) check(r.every(p => p.snap!.karts.every(k => Math.hypot(k.x, k.z) < 3000 && Math.abs(k.y) < 1000)), `course ${r[0]!.settings!.course}: every kart is somewhere on the land`);
    for (const p of rooms.flat()) p.leave();
    await sleep(500);
  },

  async twenty() {
    await load(20, 12, 0, 60);
  },

  /** The most thinking there can be: one person and eleven computer drivers in every room. */
  async bots() {
    await load(60, 1, 11, 30);
  },

  async limits() {
    const where = address(), many: Phone[] = [];
    for (let i = 0; i < 70; i++) many.push(await new Phone(base, "x", where).open(i % 12 ? many.at(-1)!.room : ""));
    const inside = many.filter(p => p.stage === "lobby").length;
    check(inside <= 64 && inside > 50, `one address gets ${inside} phones in, not 70`);
    const other = await new Phone(base, "y", address()).open();
    check(other.stage === "lobby", "somebody from another address still gets in");
    const lost = await new Phone(base, "z", address()).open("ZZZZ");
    check(lost.refused === 1, "an unknown room is refused");
    for (const p of [...many, other, lost]) p.ws.close(1000);
    await sleep(300);
  },
};

const shake = (from: string) => `GET /ws HTTP/1.1\r\nHost: x\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Version: 13\r\nSec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nX-Forwarded-For: ${from}\r\n\r\n`;
function frame(payload: Uint8Array) {
  const mask = [1, 2, 3, 4];
  return new Uint8Array([0x82, 0x80 | payload.length, ...mask, ...payload.map((b, i) => b ^ mask[i & 3]!)]);
}
const raw = (text: string) => new Promise<string>(ok => {
  let got = "";
  const s = connect(port, "127.0.0.1", () => s.write(text));
  s.on("data", d => { got += d.toString("latin1"); });
  s.on("close", () => ok(got)); s.on("error", () => ok(got));
  setTimeout(() => s.destroy(), 3000);
});

server = Bun.spawn([binary, "--port", String(port), "--root", root, "--proxy", "x-forwarded-for"], { stdout: "pipe", stderr: "inherit" });
(async () => { for await (const part of server.stdout) log += new TextDecoder().decode(part); })();
const names = args.length ? args : Object.keys(tests);
let failed = 0;
try {
  for (let i = 0; i < 50 && !(await health().catch(() => null)); i++) await sleep(100);
  for (const name of names) {
    console.log(name);
    const from = performance.now();
    try { await tests[name]!(); } catch (e) { failed++; console.log(`   NO  ${(e as Error).message}`); }
    console.log(`       ${((performance.now() - from) / 1000).toFixed(1)} s`);
    if (server.exitCode !== null) { console.log(`   NO  the server ended with ${server.exitCode}`); failed++; break; }
  }
  if (server.exitCode === null) {
    const last = await new Phone(base, "Last", address()).open();
    server.kill("SIGTERM");
    await last.until(() => !!last.closed, 2000, "goodbye from the server");
    console.log(`stop\n   ${last.closed === 1012 && (await server.exited) === 0 ? "ok" : "NO"}  SIGTERM says goodbye (${last.closed}) and ends with ${await server.exited}`);
  }
} finally {
  server.kill("SIGKILL");
  if (process.env.LOG) console.log(log);
}
process.exit(failed ? 1 : 0);

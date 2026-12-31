// A phone without a screen: a real WebSocket that drives like a player, 60 inputs a second.
import { again, drive, hello, read, ready, set, start, type Controls, type Player, type Settings, type Snap, type ToClient } from "./wire";

/** Places on the road that a computer driver went through, so that a phone knows the way. One line per course. */
export type Way = { x: number; z: number }[];
export const ways = new Map<number, Way>();

export class Phone {
  ws!: WebSocket;
  id = -1; room = ""; token = ""; host = -1;
  players: Player[] = []; settings?: Settings;
  stage: "none" | "lobby" | "race" | "results" = "none";
  snap?: Snap; results?: { order: number[]; times: number[] }; refused = 0;
  closed = 0; bytes = 0; states = 0; grids = 0; go = 0;
  /** Milliseconds between two snapshots, and jumps of our own kart that no driving explains. */
  gaps: number[] = []; jumps = 0;
  seq = 0; sent: Controls[] = []; silent = false;
  /** Drives like somebody who sits on the phone. */
  wild = false; private whim: Controls = { steer: 0, gas: 127 };
  /** Inputs used between two snapshots. Three when all goes well. */
  used: number[] = [];
  private lastAt = 0; private near = 0; private timer?: Timer; private wakes: (() => void)[] = [];
  constructor(readonly base: string, readonly name: string, readonly address = "") {}

  async open(room = "", token = "") {
    this.closed = 0; this.refused = 0; this.snap = undefined; this.stage = "none";
    const ws = this.ws = new WebSocket(this.base, this.address ? ({ headers: { "x-forwarded-for": this.address } } as any) : undefined);
    ws.binaryType = "arraybuffer";
    // What an old socket still has to say does not count.
    ws.onmessage = e => { if (this.ws === ws) this.hear(read(new Uint8Array(e.data as ArrayBuffer)), (e.data as ArrayBuffer).byteLength); };
    ws.onclose = e => { if (this.ws === ws) { this.closed = e.code || 1006; this.wake(); } };
    ws.onerror = () => {};
    ws.onopen = () => ws.send(hello(room, token, this.name));
    await this.until(() => this.stage !== "none" || !!this.refused || !!this.closed, 5000, "an answer to hello");
    return this;
  }
  /** The network goes away: no goodbye. */
  drop() { this.stop(); this.stage = "none"; this.ws.onclose = null; this.ws.onmessage = null; this.ws.terminate(); }
  leave() { this.stop(); this.ws.close(1000); }
  set(s: Partial<Settings>) { this.ws.send(set({ course: 0, laps: 1, bots: 0, level: 2, ...s })); }
  ready() { this.ws.send(ready(true)); }
  start() { this.ws.send(start()); }
  again() { this.ws.send(again()); }
  get me() { return this.snap?.karts[this.id]; }

  private hear(m: ToClient, size: number) {
    if (m.is === "welcome") { this.id = m.id; this.room = m.room; this.token = m.token; }
    if (m.is === "lobby") { this.stage = "lobby"; this.host = m.host; this.players = m.players; this.settings = m.settings; }
    if (m.is === "grid") {
      this.stage = "race"; this.players = m.players; this.settings = m.settings; this.go = m.go; this.grids++;
      this.snap = undefined; this.results = undefined; this.seq = 0; this.sent = []; this.lastAt = 0; this.near = 0;
    }
    if (m.is === "results") { this.stage = "results"; this.results = m; this.stop(); }
    if (m.is === "refused") this.refused = m.why;
    if (m.is === "state") {
      const now = performance.now();
      if (this.lastAt) this.gaps.push(now - this.lastAt);
      this.lastAt = now;
      const before = this.me;
      if (this.snap && this.snap.ack > 0) this.used.push(m.snap.ack - this.snap.ack);
      this.snap = m.snap; this.bytes += size + (size < 126 ? 2 : 4); this.states++;
      const k = this.me;
      if (before && k && Math.hypot(k.x - before.x, k.z - before.z) > 20) this.jumps++;
    }
    this.wake();
  }
  private wake() { const w = this.wakes; this.wakes = []; for (const f of w) f(); }
  async until(what: () => boolean, ms: number, name: string) {
    const end = performance.now() + ms;
    while (!what()) {
      const left = end - performance.now();
      if (left <= 0) throw new Error(`${this.name}: no ${name} after ${ms} ms (stage ${this.stage}, closed ${this.closed}, refused ${this.refused})`);
      await new Promise<void>(ok => { const t = setTimeout(ok, Math.min(left, 100)); this.wakes.push(() => { clearTimeout(t); ok(); }); });
    }
  }

  /** Holds the wheel until the results come. */
  drives(every = 8) {
    this.stop();
    let at = performance.now();
    this.timer = setInterval(() => {
      while (at <= performance.now()) { at += 1000 / 60; this.push(); }
    }, every);
  }
  stop() { clearInterval(this.timer); }
  private push() {
    if (this.silent || this.stage !== "race" || this.ws.readyState !== WebSocket.OPEN) return;
    this.seq++;
    this.sent.push(this.want());
    if (this.sent.length > 4) this.sent.shift();
    this.ws.send(drive(this.seq, this.sent));
  }
  private want(): Controls {
    if (this.wild) {
      const any = () => Math.floor(Math.random() * 256) - 128, maybe = () => Math.random() < 0.5;
      if (Math.random() < 0.05) this.whim = { steer: any(), gas: maybe() ? 127 : any(), drift: maybe(), item: maybe(), back: maybe() };
      return this.whim;
    }
    const k = this.me, way = ways.get(this.settings?.course ?? 0);
    if (!k || !way || way.length < 10) return { steer: 0, gas: 127 };
    let best = Infinity;
    // Look around where we were; look everywhere if that is far off.
    for (const all of [false, true]) {
      if (all && best < 900) break;
      for (let n = all ? 0 : -10; n < (all ? way.length : 40); n++) {
        const i = (((all ? 0 : this.near) + n) % way.length + way.length) % way.length, p = way[i]!;
        const d = (p.x - k.x) ** 2 + (p.z - k.z) ** 2;
        if (d < best) { best = d; if (all || n >= 0) this.near = i; }
      }
    }
    const speed = Math.hypot(k.vx, k.vz);
    let ahead = this.near, far = 0;
    while (far < 8 + speed * 0.45) { const a = way[ahead % way.length]!, b = way[(ahead + 1) % way.length]!; far += Math.hypot(b.x - a.x, b.z - a.z) || 1; ahead++; }
    const to = way[ahead % way.length]!;
    // Yaw 0 looks along -Z and grows to the left.
    let off = Math.atan2(-(to.x - k.x), -(to.z - k.z)) - k.yaw;
    off = Math.atan2(Math.sin(off), Math.cos(off));
    return { steer: Math.max(-127, Math.min(127, Math.round(-off * 200))), gas: Math.abs(off) > 1 ? 60 : 127, item: this.seq % 240 === 0 };
  }
}

/** Watches one computer driver for a lap and keeps the way it took. */
export async function learn(base: string, course: number, address: string) {
  const p = await new Phone(base, "Watcher", address).open();
  p.set({ course, laps: 2, bots: 1, level: 2 });
  p.start();
  await p.until(() => p.stage === "race" && !!p.snap, 10_000, "race");
  const way: Way = [];
  let lap = -1, from = -1, seen = -1;
  await p.until(() => {
    const k = p.snap!.karts[1]!;
    if (p.snap!.tick !== seen) {
      seen = p.snap!.tick;
      if (k.lap >= 0 && from < 0) from = k.lap;
      if (from >= 0 && k.lap === from) { const l = way.at(-1); if (!l || Math.hypot(k.x - l.x, k.z - l.z) > 1.5) way.push({ x: k.x, z: k.z }); }
      lap = k.lap;
    }
    return from >= 0 && lap > from;
  }, 240_000, "whole lap of a computer driver");
  p.leave();
  ways.set(course, way);
  return way;
}

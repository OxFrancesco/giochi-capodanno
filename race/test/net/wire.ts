// The messages of rules/src/codec.blood, for test clients. Kept apart from it on purpose: a change there that breaks phones breaks this too.
export type Controls = { steer: number; gas: number; drift?: boolean; item?: boolean; back?: boolean };
export type Player = { id: number; name: string; look: number; bot: boolean; ready: boolean; online: boolean };
export type Settings = { course: number; laps: number; bots: number; level: number };
export type Kart = { x: number; y: number; z: number; vx: number; vz: number; yaw: number; lap: number; item: number; s: number };
export type Snap = { tick: number; ack: number; karts: Kart[]; happened: { who: number; kind: number; a: number }[] };
export type ToClient =
  | { is: "welcome"; id: number; room: string; token: string }
  | { is: "lobby"; host: number; settings: Settings; players: Player[] }
  | { is: "grid"; settings: Settings; players: Player[]; tick: number; go: number; done: number[] }
  | { is: "state"; snap: Snap }
  | { is: "results"; order: number[]; times: number[] }
  | { is: "pong"; at: number; tick: number }
  | { is: "refused"; why: number };

const utf8 = new TextEncoder();
const text = new TextDecoder("utf-8", { fatal: true });
const str = (s: string) => { const b = utf8.encode(s); return [b.length, ...b]; };
const u32 = (n: number) => [n & 255, (n >>> 8) & 255, (n >>> 16) & 255, (n >>> 24) & 255];

export const hello = (room: string, token: string, name: string, look = 1, version = 3) =>
  new Uint8Array([1, version, ...str(room), ...str(token), ...str(name), look]);
export const ready = (yes: boolean) => new Uint8Array([2, yes ? 1 : 0]);
export const set = (s: Settings) => new Uint8Array([3, s.course, s.laps, s.bots, s.level]);
export const start = () => new Uint8Array([4]);
export const again = () => new Uint8Array([5]);
export const drive = (seq: number, last: Controls[]) =>
  new Uint8Array([6, ...u32(seq), last.length, ...last.flatMap(c => [c.steer & 255, c.gas & 255, (c.drift ? 1 : 0) | (c.item ? 2 : 0) | (c.back ? 4 : 0)])]);
export const ping = (at: number) => new Uint8Array([7, ...u32(at)]);

class Reader {
  at = 0;
  constructor(readonly v: DataView) {}
  u8() { return this.v.getUint8(this.at++); }
  i8() { return this.v.getInt8(this.at++); }
  u16() { this.at += 2; return this.v.getUint16(this.at - 2, true); }
  i16() { this.at += 2; return this.v.getInt16(this.at - 2, true); }
  u32() { this.at += 4; return this.v.getUint32(this.at - 4, true); }
  place() { const lo = this.u16(); return (lo | (this.i8() << 16)) / 256; }
  str() { const n = this.u8(); this.at += n; return text.decode(new Uint8Array(this.v.buffer, this.v.byteOffset + this.at - n, n)); }
  settings(): Settings { return { course: this.u8(), laps: this.u8(), bots: this.u8(), level: this.u8() }; }
  players(): Player[] {
    return Array.from({ length: this.u8() }, () => {
      const id = this.u8(), name = this.str(), look = this.u8(), f = this.u8();
      return { id, name, look, bot: !!(f & 1), ready: !!(f & 2), online: !!(f & 4) };
    });
  }
  kart(): Kart {
    const from = this.at;
    const x = this.place(), y = this.place(), z = this.place(), vx = this.i16() / 256;
    this.i16();
    const vz = this.i16() / 256, yaw = this.i16() / 10430.378;
    this.at = from + 28;
    const item = this.u8(), lap = this.i8();
    this.u8();
    const s = this.u16() / 16;
    this.at = from + KART;
    return { x, y, z, vx, vz, yaw, item, lap, s };
  }
}
// 9 place, 6 speed, 2 yaw, 2 rate, 2 up, 1 flags, 6 timers, 1 item, 1 lap, 1 gate, 2 place on the lap, 1 pace, 1 more of up, 1 way, 1 hop.
const KART = 37;

export function read(b: Uint8Array): ToClient {
  const r = new Reader(new DataView(b.buffer, b.byteOffset, b.byteLength));
  const m = one(r);
  if (r.at !== b.length) throw new Error(`${b.length - r.at} bytes left over in a ${m.is}`);
  return m;
}

function one(r: Reader): ToClient {
  switch (r.u8()) {
    case 1: return { is: "welcome", id: r.u8(), room: r.str(), token: r.str() };
    case 2: return { is: "lobby", host: r.u8(), settings: r.settings(), players: r.players() };
    case 3: return { is: "grid", settings: r.settings(), players: r.players(), tick: r.u32(), go: r.u32(), done: Array.from({ length: r.u8() }, () => r.u32()) };
    case 4: {
      const tick = r.u32(), ack = r.u32();
      r.at += 8;
      const karts = Array.from({ length: r.u8() }, () => r.kart());
      const flying = r.u8();
      r.at += flying * 11;
      const happened = Array.from({ length: r.u8() }, () => {
        const who = r.u8(), kind = r.u8();
        const a = [3, 4, 7, 9, 10, 13, 14].includes(kind) ? r.u8() : 0;
        if (kind === 10) r.u8();
        return { who, kind, a };
      });
      return { is: "state", snap: { tick, ack, karts, happened } };
    }
    case 5: {
      const order: number[] = [], times: number[] = [];
      for (let n = r.u8(); n > 0; n--) { order.push(r.u8()); times.push(r.u32()); }
      return { is: "results", order, times };
    }
    case 6: return { is: "pong", at: r.u32(), tick: r.u32() };
    case 7: return { is: "refused", why: r.u8() };
  }
  throw new Error("unknown message");
}

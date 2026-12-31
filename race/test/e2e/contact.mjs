// Two people drive side by side and into each other. What the DRAWN karts do on both pages: how deep they get into each
// other, how big the corrections are, and how far a drawn rival jumps between two frames beyond its own speed.
// node contact.mjs [round trips in ms, such as 0,150] [bots] [seconds]
import net from 'node:net'
import { browser, open, probe, server, shot, sleep, until } from './lib.mjs'
const trips = (process.argv[2] ?? '0,150').split(',').map(Number), bots = Number(process.argv[3] ?? 0), seconds = Number(process.argv[4] ?? 45)
const s = await server(8298)

/// The same bytes, `ms` later each way, in order.
const slow = (port, ms) => net.createServer(phone => {
  const up = net.connect(8298)
  phone.setNoDelay(true); up.setNoDelay(true)
  const pass = (from, to) => {
    const line = []
    const send = () => { while (line.length && line[0].at <= performance.now()) to.writable ? to.write(line.shift().d) : line.shift(); if (line.length) setTimeout(send, Math.max(1, line[0].at - performance.now())) }
    from.on('data', d => { line.push({ at: performance.now() + ms, d }); if (line.length === 1) setTimeout(send, ms) })
    from.on('close', () => to.destroy()); from.on('error', () => {})
  }
  pass(phone, up); pass(up, phone)
}).listen(port)

/// Runs in the page: drives with real key events and writes down every frame.
const play = ({ seconds, first }) => new Promise(done => {
  const { wasm, handle } = globalThis.game, at = wasm.blood_alloc(512, 16) >>> 0, down = new Set()
  const key = (code, on) => { if (on === down.has(code)) return; on ? down.add(code) : down.delete(code); dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code })) }
  const wrap = a => Math.atan2(Math.sin(a), Math.cos(a))
  const read = () => {
    wasm.race_probe(handle, at, 32); const v = [...new Float32Array(wasm.memory.buffer, at, 32)]
    const n = wasm.race_karts(handle, at, 108); const f = [...new Float32Array(wasm.memory.buffer, at, n * 9)]
    return { me: v[16], turn: v[26], ahead: v[31], karts: Array.from({ length: n }, (_, i) => { const [x, y, z, yaw, vx, vz, away, fixed, count] = f.slice(i * 9, i * 9 + 9); return { x, y, z, yaw, vx, vz, away, fixed, count } }) }
  }
  // As rules/src/touch.blood: capsules, 0.87 m half wide, 0.4 m from the middle to the middle of each end.
  const deep = (a, b) => {
    if (a.away > 0 || b.away > 0 || Math.abs(a.y - b.y) > 1.3) return -9
    const h = k => [-Math.sin(k.yaw), -Math.cos(k.yaw)], [ax, az] = h(a), [bx, bz] = h(b), L = 0.4, lim = v => Math.max(-L, Math.min(L, v))
    const rx = b.x - a.x, rz = b.z - a.z, turn = ax * bx + az * bz, da = ax * rx + az * rz, db = bx * rx + bz * rz, flat = 1 - turn * turn
    let u = flat > 1e-4 ? lim((da - turn * db) / flat) : lim(da / 2); const t = lim(u * turn - db); u = lim(da + t * turn)
    return 1.74 - Math.hypot(rx + bx * t - ax * u, rz + bz * t - az * u)
  }
  const out = { deep: [], near: 0, touching: 0, mine: [], theirs: [], jump: [], own: [], shake: [], free: [], ahead: [], frames: 0 }
  const odd = {}
  let was = null, start = null, last = 0
  const frame = ms => {
    start ??= ms
    const now = read(), dt = (ms - last) / 1000, t = (ms - start) / 1000; last = ms
    const me = now.karts[now.me], other = now.karts[1 - now.me]
    if (was && dt > 0.001 && dt < 0.1) {
      out.frames++; out.ahead.push(now.ahead)
      const d = deep(me, other); if (Math.hypot(me.x - other.x, me.z - other.z) < 6) { out.near++; out.deep.push(d); if (d > -0.05) out.touching++ }
      now.karts.forEach((k, i) => {
        const p = was.karts[i]
        if (k.fixed !== p.fixed || k.count !== p.count) (i === now.me ? out.mine : out.theirs).push(k.fixed)
        if (k.away > 0 || p.away > 0) return
        // Beyond its speed: the part of the step that neither the speed before nor the one after explains.
        const jx = k.x - p.x, jz = k.z - p.z, a = Math.hypot(jx - p.vx * dt, jz - p.vz * dt), b = Math.hypot(jx - k.vx * dt, jz - k.vz * dt)
        const j = Math.min(a, b, Math.hypot(jx - (p.vx + k.vx) / 2 * dt, jz - (p.vz + k.vz) / 2 * dt));
        (i === now.me ? out.own : out.jump).push(j)
        // Shaking: how much the drawn step itself changes from one frame to the next, at 60 frames a second.
        const o = [jx / dt / 60, jz / dt / 60]
        if (odd[i] && i !== now.me) (i < 2 && d > -0.1 ? out.shake : out.free).push(Math.hypot(o[0] - odd[i][0], o[1] - odd[i][1]))
        odd[i] = o
      })
    }
    was = now
    // Six seconds beside each other, six into each other. Whoever is in front lifts the foot.
    const ahead = -Math.sin(me.yaw) * (other.x - me.x) - Math.cos(me.yaw) * (other.z - me.z), beside = Math.cos(me.yaw) * (other.x - me.x) - Math.sin(me.yaw) * (other.z - me.z)
    const ram = Math.floor(t / 6) % 2 === 1, close = Math.hypot(ahead, beside) < 25
    let turn = now.turn
    if (close && Math.abs(ahead) < 8) turn -= ram ? Math.sign(beside) * 0.22 : Math.max(-0.12, Math.min(0.12, (beside - Math.sign(beside || (first ? 1 : -1)) * 2.6) * 0.08))
    key('ArrowLeft', turn > 0.05); key('ArrowRight', turn < -0.05)
    key('ArrowUp', !(close && ahead < -1.2) && !(ahead < -25)); 
    if (t < seconds) requestAnimationFrame(frame)
    else { for (const c of [...down]) key(c, false); done(out) }
  }
  requestAnimationFrame(frame)
})

const q = (v, k) => { if (!v.length) return NaN; const w = [...v].sort((a, b) => a - b); return w[Math.min(w.length - 1, Math.floor(w.length * k))] }
const f = x => x.toFixed(3)
let bad = 0
for (const trip of trips) {
  const line = trip ? slow(8299, trip / 2) : null, url = `http://localhost:${trip ? 8299 : 8298}`
  const b = await browser()
  try {
    const wide = { size: 'side', before: p => p.addInitScript(() => { globalThis.spent = [] }) }
    const a = await open(b, `${url}/?name=Anna&laps=9&bots=${bots}`, wide)
    await sleep(2500); await a.mouse.click(844 - 16 - 187, 195 - 115 + 144)
    await until(a, x => x.screen === 2, 20000); await sleep(600)
    const code = await a.evaluate(() => new URLSearchParams(location.search).get('r'))
    const z = await open(b, `${url}/?r=${code}&name=Zeno`, wide)
    await sleep(2500); await z.mouse.click(844 - 16 - 187, 195 - 115 + 144)
    await until(z, x => x.screen === 2, 20000); await sleep(600)
    await a.mouse.click(844 - 16 - 187, 195 + 135 - 26)
    await until(a, x => x.phase === 2, 40000); await until(z, x => x.phase === 2, 10000)
    const both = Promise.all([a.evaluate(play, { seconds, first: true }), z.evaluate(play, { seconds, first: false })])
    await sleep(8000); await shot(a, `contact-${trip}-a`); await shot(z, `contact-${trip}-z`)
    for (const [name, r, p] of (await both).map((r, i) => [i ? 'Zeno' : 'Anna', r, i ? z : a])) {
      const d = q(r.deep, 0.99), end = await probe(p), spent = await p.evaluate(() => globalThis.spent ?? [])
      console.log(`${trip} ms, ${name}: ${r.frames} frames, ${r.near} near, ${r.touching} touching
  depth of the drawn karts   95% ${f(q(r.deep, 0.95))}  99% ${f(d)}  most ${f(q(r.deep, 1))} m
  corrections, own kart      50% ${f(q(r.mine, 0.5))}  95% ${f(q(r.mine, 0.95))}  most ${f(q(r.mine, 1))} m
  corrections, others        50% ${f(q(r.theirs, 0.5))}  95% ${f(q(r.theirs, 0.95))}  most ${f(q(r.theirs, 1))} m
  a rival beyond its speed   50% ${f(q(r.jump, 0.5))}  99% ${f(q(r.jump, 0.99))}  most ${f(q(r.jump, 1))} m a frame
  a rival shakes, touching   50% ${f(q(r.shake, 0.5))}  99% ${f(q(r.shake, 0.99))}  most ${f(q(r.shake, 1))} m a frame
  a rival shakes, free       50% ${f(q(r.free, 0.5))}  99% ${f(q(r.free, 0.99))}  most ${f(q(r.free, 1))} m a frame
  own kart beyond its speed  50% ${f(q(r.own, 0.5))}  99% ${f(q(r.own, 0.99))}  most ${f(q(r.own, 1))} m a frame
  ticks driven on            50% ${q(r.ahead, 0.5)}  99% ${q(r.ahead, 0.99)}  most ${q(r.ahead, 1)}
  touches felt at once       ${end.early}, only when the server told ${end.told}, the server counted ${end.all_told}
  one snapshot takes         50% ${f(q(spent, 0.5))}  99% ${f(q(spent, 0.99))} ms (${spent.length})`)
      if (d > 0.15) { bad = 1; console.log('  FAIL they get into each other') }
    }
    if (a.errors.length + z.errors.length) bad = 1
  } finally { await b.close(); line?.close() }
}
s.stop()
process.exit(bad)

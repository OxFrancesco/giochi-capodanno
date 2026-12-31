// A phone with a bad line: 75 to 90 ms each way, and one message in twenty 200 ms later. The kart must not jump on the screen.
import net from 'node:net'
import { browser, open, probe, server, shot, sleep, until } from './lib.mjs'
const s = await server(8294)
// TCP never loses anything: a lost packet is a stall, and everything after it waits.
const lines = new Set()
const proxy = net.createServer(phone => {
  lines.add(phone)
  const up = net.connect(8294)
  const pass = (from, to) => {
    const line = []
    let last = 0
    const send = () => { while (line.length && line[0].at <= Date.now()) { const { d } = line.shift(); if (to.writable) to.write(d) } if (line.length) setTimeout(send, 2) }
    from.on('data', d => {
      const stall = Math.random() < 0.05 ? 200 : 0
      last = Math.max(last, Date.now() + 75 + Math.random() * 15 + stall)
      line.push({ at: last, d })
      setTimeout(send, last - Date.now() + 1)
    })
    from.on('close', () => to.destroy()); from.on('error', () => {})
  }
  pass(phone, up); pass(up, phone)
}).listen(8295)
const b = await browser()
let bad = 0
try {
  const p = await open(b, 'http://localhost:8295/?name=Fran&laps=1&bots=7&drive=1', { size: 'wide' })
  await sleep(5000)
  await p.keyboard.press('ArrowDown')
  await p.mouse.click(1280 - 16 - 210, 360 - 115 + 144)
  await until(p, x => x.screen === 2, 20000)
  await sleep(1000)
  await p.mouse.click(1280 - 16 - 210, 360 + 135 - 26)
  await until(p, x => x.phase === 2, 30000)
  // Every frame: how far the kart moved compared with how fast it says it goes.
  const r = await p.evaluate(async () => {
    const { wasm, handle } = globalThis.game
    const at = wasm.blood_alloc(96, 16) >>> 0
    const read = () => { wasm.race_probe(handle, at, 24); return [...new Float32Array(wasm.memory.buffer, at, 24)] }
    const jumps = [], fixes = []
    let was = read(), t = performance.now()
    const end = t + 40000
    while (performance.now() < end) {
      await new Promise(requestAnimationFrame)
      const now = read(), dt = (performance.now() - t) / 1000; t += dt * 1000
      const moved = Math.hypot(now[12] - was[12], now[14] - was[14])
      jumps.push(moved - Math.max(now[4], was[4]) * dt)
      if (now[10] !== was[10]) fixes.push(now[10])
      was = now
    }
    jumps.sort((a, b) => a - b); fixes.sort((a, b) => a - b)
    const q = (v, k) => v[Math.min(v.length - 1, Math.floor(v.length * k))]
    return { frames: jumps.length, jump95: q(jumps, 0.95), jump99: q(jumps, 0.99), jumpMax: jumps.at(-1), fix50: q(fixes, 0.5), fix95: q(fixes, 0.95), fixMax: fixes.at(-1), trip: now2(was) }
    function now2(v) { return v[19] }
  })
  console.log(r)
  await shot(p, 'late-race')
  if (r.jump99 > 0.35) { bad = 1; console.log('FAIL the kart jumps') }
  // The line goes dead for a moment, without a reload.
  const before = await probe(p)
  for (const l of lines) l.destroy()
  await sleep(1200); await shot(p, 'late-line-down')
  await sleep(4000)
  const after = await probe(p)
  const ok = after.screen === 3 && after.me === before.me && after.fixed < 5 && after.speed > 3
  console.log(ok ? 'ok   the race goes on after the line was cut' : 'FAIL after the line was cut', after)
  if (!ok) bad = 1
} finally { await b.close(); proxy.close(); s.stop() }
process.exit(bad)

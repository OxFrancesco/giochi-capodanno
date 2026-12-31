// Looks at every frame of a race alone for things that jump: your kart, its head, the camera and the camera's head.
// node steady.mjs <courses> [seconds]     It says where on the lap each jump was, and how often a frame came late.
import { browser, files, open, until } from './lib.mjs'
const courses = (process.argv[2] ?? '0,1,2,3,4').split(','), seconds = Number(process.argv[3] ?? 90)
const s = await files(8290), b = await browser()
let bad = 0
try {
  for (const c of courses) {
    const p = await open(b, `${s.url}/?offline=1&drive=1&course=${c}&laps=1&bots=11`, { size: 'side', touch: true })
    await until(p, x => x.phase === 2, 40000)
    const r = await p.evaluate(seconds => new Promise(done => {
      const { wasm, handle } = globalThis.game, at = wasm.blood_alloc(1024, 16) >>> 0, out = { frames: 0, late: 0, jumps: [], heads: [], eyes: [], tilt: [], ways: new Set(), falls: 0, buried: 0, ms: [] }
      const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], angle = (a, b) => Math.acos(Math.max(-1, Math.min(1, dot(a, b)))) * 57.3
      let was, start, last
      const frame = ms => {
        start ??= ms
        wasm.race_probe(handle, at, 42); const v = [...new Float32Array(wasm.memory.buffer, at, 42)]
        wasm.race_karts(handle, at, 192); const k = [...new Float32Array(wasm.memory.buffer, at + v[16] * 64, 16)]
        const now = { p: k.slice(0, 3), h: k.slice(3, 6), u: k.slice(6, 9), v: k.slice(9, 12), away: k[12], way: k[15], eye: v.slice(20, 23), up: v.slice(38, 41), over: v[41], s: v[5], boost: v[30] }, dt = (ms - last) / 1000
        last = ms
        if (was && dt < 0.03 && dt > 0.01 && v[1] === 2) {
          out.frames++; out.ways.add(now.way); if (now.over < 0.3) out.buried++
          if (now.away > 0 || was.away > 0) { if (!was.away) out.falls++ } else {
            const step = now.p.map((x, i) => x - was.p[i]), odd = Math.min(...[was.v, now.v].map(w => Math.hypot(...step.map((x, i) => x - w[i] * dt))))
            if (odd > 0.12) out.jumps.push([Math.round(now.s), was.way + '>' + now.way, +odd.toFixed(2)])
            if (angle(was.u, now.u) > 12) out.heads.push([Math.round(now.s), Math.round(angle(was.u, now.u))])
            const e = Math.hypot(...now.eye.map((x, i) => x - was.eye[i] - step[i])); if (e > 0.45) out.eyes.push([Math.round(now.s), +e.toFixed(2)])
            out.tilt.push(angle(was.up, now.up) / dt)
          }
        } else if (was && dt >= 0.03) out.late++
        was = now
        if ((ms - start) / 1000 > seconds || v[1] === 3) { out.tilt.sort((a, b) => a - b); out.tilt = [out.tilt[Math.floor(out.tilt.length * 0.99)], out.tilt.at(-1)].map(Math.round); out.ways = [...out.ways].length; done(out) } else requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    }), seconds)
    const few = a => `${a.length}${a.length ? ' ' + JSON.stringify(a.sort((x, y) => y.at(-1) - x.at(-1)).slice(0, 5)) : ''}`
    console.log(`course ${c}: ${r.frames} frames, ${r.late} late, ${r.ways} ways, ${r.falls} falls\n  kart jumps ${few(r.jumps)}\n  head jumps ${few(r.heads)}\n  camera jumps ${few(r.eyes)}\n  camera's head turns ${r.tilt[0]} degrees a second at 99%, ${r.tilt[1]} at most; closer than 0.3 m to a road in ${r.buried} frames`)
    if (r.eyes.length > 3 || r.buried > 0) bad = 1
    await p.context().close()
  }
} finally { await b.close(); s.stop() }
process.exit(bad)

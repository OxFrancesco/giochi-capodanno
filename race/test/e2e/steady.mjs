// Looks at every frame of a race alone for things that jump: your kart, its head, the camera and the camera's head.
// node steady.mjs <courses> [seconds]     It says where on the lap each jump was, and how often a frame came late.
import { browser, files, open, until } from './lib.mjs'
const courses = (process.argv[2] ?? '0,1,2,3,4').split(','), seconds = Number(process.argv[3] ?? 90)
const s = await files(Number(process.env.PORT ?? 8290)), b = await browser()
let bad = 0
try {
  for (const c of courses) {
    const p = await open(b, `${s.url}/?offline=1&drive=1&course=${c}&laps=1&bots=11`, { size: 'side', touch: true })
    await until(p, x => x.phase === 2, 40000)
    const r = await p.evaluate(seconds => new Promise(done => {
      const { wasm, handle } = globalThis.game, at = wasm.blood_alloc(1024, 16) >>> 0, out = { frames: 0, late: 0, jumps: [], heads: [], eyes: [], rolls: [], tilt: [], ways: new Set(), falls: 0, buried: 0, ms: [] }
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
            // Where the camera is as the driver sees it: along, beside and above the kart. Going around a planet with it is no jump.
            const seen = f => { const r = f.eye.map((x, i) => x - f.p[i]), side = [f.h[1] * f.u[2] - f.h[2] * f.u[1], f.h[2] * f.u[0] - f.h[0] * f.u[2], f.h[0] * f.u[1] - f.h[1] * f.u[0]]; return [f.h, side, f.u].map(a => dot(r, a)) }
            const a = seen(was), z = seen(now), e = Math.hypot(...z.map((x, i) => x - a[i])); if (e > 0.45) out.eyes.push([Math.round(now.s), was.way + '>' + now.way, +e.toFixed(2)])
            const turn = Math.abs(angle(now.up, now.u) - angle(was.up, was.u)) / dt; out.tilt.push(turn); if (turn > 200) out.rolls.push([Math.round(now.s), was.way + '>' + now.way, Math.round(turn)])
          }
        } else if (was && dt >= 0.03) out.late++
        was = now
        if ((ms - start) / 1000 > seconds || v[1] === 3) { out.tilt.sort((a, b) => a - b); out.tilt = [out.tilt[Math.floor(out.tilt.length * 0.99)], out.tilt.at(-1)].map(Math.round); out.ways = [...out.ways].length; done(out) } else requestAnimationFrame(frame)
      }
      requestAnimationFrame(frame)
    }), seconds)
    const few = a => `${a.length}${a.length ? ' ' + JSON.stringify(a.sort((x, y) => y.at(-1) - x.at(-1)).slice(0, 5)) : ''}`
    console.log(`course ${c}: ${r.frames} frames, ${r.late} late, ${r.ways} ways, ${r.falls} falls\n  kart jumps ${few(r.jumps)}\n  head jumps ${few(r.heads)}\n  camera jumps ${few(r.eyes)} by place ${JSON.stringify(Object.entries(r.eyes.reduce((m, [s]) => (m[Math.floor(s / 40) * 40] = (m[Math.floor(s / 40) * 40] ?? 0) + 1, m), {})))}\n  camera's head turns away from the kart's at ${r.tilt[0]} degrees a second at 99%, ${r.tilt[1]} at most ${few(r.rolls)}; closer than 0.3 m to a road in ${r.buried} frames`)
    // A wall or a bump turns the kart at once, and the camera comes after it: single frames of half a metre are that, and no fault.
    if (r.eyes.length > r.frames * 0.02 || r.eyes.some(x => x.at(-1) > 1.5) || r.tilt[0] > 200 || r.buried > 0 || r.jumps.some(x => x.at(-1) > 0.3)) bad = 1
    await p.context().close()
  }
} finally { await b.close(); s.stop() }
process.exit(bad)

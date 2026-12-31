// A race without a server on every course, from the menu's address to the finish, with pictures on the way.
// node alone.mjs [courses, such as 0,2] [laps]
import { browser, files, open, order, probe, shot, sleep, until } from './lib.mjs'
const courses = (process.argv[2] ?? '0,1,2,3,4').split(',').map(Number)
const laps = Number(process.argv[3] ?? 1)
const s = await files(8290)
const b = await browser()
let bad = 0
try {
  for (const c of courses) {
    const p = await open(b, `${s.url}/?offline=1&drive=1&course=${c}&laps=${laps}&bots=7&name=Fran`, { size: ['wide', 'side', 'up', 'wide', 'up'][c], touch: c === 1 || c === 2 || c === 4 })
    await sleep(1800); await shot(p, `alone-${c}-tour`)
    await until(p, x => x.phase === 1 && x.to_go < 1.2); await shot(p, `alone-${c}-lights`)
    await until(p, x => x.phase === 2)
    const start = Date.now(), ms = []
    const memory = () => p.evaluate(() => globalThis.game.wasm.memory.buffer.byteLength / 1048576)
    await sleep(3000)
    const first = (await probe(p)).allocs, mem = await memory(), counted = Date.now()
    let top = 0, n = 0, next = 6000
    for (;;) {
      const x = await probe(p)
      top = Math.max(top, x.speed); if (x.frame_ms) ms.push(x.frame_ms)
      if (x.phase === 3 || Date.now() - start > laps * 200000) break
      if (Date.now() - start > next) { await shot(p, `alone-${c}-${++n}`); next += 14000 }
      await sleep(200)
    }
    const x = await probe(p), took = (Date.now() - start) / 1000
    console.log(`allocations a second ${((x.allocs - first) / (Date.now() - counted) * 1000).toFixed(1)}, memory ${mem} to ${await memory()} MB, slowest frame lately ${x.slowest.toFixed(0)} ms`)
    await sleep(1500); await shot(p, `alone-${c}-finish`)
    await sleep(3500); await shot(p, `alone-${c}-results`)
    const done = x.phase === 3 && p.errors.length === 0
    if (!done) bad++
    ms.sort((a, z) => a - z)
    console.log(`course ${c}: ${done ? 'finished' : 'NOT FINISHED'} in ${took.toFixed(1)} s, place ${x.place}, top speed ${top.toFixed(1)} m/s, frame ${ms[ms.length >> 1]?.toFixed(1)} ms, draws ${x.draws}, triangles ${x.triangles}, order ${await order(p)}`)
    await p.context().close()
  }
} finally { await b.close(); s.stop() }
process.exit(bad ? 1 : 0)

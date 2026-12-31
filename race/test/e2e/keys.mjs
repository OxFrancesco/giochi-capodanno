// Somebody plays with the keys: arrows, space to drift through bends and let go at the second level, E for items.
// Every key goes through the page's own events. node keys.mjs <course> [seconds]
import { browser, files, open, probe, shot, sleep, until } from './lib.mjs'
const course = Number(process.argv[2] ?? 0), seconds = Number(process.argv[3] ?? 60)
const s = await files(8290), b = await browser()
try {
  const p = await open(b, `${s.url}/?offline=1&course=${course}&laps=3&bots=7&name=Fran`, { size: 'wide' })
  await until(p, x => x.phase === 2)
  await p.evaluate(() => {
    const down = new Set(), key = (code, on) => {
      if (on === down.has(code)) return
      on ? down.add(code) : down.delete(code)
      dispatchEvent(new KeyboardEvent(on ? 'keydown' : 'keyup', { code, bubbles: true }))
    }
    const { wasm, handle } = globalThis.game, at = wasm.blood_alloc(124, 16) >>> 0
    const log = globalThis.log = { drifts: 0, boosts: 0, items: 0, levels: [0, 0, 0, 0] }
    let side = 0, was = [], held = 0
    const play = () => {
      requestAnimationFrame(play)
      wasm.race_probe(handle, at, 31)
      const v = [...new Float32Array(wasm.memory.buffer, at, 31)], [turn, far, item, charge, boost] = v.slice(26), speed = v[4]
      key('ArrowUp', true)
      if (!side && Math.abs(far) > 0.42 && speed > 20) { side = Math.sign(far); log.drifts++; held = 0 }
      if (side) {
        held++
        // Into the bend to begin, then lighter or tighter as the road asks.
        const to = held < 12 ? side : turn * side > 0.1 ? side : turn * side < -0.06 ? -side : 0
        key('ArrowLeft', to > 0); key('ArrowRight', to < 0); key('Space', true)
        if (charge >= 2 && turn * side < 0.16 || held > 20 && turn * side < -0.22 || speed < 12) { log.levels[charge]++; side = 0; key('Space', false) }
      } else { key('ArrowLeft', turn > 0.05); key('ArrowRight', turn < -0.05) }
      key('KeyE', item > 0 && Math.random() < 0.02)
      if (boost > 0 && !(was[4] > 0)) log.boosts++
      if (item && !was[2]) log.items++
      was = [turn, far, item, charge, boost]
    }
    play()
  })
  const start = Date.now(); let n = 0, sum = 0, low = 99
  while (Date.now() - start < seconds * 1000) {
    const x = await probe(p); sum += x.speed; n++; if (n > 30) low = Math.min(low, x.speed)
    if (x.charge >= 1 && !globalThis.seen) { globalThis.seen = 1; for (let i = 0; i < 6; i++) { await shot(p, `keys-${course}-drift${i}`); await sleep(120) } }
    if (x.phase === 3) break
    await sleep(150)
  }
  const x = await probe(p)
  await shot(p, `keys-${course}-end`)
  console.log(`course ${course}: place ${x.place}, lap ${x.lap}, average ${(sum / n).toFixed(1)} m/s, slowest ${low.toFixed(1)}, slowest frame ${x.slowest.toFixed(0)} ms, allocs ${x.allocs}`, JSON.stringify(await p.evaluate(() => globalThis.log)))
} finally { await b.close(); s.stop() }

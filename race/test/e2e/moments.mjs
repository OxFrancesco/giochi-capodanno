// Pictures of what the race does at certain moments, close together: a drift, a loop, a launch.
// node moments.mjs <query> <size> <name> <when> <every ms> <count> [times]   `when` is a condition on the probe, such as "x.charge>=1"
import { browser, files, open, probe, sleep } from './lib.mjs'
const [query, size, name, when, every, count, times = '1'] = process.argv.slice(2)
const is = new Function('x', 'return ' + when)
const s = await files(8291), b = await browser()
try {
  const p = await open(b, s.url + '/' + query, { size, touch: size !== 'wide' })
  let n = 0
  for (let t = 0; t < Number(times); t++) {
    const end = Date.now() + 150000
    for (;;) { const x = await probe(p); if (is(x)) break; if (Date.now() > end || x.phase === 3) throw new Error('it never came: ' + when); await sleep(16) }
    for (let i = 0; i < Number(count); i++) {
      const t0 = Date.now()
      await p.screenshot({ type: 'jpeg', quality: 88, path: new URL(`../shots/client/${name}-${String(n++).padStart(2, '0')}.jpg`, import.meta.url).pathname })
      const x = await probe(p); console.log(n - 1, 's', x.s.toFixed(0), 'v', x.speed.toFixed(1), 'charge', x.charge, 'boost', x.boost.toFixed(2), 'frame', x.frame_ms.toFixed(1))
      await sleep(Math.max(0, every - (Date.now() - t0)))
    }
    for (;;) { const x = await probe(p); if (!is(x)) break; await sleep(50) }
  }
} finally { await b.close(); s.stop() }

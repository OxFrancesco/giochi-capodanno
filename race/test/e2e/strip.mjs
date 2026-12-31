// A strip of pictures close together, to see how something moves: node strip.mjs <query> <size> <name> <from s> <every ms> <count>
import { browser, files, open, probe, shot, sleep } from './lib.mjs'
const [query, size, name, from, every, count] = process.argv.slice(2)
const s = await files(8291), b = await browser()
try {
  const p = await open(b, s.url + '/' + query, { size, touch: size !== 'wide' })
  const t0 = Date.now()
  for (let i = 0; i < Number(count); i++) {
    await sleep(Math.max(0, from * 1000 + i * every - (Date.now() - t0)))
    await p.screenshot({ path: new URL(`../shots/client/${name}-${String(i).padStart(2, '0')}.png`, import.meta.url).pathname })
    const x = await probe(p); console.log(i, ((Date.now() - t0) / 1000).toFixed(2), 's', x.s.toFixed(0), 'v', x.speed.toFixed(1), 'y', x.y.toFixed(2), 'eye', x.eye_y.toFixed(2))
  }
} finally { await b.close(); s.stop() }

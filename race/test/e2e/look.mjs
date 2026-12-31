// Pictures of any moment: node look.mjs <query> <size> <name> <seconds>...   For looking, not for passing.
import { browser, files, open, probe, shot, sizes, sleep } from './lib.mjs'
const [query, size, name, ...when] = process.argv.slice(2)
const s = await files(8291)
const b = await browser()
try {
  const p = await open(b, s.url + '/' + query, { size, touch: size !== 'wide' })
  const t0 = Date.now()
  for (const w of when) {
    await sleep(Math.max(0, w * 1000 - (Date.now() - t0)))
    console.log(w, JSON.stringify(await probe(p)))
    await shot(p, `${name}-${w}`)
  }
} finally { await b.close(); s.stop() }

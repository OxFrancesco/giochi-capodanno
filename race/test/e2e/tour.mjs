// Pictures of the flight over each course before the lights: one early and one late in each of its three stretches.
import { browser, files, open, shot, sleep, until } from './lib.mjs'
const s = await files(8291), b = await browser()
try {
  for (const c of (process.argv[2] ?? '0,1,2,3,4').split(',')) {
    const p = await open(b, `${s.url}/?offline=1&course=${c}&laps=1&bots=11`, { size: 'wide' })
    await until(p, x => x.screen === 3, 40000)
    for (let n = 0; n < 6; n++) { await shot(p, `tour-${c}-${n}`); await sleep(500) }
    await p.context().close()
  }
} finally { await b.close(); s.stop() }

// Things that once went wrong in the browser: a page without https, and a key let go while Ctrl is down.
import { networkInterfaces } from 'node:os'
import { browser, open, probe, server, sleep, until } from './lib.mjs'
const s = await server(8297), b = await browser()
let bad = 0
const check = (ok, what) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) bad++ }
try {
  const p = await open(b, s.url + '/?offline=1&course=0&laps=1&bots=2')
  await until(p, x => x.phase === 2, 40000)
  await p.keyboard.down('ArrowUp'); await sleep(2500)
  const fast = (await probe(p)).speed
  await p.keyboard.down('Control'); await p.keyboard.up('ArrowUp'); await p.keyboard.up('Control')
  await sleep(5000)
  const after = (await probe(p)).speed
  check(fast > 10 && after < fast / 3, `the kart rolls out after Ctrl: ${fast.toFixed(1)} to ${after.toFixed(1)} m/s`)
  await p.context().close()
  const home = Object.values(networkInterfaces()).flat().find(x => x.family === 'IPv4' && !x.internal)?.address
  if (home) {
    const q = await open(b, `${s.url.replace('localhost', home)}/?offline=1&course=0&laps=1&bots=2`)
    await until(q, x => x.phase === 2, 40000)
    await q.mouse.click(640, 360); await sleep(500)
    const one = await probe(q); await sleep(1500); const two = await probe(q)
    check(q.errors.length === 0 && two.s !== one.s | two.time !== one.time, 'without https the race goes on after a tap')
    console.log(JSON.stringify(two).slice(0, 200))
  }
} finally { await b.close(); s.stop() }
process.exit(bad ? 1 : 0)

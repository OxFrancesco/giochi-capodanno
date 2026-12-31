// Somebody reloads in the middle of a race on the last map, on a line that delivers its messages in bunches, as phones do.
// The page starts on the first map, and the race's first words come before it has built the right one.
import { browser, open, probe, server, sleep, until } from './lib.mjs'
const s = await server(8283), b = await browser()
let bad = 0
try {
  const bunches = p => p.addInitScript(() => {
    const W = WebSocket
    globalThis.WebSocket = class extends W { set onopen(f) { this.addEventListener('open', e => setTimeout(f, 200, e)) } set onmessage(f) { const q = []; this.addEventListener('message', e => q.push(e)); setInterval(() => { for (const e of q.splice(0)) f(e) }, 150) } }
  })
  const a = await open(b, s.url + '/?name=Fran&laps=3&bots=11&course=4&drive=1', { before: bunches })
  const x = 1280 - 16 - 210
  await sleep(2500); await a.mouse.click(x, 360 - 115 + 144)
  await until(a, q => q.screen === 2, 15000)
  const code = await a.evaluate(() => new URLSearchParams(location.search).get('r'))
  await sleep(1500); await a.mouse.click(x, 360 + 135 - 26)
  await until(a, q => q.screen === 3 && q.phase === 2, 50000)
  await sleep(9000)
  for (let i = 0; i < 4; i++) {
    a.errors.length = 0
    await a.goto(`${s.url}/?r=${code}`); await a.waitForFunction(() => globalThis.game?.handle)
    await sleep(5000)
    const q = await probe(a).catch(() => ({})), fine = a.errors.length === 0 && q.screen === 3 && !(await a.locator('p').count())
    console.log(fine ? 'ok  ' : 'FAIL', `reload ${i + 1}: back in the race on way ${q.way}`, a.errors.join(' ')); if (!fine) { bad = 1; break }
  }
} finally { await b.close(); s.stop() }
process.exit(bad)

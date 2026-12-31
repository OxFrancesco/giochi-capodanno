// Two phones in one room through the real server: menu, code, lobby, race, results. Both must agree on the order.
// The second one reloads in the middle of the race and must get its kart back.
import { browser, open, order, probe, server, shot, sleep, until } from './lib.mjs'
const s = await server(8292)
const b = await browser()
const fail = []
const check = (ok, what) => { console.log(ok ? 'ok  ' : 'FAIL', what); if (!ok) fail.push(what) }
try {
  const a = await open(b, s.url + '/?name=Fran&laps=1&bots=3&drive=1', { size: 'up', touch: true })
  await sleep(4000); await shot(a, 'room-home')
  // The main button: open a room.
  await a.touchscreen.tap(195, 844 - 16 - 50 - 10 - 26)
  await until(a, x => x.screen === 2, 15000)
  const code = await a.evaluate(() => new URLSearchParams(location.search).get('r'))
  check(/^[A-Z]{4}$/.test(code ?? ''), `room code ${code} is in the address`)
  const z = await open(b, `${s.url}/?r=${code}&name=Giulia&drive=1`, { size: 'side', touch: true, locale: 'en-GB' })
  await sleep(4000); await shot(z, 'room-invited')
  await z.keyboard.press('ArrowDown'); // any key shows the focus; the tap below is what counts
  const x2 = 844 - 16 - 388 / 2
  await z.touchscreen.tap(x2, 390 / 2 - 115 + 144)
  await until(z, x => x.screen === 2, 15000)
  await sleep(1500); await shot(a, 'room-lobby-host'); await shot(z, 'room-lobby-guest')
  await a.touchscreen.tap(195, 844 - 16 - 26)
  await until(a, x => x.screen === 3, 10000); await until(z, x => x.screen === 3, 10000)
  await until(a, x => x.phase === 2, 30000); await until(z, x => x.phase === 2, 5000)
  await sleep(8000); await shot(a, 'room-race-host'); await shot(z, 'room-race-guest')
  const before = await probe(z)
  // The address lost the test's `drive`, so it goes there again instead of a plain reload. The token does the rest.
  await z.goto(`${s.url}/?r=${code}&drive=1&lang=en`)
  const t0 = Date.now()
  await z.waitForFunction(() => globalThis.game?.handle)
  const back = await until(z, x => x.screen === 3 && x.phase === 2 && x.speed > 3, 20000)
  console.log(`back in the race ${((Date.now() - t0) / 1000).toFixed(1)} s after the reload`)
  check(back.me === before.me, 'the same kart after a reload')
  await sleep(1500); await shot(z, 'room-reloaded')
  await until(a, x => x.phase === 3, 240000); await until(z, x => x.phase === 3, 60000)
  await sleep(1500); await shot(a, 'room-finish-host')
  await until(a, x => x.all_in === 1, 60000); await until(z, x => x.all_in === 1, 5000)
  await sleep(4000); await shot(a, 'room-results-host'); await shot(z, 'room-results-guest')
  const [oa, oz] = [await order(a), await order(z)]
  check(JSON.stringify(oa) === JSON.stringify(oz), `the same order on both: ${oa} and ${oz}`)
  const end = await probe(a)
  console.log('largest correction', end.worst.toFixed(2), 'm, last', end.fixed.toFixed(3))
  // The host takes everybody back to the lobby. The guest leaves there with the arrow, and the seat is free at once.
  await a.touchscreen.tap(290, 548); await until(a, x => x.screen === 2, 5000)
  await until(z, x => x.screen === 2, 5000); await sleep(500); await z.touchscreen.tap(35, 34); await until(z, x => x.screen === 0, 5000)
  await sleep(1000); await shot(a, 'room-again')
  const { phones } = await (await fetch(s.url + '/health')).json()
  check(phones === 1, 'back in the lobby, and the guest who left is gone')
  check(a.errors.length + z.errors.length === 0, 'no errors on the pages')
} finally { await b.close(); s.stop() }
process.exit(fail.length ? 1 : 0)

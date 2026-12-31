// The name field is opened while the connection is still on its way: do the keys work in the room and in the race?
const { browser, open, probe, server, sleep, until } = await import('./lib.mjs')
const s = await server(8281)
const b = await browser()
try {
  const p = await open(b, s.url + '/?name=Fran&laps=1&bots=2', { size: 'wide', before: p => p.routeWebSocket(/\/ws/, ws => {
    const up = ws.connectToServer()
    const t = Date.now()
    ws.onMessage(m => up.send(m))
    up.onMessage(m => setTimeout(() => ws.send(m), Math.max(0, 2500 - (Date.now() - t))))
  }) })
  await sleep(3000)
  const x = 1280 - 16 - 210, top = 360 - 115
  await p.mouse.click(x, top + 144)            // open a room
  await sleep(600)
  await p.mouse.click(x, top + 48 + 10 + 25)   // the name field, while it connects
  await sleep(300)
  const tag = () => p.evaluate(() => document.activeElement?.tagName)
  console.log('focus while connecting', await tag(), 'screen', (await probe(p)).screen)
  await until(p, q => q.screen === 2, 15000)
  await sleep(700)
  console.log('focus in the room', await tag())
  await p.mouse.click(x, 360 + 135 - 26)       // start
  await until(p, q => q.screen === 3, 10000)
  await until(p, q => q.phase === 2, 30000)
  console.log('focus in the race', await tag())
  const swing = async () => { const y = (await probe(p)).yaw; await p.keyboard.down('ArrowLeft'); await sleep(500); const z = (await probe(p)).yaw; await p.keyboard.up('ArrowLeft'); await sleep(300); return Math.abs(Math.atan2(Math.sin(z - y), Math.cos(z - y))) }
  await sleep(1500)
  const one = await swing()
  await p.mouse.click(640, 300); await sleep(200)
  console.log('focus after a click on the game', await tag())
  await p.evaluate(() => document.activeElement?.blur()); await sleep(300)
  console.log('radians turned by 0.5 s of ArrowLeft: with the field', one.toFixed(2), 'and without it', (await swing()).toFixed(2))
} finally { await b.close(); s.stop() }

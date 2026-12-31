// Every screen in the three sizes: home, code, setup, pause. Pictures to look at.
import { browser, files, open, shot, sizes, sleep, until } from './lib.mjs'
const s = await files(8290), b = await browser()
try {
  for (const size of (process.argv[2] ?? 'up,side,wide').split(',')) {
    const { width: w, height: h } = sizes[size], touch = size !== 'wide', up = h > w
    const p = await open(b, s.url + (size === 'side' ? '/?lang=en' : '/'), { size, touch })
    const tap = (x, y) => touch ? p.touchscreen.tap(x, y) : p.mouse.click(x, y)
    const col = up ? w / 2 : w - 16 - Math.min((w - 32) * 0.46, 420) / 2, half = Math.min(up ? w - 32 : (w - 32) * 0.46, 420) / 4
    const top = up ? h - 16 - 230 : h / 2 - 115
    await sleep(4500); await shot(p, `screen-${size}-home`)
    await tap(col - half, top + 48 + 10 + 50 + 10 + 52 + 10 + 25)
    await sleep(600); await p.keyboard.type('bcd', { delay: 60 }); await sleep(500); await shot(p, `screen-${size}-code`)
    await tap(35, 34); await sleep(600)
    await tap(col + half, top + 48 + 10 + 50 + 10 + 52 + 10 + 25)
    await until(p, x => x.screen === 2, 5000); await sleep(700); await shot(p, `screen-${size}-setup`)
    await tap(col, up ? h - 16 - 26 : h / 2 + 135 - 26)
    await until(p, x => x.phase === 2, 30000); await sleep(3000)
    if (touch) {
      const c = await p.context().newCDPSession(p)
      await c.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [{ x: w * 0.22, y: h * 0.7, id: 1 }, { x: w - 60, y: h - 70, id: 2 }] })
      await c.send('Input.dispatchTouchEvent', { type: 'touchMove', touchPoints: [{ x: w * 0.22 + 40, y: h * 0.7, id: 1 }, { x: w - 60, y: h - 70, id: 2 }] })
      await sleep(900); await shot(p, `screen-${size}-drift`)
      await c.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
    } else {
      await p.keyboard.down('ArrowUp'); await p.keyboard.down('ArrowRight'); await p.keyboard.down('Space'); await sleep(1100)
      await shot(p, `screen-${size}-drift`)
      await p.keyboard.up('ArrowRight'); await p.keyboard.up('Space'); await sleep(200); await shot(p, `screen-${size}-boost`); await p.keyboard.up('ArrowUp')
    }
    if (touch) await tap(w - 14 - 21, 14 + (up ? 112 : 120) + 20); else await p.keyboard.press('Escape')
    await sleep(500); await shot(p, `screen-${size}-pause`)
    await p.context().close()
  }
} finally { await b.close(); s.stop() }

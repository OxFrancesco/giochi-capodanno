// The real client without a server, for looking at a course: node game.mjs name course[,course..] [w h dpr] [seconds]
import { createRequire } from 'node:module'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const race = path.join(path.dirname(fileURLToPath(import.meta.url)), '../..'), out = path.join(race, 'test/shots/render')
const { chromium } = createRequire('/run/media/oddofrancesco/T6-7/Coding/Personal/giochi-capodanno/node_modules/')('playwright-core')
const kinds = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' }
const server = http.createServer((q, s) => {
  const p = path.normalize(new URL(q.url, 'http://x').pathname), f = p === '/race.wasm' ? path.join(race, 'out/render/race.wasm') : path.join(race, 'web', p === '/' ? 'index.html' : p)
  fs.readFile(f, (e, d) => { if (p === '/' && d) d = String(d).replace("run(document.querySelector('canvas'), 'race.wasm', 'race_')", "run(document.querySelector('canvas'), 'race.wasm', 'race_').then(g => globalThis.game = g)"); s.writeHead(e ? 404 : 200, { 'content-type': kinds[path.extname(f)] ?? 'application/octet-stream' }); s.end(d) })
}).listen(0)
await new Promise(r => server.on('listening', r))
const [name, courses, w = '1280', h = '720', dpr = '1', seconds = '6'] = process.argv.slice(2)
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: ['--no-sandbox', '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=gl-egl', '--ozone-platform=headless'] })
for (const c of courses.split(',')) {
  // the page keeps what `run` answers to itself, so take it on the way
  const page = await (await browser.newContext({ viewport: { width: +w, height: +h }, deviceScaleFactor: +dpr, hasTouch: +dpr > 1, isMobile: +dpr > 1 })).newPage()
  let said = 0
  page.on('console', m => { if (said++ < 20 && m.text().trim()) console.log(m.text().slice(0, 600)) })
  page.on('pageerror', e => { if (said++ < 20) console.log('error', e.message, (e.stack ?? '').slice(0, 900)) })
  await page.goto(`http://localhost:${server.address().port}/?course=${c}&offline&drive&${process.env.MORE ?? ""}`)
  for (let i = 0; i < +(process.env.SHOTS ?? 2); i++) {
    await page.waitForTimeout(+seconds * 1000)
    // place 6 to 9 of race_probe: frame ms, cpu ms, draws, triangles
    console.log(c, i, (await page.evaluate(() => { const g = globalThis.game; if (!g) return []; const p = g.wasm.blood_alloc(96, 16) >>> 0; g.wasm.race_probe(g.handle, p, 24); const v = [...new Float32Array(g.wasm.memory.buffer, p, 24)].slice(6, 10); g.wasm.blood_free(p, 96); return [...v, g.gl.getError()] })).map(x => +x.toFixed(2)).join(' '))
    await page.screenshot({ path: path.join(out, `${name}-${c}-${i}.png`) })
  }
  await page.close()
}
await browser.close()
server.close()

// Pictures and measurements of the demo in headless Chromium with the real graphics card.
//   node shoot.mjs shots name view[,view..] [quality] [w] [h] [dpr] [clock]     node shoot.mjs measure
import { createRequire } from 'node:module'
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'
const here = path.dirname(fileURLToPath(import.meta.url)), race = path.join(here, '../..'), web = path.join(race, 'web'), out = path.join(race, 'test/shots/render')
const { chromium } = createRequire('/run/media/oddofrancesco/T6-7/Coding/Personal/giochi-capodanno/node_modules/')('playwright-core')
const kinds = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' }
const server = http.createServer((q, s) => {
  const f = path.join(web, path.normalize(new URL(q.url, 'http://x').pathname))
  fs.readFile(f, (e, d) => { s.writeHead(e ? 404 : 200, { 'content-type': kinds[path.extname(f)] ?? 'application/octet-stream' }); s.end(d) })
}).listen(0)
await new Promise(r => server.on('listening', r))
const browser = await chromium.launch({ executablePath: '/usr/bin/chromium', args: [...(process.env.DUMP ? ['--enable-logging=stderr'] : []), '--no-sandbox', '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=gl-egl', '--ozone-platform=headless'] })
fs.mkdirSync(out, { recursive: true })

async function open(w, h, dpr) {
  const page = await (await browser.newContext({ viewport: { width: w, height: h }, deviceScaleFactor: dpr })).newPage()
  let said = 0
  // TRACE=1 says which WebGL call broke the driver
  if (process.env.TRACE) await page.addInitScript(() => {
    const P = WebGL2RenderingContext.prototype, last = []
    let dead = false
    for (const k of Object.getOwnPropertyNames(P)) {
      if (typeof Object.getOwnPropertyDescriptor(P, k).value !== 'function' || k === 'getError' || k === 'finish' || k === 'isContextLost') continue
      const f = P[k]
      P[k] = function (...a) {
        last.push(k + ' ' + a.map(x => x?.length ?? (typeof x === 'object' ? '{}' : x)).join(' ')); if (last.length > 14) last.shift()
        const r = f.apply(this, a)
        if (!dead && /draw|clear$|blit|Mipmap|readPixels|Storage|invalid/.test(k)) { P.finish.call(this); const e = P.getError.call(this); if (e) { dead = e === 37442; console.log('gl error ' + e + ' after\n' + last.join('\n')) } }
        return r
      }
    }
  })
  page.on('console', m => { if (said++ < 60 && m.text().trim().length > 12) console.log(m.text().slice(0, 1500)) })
  page.on('pageerror', e => { if (said++ < 60) console.log('error', e.message, (e.stack ?? '').slice(0, 600)) })
  await page.goto(`http://localhost:${server.address().port}/demo.html`)
  await page.evaluate(async () => {
    const d = globalThis.d = await demo
    d.stats = () => { const p = d.wasm.blood_alloc(32, 16) >>> 0; d.wasm.demo_stats(d.handle, p, 8); const v = [...new Float32Array(d.wasm.memory.buffer, p, 8)]; d.wasm.blood_free(p, 32); return v }
    d.set = (...a) => d.wasm.demo_set(d.handle, ...a)
  })
  await page.waitForFunction(() => d.stats()[6] === 1, null, { timeout: 120000 })
  return page
}

const [what, name, views, quality = '2', w = '1280', h = '720', dpr = '1', clock = '8'] = process.argv.slice(2)
if (what === 'shots') {
  const page = await open(+w, +h, +dpr)
  console.log(await page.evaluate(() => { const x = d.gl.getExtension('WEBGL_debug_renderer_info'); return d.gl.getParameter(x ? x.UNMASKED_RENDERER_WEBGL : d.gl.RENDERER) }))
  for (const v of views.split(',')) {
    await page.evaluate(([v, q, c]) => d.set(v, q, c, 1 / 60), [+v, +quality, +clock])
    await page.waitForFunction(() => d.stats()[6] === 1)
    await page.waitForTimeout(700)
    await page.screenshot({ path: path.join(out, `${name}-${v}.png`) })
    console.log(v, (await page.evaluate(() => [...d.stats(), d.gl.getError()])).map(x => +x.toFixed(2)).join(' '))
  }
} else {
  for (const [w, h, dpr, q] of process.env.TINY ? [[160, 90, 1, 2], [160, 90, 1, 1], [160, 90, 1, 0]] : [[1280, 720, 1, 2], [1280, 720, 1, 1], [1280, 720, 1, 0], [390, 844, 3, 2], [390, 844, 3, 1], [390, 844, 3, 0]]) {
    const page = await open(w, h, dpr)
    await page.evaluate(q => d.set(+(q[1] || 0), q[0], 5, 1 / 60), [q, process.env.VIEW])
    await page.waitForFunction(() => d.stats()[6] === 1)
    await page.waitForTimeout(3000)
    // frames as fast as they go, each finished on the card before the next
    const ms = await page.evaluate(() => { const px = new Uint8Array(4), gl = d.gl; let t = 1e6; const one = () => { d.wasm.demo_frame(d.handle, t += 16.7); gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, px) }; for (let i = 0; i < 10; i++) one(); const a = []; for (let i = 0; i < 90; i++) { const b = performance.now(); one(); a.push(performance.now() - b) } a.sort((x, y) => x - y); return [a[45], a[85]] })
    const s = await page.evaluate(() => d.stats())
    console.log(`${w}x${h}@${dpr} quality ${q}: whole frame ${ms[0].toFixed(1)} ms, 95% ${ms[1].toFixed(1)} ms, cpu ${s[3].toFixed(2)} ms, rAF ${s[2].toFixed(1)} ms, draws ${s[0]}, triangles ${s[1]}, scale ${s[4].toFixed(2)}, heap allocations ${s[5]}`)
    await page.close()
  }
}
await browser.close()
server.close()

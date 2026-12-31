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
  fs.readFile(f, (e, d) => { if (p === '/' && d) d = String(d).replace(').catch(', ').then(g => globalThis.game = g).catch('); s.writeHead(e ? 404 : 200, { 'content-type': kinds[path.extname(f)] ?? 'application/octet-stream' }); s.end(d) })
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
  // AT=440,700 waits for these metres of the lap instead of the clock
  const at = process.env.AT?.split(',').map(Number)
  for (let i = 0; i < (at?.length ?? +(process.env.SHOTS ?? 2)); i++) {
    if (at) await page.waitForFunction(m => { const g = globalThis.game; if (!g) return false; const p = g.wasm.blood_alloc(128, 16) >>> 0; g.wasm.race_probe(g.handle, p, 24); const s = new Float32Array(g.wasm.memory.buffer, p, 24)[5]; g.wasm.blood_free(p, 128); return s >= m && s < m + 60 }, at[i], { timeout: 150000, polling: 16 }).catch(() => console.log('never at', at[i]))
    else
    await page.waitForTimeout(+seconds * 1000)
    // place 6 to 9 of race_probe: frame ms, cpu ms, draws, triangles
    console.log(c, i, (await page.evaluate(() => { const g = globalThis.game; if (!g) return []; const p = g.wasm.blood_alloc(96, 16) >>> 0; g.wasm.race_probe(g.handle, p, 24); const v = [...new Float32Array(g.wasm.memory.buffer, p, 24)].slice(6, 10); g.wasm.blood_free(p, 96); return [...v, g.gl.getError()] })).map(x => +x.toFixed(2)).join(' '))
    // TOP=1: the meshes that cost the most triangles in this moment, as triangles x copies
    if (process.env.TOP) console.log(await page.evaluate(async () => { const gl = game.gl, d = gl.drawElementsInstanced, f = gl.drawArraysInstanced, all = {}; const add = (k, n) => { all[k] = (all[k] ?? 0) + n }; gl.drawElementsInstanced = function (m, c, t, o, n) { const p = gl.getParameter(gl.VIEWPORT), sh = p[2] === p[3] ? 'shadow ' : ''; add(sh + c / 3 + 'x' + n, c / 3 * n); return d.apply(gl, arguments) }; gl.drawArraysInstanced = function (m, a, c, n) { if (n > 50) add('arrays ' + c + 'x' + n, (c - 2) * n); return f.apply(gl, arguments) }; await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); delete gl.drawElementsInstanced; delete gl.drawArraysInstanced; return Object.entries(all).sort((a, b) => b[1] - a[1]).slice(0, 14).map(x => x[0] + '=' + Math.round(x[1] / 1000) + 'k').join('  ') }))
    await page.screenshot({ path: path.join(out, `${name}-${c}-${i}.png`) })
  }
  await page.close()
}
await browser.close()
server.close()

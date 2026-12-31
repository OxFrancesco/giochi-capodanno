// Shared by the checks: a server, a real Chromium, and a look inside the game through its read-only `race_probe`.
import { createServer } from 'node:http'
import { readFile } from 'node:fs/promises'
import { existsSync, mkdirSync } from 'node:fs'
import { spawn } from 'node:child_process'
import { createRequire } from 'node:module'
import { fileURLToPath } from 'node:url'
import path from 'node:path'

export const race = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..')
export const root = process.env.RACE_ROOT ?? path.join(race, 'web')
export const shots = path.join(race, 'test/shots/client')
mkdirSync(shots, { recursive: true })

const modules = process.env.RACE_MODULES ?? '/run/media/oddofrancesco/T6-7/Coding/Personal/giochi-capodanno/node_modules'
const { chromium } = createRequire(modules + '/')('playwright-core')

const kinds = { '.html': 'text/html', '.js': 'text/javascript', '.wasm': 'application/wasm' }

/// Files only, for races without a server.
export function files(port) {
  const s = createServer(async (q, r) => {
    const p = path.join(root, decodeURIComponent(new URL(q.url, 'http://x').pathname.replace(/\/$/, '/index.html')))
    try { const b = await readFile(p); r.writeHead(200, { 'content-type': kinds[path.extname(p)] ?? 'application/octet-stream' }); r.end(b) }
    catch { r.writeHead(404); r.end() }
  })
  return new Promise(ok => s.listen(port, () => ok({ url: `http://localhost:${port}`, stop: () => s.close() })))
}

/// The real server.
export async function server(port) {
  const file = process.env.RACE_SERVER ?? path.join(race, 'out/server')
  if (!existsSync(file)) throw new Error(`${file} is missing: run build.sh`)
  const p = spawn(file, ['--port', String(port), '--root', root], { stdio: ['ignore', 'inherit', 'inherit'] })
  for (let i = 0; i < 100; i++) {
    try { if ((await fetch(`http://localhost:${port}/health`)).ok) break } catch {}
    await sleep(100)
  }
  return { url: `http://localhost:${port}`, stop: () => p.kill() }
}

export const sleep = ms => new Promise(r => setTimeout(r, ms))

export async function browser() {
  return chromium.launch({
    executablePath: '/usr/bin/chromium', headless: true,
    args: ['--no-sandbox', '--enable-gpu', '--ignore-gpu-blocklist', '--use-angle=' + (process.env.ANGLE ?? 'gl-egl'), '--ozone-platform=headless', '--autoplay-policy=no-user-gesture-required'],
  })
}

export const sizes = { up: { width: 390, height: 844 }, side: { width: 844, height: 390 }, wide: { width: 1280, height: 720 } }

/// A page with the game in it. `watch` keeps the handle that `run` gives back.
export async function open(b, url, { size = 'wide', touch = false, scale = 1, locale = 'it-IT', before } = {}) {
  const c = await b.newContext({ viewport: sizes[size], hasTouch: touch, isMobile: touch, deviceScaleFactor: scale, locale })
  const p = await c.newPage()
  p.errors = []
  p.on('pageerror', e => { p.errors.push(e.name + e.message); console.log('PAGE ERROR', e.name, e.message, e.stack) })
  const said = new Set()
  p.on('console', m => {
    const t = m.text()
    // Packs that are not baked yet are not an error.
    if (said.has(t) || t.includes('404')) return
    said.add(t)
    if (m.type() === 'error' || m.type() === 'warning' || process.env.LOUD) console.log('console', t)
  })
  // The page keeps the program to itself, so take it as it is made.
  await p.addInitScript(() => {
    const keep = i => { globalThis.game = { wasm: i.instance.exports }; const o = i.instance.exports.race_open; return new Proxy(i, { get: (t, k) => k !== 'instance' ? t[k] : { exports: new Proxy({}, { get: (_, n) => n === 'race_open' && o ? (...a) => (globalThis.game.handle = o(...a)) : n === 'race_net' && globalThis.spent ? (...a) => { const t0 = performance.now(); t.instance.exports.race_net(...a); if (a[2] > 60) globalThis.spent.push(performance.now() - t0) } : t.instance.exports[n] }) } }) }
    const one = WebAssembly.instantiateStreaming, two = WebAssembly.instantiate
    WebAssembly.instantiateStreaming = async (...a) => keep(await one(...a))
    WebAssembly.instantiate = async (...a) => keep(await two(...a))
  })
  if (before) await before(p)
  await p.goto(url)
  await p.waitForFunction(() => globalThis.game?.handle)
  return p
}

const names = ['screen', 'phase', 'place', 'lap', 'speed', 's', 'frame_ms', 'cpu_ms', 'draws', 'triangles', 'fixed', 'worst', 'x', 'y', 'z', 'yaw', 'me', 'racers', 'to_go', 'trip', 'eye_x', 'eye_y', 'eye_z', 'all_in', 'allocs', 'slowest', 'turn', 'turn_far', 'item', 'charge', 'boost', 'ahead', 'early', 'told', 'all_told', 'way', 'side', 'slip']
export async function probe(p) {
  const v = await p.evaluate(() => {
    const { wasm, handle } = globalThis.game
    const at = wasm.blood_alloc(152, 16) >>> 0
    wasm.race_probe(handle, at, 38)
    const out = [...new Float32Array(wasm.memory.buffer, at, 38)]
    wasm.blood_free(at, 152)
    return out
  })
  return Object.fromEntries(names.map((n, i) => [n, v[i]]))
}
export async function order(p) {
  return p.evaluate(() => {
    const { wasm, handle } = globalThis.game
    const at = wasm.blood_alloc(12, 16) >>> 0
    const n = wasm.race_order(handle, at, 12)
    const out = [...new Uint8Array(wasm.memory.buffer, at, n)]
    wasm.blood_free(at, 12)
    return out
  })
}

export const shot = async (p, name) => { await p.screenshot({ path: path.join(shots, name + '.png') }); console.log('shot', name) }

export async function until(p, what, ms = 60000, every = 100) {
  const end = Date.now() + ms
  while (Date.now() < end) { const s = await probe(p); if (what(s)) return s; await sleep(every) }
  throw new Error('waited too long for ' + what + ' ' + JSON.stringify(await probe(p)))
}

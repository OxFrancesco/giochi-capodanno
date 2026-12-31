// What a race sounds like, in numbers: how loud it is, which cues and songs are played, and whether anything plays twice at once.
// node sound.mjs [courses, such as 0,4] [laps]
import { readFileSync } from 'node:fs'
import { browser, files, open, probe, sleep, until } from './lib.mjs'
const list = readFileSync(new URL('../../engine/src/sound/commands.blood', import.meta.url), 'utf8')
const cues = list.slice(list.indexOf('CUE_LIST')).split('= [')[1].split(']')[0].match(/\w+/g)
// How many bytes each command has, by its first one: see engine/src/sound/wire.blood.
const LONG = { 1: 5, 2: 15, 3: 2, 4: 2, 5: 1, 6: 2, 7: 3, 8: 2, 9: 1, 10: 2 }
const s = await files(8290), b = await browser()
let bad = 0
try {
  for (const course of (process.argv[2] ?? '0,1,2,3,4').split(',')) {
    const p = await open(b, `${s.url}/?offline=1&drive=main&course=${course}&laps=${process.argv[3] ?? 1}&bots=5`, {
      size: 'wide', before: p => p.addInitScript(() => {
        const heard = globalThis.heard = { sent: [], loud: [] }
        const connect = AudioNode.prototype.connect
        AudioNode.prototype.connect = function (to, ...rest) {
          if (to === this.context.destination) {
            const eye = this.context.createAnalyser(); eye.fftSize = 8192
            const wave = new Float32Array(8192); connect.call(this, eye)
            setInterval(() => {
              eye.getFloatTimeDomainData(wave)
              let sum = 0, top = 0
              for (const v of wave) { sum += v * v; top = Math.max(top, Math.abs(v)) }
              heard.loud.push([performance.now(), 10 * Math.log10(sum / 8192 + 1e-12), top])
            }, 100)
            const post = this.port.postMessage
            this.port.postMessage = function (m, ...more) { if (m instanceof Uint8Array) heard.sent.push([performance.now(), [...m]]); return post.call(this, m, ...more) }
          }
          return connect.call(this, to, ...rest)
        }
      }),
    })
    const music = []; p.on('response', r => { const m = r.url().match(/music-(\d)/); if (m) music.push(m[1] + ':' + r.status()) })
    await sleep(500); await p.mouse.click(5, 300)
    await until(p, x => x.phase === 2, 60000)
    const went = await p.evaluate(() => performance.now())
    await until(p, x => x.phase === 3, 300000)
    const done = await p.evaluate(() => performance.now())
    await sleep(3000)
    const { sent, loud } = await p.evaluate(() => heard)
    const played = [], songs = []
    for (const [t, m] of sent) for (let i = 0; i < m.length;) {
      if (!LONG[m[i]]) throw new Error('an unknown sound command ' + m[i])
      if (m[i] === 1) played.push([t, cues[m[i + 1]], m[i + 2] / 255])
      if (m[i] === 4) songs.push([t, m[i + 1]])
      i += LONG[m[i]]
    }
    // A cue of your own is at full strength. The same one again within a tenth of a second is one too many, but for the ticks of an item box.
    const own = played.filter(x => x[2] > 0.98), twice = []
    for (let i = 1; i < own.length; i++) for (let j = i - 1; j >= 0 && own[i][0] - own[j][0] < 100; j--) if (own[i][1] === own[j][1] && own[i][1] !== 'Roll') twice.push([Math.round(own[i][0] - went), own[i][1]])
    const crowd = played.filter(x => /Cheer|Crowd/.test(x[1]) && played.some(y => /^(Go|Finish|Won)$/.test(y[1]) && Math.abs(y[0] - x[0]) < 1500)).length
    const race = loud.filter(x => x[0] > went + 300 && x[0] < done), db = race.map(x => x[1]).sort((a, z) => a - z)
    const count = {}; for (const x of played) count[x[1]] = (count[x[1]] ?? 0) + 1
    const ok = db[0] > -50 && !twice.length && !crowd && !p.errors.length; if (!ok) bad++
    console.log(`course ${course}: ${ok ? 'ok' : 'NOT OK'}, loudness ${db[0].toFixed(0)} / ${db[db.length >> 1].toFixed(0)} / ${db.at(-1).toFixed(0)} dB (least, half, most), peak ${Math.max(...race.map(x => x[2])).toFixed(2)}, twice ${JSON.stringify(twice.slice(0, 6))}, crowd over a crowd ${crowd}`)
    console.log('  ' + Object.entries(count).map(x => x.join(' ')).join(', ') + '; songs asked for ' + JSON.stringify(songs.map(x => [Math.round(x[0] - went), x[1]])) + ', fetched ' + music + (p.errors.length ? ' errors ' + p.errors[0] : ''))
    await p.context().close()
  }
} finally { await b.close(); s.stop() }
process.exit(bad ? 1 : 0)

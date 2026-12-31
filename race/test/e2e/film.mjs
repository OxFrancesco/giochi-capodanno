// Records a race with its sound, straight from the canvas, without a screen.
// node film.mjs <course> <seconds> <out.webm> [up|side|wide]
import { writeFileSync } from 'node:fs'
import { browser, files, open, probe, sleep, until } from './lib.mjs'
const [course = '0', seconds = '20', out = 'out/film.webm', size = 'wide'] = process.argv.slice(2)
const s = await files(8298 - Number(course)), b = await browser()
try {
  const p = await open(b, `${s.url}/?offline=1&drive=1&course=${course}&laps=1&bots=11&name=Fran`, {
    size, touch: size !== 'wide', scale: size === 'wide' ? 1 : 2,
    before: p => p.addInitScript(() => {
      // The sound goes to the speakers and to the recording.
      const connect = AudioNode.prototype.connect
      AudioNode.prototype.connect = function (to, ...rest) {
        if (to === this.context.destination) { const tap = this.context.createMediaStreamDestination(); connect.call(this, tap); globalThis.tap = tap.stream }
        return connect.call(this, to, ...rest)
      }
    }),
  })
  await until(p, x => x.phase >= 0 && x.screen === 3, 40000)
  await p.mouse.click(5, 300)
  await sleep(300)
  await p.evaluate(() => {
    const stream = document.querySelector('canvas').captureStream(30)
    globalThis.tap?.getAudioTracks().forEach(t => stream.addTrack(t))
    const chunks = globalThis.chunks = []
    const r = globalThis.recorder = new MediaRecorder(stream, { mimeType: 'video/webm;codecs=vp8,opus', videoBitsPerSecond: 9e6 })
    r.ondataavailable = e => chunks.push(e.data)
    r.start(1000)
  })
  for (let t = 0; t < Number(seconds); t += 5) { await sleep(Math.min(5, seconds - t) * 1000); const x = await probe(p); console.log(t + 5, 'phase', x.phase, 'place', x.place, 'speed', x.speed.toFixed(0), 'frame', x.frame_ms.toFixed(1)) }
  const data = await p.evaluate(async () => {
    await new Promise(ok => { recorder.onstop = ok; recorder.stop() })
    const url = await new Promise(ok => { const f = new FileReader(); f.onload = () => ok(f.result); f.readAsDataURL(new Blob(chunks)) })
    return url.slice(url.indexOf(',') + 1)
  })
  writeFileSync(out, Buffer.from(data, 'base64'))
  console.log('sound', await p.evaluate(() => !!globalThis.tap), 'errors', p.errors.length)
} finally { await b.close(); s.stop() }

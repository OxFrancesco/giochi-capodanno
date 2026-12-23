/** Every sound is made here, from waves and noise, so there is nothing to download. Phones start silent until a tap. */
let audio: AudioContext | null = null
let out: GainNode | null = null
let noise: AudioBuffer | null = null

export const wakeSound = () => {
  try {
    if (!audio) {
      audio = new AudioContext()
      out = audio.createGain()
      out.gain.value = 0.5
      const soft = audio.createDynamicsCompressor()
      out.connect(soft).connect(audio.destination)
      noise = audio.createBuffer(1, audio.sampleRate, audio.sampleRate)
      const data = noise.getChannelData(0)
      for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1
    }
    if (audio.state !== "running") void audio.resume().catch(() => undefined)
  } catch { /* no sound here: the games work without it */ }
}

/** For the music, which plays through the same way out. */
export const mixer = () => (audio && out && noise ? { audio, out, noise } : null)

/** Whether this phone plays the music. With one phone each, only the host's and the TV do unless someone asks. */
export const tunes: { on: boolean | null } = { on: null }

/** A note that slides from one height to another and fades. */
const note = (from: number, to: number, seconds: number, loud: number, type: OscillatorType = "sine", late = 0) => {
  if (!audio || !out || audio.state !== "running") return
  const at = audio.currentTime + late
  const wave = audio.createOscillator()
  const level = audio.createGain()
  wave.type = type
  wave.frequency.setValueAtTime(from, at)
  wave.frequency.exponentialRampToValueAtTime(Math.max(20, to), at + seconds)
  level.gain.setValueAtTime(0.0001, at)
  level.gain.exponentialRampToValueAtTime(loud, at + 0.012)
  level.gain.exponentialRampToValueAtTime(0.0001, at + seconds)
  wave.connect(level).connect(out)
  wave.start(at)
  wave.stop(at + seconds + 0.02)
}
/** Air: noise through a filter that slides. */
const air = (from: number, to: number, seconds: number, loud: number, sharp = 1.2) => {
  if (!audio || !out || !noise || audio.state !== "running") return
  const at = audio.currentTime
  const source = audio.createBufferSource()
  source.buffer = noise
  source.loop = true
  const filter = audio.createBiquadFilter()
  filter.type = "bandpass"
  filter.Q.value = sharp
  filter.frequency.setValueAtTime(from, at)
  filter.frequency.exponentialRampToValueAtTime(to, at + seconds)
  const level = audio.createGain()
  level.gain.setValueAtTime(0.0001, at)
  level.gain.exponentialRampToValueAtTime(loud, at + seconds * 0.25)
  level.gain.exponentialRampToValueAtTime(0.0001, at + seconds)
  source.connect(filter).connect(level).connect(out)
  source.start(at)
  source.stop(at + seconds + 0.02)
}

export const play = {
  count: () => note(440, 440, 0.18, 0.4, "triangle"),
  go: () => (note(880, 880, 0.5, 0.45, "triangle"), note(1320, 1320, 0.5, 0.2, "triangle")),
  pick: () => (note(660, 660, 0.09, 0.25, "triangle"), note(990, 990, 0.16, 0.25, "triangle", 0.08)),
  pop: () => (note(240, 70, 0.12, 0.6), air(900, 2400, 0.16, 0.5, 0.7)),
  fizz: () => air(1200, 5200, 0.7, 0.35, 0.6),
  /** A drift that charged a step more. */
  charge: (step: number) => (note(500 + step * 220, 900 + step * 330, 0.12, 0.2, "square"), air(3000, 6000, 0.12, 0.12)),
  /** Tyres letting go. */
  skid: () => (air(2300, 1500, 0.3, 0.3, 5), note(170, 300, 0.09, 0.2, "triangle")),
  jump: () => note(300, 760, 0.3, 0.3, "triangle"),
  land: () => (note(150, 60, 0.13, 0.5), air(700, 300, 0.1, 0.25)),
  trick: () => [660, 880, 1100, 1320].forEach((f, i) => note(f, f * 1.05, 0.09, 0.2, "square", i * 0.045)),
  warn: () => (note(980, 980, 0.07, 0.25, "square"), note(980, 980, 0.07, 0.25, "square", 0.11)),
  tick: () => note(1250, 1250, 0.03, 0.1, "square"),
  pass: () => (note(700, 1050, 0.13, 0.2, "triangle")),
  cheer: () => (air(700, 1500, 1.3, 0.32, 0.5), air(1300, 900, 1.6, 0.2, 0.7)),
  fall: () => note(900, 90, 1.3, 0.3, "triangle"),
  bump: () => (note(120, 50, 0.16, 0.5), air(500, 200, 0.12, 0.25)),
  spin: () => note(620, 130, 0.8, 0.28, "sawtooth"),
  lap: () => (note(784, 784, 0.14, 0.3, "triangle"), note(1047, 1047, 0.3, 0.3, "triangle", 0.12)),
  win: () => [523, 659, 784, 1047].forEach((f, i) => note(f, f, i === 3 ? 0.6 : 0.16, 0.35, "triangle", i * 0.13)),
  swing: (power: number) => air(260 + power * 200, 900 + power * 900, 0.26, 0.5 + power * 0.3, 2.2),
  clash: () => (air(3000, 1400, 0.22, 0.6, 3), note(1900, 700, 0.28, 0.3, "square"), note(2700, 1500, 0.2, 0.16, "square")),
  hit: () => (note(300, 60, 0.4, 0.6, "sawtooth"), air(1500, 200, 0.4, 0.5)),
  point: () => (note(520, 780, 0.22, 0.35, "triangle"))
}

/** A steady sound that follows what you do: an engine, or a blade in the air. */
export class Hum {
  private readonly waves: Array<OscillatorNode> = []
  private readonly level: GainNode | null = null
  private readonly filter: BiquadFilterNode | null = null

  constructor(private readonly base: number, type: OscillatorType, private readonly loud: number) {
    if (!audio || !out) return
    this.level = audio.createGain()
    this.level.gain.value = 0
    this.filter = audio.createBiquadFilter()
    this.filter.type = "lowpass"
    this.filter.frequency.value = 500
    this.filter.connect(this.level).connect(out)
    for (const by of [1, 1.007, 2.01]) {
      const wave = audio.createOscillator()
      wave.type = type
      wave.frequency.value = base * by
      wave.connect(this.filter)
      wave.start()
      this.waves.push(wave)
    }
  }

  /** `k` from 0, still, to 1. */
  set(k: number) {
    if (!audio || !this.level || !this.filter) return
    const at = audio.currentTime
    this.level.gain.setTargetAtTime(this.loud * (0.35 + 0.65 * k), at, 0.06)
    this.filter.frequency.setTargetAtTime(280 + 1500 * k, at, 0.06)
    this.waves.forEach((wave, i) => wave.frequency.setTargetAtTime(this.base * [1, 1.007, 2.01][i] * (1 + k * 1.3), at, 0.06))
  }

  stop() {
    if (!audio || !this.level) return
    this.level.gain.setTargetAtTime(0, audio.currentTime, 0.05)
    for (const wave of this.waves) wave.stop(audio.currentTime + 0.4)
  }
}

export const shake = (...pattern: Array<number>) => navigator.vibrate?.(pattern)

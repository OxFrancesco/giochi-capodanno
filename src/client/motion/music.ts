import { mixer } from "./sound.ts"

/**
 * Two tunes written for these games and played by the phone itself, note by note. They follow the game: only bass and
 * shakers while people get ready, everybody from the start, and faster and higher on the last lap.
 *
 * One line is one bar of sixteen steps. A note is a name and an octave, "-" holds it and "." is silence.
 */
interface Tune {
  readonly tempo: number
  /** The chord of each bar, as the notes above its bass. */
  readonly chords: ReadonlyArray<string>
  readonly bass: ReadonlyArray<string>
  readonly lead: ReadonlyArray<string>
  readonly second: ReadonlyArray<string>
  readonly stab: string
  readonly drums: { readonly kick: string; readonly snare: string; readonly hat: string; readonly shaker: string; readonly bell: string }
}

const RACE: Tune = {
  tempo: 148,
  chords: ["F4 A4 C5", "F4 A4 D5", "G4 Bb4 D5", "E4 G4 C5", "F4 A4 C5", "F4 A4 D5", "G4 Bb4 D5", "E4 G4 Bb4", "Bb4 D5 F5", "A4 C5 F5", "G4 Bb4 D5", "F4 A4 C5", "Bb4 D5 F5", "A4 C5 E5", "G4 Bb4 D5", "E4 G4 C5"],
  bass: [
    "F2 . . F2 . . C3 . F2 . . F2 . A2 C3 .", "D2 . . D2 . . A2 . D2 . . D2 . F2 A2 .",
    "G2 . . G2 . . D3 . G2 . . G2 . Bb2 D3 .", "C2 . . C2 . . G2 . C2 . . C2 . E2 G2 .",
    "F2 . . F2 . . C3 . F2 . . F2 . A2 C3 .", "D2 . . D2 . . A2 . D2 . . D2 . F2 A2 .",
    "G2 . . G2 . . D3 . G2 . . G2 . Bb2 D3 .", "C2 . . C2 . E2 G2 . C3 . Bb2 . G2 . E2 .",
    "Bb2 . . Bb2 . . F2 . Bb2 . . Bb2 . D3 F3 .", "A2 . . A2 . . E2 . A2 . . A2 . C3 E3 .",
    "G2 . . G2 . . D2 . G2 . . G2 . Bb2 D3 .", "F2 . . F2 . . C2 . F2 . . F2 . A2 C3 .",
    "Bb2 . . Bb2 . . F2 . Bb2 . . Bb2 . D3 F3 .", "A2 . . A2 . . E2 . A2 . . A2 . C3 E3 .",
    "G2 . . G2 . . D3 . G2 . . G2 . Bb2 D3 .", "C2 . C2 . E2 . E2 . G2 . G2 . Bb2 . C3 ."
  ],
  lead: [
    "C5 . F5 . A5 - . G5 . F5 . A5 - - . .", "D5 . F5 . A5 - . G5 . F5 . D5 - - . .",
    "Bb5 - . A5 . G5 . F5 . G5 - . D5 . E5 .", "G5 - - . E5 . C5 . . . C5 D5 E5 . G5 .",
    "C5 . F5 . A5 - . G5 . F5 . C6 - - . .", "A5 . F5 . D5 - . E5 . F5 . A5 - - . .",
    "Bb5 - . A5 . G5 . Bb5 . D6 - . C6 . Bb5 .", "C6 - - - . . G5 . A5 . Bb5 . B5 . C6 .",
    "D6 - - . Bb5 - . . F5 . Bb5 . D6 . C6 .", "C6 - - . A5 - . . F5 . A5 . C6 . Bb5 .",
    "Bb5 - - . G5 - . . D5 . G5 . Bb5 . A5 .", "A5 - . F5 . . C5 . F5 . A5 . C6 - - .",
    "D6 - - . Bb5 - . . F5 . Bb5 . D6 . F6 .", "E6 - - . C6 - . . A5 . C6 . E6 . D6 .",
    "D6 . Bb5 . G5 . D6 . C6 . A5 . F5 . A5 .", "G5 . . G5 . . A5 . Bb5 . B5 . C6 - - ."
  ],
  second: [
    ". . . . . . . . . . . . C5 D5 F5 A5", ". . . . . . . . . . . . A4 D5 F5 A5", ". . . . . . . . . . . . . . . .", ". . . . . . . . E5 . G5 . C6 . . .",
    ". . . . . . . . . . . . C5 D5 F5 A5", ". . . . . . . . . . . . A4 D5 F5 A5", ". . . . . . . . . . . . . . . .", "E5 . G5 . E5 . . . . . . . . . . .",
    "F5 - - - - - - - D5 - - - - - - -", "E5 - - - - - - - C5 - - - - - - -", "D5 - - - - - - - Bb4 - - - - - - -", "C5 - - - - - - - A4 - - - - - - -",
    "F5 - - - - - - - D5 - - - - - - -", "G5 - - - - - - - E5 - - - - - - -", "Bb4 . D5 . Bb4 . . . A4 . C5 . A4 . . .", "E5 . . E5 . . F5 . G5 . G#5 . G5 - - ."
  ],
  stab: ". . x . . x . . . . x . . x . .",
  drums: {
    kick: "x . . x . . . x x . . x . . . x",
    snare: ". . . . x . . . . . . . x . . o",
    hat: ". . x . . . x . . . x . . . x .",
    shaker: "x o o x o o x o x o o x o o x o",
    bell: "x . . x . . x . . . x . x . . ."
  }
}

const DUEL: Tune = {
  tempo: 116,
  chords: ["D4 F4 A4", "D4 F4 A4", "Bb3 D4 F4", "A3 C#4 E4", "D4 F4 A4", "G3 Bb3 D4", "Bb3 D4 F4", "A3 C#4 G4"],
  bass: [
    "D2 . D2 . . D2 . . D2 . . D2 . . F2 .", "D2 . D2 . . D2 . . D2 . . A1 . . C2 .",
    "Bb1 . Bb1 . . Bb1 . . Bb1 . . Bb1 . . D2 .", "A1 . A1 . . A1 . . A1 . C#2 . E2 . G2 .",
    "D2 . D2 . . D2 . . D2 . . D2 . . F2 .", "G1 . G1 . . G1 . . G1 . . G1 . . Bb1 .",
    "Bb1 . Bb1 . . Bb1 . . Bb1 . . Bb1 . . D2 .", "A1 . A1 . A1 . A1 . C#2 . C#2 . E2 . E2 ."
  ],
  lead: [
    "D5 . . A4 . . D5 . E5 . F5 - - . . .", "E5 . . D5 . . C5 . A4 - - . . . . .", "D5 . . Bb4 . . D5 . F5 . E5 . D5 . . .", "C#5 - - . E5 - - . A5 - - - . . . .",
    "A5 . . F5 . . D5 . E5 . F5 - - . . .", "G5 . . D5 . . Bb4 . G4 - - . . . . .", "F5 . E5 . D5 . Bb4 . D5 . . F5 . . E5 .", "C#5 . E5 . G5 . Bb5 . A5 - - - . . . ."
  ],
  second: [
    "D4 A4 D5 A4 D4 A4 D5 A4 D4 A4 D5 A4 D4 A4 D5 A4", "D4 A4 C5 A4 D4 A4 C5 A4 D4 A4 C5 A4 D4 A4 C5 A4", "D4 F4 Bb4 F4 D4 F4 Bb4 F4 D4 F4 Bb4 F4 D4 F4 Bb4 F4", "C#4 E4 A4 E4 C#4 E4 A4 E4 C#4 E4 A4 E4 C#4 E4 A4 E4",
    "D4 A4 D5 A4 D4 A4 D5 A4 D4 A4 D5 A4 D4 A4 D5 A4", "D4 G4 Bb4 G4 D4 G4 Bb4 G4 D4 G4 Bb4 G4 D4 G4 Bb4 G4", "D4 F4 Bb4 F4 D4 F4 Bb4 F4 D4 F4 Bb4 F4 D4 F4 Bb4 F4", "C#4 E4 G4 E4 C#4 E4 G4 E4 C#4 E4 G4 E4 C#4 E4 G4 E4"
  ],
  stab: "x . . . . . . . . . x . . . . .",
  drums: {
    kick: "x . . . . . x . x . . x . . . .",
    snare: ". . . . x . . . . . . . x . o o",
    hat: "x . o . x . o . x . o . x . o .",
    shaker: "o . x . o . x . o . x . o . x .",
    bell: ". . . . . . . . . . . . . . . ."
  }
}

const NAMES: Record<string, number> = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 }
/** "Bb4" to its number, 60 being C4. */
export const pitch = (name: string): number => {
  const [, letter, sign, octave] = name.match(/^([A-G])([#b]?)(\d)$/)!
  return NAMES[letter] + (sign === "#" ? 1 : sign === "b" ? -1 : 0) + (Number(octave) + 1) * 12
}
const hertz = (n: number) => 440 * 2 ** ((n - 69) / 12)

interface Note {
  readonly n: number
  readonly steps: number
}
const line = (bars: ReadonlyArray<string>): Array<Note | null> => {
  const cells = bars.flatMap((b) => b.trim().split(/\s+/))
  return cells.map((c, i) => {
    if (c === "." || c === "-") return null
    let steps = 1
    while (cells[i + steps] === "-") steps++
    return { n: pitch(c), steps }
  })
}
const beats = (text: string) => text.trim().split(/\s+/).map((c) => (c === "x" ? 1 : c === "o" ? 0.45 : 0))
const read = (t: Tune) => ({
  tempo: t.tempo,
  bars: t.chords.length,
  chords: t.chords.map((c) => c.split(" ").map(pitch)),
  bass: line(t.bass),
  lead: line(t.lead),
  second: line(t.second),
  stab: beats(t.stab),
  drums: { kick: beats(t.drums.kick), snare: beats(t.drums.snare), hat: beats(t.drums.hat), shaker: beats(t.drums.shaker), bell: beats(t.drums.bell) }
})
export const TUNES = { race: read(RACE), duel: read(DUEL) }

/** 0 is only the rhythm, 1 adds the chords, 2 is everybody. */
export type Layer = 0 | 1 | 2

export class Music {
  private readonly tune: ReturnType<typeof read>
  private step = 0
  private next = 0
  private timer: ReturnType<typeof setInterval> | undefined
  private bus: GainNode | null = null
  layer: Layer = 0
  /** Faster and higher: the last lap. */
  rush = false

  constructor(which: keyof typeof TUNES, private readonly loud = 0.42) {
    this.tune = TUNES[which]
    this.timer = setInterval(() => this.ahead(), 60)
  }

  /** From the first bar, at this moment: everyone enters on the start. */
  restart(layer: Layer) {
    this.layer = layer
    this.step = 0
    this.next = 0
  }

  stop(slow = 0.25) {
    clearInterval(this.timer)
    const m = mixer()
    if (this.bus && m) this.bus.gain.setTargetAtTime(0, m.audio.currentTime, slow)
  }

  private ahead() {
    const m = mixer()
    if (!m || m.audio.state !== "running") return
    const { audio } = m
    if (!this.bus) {
      this.bus = audio.createGain()
      this.bus.gain.value = this.loud
      this.bus.connect(m.out)
    }
    // A page that was hidden starts again from here instead of playing everything it missed.
    if (this.next < audio.currentTime - 0.1) this.next = audio.currentTime + 0.05
    while (this.next < audio.currentTime + 0.22) {
      const long = 60 / (this.tune.tempo * (this.rush ? 1.13 : 1)) / 4
      // A light swing: the second sixteenth of each pair comes a touch late.
      this.play(this.step, this.next + (this.step % 2 === 1 ? long * 0.09 : 0), long)
      this.next += long
      this.step = (this.step + 1) % (this.tune.bars * 16)
    }
  }

  private play(step: number, at: number, long: number) {
    const { bass, chords, drums, lead, second, stab } = this.tune
    const s = step % 16, bar = Math.floor(step / 16)
    const up = this.rush ? 1 : 0
    const b = bass[step]
    if (b) this.tone(at, hertz(b.n + up), long * 1.6 * b.steps, 0.5, "triangle", 900, "square", 0.12)
    if (drums.shaker[s]) this.hiss(at, 0.03, 0.1 * drums.shaker[s], 7500)
    if (drums.kick[s]) this.drum(at, 150, 46, 0.2, 0.75 * drums.kick[s])
    if (this.layer === 0) return
    if (drums.hat[s]) this.hiss(at, 0.05, 0.2 * drums.hat[s], 9000)
    if (stab[s]) for (const n of chords[bar]) this.tone(at, hertz(n + up), long * 0.9, 0.1, "square", 1700)
    if (this.layer === 1) return
    if (drums.snare[s]) {
      this.hiss(at, 0.13, 0.42 * drums.snare[s], 1900)
      this.drum(at, 240, 150, 0.09, 0.28 * drums.snare[s])
    }
    if (drums.bell[s]) this.tone(at, 1318, 0.05, 0.05, "square", 4000)
    const l = lead[step], o = second[step]
    if (l) {
      this.tone(at, hertz(l.n + up), long * (l.steps + 0.35), 0.2, "square", 2600, "triangle", 0.2)
      // The same note again, quieter and later, as in a big room.
      this.tone(at + long * 3, hertz(l.n + up), long * l.steps, 0.045, "triangle", 1800)
    }
    if (o) this.tone(at, hertz(o.n + up), long * (o.steps + 0.1), 0.085, "sawtooth", 1500)
  }

  private tone(at: number, f: number, long: number, loud: number, type: OscillatorType, soft: number, other?: OscillatorType, otherLoud = 0) {
    const { audio } = mixer()!
    const level = audio.createGain()
    const filter = audio.createBiquadFilter()
    filter.type = "lowpass"
    filter.frequency.setValueAtTime(soft * 1.8, at)
    filter.frequency.exponentialRampToValueAtTime(soft, at + Math.min(0.2, long))
    level.gain.setValueAtTime(0.0001, at)
    level.gain.exponentialRampToValueAtTime(loud, at + 0.008)
    level.gain.setTargetAtTime(loud * 0.55, at + 0.02, 0.07)
    level.gain.setTargetAtTime(0.0001, at + long * 0.8, 0.03)
    filter.connect(level).connect(this.bus!)
    for (const [kind, k] of [[type, 1], [other, otherLoud / loud]] as const) {
      if (!kind || !k) continue
      const wave = audio.createOscillator()
      const mix = audio.createGain()
      mix.gain.value = k
      wave.type = kind
      wave.frequency.value = f
      wave.connect(mix).connect(filter)
      wave.start(at)
      wave.stop(at + long + 0.15)
    }
  }

  private drum(at: number, from: number, to: number, long: number, loud: number) {
    const { audio } = mixer()!
    const wave = audio.createOscillator()
    const level = audio.createGain()
    wave.frequency.setValueAtTime(from, at)
    wave.frequency.exponentialRampToValueAtTime(to, at + long * 0.6)
    level.gain.setValueAtTime(loud, at)
    level.gain.exponentialRampToValueAtTime(0.0001, at + long)
    wave.connect(level).connect(this.bus!)
    wave.start(at)
    wave.stop(at + long + 0.02)
  }

  private hiss(at: number, long: number, loud: number, high: number) {
    const { audio, noise } = mixer()!
    const source = audio.createBufferSource()
    source.buffer = noise
    const filter = audio.createBiquadFilter()
    filter.type = "highpass"
    filter.frequency.value = high
    const level = audio.createGain()
    level.gain.setValueAtTime(loud, at)
    level.gain.exponentialRampToValueAtTime(0.0001, at + long)
    source.connect(filter).connect(level).connect(this.bus!)
    source.start(at, Math.random() * 0.8)
    source.stop(at + long + 0.02)
  }
}

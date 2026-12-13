import { songs, type Song } from './music.ts'

type Mode = 'free' | 'guide' | 'demo'

interface Performance {
  stroke: (id: number, length: number) => void
  accompany: (midi: number, duration: number, gain: number) => void
  changed: () => void
  done: (mode: 'demo' | 'guide') => void
}

export class Score {
  mode: Mode = 'free'
  song: Song = songs[0]
  tempo = 1
  harmony = true
  index = 0
  private beat = 0
  private backingIndex = 0
  private lastGesture = -Infinity

  private callbacks: Performance
  constructor(callbacks: Performance) {
    this.callbacks = callbacks
  }

  start(mode: Mode, song: Song) {
    this.mode = mode
    this.song = song
    this.index = 0
    this.beat = 0
    this.backingIndex = 0
    this.lastGesture = -Infinity
    this.callbacks.changed()
  }

  get next() {
    return this.mode === 'guide' ? this.song.steps[this.index]?.id ?? -1 : -1
  }

  get progress() {
    if (this.mode === 'demo') return this.song.beats ? Math.min(1, Math.max(0, this.beat / this.song.beats)) : 0
    if (this.mode === 'guide') return this.song.steps.length ? Math.min(1, this.index / this.song.steps.length) : 0
    return 0
  }

  // The camera follows a phrase rather than hunting individual attacks.
  get shot() {
    if (this.mode !== 'demo') return
    const last = this.song.tuning.tones.length - 1
    let moment = 0, total = 0, left = 0, right = 0
    for (const step of this.song.steps) {
      const x = step.id * 2 / last - 1
      // Anticipate an edge note before its attack and keep it in view through the release.
      const gap = Math.max(0, step.beat - this.beat, this.beat - step.beat - step.length)
      const reach = gap < 2.5 ? Math.cos(gap * Math.PI / 5) ** 2 : 0
      left = Math.max(left, -x * reach)
      right = Math.max(right, x * reach)
      const d = this.beat - step.beat - step.length * .5
      if (Math.abs(d) >= 2.5) continue
      const weight = Math.cos(d * Math.PI / 5) ** 2
      moment += x * weight
      total += weight
    }
    return { progress: this.beat / this.song.beats, focus: total ? moment / total : 0, left, right }
  }

  private get secondsPerBeat() { return 60 / (this.song.bpm * this.tempo) }

  // Unlike a fixed chord per beat, a handwritten backing can carry a pickup,
  // answer the melody during a rest, or play several notes at the same time.
  private backing(skipEarlier = false) {
    const events = this.song.accompaniment
    while (this.backingIndex < events.length) {
      const [at, midi, length, level] = events[this.backingIndex]
      if (at > this.beat + 1e-6) break
      this.backingIndex++
      if (!this.harmony || (skipEarlier && at < this.beat - 1e-6)) continue
      this.callbacks.accompany(midi, length * this.secondsPerBeat, level)
    }
  }

  // Follow the musician, not a wall clock. Direction changes can articulate
  // repeated notes, but a jittery pointer must not consume two notes at once.
  play(id: number, turn: boolean, now: number) {
    if (this.mode !== 'guide' || id !== this.next || (turn && now - this.lastGesture < .17)) return
    this.lastGesture = now
    this.beat = this.song.steps[this.index].beat
    this.backing(true)
    this.index++
    if (this.index >= this.song.steps.length) {
      this.mode = 'free'
      this.callbacks.done('guide')
    }
    this.callbacks.changed()
  }

  step(dt: number) {
    if (this.mode === 'free') return
    const sec = this.secondsPerBeat
    if (this.mode === 'guide') {
      // Stop just before the next melody note so its harmony waits for the player.
      if (!this.index) return
      this.beat = Math.min(this.song.steps[this.index].beat - .00001, this.beat + dt / sec)
      this.backing()
      return
    }
    this.beat += dt / sec
    this.backing()
    if (this.beat >= this.song.beats) {
      this.mode = 'free'
      this.callbacks.done('demo')
      this.callbacks.changed()
      return
    }
    const next = this.song.steps[this.index]
    if (next && next.beat <= this.beat) {
      const length = next.length * sec
      const articulation = [.46, .37, .49, .34][Math.floor(next.beat) % 4]
      this.callbacks.stroke(next.id, next.length > 1 ? length * .78 : Math.min(.42, length * articulation))
      this.index++
      this.callbacks.changed()
    }
  }
}

import {
  airRate, anchors, birdsong, chip, harp, harpKey, instrumentRate, lakeside, ratio, reflections, strike, stroke,
} from './audio/synthesis.ts'
import { StrokeGate } from './audio/articulation.ts'

function buffer(samples: Float32Array, sampleRate = instrumentRate) {
  const result = new AudioBuffer({ length: samples.length, sampleRate, numberOfChannels: 1 })
  result.getChannelData(0).set(samples)
  return result
}

function approach(param: AudioParam, value: number, now: number, seconds = 0.012) {
  param.setTargetAtTime(value, now, seconds)
}

type Stroke = {
  midi: number
  gate: StrokeGate
  pan: StereoPannerNode
  dryPan: StereoPannerNode
  body: GainNode
  edge: GainNode
  filter: BiquadFilterNode
  sources: AudioBufferSourceNode[]
  speed: number
}

// Render a few neighboring pitch regions before the first gesture. The browser
// handles looping, filters and envelopes on its audio thread, including on LAN
// HTTP origins where AudioWorklet isn't available.
export class IceAudio {
  private readonly notes = anchors.map(midi => {
    const { body, edge } = stroke(midi)
    return { midi, body: buffer(body), edge: buffer(edge), attack: buffer(strike(midi)) }
  })
  private readonly strings = buffer(harp())
  private readonly impact = buffer(chip())
  private readonly trees = buffer(lakeside(true), airRate)
  private readonly shore = buffer(lakeside(false), airRate)
  private readonly voices = new Map<number, Stroke>()
  private readonly touches = new Map<number, number>()
  private readonly tails = new Map<AudioBufferSourceNode, GainNode>()
  private ctx!: AudioContext
  private music!: GainNode
  private normal!: GainNode
  private dry!: GainNode
  private master!: GainNode
  private wind!: GainNode
  private water!: GainNode
  private birds!: GainNode
  private capture?: MediaStreamAudioDestinationNode
  private mix = { volume: 0.75, tone: 0.62, ambience: 0.3, night: 0, snow: 0, frictionOnly: false }

  /** Set up the graph synchronously so even the first pointerdown can sound. */
  async unlock() {
    if (!this.ctx) this.connect()
    if (this.ctx.state !== 'running') await this.ctx.resume()
  }

  private connect() {
    const ctx = this.ctx = new AudioContext({ latencyHint: 'interactive' })
    this.master = ctx.createGain()
    this.master.gain.value = this.mix.volume
    this.master.connect(ctx.destination)
    const limiter = ctx.createDynamicsCompressor()
    limiter.threshold.value = -10
    limiter.knee.value = 8
    limiter.ratio.value = 5
    limiter.attack.value = 0.002
    limiter.release.value = 0.17
    limiter.connect(this.master)
    // Only the friction filter feeds the dry path. Switching after the reverb
    // also cuts off notes that were already ringing, including in recordings.
    this.normal = ctx.createGain()
    this.dry = ctx.createGain()
    this.normal.gain.value = this.mix.frictionOnly ? 0 : 1
    this.dry.gain.value = this.mix.frictionOnly ? 1 : 0
    this.normal.connect(limiter)
    this.dry.connect(limiter)
    this.music = ctx.createGain()
    this.music.connect(this.normal)

    const response = reflections(ctx.sampleRate, 0)
    const impulse = ctx.createBuffer(2, response.length, ctx.sampleRate)
    impulse.getChannelData(0).set(response)
    impulse.getChannelData(1).set(reflections(ctx.sampleRate, 1))
    const lake = ctx.createConvolver()
    lake.normalize = false
    lake.buffer = impulse
    const wet = ctx.createGain()
    wet.gain.value = 0.234
    this.music.connect(lake).connect(wet).connect(this.normal)
    this.wind = this.atmosphere(this.trees, this.normal)
    this.water = this.atmosphere(this.shore, this.normal)
    this.birds = ctx.createGain()
    this.birds.gain.value = 0
    this.birds.connect(this.normal)
    this.birdCalls()
    this.applyMix()
  }

  private birdCalls() {
    const samples = buffer(birdsong(), airRate)
    const pan = this.ctx.createStereoPanner()
    pan.connect(this.birds)
    const call = (delay: number) => {
      pan.pan.value = Math.random() * 1.4 - 0.7
      const voice = this.source(samples, 0.86 + Math.random() * 0.26, pan)
      voice.onended = () => call(26 + Math.random() * 33)
      voice.start(this.ctx.currentTime + delay)
    }
    call(6 + Math.random() * 5)
  }

  private atmosphere(samples: AudioBuffer, target: AudioNode) {
    const gain = this.ctx.createGain()
    gain.gain.value = 0
    gain.connect(target)
    for (const side of [-1, 1]) {
      const panner = this.ctx.createStereoPanner()
      panner.pan.value = side * 0.7
      panner.connect(gain)
      const source = this.source(samples, 1 + side * 0.067, panner)
      source.loop = true
      source.start(0, side > 0 ? samples.duration * 0.35 : 0)
    }
    return gain
  }

  private source(samples: AudioBuffer, speed: number, target: AudioNode) {
    const source = this.ctx.createBufferSource()
    source.buffer = samples
    source.playbackRate.value = speed
    source.connect(target)
    return source
  }

  private sample(midi: number) {
    return this.notes.reduce((a, b) => Math.abs(midi - a.midi) < Math.abs(midi - b.midi) ? a : b)
  }

  private play(samples: AudioBuffer, rate: number, pan: number, level: number, duration?: number) {
    if (this.mix.frictionOnly) return
    const gain = this.ctx.createGain()
    gain.gain.value = level
    const panner = this.ctx.createStereoPanner()
    panner.pan.value = pan * 0.74
    gain.connect(panner).connect(this.music)
    const source = this.source(samples, rate, gain)
    this.tails.set(source, gain)
    source.onended = () => this.tails.delete(source)
    const now = this.ctx.currentTime
    source.start(now)
    if (duration !== undefined) {
      const end = now + duration
      approach(gain.gain, 0, end, 0.082)
      source.stop(end + 0.49)
    }
  }

  private attack(midi: number, pan: number, level: number, impact: number) {
    const note = this.sample(midi)
    this.play(note.attack, ratio(midi - note.midi), pan, level)
    this.play(this.impact, 0.88 + Math.random() * 0.22, pan, impact)
  }

  contact(id: number, midi: number, pan: number, force: number) {
    if (!this.ctx) return
    this.release(id)
    this.touches.set(id, this.ctx.currentTime)
    const level = (0.079 + this.mix.tone * 0.646) * (0.64 + 0.72 * force)
    this.attack(midi, pan, level, 0.095 + force * 0.19)
  }

  private startStroke(id: number, midi: number, pan: number) {
    const panner = this.ctx.createStereoPanner()
    panner.pan.value = pan * 0.74
    panner.connect(this.music)
    const body = this.ctx.createGain(), edge = this.ctx.createGain()
    body.gain.value = edge.gain.value = 0
    const filter = this.ctx.createBiquadFilter()
    filter.type = 'lowpass'
    filter.frequency.value = 5700
    filter.Q.value = -3
    body.connect(panner)
    edge.connect(filter).connect(panner)
    const dryPan = this.ctx.createStereoPanner()
    dryPan.pan.value = panner.pan.value
    filter.connect(dryPan).connect(this.dry)
    const note = this.sample(midi)
    const rate = ratio(midi - note.midi)
    const sources = [this.source(note.body, rate, body), this.source(note.edge, rate, edge)]
    const offset = Math.random() * note.body.duration
    const now = this.ctx.currentTime
    for (const source of sources) {
      source.loop = true
      source.start(now, offset)
    }
    const gate = new StrokeGate(this.touches.get(id))
    return { midi, pan: panner, dryPan, body, edge, filter, sources, gate, speed: 0 }
  }

  /** Speed changes the friction and energy, never the note of a particular shard. */
  slide(id: number, midi: number, pan: number, speed: number, turn: boolean) {
    if (!this.ctx) return
    let voice = this.voices.get(id)
    if (voice && voice.midi !== midi) {
      this.release(id)
      voice = undefined
    }
    if (!voice && speed < 0.008) return
    if (!voice) {
      voice = this.startStroke(id, midi, pan)
      this.voices.set(id, voice)
    }
    const now = this.ctx.currentTime
    const accent = voice.gate.accent(now, speed, turn)
    if (accent) this.attack(midi, pan, accent * (0.29 + this.mix.tone * 1.13), 0.08 + 0.15 * accent)
    approach(voice.pan.pan, pan * 0.74, now)
    approach(voice.dryPan.pan, pan * 0.74, now)
    this.shape(voice, speed)
  }

  private shape(voice: Stroke, speed: number) {
    const tone = this.mix.frictionOnly ? 0 : this.mix.tone
    const now = this.ctx.currentTime
    const lag = speed > voice.speed ? 0.007 : 0.021
    const energy = speed ** 0.63 * Math.min(1, speed / 0.06)
    // High shards shift the abrasive partials up. Ease their level separately
    // so the raw end of the tone control remains usable in the top octave.
    const treble = ratio(-0.22 * Math.max(0, voice.midi - 72))
    const grit = (0.13 + 1.1 * (1 - tone) ** 0.92) * treble
    approach(voice.body.gain, energy * (0.026 + 0.494 * tone ** 1.7), now, lag)
    approach(voice.edge.gain, energy * grit * (0.56 + speed * 0.62), now, lag)
    approach(voice.filter.frequency, 4300 + 3900 * speed - 1450 * tone, now)
    voice.speed = speed
  }

  release(id: number) {
    const voice = this.voices.get(id)
    this.touches.delete(id)
    if (!voice) return
    const now = this.ctx.currentTime
    approach(voice.body.gain, 0, now, 0.031)
    approach(voice.edge.gain, 0, now, 0.009)
    for (const source of voice.sources) source.stop(now + 0.19)
    this.voices.delete(id)
  }

  collide(pan: number, force: number) {
    if (!this.ctx || force < 0.035) return
    const rate = 0.86 + Math.random() * 0.27
    this.play(this.impact, rate, pan, force * 0.59)
  }

  accompany(midi: number, duration: number, level: number) {
    if (!this.ctx || duration <= 0) return
    const pan = (midi - harpKey) * 0.013
    this.play(this.strings, ratio(midi - harpKey), pan, level * (midi < 47 ? 0.49 : 0.64), duration)
  }

  setMix(volume: number, tone: number, ambience: number, night: number, snow: number, frictionOnly: boolean) {
    const m = this.mix
    if (m.volume === volume && m.tone === tone && m.ambience === ambience &&
      m.night === night && m.snow === snow && m.frictionOnly === frictionOnly) return
    if (this.ctx && m.frictionOnly !== frictionOnly) {
      const now = this.ctx.currentTime
      for (const bus of [this.normal, this.dry]) {
        const gain = bus.gain
        gain.cancelScheduledValues(now)
        gain.setValueAtTime(gain.value, now)
        gain.linearRampToValueAtTime(Number((bus === this.dry) === frictionOnly), now + .012)
      }
    }
    this.mix = { volume, tone, ambience, night, snow, frictionOnly }
    if (this.ctx) this.applyMix()
  }

  private applyMix() {
    const { volume, ambience, night, snow } = this.mix
    const now = this.ctx.currentTime
    approach(this.master.gain, volume, now)
    approach(this.wind.gain, ambience * (0.14 + 0.025 * night + 0.08 * snow), now, 0.28)
    approach(this.water.gain, ambience * (0.115 - 0.04 * night - 0.05 * snow), now, 0.28)
    approach(this.birds.gain, ambience * 0.025 * (1 - night) * (1 - snow * 0.75), now, 0.28)
    for (const voice of this.voices.values()) this.shape(voice, voice.speed)
  }

  /** Tap the post-volume mix after unlock(), without asking for mic permission. */
  createCaptureStream() {
    if (!this.capture?.stream.active) {
      if (this.capture) this.master.disconnect(this.capture)
      this.capture = this.ctx.createMediaStreamDestination()
      this.master.connect(this.capture)
    }
    return this.capture.stream
  }

  stop() {
    if (!this.ctx) return
    for (const id of this.voices.keys()) this.release(id)
    this.touches.clear()
    const now = this.ctx.currentTime
    for (const [source, gain] of this.tails) {
      gain.gain.cancelScheduledValues(now)
      approach(gain.gain, 0, now, 0.008)
      source.stop(now + 0.05)
    }
    this.tails.clear()
  }

  setSuspended(hidden: boolean) {
    if (!this.ctx) return
    if (hidden) {
      this.stop()
      void this.ctx.suspend()
    } else {
      void this.ctx.resume()
    }
  }
}

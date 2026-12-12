import assert from 'node:assert/strict'
import test from 'node:test'
import {
  anchors, frequency, harp, harpKey, instrumentRate, lakeside, reflections, strike, stroke,
} from '../src/audio/synthesis.ts'
import { StrokeGate } from '../src/audio/articulation.ts'

function amplitude(samples, hz) {
  const w = 2 * Math.PI * hz / instrumentRate
  let real = 0, imag = 0
  for (let i = 0; i < samples.length; i++) {
    real += samples[i] * Math.cos(w * i)
    imag += samples[i] * Math.sin(w * i)
  }
  return Math.hypot(real, imag) * 2 / samples.length
}

function checkPitch(samples, midi) {
  const fundamental = amplitude(samples, frequency(midi))
  for (const offset of [-1, 1, 12]) {
    assert.ok(fundamental > amplitude(samples, frequency(midi + offset)),
      `The tuned voice on MIDI ${midi} should lead over its neighbours and octave`)
  }
}

function checkLoop(samples) {
  let energy = 0, motion = 0
  for (let i = 1; i < samples.length; i++) {
    energy += samples[i] ** 2
    motion += (samples[i] - samples[i - 1]) ** 2
  }
  assert.ok(energy / samples.length > 0.001)
  const seam = Math.abs(samples.at(-1) - samples[0])
  assert.ok(seam < 3 * Math.sqrt(motion / samples.length), 'The loop boundary should not click')
}

test('taps and sustained movement agree in pitch across all sample regions', () => {
  for (const midi of anchors) {
    const { body, edge } = stroke(midi)
    checkPitch(strike(midi), midi)
    checkPitch(body, midi)
    assert.equal(body.length, edge.length)
    checkLoop(body)
    checkLoop(edge)
  }
  checkPitch(harp(), harpKey)
})

test('environment beds loop smoothly and the reflection send has equal energy on different devices', () => {
  checkLoop(lakeside(true))
  checkLoop(lakeside(false))
  for (const rate of [44100, 48000, 96000]) {
    for (const channel of [0, 1]) {
      const ir = reflections(rate, channel)
      const energy = ir.reduce((sum, sample) => sum + sample ** 2, 0)
      assert.ok(Math.abs(energy - 1) < 1e-6)
      assert.ok(ir.findIndex(value => value !== 0) > 0.03 * rate)
    }
  }
})

test('a gradual restart sounds once, while resting and threshold jitter are silent', () => {
  const gate = new StrokeGate(0)
  assert.equal(gate.accent(0.01, 0.7, false), 0)
  assert.equal(gate.accent(0.12, 0.6, false), 0)
  const ramp = [0, 0, 0.01, 0.03, 0.05, 0.08, 0.11, 0.057, 0.09]
  const accents = ramp.map((speed, i) => gate.accent(0.3 + i * 0.04, speed, false))
  assert.deepEqual(accents.map(Boolean), [false, false, false, false, false, true, false, false, false])
})

test('five rapid reversals remain distinct and softer than a deliberate reversal', () => {
  const gate = new StrokeGate(0)
  const pulses = [0.2, 0.4, 0.6, 0.8, 1].map(t => {
    const accent = gate.accent(t, 0.15, true)
    assert.equal(gate.accent(t + 0.015, 0.15, true), 0)
    return accent
  })
  const newBow = gate.accent(1.5, 0.15, true)
  assert.ok(pulses.every(pulse => pulse > 0 && pulse < newBow))
})

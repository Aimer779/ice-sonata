// Fixed-rate source material. Web Audio resamples it to the active output device.
export const instrumentRate = 32_000
export const airRate = 16_000
export const anchors = [61, 69, 77]
export const ratio = (semitones: number) => 2 ** (semitones / 12)
export const frequency = (midi: number) => 440 * ratio(midi - 69)

const tau = 2 * Math.PI

function noise(seed: number) {
  return () => {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return seed / 2147483648
  }
}

// A damped mode responds to the whole train of tiny stick/slip impulses.
// Keeping the state between grains lets successive impulses reinforce or cancel.
function mode(out: Float32Array, hz: number, decay: number, level: number, drive?: Float32Array) {
  const w = tau * hz / instrumentRate
  const r = Math.exp(-1 / (decay * instrumentRate))
  const a = 2 * r * Math.cos(w)
  const b = r * r
  const gain = level * Math.sin(w)
  let older = 0
  let prev = drive ? 0 : gain
  for (let i = 0; i < out.length; i++) {
    const y = a * prev - b * older + (drive ? drive[i] * gain : 0)
    out[i] += y
    older = prev
    prev = y
  }
}

function normalize(out: Float32Array, targetRms: number) {
  let sum = 0, peak = 0
  for (let i = 0; i < out.length; i++) {
    sum += out[i] ** 2
    peak = Math.max(peak, Math.abs(out[i]))
  }
  const gain = Math.min(0.98 / peak, targetRms / Math.sqrt(sum / out.length))
  for (let i = 0; i < out.length; i++) out[i] *= gain
  return out
}

function loop(out: Float32Array, n: number) {
  const fade = out.length - n
  for (let i = 0; i < fade; i++) {
    const phase = i * tau * 0.25 / fade
    out[i] = out[i] * Math.sin(phase) + out[i + n] * Math.cos(phase)
  }
  return normalize(out.subarray(0, n), 0.135)
}

export function strike(midi: number) {
  const f = frequency(midi)
  const out = new Float32Array(instrumentRate * 2.25)
  mode(out, f, 0.493, 0.77)
  mode(out, f * 1.0033, 0.434, 0.212)
  mode(out, f * 2.002, 0.227, 0.196)
  mode(out, f * 3.008, 0.128, 0.071)
  mode(out, f * 4.005, 0.17, 0.159)
  mode(out, f * 6.926, 0.052, 0.138)
  mode(out, f * 10.1, 0.033, 0.17)
  const rand = noise(midi * 120137)
  for (let i = 0; i < 1600; i++) {
    const a = Math.exp(-i / 480)
    const phase = tau * f * i / instrumentRate
    out[i] += rand() * 0.72 * Math.exp(-i / 135)
    out[i] *= Math.min(1, i / 364)
    out[i] += Math.min(1, i / 32) * a * (
      Math.sin(phase * 6.83 + 4 * a) * 0.33 + Math.sin(phase * 12.1 + 8 * a) * 0.31
    )
  }
  for (let i = 0; i < 480; i++) out[out.length - i - 1] *= i / 480
  return normalize(out, 0.068)
}

// Two irregular edges touch and rebound. Keep the resonances short and
// inharmonic so incidental collisions won't add stray notes to the melody.
export function chip() {
  const out = new Float32Array(0.28 * instrumentRate)
  const rand = noise(169991)
  const drive = new Float32Array(out.length)
  drive[0] = 1
  drive[465] = -0.35
  drive[1446] = 0.15
  for (let i = 0; i < 1000; i++) drive[i] += rand() * Math.exp(-i / 117) * 0.29
  mode(out, 525, 0.012, 0.54, drive)
  mode(out, 1468, 0.031, 0.44, drive)
  mode(out, 2240, 0.026, 0.46, drive)
  mode(out, 3411, 0.018, 0.61, drive)
  mode(out, 4285, 0.015, 0.37, drive)
  mode(out, 6250, 0.011, 0.47, drive)
  mode(out, 7570, 0.011, 0.43, drive)
  return normalize(out, 0.083)
}

// Each tiny ridge catches and releases independently. A brief pitch bend in
// the higher modes gives the friction a brittle chirp without detuning the body.
function scrape(edge: Float32Array, f: number, rand: () => number) {
  function grain(start: number, hz: number, level: number, decay: number) {
    const w = tau * hz * (1 + rand() * 0.051) / instrumentRate
    const drift = w * (0.017 + rand() * 0.049)
    const r = Math.exp(-1 / (decay * instrumentRate))
    const phase = rand()
    const a = 2 * r * Math.cos(w)
    const delta = 2 * r * Math.cos(w + drift) - a
    let y = Math.sin(phase), older = Math.sin(phase - w - drift) / r, bend = 1
    const n = Math.min(edge.length - start, decay * instrumentRate * 4.8)
    for (let j = 0; j < n; j++) {
      edge[start + j] += y * level * Math.min(j / 15, 1)
      const next = (a + delta * bend) * y - r * r * older
      older = y
      y = next
      bend *= r
    }
  }

  let i = 0
  while (i < edge.length) {
    const count = 2 + Math.floor((rand() + 1) * 3)
    const gain = 0.73 + 0.27 * rand()
    const bright = rand()
    for (let j = 0; j < count; j++) {
      const a = gain * (1 + rand() * 0.5)
      const decay = 0.0056 + 0.003 * rand()
      grain(i, f * 4.06, a * (0.39 + rand() * 0.35), decay)
      grain(i, f * 5.76, a * (0.53 + rand() * 0.43) * (0.97 - bright * 0.5), decay)
      grain(i, f * 6.84, a * (0.68 + rand() * 0.51), decay * 0.8)
      grain(i, f * 9.86, a * (0.57 + rand() * 0.43) * (0.7 + bright * 0.47), decay * 0.65)
      grain(i, f * 12.05, a * (0.39 + rand() * 0.32), decay * 0.65)
      grain(i, 6590, a * (0.61 + rand() * 0.35), decay * 0.38)
      i += Math.round(instrumentRate * (0.008 + rand() * 0.006))
    }
    i += Math.round(instrumentRate * (0.018 + rand() * 0.017))
  }
}

export function stroke(midi: number) {
  const f = frequency(midi)
  const n = Math.round(Math.round(f * 2.83) * instrumentRate / f)
  const drive = new Float32Array(n + 2048)
  const body = new Float32Array(drive.length)
  const edge = new Float32Array(drive.length)
  const rand = noise(midi * 63127)

  // Uneven clusters, with most onsets 5–10 ms apart, like the stone scrapes.
  let countdown = 0, burst = 0, texture = 0.6
  for (let i = 0; i < drive.length; i++) {
    if (--countdown <= 0) {
      if (rand() > 0.52) texture = 0.62 + rand() * 0.37
      countdown = instrumentRate * (0.0076 + rand() * 0.0048)
      burst = texture * (0.72 + rand() * 0.28)
      drive[i] = rand() > 0 ? burst : -burst
    }
    const grain = burst * rand()
    drive[i] += grain * 0.13
    edge[i] = grain * 1.14
    burst *= 0.988
  }

  // The lower modes sing through the movement. The upper modes die well
  // before the next cluster, so a quick reversal still has a distinct edge.
  mode(body, f, 0.052, 0.19, drive)
  mode(body, f * 2.001, 0.043, 0.116, drive)
  mode(body, f * 3.015, 0.026, 0.084, drive)
  mode(body, f * 4.01, 0.018, 0.098, drive)
  const w = tau * f / instrumentRate
  for (let i = 0; i < body.length; i++) {
    body[i] += 0.75 * Math.sin(w * i) + 0.09 * Math.sin(2 * w * i + 0.6)
  }
  scrape(edge, f, rand)
  return { body: loop(body, n), edge: loop(edge, n) }
}

export const harpKey = 50
export function harp() {
  const out = new Float32Array(instrumentRate * 4)
  const f = frequency(harpKey)
  mode(out, f, 0.69, 0.81)
  mode(out, f * 1.0019, 0.57, 0.24)
  mode(out, f * 2.0008, 0.48, 0.51)
  mode(out, f * 3.0024, 0.34, 0.29)
  mode(out, f * 4.01, 0.22, 0.16)
  mode(out, f * 5.02, 0.105, 0.16)
  mode(out, f * 7.05, 0.075, 0.13)
  for (let i = 0; i < 320; i++) out[i] *= 1 - Math.exp(-i / 75)
  return normalize(out, 0.115)
}

// Distant trees and water have independent envelopes and different loop lengths.
export function lakeside(wind: boolean) {
  const n = Math.round(airRate * (wind ? 13.918 : 10.321))
  const out = new Float32Array(n + 2048)
  const rand = noise(wind ? 7919 : 3191)
  let drift = 0, low = 0, mid = 0, high = 0
  let swell = 0, wave = 0, haze = 0, slow = 0
  for (let i = 0; i < out.length; i++) {
    const white = rand()
    low += 0.039 * (white - low)
    mid += 0.135 * (white - mid)
    high += 0.48 * (white - high)
    drift += 0.012 * (low - drift)
    haze += 0.16 * (mid - haze)
    slow += 0.095 * (low - slow)
    swell += (wind ? 0.000045 : 0.00015) * (rand() - swell)
    wave += (wind ? 0.00024 : 0.00052) * (swell - wave)
    const level = 0.55 + 0.42 * Math.tanh(wave * (wind ? 240 : 205))
    out[i] = level * (wind
      ? slow - drift + 0.32 * (haze - slow) + 0.016 * (high - mid)
      : mid - low + 0.27 * (high - mid) - 0.34 * (haze - slow))
  }
  if (!wind) {
    // A few small packets of rising, damped tones break up the broad wash.
    let i = 0
    while (i < out.length) {
      const count = 7 + Math.floor(32 * (rand() + 1))
      const strength = 0.42 + rand() * 0.23
      for (let j = 0; j < count; j++) {
        const f = 570 + (rand() + 1) ** 2 * 860
        const gain = strength * (0.152 + rand() * 0.112)
        const decay = (0.0033 + rand() * 0.0022) * Math.sqrt(2200 / f) * airRate
        for (let k = 0; k < 4 * decay && i + k < out.length; k++) {
          const u = k / decay
          const phase = tau * f * k / airRate * (1 + 0.034 * u)
          out[i + k] += Math.sin(phase) * gain * Math.exp(-u) * Math.min(1, 3 * u)
        }
        i += Math.round((0.0048 + rand() * 0.0044) * airRate)
      }
      i += Math.round((0.22 + 0.18 * rand()) * airRate)
    }
  }
  return loop(out, n)
}

export function birdsong() {
  const calls = new Float32Array(airRate)
  const rand = noise(45321)
  for (const [time, length, pitch, bow, volume] of [
    [0, 0.13, 2650, 630, 0.91],
    [0.19, 0.21, 2950, 430, 1],
    [0.51, 0.11, 2650, 480, 0.54],
  ]) {
    const start = Math.floor(time * airRate)
    let phase = 0
    for (let i = 0; i < length * airRate; i++) {
      const t = i / airRate, u = t / length
      const rise = Math.sin(Math.PI * u)
      const f = pitch - 560 * u + bow * rise + 42 * Math.sin(tau * 26 * t) + rand() * 24
      phase += tau * f / airRate
      const level = volume * (0.88 + 0.12 * Math.sin(tau * 22 * t)) * rise ** 1.5
      const v = level * (Math.sin(phase) + 0.07 * Math.sin(2 * phase) + rand() * 0.035)
      calls[start + i] += v
      calls[start + i + 876] += v * 0.22
      calls[start + i + 1913] += v * 0.094
    }
  }
  return calls
}

export function reflections(sampleRate: number, channel: number) {
  const out = new Float32Array(Math.round(sampleRate * 2.26))
  const rand = noise(43271 + 100003 * channel)
  let low = 0
  for (let i = Math.floor(sampleRate * 0.046); i < out.length; i++) {
    low += 0.37 * (rand() - low)
    out[i] = low * Math.exp(-3.31 * i / sampleRate)
  }
  // Unit energy keeps the reverb send independent of the output sample rate.
  return normalize(out, 1 / Math.sqrt(out.length))
}

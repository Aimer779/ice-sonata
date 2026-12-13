import assert from 'node:assert/strict'
import test from 'node:test'
import { noteName, scaleKeys, scales, songs } from '../src/music.ts'
import { Score } from '../src/score.ts'

function setup(mode, song) {
  const hits = [], chords = [], ends = []
  const score = new Score({
    stroke: (id, length) => hits.push({ id, length }),
    accompany: midi => chords.push(midi),
    done: previous => ends.push(previous),
    changed() {},
  })
  score.start(mode, song)
  return { score, hits, chords, ends }
}

test('the guide waits through rests and mistakes and counts a deliberate reversal once', () => {
  const song = songs.find(s => s.title === '小星星')
  const { score, hits, chords, ends } = setup('guide', song)
  const root = song.steps[0].id
  score.step(60)
  score.play(root + 1, false, 1)
  assert.equal(score.index, 0)
  assert.deepEqual(chords, [])
  score.play(root, false, 2)
  score.play(root, true, 2.04)
  assert.equal(score.index, 1)
  score.play(root, true, 2.24)
  assert.equal(score.index, 2)
  score.harmony = false
  for (const step of song.steps.slice(2)) {
    assert.equal(score.next, step.id)
    score.play(step.id, false, 3 + step.beat)
  }
  score.play(root, false, 100)
  assert.equal(score.next, -1)
  assert.equal(score.mode, 'free')
  assert.equal(chords.length, 2)
  assert.deepEqual(ends, ['guide'])
  assert.deepEqual(hits, [])
})

test('each demo stays on its own tuning, plays every attack and finishes on the measure', () => {
  for (const song of songs) {
    const { score, hits, chords, ends } = setup('demo', song)
    score.tempo = 1.2
    let t = 0
    while (score.mode === 'demo' && t < 120) {
      score.step(1 / 30)
      t += 1 / 30
    }
    assert.deepEqual(ends, ['demo'])
    assert.ok(Math.abs(t - song.beats * 60 / song.bpm / 1.2) < .034)
    assert.deepEqual(hits.map(h => h.id), song.steps.map(s => s.id))
    assert.ok(hits.every(h => h.length > 0 && Number.isFinite(song.tuning.tones[h.id])))
    assert.deepEqual(chords, song.accompaniment.map(([, midi]) => midi))
    assert.ok(chords.every(Number.isFinite))
    assert.equal(score.shot, undefined)
  }
})

test('the new melodies map back to their pitches, time and independent bass parts', async () => {
  const { laLand } = await import('../src/la-land.ts')
  const { stars } = await import('../src/stars.ts')
  const { farewell } = await import('../src/farewell.ts')
  for (const excerpt of [stars, ...laLand, farewell]) {
    const song = songs.find(s => s.title === excerpt.title)
    assert.equal(song.bpm, excerpt.bpm)
    assert.deepEqual(song.steps.map(s => [song.tuning.tones[s.id], s.length]),
      excerpt.melody.filter(([pitch]) => pitch !== 0))
    let prev = 0
    for (const [at, pitch, length, volume] of song.accompaniment) {
      assert.ok(at >= prev && at < song.beats)
      assert.ok(pitch > 0 && length > 0 && volume > 0 && volume <= 1)
      prev = at
    }
  }
})

test('guide spaces a three-beat fill, waits at the next attack and skips late events', () => {
  const song = songs.find(s => s.title === '诀别书')
  for (const rush of [false, true]) {
    const { score, chords } = setup('guide', song)
    for (const step of song.steps.filter(s => s.beat <= 12)) score.play(step.id, false, step.beat)
    const count = chords.length
    if (!rush) {
      score.step(1.2 * 60 / song.bpm)
      assert.deepEqual(chords.slice(count), [55])
      score.step(9)
      assert.deepEqual(chords.slice(count), [55, 52, 48])
    }
    score.play(score.next, false, 16)
    assert.deepEqual(chords.slice(count), rush ? [45] : [55, 52, 48, 45])
  }
})

test('changing pieces mid-performance cancels the old cue and accompaniment', () => {
  const { score, hits, chords, ends } = setup('demo', songs[0])
  score.step(.05)
  score.start('guide', songs[2])
  score.step(32)
  assert.equal(score.next, songs[2].steps[0].id)
  assert.equal(hits.length, 1)
  assert.equal(chords.length, 1)
  assert.deepEqual(ends, [])
})

test('free-play scales are decoupled from song tunings and retain flat/sharp spellings', () => {
  assert.deepEqual(scaleKeys, ['pentatonic', 'major', 'minor', 'memory'])
  assert.equal(scales.memory.extended, true)
  assert.equal(scales.pentatonic.extended, undefined)
  const stars = songs.find(s => s.title === 'City of Stars')
  const sun = songs.find(s => s.title === 'Another Day of Sun')
  const mia = songs.find(s => s.title === 'Mia & Sebastian’s Theme')
  const dawn = songs.find(s => s.title === '湖畔晨光')
  assert.ok(stars.tuning.tones.map(m => noteName(m, stars.tuning.accidentals)).includes('♭Si'))
  assert.ok(sun.tuning.tones.map(m => noteName(m, sun.tuning.accidentals)).includes('♭Mi'))
  assert.ok(sun.tuning.tones.map(m => noteName(m, sun.tuning.accidentals)).includes('♭La'))
  assert.ok(mia.tuning.tones.map(m => noteName(m, mia.tuning.accidentals)).includes('♯Fa'))
  assert.ok(dawn.tuning.tones.map(m => noteName(m, dawn.tuning.accidentals)).includes('♯Fa'))
})

test('score.progress tracks continuous demo progress and per-step guide progress', () => {
  const song = songs.find(s => s.title === '欢乐颂')
  const demo = setup('demo', song)
  assert.equal(demo.score.progress, 0)
  demo.score.step(song.beats * 60 / song.bpm * .5)
  assert.ok(Math.abs(demo.score.progress - .5) < .02)

  const guide = setup('guide', song)
  assert.equal(guide.score.progress, 0)
  guide.score.play(song.steps[0].id, false, 1)
  assert.ok(Math.abs(guide.score.progress - 1 / song.steps.length) < 1e-6)
  for (const step of song.steps.slice(1)) guide.score.play(step.id, false, 2 + step.beat)
  assert.equal(guide.score.progress, 0)
})

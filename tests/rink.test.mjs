import assert from 'node:assert/strict'
import test from 'node:test'
import { init } from '@dimforge/rapier2d-compat'
import { corners, frame } from '../src/layout.ts'
import { scales, songs } from '../src/music.ts'
import { Rink } from '../src/rink.ts'

await init()

const side = (a, b, p) => (b.x - a.x) * (p.z - a.z) - (b.z - a.z) * (p.x - a.x)

// For convex outlines, a separating edge belongs to one of the two polygons.
function separates(a, b) {
  return a.some((p, i) => b.every(q => side(p, a[(i + 1) % a.length], q) < 0))
}

test('all scales and song tunings start with convex, disjoint pieces inside the playable surface', () => {
  const tunings = new Map([...Object.values(scales), ...songs.map(s => s.tuning)].map(t => [t.id, t]))
  for (const [scale, { tones }] of tunings) {
    for (const [w, h] of [[320, 568], [393, 852], [844, 390], [768, 1024], [650, 600], [1536, 864], [3440, 1440]]) {
      const view = frame(w, h, tunings.get(scale))
      assert.deepEqual(view.pieces.map(p => p.midi), tones)
      const outlines = view.pieces.map(p => corners(p, p.home))
      for (const [i, a] of outlines.entries()) {
        const label = `${scale} ${w}×${h} piece ${i}`
        for (const [j, p] of a.entries()) {
          assert.ok(side(p, a[(j + 1) % a.length], a[(j + 2) % a.length]) > 0, label)
          assert.ok(p.z > view.back && p.z < view.front && Math.abs(p.x) < view.spanAt(p.z) / 2, label)
        }
        for (const b of outlines.slice(i + 1)) assert.ok(separates(a, b) || separates(b, a), label)
      }
    }
  }
})

function setup(t, view = frame(1536, 864, 'pentatonic')) {
  const rink = new Rink(view)
  t.after(() => rink.dispose())
  return rink
}

function tick(rink) {
  rink.step(1 / 60, () => {})
}

function glide(rink, id, x, z, frames = 18) {
  const { x: startX, z: startZ } = rink.pieces[id]
  let turns = 0
  for (let i = 1; i <= frames; i++) {
    rink.move(id, { x: startX + (x - startX) * i / frames, z: startZ + (z - startZ) * i / frames })
    tick(rink)
    if (rink.pieces[id].turn) turns++
  }
  return turns
}

test('a free piece retains its pitch when moved into another note’s column', t => {
  const rink = setup(t)
  rink.assisted = false
  const { home, midi } = rink.pieces[3]
  assert.ok(rink.hold(3))
  assert.ok(rink.hold(7))
  assert.equal(rink.hold(3), false)
  glide(rink, 3, home.x, 2.05)
  glide(rink, 3, rink.pieces[4].home.x, 2.05)
  rink.lift(3)
  for (let i = 0; i < 120; i++) tick(rink)
  assert.ok(rink.pieces[3].x > home.x + 1)
  assert.equal(rink.pieces[3].midi, midi)
  assert.equal(rink.pieces[7].sliding, 0)
})

test('two real reversals articulate twice and release returns the piece to rest', t => {
  const rink = setup(t)
  const p = rink.pieces[4]
  rink.hold(4)
  assert.equal(glide(rink, 4, p.home.x, .83), 0)
  assert.equal(glide(rink, 4, p.home.x, -.8), 1)
  assert.equal(glide(rink, 4, p.home.x, .9), 1)
  assert.ok(p.sliding > 0 && p.z > p.home.z + .5)
  rink.lift(4)
  for (let i = 0; i < 150; i++) tick(rink)
  assert.ok(Math.hypot(p.x - p.home.x, p.z - p.home.z) < .01)
  assert.ok(Math.abs(p.angle - p.home.angle) < .01)
  assert.ok(p.sliding < .001)
})

test('pushing in one direction against the front edge never counts as a repeated note', t => {
  const rink = setup(t, frame(1536, 864, 'major'))
  rink.hold(0)
  assert.equal(glide(rink, 0, rink.pieces[0].home.x, 4, 36), 0)
})

test('a stationary finger against the side wall cannot sustain friction or retrigger a note', t => {
  const view = frame(393, 852, 'pentatonic')
  const rink = setup(t, view)
  rink.assisted = false
  rink.hold(0)
  glide(rink, 0, view.spanAt(.552) * .48, .552, 12)
  for (let i = 0; i < 60; i++) tick(rink)
  for (let i = 0; i < 60; i++) {
    tick(rink)
    assert.ok(rink.pieces[0].sliding < .001)
    assert.equal(rink.pieces[0].turn, false)
  }
})

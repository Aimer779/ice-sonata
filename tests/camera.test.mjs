import assert from 'node:assert/strict'
import test from 'node:test'
import { PerspectiveCamera, Vector3 } from 'three'
import { CameraRig } from '../src/camera.ts'
import { corners, frame } from '../src/layout.ts'
import { songs } from '../src/music.ts'
import { Score } from '../src/score.ts'

function setup(width, height, scale = 'pentatonic') {
  const view = frame(width, height, scale)
  const rig = new CameraRig()
  const fov = 2 * Math.atan(view.worldHeight / (2 * view.distance)) * 180 / Math.PI
  const camera = new PerspectiveCamera(fov, width / height, 0.25, 120)
  camera.setViewOffset(width, height, 0, (0.5 - view.focus) * height, width, height)
  rig.resize(view)
  return { rig, camera, view }
}

test('the full playable trapezoid stays in frame during the opening and cursor movement', () => {
  for (const [width, height] of [[320, 568], [844, 390], [1024, 768], [1536, 864], [3440, 1440]]) {
    for (const scale of ['pentatonic', 'memory']) {
      const { rig, camera, view } = setup(width, height, scale)
      const edge = new Vector3(0, 0, view.edgeZ)
      rig.update(camera, 0, false, true, false)
      const rest = edge.clone().project(camera).y
      const moving = setup(width, height, scale)
      for (let i = 0; i < 120; i++) {
        moving.rig.aim(Number(i < 45 || i > 95), Number(i < 70))
        moving.rig.update(moving.camera, i ? 0.075 : 0, false, false, false)
        assert.ok(Math.abs(edge.clone().project(moving.camera).y - rest) < 0.025)
        for (const z of [view.back, view.front]) {
          const limit = view.spanAt(z) / 2 - 0.125
          for (const x of [-limit, limit]) {
            for (const y of [0, 0.21]) {
              const p = new Vector3(x, y, z).project(moving.camera)
              assert.ok(Math.abs(p.x) < 1 && Math.abs(p.y) < 1 && Math.abs(p.z) < 1)
            }
          }
        }
      }
    }
  }
})

test('grabbing freezes the opening, reduced motion settles immediately and never replays it', () => {
  const { rig, view, camera } = setup(1536, 864)
  const pan = rig.update(camera, 0.72, false, false, false)
  const paused = camera.matrixWorld.clone()
  rig.aim(0, 1)
  assert.deepEqual(rig.update(camera, 2, true, false, false), pan)
  assert.ok(camera.matrixWorld.equals(paused))
  const shot = { progress: 0.32, focus: 0.5 }
  assert.deepEqual(rig.update(camera, 0, true, true, true, shot), { panX: 0, panY: 0 })
  const still = camera.matrixWorld.clone()
  assert.ok(camera.position.y > paused.elements[13])
  rig.update(camera, 3, false, true, true, shot)
  rig.resize(view)
  rig.update(camera, 0, false, false, false)
  assert.ok(camera.matrixWorld.equals(still))
})

test('only a chosen single-row landscape demo gets a close shot, and handoff eases back', () => {
  const shot = { progress: 0.32, focus: -0.65 }
  const snowTuning = songs.find(s => s.title === '雪落松间').tuning
  for (const [w, h, scale] of [[390, 844, 'pentatonic'], [932, 430, snowTuning], [1440, 900, 'memory']]) {
    const a = setup(w, h, scale), b = setup(w, h, scale)
    a.rig.update(a.camera, 4, false, false, true, shot)
    b.rig.update(b.camera, 4, false, false, true)
    assert.ok(a.camera.matrixWorld.equals(b.camera.matrixWorld))
  }
  const a = setup(1440, 900), b = setup(1440, 900)
  a.rig.update(a.camera, 4, false, false, true, shot)
  b.rig.update(b.camera, 4, false, false, true)
  assert.ok(a.camera.position.y < 0.85 * b.camera.position.y)
  assert.ok(a.camera.position.x < -0.5)
  const close = a.camera.matrixWorld.clone()
  a.rig.update(a.camera, 0.5, true, false, false)
  assert.ok(a.camera.matrixWorld.equals(close))
  const before = a.camera.position.clone()
  for (let i = 0; i < 180; i++) {
    a.rig.update(a.camera, 1 / 60, false, false, false, shot)
    b.rig.update(b.camera, 1 / 60, false, false, false)
    if (!i) assert.ok(a.camera.position.distanceTo(before) < 0.05)
  }
  assert.ok(a.camera.position.distanceTo(b.camera.position) < 0.005)
  a.rig.update(a.camera, 4, false, false, true, shot)
  a.rig.update(a.camera, 0, false, true, true, shot)
  b.rig.update(b.camera, 0, false, true, false)
  assert.ok(a.camera.matrixWorld.equals(b.camera.matrixWorld))
})

test('cinematic tracking keeps the sounding piece visible through phrase changes', () => {
  const noop = () => {}
  for (const song of songs) {
    for (const tempo of [0.6, 1.2]) {
      const { rig, camera, view } = setup(1536, 864, song.tuning)
      let id
      const score = new Score({ stroke: note => { id = note }, accompany: noop, done: noop, changed: noop })
      score.start('demo', song)
      score.tempo = tempo
      rig.update(camera, 4, false, false, false)
      const frames = Math.ceil(30 * song.beats * 60 / (song.bpm * tempo))
      for (let i = 0; i < frames; i++) {
        score.step(1 / 30)
        rig.update(camera, 1 / 30, false, false, true, score.shot)
        if (id == null) continue
        const piece = view.pieces[id]
        // Check the raised edge at rest and through a forward stroke.
        for (const { x, z } of corners(piece, piece.home)) {
          for (const dz of [0, 0.7 * piece.size]) {
            const p = new Vector3(x, 0.19 * piece.size, z + dz).project(camera)
            assert.ok(Math.abs(p.x) < 1 && p.y > -0.65 && p.y < 0.3, song.title)
          }
        }
      }
      assert.equal(score.index, song.steps.length)
    }
  }
})

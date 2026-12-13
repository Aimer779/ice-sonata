import test from 'node:test'
import assert from 'node:assert/strict'
import { waterFilm } from '../src/environment/terrain.ts'
import { frame } from '../src/layout.ts'

test('meltwater follows the rotated footprint, stays on the stone and evaporates', () => {
  const film = waterFilm()
  const triangle = frame(1440, 810, 'pentatonic').pieces[1]
  const { data, width, height } = film.map.image
  const wet = (x, z) => data[Math.floor(height * (.5 + z / 26)) * width + Math.floor(width * (.5 + x / 26))]
  film.trail(triangle, { x: 0, z: 0, angle: 0 }, 1)
  assert.ok(wet(0, 0) > 200)
  assert.equal(wet(.32, -.65), 0)
  assert.ok(wet(.32, .55) > 100)
  film.trail(triangle, { x: 2, z: 0, angle: Math.PI }, 1)
  assert.ok(wet(2.32, -.55) > 100)
  assert.equal(wet(2.32, .65), 0)
  film.age(1)
  assert.ok(wet(0, 0) > 0 && wet(0, 0) < 230)
  film.age(5)
  assert.equal(data.some(x => x !== 0), false)
  film.map.dispose()
})

import assert from 'node:assert/strict'
import test from 'node:test'
import { recordingSurface } from '../src/take.ts'

test('a take keeps its encoder size and contains the full scene after rotation', () => {
  const frames = []
  const context = {
    fillRect() {},
    drawImage(source, ...frame) { frames.push(frame) },
  }
  const surface = { getContext: () => context, captureStream() { return {} } }
  const view = { width: 781, height: 1689 }
  const take = recordingSurface(view, surface)
  take.draw(0)
  assert.deepEqual([surface.width, surface.height], [780, 1688])
  view.width = 1689
  view.height = 781
  take.draw(50)
  assert.deepEqual([surface.width, surface.height], [780, 1688])
  assert.deepEqual(frames[1], [0, 663, 780, 361])
})

test('the recording frame budget stays independent of a high-refresh display', () => {
  let count = 0
  const context = { fillRect() {}, drawImage() { count++ } }
  const surface = { getContext: () => context, captureStream() { return {} } }
  const take = recordingSurface({ width: 3840, height: 2160 }, surface)
  for (let i = 0; i < 165; i++) take.draw(i * 1000 / 165)
  assert.deepEqual([surface.width, surface.height], [1920, 1080])
  assert.equal(count, 30)
})

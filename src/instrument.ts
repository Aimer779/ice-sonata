import { clamp, corners, damp, frame, type Point, type Pose, type Viewport } from './layout.ts'
import { keyboard, noteName, scales, type Tuning } from './music.ts'
import { Rink } from './rink.ts'
import type { IceAudio } from './audio.ts'
import type { Stage, Light, IcePose } from './stage.ts'
import type { Shot } from './camera.ts'

type Bow = { time: number; length: number; start: Point; direction: number }
type Key = { element: HTMLDivElement; binding: HTMLSpanElement }

export class Instrument {
  private canvas: HTMLCanvasElement
  private stage: Stage
  private notes: HTMLElement
  private audio: IceAudio
  private view!: Viewport
  private rink!: Rink
  private labels: Key[] = []
  private origins: (Pose | null)[] = []
  private fingers = new Map<number, number>()
  private bows = new Map<number, Bow>()
  private talking = new Set<number>()
  private resetting = 0
  private hover = -1
  private clock = 0
  private pulse = 0
  tuning: Tuning = scales.pentatonic
  private assisted = true
  private canPlay = true
  private heldKeys = new Map<string, number>()
  shot?: Shot
  onPlay: (id: number, turn: boolean) => void = () => {}
  onInteract: () => void = () => {}
  light: Light = 'dawn'
  still = false
  next = -1

  constructor(canvas: HTMLCanvasElement, stage: Stage, audio: IceAudio, notes: HTMLElement) {
    this.canvas = canvas
    this.stage = stage
    this.audio = audio
    this.notes = notes
    // The caller arranges the selected scale once preferences are available.
    canvas.addEventListener('pointerdown', e => this.touch(e))
    canvas.addEventListener('pointermove', e => this.drag(e))
    for (const event of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
      canvas.addEventListener(event, e => this.end(e))
    }
    canvas.addEventListener('pointerleave', () => this.setHover(-1))
    canvas.addEventListener('contextmenu', event => event.preventDefault())
    window.addEventListener('resize', () => {
      if (this.view.width !== innerWidth || this.view.height !== innerHeight) this.arrange(this.tuning, this.assisted)
    })
    window.addEventListener('keydown', e => {
      if (e.ctrlKey || e.metaKey || e.altKey || e.repeat || !this.canPlay ||
        (e.target instanceof HTMLSelectElement || e.target instanceof HTMLInputElement)) return
      const key = e.code === 'Semicolon' ? ';' : e.code === 'Quote' ? "'" : e.code.replace(/^Key/, '')
      const id = keyboard.indexOf(key)
      if (id < 0 || id >= this.rink.pieces.length) return
      e.preventDefault()
      this.onInteract()
      if (this.stroke(id, Infinity)) {
        this.heldKeys.set(e.code, id)
        this.onPlay(id, false)
      }
    })
    window.addEventListener('keyup', e => {
      const id = this.heldKeys.get(e.code)
      if (id == null) return
      this.heldKeys.delete(e.code)
      this.release(id)
    })
  }

  arrange(tuning: Tuning, assisted: boolean, animate = false) {
    this.origins = animate ? this.rink.pieces.map(p => {
      const {x, z, angle} = this.displayPose(p)
      return {x, z, angle}
    }) : []
    this.releaseAll()
    this.rink?.dispose()
    this.tuning = tuning
    this.view = frame(innerWidth, innerHeight, tuning)
    this.rink = new Rink(this.view)
    this.setAssisted(assisted)
    this.notes.classList.toggle('extended', Boolean(tuning.extended))
    this.stage.resize(this.view)
    this.resetting = animate && !this.still ? 1 : 0
    this.labels = this.view.pieces.map(p => {
      const element = document.createElement('div')
      element.className = 'note'
      const title = document.createElement('strong')
      title.textContent = noteName(p.midi, tuning.accidentals)
      const octave = Math.floor(p.midi / 12) - 1
      element.dataset.octave = String(octave - 4)
      const binding = document.createElement('span')
      binding.className = 'key'
      binding.textContent = keyboard[p.id]
      const marker = document.createElement('span')
      marker.className = 'target'
      element.append(title, binding, marker)
      element.setAttribute('aria-label', title.textContent + ' · ' + keyboard[p.id])
      return { element, binding }
    })
    this.notes.replaceChildren(...this.labels.map(k => k.element))
    this.setHover(-1)
  }

  get busy() {
    return !!(this.fingers.size || this.bows.size || this.talking.size)
  }

  setAssisted(value: boolean) {
    this.rink.assisted = this.assisted = value
  }

  setEnabled(value: boolean) {
    this.canPlay = value
    if (!value) this.releaseAll()
  }

  private pan(x: number) {
    return clamp(2 * x / this.view.worldWidth, -1, 1)
  }

  private displayPose(p: Pose & {id: number}): Pose {
    const origin = this.origins[p.id]
    if (!origin || this.resetting <= 0) return p
    const f = this.resetting ** 2 * (3 - this.resetting * 2)
    return {
      x: p.x + (origin.x - p.x) * f, z: p.z + (origin.z - p.z) * f,
      angle: p.angle + Math.atan2(Math.sin(origin.angle - p.angle), Math.cos(origin.angle - p.angle)) * f,
    }
  }

  private locate(point: Point) {
    let closest = -1
    let nearest = Math.min(.42, (matchMedia('(pointer: coarse)').matches ? 23 : 9) * this.view.worldWidth / innerWidth)
    for (const p of this.rink.pieces) {
      const pose = this.displayPose(p)
      if (Math.abs(point.x - pose.x) > 1.5 * p.size + nearest) continue
      const poly = corners(p, pose)
      let inside = true
      let edge = Infinity
      for (let i = 0; i < poly.length; i++) {
        const a = poly[i], b = poly[(i + 1) % poly.length]
        const x = point.x - a.x, z = point.z - a.z
        const u = b.x - a.x, v = b.z - a.z
        if (x * v - z * u > 0) inside = false
        const t = clamp((x * u + z * v) / (u * u + v * v))
        edge = Math.min(edge, Math.hypot(x - t * u, z - t * v))
      }
      if (inside) return p.id
      if (edge < nearest) { closest = p.id; nearest = edge }
    }
    return closest
  }

  private setHover(id: number) {
    this.hover = id
    this.canvas.style.cursor = this.fingers.size ? 'grabbing' : id === -1 ? '' : 'grab'
  }

  private touch(event: PointerEvent) {
    if (!this.canPlay || event.button !== 0) return
    const at = this.stage.pick(event.clientX, event.clientY)
    const id = this.locate(at)
    if (id < 0) return
    event.preventDefault()
    this.onInteract()
    if (!this.press(id, .48, at)) return
    this.fingers.set(event.pointerId, id)
    this.canvas.setPointerCapture(event.pointerId)
    this.setHover(-1)
    this.onPlay(id, false)
  }

  private drag(event: PointerEvent) {
    if (!this.canPlay) return
    const point = this.stage.pick(event.clientX, event.clientY)
    const id = this.fingers.get(event.pointerId)
    if (id == null) {
      if (event.pointerType === 'mouse' && !this.fingers.size) {
        this.stage.aim(event.clientX / innerWidth, event.clientY / innerHeight)
        this.setHover(this.locate(point))
      }
      return
    }
    const p = this.rink.pieces[id]
    // In assisted mode a lateral sweep can pass to the neighbouring shard.
    // In free mode the original shard follows the finger all the way across.
    if (this.rink.assisted && Math.abs(point.x - p.home.x) > .94 * p.size) {
      const next = this.locate(point)
      if (next !== -1 && next !== id && this.press(next, .7, point)) {
        this.release(id)
        this.fingers.set(event.pointerId, next)
        this.onPlay(next, false)
        return
      }
    }
    this.rink.move(id, point)
  }

  private end(event: PointerEvent) {
    const id = this.fingers.get(event.pointerId)
    if (id == null) return
    this.release(id)
    this.fingers.delete(event.pointerId)
    this.setHover(-1)
  }

  private press(id: number, force: number, at?: Point) {
    const p = this.rink.pieces[id]
    const pose = this.displayPose(p)
    if (!this.rink.hold(id, at, p !== pose ? pose : undefined)) return false
    this.origins[id] = null
    void this.audio.unlock()
    this.audio.contact(id, p.midi, this.pan(p.x), force)
    this.talking.add(id)
    return true
  }

  /** Keyboard and demo gestures pass through the same dynamics as the pointer. */
  stroke(id: number, length: number) {
    const p = this.rink.pieces[id]
    if (this.bows.has(id)) this.release(id)
    if (!this.press(id, .62)) return false
    const direction = p.z > this.view.front - 1.9 * p.size ? -1 : 1
    this.bows.set(id, { time: 0, length, start: { x: p.x, z: p.z }, direction })
    return true
  }

  private release(id: number) {
    this.rink.lift(id)
    this.bows.delete(id)
  }

  releaseAll() {
    for (const [pointer, id] of this.fingers) {
      this.release(id)
      if (this.canvas.hasPointerCapture(pointer)) this.canvas.releasePointerCapture(pointer)
    }
    this.fingers.clear()
    this.heldKeys.clear()
    for (const id of this.bows.keys()) this.release(id)
    for (const id of this.talking) this.audio.release(id)
    this.talking.clear()
    this.audio.stop()
  }

  render(dt: number) {
    this.clock += dt
    for (const [id, g] of this.bows) {
      g.time += dt
      if (g.time >= g.length) { this.release(id); continue }
      const t = g.length <= .42 ? 1.64 * g.time / g.length : g.time * 6.3
      const p = this.rink.pieces[id]
      const dz = .83 * Math.sin(t) * p.size * g.direction
      this.rink.move(id, { x: g.start.x + .21 * Math.sin(t * .8), z: g.start.z + dz })
    }
    this.rink.step(dt, (x, impulse) => this.audio.collide(this.pan(x), impulse))
    for (const id of this.talking) {
      const p = this.rink.pieces[id]
      if (p.singing) {
        this.audio.slide(id, p.midi, this.pan(p.x), p.sliding, p.turn)
        if (p.turn && p.sliding > .06 && p.target && !this.bows.has(id)) this.onPlay(id, true)
      } else {
        this.audio.release(id)
        this.talking.delete(id)
      }
    }
    this.resetting = Math.max(0, this.resetting - dt * 1.8)
    this.pulse = .82 + .15 * Math.sin(4.5 * this.clock)
    const poses = this.rink.pieces.map(p => {
      p.hint = damp(p.hint, this.next === p.id ? this.pulse : 0, 18, dt)
      const strength = Math.max(p.strength, this.hover === p.id ? .13 : 0)
      const { x, z, angle } = this.displayPose(p)
      return { x, z, angle, hint: p.hint, strength, sliding: p.sliding }
    })
    this.stage.draw(dt, poses, this.light, !!this.fingers.size, this.still, this.shot)
    this.placeLabels(poses)
  }

  private placeLabels(poses: IcePose[]) {
    // Batch reads before writes. Labels may cross the next row during two-handed
    // playing. Hide only the obstructed name, leaving the physical key intact.
    const keyed = !this.notes.classList.contains('unkeyed')
    const gap = clamp(this.view.height * (this.tuning.extended ? .009 : .015), 5, 22)
    const boxes = this.view.pieces.map(piece => {
      const p = poses[piece.id]
      const { element, binding } = this.labels[piece.id]
      const center = this.stage.screen(p.x, p.z, .14 * piece.size)
      const pts = corners(piece, p).map(q => this.stage.screen(q.x, q.z))
      const bottom = Math.max(...pts.map(q => q.y))
      const top = Math.min(...pts.map(q => q.y)) - (bottom - center.y) * .22
      const displaced = Math.hypot(p.x - piece.home.x, p.z - piece.home.z) > .02 ||
        Math.abs(p.angle - piece.home.angle) > .03
      const left = Math.min(...pts.map(q => q.x))
      const right = Math.max(...pts.map(q => q.x))
      const y = bottom + gap
      const w = element.offsetWidth * .56
      return {
        id: piece.id, center, left, right, top, bottom, element, binding, y, displaced,
        x0: center.x - w, x1: center.x + w, y1: y + element.offsetHeight,
        priority: (piece.id === this.next ? 2 : p.strength > .25 ? 1 : 0) - piece.id / 100,
      }
    })
    const dock = document.querySelector<HTMLElement>('footer')!.getBoundingClientRect().top
    for (const a of boxes) {
      const occluded = a.y1 > dock || a.x0 < 0 || a.x1 > this.view.width ||
        boxes.some(b => b !== a && (a.displaced || b.displaced) && (
          (a.x1 > b.left && a.x0 < b.right && a.y1 > b.top && a.y < b.bottom) ||
          (a.priority < b.priority && a.x1 > b.x0 && a.x0 < b.x1 && a.y1 > b.y && a.y < b.y1)
        ))
      if (keyed) a.binding.style.top = (a.center.y - a.y - 10).toFixed(1) + 'px'
      const node = a.element
      node.style.transform = 'translate3d(' + a.center.x.toFixed(1) + 'px,' + a.y.toFixed(1) + 'px,0) translateX(-50%)'
      node.classList.toggle('obscured', occluded)
      node.classList.toggle('playing', poses[a.id].strength > .25)
      node.classList.toggle('next', a.id === this.next)
    }
  }
}

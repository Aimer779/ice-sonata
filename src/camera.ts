import type { PerspectiveCamera } from 'three'
import { clamp, type Viewport } from './layout.ts'

const opening = 2.3
export type Shot = { progress: number; focus: number; left?: number; right?: number }

function ease(value: number) {
  const t = clamp(value)
  return t ** 3 * (10 + t * (-15 + 6 * t))
}

/** A closer framing only makes sense for one generous horizontal row. */
export function supportsShot(view: Viewport) {
  return view.width >= 900 && view.height >= 520 && view.width / view.height >= 1.25 && view.pieces.length <= 9
}

// Two cascaded low-pass filters give the camera inertia on a direction change.
// Integrate both stages together so the response does not depend on frame rate.
class Axis {
  current = 0
  private lead = 0

  follow(target: number, step: number) {
    const keep = Math.exp(-step)
    this.current = target + (this.current - target + step * (this.lead - target)) * keep
    this.lead = target + (this.lead - target) * keep
  }

  reset() {
    this.current = this.lead = 0
  }
}

export class CameraRig {
  private view!: Viewport
  private clock = 0
  private cursorX = 0
  private cursorY = 0
  private horizontal = new Axis()
  private vertical = new Axis()
  private push = new Axis()
  private slide = new Axis()
  private arc = new Axis()

  private resetShot() {
    this.push.reset()
    this.slide.reset()
    this.arc.reset()
  }

  resize(view: Viewport) {
    this.view = view
    if (!supportsShot(view)) this.resetShot()
  }

  aim(u: number, v: number) {
    this.cursorX = clamp(2 * u - 1, -1, 1)
    this.cursorY = clamp(2 * v - 1, -1, 1)
  }

  update(camera: PerspectiveCamera, dt: number, moving: boolean, still: boolean, demo: boolean, shot?: Shot) {
    if (still) {
      this.clock = opening
      this.horizontal.reset()
      this.vertical.reset()
      this.resetShot()
    } else if (!moving) {
      // Freeze even the opening move while a pointer owns the picking plane.
      this.clock += dt
      const t = this.clock
      const step = (demo ? 1.55 : 4.4) * dt
      const x = demo
        ? 0.68 * Math.sin(0.23 * t) + 0.16 * Math.sin(0.11 * t + 1.2)
        : 0.7 * this.cursorX + 0.16 * Math.sin(0.29 * t) + 0.08 * Math.sin(0.13 * t + 1.2)
      const y = demo
        ? 0.4 * Math.sin(0.19 * t + 0.9)
        : 0.64 * this.cursorY + 0.16 * Math.sin(0.22 * t + 0.5)
      this.horizontal.follow(x, step)
      this.vertical.follow(y, step)

      // Two slow passes along the row, separated by an establishing view.
      // Frame the musical phrase as a whole, including when the tempo changes.
      const watch = demo && shot && supportsShot(this.view)
      const p = watch ? clamp(shot.progress) : 0
      const first = ease(p / 0.32) * ease((0.55 - p) / 0.23)
      const last = ease((p - 0.59) / 0.235) * ease((1 - p) / 0.175)
      // The phrase centre can hide a leap to the opposite end of the row.
      // Ease back before the note using the slide's actual position. When
      // the camera already faces the approaching note it can stay closer.
      const lateral = this.slide.current
      const reach = Math.max((shot?.left ?? 0) * (1 + lateral), (shot?.right ?? 0) * (1 - lateral))
      const depth = (first + 0.93 * last) * (1 - clamp(reach))
      this.push.follow(depth, (watch ? 5 : 4.4) * dt)
      this.slide.follow(watch ? clamp(shot.focus, -1, 1) : 0, 3.6 * dt)
      this.arc.follow(Math.sin(p * Math.PI * 2), 2.8 * dt)
    }

    // Start slightly below the resting eyeline, easing in and out with zero
    // velocity and acceleration. Resizing or changing instruments never replays it.
    const lift = 1 - ease(this.clock / opening)
    const panX = (1 - lift) * this.horizontal.current - 0.82 * lift
    const panY = (1 - lift) * this.vertical.current - 0.2 * lift
    const { pitch, distance, edgeZ, compact, worldWidth, worldHeight } = this.view
    let angle = pitch - (compact ? 0.081 : 0.121) * lift + 0.012 * panY
    let yaw = panX * (compact ? 0.009 : Math.min(0.012, 0.019 * worldHeight / worldWidth))
    const sin = Math.sin(angle), cos = Math.cos(angle)
    const right = Math.cos(yaw), side = Math.sin(yaw)
    let radius = distance * (1 - (compact ? 0.012 : 0.02) * lift)

    // Solve for the focus point that keeps the stone's far edge at nearly
    // the same image height as the camera rises. This also stabilizes the lake.
    const edge = Math.sin(pitch) * edgeZ / (distance - Math.cos(pitch) * edgeZ)
    let tx = panX * (compact ? 0.009 : 0.039)
    let tz = 0.93 * (edgeZ - edge * radius / (sin + edge * cos)) + 0.003 * worldHeight * panY

    // Keep even a slab dragged against a rail in frame. The four top corners
    // bound the trapezoidal play area, allowing 1 cm of the 1.25 cm rail inset
    // and a conservative 2.1 cm height including the largest layout scale.
    for (const z of [this.view.back, this.view.front]) {
      const limit = this.view.spanAt(z) / 2 - 0.1
      for (const x of [-limit, limit]) {
        const horizontal = (x - tx) * right - (z - tz) * side
        const depth = (x - tx) * side + (z - tz) * right
        const fit = 0.21 * sin + depth * cos + Math.abs(horizontal) * 2 * distance / worldWidth
        // Ease over the last 3 mm to keep the dolly's velocity continuous.
        const blend = Math.max(0, 0.03 - Math.abs(radius - fit))
        radius = Math.max(radius, fit) + blend * blend / (4 * 0.03)
      }
    }
    // Move the physical camera along a shallow arc. Lowering it during the
    // push-in keeps the ice and its captions between the score and controls.
    const weight = this.push.current * (1 - lift)
    const drift = weight * this.arc.current
    const track = weight * this.slide.current
    const aspect = worldWidth / worldHeight
    radius *= 1 - weight * (0.112 + 0.053 * ease((aspect - 1.15) / 0.88))
    angle -= 0.15 * weight
    yaw += (0.018 * drift + 0.008 * track) * Math.min(1, 1.85 / aspect)
    tx += worldWidth * 0.102 * track
    tz += worldHeight * 0.009 * weight
    const reach = radius * Math.cos(angle)
    camera.position.set(tx + reach * Math.sin(yaw), radius * Math.sin(angle), tz + reach * Math.cos(yaw))
    camera.lookAt(tx, 0, tz)
    camera.updateMatrixWorld()
    return { panX: panX + 0.55 * drift, panY: panY - 0.42 * weight }
  }
}

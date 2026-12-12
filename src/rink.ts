import * as R from '@dimforge/rapier2d-compat'
import { clamp, damp, type Viewport, type Point, type Piece, type Pose } from './layout.ts'

export type Hit = (x: number, impulse: number) => void

function addPiece(world: R.World, piece: Piece) {
  const { home, size } = piece
  const body = world.createRigidBody(R.RigidBodyDesc.dynamic()
    .setTranslation(home.x, home.z).setRotation(home.angle)
    .setLinearDamping(8.8).setAngularDamping(6.3).setCcdEnabled(true))
  const shape = R.ColliderDesc.convexHull(new Float32Array(piece.points.flat().map(x => x * size)))!
  const collider = world.createCollider(shape.setFriction(.32).setRestitution(.28)
    .setActiveEvents(R.ActiveEvents.COLLISION_EVENTS), body)
  return {
    ...piece, ...home, body, collider,
    strength: 0, hint: 0, sliding: 0, turn: false, singing: false,
    target: null as Point | null, grip: { x: 0, z: 0 },
    vx: 0, vz: 0, coast: 0, struck: -1,
    anchor: {x: home.x, z: home.z}, heading: {x: 0, z: 0}, reversal: false, moved: -1,
  }
}

const delta = 1 / 120
const angleDelta = (a: number, b: number) => Math.atan2(Math.sin(a - b), Math.cos(a - b))

/** The XZ tabletop is mapped onto Rapier's XY plane. One simulation has one
 * fixed footprint. Rebuild it when the camera changes its layout, never on a pan. */
export class Rink {
  private world = new R.World({x: 0, y: 0})
  private events = new R.EventQueue(true)
  private accumulator = 0
  private time = 0
  private readonly byHandle = new Map<number, number>()
  private view: Viewport
  readonly pieces: ReturnType<typeof addPiece>[]
  assisted = true

  constructor(view: Viewport) {
    this.view = view
    const { spanAt, back, front } = view
    this.world.timestep = delta
    const wall = (x: number, z: number, dx: number, dz: number) => {
      const k = 1 / Math.hypot(dx, dz)
      this.world.createCollider(R.ColliderDesc.halfspace({ x: dx * k, y: dz * k })
        .setTranslation(x, z).setFriction(.35).setRestitution(.13))
    }
    const slope = (spanAt(1) - spanAt(0)) * .5
    wall(-spanAt(0) * .5 + .125, 0, 1, slope)
    wall(spanAt(0) * .5 - .125, 0, -1, slope)
    wall(0, back, 0, 1)
    wall(0, front, 0, -1)
    this.pieces = view.pieces.map(piece => addPiece(this.world, piece))
    for (const p of this.pieces) this.byHandle.set(p.collider.handle, p.id)
  }

  hold(id: number, at?: Point, pose?: Pose) {
    const p = this.pieces[id]
    if (p.target) return false
    if (pose) {
      // A grab can interrupt the purely visual return-to-row transition.
      Object.assign(p, pose)
      p.body.setTranslation({x: p.x, y: p.z}, true)
      p.body.setRotation(p.angle, true)
    }
    p.grip = at ? { x: at.x - p.x, z: at.z - p.z } : { x: 0, z: 0 }
    p.target = { x: p.x, z: p.z }
    p.anchor = { ...p.target }
    p.heading = { x: 0, z: 0 }
    p.reversal = false
    p.moved = this.time
    p.singing = true
    p.coast = 0
    p.strength = .95
    p.vx = p.vz = 0
    return true
  }

  move(id: number, point: Point) {
    const p = this.pieces[id]
    if (!p.target) return
    const x = point.x - p.grip.x, z = point.z - p.grip.z
    // A hint of lateral resistance keeps melodies playable in a crowded row.
    let tx = this.assisted ? p.home.x + .56 * p.size * Math.tanh((x - p.home.x) / p.size) : x
    let tz = z
    // Keep the destination reachable. At the side rails the available width
    // changes with depth, so project each rotated corner onto both rails.
    const c = Math.cos(p.angle) * p.size, s = Math.sin(p.angle) * p.size
    let lower = -Infinity, upper = Infinity
    const slope = .5 * (this.view.spanAt(1) - this.view.spanAt(0))
    for (const [px, pz] of p.points) {
      const u = px * c - pz * s, v = px * s + pz * c
      tz = clamp(tz, this.view.back - v + .01, this.view.front - v - .01)
      lower = Math.max(lower, -u - slope * v)
      upper = Math.min(upper, -u + slope * v)
    }
    const span = this.view.spanAt(tz) / 2 - .14
    tx = clamp(tx, lower - span, upper + span)
    if (Math.hypot(tx - p.target.x, tz - p.target.z) > .0008) p.moved = this.time
    p.target.x = tx
    p.target.z = tz

    // A note may repeat only when the player reverses a stroke. Contact solver
    // impulses (especially a corner pinned at the rail) are not gestures.
    const dx = x - p.anchor.x, dz = z - p.anchor.z
    const travel = Math.hypot(dx, dz)
    if (travel > .072 * p.size) {
      if (dx * p.heading.x + dz * p.heading.z < -.46 * travel) p.reversal = true
      p.heading.x = dx / travel
      p.heading.z = dz / travel
      p.anchor.x = x
      p.anchor.z = z
    }
  }

  lift(id: number) {
    const p = this.pieces[id]
    if (!p.target) return
    const { x, y } = p.body.linvel()
    const dx = p.target.x - p.x, dz = p.target.z - p.z
    const vx = x + dx * 6, vz = y + dz * 6
    const scale = Math.min(1, (this.assisted ? 6 : 12) / Math.max(.001, Math.hypot(vx, vz)))
    p.body.setLinvel({ x: vx * scale, y: vz * scale }, true)
    p.target = null
    p.coast = this.assisted ? .21 : .61
  }

  private steer(p: ReturnType<typeof addPiece>) {
    const { body, target, home, grip } = p
    if (target) {
      const dx = target.x - p.x, dz = target.z - p.z
      const follow = Math.min(65, 29 / Math.max(.01, Math.hypot(dx, dz)))
      const spin = (grip.x * dz - grip.z * dx) * follow * (this.assisted ? .16 : .49)
      const stabilize = this.assisted ? 5 * angleDelta(home.angle, p.angle) : 0
      body.setLinvel({ x: dx * follow, y: dz * follow }, true)
      body.setAngvel(clamp(spin + stabilize, -6, 6), true)
    } else if (p.coast > 0) {
      p.coast -= delta
    } else if (this.assisted) {
      const dx = home.x - p.x, dz = home.z - p.z
      const da = angleDelta(home.angle, p.angle)
      if (Math.abs(dx) + Math.abs(dz) + Math.abs(da) > .001) {
        const follow = Math.min(7.6, 5.5 / Math.max(.01, Math.hypot(dx, dz)))
        body.setLinvel({ x: dx * follow, y: dz * follow }, true)
        body.setAngvel(da * 7.5, true)
      }
    }
  }

  step(dt: number, impact: Hit) {
    this.accumulator += Math.min(dt, .08)
    for (const p of this.pieces) {
      p.turn = p.reversal
      p.reversal = false
    }
    while (this.accumulator >= delta) {
      this.accumulator -= delta
      this.time += delta
      for (const p of this.pieces) this.steer(p)
      this.world.step(this.events)
      this.events.drainCollisionEvents((a, b, began) => {
        if (!began) return
        const i = this.byHandle.get(a), j = this.byHandle.get(b)
        if (i == null || j == null) return
        const p = this.pieces[i], q = this.pieces[j]
        if ((!p.singing && !q.singing) || this.time - Math.max(p.struck, q.struck) < .105) return
        const force = clamp(Math.hypot(p.vx - q.vx, p.vz - q.vz) / 12)
        if (force < .08) return
        p.struck = q.struck = this.time
        q.strength = Math.max(q.strength, force)
        p.strength = Math.max(p.strength, force)
        impact((p.x + q.x) / 2, force)
      })
      for (const p of this.pieces) {
        const loc = p.body.translation()
        const vx = (loc.x - p.x) / delta, vz = (loc.y - p.z) / delta
        const speed = Math.hypot(vx, vz)
        if (!p.target && p.coast <= 0) p.singing = false
        if (p.singing && speed > .48) {
          p.vx = vx
          p.vz = vz
        } else if (!p.singing) {
          p.vx = p.vz = 0
        }
        p.x = loc.x
        p.z = loc.y
        p.angle = p.body.rotation()
        const moving = !p.target || this.time - p.moved < .085
        const loudness = p.singing && moving && speed > .08 ? clamp((speed / 9.8) ** .65) : 0
        p.sliding = damp(p.sliding, loudness, loudness > p.sliding ? 72 : 32, delta)
        p.strength = damp(p.strength, p.target ? .34 + .66 * p.sliding : p.sliding, 8, delta)
      }
    }
  }

  dispose() {
    this.events.free()
    this.world.free()
  }
}

import { scales, type Scale, type Tuning } from './music.ts'

export type Point = { x: number; z: number }
export type Pose = Point & { angle: number }
export type Corner = [number, number]
export type Piece = {
  id: number; midi: number; points: Corner[]; size: number; home: Pose
}
export const clamp = (x: number, min = 0, max = 1) => Math.min(max, Math.max(min, x))
export const damp = (a: number, b: number, speed: number, dt: number) =>
  a + (b - a) * (1 - Math.exp(-speed * dt))

// Hand-cut silhouettes in decimeters. Keep the same winding for the convex collider,
// the chipped rim and the half-planes used by the refraction shader.
export const shapes: Corner[][] = [
  [[-.74, .64], [-.46, -.94], [.39, -1.03], [.71, -.73], [.55, .83], [-.51, 1]],
  [[-.77, .7], [-.11, -1.05], [.08, -1.11], [.82, .57], [.67, .84], [-.59, .98]],
  [[-.67, .39], [-.48, -.51], [.17, -.91], [.63, -.57], [.62, .52], [-.09, .92]],
  [[-.78, -.75], [.31, -.92], [.76, -.37], [.78, .42], [-.41, 1.04], [-.61, 1]],
  [[-.68, -.55], [-.24, -1.06], [.61, -.8], [.78, .36], [.27, .96], [-.62, .66]],
  [[-.68, .29], [.02, -.98], [.61, -.79], [.64, .23], [.23, .99], [-.32, .8]],
  [[-.76, .52], [-.45, -.77], [.13, -.91], [.67, .24], [.63, .83], [-.52, .69]],
  [[-.58, -.83], [.1, -.96], [.61, .26], [.59, .84], [-.69, .63]],
  [[-.61, .61], [-.15, -.88], [.09, -.93], [.61, .43], [.56, .73], [-.33, .86]],
  [[-.65, -.6], [.15, -.91], [.69, .37], [.55, .93], [-.56, .57]],
  [[-.68, .47], [-.33, -.94], [.03, -.91], [.64, .6], [.47, .9], [-.46, .88]],
  [[-.59, -.25], [-.29, -.95], [.59, -.24], [.47, .55], [-.04, .95], [-.61, .68]],
  [[-.71, -.35], [-.39, -.78], [.31, -.86], [.71, .5], [.15, .97], [-.49, .8]],
  [[-.48, -.64], [-.22, -1.06], [.49, -1.15], [.31, .2], [-.09, 1.15], [-.25, 1.03]],
]

export type Viewport = ReturnType<typeof frame>
export function frame(width: number, height: number, scaleOrTuning: Scale | Tuning) {
  const active: Tuning = typeof scaleOrTuning === 'string' ? scales[scaleOrTuning] : scaleOrTuning
  const ratio = width / height
  const memory = Boolean(active.extended)
  const count = active.tones.length
  const compact = ratio < 1.07 || (width < 650 && ratio < 1.25)
  const rows = memory ? (compact ? [6, 5, 3] : [11, 3]) :
    (compact ? [Math.ceil(count / 2), Math.floor(count / 2)] : [count])
  const worldWidth = compact ? (memory ? 10.3 : 8.7) : (memory ? 19.6 : 16.2)
  const worldHeight = worldWidth / ratio
  const distance = Math.max(worldHeight * 1.28, 18.5)
  const pitch = (compact ? 54 : 47) * Math.PI / 180
  const focus = compact ? .576 : .602
  const edge = compact ? .326 : (memory ? .342 : .405)
  const near = height <= 480 ? .813 : .852
  const zAt = (v: number) => {
    const h = (v - focus) * worldHeight
    return h / (Math.sin(pitch) + h * Math.cos(pitch) / distance)
  }
  const spanAt = (z: number) => worldWidth * (1 - z * Math.cos(pitch) / distance)
  const ground = (u: number, v: number) => {
    const z = zAt(v)
    return { x: (u - .5) * spanAt(z), z }
  }
  const pieces: Piece[] = []
  const angles = [-.15, .12, -.18, -.11, .08, .19, -.09, -.12, .17, -.08, -.14, .08, -.1, -.74]
  const jitter = [.012, -.009, .008, -.01, .003, -.006, .012, -.007, .003, -.01, .004]
  const centers = compact ? (memory ? [.422, .578, .732] : [.472, .686]) :
    (memory ? [.493, .716] : [height <= 480 ? .588 : .606])
  const gap = (compact ? .94 : .925) / rows[0]
  for (const [row, cols] of rows.entries()) {
    for (let i = 0; i < cols; i++) {
      const id = pieces.length
      const midi = active.tones[id]
      const d = i - (cols - 1) / 2
      const u = .5 + gap * d * (cols === 3 ? 1.27 : 1)
      const v = centers[row] + jitter[id % jitter.length] * (memory ? .54 : 1) -
        (compact || memory ? .006 : .021) * (2 * d / (cols - 1)) ** 2
      const { x, z } = ground(u, v)
      const fitX = gap * spanAt(z) / 1.68
      const fitZ = worldHeight * (compact ? (memory ? .058 : .087) : (memory ? .071 : .098))
      const size = Math.min(fitX, fitZ, 1.1)
      pieces.push({ id, midi, points: shapes[id], size, home: { x, z, angle: angles[id] } })
    }
  }
  return { width, height, pitch, distance, worldWidth, worldHeight, focus, edgeZ: zAt(edge),
    back: zAt(edge) + .44, front: zAt(near), spanAt, pieces, compact }
}

export function corners(piece: Piece, pose: Pose): Point[] {
  const c = Math.cos(pose.angle) * piece.size
  const s = Math.sin(pose.angle) * piece.size
  return piece.points.map(([x, z]) => ({ x: pose.x + x * c - z * s, z: pose.z + x * s + z * c }))
}

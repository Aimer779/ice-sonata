import * as THREE from 'three'
import { corners, type Piece, type Pose } from '../layout.ts'

// Stable material coordinates keep the shoreline and chips fixed when the camera moves.
export function randomSource(seed: number) {
  return () => {
    seed = (Math.imul(1664525, seed) + 1013904223) >>> 0
    return seed / 0x100000000
  }
}

export function noiseTexture() {
  const random = randomSource(23451)
  const bytes = new Uint8Array(256 * 256 * 4)
  for (let i = 0; i < bytes.length; i++) bytes[i] = random() * 256
  const map = new THREE.DataTexture(bytes, 256, 256, THREE.RGBAFormat)
  map.wrapS = map.wrapT = THREE.RepeatWrapping
  map.generateMipmaps = true
  map.magFilter = THREE.LinearFilter
  map.minFilter = THREE.LinearMipmapLinearFilter
  map.needsUpdate = true
  return map
}

export function waterFilm() {
  // A single fading field fixed to the stone, reaching the back row on tall phones.
  const width = 520
  const height = 520
  const scale = width / 26
  const data = new Uint8Array(width * height)
  const map = new THREE.DataTexture(data, width, height, THREE.RedFormat)
  map.minFilter = map.magFilter = THREE.LinearFilter
  map.needsUpdate = true
  let life = 0
  let remainder = 0
  // Stamp the actual underside. A triangular piece leaves a pointed track
  // when it reverses, and the meltwater breaks up along the granite grain.
  function trail(piece: Piece, pose: Pose, strength: number) {
    if (strength <= 0) return
    const points = corners(piece, pose)
    let x0 = width, z0 = height, x1 = 0, z1 = 0
    const edges = points.map((a, i) => {
      const b = points[(i + 1) % points.length]
      const u = a.z - b.z, v = b.x - a.x
      const length = Math.hypot(u, v)
      const x = a.x * scale + width * .5, z = a.z * scale + height * .5
      x0 = Math.min(x0, x)
      z0 = Math.min(z0, z)
      x1 = Math.max(x1, x)
      z1 = Math.max(z1, z)
      return { dx: u / length, dz: v / length, bias: -(x * u + z * v) / length }
    })
    const value = Math.round(255 * Math.min(strength, 1))
    for (let j = Math.max(0, Math.floor(z0)); j < Math.min(height, z1); j++) {
      for (let i = Math.max(0, Math.floor(x0)); i < Math.min(width, x1); i++) {
        let d = 4
        for (const edge of edges) {
          d = Math.min(d, (i + .5) * edge.dx + (j + .5) * edge.dz + edge.bias)
          if (d <= 0) break
        }
        if (d <= 0) continue
        const v = d * .25
        const index = j * width + i
        data[index] = Math.max(data[index], value * v * v * (3 - 2 * v))
      }
    }
    life = Math.max(life, value)
    map.needsUpdate = true
  }
  function age(dt: number) {
    if (life <= 0) return
    remainder += Math.max(0, dt) * 57
    const step = Math.floor(remainder)
    if (!step) return
    remainder -= step
    life -= step
    if (life <= 0) data.fill(0)
    else for (let i = 0; i < data.length; i++) data[i] = Math.max(0, data[i] - step)
    map.needsUpdate = true
  }
  return { map, trail, age }
}

const random = randomSource(4194)
const lattice = Float32Array.from({ length: 256 }, () => random())
function noise(x: number) {
  const i = Math.floor(x)
  const t = x - i
  return THREE.MathUtils.lerp(lattice[i & 255], lattice[(i + 1) & 255], t * t * (3 - 2 * t))
}

function lipAt(x: number) {
  return (noise(x * .65) - .5) * .13 + (noise(21 + x * 3.7) - .5) * .041
    + (noise(x * 13 + 61) - .5) * .012 + (noise(x * 43 + 108) - .5) * .007
}

// Wind packs the snow into overlapping pockets at either end. Leave the
// centre of the playing area wind-scoured, even in a narrow portrait crop.
function drifts() {
  const rand = randomSource(1337)
  const hills = []
  // Crest x, distance from the lip, lateral radius and visible height, in dm.
  for (const [centre, offset, spread, height] of [
    [-11.62, .12, .83, .091], [-10.81, .28, .39, .042], [-9.36, .19, .23, .022],
    [-8.64, .16, .81, .127], [-8.18, .25, .41, .092], [-7.51, .12, .77, .072],
    [-6.85, .26, .19, .024], [-6.60, .24, .12, .036], [-6.19, .13, .21, .019],
    [-5.28, .11, .51, .031], [-4.65, .19, .84, .089], [-4.23, .28, .38, .043],
    [-3.88, .15, .27, .038], [-3.02, .34, .19, .029], [-2.73, .13, .44, .025],
    [-1.77, .12, .15, .013], [1.49, .22, .07, .012], [3.46, .32, .14, .021],
    [3.87, .15, .43, .037], [4.28, .11, .23, .062], [5.18, .22, .16, .025],
    [5.86, .21, .53, .063], [6.49, .15, .94, .086], [6.85, .19, .54, .127],
    [7.59, .28, .27, .046], [7.77, .15, .52, .034], [8.69, .09, .21, .032],
    [9.19, .24, .34, .042], [10.71, .19, .77, .096], [11.61, .13, .68, .061],
  ]) {
    for (let i = 0; i < 1 + Math.ceil(10 * spread); i++) {
      const scale = i === 0 ? 1 : .23 + rand() * .65
      hills.push({
        x: centre + (i === 0 ? 0 : spread * (rand() - .5) * 1.94),
        z: i === 0 ? offset : offset + (rand() - .5) * .21,
        width: spread * scale,
        depth: (.072 + .135 * spread + height * .46) * scale,
        height: .044 + height * scale,
      })
    }
  }
  return hills
}

const hills = drifts()
const rockY = [-.09, -.026, -.006, 0, 0]
const rockZ = [0, .028, .05, .115, 35]

// Each cross-section runs from the far edge towards the player (+z). Only the
// back few centimetres of rock have relief. The playing plane is exactly y=0.
export function rimGeometry(powder: boolean) {
  const rand = randomSource(14)
  const vertices: number[] = []
  const edges: number[] = []
  const faces: number[] = []
  const columns = 1792
  const rows = powder ? 21 : 5
  for (let i = 0; i <= columns; i++) {
    const u = 2 * i / columns - 1
    const x = 16 * u + 9 * u ** 9
    const lip = lipAt(x)
    const local = hills.filter(h => Math.abs(h.x - x) < h.width)
    let width = .062
    for (const h of local)
      width = Math.max(width, (h.z + h.depth) * (1 - ((x - h.x) / h.width) ** 2))
    for (let j = 0; j < rows; j++) {
      const k = i * rows + j
      const t = j / (rows - 1)
      if (powder) {
        const z = t * .58
        let mass = 0
        for (const h of local) {
          const r2 = ((x - h.x) / h.width) ** 2 + ((z - h.z) / h.depth) ** 2
          mass = Math.max(mass, h.height * (1 - r2))
        }
        const grain = .018 * noise(x * 6.5 - z * 4.2) + .022 * noise(z * 8 + x * 4.3) + .009 * rand()
        const height = mass + grain - .066 - Math.max(0, .092 - z) * 1.42
        vertices.push(x + (rand() - .5) * .009, height, lip + z - .019)
      } else {
        vertices.push(x, rockY[j], lip + rockZ[j])
      }
      edges.push(lip, width)
      if (i < columns && j < rows - 1)
        faces.push(k, k + 1, k + rows, k + 1, k + rows + 1, k + rows)
    }
  }
  const mesh = new THREE.BufferGeometry()
  mesh.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  mesh.setAttribute('edge', new THREE.Float32BufferAttribute(edges, 2))
  mesh.setIndex(faces)
  mesh.computeVertexNormals()
  return mesh
}

// Small faceted fragments shed from the bank sit in loose clusters, all in one draw.
export function chipsGeometry() {
  const rand = randomSource(417)
  const vertices: number[] = []
  const crystal = new THREE.IcosahedronGeometry(1, 0)
  const p = crystal.getAttribute('position')
  const point = new THREE.Vector3()
  for (let i = 0; i < 408; i++) {
    const patch = hills[i % hills.length]
    const x = i % 3 === 0 ? (rand() - .5) * 26 : patch.x + (rand() - .5) * 1.17
    const z = .09 + lipAt(x) + (i % 3 === 0 ? 0 : .21) + rand() ** 2.3 * .49
    const width = (.009 + rand() ** 4 * .067) * (.48 + .52 * THREE.MathUtils.smoothstep(Math.abs(x), 1.4, 4.8))
    const height = width * (0.24 + 0.54 * rand())
    const rotation = new THREE.Euler(rand() * 2, rand() * 3, rand() * 2)
    for (let j = 0; j < p.count; j++) {
      point.fromBufferAttribute(p, j).applyEuler(rotation)
      vertices.push(x + width * point.x, height * (0.35 + point.y), z + width * 0.65 * point.z)
    }
  }
  crystal.dispose()
  const mesh = new THREE.BufferGeometry()
  mesh.setAttribute('position', new THREE.Float32BufferAttribute(vertices, 3))
  mesh.computeVertexNormals()
  return mesh
}

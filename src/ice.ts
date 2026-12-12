import {
  BufferGeometry, Float32BufferAttribute, Group, Mesh, PlaneGeometry,
  ShaderMaterial, Texture, Vector2, Vector3,
} from 'three'
import { crystals } from './ice/crystals.ts'
import { iceFragment, iceVertex, shadowFragment, shadowVertex } from './ice/shaders.ts'

// The footprint stays close to the collider. Each ring chips at a slightly
// different depth so a grazing light catches broken planes along the edge.
function sheet(outline: Vector2[], center: Vector2, thickness: number, random: () => number) {
  const columns: Vector3[][] = []
  for (let i = 0; i < outline.length; i++) {
    const a = outline[i]
    const b = outline[(i + 1) % outline.length]
    const length = a.distanceTo(b)
    const steps = Math.max(1, Math.ceil(length / 0.077))
    const corner = Math.min(0.21, (0.012 + 0.034 * random()) / length)
    const breakAt = random()
    const damage = 0.065 * random() ** 2
    for (let j = 0; j <= steps; j++) {
      const t = j === 0 ? corner : j === steps ? 1 - corner : (j + (random() - 0.5) * 0.52) / steps
      const p = a.clone().lerp(b, t)
      const chip = damage * Math.max(0, 1 - Math.abs(t - breakAt) * length * 6)
      const notch = 0.014 * random() + 0.035 * random() ** 8 + chip
      function vertex(y: number, inset: number) {
        const k = inset + notch
        return new Vector3(p.x + (center.x - p.x) * k, y, p.y + (center.y - p.y) * k)
      }
      const crown = 0.023 * random() ** 2
      columns.push([
        vertex(0.001, 0.017 + 0.022 * random()),
        vertex(0.006 + 0.012 * random(), 0.007 + 0.008 * random()),
        vertex(thickness * (0.27 + 0.28 * random()), 0.012 * random()),
        vertex(thickness - 0.017 - 0.018 * random(), 0.014 * random()),
        vertex(thickness - 0.004 - 0.009 * random(), 0.011 + crown),
        vertex(thickness, 0.021 + crown + 0.012 * random()),
      ])
    }
  }
  const positions: number[] = []
  const facets: number[] = []
  function triangle(a: Vector3, b: Vector3, c: Vector3, region: number, variation: number) {
    for (const p of [a, b, c]) {
      positions.push(p.x, p.y, p.z)
      facets.push(region, variation)
    }
  }
  const hub = new Vector3(center.x, thickness, center.y)
  for (let i = 0; i < columns.length; i++) {
    const a = columns[i]
    const b = columns[(i + 1) % columns.length]
    for (let j = 0; j < a.length - 1; j++) {
      const region = j === 1 || j === 2 ? 1 : 2
      const variation = random()
      triangle(a[j], a[j + 1], b[j + 1], region, variation)
      triangle(a[j], b[j + 1], b[j], region, variation)
    }
    triangle(hub, b[5], a[5], 0, 0)
  }
  const geometry = new BufferGeometry()
  geometry.setAttribute('position', new Float32BufferAttribute(positions, 3))
  geometry.setAttribute('facet', new Float32BufferAttribute(facets, 2))
  geometry.computeVertexNormals()
  return geometry
}

/** A convex piece with up to eight counterclockwise (x, z) corners in decimeters.
 * Keep the two groups' transforms identical.
 * Draw the shadow with the stone before rendering the ice over the backdrop. */
export function createIce(index: number, points: [number, number][], backdrop: Texture, panorama: Texture) {
  // Per-note seeds keep imperfections in place across layout and preset changes.
  let seed = Math.imul(index + 1, 0x9e3779b1)
  function random() {
    seed ^= seed << 13
    seed ^= seed >>> 17
    seed ^= seed << 5
    return (seed >>> 0) / 4294967296
  }

  const outline = points.map(([x, z]) => new Vector2(x, z))
  const center = outline.reduce((sum, p) => sum.add(p), new Vector2()).divideScalar(outline.length)
  const span = 2 * Math.max(...outline.map(p => p.distanceTo(center))) + 0.15
  const thickness = 0.126 + 0.064 * random()
  const geometry = sheet(outline, center, thickness, random)
  const inclusions = crystals(outline, center, span, random)

  // Inward half planes are shared by the light footprint and the transmitted
  // ray. Positive signed distance denotes the interior of the convex sheet.
  const planes = outline.map((a, i) => {
    const b = outline[(i + 1) % outline.length]
    const n = new Vector2(a.y - b.y, b.x - a.x).normalize()
    return new Vector3(n.x, n.y, -n.dot(a))
  })
  const edges = outline.map((a, i) => new Vector3(a.x, a.y, a.distanceTo(outline[(i + 1) % outline.length])))
  while (planes.length < 8) {
    planes.push(planes[0])
    edges.push(edges[0])
  }

  const uniforms = {
    uBackdrop: { value: backdrop },
    uPanorama: { value: panorama },
    uMoon: { value: panorama },
    uCloud: { value: panorama },
    uCrystal: { value: inclusions },
    uField: { value: new Vector3(center.x, center.y, 1 / span) },
    uPlanes: { value: planes },
    uEdges: { value: edges },
    uThickness: { value: thickness },
    uTime: { value: 0 },
    uStrength: { value: 0 },
    uHint: { value: 0 },
    uNight: { value: 0 },
    uSnow: { value: 0 },
    uPhase: { value: random() * 6.28 },
  }
  const iceMaterial = new ShaderMaterial({
    uniforms, vertexShader: iceVertex, fragmentShader: iceFragment, toneMapped: false,
  })
  const shadowMaterial = new ShaderMaterial({
    uniforms, vertexShader: shadowVertex, fragmentShader: shadowFragment,
    transparent: true, depthWrite: false, toneMapped: false,
  })
  const shadowWidth = 2 * Math.max(...outline.map(p => Math.abs(p.x - center.x))) + 1
  const shadowDepth = 2 * Math.max(...outline.map(p => Math.abs(p.y - center.y))) + 1
  const footprint = new PlaneGeometry(shadowWidth, shadowDepth).rotateX(-Math.PI / 2).translate(center.x, 0.003, center.y)
  const object = new Group()
  object.add(new Mesh(geometry, iceMaterial))
  const shadow = new Group()
  shadow.add(new Mesh(footprint, shadowMaterial))

  return {
    object, shadow,
    setSky(night: Texture, snow: Texture) {
      uniforms.uMoon.value = night
      uniforms.uCloud.value = snow
    },
    update(time: number, strength: number, hint: number, night: number, snow: number) {
      uniforms.uTime.value = time
      uniforms.uStrength.value = strength
      uniforms.uHint.value = hint
      uniforms.uNight.value = night
      uniforms.uSnow.value = snow
    },
    dispose() {
      iceMaterial.dispose()
      shadowMaterial.dispose()
      geometry.dispose()
      footprint.dispose()
      inclusions.dispose()
    },
  }
}
